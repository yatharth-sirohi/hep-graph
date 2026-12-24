/* The ways into the walk-in pages, by keyboard alone at both sizes: Browse's "See and do", the link
   first inside a record's Explore block, and the line-up table's "3D" links.
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_entry_points.cjs
   Which record gets which link is proved for every record by tests/test_atlas_entry_points.py. */
const assert = require("node:assert/strict");
const { chromium, webkit, firefox } = require("playwright");

const base = process.env.HEP_URL || "http://127.0.0.1:8790";
const SIZES = [{ width: 1440, height: 900 }, { width: 360, height: 780 }];
const SEE_AND_DO = [
  ["Walk-in detectors", "/atlas/view/models"], ["Things to do", "/atlas/view/activities"], ["Physics plots", "/atlas/view/plot"],
];
// One record of each kind that offers a way in: the link's words and where it goes.
const PANELS = [
  ["/atlas/detector/atlas", "Look inside", "/atlas/view/model/atlas"],
  ["/atlas/detector/hyper-kamiokande", "See it in 3D", "/atlas/view/model/hyper-kamiokande"],
  ["/atlas/experiment/cms", "Look inside", "/atlas/view/model/cms"],
  ["/atlas/site/snolab-underground-lab", "Ride down to this laboratory", "/atlas/view/shaft/snolab-underground-lab"],
  ["/atlas/accelerator/lhc", "Ride this beam", "/atlas/view/ride/lhc"],
  ["/atlas/beamline/lbnf", "Ride this beam", "/atlas/view/ride/lbnf"],
];

(async () => {
  const browser = await { chromium, webkit, firefox }[process.env.HEP_BROWSER || "chromium"].launch();
  let failed = 0;
  for (const viewport of SIZES) {
    const record = async (name, route, fn) => {
      const label = `${name} [${viewport.width}x${viewport.height}]`;
      const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
      await context.addInitScript(() => localStorage.setItem("hep-atlas.start-here", "dismissed"));
      const page = await context.newPage();
      page.setDefaultTimeout(180000);
      try {
        await page.goto(base + route);
        await fn(page);
        console.log(`PASS ${label}`);
      } catch (error) {
        failed += 1;
        console.log(`FAIL ${label}\n  ${String((error && error.stack) || error).slice(0, 1500)}`);
      }
      await context.close();
    };
    /** Tab from `from` to `to`, then Enter: only what a keyboard reaches. */
    const tabAndEnter = async (page, from, to) => {
      await page.locator(from).first().focus();
      for (let i = 0; i < 60; i += 1) {
        if (await page.evaluate((s) => !!document.activeElement?.matches(s), to)) { await page.keyboard.press("Enter"); return; }
        await page.keyboard.press("Tab");
      }
      assert.fail(`Tab never reached ${to}`);
    };
    const landed = async (page, path) => {
      await page.waitForURL((url) => url.pathname === path);
      await page.locator("#view-host:not(.hidden) #view-title").waitFor();
    };

    for (const [words, path] of SEE_AND_DO) {
      await record(`Browse, See and do: ${words}`, "/atlas", async (page) => {
        await page.locator(".atlas-marker").first().waitFor({ state: "attached" });
        const button = viewport.width <= 900 ? "#phone-filters-btn" : "#browse-btn";
        assert.equal(await page.locator("#see-and-do").isVisible(), false, "closed at rest");
        await tabAndEnter(page, "#atlas-search", button);
        const group = page.getByRole("group", { name: "See and do" });
        await group.waitFor();
        assert.deepEqual(await group.getByRole("link").allInnerTexts(), SEE_AND_DO.map((row) => row[0]));
        await tabAndEnter(page, button, `#see-and-do a[href="${path}"]`);
        await landed(page, path);
        assert.equal(await page.locator("#view-title").innerText(), words);
        assert.equal(await page.locator("#see-and-do").isVisible(), false, "and the menu is put away");
      });
    }
    for (const [route, words, path] of PANELS) {
      await record(`${route} offers "${words}"`, route, async (page) => {
        const link = page.locator("#detail-panel > .panel-explore > .panel-explore-title + .entry-links a").first();
        await link.waitFor();
        assert.ok((await link.innerText()).startsWith(words), await link.innerText());
        assert.equal(new URL(await link.getAttribute("href"), base).pathname, path);
        await tabAndEnter(page, "#detail-panel button, #detail-panel a", `#detail-panel .entry-links a[href^="${path}"]`);
        await landed(page, path);
      });
    }
    await record("a record without a walk-in page offers none", "/atlas/institution/aalto-university", async (page) => {
      await page.locator("#detail-panel .record-card").waitFor();
      assert.equal(await page.locator("#detail-panel .entry-links").count(), 0);
    });
    await record("the line-up table links to each model", "/atlas/view/detector-scale", async (page) => {
      const link = page.getByRole("link", { name: "3D model of ATLAS", exact: true });
      await link.waitFor();
      assert.equal(await link.innerText(), "3D");
      await link.focus();
      await page.keyboard.press("Enter");
      await landed(page, "/atlas/view/model/atlas");
    });
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
