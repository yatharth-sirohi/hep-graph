/* Do these measurements agree? (A41, TOOLS_BRIEF).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_agree.cjs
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
const ROUTE = '/atlas/view/agree/w-mass';
const CDF = 'cdf-2022-w-mass#mw';

(async () => {
  const browser = await { chromium, webkit, firefox }[engine].launch();
  const results = [];
  async function record(name, fn) {
    if (only && !name.includes(only)) return;
    const contexts = [];
    const errors = [];
    const open = async (query = '', options = DESKTOP, { route = ROUTE, ready = '.ag-mean' } = {}) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(180000);
      page.setDefaultNavigationTimeout(180000);
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(base + route + query);
      if (ready) await page.locator(ready).first().waitFor();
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
  const box = (page, id) => page.locator(`input[data-id="${id}"]`);
  const query = (page, key) => page.evaluate((k) => new URLSearchParams(window.location.search).get(k), key);
  const saved = async (page, selector) => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator(selector).click()]);
    return { name: download.suggestedFilename(), text: fs.readFileSync(await download.path(), 'utf8') };
  };

  await record('opens on the published case and reproduces it, with its source', async (open) => {
    const page = await open();
    assert.equal(await text(page, '#ag-mean'), '80370 ± 12 MeV');
    assert.match(await text(page, '#ag-published'), /80369\.2 ± 13\.3 MeV/);
    assert.equal(await page.locator('#ag-published a').getAttribute('href'), 'https://arxiv.org/abs/2308.09417');
    assert.match(await text(page, '.ag-badge'), /not a published result/);
    assert.deepEqual(await Promise.all(['ag1', 'ag2', 'ag3', 'ag4'].map((k) => query(page, k))), [null, null, null, null]);
    const higgs = await open('', DESKTOP, { route: '/atlas/view/agree/higgs-mass' });
    assert.equal(await text(higgs, '#ag-mean'), '125.11 ± 0.11 GeV');
    await higgs.locator('#ag-scale').check();
    assert.equal(await text(higgs, '#ag-mean'), '125.11 ± 0.14 GeV');
    assert.equal(await query(higgs, 'ag3'), '1');
    const muon = await open('', DESKTOP, { route: '/atlas/view/agree/muon-g-2/value' });
    assert.match(await text(muon, '#ag-mean'), /^116592071 ± 14 /);
  });

  await record('every panel draws, with everything it can be compared with', async (open) => {
    for (const panel of ['w-mass/first', 'muon-g-2/value', 'neutrino-mixing/dm2-32', 'neutrino-mixing/theta23',
      'neutrino-mixing/theta13', 'neutrino-mixing/dm2-21', 'neutrino-mixing/theta12']) {
      const page = await open('', DESKTOP, { route: `/atlas/view/agree/${panel}`, ready: '.ag-verdict, .view-error, [role="alert"]:not([hidden])' });
      assert.match(await text(page, '.ag-mean'), /±/, panel);
      for (const value of await page.locator('#ag-compare option').evaluateAll((els) => els.map((el) => el.value))) {
        await page.locator('#ag-compare').selectOption(value);
        assert.equal(await page.locator('#ag-published').count(), value === 'none' ? 0 : 1, `${panel} ${value}`);
      }
      if (panel === 'neutrino-mixing/dm2-32') {
        await page.locator('#ag-compare').selectOption('nufit-2024-mixing#dm2-32');
        assert.match(await text(page, '#ag-quantity'), /31.*near relative/);
      }
      await page.context().close();
    }
    const cdf = await open('?ag1=cdf-2022-w-mass.mw');
    assert.match(await text(cdf, '#ag-published'), /σ \(the two errors added in quadrature\)/);
  });

  await record('keyboard: CDF in and out, the shared error, the address restores it all', async (open) => {
    const page = await open();
    await box(page, CDF).focus();
    await page.keyboard.press('Space');
    assert.match(await text(page, '#ag-verdict'), /tension/);
    assert.match(await query(page, 'ag1'), /cdf-2022-w-mass\.mw/);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.id), CDF);
    await page.keyboard.press('Space');
    assert.match(await text(page, '#ag-verdict'), /agree/);
    assert.equal(await query(page, 'ag1'), null);
    await page.keyboard.press('Space');
    await page.locator('#ag-shared').focus();
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('PageUp');
    const shared = await query(page, 'ag2');
    assert.ok(Number(shared) > 0, String(shared));
    await page.locator('#ag-scale').focus();
    await page.keyboard.press('Space');
    assert.equal(await query(page, 'ag3'), '0');
    await page.locator('#ag-compare').selectOption('gfitter-2018-w-mass#mw');
    assert.equal(await query(page, 'ag4'), 'gfitter-2018-w-mass.mw');
    assert.match(await text(page, '#ag-published'), /σ \(the two errors added in quadrature\)/);
    const again = await open(new URL(page.url()).search);
    for (const id of ['#ag-mean', '#ag-chi2', '#ag-published']) assert.equal(await text(again, id), await text(page, id));
    assert.equal(await again.locator('#ag-shared-n').inputValue(), await page.locator('#ag-shared-n').inputValue());
    assert.equal(await again.locator('#ag-scale').isChecked(), false);
  });

  await record('overlapping results are refused with the reason', async (open) => {
    const page = await open();
    const before = await text(page, '#ag-mean');
    await box(page, 'tevatron-2012-w-mass#mw').click();
    assert.equal(await box(page, 'tevatron-2012-w-mass#mw').isChecked(), false);
    assert.match(await text(page, '.ag-problem[role="alert"]'), /Not added:.*overlap.*D0/);
    assert.equal(await text(page, '#ag-mean'), before);
    assert.equal(await text(page, 'tr[data-id="tevatron-2012-w-mass#mw"] .ag-pull'), '—');
    assert.match(await text(page, `tr[data-id="${CDF}"] .ag-pull`), /^\+/);
    const link = await open('?ag1=cdf-2012-w-mass.mw,cdf-2022-w-mass.mw');
    assert.match(await text(link, '.ag-problem[role="alert"]'), /left out/);
    const none = await open('?ag1=none', DESKTOP, { ready: '.ag-verdict' });
    assert.match(await text(none, '.ag-verdict'), /Nothing is ticked/);
  });

  await record('the download holds the inputs, the outputs and every published value with its source', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    const csv = await saved(page, '#ag-csv');
    assert.match(csv.name, /^agree-w-mass\.csv$/);
    const lines = csv.text.split('\r\n');
    assert.equal(lines.filter((l) => l.startsWith('"published value, ticked"')).length, 4);
    assert.equal(lines.filter((l) => l.startsWith('published value, ') || l.startsWith('"published value, compared')).length, 1);
    assert.ok(lines.some((l) => /^output,"Simple average made on this page/.test(l) && /80369\.8/.test(l)));
    assert.ok(lines.filter((l) => l.startsWith('"published value')).every((l) => /src:/.test(l) && /arXiv:/.test(l)));
    const bib = await saved(page, '#ag-bib');
    assert.match(bib.text, /2308\.09417/);
    assert.ok((bib.text.match(/^@/gm) || []).length === 5);
  });

  await record('phone: nothing runs off the side and the controls are large enough', async (open) => {
    const page = await open('', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const host = await page.locator('.view-host').evaluate((el) => [el.scrollWidth, el.clientWidth]);
    assert.ok(host[0] <= host[1], String(host));
    const small = await page.locator('.ag .ag-btn, .ag .ag-check, .ag-controls input[type="range"], .ag-controls input[type="number"], .ag-controls select, .ag-name')
      .evaluateAll((els) => els.filter((el) => el.offsetParent && el.getBoundingClientRect().height < 43.5).map((el) => el.id || el.className));
    assert.deepEqual(small, []);
    assert.equal(await page.locator('.ag-svg').getAttribute('viewBox').then((v) => v.split(' ')[2]), '340');
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close();
    }
  });

  await record('save image makes a picture of the figure', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#export-panel button, [role="dialog"] button').filter({ hasText: /download|save|png/i }).first().click(),
    ]);
    assert.ok(fs.statSync(await download.path()).size > 10000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
  });

  await record('the plot leads here, and so does the list of things to do', async (open) => {
    const plot = await open('', DESKTOP, { route: '/atlas/view/plot/w-mass', ready: '.pp-combine a' });
    await plot.locator('.pp-combine a').click();
    await plot.locator('.ag-mean').waitFor();
    assert.equal(new URL(plot.url()).pathname, ROUTE);
    const list = await open('', DESKTOP, { route: '/atlas/view/activities', ready: '[data-activity="agree"]' });
    await list.locator('[data-activity="agree"]').click();
    await list.locator('.ag-mean').waitFor();
    const precision = await open('', DESKTOP, { route: '/atlas/view/plot/muon-g-2/precision', ready: '.pp-lede' });
    assert.equal(await precision.locator('.pp-combine').count(), 0);
  });

  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} passed`);
  process.exit(results.every(Boolean) ? 0 : 1);
})();
