""""Fire a particle" outside a collider: water, scintillator, argon, xenon, planes, ice and air.

What each particle does is data (data/atlas/models/fire-<slug>.json). The rules and the
drawing (static/atlas/js/model3d/fire-signals-*.js) are run in Node on the built files.
"""

from __future__ import annotations

import copy
import datetime as dt
import json
import math
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models, validate

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed")
DAY = "2026-12-22"
DETECTORS = ["super-kamiokande", "juno", "dune-far-detector-1", "lz", "nova-far-detector", "icecube",
             "pierre-auger-observatory"]
AUGER = "pierre-auger-observatory"


@pytest.fixture(scope="module")
def atlas():
    return load.load_atlas(DATA)


@pytest.fixture(scope="module")
def bundles(atlas):
    return models.build_bundles(atlas)


def _node(body: str, data=None):
    script = "import fs from 'node:fs';\nconst input = JSON.parse(fs.readFileSync(0, 'utf8'));\n" + body
    result = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", script], cwd=ROOT,
                            input=json.dumps(data), capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


@pytest.fixture(scope="module")
def fired(bundles):
    """{(detector, particle, energy): {...respond, svg}} for every particle at every energy."""
    records = {slug: bundles[f"models/fire-{slug}.json"] for slug in DETECTORS}
    rows = _node(f"""
const M = await import({json.dumps((JS / 'model3d' / 'fire-signals-model.js').as_uri())});
const D = await import({json.dumps((JS / 'model3d' / 'fire-signals-draw.js').as_uri())});
const out = [];
for (const [slug, record] of Object.entries(input)) for (const p of record.particles) for (const energy of record.energy.values) {{
  const ev = M.respond(record, {{ id: p.id, energy }});
  out.push([slug, p.id, energy, {{ ...ev, svg: D.signalsSvg(record, ev, {{ theme: 'dark' }}).svg }}]);
}}
console.log(JSON.stringify(out));
""", records)
    return {(slug, pid, energy): ev for slug, pid, energy, ev in rows}


def test_seven_more_detectors_are_offered_and_their_files_are_served(bundles):
    rows = bundles["models/index.json"]["models"]
    assert {s for s, r in rows.items() if r["fire"].get("kind") == "signals"} == set(DETECTORS)
    for slug in DETECTORS:
        assert bundles[f"models/{slug}.json"]["fire"] == {"ok": True, "reason": None, "kind": "signals"}
        assert f"fire-{slug}" not in rows
        assert bundles[f"models/fire-{slug}.json"]["detector"] == slug
    made = models.pages(bundles)
    assert made["view/fire/lz"] == ("Fire a particle in the LZ detector",
                                    "Send a particle into the LZ detector and see what the detector records.")


@needs_node
def test_every_particle_draws_and_names_its_rule(fired):
    for key, ev in fired.items():
        assert ev["sentence"] and ev["records"] and ev["rule"], key
        assert f'data-drawing="{ev["drawing"]}"' in ev["svg"], key
        assert "NaN" not in ev["svg"] and "undefined" not in ev["svg"], key


@needs_node
def test_nothing_is_drawn_as_recorded_before_the_first_shot(bundles):
    records = {slug: bundles[f"models/fire-{slug}.json"] for slug in DETECTORS}
    pictures = _node(f"""
const D = await import({json.dumps((JS / 'model3d' / 'fire-signals-draw.js').as_uri())});
console.log(JSON.stringify(Object.fromEntries(Object.entries(input).map(([s, r]) => [s, D.signalsSvg(r, null, {{ theme: 'dark' }}).svg]))));
""", records)
    for slug, svg in pictures.items():
        assert 'data-drawing="empty"' in svg and 'class="fs-' not in svg, slug
        for words in ("no trace", "no ring", "one flash", "S1", "apart", "quiet", "neutrino", "NaN", "undefined"):
            assert words not in svg, (slug, words)


@needs_node
def test_the_rule_does_not_claim_the_energy_matters_where_it_does_not(fired):
    for slug, particle in (("juno", "muon"), ("lz", "wimp"), ("icecube", "muon"), ("nova-far-detector", "neutrino")):
        energies = sorted(e for s, p, e in fired if (s, p) == (slug, particle))
        ends = [fired[slug, particle, e] for e in (energies[0], energies[-1])]
        same = ends[0]["svg"] == ends[1]["svg"]
        assert ("changes nothing" in ends[0]["rule"]) == same, (slug, particle)


@needs_node
def test_water_rings_sharp_fuzzy_two_and_the_muon_threshold(fired):
    def spread(svg):
        dots = re.findall(r'<circle cx="([\d.]+)" cy="([\d.]+)" r="1.8"', svg)
        radii = [math.hypot(float(x) - 470, float(y) - 195) for x, y in dots]
        return max(radii) - min(radii)

    muon = fired["super-kamiokande", "muon", 1000]
    electron = fired["super-kamiokande", "electron", 1000]
    assert (muon["drawing"], electron["drawing"]) == ("sharp-ring", "fuzzy-ring")
    assert spread(muon["svg"]) < 4 < 20 < spread(electron["svg"])
    assert fired["super-kamiokande", "pi0", 1000]["drawing"] == "two-fuzzy-rings"
    slow = fired["super-kamiokande", "muon", 100]
    assert slow["drawing"] == "unseen" and 'r="1.8"' not in slow["svg"] and "too slow" in slow["sentence"]
    assert fired["super-kamiokande", "muon", 300]["drawing"] == "sharp-ring"


@needs_node
def test_track_lengths_are_energy_over_the_sourced_energy_loss(fired):
    assert fired["dune-far-detector-1", "muon", 1]["length"] == pytest.approx(1000 / 2.12 / 100)
    assert fired["nova-far-detector", "muon", 2]["length"] == pytest.approx(10)
    assert 'data-length="10"' in fired["nova-far-detector", "muon", 2]["svg"]
    assert "fs-track" not in fired["nova-far-detector", "electron", 2]["svg"]


@needs_node
def test_a_photon_has_a_gap_an_electron_none(fired):
    photon = fired["dune-far-detector-1", "photon", 2]
    assert photon["gap"] == pytest.approx(0.18) and "fs-gap" in photon["svg"]
    assert "fs-gap" not in fired["dune-far-detector-1", "electron", 2]["svg"]
    assert fired["dune-far-detector-1", "pi0", 2]["svg"].count('class="fs-gap"') == 2


@needs_node
def test_light_counts_follow_the_energy(fired):
    assert fired["juno", "gamma", 4]["light"] == pytest.approx(4 * 1785)
    assert fired["icecube", "nue", 10]["light"] == pytest.approx(10 * 1000 * 100000)
    lit = [fired["icecube", "nue", e]["svg"].count('class="fs-hit"') for e in (0.1, 1, 10, 100)]
    assert lit == sorted(lit) and lit[0] < lit[-1]


@needs_node
def test_two_flashes_two_pulses_tracks_and_cascades(fired):
    assert fired["juno", "antineutrino", 4]["svg"].count('class="fs-flash"') == 2
    assert fired["juno", "gamma", 4]["svg"].count('class="fs-flash"') == 1
    assert "neutron caught" not in fired["juno", "gamma", 4]["svg"]

    def s2_over_s1(particle):
        ev = fired["lz", particle, 15]
        assert ev["delay"] == 400  # half of the sourced 800 µs
        tops = dict((name, 290 - float(y)) for y, name in
                    re.findall(r'y2="([\d.]+)"[^>]*data-pulse="(s[12])"', ev["svg"]))
        return tops["s2"] / tops["s1"]

    assert s2_over_s1("wimp") == pytest.approx(s2_over_s1("neutron"))
    assert s2_over_s1("wimp") < s2_over_s1("gamma")
    assert "vetoed" in fired["lz", "neutron", 15]["svg"] and "vetoed" not in fired["lz", "wimp", 15]["svg"]
    assert "fs-track" in fired["icecube", "numu", 10]["svg"]
    assert "fs-track" not in fired["icecube", "nue", 10]["svg"]


def _tanks(svg):
    """[(x, y, r)] of the lit tanks in the map of an air shower."""
    return [tuple(map(float, m)) for m in re.findall(r'<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"[^>]*class="fs-hit"', svg)]


@needs_node
def test_the_air_shower_signal_is_the_published_energy_rule(fired):
    for energy in (3, 10, 50):
        want = (energy * 1e18 / 1.90e17) ** (1 / 1.025)
        for particle in ("proton", "iron"):
            ev = fired[AUGER, particle, energy]
            assert ev["signal"] == pytest.approx(want)
            assert f"about {float(f'{want:.2g}'):g} VEM" in ev["rule"] and "38°" in ev["rule"]
    for particle in ("photon", "neutrino"):
        assert "signal" not in fired[AUGER, particle, 10] and "VEM" not in fired[AUGER, particle, 10]["rule"]


def test_how_often_and_how_long_the_observatory_watches_is_as_printed(atlas):
    numbers = atlas.models[f"fire-{AUGER}"]["numbers"]
    assert {k: numbers[k]["value"] for k in ("full-efficiency", "rate-above-3", "rate-above-10", "exposure",
                                             "telescope-time")} == {
        "full-efficiency": 3, "rate-above-3": 14500, "rate-above-10": 1500, "exposure": 5500, "telescope-time": 15}
    # Rate = flux x exposure. Between 4 and 40 EeV the flux falls as E^-2.69 (arXiv:0806.4302), and faster below,
    # so the rate falls at least as fast as E^-1.69 from 3 to 10 EeV.
    assert numbers["rate-above-3"]["value"] / numbers["rate-above-10"]["value"] > (10 / 3) ** 1.69
    for key in ("rate-above-3", "rate-above-10", "exposure"):
        assert f"{numbers[key]['value']:,}" in numbers[key]["display"]


@needs_node
def test_the_footprint_on_the_tanks_follows_energy_particle_and_slant(fired):
    def lit(particle, energy):
        return _tanks(fired[AUGER, particle, energy]["svg"])

    for particle in ("proton", "iron", "photon", "neutrino"):
        counts = [len(lit(particle, e)) for e in (3, 10, 50)]
        assert 3 <= counts[0] < counts[1] < counts[2], (particle, counts)
    assert len(lit("photon", 10)) < len(lit("proton", 10))

    def elongation(particle):
        xs, ys, _ = zip(*lit(particle, 3))  # at 3 EeV the patch is not cut off by the edge of the map
        return (max(xs) - min(xs)) / (max(ys) - min(ys))

    assert elongation("neutrino") > 1.5 * elongation("proton")


@needs_node
def test_iron_showers_highest_then_proton_photon_and_the_neutrino_deepest(fired):
    def height(particle):
        ys = [float(y) for y in re.findall(r'<line x1="[-\d.]+" y1="([\d.]+)"[^>]*class="fs-shower"', fired[AUGER, particle, 10]["svg"])]
        return sum(ys) / len(ys)

    assert height("iron") < height("proton") < height("photon") < height("neutrino")
    muons = {p: fired[AUGER, p, 10]["svg"].count('class="fs-muon"') for p in ("proton", "iron", "photon")}
    assert muons["photon"] < muons["proton"] < muons["iron"]


def test_every_number_and_claim_is_sourced(atlas):
    for slug in DETECTORS:
        record = atlas.models[f"fire-{slug}"]
        for item in [*record["numbers"].values(), *(c for p in record["particles"] for c in p["claims"])]:
            assert item["quote"] and item["locator"] and all(atlas.get(s) for s in item["sources"])


@pytest.mark.parametrize("break_it, rule", [
    (lambda r: r["numbers"]["mip"].pop("quote"), "model-quote"),
    (lambda r: r["numbers"]["mip"].update(value=3.0), "model-quote"),
    (lambda r: r["numbers"]["mip"].update(printed="9.9 MeV/cm"), "model-quote"),
    (lambda r: r["particles"][0]["claims"][0].pop("locator"), "model-quote"),
    (lambda r: r["particles"][0]["layers"][0].update(id="no-such-layer"), "model-type"),
    (lambda r: r["particles"][0].update(drawing="sparkles"), "model-type"),
    (lambda r: r["particles"][0]["rule"].update(type="drift"), "model-type"),
])
def test_the_validator_rejects_a_broken_file(atlas, break_it, rule):
    day = dt.date.fromisoformat(DAY)
    context = validate._Context(atlas=atlas, build_date=day, raw=validate._read_raw(Path(atlas.root)),
                                selection=DAY[:7])
    record = copy.deepcopy(atlas.models["fire-dune-far-detector-1"])
    saved = atlas.models
    atlas.models = {"dune-far-detector-1": saved["dune-far-detector-1"], "fire-dune-far-detector-1": record}
    try:
        def errors():
            return {f.rule for f in models.check(context)
                    if f.level == "error" and "fire-" in f"{f.pointer}{getattr(f, 'path', '')}{f.message}"}

        before = {(f.rule, f.pointer, f.message) for f in models.check(context)}
        break_it(record)
        new = {f.rule for f in models.check(context)
               if f.level == "error" and (f.rule, f.pointer, f.message) not in before}
    finally:
        atlas.models = saved
    assert rule in new


@pytest.mark.parametrize("break_it", [
    lambda r: r["particles"][0]["rule"].pop("exponent"),
    lambda r: r["particles"][0]["rule"].update(exponent="angle"),
    lambda r: r["energy"].update(unit="TeV"),
])
def test_the_validator_rejects_a_broken_shower_rule(atlas, break_it):
    record = copy.deepcopy(atlas.models[f"fire-{AUGER}"])
    pair = {AUGER: atlas.models[AUGER]}

    def found(r):
        return [p for p in models._fire_response(r, pair).problems if "shower-size" in str(p)]

    assert not found(record)
    break_it(record)
    assert found(record)


@needs_node
def test_the_address_holds_the_particle_and_leaves_the_barrel_address_alone():
    out = _node("""
globalThis.window = { location: new URL('http://atlas.test/atlas/view/fire/lz?fs=gamma&fe=40'), addEventListener() {},
  history: { pushState(s, _, u) { window.location = new URL(u, window.location); }, replaceState(s, _, u) { window.location = new URL(u, window.location); } } };
const state = await import('./static/atlas/js/state.js');
const first = state.init().fire;
state.patchQuietly({ fire: { signal: 'wimp', energy: 5 } });
const edited = window.location.search;
const barrel = state.patchFromLink('/atlas/view/fire/cms?fp=muon&fm=20&fq=1').fire;
const bad = state.patchFromLink('/atlas/view/fire/lz?fs=<b>').fire;
console.log(JSON.stringify({ first, edited, barrel, bad: bad ?? null }));
""")
    assert out["first"] == {"signal": "gamma", "energy": 40}
    assert "fs=wimp" in out["edited"] and "fe=5" in out["edited"] and "fp=" not in out["edited"]
    assert out["barrel"] == {"kind": "muon", "energy": 20, "charge": 1}
    assert out["bad"] is None
