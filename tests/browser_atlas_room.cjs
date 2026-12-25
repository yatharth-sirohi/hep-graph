/* Two detectors in one room (models.md 4.3).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_room.cjs
   Uses the generated data tree. The test browser draws 3D in software: every check waits on
   state, never on a number of milliseconds, and nothing is asserted about frame rate.
   HEP_ONLY="words" runs only the checks whose name holds them. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit, firefox } = require('playwright');

const base = process.env.HEP_URL || 'http://127.0.0.1:8790';
const engine = process.env.HEP_BROWSER || 'chromium';
const only = process.env.HEP_ONLY || '';
const root = path.join(__dirname, '..');
const bundle = (slug) => JSON.parse(fs.readFileSync(path.join(root, `static/atlas/generated/models/${slug}.json`), 'utf8'));
const axePath = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((dir) => path.join(dir, 'axe-core', 'axe.min.js')).find((file) => file && fs.existsSync(file));

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox' };
const PROJECTOR = { viewport: { width: 1920, height: 1080 } };
const PAIRS = [['cms', 'super-kamiokande'], ['atlas', 'lz'], ['icecube', 'juno'], ['katrin', 'cms'], ['xenonnt', 'babar']];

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

const extent = (box, i) => box.max[i] - box.min[i];
const union = (boxes) => boxes.reduce((a, b) => ({
  min: a.min.map((v, i) => Math.min(v, b.min[i])), max: a.max.map((v, i) => Math.max(v, b.max[i])),
}));
/** The box of each model as drawn: {slug: {min, max}}. */
const modelBoxes = (state) => Object.fromEntries(state.slugs.map((slug) => [slug,
  union(state.layers.filter((l) => l.id.startsWith(`${slug}/`) && l.box).map((l) => l.box))]));
const figure = (state, id) => state.figures.find((f) => f.id === id);
/** Pixels of screen height for one metre of height at a point. */
function pixelsPerMetre(state, at) {
  const see = camera(state);
  return ((see([at[0], at[1] + 1, at[2]])[1] - see(at)[1]) * state.height) / 2;
}
const state = (page) => page.evaluate(() => window.__hepAtlasModel.state);

/** Every box, every figure and every name is inside the picture. */
async function assertFramed(page, what) {
  const s = await state(page);
  for (const [slug, box] of Object.entries(modelBoxes(s))) assertInFrame(s, box, `${what}: ${slug}`);
  for (const f of s.figures.filter((x) => x.visible)) assertInFrame(s, f.box, `${what}: ${f.id}`);
  const stage = await page.locator('#m3-stage').boundingBox();
  const tags = await page.locator('#m3-stage .m3-tag').evaluateAll((els) => els.filter((e) => e.style.display !== 'none')
    .map((e) => ({ text: e.textContent, ...e.getBoundingClientRect().toJSON() })));
  for (const tag of tags) {
    assert.ok(tag.left >= stage.x - 1 && tag.right <= stage.x + stage.width + 1 && tag.top >= stage.y - 1
      && tag.bottom <= stage.y + stage.height + 1, `${what}: the tag "${tag.text}" is inside the frame`);
  }
  for (const [i, a] of tags.entries()) {
    for (const b of tags.slice(i + 1)) {
      assert.ok(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1,
        `${what}: "${a.text}" and "${b.text}" do not cover each other`);
    }
  }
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
    const open = async (route, options = DESKTOP, { ready = true, before = null } = {}) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(60000);
      page.on('pageerror', (e) => errors.push(e.message));
      if (before) await page.addInitScript(before);
      await page.goto(`${base}${route}`);
      if (ready) await page.waitForFunction(() => window.__hepAtlasModel?.state.ready);
      return page;
    };
    try {
      await fn(open);
      assert.deepEqual(errors, [], 'no uncaught errors');
      console.log(`PASS ${name}`);
      results.push(true);
    } catch (error) {
      console.log(`FAIL ${name}\n${error.stack || error}`);
      results.push(false);
    } finally {
      for (const context of contexts) await context.close().catch(() => {});
    }
  }

  await record('only the content area scrolls: the page is never taller than the window', async (open) => {
    const page = await open('/atlas/view/room/cms,super-kamiokande');
    await page.locator('#rm-table').waitFor();
    for (const [width, height] of [[1440, 900], [360, 780], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      assert.equal(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), 0, `${width}x${height}`);
    }
  });

  await record('the default pair: sizes, one floor, no overlap, figures and the ratio are those of the bundles', async (open) => {
    const page = await open('/atlas/view/room?mc=0');
    assert.equal(await page.locator('#view-title').innerText(), 'CMS and Super-Kamiokande in one room');
    assert.match(await page.locator('.m3-lead').innerText(), /Both are drawn at the same scale\. Swap one to compare\./);
    const s = await state(page);
    assert.equal(s.cut, false);
    assert.deepEqual(s.slugs, ['cms', 'super-kamiokande']);
    const boxes = modelBoxes(s);
    for (const slug of s.slugs) {
      const want = bundle(slug).bounds;
      const units = Math.max(0, ...bundle(slug).layers.map((l) => l.geom.unit_d ?? 0));
      for (const i of [0, 1, 2]) {
        const size = extent(want, i);
        assert.ok(Math.abs(extent(boxes[slug], i) - size) <= Math.max(size / 1000, units), `${slug}[${i}]: ${extent(boxes[slug], i)} is not ${size}`);
      }
      assert.ok(Math.abs(boxes[slug].min[1]) < 0.05, `${slug} stands on the floor: ${boxes[slug].min[1]}`);
    }
    assert.ok(boxes.cms.max[0] < boxes['super-kamiokande'].min[0], 'they do not overlap');
    assert.ok(Math.abs(extent(figure(s, 'person').box, 1) - 1.8) < 0.02, 'the person is 1.8 m');
    assert.ok(Math.abs(extent(figure(s, 'bus').box, 0) - 12) < 0.05);
    assert.ok(Math.abs(extent(figure(s, 'building').box, 1) - 30) < 0.05);
    for (const id of ['person', 'bus', 'building']) assert.equal(figure(s, id).visible, true, id);
    const ratio = (extent(boxes['super-kamiokande'], 1) / extent(boxes.cms, 1)).toFixed(1);
    assert.equal(await page.locator('#rm-sentence').innerText(),
      'CMS is 21.6 m long and 14.6 m across. Super-Kamiokande is 39.3 m across and 41.4 m tall. '
      + `Super-Kamiokande is ${ratio} times as tall as CMS.`);
    assert.equal(await page.locator('#rm-table tbody tr').first().locator('td').allInnerTexts().then((t) => t.join('|')),
      '21.6 m long, 14.6 m across|39.3 m across, 41.4 m tall');
    // The floor is ruled in the squares the page names.
    assert.equal(await page.locator('#rm-square').innerText(), `Each square is ${s.square} m.`);
    const across = boxes['super-kamiokande'].max[0] - boxes.cms.min[0];
    assert.equal(s.square, [100, 10, 1].find((q) => across / q >= 6));
    assert.ok(s.drawCalls > 0 && s.drawCalls <= 80 && s.triangles <= 1e6, `${s.drawCalls} calls, ${s.triangles} triangles`);
  });

  await record('one scale on screen: a metre looks the same beside either model', async (open) => {
    for (const [a, b] of [['cms', 'super-kamiokande'], ['katrin', 'atlas']]) {
      const page = await open(`/atlas/view/room/${a},${b}`);
      const s = await state(page);
      const boxes = modelBoxes(s);
      const [p, q] = [a, b].map((slug) => pixelsPerMetre(s, boxes[slug].min.map((v, i) => (v + boxes[slug].max[i]) / 2)));
      assert.ok(Math.abs(p / q - 1) < 0.08, `${a}/${b}: ${p} and ${q} pixels a metre`);
    }
  });

  await record('everything shown is inside the frame: five pairs at desktop, phone and Projector', async (open) => {
    for (const [size, options, theme] of [['desktop', DESKTOP, 'standard'], ['phone', PHONE, 'standard'], ['projector', PROJECTOR, 'projector']]) {
      for (const [a, b] of PAIRS) {
        const page = await open(`/atlas/view/room/${a},${b}?theme=${theme}`, options);
        await assertFramed(page, `${a},${b} at ${size}`);
        if (size === 'phone') {
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll');
          for (const box of await page.locator('.m3-btn:visible, .rm-picker select').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) {
            assert.ok(box >= 43.5, `a ${box} px target`);
          }
        }
        await page.context().close();
      }
    }
  });

  // KM3NeT/ARCA's model is one block for its whole volume, 1 km across: a detector to its left
  // stands at its front (room-layout.js outOfSight), where the eye can find it.
  await record('beside a block 1 km across the other detector is in sight, and the sentence compares heights', async (open) => {
    for (const [size, options] of [['desktop', DESKTOP], ['phone', PHONE]]) {
      const page = await open('/atlas/view/room/cms,km3net-arca', options);
      await assertFramed(page, `cms,km3net-arca at ${size}`);
      const s = await state(page);
      const boxes = modelBoxes(s);
      // (500 m behind the front it stood out of sight; a metre allows for a part drawn past the stated size)
      assert.ok(Math.abs(boxes.cms.max[2] - boxes['km3net-arca'].max[2]) < 1, `${size}: their fronts are in one line`);
      assert.match(await page.locator('#rm-sentence').innerText(), / is 41\.5 times as tall as CMS\./);
      const seen = await page.evaluate(() => window.__hepAtlasModel.inView().map((l) => l.id));
      assert.ok(seen.some((id) => id.startsWith('km3net-arca/')), `${size}: the block is in the picture (${seen.join(', ')})`);
      await page.context().close();
    }
  });

  // The longest tags there are, where the picture is narrowest and the type largest.
  await record('a tag too long for a phone takes a second line instead of leaving the picture', async (open) => {
    for (const route of ['cms,icecube', 'dune-far-detector-1,lz']) {
      const page = await open(`/atlas/view/room/${route}?theme=projector`, PHONE);
      await assertFramed(page, `${route} on a Projector phone`);
      await page.context().close();
    }
  });

  await record('selects, swap, Back, and an address that names no pair', async (open) => {
    const page = await open('/atlas/view/room');
    assert.deepEqual(await page.locator('#rm-left optgroup').evaluateAll((g) => g.slice(0, 2).map((x) => x.label)),
      ['Collider detectors', 'Forward spectrometers']);
    const before = modelBoxes(await state(page));
    await page.locator('#rm-swap').click();
    await page.waitForFunction(() => window.__hepAtlasModel?.state.slugs[0] === 'super-kamiokande');
    assert.match(page.url(), /view\/room\/super-kamiokande,cms/);
    const after = modelBoxes(await state(page));
    for (const slug of ['cms', 'super-kamiokande']) {
      for (const i of [0, 1, 2]) assert.ok(Math.abs(extent(after[slug], i) - extent(before[slug], i)) < 1e-3, `${slug} keeps its size`);
    }
    assert.equal(await page.evaluate(() => document.activeElement.id), 'rm-swap', 'the keyboard stays where it was');
    await page.locator('#rm-right').selectOption('lz');
    await page.waitForFunction(() => window.__hepAtlasModel?.state.slugs[1] === 'lz');
    assert.equal(await page.locator('#view-title').innerText(), 'Super-Kamiokande and LZ in one room');
    await page.goBack();
    await page.waitForFunction(() => window.__hepAtlasModel?.state.slugs[1] === 'cms');
    for (const route of ['cms,cms', 'cms,nothing']) {
      const other = await open(`/atlas/view/room/${route}`, DESKTOP, { ready: false });
      await other.locator('#rm-choose').waitFor();
      assert.equal(await other.locator('#rm-choose').innerText(), 'Choose two different detectors.');
      assert.equal(await other.locator('.m3-canvas').count(), 0);
      await other.locator('#rm-right').selectOption('lz');
      await other.waitForFunction(() => window.__hepAtlasModel?.state.slugs.join() === 'cms,lz');
    }
  });

  await record('outlines of one part are named; the array keeps its depth and the small one can be visited', async (open) => {
    const shells = await open('/atlas/view/room/xenonnt,babar');
    assert.match(await shells.locator('#rm-sentence').innerText(), /^XENONnT \(its water tank\) is .*BaBar \(its drift chamber\) is /);
    assert.match(await shells.locator('.rm-words').innerText(), /One part of BaBar, not the whole detector: its drift chamber\./);

    const page = await open('/atlas/view/room/icecube,lz');
    assert.match(await page.locator('.rm-words').innerText(), /The IceCube in-ice array lies under the ice\. Its top is 1,450 m down\./);
    let s = await state(page);
    assert.ok(modelBoxes(s).icecube.min[1] < -2400, 'IceCube hangs below the floor');
    assert.ok(modelBoxes(s).icecube.max[1] < 3 && Math.abs(modelBoxes(s).lz.min[1]) < 0.1, 'the floor is the ice surface');
    assert.equal(s.square, 100);
    assert.equal(s.small, 'lz');
    assert.ok(s.drawCalls > 0 && s.drawCalls <= 80 && s.triangles <= 1e6, `${s.drawCalls} calls, ${s.triangles} triangles`);
    await page.locator('#rm-smaller').click();
    await page.waitForFunction(() => {
      const now = window.__hepAtlasModel.state;
      return Math.hypot(...now.camera.position.map((v, i) => v - now.camera.target[i])) < 500;
    });
    s = await state(page);
    assertInFrame(s, modelBoxes(s).lz, 'LZ, visited');
    assert.ok(await page.locator('#rm-smaller').isVisible(), 'the control stays while looking');
    await page.locator('#rm-home').click();
    await page.waitForFunction(() => { // (and the camera has come to rest: it moves there in steps)
      const now = window.__hepAtlasModel.state;
      const at = JSON.stringify(now.camera);
      const rests = at === window.__last;
      window.__last = at;
      return rests && Math.hypot(...now.camera.position.map((v, i) => v - now.camera.target[i])) > 5000;
    }, null, { polling: 500 });
    await assertFramed(page, 'after reset');
    const even = await open('/atlas/view/room/cms,super-kamiokande');
    assert.equal(await even.locator('#rm-smaller').isVisible(), false);
  });

  await record('keyboard: parts of either model, the cut, the figures and the address', async (open) => {
    const page = await open('/atlas/view/room/cms,lz');
    await page.locator('#m3-stage').focus();
    await page.keyboard.press('n');
    await page.waitForFunction(() => window.__hepAtlasModel.state.selected === 'cms/pixel-barrel');
    assert.match(page.url(), /ml=cms%2Fpixel-barrel/);
    assert.match(await page.locator('.m3-panel:visible').innerText(), /Where these numbers come from/);
    // the list of the other model, from the keyboard alone
    await page.locator('.rm-parts > summary').nth(1).focus();
    await page.keyboard.press('Enter');
    await page.locator('#rm-list-1 .m3-pick').first().focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__hepAtlasModel.state.selected?.startsWith('lz/'));
    assert.equal(await page.locator('.m3-panel:visible').count(), 1);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__hepAtlasModel.state.selected === null);
    await page.locator('#m3-stage').focus();
    await page.keyboard.press('c');
    await page.waitForFunction(() => window.__hepAtlasModel.state.cut === false);
    assert.match(page.url(), /mc=0/);
    assert.equal(await page.locator('#rm-cut').getAttribute('aria-pressed'), 'false');
    const turned = (await state(page)).camera.position;
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction((was) => window.__hepAtlasModel.state.camera.position[0] !== was, turned[0]);
    await page.keyboard.press('0');
    await page.waitForFunction(() => window.__hepAtlasModel.state.cut === true);
    await page.locator('#rm-building').click();
    await page.waitForFunction(() => window.__hepAtlasModel.state.figures.find((f) => f.id === 'building').visible === false);
    assert.equal((await state(page)).figures.find((f) => f.id === 'person').visible, true);

    const linked = await open('/atlas/view/room/cms,lz?ml=lz%2Fwater-tank&mc=0');
    const s = await state(linked);
    assert.equal(s.cut, false);
    assert.ok(s.selected === null || s.selected.startsWith('lz/'), s.selected);
    const id = `lz/${bundle('lz').layers.at(-1).id}`;
    const named = await open(`/atlas/view/room/cms,lz?ml=${encodeURIComponent(id)}`);
    assert.equal((await state(named)).selected, id);
  });

  await record('nothing is drawn at rest, reduced motion moves nothing, and leaving removes the stage', async (open) => {
    const page = await open('/atlas/view/room', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.waitForFunction(async () => {
      const was = window.__hepAtlasModel.state.renders;
      for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(r));
      return window.__hepAtlasModel.state.renders === was;
    });
    const was = (await state(page)).camera.position;
    await page.locator('#rm-building').click();
    const now = await state(page);
    assert.notDeepEqual(now.camera.position, was, 'framed anew, at once');
    for (let i = 0; i < 3; i++) await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
    assert.deepEqual((await state(page)).camera.position, now.camera.position);
    await page.locator('#view-back').click();
    await page.waitForFunction(() => !window.__hepAtlasModel);
    assert.equal(await page.locator('.m3-canvas').count(), 0);
  });

  await record('without WebGL: two flat drawings at one scale, and three.js is not fetched', async (open) => {
    for (const options of [DESKTOP, PHONE]) {
      const asked = [];
      const page = await open('/atlas', options, { ready: false, before: noWebGL });
      page.on('request', (r) => asked.push(r.url()));
      await page.goto(`${base}/atlas/view/room/icecube,lz`);
      await page.locator('.rm-flats svg').nth(1).waitFor();
      const drawn = await page.locator('.rm-flats figure').evaluateAll((figures) => figures.map((f) => ({
        scale: f.dataset.pxPerM,
        bar: Number(f.querySelector('[data-scalebar]').dataset.scalebar),
        width: f.querySelector('[data-scalebar]').getBBox().width,
        inside: f.querySelector('svg').getBoundingClientRect().right <= window.innerWidth + 1,
      })));
      assert.equal(drawn[0].scale, drawn[1].scale);
      assert.ok(Math.abs(drawn[0].width / drawn[0].bar - drawn[1].width / drawn[1].bar) < 0.001, 'the scale bars agree');
      assert.ok(drawn.every((d) => d.inside));
      assert.ok(await page.locator('#rm-sentence').isVisible());
      assert.equal(await page.locator('#rm-cut').isVisible(), false);
      assert.equal(asked.some((url) => url.includes('/vendor/three/')), false);
    }
  });

  await record('the first screen fetches nothing of the room', async (open) => {
    const asked = [];
    const page = await open('/atlas', DESKTOP, { ready: false });
    page.on('request', (r) => asked.push(r.url()));
    await page.reload({ waitUntil: 'networkidle' });
    assert.ok(asked.length > 10);
    assert.deepEqual(asked.filter((u) => /\/room(-layout)?\.js|model3d|\/generated\/models\/|vendor\/three/.test(u)), []);
  });

  await record('axe: the room, a chosen part with its evidence, the flat drawings and the picker, both themes', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const theme of ['standard', 'projector']) {
      for (const [route, kind, options] of [['cms,lz', 'part', DESKTOP], ['icecube,juno', 'plain', PHONE],
        ['cms,lz', 'flat', DESKTOP], ['cms,cms', 'picker', DESKTOP]]) {
        const page = await open(`/atlas/view/room/${route}?theme=${theme}`, options,
          { ready: kind === 'part' || kind === 'plain', before: kind === 'flat' ? noWebGL : null });
        if (kind === 'flat') await page.locator('.rm-flats svg').nth(1).waitFor();
        if (kind === 'picker') await page.locator('#rm-choose').waitFor();
        if (kind === 'part') {
          await page.locator('.rm-parts > summary').first().click();
          await page.locator('#rm-list-0 .m3-pick').first().click();
          await page.locator('.rm-parts > summary').nth(1).click();
          await page.locator('.m3-panel:visible .m3-evidence summary').click();
          await page.locator('.m3-panel:visible .m3-evidence-body > *').first().waitFor();
        }
        await page.evaluate(fs.readFileSync(axePath, 'utf8')); // (the page's CSP allows no script tag)
        const found = await page.evaluate(async () => (await window.axe.run('#view-host', {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 4).join(', ')}`));
        assert.deepEqual(found, [], `${route} ${kind} ${theme}`);
        await page.context().close();
      }
    }
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} room checks passed`);
  process.exit(failed ? 1 : 0);
})();
