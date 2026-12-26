/* Three muon searches, one new physics (views/flavour-reach.js).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_flavour_reach.cjs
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
const ROUTE = '/atlas/view/flavour-reach';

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
      if (ready) await page.locator('#fl-table tbody tr').first().waitFor();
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
  // The app keeps the timeline's year (`y`) in the address; this page's own keys are fl1..fl4.
  const own = (search) => { const q = new URLSearchParams(search); q.delete('y'); return decodeURIComponent(String(q)); };
  const query = async (page) => own(await page.evaluate(() => window.location.search));
  const waitQuery = async (page, want) => {
    await page.waitForFunction((w) => { const q = new URLSearchParams(window.location.search); q.delete('y'); return decodeURIComponent(String(q)) === w; }, want);
  };
  const value = (page, id) => page.locator(id).inputValue();
  const scale = (page, row) => page.locator(`#fl-table tr[data-row="${row}"] td`).last().innerText();

  await record('the published case is what opens', async (open) => {
    const page = await open();
    assert.equal(await query(page), '');
    assert.equal(await page.locator('#fl-status').getAttribute('data-published'), 'yes');
    const said = await page.locator('#fl-verdict').innerText();
    assert.match(said, /review says 2,500 TeV.*this page gets 2,428 TeV \(−3%\)/);
    assert.match(said, /review says 7,000 TeV.*this page gets 7,302 TeV \(\+4%\)/);
    assert.match(said, /review says 1,800 TeV.*this page gets 1,289 TeV.*reason is not known/);
    assert.equal(await page.locator('[data-paper]').count(), 4); // 2,500 in both drawings
    assert.deepEqual(await Promise.all(['eg', 'eee', 'conv'].map((r) => scale(page, r))), ['2,417 TeV', '2,140 TeV', '3,174 TeV']);
    assert.match(await page.locator('#fl-words-electrons .fl-crossing').innerText(), /κ = 1\.31, 1,598 TeV/);
    assert.equal(await page.locator('#fl-words-quarks [data-order]').getAttribute('data-order'), 'conv eg');
    assert.equal(await page.locator('#fl-words-electrons [data-order]').getAttribute('data-order'), 'eg eee');
    assert.match(await page.title(), /^Three muon searches/);
  });

  await record('keyboard only: kappa, the three rates, target, what is drawn and back', async (open) => {
    const page = await open();
    await page.locator('#fl-kappa').focus();
    await page.keyboard.press('End');
    assert.equal(await value(page, '#fl-kappa-box'), '1000');
    assert.equal(await page.locator('#fl-words-electrons [data-order]').getAttribute('data-order'), 'eee eg');
    assert.equal(await page.locator('#fl-status').getAttribute('data-published'), 'no');
    await page.locator('#fl-kappa-box').focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('3');
    await page.keyboard.press('Tab');
    for (const [id, key, shown] of [['eg', 'Home', '1×10⁻¹¹'], ['eee', 'End', '1×10⁻¹⁸'], ['conv', 'ArrowRight', '7.94×10⁻¹⁷']]) {
      await page.locator(`#fl-${id}`).focus();
      await page.keyboard.press(key);
      assert.equal(await page.locator(`#fl-${id}-out`).innerText(), shown);
    }
    const before = await scale(page, 'conv');
    await page.locator('#fl-nucleus').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await value(page, '#fl-nucleus'), 'ti');
    assert.notEqual(await scale(page, 'conv'), before);
    await page.locator('#fl-show').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.locator('#fl-table tbody tr').count(), 6);
    assert.equal(await page.locator('[data-extra]').count(), 4); // the MEG II limit is in both drawings
    await waitQuery(page, 'fl1=3&fl2=11,18,16.1&fl3=ti&fl4=limits');
    await page.locator('#fl-reset').focus();
    await page.keyboard.press('Enter');
    await waitQuery(page, '');
    assert.equal(await value(page, '#fl-kappa-box'), '0.01');
  });

  await record('the table, the words, the dots and the curves follow every control', async (open) => {
    const page = await open();
    const dots = () => page.locator('.fl-svg').evaluateAll((svgs) => svgs.map((svg) => [...svg.querySelectorAll('.fl-dot')]
      .map((dot) => [Number(dot.getAttribute('cx')), Number(dot.getAttribute('cy'))])));
    // The last point of each curve, in the same order as the dots.
    const ends = () => page.locator('.fl-svg').evaluateAll((svgs) => svgs.map((svg) => [...svg.querySelectorAll('[data-curve]')]
      .map((path) => path.getAttribute('d').split('L').pop().trim().split(' ').map(Number))));
    await page.locator('#fl-kappa').focus();
    await page.keyboard.press('End');
    // kappa = 1000: the review's two large-kappa cases, and the dipole at 2430 / sqrt(1001) TeV.
    assert.deepEqual(await Promise.all(['eg', 'eee', 'conv'].map((r) => scale(page, r))), ['77 TeV', '1,289 TeV', '7,302 TeV']);
    assert.match(await page.locator('#fl-words-quarks [data-order]').innerText(), /7,302 TeV against 77 TeV/);
    const [atDots, atEnds] = [await dots(), await ends()];
    assert.equal(atDots.flat().length, 4);
    atDots.flat(2).forEach((v, i) => assert.ok(Math.abs(v - atEnds.flat(2)[i]) < 0.01, `dot ${v}, curve ${atEnds.flat(2)[i]}`));
    // A rate 10,000 times less rare reaches a tenth of the scale; gold is not aluminium.
    await page.locator('#fl-conv').fill('12');
    assert.equal(await scale(page, 'conv'), '730 TeV');
    const moved = await ends();
    assert.ok(moved[0][1][1] > atEnds[0][1][1] + 40);
    assert.deepEqual(moved[1], atEnds[1]);
    await page.locator('#fl-nucleus').selectOption('au');
    assert.notEqual(await scale(page, 'conv'), '730 TeV');
    assert.notDeepEqual((await ends())[0][1], moved[0][1]);
  });

  await record('a typed kappa is kept in range and survives a reload', async (open) => {
    const page = await open();
    for (const [typed, used] of [['5000', '1000'], ['0.0012345678', '0.00123']]) {
      await page.locator('#fl-kappa-box').fill(typed);
      await page.locator('#fl-kappa-box').press('Enter');
      assert.equal(await value(page, '#fl-kappa-box'), used);
      await waitQuery(page, `fl1=${used}`);
    }
    await page.reload();
    await page.locator('#fl-table tbody tr').first().waitFor();
    assert.equal(await value(page, '#fl-kappa-box'), '0.00123');
  });

  await record('the address restores the state, and nonsense in it is the published case', async (open) => {
    const page = await open('?fl1=30&fl2=12,14.5,17&fl3=au&fl4=aims');
    const read = () => Promise.all(['#fl-kappa-box', '#fl-eg', '#fl-eee', '#fl-conv', '#fl-nucleus', '#fl-show'].map((id) => value(page, id)));
    assert.deepEqual(await read(), ['30', '12', '14.5', '17', 'au', 'aims']);
    assert.equal(await page.locator('#fl-table tbody tr').count(), 9);
    await page.reload();
    await page.locator('#fl-table tbody tr').first().waitFor();
    assert.deepEqual(await read(), ['30', '12', '14.5', '17', 'au', 'aims']);
    assert.equal(await query(page), 'fl1=30&fl2=12,14.5,17&fl3=au&fl4=aims');
    const bad = await open('?fl1=abc&fl2=1,2&fl3=xx&fl4=all');
    assert.equal(await bad.locator('#fl-status').getAttribute('data-published'), 'yes');
  });

  await record('the thin lines and the squares are explained, and drawing them is not a changed input', async (open) => {
    const page = await open('?fl4=aims');
    const status = page.locator('#fl-status');
    assert.equal(await status.getAttribute('data-published'), 'yes');
    assert.match(await status.innerText(), /open squares are the review.*dashed at 90% C\.L\., dotted for the rate that would give one event/);
    await page.locator('#fl-show').selectOption('limits');
    assert.match(await status.innerText(), /today’s limits, at 90% C\.L\./);
    await page.locator('#fl-eg').fill('12');
    await page.locator('#fl-eee').fill('12');
    await page.locator('#fl-conv').fill('12');
    assert.equal(await page.locator('[data-paper]').count(), 0);
    assert.doesNotMatch(await status.innerText(), /open squares/);
    assert.match(await page.locator('#fl-not-same').innerText(), /impossible to unambiguously compare/);
  });

  await record('download the numbers: the rows, the sources and BibTeX', async (open) => {
    const page = await open('?fl1=3&fl4=aims', { ...DESKTOP, acceptDownloads: true });
    const take = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
      return fs.readFileSync(await download.path(), 'utf8');
    };
    const csv = await take('#fl-csv');
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('kind,name,value,unit,source_id,reference,quote,locator'));
    assert.ok(lines.includes('input,kappa,3,,,,,'));
    assert.equal(lines.filter((l) => /^output,"?scale reached, /.test(l)).length, 9);
    assert.equal(lines.filter((l) => /^published,"?rate, /.test(l)).length, 6);
    assert.equal(lines.filter((l) => /^published,"?paper's scale/.test(l)).length, 3);
    assert.match(csv, /published,fermi_constant,0\.000011663785,GeV\^-2,src:icecube-pdg-constants-2026,/);
    assert.match(csv, /arXiv:1303\.4097.*will probe/);
    assert.match(csv, /the reason is not known/);
    const cite = await take('#fl-cite');
    const listed = (cite.match(/^\[\d+\] /gm) || []).length;
    assert.ok(listed >= 8, cite);
    const bib = await take('#fl-bib');
    assert.equal((bib.match(/^@/gm) || []).length, listed);
    assert.match(bib, /eprint\s*=\s*\{1303\.4097\}/);
  });

  await record('phone: one column, controls big enough, nothing sticks out', async (open) => {
    const page = await open('?fl4=aims', PHONE);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const small = await page.locator('.fl-page button, .fl-page select, .fl-page input')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id));
    assert.deepEqual(small, []);
    const lefts = await page.locator('.fl-panel').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    assert.equal(new Set(lefts).size, 1);
    // The curves' names at the right-hand end stay inside, with the aims and with the limits drawn.
    for (const show of ['aims', 'limits']) {
      await page.locator('#fl-show').selectOption(show);
      const out = await page.locator('.fl-svg').evaluateAll((svgs) => svgs.flatMap((svg) => {
        const box = svg.getBoundingClientRect();
        return [...svg.querySelectorAll('text')].filter((t) => {
          const r = t.getBoundingClientRect();
          return r.left < box.left - 1 || r.right > box.right + 1;
        }).map((t) => t.textContent);
      }));
      assert.deepEqual(out, []);
    }
  });

  await record('reduced motion: nothing moves', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await page.locator('#fl-kappa').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.querySelector('.fl-page').getAnimations({ subtree: true }).length), 0);
  });

  await record('accessibility: axe in both themes and on the phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const [q, options] of [['?theme=standard&fl4=aims', DESKTOP], ['?theme=projector&fl1=300&fl4=limits', DESKTOP], ['', PHONE]]) {
      const page = await open(q, options);
      await page.evaluate(fs.readFileSync(axePath, 'utf8'));
      const found = await page.evaluate(async () => (await window.axe.run(document.querySelector('#view-host'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
      assert.deepEqual(found, []);
      await page.context().close(); // one page at a time
    }
  });

  await record('save image makes a picture of the two drawings', async (open) => {
    const page = await open('', { ...DESKTOP, acceptDownloads: true });
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'Three muon searches, one new physics');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const download = await promised;
    assert.match(download.suggestedFilename(), /flavour-reach/);
    assert.ok(fs.statSync(await download.path()).size > 20000);
    if (process.env.HEP_SAVE) await download.saveAs(process.env.HEP_SAVE);
    assert.match((await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' '), /two-operator model; κ = 0\.01/);
  });

  await record('the list of things to do leads here', async (open) => {
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[data-activity="flavour-reach"]').click();
    await page.locator('#fl-table tbody tr').first().waitFor();
    assert.match(await page.title(), /^Three muon searches/);
  });

  await record('first load: nothing of this view before it is opened', async (open) => {
    const home = await open('', DESKTOP, { route: '/atlas', ready: false });
    await home.locator('#start-card').waitFor();
    await home.waitForLoadState('networkidle');
    assert.deepEqual(home.requested.filter((p) => /flavour/.test(p)), []);
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed || !results.length ? 1 : 0;
})();
