/* Design a detector, /atlas/view/design (BUILD_PLAN correction 14).
     HEP_URL=http://127.0.0.1:8905 node tests/browser_atlas_design.cjs
   Uses the generated data tree. The rules themselves are checked in tests/test_atlas_design.py;
   here, the page. Every check waits on state, never on a number of milliseconds.
   HEP_ONLY="words" runs only the checks whose name holds them. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit, firefox } = require('playwright');
const { clickMenu } = require('./browser_support/atlas_shell.cjs');

const base = process.env.HEP_URL || 'http://127.0.0.1:8905';
const engine = process.env.HEP_BROWSER || 'chromium';
const only = process.env.HEP_ONLY || '';
const axePath = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((dir) => path.join(dir, 'axe-core', 'axe.min.js')).find((file) => file && fs.existsSync(file));

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox' };
const KINDS = ['electron', 'photon', 'muon', 'pion', 'neutron', 'neutrino'];
const ALL_NAMED = { electron: 'named', photon: 'named', muon: 'named', pion: 'named', neutron: 'named', neutrino: 'missing' };

(async () => {
  const browser = await { chromium, webkit, firefox }[engine].launch();
  const results = [];
  async function record(name, fn) {
    if (only && !name.includes(only)) return;
    const contexts = [];
    const errors = [];
    const open = async (route = '/atlas/view/design', options = DESKTOP) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(90000);
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      page.requested = [];
      page.on('request', (request) => page.requested.push(new URL(request.url()).pathname));
      await page.goto(base + route);
      if (route.includes('/view/design')) {
        await page.locator('.dd-root').waitFor();
        await page.locator('[data-real="atlas"]').waitFor();
      }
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

  const query = (page) => page.evaluate(() => {
    const all = Object.fromEntries(new URLSearchParams(window.location.search));
    delete all.y;
    return all;
  });
  const design = (page) => page.locator('#dd-layers li[data-id]').evaluateAll((rows) => rows.map((li) => li.dataset.id));
  const statuses = (page) => page.locator('#dd-results li').evaluateAll((rows) => Object.fromEntries(rows.map((li) => [li.dataset.kind, li.dataset.status])));
  const act = (page, id, what) => page.locator(`.dd-root button[data-layer="${id}"][data-act="${what}"]`).click();
  const verdict = async (page) => [await page.locator('#dd-verdict').getAttribute('data-met'), await page.locator('#dd-verdict').innerText()];

  await record('first load: nothing of this page before it is opened', async (open) => {
    const page = await open('/atlas');
    await page.locator('#start-card').waitFor();
    await page.waitForLoadState('networkidle');
    assert.deepEqual(page.requested.filter((p) => /design|model3d|\/generated\/models\/|three/.test(p)), []);
  });

  await record('it says first that it is a drawing, and lists what it leaves out, open', async (open) => {
    const page = await open();
    assert.equal(await page.locator('.view-title').innerText(), 'Design a detector');
    assert.match(await page.locator('.dd-root > :first-child').innerText(), /^A rule-of-thumb drawing/);
    const leaves = page.locator('.dd-leaves');
    assert.ok(await leaves.isVisible());
    const words = await leaves.innerText();
    for (const part of ['no energies', 'leak', 'muons can stop', 'No cost and no size']) assert.ok(words.includes(part), part);
    assert.equal(await page.locator('.dd-leaves details').count(), 0);
    await page.locator('#view-method > summary').click();
    await page.locator('#view-method .m3-evidence summary').click();
    await page.locator('#view-method .claim-source a').first().waitFor();
    assert.match(await page.locator('#view-method').innerText(), /Muons and neutrinos traverse the calorimeters/);
  });

  await record('challenge: a muon told from a pion, refused and met', async (open) => {
    const page = await open('/atlas/view/design?dl=tracker.ecal.muon');
    await page.locator('#dd-goal').selectOption('muon');
    let [met, words] = await verdict(page);
    assert.equal(met, 'false');
    assert.match(words, /^Not yet\. .*both leave.*add a hadron calorimeter/);
    await act(page, 'hcal', 'add');
    [met] = await verdict(page);
    assert.equal(met, 'true'); // the pion stops in it even outside the chambers; the muon does not
    await act(page, 'hcal', 'in');
    [met, words] = await verdict(page);
    assert.equal(met, 'true');
    assert.match(words, /^Goal met\. The muon leaves .* but the charged hadron/);
  });

  await record('challenge: an electron told from a photon, refused and met', async (open) => {
    const page = await open('/atlas/view/design?dl=ecal.tracker&dg=electron');
    let [met, words] = await verdict(page);
    assert.equal(met, 'false');
    assert.match(words, /both leave.*tracker inside the calorimeter/);
    await act(page, 'tracker', 'in');
    [met] = await verdict(page);
    assert.equal(met, 'true');
    await act(page, 'ecal', 'remove');
    [met, words] = await verdict(page);
    assert.equal(met, 'false');
    assert.match(words, /gets through unseen/);
  });

  await record('challenge: a neutrino noticed, refused and met', async (open) => {
    const page = await open('/atlas/view/design?dl=tracker.ecal.hcal.muon&dg=neutrino');
    let [met, words] = await verdict(page);
    assert.equal(met, 'false');
    assert.match(words, /muon’s momentum is not measured/);
    await act(page, 'coil', 'add'); // outside the tracker: the tracker is now inside it
    [met, words] = await verdict(page);
    assert.equal(met, 'true');
    assert.equal((await statuses(page)).neutrino, 'missing');
    await act(page, 'hcal', 'remove');
    [met, words] = await verdict(page);
    assert.equal(met, 'false');
    assert.match(words, /^Not yet\. Neutral hadrons can get out unmeasured too/);
  });

  await record('the two real designs: their orders, their words, their links, all six', async (open) => {
    const page = await open();
    const text = await page.locator('.dd-start').innerText();
    assert.ok(text.includes('Both put the tracker inside and the muon chambers outside. CMS’s coil sits outside its calorimeters; ATLAS’s central solenoid sits inside its calorimeters.'), text);
    for (const [slug, order] of [['cms', ['tracker', 'ecal', 'hcal', 'coil', 'muon']], ['atlas', ['tracker', 'coil', 'ecal', 'hcal', 'muon']]]) {
      assert.equal(await page.locator(`[data-real="${slug}"] a`).getAttribute('href'), `/atlas/view/model/${slug}`);
      await page.locator(`[data-preset="${slug}"]`).click();
      assert.deepEqual(await design(page), order);
      assert.equal(await page.locator(`[data-preset="${slug}"]`).getAttribute('aria-pressed'), 'true');
      assert.deepEqual(await statuses(page), ALL_NAMED);
      assert.equal((await query(page)).dl, order.join('.'));
    }
    await page.locator('[data-real="cms"] a').click();
    await page.locator('.m3-lead, .m3-stage, .m3-flat').first().waitFor();
    assert.equal(await page.evaluate(() => window.location.pathname), '/atlas/view/model/cms');
    assert.equal((await query(page)).dl, undefined);
  });

  await record('the drawing: rings in order, one path each or one, and its text', async (open) => {
    const page = await open('/atlas/view/design?dl=tracker.coil.ecal.hcal.muon');
    const rings = await page.locator('#dd-picture .dd-ring').evaluateAll((els) => els.map((el) => el.dataset.layer));
    assert.deepEqual(rings, ['tracker', 'coil', 'ecal', 'hcal', 'muon']);
    assert.equal(await page.locator('#dd-picture .dd-way').count(), 6);
    const desc = await page.locator('#dd-picture desc').textContent();
    assert.match(desc, /From the inside out: 1, tracker; 2, magnet coil/);
    assert.match(desc, /A neutrino leaves nothing/);
    // Charged paths are solid, the others dashed, and the dots sit in the tracker.
    for (const kind of KINDS) {
      const dashed = await page.locator(`.dd-way[data-kind="${kind}"] .dd-path`).getAttribute('stroke-dasharray');
      assert.equal(Boolean(dashed), ['photon', 'neutron', 'neutrino'].includes(kind), kind);
      assert.equal(await page.locator(`.dd-way[data-kind="${kind}"] .dd-hit`).count(), ['electron', 'muon', 'pion'].includes(kind) ? 3 : 0, kind);
    }
    await page.locator('#dd-particle input[value="muon"]').check();
    assert.equal(await page.locator('#dd-picture .dd-way').count(), 1);
    assert.equal(await page.locator('#dd-results li').count(), 1);
    // Nothing on this page moves.
    assert.equal(await page.evaluate(() => document.querySelector('.dd-root').getAnimations({ subtree: true }).length), 0);
  });

  await record('the address restores the design, and changes add no Back steps', async (open) => {
    const page = await open('/atlas/view/design?dl=coil.hcal.muon&dp=pion&dg=muon');
    assert.deepEqual(await design(page), ['coil', 'hcal', 'muon']);
    assert.equal(await page.locator('#dd-particle input[value="pion"]').isChecked(), true);
    assert.equal(await page.locator('#dd-goal').inputValue(), 'muon');
    const steps = await page.evaluate(() => window.history.length);
    await act(page, 'tracker', 'add');
    assert.equal(await page.evaluate(() => window.history.length), steps);
    assert.deepEqual(await query(page), { dl: 'coil.hcal.muon.tracker', dp: 'pion', dg: 'muon' });
    await page.reload();
    await page.locator('[data-real="atlas"]').waitFor();
    assert.deepEqual(await design(page), ['coil', 'hcal', 'muon', 'tracker']);
    for (const id of ['coil', 'hcal', 'muon', 'tracker']) await act(page, id, 'remove');
    assert.equal((await query(page)).dl, 'none');
    await page.reload();
    await page.locator('[data-real="atlas"]').waitFor();
    assert.deepEqual(await design(page), []);
    await page.context().close(); // the globe behind an open page starves a second one
    const junk = await open('/atlas/view/design?dl=nonsense.ecal.ecal&dp=axion&dg=win');
    assert.deepEqual(await design(junk), ['ecal']);
    assert.equal(await junk.locator('#dd-goal').inputValue(), '');
    assert.equal(await junk.locator('#dd-results li').count(), 6);
  });

  await record('keyboard only: build, order, send and meet a challenge', async (open) => {
    const page = await open('/atlas/view/design?dl=none');
    const focused = () => page.evaluate(() => [document.activeElement.dataset.layer, document.activeElement.dataset.act, document.activeElement.id || document.activeElement.value || document.activeElement.dataset.preset]);
    const press = async (selector, key = 'Enter') => {
      for (let i = 0; i < 80; i += 1) {
        if (await page.evaluate((s) => document.activeElement.matches(s), selector)) {
          await page.keyboard.press(key);
          return;
        }
        await page.keyboard.press('Tab');
      }
      throw new Error(`Tab never reached ${selector}`);
    };
    await press('[data-layer="ecal"][data-act="add"]');
    assert.deepEqual((await focused()).slice(0, 2), ['ecal', 'remove']); // focus follows the layer
    await press('[data-layer="tracker"][data-act="add"]');
    assert.deepEqual(await design(page), ['ecal', 'tracker']);
    await press('[data-layer="tracker"][data-act="in"]');
    assert.deepEqual(await design(page), ['tracker', 'ecal']);
    assert.deepEqual((await focused()).slice(0, 2), ['tracker', 'out']); // "in" is now disabled
    await press('#dd-particle input', 'ArrowRight');
    assert.equal(await page.locator('#dd-particle input:checked').getAttribute('value'), 'electron');
    await press('#dd-goal', 'T'); // type-ahead: "Tell an electron from a photon"
    assert.equal(await page.locator('#dd-goal').inputValue(), 'electron');
    assert.equal((await verdict(page))[0], 'true');
    await page.waitForFunction(() => /Goal met/.test(document.getElementById('view-status').textContent));
    await page.keyboard.press('Shift+Tab');
    for (let i = 0; i < 80 && !(await page.evaluate(() => document.activeElement.dataset.preset === 'cms')); i += 1) await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    assert.equal((await design(page)).length, 5);
    assert.equal((await focused())[2], 'cms');
  });

  await record('phone: no sideways scroll, 44 px targets, the picture fits', async (open) => {
    const page = await open('/atlas/view/design?dl=tracker.coil.ecal.hcal.muon&dg=neutrino', PHONE);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
    for (const target of await page.locator('.dd-root button, .dd-root select, .dd-choice').all()) {
      const box = await target.boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44, `${await target.innerText()} ${box.width}x${box.height}`);
      assert.ok(box.x >= 0 && box.x + box.width <= 360, 'inside the screen');
    }
    const picture = await page.locator('#dd-picture svg').boundingBox();
    assert.ok(picture.width > 280 && picture.x + picture.width <= 360, `${picture.width}`);
    await page.locator('#dd-particle input[value="neutrino"]').tap();
    assert.equal(await page.locator('#dd-results li').count(), 1);
  });

  await record('Save image: the drawing, its sentences and its source', async (open) => {
    const page = await open('/atlas/view/design?dl=tracker.coil.ecal&dg=neutrino');
    await clickMenu(page, '#export-btn');
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'Design a detector');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const png = fs.readFileSync(await (await promised).path());
    if (process.env.HEP_ATLAS_OUTPUT) {
      fs.mkdirSync(process.env.HEP_ATLAS_OUTPUT, { recursive: true });
      fs.writeFileSync(path.join(process.env.HEP_ATLAS_OUTPUT, 'design-export.png'), png);
    }
    assert.ok(png.length > 20000, `${png.length} bytes`);
    const lines = (await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join(' ');
    for (const part of [/rule-of-thumb drawing/, /1\. Tracker, 2\. Magnet coil/, /A neutrino gets through unseen/, /not met/, /Particle-flow/]) assert.match(lines, part);
    assert.equal(await page.locator('.export-holder').count(), 0);
  });

  await record('axe: both themes, laptop and phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const theme of ['standard', 'projector']) {
      for (const options of [DESKTOP, PHONE]) {
        const page = await open(`/atlas/view/design?dl=tracker.ecal.muon&dg=muon&theme=${theme}`, options);
        await page.locator('#view-method > summary').click();
        await page.evaluate(fs.readFileSync(axePath, 'utf8')); // (the page's CSP allows no script tag)
        const found = await page.evaluate(async () => (await window.axe.run('#view-host', {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 4).join(', ')}`));
        assert.deepEqual(found, [], `${theme} ${options.viewport.width}`);
        await page.context().close();
      }
    }
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} design checks passed`);
  process.exit(failed ? 1 : 0);
})();
