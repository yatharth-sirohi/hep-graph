/* "Kaon or pion? Time it" (views/time-of-flight.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_time_of_flight.cjs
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
const ROUTE = '/atlas/view/time-of-flight';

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
      if (ready) await page.locator('#tf-stats div').first().waitFor();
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
  const stat = (page, what) => page.locator(`#tf-stats [data-value="${what}"]`).innerText();
  // The app keeps the timeline's year (`y`) in the address; this page's own keys are tf1..tf4.
  const own = (search) => { const q = new URLSearchParams(search); q.delete('y'); return String(q); };
  const query = async (page) => own(await page.evaluate(() => window.location.search));
  const waitQuery = async (page, want) => {
    await page.waitForFunction((w) => { const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q) === w; }, want);
  };
  const value = (page, id) => page.locator(id).inputValue();
  const verdictState = (page) => page.locator('#tf-verdict').getAttribute('data-state');

  await record('the published case is what opens, with ALICE\u2019s limit beside it', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.match(await page.locator('#tf-verdict').innerText(), /2\.73 standard deviations, just short of 3/);
    assert.match(await page.locator('#tf-published').innerText(), /ALICE, LHC Run 2 separates pions from kaons up to 3 GeV\/c.*reaches 2\.86 GeV\/c/);
    assert.equal(await page.locator('#tf-published a').getAttribute('href'), 'https://arxiv.org/abs/1806.03825');
    assert.equal(await stat(page, 'gap'), '153 ps');
    assert.equal(await page.locator('#tf-particles tbody tr').count(), 2);
    assert.equal(await page.locator('#tf-layers tbody tr').count(), 6);
    assert.match(await page.locator('#tf-badge').innerText(), /not data/);
    assert.match(await page.locator('#tf-disagrees').innerText(), /does not reproduce/);
    assert.match(await page.title(), /^Tell a kaon from a pion/);
  });

  await record('keyboard only: momentum, path, resolution, pair, presets and back', async (open) => {
    const page = await open();
    await page.locator('#tf-momentum').focus();
    await page.keyboard.press('ArrowLeft');
    assert.equal(await value(page, '#tf-momentum-box'), '2.99');
    await page.keyboard.press('Home');
    assert.equal(await value(page, '#tf-momentum-box'), '0.2');
    assert.equal(await verdictState(page), 'curls');
    assert.match(await page.locator('#tf-warnings').innerText(), /curls up/);
    await page.keyboard.press('End');
    assert.equal(await verdictState(page), 'not');
    await page.locator('#tf-path').focus();
    await page.keyboard.press('End');
    assert.equal(await value(page, '#tf-path-box'), '15');
    await page.locator('#tf-resolution').focus();
    await page.keyboard.press('Home');
    assert.equal(await value(page, '#tf-resolution-box'), '10');
    assert.equal(await verdictState(page), 'identified');
    await page.locator('#tf-pair').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await value(page, '#tf-pair'), 'kp');
    assert.match(await page.locator('#tf-particles').innerText(), /does not decay/);
    await waitQuery(page, 'tf1=10&tf2=15&tf3=10&tf4=kp');
    await page.locator('#tf-preset-star').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#tf-preset-star').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#tf-published span').getAttribute('data-published'), 'star');
    assert.match(await page.locator('#tf-published').innerText(), /pions and kaons together from protons.*transverse momentum/);
    await page.locator('#tf-reset').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
    assert.equal(await stat(page, 'sigmas'), '2.73 standard deviations');
  });

  await record('the address restores the state, and what is typed is held in range', async (open) => {
    const page = await open('?tf1=1.6&tf2=2.2&tf3=100');
    assert.deepEqual(await Promise.all(['#tf-momentum-box', '#tf-path-box', '#tf-resolution-box', '#tf-pair'].map((id) => value(page, id))),
      ['1.6', '2.2', '100', 'pik']);
    assert.equal(await verdictState(page), 'identified');
    await page.reload();
    await page.locator('#tf-stats div').first().waitFor();
    assert.equal(await value(page, '#tf-path-box'), '2.2');
    await page.locator('#tf-momentum-box').fill('999');
    await page.locator('#tf-momentum-box').blur();
    assert.equal(await value(page, '#tf-momentum-box'), '10');
    await waitQuery(page, 'tf1=10&tf2=2.2&tf3=100');
  });

  await record('download the numbers: inputs, outputs, every published value, sources and BibTeX', async (open) => {
    const page = await open('?tf1=2', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#tf-csv');
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('kind,name,value,unit,source_id,reference,quote,locator,note'));
    assert.ok(lines.some((l) => l.startsWith('input,Momentum,2,GeV/c')));
    assert.equal(lines.filter((l) => l.startsWith('input,')).length, 4);
    assert.equal(lines.filter((l) => l.startsWith('output,')).length, 10);
    assert.equal(lines.filter((l) => l.startsWith('published,')).length, 22);
    assert.match(csv, /published,alice_resolution_run2,56,ps,src:tof-alice-run2-arxiv-2018,.*arXiv:1806\.03825.*record value of 56 ps/);
    assert.match(await take('#tf-cite'), /Values from:[\s\S]*\[7\] /);
    const bib = await take('#tf-bib');
    assert.equal((bib.match(/^@/gm) || []).length, 7);
    assert.doesNotMatch(bib, /null|undefined/); // the NIST page has no date on file
    assert.match(bib, /eprint\s*=\s*\{1806\.03825\}/);
  });

  await record('phone: one column, controls big enough, nothing sticks out', async (open) => {
    const page = await open('?tf1=0.3&tf2=15&tf3=10&tf4=kp', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const small = await page.locator('.tf-page button, .tf-page select, .tf-page input')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id));
    assert.deepEqual(small, []);
    const clipped = await page.locator('.tf-svg text').evaluateAll((els) => els.filter((el) => {
      const b = el.getBBox();
      return b.x < 0 || b.x + b.width > 400;
    }).map((el) => el.textContent));
    assert.deepEqual(clipped, []);
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#tf-momentum').focus();
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => document.querySelector('.tf-page').getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&tf1=0.2', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture of the two peaks', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'Kaon or pion? Time it');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /not data.*3 GeV\/c.*2\.73/);
  });

  await record('the list of things to do leads here, and the page leads to ALICE\u2019s layer', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="time-of-flight"]').click();
    await page.locator('#tf-stats div').first().waitFor();
    await page.locator('.tf-links a[href*="model/alice"]').click();
    await page.waitForFunction(() => window.location.pathname === '/atlas/view/model/alice'
      && new URLSearchParams(window.location.search).get('ml') === 'tof');
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /time-of-flight/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
