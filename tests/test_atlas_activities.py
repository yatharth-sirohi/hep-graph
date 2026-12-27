"""Things to do (Part 3): "Fire a particle" and the list of activities.

The physics of static/atlas/js/model3d/particle-model.js is run in Node on the models built
from data/atlas, so the numbers are the sourced ones.  The page itself is checked in
tests/browser_atlas_activities.cjs.
"""

from __future__ import annotations

import json
import math
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models, pages

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed")

KINDS = ["electron", "photon", "muon", "pion", "neutron", "neutrino"]
ENERGIES = [0.5, 1, 2, 5, 20, 100]
DETECTORS = ["cms", "atlas"]


@pytest.fixture(scope="module")
def bundles():
    return models.build_bundles(load.load_atlas(DATA))


def _node(body: str, data) -> object:
    script = (
        "import fs from 'node:fs';\n"
        f"const M = await import({json.dumps((JS / 'model3d' / 'particle-model.js').as_uri())});\n"
        "const input = JSON.parse(fs.readFileSync(0, 'utf8'));\n" + body
    )
    result = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", script],
                            input=json.dumps(data), capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


TRACE = """
const out = {};
for (const [slug, bundle] of Object.entries(input.bundles)) {
  const det = M.detectorFrom(bundle);
  out[slug] = input.asks.map((ask) => M.trace(det, ask));
}
console.log(JSON.stringify(out));
"""


def _trace(bundles, asks, detectors=DETECTORS):
    return _node(TRACE, {"bundles": {s: bundles[f"models/{s}.json"] for s in detectors}, "asks": asks})


def _layer(bundles, slug, ident):
    return next(l for l in bundles[f"models/{slug}.json"]["layers"] if l["id"] == ident)


def _at_radius(points, radius):
    """Where the drawn line crosses `radius`."""
    for (ax, ay), (bx, by) in zip(points, points[1:]):
        ra, rb = math.hypot(ax, ay), math.hypot(bx, by)
        if ra <= radius <= rb:
            f = (radius - ra) / (rb - ra)
            return ax + f * (bx - ax), ay + f * (by - ay)
    raise AssertionError(f"the path never reaches {radius}")


def test_the_four_lhc_experiments_keep_their_own_pages(bundles):
    rows = bundles["models/index.json"]["models"]
    offered = {slug: row["fire"]["kind"] for slug, row in rows.items() if row["fire"]["ok"]}
    assert {s: k for s, k in offered.items() if k not in ("signals", "filter")} == {
        "cms": "barrel", "atlas": "barrel", "alice": "tracking", "lhcb": "forward"}
    # The other detectors work without a collider now, so a refusal must not say one is needed.
    assert "no sourced account" in rows["sno"]["fire"]["reason"]
    assert "layer by layer" in rows["zeus"]["fire"]["reason"]
    assert not any("collider" in (row["fire"]["reason"] or "") for row in rows.values())


@needs_node
def test_alice_stops_nothing_and_marks_only_charged_tracks(bundles):
    """No calorimeter goes round ALICE: everything leaves the slice; 0.5 GeV in 0.5 T curves
    with a radius of 3.33 m, gentle enough to leave."""
    (tracks,) = _trace(bundles, [{"kind": k, "energy": 0.5, "charge": -1, "phi": 0} for k in KINDS], ["alice"]).values()
    for track in tracks:
        charged = track["kind"] in ("electron", "muon", "pion")
        assert track["outcome"] == ("through" if charged else "left"), track["kind"]
        assert track["layer"] is None and not track["shower"]
        assert bool(track["marks"]) == charged
        assert math.hypot(*track["points"][-1]) > 7.9, track["kind"]
        assert "calorimeter" not in track["sentence"]
    assert tracks[0]["radius"] == pytest.approx(0.5 / (0.3 * 0.5))
    radii = sorted(math.hypot(*m) for m in tracks[0]["marks"])
    assert len(radii) == 9 and radii[-1] == pytest.approx((3.7 + 3.99) / 2)


def _forward(bundles, asks):
    return _node(f"""
const F = await import({json.dumps((JS / 'model3d' / 'forward-model.js').as_uri())});
const det = F.forwardFrom(input.lhcb);
console.log(JSON.stringify({{ bending: det.bending, parts: det.parts.map((p) => [p.id, p.z0, p.z1, p.half]),
  tracks: input.asks.map((a) => F.traceForward(det, a)) }}));
""", {"lhcb": bundles["models/lhcb.json"], "asks": asks})


@needs_node
def test_lhcb_magnet_kick_is_the_sourced_bending_power(bundles):
    """4 T m: the sine of the angle to the beam changes by 0.3 x 4 / p, opposite ways for
    opposite charges, and a particle with no charge goes straight."""
    got = _forward(bundles, [{"kind": "muon", "energy": 20, "charge": q, "slope": 0.12} for q in (-1, 1)]
                   + [{"kind": "photon", "energy": 20, "slope": 0.12}])
    assert got["bending"] == 4
    parts = {p[0]: p[1:] for p in got["parts"]}
    assert parts["t-stations"][0] == pytest.approx(8.4975) and parts["ecal"][:2] == pytest.approx([12.5, 12.92])
    out = []
    for track in got["tracks"]:
        (z0, x0), (z1, x1) = track["points"][-2:]
        out.append(math.sin(math.atan2(x1 - x0, z1 - z0)) - math.sin(0.12))
    assert out == pytest.approx([0.06, -0.06, 0], abs=1e-9)
    assert got["tracks"][0]["bend"] == pytest.approx(math.degrees(math.asin(math.sin(0.12) + 0.06) - 0.12))


@needs_node
def test_lhcb_momentum_limits_and_where_things_stop(bundles):
    ask = lambda kind, energy, charge=-1: {"kind": kind, "energy": energy, "charge": charge, "slope": 0.12}
    asks = [ask("pion", 1.4), ask("muon", 5.9), ask("muon", 3, 1), ask("muon", 2.9, 1), ask("muon", 6), ask("electron", 20), ask("photon", 20),
            ask("pion", 20), ask("neutron", 20), ask("neutrino", 20), ask("muon", 2), ask("pion", 6, 1),
            ask("electron", 5, 1), ask("pion", 5, 1)]
    tracks = _forward(bundles, asks)["tracks"]
    got = [(t["outcome"], t["layer"]) for t in tracks]
    # Between 3 and 6 GeV a muon marks M2 and M3 and stops in the iron behind them.
    assert "M2 and M3" in tracks[1]["sentence"] and len(tracks[4]["marks"]) - len(tracks[1]["marks"]) == 2
    assert got == [("swept", "magnet"), ("stopped", "m3"), ("stopped", "m3"), ("stopped", "hcal"), ("through", None), ("stopped", "ecal"),
                   ("stopped", "ecal"), ("stopped", "hcal"), ("stopped", "hcal"), ("left", None),
                   ("missed", None), ("hole", None),
                   # through the ECAL's hole on a slant: an electron is lost, a pion still meets the HCAL
                   ("hole", None), ("stopped", "hcal")]


def test_lhcb_and_alice_numbers_have_their_source():
    atlas = load.load_atlas(DATA)
    for name, ident, arxiv in (("forward-model.js", "src:lhcb-performance-arxiv-2015", "1412.6352"),
                               ("particle-model.js", "src:alice-performance-arxiv-2014", "1402.4476")):
        assert ident in (JS / "model3d" / name).read_text(encoding="utf-8")
        assert atlas.get(ident)["reference"]["arxiv"] == arxiv
    text = (JS / "model3d" / "forward-model.js").read_text(encoding="utf-8")
    for constant, words in (("REACH_GEV", "minimum momentum of {} GeV/c to reach"),
                            ("MUON_GEV", "approximately {} GeV/c"),
                            ("MUON_REACH_GEV", "minimum momentum of {} GeV/c is necessary for a muon")):
        value = re.search(rf"{constant} = ([0-9.]+);", text).group(1)
        assert words.format(value) in text


@needs_node
def test_radius_and_sideways_shift(bundles):
    """20 GeV in CMS's 3.8 T: 17.54 m, and 4.7 cm sideways at the calorimeter (1.29 m); the
    CMS particle-flow paper (arXiv:1706.04965, section 2) says 5 cm there."""
    (track,) = _trace(bundles, [{"kind": "electron", "energy": 20, "charge": -1, "phi": 0}], ["cms"])["cms"]
    assert track["radius"] == pytest.approx(20 / (0.3 * 3.8))
    assert round(track["radius"], 2) == 17.54
    x, y = _at_radius(track["points"], 1.29)
    assert math.hypot(x, y) == pytest.approx(1.29, abs=1e-4)
    assert abs(y) == pytest.approx(0.047, abs=0.001)


@needs_node
def test_bend_directions(bundles):
    """Field along +z (towards the reader): a positive particle heading along +x turns to -y."""
    plus, minus = _trace(bundles, [{"kind": "muon", "energy": 20, "charge": 1, "phi": 0},
                                   {"kind": "muon", "energy": 20, "charge": -1, "phi": 0}], ["cms"])["cms"]
    assert plus["points"][-1][1] < -0.1 < 0.1 < minus["points"][-1][1]
    for (ax, ay), (bx, by) in zip(plus["points"], minus["points"]):
        assert ax == pytest.approx(bx, abs=1e-9)
        assert ay == pytest.approx(-by, abs=1e-9)
    # It turns that way from the start, and leaves the coil in the direction it was going.
    assert all(y < 0 for _x, y in plus["points"][1:])
    way = [math.atan2(y1 - y0, x1 - x0) for (x0, y0), (x1, y1) in zip(plus["points"], plus["points"][1:])]
    steps = [b - a for a, b in zip(way, way[1:])]
    assert all(-0.03 < step < 0 for step in steps)


@needs_node
def test_outcome_table(bundles):
    out = _trace(bundles, [{"kind": k, "energy": 20, "charge": -1, "phi": 0} for k in KINDS])
    sentences = [
        ("stopped", "em", "The electron left a curved track and stopped in the electromagnetic calorimeter."),
        ("stopped", "em", "The photon left no track. It stopped in the electromagnetic calorimeter."),
        ("through", None, "The muon went through everything and left hits in the muon system."),
        ("stopped", "had", "The pion left a curved track and stopped in the hadron calorimeter."),
        ("stopped", "had", "The neutron left no track. It stopped in the hadron calorimeter."),
        ("left", None, "The neutrino left nothing. Physicists notice it only because some momentum is missing."),
    ]
    layers = {"cms": {"em": "ecal-barrel", "had": "hcal-barrel"}, "atlas": {"em": "lar-barrel", "had": "tile-barrel"}}
    for slug, tracks in out.items():
        for track, (outcome, role, sentence) in zip(tracks, sentences):
            assert (track["outcome"], track["layer"], track["sentence"]) == (
                outcome, layers[slug].get(role), sentence), (slug, track["kind"])
            assert track["dashed"] == (track["kind"] in ("photon", "neutron", "neutrino"))
            assert bool(track["marks"]) == (track["kind"] == "muon")
            assert bool(track["shower"]) == (outcome == "stopped")


@needs_node
def test_a_positive_electron_is_called_a_positron(bundles):
    out = _trace(bundles, [{"kind": "electron", "energy": 20, "charge": 1, "phi": 0},
                           {"kind": "electron", "energy": 20, "charge": -1, "phi": 0}])
    for tracks in out.values():
        assert [t["sentence"].split(" left ")[0] for t in tracks] == ["The positron", "The electron"]
    forward = _forward(bundles, [{"kind": "electron", "energy": 20, "charge": q, "slope": 0.12} for q in (1, -1)])
    assert [" ".join(t["sentence"].split()[:2]) for t in forward["tracks"]] == ["The positron", "The electron"]
    view = (JS / "views" / "fire-controls.js").read_text(encoding="utf-8")   # shared by both fire pages
    assert "${trackKindName(t.kind, t.charge)}" in view  # the track's title, too


@needs_node
def test_neutral_particles_are_never_curved(bundles):
    asks = [{"kind": k, "energy": e, "charge": 1, "phi": 1.0}
            for k in ("photon", "neutron", "neutrino") for e in ENERGIES]
    for tracks in _trace(bundles, asks).values():
        for track in tracks:
            assert track["radius"] is None
            for x, y in track["points"]:
                assert x * math.sin(1.0) == pytest.approx(y * math.cos(1.0), abs=1e-9)


@needs_node
def test_thresholds_of_correction_1(bundles):
    def cms(kind, *energies):
        return _trace(bundles, [{"kind": kind, "energy": e, "charge": 1, "phi": 0} for e in energies], ["cms"])["cms"]

    low, high = cms("electron", 0.7, 0.8)
    assert (low["outcome"], high["outcome"], high["layer"]) == ("curled", "stopped", "ecal-barrel")
    assert low["sentence"].endswith("turned back before reaching the electromagnetic calorimeter.")
    one, two_and_a_half, five = cms("muon", 1, 2.5, 5)
    assert one["outcome"] == "curled"
    assert (two_and_a_half["outcome"], two_and_a_half["layer"]) == ("stopped", "hcal-barrel")
    assert two_and_a_half["sentence"] == "The muon ran out of energy before the muon system."
    assert five["outcome"] == "through"
    # At the loss itself (3 GeV) nothing is left; just above it, the page says a real one might not get so far.
    three, just_above, twenty = cms("muon", 3, 3.5, 20)
    assert (three["outcome"], three["layer"]) == ("stopped", "hcal-barrel")
    assert just_above["outcome"] == "through" and "might not get so far" in just_above["note"]
    assert twenty["outcome"] == "through" and not twenty["note"]
    # A muon that runs out of energy makes no shower; a pion that ends in the same layer does.
    assert not two_and_a_half["shower"] and not three["shower"]
    soft, hard = cms("pion", 0.9, 1.2)
    assert (soft["outcome"], hard["outcome"], hard["layer"]) == ("curled", "stopped", "hcal-barrel")
    assert hard["shower"]


@needs_node
def test_every_path_ends_where_it_says(bundles):
    """The drawn end point lies inside the named layer, or beyond every layer, and no part of
    a curve goes further from the beam than twice its radius while it is in the field."""
    asks = [{"kind": k, "energy": e, "charge": q, "phi": 2.5} for k in KINDS for e in ENERGIES + [0.7, 0.8, 1.1, 3]
            for q in (1, -1)]
    for slug, tracks in _trace(bundles, asks).items():
        layers = bundles[f"models/{slug}.json"]["layers"]
        coil = next(l for l in layers if l["id"] == "solenoid")["geom"]["r0"]
        outer = max(l["geom"]["r1"] for l in layers
                    if l["geom"]["kind"] == "tube" and l["geom"]["z0"] <= 0 <= l["geom"]["z1"])
        for track in tracks:
            what = (slug, track["kind"], track["energy"])
            end = math.hypot(*track["points"][-1])
            if track["layer"] is None:
                assert end > outer, what
                continue
            geom = _layer(bundles, slug, track["layer"])["geom"]
            assert geom["r0"] < end < geom["r1"], (what, end, geom["r0"], geom["r1"])
            if track["outcome"] == "curled":
                assert _layer(bundles, slug, track["layer"])["role"] == "tracker", what
            if track["radius"]:
                for point in track["points"]:
                    if math.hypot(*point) <= coil:
                        assert math.hypot(*point) <= 2 * track["radius"] + 1e-9, what
            for _start, tip in track["shower"]:
                assert math.hypot(*tip) <= geom["r1"] + 1e-9, what


@needs_node
def test_slice_energies_and_dashes(bundles):
    got = _node("""
const slice = M.sliceBundle(input.atlas);
const lengths = [];
// A regression: a dash boundary that rounds to the end of the pattern once looped for ever.
for (let k = 1; k <= 300; k++) {
  const pieces = M.dashes([[0, 0], [k * 0.0371, k * 0.0113], [k * 0.05, 0]], k * 0.0007, k * 0.0005);
  lengths.push(pieces.length);
}
console.log(JSON.stringify({
  layers: slice.layers.map((l) => [l.id, l.ghost, l.geom.z0, l.geom.z1, l.geom.mirror]),
  energies: M.ENERGIES, dashed: Math.min(...lengths),
  ribbon: M.ribbon([[0, 0], [1, 0], [2, 0]], 0.1, 0.3).length,
  clamp: [M.clampEnergy(0.1), M.clampEnergy(400), M.clampEnergy(2.34567)],
}));
""", {"atlas": bundles["models/atlas.json"]})
    ids = [row[0] for row in got["layers"]]
    assert "muon-barrel-outer" in ids and "barrel-toroid" not in ids and "pixel-endcaps" not in ids
    assert all(row[1:] == [False, -0.25, 0.25, False] for row in got["layers"])
    energies = got["energies"]
    assert energies == sorted(set(energies)) and energies[0] == 0.5 and energies[-1] == 100
    assert {0.7, 0.8, 0.9, 1, 1.2, 2.5, 3, 5, 20} <= set(energies)
    assert got["dashed"] >= 1 and got["ribbon"] == 36
    assert got["clamp"] == [0.5, 100, 2.35]


def test_what_stops_where_has_its_source():
    text = (JS / "model3d" / "particle-model.js").read_text(encoding="utf-8")
    ident = re.search(r"STOP_SOURCE = '(src:[a-z0-9-]+)'", text).group(1)
    record = load.load_atlas(DATA).get(ident)
    assert record["reference"]["arxiv"] == "1706.04965" and record["retrieval"] == "full_text"


def test_pages(bundles):
    made = models.pages(bundles)
    offered = ["alice", "atlas", "cms", "lhcb", "dune-far-detector-1", "icecube", "juno", "lz",
               "nova-far-detector", "super-kamiokande", "katrin", "pierre-auger-observatory"]
    assert {p for p in made if p.startswith("view/fire")} == {"view/fire", *(f"view/fire/{s}" for s in offered)}
    assert made["view/fire/cms"][0] == "Fire a particle in the CMS detector"
    assert made["view/fire/icecube"][0] == "Fire a particle in the IceCube in-ice array"
    assert "view/activities" in pages.VIEW_PAGES


def test_activity_rows_are_one_per_line_and_lead_somewhere(bundles):
    sites = load.load_atlas(DATA).by_type("site")
    text = (JS / "views" / "activity-rows.js").read_text(encoding="utf-8")
    rows = re.findall(r"^  \{ slug: '([a-z0-9-]+)', title: '[^']+', lead: '[^']+', href: '/atlas/([a-z0-9/-]+)' \},$",
                      text, re.M)
    assert rows and len(rows) == text.count("slug:") and ("fire", "view/fire") in rows
    beamlines = load.load_atlas(DATA).by_type("beamline")
    served = (set(models.pages(bundles)) | set(pages.VIEW_PAGES) | set(pages.shaft_pages(sites))
              | set(pages.ride_pages(beamlines))
              | {f"view/{name}" for name in pages.FREE_VIEWS})
    for _slug, href in rows:
        assert href in served
