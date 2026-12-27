// error-budget.js — /atlas/view/error-budget/<higgs-mass|w-mass|theta13|muon-g-2>: what the
// plus-or-minus of a published result is made of.  The numbers are the plot bundles' own
// values and models/error-budget.json; all the arithmetic is error-budget-model.js.
// The state is in the address: eb1 the result, eb2 the data factor, eb3 the systematic
// part in per cent, eb4=total for bars not split apart.

import * as state from '../state.js';
import { dataTable, h, s } from './chart.js';
import { bibtexText, citationText } from './plot-model.js';
import { routeHref, routePath, isPlainClick } from '../address.js';
import { quoteView } from '../tex.js';
import { buildCsv, accessDate, downloadFile, fileName } from '../research/files.js';
import {
  CSV_HEADER, DATA_RANGE, PARTS, PART_NAMES, UNIT_TEXT, barText, buildRows, canProject, citable, clampData,
  clampSyst, crossover, csvRows, curve, larger, budgetTables, grouped, number, project, publishedText, statShare,
} from './error-budget-model.js';

export const VIEW = 'error-budget';
let styles = null;
function ensureStyles() {
  styles ??= new Promise((resolve) => {
    const link = h('link', { rel: 'stylesheet', href: '/atlas/error-budget.css' });
    link.onload = () => resolve();
    link.onerror = () => { link.remove(); styles = null; resolve(); };
    document.head.append(link);
  });
  return styles;
}

const external = (url, text) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text);
const paperLinks = (paper) => [
  paper.paper?.arxiv ? external(`https://arxiv.org/abs/${paper.paper.arxiv}`, `arXiv:${paper.paper.arxiv}`) : null,
  paper.paper?.doi ? external(`https://doi.org/${paper.paper.doi}`, `doi:${paper.paper.doi}`) : null,
].filter(Boolean).flatMap((link, i) => (i ? [' · ', link] : [link]));

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const SHARE = (share) => `${Math.round(share * 100)}%`;
const factorText = (k) => number(k);

/** One mark of a part: a shape of its own, so that colour is not the only cue. */
function mark(type, x, y, r = 5) {
  const cls = `eb-mark eb-${type}`;
  if (type === 'stat') return s('circle', { class: cls, cx: x, cy: y, r });
  if (type === 'syst') return s('rect', { class: cls, x: x - r, y: y - r, width: 2 * r, height: 2 * r });
  if (type === 'theory') return s('path', { class: cls, d: `M${x} ${y - r - 1}L${x + r + 1} ${y + r}H${x - r - 1}Z` });
  if (type === 'other') return s('path', { class: cls, d: `M${x - r} ${y - r}L${x + r} ${y + r}M${x + r} ${y - r}L${x - r} ${y + r}` });
  return s('path', { class: cls, d: `M${x} ${y - r - 1}L${x + r + 1} ${y}L${x} ${y + r + 1}L${x - r - 1} ${y}Z` });
}
const swatch = (type, text) => {
  const svg = s('svg', { viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': 'true', class: 'eb-swatch' });
  svg.append(mark(type, 8, 8));
  return h('li', {}, [svg, text]);
};

/** A hatch or a dot pattern for each part's bar. */
function patterns(prefix) {
  const make = (type, child) => s('pattern', { id: `${prefix}-${type}`, width: 6, height: 6, patternUnits: 'userSpaceOnUse' }, child);
  return s('defs', {}, [
    make('syst', s('path', { class: 'eb-hatch eb-syst', d: 'M-1 1L1 -1M0 6L6 0M5 7L7 5' })),
    make('theory', s('circle', { class: 'eb-dot eb-theory', cx: 3, cy: 3, r: 1.6 })),
    make('other', s('path', { class: 'eb-hatch eb-other', d: 'M0 0L6 6M0 6L6 0' })),
  ]);
}

const svgBox = (cls, width, height, title, desc) => s('svg', {
  class: cls, viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': `${title}. ${desc}`,
}, [s('title', { text: title }), s('desc', { text: desc })]);

/** The chosen result's error bar, its parts set apart: one line each, around the value. */
function barsFigure(width, row, at, apart, changed) {
  const published = { ...row.parts, total: row.total };
  const now = at || published;
  const types = apart ? [...PARTS.filter((t) => now[t]), 'total'] : ['total'];
  const reach = Math.max(...types.flatMap((t) => [now[t], published[t]].filter(Boolean).flatMap((b) => [b.minus, b.plus]))) || 1;
  const rowH = 46;
  const height = types.length * rowH + 30;
  const mid = width / 2;
  const scale = (width / 2 - 14) / reach;
  const unit = UNIT_TEXT[row.unit];
  const named = (t) => (t === 'other' && row.otherName ? capital(row.otherName) : PART_NAMES[t]);
  const lines = types.map((t) => `${t === 'total' ? 'Total' : named(t)} ${barText(now[t])} ${unit}`);
  const svg = svgBox('eb-bars', width, height, 'The error bar of the chosen result, its parts apart', `${lines.join('; ')}.`);
  svg.append(patterns('ebb'), s('line', { class: 'eb-centre', x1: mid, x2: mid, y1: 4, y2: height - 22 }));
  types.forEach((type, i) => {
    const y = i * rowH + 4;
    const bar = now[type];
    svg.append(s('text', { x: 4, y: y + 14, class: 'eb-label', text: lines[i] }));
    const x = mid - bar.minus * scale;
    const w = Math.max(1.5, (bar.minus + bar.plus) * scale);
    svg.append(s('rect', { class: `eb-bar eb-${type}`, 'data-part': type, x, y: y + 20, width: w, height: 16,
      ...(['syst', 'theory', 'other'].includes(type) ? { style: `fill:url(#ebb-${type})` } : {}) }));
    const was = published[type];
    if (was && changed && (Math.abs(was.plus - bar.plus) > 1e-9 * was.plus || Math.abs(was.minus - bar.minus) > 1e-9 * was.minus)) {
      svg.append(s('rect', { class: 'eb-ghost', x: mid - was.minus * scale, y: y + 18, width: (was.minus + was.plus) * scale, height: 20 }));
    }
  });
  svg.append(s('text', { x: mid, y: height - 6, 'text-anchor': 'middle', class: 'eb-axis-text', text: `the value ${number(row.value) === '0' ? '' : grouped(row.value)} ${unit}` }));
  return svg;
}

const decades = (lo, hi) => {
  const out = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e += 1) out.push(10 ** e);
  return out;
};
const plain = (v) => (v >= 1 ? String(v) : v.toFixed(Math.round(-Math.log10(v))));

/** Total, statistical and the rest against the data factor, both axes logarithmic. */
function curveFigure(width, row, k, sys) {
  const points = curve(row, sys);
  const height = 262;
  const left = 56;
  const right = width - 8;
  const bottom = height - 38;
  const values = points.flatMap((p) => [p.stat, p.total, p.rest]).filter((v) => v > 0);
  const lo = 10 ** Math.floor(Math.log10(Math.min(...values)));
  const hi = 10 ** Math.ceil(Math.log10(Math.max(...values)));
  const x = (v) => left + (Math.log10(v / DATA_RANGE[0]) / Math.log10(DATA_RANGE[1] / DATA_RANGE[0])) * (right - left);
  const y = (v) => bottom - (Math.log10(Math.max(v, lo) / lo) / Math.log10(hi / lo)) * (bottom - 28);
  const now = project(row, k, sys);
  const unit = UNIT_TEXT[row.unit];
  const desc = `With ${factorText(k)} times the published data the total is ${barText(now.total)} ${unit}. The statistical part falls as one over the square root of the data; the other parts stay.`;
  const svg = svgBox('eb-curve', width, height, 'The uncertainty against the amount of data', desc);
  for (const tick of decades(lo, hi)) {
    svg.append(s('line', { class: 'eb-grid', x1: left, x2: right, y1: y(tick), y2: y(tick) }),
      s('text', { x: left - 4, y: y(tick) + 4, 'text-anchor': 'end', class: 'eb-axis-text', text: plain(tick) }));
  }
  for (const tick of [0.1, 1, 10, 100]) {
    svg.append(s('text', { x: x(tick), y: bottom + 16, 'text-anchor': tick === 100 ? 'end' : 'middle', class: 'eb-axis-text', text: `${tick}×` }));
  }
  svg.append(s('text', { x: (left + right) / 2, y: height - 4, 'text-anchor': 'middle', class: 'eb-axis-text', text: 'data, as a multiple of the published sample' }),
    s('text', { x: 4, y: 10, class: 'eb-axis-text', text: unit || 'size' }));
  for (const key of ['rest', 'stat', 'total']) {
    const line = points.filter((p) => p[key] > 0);
    if (line.length) svg.append(s('path', { class: `eb-line eb-line-${key}`, d: `M${line.map((p) => `${x(p.k).toFixed(1)} ${y(p[key]).toFixed(1)}`).join('L')}` }));
  }
  const cross = crossover(row, sys).factor;
  if (cross >= DATA_RANGE[0] && cross <= DATA_RANGE[1]) {
    svg.append(s('line', { class: 'eb-cross', x1: x(cross), x2: x(cross), y1: 28, y2: bottom }),
      s('text', { x: x(cross), y: 38, 'text-anchor': x(cross) > (left + right) / 2 ? 'end' : 'start', class: 'eb-axis-text', text: ' parts equal ' }));
  }
  const total = (now.total.plus + now.total.minus) / 2;
  svg.append(s('line', { class: 'eb-now', x1: x(k), x2: x(k), y1: 28, y2: bottom }), mark('total', x(k), y(total), 6));
  return svg;
}

/** Every result's parts against the date it was first public, size on a log axis. */
function historyFigure(width, rows, chosen, apart, choose) {
  const height = 314;
  const left = 56;
  const right = width - 10;
  const bottom = height - 26;
  const mean = (b) => (b.plus + b.minus) / 2;
  const items = rows.filter((r) => r.total || Object.keys(r.parts).length);
  const values = items.flatMap((r) => [r.total, ...(apart ? Object.values(r.parts) : [])].filter(Boolean).flatMap((b) => [b.plus, b.minus]));
  const lo = 10 ** Math.floor(Math.log10(Math.min(...values)));
  const hi = 10 ** Math.ceil(Math.log10(Math.max(...values)));
  const first = Math.floor(Math.min(...items.map((r) => r.year)));
  const last = Math.ceil(Math.max(...items.map((r) => r.year))) + 0.2;
  const x = (v) => left + ((v - first + 0.4) / (last - first + 0.6)) * (right - left);
  const y = (v) => bottom - (Math.log10(v / lo) / Math.log10(hi / lo)) * (bottom - 28);
  const unit = UNIT_TEXT[chosen.unit];
  const svg = svgBox('eb-history', width, height, 'Each result’s uncertainty by the year it was first public',
    `${items.length} results from ${first} to ${Math.floor(last)}, size on a logarithmic axis. The same numbers are in the table below.`);
  for (const tick of decades(lo, hi)) {
    svg.append(s('line', { class: 'eb-grid', x1: left, x2: right, y1: y(tick), y2: y(tick) }),
      s('text', { x: left - 4, y: y(tick) + 4, 'text-anchor': 'end', class: 'eb-axis-text', text: plain(tick) }));
  }
  const step = [1, 2, 5, 10, 20].find((n) => (last - first) / n <= (width < 560 ? 4 : 9)) || 20;
  for (let year = Math.ceil(first / step) * step; year <= last; year += step) {
    svg.append(s('text', { x: x(year), y: bottom + 18, 'text-anchor': 'middle', class: 'eb-axis-text', text: String(year) }));
  }
  svg.append(s('text', { x: 4, y: 10, class: 'eb-axis-text', text: unit ? `± ${unit}` : '±' }));
  // Results of one time are set a little apart.
  const placed = [];
  for (const row of items) {
    // Aside to the right, or to the left where the plot ends; else on its own year.
    const free = (v) => v >= left + 6 && v <= right && !placed.some((p) => Math.abs(p - v) < 6);
    const near = Array.from({ length: 40 }, (_, i) => x(row.year) + (i % 2 ? (i + 1) / 2 : -i / 2) * 6);
    const at = near.find(free) ?? x(row.year);
    placed.push(at);
    const group = s('g', { class: 'eb-result', 'data-key': row.key });
    group.append(s('title', { text: `${row.name}: ${publishedText(row)}` }));
    if (row.id === chosen.id) group.append(s('rect', { class: 'eb-chosen', x: at - 9, y: 20, width: 18, height: bottom - 20 }));
    const split = apart && canProject(row);
    if (split) {
      const sizes = PARTS.filter((t) => row.parts[t]).map((t) => [t, y(mean(row.parts[t]))]);
      group.append(s('line', { class: 'eb-join', x1: at, x2: at, y1: Math.min(...sizes.map((v) => v[1])), y2: Math.max(...sizes.map((v) => v[1])) }));
      for (const [type, height_] of sizes) {
        const bar = row.parts[type];
        if (bar.plus !== bar.minus) group.append(s('line', { class: `eb-whisker eb-${type}`, x1: at, x2: at, y1: y(bar.plus), y2: y(bar.minus) }));
        group.append(mark(type, at, height_, 4));
      }
    } else if (row.total) group.append(mark('total', at, y(mean(row.total)), 4));
    group.append(s('rect', { class: 'eb-hit', x: at - 4, y: 20, width: 8, height: bottom - 20 }));
    group.addEventListener('click', () => choose(row.key));
    svg.append(group);
  }
  return svg;
}

const KINDS = { stat: 'statistical', syst: 'systematic', external: 'a constant taken from elsewhere' };
const percent = (share) => (share < 0.001 ? 'under 0.1%' : `${share < 0.095 ? (100 * share).toFixed(1) : Math.round(100 * share)}%`);

/** One paper's own table: each line's ±, and its share of the total's square. */
function budgetBlock(budget) {
  const unit = UNIT_TEXT[budget.unit];
  const rows = budget.lines.map((line) => h('tr', {}, [
    h('th', { scope: 'row' }, [line.name,
      h('span', { class: 'eb-sub' }, line.size === undefined ? KINDS[line.group] : `the term itself: ${grouped(line.size).replace(/ /g, '\u00a0')}\u00a0${unit}`)]),
    h('td', { class: 'eb-pm' }, `± ${grouped(line.value)}`),
    h('td', { class: 'eb-share' }, [h('span', {}, percent(line.share)),
      h('span', { class: `eb-fill eb-fill-${line.group}`, style: `width:${(100 * line.share).toFixed(2)}%`, 'aria-hidden': 'true' })]),
  ]));
  const printed = h('details', { class: 'eb-quote' }, [
    h('summary', {}, 'The rows as the paper prints them'),
    h('ul', { class: 'eb-printed' }, [...budget.lines, { quote: budget.quote, locator: budget.locator }]
      .map((line) => h('li', {}, [h('code', {}, line.quote), h('span', { class: 'eb-sub' }, line.locator)]))),
  ]);
  return h('details', { class: 'eb-budget', id: `eb-budget-${budget.id}` }, [
    h('summary', {}, [h('strong', {}, budget.title), ` — total ± ${grouped(budget.total)} ${unit}`]),
    h('table', { class: 'eb-lines' }, [
      h('caption', {}, `${budget.title}: each line’s ± in ${unit}, and its share of the total ± squared`),
      h('thead', {}, h('tr', {}, ['Part', `± (${unit})`, 'Share'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, rows),
    ]),
    budget.note ? h('p', { class: 'eb-sub' }, budget.note) : null,
    printed,
    budget.paper ? h('p', {}, paperLinks(budget.paper)) : null,
  ].filter(Boolean));
}

export async function mount(ctx) {
  const { host, loader } = ctx;
  host.setTitle('What the plus-or-minus is made of');
  const loading = h('p', { class: 'loading-note', role: 'status' }, 'Loading…');
  host.body.replaceChildren(loading);
  let data;
  let bundles;
  let slug = String(ctx.arg || '').replace(/\/$/, '') || 'higgs-mass';
  try {
    [data] = await Promise.all([loader.getErrorBudget(), ensureStyles()]);
    if (Object.hasOwn(data.sets, slug)) bundles = await Promise.all(data.sets[slug].panels.map((panel) => loader.getPlot(data.sets[slug].plot, panel)));
  } catch (error) {
    if (!loading.isConnected) return null;
    host.fail(`The uncertainties could not be loaded: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }
  if (!loading.isConnected) return null;
  const setLink = (key, text, attrs = {}) => {
    const route = { type: 'view', slug: `${VIEW}/${key}` };
    const link = h('a', { href: routeHref(route), ...attrs }, text);
    link.addEventListener('click', (event) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      ctx.navigate({ entity: route });
    });
    return link;
  };
  if (!bundles) {
    host.fail(`There is no error budget called “${slug}”.`);
    host.body.append(h('ul', {}, Object.entries(data.sets).map(([key, set]) => h('li', {}, setLink(key, set.title)))));
    return null;
  }
  const set = data.sets[slug];
  const rows = buildRows(set, bundles, data);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const defaultKey = set.default.replace('#', '.');
  host.setSubtitle(set.title);

  const saved = state.get().errorBudget || {};
  let key = byKey.has(saved.result) ? saved.result : defaultKey;
  let k = clampData(saved.data ? Number(saved.data) : 1);
  let sys = clampSyst(saved.syst ? Number(saved.syst) / 100 : 1);
  let apart = saved.view !== 'total';

  // ------------------------------------------------------------------ controls
  const select = h('select', { id: 'eb-result' }, [
    ['Parts given', rows.filter(canProject)], ['Only a total given', rows.filter((r) => !canProject(r))],
  ].filter(([, list]) => list.length).map(([label, list]) => h('optgroup', { label },
    list.map((r) => h('option', { value: r.key }, `${r.short}${r.which ? `: ${r.which}` : ''}`)))));
  const dataInput = h('input', { type: 'range', id: 'eb-data', min: '-1', max: '2', step: '0.05', 'aria-describedby': 'eb-assumes' });
  const dataOut = h('output', { for: 'eb-data', id: 'eb-data-value' });
  const systInput = h('input', { type: 'range', id: 'eb-syst', min: '0', max: '150', step: '5' });
  const systOut = h('output', { for: 'eb-syst', id: 'eb-syst-value' });
  const apartInput = h('input', { type: 'checkbox', id: 'eb-apart' });
  const reset = h('button', { type: 'button', class: 'text-btn', id: 'eb-reset' }, 'Published case');
  const controls = h('div', { class: 'eb-controls' }, [
    h('p', {}, [h('label', { for: 'eb-result' }, 'Result'), select]),
    h('p', {}, [h('label', { for: 'eb-data' }, 'Amount of data'), dataInput, dataOut,
      h('span', { class: 'eb-sub', id: 'eb-assumes' }, 'Assumes only the statistical part changes, as 1/\u2060√data; every other part stays fixed. Real systematic parts often shrink too.')]),
    h('p', {}, [h('label', { for: 'eb-syst' }, 'Systematic part'), systInput, systOut]),
    h('p', { class: 'eb-check' }, [h('label', {}, [apartInput, ' Error bars apart']), reset]),
  ]);

  const chosenBox = h('section', { class: 'eb-block', id: 'eb-chosen' });
  const barsBox = h('div', { class: 'eb-figure', id: 'eb-bars-box' });
  const curveBox = h('div', { class: 'eb-figure', id: 'eb-curve-box' });
  const historyBox = h('div', { class: 'eb-figure', id: 'eb-history-box' });
  const outputs = h('dl', { class: 'eb-outputs', id: 'eb-outputs', 'aria-live': 'polite' });
  const badge = h('p', { class: 'eb-badge', id: 'eb-badge' }, 'Projection by a simple rule, not a measurement');
  const legend = h('ul', { class: 'eb-legend' });
  const curveSection = h('section', { class: 'eb-block' }, [
    h('h3', {}, 'What more data would do'), curveBox,
    h('ul', { class: 'eb-legend' }, ['Total: solid line', 'Statistical: long dashes', 'All other parts: dots'].map((t, i) => h('li', {}, [
      h('span', { class: `eb-key eb-key-${['total', 'stat', 'rest'][i]}`, 'aria-hidden': 'true' }), t]))),
  ]);

  const copyBox = h('div', {});
  const action = (id, text, run) => {
    const button = h('button', { type: 'button', class: 'text-btn', id }, text);
    button.addEventListener('click', run);
    return button;
  };
  const tables = budgetTables(data, slug, bundles);
  const blocks = new Map(tables.map((b) => [b.id, budgetBlock(b)]));
  const predictions = tables.filter((b) => b.lines.every((l) => l.group === 'term'));
  if (predictions.length) blocks.get(predictions[0].id).open = true;
  const group = (title, lede, list) => (list.length ? [h('h3', {}, title), h('p', {}, lede), ...list.map((b) => blocks.get(b.id))] : []);
  const budgetSection = tables.length ? h('section', { class: 'eb-block', id: 'eb-budgets' }, [
    ...group('Line by line: the experiment’s own tables',
      'Each paper lists what its ± is made of. The lines add as squares, so the biggest few make up almost all of it.',
      tables.filter((b) => !predictions.includes(b))),
    ...group('The prediction has a ± too',
      'The predicted value is a sum of four terms. The largest term is not the least certain one.', predictions),
  ]) : null;
  const openBudget = () => {
    const own = tables.find((b) => b.record === byKey.get(key).id.split('#')[0]);
    if (own) blocks.get(own.id).open = true;
  };
  const link = () => window.location.origin + routePath({ type: 'view', slug: `${VIEW}/${slug}` }) + window.location.search;
  const version = bundles[0].version;
  const cited = () => citable(`What the plus-or-minus is made of: ${set.title}`, version, rows, tables);
  const csv = () => buildCsv({
    preamble: [
      `HEP Atlas: what the plus-or-minus is made of, ${set.title}`,
      `Link: ${link()}`,
      `Data version: ${version}`,
      `Accessed: ${accessDate()}`,
      `Inputs: result ${byKey.get(key).id}; data ${factorText(k)} times the published sample; systematic part ${Math.round(sys * 100)}% of the published one`,
      'Rule for "worked out": total = sqrt(stat^2/k + (s*syst)^2 + theory^2 + other^2), each side apart. A projection, not a measurement.',
      'Totals marked quadrature were added by HEP Atlas; the parts and the printed totals are the papers’ own.',
    ],
    header: CSV_HEADER,
    rows: csvRows(rows, byKey.get(key), Number(k.toPrecision(3)), sys, tables),
  });
  const actions = h('div', { class: 'eb-actions' }, [
    action('eb-csv', 'Download the numbers (CSV)', () => downloadFile(fileName(['error-budget', slug], 'csv'), csv(), 'text/csv')),
    action('eb-cite', 'Copy citation', async () => {
      const text = citationText(cited(), { link: link(), accessed: accessDate() });
      try {
        await navigator.clipboard.writeText(text);
        copyBox.replaceChildren(h('p', {}, 'Citation copied.'));
        host.announce('Citation copied.');
      } catch (error) {
        const area = h('textarea', { readonly: true, rows: 5, class: 'eb-citation', 'aria-label': 'Citation' }, text);
        copyBox.replaceChildren(h('p', {}, 'Copying was not allowed here. The citation is selected below.'), area);
        area.select();
      }
    }),
    action('eb-bib', 'Download BibTeX', () => downloadFile(fileName(['error-budget', slug], 'bib'), bibtexText(cited()), 'application/x-bibtex')),
  ]);

  const cell = (bar) => (bar ? barText(bar).replace('± ', '±\u00a0') : '');
  const otherNames = new Set(rows.filter((r) => r.parts.other).map((r) => r.otherName));
  const table = dataTable({
    className: 'eb-table',
    caption: `${set.title}: what each published uncertainty is made of${set.unit ? `, in ${UNIT_TEXT[set.unit]}` : ''}`,
    columns: [
      { label: 'Result', header: true, cell: (r) => [h('span', {}, r.name), r.which ? h('span', { class: 'eb-sub' }, r.which) : null, h('span', { class: 'eb-sub' }, [r.date, r.superseded ? ' · replaced later' : ''].join(''))] },
      { label: 'Statistical', cell: (r) => cell(r.parts.stat) || '—' },
      { label: 'Systematic', cell: (r) => cell(r.parts.syst) || '—' },
      ...(rows.some((r) => r.parts.theory) ? [{ label: 'Theory or modelling', cell: (r) => cell(r.parts.theory) || '—' }] : []),
      ...(rows.some((r) => r.parts.other) ? [{ label: otherNames.size === 1 && !otherNames.has('') ? capital([...otherNames][0]) : 'Other', cell: (r) => cell(r.parts.other) || '—' }] : []),
      { label: 'Total', cell: (r) => (r.total ? [cell(r.total), r.totalFrom === 'quadrature' ? h('span', { class: 'eb-sub' }, 'added in quadrature') : null] : 'none given') },
      { label: 'Larger part', cell: (r) => (canProject(r) ? { stat: 'statistical', rest: 'the rest', equal: 'equal' }[larger(r.parts)] : r.remark ? `in words only: ${r.remark.name}` : 'no statistical and systematic split in the paper read') },
      { label: 'Paper', cell: (r) => paperLinks(r.paper) },
    ],
    rows,
    rowId: (r) => r.key,
  });

  const root = h('div', { class: 'eb' }, [
    h('p', { class: 'eb-lede' }, 'A published ± has parts. The statistical part shrinks as more data are taken; the systematic part comes from the detector and the method, and does not by itself. Add data and see which result would gain.'),
    h('nav', { class: 'eb-sets', 'aria-label': 'Quantity' }, h('ul', {}, Object.entries(data.sets).sort((a, b) => a[1].order - b[1].order).map(([other, o]) => h('li', {}, setLink(other, o.short, other === slug ? { 'aria-current': 'page' } : {}))))),
    set.note ? h('p', { class: 'eb-sub', id: 'eb-units' }, set.note) : null,
    controls, badge, chosenBox,
    curveSection,
    budgetSection,
    h('section', { class: 'eb-block' }, [h('h3', {}, 'Year by year: which part was larger?'), historyBox, legend,
      h('p', { class: 'eb-sub' }, 'Click a mark to choose that result (or use the list above). Marks that would cover each other are moved sideways, so a mark can stand off its date; the table has the dates.')]),
    actions, copyBox,
    h('section', { class: 'eb-block eb-numbers' }, [h('h3', {}, 'The numbers'), table]),
    h('section', { class: 'eb-block' }, [h('h3', {}, 'What this leaves out'), h('ul', {}, [
      'Systematic uncertainties often shrink too when there is more data, because calibration and background samples grow. Here they stay fixed unless you move the second slider.',
      'Parts are treated as independent and added in quadrature. Where the paper’s parts are correlated, or its total comes from a likelihood fit, the sum differs from the printed total by rounding and more.',
      'A new run also changes the detector, the collision energy and pile-up. Real projections simulate all of it.',
      'Theory, modelling and parton-distribution parts are held fixed, although new data can constrain them.',
      'Each result is taken alone: results that reuse the same data are not independent.',
    ].map((t) => h('li', {}, t)))]),
  ]);
  host.body.replaceChildren(root);

  host.method.append(
    h('p', {}, 'total = √( stat² / k + (s · syst)² + theory² + other² )'),
    h('p', {}, 'In words: independent parts add as the squares of their sizes. k is the data as a multiple of the published sample, and only the statistical part falls as 1/√k (it comes from counting events). s scales the part the paper calls systematic, which for many results includes modelling. Each side of an asymmetric bar is worked out on its own.'),
    h('p', {}, ['The rule for combining uncertainties is set out in the Particle Data Group’s review of statistics, ', external('https://pdg.lbl.gov/2024/reviews/rpp2024-rev-statistics.pdf', 'PDG, Statistics (2024)'), '.']),
  );

  // ------------------------------------------------------------------ drawing
  const widthOf = () => Math.max(280, Math.min(900, Math.floor(root.clientWidth || 700)));
  const save = () => {
    const view = {};
    if (key !== defaultKey) view.result = key;
    if (Math.abs(k - 1) > 1e-9) view.data = String(Number(k.toFixed(3)));
    if (Math.round(sys * 100) !== 100) view.syst = String(Math.round(sys * 100));
    if (!apart) view.view = 'total';
    state.patchQuietly({ errorBudget: Object.keys(view).length ? view : null });
  };
  const choose = (next) => { key = next; draw(); openBudget(); save(); host.announce(`${byKey.get(key).name}: ${publishedText(byKey.get(key))}`); };

  function chosenWords(row, at) {
    const unit = UNIT_TEXT[row.unit];
    const sources = [];
    sources.push(h('p', { class: 'eb-number', id: 'eb-published' }, publishedText(row)));
    let reading;
    if (!canProject(row)) {
      reading = row.total ? `The whole ${barText(row.total)} ${unit} is one bar: ${row.remark ? 'the paper prints no parts that could be scaled, but says something in words (below).' : 'the paper read gives no split into statistical and systematic parts, so nothing here can say what more data would do.'}`
        : 'The paper read gives no uncertainty for this number.';
    } else {
      const which = larger(row.parts);
      reading = `How to read it: the word in brackets says what each ± is. ${{ stat: 'Here the statistical part is the larger one, so more data would help most.', rest: 'Here the parts that are not statistical are the larger ones, so a better calibration or theory is needed more than data.', equal: 'Here the statistical part and the rest are about equal.' }[which]}${row.totalFrom === 'quadrature' ? ' The total is added in quadrature by HEP Atlas.' : ` The paper prints the total ${barText(row.total)} itself; its parts added in quadrature give ${barText(at1(row).total)}.`}`;
    }
    const quote = (label, text, locator) => h('details', { class: 'eb-quote' }, [h('summary', {}, label), quoteView(text), h('p', { class: 'eb-sub' }, locator)]);
    return [
      h('h3', {}, row.which ? `${row.name}: ${row.which}` : row.name),
      ...sources,
      h('p', { id: 'eb-reading' }, reading),
      quote('What the paper says', row.point.quote, row.point.locator),
      row.splitFrom === 'budget' ? quote('Where the paper prints the parts', row.split.quote, row.split.locator) : null,
      row.splitFrom === 'budget' && row.split.note ? h('p', { class: 'eb-sub', id: 'eb-note' }, row.split.note) : null,
      row.remark ? h('div', { id: 'eb-remark' }, [
        h('p', {}, [h('strong', {}, 'What the paper says of its total: '), row.remark.name]),
        quote('In the paper’s words', row.remark.quote, row.remark.locator),
      ]) : null,
      row.named ? h('div', { id: 'eb-named' }, [
        h('p', {}, [h('strong', {}, 'Largest systematic source the paper names: '), row.named.name]),
        quote('In the paper’s words', row.named.quote, row.named.locator),
      ]) : null,
      h('p', {}, paperLinks(row.paper)),
    ].filter(Boolean);
  }
  const at1 = (row) => project(row, 1, 1);

  function draw() {
    const row = byKey.get(key);
    const at = project(row, k, sys);
    const width = widthOf();
    select.value = key;
    dataInput.value = String(Math.log10(k));
    systInput.value = String(Math.round(sys * 100));
    apartInput.checked = apart;
    dataOut.textContent = `${factorText(k)} × the published data`;
    systOut.textContent = `${Math.round(sys * 100)}% of published`;
    dataInput.setAttribute('aria-valuetext', dataOut.textContent);
    systInput.setAttribute('aria-valuetext', systOut.textContent);
    dataInput.disabled = !at;
    systInput.disabled = !at || !row.parts.syst;
    badge.hidden = !at || (Math.abs(k - 1) < 1e-9 && Math.round(sys * 100) === 100);
    const open = [...chosenBox.querySelectorAll('details[open] summary')].map((n) => n.textContent);
    chosenBox.replaceChildren(...chosenWords(row, at), barsBox, outputs);
    for (const summary of chosenBox.querySelectorAll('summary')) if (open.includes(summary.textContent)) summary.parentElement.open = true;
    barsBox.replaceChildren(...(row.total ? [barsFigure(width, row, at, apart, !badge.hidden)] : []));
    outputs.replaceChildren();
    if (at) {
      const unit = UNIT_TEXT[row.unit];
      const cross = crossover(row, sys);
      const entries = [
        ['Statistical', `${barText(at.stat)} ${unit}`, 'eb-out-stat'],
        ['All other parts', `${barText(cross.floor)} ${unit}`, 'eb-out-floor'],
        ['Total, added in quadrature', `${barText(at.total)} ${unit}`, 'eb-out-total'],
        ['Statistical share of the variance', SHARE(statShare(at)), 'eb-out-share'],
        ['Data at which the statistical part equals the rest', Number.isFinite(cross.factor) ? `${factorText(cross.factor)} × published` : 'never: nothing else is left', 'eb-out-cross'],
        ['Floor, if only the statistical part shrinks', `${barText(cross.floor)} ${unit}`, 'eb-out-limit'],
      ];
      outputs.append(...entries.map(([name, value, id]) => h('div', {}, [h('dt', {}, name), h('dd', { id }, value)])));
    }
    curveSection.hidden = !at;
    curveBox.replaceChildren(...(at ? [curveFigure(width, row, k, sys)] : []));
    historyBox.replaceChildren(historyFigure(width, rows, row, apart, choose));
    const used = new Set(rows.flatMap((r) => Object.keys(r.parts)));
    // Where the set's "other" parts all have the paper's own name, the key says it.
    const others = new Set(rows.filter((r) => r.parts.other).map((r) => r.otherName));
    const keyName = (t) => (t === 'other' && others.size === 1 && !others.has('') ? capital([...others][0]) : PART_NAMES[t]);
    legend.replaceChildren(...(apart ? PARTS.filter((t) => used.has(t)).map((t) => swatch(t, keyName(t))) : []),
      swatch('total', apart ? 'Only a total: no parts printed' : 'Total'));
    for (const tr of table.querySelectorAll('tr[data-id]')) tr.classList.toggle('is-chosen', tr.dataset.id === key);
  }

  select.addEventListener('change', () => choose(select.value));
  dataInput.addEventListener('input', () => { k = clampData(Number((10 ** Number(dataInput.value)).toPrecision(3))); draw(); save(); });
  systInput.addEventListener('input', () => { sys = clampSyst(Number(systInput.value) / 100); draw(); save(); });
  apartInput.addEventListener('change', () => { apart = apartInput.checked; draw(); save(); });
  reset.addEventListener('click', () => { key = defaultKey; k = 1; sys = 1; apart = true; draw(); save(); host.announce('The published case.'); });
  draw();
  openBudget();

  let drawn = widthOf();
  const observer = new ResizeObserver(() => { if (widthOf() !== drawn) { drawn = widthOf(); draw(); } });
  observer.observe(root);

  host.setExporter(() => ({
    figures: [...root.querySelectorAll('.eb-bars, .eb-curve, .eb-history')].filter((svg) => !svg.closest('[hidden]')),
    layout: 'column',
    notes: [
      `${byKey.get(key).name}: ${publishedText(byKey.get(key))}. Data ${factorText(k)} times published, systematic part ${Math.round(sys * 100)}%.`,
      'Marks: circle statistical, square systematic, triangle theory, cross other, diamond total.',
      `Every value is cited at ${link()}`,
    ],
  }));

  return { destroy() { observer.disconnect(); } };
}
