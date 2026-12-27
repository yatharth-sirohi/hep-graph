/* Things to do (models.md 4.1; BUILD_PLAN corrections 1, 9, 19 and 36): "Fire a particle"
   and the list of activities.
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_activities.cjs
   Uses the generated data tree. The test browser draws 3D in software: every check waits on
   state, never on a number of milliseconds (but for "nothing is drawn at rest").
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
const model = (slug) => read(`static/atlas/generated/models/${slug}.json`);
const axePath = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((dir) => path.join(dir, 'axe-core', 'axe.min.js')).find((file) => file && fs.existsSync(file));

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox' };
const KINDS = ['electron', 'photon', 'muon', 'pion', 'neutron', 'neutrino'];
const SENTENCES = {
  electron: 'The electron left a curved track and stopped in the electromagnetic calorimeter.',
  photon: 'The photon left no track. It stopped in the electromagnetic calorimeter.',
  muon: 'The muon went through everything and left hits in the muon system.',
  pion: 'The pion left a curved track and stopped in the hadron calorimeter.',
  neutron: 'The neutron left no track. It stopped in the hadron calorimeter.',
  neutrino: 'The neutrino left nothing. Physicists notice it only because some momentum is missing.',
};
const LAYERS = {
  cms: { electron: 'ecal-barrel', photon: 'ecal-barrel', pion: 'hcal-barrel', neutron: 'hcal-barrel' },
  atlas: { electron: 'lar-barrel', photon: 'lar-barrel', pion: 'tile-barrel', neutron: 'tile-barrel' },
};

const noWebGL = () => {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function patched(type, ...rest) {
    return type === 'webgl2' ? null : original.call(this, type, ...rest);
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
      if (ready && route.includes('/view/fire')) {
        await page.locator('.fp-root').waitFor();
        if (gl) await page.waitForFunction(() => window.__hepAtlasModel?.state.ready && window.__hepAtlasModel.state.view === 'fire');
        else await page.locator('.m3-flat svg').waitFor();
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
  const state = (page) => page.evaluate(() => window.__hepAtlasModel.state);
  const tracks = async (page) => (await state(page)).overlay?.tracks ?? [];
  const query = (page) => page.evaluate(() => {
    const all = Object.fromEntries(new URLSearchParams(window.location.search));
    delete all.y;
    return all;
  });
  const fire = async (page, kind) => {
    await page.locator(`#fp-kind input[value="${kind}"]`).check();
    await page.locator('#fp-fire').click();
  };
  const sentence = (page) => page.locator('.fp-sentence').innerText();

  await record('first load: nothing of the activities before one is opened', async (open) => {
    const page = await open('/atlas');
    await page.locator('#start-card').waitFor();
    await page.waitForLoadState('networkidle');
    // views/activity-rows.js alone is loaded: the search box finds each activity by its title and words
    // (registry.js), so it must stay a list of words that pulls nothing else in.
    assert.deepEqual(page.requested.filter((p) => /three|\/model3d|\/generated\/models\/|views\/(fire|activit(?!y-rows\.js))|model3d\.css/.test(p)), []);
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../static/atlas/js/views/activity-rows.js'), 'utf8'), /^\s*import\b|\bimport\(/m);
  });

  await record('six particles each end in the named layer, in both detectors', async (open) => {
    for (const slug of ['cms', 'atlas']) {
      const bundle = model(slug);
      const page = await open(`/atlas/view/fire/${slug}`);
      assert.equal(await page.locator('.view-title').innerText(), 'Fire a particle');
      for (const kind of KINDS) {
        await fire(page, kind);
        assert.equal(await sentence(page), SENTENCES[kind]);
        const track = (await tracks(page)).at(-1);
        assert.equal(track.kind, kind);
        const end = Math.hypot(...track.end);
        if (LAYERS[slug][kind]) {
          assert.equal(track.layer, LAYERS[slug][kind]);
          const { geom } = bundle.layers.find((l) => l.id === track.layer);
          assert.ok(end > geom.r0 && end < geom.r1, `${slug} ${kind} ends at ${end}, not in ${geom.r0}..${geom.r1}`);
        } else {
          assert.equal(track.layer, null);
          assert.ok(end > Math.max(...bundle.layers.filter((l) => l.role === 'muon_system' && l.geom.r1 && l.geom.z0 <= 0 && l.geom.z1 >= 0).map((l) => l.geom.r1)));
        }
        const radius = (await page.locator('.fp-radius').innerText()).replace(/\u00a0/g, ' ');
        if (['electron', 'muon', 'pion'].includes(kind)) {
          const tesla = bundle.field.find((f) => f.kind === 'solenoid').value;
          assert.equal(radius, `At 20 GeV in a ${tesla} T field the curve has a radius of ${Number((20 / (0.3 * tesla)).toPrecision(3))} m.`);
        } else {
          assert.match(radius, /no electric charge/);
          assert.match(await page.locator('.fp-latest').innerText(), /Dashed line: it leaves no track/);
        }
      }
      assert.equal(await page.locator('#fp-tracks li').count(), 6);
      const slice = (await state(page)).layers.map((l) => l.id);
      assert.ok(slice.includes('solenoid') && !slice.includes('pixel-endcaps') && !slice.includes('barrel-toroid'));
      assert.equal((await state(page)).cut, false);
      const { position, target } = (await state(page)).camera;
      assert.ok(Math.abs(position[0] - target[0]) < 1e-6 && Math.abs(position[1] - target[1]) < 1e-6 && position[2] > 1, 'end-on');
      await page.context().close();
    }
  });

  await record('the words, the sources and what is left out are on screen', async (open) => {
    const page = await open('/atlas/view/fire');
    const text = await page.locator('#view-body').innerText();
    for (const words of ['A simplified drawing, not a simulation.', 'What this leaves out', 'one particle at a time',
      'momentum times the speed of light', 'not which way', '3.8 T', 'The 2008 detector paper gives the design value, 4 T.',
      'inner diameter 6.3 m', 'about 3 GeV', 'The speed is not real']) {
      assert.ok(text.includes(words), words);
    }
    await page.locator('.fp-numbers .m3-evidence summary').click();
    await page.locator('.fp-numbers .claim-list').waitFor();
    const evidence = await page.locator('.fp-numbers .claim-list').innerText();
    for (const words of ['co-axial magnetic field of 3.8 T', 'amounting to about 3 GeV',
      'Muons and neutrinos traverse the calorimeters', 'Particle-flow reconstruction']) {
      assert.ok(evidence.includes(words), words);
    }
    assert.deepEqual(await page.locator('#fp-detector option').evaluateAll((o) => o.map((e) => e.value)), ['cms', 'alice', 'atlas', 'dune-far-detector-1', 'icecube', 'juno', 'katrin', 'lhcb', 'lz', 'nova-far-detector', 'pierre-auger-observatory', 'super-kamiokande']);
    await page.context().close(); // one 3D page at a time: the test browser draws in software
    const atlas = await open('/atlas/view/fire/atlas');
    assert.match(await atlas.locator('.fp-leaves').innerText(), /outer toroid magnets, which bend muons along the beam direction/);
    assert.equal(await atlas.locator('.fp-none').count(), 0);
    await atlas.context().close();
    const sno = await open('/atlas/view/fire/sno', DESKTOP, { ready: false });
    assert.match(await sno.locator('.fp-none').innerText(), /not offered here\. There is no sourced account/);
    await sno.context().close();
    const alice = await open('/atlas/view/fire/alice');
    await fire(alice, 'electron');
    assert.match(await sentence(alice), /Nothing here stops it\./);
    assert.match(await alice.locator('.fp-leaves').innerText(), /No calorimeter goes all the way round ALICE/);
  });

  await record('the address holds the last track; six at most; clear; another detector', async (open) => {
    const page = await open('/atlas/view/fire');
    assert.deepEqual(await query(page), {});
    await page.locator('#fp-charge input[value="1"]').check();
    await fire(page, 'muon');
    assert.deepEqual(await query(page), { fp: 'muon', fm: '20', fq: '1' });
    await fire(page, 'photon');
    assert.deepEqual(await query(page), { fp: 'photon', fm: '20' });
    assert.ok(await page.locator('#fp-charge').isHidden());
    for (let i = 0; i < 6; i++) await fire(page, 'neutrino');
    assert.equal(await page.locator('#fp-tracks li').count(), 6);
    assert.equal((await tracks(page)).length, 6);
    assert.deepEqual((await tracks(page)).map((t) => t.n), [3, 4, 5, 6, 7, 8]);
    await page.locator('#fp-clear').click();
    assert.equal(await page.locator('#fp-tracks li').count(), 0);
    assert.equal((await state(page)).overlay, null);
    assert.deepEqual(await query(page), {});

    await page.context().close();
    const linked = await open('/atlas/view/fire?fp=muon&fm=1&fq=1');
    assert.match(await sentence(linked), /turned back before reaching the hadron calorimeter/);
    assert.equal(await linked.locator('#fp-momentum').getAttribute('aria-valuetext'), '1 GeV');
    assert.equal(await linked.locator('#fp-kind input:checked').getAttribute('value'), 'muon');
    assert.equal(await linked.locator('#fp-charge input:checked').getAttribute('value'), '1');
    assert.equal((await tracks(linked))[0].charge, 1);
    await linked.locator('#fp-detector').selectOption('atlas');
    await linked.waitForFunction(() => location.pathname.endsWith('/fire/atlas')
      && window.__hepAtlasModel?.state.slugs[0] === 'atlas' && window.__hepAtlasModel.state.overlay);
    assert.equal(await sentence(linked), 'The muon ran out of energy before the muon system.');
    assert.deepEqual(await query(linked), { fp: 'muon', fm: '1', fq: '1' });
    await linked.goBack();
    await linked.waitForFunction(() => window.__hepAtlasModel?.state.slugs[0] === 'cms' && window.__hepAtlasModel.state.overlay);
    assert.match(await sentence(linked), /turned back/);
  });

  await record('keyboard only: choose, set the energy, fire, pick a part', async (open) => {
    const page = await open('/atlas/view/fire');
    await page.locator('#view-title').focus();
    const tabTo = async (selector) => {
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab');
        if (await page.evaluate((s) => document.activeElement.matches(s), selector)) return;
      }
      throw new Error(`Tab never reached ${selector}`);
    };
    await tabTo('#fp-kind input');
    await page.keyboard.press('ArrowLeft'); // muon -> photon
    await tabTo('#fp-momentum');
    await page.keyboard.press('Home');
    await tabTo('#fp-fire');
    await page.keyboard.press('Enter');
    assert.match(await sentence(page), /^The photon left no track/);
    assert.equal((await tracks(page))[0].energy, 0.5);
    await page.waitForFunction(() => /Track 1\. Photon, 0\.5 GeV\./.test(document.querySelector('#view-status').textContent));
    await tabTo('.m3-pick');
    await page.keyboard.press('Enter');
    assert.ok(await page.locator('.m3-panel').isVisible());
    assert.equal((await state(page)).selected, 'pixel-barrel');
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('.m3-panel').isHidden());
    assert.ok(page.url().includes('/view/fire'), 'Escape let go of the part and stayed on the page');
  });

  await record('motion: drawn over frames, or at once when less motion is asked, and nothing at rest', async (open) => {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const page = await open('/atlas/view/fire', { ...DESKTOP, reducedMotion });
      const before = (await state(page)).renders;
      await fire(page, 'muon');
      // at rest: no new picture over a second
      await page.waitForFunction(() => new Promise((done) => {
        const was = window.__hepAtlasModel.state.renders;
        setTimeout(() => done(window.__hepAtlasModel.state.renders === was), 1000);
      }));
      const drawn = (await state(page)).renders - before;
      if (reducedMotion === 'reduce') assert.ok(drawn <= 3, `${drawn} pictures with less motion asked`);
      else assert.ok(drawn >= 2, `${drawn} pictures for the animation`);
      await page.context().close();
    }
  });

  await record('without WebGL: the flat drawing holds the same paths, and no three.js', async (open) => {
    const page = await open('/atlas/view/fire', DESKTOP, { gl: false });
    assert.equal(await page.locator('.m3-flat svg [data-path]').count(), 0);
    await fire(page, 'neutrino');
    assert.equal(await page.locator('.m3-flat svg [data-path]').count(), 1);
    await fire(page, 'muon');
    assert.equal(await page.locator('.m3-flat svg [data-path]').count(), 2 + 2 * 2); // the path and two hit crosses
    assert.match(await page.locator('.m3-fallback-words').innerText(), /cannot show the 3D view/);
    assert.deepEqual(page.requested.filter((p) => /three/.test(p)), []);
  });

  await record('phone: no sideways scroll, 44 px controls, the picture comes into view', async (open) => {
    const page = await open('/atlas/view/fire', PHONE);
    await page.locator('#fp-fire').tap();
    const sizes = await page.locator('.fp-choice:visible, #fp-fire, #fp-clear, #fp-momentum, #fp-detector, #fp-zoom, .m3-pick')
      .evaluateAll((all) => all.map((e) => [e.id || e.textContent, e.getBoundingClientRect().height]));
    for (const [what, height] of sizes) assert.ok(height >= 43.5, `${what} is ${height} px`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth
      && document.querySelector('#view-host').scrollWidth <= window.innerWidth));
    await page.waitForFunction(() => {
      const box = document.querySelector('#fp-stage').getBoundingClientRect();
      return box.top < window.innerHeight * 0.75 && box.bottom > window.innerHeight * 0.25;
    });
    assert.equal(await page.locator('#fp-stage canvas').evaluate((c) => getComputedStyle(c).touchAction), 'auto');
  });

  await record('zoom, themes and Save image', async (open) => {
    const page = await open('/atlas/view/fire');
    await fire(page, 'electron');
    const far = (await state(page)).camera.position[2];
    await page.locator('#fp-zoom').click();
    // Closer, and still centred on the beam: the hadron calorimeter fills the picture.
    await page.waitForFunction((z) => window.__hepAtlasModel.state.camera.position[2] < z * 0.6, far);
    // The move there is animated: read where it ends, not a picture on the way.
    await page.waitForFunction(() => new Promise((done) => {
      const was = window.__hepAtlasModel.state.renders;
      setTimeout(() => done(window.__hepAtlasModel.state.renders === was), 1000);
    }));
    const { target } = (await state(page)).camera;
    assert.ok(Math.hypot(target[0], target[1]) < 0.01, `zoomed in on ${target}`);
    await page.locator('#fp-zoom').click();
    await page.waitForFunction((z) => Math.abs(window.__hepAtlasModel.state.camera.position[2] - z) < z * 0.01, far);
    const dark = (await state(page)).background;
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'projector');
      document.dispatchEvent(new CustomEvent('atlas:themechange'));
    });
    await page.waitForFunction((was) => window.__hepAtlasModel.state.background !== was, dark);
    assert.equal((await tracks(page)).length, 1);
    await clickMenu(page, '#export-btn'); // Save image is in the header's Menu
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'Fire a particle');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    assert.ok(fs.statSync(await (await promised).path()).size > 5000);
    const lines = (await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join('\n');
    assert.match(lines, /not a simulation/);
    assert.match(lines, /electromagnetic calorimeter\./);
    assert.match(lines, /Source: Particle-flow reconstruction/);
    assert.equal(await page.locator('.export-holder').count(), 0);
  });

  await record('the list of things to do leads to Fire a particle; search finds both', async (open) => {
    const page = await open('/atlas/view/activities', DESKTOP, { ready: false });
    await page.locator('.act-cards a').first().waitFor();
    assert.equal(await page.locator('.view-title').innerText(), 'Things to do');
    const rows = await page.evaluate(async () => (await import('/atlas/js/views/activity-rows.js')).ACTIVITY_ROWS);
    assert.deepEqual(await page.locator('.act-cards a').evaluateAll((a) => a.map((e) => e.getAttribute('href'))), rows.map((r) => r.href));
    await page.locator('[data-activity="fire"]').click();
    await page.locator('.fp-root').waitFor();
    assert.ok(new URL(page.url()).pathname.endsWith('/atlas/view/fire'));
    for (const [words, name] of [['things to do', 'Things to do'], ['fire a particle', 'Fire a particle']]) {
      await page.locator('#atlas-search').fill(words);
      await page.locator('#search-results li', { hasText: name }).first().waitFor();
    }
  });

  await record('axe: the page with tracks and evidence open, the flat drawing and the list, both themes', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    const source = fs.readFileSync(axePath, 'utf8');
    for (const theme of ['', '?theme=projector']) {
      for (const [route, gl] of [['/atlas/view/fire', true], ['/atlas/view/fire/atlas', false], ['/atlas/view/activities', true]]) {
        const page = await open(route + theme, DESKTOP, { gl });
        if (route.includes('fire')) {
          await fire(page, 'muon');
          await page.locator('.fp-numbers .m3-evidence summary').click();
          await page.locator('.fp-numbers .claim-list').waitFor();
          await page.locator('.m3-pick').first().click();
        } else await page.locator('.act-cards a').first().waitFor();
        await page.evaluate(source); // (the page's CSP allows no script tag)
        const found = await page.evaluate(async () => (await window.axe.run('#view-host', {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`));
        assert.deepEqual(found, [], `${route}${theme}`);
        await page.context().close();
      }
    }
  });

  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} passed`);
  process.exit(results.every(Boolean) ? 0 : 1);
})();
