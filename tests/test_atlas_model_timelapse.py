"""The build time-lapse: when a part was put in (amendment A35, hepgraph/atlas/models.py) and,
under Node, which parts static/atlas/js/views/model-timelapse.js shows at a month.

The controls themselves are tested in the browser: tests/browser_atlas_timelapse.cjs.
"""
from __future__ import annotations

import copy
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models

ROOT = Path(__file__).resolve().parent.parent
MODULE = ROOT / "static" / "atlas" / "js" / "views" / "model-timelapse.js"
NODE = shutil.which("node")
DATED = ("alice", "atlas", "cms", "icecube", "juno", "katrin", "lhcb")
TOO_FEW = ("icetop", "pierre-auger-observatory")


@pytest.fixture(scope="module")
def atlas():
    return load.load_atlas()


def record(slug):
    return json.loads((ROOT / "data" / "atlas" / "models" / f"{slug}.json").read_text())


def check(atlas, slug, rec):
    detector = atlas.get(rec["detector_id"])
    return models._Reader(rec, detector, slug, atlas.get)


def errors(model):
    return [(rule, message) for rule, _, message, level in model.problems if level == "error"]


@pytest.fixture(scope="module")
def bundles(atlas):
    out = {}
    for slug in DATED + TOO_FEW:
        model = check(atlas, slug, record(slug))
        assert not errors(model), (slug, errors(model))
        out[slug] = model.bundle
    return out


def dated(bundle):
    return [l for l in bundle["layers"] if "installed" in l]


def test_which_models_have_four_dated_parts(bundles):
    assert all(len(dated(bundles[s])) >= 4 for s in DATED)
    assert all(0 < len(dated(bundles[s])) < 4 for s in TOO_FEW)
    every = [p.stem for p in (ROOT / "data" / "atlas" / "models").glob("*.json")
             if any("installed" in l for l in json.loads(p.read_text()).get("layers", []))]
    assert sorted(every) == sorted(DATED + TOO_FEW)


def test_the_month_a_date_counts_from(bundles):
    cms = {l["id"]: l["installed"] for l in dated(bundles["cms"])}
    assert cms["strip-tracker"]["month"] == "2007-12"
    assert cms["strip-tracker"]["text"] == "15 December 2007"
    assert cms["ecal-barrel"]["text"] == "July 2007"
    # A year alone counts from its December: never before the part was certainly in.
    auger = {l["id"]: l["installed"] for l in dated(bundles["pierre-auger-observatory"])}
    assert auger["main-array"]["month"] == "2008-12" and auger["main-array"]["text"] == "2008"
    alice = {l["id"]: l["installed"] for l in dated(bundles["alice"])}
    assert alice["muon-dipole"]["text"] == "summer 2005" and alice["muon-dipole"]["month"] == "2005-08"


def test_two_sources_that_disagree_give_the_later_month(bundles):
    atlas = {l["id"]: l["installed"] for l in dated(bundles["atlas"])}
    for part in ("solenoid", "lar-barrel", "tile-barrel"):  # one paper says October, the other November
        assert atlas[part]["month"] == "2005-11" and "October 2005" in atlas[part]["note"]
    for part in ("sct-endcaps", "trt-endcaps"):
        assert atlas[part]["month"] == "2007-06" and "May 2007" in atlas[part]["note"]
    cms = {l["id"]: l["installed"] for l in dated(bundles["cms"])}
    assert cms["pixel-barrel"]["month"] == "2008-08" and "July 2008" in cms["pixel-barrel"]["note"]


def test_icecube_counts_strings_season_by_season(bundles):
    count = next(l for l in dated(bundles["icecube"]) if l["id"] == "in-ice-array")["installed"]["count"]
    assert count["total"] == 86
    assert [s["count"] for s in count["steps"]] == [1, 9, 22, 40, 59, 79, 86]
    assert [s["month"] for s in count["steps"]] == [
        "2005-02", "2006-02", "2007-02", "2008-02", "2009-02", "2010-02", "2010-12"]


def test_a_part_only_reported_as_in_is_dated_by_that_report(bundles):
    lhcb = {l["id"]: l["installed"] for l in dated(bundles["lhcb"])}
    assert {i: d["month"] for i, d in lhcb.items()} == {
        "magnet": "2004-11", "ecal": "2005-11", "hcal": "2005-11", "velo-vessel": "2006-11",
        "spd-ps": "2006-11", "m2": "2007-10", "m3": "2007-10", "m4": "2007-10", "m5": "2007-10",
        "t-stations": "2008-04", "rich1": "2008-06", "tt": "2008-07", "m1": "2009-07"}
    for ident in set(lhcb) - {"magnet"}:       # no source gives the day these went in
        assert lhcb[ident]["text"].startswith("by ") and lhcb[ident]["note"], ident
        assert _layer(record("lhcb"), ident)["installed"]["confidence"] == "derived", ident


def test_katrin_starts_with_the_vessel_put_in_its_hall_in_2006(bundles):
    katrin = {l["id"]: l["installed"] for l in dated(bundles["katrin"])}
    assert len(katrin) == len(bundles["katrin"]["layers"]), "every part is dated"
    coils = {i: d for i, d in katrin.items() if i.startswith("air-coil-")}
    assert len(coils) == 15 and {(d["month"], d["text"]) for d in coils.values()} == {("2010-12", "2009 to 2010")}
    assert {i: d["month"] for i, d in katrin.items() if i not in coils} == {
        "main-spectrometer": "2006-11", "detector-magnet": "2011-08",
        "pinch-magnet": "2015-12", "source-tube": "2016-10"}
    assert katrin["main-spectrometer"]["text"] == "29 November 2006"
    assert "replacement" in katrin["pinch-magnet"]["note"]


@pytest.mark.skipif(NODE is None, reason="node is not installed")
def test_by_is_explained_only_where_a_date_reads_by(bundles):
    out = _node("console.log(JSON.stringify(input.map((b) => T.saysBy(b))));", [bundles[s] for s in DATED])
    assert dict(zip(DATED, out)) == {s: s in ("katrin", "lhcb") for s in DATED}
    assert "saysBy(bundle)\n    ? ' A date that starts with" in MODULE.read_text(encoding="utf-8")


@pytest.mark.skipif(NODE is None, reason="node is not installed")
def test_a_group_put_in_together_is_one_step_with_one_name(bundles):
    ask = "console.log(JSON.stringify(T.steps(input).map((s) => s.what)));"
    whats = _node(ask, bundles["katrin"])
    assert ["14 air coils"] in whats and len(whats) == 5
    apart = copy.deepcopy(bundles["katrin"])
    _layer(apart, "air-coil-1")["installed"]["text"] = "2009"
    assert ["Air coil 1 of 14"] in _node(ask, apart)


def _layer(rec, ident):
    return next(l for l in rec["layers"] if l["id"] == ident)


@pytest.mark.parametrize("slug, ident, mutate", [
    ("cms", "solenoid", lambda d: d.pop("quote")),
    ("cms", "solenoid", lambda d: d.pop("sources")),
    ("cms", "solenoid", lambda d: d.pop("locator")),
    ("cms", "solenoid", lambda d: d.pop("confidence")),
    ("cms", "solenoid", lambda d: d.pop("verified_at")),
    ("cms", "solenoid", lambda d: d.update(date="February 2007")),
    ("cms", "solenoid", lambda d: d.update(date="2007-02-30")),
    ("cms", "solenoid", lambda d: d.update(date="2031-01")),
    ("cms", "solenoid", lambda d: d.update(approved="1996")),
    ("cms", "solenoid", lambda d: d.pop("note")),          # its quote prints no year
    ("icecube", "in-ice-array", lambda d: d["count"]["steps"][1].update(count=1)),
    ("icecube", "in-ice-array", lambda d: d["count"]["steps"][1].update(date="2005-02")),
    ("icecube", "in-ice-array", lambda d: d["count"]["steps"].pop()),
    ("icecube", "in-ice-array", lambda d: d["count"]["steps"][0].update(count=87)),
    ("icecube", "in-ice-array", lambda d: d["count"]["steps"][-1].update(count=85)),
    ("icecube", "in-ice-array", lambda d: d["count"]["steps"][0].pop("quote")),
    ("icecube", "in-ice-array", lambda d: d["count"].pop("word")),
])
def test_a_date_without_its_support_is_refused(atlas, slug, ident, mutate):
    rec = copy.deepcopy(record(slug))
    mutate(_layer(rec, ident)["installed"])
    found = errors(check(atlas, slug, rec))
    assert found and {rule for rule, _ in found} <= {"model-installed", "model-quote"}, found


# ---- which parts are shown at a month (Node) --------------------------------------------
def _node(body, data):
    script = (f"import fs from 'node:fs';\nconst T = await import({json.dumps(MODULE.as_uri())});\n"
              "const input = JSON.parse(fs.readFileSync(0, 'utf8'));\n" + body)
    result = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", script],
                            input=json.dumps(data), capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


@pytest.mark.skipif(NODE is None, reason="node is not installed")
@pytest.mark.parametrize("slug", DATED)
def test_at_every_month_the_parts_shown_are_those_dated_by_then(bundles, slug):
    bundle = bundles[slug]
    out = _node("""const r = T.monthRange(input);
        const months = [];
        for (let n = r.min; n <= r.max; n += 1) months.push([T.monthOf(n), [...T.visibleAt(input, T.monthOf(n))]]);
        console.log(JSON.stringify({ has: T.hasTimelapse(input), months }));""", bundle)
    assert out["has"]
    have = {l["id"]: l["installed"]["month"] for l in dated(bundle)}
    last = max(have.values())
    assert out["months"][0][1] == [], "the slider starts before anything is there"
    assert out["months"][-1][0] == last
    for month, shown in out["months"]:
        want = {i for i, m in have.items() if m <= month}
        if month >= last:                              # an undated part comes with the last dated one
            want |= {l["id"] for l in bundle["layers"]}
        assert set(shown) == want, month


@pytest.mark.skipif(NODE is None, reason="node is not installed")
def test_fewer_than_four_dated_parts_give_no_time_lapse(bundles):
    out = _node("console.log(JSON.stringify(input.map((b) => T.hasTimelapse(b))));",
                [bundles[s] for s in TOO_FEW])
    assert out == [False] * len(TOO_FEW)
    three = copy.deepcopy(bundles["juno"])
    kept = [l["id"] for l in dated(three)][:4]
    for row in three["layers"]:
        if row["id"] not in kept:
            row.pop("installed", None)
    four = copy.deepcopy(three)
    next(l for l in three["layers"] if l["id"] == kept[0]).pop("installed")
    assert _node("console.log(JSON.stringify(input.map((b) => T.hasTimelapse(b))));", [four, three]) == [True, False]


@pytest.mark.skipif(NODE is None, reason="node is not installed")
def test_the_steps_are_in_order_and_each_is_sourced(bundles):
    for slug in DATED:
        out = _node("console.log(JSON.stringify({steps: T.steps(input), held: "
                    "[T.clampMonth(input, '1900-01'), T.clampMonth(input, '2099-12')]}));", bundles[slug])
        months = [s["month"] for s in out["steps"]]
        assert months == sorted(months)
        assert all(s["quote"] and s["sources"] and s["locator"] and s["what"] for s in out["steps"])
        assert out["held"][1] == months[-1] and out["held"][0] < months[0]


def test_the_view_leaves_out_the_parts_not_yet_built_as_it_does_the_hidden_ones():
    view = (Path(__file__).resolve().parents[1] / "static/atlas/js/views/model.js").read_text(encoding="utf-8")
    assert "const away = () => new Set([...hidden, ...unbuilt]);" in view
    assert "hidden: [...away()], selected," in view, "the drawing without WebGL follows the month too"


@pytest.mark.skipif(NODE is None, reason="node is not installed")
def test_a_part_with_no_date_is_not_said_to_be_absent_at_that_date(bundles):
    """No source says when it went in, so the page may not say it was not there yet."""
    cms = bundles["cms"]
    out = _node("""console.log(JSON.stringify({
      rows: input.layers.map((l) => [Boolean(l.installed), T.rowDate(l, true), T.rowDate(l, false)]),
      early: T.shownWords(input, '2008-04'), last: T.shownWords(input, T.monthOf(T.monthRange(input).max)),
    }));""", cms)
    for has_date, absent, there in out["rows"]:
        if has_date:
            assert absent.endswith("Not there yet.") and "Not there yet" not in there
        else:
            assert absent == there == "Date not found: shown at the last step."
    undated = sum("installed" not in l for l in cms["layers"])
    assert undated > 1 and f"; {undated} have no date and appear at the end." in out["early"]
    assert out["last"] == f"{len(cms['layers'])} of {len(cms['layers'])} parts shown."
