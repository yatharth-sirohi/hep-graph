/* From a half-life limit to a neutrino mass (views/half-life-to-mass.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_half_life.cjs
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
const ROUTE = '/atlas/view/half-life-to-mass';
const READY = '#hm-table tbody tr';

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
      if (ready) await page.locator(READY).first().waitFor();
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
  // The app keeps the timeline's year (`y`) in the address; this page's own keys are hm1..hm4.
  const query = (page) => page.evaluate(() => { const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q); });
  const waitQuery = (page, want) => page.waitForFunction((w) => {
    const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q) === w;
  }, want);
  const value = (page, id) => page.locator(id).inputValue();
  const text = (page, id) => page.locator(id).innerText();

  await record('the published case is what opens', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await page.locator('#hm-verdict').getAttribute('data-published'), 'kamland_zen');
    assert.match(await text(page, '#hm-verdict'), /28\.3\u2013121 meV.*16 values of 13.*28\u2013122 meV/);
    assert.equal(await text(page, '#hm-mass'), '28.3 meV');
    assert.equal(await page.locator('#hm-table tbody tr').count(), 16);
    assert.equal(await page.locator('[data-limit]').count(), 6); // five published limits and yours
    assert.equal(await page.locator('#hm-by-calculation tbody tr').count(), 13);
    assert.equal(await page.locator('#hm-ga-note').isVisible(), false);
    assert.equal(await page.locator('#hm-weak').isVisible(), false);
    assert.match(await page.title(), /^From a half-life limit to a neutrino mass/);
  });

  await record('keyboard only: isotope, half-life, matrix element, gA, lightest mass and back', async (open) => {
    const page = await open();
    await page.locator('#hm-isotope').focus();
    await page.keyboard.press('Home');
    assert.equal(await value(page, '#hm-isotope'), 'ge76');
    assert.equal(await value(page, '#hm-life-box'), '1.8e+26');
    assert.equal(await page.locator('#hm-verdict').getAttribute('data-published'), 'gerda');
    await page.locator('#hm-life-box').focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('1e27');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('#hm-verdict').getAttribute('data-published'), 'legend_200_plan');
    await page.locator('#hm-life').focus();
    await page.keyboard.press('Home');
    assert.equal(await value(page, '#hm-life-box'), '1e+24');
    assert.equal(await page.locator('#hm-weak').isVisible(), true);
    assert.equal(await page.locator('#hm-verdict').getAttribute('data-published'), 'no');
    await page.locator('#hm-nme').focus();
    await page.keyboard.press('Home');
    assert.equal(await value(page, '#hm-nme'), 'menendez-2018');
    await page.locator('#hm-ga').focus();
    await page.keyboard.press('Home');
    assert.equal(await value(page, '#hm-ga'), '0.6');
    assert.equal(await page.locator('#hm-ga-note').isVisible(), true);
    await page.locator('#hm-light').focus();
    await page.keyboard.press('End');
    await waitQuery(page, 'hm1=ge76_1e%2B24&hm2=menendez-2018&hm3=0.6&hm4=1000');
    await page.locator('#hm-reset').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
    assert.equal(await page.locator('#hm-verdict').getAttribute('data-published'), 'kamland_zen');
  });

  await record('sliders: an arrow key moves every step, and the published limit is one of them', async (open) => {
    const page = await open();
    const press = async (id, key, times) => {
      await page.locator(id).focus();
      const seen = [Number(await value(page, id))];
      for (let i = 0; i < times; i += 1) { await page.keyboard.press(key); seen.push(Number(await value(page, id))); }
      return seen.map((v) => v - seen[0]);
    };
    assert.deepEqual(await press('#hm-life', 'ArrowLeft', 2), [0, -1, -2]);
    assert.deepEqual(await press('#hm-life', 'ArrowRight', 2), [0, 1, 2]);
    assert.equal(await value(page, '#hm-life-box'), '3.8e+26');
    assert.equal(await page.locator('#hm-verdict').getAttribute('data-published'), 'kamland_zen');
    await page.locator('#hm-life').press('Home');
    assert.deepEqual(await press('#hm-life', 'ArrowRight', 5), [0, 1, 2, 3, 4, 5]);
    await page.locator('#hm-light').press('Home');
    assert.deepEqual(await press('#hm-light', 'ArrowRight', 5), [0, 1, 2, 3, 4, 5]);
  });

  await record('a typed number beyond its range: the box shows the value in use', async (open) => {
    const page = await open();
    await page.locator('#hm-life-box').fill('1e35');
    await page.locator('#hm-life-box').press('Enter');
    assert.equal(await value(page, '#hm-life-box'), '1e+29');
    await page.locator('#hm-nme').selectOption('typed');
    await page.locator('#hm-nme-box').fill('20');
    await page.locator('#hm-nme-box').press('Enter');
    assert.equal(await value(page, '#hm-nme-box'), '8');
    await page.locator('#hm-nme-box').fill('');
    await page.locator('#hm-nme-box').press('Tab');
    assert.equal(await value(page, '#hm-nme-box'), '8');
  });

  await record('each dot is the chosen calculation for that isotope: the same number as in the table', async (open) => {
    for (const [q, key] of [['', 'vaquero-2013'], ['?hm1=te130_1e28&hm2=song-2017&hm3=1', 'song-2017']]) {
      const page = await open(q);
      const cells = await page.locator(`#hm-by-calculation tr[data-row="${key}"] td`).allInnerTexts();
      const dots = await page.locator('[data-dot]:not([data-dot="yours"])').evaluateAll((els) => els.map((el) => el.dataset.mass));
      assert.deepEqual(dots, cells.slice(0, 5));
      if (!q) assert.equal(dots[0], '87.5'); // GERDA, M = 5.55: by hand
      assert.equal(await page.locator('[data-dot="yours"]').getAttribute('data-mass'), (await text(page, '#hm-mass')).replace(' meV', ''));
    }
    const page = await open('?hm2=2'); // a typed number says nothing about other nuclei
    assert.deepEqual(await page.locator('[data-dot]').evaluateAll((els) => els.map((el) => el.dataset.dot)), ['yours']);
  });

  await record('a typed matrix element', async (open) => {
    const page = await open();
    await page.locator('#hm-nme').selectOption('typed');
    await page.locator('#hm-nme-box').fill('2');
    await page.locator('#hm-nme-box').blur();
    await waitQuery(page, 'hm2=2');
    assert.equal(await text(page, '#hm-mass'), '67.4 meV'); // 28.26 x 4.77 / 2
    assert.equal(await value(page, '#hm-nme'), 'typed');
  });

  await record('the address restores the state', async (open) => {
    const q = 'hm1=ge76_2e%2B26&hm2=fang-2018.2&hm3=1&hm4=25';
    const page = await open(`?${q}`);
    const read = () => Promise.all(['#hm-isotope', '#hm-life-box', '#hm-nme', '#hm-ga'].map((id) => value(page, id)));
    assert.deepEqual(await read(), ['ge76', '2e+26', 'fang-2018.2', '1']);
    await page.reload();
    await page.locator(READY).first().waitFor();
    assert.deepEqual(await read(), ['ge76', '2e+26', 'fang-2018.2', '1']);
    assert.equal(await query(page), q);
  });

  await record('download the numbers: the rows, the sources and BibTeX', async (open) => {
    const page = await open('?hm4=25', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#hm-csv');
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('kind,name,value,unit,source_id,reference,quote,locator'));
    assert.ok(lines.some((l) => l.startsWith('input,lightest neutrino mass,25,meV')));
    assert.ok(lines.some((l) => l.startsWith('output,"effective mass, upper limit",28.')));
    assert.ok(lines.filter((l) => l.startsWith('published,')).length >= 80);
    assert.match(csv, /published,electron mass,0\.510999,MeV,src:dbd-nist-electron-mass,/);
    assert.match(csv, /arXiv:2406\.11438/);
    const cite = await take('#hm-cite');
    const count = (cite.match(/^\[\d+\] /gm) || []).length;
    assert.ok(count >= 8);
    const bib = await take('#hm-bib');
    assert.equal((bib.match(/^@/gm) || []).length, count);
    assert.doesNotMatch(bib, /null|undefined/); // a source without a date gets no year
  });

  await record('phone: one column, controls big enough, nothing sticks out', async (open) => {
    const page = await open('', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const small = await page.locator('.hm-page button, .hm-page select, .hm-page input')
      .evaluateAll((els) => els.filter((el) => el.offsetParent && el.getBoundingClientRect().height < 43.5).map((el) => el.id));
    assert.deepEqual(small, []);
    const lefts = await page.locator('.hm-figure').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    assert.equal(new Set(lefts).size, 1);
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#hm-life').focus();
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => document.querySelector('.hm-page').getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&hm3=1', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture of the two drawings', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'From a half-life limit to a neutrino mass');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.match(download.suggestedFilename(), /half-life/);
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /effective mass below 28\.3 meV/);
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="half-life-to-mass"]').click();
    await page.locator(READY).first().waitFor();
    assert.match(await page.title(), /^From a half-life limit/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /half-life/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
