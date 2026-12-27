/* Combine the W mass with shared uncertainties (views/combine.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_combine.cjs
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
const ROUTE = '/atlas/view/combine/w-mass';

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
      if (ready) await page.locator('#cw-inputs tbody tr').first().waitFor();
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
  // The app keeps the timeline's year (`y`) in the address; this page's own keys are cw1..cw4.
  const own = (search) => { const q = new URLSearchParams(search); q.delete('y'); return decodeURIComponent(String(q)); };
  const query = async (page) => own(await page.evaluate(() => window.location.search));
  const waitQuery = (page, want) => page.waitForFunction((w) => {
    const q = new URLSearchParams(window.location.search); q.delete('y'); return decodeURIComponent(String(q)) === w;
  }, want);
  const text = (page, id) => page.locator(id).innerText();
  const press = async (page, id, key) => { await page.locator(id).focus(); await page.keyboard.press(key); };
  const loaded = (page) => page.locator('#cw-inputs tbody tr').first().waitFor();

  await record('the published case is what opens', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await text(page, '#cw-mean'), 'mW = 80394.7 ± 10.9 MeV');
    assert.equal(await text(page, '#cw-chi2'), '14.6 / 4');
    assert.match(await text(page, '#cw-published'), /80394\.6 ± 11\.5 MeV.*χ² 15.*0\.5 %/s);
    assert.match(await text(page, '#cw-gap'), /\+0\.1 MeV in the mass, −0\.6 MeV/);
    // Every "(see note)" in the table has its note on the page.
    assert.equal(await page.locator('#cw-sets td', { hasText: 'see note' }).count(), 2);
    assert.match(await text(page, '#cw-set-notes'), /ABMP16 row.*NNPDF3\.1 row/s);
    assert.match(await text(page, '#cw-badge'), /not the published fit/);
    assert.match(await text(page, '.cw-simplified'), /one number here.*W\+ and W−.*common model/s);
    assert.equal(await page.locator('#cw-assumption').count(), 0);
    assert.equal(await page.locator('#cw-inputs tbody tr').count(), 5);
    assert.equal(await page.locator('#cw-sets tbody tr').count(), 7);
    assert.equal(await page.locator('#cw-without tbody tr').count(), 5);
    assert.match(await page.title(), /^Combine the W mass with shared uncertainties/);
  });

  await record('keyboard only: experiments, set, correlation, scaling and back', async (open) => {
    const page = await open();
    await press(page, '#cw-x-cdf', 'Space');
    await waitQuery(page, 'cw1=d0,atlas,lhcb,lep');
    assert.equal(await text(page, '#cw-mean'), 'mW = 80369.3 ± 12.9 MeV');
    assert.match(await text(page, '#cw-abstract'), /91 % without CDF.*92 %/);
    await press(page, '#cw-set', 'ArrowDown');
    await waitQuery(page, 'cw1=d0,atlas,lhcb,lep&cw2=MMHT2014');
    await press(page, '#cw-set', 'ArrowUp');
    await press(page, '#cw-x-cdf', 'Space');
    await press(page, '#cw-assume', 'Space');
    await waitQuery(page, 'cw3=0');
    assert.match(await text(page, '#cw-assumption'), /ASSUMPTION.*not the published one/);
    assert.match(await text(page, '#cw-nopublished'), /no row for an assumed correlation/);
    await press(page, '#cw-rho', 'Home');
    await waitQuery(page, 'cw3=-0.5');
    await press(page, '#cw-rho', 'End');
    await waitQuery(page, 'cw3=1');
    await press(page, '#cw-scale', 'Space');
    await waitQuery(page, 'cw3=1&cw4=1');
    assert.match(await text(page, '#cw-scaled'), /unlikely to be right/);
    assert.match(await text(page, '.cw-what'), /error enlarged \d\.\d\d times/);
    assert.match(await text(page, '#cw-sets-caption'), /your assumed correlation; errors enlarged/);
    await press(page, '#cw-reset', 'Enter');
    await waitQuery(page, '');
    assert.equal(await text(page, '#cw-mean'), 'mW = 80394.7 ± 10.9 MeV');
    // The last ticked result cannot be unticked.
    for (const id of ['cdf', 'd0', 'atlas', 'lhcb', 'lep']) await press(page, `#cw-x-${id}`, 'Space');
    assert.equal(await page.locator('#cw-x-lep').isChecked(), true);
    assert.equal(await page.locator('#cw-assume').isDisabled(), true);
    assert.equal(await page.locator('#cw-without').isVisible(), false);
    assert.equal(await text(page, '#cw-chi2'), 'none');
  });

  await record('the address restores the state, and says when the correlation was pulled into range', async (open) => {
    const page = await open('?cw1=cdf,d0,atlas&cw2=ABMP16&cw3=-1&cw4=1');
    const state = async () => [await page.locator('#cw-set').inputValue(), await page.locator('#cw-x-lhcb').isChecked(),
      await page.locator('#cw-assume').isChecked(), await page.locator('#cw-scale').isChecked()];
    assert.deepEqual(await state(), ['ABMP16', false, true, true]);
    assert.equal(await page.locator('#cw-rho').inputValue(), '-1'); // two groups: -1 exists
    await press(page, '#cw-x-lhcb', 'Space');
    assert.match(await text(page, '#cw-rho-note'), /asked for −1\.00.*so −0\.50 is used/);
    await waitQuery(page, 'cw1=cdf,d0,atlas,lhcb&cw2=ABMP16&cw3=-1&cw4=1');
    const mean = await text(page, '#cw-mean');
    await page.reload();
    await loaded(page);
    assert.deepEqual(await state(), ['ABMP16', true, true, true]);
    assert.equal(await text(page, '#cw-mean'), mean);
  });

  await record('a row that contradicts itself shows its note', async (open) => {
    const page = await open('?cw2=ABMP16');
    assert.match(await text(page, '#cw-rownote'), /cannot both hold/);
  });

  await record('download the numbers: the rows, the sources and BibTeX', async (open) => {
    const page = await open('?cw3=0.3', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#cw-csv');
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('section,name,value,error,unit,source_id,reference,locator,quote,note'));
    assert.ok(lines.some((l) => l.startsWith('input,Correlation of PDF errors between experiments,0.3,') && l.includes('Your assumption')));
    assert.equal(lines.filter((l) => l.startsWith('weight,')).length, 5);
    assert.equal(lines.filter((l) => l.startsWith('output under each PDF set,')).length, 7);
    assert.equal(lines.filter((l) => l.startsWith('output leaving one out,')).length, 5);
    assert.match(csv, /published value,CDF \(2022\),80432,16\.1,MeV,src:plots-lhc-tevatron-2023,arXiv:2308\.09417,/);
    assert.match(await take('#cw-cite'), /not the published fit[\s\S]*\[1\] .*2308\.09417/);
    assert.match(await take('#cw-bib'), /eprint\s*=\s*\{2308\.09417\}/);
  });

  await record('phone: one column, controls big enough, nothing sticks out', async (open) => {
    const page = await open('?cw3=0.2&cw4=1', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const small = await page.locator('.cw-page button, .cw-page select, .cw-page input[type="range"], .cw-check')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id || el.textContent));
    assert.deepEqual(small, []);
    assert.equal(await page.locator('.cw-svg').getAttribute('viewBox').then((v) => v.split(' ')[2]), '340');
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await press(page, '#cw-x-cdf', 'Space');
    assert.equal(await page.evaluate(() => document.querySelector('.cw-page').getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&cw1=d0,atlas,lep&cw3=0.2&cw4=1', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture of the results', async (open) => {
    const page = await open('?cw3=0.3', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'Combine the W mass with shared uncertainties');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.match(download.suggestedFilename(), /combine/);
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /not the published fit.*ASSUMPTION: correlation 0\.30/);
  });

  await record('the list of things to do and the agreement page lead here', async (open) => {
    for (const [route, link] of [['/atlas/view/activities', 'a[data-activity="combine"]'], ['/atlas/view/agree/w-mass', 'a[href^="/atlas/view/combine/w-mass"]']]) {
      const page = await open('', DESKTOP, { route, ready: false });
      await page.locator(link).first().click();
      await loaded(page);
      assert.match(await page.title(), /^Combine the W mass/);
      await page.context().close();
    }
  });

  await record('an address with nothing behind it says so', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/combine/z-mass', ready: false });
    await page.getByText('There is no such page.').waitFor();
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /combine/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
