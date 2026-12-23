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
import math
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
needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed")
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


def test_a_lone_unit_is_not_said_to_stand_apart_from_others(atlas):
    """H.E.S.S.'s central telescope is an array layer of one: no "1 stations, ... apart"."""
    record = atlas.models['h-e-s-s']
    built = models.resolve(record, atlas.get('detector:h-e-s-s'), atlas.get)
    text = built['text']
    # The headline must not read as if the array had four telescopes.
    assert built['size_text'] == '4 stations, 120 m apart, and one more'
    assert 'The 28 m telescope (light sensors): one on the ground.' in text
    assert '1 stations' not in text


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
    "model-layer-id": [put("layers", 1, "id", "tracker"), put("layers", 1, "id", "envelope"),
                       put("layers", 1, "id", [])],
    "model-role": [put("layers", 0, "role", "counter"), put("layers", 0, "role", {})],
    "model-shape": [
        put("layers", 0, "shape", "torus"), put("layers", 0, "dims", "gap", q(1)), drop("layers", 0, "axis"),
        put("layers", 0, "dims", "d_in", q(1)), drop("layers", 0, "dims", "length"),
        put("layers", 1, "dims", "z_from", q(1)), put("layers", 0, "faces", 1), put("layers", 0, "on", "ecal"),
        add(layer("v", "vessel", {"d_in": q(1), "length": q(1)})),
        add(layer("p", "plane_stack", {"width": q(1), "height": q(1), "length": q(1)})),  # no count
        add(layer("p", "plane_stack", {"width": q(1), "height": q(1), "length": q(1), "pitch": q(1),
                                       "count": count(3)})),
        add(layer("p", "plane_stack", {"width": q(1), "half_width": q(1), "height": q(1), "length": q(1),
                                       "count": count(3)})),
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
    "model-order": [add(layer("p", "plane_stack", {"height": q(1), "length": q(1), "count": count(3), "pitch": q(1),
                                                "thickness": q(1.01)}, axis="x")),
                    put("layers", 0, "dims", "r_in", "value", 200),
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


def box(dims=(), **extra):
    """A box along the beam line, inside the made-up envelope."""
    return add(layer("b", "box", {"width": q(2), "height": q(2), "length": q(1), **dict(dims)}, **extra))


def on_host(face="inner", **host):
    """Sensors on a new tube layer that takes `host` as extra fields, or on a ball."""
    def mutate(rec):
        if face == "ends":
            rec["layers"].append(layer("h", "sphere", {"d_out": q(1)}))
        else:
            dims = dict(host.get("dims", {}))
            rec["layers"].append(layer("h", "tube", {"r_out": q(1), "z_from": q(1), "depth": q(1), **dims},
                                       **{k: v for k, v in host.items() if k != "dims"}))
        rec["layers"].append(layer("s", "surface_units", {"on": "h", "count": count(4)}, face=face))
    return mutate


HOLE = {"width": q(3), "height": q(1)}
SECTOR = {"phi_from": q(10, "deg", "angle"), "phi_to": q(5, "deg", "angle")}

# The narrower conditions inside a rule, each of which needs its own case.
FORMS = {
    "model-order": [
        box(hole=HOLE),  # wider than the box
        add(layer("s", "tube", {"r_out": q(1), "length": q(1), **SECTOR})),
        add(layer("p", "plane_stack", {"width": q(1), "height": q(1), "length": q(1), "count": count(1)})),
    ],
    "model-bound": [on_host(repeat={"mirror": True}), on_host("ends"),
                    on_host(dims={"phi_from": q(0, "deg", "angle"), "phi_to": q(90, "deg", "angle")})],
    "model-field": [lambda rec: rec["field"].__setitem__(
        0, {"id": "f", "region": "solenoid", "kind": "solenoid", "peak": False,
            "integral": q(4, "T m", "field_integral")})],
    "model-shape": [
        box({"wall": q(10, "cm")}, hole={"width": q(1), "height": q(1)}),
        box({"z_from": q(0)}, at={"z": q(1)}),
        box(at={"y": q(1)}, rests_on="floor"),
        add(layer("v", "vessel", {"d_in": q(1), "d_out": q(2), "wall": q(1, "cm"), "length": q(1)},
                  form="cylinder")),
        add(layer("t", "tube", {"r_out": q(1), "depth": q(1)})),
    ],
    "model-dimension": [add(layer("p", "plane_stack", {"width": q(1), "height": q(1), "length": q(1),
                                                       "count": count(2.5)}))],
}


@pytest.mark.parametrize("rule, mutate", [
    pytest.param(rule, mutate, id=f"{rule}-{i}") for rule, list_ in FORMS.items() for i, mutate in enumerate(list_)])
def test_rule_on_the_new_forms(atlas, context, rule, mutate):
    rec = record()
    mutate(rec)
    errors = {found for found, _, level in findings(atlas, context, rec) if level == "error"}
    assert errors == {rule}


def test_sensors_may_be_listed_before_the_part_they_sit_on(atlas):
    rec = record()
    rec["layers"].insert(0, layer("pmts", "surface_units", {"on": "solenoid", "count": count(5)}, "photodetectors"))
    assert geoms(atlas, rec)["pmts"]["on"] == "solenoid"


def test_what_fire_refuses_and_what_the_text_and_notes_say(atlas):
    rec = record()
    rec["field"][0]["peak"] = True  # a peak is not the field a track bends in
    assert built(atlas, rec)["fire"] == {"ok": False, "reason": "No sourced solenoid field."}
    rec = record()  # a ghost tracker does not count, even between sourced radii
    del rec["layers"][0]["dims"]["length"]
    rec["layers"][0]["dims"].update(z_from={"bound": "solenoid.z0"}, z_to={"bound": "solenoid.z1"})
    rec["layers"][0]["ghost_reason"] = "No length is printed."
    rec["layers"][5]["dims"]["r_in"] = q(1.1)
    assert "tracker" in built(atlas, rec)["fire"]["reason"]
    rec = record()
    rec["layers"].append(layer("fwd", "disk", {"r_out": q(1), "z_from": q(9), "depth": q(1)},
                               "veto", repeat={"mirror": True}))
    rec["layers"].append(layer("array", "surface_array", {"units": count(3), "spacing": q(1)}, "veto"))
    out = built(atlas, rec)
    assert "Fwd (veto): 2 m across and 1 m long, at both ends." in out["text"]
    assert out["layers"][-1]["drawn_note"] == f"{models.NOTE_ARRAY} {models.NOTE_UNIT}"
    rec["layers"][-1]["dims"]["unit_d"] = q(1)  # a sourced width says nothing about the height
    assert built(atlas, rec)["layers"][-1]["drawn_note"] == f"{models.NOTE_ARRAY} {models.NOTE_UNIT_HEIGHT}"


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
        layer("frames", "plane_stack", {"height": q(3), "pitch": q(2), "length": q(5), "count": count(5),
                                        "thickness": q(10, "cm")}, "tracker", axis="x"),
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
    # Four planes 2 m apart with no sourced thickness: three spacings and one drawn plane (0.6 m).
    assert (geom["floors"]["y0"], geom["floors"]["y1"]) == (-3.3, 3.3)
    assert geom["floors"]["pitch"] == 2 and "pitch" not in geom["sideways"]
    # A sourced thickness: five planes 2 m apart and 10 cm thick end at the outer faces, not half a pitch out.
    assert (geom["frames"]["x0"], geom["frames"]["x1"], geom["frames"]["thickness"]) == (-4.05, 4.05, 0.1)
    assert [models.geom_bounds(geom["frames"])[i][0] for i in (0, 1)] == [-4.05, 4.05]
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


# ------------------------------------------------------- published positions

def places(*lonlats, side=0.00001):
    """A geometry record as the Atlas writes array positions: a small square per unit."""
    squares = [[[[lon - side, lat - side], [lon + side, lat - side], [lon + side, lat + side],
                 [lon - side, lat + side], [lon - side, lat - side]]] for lon, lat in lonlats]
    return {"id": "geometry:test", "geometry": {
        "value": {"type": "MultiPolygon", "coordinates": squares}, "sources": [SOURCE],
        "locator": "test", "confidence": "derived"}}


def array_record(ids, strings=3):
    rec = record()
    rec.pop("envelope")
    rec.pop("field")
    rec.pop("muon_loss")
    rec.update(template="string-array", level="shell")
    rec["layers"] = [layer("array", "string_array", {
        "strings": count(strings), "depth_top": q(100), "depth_bottom": q(200), "spacing": q(50),
        "units_per_string": count(4)}, "photodetectors", positions_from=ids)]
    return rec


def resolved_array(atlas, rec, geometry):
    out = models.resolve(rec, atlas.get("detector:cms"), geometry.get)
    return out["layers"][0]


def test_published_positions_are_laid_flat_about_their_centre(atlas):
    # Three units at 45 degrees north: the middle one, one 0.001 degrees east, one 0.001 north.
    geometry = {"geometry:test": places((10, 45), (10.001, 45), (10, 45.001))}
    row = resolved_array(atlas, array_record(["geometry:test"]), geometry)
    here, east, north = row["geom"]["positions"]
    degree = math.radians(1) * 6371008.8
    assert east[0] - here[0] == pytest.approx(0.001 * degree * math.cos(math.radians(45)), abs=0.05)
    assert east[1] - here[1] == pytest.approx(0, abs=0.05)
    assert north[1] - here[1] == pytest.approx(-0.001 * degree, abs=0.05)  # north is -z
    assert north[0] - here[0] == pytest.approx(0, abs=0.05)
    assert [sum(axis) / 3 for axis in zip(here, east, north)] == pytest.approx([0, 0], abs=0.05)
    assert row["drawn_note"].startswith("The positions are the published ones")
    assert "regular grid" not in row["drawn_note"]
    assert row["facts"][-1] == {"label": "Positions", "quantity": {
        "display": "3 published positions", "sources": [SOURCE], "locator": "test", "confidence": "derived"}}
    low, high = models.geom_bounds(row["geom"])
    assert (low[0], high[0]) == pytest.approx((here[0] - 1, east[0] + 1), abs=0.01)  # units 2 m across


def test_published_positions_are_right_at_the_pole_and_shared_between_layers(atlas):
    """IceCube: every distance between two strings, of either layer, is the great-circle
    distance between their published places, and the middle of them all is (0, 0)."""
    rec = atlas.models["icecube"]
    out = models.resolve(rec, atlas.get("detector:icecube"), atlas.get)
    layers = {row["id"]: row for row in out["layers"]}
    published, drawn = [], []
    for ident, record_id in (("in-ice-array", "geometry:icecube-strings-1-78"),
                             ("deepcore", "geometry:icecube-deepcore-strings-79-86")):
        rings = [p[0][:-1] for p in atlas.get(record_id)["geometry"]["value"]["coordinates"]]
        for ring in rings:  # each square's middle, in the flat map the pole allows
            flat = [(math.radians(90 + lat) * 6371008.8, math.radians(lon)) for lon, lat in ring]
            published.append((sum(r * math.sin(a) for r, a in flat) / 4,
                              sum(r * math.cos(a) for r, a in flat) / 4))
        assert len(layers[ident]["geom"]["positions"]) == len(rings)
        drawn += layers[ident]["geom"]["positions"]
    assert len(drawn) == 86
    worst = max(abs(math.dist(drawn[i], drawn[j]) - math.dist(published[i], published[j]))
                for i in range(86) for j in range(i))
    assert worst < 0.1
    assert [sum(axis) / 86 for axis in zip(*drawn)] == pytest.approx([0, 0], abs=0.05)
    assert layers["deepcore-veto-cap"]["geom"]["positions"] == layers["deepcore"]["geom"]["positions"]
    assert "positions" not in layers["icetop"]["geom"]


@pytest.mark.parametrize("rule, mutate", [
    ("model-positions", put("layers", 0, "dims", "strings", "value", 4)),   # the record places 3
    ("model-positions", put("layers", 0, "positions_from", ["geometry:nowhere"])),
    ("model-positions", put("layers", 0, "positions_from", [])),
    ("model-positions", put("layers", 0, "positions_from", "geometry:test")),
    ("model-positions", put("layers", 0, "positions_from", ["geometry:test", "geometry:test"])),
])
def test_positions_rules(atlas, context, monkeypatch, rule, mutate):
    real = atlas.get
    made_up = places((10, 45), (10.001, 45), (10, 45.001))
    monkeypatch.setattr(type(atlas), "get", lambda self, ident: made_up if ident == "geometry:test"
                        else real.__func__(self, ident))
    rec = array_record(["geometry:test"])
    assert findings(atlas, context, rec) == []
    mutate(rec)
    assert [f[0] for f in findings(atlas, context, rec) if f[2] == "error"] == [rule]


def test_a_surface_array_with_positions_is_not_moved_and_not_cut_short(atlas, context, monkeypatch):
    real = atlas.get
    many = models.MAX_ARRAY + 1
    made = {"geometry:test": places((10, 45), (10.001, 45), (10, 45.001)),
            "geometry:many": places(*[(10 + k * 0.001, 45) for k in range(many)])}
    monkeypatch.setattr(type(atlas), "get",
                        lambda self, ident: made.get(ident) or real.__func__(self, ident))

    def errors(rec):
        return [f[0] for f in findings(atlas, context, rec) if f[2] == "error"]

    rec = array_record(["geometry:test"])
    rec.update(template="surface-array")
    rec["layers"] = [layer("array", "surface_array", {"units": count(3), "spacing": q(50)},
                           "photodetectors", positions_from=["geometry:test"])]
    assert errors(rec) == []
    for axis in ("x", "z"):
        moved = copy.deepcopy(rec)
        moved["layers"][0]["at"] = {axis: q(10)}
        assert errors(moved) == ["model-positions"], axis
    rec["layers"][0].update(positions_from=["geometry:many"])
    rec["layers"][0]["dims"]["units"] = count(many)
    assert errors(rec) == ["model-positions"]


def test_only_arrays_take_positions(atlas, context):
    rec = record()
    rec["layers"][0]["positions_from"] = ["geometry:icecube-strings-1-78"]
    assert [f[0] for f in findings(atlas, context, rec) if f[2] == "error"] == ["model-shape"]


# ------------------------------------------------------------ touching planes

def test_touching_planes_are_count_times_pitch(atlas, context):
    rec = record()
    rec.pop("envelope")
    rec.pop("field")
    rec.pop("muon_loss")
    rec.update(template="plane-stack", level="shell")
    # Eight blocks; the thickness is printed in another unit than the spacing.
    rec["layers"] = [layer("blocks", "plane_stack", {
        "width": q(4), "height": q(4), "count": count(8), "pitch": q(2.136),
        "thickness": q(213.6, "cm")}, "target_volume")]
    assert [f for f in findings(atlas, context, rec) if f[2] == "error"] == []
    out = built(atlas, rec)
    geom = out["layers"][0]["geom"]
    assert (geom["z0"], geom["z1"], geom["thickness"]) == (-8.544, 8.544, 2.136)
    assert out["size_text"] == "17.1 m long, 4 m across" and "17.1 m long in all" in out["text"]
    # Not touching: seven spacings and one thickness.
    rec["layers"][0]["dims"]["thickness"] = q(1)
    assert built(atlas, rec)["size_text"] == "16 m long, 4 m across"


def test_novas_blocks_touch_and_say_their_length(atlas):
    out = models.resolve(atlas.models["nova-far-detector"], atlas.get("detector:nova-far-detector"), atlas.get)
    blocks = next(row["geom"] for row in out["layers"] if row["id"] == "blocks")
    assert blocks["thickness"] == blocks["pitch"] == 2.141
    assert blocks["z1"] - blocks["z0"] == pytest.approx(28 * 2.141)
    assert "28 planes, 15.6 m wide, 15.6 m tall and 59.9 m long" in out["text"]


# -------------------------------------------------------------- absurd counts

def every_counted_shape(n):
    rec = record()
    rec.pop("envelope")
    rec.pop("field")
    rec.pop("muon_loss")
    rec.update(level="shell")
    rec["layers"] = [
        layer("s", "string_array", {"strings": count(n), "depth_top": q(1), "depth_bottom": q(2),
                                    "spacing": q(1), "units_per_string": count(n)}),
        layer("g", "surface_array", {"units": count(n), "spacing": q(1)}),
        layer("t", "toroid", {"count": count(n), "d_in": q(1), "d_out": q(2), "length": q(1)}),
        layer("p", "plane_stack", {"width": q(1), "height": q(1), "length": q(1), "count": count(n)}),
        layer("h", "sphere", {"d_out": q(1)}),
        layer("u", "surface_units", {"on": "h", "count": count(n)}),
    ]
    return rec


@pytest.mark.parametrize("n", [10**12, 10**400, 2 * schema.MODEL_MAX_COUNT])
def test_an_absurd_count_is_refused_before_anything_is_made(atlas, context, n):
    rec = every_counted_shape(3)
    for index, key in ((0, "strings"), (0, "units_per_string"), (1, "units"), (2, "count"), (3, "count"),
                       (5, "count")):
        mutated = copy.deepcopy(rec)
        mutated["layers"][index]["dims"][key]["value"] = n
        errors = {f[0] for f in findings(atlas, context, mutated) if f[2] == "error"}
        assert errors == ({"model-count"} if n < 1e300 else {"model-dimension"}), (index, key)


def test_strings_times_sensors_is_a_count_too(atlas, context):
    rec = every_counted_shape(3)
    rec["layers"][0]["dims"].update(strings=count(2000), units_per_string=count(2000))
    assert [f[0] for f in findings(atlas, context, rec) if f[2] == "error"] == ["model-count"]


def test_a_large_count_is_drawn_in_part_and_says_so(atlas):
    n = 100_000
    rec = every_counted_shape(3)
    for index, key in ((0, "strings"), (1, "units"), (2, "count"), (5, "count")):
        rec["layers"][index]["dims"][key]["value"] = n
    rows = {row["id"]: row for row in built(atlas, rec)["layers"]}
    assert rows["s"]["geom"]["count"] == n and "positions" not in rows["s"]["geom"]
    assert "Drawn as 5,000 of 100,000 strings." in rows["s"]["drawn_note"]
    assert "Drawn as 5,000 of 100,000 stations." in rows["g"]["drawn_note"]
    assert "Drawn as 64 of 100,000 coils." in rows["t"]["drawn_note"]
    assert "Drawn as 30,000 of 100,000 of them." in rows["u"]["drawn_note"]
    assert len(models.hex_grid(4 * models.MAX_ARRAY, 1)) == models.MAX_ARRAY
    few = every_counted_shape(3)
    few["layers"][0]["dims"].update(strings=count(1000), units_per_string=count(100))
    assert "Drawn as 30 of 100 sensors on each string." in built(atlas, few)["layers"][0]["drawn_note"]


@needs_node
def test_shapes_js_makes_no_more_than_its_caps():
    """A bundle is not trusted either: shapes.js and flat.js cap what they make."""
    n = 100_000  # past every cap, and small enough that a missing one fails without filling memory
    geoms_ = {
        "s": {"kind": "strings", "count": n, "spacing": 1, "y0": -2, "y1": -1, "units_per_string": n, "unit_d": 0.04},
        "g": {"kind": "ground_units", "count": n, "spacing": 1},
        "t": {"kind": "toroid", "axis": "z", "count": n, "r0": 1, "r1": 2, "z0": -1, "z1": 1},
        "p": {"kind": "planes", "axis": "z", "count": n, "x0": 0, "x1": 1, "y0": 0, "y1": 1, "z0": 0, "z1": 1},
        "h": {"kind": "sphere", "r0": 0, "r1": 1},
        "u": {"kind": "surface_units", "on": "h", "count": n},
    }
    got = node("""
const made = Object.fromEntries(Object.entries(input).map(([id, g]) => {
  const s = S.solidsOf(g, { hostGeom: input.h });
  return [id, [s.meshes.length, s.lines.length, s.instances?.offsets.length ?? 0]];
}));
const layers = Object.entries(input).map(([id, geom]) => ({ id, name: id, role: 'tracker', geom }));
const flat = ['side', 'end'].map((view) => F.flatOutlines({ layers }, { view })
  .reduce((sum, l) => sum + l.shapes.length, 0));
console.log(JSON.stringify({ made, flat }));
""", geoms_)
    assert got["made"]["s"] == [0, 5000, 30000]  # 5,000 strings, 6 sensors each
    assert got["made"]["g"] == [0, 0, 5000]
    assert got["made"]["t"] == [64, 0, 0]
    assert got["made"]["p"] == [0, 0, 400]
    assert got["made"]["u"] == [0, 0, 30000]
    assert max(got["flat"]) < 100_000


def test_without_models_every_answer_is_empty():
    class Empty:
        models: dict = {}

    assert models.build_bundles(Empty()) == {} and models.pages({}) == {}


# ------------------------------------------------------------------ Python and JavaScript agree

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
    assert (drawing["maxArray"], drawing["maxUnits"], drawing["maxCoils"]) == (
        models.MAX_ARRAY, models.MAX_UNITS, models.MAX_COILS)


@needs_node
def test_what_python_resolves_is_what_shapes_js_draws(atlas):
    """Every geom kind and every new field: the same bounds in both languages, and the
    hexagonal grid point for point."""
    bundle = built(atlas, every_new_form())
    mirrored = built(atlas, record())
    icecube = models.resolve(atlas.models["icecube"], atlas.get("detector:icecube"), atlas.get)
    got = node(r"""
const out = input.bundles.map((bundle) => Object.fromEntries(bundle.layers.map((layer) => {
  const host = bundle.layers.find((l) => l.id === layer.geom.on)?.geom ?? null;
  const solids = S.solidsOf(layer.geom, { hostGeom: host });
  return [layer.id, { centres: layer.geom.kind === 'planes' ? S.planeCentres(layer.geom).centres : null,
    bounds: S.geomBounds(layer.geom, { hostGeom: host }),
    drawn: solids.meshes.length + solids.lines.length + (solids.instances?.offsets.length ?? 0) }];
})));
const flat = input.bundles.flatMap((bundle) => ['side', 'end'].map((view) => F.flatSvg(bundle, { view }).svg));
console.log(JSON.stringify({ out, flat, grid: S.hexGrid(200, 125) }));
""", {"bundles": [bundle, mirrored, icecube]})
    for side, drawn in zip((bundle, mirrored, icecube), got["out"]):
        by_id = {row["id"]: row["geom"] for row in side["layers"]}
        for row in side["layers"]:
            geom = row["geom"]
            assert drawn[row["id"]]["drawn"], row["id"]
            if "pitch" in geom:  # a sourced spacing is the spacing drawn
                centres = drawn[row["id"]]["centres"]
                assert [b - a for a, b in zip(centres, centres[1:])] == pytest.approx(
                    [geom["pitch"]] * (len(centres) - 1)), row["id"]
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
