/* How many words the first screen asks a newcomer to read, before any click.
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_first_screen.cjs
   Uses the generated data tree. The limits are 60 words on a laptop and 35 on a phone, on a
   first visit (the front door open) and on a return visit. Everything a reader can see counts,
   cluster numbers included; no facility or beam is named at rest. The header, front door,
   timeline and footer are also held to their authored words. */
const assert = require("node:assert/strict");
const { chromium, webkit, firefox } = require("playwright");
const { visibleWords } = require("./browser_support/visible_words.cjs");

const base = process.env.HEP_URL || "http://127.0.0.1:8790";
const SIZES = [
  { width: 1440, height: 900, limit: 60 }, { width: 1280, height: 720, limit: 60 },
  { width: 360, height: 780, limit: 35 }, { width: 390, height: 844, limit: 35 },
];
const TILES = "Walk into a detector Ride a beam Go underground See the big results Questions and help Explore the globe";
const AUTHORED = {
  laptop: {
    header: "HEP Atlas Search the Atlas Start Browse Map key Menu",
    door: `Where to first? Particle physics, mapped and sourced. ${TILES}`,
    timeline: "2026", footer: "Partial coverage",
  },
  phone: { header: "HEP Atlas Search the Atlas Start Menu", door: `Where to first? ${TILES}`, timeline: "2026", footer: "Partial coverage" },
};
const sorted = (words) => [...words].sort().join(" ");

(async () => {
  const browser = await { chromium, webkit, firefox }[process.env.HEP_BROWSER || "chromium"].launch();
  const results = [];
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

  await record("the counter counts", async () => {
    const context = await browser.newContext({ viewport: { width: 600, height: 400 } });
    const page = await context.newPage();
    await page.setContent(`<style>body{margin:0;font:16px sans-serif}
      .clip{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
      .cover{position:absolute;left:0;top:200px;width:300px;height:40px;background:#000}</style>
      <p>one two <b>three</b> &middot; &rarr;</p>
      <p style="display:none">none</p><p style="visibility:hidden">invisible</p><p style="opacity:0.01">faint</p>
      <span class="clip">clipped</span><p style="position:absolute;left:0;top:200px;margin:0">covered</p><div class="cover"></div>
      <p style="position:absolute;top:900px">below</p><p style="position:fixed;left:590px;top:100px;margin:0;white-space:nowrap">mostly-outside-the-window</p><details><summary></summary>folded</details>`);
    const seen = await visibleWords(page);
    assert.deepEqual(seen.words, ["one", "two", "three"]);
    assert.equal(seen.total, 3);
    await context.close();
  });

  // The card opens once the data is in. Someone on a slow phone may be typing by then.
  await record("a search begun before the page is ready is not shut by the front door", async () => {
    const context = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
    const page = await context.newPage();
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route(/generated\/(?:[^/]+\/)?atlas[^/]*\.json/, async (route) => { await held; await route.continue(); });
    await page.goto(`${base}/atlas`, { waitUntil: "commit" });
    await page.locator("#atlas-search").click();
    await page.locator("#atlas-search").fill("DUNE");
    release();
    await page.waitForFunction(() => document.querySelectorAll(".atlas-marker").length > 0, null, { timeout: 45000 });
    assert.equal(await page.locator("#start-card").isVisible(), false, "the card stays shut");
    assert.equal(await page.evaluate(() => document.activeElement.id), "atlas-search", "the keyboard stays in the search box");
    await page.locator("#search-results li[role=option]").first().waitFor({ timeout: 45000 });
    await context.close();
  });

  await record("a record picked while the globe is still loading is not covered by the front door", async () => {
    const context = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
    const page = await context.newPage();
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route(/globe\.gl|three/, async (route) => { await held; await route.continue(); });
    await page.goto(`${base}/atlas`, { waitUntil: "commit" });
    await page.locator("#atlas-search").fill("DUNE");
    const early = await page.locator("#search-results li[role=option]").first()
      .waitFor({ timeout: 20000 }).then(() => true, () => false);
    if (early) await page.locator("#search-results li[role=option]").first().click();
    release();
    if (!early) await page.locator("#search-results li[role=option]").first().click();
    await page.waitForFunction(() => document.querySelectorAll(".atlas-marker").length > 0, null, { timeout: 60000 });
    await page.locator("#detail-panel .record-card").waitFor({ timeout: 45000 });
    await page.waitForTimeout(1500);
    assert.equal(await page.locator("#start-card").isVisible(), false, "the record stays in view");
    await context.close();
  });

  // A first visit opens the front door on a bare /atlas; a return visit remembers it was dismissed.
  // Projector is the remembered theme, so that the address stays bare.
  async function arrive(size, theme, visit) {
    const phone = size.width <= 900;
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height }, ...(phone ? { hasTouch: true } : {}),
    });
    await context.addInitScript(([projector, returning]) => {
      try {
        window.localStorage.clear();
        if (projector) window.localStorage.setItem("hep-atlas.theme", "projector");
        if (returning) window.localStorage.setItem("hep-atlas.start-here", "dismissed");
      } catch (error) { /* no storage */ }
    }, [theme === "projector", visit === "return"]);
    const page = await context.newPage();
    await page.goto(`${base}/atlas`);
    await page.waitForFunction(() => document.querySelectorAll(".atlas-marker").length > 0, null, { timeout: 45000 });
    await page.waitForLoadState("networkidle");
    assert.equal(await page.locator("#start-card").isVisible(), visit === "first", "the front door opens on a first visit only");
    assert.equal(await page.evaluate(() => document.documentElement.getAttribute("data-theme") === "projector"), theme === "projector");
    return { context, page, phone };
  }

  for (const size of SIZES) {
    for (const theme of ["standard", "projector"]) {
      for (const visit of ["first", "return"]) {
        const label = `${size.width}x${size.height}, ${theme}, ${visit} visit`;
        let samples = [];
        let phone = false;
        await record(`first screen: at most ${size.limit} words (${label})`, async () => {
          const arrived = await arrive(size, theme, visit);
          phone = arrived.phone;
          // The globe turns, so the cluster numbers in view change: six samples over fifteen seconds.
          for (let sample = 0; sample < 6; sample += 1) {
            samples.push(await visibleWords(arrived.page));
            if (sample < 5) await arrived.page.waitForTimeout(3000);
          }
          await arrived.context.close();
          const highest = samples.reduce((top, seen) => (seen.total > top.total ? seen : top));
          console.log(`  ${highest.total} words (${(highest.regions["cluster counts"] || []).length} cluster numbers) at ${label}`);
          assert.ok(highest.total > 0, "something was counted");
          assert.ok(highest.total <= size.limit, `${highest.total} words: ${JSON.stringify(highest.regions)}`);
        });
        await record(`first screen: exactly the authored words (${label})`, async () => {
          assert.ok(samples.length, "the page was sampled");
          const expected = AUTHORED[phone ? "phone" : "laptop"];
          const seen = samples[0];
          for (const region of ["header", "door", "timeline", "footer"]) {
            const words = region === "door" && visit === "return" ? "" : expected[region];
            assert.equal(sorted(seen.regions[region] || []), sorted(words.split(" ").filter(Boolean)), `${region}: ${JSON.stringify(seen.regions)}`);
          }
          assert.deepEqual(seen.regions.other || [], [], "nothing else is on the first screen");
        });
        await record(`first screen: no facility or beam names at rest (${label})`, async () => {
          assert.ok(samples.length, "the page was sampled");
          for (const seen of samples) {
            assert.deepEqual(seen.regions["globe labels"] || [], []);
            assert.deepEqual(seen.regions["beam labels"] || [], []);
          }
        });
      }
    }
  }

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
