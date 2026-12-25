"""The import tool and the checker's sheet of the physics plots (scripts/atlas_measurements.py).

Everything runs offline, from a cache the tests write themselves (the listing pages and papers
below), against a copy of the real data.  One last test reproduces the three worked files from
the project's shared cache, and is skipped where there is none.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import io
import json
import lzma
import os
import shutil
import struct
import sys
import zipfile
import zlib
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import atlas_freshness  # noqa: E402
import atlas_import as ai  # noqa: E402
import atlas_measurements as am  # noqa: E402
import atlas_quote_check as qc  # noqa: E402
from hepgraph.atlas import load  # noqa: E402

DATA = ROOT / "data" / "atlas"
DAYA, KAMLAND, PROSPECT = "daya-bay-2016-mixing", "kamland-zen-2024-double-beta", "prospect-2018-sterile"
KAMLAND_SOURCE = "kamland-zen-arxiv-2406-complete-dataset"

DAYA_QUOTE = (r"yielded the flavor-mixing angle $\sin^22θ_{13}=0.0841 \pm 0.0027(\mathrm{stat.}) "
              r"\pm 0.0019(\mathrm{syst.})$")
KAMLAND_QUOTE = (r"we obtain a lower limit for the $0\nu\beta\beta$ decay half-life of "
                 r"$T_{1/2}^{0\nu} > 3.8 \times 10^{26}$\,yr at 90\% C.L.")


def listing(title, doi, journal, submitted, abstract):
    return f"""<html><head><meta name="citation_title" content="{title}">
<meta name="citation_doi" content="{doi}"></head><body>
<div class="dateline">[{submitted}]</div><h1 class="title">{title}</h1>
<blockquote class="abstract">{abstract} The rest of this abstract is here so that the page has some length,
as a listing page does, and nothing in it matters to the tests that read it.</blockquote>
<table><tr><td class="tablecell jref">{journal}</td></tr></table></body></html>"""


DAYA_TITLE = ("Measurement of electron antineutrino oscillation based on 1230 days of operation of the "
              "Daya Bay experiment")
DAYA_PAPER = f"""{DAYA_TITLE}
A measurement of electron antineutrino oscillation {DAYA_QUOTE} in the framework of three neutrinos.
The effective splitting was 2.50 × 10−3 eV2 and the old limit on the angle was below −0.15 at the time,
with a decay half-life beyond 3.8 × 1026 yr quoted for comparison. Masses are given in meV here. {"filler " * 20}"""
KAMLAND_TITLE = "Search for Majorana Neutrinos with the Complete KamLAND-Zen Dataset"

PAGES = {
    "https://arxiv.org/abs/1610.04802": listing(DAYA_TITLE, "10.1103/PhysRevD.95.072006",
                                                "Phys. Rev. D 95, 072006 (2017)", "Submitted on 16 Oct 2016",
                                                DAYA_QUOTE),
    "https://arxiv.org/pdf/1610.04802": DAYA_PAPER,
    "https://arxiv.org/abs/2406.11438": listing(KAMLAND_TITLE, "10.1103/jkf6-48j8",
                                                "Phys. Rev. Lett. 135, 262501 (2025)",
                                                "Submitted on 17 Jun 2024 (v1)", KAMLAND_QUOTE),
    "https://arxiv.org/pdf/2406.11438": f"{KAMLAND_TITLE}\n{KAMLAND_QUOTE}\n" + "filler " * 40,
}


def cache_page(fetcher, url, body: str, content_type="text/html"):
    raw, meta, text = fetcher._paths(url)
    raw.write_bytes(body.encode())
    if content_type == "text/html" and body.startswith("<"):
        text.write_text(qc.extract_text(body.encode(), content_type, raw))
    else:
        text.write_text(body)
    meta.write_text(json.dumps({"url": url, "final_url": url, "status": 200, "content_type": content_type}))


@pytest.fixture
def cache(tmp_path, monkeypatch):
    fetcher = ai.SharedFetcher(tmp_path / "cache", offline=True)
    for url, body in PAGES.items():
        cache_page(fetcher, url, body)
    monkeypatch.setattr(ai, "FETCH", fetcher)
    monkeypatch.setattr(ai, "CACHE", tmp_path / "cache")        # what --offline opens
    monkeypatch.setattr(ai, "TODAY", "2026-12-22")
    return fetcher


@pytest.fixture(scope="module")
def pristine(tmp_path_factory):
    """The real data with no measurement file but the worked curve, so that research entered since
    does not change what an import of the worked files is told."""
    data = tmp_path_factory.mktemp("atlas") / "atlas"
    shutil.copytree(DATA, data)
    # Every researched file goes too (their papers are not in the test cache); PROSPECT stays.
    for path in (data / "measurements").glob("*.json"):
        if path.stem != PROSPECT:
            path.unlink()
    (data / "sources" / "plots-daya-bay-2016.json").unlink()
    # With so few files no panel can be full, so the plots are drafts here.
    for path in (data / "plots").glob("*.json"):
        path.write_text(am.dump_json({**json.loads(path.read_text()), "status": "draft"}), encoding="utf-8")
    return data


def worked(slug) -> bytes:
    """A worked file as its import writes it: a later result may since have marked it superseded."""
    record = json.loads((DATA / "measurements" / f"{slug}.json").read_text())
    record["superseded_by"] = None
    return am.dump_json(record).encode()


@pytest.fixture
def data(pristine):
    """`pristine`, put back as it was afterwards."""
    before = {p: p.read_bytes() for d in ("measurements", "sources") for p in (pristine / d).glob("*.json")}
    yield pristine
    for d in ("measurements", "sources"):
        for path in (pristine / d).glob("*.json"):
            if path not in before:
                path.unlink()
            elif path.read_bytes() != before[path]:
                path.write_bytes(before[path])


def daya_spec(**point):
    one = {"key": "theta13", "panel": "theta13", "series": "daya-bay", "kind": "value", "as_written": "0.0841",
           "uncertainties": [{"type": "stat", "as_written": "0.0027"}, {"type": "syst", "as_written": "0.0019"}],
           "quote": DAYA_QUOTE, "locator": "arXiv:1610.04802, abstract", **point}
    return {"slug": DAYA, "plot": "neutrino-mixing", "label": "Daya Bay, 1230 days (2016)",
            "short_label": "Daya Bay 2016", "experiment_id": "experiment:daya-bay", "arxiv": "1610.04802",
            "points": [one]}


def kamland_spec():
    return {"slug": KAMLAND, "plot": "double-beta-decay", "label": "KamLAND-Zen, complete dataset (2024)",
            "short_label": "KamLAND-Zen 2024", "experiment_id": "experiment:kamland-zen", "arxiv": "2406.11438",
            "points": [{"key": "xe136", "panel": "main", "series": "xe136", "kind": "limit", "side": "lower",
                        "as_written": r"3.8 \times 10^{26}", "quote": KAMLAND_QUOTE,
                        "level": {"value": 0.9, "display": "90% CL", "method": None},
                        "locator": "arXiv:2406.11438, abstract (version 2)", "priority": 2}]}


def run_import(tmp_path, data, spec, *extra):
    path = tmp_path / "spec.json"
    path.write_text(json.dumps(spec, ensure_ascii=False))
    return am.main(["import", str(path), "--data", str(data), *extra])


def listing_of(data):
    return {str(p.relative_to(data)): p.read_bytes() for d in ("measurements", "sources")
            for p in (data / d).glob("*.json")}


# ------------------------------------------------------------------- the worked files

def test_the_worked_value_file_is_reproduced_byte_for_byte(cache, data, tmp_path, capsys):
    before = listing_of(data)
    assert run_import(tmp_path, data, daya_spec(), "--dry-run", "--offline") == 0
    assert listing_of(data) == before and "would write" in capsys.readouterr().out
    assert run_import(tmp_path, data, daya_spec(), "--offline") == 0
    for name in (f"measurements/{DAYA}.json", "sources/plots-daya-bay-2016.json"):
        expected = worked(DAYA) if name == f"measurements/{DAYA}.json" else (DATA / name).read_bytes()
        assert (data / name).read_bytes() == expected, name
    capsys.readouterr()
    assert run_import(tmp_path, data, daya_spec()) == 0
    assert "unchanged" in capsys.readouterr().out


def test_an_existing_source_of_the_paper_is_reused(cache, data, tmp_path, capsys):
    before = listing_of(data)
    assert run_import(tmp_path, data, kamland_spec()) == 0
    after = listing_of(data)
    assert set(after) - set(before) == {f"measurements/{KAMLAND}.json"}           # no second source
    assert after[f"measurements/{KAMLAND}.json"] == (DATA / "measurements" / f"{KAMLAND}.json").read_bytes()
    assert KAMLAND_SOURCE in capsys.readouterr().out


def test_a_roster_source_is_never_reused():
    paper = {"arxiv": "1610.04802", "doi": "10.1103/x"}
    sources = {f"src:{kind}": {"id": f"src:{kind}", "source_type": kind, "url": "https://arxiv.org/abs/1610.04802",
                               "reference": {"arxiv": "1610.04802"}}
               for kind in ("openalex_record", "inspire_literature_record", "arxiv")}
    found = am.candidates(paper, None, {"results": {}, "sources": sources})
    assert [r["id"] for r in found] == ["src:arxiv"]
    assert am.source_slug(DAYA, {"sources": {}}) == "plots-daya-bay-2016"
    assert am.source_slug(KAMLAND, {"sources": {"src:plots-kamland-zen-2024": {}}}) == "plots-kamland-zen-2024-2"


# ------------------------------------------------------------------- refusals

CHANGED = {
    "a changed digit": dict(quote=DAYA_QUOTE.replace("0.0841", "0.0842"), as_written="0.0842"),
    "a changed word": dict(quote=DAYA_QUOTE.replace("yielded", "gave")),
    "a moved decimal point": dict(quote=DAYA_QUOTE.replace("0.0027", "0.0.027")),
    "a word cut short": dict(quote=DAYA_QUOTE[3:]),
    "a number cut at the end of the quote": dict(
        quote=DAYA_QUOTE[:DAYA_QUOTE.index("0.0841") + 5], as_written="0.084", uncertainties=[]),
    "a number cut out of the quoted one": dict(as_written="0.084", uncertainties=[]),
    "a number that is not in the quote": dict(as_written="0.085", uncertainties=[]),
    "a stored number that is not the printed one": dict(value=0.0814),
    "an uncertainty that is not the printed one": dict(
        uncertainties=[{"type": "stat", "as_written": "0.0027", "minus": 0.0072, "plus": 0.0072}]),
    "a lost minus sign": dict(quote="the angle was below 0.15", as_written="0.15", uncertainties=[]),
    "a power of ten left behind": dict(quote="a decay half-life beyond 3.8", as_written="3.8", uncertainties=[]),
    "another unit's capital": dict(quote="Masses are given in MeV here"),
}


@pytest.mark.parametrize("case", sorted(CHANGED))
def test_what_the_source_does_not_print_is_refused(cache, data, tmp_path, capsys, case):
    before = listing_of(data)
    assert run_import(tmp_path, data, daya_spec(**CHANGED[case])) == 1
    out = capsys.readouterr().out
    assert "REJECTED" in out and "Nothing was written." in out, out
    assert listing_of(data) == before


def test_quotes_are_word_for_word_with_marked_elisions_only():
    source = am.forms("The half-life is longer than 3.8 × 1026 yr at 90% con-\nfidence level for xenon.")[0]
    assert am.locate(source, "half-life is longer than 3.8 × 10²⁶ yr")
    assert am.locate(source, "The half-life is longer ... at 90% confidence level")
    assert not am.locate(source, "at 90% confidence level ... The half-life is longer")     # out of order
    assert not am.locate(source, "half-life is longer than 3.8 ... xenon")                  # a part too short
    assert not am.locate(source, "half life is longer than")                               # not word for word
    assert not am.locate(source, "half-life is shorter than")                              # a changed word
    assert not am.locate(source, "half-Life is longer than")                               # capitals count
    assert not am.locate(source, "half-life is longer than 3.8 × 10")                      # ends inside 10²⁶


WRONG = {
    "title": ({"title": "Measurement of something else"}, "the listing's title"),
    "date": ({"date": "2016-10-17"}, "the listing's date"),
    "a misspelt field": ({"expriment_name": "x"}, "unknown field"),
    "a DOI of another paper": ({"doi": "10.1103/other"}, "gives the DOI"),
    "inspirehep": ({"source": {"url": "https://inspirehep.net/literature/1", "title": "t", "publisher": "p",
                               "source_type": "arxiv"}}, "never used as a source"),
    "wikipedia": ({"source": {"url": "https://en.wikipedia.org/wiki/x", "title": "t", "publisher": "p",
                              "source_type": "arxiv"}}, "never used as a source"),
    "a listing that is not PDG's": ({"source": {"url": "https://example.org/x", "title": "t", "publisher": "p",
                                                "source_type": "pdg"}}, "pdg.lbl.gov"),
}


@pytest.mark.parametrize("case", sorted(WRONG))
def test_wrong_spec_fields_are_refused(cache, data, tmp_path, capsys, case):
    change, words = WRONG[case]
    before = listing_of(data)
    assert run_import(tmp_path, data, {**daya_spec(), **change}) == 1
    assert words in capsys.readouterr().out
    assert listing_of(data) == before


SLIPS = {
    "a minus sign left behind": ("x = \u22120.15 was found", "0.15", ""),
    "a spaced minus sign left behind": ("x = \u2212 0.15 was found", "0.15", ""),
    "another occurrence has the power": ("above 3.8 \u00d7 10^26 yr at 3.8 sigma", "3.8", "yr"),
    "a power of ten that is not the unit's": ("a splitting of 0.75 \u00d7 10^-4 eV2", "0.75", "10^-5 eV^2"),
}


@pytest.mark.parametrize("case", sorted(SLIPS))
def test_a_number_that_means_something_else_is_refused(case):
    source, number, unit = SLIPS[case]
    quote = source.split(" \u00d7 10^26")[0]
    point = {"kind": "value", "as_written": number, "quote": quote}
    with pytest.raises(am.Rejected):
        am.check_quote({"u": source}, point, {"y": {"unit": unit}}, "p")


def test_signs_ranges_and_the_units_own_power_are_accepted():
    for source, number, unit in (("x = \u22120.15 was found", "\u22120.15", ""),
                                 ("between 1.2 - 1.5 units", "1.5", ""),
                                 ("in the range 1.2-1.5 units", "1.5", ""),
                                 ("a splitting of 7.5 \u00d7 10^-5 eV2", "7.5", "10^-5 eV^2")):
        point = {"kind": "value", "as_written": number, "quote": source}
        assert am.check_quote({"u": source}, point, {"y": {"unit": unit}}, "p") == "u"


def test_the_unit_is_the_panels(cache, data, tmp_path, capsys):
    assert run_import(tmp_path, data, daya_spec(unit="eV")) == 1
    assert "the panel's unit" in capsys.readouterr().out


def test_a_validator_error_writes_nothing(cache, data, tmp_path, capsys):
    before = listing_of(data)
    spec = {**daya_spec(), "short_label": "A label that is far too long to fit"}
    assert run_import(tmp_path, data, spec) == 1
    assert "REJECTED by the validator" in capsys.readouterr().out
    assert listing_of(data) == before


def test_the_whole_validator_has_the_last_word(cache, data, tmp_path, capsys):
    """A source record that no plot rule looks at still stops the import."""
    url = "https://example.org/listing"
    cache_page(cache, url, DAYA_PAPER, "text/plain")
    before = listing_of(data)
    spec = {**daya_spec(), "source": {"url": url, "title": "t", "publisher": "p", "source_type": "a_blog"}}
    assert run_import(tmp_path, data, spec) == 1
    assert "REJECTED by the validator" in capsys.readouterr().out
    assert listing_of(data) == before


def test_a_file_that_differs_is_not_overwritten(cache, data, tmp_path, capsys):
    target = data / "measurements" / f"{DAYA}.json"
    target.write_bytes(worked(DAYA))
    shutil.copy(DATA / "sources" / "plots-daya-bay-2016.json", data / "sources")
    spec = {**daya_spec(), "label": "Daya Bay (2016)"}
    assert run_import(tmp_path, data, spec) == 1
    assert "--replace" in capsys.readouterr().out and target.read_bytes() == worked(DAYA)
    assert run_import(tmp_path, data, spec, "--replace") == 0
    assert json.loads(target.read_text())["label"] == "Daya Bay (2016)"


def test_a_second_current_result_of_one_experiment_is_pointed_out(data):
    (data / "measurements" / f"{DAYA}.json").write_bytes(worked(DAYA))
    shutil.copy(DATA / "sources" / "plots-daya-bay-2016.json", data / "sources")
    spec = {**daya_spec(), "slug": "daya-bay-2018-mixing"}
    stores = am.load_stores(data)
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(am, "paper_of", lambda spec, notes: {
            "arxiv": "1809.02261", "doi": None, "title": "t", "journal": None, "url": "https://arxiv.org/abs/1809.02261",
            "date": "2018-09-07", "date_kind": "preprint", "date_quote": "q", "date_locator": "l"})
        patch.setattr(am, "source_texts", lambda record: {record["url"]: DAYA_PAPER})
        _, _, notes = am.build_record(spec, stores, data, False)
    assert any(note.startswith(f"{DAYA} (2016-10-16) is also current") for note in notes), notes


# ------------------------------------------------------------------- numbers and tables

def test_numbers_are_worked_out_from_the_printed_strings():
    point = {"kind": "value", "as_written": r"2.50", "uncertainties": [
        {"type": "total", "as_written": "^{+0.06}_{-0.04}"}]}
    am.fill_numbers(point, {}, "p")
    assert point["value"] == 2.5 and point["uncertainties"][0]["minus"] == 0.04 \
        and point["uncertainties"][0]["plus"] == 0.06
    limit = {"kind": "limit", "as_written": "> 5", "conversion": {"rule": "scale", "inputs": {"factor": 1000.0}}}
    am.fill_numbers(limit, {}, "p")
    assert limit["value"] == 5000.0
    interval = {"kind": "interval", "as_written": ["116592057", "3.8 × 10^26"]}
    am.fill_numbers(interval, {}, "p")
    assert interval["lo"] == 116592057 and isinstance(interval["lo"], int) and interval["hi"] == 3.8e26
    converted = {"kind": "value", "as_written": "80.4335", "conversion": {"rule": "scale", "inputs": {"factor": 1000}},
                 "uncertainties": [{"type": "stat", "as_written": "0.0064"}]}
    am.fill_numbers(converted, {}, "p")          # no binary noise from the difference of two large numbers
    assert converted["uncertainties"][0]["minus"] == 6.4 and converted["uncertainties"][0]["plus"] == 6.4


TABLE = "A curve\nmass\tcoupling\tother\n" + "".join(f"{i}\t{i * 2}\t0\n" for i in range(1, 8))
TABLE_URL = "https://arxiv.org/src/0000.00000v1/anc/curve.txt"


def _root_file(graphs: dict, pack=None) -> bytes:
    """A made-up ROOT file: one directory `d` holding the graphs, stored as ROOT streams them."""
    def key(cls, name, parent, data, at):
        text = b"".join(bytes([len(s)]) + s.encode() for s in (cls, name, ""))
        length = 18 + 8 + len(text)
        stored = pack(data) if pack and cls == "TGraph" else data
        head = struct.pack(">ihiIhhii", length + len(stored), 4, len(data), 0, length, 1, at, parent)
        return head + text + stored

    body = key("TDirectoryFile", "d", 4, b"\0" * 4, 64)     # 4: the file itself, no key
    for name, (x, y) in graphs.items():
        obj = struct.pack(">IH", 0, 4) + struct.pack(">I", 0x40000000 | 2) * 1 + b"\0\0"
        obj += (struct.pack(">I", 0x40000000 | 2) + b"\0\0") * 3 + struct.pack(">i", len(x))
        obj += b"".join(b"\1" + struct.pack(f">{len(x)}d", *v) for v in (x, y))
        body += key("TGraph", name, 64, obj, 64 + len(body))
    return b"root" + struct.pack(">iii", 1, 64, 64 + len(body)) + b"\0" * 48 + body


def _zipped(packed: bytes, data: bytes, method=b"ZL") -> bytes:
    return method + b"\x08" + len(packed).to_bytes(3, "little") + len(data).to_bytes(3, "little") + packed


def test_release_files_are_read_as_named_columns():
    release = json.dumps({"KATRIN": {"mixing": [0.1, 0.2], "mass": [3.0, 4.0], "other": [1]}}).encode()
    assert am.table_segments(release, "KATRIN/mixing", "KATRIN/mass") == ([[[0.1, 3.0], [0.2, 4.0]]], 2, False)
    with pytest.raises(am.Rejected, match="no column"):
        am.table_segments(release, "KATRIN/mixing", "KATRIN/nope")
    with pytest.raises(am.Rejected, match="equally long"):
        am.table_segments(release, "KATRIN/mixing", "KATRIN/other")

    x, y = [0.5, 0.25, 0.125] * 40, [1.0, 2.0, 4.0] * 40          # long and repetitive: it compresses
    want = ([[list(pair) for pair in zip(x, y)]], 120, False)
    for pack in (None, lambda d: _zipped(zlib.compress(d), d), lambda d: _zipped(lzma.compress(d), d, b"XZ")):
        body = _root_file({"gr": (x, y)}, pack)
        assert am.table_segments(body, "d/gr:x", "d/gr:y") == want
    # LZ4: twenty literal bytes (a long count), then 219 copied from five back, behind a checksum
    squeezed = b"\0" * 8 + bytes([0xFF, 5]) + b"abcde" * 4 + bytes([5, 0, 200])
    assert am.tf.unpacked(_zipped(squeezed, b"x" * 239, b"L4"), 239) == (b"abcde" * 48)[:239]
    held = io.BytesIO()
    with zipfile.ZipFile(held, "w") as archive:
        archive.writestr("release/limits.root", _root_file({"gr": (x, y)}))
        archive.writestr("release/readme.txt", "x")
    assert am.table_segments(held.getvalue(), "d/gr:x", "d/gr:y") == want
    with pytest.raises(am.Rejected, match="cannot be read"):
        am.table_segments(_root_file({"gr": (x, y)}, lambda d: _zipped(b"?", d, b"??")), "d/gr:x", "d/gr:y")
    assert am.table_name("https://zenodo.org/api/records/1/files/a%20b.json/content") == "a b.json"


def test_a_named_model_is_stored_as_its_line():
    lines = {"qcd": {"points": [{"key": "ksvz", "kind": "line",
                                 "power_law": {"coefficient": 3.9e-10, "exponent": 1}}]}}
    rule = {"rule": "model-line", "inputs": {"line": "qcd#ksvz", "mass": 4e-6}}
    assert am._stored("KSVZ", rule, lines, "y") == pytest.approx(1.56e-15)
    with pytest.raises(am.Rejected):
        am._stored("KSVZ", {"rule": "model-line", "inputs": {"line": "qcd#none", "mass": 4e-6}}, lines, "y")


def test_tables_are_copied_not_typed(cache, tmp_path, capsys):
    cache_page(cache, TABLE_URL, TABLE, "text/plain")
    point = {"table": {"kind": "arxiv_ancillary", "url": TABLE_URL, "licence": "not stated",
                       "columns": {"x": "coupling", "y": "mass"}}}
    am.fill_curve(point, "p")
    assert point["segments"] == [[[i * 2.0, float(i)] for i in range(1, 8)]] and point["thinned"] is False
    assert point["table"]["rows"] == 7 and point["table"]["name"] == "curve.txt"
    assert point["table"]["sha256"] == hashlib.sha256(TABLE.encode()).hexdigest()
    with pytest.raises(am.Rejected, match="segments"):                    # hand-edited points are caught
        am.fill_curve({**point, "segments": [[[2.0, 1.0], [4.0, 2.5]]]}, "p")
    with pytest.raises(am.Rejected, match="no column"):
        am.fill_curve({"table": {**point["table"], "columns": {"x": "nope", "y": "mass"}}}, "p")

    assert am.main(["table", "--kind", "arxiv_ancillary", TABLE_URL, "--x", "1", "--y", "2"]) == 0
    out = capsys.readouterr().out
    assert "['mass', 'coupling', 'other']" in out and point["table"]["sha256"] in out
    assert am.main(["table", "--kind", "hepdata", "https://inspirehep.net/x"]) == 1


def test_long_tables_are_thinned_and_hepdata_json_is_read():
    body = "".join(f"{i} {i}\n" for i in range(1000)).encode()
    segments, rows, thinned = am.table_segments(body, "1", "2")
    assert rows == 1000 and thinned and len(segments[0]) <= 300
    assert segments[0][0] == [0.0, 0.0] and segments[0][-1] == [999.0, 999.0]
    body = json.dumps({"headers": [{"name": "mass"}, {"name": "limit"}],
                       "values": [{"x": [{"value": "9"}], "y": [{"value": "1e-45"}]},
                                  {"x": [{"value": "10"}], "y": [{"value": "2e-45"}]}]}).encode()
    assert am.table_segments(body, "mass", "limit") == ([[[9.0, 1e-45], [10.0, 2e-45]]], 2, False)


def test_a_hepdata_table_is_taken_from_cached_bytes_under_its_own_name(cache):
    url = "https://www.hepdata.net/download/table/ins0000000/90%25%20CL/json"   # made up: nothing is fetched
    body = json.dumps({"headers": [{"name": "sin2"}, {"name": "dm2"}],
                       "values": [{"x": [{"value": "0.1"}], "y": [{"value": "1.5"}]},
                                  {"x": [{"value": "0.2"}], "y": [{"value": "2.5"}]}]})
    cache_page(cache, url, body, "application/json")
    point = {"table": {"kind": "hepdata", "url": url, "licence": "not stated",
                       "columns": {"x": "sin2", "y": "dm2"}}}
    am.fill_curve(point, "p")
    assert point["segments"] == [[[0.1, 1.5], [0.2, 2.5]]] and point["table"]["rows"] == 2
    assert point["table"]["name"] == "90% CL"
    assert point["table"]["sha256"] == hashlib.sha256(body.encode()).hexdigest()


# ------------------------------------------------------------------- the sheet

def test_the_sheet_has_one_checked_line_per_point(cache, data, tmp_path, capsys):
    target = data / "measurements" / f"{DAYA}.json"
    target.write_bytes(worked(DAYA))
    shutil.copy(DATA / "sources" / "plots-daya-bay-2016.json", data / "sources")
    out = tmp_path / "sheet.md"
    assert am.main(["sheet", "neutrino-mixing", DAYA, "--data", str(data), "--offline", "--out", str(out)]) == 0
    lines = [line for line in out.read_text().splitlines() if line.startswith(f"[ ] {DAYA}#")]
    assert len(lines) == 1
    for part in ("0.0841", "stat 0.0027", DAYA_QUOTE.replace("|", "\\|"), "arXiv:1610.04802, abstract",
                 "https://arxiv.org/abs/1610.04802", "machine: ok"):
        assert part in lines[0], part

    good = target.read_text()
    for change, words in (
            (lambda r: r["points"][0].update(value=0.0814), "0.0814 is not what"),
            (lambda r: r["points"][0]["uncertainties"][0].update(plus=0.0072), "is not what '0.0027' says"),
            (lambda r: r.update(date="2015-01-01", date_quote="Submitted on 1 Jan 2015"), "first version is")):
        record = json.loads(good)                                 # the quote still right, a number not
        change(record)
        target.write_text(json.dumps(record))
        capsys.readouterr()
        assert am.main(["sheet", "neutrino-mixing", DAYA, "--data", str(data)]) == 1
        text = capsys.readouterr().out
        assert "machine: FAIL" in text and words in text, text

    record = json.loads(good)                                     # a file edited by hand afterwards
    record["points"][0]["quote"] = record["points"][0]["quote"].replace("0.0027", "0.0072")
    target.write_text(json.dumps(record))
    capsys.readouterr()
    assert am.main(["sheet", "neutrino-mixing", DAYA, "--data", str(data)]) == 1
    text = capsys.readouterr().out
    assert "machine: FAIL" in text and "1 line(s) failing" in text
    assert am.main(["sheet", "wimp-si", "--data", str(data)]) == 1


def test_an_earlier_file_is_superseded_without_its_spec(cache, data, tmp_path, capsys):
    assert run_import(tmp_path, data, daya_spec()) == 0
    later = json.loads((data / "measurements" / f"{DAYA}.json").read_text())
    later.update(slug="daya-bay-2018-mixing", date="2018-09-07",
                 paper={**later["paper"], "arxiv": "1809.02261", "doi": None})
    (data / "measurements" / "daya-bay-2018-mixing.json").write_text(json.dumps(later))
    target = data / "measurements" / f"{DAYA}.json"
    before = target.read_bytes()
    assert am.main(["supersede", "daya-bay-2018-mixing", DAYA, "--data", str(data)]) == 1     # backwards
    assert target.read_bytes() == before
    assert am.main(["supersede", DAYA, "daya-bay-2018-mixing", "--data", str(data)]) == 0
    assert json.loads(target.read_text())["superseded_by"] == "daya-bay-2018-mixing"


# ------------------------------------------------------------------- the other two ways in

CROSSREF = "https://api.crossref.org/works/10.1103/other.1"


@pytest.mark.parametrize("between", [" ", ", "])
def test_a_listing_with_an_addendum_keeps_the_first_doi(cache, data, tmp_path, capsys, between):
    """arXiv lists two DOIs for a paper with an addendum; a record holds one."""
    cache_page(cache, "https://arxiv.org/abs/1610.04802",
               listing(DAYA_TITLE, f"10.1103/PhysRevD.95.072006{between}10.1103/other.2", "Phys. Rev. D 95, 072006 (2017)",
                       "Submitted on 16 Oct 2016", DAYA_QUOTE))
    assert run_import(tmp_path, data, daya_spec()) == 0, capsys.readouterr().out
    record = json.loads((data / "measurements" / f"{DAYA}.json").read_text())
    assert record["paper"]["doi"] == "10.1103/PhysRevD.95.072006"


def test_a_paper_with_only_a_doi(cache, data, tmp_path, capsys):
    message = {"title": [DAYA_TITLE], "published-print": {"date-parts": [[1998, 9]]}, "volume": "1", "page": "2",
               "container-title": ["Phys. Rev. Lett."], "abstract": f"<p>{DAYA_PAPER}</p>"}
    cache_page(cache, CROSSREF, json.dumps({"message": message}, separators=(",", ":")), "application/json")
    cache_page(cache, "https://doi.org/10.1103/other.1", DAYA_PAPER, "text/plain")
    spec = daya_spec(locator="doi:10.1103/other.1, abstract")
    del spec["arxiv"]
    spec.update(slug="daya-bay-1998-mixing", doi="10.1103/other.1")
    assert run_import(tmp_path, data, spec) == 0, capsys.readouterr().out
    record = json.loads((data / "measurements" / "daya-bay-1998-mixing.json").read_text())
    assert (record["date"], record["date_kind"]) == ("1998-09", "publication")
    assert am.main(["sheet", "neutrino-mixing", "daya-bay-1998-mixing", "--data", str(data)]) == 0


def test_a_title_the_listing_garbles_is_kept_as_given(cache, data, tmp_path, capsys):
    garbled = DAYA_TITLE[:1] + "\ufffd" + DAYA_TITLE[2:]       # a letter lost in the listing's encoding
    message = {"title": [garbled], "published-print": {"date-parts": [[1998, 9]]}}
    cache_page(cache, CROSSREF, json.dumps({"message": message}, separators=(",", ":")), "application/json")
    cache_page(cache, "https://doi.org/10.1103/other.1", DAYA_PAPER, "text/plain")
    spec = daya_spec(locator="doi:10.1103/other.1, abstract")
    del spec["arxiv"]
    spec.update(slug="daya-bay-1998-mixing", doi="10.1103/other.1", title=DAYA_TITLE)
    assert run_import(tmp_path, data, spec) == 0, capsys.readouterr().out
    record = json.loads((data / "measurements" / "daya-bay-1998-mixing.json").read_text())
    assert record["paper"]["title"] == DAYA_TITLE


def test_a_value_from_the_particle_data_group_listing(cache, data, tmp_path, capsys):
    url = "https://pdg.lbl.gov/2004/listings/x000.pdf"
    cache_page(cache, url, DAYA_PAPER, "text/plain")
    spec = {**daya_spec(), "source": {"url": url, "title": "PDG listing 2004", "publisher": "Particle Data Group",
                                      "source_type": "pdg", "date": "2004"}}
    (data / "measurements" / f"{DAYA}.json").unlink(missing_ok=True)
    assert run_import(tmp_path, data, spec) == 0, capsys.readouterr().out
    record = json.loads((data / "measurements" / f"{DAYA}.json").read_text())
    source = json.loads((data / "sources" / f"{record['sources'][0][4:]}.json").read_text())
    assert source["url"] == url and source["source_type"] == "pdg" and not source["reference"]


# ------------------------------------------------------------------- freshness

def test_a_published_plot_with_nothing_new_is_named():
    atlas = load.load_atlas(DATA)
    # Only the 2016 file, so the plot's newest point does not move as batches add later ones.
    atlas.measurements = {DAYA: {**atlas.measurements[DAYA], "superseded_by": None}}
    atlas.plots["neutrino-mixing"]["status"] = "published"
    named = lambda day: [r for r in atlas_freshness.stale_plots(atlas, day) if "neutrino-mixing" in r]  # noqa: E731
    assert named(dt.date(2017, 10, 1)) == []
    assert named(dt.date(2018, 1, 1)) == ["`neutrino-mixing`: its newest point is Daya Bay, 1230 days (2016), 2016-10-16"]
    atlas.plots["neutrino-mixing"]["status"] = "draft"
    assert named(dt.date(2030, 1, 1)) == []


# ------------------------------------------------------------------- the real papers

SHARED = Path(os.environ.get("HEP_ATLAS_CACHE", ROOT / "work" / "atlas-cache"))
NEEDED = ["https://arxiv.org/abs/1806.02784", "https://arxiv.org/pdf/1806.02784",
          "https://arxiv.org/src/1806.02784v4/anc/Exclusion_95.txt", "https://arxiv.org/abs/1610.04802",
          "https://arxiv.org/pdf/1610.04802", "https://arxiv.org/abs/2406.11438", "https://arxiv.org/pdf/2406.11438"]


@pytest.mark.skipif(not all((SHARED / f"{hashlib.sha1(u.encode()).hexdigest()}.meta.json").exists() for u in NEEDED),
                    reason="the three papers are not in the fetch cache")
def test_all_three_worked_files_from_the_real_papers(data, tmp_path, monkeypatch):
    monkeypatch.setattr(ai, "CACHE", SHARED)
    monkeypatch.setattr(ai, "TODAY", "2026-12-22")
    (data / "measurements" / f"{PROSPECT}.json").unlink()
    shipped = json.loads((DATA / "measurements" / f"{PROSPECT}.json").read_text())
    later = f"measurements/{shipped['superseded_by']}.json"          # the validator needs it there
    (data / later).write_bytes((DATA / later).read_bytes())
    point = {k: v for k, v in shipped["points"][0].items()
             if k not in ("unit", "verified_at", "confidence", "segments", "thinned", "table")}
    point["table"] = {k: shipped["points"][0]["table"][k] for k in ("kind", "url", "columns", "licence")}
    prospect = {k: shipped[k] for k in ("slug", "plot", "label", "short_label", "experiment_id")}
    prospect.update(arxiv="1806.02784", points=[point], superseded_by=shipped["superseded_by"])
    assert run_import(tmp_path, data, [daya_spec(), kamland_spec(), prospect], "--offline") == 0
    for name in (f"measurements/{DAYA}.json", f"measurements/{KAMLAND}.json", f"measurements/{PROSPECT}.json",
                 "sources/plots-daya-bay-2016.json"):
        expected = worked(DAYA) if name == f"measurements/{DAYA}.json" else (DATA / name).read_bytes()
        assert (data / name).read_bytes() == expected, name
