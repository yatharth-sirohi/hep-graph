/* Today's best, and what comes next (A46).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_frontier.cjs
   Uses the generated data tree. Every check waits on state, never on a number of milliseconds. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { clickMenu } = require('./browser_support/atlas_shell.cjs');

const base = process.env.HEP_URL || 'http://127.0.0.1:8790';
const only = process.env.HEP_ONLY || '';
const axePath = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((dir) => path.join(dir, 'axe-core', 'axe.min.js')).find((file) => file && fs.existsSync(file));
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true };

(async () => {
  const browser = await chromium.launch();
  const results = [];
  async function record(name, fn) {
    if (only && !name.includes(only)) return;
    const contexts = [];
    const errors = [];
    const open = async (query = '', options = DESKTOP) => {
      const context = await browser.newContext({ acceptDownloads: true, ...options });
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(180000);
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`${base}/atlas/view/frontier${query}`);
      await page.locator('#fr-table tbody tr').first().waitFor();
      return page;
    };
    try {
      await fn(open);
      assert.deepEqual(errors, []);
      console.log(`PASS ${name}`);
      results.push(true);
    } catch (error) {
      console.log(`FAIL ${name}\n  ${String((error && error.stack) || error).slice(0, 2000)}`);
      results.push(false);
    } finally {
      for (const context of contexts) await context.close();
    }
  }
  const text = (page, id) => page.locator(id).innerText();
  const waitQuery = (page, key, want) => page.waitForFunction(([k, w]) => new URLSearchParams(window.location.search).get(k) === w, [key, want]);

  await record('it opens on the published numbers, with goals hollow and said to be no measurements', async (open) => {
    const page = await open();
    assert.match(await text(page, '#fr-best'), /KamLAND-Zen.*3\.8×10²⁶ yr \(90% CL, 2024\)/s);
    assert.match(await text(page, '#fr-answer'), /34× to 36× beyond/);
    assert.equal(await page.locator('.fr-svg .fr-mark-goal').count(), 3);
    assert.equal(await page.locator('.fr-svg .fr-mark-best').count(), 1);
    assert.equal(await page.locator('.fr-mark-goal').first().evaluate((el) => getComputedStyle(el).fill), 'none');
    for (const words of await page.locator('.fr-is-goal').allTextContents()) assert.match(words, /goal stated in \d{4}, not a measurement/);
    assert.doesNotMatch(await page.locator('.fr-page').innerText(), /\bnull\b|undefined|NaN/);
    assert.doesNotMatch(await page.evaluate(() => window.location.search), /nx\d/);
  });

  await record('keyboard only: question, rule and exposure change the figure and the address', async (open) => {
    const page = await open();
    await page.locator('#fr-question').focus();
    await page.keyboard.press('ArrowDown'); // the next question, 76Ge
    await waitQuery(page, 'nx1', 'ge76');
    assert.match(await text(page, '#fr-best'), /GERDA/);
    await page.locator('#fr-free').focus();
    await page.keyboard.press('ArrowRight');
    await waitQuery(page, 'nx2', 'bg');
    await page.locator('#fr-k').focus();
    await page.keyboard.press('End');
    await waitQuery(page, 'nx3', '10000');
    assert.match(await text(page, '#fr-answer'), /^Illustrative rule of thumb: with 10,000× its exposure/);
    assert.equal(await page.locator('.fr-mark-scaled').count(), 1);
    await page.locator('#fr-reset').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, 'nx3', null);
    assert.equal(await page.locator('.fr-mark-scaled').count(), 0);
  });

  await record('the address restores the state, and the ends of the controls stay sensible', async (open) => {
    const page = await open('?nx1=mu-conv&nx3=100');
    assert.equal(await page.locator('#fr-question').inputValue(), 'mu-conv');
    assert.match(await text(page, '#fr-answer'), /7×10⁻¹⁵: as far as 1 of the 2 goals/);
    await page.locator('#fr-k-number').fill('-5');
    await page.locator('#fr-k-number').press('Enter');
    await waitQuery(page, 'nx3', null);
    const precision = await open('?nx1=osc-dm21');
    assert.ok(await precision.locator('#fr-free').isDisabled());
    assert.ok(await precision.locator('#fr-bg').isChecked());
    const none = await open('?nx1=osc-cp');
    assert.ok(await none.locator('.fr-figure').isHidden());
    assert.ok(await none.locator('#fr-k').isDisabled());
    assert.match(await text(none, '.fr-off'), /Hyper-Kamiokande[\s\S]*DUNE|DUNE[\s\S]*Hyper-Kamiokande/);
  });

  await record('the downloaded files hold the rows on screen with their sources', async (open) => {
    const page = await open('?nx1=xe136');
    const save = async (label) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: label }).click()]);
      return [download.suggestedFilename(), fs.readFileSync(await download.path(), 'utf8')];
    };
    const [name, csv] = await save('Download the numbers (CSV)');
    assert.equal(name, 'hep-atlas-frontier-xe136.csv');
    assert.equal(csv.split('\r\n').filter((line) => /^"?goal/.test(line)).length, await page.locator('.fr-goal-row').count());
    assert.match(csv, /today’s best \(measurement\),KamLAND-Zen/);
    assert.match(csv, /arXiv:2106\.16243/);
    const [, bib] = await save('Download BibTeX');
    assert.match(bib, /2406\.11438/);
    assert.match(bib, /2106\.16243/);
  });

  await record('a phone: no sideways scrolling, and Save image through Menu', async (open) => {
    const page = await open('?nx1=dm-40', PHONE);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
    for (const selector of ['.fr-page', '.fr-svg']) {
      assert.ok(await page.locator(selector).evaluate((el) => el.scrollWidth <= el.clientWidth + 1 || el.getBoundingClientRect().width <= 360), selector);
    }
    const desk = await open('?nx1=dm-40');
    await clickMenu(desk, '#export-btn');
    const [download] = await Promise.all([
      desk.waitForEvent('download'),
      desk.locator('#export-panel button, [role="dialog"] button').filter({ hasText: /download|save|png/i }).first().click(),
    ]);
    assert.ok(fs.statSync(await download.path()).size > 10000);
  });

  await record('accessibility: axe on both themes and the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [query, options] of [['', DESKTOP], ['?theme=projector&nx3=10', DESKTOP], ['?nx1=mu-conv', PHONE]]) {
      const page = await open(query, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        resultTypes: ['violations'] })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 4).join(', ')}`));
      assert.deepEqual(found, [], query);
    }
  });

  await record('a plot links to its question', async (open) => {
    const page = await open();
    await page.goto(`${base}/atlas/view/plot/double-beta-decay`);
    await page.getByRole('link', { name: 'Today’s best against what the next experiments aim for' }).click();
    await page.locator('#fr-table tbody tr').first().waitFor();
    assert.equal(await page.evaluate(() => `${window.location.pathname}?nx1=${new URLSearchParams(window.location.search).get('nx1')}`), '/atlas/view/frontier?nx1=xe136');
  });

  await record('a lane of Results as a story links to its question', async (open) => {
    const page = await open();
    await page.goto(`${base}/atlas/view/results-story`);
    await page.getByRole('link', { name: 'What comes next: Dark matter' }).click();
    await page.locator('#fr-table tbody tr').first().waitFor();
    assert.equal(await page.evaluate(() => `${window.location.pathname}?nx1=${new URLSearchParams(window.location.search).get('nx1')}`), '/atlas/view/frontier?nx1=dm-40');
  });

  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} passed`);
  process.exit(results.every(Boolean) ? 0 : 1);
})();
