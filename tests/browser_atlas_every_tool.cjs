/* Every tool of "Things to do", by the same two checks (views/activity-rows.js is the list).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_every_tool.cjs
   Uses the generated data tree. HEP_ONLY="z-peak" runs only the checks whose name holds the words.
   The 3D pages have suites of their own and are left out here. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit, firefox } = require('playwright');

const base = process.env.HEP_URL || 'http://127.0.0.1:8790';
const engine = process.env.HEP_BROWSER || 'chromium';
const only = process.env.HEP_ONLY || '';
const DRAWN_IN_3D = ['fire', 'shaft', 'room', 'ride', 'sees'];
const rows = [...fs.readFileSync(path.join(__dirname, '..', 'static/atlas/js/views/activity-rows.js'), 'utf8')
  .matchAll(/\{ slug: '([^']+)'.*href: '([^']+)' \},/g)].map(([, slug, href]) => ({ slug, href }));
const SHORT = { '/atlas/view/agree': '/atlas/view/agree/w-mass', '/atlas/view/agree/muon-g-2': '/atlas/view/agree/muon-g-2/value',
  '/atlas/view/combine': '/atlas/view/combine/w-mass', '/atlas/view/discovery': '/atlas/view/discovery/higgs' };

(async () => {
  const browser = await { chromium, webkit, firefox }[engine].launch();
  const results = [];
  async function record(name, fn) {
    if (only && !name.includes(only)) return;
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(120000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await fn(page);
      assert.deepEqual(errors, []);
      console.log(`PASS ${name}`);
      results.push(true);
    } catch (error) {
      console.log(`FAIL ${name}\n  ${String((error && error.stack) || error).slice(0, 1500)}`);
      results.push(false);
    } finally {
      await context.close();
    }
  }
  /** The view has its own heading, its own controls or figures are drawn, and it says no failure. */
  const opened = async (page) => {
    await page.waitForFunction(() => {
      const title = document.querySelector('#view-title');
      const body = document.querySelector('#view-body');
      return title && title.textContent.trim().length > 5 && body && body.querySelector('table, svg, fieldset, .m3-cards, input, select, ul li')
        && !/^Loading/m.test(body.innerText);
    });
    assert.doesNotMatch(await page.locator('#view-body').innerText(), /could not be shown|There is no such|There is no discovery/);
    return page.evaluate(() => document.querySelector('#view-title').textContent.trim());
  };
  const boxes = (page) => page.locator('#view-body input[type="number"]:visible');
  let typed = 0;

  assert.equal(rows.length, 36);
  for (const { slug, href } of rows.filter((row) => !DRAWN_IN_3D.includes(row.slug))) {
    await record(`${slug}: opens, and a number typed out of range shows the one the page uses`, async (page) => {
      await page.goto(base + href);
      await opened(page);
      const count = await boxes(page).count();
      for (let i = 0; i < count; i += 1) {
        await page.goto(base + href);
        await opened(page);
        const box = boxes(page).nth(i);
        await box.waitFor();
        const id = await box.evaluate((el) => el.id || el.getAttribute('aria-label') || el.name);
        const before = await box.inputValue();
        typed += 1;
        await box.fill('9e99');
        await box.press('Enter');
        // Enter leaves the focus in the box; what it shows must be the value in use, not the text typed.
        await page.waitForFunction((el) => el.value !== '9e99', await box.elementHandle(), { timeout: 20000 })
          .catch(() => { throw new Error(`${slug} #${id}: still shows 9e99 (was ${before})`); });
      }
    });
  }
  if (!only) {
    // A count taken before a page has drawn its controls would find none, and prove nothing.
    await record('the check above has typed into the boxes of the tools', async () => { console.log(`  ${typed} boxes`); assert.ok(typed >= 40, `${typed} boxes`); });
  }
  for (const [short, whole] of Object.entries(SHORT)) {
    await record(`the short address ${short} opens ${whole}`, async (page) => {
      await page.goto(base + whole);
      const title = await opened(page);
      const response = await page.goto(base + short);
      assert.equal(response.status(), 200);
      assert.equal(await opened(page), title);
    });
  }
  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed} of ${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})();
