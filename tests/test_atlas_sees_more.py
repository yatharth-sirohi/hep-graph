"""What the detector sees, the detectors after the first two (views/sees-more.js and
sees-more-model.js): each rule that turns a particle and its energy into signals, the sourced
numbers in /atlas/sees/<slug>.json, and the words that say the events are made up."""

import json
import math
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, pages

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "static" / "atlas" / "js"
DATA = ROOT / "static" / "atlas" / "sees"
MODELS = ROOT / "static" / "atlas" / "generated" / "models"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed")
SLUGS = ["lhcb", "nova-far-detector", "lz", "juno", "pierre-auger-observatory"]


def run(script: str):
    head = (
        "import fs from 'node:fs';"
        f"const M = await import({json.dumps((JS / 'views' / 'sees-more-model.js').as_uri())});"
        f"const S = await import({json.dumps((JS / 'views' / 'sees-model.js').as_uri())});"
        f"const read = (s) => JSON.parse(fs.readFileSync({json.dumps(str(MODELS))} + '/' + s + '.json'));"
        f"const data = (s) => JSON.parse(fs.readFileSync({json.dumps(str(DATA))} + '/' + s + '.json'));"
        "const sum = (a) => a.reduce((x, y) => x + y, 0);"
    )
    out = subprocess.run([NODE, "--input-type=module", "-e", head + script], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


@needs_node
def test_lhcb_each_particle_lights_its_own_layers_and_slow_muons_stop():
    made = run("""
      const d = data('lhcb'); const layers = read('lhcb').layers; const out = {};
      for (const k of ['muon', 'electron', 'photon', 'pion']) for (const l of ['a', 'b', 'c']) {
        const e = M.lhcbEvent(d, layers, { kind: k, level: l, seed: 3 });
        out[k + l] = { s: e.signals, bend: e.bend, q: e.q };
      }
      d.levels.push({ id: 'z', value: 5 });
      out.slow = { s: M.lhcbEvent(d, layers, { kind: 'muon', level: 'z', seed: 3 }).signals };
      console.log(JSON.stringify(out));
    """)
    # At 5 GeV/c the path still points at the muon stations: only the iron stops it.
    assert not {"m2", "m3", "m4", "m5"} & set(made.pop("slow")["s"])
    muon_stations = {"m2", "m3", "m4", "m5"}
    assert muon_stations <= set(made["muonb"]["s"]) and muon_stations <= set(made["muonc"]["s"])
    assert not muon_stations & set(made["muona"]["s"])  # 2 GeV/c is under the sourced 6
    for name, event in made.items():
        if not name.startswith("muon"):
            assert not muon_stations & set(event["s"]), name
    for level in "abc":
        photon = made["photon" + level]
        assert set(photon["s"]) == {"spd-ps", "ecal"} and photon["bend"] == 0
        assert photon["s"]["spd-ps"] == "shower" and made["electron" + level]["s"]["spd-ps"] == "hit"
        assert made["electron" + level]["s"]["ecal"] == "shower" and "hcal" not in made["electron" + level]["s"]
    assert made["pionb"]["s"]["hcal"] == "shower" and made["pionb"]["s"]["ecal"] == "faint"
    assert made["muonb"]["s"]["ecal"] == "faint"
    # The bend is 0.3 x 4 Tm over the momentum, and RICH1 works from 1 to 60 GeV/c.
    for level, p in zip("abc", (2, 10, 50)):
        assert abs(made["muon" + level]["bend"]) == pytest.approx(0.3 * 4 / p)
        assert "rich1" in made["muon" + level]["s"]


@needs_node
def test_lhcb_the_words_match_the_layers_at_every_angle():
    made = run("""
      const d = data('lhcb'); const layers = read('lhcb').layers; const out = [];
      const hole = layers.find((l) => l.id === 'ecal').geom.hole[0] / 2;
      for (const kind of ['muon', 'electron', 'photon', 'pion']) for (const level of ['a', 'b', 'c']) for (let seed = 1; seed <= 200; seed += 1) {
        const choice = { kind, level, seed };
        const e = M.lhcbEvent(d, layers, choice);
        const [, [z1, x1], [z2, x2]] = e.path;
        out.push({ kind, level, ecal: 'ecal' in e.signals, hcal: 'hcal' in e.signals, words: M.words('lhcb', d, choice, e),
          hole: Math.abs(x1 + ((x2 - x1) * (12.7 - z1)) / (z2 - z1)) < hole });
      }
      console.log(JSON.stringify(out));
    """)
    for e in made:
        assert not e["hole"]  # a path through the beam hole could not light the calorimeter
        reached = e["ecal"] if e["kind"] in ("electron", "photon") else e["hcal"]
        assert ("bent out of the side" in e["words"]) == (not reached)
        assert reached or not re.search("stops in|too slow", e["words"])
        assert reached or e["level"] == "a"  # only the slowest are bent out
    assert {e["hcal"] for e in made if e["kind"] == "pion" and e["level"] == "a"} == {True, False}


@needs_node
def test_nova_a_muon_is_as_long_as_its_energy_and_an_electron_is_short_and_wide():
    made = run("""
      const d = data('nova-far-detector'); const out = [];
      for (const kind of ['muon', 'electron']) for (const level of ['a', 'b', 'c', 'd']) for (const seed of [1, 5]) {
        const e = M.novaEvent(d, { kind, level, seed });
        const z = e.hits.map((h) => h.z);
        out.push({ kind, level, seed, n: e.hits.length, planes: e.planesHit, span: Math.max(...z) - Math.min(...z),
          length: e.length, views: e.hits.map((h) => (h.plane % 2 === 0) === (h.view === 'x')).every(Boolean),
          cells: e.hits.every((h) => h.cell >= 0 && h.cell < 384 && h.plane >= 0 && h.plane < 896) });
      }
      console.log(JSON.stringify(out));
    """)
    energy = dict(zip("abcd", (0.5, 1, 2, 4)))
    for e in made:
        assert e["views"] and e["cells"]
        if e["kind"] == "muon":
            assert e["length"] == pytest.approx(energy[e["level"]] * 1000 / 2 / 100)  # 2 MeV in each cm
            assert e["n"] == e["planes"]  # one cell in each plane: a thin line
            assert e["span"] == pytest.approx(e["length"], abs=0.14)
        else:
            assert e["span"] < 5 and e["n"] > 1.3 * e["planes"]  # a spray: several cells a plane
    by = {(e["kind"], e["level"], e["seed"]): e for e in made}
    assert by["electron", "d", 1]["n"] > 2.5 * by["electron", "a", 1]["n"]
    assert by["muon", "d", 1]["span"] > 3 * by["electron", "d", 1]["span"]


@needs_node
def test_lz_the_second_flash_comes_late_by_depth_and_is_smaller_for_a_nucleus():
    made = run("""
      const d = data('lz'); const p = S.unitPlaces(read('lz'), 'tpc-sensors'); const out = [];
      for (const kind of ['er', 'nr']) for (const level of ['a', 'c']) for (const seed of [1, 2, 3, 4]) {
        const e = M.lzEvent(d, p, { kind, level, seed });
        const top = p.map((q, i) => [q, e.s2[i]]).filter(([q]) => q[1] > 0).sort((a, b) => b[1] - a[1])[0][0];
        out.push({ kind, level, seed, s1: e.s1Total, s2: e.s2Total, keV: e.keV, delay: e.delayUs, depth: e.depth, height: 2 * e.top,
          off: Math.hypot(top[0] - e.vertex[0], top[2] - e.vertex[2]), n: p.length });
      }
      console.log(JSON.stringify(out));
    """)
    for e in made:
        assert e["n"] == 494 and e["off"] < 0.12  # the brightest top sensor is over the hit
        assert e["delay"] == pytest.approx(e["depth"] / e["height"] * 800)
        assert 0 < e["depth"] < e["height"]
        light = e["keV"] * 5.3 * (0.5 if e["kind"] == "nr" else 1)
        assert e["s1"] == pytest.approx(light, abs=5 * math.sqrt(light) + 3)
        charge = e["keV"] * (8 if e["kind"] == "nr" else 30) * 820 * 0.1
        assert e["s2"] == pytest.approx(charge, rel=0.05)
    mean = lambda k: sum(e["s2"] / e["s1"] for e in made if e["kind"] == k) / 8
    assert mean("er") > 1.5 * mean("nr")


@needs_node
def test_juno_the_light_grows_with_the_energy_and_leans_to_the_near_side():
    made = run("""
      const d = data('juno'); const p = S.unitPlaces(read('juno'), 'large-sensors'); const out = [];
      for (const [kind, level] of [['positron', 'a'], ['positron', 'c'], ['neutron', 'a']]) for (const seed of [2, 7]) {
        const e = M.junoEvent(d, p, { kind, level, seed });
        const r = Math.hypot(...e.vertex);
        const along = p.map((q) => (q[0] * e.vertex[0] + q[1] * e.vertex[1] + q[2] * e.vertex[2]) / (Math.hypot(...q) * r));
        out.push({ kind, level, seed, total: e.total, MeV: e.MeV, r, n: p.length, lit: e.lit,
          near: sum(e.pe.filter((_, i) => along[i] > 0.5)), far: sum(e.pe.filter((_, i) => along[i] < -0.5)) });
      }
      console.log(JSON.stringify(out));
    """)
    for e in made:
        assert e["n"] == 17596
        mean = e["MeV"] * 1785  # the yield of the large sensors alone
        assert e["total"] == pytest.approx(mean, abs=5 * math.sqrt(mean))
        assert e["r"] <= 17.7 * 0.85 + 1e-9
        if e["r"] > 6:
            assert e["near"] > 1.2 * e["far"]
    assert any(e["r"] > 6 for e in made)
    wanted = sum(e["MeV"] for e in made) * 1785  # nothing is taken off for the small sensors
    assert sum(e["total"] for e in made) == pytest.approx(wanted, abs=4 * math.sqrt(wanted))
    assert {e["MeV"] for e in made if e["kind"] == "neutron"} == {2.223}


@needs_node
def test_auger_more_energy_reaches_more_tanks_and_the_times_give_the_slant():
    made = run("""
      const d = data('pierre-auger-observatory');
      const p = S.unitPlaces(read('pierre-auger-observatory'), 'main-array'); const out = [];
      for (const kind of ['vertical', 'slanted']) for (const level of ['a', 'b', 'c']) for (const seed of [1, 4, 9]) {
        const e = M.augerEvent(d, p, { kind, level, seed });
        out.push({ kind, level, seed, n: e.hits.length, eV: e.eV, duration: e.duration,
          hits: e.hits.map((h) => [h.signal, h.t, h.at, h.metres]), dir: e.dir, core: e.core });
      }
      console.log(JSON.stringify({ out, s: M.s1000(d, 1e19) }));
    """)
    assert made["s"] == pytest.approx((1e19 / 1.9e17) ** (1 / 1.025))
    by = {(e["kind"], e["level"], e["seed"]): e for e in made["out"]}
    for kind in ("vertical", "slanted"):
        for seed in (1, 4, 9):
            a, b, c = (by[kind, level, seed] for level in "abc")
            assert a["core"] == c["core"]  # the energy alone changed
            assert 3 <= a["n"] < b["n"] < c["n"]  # three tanks at the sourced full efficiency
    for e in made["out"]:
        times = [h[1] for h in e["hits"]]
        assert min(times) == 0
        if e["kind"] == "vertical":
            assert e["duration"] == 0
        else:
            assert e["duration"] > 2e-6
            first = e["hits"][0]
            for signal, t, at, _ in e["hits"]:  # a flat front at the speed of light
                along = (at[0] - first[2][0]) * e["dir"][0] + (at[2] - first[2][2]) * e["dir"][2]
                assert t - first[1] == pytest.approx(along / 299792458, abs=1e-12)
        for signal, _, _, metres in e["hits"]:
            assert signal >= 3
            assert signal == pytest.approx((e["eV"] / 1.9e17) ** (1 / 1.025) * (max(metres, 100) / 1000) ** -2.5)


@needs_node
def test_an_address_gives_the_same_event_and_a_fixed_flash_keeps_its_energy():
    made = run("""
      const d = data('juno');
      console.log(JSON.stringify({ ok: M.parseCase(d, 'positron.c.42'), junk: M.parseCase(d, 'tau.z.0'),
        fixed: M.parseCase(d, 'neutron.c.5'), text: M.caseText(M.parseCase(data('lz'), 'nr.a.12')),
        same: [1, 2].map(() => M.junoEvent(d, S.unitPlaces(read('juno'), 'large-sensors'), M.parseCase(d, 'positron.b.6')).total),
        fits: ['lhcb', 'nova-far-detector', 'lz', 'juno', 'pierre-auger-observatory'].flatMap((s) => data(s).kinds.flatMap(
          (k) => data(s).levels.map((l) => M.caseText({ kind: k.id, level: l.id, seed: 9999 })))) }));
    """)
    assert made["ok"] == {"kind": "positron", "level": "c", "seed": 42}
    assert made["junk"] == {"kind": "positron", "level": "b", "seed": 1}
    assert made["fixed"] == {"kind": "neutron", "level": "a", "seed": 5}
    assert made["text"] == "nr.a.12" and made["same"][0] == made["same"][1]
    for text in made["fits"]:  # state.js keeps `cs` only in this shape
        assert re.fullmatch(r"[a-z]{1,10}\.[a-z]{1,10}\.\d{1,4}", text), text


@needs_node
def test_each_page_says_it_is_made_up_and_what_it_leaves_out():
    made = run("""console.log(JSON.stringify({ badge: M.BADGE, more: M.MORE, out: M.MORE.map((s) => M.leftOut(s).join(' ')) }))""")
    assert "not data" in made["badge"] and "made-up" in made["badge"] and made["more"] == SLUGS
    for words in made["out"]:
        assert "not data" in words and "no noise" in words
    choices = {"lhcb": "not simulated", "nova-far-detector": "our choice", "lz": "our choices",
               "juno": "No light is absorbed", "pierre-auger-observatory": "our choices"}
    for slug, words in zip(SLUGS, made["out"]):
        assert choices[slug] in words
    view = (JS / "views" / "sees-more.js").read_text(encoding="utf-8")
    assert "id: 'se-badge' }, BADGE)" in view and "BADGE, sentence.textContent, ...leftOut(slug)" in view


def test_every_sourced_number_is_in_a_short_quote_of_a_source_its_model_cites():
    records = load.load_atlas(ROOT / "data" / "atlas")
    said = {
        "lhcb": ["4 Tm", "6 GeV/c", "1– 60 GeV/c"],
        "nova-far-detector": ["896 planes", "384", "15.5 m", "59.8 m", "3.9 cm", "6.6 cm", "2 × 10−3 GeV/cm"],
        "lz": ["494", "5.3 phe/keV", "800 µs", "∼820"],
        "juno": ["1785", "17596", "25587", "35.4 m", "212.9", "2.2-MeV", "from all large PMTs"],
        "pierre-auger-observatory": ["1660", "1500 m", "1.90", "1.025", "3 × 1018"],
    }
    for slug in SLUGS:
        data = json.loads((DATA / f"{slug}.json").read_text(encoding="utf-8"))
        model = (ROOT / "data" / "atlas" / "models" / f"{slug}.json").read_text(encoding="utf-8")
        layers = {layer["id"] for layer in json.loads(model)["layers"]}
        for claim in data["claims"].values():
            assert 0 < len(claim["quote"]) <= 300 and claim["locator"] and claim["label"]
            for ident in claim["sourceIds"]:
                url = records.get(ident)["url"]
                assert "wikipedia" not in url and "inspirehep" not in url
                assert ident in model, (slug, ident)
        quotes = " ".join(c["quote"] for c in data["claims"].values())
        for number in said[slug]:
            assert number in quotes, (slug, number)
        for signal in data["signals"]:
            assert signal["layer"] in layers and signal["claim"] in data["claims"] and signal["says"]
    numbers = lambda s: json.loads((DATA / f"{s}.json").read_text(encoding="utf-8"))["numbers"]
    assert numbers("lhcb") == {"fieldTm": 4, "muonMinGeV": 6, "richMinGeV": 1, "richMaxGeV": 60}
    assert numbers("lz") == {"pmts": 494, "phePerKeV": 5.3, "maxDriftUs": 800, "photonsPerElectron": 820}
    assert numbers("nova-far-detector") == {"planes": 896, "cellsPerPlane": 384, "cellWidthM": 0.039,
                                            "planeDepthM": 0.066, "widthM": 15.5, "lengthM": 59.8, "mipMeVPerCm": 2}
    assert numbers("juno") == {"pePerMeV": 1785, "largePmts": 17596, "captureUs": 212.9,
                               "captureMeV": 2.223, "sphereM": 17.7}
    assert numbers("pierre-auger-observatory") == {"spacingM": 1500, "aEV": 1.9e17, "b": 1.025, "fullEV": 3e18,
                                                   "stations": 1660}


def test_the_new_pages_are_served_listed_and_reached_from_each_other():
    view = (JS / "views" / "sees.js").read_text(encoding="utf-8")
    registry = (JS / "views" / "registry.js").read_text(encoding="utf-8")
    for slug in SLUGS:
        assert f"view/sees/{slug}" in pages.VIEW_PAGES
        assert f"['{slug}'," in view and f"['{slug}'," in registry
        assert f"What {pages.VIEW_PAGES[f'view/sees/{slug}'][0].split('What ')[1]}" in registry
