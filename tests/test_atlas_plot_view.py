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


def paper(slug, role="data", superseded=None, arxiv="1"):
    return {"label": slug.upper(), "short_label": slug, "experiment_text": slug, "role": role,
            "paper": {"arxiv": f"2001.{arxiv}", "title": f"Paper {slug}", "doi": None, "journal": None},
            "date": "2012-05-01", "date_kind": "preprint", "superseded_by": superseded, "sources": [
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
    papers["old"]["superseded_by"] = "value"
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


@pytest.fixture(scope="module")
def shipped() -> dict:
    """Every plot of data/atlas, drafts too, as the loader hands it to the page."""
    atlas = load.load_atlas(ROOT / "data" / "atlas")
    ctx = validate._Context(atlas=atlas, build_date=dt.date(2026, 12, 22), raw=validate._RawIndex(),
                            selection="2026-12")
    built = plots.build_bundles(ctx, drafts=True)
    found = {}
    for path, bundle in built.items():
        if "panels" not in bundle:
            continue
        panels, papers = [], dict(bundle["papers"])
        for one in bundle["panels"]:
            if "bundle" in one:
                part = built[one["bundle"]]
                papers.update(part["papers"])
                one = part["panel"]
            panels.append(one)
        found[bundle["plot"]] = {**bundle, "panels": panels, "papers": papers}
    return found


@pytest.fixture(scope="module")
def made() -> dict:
    return run(SCRIPT, [str(VIEWS)], json.dumps({"made": made_bundle()}))


@pytest.fixture(scope="module")
def real(shipped) -> dict:
    return run(SCRIPT, [str(VIEWS)], json.dumps(shipped))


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
    assert "Hollow: replaced by a later result of the same experiment" in keys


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
    assert faded["marker"] == 2015 and faded["markerText"] == "2014"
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
