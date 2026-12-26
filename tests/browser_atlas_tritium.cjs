/* "Weigh the neutrino at the tritium endpoint" (views/tritium-endpoint.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_tritium.cjs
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
const ROUTE = '/atlas/view/tritium-endpoint';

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
      if (ready) await page.locator('#te-table tbody tr').first().waitFor();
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
  // The app keeps the timeline's year (`y`) in the address; this page's own keys are te1..te7.
  const own = (search) => { const q = new URLSearchParams(search); q.delete('y'); return String(q); };
  const query = async (page) => own(await page.evaluate(() => window.location.search));
  const waitQuery = (page, want) => page.waitForFunction((w) => {
    const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q) === w;
  }, want);
  const text = (page, id) => page.locator(id).innerText();
  const waitText = (page, id, want) => page.waitForFunction(([i, w]) => document.querySelector(i)?.textContent === w, [id, want]);
  const SLIDERS = ['massSquared', 'shift', 'resolution', 'background', 'days', 'bestFit', 'error'];
  const values = (page) => Promise.all(SLIDERS.map((n) => page.locator(`#te-${n}`).inputValue()));
  const press = async (page, id, key) => { await page.locator(id).focus(); await page.keyboard.press(key); };

  await record('the published case is what opens, with its sources and its badge', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.deepEqual(await values(page), ['-0.14', '0', '2.7', '140', '259', '-0.14', '0.13']);
    assert.equal(await page.locator('#te-verdict').getAttribute('data-published'), 'yes');
    assert.match(await text(page, '#te-verdict'), /< 0\.46 eV by Lokhov.Tkachov \(the paper prints 0\.45 eV\) and 0\.32 eV.*prints 0\.31 eV.*0\.50 and 0\.36/);
    assert.equal(await text(page, '#te-lt'), '0.46 eV');
    assert.equal(await text(page, '#te-fc'), '0.32 eV');
    assert.equal(await text(page, '#te-stat'), '0.114 eV\u00b2');
    assert.match(await text(page, '#te-badge'), /Simplified model, not KATRIN data/);
    assert.equal(await page.locator('#te-verdict a').getAttribute('href'), 'https://arxiv.org/abs/2406.13516');
    assert.equal(await page.locator('#te-table tbody tr').count(), 16);
    assert.equal(await page.locator('.te-svg').count(), 5);
    assert.match(await page.title(), /^Weigh the neutrino/);
  });

  await record('keyboard only: each slider moves the picture and the address, and the buttons bring it back', async (open) => {
    const page = await open();
    const endLine = () => page.locator('.te-end').evaluateAll((els) => els.slice(0, 2).map((el) => Number(el.getAttribute('x1'))));
    const unshifted = await endLine();
    const drawn = () => page.locator('#te-fig-rate .te-curve').getAttribute('d');
    for (const [id, key] of [['massSquared', 'End'], ['shift', 'Home'], ['resolution', 'End'], ['background', 'Home']]) {
      const before = await drawn();
      await press(page, `#te-${id}`, key);
      await page.waitForFunction((d) => document.querySelector('#te-fig-rate .te-curve').getAttribute('d') !== d, before);
    }
    // the shift was sent to -1 eV: the endpoint drawn moves down with it
    assert.ok((await endLine()).every((x, i) => x < unshifted[i] - 10));
    await waitText(page, '#te-mass', '2 eV');
    const counting = await text(page, '#te-stat');
    await press(page, '#te-days', 'End');
    await page.waitForFunction((was) => document.querySelector('#te-stat').textContent !== was, counting);
    assert.match(await text(page, '#te-warn-spectrum'), /below KATRIN\u2019s systematic 0\.072.*no background/s);
    await press(page, '#te-bestFit', 'Home');
    await waitText(page, '#te-lt', '0.46 eV'); // Lokhov-Tkachov stays for a negative fit
    await page.waitForFunction(() => parseFloat(document.querySelector('#te-fc').textContent) < 0.2);
    assert.equal(await page.locator('#te-warn-limit').isVisible(), true);
    assert.equal(await page.locator('#te-verdict').getAttribute('data-published'), 'no');
    await press(page, '#te-error', 'ArrowRight');
    await waitQuery(page, 'te1=4&te2=-1&te3=5&te4=0&te5=1000&te6=-1&te7=0.14');
    await press(page, '#te-reset-one', 'Enter');
    await waitQuery(page, 'te6=-1&te7=0.14');
    await press(page, '#te-reset-two', 'Enter');
    await waitQuery(page, '');
    await waitText(page, '#te-fc', '0.32 eV');
  });

  await record('the address restores the state', async (open) => {
    const page = await open('?te1=1&te2=0.5&te3=1.5&te4=20&te5=500&te6=0.5&te7=0.2');
    assert.deepEqual(await values(page), ['1', '0.5', '1.5', '20', '500', '0.5', '0.2']);
    assert.equal(await text(page, '#te-mass'), '1 eV');
    assert.equal(await text(page, '#te-lt'), '0.91 eV'); // sqrt(0.5 + 1.645 * 0.2)
    await page.reload();
    await page.locator('#te-table tbody tr').first().waitFor();
    assert.equal(await text(page, '#te-lt'), '0.91 eV');
    assert.equal(await query(page), 'te1=1&te2=0.5&te3=1.5&te4=20&te5=500&te6=0.5&te7=0.2');
    const wild = await open('?te5=9999&te3=abc');
    assert.equal(await wild.locator('#te-days').inputValue(), '1000');
    assert.equal(await wild.locator('#te-resolution').inputValue(), '2.7');
  });

  await record('download the numbers: inputs, outputs, curve, published rows, sources and BibTeX', async (open) => {
    const page = await open('?te6=-0.5', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#te-csv');
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('kind,id,name,value,unit,source_id,reference,quote,locator'));
    assert.ok(lines.some((l) => l.startsWith('input,te6,Best-fit mass squared,-0.5,')));
    const of = (kind) => lines.filter((l) => l.startsWith(`${kind},`)).length;
    assert.deepEqual([of('input'), of('output'), of('curve'), of('published')], [7, 10, 92, 27]);
    assert.match(csv, /published,limit_lt,.*,0\.45,eV\/c\^2,src:katrin-arxiv-2406-13516,.*arXiv:2406\.13516.*Lokhov-Tkachov/);
    assert.match(await take('#te-cite'), /Values from:[\s\S]*\[4\] /);
    const bib = await take('#te-bib');
    assert.equal((bib.match(/^@/gm) || []).length, 4);
    assert.match(bib, /eprint\s*=\s*\{1403\.5429\}/);
  });

  await record('phone: one column, controls big enough, nothing sticks out, letters keep their size', async (open) => {
    const page = await open('', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const small = await page.locator('.te-page button, .te-page input')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id));
    assert.deepEqual(small, []);
    const lefts = await page.locator('.te-figure').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    assert.equal(new Set(lefts).size, 1);
    const letters = await page.locator('.te-svg').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width / el.viewBox.baseVal.width));
    assert.ok(letters.every((scale) => scale > 0.9 && scale < 1.1), String(letters));
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await press(page, '#te-massSquared', 'ArrowRight');
    assert.equal(await page.evaluate(() => document.querySelector('.te-page').getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&te4=0&te6=-1', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture of the figures', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'Weigh the neutrino at the tritium endpoint');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.match(download.suggestedFilename(), /tritium/);
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /Simplified model, not KATRIN data/);
  });

  await record('the list of things to do, the neutrino-mass plot and the KATRIN model lead here', async (open) => {
    for (const [route, selector] of [['/atlas/view/activities', 'a[data-activity="tritium"]'],
      ['/atlas/view/plot/neutrino-mass', '#view-host a[href^="/atlas/view/tritium-endpoint"]'],
      ['/atlas/view/model/katrin', '#view-host a[href^="/atlas/view/tritium-endpoint"]']]) {
      const page = await open('', DESKTOP, { route, ready: false });
      await page.locator(selector).first().click();
      await page.locator('#te-table tbody tr').first().waitFor();
      assert.match(await page.title(), /^Weigh the neutrino/);
      await page.context().close();
    }
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /tritium/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
