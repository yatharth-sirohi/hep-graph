// Browser check of "Fire a particle" in LHCb (/atlas/view/fire/lhcb): a flat SVG page, no 3D.
//   HEP_URL=http://127.0.0.1:PORT node tests/browser_atlas_fire_forward.cjs
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const base = process.env.HEP_URL || 'http://127.0.0.1:8790';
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
      await page.goto(`${base}/atlas/view/fire/lhcb`);
      await page.locator('#fp-forward svg').waitFor();
      const sentence = () => page.locator('.fp-sentence').innerText();
      const set = async (kind, gev) => {
        await page.locator(`#fp-kind input[value="${kind}"]`).check();
        await page.goto(`${base}/atlas/view/fire/lhcb?fp=${kind}&fm=${gev}&fq=-1`);
        await page.locator('#fp-tracks li').first().waitFor();
      };
      await page.locator('#fp-fire').click();
      assert.match(await sentence(), /last muon station, M5/);
      assert.match(await page.locator('.fp-radius').innerText(), /turns the track by/);
      assert.equal(await page.locator('#fp-forward polyline[data-track="1"]').count(), 1);
      assert.match(page.url(), /fp=muon&fm=20&fq=-1/);
      await set('muon', 1);
      assert.match(await sentence(), /swept aside/);
      await set('photon', 20);
      assert.match(await sentence(), /stopped in the electromagnetic calorimeter/);
      await page.locator('#fp-clear').click();
      assert.equal(await page.locator('#fp-forward polyline[data-track]').count(), 0);
      await page.locator('.fp-numbers .m3-evidence summary').click();
      await page.locator('.fp-numbers .claim-list').waitFor();
      const evidence = await page.locator('.fp-numbers .claim-list').innerText();
      for (const words of ['integrated field of 4 Tm', 'minimum momentum of 1.5 GeV/c', 'LHCb Detector Performance']) {
        assert.ok(evidence.includes(words), words);
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width);
      assert.deepEqual(requested.filter((p) => /three|scene\.js/.test(p)), []);
      await page.locator('#fp-detector').selectOption('cms');
      await page.waitForFunction(() => location.pathname.endsWith('/fire/cms'));
      assert.deepEqual(errors, []);
      console.log(`PASS LHCb fire page at ${viewport.width}`);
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
