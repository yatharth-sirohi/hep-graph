"""Unit checks for "Why each neutrino experiment sits where it does" (views/baseline*.js, A44).

The page's arithmetic is run under Node on data/atlas/models/baseline-map.json and compared with
values worked out here by hand; the data is compared with the Atlas's own experiment records and
the validator is shown to refuse a number its quote does not hold.
"""
from __future__ import annotations

import copy
import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import baseline_map, models, schema

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
MAP = json.loads((DATA / "models" / "baseline-map.json").read_text())
EXPERIMENTS = {f"experiment:{p.stem}": json.loads(p.read_text()) for p in (DATA / "experiments").glob("*.json")}

NODE_SCRIPT = r"""
import fs from 'node:fs';
const dir = process.argv[1];
const data = JSON.parse(fs.readFileSync(0, 'utf8'));
const m = await import(`${dir}/views/baseline-model.js`);
const o = await import(`${dir}/views/oscillation-model.js`);
const atm = 2.513e-3;
const bandEdges = [0.49, 0.5, 1, 1.5, 1.51].map((f) => m.inBand(f * m.maximumDistance(600, atm), 600, atm));
const state = m.resolve(data, null);
const sources = Object.fromEntries(data.published.sources.map((id) => [id, { title: 'HK design report', reference: { arxiv: '1805.04163' }, url: 'u' }]));
const csv = m.csvText({ ...data, version: 'v1' }, state, sources, { link: 'L', accessed: '2026-12-22' });
console.log(JSON.stringify({
  check: (({ computed, printed, km }) => ({ computed, printed, km }))(m.publishedCheck(data)),
  dune: m.maximumDistance(2500, atm), juno: m.maximumDistance(3, 7.49e-5), second: m.maximumDistance(600, atm, 2),
  atMax: o.oscillationProbability(m.maximumDistance(600, atm), 0.6, { deltaM2: atm, thetaDeg: 45 }),
  halfAtEdge: [0.5, 1.5].map((f) => o.oscillationProbability(f * m.maximumDistance(600, atm), 0.6, { deltaM2: atm, thetaDeg: 45 })),
  prob: m.probability(1.648, 3, atm, 0.08664),
  bandEdges, phase: m.PHASE,
  read: (({ phase, change, lOverE, fast }) => ({ phase, change, lOverE, fast }))(m.reading({ km: 1.648, mev: 3, dm2: atm, s2: 0.08664 })),
  averaged: (({ change, fast }) => ({ change, fast }))(m.reading({ km: 295, mev: 3, dm2: 1, s2: 0.1 })),
  state: { slug: state.experiment.slug, dm2: state.dm2, s2: state.s2, km: state.km, mev: state.mev },
  moved: (({ km, mev, dm2 }) => ({ km, mev, dm2 }))(m.resolve(data, { exp: 'juno', L: 9999999, E: -5 })),
  opens: Object.fromEntries(m.points(data).map((p) => [p.slug, m.presetOf(data, m.resolve(data, { exp: p.slug }).dm2, m.resolve(data, { exp: p.slug }).s2).id])),
  tests: Object.fromEntries(m.points(data).map((p) => [p.slug, m.testedBy(data, p).map((r) => r.id)])),
  csv, bib: m.bibtexText(data, sources), values: m.publishedValues(data).length,
}));
"""


@pytest.fixture(scope="module")
def node():
    if not NODE:
        pytest.skip("node is not installed")
    out = subprocess.run([NODE, "--input-type=module", "-e", NODE_SCRIPT, str(JS)], input=json.dumps(MAP),
                         capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def first_maximum_km(energy_gev, dm2):
    return math.pi / 2 * energy_gev / (1.267 * dm2)


def test_the_published_case_is_reproduced(node):
    assert node["check"]["printed"] == 600 and node["check"]["km"] == 295
    # 2 x 1.267 x 2.513e-3 x 295 / pi GeV
    assert node["check"]["computed"] == pytest.approx(2 * 1.267 * 2.513e-3 * 295 / math.pi * 1000, rel=1e-9)
    assert node["check"]["computed"] == pytest.approx(600, rel=0.01)
    assert node["state"] == {"slug": "t2k", "dm2": 2.513e-3, "s2": pytest.approx(4 * 0.47 * 0.53, abs=1e-3), "km": 295, "mev": 600}


def test_bands_are_where_the_oscillation_function_peaks(node):
    assert node["phase"] == MAP["formula"]["value"] == 1.267
    assert node["dune"] == pytest.approx(first_maximum_km(2.5, 2.513e-3))
    assert node["juno"] == pytest.approx(first_maximum_km(0.003, 7.49e-5))
    assert 45 < node["juno"] < 55  # JUNO stands at 52.5 km
    assert node["second"] == pytest.approx(3 * first_maximum_km(0.6, 2.513e-3))
    assert node["atMax"] == pytest.approx(1)
    assert node["halfAtEdge"] == [pytest.approx(0.5), pytest.approx(0.5)]
    ph = 1.267 * 2.513e-3 * 1648 / 3
    assert node["read"] == {"phase": pytest.approx(ph), "change": pytest.approx(0.08664 * math.sin(ph) ** 2),
                            "lOverE": pytest.approx(1.648 / 0.003), "fast": False}
    assert node["averaged"] == {"change": pytest.approx(0.05), "fast": True}
    assert node["bandEdges"] == [False, True, True, True, False]
    assert node["prob"] == pytest.approx(0.08664 * math.sin(1.267 * 2.513e-3 * 1648 / 3) ** 2, rel=1e-6)


def test_controls_are_clamped_and_each_experiment_opens_on_its_splitting(node):
    assert node["moved"] == {"km": 3000, "mev": 1, "dm2": 7.49e-5}
    for slug, preset in {"t2k": "atmospheric", "daya-bay": "theta13", "juno": "solar", "kamland": "solar",
                         "miniboone": "sterile", "stereo": "sterile", "lsnd": "sterile", "dune": "atmospheric"}.items():
        assert node["opens"][slug] == preset, slug
    assert node["tests"]["juno"] == ["solar"] and node["tests"]["daya-bay"] == ["atmospheric"]
    assert node["tests"]["miniboone"] == ["sterile"]


def test_the_download_holds_inputs_results_and_every_published_value(node):
    lines = node["csv"].lstrip("\ufeff").split("\r\n")
    header = lines.index("section,item,quantity,value,unit,source_id,reference,locator,quote")
    rows = [line for line in lines[header + 1:] if line]
    assert sum(line.startswith("published,") for line in rows) == node["values"]
    assert "your input,,distance,295,km,,,," in rows
    assert any(line.startswith("computed,,energy of first maximum at this distance,598,MeV") for line in rows)
    assert sum(line.startswith("computed,") for line in rows) == 5
    assert "computed,,L/E,491.7,km/GeV,,,," in rows
    assert any("src:hk-design-report-2018,arXiv:1805.04163" in line for line in rows)
    places = sum(len(e["places"]) for e in MAP["experiments"])
    assert sum(",distance (" in line for line in rows) == places
    assert "@misc{hk-design-report-2018" in node["bib"] and "1805.04163" in node["bib"]


def test_every_plotted_experiment_has_both_and_the_rest_are_listed():
    plotted = {row["id"] for row in MAP["experiments"]}
    listed = {i for group in MAP["not_plotted"] for i in group["ids"]}
    assert not plotted & listed
    for row in MAP["experiments"]:
        assert row["places"] and row["energy"], row["id"]
    wanted = {i for i, e in EXPERIMENTS.items()
              if {"topic:neutrino-oscillations", "topic:sterile-neutrinos", "topic:reactor-neutrinos"} & set(e.get("topic_ids", []))
              or e.get("kind") == "accelerator_neutrino"}
    assert wanted - plotted - listed == set()


def test_distances_match_the_atlas_records():
    detectors = [json.loads(p.read_text()) for p in (DATA / "detectors").glob("*.json")]
    held = json.dumps([list(EXPERIMENTS.values()), detectors], ensure_ascii=False)
    for row in MAP["experiments"]:
        quotes = [k["quantity"] for k in EXPERIMENTS[row["id"]].get("key_specs", []) if k.get("quantity", {}).get("dimension") == "length"]
        for place in row["places"]:
            d = place["distance"]
            # K2K and KamLAND hold the distance in prose, not as a quantity; the quote is still theirs.
            if row["slug"] in ("k2k", "kamland") or any(q["quote"] == d["quote"] for q in quotes):
                continue
            assert d["quote"] in held, (row["slug"], d["quote"])


def _problems(record):
    reader = models._Reader.__new__(models._Reader)
    reader.problems, reader.sourced = [], []
    baseline_map.read(reader, record, lambda i: EXPERIMENTS.get(i), models.SCHEMA, schema.UNITS["length"])
    return [(rule, tokens) for rule, tokens, _, _ in reader.problems]


def test_the_validator_refuses_wrong_or_missing_numbers():
    assert _problems(MAP) == []

    def broken(change):
        record = copy.deepcopy(MAP)
        change(record)
        return _problems(record)

    t2k = next(n for n, e in enumerate(MAP["experiments"]) if e["slug"] == "t2k")
    assert broken(lambda r: r["experiments"][t2k]["energy"].update(value=700))
    assert broken(lambda r: r["experiments"][t2k]["places"][0]["distance"].update(value=296))
    assert broken(lambda r: r["experiments"][t2k].pop("energy"))
    assert broken(lambda r: r["experiments"][t2k].update(places=[]))
    assert broken(lambda r: r["experiments"][t2k]["energy"].pop("quote"))
    assert broken(lambda r: r["splittings"][0]["dm2"].update(value=7.5e-5))
    assert broken(lambda r: r["not_plotted"][0]["ids"].append("experiment:t2k"))
