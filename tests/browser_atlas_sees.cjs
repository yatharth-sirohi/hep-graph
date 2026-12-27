/* What the detector sees (BUILD_PLAN correction 12): the ring on Super-Kamiokande's wall and
   IceCube's strings lighting up.
     HEP_URL=http://127.0.0.1:8902 node tests/browser_atlas_sees.cjs
   Uses the generated data tree. The test browser draws 3D in software: every check waits on
   state, never on a number of milliseconds. HEP_ONLY="words" runs only the matching checks. */
const assert = require('node:assert/strict');
const { clickMenu } = require('./browser_support/atlas_shell.cjs');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit, firefox } = require('playwright');

const base = process.env.HEP_URL || 'http://127.0.0.1:8902';
const engine = process.env.HEP_BROWSER || 'chromium';
const only = process.env.HEP_ONLY || '';
const axePath = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((dir) => path.join(dir, 'axe-core', 'axe.min.js')).find((file) => file && fs.existsSync(file));

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox' };
const STILL = { ...DESKTOP, reducedMotion: 'reduce' };
const SK = '/atlas/view/sees/super-kamiokande';
const ICE = '/atlas/view/sees/icecube';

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
    const open = async (route, options = STILL, { gl = true } = {}) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      if (!gl) await context.addInitScript(noWebGL);
      const page = await context.newPage();
      page.setDefaultTimeout(120000);
      page.on('pageerror', (error) => errors.push(error.message));
      page.requested = [];
      page.on('request', (request) => page.requested.push(new URL(request.url()).pathname));
      await page.goto(base + route);
      if (route.includes('/view/sees/')) await page.locator(`.se-root[data-stage="${gl ? '3d' : 'flat'}"]`).waitFor();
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
  const shown = (page) => page.evaluate(() => ({
    event: document.querySelector('.se-root').dataset.event,
    lit: Number(document.querySelector('.se-root').dataset.lit),
    flat: Number(document.querySelector('#se-flat').dataset.lit),
    stage: window.__hepAtlasModel?.state.layers.filter((l) => l.visible).reduce((a, l) => a + (l.lit ?? 0), 0),
    visible: window.__hepAtlasModel?.state.layers.filter((l) => l.visible).map((l) => l.id),
  }));

  await record('Super-Kamiokande: a muon ring, an electron blur, and the address holds the event', async (open) => {
    const page = await open(SK);
    for (const words of [/not data/, /What this leaves out/, /no noise/, /41\.4°/]) {
      await page.locator('#view-host').getByText(words).first().waitFor();
    }
    assert.ok(await page.locator('#se-badge').isVisible());
    assert.ok(await page.locator('#se-left li').first().isVisible(), 'what is left out is open on the page');
    const muon = await shown(page);
    assert.deepEqual(muon.visible, ['inner-sensors']);
    assert.ok(muon.lit > 80 && muon.lit === muon.stage && muon.lit === muon.flat, JSON.stringify(muon));
    await page.getByRole('radio', { name: 'Electron' }).check();
    const electron = await shown(page);
    assert.ok(electron.lit > muon.lit * 2 && electron.stage === electron.lit, JSON.stringify(electron));
    assert.match(await page.locator('#se-sentence').innerText(), /fuzzy/);
    await page.locator('#se-again').click();
    const other = await shown(page);
    assert.notEqual(other.event, electron.event);
    assert.equal(new URL(page.url()).searchParams.get('cs'), other.event);
    await page.context().close(); // two software 3D pages at once are too slow to wait for
    const again = await open(`${SK}?cs=${other.event}`);
    assert.deepEqual(await shown(again), other);
    // Back to the other detector by its link: the number does not travel.
    await again.getByRole('link', { name: /IceCube/ }).click();
    await again.locator('.se-root[data-event="track.a.1"]').waitFor();
    assert.equal(new URL(again.url()).searchParams.get('cs'), null);
  });

  await record('keyboard: arrows choose the way, buttons turn the view, 44 px targets on a phone', async (open) => {
    const page = await open(SK, { ...PHONE, reducedMotion: 'reduce' });
    await page.locator('#se-way input').first().focus();
    await page.keyboard.press('ArrowRight');
    await page.locator('.se-root[data-event="muon.floor.1"]').waitFor();
    assert.match(await page.locator('#se-ring').innerText(), /circle/);
    const was = await page.evaluate(() => window.__hepAtlasModel.state.camera.position);
    await page.getByRole('button', { name: 'Turn left' }).press('Enter');
    await page.waitForFunction((p) => window.__hepAtlasModel.state.camera.position[0] !== p[0], was);
    const small = await page.evaluate(() => [...document.querySelectorAll('.se-root .fp-choice, .se-root button, .se-root input[type=range]')]
      .filter((e) => e.offsetParent && e.getBoundingClientRect().height < 43.5).map((e) => e.textContent || e.id));
    assert.deepEqual(small, []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
  });

  await record('IceCube: red to blue in time order; with reduced motion nothing moves unasked', async (open) => {
    const page = await open(ICE);
    const whole = await shown(page);
    assert.deepEqual(whole.visible.sort(), ['deepcore', 'deepcore-veto-cap', 'in-ice-array']);
    assert.ok(whole.lit > 40 && whole.stage === whole.lit && whole.flat === whole.lit, JSON.stringify(whole));
    assert.equal(await page.locator('#se-play').isVisible(), false);
    await page.locator('#se-time').focus();
    await page.keyboard.press('Home');
    const first = await shown(page);
    assert.ok(first.stage >= 1 && first.stage < whole.lit / 4 && first.flat === first.stage, JSON.stringify(first));
    for (let k = 0; k < 500; k += 100) await page.locator('#se-time').fill(String(k + 100));
    const half = await shown(page);
    assert.ok(half.stage > first.stage && half.stage < whole.lit, JSON.stringify(half));
    assert.match(await page.locator('#se-time-words').innerText(), /millionths of a second/);
    await page.getByRole('radio', { name: /Cascade/ }).check();
    const burst = await shown(page);
    assert.ok(burst.event.startsWith('cascade.') && burst.stage === burst.lit, JSON.stringify(burst));
    assert.equal(await page.locator('#se-way legend').innerText(), 'Where it is');
    await page.getByText(/220 m of the burst/).waitFor();
    for (const words of [/slowed 2,000,000 times/, /not data/]) await page.locator('#view-host').getByText(words).first().waitFor();
  });

  await record('IceCube: with motion it lights up by itself and Play runs it again', async (open) => {
    const page = await open(`${ICE}?cs=cascade.b.2`, DESKTOP);
    const lit = (await shown(page)).lit;
    const done = () => page.waitForFunction((n) => document.querySelector('#se-time').value === '1000'
      && Number(document.querySelector('#se-flat').dataset.lit) === n, lit);
    await done();
    // Play starts again from the first light.
    await page.evaluate(() => {
      window.seen = [];
      new MutationObserver(() => window.seen.push(Number(document.querySelector('#se-flat').dataset.lit)))
        .observe(document.querySelector('#se-flat'), { attributes: true, attributeFilter: ['data-lit'] });
    });
    await page.locator('#se-play').click();
    await done();
    const seen = await page.evaluate(() => window.seen);
    assert.ok(Math.min(...seen) < lit / 4, `seen ${seen}`);
  });

  await record('no WebGL: the flat drawing alone; nothing 3D is fetched', async (open) => {
    for (const route of [SK, ICE]) {
      const page = await open(route, STILL, { gl: false });
      await page.getByText(/cannot show the 3D view/).waitFor();
      assert.equal(await page.locator('#se-stage').isVisible(), false);
      assert.ok(await page.locator('#se-flat').isVisible());
      assert.ok((await shown(page)).flat > 40);
      assert.ok(!page.requested.some((p) => /three|scene\.js/.test(p)), 'three.js not fetched');
    }
    const front = await open('/atlas');
    await front.locator('#atlas-search').waitFor();
    assert.ok(!front.requested.some((p) => /sees|three/.test(p)), 'the first screen fetches nothing of it');
  });

  await record('Save image carries the warning and the sources; the list of activities has it', async (open) => {
    const page = await open(`${SK}?cs=electron.floor.3`);
    await clickMenu(page, '#export-btn'); // Save image is in the header's Menu
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'What the detector sees');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    assert.ok(fs.statSync(await (await promised).path()).size > 20000);
    const lines = (await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join('\n');
    assert.ok(lines.replace(/\s+/g, ' ').includes('A made-up event, not data. A simplified drawing, not a simulation.'), lines);
    assert.match(lines.replace(/\s+/g, ' '), /drawn, not simulated/);
    assert.match(lines, /Source: A Measurement of Atmospheric/);
    assert.equal(await page.locator('.export-holder').count(), 0);
    await page.context().close();
    const list = await open('/atlas/view/activities');
    await list.locator('[data-activity="sees"]').click();
    await list.locator('.se-root').waitFor();
    assert.ok(new URL(list.url()).pathname.endsWith(SK));
  });

  await record('axe: both pages with the sources open, both themes, and the flat drawing', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    const source = fs.readFileSync(axePath, 'utf8');
    for (const theme of ['', '?theme=projector']) {
      for (const [route, gl] of [[SK, true], [ICE, true], [ICE, false]]) {
        const page = await open(route + theme, STILL, { gl });
        await page.locator('.se-root .m3-evidence summary').click();
        await page.locator('.se-root .claim-list').waitFor();
        await page.evaluate(source);
        const found = await page.evaluate(async () => (await window.axe.run('#view-host', {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`));
        assert.deepEqual(found, [], `${route}${theme}`);
        await page.context().close();
      }
    }
  });

  const MORE = ['lhcb', 'nova-far-detector', 'lz', 'juno', 'pierre-auger-observatory'];
  await record('more detectors: each draws, answers the energy, keeps it in the address and says it is made up', async (open) => {
    for (const slug of MORE) {
      const page = await open(`/atlas/view/sees/${slug}`);
      assert.ok(await page.locator('#se-badge').isVisible());
      assert.ok(Number(await page.locator('#se-flat').getAttribute('data-lit')) > 0, slug);
      const before = await page.locator('#se-sentence').innerText();
      await page.locator('#se-level input').last().check();
      assert.notEqual(await page.locator('#se-sentence').innerText(), before, slug);
      assert.equal(new URL(page.url()).searchParams.get('cs'), await page.locator('.se-root').getAttribute('data-event'));
      await page.context().close();
    }
  });

  await record('more detectors: every lit cell of a long NOvA muon is in the picture', async (open) => {
    const page = await open('/atlas/view/sees/nova-far-detector?cs=muon.d.4');
    const said = (await page.locator('#se-sentence').innerText()).match(/([\d,]+) cells light/)[1].replace(',', '');
    assert.equal(await page.locator('#se-flat').getAttribute('data-lit'), said);
    await page.context().close();
  });

  await record('more detectors: the flat drawing on a phone, and axe', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    const source = fs.readFileSync(axePath, 'utf8');
    for (const slug of MORE) {
      const page = await open(`/atlas/view/sees/${slug}`, { ...PHONE, reducedMotion: 'reduce' }, { gl: false });
      await page.getByText(/cannot show the 3D view/).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360, slug);
      await page.locator('.se-root .m3-evidence summary').click();
      await page.locator('.se-root .claim-list').waitFor();
      await page.evaluate(source);
      const found = await page.evaluate(async () => (await window.axe.run('#view-host', {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`));
      assert.deepEqual(found, [], slug);
      await page.context().close();
    }
  });

  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} passed`);
  process.exit(results.every(Boolean) ? 0 : 1);
})();
