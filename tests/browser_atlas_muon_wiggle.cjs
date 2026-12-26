/* The muon g-2 storage ring (views/muon-wiggle.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_muon_wiggle.cjs
   Uses the generated data tree. Every check waits on state, never on a number of milliseconds.
   HEP_ONLY="words" runs only the checks whose name holds them; HEP_SHOTS=<dir> takes pictures. */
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
const ROUTE = '/atlas/view/muon-wiggle';
// Every sourced value of the data file carries one quote.
const quoted = fs.readFileSync(path.join(__dirname, '..', 'data', 'atlas', 'models', 'muon-wiggle.json'), 'utf8').match(/"quote":/g).length;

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
      if (ready) await page.locator('#mw-runs tbody tr').first().waitFor();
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
  const reading = (page, what) => page.locator(`[data-value="${what}"]`).innerText();
  const bar = (page, what) => page.locator(`[data-bar="${what}"] strong`).innerText();
  const warns = (page) => page.locator('[data-warn]').evaluateAll((els) => els.map((el) => el.dataset.warn));
  // The app keeps the timeline's year (`y`) in the address; this page's own keys are mw1..mw5.
  const own = (search) => { const q = new URLSearchParams(search); q.delete('y'); return String(q); };
  const query = async (page) => own(await page.evaluate(() => window.location.search));
  const waitQuery = (page, want) => page.waitForFunction((w) => {
    const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q) === w;
  }, want);
  const value = (page, id) => page.locator(id).inputValue();
  const BOXES = ['#mw-field-box', '#mw-momentum-box', '#mw-positrons-box', '#mw-anomaly-box', '#mw-ring'];

  await record('the published Run-1 case is what opens', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await page.locator('#mw-verdict').getAttribute('data-published'), 'run1');
    assert.match(await page.locator('#mw-verdict').innerText(), /445 ppb.*published 434 ppb.*228\.873 kHz.*229 081\.23/);
    assert.equal(await reading(page, 'radius'), '7.118 m');
    assert.equal(await page.locator('#mw-asymmetry').innerText(), 'A\u00a0=\u00a00.4, P\u00a0=\u00a00.95');
    assert.equal(await reading(page, 'precision'), '445 ppb');
    assert.equal(await bar(page, 'shift'), '455 ppb lower');
    assert.deepEqual(await warns(page), []);
    assert.equal(await page.locator('#mw-runs tbody tr').count(), 4);
    assert.equal(await page.locator('.mw-hist').getAttribute('data-bins'), '671');
    assert.equal(await page.locator('#mw-badge').isVisible(), true);
    assert.match(await page.locator('#mw-badge').innerText(), /Made-up data/);
    assert.match(await page.title(), /^The muon g-2 storage ring/);
  });

  await record('keyboard only: the five controls, the buttons, and where the formulas stop', async (open) => {
    const page = await open();
    await page.locator('#mw-momentum').focus();
    await page.keyboard.press('Home');
    assert.equal(await value(page, '#mw-momentum-box'), '0.1');
    assert.equal(await bar(page, 'shift'), 'formula has stopped holding');
    assert.deepEqual(await warns(page), ['electric', 'wiggles', 'boost', 'beam']);
    await page.locator('#mw-field').focus();
    await page.keyboard.press('Home');
    assert.equal(await value(page, '#mw-field-box'), '0.5');
    await page.locator('#mw-anomaly').focus();
    await page.keyboard.press('Home');
    assert.equal(await value(page, '#mw-anomaly-box'), '0.5');
    assert.equal(await reading(page, 'precision'), 'formula does not hold here');
    assert.equal(await bar(page, 'stat'), 'formula does not hold here');
    await page.locator('#mw-ring').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await value(page, '#mw-ring'), 'none');
    assert.equal(await bar(page, 'shift'), 'none: no electric field');
    // The other ring brings its own asymmetry and polarisation, and the page says so.
    assert.equal(await page.locator('#mw-asymmetry').innerText(), 'A\u00a0=\u00a00.42, P\u00a0=\u00a00.5');
    await page.locator('#mw-positrons').focus();
    await page.keyboard.press('End');
    assert.equal(await value(page, '#mw-positrons-box'), '1000000000000');
    await waitQuery(page, 'mw1=0.5&mw2=0.1&mw3=1000000000000&mw4=0.5&mw5=none');
    await page.locator('#mw-run1').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
    await page.locator('#mw-jparc').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, 'mw1=3&mw2=0.3&mw3=570000000000&mw5=none');
    assert.equal(await page.locator('#mw-verdict').getAttribute('data-published'), 'jparc');
    assert.match(await page.locator('#mw-verdict').innerText(), /453 ppb.*450 ppb/);
    await page.locator('#mw-magic').focus();
    await page.keyboard.press('Enter');
    assert.match(await value(page, '#mw-momentum-box'), /^3\.0\d+$/);
    // The magic momentum is mc/√a: with a = 2 × 10⁻³ it is 0.10566/√0.002 = 2.363 GeV/c.
    await page.locator('#mw-anomaly').focus();
    await page.keyboard.press('End');
    assert.equal(await page.locator('#mw-magic-value').innerText(), '2.363');
    await page.locator('#mw-magic').focus();
    await page.keyboard.press('Enter');
    assert.match(await value(page, '#mw-momentum-box'), /^2\.36\d+$/);
    await page.locator('#mw-bins summary').focus();
    await page.keyboard.press('Enter');
    await page.locator('#mw-bin-table tbody tr').first().waitFor();
    assert.equal(String(await page.locator('#mw-bin-table tbody tr').count()), await page.locator('.mw-hist').getAttribute('data-bins'));
  });

  await record('the address restores the state', async (open) => {
    const page = await open('?mw1=1.4513&mw2=2.5&mw3=1000000&mw4=1.5&mw5=none');
    const got = () => Promise.all(BOXES.map((id) => value(page, id)));
    assert.deepEqual(await got(), ['1.4513', '2.5', '1000000', '1.5', 'none']);
    await page.reload();
    await page.locator('#mw-runs tbody tr').first().waitFor();
    assert.deepEqual(await got(), ['1.4513', '2.5', '1000000', '1.5', 'none']);
    assert.equal(await query(page), 'mw1=1.4513&mw2=2.5&mw3=1000000&mw4=1.5&mw5=none');
    for (const [typed, kept] of [['1.2345678', '1.2346'], ['99', '3']]) {
      await page.locator('#mw-field-box').fill(typed);
      await page.locator('#mw-field-box').blur();
      await waitQuery(page, `mw1=${kept}&mw2=2.5&mw3=1000000&mw4=1.5&mw5=none`);
      assert.equal(await value(page, '#mw-field-box'), kept);
    }
  });

  await record('download the numbers: the rows, the sources and BibTeX', async (open) => {
    const page = await open('?mw2=3', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#mw-csv');
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('kind,name,value,unit,source_id,reference,quote,locator'));
    assert.ok(lines.some((l) => l.startsWith('input,Muon momentum,3,GeV/c')));
    assert.ok(lines.some((l) => l.startsWith('output,Statistical precision,')));
    assert.equal(lines.filter((l) => l.startsWith('published,')).length, quoted);
    assert.match(csv, /published,runs\.run1\.statistical,4\.34\d*e-7,,src:muons-arxiv-2308-06230,.*arXiv:2308\.06230.*from 434 ppb/);
    assert.equal(lines.filter((l) => l.startsWith('made-up count,')).length, 671);
    assert.equal(lines.filter((l) => l.startsWith('formula count,')).length, 671);
    const cites = await take('#mw-cite');
    const n = (cites.match(/^\[\d+\] /gm) || []).length;
    assert.ok(n >= 8, `${n} sources`);
    const bib = await take('#mw-bib');
    assert.equal((bib.match(/^@/gm) || []).length, n);
    assert.match(bib, /eprint\s*=\s*\{2104\.03281\}/);
  });

  await record('phone: one column, controls big enough, nothing sticks out', async (open) => {
    const page = await open('', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const small = await page.locator('.mw-page button, .mw-page select, .mw-page input, .mw-page summary')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id));
    assert.deepEqual(small, []);
    const wide = await page.locator('.mw-page svg, .mw-page table')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5).length);
    assert.equal(wide, 0);
    // The histogram is drawn at the width it has, so its labels keep their size.
    const [drawn, shown] = await page.locator('.mw-hist').evaluate((el) => [el.viewBox.baseVal.width, el.getBoundingClientRect().width]);
    assert.ok(Math.abs(drawn - shown) < 3, `${drawn} ${shown}`);
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#mw-momentum').focus();
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => document.querySelector('.mw-page').getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&mw2=0.1', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture of the ring and the histogram', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'The muon g-2 storage ring');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (shots) await download.saveAs(path.join(shots, 'save-image.png'));
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /histogram is made up/);
  });

  await record('the list of things to do leads here, and the links lead on', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="muon-wiggle"]').click();
    await page.locator('#mw-runs tbody tr').first().waitFor();
    assert.match(await page.title(), /^The muon g-2 storage ring/);
    await page.locator('a[href="/atlas/view/plot/muon-g-2/precision"]').click();
    await page.waitForFunction(() => window.location.pathname === '/atlas/view/plot/muon-g-2/precision');
    await page.goBack();
    await page.locator('#mw-runs tbody tr').first().waitFor();
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /wiggle/.test(p)), []);
  });

  if (shots) {
    await record('pictures', async (open) => {
      for (const [name, query2, options] of [['desk', '', DESKTOP], ['phone', '', PHONE],
        ['projector-1920', '?theme=projector', { viewport: { width: 1920, height: 1080 } }],
        ['desk-ends', '?mw1=0.5&mw2=0.1&mw4=0.5', DESKTOP]]) {
        const page = await open(query2, options);
        await page.screenshot({ path: path.join(shots, `${name}.png`) });
        // The view scrolls inside its own box: make the window tall to see all of it.
        const height = await page.locator('.mw-page').evaluate((el) => Math.ceil(el.scrollHeight) + 400);
        await page.setViewportSize({ width: options.viewport.width, height: Math.min(height, 5000) });
        await page.screenshot({ path: path.join(shots, `${name}-whole.png`) });
        await page.context().close();
      }
    });
  }

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
