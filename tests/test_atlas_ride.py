"""Unit checks for "Ride the beam" (static/atlas/js/views/ride*.js), models 5.2 and correction 11.

The stops and paths are computed by ride-model.js, run under Node on bundles built in memory
from data/atlas; what they must equal is read and computed here, independently, from the
records themselves:

  * the path the camera rides round each ring is as long as the ring's sourced circumference,
    within 1 %, and Linac4's as its sourced length;
  * the neutrino's chord is the sourced baseline, and the depth of its lowest point follows
    from that and the sourced mean radius of the Earth;
  * the numbers the ride computes with are sourced, and the pages and the list row exist.
"""
from __future__ import annotations

import json
import math
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from atlas_records import whole_atlas

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
C_KM_S = 299_792.458

NODE_SCRIPT = r"""
import fs from 'node:fs';
const dir = process.argv[1];
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const model = await import(`${dir}/views/ride-model.js`);
const rows = await import(`${dir}/views/beam-rows.js`);
const facts = input.facts.facts;
const ride = model.protonRide(input.atlas, input.bundle, facts);
const proton = ride.stages.map((s) => ({
  id: s.id, kind: s.kind, path: s.path, length: s.length, before: s.before, beta: s.beta,
  energyIn: s.energyIn && s.energyIn.quantity.display, energyOut: s.energyOut.quantity.display,
}));
const beams = rows.beamRows(input.atlas).filter((row) => row.sourcedKm).map((row) => {
  const n = model.neutrinoRide(row, facts);
  return {
    arg: row.arg, chord: n.geometry.chordKm, sagitta: n.geometry.sagittaKm, dip: n.geometry.dipDeg,
    seconds: n.realSeconds, depths: [0, n.chord / 4, n.chord / 2, n.chord].map((s) => model.depthAlong(n, s)),
  };
});
console.log(JSON.stringify({
  proton, total: ride.total, miss: ride.collision.miss, energy: ride.collision.energy.quantity.display, beams,
}));
"""


def _record(folder: str, slug: str) -> dict:
    return json.loads((DATA / folder / f"{slug}.json").read_text(encoding="utf-8"))


def _metres(quantity: dict) -> float:
    return quantity["value"] * {"m": 1, "km": 1000}[quantity["unit"]]


def _length(path: list[list[float]]) -> float:
    return sum(math.dist(a, b) for a, b in zip(path, path[1:]))


@pytest.fixture(scope="module")
def built() -> dict:
    from hepgraph.atlas.build import build

    result = build(DATA, ROOT / "static" / "atlas" / "generated", check=True)
    return {"atlas.json": whole_atlas(result.files)} | {name: json.loads(result.files[name]) for name in (
        "geometry/cern.json", "models/ride-facts.json", "models/index.json", "pages.json")}


@pytest.fixture(scope="module")
def out(built: dict) -> dict:
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run(
        [NODE, "--input-type=module", "-e", NODE_SCRIPT, str(JS)],
        input=json.dumps({"atlas": built["atlas.json"], "bundle": built["geometry/cern.json"],
                          "facts": built["models/ride-facts.json"]}),
        capture_output=True, text=True, check=True, timeout=60,
    )
    return json.loads(run.stdout)


def test_the_proton_rides_the_chain_in_order(out: dict) -> None:
    assert [s["id"].split(":")[1] for s in out["proton"]] == ["linac4", "psb", "ps", "sps", "lhc"]
    assert [s["energyOut"] for s in out["proton"]] == [
        "160 MeV", "2 GeV", "up to 26 GeV", "up to 450 GeV", "6.8 TeV per beam"]
    assert out["energy"] == "13.6 TeV"


def test_each_ring_is_as_long_as_its_sourced_circumference(out: dict) -> None:
    before = 0.0
    for stage in out["proton"]:
        slug = stage["id"].split(":")[1]
        key = "length" if slug == "linac4" else "circumference"
        sourced = _metres(_record("accelerators", slug)["specs"][key])
        ridden = _length(stage["path"])
        assert ridden == pytest.approx(sourced, rel=0.01), slug
        assert stage["before"] == pytest.approx(before), slug
        before += sourced
        if stage["kind"] == "ring":
            assert math.dist(stage["path"][0], stage["path"][-1]) < 1e-6, f"{slug} does not close"
    assert out["total"] == pytest.approx(before)
    # The lap of the LHC ends on the ring where ATLAS is, not somewhere else on its 27 km.
    assert out["miss"] < 100


def test_the_speeds_follow_from_the_energies(out: dict) -> None:
    rest = 0.93827208943  # GeV
    for stage, kinetic in zip(out["proton"], (0.16, 2, 26, 450, 6800)):
        gamma = 1 + kinetic / rest
        assert stage["beta"] == pytest.approx(math.sqrt(1 - gamma ** -2), rel=1e-6), stage["id"]


def test_each_chord_is_the_sourced_baseline(out: dict) -> None:
    radius = _record("models", "ride-facts")["facts"]["earth_radius"]["value"]
    seen = {row["arg"]: row for row in out["beams"]}
    checked = 0
    for path in sorted((DATA / "beamlines").glob("*.json")):
        record = json.loads(path.read_text(encoding="utf-8"))
        for index, baseline in enumerate(record.get("baselines") or []):
            arg = path.stem + (f"~{index}" if index else "")
            row = seen[arg]
            chord = baseline["distance"]["value"]
            assert baseline["distance"]["unit"] == "km"
            assert row["chord"] == pytest.approx(chord, rel=1e-9), arg
            deepest = radius - math.sqrt(radius ** 2 - (chord / 2) ** 2)
            assert row["sagitta"] == pytest.approx(deepest, rel=1e-6), arg
            assert row["depths"] == pytest.approx([
                0, radius - math.hypot(radius * math.cos(math.asin(chord / 2 / radius)), chord / 4),
                deepest, 0], rel=1e-6, abs=1e-6), arg
            assert row["dip"] == pytest.approx(math.degrees(math.asin(chord / (2 * radius))), rel=1e-6), arg
            assert row["seconds"] == pytest.approx(chord / C_KM_S, rel=1e-9), arg
            checked += 1
    assert checked == len(seen) >= 7
    assert seen["numi~1"]["sagitta"] == pytest.approx(12.9, abs=0.05)   # NOvA
    assert seen["lbnf"]["sagitta"] == pytest.approx(32.5, abs=0.05)     # DUNE


def test_a_beam_that_has_not_run_says_so_above_the_picture_and_speaks_of_the_future() -> None:
    if NODE is None:
        pytest.skip("Node is not installed")
    script = (f"const M = await import({json.dumps((JS / 'views' / 'ride-model.js').as_uri())});\n"
              "console.log(JSON.stringify([\n"
              "  M.notYet({ unbuilt: true, farEndOnly: false, phrase: 'under construction', farName: 'SURF' }),\n"
              "  M.notYet({ unbuilt: true, farEndOnly: true, phrase: 'under construction', farName: 'Hyper-K' }),\n"
              "  M.notYet({ unbuilt: false, farEndOnly: false, phrase: 'running', farName: 'NOvA' })]));\n")
    run = subprocess.run([NODE, "--input-type=module", "-e", script],
                         capture_output=True, text=True, check=True, timeout=60)
    planned, far, running = json.loads(run.stdout)
    assert planned["subtitle"] == " (not running yet: the beam is under construction)"
    assert planned["target"].startswith("Protons will hit a target.")
    assert far["subtitle"] == " (Hyper-K is under construction)"
    assert far["target"] == running["target"] and running["target"].startswith("Protons hit a target.")
    assert running["subtitle"] == ""
    view = (JS / "views" / "ride.js").read_text(encoding="utf-8")
    assert "${coming.subtitle}" in view and "text: coming.target," in view


def test_the_nova_beam_power_is_the_one_designed_for_nova() -> None:
    # The first stop of both NuMI rides prints this display with no note beside it.
    power = _record("beamlines", "numi")["specs"]["beam_power"]
    assert (power["value"], power["unit"]) == (700, "kW")
    assert power["display"] == "700 kW (NOvA design; originally 400 kW)"
    assert "700 kW" in power["quote"]


def test_the_numbers_the_ride_computes_with_are_sourced() -> None:
    facts = _record("models", "ride-facts")["facts"]
    assert set(facts) == {"earth_radius", "continental_crust", "proton_rest_energy"}
    for name, quantity in facts.items():
        assert quantity["quote"] and quantity["locator"], name
        source = _record("sources", quantity["sources"][0].split(":")[1])
        assert quantity["quote"] in source["excerpt"], name
        assert str(quantity["value"]).split(".")[0] in quantity["quote"].replace(" ", ""), name


def test_the_pages_and_the_list_row_exist(built: dict) -> None:
    pages = built["pages.json"]["pages"]
    for path in ("view/ride/lhc", "view/ride/numi", "view/ride/lbnf", "view/ride/j-parc-neutrino"):
        assert pages[path][0].startswith("Ride the beam"), path
    # The waypoint-like file of numbers is not offered as a detector model.
    assert "ride-facts" not in built["models/index.json"]["models"]
    rows = (JS / "views" / "activity-rows.js").read_text(encoding="utf-8")
    assert len(re.findall(r"^\s*\{ slug: ", rows, re.M)) >= 1
    assert re.search(r"\{ slug: 'ride', title: 'Ride the beam', lead: '[^']+', href: '/atlas/view/ride/lhc' \},", rows)


def test_the_server_opens_a_later_row_of_a_beam(tmp_path: Path, built: dict) -> None:
    from hepgraph.atlas.pages import PageIndex

    path = tmp_path / "pages.json"
    path.write_text(json.dumps(built["pages.json"]), encoding="utf-8")
    index = PageIndex(path)
    assert index.find("view/ride/numi~1", {}).status == 200
    assert index.find("view/ride/nothing", {}).status == 404


def test_the_ride_is_fetched_only_when_opened() -> None:
    registry = (JS / "views" / "registry.js").read_text(encoding="utf-8")
    assert "import('./ride.js')" in registry
    assert not re.search(r"^import .*ride", registry, re.M)
    ride = (JS / "views" / "ride.js").read_text(encoding="utf-8")
    assert "vendor/three" not in ride and "await import('./ride-3d.js')" in ride
