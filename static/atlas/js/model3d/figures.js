// figures.js — the person, the bus and the building that stand beside every model
// (models 3.5). Their sizes are typical ones, not measurements of anything, and the
// viewer says so (WORDS.figuresNote). Meshes are three.js objects; where the figures
// stand is worked out by the pure `placeFigures`.

import {
  BufferAttribute, BufferGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments,
  Mesh, MeshLambertMaterial,
} from '../../vendor/three/three.module.min.js';
import { PERSON_HEIGHT_M } from '../views/scale-detectors.js';
import { WORDS } from './describe.js';
import { boxShell, sphereShell, tubeSector } from './shapes.js';

/** Left to right by size. `size` is [along x, height, along z], metres. */
export const FIGURES = Object.freeze([
  { id: 'person', label: WORDS.person, size: [0.5, PERSON_HEIGHT_M, 0.3] },
  { id: 'bus', label: WORDS.bus, size: [12, 3, 2.5] },
  { id: 'building', label: WORDS.building, size: [15, 30, 15] },
]);

/** A detector standing this share of the building's height or more would hide it from view. */
const HIDES = 0.6;

/** A footprint this many times longer than it is wide is a long, thin detector (a beam
 * line): seen at a slant, a building behind it has its far end drawn across its foot. */
const LONG_THIN = 2.5;

/** Half silhouettes to screen right at which the building behind a long, thin detector
 * stands: more than 1, because perspective draws what is further off nearer the middle. */
const ASIDE = 1.2;

/**
 * Where each figure's base centre goes, on the floor, outside the footprint `anchor`
 * ({min, max}) of what it stands beside: the person and the bus in a row towards screen
 * right of the first view; the building behind, a little to the right, so that the
 * detector stays the subject of the picture and the frame is not widened by 15 m of wall.
 * A detector tall enough to hide the building gets it clear of its silhouette instead; a
 * long, thin one a little further still. Not to screen left: with the bus at the right that
 * widens the frame and makes the detector smaller.
 * `right` is screen right on the ground, [x, z] of length 1.
 * Returns {person: [x, y, z], bus, building}.
 */
export function placeFigures(anchor, floor, right = [Math.SQRT1_2, -Math.SQRT1_2]) {
  const [rx, rz] = right;
  const back = [rz, -rx]; // away from the eye of the first view
  const centre = [(anchor.min[0] + anchor.max[0]) / 2, (anchor.min[2] + anchor.max[2]) / 2];
  const half = [(anchor.max[0] - anchor.min[0]) / 2, (anchor.max[2] - anchor.min[2]) / 2];
  // Beside something a few centimetres wide, the person stands close: the frame is the thing's.
  const widest = 2 * Math.max(...half);
  const gap = Math.min(Math.max(Math.min(0.6, 2 * widest), 0.04 * (half[0] + half[1])), 4);
  // Half the extent of a footprint along a direction on the ground.
  const reach = ([u, v], w, d) => (Math.abs(u) * w + Math.abs(v) * d) / 2;
  const silhouette = reach(right, 2 * half[0], 2 * half[1]);
  const at = (across, away) => [centre[0] + rx * across + back[0] * away, floor,
    centre[1] + rz * across + back[1] * away];
  const places = {};
  let along = silhouette;
  let deepest = reach(back, 2 * half[0], 2 * half[1]);
  for (const { id, size: [w, , d] } of FIGURES.slice(0, 2)) {
    const side = reach(right, w, d);
    along += gap + side;
    // Never inside: step on until the footprints part.
    while (Math.abs(at(along, 0)[0] - centre[0]) < half[0] + w / 2 + gap / 2
      && Math.abs(at(along, 0)[2] - centre[1]) < half[1] + d / 2 + gap / 2) along += gap;
    places[id] = at(along, 0);
    along += side;
    deepest = Math.max(deepest, reach(back, w, d));
  }
  const [{ size: [w, , d] }] = FIGURES.slice(2);
  const hides = anchor.max[1] - floor > HIDES * FIGURES[2].size[1];
  const long = Math.max(...half) > LONG_THIN * Math.min(...half);
  const clear = gap + reach(right, w, d);
  let across = 0.6 * silhouette;
  if (hides) across = silhouette + clear;
  else if (long) across = ASIDE * silhouette + clear;
  places.building = at(across, deepest + gap + reach(back, w, d));
  return places;
}

const box = (x0, x1, y0, y1, z0, z1) => boxShell({ x0, x1, y0, y1, z0, z1 });
const moved = ({ positions, indices }, [dx, dy, dz]) => ({
  positions: positions.map((v, i) => v + [dx, dy, dz][i % 3]), indices,
});

/** The closed solids of a figure standing with its base centre at the origin. */
function parts(id) {
  if (id === 'person') {
    const h = PERSON_HEIGHT_M;
    return [
      box(-0.17, -0.03, 0, 0.47 * h, -0.08, 0.08), box(0.03, 0.17, 0, 0.47 * h, -0.08, 0.08),
      box(-0.18, 0.18, 0.47 * h, 0.82 * h, -0.11, 0.11),
      box(-0.25, -0.19, 0.45 * h, 0.81 * h, -0.05, 0.05), box(0.19, 0.25, 0.45 * h, 0.81 * h, -0.05, 0.05),
      moved(sphereShell({ r1: 0.09 * h, segments: 12 }), [0, 0.91 * h, 0]),
    ];
  }
  if (id === 'bus') {
    const wheel = (x) => moved(tubeSector({ r1: 0.45, z0: -1.25, z1: 1.25, segments: 16 }), [x, 0.45, 0]);
    return [box(-6, 6, 0.6, 3, -1.22, 1.22), box(-5.4, 5.4, 1.7, 2.6, -1.25, 1.25), wheel(-4), wheel(4)];
  }
  return [box(-7.5, 7.5, 0, 30, -7.5, 7.5)];
}

// The ten floors of the building, as outlines around it (and its windows' posts).
function floorLines() {
  const points = [];
  const ring = (y) => {
    const c = [[-7.5, -7.5], [7.5, -7.5], [7.5, 7.5], [-7.5, 7.5]];
    c.forEach(([x, z], i) => points.push(x, y, z, c[(i + 1) % 4][0], y, c[(i + 1) % 4][1]));
  };
  for (let floor = 1; floor < 10; floor++) ring(floor * 3);
  return points;
}

/**
 * One figure as a Group (a mesh and its lines), its base centre at the origin.
 * `colours` is palette.stageColours(theme).
 */
export function buildFigure(id, colours) {
  const positions = [];
  const indices = [];
  for (const part of parts(id)) {
    const base = positions.length / 3;
    positions.push(...part.positions);
    indices.push(...part.indices.map((i) => i + base));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(indices);
  const colour = id === 'person' ? colours.person : colours.floor;
  const group = new Group();
  group.name = id;
  group.add(new Mesh(geometry, new MeshLambertMaterial({ color: colour, flatShading: true })));
  const edges = new EdgesGeometry(geometry, 30);
  const lines = [...edges.getAttribute('position').array, ...(id === 'building' ? floorLines() : [])];
  edges.dispose();
  const outline = new BufferGeometry();
  outline.setAttribute('position', new BufferAttribute(new Float32Array(lines), 3));
  group.add(new LineSegments(outline, new LineBasicMaterial({ color: id === 'person' ? colours.person : colours.edge })));
  return group;
}
