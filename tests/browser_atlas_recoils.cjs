/* "Would a dark-matter detector have seen it" (views/recoils.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_recoils.cjs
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
const ROUTE = '/atlas/view/recoils';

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
      if (ready) await drawn(page);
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
  const drawn = (page) => page.locator('#wr-limit[data-key]').waitFor(); // the exclusion curve is in
  const stat = (page, name) => page.locator(`.wr-stats [data-value="${name}"]`).innerText();
  // The app keeps the timeline's year (`y`) in the address; this page's own keys are wr1..wr6.
  const own = (search) => { const q = new URLSearchParams(search); q.delete('y'); return String(q); };
  const query = async (page) => own(await page.evaluate(() => window.location.search));
  const waitQuery = async (page, want) => {
    await page.waitForFunction((w) => { const q = new URLSearchParams(window.location.search); q.delete('y'); return String(q) === w; }, want);
  };
  const value = (page, id) => page.locator(id).inputValue();
  const you = (page) => page.locator('#wr-you').evaluate((el) => [Number(el.getAttribute('cx')), Number(el.getAttribute('cy'))]);

  await record('the published case is what opens', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await stat(page, 'events'), '1.62');
    assert.equal(await stat(page, 'none'), '20%');
    assert.equal(await stat(page, 'published'), '9.17 × 10⁻⁴⁸ cm²');
    assert.equal(await stat(page, 'scaled'), '9.17 × 10⁻⁴⁸ cm²');
    assert.equal(await stat(page, 'counting'), '1.31 × 10⁻⁴⁷ cm²');
    assert.equal(await stat(page, 'ratio'), '1.43');
    assert.match(await page.locator('#wr-against').innerText(), /own case.*sits at the limit/);
    assert.match(await page.locator('#wr-badge').innerText(), /counting estimate, not the LZ analysis/i);
    assert.match(await page.locator('#wr-gap-curve').innerText(), /up to 1\.3\d? times.*falls to 0\.35.*near 4\d GeV/);
    assert.equal(await page.locator('.wr-formula').innerText(), 'dR/dE = ρ σn A2 F(E)2 η(vmin) / (2 mχ μn2)');
    assert.doesNotMatch(await page.locator('.wr-method').innerText(), /\^|_|sigma/);
    assert.equal(await page.locator('#wr-warnings').isVisible(), false);
    assert.equal(await page.locator('#wr-limit-table tbody tr').count(), 6);
    assert.equal(await page.locator('#wr-spectrum-table tbody tr').count(), 14);
    assert.match(await page.title(), /dark-matter detector/);
  });

  await record('keyboard only: every control answers, and the reset brings the case back', async (open) => {
    const page = await open();
    const before = await you(page);
    await page.locator('#wr-mass').focus();
    await page.keyboard.press('End');
    assert.equal(await value(page, '#wr-mass-box'), '10000');
    assert.ok((await you(page))[0] > before[0]);
    await page.locator('#wr-sigma').focus();
    await page.keyboard.press('End');
    assert.ok((await you(page))[1] < before[1]);
    assert.match(await page.locator('#wr-against').innerText(), /excludes this particle/);
    assert.match(await page.locator('#wr-answer').innerText(), /^Yes, very likely/);
    await page.locator('#wr-sigma').press('Home');
    assert.match(await page.locator('#wr-answer').innerText(), /^Almost certainly not/);
    assert.match(await page.locator('#wr-against').innerText(), /does not exclude/);
    await page.locator('#wr-vesc').focus();
    await page.keyboard.press('ArrowRight');
    await page.locator('#wr-target').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await value(page, '#wr-target'), 'ar');
    assert.match(await page.locator('#wr-warnings').innerText(), /No such detector.*argon/);
    await page.locator('#wr-exposure').focus();
    await page.keyboard.press('End');
    assert.match(await page.locator('#wr-warnings').innerText(), /neutrinos from the Sun/);
    await page.locator('#wr-threshold').focus();
    await page.keyboard.press('End');
    assert.equal(await value(page, '#wr-threshold'), '20');
    await waitQuery(page, 'wr1=10000&wr2=1e-49&wr3=100000&wr4=20&wr5=ar&wr6=545');
    await page.locator('#wr-reset').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
    await drawn(page);
    assert.equal(await stat(page, 'events'), '1.62');
  });

  await record('one arrow press always moves a control, and a typed value shows what was kept', async (open) => {
    const page = await open();
    const press = async (id, key) => {
      const was = Number(await value(page, id));
      await page.locator(id).press(key);
      return Number(await value(page, id)) - was;
    };
    for (const name of ['mass', 'sigma', 'exposure', 'threshold', 'vesc']) {
      for (let i = 0; i < 4; i += 1) assert.ok(await press(`#wr-${name}`, 'ArrowRight') > 0, `${name} right`);
      for (let i = 0; i < 4; i += 1) assert.ok(await press(`#wr-${name}`, 'ArrowLeft') < 0, `${name} left`);
    }
    await waitQuery(page, '');
    await page.locator('#wr-sigma-box').press('ArrowUp');
    assert.equal(await value(page, '#wr-sigma-box'), '9.3e-48');
    await page.locator('#wr-mass-box').fill('999999');
    await page.locator('#wr-mass-box').press('Enter');
    assert.equal(await value(page, '#wr-mass-box'), '10000');
    assert.equal(await page.locator('#wr-you').evaluate((el) => el.closest('[clip-path]')), null); // whole at the edge
    await page.locator('#wr-reset').click();
    await page.locator('#wr-exposure').press('Home');
    assert.equal(await stat(page, 'none'), '99.5%');
  });

  await record('both plots and both tables follow the controls', async (open) => {
    const seen = async (q) => {
      const page = await open(q);
      const got = await page.evaluate(() => {
        const number = (text) => { // "1.31 × 10⁻⁴⁷ cm²" as a number
          const [, m, e] = text.replace(/,/g, '').match(/^([\d.]+)(?: × 10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+))?/);
          return Number(`${m}e${[...(e || '⁰')].map((c) => (c === '⁻' ? '-' : '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c))).join('')}`);
        };
        const cell = (table, row, col) => number(document.querySelector(`${table} tbody tr:nth-child(${row}) td:nth-of-type(${col})`).textContent);
        const line = (cls) => document.querySelector(`.wr-svg path.${cls}`).getAttribute('d');
        return {
          recoils: cell('#wr-spectrum-table', 5, 2), lz: cell('#wr-limit-table', 4, 1), counting: cell('#wr-limit-table', 4, 2),
          all: line('wr-all'), kept: line('wr-kept'), count: line('wr-count'), scaled: line('wr-scaled'),
        };
      });
      await page.context().close();
      return got;
    };
    const first = await seen('');
    const longer = await seen('?wr3=3300'); // ten times the exposure: ten times the recoils, a limit ten times lower
    assert.ok(Math.abs(longer.recoils / first.recoils - 10) < 0.1, `${longer.recoils} ${first.recoils}`);
    assert.ok(Math.abs(first.counting / longer.counting - 10) < 0.1, `${first.counting} ${longer.counting}`);
    assert.equal(longer.lz, first.lz); // the published limit does not follow the visitor
    const deafer = await seen('?wr4=20');
    assert.equal(deafer.all, first.all);
    for (const line of ['kept', 'count', 'scaled']) assert.notEqual(deafer[line], first[line], line);
    assert.notEqual((await seen('?wr5=ge')).all, first.all);
  });

  await record('a particle below what the detector can see', async (open) => {
    const page = await open('?wr1=5');
    assert.equal(await stat(page, 'published'), 'none published');
    assert.match(await page.locator('#wr-against').innerText(), /publishes no limit at this mass/);
    assert.match(await page.locator('#wr-warnings').innerText(), /tail of the drawn efficiency/);
  });

  await record('the address restores the state, and typed values are kept in range', async (open) => {
    const page = await open('?wr1=100&wr2=3e-47&wr3=1000&wr4=3&wr5=ge&wr6=600');
    const all = () => Promise.all(['mass-box', 'sigma-box', 'exposure-box', 'threshold', 'target', 'vesc'].map((id) => value(page, `#wr-${id}`)));
    assert.deepEqual(await all(), ['100', '3e-47', '1000', '3', 'ge', '600']);
    const events = await stat(page, 'events');
    await page.reload();
    await drawn(page);
    assert.equal(await stat(page, 'events'), events);
    for (const [typed, kept] of [['999999', '10000'], ['1', '5'], ['12.34567', '12.35']]) {
      await page.locator('#wr-mass-box').fill(typed);
      await page.locator('#wr-mass-box').blur();
      await waitQuery(page, `wr1=${kept}&wr2=3e-47&wr3=1000&wr4=3&wr5=ge&wr6=600`);
    }
    await page.locator('#wr-sigma-box').fill('2.5e-46');
    await page.locator('#wr-sigma-box').blur();
    await waitQuery(page, 'wr1=12.35&wr2=2.5e-46&wr3=1000&wr4=3&wr5=ge&wr6=600');
    await page.reload();
    await drawn(page);
    assert.equal(await value(page, '#wr-sigma-box'), '2.5e-46');
  });

  await record('download the numbers: inputs, outputs, published values, sources and BibTeX', async (open) => {
    const page = await open('?wr1=100', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#wr-csv');
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('kind,name,value,unit,source_id,reference,quote,locator,note'));
    assert.ok(lines.some((l) => l.startsWith('input,WIMP mass,100,')));
    assert.equal(lines.filter((l) => l.startsWith('input,')).length, 6);
    assert.equal(lines.filter((l) => l.startsWith('output,')).length, 6);
    assert.equal(lines.filter((l) => l.startsWith('spectrum,')).length, 280);
    assert.equal(lines.filter((l) => l.startsWith('limit curve,')).length, 122);
    assert.equal(lines.filter((l) => /^published,LZ 2022 90% limit at/.test(l)).length, 40);
    assert.match(csv, /published,lz_min_limit,9\.2e-48,cm\^2,src:lz-prl-first-results-2023,.*arXiv:2207\.03764/);
    assert.match(csv, /our choice,efficiency_plateau,0\.9,/);
    const cite = await take('#wr-cite');
    const bib = await take('#wr-bib');
    const count = (cite.match(/^\[\d+\] /gm) || []).length;
    assert.ok(count >= 5, cite);
    assert.equal((bib.match(/^@/gm) || []).length, count);
    assert.match(bib, /eprint\s*=\s*\{2207\.03764\}/);
  });

  await record('phone: one column, controls big enough, nothing sticks out, text readable', async (open) => {
    const page = await open('', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const small = await page.locator('.wr-page button, .wr-page select, .wr-page input, .wr-page summary')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id));
    assert.deepEqual(small, []);
    const size = await page.locator('#wr-limit').evaluate((svg) => 12 * (svg.getBoundingClientRect().width / svg.viewBox.baseVal.width));
    assert.ok(size >= 10, `plot text is ${size}px`);
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#wr-mass').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.querySelector('.wr-page').getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard', DESKTOP], ['?theme=projector&wr1=5&wr5=ge', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.locator('.wr-table').evaluateAll((els) => els.forEach((el) => { el.open = true; }));
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('plot lines and the point stand out from the page in both themes', async (open) => {
    for (const theme of ['standard', 'projector']) {
      const page = await open(`?theme=${theme}`);
      const faint = await page.evaluate(() => {
        const rgb = (text) => text.match(/[\d.]+/g).slice(0, 3).map(Number);
        const light = (text) => rgb(text).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
          .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        let el = document.querySelector('.wr-figure');
        while (getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)') el = el.parentElement;
        const back = light(getComputedStyle(el).backgroundColor);
        return ['.wr-all', '.wr-kept', '.wr-mark', '.wr-lz', '.wr-count', '.wr-scaled', '.wr-point'].map((cls) => {
          const style = getComputedStyle(document.querySelector(`.wr-svg ${cls}`));
          const ink = light(cls === '.wr-point' ? style.fill : style.stroke);
          return [cls, (Math.max(ink, back) + 0.05) / (Math.min(ink, back) + 0.05)];
        }).filter(([, ratio]) => !(ratio >= 3));
      });
      assert.deepEqual(faint, [], theme);
      await page.context().close();
    }
  });

  await record('save image makes a picture of the two plots', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'Would a detector have seen it?');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /36 GeV.*1\.62 events.*not the LZ analysis/);
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="recoils"]').click();
    await drawn(page);
    assert.equal(await stat(page, 'events'), '1.62');
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /recoil/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
