/* The four knobs of a neutron electric-dipole search (views/neutron-edm.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_neutron_edm.cjs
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
const ROUTE = '/atlas/view/neutron-edm';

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
      if (ready) await page.locator('#ed-table tbody tr').first().waitFor();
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
  const card = (page, what) => page.locator(`.ed-cards [data-value="${what}"]`).innerText();
  const ready = (page) => page.locator('#ed-table tbody tr').first().waitFor();
  const BOXES = ['#ed-field-box', '#ed-time-box', '#ed-neutrons-box', '#ed-cycles-box', '#ed-visibility-box'];
  const boxes = (page) => Promise.all(BOXES.map((id) => value(page, id)));
  const facts = Object.keys(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'atlas', 'models', 'neutron-edm.json'), 'utf8')).facts).length;

  await record('the published case is what opens, with its badges', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await page.locator('#ed-verdict').getAttribute('data-case'), 'psi-2020');
    assert.match(await page.locator('#ed-verdict').innerText(), /0\.881 .*1\.1 .*1\.25 times.*\u00d71\.08.*\u00d71\.02.*\u00d71\.13.*1\.49.*1\.84.*1\.8\./);
    assert.deepEqual(await boxes(page), ['11', '180', '11400', '54068', '0.76']);
    assert.equal(await card(page, 'stat'), '0.881 \u00d7 10\u207b\u00b2\u2076 e cm');
    assert.equal(await card(page, 'limit'), '1.49 \u00d7 10\u207b\u00b2\u2076 e cm');
    assert.equal(await card(page, 'days'), '188');
    assert.match(await page.locator('#ed-badge').innerText(), /best case.*25 % larger/);
    assert.equal(await page.locator('#ed-madeup').innerText(), 'Made-up counts');
    assert.match(await page.locator('.ed-assumed').innerText(), /0\.2 .*held fixed[\s\S]*smaller PSI chamber[\s\S]*120 s/);
    assert.match(await page.locator('[data-gain="time"]').innerText(), /0\.87 with storage losses, 0\.50 if none.*not PSI\u2019s own/);
    assert.equal(await page.locator('#ed-table tbody tr').count(), 6);
    assert.equal(await page.locator('#ed-points tbody tr').count(), 4);
    assert.equal(await page.locator('#ed-fringe .ed-point').count(), 32);
    assert.equal(await page.locator('#ed-axis .ed-mark').count(), 6);
    assert.equal(await page.locator('#ed-warnings li').count(), 0);
    assert.match(await page.title(), /neutron electric-dipole/);
  });

  await record('keyboard only: the four knobs, the cases and back', async (open) => {
    const page = await open();
    await page.locator('#ed-field').focus();
    await page.keyboard.press('End');
    assert.equal(await value(page, '#ed-field-box'), '50');
    assert.equal(await page.locator('[data-warning="field"]').count(), 1);
    await page.locator('#ed-time-box').focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('360');
    await page.keyboard.press('Tab');
    await waitQuery(page, 'ed1=50&ed2=360');
    await page.locator('#ed-neutrons').focus();
    await page.keyboard.press('End');
    assert.equal(await value(page, '#ed-neutrons-box'), '1000000');
    await page.locator('#ed-cycles').focus();
    await page.keyboard.press('Home');
    assert.equal(await value(page, '#ed-cycles-box'), '1');
    await page.locator('#ed-visibility').focus();
    await page.keyboard.press('Home');
    assert.equal(await card(page, 'stat'), 'none');
    assert.equal(await page.locator('[data-warning="nothing"]').count(), 1);
    assert.match(await page.locator('#ed-shift').innerText(), /no measurement/);
    assert.equal(await page.locator('#ed-axis .ed-mark').count(), 4);
    await waitQuery(page, 'ed1=50&ed2=360&ed3=1000000x1&ed4=0');
    await page.locator('#ed-case-n2edm').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, 'ed1=15&ed3=121000x144000&ed4=0.8');
    assert.equal(await page.locator('#ed-verdict').getAttribute('data-case'), 'n2edm');
    assert.match(await page.locator('#ed-verdict').innerText(), /statistical error alone/);
    assert.equal(await card(page, 'days'), '500');
    await page.locator('#ed-case-psi-2020').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
    assert.equal(await page.locator('#ed-verdict').getAttribute('data-case'), 'psi-2020');
  });

  await record('the drawings follow the knobs, and the page follows its address', async (open) => {
    const page = await open();
    // The curve's height and its number of turning points, and the marks' places, as drawn.
    const drawn = () => page.evaluate(() => {
      const ys = document.querySelector('#ed-fringe .ed-curve').getAttribute('d').match(/[\d.]+ [\d.]+/g).map((p) => Number(p.split(' ')[1]));
      let turns = 0;
      for (let i = 2; i < ys.length; i += 1) if ((ys[i] - ys[i - 1]) * (ys[i - 1] - ys[i - 2]) < 0) turns += 1;
      const at = (id) => Number(document.querySelector(`#ed-axis [data-mark="${id}"]`).getAttribute('cx'));
      return { height: Math.max(...ys) - Math.min(...ys), turns, toPsi: at('psi_limit') - at('your-limit'), stat: at('psi_limit') - at('your-stat') };
    });
    const type = async (id, v) => { await page.locator(id).fill(v); await page.locator(id).press('Enter'); };
    const before = await drawn();
    assert.ok(before.toPsi > 0 && before.stat > before.toPsi, 'both of your marks are left of PSI\u2019s limit');
    await type('#ed-visibility-box', '0.38');
    const flat = await drawn();
    assert.ok(Math.abs(flat.height / before.height - 0.5) < 0.01, `half the visibility, half the height: ${flat.height} of ${before.height}`);
    assert.ok(flat.toPsi < 0, 'a worse limit lies right of PSI\u2019s');
    await type('#ed-time-box', '360');
    assert.ok((await drawn()).turns >= 1.8 * before.turns, 'twice the time, twice as many fringes');
    // Enter keeps the focus in the box: a value out of range must still show the one in use.
    await type('#ed-field-box', '999');
    assert.equal(await value(page, '#ed-field-box'), '50');
    await waitQuery(page, 'ed1=50&ed2=360&ed4=0.38');
    await page.evaluate(() => {
      window.history.pushState(window.history.state, '', '/atlas/view/neutron-edm?ed1=20');
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    });
    await page.waitForFunction(() => document.querySelector('#ed-field-box').value === '20');
    assert.deepEqual(await boxes(page), ['20', '180', '11400', '54068', '0.76']);
  });

  await record('the words and the points stay true at the ends of the knobs', async (open) => {
    const page = await open();
    assert.match(await page.locator('#ed-shift').innerText(), /all the cycles together are needed/);
    assert.match(await page.locator('#ed-shift-note').innerText(), /too small to see/);
    await page.goto(`${base}${ROUTE}?ed1=1&ed2=10&ed3=100x1&ed4=0.001`);
    await ready(page);
    assert.doesNotMatch(await page.locator('.ed-shift').innerText(), /cycles together|too small to see/);
    await page.goto(`${base}${ROUTE}?ed2=1000`);
    await ready(page);
    // T = 1000 s: a half-width of 0.4987 mHz is 9.1 units of the drawing; eight points span half of it at most.
    const xs = await page.locator('#ed-fringe .ed-point').evaluateAll((els) => els.slice(0, 8).map((el) => Number(el.getAttribute('cx'))));
    assert.ok(Math.max(...xs) - Math.min(...xs) < 4.7, `spread ${Math.max(...xs) - Math.min(...xs)}`);
  });

  await record('the address restores the state; typed values are kept in range', async (open) => {
    const page = await open('?ed1=20&ed2=200&ed3=5000x1000&ed4=0.5');
    assert.deepEqual(await boxes(page), ['20', '200', '5000', '1000', '0.5']);
    assert.equal(await page.locator('#ed-verdict').getAttribute('data-case'), 'own');
    await page.reload();
    await ready(page);
    assert.equal(await query(page), 'ed1=20&ed2=200&ed3=5000x1000&ed4=0.5');
    for (const [id, typed, kept] of [['#ed-field-box', '999', '50'], ['#ed-time-box', '1', '10'], ['#ed-visibility-box', '0.123456', '0.123']]) {
      await page.locator(id).fill(typed);
      await page.locator(id).blur();
      assert.equal(await value(page, id), kept);
    }
    await waitQuery(page, 'ed1=50&ed2=10&ed3=5000x1000&ed4=0.123');
    await page.reload();
    await ready(page);
    assert.deepEqual(await boxes(page), ['50', '10', '5000', '1000', '0.123']);
  });

  await record('download the numbers: the rows, the sources and BibTeX', async (open) => {
    const page = await open('?ed1=22', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#ed-csv');
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('kind,name,value,unit,source_id,reference,quote,locator'));
    assert.ok(lines.some((l) => l.startsWith('input,Electric field,22,kV/cm')));
    assert.equal(lines.filter((l) => l.startsWith('input,')).length, 5);
    assert.ok(lines.some((l) => l.startsWith('output,"Statistical error, counting only",0.44')));
    assert.equal(lines.filter((l) => l.startsWith('published,')).length, facts);
    assert.match(csv, /published,psi_stat,1\.1,10\^-26 e cm,src:precision-2-psi-nedm-prl-2020-arxiv,.*arXiv:2001\.11966.*1\.1stat/);
    assert.match(await take('#ed-cite'), /Values from:[\s\S]*\[6\] /);
    const bib = await take('#ed-bib');
    assert.equal((bib.match(/^@/gm) || []).length, 6);
    assert.match(bib, /eprint\s*=\s*\{2001\.11966\}/);
  });

  await record('phone: one column, controls big enough, nothing sticks out', async (open) => {
    const page = await open('', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.ed-page *')].every((el) => el.closest('thead') || el.getBoundingClientRect().right <= window.innerWidth + 0.5)));
    const small = await page.locator('.ed-page button, .ed-page input')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id));
    assert.deepEqual(small, []);
    const lefts = await page.locator('.ed-figure').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    assert.equal(new Set(lefts).size, 1);
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#ed-time').focus();
    await page.keyboard.press('ArrowRight');
    // The site's own reduced duration is 0.01 ms (atlas.css --dur): a button's border may be caught at it. 160 ms may not.
    // endTime counts the delay and every repeat, so a short animation that loops still counts as motion.
    assert.deepEqual(await page.evaluate(() => document.querySelector('.ed-page').getAnimations({ subtree: true })
      .filter((a) => a.effect.getComputedTiming().endTime > 1).map((a) => a.effect.target.id || a.effect.target.className)), []);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&ed1=50&ed2=20', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture of the fringe and the axis', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'The four knobs of a neutron electric-dipole search');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /visibility 0\.76.*points on the fringe are made up/);
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="neutron-edm"]').click();
    await ready(page);
    assert.match(await page.title(), /neutron electric-dipole/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /neutron-edm/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
