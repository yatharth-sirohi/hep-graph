/* Watch a discovery grow (models.md 5.5, BUILD_PLAN correction 13).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_discovery.cjs
   Uses the generated data tree. Every check waits on state, never on a number of milliseconds.
   HEP_ONLY="words" runs only the checks whose name holds them. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit, firefox } = require('playwright');

const base = process.env.HEP_URL || 'http://127.0.0.1:8790';
const engine = process.env.HEP_BROWSER || 'chromium';
const only = process.env.HEP_ONLY || '';
const axePath = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((dir) => path.join(dir, 'axe-core', 'axe.min.js')).find((file) => file && fs.existsSync(file));

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox' };
const ROUTE = '/atlas/view/discovery/higgs';
const PAPER = 10.6; // fb^-1 behind the paper's four-lepton table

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
      if (ready) await page.locator('.dc-svg').waitFor();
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
  const text = (page, id) => page.locator(id).innerText();
  const z = (page) => page.locator('#dc-z').evaluate((el) => Number(el.dataset.z));
  const query = (page, key) => page.evaluate((k) => new URLSearchParams(window.location.search).get(k), key);
  const waitQuery = (page, key, want) => page.waitForFunction(([k, w]) => new URLSearchParams(window.location.search).get(k) === w, [key, want]);
  const counts = (page) => page.locator('.dc-bar').evaluateAll((els) => els.map((el) => Number(el.dataset.count)));
  const drag = (page, lumi) => page.locator('#dc-lumi').evaluate((el, value) => {
    el.value = String(value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, Math.round(lumi * 10));

  await record('the claim: the default run passes five only well after the 2012 amount of data', async (open) => {
    const page = await open();
    await waitQuery(page, 'ds', '1');
    assert.equal(await z(page), 0);
    assert.deepEqual((await counts(page)).reduce((a, b) => a + b, 0), 0);
    for (let tenths = 0; tenths <= PAPER * 10; tenths += 2) {
      await drag(page, tenths / 10);
      assert.ok(await z(page) < 5, `under five at ${tenths / 10}`);
    }
    await page.click('#dc-paper');
    assert.match(await text(page, '#dc-z'), /^2\.6 \u03c3/);
    assert.match(await text(page, '#dc-first'), /has not passed five/);
    let crossed = null;
    for (let lumi = 11; lumi <= 100 && crossed === null; lumi += 0.5) {
      await drag(page, lumi);
      if (await z(page) >= 5) crossed = lumi;
    }
    assert.ok(crossed > 3 * PAPER, `five is reached, at ${crossed}`);
    assert.match(await text(page, '#dc-first'), /first passed five standard deviations at 58\.0/);
    await drag(page, 57.9);
    assert.ok(await z(page) < 5);
    assert.match(await text(page, '#dc-typical'), /about 61 fb/);
    const stages = await page.locator('#dc-stages tbody tr').allInnerTexts();
    assert.equal(stages.length, 6);
  });

  await record('the made-up words are in the heading and visible without scrolling', async (open) => {
    for (const options of [DESKTOP, PHONE]) {
      const page = await open('', options);
      const label = page.locator('#view-subtitle #dc-madeup');
      assert.match(await label.innerText(), /^Made-up events.*not data/);
      const box = await label.boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height <= options.viewport.height - 100, JSON.stringify(box));
      assert.ok(await page.evaluate(() => document.querySelector('#view-host').scrollTop === 0));
      assert.match(await page.locator('.dc-svg .dc-stamp').textContent(), /MADE-UP EVENTS, run 1/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await page.context().close(); // one page at a time, as in the axe check
    }
  });

  await record('No Higgs: background only, and five never appears', async (open) => {
    const page = await open('?df=100');
    const withSignal = await counts(page);
    await page.locator('#dc-nohiggs').check();
    await waitQuery(page, 'dh', '0');
    assert.ok(await z(page) < 3);
    assert.match(await text(page, '#dc-first'), /has not passed five/);
    assert.match(await page.locator('.dc-svg .dc-stamp').textContent(), /Higgs switched off/);
    const without = await counts(page);
    without.forEach((n, i) => assert.ok(n <= withSignal[i], 'only signal events went'));
    for (const lumi of [10.6, 30, 60, 100]) {
      await drag(page, lumi);
      assert.ok(await z(page) < 5);
    }
  });

  await record('a run can be shared: the seed is in the address', async (open) => {
    const page = await open('?df=40');
    const first = await counts(page);
    await page.click('#dc-another');
    await waitQuery(page, 'ds', '2');
    const second = await counts(page);
    assert.notDeepEqual(second, first, 'chance looks different');
    await waitQuery(page, 'df', '40');
    const shared = await open(new URL(page.url()).search);
    assert.deepEqual(await counts(shared), second);
    await shared.locator('#dc-seed').fill('1');
    await shared.locator('#dc-seed').press('Enter');
    await waitQuery(shared, 'ds', '1');
    assert.deepEqual(await counts(shared), first);
  });

  await record('what the experiments reported stays apart from the toy, each with its source', async (open) => {
    const page = await open('?df=25');
    assert.match(await text(page, '#dc-real-head'), /Reported by the experiments \(real results, not this toy\)/);
    const rows = await page.locator('#dc-reported tbody tr').allInnerTexts();
    assert.equal(rows.length, 6);
    const flat = rows.map((row) => row.replace(/\s+/g, ' '));
    for (const want of [/ATLAS 2011 data .* 2\.9 /, /CMS 2011 data .* 3\.1 /, /ATLAS .*Four leptons.* 3\.6 2\.7/,
      /CMS .*Four leptons.* 3\.2 3\.8/, /ATLAS .*observation 5\.9/, /CMS .*observation 5\.0 5\.8/]) {
      assert.ok(flat.some((row) => want.test(row)), String(want));
    }
    const links = await page.locator('#dc-reported tbody a').evaluateAll((els) => els.map((el) => el.href));
    assert.equal(links.length, 6);
    assert.ok(links.every((href) => /arxiv\.org\/abs\/1207\.72(14|35)/.test(href)));
    assert.match(await page.locator('.dc-left').innerText(), /What this leaves out[\s\S]*look-elsewhere[\s\S]*Systematic/);
    assert.ok(await page.locator('.dc-left').isVisible());
  });

  await record('keyboard: play, the slider, the buttons and the box', async (open) => {
    const page = await open();
    await page.locator('#dc-play').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => Number(document.querySelector('#dc-total').textContent) > 3);
    assert.equal(await text(page, '#dc-play'), 'Pause');
    await page.keyboard.press('Enter');
    assert.equal(await text(page, '#dc-play'), 'Play');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'dc-lumi');
    await page.keyboard.press('End');
    assert.equal(await text(page, '#dc-lumi-text'), '100.0 fb\u207b\u00b9');
    await page.keyboard.press('Home');
    assert.equal(await text(page, '#dc-total'), '0');
    await page.locator('#dc-nohiggs').focus();
    await page.keyboard.press('Space');
    assert.ok(await page.locator('#dc-nohiggs').isChecked());
    await page.locator('#dc-another').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, 'ds', '2');
  });

  await record('reduced motion: step by step, nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    assert.equal(await text(page, '#dc-play'), 'Next step');
    const seen = [];
    for (let i = 0; i < 4; i += 1) {
      await page.click('#dc-play');
      seen.push(await text(page, '#dc-lumi-text'));
      assert.equal(await page.locator('.dc-dot').count(), 0);
    }
    assert.deepEqual(seen.map((t) => parseFloat(t)), [1, 2.5, 5, 10.6]);
    assert.equal(await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.closest?.('.dc-page')).length), 0);
  });

  await record('phone: the histogram is readable and the controls are large enough', async (open) => {
    const page = await open('?df=40', PHONE);
    assert.equal(await page.locator('.dc-svg').getAttribute('viewBox'), '0 0 360 320');
    const small = await page.locator('.dc-controls button, .dc-controls input[type="range"], .dc-controls input[type="number"], .dc-check')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id || el.className));
    assert.deepEqual(small, []);
    // The histogram and Play are on the first screen together, above the year bar.
    const seen = await page.evaluate(() => {
      const box = (q) => document.querySelector(q).getBoundingClientRect();
      const reach = (q) => { const b = box(q); return document.elementFromPoint(b.x + b.width / 2, b.bottom - 4)?.closest(q) != null; };
      return { figure: reach('.dc-figure'), play: reach('#dc-play'), below: box('#dc-play').top >= box('.dc-svg').bottom };
    });
    assert.deepEqual(seen, { figure: true, play: true, below: true });
    assert.match(await page.locator('.dc-svg').textContent(), /40\.0 fb.*in the window: \d\.\d \u03c3/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard&df=60', DESKTOP], ['?theme=projector&df=60', DESKTOP], ['?df=5', PHONE]]) {
      const page = await open(q, { ...options, reducedMotion: 'reduce' });
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time: software WebGL starves the others
    }
  });

  await record('save image makes a picture of the histogram', async (open) => {
    const page = await open('?df=60', { ...DESKTOP, acceptDownloads: true });
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('button', { name: 'Save image' }).or(page.getByRole('menuitem', { name: 'Save image' })).first().click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#export-panel button, [role="dialog"] button').filter({ hasText: /download|save|png/i }).first().click(),
    ]);
    assert.match(download.suggestedFilename(), /discovery/);
    assert.ok(fs.statSync(await download.path()).size > 10000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
  });

  await record('the Z and the W: a few events, the published ones apart, and the chooser', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/discovery/z' });
    assert.match(await page.title(), /^Watch a discovery grow: the Z boson/);
    await page.click('#dc-paper');
    assert.equal(await text(page, '#dc-lumi-text'), '131.0 nb\u207b\u00b9');
    assert.ok(await z(page) > 5);
    await waitQuery(page, 'df', '131');
    await page.locator('#dc-nohiggs').check();
    assert.ok(await z(page) < 5);
    assert.match(await page.locator('.dc-svg').first().locator('.dc-stamp').textContent(), /Z switched off/);
    assert.equal(await page.locator('#dc-reported tbody tr').count(), 2);
    assert.equal(await page.locator('.dc-real-dot').count(), 13);
    assert.doesNotMatch(await text(page, '#dc-typical'), /counting alone/);
    assert.match(await text(page, '.dc-caveat'), /three of its eight/);
    assert.match(await text(page, '#dc-events'), /89\.1, 94\.0, 89\.3/);
    assert.doesNotMatch(await text(page, '#dc-reported'), /\u03c3/);
    const enough = (await page.locator('#dc-enough tbody tr').allInnerTexts()).map((row) => row.replace(/\s+/g, ' '));
    assert.equal(enough.length, 3);
    assert.match(enough[1], /Z boson.*0\.03 4 8 /);
    assert.match(enough[2], /W boson.*under 0\.4 7 4 3\.1/);
    // The chooser goes on to the W, which starts clean; keyboard reaches it.
    await page.locator('.dc-cases a', { hasText: 'W boson' }).focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /W boson/.test(document.title) && document.querySelector('#dc-lumi-text')?.textContent.startsWith('0.0'));
    assert.equal(await page.evaluate(() => window.location.pathname), '/atlas/view/discovery/w');
    assert.equal(await page.locator('.dc-real-dot').count(), 10);
    assert.equal(await page.locator('.dc-cases a[aria-current="page"]').innerText(), 'W boson (1983)');
    // Four W events do not reach five by counting, and the page says so under its heading.
    assert.match(await text(page, '#dc-typical'), /UA2 counted 4, which by this counting alone is 3\.1 standard deviations/);
    await drag(page, 100);
    assert.equal(await text(page, '#dc-lumi-text'), '100.0 nb\u207b\u00b9');
    assert.ok(await z(page) > 5);
  });

  await record('the Z and the W on a phone, and axe', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [route, options] of [['/atlas/view/discovery/z', PHONE], ['/atlas/view/discovery/w', PHONE], ['/atlas/view/discovery/w', DESKTOP]]) {
      const page = await open('?df=20', { ...options, reducedMotion: 'reduce' }, { route });
      // Only the page's own area scrolls: the document must not, or a blank strip shows under the footer.
      assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.ok(await page.evaluate(() => {
        const host = document.querySelector('#view-host');
        return host.scrollWidth <= host.clientWidth;
      }));
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close();
    }
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="discovery"]').click();
    await page.locator('.dc-svg').waitFor();
    assert.match(await page.title(), /^Watch a discovery grow/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /discovery/.test(p)), []);
    const page = await open();
    assert.ok(page.requested.some((p) => p.endsWith('/models/discovery-higgs.json')));
    assert.deepEqual(page.requested.filter((p) => /three/.test(p)), []);
  });

  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
  if (results.some((ok) => !ok)) process.exit(1);
})();
