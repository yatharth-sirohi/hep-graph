"""Unit checks for "Bend a track" (static/atlas/js/views/bend*.js, models/bend.json, A43).

The model is run under Node on the built bundle; what it must give is worked out here by hand:
the circle of a charge in a field, its bow, the error of a three-point and of a many-point fit,
the zero-field limit, the charge sign, and the published case (CMS at 100 GeV/c).
"""
from __future__ import annotations

import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models
from hepgraph.atlas.build import build

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")


def _json(*parts: str) -> dict:
    return json.loads(DATA.joinpath(*parts).read_text(encoding="utf-8"))


FILE = _json("models", "bend.json")


@pytest.fixture(scope="module")
def built() -> dict:
    return build(DATA, ROOT / "static" / "atlas" / "generated", check=True).files


@pytest.fixture(scope="module")
def bundle(built: dict) -> dict:
    return json.loads(built["models/bend.json"])


NODE_SCRIPT = r"""
import fs from 'node:fs';
const dir = process.argv[1];
const data = JSON.parse(fs.readFileSync(0, 'utf8'));
const m = await import(`${dir}/views/bend-model.js`);
const trackers = data.detectors.map(m.trackerOf);
const k = data.formulas.curvature.value;
const slim = ({ points, ...e }) => ({ ...e, points: points.length });
const at = (i, over) => slim(m.estimate(trackers[i], { pt: 100, k, ...over }));
const flat = (n, L, sigma) => Array.from({ length: n }, (_, i) => ({ r: 0.3 + (L * i) / (n - 1), sigma }));
const start = m.stateOf(null, trackers);
const wild = m.stateOf({ pt: 1e9, q: -1, det: 'nosuch', b: -3, r: 99 }, trackers);
const results = m.estimates(start, trackers, k);
console.log(JSON.stringify({
  trackers: trackers.map((t) => ({ id: t.id, field: t.field, inner: t.inner, outer: t.outer, points: t.points.length })),
  cms: at(0, {}), atlas: at(1, {}), alice: at(2, {}), twice: at(0, { pt: 200 }), strong: at(0, { field: 7.6 }),
  wide: at(0, { outer: 2.32 }), zero: at(0, { field: 0 }), slow: at(0, { pt: 0.3 }),
  three: m.curvatureError(flat(3, 2, 1e-4)), many: m.curvatureError(flat(200, 2, 1e-4)),
  sag: [m.sagitta(10, 2), m.sagitta(Infinity, 2), m.sagitta(0.5, 2), m.sagitta(1e9, 1)],
  plus: m.pathPoint(5, 1, 1), minus: m.pathPoint(5, 1, -1), straight: m.pathPoint(Infinity, 1, 1),
  grow: [m.enlargement([0.0018, 0.0011], 2.466), m.enlargement([1], 2), m.enlargement([0, null], 2)],
  start, wild, published: [m.isPublishedCase(start, trackers), m.isPublishedCase({ ...start, pt: 50 }, trackers),
    m.isPublishedCase({ ...start, field: 2 }, trackers)],
  slowAt: [0.5, 1, 5, 10, 12].map((pt) => m.publishedAt(data.detectors[0], pt)[2].here),
  tidy: [m.tidy({ pt: 12.34567 }).pt, m.tidy({ pt: 99999 }).pt, m.tidy({ pt: 0 }).pt, m.tidy({ pt: null }).pt],
  atlasAt100: m.publishedAt(data.detectors[1], 100)[0].percent,
  alice: at(2, {}), aliceAt: m.publishedAt(data.detectors[2], 30).map((p) => p.here),
  header: m.CSV_HEADER, rows: m.csvRows(start, results, data, { byId: {} }), ids: m.sourceIds(data),
}));
"""


@pytest.fixture(scope="module")
def out(bundle: dict) -> dict:
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", NODE_SCRIPT, str(JS)],
                         input=json.dumps(bundle), capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout)


def test_radius_and_bow_against_hand_worked_values(out: dict) -> None:
    cms = out["cms"]
    assert cms["rho"] == pytest.approx(100 / (0.3 * 3.8))            # 87.72 m
    span = 1.16 - 0.044
    assert cms["span"] == pytest.approx(span)
    assert cms["bow"] == pytest.approx(span ** 2 / (8 * cms["rho"]), rel=1e-4)
    assert cms["bow"] == pytest.approx(1.77e-3, rel=0.01)
    assert cms["bowApprox"] == pytest.approx(0.3 * 3.8 * span ** 2 / 800)
    assert out["sag"][0] == pytest.approx(10 - math.sqrt(99))
    assert out["sag"][1] == 0 and out["sag"][2] is None
    assert out["sag"][3] == pytest.approx(1 / 8e9, rel=1e-6), "no digits lost for a nearly straight track"


def test_the_fit_error_against_hand_worked_cases(out: dict) -> None:
    # Three points at 0, L/2, L: k = 4 (y0 - 2 y1 + y2) / L^2, so dk = sqrt(96) sigma / L^2.
    assert out["three"] == pytest.approx(math.sqrt(96) * 1e-4 / 4, rel=1e-9)
    # Many even points: PDG eq. 35.68, sigma / L^2 * sqrt(720 / (N + 4)).
    assert out["many"] == pytest.approx(1e-4 / 4 * math.sqrt(720 / 204), rel=0.01)


def test_momentum_field_and_radius_scale_as_they_should(out: dict) -> None:
    base = out["cms"]["fraction"]
    assert out["twice"]["fraction"] == pytest.approx(2 * base)
    assert out["strong"]["fraction"] == pytest.approx(base / 2)
    assert out["wide"]["fraction"] == pytest.approx(base / 4)


def test_no_field_a_curled_track_and_the_sign_of_the_charge(out: dict) -> None:
    zero = out["zero"]
    assert zero["bow"] == 0 and zero["fraction"] is None and zero["ptLimit"] == 0 and zero["rho"] is None
    slow = out["slow"]                                               # 2 rho = 0.53 m, short of 1.16 m
    assert slow["curlsUp"] and slow["bow"] is None and slow["fraction"] is None
    assert out["plus"][0] > 0, "a positive charge in a field out of the page bends to the right"
    assert out["minus"] == [-out["plus"][0], out["plus"][1]]
    assert out["straight"] == [0, 1]
    assert math.hypot(*out["plus"]) == pytest.approx(1)
    assert out["grow"] == [200, 1, 1]


def test_the_published_case_reproduces_the_published_range(out: dict, bundle: dict) -> None:
    start = out["start"]
    assert (start["pt"], start["det"], start["field"], start["outer"], start["charge"]) == (100, "cms", 3.8, 1.16, 1)
    assert out["published"] == [True, False, False]
    design = bundle["detectors"][0]["published"][0]
    assert design["momentum"]["value"] == 100
    assert design["low"]["value"] <= 100 * out["cms"]["fraction"] <= design["high"]["value"]
    assert 100 * out["cms"]["fraction"] == pytest.approx(1.32, abs=0.02)
    # ALICE and ATLAS: the estimate counts hit resolution only, so it lies below what is published.
    assert 100 * out["atlas"]["fraction"] < out["atlasAt100"] == pytest.approx(math.hypot(5, 1))
    assert out["aliceAt"] == [False, True]
    assert out["slowAt"] == [False, True, True, True, False], "CMS prints one figure for 1 to 10 GeV/c"
    assert bundle["detectors"][0]["published"][1]["value"]["value"] > 100 * out["cms"]["fraction"]


def test_inputs_from_an_address_are_kept_in_range(out: dict) -> None:
    wild = out["wild"]
    assert (wild["pt"], wild["charge"], wild["det"], wild["field"], wild["outer"]) == (1000, -1, "cms", 0, 4)
    assert out["tidy"] == [12.346, 1000, 0.2, None], "what the address can hold and state.js reads back"


def test_every_field_and_radius_is_the_models_own(bundle: dict) -> None:
    for det in bundle["detectors"]:
        model = _json("models", f"{det['id']}.json")
        field = {f["id"]: f["value"] for f in model["field"]}
        assert det["field"]["value"] == field[FILE["detectors"][[d["id"] for d in bundle["detectors"]].index(det["id"])]["field"]["field"]]["value"]
        layers = {x["id"]: x for x in model["layers"]}
        raw = next(d for d in FILE["detectors"] if d["id"] == det["id"])
        for group, built_group in zip(raw["groups"], det["groups"]):
            key = "radii" if "radii" in group else "span"
            for ref, got in zip(group[key], built_group[key]):
                if "from_model" in ref:
                    want = layers[ref["layer"]]["dims"][ref["dim"]]
                    assert (got["value"], got["unit"], got["quote"]) == (want["value"], want["unit"], want["quote"])
                    assert "value" not in ref
    text = (JS / "views" / "bend.js").read_text(encoding="utf-8") + (JS / "views" / "bend-model.js").read_text(encoding="utf-8")
    for typed in ("3.8", "1.16", "2.466", "0.3 *", "= 0.3;", "130e-6", "20 to 30", "about 10 GeV", "pt >= 10"):
        assert typed not in text.replace("0.3 B", "").replace("0.3 is", ""), typed


def test_every_value_is_quoted_cited_and_downloaded(out: dict) -> None:
    sources = {json.loads(p.read_text(encoding="utf-8"))["id"] for p in (DATA / "sources").glob("*.json")}
    assert set(out["ids"]) <= sources and len(out["ids"]) == 6
    header = out["header"]
    rows = [dict(zip(header, row)) for row in out["rows"]]
    published = [r for r in rows if r["kind"] == "published"]
    assert all(r["source_id"] and r["quote"] and r["locator"] for r in published)
    shown = {(r["detector"], r["value"]) for r in published}
    for want in (("CMS", 3.8), ("ATLAS", 2), ("ALICE", 0.5), ("CMS", 2.8), ("ALICE", 159), ("ATLAS", 36)):
        assert want in shown, want
    said = {r["name"]: r["quote"] for r in published}
    assert "between 20 and 30%" in said["multiple scattering (left out)"]
    assert "pT = 10 GeV" in said["momentum below which scattering dominates"]
    assert {r["name"] for r in rows if r["kind"] == "input"} >= {"transverse momentum", "charge", "your tracker: magnetic field"}
    bows = {r["detector"]: r["value"] for r in rows if r["name"] == "bow over the measured span"}
    assert bows["CMS"] == pytest.approx(out["cms"]["bow"], rel=1e-5)
    assert set(bows) == {"CMS", "ATLAS", "ALICE", "Your tracker"}


def test_the_validator_asks_for_quotes_counts_and_real_references() -> None:
    records = load.load_atlas(DATA).models
    assert not models._bend(FILE, records)[0].problems

    def rules(change) -> set:
        broken = json.loads(json.dumps(FILE))
        change(broken)
        return {rule for rule, *_ in models._bend(broken, records)[0].problems}

    assert "model-quote" in rules(lambda f: f["detectors"][0]["groups"][1]["sigma"][0]["value"].pop("quote"))
    assert "model-quote" in rules(lambda f: f["formulas"]["resolution"].pop("locator"))
    assert "model-quote" in rules(lambda f: f["formulas"]["low_momentum"].pop("quote"))
    assert "model-from-spec" in rules(lambda f: f["detectors"][0]["field"].update(field="nosuch"))
    assert "model-count" in rules(lambda f: f["detectors"][1]["groups"][2]["sigma"][0].update(n=35))
    assert "model-dimension" in rules(lambda f: f["detectors"][2]["published"][0]["value"].update(unit="GeV"))


def test_the_page_is_registered_built_and_keeps_its_own_address_keys(built: dict) -> None:
    pages = json.loads(built["pages.json"])["pages"]
    assert pages["view/bend"][0] == "Bend a track: how a magnet measures momentum"
    assert "bend" not in json.loads(built["models/index.json"])["models"]
    rows = (JS / "views" / "activity-rows.js").read_text(encoding="utf-8")
    assert rows.count("href: '/atlas/view/bend'") == 1
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", STATE_SCRIPT, (JS / "state.js").as_uri()],
                         capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr
    got = json.loads(run.stdout)
    assert got["opened"] == {"pt": 10, "q": -1, "det": "alice", "b": 1, "r": 2.5}
    assert got["written"] == "?bt1=0.3&bt3=atlas"
    assert got["linked"] == {"det": "alice"}
    assert got["left"] == {"search": "", "bend": None}


STATE_SCRIPT = r"""
const at = (path) => { window.location = new URL('http://atlas.test' + path); };
globalThis.window = { location: new URL('http://atlas.test/atlas/view/bend?bt1=10&bt2=-1&bt3=alice&bt4=1&bt5=2.5'),
  addEventListener: () => {}, history: { pushState: (s, t, url) => at(url), replaceState: (s, t, url) => at(url) } };
const state = await import(process.argv[1]);
state.init();
const opened = state.get().bend;
state.patchQuietly({ bend: { pt: 0.3, det: 'atlas' } });
const written = window.location.search;
const linked = state.patchFromLink('/atlas/view/bend?bt3=alice').bend;
state.navigate({ entity: { type: 'view', slug: 'design' } });
console.log(JSON.stringify({ opened, written, linked, left: { search: window.location.search, bend: state.get().bend } }));
"""
