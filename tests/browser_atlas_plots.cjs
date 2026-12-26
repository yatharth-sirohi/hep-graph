/* The physics plot page (static/atlas/js/views/plot*.js), in a browser.
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_plots.cjs
   Every plot of data/atlas, drafts too, is built by this file from the data and served to the
   page in place of the published bundles, so the checks do not wait for a plot to be
   published.  Marks are read back through the axes' own tick labels: a mark must sit AT its
   value, not merely exist. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { chromium, webkit, firefox } = require("playwright");
const { clickMenu } = require("./browser_support/atlas_shell.cjs");

const base = process.env.HEP_URL || "http://127.0.0.1:8790";
const ROOT = path.join(__dirname, "..");
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

// `built`: the files as the build writes them. `whole`: with the fields the page fills in.
const [built, whole] = JSON.parse(execFileSync(process.env.PYTHON || "python", ["-c", `
import datetime as dt, json
from hepgraph.atlas import load, plots, validate
atlas = load.load_atlas(load.DATA_DIR)
ctx = validate._Context(atlas=atlas, build_date=dt.date(2026, 12, 22), raw=validate._RawIndex(), selection="2026-12")
built = plots.build_bundles(ctx, drafts=True)
print(json.dumps([built, {path: plots.unpack(b) if "papers" in b else b for path, b in built.items()}]))
`], { cwd: ROOT, maxBuffer: 1 << 28 }).toString());

// A test-only upper limit, so that an arrow that points down is on a page whatever is researched.
for (const files of [built, whole]) {
  const half = whole["plots/double-beta-decay.json"];
  const point = half.panels[0].points[0];
  const mass = files["plots/neutrino-mass--direct.json"];
  if (!mass.panel.points.length) {
    mass.panel.points.push({ ...point, series: mass.panel.series[0].id, side: "upper", value: 0.45, as_written: "0.45", unit: "eV" });
    mass.papers[point.from] = half.papers[point.from];
    files["plots/neutrino-mass.json"].panels.find((p) => p.id === "direct").counts.points = 1;
  }
}
for (const files of [built, whole]) for (const bundle of Object.values(files)) bundle.version = "test";

/** Each plot put together, with the fields the page fills in: `{ slug: { panels: [...], papers } }`. */
const PLOTS = Object.fromEntries(Object.values(whole).filter((b) => b.panels).map((bundle) => {
  const papers = { ...bundle.papers };
  const panels = bundle.panels.map((panel) => {
    if (!panel.bundle) return panel;
    Object.assign(papers, whole[panel.bundle].papers);
    return whole[panel.bundle].panel;
  });
  return [bundle.plot, { ...bundle, panels, papers }];
}));
const PANELS = Object.values(PLOTS).flatMap((plot) => plot.panels.map((panel) => ({ plot, panel })));
const FILLED = PANELS.filter(({ panel }) => panel.points.length);
const PLOTS_PAPERS = Object.assign({}, ...Object.values(PLOTS).map((plot) => plot.papers));
const address = (plot, panel) => `/atlas/view/plot/${plot.plot}${panel.id === "main" ? "" : `/${panel.id}`}`;
const panelOf = (slug, id = "main") => PLOTS[slug].panels.find((p) => p.id === id);

const results = [];

(async () => {
  const browser = await { chromium, webkit, firefox }[process.env.HEP_BROWSER || "chromium"].launch();
  const manifest = await (await fetch(`${base}/atlas/generated/manifest.json`)).json();
  for (const name of Object.keys(built)) {
    if (Array.isArray(manifest.bundles)) { if (!manifest.bundles.includes(name)) manifest.bundles.push(name); } else manifest.bundles[name] = manifest.bundles[name] || {};
  }

  async function open(route, { size = "desktop", block = null } = {}) {
    const context = await browser.newContext({ viewport: SIZES[size], hasTouch: size === "phone", acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    const errors = [];
    const fetched = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // A draft has no page of its own on this server, so its address answers 404 and draws all the same.
    page.on("console", (message) => { if (message.type() === "error" && !/status of 404|ERR_FAILED/.test(message.text())) errors.push(message.text()); });
    await page.route("**/atlas/generated/manifest.json", (request) => request.fulfill({ json: manifest }));
    const state = { blocked: !!block };
    await page.route("**/atlas/generated/plots/**", (request) => {
      const name = new URL(request.request().url()).pathname.split("/generated/")[1];
      fetched.push(name);
      if (state.blocked && block.test(name)) return request.abort();
      return built[name] ? request.fulfill({ json: built[name] }) : request.fulfill({ status: 404, body: "" });
    });
    if (route) await page.goto(base + route);
    return { context, page, errors, fetched, state };
  }
  const drawn = (page) => page.locator(".pp-chart .ch-svg").waitFor();

  async function check(name, fn) {
    if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return;
    try {
      await fn();
      console.log(`PASS ${name}`);
      results.push(true);
    } catch (error) {
      console.log(`FAIL ${name}\n  ${String((error && error.stack) || error).slice(0, 2000)}`);
      results.push(false);
      await Promise.all(browser.contexts().map((context) => context.close()));
    }
  }

  /** The chart's own axes, read from its tick labels, and every mark and curve in pixels. */
  const readChart = (page) => page.evaluate(() => {
    const svg = document.querySelector(".pp-chart .ch-svg");
    const SUPER = "⁰¹²³⁴⁵⁶⁷⁸⁹";
    const number = (text, log) => {
      if (log && text.startsWith("10")) {
        const power = text.slice(2);
        if (!power) return 1;
        return Number(`1e${[...power].map((c) => (c === "⁻" ? "-" : SUPER.indexOf(c))).join("")}`);
      }
      return text === "1" && log ? 0 : Number(text.replace(/,/g, "").replace("−", "-"));
    };
    const ticks = [...svg.querySelectorAll(".ch-axes .ch-tick-label")];
    const xTicks = ticks.filter((t) => t.getAttribute("text-anchor") === "middle");
    const yTicks = ticks.filter((t) => t.getAttribute("text-anchor") === "end");
    const lines = [...svg.querySelectorAll(".ch-axes .ch-axis-line")].map((l) => ["x1", "x2", "y1", "y2"].map((a) => Number(l.getAttribute(a))));
    const plot = { x0: lines[0][0], x1: lines[0][1], y0: lines[1][2], y1: lines[1][3] };
    const marks = [...svg.querySelectorAll(".ch-points .ch-point")].map((a) => {
      const at = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(a.querySelector("g").getAttribute("transform"));
      const shape = a.querySelector(".ch-mark");
      return { id: a.dataset.id, x: Number(at[1]), y: Number(at[2]), arrow: a.querySelector(".ch-arrow")?.getAttribute("d") || null,
        outline: shape ? `${shape.tagName}:${(shape.getAttribute("d") || "").replace(/[\d.]+/g, "n")}` : null };
    });
    const pathsOf = (selector) => Object.fromEntries([...svg.querySelectorAll(selector)].map((a) => {
      const line = a.querySelector(".ch-curve-line");
      return [a.dataset.id, line && { dash: line.getAttribute("stroke-dasharray"),
        points: (line.getAttribute("d").match(/[-\d.]+ [-\d.]+/g) || []).map((p) => p.split(" ").map(Number)) }];
    }));
    const bounds = [...svg.querySelectorAll(".ch-bound")].map((a) => {
      const g = a.querySelector("g g") || a.querySelector("g");
      const at = a.querySelector(".ch-mark") && /translate\(([-\d.]+) ([-\d.]+)\)/.exec(a.querySelector(".ch-mark").parentNode.getAttribute("transform"));
      return { id: a.dataset.id, x: at ? Number(at[1]) : null, y: at ? Number(at[2]) : null, g: !!g };
    });
    return {
      plot,
      xTicks: xTicks.map((t) => [t.textContent, Number(t.getAttribute("x"))]),
      // A tick label stands 0.35 of its size under its line.
      yTicks: yTicks.map((t) => [t.textContent, Number(t.previousElementSibling.getAttribute("y1"))]),
      marks, bounds, curves: pathsOf(".ch-curve"),
      bandLines: Object.fromEntries([...svg.querySelectorAll(".ch-band")].map((a) => [a.dataset.id, Number(a.querySelector(".ch-band-line")?.getAttribute("y1"))])),
      bars: [...svg.querySelectorAll(".ch-bars path:not(.ch-errbar-x):not(.ch-errbar-inner)")].map((p) => p.getAttribute("d")),
      number: null,
    };
  });

  /** value -> pixel, fitted to the ticks of one axis. */
  function axisScale(ticks, log) {
    const SUPER = "⁰¹²³⁴⁵⁶⁷⁸⁹";
    const value = (text) => {
      if (log && /^10[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]*$/.test(text)) {
        const power = [...text.slice(2)].map((c) => (c === "⁻" ? "-" : SUPER.indexOf(c))).join("");
        return power ? Number(`1e${power}`) : 10;
      }
      return Number(text.replace(/,/g, "").replace("−", "-"));
    };
    const pairs = ticks.map(([text, pixel]) => [log ? Math.log10(value(text)) : value(text), pixel]);
    assert.ok(pairs.length >= 2, `two ticks to read the axis by: ${JSON.stringify(ticks)}`);
    const [a, b] = [pairs[0], pairs[pairs.length - 1]];
    const slope = (b[1] - a[1]) / (b[0] - a[0]);
    for (const [v, pixel] of pairs) assert.ok(Math.abs(a[1] + slope * (v - a[0]) - pixel) < 0.6, "the axis is straight");
    return (v) => a[1] + slope * ((log ? Math.log10(v) : v) - a[0]);
  }

  function assertAtValues(panel, chart, label) {
    const history = panel.x.kind === "year";
    const xs = axisScale(chart.xTicks, panel.x.kind === "log");
    const ys = axisScale(chart.yTicks, panel.y.kind === "log");
    const { plot } = chart;
    const tolX = 0.01 * (plot.x1 - plot.x0);
    const tolY = 0.01 * (plot.y1 - plot.y0);
    const offset = panel.y.offset || 0;
    const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol + 0.2, `${label} ${what}: ${got} px, its value is at ${want} px`);
    const byId = Object.fromEntries(panel.points.map((p) => [p.id, p]));
    for (const mark of chart.marks) {
      const point = byId[mark.id];
      if (point.kind === "best_fit") {
        near(mark.x, xs(point.x.value), tolX, `${mark.id} x`);
        near(mark.y, ys(point.y.value), tolY, `${mark.id} y`);
        continue;
      }
      near(mark.x, xs(point.year), tolX, `${mark.id} year`);
      if (point.value !== undefined) near(mark.y, ys(point.value - offset), tolY, `${mark.id} value`);
      if (point.kind === "limit") {
        assert.ok(mark.arrow && mark.arrow.startsWith(point.side === "lower" ? "M0 0V-22" : "M0 0V22"), `${mark.id}: a ${point.side} limit's arrow is ${mark.arrow}`);
        continue;
      }
      if (!point.bar) continue;
      const own = chart.bars.filter((d) => Math.abs(Number(/^M([-\d.]+)/.exec(d)[1]) - mark.x) < 0.06);
      const ends = own.map((d) => /^M[-\d.]+ ([-\d.]+)V([-\d.]+)/.exec(d)).filter(Boolean).map((m) => [Number(m[1]), Number(m[2])]);
      const want = point.bar.map((v) => Math.min(plot.y1, Math.max(plot.y0, ys(v - offset))));
      assert.ok(ends.some(([a, b]) => Math.abs(a - want[0]) <= tolY + 0.2 && Math.abs(b - want[1]) <= tolY + 0.2),
        `${label} ${mark.id}: bar ${JSON.stringify(point.bar)} should run ${want}, found ${JSON.stringify(ends)}`);
    }
    for (const point of panel.points) {
      const segments = point.segments;
      if (segments) {
        const got = chart.curves[point.id].points;
        const all = segments.flat();
        assert.equal(got.length, all.length, `${point.id}: every point of the curve`);
        for (const i of [0, Math.floor(all.length / 2), all.length - 1]) {
          near(got[i][0], xs(all[i][0]), tolX, `${point.id} curve x ${i}`);
          near(got[i][1], ys(all[i][1]), tolY, `${point.id} curve y ${i}`);
        }
      }
      if (point.kind === "bound" && !Array.isArray(point.x) && !Array.isArray(point.y)) {
        const mark = chart.bounds.find((b) => b.id === point.id);
        near(mark.x, xs(point.x), tolX, `${point.id} x`);
        near(mark.y, ys(point.y), tolY, `${point.id} y`);
      }
    }
    if (history) {
      // An average or a prediction is a band across the plot, not a mark: its line stands at its value.
      const isBand = (p) => (p.kind === "value" || p.kind === "interval") && PLOTS_PAPERS[p.from].role !== "data";
      const bands = panel.points.filter(isBand);
      assert.equal(chart.marks.length, panel.points.length - bands.length, `${label}: a mark for each point`);
      for (const point of bands.filter((p) => p.value !== undefined)) {
        near(chart.bandLines[point.id], ys(point.value - offset), tolY, `${point.id} band line`);
      }
    }
  }

  const noSideScroll = (page) => page.evaluate(() => {
    const host = document.querySelector(".view-host");
    return Math.max(host.scrollWidth - host.clientWidth, document.documentElement.scrollWidth - window.innerWidth);
  });

  for (const size of ["desktop", "phone"]) {
    await check(`${size}: each plot and panel opens, and every mark sits at its value`, async () => {
      const { context, page, errors } = await open(null, { size });
      for (const { plot, panel } of PANELS) {
        const label = `${plot.plot}/${panel.id}`;
        await page.goto(base + address(plot, panel));
        if (!panel.points.length && !panel.not_drawn.length) {
          await page.locator(".pp-empty").waitFor();
          assert.equal(await page.locator(".pp-chart").count(), 0, `${label}: no empty chart`);
          continue;
        }
        if (panel.points.length) await drawn(page);
        else await page.locator(".pp-notdrawn").waitFor();
        assert.equal(await page.locator("#view-title").innerText(), plot.title);
        assert.equal(await page.locator(".pp-chart .ch-point").count(), panel.points.length, `${label}: marks`);
        if (panel.points.length) assertAtValues(panel, await readChart(page), `${size} ${label}`);
        assert.equal(await page.locator(".pp-notdrawn tbody tr").count(), panel.not_drawn.length, `${label}: rows not drawn`);
        assert.ok(await noSideScroll(page) <= 0, `${label}: sideways scroll`);
      }
      assert.deepEqual(errors, []);
      await context.close();
    });
  }

  await check("at 360 px every panel tab is whole", async () => {
    const { context, page } = await open(null, { size: "phone" });
    await page.setViewportSize({ width: 360, height: 780 });
    for (const { plot, panel } of PANELS.filter(({ plot }) => plot.panels.length > 1)) {
      await page.goto(base + address(plot, panel));
      await page.locator(".pp-panels a").first().waitFor();
      const cut = await page.locator(".pp-panels").evaluate((nav) => {
        const list = nav.querySelector("ul").getBoundingClientRect();
        return [...nav.querySelectorAll("a")].filter((a) => {
          const box = a.getBoundingClientRect();
          return box.left < list.left - 0.5 || box.right > list.right + 0.5 || a.scrollWidth > a.clientWidth;
        }).map((a) => a.textContent);
      });
      assert.deepEqual(cut, [], `${plot.plot}/${panel.id}: tabs cut off`);
    }
    await context.close();
  });

  await check("a panel fetches its own file and no other", async () => {
    const { context, page, fetched } = await open("/atlas/view/plot/neutrino-mixing/theta23");
    await drawn(page);
    assert.deepEqual(fetched.filter((name) => name.includes("neutrino")), ["plots/neutrino-mixing.json", "plots/neutrino-mixing--theta23.json"]);
    await page.locator(".pp-panels a").first().click();
    await page.waitForFunction(() => location.pathname.endsWith("/dm2-32"));
    await drawn(page);
    assert.equal(fetched.filter((name) => name.includes("--")).length, 2);
    await context.close();
  });

  for (const [size, how] of [["desktop", "hover and click"], ["phone", "tap"]]) {
    await check(`${size}: ${how} show the paper's own words`, async () => {
      const panel = panelOf("double-beta-decay");
      const { context, page, errors } = await open("/atlas/view/plot/double-beta-decay", { size });
      await drawn(page);
      const marks = page.locator(".pp-chart .ch-point");
      for (const n of [0, Math.floor(panel.points.length / 2), panel.points.length - 1]) {
        const id = await marks.nth(n).getAttribute("data-id");
        const centre = async () => {
          await marks.nth(n).scrollIntoViewIfNeeded();
          return marks.nth(n).locator(".ch-hit").boundingBox();
        };
        const box = await centre();
        const at = [box.x + box.width / 2, box.y + box.height / 2];
        if (size === "desktop") {
          await page.mouse.move(...at);
          assert.match(await page.locator(".pp-chart .ch-tip").innerText(), /Click for the source/);
          await page.mouse.click(...at);
        } else await page.touchscreen.tap(...at);
        const detail = page.locator(".pp-detail");
        await detail.waitFor();
        // Where marks crowd, a tap takes the nearest: the detail says which.
        const shownId = await detail.getAttribute("data-id");
        const chosen = panel.points.find((p) => p.id === shownId);
        if (size === "desktop") assert.equal(shownId, id);
        const quote = await detail.locator(".quote-view").evaluate((el) => el.dataset.verbatim || el.querySelector(".quote-text").textContent.slice(1, -1));
        assert.equal(quote, chosen.quote);
        assert.ok((await detail.innerText()).includes(chosen.locator));
        assert.ok(await detail.locator('a[href^="https://"]').count() >= 1, "a link to the source");
      }
      if (size === "phone") {
        for (const button of await page.locator(".pp-steps button, .pp-actions button").all()) assert.ok((await button.boundingBox()).height >= 44);
        const caption = await page.locator(".pp-table caption").boundingBox();
        assert.ok(caption.width > 200, `the table's caption keeps the width: ${caption.width}`);
      }
      assert.deepEqual(errors, []);
      await context.close();
    });
  }

  await check("keyboard: one Tab reaches the chart, the arrows visit every mark, Enter opens, Escape closes", async () => {
    const panel = panelOf("neutrino-mixing", "theta23");
    const { context, page } = await open("/atlas/view/plot/neutrino-mixing/theta23");
    await drawn(page);
    await page.locator(".pp-panels a").last().focus();
    await page.keyboard.press("Tab");
    const current = () => page.evaluate(() => document.activeElement.closest(".pp-chart") && document.activeElement.dataset.id);
    assert.ok(await current(), "Tab goes from the panel links into the chart");
    await page.keyboard.press("Home");
    const seen = new Set([await current()]);
    for (let i = 1; i < panel.points.length; i += 1) { await page.keyboard.press("ArrowRight"); seen.add(await current()); }
    assert.equal(seen.size, panel.points.length);
    assert.equal(await page.locator(".pp-keys").evaluate((el) => el.getBoundingClientRect().width > 100), true, "the key hint shows");
    const id = await current();
    await page.keyboard.press("Enter");
    assert.equal(await page.locator(".pp-detail").getAttribute("data-id"), id);
    assert.equal(await current(), id, "focus stays on the mark");
    await page.waitForFunction(() => /Source shown below the plot/.test(document.getElementById("view-status").textContent));
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".pp-detail").isVisible(), false);
    assert.equal(await current(), id, "focus is not lost");
    assert.ok(page.url().includes("/plot/neutrino-mixing/theta23"), "Escape closed the result, not the page");
    await page.keyboard.press("Tab");
    assert.equal(await current(), null, "the chart is one Tab stop");
    await context.close();
  });

  await check("a mark leads to an experiment page: its own, or the one that tells its name's story", async () => {
    for (const [route, file, words, slug] of [
      ["rare-kaon-decays", "e787-1997-kaon", /E787\. See E949 in the Atlas/, "e949"],
      ["double-beta-decay", "cupid-0-2018-double-beta", /CUPID-0 in the Atlas/, "cupid-0"],
    ]) {
      const { context, page, errors } = await open(`/atlas/view/plot/${route}`);
      await drawn(page);
      await page.locator(`.pp-chart .ch-point[data-id^="${file}#"]`).first().focus();
      await page.keyboard.press("Enter");
      const detail = page.locator(".pp-detail");
      await detail.waitFor();
      assert.match(await detail.innerText(), words);
      // Followed by keyboard: after a keyboard choice the key hint folds away on a mouse press, moving the link.
      await detail.locator(`a[href*="/atlas/experiment/${slug}"]`).focus();
      await page.keyboard.press("Enter");
      await page.locator(`#detail-panel[data-record="experiment:${slug}"]:not([aria-busy])`).waitFor();
      await page.locator(`#detail-panel a[href*="/atlas/view/plot/${route}"]`).first().waitFor();
      assert.deepEqual(errors, []);
      await context.close();
    }
  });

  await check("the table holds what the chart does", async () => {
    const { context, page } = await open(null);
    for (const { plot, panel } of FILLED) {
      await page.goto(base + address(plot, panel));
      await drawn(page);
      const marks = await page.locator(".pp-chart .ch-point").evaluateAll((list) => list.map((a) => a.dataset.id));
      const rows = await page.locator(".pp-table:not(.pp-notdrawn) tbody tr").evaluateAll((list) => list.map((tr) => ({ id: tr.dataset.id, quote: tr.querySelector(".quote-text")?.textContent || "" })));
      assert.deepEqual(rows.map((r) => r.id).sort(), marks.sort(), address(plot, panel));
      assert.ok(rows.every((r) => r.quote.length > 4), address(plot, panel));
    }
    await context.close();
  });

  await check("a mark on a model's line says no value was printed, in the table and the detail", async () => {
    const { context, page } = await open(null);
    let seen = 0;
    for (const { plot, panel } of FILLED) {
      const modelled = panel.points.filter((p) => p.conversion?.y?.rule === "model-line");
      if (!modelled.length) continue;
      await page.goto(base + address(plot, panel));
      await drawn(page);
      for (const point of modelled) {
        const row = await page.locator(`.pp-table tr[data-id="${point.id}"]`).textContent();
        assert.match(row, /prints no coupling value/, point.id);
        await page.locator(`.pp-chart [data-id="${point.id}"].ch-bound`).focus();
        await page.keyboard.press("Enter");
        await page.locator(`.pp-detail[data-id="${point.id}"]`).waitFor();
        assert.match(await page.locator(".pp-detail .pp-modelled").textContent(), /prints no coupling value/, point.id);
        await page.keyboard.press("Escape");
        seen += 1;
      }
    }
    assert.ok(seen, "no point on a model line to check");
    await context.close();
  });

  await check("not by colour alone: each series has its own shape, each curve its own dash or a name", async () => {
    const { context, page } = await open(null);
    for (const { plot, panel } of FILLED) {
      await page.goto(base + address(plot, panel));
      await drawn(page);
      const chart = await readChart(page);
      const series = Object.fromEntries(panel.points.map((p) => [p.id, p.series]));
      const shapes = new Map();
      for (const mark of chart.marks.filter((m) => m.outline)) shapes.set(series[mark.id], mark.outline);
      assert.equal(new Set(shapes.values()).size, shapes.size, `${address(plot, panel)}: ${JSON.stringify([...shapes])}`);
      const dashes = new Map();
      for (const [id, curve] of Object.entries(chart.curves)) dashes.set(series[id], curve.dash);
      if (new Set(dashes.values()).size !== dashes.size) {
        const names = await page.locator(".pp-chart .ch-labels .ch-label").count();
        assert.ok(names >= dashes.size, `${address(plot, panel)}: curves of one dash need names`);
      }
    }
    await context.close();
  });

  await check("limits point the right way", async () => {
    const { context, page } = await open("/atlas/view/plot/double-beta-decay");
    await drawn(page);
    const up = (await readChart(page)).marks.filter((m) => m.arrow);
    assert.ok(up.length > 10 && up.every((m) => m.arrow.startsWith("M0 0V-22")), "half-life limits point up");
    await page.goto(`${base}/atlas/view/plot/neutrino-mass/direct`);
    await drawn(page);
    assert.ok((await readChart(page)).marks[0].arrow.startsWith("M0 0V22"), "a mass limit points down");
    await context.close();
  });

  await check("on a phone, recent years only sets earlier marks aside and the table keeps them", async () => {
    const panel = panelOf("neutrino-mixing", "dm2-32");
    const { context, page, errors } = await open("/atlas/view/plot/neutrino-mixing/dm2-32", { size: "phone" });
    await drawn(page);
    const marks = () => page.locator(".pp-chart .ch-points .ch-point").count();
    const rows = () => page.locator(".pp-table:not(.pp-notdrawn) tbody tr").count();
    const all = [await marks(), await rows()];
    const button = page.getByRole("button", { name: /^Recent years only/ });
    const from = Number((await button.textContent()).match(/\d{4}/)[0]);
    await button.click();
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    const kept = panel.points.filter((p) => Math.floor(p.year) >= from && p.kind !== "curve");
    assert.ok((await marks()) < all[0] && (await marks()) <= kept.length, "only the recent marks are drawn");
    assert.equal(await rows(), all[1]);
    await button.click();
    assert.equal(await marks(), all[0]);
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check("the chosen result says nothing that is not words: no null, no undefined", async () => {
    const { context, page, errors } = await open("/atlas/view/plot/muon-g-2/value");
    await drawn(page);
    await page.locator('.pp-chart [data-id="muon-g-2-2025-g-2#amu"]').first().focus();
    await page.keyboard.press("Enter");
    const detail = page.locator(".pp-detail");
    await detail.waitFor();
    const text = await detail.innerText();
    assert.match(text, /Value: 116 592 070\.5 ± 14\.8 × 10⁻¹¹/);
    assert.doesNotMatch(text, /null|undefined|NaN/);
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check("a chosen result is in view on a laptop and a phone, the projector's figure is wide and the list has pictures", async () => {
    const { context, page, errors } = await open("/atlas/view/plot/neutrino-mixing/dm2-32");
    await page.setViewportSize({ width: 1440, height: 900 });
    await drawn(page);
    // Sent to the mark itself, so that nothing scrolls before the page does (T2K + NOvA overlaps it).
    await page.locator(".pp-chart .ch-point[data-id='nova-2025-mixing#dm2-32']").dispatchEvent("click");
    await page.locator(".pp-detail .pp-value").waitFor();
    const seen = await page.evaluate(() => ({ value: document.querySelector(".pp-detail .pp-value").getBoundingClientRect().bottom,
      view: document.querySelector(".view-host").getBoundingClientRect().bottom }));
    assert.ok(seen.value <= seen.view, `the record's value is in view: ${JSON.stringify(seen)}`);
    // On a phone too, where the chart and its legend fill the screen.
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(`${base}/atlas/view/plot/neutrino-mixing/dm2-32`);
    await drawn(page);
    await page.locator(".pp-chart .ch-point[data-id='nova-2025-mixing#dm2-32']").dispatchEvent("click");
    await page.waitForFunction(() => document.querySelector(".pp-detail .pp-value")?.getBoundingClientRect().bottom
      <= document.querySelector(".view-host").getBoundingClientRect().bottom, null, { timeout: 15000 });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(`${base}/atlas/view/plot/neutrino-mixing/dm2-32?theme=projector`);
    await drawn(page);
    await page.waitForFunction(() => document.querySelector(".pp-chart svg")?.getBoundingClientRect().width > 1400);
    assert.ok(await page.locator(".pp-chart .ch-tick-label").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize)) >= 18);
    await page.goto(`${base}/atlas/view/plot`);
    await page.waitForFunction(() => document.querySelectorAll(".pp-plot .pp-thumb").length >= 10);
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check("a limit at one mixing has its ticks, a replaced curve is faint, and no name covers a mark", async () => {
    const { context, page } = await open("/atlas/view/plot/sterile-neutrinos/muon");
    await drawn(page);
    assert.ok(await page.locator(".pp-chart .ch-bound-limit").count() >= 5);
    await page.goto(`${base}/atlas/view/plot/sterile-neutrinos/electron`);
    await drawn(page);
    const faint = await page.locator(".pp-chart .ch-curve-line.is-replaced").first()
      .evaluate((line) => Number(getComputedStyle(line).opacity));
    assert.ok(faint < 0.6, `a replaced curve is drawn at ${faint}`);
    for (const route of ["w-mass", "muon-g-2/value", "rare-kaon-decays/charged", "higgs-mass", "bs-to-mumu"]) {
      await page.goto(`${base}/atlas/view/plot/${route}`);
      await drawn(page);
      const covered = await page.evaluate(() => {
        const svg = document.querySelector(".pp-chart .ch-svg");
        const names = [...svg.querySelectorAll(".ch-labels .ch-label")].filter((t) => getComputedStyle(t).display !== "none");
        const marks = [...svg.querySelectorAll(".ch-points .ch-mark")].map((m) => m.getBoundingClientRect());
        return names.filter((t) => {
          const b = t.getBoundingClientRect();
          return marks.some((m) => Math.min(b.right, m.right) - Math.max(b.left, m.left) > 2
            && Math.min(b.bottom, m.bottom) - Math.max(b.top, m.top) > 2);
        }).map((t) => t.textContent);
      });
      assert.deepEqual(covered, [], route);
    }
    await context.close();
  });

  await check("on a projector the whole y title is on the chart", async () => {
    const { context, page } = await open(null);
    await page.setViewportSize({ width: 1920, height: 1080 });
    for (const [route, chart, title] of [["limits/wimp-si", ".lm-svg", ".lm-axis-title[transform]"],
      ["plot/double-beta-decay", ".pp-chart .ch-svg", ".ch-axis-title[transform]"]]) {
      await page.goto(`${base}/atlas/view/${route}?theme=projector`);
      await page.locator(chart).waitFor();
      await page.waitForFunction(([chart, title]) => {
        const svg = document.querySelector(chart);
        const words = svg.querySelector(title).getBoundingClientRect();
        const box = svg.getBoundingClientRect();
        return words.top >= box.top - 1 && words.bottom <= box.bottom + 1;
      }, [chart, title], { timeout: 15000 });
    }
    await context.close();
  });

  await check("the timeline year fades later results; at today's year nothing is drawn", async () => {
    const panel = panelOf("double-beta-decay");
    const { context, page } = await open("/atlas/view/plot/double-beta-decay?y=2013");
    await drawn(page);
    const later = panel.points.filter((p) => Math.floor(p.year) > 2013).map((p) => p.id).sort();
    assert.deepEqual((await page.locator(".pp-chart .ch-point.is-faded").evaluateAll((l) => l.map((a) => a.dataset.id))).sort(), later);
    assert.equal(await page.locator(".pp-chart .ch-xmarker-label").textContent(), "end of 2013");
    assert.equal(await page.locator(".pp-table tr.is-faded").count(), later.length);
    await page.goto(`${base}/atlas/view/plot/double-beta-decay`);
    await drawn(page);
    assert.equal(await page.locator(".pp-chart .is-faded, .pp-chart .ch-xmarker").count(), 0);
    await context.close();
  });

  await check("taking it away: CSV, citation, BibTeX and a picture", async () => {
    const panel = panelOf("double-beta-decay");
    const { context, page, errors } = await open("/atlas/view/plot/double-beta-decay");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
    await drawn(page);
    const fileOf = async (name) => {
      const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name }).click()]);
      return { name: download.suggestedFilename(), text: fs.readFileSync(await download.path(), "utf8") };
    };
    const csv = await fileOf("Download the numbers (CSV)");
    assert.match(csv.name, /^double-beta-decay\.csv$/);
    assert.equal(csv.text.split("\r\n").filter((line) => line && !line.replace("﻿", "").startsWith("#")).length, panel.points.length + 1);
    const bib = await fileOf("Download BibTeX");
    assert.equal((bib.text.match(/^@/gm) || []).length, new Set(panel.points.map((p) => p.from)).size);
    await page.getByRole("button", { name: "Copy citation" }).click();
    await page.locator(".pp-copy .pp-note").waitFor();
    const copied = (await page.locator(".pp-citation").count()) ? await page.locator(".pp-citation").inputValue() : await page.evaluate(() => navigator.clipboard.readText());
    assert.match(copied, /^HEP Atlas, “The search for neutrinoless/);
    assert.match(copied, /data version test/);
    await clickMenu(page, "#export-btn");
    await page.waitForFunction(() => window.__hepAtlasExport?.last && !document.querySelector(".export-download")?.disabled);
    const [picture] = await Promise.all([page.waitForEvent("download"), page.locator(".export-download").click()]);
    const png = fs.readFileSync(await picture.path());
    assert.ok(png.readUInt32BE(16) >= 1200, `the picture is ${png.readUInt32BE(16)} wide`);
    assert.ok(png.length > 40000, `the picture is not blank (${png.length} bytes)`);
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check("the list, unknown addresses, and the old WIMP page is untouched", async () => {
    const { context, page } = await open("/atlas/view/plot");
    await page.locator(".pp-plots").waitFor();
    assert.deepEqual((await page.locator(".pp-plot").evaluateAll((l) => l.map((x) => x.dataset.plot))).sort(), Object.keys(PLOTS).sort());
    await page.goto(`${base}/atlas/view/plot/nonsense`);
    await page.getByRole("alert").waitFor();
    assert.match(await page.getByRole("alert").innerText(), /no plot called “nonsense”/);
    assert.ok(await page.locator(".pp-choices a").count() >= 10);
    await page.goto(`${base}/atlas/view/plot/neutrino-mixing/nonsense`);
    await page.getByRole("alert").waitFor();
    assert.equal(await page.locator(".pp-choices a").count(), PLOTS["neutrino-mixing"].panels.length);
    await page.goto(`${base}/atlas/view/plot/wimp-si`);
    await drawn(page);
    assert.equal(await page.locator(".pp-chart .ch-point").count(), 9);
    await page.locator(".pp-own a").click();
    await page.waitForFunction(() => location.pathname.endsWith("/view/limits/wimp-si"));
    await page.locator(".lm-figure svg").first().waitFor();
    assert.equal(await page.locator(".lm-probe, [class*='probe']").count() > 0, true, "the exercise is there");
    await context.close();
  });

  await check("failure: a blocked bundle says so with Retry, never an empty chart", async () => {
    const { context, page, state } = await open("/atlas/view/plot/neutrino-mixing", { block: /--dm2-32/ });
    await page.getByRole("alert").waitFor();
    assert.match(await page.getByRole("alert").innerText(), /could not be loaded/);
    assert.equal(await page.locator(".ch-svg").count(), 0);
    state.blocked = false;
    await page.getByRole("button", { name: "Retry" }).click();
    await drawn(page);
    await context.close();
  });

  // ---- the figure on a topic page (plots.md 4; correction 22) -----------------------
  // The published bundles as the server has them, not the drafts this file builds.
  const published = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, "static", "atlas", "generated", name), "utf8"));
  const publishedPanel = (plot, id) => {
    const head = published(`plots/${plot}.json`).panels.find((p) => p.id === id);
    return head.bundle ? published(head.bundle).panel : head;
  };
  const MIXING = "neutrino-mixing";
  const TOPICS = {
    "neutrino-physics": [MIXING, "theta13"], "neutrino-oscillations": [MIXING, "dm2-32"], "reactor-neutrinos": [MIXING, "theta13"],
    "solar-neutrinos": ["missing-solar-neutrinos", "boron"], "atmospheric-neutrinos": [MIXING, "theta23"],
    "neutrinoless-double-beta-decay": ["double-beta-decay", "main"], "neutrino-mass-direct": ["neutrino-mass", "direct"],
    cosmology: ["neutrino-mass", "cosmology"], cmb: ["neutrino-mass", "cosmology"], "nucleon-decay": ["proton-decay", "e-pi0"],
    "muon-precision-physics": ["muon-g-2", "value"], "precision-and-rare-processes": ["muon-g-2", "precision"],
    "higgs-physics": ["higgs-mass", "main"], "collider-physics": ["higgs-mass", "main"], "electroweak-physics": ["w-mass", "main"],
    "neutron-physics": ["neutron-lifetime", "main"], "top-physics": ["top-mass", "main"],
    "b-physics": ["bs-to-mumu", "main"], "cp-violation": ["cp-angle-beta", "main"],
    "rare-kaon-physics": ["rare-kaon-decays", "charged"], "flavor-physics": ["rare-kaon-decays", "neutral"],
    "charm-physics": ["charm-cp-violation", "difference"],
    "sterile-neutrinos": ["sterile-neutrinos", "electron"], qcd: ["strong-coupling", "main"], "axions-alps": ["axion-coupling", "main"],
    "lepton-flavor-violation": ["muon-to-e-gamma", "main"],
    "hadron-structure": ["proton-radius", "main"],
    "dark-matter": ["wimp-si", "main"], "direct-dark-matter-detection": ["wimp-si", "main"],
  };
  const fullPage = ([plot, panel]) => (plot === "wimp-si" ? "/atlas/view/limits/wimp-si"
    : `/atlas/view/plot/${plot}${panel === "main" ? "" : `/${panel}`}`);

  /** A page on the server's own bundles, with a count of the resize observers still watching
   * anything inside a topic figure: a chart thrown away but not destroyed keeps its own. */
  async function openAtlas(route, { size = "desktop", block = null } = {}) {
    const context = await browser.newContext({ viewport: SIZES[size], hasTouch: size === "phone" });
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    const errors = [];
    const fetched = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error" && !/ERR_FAILED/.test(message.text())) errors.push(message.text()); });
    page.on("request", (request) => { const at = request.url().split("/generated/")[1]; if (at && at.startsWith("plots/")) fetched.push(at); });
    await page.addInitScript(() => {
      const watching = new Set();
      const Native = window.ResizeObserver;
      window.ResizeObserver = class extends Native {
        observe(el) { this.target = el; watching.add(this); super.observe(el); }
        disconnect() { watching.delete(this); super.disconnect(); }
      };
      window.__figureObservers = () => [...watching].filter((o) => o.target.closest(".topic-figure")).length;
    });
    const state = { blocked: !!block };
    if (block) await page.route(block, (request) => (state.blocked ? request.abort() : request.continue()));
    await page.goto(base + route);
    return { context, page, errors, fetched, state };
  }
  const figureDrawn = (page) => page.locator("#detail-panel .topic-figure .ch-point").first().waitFor();
  /** Another record in the same page, as a link does it. */
  async function goTo(page, type, slug) {
    await page.evaluate((url) => { window.history.pushState(null, "", url); window.dispatchEvent(new PopStateEvent("popstate")); }, `/atlas/${type}/${slug}`);
    await page.locator(`#detail-panel[data-record="${type}:${slug}"]:not([aria-busy])`).waitFor();
  }

  await check("topic figure: every plotted topic opens with its plot under the card, the others are unchanged", async () => {
    const topics = Object.keys(published("atlas.json").topics).map((id) => id.split(":")[1]);
    assert.equal(topics.length, 49);
    assert.equal(Object.keys(TOPICS).length, 29);
    assert.deepEqual(Object.keys(TOPICS).filter((slug) => !topics.includes(slug)), []);
    const { context, page, errors, fetched } = await openAtlas("/atlas/topic/charm-physics");
    await page.locator("#detail-panel .record-card").waitFor();
    for (const slug of topics.filter((t) => !TOPICS[t])) {
      await goTo(page, "topic", slug);
      assert.equal(await page.locator(".topic-figure").count(), 0, `${slug}: no figure`);
    }
    assert.deepEqual(fetched, [], "a topic without a plot asks for nothing under plots/");
    for (const [slug, [plot, id]] of Object.entries(TOPICS)) {
      await goTo(page, "topic", slug);
      await figureDrawn(page);
      const panel = publishedPanel(plot, id);
      await page.waitForFunction((n) => document.querySelectorAll(".topic-figure .ch-point").length === n, panel.points.length);
      assert.equal(await page.locator(".topic-figure").count(), 1, slug);
      assert.equal(await page.evaluate(() => document.querySelector("#detail-panel > .topic-figure").previousElementSibling.className), "record-card", `${slug}: right under the card`);
      assert.equal(await page.locator(".topic-figure-lede").innerText(), panel.lede, slug);
      const name = await page.locator(".topic-figure-name").innerText();
      assert.ok(name.startsWith(panel.title) && (!panel.y.compact || name.includes(panel.y.label)), `${slug}: the quantity is named in full: ${name}`);
      assert.equal(await page.locator(".topic-figure-full").getAttribute("href"), fullPage([plot, id]), slug);
      assert.equal(await page.locator(".topic-figure-read").getAttribute("open"), null);
      assert.ok(await page.locator("#detail-panel").evaluate((el) => el.scrollWidth <= el.clientWidth), `${slug}: no sideways scroll`);
    }
    await page.locator(".topic-figure-full").click();
    await page.waitForFunction(() => location.pathname === "/atlas/view/limits/wimp-si");
    await goTo(page, "topic", "higgs-physics");
    await figureDrawn(page);
    await page.locator(".topic-figure-full").click();
    await page.waitForFunction(() => location.pathname === "/atlas/view/plot/higgs-mass");
    await page.locator(".pp-chart .ch-svg").waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check("topic figure: one live chart after ten topic changes, none after the panel closes", async () => {
    const { context, page, errors } = await openAtlas("/atlas/topic/neutrino-oscillations");
    await figureDrawn(page);
    const live = await page.evaluate(() => window.__figureObservers());
    assert.ok(live > 0, "the count sees a live chart");
    const ten = ["solar-neutrinos", "dark-matter", "charm-physics", "higgs-physics", "nucleon-decay",
      "axions-alps", "cosmology", "sterile-neutrinos", "w-boson", "atmospheric-neutrinos"].map((s) => (s === "w-boson" ? "electroweak-physics" : s));
    for (const slug of ten) await goTo(page, "topic", slug);
    await figureDrawn(page);
    assert.equal(await page.locator(".topic-figure .ch-svg").count(), 1);
    await page.waitForFunction((n) => window.__figureObservers() === n, live);
    await goTo(page, "experiment", "t2k");
    await page.waitForFunction(() => window.__figureObservers() === 0);
    await goTo(page, "topic", "higgs-physics");
    await figureDrawn(page);
    await page.locator("#close-detail").click();
    await page.waitForFunction(() => window.__figureObservers() === 0);
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check("topic figure: the year moves the figure, which stays where it is", async () => {
    const panel = publishedPanel("double-beta-decay", "main");
    const { context, page, errors } = await openAtlas("/atlas/topic/neutrinoless-double-beta-decay");
    await figureDrawn(page);
    const live = await page.evaluate(() => window.__figureObservers());
    const where = () => page.evaluate(() => {
      const figure = document.querySelector("#detail-panel > .topic-figure").getBoundingClientRect();
      const card = document.querySelector("#detail-panel > .record-card").getBoundingClientRect();
      return { top: figure.top - card.bottom, height: figure.height };
    });
    const before = await where();
    await page.locator(".topic-figure .ch-point").first().focus();
    await page.keyboard.press("Enter");
    const chosen = await page.locator(".topic-figure-detail").getAttribute("data-id");
    await page.locator(".topic-figure").evaluate((el) => { el.dataset.same = "yes"; });
    const chosenHeight = (await where()).height;
    await page.locator("#timeline-bar input[type=range]").first().fill("2013");
    const later = panel.points.filter((p) => Math.floor(p.year) > 2013).map((p) => p.id).sort();
    await page.waitForFunction((n) => document.querySelectorAll(".topic-figure .ch-point.is-faded").length === n, later.length);
    assert.equal(await page.locator(".topic-figure .ch-svg").count(), 1);
    assert.equal(await page.locator(".topic-figure").getAttribute("data-same"), "yes", "the same figure, not a new one");
    assert.equal(await page.locator(".topic-figure-detail").getAttribute("data-id"), chosen, "the chosen mark is kept");
    const after = await where();
    assert.ok(Math.abs(after.top - before.top) <= 2, `jumped from ${before.top} to ${after.top}`);
    assert.ok(Math.abs(after.height - chosenHeight) <= 2, `grew from ${chosenHeight} to ${after.height}`);
    await page.waitForFunction((n) => window.__figureObservers() === n, live);
    assert.deepEqual(errors, []);
    await context.close();
  });

  for (const [size, slug] of [["desktop", "higgs-physics"], ["phone", "neutrino-oscillations"]]) {
    await check(`topic figure, ${size}: a mark shows its paper's words, by pointer and keyboard`, async () => {
      const [plot, id] = TOPICS[slug];
      const panel = publishedPanel(plot, id);
      const { context, page, errors } = await openAtlas(`/atlas/topic/${slug}`, { size });
      await figureDrawn(page);
      const mark = page.locator(".topic-figure .ch-point").last();
      await mark.scrollIntoViewIfNeeded();
      await mark.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const box = await mark.locator(".ch-hit").boundingBox();
      const at = [box.x + box.width / 2, box.y + box.height / 2];
      if (size === "phone") await page.touchscreen.tap(...at);
      else await page.mouse.click(...at);
      const detail = page.locator(".topic-figure-detail");
      await detail.waitFor();
      const shows = async () => {
        const shownId = await detail.getAttribute("data-id");
        const point = panel.points.find((p) => p.id === shownId);
        const quote = await detail.locator(".quote-view").evaluate((el) => el.dataset.verbatim || el.querySelector(".quote-text").textContent.slice(1, -1));
        assert.equal(quote, point.quote);
        assert.ok((await detail.innerText()).includes(point.locator));
        assert.match(await detail.locator('a[href^="https://"]').first().getAttribute("href"), /^https:\/\//);
        return shownId;
      };
      await shows();
      assert.equal(await page.locator(".topic-figure .ch-tip").isVisible(), false, "the tip no longer covers the chart");
      // The keyboard: an arrow moves to another result, Enter shows it, Escape closes the words
      // and not the record.
      await page.locator(".topic-figure .ch-point[tabindex='0']").focus();
      await page.keyboard.press("Home");
      await page.keyboard.press("Enter");
      const first = await page.evaluate(() => document.activeElement.dataset.id);
      assert.equal(await shows(), first);
      await page.keyboard.press("Escape");
      assert.equal(await detail.isVisible(), false);
      assert.equal(await page.locator("#detail-panel .topic-figure").count(), 1, "the record is still open");
      if (size === "phone") {
        for (const target of [".topic-figure-full", ".topic-figure-read summary"]) assert.ok((await page.locator(target).boundingBox()).height >= 44, target);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scroll");
        assert.ok(await page.locator("#detail-panel").evaluate((el) => el.scrollWidth <= el.clientWidth), "none in the sheet");
      }
      assert.deepEqual(errors, []);
      await context.close();
    });
  }

  await check("topic figure: a blocked bundle says so with Retry; a plot the data has no bundle for is absent", async () => {
    const { context, page, state } = await openAtlas("/atlas/topic/higgs-physics", { block: "**/generated/plots/higgs-mass.json*" });
    await page.locator(".topic-figure", { hasText: "could not be loaded" }).waitFor();
    assert.equal(await page.locator(".topic-figure .ch-svg").count(), 0);
    assert.ok(await page.locator("#detail-panel details.panel-section").count() > 0, "the rest of the page is there");
    state.blocked = false;
    await page.getByRole("button", { name: "Retry" }).click();
    await figureDrawn(page);
    await context.close();
    const without = published("manifest.json");
    if (Array.isArray(without.bundles)) without.bundles = without.bundles.filter((name) => !name.startsWith("plots/"));
    else for (const name of Object.keys(without.bundles)) if (name.startsWith("plots/")) delete without.bundles[name];
    const bare = await openAtlas("/atlas/topic/charm-physics");
    await bare.page.route("**/atlas/generated/manifest.json", (request) => request.fulfill({ json: without }));
    await bare.page.goto(`${base}/atlas/topic/higgs-physics`);
    await bare.page.locator('#detail-panel[data-record="topic:higgs-physics"] .record-card').waitFor();
    await bare.page.waitForLoadState("networkidle");
    assert.equal(await bare.page.locator(".topic-figure").count(), 0);
    assert.deepEqual(bare.errors, []);
    await bare.context.close();
  });

  await check("experiment and result panels link to the plots they are on", async () => {
    const index = published("plots/index.json");
    const { context, page, errors } = await openAtlas("/atlas/experiment/super-kamiokande");
    const expected = (table, id) => [...new Set((index[table][id] || []).map((place) => place.split("/")[0]))];
    for (const [type, slug] of [["experiment", "super-kamiokande"], ["experiment", "cms"], ["result", Object.keys(index.results).find((id) => /admx/.test(id)).split(":")[1]]]) {
      await goTo(page, type, slug);
      const plots = expected(`${type}s`, `${type}:${slug}`);
      assert.ok(plots.length, `${slug} is on a plot`);
      const links = await page.locator('#detail-panel .beam-section-links a[href^="/atlas/view/plot"]').evaluateAll((l) => l.map((a) => a.getAttribute("href")));
      assert.equal(links.length, plots.length > 3 ? 4 : plots.length, `${slug}: ${links}`);
      plots.slice(0, 3).forEach((plot, i) => assert.ok(links[i].startsWith(`/atlas/view/plot/${plot}`), links[i]));
    }
    await page.locator('#detail-panel .beam-section-links a[href^="/atlas/view/plot"]').first().click();
    await page.locator(".pp-chart .ch-svg").waitFor();
    await goTo(page, "experiment", "t2k");
    assert.deepEqual(errors, []);
    await context.close();
  });

  const axePath = (process.env.NODE_PATH || "").split(":").map((dir) => path.join(dir, "axe-core", "axe.min.js")).find((file) => fs.existsSync(file));
  for (const theme of ["standard", "projector"]) {
    for (const size of ["desktop", "phone"]) {
      await check(`${theme} ${size}: axe finds nothing on a history, a plane and the list`, async () => {
        assert.ok(axePath, "axe-core 4.10 on NODE_PATH");
        const { context, page } = await open(null, { size });
        const found = [];
        for (const route of ["neutrino-mixing/theta23", "wimp-si", ""]) {
          await page.goto(`${base}/atlas/view/plot${route ? `/${route}` : ""}?theme=${theme}`);
          if (route) {
            await drawn(page);
            await page.locator(".pp-chart .ch-point[tabindex='0']").focus();
            await page.keyboard.press("Enter");
            await page.locator("#view-method summary").click();
          } else await page.locator(".pp-plots").waitFor();
          await page.addScriptTag({ content: fs.readFileSync(axePath, "utf8") }).catch(() => page.evaluate(fs.readFileSync(axePath, "utf8")));
          const violations = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] })).violations);
          found.push(...violations.map((v) => `${route}: ${v.id} ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`));
        }
        assert.deepEqual(found, []);
        await context.close();
      });
    }
  }

  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
})();
