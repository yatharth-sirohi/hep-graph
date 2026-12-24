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
import { WORDS } from './describe.js';
import { defaultFigures } from './figure-sizes.js';
import { buildFigure, FIGURES, placeFigures } from './figures.js';
import { floorY } from './flat.js';
import { roleColour, stageColours } from './palette.js';
import { geomBounds, layerAt, outlineOnlyIds, solidsOf } from './shapes.js';

/** models.md item 23 / DECISIONS 23: the words for a container drawn see-through. */
export const SEE_THROUGH_NOTE = 'Drawn see-through so the parts inside can be seen. Its wall thickness is not sourced here.';

/** The words for a see-through part: a liquid has no wall to speak of. */
export const seeThroughNote = (layer) => (layer.role === 'target_volume'
  ? 'Drawn see-through so the parts inside can be seen.' : SEE_THROUGH_NOTE);

/** An array is open already: a cut would only take strings or stations away, so it starts closed. */
export const cutByDefault = (template) => !ARRAYS.has(template);

/**
 * Where the eye is on a walk that leaves an upright or ground model: away from the quarter
 * the cutaway removes (x, z > 0), so that the walls stand on both sides of the view.
 */
export function walkAway(distance, y) {
  const d = distance * Math.SQRT1_2;
  return { eye: [-d, y, -d], at: [-d, -d], yaw: Math.PI / 4 };
}

const DIRECTION = new Vector3(0.9, 0.55, 0.9).normalize();
// A spectrometer is a row along the beam: seen from further to the side, its parts do not
// stand behind one another.
const SIDE_ON = new Vector3(0.95, 0.45, 0.35).normalize();
const FOV = 45;
const MOVE_MS = 400;
const MARK_PX = 3; // a station smaller than this on screen is marked with a dot
const TINY_PART_PX = 12; // a chosen part smaller than this is offered "Go to this part"
const LOST_SPANS = 20; // and so is one this many times larger than the view is deep
const ARRAYS = new Set(['string-array', 'surface-array']);
// "In one room": a model smaller than this on screen, in both directions, is worth going to.
const SMALL_PX = 40;
// Its tags take a second line rather than run past the picture (a narrow phone, large type).
const WRAPPING_TAG = { whiteSpace: 'normal', width: 'max-content', maxWidth: 'calc(100% - 4px)', boxSizing: 'border-box' };
const LIGHT_UNITS = 10000; // above this many units a model draws 8-triangle units, not 20
const MESH_PLANES = 16; // a stack of this few planes is drawn as solids with outlines
const WALK_TURNS = 0.75; // of the way to the last inner part's edge, the walker starts to turn
const WALK_TURNED = 1.1; // half-widths out, the walker looks straight back
const OVERHANG = 0.01; // of a container's size on each axis: see seeThroughIds
const UPRIGHT = new Set(['water-tank', 'scintillator-sphere', 'xenon-cylinder']);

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

// Inside, a walk across a model starts turned this far from straight along its path: straight
// on, the eye runs beside the removed quarter and the cut faces show only level stripes, with
// half the frame empty and no ends.
const WALK_TURN = (40 * Math.PI) / 180;
const smooth = (x) => { const t = Math.min(Math.max(x, 0), 1); return t * t * (3 - 2 * t); };

/** The outer edge in x of the last part inside the outermost one, where the walk turns back. */
export function lastInnerEdge(bundle, halfWidth) {
  const geoms = new Map(bundle.layers.map((l) => [l.id, l.geom]));
  const edges = bundle.layers.filter((l) => !l.ghost)
    .map((l) => geomBounds(l.geom, { hostGeom: geoms.get(l.geom.on) ?? null, segments: 16 }).max[0])
    .filter((x) => x > 0 && x < 0.99 * halfWidth);
  return edges.length ? Math.max(...edges) : halfWidth;
}

/**
 * How far round to look back, from 0 to 1, `distance` out from the centre: it starts as the
 * walker reaches the last inner part and is complete just outside the detector.
 */
export function walkTurn(distance, halfWidth, lastInner) {
  const from = WALK_TURNS * lastInner;
  return smooth((distance - from) / (WALK_TURNED * halfWidth - from));
}

/**
 * The camera's yaw on the walk. `userYaw` is where the reader has turned; `back` runs from
 * 0 inside to 1 once the eye has come round to look back. `along` (a collider barrel) starts
 * turned towards +z, so that ends and depth show; `aside` (the other walks across a model)
 * and `tank` start turned towards -z, the side that is not cut away, where the cut faces are.
 */
export function walkYaw(userYaw, pathKind, back) {
  if (pathKind === 'up') return userYaw;
  // Along a beam that ends at the last part, the turn goes by way of the side not cut away.
  if (pathKind === 'forward') return userYaw - Math.PI * back;
  const turn = pathKind === 'along' ? -WALK_TURN : pathKind === 'aside' || pathKind === 'tank' ? WALK_TURN : 0;
  return userYaw + turn * (1 - back) + Math.PI * back;
}

/**
 * How a template is walked (walkYaw names the turns): each as its flagship review found it
 * readable. 'up' a string, 'ground' and 'upright' away from the cut, 'tank' across towards the
 * cut faces, 'along' a barrel, 'forward' down the beam, 'aside' the rest.
 */
export function walkPathKind(template) {
  const kinds = {
    'forward-spectrometer': 'forward', 'string-array': 'up', 'surface-array': 'ground',
    'xenon-cylinder': 'upright', 'collider-barrel': 'along',
  };
  return kinds[template] ?? (UPRIGHT.has(template) ? 'tank' : 'aside');
}

export function forwardWalkPoint(fraction, end, h) {
  // A forward spectrometer is walked along its beam, downstream from the collision point, on
  // the side that is cut open; the parts are named from a point just beside the beam.
  const distance = fraction * 1.25 * end;
  return { eye: [1.4 * h, h, distance], at: [0.68 * h, 0.6 * h, distance], distance };
}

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
 *   onChange(event)         {type: 'walk', walk} | {type: 'marks', enlarged} | {type: 'lost'}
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
    if (room) Object.assign(element.style, WRAPPING_TAG);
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
  const closedAtStart = models.every(({ bundle }) => !cutByDefault(bundle.template));
  let cut = !closedAtStart;
  let selected = null;
  let walk = null; // {fraction, yaw, pitch, saved}
  let renders = 0;
  let frameInfo = { drawCalls: 0, triangles: 0 };
  let queued = 0;
  let move = null;
  let destroyed = false;
  let userMoved = false;
  let marksOn = false;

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
    const distance = walk ? Math.min(size / 100, 5) : camera.position.distanceTo(controls.target);
    camera.near = walk ? Math.max(walkHeight() * 0.05, 0.002)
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
    const solids = solidsOf(geom, { cut, hostGeom });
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
      else if (entry.seeThrough) opacity = chosen ? 0.35 : faded ? 0.08 : 0.18;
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
        const bright = (isThin(entry) || entry.seeThrough) && !entry.outline;
        paint(solid, entry.edges, bright ? colour : colours.edge, faded ? 0.35 : entry.seeThrough ? 0.8 : 1);
      }
      paint(solid, entry.lines, colour, faded ? 0.35 : 0.9);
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
    let any = false;
    for (const entry of layers) {
      const points = entry.group.children.find((o) => o.isPoints);
      if (!points) continue;
      const middle = new Vector3(...entry.box.min).add(new Vector3(...entry.box.max)).multiplyScalar(0.5);
      // Walking, the stations around are far off whatever the nearest one looks like.
      entry.enlarged = walk !== null || points.userData.unit * pixelsPerMetre(middle) < MARK_PX;
      points.visible = entry.enlarged;
      any ||= entry.enlarged && entry.visible;
    }
    if (any !== marksOn) {
      marksOn = any;
      queueMicrotask(() => { if (!destroyed) onChange({ type: 'marks', enlarged: any }); });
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

  function placeTags() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const taken = [];
    let spot = null; // under lifted tags: [x, y of the tag, y of the figure]
    // The highest point of an array's ground on screen.
    const ground = isArray ? Math.min(...corners(modelBox).map((c) => project(c.toArray())?.[1] ?? Infinity)) : Infinity;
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
      element.style.display = shown ? 'block' : 'none';
      if (!shown) continue;
      const small = Math.abs(base[1] - top[1]) < 6;
      const text = small ? `${label}${WORDS.tooSmall}` : label;
      if (element.textContent !== text) element.textContent = text;
      const w = Math.min(element.offsetWidth, width);
      const h = element.offsetHeight;
      const left = Math.min(Math.max(top[0] - w / 2, 2), width - w - 2);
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
      const b = boxOf(slug);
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
    const shown = FIGURES.filter(({ id }) => figureShown(id, figuresShown, false)).map(({ id }) => figureBoxes[id]);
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

  // ---------------------------------------------------------------- walking
  const first = models[0];
  const walkBox = shifted(first.bundle.bounds, first.offset ?? [0, 0, 0]);
  const halfWidth = Math.max(Math.abs(first.bundle.bounds.min[0]), Math.abs(first.bundle.bounds.max[0]));
  function walkHeight() { return Math.min(1.6, halfWidth * 0.1); }
  const forward = first.bundle.template === 'forward-spectrometer';
  const beamEnd = first.bundle.bounds.max[2];
  const template = first.bundle.template;
  const pathKind = walkPathKind(template);

  // A string array is walked from the middle of its sensors (of the layer with most
  // strings) up to the surface, not from half way down to them.
  const mainStrings = first.bundle.layers.filter((l) => l.geom.kind === 'strings')
    .sort((a, b) => b.geom.count - a.geom.count)[0]?.geom;
  const arrayMiddle = mainStrings ? (mainStrings.y0 + mainStrings.y1) / 2 : walkBox.min[1] / 2;

  const lastInner = lastInnerEdge(first.bundle, halfWidth);

  /** The camera's position and the point whose layer is named, at a fraction of the path. */
  function walkPoint(fraction) {
    const [ox, oy, oz] = first.offset ?? [0, 0, 0];
    const h = walkHeight();
    if (pathKind === 'up') {
      const y = arrayMiddle * (1 - fraction);
      return { eye: [ox + h, oy + y, oz + h], at: [0, y, 0], distance: y - arrayMiddle };
    }
    if (pathKind === 'forward') {
      const point = forwardWalkPoint(fraction, beamEnd, h);
      const moved = (p) => [ox + p[0], oy + p[1], oz + p[2]];
      return { eye: moved(point.eye), at: point.at, distance: point.distance };
    }
    // A ground array is kilometres across: the path is fine near the centre and coarse far out.
    const distance = (pathKind === 'ground' ? fraction ** 3 : fraction) * 1.6 * halfWidth;
    if (pathKind === 'ground' || pathKind === 'upright') {
      const { eye: [ex, ey, ez], at: [ax, az] } = walkAway(distance, pathKind === 'ground' ? 1.6 : 0);
      return { eye: [ox + ex, (pathKind === 'ground' ? 0 : oy) + ey, oz + ez], at: [ax, pathKind === 'ground' ? 0.5 : 0, az], distance };
    }
    if (pathKind === 'tank') return { eye: [ox + distance, oy, oz + h], at: [distance, 0, 0], distance };
    return { eye: [ox + distance, oy + h, oz], at: [distance, 0, 0], distance };
  }

  function lookAround() {
    const { eye } = walkPoint(walk.fraction);
    camera.position.fromArray(eye);
    // The walk ends looking back at the detector: down at it from the top of a string array,
    // and round to it once outside. Along a beam that ends at the last part it turns there, by
    // way of the side that is not cut away: there is nothing further on to look at.
    let back;
    if (pathKind === 'along' || pathKind === 'aside' || pathKind === 'tank') {
      back = walkTurn(walkPoint(walk.fraction).distance, halfWidth, lastInner);
    } else {
      const out = pathKind === 'up' ? (walk.fraction - 0.625) / 0.375
        : pathKind === 'forward' ? (walkPoint(walk.fraction).distance - 0.94 * beamEnd) / (0.1 * beamEnd)
        : (walkPoint(walk.fraction).distance - halfWidth) / (0.6 * halfWidth);
      back = smooth(out);
    }
    const yaw = walkYaw(walk.yaw, pathKind, back);
    const pitch = Math.max(walk.pitch - (pathKind === 'up' ? 1.2 * back : 0), -1.5);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    requestRender();
  }

  function walkState() {
    if (!walk) return null;
    const { at, distance } = walkPoint(walk.fraction);
    const hidden = new Set(layers.filter((e) => e.bundle === first.bundle && !e.visible).map((e) => e.layer.id));
    return { fraction: walk.fraction, distance, layer: layerAt(first.bundle, at, hidden) };
  }

  function walkTo(fraction) {
    if (!walk) return null;
    walk.fraction = Math.min(Math.max(fraction, 0), 1);
    lookAround();
    const state = walkState();
    onChange({ type: 'walk', walk: state });
    return state;
  }

  function enterWalk(fraction = 0.03) {
    if (!walk) {
      move = null;
      walk = {
        fraction,
        yaw: pathKind === 'ground' || pathKind === 'upright' ? walkAway(1, 0).yaw
          : pathKind === 'forward' ? Math.PI - 0.25 : -Math.PI / 2,
        // inside an upright cylinder of sensors they are below: start looking down at them
        pitch: pathKind === 'upright' ? -0.5 : -0.18,
        saved: { cut, position: camera.position.clone(), target: controls.target.clone() },
      };
      controls.enabled = false;
      camera.fov = 70;
      showFigures();
      if (!cut && !closedAtStart) { cut = true; rebuild(); }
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
    if (cut !== saved.cut) { cut = saved.cut; rebuild(); }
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
      layers: layers.map((e) => ({
        id: e.id, role: e.layer.role, ghost: Boolean(e.layer.ghost), seeThrough: e.seeThrough, outline: e.outline,
        enlarged: e.enlarged, visible: e.visible, opacity: e.opacity, colour: e.colour,
        units: e.units, strings: e.lines.length / 6,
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
      disposed: disposedStages,
    };
  }
  const hook = Object.freeze({ get state() { return debug(); } });

  // ---------------------------------------------------------------- start
  paintTheme();
  resize();
  rebuild();
  goTo(homePose(), false);
  observer.observe(container);
  window.__hepAtlasModel = hook;

  return {
    setCut(value) {
      if (Boolean(value) === cut) return;
      cut = Boolean(value);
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
      cut = !closedAtStart;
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
      camera.updateMatrixWorld();
      const middle = new Vector3(...entry.drawn.min).add(new Vector3(...entry.drawn.max)).multiplyScalar(0.5);
      const span = Math.max(...extents(entry.drawn));
      return span * pixelsPerMetre(middle) < TINY_PART_PX
        || span > LOST_SPANS * camera.position.distanceTo(controls.target);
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
