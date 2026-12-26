// near-far.js — /atlas/view/near-far: measure theta-13 with a near and a far detector, on Daya Bay's
// 2012 numbers. All the physics is near-far-model.js's; every number is in models/near-far.json
// (A57). SVG and HTML only.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import { DEFAULTS, DISTANCES, RANGE, createModel, downloadRows, normalize, weightedBaseline } from './near-far-model.js';

const CSS_HREF = '/atlas/near-far.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const W = 360; const H = 250;
const BOX = { left: 50, right: 340, top: 14, bottom: 202 };
const KEYS = ['s2', 'dm2', 'days', 'flux', 'det', 'near'];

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

// The days slider is logarithmic, so that the published 55 days and 3000 days are both easy to reach.
const toStep = (days) => Math.round((1000 * Math.log(days)) / Math.log(RANGE.days.max));
const fromStep = (n) => Math.round(RANGE.days.max ** (n / 1000));

const f3 = (v) => (Math.abs(v) < 5e-4 ? 0 : v).toFixed(3); // never "-0.000"
const f4 = (v) => v.toFixed(4);
const count = (v) => Math.round(v).toLocaleString('en-US');
// An uncertainty, to two figures.
const two = (v) => (v >= 0.1 ? v.toFixed(2) : v >= 0.01 ? v.toFixed(3) : v.toFixed(4));

// A frame with ticks; returns the two scales. `log` axes take the logarithm.
function axes(parts, { x, y, xTicks, yTicks, xLabel, yLabel, logX = false, logY = false }) {
  const scale = (domain, lo, hi, log) => (v) => {
    const t = log ? Math.log(v / domain[0]) / Math.log(domain[1] / domain[0]) : (v - domain[0]) / (domain[1] - domain[0]);
    return lo + t * (hi - lo);
  };
  const sx = scale(x, BOX.left, BOX.right, logX);
  const sy = scale(y, BOX.bottom, BOX.top, logY);
  parts.push(s('path', { class: 'nf-axis', d: `M ${BOX.left} ${BOX.top} V ${BOX.bottom} H ${BOX.right}` }));
  for (const [v, words] of xTicks) {
    parts.push(s('path', { class: 'nf-axis', d: `M ${sx(v)} ${BOX.bottom} v 4` }),
      s('text', { x: sx(v), y: BOX.bottom + 18, 'text-anchor': 'middle' }, words));
  }
  for (const [v, words] of yTicks) {
    parts.push(s('path', { class: 'nf-grid', d: `M ${BOX.left} ${sy(v)} H ${BOX.right}` }),
      s('text', { x: BOX.left - 5, y: sy(v) + 4, 'text-anchor': 'end' }, words));
  }
  parts.push(s('text', { x: (BOX.left + BOX.right) / 2, y: H - 8, 'text-anchor': 'middle' }, xLabel),
    s('text', { transform: `translate(12 ${(BOX.top + BOX.bottom) / 2}) rotate(-90)`, 'text-anchor': 'middle' }, yLabel));
  return { sx, sy };
}
const line = (sx, sy, points) => points.map(([x, y], i) => `${i ? 'L' : 'M'} ${sx(x).toFixed(2)} ${sy(y).toFixed(2)}`).join(' ');

function figure(id, heading) {
  const title = s('title', { id: `nf-t-${id}` }, heading);
  const desc = s('desc', { id: `nf-d-${id}` });
  const svg = s('svg', { class: 'nf-svg', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-labelledby': `nf-t-${id} nf-d-${id}`, 'data-export-figure': '', 'data-figure': id });
  const words = h('p', { class: 'nf-caption' });
  const head = h('h3', {}, heading);
  const el = h('figure', { class: 'nf-panel', 'data-panel': id }, [head, svg, words]);
  return {
    el, svg,
    name(text) { title.textContent = text; head.textContent = text; },
    draw(parts, described, caption) {
      desc.textContent = described;
      words.textContent = caption;
      svg.replaceChildren(title, desc, ...parts);
    },
  };
}

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail('There is no such page. \u201cNear and far\u201d is at /atlas/view/near-far.');
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getNearFar(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const model = createModel(data);
  const f = data.facts;
  const published = DEFAULTS(data);
  let view = ctx.nearFar ?? null;
  let address = JSON.stringify(view);
  let now = normalize(data, view || {});
  let got = null;
  let other = null;      // the fit with the near detectors switched the other way
  let history = null;    // the error against days
  let historyKey = '';
  let frame = 0;
  let slow = 0;
  let timer = 0;
  let spoken = 0;
  let destroyed = false;

  host.setTitle('Measure \u03b8\u2081\u2083 with a near and a far detector');
  host.setSubtitle(h('span', { class: 'nf-badge', id: 'nf-badge' },
    'Simplified: rate only, one average over the energy spectrum, constant reactor power.'));

  // ------------------------------------------------------------------ controls
  const range = (id, key) => h('input', { type: 'range', id, min: RANGE[key].min, max: RANGE[key].max, step: RANGE[key].step });
  const field = (label, input, out) => h('label', { class: 'nf-control' }, [h('span', { class: 'nf-label' }, label), input, out]);
  const output = (id) => h('output', { class: 'nf-num', for: id, id: `${id}-out` });
  const s2Range = range('nf-s2', 's2');
  const dmRange = range('nf-dm2', 'dm2');
  const daysRange = h('input', { type: 'range', id: 'nf-days', min: 0, max: 1000, step: 1 });
  const daysBox = h('input', { type: 'number', id: 'nf-days-box', min: RANGE.days.min, max: RANGE.days.max, step: 1, inputmode: 'numeric', 'aria-label': 'Days of data, typed' });
  const fluxRange = range('nf-flux', 'flux');
  const detRange = range('nf-det', 'det');
  const nearBox = h('input', { type: 'checkbox', id: 'nf-near' });
  const outs = { s2: output('nf-s2'), dm2: output('nf-dm2'), days: output('nf-days'), flux: output('nf-flux'), det: output('nf-det') };
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn nf-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };
  for (const [input, key] of [[s2Range, 's2'], [dmRange, 'dm2'], [fluxRange, 'flux'], [detRange, 'det']]) {
    input.addEventListener('input', () => change({ [key]: Number(input.value) }));
  }
  daysRange.addEventListener('input', () => change({ days: fromStep(Number(daysRange.value)) }));
  daysBox.addEventListener('change', () => change({ days: daysBox.value === '' ? published.days : Number(daysBox.value) }, true));
  nearBox.addEventListener('change', () => change({ near: nearBox.checked }, true));

  const controls = h('div', { class: 'nf-controls' }, [
    h('fieldset', {}, [h('legend', {}, 'The experiment'),
      h('label', { class: 'nf-switch' }, [nearBox, h('span', {}, 'Use the near detectors')]),
      h('div', { class: 'nf-row' }, [field('Days of data', daysRange, outs.days), daysBox]),
    ]),
    h('fieldset', {}, [h('legend', {}, 'Uncertainties'),
      field('Reactor flux, common to all detectors', fluxRange, outs.flux),
      field('Between one detector and another', detRange, outs.det),
    ]),
    h('fieldset', {}, [h('legend', {}, 'The oscillation'),
      field('sin\u00b22\u03b8\u2081\u2083', s2Range, outs.s2),
      field('Mass splitting |\u0394m\u00b2\u2083\u2081|', dmRange, outs.dm2),
    ]),
    h('div', { class: 'nf-row' }, [button('nf-reset', 'Published case', () => change(Object.fromEntries(KEYS.map((k) => [k, null])), true))]),
  ]);

  // ------------------------------------------------------------------ what the page shows
  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };
  const paper = f.published_sin2.sources[0];
  const mode = h('p', { class: 'nf-mode', id: 'nf-mode' });
  const result = h('p', { class: 'nf-verdict', id: 'nf-result' });
  const compare = h('p', { class: 'nf-compare', id: 'nf-compare' });
  const warnings = h('div', { id: 'nf-warnings' });

  const figures = {
    ratio: figure('ratio', 'Far over near'),
    chi: figure('chi', 'Which sin\u00b22\u03b8\u2081\u2083 fits'),
    days: figure('days', 'Error against days of data'),
    survival: figure('survival', 'Survival against distance'),
  };

  const HEADS = ['Detector', 'Hall', 'Mean distance', 'Signal', 'Background', 'Expected with no oscillation', 'Predicted'];
  const tbody = h('tbody', {});
  const tableCaption = h('caption', { id: 'nf-table-caption' });
  const table = h('div', { class: 'nf-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'nf-table-caption' }, h('table', { class: 'nf-table', id: 'nf-table' }, [
    tableCaption,
    h('thead', {}, h('tr', {}, HEADS.map((words) => h('th', { scope: 'col' }, words)))),
    tbody,
  ]));
  const paperRows = h('tbody', {});
  const paperTable = h('table', { class: 'nf-table nf-paper', id: 'nf-paper' }, [
    h('caption', {}, ['The published case: this page beside the paper (', link(paper, 'Daya Bay 2012'), ')']),
    h('thead', {}, h('tr', {}, ['Quantity', 'This page', 'The paper'].map((words) => h('th', { scope: 'col' }, words)))),
    paperRows,
  ]);

  const widthWords = (fit) => `\u00b1 ${two(fit.error)}`;

  function drawRatio() {
    const r = got.ratio;
    const nearOn = now.near;
    const values = [r.measured - r.error, r.measured + r.error, r.predicted, 1];
    const lo = Math.floor(Math.min(0.9, ...values) * 50) / 50;
    const hi = Math.ceil(Math.max(1.02, ...values) * 50) / 50;
    const parts = [];
    const step = hi - lo > 0.16 ? 0.05 : 0.02;
    const ticks = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) ticks.push([v, v.toFixed(2)]);
    const { sx, sy } = axes(parts, {
      x: [0, 1], y: [lo, hi], yTicks: ticks, xTicks: [[0.3, got.mode === 'data' ? 'measured' : 'made up'], [0.7, 'predicted']],
      xLabel: nearOn ? 'far detectors over near detectors' : 'far detectors over expectation',
      yLabel: nearOn ? 'far / near' : 'far / expected',
    });
    const x = sx(0.3);
    parts.push(
      s('path', { class: 'nf-none', d: `M ${BOX.left} ${sy(1)} H ${BOX.right}` }),
      s('text', { x: BOX.right, y: sy(1) - 5, 'text-anchor': 'end' }, 'no oscillation'),
      s('path', { class: 'nf-data', d: `M ${x} ${sy(r.measured - r.error)} V ${sy(r.measured + r.error)} M ${x - 8} ${sy(r.measured - r.error)} h 16 M ${x - 8} ${sy(r.measured + r.error)} h 16` }),
      s('circle', { class: 'nf-dot', cx: x, cy: sy(r.measured), r: 5 }),
      s('path', { class: 'nf-pred', d: `M ${sx(0.56)} ${sy(r.predicted)} H ${sx(0.84)}` }),
    );
    const words = `${got.mode === 'data' ? 'Measured' : 'Made from the prediction'}: ${f3(r.measured)} \u00b1 ${two(r.error)}. Predicted at sin\u00b22\u03b8\u2081\u2083 = ${f3(now.s2)}: ${f3(r.predicted)}.`;
    figures.ratio.name(nearOn ? 'Far over near' : 'Far over expected');
    figures.ratio.draw(parts, words, words + (nearOn
      ? ' The reactors\u2019 flux cancels in this ratio.'
      : ' Without near detectors the expected number comes from the flux prediction, and its whole uncertainty stays.'
        + (got.mode === 'data' ? ' The 2012 expected counts were already normalized with all six detectors, so only the width of the bar is a result.' : '')));
  }

  function drawChi() {
    const parts = [];
    const independent = got.centralIndependent;
    // With the near detectors off on the real counts, only the width means anything: the curve is
    // drawn against the distance from its own minimum.
    const shift = independent ? 0 : got.fit.best;
    const points = got.curve.map((p) => [p.s2 - shift, p.delta]);
    const top = 16;
    const curveMax = got.curve[got.curve.length - 1].s2;
    const x = independent ? [0, curveMax] : [points[0][0], points[points.length - 1][0]];
    const xTicks = (independent ? [0, 0.25, 0.5, 0.75, 1].map((t) => curveMax * t)
      : [-3, -2, -1, 0, 1, 2, 3].map((n) => n * (curveMax > RANGE.s2.max ? 0.1 : 0.05))).filter((v) => v >= x[0] - 1e-9 && v <= x[1] + 1e-9)
      .map((v) => [v, Number(v.toFixed(3)).toString()]);
    const { sx, sy } = axes(parts, {
      x, y: [0, top], xTicks, yTicks: [0, 1, 4, 9, 16].map((v) => [v, String(v)]),
      xLabel: independent ? 'sin\u00b22\u03b8\u2081\u2083' : 'sin\u00b22\u03b8\u2081\u2083 minus the best fit', yLabel: '\u0394\u03c7\u00b2',
    });
    const lo = Math.max(x[0], got.fit.best - got.fit.minus - shift);
    const hi = Math.min(x[1], got.fit.best + got.fit.plus - shift);
    if (hi > lo) parts.push(s('rect', { class: 'nf-band', x: sx(lo), y: BOX.top, width: sx(hi) - sx(lo), height: BOX.bottom - BOX.top }));
    // Points above the top of the frame are cut where the curve leaves it.
    let d = '';
    points.forEach(([px, py], i) => {
      if (py > top) return;
      d += `${d && points[i - 1]?.[1] <= top ? 'L' : 'M'} ${sx(px).toFixed(2)} ${sy(Math.max(0, py)).toFixed(2)} `;
    });
    parts.push(s('path', { class: 'nf-curve', d: d || 'M 0 0' }));
    if (independent && now.s2 <= curveMax) {
      const at = Math.min(top, Math.max(0, got.deltaAtS2));
      parts.push(s('path', { class: 'nf-marker', d: `M ${sx(now.s2)} ${BOX.top} V ${BOX.bottom}` }),
        s('circle', { class: 'nf-dot', cx: sx(now.s2), cy: sy(at), r: 5 }));
    }
    const wide = got.fit.best - got.fit.minus < 0 || got.fit.best + got.fit.plus > RANGE.s2.max;
    const words = independent
      ? `Best fit ${f3(got.fit.best)}; \u0394\u03c7\u00b2 \u2264 1 from ${f3(got.fit.best - got.fit.minus)} to ${f3(got.fit.best + got.fit.plus)}. Your value ${f3(now.s2)} has \u0394\u03c7\u00b2 = ${Math.max(0, got.deltaAtS2).toFixed(1)}.`
      : `Only the width is shown: \u0394\u03c7\u00b2 \u2264 1 within ${two(got.fit.minus)} below and ${two(got.fit.plus)} above the best fit.`;
    figures.chi.draw(parts, words, `${words}${wide ? ' The interval runs beyond the slider\u2019s range; a fit below zero is allowed so that the width stays meaningful.' : ''}`);
  }

  function drawDays() {
    const parts = [];
    if (!history) { figures.days.draw(parts, 'Working out the errors.', 'Working out the errors\u2026'); return; }
    const all = history.flatMap((p) => [p.total, p.stat, p.syst]).filter((v) => v > 5e-4);
    const lo = 10 ** Math.floor(Math.log10(Math.min(...all)));
    const hi = 10 ** Math.ceil(Math.log10(Math.max(...all)));
    const yTicks = [];
    for (let v = lo; v <= hi * 1.01; v *= 10) yTicks.push([v, String(Number(v.toPrecision(1)))]);
    const { sx, sy } = axes(parts, {
      x: [1, RANGE.days.max], y: [lo, hi], logX: true, logY: true, yTicks,
      xTicks: [1, 10, 100, 1000].map((v) => [v, String(v)]), xLabel: 'days of data', yLabel: 'error on sin\u00b22\u03b8\u2081\u2083',
    });
    for (const [key, cls] of [['total', 'nf-curve'], ['stat', 'nf-stat'], ['syst', 'nf-syst']]) {
      parts.push(s('path', { class: cls, d: line(sx, sy, history.map((p) => [p.days, Math.max(lo, p[key])])) }));
    }
    parts.push(s('path', { class: 'nf-marker', d: `M ${sx(now.days)} ${BOX.top} V ${BOX.bottom}` }),
      s('circle', { class: 'nf-dot', cx: sx(now.days), cy: sy(Math.max(lo, got.fit.error)), r: 5 }));
    [['nf-curve', 'total'], ['nf-stat', 'statistics'], ['nf-syst', 'systematic']].forEach(([cls, words], i) => {
      const x = BOX.left + 18 + i * 98;
      parts.push(s('path', { class: cls, d: `M ${x} ${BOX.top - 6} h 18` }), s('text', { x: x + 22, y: BOX.top - 2 }, words));
    });
    const words = `At ${now.days} days: total ${two(got.fit.error)}, statistics ${two(got.fit.stat)}, systematic ${two(got.fit.syst)}.`;
    figures.days.draw(parts, words, `${words} Every point of these lines is a projection from the 2012 rates. They keep the backgrounds, the ${f.detector_uncorrelated.value}% and ${f.reactor_uncorrelated.value}% uncertainties of 2012 and six detectors, so the floor at long exposure is the 2012 analysis\u2019s, not what Daya Bay later reached.`);
  }

  function drawSurvival() {
    const parts = [];
    const dm2 = now.dm2 * 1e-3;
    const curve = DISTANCES.map((l) => [l, model.survivalAt(l, now.s2, dm2)]);
    const lo = Math.floor(Math.min(0.88, ...curve.map((p) => p[1])) * 50) / 50;
    const step = 1 - lo > 0.14 ? 0.05 : 0.02;
    const yTicks = [];
    for (let v = 1; v >= lo - 1e-9; v -= step) yTicks.push([v, v.toFixed(2)]);
    const { sx, sy } = axes(parts, {
      x: [0, 2000], y: [lo, 1.005], yTicks, xTicks: [0, 500, 1000, 1500, 2000].map((v) => [v, String(v)]),
      xLabel: 'distance from a reactor (m)', yLabel: 'share that survives',
    });
    parts.push(s('path', { class: 'nf-curve', d: line(sx, sy, curve) }));
    const halls = ['EH1', 'EH2', 'EH3'].map((hall) => ({ hall, length: weightedBaseline(data, hall), p: model.survival(hall, now.s2, dm2), ads: data.detectors.filter((d) => d.hall === hall) }));
    halls.forEach(({ hall, length, p, ads }, i) => {
      const used = now.near || hall === 'EH3';
      const x = sx(length);
      parts.push(s('path', { class: 'nf-grid', d: `M ${x} ${BOX.top} V ${BOX.bottom}` }),
        s('circle', { class: used ? 'nf-dot' : 'nf-off', cx: x, cy: sy(p), r: 5, 'data-hall': hall, 'data-used': used ? 'yes' : 'no' }),
        s('text', { class: 'nf-halo', x: [sx(halls[1].length) + 6, sx(halls[1].length) + 6, x][i], y: BOX.bottom - [26, 8, 8][i], 'text-anchor': i < 2 ? 'start' : 'middle' }, `${hall}: ${ads.length} AD${used ? '' : ', off'}`));
    });
    const words = halls.map(({ hall, length, p }) => `${hall}, ${Math.round(length)} m: ${f3(p)}`).join('; ');
    figures.survival.draw(parts, words, `Share of electron antineutrinos still of their own kind, averaged over the spectrum. ${words}. The halls sit at their mean distance from the reactors.`);
  }

  function drawTable() {
    tableCaption.textContent = got.mode === 'data'
      ? `The six antineutrino detectors: counts in ${now.days} days (2012 data), and the prediction at your settings`
      : `The six antineutrino detectors: a projection to ${now.days} days from the 2012 rates, not data`;
    tbody.replaceChildren(...got.detectors.map((d) => h('tr', { 'data-row': d.id, 'data-used': d.used ? 'yes' : 'no' }, [
      h('th', { scope: 'row' }, d.used ? d.id : `${d.id} (switched off)`),
      ...[`${d.hall}, ${d.near ? 'near' : 'far'}`, `${count(d.baseline)} m`, count(d.signal), count(d.background), count(d.expected), count(d.predicted)]
        .map((v, c) => h('td', { 'data-label': HEADS[c + 1] }, v)),
    ])));
  }

  function words() {
    const fit = got.fit;
    mode.dataset.mode = got.mode;
    mode.textContent = got.mode === 'data'
      ? `Fit of the ${now.days} days of counts published in 2012. The sin\u00b22\u03b8\u2081\u2083 slider is the value being tested: it moves no data.`
      : `Projection from the 2012 rates, not data: counts made up from the prediction at your sin\u00b22\u03b8\u2081\u2083 and mass splitting, for ${now.days} days.`;
    if (got.centralIndependent) {
      result.replaceChildren(got.mode === 'data' ? 'Best fit: sin\u00b22\u03b8\u2081\u2083 = ' : 'This run would give sin\u00b22\u03b8\u2081\u2083 = ',
        h('strong', { id: 'nf-value' }, `${f3(fit.best)} \u00b1 ${two(fit.stat)} (stat) \u00b1 ${two(fit.syst)} (syst)`),
        `. The case of no oscillation is ${got.significance.toFixed(1)} standard deviations away.`);
    } else {
      result.replaceChildren('Near detectors off: sin\u00b22\u03b8\u2081\u2083 is known to ',
        h('strong', { id: 'nf-value' }, `${widthWords(fit)} (stat ${two(fit.stat)}, syst ${two(fit.syst)})`),
        '. No central value is given: the 2012 expected counts were already normalized with all six detectors, so it would not be an independent measurement.');
    }
    // Until the other fit is ready the last words stay, dimmed: an empty line would move the controls.
    compare.dataset.stale = other ? 'no' : 'yes';
    if (other) {
      const [on, off] = now.near ? [fit, other] : [other, fit];
      compare.replaceChildren('At these settings, the error with near detectors is ', h('strong', { 'data-compare': 'on' }, two(on.error)),
        ' and without them ', h('strong', { 'data-compare': 'off' }, two(off.error)),
        `: ${(off.error / on.error).toFixed(1)} times as large. The systematic part goes from ${two(on.syst)} to ${two(off.syst)}.`);
    }
    const warn = [];
    if (got.centralIndependent && fit.best > RANGE.s2.max) warn.push(`At this mass splitting the best fit, ${f3(fit.best)}, lies above the slider\u2019s ${RANGE.s2.max}; the curve is drawn further.`);
    if (now.near && now.flux < 1) warn.push(`Below about 1% of flux uncertainty the 2012 expected counts, already normalized, count as information of their own: the error here is smaller than the near and far detectors alone give.`);
    warnings.replaceChildren(...warn.map((w) => h('p', { class: 'nf-warn' }, w)));

    const isPublished = KEYS.every((k) => now[k] === published[k]);
    result.dataset.published = isPublished ? 'yes' : 'no';
    paperTable.hidden = !isPublished;
    if (isPublished) {
      paperRows.replaceChildren(...[
        ['sin\u00b22\u03b8\u2081\u2083', f3(fit.best), String(f.published_sin2.value)],
        ['Statistical error', f3(fit.stat), String(f.published_sin2.stat)],
        ['Systematic error', f3(fit.syst), String(f.published_sin2.syst)],
        ['Far / near ratio', f3(got.ratio.measured), f.published_ratio.display || String(f.published_ratio.value)],
        ['\u03c7\u00b2 at the best fit', fit.min.toFixed(1), String(f.published_chi2.value)],
        ['No oscillation excluded by', `${got.significance.toFixed(1)} \u03c3`, `${f.published_significance.value} \u03c3`],
      ].map(([what, here, there]) => h('tr', {}, [h('th', { scope: 'row' }, what), h('td', { 'data-label': 'This page' }, here), h('td', { 'data-label': 'The paper' }, there)])));
    }
  }

  function controlsShow() {
    s2Range.value = String(now.s2);
    dmRange.value = String(now.dm2);
    fluxRange.value = String(now.flux);
    detRange.value = String(now.det);
    // Several low steps of the slider are the same whole day: leave the thumb where it is then.
    if (fromStep(Number(daysRange.value)) !== now.days) daysRange.value = String(toStep(now.days));
    daysBox.value = String(now.days); // its own changes come on Enter or on leaving, so a typed 99999 becomes 3000
    nearBox.checked = now.near;
    const shown = { s2: f3(now.s2), dm2: `${now.dm2.toFixed(2)} \u00d7 10\u207b\u00b3 eV\u00b2`, days: `${now.days} ${now.days === 1 ? 'day' : 'days'}`, flux: `${now.flux.toFixed(1)}%`, det: `${now.det.toFixed(2)}%` };
    for (const [key, input] of [['s2', s2Range], ['dm2', dmRange], ['days', daysRange], ['flux', fluxRange], ['det', detRange]]) {
      outs[key].textContent = shown[key];
      input.setAttribute('aria-valuetext', shown[key]);
    }
  }

  // The fit and three of the drawings at once; the other switch position and the error against days
  // after the next paint, so that a slider keeps up.
  function draw() {
    got = model.evaluate(now);
    other = null;
    const key = JSON.stringify([now.s2, now.dm2, now.flux, now.det, now.near]);
    if (key !== historyKey) history = null;
    words();
    drawRatio();
    drawChi();
    drawSurvival();
    drawDays();
    drawTable();
    root.dataset.settled = 'no';
    window.clearTimeout(slow);
    slow = window.setTimeout(() => {
      if (destroyed) return;
      other = model.fit({ ...now, near: !now.near });
      if (!history) { history = model.errorAgainstDays(now); historyKey = key; }
      words();
      drawDays();
      root.dataset.settled = 'yes';
      host.exportChanged();
    }, 80);
  }

  function change(patch, atOnce = false) {
    const next = { ...(view || {}), ...patch };
    const clean = normalize(data, Object.fromEntries(Object.entries(next).filter(([, v]) => v != null)));
    // Only what differs from the published case is kept, and written to the address.
    view = Object.fromEntries(KEYS.filter((k) => clean[k] !== published[k]).map((k) => [k, clean[k]]));
    now = clean;
    controlsShow();
    root.dataset.settled = 'no';
    window.cancelAnimationFrame(frame);
    frame = window.requestAnimationFrame(() => { if (!destroyed) draw(); });
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => {
      host.announce(got.centralIndependent
        ? `sine squared 2 theta 13 is ${f3(got.fit.best)} plus or minus ${two(got.fit.error)}${got.mode === 'data' ? '' : ', a projection'}.`
        : `Near detectors off: error ${two(got.fit.error)}.`);
    }, atOnce ? 100 : 700);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      const nearFar = Object.keys(view).length ? view : null;
      address = JSON.stringify(nearFar);
      state.patchQuietly({ nearFar });
    }, 250);
  }

  // ------------------------------------------------------------------ taking the numbers away
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const sourceIds = () => {
    const nodes = [...Object.values(f), ...Object.values(data.table), ...Object.values(data.distances), ...Object.values(data.spectrum).flat()];
    return [...new Set(nodes.flatMap((n) => n.sources))];
  };
  const referenceText = (id) => {
    const src = sources.byId?.[id];
    if (!src) return id;
    const ref = src.reference || {};
    return [src.title, src.publisher, ref.arxiv ? `arXiv:${ref.arxiv}` : null, ref.doi ? `doi:${ref.doi}` : null, src.url].filter(Boolean).join(', ');
  };
  const citationList = () => [
    `HEP Atlas, \u201cMeasure theta-13 with a near and a far detector\u201d, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...sourceIds().map((id, i) => `[${i + 1}] ${referenceText(id)}`),
  ].join('\n');
  const bibtex = () => `${sourceIds().map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    if (made.ok) return made.text.trim();
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},\n  year = {${String(src.date).slice(0, 4)}},\n  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const csv = () => buildCsv({
    preamble: ['HEP Atlas: Measure theta-13 with a near and a far detector', `Link: ${where()}`, `Data version: ${data.version}`, `Accessed: ${accessDate()}`,
      'Outputs are this page\u2019s simplified fit (rate only, one average over the spectrum). Published rows carry the paper\u2019s own words.'],
    header: ['section', 'name', 'value', 'unit', 'error', 'stat', 'syst', 'note', 'source_id', 'reference', 'locator', 'quote'],
    rows: downloadRows(data, now, model).map((r) => [r.section, r.name, r.value, r.unit, r.error, r.stat, r.syst, r.note,
      r.sources.join(' '), r.sources.map(referenceText).join(' | '), r.locator, r.quote]),
  });
  const actions = h('div', { class: 'nf-row nf-actions' }, [
    button('nf-csv', 'Download the numbers (CSV)', () => downloadFile('near-and-far.csv', csv(), 'text/csv')),
    button('nf-cite', 'Download the sources (text)', () => downloadFile('near-and-far-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('nf-bib', 'Download BibTeX', () => downloadFile('near-and-far.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the method, and what is left out
  const method = h('section', { class: 'nf-method', 'aria-labelledby': 'nf-method-head' }, [
    h('h3', { id: 'nf-method-head' }, 'The method'),
    h('p', {}, ['An electron antineutrino of energy E survives a distance L with probability P = 1 \u2212 sin\u00b22\u03b8\u2081\u2083 sin\u00b2(', `${f.phase_constant.value} \u0394m\u00b2\u2083\u2081 L/E) \u2212 cos\u2074\u03b8\u2081\u2083 sin\u00b22\u03b8\u2081\u2082 sin\u00b2(${f.phase_constant.value} \u0394m\u00b2\u2082\u2081 L/E), with L in metres, E in MeV and \u0394m\u00b2 in eV\u00b2: a near detector counts before the dip, a far one in it. `,
      link(f.phase_constant.sources[0], 'Daya Bay 2012'), '.']),
    h('p', {}, ['The fit takes the value of sin\u00b22\u03b8\u2081\u2083 whose predicted counts lie closest to the six counts (the smallest \u03c7\u00b2), letting the flux, each reactor, each detector and each background move within their uncertainties: the paper\u2019s eq. (2), with the flux held to its prediction within the uncertainty you set ',
      `(${f.flux_correlated.value}% as published; the paper\u2019s own fit leaves it free). The interval is where \u03c7\u00b2 rises by 1.`]),
  ]);
  const omitted = h('section', { class: 'nf-left', 'aria-labelledby': 'nf-left-head' }, [
    h('h3', { id: 'nf-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'The energy spectrum and what its shape tells: one survival probability, averaged over the spectrum for 2 to 8 MeV (carried down to the reaction\u2019s threshold), stands for all energies. The fission fractions are those of Daya Bay\u2019s later 217-day sample.',
      'The reactors\u2019 history. Each pair of reactors is one distance from a hall, with both cores always at equal power, so the mean distances here differ from the paper\u2019s. This is the main known reason the numbers differ slightly from the published ones.',
      'Correlations of backgrounds between halls, the uncertainty of \u0394m\u00b2 and \u03b8\u2081\u2082, and the detector response.',
      'Longer runs measure their backgrounds better, and Daya Bay later added two detectors and used the spectrum. The projections here do neither.',
    ].map((text) => h('li', {}, text))),
  ]);

  const root = h('div', { class: 'nf-page' }, [
    h('p', { class: 'nf-intro' }, 'Reactors send out electron antineutrinos, and a few per cent of them change kind within two kilometres. Compare a far detector with near ones, then switch the near ones off and see what is lost.'),
    mode, result, compare, warnings,
    controls,
    h('div', { class: 'nf-panels' }, Object.values(figures).map((x) => x.el)),
    paperTable, actions, table, method, omitted,
    h('p', { class: 'nf-links' }, ['See the detectors: ', h('a', { href: '/atlas/view/model/daya-bay-antineutrino-detectors' }, 'a Daya Bay detector in 3D'), '.']),
  ]);
  host.body.append(root);

  host.method.append(
    h('p', {}, 'Every input, as published:'),
    h('ul', {}, [
      ...Object.entries(f).map(([name, q]) => [name.replaceAll('_', ' '), q]),
      ...Object.entries(data.table).map(([name, q]) => [`Table II, ${name.replaceAll('_', ' ')}`, q]),
      ...Object.entries(data.distances).map(([name, q]) => [`distances from ${name}`, q]),
    ].map(([name, q]) => h('li', {}, [`${name}: `, h('q', {}, q.quote), ` (${q.locator}) `, link(q.sources[0], 'source')]))),
    h('p', {}, ['The reactor spectrum\u2019s coefficients: ', link(data.spectrum.u235[0].sources[0], 'Mueller et al. 2011'), `, ${data.spectrum.u235[0].locator}. All are in the CSV.`]),
  );

  // Links inside the Atlas stay in the page.
  root.addEventListener('click', (event) => {
    const a = event.target.closest?.('a[href^="/atlas/view/"]');
    if (!a || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    ctx.navigate(state.patchFromLink(a.getAttribute('href')));
  });

  host.setExporter(() => ({
    figures: Object.values(figures).map((x) => x.svg),
    layout: 'row',
    notes: [
      `${got.mode === 'data' ? `Fit of Daya Bay\u2019s 2012 counts (${now.days} days)` : `Projection to ${now.days} days, not data`}; near detectors ${now.near ? 'on' : 'off'}; sin\u00b22\u03b8\u2081\u2083 = ${f4(now.s2)}.`,
      'Simplified: rate only, one average over the energy spectrum, constant reactor power.',
    ],
  }));

  controlsShow();
  draw();

  return {
    update(next) {
      const said = JSON.stringify(next.nearFar ?? null);
      if (said === address) return; // only the year moved
      address = said;
      view = next.nearFar ?? null;
      now = normalize(data, view || {});
      controlsShow();
      draw();
    },
    destroy() {
      destroyed = true;
      window.cancelAnimationFrame(frame);
      window.clearTimeout(slow);
      window.clearTimeout(timer);
      window.clearTimeout(spoken);
    },
  };
}
