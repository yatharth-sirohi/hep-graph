// scene.js — the 3D stage (models 3.2 to 3.5, 3.7, 3.13): one WebGL canvas that draws
// built model bundles from shapes.js, with the figures for scale, the cutaway, the walk
// from the centre and a read-only debug hook. It renders on demand only: nothing runs at
// rest. The viewer (views/model.js) owns the page around it; import this module lazily.

import {
  BufferAttribute, BufferGeometry, Color, DirectionalLight, EdgesGeometry, Group, HemisphereLight,
  InstancedMesh, LineBasicMaterial, LineDashedMaterial, LineSegments, Matrix4, Mesh, MeshLambertMaterial,
  PerspectiveCamera, Points, PointsMaterial, Raycaster, Scene, Vector2, Vector3, WebGLRenderer,
} from '../../vendor/three/three.module.min.js';
import { OrbitControls } from '../../vendor/three/OrbitControls.js';
import { WORDS, canCut, opensCut } from './describe.js';
import { defaultFigures, personFramedTo } from './figure-sizes.js';
import { buildFigure, FIGURES, placeFigures } from './figures.js';
import { floorY } from './flat.js';
import { roleColour, stageColours } from './palette.js';
import { geomBounds, layerAt, outlineOnlyIds, outsideOutline, solidsOf } from './shapes.js';
import { tilePlan } from './tiles.js';

/** models.md item 23 / DECISIONS 23: the words for a container drawn see-through. */
export const SEE_THROUGH_NOTE = 'Drawn see-through so the parts inside can be seen. Its wall thickness is not sourced here.';

/** The words for a see-through part: a liquid has no wall to speak of. */
export const seeThroughNote = (layer) => (layer.role === 'target_volume'
  ? 'Drawn see-through so the parts inside can be seen.' : SEE_THROUGH_NOTE);

/** An array is open already: a cut would only take strings or stations away, so it starts closed. */
export const cutByDefault = (template) => !ARRAYS.has(template);

const DIRECTION = new Vector3(0.9, 0.55, 0.9).normalize();
// A spectrometer is a row along the beam: seen from further to the side, its parts do not
// stand behind one another.
const SIDE_ON = new Vector3(0.95, 0.45, 0.35).normalize();
const FOV = 45;
const MOVE_MS = 400;
const MARK_PX = 3; // a station smaller than this on screen is marked with a dot
const SPECK_PX = 5; // a figure lower than this on screen is said to be too small to see
const TINY_PART_PX = 12; // a chosen part smaller than this is offered "Go to this part"
const LOST_SPANS = 20; // and so is one this many times larger than the view is deep
const ARRAYS = new Set(['string-array', 'surface-array']);
// "In one room": a model smaller than this on screen, in both directions, is worth going to.
const SMALL_PX = 40;
const FEW_UNITS = 30; // an array of this many units or fewer shows every one of them at first
// Its tags take a second line rather than run past the picture (a narrow phone, large type).
const WRAPPING_TAG = { whiteSpace: 'normal', width: 'max-content', maxWidth: 'calc(100% - 4px)', boxSizing: 'border-box' };
const LIGHT_UNITS = 10000; // above this many units a model draws 8-triangle units, not 20
const MESH_PLANES = 16; // a stack of this few planes is drawn as solids with outlines
const OVERHANG = 0.01; // of a container's size on each axis: see seeThroughIds
const LOOK = [32, 24]; // the grid of rays that says which parts are in the picture

let disposedStages = 0;

// ------------------------------------------------------------------ pure helpers

const union = (boxes) => boxes.reduce((all, b) => (all ? {
  min: all.min.map((v, i) => Math.min(v, b.min[i])), max: all.max.map((v, i) => Math.max(v, b.max[i])),
} : b), null);
const shifted = (b, o) => ({ min: b.min.map((v, i) => v + o[i]), max: b.max.map((v, i) => v + o[i]) });
const corners = (b) => Array.from({ length: 8 }, (_, k) => new Vector3(
  k & 1 ? b.max[0] : b.min[0], k & 2 ? b.max[1] : b.min[1], k & 4 ? b.max[2] : b.min[2]));
const extents = (b) => b.max.map((v, i) => v - b.min[i]);

/** The boxes of each copy of a geom (two for a mirrored one). */
function copies(geom, hostGeom) {
  if (!geom.mirror) return [geomBounds(geom, { hostGeom, segments: 16 })];
  const at = [...(geom.at ?? [0, 0, 0])];
  const i = ['tube', 'cone', 'toroid'].includes(geom.kind) ? { x: 0, y: 1, z: 2 }[geom.axis ?? 'z'] : 2;
  at[i] = -at[i];
  return [
    geomBounds({ ...geom, mirror: false }, { hostGeom, segments: 16 }),
    geomBounds({ ...geom, mirror: false, at, z0: -geom.z1, z1: -geom.z0 }, { hostGeom, segments: 16 }),
  ];
}

// A solid with no wall of its own: nothing inside it can be seen unless it is see-through.
const isSolid = (g) => ((g.kind === 'tube' || g.kind === 'sphere') && !g.closed && !(g.r0 > 0))
  || (g.kind === 'box' && !g.wall);

/** The person is in every view; the bus and the building step aside while walking inside.
 * `shown` is {bus, building}, or true or false for both. */
export function figureShown(id, shown, walking) {
  return id === 'person' || (!walking && Boolean(shown === true || shown?.[id]));
}

// ------------------------------------------------------------------ the walk
//
// The eye starts near the centre, inside the quarter the cutaway removes, and backs out of it,
// looking at what it left: the two cut faces then show the parts nested in one another at every
// step. A spectrometer is a row along its beam instead, so it is walked down the beam, from
// the cut side. Where the eye stands and looks is worked out here, from the bundle alone.

/** Which walk a template gets: 'beam' down a spectrometer, else 'out' from the centre
 * ('up' out of a string array to the surface, 'ground' over an array laid on it). */
export function walkPathKind(template) {
  const kinds = {
    'forward-spectrometer': 'beam', 'long-spectrometer': 'beam', 'string-array': 'up', 'surface-array': 'ground',
  };
  return kinds[template] ?? 'out';
}

// The direction from the centre to the eye: into the removed quarter, whichever two axes a
// shape is cut across. Upright shapes are looked at from lower, to keep their floor in sight.
const OUT = {
  'collider-barrel': [0.66, 0.5, 0.56], 'lar-box': [0.6, 0.5, 0.62], 'plane-stack': [0.6, 0.5, 0.62],
  'string-array': [0.45, 0.77, 0.45], 'surface-array': [0.66, 0.36, 0.66],
};
const OUT_UPRIGHT = [0.66, 0.36, 0.66];
// How far along (in equal shares further out) a ground walk is at 0, 25, 50, 75 and 100 per cent.
const GROUND_PACE = [0, 0.1, 0.7, 0.87, 1];
/** Does `box` stand between the eye and a unit of half-width `half` at `at`? */
function blocks(box, eye, at, half) {
  let [lo, hi] = [0, 0.999];
  for (let i = 0; i < 3; i++) {
    const d = at[i] - eye[i] || 1e-9;
    const [a, b] = [(box.min[i] - half - eye[i]) / d, (box.max[i] + half - eye[i]) / d];
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  }
  return lo <= hi;
}
const unitVector = (v) => v.map((x) => x / Math.hypot(...v));

/** How far from the axis (or centre) each drawn part reaches, smallest first. */
function partReaches(bundle) {
  return bundle.layers.filter((l) => !l.ghost && l.geom.r1 !== undefined).map((l) => l.geom.r1).sort((a, b) => a - b);
}

/**
 * The eye, the point it looks at and the distance walked (metres) at a fraction of the path,
 * for a bundle drawn at the origin: {eye, at, distance}.
 */
export function walkPose(bundle, fraction) {
  const { min, max } = bundle.bounds;
  const half = [0, 1, 2].map((i) => Math.max(Math.abs(min[i]), Math.abs(max[i])));
  const kind = walkPathKind(bundle.template);
  if (kind === 'beam') {
    const along = fraction * max[2];
    const [w, h] = half;
    // the distance told to the reader is that of the point looked at
    const ahead = along + 1.2 * w;
    return { eye: [0.75 * w, 0.65 * h, along - 1.6 * w], at: [0, 0, ahead], distance: ahead };
  }
  const direction = unitVector(OUT[bundle.template] ?? OUT_UPRIGHT);
  let centre = [0, 0, 0];
  let near;
  let far;
  if (kind === 'up') {
    // the middle of the layer with most strings
    const main = bundle.layers.filter((l) => l.geom.kind === 'strings')
      .sort((a, b) => b.geom.count - a.geom.count)[0]?.geom;
    centre = [0, main ? (main.y0 + main.y1) / 2 : min[1] / 2, 0];
    far = 1.2 * -centre[1] / direction[1]; // out through the surface
    // (by the array's own width: a short array deep down is otherwise never entered)
    near = Math.min(0.08 * far, 0.5 * Math.max(half[0], half[2]));
  } else if (kind === 'ground') {
    // from beside the one station drawn in detail, well out over the array
    centre = [0, max[1] / 2, 0];
    far = 0.6 * Math.max(half[0], half[2]);
    near = Math.min(2.6 * Math.max(partReaches(bundle)[0] ?? 2, 1), 0.3 * far);
  } else {
    far = 1.3 * Math.max(...half);
    const reaches = partReaches(bundle);
    // close enough that the innermost parts fill the picture, far enough to see two of them
    near = Math.min(Math.max(1.2 * (reaches[1] ?? reaches[0] ?? 0), 0.06 * far), 0.3 * far);
    // a solid target at the centre is what the detector is for: the walk starts inside it
    const core = bundle.layers.find((l) => !l.ghost && l.geom.r1 !== undefined && l.geom.r1 === reaches[0]);
    if (core?.role === 'target_volume' && isSolid(core.geom)) near = Math.min(near, 0.8 * core.geom.r1);
    near = Math.min(near, 0.8 * Math.min(...half)); // and inside a flat or narrow one
  }
  // Each step is the same share further out. Over the ground the stations stand kilometres
  // apart: the walk stays by the one at first, then soon leaves the empty ground between them.
  const step = Math.min(Math.floor(4 * fraction), 3);
  const share = kind !== 'ground' ? fraction
    : GROUND_PACE[step] + (GROUND_PACE[step + 1] - GROUND_PACE[step]) * (4 * fraction - step);
  const distance = near * (far / near) ** share;
  // Leaving a string array the gaze lifts a little, so that the surface comes into the picture.
  const at = kind === 'up' ? [0, centre[1] * (1 - 0.4 * fraction), 0] : centre;
  // Over the ground the gaze steepens on the way out, or a sparse array is a line on the horizon.
  const gaze = kind === 'ground' ? unitVector([direction[0], direction[1] + 0.6 * fraction, direction[2]]) : direction;
  return { eye: centre.map((c, i) => c + gaze[i] * distance), at, distance };
}

/**
 * Where a pose of the walk is, as far as the numbers alone say: {layer, where}. `layer` holds
 * the eye (where: 'inside') or, down a spectrometer's beam, the point looked at ('facing').
 * With no such part, where is 'outside' past the model's outline and 'facing' short of it,
 * and the stage finds the part faced in its picture. `hidden` is the ids of the parts not shown.
 */
export function walkPlace(bundle, pose, hidden = new Set()) {
  const kind = walkPathKind(bundle.template);
  const beam = kind === 'beam';
  const layer = layerAt(bundle, beam ? pose.at : pose.eye, hidden);
  if (layer) return { layer, where: beam ? 'facing' : 'inside' };
  const { min, max } = bundle.bounds;
  // (over a ground array one is still among its stations, however high the eye; two stations
  // in a line make a box with no width: how far out counts, not which way)
  const [ex, , ez] = pose.eye;
  const past = Math.hypot(ex, ez) > Math.hypot(Math.max(-min[0], max[0]), Math.max(-min[2], max[2]));
  // (strings in one line make a box with no width too: within their reach and depth is among them)
  const line = kind === 'up' && Math.min(max[0] - min[0], max[2] - min[2]) === 0;
  let outside = !beam && outsideOutline(bundle, pose.eye);
  if (kind === 'ground') outside = past;
  else if (line) outside = past || pose.eye[1] < min[1] || pose.eye[1] > max[1];
  return { layer: null, where: outside ? 'outside' : 'facing' };
}

/**
 * A liquid (or ice) that would fill the walker's view from inside it, or a closed vessel's
 * walls: drawn see-through while walking, so that the parts around them show.
 */
export const opensOnWalk = ({ role, geom }) => Boolean(geom.closed) || (role === 'target_volume' && isSolid(geom));

/**
 * The layers of a bundle that are solid, have no sourced wall and enclose another layer:
 * the stage draws them see-through (SEE_THROUGH_NOTE).
 */
export function seeThroughIds(bundle) {
  const geoms = new Map(bundle.layers.map((l) => [l.id, l.geom]));
  const boxes = new Map(bundle.layers.map((l) => [l.id, copies(l.geom, geoms.get(l.geom.on) ?? null)]));
  return bundle.layers.filter((outer) => outer.geom.open || !outer.ghost && isSolid(outer.geom) && bundle.layers.some((inner) => {
    if (inner === outer) return false;
    // A part may stick out by 1 % of the outer one and still be hidden by it (DUNE's planes,
    // 14.10 m across in 14 m of argon); a vessel or shell that wraps it is not inside it.
    const hollow = inner.geom.closed || inner.geom.wall || inner.geom.r0 > 0;
    const slack = extents(union(boxes.get(outer.id))).map((size) => size * (hollow ? 1e-6 : OVERHANG));
    return boxes.get(inner.id).every((a) => boxes.get(outer.id).some((b) => (
      a.min.every((v, i) => v >= b.min[i] - slack[i]) && a.max.every((v, i) => v <= b.max[i] + slack[i]))));
  })).map((l) => l.id);
}

// ------------------------------------------------------------------ geometry

function meshGeometry(meshes) {
  const positions = [];
  const indices = [];
  for (const mesh of meshes) {
    const base = positions.length / 3;
    for (const v of mesh.positions) positions.push(v);
    for (const i of mesh.indices) indices.push(i + base);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(indices);
  return geometry;
}

/** An 8-triangle unit as wide as `mesh`, the 20-triangle ball of shapes.js. */
function octahedron(mesh) {
  const r = Math.hypot(...mesh.positions.slice(0, 3));
  return {
    positions: [r, 0, 0, -r, 0, 0, 0, r, 0, 0, -r, 0, 0, 0, r, 0, 0, -r],
    indices: [0, 2, 4, 2, 1, 4, 1, 3, 4, 3, 0, 4, 2, 0, 5, 1, 2, 5, 3, 1, 5, 0, 3, 5],
  };
}

function lineGeometry(positions, colours) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  if (colours) geometry.setAttribute('color', new BufferAttribute(new Float32Array(colours), 4));
  return geometry;
}

function disposeTree(root) {
  root.traverse((object) => {
    object.geometry?.dispose();
    for (const material of [object.material].flat()) material?.dispose();
    if (object.isInstancedMesh) object.dispose();
  });
  root.clear();
}

// A line drawn again one device pixel to the side, so that the chosen part's outline is 2 px.
function shiftedMaterial(colour, shift) {
  const material = new LineBasicMaterial({ color: colour });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uShift = { value: shift };
    shader.vertexShader = `uniform vec2 uShift;\n${shader.vertexShader.replace(
      '#include <fog_vertex>', '#include <fog_vertex>\ngl_Position.xy += uShift * gl_Position.w;')}`;
  };
  material.customProgramCacheKey = () => 'm3-shift';
  return material;
}

// ------------------------------------------------------------------ the stage

/**
 * createStage(container, {theme, models: [{bundle, offset}], reducedMotion, onPick,
 * onChange, view}) — see models.md 3.2. Throws when there is no WebGL2.
 *   onPick(layerId | null)  a press on the stage that did not turn it
 *   onChange(event)         {type: 'walk', walk} | {type: 'marks', enlarged, marked: [{unit, count}]} | {type: 'lost'}
 * With several models a layer id is "<slug>/<layer>". The stage sets window.__hepAtlasModel.
 * `room` is for two models side by side (views/room.js); it changes nothing when absent:
 * {places, figuresDefault, square, viewFrom, fov, names: {slug: words}}. The figures stand
 * at `places`, the floor is ruled in squares of `square` metres, each model carries its
 * name, and onChange gets {type: 'small', slug | null} for a model too small to see.
 */
export function createStage(container, {
  theme = 'standard', models, reducedMotion = false, onPick = () => {}, onChange = () => {}, view = 'model', room = null,
  // A flat view (Fire a particle): the direction to look from, no turning, a call after each picture.
  from = null, fixed = false, onDraw = () => {},
} = {}) {
  const lens = room?.fov ?? FOV; // a long lens keeps two models at one scale on screen
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
  const canvas = renderer.domElement;
  canvas.className = 'm3-canvas';
  Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%', touchAction: 'none' });
  const tagBox = document.createElement('div');
  tagBox.className = 'm3-tags';
  tagBox.setAttribute('aria-hidden', 'true');
  Object.assign(tagBox.style, { position: 'absolute', inset: '0', overflow: 'hidden', pointerEvents: 'none' });
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  container.append(canvas, tagBox);

  const scene = new Scene();
  const camera = new PerspectiveCamera(lens, 1, 0.1, 1000);
  // Bright enough that a lit face has about its role's own colour.
  scene.add(new HemisphereLight(0xffffff, 0x999999, 2.7));
  const lamp = new DirectionalLight(0xffffff, 1.2);
  lamp.position.set(-0.4, 0.7, 0.6);
  lamp.target.position.set(0, 0, -1);
  camera.add(lamp, lamp.target);
  scene.add(camera);

  const layerGroup = new Group();
  const lineGroup = new Group();
  const figureGroup = new Group();
  const floorGroup = new Group();
  const overlayGroup = new Group();
  scene.add(layerGroup, lineGroup, figureGroup, floorGroup, overlayGroup);

  // ---------------------------------------------------------------- the layers
  const several = models.length > 1;
  const layers = [];
  const units = models.reduce((n, { bundle }) => n + bundle.layers.reduce((sum, l) => sum
    + (l.geom.kind === 'surface_units' || l.geom.kind === 'ground_units' ? l.geom.count : 0)
    + (l.geom.kind === 'strings' ? l.geom.count * (l.geom.units_per_string ?? 0) : 0), 0), 0);
  for (const { bundle, offset = [0, 0, 0] } of models) {
    const geoms = new Map(bundle.layers.map((l) => [l.id, l.geom]));
    const through = new Set(seeThroughIds(bundle));
    const outlined = new Set(outlineOnlyIds(bundle));
    for (const layer of bundle.layers) {
      const hostGeom = geoms.get(layer.geom.on) ?? null;
      const box = shifted(geomBounds(layer.geom, { hostGeom }), offset);
      layers.push({
        id: several ? `${bundle.slug}/${layer.id}` : layer.id,
        layer, bundle, offset, hostGeom, box, visible: true, seeThrough: through.has(layer.id),
        outline: outlined.has(layer.id),
        opensOnWalk: opensOnWalk(layer),
        // (units on the ground are never cut away; the other views say themselves what they cut)
        cuttable: view === 'model' || view === 'room'
          ? layer.geom.kind !== 'ground_units' && (view === 'room' ? opensCut(bundle) : canCut(bundle)) : true,
        group: new Group(), edges: [], lines: [], enlarged: false, drawn: null, opacity: 1, colour: '',
      });
      layerGroup.add(layers.at(-1).group);
    }
  }
  // A grid station that stands where one station is drawn in detail gives way to it.
  const detailed = layers.filter((e) => e.layer.geom.kind === 'tube' && e.layer.geom.axis === 'y'
    && ARRAYS.has(e.bundle.template));
  const hidesUnit = (entry, x, z) => detailed.some((d) => d.bundle === entry.bundle && d.visible
    && Math.hypot(x - (d.layer.geom.at?.[0] ?? 0), z - (d.layer.geom.at?.[2] ?? 0)) < d.layer.geom.r1);

  // Larger parts are pushed back in depth, so that a part lying inside another one shows on
  // the faces they share (CMS's outer calorimeter rings in the yoke).
  const volume = (e) => extents(e.box).reduce((a, b) => a * Math.max(b, 1e-3), 1);
  [...layers].sort((a, b) => volume(a) - volume(b)).forEach((entry, rank) => { entry.rank = rank; });

  const modelBox = union(layers.map((e) => e.box));
  const size = Math.max(...extents(modelBox));
  const floor = Math.min(...models.map(({ bundle, offset = [0, 0, 0] }) => floorY(bundle) + offset[1]));
  // (in one room, one array is enough for the names to need the air above the ground)
  const isArray = models[room ? 'some' : 'every'](({ bundle }) => ARRAYS.has(bundle.template));

  // ---------------------------------------------------------------- figures
  // In an array the figures stand by the station drawn in detail, or by the middle: at the
  // array's edge, kilometres away, they would be beside nothing.
  const anchor = !isArray ? modelBox : union(detailed.map((e) => e.box))
    ?? { min: [-2, floor, -2], max: [2, floor, 2] };
  const direction = from ? new Vector3(...from).normalize()
    : room ? new Vector3(...room.viewFrom).normalize()
    : models.every(({ bundle }) => bundle.template === 'forward-spectrometer') ? SIDE_ON : DIRECTION;
  const across = Math.hypot(direction.x, direction.z);
  const places = room?.places ?? placeFigures(anchor, floor, [direction.z / across, -direction.x / across]);
  const figuresDefault = room?.figuresDefault ?? defaultFigures(size);
  let figuresShown = figuresDefault;
  const figureBoxes = Object.fromEntries(FIGURES.map(({ id, size: [w, h, d] }) => {
    const [x, y, z] = places[id];
    return [id, { min: [x - w / 2, y, z - d / 2], max: [x + w / 2, y + h, z + d / 2] }];
  }));
  const tags = FIGURES.map(({ id, label }) => {
    const element = document.createElement('div');
    element.className = 'm3-tag';
    element.dataset.figure = id;
    Object.assign(element.style, {
      position: 'absolute', left: '0', top: '0', padding: '1px 6px', borderRadius: '4px',
      // The page's smallest type size, which the Projector theme makes larger.
      font: 'var(--text-xs, 12px)/1.4 system-ui, sans-serif', whiteSpace: 'nowrap', border: '1px solid',
    });
    Object.assign(element.style, WRAPPING_TAG); // (the shared tag of three specks is long)
    tagBox.append(element);
    return { id, label, element };
  });
  // In one room each model carries its name, above it.
  const nameTags = models.filter(({ bundle }) => room?.names?.[bundle.slug]).map(({ bundle }) => {
    const element = document.createElement('div');
    element.className = 'm3-tag';
    element.dataset.model = bundle.slug;
    element.textContent = room.names[bundle.slug];
    Object.assign(element.style, {
      position: 'absolute', left: '0', top: '0', padding: '1px 6px', borderRadius: '4px',
      font: '600 var(--text-xs, 12px)/1.4 system-ui, sans-serif', whiteSpace: 'nowrap', border: '1px solid',
    });
    Object.assign(element.style, WRAPPING_TAG);
    tagBox.append(element);
    return { slug: bundle.slug, element };
  });
  let small = null; // the slug of a model too small to see in the view as framed
  // From an array's lifted tags down to the spot where the figures stand.
  const leader = document.createElement('div');
  leader.className = 'm3-leader';
  Object.assign(leader.style, { position: 'absolute', left: '0', top: '0', width: '1px', display: 'none' });
  tagBox.append(leader);

  // ---------------------------------------------------------------- state
  let themeName = theme;
  let colours = stageColours(themeName);
  const cutAtStart = models.some(({ bundle }) => opensCut(bundle));
  let cut = cutAtStart;
  let selected = null;
  let walk = null; // {fraction, yaw, pitch, saved}
  let renders = 0;
  let frameInfo = { drawCalls: 0, triangles: 0 };
  let queued = 0;
  let move = null;
  let destroyed = false;
  let userMoved = false;
  let marksSaid = '[]';

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !reducedMotion;
  controls.dampingFactor = 0.35;
  controls.minDistance = Math.min(size / 400, 1);
  // A short array far under its floor (two lines on the sea bed) is framed from as far as
  // its depth asks, not its own size.
  const reach = Math.max(size, floor - modelBox.min[1]);
  controls.maxDistance = reach * (room ? 100 : 12) + 400; // (a long lens stands far off)
  controls.maxPolarAngle = Math.PI * 0.98;
  controls.addEventListener('start', () => { userMoved = true; move = null; });
  controls.addEventListener('change', () => requestRender());
  if (fixed) {
    controls.enabled = false;
    canvas.style.touchAction = 'auto'; // a finger on the picture scrolls the page
  }

  function requestRender() {
    if (queued || destroyed) return;
    queued = requestAnimationFrame(frame);
  }

  function frame(now) {
    queued = 0;
    if (destroyed) return;
    let again = false;
    if (move) {
      move.start ??= now;
      const t = Math.min((now - move.start) / MOVE_MS, 1);
      const s = t * t * (3 - 2 * t);
      camera.position.lerpVectors(move.fromPosition, move.position, s);
      controls.target.lerpVectors(move.fromTarget, move.target, s);
      if (t >= 1) move = null; else again = true;
      controls.update();
    } else if (!walk && controls.update()) {
      again = true; // damping still settling
    }
    draw();
    if (again) requestRender();
  }

  // Near and far follow the camera: a station of 4 m is looked at inside 60 km of array.
  function setDepth() {
    const distance = walk ? walkPoint(walk.fraction).distance : camera.position.distanceTo(controls.target);
    camera.near = walk ? Math.max(distance / 200, 0.002)
      : Math.max(distance / 200, room ? distance - reach * 3 : 0, 0.002);
    camera.far = distance + reach * 14 + 1000;
    camera.updateProjectionMatrix();
  }

  function draw() {
    setDepth();
    markStations();
    renderer.render(scene, camera);
    frameInfo = { drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    renders += 1;
    placeTags();
    onDraw();
    if (room) findSmall();
  }

  /** What is laid over the model, for debug(): a track that says what it is, is listed. */
  function overlayReport() {
    const { children } = overlayGroup;
    if (!children.length) return null;
    const tracks = children.map((o) => o.userData.track).filter(Boolean);
    return tracks.length ? { objects: children.length, tracks } : { objects: children.length };
  }

  // ---------------------------------------------------------------- one room
  const boxOf = (slug) => union(layers.filter((e) => e.bundle.slug === slug).map((e) => e.drawn ?? e.box));

  /** What a model's name stands over: all of it, or, for one in a long row from front to back
   * (whose far end rises behind whatever stands there), its largest drawn part. */
  function tagBoxOf(slug) {
    const all = boxOf(slug);
    const [x, , z] = extents(all);
    if (z <= 3 * x) return all;
    const parts = layers.filter((e) => e.bundle.slug === slug && e.visible && !e.layer.ghost && e.drawn);
    const volume = (e) => extents(e.drawn).reduce((a, b) => a * b, 1);
    return parts.sort((a, b) => volume(b) - volume(a))[0]?.drawn ?? all;
  }

  /** A box's width and height on screen, CSS pixels. */
  function screenSize(box) {
    const points = corners(box).map((c) => project(c.toArray())).filter(Boolean);
    return [0, 1].map((i) => (points.length
      ? Math.max(...points.map((p) => p[i])) - Math.min(...points.map((p) => p[i])) : 0));
  }

  // Looked for only in a view the stage framed itself: going close to the small one must not
  // take the control for it away.
  function findSmall() {
    if (userMoved || move) return;
    const found = models.map(({ bundle }) => ({ slug: bundle.slug, px: Math.max(...screenSize(boxOf(bundle.slug))) }))
      .filter((m) => m.px < SMALL_PX).sort((a, b) => a.px - b.px)[0]?.slug ?? null;
    if (found === small) return;
    small = found;
    queueMicrotask(() => { if (!destroyed) onChange({ type: 'small', slug: found }); });
  }

  // ---------------------------------------------------------------- building the parts
  function build(entry) {
    disposeTree(entry.group);
    entry.edges = [];
    entry.lines = [];
    const { layer, offset, hostGeom } = entry;
    const geom = layer.geom;
    // In one room, a handful of units is never cut away: there is nothing to see inside.
    const whole = room && geom.kind === 'ground_units' && geom.count <= FEW_UNITS;
    const solids = solidsOf(geom, { cut: cut && entry.cuttable && !whole, hostGeom });
    let meshes = solids.meshes;
    let instances = solids.instances;
    if (instances && geom.kind === 'planes' && (entry.outline || instances.offsets.length <= MESH_PLANES)) {
      meshes = instances.offsets.map(([dx, dy, dz]) => ({
        positions: instances.mesh.positions.map((v, i) => v + [dx, dy, dz][i % 3]), indices: instances.mesh.indices,
      }));
      instances = null;
    }
    const measured = [];
    if (meshes.length) {
      const geometry = meshGeometry(meshes);
      const mesh = new Mesh(geometry, new MeshLambertMaterial({ flatShading: true }));
      mesh.visible = !entry.outline; // still there to be measured and picked
      entry.group.add(mesh);
      geometry.computeBoundingBox();
      measured.push({ min: geometry.boundingBox.min.toArray(), max: geometry.boundingBox.max.toArray() });
      const edges = new EdgesGeometry(geometry, 30);
      entry.edges = edges.getAttribute('position').array;
      edges.dispose();
    }
    let offsets = instances?.offsets ?? [];
    if (geom.kind === 'ground_units') offsets = offsets.filter(([x, , z]) => !hidesUnit(entry, x, z));
    if (offsets.length) {
      const light = units > LIGHT_UNITS && (geom.kind === 'surface_units' || geom.kind === 'strings');
      const unit = light ? octahedron(instances.mesh) : instances.mesh;
      const geometry = meshGeometry([unit]);
      const mesh = new InstancedMesh(geometry, new MeshLambertMaterial({ flatShading: true }), offsets.length);
      const matrix = new Matrix4();
      offsets.forEach(([x, y, z], i) => mesh.setMatrixAt(i, matrix.makeTranslation(x, y, z)));
      mesh.computeBoundingSphere();
      entry.group.add(mesh);
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox;
      for (const p of offsets) {
        measured.push({ min: min.toArray().map((v, i) => v + p[i]), max: max.toArray().map((v, i) => v + p[i]) });
      }
      if (geom.kind === 'ground_units') {
        const points = new Points(lineGeometry(offsets.flatMap(([x, y, z]) => [x, y + max.y, z])),
          new PointsMaterial({ size: MARK_PX * renderer.getPixelRatio(), sizeAttenuation: false }));
        points.userData.unit = max.x - min.x;
        points.visible = false;
        entry.group.add(points);
      }
    }
    entry.units = offsets.length;
    entry.lines = solids.lines.flat(2);
    for (const [a, b] of solids.lines) {
      measured.push({ min: a.map((v, i) => Math.min(v, b[i])), max: a.map((v, i) => Math.max(v, b[i])) });
    }
    entry.group.position.fromArray(offset);
    const drawn = union(measured);
    entry.drawn = drawn && shifted(drawn, offset);
  }

  // Thinner than a few thousandths of the model: the outline is what makes it visible.
  const isThin = ({ layer: { geom } }) => {
    const sides = geom.r1 !== undefined
      ? [geom.r1 - (geom.r0 ?? 0), geom.z1 === undefined ? Infinity : geom.z1 - geom.z0]
      : geom.x0 !== undefined && geom.kind === 'box' ? [geom.x1 - geom.x0, geom.y1 - geom.y0, geom.z1 - geom.z0]
        : [Infinity];
    return Math.min(...sides) < size * 0.004;
  };

  // ---- sees: light single units (views/sees.js) -- begin ------------------
  // unitStyles: layer id -> (index in the drawn order, place) => null (not drawn) | {colour, scale}.
  const unitStyles = new Map();
  const unitsOf = (entry) => entry.group.children.find((o) => o.isInstancedMesh);
  function paintUnits() {
    for (const entry of layers) {
      const style = unitStyles.get(entry.id);
      const mesh = style && unitsOf(entry);
      if (!mesh) continue;
      const geom = entry.layer.geom;
      const { offsets } = solidsOf(geom, { cut, hostGeom: entry.hostGeom }).instances;
      const matrix = new Matrix4();
      const colour = new Color();
      let lit = 0;
      offsets.forEach(([x, y, z], i) => {
        const made = style(i, [x, y, z]);
        const scale = made?.scale ?? 0;
        matrix.makeScale(scale, scale, scale).setPosition(x, y, z);
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, colour.set(made?.colour ?? 0x000000));
        if (made?.lit) lit += 1;
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.material.color.set(0xffffff); // the units' own colours, not the role's
      entry.lit = lit;
    }
  }
  // ---- sees -- end --------------------------------------------------------

  /** Materials, then the outlines of all layers as two line sets (few draw calls). */
  function restyle() {
    disposeTree(lineGroup);
    const solid = { positions: [], colours: [] };
    const dashed = { positions: [], colours: [] };
    for (const entry of layers) {
      const { layer, group } = entry;
      group.visible = entry.visible;
      const chosen = selected === entry.id;
      const faded = selected !== null && !chosen;
      const colour = roleColour(layer.role, themeName);
      let opacity = 1;
      if (layer.ghost) opacity = 0.15;
      else if (entry.seeThrough || (walk && entry.opensOnWalk)) opacity = chosen ? 0.35 : faded ? 0.08 : 0.18;
      else if (faded) opacity = 0.35;
      entry.opacity = opacity;
      entry.colour = colour;
      for (const object of group.children) {
        const material = object.material;
        material.color.set(colour);
        if (object.isPoints) continue;
        const clear = opacity < 1;
        if (material.transparent !== clear) material.needsUpdate = true;
        material.transparent = clear;
        material.opacity = opacity;
        material.depthWrite = !clear;
        material.polygonOffset = true;
        material.polygonOffsetFactor = 1 + entry.rank * 0.25;
        material.polygonOffsetUnits = 2 + entry.rank * 2;
      }
      if (!entry.visible) continue;
      const paint = (into, positions, hex, alpha) => {
        const c = new Color(hex);
        for (let i = 0; i < positions.length; i += 3) {
          into.positions.push(positions[i] + entry.offset[0], positions[i + 1] + entry.offset[1],
            positions[i + 2] + entry.offset[2]);
          into.colours.push(c.r, c.g, c.b, alpha);
        }
      };
      if (layer.ghost) {
        paint(dashed, entry.edges, chosen ? colours.selected : colour, chosen ? 1 : faded ? 0.25 : 0.6);
        if (chosen) paint(solid, entry.edges, colours.selected, 1);
      } else {
        const clear = entry.seeThrough || (walk && entry.opensOnWalk);
        const bright = (isThin(entry) || clear) && !entry.outline;
        paint(solid, entry.edges, bright ? colour : colours.edge, faded ? 0.35 : clear ? 0.8 : 1);
      }
      paint(solid, entry.lines, colour, unitStyles.has(entry.id) ? 0.16 : faded ? 0.35 : 0.9); // sees: faint strings
      if (chosen && entry.edges.length) {
        const ratio = renderer.getPixelRatio();
        const { x, y } = renderer.getSize(new Vector2()).multiplyScalar(ratio);
        for (const shift of [new Vector2(2 / x, 0), new Vector2(0, 2 / y), new Vector2(0, 0)]) {
          const outline = new LineSegments(lineGeometry(entry.edges), shiftedMaterial(colours.selected, shift));
          outline.position.fromArray(entry.offset);
          outline.renderOrder = 3;
          lineGroup.add(outline);
        }
      }
    }
    const add = (set, material) => {
      if (!set.positions.length) return;
      const lines = new LineSegments(lineGeometry(set.positions, set.colours), material);
      if (material.isLineDashedMaterial) lines.computeLineDistances();
      lines.renderOrder = 2;
      lineGroup.add(lines);
    };
    add(solid, new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    add(dashed, new LineDashedMaterial({
      vertexColors: true, transparent: true, depthWrite: false, dashSize: size / 90, gapSize: size / 130,
    }));
    paintUnits(); // sees
    requestRender();
  }

  function rebuild() {
    for (const entry of layers) build(entry);
    restyle();
  }

  function buildFigures() {
    disposeTree(figureGroup);
    disposeTree(floorGroup);
    for (const { id } of FIGURES) {
      const figure = buildFigure(id, colours);
      figure.position.fromArray(places[id]);
      figure.visible = figureShown(id, figuresShown, Boolean(walk));
      figureGroup.add(figure);
    }
    // The floor (the ground, for an array) as an outline with a few lines across it.
    const all = union([modelBox, ...Object.values(figureBoxes)]);
    const [x0, , z0] = all.min;
    const [x1, , z1] = all.max;
    const points = [];
    if (room) { // squares of a stated size, out to the next whole square on every side
      const s = room.square;
      const [a0, a1, b0, b1] = [Math.floor(x0 / s), Math.ceil(x1 / s), Math.floor(z0 / s), Math.ceil(z1 / s)];
      for (let k = a0; k <= a1; k++) points.push(k * s, floor, b0 * s, k * s, floor, b1 * s);
      for (let k = b0; k <= b1; k++) points.push(a0 * s, floor, k * s, a1 * s, floor, k * s);
    } else {
      for (let k = 0; k <= 8; k++) {
        const x = x0 + ((x1 - x0) * k) / 8;
        const z = z0 + ((z1 - z0) * k) / 8;
        points.push(x, floor, z0, x, floor, z1, x0, floor, z, x1, floor, z);
      }
    }
    floorGroup.add(new LineSegments(lineGeometry(points), new LineBasicMaterial({
      color: colours.floor, transparent: true, opacity: 0.3, depthWrite: false,
    })));
  }

  function paintTheme() {
    colours = stageColours(themeName);
    renderer.setClearColor(colours.background);
    leader.style.background = colours.floor;
    for (const { element } of [...tags, ...nameTags]) {
      Object.assign(element.style, { color: colours.text, background: colours.background, borderColor: colours.floor });
    }
    buildFigures();
  }

  // ---------------------------------------------------------------- marks and tags
  const pixelsPerMetre = (point) => canvas.clientHeight
    / (2 * camera.position.distanceTo(point) * Math.tan((camera.fov * Math.PI) / 360));

  function markStations() {
    const marked = [];
    for (const entry of layers) {
      const points = entry.group.children.find((o) => o.isPoints);
      if (!points) continue;
      const middle = new Vector3(...entry.box.min).add(new Vector3(...entry.box.max)).multiplyScalar(0.5);
      // Walking, the stations around are far off whatever the nearest one looks like.
      entry.enlarged = walk !== null || points.userData.unit * pixelsPerMetre(middle) < MARK_PX;
      points.visible = entry.enlarged;
      const { unit_word: unit = 'stations', count } = entry.layer.geom;
      if (entry.enlarged && entry.visible) marked.push({ unit, count });
    }
    const said = JSON.stringify(marked);
    if (said !== marksSaid) {
      marksSaid = said;
      queueMicrotask(() => { if (!destroyed) onChange({ type: 'marks', enlarged: marked.length > 0, marked }); });
    }
  }

  /** A world point as [x, y] in CSS pixels of a width × height picture, null behind. */
  function project(point, { width = canvas.clientWidth, height = canvas.clientHeight } = {}) {
    camera.updateMatrixWorld();
    const p = new Vector3(...point).applyMatrix4(camera.matrixWorldInverse);
    if (p.z > -camera.near) return null;
    p.applyMatrix4(camera.projectionMatrix);
    return [((p.x + 1) / 2) * width, ((1 - p.y) / 2) * height];
  }

  /**
   * The units of every array here that has only a few of them: {at, half}, in the scene.
   * Asked for with every picture, so an array is laid out for it once at most, and one with
   * more units than a few is not laid out at all (LHAASO's 4,911 took most of each frame).
   */
  const unitPlaces = new Map(); // a layer's entry to the places of its units
  let unitLayouts = 0;
  function fewUnits() {
    return models.flatMap(({ bundle }) => {
      const arrays = layers.filter((e) => e.bundle === bundle && e.visible && e.layer.geom.kind === 'ground_units');
      if (arrays.reduce((n, e) => n + e.layer.geom.count, 0) > FEW_UNITS) return [];
      const units = arrays.flatMap((e) => {
        if (!unitPlaces.has(e)) {
          unitLayouts += 1;
          unitPlaces.set(e, (solidsOf(e.layer.geom, { hostGeom: e.hostGeom }).instances?.offsets ?? [])
            .map((p) => ({ at: p.map((v, i) => v + e.offset[i]), half: e.layer.geom.unit_d / 2 })));
        }
        return unitPlaces.get(e);
      });
      return units.length <= FEW_UNITS ? units : [];
    });
  }

  function placeTags() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    // No tag is laid over a unit of a small array: each is a place already taken.
    const taken = (walk ? [] : fewUnits()).flatMap(({ at, half }) => {
      const p = project(at);
      if (!p) return [];
      const r = Math.max(half * pixelsPerMetre(new Vector3(...at)), MARK_PX) + 1;
      return [{ left: p[0] - r, right: p[0] + r, top: p[1] - r, bottom: p[1] + r }];
    });
    let spot = null; // under lifted tags: [x, y of the tag, y of the figure]
    // The highest point of an array's ground on screen.
    const ground = isArray ? Math.min(...corners(modelBox).map((c) => project(c.toArray())?.[1] ?? Infinity)) : Infinity;
    // Figures that are all specks share one tag: a phone has no room to say it three times.
    const specks = tags.filter(({ id }) => {
      const b = figureBoxes[id];
      const x = (b.min[0] + b.max[0]) / 2;
      const z = (b.min[2] + b.max[2]) / 2;
      const top = project([x, b.max[1], z]);
      const base = project([x, b.min[1], z]);
      return figureShown(id, figuresShown, Boolean(walk)) && top && base && Math.abs(base[1] - top[1]) < SPECK_PX;
    }).map(({ id }) => id);
    for (const { id, label, element } of tags) {
      const b = figureBoxes[id];
      const x = (b.min[0] + b.max[0]) / 2;
      const z = (b.min[2] + b.max[2]) / 2;
      const top = project([x, b.max[1], z]);
      const base = project([x, b.min[1], z]);
      // Named while enough of it is in the picture, not only when its middle is.
      const across = corners(b).map((c) => project(c.toArray())?.[0]).filter((v) => v !== undefined);
      const span = [Math.min(...across), Math.max(...across)];
      const inView = Math.min(span[1], width) - Math.max(span[0], 0);
      // (all of a speck, or at least 32 px of a larger figure)
      const shown = figureShown(id, figuresShown, Boolean(walk)) && !walk && top && base
        && inView > 0 && inView >= Math.min(32, span[1] - span[0]) && base[1] > 0 && top[1] < height;
      const shared = specks.length > 1 && specks.includes(id);
      element.style.display = shown && !(shared && id !== specks[0]) ? 'block' : 'none';
      if (element.style.display === 'none') continue;
      const small = Math.abs(base[1] - top[1]) < SPECK_PX;
      const names = shared ? `${specks.slice(0, -1).join(', ')} and ${specks.at(-1)}` : '';
      const text = shared ? `${names[0].toUpperCase()}${names.slice(1)}${WORDS.tooSmall}`
        : small ? `${label}${WORDS.tooSmall}` : label;
      if (element.textContent !== text) element.textContent = text;
      const w = Math.min(element.offsetWidth, width);
      const h = element.offsetHeight;
      const left = Math.max(Math.min(top[0] - w / 2, width - w - 2), 2);
      // In an array a tag for a speck goes above the whole ground, so that it hides no station.
      const lifted = small && isArray && ground < top[1];
      // The person's and the bus's names go under their feet, where the floor is empty, so that
      // they hide no part of the detector; the building's goes over its roof.
      const under = !lifted && id !== 'building' && base[1] + h + 6 < height;
      let y = under ? base[1] + 4 : Math.min(Math.max((lifted ? ground : top[1]) - h - 4, 2), height - h - 2);
      // Tags that would overlap are stacked, upwards while there is room, else downwards.
      const clash = () => taken.find((t) => left < t.right && left + w > t.left && y < t.bottom && y + h > t.top);
      for (let other = clash(), up = !under, turned = false; other; other = clash()) {
        if (up && other.top - h - 2 < 2) up = false;
        // (in one room a tag never leaves the picture: at the bottom edge it goes up instead)
        else if (room && !up && !turned && other.bottom + h + 4 > height) { up = true; turned = true; }
        y = up ? other.top - h - 2 : other.bottom + 2;
      }
      if (room) y = Math.min(Math.max(y, 2), height - h - 2);
      taken.push({ left, right: left + w, top: y, bottom: y + h });
      if (lifted && !spot) spot = [top[0], y + h, top[1]];
      element.style.transform = `translate(${Math.round(left)}px, ${Math.round(y)}px)`;
    }
    for (const { slug, element } of nameTags) {
      const b = tagBoxOf(slug);
      const points = corners(b).map((c) => project(c.toArray())).filter(Boolean);
      const xs = points.map((p) => p[0]);
      const ys = points.map((p) => p[1]);
      const shown = points.length && Math.max(...xs) > 0 && Math.min(...xs) < width
        && Math.max(...ys) > 0 && Math.min(...ys) < height;
      element.style.display = shown ? 'block' : 'none';
      if (!shown) continue;
      const w = Math.min(element.offsetWidth, width);
      const h = element.offsetHeight;
      const left = Math.min(Math.max((Math.min(...xs) + Math.max(...xs)) / 2 - w / 2, 2), width - w - 2);
      let y = Math.min(Math.max(Math.min(...ys) - h - 4, 2), height - h - 2);
      const clash = () => taken.find((t) => left < t.right && left + w > t.left && y < t.bottom && y + h > t.top);
      for (let other = clash(), up = true; other; other = clash()) {
        if (up && other.top - h - 2 < 2) up = false;
        y = up ? other.top - h - 2 : other.bottom + 2;
      }
      taken.push({ left, right: left + w, top: y, bottom: y + h });
      element.style.transform = `translate(${Math.round(left)}px, ${Math.round(y)}px)`;
    }
    leader.style.display = spot && spot[2] > spot[1] ? 'block' : 'none';
    if (spot) {
      leader.style.height = `${Math.max(spot[2] - spot[1], 0)}px`;
      leader.style.transform = `translate(${Math.round(spot[0])}px, ${Math.round(spot[1])}px)`;
    }
  }

  // ---------------------------------------------------------------- camera
  /** The pose looking along -direction that just holds the boxes. */
  function fit(boxes, from = direction) {
    const forward = from.clone().negate();
    const right = new Vector3().crossVectors(forward, new Vector3(0, 1, 0)).normalize();
    const up = new Vector3().crossVectors(right, forward);
    const points = boxes.flatMap(corners);
    const target = new Vector3(...union(boxes).min).add(new Vector3(...union(boxes).max)).multiplyScalar(0.5);
    const tv = Math.tan((lens * Math.PI) / 360) * (room ? 0.84 : 0.9); // (room for names under feet)
    const th = tv * camera.aspect;
    let distance = 0;
    // Twice: the second pass puts the middle of the picture, not of the box, in the middle.
    for (let pass = 0; pass < 3; pass++) {
      distance = 0;
      for (const p of points) {
        const q = p.clone().sub(target);
        distance = Math.max(distance, q.dot(from) + Math.max(Math.abs(q.dot(right)) / th, Math.abs(q.dot(up)) / tv));
      }
      const low = [Infinity, Infinity];
      const high = [-Infinity, -Infinity];
      for (const p of points) {
        const q = p.clone().sub(target);
        const depth = distance - q.dot(from);
        [q.dot(right) / depth, q.dot(up) / depth].forEach((v, i) => {
          low[i] = Math.min(low[i], v);
          high[i] = Math.max(high[i], v);
        });
      }
      if (pass < 2) {
        target.addScaledVector(right, ((low[0] + high[0]) / 2) * distance);
        target.addScaledVector(up, ((low[1] + high[1]) / 2) * distance);
      }
    }
    return { target, position: target.clone().addScaledVector(from, Math.max(distance, 0.05)) };
  }

  function goTo({ position, target }, animate = true) {
    if (!animate || reducedMotion) {
      move = null;
      camera.position.copy(position);
      controls.target.copy(target);
      // Let go of any damping left over from a drag, so that it does not push the new pose.
      const damping = controls.enableDamping;
      controls.enableDamping = false;
      controls.update();
      controls.enableDamping = damping;
    } else {
      move = {
        position, target, fromPosition: camera.position.clone(), fromTarget: controls.target.clone(), start: null,
      };
    }
    requestRender();
  }

  // An array's figures are far too small to see, and their tags stand above the ground:
  // leave them room.
  const headroom = isArray && {
    min: modelBox.min, max: [modelBox.max[0], modelBox.max[1] + size * 0.2, modelBox.max[2]],
  };
  // Every figure that is shown is inside the frame.
  function homePose() {
    // Beside a very small model only the person's feet and legs are framed, so that the model is seen.
    const upTo = room ? null : personFramedTo(size);
    const shown = FIGURES.filter(({ id }) => figureShown(id, figuresShown, false)).map(({ id }) => {
      const box = figureBoxes[id];
      if (id !== 'person' || upTo === null) return box;
      const [x, z] = [(box.min[0] + box.max[0]) / 2, (box.min[2] + box.max[2]) / 2]; // one leg is enough,
      const half = size < 0.1 ? 0 : 0.1; // the middle of the feet beside a crystal
      return { min: [x - half, box.min[1], z - half], max: [x + half, box.min[1] + upTo, z + half] };
    });
    // In one room each model's own box is held, so the empty air between them is not framed.
    if (room) {
      const held = models.map(({ bundle }) => union(layers.filter((e) => e.bundle === bundle).map((e) => e.box)));
      return fit([...held, ...shown, ...(headroom ? [{ min: [0, floor, 0], max: [0, modelBox.max[1] + size * 0.25, 0] }] : [])]);
    }
    return fit([headroom || modelBox, ...shown]);
  }

  function showFigures() {
    for (const figure of figureGroup.children) figure.visible = figureShown(figure.name, figuresShown, Boolean(walk));
  }

  /** In an array of a few units the figures stand by the middle, where they can be between
   * the eye and a unit: move the one that is, sideways, until every unit is seen. */
  function keepUnitsInSight() {
    const units = !room && isArray ? fewUnits() : [];
    if (!units.length) return;
    const aside = [direction.z / across, -direction.x / across];
    for (let pass = 0; pass < 2; pass++) {
      const eye = homePose().position.toArray();
      for (const { id, size: [w] } of FIGURES) {
        const box = figureBoxes[id];
        const start = places[id];
        for (let k = 0; k <= 40; k++) {
          const step = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (w + 4);
          const shift = [aside[0] * step, 0, aside[1] * step];
          const moved = { min: box.min.map((v, i) => v + shift[i]), max: box.max.map((v, i) => v + shift[i]) };
          if (units.some(({ at, half }) => blocks(moved, eye, at, half))) continue;
          places[id] = start.map((v, i) => v + shift[i]);
          figureBoxes[id] = moved;
          break;
        }
      }
    }
    buildFigures();
  }

  // ---------------------------------------------------------------- walking
  const first = models[0];

  /** The walk's pose in the scene (walkPose, moved to where the model stands). */
  function walkPoint(fraction) {
    const offset = first.offset ?? [0, 0, 0];
    const pose = walkPose(first.bundle, fraction);
    const moved = (p) => p.map((v, i) => v + offset[i]);
    return { eye: moved(pose.eye), at: moved(pose.at), local: pose, distance: pose.distance };
  }

  // The reader's own turning (walk.yaw, walk.pitch) is added to the path's gaze.
  function lookAround() {
    const { eye, at } = walkPoint(walk.fraction);
    const gaze = unitVector(at.map((v, i) => v - eye[i]));
    camera.position.fromArray(eye);
    camera.rotation.set(Math.min(Math.max(Math.asin(gaze[1]) + walk.pitch, -1.5), 1.5),
      Math.atan2(-gaze[0], -gaze[2]) + walk.yaw, 0, 'YXZ');
    requestRender();
  }

  const hiddenIds = () => new Set(layers.filter((e) => e.bundle === first.bundle && !e.visible).map((e) => e.layer.id));

  /** Under 12 px, or under 2 per cent of the frame where that is more. */
  function isSpeck(entry) {
    camera.updateMatrixWorld();
    const middle = new Vector3(...entry.drawn.min).add(new Vector3(...entry.drawn.max)).multiplyScalar(0.5);
    return Math.max(...extents(entry.drawn)) * pixelsPerMetre(middle) < Math.max(TINY_PART_PX, 0.02 * canvas.clientWidth);
  }

  /** {fraction, distance, layer, where}: `layer` holds the eye (where: 'inside') or, down a
   * spectrometer's beam, the point looked at, or is what the eye faces ('facing'); outside
   * every part and past the model's outline, where is 'outside'. */
  function walkState() {
    if (!walk) return null;
    const { local, distance } = walkPoint(walk.fraction);
    let { layer, where } = walkPlace(first.bundle, local, hiddenIds());
    if (!layer && where === 'facing') {
      const id = pickAt(canvas.clientWidth / 2, canvas.clientHeight / 2);
      const faced = id ? layers.find((e) => e.id === id && !e.layer.ghost) : null;
      layer = faced && !isSpeck(faced) ? faced.layer : null;
      // nothing to make out at the very middle (see-through walls, gaps, a far station): the
      // part that fills most of the view
      const most = layer ? null : inView([16, 12])[0]?.id;
      if (most) layer = layers.find((e) => e.id === most).layer;
    }
    return { fraction: walk.fraction, distance, layer: layer ?? null, where };
  }

  function walkTo(fraction) {
    if (!walk) return null;
    walk.fraction = Math.min(Math.max(fraction, 0), 1);
    lookAround();
    const state = walkState();
    onChange({ type: 'walk', walk: state });
    return state;
  }

  function enterWalk(fraction = 0) {
    if (!walk) {
      move = null;
      walk = {
        fraction,
        yaw: 0,
        pitch: 0,
        saved: { cut, position: camera.position.clone(), target: controls.target.clone() },
      };
      controls.enabled = false;
      camera.fov = 70;
      showFigures();
      // (strings in ice or water have no inside to open: a cut would only take some away)
      if (!cut && first.bundle.template !== 'string-array' && layers.some((e) => e.cuttable)) { cut = true; rebuild(); } else restyle();
    }
    return walkTo(fraction);
  }

  function leaveWalk() {
    if (!walk) return;
    const { saved } = walk;
    walk = null;
    showFigures();
    controls.enabled = true;
    camera.fov = lens;
    if (cut !== saved.cut) { cut = saved.cut; rebuild(); } else restyle();
    goTo(saved, false);
    onChange({ type: 'walk', walk: null });
  }

  /** Turn and tilt in degrees, zoom by a factor (< 1 goes closer). */
  function nudge({ turn = 0, tilt = 0, zoom = 1 } = {}) {
    userMoved = true;
    if (walk) {
      walk.yaw -= (turn * Math.PI) / 180;
      walk.pitch = Math.min(Math.max(walk.pitch + (tilt * Math.PI) / 180, -1.4), 1.4);
      lookAround();
      return;
    }
    move = null;
    const offset = camera.position.clone().sub(controls.target);
    const radius = Math.min(Math.max(offset.length() * zoom, controls.minDistance), controls.maxDistance);
    const theta = Math.atan2(offset.x, offset.z) + (turn * Math.PI) / 180;
    const phi = Math.min(Math.max(Math.acos(offset.y / offset.length()) - (tilt * Math.PI) / 180, 0.02),
      controls.maxPolarAngle);
    offset.set(Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta)).multiplyScalar(radius);
    goTo({ position: controls.target.clone().add(offset), target: controls.target.clone() }, false);
  }

  // ---------------------------------------------------------------- what is in the picture
  const isClear = (entry) => entry.seeThrough || Boolean(walk && entry.opensOnWalk);
  /**
   * Which drawn parts the picture shows, from a grid of rays (surfaces) and the projected
   * places of units, strings and outlines: [{id, share of the grid, faint}]. `faint` is a part
   * drawn see-through, counted where it tints the picture whatever lies behind it. Unsourced
   * (ghost) parts and hidden surfaces are not counted. Worked out only when asked.
   */
  function inView([cols, rows] = LOOK) {
    camera.updateMatrixWorld();
    scene.updateMatrixWorld();
    const shown = layers.filter((e) => e.visible && !e.layer.ghost);
    // Planes are wide sheets: a ray meets them. Sensors and tanks are marked at their places.
    const sheets = (e, o) => o.isMesh && o.visible && (!o.isInstancedMesh || e.layer.geom.kind === 'planes');
    const surfaces = shown.flatMap((e) => e.group.children.filter((o) => sheets(e, o))
      .map((object) => ({ id: e.id, object, rank: e.rank, faint: isClear(e) })));
    const depth = new Array(cols * rows).fill(Infinity);
    const owner = new Array(cols * rows).fill(null);
    const tints = new Map();
    const slack = size * 1e-4;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        raycaster.setFromCamera(new Vector2(((x + 0.5) / cols) * 2 - 1, 1 - ((y + 0.5) / rows) * 2), camera);
        raycaster.near = camera.near;
        const k = y * cols + x;
        const through = [];
        for (const { id, object, rank, faint } of surfaces) {
          const hit = raycaster.intersectObject(object, false)[0];
          if (!hit) continue;
          if (faint) through.push({ id, distance: hit.distance });
          // (of two parts that share a face the smaller one is seen, as in pickAt)
          else if (hit.distance < depth[k] - slack || (hit.distance < depth[k] + slack && rank < owner[k]?.rank)) {
            depth[k] = hit.distance;
            owner[k] = { id, rank };
          }
        }
        for (const { id, distance } of through) if (distance < depth[k]) tints.set(id, (tints.get(id) ?? 0) + 1);
        raycaster.near = 0;
      }
    }
    // As project(), in cells of the grid, with the camera's matrices as they stand: an outline
    // is marked at fifty points a segment, and bringing the camera up to date for each of them
    // took most of a step of the walk (KATRIN's thin vessels: over a second).
    const seen = new Vector3();
    const mark = (id, point) => {
      seen.copy(point).applyMatrix4(camera.matrixWorldInverse);
      if (seen.z > -camera.near) return;
      seen.applyMatrix4(camera.projectionMatrix);
      const x = ((seen.x + 1) / 2) * cols;
      const y = ((1 - seen.y) / 2) * rows;
      if (x < 0 || y < 0 || x >= cols || y >= rows) return;
      const k = Math.floor(y) * cols + Math.floor(x);
      // Units and strings are specks: they hide a surface behind them, not one another.
      if (camera.position.distanceTo(point) >= depth[k] - slack) return;
      if (!specks.has(id)) specks.set(id, new Set());
      specks.get(id).add(k);
    };
    const specks = new Map();
    const matrix = new Matrix4();
    const point = new Vector3();
    const [a, b] = [new Vector3(), new Vector3()];
    for (const entry of shown) {
      const offset = new Vector3(...entry.offset);
      for (const object of entry.group.children) {
        if (!object.isInstancedMesh || sheets(entry, object)) continue;
        for (let i = 0; i < object.count; i++) {
          object.getMatrixAt(i, matrix);
          mark(entry.id, point.setFromMatrixPosition(matrix).add(offset));
        }
      }
      // Strings, and the outlines that are all that shows of a thin part or an outline one.
      for (const lines of [entry.lines, entry.outline || isThin(entry) ? entry.edges : []]) {
        for (let i = 0; i + 5 < lines.length; i += 6) {
          a.set(lines[i], lines[i + 1], lines[i + 2]).add(offset);
          b.set(lines[i + 3], lines[i + 4], lines[i + 5]).add(offset);
          for (let t = 0; t <= 1; t += 0.02) mark(entry.id, point.lerpVectors(a, b, t));
        }
      }
    }
    for (const cells of specks.values()) for (const k of cells) owner[k] = null;
    const counts = new Map([...specks].map(([id, cells]) => [id, cells.size]));
    for (const seen of owner) if (seen) counts.set(seen.id, (counts.get(seen.id) ?? 0) + 1);
    const faint = new Set(shown.filter(isClear).map((e) => e.id));
    for (const [id, n] of tints) counts.set(id, Math.max(n, counts.get(id) ?? 0));
    return [...counts].map(([id, n]) => ({ id, share: n / (cols * rows), faint: faint.has(id) }))
      .sort((a, b) => b.share - a.share);
  }

  // ---------------------------------------------------------------- picking
  const raycaster = new Raycaster();
  function pickAt(x, y) {
    camera.updateMatrixWorld();
    raycaster.setFromCamera(new Vector2((x / canvas.clientWidth) * 2 - 1, 1 - (y / canvas.clientHeight) * 2), camera);
    raycaster.params.Line.threshold = 3 / pixelsPerMetre(controls.target);
    scene.updateMatrixWorld();
    const hits = [];
    for (const entry of layers) {
      if (!entry.visible) continue;
      let distance = Infinity;
      for (const object of entry.group.children) {
        if (object.isPoints) continue;
        const hit = raycaster.intersectObject(object, false)[0];
        if (hit) distance = Math.min(distance, hit.distance);
      }
      if (entry.lines.length) {
        const lines = new LineSegments(lineGeometry(entry.lines));
        lines.position.fromArray(entry.offset);
        lines.updateMatrixWorld();
        const hit = raycaster.intersectObject(lines, false)[0];
        if (hit) distance = Math.min(distance, hit.distance);
        lines.geometry.dispose();
      }
      if (distance < Infinity) {
        // A faint or see-through part is looked through: it answers only when nothing solid does.
        hits.push({ entry, distance, faint: entry.layer.ghost || entry.seeThrough || entry.outline });
      }
    }
    // Parts that share a face: the smaller one is the one seen (see the depth offsets).
    const slack = size * 1e-4;
    hits.sort((a, b) => a.faint - b.faint
      || (Math.abs(a.distance - b.distance) < slack ? a.entry.rank - b.entry.rank : a.distance - b.distance));
    return hits[0]?.entry.id ?? null;
  }

  let press = null;
  const pointers = new Set();
  const listeners = [];
  const listen = (target, type, handler) => {
    target.addEventListener(type, handler);
    listeners.push(() => target.removeEventListener(type, handler));
  };
  listen(canvas, 'pointerdown', (event) => {
    pointers.add(event.pointerId);
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY,
      moved: pointers.size > 1 };
    if (walk) canvas.setPointerCapture(event.pointerId);
  });
  listen(canvas, 'pointermove', (event) => {
    if (!press || event.pointerId !== press.id) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5) press.moved = true;
    if (walk) {
      walk.yaw += (event.clientX - press.lastX) * 0.005;
      walk.pitch = Math.min(Math.max(walk.pitch + (event.clientY - press.lastY) * 0.005, -1.4), 1.4);
      press.lastX = event.clientX;
      press.lastY = event.clientY;
      lookAround();
    }
  });
  listen(canvas, 'pointerup', (event) => {
    pointers.delete(event.pointerId);
    if (!press || event.pointerId !== press.id) return;
    const { moved: dragged } = press;
    press = null;
    if (dragged || event.button > 0) return;
    const r = canvas.getBoundingClientRect();
    onPick(pickAt(event.clientX - r.left, event.clientY - r.top));
  });
  listen(canvas, 'pointercancel', (event) => { pointers.delete(event.pointerId); press = null; });
  listen(canvas, 'webglcontextlost', (event) => { event.preventDefault(); onChange({ type: 'lost' }); });

  // ---------------------------------------------------------------- size
  function resize() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (!userMoved && !walk) goTo(homePose(), false);
    if (selected !== null) restyle(); // the 2 px outline is measured in pixels
    requestRender();
  }
  const observer = new ResizeObserver(() => resize());

  // ---------------------------------------------------------------- debug hook
  function debug() {
    return {
      ready: renders > 0, view, slugs: models.map((m) => m.bundle.slug), renders,
      triangles: frameInfo.triangles, drawCalls: frameInfo.drawCalls, cut, walk: walk ? walk.fraction : null,
      selected, fov: camera.fov, width: canvas.clientWidth, height: canvas.clientHeight,
      background: `#${renderer.getClearColor(new Color()).getHexString()}`,
      camera: { position: camera.position.toArray(), target: controls.target.toArray() },
      gaze: camera.getWorldDirection(new Vector3()).toArray(), // where the eye faces
      layers: layers.map((e) => ({
        id: e.id, role: e.layer.role, ghost: Boolean(e.layer.ghost), seeThrough: e.seeThrough, outline: e.outline,
        enlarged: e.enlarged, visible: e.visible, opacity: e.opacity, colour: e.colour,
        units: e.units, strings: e.lines.length / 6,
        lit: e.lit ?? null, // sees
        box: e.drawn && { min: [...e.drawn.min], max: [...e.drawn.max] },
      })),
      figures: figureGroup.children.map((figure) => {
        const { geometry } = figure.children[0];
        geometry.computeBoundingBox();
        const { min, max } = geometry.boundingBox;
        const place = (v) => v.clone().add(figure.position).toArray();
        return { id: figure.name, visible: figure.visible, box: { min: place(min), max: place(max) } };
      }),
      square: room?.square ?? null,
      small,
      overlay: overlayReport(),
      unitLayouts, // how often an array's units were laid out to keep tags and figures off them
      disposed: disposedStages,
    };
  }
  /** The present view as a canvas of width × height, far larger than the screen if wanted:
   * drawn in tiles of at most `tile` pixels (tiles.js), each with a margin that is cut off again, so
   * that a point mark lying across a join is not lost. Point marks grow with the picture. */
  function picture({ width, height, tile = 1536, margin = 64 }) {
    const ratio = renderer.getPixelRatio();
    const { aspect } = camera;
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const paper = out.getContext('2d');
    const grow = width / Math.max(canvas.clientWidth, 1) / ratio;
    const marks = new Map();
    scene.traverse((o) => { if (o.isPoints) marks.set(o.material, o.material.size); });
    for (const [material, size] of marks) material.size = size * grow;
    try {
      renderer.setPixelRatio(1);
      camera.aspect = width / height;
      setDepth();
      const { view, tiles } = tilePlan(width, height, tile, margin);
      renderer.setSize(view.width, view.height, false);
      for (const part of tiles) {
        camera.setViewOffset(width, height, part.offsetX, part.offsetY, view.width, view.height);
        renderer.render(scene, camera);
        // before the frame is handed back
        paper.drawImage(canvas, margin, margin, part.width, part.height, part.x, part.y, part.width, part.height);
      }
    } finally {
      // Back to the screen's size with the camera where it was: `resize` would also send an
      // untouched view home, out of a flight or away from what `debug` is about to report.
      camera.clearViewOffset();
      for (const [material, size] of marks) material.size = size;
      renderer.setPixelRatio(ratio);
      renderer.setSize(container.clientWidth, container.clientHeight, false);
      camera.aspect = aspect;
      draw();
    }
    return out;
  }

  const hook = Object.freeze({
    get state() { return debug(); },
    inView: () => inView(),
    picture: (size) => picture(size).toDataURL('image/png'),
  });

  // ---------------------------------------------------------------- start
  paintTheme();
  resize();
  rebuild();
  keepUnitsInSight();
  goTo(homePose(), false);
  observer.observe(container);
  window.__hepAtlasModel = hook;

  return {
    setCut(value) {
      const wanted = Boolean(value) && layers.some((e) => e.cuttable);
      if (wanted === cut) return;
      cut = wanted;
      rebuild();
    },
    setVisible(id, visible) {
      const entry = layers.find((e) => e.id === id);
      if (!entry || entry.visible === Boolean(visible)) return;
      entry.visible = Boolean(visible);
      if (detailed.includes(entry)) for (const e of layers) if (e.layer.geom.kind === 'ground_units') build(e);
      restyle();
    },
    select(id) {
      const next = layers.some((e) => e.id === id) ? id : null;
      if (next === selected) return;
      selected = next;
      restyle();
    },
    setTheme(value) {
      themeName = value;
      paintTheme();
      restyle();
    },
    /** {bus, building}, true (both) or false (the person alone): show those and frame them. */
    setFigures(value) {
      figuresShown = typeof value === 'object' ? { ...value } : Boolean(value);
      showFigures();
      userMoved = false;
      if (!walk) goTo(homePose());
      requestRender();
    },
    home() {
      leaveWalk();
      figuresShown = figuresDefault;
      showFigures();
      userMoved = false;
      selected = null;
      for (const entry of layers) entry.visible = true;
      cut = cutAtStart;
      rebuild();
      goTo(homePose());
    },
    /**
     * Can this part not be made out from here: too small, or (a kilometres-wide array, from
     * beside one of its tanks) far larger than the piece of the model in view?
     */
    isOutOfScale(id) {
      const entry = layers.find((e) => e.id === id);
      if (!entry?.drawn || walk) return false;
      return isSpeck(entry) || Math.max(...extents(entry.drawn)) > LOST_SPANS * camera.position.distanceTo(controls.target);
    },
    /** Move close to one whole model of several, keeping the direction of view. */
    frameModel(slug) {
      if (!models.some(({ bundle }) => bundle.slug === slug)) return;
      userMoved = true;
      goTo(fit([boxOf(slug)], camera.position.clone().sub(controls.target).normalize()));
    },
    /** Move close to one part, keeping the direction of view. */
    frame(id) {
      const entry = layers.find((e) => e.id === id);
      if (!entry?.drawn) return;
      leaveWalk();
      userMoved = true;
      const boxes = [entry.drawn];
      const span = Math.max(...extents(entry.drawn));
      // The person comes into the picture only when standing right by the part.
      const middle = new Vector3(...entry.drawn.min).add(new Vector3(...entry.drawn.max)).multiplyScalar(0.5);
      // A flat view goes straight to the part, or its middle would slide off the centre.
      if (!fixed && span >= 0.5 && new Vector3(...places.person).distanceTo(middle) < 1.5 * span + 3) boxes.push(figureBoxes.person);
      goTo(fit(boxes, camera.position.clone().sub(controls.target).normalize()));
    },
    enterWalk,
    walkTo,
    leaveWalk,
    walkState,
    nudge,
    pickAt,
    project,
    addOverlay(object) {
      overlayGroup.add(object);
      requestRender();
    },
    clearOverlay() {
      disposeTree(overlayGroup);
      requestRender();
    },
    requestRender,
    // ---- sees: see paintUnits above
    styleUnits(id, style) {
      const first = !unitStyles.has(id);
      unitStyles.set(id, style);
      if (first) restyle(); else paintUnits();
      requestRender();
    },
    /** A PNG data URL of the present view at the given size (no tags, no words). */
    snapshot({ width = 1600, height = Math.round(width / camera.aspect) } = {}) {
      const ratio = renderer.getPixelRatio();
      const aspect = camera.aspect;
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      setDepth();
      renderer.render(scene, camera);
      const url = canvas.toDataURL('image/png');
      renderer.setPixelRatio(ratio);
      camera.aspect = aspect;
      resize();
      return url;
    },
    picture,
    figuresDefault,
    seeThrough: layers.filter((e) => e.seeThrough).map((e) => e.id),
    debug,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      disposedStages += 1;
      cancelAnimationFrame(queued);
      observer.disconnect();
      for (const off of listeners) off();
      controls.dispose();
      for (const entry of layers) disposeTree(entry.group);
      for (const group of [layerGroup, lineGroup, figureGroup, floorGroup, overlayGroup]) disposeTree(group);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      tagBox.remove();
      if (window.__hepAtlasModel === hook) delete window.__hepAtlasModel;
    },
  };
}
