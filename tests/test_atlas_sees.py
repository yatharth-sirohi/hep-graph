"""What the detector sees (views/sees.js, sees-model.js): the made-up events, their sourced
numbers and the words that say they are made up."""

import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, pages

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "static" / "atlas" / "js"
MODELS = ROOT / "static" / "atlas" / "generated" / "models"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed")


def run(script: str):
    head = (
        "import fs from 'node:fs';"
        f"const M = await import({json.dumps((JS / 'views' / 'sees-model.js').as_uri())});"
        f"const read = (s) => JSON.parse(fs.readFileSync({json.dumps(str(MODELS))} + '/' + s + '.json'));"
        "const sk = () => M.unitPlaces(read('super-kamiokande'), M.SK_SENSORS);"
        "const ice = () => M.iceUnits(read('icecube'));"
    )
    out = subprocess.run([NODE, "--input-type=module", "-e", head + script], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


@needs_node
def test_the_angle_is_the_one_water_gives():
    angle = run("console.log(M.WATER_ANGLE)")
    assert angle == pytest.approx(math.degrees(math.acos(1 / 1.333)), abs=1e-9)
    assert 41.3 < angle < 41.5


@needs_node
def test_a_muon_ring_is_sharp_at_that_angle_and_an_electron_ring_is_not():
    made = run("""
      const p = sk(); const out = [];
      for (const way of ['side', 'floor', 'corner']) for (const kind of ['muon', 'electron']) for (const seed of [1, 7, 4321]) {
        const e = M.waterEvent(p, { kind, way, seed });
        const off = e.hits.map((i) => M.angleTo(e.vertex, e.dir, p[i]) - M.WATER_ANGLE);
        out.push({ way, kind, seed, n: off.length, rms: Math.sqrt(off.reduce((a, b) => a + b * b, 0) / off.length),
          far: Math.max(...off.map(Math.abs)), mean: off.reduce((a, b) => a + b, 0) / off.length,
          ring: e.ring, distance: e.distance });
      }
      console.log(JSON.stringify({ out, count: p.length }));
    """)
    assert made["count"] == 11129  # every sourced sensor is placed
    for e in made["out"]:
        assert e["n"] > 80
        assert e["ring"] == pytest.approx(e["distance"] * math.tan(math.acos(1 / 1.333)), rel=1e-9)
        if e["kind"] == "muon":
            assert e["far"] < 1.31 and abs(e["mean"]) < 0.3
        else:
            assert e["rms"] > 4 and e["far"] > 10


@needs_node
def test_the_ring_on_two_walls_is_as_far_across_as_the_distance_says():
    """Recomputed from the tank alone: an event near the middle, to the floor and to the side."""
    made = run("""
      const p = sk(); const tank = M.tankOf(p);
      const out = ['side', 'floor'].map((way) => { const e = M.waterEvent(p, { kind: 'muon', way, seed: 3 });
        return { way, vertex: e.vertex, distance: e.distance, ring: e.ring, hits: e.hits.map((i) => p[i]) }; });
      console.log(JSON.stringify({ tank, out }));
    """)
    tank = made["tank"]
    assert tank["radius"] == pytest.approx(16.9 - 0.25, abs=0.01)  # the sourced 33.8 m across, less half a sensor
    side, floor = made["out"]
    assert floor["distance"] == pytest.approx(floor["vertex"][1] + tank["half"], abs=1e-6)
    wall_x = -math.sqrt(tank["radius"] ** 2 - side["vertex"][2] ** 2)
    assert side["distance"] == pytest.approx(side["vertex"][0] - wall_x, abs=1e-6)
    on_floor = [h for h in floor["hits"] if abs(h[1] + tank["half"]) < 1e-6]
    assert len(on_floor) > 50
    for x, _, z in on_floor:  # a circle of radius d tan(theta) under the start
        assert math.hypot(x - floor["vertex"][0], z - floor["vertex"][2]) == pytest.approx(floor["ring"], abs=0.8)


@needs_node
def test_ice_events_light_in_time_order_near_the_track_or_the_burst():
    made = run("""
      const u = ice(); const out = [];
      for (const kind of ['track', 'cascade']) for (const way of ['a', 'b', 'c']) for (const seed of [1, 9]) {
        const e = M.iceEvent(u, { kind, way, seed });
        const dist = e.hits.map(({ unit }) => {
          if (kind === 'cascade') return Math.hypot(...unit.at.map((v, i) => v - e.centre[i]));
          const d = e.line[1].map((v, i) => v - e.line[0][i]); const len = Math.hypot(...d);
          const r = unit.at.map((v, i) => v - e.centre[i]);
          const s = r.reduce((a, v, i) => a + v * d[i] / len, 0);
          return Math.sqrt(Math.max(r.reduce((a, v) => a + v * v, 0) - s * s, 0));
        });
        out.push({ kind, way, seed, t: e.hits.map((h) => h.t), dist, strings: e.strings, line: e.line });
      }
      console.log(JSON.stringify({ out, units: u.length, strings: new Set(u.map((x) => x.string)).size, group: M.ICE.group }));
    """)
    assert (made["units"], made["strings"]) == (5160, 86)
    assert 1.35 < made["group"] < 1.37
    for e in made["out"]:
        assert len(e["t"]) > 40 and e["t"][0] == 0 and e["t"] == sorted(e["t"])
        assert max(e["dist"]) < (90 if e["kind"] == "track" else 220)
        if e["kind"] == "cascade":  # the light goes straight out: later the farther
            speed = 0.299792458 / made["group"]
            zero = e["dist"][0] / speed
            for t, r in zip(e["t"], e["dist"]):
                assert t == pytest.approx(r / speed - zero, abs=1e-6)
            assert e["strings"] < 25
        else:
            assert e["t"][-1] > 2500  # a long crossing, not a burst
    upward = next(e for e in made["out"] if e["kind"] == "track" and e["way"] == "c")
    assert upward["line"][1][1] > upward["line"][0][1]


@needs_node
def test_the_light_of_a_track_leaves_on_the_cone_and_travels_at_the_pulse_speed():
    """Each time worked out again: find the place on the path from which the sensor is seen at
    the Cherenkov angle, by halving, then add the muon's time to it and the light's from it."""
    made = run("""
      const u = ice(); const out = ['a', 'b', 'c'].map((way) => { const e = M.iceEvent(u, { kind: 'track', way, seed: 2 });
        return { line: e.line, hits: e.hits.map((h) => [h.t, h.unit.at]) }; });
      console.log(JSON.stringify(out));
    """)
    um, c = 0.4, 0.299792458
    phase = 1.55749 - 1.57988 * um + 3.99993 * um**2 - 4.68271 * um**3 + 2.09354 * um**4
    group = phase * (1 + 0.227106 - 0.954648 * um + 1.42568 * um**2 - 0.711832 * um**3)
    for e in made:
        start, end = e["line"]
        length = math.dist(start, end)
        way = [(b - a) / length for a, b in zip(start, end)]
        times = []
        for _, at in e["hits"]:
            low, high = -1000.0, length + 1000
            for _ in range(60):  # the angle grows as the muon comes nearer
                s = (low + high) / 2
                to = [p - a - s * w for p, a, w in zip(at, start, way)]
                far = math.hypot(*to)
                if sum(x * w for x, w in zip(to, way)) / far > 1 / phase:
                    low = s
                else:
                    high = s
            times.append(s / c + far * group / c)
        for (t, _), worked in zip(e["hits"], times):
            assert t == pytest.approx(worked - times[0], abs=1e-3)


@needs_node
def test_red_is_early_and_blue_is_late():
    assert run("console.log(JSON.stringify([0, 0.5, 1].map(M.timeColour)))") == ["#ff0000", "#00ff00", "#0000ff"]

    def light(colour):
        parts = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
        parts = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in parts]
        return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]

    # The first and last lights stand out from either background (3 to 1), and stay red and blue.
    drawn = run("console.log(JSON.stringify([false, true].map((w) => [0, 1].map((f) => M.drawnColour(f, w)))))")
    for (early, late), ground in zip(drawn, ("#0b1620", "#ffffff")):
        for colour in (early, late):
            a, b = sorted((light(colour), light(ground)))
            assert (b + 0.05) / (a + 0.05) > 3, (colour, ground)
        assert int(early[1:3], 16) > 150 > int(early[5:7], 16)
        assert int(late[5:7], 16) > 150 > int(late[1:3], 16)


@needs_node
def test_a_burst_has_a_place_and_a_track_a_way():
    assert run("console.log(JSON.stringify(['cascade', 'track', 'muon'].map(M.wayLegend)))") == [
        "Where it is", "Where it goes", "Where it goes"]


@needs_node
def test_the_opened_out_tank_joins_up_and_the_dark_front_is_the_side_facing_the_reader():
    made = run("""
      const tank = { radius: 10, half: 12 }; const f = (p) => M.unroll(p, tank); const q = 10 / Math.SQRT2;
      const seen = (p) => M.inFront(p, tank);
      console.log(JSON.stringify({ high: f([-q, 11, -q]), low: f([-q, -11, -q]), foot: f([-q, -11.999, -q]),
        floor: f([-q, -12, -q]), top: f([-q, 11.999, -q]), roof: f([-q, 12, -q]), right: f([0, 0, -10]), floorRight: f([0, -12, -10]),
        front: [seen([q, 0, q]), seen([0, 12, 0])], back: [seen([-q, 0, -q]), seen([q, -12, q])] }));
    """)
    assert made["high"][1] < 0 < made["low"][1]  # up is up
    for wall, cap in (("foot", "floor"), ("top", "roof")):  # the hinge: one place, drawn once
        assert made[wall] == pytest.approx(made[cap], abs=0.01)
    assert made["right"][0] > 0 and made["floorRight"][0] > 0  # seen from inside, on the same side
    assert made["front"] == [True, True] and made["back"] == [False, False]


@needs_node
def test_a_number_in_the_address_gives_the_same_event_again():
    made = run("""
      const p = sk(); const u = ice();
      const w = (seed) => M.waterEvent(p, { kind: 'electron', way: 'side', seed }).hits.join();
      const i = (seed) => M.iceEvent(u, { kind: 'track', way: 'a', seed }).hits.map((h) => h.unit.index).join();
      console.log(JSON.stringify({ same: [w(5) === w(5), i(5) === i(5)], other: [w(5) !== w(6), i(5) !== i(6)],
        parsed: M.parseCase('icecube', 'cascade.b.42'), junk: M.parseCase('super-kamiokande', 'tau.up.999999'),
        text: M.caseText(M.parseCase('super-kamiokande', 'electron.floor.12')) }));
    """)
    assert made["same"] == [True, True] and made["other"] == [True, True]
    assert made["parsed"] == {"kind": "cascade", "way": "b", "seed": 42}
    assert made["junk"] == {"kind": "muon", "way": "side", "seed": 1}
    assert made["text"] == "electron.floor.12"


@needs_node
def test_the_page_says_it_is_made_up_and_what_it_leaves_out():
    made = run("""console.log(JSON.stringify({ badge: M.BADGE, sk: M.leftOut('super-kamiokande', 'muon').join(' '),
      track: M.leftOut('icecube', 'track').join(' '), cascade: M.leftOut('icecube', 'cascade').join(' ') }))""")
    assert "made-up" in made["badge"] and "not data" in made["badge"] and "not a simulation" in made["badge"]
    for words in (made["sk"], made["track"], made["cascade"]):
        assert "not data" in words and "no noise" in words and "scatter" in words
    assert "not simulated" in made["sk"]
    assert "2,000,000 times" in made["track"] and "90 m" in made["track"] and "220 m" in made["cascade"]


@needs_node
def test_the_ring_words_give_the_sum_the_event_was_drawn_with():
    made = run("""
      const p = sk(); console.log(JSON.stringify(['side', 'floor'].map((way) => {
        const c = { kind: 'electron', way, seed: 1 }; const e = M.waterEvent(p, c);
        return { d: e.distance, n: e.hits.length, ring: M.ringWords(e), words: M.waterWords(c, e, p.length) }; })));
    """)
    for e in made:
        radius = e["d"] * math.tan(math.acos(1 / 1.333))
        assert f"{e['d']:.1f} m × tan 41.4° = {radius:.1f} m" in e["ring"]
        assert f"{e['n']} of 11,129 sensors light up" in e["words"] and "shower" in e["words"]


@needs_node
def test_what_is_said_of_the_ring_s_shape_is_what_the_lit_sensors_show():
    made = run("""
      const p = sk(); const tank = M.tankOf(p); const out = [];
      for (const way of ['side', 'floor', 'corner']) for (let seed = 1; seed <= 12; seed += 1) {
        const e = M.waterEvent(p, { kind: 'muon', way, seed });
        out.push({ way, face: e.face, words: M.ringWords(e), hits: e.hits.map((i) => p[i]) });
      }
      console.log(JSON.stringify({ tank, out }));
    """)
    radius, half = made["tank"]["radius"], made["tank"]["half"]
    faces = set()
    for e in made["out"]:
        wall = [h for h in e["hits"] if abs(h[1]) < half - 1e-6]
        floor = [h for h in e["hits"] if h[1] < -half + 1e-6]
        if e["way"] == "side":  # it heads for -x: across is the arc either side of that
            turns = [math.atan2(z, -x) * radius for x, _, z in wall]
            across, tall = max(turns) - min(turns), max(h[1] for h in wall) - min(h[1] for h in wall)
            assert across < 0.95 * tall and "narrower than it is tall" in e["words"]
        elif e["way"] == "corner":
            faces.add(e["face"])
            assert len(wall) > 20 and len(floor) > 20
            assert f"meets the {e['face']} at a slant" in e["words"]
            assert "part of it lies on the floor and part on the wall" in e["words"]
        else:
            assert "the ring is a circle" in e["words"]
    assert faces == {"wall", "floor"}


@needs_node
def test_every_number_used_is_in_a_quote_of_a_source_record():
    claims = run("console.log(JSON.stringify(M.CLAIMS))")
    records = load.load_atlas(ROOT / "data" / "atlas")
    text = {slug: " ".join(c["quote"] for c in rows) for slug, rows in claims.items()}
    for rows in claims.values():
        for c in rows:
            assert len(c["quote"]) <= 300 and c["locator"]
            for ident in c["sourceIds"]:
                url = records.get(ident)["url"]
                assert "wikipedia" not in url and "inspirehep" not in url
    assert "1.333" in text["super-kamiokande"] and "cos θc = (1/nβ)" in text["super-kamiokande"]
    assert "more diffuse light distribution than those from muons" in text["super-kamiokande"]
    assert "light is sharp as the muon travels" in text["super-kamiokande"]
    assert "smeared over many PMTs as the light comes from numerous positrons and electrons" in text["super-kamiokande"]
    for number in ("299 792 458", "41◦", "1.55749", "1.57988", "3.99993", "4.68271", "2.09354",
                   "0.227106", "0.954648", "1.42568", "0.711832", "red indicates early and blue late"):
        assert number in text["icecube"]


def test_the_pages_are_served_and_listed():
    for slug in ("sees", "sees/super-kamiokande", "sees/icecube"):
        assert f"view/{slug}" in pages.VIEW_PAGES
    rows = (JS / "views" / "activity-rows.js").read_text(encoding="utf-8")
    assert "{ slug: 'sees', title: 'What the detector sees'" in rows


def test_nothing_of_it_is_fetched_before_it_is_opened():
    for path in JS.rglob("*.js"):
        if path.name in ("sees.js", "sees-model.js", "sees-more.js", "sees-more-model.js"):
            continue  # the view's own modules, all behind the import below
        text = path.read_text(encoding="utf-8")
        assert not any(f"from './{n}.js'" in text for n in ("sees", "sees-model", "sees-more", "sees-more-model")), path
    assert "load: () => import('./sees.js')" in (JS / "views" / "registry.js").read_text(encoding="utf-8")
    view = (JS / "views" / "sees.js").read_text(encoding="utf-8")
    assert "from '../model3d/scene.js'" not in view and "import('../model3d/scene.js')" in view
    assert "from './sees-more" not in view and "import('./sees-more.js')" in view
    more = (JS / "views" / "sees-more.js").read_text(encoding="utf-8")
    assert "from '../model3d/scene.js'" not in more and "import('../model3d/scene.js')" in more


@needs_node
def test_every_activity_keeps_its_own_address_and_drops_it_elsewhere():
    """Four branches each added a key to state.js on the same lines: all four are read, written
    and forgotten on another page."""
    script = """
const at = (path) => { window.location = new URL('http://atlas.test' + path); };
globalThis.window = { location: null, addEventListener() {},
  history: { pushState: (s, t, url) => at(url), replaceState: (s, t, url) => at(url) } };
const out = [];
at('/atlas');
const state = await import(%s);
state.init();
for (const [slug, key, value] of [['sees/icecube', 'cs', 'nu.mu.12'], ['powers', 'pt', '3'], ['ride/lhc', 'rs', '2'], ['design', 'dl', 'ecal']]) {
  state.navigate({ entity: { type: 'view', slug: 'activities' } });
  const patch = state.patchFromLink(`/atlas/view/${slug}?${key}=${value}`);
  state.navigate(patch);
  const kept = window.location.search;
  state.navigate({ entity: { type: 'view', slug: 'fire' } });
  out.push([kept, window.location.search]);
}
console.log(JSON.stringify(out));
""" % json.dumps((JS / "state.js").as_uri())
    done = subprocess.run([NODE, "--input-type=module", "-e", script], capture_output=True, text=True, timeout=60)
    assert done.returncode == 0, done.stderr
    assert json.loads(done.stdout) == [["?cs=nu.mu.12", ""], ["?pt=3", ""], ["?rs=2", ""], ["?dl=ecal", ""]]
