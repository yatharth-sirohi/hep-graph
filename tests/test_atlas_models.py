"""The sourced layer format (ontology amendment A32): hepgraph/atlas/models.py.

The shipped model files must validate.  The rules and the resolver are tried on a made-up
model of a real detector record (CMS, for its specs) with a real source record; its sizes
and quotes are invented and never leave the test.  The last tests run Node on
static/atlas/js/model3d/shapes.js: what Python resolves is what the browser draws.
"""
from __future__ import annotations

import copy
import datetime as dt
import hashlib
import json
import math
import re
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
    assert built['size_text'] == '4 telescopes, 120 m apart, and one more'
    assert 'The 28 m telescope (light sensors): 1 telescope on the ground.' in text
    assert '1 stations' not in text and '1 telescopes' not in text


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
        put("layers", 0, "dims", "r_in", "unit", "yd"), put("layers", 0, "dims", "r_in", "dimension", "area"),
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
    rec["layers"][0]["dims"]["r_in"]["unit"] = "yd"  # the ghost leans on this layer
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


def test_a_bound_can_name_the_other_copy_of_a_mirrored_neighbour(atlas, context):
    """A37: one unmirrored part ends at both copies of an end-cap wheel."""
    rec = record()
    rec["layers"].append(layer("wheel", "disk", {"r_out": q(4), "z_from": q(7), "z_to": q(8)},
                               "muon_system", repeat={"mirror": True}))
    rec["layers"].append(layer("inner", "tube", {"r_in": q(3.3), "r_out": q(3.5),
                                                 "z_from": {"bound": "wheel.-z0"}, "z_to": {"bound": "wheel.z0"}},
                               "muon_system", ghost_reason="No length is printed."))
    got = geoms(atlas, rec)["inner"]
    assert (got["z0"], got["z1"]) == (-7, 7)
    far = copy.deepcopy(rec)
    far["layers"][-1]["dims"]["z_from"] = {"bound": "wheel.-z1"}
    assert geoms(atlas, far)["inner"]["z0"] == -8
    for key, target in (("z_from", "yoke.-z0"),   # not mirrored: there is no other copy
                        ("r_in", "wheel.-r1"),    # a radius has no sign
                        ("z_from", "wheel.--z0")):
        bad = copy.deepcopy(rec)
        bad["layers"][-1]["dims"][key] = {"bound": target}
        assert ("model-bound", f"/layers/{len(bad['layers']) - 1}/dims/{key}", "error") in findings(
            atlas, context, bad), target


def test_atlas_inner_barrel_muon_layer_stops_at_the_inner_end_cap_wheel(atlas):
    """It was drawn as long as the toroid, straight through the small wheel."""
    got = geoms(atlas, atlas.models["atlas"])
    barrel, wheel = got["muon-barrel-inner"], got["muon-wheel-inner"]
    assert wheel["mirror"] and barrel["r0"] < wheel["r1"]  # they would meet if they overlapped in z
    assert (barrel["z0"], barrel["z1"]) == (-wheel["z0"], wheel["z0"])


@pytest.mark.parametrize("layer_id,reach,others", [
    ("muon-barrel-middle", 9660, ("9147", "9362")),
    ("muon-barrel-outer", 12847, ("12267",)),
])
def test_atlas_middle_and_outer_barrel_muon_layers_have_the_printed_trigger_chamber_reach(
        atlas, layer_id, reach, others):
    """They were ghosts as long as the toroid. Table 6.9 prints "Maximum |z|" for the trigger
    chambers on them, not for the drift tubes, so the number has to say whose it is."""
    rec = atlas.models["atlas"]
    row = next(l for l in rec["layers"] if l["id"] == layer_id)
    half = row["dims"]["half_length"]
    assert (half["value"], half["unit"]) == (reach, "mm") and "table 6.9" in half["locator"]
    assert str(reach) in half["quote"].split()
    assert "not of the drift tubes" in half["note"] and all(mm in half["note"] for mm in others)
    assert "trigger chambers" in row["what"] and "ghost_reason" not in row
    got = geoms(atlas, rec)
    assert (got[layer_id]["z0"], got[layer_id]["z1"]) == (-reach / 1000, reach / 1000)
    assert got[layer_id]["z1"] < got["muon-wheel-middle"]["z0"]  # short of the big wheel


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


def test_a_length_that_is_not_an_inside_length_keeps_the_walls_within_it(atlas):
    rec = record()
    del rec["envelope"]
    rec["field"] = []
    limit = q(1.6, display="at most 1.6 m")
    rec["layers"] = [
        layer("can", "vessel", {"d_in": q(1.8), "length": q(3.04), "wall": q(7, "mm")}, "cryostat",
              form="cylinder", axis="y", length_is="outside"),
        layer("tank", "vessel", {"d_out": q(3.6), "length": limit, "wall": q(13, "mm")}, "cryostat",
              form="cylinder", axis="y", rests_on="floor", length_is="unstated"),
    ]
    out = built(atlas, rec)
    got = {row["id"]: row["geom"] for row in out["layers"]}
    assert (got["can"]["z0"], got["can"]["z1"]) == (-1.52, 1.52)
    assert (got["tank"]["z0"], got["tank"]["z1"]) == (-0.8, 0.8)
    assert "3.04 m tall and 1.8 m across inside." in out["text"]
    assert "3.6 m across and at most 1.6 m tall." in out["text"]


def test_a_ring_of_units_on_top_and_units_split_between_the_ends(atlas, context):
    rec = record()
    del rec["envelope"]
    rec["field"] = []
    tank = layer("tank", "tube", {"d_out": q(3.6), "length": q(1.2)}, "target_volume", axis="y")
    ring = layer("ring", "surface_units", {"on": "tank", "count": count(3), "unit_d": q(9, "inch"),
                                           "ring_radius": q(1.2)}, "photodetectors", face="top")
    ends = layer("ends", "surface_units", {"on": "tank", "count": count(494)}, "photodetectors", face="ends")
    rec["layers"] = [tank, ring, ends]
    rows = {row["id"]: row for row in built(atlas, rec)["layers"]}
    assert rows["ring"]["geom"]["ring_radius"] == 1.2
    assert rows["ring"]["drawn_note"] == models.NOTE_RING
    assert models.NOTE_ENDS in rows["ends"]["drawn_note"]
    del ring["dims"]["ring_radius"]
    assert ("model-shape", "/layers/1", "error") in findings(atlas, context, rec)


def test_a_cap_of_sensors_from_its_lowest_depth_and_the_record_s_total_of_strings(atlas):
    rec = array_record(["geometry:test"])
    del rec["layers"][0]["positions_from"]
    rec["layers"][0]["dims"] = {
        "strings": count(8), "spacing": q(72), "depth_bottom": q(2000), "unit_spacing": q(10),
        "units_per_string": count(10), "unit_d": q(13, "inch")}
    detector = copy.deepcopy(atlas.get("detector:cms"))
    detector["specs"]["string_count"] = count(86)
    out = models.resolve(rec, detector)
    geom = out["layers"][0]["geom"]
    assert (geom["y0"], geom["y1"]) == (-2000, -1910)
    assert geom["unit_d"] == pytest.approx(72 * models.STRING_UNIT_FILL)  # drawn large, and said so
    assert models.NOTE_SENSORS in out["layers"][0]["drawn_note"]
    assert "13 inch" in [f["quantity"]["display"] for f in out["layers"][0]["facts"]]
    assert out["size_text"] == "86 strings, 1.91 km to 2 km deep"
    assert "8 strings from 1.91 km to 2 km below" in out["text"]


def test_an_array_drawn_whole_at_its_places_says_its_own_number_of_strings(atlas):
    """Baikal-GVD is drawn as it stood in 2021: the headline must not say the record's 96 strings."""
    out = models.resolve(atlas.models["baikal-gvd"], atlas.get("detector:baikal-gvd"), atlas.get)
    assert out["size_text"].startswith("64 strings, ")
    assert atlas.get("detector:baikal-gvd")["specs"]["string_count"]["value"] > 64
    icecube = models.resolve(atlas.models["icecube"], atlas.get("detector:icecube"), atlas.get)
    assert icecube["size_text"].startswith("86 strings, ")


def test_fewer_published_places_than_units_only_when_the_layer_says_why(atlas):
    geometry = {"geometry:test": places((0.0, 0.0), (0.01, 0.0))}
    rec = array_record(["geometry:test"])
    with pytest.raises(models.ModelError):
        resolved_array(atlas, rec, geometry)
    rec["layers"][0]["positions_partial"] = "The third was not surveyed."
    out = resolved_array(atlas, rec, geometry)
    assert out["geom"]["count"] == 3 and len(out["geom"]["positions"]) == 2
    assert "2 are drawn at published places, of the 3 said here. The third was not surveyed." in out["drawn_note"]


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
    assert "Thin (veto): 30 m across and 40 m tall." in out["text"]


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


def test_a_horizontal_xenon_vessel_is_not_told_from_a_beam_line(atlas):
    rec = json.loads(
        (Path(__file__).resolve().parents[1] / "data/atlas/models/next-white.json").read_text())
    text = built(atlas, rec)["text"]
    assert "from the beam line" not in text
    assert "66.4 cm across and 95 cm long" in text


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
    assert out["fire"] == {"ok": True, "reason": None, "kind": "barrel"} and out["muon_loss"]["gev"] == 3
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
    paths = {"models/index.json", "models/miniboone.json"}
    assert paths <= set(first.manifest["bundles"])
    for path in paths:
        assert json.loads((tmp_path / "out" / path).read_text(encoding="utf-8"))["version"] == first.version
    index = json.loads(first.files["models/index.json"])["models"]["miniboone"]
    assert index["level"] == "shell" and index["layer_count"] == index["sourced_count"] == 1
    assert index["size_text"] == "12.2 m across" and index["fire"]["ok"] is False
    assert "models" not in json.loads(first.files["atlas.json"])
    assert build.build(DATA, tmp_path / "out", build_date=DAY, check=True).ok


def test_model_pages_wait_for_the_viewer(atlas, monkeypatch):
    bundles = models.build_bundles(atlas)
    monkeypatch.setattr(models, "VIEWER_ROUTE_EXISTS", False)
    assert models.pages(bundles) == {}
    monkeypatch.undo()
    assert models.VIEWER_ROUTE_EXISTS
    index = bundles["models/index.json"]["models"]
    fire = {f"view/fire/{slug}" for slug, row in index.items() if row["fire"]["ok"]}   # "Fire a particle"
    assert set(models.pages(bundles)) == ({"view/models", "view/fire"} | fire
                                          | {f"view/model/{slug}" for slug in atlas.models if atlas.models[slug].get("type") == "detector_model"})
    assert models.pages(bundles)["view/model/miniboone"] == (
        "MiniBooNE detector, inside and out",
        "12.2 m across. The whole detector's outline. Turn it, cut it open and see what each part does.")
    # an approximate size opens the sentence with a capital
    bundles["models/index.json"]["models"]["miniboone"]["size_text"] = "about 12.2 m across"
    assert models.pages(bundles)["view/model/miniboone"][1].startswith("About 12.2 m across. The whole detector's outline.")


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


def test_a_table_of_positions_cut_into_several_records_is_one_fact(atlas):
    geometry = {f"geometry:{k}": places((10 + k * 0.001, 45)) for k in range(3)}
    for k in range(3):
        geometry[f"geometry:{k}"]["geometry"]["locator"] = f"row {k}"
    row = resolved_array(atlas, array_record(list(geometry)), geometry)
    said = [f["quantity"] for f in row["facts"] if f["label"] == "Positions"]
    assert [(q["display"], q["locator"]) for q in said] == [("3 published positions", "from row 0; to row 2")]
    for k in range(3):  # sources that differ keep the records apart
        geometry[f"geometry:{k}"]["geometry"]["sources"] = [f"src:{k}"]
    said = [f["quantity"]["display"] for f in resolved_array(atlas, array_record(list(geometry)), geometry)["facts"]
            if f["label"] == "Positions"]
    assert said == ["1 published position"] * 3


def test_published_positions_are_right_at_the_pole_and_shared_between_layers(atlas):
    """IceCube: every distance between two strings, of either layer, is the great-circle
    distance between their published places, and the middle of them all is (0, 0)."""
    rec = atlas.models["icecube"]
    out = models.resolve(rec, atlas.get("detector:icecube"), atlas.get)
    layers = {row["id"]: row for row in out["layers"]}
    published, drawn = [], []
    for ident, record_ids in (("in-ice-array", ["geometry:icecube-strings-1-78"]),
                              ("deepcore", ["geometry:icecube-deepcore-strings-79-86"]),
                              ("icetop", [f"geometry:icetop-tanks-stations-{n}"
                                          for n in ("01-27", "28-54", "55-81")])):
        rings = [p[0][:-1] for i in record_ids for p in atlas.get(i)["geometry"]["value"]["coordinates"]]
        for ring in rings:  # each square's middle, in the flat map the pole allows
            flat = [(math.radians(90 + lat) * 6371008.8, math.radians(lon)) for lon, lat in ring]
            published.append((sum(r * math.sin(a) for r, a in flat) / 4,
                              sum(r * math.cos(a) for r, a in flat) / 4))
        assert len(layers[ident]["geom"]["positions"]) == len(rings)
        drawn += layers[ident]["geom"]["positions"]
    assert len(drawn) == 248  # 78 and 8 strings, 162 tanks
    worst = max(abs(math.dist(drawn[i], drawn[j]) - math.dist(published[i], published[j]))
                for i in range(248) for j in range(i))
    assert worst < 0.1
    assert [sum(axis) / 248 for axis in zip(*drawn)] == pytest.approx([0, 0], abs=0.05)
    assert layers["deepcore-veto-cap"]["geom"]["positions"] == layers["deepcore"]["geom"]["positions"]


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
    assert "28 blocks, 15.6 m wide, 15.6 m tall and 59.9 m long" in out["text"]
    assert "The parts:" in out["text"] and "From the inside out" not in out["text"]
    labels = [f["label"] for row in out["layers"] if row["id"] == "blocks" for f in row["facts"]]
    assert "Spacing" in labels and "Spacing between planes" not in labels


def test_a_stack_is_said_in_the_counts_own_words(atlas):
    """ALICE's trigger is 2 stations of two planes each: not "2 planes"."""
    out = models.resolve(atlas.models["alice"], atlas.get("detector:alice"), atlas.get)
    assert "2 stations, " in out["text"] and "2 planes" not in out["text"]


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


def test_layered_set_in_js_matches_data(atlas):
    """model-rows.js names the layered detectors without fetching anything: it must agree."""
    text = (ROOT / "static" / "atlas" / "js" / "views" / "model-rows.js").read_text(encoding="utf-8")
    listed = re.findall(r"'([a-z0-9-]+)'", re.search(r"export const LAYERED = \[(.*?)\];", text, re.S).group(1))
    layered = sorted(slug for slug, record in atlas.models.items() if record.get("level") == "layered")
    assert sorted(listed) == layered
    assert len(listed) == len(set(listed)) == len(FLAGSHIP_MODELS) == 24


def test_the_loader_offers_no_model_page_for_a_file_that_is_not_a_detector(atlas):
    """data/atlas/models/ also holds the figures of the things to do: `getModel` refuses each by name."""
    text = (ROOT / "static" / "atlas" / "js" / "loader.js").read_text(encoding="utf-8")
    guard = text.split("export async function getModel(slug)")[1].split(".includes(slug)")[0]
    refused = set(re.findall(r"'([a-z0-9-]+)'", guard)) - {"index"}
    others = {slug for slug, record in atlas.models.items()
              if record.get("type") != "detector_model" and not slug.startswith("fire-")}
    assert refused == others and "slug.startsWith('fire-')" in text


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


# ------------------------------------------------------------ detector units (decision 33)

def test_units_that_are_not_light_sensors_have_their_own_role(atlas, context):
    rec = surface_record(role="detector_units")
    assert [f for f in findings(atlas, context, rec) if f[2] == "error"] == []
    out = built(atlas, rec)
    assert "Array (detector units): 61 stations on the ground, 750 m apart." in out["text"]


# ------------------------------------------------------------ heights above the floor (decision 34)

def floor_record(**changes):
    rec = record()
    rec.pop("envelope")
    rec.pop("field")
    rec.pop("muon_loss")
    rec.update(template="string-array", level="shell")
    dims = {"strings": count(12), "floor_depth": q(2475), "height_first": q(100), "height_last": q(450),
            "spacing": q(60), "units_per_string": count(25)}
    dims.update(changes)
    rec["layers"] = [layer("lines", "string_array", {k: v for k, v in dims.items() if v is not None},
                           "photodetectors")]
    return rec


def test_strings_measured_from_the_floor_are_placed_below_the_surface(atlas, context):
    rec = floor_record()
    assert [f for f in findings(atlas, context, rec) if f[2] == "error"] == []
    out = built(atlas, rec)
    row = out["layers"][0]
    assert (row["geom"]["y0"], row["geom"]["y1"]) == (-2375, -2025)
    assert row["drawn_note"].startswith(models.NOTE_FLOOR)
    assert [f["label"] for f in row["facts"]][1:4] == [
        "Depth of the floor", "Lowest, above the floor", "Highest, above the floor"]
    assert out["size_text"] == "12 strings, 2.02 km to 2.38 km deep"
    assert "12 strings from 2.02 km to 2.38 km below the surface" in out["text"]
    # an approximate floor makes both depths approximate, a height only its own
    rough = built(atlas, floor_record(floor_depth=q(2475, approx=True)))
    assert "from about 2.02 km to about 2.38 km" in rough["text"]
    rough = built(atlas, floor_record(height_first=q(100, approx=True)))
    assert "from 2.02 km to about 2.38 km" in rough["text"]


@pytest.mark.parametrize("rule, changes", [
    ("model-shape", {"depth_top": q(2025)}),                        # both forms
    ("model-shape", {"height_last": None}),
    ("model-shape", {"floor_depth": None}),
    ("model-order", {"height_first": q(450), "height_last": q(100)}),
    ("model-order", {"height_last": q(2475)}),                      # up to the surface
    ("model-dimension", {"height_first": q(-5)}),
])
def test_floor_rules(atlas, context, rule, changes):
    errors = [f[0] for f in findings(atlas, context, floor_record(**changes)) if f[2] == "error"]
    assert errors and set(errors) == {rule}


# ------------------------------------------------------------ honest words (decision 35)

def test_inside_is_said_only_of_an_inside_size(atlas):
    rec = record()
    rec.pop("envelope")
    rec.pop("field")
    rec["level"] = "shell"
    rec["layers"] = [
        layer("given-inside", "vessel", {"d_in": q(10), "length": q(20)}, "cryostat", form="cylinder"),
        layer("given-outside", "vessel", {"d_out": q(30), "length": q(40)}, "veto", form="cylinder"),
        layer("walled", "vessel", {"r_out": q(25), "length": q(45), "wall": q(1)}, "veto", form="cylinder"),
        layer("ball-inside", "vessel", {"d_in": q(12)}, "support", form="sphere"),
        layer("ball-outside", "vessel", {"d_out": q(14)}, "support", form="sphere"),
    ]
    text = built(atlas, rec)["text"]
    assert "Given-inside (cryostat or vessel): 10 m across and 20 m long." in text
    assert "Given-outside (veto): 30 m across and 40 m long." in text
    assert "Walled (veto): 45 m long inside and 50 m across." in text
    assert "Ball-inside (support structure): a sphere 12 m across." in text
    assert "Ball-outside (support structure): a sphere 14 m across." in text


def test_inside_needs_a_sourced_wall_and_a_host_is_named_mid_sentence(atlas):
    """DECISIONS 38, and "of them on the inner detector water", not "on the Inner"."""
    rec = record()
    rec.pop("envelope")
    rec.pop("field")
    rec["level"] = "shell"
    rec["configuration"] = {**rec["configuration"], "text": "As designed in 2020."}
    host = layer("bare", "vessel", {"d_in": q(12)}, "support", form="sphere")
    host["name"] = "Inner steel frame"
    rec["layers"] = [
        host,
        layer("walled", "vessel", {"d_in": q(20), "wall": q(1)}, "cryostat", form="sphere"),
        layer("eyes", "surface_units", {"on": "bare", "count": count(100), "unit_d": q(20, "cm")}, "photodetectors"),
    ]
    out = built(atlas, rec)
    assert "(support structure): a sphere 12 m across." in out["text"]
    assert "Walled (cryostat or vessel): a sphere 20 m across inside." in out["text"]
    assert "100 of them on the inner steel frame." in out["text"]
    assert ": 20 m long, 20 m across. Which version: As designed in 2020. From the inside out:" in out["text"]
    labels = {row["id"]: [f["label"] for f in row["facts"]] for row in out["layers"]}
    assert labels["bare"][0] == "Diameter" and labels["walled"][0] == "Inner diameter"


def test_about_is_kept_for_approximate_quantities(atlas):
    """OPAL: "about 15 m" must not read "12 m"."""
    rec = record()
    for key in ("d_out", "length"):
        rec["envelope"]["dims"][key] = q(15, approx=True)
    out = built(atlas, rec)
    assert out["size_text"] == "about 15 m long, about 15 m across"
    assert "7 parts" not in out["text"] and ": about 15 m long, about 15 m across." in out["text"]
    rec["envelope"]["dims"]["d_out"] = q(15)
    assert built(atlas, rec)["size_text"] == "about 15 m long, 15 m across"
    # parts, one dimension at a time
    rec["layers"][0]["dims"] = {"r_in": q(20, "cm", approx=True), "r_out": q(1.1), "length": q(5.8)}
    rec["layers"][1]["dims"] = {"r_in": q(1.29), "r_out": q(1.77, approx=True), "half_length": q(3, approx=True)}
    text = built(atlas, rec)["text"]
    assert "Tracker (tracker): about 20 cm to 1.1 m from the beam line." in text
    assert "Ecal (electromagnetic calorimeter): 1.29 m to about 1.77 m from the beam line." in text


def test_about_in_the_size_of_a_model_without_an_envelope(atlas):
    """The overall size is "about" only along an axis whose end is set by an approximate number."""
    rec = record()
    rec.pop("envelope")
    rec.pop("field")
    rec.update(level="shell")
    rec["layers"] = [layer("big", "box", {"width": q(4), "height": q(3), "length": q(20, approx=True)}),
                     layer("small", "box", {"width": q(2, approx=True), "height": q(1), "length": q(5)})]
    assert built(atlas, rec)["size_text"] == "about 20 m long, 4 m wide, 3 m tall"
    assert "4 m wide, 3 m tall and about 20 m long" in built(atlas, rec)["text"]


def surface_record(role="veto", positions=None, **dims):
    rec = record()
    rec.pop("envelope")
    rec.pop("field")
    rec.pop("muon_loss")
    rec.update(template="surface-array", level="shell")
    extra = {k: dims.pop(k) for k in ("grid", "unit_word") if k in dims}
    if positions:
        extra["positions_from"] = positions
    values = {"units": count(61), "spacing": q(750), **dims}
    rec["layers"] = [layer("array", "surface_array", values, role, **extra)]
    return rec


def test_a_surface_array_says_and_draws_its_grid(atlas, context):
    plain, square, triangular = (built(atlas, surface_record(**extra))["layers"][0]
                                 for extra in ({}, {"grid": "square"}, {"grid": "triangular"}))
    assert "grid" not in plain["geom"] and plain["drawn_note"].startswith(models.NOTE_ARRAY)
    assert "drawn as a regular square grid." in square["drawn_note"]
    assert "drawn as a regular triangular grid." in triangular["drawn_note"]
    assert "61 stations on the ground, 750 m apart on a square grid." in \
        built(atlas, surface_record(grid="square"))["text"]
    points = models.square_grid(61, 750)
    assert len(set(points)) == 61 and points[0] == (0, 0)
    assert points[1:5] == [(750, 0), (0, 750), (-750, 0), (0, -750)]
    assert models.geom_bounds(square["geom"]) != models.geom_bounds(triangular["geom"])
    for rec in (surface_record(grid="hexagonal"),
                surface_record(grid="square", positions=["geometry:icetop-tanks-stations-01-27"],
                               units=count(54))):
        assert [f[0] for f in findings(atlas, context, rec) if f[2] == "error"] == ["model-shape"]


@needs_node
def test_the_square_grid_is_the_same_in_both_languages(atlas):
    bundle = built(atlas, surface_record(grid="square", units=count(200)))
    geom = bundle["layers"][0]["geom"]
    got = node("""const g = input.layers[0].geom;
console.log(JSON.stringify({ grid: S.squareGrid(200, 750), bounds: S.geomBounds(g),
  stands: S.solidsOf(g).instances.offsets.map((p) => [p[0], p[2]]) }));""", bundle)
    ours = [v for p in models.square_grid(200, 750) for v in p]
    for theirs in (got["grid"], got["stands"]):
        assert [v for p in theirs for v in p] == pytest.approx(ours)
    low, high = models.geom_bounds(geom)
    assert got["bounds"]["min"] == pytest.approx(low) and got["bounds"]["max"] == pytest.approx(high)


# ------------------------------------------------------------ IceTop's tanks (decision 31)

def test_icetop_is_162_tanks_in_81_stations_where_they_are(atlas):
    out = models.resolve(atlas.models["icecube"], atlas.get("detector:icecube"), atlas.get)
    row = {r["id"]: r for r in out["layers"]}["icetop"]
    assert row["role"] == "detector_units"
    assert len(row["geom"]["positions"]) == 162 == row["geom"]["count"]
    nearest = [min(math.dist(p, r) for j, r in enumerate(row["geom"]["positions"]) if j != i)
               for i, p in enumerate(row["geom"]["positions"])]
    assert 8 < min(nearest) and max(nearest) < 12  # each tank's twin, about 10 m away
    assert row["drawn_note"].startswith(models.NOTE_POSITIONS)
    assert "162 tanks in 81 stations on the ground, the stations about 125 m apart." in out["text"]
    facts = {f["label"]: f["quantity"] for f in row["facts"]}
    for label, value in (("Number", 162), ("Stations", 81)):
        assert facts[label]["value"] == value and facts[label]["sources"] and facts[label]["quote"]


@pytest.mark.parametrize("rule, changes", [
    ("model-shape", {}),                                     # stations without positions
    ("model-shape", {"unit_word": None}),
    ("model-shape", {"unit_word": "One Tank", "positions": True}),
    ("model-order", {"stations": count(163), "positions": True}),
])
def test_station_rules(atlas, context, rule, changes):
    given = {"units": count(162), "stations": count(81), "unit_word": "tanks", **changes}
    if given.pop("positions", False):
        given["positions"] = [f"geometry:icetop-tanks-stations-{n}" for n in ("01-27", "28-54", "55-81")]
    rec = surface_record(**{k: v for k, v in given.items() if v is not None})
    assert [f[0] for f in findings(atlas, context, rec) if f[2] == "error"] == [rule]


@needs_node
def test_a_surface_array_of_tanks_says_tanks(atlas):
    rec = surface_record(positions=[f"geometry:icetop-tanks-stations-{n}" for n in ("01-27", "28-54", "55-81")],
                         units=count(162), stations=count(81), unit_word="tanks")
    bundle = models.resolve(rec, atlas.get("detector:cms"), atlas.get)
    assert bundle["size_text"] == "162 tanks in 81 stations, 750 m apart"
    got = node("console.log(JSON.stringify(F.flatSvg(input, {}).svg));", bundle)
    assert "Tanks are marked larger than they are." in got and "Stations are marked" not in got


def test_a_stack_with_a_spacing_is_said_as_long_as_all_its_spacings(atlas):
    """Eight blocks 2.136 m apart are 17.1 m, not the 15.6 m the thin slabs drawn for them span."""
    nova = models.resolve(atlas.models["nova-near-detector"], atlas.get("detector:nova-near-detector"))
    assert nova["size_text"] == "17.1 m long, 4.2 m across"
    assert "17.1 m long" in nova["text"] and "15.6" not in nova["text"]


# ------------------------------------------------ sheets, open frames, groups, size notes

def test_a_sheet_is_placed_but_its_depth_is_never_said(atlas, context):
    rec = record()
    rec.pop("envelope")
    rec.pop("field")
    rec.pop("muon_loss")
    rec["template"] = "forward-spectrometer"
    rec["layers"] = [layer("chambers", "box", {"width": q(9.6), "height": q(8)}, "muon_system",
                           sheet=True, at={"z": q(15)}),
                     layer("frame", "box", {"width": q(11), "height": q(8), "length": q(2)}, "magnet",
                           opening_not_drawn=True, at={"z": q(5)})]
    assert [f for f in findings(atlas, context, rec) if f[2] == "error"] == []
    out = built(atlas, rec)
    sheet, frame = out["layers"]
    assert sheet["geom"]["sheet"] and sheet["drawn_note"].startswith(models.NOTE_SHEET)
    assert [f["label"] for f in sheet["facts"]][:2] == ["Width", "Height"]
    assert "9.6 m wide and 8 m tall." in out["text"]
    assert frame["geom"]["open"] and frame["drawn_note"] == models.NOTE_OPEN
    rec["layers"][0]["dims"]["length"] = q(5, "mm")
    assert [f for f in findings(atlas, context, rec) if f[2] == "error"]


def test_a_forward_spectrometer_is_not_measured_against_an_uncentred_length(atlas, context):
    rec = record()
    rec.pop("field")
    rec.pop("muon_loss")
    rec["envelope"] = {"shape": "box", "dims": {"width": q(10), "height": q(10), "length": q(20)}}
    rec["layers"] = [layer(name, "box", {"width": q(8), "height": q(8), "length": q(1)}, at={"z": q(z)})
                    for name, z in (("near", 3), ("far", 18))]
    errors = lambda: [f for f in findings(atlas, context, rec) if f[2] == "error"]  # noqa: E731
    assert errors()
    rec["template"] = "forward-spectrometer"
    assert errors() == []


def test_the_flagships_say_no_more_than_their_papers(atlas):
    def made(slug):
        return models.resolve(atlas.models[slug], atlas.get(f"detector:{slug}"), atlas.get)

    lhcb = made("lhcb")
    assert "5 mm" not in lhcb["text"] and "size is only partly sourced" in lhcb["text"]
    katrin = made("katrin")
    note = "The whole beam line is about 70 m long."
    assert note in katrin["size_note"] and note in katrin["text"]
    assert "14 air coils (magnet): each" in katrin["text"] and "Air coil 3 of 14" not in katrin["text"]
    files = models.build_bundles(atlas)
    assert note in models.pages(files)["view/model/katrin"][1]
    assert "2 pairs of layers" in lhcb["text"]


# ------------------------------------------------ what a model draws (`draws`)

def outline_record(draws=None, role="support"):
    rec = record()
    for key in ("envelope", "field", "muon_loss"):
        rec.pop(key)
    rec.update(level="shell")
    rec["layers"] = [layer("outline", "tube", {"d_out": q(12), "length": q(20)}, role)]
    if draws:
        rec["draws"] = draws
    return rec


def described(body, data):
    script = ("import fs from 'node:fs';\n"
              f"const D = await import({json.dumps((MODEL3D / 'describe.js').as_uri())});\n"
              f"const F = await import({json.dumps((MODEL3D / 'flat.js').as_uri())});\n"
              "const input = JSON.parse(fs.readFileSync(0, 'utf8'));\n" + body)
    result = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", script],
                            input=json.dumps(data), capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def test_what_is_drawn_is_validated_bundled_and_said(atlas, context):
    assert findings(atlas, context, outline_record("whole")) == []
    assert [f[:2] for f in findings(atlas, context, outline_record("everything"))] == [("model-type", "/draws")]
    plain, said = built(atlas, outline_record()), built(atlas, outline_record("outer_structure"))
    assert "draws" not in plain and "What is drawn" not in plain["text"]
    assert said["draws"] == "outer_structure"
    assert "What is drawn: the detector's outermost structure." in said["text"]
    assert said["layers"][0]["role_words"] == "Outermost structure"
    assert "(outermost structure)" in said["text"] and "support structure" not in said["text"]
    # Only a lone support layer that is the whole outline changes its role's words.
    for draws, role in (("main_volume", "support"), ("part", "support"), ("whole", "target_volume")):
        assert "role_words" not in built(atlas, outline_record(draws, role))["layers"][0]
    saved, atlas.models = atlas.models, {"cms": outline_record("whole")}
    try:
        files = models.build_bundles(atlas)
    finally:
        atlas.models = saved
    assert files["models/index.json"]["models"]["cms"]["draws"] == "whole"
    assert "The whole detector's outline." in models.pages(files)["view/model/cms"][1]


@needs_node
def test_the_viewer_says_what_is_drawn(atlas):
    assert tuple(models.DRAWS_WORDS) == schema.MODEL_DRAWS
    bundle = built(atlas, outline_record("whole"))
    got = described("""console.log(JSON.stringify({
  draws: Object.fromEntries(Object.entries(D.DRAWS).map(([k, v]) => [k, v.words])),
  subtitle: D.modelSubtitle(input), legend: D.legendRoles(input.layers).map((r) => r.label),
  row: D.rowDetail(input.layers[0]), svg: F.flatSvg(input).svg }));""", bundle)
    assert got["draws"] == models.DRAWS_WORDS
    assert got["subtitle"] == "The whole detector's outline: 20 m long, 12 m across. 1 part, 1 with sourced sizes."
    assert got["legend"] == ["Whole detector's outline"]
    assert got["row"].startswith("Whole detector's outline · ")
    assert "Support structure" not in got["svg"] and ">Whole detector&apos;s outline<" not in got["svg"]
    assert "Whole detector's outline</text>" in got["svg"]


# ------------------------------------------------ "Diameter" unless inner or outer is known

def test_a_lone_diameter_is_not_called_outer(atlas):
    def labels(dims, shape="tube", **extra):
        rec = outline_record()
        rec["layers"] = [layer("outline", shape, dims, "magnet", **extra)]
        return [f["label"] for f in built(atlas, rec)["layers"][0]["facts"]]

    assert labels({"d_out": q(90, "mm"), "length": q(10)}) == ["Diameter", "Length"]
    assert labels({"r_out": q(1), "length": q(10)}) == ["Radius", "Length"]
    for inner in ({"d_in": q(1)}, {"r_in": q(0.5)}):
        assert "Outer diameter" in labels({"d_out": q(2), "length": q(10), **inner})
    sphere = labels({"d_out": q(12)}, "sphere")
    assert sphere == ["Diameter"]
    envelope = built(atlas, record())["envelope"]["facts"]
    assert [f["label"] for f in envelope] == ["Diameter", "Length"]


# ------------------------------------------------ "inside" needs a sourced wall (item 38)

def walled_vessel(row):
    """A vessel with a sourced wall, read from the built facts and not from the code under test."""
    return bool(row["geom"].get("closed")) and bool({f["label"] for f in row["facts"]}
                                                    & {"Wall thickness", "Thickness"})


def test_no_built_model_says_inside_without_a_sourced_wall(atlas):
    """Over every shipped model: the generated words and the fact labels that the viewer reads
    as "inside" (a list of parts names an inner size in full: "6.3 m inner diameter")."""
    said = 0
    for slug, rec in sorted(atlas.models.items()):
        if rec.get("type") != "detector_model":  # the shaft ride, the zoom and the ride: lengths only
            continue
        out = models.resolve(rec, atlas.get(f"detector:{slug}"), atlas.get)
        by_id = {row["id"]: row for row in out["layers"]}
        for row in out["layers"]:
            labels = {f["label"] for f in row["facts"]}
            walled = walled_vessel(row)
            if not row["ghost"] and not row.get("group"):
                if re.search(r"\binside\b", models._layer_words(row, by_id, out["template"])):
                    said += 1
                    assert walled, (slug, row["id"])
            if labels & {"Inner diameter", "Inner radius"} and not row["ghost"] and not walled:
                # A hollow tube: its wall is the difference of two sourced sizes.
                assert not row["geom"].get("closed") and labels & {
                    "Outer diameter", "Outer radius", "Thickness", "Wall thickness"}, (slug, row["id"])
        if re.search(r"\binside\b", out["size_text"]):
            assert any(walled_vessel(row) for row in out["layers"]), slug
    assert said >= 5


# ------------------------------------------------ feet (item 40)

def test_feet_are_kept_as_printed_and_drawn_in_metres(atlas, context):
    rec = outline_record()
    rec["layers"] = [layer("tank", "tube", {"d_out": q(18, "ft"), "length": q(25, "ft")}, "shielding")]
    assert findings(atlas, context, rec) == []
    out = built(atlas, rec)
    geom = out["layers"][0]["geom"]
    assert (geom["r1"], geom["z1"] - geom["z0"]) == (pytest.approx(9 * 0.3048), pytest.approx(25 * 0.3048))
    assert out["size_text"] == "7.62 m long, 5.49 m across"
    assert [f["quantity"]["display"] for f in out["layers"][0]["facts"]] == ["18 ft", "25 ft"]
    assert [f["quantity"]["unit"] for f in out["layers"][0]["facts"]] == ["ft", "ft"]


# ------------------------------------------------ unit words

def test_unit_words_are_free_and_singular_when_one(atlas, context):
    def said(**dims):
        rec = surface_record(**dims)
        assert not [f for f in findings(atlas, context, rec) if f[2] == "error"]
        out = built(atlas, rec)
        return out["size_text"], out["text"]

    size, text = said(units=count(4), unit_word="optical detectors")
    assert size == "4 optical detectors, 750 m apart"
    assert "4 optical detectors on the ground, 750 m apart." in text
    for word, one in (("telescopes", "1 telescope"), ("eyes", "1 eye"),
                      ("optical detectors", "1 optical detector"), ("batteries", "1 battery")):
        rec = surface_record(units=count(1), unit_word=word)
        del rec["layers"][0]["dims"]["spacing"]
        assert not [f for f in findings(atlas, context, rec) if f[2] == "error"]
        out = built(atlas, rec)
        assert out["size_text"] == one and f"{one} on the ground." in out["text"]
        assert out["layers"][0]["drawn_note"].startswith(models.NOTE_LONE)
    for word in ("Telescopes", "telescope", "2 eyes"):
        rec = surface_record(unit_word=word)
        assert [f[0] for f in findings(atlas, context, rec) if f[2] == "error"] == ["model-shape"], word


def test_named_units_at_published_places_say_a_printed_range_or_no_average(atlas):
    def made(slug, **spacing):
        rec = copy.deepcopy(atlas.models[slug])
        rec["layers"][0]["dims"]["spacing"] = {**q(102), **spacing} if spacing else rec["layers"][0]["dims"]["spacing"]
        return models.resolve(rec, atlas.get(f"detector:{slug}"), atlas.get)["size_text"]

    assert made("veritas") == "4 telescopes, 81 to 127 m apart"
    assert made("veritas", approx=True, display="102 m") == "4 telescopes"
    assert made("magic") == "2 telescopes, 85 m apart"


def test_sensors_on_strings_take_a_unit_word(atlas, context):
    rec = atlas.models["ara"]
    worded = copy.deepcopy(rec)
    worded["layers"][0]["unit_word"] = "antennas"
    plain, out = (models.resolve(r, atlas.get("detector:ara"), atlas.get) for r in (rec, worded))
    assert "antennas on each" not in plain["text"] and "4 antennas on each." in out["text"]
    assert "Antennas per string" in [f["label"] for f in out["layers"][0]["facts"]]


@needs_node
def test_the_flat_drawing_uses_the_unit_word(atlas):
    bundle = models.resolve(atlas.models["tunka-133"], atlas.get("detector:tunka-133"), atlas.get)
    got = described("console.log(JSON.stringify([F.flatSvg(input, {}).svg, D.enlargedNote('telescopes', true)]));",
                    bundle)
    assert "Optical detectors are marked larger than they are." in got[0]
    assert got[1] == "The telescope is marked larger than it is."


# ------------------------------------------------ one unit, two units

def test_one_unit_needs_no_spacing_and_two_stand_about_the_middle(atlas, context):
    rec = surface_record(units=count(1), unit_d=q(10))
    del rec["layers"][0]["dims"]["spacing"]
    assert not [f for f in findings(atlas, context, rec) if f[2] == "error"]
    out = built(atlas, rec)
    assert out["size_text"] == "1 station, 10 m across"
    assert models.geom_bounds(out["layers"][0]["geom"])[0][::2] == [-5, -5]
    rec["layers"][0]["dims"]["units"] = count(2)
    assert [f[0] for f in findings(atlas, context, rec) if f[2] == "error"] == ["model-shape"]
    for grid in (models.hex_grid, models.square_grid):
        assert grid(2, 100) == [(0, -50), (0, 50)]
    for grid in ({}, {"grid": "square"}):
        low, high = models.geom_bounds(built(atlas, surface_record(units=count(2), **grid))["layers"][0]["geom"])
        assert [low[i] + high[i] for i in (0, 2)] == [0, 0]


@needs_node
def test_the_flat_drawing_shows_both_of_two_units(atlas):
    grid = built(atlas, surface_record(units=count(2), unit_d=q(100)))
    across = copy.deepcopy(grid)  # two published places that differ mostly across x
    across["layers"][0]["geom"]["positions"] = [[-375, 0], [375, 0]]
    across["bounds"] = {"min": [-425, 0, -51], "max": [425, 34, 51]}
    got = described("""console.log(JSON.stringify(input.map((b) => new Set(
  F.flatSvg(b).svg.match(/<g data-layer="array">.*?<\\/g>/)[0].match(/M[\\d.]+ /g)).size)));""",
                    [grid, across])
    assert got == [2, 2]


@needs_node
def test_two_units_are_drawn_the_same_in_both_languages():
    got = node("console.log(JSON.stringify([S.hexGrid(2, 100), S.squareGrid(2, 100)]));", None)
    assert got == [[[0, -50], [0, 50]]] * 2


def test_every_telescope_array_is_said_in_telescopes(atlas):
    for slug, rec in atlas.models.items():
        for row in rec.get("layers", []):
            if row["shape"] == "surface_array" and "telescope" in row["name"].lower():
                assert row.get("unit_word") == "telescopes", (slug, row["name"])


# ------------------------------------------------ small models beside a person

@pytest.mark.parametrize("width, tall, words", [
    (0.03, 0.03, "is small enough to hold in one hand"), (0.2, 0.1, "is small enough to hold in two hands"),
    (2, 0.2, "stands lower than a 1.8 m person's knee"), (0.5, 0.5, "comes up to about a 1.8 m person's knee"),
    (0.8, 0.8, "comes up to about a 1.8 m person's thigh"), (1, 1, "comes up to about a 1.8 m person's waist"),
    (1.3, 1.3, "comes up to about a 1.8 m person's chest"), (1.8, 1.8, "is about as tall as a 1.8 m person"),
    (2.4, 2.4, "is a little taller than a 1.8 m person"),
])
def test_a_small_model_is_compared_truthfully(atlas, width, tall, words):
    rec = outline_record()
    rec["layers"] = [layer("small", "box", {"width": q(width), "height": q(tall), "length": q(width)}, "support")]
    assert built(atlas, rec)["text"].endswith(f"The whole model {words}.")


@pytest.mark.parametrize("tall, share", [(2.7, "two thirds"), (3.0, "two thirds"), (3.2, "half")])
def test_the_share_of_the_way_up_is_close_to_the_truth(atlas, tall, share):
    rec = outline_record()
    rec["layers"] = [layer("small", "box", {"width": q(2), "height": q(tall), "length": q(2)}, "support")]
    assert built(atlas, rec)["text"].endswith(f"A 1.8 m person would reach about {share} of the way up.")


def test_a_large_model_keeps_its_share_of_the_way_up(atlas):
    rec = outline_record()  # 12 m across
    assert built(atlas, rec)["text"].endswith("A 1.8 m person would reach about one seventh of the way up.")


# ------------------------------------------------ gallery headings

def test_no_gallery_heading_claims_a_material_that_its_group_does_not_hold(atlas):
    """The "xenon-cylinder" shape also draws crystals and cavities (HAYSTAC, EDELWEISS)."""
    source = (ROOT / "static" / "atlas" / "js" / "views" / "models-list.js").read_text(encoding="utf-8")
    table = source[source.index("export const TEMPLATE_WORDS"):]
    words = dict(re.findall(r"'([a-z-]+)': '([^']+)'", table[:table.index("};")]))
    assert set(words) == set(schema.MODEL_TEMPLATES)
    drawn = {slug for slug, rec in atlas.models.items() if rec.get("template") == "xenon-cylinder"}
    assert {"haystac", "edelweiss", "cuoricino-detector"} <= drawn
    assert "xenon" not in words["xenon-cylinder"].lower()


def test_the_icetop_outline_takes_the_icecube_layer_and_counter_arrays_are_not_light_sensors(atlas):
    def row(slug, ident):
        return next(l for l in atlas.models[slug]["layers"] if l["id"] == ident)

    shell, inside = row("icetop", "stations"), row("icecube", "icetop")
    assert {k: v for k, v in shell.items() if k != "id"} == {k: v for k, v in inside.items() if k != "id"}
    out = models.resolve(atlas.models["icetop"], atlas.get("detector:icetop"), atlas.get)
    assert out["size_text"] == "162 tanks in 81 stations, about 125 m apart"
    assert row("lhaaso", "stations")["role"] == "detector_units"
    assert "outline is drawn" not in json.dumps(atlas.models["alice"])


# ------------------------------------------------ placed from another part's face (item 42)

def test_a_part_is_placed_above_another_parts_floor(atlas, context):
    def rec(**at):
        out = outline_record()
        pool = layer("pool", "vessel", {"d_in": q(10), "length": q(8), "wall": q(1)}, "veto",
                     form="cylinder", axis="y")
        top = layer("top", "box", {"width": q(4), "height": q(2), "length": q(4)}, "veto",
                    at=at or {"y": {"from_face": "pool.y0", "plus": q(9)}},
                    beyond_envelope="Above the pool.")
        out["layers"] = [top, pool]  # the part named may come later in the file
        return out

    assert findings(atlas, context, rec()) == []
    top, pool = built(atlas, rec())["layers"]
    low = models.geom_bounds(top["geom"])[0][1]
    assert low == pytest.approx(-4 + 9)  # the inside floor of the vessel, not under its wall
    assert [(f["label"], f["quantity"]["display"]) for f in top["facts"]][-1] == (
        "Lowest point above the bottom of the Pool", "9 m")
    for at in ({"z": {"from_face": "pool.y0", "plus": q(9)}}, {"y": {"from_face": "pool.z0", "plus": q(9)}},
               {"y": {"from_face": "nothing.y0", "plus": q(9)}}, {"y": {"from_face": "top.y0", "plus": q(9)}},
               {"y": {"from_face": "pool.y0"}}):
        assert {f[0] for f in findings(atlas, context, rec(**at)) if f[2] == "error"} == {"model-bound"}, at


def test_junos_top_tracker_stands_45_m_above_the_pool_floor(atlas):
    out = models.resolve(atlas.models["juno"], atlas.get("detector:juno"), atlas.get)
    by_id = {row["id"]: row for row in out["layers"]}
    floor = by_id["water-pool"]
    inside = floor["geom"]["z0"] + floor["geom"]["r1"] - floor["geom"]["r0"]
    assert models.geom_bounds(by_id["top-tracker"]["geom"])[0][1] - inside == pytest.approx(45)
    assert "its lowest point 45 m above the bottom of the water pool." in out["text"]
    assert not [n for n in out["not_drawn"] if n["name"] == "Top Tracker"]


@pytest.mark.parametrize("slug, order", [
    ("sno", ("heavy-water", "acrylic-vessel", "support-structure", "water-cavity")),
    ("kamland", ("scintillator", "acrylic-barrier", "vessel", "outer-detector")),
])
def test_the_spheres_of_sno_and_kamland_nest(atlas, slug, order):
    """`model-overlap` compares tubes only, so the shells of these two are checked here."""
    out = models.resolve(atlas.models[slug], atlas.get(f"detector:{slug}"), atlas.get)
    shells = [row["geom"] for row in out["layers"] if row["geom"]["kind"] in ("sphere", "tube") and row["id"] != "chimney"]
    assert tuple(row["id"] for row in out["layers"] if row["geom"] in shells) == order
    for inner, outer in zip(shells, shells[1:]):
        assert inner["r1"] <= outer["r0"] + 1e-9


FLAGSHIP_MODELS = ("atlas", "cms", "alice", "lhcb", "super-kamiokande", "juno", "dune-far-detector-1", "lz",
                   "nova-far-detector", "icecube", "katrin", "pierre-auger-observatory", "sno", "kamland", "borexino",
                   "daya-bay-antineutrino-detectors",
                   "hyper-kamiokande", "xenonnt",
                   "belle-ii", "star",
                   "cdf", "d0",
                   "microboone", "aleph")


def test_hyper_k_and_xenonnt_are_nested_as_their_papers_say(atlas):
    """Both walk-in detectors are fully layered; each part stands inside the next, and
    Hyper-Kamiokande's outer water is the 1 m at the sides and 2 m above and below that
    arXiv:2101.05269 prints (the sizes come from three separate documents)."""
    for slug in ("hyper-kamiokande", "xenonnt"):
        record = atlas.models[slug]
        assert record["level"] == "layered"
        assert all("ghost_reason" not in layer for layer in record["layers"])
    hk = geoms(atlas, atlas.models["hyper-kamiokande"])
    inner, frame, tank = hk["inner-detector"], hk["support-structure"], hk["tank"]
    assert frame["r0"] == pytest.approx(inner["r1"]) and frame["z1"] - 0.6 == pytest.approx(inner["z1"])
    assert tank["r0"] - frame["r1"] == pytest.approx(1.0)
    assert 71 / 2 - frame["z1"] == pytest.approx(2.0)
    xe = geoms(atlas, atlas.models["xenonnt"])
    order = ["tpc", "tpc-wall", "inner-cryostat", "outer-cryostat", "neutron-veto", "tank"]
    for inside, outside in zip(order, order[1:]):
        assert xe[inside]["r1"] <= xe[outside]["r0"] + 1e-9, (inside, outside)
        assert xe[inside]["z1"] <= xe[outside]["z1"], (inside, outside)


def _shells(atlas) -> dict:
    """Every model that is not layered (the flagships and the walk-ins built to their standard are)."""
    return {slug: record for slug, record in atlas.models.items()
            if record["type"] == "detector_model" and record["level"] != "layered"}


def _quotes(node, detector):
    """Every quote a model rests on: its own, and those of the detector specs it reads."""
    if isinstance(node, dict):
        if "from_spec" in node:
            yield detector["specs"][node["from_spec"]].get("quote", "")
        if node.get("quote"):
            yield node["quote"]
        node = list(node.values())
    if isinstance(node, list):
        for item in node:
            yield from _quotes(item, detector)


def test_flagships_and_shell_count(atlas):
    """The twelve flagships and the twelve later walk-ins are layered; every other
    model says what it draws, and at least 100 draw the whole detector, its outermost structure or its main sensitive volume. A
    shell of one part is not counted (DECISIONS 27)."""
    assert [atlas.models[slug]["level"] for slug in FLAGSHIP_MODELS] == ["layered"] * len(FLAGSHIP_MODELS)
    shells = _shells(atlas)
    assert sorted(slug for slug, record in shells.items() if record.get("draws") not in schema.MODEL_DRAWS) == []
    # only a shell whose quotes the quote checker found counts (BUILD_PLAN correction 44)
    # or the reviewer signed it off
    report = json.loads((ROOT / "tests" / "fixtures" / "atlas_shell_quote_check.json").read_text())
    checked = [slug for slug, record in shells.items()
               if slug in report["signed_off"] or {hashlib.sha1(quote.encode()).hexdigest()[:12]
                   for quote in _quotes(record, atlas.get(f"detector:{slug}"))} <= set(report["verified"].get(slug, ()))]
    parts = [slug for slug in checked if shells[slug]["draws"] == "part"]
    counted = len(checked) - len(parts)
    said = f"{counted} shells count, {len(parts)} draw one part only, {len(shells) - len(checked)} unchecked"
    print(said)
    assert counted >= 100, said


def test_a_shell_of_one_part_says_it_is_not_the_whole_detector(atlas):
    """The words a reader meets first under "Which version" name the part and say so."""
    said = {slug: record["configuration"]["text"] for slug, record in _shells(atlas).items()
            if record["draws"] == "part"}
    assert said
    assert sorted(slug for slug, text in said.items()
                  if not re.match(r"One [^.:]*, not the whole (detector|apparatus):", text)) == []


@needs_node
def test_the_note_under_a_3d_drawing_names_the_marked_units():
    got = described("""console.log(JSON.stringify([
      D.enlargedWords([{unit: 'telescopes', count: 4}, {unit: 'telescopes', count: 1}]),
      D.enlargedWords([{unit: 'eyes', count: 2}]),
      D.enlargedWords([{unit: 'telescopes', count: 1}]),
      D.enlargedWords([{unit: 'tanks', count: 162}, {unit: 'stations', count: 9}]),
      D.enlargedWords([])]));""", None)
    assert got == ["Telescopes are marked larger than they are.", "Eyes are marked larger than they are.",
                   "The telescope is marked larger than it is.",
                   "Tanks are marked larger than they are. Stations are marked larger than they are.", ""]
    for view in ("model.js", "room.js"):
        source = (ROOT / "static" / "atlas" / "js" / "views" / view).read_text(encoding="utf-8")
        assert "enlargedWords(event.marked)" in source and "WORDS.enlargedNote" not in source, view


def test_a_sensor_thinner_than_a_millimetre_keeps_its_printed_thickness():
    folder = Path(__file__).resolve().parent.parent / 'data' / 'atlas'
    record, detector = (json.loads((folder / kind / 'sensei.json').read_text(encoding='utf-8'))
                        for kind in ('models', 'detectors'))
    built = models.resolve(record, detector)
    assert built['size_text'] == '0.675 mm long, 9.22 cm wide, 1.33 cm tall'


def test_a_bottle_a_fifth_taller_than_wide_gets_all_three_sizes(atlas):
    """SIMPLE's bottle is 10 cm by 10 cm and 12 cm tall: its height is not "12 cm across"."""
    out = models.resolve(atlas.models["simple"], atlas.get("detector:simple"), atlas.get)
    assert out["size_text"] == "10 cm long, 10 cm wide, 12 cm tall"
