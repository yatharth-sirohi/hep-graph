// The opening view of a model, worked out under Node (the page and the graphics context are
// counters: model_stage_stub.mjs; the stage's own code frames the view):
//   node tests/model_stage_opening_check.mjs <model3d directory> <built bundle.json>...
// For each bundle at three sizes of the stage's box it prints which figures are shown, and
// what is wrong: a shown figure or the model past the frame, a unit of a small array out of
// the frame or behind a figure. `px` is how far across the model is on screen.
// tests/test_atlas_model_stage.py reads the result. The browser suite checks the same on a
// few models with the page's real layout (browser_atlas_models.cjs, "the opening view ...").
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { installPage } from './model_stage_stub.mjs';

const [model3d, ...files] = process.argv.slice(2);
const load = (file) => import(pathToFileURL(path.join(model3d, file)).href);
const bundles = files.map((file) => JSON.parse(fs.readFileSync(file, 'utf8')));

// The stage's box as model3d.css lays it out in a window of 1440x900, 360x780 and 1920x1080.
const SIZES = { laptop: [742, 558], phone: [326, 320], projector: [742, 670] };
const FEW_UNITS = 30; // (scene.js: an array of this many units or fewer shows every one at first)

const page = installPage();
const { createStage } = await load('scene.js');
const { solidsOf } = await load('shapes.js');

// ---- the camera, from the stage's debug state alone (as the browser suite does)
const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const unit = (a) => a.map((v) => v / Math.hypot(...a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function camera(state) {
  const { position, target } = state.camera;
  const forward = unit(sub(target, position));
  const right = unit(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const tv = Math.tan((state.fov * Math.PI) / 360);
  return (point) => { // [x, y] as fractions of the half frame, or null behind
    const p = sub(point, position);
    const depth = dot(p, forward);
    return depth > 0 ? [dot(p, right) / depth / (tv * (state.width / state.height)), dot(p, up) / depth / tv] : null;
  };
}
const corners = (box) => Array.from({ length: 8 }, (_, k) => [0, 1, 2].map((i) => box[(k >> i) & 1 ? 'max' : 'min'][i]));
const within = (at) => Boolean(at) && Math.abs(at[0]) <= 1 + 1e-6 && Math.abs(at[1]) <= 1 + 1e-6;
const union = (boxes) => boxes.reduce((all, b) => (all ? {
  min: all.min.map((v, i) => Math.min(v, b.min[i])), max: all.max.map((v, i) => Math.max(v, b.max[i])),
} : b), null);
/** Does the box stand between the eye and the point? */
function between(box, eye, at) {
  let [lo, hi] = [0, 0.999];
  for (let i = 0; i < 3; i++) {
    const d = at[i] - eye[i] || 1e-9;
    const [a, b] = [(box.min[i] - eye[i]) / d, (box.max[i] - eye[i]) / d];
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  }
  return lo <= hi;
}

const out = [];
for (const [size, [width, height]] of Object.entries(SIZES)) {
  for (const bundle of bundles) {
    const stage = createStage(page.box(width, height), { models: [{ bundle }], reducedMotion: true });
    page.frames();
    const state = globalThis.__hepAtlasModel.state;
    const see = camera(state);
    const largest = Math.max(...sub(bundle.bounds.max, bundle.bounds.min));
    const problems = [];
    const shown = state.figures.filter((f) => f.visible);
    for (const figure of shown) {
      const { min, max } = figure.box;
      // (beside a model under half a metre the person is framed from the feet up)
      if (figure.id === 'person' && largest < 0.5) {
        if (!within(see([(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2]))) problems.push("the person's feet are out of the frame");
      } else if (!corners(figure.box).every((c) => within(see(c)))) problems.push(`the ${figure.id} reaches past the frame`);
    }
    const model = union(state.layers.filter((l) => l.box && !l.ghost).map((l) => l.box));
    let px = null;
    if (model) {
      const seen = corners(model).map(see);
      if (!seen.every(within)) problems.push('the model reaches past the frame');
      else {
        px = Math.max(...[state.width, state.height].map((side, i) => ((Math.max(...seen.map((p) => p[i]))
          - Math.min(...seen.map((p) => p[i]))) * side) / 2));
      }
    }
    const units = bundle.layers.filter((l) => l.geom.kind === 'ground_units')
      .flatMap((l) => solidsOf(l.geom).instances?.offsets ?? []);
    const few = bundle.template === 'surface-array' && units.length > 0 && units.length <= FEW_UNITS;
    if (few) {
      for (const at of units) {
        const where = at.map((v) => Math.round(v)).join(', ');
        if (!within(see(at))) problems.push(`the unit at ${where} is out of the frame`);
        for (const figure of shown) {
          if (between(figure.box, state.camera.position, at)) problems.push(`the ${figure.id} hides the unit at ${where}`);
        }
      }
    }
    out.push({ size, slug: bundle.slug, largest, figures: state.figures.map((f) => f.visible), px, units: few ? units.length : null, problems });
    stage.destroy();
  }
}
console.log(JSON.stringify(out));
