"""The parts of the 3D stage that need no browser (static/atlas/js/model3d/), under Node.

  * figures.js: typical sizes, a row by size on the floor, never inside the detector.
  * scene.js: which containers are drawn see-through (DECISIONS 23).

The stage itself is tested in the browser: tests/browser_atlas_stage.cjs.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

MODEL3D = Path(__file__).resolve().parent.parent / "static" / "atlas" / "js" / "model3d"
NODE = shutil.which("node")

pytestmark = pytest.mark.skipif(NODE is None, reason="node is not installed")


def _node(body: str, data=None):
    script = "import fs from 'node:fs';\n" + "".join(
        f"const {name} = await import({json.dumps((MODEL3D / (module + '.js')).as_uri())});\n"
        for name, module in (("F", "figures"), ("S", "scene"))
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
def test_figures_stand_in_a_row_outside_the_detector(low, high, right):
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
    along = [p[0] * right[0] + p[2] * right[1] for p in (out["places"][n] for n in ("person", "bus", "building"))]
    assert along == sorted(along), "left to right by size on screen"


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
                "console.log(JSON.stringify([edge, ...[1, 12, 19, 21.7, 31].map((d) => S.walkYaw(d, 19.7, edge).yaw)]));",
                bundle)
    edge, start, inner, outer, turned, far = got
    assert edge == 17.45
    assert start == inner == pytest.approx(0.698, abs=0.001), "40 degrees towards the uncut side"
    assert 1.57 < outer < 2.8, "in the outer water, already looking back across the cut face"
    assert turned == far == pytest.approx(3.14159, abs=0.001), "looking back"
