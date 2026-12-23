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
//   box           x0, x1, y0, y1, z0, z1; wall (absent = solid; a walled box is closed)
//   planes        x0, x1, y0, y1 (one plane), z0, z1 (the stack), count (planes drawn,
//                 at most 400); thickness (absent = 0.3 of the pitch)
//   toroid        axis 'z', count, r0, r1, z0, z1
//   dipole        x0, x1, y0, y1, z0, z1, gap (opening in y)
//   strings       count, spacing, y0 (bottom), y1 (top), units_per_string, unit_d
//   ground_units  count, spacing, unit_d (default 1), unit_height (default unit_d / 3)
//   surface_units on (layer id), count, unit_d (default 0.3); needs that layer's geom

/** Choices that are drawings, not measurements. */
export const DRAWING = Object.freeze({
  segments: 72, // around a circle; a multiple of 4, so that the bounds are exact
  coilSection: 0.08, // toroid and dipole coil cross-section, of the outer size
  planeFill: 0.3, // a plane's thickness, of the pitch
  maxPlanes: 400,
  surfaceUnitM: 0.3,
  groundUnitM: 1,
  stringUnitFill: 0.04, // a string's unit without unit_d, of the spacing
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
 * Sweep a profile about an axis. `outer` and `inner` are equally long lists of [r, t]
 * from the low end to the high end; `cut` leaves out the quarter from 0 to 90 degrees.
 */
function revolve(outer, inner, { axis = 'z', cut = false, segments = DRAWING.segments } = {}) {
  const to = AXIS[axis];
  const full = Math.max(4, Math.round(segments / 4) * 4);
  const first = cut ? full / 4 : 0;
  const angle = (k) => ((k % full) / full) * TAU;
  const at = ([r, t], k) => to(r * Math.cos(angle(k)), r * Math.sin(angle(k)), t);
  const b = builder();
  const n = outer.length - 1;
  for (let k = first; k < full; k++) {
    for (let i = 0; i < n; i++) {
      b.quad(at(outer[i], k), at(outer[i], k + 1), at(outer[i + 1], k + 1), at(outer[i + 1], k));
      b.quad(at(inner[i], k + 1), at(inner[i], k), at(inner[i + 1], k), at(inner[i + 1], k + 1));
    }
    b.quad(at(inner[0], k), at(inner[0], k + 1), at(outer[0], k + 1), at(outer[0], k));
    b.quad(at(outer[n], k), at(outer[n], k + 1), at(inner[n], k + 1), at(inner[n], k));
  }
  if (cut) {
    for (let i = 0; i < n; i++) {
      b.quad(at(inner[i], first), at(outer[i], first), at(outer[i + 1], first), at(inner[i + 1], first));
      b.quad(at(outer[i], 0), at(inner[i], 0), at(inner[i + 1], 0), at(outer[i + 1], 0));
    }
  }
  return b.mesh();
}

/** An annular cylinder (r0 = 0: solid); `closed` adds end walls r1 - r0 thick. */
export function tubeSector({ r0 = 0, r1, z0, z1, axis = 'z', cut = false, closed = false, segments }) {
  const wall = r1 - r0;
  if (closed && r0 > 0 && z1 - z0 > 2 * wall) {
    return revolve(
      [[0, z0], [r1, z0], [r1, z1], [0, z1]],
      [[0, z0 + wall], [r0, z0 + wall], [r0, z1 - wall], [0, z1 - wall]],
      { axis, cut, segments },
    );
  }
  return revolve([[r1, z0], [r1, z1]], [[closed ? 0 : r0, z0], [closed ? 0 : r0, z1]], { axis, cut, segments });
}

/** A spherical shell (r0 = 0: a ball), poles on the y axis. */
export function sphereShell({ r0 = 0, r1, cut = false, segments }) {
  const bands = Math.max(4, Math.round((segments ?? DRAWING.segments) / 4) * 2);
  const profile = (r) => Array.from({ length: bands + 1 }, (_, i) => {
    const a = (i / bands) * Math.PI;
    return [i === 0 || i === bands ? 0 : r * Math.sin(a), -r * Math.cos(a)];
  });
  const outer = profile(r1);
  // A solid ball's inner profile is the axis itself, level by level with the outer one.
  const inner = r0 > 0 ? profile(r0) : outer.map(([, t]) => [0, t]);
  return revolve(outer, inner, { axis: 'y', cut, segments });
}

/** A frustum from r_from at z0 to r_to at z1, hollow when `wall` is given. */
export function cone({ r_from: from, r_to: to, z0, z1, wall = 0, axis = 'z', cut = false, segments }) {
  const hole = (r) => (wall > 0 ? Math.max(0, r - wall) : 0);
  return revolve([[from, z0], [to, z1]], [[hole(from), z0], [hole(to), z1]], { axis, cut, segments });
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

/** A box, hollow when `wall` is given; `cut` removes the quarter x > centre, y > centre. */
export function boxShell({ x0, x1, y0, y1, z0, z1, wall = 0, cut = false }) {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const hollow = wall > 0 && 2 * wall < Math.min(x1 - x0, y1 - y0, z1 - z0);
  const xs = [x0, x1];
  const ys = [y0, y1];
  const zs = [z0, z1];
  if (hollow) { xs.push(x0 + wall, x1 - wall); ys.push(y0 + wall, y1 - wall); zs.push(z0 + wall, z1 - wall); }
  if (cut) { xs.push(cx); ys.push(cy); }
  return gridSolid(xs, ys, zs, (x, y, z) => !(cut && x > cx && y > cy)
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

/**
 * A dipole magnet: a window-frame yoke open along z, and two flat saddle coils on the
 * faces of the gap. Returns [yoke, upper coil, lower coil].
 */
export function dipoleYoke({ x0, x1, y0, y1, z0, z1, gap, cut = false }) {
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

/**
 * The first n points of a triangular (centred hexagonal) grid with the given spacing,
 * nearest the middle first, then by angle from +x towards +z. Returns [[x, z], ...].
 * The order is exact in integers, so another language can reproduce it.
 */
export function hexGrid(n, spacing) {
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

/** Where the units of a `surface_units` layer sit: just inside its host layer. */
function surfacePoints(geom, host, d) {
  if (!host) throw new Error(`surface_units needs the geom of layer ${geom.on}`);
  const at = host.at ?? [0, 0, 0];
  if (host.kind === 'sphere') {
    const r = (host.r0 || host.r1) - d / 2;
    return { points: spiralOnSphere(geom.count, r).map((p) => add(p, at)), axis: 'y', centre: at };
  }
  if (host.kind === 'tube') {
    const axis = host.axis ?? 'z';
    const to = AXIS[axis];
    const wall = host.closed ? host.r1 - (host.r0 || host.r1) : 0;
    const mid = (host.z0 + host.z1) / 2;
    const points = spiralOnCylinder(geom.count, (host.r0 || host.r1) - d / 2, host.z1 - host.z0 - 2 * wall - d)
      // spiralOnCylinder stands on y: y is the axial coordinate.
      .map(([u, w, v]) => add(to(u, v, w + mid), at));
    return { points, axis, centre: add(to(0, 0, mid), at) };
  }
  if (host.kind === 'box') {
    const wall = host.wall ?? 0;
    const size = [host.x1 - host.x0, host.y1 - host.y0, host.z1 - host.z0].map((v) => v - 2 * wall - d);
    const centre = add([(host.x0 + host.x1) / 2, (host.y0 + host.y1) / 2, (host.z0 + host.z1) / 2], at);
    return { points: spreadOnBox(geom.count, size).map((p) => add(p, centre)), axis: 'z', centre };
  }
  throw new Error(`surface_units cannot sit on a ${host.kind}`);
}

// The two coordinates that are both positive in the removed quarter.
const QUARTER = { z: [0, 1], y: [2, 0], x: [1, 2] };

/** The centres of the planes of a stack, along z. */
export function planeCentres(geom) {
  const n = Math.min(geom.count, DRAWING.maxPlanes);
  const pitch = (geom.z1 - geom.z0) / n;
  const thickness = Math.min(geom.thickness ?? pitch * DRAWING.planeFill, pitch);
  // The first and last planes reach the ends of the stack.
  const step = n > 1 ? (geom.z1 - geom.z0 - thickness) / (n - 1) : 0;
  return { thickness, centres: Array.from({ length: n }, (_, i) => geom.z0 + thickness / 2 + i * step) };
}

/** String positions [[x, z]] and the heights of the units on each string. */
export function stringLayout(geom) {
  const d = geom.unit_d ?? geom.spacing * DRAWING.stringUnitFill;
  const n = geom.units_per_string ?? 0;
  const low = geom.y0 + d / 2;
  const span = geom.y1 - geom.y0 - d;
  return {
    d,
    strings: hexGrid(geom.count, geom.spacing),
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
  const moved = (...meshes) => { out.meshes = meshes.map((m) => offsetMesh(m, at)); return out; };
  switch (geom.kind) {
    case 'tube': return moved(tubeSector({ ...geom, cut, segments }));
    case 'sphere': return moved(sphereShell({ r0: geom.r0, r1: geom.r1, cut, segments }));
    case 'cone': return moved(cone({ ...geom, cut, segments }));
    case 'box': return moved(boxShell({ ...geom, cut }));
    case 'dipole': return moved(...dipoleYoke({ ...geom, cut }));
    case 'toroid': {
      const section = DRAWING.coilSection * 2 * geom.r1;
      const coils = [];
      for (let k = 0; k < geom.count; k++) {
        const phi = ((k + 0.5) / geom.count) * TAU;
        if (cut && Math.cos(phi) > 1e-9 && Math.sin(phi) > 1e-9) continue;
        coils.push(racetrack({ ...geom, section, phi }));
      }
      return moved(...coils);
    }
    case 'planes': {
      const { thickness, centres } = planeCentres(geom);
      const cx = (geom.x0 + geom.x1) / 2;
      const cy = (geom.y0 + geom.y1) / 2;
      const mesh = boxShell({ x0: geom.x0 - cx, x1: geom.x1 - cx, y0: geom.y0 - cy, y1: geom.y1 - cy,
        z0: -thickness / 2, z1: thickness / 2, cut });
      out.instances = { mesh, offsets: centres.map((z) => add([cx, cy, z], at)) };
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
      const kept = hexGrid(geom.count, geom.spacing).filter(([x, z]) => !(cut && x > 1e-9 && z > 1e-9));
      // A unit stands on the ground: its offset is the middle of its base.
      const mesh = tubeSector({ r1: d / 2, z0: 0, z1: h, axis: 'y', segments: 12 });
      out.instances = { mesh, offsets: kept.map(([x, z]) => add([x, 0, z], at)) };
      return out;
    }
    case 'surface_units': {
      const d = geom.unit_d ?? DRAWING.surfaceUnitM;
      const { points, axis, centre } = surfacePoints(geom, hostGeom, d);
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

/** Is the point inside this layer's volume (ignoring the cut)? Units and arrays: false. */
export function containsPoint(geom, point) {
  if (geom.mirror) {
    return containsPoint({ ...geom, mirror: false }, point) || containsPoint(reflected(geom), point);
  }
  const at = geom.at ?? [0, 0, 0];
  const p = [point[0] - at[0], point[1] - at[1], point[2] - at[2]];
  const axial = { x: 0, y: 1, z: 2 }[geom.axis ?? 'z'];
  const radius = Math.hypot(...p.filter((_, i) => i !== axial));
  switch (geom.kind) {
    case 'tube': return within(p[axial], geom.z0, geom.z1) && within(radius, geom.closed ? 0 : geom.r0 ?? 0, geom.r1);
    case 'toroid': return within(p[2], geom.z0, geom.z1) && within(radius, geom.r0, geom.r1);
    case 'cone': {
      const t = (p[axial] - geom.z0) / (geom.z1 - geom.z0);
      const r = geom.r_from + t * (geom.r_to - geom.r_from);
      return within(t, 0, 1) && within(radius, geom.wall ? r - geom.wall : 0, r);
    }
    case 'sphere': return within(Math.hypot(...p), geom.closed ? 0 : geom.r0 ?? 0, geom.r1);
    case 'box': case 'dipole': case 'planes':
      return within(p[0], geom.x0, geom.x1) && within(p[1], geom.y0, geom.y1) && within(p[2], geom.z0, geom.z1);
    default: return false;
  }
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
