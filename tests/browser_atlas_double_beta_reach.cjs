/* How big, how clean (views/double-beta-reach.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_double_beta_reach.cjs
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
const ROUTE = '/atlas/view/double-beta-reach';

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
      if (ready) await page.locator('#db-halflife').first().waitFor();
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
  // The app keeps the timeline's year (`y`) in the address; this page's own keys are db1..db6.
  const own = (search) => { const q = new URLSearchParams(search); q.delete('y'); q.delete('theme'); return String(q); };
  const query = async (page) => own(await page.evaluate(() => window.location.search));
  const waitQuery = async (page, want) => {
    await page.waitForFunction((w) => { const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q) === w; }, want);
  };
  const value = (page, id) => page.locator(id).inputValue();
  const text = (page, id) => page.locator(id).innerText();
  const ready = (page) => page.locator('#db-halflife').waitFor();
  const waitText = (page, id, want) => page.waitForFunction(([i, w]) => document.querySelector(i)?.textContent === w, [id, want]);
  const CONTROLS = ['#db-isotope', '#db-exposure-box', '#db-background-box', '#db-fwhm-box', '#db-efficiency-box', '#db-criterion'];

  await record('the published case is what opens', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await value(page, '#db-case'), 'gerda-2020');
    assert.deepEqual(await Promise.all(CONTROLS.map((id) => value(page, id))), ['ge76', '127.2', '0.00052', '3.284', '55.44', 'limit']);
    assert.equal(await text(page, '#db-halflife'), '1.61 \u00d7 10\u00b2\u2076 years');
    assert.equal(await text(page, '#db-mass'), '81 to 190 meV');
    assert.match(await text(page, '#db-answer'), /median 90% sensitivity: 1\.8 \u00d7 10\u00b2\u2076 yr.*11% below.*from a fit/s);
    assert.match(await page.locator('#db-answer a').getAttribute('href'), /arxiv\.org/);
    assert.match(await text(page, '#db-badge'), /Counting estimate, not the collaboration.s fit/);
    assert.equal(await text(page, '[data-value="background"]'), '0.369');
    assert.equal(await page.locator('#db-marks tbody tr').count(), 5);
    assert.match(await text(page, '#db-limits'), /GERDA, final.*1\.9 \u00d7 10\u00b2\u2076 yr, combines/s);
    assert.equal(await page.locator('#db-reach tbody tr').count(), 6);
    assert.match(await text(page, '#db-regime'), /below the turn-over.*1\.96 times the half-life/);
    assert.equal(await page.locator('#db-chart [data-mark]').count(), 5);
    assert.equal(await page.locator('#db-chart #db-you').count(), 1);
    assert.equal(await page.locator('#db-chart #db-crossover').count(), 1);
    assert.match(await page.title(), /^How big and how clean/);
  });

  await record('keyboard only: every control, the warnings, and back', async (open) => {
    const page = await open();
    const at = () => page.locator('#db-you').getAttribute('cx');
    const before = await at();
    await page.locator('#db-exposure').focus();
    await page.keyboard.press('End');
    assert.equal(await value(page, '#db-exposure-box'), '100000');
    await page.waitForFunction((x) => document.querySelector('#db-you').getAttribute('cx') !== x, before);
    assert.match(await text(page, '#db-regime'), /past the turn-over/);
    await page.locator('#db-background').focus();
    await page.keyboard.press('End');
    await page.locator('#db-fwhm').focus();
    await page.keyboard.press('End');
    await page.locator('#db-weak').waitFor();
    await page.locator('#db-wide').waitFor();
    await page.locator('#db-efficiency').focus();
    await page.keyboard.press('Home');
    assert.equal(await value(page, '#db-efficiency-box'), '10');
    await page.locator('#db-isotope').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await value(page, '#db-isotope'), 'te130');
    await page.locator('#db-criterion').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await value(page, '#db-criterion'), 'discovery');
    await waitQuery(page, 'db1=te130&db2=100000&db3=0.1&db4=300&db5=10&db6=discovery');
    assert.equal(await value(page, '#db-case'), 'own');
    await page.locator('#db-reset').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
    assert.equal(await value(page, '#db-case'), 'gerda-2020');
    await waitText(page, '#db-halflife', '1.61 \u00d7 10\u00b2\u2076 years');
    assert.equal(await page.locator('#db-weak').count(), 0);
  });

  await record('a published case can be chosen, and reproduces its figure', async (open) => {
    const page = await open();
    await page.locator('#db-case').selectOption('legend-1000');
    await waitText(page, '#db-halflife', '1.29 \u00d7 10\u00b2\u2078 years');
    assert.match(await text(page, '[data-published="l1000-discovery"]'), /1\.3 \u00d7 10\u00b2\u2078 yr.*0\.8% below/s);
    await page.locator('#db-criterion').selectOption('limit');
    await page.locator('[data-published="l1000-limit"]').waitFor();
    assert.equal(await value(page, '#db-case'), 'legend-1000');
  });

  await record('a real experiment is not told it could not be done', async (open) => {
    const page = await open();
    await page.locator('#db-case').selectOption('cuore-2024');
    await page.locator('[data-published="cuore-median"]').waitFor();
    assert.match(await text(page, '#db-answer'), /1\.6% above it\. That figure comes from a fit, not from one counting window\./);
    assert.match(await text(page, '#db-regime'), /past the turn-over.*1\.43 times the half-life/);
    assert.equal(await page.locator('#db-weak, #db-wide').count(), 0);
  });

  await record('the address restores the state, small numbers and all', async (open) => {
    const page = await open();
    await page.locator('#db-background-box').fill('0.000001234');
    await page.locator('#db-background-box').blur();
    await waitQuery(page, 'db3=1.234e-6');
    await page.reload();
    await ready(page);
    assert.equal(await value(page, '#db-background-box'), '1.234e-6');
    await page.locator('#db-background-box').fill('');
    await page.locator('#db-background-box').blur();
    assert.equal(await value(page, '#db-background-box'), '1.234e-6', 'an emptied box keeps its number');
    const other = await open('?db1=xe136&db2=1000&db3=0.001&db4=20&db5=50&db6=discovery');
    assert.deepEqual(await Promise.all(CONTROLS.map((id) => value(other, id))), ['xe136', '1000', '0.001', '20', '50', 'discovery']);
    const bad = await open('?db1=zz99&db2=9999999&db3=abc&db5=1');
    assert.deepEqual(await Promise.all(CONTROLS.map((id) => value(bad, id))), ['ge76', '100000', '0.00052', '3.284', '10', 'limit']);
  });

  await record('download the numbers: the rows, the sources and BibTeX', async (open) => {
    const page = await open('?db2=1000', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#db-csv');
    const lines = csv.split('\r\n');
    const count = (kind) => lines.filter((l) => l.startsWith(`${kind},`)).length;
    assert.ok(lines.includes('kind,name,value,unit,source_id,reference,quote,locator,note'));
    assert.ok(lines.some((l) => l.startsWith('input,Exposure,1000,kg yr')));
    assert.equal(count('input'), 6);
    assert.equal(count('output'), 11);
    assert.equal(count('curve'), 61);
    assert.ok(count('published') >= 35, String(count('published')));
    assert.match(csv, /published,"?Atlas half-life limit: Majorana[^\r]*,yr,src:/);
    assert.match(csv, /input,Signal efficiency,55\.44,%,,,,,"?as in GERDA/);
    assert.match(csv, /published,constant avogadro,[^\r]*src:icecube-pdg-constants-2026,/);
    const cited = await take('#db-cite');
    const bib = await take('#db-bib');
    const sources = (cited.match(/^\[\d+\] /gm) || []).length;
    assert.ok(sources >= 10, String(sources));
    assert.equal((bib.match(/^@/gm) || []).length, sources);
    assert.match(bib, /1705\.02996|2107\.11462/);
  });

  await record('phone: one column, controls big enough, nothing sticks out', async (open) => {
    const page = await open('', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const small = await page.locator('.db-page button, .db-page select, .db-page input')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id));
    assert.deepEqual(small, []);
    const clash = await page.evaluate(() => {
      const box = document.querySelector('.db-limit-label').getBoundingClientRect();
      return [...document.querySelectorAll('#db-chart text:not(.db-limit-label), #db-chart [data-mark]')].filter((el) => {
        const b = el.getBoundingClientRect();
        return b.left < box.right && b.right > box.left && b.top < box.bottom - 2 && b.bottom > box.top + 2;
      }).map((el) => el.textContent || el.dataset.mark);
    });
    assert.deepEqual(clash, [], 'the observed limit\u2019s words cover nothing');
    const chart = await page.locator('#db-chart').evaluate((el) => [el.getBoundingClientRect().width, el.viewBox.baseVal.width]);
    assert.ok(Math.abs(chart[0] - chart[1]) < 2, `the drawing is made at its shown size: ${chart}`);
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#db-exposure').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.querySelector('.db-page').getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&db3=0.1&db4=300', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture of the drawing', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title?.startsWith('How big, how clean'));
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /Counting estimate.*76Ge|Counting estimate.*\u2076Ge/);
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="double-beta-reach"]').click();
    await ready(page);
    assert.match(await page.title(), /^How big and how clean/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /double-beta/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
