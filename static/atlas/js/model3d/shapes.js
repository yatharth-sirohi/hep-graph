// shapes.js — the geometry of a built model (ontology A32), as plain arrays. Pure: no
// DOM, no fetch, no three.js, so that Node can test it. The 3D stage (scene.js) turns
// these arrays into buffers; flat.js draws the same numbers in two dimensions.
//
// A mesh is {positions: number[] (x, y, z, ...), indices: number[] (triangles)}. Every
// mesh is closed, with vertices welded and triangles wound outwards, so vertices are
// shared between faces: draw with flat shading (or call toNonIndexed first).
//
// THE `geom` OF A BUILT LAYER (metres; models.resolve writes it, everything here reads it).
// Every kind may carry `at: [x, y, z]` (added to all coordinates) and `mirror: true`
// (a second copy with the axial coordinate negated; z for boxes). Along its axis a round
// shape runs from z0 to z1, whatever the axis is called.
//   tube          axis 'x'|'y'|'z', r0 (0 = solid), r1, z0, z1; closed: true gives end
//                 walls r1 - r0 thick (a cylindrical vessel)
//   sphere        r0, r1; closed: true for a vessel
//   cone          axis, r_from (at z0), r_to (at z1), z0, z1; wall (absent = solid)
//   box           x0, x1, y0, y1, z0, z1; wall (absent = solid; a walled box is closed);
//                 hole [width, height]: a beam hole along z through the middle
//                 sheet: true: the depth is not sourced (a thin one is drawn and never said)
//                 open: true: an open frame whose opening is not sourced (drawn see-through)
//   planes        x0, x1, y0, y1, z0, z1 (the whole stack), axis 'x'|'y'|'z' (stacking,
//                 default 'z'), count (planes drawn, at most 400); thickness (absent =
//                 0.3 of the pitch). pitch (only when sourced): the planes stand exactly
//                 that far apart about the middle of the stack; without it the first
//                 and last planes reach the ends
//   toroid        axis 'z', count, r0, r1, z0, z1
//   dipole        x0, x1, y0, y1, z0, z1, gap, gap_axis 'x'|'y' (the direction across
//                 which the gap opens, default 'y'); open along z
//   strings       count, spacing, y0 (bottom), y1 (top), units_per_string, unit_d
//   ground_units  count, spacing, unit_d (default 1), unit_height (default unit_d / 3)
//                 Both may carry positions [[x, z]] (the published ones): the strings or
//                 stations stand there, and without it on a hexagonal grid at `spacing`
//                 (on a square one when ground_units say grid 'square')
//   surface_units on (layer id), count, unit_d (default 0.3), face 'inner' (default) |
//                 'outer' | 'ends' (both end faces, from inside); needs that layer's geom
//
// Tube, cone and sphere may cover part of the circle: phi_from, phi_to in degrees, about
// the shape's axis, from its first cross direction towards its second: x to y about z,
// z to x about y (spheres too), y to z about x.

/** Choices that are drawings, not measurements. */
export const DRAWING = Object.freeze({
  segments: 72, // around a circle; a multiple of 4, so that the bounds are exact
  coilSection: 0.08, // toroid and dipole coil cross-section, of the outer size
  planeFill: 0.3, // a plane's thickness, of the pitch
  maxPlanes: 400,
  surfaceUnitM: 0.3,
  groundUnitM: 1,
  stringUnitFill: 0.04, // a string's unit without unit_d, of the spacing
  // The most that is ever made for one layer, however large its count; the layer's
  // drawn_note says "Drawn as n of count" when there are more.
  maxArray: 5000, // strings or stations placed
  maxUnits: 30000, // sensors on one layer
  maxCoils: 64, // toroid coils
});

const TAU = Math.PI * 2;
const snap = (v) => Math.round(v * 1e7) || 0; // 0.1 micrometre; never -0

function builder() {
  const positions = [];
  const indices = [];
  const seen = new Map();
  const vertex = (p) => {
    const key = `${snap(p[0])},${snap(p[1])},${snap(p[2])}`;
    let i = seen.get(key);
    if (i === undefined) {
      i = positions.length / 3;
      positions.push(p[0], p[1], p[2]);
      seen.set(key, i);
    }
    return i;
  };
  const triangle = (a, b, c) => {
    const i = vertex(a);
    const j = vertex(b);
    const k = vertex(c);
    if (i !== j && j !== k && i !== k) indices.push(i, j, k);
  };
  return {
    positions,
    indices,
    triangle,
    quad(a, b, c, d) { triangle(a, b, c); triangle(a, c, d); },
    mesh: () => ({ positions, indices }),
  };
}

// Local (u, v, w) with w along the axis -> (x, y, z). Cyclic, so handedness is kept, and
// the quarter u > 0, v > 0 is x, y > 0 (axis z), z, x > 0 (axis y) or y, z > 0 (axis x).
const AXIS = {
  z: (u, v, w) => [u, v, w],
  y: (u, v, w) => [v, w, u],
  x: (u, v, w) => [w, u, v],
};

/**
 * The parts of the circle to draw, in degrees: [[from, to]], from the sourced sector
 * (absent: the whole circle), less the quarter from 0 to 90 when cut. A whole circle
 * that is not cut is the single closed loop (`closedLoop`).
 */
export function azimuthSpans(from, to, cut = false) {
  const whole = from === undefined || from === null || to - from >= 360 - 1e-9;
  if (whole) return { spans: [cut ? [90, 360] : [0, 360]], closedLoop: !cut };
  let spans = [[from, to]];
  if (cut) {
    for (const turn of [-720, -360, 0, 360]) {
      spans = spans.flatMap(([a, b]) => [[a, Math.min(b, turn)], [Math.max(a, turn + 90), b]])
        .filter(([a, b]) => b - a > 1e-9);
    }
  }
  return { spans, closedLoop: false };
}

/** The angles (degrees) a span is drawn through: its ends and every grid angle between. */
export function spanAngles([a, b], segments = DRAWING.segments) {
  const step = 360 / (Math.max(4, Math.round(segments / 4) * 4));
  const angles = [a];
  for (let k = Math.floor(a / step) + 1; k * step < b - 1e-9; k++) {
    if (k * step > a + 1e-9) angles.push(k * step);
  }
  angles.push(b);
  return angles;
}

/**
 * Sweep a profile about an axis. `outer` and `inner` are equally long lists of [r, t]
 * from the low end to the high end; `phi` is a sourced [from, to] in degrees; `cut`
 * leaves out the quarter from 0 to 90 degrees.
 */
function revolve(outer, inner, { axis = 'z', cut = false, segments = DRAWING.segments, phi = [] } = {}) {
  const to = AXIS[axis];
  const angle = (deg) => ((((deg % 360) + 360) % 360) / 360) * TAU;
  const at = ([r, t], deg) => to(r * Math.cos(angle(deg)), r * Math.sin(angle(deg)), t);
  const { spans, closedLoop } = azimuthSpans(phi[0], phi[1], cut);
  const b = builder();
  const n = outer.length - 1;
  for (const span of spans) {
    const angles = spanAngles(span, segments);
    for (let k = 0; k + 1 < angles.length; k++) {
      const [p, q] = [angles[k], angles[k + 1]];
      for (let i = 0; i < n; i++) {
        b.quad(at(outer[i], p), at(outer[i], q), at(outer[i + 1], q), at(outer[i + 1], p));
        b.quad(at(inner[i], q), at(inner[i], p), at(inner[i + 1], p), at(inner[i + 1], q));
      }
      b.quad(at(inner[0], p), at(inner[0], q), at(outer[0], q), at(outer[0], p));
      b.quad(at(outer[n], p), at(outer[n], q), at(inner[n], q), at(inner[n], p));
    }
    if (closedLoop) continue;
    const [first, last] = span;
    for (let i = 0; i < n; i++) {
      b.quad(at(inner[i], first), at(outer[i], first), at(outer[i + 1], first), at(inner[i + 1], first));
      b.quad(at(outer[i], last), at(inner[i], last), at(inner[i + 1], last), at(outer[i + 1], last));
    }
  }
  return b.mesh();
}

/** An annular cylinder (r0 = 0: solid); `closed` adds end walls r1 - r0 thick. */
export function tubeSector({
  r0 = 0, r1, z0, z1, axis = 'z', cut = false, closed = false, segments, phi_from: from, phi_to: upTo,
}) {
  const wall = r1 - r0;
  const phi = [from, upTo];
  if (closed && r0 > 0 && z1 - z0 > 2 * wall) {
    return revolve(
      [[0, z0], [r1, z0], [r1, z1], [0, z1]],
      [[0, z0 + wall], [r0, z0 + wall], [r0, z1 - wall], [0, z1 - wall]],
      { axis, cut, segments, phi },
    );
  }
  return revolve([[r1, z0], [r1, z1]], [[closed ? 0 : r0, z0], [closed ? 0 : r0, z1]], { axis, cut, segments, phi });
}

/** A spherical shell (r0 = 0: a ball), poles on the y axis. */
export function sphereShell({ r0 = 0, r1, cut = false, segments, phi_from: from, phi_to: upTo }) {
  const bands = Math.max(4, Math.round((segments ?? DRAWING.segments) / 4) * 2);
  const profile = (r) => Array.from({ length: bands + 1 }, (_, i) => {
    const a = (i / bands) * Math.PI;
    return [i === 0 || i === bands ? 0 : r * Math.sin(a), -r * Math.cos(a)];
  });
  const outer = profile(r1);
  // A solid ball's inner profile is the axis itself, level by level with the outer one.
  const inner = r0 > 0 ? profile(r0) : outer.map(([, t]) => [0, t]);
  return revolve(outer, inner, { axis: 'y', cut, segments, phi: [from, upTo] });
}

/** A frustum from r_from at z0 to r_to at z1, hollow when `wall` is given. */
export function cone({
  r_from: from, r_to: to, z0, z1, wall = 0, axis = 'z', cut = false, segments, phi_from: phi0, phi_to: phi1,
}) {
  const hole = (r) => (wall > 0 ? Math.max(0, r - wall) : 0);
  return revolve([[from, z0], [to, z1]], [[hole(from), z0], [hole(to), z1]], { axis, cut, segments, phi: [phi0, phi1] });
}

/** The closed surface of the filled cells of an axis-aligned grid. */
function gridSolid(xs, ys, zs, filled) {
  const lines = [xs, ys, zs].map((list) => [...list].sort((a, b) => a - b)
    .filter((v, i, all) => i === 0 || v - all[i - 1] > 1e-9));
  const size = lines.map((l) => l.length - 1);
  const inside = (c) => c.every((i, d) => i >= 0 && i < size[d])
    && filled(...c.map((i, d) => (lines[d][i] + lines[d][i + 1]) / 2));
  const b = builder();
  for (let i = 0; i < size[0]; i++) {
    for (let j = 0; j < size[1]; j++) {
      for (let k = 0; k < size[2]; k++) {
        const cell = [i, j, k];
        if (!inside(cell)) continue;
        for (let d = 0; d < 3; d++) {
          for (const side of [0, 1]) {
            const next = [...cell];
            next[d] += side ? 1 : -1;
            if (inside(next)) continue;
            const e = (d + 1) % 3;
            const f = (d + 2) % 3;
            const corner = (se, sf) => {
              const p = [0, 0, 0];
              p[d] = lines[d][cell[d] + side];
              p[e] = lines[e][cell[e] + se];
              p[f] = lines[f][cell[f] + sf];
              return p;
            };
            const face = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
            if (!side) face.reverse();
            b.quad(...face);
          }
        }
      }
    }
  }
  return b.mesh();
}

/**
 * A box, hollow when `wall` is given, with a `hole` [width, height] through it along z;
 * `cut` removes the quarter where the two coordinates `quarter` (0 = x, 1 = y, 2 = z) are
 * both past the centre: x, y unless said otherwise.
 */
export function boxShell({ x0, x1, y0, y1, z0, z1, wall = 0, hole = null, cut = false, quarter = [0, 1] }) {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const mid = [cx, cy, (z0 + z1) / 2];
  const hollow = wall > 0 && 2 * wall < Math.min(x1 - x0, y1 - y0, z1 - z0);
  const xs = [x0, x1];
  const ys = [y0, y1];
  const zs = [z0, z1];
  if (hollow) { xs.push(x0 + wall, x1 - wall); ys.push(y0 + wall, y1 - wall); zs.push(z0 + wall, z1 - wall); }
  if (hole) { xs.push(cx - hole[0] / 2, cx + hole[0] / 2); ys.push(cy - hole[1] / 2, cy + hole[1] / 2); }
  if (cut) quarter.forEach((d) => [xs, ys, zs][d].push(mid[d]));
  return gridSolid(xs, ys, zs, (x, y, z) => !(cut && quarter.every((d) => [x, y, z][d] > mid[d]))
    && !(hole && Math.abs(x - cx) < hole[0] / 2 && Math.abs(y - cy) < hole[1] / 2)
    && !(hollow && x > x0 + wall && x < x1 - wall && y > y0 + wall && y < y1 - wall && z > z0 + wall && z < z1 - wall));
}

/**
 * One toroid coil: a rounded-rectangle loop in the plane that holds the z axis at angle
 * `phi`, between radii r0 and r1 and from z0 to z1, with a square section `section` wide.
 */
export function racetrack({ r0, r1, z0, z1, section, phi = 0 }) {
  const half = section / 2;
  const far = Math.sqrt(Math.max(r1 * r1 - half * half, 0)); // corners stay within r1
  const s = Math.min(section, (far - r0) / 2, (z1 - z0) / 2);
  const zc = (z0 + z1) / 2;
  const rc = (r0 + far) / 2;
  const loop = (inset) => {
    const hr = (far - r0) / 2 - inset;
    const hz = (z1 - z0) / 2 - inset;
    const bend = Math.max(Math.min((far - r0) / 2, (z1 - z0) / 2) * 0.9 - inset, 0);
    const points = [];
    [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([sr, sz], q) => {
      for (let i = 0; i <= 6; i++) {
        const a = (q + i / 6) * (Math.PI / 2);
        points.push([rc + sr * (hr - bend) + bend * Math.cos(a), zc + sz * (hz - bend) + bend * Math.sin(a)]);
      }
    });
    return points;
  };
  const outer = loop(0);
  const inner = loop(s);
  const c = Math.cos(phi);
  const d = Math.sin(phi);
  const at = ([r, z], t) => [r * c - t * d, r * d + t * c, z];
  const b = builder();
  for (let i = 0; i < outer.length; i++) {
    const j = (i + 1) % outer.length;
    // Loops run from +r towards +z; the thickness runs along +phi.
    b.quad(at(outer[j], -half), at(outer[i], -half), at(outer[i], half), at(outer[j], half));
    b.quad(at(inner[i], -half), at(inner[j], -half), at(inner[j], half), at(inner[i], half));
    b.quad(at(outer[i], half), at(inner[i], half), at(inner[j], half), at(outer[j], half));
    b.quad(at(inner[i], -half), at(outer[i], -half), at(outer[j], -half), at(inner[j], -half));
  }
  return b.mesh();
}

// x and y exchanged; the triangles are turned round, since exchanging two axes mirrors.
function transposed({ positions, indices }) {
  return {
    positions: positions.map((v, i) => positions[i + [1, -1, 0][i % 3]]),
    indices: indices.map((v, i) => indices[i + [0, 1, -1][i % 3]]),
  };
}

/**
 * A dipole magnet: a window-frame yoke open along z, and two flat saddle coils on the
 * faces of the gap, which opens across `gap_axis`. Returns [yoke, coil, coil].
 */
export function dipoleYoke({ x0, x1, y0, y1, z0, z1, gap, gap_axis: gapAxis = 'y', cut = false }) {
  if (gapAxis === 'x') {
    return dipoleYoke({ x0: y0, x1: y1, y0: x0, y1: x1, z0, z1, gap, cut }).map(transposed);
  }
  const width = x1 - x0;
  const height = y1 - y0;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  // The side limbs are as thick as the top and bottom ones (a drawing).
  let limb = (height - gap) / 2;
  if (limb >= width / 2) limb = width / 4;
  const removed = (x, y) => cut && x > cx && y > cy;
  const yoke = gridSolid(
    [x0, x0 + limb, cx, x1 - limb, x1], [y0, cy - gap / 2, cy, cy + gap / 2, y1], [z0, z1],
    (x, y) => !removed(x, y) && !(Math.abs(x - cx) < width / 2 - limb && Math.abs(y - cy) < gap / 2),
  );
  const open = width - 2 * limb;
  const s = Math.min(DRAWING.coilSection * Math.min(width, height), gap / 4, open / 4, (z1 - z0) / 4);
  const coil = (lo, hi) => gridSolid(
    [cx - open / 2, cx - open / 2 + s, cx, cx + open / 2 - s, cx + open / 2], [lo, hi], [z0, z0 + s, z1 - s, z1],
    (x, y, z) => !removed(x, y) && !(Math.abs(x - cx) < open / 2 - s && z > z0 + s && z < z1 - s),
  );
  return [yoke, coil(cy + gap / 2 - s, cy + gap / 2), coil(cy - gap / 2, cy - gap / 2 + s)];
}

/** Two units stand one each side of the middle, along z, so that the side view shows both. */
const pair = (spacing) => [[0, -spacing / 2], [0, spacing / 2]];

/**
 * The first n points of a triangular (centred hexagonal) grid with the given spacing,
 * nearest the middle first, then by angle from +x towards +z. Returns [[x, z], ...].
 * The order is exact in integers, so another language can reproduce it.
 */
export function hexGrid(count, spacing) {
  const n = Math.min(count, DRAWING.maxArray);
  if (n === 2) return pair(spacing);
  const reach = Math.ceil(Math.sqrt(n)) + 2;
  const points = [];
  for (let i = -2 * reach; i <= 2 * reach; i++) {
    for (let j = -reach; j <= reach; j++) {
      const x = i + j / 2;
      const z = (j * Math.sqrt(3)) / 2;
      points.push({ x, z, d: i * i + i * j + j * j, a: (Math.atan2(z, x) + TAU) % TAU });
    }
  }
  points.sort((p, q) => p.d - q.d || p.a - q.a);
  return points.slice(0, n).map((p) => [p.x * spacing, p.z * spacing]);
}

/**
 * The first n points of a square grid with the given spacing, in hexGrid's order:
 * nearest the middle first, then by angle from +x towards +z. Returns [[x, z], ...].
 */
export function squareGrid(count, spacing) {
  const n = Math.min(count, DRAWING.maxArray);
  if (n === 2) return pair(spacing);
  const reach = Math.ceil(Math.sqrt(n)) + 2;
  const points = [];
  for (let i = -reach; i <= reach; i++) {
    for (let j = -reach; j <= reach; j++) {
      points.push({ i, j, d: i * i + j * j, a: (Math.atan2(j, i) + TAU) % TAU });
    }
  }
  points.sort((p, q) => p.d - q.d || p.a - q.a);
  return points.slice(0, n).map((p) => [p.i * spacing, p.j * spacing]);
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** n points spread evenly over a sphere of radius r. */
export function spiralOnSphere(n, r) {
  return Array.from({ length: n }, (_, k) => {
    const y = 1 - (2 * (k + 0.5)) / n;
    const q = Math.sqrt(1 - y * y);
    return [r * q * Math.cos(k * GOLDEN), r * y, r * q * Math.sin(k * GOLDEN)];
  });
}

/** n points spread evenly (by area) over an upright cylinder: its wall and both ends. */
export function spiralOnCylinder(n, r, height) {
  const wall = Math.round((n * height) / (height + r));
  const top = Math.ceil((n - wall) / 2);
  const points = Array.from({ length: wall }, (_, k) => (
    [r * Math.cos(k * GOLDEN), (height * (k + 0.5)) / wall - height / 2, r * Math.sin(k * GOLDEN)]
  ));
  for (const [count, y] of [[top, height / 2], [n - wall - top, -height / 2]]) {
    for (let k = 0; k < count; k++) {
      const q = r * Math.sqrt((k + 0.5) / count);
      points.push([q * Math.cos(k * GOLDEN), y, q * Math.sin(k * GOLDEN)]);
    }
  }
  return points;
}

/** n points spread over the six faces of a box centred on the origin, by area. */
function spreadOnBox(n, size) {
  const faces = [];
  for (let d = 0; d < 3; d++) {
    const area = size[(d + 1) % 3] * size[(d + 2) % 3];
    for (const side of [-1, 1]) faces.push({ d, side, area });
  }
  const total = faces.reduce((sum, f) => sum + f.area, 0);
  const points = [];
  let done = 0;
  for (const face of faces) {
    const upTo = done + face.area;
    const count = Math.round((n * upTo) / total) - Math.round((n * done) / total);
    done = upTo;
    for (let k = 0; k < count; k++) {
      const p = [0, 0, 0];
      p[face.d] = (face.side * size[face.d]) / 2;
      // A low-discrepancy sequence: even cover without rows.
      p[(face.d + 1) % 3] = (((0.5 + k * 0.7548776662) % 1) - 0.5) * size[(face.d + 1) % 3];
      p[(face.d + 2) % 3] = (((0.5 + k * 0.5698402909) % 1) - 0.5) * size[(face.d + 2) % 3];
      points.push(p);
    }
  }
  return points;
}

/** A unit of 20 triangles (an icosahedron) of diameter d, centred on the origin. */
function ball(d) {
  const g = (1 + Math.sqrt(5)) / 2;
  const s = d / 2 / Math.hypot(1, g);
  const v = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g],
    [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]].map((p) => p.map((c) => c * s));
  const faces = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
    3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  return { positions: v.flat(), indices: faces };
}

const offsetMesh = (mesh, [dx, dy, dz]) => ({
  positions: mesh.positions.map((v, i) => v + [dx, dy, dz][i % 3]),
  indices: mesh.indices,
});
const add = (p, q) => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];

const ROUND = new Set(['tube', 'cone', 'toroid']);

/** The second copy of a mirrored shape, built by negating its axial coordinates. */
function reflected(geom) {
  const at = [...(geom.at ?? [0, 0, 0])];
  const i = ROUND.has(geom.kind) ? { x: 0, y: 1, z: 2 }[geom.axis ?? 'z'] : 2;
  at[i] = -at[i];
  const copy = { ...geom, at, mirror: false, z0: -geom.z1, z1: -geom.z0 };
  if (geom.kind === 'cone') { copy.r_from = geom.r_to; copy.r_to = geom.r_from; }
  return copy;
}

/** n points spread evenly over a disc of radius r, as [u, w]. */
const discSpiral = (n, r) => Array.from({ length: n }, (_, k) => {
  const q = r * Math.sqrt((k + 0.5) / n);
  return [q * Math.cos(k * GOLDEN), q * Math.sin(k * GOLDEN)];
});

/**
 * Where the units of a `surface_units` layer sit: just inside its host layer ('inner'),
 * just outside it ('outer'), or on the inside of its two end faces ('ends').
 */
function surfacePoints(geom, host, d) {
  if (!host) throw new Error(`surface_units needs the geom of layer ${geom.on}`);
  const face = geom.face ?? 'inner';
  const out = face === 'outer' ? 1 : -1;
  const at = host.at ?? [0, 0, 0];
  if (host.kind === 'sphere' && face !== 'ends') {
    const r = (face === 'outer' ? host.r1 : host.r0 || host.r1) + (out * d) / 2;
    return { points: spiralOnSphere(geom.count, r).map((p) => add(p, at)), axis: 'y', centre: at };
  }
  const half = [Math.ceil(geom.count / 2), Math.floor(geom.count / 2)];
  if (face === 'top') {
    // A ring just under the upper end of an upright tube. The first unit stands at 100
    // degrees from +z, so that of three none is in the quarter the cutaway removes.
    const y = host.z1 - (host.closed ? host.r1 - (host.r0 || host.r1) : 0) - d / 2;
    const points = Array.from({ length: geom.count }, (_, k) => {
      const a = ((100 + (360 * k) / geom.count) * Math.PI) / 180;
      return add([geom.ring_radius * Math.sin(a), y, geom.ring_radius * Math.cos(a)], at);
    });
    return { points, axis: 'y', centre: add([0, (host.z0 + host.z1) / 2, 0], at) };
  }
  if (host.kind === 'tube') {
    const axis = host.axis ?? 'z';
    const to = AXIS[axis];
    const wall = host.closed ? host.r1 - (host.r0 || host.r1) : 0;
    const mid = (host.z0 + host.z1) / 2;
    const r = (face === 'outer' ? host.r1 : host.r0 || host.r1) + (out * d) / 2;
    const height = host.z1 - host.z0 + (face === 'outer' ? d : -2 * wall - d);
    const points = face === 'ends'
      ? [1, -1].flatMap((side, i) => discSpiral(half[i], r).map(([u, v]) => add(to(u, v, mid + (side * height) / 2), at)))
      // spiralOnCylinder stands on y: y is the axial coordinate.
      : spiralOnCylinder(geom.count, r, height).map(([u, w, v]) => add(to(u, v, w + mid), at));
    return { points, axis, centre: add(to(0, 0, mid), at) };
  }
  if (host.kind === 'box') {
    const wall = face === 'outer' ? 0 : host.wall ?? 0;
    const size = [host.x1 - host.x0, host.y1 - host.y0, host.z1 - host.z0].map((v) => v + out * (2 * wall + d));
    const centre = add([(host.x0 + host.x1) / 2, (host.y0 + host.y1) / 2, (host.z0 + host.z1) / 2], at);
    const points = face === 'ends'
      ? [1, -1].flatMap((side, i) => Array.from({ length: half[i] }, (_, k) => [
        (((0.5 + k * 0.7548776662) % 1) - 0.5) * size[0],
        (((0.5 + k * 0.5698402909) % 1) - 0.5) * size[1],
        (side * size[2]) / 2,
      ]))
      : spreadOnBox(geom.count, size);
    return { points: points.map((p) => add(p, centre)), axis: 'z', centre };
  }
  throw new Error(`surface_units cannot sit on the ${face} of a ${host.kind}`);
}

// The two coordinates that are both positive in the removed quarter.
const QUARTER = { z: [0, 1], y: [2, 0], x: [1, 2] };

/** The centres of the planes of a stack, along its stacking axis. */
export function planeCentres(geom) {
  const axis = geom.axis ?? 'z';
  const [low, high] = [geom[`${axis}0`], geom[`${axis}1`]];
  const n = Math.min(geom.count, DRAWING.maxPlanes);
  const pitch = geom.pitch ?? (high - low) / n;
  const thickness = Math.min(geom.thickness ?? pitch * DRAWING.planeFill, pitch);
  if (geom.pitch) {
    const mid = (low + high) / 2;
    return { thickness, centres: Array.from({ length: n }, (_, i) => mid + (i - (n - 1) / 2) * pitch) };
  }
  // The first and last planes reach the ends of the stack.
  const step = n > 1 ? (high - low - thickness) / (n - 1) : 0;
  return { thickness, centres: Array.from({ length: n }, (_, i) => low + thickness / 2 + i * step) };
}

/** Where the strings or stations of an array stand, [[x, z]]. */
const arrayPoints = (geom) => (geom.positions
  ? geom.positions.slice(0, DRAWING.maxArray)
  : (geom.grid === 'square' ? squareGrid : hexGrid)(geom.count, geom.spacing));

/** String positions [[x, z]] and the heights of the units on each string. */
export function stringLayout(geom) {
  const d = geom.unit_d ?? geom.spacing * DRAWING.stringUnitFill;
  const strings = arrayPoints(geom);
  const n = Math.min(geom.units_per_string ?? 0, Math.floor(DRAWING.maxUnits / Math.max(strings.length, 1)));
  const low = geom.y0 + d / 2;
  const span = geom.y1 - geom.y0 - d;
  return {
    d,
    strings,
    heights: Array.from({ length: n }, (_, i) => (n > 1 ? low + (span * i) / (n - 1) : low + span / 2)),
  };
}

/**
 * Everything to draw for one layer:
 *   meshes     closed solids, each drawn once
 *   instances  null, or {mesh, offsets: [[x, y, z]]}: one unit mesh repeated
 *   lines      [[from, to]] (the strings of an array)
 * `cut` removes a quarter of real geometry, about the shape's own axis or centre: x, y > 0
 * for shapes along z, boxes, planes and dipoles; x, z > 0 for upright shapes, spheres and
 * arrays; y, z > 0 along x. Toroid coils and units whose centre is in the quarter go.
 * `hostGeom` is the geom of the layer named by surface_units' `on`.
 */
export function solidsOf(geom, { cut = false, hostGeom = null, segments } = {}) {
  if (geom.mirror) {
    const first = solidsOf({ ...geom, mirror: false }, { cut, hostGeom, segments });
    const second = solidsOf(reflected(geom), { cut, hostGeom, segments });
    return {
      meshes: [...first.meshes, ...second.meshes],
      instances: first.instances
        && { mesh: first.instances.mesh, offsets: [...first.instances.offsets, ...second.instances.offsets] },
      lines: [...first.lines, ...second.lines],
    };
  }
  const at = geom.at ?? [0, 0, 0];
  const out = { meshes: [], instances: null, lines: [] };
  // A sector that lies wholly in the removed quarter leaves nothing to draw.
  const moved = (...meshes) => {
    out.meshes = meshes.filter((m) => m.indices.length).map((m) => offsetMesh(m, at));
    return out;
  };
  switch (geom.kind) {
    case 'tube': return moved(tubeSector({ ...geom, cut, segments }));
    case 'sphere': return moved(sphereShell({ ...geom, cut, segments }));
    case 'cone': return moved(cone({ ...geom, cut, segments }));
    case 'box': return moved(boxShell({ ...geom, cut }));
    case 'dipole': return moved(...dipoleYoke({ ...geom, cut }));
    case 'toroid': {
      const section = DRAWING.coilSection * 2 * geom.r1;
      const coils = [];
      const n = Math.min(geom.count, DRAWING.maxCoils);
      for (let k = 0; k < n; k++) {
        const phi = ((k + 0.5) / n) * TAU;
        if (cut && Math.cos(phi) > 1e-9 && Math.sin(phi) > 1e-9) continue;
        coils.push(racetrack({ ...geom, section, phi }));
      }
      return moved(...coils);
    }
    case 'planes': {
      const { thickness, centres } = planeCentres(geom);
      const axis = geom.axis ?? 'z';
      const along = { x: 0, y: 1, z: 2 }[axis];
      const mid = [(geom.x0 + geom.x1) / 2, (geom.y0 + geom.y1) / 2, (geom.z0 + geom.z1) / 2];
      const half = [(geom.x1 - geom.x0) / 2, (geom.y1 - geom.y0) / 2, (geom.z1 - geom.z0) / 2];
      half[along] = thickness / 2;
      const mesh = boxShell({ x0: -half[0], x1: half[0], y0: -half[1], y1: half[1], z0: -half[2], z1: half[2],
        cut, quarter: QUARTER[axis] });
      out.instances = { mesh, offsets: centres.map((c) => add(mid.map((v, i) => (i === along ? c : v)), at)) };
      return out;
    }
    case 'strings': {
      const { d, strings, heights } = stringLayout(geom);
      const kept = strings.filter(([x, z]) => !(cut && x > 1e-9 && z > 1e-9));
      out.lines = kept.map(([x, z]) => [add([x, geom.y0, z], at), add([x, geom.y1, z], at)]);
      if (heights.length) {
        out.instances = { mesh: ball(d), offsets: kept.flatMap(([x, z]) => heights.map((y) => add([x, y, z], at))) };
      }
      return out;
    }
    case 'ground_units': {
      const d = geom.unit_d ?? DRAWING.groundUnitM;
      const h = geom.unit_height ?? d / 3;
      const kept = arrayPoints(geom).filter(([x, z]) => !(cut && x > 1e-9 && z > 1e-9));
      // A unit stands on the ground: its offset is the middle of its base.
      const mesh = tubeSector({ r1: d / 2, z0: 0, z1: h, axis: 'y', segments: 12 });
      out.instances = { mesh, offsets: kept.map(([x, z]) => add([x, 0, z], at)) };
      return out;
    }
    case 'surface_units': {
      const d = geom.unit_d ?? DRAWING.surfaceUnitM;
      const capped = { ...geom, count: Math.min(geom.count, DRAWING.maxUnits) };
      const { points, axis, centre } = surfacePoints(capped, hostGeom, d);
      const [a, b] = QUARTER[axis];
      const kept = points.filter((p) => !(cut && p[a] - centre[a] > 1e-9 && p[b] - centre[b] > 1e-9));
      out.instances = { mesh: ball(d), offsets: kept.map((p) => add(p, at)) };
      return out;
    }
    default: throw new Error(`unknown geom kind: ${geom.kind}`);
  }
}

/** {min, max} of a flat [x, y, z, ...] list, or of a list of meshes; null when empty. */
export function boundsOf(input) {
  const lists = typeof input[0] === 'number' ? [input] : input.map((m) => m.positions ?? m);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const list of lists) {
    for (let i = 0; i < list.length; i++) {
      const d = i % 3;
      if (list[i] < min[d]) min[d] = list[i];
      if (list[i] > max[d]) max[d] = list[i];
    }
  }
  return min[0] === Infinity ? null : { min, max };
}

/** {min, max} of everything solidsOf draws for a layer. */
export function geomBounds(geom, options) {
  const { meshes, instances, lines } = solidsOf(geom, options);
  const lists = meshes.map((m) => m.positions);
  if (lines.length) lists.push(lines.flat(2));
  if (instances && instances.offsets.length) {
    const unit = boundsOf(instances.mesh.positions);
    // The icosahedron is a little narrower than its nominal diameter: use the diameter.
    const round = geom.kind === 'strings' || geom.kind === 'surface_units';
    const half = round ? Math.hypot(...instances.mesh.positions.slice(0, 3)) : 0;
    const low = round ? [-half, -half, -half] : unit.min;
    const high = round ? [half, half, half] : unit.max;
    for (const p of instances.offsets) lists.push([...add(p, low), ...add(p, high)]);
  }
  return lists.length ? boundsOf(lists) : null;
}

const EPS = 1e-9;
const within = (v, lo, hi) => v >= lo - EPS && v <= hi + EPS;

const SHEET_REACH_M = 0.15;

/**
 * Plane stacks that fill the space of a stack with more planes (NOvA's blocks around its
 * planes): solid, neither could be seen, so these are drawn as their outlines only.
 */
export function outlineOnlyIds(bundle) {
  const stacks = bundle.layers.filter((l) => l.geom.kind === 'planes' && !l.ghost)
    .map((l) => ({ id: l.id, count: l.geom.count, box: geomBounds(l.geom) }));
  const volume = (min, max) => max.reduce((product, v, i) => product * Math.max(v - min[i], 0), 1);
  const shared = (a, b) => volume(a.min.map((v, i) => Math.max(v, b.min[i])), a.max.map((v, i) => Math.min(v, b.max[i])));
  return stacks.filter((a) => stacks.some((b) => b.count > a.count
    && shared(a.box, b.box) > 0.9 * Math.max(volume(a.box.min, a.box.max), volume(b.box.min, b.box.max))))
    .map((a) => a.id);
}

/** Is the point inside this layer's volume (ignoring the cut)? Units and arrays: false. */
export function containsPoint(geom, point) {
  if (geom.mirror) {
    return containsPoint({ ...geom, mirror: false }, point) || containsPoint(reflected(geom), point);
  }
  const at = geom.at ?? [0, 0, 0];
  const p = [point[0] - at[0], point[1] - at[1], point[2] - at[2]];
  const axial = { x: 0, y: 1, z: 2 }[geom.axis ?? 'z'];
  const radius = Math.hypot(...p.filter((_, i) => i !== axial));
  if (geom.phi_from !== undefined) {
    const [a, b] = QUARTER[geom.kind === 'sphere' ? 'y' : geom.axis ?? 'z'];
    const turn = (((Math.atan2(p[b], p[a]) * 180) / Math.PI - geom.phi_from) % 360 + 360) % 360;
    if (turn > geom.phi_to - geom.phi_from + 1e-7 && turn < 360 - 1e-7) return false;
  }
  if (geom.hole && Math.abs(p[0] - (geom.x0 + geom.x1) / 2) < geom.hole[0] / 2
    && Math.abs(p[1] - (geom.y0 + geom.y1) / 2) < geom.hole[1] / 2) return false;
  switch (geom.kind) {
    case 'tube': return within(p[axial], geom.z0, geom.z1) && within(radius, geom.closed ? 0 : geom.r0 ?? 0, geom.r1);
    case 'toroid': return within(p[2], geom.z0, geom.z1) && within(radius, geom.r0, geom.r1);
    case 'cone': {
      const t = (p[axial] - geom.z0) / (geom.z1 - geom.z0);
      const r = geom.r_from + t * (geom.r_to - geom.r_from);
      return within(t, 0, 1) && within(radius, geom.wall ? r - geom.wall : 0, r);
    }
    case 'sphere': return within(Math.hypot(...p), geom.closed ? 0 : geom.r0 ?? 0, geom.r1);
    case 'box': case 'dipole': case 'planes': {
      // A sheet's depth is a drawing: walking, it is met a step to either side.
      const pad = geom.sheet ? SHEET_REACH_M : 0;
      return within(p[0], geom.x0, geom.x1) && within(p[1], geom.y0, geom.y1)
        && within(p[2], geom.z0 - pad, geom.z1 + pad);
    }
    default: return false;
  }
}

/** The axis (0, 1 or 2) of a model whose outline is a cylinder, or null: its envelope is a
 * tube or, with no envelope, a whole tube about the middle reaches as far out as anything. */
function roundAxis({ envelope, layers, bounds: { min, max } }) {
  const axisOf = (geom) => ({ x: 0, y: 1, z: 2 }[geom.axis ?? 'z']);
  if (envelope) return envelope.geom.kind === 'tube' ? axisOf(envelope.geom) : null;
  const reaches = ({ geom }) => geom.kind === 'tube' && geom.phi_from === undefined
    && [0, 1, 2].every((i) => i === axisOf(geom) || (!(geom.at?.[i]) && geom.r1 >= 0.98 * Math.max(-min[i], max[i])));
  const outer = layers.find(reaches);
  return outer ? axisOf(outer.geom) : null;
}

/** Is the point past the model's outline? A cylinder is met by radius and length (the corners
 * of its box are outside it), anything else by its box. */
export function outsideOutline(bundle, point) {
  const { min, max } = bundle.bounds;
  const axis = roundAxis(bundle);
  const past = (i) => point[i] < min[i] || point[i] > max[i];
  if (axis === null) return point.some((_, i) => past(i));
  const radius = Math.max(...[0, 1, 2].filter((i) => i !== axis).flatMap((i) => [-min[i], max[i]]));
  return past(axis) || Math.hypot(...point.filter((_, i) => i !== axis)) > radius;
}

/** The innermost (smallest) visible layer of a built model holding the point, or null. */
export function layerAt(bundle, point, hidden = new Set()) {
  let best = null;
  let smallest = Infinity;
  for (const layer of bundle.layers) {
    if (hidden.has(layer.id) || !containsPoint(layer.geom, point)) continue;
    const box = geomBounds(layer.geom, { segments: 8 });
    const size = box.max.reduce((product, v, i) => product * (v - box.min[i]), 1);
    if (size < smallest) { smallest = size; best = layer; }
  }
  return best;
}
