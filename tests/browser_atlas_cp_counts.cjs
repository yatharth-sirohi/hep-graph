/* CP violation or mass ordering (views/cp-counts.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_cp_counts.cjs
   Uses the generated data tree. Every check waits on state, never on a number of milliseconds.
   HEP_ONLY="words" runs only the checks whose name holds them; HEP_SHOTS=<dir> saves screenshots. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit, firefox } = require('playwright');
const { clickMenu } = require('./browser_support/atlas_shell.cjs');

const base = process.env.HEP_URL || 'http://127.0.0.1:8790';
const engine = process.env.HEP_BROWSER || 'chromium';
const only = process.env.HEP_ONLY || '';
const shots = process.env.HEP_SHOTS || '';
const axePath = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((dir) => path.join(dir, 'axe-core', 'axe.min.js')).find((file) => file && fs.existsSync(file));

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox' };
const ROUTE = '/atlas/view/cp-counts';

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
      if (ready) await page.locator('#cp-need[data-ready="yes"]').waitFor();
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
  const shown = (page, x, what) => page.locator(`[data-panel="${x}"] [data-value="${what}"]`).innerText();
  const need = (page, who, what) => page.locator(`[data-need="${who}"] [data-what="${what}"]`).innerText();
  const own = (search) => { const q = new URLSearchParams(search); q.delete('y'); return String(q); };
  const query = async (page) => own(await page.evaluate(() => window.location.search));
  const waitQuery = (page, want) => page.waitForFunction((w) => {
    const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q) === w;
  }, want);
  const value = (page, id) => page.locator(id).inputValue();
  const ready = (page) => page.locator('#cp-need[data-ready="yes"]').waitFor();
  const you = (page, x) => page.locator(`svg[data-experiment="${x}"] .cp-you`).evaluate((c) => `${c.getAttribute('cx')},${c.getAttribute('cy')}`);

  await record('the published case is what opens', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await page.locator('#cp-verdict').getAttribute('data-published'), 't2k');
    assert.match(await page.locator('#cp-verdict').innerText(), /97\.39 and 16\.61.*96\.55 and 16\.56.*94 and 16/);
    assert.equal(await shown(page, 't2k', 'nu'), '97.4');
    assert.equal(await shown(page, 't2k', 'counted'), '94 and 16');
    assert.equal(await shown(page, 'nova', 'counted'), '82 and 33');
    assert.equal(await page.locator('svg[data-experiment] .cp-ellipse').count(), 4);
    assert.equal(await page.locator('svg[data-experiment="t2k"] .cp-paper').count(), 4);
    assert.equal(await page.locator('#cp-table tbody tr').count(), 10);
    assert.match(await page.locator('#cp-badge').innerText(), /T2K 0\.6, NOvA 1\.8 GeV.*Not a simulation of its spectrum/);
    assert.match(await page.locator('.cp-left').innerText(), /T2K quotes 4\.7% and 5\.9%/);
    assert.equal(await need(page, 'nova', 'ordering'), '0.7\u00d7');
    assert.equal(await need(page, 't2k', 'ordering'), '4.9\u00d7');
    assert.match(await page.title(), /^CP violation or mass ordering/);
    assert.doesNotMatch(await page.locator('.cp-page').innerText(), /\b(null|undefined|NaN)\b/);
    assert.match(await page.locator('#cp-check').innerText(), /within 0\.9 events in neutrino mode and 0\.6 in antineutrino/);
    assert.match(await page.locator('#cp-live').innerText(), /T2K 97\.4 and 16\.6; NOvA 108\.2 and 27\.4/);
    if (shots) await page.screenshot({ path: path.join(shots, 'desktop.png'), fullPage: true });
  });

  await record('keyboard only: every control, the published cases and back', async (open) => {
    const page = await open();
    const before = await you(page, 't2k');
    await page.locator('#cp-delta').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await value(page, '#cp-delta'), '-89');
    await page.keyboard.press('End');
    assert.equal(await value(page, '#cp-delta'), '180');
    assert.notEqual(await you(page, 't2k'), before);
    await ready(page);
    assert.equal(await need(page, 't2k', 'cp'), 'this point conserves CP');
    await page.locator('#cp-ordering').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await value(page, '#cp-ordering'), 'io');
    await page.locator('#cp-theta').focus();
    await page.keyboard.press('Home');
    await page.locator('#cp-exposure').focus();
    await page.keyboard.press('End');
    assert.equal(await shown(page, 't2k', 'counted'), 'hidden at this exposure');
    assert.equal(await page.locator('.cp-data').count() - await page.locator('.cp-legend .cp-data').count(), 0);
    assert.equal(await page.locator('svg[data-experiment] .cp-paper').count(), 0);
    assert.equal(await page.locator('#cp-table tbody tr').count(), 9);
    assert.match(await page.locator('#cp-pot').innerText(), /T2K 157\.6 \+ 130\.4; NOvA 108\.8 \+ 100/);
    await page.locator('#cp-density').focus();
    await page.keyboard.type('0');
    assert.match(await page.locator('#cp-density-words').innerText(), /No matter effect/);
    await waitQuery(page, 'cp1=180&cp2=io&cp3=0.35&cp4=8&cp5=0');
    await page.locator('#cp-own').focus();
    await page.keyboard.press('Enter');
    assert.equal(await value(page, '#cp-density'), '');
    await page.locator('#cp-preset-nova').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, 'cp1=147.6&cp3=0.57');
    assert.equal(await page.locator('#cp-verdict').getAttribute('data-published'), 'nova');
    assert.equal(await shown(page, 'nova', 'nu'), '85.8');
    assert.equal(await shown(page, 'nova', 'antinu'), '33.2');
    await page.locator('#cp-preset-t2k').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
  });

  await record('the address restores the state', async (open) => {
    const wanted = 'cp1=45.5&cp2=io&cp3=0.45&cp4=2.5&cp5=1.5';
    const page = await open(`?${wanted}`);
    const read = () => Promise.all(['#cp-delta', '#cp-ordering', '#cp-theta', '#cp-exposure', '#cp-density'].map((id) => value(page, id)));
    assert.equal((await read()).slice(1).join(), 'io,0.45,2.5,1.5');
    assert.match(await page.locator('label[for="cp-delta"] ~ output').innerText(), /45\.5/);
    // Every one of the five settings reaches the panels, the table and the separation figures.
    const model = await import(path.resolve(__dirname, '../static/atlas/js/views/cp-counts-model.js'));
    const data = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/atlas/models/cp-counts.json'), 'utf8'));
    const inputs = { delta: 45.5, ordering: 'io', sin2Theta23: 0.45, exposure: 2.5, density: 1.5 };
    const cells = await page.locator('#cp-table tr[data-row="you"] td').allInnerTexts();
    const wantedCells = ['t2k', 'nova'].flatMap((x) => { const c = model.counts(data, x, inputs); return [c.nu.toFixed(1), c.antinu.toFixed(1)]; });
    assert.deepEqual(cells, wantedCells);
    assert.deepEqual([await shown(page, 't2k', 'nu'), await shown(page, 't2k', 'antinu'), await shown(page, 'nova', 'nu'), await shown(page, 'nova', 'antinu')], wantedCells);
    const factor = model.separation(data, inputs).cp.nova;
    assert.equal(await need(page, 'nova', 'cp'), `${factor < 10 ? factor.toFixed(1) : Math.round(factor)}\u00d7`);
    const drawn = await shown(page, 't2k', 'nu');
    await page.reload();
    await ready(page);
    assert.equal(await shown(page, 't2k', 'nu'), drawn);
    assert.equal(await query(page), wanted);
    const bad = await open('?cp1=999&cp2=up&cp3=abc&cp4=-3');
    assert.equal(await value(bad, '#cp-delta'), '180');
    assert.equal(await value(bad, '#cp-ordering'), 'no');
    assert.equal(await value(bad, '#cp-theta'), '0.561');
    assert.equal(await value(bad, '#cp-exposure'), '0');
  });

  await record('download the numbers: the rows, the sources and BibTeX', async (open) => {
    const page = await open('?cp4=2', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#cp-csv');
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('kind,name,value,unit,source_id,reference,quote,locator'));
    assert.ok(lines.some((l) => l.startsWith('input,"Exposure, times the published one",2,')));
    assert.ok(lines.some((l) => l.startsWith('input,"T2K protons on target, nu",39.4,')));
    assert.ok(lines.some((l) => l.startsWith('output,"T2K expected events, nu",194.7')));
    assert.equal(lines.filter((l) => l.startsWith('published,')).length, 83);
    assert.match(csv, /published,t2k_observed_nu,94,,src:plots-t2k-2023,.*2303\.03222/);
    const cite = await take('#cp-cite');
    assert.match(cite, /Values from:[\s\S]*\[7\] /);
    assert.match(cite, /arXiv:2108\.08219/);
    const bib = await take('#cp-bib');
    assert.equal((bib.match(/^@/gm) || []).length, 7);
    assert.match(bib, /eprint\s*=\s*\{2303\.03222\}/);
  });

  await record('phone: one column, controls big enough, nothing sticks out', async (open) => {
    const page = await open('', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const wide = await page.locator('.cp-scroll, #cp-need').evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).length);
    assert.equal(wide, 0);
    const small = await page.locator('.cp-page button, .cp-page select, .cp-page input')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id));
    assert.deepEqual(small, []);
    const lefts = await page.locator('.cp-panel').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    assert.equal(new Set(lefts).size, 1);
    if (shots) await page.screenshot({ path: path.join(shots, 'phone.png'), fullPage: true });
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#cp-delta').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.querySelector('.cp-page').getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options, file] of [['?theme=standard', DESKTOP], ['?theme=projector&cp4=3&cp2=io', { viewport: { width: 1920, height: 1080 } }, 'projector.png'], ['', PHONE]]) {
      const page = await open(q, options);
      if (shots && file) await page.screenshot({ path: path.join(shots, file) });
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture of the two planes', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'CP violation or mass ordering?');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.match(download.suggestedFilename(), /cp/);
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (shots) await download.saveAs(path.join(shots, 'export.png'));
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /Not a simulation.*normal ordering.*Cross: counted/);
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="cp-counts"]').click();
    await ready(page);
    assert.match(await page.title(), /^CP violation or mass ordering/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /cp-counts/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
