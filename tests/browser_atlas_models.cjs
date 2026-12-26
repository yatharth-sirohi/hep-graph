/* The walk-in detector pages (models.md 3.14; BUILD_PLAN corrections 16, 32 and 41).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_models.cjs
   Uses the generated data tree. The test browser draws 3D in software: every check waits on
   state, never on a number of milliseconds, and nothing is asserted about frame rate.
   HEP_ONLY="words" runs only the checks whose name holds them. */
const assert = require('node:assert/strict');
const { clickMenu } = require('./browser_support/atlas_shell.cjs');
const { plateau } = require('./browser_support/memory_plateau.cjs');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { chromium, webkit, firefox } = require('playwright');
const { walkWordsDisagree } = require('./browser_support/walk_words.cjs');

const base = process.env.HEP_URL || 'http://127.0.0.1:8790';
const engine = process.env.HEP_BROWSER || 'chromium';
const only = process.env.HEP_ONLY || '';
const root = path.join(__dirname, '..');
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const index = read('static/atlas/generated/models/index.json').models;
const SLUGS = Object.keys(index);
const FLAGSHIPS = SLUGS.filter((s) => index[s].level === 'layered');

// The checks that open a model at a time run on a fixed sample, so that the suite stays quick:
// the flagships, a shell of each template, and an array of each kind (what its layers are and
// how their units are placed). The stage suite opens every built model once within its drawing
// budget. HEP_ALL=1 runs them on every model.
const SAMPLE = (() => {
  if (process.env.HEP_ALL) return SLUGS;
  const kinds = new Map();
  for (const slug of [...SLUGS].sort()) {
    const { template, layers } = read(`static/atlas/generated/models/${slug}.json`);
    const keys = [`${template} ${index[slug].level}`];
    if (template === 'string-array' || template === 'surface-array') {
      for (const { geom } of layers) {
        keys.push(`${template} ${geom.kind} ${['positions', 'grid', 'stations', 'on'].filter((k) => geom[k]).join(' ')}`);
      }
    }
    for (const key of keys) if (!kinds.has(key)) kinds.set(key, slug);
  }
  return [...new Set([...FLAGSHIPS, ...kinds.values()])];
})();

const axePath = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((dir) => path.join(dir, 'axe-core', 'axe.min.js')).find((file) => file && fs.existsSync(file));

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox' };
const PROJECTOR = { viewport: { width: 1920, height: 1080 } };

// ---- small geometry, so that the frame check does not trust the page's own projection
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
function assertInFrame(state, box, what) {
  const see = camera(state);
  for (const corner of corners(box)) {
    const at = see(corner);
    assert.ok(at && Math.abs(at[0]) <= 1 && Math.abs(at[1]) <= 1, `${what} reaches past the frame (${at})`);
  }
}

/** The share of pixels in a PNG that differ from its commonest colour. */
function inked(png, part = [0, 1]) {
  let at = 8;
  const data = [];
  let width = 0;
  let height = 0;
  let channels = 4;
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    const type = png.toString('ascii', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); channels = body[9] === 6 ? 4 : 3; }
    if (type === 'IDAT') data.push(body);
    at += length + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const lines = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= channels ? lines[y * stride + x - channels] : 0;
      const b = y ? lines[(y - 1) * stride + x] : 0;
      const c = y && x >= channels ? lines[(y - 1) * stride + x - channels] : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a
        : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      lines[y * stride + x] = (v + [0, a, b, (a + b) >> 1, paeth][filter]) & 255;
    }
  }
  const counts = new Map();
  let total = 0;
  for (let y = Math.floor(height * part[0]); y < height * part[1]; y++) {
    for (let x = 0; x < width; x++) {
      const key = lines.readUIntBE(y * stride + x * channels, 3);
      counts.set(key, (counts.get(key) || 0) + 1);
      total += 1;
    }
  }
  return 1 - Math.max(...counts.values()) / total;
}

const noWebGL = () => {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function patched(type, ...rest) {
    return type === 'webgl2' ? null : original.call(this, type, ...rest);
  };
};

(async () => {
  const browser = await { chromium, webkit, firefox }[engine].launch();
  const results = [];
  async function record(name, fn) {
    if (only && !name.includes(only)) return;
    const contexts = [];
    const errors = [];
    const began = Date.now();
    const open = async (route, options = DESKTOP, { gl = true, ready = true, before = null } = {}) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      if (!gl) await context.addInitScript(noWebGL);
      const page = await context.newPage();
      page.setDefaultTimeout(90000);
      page.on('pageerror', (error) => errors.push(error.message));
      page.requested = [];
      page.on('request', (request) => page.requested.push(new URL(request.url()).pathname));
      if (before) await before(page);
      await page.goto(base + route);
      if (ready && route.includes('/view/model/')) {
        if (gl) await page.waitForFunction(() => window.__hepAtlasModel?.state.ready);
        else await page.locator('.m3-flat svg').waitFor();
      }
      return page;
    };
    try {
      await fn(open);
      assert.deepEqual(errors, []);
      console.log(`PASS ${name}`);
      console.log(`  ${Math.round((Date.now() - began) / 1000)} s`);
      results.push(true);
    } catch (error) {
      console.log(`FAIL ${name}\n  ${String((error && error.stack) || error).slice(0, 2500)}`);
      results.push(false);
    } finally {
      for (const context of contexts) await context.close();
    }
  }
  /** Every 20 models a new browser context: with all of them (HEP_ALL) one tab's memory
   * must not be able to exhaust the machine. */
  const fresh = async (open, page, n, size) => {
    if (!n || n % 20) return page;
    await page.context().close();
    return open('/atlas/view/models', size);
  };
  const state = (page) => page.evaluate(() => new Promise((done) => {
    requestAnimationFrame(() => requestAnimationFrame(() => done(window.__hepAtlasModel.state)));
  }));
  const until = (page, predicate, arg) => page.waitForFunction(predicate, arg);
  const layer = (s, id) => s.layers.find((l) => l.id === id);
  const query = (page) => page.evaluate(() => { // (the timeline's year rides along in every address)
    const all = Object.fromEntries(new URLSearchParams(window.location.search));
    delete all.y;
    return all;
  });

  // 1
  await record('first load: nothing of the models before one is opened', async (open) => {
    const page = await open('/atlas');
    await page.locator('#start-card').waitFor();
    await page.waitForLoadState('networkidle');
    assert.deepEqual(page.requested.filter((p) => /three|\/model3d|\/generated\/models\/|views\/model\.js|views\/models-list/.test(p)), []);
    assert.ok(page.requested.some((p) => p.endsWith('/model-rows.js')), 'the start-up half is there');
  });

  // 2
  await record('to scale: what is drawn is the bundle', async (open) => {
    for (const slug of ['cms', 'katrin', 'icecube']) {
      const bundle = read(`static/atlas/generated/models/${slug}.json`);
      const page = await open(`/atlas/view/model/${slug}?mc=0`);
      const s = await state(page);
      assert.equal(s.cut, false);
      const want = await page.evaluate(async (bundle) => {
        const { geomBounds } = await import('/atlas/js/model3d/shapes.js');
        const geoms = new Map(bundle.layers.map((l) => [l.id, l.geom]));
        return bundle.layers.filter((l) => !l.ghost).map((l) => ({
          id: l.id, unit: l.geom.unit_d ?? 0, box: geomBounds(l.geom, { hostGeom: geoms.get(l.geom.on) ?? null }),
        }));
      }, bundle);
      await page.context().close();
      assert.ok(want.length >= 2);
      for (const { id, unit: width, box } of want) {
        const size = Math.max(...sub(box.max, box.min));
        for (const end of ['min', 'max']) {
          box[end].forEach((v, i) => assert.ok(Math.abs(layer(s, id).box[end][i] - v) <= size / 1000 + width / 2,
            `${slug}/${id} ${end}[${i}]: ${layer(s, id).box[end][i]} is not ${v}`));
        }
      }
      const person = s.figures.find((f) => f.id === 'person').box;
      assert.ok(Math.abs(person.max[1] - person.min[1] - 1.8) < 0.01);
      if (slug === 'cms') assert.ok(Math.abs(layer(s, 'solenoid').box.max[0] - 3.462) <= 0.004, 'the coil');
    }
  });

  // correction 41: from the authored files, converted here, not by the resolver
  await record('to scale: the drawn boxes hold the numbers of the authored files', async (open) => {
    const METRES = { mm: 0.001, cm: 0.01, m: 1, km: 1000, inch: 0.0254, ft: 0.3048 };
    let checked = 0;
    for (const slug of FLAGSHIPS) {
      const record41 = read(`data/atlas/models/${slug}.json`);
      const detector = read(`data/atlas/detectors/${slug}.json`);
      const page = await open(`/atlas/view/model/${slug}?mc=0`);
      const s = await state(page);
      for (const row of record41.layers) {
        const drawn = layer(s, row.id);
        const dims = row.dims || {};
        const metres = (key) => {
          let q = dims[key];
          if (!q || q.bound) return null;
          if (q.from_spec) q = detector.specs[q.from_spec];
          return METRES[q.unit] === undefined ? null : q.value * METRES[q.unit];
        };
        if (drawn.ghost || !drawn.box || row.phi_from || dims.phi_from) continue;
        const size = sub(drawn.box.max, drawn.box.min);
        const mirrored = row.repeat?.mirror;
        const same = (got, want, what) => {
          assert.ok(Math.abs(got - want) <= want * 0.01 + 0.001, `${slug}/${row.id} ${what}: drawn ${got}, authored ${want}`);
          checked += 1;
        };
        const k = { x: 0, y: 1, z: 2 }[row.axis || 'z'];
        const cross2 = [0, 1, 2].filter((i) => i !== k);
        const round = ['tube', 'disk', 'vessel', 'cone', 'toroid', 'sphere'].includes(row.shape);
        if (round) {
          const wall = metres('wall') ?? 0;
          let radius = metres('r_out') ?? (metres('d_out') !== null ? metres('d_out') / 2 : null);
          const inner = metres('r_in') ?? (metres('d_in') !== null ? metres('d_in') / 2 : null);
          if (radius === null && inner !== null) {
            radius = inner + (metres('thickness') ?? wall);
            if (row.shape === 'vessel' && !wall) radius = inner + Math.max(0.01, 0.004 * inner);
          }
          if (radius !== null && row.shape !== 'cone') {
            // (a toroid's coils stand between the axes: its box is narrower than the coils reach)
            for (const i of row.shape === 'toroid' ? [] : (row.shape === 'sphere' || (row.form === 'sphere')) ? [0, 1, 2] : cross2) {
              same(size[i] / 2, radius, `radius along ${'xyz'[i]}`);
            }
          }
          const length = metres('length') ?? (metres('half_length') !== null ? 2 * metres('half_length') : null);
          if (length !== null && !mirrored && row.shape !== 'vessel' && row.form !== 'sphere') same(size[k], length, 'length');
          if (metres('z_to') !== null && !mirrored) {
            assert.ok(Math.abs(drawn.box.max[k] - metres('z_to')) <= Math.abs(metres('z_to')) * 0.01 + 0.005, `${slug}/${row.id} z_to`);
            checked += 1;
          }
        } else if (['box', 'dipole', 'plane_stack'].includes(row.shape)) {
          for (const [full, half, i] of [['width', 'half_width', 0], ['height', 'half_height', 1], ['length', 'half_length', 2]]) {
            const want = metres(full) ?? (metres(half) !== null ? 2 * metres(half) : null);
            if (want === null || mirrored || (row.shape === 'box' && dims.wall && row.form === 'vessel')) continue;
            // a stack's own direction is first to last plane, or more by one plane's thickness
            if (row.shape === 'plane_stack' && i === k) continue;
            same(size[i], want, full);
          }
        } else if (row.shape === 'string_array') {
          assert.ok(Math.abs(-drawn.box.min[1] - metres('depth_bottom')) <= 20, `${slug}/${row.id} depth`);
          // or so many steps of the sourced sensor spacing above the lowest sensor
          const top = metres('depth_top')
            ?? metres('depth_bottom') - (dims.units_per_string.value - 1) * metres('unit_spacing');
          assert.ok(Math.abs(-drawn.box.max[1] - top) <= 20, `${slug}/${row.id} top`);
          checked += 2;
        }
      }
      await page.context().close();
    }
    assert.ok(checked > 100, `only ${checked} numbers were compared`);
    console.log(`  ${checked} authored numbers compared`);
  });

  // 3
  await record('ghosts are faint and say so', async (open) => {
    const page = await open('/atlas/view/model/cms');
    const s = await state(page);
    const ghosts = s.layers.filter((l) => l.ghost);
    assert.ok(ghosts.length >= 2);
    for (const ghost of ghosts) {
      assert.ok(ghost.opacity <= 0.2);
      assert.match(await page.locator(`.m3-pick[data-layer="${ghost.id}"]`).innerText(), /size (not|only partly) sourced/);
    }
    for (const solid of s.layers.filter((l) => !l.ghost && !l.seeThrough)) assert.equal(solid.opacity, 1, solid.id);
    await page.locator(`.m3-pick[data-layer="${ghosts[0].id}"]`).click();
    assert.match(await page.locator('.m3-panel .m3-ghost').innerText(), /^Size (not|only partly) sourced\..*drawn faintly/s);
    // DECISIONS 2 and 23
    const atlas = await open('/atlas/view/model/atlas');
    assert.match(await atlas.locator('.m3-size-note').innerText(), /46 m/);
    // which version is drawn is on the page, not only in the closed method box
    assert.ok(await atlas.locator('.m3-version').isVisible());
    assert.match(await atlas.locator('.m3-version').innerText(), /^Which version: \S/);
    const dune = await open('/atlas/view/model/dune-far-detector-1');
    const through = (await state(dune)).layers.find((l) => l.seeThrough);
    assert.ok(through);
    await dune.locator(`.m3-pick[data-layer="${through.id}"]`).click();
    assert.match(await dune.locator('.m3-panel').innerText(), /Drawn see-through/);
    // and from a pasted address, where the panel is up before the 3D view
    const linked = await open(`/atlas/view/model/dune-far-detector-1?ml=${through.id}`);
    assert.match(await linked.locator('.m3-panel').innerText(), /Drawn see-through/);
  });

  // 4
  await record('a press on a part opens its number, quote and source', async (open) => {
    const page = await open('/atlas/view/model/cms');
    const s = await state(page);
    await page.locator('.m3-stage').scrollIntoViewIfNeeded();
    const at = camera(s)([3.3, 0, 2]); // on the coil's horizontal cut face
    const box = await page.locator('.m3-canvas').boundingBox();
    await page.mouse.click(box.x + ((at[0] + 1) / 2) * box.width, box.y + ((1 - at[1]) / 2) * box.height);
    await until(page, () => window.__hepAtlasModel.state.selected === 'solenoid');
    const panel = page.locator('.m3-panel');
    assert.equal(await panel.locator('h3').innerText(), 'Superconducting solenoid');
    assert.match(await panel.locator('.m3-facts').innerText(), /Inner diameter: 6\.3 m/);
    assert.equal((await query(page)).ml, 'solenoid');
    await panel.locator('.m3-evidence summary').click();
    await panel.locator('.claim-group').first().waitFor();
    assert.match(await panel.locator('.claim-group').first().innerText(), /6\.3-m cold bore/);
    assert.match(await panel.locator('.claim-group a').first().getAttribute('href'), /^https?:/);
    assert.match(await page.locator('#view-status').innerText(), /Superconducting solenoid\. Magnet\. 6\.3 m inner diameter\./);
    await panel.getByRole('button', { name: 'Next part' }).click();
    assert.notEqual(await panel.locator('h3').innerText(), 'Superconducting solenoid');
  });

  await record('the sources failing leaves the numbers, and can be tried again', async (open) => {
    let blocked = true;
    const page = await open('/atlas/view/model/cms?ml=solenoid', DESKTOP, {
      before: (p) => p.route(/sources\.json/, (route) => (blocked ? route.abort() : route.continue())),
    });
    await page.locator('.m3-evidence summary').first().click();
    await page.getByText('The sources did not load. Try again.').waitFor();
    assert.match(await page.locator('.m3-facts').innerText(), /6\.3 m/);
    blocked = false;
    await page.locator('.m3-evidence').getByRole('button', { name: 'Try again' }).click();
    await page.locator('.m3-evidence .claim-group').first().waitFor();
  });

  await record('an array starts closed, and a part too small to see can be gone to', async (open) => {
    const page = await open('/atlas/view/model/pierre-auger-observatory');
    assert.equal((await state(page)).cut, false);
    assert.equal(await page.locator('#m3-go').isVisible(), false);
    await page.locator('.m3-pick[data-layer="station-tank"]').click();
    await page.locator('#m3-go').click();
    await until(page, () => {
      const s = window.__hepAtlasModel.state;
      return Math.hypot(...s.camera.position.map((v, i) => v - s.camera.target[i])) < 50;
    });
    // and from beside the tank, the way back to a part kilometres across
    await page.locator('.m3-pick[data-layer="infill-array"]').click();
    await page.locator('#m3-go').click();
    await until(page, () => {
      const s = window.__hepAtlasModel.state;
      return Math.hypot(...s.camera.position.map((v, i) => v - s.camera.target[i])) > 3000;
    });
    await page.locator('#m3-cut').click();
    await until(page, () => window.__hepAtlasModel.state.cut);
    assert.equal((await query(page)).mc, '1');
  });

  // M6a: a part under 2 per cent of the frame is offered "Go to this part", on a phone too
  await record('every part too small to see can be gone to, and specks of figures share one tag', async (open) => {
    const page = await open('/atlas/view/model/pierre-auger-observatory', { ...PHONE, reducedMotion: 'reduce' });
    let found = 0;
    for (const slug of ['cms', 'atlas', 'alice', 'katrin', 'pierre-auger-observatory', 'icecube']) {
      await page.goto(`${base}/atlas/view/model/${slug}`);
      await until(page, () => window.__hepAtlasModel?.state.ready);
      const tags = await page.locator('.m3-tag:visible').allInnerTexts();
      if (slug === 'pierre-auger-observatory' || slug === 'icecube') {
        assert.deepEqual(tags, ['Person, bus and building: too small to see from here'], slug);
      }
      // (each part's size on screen, from the camera alone: its largest side at its distance)
      const spans = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
        const s = window.__hepAtlasModel.state;
        done(s.layers.filter((l) => l.box).map((l) => {
          const middle = l.box.min.map((v, i) => (v + l.box.max[i]) / 2);
          const away = Math.hypot(...s.camera.position.map((v, i) => v - middle[i]));
          const size = Math.max(...l.box.max.map((v, i) => v - l.box.min[i]));
          return { id: l.id, px: (size * s.height) / (2 * away * Math.tan((s.fov * Math.PI) / 360)), width: s.width };
        }));
      }))));
      for (const { id, px, width } of await spans()) {
        if (px >= 0.02 * width) continue;
        found += 1;
        await page.locator('#m3-home').evaluate((e) => e.click());
        await page.locator(`.m3-pick[data-layer="${id}"]`).first().evaluate((e) => e.click());
        assert.equal(await page.locator('#m3-go').isVisible(), true, `${slug}/${id} at ${px.toFixed(1)} px`);
        await page.locator('#m3-go').evaluate((e) => e.click());
        await until(page, ([part, least]) => {
          const s = window.__hepAtlasModel.state;
          const { box } = s.layers.find((l) => l.id === part);
          const size = Math.max(...box.max.map((v, i) => v - box.min[i]));
          const away = Math.hypot(...s.camera.position.map((v, i) => v - s.camera.target[i]));
          return (size * s.height) / (2 * away * Math.tan((s.fov * Math.PI) / 360)) > least;
        }, [id, 0.1 * width]);
      }
    }
    assert.ok(found >= 10, `only ${found} parts were small`);
  });

  // 5
  await record('keyboard: choose, cut, walk and step out', async (open) => {
    const page = await open('/atlas/view/model/cms');
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate(() => document.activeElement.id === 'm3-stage')) break;
    }
    assert.equal(await page.evaluate(() => document.activeElement.id), 'm3-stage', 'Tab reaches the stage');
    const before = await state(page);
    await page.keyboard.press('ArrowRight');
    assert.notDeepEqual((await state(page)).camera.position, before.camera.position);
    await page.keyboard.press('n');
    await until(page, () => window.__hepAtlasModel.state.selected === 'pixel-barrel');
    await until(page, () => /Pixel tracker, barrel\. Tracker\./.test(document.getElementById('view-status').textContent));
    assert.equal(await page.evaluate(() => document.activeElement.id), 'm3-stage', 'N keeps the keyboard on the stage');
    await page.keyboard.press('c');
    await until(page, () => !window.__hepAtlasModel.state.cut);
    assert.equal(await page.locator('#m3-cut').getAttribute('aria-pressed'), 'false');
    await page.keyboard.press('w');
    await until(page, () => window.__hepAtlasModel.state.walk !== null && window.__hepAtlasModel.state.cut);
    const start = (await state(page)).walk;
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
    await until(page, (at) => window.__hepAtlasModel.state.walk > at + 0.14, start);
    await until(page, () => /^You are (inside|facing|outside|between) /.test(document.getElementById('view-status').textContent));
    assert.equal(await page.locator('#m3-where').innerText(), await page.locator('#view-status').innerText(), 'said under the stage too');
    assert.equal(await page.locator('#m3-distance').getAttribute('aria-valuetext'), await page.locator('.m3-distance-text').innerText());
    await page.keyboard.press('Escape');
    await until(page, () => window.__hepAtlasModel.state.walk === null && !window.__hepAtlasModel.state.cut);
    assert.equal(await page.evaluate(() => window.location.pathname), '/atlas/view/model/cms');
    await page.keyboard.press('Escape'); // lets go of the part, and stays
    await until(page, () => window.__hepAtlasModel.state.selected === null);
    assert.equal(await page.evaluate(() => window.location.pathname), '/atlas/view/model/cms');
    await page.keyboard.press('0');
    await until(page, () => window.__hepAtlasModel.state.cut);
    // Enter on a row moves to the panel's heading
    await page.locator('.m3-pick[data-layer="solenoid"]').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'm3-panel-name');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.m3-panel').isHidden(), true);
  });

  // M6a: every flagship shows its inside at every step of the walk
  await record('walking in shows parts at every step of every flagship, and says where you are', async (open) => {
    const page = await open('/atlas/view/models');
    const thin = [];
    for (const slug of FLAGSHIPS) {
      await page.goto(`${base}/atlas/view/model/${slug}`);
      await until(page, () => window.__hepAtlasModel?.state.ready);
      await page.locator('#m3-walk').click();
      for (const at of [0, 25, 50, 75, 100]) {
        await page.locator('#m3-distance').fill(String(at));
        await until(page, (walk) => window.__hepAtlasModel.state.walk === walk, at / 100);
        const seen = (await page.evaluate(() => window.__hepAtlasModel.inView())).filter((l) => l.share >= 0.005);
        if (seen.length < 2 || seen.every((l) => l.faint)) thin.push(`${slug} at ${at} per cent: ${JSON.stringify(seen)}`);
        assert.match(await page.locator('#m3-where').innerText(), /^You are (inside|facing|outside|between|among) .+\.$/, `${slug} ${at}`);
        // a part ahead of the eye is not one it is "in": the slider agrees with the line above it
        if (/^You are (facing|among) /.test(await page.locator('#m3-where').innerText())) {
          for (const said of [await page.locator('#m3-distance').getAttribute('aria-valuetext'),
            await page.locator('.m3-distance-text').textContent()]) {
            assert.doesNotMatch(said, /, in /, `${slug} ${at}`);
          }
        }
        // the slider's text, what a screen reader hears of it and the line name one place
        assert.equal(walkWordsDisagree({
          line: await page.locator('#m3-where').textContent(),
          text: await page.locator('.m3-distance-text').textContent(),
          aria: await page.locator('#m3-distance').getAttribute('aria-valuetext'),
          label: await page.locator('label[for="m3-distance"]').textContent(),
        }), null, `${slug} ${at}`);
        // the walk starts in the middle of the detector, an array laid on the ground included
        if (at === 0) assert.doesNotMatch(await page.locator('#m3-where').innerText(), /outside/, slug);
        if (slug === 'alice' && at === 0) assert.equal(await page.locator('#m3-where').innerText(), 'You are inside the Time Projection Chamber (TPC).');
      }
    }
    assert.deepEqual(thin, []);
    // two stations in a line, and a name that counts
    for (const [slug, words] of [['flys-eye', /^You are (inside|between|among the) /], ['kims', /^You are inside one CsI\(Tl\) crystal\.$/]]) {
      await page.goto(`${base}/atlas/view/model/${slug}`);
      await until(page, () => window.__hepAtlasModel?.state.ready);
      await page.locator('#m3-walk').click();
      await until(page, () => window.__hepAtlasModel.state.walk === 0);
      assert.match(await page.locator('#m3-where').innerText(), words, slug);
    }
  });

  await record('the note on marked units names the kind of unit', async (open) => {
    for (const [slug, words] of [['tunka-133', 'Optical detectors are marked larger than they are.'],
      ['grand', 'Antennas are marked larger than they are.']]) {
      const page = await open(`/atlas/view/model/${slug}`);
      await page.locator('#m3-enlarged').waitFor();
      assert.equal(await page.locator('#m3-enlarged').innerText(), words, slug);
      await page.context().close();
    }
  });

  // 6
  await record('the address holds the part, what is hidden, the cut and the walk', async (open) => {
    const page = await open('/atlas/view/model/cms?ml=solenoid&mc=0&mh=ecal-barrel');
    let s = await state(page);
    assert.equal(s.selected, 'solenoid');
    assert.equal(s.cut, false);
    assert.equal(layer(s, 'ecal-barrel').visible, false);
    assert.equal(await page.locator('.m3-eye[data-layer="ecal-barrel"]').getAttribute('aria-label'), 'Show Electromagnetic calorimeter, barrel');
    await page.locator('.m3-eye[data-layer="ecal-barrel"]').click();
    assert.deepEqual(await query(page), { ml: 'solenoid', mc: '0' });
    const walking = await open('/atlas/view/model/cms?mi=40&mc=0');
    s = await state(walking);
    assert.ok(Math.abs(s.walk - 0.4) < 1e-9 && s.cut, 'walking opens the cut');
    assert.equal(await walking.locator('#m3-distance').inputValue(), '40');
    await walking.locator('#m3-distance').fill('70');
    await until(walking, () => new URLSearchParams(window.location.search).get('mi') === '70');
    await walking.locator('#m3-walk').click();
    await until(walking, () => !new URLSearchParams(window.location.search).has('mi'));
    assert.equal((await state(walking)).cut, false, 'the cut is closed again');
    const nonsense = await open('/atlas/view/model/cms?ml=nothing&mh=never,solenoid');
    s = await state(nonsense);
    assert.equal(s.selected, null);
    assert.deepEqual(await query(nonsense), { mh: 'solenoid' });
    // Back and forward
    const nav = await open('/atlas/view/models');
    await nav.locator('.m3-card[data-model="cms"]').click();
    await until(nav, () => window.__hepAtlasModel?.state.ready);
    await nav.locator('.m3-pick[data-layer="solenoid"]').click();
    await nav.goBack();
    await nav.locator('.m3-card').first().waitFor();
    await nav.goForward();
    await until(nav, () => window.__hepAtlasModel?.state.ready && window.__hepAtlasModel.state.selected === 'solenoid');
    // Another model starts clean
    await nav.evaluate(() => import('/atlas/js/state.js').then((m) => m.navigate({ entity: { type: 'view', slug: 'model/lz' } })));
    await until(nav, () => window.__hepAtlasModel?.state.slugs[0] === 'lz' && window.__hepAtlasModel.state.ready);
    assert.deepEqual(await query(nav), {});
  });

  // 7
  await record('at rest nothing is drawn, and reduced motion means no moving camera', async (open) => {
    // every WebGL draw on the page is counted: the hidden globe must be still too
    const page = await open('/atlas/view/model/cms', { ...DESKTOP, reducedMotion: 'reduce' }, {
      before: (p) => p.addInitScript(() => {
        window.__draws = 0;
        const proto = WebGL2RenderingContext.prototype;
        for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
          const original = proto[name];
          proto[name] = function counted(...args) { window.__draws += 1; return original.apply(this, args); };
        }
      }),
    });
    const first = await state(page);
    await page.waitForTimeout(500);
    await page.evaluate(() => { window.__draws = 0; });
    await page.waitForTimeout(1000);
    assert.equal((await state(page)).renders, first.renders);
    assert.equal(await page.evaluate(() => window.__draws), 0, 'something draws while the page is at rest');
    await page.locator('#m3-building').click();
    const hidden = await state(page);
    await page.waitForTimeout(600);
    assert.deepEqual((await state(page)).camera, hidden.camera, 'no camera move after the press');
    assert.notDeepEqual(hidden.camera, first.camera);
    assert.equal(hidden.renders <= first.renders + 3, true);
  });

  // 8
  await record('ten rounds leave no canvas and no hook', async (open) => {
    const page = await open('/atlas/view/models');
    const go = (slug) => page.evaluate((to) => import('/atlas/js/state.js')
      .then((m) => m.navigate({ entity: { type: 'view', slug: to } })), slug);
    for (let round = 0; round < 10; round++) {
      await go('model/cms');
      await until(page, () => window.__hepAtlasModel?.state.ready);
      assert.equal(await page.locator('canvas.m3-canvas').count(), 1);
      await go('models');
      await page.locator('.m3-card').first().waitFor();
      assert.equal(await page.evaluate(() => window.__hepAtlasModel), undefined);
      assert.equal(await page.locator('canvas.m3-canvas, .m3-tags, .export-holder').count(), 0);
    }
    await go('model/cms');
    await until(page, () => window.__hepAtlasModel?.state.ready);
    assert.equal((await state(page)).disposed, 10);
  });

  // 9
  await record('without WebGL: the flat drawing, the list and the panel; no three.js', async (open) => {
    const page = await open('/atlas/view/model/super-kamiokande', DESKTOP, { gl: false });
    assert.match(await page.locator('.m3-fallback-words').innerText(), /cannot show the 3D view/);
    assert.equal(await page.locator('#m3-cut, #m3-walk, #m3-stage').evaluateAll((els) => els.filter((e) => e.offsetParent).length), 0);
    assert.match(await page.locator('.m3-flat svg').textContent(), /Sensors are thinned.*drawn, near the middle/s);
    assert.ok((await page.locator('.m3-flat').innerHTML()).length < 200000);
    for (const figure of ['person', 'bus', 'building']) assert.equal(await page.locator(`.m3-flat g[data-figure=${figure}]`).count(), 1);
    // from 5 m the bus alone: the building only from 15 m (DECISIONS 43)
    const small = await open('/atlas/view/model/lz', DESKTOP, { gl: false });
    for (const [figure, n] of [['person', 1], ['bus', 1], ['building', 0]]) assert.equal(await small.locator(`.m3-flat g[data-figure=${figure}]`).count(), n, `lz ${figure}`);
    await page.locator('#m3-building').click();
    assert.equal(await page.locator('.m3-flat g[data-figure=building]').count(), 0);
    await page.locator('.m3-pick').first().click();
    const id = await page.locator('.m3-pick').first().getAttribute('data-layer');
    assert.equal(await page.locator('.m3-panel h3').isVisible(), true);
    assert.equal((await query(page)).ml, id);
    await page.locator('.m3-eye').nth(1).click();
    const second = await page.locator('.m3-pick').nth(1).getAttribute('data-layer');
    assert.equal(await page.locator(`.m3-flat g[data-layer="${second}"]`).count(), 0);
    assert.deepEqual(page.requested.filter((p) => p.includes('/vendor/three/') || p.endsWith('/scene.js')), []);
    // on a ground array the bus and building are specks, and the drawing says so
    const array = await open('/atlas/view/model/pierre-auger-observatory', DESKTOP, { gl: false });
    assert.match(await array.locator('.m3-flat svg').textContent(), /Ten-storey building, 30 m: too small to see from here/);
  });

  await record('three.js failing to load leaves the drawing and a way to retry', async (open) => {
    let blocked = true;
    const page = await open('/atlas/view/model/cms', DESKTOP, {
      ready: false,
      before: (p) => p.route(/model3d\/scene\.js/, (route) => (blocked ? route.abort() : route.continue())),
    });
    await page.getByText('The 3D view did not load.').waitFor();
    await page.locator('.m3-flat svg').waitFor();
    blocked = false;
    await page.locator('.m3-stage-words').getByRole('button', { name: 'Try again' }).click();
    // (some browsers keep a failed import for the page's life: then the message stays)
    await until(page, () => window.__hepAtlasModel?.state.ready || document.querySelector('.m3-flat svg'));
  });

  // 10
  await record('the theme changes the stage and the colours without a reload', async (open) => {
    const page = await open('/atlas/view/model/cms');
    const dark = await state(page);
    await page.evaluate(() => { window.__stayed = true; document.getElementById('theme-btn').click(); });
    await until(page, (was) => window.__hepAtlasModel.state.background !== was, dark.background);
    const light = await state(page);
    assert.notEqual(layer(light, 'solenoid').colour, layer(dark, 'solenoid').colour);
    assert.equal(await page.locator('.m3-pick[data-layer="solenoid"] .m3-swatch').evaluate((e) => e.style.background), 'rgb(91, 63, 184)');
    assert.equal(await page.evaluate(() => window.__stayed), true);
  });

  // 11
  await record('a phone with touch: no sideways scroll, 44 px controls, page under the stage', async (open) => {
    for (const slug of ['cms', 'atlas']) {
      const page = await open(`/atlas/view/model/${slug}?ml=${slug === 'cms' ? 'solenoid' : 'solenoid'}`, PHONE);
      const sizes = await page.evaluate(() => {
        const host = document.querySelector('.view-host');
        // A glossary term is a word in a sentence (its tap target is enlarged without taking room,
        // classroom.css), not a control; the same rule as the shaft ride's check.
        const small = [...document.querySelectorAll('.m3-root button:not(.gloss-term), .m3-root summary, .m3-root input')]
          .filter((e) => e.offsetParent && (e.getBoundingClientRect().height < 43.5 || e.getBoundingClientRect().width < 43.5))
          .map((e) => e.outerHTML.slice(0, 80));
        return {
          sideways: Math.max(host.scrollWidth - host.clientWidth, document.documentElement.scrollWidth - innerWidth),
          small, below: host.scrollHeight - host.clientHeight,
          stage: document.querySelector('.m3-stage').offsetHeight, height: innerHeight,
        };
      });
      assert.ok(sizes.sideways <= 0, `sideways ${sizes.sideways}`);
      assert.deepEqual(sizes.small, []);
      assert.ok(sizes.stage < 0.6 * sizes.height && sizes.below > 200);
      // one finger turns
      const before = await state(page);
      await page.locator('.m3-stage').evaluate((e) => e.scrollIntoView({ block: 'center' }));
      const box = await page.locator('.m3-canvas').boundingBox();
      const cdp = engine === 'chromium' ? await page.context().newCDPSession(page) : null;
      if (cdp) {
        const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', {
          type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: box.y + box.height / 2 }],
        });
        await touch('touchStart', box.x + 60);
        for (let x = 80; x <= 220; x += 20) await touch('touchMove', box.x + x);
        await touch('touchEnd');
        await until(page, (was) => JSON.stringify(window.__hepAtlasModel.state.camera.position) !== was,
          JSON.stringify(before.camera.position));
      }
    }
  });

  await record('the year bar is shown only where the year is read, and nothing covers the stage on a phone', async (open) => {
    const page = await open('/atlas/view/detector-scale', PHONE, { ready: false });
    await page.locator('#timeline-bar').waitFor();
    const go = async (route, ready) => {
      await page.evaluate((slug) => import('/atlas/js/state.js')
        .then((m) => m.navigate({ entity: { type: 'view', slug } })), route);
      await page.locator(ready).first().waitFor();
    };
    for (const [route, ready] of [['model/cms', '.m3-canvas'], ['models', '.m3-card'], ['fire/cms', '.fp-stage canvas'],
      ['room/cms,lz', '.m3-canvas'], ['shaft', '.sh-stage svg, .view-body svg'], ['powers', '.pw-stops'], ['ride/lhc', '.ride-controls'],
      ['activities', '.view-body a']]) {
      await go(route, ready);
      assert.equal(await page.locator('#timeline-bar').isVisible(), false, route);
    }
    await go('detector-scale', '.view-body svg');
    assert.equal(await page.locator('#timeline-bar').isVisible(), true, 'back where the year is read');
    await page.context().close(); // its hidden globe would go on drawing beside the pages below
    // and on arrival, without scrolling: every figure's name is in sight, in the room too
    for (const slug of ['model/cms', 'model/lz', 'room/cms,super-kamiokande']) {
      const model = await open(`/atlas/view/${slug}`, PHONE);
      await until(model, () => window.__hepAtlasModel?.state.ready); // (open() waits on model pages only)
      await state(model);
      const seen = await model.evaluate(() => ({
        bottom: document.querySelector('.view-host').getBoundingClientRect().bottom,
        stage: document.querySelector('.m3-stage').getBoundingClientRect().bottom,
        tags: [...document.querySelectorAll('.m3-tag')].filter((e) => e.offsetParent)
          .map((e) => [e.textContent, e.getBoundingClientRect().bottom]),
      }));
      assert.ok(seen.tags.length >= 2, slug);
      assert.ok(seen.stage <= seen.bottom, `${slug}: the stage ends at ${seen.stage}, under ${seen.bottom}`);
      for (const [words, bottom] of seen.tags) assert.ok(bottom <= seen.bottom, `${slug}: ${words} at ${bottom}, under ${seen.bottom}`);
    }
  });

  // M6c: the opening view shows the subject
  for (const [label, size] of [['1440x900', DESKTOP], ['360x780', PHONE]]) {
    await record(`the opening view shows the smallest models and every unit of a small array at ${label}`, async (open) => {
      const page = await open('/atlas/view/models', size);
      // sizes under half a metre: the model is at least 24 px across and wholly in the frame
      for (const slug of ['cuoricino-detector', 'edelweiss', 'supercdms', 'anais-112']) {
        await page.goto(`${base}/atlas/view/model/${slug}`);
        await until(page, () => window.__hepAtlasModel?.state.ready);
        const s = await state(page);
        const see = camera(s);
        const box = index[slug].bounds;
        const floor = s.figures[0].box.min;
        const drawn = s.layers[0].box;
        assertInFrame(s, drawn, `${slug}: the model`);
        const seen = corners(drawn).map(see);
        const px = Math.max(...[[0, s.width], [1, s.height]].map(([i, side]) => (Math.max(...seen.map((p) => p[i])) - Math.min(...seen.map((p) => p[i]))) * side / 2));
        assert.ok(px >= 24, `${slug}: ${px} px of ${box.max[0] - box.min[0]} m`);
        // the person is still there: a foot is in the picture
        const person = s.figures[0].box;
        const foot = see([(person.min[0] + person.max[0]) / 2, floor[1], (person.min[2] + person.max[2]) / 2]);
        assert.ok(foot && Math.abs(foot[0]) <= 1 && Math.abs(foot[1]) <= 1, `${slug}: the person's feet`);
      }
      for (const route of ['model/veritas', 'model/h-e-s-s', 'model/hegra', 'model/hagar', 'room/h-e-s-s,icetop']) {
        const slug = route.split('/')[1].split(',')[0];
        await page.goto(`${base}/atlas/view/${route}`);
        await until(page, () => window.__hepAtlasModel?.state.ready);
        const s = await state(page);
        const units = await page.evaluate(async (bundle) => {
          const { solidsOf } = await import('/atlas/js/model3d/shapes.js');
          return bundle.layers.filter((l) => l.geom.kind === 'ground_units')
            .flatMap((l) => solidsOf(l.geom).instances?.offsets ?? []);
        }, read(`static/atlas/generated/models/${slug}.json`));
        assert.ok(units.length >= 1, slug);
        // every one is drawn: the drawn boxes together reach the outermost units
        const drawn = s.layers.filter((l) => l.box && (!route.startsWith('room/') || l.id.startsWith(`${slug}/`))).map((l) => l.box);
        for (const i of [0, 2]) {
          const span = (lists) => Math.max(...lists.map((l) => l[1])) - Math.min(...lists.map((l) => l[0]));
          assert.ok(span(drawn.map((b) => [b.min[i], b.max[i]])) >= span(units.map((u) => [u[i], u[i]])) - 1e-6, `${route}: a unit is not drawn (${'xyz'[i]})`);
        }
        const see = camera(s);
        const eye = s.camera.position;
        // (in one room the array is moved: by as much as its first layer's box)
        const bundle = read(`static/atlas/generated/models/${slug}.json`);
        const moved = route.startsWith('room/') ? await page.evaluate(async ([a, b]) => {
          const { roomLayout } = await import('/atlas/js/views/room-layout.js');
          return roomLayout(a, b).offsets[0];
        }, [bundle, read('static/atlas/generated/models/icetop.json')]) : [0, 0, 0];
        const tags = await page.locator('.m3-tag:visible').evaluateAll((els) => {
          const frame = document.querySelector('.m3-canvas').getBoundingClientRect();
          return els.map((e) => { const r = e.getBoundingClientRect(); return [r.left - frame.left, r.top - frame.top, r.right - frame.left, r.bottom - frame.top, e.textContent]; });
        });
        for (const at of units.map((u) => u.map((v, i) => v + moved[i]))) {
          const p = see(at);
          assert.ok(p && Math.abs(p[0]) <= 1 && Math.abs(p[1]) <= 1, `${slug}: the unit at ${at} is out of the frame (${p})`);
          const [x, y] = [(p[0] + 1) * s.width / 2, (1 - p[1]) * s.height / 2];
          for (const [l, t, r, b, words] of tags) assert.ok(x < l || x > r || y < t || y > b, `${route}: "${words}" covers the unit at ${at}`);
          // and no figure stands between the eye and it
          for (const figure of s.figures.filter((f) => f.visible)) {
            let [lo, hi] = [0, 0.999];
            for (let i = 0; i < 3; i++) {
              const d = at[i] - eye[i] || 1e-9;
              const [a, b] = [(figure.box.min[i] - eye[i]) / d, (figure.box.max[i] - eye[i]) / d];
              lo = Math.max(lo, Math.min(a, b));
              hi = Math.min(hi, Math.max(a, b));
            }
            assert.ok(lo > hi, `${slug}: the ${figure.id} hides the unit at ${at}`);
          }
        }
      }
    });
  }

  // 16 / the orchestrator's framing note: every shown figure inside the frame
  for (const [label, size, theme] of [['1440x900', DESKTOP, ''], ['360x780', PHONE, ''], ['1920x1080 Projector', PROJECTOR, '?theme=projector']]) {
    await record(`person, bus and building are in the sampled models and wholly in the frame at ${label}`, async (open) => {
      let page = await open('/atlas/view/models', size);
      for (const [n, slug] of SAMPLE.entries()) {
        page = await fresh(open, page, n, size);
        await page.goto(`${base}/atlas/view/model/${slug}${theme}`);
        await until(page, () => window.__hepAtlasModel?.state.ready);
        const s = await state(page);
        assert.deepEqual(s.figures.map((f) => f.id), ['person', 'bus', 'building'], slug);
        const bounds = index[slug].bounds;
        const largest = Math.max(...sub(bounds.max, bounds.min));
        assert.deepEqual(s.figures.map((f) => f.visible), [true, largest >= 5, largest >= 15], `${slug}: bus from 5 m, building from 15 m`);
        assert.equal(await page.locator('#m3-building').innerText(), largest >= 15 ? 'Hide bus and building'
          : largest >= 5 ? 'Show building' : 'Show bus and building');
        // (beside a model under half a metre the person is framed from the feet up, checked above)
        for (const figure of s.figures.filter((f) => f.visible && (largest >= 0.5 || f.id !== 'person'))) assertInFrame(s, figure.box, `${slug} ${figure.id}`);
      }
    });
  }

  // 12
  await record('Save image: a picture with the model, its words and its sources', async (open) => {
    for (const gl of [true, false]) {
      const page = await open('/atlas/view/model/cms?ml=solenoid', DESKTOP, { gl });
      await clickMenu(page, '#export-btn'); // Save image is in the header's Menu
      await until(page, () => document.querySelector('.export-download')?.disabled === false
        && window.__hepAtlasExport?.last?.title === 'CMS detector, inside and out');
      const promised = page.waitForEvent('download');
      await page.locator('.export-download').click();
      const file = await (await promised).path();
      const png = fs.readFileSync(file);
      if (process.env.HEP_ATLAS_OUTPUT) {
        fs.mkdirSync(process.env.HEP_ATLAS_OUTPUT, { recursive: true });
        fs.writeFileSync(path.join(process.env.HEP_ATLAS_OUTPUT, `models-export-${gl ? '3d' : 'flat'}.png`), png);
      }
      assert.ok(inked(png, [0.15, 0.7]) > 0.05, `only ${inked(png, [0.15, 0.7])} of the figure area is drawn`);
      const lines = (await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join('\n');
      assert.match(lines, /CMS as described in its 2008 detector paper/);
      assert.match(lines, /Faint parts have no fully sourced size\./);
      assert.match(lines, /Source: The CMS experiment at the CERN LHC\. https?:/);
      assert.equal(await page.locator('.export-holder').count(), 0, 'the holder is removed');
    }
  });

  // 13
  console.log(`  ${SAMPLE.length} of ${SLUGS.length} models in the sample`);
  await record('the sampled models open and stay inside its drawing budget', async (open) => {
    let page = await open('/atlas/view/models');
    for (const [n, slug] of SAMPLE.entries()) {
      page = await fresh(open, page, n);
      await page.goto(`${base}/atlas/view/model/${slug}`);
      await until(page, () => window.__hepAtlasModel?.state.ready);
      const s = await state(page);
      assert.ok(s.drawCalls <= 40 && s.triangles <= 500000, `${slug}: ${s.drawCalls} calls, ${s.triangles} triangles`);
      assert.equal(await page.locator('.m3-pick').count(), index[slug].layer_count, slug);
    }
  });

  // M6c: one tab does not grow with the models opened in it (measured on 24 December: 556 to
  // 576 MB of graphics process and renderers after each of thirty, level from the first).
  // What destroy() gives back is counted without a browser: tests/model_stage_leak_check.mjs.
  await record('thirty models one after another in one tab: the memory reaches a plateau', async (open) => {
    if (engine !== 'chromium') return;
    const page = await open('/atlas/view/models');
    const cdp = await browser.newBrowserCDPSession();
    const resident = async () => { // MB of this browser's graphics process and renderers
      const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
      let total = 0;
      for (const { type, id } of processInfo.filter((p) => /gpu|renderer/i.test(p.type))) {
        try {
          total += Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${id}/status`, 'utf8'))[1]) / 1024;
        } catch { assert.ok(!fs.existsSync('/proc/self/status'), `no memory of the ${type} process`); }
      }
      return total;
    };
    const thirty = [...new Set([...FLAGSHIPS, ...SLUGS])].slice(0, 30);
    const after = [];
    for (const slug of thirty) { // the app's own navigation: no reload
      await page.evaluate((slug) => import('/atlas/js/state.js').then((m) => m.navigate({ entity: { type: 'view', slug: `model/${slug}` } })), slug);
      await until(page, (slug) => window.__hepAtlasModel?.state.slugs[0] === slug && window.__hepAtlasModel.state.ready, slug);
      after.push(await resident());
    }
    await cdp.detach();
    assert.equal((await state(page)).disposed, 29, 'every stage but the last was destroyed');
    assert.equal(await page.locator('.m3-canvas').count(), 1);
    // (measured against the first three models: see browser_support/memory_plateau.cjs)
    const { first, last, level } = plateau(after);
    console.log(`  resident MB after each model: ${after.map(Math.round).join(' ')}`);
    console.log(`  resident: ${Math.round(first)} MB in the first three, ${Math.round(last)} MB in the last six`);
    assert.ok(level, `the tab grew from ${Math.round(first)} to ${Math.round(last)} MB`);
  });

  await record('Powers of ten and Ride the beam say Loading while their numbers arrive', async (open) => {
    for (const [route, file, ready] of [['powers', 'powers-of-ten.json', '.pw-stops'], ['ride/lhc', 'ride-facts.json', '.ride-controls']]) {
      let release;
      const held = new Promise((done) => { release = done; });
      const page = await open(`/atlas/view/${route}`, PHONE, { ready: false,
        before: (p) => p.route(`**/${file}*`, async (request) => { await held; await request.continue(); }) });
      await page.locator('.view-body .loading-note').waitFor();
      assert.equal(await page.locator('.view-body .loading-note').innerText(), 'Loading…', route);
      release();
      await page.locator(ready).first().waitFor();
      assert.equal(await page.locator('.view-body .loading-note').count(), 0, route);
      await page.context().close();
    }
  });

  await record('the gallery, the search box and an unknown model', async (open) => {
    const page = await open('/atlas/view/models');
    await page.locator('.m3-card').first().waitFor();
    assert.equal(await page.locator('#view-title').innerText(), 'Walk-in detectors');
    assert.equal(await page.locator('.m3-flagships .m3-card').count(), FLAGSHIPS.length);
    assert.equal(await page.locator('.m3-flagships .m3-card').first().getAttribute('data-model'), 'atlas');
    assert.equal(await page.locator('.m3-shells .m3-card').count(), SLUGS.length - FLAGSHIPS.length);
    await page.locator('#m3-filter').fill('no such detector');
    assert.equal(await page.locator('.m3-shells .m3-card').count(), 0);
    assert.equal(await page.title(), 'Walk-in detectors · HEP Atlas');
    const search = page.locator('#atlas-search');
    await search.fill('walk-in');
    await page.getByRole('option', { name: /Walk-in detectors/ }).first().waitFor();
    await search.fill('CMS inside and out');
    await page.getByRole('option', { name: /CMS detector, inside and out/ }).first().click();
    await until(page, () => window.__hepAtlasModel?.state.ready);
    assert.equal(await page.title(), 'CMS detector, inside and out · HEP Atlas');
    await search.fill('CMS');
    assert.doesNotMatch(await page.getByRole('option').first().innerText(), /inside and out/);
    await search.press('Escape');
    await search.blur();
    await page.locator('#view-back').click(); // a pasted or searched model goes back to its detector
    await page.waitForURL(/detector\/cms/);
    const missing = await open('/atlas/view/model/no-such-detector', DESKTOP, { ready: false });
    await missing.locator('.view-error').waitFor();
    assert.match(await missing.locator('.view-error').innerText(), /no model of a detector called/);
  });

  await record('axe: gallery, a model with a ghost and evidence open, the flat drawing, both themes', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const theme of ['standard', 'projector']) {
      for (const [route, gl] of [['/atlas/view/models', true], ['/atlas/view/model/cms?ml=ecal-endcaps', true],
        ['/atlas/view/model/juno', false]]) {
        const page = await open(`${route}${route.includes('?') ? '&' : '?'}theme=${theme}`, DESKTOP, { gl });
        if (route.includes('/view/model/cms')) {
          await page.locator('.m3-panel .m3-evidence summary').click();
          await page.locator('.m3-panel .m3-evidence-body > *').first().waitFor();
        }
        if (!route.includes('/view/model/')) await page.locator('.m3-card').first().waitFor();
        await page.evaluate(fs.readFileSync(axePath, 'utf8')); // (the page's CSP allows no script tag)
        const found = await page.evaluate(async () => (await window.axe.run('#view-host', {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 4).join(', ')}`));
        assert.deepEqual(found, [], `${route} ${theme}`);
        await page.context().close();
      }
    }
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} model checks passed`);
  process.exit(failed ? 1 : 0);
})();
