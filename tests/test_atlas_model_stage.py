"""The parts of the 3D stage that need no browser (static/atlas/js/model3d/), under Node.

  * figures.js: typical sizes on the floor, never inside the detector; the person and the bus
    in a row, the building behind. figure-sizes.js: which are shown by size (DECISIONS 43).
  * scene.js: which containers are drawn see-through (DECISIONS 23).

The stage itself is tested in the browser: tests/browser_atlas_stage.cjs.
"""
from __future__ import annotations

import json
import math
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import schema

MODEL3D = Path(__file__).resolve().parent.parent / "static" / "atlas" / "js" / "model3d"
NODE = shutil.which("node")

pytestmark = pytest.mark.skipif(NODE is None, reason="node is not installed")


def _node(body: str, data=None):
    script = "import fs from 'node:fs';\n" + "".join(
        f"const {name} = await import({json.dumps((MODEL3D / (module + '.js')).as_uri())});\n"
        for name, module in (("F", "figures"), ("S", "scene"), ("Z", "figure-sizes"))
    ) + "const input = JSON.parse(fs.readFileSync(0, 'utf8'));\n" + body
    result = subprocess.run(
        [NODE, "--no-warnings", "--input-type=module", "-e", script],
        input=json.dumps(data), capture_output=True, text=True, timeout=60,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


# Footprints (x and z) from a wide, a long and a small detector, and a view from the side.
ANCHORS = [([-7, -13], [7, 13]), ([-30, -30], [30, 30]), ([-9, -33], [9, 33]), ([-0.5, -0.5], [0.5, 0.5]),
           ([-40, -2], [40, 2])]


@pytest.mark.parametrize("low, high", ANCHORS)
@pytest.mark.parametrize("right", [[0.7071, -0.7071], [0.3459, -0.9383]])
def test_figures_stand_outside_the_detector_with_the_building_behind(low, high, right):
    anchor = {"min": [low[0], -5, low[1]], "max": [high[0], 5, high[1]]}
    out = _node("console.log(JSON.stringify({places: F.placeFigures(input.anchor, -5, input.right),"
                " sizes: F.FIGURES.map((f) => [f.id, f.size])}));", {"anchor": anchor, "right": right})
    sizes = dict(out["sizes"])
    assert [i for i, _ in out["sizes"]] == ["person", "bus", "building"]
    assert sizes["person"][1] == 1.8 and sizes["bus"] == [12, 3, 2.5] and sizes["building"] == [15, 30, 15]
    boxes = {}
    for name, (x, y, z) in out["places"].items():
        assert y == -5, "every figure stands on the floor"
        w, _, d = sizes[name]
        boxes[name] = (x - w / 2, x + w / 2, z - d / 2, z + d / 2)
    apart = lambda a, b: a[1] <= b[0] or b[1] <= a[0] or a[3] <= b[2] or b[3] <= a[2]
    detector = (low[0], high[0], low[1], high[1])
    for name, box in boxes.items():
        assert apart(box, detector), f"the {name} stands inside the detector"
    person, bus, building = (out["places"][n] for n in ("person", "bus", "building"))
    across = lambda p: p[0] * right[0] + p[2] * right[1]
    away = lambda p: p[0] * right[1] - p[2] * right[0]  # away from the eye
    assert across(person) < across(bus), "left to right by size on screen"
    # the building stands behind the whole footprint, and no further right than the bus
    deep = max(away([x, 0, z]) for x in (low[0], high[0]) for z in (low[1], high[1]))
    nearest = min(away([x, 0, z]) for x in boxes["building"][:2] for z in boxes["building"][2:])
    assert nearest > deep, "behind the detector"
    assert across([(low[0] + high[0]) / 2, 0, (low[1] + high[1]) / 2]) < across(building) < across(bus)


def test_the_bus_comes_from_5_m_and_the_building_from_15():
    out = _node("console.log(JSON.stringify({"
                " at: [4.9, 5, 14.9, 15, 400].map((s) => Object.values(Z.defaultFigures(s))),"
                " presses: [3, 8, 20].map((s) => { let f = Z.defaultFigures(s); return [0, 1, 2].map(() => {"
                " const seen = [Z.figureWords(f, s), f.bus, f.building]; f = Z.nextFigures(f, s); return seen; }); }) }));")
    assert out["at"] == [[False, False], [True, False], [True, False], [True, True], [True, True]]
    small, middle, large = out["presses"]
    assert small == [["Show bus and building", False, False], ["Hide bus and building", True, True],
                     ["Show bus and building", False, False]]
    assert middle == [["Show building", True, False], ["Hide building", True, True], ["Show building", True, False]]
    assert large == [["Hide bus and building", True, True], ["Show bus and building", False, False],
                     ["Hide bus and building", True, True]]


def _layer(name, geom, ghost=False):
    return {"id": name, "geom": geom, "ghost": ghost}


def _box(half, **more):
    return {"kind": "box", "x0": -half, "x1": half, "y0": -half, "y1": half, "z0": -half, "z1": half, **more}


def _tube(r0, r1, z0, z1, **more):
    return {"kind": "tube", "axis": "z", "r0": r0, "r1": r1, "z0": z0, "z1": z1, **more}


def test_solid_containers_without_a_wall_are_seen_through():
    cases = {
        # a hall round a cryostat round its argon: the two that hold something
        "nested": [_layer("argon", _box(1)), _layer("cryostat", _box(2)), _layer("hall", _box(3))],
        # a sourced wall, a closed vessel and a bore are hollow already
        "walled": [_layer("in", _box(1)), _layer("out", _box(3, wall=0.1))],
        "vessel": [_layer("in", _tube(0, 1, -1, 1)), _layer("out", _tube(2.9, 3, -3, 3, closed=True))],
        "bored": [_layer("in", _tube(0, 1, -1, 1)), _layer("out", _tube(2, 3, -3, 3))],
        # two end discs do not hold what lies between them
        "discs": [_layer("barrel", _tube(0.5, 1, -1, 1)), _layer("ends", _tube(0, 2, 3, 4, mirror=True))],
        # sensors on the inner face of a solid volume are inside it
        "sensors": [_layer("water", _tube(0, 3, -3, 3)),
                    _layer("pmts", {"kind": "surface_units", "on": "water", "count": 20, "unit_d": 0.5})],
    }
    bundles = {name: {"layers": layers} for name, layers in cases.items()}
    got = _node("console.log(JSON.stringify(Object.fromEntries(Object.entries(input)"
                ".map(([k, b]) => [k, S.seeThroughIds(b)]))));", bundles)
    assert got == {"nested": ["cryostat", "hall"], "walled": [], "vessel": [], "bored": [],
                   "discs": [], "sensors": ["water"]}


def test_bus_and_building_step_aside_while_walking():
    out = _node("console.log(JSON.stringify(['person', 'bus', 'building'].map((id) =>"
                " [S.figureShown(id, true, false), S.figureShown(id, true, true), S.figureShown(id, false, false),"
                " S.figureShown(id, {bus: true, building: false}, false)])));")
    assert out == [[True, True, True, True], [True, False, False, True], [True, False, False, False]]


def test_the_walk_starts_turned_along_the_beam_and_ends_looking_back():
    out = _node("const y = -Math.PI / 2; console.log(JSON.stringify([S.walkYaw(y, 'along', 0),"
                " S.walkYaw(y, 'along', 1), S.walkYaw(y, 'upright', 0), S.walkYaw(y, 'up', 1)]));")
    # Yaw 0 looks towards -z, so the gaze on the ground is (-sin, -cos).
    x, z = -math.sin(out[0]), -math.cos(out[0])
    assert 35 <= math.degrees(math.atan2(z, x)) <= 45, "from +x towards +z"
    assert out[1:] == pytest.approx([math.pi / 2, -math.pi / 2, -math.pi / 2])


def test_a_forward_spectrometer_is_walked_down_its_beam():
    got = _node("console.log(JSON.stringify([0, 0.5, 1].map((f) => S.forwardWalkPoint(f, 20, 0.6))));")
    assert [p["distance"] for p in got] == [0, 12.5, 25]
    for point in got:
        assert point["eye"][2] == point["at"][2] == point["distance"]
        x, y = point["at"][:2]
        assert x > 0.325 and y > 0 and (x * x + y * y) ** 0.5 < 0.55  # past a beam hole, in the VELO


def test_a_stack_filling_another_is_drawn_as_outlines():
    def stack(name, count, half, z=30):
        return _layer(name, {"kind": "planes", "axis": "z", "count": count, "x0": -half, "x1": half,
                             "y0": -half, "y1": half, "z0": -z, "z1": z})

    cases = {"nova": [stack("planes", 400, 7.75), stack("blocks", 28, 7.8)],
             "apart": [stack("one", 40, 2, 1), stack("two", 4, 7, 30)]}
    got = _node("const G = await import(" + json.dumps((MODEL3D / "shapes.js").as_uri()) + ");\n"
                "console.log(JSON.stringify(Object.fromEntries(Object.entries(input)"
                ".map(([k, l]) => [k, G.outlineOnlyIds({layers: l})]))));", cases)
    assert got == {"nova": ["blocks"], "apart": []}


def test_open_frames_peak_fields_and_grouped_rows():
    body = ("const D = await import(" + json.dumps((MODEL3D / "describe.js").as_uri()) + ");\n"
            "console.log(JSON.stringify({through: S.seeThroughIds(input.bundle),"
            " fields: input.fields.map(D.fieldText),"
            " rows: D.listRows(input.rows).map((r) => r.group ? [r.group, r.layers.length] : r.layer.id),"
            " ghosts: input.ghosts.map(D.ghostWords),"
            " notes: D.panelNotes({drawn_note: 'Drawn see-through: open.'}, 'Again.')}));")
    got = _node(body, {
        "bundle": {"layers": [_layer("yoke", _box(3, open=True))]},
        "fields": [{"peak": True, "quantity": {"display": "3.6 T"}},
                   {"peak": False, "quantity": {"display": "2.52 T"}}],
        "rows": [{"id": "a"}, {"id": "b", "group": "g"}, {"id": "c", "group": "g"}],
        "ghosts": [{"facts": [{"label": "Width"}]}, {"facts": [{"label": "Position along z"}]}],
    })
    assert got == {"through": ["yoke"], "fields": ["up to 3.6 T", "2.52 T"], "rows": ["a", ["g", 2]],
                   "ghosts": ["Size only partly sourced.", "Size not sourced."],
                   "notes": ["Drawn see-through: open."]}


def test_a_part_that_sticks_out_by_a_hair_is_still_inside():
    """DUNE's planes are 14.102 m across in 14 m of argon; a vessel round a liquid is not in it."""
    cases = {
        "planes": [_layer("planes", _box(7.05)), _layer("argon", _box(7))],
        "too_far": [_layer("planes", _box(7.3)), _layer("argon", _box(7))],
        "wrapped": [_layer("liquid", _tube(0, 17.7, -5, 5)), _layer("acrylic", _tube(17.7, 17.82, -5, 5, closed=True))],
    }
    got = _node("console.log(JSON.stringify(Object.fromEntries(Object.entries(input)"
                ".map(([k, b]) => [k, S.seeThroughIds(b)]))));",
                {name: {"layers": layers} for name, layers in cases.items()})
    assert got == {"planes": ["planes", "argon"], "too_far": ["planes"], "wrapped": []}


def test_walking_looks_at_the_cut_faces_and_turns_back_near_the_last_inner_part():
    """Looking straight along the edge of the cut left half the frame empty."""
    bundle = {"layers": [_layer("water", _tube(0, 17, -18, 18)), _layer("frame", _tube(17, 17.45, -18, 18, closed=True)),
                         _layer("tank", _tube(19.65, 19.7, -20, 20, closed=True))]}
    got = _node("const edge = S.lastInnerEdge(input, 19.7);"
                "console.log(JSON.stringify([edge, ...[1, 12, 19, 21.7, 31].map((d) => S.walkYaw(0, 'tank', S.walkTurn(d, 19.7, edge)))]));",
                bundle)
    edge, start, inner, outer, turned, far = got
    assert edge == 17.45
    assert start == inner == pytest.approx(0.698, abs=0.001), "40 degrees towards the uncut side"
    assert 1.57 < outer < 2.8, "in the outer water, already looking back across the cut face"
    assert turned == far == pytest.approx(3.14159, abs=0.001), "looking back"


def test_arrays_start_closed_and_the_walk_leaves_away_from_the_cut():
    got = _node("console.log(JSON.stringify({"
                " cut: ['string-array', 'surface-array', 'xenon-cylinder'].map(S.cutByDefault),"
                " walk: S.walkAway(10, 1.6),"
                " notes: ['target_volume', 'cryostat'].map((role) => S.seeThroughNote({ role })) }));")
    assert got["cut"] == [False, False, True]
    x, y, z = got["walk"]["eye"]
    assert x < 0 and z < 0 and y == 1.6 and (x * x + z * z) ** 0.5 == pytest.approx(10)
    # a yaw of 0 looks along -z, and turns towards -x
    forward = (-math.sin(got["walk"]["yaw"]), -math.cos(got["walk"]["yaw"]))
    assert forward == pytest.approx((x / 10, z / 10))
    assert "wall" not in got["notes"][0] and "wall thickness is not sourced" in got["notes"][1]


def test_each_template_keeps_the_walk_its_review_settled():
    got = _node("console.log(JSON.stringify(Object.fromEntries(input.map((t) => [t, S.walkPathKind(t)]))));",
                list(schema.MODEL_TEMPLATES))
    assert got == {
        "collider-barrel": "along", "forward-spectrometer": "forward", "water-tank": "tank",
        "scintillator-sphere": "tank", "xenon-cylinder": "upright", "string-array": "up",
        "surface-array": "ground", "lar-box": "aside", "plane-stack": "aside",
        "long-spectrometer": "aside",
    }



def test_every_view_declares_whether_it_reads_the_year():
    """app.js hides the year bar for a view with readsYear: false: every view says which it
    is, and those whose module reads the year or the range say true."""
    views = MODEL3D.parent / "views"
    out = _node("const R = await import(" + json.dumps((views / "registry.js").as_uri()) + ");\n"
                "console.log(JSON.stringify(Object.fromEntries(Object.entries(R.VIEWS)"
                ".map(([name, v]) => [name, [v.readsYear, String(v.load)]]))));")
    reads = re.compile(r"timelineState|state\.(year|range)\b")
    for name, (flag, load) in out.items():
        assert isinstance(flag, bool), name
        module = re.search(r"'\./([\w-]+\.js)'", load)[1]
        assert flag == bool(reads.search((views / module).read_text(encoding="utf-8"))), name
