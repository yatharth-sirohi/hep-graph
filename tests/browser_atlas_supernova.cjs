/* The 1987 supernova, neutrino by neutrino (SNV).
     bash suite.sh PORT tests/browser_atlas_supernova.cjs
   Uses the generated data tree. Every check waits on state. HEP_ONLY="words" runs the checks whose name holds them. */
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
const DESKTOP = { viewport: { width: 1440, height: 900 }, acceptDownloads: true };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox' };
const ROUTE = '/atlas/view/supernova-1987a';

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
      page.on('pageerror', (error) => errors.push(error.message));
      // Count every audio context and vibration the page makes.
      await page.addInitScript(() => {
        window.madeAudio = 0;
        window.buzzed = 0;
        const Real = window.AudioContext;
        if (Real) window.AudioContext = class extends Real { constructor(...a) { super(...a); window.madeAudio += 1; } };
        navigator.vibrate = () => { window.buzzed += 1; return true; };
      });
      await page.goto(base + route + query);
      if (ready) await page.locator('#sn-events').waitFor();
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
  const waitQuery = (page, key, want) => page.waitForFunction(([k, w]) => new URLSearchParams(window.location.search).get(k) === w, [key, want]);
  const rows = (page) => page.locator('#sn-events tbody tr').count();
  const waiting = (page) => page.locator('.sn-event.sn-waiting').count();
  const press = async (page, id, key) => { await page.locator(id).focus(); await page.keyboard.press(key); };

  await record('the published case: 11 events in 12.4 s and 8 in 5.6 s, hours before the light', async (open) => {
    const page = await open();
    assert.equal(await rows(page), 19);
    assert.equal(await page.locator('.sn-dot').count(), 19);
    assert.equal(await waiting(page), 0);
    assert.equal(await page.locator('.sn-left').count(), 0, 'no mass, no emission marks');
    assert.match(await text(page, '#sn-strips'), /Kamiokande II: 11 events in 12\.4 s at Earth/);
    assert.match(await text(page, '#sn-strips'), /IMB: 8 events in 5\.58 s at Earth/);
    assert.match(await text(page, '#sn-readout'), /3 h 02 min/);
    assert.match(await text(page, '#sn-readout'), /163,000 years/);
    assert.match(await text(page, '#sn-madeup'), /made up/);
    assert.match(await text(page, '#sn-sky'), /Kamiokande II: the supernova was 20° below the horizon/);
    assert.equal(await page.locator('.sn-site.sn-behind').count(), 2, 'both detectors are on the far side');
    assert.ok(!/[?&]sn\d=/.test(page.url()), 'the published case needs no keys');
    assert.equal(await page.evaluate(() => window.madeAudio), 0);
    if (shots) await page.screenshot({ path: `${shots}/desktop-1440x900.png`, fullPage: true });
  });

  await record('keyboard: every control moves the physics, and the address restores it', async (open) => {
    const page = await open();
    for (let i = 0; i < 5; i += 1) await press(page, '#sn-mass', 'PageUp');
    const mass = await page.locator('#sn-mass').inputValue();
    assert.ok(Number(mass) > 0);
    assert.equal(await page.locator('.sn-left').count(), 19);
    await press(page, '#sn-mass', 'End');
    assert.equal(await text(page, '#sn-mass-text'), '30.0 eV');
    assert.match(await text(page, '#sn-verdict'), /above the 5\.7 eV/);
    assert.match(await text(page, '.sn-omitted'), /5\.7 eV with the model they prefer and 8\.9 eV with a simpler one/);
    assert.match(await text(page, '.sn-omitted'), /good to ± 1 minute, and Baksan’s had an error that leaves its times uncertain over −54 to \+2 s/);
    assert.match(await text(page, '#sn-out-5'), /^163,000 years \(ESA\/Hubble rounds the distance to 170,000 light years\)$/);
    await press(page, '#sn-distance', 'ArrowRight');
    assert.equal(await text(page, '#sn-distance-text'), '51 kpc');
    await page.locator('#sn-set').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.locator('#sn-set').inputValue(), 'all');
    assert.equal(await rows(page), 29);
    await press(page, '#sn-shift', 'ArrowLeft');
    assert.equal(await text(page, '#sn-shift-text'), '-1 s');
    assert.match(await page.locator('[data-detector=kamiokande] .sn-svg').textContent(), /clock moved by -1 s/);
    assert.match(await page.locator('[data-detector=imb] .sn-svg').textContent(), /seconds after the first event/);
    await waitQuery(page, 'sn1', '30');
    await waitQuery(page, 'sn2', '51');
    await waitQuery(page, 'sn3', 'all');
    await waitQuery(page, 'sn4', '-1');
    const again = await open(new URL(page.url()).search);
    assert.equal(await text(again, '#sn-mass-text'), '30.0 eV');
    assert.equal(await text(again, '#sn-distance-text'), '51 kpc');
    assert.equal(await again.locator('#sn-set').inputValue(), 'all');
    assert.equal(await text(again, '#sn-shift-text'), '-1 s');
    assert.equal(await rows(again), 29);
    // Buttons: the published limit, and no mass again drops the key.
    await press(again, '#sn-mlimit', 'Enter');
    assert.equal(await text(again, '#sn-mass-text'), '5.7 eV');
    await press(again, '#sn-m0', 'Enter');
    await waitQuery(again, 'sn1', null);
    // Nonsense in the address goes to the nearest end or the published case.
    const bad = await open('?sn1=999&sn2=abc&sn3=zzz');
    assert.equal(await text(bad, '#sn-mass-text'), '30.0 eV');
    assert.equal(await text(bad, '#sn-distance-text'), '50 kpc');
    assert.equal(await rows(bad), 19);
  });

  await record('play, pause, step and show all by keyboard, at true speed', async (open) => {
    const page = await open();
    await press(page, '#sn-step', 'Enter');
    assert.match(await text(page, '#sn-clock'), /t = 0\.00 s: 2 of 19 events/);
    assert.equal(await waiting(page), 17);
    await press(page, '#sn-step', 'Enter');
    assert.match(await text(page, '#sn-clock'), /t = 0\.11 s: 3 of 19/);
    const t0 = Date.now();
    await press(page, '#sn-play', 'Enter');
    assert.equal(await text(page, '#sn-play'), 'Pause');
    await page.waitForFunction(() => /t = [5-9]\./.test(document.querySelector('#sn-clock').textContent));
    assert.ok(Date.now() - t0 >= 4700, 'not faster than the burst');
    await press(page, '#sn-play', 'Enter');
    assert.equal(await text(page, '#sn-play'), 'Play at true speed');
    const held = await text(page, '#sn-clock');
    await page.waitForTimeout(600);
    assert.equal(await text(page, '#sn-clock'), held, 'paused');
    await press(page, '#sn-all', 'Enter');
    assert.equal(await waiting(page), 0);
    assert.equal(await page.evaluate(() => window.madeAudio), 0, 'no sound without asking');
    assert.equal(await page.evaluate(() => window.buzzed), 0);
  });

  await record('sound and vibration are off until ticked, then follow the events', async (open) => {
    const page = await open();
    assert.equal(await page.locator('#sn-sound').isChecked(), false);
    assert.equal(await page.locator('#sn-buzz').isChecked(), false);
    await press(page, '#sn-sound', 'Space');
    assert.equal(await page.evaluate(() => window.madeAudio), 1);
    await press(page, '#sn-buzz', 'Space');
    await press(page, '#sn-step', 'Enter');
    assert.equal(await page.evaluate(() => window.buzzed), 2, 'two events at t = 0');
  });

  await record('reduced motion: the picture changes only when an event arrives', async (open) => {
    const page = await open('', { ...DESKTOP, reducedMotion: 'reduce' });
    await press(page, '#sn-play', 'Enter');
    const seen = await page.evaluate(() => new Promise((resolve) => {
      const values = new Set();
      const read = () => values.add(document.querySelector('#sn-clock').textContent);
      read();
      const watch = new MutationObserver(read);
      watch.observe(document.querySelector('#sn-clock'), { childList: true, characterData: true, subtree: true });
      setTimeout(() => { watch.disconnect(); resolve([...values]); }, 2500);
    }));
    assert.ok(seen.length >= 3 && seen.length <= 14, `event times only: ${seen.join(' | ')}`);
    for (const value of seen) assert.match(value, /t = (-0\.50|0\.00|0\.11|0\.30|0\.32|0\.41|0\.51|0\.65|1\.14|1\.54|1\.56|1\.73|1\.92) s/);
  });

  await record('download the numbers: inputs, outputs, published values with quotes, citation and BibTeX', async (open) => {
    const page = await open('?sn1=20');
    const get = async (id) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.click(id)]);
      return [download.suggestedFilename(), fs.readFileSync(await download.path(), 'utf8')];
    };
    const [name, csv] = await get('#sn-csv');
    assert.match(name, /^supernova-1987a.*\.csv$/);
    const lines = csv.split('\r\n');
    assert.ok(lines.includes('input,,,neutrino_mass,20,eV,,,,'));
    assert.ok(lines.includes('input,,,distance,50,kpc,,,,'));
    assert.equal(lines.filter((l) => /^published,.*,time_after_first_event,/.test(l)).length, 19);
    assert.equal(lines.filter((l) => /^output,.*,delay_behind_light,/.test(l)).length, 19);
    assert.equal(lines.filter((l) => /^output,.*,left_the_star,/.test(l)).length, 19);
    const limit = lines.find((l) => l.startsWith('published,,,mass_limit,'));
    assert.match(limit, /5\.7,eV\/c\^2,src:snv-loredo-lamb-2002,arXiv:astro-ph\/0107260,.*less than 5\.7 eV with 95% probability/);
    assert.match(csv, /20\.0±2\.9 13\.5±3\.2/);
    assert.match(csv, /delay = 2\.57 s x .*D\/50 kpc.*1\.29 MeV/);
    assert.ok(lines.includes('output,Kamiokande II,,earth_crossed,4300,km,,,,'));
    assert.ok(lines.includes('output,,,neutrinos_ahead_of_first_photograph,182,min,,,,'));
    for (const l of lines.filter((x) => x.startsWith('published,'))) assert.match(l, /,src:[a-z0-9-]+/, 'a published row names its source');
    const [, bib] = await get('#sn-bib');
    for (const id of ['astro-ph/0107260', '1409.4710', '2406.13516', '10.1103/PhysRevLett.58.1490']) assert.ok(bib.includes(id), id);
    await page.click('#sn-cite');
    await page.locator('#view-body .sn-copy p').waitFor();
  });

  await record('the two results, the topic and the things to do lead here', async (open) => {
    for (const route of ['/atlas/result/kamiokande-sn1987a-1987', '/atlas/result/imb-sn1987a-neutrino-burst-observation-1987', '/atlas/topic/supernova-neutrinos']) {
      const page = await open('', DESKTOP, { route, ready: false });
      await page.locator('.entry-links a[href*="view/supernova-1987a"]').first().waitFor();
    }
    const page = await open('', DESKTOP, { route: '/atlas/view/activities', ready: false });
    await page.locator('a[href="/atlas/view/supernova-1987a"]').first().click();
    await page.locator('#sn-events').waitFor();
    await clickMenu(page, '#export-btn');
    await page.locator('#export-popover').waitFor();
  });

  for (const [name, options] of [['desktop', DESKTOP], ['phone 360x780', PHONE]]) {
    await record(`${name}: nothing wider than the screen, targets reachable, axe clean`, async (open) => {
      const page = await open('?sn1=20&sn3=baksan', { ...options, bypassCSP: true });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      const wide = await page.locator('.sn-page > *').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => e.className));
      assert.deepEqual(wide, []);
      assert.ok(axePath, 'axe-core on NODE_PATH');
      await page.addScriptTag({ path: axePath });
      const violations = await page.evaluate(async () => (await window.axe.run('#view-host')).violations.map((v) => `${v.id}: ${v.nodes[0].target}`));
      assert.deepEqual(violations, []);
      if (shots) await page.screenshot({ path: `${shots}/${options.viewport.width}x${options.viewport.height}-mass20.png`, fullPage: true });
    });
  }
  await record('phone screenshot of the published case', async (open) => {
    const page = await open('', PHONE);
    await page.waitForFunction(() => document.querySelectorAll('#sn-globe path').length > 0);
    if (shots) await page.screenshot({ path: `${shots}/360x780.png`, fullPage: true });
  });

  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} passed`);
  process.exit(results.every(Boolean) ? 0 : 1);
})();
