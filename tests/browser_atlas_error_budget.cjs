/* What the plus-or-minus is made of (/atlas/view/error-budget/<slug>).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_error_budget.cjs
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
const ROUTE = '/atlas/view/error-budget/higgs-mass';

(async () => {
  const browser = await { chromium, webkit, firefox }[engine].launch();
  const results = [];
  async function record(name, fn) {
    if (only && !name.includes(only)) return;
    const contexts = [];
    const errors = [];
    const open = async (query = '', options = DESKTOP, route = ROUTE) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(180000);
      page.setDefaultNavigationTimeout(180000);
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(base + route + query);
      await page.locator('.eb-history').waitFor();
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
  const param = (page, key) => page.evaluate((k) => new URLSearchParams(window.location.search).get(k), key);
  const download = async (page, selector) => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
    return { name: file.suggestedFilename(), text: fs.readFileSync(await file.path(), 'utf8') };
  };

  await record('the page opens on the published case', async (open) => {
    const page = await open();
    assert.equal(await text(page, '#eb-published'), '125.11 ± 0.09 (stat.) ± 0.06 (syst.) GeV; total ± 0.11');
    assert.equal(await text(page, '#eb-out-total'), '± 0.108 GeV');
    assert.equal(await page.locator('#eb-badge').isVisible(), false);
    for (const key of ['eb1', 'eb2', 'eb3', 'eb4']) assert.equal(await param(page, key), null);
    assert.match(await text(page, '#eb-named'), /Largest systematic source/);
    assert.match(await text(page, '#eb-assumes'), /only the statistical part changes/);
  });

  await record('keyboard only: more data and no systematic, and the address keeps it', async (open) => {
    const page = await open();
    await page.focus('#eb-data');
    for (let i = 0; i < 12; i += 1) await page.keyboard.press('ArrowRight'); // 10^0.6 = 3.98
    assert.equal(await param(page, 'eb2'), '3.98');
    assert.equal(await text(page, '#eb-out-stat'), '± 0.0451 GeV');
    assert.equal(await text(page, '#eb-out-floor'), '± 0.06 GeV');
    assert.equal(await page.locator('#eb-badge').isVisible(), true);
    await page.focus('#eb-syst');
    await page.keyboard.press('Home');
    assert.equal(await text(page, '#eb-out-total'), '± 0.0451 GeV');
    await page.focus('#eb-apart');
    await page.keyboard.press('Space');
    assert.equal(await param(page, 'eb4'), 'total');
    assert.equal(await page.locator('.eb-bars rect.eb-bar').count(), 1);
    const again = await open(await page.evaluate(() => window.location.search));
    assert.equal(await text(again, '#eb-out-total'), '± 0.0451 GeV');
    assert.equal(await again.locator('#eb-apart').isChecked(), false);
    await again.focus('#eb-reset');
    await again.keyboard.press('Enter');
    for (const key of ['eb1', 'eb2', 'eb3', 'eb4']) assert.equal(await param(again, key), null);
  });

  await record('a result with no split keeps its bar whole and says why', async (open) => {
    const page = await open('?eb1=lhc-tevatron-2023-w-mass.mw', DESKTOP, '/atlas/view/error-budget/w-mass');
    assert.equal(await page.locator('#eb-data').isDisabled(), true);
    assert.equal(await page.locator('.eb-bars rect.eb-bar').count(), 1);
    assert.match(await text(page, '#eb-reading'), /gives no split/);
    await page.selectOption('#eb-result', 'cms-2024-w-mass.mw');
    assert.match(await text(page, '#eb-chosen'), /Where the paper prints the parts/);
    assert.equal(await param(page, 'eb1'), 'cms-2024-w-mass.mw');
    assert.equal(await page.locator('#eb-data').isDisabled(), false);
    const words = await open('?eb1=double-chooz-2019-mixing.theta13', DESKTOP, '/atlas/view/error-budget/theta13');
    assert.match(await text(words, '#eb-remark'), /the statistical precision is 0\.005/);
    assert.doesNotMatch(await text(words, '#eb-reading'), /gives no split/);
  });

  await record('the three sets, and the plot pages lead here', async (open) => {
    for (const [slug, value] of [['w-mass', /^80366\.5 ± 9\.8/], ['theta13', /^0\.0841 ± 0\.0027/]]) {
      const page = await open('', DESKTOP, `/atlas/view/error-budget/${slug}`);
      assert.match(await text(page, '#eb-published'), value);
    }
    const page = await open('', DESKTOP, '/atlas/view/error-budget/w-mass');
    await page.goto(`${base}/atlas/view/plot/neutrino-mixing/theta13`);
    await page.getByRole('link', { name: /Error bars apart/ }).click();
    await page.locator('.eb-history').waitFor();
    assert.match(page.url(), /view\/error-budget\/theta13(\?|$)/);
  });

  await record('the downloaded numbers: inputs, outputs, every value and its quote', async (open) => {
    const page = await open('?eb2=4');
    const csv = await download(page, '#eb-csv');
    assert.match(csv.name, /error-budget-higgs-mass.*\.csv$/);
    const lines = csv.text.replace(/^\uFEFF/, '').split('\r\n').filter((l) => l && !l.startsWith('#'));
    assert.match(lines[0], /^row,id,name/);
    assert.match(lines[1], /^input,atlas-2023-higgs-mass#mh/);
    assert.match(lines[2], /^worked out,/);
    const rows = await page.locator('.eb-table tbody tr').count();
    assert.equal(lines.filter((l) => l.startsWith('published,')).length, rows);
    assert.match(csv.text, /125\.11 \$\\pm\$ 0\.09/);
    const bib = await download(page, '#eb-bib');
    assert.match(bib.text, /2308\.04775/);
  });

  await record('the muon g-2: parts, and the papers’ own tables line by line', async (open) => {
    const route = '/atlas/view/error-budget/muon-g-2';
    const page = await open('', DESKTOP, route);
    assert.match(await text(page, '#eb-published'), /^116 592 070\.5 ± 11\.3 \(stat\.\) ± 9\.12 \(syst\.\) ± 2\.61 \(external constants\)/);
    // Nothing hangs below the page: a hidden caption must not make the document itself scroll.
    assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1), 'the document does not scroll');
    const open_ = () => page.evaluate(() => [...document.querySelectorAll('details.eb-budget[open]')].map((d) => d.id));
    assert.deepEqual(await open_(), ['eb-budget-fermilab-run456', 'eb-budget-theory-2025']);
    assert.match(await text(page, '#eb-budget-theory-2025 tbody tr:first-child'), /vacuum polarisation[\s\S]*± 61[\s\S]*97%/);
    await page.selectOption('#eb-result', 'muon-g-2-2021-g-2.amu');
    assert.ok((await open_()).includes('eb-budget-fermilab-run1'));
    const csv = await download(page, '#eb-csv');
    assert.match(csv.text, /budget line,theory-2020,/);
    await page.goto(`${base}/atlas/view/plot/muon-g-2`);
    await page.getByRole('link', { name: /Error bars apart/ }).click();
    await page.locator('.eb-history').waitFor();
    assert.match(page.url(), /view\/error-budget\/muon-g-2(\?|$)/);
  });

  await record('phone: nothing runs off the side', async (open) => {
    for (const slug of ['higgs-mass', 'w-mass', 'theta13', 'muon-g-2']) {
      const page = await open('', PHONE, `/atlas/view/error-budget/${slug}`);
      await page.evaluate(() => document.querySelectorAll('.eb details').forEach((d) => { d.open = true; }));
      const over = await page.evaluate(() => [...document.querySelectorAll('.eb *')]
        .filter((e) => !e.closest('thead') && e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => e.tagName));
      assert.deepEqual(over, []);
      await page.context().close();
    }
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [query, options] of [['', DESKTOP], ['?theme=projector', DESKTOP], ['', PHONE]]) {
      for (const slug of ['w-mass', 'muon-g-2']) {
      const page = await open(query, options, `/atlas/view/error-budget/${slug}`);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] })).violations.map((v) => `${v.id}: ${v.nodes[0].target}`));
      assert.deepEqual(found, []);
      await page.context().close();
      }
    }
  });

  await record('Save image through Menu', async (open) => {
    const page = await open();
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => window.__hepAtlasExport?.last && !document.querySelector('.export-download')?.disabled);
    const [picture] = await Promise.all([page.waitForEvent('download'), page.locator('.export-download').click()]);
    assert.ok(fs.statSync(await picture.path()).size > 10000);
  });

  await browser.close();
  if (results.includes(false)) process.exit(1);
})();
