/* The first screen's download budget, and the parts that wait to be asked for.
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_first_load.cjs
   A new context with an empty cache opens /atlas at 1440x900. Bytes are the response bodies as
   served (gzip, by hepgraph.server). Uses the generated data tree. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { openMenu, clickMenu, clickMode } = require("./browser_support/atlas_shell.cjs");
const { chromium, webkit, firefox } = require("playwright");

const base = process.env.HEP_URL || "http://127.0.0.1:8790";
// The cold load measured before the calm Atlas work. Raise it only by the orchestrator's decision.
const CEILING = 2213982;
// The view modules the first screen is allowed to fetch: the rows, addresses and small models that
// search, the panels and the URL need. A view's drawing code waits for its view. plot-rows.js,
// topic-figure.js and model-rows.js are the start-up halves of the plots and the models.
const VIEW_MODULES = [
  "beam-geometry.js", "beam-rows.js", "collision-model.js", "compare-route.js", "frontier-rows.js",
  "host.js", "limit-probe-model.js", "limits-rows.js", "oscillation-model.js", "registry.js",
  "results-rows.js", "scale-detectors.js", "underground-compare.js", "underground-rows.js",
  "plot-rows.js", "topic-figure.js", "model-rows.js", "activity-rows.js",
];
const LATER = [
  /three/i, /\/model3d\//, /\/generated\/models\//, /\/generated\/plots\//, /localmap/, /mapstyle/,
  /unlocated/, /\/export\.js/, /exportpaint/, /provenance\.json/, /\/plots\.css/, /\/model3d\.css/,
  /\/(plot|plot-draw|plot-model)\.js/,
  // The search data waits for the first use of the search box; the results and the documents
  // for a record, their list, the search or a view.
  /\/search\.json/, /\/results\.json/, /\/documents\.json/,
  // The parts of the records that only a record, a view or a local map shows.
  /\/details\.json/,
  // The tables that stand in for the globe are drawn only on a page without WebGL.
  /\/js\/fallback\.js/,
  // The notation face (Greek, superscripts, operators: 56 kB) waits for the first notation on
  // the page. The symbols of the interface itself are stix-two-math-interface.woff2 (1.3 kB).
  /stix-two-math-subset\.woff2/,
];
const PICTURES = ["detector", "beam", "underground", "results"];
// The globe asks for its picture and its lines only once it is built. On a busy machine that can
// be seconds after everything else has arrived, and a count closed before then is 400 kB short
// and passes. The measurement waits for these, and fails if one never comes.
const GLOBE_FILES = ["globe.gl.min.js", "earth-dark-4096.webp", "countries-borders-110m.json", "land-110m.json"];
// The fields the build moves out of atlas.json into details.json (one list, in the schema).
const DETAIL_FIELDS = [...fs.readFileSync(path.join(__dirname, "..", "hepgraph", "atlas", "schema.py"), "utf8")
  .match(/^DETAIL_FIELDS[^=]*= \(([^)]*)\)/m)[1].matchAll(/'(\w+)'/g)].map((match) => match[1]);
const FAILED = "This part could not be loaded. Check the connection and try again.";

(async () => {
  const browser = await { chromium, webkit, firefox }[process.env.HEP_BROWSER || "chromium"].launch();
  const results = [];
  async function record(name, fn) {
    try {
      const skipped = await fn();
      console.log(`${skipped ? `SKIP (${skipped})` : "PASS"} ${name}`);
      results.push(true);
    } catch (error) {
      await Promise.all(browser.contexts().map((context) => context.close().catch(() => {})));
      console.log(`FAIL ${name}\n  ${String((error && error.stack) || error).slice(0, 2000)}`);
      results.push(false);
    }
  }
  async function fresh(route = "/atlas") {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(45000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const finished = [];
    let last = Date.now();
    page.on("request", () => { last = Date.now(); });
    page.on("requestfinished", (request) => { last = Date.now(); if (/^https?:/.test(request.url())) finished.push(request); });
    const settle = async () => {
      await page.waitForLoadState("networkidle");
      while (Date.now() - last < 3000) await page.waitForTimeout(250);
    };
    if (route) await page.goto(base + route);
    return { context, page, errors, finished, settle };
  }

  // ---- the first screen ---------------------------------------------------
  const cold = await fresh();
  await cold.page.locator("#start-card").waitFor();
  const awaited = () => GLOBE_FILES.filter((name) => !cold.finished.some((request) => request.url().endsWith(`/${name}`)));
  for (const until = Date.now() + 120000; awaited().length && Date.now() < until;) await cold.page.waitForTimeout(250);
  await cold.settle();
  const rows = [];
  for (const request of cold.finished) {
    const url = new URL(request.url());
    rows.push({ address: url.pathname + url.search, bytes: (await request.sizes()).responseBodySize, request });
  }
  const total = rows.reduce((sum, row) => sum + row.bytes, 0);

  await record("first load: no more bytes than before", async () => {
    console.log(`  ${total} bytes in ${rows.length} requests (ceiling ${CEILING}); the ten largest (all with HEP_FIRST_LOAD_ALL=1):`);
    for (const row of [...rows].sort((a, b) => b.bytes - a.bytes).slice(0, process.env.HEP_FIRST_LOAD_ALL ? rows.length : 10)) console.log(`    ${row.bytes}  ${row.address}`);
    assert.ok(rows.length > 40, `the page was measured (${rows.length} requests)`);
    assert.deepEqual(awaited(), [], "the globe's own files are part of the count");
    const packed = await rows.find((row) => row.address.endsWith("/atlas.json")).request.response();
    assert.equal((await packed.allHeaders())["content-encoding"], "gzip", "bytes are counted as served with gzip");
    assert.ok(total <= CEILING, `${total} bytes is over the ceiling of ${CEILING}`);
  });

  await record("first load: nothing that only a later page needs", async () => {
    const early = rows.map((row) => row.address).filter((address) => LATER.some((pattern) => pattern.test(address))
      || (/\/js\/views\//.test(address) && !VIEW_MODULES.includes(address.split("/").pop())));
    assert.deepEqual(early, []);
    assert.deepEqual(cold.errors, []);
  });

  await record("first load: each file once", async () => {
    const seen = new Set();
    const twice = rows.map((row) => row.address).filter((address) => seen.size === seen.add(address).size);
    assert.deepEqual(twice, []);
  });

  await record("first load: the four pictures are small", async () => {
    const door = rows.filter((row) => row.address.startsWith("/atlas/door/"));
    // Until the front door has pictures there is nothing to measure; from then on all four are required.
    if (!door.length && !fs.existsSync(path.join(__dirname, "..", "static", "atlas", "door"))) return "no front-door pictures yet";
    const found = new Map(door.map((row) => [row.address.split("/").pop().replace(/\.(svg|webp)$/, ""), row]));
    assert.deepEqual(PICTURES.filter((name) => !found.has(name)), [], "all four are on the first screen");
    const render = door.some((row) => row.address.endsWith("detector.webp"));
    let sum = 0;
    for (const row of found.values()) {
      const body = await (await row.request.response()).body();
      sum += row.address.endsWith(".svg") ? Math.min(row.bytes, zlib.gzipSync(body).length) : row.bytes;
    }
    const limit = (render ? 45 : 15) * 1024;
    assert.ok(sum <= limit, `the pictures are ${sum} bytes, over ${limit}`);
    return undefined;
  });
  await cold.context.close();

  // ---- what waits still opens ----------------------------------------------
  // Each opens from an empty cache. With its module blocked the message appears; then it works.
  async function gate(page, pattern) {
    const state = { blocked: true };
    await page.route(pattern, (route) => (state.blocked ? route.abort() : route.continue()));
    return state;
  }
  const exportReady = (page) => page.waitForFunction(() => {
    const download = document.querySelector(".export-download");
    return download && !download.disabled && window.__hepAtlasExport.last;
  });

  await record("deferred parts still open: a map address", async () => {
    const { context, page, errors } = await fresh("/atlas/map/cern");
    await page.locator("#map-view .leaflet-pane").first().waitFor({ state: "attached" });
    assert.equal(await page.locator(".map-load-error").count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
    const second = await fresh(null);
    const net = await gate(second.page, /\/js\/localmap\.js/);
    await second.page.goto(`${base}/atlas/map/cern`);
    const alert = second.page.locator(".map-load-error [role=alert]");
    await alert.waitFor();
    assert.match(await alert.innerText(), new RegExp(FAILED));
    assert.equal(await second.page.locator("#export-btn").isDisabled(), true, "nothing to make a picture of");
    net.blocked = false;
    await second.page.getByRole("button", { name: "Try again" }).click();
    await second.page.locator("#map-view .leaflet-pane").first().waitFor({ state: "attached" });
    assert.equal(await second.page.locator(".map-load-error").count(), 0);
    assert.equal(await second.page.locator("#export-btn").isEnabled(), true);
    assert.deepEqual(second.errors, []);
    await second.context.close();
  });

  await record("deferred parts still open: a map left before it arrives is not drawn", async () => {
    const { context, page, errors } = await fresh(null);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route(/\/js\/localmap\.js/, async (route) => { await held; await route.continue(); });
    await page.goto(`${base}/atlas`);
    await page.locator("#start-card").waitFor();
    const go = (to) => page.evaluate((href) => import("/atlas/js/state.js").then((state) => state.navigate(href)), to);
    await go({ entity: { type: "map", slug: "cern" } });
    await go({ entity: { type: "facility", slug: "cern" } });
    release();
    // The record is waited for, however busy the machine; then the map gets its time to intrude.
    await page.locator("#detail-panel h2").waitFor({ timeout: 60000 });
    await page.waitForTimeout(1500);
    assert.equal(await page.locator("#atlas-main.is-map-route").count(), 0);
    assert.equal(await page.locator("#map-view").count(), 0, "the map is not opened over the record");
    assert.equal(await page.locator("#detail-panel h2").isVisible(), true);
    assert.deepEqual(errors, []);
    await context.close();
  });

  /** Notes in `window.__early` every read of a moved field from a record that details.json has not
   * completed yet: such a read finds nothing, and the page would say, or skip, something untrue. */
  const watchEarlyReads = (context) => context.addInitScript((fields) => {
    window.__early = [];
    window.__complete = false;
    const json = Response.prototype.json;
    Response.prototype.json = async function read() {
      const value = await json.call(this);
      if (!this.url.endsWith("/generated/atlas.json")) return value;
      for (const [name, table] of Object.entries(value)) {
        if (name === "maps" || !table || typeof table !== "object") continue;
        for (const [id, whole] of Object.entries(table)) {
          for (const field of fields) {
            if (Object.hasOwn(whole, field)) window.__early.push(`atlas.json still carries ${id} ${field}`);
            Object.defineProperty(whole, field, {
              configurable: true,
              get() {
                if (!window.__complete) window.__early.push(`${id} ${field} ${new Error().stack.split("\n").slice(2, 4).join(" ")}`);
                return undefined;
              },
              set(given) {
                window.__complete = true; // the merge is one synchronous step
                Object.defineProperty(whole, field, { value: given, configurable: true, writable: true, enumerable: true });
              },
            });
          }
        }
      }
      return value;
    };
  }, DETAIL_FIELDS);

  await record("the parts of a record: nothing reads one before details.json is there", async () => {
    assert.ok(DETAIL_FIELDS.length >= 10 && DETAIL_FIELDS.includes("summary"), `${DETAIL_FIELDS}`);
    // The lists, the filters and the years need none of it: the file is not even asked for. The
    // search does (which machines and detectors the views' own rows name), and waits for it.
    const { context, page, errors } = await fresh(null);
    await watchEarlyReads(context);
    let asked = 0;
    page.on("request", (request) => { if (/\/details\.json/.test(request.url())) asked += 1; });
    await page.goto(`${base}/atlas?y=1995&f_status=active`);
    await page.locator("#start-card").waitFor({ state: "attached" });
    for (const mode of ["results", "topic", "docs", "tours"]) {
      await page.evaluate((name) => import("/atlas/js/state.js").then((state) => state.navigate({ mode: name })), mode);
      await page.locator("#mode-panel h2").waitFor();
      await page.waitForFunction(() => !document.querySelector("#mode-panel .loading-note"));
    }
    await page.evaluate(() => import("/atlas/js/state.js").then((state) => state.navigate({ mode: null, year: 2012 })));
    await page.locator("#timeline-bar").waitFor();
    assert.equal(asked, 0, "none of it needs details.json");
    await page.locator("#atlas-search").fill("energy frontier");
    await page.locator(".search-result", { hasText: "frontier" }).first().waitFor();
    assert.deepEqual(await page.evaluate(() => window.__early.slice(0, 5)), []);
    assert.equal(asked, 1);
    assert.deepEqual(errors, []);
    await context.close();

    // What needs it waits for it, however late it comes: a record, a map, a view, a tour's step.
    const waits = [
      ["/atlas/experiment/dune", "#detail-panel .record-card"], ["/atlas/detector/cms", "#detail-panel .record-card"],
      ["/atlas/facility/cern", "#detail-panel .record-card"], ["/atlas/topic/neutrino-oscillations", "#detail-panel .panel-lede, #detail-panel .plain-question"],
      ["/atlas/map/fermilab", "#map-view .record-card"], ["/atlas/view/compare/dune,juno", ".view-host table"],
      ["/atlas/view/detector-scale", ".view-host svg"], ["/atlas/view/energy-frontier", ".view-host svg"],
      ["/atlas/tour/higgs-hunt?step=1", "#tour-card h2"],
    ].filter(([address]) => !process.env.HEP_EARLY || address.includes(process.env.HEP_EARLY));
    for (const [address, drawn] of waits) {
      const late = await fresh(null);
      await watchEarlyReads(late.context);
      await late.page.route(/\/details\.json/, async (route) => {
        await new Promise((resolve) => { setTimeout(resolve, 2500); });
        await route.continue();
      });
      await late.page.goto(base + address);
      await late.page.locator(drawn).first().waitFor({ timeout: 90000 });
      await late.page.waitForFunction(() => window.__complete).catch(() => { throw new Error(`${address} never asked for details.json`); });
      assert.deepEqual(await late.page.evaluate(() => window.__early.slice(0, 5)), [], address);
      assert.deepEqual(late.errors, [], address);
      await late.context.close();
    }
  });

  await record("the parts of a record: on a slow connection each place says it is loading", async () => {
    // Held until each has been seen; an empty stage or panel would read as "nothing here".
    for (const [address, place, drawn] of [
      ["/atlas/detector/cms", "#detail-panel .loading-note", "#detail-panel .record-card"],
      ["/atlas/map/fermilab", ".map-loading .loading-note", "#map-view .record-card"],
      ["/atlas/view/detector-scale", ".view-host .loading-note", ".view-host svg"],
    ]) {
      const { context, page, errors } = await fresh(null);
      let release;
      const held = new Promise((resolve) => { release = resolve; });
      await page.route(/\/details\.json/, async (route) => { await held; await route.continue(); });
      await page.goto(base + address);
      await page.locator(place).waitFor();
      assert.match(await page.locator(place).innerText(), /^Loading/, address);
      if (address.includes("/map/")) {
        // Left before it arrives, and come back to: one note, and none over the globe.
        const go = (entity) => page.evaluate((to) => import("/atlas/js/state.js").then((state) => state.navigate({ entity: to })), entity);
        await go(null);
        await page.locator(".map-loading").waitFor({ state: "detached" });
        await go({ type: "map", slug: "fermilab" });
        await page.locator(place).waitFor();
        assert.equal(await page.locator(".map-loading").count(), 1);
      }
      release();
      await page.locator(drawn).first().waitFor({ timeout: 90000 });
      assert.equal(await page.locator(".map-loading").count(), 0, address);
      assert.deepEqual(errors, [], address);
      await context.close();
    }
  });

  await record("the parts of a record: blocked, the page says so and never calls them unrecorded", async () => {
    const { context, page, errors } = await fresh(null);
    const net = await gate(page, /\/details\.json/);
    const go = (type, slug) => page.evaluate((entity) => import("/atlas/js/state.js").then((state) => state.navigate({ entity })), { type, slug });
    await page.goto(`${base}/atlas/detector/cms`);
    await page.locator("#detail-panel", { hasText: "Could not load this entity" }).waitFor();
    assert.doesNotMatch(await page.locator("#detail-panel").innerText(), /not recorded/i);
    await go("view", "detector-scale");
    await page.locator(".view-error", { hasText: "This view could not be loaded" }).waitFor();
    await go("map", "fermilab");
    await page.locator(".map-load-error", { hasText: FAILED }).waitFor();
    net.blocked = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await page.locator("#map-view .record-card").first().waitFor();
    await go("detector", "cms");
    await page.locator("#detail-panel .record-card").waitFor();
    assert.match(await page.locator("#detail-panel .panel-lede").innerText(), /\w+ \w+/);
    assert.deepEqual(errors, []);
    await context.close();
  });

  await record("deferred parts still open: Save image on a view", async () => {
    const { context, page, errors } = await fresh(null);
    const net = await gate(page, /\/js\/export\.js/);
    await page.goto(`${base}/atlas/view/limits/wimp-si`);
    const button = page.locator("#export-btn");
    // The button is on once the view's figure is ready (the app has wired it by then).
    await page.waitForFunction(() => window.__hepAtlasExport && !document.getElementById("export-btn").disabled
      && document.querySelector(".view-host svg"));
    await openMenu(page);
    await button.click();
    const alert = page.locator("#export-popover [role=alert]");
    await alert.waitFor();
    assert.equal(await alert.innerText(), FAILED);
    assert.equal(await button.isEnabled(), true);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#export-popover").isHidden(), true);
    assert.equal(await page.evaluate(() => document.activeElement.id), "menu-btn");
    await clickMenu(page, "#export-btn");
    await alert.waitFor();
    net.blocked = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await exportReady(page);
    assert.equal(await page.locator(".export-title").count(), 1, "one dialog");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#export-popover").isHidden(), true);
    assert.deepEqual(errors, []);
    await context.close();
  });

  await record("deferred parts still open: Print facility sheet", async () => {
    const { context, page, errors } = await fresh(null);
    const net = await gate(page, /\/js\/export\.js/);
    await page.goto(`${base}/atlas/facility/cern`);
    await page.locator("#detail-panel h2").waitFor();
    await page.evaluate(() => { window.__printCalls = 0; window.print = () => { window.__printCalls += 1; }; });
    const button = page.locator(".print-sheet-btn");
    await button.click();
    await page.locator(".print-sheet-note", { hasText: FAILED }).waitFor();
    assert.equal(await button.isEnabled(), true);
    net.blocked = false;
    await button.click();
    await page.waitForFunction(() => window.__printCalls > 0);
    assert.equal(await page.locator("#print-sheet .ps-map img").count(), 1, "the sheet has its map");
    assert.deepEqual(errors, []);
    await context.close();
  });

  await record("deferred parts still open: the search, asked for on the first use of the box", async () => {
    // Held back: what is typed (and Enter) before the data arrives is answered when it does.
    const { context, page, errors } = await fresh(null);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    let asked = 0;
    await page.route(/\/search\.json/, async (route) => { asked += 1; await held; await route.continue(); });
    await page.goto(`${base}/atlas`);
    await page.locator("#start-card").waitFor();
    assert.equal(asked, 0, "not fetched before the box is used");
    const box = page.locator("#atlas-search");
    await box.focus();
    await page.waitForFunction(() => document.activeElement.id === "atlas-search");
    await box.pressSequentially("Fermilab");
    const note = page.locator(".search-note");
    await note.waitFor();
    assert.equal(await note.innerText(), "Loading the search\u2026");
    assert.equal(await page.locator("#search-status").innerText(), "Loading the search\u2026");
    assert.equal(await page.locator("#search-results li").count(), 0, "no list, and no 'No match', while it is loading");
    assert.equal(asked, 1, "fetched once, on the first focus");
    await box.press("Enter");
    assert.equal(new URL(page.url()).pathname, "/atlas", "nothing opens before the data is there");
    release();
    // Enter opened the best match once the data arrived (the address changes at once; the record
    // itself is drawn by the panel, which other suites prove).
    await page.waitForURL((url) => url.pathname === "/atlas/facility/fermilab");
    assert.equal(await note.isHidden(), true);
    assert.equal(await box.inputValue(), "");
    assert.equal(asked, 1);
    assert.deepEqual(errors, []);
    await context.close();

    // Blocked: the note says so; the next keystroke asks again and the list appears.
    const second = await fresh(null);
    const net = await gate(second.page, /\/search\.json/);
    await second.page.goto(`${base}/atlas`);
    await second.page.locator("#start-card").waitFor();
    const again = second.page.locator("#atlas-search");
    await again.fill("Fermila");
    const failedNote = second.page.locator(".search-note", { hasText: "The search could not be loaded. Check the connection and try again." });
    await failedNote.waitFor();
    assert.match(await second.page.locator("#search-status").innerText(), /could not be loaded/);
    assert.equal(await second.page.locator("#search-results li").count(), 0);
    net.blocked = false;
    await again.pressSequentially("b");
    await second.page.locator(".search-result").first().waitFor();
    assert.match(await second.page.locator(".search-result").first().innerText(), /^Fermi\b.* \u2014 Facility$/);
    assert.equal(await second.page.locator(".search-note").isHidden(), true);
    await again.press("Escape");
    assert.equal(await second.page.locator("#search-results").isHidden(), true);
    assert.deepEqual(second.errors, []);
    await second.context.close();
  });

  await record("deferred parts still open: the Results and Documents lists, and a result's place on the globe", async () => {
    // Results, blocked: the list's heading over the message; Retry draws the list.
    const { context, page, errors } = await fresh(null);
    const asked = [];
    page.on("request", (request) => { if (/\/(results|documents)\.json/.test(request.url())) asked.push(request.url().split("/").pop()); });
    const net = await gate(page, /\/results\.json/);
    await page.goto(`${base}/atlas`);
    await page.locator("#start-card").waitFor();
    assert.deepEqual(asked, [], "neither is fetched for the first screen");
    await page.locator('#start-card [data-start-action="globe"]').click();
    await clickMode(page, "results");
    const alert = page.locator("#mode-panel [role=alert]");
    await alert.waitFor();
    assert.equal(await alert.innerText(), "The results could not be loaded. Check the connection and try again.");
    assert.equal(await page.locator("#mode-panel h2").innerText(), "Results");
    assert.equal(await page.locator('#mode-buttons [data-mode="results"]').getAttribute("aria-pressed"), "true");
    net.blocked = false;
    await page.locator("#mode-panel").getByRole("button", { name: "Retry" }).click();
    await page.locator("#results-mode-list li").first().waitFor();
    assert.match(await page.locator("#results-count").innerText(), /^Showing \d+ of \d+ results$/);
    assert.equal(await page.locator("#mode-panel h2").count(), 1, "one list, not two");
    // Documents, held back: the note, then the list in its place.
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route(/\/documents\.json/, async (route) => { await held; await route.continue(); });
    await clickMode(page, "docs");
    const note = page.locator("#mode-panel .loading-note");
    await note.waitFor();
    assert.equal(await note.innerText(), "Loading the documents\u2026");
    assert.equal(await page.locator("#mode-panel h2").innerText(), "Document library");
    release();
    await page.locator("#docs-count").waitFor();
    assert.match(await page.locator("#docs-count").innerText(), /^Showing \d+ of \d+ documents$/);
    assert.equal(await note.count(), 0);
    assert.equal(await page.locator("#mode-panel .mode-close").count(), 1, "the list that replaced the note keeps its own close button");
    assert.deepEqual(errors, []);
    await context.close();

    // An address that opens on the list is drawn with it, and a result still marks its laboratory.
    const direct = await fresh("/atlas?m=results");
    await direct.page.locator("#results-mode-list li").first().waitFor();
    assert.equal(await direct.page.locator("#mode-panel .loading-note").count(), 0);
    await direct.context.close();
    const result = await fresh("/atlas/result/atlas-higgs-observation-2012");
    await result.page.waitForFunction(() => [...document.querySelectorAll(".atlas-marker.is-selected")]
      .some((el) => /CERN/.test(el.getAttribute("aria-label") || "")));
    assert.deepEqual(result.errors, []);
    await result.context.close();
    // So does a document: the globe goes to the first thing it describes (SuperKEKB: KEK).
    const doc = await fresh("/atlas/document/superkekb-collider-nima-2018");
    await doc.page.waitForFunction(() => [...document.querySelectorAll(".atlas-marker.is-selected")]
      .some((el) => /KEK/.test(el.getAttribute("aria-label") || "")));
    assert.deepEqual(doc.errors, []);
    await doc.context.close();
  });

  await record("deferred parts still open: the notation face, and the interface's symbols look the same from either file", async () => {
    const { context, page, errors, finished } = await fresh("/atlas");
    await page.locator("#start-card").waitFor();
    const fetched = (name) => finished.some((request) => request.url().endsWith(`/vendor/fonts/${name}`));
    const ready = (text) => page.evaluate((sample) => document.fonts.check("16px 'STIX Two Math'", sample), text);
    // The first screen draws its three symbols (close, play, more) from the small file.
    await page.waitForFunction(() => document.fonts.check("16px 'STIX Two Math'", "\u00d7\u25b6\u22ef"));
    assert.equal(await page.locator("#start-card .start-close").innerText(), "\u00d7");
    assert.ok(fetched("stix-two-math-interface.woff2"), "the interface's symbols were fetched");
    assert.ok(!fetched("stix-two-math-subset.woff2"), "the notation face was not");
    assert.equal(await ready("\u03b8\u2081\u2083 \u00b1"), false, "and is not there yet");
    // A record whose text has notation (theta one-three) brings it.
    await page.goto(`${base}/atlas/result/daya-bay-observation-2012`);
    await page.locator("#detail-panel h2").first().waitFor();
    await page.waitForFunction(() => document.fonts.check("16px 'STIX Two Math'", "\u03b8\u2081\u2083 \u00b1"));
    assert.ok(fetched("stix-two-math-subset.woff2"), "the notation face came with the first notation");
    assert.match(await page.locator("#detail-panel").innerText(), /\u03b8/);
    // Each of the thirteen symbols is the same drawing, pixel for pixel and to the same width,
    // whichever of the two files it is taken from.
    const different = await page.evaluate(async () => {
      const small = new FontFace("symbols small", "url(/atlas/vendor/fonts/stix-two-math-interface.woff2)");
      const large = new FontFace("symbols large", "url(/atlas/vendor/fonts/stix-two-math-subset.woff2)");
      await Promise.all([small.load(), large.load()]);
      document.fonts.add(small);
      document.fonts.add(large);
      const draw = (family, symbol) => {
        const canvas = document.createElement("canvas");
        canvas.width = 120;
        canvas.height = 120;
        const pen = canvas.getContext("2d");
        pen.font = `72px ${family}`;
        pen.fillText(symbol, 10, 90);
        return `${pen.measureText(symbol).width} ${canvas.toDataURL()}`;
      };
      const out = [];
      for (const symbol of "\u00d7\u2190\u2192\u2194\u22ef\u2318\u23f8\u25b4\u25b6\u25b8\u25be\u25c9\u25ce") {
        const one = draw('"symbols small"', symbol);
        // A symbol missing from the small file would be drawn by the browser's own face in both.
        if (one !== draw('"symbols large"', symbol) || one === draw("serif", symbol)) out.push(symbol);
      }
      return out;
    });
    assert.deepEqual(different, []);
    assert.deepEqual(errors, []);
    await context.close();
  });

  await record("deferred parts still open: the tables of a page without WebGL", async () => {
    // The page reports no WebGL2, as tests/browser_atlas.cjs arranges it.
    const { context, page, errors, finished } = await fresh(null);
    await context.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function patched(type, ...rest) {
        return type === "webgl2" ? null : original.call(this, type, ...rest);
      };
    });
    const net = await gate(page, /\/js\/fallback\.js/);
    await page.goto(`${base}/atlas`);
    // Without the code for the tables there is nothing to show: the page says so.
    const alert = page.locator("#atlas-error-message");
    await alert.waitFor();
    assert.match(await alert.innerText(), /^HEP Atlas could not load: .*Check your connection and retry\.$/);
    net.blocked = false;
    await page.reload();
    await page.locator(".fallback-notice").waitFor();
    assert.ok(await page.locator(".fallback-table").first().locator("tbody tr").count() > 50, "the facilities are listed");
    assert.ok(await page.locator(".fallback-table a[href^='/atlas/result/']").count() > 100, "and the results");
    const names = finished.map((request) => request.url().split("/").pop());
    assert.ok(names.includes("fallback.js") && names.includes("results.json"), "both were asked for here");
    assert.ok(!names.includes("globe.gl.min.js"), "and the globe was not");
    assert.deepEqual(errors, [], "the start that failed was reported on the page, not thrown");
    await context.close();
  });

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} first-load checks passed`);
  process.exit(failed ? 1 : 0);
})();
