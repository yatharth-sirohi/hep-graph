/* The detectors' sourced sizes in Compare and the detector line-up, at laptop and phone sizes.
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_detector_sizes.cjs
   Uses the generated data tree, with a few records from the research branches
   (tests/fixtures/detector_sizes) laid over it, split as the build splits them. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, webkit, firefox } = require("playwright");

const base = process.env.HEP_URL || "http://127.0.0.1:8790";
const fixtures = path.join(__dirname, "fixtures", "detector_sizes");
const output = process.env.HEP_ATLAS_OUTPUT;
const read = (dir) => fs.readdirSync(path.join(fixtures, dir))
  .map((file) => JSON.parse(fs.readFileSync(path.join(fixtures, dir, file), "utf8")));
const DETECTORS = read("detectors");
const SOURCES = read("sources");
const KEEP = ["value", "unit", "dimension", "display", "approx"];
const SPEC = {
  "details.json": (details) => {
    for (const record of DETECTORS) {
      (details[record.id] ||= {}).specs = Object.fromEntries(Object.entries(record.specs)
        .map(([key, q]) => [key, Object.fromEntries(KEEP.filter((k) => k in q).map((k) => [k, q[k]]))]));
    }
  },
  "provenance.json": (provenance) => {
    for (const record of DETECTORS) {
      for (const [key, q] of Object.entries(record.specs)) (provenance[record.id] ||= {})[`/specs/${key}`] = q;
    }
  },
  "sources.json": (sources) => { for (const source of SOURCES) sources[source.id] = source; },
};

(async () => {
  const browser = await { chromium, webkit, firefox }[process.env.HEP_BROWSER || "chromium"].launch();
  let failed = 0;
  for (const [device, options] of [
    ["laptop", { viewport: { width: 1440, height: 900 } }],
    ["phone", { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true }],
  ]) {
    const context = await browser.newContext(options);
    for (const [file, change] of Object.entries(SPEC)) {
      await context.route(`**/atlas/generated/${file}*`, async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        change(body);
        await route.fulfill({ response, json: body });
      });
    }
    const page = await context.newPage();
    page.setDefaultTimeout(120000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const sideways = () => page.evaluate(() => {
      const wide = (el) => (el ? el.scrollWidth - el.clientWidth > 1 : false);
      return [document.documentElement.scrollWidth > window.innerWidth + 1,
        wide(document.getElementById("view-host")), wide(document.querySelector(".ds-figure-scroll"))];
    });
    const record = async (name, fn) => {
      try {
        await fn();
        console.log(`PASS ${device}: ${name}`);
      } catch (error) {
        failed += 1;
        console.log(`FAIL ${device}: ${name}\n${error.stack || error}`);
      }
    };

    await record("the line-up draws a sized detector, counts the rest with why, gives the source, scrolls no way sideways", async () => {
      await page.goto(`${base}/atlas/view/detector-scale`);
      await page.locator('.ds-link[data-detector="detector:xmass"]').waitFor({ state: "attached" });
      assert.match(await page.locator('.ds-link[data-detector="detector:xmass"]').textContent(), /XMASS.*tank.*10 × 10\.5 m/);
      assert.equal(await page.locator('.ds-link[data-detector="detector:xenon10"]').count(), 0);
      const drawn = await page.locator(".ds-link").count();
      const left = await page.locator(".ds-skipped").innerText();
      const [, out, all] = left.match(/(\d+) of the (\d+) detectors in the Atlas are not drawn/);
      assert.equal(drawn + Number(out) + 1, Number(all), "drawn, left out and IceCube are every detector");
      assert.match(left, /record only the size of an inner volume/);
      await page.locator('.ds-skipped [data-why="inner"] summary').click();
      assert.match(await page.locator('.ds-skipped [data-why="inner"]').innerText(), /XENON10/);
      await page.locator("#view-method > summary").click();
      const cell = page.locator('[data-quote="detector:xmass|tank_height"]');
      await cell.locator("q").waitFor();
      assert.match(await cell.innerText(), /Water tank of the outer detector/);
      assert.match(await page.locator('[data-cite="detector:xmass|tank_height"] a').first().getAttribute("href"), /^https:/);
      assert.match(await page.locator('[data-measured="detector:xmass"]').innerText(), /Water tank of the outer detector/);
      assert.deepEqual(await sideways(), [false, false, false]);
      if (output) {
        fs.mkdirSync(output, { recursive: true });
        await page.screenshot({ path: path.join(output, `lineup-${device}.png`), timeout: 120000 });
      }
    });

    await record("Compare has a Detector size row with its note and source, in the table and the CSV", async () => {
      await page.goto(`${base}/atlas/view/compare/xmass,cms`);
      const row = page.locator('tr[data-row="size"]');
      await row.locator(".cmp-src").first().waitFor();
      const text = await row.innerText();
      assert.match(text, /Detector size/);
      assert.match(text, /Tank height: 10\.5 m/);
      assert.match(text, /Water tank of the outer detector/);
      assert.match(text, /Length: 21\.6 m/);
      const href = await row.locator(".cmp-src").first().getAttribute("href");
      const [download] = await Promise.all([
        page.waitForEvent("download"), page.getByRole("button", { name: /CSV/ }).click()]);
      const csv = fs.readFileSync(await download.path(), "utf8");
      const line = csv.split("\r\n").find((l) => l.startsWith("Detector size,"));
      assert.ok(line.includes("Tank height: 10.5 m [Water tank of the outer detector.]"), line);
      assert.ok(line.includes(href), "the row's source is in the citations column");
      assert.deepEqual(await sideways(), [false, false, false]);
      if (output) {
        await row.scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(output, `compare-${device}.png`), timeout: 120000 });
      }
    });

    await record("no script errors", async () => assert.deepEqual(errors, []));
    await context.close();
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
