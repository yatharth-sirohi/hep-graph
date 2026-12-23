"""The sourced layer format (ontology amendment A32): hepgraph/atlas/models.py.

The shipped model files must validate.  The rules and the resolver are tried on a made-up
model of a real detector record (CMS, for its specs) with a real source record; its sizes
and quotes are invented and never leave the test.  The last tests run Node on
static/atlas/js/model3d/shapes.js: what Python resolves is what the browser draws.
"""
from __future__ import annotations

import copy
import datetime as dt
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import build, load, models, schema, validate

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
MODEL3D = ROOT / "static" / "atlas" / "js" / "model3d"
DAY = "2026-12-22"
NODE = shutil.which("node")
SOURCE = "src:cms-jinst-2008-detector-paper"


@pytest.fixture(scope="module")
def atlas():
    return load.load_atlas(DATA)


@pytest.fixture(scope="module")
def context(atlas):
    day = dt.date.fromisoformat(DAY)
    return validate._Context(atlas=atlas, build_date=day, raw=validate._read_raw(Path(atlas.root)),
                             selection=DAY[:7])


def q(value, unit="m", dimension="length", **extra):
    return {"value": value, "unit": unit, "dimension": dimension, "display": f"{value} {unit}".strip(),
            "approx": False, "confidence": "verified", "note": "", "verified_at": DAY, "sources": [SOURCE],
            "quote": f"a made-up {value} {unit}", "locator": "test", **extra}


def count(value):
    return q(value, "", "count")


def layer(ident, shape, dims, role="tracker", **extra):
    out = {"id": ident, "name": ident.capitalize(), "role": role, "what": "A part of a test.",
           "shape": shape, "dims": dims}
    if shape in ("tube", "disk", "cone") or extra.get("form") == "cylinder":
        out["axis"] = "z"
    return {**out, **extra}


def record():
    """A layered barrel that passes every rule without a warning."""
    return {
        "schema": "hep-atlas/0.2", "type": "detector_model", "slug": "cms", "detector_id": "detector:cms",
        "template": "collider-barrel", "level": "layered",
        "configuration": {"text": "A made-up detector for a test.", "sources": [SOURCE]},
        "frame": {"origin": "The middle"},
        "envelope": {"shape": "tube", "axis": "z",
                     "dims": {"d_out": {"from_spec": "diameter"}, "length": {"from_spec": "length"}}},
        "layers": [
            layer("tracker", "tube", {"r_in": q(20, "cm"), "r_out": q(1100, "mm"), "length": q(5.8)}),
            layer("ecal", "tube", {"r_in": q(1.29), "r_out": q(1.77), "half_length": q(3)}, "em_calorimeter"),
            layer("hcal", "tube", {"r_in": q(1.77), "thickness": q(118, "cm"), "z_from": q(0),
                                   "z_to": q(4.3)}, "hadron_calorimeter", repeat={"mirror": True}),
            layer("solenoid", "tube", {"d_in": q(6.3), "thickness": q(312, "mm"), "length": q(12.5)}, "magnet"),
            layer("yoke", "tube", {"r_in": q(4), "r_out": q(7), "length": q(13)}, "muon_system"),
            layer("endcaps", "disk", {"r_in": {"bound": "tracker.r1"}, "r_out": {"bound": "yoke.r1"},
                                      "z_from": {"bound": "yoke.z1"}, "z_to": {"bound": "envelope.z1"}},
                  "muon_system", repeat={"mirror": True}, ghost_reason="No size is printed."),
        ],
        "field": [{"id": "central", "region": "solenoid", "kind": "solenoid", "peak": False,
                   "value": q(3.8, "T", "magnetic_field")}],
        "muon_loss": q(3, "GeV", "energy"),
        "not_drawn": [{"name": "Beam pipe", "reason": "No size in this test."}],
    }


def findings(atlas, context, rec, slug="cms"):
    """(rule, pointer, level) of every finding about `rec`, through validate's own context."""
    saved = atlas.models
    atlas.models = {slug: rec}
    try:
        return [(f.rule, f.pointer, f.level) for f in models.check(context)]
    finally:
        atlas.models = saved


def built(atlas, rec):
    return models.resolve(rec, atlas.get(f"detector:{rec['slug']}"))


def geoms(atlas, rec):
    return {row["id"]: row["geom"] for row in built(atlas, rec)["layers"]}


def test_shipped_models_load_and_validate(atlas, context):
    assert not [p for p in atlas.problems if p.path.startswith("models/")]
    assert "hyper-kamiokande" in atlas.models
    assert [f for f in models.check(context) if f.level == "error"] == []


def test_the_made_up_record_is_clean(atlas, context):
    assert findings(atlas, context, record()) == []


# ------------------------------------------------------------------ one case per rule


def at(rec, path):
    node = rec
    for step in path[:-1]:
        node = node[step]
    return node, path[-1]


def put(*path_and_value):
    *path, value = path_and_value

    def mutate(rec):
        node, key = at(rec, path)
        node[key] = value
    return mutate


def drop(*path):
    def mutate(rec):
        node, key = at(rec, path)
        del node[key]
    return mutate


def add(extra):
    def mutate(rec):
        rec["layers"].append(extra)
    return mutate


def shell_of_ghosts(rec):
    rec["level"] = "shell"
    rec["layers"] = [rec["layers"][5]]
    del rec["layers"][0]["repeat"]
    rec["layers"][0]["dims"] = {key: {"bound": f"envelope.{face}"} for key, face in
                                (("r_out", "r1"), ("z_from", "z0"), ("z_to", "z1"))}
    rec["field"] = []


def only_one_solid(rec):
    rec["layers"] = rec["layers"][:1]
    rec["field"] = []


RULES = {
    "model-type": [put("level", "full"), drop("not_drawn"), put("extra", 1), put("template", "barrel")],
    "model-detector": [put("detector_id", "detector:atlas"), put("slug", "atlas")],
    "model-layer-id": [put("layers", 1, "id", "tracker"), put("layers", 1, "id", "envelope")],
    "model-role": [put("layers", 0, "role", "counter")],
    "model-shape": [
        put("layers", 0, "shape", "torus"), put("layers", 0, "dims", "gap", q(1)), drop("layers", 0, "axis"),
        put("layers", 0, "dims", "d_in", q(1)), drop("layers", 0, "dims", "length"),
        put("layers", 1, "dims", "z_from", q(1)), put("layers", 0, "faces", 1), put("layers", 0, "on", "ecal"),
        add(layer("v", "vessel", {"d_in": q(1), "length": q(1)})),
    ],
    "model-dimension": [
        put("layers", 0, "dims", "r_in", "value", -1), put("layers", 0, "dims", "r_in", "value", 0),
        put("layers", 0, "dims", "r_in", "unit", "ft"), put("layers", 0, "dims", "r_in", "dimension", "area"),
        put("layers", 0, "dims", "r_in", {"min": 1, "max": 2, "unit": "m", "dimension": "length"}),
        put("layers", 0, "dims", "r_in", "from_spec", "diameter"),
    ],
    "model-quote": [drop("layers", 0, "dims", "r_in", "quote"), drop("layers", 0, "dims", "r_in", "locator")],
    "model-from-spec": [put("layers", 0, "dims", "length", {"from_spec": "tank_height"}),
                        put("layers", 0, "dims", "length", {"from_spec": "solenoid_field"}),
                        put("layers", 0, "dims", "r_out", {"from_spec": "diameter"})],
    "model-bound": [put("layers", 5, "dims", "r_in", {"bound": "nothing.r1"}),
                    put("layers", 5, "dims", "r_in", {"bound": "tracker.z1"}),
                    put("layers", 5, "dims", "z_from", {"bound": "yoke.r1"})],
    "model-order": [put("layers", 0, "dims", "r_in", "value", 200),
                    put("layers", 2, "dims", "z_from", "value", -1)],
    "model-envelope": [put("layers", 4, "dims", "r_out", "value", 8)],
    "model-ghost-reason": [drop("layers", 5, "ghost_reason"), put("layers", 0, "ghost_reason", "Why.")],
    "model-level": [shell_of_ghosts, only_one_solid],
    "model-words": [put("layers", 0, "what", "word " * 36), put("layers", 0, "name", "x" * 41),
                    put("configuration", "text", "word " * 41), put("layers", 5, "ghost_reason", "word " * 26)],
    "model-field": [put("field", 0, "region", "nowhere"), put("field", 0, "value", "unit", "GeV"),
                    drop("field", 0, "peak"), put("field", 0, "integral", q(4, "T m", "field_integral")),
                    drop("field", 0, "value")],
    "model-example": [put("layers", 0, "dims", "r_in", "note", "EXAMPLE: find it")],
    "sourced-value-without-sources": [put("layers", 0, "dims", "r_in", "sources", [])],
    "dangling-reference": [put("configuration", "sources", ["src:nowhere"]),
                           put("muon_loss", "sources", ["src:nowhere"])],
    "quote-too-long": [put("layers", 0, "dims", "r_in", "quote", "x" * 301)],
}


@pytest.mark.parametrize("rule, mutate", [
    pytest.param(rule, mutate, id=f"{rule}-{i}") for rule, list_ in RULES.items() for i, mutate in enumerate(list_)])
def test_rule(atlas, context, rule, mutate):
    rec = record()
    mutate(rec)
    errors = {found for found, _, level in findings(atlas, context, rec) if level == "error"}
    assert errors == {rule}


def test_level_and_overlap_warnings(atlas, context):
    rec = record()
    rec["layers"] = rec["layers"][:3]
    rec["field"] = []
    assert findings(atlas, context, rec) == [("model-layered-thin", "/level", "warning")]  # three layers
    rec["layers"] = rec["layers"][:2]
    assert findings(atlas, context, rec) == [("model-layered-thin", "/level", "warning")]
    rec = record()
    for row in rec["layers"][:4]:
        row["role"] = "tracker"
    rec["layers"][4]["role"] = "magnet"
    del rec["layers"][5]
    assert findings(atlas, context, rec) == [("model-layered-thin", "/level", "warning")]  # two roles
    rec = record()
    rec["layers"][1]["dims"]["r_in"] = q(1.0)  # 10 cm into the tracker
    assert findings(atlas, context, rec) == [("model-overlap", "/layers/1", "warning")]


def test_a_waypoint_file_is_told_apart_by_its_type(atlas, context):
    point = lambda ident, depth, flux: {"id": ident, "label": ident,  # noqa: E731
                                        "depth_mwe": q(depth, "m.w.e.", "depth_mwe"),
                                        "flux": q(flux, "m^-2 s^-1", "muon_flux")}
    rows = [point("surface", 0, 170), point("hall", 250, 1.16)]
    waypoints = {"schema": "hep-atlas/0.2", "type": "flux_waypoints", "slug": "shaft-ride", "points": rows}
    assert findings(atlas, context, waypoints, "shaft-ride") == []
    for index, key, value in ((1, "depth_mwe", 0), (1, "flux", 200), (1, "flux", -1)):
        broken = copy.deepcopy(waypoints)
        broken["points"][index][key]["value"] = value
        rules = {rule for rule, _, _ in findings(atlas, context, broken, "shaft-ride")}
        assert rules == {"model-waypoints"}, (key, value)


def test_one_fault_is_reported_once(atlas, context):
    rec = record()
    rec["layers"][0]["dims"]["r_in"]["unit"] = "ft"  # the ghost leans on this layer
    assert [rule for rule, _, _ in findings(atlas, context, rec)] == ["model-dimension"]


# ------------------------------------------------------------------ the resolver


def test_resolver_units_and_faces(atlas):
    got = geoms(atlas, record())
    assert (got["tracker"]["r0"], got["tracker"]["r1"]) == (0.2, 1.1)  # cm and mm to metres
    assert (got["ecal"]["z0"], got["ecal"]["z1"]) == (-3, 3)  # a half-length is doubled
    assert got["hcal"]["r1"] == pytest.approx(2.95) and got["hcal"]["mirror"] is True  # thickness adds
    assert (got["solenoid"]["r0"], got["solenoid"]["r1"]) == (3.15, 3.462)
    bounds = built(atlas, record())["bounds"]
    assert bounds["min"][2] == -bounds["max"][2] == pytest.approx(-10.8)  # the pair at both ends
    rec = record()
    rec["layers"][0]["dims"]["r_in"] = q(8, "inch")
    rec["layers"][0]["dims"]["length"] = q(0.0058, "km")
    got = geoms(atlas, rec)["tracker"]
    assert got["r0"] == pytest.approx(0.2032) and got["z1"] == pytest.approx(2.9)


def test_bounds_fill_from_neighbours(atlas):
    got = geoms(atlas, record())
    ghost = got["endcaps"]
    assert (ghost["r0"], ghost["r1"]) == (got["tracker"]["r1"], got["yoke"]["r1"])
    assert (ghost["z0"], ghost["z1"]) == (got["yoke"]["z1"], 10.8)  # the envelope: CMS is 21.6 m long
    rec = record()
    rec["layers"].append(layer("outer", "disk", {"r_out": {"bound": "endcaps.r1"}, "z_from": q(11),
                                                 "z_to": q(12)}, ghost_reason="Test."))
    with pytest.raises(models.ModelError) as refused:  # a ghost is never a neighbour
        built(atlas, rec)
    assert refused.value.rule == "model-bound"


def test_positions_half_sizes_and_standing_on_the_floor(atlas):
    rec = record()
    rec["layers"] = [
        layer("source", "tube", {"d_out": q(90, "mm"), "length": q(10)}, at={"z": q(-38.87)}),
        layer("plate", "box", {"half_width": q(384, "cm"), "half_height": q(320, "cm"), "length": q(5, "mm")},
              "muon_system", at={"z": q(1210, "cm")}),
        layer("front", "disk", {"r_out": q(1), "z_from": q(-4000, "mm"), "z_to": q(0)}, "veto"),
        layer("tank", "vessel", {"d_in": q(3.6), "length": q(1.2)}, "target_volume", form="cylinder",
              axis="y", rests_on="floor"),
        layer("sensors", "surface_units", {"on": "tank", "count": count(3), "unit_d": q(9, "inch")},
              "photodetectors"),
    ]
    del rec["envelope"]
    rec["field"] = []
    got = geoms(atlas, rec)
    assert got["source"]["at"] == [0, 0, -38.87] and got["source"]["r1"] == 0.045
    plate = got["plate"]
    assert (plate["x0"], plate["x1"], plate["y0"], plate["y1"], plate["at"][2]) == (-3.84, 3.84, -3.2, 3.2, 12.1)
    assert (got["front"]["z0"], got["front"]["z1"]) == (-4, 0)
    tank = got["tank"]
    wall = tank["r1"] - tank["r0"]
    assert wall > 0 and tank["at"][1] == pytest.approx(-tank["z0"])  # its lowest point is on y = 0
    assert got["sensors"]["face"] == "inner" and got["sensors"]["unit_d"] == pytest.approx(0.2286)


def test_a_vessel_is_its_inside_and_the_wall_goes_outward(atlas):
    rec = record()
    rec["layers"] = [
        layer("thick", "vessel", {"d_in": q(10), "length": q(20), "wall": q(50, "cm")}, "cryostat",
              form="cylinder", axis="y"),
        layer("thin", "vessel", {"d_in": q(30), "length": q(40)}, "veto", form="cylinder", axis="y"),
        layer("ball", "vessel", {"r_in": q(2), "wall": q(120, "mm")}, "support", form="sphere"),
        layer("skin", "vessel", {"d_out": q(8), "length": q(1), "wall": q(10, "mm")}, "shielding",
              form="cylinder", axis="y"),
    ]
    del rec["envelope"]
    rec["field"] = []
    out = built(atlas, rec)
    got = {row["id"]: row for row in out["layers"]}
    thick = got["thick"]["geom"]
    assert (thick["r0"], thick["r1"], thick["z0"], thick["z1"]) == (5, 5.5, -10.5, 10.5)
    assert got["thick"]["drawn_note"] is None
    assert got["thin"]["drawn_note"] == models.NOTE_WALL
    assert got["thin"]["geom"]["r0"] == 15 and got["thin"]["geom"]["r1"] == pytest.approx(15.06)
    assert got["ball"]["geom"]["r1"] == pytest.approx(2.12) and "axis" not in got["ball"]["geom"]
    assert got["skin"]["geom"]["r1"] == 4 and got["skin"]["geom"]["r0"] == pytest.approx(3.99)
    # No wall, sourced or drawn, is ever said as part of a size.
    assert "Thick (cryostat or vessel): 10 m across and 20 m tall inside." in out["text"]
    assert "Thin (veto): 30 m across and 40 m tall inside." in out["text"]


def every_new_form():
    """One layer for each form the papers forced (decision 14)."""
    rec = record()
    rec["template"] = "forward-spectrometer"
    rec["layers"] = [
        layer("sector", "tube", {"r_in": q(4), "r_out": q(5), "length": q(6), "phi_from": q(80, "deg", "angle"),
                                 "phi_to": q(187, "deg", "angle")}, "em_calorimeter"),
        layer("wall", "box", {"width": q(8), "height": q(6), "z_from": q(12), "depth": q(1)},
              "em_calorimeter", hole={"width": q(65, "cm"), "height": q(65, "cm")}),
        layer("solid", "box", {"width": q(9), "height": q(7), "z_from": q(14), "z_to": q(15)},
              "hadron_calorimeter"),
        layer("bend", "dipole", {"width": q(6.7), "height": q(9), "length": q(5), "gap": q(3.5)}, "magnet",
              gap_axis="x", at={"z": q(9.87)}),
        layer("slices", "plane_stack", {"width": q(4), "height": q(3), "count": count(896), "length": q(60)},
              "target_volume"),
        layer("sideways", "plane_stack", {"width": q(4), "height": q(3), "length": q(5), "count": count(3)},
              "tracker", axis="x"),
        layer("floors", "plane_stack", {"width": q(4), "pitch": q(2), "length": q(5), "count": count(4)},
              "tracker", axis="y"),
        layer("pid", "cone", {"r_from": q(1), "r_to": q(2), "z_from": q(1), "z_to": q(3)}, "particle_id"),
        layer("coils", "toroid", {"count": count(8), "d_in": q(9.4), "d_out": q(20.1), "half_length": q(12.65)},
              "magnet"),
        layer("tank", "vessel", {"r_out": q(3), "length": q(4)}, "veto", form="cylinder", axis="y"),
        layer("outer-pmts", "surface_units", {"on": "tank", "count": count(1885)}, "photodetectors",
              face="outer"),
        layer("end-pmts", "surface_units", {"on": "tank", "count": count(494), "unit_d": q(3, "inch")},
              "photodetectors", face="ends"),
        layer("globe", "sphere", {"d_out": q(4), "thickness": q(10, "cm")}, "support"),
        layer("lines", "string_array", {"strings": count(8), "depth_top": q(2100), "depth_bottom": q(2450),
                                        "spacing": q(72), "units_per_string": count(50)}, "photodetectors"),
        layer("field-array", "surface_array", {"units": count(61), "spacing": q(750)}, "veto"),
    ]
    del rec["envelope"]
    rec["field"] = [{"id": "bending", "region": "bend", "kind": "dipole",
                     "integral": q(4, "T m", "field_integral")},
                    {"id": "weak", "region": "tank", "kind": "other", "peak": True,
                     "value": q(0.5, "mT", "magnetic_field")}]
    label = rec["layers"][0]["dims"]["r_in"]
    del label["quote"]
    label["note"] = "Label on the drawing."
    rec["layers"][0]["dims"]["length"].update(value=6, display="5.8 to 6 m", note="A range: 5.8 to 6 m.")
    return rec


def test_every_new_form_resolves(atlas, context):
    assert [f for f in findings(atlas, context, every_new_form()) if f[2] == "error"] == []
    out = built(atlas, every_new_form())
    got = {row["id"]: row for row in out["layers"]}
    geom = {key: row["geom"] for key, row in got.items()}
    assert (geom["sector"]["phi_from"], geom["sector"]["phi_to"]) == (80, 187)
    assert geom["wall"]["hole"] == [0.65, 0.65] and (geom["wall"]["z0"], geom["wall"]["z1"]) == (12, 13)
    assert got["wall"]["drawn_note"] is None
    assert got["solid"]["drawn_note"] == "The beam hole is not drawn."
    assert geom["bend"]["gap_axis"] == "x" and geom["bend"]["gap"] == 3.5
    assert geom["slices"]["count"] == 400 and geom["slices"]["axis"] == "z"
    assert got["slices"]["drawn_note"] == "Drawn as 400 evenly spaced planes; the detector has 896."
    assert "896 planes" in out["text"]
    assert (geom["sideways"]["x0"], geom["sideways"]["x1"], geom["sideways"]["z0"]) == (-2, 2, -2.5)
    assert (geom["floors"]["y0"], geom["floors"]["y1"]) == (-4, 4)  # four planes, 2 m apart
    assert (geom["coils"]["z0"], geom["coils"]["z1"], geom["coils"]["r1"]) == (-12.65, 12.65, 10.05)
    assert geom["outer-pmts"]["face"] == "outer" and geom["end-pmts"]["face"] == "ends"
    assert (geom["lines"]["y0"], geom["lines"]["y1"]) == (-2450, -2100)
    assert geom["field-array"]["unit_d"] == 1 and got["field-array"]["drawn_note"].startswith(models.NOTE_ARRAY)
    bending, weak = out["field"]
    assert bending["integral"] == 4 and "value" not in bending and bending["peak"] is None
    assert weak["value"] == 0.0005
    assert got["sector"]["facts"][0]["quantity"].get("quote") is None
    assert "(particle identification)" in out["text"]


def test_facts_text_and_fire(atlas):
    out = built(atlas, record())
    facts = {row["id"]: row["facts"] for row in out["layers"]}
    assert [f["label"] for f in facts["solenoid"]] == ["Inner diameter", "Thickness", "Length"]
    assert facts["solenoid"][0]["quantity"]["display"] == "6.3 m" and facts["endcaps"] == []
    spec = atlas.get("detector:cms")["specs"]["diameter"]
    assert out["envelope"]["facts"][0]["quantity"]["from_spec"] == "diameter"
    assert out["envelope"]["facts"][0]["quantity"]["quote"] == spec["quote"]
    assert out["size_text"] == "21.6 m long, 14.6 m across"
    assert out["text"].startswith("CMS")
    assert "Tracker (tracker): 20 cm to 1.1 m from the beam line." in out["text"]
    assert "Endcaps (muon system) is drawn faintly because its size is not sourced." in out["text"]
    assert "A 1.8 m person would reach about one eighth of the way up." in out["text"]
    assert out["fire"] == {"ok": True, "reason": None} and out["muon_loss"]["gev"] == 3
    rec = record()
    del rec["muon_loss"]
    assert built(atlas, rec)["fire"]["ok"] is False
    rec = record()  # muon chambers of no sourced length, between sourced radii, still count
    rec["layers"][4]["dims"] = {"r_in": q(4), "r_out": q(7), "z_from": {"bound": "solenoid.z0"},
                                "z_to": {"bound": "solenoid.z1"}}
    rec["layers"][4]["ghost_reason"] = "No length is printed."
    rec["layers"][5]["dims"] = {"r_out": {"bound": "envelope.r1"}, "z_from": q(7), "z_to": q(10.8)}
    assert built(atlas, rec)["fire"]["ok"] is True


def test_a_spec_change_changes_the_model(atlas):
    detector = copy.deepcopy(atlas.get("detector:cms"))
    first = models.resolve(record(), detector)["envelope"]["geom"]["r1"]
    detector["specs"]["diameter"]["value"] += 2
    assert models.resolve(record(), detector)["envelope"]["geom"]["r1"] == first + 1


def test_the_outer_size_note_is_shown_with_the_model(atlas):
    rec = record()
    rec["envelope"]["dims"]["length"] = q(21.5, note="The record says 21.6 m.")
    assert built(atlas, rec)["size_note"] == "The record says 21.6 m."
    assert built(atlas, record())["size_note"] is None


# ------------------------------------------------------------------ bundles and pages


def test_bundle_and_index(tmp_path):
    first = build.build(DATA, tmp_path / "out", build_date=DAY)
    assert not first.errors
    paths = {"models/index.json", "models/hyper-kamiokande.json"}
    assert paths <= set(first.manifest["bundles"])
    for path in paths:
        assert json.loads((tmp_path / "out" / path).read_text(encoding="utf-8"))["version"] == first.version
    index = json.loads(first.files["models/index.json"])["models"]["hyper-kamiokande"]
    assert index["level"] == "shell" and index["layer_count"] == index["sourced_count"] == 1
    assert index["size_text"] == "68 m across, 71 m tall" and index["fire"]["ok"] is False
    assert "models" not in json.loads(first.files["atlas.json"])
    assert build.build(DATA, tmp_path / "out", build_date=DAY, check=True).ok


def test_model_pages_wait_for_the_viewer(atlas, monkeypatch):
    bundles = models.build_bundles(atlas)
    assert models.pages(bundles) == {}
    monkeypatch.setattr(models, "VIEWER_ROUTE_EXISTS", True)
    assert models.pages(bundles)["view/model/hyper-kamiokande"] == (
        "Hyper-Kamiokande detector, inside and out",
        "68 m across, 71 m tall. Turn it, cut it open and see what each part does.")


def test_without_models_every_answer_is_empty():
    class Empty:
        models: dict = {}

    assert models.build_bundles(Empty()) == {} and models.pages({}) == {}


# ------------------------------------------------------------------ Python and JavaScript agree

needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed")


def node(body, data):
    script = "import fs from 'node:fs';\n" + "".join(
        f"const {name} = await import({json.dumps((MODEL3D / (module + '.js')).as_uri())});\n"
        for name, module in (("P", "palette"), ("S", "shapes"), ("F", "flat"))
    ) + "const input = JSON.parse(fs.readFileSync(0, 'utf8'));\n" + body
    result = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", script],
                            input=json.dumps(data), capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


@needs_node
def test_role_words_and_drawing_choices_are_the_viewers():
    got = node("console.log(JSON.stringify({ roles: P.ROLES, drawing: S.DRAWING }));", None)
    assert {key: row["label"] for key, row in got["roles"].items()} == models.ROLE_LABELS
    assert tuple(models.ROLE_LABELS) == schema.MODEL_ROLES == tuple(got["roles"])
    drawing = got["drawing"]
    assert (drawing["segments"], drawing["coilSection"], drawing["planeFill"], drawing["maxPlanes"],
            drawing["surfaceUnitM"], drawing["groundUnitM"], drawing["stringUnitFill"]) == (
        models.SEGMENTS, models.COIL_SECTION, models.PLANE_FILL, models.MAX_PLANES, models.SURFACE_UNIT_M,
        models.GROUND_UNIT_M, models.STRING_UNIT_FILL)


@needs_node
def test_what_python_resolves_is_what_shapes_js_draws(atlas):
    """Every geom kind and every new field: the same bounds in both languages, and the
    hexagonal grid point for point."""
    bundle = built(atlas, every_new_form())
    mirrored = built(atlas, record())
    got = node(r"""
const out = input.bundles.map((bundle) => Object.fromEntries(bundle.layers.map((layer) => {
  const host = bundle.layers.find((l) => l.id === layer.geom.on)?.geom ?? null;
  const solids = S.solidsOf(layer.geom, { hostGeom: host });
  return [layer.id, { bounds: S.geomBounds(layer.geom, { hostGeom: host }),
    drawn: solids.meshes.length + solids.lines.length + (solids.instances?.offsets.length ?? 0) }];
})));
const flat = input.bundles.flatMap((bundle) => ['side', 'end'].map((view) => F.flatSvg(bundle, { view }).svg));
console.log(JSON.stringify({ out, flat, grid: S.hexGrid(200, 125) }));
""", {"bundles": [bundle, mirrored]})
    for side, drawn in zip((bundle, mirrored), got["out"]):
        by_id = {row["id"]: row["geom"] for row in side["layers"]}
        for row in side["layers"]:
            geom = row["geom"]
            assert drawn[row["id"]]["drawn"], row["id"]
            low, high = models.geom_bounds(geom, by_id.get(geom.get("on")))
            theirs = drawn[row["id"]]["bounds"]
            if geom["kind"] == "surface_units":  # Python takes the host's box; the units stay in it
                reach = geom["unit_d"] + 1e-6
                assert all(a - reach <= b and c <= d + reach for a, b, c, d in zip(
                    low, theirs["min"], theirs["max"], high)), row["id"]
                assert all(b - a < 0.1 * (c - a) for a, b, c in zip(low, theirs["min"], high)), row["id"]
            else:
                assert theirs["min"] == pytest.approx(low, abs=1e-5), row["id"]
                assert theirs["max"] == pytest.approx(high, abs=1e-5), row["id"]
    assert not [svg for svg in got["flat"] if "NaN" in svg or "undefined" in svg or "Infinity" in svg]
    ours = models.hex_grid(200, 125)
    assert [v for p in got["grid"] for v in p] == pytest.approx([v for p in ours for v in p])
