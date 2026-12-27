"""The shaft ride (models.md 4.2, BUILD_PLAN correction 4): its sourced points, its arithmetic
and its words, run under Node on atlas.json as built from data/atlas. The page itself is
tests/browser_atlas_shaft.cjs.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from atlas_records import whole_atlas

from hepgraph.atlas import models, pages
from hepgraph.atlas.load import load_atlas

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
VIEWS = ROOT / "static" / "atlas" / "js" / "views"
NODE = shutil.which("node")

NODE_SCRIPT = r"""
import fs from 'node:fs';
const dir = process.argv[1];
const { atlas, bundle } = JSON.parse(fs.readFileSync(0, 'utf8'));
const m = await import(`${dir}/shaft-model.js`);
const waypoints = m.waypointPoints(bundle);
const sites = m.rideSites(atlas);
const out = {
  waypoints: waypoints.map((p) => ({ label: p.label, mwe: p.mwe, flux: p.flux })),
  picker: m.pickerSites(sites, m.DEFAULT_SITE).map((s) => s.name),
  sites: {},
};
for (const site of sites) {
  const points = m.ridePoints(waypoints, site);
  const at = points.map((p) => ({ ...m.fluxAt(points, p.mwe), want: p.flux }));
  const between = points.slice(1).map((p, i) => {
    const mwe = (points[i].mwe + p.mwe) / 2;
    const got = m.fluxAt(points, mwe);
    return { flux: got.flux, mean: Math.sqrt(points[i].flux * p.flux), point: got.point, words: m.statusText(got.point, site) };
  });
  out.sites[site.slug] = {
    name: site.name, depthMwe: site.depthMwe, depthM: site.depthM, flux: site.flux,
    labels: points.map((p) => p.label),
    at: at.map((a) => ({ flux: a.flux, want: a.want, atPoint: !!a.point, words: m.statusText(a.point, site) })),
    between,
    rates: Array.from({ length: 201 }, (_, i) => m.handRate(m.fluxAt(points, (site.depthMwe * i) / 200).flux).value),
    bottom: m.rateSentence(site.flux),
    notes: m.siteNotes(site), access: m.accessText(site),
    cage: [m.cageMetres(site, 0), m.cageMetres(site, site.depthMwe / 2), m.cageMetres(site, site.depthMwe)],
    snapped: points.map((p) => m.sliderDepth(m.sliderIndex(p.mwe, site.depthMwe), points, site.depthMwe)),
  };
}
// a laboratory shallower than the deeper waypoint drops it
const shallow = m.ridePoints(waypoints, { slug: 'x', name: 'X', depthMwe: 500, flux: 2e-5 });
out.shallow = shallow.map((p) => p.mwe);
out.surface = m.rateSentence(waypoints[0].flux);
out.clamp = [-5, 1e9, NaN, 860.4].map((v) => m.clampDepth(v, { depthMwe: 6000 }));
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def atlas() -> dict:
    from hepgraph.atlas.build import build

    built = build(DATA, ROOT / "static" / "atlas" / "generated", check=True)
    return whole_atlas(built.files)


@pytest.fixture(scope="module")
def record() -> dict:
    return load_atlas(DATA).models["shaft-ride"]


@pytest.fixture(scope="module")
def result(atlas, record) -> dict:
    if NODE is None:
        pytest.skip("node is not installed")
    run = subprocess.run([NODE, "--input-type=module", "-e", NODE_SCRIPT, str(VIEWS)],
                         input=json.dumps({"atlas": atlas, "bundle": record}),
                         capture_output=True, text=True, check=True, timeout=60)
    return json.loads(run.stdout)


def test_the_waypoints_resolve_fall_with_depth_and_keep_the_printed_numbers(record):
    assert models._waypoints(record).problems == []
    printed = [(p["depth_mwe"]["value"], p["flux"]["value"], p["flux"]["unit"]) for p in record["points"]]
    assert printed == [(0, 1, "cm^-2 min^-1"), (250, 1.16, "m^-2 s^-1"), (860, 0.054, "m^-2 s^-1")]
    for point in record["points"]:
        assert str(point["flux"]["value"]) in point["flux"]["quote"]
    assert record["points"][0]["flux"]["sources"] == ["src:shaft-ride-pdg-2022-cosmic-rays"]
    pdg = json.loads((DATA / "sources" / "shaft-ride-pdg-2022-cosmic-rays.json").read_text())
    assert "/2022/" in pdg["url"], "the later editions do not print the sentence"


def test_the_points_are_converted_to_one_unit(result):
    got = [(p["label"], p["mwe"], p["flux"]) for p in result["waypoints"]]
    assert [g[:2] for g in got] == [("Surface", 0), ("Daya Bay hall 1", 250), ("Daya Bay hall 3", 860)]
    assert [g[2] for g in got] == pytest.approx([1 / 60, 1.16e-4, 5.4e-6])


def test_every_laboratory_with_a_flux_and_both_depths_is_offered(result, atlas):
    want = {i.split(":")[1] for i, s in atlas["sites"].items()
            if s.get("muon_flux") and s.get("depth_mwe") and (s.get("depth") or s.get("depth_rock"))}
    assert set(result["sites"]) == want and len(want) == 19
    for slug in ("kamioka-mozumi-mine-super-kamiokande", "surf-davis-campus-lz", "y2l-yangyang",
                 "yemilab-handuk", "stawell-underground-physics-laboratory"):
        assert slug in want, slug
    # Sanford's metres are its depth of rock; its record has no `depth`
    assert result["sites"]["surf-davis-campus-lz"]["depthM"] == atlas["sites"]["site:surf-davis-campus-lz"]["depth_rock"]["value"]
    assert "Super-Kamiokande" in result["picker"] and "Sanford Lab" in result["picker"]
    # Yangyang's flux and depth are both the COSINE-100 room's (A5), not the A6 tunnel's 2000 m
    assert result["sites"]["y2l-yangyang"]["depthMwe"] == 1800
    assert not any(s.startswith("double-chooz") for s in want), "no metres of rock are recorded"
    assert result["picker"].count("Gran Sasso") == 1 and not any("Hall" in n for n in result["picker"])
    assert all(site["depthMwe"] > 860 for site in result["sites"].values())
    assert result["shallow"] == [0, 250, 500]


def test_a_sourced_point_is_exact_and_between_points_is_an_illustration(result):
    for slug, site in result["sites"].items():
        for at in site["at"]:
            assert at["flux"] == at["want"] and at["atPoint"] and "illustration" not in at["words"], slug
        for mid in site["between"]:
            assert mid["point"] is None and mid["flux"] == pytest.approx(mid["mean"]), slug
            assert mid["words"].endswith("an illustration."), slug
        assert site["snapped"] == [0, 250, 860, site["depthMwe"]], "the slider can stop on every point"
    assert result["sites"]["cjpl-ii"]["at"][1]["words"] == "Measured at Daya Bay hall 1, another laboratory this deep"
    assert result["sites"]["cjpl-ii"]["between"][0]["words"] == "Between measured points: an illustration."
    juno = result["sites"]["juno-jiangmen-underground-lab"]
    assert juno["between"][0]["words"] == "Between sourced points: an illustration."
    assert juno["at"][-1]["words"] == "Simulated for JUNO, not measured"


def test_the_bottom_is_the_record(result, atlas):
    snolab = atlas["sites"]["site:snolab-underground-lab"]
    got = result["sites"]["snolab-underground-lab"]
    assert (got["flux"], got["depthMwe"], got["depthM"]) == (
        snolab["muon_flux"]["value"], snolab["depth_mwe"]["value"], snolab["depth"]["value"])
    assert got["cage"] == [0, pytest.approx(1019.5), 2039]


def test_the_number_is_one_a_person_can_picture(result):
    assert result["surface"] == "about 100 muons a minute through your hand"
    assert result["sites"]["snolab-underground-lab"]["bottom"] == "about 1 muon a year through your hand"
    # 3.03e-10 x 100 cm2 is 0.96 a year: less than one, so ten years
    assert result["sites"]["cjpl-ii"]["bottom"] == "about 9.6 muons in ten years through your hand"
    for slug, site in result["sites"].items():
        assert all(1 <= value < 1000 for value in site["rates"]), slug


def test_the_notes_appear_where_they_apply(result):
    notes = {slug: " ".join(site["notes"]) for slug, site in result["sites"].items()}
    assert sorted(s for s, n in notes.items() if "simulated" in n) == [
        "juno-jiangmen-underground-lab", "kamioka-mozumi-mine-super-kamiokande"]
    assert [s for s, n in notes.items() if "preliminary" in n] == ["yemilab-handuk"]
    assert [s for s, n in notes.items() if "above 1 GeV" in n] == ["soudan-minos-far-detector"]
    assert all("rarely flat" in n for n in notes.values())


def test_a_lift_is_claimed_only_for_a_mine_with_a_shaft(result):
    lifts = sorted(s for s, site in result["sites"].items() if "go down by a mine lift" in site["access"])
    assert lifts == ["boulby-mine", "snolab-underground-lab", "soudan-minos-far-detector", "surf-davis-campus-lz",
                     "wipp-surface-campus"]
    assert all("not a real lift" in site["access"] for s, site in result["sites"].items() if s not in lifts)
    access = {s: site["access"] for s, site in result["sites"].items()}
    assert access["snolab-underground-lab"].endswith("2039 m (detector vessel centre)."), "the detector's depth, not the lift's"
    assert access["surf-davis-campus-lz"].endswith("The depth on record: ~1480 m.")
    assert "tunnel" not in access["juno-jiangmen-underground-lab"], "its records describe shafts"
    assert "part of the way" in access["yemilab-handuk"], "its shaft is 627 m deep; a tunnel leads on"
    assert result["clamp"] == [0, 6000, 0, 860]


def test_the_server_lists_the_same_laboratories_and_no_other(result, atlas):
    listed = pages.shaft_pages(atlas["sites"])
    assert set(listed) == {f"view/shaft/{slug}" for slug in result["sites"]} | {"view/shaft"}
    assert listed["view/shaft/wipp-surface-campus"][0] == "Shaft ride: WIPP underground, Carlsbad, New Mexico"
    assert listed["view/shaft"] == listed["view/shaft/snolab-underground-lab"]
