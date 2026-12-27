/* "Ride the beam" (views/ride.js; models 5.2, build plan correction 11).
     HEP_URL=http://127.0.0.1:8899 node tests/browser_atlas_ride.cjs
   Uses the generated data tree. The test browser draws 3D in software: every check waits on
   state, never on a number of milliseconds, and nothing is asserted about frame rate.
   HEP_ONLY="words" runs only the checks whose name holds them. */
const assert = require('node:assert/strict');
const { clickMenu } = require('./browser_support/atlas_shell.cjs');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit, firefox } = require('playwright');

const base = process.env.HEP_URL || 'http://127.0.0.1:8790';
const engine = process.env.HEP_BROWSER || 'chromium';
const only = process.env.HEP_ONLY || '';
const root = path.join(__dirname, '..');
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const axePath = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((dir) => path.join(dir, 'axe-core', 'axe.min.js')).find((file) => file && fs.existsSync(file));

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox' };
const CHAIN = ['linac4', 'psb', 'ps', 'sps', 'lhc'];
const metres = (q) => q.value * { m: 1, km: 1000 }[q.unit];
const sourced = (slug) => metres(read(`data/atlas/accelerators/${slug}.json`).specs[slug === 'linac4' ? 'length' : 'circumference']);

const noWebGL = () => {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function patched(type, ...rest) {
    return type.startsWith('webgl') ? null : original.call(this, type, ...rest);
  };
};

(async () => {
  const browser = await { chromium, webkit, firefox }[engine].launch();
  const results = [];
  async function record(name, fn) {
    if (only && !name.includes(only)) return;
    const contexts = [];
    const errors = [];
    const open = async (route, options = DESKTOP, { gl = true, ready = true } = {}) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      if (!gl) await context.addInitScript(noWebGL);
      const page = await context.newPage();
      page.setDefaultTimeout(90000);
      page.on('pageerror', (error) => errors.push(error.message));
      page.requested = [];
      page.on('request', (request) => page.requested.push(new URL(request.url()).pathname));
      await page.goto(base + route);
      if (ready) await page.locator('.ride[data-stop]').waitFor();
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
  const attr = (page, name) => page.locator('.ride').getAttribute(name);
  const heading = (page) => page.locator('#ride-stop-title').innerText();
  const card = (page) => page.locator('.ride-stop').innerText();
  const noSideways = async (page, what) => {
    const over = await page.evaluate(() => {
      const host = document.querySelector('#view-host');
      return Math.max(host.scrollWidth - host.clientWidth, document.documentElement.scrollWidth - window.innerWidth);
    });
    assert.ok(over <= 0, `${what} scrolls sideways by ${over} px`);
  };

  await record('proton: the camera rides each ring at its sourced length, stop by stop to the collision', async (open) => {
    const page = await open('/atlas/view/ride/lhc');
    assert.equal(await page.title(), 'Ride the beam: a proton to a collision · HEP Atlas');
    let before = 0;
    const energies = ['160 MeV', '2 GeV', 'up to 26 GeV', 'up to 450 GeV', '6.8 TeV per beam'];
    for (const [i, slug] of CHAIN.entries()) {
      const seen = await page.evaluate(() => window.__hepAtlasRide());
      assert.equal(seen.segment, `accelerator:${slug}`);
      assert.ok(Math.abs(seen.pathLength / sourced(slug) - 1) <= 0.01, `${slug}: the path is ${seen.pathLength} m`);
      assert.match(await card(page), new RegExp(`Energy on the way out\\s+${energies[i]}`));
      assert.ok((await page.locator('.ride-readout').innerText()).includes(slug === 'linac4' ? '0 m ridden' : 'ridden of'));
      before += sourced(slug);
      await page.locator('#ride-next').click();
    }
    assert.equal(await heading(page), 'Collision');
    assert.match(await card(page), /13\.6 TeV/);
    assert.ok((await card(page)).includes(`${(before / 1000).toFixed(1)} km`), 'the distance ridden is the lengths added up');
    assert.ok(await page.locator('.ride-flash').isVisible());
    assert.equal(await page.locator('#ride-next').getAttribute('aria-disabled'), 'true');
    assert.equal(new URL(page.url()).searchParams.get('rs'), '6');
    await page.getByRole('link', { name: 'Walk into the ATLAS detector' }).click();
    await page.waitForURL(/view\/model\/atlas/);
    await page.goBack();
    await page.locator('.ride[data-stop="5"]').waitFor();
  });

  await record('proton: play moves the camera along the path, and stops when told', async (open) => {
    const page = await open('/atlas/view/ride/lhc');
    const first = await page.evaluate(() => window.__hepAtlasRide());
    await page.locator('#ride-play').click();
    await page.waitForFunction(() => window.__hepAtlasRide().distance > 5);
    await page.locator('#ride-play').click();
    assert.equal(await attr(page, 'data-playing'), 'false');
    const moved = await page.evaluate(() => window.__hepAtlasRide());
    assert.ok(moved.renders > first.renders);
    // On Linac4's straight line the camera is as far from where it began as it has ridden.
    assert.ok(Math.abs(Math.hypot(moved.camera[0] - first.camera[0], moved.camera[2] - first.camera[2]) - moved.distance) < 0.01);
    // Nothing draws while the ride stands still.
    const still = await page.evaluate(() => new Promise((done) => {
      requestAnimationFrame(() => requestAnimationFrame(() => done(window.__hepAtlasRide().renders)));
    }));
    assert.equal(still, moved.renders);
  });

  await record('keyboard: the buttons and the slider drive both rides', async (open) => {
    for (const route of ['/atlas/view/ride/lhc', '/atlas/view/ride/numi~1']) {
      const page = await open(route);
      await page.locator('#ride-next').focus();
      await page.keyboard.press('Enter');
      assert.equal(await attr(page, 'data-stop'), '1', route);
      await page.locator('#ride-slider').focus();
      await page.keyboard.press('End');
      assert.equal(await heading(page), route.endsWith('lhc') ? 'Collision' : 'Arrival at NOvA');
      await page.keyboard.press('Home');
      assert.equal(await attr(page, 'data-stop'), '0', route);
      await page.locator('.ride-all [data-stop="2"]').focus();
      await page.keyboard.press('Enter');
      assert.equal(await attr(page, 'data-stop'), '2', route);
      assert.equal(await page.locator('.ride-all [aria-current="step"]').getAttribute('data-stop'), '2');
      await page.context().close();
    }
  });

  await record('reduced motion: stop by stop, nothing moves by itself', async (open) => {
    for (const route of ['/atlas/view/ride/lhc', '/atlas/view/ride/lbnf']) {
      const page = await open(route, { ...DESKTOP, reducedMotion: 'reduce' });
      assert.equal(await page.locator('#ride-play').isVisible(), false);
      await page.locator('#ride-next').click();
      assert.equal(await attr(page, 'data-u'), '1.000');
      const later = await page.evaluate(() => new Promise((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done(document.querySelector('.ride').dataset.u)));
      }));
      assert.equal(later, '1.000', route);
      await page.context().close();
    }
  });

  await record('neutrino: the chord is the baseline, the depth is computed from it, to NOvA and DUNE', async (open) => {
    const radius = read('data/atlas/models/ride-facts.json').facts.earth_radius.value;
    for (const [route, beam, row, far] of [['numi~1', 'numi', 1, 'NOvA'], ['lbnf', 'lbnf', 0, 'SURF'],
      ['j-parc-neutrino', 'j-parc-neutrino', 0, 'Kamioka']]) {
      const chord = read(`data/atlas/beamlines/${beam}.json`).baselines[row].distance.value;
      const deep = radius - Math.sqrt(radius ** 2 - (chord / 2) ** 2);
      const page = await open(`/atlas/view/ride/${route}?rs=3`);
      assert.equal(await heading(page), 'The deepest point');
      assert.ok((await card(page)).includes(`${deep.toFixed(deep < 10 ? 2 : 1)} km below the surface`), `${route}: ${deep}`);
      assert.match(await card(page), /computed: R − √\(R² − \(c\/2\)²\)/);
      assert.match(await page.locator('.ride-readout').innerText(), new RegExp(`${(chord / 2).toFixed(0)} of ${chord.toFixed(0)} km`));
      assert.ok((await page.locator('.ride-section').textContent()).includes(far));
      assert.match(await page.locator('.ride-section').textContent(), /Depth stretched ×\d+/);
      // Half way along the chord, the dot is half way across the drawing.
      const share = await page.evaluate(() => {
        const [dot] = document.querySelectorAll('.ride-section .ride-dot');
        const [a, b] = [...document.querySelectorAll('.ride-section .ride-end')].map((c) => Number(c.getAttribute('cx')));
        return (Number(dot.getAttribute('cx')) - a) / (b - a);
      });
      assert.ok(Math.abs(share - 0.5) < 0.001, `${route}: ${share}`);
      assert.match(await page.locator('.ride-leaves').innerText(), /What this leaves out/);
      assert.match(await page.locator('.ride-leaves').innerText(), /slowed enormously/);
      assert.ok(await page.locator('.ride-leaves li').first().isVisible(), 'the list is open');
      assert.ok(!page.requested.some((p) => p.includes('ride-3d')), 'no tunnel code for a neutrino');
      await page.context().close();
    }
    // NuMI still runs, but MINOS, the far detector of its first row, has finished.
    const minos = await open('/atlas/view/ride/numi?rs=4');
    assert.match(await minos.locator('.ride-lead').innerText(), /MINOS has stopped taking data\. This ride shows a neutrino from the years when it ran\./);
    assert.match(await card(minos), /left a mark in the detector/);
    await minos.context().close();
    const dune = await open('/atlas/view/ride/lbnf');
    assert.match(await dune.locator('.ride-lead').innerText(), /under construction: no neutrino has made this trip yet/);
    // J-PARC's beam runs: only Hyper-K, at the far end of the second row, is being built.
    const hk = await open('/atlas/view/ride/j-parc-neutrino~1?rs=4');
    const lead = await hk.locator('.ride-lead').innerText();
    assert.match(lead, /Hyper-K is under construction: it has recorded none of these neutrinos yet/);
    assert.ok(!lead.includes('This beam is'), lead);
    assert.match(await card(hk), /will leave a mark in it/);
    // The depth bar crosses neither a site's dot nor its name.
    const crossed = await hk.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const bar = box(document.querySelectorAll('.ride-section .ride-scale')[1]);
      return [...document.querySelectorAll('.ride-section .ride-end, .ride-section text')].filter((el) => {
        const b = box(el);
        return b.left < bar.right && b.right > bar.left && b.top < bar.bottom && b.bottom > bar.top;
      }).map((el) => el.textContent);
    });
    assert.deepEqual(crossed, []);
  });

  await record('arrival: only the detectors of the beam’s own experiments are linked', async (open) => {
    for (const [route, wanted] of [['kek-neutrino', ['super-kamiokande']], ['cngs', ['opera']],
      ['j-parc-neutrino', ['super-kamiokande']], ['numi', ['minos-far-detector']], ['numi~1', ['nova-far-detector']]]) {
      const page = await open(`/atlas/view/ride/${route}?rs=4`);
      const linked = await page.locator('.ride-stop .ride-links a').evaluateAll((links) => links
        .map((a) => new URL(a.href).pathname).filter((p) => /\/(model|detector)\//.test(p)).map((p) => p.split('/').at(-1)));
      assert.deepEqual(linked.sort(), wanted, route);
      await page.context().close();
    }
  });

  await record('every number can be traced: the sources of a stop, and a failure to load them', async (open) => {
    const page = await open('/atlas/view/ride/numi~1?rs=3');
    await page.locator('.ride-evidence summary').click();
    await page.locator('.ride-evidence .claim-group').first().waitFor();
    const words = await page.locator('.ride-evidence').innerText();
    assert.match(words, /30 km/);
    assert.match(words, /averages about 30 km/);
    assert.match(words, /Volumetric mean radius \(km\) 6371\.000/);
    // An open page goes on drawing the globe behind it: close each before the next.
    await page.context().close();
    const proton = await open('/atlas/view/ride/lhc?rs=5');
    await proton.locator('.ride-evidence summary').click();
    await proton.locator('.ride-evidence .claim-group').first().waitFor();
    assert.match(await proton.locator('.ride-evidence').innerText(), /Circumference 26 659 m/);
  });

  await record('pages: a missing beam says so, search finds a ride, the other rides are linked', async (open) => {
    const page = await open('/atlas/view/ride/numi~1');
    await page.locator('.ride-pick summary').click();
    await page.locator('.ride-pick a', { hasText: 'Fermilab → SURF' }).click();
    await page.waitForURL(/view\/ride\/lbnf/);
    await page.locator('.ride[data-stop]').waitFor();
    await page.locator('#atlas-search').fill('ride a beam');
    await page.getByRole('option', { name: /Ride the beam: a proton/ }).first().click();
    await page.waitForURL(/view\/ride\/lhc/);
    const missing = await open('/atlas/view/ride/nothing', DESKTOP, { ready: false });
    await missing.locator('.view-error').waitFor();
    assert.match(await missing.locator('.view-error').innerText(), /no beamline called/);
  });

  await record('without WebGL the map follows the proton, and three.js is not asked to draw', async (open) => {
    const page = await open('/atlas/view/ride/lhc', DESKTOP, { gl: false });
    assert.match(await page.locator('.ride-webgl').innerText(), /cannot be drawn on this device/);
    const dot = () => page.locator('.ride-strip .ride-map-dot').first().getAttribute('cx');
    const at = await dot();
    await page.locator('#ride-next').click();
    await page.locator('#ride-next').click();
    assert.notEqual(await dot(), at);
    assert.equal(await page.locator('.ride-stage canvas').count(), 0);
  });

  await record('Save image: a picture of each ride with its words and sources', async (open) => {
    for (const [route, name] of [['/atlas/view/ride/lhc?rs=5', 'lhc'], ['/atlas/view/ride/numi~1?rs=3', 'nova']]) {
      const page = await open(route);
      await clickMenu(page, '#export-btn'); // Save image is in the header's Menu
      await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
        && window.__hepAtlasExport?.last?.title === 'Ride the beam');
      const promised = page.waitForEvent('download');
      await page.locator('.export-download').click();
      const png = fs.readFileSync(await (await promised).path());
      if (process.env.HEP_ATLAS_OUTPUT) {
        fs.mkdirSync(process.env.HEP_ATLAS_OUTPUT, { recursive: true });
        fs.writeFileSync(path.join(process.env.HEP_ATLAS_OUTPUT, `ride-export-${name}.png`), png);
      }
      assert.ok(png.length > 20000, `${name}: a picture of ${png.length} bytes`);
      const lines = (await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join('\n');
      assert.match(lines, /Illustration/);
      assert.match(lines, /Source: .+ https?:/);
      assert.equal(await page.locator('.export-holder').count(), 0, 'the holder is removed');
    }
  });

  await record('phone: nothing scrolls sideways and every control is big enough to touch', async (open) => {
    for (const route of ['/atlas/view/ride/lhc', '/atlas/view/ride/lbnf']) {
      const page = await open(route, PHONE);
      await noSideways(page, route);
      // The picture begins near the top, not below the first screenful of words.
      assert.ok((await page.locator('.ride-stage').boundingBox()).y < 360, `${route}: the picture starts too low`);
      for (const selector of ['#ride-prev', '#ride-play', '#ride-next', '#ride-slider', '.ride-pick summary',
        '.ride-evidence summary']) {
        const box = await page.locator(selector).boundingBox();
        assert.ok(box.height >= 44 && box.width >= 44, `${route} ${selector} is ${box.width} x ${box.height}`);
      }
      // The play button can be pressed as the page opens: the bars at the foot do not cover it.
      assert.ok(await page.locator('#ride-play').evaluate((button) => {
        const b = button.getBoundingClientRect();
        return [b.top + 2, b.bottom - 2].every((y) => document.elementFromPoint(b.left + b.width / 2, y) === button);
      }), `${route}: the play button is below the first screen`);
      await page.locator('#ride-next').tap();
      assert.equal(await attr(page, 'data-stop'), '1');
      // Turned on its side the page is wide again, and the whole Earth goes back beside the section.
      if (route.endsWith('lbnf')) {
        assert.equal(await page.locator('.ride-stage .ride-globe').count(), 0);
        await page.setViewportSize({ width: 780, height: 360 });
        await page.locator('.ride-stage .ride-globe').waitFor();
      }
      await page.context().close();
    }
  });

  await record('projector: the section’s words are large; no close-up repeats the LHC’s own map', async (open) => {
    const far = await open('/atlas/view/ride/numi~1?theme=projector');
    const sizes = await far.evaluate(() => [...document.querySelectorAll('.ride-section text, .ride-globe text')]
      .map((el) => parseFloat(getComputedStyle(el).fontSize) * el.getScreenCTM().a));
    assert.ok(sizes.length > 5 && Math.min(...sizes) >= 16.5, `the smallest words are ${Math.min(...sizes)} px`);
    await far.context().close();
    const page = await open('/atlas/view/ride/lhc');
    const close = page.locator('.ride-strip figure').nth(1);
    await close.waitFor();
    for (const [stop, shown] of [[0, true], [3, true], [4, false], [5, false], [1, true]]) {
      await page.goto(`${page.url().split('?')[0]}?rs=${stop + 1}`);
      await page.locator('.ride-strip figure').first().waitFor();
      assert.equal(await close.isVisible(), shown, `stop ${stop + 1}`);
    }
    await page.context().close();
  });

  await record('axe: both rides, evidence open, both themes', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const theme of ['standard', 'projector']) {
      for (const route of ['/atlas/view/ride/lhc?rs=6', '/atlas/view/ride/numi~1?rs=3']) {
        const page = await open(`${route}&theme=${theme}`);
        await page.locator('.ride-pick summary').click();
        await page.locator('.ride-evidence summary').click();
        await page.locator('.ride-evidence .claim-group').first().waitFor();
        await page.evaluate(fs.readFileSync(axePath, 'utf8')); // (the page's CSP allows no script tag)
        const found = await page.evaluate(async () => (await window.axe.run('#view-host', {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 4).join(', ')}`));
        assert.deepEqual(found, [], `${route} ${theme}`);
        await page.context().close();
      }
    }
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} ride checks passed`);
  process.exit(failed ? 1 : 0);
})();
