#!/usr/bin/env python3
"""Enter and re-check the published values of the physics plots (ontology amendment A33).

    python scripts/atlas_measurements.py import SPEC.json [--dry-run] [--replace]
        SPEC.json is one spec, or a list of them (below).  The paper is fetched through the
        shared cache; every quote must be in the cited source word for word, every number
        must be in its quote as a whole number, and the validator must accept the result.
        Then the measurement file and, if the Atlas has none for the paper, its source
        record are written.  One refusal and nothing at all is written.

    python scripts/atlas_measurements.py sheet PLOT [MEASUREMENT ...] [--refetch] [--out FILE]
        The checker's sheet: one line per point, each re-verified against the fetched
        source.  Exits 1 when a line fails.  --refetch downloads curve tables again.

    python scripts/atlas_measurements.py supersede OLD NEW [--dry-run]
        Set `superseded_by` of the measurement file OLD to NEW (a later file of the same
        experiment on the same plot), when the later paper says it replaces the earlier one.

    python scripts/atlas_measurements.py table --kind hepdata|arxiv_ancillary|paper_table|collaboration_file URL
            [--x COLUMN --y COLUMN] [--layout edges] [--out FILE]
        Download a published table; print its columns, row count and SHA-256.  With --x and
        --y, write the segments (to FILE, or print them).  Columns of a release's JSON file
        are "group/key"; of a ROOT file's graphs, "directory/graph:x" and ":y".

    --offline reads only the cache.  Nothing is ever fetched from inspirehep.net.

SPEC (* = required)
    slug*           <experiment>-<year>-<plot-word>, the file name
    plot*, label*, short_label*
    experiment_id* or experiment_name*   exactly one
    role            data (default), average, prediction
    arxiv | doi*    the paper.  Title, date, journal and result_id are read, not typed;
                    a `title` or `date` you give must agree with the listing page
    source          {url, title, publisher, source_type, date}: only when the quote is not on
                    arXiv or the DOI page (a PDG listing: source_type "pdg", on pdg.lbl.gov)
    date            {value, kind, quote, locator, url?}: only to override the listing date
    result_id, superseded_by, publisher, journal
    points*         key*, panel*, series*, kind*, quote*, locator*, and by kind
                    value: as_written, uncertainties [{type, as_written}]
                    limit: as_written, side, level      interval: lo/hi as [..] as_written, level
                    bound: as_written_x, as_written_y, excluded, level
                    best_fit: x, y {value, minus, plus, as_written}
                    curve: table {kind, url, columns {x, y}, licence, name?, layout?}, excluded | allowed, level
                    (layout "edges": a contour listed as the x values where it crosses each y)
                    line: power_law | slope + intercept_log10, x_range
                    optional: note, definition, priority, conversion, confidence, draw, why_not, sources,
                    channel, run, tag (words that tell two marks of one name apart), superseded_by ("<slug>[#<series>]"), maximal_mixing (x is 1 by
                    definition), includes_data_of [slugs] with includes_quote and includes_locator
                    `value`, `x`, `y`, `minus`, `plus` are worked out from the printed strings
                    when left out.  `unit` and `verified_at` are filled in.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import itertools
import json
import math
import re
import shutil
import struct
import sys
import tempfile
import unicodedata
import urllib.parse
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))

import atlas_import as ai  # noqa: E402
import atlas_quote_check as qc  # noqa: E402
import atlas_table_files as tf  # noqa: E402
from hepgraph.atlas import load, plots, schema, validate  # noqa: E402
from hepgraph.atlas.load import dump_json  # noqa: E402

Rejected = ai.Rejected

FORBIDDEN_HOSTS = ("inspirehep.net", "wikipedia.org")
ROSTER_SOURCES = ("openalex_record", "inspire_literature_record")   # they hold no text to quote
SEGMENT_SPLIT = re.compile(r"\[\s*(?:\.\.\.|…)\s*\]|\.\.\.|…")

SPEC_KEYS = {"slug", "plot", "label", "short_label", "experiment_id", "experiment_name", "role", "arxiv", "doi",
             "journal", "title", "publisher", "source", "sources", "date", "result_id", "superseded_by", "points"}
POINT_KEYS = {"key", "panel", "series", "kind", "unit", "value", "as_written", "uncertainties", "value_as_written",
              "lo", "hi", "level", "side", "excluded", "allowed", "segments", "thinned", "table", "x", "y",
              "as_written_x", "as_written_y", "power_law", "slope", "intercept_log10", "x_range", "span", "quote",
              "locator", "confidence", "note", "definition", "priority", "conversion", "draw", "why_not", "sources", "channel",
              "run", "tag", "superseded_by", "includes_data_of", "includes_quote", "includes_locator", "maximal_mixing"}
UNCERTAINTY_KEYS = {"type", "as_written", "minus", "plus"}
TABLE_KEYS = {"kind", "url", "name", "columns", "licence", "retrieved", "sha256", "rows", "layout"}
SOURCE_KEYS = {"url", "title", "publisher", "source_type", "date"}
DATE_KEYS = {"value", "kind", "quote", "locator", "url"}


def known(row, allowed: set, what: str) -> None:
    """A misspelt field must not be dropped in silence."""
    if not isinstance(row, dict):
        raise Rejected(f"{what}: expected an object, not {row!r}")
    extra = sorted(set(row) - allowed)
    if extra:
        raise Rejected(f"{what}: unknown field {', '.join(extra)} (allowed: {', '.join(sorted(allowed))})")


# ------------------------------------------------------------------- fetching

def permitted(url: str) -> str:
    parts = urllib.parse.urlsplit(str(url))
    host = (parts.hostname or "").lower()
    if parts.scheme not in ("http", "https") or not host:
        raise Rejected(f"not a web address: {url!r}")
    if any(host == bad or host.endswith("." + bad) for bad in FORBIDDEN_HOSTS):
        raise Rejected(f"{host} is never used as a source: {url}")
    return url


def fetch_text(url: str) -> str:
    text = ai.page(permitted(url))
    final = ai.fetcher().get_text(url)[1].get("final_url")
    if final:
        permitted(final)
    return text


def fetch_bytes(url: str, fetcher=None) -> bytes:
    """The file exactly as served.  A short table counts: only its bytes matter."""
    fetcher = fetcher or ai.fetcher()
    permitted(url)
    _, meta = fetcher.get_text(url)
    path = fetcher._paths(url)[0]
    if meta.get("status") != 200 or not path.exists():
        raise Rejected(f"cannot read {url}: {meta.get('error')}")
    permitted(meta.get("final_url") or url)
    return path.read_bytes()


# ------------------------------------------------------------------- quotes

def flat(text: str) -> str:
    """NFKC, one kind of dash and quotation mark, single spaces.  Case and punctuation are kept."""
    text = unicodedata.normalize("NFKC", str(text)).translate(qc._MAP)
    text = re.sub(r"\s*-\s*", "-", text)
    return re.sub(r"\s+", " ", text).strip()


def forms(text: str) -> list[str]:
    """The source with line-break hyphens joined, and with them kept."""
    text = unicodedata.normalize("NFKC", text).translate(qc._MAP)
    return [flat(re.sub(r"(?<=\w)-[ \t]*\n\s*(?=\w)", joint, text)) for joint in ("", "-")]


def _cuts(text: str, start: int, end: int) -> bool:
    """Whether text[start:end] begins or ends inside a word or a number."""
    part = text[start:end]
    before, before2 = text[start - 1:start], text[start - 2:start - 1] if start > 1 else ""
    after, after2 = text[end:end + 1], text[end + 1:end + 2]
    if part[0].isalnum() and before.isalnum():
        return True
    if part[0].isdigit() and before in (".", ",") and before2.isdigit():
        return True
    if part[0] in ".0123456789" and before == "-" and not before2.isalnum():        # a minus sign
        return True
    if part[-1].isalnum() and after.isalnum():
        return True
    return part[-1].isdigit() and after in (".", ",") and after2.isdigit()


def locate(source: str, quote: str) -> list[tuple[str, int]] | None:
    """[(part of the quote, where it starts in `source`)] for a quote printed word for word
    (elided parts, marked "...", each at least 12 characters and in order), else None."""
    parts = [flat(p) for p in SEGMENT_SPLIT.split(quote)]
    parts = [p for p in parts if p]
    if not parts or (len(parts) > 1 and min(map(len, parts)) < qc.SEGMENT_MIN):
        return None
    found, after = [], 0
    for part in parts:
        at = source.find(part, after)
        while at >= 0 and _cuts(source, at, at + len(part)):
            at = source.find(part, at + 1)
        if at < 0:
            return None
        found.append((part, at))
        after = at + len(part)
    return found


def whole_in_source(source: str, placed: list, as_written: str, unit: str | None) -> bool:
    """Whether the source prints the number as a whole one where the quote has it: a quote
    that stops before "x 10^26" hides the power of ten from a check of the quote alone."""
    number = flat(as_written)
    for part, at in placed:
        k = part.find(number)
        while k >= 0:
            # This very occurrence, not another of the same digits close by.
            start = at + k
            if plots.quoted_whole(part, number, None, at=k) and plots.quoted_whole(source, number, unit, at=start) \
                    and not other_power(source[start + len(number):start + len(number) + 40], unit):
                return True
            k = part.find(number, k + 1)
    return False


def other_power(after: str, unit: str | None) -> bool:
    """Whether the number is followed by a power of ten that is not the one the unit holds:
    0.75 x 10^-4 copied as 0.75 onto a panel in 10^-5 eV^2 is ten times too small."""
    held = re.match(r"10\^([+-]?\d+)", unit or "")
    found = held and plots._POWER_FOLLOWS.match(after)
    power = found and re.match(r"[\s^{]*([+-]?\d+)", after[found.end():])
    return bool(power) and int(power.group(1)) != int(held.group(1))


# A minus sign: a dash glued to the number after a space or a sign of relation, or a spaced
# one after a sign of relation.  "1.2-1.5" and "1.2 - 1.5" are ranges.
_MINUS = re.compile(r"(?:(?:^|[\s=<>({\[$~,:])-|[=<>({\[$~]\s*-\s*)$")


def minus_dropped(text: str, quote: str, number: str) -> bool:
    """Whether every place `text` prints the quoted passage has a minus sign before the
    number that `number` leaves out."""
    if number.startswith(("-", "+", "^", "_")):
        return False

    def spaced(value):
        return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", value).translate(qc._MAP)).strip()

    text, number = spaced(text), spaced(number)
    signs = []
    for part in SEGMENT_SPLIT.split(quote):
        part = flat(part)
        if flat(number) not in part:
            continue
        pattern = r"\s*-\s*".join(map(re.escape, part.split("-")))
        for match in re.finditer(pattern, text):
            start = max(0, match.start() - 3)           # the sign may stand just before the quote
            around = text[start:match.end()]
            k = around.find(number)
            while k >= 0:
                if plots.quoted_whole(around, number, None, at=k):
                    signs.append(bool(_MINUS.search(around[:k])))
                k = around.find(number, k + 1)
    return bool(signs) and all(signs)


def source_texts(source: dict) -> dict[str, str]:
    """URL -> text, for the addresses the quote checker would read for this source record."""
    primary, fallback = qc.source_urls(source)
    texts, errors = {}, []
    for urls in (primary, fallback):
        for url in urls:
            try:
                texts[url] = fetch_text(url)
            except Rejected as error:
                errors.append(str(error))
        if texts:
            return texts
    raise Rejected(f"{source.get('id')}: " + ("; ".join(errors) or "no address to fetch"))


def printed_numbers(point: dict) -> list[tuple[str, str | None]]:
    """(as_written, axis) for every printed string the point's numbers come from."""
    out = []
    kind = point.get("kind")
    text = point.get("as_written")
    if kind == "interval":
        out += [(t, "y") for t in (text if isinstance(text, list) else [])] + [(point.get("value_as_written"), "y")]
    elif kind in ("value", "limit"):
        out.append((text, "y"))
    elif kind == "bound":
        for axis in ("x", "y"):
            one = point.get(f"as_written_{axis}")
            out += [(t, axis) for t in (one if isinstance(one, list) else [one])]
    elif kind == "best_fit":
        out += [((point.get(axis) or {}).get("as_written"), axis) for axis in ("x", "y")]
    out += [(row.get("as_written"), "y") for row in point.get("uncertainties") or [] if isinstance(row, dict)]
    return [(t, axis) for t, axis in out if isinstance(t, str) and t]


def axis_conversion(point: dict, axis: str):
    rule = point.get("conversion")
    if not isinstance(rule, dict):
        return None
    return rule if "rule" in rule else rule.get(axis)


def _prints(texts: dict[str, str], quote: str) -> bool:
    """Whether a cited page prints `quote`; for an arXiv listing, the paper itself counts too
    (a sentence about which data a result holds is often only in the body)."""
    def found(text):
        return any(locate(source, quote) for source in forms(text))
    if any(found(text) for text in texts.values()):
        return True
    return any(found(fetch_text(url.replace("/abs/", "/pdf/"))) for url in texts if "arxiv.org/abs/" in url)


def check_quote(texts: dict[str, str], point: dict, panel: dict, what: str) -> str:
    """The URL whose text prints the point's quote and each of its numbers, or a Rejected."""
    quote = point.get("quote")
    if not isinstance(quote, str) or not quote.strip():
        raise Rejected(f"{what}: every point needs its verbatim `quote`")
    if len(quote) > ai.MAX_QUOTE:
        raise Rejected(f"{what}: quote is {len(quote)} characters (limit {ai.MAX_QUOTE}); "
                       "elide with ... between parts of 12 characters or more")
    included = point.get("includes_quote")
    if included and not _prints(texts, included):
        raise Rejected(f"{what}: `includes_quote` is not in {', '.join(texts)} word for word")
    cut = None
    for url, text in texts.items():
        for source in forms(text):
            placed = locate(source, quote)
            if placed is None:
                continue
            for number, axis in printed_numbers(point):
                unit = None if axis_conversion(point, axis) else (panel.get(axis) or {}).get("unit", "")
                sized = number in {r.get("as_written") for r in point.get("uncertainties") or []
                                   if isinstance(r, dict)}
                if not sized and minus_dropped(text, quote, number):
                    cut = f"{what}: {url} prints {number!r} with a minus sign; copy the sign into as_written"
                    break
                if not plots.quoted_whole(flat(quote), flat(number), None) or not \
                        whole_in_source(source, placed, number, unit):
                    cut = (f"{what}: {number!r} is not a whole number of the quote as {url} prints it "
                           "(part of a longer number, or its power of ten is left out or is not the unit's)")
                    break
            else:
                return url
    if cut:
        raise Rejected(cut)
    nearest = ""
    for text in texts.values():
        nearest = qc.SourceText(text).classify(quote).get("window") or nearest
    raise Rejected(f"{what}: quote not found word for word in {', '.join(texts)} (copy it from "
                   f"`atlas_import.py fetch`, whole words and numbers); nearest wording: {nearest[:260]!r}")


# ------------------------------------------------------------------- numbers

def _tidy(value: float, printed: str | None = None):
    """A float without binary noise; an integer when the paper prints one."""
    value = float(f"{value:.12g}")
    if printed is not None and re.fullmatch(r"[<>≤≥~+-]*\d+", plots._plain(printed)) and value.is_integer():
        return int(value)
    return value


def _stored(as_written, rule, measurements: dict, what: str):
    if rule and rule.get("rule") == "model-line":     # `as_written` is the model's name
        try:
            return _tidy(plots.converter(rule, measurements)(None))
        except (plots.ConversionError, KeyError, TypeError) as error:
            raise Rejected(f"{what}: {error}") from None
    printed = plots.parse_number(as_written)
    if printed is None:
        raise Rejected(f"{what}: cannot read one number from as_written {as_written!r}")
    if not rule:
        return _tidy(printed, as_written)
    try:
        return _tidy(plots.converter(rule, measurements)(printed))
    except (plots.ConversionError, KeyError, TypeError, ZeroDivisionError) as error:
        raise Rejected(f"{what}: {error}") from None


def fill_numbers(point: dict, measurements: dict, what: str) -> None:
    """Work out each stored number that the spec leaves out from its printed string, so
    that nobody types it twice.  The validator checks the ones that are given."""
    if point.get("draw") is False:
        return
    kind = point.get("kind")

    def put(row, key, text, axis="y"):
        if row.get(key) is None and text is not None:
            row[key] = _stored(text, axis_conversion(point, axis), measurements, what)

    if kind in ("value", "limit"):
        put(point, "value", point.get("as_written"))
    elif kind == "interval":
        texts = point.get("as_written")
        if isinstance(texts, list) and len(texts) == 2:
            put(point, "lo", texts[0])
            put(point, "hi", texts[1])
        put(point, "value", point.get("value_as_written"))
    elif kind == "bound":
        for axis in ("x", "y"):
            text = point.get(f"as_written_{axis}")
            if point.get(axis) is None and isinstance(text, list):
                point[axis] = [None if t is None else _stored(t, axis_conversion(point, axis), measurements, what)
                               for t in text]
            else:
                put(point, axis, text, axis)
    elif kind == "best_fit":
        for axis in ("x", "y"):
            if isinstance(point.get(axis), dict):
                put(point[axis], "value", point[axis].get("as_written"), axis)
    if kind != "value":
        return
    rows = point.setdefault("uncertainties", [])
    for row in rows:
        known(row, UNCERTAINTY_KEYS, f"{what} uncertainty")
        if row.get("minus") is not None and row.get("plus") is not None:
            continue
        sides = plots.parse_uncertainty(row.get("as_written"), point.get("as_written"), row.get("type"))
        if sides is None:
            raise Rejected(f"{what}: cannot read an uncertainty from {row.get('as_written')!r}")
        minus, plus = sides
        rule = axis_conversion(point, "y")
        if rule:
            try:
                convert = plots.converter(rule, measurements)
                centre = plots.parse_number(point.get("as_written"))
                minus = convert(centre) - convert(centre - minus)
                plus = convert(centre + sides[1]) - convert(centre)
            except (plots.ConversionError, KeyError, TypeError, ValueError, ZeroDivisionError) as error:
                raise Rejected(f"{what}: {error}") from None
        if rule:      # a difference of two large converted numbers keeps the noise of their last digits
            minus, plus = (float(f"{side:.9g}") for side in (minus, plus))
        row.setdefault("minus", _tidy(minus, None if rule else row["as_written"]))
        row.setdefault("plus", _tidy(plus, None if rule else row["as_written"]))


# ------------------------------------------------------------------- tables

def parse_table(body: bytes, pick=()) -> tuple[list[str], list[list[list[str]]]]:
    """(column names, segments of rows) of a HEPData JSON table or a text table, whose
    blank lines between rows start a new segment.  A file of named lists (a release's
    JSON file, the graphs of a ROOT file: see atlas_table_files) gives rows only for the
    columns named in `pick`, which must be equally long."""
    try:
        named = tf.named_columns(body)
    except (ValueError, KeyError, IndexError, struct.error, zipfile.BadZipFile) as error:
        raise Rejected(f"the table file cannot be read: {error}") from None
    if named is not None:
        if not pick:
            return list(named), [[[str(len(v)) for v in named.values()]]]
        for wanted in pick:
            if wanted not in named:
                raise Rejected(f"no column {wanted!r}; the file has {list(named)}")
        if len({len(named[w]) for w in pick}) != 1:
            raise Rejected(f"the columns {list(pick)} are not equally long")
        return list(pick), [[[str(v) for v in row] for row in zip(*(named[w] for w in pick))]]
    text = body.decode("utf-8-sig", "replace")
    if text.lstrip().startswith("{"):
        data = json.loads(text)
        if "headers" not in data or "values" not in data:
            raise Rejected("a JSON table needs HEPData's `headers` and `values` "
                           "(use the address https://www.hepdata.net/download/table/<record>/<table>/json)")
        names = [str(h.get("name")) for h in data["headers"]]
        rows = [[str(c.get("value")) for c in (*row.get("x", []), *row.get("y", []))] for row in data["values"]]
        return names, [rows]

    def split(line):
        line = line.strip().lstrip("#%").strip()
        for separator in ("\t", ","):
            if separator in line:
                return [c.strip() for c in next(csv.reader(io.StringIO(line), delimiter=separator)) if c.strip()]
        return line.split()

    def numeric(cells):
        try:
            return len(cells) > 1 and all(math.isfinite(float(c)) for c in cells)
        except ValueError:
            return False

    names: list[str] = []
    segments: list[list[list[str]]] = [[]]
    width = 0
    for line in text.splitlines():
        cells = split(line)
        if numeric(cells):
            if width and len(cells) != width:
                raise Rejected(f"the table's rows have {width} and {len(cells)} columns: {line!r}")
            width = len(cells)
            segments[-1].append(cells)
        elif not cells:
            if segments[-1]:
                segments.append([])
        elif not width:
            names = cells if len(cells) > 1 else names
        else:
            raise Rejected(f"a line of text inside the table: {line!r}")
    segments = [s for s in segments if s]
    if not segments:
        raise Rejected("no rows of numbers in this file")
    if len(names) != width:
        names = [str(i + 1) for i in range(width)]
    return names, segments


def column(names: list[str], wanted, what: str) -> int:
    if wanted in names:
        return names.index(wanted)
    if str(wanted).isdigit() and 1 <= int(wanted) <= len(names):
        return int(wanted) - 1
    raise Rejected(f"{what}: no column {wanted!r}; the table has {names} (or give its number, from 1)")


def contour_edges(rows: list, at: tuple[int, int]) -> list:
    """A contour published as the one or two x values at which it crosses each y of a
    grid, as its two edges: the lower x of every y, then the higher x where there are
    two.  An edge is broken where a row of the grid is missing.  Every row is kept and
    none is added or moved; only the order changes."""
    at_y: dict[float, list] = {}
    for row in rows:
        at_y.setdefault(float(row[at[1]]), []).append(row)
    if len(at_y) < 2 or any(len(found) > 2 for found in at_y.values()):
        raise Rejected("`layout: edges` needs at least two y values and at most two x values for each")
    steps = sorted(b - a for a, b in itertools.pairwise(sorted(at_y)))
    ratios = sorted(b / a for a, b in itertools.pairwise(sorted(at_y))) if min(at_y) > 0 else None
    gaps, usual = (ratios, ratios[len(ratios) // 2] - 1) if ratios else (steps, steps[len(steps) // 2])
    edges = []
    for side in (0, 1):
        edge, before = [], None
        for y in sorted(at_y):
            found = sorted(at_y[y], key=lambda row: float(row[at[0]]))
            if len(found) <= side:
                continue
            gap = 0 if before is None else (y / before - 1 if ratios else y - before)
            if gap > 1.5 * usual and edge:
                edges.append(edge)
                edge = []
            edge.append(found[side])
            before = y
        if edge:
            edges.append(edge)
    return edges


def table_segments(body: bytes, x, y, factors=(1.0, 1.0), layout=None) -> tuple[list, int, bool]:
    """(segments of [x, y], rows in the table, whether thinned to the limit of points)."""
    names, segments = parse_table(body, (x, y))
    at = column(names, x, "x"), column(names, y, "y")
    if layout not in (None, "edges"):
        raise Rejected(f"`table.layout` is \"edges\" or absent, not {layout!r}")
    try:
        if layout:
            segments = contour_edges([row for seg in segments for row in seg], at)
        pairs = [[[_tidy(float(row[i]) * f) for i, f in zip(at, factors)] for row in seg] for seg in segments]
    except (ValueError, IndexError):
        raise Rejected("a chosen column holds something that is not a number") from None
    rows = sum(map(len, pairs))
    most = schema.PLOT_MAX_CURVE_POINTS
    step = max(1, math.ceil(rows / most))
    while True:
        kept = [seg[::step] + ([seg[-1]] if (len(seg) - 1) % step else []) for seg in pairs]
        if sum(map(len, kept)) <= most:
            return kept, rows, sum(map(len, kept)) < rows
        step += 1


def curve_factors(point: dict, what: str) -> tuple[float, float]:
    factors = []
    for axis in ("x", "y"):
        rule = axis_conversion(point, axis) if point.get("conversion") else None
        if rule and rule.get("rule") != "scale":
            raise Rejected(f"{what}: a curve's table takes only the `scale` conversion")
        factors.append(float((rule or {}).get("inputs", {}).get("factor", 1.0)))
    return factors[0], factors[1]


def table_name(url: str) -> str:
    """The file's name, or of a HEPData `.../download/table/<record>/<table>/json` address the table's."""
    parts = urllib.parse.urlsplit(url)
    path = parts.path.rstrip("/").split("/")
    if parts.hostname == "zenodo.org" and path[-1] == "content":
        path = path[:-1]
    if parts.hostname in ("hepdata.net", "www.hepdata.net") and path[1:3] == ["download", "table"] and path[-1] == "json":
        path = path[:-1]
    return urllib.parse.unquote(path[-1])


def fill_curve(point: dict, what: str) -> None:
    table = point.get("table")
    if point.get("draw") is False:
        return
    known(table, TABLE_KEYS, f"{what} table")
    columns = table.get("columns") or {}
    for key in ("kind", "url", "licence"):
        if not table.get(key):
            raise Rejected(f"{what}: `table.{key}` is required (licence: \"not stated\" if none is)")
    if not columns.get("x") or not columns.get("y"):
        raise Rejected(f"{what}: `table.columns` names the columns for x and y")
    body = fetch_bytes(table["url"])
    segments, rows, thinned = table_segments(body, columns["x"], columns["y"], curve_factors(point, what),
                                             table.get("layout"))
    digest = hashlib.sha256(body).hexdigest()
    for name, have, found in (("table.sha256", table.get("sha256"), digest), ("table.rows", table.get("rows"), rows),
                              ("segments", point.get("segments"), segments)):
        if have is not None and have != found:
            raise Rejected(f"{what}: `{name}` does not agree with the downloaded table; leave it out")
    table.update(sha256=digest, rows=rows)
    table.setdefault("name", table_name(table["url"]))
    table.setdefault("retrieved", ai.TODAY)
    point.update(segments=segments, thinned=thinned)


# ------------------------------------------------------------------- the paper and its source

def same_title(a: str, b: str) -> bool:
    return qc.squash(a) == qc.squash(b)


_JOURNAL = re.compile(r"Phys|Nature|Science|Nucl|JHEP|Eur|Astro|JCAP|Prog|PTEP|Chin|Rev|JINST|Front|Universe|Symmetry")


def journal_of(text: str | None) -> str | None:
    """A journal reference.  arXiv's field may hold a run of report numbers instead, which
    names no journal and is not stored."""
    return text if text and _JOURNAL.search(text) else None


def paper_of(spec: dict, notes: list) -> dict:
    """What the listing page (or Crossref) says about the paper."""
    aid = ai.arxiv_id(spec.get("arxiv") or "")
    if spec.get("arxiv") and not aid:
        raise Rejected(f"`arxiv` {spec['arxiv']!r} is not an arXiv number")
    doi = spec.get("doi")
    if not aid and not doi:
        raise Rejected("a spec needs `arxiv` or `doi`")
    if aid:
        found = ai.arxiv_meta(aid)
        if found["doi"] and len(found["doi"].split()) > 1:     # a paper and its addendum or erratum
            notes.append(f"arXiv:{aid} lists {found['doi']!r}: the first is kept")
            found = {**found, "doi": found["doi"].split()[0].rstrip(",;")}
        if doi and found["doi"] and doi.lower() != found["doi"].lower():
            raise Rejected(f"the listing of arXiv:{aid} gives the DOI {found['doi']}, not {doi}")
        if doi and not found["doi"]:
            notes.append(f"arXiv:{aid} lists no DOI: check that {doi} is this paper")
        doi = found["doi"] or doi
        date_kind, date_quote = "preprint", found["date_quote"]
        date_locator = f"arXiv:{aid}, submission history"
    else:
        found = ai.crossref_meta(doi)
        date_kind, date_quote, date_locator = "publication", None, ""
        record = ai.raw(f"https://api.crossref.org/works/{urllib.parse.quote(doi, safe='/')}")
        for key in ("published-print", "published", "published-online", "issued"):
            quoted = re.search(rf'"{key}":\{{"date-parts":\[\[[\d,]+\]\]', record)
            if quoted and [int(p) for p in found["date"].split("-")] == \
                    [int(p) for p in re.findall(r"\d+", quoted.group(0).split("[[")[1])]:
                date_quote, date_locator = quoted.group(0), f"Crossref record of doi:{doi}, {key}"
                break
    if not found["title"]:
        raise Rejected("the listing gives no title")
    # A listing may drop or scatter the symbols of a title; then the title given is kept.
    if spec.get("title") and re.search(r"\s{2,}| of from |\ufffd", found["title"]):
        notes.append(f"title as given; the listing has {found['title']!r}")
        found = {**found, "title": spec["title"]}
    if spec.get("title") and not same_title(spec["title"], found["title"]):
        raise Rejected(f"the listing's title is {found['title']!r}, not {spec['title']!r}")
    if spec.get("journal") and found["journal"] and flat(spec["journal"]) != flat(found["journal"]):
        notes.append(f"journal as given; the listing has {found['journal']!r}")
    return {"arxiv": aid, "doi": doi, "title": found["title"], "journal": spec.get("journal") or journal_of(found["journal"]),
            "date": found["date"], "date_kind": date_kind, "date_quote": date_quote, "date_locator": date_locator,
            "url": found["url"]}


def date_of(spec: dict, paper: dict, texts: dict) -> dict:
    given = spec.get("date")
    if isinstance(given, str):
        if given != paper["date"]:
            raise Rejected(f"the listing's date is {paper['date']}, not {given}; to override it give "
                           "`date` as {value, kind, quote, locator}")
        given = None
    if given is None:
        if not paper["date_quote"]:
            raise Rejected("no date wording found: give `date` as {value, kind, quote, locator}")
        return {k: paper[k] for k in ("date", "date_kind", "date_quote", "date_locator")}
    known(given, DATE_KEYS, "date")
    value, quote = str(given.get("value")), given.get("quote") or ""
    if not given.get("locator") or given.get("kind") not in schema.RESULT_DATE_KINDS:
        raise Rejected(f"`date` needs value, kind ({', '.join(schema.RESULT_DATE_KINDS)}), quote and locator")
    if value[:4] not in quote:
        raise Rejected(f"the date quote does not give the year of {value}")
    pages = {given["url"]: fetch_text(given["url"])} if given.get("url") else texts
    if not any(locate(source, quote) for text in pages.values() for source in forms(text)):
        raise Rejected(f"date quote not found in {', '.join(pages)}")
    return {"date": value, "date_kind": given["kind"], "date_quote": quote, "date_locator": given["locator"]}


def result_of(spec: dict, paper: dict, stores: dict) -> str | None:
    if "result_id" in spec:
        return spec["result_id"]
    matches = []
    for result_id, result in sorted(stores["results"].items()):
        publication = result.get("publication") or {}
        same = any(paper[k] and str(publication.get(k) or "").lower() == paper[k].lower() for k in ("arxiv", "doi"))
        experiment = spec.get("experiment_id")
        if same and (not experiment or experiment in (result.get("experiment_ids") or [])):
            matches.append(result_id)
    if len(matches) > 1:
        raise Rejected(f"several results have this paper, give `result_id`: {', '.join(matches)}")
    return matches[0] if matches else None


def same_paper(record: dict, paper: dict) -> bool:
    ref = record.get("reference") or {}
    url = (record.get("url") or "").rstrip("/").lower()
    have = ai.arxiv_id(str(ref.get("arxiv") or "")) or (ai.arxiv_id(url) if "arxiv.org" in url else None)
    if paper["arxiv"] and have and have.lower() == paper["arxiv"].lower():
        return True
    doi = (paper["doi"] or "").lower()
    return bool(doi) and (str(ref.get("doi") or "").lower() == doi or url.endswith(f"doi.org/{doi}"))


def candidates(paper: dict, result_id: str | None, stores: dict) -> list[dict]:
    """Source records the Atlas already has for this paper, the best first."""
    result = stores["results"].get(result_id) or {}
    preferred = stores["sources"].get(result.get("publication_source_id"))
    others = sorted((r for r in stores["sources"].values() if same_paper(r, paper) and r is not preferred),
                    key=lambda r: ("arxiv.org" not in (r.get("url") or ""), r["id"]))
    usable = []
    for record in ([preferred] if preferred else []) + others:
        if record.get("source_type") not in ROSTER_SOURCES:
            try:
                permitted(record.get("url") or "https://arxiv.org/")
            except Rejected:
                continue
            usable.append(record)
    return usable


def source_slug(slug: str, stores: dict) -> str:
    match = re.match(r"(.*?-(?:19|20)\d\d)(?=-|$)", slug)
    base = "plots-" + (match.group(1) if match else slug.rsplit("-", 1)[0])
    name, number = base, 2
    while f"src:{name}" in stores["sources"]:
        name, number = f"{base}-{number}", number + 1
    return name


def short_journal(journal: str | None) -> str | None:
    return re.split(r"\s+\d", journal)[0].strip(" ,") if journal else None


def publisher_of(spec: dict, paper: dict, stores: dict) -> str:
    if spec.get("publisher"):
        return spec["publisher"]
    experiment = stores["experiments"].get(spec.get("experiment_id")) or {}
    collaborations = sorted({ai.ident(c) for c in experiment.get("collaboration_ids") or []})
    who = next((stores["collaborations"][c]["name"] for c in collaborations if c in stores["collaborations"]),
               None) or experiment.get("name") or spec.get("experiment_name")
    return " / ".join(x for x in (who, short_journal(paper["journal"])) if x)


def new_source(spec: dict, paper: dict, stores: dict, excerpt: str) -> dict:
    given = spec.get("source")
    if given:
        known(given, SOURCE_KEYS, "source")
        for key in ("url", "title", "publisher", "source_type"):
            if not given.get(key):
                raise Rejected(f"`source.{key}` is required")
        if given["source_type"] in ROSTER_SOURCES:
            raise Rejected(f"a {given['source_type']} source holds no text to quote")
        host = (urllib.parse.urlsplit(given["url"]).hostname or "").lower()
        if given["source_type"] == "pdg" and host != "pdg.lbl.gov":
            raise Rejected("a PDG listing is quoted from pdg.lbl.gov")
        url, title, publisher, kind = permitted(given["url"]), given["title"], given["publisher"], given["source_type"]
        date = given.get("date") or ai.TODAY[:4]
        same = next((r for r in stores["sources"].values()
                     if (r.get("url") or "").rstrip("/") == url.rstrip("/")
                     and r.get("source_type") not in ROSTER_SOURCES), None)
        if same:
            return same
        reference = {} if kind == "pdg" else {"arxiv": paper["arxiv"], "doi": paper["doi"]}
    else:
        url, title, publisher = paper["url"], paper["title"], publisher_of(spec, paper, stores)
        kind = "journal_article" if paper["journal"] or not paper["arxiv"] else "arxiv"
        date = paper["date"][:7]
        reference = {"arxiv": paper["arxiv"], "doi": paper["doi"], "journal": paper["journal"]}
    return ai.source_record(source_slug(spec["slug"], stores), title=title, url=url, publisher=publisher,
                            source_type=kind, date=date, reference=reference, excerpt=excerpt)


# ------------------------------------------------------------------- import

def load_stores(data: Path) -> dict:
    def read(name):
        rows = (json.loads(p.read_text()) for p in (data / name).glob("*.json"))
        return {r["id"] if "id" in r else r["slug"]: r for r in rows}

    return {k: read(k) for k in ("sources", "results", "experiments", "collaborations", "plots", "measurements")}


def build_record(spec: dict, stores: dict, data: Path, replace: bool) -> tuple[dict, dict | None, list[str]]:
    """(measurement record, new source record or None, notes) for one spec."""
    known(spec, SPEC_KEYS, str(spec.get("slug") if isinstance(spec, dict) else "spec"))
    slug = str(spec.get("slug"))
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]*-(?:19|20)\d\d-[a-z0-9-]+", slug):
        raise Rejected(f"`slug` is <experiment>-<year>-<plot-word>, not {slug!r}")
    for key in ("plot", "label", "short_label", "points"):
        if not spec.get(key):
            raise Rejected(f"`{key}` is required")
    plot = stores["plots"].get(spec["plot"])
    if plot is None or plot.get("adapter"):
        raise Rejected(f"no plot {spec['plot']!r} takes measurement files")
    panels = {p["id"]: p for p in plot["panels"]}
    path = data / "measurements" / f"{slug}.json"
    old = json.loads(path.read_text()) if path.exists() else None

    notes: list[str] = []
    paper = paper_of(spec, notes)
    result_id = result_of(spec, paper, stores)
    points = [dict(p) if isinstance(p, dict) else p for p in spec["points"]]
    for point in points:
        known(point, POINT_KEYS, f"point {point.get('key') if isinstance(point, dict) else point!r}")
        what = f"point {point.get('key')!r}"
        panel = panels.get(point.get("panel"))
        if panel is None:
            raise Rejected(f"{what}: the plot {spec['plot']} has the panels {list(panels)}")
        if point.get("series") not in {s["id"] for s in panel["series"]}:
            raise Rejected(f"{what}: the panel's series are {[s['id'] for s in panel['series']]}")
        unit = (panel.get("y") or {}).get("unit")
        if point.get("unit", unit) != unit:
            raise Rejected(f"{what}: the panel's unit is {unit!r}; store the number in it (see `conversion`)")
        point["unit"] = unit
        level = point.get("level")
        percent = re.search(r"([\d.]+)\s*%", str((level or {}).get("display") or ""))
        if percent and not math.isclose(float(percent.group(1)) / 100, level.get("value") or 0, rel_tol=1e-3):
            raise Rejected(f"{what}: `level.display` {level['display']!r} and `level.value` {level.get('value')} differ")
        scaled = all(rule.get("rule") == "scale" for rule in (axis_conversion(point, a) for a in "xy") if rule)
        point.setdefault("confidence", "verified" if scaled else "derived")
        point["verified_at"] = ai.TODAY
        if point.get("kind") == "curve":
            fill_curve(point, what)
        fill_numbers(point, stores["measurements"], what)

    # The source: one the Atlas has for this paper, if it prints every quote; else a new one.
    created = None
    if spec.get("sources"):
        missing = [s for s in spec["sources"] if s not in stores["sources"]]
        if missing:
            raise Rejected(f"not sources of the Atlas: {', '.join(missing)}")
        tries = [[stores["sources"][s] for s in spec["sources"]]]
    else:
        tries = [] if spec.get("source") else [[r] for r in candidates(paper, result_id, stores)]
        fresh = new_source(spec, paper, stores, str(points[0].get("quote") or "")[:ai.MAX_QUOTE])
        if old and len(old.get("sources") or []) == 1 and old["sources"][0] in stores["sources"]:
            tries.insert(0, [stores["sources"][old["sources"][0]]])
        tries.append([fresh])
        if fresh["id"] not in stores["sources"]:
            created = fresh

    failure, chosen, fetched = None, None, {}
    for group in tries:
        try:
            texts = {}
            for record in group:
                if record["id"] not in fetched:
                    fetched[record["id"]] = source_texts(record)
                texts.update(fetched[record["id"]])
            for point in points:
                if "sources" in point:
                    missing = [s for s in point["sources"] if s not in stores["sources"]]
                    if missing or not point["sources"]:
                        raise Rejected(f"point {point['key']!r}: not sources of the Atlas: {missing}")
                    own = {}
                    for source_id in point["sources"]:
                        own.update(source_texts(stores["sources"][source_id]))
                else:
                    own = texts
                check_quote(own, point, panels[point["panel"]], f"point {point.get('key')!r}")
        except Rejected as error:
            failure = error
            continue
        chosen = group
        break
    if chosen is None:
        raise failure
    if created is not None and created is not chosen[0]:
        created = None
    elif created is not None:
        if any(same_paper(r, paper) for r in stores["sources"].values()):
            notes.append("the Atlas has a source of this paper that does not print the quote, so a new one is added")

    if created is not None and created["url"] == paper["url"] and paper["arxiv"] \
            and not any("/pdf/" in url for url in fetched[created["id"]]):
        created["retrieval"] = "partial"                        # the paper itself could not be read
    date = date_of(spec, paper, fetched[chosen[0]["id"]])
    if date["date"][:4] not in slug:
        notes.append(f"the slug's year is not the year of the date {date['date']}")
    for point in points:
        quote = str(point.get("quote"))
        if point.get("kind") == "value" and not point.get("uncertainties") and re.search(r"±|\\pm", quote):
            notes.append(f"point {point['key']}: the quote has a ± but no uncertainty is entered")
    here = {(p["panel"], p["series"]) for p in points if p.get("draw") is not False}
    for other, have in sorted(stores["measurements"].items()):
        if other != slug and have.get("plot") == spec["plot"] and not have.get("superseded_by") \
                and spec.get("experiment_id") and have.get("experiment_id") == spec["experiment_id"] \
                and here & {(p.get("panel"), p.get("series")) for p in have.get("points") or []}:
            notes.append(f"{other} ({have.get('date')}) is also current in the same series: if the later paper says "
                         f"it replaces the earlier one, give the earlier file `superseded_by`")
    record = {
        **date, "experiment_id": spec.get("experiment_id"), "experiment_name": spec.get("experiment_name"),
        "label": spec["label"], "paper": {k: paper[k] for k in ("arxiv", "doi", "journal", "title")},
        "plot": spec["plot"], "points": points, "result_id": result_id, "role": spec.get("role", "data"),
        "schema": schema.SCHEMA_TAG, "short_label": spec["short_label"], "slug": slug,
        "sources": [r["id"] for r in chosen], "superseded_by": spec.get("superseded_by"), "type": "measurement",
    }
    if old is not None and dump_json(old) != dump_json(record) and not replace:
        raise Rejected(f"measurements/{slug}.json exists and differs; --replace to overwrite it")
    return record, created, notes


def validate_staged(data: Path, files: dict[str, str], day: str) -> list[str]:
    """The errors the validator has with `files` in place that it does not have without."""
    with tempfile.TemporaryDirectory() as temporary:
        staged = Path(temporary) / "atlas"
        shutil.copytree(data, staged)

        def errors():
            found = validate.validate_atlas(load.load_atlas(staged), build_date=day)
            return [str(f) for f in validate.errors(found)]

        for name, text in files.items():
            (staged / name).parent.mkdir(parents=True, exist_ok=True)
            (staged / name).write_text(text, encoding="utf-8")
        # The plot rules alone first: they take a second and name most mistakes.
        context = validate._Context(atlas=load.load_atlas(staged), build_date=schema.as_date(day),
                                    raw=validate._RawIndex(), selection=day[:7])
        quick = [str(f) for f in plots.check(context) if f.level == validate.ERROR and f.path in files]
        if quick:
            return quick
        after = errors()
        if not after:
            return []
        for name in files:
            if (data / name).exists():
                shutil.copy(data / name, staged / name)
            else:
                (staged / name).unlink()
        before = set(errors())
        return [e for e in after if e not in before]


def cmd_import(args) -> int:
    data = Path(args.data)
    specs = json.loads(Path(args.spec).read_text(encoding="utf-8"))
    specs = specs if isinstance(specs, list) else [specs]
    stores = load_stores(data)
    files: dict[str, str] = {}
    failed = 0
    for spec in specs:
        name = spec.get("slug") if isinstance(spec, dict) else None
        try:
            record, source, notes = build_record(spec, stores, data, args.replace)
            if f"measurements/{record['slug']}.json" in files:
                raise Rejected("this slug is in the spec file twice")
        except (Rejected, KeyError, TypeError, AttributeError, ValueError) as error:
            failed += 1
            print(f"REJECTED {name} - {type(error).__name__ + ': ' if not isinstance(error, Rejected) else ''}{error}")
            continue
        if source is not None:
            files[f"sources/{source['id'].split(':', 1)[1]}.json"] = dump_json(source)
            stores["sources"][source["id"]] = source
        files[f"measurements/{record['slug']}.json"] = dump_json(record)
        stores["measurements"][record["slug"]] = record
        print(f"OK       {record['slug']}  {record['date']}  {len(record['points'])} point(s)  "
              f"{record['sources'][0]}{' (new)' if source else ''}  result: {record['result_id']}")
        for note in notes:
            print(f"  note: {note}")
    if not failed:
        for error in validate_staged(data, files, args.build_date):
            failed += 1
            print(f"REJECTED by the validator: {error}")
    if failed:
        print("Nothing was written.")
        return 1
    changed = [n for n, text in files.items()
               if not (data / n).exists() or (data / n).read_text(encoding="utf-8") != text]
    for name in changed:
        if not args.dry_run:
            (data / name).parent.mkdir(parents=True, exist_ok=True)
            (data / name).write_text(files[name], encoding="utf-8")
        print(f"{'would write' if args.dry_run else 'wrote'} {data / name}")
    if not changed:
        print("unchanged: the files already say this")
    return 0


def cmd_supersede(args) -> int:
    """Say that a later file replaces an earlier one, without the earlier file's spec."""
    data = Path(args.data)
    records = load_stores(data)["measurements"]
    missing = [s for s in (args.old, args.new) if s not in records]
    if missing:
        raise Rejected(f"no measurement file {', '.join(missing)}")
    name = f"measurements/{args.old}.json"
    text = dump_json({**records[args.old], "superseded_by": args.new})
    errors = validate_staged(data, {name: text}, args.build_date)
    for error in errors:
        print(f"REJECTED by the validator: {error}")
    if errors:
        print("Nothing was written.")
        return 1
    if not args.dry_run:
        (data / name).write_text(text, encoding="utf-8")
    print(f"{'would write' if args.dry_run else 'wrote'} {data / name}")
    return 0


# ------------------------------------------------------------------- the checker's sheet

def _cell(value) -> str:
    return re.sub(r"\s+", " ", str(value)).replace("|", "\\|")


def as_printed(point: dict) -> str:
    """The value as the paper writes it, with what the file says about it."""
    kind = point.get("kind")
    if point.get("draw") is False:
        return f"not drawn: {point.get('why_not')}"
    level = (point.get("level") or {}).get("display")
    if kind in ("value", "limit"):
        parts = [str(point.get("as_written"))]
        parts += [f"{u['type']} {u['as_written']} (-{u['minus']} +{u['plus']})" for u in point.get("uncertainties") or []]
        if kind == "limit":
            parts.append(f"{point.get('side')} limit")
        parts.append(f"stored {point.get('value')!r} {point.get('unit')}".rstrip())
    elif kind == "interval":
        parts = [" to ".join(map(str, point.get("as_written"))), f"stored {point.get('lo')} to {point.get('hi')} "
                 f"{point.get('unit')}".rstrip()]
        if point.get("value_as_written"):
            parts.append(f"best {point['value_as_written']}")
    elif kind == "bound":
        parts = [f"x {point.get('as_written_x')} stored {point.get('x')}",
                 f"y {point.get('as_written_y')} stored {point.get('y')} {point.get('unit')}".rstrip(),
                 f"excluded {point.get('excluded')}"]
    elif kind == "best_fit":
        parts = [f"{a} {(point.get(a) or {}).get('as_written')} stored {(point.get(a) or {}).get('value')} "
                 f"-{(point.get(a) or {}).get('minus')} +{(point.get(a) or {}).get('plus')}" for a in ("x", "y")]
    elif kind == "curve":
        table = point.get("table") or {}
        side = "allowed region" if point.get("allowed") else f"excluded {point.get('excluded')}"
        points = [p for s in point.get("segments") or [] for p in s]
        parts = [f"curve {table.get('name')}: {table.get('rows')} rows, {len(points)} kept, {side}",
                 f"columns x={table.get('columns', {}).get('x')} y={table.get('columns', {}).get('y')}",
                 f"first {points[:1]} last {points[-1:]}", f"table {table.get('url')}",
                 f"sha256 {table.get('sha256')}"]
    else:
        parts = [f"line {point.get('power_law') or (point.get('slope'), point.get('intercept_log10'))} "
                 f"over {point.get('x_range')}"]
    if level:
        parts.append(level)
    if point.get("conversion"):
        parts.append(f"CONVERTED {json.dumps(point['conversion'], ensure_ascii=False, sort_keys=True)}")
    return "; ".join(parts)


def warnings_for(point: dict) -> list[str]:
    out = []
    percent = re.search(r"[\d.]+(?=\s*%)", str((point.get("level") or {}).get("display") or ""))
    if percent and not re.search(rf"(?<![\d.]){re.escape(percent.group(0))}\s*\\?%", str(point.get("quote"))):
        out.append("the confidence level is not in the quote: find it in the paper")
    if point.get("confidence") != "verified":
        out.append(f"confidence {point.get('confidence')}: {point.get('note')}")
    return out


def verify_point(point: dict, sources: list, stores: dict, panels: dict, refetch) -> list[str]:
    """Why this point does not agree with its fetched source; empty when it does."""
    problems = []
    texts: dict[str, str] = {}
    for source_id in point.get("sources", sources):
        try:
            record = stores["sources"].get(source_id)
            if record is None:
                raise Rejected(f"no source {source_id}")
            texts.update(source_texts(record))
        except Rejected as error:
            problems.append(str(error))
    try:
        if texts:
            check_quote(texts, point, panels.get(point.get("panel")) or {}, "quote")
    except Rejected as error:
        problems.append(str(error))
    if point.get("kind") == "curve" and point.get("draw") is not False:
        try:
            table = point["table"]
            body = fetch_bytes(table["url"], refetch)
            if hashlib.sha256(body).hexdigest() != table["sha256"]:
                problems.append("the table's SHA-256 is not the one recorded")
            segments, rows, _ = table_segments(body, table["columns"]["x"], table["columns"]["y"],
                                               curve_factors(point, "curve"), table.get("layout"))
            if segments != point.get("segments") or rows != table.get("rows"):
                problems.append("the points are not the table's")
        except (Rejected, KeyError) as error:
            problems.append(f"table: {error}")
    return problems


def rule_findings(data: Path, day: str) -> list:
    """The plot rules on the files as they are now: stored numbers against `as_written`,
    conversions, levels, references.  A file edited by hand is caught here."""
    context = validate._Context(atlas=load.load_atlas(data), build_date=schema.as_date(day),
                                raw=validate._RawIndex(), selection=day[:7])
    return [f for f in plots.check(context) if f.level == validate.ERROR]


def verify_date(record: dict, stores: dict) -> tuple[list[str], list[str]]:
    """(failures, things to look at) for a file's date and its wording."""
    paper, quote = record.get("paper") or {}, str(record.get("date_quote") or "")
    try:
        if record.get("date_kind") == "preprint" and paper.get("arxiv"):
            found = ai.arxiv_meta(paper["arxiv"])
            if found["date"] != record.get("date"):
                return [f"the listing's first version is {found['date']}, not {record.get('date')}"], []
            if quote == found["date_quote"]:
                return [], []
        elif record.get("date_kind") == "publication" and paper.get("doi"):
            found = ai.crossref_meta(paper["doi"])
            text = ai.raw(f"https://api.crossref.org/works/{urllib.parse.quote(paper['doi'], safe='/')}")
            if quote and quote in text and found["date"] == record.get("date"):
                return [], []
    except (Rejected, KeyError, ValueError) as error:
        return [], [f"date not re-checked: {error}"]
    for source_id in record.get("sources") or []:
        try:
            texts = source_texts(stores["sources"][source_id])
        except (Rejected, KeyError):
            continue
        if quote and any(locate(source, quote) for text in texts.values() for source in forms(text)):
            return [], ["the date wording is in the source; check that it dates this result"]
    return [], ["the date wording was not found by the machine: open its locator and read it"]


def cmd_sheet(args) -> int:
    stores = load_stores(Path(args.data))
    plot = stores["plots"].get(args.plot)
    if plot is None or plot.get("adapter"):
        have = sorted(s for s, p in stores["plots"].items() if not p.get("adapter"))
        print(f"error: no measurement files for a plot {args.plot!r}; the plots are {', '.join(have)}", file=sys.stderr)
        return 1
    records = {s: r for s, r in stores["measurements"].items() if r.get("plot") == args.plot}
    missing = sorted(set(args.only) - set(records))
    if missing or not records:
        print(f"error: {args.plot} has no measurement file {', '.join(missing)}", file=sys.stderr)
        return 1
    records = {s: records[s] for s in sorted(args.only or records)}
    panels = {p["id"]: p for p in plot["panels"]}

    scratch = tempfile.TemporaryDirectory() if args.refetch and not args.offline else None
    refetch = ai.SharedFetcher(Path(scratch.name), retry_429=True) if scratch else None

    findings = rule_findings(Path(args.data), ai.TODAY)

    lines = [f"# Checker's sheet: {plot['title']} ({args.plot}), {ai.TODAY}", "",
             "For each line, open the source and tick the box only if all of these hold: the quote is at the "
             "stated place and is about this quantity; every digit, power of ten and unit; statistical and "
             "systematic not swapped, signs the right way round; the kind (value, limit side, range) and the "
             "confidence level; the definition; the date is the first public one; supersession is what the later "
             "paper says; a conversion redone by hand; a curve compared by eye with the paper's figure.",
             "`machine: ok` says only that the quote and the printed numbers are in the fetched source and that "
             "the stored numbers follow from them. It does not replace you.",
             "Then: name any result that is missing, and look at the whole plot for a point that stands out.", ""]
    failures = total = 0
    for slug, record in records.items():
        paper = record.get("paper") or {}
        who = record.get("experiment_id") or record.get("experiment_name")
        own = [f for f in findings if f.path == f"measurements/{slug}.json"]
        source_paths = {f"sources/{s.split(':', 1)[-1]}.json" for s in record.get("sources") or []}
        date_problems, date_looks = verify_date(record, stores)
        whole = [f"{f.rule}: {f.message}" for f in findings if f.path in source_paths]
        whole += [f"{f.rule}: {f.message}" for f in own if not f.pointer.startswith("/points/")]
        whole += date_problems
        failures += bool(whole)
        lines += ["", f"## {slug}: {record.get('label')}",
                  f"{who}; role {record.get('role')}; arXiv {paper.get('arxiv')}; doi {paper.get('doi')}; "
                  f"{paper.get('title')}",
                  f"[ ] date {record.get('date')} ({record.get('date_kind')}): \"{record.get('date_quote')}\", "
                  f"{record.get('date_locator')}; [ ] superseded_by {record.get('superseded_by')}; "
                  f"result {record.get('result_id')} | machine: "
                  f"{'FAIL ' + _cell('; '.join(whole)) if whole else 'ok'}"
                  + "".join(f" | look: {_cell(w)}" for w in date_looks), ""]
        for index, point in enumerate(record.get("points") or []):
            total += 1
            problems = verify_point(point, record.get("sources") or [], stores, panels, refetch)
            problems += [f"{f.rule}: {f.message}" for f in own if f"{f.pointer}/".startswith(f"/points/{index}/")]
            failures += bool(problems)
            urls = [str((stores["sources"].get(s) or {}).get("url")) for s in point.get("sources", record.get("sources"))]
            tail = [f"machine: {'FAIL ' + _cell('; '.join(problems)) if problems else 'ok'}"]
            tail += [f"look: {_cell(w)}" for w in warnings_for(point)]
            if point.get("definition"):
                tail.append(f"definition: {_cell(point['definition'])}")
            lines.append(" | ".join([
                f"[ ] {slug}#{point.get('key')}", f"{point.get('panel')}/{point.get('series')} {point.get('kind')}",
                _cell(as_printed(point)), f"\"{_cell(point.get('quote'))}\"", _cell(point.get("locator")),
                " ".join(urls), *tail]))
    summary = f"{total} point(s), {failures} line(s) failing the machine check."
    lines += ["", summary]
    if scratch:
        scratch.cleanup()
    text = "\n".join(lines) + "\n"
    if args.out:
        Path(args.out).write_text(text, encoding="utf-8")
        print(f"{summary[:-1]}; sheet written to {args.out}")
    else:
        print(text, end="")
    return 1 if failures else 0


def cmd_table(args) -> int:
    permitted(args.url)
    if not args.url.startswith("https://"):
        raise Rejected("a table is cited by an https address")
    body = fetch_bytes(args.url)
    names, segments = parse_table(body, (args.x, args.y) if args.x and args.y else ())
    info = {"kind": args.kind, "url": args.url, "sha256": hashlib.sha256(body).hexdigest(),
            "rows": sum(map(len, segments))}
    print(f"columns: {names}\nrows: {info['rows']} in {len(segments)} segment(s)\nsha256: {info['sha256']}\n"
          f"first row: {segments[0][0]}")
    if bool(args.x) != bool(args.y):
        raise Rejected("give both --x and --y")
    if args.x:
        kept, _, thinned = table_segments(body, args.x, args.y, layout=args.layout)
        out = json.dumps({"segments": kept, "thinned": thinned,
                          "table": {**info, "columns": {"x": args.x, "y": args.y},
                                    **({"layout": args.layout} if args.layout else {})}}, ensure_ascii=False)
        if args.out:
            Path(args.out).write_text(out + "\n", encoding="utf-8")
            print(f"segments written to {args.out}" + (" (thinned)" if thinned else ""))
        else:
            print(out)
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0], epilog=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--data", default=str(ai.ATLAS), help=argparse.SUPPRESS)
    common.add_argument("--offline", action="store_true", help="read only the cache")
    commands = parser.add_subparsers(dest="command", required=True)
    one = commands.add_parser("import", parents=[common], epilog=__doc__,
                              formatter_class=argparse.RawDescriptionHelpFormatter)
    one.add_argument("spec")
    one.add_argument("--dry-run", action="store_true")
    one.add_argument("--replace", action="store_true", help="overwrite a measurement file that differs")
    one.add_argument("--build-date", default=ai.TODAY)
    one.set_defaults(run=cmd_import)
    sheet = commands.add_parser("sheet", parents=[common])
    sheet.add_argument("plot")
    sheet.add_argument("only", nargs="*", metavar="measurement")
    sheet.add_argument("--refetch", action="store_true", help="download curve tables again")
    sheet.add_argument("--out")
    sheet.set_defaults(run=cmd_sheet)
    old = commands.add_parser("supersede", parents=[common])
    old.add_argument("old")
    old.add_argument("new")
    old.add_argument("--dry-run", action="store_true")
    old.add_argument("--build-date", default=ai.TODAY)
    old.set_defaults(run=cmd_supersede)
    table = commands.add_parser("table", parents=[common])
    table.add_argument("url")
    table.add_argument("--kind", required=True, choices=schema.PLOT_TABLE_KINDS)
    table.add_argument("--x")
    table.add_argument("--y")
    table.add_argument("--layout", choices=("edges",))
    table.add_argument("--out")
    table.set_defaults(run=cmd_table)
    args = parser.parse_args(argv)
    before = ai.FETCH
    if args.offline:
        ai.FETCH = ai.SharedFetcher(ai.CACHE, offline=True)
    try:
        return args.run(args)
    except Rejected as error:
        print("error:", error, file=sys.stderr)
        return 1
    finally:
        if args.offline:
            ai.FETCH = before


if __name__ == "__main__":
    raise SystemExit(main())
