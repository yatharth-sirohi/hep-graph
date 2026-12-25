/* Nothing draws when nothing changes: the globe rests under a full-page view, in a hidden tab and
   when it is left alone, and is live again the moment it is shown or touched.
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_idle.cjs
   Frames are counted in the page, before any of its scripts run: every requestAnimationFrame
   callback, and every frame in which the globe's own canvas was drawn to (a WebGL draw call on
   the canvas inside #globe-container). Software WebGL: nothing here asserts a frame rate; a
   count of 0 over WINDOW_MS is a count, and "it draws again" waits for the count to rise.
   Uses the generated data tree. HEP_ONLY=<regex> runs only the checks whose name matches. */
const assert = require("node:assert/strict");
const { chromium, webkit, firefox } = require("playwright");

const base = process.env.HEP_URL || "http://127.0.0.1:8790";
const LAPTOP = { width: 1440, height: 900 };
const only = process.env.HEP_ONLY ? new RegExp(process.env.HEP_ONLY, "i") : null;
const WINDOW_MS = 3000;
// The stated numbers. Over a view, in a hidden tab and at rest the globe draws no frame at all.
// The page itself may still ask for a frame now and then (a focus ring, a late layout): at most
// this many requestAnimationFrame callbacks in WINDOW_MS, where one loop left running makes 30 to
// 180 and the library's own four stray tickers made 700.
const REST_GLOBE_FRAMES = 0;
const REST_PAGE_FRAMES = 6;
const PLOT = "/atlas/view/plot/higgs-mass";
// One of each kind of page that takes the whole stage, with what shows that it is drawn.
const COVERS = [
  [PLOT, "#view-body svg"],
  ["/atlas/view/plot", "#view-body a[href]"],
  ["/atlas/view/detector-scale", "#view-body svg"],
  ["/atlas/view/activities", "#view-body a[href]"],
  ["/atlas/map/cern", ".is-map-route .leaflet-container"],
];

function counters() {
  const count = { raf: 0, globe: 0 };
  window.__frames = count;
  let globeDrew = false;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (fn) => raf((time) => {
    count.raf += 1;
    globeDrew = false;
    try { fn(time); } finally { if (globeDrew) count.globe += 1; }
  });
  const ofGlobe = new WeakMap();
  for (const ctor of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
    if (!ctor) continue;
    for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced", "drawRangeElements"]) {
      const original = ctor.prototype[name];
      if (!original) continue;
      ctor.prototype[name] = function counted(...args) {
        let globe = ofGlobe.get(this);
        if (globe === undefined) {
          globe = !!(this.canvas && this.canvas.closest && this.canvas.closest("#globe-container"));
          if (this.canvas && this.canvas.isConnected) ofGlobe.set(this, globe);
        }
        if (globe) globeDrew = true;
        return original.apply(this, args);
      };
    }
  }
}

(async () => {
  const browser = await { chromium, webkit, firefox }[process.env.HEP_BROWSER || "chromium"].launch();
  const results = [];
  const errors = [];
  async function record(name, fn) {
    if (only && !only.test(name)) return;
    try {
      await fn();
      console.log(`PASS ${name}`);
      results.push(true);
    } catch (error) {
      console.log(`FAIL ${name}\n  ${String((error && error.stack) || error).slice(0, 2000)}`);
      results.push(false);
    }
    await Promise.all(browser.contexts().map((context) => context.close()));
  }
  const readyOf = (route) => (COVERS.find(([path]) => route.startsWith(path) && path !== "/atlas/view/plot") || [])[1]
    || (route.includes("/view/") ? "#view-body a[href], #view-body svg" : ".atlas-marker");
  /** A page on `route`. Reduced motion, as every other suite asks for, unless `motion` is true. */
  async function open(route = "/atlas", { motion = false, viewport = LAPTOP } = {}) {
    const context = await browser.newContext({ viewport, reducedMotion: motion ? "no-preference" : "reduce" });
    await context.addInitScript(counters);
    await context.addInitScript(() => {
      try { window.localStorage.setItem("hep-atlas.start-here", "dismissed"); } catch (error) { /* no storage */ }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error" && !`${message.text()} ${message.location().url}`.includes("/_vercel/")) errors.push(message.text());
    });
    await page.goto(base + route);
    await page.locator(readyOf(route)).first().waitFor({ state: "attached", timeout: 120000 });
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready.then(() => true));
    return page;
  }
  const frames = (page) => page.evaluate(() => ({ ...window.__frames }));
  /** What was drawn in the next `ms`. */
  async function during(page, ms = WINDOW_MS) {
    const before = await frames(page);
    await page.waitForTimeout(ms);
    const after = await frames(page);
    return { raf: after.raf - before.raf, globe: after.globe - before.globe };
  }
  /** Waits until the globe has drawn `more` frames from now: it is live. */
  async function draws(page, more = 2) {
    const from = (await frames(page)).globe;
    await page.waitForFunction(([start, n]) => window.__frames.globe >= start + n, [from, more], { timeout: 60000 });
  }
  /** Waits until the globe has stopped its drawing loop by itself (globe.js says so; the frames are
   * then counted by whoever asked). */
  async function rests(page, what = "the globe") {
    await page.waitForFunction(() => {
      const globe = document.getElementById("globe-container").atlasGlobe;
      return !!globe && typeof globe.isDrawing === "function" && globe.isDrawing() === false;
    }, null, { timeout: 60000 }).catch(() => assert.fail(`${what} never came to rest: its loop was still running after 60 s`));
  }
  /** Opens an Atlas address without loading the page again, as a link in the page does. */
  async function follow(page, route) {
    await page.evaluate((href) => {
      const link = document.createElement("a");
      link.href = href;
      link.textContent = "open";
      document.body.appendChild(link);
      link.click();
      link.remove();
    }, route);
    await page.locator(readyOf(route)).first().waitFor({ state: "attached", timeout: 120000 });
  }
  const onGlobe = (page) => page.waitForFunction(() => !document.body.classList.contains("is-view-route")
    && !document.body.classList.contains("is-map-route") && document.getElementById("globe-container").clientWidth > 0, null, { timeout: 60000 });
  /** The stage and the picture in it: the canvas fills the stage, in CSS pixels. */
  const fit = (page) => page.evaluate(() => {
    const stage = document.getElementById("globe-container");
    const canvas = stage.querySelector("canvas");
    return { stage: [stage.clientWidth, stage.clientHeight], canvas: [canvas.clientWidth, canvas.clientHeight] };
  });
  /** Where the markers now on the near side are, by id. */
  const places = (page) => page.evaluate(() => {
    const out = {};
    for (const el of document.querySelectorAll("#globe-container .atlas-marker[data-id]")) {
      const box = el.getBoundingClientRect();
      if (box.width && el.checkVisibility()) out[el.dataset.id] = Math.round(box.left + box.width / 2);
    }
    return out;
  });
  /** The median shift, in px, of the markers that are in both sets of places. */
  function shift(from, to) {
    const moved = Object.keys(from).filter((id) => id in to).map((id) => to[id] - from[id]).sort((a, b) => a - b);
    assert.ok(moved.length >= 3, `markers to judge the movement by: ${moved.length}`);
    return moved[Math.floor(moved.length / 2)];
  }
  /** A point near the middle of the stage with nothing but the globe's canvas under it. */
  async function bareSpot(page) {
    const at = await page.evaluate(() => {
      const canvas = document.querySelector("#globe-container canvas");
      const box = canvas.getBoundingClientRect();
      for (const fy of [0.5, 0.58, 0.42, 0.66, 0.34, 0.74]) {
        for (const fx of [0.5, 0.46, 0.54, 0.42, 0.58, 0.38, 0.62]) {
          const [x, y] = [Math.round(box.left + box.width * fx), Math.round(box.top + box.height * fy)];
          if (document.elementFromPoint(x, y) === canvas) return [x, y];
        }
      }
      return null;
    });
    assert.ok(at, "a point of the globe with no marker on it");
    return at;
  }
  /** Drags the globe `dx` px sideways, from a point of the stage with no marker on it, and waits for
   * it to come to rest; returns where the markers then are. */
  async function drag(page, dx) {
    const [x, y] = await bareSpot(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y, { steps: 4 });
    await page.mouse.move(x + dx, y, { steps: 4 });
    await page.mouse.up();
    await page.mouse.move(x + dx, y + 1);
    await rests(page, "the globe after a drag");
    return places(page);
  }
  async function hideTab(page, hidden) {
    // A headless page is never really hidden: it is told that it is, as a tab in the background is.
    await page.evaluate((value) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (value ? "hidden" : "visible") });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  }

  await record("idle: over every kind of full-page view and a local map the globe draws no frame", async () => {
    const page = await open("/atlas", { motion: true });
    await draws(page); // the opening auto-rotation: it is drawing as the view takes over
    for (const [route] of COVERS) {
      await follow(page, route);
      await page.waitForTimeout(300); // the frame already asked for when the view took over
      const seen = await during(page);
      assert.equal(seen.globe, REST_GLOBE_FRAMES, `${route}: frames of the globe in ${WINDOW_MS} ms`);
      console.log(`  ${route}: globe ${seen.globe}, page ${seen.raf} frames in ${WINDOW_MS} ms`);
    }
    // A plot is a still picture: the page asks for next to nothing either.
    await follow(page, PLOT);
    await page.waitForTimeout(1500);
    const still = await during(page);
    assert.ok(still.raf <= REST_PAGE_FRAMES, `a plot at rest: ${still.raf} animation frames in ${WINDOW_MS} ms (at most ${REST_PAGE_FRAMES})`);
  });

  await record("idle: Back, Escape and the browser's Back bring the globe back live, at the stage's size, and it follows a drag", async () => {
    const page = await open("/atlas");
    await rests(page);
    const size = await fit(page);
    assert.deepEqual(size.canvas, size.stage, "the picture fills the stage to begin with");
    const leave = [
      ["Back", () => page.locator("#view-back").click()],
      ["Escape", () => page.keyboard.press("Escape")],
      ["the browser's Back", () => page.goBack()],
    ];
    for (const [name, back] of leave) {
      await follow(page, PLOT);
      assert.equal((await during(page, 1000)).globe, 0, `under the plot, before ${name}`);
      const from = (await frames(page)).globe;
      await back();
      await onGlobe(page);
      await page.waitForFunction((start) => window.__frames.globe >= start + 2, from, { timeout: 60000 });
      assert.deepEqual(await fit(page), size, `after ${name}: the picture fills the stage as before`);
      assert.ok(Object.keys(await places(page)).length >= 3, `after ${name}: the markers are placed`);
    }
    // Live: a drag turns it. The same drag back, begun while the globe is at rest, puts every marker
    // back where it was: no part of a drag that has to wake the globe is lost.
    await rests(page);
    const before = await places(page);
    const turned = await drag(page, 120);
    assert.ok(Math.abs(shift(before, turned)) > 30, `a drag of 120 px moved the markers ${shift(before, turned)} px`);
    assert.equal((await during(page)).globe, REST_GLOBE_FRAMES, "at rest again after the drag");
    const back = await drag(page, -120);
    assert.ok(Math.abs(shift(before, back)) <= 2, `dragged back from rest, the markers are ${shift(before, back)} px from where they were`);
  });

  await record("idle: a hidden tab draws nothing, and the globe is live when the tab is shown again", async () => {
    const page = await open("/atlas", { motion: true });
    await draws(page); // auto-rotation: it would draw for ever
    await hideTab(page, true);
    await page.waitForTimeout(300);
    const seen = await during(page);
    assert.equal(seen.globe, REST_GLOBE_FRAMES, `frames of the globe in ${WINDOW_MS} ms of a hidden tab`);
    await hideTab(page, false);
    await draws(page);
    // And a tab that is hidden while a view covers the globe wakes nothing when it returns.
    await follow(page, PLOT);
    await hideTab(page, true);
    await hideTab(page, false);
    await page.waitForTimeout(300);
    assert.equal((await during(page, 1500)).globe, 0, "shown again under a view: still covered");
  });

  await record("idle: left alone, the first screen draws nothing; a wheel, a key, the timeline and a resize wake it", async () => {
    const page = await open("/atlas");
    await rests(page, "the first screen");
    const seen = await during(page);
    assert.equal(seen.globe, REST_GLOBE_FRAMES, `frames of the globe in ${WINDOW_MS} ms of a first screen left alone`);
    assert.ok(seen.raf <= REST_PAGE_FRAMES, `animation frames of the whole page in ${WINDOW_MS} ms: ${seen.raf} (at most ${REST_PAGE_FRAMES})`);
    console.log(`  first screen at rest: globe ${seen.globe}, page ${seen.raf} frames in ${WINDOW_MS} ms`);

    // The pointer goes to bare globe in one step, so no marker's hover is what wakes it; the wheel
    // then turns with the pointer where it is.
    const [x, y] = await bareSpot(page);
    const wakes = [
      ["the pointer moving onto the globe", async () => { await page.mouse.move(x, y); }],
      ["a wheel turn", async () => { await page.mouse.wheel(0, -240); }],
      ["a year on the timeline", async () => { await page.locator('#timeline-bar input[type="range"]').first().focus(); await page.keyboard.press("ArrowLeft"); }],
      ["a narrower window", async () => { await page.setViewportSize({ width: 1200, height: 800 }); }],
    ];
    for (const [name, act] of wakes) {
      await rests(page, `the globe before ${name}`);
      const from = (await frames(page)).globe;
      await act();
      await page.waitForFunction((start) => window.__frames.globe > start, from, { timeout: 30000 }).catch(() => assert.fail(`${name} did not make the globe draw`));
    }
    await rests(page);
    const size = await fit(page);
    assert.deepEqual(size.canvas, size.stage, "the picture fills the narrower stage");
    // A record panel beside the globe: the flight there is drawn, and then it rests again.
    const from = (await frames(page)).globe;
    await follow(page, "/atlas/facility/cern");
    await page.locator("#detail-panel h2").waitFor();
    await page.waitForFunction((start) => window.__frames.globe > start, from, { timeout: 30000 });
    await rests(page, "the globe beside a record");
    assert.equal((await during(page)).globe, REST_GLOBE_FRAMES, "beside a record, left alone");
  });

  await record("idle: a graphics context lost and given back while the globe rests is drawn on again", async () => {
    const page = await open("/atlas");
    await rests(page);
    const had = await page.evaluate(() => {
      const canvas = document.querySelector("#globe-container canvas");
      const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
      window.__loss = gl && gl.getExtension("WEBGL_lose_context");
      if (!window.__loss) return false;
      return new Promise((resolve) => {
        canvas.addEventListener("webglcontextlost", () => resolve(true), { once: true });
        window.__loss.loseContext();
      });
    });
    assert.ok(had, "the browser can take the context away");
    await page.waitForTimeout(500);
    const from = (await frames(page)).globe;
    await page.evaluate(() => window.__loss.restoreContext());
    // Nobody touches the page: only the context's return can wake the globe.
    await page.waitForFunction((start) => window.__frames.globe >= start + 2, from, { timeout: 30000 })
      .catch(() => assert.fail("the globe stayed blank after the graphics context came back"));
    await rests(page);
  });

  await record("idle: with motion allowed the globe turns until it is touched, then rests unless a flowing beam is in view", async () => {
    const page = await open("/atlas", { motion: true });
    await draws(page, 4);
    await page.waitForTimeout(2500); // longer than the rest time: it is still turning
    await draws(page, 2);
    // The first touch ends the turning for good. The opening view (Europe and Africa) has no running beam in it.
    const box = await page.locator("#globe-container canvas").boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.75);
    await rests(page, "the globe after the first touch");
    assert.equal((await during(page)).globe, REST_GLOBE_FRAMES, "touched once, nothing flowing in view");
    // A running beam in view flows, so the globe goes on drawing for as long as it is there. Which
    // beams run in the build's year is the data's business: the first beamline whose arc, once the
    // globe has flown to it, has a label that is not marked quiet.
    const slugs = await page.evaluate(async () => {
      const atlas = await (await fetch("/atlas/generated/atlas.json")).json();
      return Object.values(atlas.beamlines).filter((b) => b.status === "active" && (b.baselines || []).length).map((b) => b.id.split(":")[1]);
    });
    let running = null;
    for (const slug of slugs) {
      await follow(page, `/atlas/beamline/${slug}`);
      await page.waitForTimeout(5000); // the flight (1 s) and more than two rest times
      if (await page.locator("#globe-container .atlas-beam-label.is-selected:not(.is-quiet)").count()) {
        running = slug;
        break;
      }
    }
    assert.ok(running, `a beam that runs in the build's year, to test the flow with (looked at: ${slugs.join(", ") || "none"})`);
    await draws(page, 3).catch(() => assert.fail(`the globe stopped drawing with a flowing beam in view (${running})`));
    // Away from it (CERN: nothing flows there) it rests again.
    await follow(page, "/atlas/facility/cern");
    await rests(page, "the globe away from the beam");
  });

  await record("idle: a link opened straight onto a view never draws the globe; going to the globe then shows it live", async () => {
    const page = await open(PLOT);
    await page.waitForTimeout(1000);
    const first = await frames(page);
    assert.equal(first.globe, 0, "frames of the globe since the page was opened on a plot");
    assert.equal((await during(page, 1500)).globe, 0);
    await page.locator("#view-back").click(); // to the plot's topic, beside the globe
    await onGlobe(page);
    await page.waitForFunction(() => window.__frames.globe >= 2, null, { timeout: 60000 });
    await page.locator(".atlas-marker").first().waitFor({ state: "attached", timeout: 60000 });
    await rests(page);
    const size = await fit(page);
    assert.deepEqual(size.canvas, size.stage, "the picture fills the stage it was never drawn on before");
    const shown = await places(page);
    assert.ok(Object.keys(shown).length >= 3, `markers placed on the stage: ${Object.keys(shown).length}`);
    const inside = Object.values(shown).filter((x) => x >= 0 && x <= size.stage[0]).length;
    assert.ok(inside >= 3, `and on the stage, not piled at a corner: ${inside} of ${Object.keys(shown).length}`);
    assert.ok(Math.abs(shift(shown, await drag(page, 120))) > 30, "and it follows a drag");
  });

  await record("idle: in and out of a view ten times fast, and a resize under a view: the globe comes back live at the new size", async () => {
    const page = await open("/atlas");
    await rests(page);
    for (let turn = 0; turn < 10; turn += 1) {
      await page.evaluate((href) => {
        const link = document.createElement("a");
        link.href = href;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }, PLOT);
      await page.goBack();
    }
    await onGlobe(page);
    await draws(page);
    await rests(page);
    let size = await fit(page);
    assert.deepEqual(size.canvas, size.stage, "after ten quick visits the picture fills the stage");
    await follow(page, PLOT);
    await page.setViewportSize({ width: 1100, height: 760 });
    await page.waitForTimeout(500);
    assert.equal((await during(page, 1500)).globe, 0, "a resize under a view draws nothing");
    await page.locator("#view-back").click();
    await onGlobe(page);
    await draws(page);
    await rests(page);
    size = await fit(page);
    assert.deepEqual(size.canvas, size.stage, "the picture fills the stage of the resized window");
    assert.ok(size.stage[0] < 1100 + 1 && size.stage[0] > 300, `the stage is the new window's: ${size.stage}`);
    assert.ok(Math.abs(shift(await places(page), await drag(page, 120))) > 30, "and it follows a drag");
    // Play on the timeline, from rest: the years it steps through are drawn, and it rests when stopped.
    const from = (await frames(page)).globe;
    await page.locator("#timeline-play").click();
    await page.waitForFunction((start) => window.__frames.globe > start + 3, from, { timeout: 60000 });
    await page.locator("#timeline-play").click();
    await rests(page, "the globe after Play is stopped");
  });

  await record("no console errors", async () => assert.deepEqual(errors, []));
  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
