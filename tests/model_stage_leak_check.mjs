// What a destroyed stage leaves behind, counted under Node (run with --expose-gc):
//   node --expose-gc tests/model_stage_leak_check.mjs <model3d directory> <rounds> <bundles.json>...
// It opens each bundle as the model page does, as Fire a particle does (a fixed view with a
// track laid over it) and two together as the room does; uses the stage (cut, choose, hide,
// walk, theme, figures, go to a part, reset); destroys it; and prints for each round what is
// still open, and at the end how many stages could not be collected (HEP_STAGE_HEAP=1 also
// prints the heap as the stages go by). tests/test_atlas_model_stage.py reads the result.
// The page and the graphics context are counters: model_stage_stub.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { counted, installPage } from './model_stage_stub.mjs';

const [model3d, roundsArg, ...files] = process.argv.slice(2);
const load = (file) => import(pathToFileURL(path.join(model3d, file)).href);
// (a file is one built bundle, or several by name as in tests/fixtures/atlas_model_bundle.json)
const bundles = files.map((file) => JSON.parse(fs.readFileSync(file, 'utf8')))
  .flatMap((data) => (data.layers ? [data] : Object.values(data)));
const rounds = Number(roundsArg);

const page = installPage();
const { createStage } = await load('scene.js');
const { roomLayout } = await load('../views/room-layout.js');
const three = await load('../../vendor/three/three.module.min.js');

// What three.js makes for itself with any renderer and never deletes (blank textures and
// framebuffers to copy with): they go with the context, which is why destroy() must lose it.
const bare = (() => {
  const before = counted();
  const renderer = new three.WebGLRenderer({ canvas: document.createElement('canvas') });
  const made = counted();
  renderer.dispose();
  renderer.forceContextLoss();
  return Object.fromEntries(Object.keys(made.gl).map((key) => [key, made.gl[key] - (before.gl[key] ?? 0)])
    .filter(([, n]) => n));
})();

/** Everything a reader can do to a stage, with the frames it asks for drawn in between. */
function use(stage, ids) {
  const said = [];
  const step = (act) => { act(); said.push(page.frames()); };
  step(() => {});
  step(() => stage.setCut(false));
  step(() => stage.setCut(true));
  step(() => stage.select(ids[0]));
  step(() => stage.setVisible(ids.at(-1), false));
  step(() => stage.frame(ids[0]));
  step(() => stage.enterWalk(0.5));
  step(() => stage.walkTo(1));
  step(() => stage.nudge({ turn: 20, tilt: 5 }));
  step(() => stage.leaveWalk());
  step(() => stage.setTheme('projector'));
  step(() => stage.setFigures(true));
  step(() => stage.nudge({ turn: 30, zoom: 0.8 }));
  step(() => stage.home());
  return said;
}

/** A line laid over the model, as a particle's track is. */
function track() {
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(new Float32Array([0, 0, 0, 1, 1, 0]), 3));
  return new three.Line(geometry, new three.LineBasicMaterial());
}

const kinds = {
  model: (bundle) => ({ models: [{ bundle }], onChange() {}, onPick() {} }),
  fire: (bundle) => ({ models: [{ bundle }], view: 'fire', from: [0, 0, 1], fixed: true, reducedMotion: true }),
  room: (bundle, other) => {
    const layout = roomLayout(bundle, other);
    return {
      view: 'room',
      models: [bundle, other].map((b, i) => ({ bundle: b, offset: layout.offsets[i] })),
      room: {
        places: layout.places, figuresDefault: layout.figuresDefault, square: layout.square,
        viewFrom: [0.157, 0.423, 0.892], fov: 6, names: { [bundle.slug]: 'One', [other.slug]: 'Other' },
      },
    };
  },
};

const held = []; // [the stage, its canvas, its scene] of every round, weakly

function round(kind, bundle, other) {
  const before = counted();
  const container = page.box();
  const stage = createStage(container, kinds[kind](bundle, other));
  const hook = globalThis.__hepAtlasModel;
  const ids = hook.state.layers.map((l) => l.id);
  if (kind === 'fire') stage.addOverlay(track());
  const frames = use(stage, ids);
  const drawn = hook.state.drawCalls;
  const peak = counted();
  // The stage, its canvas (which holds the context) and its scene are all there is of this
  // model. (The scene is found from something laid over the model: the overlay's parent.)
  const probe = new three.Group();
  stage.addOverlay(probe);
  const scene = probe.parent?.parent;
  held.push([new WeakRef(stage), new WeakRef(container.children[0]), ...(scene?.isScene ? [new WeakRef(scene)] : [])]);
  stage.requestRender(); // a frame is waiting when the reader leaves
  stage.destroy();
  stage.destroy(); // twice is once
  const queued = page.queued();
  const late = page.frames();
  const after = counted();
  const left = container.children.length;
  container.remove();
  const diff = (a, b) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])]
    .map((key) => [key, (b[key] ?? 0) - (a[key] ?? 0)]).filter(([, n]) => n));
  return {
    kind, slugs: [bundle.slug, ...(other ? [other.slug] : [])],
    watched: held.at(-1).length, // the stage, its canvas and its scene
    drew: { frames: frames.reduce((a, b) => a + b, 0), calls: drawn, draws: after.draws - before.draws },
    // while it was open: what the model took of the context
    took: diff(before.gl, peak.gl),
    // after destroy(): everything still open that was not before the stage was made
    left: {
      gl: diff(before.gl, after.gl), listeners: after.listeners - before.listeners,
      observers: after.observers - before.observers, elements: left, queued, late,
      contexts: after.contexts - before.contexts, lost: after.lost - before.lost,
      hook: globalThis.__hepAtlasModel !== undefined,
    },
  };
}

const out = [];
for (let n = 0; n < rounds; n++) {
  for (const [i, bundle] of bundles.entries()) {
    out.push(round('model', bundle));
    out.push(round('fire', bundle));
    out.push(round('room', bundle, bundles[(i + 1) % bundles.length]));
    // (a weak reference keeps its object until the running job ends: end it)
    await new Promise((done) => { setTimeout(done, 0); });
    if (process.env.HEP_STAGE_HEAP && (i + 1) % 20 === 0) { // the heap as the stages go by
      globalThis.gc();
      console.error(`${out.length} stages: heap ${(process.memoryUsage().heapUsed / 1e6).toFixed(1)} MB`);
    }
  }
}
// Nothing refers to a destroyed stage: all of them can be collected. (The engine may hold on
// to the last one it worked with for a while, so the count is taken after a few collections.)
let kept = held.length;
for (let pass = 0; pass < 20 && kept; pass++) {
  await new Promise((done) => { setTimeout(done, 0); });
  globalThis.gc();
  kept = held.filter((refs) => refs.some((ref) => ref.deref() !== undefined)).length;
}
console.log(JSON.stringify({ bare, rounds: out, open: counted(), kept, heap: process.memoryUsage().heapUsed }));
