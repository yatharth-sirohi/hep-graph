/* "One sterile neutrino, three kinds of experiment" (views/sterile-consistency.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_sterile_consistency.cjs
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
const ROUTE = '/atlas/view/sterile-consistency';
const READY = '#sx-table tbody tr';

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
      const response = await page.goto(base + route + query);
      assert.equal(response.status(), 200);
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
  // The app keeps the timeline's year (`y`) in the address; this page's own keys are st1..st4.
  const query = async (page) => page.evaluate(() => { const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q); });
  const waitQuery = async (page, want) => page.waitForFunction((w) => {
    const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q) === w;
  }, want);
  const value = (page, id) => page.locator(id).inputValue();
  const excluders = (page) => page.locator('#sx-table tbody tr[data-verdict="excludes"][data-counted="yes"]')
    .evaluateAll((rows) => rows.map((r) => r.dataset.row));
  const DEFAULT_OUT = ['super-kamiokande-2014-sterile#muon', 'minos-plus-2017-sterile#muon-curve', 'nova-2026-sterile#muon', 'combined#appearance-allowed-99'];

  await record('the published case is what opens, on three panels', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await value(page, '#sx-dm2-box'), '0.559');
    assert.equal(await page.locator('#sx-verdict').getAttribute('data-published'), 'yes');
    assert.equal(await page.locator('#sx-verdict').getAttribute('data-summary'), 'excluded');
    assert.deepEqual(await excluders(page), DEFAULT_OUT);
    const said = `${await page.locator('#sx-verdict').innerText()}\n${await page.locator('#sx-more').innerText()}`;
    // The drawings answer in the same screen as the controls.
    const seen = await page.evaluate(() => [...document.querySelectorAll('.sx-svg')].every((el) => el.getBoundingClientRect().bottom <= window.innerHeight));
    assert.ok(seen, 'the three drawings are in the first screen');
    assert.match(said, /Appearance searches: none excludes it/);
    assert.match(said, /0\.559 eV².*0\.00631.*by construction.*our choice/s);
    assert.match(said, /our reading/);
    assert.match(said, /not that the data favour it/);
    assert.match(await page.locator('#sx-badge').innerText(), /^Not a joint fit\..*are not added up\.$/);
    assert.match(await page.locator('#sx-paper').innerText(), /4\.7σ/);
    assert.match(await page.locator('[data-panel="appearance"]').innerText(), /MicroBooNE/);
    assert.equal(await page.locator('.sx-panel > svg').count(), 3);
    assert.deepEqual(await page.locator('[data-you]').evaluateAll((els) => els.map((e) => Number(Number(e.dataset.x).toPrecision(3)))), [0.0396, 0.00631, 0.158]);
    // The thick lines of the muon drawing are the excluding rows of the table.
    assert.deepEqual((await page.locator('[data-panel="muon"] [data-verdict="excludes"]').evaluateAll((els) => els.map((e) => e.dataset.mark))).sort(), DEFAULT_OUT.slice(0, 3).sort());
    assert.match(await page.title(), /^One sterile neutrino/);
  });

  await record('keyboard only: the three quantities, the experiment left out, the starting points', async (open) => {
    const page = await open();
    await page.locator('#sx-um4').focus();
    await page.keyboard.press('Home');
    assert.equal(await value(page, '#sx-um4-box'), '0.0001');
    assert.equal(await page.locator('#sx-verdict').getAttribute('data-summary'), 'not excluded');
    assert.match(await page.locator('#sx-verdict h3').innerText(), /No drawn line excludes/);
    assert.equal(await page.locator('[data-you="appearance"]').getAttribute('data-beyond'), 'yes');
    await waitQuery(page, 'st2=0.0001');
    await page.locator('#sx-dm2-box').focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('6.03');
    await page.keyboard.press('Tab');
    await page.locator('#sx-ue4').focus();
    await page.keyboard.press('End');
    assert.equal(await value(page, '#sx-ue4-box'), '0.3');
    await page.locator('#sx-without').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await value(page, '#sx-without'), 'antares');
    await waitQuery(page, 'st1=0.3&st2=0.0001&st3=6.03&st4=antares');
    await page.locator('#sx-preset-global').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, 'st1=0.04&st2=0.01&st3=6.03');
    await page.locator('#sx-preset-appearance').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
    assert.deepEqual(await excluders(page), DEFAULT_OUT);
  });

  await record('leaving an experiment out changes the verdict and shows the paper row', async (open) => {
    const page = await open('?st4=minos-plus');
    assert.deepEqual(await excluders(page), ['super-kamiokande-2014-sterile#muon', 'nova-2026-sterile#muon']);
    assert.match(await page.locator('#sx-pg').innerText(), /without MINOS and MINOS\+.*4\.7 × 10⁻⁶/);
    await page.locator('#sx-without').selectOption('icecube');
    assert.match(await page.locator('#sx-pg').innerText(), /no row for DeepCore/);
    assert.doesNotMatch(await page.locator('#sx-pg').innerText(), /10⁻⁷/);
    assert.equal(await page.locator('[data-door="minos-plus"]').count(), 1);
    // The control leaves out one at a time: "leave it out" is said only when nothing is out yet.
    const one = await open('?st1=0.0001&st2=0.0065&st3=0.5');
    assert.match(await one.locator('#sx-only').innerText(), /^Only MINOS\+ stands in the way/);
    await one.locator('#sx-without').selectOption('nova');
    assert.match(await one.locator('#sx-only').innerText(), /^With NOvA left out, only MINOS\+ still excludes it/);
  });

  await record('the address restores the state, and nonsense is ignored', async (open) => {
    const page = await open('?st1=0.04&st2=0.01&st3=6.03&st4=nova');
    assert.deepEqual(await Promise.all(['#sx-ue4-box', '#sx-um4-box', '#sx-dm2-box', '#sx-without'].map((id) => value(page, id))),
      ['0.04', '0.01', '6.03', 'nova']);
    await page.reload();
    await page.locator(READY).first().waitFor();
    assert.equal(await query(page), 'st1=0.04&st2=0.01&st3=6.03&st4=nova');
    assert.deepEqual(await excluders(page), ['prospect-2024-sterile#electron', 'katrin-2025-sterile#electron']);
    const odd = await open('?st1=abc&st2=9&st4=nobody');
    assert.equal(await value(odd, '#sx-ue4-box'), '0.01');
    assert.equal(await value(odd, '#sx-um4-box'), '0.3');
    assert.equal(await value(odd, '#sx-without'), '');
  });

  await record('download the numbers: the rows, the sources and BibTeX', async (open) => {
    const page = await open('?st3=6.03', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#sx-csv');
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('section,name,value,unit,source_id,reference,quote,locator'));
    assert.ok(lines.some((l) => l.startsWith('input,mass splitting dm2_41,6.03,eV^2')));
    assert.equal(lines.filter((l) => l.startsWith('input,')).length, 4);
    assert.ok(lines.filter((l) => l.startsWith('search,')).length >= 50);
    assert.ok(lines.filter((l) => l.startsWith('published,')).length >= 40);
    assert.match(csv, /published,appearance against disappearance: excluded at,4\.7,sigma,src:ste-arxiv-dentler-2018,.*arXiv:1803\.10661/);
    assert.match(csv, /# Not a joint fit\./);
    const ids = new Set(csv.match(/src:[a-z0-9-]+/g));
    const cite = await take('#sx-cite');
    assert.equal((cite.match(/^\[\d+\] /gm) || []).length, ids.size);
    const bib = await take('#sx-bib');
    assert.equal((bib.match(/^@/gm) || []).length, ids.size);
    assert.match(bib, /eprint\s*=\s*\{1803\.10661\}/);
  });

  await record('phone: one column, controls big enough, nothing sticks out', async (open) => {
    const page = await open('', PHONE);
    await page.locator('.sx-quiet > summary').click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.sx-page *')].every((el) => el.closest('.sx-svg, thead') || el.getBoundingClientRect().right <= window.innerWidth + 0.5)));
    const small = await page.locator('.sx-page button, .sx-page select, .sx-page input, .sx-quiet > summary')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id));
    assert.deepEqual(small, []);
    const lefts = await page.locator('.sx-panel').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    assert.equal(new Set(lefts).size, 1);
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#sx-dm2').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.querySelector('.sx-page').getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&st4=nova', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.locator('.sx-quiet > summary').click();
      await page.locator('#sx-table details summary').first().click();
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture of the three panels', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title?.startsWith('One sterile'));
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.match(download.suggestedFilename(), /sterile/);
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /Your point: .*0\.559 eV².*Not a joint fit/);
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="sterile"]').click();
    await page.locator(READY).first().waitFor();
    assert.match(await page.title(), /^One sterile neutrino/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /sterile/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
