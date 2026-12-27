"""The plot page's pure halves (static/atlas/js/views/plot-model.js and plot-rows.js), run under
Node: each kind of point becomes the right mark and the right words, the axes span the data,
the CSV holds every number, the citation names every paper, and the start-up table of plots is
equal to the definitions.  The page itself is checked in tests/browser_atlas_plots.cjs.
"""
from __future__ import annotations

import csv
import datetime as dt
import io
import json
import math
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, plots, validate

ROOT = Path(__file__).resolve().parent.parent
VIEWS = ROOT / "static" / "atlas" / "js" / "views"
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="node is not installed")

SCRIPT = r"""
import fs from 'node:fs';
const dir = process.argv[1];
const model = await import(`${dir}/plot-model.js`);
const bundles = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = {};
for (const [name, bundle] of Object.entries(bundles)) {
  for (const panel of bundle.panels) {
    const m = model.buildModel(bundle, panel.id);
    if (!m) continue;
    const at = { link: 'https://example.org/x', accessed: '2026-12-22' };
    out[`${name}/${panel.id}`] = {
      items: m.items.map(({ id, kind, valueText, kindText, hollow, shape }) => ({ id, kind, valueText, kindText, hollow, shape })),
      notDrawn: m.notDrawn.map((i) => i.id),
      spec: model.chartSpec(m), compact: model.chartSpec(m, { compact: true }),
      domains: model.domains(m), dodges: Object.fromEntries(model.dodges(m)),
      legend: model.legendFor(m), csv: model.csvText(m, at), citation: model.citationText(m, at),
      bibtex: model.bibtexText(m), method: model.methodLines(m),
      faded: model.fadedByTime(m, { year: 2014 }),
    };
  }
}
console.log(JSON.stringify(out));
"""


def run(script: str, args: list[str], stdin: str = "") -> dict:
    done = subprocess.run([NODE, "--input-type=module", "-e", script, *args], cwd=ROOT, input=stdin,
                          capture_output=True, text=True, timeout=60)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def paper(slug, role="data", arxiv="1"):
    return {"label": slug.upper(), "short_label": slug, "experiment_text": slug, "role": role,
            "paper": {"arxiv": f"2001.{arxiv}", "title": f"Paper {slug}", "doi": None, "journal": None},
            "date": "2012-05-01", "date_kind": "preprint", "sources": [
                {"id": "src:a", "url": "https://example.org", "title": "A"}]}


def point(slug, kind, year, **fields):
    return {"id": f"{slug}#k", "from": slug, "key": "k", "series": "one", "kind": kind, "year": year, "unit": "eV",
            "quote": "q", "locator": "l", "sources": ["src:a"], "bar": None, "bar_from": "none", **fields}


LEVEL = {"value": 0.9, "display": "90% CL", "method": None}


def made_bundle():
    """One panel of each sort with every kind of point."""
    history = [
        point("value", "value", 2010.5, value=2.4, as_written="2.40", bar=[2.31, 2.47], bar_from="quadrature",
              uncertainties=[{"type": "stat", "minus": 0.09, "plus": 0.07, "as_written": "+0.07\n−0.09"},
                             {"type": "syst", "minus": 0.01, "plus": 0.01, "as_written": "0.01"}]),
        point("range", "interval", 2011.5, lo=2.0, hi=3.0, as_written=["2.0", "3.0"], level=LEVEL, bar=[2.0, 3.0],
              bar_from="interval"),
        point("upper", "limit", 2012.5, value=1.5, as_written="1.5", side="upper", level=LEVEL),
        point("lower", "limit", 2014.5, value=3.5, as_written="3.5", side="lower", level=LEVEL),
        point("mean", "value", 2015.5, value=2.5, as_written="2.5", series="band", bar=[2.4, 2.6], uncertainties=[]),
        point("theory", "value", 2016.5, value=2.2, as_written="2.2", series="band", bar=[2.1, 2.3],
              uncertainties=[], span="from_date"),
        point("old", "value", 2004.5, value=2.6, as_written="2.6", uncertainties=[]),
    ]
    plane = [
        point("curve", "curve", 2012.5, segments=[[[1, 1e-3], [10, 1e-4]]], excluded="above", level=LEVEL),
        point("hint", "curve", 2012.5, segments=[[[2, 2e-3], [3, 3e-3]]], allowed=True, level=LEVEL),
        point("dot", "bound", 2012.5, x=5, y=2e-4, as_written_x="5", as_written_y="2e-4", excluded="above", level=LEVEL),
        point("bar", "bound", 2012.5, x=[None, 20], y=3e-4, as_written_x=[None, "20"], as_written_y="3e-4",
              excluded="above", level=LEVEL),
        point("star", "best_fit", 2012.5, x={"value": 4, "minus": 1, "plus": 2, "as_written": "4"},
              y={"value": 5e-3, "as_written": "5e-3"}),
        point("line", "line", 2012.5, power_law={"coefficient": 1e-2, "exponent": -1}, x_range=[1, 100]),
    ]
    papers = {p["from"]: paper(p["from"], arxiv=str(n)) for n, p in enumerate(history + plane)}
    papers["mean"]["role"], papers["theory"]["role"] = "average", "prediction"
    history[-1]["superseded_by"] = "value"
    series = [{"id": "one", "label": "One", "style": 0}, {"id": "band", "label": "Bands", "style": None}]
    gone = point("gone", "value", 2009.5, draw=False, why_not="A test.")
    papers["gone"] = paper("gone", arxiv="99")
    axis = {"domain": None, "offset": 0, "unit": "eV", "label": "Y (eV)"}
    base = {"series": series, "short": "Y", "title": "Y"}
    return {"plot": "made", "title": "Made", "version": "v1", "default_panel": "history", "papers": papers, "panels": [
        {**base, "id": "history", "x": {"kind": "year", "label": "Year"}, "y": {**axis, "kind": "linear"},
         "points": history, "not_drawn": [gone]},
        {**base, "id": "plane", "x": {"kind": "log", "label": "Mass", "unit": "eV"}, "y": {**axis, "kind": "log"},
         "points": plane, "not_drawn": []}]}


def together(files) -> dict:
    """The files of each plot as one bundle, as the loader hands them to the page."""
    found = {}
    for path, bundle in files.items():
        if "panels" not in bundle:
            continue
        panels, papers = [], dict(bundle["papers"])
        for one in bundle["panels"]:
            if "bundle" in one:
                part = files[one["bundle"]]
                papers.update(part["papers"])
                one = part["panel"]
            panels.append(one)
        found[bundle["plot"]] = {**bundle, "panels": panels, "papers": papers}
    return found


@pytest.fixture(scope="module")
def context():
    atlas = load.load_atlas(ROOT / "data" / "atlas")
    return validate._Context(atlas=atlas, build_date=dt.date(2026, 12, 22), raw=validate._RawIndex(),
                             selection="2026-12")


@pytest.fixture(scope="module")
def written(context) -> dict:
    """Every plot of data/atlas, drafts too, as its files are written."""
    return together(plots.build_bundles(context, drafts=True))


@pytest.fixture(scope="module")
def shipped(context) -> dict:
    """The same with the fields that the page fills in."""
    return together({path: plots.unpack(b) if "papers" in b else b
                     for path, b in plots.build_bundles(context, drafts=True).items()})


@pytest.fixture(scope="module")
def made() -> dict:
    return run(SCRIPT, [str(VIEWS)], json.dumps({"made": made_bundle()}))


@pytest.fixture(scope="module")
def real(written) -> dict:
    return run(SCRIPT, [str(VIEWS)], json.dumps(written))


# Every other thing plot.js and plot-topic.js show of a mark, a row or a paper.
SHOWN = r"""
import fs from 'node:fs';
const model = await import(`${process.argv[1]}/plot-model.js`);
const out = {};
for (const [name, bundle] of Object.entries(JSON.parse(fs.readFileSync(0, 'utf8')))) {
  for (const { id } of bundle.panels) {
    const m = model.buildModel(bundle, id);
    const row = ({ point: p, paper, ...entry }) => ({
      id: p.id, from: p.from, key: p.key, unit: p.unit, sources: p.sources, confidence: p.confidence, quote: p.quote,
      locator: p.locator, note: p.note, definition: p.definition, whyNot: p.why_not, written: p.as_written, table: p.table,
      quantity: p.quantity, later: p.superseded_by || null, conversion: model.conversionText(p, m.panel),
      model: model.modelNote(p), name: entry.name, fullName: entry.fullName, date: entry.date, series: entry.series,
      superseded: entry.superseded, paper: paper.paper, experiment: [paper.experiment_id || null, paper.experiment_text],
      result: paper.result_id || null, from_sources: paper.sources.map(({ id, title, url }) => ({ id, title, url })),
    });
    const hidden = ({ note, definition, ...rest }) => rest;
    out[`${name}/${id}`] = [m.items.map(row), m.notDrawn.map(row).map(hidden)];
  }
}
console.log(JSON.stringify(out));
"""


def test_the_page_reads_the_same_from_the_written_files_as_from_the_records(context, written, real):
    """The build leaves out what the page never reads or can fill in (plots.py `pack`): the marks,
    the words, the CSV, the citations and the sources are those of the whole records."""
    whole = {}
    for slug, plot in context.atlas.plots.items():
        whole.update(plots._files(plots._bundle(context.atlas, slug, plot)))
    whole = together(whole)
    assert len(json.dumps(written)) < 0.75 * len(json.dumps(whole))       # the written files are the lean ones
    assert run(SCRIPT, [str(VIEWS)], json.dumps(whole)) == real
    assert run(SHOWN, [str(VIEWS)], json.dumps(whole)) == run(SHOWN, [str(VIEWS)], json.dumps(written))


def test_the_page_fills_in_a_file_as_plots_unpack_does(written, shipped):
    """`filledBundle` against `unpack`, field by field: a field that a file holds (a confidence
    that is not "verified", a source of its own) is never replaced by the usual one."""
    script = r"""
import fs from 'node:fs';
const { filledBundle } = await import(`${process.argv[1]}/plot-model.js`);
const bundles = Object.entries(JSON.parse(fs.readFileSync(0, 'utf8')));
console.log(JSON.stringify(Object.fromEntries(bundles.map(([name, bundle]) => [name, filledBundle(bundle)]))));
"""
    assert any(p["confidence"] != "verified" for b in shipped.values() for one in b["panels"] for p in one["points"])
    assert run(script, [str(VIEWS)], json.dumps(written)) == shipped


def marks(panel, key):
    return {m["id"].split("#")[0]: m for m in panel["spec"][key]}


def test_model_marks_each_kind(made):
    history = made["made/history"]
    points, bands = marks(history, "points"), marks(history, "bands")
    assert (points["upper"]["arrow"], points["lower"]["arrow"]) == ("down", "up")
    assert "yErr" not in points["upper"]
    assert points["value"]["yErr"] == [2.31, 2.47] and points["value"]["yErrInner"] == pytest.approx([2.31, 2.47])
    assert points["range"]["shape"] == "none" and points["range"]["y"] is None and points["range"]["yErr"] == [2.0, 3.0]
    assert bands["mean"]["hatched"] is False and bands["mean"]["x"] is None
    assert bands["theory"]["hatched"] is True and bands["theory"]["x"] == [2016.5, None]
    words = {i["id"].split("#")[0]: (i["valueText"], i["kindText"]) for i in history["items"]}
    assert words["value"] == ("2.40 +0.07 −0.09 (stat) ± 0.01 (syst) eV", "measured")
    assert words["range"] == ("2.0 to 3.0 eV", "range, 90% CL")
    assert words["upper"] == ("less than 1.5 eV", "upper limit, 90% CL")
    assert words["lower"] == ("more than 3.5 eV", "lower limit, 90% CL")
    assert words["mean"][1] == "average" and words["theory"][1] == "prediction"
    assert history["notDrawn"] == ["gone#k"]
    keys = {item.get("text") for group in history["legend"] for item in group["items"]}
    assert {"Hatched band: prediction", "Plain band: average of several experiments",
            "Arrow: a limit; the true value lies that way"} <= keys

    plane = made["made/plane"]
    curves, bounds, dots = marks(plane, "curves"), marks(plane, "bounds"), marks(plane, "points")
    assert curves["curve"]["excluded"] == "above"
    assert curves["hint"]["excluded"] is None and curves["hint"]["dash"]
    assert curves["line"]["segments"] == [[[1, 1e-2], [100, 1e-4]]] and curves["line"]["dash"]
    assert (bounds["dot"]["x"], bounds["dot"]["y"]) == (5, 2e-4) and bounds["bar"]["x"] == [None, 20]
    assert dots["star"]["shape"] == "star" and dots["star"]["hollow"] is True and dots["star"]["xErr"] == [3, 6]
    words = {i["id"].split("#")[0]: i["valueText"] for i in plane["items"]}
    assert words["dot"] == "2e-4 eV at 5 eV"
    assert words["bar"] == "3e-4 eV at up to 20 eV"


def test_an_uncertainty_in_the_last_digits_is_written_as_a_plain_number(real):
    """"0.1183(8)" reads "± 0.0008": neither a power of ten nor a bare 8."""
    words = {i["id"].split("#")[0]: i["valueText"] for i in real["strong-coupling/main"]["items"]}
    assert words["flag-2024-strong-coupling"] == "0.1183 ± 0.0007"
    assert words["alpha-2025-strong-coupling"] == "0.11873 ± 0.00056"
    assert words["h1-2017-strong-coupling"] == "0.1166 ± 0.0019 (syst) ± 0.0024 (theory)"


def test_a_unit_is_said_once(real):
    """A bound whose `as_written` carries the paper's unit does not get the unit twice."""
    rows = [i["valueText"] for i in real["wimp-si/main"]["items"] if i["kind"] == "bound"]
    assert len(rows) == 6
    for text in rows:
        assert text.count("cm") == 1 and text.count("GeV") == 1, text
        assert "cm² at " in text and text.endswith(" GeV/c²"), text


def test_superseded_is_hollow(made):
    points = marks(made["made/history"], "points")
    assert points["old"]["hollow"] is True and points["value"]["hollow"] is False
    keys = {item.get("text") for group in made["made/history"]["legend"] for item in group["items"]}
    assert "Hollow: a later result takes its place" in keys


def test_domains(made, real):
    history = made["made/history"]["domains"]
    assert history["x"] == [2003, 2018]                      # one whole year of margin each side
    assert 0 < history["y"][0] < 1.5 < 3.5 < history["y"][1]  # no false zero
    plane = made["made/plane"]["domains"]
    assert plane["x"] == [1, 100] and plane["y"] == [1e-4, 1e-2]     # whole decades
    # A range far longer than the other bars runs off the plot; every value stays on it.
    split = real["neutrino-mixing/dm2-32"]
    lo, hi = split["domains"]["y"]
    assert split["domains"]["clipped"] and 0.5 < lo and hi < 6
    for mark in split["spec"]["points"]:
        assert mark["y"] is None or lo <= mark["y"] <= hi, mark["id"]
    # Half-lives: decades, with room for the arrows.
    lives = real["double-beta-decay/main"]["domains"]["y"]
    assert all(value == float(f"1e{round(math.log10(value))}") for value in lives)


def test_the_offset_axis_keeps_its_label(shipped):
    offset = made_bundle()
    offset["panels"] = offset["panels"][:1]
    offset["panels"][0]["y"] = {"kind": "linear", "label": "Y − 2 (eV)", "offset": 2, "unit": "eV", "domain": None}
    out = run(SCRIPT, [str(VIEWS)], json.dumps({"made": offset}))["made/history"]
    assert out["compact"]["y"]["label"] == "Y − 2 (eV)"
    assert marks(out, "points")["upper"]["y"] == pytest.approx(-0.5)
    # The words still say the paper's own number.
    assert any(i["valueText"] == "less than 1.5 eV" for i in out["items"])


def test_marks_stand_at_their_values(real, shipped):
    for name, out in real.items():
        slug, panel_id = name.split("/")
        panel = next(p for p in shipped[slug]["panels"] if p["id"] == panel_id)
        if panel["x"]["kind"] != "year":
            continue
        drawn = {p["id"]: p for p in panel["points"]}
        offset = panel["y"].get("offset") or 0
        span = out["spec"]["x"]["domain"][1] - out["spec"]["x"]["domain"][0]
        for mark in out["spec"]["points"]:
            source = drawn[mark["id"]]
            assert abs(mark["x"] - source["year"]) <= 0.01 * span, mark["id"]
            if "value" in source:
                assert mark["y"] == pytest.approx(source["value"] - offset), mark["id"]


def test_marks_that_would_hide_one_another_are_set_apart(real):
    out = real["double-beta-decay/main"]
    moved = out["dodges"]
    claim, igex = "heidelberg-moscow-2002-double-beta#ge76-claim", "igex-2002-double-beta#ge76"
    assert moved[claim] < 0 < moved[igex]
    assert any("set a little apart" in line for line in out["method"])


def test_csv_round_trip(real, shipped):
    for name, out in real.items():
        slug, panel_id = name.split("/")
        panel = next(p for p in shipped[slug]["panels"] if p["id"] == panel_id)
        text = out["csv"].lstrip("﻿")
        rows = list(csv.DictReader(io.StringIO("".join(
            line for line in text.splitlines(keepends=True) if not line.startswith("#")))))
        assert {r["id"] for r in rows} == {p["id"] for p in panel["points"]}, name
        for drawn in panel["points"]:
            cells = [v for row in rows if row["id"] == drawn["id"] for v in row.values()]
            numbers = [float(part) for v in cells for part in v.split("..")
                       if re.fullmatch(r"-?[\d.]+(e[+-]?\d+)?", part)]
            wanted = [drawn.get(k) for k in ("value", "lo", "hi", "x", "y")]
            wanted += [u[side] for u in drawn.get("uncertainties") or [] for side in ("minus", "plus")]
            wanted += [n for segment in drawn.get("segments") or [] for pair in segment for n in pair]
            flat = []
            for number in wanted:
                flat += number if isinstance(number, list) else [number]
                if isinstance(number, dict):
                    flat += [number["value"]]
            for number in flat:
                if isinstance(number, (int, float)):
                    assert any(number == pytest.approx(n, rel=1e-9) for n in numbers), (drawn["id"], number)
            assert all(row["quote"] and row["locator"] for row in rows)


def test_citation_names_every_paper(real, shipped):
    out = real["double-beta-decay/main"]
    panel = shipped["double-beta-decay"]["panels"][0]
    papers = shipped["double-beta-decay"]["papers"]
    for drawn in panel["points"]:
        ident = papers[drawn["from"]]["paper"].get("arxiv") or papers[drawn["from"]]["paper"]["doi"]
        assert ident in out["citation"], drawn["from"]
        assert ident in out["bibtex"], drawn["from"]
    assert "data version" in out["citation"] and "accessed 2026-12-22" in out["citation"]
    assert out["bibtex"].count("@") >= len({p["from"] for p in panel["points"]})


def test_the_year_fades_later_marks(made):
    faded = made["made/history"]["faded"]
    assert faded["marker"] == 2015 and faded["markerText"] == "end of 2014"
    assert set(faded["ids"]) == {"mean#k", "theory#k"}          # the mark of 2014 itself stays
    assert made["made/plane"]["faded"]["ids"] == []


def test_rows_table_is_pure():
    text = (VIEWS / "plot-rows.js").read_text()
    assert re.findall(r"from '([^']+)'", text) == ["../address.js"]
    code = re.sub(r"//.*|/\*.*?\*/", "", text)
    assert not re.search(r"\b(document|window|fetch)\b", code)


def test_static_table_matches_the_data():
    """Publishing a plot is its `status` and its row in PLOTS: the two are equal."""
    rows = run("const r = await import(process.argv[1] + '/plot-rows.js'); console.log(JSON.stringify(r.PLOTS));",
               [str(VIEWS)])
    published = {}
    for path in sorted((ROOT / "data" / "atlas" / "plots").glob("*.json")):
        plot = json.loads(path.read_text())
        if plot["status"] == "published":
            published[plot["slug"]] = plot
    assert set(rows) == set(published)
    for slug, row in rows.items():
        plot = published[slug]
        assert row["slug"] == slug and row["title"] == plot["title"] and row["aliases"] == plot["aliases"]
        assert row.get("page") == plot.get("full_page")
        assert row["panels"] == [{"id": p["id"], "title": p["title"]} for p in plot["panels"]]
        assert row["topics"] == plot["topics"]


# ------------------------------------------------------------- what the data showed up (RM2)

WORDS = r"""
import fs from 'node:fs';
const model = await import(`${process.argv[1]}/plot-model.js`);
const bundle = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = {};
for (const panel of bundle.panels) {
  const m = model.buildModel(bundle, panel.id);
  const spec = model.chartSpec(m);
  out[panel.id] = {
    items: Object.fromEntries([...m.items, ...m.notDrawn].map((i) => [i.id.split('#')[0], {
      name: i.name, fullName: i.fullName, value: i.valueText, note: model.modelNote(i.point),
      conversion: model.conversionText(i.point, panel), tip: model.tipLines(i) }])),
    description: spec.description, labels: [...spec.curves, ...spec.points].map((c) => c.label),
    bars: Object.fromEntries(spec.points.map((p) => [p.id.split('#')[0], { x: p.xErr ?? null, y: p.yErr ?? null }])),
    csv: model.csvText(m, { link: 'x', accessed: '2026-12-22' }), method: model.methodLines(m),
  };
}
out.printed = ['4 6', '14 to 4 6', '11 659 208.0', '80, 420', '116\\,592\\,057'].map(model.printedNumber);
out.powers = ['5.6 × 1022', '1.8E24', '1.6E33', '2.4 × 100', '3.1 × 10−10'].map(model.printedNumber);
console.log(JSON.stringify(out));
"""


def words(history=(), plane=()) -> dict:
    bundle = made_bundle()
    bundle["panels"][0]["points"], bundle["panels"][0]["not_drawn"] = list(history), []
    bundle["panels"][1]["points"] = list(plane)
    bundle["panels"][1]["y"]["label"], bundle["panels"][1]["y"]["unit"] = "Coupling", "GeV^-1"
    for one in plane:
        one["unit"] = "GeV^-1"
    for one in [*history, *plane]:
        bundle["papers"].setdefault(one["from"], paper(one["from"]))
    return run(WORDS, [str(VIEWS)], json.dumps(bundle))


def scaled(factor):
    return {"rule": "scale", "inputs": {"factor": factor}}


def on_line(model, mass):
    return {"rule": "model-line", "inputs": {"line": f"qcd#{model}", "mass": mass}}


def test_a_scanning_gap_is_closed_and_grouped_digits_stay():
    out = words(history=[point("gap", "limit", 1980.5, value=46, as_written="4 6", side="upper", level=LEVEL)])
    assert out["history"]["items"]["gap"]["value"] == "less than 46 eV"
    assert out["printed"] == ["46", "14 to 46", "11 659 208.0", "80420", "116 592 057"]
    assert out["powers"] == ["5.6 × 10²²", "1.8 × 10²⁴", "1.6 × 10³³", "2.4 × 100", "3.1 × 10⁻¹⁰"]


def test_a_point_on_a_model_line_names_the_model():
    out = words(plane=[point("admx", "bound", 2021.5, x=[3.9e-06, 4.1e-06], y=6.20466666665e-16,
                             as_written_x=["3.9", "4.1"], as_written_y="DFSZ", excluded="above", level=LEVEL,
                             conversion={"x": scaled(1e-06), "y": on_line("dfsz", 4.1e-06)})])["plane"]
    item = out["items"]["admx"]
    assert item["value"] == "the DFSZ model’s line at 3.9 × 10⁻⁶ to 4.1 × 10⁻⁶ eV"
    assert "reaching the DFSZ model’s line" in item["note"] and "no coupling value" in item["note"]
    assert item["value"] in item["tip"]
    assert "Coupling: the value of the model line" in item["conversion"] and "undefined" not in " ".join(out["method"])
    assert "no value printed, this is the DFSZ model line" in out["csv"]


def test_the_two_model_lines_have_their_own_names():
    lines = [point("qcd", "line", 2015.5, power_law={"coefficient": c, "exponent": 1}, x_range=[1e-6, 1e-4])
             for c in (3.9e-10, 1.5e-10)]
    for one, key in zip(lines, ("ksvz", "dfsz")):
        one["key"], one["id"] = key, f"qcd#{key}"
    out = words(plane=lines)["plane"]
    assert sorted(out["labels"]) == ["DFSZ", "KSVZ"]


def test_a_converted_number_keeps_the_printed_digits():
    out = words(
        history=[point("tan", "value", 2003.5, value=0.40 / 1.40, as_written="0.40", bar=None,
                       conversion={"rule": "sin2-from-tan2", "inputs": {}},
                       uncertainties=[{"type": "total", "minus": 0.0212765957447, "plus": 0.0309597523219,
                                       "as_written": "+0.044\n-0.031"}])],
        plane=[point("organ", "bound", 2017.5, x=0.00011, y=2.145e-12, as_written_x="110", as_written_y="50",
                     excluded="above", level=LEVEL, conversion={"x": scaled(1e-06), "y": {
                         "rule": "ksvz-multiple", "inputs": {"line": "qcd#ksvz", "mass": 0.00011}}}),
               point("alps", "bound", 2025.5, x=[None, 0.0001], y=1.5e-09, as_written_x=[None, "0.1"],
                     as_written_y="1.5 · 10−9", excluded="above", level=LEVEL,
                     conversion={"x": scaled(0.001)})])
    assert out["history"]["items"]["tan"]["value"] == "0.29 +0.031 −0.021 eV"
    assert out["plane"]["items"]["organ"]["value"] == "2.1 × 10⁻¹² GeV⁻¹ at 1.10 × 10⁻⁴ eV"
    assert out["plane"]["items"]["alps"]["value"] == "1.5 × 10⁻⁹ GeV⁻¹ at up to 1.0 × 10⁻⁴ eV"


def test_a_best_fit_with_one_side_only_is_still_drawn():
    def star(slug, **sides):
        return point(slug, "best_fit", 2012.5, x={"value": 4, "as_written": "4", **sides},
                     y={"value": 5, "as_written": "5", **sides})
    out = words(plane=[star("low", minus=1), star("high", plus=2)])["plane"]
    assert out["items"]["low"]["value"] == "5 −1 GeV⁻¹ at 4 −1 eV"
    assert out["items"]["high"]["value"] == "5 +2 GeV⁻¹ at 4 +2 eV"
    assert out["bars"]["low"] == {"x": [3, 4], "y": [4, 5]} and out["bars"]["high"] == {"x": [4, 6], "y": [5, 7]}


def test_the_summary_does_not_offer_one_channel_as_the_latest_value():
    def value(slug, year, number, **more):
        return point(slug, "value", year, value=number, as_written=str(number), uncertainties=[], **more)
    both = words(history=[value("combined", 2020.5, 125.38), value("diphoton", 2026.5, 125.09, channel="diphoton")])
    assert "Latest of each series: One, 125.38 eV." in both["history"]["description"]
    one = value("paper", 2024.5, 0.0833)
    alone = {**one, "id": "paper#k-h", "key": "k-h", "value": 0.0759, "as_written": "0.0759"}
    assert "Latest of each series: One, 0.0833 eV." in words(history=[one, alone])["history"]["description"]
    only = words(history=[value("old", 2020.5, 125.1, channel="a"), value("new", 2026.5, 125.2, channel="b")])
    assert "Latest of each series: One, 125.2 eV." in only["history"]["description"]


SPEC = r"""
import fs from 'node:fs';
const model = await import(`${process.argv[1]}/plot-model.js`);
const bundle = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = {};
for (const panel of bundle.panels) {
  const m = model.buildModel(bundle, panel.id);
  const spec = model.chartSpec(m);
  out[panel.id] = { labels: Object.fromEntries([...spec.points, ...spec.bounds].map((p) => [p.id, p.label ?? null])),
    replaced: spec.bounds.filter((b) => b.replaced).map((b) => b.id),
    y: model.chartSpec(m, { compact: true }).y.label,
    legend: spec.legend.flatMap((g) => g.items).map((i) => i.text) };
}
console.log(JSON.stringify(out));
"""


def test_one_paper_is_named_once_and_a_replaced_range_is_faint():
    bundle = made_bundle()
    value = point("sno", "value", 2011.5, value=2.0, as_written="2.0", uncertainties=[])
    second = {**value, "id": "sno#b", "key": "b", "value": 2.5, "priority": 1}
    ranged = point("old", "bound", 2012.5, x=[None, 20], y=3e-4, as_written_x=[None, "20"],
                   as_written_y="3e-4", excluded="above", level=LEVEL)
    # A current range with no best value keeps its name, however crowded the plot.
    moscow = point("moscow", "interval", 1980.5, lo=2.0, hi=3.0, as_written=["2.0", "3.0"], level=LEVEL,
                   bar=[2.0, 3.0])
    many = [point(f"m{i}", "value", 1990 + i, value=2.0, as_written="2.0", uncertainties=[]) for i in range(10)]
    bundle["panels"][0]["points"] = [value, second, moscow, *many]
    bundle["panels"][0]["not_drawn"] = []
    bundle["panels"][0]["y"]["label"] = "sin²θ₂₃"
    bundle["panels"][0]["short"] = "θ₂₃"
    bundle["panels"][1]["points"] = [ranged]
    for one in [value, ranged, moscow, *many]:
        bundle["papers"][one["from"]] = paper(one["from"])
    ranged["superseded_by"] = "sno"
    out = run(SPEC, [str(VIEWS)], json.dumps(bundle))
    labels = out["history"]["labels"]
    assert (labels["sno#k"], labels["sno#b"]) == (None, "sno")
    assert labels["moscow#k"] == "moscow"
    assert out["history"]["y"] == "sin²θ₂₃"
    assert out["plane"]["replaced"] == ["old#k"]
    assert "Faint: a later result takes its place" in out["plane"]["legend"]      # nothing hollow there
    mark = {**ranged, "id": "older#k", "from": "older", "x": 1e-5, "y": 3e-4, "as_written_x": "1e-5"}
    bundle["papers"]["older"] = paper("older")
    bundle["panels"][1]["points"] = [ranged, mark]
    both = run(SPEC, [str(VIEWS)], json.dumps(bundle))["plane"]["legend"]
    assert "Hollow or faint: a later result takes its place" in both
    star = point("star", "best_fit", 2010.5, x={"value": 1e-5, "as_written": "1e-5"},
                 y={"value": 3e-4, "as_written": "3e-4"}, superseded_by="sno")
    bundle["papers"]["star"] = paper("star")
    bundle["panels"][1]["points"] = [star]                     # hollow whether replaced or not
    assert "Faint: a later result takes its place" in run(SPEC, [str(VIEWS)], json.dumps(bundle))["plane"]["legend"]


LEADER = r"""
import fs from 'node:fs';
const { placeLabels } = await import(`${process.argv[1]}/chart.js`);
const items = [{ id: 'a', x: 200, y: 200, r: 8, w: 90, h: 16, priority: 0, ...JSON.parse(fs.readFileSync(0, 'utf8')) }];
// The near places are taken, and so is the place centred over or under the mark.
const obstacles = [{ x: 90, y: 180, w: 220, h: 40 }, { x: 156, y: 100, w: 3, h: 80 }, { x: 156, y: 220, w: 3, h: 80 }];
const spot = placeLabels(items, { x0: 0, y0: 0, x1: 400, y1: 400 }, { obstacles, clearLeaders: true }).get('a');
const end = { x: Math.max(spot.x, Math.min(200, spot.x + spot.w)), y: Math.max(spot.y, Math.min(200, spot.y + spot.h)) };
console.log(JSON.stringify({ dx: Math.abs(end.x - 200), off: Math.abs(spot.x + spot.w / 2 - 200) }));
"""


def test_a_name_set_aside_does_not_hide_its_leader_in_its_own_bar():
    free = run(LEADER, [str(VIEWS)], json.dumps({}))
    assert free["dx"] < 8 and free["off"] > 90 / 4          # the case: straight up or down, off to a side
    barred = run(LEADER, [str(VIEWS)], json.dumps({"bar": [100, 300]}))
    assert barred["dx"] >= 8 or barred["off"] <= 90 / 4


def test_a_name_does_not_stand_beside_another_mark():
    """Beside a neighbour it would name the neighbour: it is moved, or dropped where all is taken."""
    script = LEADER.replace("const spot = placeLabels(items, { x0: 0, y0: 0, x1: 400, y1: 400 }, { obstacles, clearLeaders: true })",
                            "const spot = placeLabels(items, { x0: 0, y0: 0, x1: 400, y1: 400 }, { marks: items[0].marks, omit: true })")
    assert script != LEADER
    script = script[:script.index("const end")] + "console.log(JSON.stringify(spot || {}));"
    right = run(script, [str(VIEWS)], json.dumps({}))
    assert right["x"] > 200                                    # alone: to the right of its mark
    beside = run(script, [str(VIEWS)], json.dumps({"marks": [{"id": "b", "x": 300, "y": 212}]}))
    assert beside["x"] + 90 < 200                              # a mark by its end sends it to the left
    ring = [{"id": f"n{x}{y}", "x": x, "y": y} for x in range(20, 400, 24) for y in range(20, 400, 24)
            if abs(x - 200) + abs(y - 200) > 20]
    assert run(script, [str(VIEWS)], json.dumps({"marks": ring})) == {}


def test_a_crowded_plot_names_what_stands_for_a_series_and_marks_a_channel():
    bundle = made_bundle()
    many = [point(f"m{i}", "value", (1980 if i < 6 else 2008) + i, value=2.0, as_written="2.0", uncertainties=[])
            for i in range(12)]
    channel = point("single", "value", 2020.5, value=2.1, as_written="2.1", uncertainties=[], channel="diphoton")
    bundle["panels"][0]["points"] = [*many, channel]
    bundle["panels"][0]["not_drawn"] = []
    for one in [*many, channel]:
        bundle["papers"][one["from"]] = paper(one["from"])
    bundle["papers"]["single"]["short_label"] = "CMS 2020"
    out = run(r"""
import fs from 'node:fs';
const model = await import(`${process.argv[1]}/plot-model.js`);
const made = JSON.parse(fs.readFileSync(0, 'utf8'));
const one = model.buildModel(made, 'history');
const spec = model.chartSpec(one);
console.log(JSON.stringify({
  labels: spec.points.filter((p) => p.label).map((p) => p.id),
  small: spec.points.filter((p) => p.small).map((p) => p.id),
  name: one.items.find((i) => i.id === 'single#k').name,
  kind: one.items.find((i) => i.id === 'single#k').kindText,
  legend: spec.legend.flatMap((g) => g.items).map((i) => i.text),
  from: model.recentFrom(one),
}));
""", [str(VIEWS)], json.dumps(bundle))
    assert out["labels"] == ["m11#k"]                       # one name for the series, not the later channel
    assert out["small"] == ["single#k"] and out["name"] == "CMS γγ 2020"
    assert out["kind"].endswith("one channel only") and any("one channel only" in t for t in out["legend"])
    assert out["from"] == 2012                              # eight years back from the latest


def test_a_limit_on_a_mixing_reads_as_one():
    bundle = made_bundle()
    one = point("limit", "bound", 2016.5, x=0.016, y=0.5, as_written_x="0.016", as_written_y="0.5",
                excluded="right", level=LEVEL)
    full = point("full", "bound", 2003.5, x=1, y=0.4, as_written_y="0.4", excluded="above", level=LEVEL)
    bundle["panels"][1].update(points=[one, full])
    bundle["panels"][1]["x"].update(label="sin²θ₂₄", unit="")
    bundle["panels"][1]["y"].update(label="Δm²₄₁ (eV²)", unit="eV^2")
    for row in (one, full):
        row["unit"] = "eV^2"
        bundle["papers"][row["from"]] = paper(row["from"])
    out = run(r"""
import fs from 'node:fs';
const model = await import(`${process.argv[1]}/plot-model.js`);
const made = JSON.parse(fs.readFileSync(0, 'utf8'));
console.log(JSON.stringify(Object.fromEntries(model.buildModel(made, 'plane').items.map((i) => [i.id, i.valueText]))));
""", [str(VIEWS)], json.dumps(bundle))
    assert out["limit#k"] == "sin²θ₂₄ < 0.016 at 0.5 eV²"
    assert out["full#k"] == "Δm²₄₁ < 0.4 eV² at sin²θ₂₄ = 1"


def test_what_a_reader_sees_beside_a_value():
    """A best fit names both numbers, a long number stays as printed, no name reads twice."""
    out = run(r"""
const model = await import(`${process.argv[1]}/plot-model.js`);
const plane = { x: { label: 'sin²2θ₁₄', unit: '', kind: 'log' }, y: { label: 'Δm²₄₁ (eV²)', unit: 'eV^2' }, short: 'Electron' };
const star = { kind: 'best_fit', unit: 'eV^2', x: { value: 0.5, as_written: '0.50' }, y: { value: 2.24, as_written: '2.24' } };
const year = { kind: 'year', label: 'Year' };
const named = (y, short) => model.quantityName({ x: year, y, short });
console.log(JSON.stringify({
  star: model.valueText(star, plane),
  long: [model.formatValue(116592070.5), model.formatValue(116592055)],
  names: [model.quantityName(plane), named({ label: 'sin²θ₂₃' }, 'θ₂₃'), named({ label: 'Mass (GeV)' }, 'x'),
    named({ label: 'K to πνν̄: fraction at most', compact: 'Decay fraction at most' }, 'Neutral kaon'),
    named({ label: 'aμ − 116 590 000 (10⁻¹¹)', offset: 116590000 }, 'Value')],
}));
""", [str(VIEWS)])
    assert out["star"] == "Δm²₄₁ = 2.24 eV², sin²2θ₁₄ = 0.50"
    assert out["long"] == ["116 592 070.5", "116 592 055"]
    assert out["names"] == ["", "sin²θ₂₃", "Mass", "Decay fraction", "Value"]


def test_a_mark_says_what_sets_it_apart(real):
    """Screen review: a fit that uses other experiments' data, a mark with no bar and a 90% range each look
    different and are named in the legend; a mark of another quantity says which."""
    legend = lambda name: " | ".join(i["text"] for g in real[name]["legend"] for i in g["items"])
    theta12 = real["neutrino-mixing/theta12"]
    points = {p["id"]: p for p in theta12["spec"]["points"]}
    assert points["sno-plus-2025-mixing#theta12"]["core"] and "other experiments" in legend("neutrino-mixing/theta12")
    assert points["kamland-2008-mixing#theta12"]["unbarred"] and "not zero" in legend("neutrino-mixing/theta12")
    assert any("No bar" in line for line in points["kamland-2008-mixing#theta12"]["tip"])
    dm2 = {p["id"]: p for p in real["neutrino-mixing/dm2-21"]["spec"]["points"]}
    assert dm2["kamland-2013-mixing#dm2-21"]["yErr"] == pytest.approx([7.36, 7.73])   # entered, not "not drawn"
    split = real["neutrino-mixing/dm2-32"]
    juno = next(p for p in split["spec"]["points"] if p["id"] == "juno-2026-mixing#dm2-32")
    assert "Δm²₃₁" in juno["label"] and any(line.startswith("Δm²₃₁ = ") for line in juno["tip"])
    assert "Δm²₃₁" in split["spec"]["bands"][0]["label"]
    assert any(p.get("wideCap") for p in split["spec"]["points"]) and "90% range" in legend("neutrino-mixing/dm2-32")
    assert "Inner ticks" in legend("higgs-mass/main") and "runs beyond" in legend("neutrino-mixing/dm2-32")
    assert "one mass only" in legend("axion-coupling/main")
    # A narrow chart names every band in its legend.
    words = " | ".join(i["text"] for g in real["muon-g-2/value"]["compact"]["legend"] for i in g["items"])
    assert all(band["label"] in words for band in real["muon-g-2/value"]["compact"]["bands"])


def test_a_bibtex_year_is_the_journals(real):
    bib = real["neutrino-mixing/dm2-32"]["bibtex"]
    for entry in bib.split("\n\n"):
        journal = re.search(r"journal = \{.*?(?:\((\d{4})\)|,\s?(\d{4})\})", entry)
        if journal:
            assert re.search(r"year = \{?" + (journal.group(1) or journal.group(2)), entry), entry


def test_a_greek_name_without_its_backslash_reads_as_the_letter():
    """"a_mu" in an abstract is a with a low mu, not a low m and a u."""
    script = (f"const t = await import('{ROOT}/static/atlas/js/tex.js');"
              "process.stdout.write(JSON.stringify(['a_mu= 11(8) \\\\times 10^{-10}', 'a_{mu^+} = 1 \\\\pm 2', 'm_max \\\\pm 1'].map(t.readableText)));")
    out = json.loads(subprocess.run([shutil.which("node"), "--input-type=module", "-e", script], check=True, capture_output=True, text=True).stdout)
    assert "u" not in out[0] and "×" in out[0] and "u" not in out[1] and "ax" in out[2], out


def test_every_page_that_reads_a_plot_file_fills_it_in_first():
    """The build leaves out of a plot file what follows from the rest of it (plots.py `pack`): a page that
    reads the file raw shows no unit, source or paper. `filledBundle` and `buildModel` put it back."""
    js = ROOT / "static" / "atlas" / "js"
    readers = {p.name: p.read_text(encoding="utf-8") for p in js.rglob("*.js") if ".getPlot(" in p.read_text(encoding="utf-8")}
    assert {"count-to-rate.js", "double-beta-reach.js", "sterile-consistency.js", "agree.js", "plot.js"} <= set(readers)
    # these two hand the file on: to their model, and to the drawing
    by_model = {"error-budget.js": "error-budget-model.js", "plot-topic.js": "plot-draw.js"}
    text = {name: readers[name] + (js / "views" / by_model[name]).read_text(encoding="utf-8") if name in by_model else readers[name]
            for name in readers}
    assert [name for name, words in sorted(text.items()) if not re.search(r"\b(filledBundle|buildModel)\(|\.map\(filledBundle\)", words)] == []
