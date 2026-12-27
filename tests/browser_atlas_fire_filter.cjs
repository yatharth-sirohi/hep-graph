// Browser check of "Fire a particle" at KATRIN: a flat SVG page, no 3D.
//   HEP_URL=http://127.0.0.1:PORT node tests/browser_atlas_fire_filter.cjs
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
    const fire = async (angle, surplus) => {
      await page.locator('#ff-angle label', { hasText: `${angle}°` }).click();
      await page.locator('#ff-surplus label', { hasText: surplus }).click();
      await page.locator('#fp-fire').click();
    };
    const width = () => page.evaluate(() => document.documentElement.scrollWidth);
    try {
      await page.goto(`${base}/atlas/view/fire/katrin`);
      await page.locator('#ff-beam svg[data-drawing="empty"]').waitFor();
      await page.locator('#fp-fire').click();
      await page.locator('#ff-beam svg[data-drawing="detected"]').waitFor();
      assert.match(page.url(), /fa=20&fx=1/);
      await fire(40, '+1 eV');
      await page.locator('#ff-beam svg[data-drawing="turned-back"]').waitFor();
      await fire(60, '+5 eV');
      await page.locator('#ff-beam svg[data-drawing="mirrored"]').waitFor();
      assert.match(await page.locator('.fp-sentence').innerText(), /pinch magnet turns it back/);
      assert.equal(await page.locator('#ff-map .ff-shot').count(), 3);
      assert.equal(await page.locator('#fp-tracks li').count(), 3);
      assert.equal(await width(), viewport.width);
      await page.locator('.fp-numbers .m3-evidence summary').click();
      await page.locator('.fp-numbers .claim-list').waitFor();
      assert.ok((await page.locator('.fp-numbers .claim-list').innerText()).includes('2.77 eV for 18.6-keV electrons'));
      await page.locator('#fp-clear').click();
      assert.equal(await page.locator('#ff-map .ff-shot').count(), 0);
      assert.doesNotMatch(page.url(), /fa=|fx=/);
      // An address made elsewhere, below the filter; then on to a barrel and back.
      await page.goto(`${base}/atlas/view/fire/katrin?fa=0&fx=-2`);
      await page.locator('#ff-beam svg[data-drawing="turned-back"]').waitFor();
      assert.ok(await page.locator('#ff-angle input[value="0"]').isChecked());
      assert.deepEqual(requested.filter((p) => /three|scene\.js/.test(p)), []);
      await page.locator('#fp-detector').selectOption('lz');
      await page.locator('#fp-signals svg').waitFor();
      await page.locator('#fp-detector').selectOption('katrin');
      await page.locator('#ff-map svg').waitFor();
      await page.goto(`${base}/atlas/view/fire/lhcb?fa=20&fx=1`);
      await page.locator('#fp-forward svg').waitFor();
      assert.deepEqual(errors, []);
      console.log(`PASS fire filter at ${viewport.width}`);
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
