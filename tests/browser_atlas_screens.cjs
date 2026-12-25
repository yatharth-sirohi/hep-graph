/* What a reader sees on the globe's screens, as the screen review found it wrong.
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_screens.cjs
   Uses the generated data tree. Every wait is on state (the globe's isSettled hook), never a time. */
const assert = require("node:assert/strict");
const { chromium, webkit, firefox } = require("playwright");
const { clickMenu, clickMode, openMenu } = require("./browser_support/atlas_shell.cjs");

const base = process.env.HEP_URL || "http://127.0.0.1:8790";
const LAPTOP = { width: 1440, height: 900 };
const PHONE = { width: 360, height: 780 };

(async () => {
  const browser = await { chromium, webkit, firefox }[process.env.HEP_BROWSER || "chromium"].launch();
  const results = [];
  const errors = [];

  async function settled(page) {
    const quiet = () => page.waitForFunction(() => {
      const globe = document.getElementById("globe-container").atlasGlobe;
      return !!globe && globe.isSettled();
    }, null, { timeout: 60000 });
    await quiet();
    // Two frames on, a pass the last one asked for has been armed; wait for that one too.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
    await quiet();
  }

  async function open(size, path, { firstVisit = false } = {}) {
    const context = await browser.newContext({
      viewport: size, reducedMotion: "reduce", ...(size.width <= 900 ? { hasTouch: true } : {}),
    });
    if (!firstVisit) {
      await context.addInitScript(() => {
        try { window.localStorage.setItem("hep-atlas.start-here", "dismissed"); } catch (error) { /* none */ }
      });
    }
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`${path}: ${error.message}`));
    await page.goto(`${base}${path}`);
    await page.waitForFunction(() => document.querySelectorAll(".atlas-marker").length > 0, null, { timeout: 90000 });
    await settled(page);
    return { context, page };
  }

  async function record(name, fn) {
    try {
      await fn();
      console.log(`PASS ${name}`);
      results.push(true);
    } catch (error) {
      console.log(`FAIL ${name}\n  ${String((error && error.stack) || error).slice(0, 2000)}`);
      results.push(false);
    }
  }

  // Markers as drawn: centre, box, whether it is seen, its caption and whether that is seen.
  const markers = (page) => page.evaluate(() => {
    const seen = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
    const stage = document.getElementById("globe-stage").getBoundingClientRect();
    let free = stage.bottom;
    for (const sheet of document.querySelectorAll("#detail-panel, #start-card")) {
      const box = sheet.getBoundingClientRect();
      if (box.height && box.width >= stage.width * 0.9) free = Math.min(free, box.top);
    }
    const rows = [...document.querySelectorAll(".atlas-marker")].map((el) => {
      const glyph = el.querySelector(":scope > svg").getBoundingClientRect();
      const label = el.querySelector(".atlas-marker-label");
      const box = label.getBoundingClientRect();
      const x = glyph.left + glyph.width / 2;
      const y = glyph.top + glyph.height / 2;
      return {
        seen: seen(el.querySelector(":scope > svg")) && !el.classList.contains("is-absent"),
        cluster: el.classList.contains("is-cluster"),
        lit: el.classList.contains("is-highlighted"),
        crowded: el.classList.contains("is-crowded"),
        r: glyph.width / 2,
        facility: el.classList.contains("tier-facility"),
        x, y, glyph: { left: glyph.left, right: glyph.right, top: glyph.top, bottom: glyph.bottom },
        text: label.textContent,
        labelSeen: seen(label) && box.width > 0,
        label: { left: box.left, right: box.right, top: box.top, bottom: box.bottom },
      };
    });
    return { rows, stage: { left: stage.left, right: stage.right, top: stage.top, bottom: free } };
  });
  const overlap = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const inside = (m, stage) => m.x >= stage.left && m.x <= stage.right && m.y >= stage.top && m.y <= stage.bottom;

  for (const size of [LAPTOP, PHONE]) {
    await record(`a topic's lit places are on the free stage (${size.width})`, async () => {
      for (const slug of ["dark-energy", "neutrino-physics"]) {
        const { context, page } = await open(size, `/atlas/topic/${slug}`);
        await page.locator("#detail-panel h2").waitFor();
        await settled(page);
        const { rows, stage } = await markers(page);
        const lit = rows.filter((m) => m.seen && m.lit && inside(m, stage));
        assert.ok(lit.length >= (slug === "dark-energy" ? 3 : 1), `${slug}: ${lit.length} lit markers on the free stage`);
        await context.close();
      }
    });
  }

  await record("a topic's lit places are never put away for dimmed ones; no number is left behind", async () => {
    for (const [size, slug] of [[LAPTOP, "solar-neutrinos"], [PHONE, "collider-physics"], [PHONE, "neutrino-physics"]]) {
      const { context, page } = await open(size, `/atlas/topic/${slug}`);
      await page.locator("#detail-panel h2").waitFor();
      await settled(page);
      const { rows } = await markers(page);
      assert.deepEqual(rows.filter((m) => m.crowded && m.labelSeen), [], `${slug}: a number without its ring`);
      const kept = rows.filter((m) => m.lit && m.seen && !m.crowded);
      for (const m of rows.filter((row) => row.lit && row.crowded)) {
        assert.ok(kept.some((o) => Math.hypot(o.x - m.x, o.y - m.y) < 0.8 * (o.r + m.r) + 6), `${slug}: ${m.text} gave way to a dimmed symbol`);
      }
      await context.close();
    }
  });

  await record("phone door: a plain globe behind it, and numbered rings once it is closed", async () => {
    const { context, page } = await open(PHONE, "/atlas", { firstVisit: true });
    await page.locator("#start-card").waitFor();
    assert.equal((await markers(page)).rows.filter((m) => m.seen || m.labelSeen).length, 0);
    await page.locator('#start-card [data-start-action="globe"]').click();
    await settled(page);
    const rings = (await markers(page)).rows.filter((m) => m.seen && m.cluster);
    assert.ok(rings.length > 0);
    for (const ring of rings) assert.ok(ring.labelSeen && /^\d+$/.test(ring.text), JSON.stringify(ring));
    await context.close();
  });

  for (const size of [LAPTOP, PHONE]) {
    await record(`at rest every ring is on top and numbered (${size.width})`, async () => {
      const { context, page } = await open(size, "/atlas?welcome=0");
      const { rows, stage } = await markers(page);
      const stray = rows.filter((m) => m.crowded && m.labelSeen);
      assert.deepEqual(stray, [], "a symbol that is put away leaves no number or name behind");
      for (const ring of rows.filter((m) => m.seen && m.cluster && inside(m, stage))) {
        assert.ok(ring.labelSeen, `a ring without its number: ${JSON.stringify(ring)}`);
        const top = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".atlas-marker.is-cluster"), [ring.x, ring.y]);
        assert.ok(top, `a ring is under something at ${ring.x}, ${ring.y}`);
      }
      if (size.width < 600) {
        for (const m of rows.filter((r) => r.seen)) {
          assert.ok(m.x - stage.left >= 20 && stage.right - m.x >= 20, `a symbol at the screen's edge: ${m.x}`);
        }
      }
      await context.close();
    });

    await record(`Europe opened: names keep off symbols and CERN is named (${size.width})`, async () => {
      const { context, page } = await open(size, "/atlas?welcome=0");
      const counts = await page.locator(".atlas-marker.is-cluster").allInnerTexts();
      const most = Math.max(...counts.map(Number));
      await page.locator(".atlas-marker.is-cluster", { hasText: new RegExp(`^${most}$`) }).first().evaluate((el) => el.click());
      await page.waitForFunction(() => [...document.querySelectorAll(".atlas-marker .atlas-marker-label")]
        .some((l) => l.textContent === "CERN" && getComputedStyle(l).visibility !== "hidden"), null, { timeout: 60000 });
      await settled(page);
      const rows = (await markers(page)).rows.filter((m) => m.seen);
      const named = rows.filter((m) => m.labelSeen && !m.cluster);
      assert.ok(named.length >= 4, `${named.length} places named`);
      for (const m of named) {
        const hit = rows.find((other) => other !== m && (other.facility || other.cluster) && overlap(m.label, other.glyph));
        assert.ok(!hit, `${m.text} is crossed by a symbol (${hit && hit.text})`);
      }
      await context.close();
    });
  }

  await record("Filters: Completed draws finished places; nothing left says so and clears", async () => {
    const { context, page } = await open(LAPTOP, "/atlas?welcome=0");
    await clickMenu(page, "#filters-btn");
    await page.locator("#filter-era-completed").check();
    await settled(page);
    assert.ok((await markers(page)).rows.some((m) => m.seen), "finished places are on the globe");
    assert.equal(await page.locator("#filter-empty").isVisible(), false);
    assert.match(await page.locator('label[for="filter-era-completed"]').innerText(), /\(\d+ places?, \d+ experiments?\)/);
    await page.goto(`${base}/atlas?rg=Unknown`);
    await page.locator("#filter-empty").waitFor();
    assert.match(await page.locator("#filter-empty").innerText(), /No (places|laboratories) match/);
    const clear = await page.locator("#filter-empty-clear").evaluate((el) => [getComputedStyle(el).backgroundColor, el.className]);
    assert.deepEqual(clear, ["rgba(0, 0, 0, 0)", "text-btn"], "the button is drawn in the site's colours, so its words can be read");
    await page.locator("#filter-empty-clear").click();
    await page.locator("#filter-empty").waitFor({ state: "hidden" });
    await context.close();
  });

  await record("Search: the kind is readable on the highlighted row", async () => {
    const { context, page } = await open(PHONE, "/atlas?welcome=0");
    await page.locator("#atlas-search").fill("neutrino");
    await page.locator(".search-result .search-type").first().waitFor();
    await page.keyboard.press("ArrowDown");
    const colours = await page.locator(".search-result.is-active").evaluate((row) => ({
      row: getComputedStyle(row).color, kind: getComputedStyle(row.querySelector(".search-type")).color,
    }));
    assert.equal(colours.kind, colours.row);
    await context.close();
  });

  await record("Save image paints the beam labels that are seen, and no others", async () => {
    const { context, page } = await open(LAPTOP, "/atlas?welcome=0");
    const count = await page.evaluate(async () => {
      const { beamLabelSeen } = await import("/atlas/js/export.js");
      const container = document.getElementById("globe-container");
      const labels = [...container.querySelectorAll(".atlas-beam-label")];
      return {
        all: labels.length,
        painted: labels.filter((el) => beamLabelSeen(el, container)).length,
        resting: labels.filter((el) => el.classList.contains("is-resting")).length,
      };
    });
    assert.ok(count.resting > 0, JSON.stringify(count));
    assert.equal(count.painted, 0, "no pill is seen on the resting globe, so none is painted");
    await context.close();
  });

  await record("a list panel has a close button, and the globe stands beside it", async () => {
    const { context, page } = await open(LAPTOP, "/atlas?welcome=0");
    const middle = async () => {
      const rows = (await markers(page)).rows.filter((m) => m.seen);
      return Math.min(...rows.map((m) => m.x));
    };
    const before = await middle();
    await clickMode(page, "topic");
    await page.locator("#mode-panel .mode-close").waitFor();
    await settled(page);
    assert.ok(await middle() > before + 150, "the globe moved clear of the panel");
    await page.locator("#mode-panel .mode-close").click();
    await page.locator("#mode-panel").waitFor({ state: "hidden" });
    await context.close();
  });

  await record("phone: the Menu saves the globe's picture", async () => {
    const { context, page } = await open(PHONE, "/atlas?welcome=0");
    await openMenu(page);
    await page.locator("#phone-more-section #export-btn").click();
    await page.locator("#export-popover .export-download").waitFor();
    assert.equal(await page.locator("#filters-panel.is-open").count(), 0);
    await context.close();
  });

  await record("a projector link keeps its theme on the way to the coverage report and back", async () => {
    const { context, page } = await open(LAPTOP, "/atlas?theme=projector");
    assert.match(await page.locator(".footer-coverage").getAttribute("href"), /about\.html\?theme=projector#coverage$/);
    await page.locator(".footer-coverage").click();
    await page.locator("#coverage-gaps table").waitFor({ timeout: 60000 });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "projector");
    assert.equal(await page.locator(".about-header .brand").getAttribute("href"), "/atlas/?theme=projector");
    await context.close();
  });

  await record("no page errors", async () => assert.deepEqual(errors, []));
  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
  process.exit(results.every(Boolean) ? 0 : 1);
})();
