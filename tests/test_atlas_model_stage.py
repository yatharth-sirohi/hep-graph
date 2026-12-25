"""The parts of the 3D stage that need no browser (static/atlas/js/model3d/), under Node.

  * figures.js: typical sizes on the floor, never inside the detector; the person and the bus
    in a row, the building behind. figure-sizes.js: which are shown by size (DECISIONS 43).
  * scene.js: which containers are drawn see-through (DECISIONS 23).
  * The stage itself, run against a page and a graphics context that only count
    (tests/model_stage_stub.mjs): what destroy() gives back, the opening view of every
    built model, the units a cut leaves in a room.

What the stage draws is tested in the browser: tests/browser_atlas_stage.cjs.
"""
from __future__ import annotations

import itertools
import json
import math
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models, schema

MODEL3D = Path(__file__).resolve().parent.parent / "static" / "atlas" / "js" / "model3d"
NODE = shutil.which("node")

pytestmark = pytest.mark.skipif(NODE is None, reason="node is not installed")


def _node(body: str, data=None, timeout=60):
    script = "import fs from 'node:fs';\n" + "".join(
        f"const {name} = await import({json.dumps((MODEL3D / (module + '.js')).as_uri())});\n"
        for name, module in (("F", "figures"), ("S", "scene"), ("Z", "figure-sizes"))
    ) + "const input = JSON.parse(fs.readFileSync(0, 'utf8'));\n" + body
    result = subprocess.run(
        [NODE, "--no-warnings", "--input-type=module", "-e", script],
        input=json.dumps(data), capture_output=True, text=True, timeout=timeout,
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
    centre = across([(low[0] + high[0]) / 2, 0, (low[1] + high[1]) / 2])
    sides = sorted([high[0] - low[0], high[1] - low[1]])
    if sides[1] > 2.5 * sides[0]:  # long and thin: clear of its outline, to screen right
        outline = max(across([x, 0, z]) for x in (low[0], high[0]) for z in (low[1], high[1]))
        assert min(across([x, 0, z]) for x in boxes["building"][:2] for z in boxes["building"][2:]) > outline
    else:
        assert centre < across(building) < across(bus)


def _view(boxes, towards, aspect):
    """scene.js's fit(): the first view holding `boxes`, seen from `towards`, as a projection."""
    dot = lambda a, b: sum(x * y for x, y in zip(a, b))
    unit = lambda a: [v / math.hypot(*a) for v in a]
    back = unit(towards)
    right = unit([back[2], 0, -back[0]])
    up = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2],
          back[0] * right[1] - back[1] * right[0]]
    points = [p for low, high in boxes for p in itertools.product(*zip(low, high))]
    target = [(min(p[i] for p in points) + max(p[i] for p in points)) / 2 for i in range(3)]
    tv = math.tan(math.radians(45) / 2) * 0.9
    th = tv * aspect
    offset = lambda p: [a - b for a, b in zip(p, target)]
    for turn in range(3):
        distance = max(dot(q, back) + max(abs(dot(q, right)) / th, abs(dot(q, up)) / tv)
                       for q in map(offset, points))
        if turn < 2:
            seen = [(dot(q, right), dot(q, up), distance - dot(q, back)) for q in map(offset, points)]
            for axis, i in ((right, 0), (up, 1)):
                mid = (min(v[i] / v[2] for v in seen) + max(v[i] / v[2] for v in seen)) / 2
                target = [t + a * mid * distance for t, a in zip(target, axis)]

    def project(p):
        q = offset(p)
        depth = distance - dot(q, back)
        return dot(q, right) / depth, dot(q, up) / depth

    return lambda box: [project(p) for p in itertools.product(*zip(*box))]


def _meet(a, b):
    """Whether the convex outlines of two sets of points on the screen overlap."""
    for p, q in itertools.combinations(a + b, 2):  # every hull edge is among these
        normal = (q[1] - p[1], p[0] - q[0])
        one, two = ([x * normal[0] + y * normal[1] for x, y in pts] for pts in (a, b))
        if normal != (0, 0) and (max(one) < min(two) - 1e-12 or max(two) < min(one) - 1e-12):
            return False
    return True


# The stage's width and height in pixels, in windows of 1440 x 900, 360 x 780 and 1920 x 1080.
STAGES = [(742, 556), (326, 318), (742, 668)]


@pytest.mark.parametrize("width, height", STAGES)
def test_the_building_covers_no_part_of_katrin_in_the_first_view(width, height):
    """The source tube, 39 m up the beam line, was drawn across the foot of the building."""
    # KATRIN's box and its source tube, metres, as the model's sizes give them
    model = ([-6.32, -6.32, -43.87], [6.32, 6.32, 14.13])
    tube = ([-0.045, -0.045, -43.87], [0.045, 0.045, -33.87])
    towards = [0.9, 0.55, 0.9]  # scene.js DIRECTION
    across = math.hypot(towards[0], towards[2])
    out = _node("console.log(JSON.stringify({places: F.placeFigures(input.anchor, -6.32, input.right),"
                " sizes: F.FIGURES.map((f) => [f.id, f.size])}));",
                {"anchor": {"min": model[0], "max": model[1]},
                 "right": [towards[2] / across, -towards[0] / across]})
    figures = {}
    for name, size in out["sizes"]:
        x, y, z = out["places"][name]
        w, h, d = size
        figures[name] = ([x - w / 2, y, z - d / 2], [x + w / 2, y + h, z + d / 2])
    seen = _view([model, *figures.values()], towards, width / height)
    assert not _meet(seen(figures["building"]), seen(tube))
    assert not _meet(seen(figures["building"]), seen(model))


@pytest.mark.parametrize("right", [[0.7071, -0.7071], [0.3459, -0.9383]])
def test_a_detector_tall_enough_to_hide_the_building_has_it_clear_of_its_outline(right):
    """Super-Kamiokande is 41 m tall: a 30 m building straight behind it would not be seen."""
    low, high = [-20, -20], [20, 20]
    places = _node("console.log(JSON.stringify(F.placeFigures(input.anchor, 0, input.right)));",
                   {"anchor": {"min": [low[0], 0, low[1]], "max": [high[0], 41, high[1]]}, "right": right})
    across = lambda x, z: x * right[0] + z * right[1]
    outline = max(across(x, z) for x in (low[0], high[0]) for z in (low[1], high[1]))
    x, _, z = places["building"]
    assert min(across(x + dx, z + dz) for dx in (-7.5, 7.5) for dz in (-7.5, 7.5)) > outline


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


def test_the_slider_says_in_only_for_a_part_that_holds_the_eye():
    body = ("const D = await import(" + json.dumps((MODEL3D / "describe.js").as_uri()) + ");\n"
            "console.log(JSON.stringify(input.map(([name, where]) => D.walkText(27, name && {name}, where))));")
    got = _node(body, [["Liquid scintillator", "facing"], ["Liquid scintillator", "inside"], [None, "inside"],
                       ["Time Projection Chamber (TPC)", "inside"], ["One CsI(Tl) crystal", "inside"],
                       ["The two eyes", "facing"]])
    assert got == ["27 m, facing the liquid scintillator", "27 m, in the liquid scintillator", "27 m, between parts",
                   "27 m, in the Time Projection Chamber (TPC)", "27 m, in one CsI(Tl) crystal", "27 m, facing the two eyes"]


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


def test_arrays_start_closed():
    got = _node("console.log(JSON.stringify({"
                " cut: ['string-array', 'surface-array', 'xenon-cylinder'].map(S.cutByDefault),"
                " notes: ['target_volume', 'cryostat'].map((role) => S.seeThroughNote({ role })) }));")
    assert got["cut"] == [False, False, True]
    assert "wall" not in got["notes"][0] and "wall thickness is not sourced" in got["notes"][1]


def test_each_template_has_its_walk():
    got = _node("console.log(JSON.stringify(Object.fromEntries(input.map((t) => [t, S.walkPathKind(t)]))));",
                list(schema.MODEL_TEMPLATES))
    assert got == {
        "collider-barrel": "out", "forward-spectrometer": "beam", "water-tank": "out",
        "scintillator-sphere": "out", "xenon-cylinder": "out", "string-array": "up",
        "surface-array": "ground", "lar-box": "out", "plane-stack": "out",
        "long-spectrometer": "beam",
    }


def _poses(template, low, high, layers):
    bundle = {"template": template, "bounds": {"min": low, "max": high}, "layers": layers}
    return _node("console.log(JSON.stringify([0, 0.25, 0.5, 0.75, 1].map((f) => S.walkPose(input, f))));", bundle)


def _round(r, **more):
    return _layer(f"r{r}", {"kind": "tube", "axis": "z", "r0": 0, "r1": r, "z0": -1, "z1": 1}, **more)


def test_the_walk_backs_out_of_the_cut_quarter_looking_at_the_centre():
    poses = _poses("collider-barrel", [-7, -7, -13], [7, 7, 13], [_round(0.1), _round(0.15), _round(1.2), _round(7)])
    distances = [p["distance"] for p in poses]
    assert distances == sorted(distances) and distances[0] < 0.1 * 13, "it starts by the centre"
    assert distances[-1] > 13, "and ends outside"
    steps = [b / a for a, b in zip(distances, distances[1:])]
    assert steps == pytest.approx([steps[0]] * 4), "each step the same share further out"
    for pose in poses:
        assert all(v > 0 for v in pose["eye"]), "in the quarter the cutaway removes"
        assert pose["at"] == [0, 0, 0]
        assert math.hypot(*pose["eye"]) == pytest.approx(pose["distance"])


def test_the_walk_starts_inside_a_solid_target_at_the_centre():
    def start(role, r0=0):
        core = _layer("core", {"kind": "tube", "axis": "y", "r0": r0, "r1": 0.7, "z0": -0.7, "z1": 0.7})
        core["role"] = role
        layers = [core, _round(0.75), _round(3.8)]
        return _poses("xenon-cylinder", [-3.8, -3, -3.8], [3.8, 3, 3.8], layers)[0]

    pose = start("target_volume")
    assert math.hypot(pose["eye"][0], pose["eye"][2]) < 0.7 and abs(pose["eye"][1]) < 0.7
    assert start("cryostat")["distance"] == pytest.approx(0.9), "other parts keep the old start"
    assert start("target_volume", r0=0.1)["distance"] == pytest.approx(0.9)
    # boxes have no reach: nothing to start inside
    box = dict(_layer("box", _box(1)), role="target_volume")
    assert _poses("lar-box", [-1, -1, -1], [1, 1, 1], [box])[0]["distance"] == pytest.approx(0.06 * 1.3)


def test_a_spectrometer_is_walked_down_its_beam_from_the_cut_side():
    poses = _poses("forward-spectrometer", [-6, -5, -1], [6, 5, 20], [])
    assert [p["at"][2] for p in poses] == pytest.approx([7.2, 12.2, 17.2, 22.2, 27.2])
    for pose in poses:
        assert pose["distance"] == pose["at"][2], "the distance told is that of the point looked at"
        assert pose["eye"][0] > 0 and pose["eye"][1] > 0
        assert pose["eye"][2] < pose["at"][2] and pose["at"][:2] == [0, 0], "looking on"


def test_a_string_array_is_left_upwards_and_a_ground_array_starts_by_its_station():
    strings = _layer("s", {"kind": "strings", "count": 80, "y0": -2450, "y1": -1450, "spacing": 125})
    poses = _poses("string-array", [-550, -2450, -550], [550, 1, 550], [strings])
    assert poses[0]["at"] == [0, -1950, 0], "the middle of the sensors"
    assert poses[-1]["at"] == pytest.approx([0, -1170, 0]), "and the gaze lifts towards the surface"
    assert poses[0]["eye"][1] < -1700 and poses[-1]["eye"][1] > 0, "from among them to above the surface"
    ground = _poses("surface-array", [-30000, 0, -30000], [30000, 2, 30000], [_round(1.8)])
    assert ground[0]["distance"] < 6 and ground[1]["distance"] < 15, "by the one station at first"
    assert ground[-1]["distance"] == pytest.approx(0.6 * 30000), "and ends well out over the array"


def test_liquids_and_closed_vessels_are_seen_through_on_the_walk():
    cases = [("target_volume", _box(1)), ("cryostat", _tube(1, 1.1, -1, 1, closed=True)),
             ("magnet", _box(1)), ("target_volume", _box(1, wall=0.1))]
    got = _node("console.log(JSON.stringify(input.map(([role, geom]) => S.opensOnWalk({ role, geom }))));", cases)
    assert got == [True, True, False, False]


# ------------------------------------------------------------------ what the walk says, twice
#
# The line under the stage ("You are facing the solenoid.") and the slider's value (the text
# beside it and its aria-valuetext) are written by describe.js from the stage's walkState. All
# of that but the part found in the picture is worked out from numbers (scene.js walkPose and
# walkPlace), so the layered models are walked here without a browser. The same judge of whether
# the texts agree (browser_support/walk_words.cjs) reads them off the page in
# tests/browser_atlas_models.cjs and tests/browser_atlas_models_walk.cjs.

DATA = Path(__file__).resolve().parent.parent / "data" / "atlas"
SUPPORT = Path(__file__).resolve().parent / "browser_support"
BEAM, CENTRE = "Place along the beam", "Distance from the centre"
JUDGE = ("const { walkWordsDisagree } = (await import("
         + json.dumps((SUPPORT / "walk_words.cjs").as_uri()) + ")).default;\n")


@pytest.fixture(scope="module")
def flagships():
    """The layered models, built from their files as the bundles are."""
    atlas = load.load_atlas(DATA)
    return {slug: models.resolve(record, atlas.get(f"detector:{slug}"), atlas.get)
            for slug, record in sorted(atlas.models.items()) if record.get("level") == "layered"}


def _walk_rows(bundles, steps):
    """A row for each model and step: {slug, percent, label, where, pictured, metres, note, said}.
    `said` is [{part, text, line, wrong}]: one entry where the numbers name the part (or say there
    is none to name); where the picture finds the part faced (`pictured`), an entry for every
    drawn part it could give and one for none. `wrong` is the judge's verdict."""
    return _node("const D = await import(" + json.dumps((MODEL3D / "describe.js").as_uri()) + ");\n" + JUDGE + r"""
const rows = [];
for (const [slug, bundle] of Object.entries(input.bundles)) {
  const zero = D.beamZero(bundle);
  const label = D.walkLabel(bundle);
  for (const percent of input.steps) {
    const pose = S.walkPose(bundle, percent / 100);
    const { layer, where } = S.walkPlace(bundle, pose);
    const parts = layer || where !== 'facing' ? [layer] : [null, ...bundle.layers.filter((l) => !l.ghost)];
    const said = parts.map((part) => {
      const text = D.walkText(pose.distance, part, where, zero);
      const line = D.whereWords(where, part);
      return { part: part?.name ?? null, text, line, wrong: walkWordsDisagree({ line, text, aria: text, label }) };
    });
    rows.push({ slug, percent, label, where, pictured: parts.length > 1, metres: D.formatMetres(pose.distance),
      note: D.walkNote(pose.distance, where, zero), said });
  }
}
console.log(JSON.stringify(rows));
""", {"bundles": bundles, "steps": steps}, timeout=240)


@pytest.fixture(scope="module")
def walk_rows(flagships):
    return _walk_rows(flagships, list(range(0, 101, 5)))


def test_the_slider_and_the_line_agree_at_every_step_of_every_flagship(flagships, walk_rows):
    assert len(flagships) == 14 and len(walk_rows) == 14 * 21  # the twelve flagships, CDF and D0
    for row in walk_rows:
        at = (row["slug"], row["percent"])
        beam = flagships[row["slug"]]["template"].endswith("-spectrometer")
        assert row["label"] == (BEAM if beam else CENTRE), at
        for said in row["said"]:
            assert said["wrong"] is None, (at, said)
            # "in" is for the part that holds the eye, and for no other
            assert (", in " in said["text"]) == (row["where"] == "inside"), (at, said)
        if beam:  # the eye is beside the beam line: in no part, and never said to be outside
            assert row["where"] == "facing", at
            assert row["note"].startswith("Seen from beside the beam line, looking at a point " + row["metres"]), at
        else:
            seen_from = "outside the detector" if row["where"] == "outside" else "inside"
            assert row["note"] == f"Seen from {seen_from}, {row['metres']} from the centre.", at
    assert {row["where"] for row in walk_rows} == {"inside", "facing", "outside"}
    assert sorted({row["slug"] for row in walk_rows if row["label"] == BEAM}) == ["katrin", "lhcb"]
    view = (MODEL3D.parent / "views" / "model.js").read_text(encoding="utf-8")
    for wiring in ("const words = walkText(metres, layer, where, beamZero(bundle), context);",
                   "const said = whereWords(where, layer, context);",
                   "distance.setAttribute('aria-valuetext', words);", "distanceText.textContent = words;",
                   "whereLine.textContent = said;", "h('label', { for: 'm3-distance' }, walkLabel(bundle))"):
        assert wiring in view, wiring


# What the checker of each round-two fix branch read off that branch's own models, as the one
# rule gives it: (model, per cent of the walk, slider text, line). Where the part faced is found
# in the picture, the pair must be among those the picture could give.
OUTSIDE = "You are outside the detector."
VERIFIED = [
    # CMS, LZ, Super-Kamiokande: a cylinder is left by its radius, not by the corner of its box
    ("cms", 80, "9.5 m, outside the detector", OUTSIDE),
    ("lz", 90, "4 m, in the water shield tank", "You are inside the water shield tank."),
    ("lz", 95, "4.5 m, outside the detector", OUTSIDE),
    ("super-kamiokande", 70, "19 m, in the steel tank and outer detector water",
     "You are inside the steel tank and outer detector water."),
    ("super-kamiokande", 80, "21 m, outside the detector", OUTSIDE),
    # ATLAS, IceCube, KATRIN: "in" where the eye is in a part, "facing" among strings; KATRIN is
    # walked down its beam, so its slider gives the place looked at and the line the part faced
    ("atlas", 0, "1.7 m, in the liquid-argon EM calorimeter, barrel",
     "You are inside the liquid-argon EM calorimeter, barrel."),
    ("icecube", 0, "240 m, facing the In-ice array, 78 primary strings",
     "You are facing the In-ice array, 78 primary strings."),
    ("katrin", 0, "Looking at a point 7.6 m from the centre of the main spectrometer",
     "You are facing the main spectrometer vessel."),
    # ALICE, JUNO: a part ahead is faced, a proper name keeps its capitals; past the round
    # outline (ALICE from 70 per cent, JUNO from 80) both texts say outside
    ("alice", 0, "1.3 m, in the Time Projection Chamber (TPC)", "You are inside the Time Projection Chamber (TPC)."),
    ("alice", 30, "3.1 m, facing the beam pipe (central section)", "You are facing the beam pipe (central section)."),
    ("alice", 50, "5.5 m, facing the beam pipe (central section)", "You are facing the beam pipe (central section)."),
    ("alice", 70, "9.6 m, outside the detector", OUTSIDE),
    ("juno", 70, "24 m, facing the liquid scintillator", "You are facing the liquid scintillator."),
    ("juno", 80, "27 m, outside the detector", OUTSIDE),
    ("juno", 90, "30 m, outside the detector", OUTSIDE),
    # LHCb, Pierre Auger: down a beam the distance of the point looked at stands alone, from the
    # model's own zero; beside a station the tank is faced
    ("lhcb", 0, "Looking at a point 7.1 m from the collision point", "You are facing the dipole magnet, iron yoke."),
    ("lhcb", 75, "Looking at a point 21 m from the collision point", "You are facing the muon station M1."),
    ("pierre-auger-observatory", 0, "4.7 m, facing the tank of one station", "You are facing the tank of one station."),
    ("pierre-auger-observatory", 25, "11 m, facing the tank of one station", "You are facing the tank of one station."),
]


@pytest.mark.parametrize("slug, percent, text, line", VERIFIED)
def test_each_fix_branch_reads_as_its_checker_read_it(walk_rows, slug, percent, text, line):
    row = next(r for r in walk_rows if (r["slug"], r["percent"]) == (slug, percent))
    pairs = [(said["text"], said["line"]) for said in row["said"]]
    assert (text, line) in pairs, pairs
    if not row["pictured"]:
        assert pairs == [(text, line)]


def test_a_picture_saved_on_the_walk_says_where_it_was_taken_from(walk_rows):
    notes = {(r["slug"], r["percent"]): r["note"] for r in walk_rows}
    assert notes[("cms", 80)] == "Seen from outside the detector, 9.5 m from the centre."
    assert notes[("alice", 0)] == "Seen from inside, 1.3 m from the centre."
    assert notes[("katrin", 0)] == ("Seen from beside the beam line, looking at a point 7.6 m from the centre of "
                                    "the main spectrometer.")
    assert notes[("lhcb", 75)] == "Seen from beside the beam line, looking at a point 21 m from the collision point."


def test_every_model_walked_down_a_beam_names_its_own_zero_point():
    """The slider of a spectrometer reads "Looking at a point X from <the model's zero>": the
    words come from the model file's frame, so every such file must give words that fit there."""
    records = [json.loads(path.read_text(encoding="utf-8")) for path in sorted((DATA / "models").glob("*.json"))]
    beams = [r for r in records if str(r.get("template", "")).endswith("-spectrometer")]
    assert {"katrin", "lhcb"} <= {r["slug"] for r in beams}
    got = _node("const D = await import(" + json.dumps((MODEL3D / "describe.js").as_uri()) + ");\n"
                "console.log(JSON.stringify(input.map((m) => "
                "[D.beamZero(m), D.walkLabel(m), D.walkText(3, null, 'facing', D.beamZero(m))])));",
                [{"template": r["template"], "frame": r.get("frame")} for r in beams])
    for record, (zero, label, text) in zip(beams, got):
        assert re.fullmatch(r"the [a-z0-9][^.;]*[^.; ]", zero), (record["slug"], zero)
        assert zero != "the zero of the model", f"{record['slug']} has no frame origin to measure from"
        assert (label, text) == (BEAM, f"Looking at a point 3 m from {zero}"), record["slug"]
    zeros = {record["slug"]: zero for record, (zero, _, _) in zip(beams, got)}
    assert zeros["lhcb"] == "the collision point" and zeros["katrin"] == "the centre of the main spectrometer"


def test_the_walk_button_names_the_walk_the_model_has():
    """On a spectrometer the walk runs beside the beam line from the model's zero point on, so
    its button reads "Walk along the beam"; every other model's reads "Walk in from the
    centre". The view takes the words from describe.js, and the browser judge knows the pairs."""
    records = [json.loads(path.read_text(encoding="utf-8")) for path in sorted((DATA / "models").glob("*.json"))]
    records = [r for r in records if r.get("template")]
    got = _node("const D = await import(" + json.dumps((MODEL3D / "describe.js").as_uri()) + ");\n"
                "const { BUTTONS, walkButtonDisagrees } = (await import("
                + json.dumps((SUPPORT / "walk_words.cjs").as_uri()) + ")).default;\n"
                "const said = input.map((m) => ({ button: D.walkButtonWords(m), label: D.walkLabel(m) }));\n"
                "console.log(JSON.stringify({ said, wrong: said.map(walkButtonDisagrees), BUTTONS, faults: ["
                "{ button: BUTTONS.centre, label: D.walkLabel(input[0]) }, "
                "{ button: BUTTONS.beam, label: 'Distance from the centre' }, "
                "{ button: BUTTONS.beam, label: 'Distance' }].map(walkButtonDisagrees) }));",
                [{"template": r["template"], "frame": r.get("frame")}
                 for r in sorted(records, key=lambda r: not str(r["template"]).endswith("-spectrometer"))])
    beams = sum(str(r["template"]).endswith("-spectrometer") for r in records)
    assert beams >= 16 and len(records) - beams >= 150
    assert got["BUTTONS"] == {"centre": "Walk in from the centre", "beam": "Walk along the beam"}
    assert [row["button"] for row in got["said"]] == (["Walk along the beam"] * beams
                                                      + ["Walk in from the centre"] * (len(records) - beams))
    assert got["wrong"] == [None] * len(records)
    assert all(isinstance(reason, str) and reason for reason in got["faults"]), got["faults"]
    view = (MODEL3D.parent / "views" / "model.js").read_text(encoding="utf-8")
    assert "button('m3-walk', walkButtonWords(bundle), " in view
    assert "walk === null || !stage ? walkButtonWords(bundle) : WORDS.stepOutside" in view
    assert "WORDS.walk" not in view.replace("WORDS.walking", ""), "the view asks describe.js for the button's words"


def test_the_judge_of_the_walk_words_refuses_each_fault_the_reviews_found():
    fine = [
        ("You are inside the hadron calorimeter, barrel.", "2.3 m, in the hadron calorimeter, barrel", CENTRE),
        ("You are facing the liquid scintillator.", "24 m, facing the liquid scintillator", CENTRE),
        ("You are outside the detector.", "9.5 m, outside the detector", CENTRE),
        ("You are between parts.", "1,600 m, between parts", CENTRE),
        ("You are inside one CsI(Tl) crystal.", "0.05 m, in one CsI(Tl) crystal", CENTRE),
        ("You are facing the muon station M1.", "Looking at a point 21 m from the collision point", BEAM),
        ("You are between parts.", "Looking at a point 21 m from the collision point", BEAM),
    ]
    faults = [
        # the four reviews: "in" a part that is only faced; a proper name broken in one of the two
        ("You are facing the pixel tracker, barrel.", "9.5 m, in the pixel tracker, barrel", CENTRE),
        ("You are facing the main spectrometer vessel.", "0 m, in the main spectrometer vessel", BEAM),
        ("You are inside the Time Projection Chamber (TPC).", "1.3 m, in the time Projection Chamber (TPC)", CENTRE),
        ("You are outside the detector.", "27 m, facing the liquid scintillator", CENTRE),
        ("You are facing the liquid scintillator.", "27 m, outside the detector", CENTRE),
        ("You are facing the acrylic vessel.", "24 m, facing the liquid scintillator", CENTRE),
        # down a beam: a distance joined to a part, a line that puts the eye in or outside
        ("You are facing the muon station M1.", "21 m, facing the muon station M1", BEAM),
        ("You are facing the muon station M1.",
         "Looking at a point 21 m from the collision point, facing the muon station M1.", BEAM),
        ("You are inside the dipole magnet, iron yoke.", "Looking at a point 5 m from the collision point", BEAM),
        ("You are outside the detector.", "Looking at a point 26 m from the collision point", BEAM),
        # the wrong label for the words, no place, no words
        ("You are facing the muon station M1.", "Looking at a point 21 m from the collision point", CENTRE),
        ("You are facing the muon station M1.", "21 m, facing the muon station M1", "Distance"),
        ("Outside.", "9.5 m, outside the detector", CENTRE),
        ("You are outside the detector.", "", CENTRE),
    ]
    got = _node(JUDGE + "console.log(JSON.stringify(input.map(([line, text, label, aria]) => "
                "walkWordsDisagree({ line, text, aria: aria ?? text, label }))));",
                [*fine, *faults, (*fine[0], "2.3 m")])
    assert got[:len(fine)] == [None] * len(fine)
    assert all(isinstance(reason, str) and reason for reason in got[len(fine):]), got[len(fine):]
    assert "announced" in got[-1], "the screen reader hears what is shown"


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


def test_beside_a_very_small_model_the_person_stands_close_and_is_framed_from_the_feet():
    out = _node("""console.log(JSON.stringify([
      [0.05, 0.3, 0.5, 2].map((s) => Z.personFramedTo(s)),
      [0.07, 0.3, 5].map((s) => F.placeFigures({min: [-s / 2, 0, -s / 2], max: [s / 2, s, s / 2]}, 0).person)
        .map(([x, , z]) => Math.hypot(x, z))]));""")
    framed, away = out
    assert framed == [0.2, 1.2, None, None]
    assert away[0] < 0.55 < away[1] < away[2]


# ---- what a destroyed stage leaves behind (M6c item 6), without a browser
#
# tests/model_stage_leak_check.mjs runs scene.js and three.js under Node against a page and a
# graphics context that only count (tests/model_stage_stub.mjs). The browser's own memory is
# measured in tests/browser_atlas_models.cjs ("thirty models one after another in one tab").

LEAK_CHECK = Path(__file__).resolve().parent / "model_stage_leak_check.mjs"
FIXTURE_BUNDLES = Path(__file__).resolve().parent / "fixtures" / "atlas_model_bundle.json"


def stage_rounds(rounds: int, *files: Path, model3d: Path = MODEL3D) -> dict:
    result = subprocess.run(
        [NODE, "--expose-gc", "--no-warnings", str(LEAK_CHECK), str(model3d), str(rounds), *map(str, files)],
        capture_output=True, text=True, timeout=900,
    )
    assert result.returncode == 0, result.stderr[-3000:]
    return json.loads(result.stdout)


def nothing_is_left(got: dict) -> None:
    """Every round of the check: the stage drew, and destroy() gave everything back."""
    # three.js makes a few blank textures and framebuffers with any renderer and never deletes them
    assert got["bare"] and set(got["bare"]) <= {"Texture", "Framebuffer"}, got["bare"]
    for r in got["rounds"]:
        what = (r["kind"], r["slugs"])
        assert r["drew"]["frames"] > 0 and r["drew"]["calls"] > 0 and r["drew"]["draws"] > 0, what
        assert r["watched"] == 3, (what, "the stage, its canvas and its scene are watched")
        assert r["took"].get("Buffer", 0) >= 10 and r["took"].get("Program", 0) >= 3, (what, r["took"])
        assert r["took"].get("VertexArray", 0) >= 5, (what, r["took"])
        left = r["left"]
        # every buffer, vertex array, program and shader made for the model is deleted ...
        assert left["gl"] == got["bare"], (what, left["gl"])
        # ... and what three.js keeps for itself goes with the context, which is lost on purpose
        assert (left["contexts"], left["lost"]) == (1, 1), (what, left)
        assert left["listeners"] == 0, (what, "listeners still attached", left["listeners"])
        assert left["observers"] == 0, (what, "a resize observer still watches")
        assert left["elements"] == 0, (what, "the canvas or the tags are still in the page")
        assert left["queued"] == 0 and left["late"] == 0, (what, "a frame was still waiting, or drawn afterwards")
        assert left["hook"] is False, (what, "window.__hepAtlasModel is still there")
    # no cache at module level, no listener and no timer refers to an old scene
    assert got["kept"] == 0, f"{got['kept']} of {len(got['rounds'])} destroyed stages cannot be collected"
    totals = got["open"]
    assert totals["listeners"] == 0 and totals["observers"] == 0
    assert totals["lost"] == totals["contexts"] == len(got["rounds"]) + 1  # (+ the bare renderer)


def test_a_destroyed_stage_gives_everything_back():
    """The model page, Fire a particle's fixed view with a track over it, and two models in
    one room; a model of each kind of shape; used as a reader would (cut, choose, hide, walk,
    theme, figures, reset), twice over. After destroy(): no buffer, vertex array, program or
    shader of the context is left, the context is lost, no listener, observer, queued frame,
    element or debug hook remains, and every stage can be garbage-collected."""
    got = stage_rounds(2, FIXTURE_BUNDLES)
    assert [r["kind"] for r in got["rounds"]] == ["model", "fire", "room"] * 4
    nothing_is_left(got)


@pytest.mark.skipif(not os.environ.get("HEP_ALL"), reason="every built model: set HEP_ALL=1 (about 550 stages)")
def test_every_built_model_gives_everything_back():
    """The same for every built model, each as a model page, in Fire a particle's view and in
    a room with the next one. (24 December: 543 stages of 181 models, nothing left, none kept.)"""
    built = MODEL3D.parents[1] / "generated" / "models"
    files = [path for path in sorted(built.glob("*.json"))
             if "template" in json.loads(path.read_text(encoding="utf-8"))]
    assert len(files) >= 100
    got = stage_rounds(1, *files)
    assert len(got["rounds"]) == 3 * len(files)
    nothing_is_left(got)


def test_the_browser_check_of_memory_would_see_a_tab_that_grows():
    """The rule the browser suite applies to the resident memory after each of thirty models
    (tests/browser_support/memory_plateau.cjs), on what was measured on 24 December and on what
    a leak would look like. A page that lost no WebGL context grows only until the browser
    drops the oldest of sixteen: compared with the first twelve models that would pass."""
    measured = [560, 567, 566, 567, 566, 566, 574, 573, 575, 576, 572, 572, 572, 570, 569, 569, 568, 563, 564,
                564, 566, 560, 560, 559, 557, 559, 560, 556, 558, 558]  # MB, graphics process and renderers
    assert len(measured) == 30
    cases = {
        "measured": measured,
        "a leak of 15 MB a model": [v + 15 * n for n, v in enumerate(measured)],
        "no context is lost (40 MB each, sixteen at most)": [v + 40 * min(n + 1, 16) for n, v in enumerate(measured)],
        "a jump half way": [v + (400 if n >= 15 else 0) for n, v in enumerate(measured)],
    }
    helper = Path(__file__).resolve().parent / "browser_support" / "memory_plateau.cjs"
    result = subprocess.run(
        [NODE, "-e", f"const {{ plateau }} = require({json.dumps(str(helper))});"
                     "const cases = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));"
                     "console.log(JSON.stringify(Object.fromEntries(Object.entries(cases).map(([k, v]) => [k, plateau(v)]))));"],
        input=json.dumps(cases), capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr
    got = json.loads(result.stdout)
    assert got["measured"] == {"first": 567, "last": 560, "level": True}
    assert [name for name, verdict in got.items() if verdict["level"]] == ["measured"]
    # the suite uses this rule, on the whole series
    suite = (Path(__file__).resolve().parent / "browser_atlas_models.cjs").read_text(encoding="utf-8")
    assert "require('./browser_support/memory_plateau.cjs')" in suite and "plateau(after)" in suite


# ---- the opening view of every built model (M6c item 4), without a browser

OPENING_CHECK = Path(__file__).resolve().parent / "model_stage_opening_check.mjs"


def opening_views(model3d: Path = MODEL3D) -> list[dict]:
    built = Path(__file__).resolve().parent.parent / "static" / "atlas" / "generated" / "models"
    files = [path for path in sorted(built.glob("*.json"))
             if "template" in json.loads(path.read_text(encoding="utf-8"))]
    assert len(files) >= 100
    result = subprocess.run([NODE, "--no-warnings", str(OPENING_CHECK), str(model3d), *map(str, files)],
                            capture_output=True, text=True, timeout=900)
    assert result.returncode == 0, result.stderr[-3000:]
    rows = json.loads(result.stdout)
    assert len(rows) == 3 * len(files)
    return rows


def the_subject_is_shown(rows: list[dict]) -> None:
    for row in rows:
        what = (row["size"], row["slug"])
        # DECISIONS 43: the person always, the bus from 5 m, the building from 15 m
        assert row["figures"] == [True, row["largest"] >= 5, row["largest"] >= 15], what
        # every shown figure, the model, and each unit of an array of a few are in the frame, no unit behind a figure
        assert row["problems"] == [], (what, row["problems"])
        # the smallest models are seen, on a phone too: not a speck beside a whole person
        if row["largest"] < 0.5:
            assert row["px"] >= 24, (what, row["px"])
    for size in ("laptop", "phone", "projector"):
        seen = [row for row in rows if row["size"] == size]
        assert sum(row["largest"] < 0.5 for row in seen) >= 4 and sum(bool(row["units"]) for row in seen) >= 8, size
    said = {(row["size"], row["slug"]): row for row in rows}
    assert said[("phone", "veritas")]["units"] == 4 and said[("phone", "h-e-s-s")]["units"] == 5


def test_the_opening_view_shows_the_subject_of_every_built_model():
    """The stage frames each built model in a box of the size it has on a laptop, a phone and
    in Projector (worked out under Node): the figures of DECISIONS 43 are shown and in the
    frame; a model under half a metre is at least 24 px across with the person's feet beside
    it; every unit of an array of thirty or fewer is in the frame and no figure stands
    between the eye and it (VERITAS showed three of four; EDELWEISS's person filled a phone)."""
    the_subject_is_shown(opening_views())


def room_units(pairs: list[list], model3d: Path = MODEL3D) -> list[dict]:
    """Each pair of built models ([left, right] or [left, right, width, height] of the stage's
    box) opened as the room opens them, under Node: is the cut on, how many units does each
    array layer draw, which tags lie over a unit of an array of a few, which leave the picture?"""
    tests = Path(__file__).resolve().parent
    built = tests.parent / "static" / "atlas" / "generated" / "models"
    script = f"""
import fs from 'node:fs';
const {{ installPage }} = await import({json.dumps((tests / 'model_stage_stub.mjs').as_uri())});
const page = installPage();
const {{ createStage }} = await import({json.dumps((model3d / 'scene.js').as_uri())});
const {{ solidsOf }} = await import({json.dumps((model3d / 'shapes.js').as_uri())});
const {{ roomLayout, sentenceStart, shortName }} = await import({json.dumps((model3d.parent / 'views' / 'room-layout.js').as_uri())});
const read = (slug) => JSON.parse(fs.readFileSync({json.dumps(str(built))} + '/' + slug + '.json', 'utf8'));
const out = [];
for (const [left, right, width = 742, height = 558] of JSON.parse(fs.readFileSync(0, 'utf8'))) {{
  const bundles = [left, right].map(read);
  const layout = roomLayout(...bundles);
  const box = page.box(width, height);
  const stage = createStage(box, {{
    view: 'room', reducedMotion: true, models: bundles.map((bundle, i) => ({{ bundle, offset: layout.offsets[i] }})),
    room: {{ places: layout.places, figuresDefault: layout.figuresDefault, square: layout.square,
      viewFrom: [0.157, 0.423, 0.892], fov: 6,
      names: Object.fromEntries(bundles.map((m) => [m.slug, sentenceStart(shortName(m))])) }},
  }});
  page.frames();
  const state = globalThis.__hepAtlasModel.state;
  const tags = box.children[1].children.filter((e) => e.className === 'm3-tag' && e.style.display !== 'none').map((e) => {{
    const [x, y] = /translate\\((-?[\\d.]+)px, (-?[\\d.]+)px\\)/.exec(e.style.transform).slice(1).map(Number);
    return {{ words: e.textContent, left: x, top: y, right: x + e.offsetWidth, bottom: y + e.offsetHeight }};
  }});
  const covered = [];
  for (const [i, bundle] of bundles.entries()) {{
    const units = bundle.layers.filter((l) => l.geom.kind === 'ground_units').flatMap((l) => solidsOf(l.geom).instances?.offsets ?? []);
    if (units.length > 30) continue;
    for (const at of units) {{
      const p = stage.project(at.map((v, k) => v + layout.offsets[i][k]));
      for (const t of tags) if (p && p[0] >= t.left && p[0] <= t.right && p[1] >= t.top && p[1] <= t.bottom) covered.push(`${{t.words}} / ${{bundle.slug}}`);
    }}
  }}
  out.push({{
    cut: state.cut, units: Object.fromEntries(state.layers.filter((l) => l.units).map((l) => [l.id, l.units])),
    tags: tags.map((t) => t.words), covered,
    outside: tags.filter((t) => t.left < 0 || t.top < 0 || t.right > width || t.bottom > height).map((t) => t.words),
  }});
  stage.destroy();
}}
console.log(JSON.stringify(out));
"""
    result = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", script],
                            input=json.dumps(pairs), capture_output=True, text=True, timeout=300)
    assert result.returncode == 0, result.stderr[-3000:]
    return json.loads(result.stdout)


def test_in_one_room_the_cut_takes_no_unit_of_a_small_array_away():
    """ "Cut both open" is on at first beside a detector that can be cut: it took two of the
    H.E.S.S. telescopes away. No array on the ground loses a unit, whatever stands beside it."""
    veritas, hess, auger = room_units([["veritas", "cms"], ["cms", "h-e-s-s"], ["pierre-auger-observatory", "cms"]])
    assert (veritas["cut"], veritas["units"]) == (True, {"veritas/stations": 4})
    assert (hess["cut"], hess["units"]) == (True, {"h-e-s-s/small-telescopes": 4, "h-e-s-s/large-telescope": 1})
    # CMS beside it is cut; Auger keeps its stations (a quarter away would leave about 1,200)
    assert auger["cut"] is True and auger["units"]["pierre-auger-observatory/main-array"] > 1500


def test_in_one_room_no_tag_is_laid_over_a_unit_of_a_small_array():
    """Beside IceTop the building's name covered two of the H.E.S.S. telescopes. On a laptop and
    in the room's box on a phone: the names of the figures and of the two models are all shown
    somewhere in the picture, none over a unit of an array of a few. (Tag sizes are estimated
    from their words here; the browser suite measures the real ones.)"""
    pairs = [["h-e-s-s", "icetop"], ["veritas", "icetop"], ["hagar", "cms"], ["magic", "veritas"], ["hegra", "icetop"]]
    for box in ([742, 558], [326, 290]):
        for pair, got in zip(pairs, room_units([[*pair, *box] for pair in pairs])):
            what = (pair, box)
            assert len(got["tags"]) >= 3, (what, got["tags"])  # the two names and at least one figure's
            assert got["covered"] == [], (what, got["covered"])
            assert got["outside"] == [], (what, got["outside"])


def test_an_array_is_not_laid_out_again_for_every_picture():
    """To keep tags and figures off the units of a small array the stage needs their places.
    It asked for them with every picture and for every array, large ones too: 4,911 stations
    laid out, counted and thrown away took most of each frame of LHAASO. A large array is not
    laid out for this at all, a small one once per layer, however many pictures are drawn."""
    tests = Path(__file__).resolve().parent
    built = tests.parent / "static" / "atlas" / "generated" / "models"
    slugs = ["lhaaso", "pierre-auger-observatory", "veritas", "h-e-s-s", "cms"]
    script = f"""
import fs from 'node:fs';
const {{ installPage }} = await import({json.dumps((tests / 'model_stage_stub.mjs').as_uri())});
const page = installPage();
const {{ createStage }} = await import({json.dumps((MODEL3D / 'scene.js').as_uri())});
const out = {{}};
for (const slug of JSON.parse(fs.readFileSync(0, 'utf8'))) {{
  const bundle = JSON.parse(fs.readFileSync({json.dumps(str(built))} + '/' + slug + '.json', 'utf8'));
  const box = page.box(742, 558);
  const stage = createStage(box, {{ models: [{{ bundle }}], reducedMotion: true }});
  page.frames();
  const before = globalThis.__hepAtlasModel.state;
  for (let i = 0; i < 40; i++) {{ stage.nudge({{ turn: 3 }}); page.frames(); }}
  const after = globalThis.__hepAtlasModel.state;
  out[slug] = {{ pictures: after.renders - before.renders, layouts: after.unitLayouts,
    tags: box.children[1].children.filter((e) => e.className === 'm3-tag' && e.style.display !== 'none').length }};
  stage.destroy();
}}
console.log(JSON.stringify(out));
"""
    result = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", script],
                            input=json.dumps(slugs), capture_output=True, text=True, timeout=300)
    assert result.returncode == 0, result.stderr[-3000:]
    got = json.loads(result.stdout)
    assert all(row["pictures"] >= 40 and row["tags"] >= 1 for row in got.values()), got
    assert {slug: row["layouts"] for slug, row in got.items()} == {
        "lhaaso": 0, "pierre-auger-observatory": 0, "veritas": 1, "h-e-s-s": 2, "cms": 0}


def test_a_step_of_the_walk_does_not_bring_the_camera_up_to_date_for_every_point():
    """Saying where the walker is ("You are facing ...") looks at what fills the view when
    nothing is at its very middle, and marks every outline at fifty points a segment. Each
    point went through the stage's project(), which brings the camera up to date first:
    207,654 times in one step down KATRIN's beam, most of a second or two of script a step.
    The camera does not move during a step; a handful of updates is enough."""
    tests = Path(__file__).resolve().parent
    built = tests.parent / "static" / "atlas" / "generated" / "models"
    slugs = ["katrin", "pierre-auger-observatory", "cms"]
    script = f"""
import fs from 'node:fs';
const {{ installPage }} = await import({json.dumps((tests / 'model_stage_stub.mjs').as_uri())});
const page = installPage();
const {{ createStage }} = await import({json.dumps((MODEL3D / 'scene.js').as_uri())});
const three = await import({json.dumps((MODEL3D.parents[1] / 'vendor' / 'three' / 'three.module.min.js').as_uri())});
const out = {{}};
for (const slug of JSON.parse(fs.readFileSync(0, 'utf8'))) {{
  const bundle = JSON.parse(fs.readFileSync({json.dumps(str(built))} + '/' + slug + '.json', 'utf8'));
  const stage = createStage(page.box(742, 558), {{ models: [{{ bundle }}], reducedMotion: true }});
  page.frames();
  const probe = new three.Group(); // (laid over the model: its parent's parent is the scene)
  stage.addOverlay(probe);
  const camera = probe.parent.parent.children.find((o) => o.isCamera);
  let calls = 0;
  const update = camera.updateMatrixWorld;
  camera.updateMatrixWorld = function counted(...args) {{ calls += 1; return update.apply(this, args); }};
  stage.enterWalk(0);
  page.frames();
  out[slug] = [0, 0.25, 0.5, 0.75, 1].map((fraction) => {{
    calls = 0;
    const said = stage.walkTo(fraction);
    const step = calls; // (the picture drawn next places its tags with a few dozen more)
    page.frames();
    return {{ calls: step, where: said.where, named: Boolean(said.layer) }};
  }});
  stage.destroy();
}}
console.log(JSON.stringify(out));
"""
    result = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", script],
                            input=json.dumps(slugs), capture_output=True, text=True, timeout=600)
    assert result.returncode == 0, result.stderr[-3000:]
    got = json.loads(result.stdout)
    for slug, steps in got.items():
        assert max(step["calls"] for step in steps) <= 20, (slug, [step["calls"] for step in steps])
    # (and these are steps that did look at the whole view: a part is named in each)
    assert all(step["named"] and step["where"] == "facing" for step in got["katrin"])
    assert sum(step["named"] for step in got["pierre-auger-observatory"]) >= 3
