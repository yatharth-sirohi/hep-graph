/* "From a handful of events to a branching ratio" (views/count-to-rate.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_count_to_rate.cjs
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
const shots = process.env.HEP_SHOTS || '';
const axePath = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((dir) => path.join(dir, 'axe-core', 'axe.min.js')).find((file) => file && fs.existsSync(file));

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox' };
const ROUTE = '/atlas/view/count-to-rate';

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
      if (ready) await settled(page);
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
  /** The sums are done and the plot's panel has arrived. */
  async function settled(page) {
    await page.locator('.cr-page[data-state="ready"]').waitFor();
    await page.locator('#cr-plot-table tr').first().waitFor({ state: 'attached' });
  }
  const own = (search) => { const q = new URLSearchParams(search); q.delete('y'); return String(q); };
  const query = async (page) => own(await page.evaluate(() => window.location.search));
  const waitQuery = async (page, want) => {
    await page.waitForFunction((w) => { const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q) === w; }, want);
  };
  const waitResult = (page, want) => page.waitForFunction((w) => document.querySelector('#cr-result')?.textContent === w
    && document.querySelector('.cr-page').dataset.state === 'ready', want);
  const value = (page, id) => page.locator(id).inputValue();
  const text = (page, id) => page.locator(id).innerText();
  const shot = async (page, name, full = false) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: full }); };

  // NA62: 12.97 signal events x 0.839e-11 = 10.9e-11.
  const NA62 = '(10.9 +4.1 \u22123.6) \u00d7 10\u207b\u00b9\u00b9';
  const KOTO = '< 2.15 \u00d7 10\u207b\u2079'; // 2.303 x 9.33e-10

  await record('the published case is what opens', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await text(page, '#cr-result'), NA62);
    assert.doesNotMatch(await text(page, '.cr-page'), /\[object|undefined|NaN/);
    assert.equal(await page.locator('output[for="cr-observed"]').innerText(), '20 events');
    assert.match(await text(page, '#cr-published'), /Published, from the same inputs: \(10\.6 \+4\.0 \u22123\.4 \(stat\) \u00b1 0\.9 \(syst\)\).*68% CL.*NA62/);
    assert.match(await text(page, '#cr-simpler'), /One total count; the paper fits nine categories/);
    assert.match(await text(page, '#cr-badge'), /one total count/);
    assert.match(await text(page, '#cr-significance'), /3\.6\u03c3 \(3\.9\u03c3 if.*quotes 3\.4\u03c3/);
    assert.equal(await page.locator('#cr-table tbody tr').count(), 3);
    assert.ok(await page.locator('#cr-svg-plot .cr-markdot').count() >= 5);
    assert.equal(await page.locator('#cr-svg-plot .cr-band').count(), 2);
    assert.equal(await page.locator('#cr-svg-plot .cr-yoursdot').count(), 1);
    assert.match(await page.title(), /^From a handful of events/);
    await shot(page, 'desktop');
    await page.locator('#cr-table').evaluate((el) => el.scrollIntoView());
    await shot(page, 'desktop-lower');
    await page.locator('.cr-method').evaluate((el) => el.scrollIntoView());
    await shot(page, 'desktop-bottom');
  });

  await record('KOTO: no events give a ceiling', async (open) => {
    const page = await open('?cr1=koto');
    assert.equal(await text(page, '#cr-result'), KOTO);
    assert.match(await text(page, '#cr-published'), /< 2\.2 \u00d7 10\u207b\u2079, 90% CL.*KOTO/);
    assert.match(await text(page, '#cr-simpler'), /this page does not/);
    assert.match(await text(page, '#cr-table-note'), /falls as the background grows/);
    assert.match(await text(page, '#cr-significance'), /no excess, so no significance/);
    assert.equal(await page.locator('#cr-svg-plot .cr-yoursdot').count(), 0);
    await shot(page, 'koto');
    await page.locator('.cr-lower').evaluate((el) => el.scrollIntoView());
    await shot(page, 'koto-plot');
  });

  await record('keyboard only: every control, and back', async (open) => {
    const page = await open();
    await page.locator('#cr-observed').focus();
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => document.querySelector('[data-observed="19"].cr-strong'));
    assert.match(await text(page, '#cr-published'), /not yours/);
    await page.keyboard.press('Home');
    await page.waitForFunction(() => document.querySelector('#cr-result').dataset.kind === 'limit');
    const typeInto = async (id, words) => {
      await page.locator(id).focus();
      await page.keyboard.press('Control+a');
      await page.keyboard.type(words);
      await page.keyboard.press('Tab');
    };
    await typeInto('#cr-observed-box', '999');
    await waitQuery(page, 'cr2=60');
    await settled(page);
    assert.equal(await value(page, '#cr-observed-box'), '60');
    await typeInto('#cr-observed-box', '2');
    await typeInto('#cr-background', '1');
    await typeInto('#cr-sigma', '0.8');
    await typeInto('#cr-ses-box', '1e-10');
    await page.locator('#cr-method').focus();
    await page.keyboard.press('ArrowUp');
    assert.equal(await value(page, '#cr-method'), 'fc');
    await typeInto('#cr-cl', '90');
    await waitQuery(page, 'cr2=2&cr3=1%2C0.8&cr4=1e-10&cr5=fc%2C0.9');
    await settled(page);
    assert.equal(await page.locator('[data-caution="sigma-wide"]').count(), 1);
    await page.locator('#cr-ses').focus();
    await page.keyboard.press('End');
    await waitQuery(page, 'cr2=2&cr3=1%2C0.8&cr4=1e-8&cr5=fc%2C0.9');
    await page.locator('#cr-reset').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
    await waitResult(page, NA62);
    await page.locator('#cr-case').focus();
    await page.keyboard.press('ArrowDown');
    await waitResult(page, KOTO);
    await waitQuery(page, 'cr1=koto');
  });

  await record('words typed in one box outlive the sums of the box before', async (open) => {
    const page = await open();
    await page.evaluate(() => {
      const [first, next] = ['#cr-observed-box', '#cr-background'].map((id) => document.querySelector(id));
      first.value = '99';
      first.dispatchEvent(new Event('change'));
      next.focus();
      next.value = '1';
    });
    await waitQuery(page, 'cr2=60');
    await settled(page);
    assert.equal(await value(page, '#cr-background'), '1');
    assert.equal(await value(page, '#cr-observed-box'), '60');
  });

  await record('the cautions come where the sum stops being a good guide', async (open) => {
    const few = await open('?cr2=1&cr3=0.5,0&cr5=likelihood,0.9');
    assert.equal(await few.locator('[data-caution="likelihood-few"]').count(), 1);
    const low = await open('?cr2=2&cr3=7,0.9&cr5=fc,0.9');
    assert.match(await text(low, '[data-caution="fc-background"]'), /not from a better experiment/);
    const none = await open('?cr2=60&cr3=0,0&cr4=1e-8&cr5=fc,0.99');
    assert.match(await text(none, '#cr-significance'), /no finite significance/);
    assert.match(await text(none, '#cr-split'), /\u00b10\.9 \u00d7 10\u207b\u00b9\u00b9, beside \+4\.0 \u22123\.4 statistical/); // the paper's, in the paper's units
    assert.match(await text(none, '#cr-first'), /1 event is/);
    assert.match(await none.locator('#cr-svg-plot').textContent(), /10\u207b\u00b9\u00b9/); // steps of ten in branching ratio itself
    const slight = await open('?cr2=8&cr3=7.9,1');
    assert.match(await text(slight, '#cr-significance'), /no excess worth/);
    const na = await open();
    assert.match(await na.locator('#cr-svg-plot').textContent(), /branching ratio, 10\u207b\u00b9\u00b9/);
    assert.match(await text(na, '.cr-left'), /NA62\u2019s \+1\.05 \u22120\.82 becomes 0\.935; KOTO.*0\.0812/);
    assert.equal(await na.locator('[data-caution]').count(), 0);
  });

  await record('the address restores the state', async (open) => {
    const q = '?cr1=koto&cr2=3&cr3=1.5%2C0.2&cr4=1e-10&cr5=fc%2C0.95';
    const page = await open(q);
    const read = () => Promise.all(['#cr-case', '#cr-observed-box', '#cr-background', '#cr-sigma', '#cr-ses-box', '#cr-method', '#cr-cl'].map((id) => value(page, id)));
    assert.deepEqual(await read(), ['koto', '3', '1.5', '0.2', '1e-10', 'fc', '95']);
    await page.reload();
    await settled(page);
    assert.deepEqual(await read(), ['koto', '3', '1.5', '0.2', '1e-10', 'fc', '95']);
    assert.equal(`?${await query(page)}`, q);
  });

  await record('download the numbers: the rows, the sources and BibTeX', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#cr-csv');
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('what,name,value,unit,source,paper,where,quote'));
    assert.ok(lines.some((l) => l.startsWith('input,observed events,20,events')));
    assert.ok(lines.some((l) => /^output,Likelihood: best value,1\.088\d*e-10,/.test(l)));
    assert.equal(lines.filter((l) => l.startsWith('likelihood curve,')).length, 101);
    assert.equal(lines.filter((l) => l.startsWith('published input,')).length, 7);
    assert.ok(lines.filter((l) => l.startsWith('published mark on the plot,')).length >= 5);
    // the error bars drawn are in the file too, and a published value never lacks its unit
    assert.ok(lines.some((l) => /^published mark on the plot,"BNL E787, first event \(1997\) \(value\): upper end of the error bar",139,/.test(l)));
    assert.ok(lines.filter((l) => l.startsWith('prediction,')).every((l) => /,branching ratio,src:/.test(l)));
    for (const l of lines.filter((x) => /^(published|prediction|method)/.test(x))) assert.match(l, /,src:[a-z0-9-]+,/);
    const cite = await take('#cr-cite');
    assert.match(cite, /Values from:\n\[1\] /);
    assert.match(cite, /arXiv:2103\.15389/);
    const bib = await take('#cr-bib');
    assert.match(bib, /eprint\s*=\s*\{2103\.15389\}/);
    assert.equal((bib.match(/^@/gm) || []).length, (cite.match(/^\[\d+\]/gm) || []).length);
  });

  await record('phone: one column, controls big enough, nothing sticks out', async (open) => {
    for (const q of ['', '?cr1=koto&cr5=fc,0.9']) {
      const page = await open(q, PHONE);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      const wide = await page.locator('.cr-page *').evaluateAll((els) => els.filter((el) => !el.closest('svg') && el.getBoundingClientRect().right > window.innerWidth + 1).map((el) => el.className || el.tagName));
      assert.deepEqual(wide, []);
      const small = await page.locator('.cr-page button, .cr-page select, .cr-page input, .cr-page summary')
        .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id || el.tagName));
      assert.deepEqual(small, []);
      const name = q ? 'phone-koto' : 'phone';
      await shot(page, name);
      for (const [i, part] of ['.cr-controls', '.cr-figures', '#cr-table', '.cr-lower', '.cr-readings', '.cr-actions'].entries()) {
        await page.locator(part).evaluate((el) => el.scrollIntoView());
        await shot(page, `${name}-${i + 1}`);
      }
      await page.context().close();
    }
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#cr-observed').focus();
    await page.keyboard.press('ArrowLeft');
    await settled(page);
    assert.equal(await page.evaluate(() => document.querySelector('.cr-page').getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&cr1=koto', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.locator('.cr-plot-data summary').click();
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      if (q.includes('projector')) await shot(page, 'projector');
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture of the three drawings', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'From a handful of events to a branching ratio');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (shots) await download.saveAs(path.join(shots, 'saved-image.png'));
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /20 events seen.*One total count/);
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="count-to-rate"]').click();
    await settled(page);
    assert.match(await page.title(), /^From a handful of events/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /count-to-rate/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
