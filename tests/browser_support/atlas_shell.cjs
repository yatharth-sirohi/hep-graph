// How a person reaches the controls behind the header's four actions, for the browser suites.
// Every step is a real click, so a check that uses these still proves the control can be reached.
// At laptop width they press Browse and Menu; at phone width the one Menu button and its sheet.

const onPhone = (page) => page.locator("#phone-filters-btn").isVisible();

async function openMenu(page) {
  if (await onPhone(page)) {
    if (!(await page.locator("#filters-panel.is-open").count())) await page.locator("#phone-filters-btn").click();
    await page.locator("#filters-panel.is-open").waitFor();
    return;
  }
  const popover = page.locator("#menu-popover");
  if (!(await popover.isVisible())) await page.locator("#menu-btn").click();
  await popover.waitFor();
}

async function openBrowse(page) {
  if (await onPhone(page)) { await openMenu(page); return; }
  const popover = page.locator("#browse-popover");
  if (!(await popover.isVisible())) await page.locator("#browse-btn").click();
  await popover.waitFor();
}

async function clickMenu(page, selector) {
  await openMenu(page);
  await page.locator(selector).click();
}

/** `mode` is the button's data-mode: "" (the globe), "topic", "results", "docs" or "tours". */
async function clickMode(page, mode) {
  await openBrowse(page);
  await page.locator(`#mode-buttons [data-mode="${mode}"]`).click();
}

/** "Start": the header's button, or on a phone's map (which has no room for it) the Menu's help row. */
async function openStart(page) {
  if (await page.locator("#start-card").isVisible()) return;
  if (await page.locator("#start-here-link").isVisible()) await page.locator("#start-here-link").click();
  else await clickMenu(page, "#help-btn");
  await page.locator("#start-card").waitFor();
}

/** The Start card with its questions: they are behind "Questions and help" where the card has it. */
async function openStartMore(page) {
  await openStart(page);
  const more = page.locator("#start-more");
  if ((await more.count()) && (await more.getAttribute("open")) === null) await more.locator(":scope > summary").click();
}

/** The timeline's "one year or a range, and playback speed" row. */
async function openTimelineOptions(page) {
  const button = page.locator("#timeline-options");
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  await page.locator("#timeline-options-row").waitFor();
}

/** Open one closed record section by its summary's words, inside the record panel. */
async function openSection(page, title) {
  const section = page.locator("#detail-panel details.panel-section", { has: page.locator(":scope > summary", { hasText: title }) }).first();
  if ((await section.getAttribute("open")) === null) await section.locator(":scope > summary").click();
  return section;
}

/** Open every section of the record on screen, by clicking. */
async function openSections(page) {
  const closed = page.locator("#detail-panel details.panel-section:not([open]) > summary");
  await page.locator("#detail-panel h2").first().waitFor();
  while (await closed.count()) await closed.first().click();
}

/** A local map's sidebar sections start closed under its card: open the ones a check reads,
 * by clicking. The sidebar is redrawn as the map is used; what was opened stays open. */
async function openMapSections(page, titles = ["View", "Levels", "Features on this map", "Not drawn: position not verified"]) {
  for (const title of titles) {
    const summary = page.locator("#map-layers details.map-section > summary", { hasText: title }).first();
    await summary.waitFor();
    if ((await summary.locator("xpath=..").getAttribute("open")) === null) await summary.click();
  }
}

/** The whole records: atlas.json with the fields of details.json (the build's
 * `schema.DETAIL_FIELDS`) written back. `details` is null for the fixture tree, which has none. */
function wholeAtlas(atlas, details) {
  for (const table of Object.values(atlas)) {
    for (const [id, record] of Object.entries(table && typeof table === "object" ? table : {})) {
      if (details && Object.hasOwn(details, id)) Object.assign(record, details[id]);
    }
  }
  return atlas;
}

module.exports = {
  wholeAtlas,
  openMenu, openBrowse, clickMenu, clickMode, openStart, openStartMore, openTimelineOptions, openSection, openSections, openMapSections,
};
