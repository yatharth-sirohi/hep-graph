/* Find a particle in real collision data (views/find-particle.js; package OPD).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_find_particle.cjs
   Uses the generated data tree. Every check waits on state, never on a number of milliseconds.
   HEP_ONLY="words" runs only the checks whose name holds them. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit, firefox } = require('playwright');

const base = process.env.HEP_URL || 'http://127.0.0.1:8790';
const engine = process.env.HEP_BROWSER || 'chromium';
const only = process.env.HEP_ONLY || '';
const axePath = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((dir) => path.join(dir, 'axe-core', 'axe.min.js')).find((file) => file && fs.existsSync(file));

const { clickMenu } = require('./browser_support/atlas_shell.cjs');

const DESKTOP = { viewport: { width: 1440, height: 900 }, acceptDownloads: true };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox', acceptDownloads: true };
const ROUTE = '/atlas/view/find-particle';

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
      page.requested = [];
      page.on('request', (request) => page.requested.push(new URL(request.url()).pathname));
      await page.goto(base + route + query);
      if (ready) await page.locator('#fd-peaks tbody tr').first().waitFor();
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
  const waitQuery = (page, key, want) => page.waitForFunction(([k, w]) => new URLSearchParams(window.location.search).get(k) === w, [key, want]);
  const number = async (page, id) => Number((await text(page, id)).replace(/,/g, ''));
  const save = async (page, selector) => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
    return { name: download.suggestedFilename(), text: fs.readFileSync(await download.path(), 'utf8') };
  };
  const rowsOf = (csv) => csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line && !line.startsWith('#'));

  await record('the published case: the record\'s events, and each peak beside the published mass', async (open) => {
    const page = await open();
    assert.equal(await number(page, '#fd-total'), 100000);
    assert.equal(await number(page, '#fd-inside'), 100000);
    assert.equal(await page.locator('#fd-peaks tbody tr').count(), 8);
    assert.match(await text(page, '#fd-headline'), /^8 of the 8 /);
    const jpsi = await text(page, '[data-peak="jpsi"]');
    assert.match(jpsi, /3\.09690/);
    assert.match(jpsi, /3\.09[23]\d* \u00b1/);
    assert.equal(await page.locator('.fd-mark').count(), 8);
    assert.equal(await page.locator('path.fd-fit').count(), 0, 'no fit drawn on the logarithmic overview');
    assert.match(await text(page, '#fd-badge'), /Real data.*not enough for a measurement/s);
    assert.match(await text(page, '#fd-blur'), /92\.6 keV.*detector\u2019s resolution, not a property of the particle/s);
    assert.match(await page.title(), /^Find a particle in real collision data/);
  });

  await record('keyboard only: choose a window, move the cuts, the address follows', async (open) => {
    const page = await open();
    await page.locator('#fd-w-jpsi').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, 'od1', '2.8');
    await waitQuery(page, 'od2', '3.4');
    assert.match(await text(page, '#fd-headline'), /^J\/\u03c8: fitted 3\.09/);
    assert.equal(await page.locator('path.fd-fit').count(), 1);
    const before = await number(page, '#fd-inside');
    await page.locator('#fd-pt').focus();
    for (let i = 0; i < 8; i += 1) await page.keyboard.press('ArrowRight');
    await waitQuery(page, 'od3', '4');
    assert.ok(await number(page, '#fd-inside') < before);
    await page.locator('#fd-eta').focus();
    await page.keyboard.press('Home');
    await waitQuery(page, 'od4', '0.4');
    await page.locator('#fd-bins').focus();
    await page.keyboard.press('ArrowRight');
    await waitQuery(page, 'od5', '61');
    await page.locator('#fd-global').focus();
    await page.keyboard.press('Space');
    await waitQuery(page, 'od6', '1');
    await page.locator('#fd-lo').fill('70');
    await page.locator('#fd-lo').press('Tab');
    await page.locator('#fd-hi').fill('110');
    await page.locator('#fd-hi').press('Tab');
    await waitQuery(page, 'od1', '70');
    await page.locator('#fd-reset').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !/od\d=/.test(window.location.search));
    assert.equal(await number(page, '#fd-inside'), 100000);
    await page.locator('[data-peak="z"] button').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, 'od1', '70');
  });

  await record('the address restores the state, and hard cuts leave only the Z', async (open) => {
    const page = await open('?od1=70&od2=110&od3=25&od4=2.1&od5=40&od6=1');
    assert.equal(await page.locator('#fd-pt').inputValue(), '25');
    assert.equal(await page.locator('#fd-eta').inputValue(), '2.1');
    assert.equal(await page.locator('#fd-bins').inputValue(), '40');
    assert.equal(await page.locator('#fd-global').isChecked(), true);
    assert.equal(await page.locator('#fd-w-z').getAttribute('aria-pressed'), 'true');
    assert.match(await text(page, '#fd-headline'), /^Z: fitted 90\./);
    assert.match(await text(page, '[data-peak="jpsi"]'), /no clear peak/);
  });

  await record('downloads: the numbers, the events, the BibTeX', async (open) => {
    const page = await open('?od1=2.8&od2=3.4&od5=60');
    const numbers = await save(page, '#fd-csv');
    assert.match(numbers.name, /^cms-dimuon.*\.csv$/);
    assert.match(numbers.text, /# Link: http\S*find-particle\S*od1=2\.8/);
    const rows = rowsOf(numbers.text);
    assert.equal(rows.filter((r) => r.startsWith('bin,')).length, 60);
    assert.equal(rows.filter((r) => r.startsWith('published,')).length, 21);
    assert.ok(rows.includes('input,"mass window, low edge",2.8,GeV,,,,chosen on this page,'));
    const events = await save(page, '#fd-events');
    const inside = await number(page, '#fd-inside');
    assert.equal(rowsOf(events.text).length, inside + 1);
    assert.match(rowsOf(events.text)[0], /^Run,Event,type1,px1/);
    const bib = await save(page, '#fd-bib');
    assert.equal(bib.text.match(/^@/gm).length, 5);
    await page.locator('.fd-bintable summary').click();
    await page.locator('#fd-bins-table tbody tr').first().waitFor();   // the rows are made when the table opens
    assert.equal(await page.locator('#fd-bins-table tbody tr').count(), 60);
  });

  await record('phone: fits 360 px and the histogram is on the first screen', async (open) => {
    const page = await open('', PHONE);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
    for (const sel of ['.fd-page', '#fd-peaks']) {
      assert.ok(await page.locator(sel).evaluate((el) => el.scrollWidth <= el.clientWidth + 1), sel);
    }
    const box = await page.locator('.fd-svg').boundingBox();
    assert.ok(box.y < 640, `figure starts at ${box.y}`);
    const wide = await page.locator('.fd-windows button').evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
    assert.deepEqual(wide, []);
  });

  await record('reduced motion: the page animates nothing', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    assert.equal(await page.locator('.fd-page').evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard&od1=8.6&od2=11.4', DESKTOP], ['?theme=projector', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close();
    }
  });

  await record('save image makes a picture of the histogram', async (open) => {
    const page = await open('?od1=2.8&od2=3.4');
    await clickMenu(page, '#export-btn');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#export-popover button').filter({ hasText: /download|save|png/i }).first().click(),
    ]);
    assert.match(download.suggestedFilename(), /find-particle/);
    assert.ok(fs.statSync(await download.path()).size > 10000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
  });

  await record('load: the events come only with this page, and stay under 2.4 MB with everything else it adds', async (open) => {
    const home = await open('', PHONE, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /find-particle|dimuon|\/events\//.test(p)), []);
    const context = home.context();
    const page = await context.newPage();
    let bytes = 0;
    const sizes = [];
    page.on('response', (response) => {
      if (!/find-particle|dimuon/.test(new URL(response.url()).pathname)) return;
      sizes.push(response.body().then((body) => { bytes += body.length; }));
    });
    await page.goto(`${base}${ROUTE}`, { timeout: 180000 });
    await page.locator('#fd-peaks tbody tr').first().waitFor({ timeout: 180000 });
    await Promise.all(sizes);
    assert.ok(bytes > 2e6 && bytes < 2.4e6, `${bytes} bytes`);
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="find-particle"]').click();
    await page.locator('#fd-peaks tbody tr').first().waitFor();
  });

  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
  if (results.some((ok) => !ok)) process.exit(1);
})();
