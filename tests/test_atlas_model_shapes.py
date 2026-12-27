"""The pure half of the walk-in detectors (static/atlas/js/model3d/), run under Node.

  * shapes.js: every solid is closed and wound outwards, its bounds are the numbers it was
    given, the cutaway removes exactly the promised quarter, and the grids are regular.
  * palette.js: every role reads at 3:1 or more on both stage backgrounds of both themes.
  * flat.js and describe.js: the drawing is to scale, and the shared words are the agreed ones.

The built models come from tests/fixtures/atlas_model_bundle.json: made-up sizes in the
shape models.resolve writes (`geom` per kind is documented at the top of shapes.js).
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

ROOT = Path(__file__).resolve().parent.parent
ATLAS = ROOT / "static" / "atlas"
MODEL3D = ATLAS / "js" / "model3d"
FIXTURE = ROOT / "tests" / "fixtures" / "atlas_model_bundle.json"
MODULES = ("palette", "shapes", "flat", "describe")
NODE = shutil.which("node")

pytestmark = pytest.mark.skipif(NODE is None, reason="node is not installed")


def _node(body: str, data=None):
    """Run `body` with the four modules as P, S, F, D and `data` as `input`; return what it prints."""
    script = "import fs from 'node:fs';\n" + "".join(
        f"const {name} = await import({json.dumps((MODEL3D / (module + '.js')).as_uri())});\n"
        for name, module in zip("PSFD", MODULES)
    ) + "const input = JSON.parse(fs.readFileSync(0, 'utf8'));\n" + body
    result = subprocess.run(
        [NODE, "--no-warnings", "--input-type=module", "-e", script],
        input=json.dumps(data), capture_output=True, text=True, timeout=60,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def _bundles():
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


# ------------------------------------------------------------------ shapes

# name -> (geom, expected bounds, exact volume or None, the two axes of the removed quarter)
SOLIDS = {
    "tube z": ({"kind": "tube", "axis": "z", "r0": 1, "r1": 2, "z0": -3, "z1": 5},
               [[-2, -2, -3], [2, 2, 5]], math.pi * 3 * 8, (0, 1)),
    "solid rod": ({"kind": "tube", "axis": "z", "r0": 0, "r1": 2, "z0": -3, "z1": 3},
                  [[-2, -2, -3], [2, 2, 3]], math.pi * 4 * 6, (0, 1)),
    "upright vessel": ({"kind": "tube", "axis": "y", "r0": 1.8, "r1": 2, "z0": -3, "z1": 3, "closed": True},
                       [[-2, -3, -2], [2, 3, 2]], math.pi * (4 * 6 - 1.8**2 * 5.6), (2, 0)),
    "tube x": ({"kind": "tube", "axis": "x", "r0": 1, "r1": 2, "z0": -3, "z1": 4},
               [[-3, -2, -2], [4, 2, 2]], math.pi * 3 * 7, (1, 2)),
    "sphere shell": ({"kind": "sphere", "r0": 1, "r1": 2}, [[-2] * 3, [2] * 3], 4 / 3 * math.pi * 7, (2, 0)),
    "ball": ({"kind": "sphere", "r0": 0, "r1": 2}, [[-2] * 3, [2] * 3], 4 / 3 * math.pi * 8, (2, 0)),
    "solid cone": ({"kind": "cone", "axis": "z", "r_from": 1, "r_to": 2, "z0": 1, "z1": 4},
                   [[-2, -2, 1], [2, 2, 4]], math.pi * 3 / 3 * 7, (0, 1)),
    "hollow cone": ({"kind": "cone", "axis": "z", "r_from": 1, "r_to": 2, "z0": 1, "z1": 4, "wall": 0.1},
                    [[-2, -2, 1], [2, 2, 4]], math.pi * (7 - (0.81 + 0.9 * 1.9 + 3.61)), (0, 1)),
    "box": ({"kind": "box", "x0": -1, "x1": 1, "y0": -2, "y1": 2, "z0": 3, "z1": 9},
            [[-1, -2, 3], [1, 2, 9]], 48, (0, 1)),
    "hollow box": ({"kind": "box", "x0": -1, "x1": 1, "y0": -2, "y1": 2, "z0": 3, "z1": 9, "wall": 0.2},
                   [[-1, -2, 3], [1, 2, 9]], 48 - 1.6 * 3.6 * 5.6, (0, 1)),
    "dipole": ({"kind": "dipole", "x0": -5, "x1": 5, "y0": -4, "y1": 4, "z0": -2, "z1": 2, "gap": 3},
               [[-5, -4, -2], [5, 4, 2]], None, (0, 1)),
    "box with a beam hole": ({"kind": "box", "x0": -1, "x1": 1, "y0": -2, "y1": 2, "z0": 3, "z1": 9, "hole": [0.5, 1]},
                            [[-1, -2, 3], [1, 2, 9]], (8 - 0.5) * 6, (0, 1)),
    "dipole, gap across x": ({"kind": "dipole", "x0": -5, "x1": 5, "y0": -4, "y1": 4, "z0": -2, "z1": 2, "gap": 3,
                              "gap_axis": "x"}, [[-5, -4, -2], [5, 4, 2]], None, (0, 1)),
    "toroid": ({"kind": "toroid", "axis": "z", "count": 8, "r0": 4, "r1": 10, "z0": -12, "z1": 12},
               None, None, (0, 1)),
}

MEASURE = r"""
const centroids = (mesh) => {
  const out = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => mesh.positions.slice(3 * mesh.indices[i + k], 3 * mesh.indices[i + k] + 3));
    out.push({ a, b, c, mid: [0, 1, 2].map((d) => (a[d] + b[d] + c[d]) / 3) });
  }
  return out;
};
const out = {};
for (const [name, geom] of Object.entries(input)) {
  out[name] = {};
  for (const cut of [false, true]) {
    const { meshes } = S.solidsOf(geom, { cut });
    let open = 0;
    let volume = 0;
    const mids = [];
    for (const mesh of meshes) {
      const edges = new Map();
      for (let i = 0; i < mesh.indices.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          const key = `${mesh.indices[i + k]} ${mesh.indices[i + ((k + 1) % 3)]}`;
          edges.set(key, (edges.get(key) ?? 0) + 1);
        }
      }
      for (const [key, n] of edges) {
        const back = key.split(' ').reverse().join(' ');
        if (n !== 1 || edges.get(back) !== 1) open++;
      }
      let own = 0;
      for (const { a, b, c, mid } of centroids(mesh)) {
        own += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0])
          + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
        mids.push(mid);
      }
      if (own <= 0) open++; // a mesh turned inside out
      volume += own;
    }
    out[name][cut ? 'cut' : 'full'] = { open, volume, mids, meshes: meshes.length, bounds: S.boundsOf(meshes) };
  }
}
console.log(JSON.stringify(out));
"""


def test_shapes_js() -> None:
    measured = _node(MEASURE, {name: spec[0] for name, spec in SOLIDS.items()})
    for name, (geom, bounds, volume, (a, b)) in SOLIDS.items():
        full, cut = measured[name]["full"], measured[name]["cut"]
        assert full["open"] == 0 and cut["open"] == 0, f"{name} is not closed and wound outwards"
        if bounds:
            for part in (full, cut):
                assert [part["bounds"]["min"], part["bounds"]["max"]] == [pytest.approx(v) for v in bounds], name
        if volume:
            assert full["volume"] == pytest.approx(volume, rel=0.005), name
        assert cut["volume"] == pytest.approx(0.75 * full["volume"], rel=0.01), name
        inside = lambda mid: mid[a] > 1e-6 and mid[b] > 1e-6  # noqa: E731
        assert any(inside(m) for m in full["mids"]), name
        assert not any(inside(m) for m in cut["mids"]), f"{name}: something is left in the removed quarter"
    assert measured["toroid"]["full"]["meshes"] == 8 and measured["toroid"]["cut"]["meshes"] == 6
    assert measured["dipole"]["full"]["meshes"] == 3
    reach = measured["toroid"]["full"]["bounds"]
    assert reach["min"][2] == -12 and reach["max"][2] == 12 and 9 < reach["max"][0] <= 10


def test_mirrors_offsets_and_planes() -> None:
    got = _node(r"""
const mirrored = S.solidsOf({ kind: 'tube', axis: 'z', r0: 0.1, r1: 1, z0: 11, z1: 13, mirror: true }).meshes;
const cones = S.solidsOf({ kind: 'cone', axis: 'z', r_from: 1, r_to: 2, z0: 3, z1: 5, mirror: true }).meshes;
const moved = S.geomBounds({ kind: 'sphere', r0: 1, r1: 2, at: [10, 20, 30] });
const shifted = S.solidsOf({ kind: 'box', x0: 0, x1: 1, y0: 0, y1: 1, z0: 0, z1: 1, at: [0, 0, 5], mirror: true }).meshes;
const stack = S.solidsOf({ kind: 'planes', x0: -4, x1: 4, y0: -3, y1: 3, z0: 0, z1: 60, count: 896 }, { cut: true });
const narrowEnd = cones[1].positions.filter((v, i) => i % 3 === 0 && Math.abs(cones[1].positions[i + 2] + 3) < 1e-9);
console.log(JSON.stringify({
  mirrored: mirrored.map((m) => S.boundsOf([m])), narrow: Math.max(...narrowEnd), moved,
  stack: S.geomBounds({ kind: 'planes', x0: -4, x1: 4, y0: -3, y1: 3, z0: 0, z1: 60, count: 896 }),
  planes: stack.instances.offsets.length, shifted: shifted.map((m) => S.boundsOf([m])),
}));
""")
    assert [(m["min"][2], m["max"][2]) for m in got["mirrored"]] == [(11, 13), (-13, -11)]
    assert got["narrow"] == pytest.approx(1)  # the mirrored cone is narrow at -3, as its twin is at +3
    assert got["moved"] == {"min": [8, 18, 28], "max": [12, 22, 32]}
    assert got["planes"] == 400
    # `at` is mirrored with the shape
    assert [(m["min"][2], m["max"][2]) for m in got["shifted"]] == [(5, 6), (-6, -5)]
    assert got["stack"]["min"] == pytest.approx([-4, -3, 0]) and got["stack"]["max"] == pytest.approx([4, 3, 60])


def test_grids_and_spirals() -> None:
    counts = [1, 2, 7, 19, 78, 162, 1660]
    got = _node(r"""
console.log(JSON.stringify({
  hex: input.map((n) => S.hexGrid(n, 125)),
  sphere: S.spiralOnSphere(500, 3),
  cylinder: S.spiralOnCylinder(1000, 2, 6),
}));
""", counts)
    for n, points in zip(counts, got["hex"]):
        assert len(points) == n == len({(round(x, 6), round(z, 6)) for x, z in points})
        for i, p in enumerate(points[:200]):
            if n > 1:
                nearest = min(math.dist(p, q) for j, q in enumerate(points) if j != i)
                assert nearest == pytest.approx(125), (n, i)
        # the first is the middle one; two stand one each side of it, along z
        assert points[0] == ([0, -62.5] if n == 2 else [0, 0])
    # filled from the middle: the seven-point grid is the centre and its six neighbours
    assert [math.hypot(*p) for p in got["hex"][2]] == pytest.approx([0] + [125] * 6)
    # the order M1 reproduces: by distance, then by angle from +x towards +z
    assert got["hex"][2][1] == pytest.approx([125, 0]) and got["hex"][2][2] == pytest.approx([62.5, 108.253175])
    assert len(got["sphere"]) == 500
    assert all(math.hypot(*p) == pytest.approx(3) for p in got["sphere"])
    assert all(abs(sum(p[d] for p in got["sphere"]) / 500) < 0.05 for d in range(3))
    cylinder = got["cylinder"]
    assert len(cylinder) == 1000
    wall = [p for p in cylinder if abs(p[1]) < 3 - 1e-9]
    caps = [p for p in cylinder if abs(p[1]) == pytest.approx(3)]
    assert len(wall) == 750 and len(caps) == 250  # by area: 2·pi·r·h against 2·pi·r²
    assert all(math.hypot(p[0], p[2]) == pytest.approx(2) for p in wall)
    assert all(math.hypot(p[0], p[2]) <= 2 for p in caps)


def test_units_are_cut_from_arrays_and_walls() -> None:
    """Correction 15: an array's cutaway removes the units in the quarter x > 0, z > 0."""
    got = _node(r"""
const layers = Object.fromEntries(input.every_kind.layers.map((l) => [l.id, l.geom]));
const run = (id, cut) => {
  const g = layers[id];
  const s = S.solidsOf(g, { cut, hostGeom: layers[g.on] ?? null });
  return { offsets: s.instances.offsets, lines: s.lines, bounds: S.geomBounds(g, { cut, hostGeom: layers[g.on] ?? null }) };
};
console.log(JSON.stringify(Object.fromEntries(['strings', 'ground', 'sensors']
  .map((id) => [id, { full: run(id, false), cut: run(id, true) }]))));
""", _bundles())
    for name, cz in (("strings", 62), ("ground", 80), ("sensors", 0)):
        full, cut = got[name]["full"]["offsets"], got[name]["cut"]["offsets"]
        removed = lambda p: p[0] > 1e-6 and p[2] - cz > 1e-6  # noqa: E731
        assert any(map(removed, full)) and not any(map(removed, cut)), name
        assert len(cut) == len([p for p in full if not removed(p)]), name
    assert len(got["strings"]["full"]["lines"]) == 19 and len(got["strings"]["full"]["offsets"]) == 190
    assert len(got["strings"]["cut"]["lines"]) < 19
    # strings end where the sourced depths say, units included
    box = got["strings"]["full"]["bounds"]
    assert box["min"][1] == pytest.approx(-8) and box["max"][1] == pytest.approx(2)
    assert got["ground"]["full"]["bounds"]["min"][1] == 0 and got["ground"]["full"]["bounds"]["max"][1] == pytest.approx(0.8)
    assert len(got["sensors"]["full"]["offsets"]) == 200
    assert all(math.hypot(*p) == pytest.approx(2.9 - 0.15) for p in got["sensors"]["full"]["offsets"])


def test_sensors_sit_inside_the_walls_of_a_vessel() -> None:
    got = _node(r"""
const host = { kind: 'tube', axis: 'y', r0: 4, r1: 5, z0: -6, z1: 6, closed: true };
console.log(JSON.stringify(S.solidsOf({ kind: 'surface_units', on: 'tank', count: 400, unit_d: 0.2 },
  { hostGeom: host }).instances.offsets));
""")
    assert max(abs(p[1]) for p in got) == pytest.approx(6 - 1 - 0.1)  # inside the end walls
    assert max(math.hypot(p[0], p[2]) for p in got) == pytest.approx(4 - 0.1)


def test_a_ring_of_units_on_top_of_an_upright_tube() -> None:
    got = _node(r"""
const host = { kind: 'tube', axis: 'y', r0: 0, r1: 1.8, z0: -0.6, z1: 0.6, at: [0, 0.6, 0] };
const geom = { kind: 'surface_units', on: 'w', face: 'top', count: 3, ring_radius: 1.2, unit_d: 0.2 };
const at = (cut) => S.solidsOf(geom, { cut, hostGeom: host }).instances.offsets;
console.log(JSON.stringify({ whole: at(false), cut: at(true) }));
""")
    assert len(got["whole"]) == len(got["cut"]) == 3  # none stands in the removed quarter
    for x, y, z in got["whole"]:
        assert math.hypot(x, z) == pytest.approx(1.2) and y == pytest.approx(1.1)


def test_flat_closed_vessels_lying_down() -> None:
    got = _node(r"""
const geom = { kind: 'tube', axis: 'x', r0: 4, r1: 5, z0: -11, z1: 11, closed: true };
const b = { layers: [{ id: 'v', name: 'v', role: 'magnet', geom }], bounds: { min: [-11, -5, -5], max: [11, 5, 5] } };
console.log(JSON.stringify(['end', 'side'].map((view) => F.flatOutlines(b, { view })[0].shapes)));
""")
    end, side = got
    assert len(end) == 1  # one outline with the walls all round: the ends are closed
    assert sorted({p[0] for p in end[0]["hole"]}) == [-10, 10]
    assert max(math.hypot(*p) for p in side[0]["hole"]) == pytest.approx(4)  # through the middle: a ring


def test_flat_thins_sensors_so_the_inside_shows() -> None:
    """A wall of thousands of sensors would hide everything in a flat drawing: only those near
    the middle section are drawn, at most 400 a layer, and the drawing says so."""
    got = _node(r"""
const tank = { id: 't', name: 't', role: 'cryostat', geom: { kind: 'tube', axis: 'y', r0: 19, r1: 20, z0: -20, z1: 20, closed: true } };
const pmts = { id: 'p', name: 'p', role: 'photodetectors', geom: { kind: 'surface_units', on: 't', count: 30000, unit_d: 0.5 } };
const few = { ...pmts, geom: { ...pmts.geom, count: 100 } };
const b = (l) => ({ name: 'a', template: 'water-tank', frame: {}, bounds: { min: [-20, -20, -20], max: [20, 20, 20] }, layers: [tank, l] });
const many = F.flatSvg(b(pmts), { width: 336 });
const some = F.flatSvg(b(few), { width: 336 });
console.log(JSON.stringify({ thinned: many.thinned, dots: many.svg.split('<circle').length - 1, svg: many.svg.length,
  words: many.svg.includes('Sensors are thinned'), few: some.thinned, all: some.svg.split('<circle').length - 1 }));
""")
    assert got["thinned"][1] == 30000 and got["thinned"][0] <= 400
    assert got["dots"] <= 401 and got["svg"] < 60_000 and got["words"]  # 401: the person's head
    assert got["few"] is None and got["all"] > 90


def test_flat_bus_and_building_stand_beside_the_model() -> None:
    got = _node(r"""
const b = input.collider;
const plain = F.flatSvg(b, { width: 700, height: 500 });
const figures = F.flatSvg(b, { width: 700, height: 500, figures: true });
console.log(JSON.stringify({ plain: plain.svg, figures: figures.svg, ratio: figures.pxPerM / plain.pxPerM }));
""", _bundles())
    assert 'data-figure="bus"' not in got["plain"] and 'data-figure="building"' not in got["plain"]
    assert 'data-figure="bus"' in got["figures"] and 'data-figure="building"' in got["figures"]
    assert got["ratio"] < 1 and "Bus, 12 m long" in got["figures"]


def test_flat_ground_stations_stay_visible() -> None:
    got = _node(r"""
const geom = { kind: 'ground_units', count: 100, spacing: 1500, unit_d: 3.6, unit_height: 1.2 };
const b = { name: 'a', template: 'surface-array', frame: {}, bounds: { min: [-8000, 0, -8000], max: [8000, 1.2, 8000] },
  layers: [{ id: 'st', name: 'st', role: 'photodetectors', geom }] };
console.log(JSON.stringify([F.flatSvg(b, { width: 336 }).svg, F.flatSvg(input.every_kind, { pxPerM: 20 }).svg]));
""", _bundles())
    far, near = got
    marks = re.findall(r'<path d="M[\d.]+ ([\d.]+)v-([\d.]+)h([\d.]+)v[\d.]+Z"', far)
    assert marks and all(float(tall) >= 4 and float(wide) >= 2 for _, tall, wide in marks)
    assert far.index("<line") < far.index("<g data-layer")  # the ground is under the stations
    assert "Stations are marked larger than they are." in far
    assert "marked larger" not in near  # at 20 px per metre they are drawn to scale


def test_the_innermost_part_holding_a_point() -> None:
    points = [[0.5, 0, 0], [1.22, 0, 0], [0, 1.5, 0], [-3.3, 0, 0], [0.5, 0, 12], [0.5, 0, -12], [50, 0, 0]]
    got = _node("console.log(JSON.stringify(input.points.map((p) => S.layerAt(input.bundle, p)?.id ?? null)));",
                {"bundle": _bundles()["collider"], "points": points})
    assert got == ["tracker", None, "ecal", "solenoid", "forward", "forward", None]
    # of two volumes holding a point, the smaller one, whatever their order in the record
    nested = _node("console.log(JSON.stringify([[0, 0, 0], [0, 4, 0]].map((p) => S.layerAt(input, p).id)));",
                   _bundles()["every_kind"])
    assert nested == ["sphere", "tube-y"]


def test_azimuth_sectors() -> None:
    """A sourced part of the circle: closed solids, the right angles, about every axis."""
    geoms = {
        "z": {"kind": "tube", "axis": "z", "r0": 4, "r1": 5, "z0": -3, "z1": 3, "phi_from": 80, "phi_to": 187},
        "y": {"kind": "tube", "axis": "y", "r0": 0, "r1": 2, "z0": 0, "z1": 1, "phi_from": 0, "phi_to": 90},
        "x": {"kind": "tube", "axis": "x", "r0": 1, "r1": 2, "z0": 0, "z1": 1, "phi_from": 90, "phi_to": 180},
        "low": {"kind": "tube", "axis": "z", "r0": 1, "r1": 2, "z0": 0, "z1": 1, "phi_from": 250, "phi_to": 320},
        "ball": {"kind": "sphere", "r0": 1, "r1": 2, "phi_from": 0, "phi_to": 180},
    }
    got = _node(MEASURE, geoms)
    at = lambda r, deg: (r * math.cos(math.radians(deg)), r * math.sin(math.radians(deg)))  # noqa: E731
    for name, part in got.items():
        assert part["full"]["open"] == 0 and part["cut"]["open"] == 0, name
    areas = {"z": math.pi * 9 * 6 * 107 / 360, "y": math.pi * 4 / 4, "x": math.pi * 3 / 4,
             "low": math.pi * 3 * 70 / 360, "ball": 4 / 3 * math.pi * 7 / 2}
    for name, volume in areas.items():
        assert got[name]["full"]["volume"] == pytest.approx(volume, rel=0.01), name
    # about z, from x towards y
    low, high = got["z"]["full"]["bounds"]["min"], got["z"]["full"]["bounds"]["max"]
    assert high[1] == pytest.approx(5) and high[0] == pytest.approx(at(5, 80)[0])
    assert low[0] == pytest.approx(-5) and low[1] == pytest.approx(at(5, 187)[1])
    # about y, from z towards x; about x, from y towards z
    assert got["y"]["full"]["bounds"]["min"] == pytest.approx([0, 0, 0])
    assert got["y"]["full"]["bounds"]["max"] == pytest.approx([2, 1, 2])
    assert got["x"]["full"]["bounds"]["min"] == pytest.approx([0, -2, 0])
    assert got["x"]["full"]["bounds"]["max"] == pytest.approx([1, 0, 2])
    # the cutaway takes only what the sector has in the quarter 0 to 90 degrees
    assert got["z"]["cut"]["volume"] == pytest.approx(math.pi * 9 * 6 * 97 / 360, rel=0.01)
    assert got["low"]["cut"]["volume"] == pytest.approx(got["low"]["full"]["volume"])
    assert got["y"]["cut"]["meshes"] == 0  # wholly inside the removed quarter


def test_plane_stacks_along_any_axis() -> None:
    base = {"kind": "planes", "x0": -4, "x1": 4, "y0": -3, "y1": 3, "z0": -5, "z1": 5, "count": 5, "thickness": 0.2}
    got = _node(r"""
console.log(JSON.stringify(['x', 'y', 'z'].map((axis) => {
  const geom = { ...input, axis };
  const s = S.solidsOf(geom);
  const cut = S.solidsOf(geom, { cut: true });
  return { offsets: s.instances.offsets, unit: S.boundsOf(s.instances.mesh.positions),
    cut: S.boundsOf(cut.instances.mesh.positions), bounds: S.geomBounds(geom),
    side: F.flatOutlines({ layers: [{ id: 'p', name: 'p', role: 'tracker', geom }] })[0].shapes.length,
    end: F.flatOutlines({ layers: [{ id: 'p', name: 'p', role: 'tracker', geom }] }, { view: 'end' })[0].shapes.length };
})));
""", base)
    for d, stack in enumerate(got):
        assert stack["bounds"] == {"min": [-4, -3, -5], "max": [4, 3, 5]}
        assert stack["unit"]["max"][d] == pytest.approx(0.1)
        assert [o[d] for o in stack["offsets"]] == pytest.approx(
            [low + 0.1 + i * (-2 * low - 0.2) / 4 for i, low in ((i, [-4, -3, -5][d]) for i in range(5))])
        assert all(o[e] == 0 for o in stack["offsets"] for e in range(3) if e != d)
    assert [(s["side"], s["end"]) for s in got] == [(1, 5), (5, 5), (5, 1)]


def test_sensor_faces() -> None:
    got = _node(r"""
const tube = { kind: 'tube', axis: 'y', r0: 4, r1: 5, z0: -6, z1: 6, closed: true };
const box = { kind: 'box', x0: -2, x1: 2, y0: -3, y1: 3, z0: -4, z1: 4 };
const ball = { kind: 'sphere', r0: 4, r1: 5 };
const run = (host, face) => S.solidsOf({ kind: 'surface_units', on: 'h', count: 101, unit_d: 0.2, face },
  { hostGeom: host }).instances.offsets;
console.log(JSON.stringify({ outer: run(tube, 'outer'), ends: run(tube, 'ends'), boxEnds: run(box, 'ends'),
  boxOuter: run(box, 'outer'), ballOuter: run(ball, 'outer') }));
""")
    radius = lambda p: math.hypot(p[0], p[2])  # noqa: E731
    assert all(len(v) == 101 for v in got.values())
    assert all(radius(p) == pytest.approx(5.1) or abs(p[1]) == pytest.approx(6.1) for p in got["outer"])
    assert max(radius(p) for p in got["outer"]) == pytest.approx(5.1)
    # ends: two discs inside the end walls, the odd one on top
    assert sorted({round(p[1], 6) for p in got["ends"]}) == [-4.9, 4.9]
    assert sum(p[1] > 0 for p in got["ends"]) == 51 and max(map(radius, got["ends"])) <= 3.9
    assert {round(p[2], 6) for p in got["boxEnds"]} == {-3.9, 3.9}
    assert max(abs(p[0]) for p in got["boxOuter"]) == pytest.approx(2.1)
    assert all(math.hypot(*p) == pytest.approx(5.1) for p in got["ballOuter"])


def test_flat_drawing_of_holes_sectors_and_sideways_gaps() -> None:
    got = _node(r"""
const one = (geom, view) => F.flatOutlines({ layers: [{ id: 'a', name: 'a', role: 'tracker', geom }] }, { view })[0].shapes;
const box = { kind: 'box', x0: -3, x1: 3, y0: -2, y1: 2, z0: 5, z1: 6, hole: [1, 0.5] };
const emcal = { kind: 'tube', axis: 'z', r0: 4, r1: 5, z0: -3, z1: 3, phi_from: 80, phi_to: 187 };
const phos = { ...emcal, phi_from: 300, phi_to: 340 };
const dipole = { kind: 'dipole', x0: -5, x1: 5, y0: -4, y1: 4, z0: -2, z1: 2, gap: 3, gap_axis: 'x' };
console.log(JSON.stringify({ boxSide: one(box, 'side'), boxEnd: one(box, 'end'), emcalSide: one(emcal, 'side'),
  emcalEnd: one(emcal, 'end'), phosSide: one(phos, 'side'), dipoleEnd: one(dipole, 'end'), dipoleSide: one(dipole, 'side') }));
""")
    span = lambda points, d: (min(p[d] for p in points), max(p[d] for p in points))  # noqa: E731
    assert [span(s["points"], 1) for s in got["boxSide"]] == [(0.25, 2), (-2, -0.25)]
    assert span(got["boxEnd"][0]["hole"], 0) == (-0.5, 0.5) and span(got["boxEnd"][0]["hole"], 1) == (-0.25, 0.25)
    assert [span(s["points"], 1) for s in got["emcalSide"]] == [(4, 5)]  # 90 degrees is covered, 270 is not
    ring = got["emcalEnd"][0]["points"]
    assert span(ring, 1)[1] == pytest.approx(5) and span(ring, 0)[0] == pytest.approx(-5)
    assert span(ring, 1)[0] > -0.7 and span(ring, 0)[1] < 0.9
    assert span(got["phosSide"][0]["points"], 1)[1] < 0  # met by neither half: its silhouette, below the beam
    assert span(got["dipoleEnd"][0]["hole"], 0) == (-1.5, 1.5)
    assert len(got["dipoleSide"]) == 1


def test_a_dipole_gap_opens_across_its_gap_axis() -> None:
    got = _node(r"""
console.log(JSON.stringify(['x', 'y'].map((gap_axis) => S.solidsOf({ kind: 'dipole', x0: -5, x1: 5, y0: -4, y1: 4,
  z0: -2, z1: 2, gap: 6, gap_axis }).meshes.slice(1).map((m) => S.boundsOf([m])))));
""")
    for coils, d in zip(got, (0, 1)):  # the two coils lie on the two faces of the gap
        assert sorted(c["min"][d] for c in coils)[0] == pytest.approx(-3)
        assert sorted(c["max"][d] for c in coils)[1] == pytest.approx(3)
        assert all(c["max"][1 - d] - c["min"][1 - d] > 2 for c in coils)


# ------------------------------------------------------------------ palette

SPEC_ROLES = ["beam_pipe", "tracker", "particle_id", "em_calorimeter", "hadron_calorimeter", "magnet", "muon_system",
              "target_volume", "photodetectors", "detector_units", "veto", "shielding", "cryostat", "support", "cavern"]


def _luminance(colour: str) -> float:
    channel = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    r, g, b = (c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channel)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _contrast(a: str, b: str) -> float:
    high, low = sorted((_luminance(a), _luminance(b)), reverse=True)
    return (high + 0.05) / (low + 0.05)


def test_palette_contrast() -> None:
    palette = _node("""console.log(JSON.stringify({ roles: P.ROLES,
      standard: P.stageColours('standard'), projector: P.stageColours('projector') }));""")
    assert list(palette["roles"]) == SPEC_ROLES
    if hasattr(schema, "MODEL_ROLES"):
        assert set(schema.MODEL_ROLES) == set(palette["roles"])
    # the stage backgrounds are the page's own surfaces
    for theme, css in (("standard", "atlas.css"), ("projector", "classroom.css")):
        text = (ATLAS / css).read_text(encoding="utf-8")
        for key, token in (("background", "paper"), ("backgroundAlt", "panel-2")):
            assert palette[theme][key] == re.search(rf"--{token}:\s*(#[0-9a-f]{{6}})", text)[1]
    for theme, key in (("standard", "dark"), ("projector", "projector")):
        stage = palette[theme]
        for background in (stage["background"], stage["backgroundAlt"]):
            for role, entry in palette["roles"].items():
                assert _contrast(entry[key], background) >= 3, (role, theme, background)
            for name in ("selected", "person"):
                assert _contrast(stage[name], background) >= 3, (name, theme)
            assert _contrast(stage["text"], background) >= 4.5


# ------------------------------------------------------------------ flat drawing and words


def test_flat_drawing_is_to_scale() -> None:
    got = _node(r"""
const b = input.collider;
const side = F.flatOutlines(b);
const end = F.flatOutlines(b, { view: 'end' });
const svg = F.flatSvg(b, { width: 700, height: 500, hidden: ['yoke'], selected: 'solenoid' });
const fixed = F.flatSvg(input.every_kind, { pxPerM: svg.pxPerM });
const path = F.flatSvg(b, { view: 'end', paths: [{ points: [[0, 0], [30, 40]], dashed: true }] });
const all = ['side', 'end'].flatMap((view) => Object.values(input).map((x) => F.flatSvg(x, { view, theme: 'projector', width: 336 })));
console.log(JSON.stringify({ side, end, svg, fixed, path, all: all.map((a) => ({ svg: a.svg, width: a.width })) }));
""", _bundles())
    extent = lambda layer, d: (  # noqa: E731
        min(p[d] for s in layer["shapes"] for p in s["points"]), max(p[d] for s in layer["shapes"] for p in s["points"]))
    side = {layer["id"]: layer for layer in got["side"]}
    assert extent(side["solenoid"], 0) == (-6.25, 6.25) and extent(side["solenoid"], 1) == (-3.462, 3.462)
    assert extent(side["forward"], 0) == (-12.85, 12.85)  # mirrored: both ends
    assert [s["points"][0][1] for s in side["solenoid"]["shapes"]] == [3.15, -3.15]  # the bore is left open
    end = {layer["id"]: layer for layer in got["end"]}
    ring = end["solenoid"]["shapes"][0]
    assert max(math.hypot(*p) for p in ring["points"]) == pytest.approx(3.462)
    assert max(math.hypot(*p) for p in ring["hole"]) == pytest.approx(3.15)
    areas = [layer["area"] for layer in got["side"]]
    assert areas == sorted(areas, reverse=True)

    svg, k = got["svg"]["svg"], got["svg"]["pxPerM"]
    assert got["svg"]["width"] <= 700 and got["svg"]["height"] <= 500
    assert 'data-layer="yoke"' not in svg
    assert re.search(r'data-layer="endcaps" data-ghost="1"', svg) and "stroke-dasharray" in svg
    person = re.search(r'data-figure="person"[^>]*><path d="M([^"]+)Z"/><circle cx="[\d.]+" cy="([\d.]+)" r="([\d.]+)"', svg)
    feet = max(float(pair.split()[1]) for pair in person[1].split("L"))
    assert (feet - (float(person[2]) - float(person[3]))) / k == pytest.approx(1.8, rel=0.01)
    bar = re.search(r'data-scalebar="([\d.]+)" d="M[\d.]+ [\d.]+v8h([\d.]+)v-8"', svg)
    assert float(bar[2]) / float(bar[1]) == pytest.approx(k, rel=0.001)
    assert "Person, 1.8 m" in svg and "Faint parts have no fully sourced size." in svg
    assert 'aria-label="Fixture collider is a made-up model for tests."' in svg
    assert got["fixed"]["pxPerM"] == k
    # a path drawn over the end view stays inside the picture
    points = [tuple(map(float, p.split(","))) for p in re.search(r'data-path points="([^"]+)"', got["path"]["svg"])[1].split()]
    assert all(0 <= x <= got["path"]["width"] and 0 <= y <= got["path"]["height"] for x, y in points)
    for drawing in got["all"]:
        assert drawing["width"] <= 336 and not re.search(r"NaN|Infinity|undefined", drawing["svg"])


def test_walk_words_say_in_only_for_a_part_that_holds_the_walker() -> None:
    got = _node(r"""
const lhcb = { template: 'forward-spectrometer', frame: { origin: 'The collision point. z points along the beam.' } };
const tank = { name: 'Tank of one station' };
console.log(JSON.stringify([
  D.walkText(4.7, tank, 'facing'), D.walkText(4.7, tank, 'inside'),
  D.walkText(14, { name: 'Muon station M1' }, 'facing', D.beamZero(lhcb)),
  D.walkNote(14, 'facing', D.beamZero(lhcb)), D.walkLabel(lhcb), D.beamZero({ template: 'collider-barrel' }),
  D.walkButtonWords(lhcb), D.walkButtonWords({ template: 'collider-barrel' }),
]));
""", _bundles())
    assert got == [
        "4.7 m, facing the tank of one station",
        "4.7 m, in the tank of one station",
        "Looking at a point 14 m from the collision point",
        "Seen from beside the beam line, looking at a point 14 m from the collision point.",
        "Place along the beam",
        None,
        "Walk along the beam",
        "Walk in from the centre",
    ]


def test_shared_words() -> None:
    got = _node(r"""
const b = input.collider;
const solenoid = b.layers.find((l) => l.id === 'solenoid');
const ghost = b.layers.find((l) => l.ghost);
console.log(JSON.stringify([
  D.modelSubtitle(b), D.rowDetail(solenoid), D.rowDetail(ghost), D.announceLayer(solenoid),
  D.walkText(0.7, { name: 'Silicon strip tracker' }), D.walkText(12.34, null),
  D.walkText(2, { name: 'LXe target' }), D.walkText(3, { name: 'Super-Kamiokande inner tank' }),
  D.walkText(4, { name: 'Borexino inner vessel' }), D.walkText(5, { name: 'Daya Bay target' }),
  // down a beam line the eye faces the part, it is not in it
  D.walkText(0, { name: 'Main spectrometer vessel' }, 'facing'), D.walkText(1, null, 'facing'),
  D.walkText(2, { name: 'LXe target' }, 'inside'),
  D.walkNote(0, 'facing', 'the centre'), D.walkNote(3, 'inside'),
  D.walkNote(900, 'outside'),
  D.walkText(6, { name: 'Time Projection Chamber (TPC)' }), D.walkText(7, { name: 'One germanium crystal' }),
  D.walkText(8, { name: 'Muon system' }, 'facing'), D.walkText(9, { name: 'Muon system' }, 'outside'),
  D.walkText(10, null, 'facing'), D.walkText(11, null, 'outside'),
  D.listHeading('long-spectrometer'), D.listHeading('string-array'), D.listHeading('collider-barrel'),
  D.modelSubtitle({ ...b, size_text: 'about 12 m long, about 12 m across' }),
]));
""", _bundles())
    assert got == [
        "25.7 m long, 14 m across. 7 parts, 6 with sourced sizes.",
        "Magnet · 6.3 m inner diameter",
        "Muon system · size not sourced",
        "Superconducting solenoid. Magnet. 6.3 m inner diameter.",
        "0.7 m, in the silicon strip tracker",
        "12 m, between parts",
        "2 m, in the LXe target",
        "3 m, in the Super-Kamiokande inner tank",
        "4 m, in the Borexino inner vessel",
        "5 m, in the Daya Bay target",
        "0 m, facing the main spectrometer vessel",
        "1 m, between parts",
        "2 m, in the LXe target",
        "Seen from beside the beam line, looking at a point 0 m from the centre.",
        "Seen from inside, 3 m from the centre.",
        "Seen from outside the detector, 900 m from the centre.",
        "6 m, in the Time Projection Chamber (TPC)",
        "7 m, in one germanium crystal",
        "8 m, facing the muon system",  # the eye is not in it: the slider says so, as the line under the stage does
        "9 m, outside the detector",
        "10 m, between parts",
        "11 m, outside the detector",
        "Parts, along the beam",
        "Parts",
        "Parts, from the inside out",
        "About 12 m long, about 12 m across. 7 parts, 6 with sourced sizes.",  # it opens the line
    ]


def test_the_slider_and_the_line_above_it_name_the_same_place_in_every_flagship() -> None:
    """Every part of every layered model, from inside, facing and outside, on both kinds of walk."""
    records = [json.loads(path.read_text(encoding="utf-8"))
               for path in sorted((ROOT / "data" / "atlas" / "models").glob("*.json"))]
    flagships = [r for r in records if r.get("level") == "layered"]
    assert len(flagships) >= 12
    got = _node(r"""
console.log(JSON.stringify(input.flatMap((m) => {
  const zero = D.beamZero(m);
  return ['inside', 'facing', 'outside'].flatMap((where) => [null, ...m.layers].map((layer) => (
    [m.template, where, layer?.name ?? null, D.walkText(3, layer, where, zero), D.whereWords(where, layer), zero])));
})));
""", [{"template": r["template"], "frame": r.get("frame"), "layers": [{"name": l["name"]} for l in r["layers"]]}
      for r in flagships])
    beams = 0
    for template, where, name, slider, line, zero in got:
        assert line.startswith("You are ") and line.endswith("."), line
        if template.endswith("-spectrometer"):
            beams += 1
            assert zero and slider == f"Looking at a point 3 m from {zero}", slider
            continue
        assert zero is None
        said = slider.removeprefix("3 m, ")
        if where == "outside":
            assert (said, line) == ("outside the detector", "You are outside the detector.")
        elif name is None:
            assert (said, line) == ("between parts", "You are between parts.")
        else:
            assert line == f"You are {said.replace('in ', 'inside ', 1) if where == 'inside' else said}."
    assert beams, "a spectrometer is among the flagships"


def test_the_slider_says_in_a_part_only_from_inside_it() -> None:
    got = _node(r"""
const part = { name: 'Pixel tracker, barrel' };
console.log(JSON.stringify(['inside', 'facing', 'outside'].flatMap((w) => [D.walkText(9.5, part, w), D.walkText(9.5, null, w)])));
""")
    assert got == [
        "9.5 m, in the pixel tracker, barrel", "9.5 m, between parts",
        "9.5 m, facing the pixel tracker, barrel", "9.5 m, between parts",
        "9.5 m, outside the detector", "9.5 m, outside the detector",
    ]
    assert not [text for text in got[2:] if "in the" in text]
    view = (ATLAS / "js" / "views" / "model.js").read_text(encoding="utf-8")
    assert "walkText(metres, layer, where, beamZero(bundle), context)" in view


def test_a_picture_saved_from_outside_does_not_say_inside() -> None:
    got = _node("console.log(JSON.stringify(['inside', 'facing', 'outside'].map((w) => D.walkNote(9.5, w))));")
    assert got == [
        "Seen from inside, 9.5 m from the centre.", "Seen from inside, 9.5 m from the centre.",
        "Seen from outside the detector, 9.5 m from the centre.",
    ]
    view = (ATLAS / "js" / "views" / "model.js").read_text(encoding="utf-8")
    assert "walkNote(metres, where, beamZero(bundle), context)" in view


def test_a_cylinder_is_left_by_radius_not_by_the_corner_of_its_box() -> None:
    bounds = {"min": [-4, -3, -4], "max": [4, 3, 4]}
    tank = {"kind": "tube", "axis": "y", "r0": 0, "r1": 4, "z0": -3, "z1": 3}
    box = {"kind": "box", "x0": -4, "x1": 4, "y0": -3, "y1": 3, "z0": -4, "z1": 4}
    got = _node(r"""
const eyes = [[3.5, 0, 3.5], [2, 0, 2], [0, 3.5, 0]];
console.log(JSON.stringify(input.map((b) => eyes.map((e) => S.outsideOutline(b, e)))));
""", [
        {"bounds": bounds, "envelope": {"geom": tank}, "layers": []},
        {"bounds": bounds, "layers": [{"geom": tank}]},
        {"bounds": bounds, "envelope": {"geom": box}, "layers": [{"geom": tank}]},
        {"bounds": bounds, "layers": [{"geom": {**tank, "r1": 1}}, {"geom": box}]},
    ])
    round_outline, box_outline = [True, False, True], [False, False, True]
    assert got == [round_outline, round_outline, box_outline, box_outline]


def test_the_pure_modules_import_no_three_and_touch_no_page() -> None:
    for module in MODULES:
        source = (MODEL3D / f"{module}.js").read_text(encoding="utf-8")
        imports = re.findall(r"""(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]""", source)
        assert not [spec for spec in imports if "three" in spec.lower() or "vendor" in spec], module
        code = re.sub(r"//.*", "", source)
        assert not re.search(r"\b(document\.|window\.|fetch\()", code), module


def test_flat_draws_the_bus_alone_below_15_m() -> None:
    got = _node(r"""
const b = input.collider;
const draw = (figures) => F.flatSvg(b, { width: 700, height: 500, figures });
console.log(JSON.stringify([draw('bus'), draw(true)].map(({ svg, pxPerM }) => ({ svg, pxPerM }))));
""", _bundles())
    bus, both = got
    assert 'data-figure="bus"' in bus["svg"] and "Bus, 12 m long" in bus["svg"]
    assert 'data-figure="building"' not in bus["svg"] and "Building" not in bus["svg"]
    assert bus["pxPerM"] >= both["pxPerM"]


def test_a_note_beside_a_size_is_in_a_readers_words():
    """The sources of a part show the note of its size without the names of data fields."""
    got = _node("""
const { layerClaims } = await import(%s);
const quantity = { value: 8, display: '8 m', note: 'Context only: no atlas entity depicts it.', sources: [] };
console.log(JSON.stringify(layerClaims({}, { id: 'a', facts: [{ label: 'Length', quantity }] })));
""" % json.dumps((MODEL3D / "layer-list.js").as_uri()), {})
    assert got[0]["note"] == "Context only: no Atlas record depicts it."
