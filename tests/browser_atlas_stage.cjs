/* The 3D stage alone (static/atlas/js/model3d/scene.js): sizes, rest, cutaway, budget,
 * picking, walking and leaving nothing behind. It draws the made-up models of
 * tests/fixtures/atlas_model_bundle.json and then every built model, on a blank page. */
const { chromium, webkit } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const engine = process.env.HEP_BROWSER || 'chromium';
const base = process.env.HEP_URL || 'http://127.0.0.1:8876';
const EVERY = 20; // models opened in one browser context
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/atlas_model_bundle.json'), 'utf8'));

(async () => {
  const browser = await ({ chromium, webkit }[engine]).launch();
  const errors = [];
  /** A blank page in its own context with the stage loaded and `open3d`. */
  const stagePage = async () => {
    const page = await (await browser.newContext({ viewport: { width: 1200, height: 800 } })).newPage();
    page.setDefaultTimeout(60000);
    // (three.js logs the refused context itself; only uncaught errors count.)
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/atlas/stage-test', (route) => route.fulfill({ contentType: 'text/html',
      body: '<!DOCTYPE html><meta charset=utf-8><body style="margin:0"><div id=host style="width:900px;height:560px"></div></body>' }));
    await page.goto(`${base}/atlas/stage-test`);
    await page.evaluate(async (bundles) => {
      window.bundles = bundles;
      window.S = await import('/atlas/js/model3d/scene.js');
      window.G = await import('/atlas/js/model3d/shapes.js');
      window.picked = [];
      window.open3d = (bundle, options = {}) => {
        window.stage?.destroy();
        window.bundle = bundle;
        window.stage = window.S.createStage(document.getElementById('host'), {
          models: [{ bundle }], reducedMotion: true, onPick: (id) => window.picked.push(id), ...options,
        });
      };
      window.settled = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      window.state = async () => { await window.settled(); return window.__hepAtlasModel.state; };
    }, fixture);
    return page;
  };
  let page = await stagePage();
  const open = (name, options) => page.evaluate(async ({ name, options }) => {
    window.open3d(window.bundles[name], options);
    return window.state();
  }, { name, options });
  const run = (code) => page.evaluate(async (code) => {
    await (new Function(`return (async () => { ${code} })()`))();
    return window.state();
  }, code);
  const layer = (state, id) => state.layers.find((l) => l.id === id);
  const near = (got, want, tolerance, what) => assert.ok(Math.abs(got - want) <= tolerance, `${what}: ${got} is not ${want}`);
  const pass = (name) => console.log(`PASS ${name}`);

  // Sizes: drawn vertices against the numbers of the bundle.
  let state = await open('collider');
  assert.equal(state.ready, true);
  assert.equal(state.cut, true, 'the cut is open at first');
  state = await run('window.stage.setCut(false);');
  const coil = layer(state, 'solenoid').box;
  near(coil.max[0], 3.462, 0.004, 'coil radius');
  near(coil.max[2], 6.25, 0.007, 'coil half-length');
  near(layer(state, 'forward').box.min[2], -12.85, 0.013, 'mirrored part');
  for (const name of ['collider', 'every_kind']) {
    await open(name);
    for (const cut of [true, false]) {
      const rows = await page.evaluate(async (cut) => {
        window.stage.setCut(cut);
        const s = await window.state();
        const geoms = new Map(window.bundle.layers.map((l) => [l.id, l.geom]));
        return window.bundle.layers.filter((l) => !l.ghost).map((l) => ({
          id: l.id, unit: l.geom.unit_d ?? 0, drawn: s.layers.find((d) => d.id === l.id).box,
          want: window.G.geomBounds(l.geom, { cut, hostGeom: geoms.get(l.geom.on) ?? null }),
        }));
      }, cut);
      for (const { id, unit, drawn, want } of rows) {
        const size = Math.max(...want.max.map((v, i) => v - want.min[i]));
        for (const end of ['min', 'max']) {
          want[end].forEach((v, i) => near(drawn[end][i], v, size / 1000 + unit / 2, `${name}/${id} ${end}[${i}] cut=${cut}`));
        }
      }
    }
  }
  pass('drawn sizes are the sizes of the bundle');

  // Figures: always there, typical sizes, on the floor, never inside; bus from 5 m, building from 15 m.
  state = await open('collider');
  assert.deepEqual(state.figures.map((f) => [f.id, f.visible]), [['person', true], ['bus', true], ['building', true]]);
  const person = state.figures[0].box;
  near(person.max[1] - person.min[1], 1.8, 0.01, 'the person');
  near(state.figures[2].box.max[1] - state.figures[2].box.min[1], 30, 0.01, 'the building');
  for (const figure of state.figures) {
    near(figure.box.min[1], -7, 0.01, `${figure.id} stands on the floor`);
    assert.ok(figure.box.min[0] > 7 || figure.box.max[2] < -12.85 || figure.box.min[2] > 12.85, `${figure.id} is outside`);
  }
  assert.equal(await page.locator('.m3-tag:visible').count() > 0, true);
  assert.match(await page.locator('.m3-tag[data-figure=person]').innerText(), /^Person, 1\.8 m/);
  // Every figure that is shown is wholly inside the picture from the start.
  const inFrame = (seen) => {
    const { position, target } = seen.camera;
    const sub = (a, b) => a.map((v, i) => v - b[i]);
    const unit = (a) => a.map((v) => v / Math.hypot(...a));
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
    const forward = unit(sub(target, position));
    const right = unit(cross(forward, [0, 1, 0]));
    const up = cross(right, forward);
    const tv = Math.tan((seen.fov * Math.PI) / 360);
    for (const figure of seen.figures.filter((f) => f.visible)) {
      for (let k = 0; k < 8; k++) {
        const p = sub([0, 1, 2].map((i) => figure.box[(k >> i) & 1 ? 'max' : 'min'][i]), position);
        const depth = dot(p, forward);
        assert.ok(depth > 0 && Math.abs(dot(p, right)) <= depth * tv * (seen.width / seen.height) && Math.abs(dot(p, up)) <= depth * tv,
          `${figure.id} reaches past the frame`);
      }
    }
  };
  inFrame(state);
  assert.equal(await page.locator('.m3-tag[data-figure=building]').isVisible(), true);
  const before = state.camera.position;
  state = await run('window.stage.setFigures(false);');
  assert.deepEqual(state.figures.map((f) => f.visible), [true, false, false]);
  assert.notDeepEqual(state.camera.position, before, 'hiding them comes closer');
  state = await run('window.stage.setFigures(true);');
  inFrame(state);
  state = await run(`window.open3d({ ...window.bundles.collider, slug: 'small',
    bounds: { min: [-1, -1, -1], max: [1, 1, 1] },
    layers: [{ id: 'a', role: 'tracker', ghost: false, geom: { kind: 'tube', r0: 0, r1: 1, z0: -1, z1: 1 } }] });`);
  assert.deepEqual(state.figures.map((f) => f.visible), [true, false, false], 'under 5 m, one press away');
  state = await run(`window.open3d({ ...window.bundles.collider, slug: 'middle',
    bounds: { min: [-5, -5, -5], max: [5, 5, 5] },
    layers: [{ id: 'a', role: 'tracker', ghost: false, geom: { kind: 'tube', r0: 0, r1: 5, z0: -5, z1: 5 } }] });`);
  assert.deepEqual(state.figures.map((f) => f.visible), [true, true, false], 'from 5 m the bus, the building from 15 m');
  state = await run(`window.open3d({ ...window.bundles.collider, slug: 'small',
    bounds: { min: [-1, -1, -1], max: [1, 1, 1] },
    layers: [{ id: 'a', role: 'tracker', ghost: false, geom: { kind: 'tube', r0: 0, r1: 1, z0: -1, z1: 1 } }] });`);
  state = await run('window.stage.setFigures(true);');
  assert.deepEqual(state.figures.map((f) => f.visible), [true, true, true]);
  pass('person, bus and building');

  // Ghosts faint, the rest solid; a chosen part keeps its colour and the others fade.
  state = await open('collider');
  for (const l of state.layers) assert.equal(l.opacity, l.ghost ? 0.15 : 1, l.id);
  const colour = layer(state, 'solenoid').colour;
  state = await run("window.stage.select('solenoid');");
  assert.equal(state.selected, 'solenoid');
  assert.deepEqual([layer(state, 'solenoid').opacity, layer(state, 'yoke').opacity, layer(state, 'endcaps').opacity], [1, 0.35, 0.15]);
  assert.equal(layer(state, 'solenoid').colour, colour);
  state = await run("window.stage.select('endcaps');");
  assert.equal(layer(state, 'endcaps').opacity, 0.15, 'a ghost is never filled');
  state = await run("window.stage.select(null); window.stage.setVisible('yoke', false);");
  assert.equal(layer(state, 'yoke').visible, false);
  pass('ghosts, selection and hiding');

  // Themes change the clear colour and the layer colours in place.
  const dark = { background: state.background, colour: layer(state, 'solenoid').colour };
  state = await run("window.stage.setTheme('projector');");
  assert.equal(state.background, '#ffffff');
  assert.notEqual(dark.background, state.background);
  assert.notEqual(layer(state, 'solenoid').colour, dark.colour);
  pass('themes');

  // A press on a cut face picks that part; a drag does not; empty space clears.
  await open('collider');
  const at = async (point) => page.evaluate((point) => window.stage.project(point), point);
  const coilFace = await at([3.3, 0, 0]);
  await page.mouse.click(...coilFace);
  await page.mouse.click(5, 5);
  assert.deepEqual(await page.evaluate(() => window.picked.splice(0)), ['solenoid', null]);
  await page.mouse.move(...coilFace);
  await page.mouse.down();
  await page.mouse.move(coilFace[0] + 40, coilFace[1] + 10, { steps: 3 });
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => window.picked.splice(0)), []);
  pass('picking');

  // At rest nothing is drawn: after opening, and again after a drag with damping.
  await open('collider', { reducedMotion: false });
  const resting = async () => {
    let last = -1;
    for (let i = 0; i < 100; i++) {
      const { renders } = await page.evaluate(() => window.__hepAtlasModel.state);
      if (renders === last) return renders;
      last = renders;
      await page.waitForTimeout(600);
    }
    throw new Error('rendering never stops');
  };
  const first = await resting();
  await page.waitForTimeout(1000);
  assert.equal((await page.evaluate(() => window.__hepAtlasModel.state)).renders, first, 'at rest');
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await page.mouse.move(420, 320, { steps: 4 });
  await page.mouse.up();
  assert.ok(await resting() > first, 'a drag draws');
  await open('collider');
  const still = await page.evaluate(async () => {
    const before = (await window.state()).camera.position;
    window.stage.nudge({ turn: 10 });
    const after = window.__hepAtlasModel.state.camera.position; // at once: no animation
    return { moved: before.some((v, i) => Math.abs(v - after[i]) > 0.1) };
  });
  assert.equal(still.moved, true, 'reduced motion moves at once');
  pass('render on demand');

  // Walking: from by the centre, outwards, naming the part; stepping outside restores.
  state = await open('collider');
  const outside = state.camera.position;
  const walk = await page.evaluate(() => { window.stage.setCut(false); window.stage.enterWalk(); return window.stage.walkTo(0.1); });
  assert.equal(walk.where, 'inside');
  const holds = await page.evaluate(() => window.G.layerAt(window.bundles.collider,
    window.__hepAtlasModel.state.camera.position).id);
  assert.equal(walk.layer.id, holds, 'the part the eye is in is named');
  state = await page.evaluate(() => window.state());
  assert.deepEqual([state.cut, state.walk], [true, 0.1]);
  near(Math.hypot(...state.camera.position), walk.distance, 0.001, 'that far from the centre');
  assert.ok(state.camera.position.every((v) => v > 0), 'in the quarter that is cut away');
  assert.ok(await page.evaluate(() => window.__hepAtlasModel.inView().length >= 2), 'two parts in the picture');
  state = await run('window.stage.leaveWalk();');
  assert.deepEqual([state.cut, state.walk], [false, null]);
  state.camera.position.forEach((v, i) => near(v, outside[i], 0.01, 'back where it was'));

  // The walk ends outside, still looking at the middle; turning one's head is added to it.
  const ahead = () => page.evaluate(() => Boolean(window.stage.project([0, 0, 0])));
  const end = await page.evaluate(() => { window.stage.enterWalk(); return window.stage.walkTo(1); });
  assert.equal(end.where, 'outside');
  assert.ok(end.distance > walk.distance);
  assert.equal(await ahead(), true, 'the centre is ahead');
  await page.evaluate(() => { window.stage.nudge({ turn: 180 }); });
  assert.equal(await ahead(), false, 'and behind after turning round');
  // A string array is left upwards, and looked down on from above the surface.
  await open('every_kind');
  const depths = await page.evaluate(() => {
    window.open3d({ ...window.bundles.every_kind, template: 'string-array',
      bounds: { min: [-500, -2450, -500], max: [500, 1, 500] },
      layers: [{ id: 'deep', role: 'photodetectors', ghost: false, geom: { kind: 'strings', count: 7,
        spacing: 125, unit_d: 5, units_per_string: 10, y0: -2450, y1: -1450, at: [0, 0, 0] } }] });
    window.stage.enterWalk(1);
    const top = window.stage.project([0, -1950, 0]);
    return { top: top && top[1], eye: window.__hepAtlasModel.state.camera.position[1],
      height: window.__hepAtlasModel.state.height };
  });
  assert.ok(depths.eye > 0 && depths.top > 0 && depths.top < depths.height, `looking down: ${JSON.stringify(depths)}`);
  pass('walking');

  // Tags: a figure is named while part of it is in the picture, and in an array the tags of
  // figures too small to see stand above the ground, not over the stations.
  const tagged = await page.evaluate(async () => {
    window.open3d({ ...window.bundles.collider, slug: 'array', template: 'surface-array',
      bounds: { min: [-30000, 0, -30000], max: [30000, 2, 30000] },
      layers: [{ id: 'g', role: 'photodetectors', ghost: false,
        geom: { kind: 'ground_units', count: 900, spacing: 1500, unit_d: 4, unit_height: 1.2, at: [0, 0, 0] } }] });
    await window.settled();
    const { min, max } = window.__hepAtlasModel.state.layers[0].box;
    const corners = [min[0], max[0]].flatMap((x) => [min[2], max[2]].map((z) => window.stage.project([x, max[1], z])[1]));
    const bottoms = [...document.querySelectorAll('.m3-tag')].filter((t) => t.offsetParent)
      .map((t) => t.getBoundingClientRect().bottom - document.getElementById('host').getBoundingClientRect().top);
    const words = [...document.querySelectorAll('.m3-tag')].filter((t) => t.offsetParent).map((t) => t.textContent);
    return { words, ground: Math.min(...corners), bottoms, leader: document.querySelector('.m3-leader').style.display };
  });
  assert.deepEqual(tagged.words, ['Person, bus and building: too small to see from here'], 'specks share one tag');
  for (const bottom of tagged.bottoms) assert.ok(bottom <= tagged.ground, `a tag covers the array: ${JSON.stringify(tagged)}`);
  assert.equal(tagged.leader, 'block');
  // Push the bus's middle out of the picture, leaving its near end in it.
  await open('collider');
  const edge = await page.evaluate(async () => {
    const { min, max } = window.__hepAtlasModel.state.figures[1].box;
    const middle = () => window.stage.project([(min[0] + max[0]) / 2, max[1], (min[2] + max[2]) / 2]);
    const host = document.getElementById('host');
    window.stage.nudge({ zoom: 0.6 }); // the reader has moved closer: a new width no longer frames it afresh
    await window.settled();
    const xs = [min[0], max[0]].flatMap((x) => [min[2], max[2]].map((z) => [x, min[1], z]));
    for (let width = 900; width > 100; width -= 10) {
      host.style.width = `${width}px`;
      await window.settled();
      await window.settled();
      const near = Math.min(...xs.map((p) => window.stage.project(p)[0]));
      if (middle()[0] > width && near < width - 40) {
        const shown = Boolean(document.querySelector('.m3-tag[data-figure=bus]').offsetParent);
        host.style.width = '900px';
        return { width, shown };
      }
    }
    host.style.width = '900px';
    return null;
  });
  assert.ok(edge, 'a width at which only part of the bus is in view');
  assert.equal(edge.shown, true, 'the part in view is named');
  pass('tags');

  // Strings are cut too: the sensors in the quarter x > 0, z > 0 go. Stations on the ground
  // have no inside to open: the same cut leaves every one of them standing.
  state = await open('every_kind');
  for (const id of ['strings', 'ground']) {
    const open3 = layer(state, id);
    const whole = layer(await run('window.stage.setCut(false);'), id);
    state = await run('window.stage.setCut(true);');
    assert.equal(whole.units, id === 'strings' ? 190 : 19, `${id}: all drawn`);
    if (id === 'ground') assert.equal(open3.units, whole.units, `${id}: ${open3.units} of ${whole.units} when open`);
    else assert.ok(open3.units < whole.units && open3.units > 0, `${id}: ${open3.units} of ${whole.units} when open`);
  }
  pass('strings are cut open, ground stations are left whole');

  // A saved picture, a track laid over the model, a close look at one part.
  state = await open('collider');
  const picture = await page.evaluate(async () => {
    const url = window.stage.snapshot({ width: 640, height: 400 });
    const image = new Image();
    image.src = url;
    await image.decode();
    const c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
    const g = c.getContext('2d');
    g.drawImage(image, 0, 0);
    const data = g.getImageData(0, 0, c.width, c.height).data;
    let drawn = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] !== data[0] || data[i + 1] !== data[1]) drawn += 1;
    c.width = 0;
    return { width: image.width, height: image.height, share: drawn / (data.length / 4) };
  });
  assert.deepEqual([picture.width, picture.height], [640, 400]);
  assert.ok(picture.share > 0.05, `the picture shows the model (${picture.share})`);
  const track = await page.evaluate(async () => {
    const THREE = await import('/atlas/vendor/three/three.module.min.js');
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(5, 5, 0)]),
      new THREE.LineBasicMaterial());
    window.stage.addOverlay(line);
    const added = (await window.state()).overlay;
    window.stage.clearOverlay();
    return [added, (await window.state()).overlay];
  });
  assert.deepEqual(track, [{ objects: 1 }, null]);
  const far = Math.hypot(...state.camera.position);
  state = await run("window.stage.frame('tracker');");
  assert.ok(Math.hypot(...state.camera.position) < far / 2, 'closer to a small part');
  state = await run('window.stage.home();');
  near(Math.hypot(...state.camera.position), far, far / 100, 'and back');
  pass('picture, overlay and framing');

  // Two models in one room keep their own ids and places; without WebGL nothing is left.
  state = await run(`window.stage.destroy();
    window.stage = window.S.createStage(document.getElementById('host'), { view: 'room', models: [
      { bundle: window.bundles.collider }, { bundle: { ...window.bundles.collider, slug: 'twin' }, offset: [30, 0, 0] }] });`);
  assert.deepEqual([state.view, state.slugs], ['room', ['fixture-collider', 'twin']]);
  near(layer(state, 'twin/solenoid').box.max[0] - layer(state, 'fixture-collider/solenoid').box.max[0], 30, 0.01, 'offset');
  const refused = await page.evaluate(() => {
    window.stage.destroy();
    window.stage = null;
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = () => null;
    try {
      window.S.createStage(document.getElementById('host'), { models: [{ bundle: window.bundles.collider }] });
      return 'made';
    } catch {
      return document.getElementById('host').childElementCount;
    } finally {
      HTMLCanvasElement.prototype.getContext = real;
    }
  });
  assert.equal(refused, 0, 'no WebGL: it throws and adds nothing');
  pass('two models in a room, and no WebGL');

  // Ten openings leave one canvas at a time, and nothing after.
  for (let i = 0; i < 10; i++) {
    await open(i % 2 ? 'every_kind' : 'collider');
    assert.equal(await page.locator('canvas').count(), 1);
  }
  const left = await page.evaluate(() => {
    const before = window.__hepAtlasModel.state.disposed;
    window.stage.destroy();
    window.stage.destroy();
    const after = { canvases: document.querySelectorAll('canvas').length, hook: '__hepAtlasModel' in window,
      children: document.getElementById('host').childElementCount, counted: window.stage.debug().disposed - before };
    window.stage = null;
    return after;
  });
  assert.deepEqual(left, { canvases: 0, hook: false, children: 0, counted: 1 });
  pass('nothing is left behind');

  // Every built model stays within 40 draw calls and 500,000 triangles, open and whole.
  const index = await page.evaluate(async () => {
    const response = await fetch('/atlas/generated/models/index.json');
    return response.ok ? Object.keys((await response.json()).models) : [];
  });
  assert.ok(index.length > 0, 'there are built models');
  for (const [n, slug] of index.entries()) {
    // a fresh context every 20 models: the browser's memory must not be the suite's to lose
    if (n % EVERY === 0) {
      await page.context().close();
      page = await stagePage();
    }
    const bundle = await page.evaluate(async (slug) => (await fetch(`/atlas/generated/models/${slug}.json`)).json(), slug);
    for (const cut of [true, false]) {
      state = await page.evaluate(async ({ bundle, cut }) => {
        if (cut) window.open3d(bundle);
        window.stage.setCut(cut);
        return window.state();
      }, { bundle, cut });
      assert.ok(state.ready && state.drawCalls > 0 && state.drawCalls <= 40, `${slug}: ${state.drawCalls} draw calls`);
      assert.ok(state.triangles <= 500000, `${slug}: ${state.triangles} triangles`);
      assert.equal(state.figures.length, 3, slug);
      console.log(`MODEL ${slug} cut=${cut} calls=${state.drawCalls} triangles=${state.triangles}`);
    }
  }
  pass(`${index.length} built models within budget`);

  assert.deepEqual(errors, []);
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });
