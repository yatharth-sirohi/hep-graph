/* Every page of the Atlas has an address of its own, and links written before that still work.
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_pages.cjs
   Uses the generated data tree. The server's half (HTML, previews, sitemap) is in
   tests/test_atlas_pages.py. */
const assert = require("node:assert/strict");
const { chromium, webkit, firefox } = require("playwright");

const base = process.env.HEP_URL || "http://127.0.0.1:8790";
(async () => {
  const browser = await { chromium, webkit, firefox }[process.env.HEP_BROWSER || "chromium"].launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const at = async (pathname, title, query = null) => {
    await page.waitForFunction(([p, t]) => window.location.pathname === p && document.title === t, [pathname, title])
      .catch(async () => assert.fail(`expected ${pathname} "${title}", got ${page.url()} "${await page.title()}"`));
    assert.equal(new URL(page.url()).hash, "", "no route is left behind a #");
    for (const [key, value] of Object.entries(query || {})) assert.equal(new URL(page.url()).searchParams.get(key), value, `${key} in ${page.url()}`);
  };

  // An old link and a new one open the same page, and the address bar ends up with the new form.
  const dune = "Deep Underground Neutrino Experiment (DUNE) · HEP Atlas";
  for (const link of ["/atlas#/experiment/dune", "/atlas/#/experiment/dune", "/atlas/experiment/dune", "/atlas/experiment/dune/"]) {
    await page.goto("about:blank");
    await page.goto(base + link);
    await at("/atlas/experiment/dune", dune);
    await page.locator("#detail-panel h2").waitFor();
  }
  for (const [link, pathname, title, query] of [
    ["/atlas?y=1995#/experiment/nova", "/atlas/experiment/nova", null, { y: "1995" }],
    ["/atlas#/tour/higgs-hunt?step=2", "/atlas/tour/higgs-hunt", null, { step: "2" }],
    ["/atlas/map/cern", "/atlas/map/cern", "Map of CERN · HEP Atlas"],
    ["/atlas/view/limits/wimp-si", "/atlas/view/limits/wimp-si", "WIMP exclusion plot · HEP Atlas"],
    ["/atlas?m=results", "/atlas", "Results · HEP Atlas", { m: "results" }],
  ]) {
    await page.goto("about:blank");
    const response = await page.goto(base + link);
    assert.equal(response.status(), 200, link);
    if (title) await at(pathname, title, query);
    else {
      await page.waitForFunction((p) => window.location.pathname === p, pathname);
      for (const [key, value] of Object.entries(query)) assert.equal(new URL(page.url()).searchParams.get(key), value, link);
    }
  }

  // Results opens with the landmarks; following a record, Back and Forward keep address and title together.
  const first = page.locator("#results-mode-list .result-title").first();
  await first.waitFor();
  assert.match(await page.locator("#results-mode-list .result-group-header").first().innerText(), /^Landmarks/i);
  assert.match(await first.innerText(), /Higgs/);
  await first.click();
  await page.waitForFunction(() => /^\/atlas\/result\/atlas-higgs/.test(window.location.pathname) && /Higgs.* · HEP Atlas$/.test(document.title));
  const [address, title] = [new URL(page.url()).pathname, await page.title()];
  const link = page.locator("#detail-panel a.entity-link[href^='/atlas/']").first();
  const next = new URL(await link.getAttribute("href"), base).pathname;
  await link.click();
  await page.waitForFunction(([p, t]) => window.location.pathname === p && document.title !== t, [next, title]);
  await page.goBack();
  await at(address, title);
  await page.goBack();
  await at("/atlas", "Results · HEP Atlas", { m: "results" });
  await page.goForward();
  await at(address, title);

  // A link is a real one: it opens in a new tab at the same record.
  const popup = context.waitForEvent("page");
  await page.locator("#detail-panel a.entity-link[href^='/atlas/']").first().click({ modifiers: ["ControlOrMeta"] });
  const tab = await popup;
  await tab.waitForLoadState();
  assert.equal(new URL(tab.url()).pathname, next);
  await tab.close();

  // The skip link moves focus, not the page; an old-style link followed inside the page still works.
  await page.goto(`${base}/atlas/experiment/dune`);
  await at("/atlas/experiment/dune", dune);
  await page.locator(".skip-link").focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  assert.equal(new URL(page.url()).pathname, "/atlas/experiment/dune");
  assert.equal(await page.title(), dune);
  await page.evaluate(() => { window.location.hash = "#/experiment/lz"; });
  await page.waitForFunction(() => window.location.pathname === "/atlas/experiment/lz" && !window.location.hash);

  // An address the Atlas does not have: a 404 that still opens the Atlas and says so.
  const missing = await page.goto(`${base}/atlas/experiment/no-such-experiment`);
  assert.equal(missing.status(), 404);
  await at("/atlas/experiment/no-such-experiment", "Page not found · HEP Atlas");

  assert.deepEqual(errors, []);
  await browser.close();
  console.log("PASS pages: old links, addresses, titles, Back and Forward, new tabs, landmarks first, 404");
})().catch((error) => { console.error(error); process.exit(1); });
