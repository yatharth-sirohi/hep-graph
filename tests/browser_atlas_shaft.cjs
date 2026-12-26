/* The shaft ride (models.md 4.2, BUILD_PLAN correction 4).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_shaft.cjs
   Uses the generated data tree. Every check waits on state, never on a number of milliseconds
   for the ride itself. HEP_ONLY="words" runs only the checks whose name holds them. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit, firefox } = require('playwright');
const { clickMenu } = require('./browser_support/atlas_shell.cjs');

const base = process.env.HEP_URL || 'http://127.0.0.1:8790';
const engine = process.env.HEP_BROWSER || 'chromium';
const only = process.env.HEP_ONLY || '';
const axePath = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((dir) => path.join(dir, 'axe-core', 'axe.min.js')).find((file) => file && fs.existsSync(file));

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox' };

(async () => {
  const browser = await { chromium, webkit, firefox }[engine].launch();
  const results = [];
  async function record(name, fn) {
    if (only && !name.includes(only)) return;
    const contexts = [];
    const errors = [];
    const open = async (route = '/atlas/view/shaft', options = DESKTOP, { ready = true } = {}) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(120000);
      page.setDefaultNavigationTimeout(120000);
      page.on('pageerror', (error) => errors.push(error.message));
      page.requested = [];
      page.on('request', (request) => page.requested.push(new URL(request.url()).pathname));
      page.response = await page.goto(base + route);
      if (ready) await page.locator('.sh-svg').waitFor();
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
  const text = (page, id) => page.locator(id).innerText();
  const depth = (page) => page.locator('.sh-depth-text').innerText();
  const rock = (page) => page.evaluate(() => Number(document.querySelector('.sh-rock').getAttribute('height')));
  const sd = (page) => page.evaluate(() => new URLSearchParams(window.location.search).get('sd'));
  const waitSd = (page, want) => page.waitForFunction((w) => new URLSearchParams(window.location.search).get('sd') === w, want);

  await record('the default is SNOLAB, from the surface', async (open) => {
    const page = await open();
    assert.equal(await text(page, '#view-title'), 'Ride down to SNOLAB');
    assert.equal(await text(page, '#sh-reading'), 'about 100 muons a minute through your hand');
    assert.equal(await depth(page), 'Depth: 0 m.w.e.');
    assert.equal(await rock(page), 0);
    assert.equal(await text(page, '#sh-flux'), 'About 14,000,000 muons per square metre per day.');
    assert.match(await text(page, '#sh-status'), /Particle Data Group/);
    assert.match(await page.locator('#sh-source a').first().getAttribute('href'), /pdg\.lbl\.gov\/2022\//);
    assert.match(await page.title(), /^Shaft ride: SNOLAB underground laboratory/);
    assert.match(await page.locator('.sh-root').innerText(), /Cosmic-ray muons rain through you all day/);
  });

  await record('each stop: the rock grows, the muons count down, the source is given', async (open) => {
    const page = await open();
    const want = [
      ['Surface', /100 muons a minute/, 'At the surface', /pdg\.lbl\.gov/],
      ['Daya Bay hall 1', /42 muons an hour/, 'Measured at Daya Bay hall 1', /1708\.01265/],
      ['Daya Bay hall 3', /1\.9 muons an hour/, 'Measured at Daya Bay hall 3', /1708\.01265/],
      ['SNOLAB', /1 muon a year/, 'Measured at SNOLAB', /./],
    ];
    let last = -1;
    for (let n = 0; n < want.length; n += 1) {
      const [label, rate, status, url] = want[n];
      assert.equal(await text(page, `#sh-stop-${n}`), label);
      await page.click(`#sh-stop-${n}`);
      assert.match(await text(page, '#sh-reading'), rate);
      assert.ok((await text(page, '#sh-status')).startsWith(status), label);
      assert.doesNotMatch(await text(page, '#sh-status'), /illustration/);
      assert.match(await page.locator('#sh-source a').first().getAttribute('href'), url);
      assert.equal(await page.locator(`#sh-stop-${n}`).getAttribute('aria-pressed'), 'true');
      const height = await rock(page);
      assert.ok(height > last, `the rock overhead grew at ${label}`);
      last = height;
    }
    assert.match(await text(page, '#sh-flux'), /\(3\.31 ± 0\.01 stat\., ± 0\.09 syst\.\) × 10⁻¹⁰ cm⁻² s⁻¹/);
    assert.match(await page.locator('.sh-svg').textContent(), /2,039 m of rock overhead/);
    assert.equal(await page.locator('.sh-table tbody tr').count(), 4);
    assert.equal(await page.locator('.sh-table tbody tr').last().locator('a').count() > 0, true, 'the laboratory row is sourced');
  });

  await record('between points it says it is an illustration, and the address holds the depth', async (open) => {
    const page = await open('/atlas/view/shaft/snolab-underground-lab?sd=3000');
    assert.equal(await depth(page), 'Depth: 3,000 m.w.e.');
    assert.equal(await text(page, '#sh-status'), 'Between measured points: an illustration.');
    assert.equal(await page.locator('#sh-source a').count(), 0);
    assert.equal(await page.locator('#sh-reading').evaluate((el) => getComputedStyle(el).fontStyle), 'italic');
    assert.match(await page.locator('.sh-svg').textContent(), /about 1,020 m of rock overhead/);
    assert.match(await page.locator('.sh-svg').textContent(), /as if the rock were the same all the way/);
    await page.click('#sh-stop-1');
    await waitSd(page, '250');
    const clamped = await open('/atlas/view/shaft/snolab-underground-lab?sd=99999');
    assert.equal(await depth(clamped), 'Depth: 6,000 m.w.e.');
  });

  await record('keyboard: tab to the ride, page keys jump between points, the ride arrives', async (open) => {
    const page = await open();
    await page.locator('#sh-site').focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'More things to do');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'sh-ride');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'sh-depth');
    await page.keyboard.press('PageUp');
    assert.equal(await depth(page), 'Depth: 250 m.w.e.');
    await page.keyboard.press('PageUp');
    assert.equal(await depth(page), 'Depth: 860 m.w.e.');
    await page.keyboard.press('PageDown');
    assert.equal(await depth(page), 'Depth: 250 m.w.e.');
    await page.keyboard.press('ArrowRight');
    assert.match(await text(page, '#sh-status'), /illustration/);
    assert.match(await page.locator('#sh-depth').getAttribute('aria-valuetext'), /^Depth: 270 m\.w\.e\., about /);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#sh-ride').textContent === 'Pause');
    await page.keyboard.press('Enter');
    assert.equal(await text(page, '#sh-ride'), 'Ride down');
    const paused = await depth(page);
    assert.notEqual(paused, 'Depth: 6,000 m.w.e.');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.sh-depth-text').textContent === 'Depth: 6,000 m.w.e.', null, { timeout: 90000 });
    await page.waitForFunction(() => document.querySelector('#sh-ride').textContent === 'Ride down');
    await waitSd(page, '6000');
  });

  await record('the live region speaks only at the points', async (open) => {
    const page = await open('/atlas/view/shaft/snolab-underground-lab?sd=3000');
    await page.locator('#sh-depth').focus();
    await page.keyboard.press('ArrowRight');
    await page.evaluate(() => new Promise((done) => setTimeout(done, 100)));
    assert.equal(await page.locator('#view-status').textContent(), '');
    await page.click('#sh-stop-2');
    await page.waitForFunction(() => /^Daya Bay hall 3: about 1\.9 muons/.test(document.querySelector('#view-status').textContent));
  });

  await record('the picker, and what each laboratory says about itself', async (open) => {
    const page = await open();
    const options = await page.locator('#sh-site option').allInnerTexts();
    assert.ok(options.includes('Gran Sasso') && !options.some((o) => /Hall/.test(o)) && options.length === 17 && options.includes('Super-Kamiokande') && options.includes('Sanford Lab'), options.join());
    assert.match(await page.locator('.sh-access').innerText(), /mine lift.*2039 m \(detector vessel centre\)/);
    await page.selectOption('#sh-site', 'juno-jiangmen-underground-lab');
    await page.waitForFunction(() => document.querySelector('#view-title').textContent === 'Ride down to JUNO');
    await page.locator('.sh-svg').waitFor();
    assert.match(await page.locator('.sh-detail').innerText(), /simulated, not measured/);
    assert.match(await page.locator('.sh-access').innerText(), /not a real lift/);
    assert.equal(await depth(page), 'Depth: 0 m.w.e.');
    await page.goBack();
    await page.waitForFunction(() => document.querySelector('#view-title').textContent === 'Ride down to SNOLAB');
    await page.context().close();
    const soudan = await open('/atlas/view/shaft/soudan-minos-far-detector');
    assert.match(await soudan.locator('.sh-detail').innerText(), /only muons above 1 GeV/);
    await soudan.context().close();
    const cjpl = await open('/atlas/view/shaft/cjpl-ii?sd=6720');
    assert.equal(await text(cjpl, '#sh-reading'), 'about 9.6 muons in ten years through your hand');
  });

  await record('a laboratory the ride cannot show is a 404 that says why', async (open) => {
    const page = await open('/atlas/view/shaft/surf-4850-level-dune-far-detector', DESKTOP, { ready: false });
    assert.equal(page.response.status(), 404);
    await page.locator('.view-error').waitFor();
    assert.match(await page.locator('.view-error').innerText(), /needs a sourced depth and muon flux/);
  });

  await record('reduced motion: no dots, one press goes to the bottom', async (open) => {
    const page = await open('/atlas/view/shaft', { ...DESKTOP, reducedMotion: 'reduce' });
    assert.equal(await text(page, '#sh-ride'), 'Go to the bottom');
    assert.equal(await page.locator('.sh-dot').count(), 0);
    assert.equal(await page.locator('.sh-dots-note').isVisible(), false);
    await page.click('#sh-ride');
    assert.equal(await depth(page), 'Depth: 6,000 m.w.e.');
    const moving = await open();
    assert.ok(await moving.locator('.sh-dot').count() > 0);
    assert.equal(await moving.locator('.sh-dots-note').innerText(), 'The dots are for show; read the number.');
    const animated = () => moving.evaluate(() => [...document.querySelectorAll('.sh-dot')]
      .filter((dot) => getComputedStyle(dot).animationName !== 'none').length);
    assert.equal(await animated(), 0, 'nothing moves until asked');
    await moving.click('#sh-ride');
    assert.ok(await animated() > 0);
    await moving.click('#sh-ride');
    assert.equal(await animated(), 0, 'pause stops the dots too');
  });

  await record('phone: the number and the cage together, no sideways scrolling, 44 px targets', async (open) => {
    const page = await open('/atlas/view/shaft', PHONE);
    await page.click('#sh-ride');
    await page.click('#sh-ride'); // pause
    const boxes = await page.evaluate(() => {
      const scroller = document.querySelector('.view-host').getBoundingClientRect();
      const of = (s) => document.querySelector(s).getBoundingClientRect();
      return {
        scroller: [scroller.top, scroller.bottom], reading: of('#sh-reading').top, cage: of('.sh-cage').bottom,
        wide: document.querySelector('.view-host').scrollWidth - document.querySelector('.view-host').clientWidth,
        // The ride's controls. A glossary term is a word in a sentence (its tap target is enlarged
        // without taking room, classroom.css), not a control.
        small: [...document.querySelectorAll('.sh-root button:not(.gloss-term), .sh-root select, .sh-root input')]
          .filter((el) => el.getBoundingClientRect().height < 44).map((el) => el.id),
      };
    });
    assert.ok(boxes.reading >= boxes.scroller[0] - 1, 'the number is not under the header');
    assert.ok(boxes.cage <= boxes.scroller[1], `the cage is on screen with the number (${JSON.stringify(boxes)})`);
    assert.ok(boxes.wide <= 0, `no sideways scrolling (${boxes.wide})`);
    assert.deepEqual(boxes.small, []);
  });

  await record('accessibility: axe in both themes', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const route of ['/atlas/view/shaft?theme=standard', '/atlas/view/shaft/cjpl-ii?sd=3000&theme=projector']) {
      const page = await open(route, { ...DESKTOP, reducedMotion: 'reduce' });
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
    }
  });

  await record('save image makes a picture of the ride', async (open) => {
    const page = await open('/atlas/view/shaft?sd=860', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#export-panel button, [role="dialog"] button').filter({ hasText: /download|save|png/i }).first().click(),
    ]);
    assert.match(download.suggestedFilename(), /shaft/);
    assert.ok(fs.statSync(await download.path()).size > 10000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
  });

  await record('first load: nothing of the ride before it is opened, and never three.js', async (open) => {
    const home = await open('/atlas', DESKTOP, { ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /shaft|model3d\.css/.test(p)), []);
    const page = await open();
    assert.ok(page.requested.some((p) => p.endsWith('/models/shaft-ride.json')));
    assert.deepEqual(page.requested.filter((p) => /three/.test(p)), []);
  });

  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
  if (results.some((ok) => !ok)) process.exit(1);
})();
