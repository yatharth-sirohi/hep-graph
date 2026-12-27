// Browser check of "Fire a particle" in the detectors that are not collider ones: a flat SVG
// page, no 3D.
//   HEP_URL=http://127.0.0.1:PORT node tests/browser_atlas_fire_signals.cjs
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const base = process.env.HEP_URL || 'http://127.0.0.1:8790';
const DETECTORS = ['super-kamiokande', 'juno', 'dune-far-detector-1', 'lz', 'nova-far-detector', 'icecube', 'pierre-auger-observatory'];
(async () => {
  const browser = await chromium.launch();
  let failed = 0;
  for (const viewport of [{ width: 1440, height: 900 }, { width: 360, height: 780 }]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    page.setDefaultTimeout(120000);
    const errors = [];
    const requested = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => requested.push(new URL(r.url()).pathname));
    try {
      for (const slug of DETECTORS) {
        await page.goto(`${base}/atlas/view/fire/${slug}`);
        await page.locator('#fp-signals svg').waitFor();
        await page.locator('#fp-fire').click();
        assert.equal(await page.locator('#fp-tracks li').count(), 1, slug);
        assert.match(page.url(), /fs=[a-z0-9-]+&fe=[0-9.]+/, slug);
        assert.ok(await page.locator('.fs-layers li').count() > 0, slug);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width, slug);
      }
      await page.goto(`${base}/atlas/view/fire/super-kamiokande?fs=muon&fe=100`);
      await page.locator('#fp-signals svg[data-drawing="unseen"]').waitFor();
      assert.match(await page.locator('.fp-sentence').innerText(), /too slow to give Cherenkov light/);
      await page.locator('#fs-kind label', { hasText: 'Electron' }).click();
      await page.locator('#fp-fire').click();
      await page.locator('#fp-signals svg[data-drawing="fuzzy-ring"]').waitFor();
      await page.locator('#fp-clear').click();
      assert.equal(await page.locator('#fp-tracks li').count(), 0);
      await page.locator('.fp-numbers .m3-evidence summary').click();
      await page.locator('.fp-numbers .claim-list').waitFor();
      const evidence = await page.locator('.fp-numbers .claim-list').innerText();
      assert.ok(evidence.includes('more diffuse light distribution than those from muons'));
      assert.deepEqual(requested.filter((p) => /three|scene\.js/.test(p)), []);
      await page.locator('#fp-detector').selectOption('lhcb');
      await page.locator('#fp-forward svg').waitFor();
      await page.locator('#fp-detector').selectOption('lz');
      await page.locator('#fp-signals svg').waitFor();
      assert.deepEqual(errors, []);
      console.log(`PASS fire signals at ${viewport.width}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL at ${viewport.width}\n  ${String(error.stack || error).slice(0, 2000)}`);
    }
    await context.close();
  }
  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
