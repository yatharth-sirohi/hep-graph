/* The build time-lapse on the model pages (models 5.3, amendment A35).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_timelapse.cjs
   Uses the generated data tree. Every check waits on state, never on a number of milliseconds.
   HEP_ONLY="words" runs only the checks whose name holds them. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit, firefox } = require('playwright');

const base = process.env.HEP_URL || 'http://127.0.0.1:8790';
const engine = process.env.HEP_BROWSER || 'chromium';
const only = process.env.HEP_ONLY || '';
const root = path.join(__dirname, '..');
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const bundleOf = (slug) => read(`static/atlas/generated/models/${slug}.json`);
const SLUGS = Object.keys(read('static/atlas/generated/models/index.json').models);
const dated = (bundle) => bundle.layers.filter((l) => l.installed);
const TIMELAPSE = SLUGS.filter((s) => dated(bundleOf(s)).length >= 4).sort();
const axePath = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((dir) => path.join(dir, 'axe-core', 'axe.min.js')).find((file) => file && fs.existsSync(file));

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox' };
const CALM = { ...DESKTOP, reducedMotion: 'reduce' };

const number = (month) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
/** What the data says is there at a month: worked out here, not by the page's own module. */
function wanted(bundle, month) {
  const last = dated(bundle).map((l) => l.installed.month).sort().pop();
  return bundle.layers
    .filter((l) => (l.installed ? l.installed.month <= month : month >= last))
    .map((l) => l.id).sort();
}

function noWebGL() {
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function getContext(kind, ...rest) {
    return String(kind).startsWith('webgl') ? null : get.call(this, kind, ...rest);
  };
}

(async () => {
  const browser = await { chromium, webkit, firefox }[engine].launch();
  const results = [];
  async function record(name, fn) {
    if (only && !name.includes(only)) return;
    const contexts = [];
    const errors = [];
    const open = async (route, options = DESKTOP, { gl = true } = {}) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      if (!gl) await context.addInitScript(noWebGL);
      const page = await context.newPage();
      page.setDefaultTimeout(90000);
      page.on('pageerror', (error) => errors.push(error.message));
      page.requested = [];
      page.on('request', (request) => page.requested.push(new URL(request.url()).pathname));
      await page.goto(base + route);
      if (route.includes('/view/model/')) {
        if (gl) await page.waitForFunction(() => window.__hepAtlasModel?.state.ready);
        else await page.locator('.m3-flat svg').waitFor();
      }
      return page;
    };
    try {
      await fn(open);
      assert.deepEqual(errors, []);
      console.log(`PASS ${name}`);
      results.push(true);
    } catch (error) {
      console.log(`FAIL ${name}\n  ${String((error && error.stack) || error).slice(0, 2500)}`);
      results.push(false);
    } finally {
      for (const context of contexts) await context.close();
    }
  }
  const shown = (page) => page.evaluate(() => window.__hepAtlasModel.state.layers
    .filter((l) => l.visible).map((l) => l.id).sort());
  const mt = (page) => page.evaluate(() => new URLSearchParams(window.location.search).get('mt'));
  const addressIs = (page, month) => page.waitForFunction(
    (m) => new URLSearchParams(window.location.search).get('mt') === m, month,
  );
  const slideTo = (page, month) => page.locator('#m3-month').evaluate((el, n) => {
    el.value = String(n);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, number(month));
  const noSideways = async (page) => assert.ok(await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  ), 'no sideways scrolling');

  await record('seven detectors have the time-lapse; a model with fewer than four dated parts has none', async (open) => {
    assert.deepEqual(TIMELAPSE, ['alice', 'atlas', 'cms', 'icecube', 'juno', 'katrin', 'lhcb']);
    for (const slug of ['lz', 'pierre-auger-observatory', 'super-kamiokande']) {
      const page = await open(`/atlas/view/model/${slug}?mt=2007-06`);
      assert.equal(await page.locator('#m3-build').count(), 0, `${slug} has no button`);
      assert.equal(await page.locator('#m3-timelapse').count(), 0);
      assert.equal((await shown(page)).length, bundleOf(slug).layers.length, `${slug} is whole`);
      await addressIs(page, null); // a month it cannot honour is dropped from the address
    }
  });

  await record('at a month exactly the parts dated by then are shown, and the address restores it', async (open) => {
    for (const slug of TIMELAPSE) {
      const bundle = bundleOf(slug);
      const months = [...new Set(dated(bundle).map((l) => l.installed.month))].sort();
      const middle = months[Math.floor((months.length - 1) / 2)];
      const page = await open(`/atlas/view/model/${slug}?mt=${middle}`);
      await page.locator('#m3-transport').waitFor();
      assert.equal(await mt(page), middle);
      assert.equal(Number(await page.locator('#m3-month').inputValue()), number(middle));
      assert.deepEqual(await shown(page), wanted(bundle, middle), `${slug} at ${middle}`);
      for (const month of [months[0], months[months.length - 1]]) {
        await slideTo(page, month);
        await addressIs(page, month);
        assert.deepEqual(await shown(page), wanted(bundle, month), `${slug} at ${month}`);
      }
      // the list of parts says when each went in, or that no date was found
      for (const row of bundle.layers) {
        const words = await page.locator(`button.m3-pick[data-layer="${row.id}"] .m3-row-date`).textContent();
        assert.ok(words.startsWith(row.installed ? `Date: ${row.installed.text}` : 'Date not found'), `${slug}/${row.id}: ${words}`);
      }
    }
    const far = await open('/atlas/view/model/cms?mt=2099-12'); // held inside the model's own range
    await addressIs(far, '2008-08');
    const wrong = await open('/atlas/view/model/cms?mt=2007-13');
    assert.equal(await wrong.locator('#m3-transport').isVisible(), false);
  });

  await record('keyboard: open, move by month and by step, read a source, play, reset', async (open) => {
    const page = await open('/atlas/view/model/cms');
    assert.ok(!page.requested.some((p) => p.endsWith('sources.json')), 'sources wait to be asked for');
    await page.locator('#m3-build').focus();
    await page.keyboard.press('Enter');
    await addressIs(page, '2006-11');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'm3-month');
    assert.equal(await page.locator('#m3-month').getAttribute('aria-valuetext'), 'November 2006');
    await page.keyboard.press('ArrowLeft');
    await addressIs(page, '2006-10');
    assert.deepEqual(await shown(page), [], 'before the first date nothing is there');
    await page.keyboard.press('ArrowRight');
    await addressIs(page, '2006-11');
    await page.locator('#m3-later').press('Enter');
    await addressIs(page, '2007-02');
    await page.locator('#m3-earlier').press('Enter');
    await addressIs(page, '2006-11');
    const solenoid = page.locator('.m3-step-row', { hasText: 'Superconducting solenoid' });
    await solenoid.locator('.m3-step-date').press('Enter');
    await addressIs(page, '2007-02');
    await solenoid.locator('summary').press('Enter');
    await solenoid.locator('.claim-list').waitFor();
    assert.match(await solenoid.innerText(), /28 February/);
    assert.ok(await solenoid.locator('.claim-list a[href^="http"]').count(), 'the step links to its source');
    // a part that is not there yet cannot be shown by its own row, and N steps past it
    assert.ok(await page.locator('.m3-eye[data-layer="pixel-barrel"]').isDisabled());
    await page.locator('#m3-stage').press('n');
    const chosen = await page.evaluate(() => window.__hepAtlasModel.state.selected);
    assert.ok(wanted(bundleOf('cms'), '2007-02').includes(chosen), `N chose ${chosen}`);
    await page.locator('#m3-play').press('Enter');
    await addressIs(page, '2008-08');
    await page.waitForFunction(() => document.querySelector('#m3-play').textContent === 'Play');
    assert.equal((await shown(page)).length, bundleOf('cms').layers.length, 'at the end all of it, undated parts too');
    await page.locator('#m3-home').press('Enter');
    await addressIs(page, null);
    assert.equal(await page.locator('#m3-transport').isVisible(), false);
    assert.equal((await shown(page)).length, bundleOf('cms').layers.length);
  });

  await record('reduced motion: no Play, it moves a step at a time and only when asked', async (open) => {
    const page = await open('/atlas/view/model/juno', CALM);
    await page.locator('#m3-build').click();
    await addressIs(page, '2022-06');
    assert.equal(await page.locator('#m3-play').count(), 0);
    await page.locator('#m3-later').click();
    await addressIs(page, '2024-10');
    assert.deepEqual(await shown(page), wanted(bundleOf('juno'), '2024-10'));
  });

  await record('IceCube counts its strings, says which went in first is not drawn, and adds no part early', async (open) => {
    const page = await open('/atlas/view/model/icecube?mt=2008-02');
    await page.locator('#m3-transport').waitFor();
    const words = await page.locator('.m3-tally-words').allTextContents();
    assert.ok(words.some((w) => w.startsWith('40 of 86 strings')), String(words));
    assert.equal(await page.locator('.m3-tally-marks span.is-in').count(), 40);
    assert.match(await page.locator('#m3-timelapse-limits').innerText(), /not drawn from data/);
    assert.deepEqual(await shown(page), []);
    await slideTo(page, '2010-02');
    assert.ok((await page.locator('.m3-tally-words').allTextContents()).some((w) => w.startsWith('6 of 8 DeepCore')));
    await slideTo(page, '2010-12');
    assert.equal((await shown(page)).length, 4);
  });

  await record('a part its source only says was in by then reads "by", and the limits line explains it', async (open) => {
    const page = await open('/atlas/view/model/lhcb?mt=2005-11');
    await page.locator('#m3-transport').waitFor();
    assert.equal(await page.locator('button.m3-pick[data-layer="ecal"] .m3-row-date').textContent(), 'Date: by November 2005');
    assert.match(await page.locator('#m3-timelapse-limits').innerText(), /in by then: it may have gone in earlier/);
    const cms = await open('/atlas/view/model/cms?mt=2007-02');
    assert.doesNotMatch(await cms.locator('#m3-timelapse-limits').innerText(), /in by then/);
  });

  await record('without WebGL the flat drawing holds the same parts', async (open) => {
    const page = await open('/atlas/view/model/atlas?mt=2006-08', DESKTOP, { gl: false });
    const want = wanted(bundleOf('atlas'), '2006-08');
    const drawn = () => page.evaluate(() => [...new Set([...document.querySelectorAll('.m3-flat g[data-layer]')]
      .map((g) => g.dataset.layer))].sort());
    await page.locator('#m3-transport').waitFor();
    const at = await drawn();
    assert.ok(at.length && at.every((id) => want.includes(id)), `${at} within ${want}`);
    await slideTo(page, '2008-02');
    assert.ok((await drawn()).length > at.length, 'more is drawn later');
  });

  await record('phone: the picture and the slider on one screen, 44 px targets, nothing sideways', async (open) => {
    const page = await open('/atlas/view/model/cms', PHONE);
    await page.locator('#m3-build').tap();
    await page.locator('#m3-transport').waitFor();
    await noSideways(page);
    for (const id of ['#m3-build', '#m3-month', '#m3-play', '#m3-earlier', '#m3-later', '.m3-step-date']) {
      const box = await page.locator(id).first().boundingBox();
      assert.ok(box.height >= 44 && box.width >= 44, `${id} is ${box.width} x ${box.height}`);
    }
    const [stage, slider] = [await page.locator('#m3-stage').boundingBox(), await page.locator('#m3-month').boundingBox()];
    assert.ok(stage.y >= 0 && slider.y + slider.height <= 780, `stage from ${stage.y}, slider to ${slider.y + slider.height}`);
    // two tallies of strings stand under IceCube's slider, not between it and the picture
    const ice = await open('/atlas/view/model/icecube?mt=2008-02', PHONE);
    await ice.locator('#m3-transport').waitFor();
    await ice.locator('.m3-main').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const month = await ice.locator('#m3-month').boundingBox();
    const tally = await ice.locator('.m3-tally').first().boundingBox();
    assert.ok(month.y + month.height <= 780 && month.y < tally.y, `IceCube slider at ${month.y}, counts at ${tally.y}`);
    assert.ok(!page.requested.some((p) => p.includes('models/juno')), 'only this model is fetched');
  });

  await record('the first screen does not fetch the time-lapse', async (open) => {
    const page = await open('/atlas');
    await page.waitForLoadState('networkidle');
    assert.ok(!page.requested.some((p) => /model-timelapse|views\/model\.js/.test(p)));
  });

  await record('axe: the time-lapse open, with a source, both themes and a phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [route, options] of [['/atlas/view/model/cms?mt=2007-12&theme=standard', DESKTOP],
      ['/atlas/view/model/icecube?mt=2008-02&theme=projector', DESKTOP],
      ['/atlas/view/model/alice?mt=2007-03&theme=standard', PHONE]]) {
      const page = await open(route, options);
      await page.locator('.m3-step-row summary').first().click();
      await page.locator('.m3-step-row .claim-list').first().waitFor();
      await page.evaluate(fs.readFileSync(axePath, 'utf8')); // (the page's CSP allows no script tag)
      const found = await page.evaluate(async () => (await window.axe.run('#view-host', {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 4).join(', ')}`));
      assert.deepEqual(found, [], route);
    }
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} time-lapse checks passed`);
  process.exit(failed ? 1 : 0);
})();
