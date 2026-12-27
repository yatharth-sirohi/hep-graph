/* Near and far detectors (views/near-far.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_near_far.cjs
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
const ROUTE = '/atlas/view/near-far';

const settled = (page) => page.locator('.nf-page[data-settled="yes"]').waitFor();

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
      if (ready) await settled(page);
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
  // The app keeps the timeline's year (`y`) in the address; this page's own keys are nf1..nf6.
  const query = (page) => page.evaluate(() => { const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q); });
  const waitQuery = (page, want) => page.waitForFunction((w) => {
    const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q) === w;
  }, want);
  const text = (page, sel) => page.locator(sel).innerText();
  const value = (page, sel) => page.locator(sel).inputValue();
  const compare = async (page, which) => Number(await text(page, `[data-compare="${which}"]`));

  await record('the published case is what opens, beside the paper', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await page.locator('#nf-result').getAttribute('data-published'), 'yes');
    assert.equal(await page.locator('#nf-mode').getAttribute('data-mode'), 'data');
    assert.equal(await text(page, '#nf-value'), '0.093 \u00b1 0.016 (stat) \u00b1 0.0053 (syst)');
    const paper = await page.locator('#nf-paper tbody tr').allInnerTexts();
    assert.match(paper[0], /0\.093\s+0\.092/);
    assert.match(paper[5], /5\.3 \u03c3\s+5\.2 \u03c3/);
    assert.equal(await page.locator('#nf-table tbody tr').count(), 6);
    assert.equal(await page.locator('.nf-svg').count(), 4);
    assert.match(await text(page, '#nf-badge'), /rate only/);
    assert.match(await page.title(), /^Measure theta-13/);
    assert.ok(await compare(page, 'off') > 2 * await compare(page, 'on'));
  });

  await record('keyboard only: the switch, days, uncertainties, the oscillation and back', async (open) => {
    const page = await open();
    await page.locator('#nf-near').focus();
    await page.keyboard.press('Space');
    await waitQuery(page, 'nf6=0');
    await settled(page);
    assert.match(await text(page, '#nf-result'), /Near detectors off.*No central value/s);
    assert.equal(await page.locator('#nf-table tr[data-used="no"]').count(), 3);
    assert.equal(await page.locator('[data-figure="survival"] circle[data-used="no"]').count(), 2);
    assert.equal(await page.locator('[data-figure="chi"] .nf-marker').count(), 0);
    assert.equal(await text(page, '[data-panel="ratio"] h3'), 'Far over expected');
    await page.keyboard.press('Space');
    await waitQuery(page, '');
    // One press of an arrow on the days slider always leaves the published day in the end.
    await page.locator('#nf-days').focus();
    await page.keyboard.press('End');
    await waitQuery(page, 'nf3=3000');
    assert.equal(await page.locator('#nf-mode').getAttribute('data-mode'), 'projection');
    assert.match(await text(page, '#nf-mode'), /Projection.*not data/);
    await page.keyboard.press('Home');
    await waitQuery(page, 'nf3=1');
    for (let i = 0; i < 120; i += 1) await page.keyboard.press('ArrowRight');
    assert.ok(Number(await value(page, '#nf-days-box')) > 1, 'the slider moves off one day');
    await page.locator('#nf-days-box').fill('300');
    await page.locator('#nf-days-box').press('Tab');
    await waitQuery(page, 'nf3=300');
    // Out of range, with Enter: the box shows the day in use, not what was typed.
    await page.locator('#nf-days-box').fill('99999');
    await page.locator('#nf-days-box').press('Enter');
    await waitQuery(page, 'nf3=3000');
    assert.equal(await value(page, '#nf-days-box'), '3000');
    await page.locator('#nf-days-box').fill('300');
    await page.locator('#nf-days-box').press('Enter');
    await waitQuery(page, 'nf3=300');
    for (const [id, key] of [['#nf-flux', 'End'], ['#nf-det', 'End'], ['#nf-s2', 'End'], ['#nf-dm2', 'Home']]) {
      await page.locator(id).focus();
      await page.keyboard.press(key);
    }
    await waitQuery(page, 'nf1=0.2&nf2=1&nf3=300&nf4=5&nf5=2');
    await settled(page);
    await page.locator('#nf-reset').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
    await settled(page);
    assert.equal(await value(page, '#nf-days-box'), '55');
    assert.equal(await page.locator('#nf-result').getAttribute('data-published'), 'yes');
    // A small mass splitting on the real counts puts the best fit beyond the slider: the page says so.
    await page.locator('#nf-dm2').focus();
    await page.keyboard.press('Home');
    await waitQuery(page, 'nf2=1');
    await settled(page);
    assert.match(await text(page, '#nf-warnings'), /above the slider/);
    // With the near detectors off as well, no central value is given away there either.
    await page.locator('#nf-near').focus();
    await page.keyboard.press('Space');
    await waitQuery(page, 'nf2=1&nf6=0');
    await settled(page);
    assert.equal(await text(page, '#nf-warnings'), '');
  });

  await record('the address restores the state, and a bad one is put right', async (open) => {
    const page = await open('?nf1=0.05&nf3=200&nf4=1.5&nf6=0');
    assert.deepEqual(await Promise.all(['#nf-s2', '#nf-dm2', '#nf-days-box', '#nf-flux', '#nf-det'].map((id) => value(page, id))),
      ['0.05', '2.32', '200', '1.5', '0.2']);
    assert.equal(await page.locator('#nf-near').isChecked(), false);
    await page.reload();
    await settled(page);
    assert.equal(await query(page), 'nf1=0.05&nf3=200&nf4=1.5&nf6=0');
    const bad = await open('?nf1=9&nf2=x&nf3=99999');
    assert.deepEqual(await Promise.all(['#nf-s2', '#nf-dm2', '#nf-days-box'].map((id) => value(bad, id))), ['0.2', '2.32', '3000']);
    const none = await open('?nf1=0&nf2=1&nf3=1&nf4=0&nf5=0'); // the fit lands a hair below zero: no minus sign
    assert.match(await text(none, '#nf-value'), /^0\.000 /);
  });

  await record('download the numbers: the rows, the sources and BibTeX', async (open) => {
    const page = await open('?nf1=0.1', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const lines = (await take('#nf-csv')).split('\r\n');
    assert.ok(lines.includes('section,name,value,unit,error,stat,syst,note,source_id,reference,locator,quote'));
    assert.ok(lines.some((l) => l.startsWith('input,sin2_2theta13,0.1,')));
    assert.ok(lines.some((l) => l.startsWith('output,best_sin2_2theta13,0.092')));
    assert.equal(lines.filter((l) => l.startsWith('detector,')).length, 36);
    assert.equal(lines.filter((l) => l.startsWith('days,')).length, 27);
    assert.equal(lines.filter((l) => l.startsWith('distance,')).length, 81);
    assert.equal(lines.filter((l) => l.startsWith('curve,')).length, 101);
    assert.ok(lines.filter((l) => l.startsWith('published,')).length >= 90);
    assert.ok(lines.some((l) => /^published,published_sin2,0\.092,.*src:daya-bay-discovery-2012,.*1203\.1669/.test(l)));
    assert.match(await take('#nf-cite'), /Values from:[\s\S]*\[5\] /);
    const bib = await take('#nf-bib');
    assert.ok((bib.match(/^@/gm) || []).length >= 5);
    assert.match(bib, /1203\.1669/);
  });

  await record('phone: controls big enough, nothing sticks out', async (open) => {
    const page = await open('', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const wide = await page.locator('.nf-page > *, .nf-panel, .nf-table').evaluateAll((els) => els
      .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5).map((el) => el.id || el.className));
    assert.deepEqual(wide, []);
    const small = await page.locator('.nf-page button, .nf-page input')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id));
    assert.deepEqual(small, []);
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#nf-s2').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.querySelector('.nf-page').getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&nf6=0&nf3=900', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture of the four drawings', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && /theta|\u03b8/.test(window.__hepAtlasExport?.last?.title || ''));
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.match(download.suggestedFilename(), /near/);
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /2012 counts \(55 days\).*rate only/);
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="near-far"]').click();
    await settled(page);
    assert.match(await page.title(), /^Measure theta-13/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /near-far/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
