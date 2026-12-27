// count-to-rate.js — /atlas/view/count-to-rate: from a handful of events to a branching ratio.
// The visitor sets the events seen, the background, the single event sensitivity, the method and
// the confidence level; the page shows the limit or the value they give beside the published one.
// The arithmetic is count-to-rate-model.js's; every number is in models/count-to-rate.json (A59).
// SVG and HTML only.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import { filledBundle } from './plot-model.js';
import {
  METHODS, METHOD_NAMES, addressOf, caseOf, caseSigma, compute, defaults, downloadRows, inputsFrom, likelihoodCurve,
  devianceLevel, plotRows, publishedText, resultText, tenTo, exponentFor, warnings,
} from './count-to-rate-model.js';

const CSS_HREF = '/atlas/count-to-rate.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const W = 340; const LEFT = 14; const RIGHT = 326;
const CSV_HEADER = ['what', 'name', 'value', 'unit', 'source', 'paper', 'where', 'quote'];
const SES_MIN = 1e-12; const SES_MAX = 1e-8;

function element(ns, tag, attrs, children) {
  const el = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined && value !== false) el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) if (child != null && child !== false) el.append(child);
  return el;
}
const h = (tag, attrs = {}, children = []) => element(null, tag, attrs, children);
const s = (tag, attrs = {}, children = []) => element(SVG_NS, tag, attrs, children);

function styles() {
  if (document.querySelector(`link[href="${CSS_HREF}"]`)) return Promise.resolve();
  return new Promise((resolve) => {
    const link = h('link', { rel: 'stylesheet', href: CSS_HREF });
    link.onload = () => resolve();
    link.onerror = () => { link.remove(); resolve(); };
    document.head.append(link);
  });
}

const num = (x, figures = 3) => String(Number(x.toPrecision(figures)));
const percent = (cl) => `${num(100 * cl, 4)}%`;
const events = (x) => x.toFixed(x < 10 ? 2 : 1);
const decayText = (ascii) => ascii.replace('K+', 'K\u207a').replace('KL', 'K\u029f').replace('->', '\u2192')
  .replace('pi+', '\u03c0\u207a').replace('pi0', '\u03c0\u2070').replace('nu nubar', '\u03bd\u03bd\u0304');
const toStep = (ses) => Math.round((1000 * Math.log(ses / SES_MIN)) / Math.log(SES_MAX / SES_MIN));
const fromStep = (n) => Number((SES_MIN * (SES_MAX / SES_MIN) ** (n / 1000)).toPrecision(3));
/** The full address of a set of inputs, before the keys at their defaults are dropped. */
const allKeys = (i) => ({ cr1: i.case, cr2: String(i.observed), cr3: `${i.background},${i.sigma}`, cr4: String(i.ses), cr5: `${i.method},${i.cl}` });

/** Round steps across 0..max. */
function linearTicks(max, about = 4) {
  const raw = max / about;
  const base = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * base).find((m) => m >= raw);
  return Array.from({ length: Math.floor(max / step + 1e-9) + 1 }, (_, i) => Number((i * step).toPrecision(6)));
}

/** Where the starting background uncertainties come from, in the papers' own numbers. */
function sigmaNote(data) {
  const each = data.cases.map((c) => {
    const f = c.facts;
    const printed = f.background_up ? `+${f.background_up.as_written} \u2212${f.background_down.as_written}`
      : `\u00b1${f.background_stat.as_written} (stat) and +${f.background_syst_up.as_written} \u2212${f.background_syst_down.as_written} (syst), added in quadrature,`;
    return `${c.short}\u2019s ${printed} becomes ${num(caseSigma(c))}`;
  });
  return `Its width starts as the mean of the two sides: ${each.join('; ')}.`;
}

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail('There is no such page. \u201cFrom events to a branching ratio\u201d is at /atlas/view/count-to-rate.');
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getCountToRate(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  let view = ctx.countRate ?? null;
  let address = JSON.stringify(view);
  let now = inputsFrom(data, view || {});
  let out = null;
  let timer = 0;
  let addressTimer = 0;
  let destroyed = false;
  let committed = null; // the box just committed
  let plotBundle = null;
  let plotWanted = null;

  host.setTitle('From a handful of events to a branching ratio');
  host.setSubtitle(h('span', { class: 'cr-badge', id: 'cr-badge' }, 'A simpler sum than the papers\u2019: one total count'));

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn cr-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };

  // ------------------------------------------------------------------ controls
  const caseSelect = h('select', { id: 'cr-case' }, data.cases.map((c) => h('option', { value: c.id }, `${c.name}: ${decayText(c.decay)}`)));
  const limits = data.controls;
  const numberBox = (id, key, step, label) => h('input', {
    type: 'number', id, min: limits[key].min, max: limits[key].max, step, inputmode: 'decimal', 'aria-label': label,
  });
  const obsRange = h('input', { type: 'range', id: 'cr-observed', min: limits.observed.min, max: limits.observed.max, step: 1 });
  const obsBox = numberBox('cr-observed-box', 'observed', 1, 'Events seen, typed');
  const bBox = numberBox('cr-background', 'background', 'any');
  const sigmaBox = numberBox('cr-sigma', 'background_sigma', 'any');
  const sesRange = h('input', { type: 'range', id: 'cr-ses', min: 0, max: 1000, step: 1 });
  const sesBox = h('input', { type: 'number', id: 'cr-ses-box', step: 'any', min: SES_MIN, max: SES_MAX, inputmode: 'decimal', 'aria-label': 'Single event sensitivity, typed, as a branching ratio per event' });
  const methodSelect = h('select', { id: 'cr-method' }, METHODS.map((m) => h('option', { value: m }, METHOD_NAMES[m])));
  const clBox = h('input', { type: 'number', id: 'cr-cl', min: 100 * limits.cl.min, max: 100 * limits.cl.max, step: 'any', inputmode: 'decimal' });
  const obsOut = h('output', { class: 'cr-num', for: 'cr-observed' });
  const sesOut = h('output', { class: 'cr-num', for: 'cr-ses' });
  const labelled = (label, input, more) => h('div', { class: 'cr-control' }, [h('label', { for: input.id }, label), h('div', { class: 'cr-row' }, [input, ...[].concat(more ?? [])])]);

  const typed = (box) => (box.value.trim() === '' ? NaN : Number(box.value));
  caseSelect.addEventListener('change', () => change(defaults(data, caseSelect.value), true));
  obsRange.addEventListener('input', () => change({ observed: Number(obsRange.value) }));
  obsBox.addEventListener('change', () => change({ observed: typed(obsBox) }, true, obsBox));
  bBox.addEventListener('change', () => change({ background: typed(bBox) }, true, bBox));
  sigmaBox.addEventListener('change', () => change({ sigma: typed(sigmaBox) }, true, sigmaBox));
  sesRange.addEventListener('input', () => change({ ses: fromStep(Number(sesRange.value)) }));
  sesBox.addEventListener('change', () => change({ ses: typed(sesBox) }, true, sesBox));
  methodSelect.addEventListener('change', () => change({ method: methodSelect.value }, true));
  clBox.addEventListener('change', () => change({ cl: typed(clBox) / 100 }, true, clBox));
  const reset = button('cr-reset', 'Published case', () => change(defaults(data, now.case), true));

  const controls = h('fieldset', { class: 'cr-controls' }, [
    h('legend', {}, 'Your experiment'),
    labelled('Start from', caseSelect),
    labelled('Events seen', obsRange, [obsBox, obsOut]),
    h('div', { class: 'cr-pair' }, [labelled('Expected background (events)', bBox), labelled('Its uncertainty (events)', sigmaBox)]),
    labelled('Single event sensitivity: the branching ratio one event stands for', sesRange, [sesBox, sesOut]),
    labelled('Method', methodSelect),
    h('div', { class: 'cr-pair' }, [labelled('Confidence level (%)', clBox), reset]),
  ]);

  // ------------------------------------------------------------------ the headline
  const decayLine = h('p', { class: 'cr-decay' });
  const big = h('p', { class: 'cr-big', id: 'cr-result' });
  const published = h('p', { id: 'cr-published' });
  const simpler = h('p', { class: 'cr-warn', id: 'cr-simpler' });
  const cautions = h('div', { id: 'cr-cautions' });
  const headline = h('section', { class: 'cr-headline', 'aria-label': 'The result' }, [decayLine, big, simpler, published, cautions]);

  // ------------------------------------------------------------------ figures
  const figure = (id, height) => {
    const title = s('title', { id: `cr-t-${id}` });
    const desc = s('desc', { id: `cr-d-${id}` });
    const svg = s('svg', { class: 'cr-svg', id: `cr-svg-${id}`, viewBox: `0 0 ${W} ${height}`, role: 'img', 'aria-labelledby': `cr-t-${id} cr-d-${id}`, 'data-export-figure': '' });
    return { svg, title, desc, height };
  };
  const intervals = figure('intervals', 196);
  const curve = figure('curve', 200);
  const plot = figure('plot', 240);
  const caption = (fig, words, more) => h('figure', { class: 'cr-figure' }, [h('figcaption', {}, words), fig.svg, more]);
  const text = (x, y, words, cls = '', anchor = 'start') => s('text', { x, y, class: cls, 'text-anchor': anchor }, words);
  const line = (x1, y1, x2, y2, cls) => s('line', { x1: x1.toFixed(2), y1: y1.toFixed(2), x2: x2.toFixed(2), y2: y2.toFixed(2), class: cls });

  function drawIntervals() {
    const methods = METHODS.map((m) => out.methods[m]);
    const max = 1.08 * Math.max(...methods.map((r) => r.events.hi), now.observed, 1);
    const x = (v) => LEFT + ((RIGHT - LEFT) * v) / max;
    const e = exponentFor(now.ses);
    const parts = [intervals.title, intervals.desc];
    methods.forEach((r, i) => {
      const y = 26 + i * 40;
      const mine = r.method === now.method;
      parts.push(text(LEFT, y - 9, `${METHOD_NAMES[r.method]}${mine ? ' (chosen)' : ''}`, mine ? 'cr-strong' : ''));
      parts.push(line(x(r.events.lo), y, x(r.events.hi), y, mine ? 'cr-bar cr-mine' : 'cr-bar'));
      parts.push(line(x(r.events.hi), y - 6, x(r.events.hi), y + 6, mine ? 'cr-bar cr-mine' : 'cr-bar'));
      if (r.kind === 'measurement') {
        parts.push(line(x(r.events.lo), y - 6, x(r.events.lo), y + 6, mine ? 'cr-bar cr-mine' : 'cr-bar'));
        parts.push(s('circle', { cx: x(r.value / now.ses).toFixed(2), cy: y, r: 4.5, class: mine ? 'cr-dot cr-mine' : 'cr-dot' }));
      } else {
        // A limit: an arrow from the ceiling down to zero.
        parts.push(s('path', { class: mine ? 'cr-bar cr-mine' : 'cr-bar', d: `M ${x(0) + 7} ${y - 5} L ${x(0)} ${y} L ${x(0) + 7} ${y + 5}` }));
      }
    });
    parts.push(line(LEFT, 140, RIGHT, 140, 'cr-axis'));
    for (const v of linearTicks(max)) {
      parts.push(line(x(v), 140, x(v), 145, 'cr-axis'), text(x(v), 158, String(v), 'cr-small', 'middle'),
        text(x(v), 176, num((v * now.ses) / 10 ** e), 'cr-small', 'middle'));
    }
    parts.push(text(RIGHT, 134, 'signal events (upper numbers)', 'cr-small', 'end'), text(RIGHT, 192, `branching ratio, ${tenTo(e)} (lower numbers)`, 'cr-small', 'end'));
    intervals.title.textContent = 'The interval each method gives, in signal events and in branching ratio';
    intervals.desc.textContent = methods.map((r) => `${METHOD_NAMES[r.method]}: ${resultText(r, now.ses)}, ${events(r.events.lo)} to ${events(r.events.hi)} signal events.`).join(' ');
    intervals.svg.replaceChildren(...parts);
  }

  function drawCurve() {
    const points = likelihoodCurve(now);
    const level = devianceLevel(now.cl);
    const top = Math.max(2 * level, 4);
    const end = points[points.length - 1].events;
    const x = (v) => 34 + ((RIGHT - 34) * v) / end;
    const y = (d) => 160 - (146 * Math.min(d, top)) / top;
    const shown = points.filter((p) => p.deviance <= top);
    const e = exponentFor(now.ses);
    const parts = [curve.title, curve.desc, line(34, 160, RIGHT, 160, 'cr-axis'), line(34, 14, 34, 160, 'cr-axis')];
    for (const v of linearTicks(end)) parts.push(line(x(v), 160, x(v), 165, 'cr-axis'), text(x(v), 178, String(v), 'cr-small', 'middle'));
    for (const v of linearTicks(top)) parts.push(line(29, y(v), 34, y(v), 'cr-axis'), text(26, y(v) + 4, String(v), 'cr-small', 'end'));
    parts.push(line(34, y(level), RIGHT, y(level), 'cr-level'), text(RIGHT, y(level) - 5, `${percent(now.cl)}: ${level.toFixed(2)}`, 'cr-small', 'end'),
      s('path', { class: 'cr-curve', d: shown.map((p, i) => `${i ? 'L' : 'M'} ${x(p.events).toFixed(2)} ${y(p.deviance).toFixed(2)}`).join(' ') }),
      text(RIGHT, 195, `signal events (\u00d7 ${num(now.ses / 10 ** e)} \u00d7 ${tenTo(e)} = branching ratio)`, 'cr-small', 'end'));
    const r = out.methods.likelihood;
    curve.title.textContent = '\u22122 ln [L(s) / L(best)] against the number of signal events';
    curve.desc.textContent = `The curve is lowest at ${events(Math.max(0, now.observed - now.background))} events and is below ${level.toFixed(2)} from ${events(r.events.lo)} to ${events(r.events.hi)} events.`;
    curve.svg.replaceChildren(...parts);
  }

  // ---- the panel of the rare-kaon plot, with the visitor's own point
  const plotTable = h('tbody', {});
  const plotNote = h('p', { class: 'cr-small-text', id: 'cr-plot-note' });
  const panelNow = () => plotBundle?.panels.find((p) => p.id === caseOf(data, now.case).panel && p.points);

  async function needPlot() {
    const wanted = caseOf(data, now.case).panel;
    if (wanted === plotWanted) return;
    plotWanted = wanted;
    plotBundle = null;
    try {
      const got = filledBundle(await loader.getPlot('rare-kaon-decays', wanted)); // the build packs plot files
      if (destroyed || wanted !== plotWanted) return;
      plotBundle = got;
    } catch {
      plotWanted = null;
    }
    if (out) drawPlot();
    host.exportChanged();
  }

  function drawPlot() {
    const row = caseOf(data, now.case);
    const panel = panelNow();
    plot.title.textContent = `The ${row.panel === 'charged' ? 'charged' : 'neutral'} kaon decay over the years, with your result`;
    if (!panel) {
      plot.svg.replaceChildren(plot.title, plot.desc, text(W / 2, 110, 'The plot is loading.', '', 'middle'));
      plotTable.replaceChildren();
      return;
    }
    const scale = row.panel_scale; // the panel's unit, as a branching ratio
    const marks = panel.points.filter((p) => p.draw !== false && p.series !== 'prediction');
    const preds = row.predictions;
    const r = out.headline;
    const mine = { lo: r.lo / scale, hi: r.hi / scale, value: r.kind === 'measurement' ? r.value / scale : r.hi / scale };
    const paperTop = Math.max(...marks.map((p) => (p.bar ? p.bar[1] : p.value)), ...preds.map((p) => (p.value.value + p.uncertainty.value) / scale));
    const low = Math.min(...marks.map((p) => p.value), ...preds.map((p) => p.value.value / scale), r.kind === 'limit' ? mine.hi / 3 : mine.value);
    // Linear for the charged decay, as the plot is; ten-times steps where it is, or where your
    // result would squeeze the published ones flat.
    const log = panel.y.kind === 'log' || mine.hi > 3 * paperTop;
    const max = Math.max(paperTop, mine.hi);
    const floor = log ? 10 ** Math.floor(Math.log10(low)) : 0;
    const ceil = log ? 10 ** Math.ceil(Math.log10(max)) : 1.05 * max;
    const year0 = Math.floor(Math.min(...marks.map((p) => p.year)) / 5) * 5;
    const year1 = 2030;
    const x = (year) => 46 + ((RIGHT - 46) * (year - year0)) / (year1 - year0);
    const y = (v) => {
      const at = log ? Math.log(Math.max(v, floor) / floor) / Math.log(ceil / floor) : v / ceil;
      return 204 - 176 * Math.min(1, Math.max(0, at));
    };
    const parts = [plot.title, plot.desc, line(46, 204, RIGHT, 204, 'cr-axis'), line(46, 28, 46, 204, 'cr-axis'),
      text(LEFT, 14, log || scale === 1 ? 'branching ratio' : `branching ratio, ${tenTo(Math.round(Math.log10(scale)))}`, 'cr-small')];
    for (let year = year0; year <= year1; year += 10) parts.push(line(x(year), 204, x(year), 209, 'cr-axis'), text(Math.min(x(year), 322), 221, String(year), 'cr-small', 'middle'));
    const ticks = log
      ? Array.from({ length: Math.round(Math.log10(ceil / floor)) + 1 }, (_, i) => Math.round(Math.log10(floor)) + i)
        .filter((_, i, all) => i % Math.ceil(all.length / 7) === 0).map((p) => [10 ** p, tenTo(p + Math.round(Math.log10(scale)))])
      : linearTicks(ceil).map((v) => [v, String(v)]);
    for (const [v, words] of ticks) parts.push(line(41, y(v), 46, y(v), 'cr-axis'), text(39, y(v) + 4, words, 'cr-small', 'end'));
    for (const p of preds) {
      const hi = y((p.value.value + p.uncertainty.value) / scale);
      const lo = y((p.value.value - p.uncertainty.value) / scale);
      parts.push(s('rect', { class: 'cr-band', x: 46, y: hi.toFixed(2), width: RIGHT - 46, height: Math.max(1.5, lo - hi).toFixed(2) }));
    }
    for (const p of marks) {
      const cx = x(p.year); const cy = y(p.value);
      if (p.kind === 'limit') parts.push(s('path', { class: 'cr-mark', d: `M ${cx - 4} ${cy} h 8 M ${cx} ${cy} v 10 m -3 -4 l 3 4 l 3 -4` }));
      else {
        if (p.bar) parts.push(line(cx, y(p.bar[0]), cx, y(p.bar[1]), 'cr-mark'));
        parts.push(s('circle', { class: 'cr-markdot', cx: cx.toFixed(2), cy: cy.toFixed(2), r: 3 }));
      }
    }
    // Yours: at the right, apart from the published marks.
    const cx = x(2028);
    if (r.kind === 'measurement') {
      parts.push(line(cx, y(mine.lo), cx, y(mine.hi), 'cr-yours'),
        s('path', { class: 'cr-yoursdot', d: `M ${cx} ${y(mine.value) - 6} l 6 6 l -6 6 l -6 -6 z` }));
    } else parts.push(s('path', { class: 'cr-yours', d: `M ${cx - 7} ${y(mine.hi)} h 14 M ${cx} ${y(mine.hi)} v 18 m -5 -6 l 5 6 l 5 -6` }));
    parts.push(text(cx, Math.max(14, y(mine.hi) - 8), 'yours', 'cr-yourstext', 'middle'));
    plot.desc.textContent = `${marks.length} published results from ${Math.floor(Math.min(...marks.map((p) => p.year)))} to ${Math.floor(Math.max(...marks.map((p) => p.year)))}, ${preds.length === 1 ? 'one prediction band' : `${preds.length} prediction bands`}, and your ${r.kind === 'measurement' ? 'value' : 'upper limit'} ${resultText(r, now.ses)}. ${log ? 'The scale goes in steps of ten.' : ''}`;
    plot.svg.replaceChildren(...parts);
    const e = exponentFor(row.facts.ses.value);
    const inE = (v) => num(v / 10 ** e);
    plotTable.replaceChildren(
      ...plotRows(panel, plotBundle.papers).map((m, i) => h('tr', {}, [h('th', { scope: 'row' }, m.name),
        h('td', { 'data-label': 'Result' }, `${marks[i].kind === 'limit' ? '< ' : ''}${inE(marks[i].value * scale)}${marks[i].bar ? ` (error bar ${inE(marks[i].bar[0] * scale)} to ${inE(marks[i].bar[1] * scale)})` : ''}`), h('td', { 'data-label': 'Source' }, link(m.source, m.where))])),
      ...preds.map((p) => h('tr', {}, [h('th', { scope: 'row' }, p.label), h('td', { 'data-label': 'Result' }, `${inE(p.value.value)} \u00b1 ${inE(p.uncertainty.value)}`), h('td', { 'data-label': 'Source' }, link(p.value.sources[0], p.value.locator))])),
      h('tr', { class: 'cr-mine-row' }, [h('th', { scope: 'row' }, 'Yours'), h('td', { 'data-label': 'Result' }, resultText(r, now.ses)), h('td', { 'data-label': 'Source' }, 'this page')]),
    );
    plotNote.replaceChildren(`The diamond or arrow at the right is yours: this page\u2019s sum, not a published result, and not placed at a year. Grey bands are predictions. Table values are in ${tenTo(e)}. `,
      h('a', { href: `/atlas/view/plot/rare-kaon-decays/${row.panel}` }, 'Open the full plot'), '.');
  }

  // ------------------------------------------------------------------ what the numbers say
  const sig = h('p', { id: 'cr-significance' });
  const splitLine = h('p', { id: 'cr-split' });
  const neighbours = h('ul', { id: 'cr-neighbours' });
  const first = h('p', { id: 'cr-first' });
  const readings = h('section', { class: 'cr-readings', 'aria-labelledby': 'cr-readings-head' }, [
    h('h3', { id: 'cr-readings-head' }, 'What the count can carry'),
    sig, splitLine, h('p', {}, 'One event fewer or more:'), neighbours, first,
  ]);

  const HEADS = ['Method', 'Kind', 'Signal events', 'Branching ratio'];
  const tbody = h('tbody', {});
  const stack = (id, captionId, words, heads, body) => h('div', { class: 'cr-scroll', tabindex: '0', role: 'region', 'aria-labelledby': captionId }, h('table', { class: 'cr-table', id }, [
    h('caption', { id: captionId }, words), h('thead', {}, h('tr', {}, heads.map((w) => h('th', { scope: 'col' }, w)))), body,
  ]));
  const table = stack('cr-table', 'cr-table-caption', 'The three methods, the same inputs', HEADS, tbody);
  const tableNote = h('p', { class: 'cr-small-text', id: 'cr-table-note' });

  const CAUTIONS = {
    'fc-background': () => `Feldman and Cousins with no more events than the expected background: here the limit falls as the expected background grows. A low limit then comes from a downward fluctuation, not from a better experiment.`,
    'likelihood-few': () => `The likelihood interval is a large-sample rule. With ${now.observed} ${now.observed === 1 ? 'event' : 'events'} it does not cover exactly, and its upper end can be well below the other methods\u2019 limits.`,
    'sigma-wide': () => 'The background\u2019s uncertainty is more than half the background. The Gaussian used for it is then cut at zero, and the result depends on that choice.',
  };

  function draw() {
    out = compute(data, now);
    const row = caseOf(data, now.case);
    const r = out.headline;
    const isPublished = Object.keys(addressOf(data, now)).every((k) => k === 'cr1');
    decayLine.textContent = `${decayText(row.decay)}: your ${r.kind === 'measurement' ? 'measurement' : 'upper limit'} of the branching ratio, ${percent(now.cl)} confidence level`;
    big.textContent = resultText(r, now.ses);
    big.dataset.kind = r.kind;
    simpler.textContent = row.id === 'na62'
      ? 'One total count; the paper fits nine categories, each with its own background and sensitivity.'
      : 'One total count. The paper also takes the sensitivity\u2019s uncertainty into account; this page does not.';
    const source = (row.published.value || row.published.upper);
    published.replaceChildren(`${isPublished ? 'Published, from the same inputs' : 'Published (with its own inputs, not yours)'}: `,
      h('strong', {}, publishedText(data, row.id)), `, ${row.facts.cl.display}. `, link(source.sources[0], row.paper), ` (${source.locator}).`);
    published.dataset.published = isPublished ? 'yes' : 'no';
    cautions.replaceChildren(...warnings(now).map((key) => h('p', { class: 'cr-warn', 'data-caution': key }, CAUTIONS[key]())));

    const z = out.significance.z;
    const zText = (value) => (value === null ? 'no finite number' : `${value.toFixed(1)}\u03c3`);
    const p = out.significance.p;
    // No more events than the background expects: there is no excess to give a significance.
    if (now.observed <= now.background) sig.replaceChildren(`${now.observed} seen, no more than the ${num(now.background, 4)} expected from background: there is no excess, so no significance to quote.`);
    else if (z === null) sig.replaceChildren(`No background is expected, so background alone cannot give the ${now.observed} seen, and no finite significance can be quoted.`);
    else sig.replaceChildren('If there were no signal, ', String(now.observed), ' or more events would come up with probability ',
      h('span', { class: 'cr-num' }, p < 0.001 ? `${(p / 10 ** Math.floor(Math.log10(p))).toFixed(1)}\u00a0\u00d7\u00a0${tenTo(Math.floor(Math.log10(p)))}` : num(p, 2)), z > 0 ? ': a significance of ' : ': ',
      h('strong', {}, z > 0 ? zText(z) : 'no excess worth a significance'), z > 0 && now.sigma > 0 ? ` (${zText(out.countingSignificance.z)} if the background were known exactly)` : '',
      row.published.significance ? `. The paper, with its nine categories, quotes ${row.published.significance.value}\u03c3 for its own inputs.` : '.');

    const e = exponentFor(now.ses);
    const inE = (v) => (v / 10 ** e).toFixed(v / 10 ** e >= 10 ? 1 : 2);
    const sesPercent = num((100 * row.facts.ses_uncertainty.value) / row.facts.ses.value, 1);
    const sesText = ` The paper knows its own sensitivity only to ${sesPercent}%, which is about \u00b1${inE(out.sesPart)} \u00d7 ${tenTo(e)} on this result; no interval on this page includes that.`;
    // the paper's own numbers keep the paper's power of ten, whatever sensitivity is set
    const paperE = exponentFor(row.facts.ses.value);
    const inPaper = (q) => (q.value / 10 ** paperE).toFixed(1);
    splitLine.textContent = (now.sigma === 0 ? 'The background is taken as exact: the interval is counting alone.' : out.split.kind === 'measurement'
      ? `In units of ${tenTo(e)}: of the error +${inE(out.split.plus.total)} \u2212${inE(out.split.minus.total)}, counting alone gives +${inE(out.split.plus.counting)} \u2212${inE(out.split.minus.counting)}; the background\u2019s uncertainty adds, in quadrature, +${inE(out.split.plus.background)} \u2212${inE(out.split.minus.background)}.`
      : `The limit is ${inE(out.split.total)} \u00d7 ${tenTo(e)}; with the background taken as exact it would be ${inE(out.split.counting)} \u00d7 ${tenTo(e)}.`)
      + sesText + (row.published.syst ? ` The paper\u2019s own systematic uncertainty is \u00b1${inPaper(row.published.syst)} \u00d7 ${tenTo(paperE)}, beside +${inPaper(row.published.plus)} \u2212${inPaper(row.published.minus)} statistical.` : '');

    neighbours.replaceChildren(...out.neighbours.map((n) => h('li', { 'data-observed': n.observed, class: n.observed === now.observed ? 'cr-strong' : null },
      `${n.observed} seen: ${n.kind === 'measurement' ? 'a value' : 'a limit'}, ${resultText(n, now.ses)}`)));
    first.textContent = now.method === 'classical'
      ? 'This method only ever gives a ceiling, however many events there are. Choose another method to see when a count becomes a measurement.'
      : out.firstMeasurement === null ? `With these inputs no count up to ${limits.observed.max} gives an interval that starts above zero.`
        : `With this method, ${out.firstMeasurement} ${out.firstMeasurement === 1 ? 'event' : 'events'} is the first count that makes a measurement: an interval that starts above zero.`;

    tbody.replaceChildren(...METHODS.map((m) => {
      const each = out.methods[m];
      return h('tr', { 'data-method': m, class: m === now.method ? 'cr-mine-row' : null }, [
        h('th', { scope: 'row' }, `${METHOD_NAMES[m]}${m === now.method ? ' (chosen)' : ''}`),
        ...[each.kind === 'measurement' ? 'value and errors' : 'upper limit',
          each.kind === 'measurement' ? `${events(each.events.lo)} to ${events(each.events.hi)}` : `below ${events(each.events.hi)}`,
          resultText(each, now.ses)].map((v, c) => h('td', { 'data-label': HEADS[c + 1], class: 'cr-num' }, v)),
      ]);
    }));
    tableNote.textContent = now.observed === 0
      ? 'With no events the CLs limit does not depend on the background, the Feldman and Cousins limit falls as the background grows, and the likelihood\u2019s upper end is well below the CLs limit.'
      : '';

    drawIntervals();
    drawCurve();
    drawPlot();
    needPlot();

    caseSelect.value = now.case;
    obsRange.value = String(now.observed);
    obsRange.setAttribute('aria-valuetext', `${now.observed} events`);
    const show = (box, value) => { if (committed === box || document.activeElement !== box) box.value = value; };
    show(obsBox, String(now.observed));
    show(bBox, num(now.background, 6));
    show(sigmaBox, num(now.sigma, 6));
    show(sesBox, num(now.ses, 6));
    show(clBox, num(100 * now.cl, 6));
    sesRange.value = String(toStep(now.ses));
    sesRange.setAttribute('aria-valuetext', `${num(now.ses)} per event`);
    methodSelect.value = now.method;
    committed = null;
    echo();
    root.dataset.state = 'ready';
    host.exportChanged();
  }

  // The values beside the sliders follow at once; the sums wait until the hand stops.
  function echo() {
    obsOut.textContent = `${now.observed} events`;
    const e = exponentFor(now.ses);
    sesOut.textContent = `${num(now.ses / 10 ** e)} \u00d7 ${tenTo(e)}`;
  }

  function change(patch, atOnce = false, box = null) {
    const next = { ...now, ...patch };
    now = inputsFrom(data, allKeys(next));
    view = addressOf(data, now);
    if (!Object.keys(view).length) view = null;
    root.dataset.state = 'pending';
    echo();
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      committed = box; // it takes the held value, focused or not; a box being typed in is left alone
      draw();
      host.announce(`${now.observed} events: ${out.headline.kind === 'measurement' ? '' : 'upper limit '}${resultText(out.headline, now.ses)}.`);
    }, atOnce ? 30 : 200);
    window.clearTimeout(addressTimer);
    addressTimer = window.setTimeout(() => {
      if (!destroyed) settleAddress();
    }, 250);
  }

  // ------------------------------------------------------------------ taking the numbers away
  /** The address of what is on screen, even straight after a change. */
  function settleAddress() {
    window.clearTimeout(addressTimer);
    address = JSON.stringify(view);
    state.patchQuietly({ countRate: view });
  }
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const allRows = () => [...downloadRows(data, now), ...(panelNow() ? plotRows(panelNow(), plotBundle.papers, true) : [])];
  const usedSources = () => [...new Set(allRows().map((row) => row.source).filter(Boolean))];
  const reference = (id) => {
    const src = sources.byId?.[id];
    if (!src) return data.papers[id] || id;
    const r = src.reference || {};
    return [src.title, data.papers[id] || src.publisher, r.doi && `doi:${r.doi}`, src.url].filter(Boolean).join('. ');
  };
  const citationList = () => [
    `HEP Atlas, \u201cFrom a handful of events to a branching ratio\u201d, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...usedSources().map((id, i) => `[${i + 1}] ${reference(id)}`),
  ].join('\n');
  const bibtex = () => `${usedSources().map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    if (made.ok) return made.text.trim();
    // A review with neither a DOI nor an arXiv number on file: cited by its address.
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},\n  year = {${String(src.date).slice(0, 4)}},\n  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const csv = () => buildCsv({
    preamble: ['HEP Atlas: From a handful of events to a branching ratio', `Link: ${where()}`, `Data version: ${data.version}`, `Accessed: ${accessDate()}`,
      'Outputs are this page\u2019s sum over one total count, simpler than the papers\u2019 own. Published rows carry the paper\u2019s own words.'],
    header: CSV_HEADER,
    rows: allRows().map((row) => CSV_HEADER.map((key) => row[key])),
  });
  const save = (name, make, type) => { settleAddress(); downloadFile(name, make(), type); };
  const actions = h('div', { class: 'cr-row cr-actions' }, [
    button('cr-csv', 'Download the numbers (CSV)', () => save('events-to-branching-ratio.csv', csv, 'text/csv')),
    button('cr-cite', 'Download the sources (text)', () => save('events-to-branching-ratio-sources.txt', () => `${citationList()}\n`, 'text/plain')),
    button('cr-bib', 'Download BibTeX', () => save('events-to-branching-ratio.bib', bibtex, 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the method, and what is left out
  const method = h('section', { class: 'cr-method', 'aria-labelledby': 'cr-method-head' }, [
    h('h3', { id: 'cr-method-head' }, 'The method'),
    h('p', {}, 'Branching ratio = s \u00d7 SES: each expected signal event stands for one single event sensitivity (SES) of branching ratio. The count n is Poisson with mean s + b, b the expected background, averaged over its uncertainty (profiled for the likelihood).'),
    h('ul', {}, [
      h('li', {}, [`${METHOD_NAMES.classical}: the s at which P(N \u2264 n | s + b) / P(N \u2264 n | b) = 1 \u2212 CL. `, link(data.methods.classical.sources[0], 'PDG review of statistics, eq. 40.82'), '.']),
      h('li', {}, [`${METHOD_NAMES.fc}: counts are ranked by the likelihood ratio, so the interval passes from a limit to two sides by itself. `, link(data.methods.fc.sources[0], 'Feldman and Cousins 1998'), '.']),
      h('li', {}, [`${METHOD_NAMES.likelihood}: every s with \u22122 ln [L(s) / L(best)] \u2264 z\u00b2 (1.00 at 68.27%, 2.71 at 90%). `, link(data.methods.likelihood.sources[0], 'PDG review of statistics, eq. 40.78'), '.']),
    ]),
  ]);
  const omitted = h('section', { class: 'cr-left', 'aria-labelledby': 'cr-left-head' }, [
    h('h3', { id: 'cr-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'The papers\u2019 categories. NA62 fits nine, each with its own background and sensitivity; one total count gives a slightly higher value and significance than the published ones.',
      'The uncertainty of the sensitivity: shown apart, never inside an interval. KOTO folds it into its published limit.',
      'The papers\u2019 separate background uncertainties: one Gaussian, cut at zero, stands for them. ' + sigmaNote(data),
      'Systematic uncertainties of the fit, which NA62 quotes beside its statistical errors.',
      'Exact coverage of the likelihood interval: it is a large-sample rule.',
    ].map((words) => h('li', {}, words))),
  ]);

  const root = h('div', { class: 'cr-page', 'data-state': 'pending' }, [
    h('p', { class: 'cr-intro' }, 'A few events, an expected background and the sensitivity of the experiment: change them and see when a ceiling becomes a measurement. The page opens on what NA62 saw.'),
    h('div', { class: 'cr-top' }, [headline, controls, h('div', { class: 'cr-figures' }, [
      caption(intervals, 'The interval, three ways'),
      caption(curve, 'The likelihood'),
    ])]),
    table, tableNote,
    h('div', { class: 'cr-lower' }, [caption(plot, 'Where it falls among published results', plotNote), readings]),
    h('details', { class: 'cr-plot-data' }, [h('summary', {}, 'The plot as a table'), stack('cr-plot-table', 'cr-plot-caption', 'Published results, predictions and yours', ['Result of', 'Result', 'Source'], plotTable)]),
    actions, method, omitted,
  ]);
  host.body.append(root);

  const sourced = (words, q) => h('li', {}, [`${words}: ${q.display || ''} `, h('q', {}, q.quote), ` (${q.locator}) `, link(q.sources[0], 'source')]);
  host.method.append(
    h('p', {}, 'Every input, as published:'),
    ...data.cases.map((c) => h('div', {}, [h('h4', {}, c.name), h('ul', {}, [
      sourced('The paper\u2019s method', c.how),
      ...Object.entries(c.facts).map(([name, q]) => sourced(name.replaceAll('_', ' '), q)),
      ...Object.entries(c.published).map(([name, q]) => sourced(`published ${name}`, q)),
      ...c.predictions.flatMap((p) => [sourced(p.label, p.value), sourced(`${p.label}, uncertainty`, p.uncertainty)]),
    ])])),
    h('p', {}, 'The methods:'),
    h('ul', {}, Object.values(data.methods).map((q) => h('li', {}, [`${q.what} `, h('q', {}, q.quote), ` (${q.locator}) `, link(q.sources[0], 'source')]))),
  );

  // Links inside the Atlas stay in the page.
  root.addEventListener('click', (event) => {
    const a = event.target.closest?.('a[href^="/atlas/view/"]');
    if (!a || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    ctx.navigate(state.patchFromLink(a.getAttribute('href')));
  });

  host.setExporter(() => ({
    figures: [intervals.svg, curve.svg, plot.svg],
    layout: 'column',
    notes: [
      `${now.observed} events seen, ${num(now.background)} \u00b1 ${num(now.sigma)} background expected, one event = ${num(now.ses)} in branching ratio.`,
      `${METHOD_NAMES[now.method]}, ${percent(now.cl)} CL: ${resultText(out.headline, now.ses)}. One total count, a simpler sum than the paper\u2019s.`,
    ],
  }));

  draw();

  return {
    update(next) {
      const said = JSON.stringify(next.countRate ?? null);
      if (said === address) return; // only the year moved
      address = said;
      view = next.countRate ?? null;
      now = inputsFrom(data, view || {});
      draw();
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(timer);
      window.clearTimeout(addressTimer);
    },
  };
}
