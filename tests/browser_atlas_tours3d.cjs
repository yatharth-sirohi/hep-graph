/* Guided 3D tours, the A3 poster and tilt to look around (models.md 5.7).
     HEP_URL=http://127.0.0.1:8903 node tests/browser_atlas_tours3d.cjs
   Uses the generated data tree. The test browser draws 3D in software: every check waits on
   state, never on a number of milliseconds, and nothing is asserted about frame rate.
   No real phone is involved: tilting is tested by dispatching orientation events.
   HEP_ONLY="words" runs only the checks whose name holds them. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit, firefox } = require('playwright');
const { clickMenu } = require('./browser_support/atlas_shell.cjs');

const base = process.env.HEP_URL || 'http://127.0.0.1:8903';
const engine = process.env.HEP_BROWSER || 'chromium';
const only = process.env.HEP_ONLY || '';
const root = path.join(__dirname, '..');
const tours = JSON.parse(fs.readFileSync(path.join(root, 'static/atlas/generated/tours.json'), 'utf8'));
const TOUR = tours.tours['tour:cms-from-the-inside-out'];
const ROUTE = '/atlas/tour/cms-from-the-inside-out';
const axePath = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((dir) => path.join(dir, 'axe-core', 'axe.min.js')).find((file) => file && fs.existsSync(file));

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PROJECTOR = { viewport: { width: 1920, height: 1080 } };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox' };

(async () => {
  const browser = await { chromium, webkit, firefox }[engine].launch();
  const results = [];
  async function record(name, fn) {
    if (only && !name.includes(only)) return;
    const contexts = [];
    const errors = [];
    const began = Date.now();
    const open = async (route, options = DESKTOP, { before = null, model = true, gl = true } = {}) => {
      const context = await browser.newContext({ acceptDownloads: true, ...options });
      contexts.push(context);
      if (!gl) {
        await context.addInitScript(() => {
          const original = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function patched(type, ...rest) {
            return type === 'webgl2' ? null : original.call(this, type, ...rest);
          };
        });
      }
      const page = await context.newPage();
      page.setDefaultTimeout(120000);
      page.on('pageerror', (error) => errors.push(error.message));
      page.requested = [];
      page.on('request', (request) => page.requested.push(new URL(request.url()).pathname));
      if (before) await before(page);
      await page.goto(base + route);
      if (model) await page.waitForFunction(() => window.__hepAtlasModel?.state.ready);
      return page;
    };
    try {
      await fn(open);
      assert.deepEqual(errors, []);
      console.log(`PASS ${name}`);
      console.log(`  ${Math.round((Date.now() - began) / 1000)} s`);
      results.push(true);
    } catch (error) {
      console.log(`FAIL ${name}\n  ${String((error && error.stack) || error).slice(0, 2500)}`);
      results.push(false);
    } finally {
      for (const context of contexts) await context.close();
    }
  }
  const state = (page) => page.evaluate(() => new Promise((done) => {
    requestAnimationFrame(() => requestAnimationFrame(() => done(window.__hepAtlasModel.state)));
  }));
  const atStep = (page, n) => page.waitForFunction(([at, of]) => document.querySelector('.tour-count')?.textContent === `Step ${at} of ${of}`,
    [n, TOUR.steps.length]);
  const moved = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  async function axe(page, selector) {
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    await page.evaluate(fs.readFileSync(axePath, 'utf8')); // (the page's CSP allows no script tag)
    const found = await page.evaluate(async (where) => (await window.axe.run(where, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), selector);
    assert.deepEqual(found, []);
  }

  /** What step `n` asks of the model, checked against what is drawn. */
  async function expectStep(page, n) {
    await atStep(page, n);
    const want = TOUR.steps[n - 1].view.state;
    await page.waitForFunction(([layer, cut, walking]) => {
      const s = window.__hepAtlasModel?.state;
      return s?.ready && s.selected === layer && (walking ? s.walk !== null : s.walk === null && s.cut === cut);
    }, [want.layer ?? null, want.cut ?? true, want.walk !== undefined]);
    return state(page);
  }

  await record('first load: no tour, poster, tilt or 3D code before it is asked for', async (open) => {
    const page = await open('/atlas', DESKTOP, { model: false });
    await page.waitForLoadState('networkidle');
    const early = page.requested.filter((p) => /model-tour|model-tilt|export-poster|\/model3d\/|\/vendor\/three\/|views\/model\.js/.test(p));
    assert.deepEqual(early, []);
  });

  await record('tour, presenter mode: seven steps forward and back by keyboard, each with its part, cut and walk', async (open) => {
    const page = await open(`${ROUTE}?present=1&theme=projector`, PROJECTOR);
    assert.equal(TOUR.steps.length, 7);
    assert.equal(await page.evaluate(() => document.body.classList.contains('is-presenting')), true);
    const distance = [];
    for (let n = 1; n <= 7; n += 1) {
      const s = await expectStep(page, n);
      assert.equal(await page.locator('.tour-step-title').innerText(), TOUR.steps[n - 1].title);
      distance.push(moved(s.camera.position, [0, 0, 0]));
      if (n < 7) await page.keyboard.press(n % 2 ? 'PageDown' : 'ArrowRight'); // what a clicker sends
    }
    // from the collision point outwards: each step stands further from the centre
    for (let i = 1; i < 6; i += 1) assert.ok(distance[i] > distance[i - 1], `step ${i + 1} is further out: ${distance}`);
    const whole = await state(page);
    assert.equal(whole.figures.find((f) => f.id === 'person').visible, true);
    assert.ok((await page.locator('#m3-description').textContent()).length > 100, 'a text description of the model');
    await axe(page, '#atlas-main');
    for (let n = 6; n >= 1; n -= 1) {
      await page.keyboard.press('ArrowLeft');
      await expectStep(page, n);
    }
    assert.equal(new URL(page.url()).pathname, ROUTE, 'the address stays the tour\'s');
  });

  // The camera's place the first time the next step's part is chosen, and where it ends.
  async function stepAndWatch(page) {
    const first = await page.evaluate(() => new Promise((done) => {
      const timer = setInterval(() => {
        const s = window.__hepAtlasModel.state;
        if (s.selected !== 'ecal-barrel') return;
        clearInterval(timer);
        done(s.camera.position);
      }, 0);
      document.querySelector('.tour-next').click();
    }));
    await page.waitForFunction(() => new Promise((done) => {
      const a = window.__hepAtlasModel.state.camera.position.join();
      setTimeout(() => done(a === window.__hepAtlasModel.state.camera.position.join()), 900);
    }));
    return { first, last: (await state(page)).camera.position };
  }

  await record('tour: the camera flies to each part, and cuts there when motion is reduced', async (open) => {
    for (const reducedMotion of ['reduce', 'no-preference']) {
      const page = await open(`${ROUTE}?step=2`, { ...DESKTOP, reducedMotion });
      const before = (await expectStep(page, 2)).camera.position;
      await page.waitForFunction(() => new Promise((done) => {
        const a = window.__hepAtlasModel.state.camera.position.join();
        setTimeout(() => done(a === window.__hepAtlasModel.state.camera.position.join()), 900);
      }));
      const { first, last } = await stepAndWatch(page);
      assert.ok(moved(before, last) > 0.5, 'the step takes the camera somewhere else');
      if (reducedMotion === 'reduce') assert.ok(moved(first, last) < 1e-6, `reduced motion cuts (${first} to ${last})`);
      else assert.ok(moved(first, last) > 0.5, `with motion the camera flies (${first} to ${last})`);
    }
  });

  await record('tour: on a phone the picture stands above the sheet; without WebGL the flat drawing follows the steps', async (open) => {
    const phone = await open(`${ROUTE}?step=3`, PHONE);
    await expectStep(phone, 3);
    const [stage, card] = await phone.evaluate(() => ['.m3-stage', '#tour-card'].map((q) => {
      const r = document.querySelector(q).getBoundingClientRect();
      return { top: r.top, bottom: r.bottom };
    }));
    assert.ok(stage.top >= 0 && Math.min(stage.bottom, card.top) - stage.top > 180, `picture ${JSON.stringify(stage)} card ${JSON.stringify(card)}`);
    const flat = await open(`${ROUTE}?step=3`, DESKTOP, { model: false, gl: false });
    await atStep(flat, 3);
    await flat.locator('.m3-flat svg').waitFor();
    await flat.locator('#m3-panel-name').filter({ hasText: /Electromagnetic/ }).waitFor();
  });

  // ---------------------------------------------------------------- the poster
  async function poster(page) {
    // A globe or a map that is still opening says so instead of making a picture: ask again.
    for (let attempt = 1; ; attempt += 1) {
      await clickMenu(page, '#export-btn:not([disabled])'); // Save image is a row of the header's Menu
      await page.waitForFunction(() => /^Ready/.test(document.querySelector('.export-status')?.textContent || '')
        || document.querySelector('.export-error'), null, { timeout: 240000 });
      if (!(await page.locator('.export-error').count())) break;
      assert.ok(attempt < 5, await page.locator('.export-error').innerText());
      await page.locator('.export-close').click();
      await page.waitForTimeout(3000); // (the one wait on time: nothing says "the globe is up")
    }
    await page.locator('input[name="export-size"][value="poster"]').check();
    await page.waitForFunction(() => /^Ready: (4000 by 2828|2828 by 4000)/.test(document.querySelector('.export-status')?.textContent || ''),
      null, { timeout: 240000 });
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.export-download').click()]);
    const png = fs.readFileSync(await download.path());
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    const size = [png.readUInt32BE(16), png.readUInt32BE(20)];
    assert.deepEqual([...size].sort(), [2828, 4000]);
    assert.match(download.suggestedFilename(), /_poster\.png$/);
    // Words are on it: what was written, and ink where the title and the sources stand.
    const last = await page.evaluate(() => window.__hepAtlasExport.last);
    const ink = await page.evaluate(() => {
      const canvas = document.querySelector('.export-canvas');
      const ctx = canvas.getContext('2d');
      const share = (y, h) => {
        const { data } = ctx.getImageData(100, y, canvas.width - 200, h);
        let other = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (Math.abs(data[i] - data[0]) + Math.abs(data[i + 1] - data[1]) + Math.abs(data[i + 2] - data[2]) > 60) other += 1;
        }
        return other / (data.length / 4);
      };
      return { title: share(90, 130), citation: share(canvas.height - 90, 60) };
    });
    assert.ok(ink.title > 0.02 && ink.citation > 0.02, `ink ${JSON.stringify(ink)}`);
    // A year only where the picture follows the timeline: none on a model or the room.
    if (/\/view\/(model|room|limits)\//.test(page.url())) assert.ok(last.timeline === null && !last.texts.includes('Timeline year'), 'no year');
    else assert.ok(last.texts.includes(last.timeline), 'the timeline year is printed');
    return { words: last.texts.join(' '), last, size };
  }

  await record('poster: the 3D stage with title, sizes, legend and sources, on an A3 sheet 4000 px long', async (open) => {
    const page = await open('/atlas/view/model/cms');
    const { words, last, size } = await poster(page);
    assert.deepEqual(size, [4000, 2828]);
    for (const wanted of ['CMS detector', '21.6 m long', 'Tracker', 'Muon system', 'Sources', 'jinst.sissa.it', 'HEP Atlas']) {
      assert.ok(words.includes(wanted), `"${wanted}" is printed`);
    }
    // the stage's own pixels, not the screen's picture enlarged
    const stage = await page.evaluate(() => document.querySelector('.m3-stage').clientWidth);
    assert.ok(last.boxes.picture[2] > 2 * stage, `picture ${last.boxes.picture}`);
    await axe(page, '#export-popover');
  });

  await record('poster: two detectors side by side, with sizes, legend and sources', async (open) => {
    const { words } = await poster(await open('/atlas/view/room/cms,lz'));
    for (const wanted of ['CMS', 'LZ', 'Tracker', 'Muon system', 'Sources', 'HEP Atlas']) {
      assert.ok(words.includes(wanted), `"${wanted}" is printed`);
    }
  });

  await record('poster: any view with Save image (a chart, the globe, a map), with its sources', async (open) => {
    for (const [route, title, sources] of [
      ['/atlas/view/limits/wimp-si', 'WIMP', 'arxiv.org'],
      ['/atlas', 'Globe overview', 'records of the HEP Atlas'],
      ['/atlas/map/cern', 'CERN', 'OpenStreetMap'],
    ]) {
      const page = await open(route, { ...DESKTOP, reducedMotion: 'reduce' }, {
        model: false,
        before: (p) => p.addInitScript(() => localStorage.setItem('hep-atlas.start-here', 'dismissed')),
      });
      await page.waitForLoadState('networkidle');
      if (route === '/atlas') { // (the globe starts after the page has)
        await page.waitForFunction(() => document.querySelector('#globe-container canvas'), null, { timeout: 240000 });
      }
      const { words } = await poster(page).catch((error) => { throw new Error(`${route}: ${error.message}`); });
      for (const wanted of [title, 'Sources', sources]) assert.ok(words.includes(wanted), `${route}: "${wanted}" is printed`);
      await page.context().close();
    }
  });

  await record('poster: the tiles of the 3D picture join without seams (against one single render)', async (open) => {
    for (const slug of ['cms', 'super-kamiokande']) { // solids, and thousands of point marks
      const page = await open(`/atlas/view/model/${slug}`);
      const found = await page.evaluate(async () => {
        const read = async (url) => {
          const image = new Image();
          image.src = url;
          await image.decode();
          const canvas = document.createElement('canvas');
          [canvas.width, canvas.height] = [image.width, image.height];
          const ctx = canvas.getContext('2d');
          ctx.drawImage(image, 0, 0);
          return ctx.getImageData(0, 0, image.width, image.height).data;
        };
        const [width, height, tile] = [1800, 1200, 512];
        const one = await read(window.__hepAtlasModel.picture({ width, height, tile: 4096 }));
        const many = await read(window.__hepAtlasModel.picture({ width, height, tile }));
        const differs = (x, y) => {
          const i = 4 * (y * width + x);
          return Math.abs(one[i] - many[i]) + Math.abs(one[i + 1] - many[i + 1]) + Math.abs(one[i + 2] - many[i + 2]) > 24;
        };
        const column = (x) => { let n = 0; for (let y = 0; y < height; y += 1) n += differs(x, y); return n / height; };
        const row = (y) => { let n = 0; for (let x = 0; x < width; x += 1) n += differs(x, y); return n / width; };
        const seams = [];
        for (let x = tile; x < width; x += tile) seams.push(column(x - 1), column(x));
        for (let y = tile; y < height; y += tile) seams.push(row(y - 1), row(y));
        let all = 0;
        let inked = 0;
        for (let x = 0; x < width; x += 1) {
          all += column(x);
          for (let y = 0; y < height; y += 7) inked += one[4 * (y * width + x)] !== one[0];
        }
        return { seam: Math.max(...seams), all: all / width, inked: inked / (width * height / 7) };
      });
      assert.ok(found.inked > 0.1, `${slug}: the picture has something in it ${JSON.stringify(found)}`);
      assert.ok(found.seam < 0.02 && found.all < 0.01, `${slug}: ${JSON.stringify(found)}`);
    }
  });

  // ---------------------------------------------------------------- tilt
  const orient = (page, alpha, beta, gamma = 0) => page.evaluate((angles) => {
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', angles));
  }, { alpha, beta, gamma });
  const gaze = async (page) => {
    const [x, y, z] = (await state(page)).gaze;
    return { heading: (Math.atan2(x, -z) * 180) / Math.PI, up: (Math.asin(y) * 180) / Math.PI };
  };
  const turned = (a, b) => ((b.heading - a.heading + 540) % 360) - 180;

  await record('tilt: the button shows while walking on a phone, and the way the phone turns moves the gaze', async (open) => {
    // (the test browser has requestPermission and answers "denied" by itself: say "granted")
    const page = await open('/atlas/view/model/cms', PHONE, {
      before: (p) => p.addInitScript(() => { window.DeviceOrientationEvent.requestPermission = async () => 'granted'; }),
    });
    assert.equal(await page.locator('#m3-tilt').isHidden(), true, 'not before walking');
    await page.locator('#m3-walk').click();
    const start = await gaze(page);
    // Pressed and first read in one go: on a loaded test machine the next call can come after
    // the wait for a sensor's first reading is over.
    await page.evaluate(async () => {
      document.getElementById('m3-tilt').click();
      await new Promise((done) => setTimeout(done, 0)); // the permission's answer
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 10, beta: 90, gamma: 0 }));
    });
    assert.equal(await page.locator('#m3-tilt').getAttribute('aria-pressed'), 'true');
    const box = await page.locator('#m3-tilt').boundingBox();
    assert.ok(box.height >= 44 && box.width >= 44, 'a touch target');
    // the first reading is "straight ahead"
    assert.ok(Math.abs(turned(start, await gaze(page))) < 0.01);
    await orient(page, 340, 90); // the phone turns 30 degrees to the right
    const right = await gaze(page);
    assert.ok(Math.abs(turned(start, right) - 30) < 0.5, `turned ${turned(start, right)}`);
    await orient(page, 340, 102); // and tips back to look up
    assert.ok(Math.abs((await gaze(page)).up - right.up - 12) < 0.5);
    await page.locator('#m3-walk').click(); // step outside: the sensor is let go
    assert.equal(await page.locator('#m3-tilt').isHidden(), true);
    const outside = await gaze(page);
    await orient(page, 200, 60);
    assert.ok(Math.abs(turned(outside, await gaze(page))) < 0.01);
    await page.locator('#m3-walk').click();
    assert.equal(await page.locator('#m3-tilt').getAttribute('aria-pressed'), 'false', 'off until asked again');

    // A browser with nothing to ask (no requestPermission) just listens.
    const plain = await open('/atlas/view/model/cms', PHONE, {
      before: (p) => p.addInitScript(() => { delete window.DeviceOrientationEvent.requestPermission; }),
    });
    await plain.locator('#m3-walk').click();
    const ahead = await gaze(plain);
    await plain.evaluate(() => {
      document.getElementById('m3-tilt').click();
      for (const alpha of [10, 30]) {
        window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha, beta: 90, gamma: 0 }));
      }
    });
    assert.ok(Math.abs(turned(ahead, await gaze(plain)) + 20) < 0.5, 'turned 20 degrees to the left');
  });

  await record('tilt: permission is asked from the tap only; refused or without a sensor it goes away silently', async (open) => {
    const laptop = await open('/atlas/view/model/cms');
    await laptop.locator('#m3-walk').click();
    assert.equal(await laptop.locator('#m3-tilt').isHidden(), true, 'no button with a mouse');

    const refusing = await open('/atlas/view/model/cms', PHONE, {
      before: (page) => page.addInitScript(() => {
        window.asked = [];
        window.DeviceOrientationEvent.requestPermission = async () => {
          window.asked.push(navigator.userActivation?.isActive ?? true);
          return 'denied';
        };
      }),
    });
    await refusing.locator('#m3-walk').click();
    assert.deepEqual(await refusing.evaluate(() => window.asked), [], 'not before the tap');
    // Read the page only when stepping in has been drawn and spoken: the figures' tags go with the
    // next picture and the status line repeats "You are inside ..." a moment later, both late on a
    // busy machine.
    await refusing.waitForFunction(() => {
      const where = document.querySelector('#m3-where');
      return where && !where.hidden && where.textContent
        && document.querySelector('#view-host').innerText.split(where.textContent).length > 2
        && ![...document.querySelectorAll('.m3-tag[data-figure]')].some((e) => e.checkVisibility({ visibilityProperty: true }));
    });
    const said = await refusing.locator('#view-host').innerText();
    await refusing.locator('#m3-tilt').click();
    await refusing.locator('#m3-tilt').waitFor({ state: 'hidden' });
    assert.deepEqual(await refusing.evaluate(() => window.asked), [true], 'asked once, from the tap');
    const before = await gaze(refusing);
    await orient(refusing, 0, 90);
    await orient(refusing, 300, 90);
    assert.ok(Math.abs(turned(before, await gaze(refusing))) < 0.01);
    assert.equal((await refusing.locator('#view-host').innerText()).replace(/Tilt to look around\n*/, ''),
      said.replace(/Tilt to look around\n*/, ''), 'nothing is said');

    const bare = await open('/atlas/view/model/cms', PHONE); // no readings ever arrive
    await bare.locator('#m3-walk').click();
    await bare.locator('#m3-tilt').click();
    await bare.locator('#m3-tilt').waitFor({ state: 'hidden' });
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
