/* Why each neutrino experiment sits where it does (A44).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_baseline.cjs
   Uses the generated data tree. Every check waits on state. HEP_ONLY="words" runs a subset. */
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
const ROUTE = '/atlas/view/baseline';

(async () => {
  const browser = await { chromium, webkit, firefox }[engine].launch();
  const results = [];
  async function record(name, fn) {
    if (only && !name.includes(only)) return;
    const contexts = [];
    const errors = [];
    const open = async (query = '', options = DESKTOP, { route = ROUTE } = {}) => {
      const context = await browser.newContext({ acceptDownloads: true, ...options });
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(180000);
      page.setDefaultNavigationTimeout(180000);
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(base + route + query);
      await page.locator('.bl-svg .bl-point').first().waitFor();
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
  const query = (page) => page.evaluate(() => Object.fromEntries(new URLSearchParams(window.location.search)));
  const waitQuery = (page, key, want) => page.waitForFunction(([k, w]) => new URLSearchParams(window.location.search).get(k) === w, [key, want]);
  const value = (page, id) => page.locator(id).inputValue();
  const download = async (page, button) => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.click(button)]);
    return { name: file.suggestedFilename(), text: fs.readFileSync(await file.path(), 'utf8') };
  };

  await record('the published case opens first and is reproduced', async (open) => {
    const page = await open();
    assert.equal(await value(page, '#bl-exp'), 't2k');
    assert.deepEqual([await value(page, '#bl-l'), await value(page, '#bl-e'), await value(page, '#bl-dm2')], ['295', '600', '0.002513']);
    assert.match(await page.locator('#bl-published').innerText(), /600 MeV[\s\S]*598 MeV at 295 km/);
    assert.equal(await page.locator('#bl-change').innerText(), '99.6%');
    assert.equal(await page.locator('#bl-stay').innerText(), '0.4%');
    assert.match(await page.locator('#bl-maxe').innerText(), /^598 MeV/);
    assert.equal(await page.locator('.bl-point').count(), await page.locator('#bl-table tbody tr').count());
    assert.ok(await page.locator('.bl-badge').isVisible());
    assert.deepEqual(Object.keys(await query(page)).filter((key) => key.startsWith('le')), []);
    const none = await page.locator('.bl-page').innerText();
    assert.doesNotMatch(none, /\b(undefined|NaN|false|null)\b/);
  });

  await record('keyboard alone moves every control and the address restores it', async (open) => {
    const page = await open();
    await page.locator('#bl-exp').focus();
    await page.keyboard.type('JUNO');
    await page.locator('#bl-exp').evaluate((el) => el.dispatchEvent(new Event('change', { bubbles: true })));
    await waitQuery(page, 'le5', 'juno');
    assert.equal(await value(page, '#bl-l'), '52.5');
    assert.equal(await page.locator('[data-preset="solar"]').getAttribute('aria-pressed'), 'true');
    for (const id of ['#bl-l-range', '#bl-e-range', '#bl-dm2-range', '#bl-s2-range']) {
      const before = await page.locator('#bl-readout').innerText() + await value(page, '#bl-s2');
      await page.locator(id).focus();
      await page.keyboard.press(id === '#bl-s2-range' ? 'Home' : 'PageUp');
      assert.notEqual(await page.locator('#bl-readout').innerText() + await value(page, '#bl-s2'), before, id);
    }
    await page.locator('#bl-l').fill('1.5');
    await page.keyboard.press('Tab');
    await waitQuery(page, 'le2', '1.5');
    await page.locator('[data-preset="sterile"]').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, 'le1', '1');
    await waitQuery(page, 'le4', '0.1');
    const q = await query(page);
    const again = await open(`?${new URLSearchParams(q)}`);
    for (const id of ['#bl-exp', '#bl-l', '#bl-e', '#bl-dm2', '#bl-s2']) assert.equal(await value(again, id), await value(page, id), id);
    await page.locator('#bl-reset').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, 'le2', null);
    assert.equal(await value(page, '#bl-l'), '52.5');
  });

  await record('the table picks an experiment and the reasons for the rest are listed', async (open) => {
    const page = await open();
    await page.locator('#bl-table button[data-exp="dune"]').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, 'le5', 'dune');
    assert.match(await page.locator('#bl-why-head').innerText(), /DUNE/);
    assert.ok(await page.locator('.bl-why a[href*="/view/beam-section/"]').count());
    await page.locator('#bl-rest summary').click();
    assert.match(await page.locator('#bl-rest').innerText(), /from many distances[\s\S]*Super-Kamiokande/);
  });

  await record('an experiment outside the bands says where it stands', async (open) => {
    const page = await open('?le5=essnusb');
    assert.match(await page.locator('#bl-tests').innerText(), /2\.81 times[\s\S]*second maximum/);
    assert.match(await page.locator('#bl-words').innerText(), /located at the second oscillation maximum/);
  });

  await record('the downloads hold the inputs, results, published values and sources', async (open) => {
    const page = await open('?le5=daya-bay&le3=4');
    const csv = await download(page, '#bl-csv');
    assert.equal(csv.name, 'neutrino-baselines.csv');
    assert.match(csv.text, /section,item,quantity,value,unit,source_id,reference,locator,quote/);
    assert.match(csv.text, /your input,,distance,1\.648,km/);
    assert.match(csv.text, /your input,,neutrino energy,4,MeV/);
    assert.match(csv.text, /computed,,chance of change,/);
    assert.match(csv.text, /published,Daya Bay,distance \(detector\),1648,m,src:daya-bay-discovery-2012,arXiv:1203\.1669/);
    assert.match(csv.text, /published,T2K,energy \(peak\),600,MeV/);
    const bib = await download(page, '#bl-bib');
    assert.match(bib.text, /@\w+\{daya-bay-discovery-2012,[\s\S]*1203\.1669/);
  });

  await record('a phone shows the page without sideways scrolling, and Save image works', async (open) => {
    const page = await open('', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 360));
    assert.ok(await page.locator('.view-host').evaluate((el) => el.scrollWidth <= el.clientWidth));
    const desktop = await open();
    await clickMenu(desktop, '#export-btn');
    await desktop.getByRole('dialog').waitFor();
  });

  await record('the neutrino mixing plot links here', async (open) => {
    const page = await open();
    await page.goto(`${base}/atlas/view/plot/neutrino-mixing`);
    await page.locator('a[href="/atlas/view/baseline"]').first().click();
    await page.locator('#bl-exp').waitFor();
  });

  await record('an experiment panel links here, opening on that experiment', async (open) => {
    const page = await open();
    await page.goto(`${base}/atlas/experiment/juno`);
    await page.locator('.baseline-link a').click();
    await page.locator('.bl-svg .bl-point').first().waitFor();
    assert.equal(await value(page, '#bl-exp'), 'juno');
    assert.equal((await query(page)).le5, 'juno');
  });

  await record('axe finds nothing, in both themes and at both sizes', async (open) => {
    assert.ok(axePath, 'axe-core on NODE_PATH');
    for (const [q, options] of [['', DESKTOP], ['?theme=projector', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document)).violations
        .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target).join(' | ')}`));
      assert.deepEqual(found, []);
    }
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
