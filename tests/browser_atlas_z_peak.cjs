/* Count the neutrino families (views/z-peak.js).
     HEP_URL=http://127.0.0.1:9062 node tests/browser_atlas_z_peak.cjs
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
const ROUTE = '/atlas/view/z-peak';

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
      if (ready) await page.locator('#zp-species tbody tr').first().waitFor();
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
  const own = (search) => { const q = new URLSearchParams(search); q.delete('y'); return String(q); };
  const query = async (page) => own(await page.evaluate(() => window.location.search));
  const waitQuery = async (page, want) => {
    await page.waitForFunction((w) => { const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q) === w; }, want);
  };
  const value = (page, id) => page.locator(id).inputValue();
  const count = (page) => page.locator('#zp-n').innerText();
  const ready = (page) => page.locator('#zp-species tbody tr').first().waitFor();

  await record('the published case is what opens', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await count(page), '2.9846 \u00b1 0.0082');
    assert.equal(await page.locator('#zp-verdict').getAttribute('data-published'), 'yes');
    assert.match(await page.locator('#zp-verdict').innerText(), /prints 2\.9840 \u00b1 0\.0082.*rounding.*1\.9 standard errors below 3/);
    assert.equal(await page.locator('#zp-badge').innerText(), 'Simplified line shape: the count is computed from the peak formula, not from this drawing.');
    assert.equal(await page.locator('.zp-point').count(), 25 + 1); // and the legend's
    assert.equal(await page.locator('#zp-species tbody tr').count(), 3);
    assert.equal(await page.locator('#zp-thought').isVisible(), false);
    assert.match(await page.locator('.zp-main').innerText(), /corrected for the spread of the beam energy/);
    assert.match(await page.title(), /^Count the neutrino families/);
  });

  await record('the two corrections move the count to the published ones', async (open) => {
    const page = await open();
    await page.locator('#zp-apply-2019').click();
    assert.equal(await count(page), '2.9924 \u00b1 0.0081');
    assert.match(await page.locator('#zp-verdict').innerText(), /2\.9919 \u00b1 0\.0081/);
    await waitQuery(page, 'zp1=beam2019');
    await page.locator('#zp-apply-2020').click();
    assert.match(await count(page), /^2\.9964 /);
    assert.match(await page.locator('#zp-verdict').innerText(), /2\.9963 \u00b1 0\.0074/);
    assert.equal(await value(page, '#zp-sigma-box'), '41.4802');
    await waitQuery(page, 'zp1=bhabha2020');
  });

  await record('keyboard only: peak, ratio, species, radiation, case and back', async (open) => {
    const page = await open();
    const path = (name) => page.locator(`[data-curve="${name}"]`).getAttribute('d');
    const before = await path('predicted');
    await page.locator('#zp-sigma').focus();
    await page.keyboard.press('Home');
    assert.equal(await value(page, '#zp-sigma-box'), '40.5');
    assert.ok(Number((await count(page)).split(' ')[0]) > 3.1);
    assert.equal(await page.locator('#zp-verdict').getAttribute('data-published'), 'no');
    assert.equal(await path('predicted'), before);
    const measured = await path('measured');
    await page.locator('#zp-ratio').focus();
    await page.keyboard.press('End');
    assert.equal(await value(page, '#zp-ratio-box'), '21');
    assert.equal(await path('measured'), measured); // the ratio moves no curve
    await page.locator('#zp-nu').focus();
    await page.keyboard.press('Home');
    assert.notEqual(await path('predicted'), before);
    assert.match(await page.locator('#zp-thought').innerText(), /thought experiment.*0 light neutrino species/);
    assert.equal(await page.locator('#zp-species tbody tr').count(), 4);
    await page.locator('#zp-radiation').focus();
    await page.keyboard.press('Space');
    assert.equal(await page.locator('[data-curve="bare"]').count(), 0);
    await page.locator('#zp-case').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await value(page, '#zp-case'), 'beam2019');
    assert.equal(await value(page, '#zp-sigma-box'), '41.5'); // a case brings its own values
    assert.equal(await value(page, '#zp-nu-box'), '0');
    await waitQuery(page, 'zp1=beam2019&zp4=0');
    await page.locator('#zp-reset').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
    assert.match(await count(page), /^2\.9846 /);
  });

  await record('the address restores the state, and typing is kept in range', async (open) => {
    const page = await open('?zp1=bhabha2020&zp2=41&zp3=20.9&zp4=2.5');
    const ids = ['#zp-case', '#zp-sigma-box', '#zp-ratio-box', '#zp-nu-box'];
    assert.deepEqual(await Promise.all(ids.map((id) => value(page, id))), ['bhabha2020', '41', '20.9', '2.5']);
    await page.reload();
    await ready(page);
    assert.equal(await value(page, '#zp-nu-box'), '2.5');
    assert.equal(await query(page), 'zp1=bhabha2020&zp2=41&zp3=20.9&zp4=2.5');
    await page.locator('#zp-sigma-box').fill('99');
    await page.locator('#zp-sigma-box').blur();
    assert.equal(await value(page, '#zp-sigma-box'), '42.5');
    await waitQuery(page, 'zp1=bhabha2020&zp2=42.5&zp3=20.9&zp4=2.5');
    const bad = await open('?zp1=nothing&zp2=abc&zp4=900');
    assert.deepEqual(await Promise.all(ids.map((id) => value(bad, id))), ['lep2006', '41.54', '20.767', '6']);
  });

  await record('download the numbers: the rows, the sources and BibTeX', async (open) => {
    const page = await open('?zp2=41.6', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#zp-csv');
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('kind,name,value,unit,source_id,reference,quote,locator'));
    assert.ok(lines.some((l) => l.startsWith('input,peak hadronic cross-section,41.6,nb')));
    assert.ok(lines.some((l) => l.startsWith('output,number of light neutrino species,2.97')));
    assert.equal(lines.filter((l) => /^published,"?OPAL /.test(l)).length, 50);
    assert.equal(lines.filter((l) => l.startsWith('curve,')).length, 5 * 71);
    assert.equal(lines.filter((l) => /^curve,.*no photon radiation/.test(l)).length, 71);
    assert.match(csv, /published,Z mass,91\.1875,GeV,src:lep-arxiv-precision-electroweak-2006,.*arXiv:hep-ex\/0509008/);
    const cite = await take('#zp-cite');
    const bib = await take('#zp-bib');
    const n = (bib.match(/^@/gm) || []).length;
    assert.ok(n >= 4);
    assert.match(cite, new RegExp(`Values from:[\\s\\S]*\\[${n}\\] `));
    assert.match(bib, /hep-ex\/0509008/);
  });

  await record('phone: one column, controls big enough, nothing sticks out', async (open) => {
    const page = await open('', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const small = await page.locator('.zp-page button, .zp-page select, .zp-page input:not([type="checkbox"]), .zp-check, .zp-points summary')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id || el.className));
    assert.deepEqual(small, []);
    assert.equal(await page.locator('#zp-chart').getAttribute('viewBox'), '0 0 340 450');
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#zp-nu').focus();
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => document.querySelector('.zp-page').getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&zp4=0', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.locator('.zp-points summary').click();
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture with the simplification said on it', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'Count the neutrino families');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.match(download.suggestedFilename(), /famil|z-peak|neutrino/);
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /Simplified line shape.*2\.9846/);
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="z-peak"]').click();
    await ready(page);
    assert.match(await page.title(), /^Count the neutrino families/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /z-peak/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
