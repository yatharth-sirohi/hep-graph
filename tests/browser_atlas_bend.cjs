/* Bend a track (views/bend.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_bend.cjs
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
const ROUTE = '/atlas/view/bend';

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
      if (ready) await page.locator('#bt-table tbody tr').first().waitFor();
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
  const cell = (page, row, what) => page.locator(`[data-panel="${row}"] [data-value="${what}"]`).innerText();
  // The app keeps the timeline's year (`y`) in the address; this page's own keys are bt1..bt5.
  const own = (search) => { const q = new URLSearchParams(search); q.delete('y'); return String(q); };
  const query = async (page) => own(await page.evaluate(() => window.location.search));
  const waitQuery = async (page, want) => {
    await page.waitForFunction((w) => { const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q) === w; }, want);
  };
  const value = (page, id) => page.locator(id).inputValue();

  await record('the published case is what opens', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await page.locator('#bt-verdict').getAttribute('data-published'), 'yes');
    assert.match(await page.locator('#bt-verdict').innerText(), /estimates 1\.3%.*1\u20132%.*inside.*best case.*2\.8%/);
    assert.equal(await cell(page, 'cms', 'bow'), '1.77 mm');
    assert.equal(await cell(page, 'cms', 'rho'), '87.7 m');
    assert.equal(await page.locator('#bt-table tbody tr').count(), 4);
    assert.match(await page.locator('[data-panel="cms"] .bt-note').textContent(), /drawn \u00d7200/);
    assert.match(await page.title(), /^Bend a track/);
  });

  await record('keyboard only: momentum, charge, layout, field, radius and back', async (open) => {
    const page = await open();
    await page.locator('#bt-pt').focus();
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowLeft');
    assert.notEqual(await value(page, '#bt-pt-box'), '100');
    await page.keyboard.press('Home');
    assert.equal(await value(page, '#bt-pt-box'), '0.2');
    assert.equal(await cell(page, 'cms', 'resolution'), 'no estimate');
    assert.equal(await page.locator('#bt-low').isVisible(), true);
    assert.match(await page.locator('#bt-low').innerText(), /Up to about 10 GeV\/c/);
    await page.locator('#bt-pt-box').focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('10');
    await page.keyboard.press('Tab');
    assert.equal(await value(page, '#bt-charge'), '1');
    await page.keyboard.press('ArrowDown');
    assert.equal(await value(page, '#bt-charge'), '-1');
    assert.match(await page.locator('[data-panel="cms"] desc').textContent(), /turning to the left/);
    await page.locator('#bt-det').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await value(page, '#bt-det'), 'atlas');
    assert.equal(await value(page, '#bt-field'), '2');
    await page.locator('#bt-field').focus();
    await page.keyboard.press('Home');
    assert.equal(await cell(page, 'yours', 'rho'), 'none (straight)');
    assert.equal(await cell(page, 'yours', 'resolution'), 'no estimate');
    await page.keyboard.press('ArrowRight');
    await page.locator('#bt-outer').focus();
    await page.keyboard.press('End');
    assert.equal(await value(page, '#bt-outer'), '4');
    await waitQuery(page, 'bt1=10&bt2=-1&bt3=atlas&bt4=0.1&bt5=4');
    await page.locator('#bt-reset').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
    assert.equal(await page.locator('#bt-verdict').getAttribute('data-published'), 'yes');
  });

  await record('the address restores the state', async (open) => {
    const page = await open('?bt1=30&bt2=-1&bt3=alice&bt4=1&bt5=2');
    assert.deepEqual(await Promise.all(['#bt-pt-box', '#bt-charge', '#bt-det', '#bt-field', '#bt-outer'].map((id) => value(page, id))),
      ['30', '-1', 'alice', '1', '2']);
    assert.equal(await page.locator('[data-panel="alice"] [data-published="thirty"]').getAttribute('data-here'), 'yes');
    await page.reload();
    await page.locator('#bt-table tbody tr').first().waitFor();
    assert.equal(await value(page, '#bt-outer'), '2');
    assert.equal(await query(page), 'bt1=30&bt2=-1&bt3=alice&bt4=1&bt5=2');
  });

  await record('what is typed is kept in range, and its address opens the same page', async (open) => {
    const page = await open();
    for (const [typed, kept] of [['12.34567', '12.346'], ['99999', '1000'], ['0', '0.2']]) {
      await page.locator('#bt-pt-box').fill(typed);
      await page.locator('#bt-pt-box').blur();
      await waitQuery(page, `bt1=${kept}`);
      await page.reload();
      await page.locator('#bt-table tbody tr').first().waitFor();
      assert.equal(await value(page, '#bt-pt-box'), kept);
    }
    // Enter leaves the focus in the box: it must still show the value the page computes with.
    await page.locator('#bt-pt-box').fill('99999');
    await page.locator('#bt-pt-box').press('Enter');
    await waitQuery(page, 'bt1=1000');
    assert.equal(await value(page, '#bt-pt-box'), '1000');
  });

  await record('download the numbers: the rows, the sources and BibTeX', async (open) => {
    const page = await open('?bt1=30', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#bt-csv');
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('kind,name,detector,value,unit,source_id,reference,quote,locator'));
    assert.ok(lines.some((l) => l.startsWith('input,transverse momentum,,30,GeV/c')));
    assert.equal(lines.filter((l) => l.startsWith('output,bow over the measured span,')).length, 4);
    assert.ok(lines.filter((l) => l.startsWith('published,')).length >= 40);
    assert.match(csv, /published,magnetic field,CMS,3\.8,T,src:cms-tracker-performance-arxiv-2014,.*arXiv:1405\.6569/);
    assert.match(await take('#bt-cite'), /Values from:[\s\S]*\[6\] /);
    const bib = await take('#bt-bib');
    assert.equal((bib.match(/^@/gm) || []).length, 6);
    assert.match(bib, /eprint\s*=\s*\{1405\.6569\}/);
  });

  await record('phone: one column, controls big enough, nothing sticks out', async (open) => {
    const page = await open('', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const small = await page.locator('.bt-page button, .bt-page select, .bt-page input')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id));
    assert.deepEqual(small, []);
    const lefts = await page.locator('.bt-panel').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    assert.equal(new Set(lefts).size, 1);
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#bt-pt').focus();
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => document.querySelector('.bt-page').getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&bt1=0.3', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture of the four trackers', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'Bend a track');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.match(download.suggestedFilename(), /bend/);
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /made-up particle of 100 GeV.*Bows drawn 200 times larger/);
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="bend"]').click();
    await page.locator('#bt-table tbody tr').first().waitFor();
    assert.match(await page.title(), /^Bend a track/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /bend/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
