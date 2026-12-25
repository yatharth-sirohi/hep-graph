/* Twenty-five newcomer questions, each answered in four clicks or fewer (design calm.md section 6).
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_newcomer.cjs
   Every question starts on the first screen of a first visit, front door open, at 1440x900 and at
   360x780. A step is {type} (the search box: typing is one click however long), {pick} (a search
   result, by its exact words, among the first three: "Name — Kind", or the name alone where it
   ends with its kind, as "ATLAS detector" does) or {click} (one press on a control).
   Scrolling is not a click. The answer is matched against the visible innerText of the named region,
   never textContent, so folded and hidden words do not count, and the element holding it is then
   scrolled into view. Uses the generated data tree. HEP_ONLY="7,18" runs those rows only. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, webkit, firefox } = require("playwright");

const base = process.env.HEP_URL || "http://127.0.0.1:8790";
const only = (process.env.HEP_ONLY || "").split(",").filter(Boolean).map(Number);
const atlas = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "static", "atlas", "generated", "atlas.json"), "utf8"));
// Counts of records change as data lands, so they are counted here from the same records.
const atCern = atlas.facilities["facility:cern"].experiment_ids.length;
// A topic's card counts the experiments of the topics under it too.
const under = (root) => {
  const ids = new Set([root]);
  for (let grew = true; grew;) {
    grew = false;
    for (const topic of Object.values(atlas.topics)) if (ids.has(topic.parent_id) && !ids.has(topic.id)) { ids.add(topic.id); grew = true; }
  }
  return ids;
};
const darkTopics = under("topic:dark-matter");
const darkMatter = Object.values(atlas.experiments).filter((e) => (e.topic_ids || []).some((id) => darkTopics.has(id))).length;

const search = (words, option) => [{ type: words }, { pick: option }];
const tile = (name) => ({ click: { role: "link", name, exact: true } });
const PANEL = "#detail-panel";
const VIEW = "#view-body";

const QUESTIONS = [
  { n: 1, kind: "detector", q: "How big is the ATLAS detector?", steps: search("ATLAS detector", "ATLAS detector"),
    region: PANEL, answer: /44 m long.{0,20}25 m across/ },
  { n: 2, kind: "detector", q: "How much water is in Super-Kamiokande?", steps: search("Super-Kamiokande detector", "Super-Kamiokande detector"),
    region: PANEL, answer: /50,000 tonnes of ultra-clean water/ },
  { n: 3, kind: "accelerator", q: "How long is the ring of the Large Hadron Collider?", steps: search("Large Hadron Collider", "Large Hadron Collider — Accelerator"),
    region: PANEL, answer: /26\s?659 m around/ },
  { n: 4, kind: "accelerator", q: "What collision energy was the LHC designed for?", steps: search("LHC", "Large Hadron Collider — Accelerator"),
    region: PANEL, answer: /14 TeV collision energy \(design\)/ },
  { n: 5, kind: "accelerator", q: "Is the Tevatron still running?", steps: search("Tevatron", "Tevatron — Accelerator"),
    region: PANEL, answer: /No longer active/ },
  { n: 6, kind: "facility", q: "When did CERN start?", steps: search("CERN", "CERN — Facility"),
    region: PANEL, answer: /1954 operating from/ },
  { n: 7, kind: "facility", q: "How many experiments at CERN are in the Atlas?", steps: search("CERN", "CERN — Facility"),
    region: PANEL, answer: new RegExp(`\\b${atCern} experiments`) },
  { n: 8, kind: "site", q: "How deep underground is SNOLAB?", steps: search("SNOLAB underground", "SNOLAB underground laboratory — Site"),
    region: PANEL, answer: /2039 m underground/ },
  { n: 9, kind: "experiment", q: "What is IceCube, and where is it?", steps: search("IceCube", "IceCube — Experiment"),
    region: PANEL, answer: /Antarctic ice at the South Pole/ },
  { n: 10, kind: "experiment", q: "How far do DUNE's neutrinos travel?", steps: search("DUNE", "Deep Underground Neutrino Experiment"),
    region: PANEL, answer: /1285 km baseline/ },
  { n: 11, kind: "experiment", q: "How heavy can a neutrino be?", steps: search("KATRIN", "KATRIN — Experiment"),
    region: PANEL, answer: /mν < 0\.45 eV/ },
  { n: 12, kind: "beamline", q: "How powerful will the LBNF neutrino beam be?",
    steps: search("LBNF", "Long-Baseline Neutrino Facility (LBNF) beamline"), region: PANEL, answer: /1\.0-1\.2 MW beam power/ },
  { n: 13, kind: "collaboration", q: "How many people work on ATLAS?", steps: search("ATLAS Collaboration", "ATLAS Collaboration"),
    region: PANEL, answer: /over 5,500 members/ },
  { n: 14, kind: "institution", q: "Which experiments does Aalto University work on?", steps: search("Aalto University", "Aalto University — Institution"),
    region: PANEL, answer: /Membership in CMB-S4/ },
  { n: 15, kind: "result", q: "Who found the Higgs boson?",
    steps: [tile("See the big results"), { click: { selector: "#results-mode-list li a >> nth=0" } }],
    region: PANEL, answer: /ATLAS reported a new particle.*presented with CMS/ },
  { n: 16, kind: "plot", q: "How heavy is the Higgs boson?", steps: search("mass of the Higgs boson", "The mass of the Higgs boson — Plot"),
    region: VIEW, answer: /125\.\d+ ± 0\.\d+.{0,40}GeV/ },
  { n: 17, kind: "document", q: "When was the LZ design report published?",
    steps: search("LZ design report", "LUX-ZEPLIN (LZ) Technical Design Report — Document"), region: PANEL, answer: /Technical Design Report · 2017/ },
  { n: 18, kind: "topic", q: "How many experiments look for dark matter?", steps: search("Dark matter", "Dark matter — Topic"),
    region: PANEL, answer: new RegExp(`\\b${darkMatter} experiments`) },
  { n: 19, kind: "detector", q: "What is inside the ATLAS detector?",
    steps: [tile("Walk into a detector"), { click: { selector: '.m3-pick[data-layer="solenoid"]' } }],
    region: ".m3-side", answer: /Central solenoid Magnet A thin superconducting coil makes a field/ },
  { n: 20, kind: "plot", q: "Which is the biggest water tank being built?", steps: search("biggest water tank", "Detector line-up — Picture"),
    region: VIEW, answer: /Hyper-Kamiokande tank 68 × 71 m under construction/ },
  { n: 21, kind: "activity", q: "What stops a muon in CMS?",
    steps: [...search("fire a particle", "Fire a particle — Activity"), { click: { role: "button", name: "Fire", exact: true } }],
    region: VIEW, answer: /CMS.*The muon went through everything and left hits in the muon system\./ },
  { n: 22, kind: "plot", q: "What is the highest collision energy reached?", steps: search("highest collision energy", "The energy frontier — Plot"),
    region: VIEW, answer: /13\.6 TeV \(2022\)/ },
  { n: 23, kind: "plot", q: "Has dark matter been seen?",
    steps: [...search("Dark matter", "Dark matter — Topic"), { click: { selector: '#detail-panel a[href="/atlas/view/limits/wimp-si"] >> nth=0' } }],
    region: VIEW, answer: /this is not a detection/ },
  { n: 24, kind: "activity", q: "What does a proton go through before the LHC?", steps: [tile("Ride a beam")],
    region: VIEW, answer: /Follow one proton from Linac4 to the LHC.*All the stops.*Linac4.*Booster.*Proton Synchrotron.*Super Proton Synchrotron.*Large Hadron Collider/ },
  { n: 25, kind: "activity", q: "How fast do muons arrive at SNOLAB?",
    steps: [tile("Go underground"), { click: { role: "button", name: "SNOLAB", exact: true } }],
    region: VIEW, answer: /about [\d.,]+ muons? an? \w+ through your hand Measured at SNOLAB/ },
];
const CLICKS = { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2, 7: 2, 8: 2, 9: 2, 10: 2, 11: 2, 12: 2, 13: 2, 14: 2, 15: 2,
  16: 2, 17: 2, 18: 2, 19: 2, 20: 2, 21: 3, 22: 2, 23: 3, 24: 1, 25: 2 };
const KINDS = ["facility", "site", "accelerator", "beamline", "experiment", "detector", "collaboration",
  "institution", "result", "document", "topic", "plot", "activity"];
const SIZES = [{ width: 1440, height: 900 }, { width: 360, height: 780 }];

async function take(page, step) {
  if (step.type !== undefined) {
    const box = page.locator("#atlas-search");
    await box.click();
    await box.fill(step.type);
    return;
  }
  if (step.pick !== undefined) {
    const options = page.locator("#search-results li[role=option]");
    await options.first().waitFor();
    const names = (await options.allInnerTexts()).map((text) => text.split(" · via ")[0].trim());
    const at = names.indexOf(step.pick);
    assert.ok(at >= 0 && at < 3, `"${step.pick}" is among the first three: ${names.slice(0, 5).join(" | ")}`);
    await options.nth(at).click();
    return;
  }
  const { role, name, exact, selector } = step.click;
  await (selector ? page.locator(selector) : page.getByRole(role, { name, exact })).click();
}

// In the page: the smallest element of the region whose visible words hold the answer.
function holder({ region, source }) {
  const root = document.querySelector(region);
  if (!root || !root.checkVisibility()) return null;
  const pattern = new RegExp(source);
  const words = (el) => (el.innerText ?? el.textContent ?? "").replace(/\s+/g, " ");
  if (!pattern.test(words(root))) return null;
  let found = root;
  for (;;) {
    const child = [...found.children].find((el) => el.checkVisibility() && pattern.test(words(el)));
    if (!child) return found;
    found = child;
  }
}

async function answered(page, { region, answer }) {
  let element;
  try {
    element = await page.waitForFunction(holder, { region, source: answer.source }, { timeout: 90000, polling: 500 });
  } catch (error) {
    const seen = await page.evaluate((r) => (document.querySelector(r)?.innerText || "(no region)").replace(/\s+/g, " ").slice(0, 600), region);
    assert.fail(`${answer} is not on screen in ${region}: ${seen}`);
  }
  await element.asElement().scrollIntoViewIfNeeded();
  const inView = await element.asElement().evaluate((el) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0
      && box.top < window.innerHeight && box.left < window.innerWidth;
  });
  assert.ok(inView, "the answer can be scrolled into the window");
}

(async () => {
  const browser = await { chromium, webkit, firefox }[process.env.HEP_BROWSER || "chromium"].launch();
  let failed = 0;
  let passed = 0;
  const record = async (name, fn) => {
    try {
      await fn();
      passed += 1;
      console.log(`PASS ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL ${name}\n  ${String((error && error.stack) || error).slice(0, 1500)}`);
    }
  };
  for (const size of SIZES) {
    for (const question of QUESTIONS.filter((row) => !only.length || only.includes(row.n))) {
      const context = await browser.newContext({ viewport: size });
      const page = await context.newPage();
      page.setDefaultTimeout(90000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await record(`newcomer ${String(question.n).padStart(2, "0")}: ${question.q} [${size.width}x${size.height}]`, async () => {
        assert.equal(question.steps.length, CLICKS[question.n], "the number of clicks is the one in the table");
        assert.ok(question.steps.length <= 4, "four clicks at most");
        await page.goto(`${base}/atlas`);
        await page.locator("#start-card").waitFor();
        for (const step of question.steps) await take(page, step);
        await answered(page, question);
        assert.deepEqual(errors, []);
      });
      await context.close();
    }
  }
  await record("newcomer: twenty-five questions that cover every kind of page", async () => {
    assert.equal(QUESTIONS.length, 25);
    assert.deepEqual(QUESTIONS.map((row) => row.n), Array.from({ length: 25 }, (_, i) => i + 1));
    assert.equal(new Set(QUESTIONS.map((row) => row.q)).size, 25);
    assert.deepEqual([...new Set(QUESTIONS.map((row) => row.kind))].sort(), [...KINDS].sort());
  });
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
