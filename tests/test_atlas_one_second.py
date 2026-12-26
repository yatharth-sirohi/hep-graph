"""Unit checks for "One second at the LHC" (static/atlas/js/views/one-second*.js), amendment A49.

The page's model is run under Node on data/atlas/models/one-second.json. What it must give is
worked out here, independently: the laps per second from the circumference and the speed at the
stated energy, the slowing factor at each stop, the published numbers it says it reproduces, and
that every value is quoted, matches the Atlas's own LHC record and goes into the download.
"""
from __future__ import annotations

import copy
import csv
import io
import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import models

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
FILE = json.loads((DATA / "models" / "one-second.json").read_text(encoding="utf-8"))
FACTS = FILE["facts"]
SOURCES = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in (DATA / "sources").glob("*.json")}
BY_ID = {s["id"]: s for s in SOURCES.values() if "id" in s}

NODE_SCRIPT = r"""
import fs from 'node:fs';
const m = await import(`${process.argv[1]}/views/one-second-model.js`);
const { facts, sources } = JSON.parse(fs.readFileSync(0, 'utf8'));
const p = m.published(facts);
const d = m.defaults(p);
const at = (patch) => m.settings(p, { ...d, ...patch });
const stops = {};
for (const exp of ['atlas', 'cms']) {
  stops[exp] = {};
  for (const stop of ['lap', 'crossing', 'kept']) stops[exp][stop] = m.inWindow(p, at({ exp, window: stop }));
}
const csv = m.csvText(p, facts, d, sources, { link: 'L', accessed: '2026-12-25', version: 'v' });
console.log(JSON.stringify({
  machine: m.machine(p), rates: m.rates(p, d), oneIn: m.oneIn(p, d), defaults: d, stops,
  second: m.inWindow(p, d, 0),
  clamped: m.settings(p, { exp: 'x', window: '9', bunches: '99999', pileup: '0' }),
  low: m.settings(p, { window: '-99', bunches: '0', lumi: '999', energy: '14' }),
  junk: m.settings(p, { window: 'soon', bunches: 'many', lumi: '', energy: '' }),
  made: Object.fromEntries(m.ENERGIES.map((energy) => [energy, m.made(p, at({ energy }))])),
  madeKept: m.inWindow(p, d, 'kept'), double: m.rates(p, at({ lumi: 4 })), doubleMade: m.made(p, at({ lumi: 4 })),
  halfBunches: m.rates(p, at({ bunches: 1250 })), seven: m.machine(p, at({ energy: '7' })), reproduced: m.reproduced(p),
  sevenWarn: m.warnings(p, at({ energy: '7' })), lowest: m.settings(p, { lumi: '0' }),
  few: m.rates(p, at({ bunches: 1 })), fewWarn: m.warnings(p, at({ bunches: 1 })),
  highWarn: m.warnings(p, at({ bunches: 3000, lumi: 7.5 })), plainWarn: m.warnings(p, d),
  atHighest: m.warnings(p, at({ lumi: 2.1 })), overHighest: m.warnings(p, at({ lumi: 2.2 })),
  slider: [0, 500, 1000].map((v) => m.sliderToLog(p, v)), back: m.logToSlider(p, m.sliderToLog(p, 500)),
  csv, bib: m.bibtexText(facts, sources), cite: m.citationText(facts, sources, { link: 'L', accessed: 'A' }),
  counted: [m.counted(1, 'bunch', 'bunches'), m.counted(2500, 'bunch', 'bunches')],
  words: [m.fmtTime(25e-9), m.fmtTime(8.8925e-5), m.fmtTime(1), m.fmt(28113625), m.fmt(9371.2), m.fmt(0.2667)],
}));
"""


@pytest.fixture(scope="module")
def out() -> dict:
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run(
        [NODE, "--input-type=module", "-e", NODE_SCRIPT, str(JS)], capture_output=True, text=True,
        input=json.dumps({"facts": FACTS, "sources": BY_ID}), check=True)
    return json.loads(run.stdout)


def _v(key: str) -> float:
    return FACTS[key]["value"]


C = _v("speed_of_light")
BETA = math.sqrt(1 - (_v("proton_rest_energy") / (_v("beam_energy") * 1e6)) ** 2)
TURNS = BETA * C / _v("circumference")
CROSSINGS = _v("bunches") * TURNS
LUMI = 2e34                                      # per cm^2 per second, the Run 3 levelled value
PILEUP = LUMI * 79.3e-27 / CROSSINGS             # 1 mb = 1e-27 cm^2; about 56


def test_laps_per_second_from_the_length_and_the_speed(out: dict) -> None:
    m = out["machine"]
    assert m["turns"] == pytest.approx(TURNS, rel=1e-12)
    assert m["turns"] == pytest.approx(11245.45, abs=0.05)  # 299 792 458 / 26 659, by hand
    assert round(m["turns"]) == _v("turns_per_second")      # CERN's own printed figure
    assert m["revolution"] == pytest.approx(88.92e-6, rel=1e-4)
    # gamma = 6800 / 0.938272 = 7247; c - v = c / (2 gamma^2) = 2.85 m/s
    assert m["gamma"] == pytest.approx(7247.4, abs=0.1)
    assert m["behindLight"] == pytest.approx(C / (2 * 7247.4 ** 2), rel=1e-3)
    assert m["slots"] == 3556


def test_the_published_case_reproduces_cern(out: dict) -> None:
    assert out["defaults"] == {"exp": "atlas", "window": "lap", "bunches": 2500, "lumi": 2, "energy": "13.6"}
    assert _v("luminosity_run3") == LUMI and _v("inel_13p6") == 79.3
    assert out["rates"]["crossing"] == pytest.approx(28.11e6, rel=1e-3)
    # 2e34 x 79.3 mb = 1.59 billion against the printed, rounded 1.5 billion, which names no
    # luminosity: within 7 per cent
    assert out["rates"]["collision"] == pytest.approx(1.586e9, rel=1e-3)
    assert out["rates"]["collision"] == pytest.approx(_v("collisions_per_second") * 1e6, rel=0.07)
    # ... and the pile-up it gives lies in ATLAS's published 52 to 57
    assert out["rates"]["pileup"] == pytest.approx(PILEUP, rel=1e-9)
    assert _v("pileup") <= out["rates"]["pileup"] <= _v("pileup_upper")
    assert 1 / (_v("bunch_spacing") * 1e-9) == pytest.approx(_v("atlas_crossing_rate") * 1e6)
    assert out["oneIn"]["kept"] == pytest.approx(9371.2, abs=0.2)
    assert out["oneIn"]["l1"] == pytest.approx(281.1, abs=0.1)


@pytest.mark.parametrize("exp,hlt,l1", [("atlas", 3000, 100_000), ("cms", 5000, 110_000)])
def test_the_three_stops_and_their_slowing_factors(out: dict, exp: str, hlt: int, l1: int) -> None:
    lap, crossing, kept = (out["stops"][exp][k] for k in ("lap", "crossing", "kept"))
    assert lap["turns"] == pytest.approx(1) and lap["crossings"] == pytest.approx(2500)
    assert lap["slow"] == pytest.approx(8 * TURNS)                  # 8 s on screen for one turn
    assert crossing["seconds"] == pytest.approx(25e-9) and crossing["crossings"] == 1
    assert crossing["collisions"] == pytest.approx(PILEUP)
    assert crossing["slow"] == pytest.approx(3.2e8)
    assert crossing["screenSecondNs"] == pytest.approx(3.125)
    assert crossing["metres"] == pytest.approx(7.49, abs=0.01)
    assert kept["kept"] == pytest.approx(1) and kept["seconds"] == pytest.approx(1 / hlt)
    assert kept["slow"] == pytest.approx(8 * hlt)
    assert kept["l1"] == pytest.approx(l1 / hlt)
    assert kept["crossings"] == pytest.approx(CROSSINGS / hlt)


def test_the_controls_stay_inside_their_ends(out: dict) -> None:
    assert out["clamped"] == {"exp": "atlas", "window": 0, "bunches": 3556, "lumi": 2, "energy": "13.6"}
    assert out["low"]["window"] == -7.602 and out["low"]["bunches"] == 1
    assert out["low"]["lumi"] == 7.5 and out["low"]["energy"] == "13.6" and out["lowest"]["lumi"] == 0.1
    assert out["junk"] == out["defaults"]
    assert out["second"]["seconds"] == 1 and out["second"]["slow"] == 8
    assert out["slider"][0] == pytest.approx(math.log10(25e-9)) and out["slider"][2] == pytest.approx(0, abs=1e-12)
    assert out["back"] == 500
    # one bunch: fewer crossings than either trigger level takes, so nothing is kept twice
    assert out["few"]["l1"] == pytest.approx(TURNS) and out["few"]["hlt"] == pytest.approx(3000)
    assert any("few bunches" in w for w in out["fewWarn"])
    # ... and the page does not then also say that the rates stay the published ones
    assert not any("stay the published" in w for w in out["fewWarn"])
    assert len(out["highWarn"]) == 3 and out["plainWarn"] == []
    assert any("At 7 TeV" in w for w in out["sevenWarn"])
    # the pile-up warning starts above the sourced figure of the data file, not before
    assert _v("pileup_highest") == 61
    assert not any("above 61" in w for w in out["atHighest"])      # 2.1e34: pile-up 59
    assert any("above 61, the highest" in w for w in out["overHighest"])  # 2.2e34: 62
    assert out["words"] == ["25 ns", "88.9 µs", "1 s", "28.1 million", "9,371", "0.267"]
    assert out["counted"] == ["1 bunch", "2,500 bunches"]


def test_what_is_made_is_luminosity_times_cross_section(out: dict) -> None:
    """Hand-worked at 13.6 TeV and 2e34, where 1 pb gives 0.02 a second."""
    made = {k: v["rate"] for k, v in out["made"]["13.6"].items()}
    assert made["higgs"] == pytest.approx(59.9 * 0.02)               # 1.198 a second
    assert made["top"] == pytest.approx(924 * 0.02)                  # 18.48
    assert made["w"] == pytest.approx(21.03e3 * 0.02 / 0.1086)       # about 3900
    assert made["z"] == pytest.approx(2.027e3 * 0.02 / 0.033658)     # about 1200
    assert out["made"]["13.6"]["higgs"]["every"] == pytest.approx(1 / 1.198)
    # every energy takes its own cross-sections, and all rise with the energy
    for kind in ("w", "z", "top", "higgs"):
        rates = [out["made"][e][kind]["rate"] for e in ("7", "8", "13", "13.6")]
        assert rates == sorted(rates) and rates[0] < rates[-1], kind
    assert out["made"]["7"]["higgs"]["rate"] == pytest.approx(17.4 * 0.02)
    assert out["made"]["8"]["top"]["rate"] == pytest.approx(252.9 * 0.02)
    assert out["made"]["13"]["w"]["rate"] == pytest.approx(20070 * 0.02 / 0.1086)
    # in the wait for one kept ATLAS event (1/3000 s)
    assert out["madeKept"]["made"]["higgs"] == pytest.approx(1.198 / 3000)
    # twice the luminosity: twice everything made and the pile-up; the crossings do not change
    assert out["doubleMade"]["z"]["rate"] == pytest.approx(2 * made["z"])
    assert out["double"]["pileup"] == pytest.approx(2 * PILEUP)
    assert out["double"]["crossing"] == pytest.approx(CROSSINGS)
    # half the bunches at the same luminosity: the same collisions, twice as many in each crossing
    assert out["halfBunches"]["collision"] == pytest.approx(LUMI * 79.3e-27)
    assert out["halfBunches"]["pileup"] == pytest.approx(2 * PILEUP)
    # 3.5 TeV a beam: c - v = c / (2 gamma^2), gamma = 3730
    assert out["seven"]["gamma"] == pytest.approx(3500 / 0.93827208943, rel=1e-9)


def test_the_published_higgs_numbers_are_reproduced(out: dict) -> None:
    got = out["reproduced"]
    # CMS: "one Higgs boson every second" at 2e34 and 13 TeV: 55.4 pb x 2e34 = 1.108
    assert got["higgsPerSecond"] == pytest.approx(1.108, rel=1e-3)
    assert got["higgsPerSecond"] == pytest.approx(_v("higgs_one_per_second"), rel=0.15)
    # CMS: "approximately 8 million" in Run 2: 55.4 pb x 138 fb^-1 = 7.65 million
    assert got["higgsRun2"] == pytest.approx(55.4e3 * 138, rel=1e-9)
    assert got["higgsRun2"] == pytest.approx(_v("higgs_run2"), rel=0.06)


def test_every_value_is_quoted_and_matches_the_lhc_record() -> None:
    for key, fact in FACTS.items():
        assert fact["quote"] and fact["locator"] and fact["sources"], key
        assert all(s in BY_ID for s in fact["sources"]), key
    lhc = json.loads((DATA / "accelerators" / "lhc.json").read_text(encoding="utf-8"))
    run3 = next(i for i in lhc["intervals"] if i.get("label") == "Run 3")
    assert _v("circumference") == lhc["specs"]["circumference"]["value"]
    assert _v("beam_energy") == run3["specs"]["beam_energy"]["value"] == 13.6 / 2
    ride = json.loads((DATA / "models" / "ride-facts.json").read_text(encoding="utf-8"))
    assert _v("proton_rest_energy") == ride["facts"]["proton_rest_energy"]["value"]


def test_the_download_has_the_inputs_the_outputs_and_every_published_value(out: dict) -> None:
    lines = [ln for ln in out["csv"].lstrip("\ufeff").splitlines() if not ln.startswith("#")]
    rows = list(csv.DictReader(io.StringIO("\n".join(lines))))
    by = {(r["role"], r["key"]): r for r in rows}
    assert by["input", "bunches"]["value"] == "2500" and by["input", "energy"]["value"] == "13.6"
    assert float(by["input", "luminosity"]["value"]) == 2e34
    assert float(by["computed", "pileup"]["value"]) == pytest.approx(PILEUP)
    assert float(by["computed", "rate_higgs"]["value"]) == pytest.approx(59.9 * 0.02)
    assert float(by["computed", "window_w"]["value"]) == pytest.approx(21.03e3 * 0.02 / 0.1086 / TURNS)
    assert float(by["computed", "turns_per_second"]["value"]) == pytest.approx(TURNS)
    assert float(by["computed", "window_turns"]["value"]) == pytest.approx(1)
    published = {r["key"]: r for r in rows if r["role"] == "published"}
    assert set(published) == set(FACTS)
    for key, row in published.items():
        assert row["source_id"] in BY_ID and row["quote"] == FACTS[key]["quote"] and row["reference"]
    # the file says which cross-sections are measured, assumed and predicted
    for e in ("7", "8", "13", "13p6"):
        assert ("measured by" in published[f"inel_{e}"]["quantity"]) == (e != "13p6")
        assert (FACTS[f"inel_{e}"]["confidence"] == "verified") == (e != "13p6")
        for kind in ("w_lnu", "z_ll", "top", "higgs"):
            assert published[f"{kind}_{e}"]["quantity"].startswith("Predicted"), (kind, e)
    assert "not measured" in published["inel_13p6"]["quantity"]
    assert published["atlas_hlt"]["reference"] == "arXiv:2305.16623"
    assert "eprint = {2309.05466}" in out["bib"] and "eprint = {2305.16623}" in out["bib"]
    assert out["bib"].count("@") == len({s for f in FACTS.values() for s in f["sources"]})
    assert "https://home.cern/science/accelerators/large-hadron-collider" in out["cite"]


def _findings(record: dict) -> list:
    return models._one_second(record).problems


def test_the_data_file_is_checked() -> None:
    assert _findings(FILE) == []
    missing = copy.deepcopy(FILE)
    del missing["facts"]["pileup"]
    assert _findings(missing)
    bare = copy.deepcopy(FILE)
    bare["facts"]["atlas_hlt"]["quote"] = ""
    assert any(rule == "model-quote" for rule, *_ in _findings(bare))
    wrong = copy.deepcopy(FILE)
    wrong["facts"]["bunch_spacing"]["unit"] = "s"
    assert any(rule == "model-dimension" for rule, *_ in _findings(wrong))
    assert models._is_one_second(FILE)


def test_the_page_is_listed_and_linked() -> None:
    rows = (JS / "views" / "activity-rows.js").read_text(encoding="utf-8")
    assert "href: '/atlas/view/one-second'" in rows
    assert "load: () => import('./one-second.js')" in (JS / "views" / "registry.js").read_text(encoding="utf-8")
    assert "'view/one-second'" in (ROOT / "hepgraph" / "atlas" / "pages.py").read_text(encoding="utf-8")
    assert "viewHref('one-second')" in (JS / "views" / "ride.js").read_text(encoding="utf-8")
