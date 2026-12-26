/* One second at the LHC (amendment A49).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_one_second.cjs
   Uses the generated data tree. Every check waits on state, never on a number of milliseconds.
   HEP_ONLY="words" runs only the checks whose name holds them. */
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
const ROUTE = '/atlas/view/one-second';

(async () => {
  const browser = await { chromium, webkit, firefox }[engine].launch();
  const results = [];
  async function record(name, fn) {
    if (only && !name.includes(only)) return;
    const contexts = [];
    const errors = [];
    const open = async (query = '', options = DESKTOP, { route = ROUTE, ready = true } = {}) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(180000);
      page.setDefaultNavigationTimeout(180000);
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(base + route + query);
      if (ready) await page.locator('#os-headline').waitFor();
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
  const value = (page, id) => page.locator(`#os-${id}`).evaluate((el) => Number(el.dataset.value));
  const param = (page, key) => page.evaluate((k) => new URLSearchParams(window.location.search).get(k), key);
  const waitParam = (page, key, want) => page.waitForFunction(([k, w]) => new URLSearchParams(window.location.search).get(k) === w, [key, want]);
  const press = async (page, id, key) => { await page.locator(id).focus(); await page.keyboard.press(key); };

  await record('the published case: one turn, 2,500 crossings, CERN’s turns a second', async (open) => {
    const page = await open();
    assert.ok(Math.abs(await value(page, 'turns') - 1) < 1e-9);
    assert.ok(Math.abs(await value(page, 'crossings') - 2500) < 1e-6);
    assert.match(await page.locator('#os-check').innerText(), /11,245\. Published: 11 245 turns per second/);
    assert.match(await page.locator('#os-fig-live').textContent(), /one second here = 11,1\d\d real ns/);
    assert.equal(await param(page, 'os2'), null);
    assert.match(await page.locator('#os-pileup-note').innerText(), /79\.3 mb, is one ATLAS assumed for 14 TeV simulations, not a measurement/);
    // CMS's scouting data is six times what is counted as kept: the page has to say it is left out.
    assert.match(await page.locator('.os-left').innerText(), /CMS also stores about 30 kHz of “scouting” events/);
  });

  await record('keyboard only: the stops, the slider, the experiment, bunches and pile-up', async (open) => {
    const page = await open();
    await press(page, '#os-stop-crossing', 'Enter');
    await waitParam(page, 'os2', 'crossing');
    assert.equal(await value(page, 'crossings'), 1);
    assert.ok(Math.abs(await value(page, 'collisions') - 56.41) < 0.01);
    await press(page, '#os-stop-kept', 'Space');
    await waitParam(page, 'os2', 'kept');
    assert.ok(Math.abs(await value(page, 'kept') - 1) < 1e-9);
    assert.equal(await page.locator('.os-kept').getAttribute('data-kept'), '1');
    await press(page, '#os-exp', 'c');
    await waitParam(page, 'os1', 'cms');
    assert.match(await page.locator('#os-headline').innerText(), /CMS/);
    await press(page, '#os-window', 'End');
    await waitParam(page, 'os2', '0');
    assert.ok(Math.abs(await value(page, 'kept') - 5000) < 1e-6);
    await press(page, '#os-bunches', 'ArrowLeft');
    await waitParam(page, 'os3', '2499');
    await press(page, '#os-lumi', 'ArrowRight');
    await waitParam(page, 'os4', '2.1');
    await press(page, '#os-energy', '7');
    await waitParam(page, 'os5', '7');
    assert.ok(Math.abs(Number(await page.locator('#os-rate-higgs').getAttribute('data-value')) - 17.4 * 0.021) < 1e-6);
    await press(page, '#os-reset', 'Enter');
    await waitParam(page, 'os5', null);
    for (const key of ['os1', 'os2', 'os3', 'os4']) assert.equal(await param(page, key), null);
  });

  await record('the address restores the state', async (open) => {
    const page = await open('?os1=cms&os2=kept&os3=1200&os4=4&os5=13');
    assert.equal(await page.locator('#os-exp').inputValue(), 'cms');
    assert.equal(await page.locator('#os-bunches').inputValue(), '1200');
    assert.equal(await page.locator('#os-lumi').inputValue(), '40');
    assert.equal(await page.locator('#os-energy').inputValue(), '13');
    assert.match(await page.locator('#os-made').innerText(), /Predicted cross-section at 13 TeV/);
    // measured at 13 TeV, assumed at the page's own 13.6 TeV: the page says which
    assert.match(await page.locator('#os-pileup-note').innerText(), /78\.1 mb, is measured by ATLAS/);
    assert.equal(await page.locator('#os-stop-kept').getAttribute('aria-pressed'), 'true');
    assert.ok(Math.abs(await value(page, 'kept') - 1) < 1e-9);
    // The whole second is one column of the table, not a second one called "Your window".
    const whole = await open('?os2=0');
    assert.equal(await whole.locator('#os-table thead th').count(), 5);
    assert.match(await whole.locator('.os-stamp').textContent(), /^One second: 1 s/);
  });

  await record('the downloaded CSV has the inputs, outputs and published values', async (open) => {
    const page = await open('?os2=kept&os4=1.5&os5=8', { ...DESKTOP, acceptDownloads: true });
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#os-csv').click()]);
    const csv = fs.readFileSync(await download.path(), 'utf8');
    assert.match(download.suggestedFilename(), /^lhc-one-second\.csv$/);
    assert.match(csv, /# Link: \S+\/atlas\/view\/one-second\?os2=kept&os4=1\.5&os5=8/);
    assert.match(csv, /\r\ninput,energy,Collision energy,8,TeV/);
    assert.match(csv, /\r\ncomputed,rate_higgs,Higgs bosons per second,0\.3345,Hz/);
    assert.match(csv, /\r\ncomputed,window_kept,Events kept in the window,1,/);
    assert.equal(csv.split('\r\n').filter((line) => line.startsWith('published,')).length, 44);
    const [bib] = await Promise.all([page.waitForEvent('download'), page.locator('#os-bib').click()]);
    assert.match(fs.readFileSync(await bib.path(), 'utf8'), /eprint = \{2305\.16623\}/);
  });

  await record('the drawing moves, pauses, and reduced motion gives three still pictures', async (open) => {
    const page = await open();
    const at = () => page.locator('.os-proton').getAttribute('cx');
    const first = await at();
    await page.waitForFunction((cx) => document.querySelector('.os-proton').getAttribute('cx') !== cx, first);
    await page.locator('#os-play').click();
    const held = await at();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.equal(await at(), held);
    const still = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    assert.equal(await still.locator('.os-svg').count(), 3);
    assert.equal(await still.locator('#os-play').isVisible(), false);
    assert.match(await still.locator('#os-table').innerText(), /One crossing[\s\S]*Bunch crossings/);
  });

  await record('phone: no sideways scrolling and the drawing is whole', async (open) => {
    const page = await open('?os2=kept', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const cut = await page.locator('.os-svg').evaluate((svg) => svg.getBBox().y + svg.getBBox().height > svg.viewBox.baseVal.height);
    assert.equal(cut, false);
    // The page scrolls inside itself, so the document's width alone would not show a wide drawing.
    const box = await page.locator('.os-svg').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= PHONE.viewport.width, JSON.stringify(box));
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&os2=kept', DESKTOP], ['?os2=crossing', PHONE]]) {
      const page = await open(q, { ...options, reducedMotion: 'reduce' });
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close();
    }
  });

  await record('save image, through Menu, makes a picture', async (open) => {
    const page = await open('?os2=kept', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#export-panel button, [role="dialog"] button').filter({ hasText: /download|save|png/i }).first().click(),
    ]);
    assert.match(download.suggestedFilename(), /one-second/);
    assert.ok(fs.statSync(await download.path()).size > 10000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
  });

  await record('the things to do, the LHC record and the end of the LHC ride lead here', async (open) => {
    for (const [route, link] of [['/atlas/view/activities', 'a[data-activity="one-second"]'],
      ['/atlas/accelerator/lhc', '#detail-panel .entry-links a[href*="/atlas/view/one-second"]'],
      ['/atlas/experiment/cms', '#detail-panel .entry-links a[href*="/atlas/view/one-second"]'],
      ['/atlas/view/ride/lhc?rs=6', 'a[href*="/atlas/view/one-second"]']]) {
      const page = await open('', DESKTOP, { route, ready: false });
      await page.locator(link).first().click();
      await page.locator('#os-headline').waitFor();
      assert.match(await page.title(), /^One second at the LHC/);
      await page.context().close();
    }
  });

  await browser.close();
  process.exit(results.every(Boolean) && results.length ? 0 : 1);
})();
