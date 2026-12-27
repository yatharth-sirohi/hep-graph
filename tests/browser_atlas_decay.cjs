/* The decay checker, /atlas/view/decay-check (package DEC). Not a 3D page.
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_decay.cjs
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
const ROUTE = '/atlas/view/decay-check';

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
      if (ready) await page.locator('.dk-svg polyline, #dk-verdict').first().waitFor();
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
  const query = (page, key) => page.evaluate((k) => new URLSearchParams(window.location.search).get(k), key);
  const waitQuery = (page, key, want) => page.waitForFunction(([k, w]) => new URLSearchParams(window.location.search).get(k) === w, [key, want]);
  const broken = (page) => page.locator('#dk-laws tbody tr[data-ok="false"]').evaluateAll((rows) => rows.map((r) => r.dataset.law));
  const metres = (page) => page.locator('#dk-length').evaluate((el) => Number(el.dataset.metres));

  await record('the page opens on the published kaon', async (open) => {
    const page = await open();
    assert.match(await text(page, '#dk-verdict'), /allowed/);
    assert.deepEqual(await broken(page), []);
    assert.ok(Math.abs(await metres(page) - 0.006) < 0.0002);
    assert.match(await text(page, '#dk-length'), /^5\.93 mm$/);
    assert.match(await text(page, '#dk-flight-note'), /0\.6 cm/);
    assert.match(await text(page, '#dk-star'), /206 MeV\/c/);
    assert.match(await text(page, '#dk-listed'), /69\.20.*206 MeV\/c/);
    assert.match(await text(page, '#dk-values'), /arXiv:1002\.2572/);
    assert.ok(await page.locator('#dk-sources a').count() >= 2);
  });

  await record('keyboard: choose a decay, add a product, move the momentum, and the address keeps it', async (open) => {
    const page = await open();
    await page.locator('#dk-parent').focus();
    await page.keyboard.type('Proton');
    await page.keyboard.press('Tab');
    await waitQuery(page, 'dk1', 'p');
    assert.match(await text(page, '#dk-verdict'), /forbidden.*baryon number/);
    await page.locator('#dk-product-0').focus();
    await page.keyboard.type('Positron');
    await page.locator('#dk-product-1').focus();
    await page.keyboard.type('Neutral pion');
    await waitQuery(page, 'dk2', 'e+,pi0');
    assert.deepEqual(await broken(page), ['baryon', 'le']);
    assert.ok(await page.locator('#dk-notes a[href="/atlas/view/plot/proton-decay"]').count());
    await page.locator('#dk-add').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'dk-product-2');
    await waitQuery(page, 'dk2', 'e+,pi0,gamma');
    await page.locator('#dk-remove-2').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, 'dk2', 'e+,pi0');
    await page.locator('#dk-case-kaon').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, 'dk1', 'ks');
    const before = await metres(page);
    await page.locator('#dk-p').focus();
    for (let i = 0; i < 20; i += 1) await page.keyboard.press('ArrowRight');
    assert.ok(await metres(page) > 5 * before);
    await page.locator('#dk-p-number').fill('0');
    await page.keyboard.press('Tab');
    await waitQuery(page, 'dk3', '0');
    assert.equal(await metres(page), 0);
    await page.locator('#dk-d').focus();
    await page.keyboard.press('End');
    await waitQuery(page, 'dk4', '10000000000000');
  });

  await record('the address restores the state, and Back-style updates move the page', async (open) => {
    const page = await open('?dk1=mu-&dk2=e-,gamma&dk3=2&dk4=100');
    assert.equal(await page.inputValue('#dk-parent'), 'mu-');
    assert.equal(await page.inputValue('#dk-product-1'), 'gamma');
    assert.equal(await page.inputValue('#dk-p-number'), '2');
    assert.equal(await page.inputValue('#dk-d-number'), '100');
    assert.deepEqual(await broken(page), ['le', 'lmu']);
    assert.match(await text(page, '#dk-listed'), /not seen/);
    const bad = await open('?dk1=nothing&dk2=junk&dk3=-4&dk4=abc');
    assert.equal(await bad.inputValue('#dk-parent'), 'ks');
    const plus = await open(`?dk1=pi%2B&dk2=${encodeURIComponent('mu+,nu-mu')}&dk3=0`);
    assert.equal(await plus.inputValue('#dk-parent'), 'pi+');
    assert.match(await text(plus, '#dk-star'), /29\.8 MeV\/c/);
  });

  await record('a touch phone: nothing is wider than the screen, targets are big enough', async (open) => {
    const page = await open('', PHONE);
    await page.locator('#dk-case-neutron').tap();
    await waitQuery(page, 'dk1', 'n');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const small = await page.locator('.dk-page button, .dk-page select, .dk-page input').evaluateAll((els) => els
      .map((el) => [el.id, el.getBoundingClientRect().height]).filter(([, height]) => height < 43.5));
    assert.deepEqual(small, []);
    const wide = await page.locator('.dk-page').evaluate((el) => el.scrollWidth - el.clientWidth);
    assert.ok(wide <= 0, `the page overflows by ${wide}`);
  });

  await record('download: the CSV and BibTeX hold the inputs and the sources', async (open) => {
    const page = await open('?dk3=1', { ...DESKTOP, acceptDownloads: true });
    const save = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.click(id)]);
      return [download.suggestedFilename(), fs.readFileSync(await download.path(), 'utf8')];
    };
    const [name, csv] = await save('#dk-csv');
    assert.match(name, /^decay-check-.*\.csv$/);
    assert.match(csv, /input,momentum of the parent,1,GeV\/c/);
    assert.match(csv, /output,verdict,/);
    assert.match(csv, /published,mass of Short-lived neutral kaon,497\.611,MeV\/c\^2,src:decay-check-pdg-2026-mesons,/);
    assert.ok(csv.split('\n').filter((line) => line.startsWith('published,')).length >= 10);
    const [bibName, bib] = await save('#dk-bib');
    assert.match(bibName, /\.bib$/);
    assert.match(bib, /@misc\{decay-check-pdg-2026-mesons/);
    assert.match(bib, /eprint = \{1002\.2572\}/);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&dk1=p&dk2=e%2B,pi0', DESKTOP], ['', PHONE]]) {
      const page = await open(q, { ...options, reducedMotion: 'reduce' });
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close();
    }
  });

  await record('save image makes a picture of the curve', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#export-panel button, [role="dialog"] button').filter({ hasText: /download|save|png/i }).first().click(),
    ]);
    assert.match(download.suggestedFilename(), /decay/);
    assert.ok(fs.statSync(await download.path()).size > 10000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="decay"]').click();
    await page.locator('#dk-verdict').waitFor();
    assert.match(await page.title(), /^Can this decay happen/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /decay-check/.test(p)), []);
    const page = await open();
    assert.ok(page.requested.some((p) => p.endsWith('/models/decay-check.json')));
    assert.deepEqual(page.requested.filter((p) => /three/.test(p)), []);
  });

  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
  if (results.some((ok) => !ok)) process.exit(1);
})();
