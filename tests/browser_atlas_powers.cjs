/* Powers of ten, /atlas/view/powers (BUILD_PLAN correction 10).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_powers.cjs
   Uses the generated data tree. The sizes are read from the authored data files here, and
   the drawing is measured against its own scale bar, not against anything the page says
   about itself. Every check waits on state, never on a number of milliseconds.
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
const PROJECTOR = { viewport: { width: 1920, height: 1080 } };

// ---- the sizes, from the authored files
const lengths = read('data/atlas/models/powers-of-ten.json');
const cms = read('data/atlas/detectors/cms.json').specs;
const lhc = read('data/atlas/accelerators/lhc.json').specs;
const TRUE = {
  person: [1.8],
  detector: [cms.length.value, cms.diameter.value],
  cavern: [lengths.cavern.length.value, lengths.cavern.height.value],
  ring: [lhc.circumference.value],
  earth: [lengths.earth.mean_radius.value * 1000],
};
assert.equal(lengths.earth.mean_radius.unit, 'km');
const IDS = Object.keys(TRUE);

(async () => {
  const browser = await { chromium, webkit, firefox }[engine].launch();
  const results = [];
  async function record(name, fn) {
    if (only && !name.includes(only)) return;
    const contexts = [];
    const errors = [];
    const open = async (route = '/atlas/view/powers', options = DESKTOP) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(90000);
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      page.requested = [];
      page.on('request', (request) => page.requested.push(new URL(request.url()).pathname));
      await page.goto(base + route);
      if (route.includes('/view/powers')) await page.locator('#pw-stage svg').waitFor();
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

  /** What is on the picture: the zoom, the scale bar, and each object's drawn size in pixels. */
  const measure = (page) => page.evaluate(() => {
    const svg = document.querySelector('#pw-stage svg');
    const bar = svg.querySelector('[data-scalebar]');
    const objects = {};
    for (const el of svg.querySelectorAll('[data-object]')) {
      const box = el.getBBox();
      const id = el.dataset.object;
      objects[id] = id === 'person' ? [box.height] : id === 'ring' ? [el.getTotalLength()]
        : id === 'earth' ? [box.width / 2] : [box.width, box.height];
    }
    return {
      pt: Number(svg.dataset.pt),
      side: Math.min(svg.viewBox.baseVal.width, svg.viewBox.baseVal.height),
      width: svg.viewBox.baseVal.width,
      height: svg.viewBox.baseVal.height,
      barPx: bar.getBBox().width,
      barM: Number(bar.dataset.scalebar),
      barText: svg.querySelector('[data-scaletext]').textContent,
      span: svg.querySelector('[data-span]').textContent,
      objects,
      middles: Object.fromEntries([...svg.querySelectorAll('[data-object]')].map((el) => {
        const b = el.getBBox();
        return [el.dataset.object, [b.x + b.width / 2, b.y + b.height / 2]];
      })),
      labels: Object.fromEntries([...svg.querySelectorAll('[data-label]')].map((el) => [el.dataset.label, el.textContent])),
    };
  });
  /** Every object on the picture is its sourced size at the scale bar's scale. */
  function toScale(seen, what) {
    const text = /^([\d.,]+) (m|km)$/.exec(seen.barText);
    assert.ok(text, `${what}: the scale bar says ${seen.barText}`);
    assert.equal(Number(text[1].replace(/,/g, '')) * (text[2] === 'km' ? 1000 : 1), seen.barM, `${what}: the bar's words`);
    const k = seen.barPx / seen.barM; // pixels for each metre
    assert.ok(Math.abs(k / (seen.side / 10 ** seen.pt) - 1) < 0.02, `${what}: the scale is not the zoom's`);
    // "... across" in the corner is the picture's width, whichever side of it is the shorter.
    const span = /^([\d.,]+) (m|km) across$/.exec(seen.span);
    assert.ok(span, `${what}: the corner says ${seen.span}`);
    const said = Number(span[1].replace(/,/g, '')) * (span[2] === 'km' ? 1000 : 1);
    assert.ok(Math.abs(said / (seen.width / k) - 1) < 0.02, `${what}: ${seen.span}, but the picture is ${seen.width / k} m wide`);
    for (const [id, drawn] of Object.entries(seen.objects)) {
      TRUE[id].forEach((metres, i) => {
        const got = drawn[i] / k;
        // (the ring is a many-sided line, the others plain shapes)
        const slack = (id === 'ring' ? 0.002 : 0.001) * metres + 0.6 / k;
        assert.ok(Math.abs(got - metres) <= slack, `${what}: ${id} is drawn ${got} m, sourced ${metres} m`);
      });
    }
  }
  const at = async (page, id) => {
    await page.locator(`.pw-stops [data-stop="${id}"]`).click();
    await page.waitForFunction((id) => document.querySelector('#pw-card').dataset.object === id
      && document.querySelector('.pw-card .pw-where').textContent === 'At this zoom', id);
  };

  await record('first load: nothing of the zoom before it is opened', async (open) => {
    const page = await open('/atlas');
    await page.locator('#start-card').waitFor();
    await page.waitForLoadState('networkidle');
    assert.deepEqual(page.requested.filter((p) => /powers|\/model3d|\/generated\/models\//.test(p)), []);
  });

  for (const [size, options, theme] of [['laptop', DESKTOP, ''], ['phone', PHONE, ''], ['projector', PROJECTOR, '?theme=projector'], ['phone projector', PHONE, '?theme=projector']]) {
    await record(`to scale at five zooms and half-way, ${size}`, async (open) => {
      const page = await open(`/atlas/view/powers${theme}`, { ...options, reducedMotion: 'reduce' });
      const pts = [];
      for (const id of IDS) {
        await at(page, id);
        const seen = await measure(page);
        pts.push(seen.pt);
        assert.ok(seen.objects[id], `${id} is drawn at its own zoom`);
        const extent = id === 'ring' ? seen.objects.ring[0] / Math.PI : Math.max(...seen.objects[id]) * (id === 'earth' ? 2 : 1);
        assert.ok(extent > 0.4 * seen.side && extent < 0.9 * seen.side, `${id} fills ${extent / seen.side}`);
        const [x, y] = seen.middles[id];
        assert.ok(x > 0 && x < seen.width && y > 0 && y < seen.height, `${id} is in the picture`);
        toScale(seen, `${size} ${id}`);
      }
      assert.ok(pts.every((v, i) => !i || v > pts[i - 1]), `the stops go outwards: ${pts}`);
      for (let i = 1; i < pts.length; i++) {
        const middle = (pts[i] + pts[i - 1]) / 2;
        await page.locator('#pw-zoom').fill(String(Number(middle.toFixed(2))));
        const seen = await measure(page);
        assert.ok(Math.abs(seen.pt - middle) <= 0.01);
        assert.match(await page.locator('.pw-where').innerText(), /^(Between|At)/);
        toScale(seen, `${size} between ${IDS[i - 1]} and ${IDS[i]}`);
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, 'no sideways scroll');
      const names = () => page.evaluate(() => {
        const found = [...document.querySelectorAll('#pw-stage svg [data-label]')].map((t) => [t.dataset.label, t.getBoundingClientRect()]);
        return found.flatMap(([a, p], i) => found.slice(i + 1).filter(([, q]) => p.left < q.right && q.left < p.right
          && p.top < q.bottom - 2 && q.top < p.bottom - 2).map(([b]) => `${a} over ${b}`));
      });
      for (let pt = 0.4; pt < 7.45; pt += 0.1) {
        await page.locator('#pw-zoom').fill(String(Number(pt.toFixed(2))));
        assert.deepEqual(await names(), [], `names at ${pt.toFixed(2)}`);
      }
    });
  }

  await record('one continuous zoom from end to end: every object appears, the scale bar keeps counting', async (open) => {
    const page = await open('/atlas/view/powers', { ...DESKTOP, reducedMotion: 'reduce' });
    const stage = page.locator('#pw-stage');
    await stage.focus();
    await page.keyboard.press('Home');
    const met = new Set();
    let last = await measure(page);
    let steps = 0;
    for (;;) {
      Object.keys(last.objects).forEach((id) => met.add(id));
      toScale(last, `pt ${last.pt}`);
      await page.keyboard.press(steps % 2 ? '-' : 'ArrowRight');
      const next = await measure(page);
      if (next.pt === last.pt) break;
      assert.ok(next.pt > last.pt && next.pt - last.pt < 0.11, `from ${last.pt} to ${next.pt}`);
      assert.ok(next.barPx > 20 && next.barPx <= 221, `the bar is ${next.barPx} px`);
      assert.ok(next.barM >= last.barM, 'the bar never counts backwards');
      // No zoom leaves the picture empty.
      assert.ok(Object.keys(next.objects).length > 0, `nothing drawn at ${next.pt}`);
      last = next;
      steps += 1;
      assert.ok(steps < 200);
    }
    assert.ok(steps > 60);
    assert.deepEqual([...met].sort(), [...IDS].sort());
  });

  await record('the Earth comes in by degrees, not all at once', async (open) => {
    const page = await open('/atlas/view/powers?pt=5', { ...DESKTOP, reducedMotion: 'reduce' });
    let last = 0;
    for (let i = 0; i <= 12; i++) {
      await page.locator('#pw-zoom').fill(String(Number((5.1 + i * 0.1).toFixed(2))));
      const seen = await page.evaluate(() => {
        const earth = document.querySelector('#pw-stage [data-object="earth"]');
        return earth ? Number(earth.parentNode.getAttribute('opacity') ?? 1) : 0;
      });
      assert.ok(seen >= last && seen - last <= 0.25, `at ${5.1 + i * 0.1}: ${last} to ${seen}`);
      last = seen;
    }
    assert.equal(last, 1);
  });

  await record('each caption gives the size with its source and quote', async (open) => {
    const page = await open('/atlas/view/powers', { ...DESKTOP, reducedMotion: 'reduce' });
    const want = {
      detector: [/21\.6 m long, 14\.6 m across/, /a length of 21\.6 m, a diameter of 14\.6 m/],
      cavern: [/53 m long, 24\.3 m wide, 24\.5 m high/, /Length: 53 m Span: 24\.3 m Height: 24\.5 m/],
      ring: [/26 659 m round/, /Circumference 26 659 m/],
      earth: [/6371 km in radius/, /Volumetric mean radius \(km\) 6371\.000/],
    };
    await at(page, 'person');
    assert.match(await page.locator('#pw-card').innerText(), /1\.8 m tall \(nominal\)[\s\S]*not a measurement/);
    for (const [id, [words, quote]] of Object.entries(want)) {
      await at(page, id);
      const card = page.locator('#pw-card');
      assert.match(await card.innerText(), words);
      await card.locator('summary').click();
      await card.locator('.claim-source a').first().waitFor();
      assert.match(await card.innerText(), quote);
    }
    for (const [id, view] of [['person', /seen from the side/i], ['detector', /seen from the side/i], ['cavern', /seen from the side[\s\S]*an assumption/i], ['ring', /seen from above/i], ['earth', /seen from above/i]]) {
      await at(page, id);
      assert.match(await page.locator('#pw-card').innerText(), view, `${id}: which way it is seen`);
    }
    const page_ = await page.locator('.view-page').innerText();
    assert.match(page_, /An illustration: what is simplified/);
    assert.match(page_, /One scale, but not one viewpoint/);
    assert.match(page_, /OpenStreetMap/);
    assert.match(page_, /moved by that much/);
    await page.locator('.pw-describe summary').click();
    assert.match(await page.locator('#pw-text').innerText(), /Five objects share one scale[\s\S]*26 659 m round/);
    assert.ok((await page.locator('#pw-stage svg').getAttribute('aria-label')).length > 20);
  });

  await record('keys, the address, and Back', async (open) => {
    const page = await open('/atlas/view/powers', { ...DESKTOP, reducedMotion: 'reduce' });
    const stage = page.locator('#pw-stage');
    const shown = () => page.evaluate(() => document.querySelector('#pw-card').dataset.object);
    await stage.focus();
    for (const [key, id] of [['4', 'ring'], ['n', 'earth'], ['p', 'ring'], ['2', 'detector'], ['End', 'earth'], ['Home', 'person']]) {
      await page.keyboard.press(key);
      assert.equal(await shown(), id, `key ${key}`);
    }
    await page.keyboard.press('4');
    await page.waitForFunction(() => /[?&]pt=4\.1\d/.test(window.location.search));
    await page.reload();
    await page.locator('#pw-stage svg').waitFor();
    assert.equal(await shown(), 'ring');
    await page.locator('#view-back').click();
    await page.waitForFunction(() => !window.location.search.includes('pt=') && window.location.pathname === '/atlas');
    await page.goBack();
    await page.locator('#pw-stage svg').waitFor();
    assert.equal(await shown(), 'ring');
    const search = page.locator('#atlas-search');
    await search.fill('powers of ten');
    await page.getByRole('option', { name: /Powers of ten/ }).first().waitFor();
  });

  await record('motion: asked for, a jump glides; asked for less, it does not', async (open) => {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const page = await open('/atlas/view/powers', { ...DESKTOP, reducedMotion });
      await page.evaluate(() => {
        window.seen = new Set();
        new MutationObserver(() => window.seen.add(document.querySelector('#pw-stage svg')?.dataset.pt))
          .observe(document.querySelector('#pw-stage'), { childList: true });
      });
      await at(page, 'earth');
      const count = await page.evaluate(() => window.seen.size);
      if (reducedMotion === 'reduce') assert.equal(count, 1, `drawn at ${count} zooms`);
      else assert.ok(count > 2, `drawn at ${count} zooms`);
      await page.context().close();
    }
  });

  await record('a pinch and a trackpad pinch zoom; a plain wheel does not', async (open) => {
    const page = await open('/atlas/view/powers?pt=2', PHONE);
    const pinch = (from, to) => page.evaluate(([from, to]) => {
      const stage = document.querySelector('#pw-stage');
      const send = (type, id, x) => stage.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: id, pointerType: 'touch', clientX: x, clientY: 300 }));
      send('pointerdown', 11, 180 - from / 2);
      send('pointerdown', 12, 180 + from / 2);
      send('pointermove', 11, 180 - to / 2);
      send('pointermove', 12, 180 + to / 2);
      send('pointerup', 11, 180 - to / 2);
      send('pointerup', 12, 180 + to / 2);
      return Number(stage.querySelector('svg').dataset.pt);
    }, [from, to]);
    const inwards = await pinch(40, 200);
    assert.ok(Math.abs(inwards - (2 - Math.log10(5))) < 0.02, `spread fingers: ${inwards}`);
    const outwards = await pinch(200, 40);
    assert.ok(Math.abs(outwards - 2) < 0.02, `closed fingers: ${outwards}`);
    const wheel = (ctrlKey) => page.evaluate((ctrlKey) => {
      const stage = document.querySelector('#pw-stage');
      stage.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey, deltaY: 50 }));
      return Number(stage.querySelector('svg').dataset.pt);
    }, ctrlKey);
    assert.ok(Math.abs(await wheel(false) - outwards) < 0.001);
    assert.ok(Math.abs(await wheel(true) - outwards - 0.3) < 0.02);
    for (const button of await page.locator('.pw-stops button').all()) {
      const box = await button.boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44, `button ${box.width}x${box.height}`);
    }
    const slider = await page.locator('#pw-zoom').boundingBox();
    assert.ok(slider.height >= 44 && slider.y + slider.height < 780 - 130, 'the slider is in the first screenful');
  });

  await record('Save image: the picture with its simplifications and sources', async (open) => {
    const page = await open('/atlas/view/powers?pt=1.95');
    await clickMenu(page, '#export-btn'); // Save image is in the header's Menu
    await page.waitForFunction(() => document.querySelector('.export-download')?.disabled === false
      && window.__hepAtlasExport?.last?.title === 'Powers of ten');
    const promised = page.waitForEvent('download');
    await page.locator('.export-download').click();
    const png = fs.readFileSync(await (await promised).path());
    if (process.env.HEP_ATLAS_OUTPUT) {
      fs.mkdirSync(process.env.HEP_ATLAS_OUTPUT, { recursive: true });
      fs.writeFileSync(path.join(process.env.HEP_ATLAS_OUTPUT, 'powers-export.png'), png);
    }
    assert.ok(png.length > 20000, `${png.length} bytes`);
    const lines = (await page.evaluate(() => window.__hepAtlasExport.last.footerLines)).join('\n');
    assert.match(lines, /one viewpoint/);
    assert.match(lines, /OpenStreetMap/);
    assert.match(lines, /Source: The CMS experiment at the CERN LHC\. https?:/);
    assert.match(lines, /Source: Earth Fact Sheet/);
    assert.equal(await page.locator('.export-holder').count(), 0);
  });

  await record('left while it loads, no view takes the next page over', async (open) => {
    for (const [route, slow] of [['powers', /powers-of-ten[^/]*\.json/], ['ride/numi', /ride-facts[^/]*\.json/],
      // (these three write on whatever page the host hands them: host.js hands them a spare one)
      ['design', /design[^/]*\.css/], ['sees/super-kamiokande', /models\/super-kamiokande[^/]*\.json/],
      ['model/lhcb', /models\/lhcb[^/]*\.json/]]) {
      const page = await open('/atlas/view/underground');
      await page.locator('#view-body svg').first().waitFor();
      const title = await page.locator('#view-title').innerText();
      let release;
      const held = new Promise((resolve) => { release = resolve; });
      let asked = 0;
      let answered = 0;
      await page.route(slow, async (request) => { asked += 1; await held; await request.continue(); answered += 1; });
      await page.evaluate((to) => { window.history.pushState(null, '', to); window.dispatchEvent(new PopStateEvent('popstate')); }, `/atlas/view/${route}`);
      await page.waitForFunction(() => document.querySelector('#view-host .loading-note')?.textContent === 'Loading…');
      while (!asked) await page.waitForTimeout(50);
      assert.equal(await page.locator('#view-host .loading-note').count(), 1, `${route} says that it is loading`);
      await page.goBack();
      await page.locator('#view-body svg').first().waitFor();
      const done = page.waitForResponse((response) => slow.test(response.url()));
      release();
      await (await done).finished();
      // (the late view shows nothing when it is right, so there is no state to wait for: give it time to be wrong)
      await page.waitForTimeout(2500);
      assert.ok(answered >= 1);
      assert.equal(await page.locator('#view-host .ride, #pw-stage, #dd-layers, #m3-walk, .m3-stage').count(), 0, `${route} is not drawn over the next page`);
      assert.ok(await page.locator('#view-body svg').count() >= 1, `${route}: the next page keeps its figure`);
      assert.equal(await page.locator('#view-title').innerText(), title);
      await page.context().close();
    }
  });

  await record('axe: the zoom with a source open, both themes, laptop and phone', async (open) => {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    for (const theme of ['standard', 'projector']) {
      for (const options of [DESKTOP, PHONE]) {
        const page = await open(`/atlas/view/powers?pt=1.95&theme=${theme}`, options);
        await page.locator('#pw-card summary').click();
        await page.locator('#pw-card .claim-source a').first().waitFor();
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
  console.log(`${results.length - failed}/${results.length} powers-of-ten checks passed`);
  process.exit(failed ? 1 : 0);
})();
