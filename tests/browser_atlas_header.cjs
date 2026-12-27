/* The header cut to search and four actions, and everything it used to hold, still reachable.
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_header.cjs
   Uses the generated data tree. */
const assert = require("node:assert/strict");
const { chromium, webkit, firefox } = require("playwright");
const { openMenu, openBrowse, clickMenu, clickMode, openTimelineOptions } = require("./browser_support/atlas_shell.cjs");

const base = process.env.HEP_URL || "http://127.0.0.1:8790";
const LAPTOP = { width: 1440, height: 900 };
const PHONE = { width: 360, height: 780 };
// Every control that left the header, the footer or the timeline bar, by where it now is.
const BROWSE_ROWS = ['[data-mode=""]', '[data-mode="topic"]', '[data-mode="results"]', '[data-mode="docs"]', "#tours-mode-btn"];
const MENU_ROWS = ["#filters-btn", "#theme-btn", "#export-btn", "#share-link", "#help-btn",
  'a[href="/atlas/about.html"]', 'a[href^="mailto:"]', "a.brand"];
const IDS = ["mode-buttons", "tours-mode-btn", "filters-btn", "theme-btn", "export-btn", "export-popover", "share-link",
  "share-status", "help-btn", "data-version-label", "start-here-link", "key-btn", "key-body", "menu-btn", "browse-btn",
  "timeline-mode-year", "timeline-mode-range", "timeline-speed", "timeline-play", "timeline-options"];

(async () => {
  const browser = await { chromium, webkit, firefox }[process.env.HEP_BROWSER || "chromium"].launch();
  const results = [];
  const errors = [];
  async function record(name, fn) {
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
  async function open(route = "/atlas", viewport = LAPTOP) {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce", ...(viewport.width <= 900 ? { hasTouch: true } : {}) });
    await context.addInitScript(() => {
      try { window.localStorage.setItem("hep-atlas.start-here", "dismissed"); } catch (error) { /* no storage */ }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on("pageerror", (error) => errors.push(error.message));
    // about.html asks its host for an analytics script that no local server has.
    page.on("console", (message) => {
      if (message.type() === "error" && !`${message.text()} ${message.location().url}`.includes("/_vercel/")) errors.push(message.text());
    });
    await page.goto(base + route);
    // Ready when the route is drawn: the controls are wired before that.
    const ready = route.includes("/map/") ? ".is-map-route .leaflet-container" : route.includes("/view/") ? ".is-view-route #view-body svg"
      : ".atlas-marker";
    await page.locator(ready).first().waitFor({ state: "attached", timeout: 60000 });
    await page.waitForLoadState("networkidle");
    return page;
  }
  const visible = (page, selector) => page.locator(selector).isVisible();
  const focused = (page) => page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.className));
  const headerControls = (page) => page.evaluate(() => [...document.querySelectorAll(".atlas-header a[href], .atlas-header button, .atlas-header input, .atlas-header select, .atlas-header [tabindex]:not([tabindex='-1'])")]
    .filter((el) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 0)
    .map((el) => el.id || el.outerHTML.slice(0, 60)).sort());

  /** Press Tab until the focused element matches; fails if it never does. */
  async function tabTo(page, selector) {
    for (let i = 0; i < 40; i += 1) {
      if (await page.evaluate((s) => !!document.activeElement && document.activeElement.matches(s), selector)) return;
      await page.keyboard.press("Tab");
    }
    assert.fail(`Tab never reached ${selector}`);
  }

  await record("header: search and four actions, nothing else", async () => {
    const laptop = await open();
    assert.deepEqual(await headerControls(laptop), ["atlas-search", "browse-btn", "key-btn", "menu-btn", "start-here-link"]);
    const phone = await open("/atlas", PHONE);
    assert.deepEqual(await headerControls(phone), ["atlas-search", "phone-filters-btn", "start-here-link"]);
  });

  await record("header: Tab goes search, Start, Browse, Map key, Menu, and then into the page", async () => {
    const page = await open();
    await page.locator("#atlas-search").focus();
    const order = [];
    for (let i = 0; i < 5; i += 1) {
      await page.keyboard.press("Tab");
      order.push(await focused(page));
    }
    assert.deepEqual(order.slice(0, 4), ["start-here-link", "browse-btn", "key-btn", "menu-btn"]);
    assert.equal(await page.evaluate(() => !!document.activeElement.closest(".atlas-header")), false, `after Menu: ${order[4]}`);
  });

  await record("every moved control is reachable by keyboard", async () => {
    // What pressing Enter on each does.
    const acts = {
      '[data-mode=""]': (page) => page.waitForFunction(() => !location.search.includes("m=")),
      '[data-mode="topic"]': (page) => page.locator("#mode-panel .topic-tree").waitFor(),
      '[data-mode="results"]': (page) => page.locator("#results-mode-list").waitFor(),
      '[data-mode="docs"]': (page) => page.waitForFunction(() => location.search.includes("m=docs")),
      "#tours-mode-btn": (page) => page.locator(".tour-list .tour-row").first().waitFor(),
      "#filters-btn": (page) => page.locator("#filters-panel.is-open").waitFor(),
      "#theme-btn": (page) => page.waitForFunction(() => document.documentElement.dataset.theme === "projector"),
      "#export-btn": (page) => page.locator("#export-popover .export-download").waitFor(),
      "#share-link": (page) => page.waitForFunction(() => document.getElementById("share-status").textContent.trim()),
      "#help-btn": (page) => page.locator("#start-card").waitFor(),
      'a[href="/atlas/about.html"]': (page) => page.waitForURL(/\/atlas\/about\.html$/),
      'a[href^="mailto:"]': (page) => page.waitForFunction(() => window.__mailed === true),
      "a.brand": (page) => page.waitForURL((url) => url.pathname === "/"),
    };
    for (const [button, rows] of [["#browse-btn", BROWSE_ROWS], ["#menu-btn", MENU_ROWS]]) {
      for (const row of rows) {
        const page = await open(row === '[data-mode=""]' ? "/atlas?m=topic" : "/atlas");
        // A mail link cannot be followed here: note that the key press reached it.
        await page.evaluate(() => document.querySelector('a[href^="mailto:"]').addEventListener("click", (e) => { e.preventDefault(); window.__mailed = true; }));
        await tabTo(page, button);
        await page.keyboard.press("Enter");
        await tabTo(page, row);
        await page.keyboard.press("Enter");
        await acts[row](page).catch((error) => { throw new Error(`${row}: ${error.message}`); });
        await page.context().close();
      }
    }
    const page = await open();
    await tabTo(page, "#timeline-options");
    await page.keyboard.press("Enter");
    await tabTo(page, "#timeline-mode-range");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("timeline-readout").textContent.includes("–"));
    await tabTo(page, "#timeline-speed");
    await page.keyboard.press("Enter");
    assert.equal((await page.locator("#timeline-speed").innerText()).trim(), "2×");
    await page.keyboard.press("Escape");
    assert.equal(await visible(page, "#timeline-options-row"), false, "Escape closes the row");
    assert.equal(await focused(page), "timeline-options");
    assert.equal(await page.locator("#timeline-options").getAttribute("aria-expanded"), "false");
  });

  await record("menus: Escape, outside press and focus-out close; focus returns", async () => {
    const page = await open("/atlas/facility/cern");
    await page.locator("#detail-panel h2").waitFor();
    for (const name of ["browse", "menu"]) {
      const button = page.locator(`#${name}-btn`);
      const popover = `#${name}-popover`;
      assert.equal(await button.getAttribute("aria-controls"), `${name}-popover`);
      await button.click();
      assert.equal(await visible(page, popover), true);
      assert.equal(await button.getAttribute("aria-expanded"), "true");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Escape");
      assert.equal(await visible(page, popover), false, `Escape closes ${name}`);
      assert.equal(await button.getAttribute("aria-expanded"), "false");
      assert.equal(await focused(page), `${name}-btn`);
      assert.equal(await visible(page, "#detail-panel h2"), true, "and leaves the record open");
      await button.click();
      await page.locator(".atlas-title").click();
      assert.equal(await visible(page, popover), false, `a press outside closes ${name}`);
      await button.click();
      await page.locator("#atlas-search").focus();
      assert.equal(await visible(page, popover), false, `focus leaving closes ${name}`);
      await button.click();
      await button.click();
      assert.equal(await visible(page, popover), false, `its own button closes ${name}`);
    }
    // One at a time: each closes the other, the Key and the save-image dialog.
    await page.locator("#menu-btn").click();
    await page.locator("#browse-btn").click();
    assert.equal(await visible(page, "#menu-popover"), false);
    await page.locator("#key-btn").click();
    await page.locator("#key-popover").waitFor();
    await page.locator("#menu-btn").focus();
    await page.keyboard.press("Enter");
    assert.equal(await visible(page, "#key-popover"), false, "Menu closes the Key");
    await page.locator("#export-btn").click();
    await page.locator("#export-popover .export-download").waitFor();
    assert.equal(await visible(page, "#menu-popover"), false, "a chosen row closes the Menu");
    await page.locator("#browse-btn").focus();
    await page.keyboard.press("Enter");
    assert.equal(await visible(page, "#export-popover"), false, "Browse closes the save-image dialog");
    assert.equal(await visible(page, "#browse-popover"), true);
    assert.equal(await focused(page), "browse-btn");
    // A row that shows its result keeps the Menu open.
    await clickMenu(page, "#theme-btn");
    assert.equal(await visible(page, "#menu-popover"), true, "Projector keeps the Menu open");
    await page.locator("#share-link").click();
    await page.waitForFunction(() => document.getElementById("share-status").textContent.trim());
    assert.equal(await visible(page, "#menu-popover"), true, "so does Copy share link");
    assert.equal(await visible(page, "#share-status"), true);
    // What the help row opens gives focus back to Menu.
    await clickMenu(page, "#help-btn");
    await page.locator("#start-card").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await focused(page), "menu-btn");
    // Escape in the timeline's row leaves the record alone too.
    await openTimelineOptions(page);
    await page.locator("#timeline-speed").focus();
    await page.keyboard.press("Escape");
    assert.equal(await visible(page, "#detail-panel h2"), true);
  });

  await record("Browse says which list is open, and a list chosen on a map or a view leaves it", async () => {
    const page = await open();
    const browse = page.locator("#browse-btn");
    await clickMode(page, "results");
    await page.locator("#results-mode-list").waitFor();
    assert.equal(await browse.getAttribute("aria-label"), "Browse, showing Results");
    assert.match(await browse.getAttribute("class"), /has-mode/);
    await clickMode(page, "");
    await page.locator("#mode-panel").waitFor({ state: "hidden" });
    assert.equal(await browse.getAttribute("aria-label"), null);
    for (const route of ["/atlas/map/cern", "/atlas/view/underground"]) {
      for (const viewport of [LAPTOP, PHONE]) {
        const covered = await open(route, viewport);
        await clickMode(covered, "topic");
        await covered.locator("#mode-panel .topic-tree").waitFor()
          .catch(async (error) => { throw new Error(`${route} at ${viewport.width}, ${covered.url()}: ${error.message}`); });
        assert.equal(new URL(covered.url()).pathname, "/atlas", `${route} at ${viewport.width}`);
      }
    }
  });

  await record("a panel over the globe's side moves the globe into the space it leaves free", async () => {
    const page = await open("/atlas?m=results");
    const shift = () => page.evaluate(() => document.getElementById("globe-container").atlasGlobe.viewShift()[0]);
    const free = () => page.evaluate(() => {
      const panel = document.getElementById("mode-panel").getBoundingClientRect();
      return (panel.right - document.getElementById("globe-container").getBoundingClientRect().left) / 2;
    });
    await page.waitForFunction(() => document.getElementById("globe-container")?.atlasGlobe?.viewShift()[0] > 100);
    assert.ok(Math.abs((await shift()) - (await free())) <= 2, `shift ${await shift()} for a panel ending at ${2 * (await free())}`);
    await clickMode(page, "");
    await page.waitForFunction(() => document.getElementById("globe-container").atlasGlobe.viewShift()[0] === 0);
  });

  await record("Menu shows how many filters are on", async () => {
    const page = await open("/atlas?rg=Europe,Asia");
    assert.equal(await visible(page, "#menu-badge"), true);
    assert.equal(await page.locator("#menu-badge").innerText(), "2");
    assert.equal(await page.locator("#filters-badge").textContent(), "2");
    assert.equal(await page.locator("#menu-btn").getAttribute("aria-label"), "Menu, 2 filters active");
    await clickMenu(page, "#filters-btn");
    await page.locator("#filter-clear-all").click();
    assert.equal(await visible(page, "#menu-badge"), false);
    assert.equal(await page.locator("#menu-btn").getAttribute("aria-label"), null);
    const phone = await open("/atlas?rg=Europe", PHONE);
    await phone.locator("#phone-filters-btn .phone-badge").waitFor();
    assert.equal(await phone.locator("#phone-filters-btn .phone-badge").innerText(), "1");
  });

  await record("phone: the Menu sheet holds it all in order, and the header fits on the globe, a map and a view", async () => {
    for (const route of ["/atlas", "/atlas/map/cern", "/atlas/view/underground"]) {
      const page = await open(route, PHONE);
      const fits = await page.evaluate(() => [...document.querySelectorAll(".atlas-header button")]
        .filter((el) => el.checkVisibility()).map((el) => el.getBoundingClientRect())
        .every((r) => r.left >= 0 && r.right <= window.innerWidth && r.height >= 44));
      assert.equal(fits, true, `${route}: every header button is on screen and 44 px high`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, route);
      assert.ok((await page.locator(".atlas-header").boundingBox()).height <= 112, `${route}: two rows of header`);
      await openMenu(page);
      const sheet = await page.evaluate(() => [...document.querySelectorAll("#filters-panel > .phone-section, #filters-panel > .filters-disclosure")]
        .filter((el) => el.checkVisibility()).map((el) => el.querySelector("summary").textContent.trim()));
      const all = ["View", "Display", "Key", "Filters", "More", "About this data"];
      assert.deepEqual(sheet, route === "/atlas" ? all : all.filter((t) => t !== "Key" && t !== "Filters"), route);
      for (const selector of ["#share-link", "#help-btn", 'a[href="/atlas/about.html"]', 'a[href^="mailto:"]', "a.brand"]) {
        const row = page.locator(`#phone-more-section ${selector}`);
        await row.scrollIntoViewIfNeeded();
        assert.ok((await row.boundingBox()).height >= 44, `${route}: ${selector} is a 44 px row`);
      }
      assert.match(await page.locator("#phone-data-section").innerText(), /data version/);
      // "Questions, tours and help" opens the card and puts the sheet away.
      await page.locator("#help-btn").click();
      await page.locator("#start-card").waitFor();
      assert.equal(await page.locator("#filters-panel.is-open").count(), 0, route);
      await page.keyboard.press("Escape");
      assert.equal(await focused(page), "phone-filters-btn", `${route}: focus is back on Menu`);
      await page.context().close(); // an open globe or map starves the next page on a machine without a GPU
    }
  });

  // Two frames: what watches the sheets (phone.js) has answered by then.
  const settle = (page) => page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
  await record("phone: Menu opens over a list and over a record, and makes way when another opens", async () => {
    const onTop = (page) => page.evaluate(() => {
      const box = document.querySelector("#filters-panel").getBoundingClientRect();
      return box.left === 0 && box.right === window.innerWidth && [30, box.width / 2, box.width - 30].every((x) => (
        [60, 120, 200].every((y) => document.elementFromPoint(box.left + x, box.top + y)?.closest("#filters-panel"))));
    });
    for (const [route, panel] of [["/atlas?m=results", "#mode-panel"], ["/atlas/experiment/dune", "#detail-panel"]]) {
      const page = await open(route, PHONE);
      await page.locator(`${panel} h2`).first().waitFor();
      await openMenu(page);
      await settle(page);
      assert.equal(await page.locator("#filters-panel.is-open").count(), 1, `${route}: Menu stays open`);
      assert.equal(await onTop(page), true, `${route}: and is in front of what was open`);
      assert.deepEqual(await page.locator(panel).evaluate((el) => {
        const box = el.getBoundingClientRect();
        return [box.left, box.right - window.innerWidth];
      }), [0, 0], `${route}: which keeps the whole width under it`);
      assert.equal(await page.locator("#phone-filters-btn").getAttribute("aria-expanded"), "true");
      await page.keyboard.press("Escape");
      assert.equal(await page.locator("#filters-panel.is-open").count(), 0, `${route}: Escape closes it`);
      assert.equal(await page.locator(panel).isVisible(), true, `${route}: and only it`);
      // Another list, chosen in it, takes its place.
      await openMenu(page);
      await page.locator('#mode-buttons [data-mode="docs"]').click();
      await page.locator("#docs-count").waitFor();
      await settle(page);
      assert.equal(await page.locator("#filters-panel.is-open").count(), 0, `${route}: the new list replaces Menu`);
      assert.equal(await page.evaluate(() => {
        const box = document.querySelector("#mode-panel h2").getBoundingClientRect();
        return !!document.elementFromPoint(box.left + 20, box.top + box.height / 2)?.closest("#mode-panel")
          && !!document.elementFromPoint(180, 600)?.closest("#mode-panel");
      }), true, `${route}: and the list chosen is in front, not under a record`);
      await page.context().close();
    }
  });

  await record("phone: a figure view opens on its picture, not on its words", async () => {
    for (const [route, picture, lede] of [
      ["energy-frontier", "#ef-chart svg", ".ch-lede"], ["underground", "#ug-chart svg", ".ch-lede"],
      ["detector-scale", ".ds-svg", ".ds-lede"], ["beam-section/lbnf", ".bs-figure", ".bs-lede"],
      ["results-story", ".rs-scroll", ".rs-lede"],
    ]) {
      const page = await open(`/atlas/view/${route}`, PHONE);
      // A chart may be drawn again while it settles: wait for one that is on the page, then read it.
      const top = async (selector) => (await page.waitForFunction((css) => {
        const box = document.querySelector(css)?.getBoundingClientRect();
        return box && box.width > 0 && box.height > 0 ? { y: box.top + window.scrollY } : null;
      }, selector)).evaluate((found) => found.y);
      assert.ok(await top(picture) < 520, `${route}: the picture starts at ${await top(picture)} px`);
      assert.ok(await top(lede) > await top(picture), `${route}: the introduction follows the picture`);
      await page.context().close();
    }
  });

  await record("resizing across 900 px keeps every control", async () => {
    const page = await open();
    const census = () => page.evaluate((ids) => Object.fromEntries(ids.map((id) => {
      const found = document.querySelectorAll(`[id="${id}"]`);
      return [id, { count: found.length, parent: found[0] && (found[0].parentElement.id || found[0].parentElement.className) }];
    })), IDS);
    const order = () => page.evaluate(() => [...document.querySelectorAll("#menu-popover > *")].map((el) => el.id || el.getAttribute("href")));
    const before = await census();
    const rows = await order();
    for (const [id, at] of Object.entries(before)) assert.equal(at.count, 1, `one #${id}`);
    for (let turn = 0; turn < 2; turn += 1) {
      await page.setViewportSize(PHONE);
      await page.locator("#phone-filters-btn").waitFor();
      const small = await census();
      for (const [id, at] of Object.entries(small)) assert.equal(at.count, 1, `one #${id} on a phone`);
      await openMenu(page);
      for (const selector of ["#theme-btn", "#share-link", "#help-btn", "#data-version-label"]) {
        assert.equal(await visible(page, selector), true, `${selector} is in the sheet`);
      }
      await page.keyboard.press("Escape");
      await page.setViewportSize(LAPTOP);
      await page.locator("#phone-filters-btn").waitFor({ state: "detached" });
      assert.deepEqual(await census(), before, "every control is back where it was");
      assert.deepEqual(await order(), rows, "and the Menu's rows are in their order");
    }
    await openBrowse(page);
    assert.equal(await visible(page, "#mode-buttons"), true);
  });

  /* Something that finishes loading late takes focus to its heading; while the reader has a header
     menu open it must not, because focus leaving closes the menu. Each case holds one request,
     opens a control, then lets the request go. */
  async function openHeld(route, held, viewport = LAPTOP) {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce", ...(viewport.width <= 900 ? { hasTouch: true } : {}) });
    await context.addInitScript(() => {
      try { window.localStorage.setItem("hep-atlas.start-here", "dismissed"); } catch (error) { /* no storage */ }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on("pageerror", (error) => errors.push(error.message));
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let asked;
    const request = new Promise((resolve) => { asked = resolve; });
    await page.route(held, async (r) => { asked(); await gate; await r.continue(); });
    await page.goto(base + route, { waitUntil: "commit" });
    await request;
    return { page, release };
  }
  const settleLate = async (page) => {
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => new Promise((done) => setTimeout(() => requestAnimationFrame(() => done()), 500)));
  };
  // Everything that arrives late: what to hold, how to know it has arrived, and its heading.
  const LATE = {
    view: { route: "/atlas/view/plot", held: "**/js/views/plot.js", arrived: "#view-body svg", heading: "view-title" },
    "tour step": { route: "/atlas/tour/higgs-mass?step=3", held: "**/js/views/plot.js", arrived: "#view-body svg", heading: "tour-card" },
    record: { route: "/atlas/experiment/dune", held: "**/generated/atlas.json", arrived: "[data-record] h2", heading: null },
    "map drawer": { route: "/atlas/map/cern?sel=experiment:atlas", held: "**/generated/atlas.json", arrived: "#map-drawer-panel[data-record] h2", heading: null },
  };
  const headingFocused = (page, late) => page.evaluate(([id, arrived]) => (id ? document.activeElement.id === id
    : document.activeElement === document.querySelector(arrived)), [late.heading, late.arrived]);

  for (const [name, late] of Object.entries(LATE)) {
    await record(`a ${name} that arrives late takes focus when no menu is open`, async () => {
      const { page, release } = await openHeld(late.route, late.held);
      release();
      await page.locator(late.arrived).first().waitFor({ state: "attached", timeout: 60000 });
      await settleLate(page);
      assert.equal(await headingFocused(page, late), true, `focus is on ${await focused(page)}`);
    });

    // Until atlas.json has come only Browse and Menu are wired.
    const openers = name === "view" ? ["#browse-btn", "#menu-btn", "#start-here-link", "#atlas-search"] : ["#browse-btn", "#menu-btn"];
    for (const opener of openers) {
      await record(`a ${name} that arrives late leaves ${opener} open`, async () => {
        const { page, release } = await openHeld(late.route, late.held);
        if (late.held.endsWith("plot.js")) await page.locator("#view-body .loading-note").waitFor();
        if (opener === "#atlas-search") await page.locator(opener).pressSequentially("dune");
        else await page.locator(opener).click();
        await page.locator(`${opener}[aria-expanded="true"]`).waitFor();
        const before = await focused(page);
        release();
        await page.locator(late.arrived).first().waitFor({ state: "attached", timeout: 60000 });
        await settleLate(page);
        assert.equal(await page.locator(opener).getAttribute("aria-expanded"), "true", "it closed by itself");
        assert.equal(await focused(page), before, "focus moved");
      });
    }
  }

  await record("a view that arrives late leaves the phone's Menu sheet open", async () => {
    const { page, release } = await openHeld(LATE.view.route, LATE.view.held, PHONE);
    await page.locator("#view-body .loading-note").waitFor();
    await page.locator("#phone-filters-btn").click();
    await page.locator("#filters-panel.is-open").waitFor();
    release();
    await page.locator(LATE.view.arrived).first().waitFor({ state: "attached", timeout: 60000 });
    await settleLate(page);
    assert.equal(await page.locator("#filters-panel.is-open").count(), 1);
    assert.equal(await page.evaluate(() => !!document.activeElement.closest("#filters-panel")), true, "focus left the sheet");
  });

  await record("no console errors", async () => assert.deepEqual(errors, []));
  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
