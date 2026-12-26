/* Muon g-2: choose the theory input (views/g-2-inputs.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_g_2_inputs.cjs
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
const ROUTE = '/atlas/view/g-2-inputs';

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
      if (ready) await page.locator('#gt-terms tbody tr').first().waitFor();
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
  // The app keeps the timeline's year (`y`) in the address; this page's own keys are gt1..gt3.
  const own = (search) => { const q = new URLSearchParams(search); q.delete('y'); return String(q); };
  const query = async (page) => own(await page.evaluate(() => window.location.search));
  const waitQuery = async (page, want) => {
    await page.waitForFunction((w) => { const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q) === w; }, want);
  };
  const value = (page, id) => page.locator(id).inputValue();
  const text = (page, id) => page.locator(id).innerText();
  const status = (page) => page.locator('#gt-status').getAttribute('data-status');

  await record('the published case of April 2021 is what opens', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await text(page, '#gt-diff'), '251 \u00b1 59');
    assert.equal(await text(page, '#gt-sigma'), '4.2\u03c3');
    assert.equal(await status(page), 'published');
    assert.match(await text(page, '#gt-printed'), /The paper prints 251 \u00b1 59, 4\.2\u03c3/);
    assert.equal(await page.locator('#gt-printed a').getAttribute('href'), 'https://arxiv.org/abs/2104.03281');
    assert.equal(await page.locator('#gt-spread').isVisible(), false);
    assert.equal(await page.locator('#gt-all tbody tr').count(), 12);
    assert.equal(await page.locator('svg[data-figure]').count(), 3);
    assert.equal(await page.locator('[data-term]').count(), 6);
    assert.match(await page.title(), /^Muon g\u22122: choose the theory input/);
  });

  await record('keyboard only: the hadronic term, the other terms, the measurement and back', async (open) => {
    const page = await open();
    await page.locator('#gt-choice').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await value(page, '#gt-choice'), 'wp25');
    assert.equal(await value(page, '#gt-hvp-box'), '7132');
    assert.equal(await status(page), 'yours'); // the other terms have not moved
    await page.locator('#gt-edition').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await status(page), 'published');
    assert.equal(await value(page, '#gt-hlbl'), '115.5');
    await page.locator('#gt-exp').focus();
    await page.keyboard.press('End');
    assert.equal(await value(page, '#gt-exp'), 'world25');
    assert.equal(await text(page, '#gt-diff'), '38 \u00b1 63');
    assert.match(await text(page, '#gt-printed'), /38\(63\)/);
    await waitQuery(page, 'gt1=wp25&gt2=wp25&gt3=world25');
    // The slider makes the value the visitor's own.
    await page.locator('#gt-hvp').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await value(page, '#gt-choice'), 'own');
    assert.equal(await value(page, '#gt-hvp-box'), '7133');
    assert.equal(await status(page), 'yours');
    assert.match(await text(page, '#gt-status'), /not a published prediction/);
    await page.keyboard.press('End');
    assert.equal(await value(page, '#gt-hvp-box'), '7250');
    for (const [id, typed] of [['#gt-hvp-box', '7000'], ['#gt-hvp-unc', '25'], ['#gt-hlbl', '999'], ['#gt-hlbl-unc', '50']]) {
      await page.locator(id).focus();
      await page.keyboard.press('Control+a');
      await page.keyboard.type(typed);
      await page.keyboard.press('Tab');
    }
    assert.equal(await value(page, '#gt-hlbl'), '250'); // kept in range
    await waitQuery(page, 'gt1=7000%7E25&gt2=wp25%7E250%7E50&gt3=world25');
    await page.locator('#gt-reset').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
    assert.equal(await text(page, '#gt-sigma'), '4.2\u03c3');
  });

  await record('the address restores the state, and the warnings go with it', async (open) => {
    const page = await open('?gt1=cmd3&gt2=wp25&gt3=bnl06');
    const read = () => Promise.all(['#gt-choice', '#gt-edition', '#gt-exp'].map((id) => value(page, id)));
    assert.deepEqual(await read(), ['cmd3', 'wp25', 'bnl06']);
    assert.equal(await status(page), 'figure');
    assert.equal(await page.locator('#gt-status a').count(), 1);
    assert.equal(await page.locator('#gt-spread').isVisible(), true);
    assert.match(await text(page, '#gt-spread'), /cannot be interpreted as uncertainties.*not a significance/);
    assert.match(await text(page, '#gt-exp-note'), /089\(63\).*080/);
    assert.equal(await page.locator('#gt-all tr.is-chosen').getAttribute('data-choice'), 'cmd3');
    await page.reload();
    await page.locator('#gt-terms tbody tr').first().waitFor();
    assert.deepEqual(await read(), ['cmd3', 'wp25', 'bnl06']);
    assert.equal(await query(page), 'gt1=cmd3&gt2=wp25&gt3=bnl06');
    // The parts of the change add up as printed.
    const [, all, theory, measured] = (await text(await open('?gt1=cmd3&gt2=wp25&gt3=world25'), '#gt-reading')).replaceAll('\u2212', '-')
      .match(/changed by (\S+): (\S+) from the change of prediction and (\S+) from/).map(Number);
    assert.ok(Math.abs(all - theory - measured) < 0.051, `${all} = ${theory} + ${measured}`);
    const tau = await open('?gt1=tau&gt2=wp25');
    assert.equal(await tau.locator('#gt-spread').isVisible(), false);
    // The paper's own digits: 5.0, not 5.
    const fnal23 = await open('?gt3=fnal23');
    assert.match(await text(fnal23, '#gt-printed'), /The paper prints 5\.0\u03c3/);
  });

  await record('download the numbers: the rows, the sources and BibTeX', async (open) => {
    const page = await open('?gt1=wp25&gt2=wp25&gt3=world25', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#gt-csv');
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('section,name,value,unit,source_id,reference,quote,locator'));
    assert.ok(lines.some((l) => l.startsWith('input,leading-order HVP,7132,10^-11')));
    assert.ok(lines.some((l) => l.startsWith('output,experiment minus prediction,38,10^-11')));
    assert.equal(lines.filter((l) => /^table,.*: sigma"?,/.test(l)).length, 72);
    assert.ok(lines.filter((l) => l.startsWith('published,')).length >= 100);
    assert.match(csv, /published,"Experiment: World average, June 2025",116592071\.5,10\^-11,src:topic-review-muon-g-2-theory-initiative-2025,[^\r]*arXiv:2505\.21476/);
    const cite = await take('#gt-cite');
    assert.match(cite, /Values from:[\s\S]*\[6\] /);
    const bib = await take('#gt-bib');
    assert.equal((bib.match(/^@/gm) || []).length, (cite.match(/^\[\d+\]/gm) || []).length);
    assert.match(bib, /eprint\s*=\s*\{2505\.21476\}/);
  });

  await record('phone: one column, controls big enough, nothing sticks out', async (open) => {
    const page = await open('?gt1=cmd3', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const out = await page.locator('.gt-page, .gt-page > *')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5).map((el) => el.className));
    assert.deepEqual(out, []);
    const small = await page.locator('.gt-page button, .gt-page select, .gt-page input')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id));
    assert.deepEqual(small, []);
    const lefts = await page.locator('.gt-figure').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    assert.equal(new Set(lefts).size, 1);
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#gt-hvp').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.querySelector('.gt-page').getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&gt1=cmd3', DESKTOP], ['?gt1=7000~30', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture of the three figures', async (open) => {
    const page = await open('?gt1=cmd3', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'Muon g\u22122: choose the theory input');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.match(download.suggestedFilename(), /g-2|muon/);
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /CMD-3.*not a significance/);
  });

  await record('both panels of the muon g-2 plot lead here', async (open) => {
    for (const route of ['/atlas/view/plot/muon-g-2/value', '/atlas/view/plot/muon-g-2/precision']) {
      const page = await open('', DESKTOP, { route, ready: false });
      await page.locator('.pp-own a[href^="/atlas/view/g-2-inputs"]').click();
      await page.locator('#gt-terms tbody tr').first().waitFor();
      await page.context().close();
    }
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="g-2-inputs"]').click();
    await page.locator('#gt-terms tbody tr').first().waitFor();
    assert.match(await page.title(), /^Muon g/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /g-2-inputs/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
