/* How much ground for the highest-energy cosmic rays (views/cosmic-ray-count.js, A64).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_cosmic_ray_count.cjs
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
const ROUTE = '/atlas/view/cosmic-ray-count';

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
      // No network: map tiles are answered with nothing.
      await page.route(/tile\.openstreetmap\.org/, (route) => route.abort());
      page.requested = [];
      page.on('request', (request) => page.requested.push(new URL(request.url()).pathname));
      await page.goto(base + route + query);
      if (ready) await page.locator('#cc-table tbody tr').first().waitFor();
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
  const READY = '#cc-table tbody tr';
  // The app keeps the timeline's year (`y`) in the address; this page's own keys are cc1..cc4.
  const query = (page) => page.evaluate(() => { const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q); });
  const waitQuery = (page, want) => page.waitForFunction((w) => { const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q) === w; }, want);
  const value = (page, id) => page.locator(id).inputValue();
  const text = (page, id) => page.locator(id).innerText();

  await record('the published case is what opens', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await page.locator('#cc-verdict').getAttribute('data-published'), 'yes');
    assert.match(await text(page, '#cc-verdict'), /gives 201,900 events.*counts 201,976.*215,030 as detected.*269 here, 269 in the paper.*not the spectrum/);
    assert.equal(await text(page, '#cc-expected'), '201,900');
    assert.equal(await page.locator('[data-row="18.45"] td').nth(3).innerText(), '76,176');
    assert.equal(await page.locator('.cc-paper').count(), 18);
    assert.equal(await page.locator('[data-fall="years5"]').innerText(), '1.09');
    assert.equal(await page.locator('#cc-preset-auger').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#cc-map-note').getAttribute('data-site'), 'site:malargue-auger');
    await page.locator('#cc-map path.cc-circle, #cc-map canvas').first().waitFor();
    await page.locator('#cc-tiles').waitFor(); // the background was refused: the page says so
    assert.match(await page.title(), /^How much ground/);
  });

  await record('keyboard only: the four controls, the presets and back', async (open) => {
    const page = await open();
    await page.locator('#cc-area').focus();
    await page.keyboard.press('End');
    assert.equal(await value(page, '#cc-area-box'), '100000');
    await page.waitForFunction(() => /Too many stations/.test(document.querySelector('#cc-map-note').textContent));
    assert.match(await text(page, '[data-warning="threshold"]'), /threshold depends/);
    await page.keyboard.press('Home');
    assert.match(await text(page, '[data-warning="tiny"]'), /six neighbours/);
    await page.locator('#cc-theta').focus();
    await page.keyboard.press('Home');
    assert.equal(await text(page, '#cc-expected'), '0');
    assert.equal(await page.locator('[data-fall="years5"]').innerText(), 'never');
    await page.keyboard.press('End');
    assert.equal(await value(page, '#cc-theta-box'), '80');
    await page.locator('[data-warning="steep"]').waitFor();
    await page.locator('#cc-years').focus();
    await page.keyboard.press('End');
    assert.equal(await value(page, '#cc-years-box'), '50');
    await page.locator('#cc-energy-box').focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('200');
    await page.keyboard.press('Tab');
    await page.locator('[data-warning="beyond-data"]').waitFor();
    assert.match(await text(page, '#cc-none'), /Chance of seeing none/);
    await waitQuery(page, 'cc1=1&cc2=50&cc3=80&cc4=2e20');
    await page.locator('#cc-preset-ta').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, 'cc1=700&cc2=10.45&cc3=45&cc4=1e19');
    assert.match(await text(page, '#cc-verdict'), /Telescope Array.*spectrum Auger measured/);
    await page.locator('#cc-map-note[data-site="site:telescope-array-utah-central-site"]').waitFor();
    assert.equal(await page.locator('[data-warning="threshold"]').count(), 0);
    await page.locator('#cc-preset-auger').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
    assert.equal(await page.locator('#cc-verdict').getAttribute('data-published'), 'yes');
  });

  await record('a typed value: kept in range, shown as used, and warned about outside an array\'s own limits', async (open) => {
    const page = await open();
    await page.locator('#cc-area-box').fill('999999');
    await page.keyboard.press('Enter');
    assert.equal(await value(page, '#cc-area-box'), '100000');
    await page.locator('#cc-area-box').fill('12345');
    await page.keyboard.press('Tab');
    assert.equal(await value(page, '#cc-area-box'), '12345');
    assert.match(await text(page, '.cc-head output[for="cc-area"]'), /^12,345 km²$/);
    await page.locator('#cc-years-box').fill('1');
    await page.keyboard.press('Tab');
    assert.equal(await text(page, '.cc-head output[for="cc-years"]'), '1 year');
    // Telescope Array: fully efficient from 1e19 eV and to 45°, not below or beyond.
    await page.locator('#cc-preset-ta').click();
    assert.equal(await page.locator('[data-warning="threshold"]').count(), 0);
    await page.locator('#cc-energy-box').fill('5');
    await page.keyboard.press('Tab');
    assert.match(await text(page, '[data-warning="threshold"]'), /Telescope Array \(1\.2 km\) from 10¹⁹ eV to 45°/);
    await page.locator('#cc-preset-ta').click();
    await page.locator('#cc-theta-box').fill('55');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('[data-warning="threshold"]').count(), 1);
    await page.locator('#cc-preset-gcos').click();
    assert.equal(await page.locator('[data-warning="threshold"]').count(), 0);
    await page.waitForFunction(() => /split its area over at least 2 sites/.test(document.querySelector('#cc-map-note').textContent));
  });

  await record('the address restores the state', async (open) => {
    const page = await open('?cc1=60000&cc2=1&cc3=60&cc4=1e19');
    const all = () => Promise.all(['#cc-area-box', '#cc-years-box', '#cc-theta-box', '#cc-energy-box'].map((id) => value(page, id)));
    assert.deepEqual(await all(), ['60000', '1', '60', '10']);
    assert.equal(await page.locator('#cc-preset-gcos').getAttribute('aria-pressed'), 'true');
    const expected = await text(page, '#cc-expected');
    await page.reload();
    await page.locator(READY).first().waitFor();
    assert.deepEqual(await all(), ['60000', '1', '60', '10']);
    assert.equal(await text(page, '#cc-expected'), expected);
    assert.equal(await query(page), 'cc1=60000&cc2=1&cc3=60&cc4=1e19');
  });

  await record('download the numbers: the rows, the sources and BibTeX', async (open) => {
    const page = await open('?cc4=5e19', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const lines = (await take('#cc-csv')).split('\r\n');
    assert.ok(lines.includes('kind,name,value,unit,as_printed,source_id,reference,quote,locator'));
    assert.ok(lines.some((l) => l.startsWith('input,Lowest energy counted,50000000000000000000,eV')));
    assert.ok(lines.some((l) => l.startsWith('output,Expected events,')));
    assert.ok(lines.some((l) => l.startsWith('published,gcos_threshold,10000000000000000000,eV,10¹⁹ eV,src:cosmic-ray-count-gcos-white-paper-2025,')));
    assert.equal(lines.filter((l) => l.startsWith('published,"events after unfolding')).length, 20);
    assert.match(await take('#cc-cite'), /Values from:[\s\S]*\[6\] /);
    assert.equal(((await take('#cc-bib')).match(/^@/gm) || []).length, 6);
  });

  await record('phone: controls big enough, nothing sticks out', async (open) => {
    const page = await open('', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const small = await page.locator('.cc-page button, .cc-page input')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id));
    assert.deepEqual(small, []);
    // The chart is drawn at the screen's width, so its text is not shrunk.
    const drawn = await page.locator('.cc-chart').evaluate((el) => [el.viewBox.baseVal.width, el.getBoundingClientRect().width]);
    assert.ok(Math.abs(drawn[0] - drawn[1]) <= 2, String(drawn));
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#cc-area').focus();
    await page.keyboard.press('ArrowRight');
    // The site's own reduced duration is 0.01 ms (atlas.css --dur): a button's border may be caught at it. 160 ms may not.
    // endTime counts the delay and every repeat, so a short animation that loops still counts as motion.
    assert.deepEqual(await page.evaluate(() => document.querySelector('.cc-page').getAnimations({ subtree: true })
      .filter((a) => a.effect.getComputedTiming().endTime > 1).map((a) => a.effect.target.id || a.effect.target.className)), []);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&cc1=1&cc4=1e20', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close();
    }
  });

  await record('save image makes a picture of the chart', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && /ground/.test(window.__hepAtlasExport?.last?.title || ''));
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.ok(fs.statSync(await download.path()).size > 15000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /201,900 events expected.*arXiv:2008\.06486/);
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="cosmic-ray-count"]').click();
    await page.locator(READY).first().waitFor();
    assert.match(await page.title(), /^How much ground/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /cosmic-ray-count|leaflet/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
