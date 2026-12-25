/* Database-only browser smoke check. Start the local server, then run with
   HEP_URL and an installed Playwright/Chrome. All API replies are mocked so
   this test cannot write to a database or depend on INSPIRE availability. */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");

const base = process.env.HEP_URL || "http://127.0.0.1:8765";
const executablePath = process.env.HEP_BROWSER_EXECUTABLE;
const jobId = "a".repeat(32);

async function main() {
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage();
  const errors = [];
  const seen = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (request.url().includes("/api/")) seen.push(new URL(request.url()));
  });
  try {
    await page.route("**/api/dataset*", (route) => route.fulfill({ json: {
      version: "graph-db:test", source_mode: "database", created_at: "2026-09-16T22:00:00Z",
      coverage: { label: "Pinned graph version", complete: true, description: "Test graph." },
      capabilities: { genealogy: false, deep_search: true, global_centrality: false },
    } }));
    await page.route("**/api/search?*", (route) => {
      const q = new URL(route.request().url()).searchParams.get("q");
      return route.fulfill({ json: { status: "ok", results: [{ id: q === "alice" ? "1" : "2", name: q, indexed: true, queryable: true }] } });
    });
    await page.route("**/api/path?*", (route) => route.fulfill({ json: {
      job_id: jobId, mode: "database", status: "searching", route_status: "searching_no_path",
      can_continue: true, sequence_number: 1, progress: { expansions: 1, stage: "continue_search" }, paths: [],
    } }));
    await page.route(`**/api/search-jobs/${jobId}*`, (route) => route.fulfill({ json: {
      job_id: jobId, mode: "database", version: "graph-db:test", status: "settled",
      route_status: "exact_route_proven", global_shortest_proven: true,
      best_route: { hops: 1 },
      can_continue: false, sequence_number: 2, progress: { expansions: 2, stage: "finished" },
      coverage: { label: "Pinned graph version", complete: true },
      paths: [{ hops: 1, people: [{ id: "1", name: "alice" }, { id: "2", name: "bob" }],
        edges: [{ source: "1", target: "2", types: ["coauthor"], shared_works: 1,
          works: [{ id: "9", title: "Test work", year: 2024, author_count: 2, source_url: "https://inspirehep.net/literature/9" }] }] }],
    } }));
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await page.locator("#snapshot-label").getByText("v0.3", { exact: true }).waitFor();
    await page.locator("#last-updated").getByText("Last updated 09/16/2026", { exact: true }).waitFor();
    assert.equal(await page.locator("#data-mode").count(), 0);
    assert.equal(await page.locator("#example-select").count(), 0);
    assert.equal(await page.locator("#coverage-banner").count(), 0);
    assert.equal(await page.locator("#genealogy").isDisabled(), true);
    assert.equal(await page.locator("#genealogy").isChecked(), false);
    await page.locator("#source-query").fill("alice");
    await page.locator("#source-results .search-result[role=option]").first().click();
    await page.locator("#target-query").fill("bob");
    await page.locator("#target-results .search-result[role=option]").first().click();
    await page.locator("#find-connection").click();
    await page.locator(".path-card").first().waitFor({ timeout: 15000 });
    assert.match(await page.locator("#path-title").innerText(), /Exact shortest path/);
    assert.equal(await page.getByText("Test work").count(), 1);
    assert.doesNotMatch(await page.locator("body").innerText(), /Neon graph|graph database|graph-db:/i);
    assert.ok(seen.filter((url) => url.pathname.startsWith("/api/")).every((url) => url.searchParams.get("mode") !== "snapshot"));
    assert.ok(seen.some((url) => url.pathname === "/api/path" && url.searchParams.get("mode") === "database" && url.searchParams.get("genealogy") === "false"));
    // The person panel links to the HEP Atlas page for that INSPIRE author id (HEP Graph x Atlas).
    await page.route("**/api/person/1*", (route) => route.fulfill({ json: {
      status: "ok", mode: "database", indexed: true, queryable: true, coauthor_count: 1, combined_degree: 1,
      person: { id: "1", name: "alice", aliases: [], affiliations: [], orcid: null, profile_status: "profile",
        source_url: "https://inspirehep.net/authors/1" },
      collaborators: [], advisers: [], students: [], filters: {}, version: "graph-db:test",
      coverage: { label: "Pinned graph version", complete: true },
    } }));
    await page.locator(".path-card .person-link", { hasText: "alice" }).first().click();
    const onAtlas = page.locator("#person-content a", { hasText: "See on the HEP Atlas" });
    await onAtlas.waitFor();
    assert.equal(await onAtlas.getAttribute("href"), "/atlas/view/person/1");
    // The name in the header goes home from every other tab.
    await page.locator("#close-profile").click();
    for (const tab of ["lineage", "lineage-map", "about"]) {
      await page.locator(`.tab[data-tab="${tab}"]`).click();
      assert.equal(await page.locator("#connections").isVisible(), false, tab);
      await page.locator(".brand").click();
      assert.equal(await page.locator("#connections").isVisible(), true, tab);
      assert.equal(await page.locator(`#${tab}`).isVisible(), false, tab);
      await page.waitForFunction(() => window.scrollY === 0);
    }
    assert.deepEqual(errors, []);

    // The first screen offers an example pair, and each tab has its own address.
    const visitor = await browser.newPage();
    visitor.on("pageerror", (error) => errors.push(error.message));
    const names = { 1008441: "Fabiola Gianotti", 984609: "Tejinder S. Virdee" };
    const asked = [];
    await visitor.route("**/api/**", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/dataset") return route.fulfill({ json: {
        version: "graph-db:test", source_mode: "database", created_at: "2026-09-16T22:00:00Z",
        coverage: { label: "Pinned graph version", complete: true },
        capabilities: { genealogy: false, deep_search: true, global_centrality: false },
      } });
      const person = url.pathname.match(/^\/api\/person\/(\d+)$/);
      if (person) return route.fulfill({ json: {
        status: "ok", indexed: true, queryable: true, person: { id: person[1], name: names[person[1]] },
      } });
      if (url.pathname === "/api/path") {
        asked.push([url.searchParams.get("source"), url.searchParams.get("target")]);
        return route.fulfill({ json: { mode: "database", status: "no_path", paths: [] } });
      }
      return route.fulfill({ status: 503, json: { message: "Not mocked." } });
    });
    for (const [width, height] of [[1440, 900], [360, 780]]) {
      await visitor.setViewportSize({ width, height });
      await visitor.goto(base, { waitUntil: "load" });
      await visitor.locator("#example-try").waitFor();
      const box = await visitor.locator("#example-try a").first().boundingBox();
      assert.ok(box.y + box.height <= height, `example is on the first screen at ${width}x${height}`);
    }
    await visitor.setViewportSize({ width: 1440, height: 900 });
    await visitor.locator("#example-try a").first().click();
    await visitor.locator("#connection-results").waitFor();
    assert.deepEqual(asked[0], ["1008441", "984609"]);
    assert.equal(await visitor.locator("#source-query").inputValue(), "Fabiola Gianotti");
    assert.equal(await visitor.locator("#target-query").inputValue(), "Tejinder S. Virdee");

    const address = () => new URL(visitor.url());
    const onlyShows = async (tab) => {
      await visitor.locator(`#${tab}`).waitFor();
      assert.deepEqual(await visitor.locator(".view:visible").evaluateAll((v) => v.map((x) => x.id)), [tab]);
      assert.equal(await visitor.locator(".tab.is-active").getAttribute("data-tab"), tab);
    };
    const chosen = address().search;
    for (const tab of ["lineage", "lineage-map", "about"]) {
      await visitor.locator(`.tab[data-tab="${tab}"]`).click();
      await onlyShows(tab);
      assert.equal(address().hash, `#${tab}`);
      assert.equal(address().search, chosen);
    }
    await visitor.goBack();
    await onlyShows("lineage-map");
    await visitor.goForward();
    await onlyShows("about");
    await visitor.locator('.tab[data-tab="connections"]').click();
    assert.equal(address().hash, "");
    await visitor.goBack();
    await onlyShows("about");
    // The skip link is not a tab: the tab and its address stay.
    await visitor.locator(".skip-link").focus();
    await visitor.keyboard.press("Enter");
    await visitor.waitForFunction(() => location.hash === "#about");
    await onlyShows("about");
    // An address opened afresh shows its tab, from the top.
    // #connections is what the name in the header gives when opened in a new tab.
    for (const tab of ["lineage", "lineage-map", "about", "connections"]) {
      await visitor.goto("about:blank");
      await visitor.goto(`${base}/#${tab}`, { waitUntil: "load" });
      await onlyShows(tab);
      assert.equal(address().hash, tab === "connections" ? "" : `#${tab}`);
      await visitor.waitForTimeout(100);
      assert.equal(await visitor.evaluate(() => window.scrollY), 0, `${tab} opens at the top`);
    }

    // So does an address typed into the open page.
    await visitor.evaluate(() => { location.hash = "#about"; });
    await onlyShows("about");
    await visitor.waitForTimeout(100);
    assert.equal(await visitor.evaluate(() => window.scrollY), 0, "a typed address opens at the top");

    // The Atlas link leaves the page; it is not a tab. (Held here to look at the address.)
    const before = visitor.url();
    await visitor.evaluate(() => document.addEventListener("click", (e) => e.preventDefault(), { once: true }));
    await visitor.locator('.site-header a[href="/atlas"]').click();
    await onlyShows("about");
    assert.equal(visitor.url(), before);

    // A copy with no research data says so at once, shows no date and claims no coverage.
    const bare = await browser.newPage();
    bare.on("pageerror", (error) => errors.push(error.message));
    const nothing = "This deployment has no published research data, so routes cannot be traced.";
    await bare.route("**/api/dataset*", (route) => route.fulfill({ json: {
      version: null, source_mode: "database", created_at: null,
      coverage: { label: "Research data unavailable", description: nothing, complete: false },
      capabilities: { genealogy: false, deep_search: false, global_centrality: false },
    } }));
    await bare.goto(base, { waitUntil: "domcontentloaded" });
    await bare.locator("#version-warning").getByText(nothing, { exact: true }).waitFor();
    assert.equal(await bare.locator("#last-updated").isVisible(), false);
    assert.equal(await bare.locator("#example-try").isVisible(), false);
    assert.doesNotMatch(await bare.locator("body").textContent(), /Last updated|09\/16\/2026|only part of the INSPIRE/);
    await bare.locator('.tab[data-tab="about"]').click();
    assert.equal(await bare.locator("#about-coverage p").innerText(), nothing);
    assert.equal(await bare.locator("#version-warning").isVisible(), true);
    assert.deepEqual(errors, []);
    console.log("PASS v0.3 browser path, update date, search-job polling, home link, example, tab addresses and no-data page");
  } finally {
    await browser.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
