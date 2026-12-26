/* The missing solar neutrinos, from three reactions (views/solar-neutrinos-three.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_solar_neutrinos_three.cjs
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
const ROUTE = '/atlas/view/solar-neutrinos-three';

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
      page.setDefaultTimeout(120000);
      page.setDefaultNavigationTimeout(120000);
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      page.requested = [];
      page.on('request', (request) => page.requested.push(new URL(request.url()).pathname));
      await page.goto(base + route + query);
      if (ready) await page.locator('#sn-table tbody tr').first().waitFor();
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
  // The app keeps the timeline's year (`y`) in the address; this page's own keys are so1..so3.
  const query = (page) => page.evaluate(() => { const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q); });
  const waitQuery = (page, want) => page.waitForFunction((w) => {
    const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q) === w;
  }, want);
  const value = (page, id) => page.locator(id).inputValue();
  const text = (page, id) => page.locator(id).innerText();
  const row = (page, table, key) => page.locator(`#${table} [data-row="${key}"] td`).allInnerTexts();
  const counted = (page) => Promise.all(['cc', 'es', 'nc'].map((k) => page.locator(`#sn-count-${k}`).isChecked()));

  await record('the published case is what opens', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await value(page, '#sn-total'), '5.17');
    assert.equal(await value(page, '#sn-share'), '34');
    assert.equal(await page.locator('#sn-verdict').getAttribute('data-published'), 'yes');
    assert.match(await text(page, '#sn-verdict'), /1\.77 electron type.*3\.40 mu and tau type.*1\.76 and 3\.41.*5\.6 standard deviations.*5\.3/s);
    assert.match(await text(page, '#sn-evidence'), /sends 1\.93 \(38% .*by 5\.6 standard deviations/);
    assert.match(await text(page, '#sn-yours'), /within one standard deviation of every counted/);
    assert.equal(await page.locator('#sn-table tbody tr').count(), 3);
    assert.deepEqual((await row(page, 'sn-fit', 'other')), ['3.40 \u00b1 0.61', '3.41 +0.66 \u22120.64']);
    assert.match(await text(page, '#sn-badge'), /Simplified errors/);
    assert.equal(await page.locator('.sn-svg [data-band]').count(), 3);
    assert.equal(await page.locator('.sn-svg [data-mark="best"]').count(), 1);
    assert.equal(await page.locator('#sn-2011').isVisible(), false);
    assert.match(await page.title(), /^The missing solar neutrinos/);
    // Neutral current is a line of equal total flux: it must be drawn at 45 degrees.
    const line = await page.locator('.sn-svg line.sn-mid.sn-nc').evaluate((el) => ['x1', 'y1', 'x2', 'y2'].map((a) => Number(el.getAttribute(a))));
    assert.ok(Math.abs((line[2] - line[0]) - (line[3] - line[1])) < 0.1, String(line));
  });

  await record('keyboard only: flux, share, reactions, presets and back', async (open) => {
    const page = await open();
    await page.locator('#sn-total').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await value(page, '#sn-total-box'), '5.18');
    await page.keyboard.press('End');
    assert.equal(await value(page, '#sn-total-box'), '10');
    assert.equal(await page.locator('.sn-svg').getAttribute('data-xmax'), '7');
    await page.locator('#sn-share').focus();
    await page.keyboard.press('Home');
    assert.equal(await page.locator('.sn-svg').getAttribute('data-xmax'), '10'); // the point stays on the plot
    assert.match(await text(page, '#sn-yours'), /misses charged current by .*elastic scattering by .*neutral current by/);
    await page.locator('#sn-count-es').focus();
    await page.keyboard.press('Space');
    await page.locator('#sn-count-nc').focus();
    await page.keyboard.press('Space');
    assert.match(await text(page, '#sn-evidence'), /Counting only charged current.*fits exactly.*1\.76 \(35%/);
    assert.equal(await page.locator('.sn-svg [data-mark="best"]').count(), 0);
    assert.equal((await row(page, 'sn-fit', 'other'))[0], 'not fixed by one reaction');
    await page.locator('#sn-count-cc').focus(); // the last one cannot be taken away
    await page.keyboard.press('Space');
    assert.deepEqual(await counted(page), [true, false, false]);
    await waitQuery(page, 'so1=10&so2=0&so3=cc');
    await page.locator('#sn-preset-dim').focus();
    await page.keyboard.press('Enter');
    assert.equal(await value(page, '#sn-total-box'), '1.76');
    assert.equal(await value(page, '#sn-share-box'), '100');
    assert.match(await text(page, '#sn-yours'), /within one standard deviation/);
    for (const key of ['es', 'nc']) {
      await page.locator(`#sn-count-${key}`).focus();
      await page.keyboard.press('Space');
    }
    assert.match(await text(page, '#sn-yours'), /misses elastic scattering by .*neutral current by/);
    await page.locator('#sn-preset-sno2002').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
    assert.equal(await page.locator('#sn-verdict').getAttribute('data-published'), 'yes');
  });

  await record('the address restores the state', async (open) => {
    const page = await open('?so1=6.5&so2=45.5&so3=cc.nc');
    const state = async () => [await value(page, '#sn-total'), await value(page, '#sn-share'), await counted(page)];
    assert.deepEqual(await state(), ['6.5', '45.5', [true, false, true]]);
    await page.reload();
    await page.locator('#sn-table tbody tr').first().waitFor();
    assert.deepEqual(await state(), ['6.5', '45.5', [true, false, true]]);
    assert.equal(await query(page), 'so1=6.5&so2=45.5&so3=cc.nc');
    assert.equal((await row(page, 'sn-table', 'es'))[4], 'no');
    await page.locator('#sn-total-box').fill('99');
    await page.locator('#sn-total-box').blur();
    await waitQuery(page, 'so1=10&so2=45.5&so3=cc.nc');
    // Enter keeps the focus in the box: it must still show the value the page uses.
    for (const [typed, used] of [['99', '10'], ['-3', '0'], ['', '5.17']]) {
      await page.locator('#sn-total-box').fill(typed);
      await page.keyboard.press('Enter');
      assert.equal(await value(page, '#sn-total-box'), used);
      assert.equal(await value(page, '#sn-total'), used);
    }
  });

  await record('the 2011 point carries its two caveats', async (open) => {
    const page = await open();
    await page.locator('#sn-preset-sno2011').click();
    assert.equal(await page.locator('#sn-2011').isVisible(), true);
    assert.match(await text(page, '#sn-2011'), /bands are still the 2002 measurements.*0\.317.*10 MeV.*not a share of the flux/s);
  });

  await record('download the numbers: the rows, the sources and BibTeX', async (open) => {
    const page = await open('?so1=6', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#sn-csv');
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('kind,name,value,unit,source_id,reference,quote,locator'));
    assert.ok(lines.some((l) => l.startsWith('input,total flux arriving,6,')));
    assert.ok(lines.some((l) => l.startsWith('output,electron-type flux at your point,2.04,')));
    assert.ok(lines.some((l) => /^output,mu- and tau-type flux above zero,5\.5\d*,/.test(l)));
    assert.match(csv, /published,"measured flux, neutral current",5\.09,10\^6 cm\^-2 s\^-1,src:sno-2002-nc-evidence,.*arXiv:nucl-ex\/0204008/);
    assert.ok(lines.filter((l) => l.startsWith('published,')).length >= 30);
    assert.match(await take('#sn-cite'), /Values from:[\s\S]*\[3\] /);
    const bib = await take('#sn-bib');
    assert.equal((bib.match(/^@/gm) || []).length, 3);
    assert.match(bib, /nucl-ex\/0204008/);
  });

  await record('phone: one column, controls big enough, nothing sticks out', async (open) => {
    const page = await open('', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    assert.ok(await page.locator('.sn-page').evaluate((el) => el.scrollWidth <= el.clientWidth));
    const small = await page.locator('.sn-page button, .sn-page input[type="number"], .sn-page input[type="range"], .sn-check')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id || el.textContent));
    assert.deepEqual(small, []);
    const boxes = await page.locator('.sn-figure, .sn-side').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    assert.equal(new Set(boxes).size, 1);
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#sn-total').focus();
    await page.keyboard.press('ArrowLeft');
    // The site's own reduced duration is 0.01 ms (atlas.css --dur): a button's border may be caught at it. 160 ms may not.
    assert.deepEqual(await page.evaluate(() => document.querySelector('.sn-page').getAnimations({ subtree: true })
      .filter((a) => a.effect.getTiming().duration > 1).map((a) => a.effect.target.id || a.effect.target.className)), []);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&so3=cc', DESKTOP], ['?so1=5.25&so2=31.7', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture of the plane', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'The missing solar neutrinos, from three reactions');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.match(download.suggestedFilename(), /solar/);
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /total 5\.17, 34\.0% electron type.*Simplified errors/);
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="solar-neutrinos-three"]').click();
    await page.locator('#sn-table tbody tr').first().waitFor();
    assert.match(await page.title(), /^The missing solar neutrinos/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /solar-neutrinos/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
