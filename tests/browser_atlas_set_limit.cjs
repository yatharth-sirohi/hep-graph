/* Set the proton-lifetime limit yourself (package LIM, TOOLS_BRIEF).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_set_limit.cjs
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
const ROUTE = '/atlas/view/set-limit';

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
      if (ready) await page.locator('#sl-chart .sl-pub').first().waitFor();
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
  const limit = (page) => page.locator('#sl-result').evaluate((el) => Number(el.dataset.value));
  const value = (page, id) => page.locator(id).inputValue();
  // The app keeps the timeline's year (`y`) in every address; only the page's own keys are compared.
  const own = () => `?${[...new URLSearchParams(window.location.search)].filter(([k]) => k.startsWith('lm')).map((p) => p.join('=')).join('&')}`;
  const search = (page) => page.evaluate(own);
  // (A function, not a string: the page's content security policy forbids eval.)
  const waitSearch = (page, want) => page.waitForFunction((w) => `?${[...new URLSearchParams(window.location.search)]
    .filter(([k]) => k.startsWith('lm')).map((p) => p.join('=')).join('&')}` === w, want);
  const near = (got, want, rel, what) => assert.ok(Math.abs(got / want - 1) < rel, `${what || ''}: ${got} is not near ${want}`);

  await record('the page opens on the 2020 search, reproduced, with its source one click away', async (open) => {
    const page = await open();
    assert.equal(await value(page, '#sl-case'), 'sk-2020-e-pi0');
    assert.equal(await value(page, '#sl-exposure'), '450.7');
    assert.equal(await value(page, '#sl-observed'), '0');
    near(await limit(page), 2.459e34, 0.002, 'the 2020 sum');
    near(await limit(page), 2.4e34, 0.03, 'the paper');
    assert.match(await text(page, '#sl-verdict'), /published 2\.4 × 10³⁴ years\. This one-bin sum is 2% higher: .*with no events seen, those on the efficiency/);
    assert.match(await text(page, '#sl-badge'), /^Published inputs/);
    assert.equal(await page.locator('#sl-chart .sl-pub').count(), 4);
    assert.equal(await page.locator('#sl-published tbody tr').count(), 5);
    assert.equal(await page.locator('#sl-published a[href="https://arxiv.org/abs/2010.16098"]').count(), 1);
    assert.equal(await search(page), '?');
  });

  await record('keyboard only: each control changes the limit, and the made-up words appear', async (open) => {
    const page = await open();
    const start = await limit(page);
    await page.focus('#sl-case');
    for (const id of ['sl-ten', 'sl-exposure-range', 'sl-exposure', 'sl-efficiency-range', 'sl-efficiency', 'sl-rate-range', 'sl-rate', 'sl-observed-range', 'sl-observed']) {
      await page.keyboard.press('Tab');       // "Back to the published inputs" is off until something changes
      assert.equal(await page.evaluate(() => document.activeElement.id), id);
    }
    await page.keyboard.press('Control+a');
    await page.keyboard.type('3');
    await page.keyboard.press('Enter');
    assert.ok(await limit(page) < start / 2, 'three events seen weaken the limit');
    assert.match(await text(page, '#sl-badge'), /made-up experiment/);
    assert.match(await page.locator('#sl-chart #sl-you').textContent(), /your made-up experiment/);
    await page.focus('#sl-exposure-range');
    const before = await limit(page);
    await page.keyboard.press('End');
    assert.equal(await value(page, '#sl-exposure'), '10000');
    assert.ok(await limit(page) > before * 5);
    await page.focus('#sl-efficiency-range');
    await page.keyboard.press('Home');
    assert.equal(await value(page, '#sl-efficiency'), '1');
    await page.focus('#sl-rate-range');
    await page.keyboard.press('End');
    assert.equal(await value(page, '#sl-rate'), '20');
    assert.match(await text(page, '#sl-warning'), /Far fewer events/);
    await page.focus('#sl-reset');
    await page.keyboard.press('Enter');
    near(await limit(page), start, 1e-9, 'back');
    await page.focus('#sl-observed-range');
    await page.keyboard.press('End');
    assert.match(await text(page, '#sl-warning'), /excess/);
    await page.focus('#sl-reset');
    await page.keyboard.press('Enter');
    await page.focus('#sl-ten');
    await page.keyboard.press('Enter');
    assert.equal(await value(page, '#sl-exposure'), '4507');
    near(await limit(page), 10 * start, 1e-6, 'nothing seen: ten times');
    assert.match(await text(page, '#sl-ten-words'), /Here it is 3\.\d/);
    assert.ok(await page.locator('#sl-ten').isDisabled(), 'ten times more would leave the range');
  });

  await record('the address restores the state', async (open) => {
    const page = await open('?lm1=sk-2016-mu-pi0');
    near(await limit(page), 7.814e33, 0.002, '2016 muon');
    assert.match(await text(page, '#sl-badge'), /2016/);
    await page.locator('#sl-exposure').fill('1000');
    await page.locator('#sl-exposure').press('Enter');
    await page.locator('#sl-observed').fill('4');
    await page.locator('#sl-observed').press('Enter');
    await waitSearch(page, '?lm1=sk-2016-mu-pi0&lm2=1000&lm5=4');
    const shared = await open(await search(page));
    near(await limit(shared), await limit(page), 1e-9, 'shared');
    assert.equal(await value(shared, '#sl-observed'), '4');
    await shared.locator('#sl-reset').click();
    await waitSearch(shared, '?lm1=sk-2016-mu-pi0');
  });

  await record('the downloaded numbers: inputs, outputs, every published value with its quote', async (open) => {
    const page = await open('?lm5=1', { ...DESKTOP, acceptDownloads: true });
    const get = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.click(id)]);
      return { name: download.suggestedFilename(), body: fs.readFileSync(await download.path(), 'utf8') };
    };
    const csv = await get('#sl-csv');
    assert.equal(csv.name, 'atlas-set-limit.csv');
    const lines = csv.body.trim().split('\r\n');
    assert.match(csv.body, /made-up experiment/);
    assert.match(csv.body, /# Link: http.*\/atlas\/view\/set-limit\?(y=\d+&)?lm1=sk-2020-e-pi0&lm5=1/);
    assert.ok(lines.includes('what,name,value,unit,source id,paper,where in the source,quote'));
    assert.equal(lines.filter((l) => l.startsWith('your input (made up),')).length, 1);
    assert.equal(lines.filter((l) => l.startsWith('input from Super-Kamiokande 2020,')).length, 3);
    assert.equal(lines.filter((l) => l.startsWith('computed,')).length, 8 + 4);   // and the one-bin sum of each search
    // 3 constants and the unified limit; for p -> e+ pi0: per search 1 limit, 1 background, 1 count, and its periods.
    const periodValues = (1 + 1) + (2 + 2) + 4 * (1 + 2) + 4 * (2 + 2);
    assert.equal(lines.filter((l) => l.startsWith('published,')).length, 4 + 4 * 3 + periodValues);
    for (const line of lines.filter((l) => l.startsWith('input from '))) assert.match(line, /,src:[a-z0-9-]+,/, line);
    assert.equal(lines.filter((l) => l.startsWith('method,')).length, 5);
    for (const line of lines.filter((l) => l.startsWith('published,'))) assert.match(line, /,src:[a-z0-9-]+,/, line);
    assert.match(csv.body, /90% lower limit on lifetime\/branching fraction, p → e⁺π⁰/);
    assert.match(csv.body, /2\.4 \\times 10\^\{34\}/);
    const bib = await get('#sl-bib');
    for (const id of ['hep-ex/9806014', '0903.0676', '1610.03597', '2010.16098', 'rpp2026-rev-statistics']) assert.ok(bib.body.includes(id), id);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await page.click('#sl-cite');
    await page.locator('.sl-citation, .sl-note:has-text("Citation list copied")').first().waitFor();
    const cite = await page.evaluate(async () => document.querySelector('.sl-citation')?.value || navigator.clipboard.readText());
    assert.match(cite, /arxiv\.org\/abs\/2010\.16098/);
  });

  await record('phone: nothing spills sideways and the answer comes before the controls', async (open) => {
    const page = await open('', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.sl-page *')].every((el) => el.closest('.sl-table thead')
      || el.getBoundingClientRect().right <= window.innerWidth + 1)));
    const [answer, control] = await Promise.all(['.sl-answer', '#sl-exposure'].map((s) => page.locator(s).boundingBox()));
    assert.ok(answer.y < control.y);
    await page.locator('#sl-observed').fill('2');
    await page.locator('#sl-observed').press('Enter');
    assert.match(await text(page, '#sl-badge'), /made-up/);
  });

  await record('accessibility: axe in both themes and on the phone, with reduced motion', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard&lm5=2', DESKTOP], ['?theme=projector', DESKTOP], ['?lm2=4000', PHONE]]) {
      const page = await open(q, { ...options, reducedMotion: 'reduce' });
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      assert.equal(await page.evaluate(() => document.querySelector('.sl-page').getAnimations({ subtree: true }).length), 0);
      await page.context().close();
    }
  });

  await record('save image makes a picture of the limit chart', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#export-panel button, [role="dialog"] button').filter({ hasText: /download|save|png/i }).first().click(),
    ]);
    assert.match(download.suggestedFilename(), /set-limit/);
    assert.ok(fs.statSync(await download.path()).size > 10000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
  });

  await record('the proton-decay plot and the list of things to do lead here', async (open) => {
    const plot = await open('', DESKTOP, { route: '/atlas/view/plot/proton-decay', ready: false });
    await plot.locator('.pp-own a[href*="/atlas/view/set-limit"]').click();
    await plot.locator('#sl-chart .sl-pub').first().waitFor();
    const list = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await list.locator('a[data-activity="set-limit"]').click();
    await list.locator('#sl-chart .sl-pub').first().waitFor();
    assert.match(await list.title(), /^Set the proton-lifetime limit/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /set-limit/.test(p)), []);
    const page = await open();
    assert.ok(page.requested.some((p) => p.endsWith('/models/set-limit.json')));
    assert.deepEqual(page.requested.filter((p) => /three/.test(p)), []);
  });

  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
  if (results.some((ok) => !ok)) process.exit(1);
})();
