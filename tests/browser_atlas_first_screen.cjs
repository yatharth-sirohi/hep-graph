/* How many words the first screen asks a newcomer to read, before any click.
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_first_screen.cjs
   Uses the generated data tree. The limits are 60 words on a laptop and 35 on a phone.
   This file holds the header, timeline and footer to their authored words and to the limits
   together with the cluster numbers. The front door's words, the first visit and the globe's
   names are added with the front door and the label rule. */
const assert = require("node:assert/strict");
const { chromium, webkit, firefox } = require("playwright");
const { visibleWords } = require("./browser_support/visible_words.cjs");

const base = process.env.HEP_URL || "http://127.0.0.1:8790";
const SIZES = [
  { width: 1440, height: 900, limit: 60 }, { width: 1280, height: 720, limit: 60 },
  { width: 360, height: 780, limit: 35 }, { width: 390, height: 844, limit: 35 },
];
const AUTHORED = {
  laptop: { header: "HEP Atlas Search the Atlas Start Browse Map key Menu", timeline: "2026", footer: "Partial coverage" },
  phone: { header: "HEP Atlas Search the atlas Start Menu", timeline: "2026", footer: "Partial coverage" },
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

  async function arrive(size, query = "") {
    const phone = size.width <= 900;
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height }, ...(phone ? { hasTouch: true } : {}),
    });
    await context.addInitScript(() => {
      try { window.localStorage.setItem("hep-atlas.start-here", "dismissed"); } catch (error) { /* no storage */ }
    });
    const page = await context.newPage();
    await page.goto(`${base}/atlas${query}`);
    await page.waitForFunction(() => document.querySelectorAll(".atlas-marker").length > 0, null, { timeout: 45000 });
    await page.waitForLoadState("networkidle");
    return { context, page, phone };
  }

  for (const size of SIZES) {
    for (const theme of ["standard", "projector"]) {
      const label = `${size.width}x${size.height}, ${theme}`;
      await record(`first screen: the header, timeline and footer say exactly their words (${label})`, async () => {
        const { context, page, phone } = await arrive(size, theme === "projector" ? "?theme=projector" : "");
        const seen = await visibleWords(page);
        for (const [region, words] of Object.entries(AUTHORED[phone ? "phone" : "laptop"])) {
          assert.equal(sorted(seen.regions[region] || []), sorted(words.split(" ")), `${region}: ${JSON.stringify(seen.regions)}`);
        }
        await context.close();
      });
      await record(`first screen: a return visit is within ${size.limit} words, names on the globe aside (${label})`, async () => {
        const { context, page } = await arrive(size, theme === "projector" ? "?theme=projector" : "");
        // The globe turns, so the cluster numbers in view change: the highest of six samples.
        let highest = { counted: 0 };
        for (let sample = 0; sample < 6; sample += 1) {
          const seen = await visibleWords(page);
          const named = (seen.regions["globe labels"] || []).length + (seen.regions["beam labels"] || []).length;
          if (seen.total - named > highest.counted) highest = { counted: seen.total - named, ...seen };
          await page.waitForTimeout(2500);
        }
        console.log(`  ${highest.counted} words (${highest.total} with the globe's names) at ${label}`);
        assert.ok(highest.counted > 0, "something was counted");
        assert.ok(highest.counted <= size.limit, `${highest.counted} words: ${JSON.stringify(highest.regions)}`);
        await context.close();
      });
    }
  }

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
