/* The record card that opens every panel: status, lifecycle bar, key numbers, one sentence, and
   every section under it closed.
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_cards.cjs
   Uses the generated data tree; at laptop and phone size. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, webkit, firefox } = require("playwright");
const { openMenu, wholeAtlas } = require("./browser_support/atlas_shell.cjs");

const base = process.env.HEP_URL || "http://127.0.0.1:8790";
const SIZES = [["laptop", { width: 1440, height: 900 }], ["phone", { width: 360, height: 780 }]];
const GENERATED = path.join(__dirname, "..", "static", "atlas", "generated");
const bundle = (name) => JSON.parse(fs.readFileSync(path.join(GENERATED, `${name}.json`), "utf8"));
const atlas = wholeAtlas(bundle("atlas"), bundle("details"));
let axeSource = null;
try { axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8"); } catch (error) { /* reported below */ }

// Two records of each type, the second with little recorded. People are INSPIRE author ids
// taken from the built rosters.
const personIds = ["atlas/cern", "cms/fermilab"].map((file) => bundle(`people/${file}`).people[0].id.split("-").pop());
const RECORDS = {
  facility: ["cern", "argonne-national-laboratory"],
  site: ["snolab-underground-lab", "argonne-campus"],
  accelerator: ["lhc", "ilc"],
  beamline: ["lbnf", "cern-north-area"],
  experiment: ["dune", "darkquest"],
  detector: ["atlas", "iaxo"],
  result: ["atlas-higgs-observation-2012", "a1-proton-form-factors-high-precision-2010"],
  collaboration: ["atlas", "sbn"],
  institution: ["aalto-university", "in2p3"],
  document: ["lz-tdr", "cepc-cdr-volume-1-2018"],
  topic: ["dark-matter", "heavy-neutral-leptons"],
  map: ["cern", "leibstadt-nuclear-power-plant"],
  person: personIds,
};
const routeOf = (type, slug) => (type === "map" ? `#/map/${slug}` : type === "person" ? `#/view/person/${slug}` : `#/${type}/${slug}`);
const rootOf = (type) => (type === "map" ? "#map-layers" : type === "person" ? "#view-body .pv" : "#detail-panel");

(async () => {
  const browser = await { chromium, webkit, firefox }[process.env.HEP_BROWSER || "chromium"].launch();
  const results = [];
  const errors = [];
  async function record(name, fn) {
    try {
      await fn();
      console.log(`PASS ${name}`);
      results.push(true);
    } catch (error) {
      console.log(`FAIL ${name}\n  ${String((error && error.stack) || error).slice(0, 2000)}`);
      results.push(false);
    }
    await Promise.all(browser.contexts().map((context) => context.close()));
  }
  async function start(viewport) {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce", ...(viewport.width <= 900 ? { hasTouch: true } : {}) });
    await context.addInitScript(() => {
      try { window.localStorage.setItem("hep-atlas.start-here", "dismissed"); } catch (error) { /* no storage */ }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on("pageerror", (error) => errors.push(error.message));
    // HEP Graph is not served by this local server; its own failure message is a page's to show.
    page.on("console", (message) => {
      const where = `${message.text()} ${message.location().url}`;
      if ((message.type() === "error" || /record card/.test(message.text())) && !/_vercel|\/api\/person\/|tile\.openstreetmap|Failed to load resource/.test(where)) errors.push(message.text());
    });
    await page.route("**/tile.openstreetmap.org/**", (route) => route.abort());
    return page;
  }
  async function show(page, type, slug, query = "data=generated") {
    await page.goto(`${base}/atlas?${query}${routeOf(type, slug)}`);
    await page.reload();
    await page.locator(`${rootOf(type)} .record-card`).waitFor({ state: "attached", timeout: 60000 });
    if (type !== "map" && type !== "person") await page.locator('#detail-panel:not([aria-busy="true"]) h2').waitFor({ state: "attached" });
  }
  async function open(type, slug, viewport = SIZES[0][1]) {
    const page = await start(viewport);
    await show(page, type, slug);
    return page;
  }

  /** What the record shows, read from the page. */
  const read = (page, type) => page.locator(rootOf(type)).evaluate((root) => {
    const card = root.querySelector(".record-card");
    const before = (a, b) => Boolean(a && b && a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const meta = root.querySelector(".panel-meta, .card-status");
    const lede = root.querySelector(".panel-lede, .plain-question, .pv-lede");
    const explore = root.querySelector(".panel-explore");
    const section = root.querySelector("details.panel-section, details.map-section, details.pv-section");
    const bar = card.querySelector(".rc-bar-svg, .rc-life-none");
    const facts = [...card.querySelectorAll(".rc-fact")];
    const question = lede && lede.matches(".plain-question");
    return {
      title: (root.querySelector("h2") || document.querySelector("#view-title, h1")).textContent,
      status: meta ? meta.innerText.trim() : "",
      facts: facts.map((li) => ({ key: li.dataset.key, figure: li.querySelector(".rc-figure").textContent.trim(), label: li.querySelector(".rc-label").textContent.trim() })),
      bar: Boolean(bar),
      lede: lede ? lede.textContent.trim() : "",
      forbidden: card.querySelectorAll(".status-badge, .panel-subtitle, .plain-summary, [data-summary], .kv-list, .panel-section, [data-gloss]").length,
      order: (!meta || before(meta, card)) && (question ? before(lede, card) : before(card, lede))
        && (!explore || before(lede, explore)) && (!section || before(card, section)),
      open: [...root.querySelectorAll("details.panel-section[open], details.pv-section[open], details.map-section[open]")]
        .map((d) => d.querySelector("summary").textContent.trim()),
      overflow: card.scrollWidth - card.clientWidth,
    };
  });

  for (const [size, viewport] of SIZES) {
    await record(`card: every type opens with status, numbers, life and a sentence (${size})`, async () => {
      const page = await start(viewport);
      const bad = [];
      for (const [type, slugs] of Object.entries(RECORDS)) {
        for (const slug of slugs) {
          try {
            await show(page, type, slug);
            const got = await read(page, type);
            const few = type === "person" ? 1 : 3;
            assert.ok(got.facts.length >= few && got.facts.length <= 5, `${got.facts.length} facts`);
            assert.ok(got.facts.every((f) => f.figure && f.label && f.figure !== "0"), JSON.stringify(got.facts));
            assert.ok(got.bar, "a bar or the sentence that says there is none");
            assert.ok(got.lede.length > 10, "a sentence");
            assert.ok(got.order, "name, status, card, sentence, Explore, sections");
            assert.equal(got.forbidden, 0, "the card holds none of the panel's own parts");
            assert.ok(got.overflow <= 1, `the card is ${got.overflow}px wider than its place`);
            // A map without its ride, and a researcher unknown to the Atlas, are the exceptions named below.
            assert.deepEqual(got.open.filter((t) => !(type === "map" && /Follow the|Legend/.test(t))), [], "every section starts closed");
            // Status: a badge or "n active in year"; a site without dates may have neither.
            if (slug !== "argonne-campus") assert.ok(got.status.length > 0 || type === "map", "a status");
          } catch (error) {
            bad.push(`${type}/${slug}: ${String(error.message).split("\n")[0]}`);
          }
        }
      }
      assert.deepEqual(bad, []);
    });
  }

  await record("card: everything else is closed, and one press opens it", async () => {
    for (const [type, slug] of [["detector", "atlas"], ["result", "atlas-higgs-observation-2012"], ["topic", "dark-matter"], ["experiment", "dune"]]) {
      const page = await open(type, slug);
      const panel = page.locator("#detail-panel");
      if (type === "topic") await panel.locator("details.panel-section", { hasText: "Guided tours" }).waitFor();
      assert.equal(await panel.locator("details.panel-section[open]").count(), 0, `${type}: none open`);
      const n = await panel.locator("details.panel-section").count();
      assert.ok(n >= 3, `${type}: ${n} sections`);
      for (let i = 0; i < n; i += 1) {
        const section = panel.locator("details.panel-section").nth(i);
        await section.locator(":scope > summary").click();
        assert.equal(await section.evaluate((d) => d.open), true, `${type}: section ${i} opens`);
      }
    }
  });

  await record("card: a section the reader opened stays open when the timeline moves", async () => {
    const page = await open("detector", "atlas");
    await page.locator("#detail-panel details.panel-section > summary", { hasText: "Subsystems" }).click();
    await page.locator("#timeline-year, #timeline-slider, input[type=range]").first().focus();
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction(() => /operating from/.test(document.querySelector(".record-card")?.textContent || "")
      && new URL(window.location).searchParams.get("y") !== String(new Date().getFullYear()));
    await page.locator('#detail-panel:not([aria-busy="true"]) .record-card').waitFor();
    const stillOpen = await page.locator("#detail-panel details.panel-section[open] > summary").allInnerTexts();
    assert.equal(stillOpen.length, 1);
    assert.match(stillOpen[0], /Subsystems/);
  });

  await record("card: a sourced number shows its quote", async () => {
    const page = await start(SIZES[0][1]);
    const asked = [];
    page.on("request", (request) => { if (/provenance\.json|sources\.json/.test(request.url())) asked.push(request.url()); });
    await show(page, "detector", "atlas");
    await page.waitForLoadState("networkidle");
    assert.deepEqual(asked, [], "no provenance before the press");
    const length = page.locator('.record-card [data-key="length"] .rc-fact-btn');
    await length.click();
    assert.equal(await length.getAttribute("aria-expanded"), "true");
    const box = page.locator(".record-card .rc-evidence");
    await box.locator(".claim-group").first().waitFor();
    assert.match(await box.locator(".claim-evidence").first().innerText(), /44\s*m/);
    assert.ok(await box.locator(".claim-sources a").count() >= 1, "and the source it was read in");
    assert.ok(asked.length >= 1);
    await length.click();
    assert.equal(await length.getAttribute("aria-expanded"), "false");
    assert.equal(await box.isVisible(), false);
  });

  await record("card: a counted number opens what it counts", async () => {
    const page = await open("facility", "cern");
    const button = page.locator('.record-card [data-key="experiments"] .rc-fact-btn');
    const n = Number((await button.locator(".rc-figure").innerText()).replace(/\D/g, ""));
    assert.equal(n, atlas.facilities["facility:cern"].experiment_ids.length);
    assert.equal(await page.locator("#detail-panel .rc-note").innerText(), "Counted: records in the Atlas, which is not complete.");
    await button.click();
    const shown = await page.locator('#detail-panel details.panel-section[open][data-lists~="experiments"] .entity-link').count();
    assert.equal(shown, n, "as many links as the number says");
    assert.match(await page.evaluate(() => document.activeElement.textContent), /Current experiments/);

    const topic = await open("topic", "dark-matter");
    const experiments = topic.locator('.record-card [data-key="experiments"] .rc-fact-btn');
    assert.ok((await experiments.boundingBox()).y < 400, "the number of experiments is high on the screen");
    const first = topic.locator("#detail-panel details.panel-section").first();
    assert.match(await first.locator(":scope > summary").innerText(), /^Experiments/);
    await experiments.click();
    assert.equal(await first.evaluate((d) => d.open), true);
    assert.ok(await first.locator(".entity-link").count() >= 20);
    assert.equal(await topic.evaluate(() => document.activeElement.tagName), "SUMMARY");
  });

  await record("card: numbers and status follow the timeline", async () => {
    const page = await start(SIZES[0][1]);
    const at = async (year) => {
      await show(page, "facility", "cern", `data=generated&y=${year}`);
      return {
        running: await page.locator('.record-card [data-key="running"]').innerText(),
        mark: await page.locator(".record-card .rc-bar-now").getAttribute("x"),
        badge: await page.locator("#detail-panel .status-badge").innerText(),
      };
    };
    const early = await at(1980);
    const late = await at(2020);
    assert.match(early.running, /active in 1980/);
    assert.match(late.running, /active in 2020/);
    assert.notEqual(early.running.split("\n")[0], late.running.split("\n")[0]);
    assert.ok(Number(early.mark) < Number(late.mark));
    await show(page, "experiment", "dune", "data=generated&y=1990");
    assert.match(await page.locator("#detail-panel .status-badge").innerText(), /Not yet proposed in 1990/);
    await show(page, "topic", "dark-matter", "data=generated&y=1950");
    assert.equal(await page.locator("#detail-panel .card-status").innerText(), "No experiments active in 1950");
  });

  await record("card: the first sentence, then the rest", async () => {
    // A collaboration: detectors, laboratories, sites and machines now have one plain sentence,
    // which leaves nothing to fold.
    const page = await open("collaboration", "atlas");
    const lede = page.locator("#detail-panel .panel-lede");
    const plain = atlas.collaborations["collaboration:atlas"].summary.plain;
    assert.ok(plain.split(/(?<=[.!?])\s+(?=[A-Z])/).length > 1, "the record chosen has more than one sentence");
    assert.equal(await lede.textContent(), plain, "the whole text stays in the paragraph");
    const first = await lede.innerText();
    assert.ok(first.length < plain.length && plain.startsWith(first.trim()), first);
    const more = page.locator("#detail-panel .lede-more");
    await more.click();
    assert.equal(await more.innerText(), "Less");
    assert.equal((await lede.innerText()).replace(/\s+/g, " "), plain.replace(/\s+/g, " "));
    await more.click();
    assert.equal(await lede.innerText(), first);
    await page.locator('.summary-toggle button[data-mode="technical"]').click();
    await page.waitForFunction(() => document.querySelector("#detail-panel .panel-lede").dataset.summaryKind === "technical");
    await page.locator('.summary-toggle button[data-mode="plain"]').click();
    await page.waitForFunction((text) => document.querySelector("#detail-panel .panel-lede").textContent === text, plain);
    assert.equal(await lede.innerText(), first, "folded again after the reading level changed");
    assert.equal(await page.locator("#detail-panel .lede-more").count(), 1);
  });

  await record("card: institutions, documents, maps and people have their sentence", async () => {
    const institution = await open("institution", "aalto-university");
    assert.match(await institution.locator("#detail-panel .panel-lede").innerText(), /university in Espoo/i);
    const document_ = await open("document", "lz-tdr");
    assert.match(await document_.locator("#detail-panel .panel-lede").innerText(), /LZ detector/);
    const map = await open("map", "cern");
    assert.match(await map.locator("#map-layers .panel-lede").innerText(), /^A map of CERN.*things drawn to scale\.$/);
    const person = await open("person", personIds[0]);
    assert.match(await person.locator(".pv-lede").innerText(), /^Listed in the Atlas as a member of ATLAS/);
  });

  await record("card: an unknown date is said, not drawn", async () => {
    const page = await open("site", "argonne-campus");
    assert.equal(await page.locator(".record-card .rc-life-none").innerText(), "No dates recorded in the Atlas.");
    assert.equal(await page.locator(".record-card .rc-bar-svg").count(), 0);
    // Its one collaboration (STCF) is dated but only proposed: it must not say there are no dates.
    const institution = await open("institution", "anhui-university");
    assert.equal(await institution.locator(".record-card .rc-life-none").innerText(), "None of the collaborations here has a recorded active year.");
  });

  await record("card: labels and notes are words, not data keys", async () => {
    const lz = await open("detector", "lz");
    await lz.locator("#detail-panel details.panel-section > summary", { hasText: "Specifications" }).click();
    const labels = await lz.locator("#detail-panel .kv-list dt").allInnerTexts();
    assert.ok(labels.includes("TPC Diameter"), labels.join(", "));
    assert.ok(!labels.some((l) => /_|Tpc|Pmt\b|Cms\b/.test(l)), labels.join(", "));
    const words = await lz.evaluate(async () => {
      const { readerNote } = await import("/atlas/js/model.js");
      return [
        "Water shield tank. It quotes 7.6 m — see conflicts.",
        "The 2008 paper says 44 m. See the record notes.",
        "Outer size of the cryostat (wide). The cryostat_* values are its inside size.",
        "The tank around it is tank_diameter x tank_height.",
        "Named for its technique (see notes).",
      ].map(readerNote);
    });
    for (const text of words) assert.doesNotMatch(text, /see (the )?(record|notes|conflicts)|_|\(\s*\)/i, text);
    assert.equal(words[0], "Water shield tank. It quotes 7.6 m.");
    assert.equal(words[2], "Outer size of the cryostat (wide). The cryostat length, width and height are its inside size.");
    assert.equal(words[1], "The 2008 paper says 44 m.");
    assert.equal(await lz.evaluate(async () => (await import("/atlas/js/model.js")).readerNote("Context only: no atlas entity depicts it.")),
      "Context only: no Atlas record depicts it.");
    // Names of data fields are written as words; web addresses and quoted tags are left alone.
    assert.deepEqual(await lz.evaluate(async () => {
      const { readerNote } = await import("/atlas/js/model.js");
      return ["the top-level beam_energy; accuracy_m 8.", "https://x.org/beam_energy.pdf, tagged source=date_started"].map(readerNote);
    }), ["the top-level beam energy; stated accuracy 8.", "https://x.org/beam_energy.pdf, tagged source=date_started"]);
  });

  await record("card: a result's place stays high on the screen", async () => {
    const page = await open("result", "atlas-higgs-observation-2012");
    const where = await page.locator("#detail-panel .result-where").boundingBox();
    const found = await page.locator("#detail-panel .result-found").boundingBox();
    assert.ok(where.y < 780, `the place is at y=${where.y}`);
    assert.ok(where.y < found.y, "before what was found");
  });

  await record("card: the bar lists its intervals in words", async () => {
    const page = await open("accelerator", "lhc");
    await page.locator(".record-card .rc-life > summary").click();
    const rows = await page.locator(".record-card .rc-life-list li").allInnerTexts();
    assert.equal(rows.length, atlas.accelerators["accelerator:lhc"].intervals.length);
    assert.match(await page.locator(".record-card .rc-bar .visually-hidden").textContent(), /Active 20\d\d/);
  });

  await record("card: the bar explains itself and its year stands under its tick", async () => {
    for (const [, viewport] of SIZES) {
      const page = await open("document", "lz-tdr", viewport);
      const card = page.locator("#detail-panel .record-card");
      const centre = async (selector) => { const box = await card.locator(selector).boundingBox(); return box.x + box.width / 2; };
      assert.ok(Math.abs(await centre(".rc-bar-mark") - await centre(".rc-bar-now")) < 14, "the year is under its tick");
      assert.equal(await card.locator(".rc-bar-more").innerText(), "Show the dates");
      await card.locator(".rc-life > summary").click();
      const rows = await card.locator(".rc-life-list li").count();
      assert.ok(rows >= 3);
      assert.equal(await card.locator(".rc-life-list .rc-swatch").count(), rows, "a colour for every stage");
      assert.match(await card.locator(".rc-key").innerText(), /Tick: the document’s date\./);
      await page.context().close();
    }
    // A record with no dated stages of its own (a site) lists the runs its bar draws.
    const site = await open("site", "snolab-underground-lab");
    assert.equal(await site.locator("#detail-panel .status-badge").innerText(), "Active");
    await site.locator(".record-card .rc-life > summary").click();
    assert.match((await site.locator(".record-card .rc-life-list li").allInnerTexts()).join("; "), /Active \d{4}/);
  });

  await record("card: no ring on the name, 44 px to press on a phone", async () => {
    const page = await open("result", "atlas-higgs-observation-2012", SIZES[1][1]);
    const heading = page.locator("#detail-panel h2");
    assert.equal(await heading.evaluate((el) => el === document.activeElement), true, "the name still takes focus");
    assert.equal(await heading.evaluate((el) => getComputedStyle(el).outlineStyle), "none");
    for (const selector of [".summary-toggle-btn", ".result-where > a", ".result-where-map > a", ".rc-life > summary"]) {
      for (const target of await page.locator(`#detail-panel ${selector}`).all()) {
        const box = await target.boundingBox();
        assert.ok(box.height >= 43.5 && box.width >= 43.5, `${selector}: ${box.width}x${box.height}`);
      }
    }
  });

  await record("card: an institution and a document turn the globe to their place", async () => {
    for (const [type, slug, name] of [["institution", "aalto-university", "Aalto University"], ["document", "lz-tdr", "Sanford"]]) {
      const page = await open(type, slug);
      await page.locator(".atlas-marker.is-selected", { hasText: name }).first().waitFor({ timeout: 60000 });
      await page.context().close();
    }
  });

  await record("card: the map credit can be read and no label hides under the proton button", async () => {
    for (const [, viewport] of SIZES) {
      const page = await open("map", "cern", viewport);
      await page.locator("#proton-control").waitFor({ timeout: 60000 });
      const credit = page.locator(".leaflet-control-attribution");
      const colours = await credit.evaluate((el) => [getComputedStyle(el).color, el.querySelector("a") && getComputedStyle(el.querySelector("a")).color, getComputedStyle(el).backgroundColor]);
      const light = (rgb) => {
        const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map((v) => { const c = Number(v) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      for (const ink of colours.slice(0, 2)) {
        const [a, b] = [light(ink), light(colours[2])];
        assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5, `${ink} on ${colours[2]}`);
      }
      await page.waitForFunction(() => {
        const control = document.querySelector("#proton-control").getBoundingClientRect();
        const labels = [...document.querySelectorAll(".map-label:not(.is-hidden)")];
        return labels.length > 0 && !document.querySelector(".map-labels-busy") && labels.every((label) => {
          const box = label.getBoundingClientRect();
          return box.right <= control.left || box.left >= control.right || box.bottom <= control.top || box.top >= control.bottom;
        });
      }, null, { timeout: 30000 });
      await page.context().close();
    }
  });

  await record("card: the lists mark as many experiments as the card counts active", async () => {
    // CERN in 2026 counts ATRAP, which has ended since and is listed as historical.
    for (const [type, slug, query] of [["facility", "cern", ""], ["facility", "cern", "data=generated&y=1995"], ["topic", "dark-matter", ""]]) {
      const page = query ? await open("facility", "fermilab") : await open(type, slug);
      if (query) await show(page, type, slug, query);
      const count = await page.locator('#detail-panel .rc-facts [data-key="running"] .rc-figure').textContent();
      assert.equal(await page.locator("#detail-panel .current-mark").count(), Number(count), `${type} ${slug} ${query}`);
      assert.match(await page.locator("#detail-panel .current-note").textContent(), /ended since: see the historical list/);
      await page.context().close();
    }
  });

  await record("card: a roster says both counts where they differ", async () => {
    const page = await open("collaboration", "atlas");
    await page.locator("#detail-panel details.panel-section > summary", { hasText: /^Membership/ }).click();
    const rows = bundle("memberships/atlas").members.length;
    const own = atlas.collaborations["collaboration:atlas"].membership.institution_count;
    assert.equal(await page.locator("#detail-panel .membership-count").innerText(),
      `${rows} entries of the official list matched in the Atlas as of 2026-09, not individually dated. The collaboration itself counts ${own} institutions, because some are clusters of several institutes.`);
  });

  await record("card: keyboard, touch and axe", async () => {
    assert.ok(axeSource, "axe-core is on NODE_PATH");
    const bad = [];
    for (const theme of ["dark", "projector"]) {
      for (const [type, slug] of [["detector", "atlas"], ["topic", "dark-matter"], ["result", "atlas-higgs-observation-2012"], ["site", "argonne-campus"], ["map", "cern"], ["person", personIds[0]]]) {
        const page = await start(SIZES[1][1]);
        await page.addInitScript((value) => { try { window.localStorage.setItem("hep-atlas.theme", value); } catch (error) { /* */ } }, theme);
        await show(page, type, slug);
        if (theme === "projector" && await page.evaluate(() => document.documentElement.dataset.theme) !== "projector") {
          await openMenu(page);
          await page.locator("#theme-btn").click();
          await page.keyboard.press("Escape");
          await show(page, type, slug);
        }
        if (type === "map") {
          await page.locator("#phone-layers-btn").click();
          await page.locator(".record-card").waitFor();
        }
        const card = page.locator(`${rootOf(type)} .record-card`);
        const life = card.locator(".rc-life > summary");
        if (await life.count()) await life.press("Enter");
        const fact = card.locator(".rc-fact-btn[aria-expanded]").first();
        if (await fact.count()) {
          await fact.press("Enter");
          await card.locator(".rc-evidence .claim-group, .rc-evidence .empty-note").first().waitFor();
        }
        const small = await page.locator(`${rootOf(type)}`).evaluate((root) => [...root.querySelectorAll(".record-card button, .rc-life > summary, .lede-more, details.panel-section > summary, details.pv-section > summary")]
          .filter((el) => el.checkVisibility()).map((el) => [el.textContent.trim().slice(0, 30), el.getBoundingClientRect()])
          .filter(([, box]) => box.height < 43.5 || box.width < 43.5).map(([text, box]) => `${text} ${Math.round(box.width)}x${Math.round(box.height)}`));
        if (small.length) bad.push(`${theme} ${type}: small targets ${small.join("; ")}`);
        await page.route("**/__axe__.js", (route) => route.fulfill({ contentType: "text/javascript", body: axeSource }));
        await page.addScriptTag({ url: "/__axe__.js" });
        const violations = await page.evaluate(async (selector) => (await window.axe.run(selector, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] })).violations
          .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`), rootOf(type));
        if (violations.length) bad.push(`${theme} ${type}: ${violations.join(" | ")}`);
        await page.context().close();
      }
    }
    assert.deepEqual(bad, []);
  });

  await record("no console errors", async () => assert.deepEqual(errors, []));
  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
