// recoils.js — /atlas/view/recoils: would a dark-matter detector have seen it? Set the particle and
// the experiment, see the recoils and the events expected, and put the point on LZ's published limit.
// The physics is recoils-model.js's (its design note says what this page must say); every published
// number, choice and control range is in models/recoils.json (A56). SVG and HTML only.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import { superscript } from './chart.js';
import {
  ZERO_EVENT_90, clampInputs, defaults, downloadRows, limitCurve, maximumEnergy, publishedAt, spectrum, summary,
} from './recoils-model.js';

const CSS_HREF = '/atlas/recoils.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const LOG_STEPS = 1000;
const TABLE_MASSES = [9, 20, 36, 100, 1000, 10000]; // GeV/c2: rows of the limit table
const UNIT = { mass: 'GeV/c²', sigma: 'cm²', exposure: 'tonne days', threshold: 'keV', vesc: 'km/s' };
const STEP = { threshold: 0.1, vesc: 1 };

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

// ------------------------------------------------------------------ numbers as words
/** 3 significant figures; powers of ten outside 0.001 to 100 000. */
function num(x, digits = 3) {
  if (x === 0) return '0';
  if (Math.abs(x) >= 1e5 || Math.abs(x) < 1e-3) {
    const [m, e] = x.toExponential(digits - 1).split('e');
    return `${Number(m)} × 10${superscript(Number(e))}`;
  }
  return Number(x.toPrecision(digits)).toLocaleString('en-US', { maximumFractionDigits: 6 });
}
const cross = (x) => (x == null ? 'cannot see' : `${num(x)} cm²`);
const published = (x) => (x == null ? 'none published' : `${num(x)} cm²`);
function chance(p) {
  if (p < 1e-6) return 'less than 0.0001%';
  if (p > 0.999) return 'more than 99.9%';
  if (p > 0.99) return `${(100 * p).toFixed(1)}%`; // never rounded up to 100%
  return `${num(100 * p, p > 0.01 ? 2 : 1)}%`;
}

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail('There is no such page. “Would a detector have seen it?” is at /atlas/view/recoils.');
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getRecoils(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const base = defaults(data);
  const control = Object.fromEntries(data.controls.map((c) => [c.id, c]));
  const fact = (key) => data.facts[key];
  let view = ctx.recoils ?? null;
  let address = JSON.stringify(view);
  let now = clampInputs(data, view || {});
  let sum = null;
  let curve = null;
  let curveKey = '';
  let timer = 0;
  let curveTimer = 0;
  let spoken = 0;
  let destroyed = false;
  const narrow = window.matchMedia('(max-width: 600px)');

  host.setTitle('Would a detector have seen it?');
  host.setSubtitle(h('span', { class: 'wr-badge', id: 'wr-badge' },
    'A counting estimate, not the LZ analysis: the efficiency shape is read by eye from a figure, and no background is counted.'));

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };
  const LZ = fact('lz_min_limit').sources[0];

  // ------------------------------------------------------------------ controls
  const inputs = {};
  const outputs = {};
  const boxes = {};
  const isLog = (id) => control[id].scale === 'log';
  const toStep = (id, v) => Math.round((LOG_STEPS * Math.log(v / control[id].min)) / Math.log(control[id].max / control[id].min));
  const fromStep = (id, n) => Number((control[id].min * (control[id].max / control[id].min) ** (n / LOG_STEPS)).toPrecision(2));

  /** The two-figure value at step n of a log slider, always past the present value in the direction of the
   *  move: one step is finer than two figures, so a single arrow press could round back to where it was. */
  function stepped(id, n) {
    const way = Math.sign(n - toStep(id, now[id]));
    let v = way ? fromStep(id, n) : now[id];
    for (let at = n + way; way && (v - now[id]) * way <= 0 && at >= 0 && at <= LOG_STEPS; at += way) v = fromStep(id, at);
    return v;
  }

  function slider(id, label) {
    const c = control[id];
    const log = isLog(id);
    const input = h('input', { type: 'range', id: `wr-${id}`, min: log ? 0 : c.min, max: log ? LOG_STEPS : c.max, step: log ? 1 : STEP[id] });
    const out = h('output', { class: 'wr-num', for: `wr-${id}`, id: `wr-${id}-out` });
    input.addEventListener('input', () => change({ [id]: log ? stepped(id, Number(input.value)) : Number(input.value) }));
    inputs[id] = input;
    outputs[id] = out;
    let box = null;
    if (log) {
      box = h('input', { type: 'number', id: `wr-${id}-box`, min: c.min, max: c.max, step: 'any', inputmode: 'decimal', 'aria-label': `${label} in ${c.unit}, typed` });
      box.addEventListener('change', () => {
        change({ [id]: box.value === '' ? null : Number(box.value) }, true);
        box.value = String(now[id]); // what was kept, also when Enter leaves the focus here
      });
      // The browser's own step would add 1, whatever the unit: an arrow key moves as the slider does.
      box.addEventListener('keydown', (event) => {
        const way = { ArrowUp: 1, ArrowDown: -1 }[event.key];
        if (!way) return;
        event.preventDefault();
        change({ [id]: stepped(id, Math.min(LOG_STEPS, Math.max(0, toStep(id, now[id]) + way))) });
        box.value = String(now[id]);
      });
      boxes[id] = box;
    }
    return h('div', { class: 'wr-control' }, [
      h('label', { class: 'wr-label', for: `wr-${id}` }, label), out,
      h('div', { class: 'wr-inputs' }, [input, box]),
    ]);
  }
  const target = h('select', { id: 'wr-target' }, control.target.options.map((id) => h('option', { value: id }, data.targets[id].name)));
  target.addEventListener('change', () => change({ target: target.value }, true));
  const reset = h('button', { type: 'button', class: 'text-btn wr-btn', id: 'wr-reset' }, 'Published case (LZ 2022)');
  reset.addEventListener('click', () => change(Object.fromEntries(data.controls.map((c) => [c.id, null])), true));

  const controls = h('div', { class: 'wr-controls' }, [
    h('fieldset', {}, [h('legend', {}, 'The particle (WIMP)'),
      slider('mass', 'Mass'), slider('sigma', 'Cross-section on one nucleon'), slider('vesc', 'Fastest speed in the galaxy’s halo (escape speed)')]),
    h('fieldset', {}, [h('legend', {}, 'The detector'),
      h('div', { class: 'wr-control' }, [h('label', { class: 'wr-label', for: 'wr-target' }, 'Target'), target]),
      slider('exposure', 'Exposure (mass × time)'), slider('threshold', 'Recoil energy kept half the time (threshold)'), reset]),
  ]);

  // ------------------------------------------------------------------ the answer
  const answer = h('p', { class: 'wr-answer', id: 'wr-answer' });
  const against = h('p', { id: 'wr-against' });
  const warnings = h('ul', { class: 'wr-warnings', id: 'wr-warnings' });
  const stats = {};
  const stat = (id, label) => {
    stats[id] = h('dd', { class: 'wr-num', 'data-value': id });
    return h('div', {}, [h('dt', {}, label), stats[id]]);
  };
  const numbers = h('dl', { class: 'wr-stats' }, [
    stat('events', 'Events expected'),
    stat('none', 'Chance of seeing none'),
    stat('counting', 'Cross-section ruled out by seeing none (90%), counting only'),
    stat('scaled', 'The same, moved onto LZ’s curve'),
    stat('published', 'LZ 2022 published limit at this mass'),
    stat('ratio', 'Counting ÷ published, at LZ’s own case'),
  ]);

  // ------------------------------------------------------------------ the two plots
  const figure = (id, name, legendWords) => {
    const title = s('title', { id: `wr-t-${id}` }, name);
    const desc = s('desc', { id: `wr-d-${id}` });
    const svg = s('svg', { class: 'wr-svg', id: `wr-${id}`, role: 'img', 'aria-labelledby': `wr-t-${id} wr-d-${id}`, 'data-export-figure': '' });
    return { svg, title, desc, figure: h('figure', { class: 'wr-figure' }, [h('figcaption', {}, legendWords), svg]) };
  };
  const spec = figure('spectrum', 'Recoils per keV of recoil energy', 'How hard the nuclei are hit');
  const lim = figure('limit', 'Limit on the cross-section against WIMP mass', 'Your point against the published limit (lower is a stronger limit)');

  /** Frame, ticks and legend; returns the scales and the group clipped to the plot area. */
  function frame(fig, { id, x, y, xTicks, yTicks, xLabel, yLabel, legend }) {
    const W = narrow.matches ? 340 : 560;
    const left = 52; const right = 24; const top = 14 + 17 * legend.length; const bottom = 40;
    const H = top + (narrow.matches ? 240 : 300) + bottom;
    const t = (v, log) => (log ? Math.log10(v) : v);
    const sx = (v) => left + ((t(v, x.log) - t(x.min, x.log)) / (t(x.max, x.log) - t(x.min, x.log))) * (W - left - right);
    const sy = (v) => H - bottom - ((t(v, y.log) - t(y.min, y.log)) / (t(y.max, y.log) - t(y.min, y.log))) * (H - top - bottom);
    fig.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const clip = s('clipPath', { id: `wr-clip-${id}` }, s('rect', { x: left, y: top, width: W - left - right, height: H - top - bottom }));
    const area = s('g', { 'clip-path': `url(#wr-clip-${id})` });
    const parts = [fig.title, fig.desc, clip];
    for (const [v, words] of xTicks) {
      parts.push(s('line', { class: 'wr-grid', x1: sx(v), x2: sx(v), y1: top, y2: H - bottom }),
        s('text', { x: sx(v), y: H - bottom + 14, 'text-anchor': 'middle' }, words));
    }
    for (const [v, words] of yTicks) {
      parts.push(s('line', { class: 'wr-grid', x1: left, x2: W - right, y1: sy(v), y2: sy(v) }),
        s('text', { x: left - 4, y: sy(v) + 4, 'text-anchor': 'end' }, words));
    }
    parts.push(s('rect', { class: 'wr-frame', x: left, y: top, width: W - left - right, height: H - top - bottom }),
      s('text', { class: 'wr-axis', x: (left + W - right) / 2, y: H - 6, 'text-anchor': 'middle' }, xLabel),
      s('text', { class: 'wr-axis', x: 12, y: (top + H - bottom) / 2, 'text-anchor': 'middle', transform: `rotate(-90 12 ${(top + H - bottom) / 2})` }, yLabel));
    legend.forEach(([cls, words], i) => {
      const ly = 14 + 17 * i;
      parts.push(cls === 'wr-point' ? s('circle', { class: cls, cx: left + 12, cy: ly - 4, r: 5 })
        : s('line', { class: cls, x1: left, x2: left + 24, y1: ly - 4, y2: ly - 4 }),
      s('text', { x: left + 30, y: ly }, words));
    });
    parts.push(area);
    fig.svg.replaceChildren(...parts);
    return { sx, sy, area, top, bottom: H - bottom };
  }

  /** A path through the points that have a value; a gap where one is missing. */
  function path(points, sx, sy, cls, floor) {
    let pen = 'M';
    const d = points.map(([px, py]) => {
      if (py == null || !(py > 0)) { pen = 'M'; return ''; }
      const out = `${pen} ${sx(px).toFixed(2)} ${sy(Math.max(py, floor)).toFixed(2)}`;
      pen = 'L';
      return out;
    }).join(' ').trim();
    return s('path', { class: cls, d: d || 'M 0 0' });
  }

  const powers = (lo, hi, every) => Array.from({ length: Math.floor((hi - lo) / every) + 1 }, (_, i) => [10 ** (lo + i * every), `10${superscript(lo + i * every)}`]);

  const spectrumBody = h('tbody', {});
  function drawSpectrum() {
    const points = spectrum(data, now);
    const xMax = Math.min(80, Math.max(maximumEnergy(data, now), 2 * now.threshold));
    const peak = Math.max(...points.map((p) => p.all));
    const top = peak > 0 ? Math.ceil(Math.log10(peak)) : 0;
    const lo = top - 6;
    const gap = xMax > 40 ? 10 : xMax > 15 ? 5 : xMax > 6 ? 2 : 0.5;
    const xTicks = Array.from({ length: Math.floor(xMax / gap) + 1 }, (_, i) => [i * gap, num(i * gap)]);
    const f = frame(spec, {
      id: 'spectrum', x: { min: 0, max: xMax }, y: { min: 10 ** lo, max: 10 ** top, log: true },
      xTicks, yTicks: powers(lo, top, 1), xLabel: 'recoil energy (keV)', yLabel: 'recoils per keV',
      legend: [['wr-all', 'all recoils in the target'], ['wr-kept', 'kept by the detector'], ['wr-mark', 'threshold (half kept)']],
    });
    const floor = 10 ** (lo - 1);
    f.area.append(
      path(points.map((p) => [p.energy, p.all]), f.sx, f.sy, 'wr-all', floor),
      path(points.map((p) => [p.energy, p.kept]), f.sx, f.sy, 'wr-kept', floor),
      s('line', { class: 'wr-mark', x1: f.sx(now.threshold), x2: f.sx(now.threshold), y1: f.top, y2: f.bottom }),
    );
    spec.desc.textContent = `For ${num(now.exposure)} tonne days of ${data.targets[now.target].name.toLowerCase()}, recoils fall with energy; the largest a halo particle can give is ${num(maximumEnergy(data, now))} keV. The detector keeps ${num(sum.events)} of them. The table below has the numbers.`;
    spectrumBody.replaceChildren(...points.filter((_, i) => i % 10 === 4).map((p) => h('tr', {}, [
      h('th', { scope: 'row' }, `${num(p.energy)} keV`), h('td', {}, `${num(p.all)} per keV`), h('td', {}, `${num(p.kept)} per keV`)])));
  }

  const limitBody = h('tbody', {});
  function drawLimit() {
    const lz = data.curve.points;
    const values = [now.sigma, ...lz.map((p) => p[1]), ...curve.flatMap((c) => [c.counting, c.scaled])].filter((v) => v > 0);
    const lo = Math.floor(Math.log10(Math.min(...values)));
    // the weak limits at the lowest masses run off the top: the view is set by the published curve and the point
    const curveFloor = Math.min(...curve.map((c) => c.counting ?? Infinity));
    const high = Math.max(now.sigma, ...lz.map((p) => p[1]), Number.isFinite(curveFloor) ? curveFloor * 100 : 0);
    const hi = Math.max(lo + 5, Math.ceil(Math.log10(high)));
    const c = control.mass;
    const f = frame(lim, {
      id: 'limit', x: { min: c.min, max: c.max, log: true }, y: { min: 10 ** lo, max: 10 ** hi, log: true },
      xTicks: [10, 100, 1000, 10000].map((v) => [v, v.toLocaleString('en-US')]), yTicks: powers(lo, hi, hi - lo > 8 ? 2 : 1),
      xLabel: 'WIMP mass (GeV/c²)', yLabel: 'cross-section (cm²)',
      legend: [['wr-lz', 'LZ 2022 published 90% limit'], ['wr-count', 'counting only, your detector'], ['wr-scaled', 'your detector, moved onto LZ'], ['wr-point', 'your particle']],
    });
    f.area.append(
      path(lz, f.sx, f.sy, 'wr-lz', 10 ** (lo - 1)),
      path(curve.map((r) => [r.mass, r.counting]), f.sx, f.sy, 'wr-count', 10 ** (lo - 1)),
      path(curve.map((r) => [r.mass, r.scaled]), f.sx, f.sy, 'wr-scaled', 10 ** (lo - 1)),
    );
    // outside the clipped area, so that it is whole at the ends of the controls
    lim.svg.append(s('circle', { class: 'wr-point', id: 'wr-you', cx: f.sx(now.mass).toFixed(2), cy: f.sy(now.sigma).toFixed(2), r: 6 }));
    lim.desc.textContent = `Your particle: ${num(now.mass)} GeV/c², ${num(now.sigma)} cm². LZ’s published limit there: ${published(sum.published)}. This detector counting only: ${cross(sum.counting)}. The table below has the numbers.`;
    const masses = [...new Set([...TABLE_MASSES, now.mass])].sort((a, b) => a - b);
    const rows = limitCurve(data, now, masses);
    limitBody.replaceChildren(...rows.map((r) => h('tr', r.mass === now.mass ? { class: 'wr-mine' } : {}, [
      h('th', { scope: 'row' }, `${num(r.mass)} GeV/c²${r.mass === now.mass ? ' (yours)' : ''}`),
      h('td', {}, published(publishedAt(data, r.mass))), h('td', {}, cross(r.counting)), h('td', {}, cross(r.scaled))])));
    lim.svg.dataset.key = curveKey;
  }

  const table = (id, caption, heads, body) => h('details', { class: 'wr-table' }, [
    h('summary', {}, `${caption}, as a table`),
    h('div', { class: 'wr-scroll', tabindex: '0', role: 'region', 'aria-label': caption }, h('table', { id }, [
      h('thead', {}, h('tr', {}, heads.map((words) => h('th', { scope: 'col' }, words)))), body])),
  ]);

  // ------------------------------------------------------------------ the words that follow the controls
  const atCase = () => Object.entries(base).every(([key, v]) => now[key] === v);
  function words() {
    const material = data.targets[now.target].name.toLowerCase();
    const enough = sum.events >= ZERO_EVENT_90;
    const lead = enough ? 'Yes, very likely.' : sum.events < 0.1 ? 'Almost certainly not.' : 'Perhaps, but seeing nothing would not rule it out.';
    answer.replaceChildren(h('strong', {}, lead), ` A detector like LZ made of ${material} expects ${num(sum.events)} events from this particle; the chance that it sees none is ${chance(sum.chanceOfNone)}.`
      + (enough ? ' Seeing none would rule the particle out at 90% confidence, if there were no background.' : ''));
    const real = atCase() ? 'This is LZ’s own case. ' : '';
    let verdict;
    if (sum.published == null) verdict = `LZ 2022 publishes no limit at this mass (its curve runs from ${num(data.curve.points[0][0])} GeV/c²).`;
    else if (Math.abs(now.sigma / sum.published - 1) < 0.01) verdict = 'Your particle sits at the limit LZ 2022 published (to the rounding of the paper’s number).';
    else if (sum.excludedByPublished) verdict = `LZ 2022 excludes this particle: it is ${num(now.sigma / sum.published, 2)} times the published limit.`;
    else verdict = `LZ 2022 does not exclude this particle: it is ${num(now.sigma / sum.published, 2)} times the published limit.`;
    against.replaceChildren(real + verdict + ' That is LZ’s real data, whatever detector you build here. ', link(LZ, 'LZ paper'), '.');
    against.dataset.case = atCase() ? 'published' : 'yours';

    stats.events.textContent = num(sum.events);
    stats.none.textContent = chance(sum.chanceOfNone);
    stats.counting.textContent = cross(sum.counting);
    stats.scaled.textContent = cross(sum.scaled);
    stats.published.textContent = published(sum.published);
    stats.ratio.textContent = num(sum.scale.ratio);

    const warn = [];
    if (now.exposure > 3 * base.exposure) warn.push('Background is taken as zero, but it grows with exposure, and at thousands of tonne days neutrinos from the Sun and the atmosphere recoil too. A real limit would improve more slowly than 1/exposure.');
    if (maximumEnergy(data, now) < 2 * now.threshold) warn.push(`The hardest recoil this particle can give is ${num(maximumEnergy(data, now))} keV, near or below the threshold: the count rests on the tail of the drawn efficiency and on the escape speed.`);
    if (now.target !== 'xe') warn.push(`No such detector is being described: LZ’s xenon efficiency and upper energy edge (${data.choices.efficiency_high_energy.value} keV) are reused for ${material}.`);
    if (sum.counting == null) warn.push('This detector keeps essentially no recoil from this particle: no limit is given.');
    warnings.replaceChildren(...warn.map((w) => h('li', {}, w)));
    warnings.hidden = !warn.length;
  }

  function show() {
    for (const id of Object.keys(inputs)) {
      const v = now[id];
      inputs[id].value = String(isLog(id) ? toStep(id, v) : v);
      const said = `${num(v)} ${UNIT[id]}`;
      outputs[id].textContent = said;
      inputs[id].setAttribute('aria-valuetext', said);
      if (boxes[id] && document.activeElement !== boxes[id]) boxes[id].value = String(v);
    }
    target.value = now.target;
  }

  // The exclusion curve takes a tenth of a second: it is worked out once the controls pause, and
  // only when something it depends on moved.
  function refreshLimit(atOnce) {
    const key = [now.exposure, now.threshold, now.target, now.vesc].join(' ');
    window.clearTimeout(curveTimer);
    if (curve && key === curveKey) { drawLimit(); return; }
    delete lim.svg.dataset.key;
    const run = () => {
      if (destroyed) return;
      curve = limitCurve(data, now);
      curveKey = key;
      drawLimit();
      host.exportChanged();
    };
    if (atOnce) run(); else curveTimer = window.setTimeout(run, 120);
  }

  function draw(atOnce) {
    sum = summary(data, now);
    show();
    words();
    drawSpectrum();
    refreshLimit(atOnce);
    host.exportChanged();
  }

  /** Keep what differs from the published case, in range and short enough for the address. */
  function tidy(said) {
    const all = clampInputs(data, said);
    const out = {};
    for (const [key, v] of Object.entries(all)) {
      const short = typeof v !== 'number' ? v : key === 'threshold' ? Math.round(v * 10) / 10 : key === 'vesc' ? Math.round(v) : Number(v.toPrecision(4));
      if (short !== base[key]) out[key] = short;
    }
    return Object.keys(out).length ? out : null;
  }

  function change(patch, atOnce = false) {
    view = tidy({ ...(view || {}), ...patch });
    now = clampInputs(data, view || {});
    draw(false);
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => {
      host.announce(`${num(sum.events)} events expected, chance of seeing none ${chance(sum.chanceOfNone)}. ${answer.firstChild.textContent}`);
    }, atOnce ? 0 : 600);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      address = JSON.stringify(view);
      state.patchQuietly({ recoils: view });
    }, 250);
  }

  // ------------------------------------------------------------------ taking the numbers away
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const usedSources = () => [...new Set(downloadRows(data, now).flatMap((row) => row.source.split(' ').filter(Boolean)))];
  const reference = (id) => {
    const src = sources.byId?.[id];
    if (!src) return id;
    const r = src.reference || {};
    return [src.title, src.publisher, r.arxiv && `arXiv:${r.arxiv}`, r.doi && `doi:${r.doi}`, src.url].filter(Boolean).join('. ');
  };
  const citationList = () => [
    `HEP Atlas, “Would a detector have seen it?”, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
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
    preamble: ['HEP Atlas: Would a detector have seen it?', `Link: ${where()}`, `Data version: ${data.version}`, `Accessed: ${accessDate()}`,
      'Outputs are this page’s counting estimate (no background, efficiency read by eye), not the LZ analysis. Published rows carry the paper’s own words.'],
    header: ['kind', 'name', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator', 'note'],
    rows: downloadRows(data, now).map((r) => [r.kind, r.name, r.value, r.unit, r.source,
      r.source.split(' ').filter(Boolean).map(reference).join(' ; '), r.quote, r.locator, r.note]),
  });
  const button = (id, label, act) => {
    const el = h('button', { type: 'button', class: 'text-btn wr-btn', id }, label);
    el.addEventListener('click', act);
    return el;
  };
  const actions = h('div', { class: 'wr-actions' }, [
    button('wr-csv', 'Download the numbers (CSV)', () => downloadFile('would-a-detector-have-seen-it.csv', csv(), 'text/csv')),
    button('wr-cite', 'Download the sources (text)', () => downloadFile('would-a-detector-have-seen-it-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('wr-bib', 'Download BibTeX', () => downloadFile('would-a-detector-have-seen-it.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ method, the gap to LZ, what is left out
  const sub = (words) => h('sub', {}, words);
  const sup = (words) => h('sup', {}, words);
  const method = h('section', { class: 'wr-method', 'aria-labelledby': 'wr-method-head' }, [
    h('h3', { id: 'wr-method-head' }, 'The method'),
    h('p', { class: 'wr-formula' }, ['dR/dE = ρ σ', sub('n'), ' A', sup('2'), ' F(E)', sup('2'), ' η(v', sub('min'), ') / (2 m', sub('χ'), ' μ', sub('n'), sup('2'), ')']),
    // the data file's text is the same formula in plain letters, then the words
    h('p', {}, [`In words: ${data.method.text.replace(/^[^:]*: /, '').replace('(eta)', '(η)')} `, link(data.method.sources[0], 'Cerdeño and Green, eq. 17'), '; halo speeds after ',
      link(fact('halo_v0').sources[0], 'the recommended conventions'), '; form factor after ', link(fact('helm_skin').sources[0], 'McCabe'), '.']),
    h('p', {}, ['The events expected are N = exposure × ∫ dR/dE × (chance of keeping that recoil) dE. A Poisson count with mean N is zero with chance e', sup('−N'), `, so seeing none rules out, at 90% confidence, any cross-section that gives N above ln 10 = ${num(ZERO_EVENT_90)}.`]),
  ]);
  const gap = h('section', { class: 'wr-gap', 'aria-labelledby': 'wr-gap-head' }, [h('h3', { id: 'wr-gap-head' }, 'How far this is from LZ’s own result, and why')]);
  function fillGap() {
    const at = (mass) => limitCurve(data, base, [mass])[0].scaled / publishedAt(data, mass);
    const low = data.curve.points.map((point) => point[0]).filter((mass) => mass <= base.mass);
    const above = Math.max(...limitCurve(data, base, low).map((r) => r.scaled / publishedAt(data, r.mass)));
    const fine = Array.from({ length: 41 }, (_, i) => 20 * 5 ** (i / 40));
    const best = limitCurve(data, base, fine).reduce((a, b) => (b.scaled < a.scaled ? b : a));
    const first = summary(data, base);
    gap.append(
      h('p', { id: 'wr-gap-case' }, `At LZ’s case (${fact('lz_min_mass').display}, ${num(base.exposure)} tonne days, ${fact('lz_half_efficiency').value} keV) this page expects ${num(first.events)} events for LZ’s limit of ${num(fact('lz_min_limit').value)} cm², while seeing none needs ${num(ZERO_EVENT_90)}. So counting alone rules out only ${cross(first.counting)}, ${num(first.scale.ratio)} times LZ’s number. The “moved onto LZ” values are the counting ones divided by this factor, fixed there once.`),
      h('p', {}, `LZ does not count events: it fits the size of the signal and the split between light and charge on top of the background (${fact('lz_events_in_window').display}). Between ${data.power_constraint.from} and ${data.power_constraint.to} GeV/c² the paper says background fluctuations gave a limit “substantially smaller than the median expected limit”, and LZ held it one sigma below that median (the power constraint). So at ${fact('lz_min_mass').value} GeV/c² the published limit is partly a lucky fluctuation: the median expected one is ${fact('lz_median_min_limit').display}, weaker than this estimate, and the unconstrained one ${fact('lz_unconstrained_min_limit').display}. At high mass background makes LZ’s limit worth more than ${num(ZERO_EVENT_90)} events.`),
      h('p', { id: 'wr-gap-curve' }, `So, at LZ’s settings, the moved curve lies up to ${num(above, 3)} times above LZ’s from ${num(data.curve.points[0][0])} to ${num(base.mass)} GeV/c², below it at higher masses, and falls to ${num(at(1000), 2)} of it by 1000 GeV/c². Its lowest point is near ${num(best.mass, 2)} GeV/c² and very flat.`),
    );
  }
  const omitted = h('section', { class: 'wr-left', 'aria-labelledby': 'wr-left-head' }, [
    h('h3', { id: 'wr-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'Background, and telling it apart from a signal by the sizes of the light and charge pulses.',
      'Energy resolution and fluctuations near the threshold: the efficiency is a smoothed step drawn by eye after LZ’s Figure 2. The paper prints only the energy kept half the time.',
      'The likelihood fit and the power constraint.',
      'The Earth’s motion through the year (the date is fixed at 9 March).',
      'Isotopes (one average mass number), spin-dependent couplings, and different couplings to protons and neutrons.',
      'Clumps and streams in the halo: it is taken as a smooth Maxwellian.',
      'The threshold control moves only the rise of the efficiency; the upper edge of the search window stays where LZ has it.',
    ].map((text) => h('li', {}, text))),
  ]);

  const root = h('div', { class: 'wr-page' }, [
    h('p', { class: 'wr-intro' }, 'Dark matter particles from our galaxy would now and then knock a nucleus. Choose a particle and a detector: how many knocks would it have recorded?'),
    controls, answer, against, warnings, numbers,
    h('div', { class: 'wr-plots' }, [
      h('div', {}, [spec.figure, table('wr-spectrum-table', 'The recoil spectrum', ['Recoil energy', 'All recoils', 'Kept'], spectrumBody)]),
      h('div', {}, [lim.figure, table('wr-limit-table', 'The limits', ['WIMP mass', 'LZ 2022', 'Counting only', 'Moved onto LZ'], limitBody)]),
    ]),
    actions, gap, method, omitted,
    h('p', { class: 'wr-links' }, [h('a', { href: '/atlas/view/model/lz' }, 'Walk into LZ in 3D'), ' · ', h('a', { href: '/atlas/view/shaft' }, 'Why such detectors go deep underground')]),
  ]);
  host.body.append(root);

  const sourced = (name, q) => h('li', {}, [`${name}: ${q.display}. `, h('q', {}, q.quote), ` (${q.locator}) `, link(q.sources[0], 'source')]);
  host.method.append(
    h('p', {}, 'Every published value used:'),
    h('ul', {}, [
      ...Object.entries(data.facts).map(([key, f]) => sourced(key.replace(/_/g, ' '), f)),
      ...Object.values(data.targets).map((t) => sourced(`atomic mass of ${t.name.toLowerCase()}`, t.atomic_mass)),
    ]),
    h('p', {}, [`The published curve: ${data.curve.label} (${data.curve.locator}) `, link(data.curve.sources[0], 'source')]),
    h('p', {}, 'Our own choices (no source):'),
    h('ul', {}, Object.entries(data.choices).map(([key, c]) => h('li', {}, `${key.replace(/_/g, ' ')}: ${c.value} ${c.unit}. ${c.why}`))),
  );

  // Links inside the Atlas stay in the page.
  root.addEventListener('click', (event) => {
    const a = event.target.closest?.('a[href^="/atlas/view/"]');
    if (!a || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    ctx.navigate(state.patchFromLink(a.getAttribute('href')));
  });

  host.setExporter(() => ({
    figures: [spec.svg, lim.svg],
    layout: 'row',
    notes: [
      `WIMP of ${num(now.mass)} GeV/c², ${num(now.sigma)} cm²; ${num(now.exposure)} tonne days of ${data.targets[now.target].name.toLowerCase()}, threshold ${num(now.threshold)} keV: ${num(sum.events)} events expected.`,
      'A counting estimate, not the LZ analysis: efficiency read by eye, no background.',
    ],
  }));

  const redraw = () => draw(true);
  narrow.addEventListener('change', redraw);
  draw(true);
  fillGap();

  return {
    update(next) {
      const said = JSON.stringify(next.recoils ?? null);
      if (said === address) return; // only the year moved
      address = said;
      view = next.recoils ?? null;
      now = clampInputs(data, view || {});
      draw(true);
    },
    destroy() {
      destroyed = true;
      narrow.removeEventListener('change', redraw);
      window.clearTimeout(timer);
      window.clearTimeout(curveTimer);
      window.clearTimeout(spoken);
    },
  };
}
