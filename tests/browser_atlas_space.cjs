/* A38: the record panels of the detectors in space say they are in orbit, not on the globe.
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_space.cjs
   Uses the generated data tree. HEP_SHOTS=<dir> also writes pictures at 1440x900 and 360x780. */
const assert = require("node:assert/strict");
const { chromium, webkit, firefox } = require("playwright");

const base = process.env.HEP_URL || "http://127.0.0.1:8790";
const shots = process.env.HEP_SHOTS;
(async () => {
  const browser = await { chromium, webkit, firefox }[process.env.HEP_BROWSER || "chromium"].launch();
  const errors = [];
  for (const [width, height] of [[1440, 900], [360, 780]]) {
    const context = await browser.newContext({ viewport: { width, height } });
    for (const [type, slug, where] of [
      ["experiment", "ams-02", "On the International Space Station"],
      ["detector", "fermi-lat", "Orbiting the Earth at about 565 km, on the Fermi satellite"],
      ["experiment", "dampe", "In a Sun-synchronous orbit at 500 km"],
      ["experiment", "calet", "On the International Space Station"],
    ]) {
      const page = await context.newPage();
      page.setDefaultTimeout(120000);
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`${base}/atlas/${type}/${slug}`);
      const line = page.locator("#detail-panel .orbit-line");
      await line.waitFor();
      assert.match(await page.locator("#detail-panel .panel-subtitle").first().innerText(), /· In orbit$/, `${slug} under its name`);
      assert.equal(await line.innerText(), `In orbit: ${where}. It is not on the globe, which shows places on the ground.`, `${slug} at ${width}`);
      assert.doesNotMatch(await page.locator("#detail-panel").textContent(), /Placements|Beam and sites/, `${slug}: no section about places on the ground`);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(wide <= 1, `${slug} at ${width}: the page is ${wide}px too wide`);
      if (shots) {
        await page.screenshot({ path: `${shots}/${type}-${slug}-${width}.png` });
        await line.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${shots}/${type}-${slug}-${width}-line.png` });
      }
      console.log(`PASS ${type} ${slug} at ${width}`);
      await page.close();
    }
    await context.close();
  }
  assert.deepEqual(errors, []);
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });
