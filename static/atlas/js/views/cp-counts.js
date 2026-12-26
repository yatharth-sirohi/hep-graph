// cp-counts.js — /atlas/view/cp-counts: how many electron neutrinos and antineutrinos T2K and NOvA
// should see for a chosen CP phase, mass ordering, mixing angle, exposure and rock density, drawn
// against what they counted. The arithmetic is cp-counts-model.js's; every number is in
// models/cp-counts.json (A61). SVG and HTML only.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import {
  CONTROLS, EXPERIMENTS, EXPERIMENT_NAMES, MAX_EXPOSURE_NEEDED, MODES, ORDERINGS, PHASES,
  counts, downloadRows, ellipse, normaliseInputs, observation, presets, probabilities,
  publishedComparison, pulls, referencePhases, separation,
} from './cp-counts-model.js';

const CSS_HREF = '/atlas/cp-counts.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const W = 360; const H = 320; const LEFT = 48; const RIGHT = 12; const TOP = 30; const BOTTOM = 46;
const CSV_HEADER = ['kind', 'name', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator'];
const ORDER_WORDS = { no: 'normal ordering', io: 'inverted ordering' };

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

const n1 = (v) => v.toFixed(1);
const num = (v) => String(Number(v.toFixed(3))).replace('-', '\u2212');
const phaseText = (d) => `${num(d)}\u00b0`;
const signed = (v) => `${v < 0 ? '\u2212' : '+'}${Math.abs(v).toFixed(1)}`;
const times = (f) => (f < 10 ? f.toFixed(1) : String(Math.round(f)));

// Round tick values covering [lo, hi].
function ticks(lo, hi) {
  const raw = (hi - lo) / 4;
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * unit).find((v) => v >= raw);
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

function span(values) {
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (hi - lo < 1) { lo -= 0.5; hi += 0.5; }
  const pad = (hi - lo) * 0.09;
  return [Math.max(0, lo - pad), hi + pad];
}

// The mark of each reference phase: circle, square, diamond, triangle.
function mark(delta, x, y, cls) {
  const attrs = { class: cls, 'data-phase': delta };
  if (delta === -90) return s('circle', { ...attrs, cx: x, cy: y, r: 4.5 });
  if (delta === 0) return s('rect', { ...attrs, x: x - 4, y: y - 4, width: 8, height: 8 });
  if (delta === 90) return s('path', { ...attrs, d: `M ${x} ${y - 6} L ${x + 6} ${y} L ${x} ${y + 6} L ${x - 6} ${y} Z` });
  return s('path', { ...attrs, d: `M ${x} ${y - 6} L ${x + 5.5} ${y + 4} L ${x - 5.5} ${y + 4} Z` });
}

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail('There is no such page. \u201cCP violation or mass ordering?\u201d is at /atlas/view/cp-counts.');
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getCpCounts(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const fact = (key) => data.facts[key];
  const value = (key) => fact(key).value;
  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };
  const cases = presets(data);
  const BADGE = `One energy per experiment (T2K ${value('t2k_energy')}, NOvA ${value('nova_energy')} GeV), scaled to the experiment\u2019s own prediction. Not a simulation of its spectrum.`;
  let view = ctx.cpCounts ?? null;
  let address = JSON.stringify(view);
  let now = normaliseInputs(view || {});
  let urlTimer = 0;
  let needTimer = 0;
  let spoken = 0;
  let needKey = null;
  let destroyed = false;

  host.setTitle('CP violation or mass ordering?');
  host.setSubtitle(h('span', { class: 'cp-badge', id: 'cp-badge' }, BADGE));

  // ------------------------------------------------------------------ controls
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn cp-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };
  const range = (id, c) => h('input', { type: 'range', id, min: c.min, max: c.max, step: c.step });
  const field = (label, input, out) => h('div', { class: 'cp-control' }, [h('label', { class: 'cp-label', for: input.id }, label), input, out]);
  const output = (id) => h('output', { class: 'cp-num', for: id });
  const deltaRange = range('cp-delta', CONTROLS.delta);
  const ordering = h('select', { id: 'cp-ordering' }, ORDERINGS.map((o) => h('option', { value: o }, o === 'no' ? 'normal' : 'inverted')));
  const thetaRange = range('cp-theta', CONTROLS.sin2Theta23);
  const exposureRange = range('cp-exposure', CONTROLS.exposure);
  const density = h('input', {
    type: 'number', id: 'cp-density', min: CONTROLS.density.min, max: CONTROLS.density.max, step: 'any', inputmode: 'decimal', placeholder: 'own', 'aria-describedby': 'cp-density-words',
  });
  const live = h('p', { class: 'cp-live cp-num', id: 'cp-live' });
  const deltaOut = output('cp-delta');
  const thetaOut = output('cp-theta');
  const exposureOut = output('cp-exposure');
  const potWords = h('p', { class: 'cp-small', id: 'cp-pot' });
  const densityWords = h('p', { class: 'cp-small', id: 'cp-density-words' });

  deltaRange.addEventListener('input', () => change({ delta: Number(deltaRange.value) }));
  ordering.addEventListener('change', () => change({ ordering: ordering.value }, true));
  thetaRange.addEventListener('input', () => change({ sin2Theta23: Number(thetaRange.value) }));
  exposureRange.addEventListener('input', () => change({ exposure: Number(exposureRange.value) }));
  density.addEventListener('input', () => {
    if (density.validity.badInput) return; // half typed
    change({ density: density.value === '' ? null : Number(density.value) });
  });
  density.addEventListener('change', () => { density.value = now.density ?? ''; });

  const presetButtons = cases.map((c) => button(`cp-preset-${c.id}`, c.label, () => replace(c.inputs)));
  const controls = h('div', { class: 'cp-controls' }, [
    h('fieldset', {}, [h('legend', {}, 'Nature\u2019s choice'), live,
      field('CP phase \u03b4', deltaRange, deltaOut),
      field('sin\u00b2 \u03b8\u2082\u2083', thetaRange, thetaOut),
      h('label', { class: 'cp-inline' }, [h('span', {}, 'Mass ordering'), ordering])]),
    h('fieldset', {}, [h('legend', {}, 'The experiment'),
      field('Exposure, times the published one', exposureRange, exposureOut), potWords,
      h('div', { class: 'cp-row' }, [h('label', { class: 'cp-inline' }, [h('span', {}, 'Rock density, g/cm\u00b3'), density]),
        button('cp-own', 'Paper\u2019s own', () => change({ density: null }, true)),
        button('cp-vacuum', 'No rock (0)', () => change({ density: 0 }, true))]),
      densityWords]),
  ]);
  const presetRow = h('div', { class: 'cp-row', role: 'group', 'aria-label': 'Published cases' }, [h('span', {}, 'Published cases:'), ...presetButtons]);

  // ------------------------------------------------------------------ the two planes
  const panels = EXPERIMENTS.map((x) => {
    const name = EXPERIMENT_NAMES[x];
    const title = s('title', { id: `cp-t-${x}` }, `${name}: electron neutrino and antineutrino events`);
    const desc = s('desc', { id: `cp-d-${x}` });
    const svg = s('svg', { class: 'cp-svg', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-labelledby': `cp-t-${x} cp-d-${x}`, 'data-export-figure': '', 'data-experiment': x });
    const words = h('div', { class: 'cp-words' });
    return { x, name, title, desc, svg, words, figure: h('figure', { class: 'cp-panel', 'data-panel': x }, [svg, words]) };
  });

  const swatch = (cls, words, shape) => h('li', {}, [s('svg', { class: 'cp-svg cp-swatch', viewBox: '0 0 24 16', 'aria-hidden': 'true' }, shape(cls)), ' ', words]);
  const line = (cls) => s('line', { class: cls, x1: 1, x2: 23, y1: 8, y2: 8 });
  const legend = h('ul', { class: 'cp-legend', 'aria-label': 'Key to the drawings' }, [
    swatch('cp-ellipse cp-no', 'normal ordering, \u03b4 going round', line),
    swatch('cp-ellipse cp-io', 'inverted ordering', line),
    ...PHASES.map((d) => swatch('cp-mark', `\u03b4 = ${phaseText(d)}`, (cls) => mark(d, 12, 8, cls))),
    swatch('cp-you', 'your point', (cls) => s('circle', { class: cls, cx: 12, cy: 8, r: 6 })),
    swatch('cp-spread', 'its counting spread, \u00b1\u221aN', (cls) => s('ellipse', { class: cls, cx: 12, cy: 8, rx: 10, ry: 6 })),
    swatch('cp-data', 'counted, \u00b1\u221aN', (cls) => s('path', { class: cls, d: 'M 4 8 H 20 M 12 2 V 14' })),
    swatch('cp-paper', 'the paper\u2019s own prediction', (cls) => s('path', { class: cls, d: 'M 7 3 L 17 13 M 17 3 L 7 13' })),
  ]);

  // The paper's printed points: T2K's Table 9 at four phases, NOvA's best fit.
  const paperPoints = (x) => (x === 't2k'
    ? PHASES.map((d) => {
      const key = { '-90': 'm90', 0: '0', 90: 'p90', 180: '180' }[d];
      return { delta: d, nu: value(`t2k_predicted_nu_${key}`), antinu: value(`t2k_predicted_antinu_${key}`) };
    })
    : [{ delta: cases[1].inputs.delta, nu: value('nova_predicted_nu'), antinu: value('nova_predicted_antinu') }]);

  function drawPanel(panel) {
    const { x, name } = panel;
    const curves = Object.fromEntries(ORDERINGS.map((o) => [o, ellipse(data, x, now, o)]));
    const you = counts(data, x, now);
    const published = now.exposure === 1;
    const seen = published ? observation(data, x) : null;
    const paper = published ? paperPoints(x) : [];
    const all = (mode) => [
      ...ORDERINGS.flatMap((o) => curves[o].map((p) => p[mode])),
      you[mode] - Math.sqrt(you[mode]), you[mode] + Math.sqrt(you[mode]),
      ...(seen ? [seen[mode].n - seen[mode].error, seen[mode].n + seen[mode].error] : []),
      ...paper.map((p) => p[mode]),
    ];
    const [x0, x1] = span(all('nu'));
    const [y0, y1] = span(all('antinu'));
    const X = (v) => Number((LEFT + ((v - x0) / (x1 - x0)) * (W - LEFT - RIGHT)).toFixed(2));
    const Y = (v) => Number((H - BOTTOM - ((v - y0) / (y1 - y0)) * (H - TOP - BOTTOM)).toFixed(2));
    const parts = [panel.title, panel.desc,
      s('text', { class: 'cp-head', x: 8, y: 18 }, name),
      s('text', { class: 'cp-stamp', x: W - RIGHT, y: 18, 'text-anchor': 'end' }, 'Model: one energy'),
      ...ticks(x0, x1).flatMap((v) => [s('line', { class: 'cp-grid', x1: X(v), x2: X(v), y1: TOP, y2: H - BOTTOM }),
        s('text', { class: 'cp-tick', x: X(v), y: H - BOTTOM + 15, 'text-anchor': 'middle' }, String(v))]),
      ...ticks(y0, y1).flatMap((v) => [s('line', { class: 'cp-grid', x1: LEFT, x2: W - RIGHT, y1: Y(v), y2: Y(v) }),
        s('text', { class: 'cp-tick', x: LEFT - 5, y: Y(v) + 4, 'text-anchor': 'end' }, String(v))]),
      s('line', { class: 'cp-axis', x1: LEFT, x2: W - RIGHT, y1: H - BOTTOM, y2: H - BOTTOM }),
      s('line', { class: 'cp-axis', x1: LEFT, x2: LEFT, y1: TOP, y2: H - BOTTOM }),
      s('text', { class: 'cp-tick', x: (LEFT + W - RIGHT) / 2, y: H - 8, 'text-anchor': 'middle' }, '\u03bd\u2091 events (neutrino beam)'),
      s('text', { class: 'cp-tick', transform: `rotate(-90)`, x: -(TOP + H - BOTTOM) / 2, y: 12, 'text-anchor': 'middle' }, '\u03bd\u0305\u2091 events (antineutrino beam)'),
    ];
    for (const o of ORDERINGS) {
      parts.push(s('path', { class: `cp-ellipse cp-${o}`, 'data-ordering': o, d: curves[o].map((p, i) => `${i ? 'L' : 'M'} ${X(p.nu)} ${Y(p.antinu)}`).join(' ') }));
      for (const d of PHASES) {
        const at = counts(data, x, { ...now, ordering: o, delta: d });
        parts.push(mark(d, X(at.nu), Y(at.antinu), `cp-mark cp-mark-${o}`));
      }
    }
    for (const p of paper) {
      const [cx, cy] = [X(p.nu), Y(p.antinu)];
      parts.push(s('path', { class: 'cp-paper', d: `M ${cx - 5} ${cy - 5} L ${cx + 5} ${cy + 5} M ${cx + 5} ${cy - 5} L ${cx - 5} ${cy + 5}` }));
    }
    if (seen) {
      const { nu, antinu } = seen;
      parts.push(s('path', { class: 'cp-data', 'data-observed': `${nu.n},${antinu.n}`, d: `M ${X(nu.n - nu.error)} ${Y(antinu.n)} H ${X(nu.n + nu.error)} M ${X(nu.n)} ${Y(antinu.n - antinu.error)} V ${Y(antinu.n + antinu.error)}` }),
        s('circle', { class: 'cp-data-dot', cx: X(nu.n), cy: Y(antinu.n), r: 3.5 }));
    }
    const rx = Math.abs(X(you.nu + Math.sqrt(you.nu)) - X(you.nu));
    const ry = Math.abs(Y(you.antinu + Math.sqrt(you.antinu)) - Y(you.antinu));
    parts.push(s('ellipse', { class: 'cp-spread', cx: X(you.nu), cy: Y(you.antinu), rx: rx.toFixed(2), ry: ry.toFixed(2) }),
      s('circle', { class: 'cp-you', cx: X(you.nu), cy: Y(you.antinu), r: 8 }),
      s('circle', { class: 'cp-you-dot', cx: X(you.nu), cy: Y(you.antinu), r: 2 }));
    panel.desc.textContent = `Two closed curves, one for each mass ordering, traced as the CP phase goes round. Your point (${ORDER_WORDS[now.ordering]}, phase ${phaseText(now.delta)}) expects ${n1(you.nu)} neutrino and ${n1(you.antinu)} antineutrino events.${seen ? ` ${name} counted ${seen.nu.n} and ${seen.antinu.n}.` : ' The counts are hidden: they belong to the published exposure.'} The axes do not start at zero.`;
    panel.svg.replaceChildren(...parts);
    fill(panel, you, seen);
  }

  function fill(panel, you, seen) {
    const { x, name } = panel;
    const p = probabilities(data, x, now);
    const rows = [
      ['Expected \u03bd\u2091 events', n1(you.nu), 'nu'],
      ['Expected \u03bd\u0305\u2091 events', n1(you.antinu), 'antinu'],
      [`${name} counted`, seen ? `${seen.nu.n} and ${seen.antinu.n}` : 'hidden at this exposure', 'counted'],
      ['Appearance probability, \u03bd and \u03bd\u0305', `${(100 * p.nu).toFixed(2)}% and ${(100 * p.antinu).toFixed(2)}%`, 'probability'],
    ];
    if (seen) {
      const off = pulls(data, x, now);
      rows.push(['Data minus expected, in counting errors \u221aN', `\u03bd ${signed(off.nu)}, \u03bd\u0305 ${signed(off.antinu)}`, 'pulls']);
    }
    const words = [h('dl', {}, rows.map(([dt, dd, key]) => h('div', {}, [h('dt', {}, dt), h('dd', { class: 'cp-num', 'data-value': key }, dd)])))];
    if (!seen) words.push(h('p', { class: 'cp-warn' }, `What ${name} counted belongs to its published exposure, so it is not set against this prediction.`));
    panel.words.replaceChildren(...words);
  }

  // ------------------------------------------------------------------ the verdict and the reading
  const verdict = h('p', { class: 'cp-verdict', id: 'cp-verdict' });
  const same = (a, b) => Object.keys(CONTROLS).every((k) => a[k] === b[k]);

  function judge() {
    const which = cases.find((c) => same(now, c.inputs));
    verdict.dataset.published = which ? which.id : 'no';
    if (which?.id === 't2k') {
      const you = counts(data, 't2k', now);
      verdict.replaceChildren('Published case, T2K at \u03b4 = \u221290\u00b0: this page expects ', h('strong', {}, `${you.nu.toFixed(2)} and ${you.antinu.toFixed(2)}`),
        ' events; T2K\u2019s own Table 9 prints ', h('strong', {}, `${value('t2k_predicted_nu_m90')} and ${value('t2k_predicted_antinu_m90')}`),
        ' (', link(fact('t2k_predicted_nu_m90').sources[0], 'T2K 2023'), `). T2K counted ${value('t2k_observed_nu')} and ${value('t2k_observed_antinu')}.`);
    } else if (which?.id === 'nova') {
      verdict.replaceChildren('Published case, NOvA\u2019s best fit: ', h('strong', {}, `${value('nova_predicted_nu')} and ${value('nova_predicted_antinu')}`),
        ' events, the paper\u2019s own prediction (this page is scaled to it, so it agrees by construction) (',
        link(fact('nova_predicted_nu').sources[0], 'NOvA 2022'), `). NOvA counted ${value('nova_observed_nu')} and ${value('nova_observed_antinu')}.`);
    } else verdict.replaceChildren('You have left the published cases. The buttons below bring them back.');
  }

  const need = h('div', { class: 'cp-need', id: 'cp-need', 'data-ready': 'no' });
  const NEED_WHO = ['t2k', 'nova', 'both'];
  const whoName = (x) => EXPERIMENT_NAMES[x] ?? 'Both together';
  function needRows() {
    const found = separation(data, now);
    const conserving = [0, 180, -180].includes(now.delta);
    const words = (f, what) => {
      if (what === 'cp' && conserving) return 'this point conserves CP';
      if (f == null) return `more than ${MAX_EXPOSURE_NEEDED.toLocaleString('en-US')}\u00d7`;
      return `${times(f)}\u00d7`;
    };
    need.replaceChildren(
      h('h3', {}, `How much data would settle it at ${found.sigmas}\u03c3?`),
      h('p', { class: 'cp-small' }, 'Exposure, as a multiple of each experiment\u2019s published one, at which counting errors alone separate your point from the alternative. \u03b8\u2082\u2083 is held and systematic errors are ignored, so the real need is larger.'),
      h('table', { class: 'cp-table', id: 'cp-need-table' }, [
        h('thead', {}, h('tr', {}, ['Experiment', 'From CP conservation', 'From the other ordering'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, NEED_WHO.map((x) => h('tr', { 'data-need': x }, [h('th', { scope: 'row' }, whoName(x)),
          h('td', { 'data-what': 'cp' }, words(found.cp[x], 'cp')), h('td', { 'data-what': 'ordering' }, words(found.ordering[x], 'ordering'))]))),
      ]),
    );
    need.dataset.ready = 'yes';
  }
  // The search takes a fifth of a second: it waits for the slider to rest.
  function wantNeed(atOnce) {
    const key = JSON.stringify([now.delta, now.ordering, now.sin2Theta23, now.density]);
    if (key === needKey) return;
    needKey = key;
    need.dataset.ready = 'no';
    window.clearTimeout(needTimer);
    if (atOnce) needRows(); else needTimer = window.setTimeout(() => { if (!destroyed) needRows(); }, 250);
  }

  // ------------------------------------------------------------------ the table
  const tbody = h('tbody', {});
  const HEADS = ['Case', ...EXPERIMENTS.flatMap((x) => MODES.map((m) => `${EXPERIMENT_NAMES[x]} ${m === 'nu' ? '\u03bd\u2091' : '\u03bd\u0305\u2091'}`))];
  const table = h('div', { class: 'cp-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'cp-table-caption' }, h('table', { class: 'cp-table', id: 'cp-table' }, [
    h('caption', { id: 'cp-table-caption' }, 'The drawings as numbers: events at your \u03b8\u2082\u2083, exposure and rock density'),
    h('thead', {}, h('tr', {}, HEADS.map((t) => h('th', { scope: 'col' }, t)))),
    tbody,
  ]));
  function drawTable() {
    const row = (id, label, cells) => h('tr', { 'data-row': id }, [h('th', { scope: 'row' }, label), ...cells.map((v) => h('td', {}, v))]);
    const pair = (get) => EXPERIMENTS.flatMap((x) => { const at = get(x); return at ? [at.nu, at.antinu] : ['\u2013', '\u2013']; });
    const fixed = (at) => ({ nu: n1(at.nu), antinu: n1(at.antinu) });
    const rows = [row('you', 'Your point', pair((x) => fixed(counts(data, x, now))))];
    for (const o of ORDERINGS) {
      const at = Object.fromEntries(EXPERIMENTS.map((x) => [x, referencePhases(data, x, { ...now, ordering: o })]));
      PHASES.forEach((d, i) => rows.push(row(`${o}:${d}`, `${o === 'no' ? 'Normal' : 'Inverted'}, \u03b4 = ${phaseText(d)}`, pair((x) => fixed(at[x][i].counts)))));
    }
    if (now.exposure === 1) rows.push(row('data', 'Counted', pair((x) => ({ nu: value(`${x}_observed_nu`), antinu: value(`${x}_observed_antinu`) }))));
    tbody.replaceChildren(...rows);
  }

  function draw(atOnce = false) {
    panels.forEach(drawPanel);
    judge();
    drawTable();
    wantNeed(atOnce);

    live.textContent = `Expected \u03bd\u2091 and \u03bd\u0305\u2091 events: ${EXPERIMENTS.map((x) => { const c = counts(data, x, now); return `${EXPERIMENT_NAMES[x]} ${n1(c.nu)} and ${n1(c.antinu)}`; }).join('; ')}.`;
    deltaRange.value = String(now.delta);
    deltaRange.setAttribute('aria-valuetext', `${now.delta} degrees`);
    deltaOut.textContent = phaseText(now.delta);
    thetaRange.value = String(now.sin2Theta23);
    thetaOut.textContent = num(now.sin2Theta23);
    ordering.value = now.ordering;
    exposureRange.value = String(now.exposure);
    exposureRange.setAttribute('aria-valuetext', `${num(now.exposure)} times the published exposure`);
    exposureOut.textContent = `${num(now.exposure)}\u00d7`;
    potWords.textContent = `Protons on target, in units of 10\u00b2\u2070 (\u03bd beam + \u03bd\u0305 beam): ${EXPERIMENTS.map((x) => `${EXPERIMENT_NAMES[x]} ${MODES.map((m) => num(Number((now.exposure * value(`${x}_pot_${m}`)).toFixed(1)))).join(' + ')}`).join('; ')}.`;
    if (document.activeElement !== density) density.value = now.density ?? '';
    densityWords.textContent = now.density == null
      ? `Empty: each paper\u2019s own density, T2K ${value('t2k_density')} and NOvA ${value('nova_density')} g/cm\u00b3.`
      : now.density === 0 ? 'No matter effect: the neutrinos travel as if through empty space.' : `${num(now.density)} g/cm\u00b3 for both beams.`;
    host.exportChanged();
  }

  // ------------------------------------------------------------------ state and the address
  function store() {
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => {
      if (destroyed) return;
      address = JSON.stringify(view);
      state.patchQuietly({ cpCounts: view });
    }, 250);
  }
  // Only what differs from the opening case goes into the address.
  function said(inputs) {
    const out = {};
    for (const [name, c] of Object.entries(CONTROLS)) if (inputs[name] !== c.initial) out[name] = inputs[name];
    return Object.keys(out).length ? out : null;
  }
  function replace(inputs, atOnce = true) {
    now = normaliseInputs(inputs);
    for (const name of ['delta', 'sin2Theta23', 'exposure', 'density']) if (now[name] != null) now[name] = Number(now[name].toFixed(3));
    view = said(now);
    draw();
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => {
      host.announce(EXPERIMENTS.map((x) => { const c = counts(data, x, now); return `${EXPERIMENT_NAMES[x]} expects ${n1(c.nu)} neutrino and ${n1(c.antinu)} antineutrino events.`; }).join(' '));
    }, atOnce ? 0 : 600);
    store();
  }
  const change = (patch, atOnce = false) => replace({ ...now, ...patch }, atOnce);

  // ------------------------------------------------------------------ taking the numbers away
  const usedSources = () => [...new Set(Object.values(data.facts).flatMap((f) => f.sources))].sort();
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const reference = (id) => {
    const src = sources.byId?.[id];
    const r = src?.reference || {};
    return [data.references[id] || src?.title || id, r.doi ? `doi:${r.doi}` : null, src?.url].filter(Boolean).join(', ');
  };
  const citationList = () => [
    `HEP Atlas, \u201cCP violation or mass ordering?\u201d, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...usedSources().map((id, i) => `[${i + 1}] ${reference(id)}`),
  ].join('\n');
  const bibtex = () => `${usedSources().map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    if (made.ok) return made.text.trim();
    // A web table with neither a DOI nor an arXiv number: cited by its address.
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},\n  year = {${String(src.date || src.accessed).slice(0, 4)}},\n  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const csv = () => buildCsv({
    preamble: ['HEP Atlas: CP violation or mass ordering, T2K and NOvA event counts', `Link: ${where()}`, `Data version: ${data.version}`, `Accessed: ${accessDate()}`,
      `Outputs are this page\u2019s estimates. ${BADGE} Published rows carry the paper\u2019s own words.`],
    header: CSV_HEADER,
    rows: downloadRows(data, now).map((r) => [r.kind, r.name, r.value, r.unit, r.source, r.paper, r.quote, r.locator]),
  });
  const actions = h('div', { class: 'cp-row cp-actions' }, [
    button('cp-csv', 'Download the numbers (CSV)', () => downloadFile('t2k-nova-event-counts.csv', csv(), 'text/csv')),
    button('cp-cite', 'Download the sources (text)', () => downloadFile('t2k-nova-event-counts-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('cp-bib', 'Download BibTeX', () => downloadFile('t2k-nova-event-counts.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the method, and what is left out
  const method = h('section', { class: 'cp-method', 'aria-labelledby': 'cp-method-head' }, [
    h('h3', { id: 'cp-method-head' }, 'The method'),
    h('p', {}, ['The chance that a muon neutrino arrives as an electron neutrino: P = sin\u00b2\u03b8\u2082\u2083 sin\u00b22\u03b8\u2081\u2083 sin\u00b2((1\u2212A)\u0394)/(1\u2212A)\u00b2 + \u03b1 J cos(\u03b4+\u0394) [sin A\u0394/A] [sin(1\u2212A)\u0394/(1\u2212A)] + \u03b1\u00b2 cos\u00b2\u03b8\u2082\u2083 sin\u00b22\u03b8\u2081\u2082 [sin A\u0394/A]\u00b2, with \u0394 = \u0394m\u00b2\u2083\u2081L/4E, \u03b1 = \u0394m\u00b2\u2082\u2081/\u0394m\u00b2\u2083\u2081, J = sin2\u03b8\u2081\u2082 sin2\u03b8\u2082\u2083 sin2\u03b8\u2081\u2083 cos\u03b8\u2081\u2083 and A = 2\u221a2 G', h('sub', {}, 'F'), ' n\u2091 E/\u0394m\u00b2\u2083\u2081, the push of the rock\u2019s electrons (n\u2091 of them per volume), which changes sign with the ordering. For antineutrinos \u03b4 and A change sign. ',
      link(fact('t2k_predicted_nu_m90').sources[0], 'T2K 2023, Eq. 1'), '.']),
    h('p', {}, 'Events = exposure \u00d7 (background + right-sign signal \u00d7 P/P\u2080 + wrong-sign signal \u00d7 P\u0305/P\u0305\u2080): each experiment\u2019s own predicted numbers, scaled by how the probability changes from the point where it computed them.'),
    h('p', { class: 'cp-small' }, 'Checked by HEP Atlas against its own exact three-flavour calculation in rock of constant density, this formula is within 2% (T2K) and 3% (NOvA) at the papers\u2019 densities, and within 3% and 4% at 5 g/cm\u00b3. The counts are less certain than that away from the published points, because one energy stands for the whole spectrum.'),
  ]);
  const compared = publishedComparison(data);
  const worst = (mode) => (Math.ceil(10 * Math.max(...compared.filter((c) => c.mode === mode).map((c) => Math.abs(c.difference)))) / 10).toFixed(1); // rounded up: "within"
  const check = h('p', { class: 'cp-small', id: 'cp-check' }, `How close it comes to the paper: against T2K\u2019s Table 9 at its four phases the model is within ${worst('nu')} events in neutrino mode and ${worst('antinu')} in antineutrino mode (phase 0 sets the scale). NOvA\u2019s best fit agrees by construction.`);
  const omitted = h('section', { class: 'cp-left', 'aria-labelledby': 'cp-left-head' }, [
    h('h3', { id: 'cp-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'The energy spectrum and its shape, which carries information on cos \u03b4.',
      'Detection efficiency.',
      `Systematic uncertainties: T2K quotes ${fact('t2k_systematic_nu').display} and ${fact('t2k_systematic_antinu').display} for these two samples (2023 paper, Table 10).`,
      'The small oscillation of the beam\u2019s own \u03bd\u2091 and of other backgrounds, which are held fixed.',
      'T2K\u2019s sample with a ring and a decay electron.',
      'NOvA\u2019s bins in purity and energy.',
      'Fitting \u03b8\u2082\u2083 and \u0394m\u00b2 together with \u03b4: the separation figures hold them fixed, so they are optimistic.',
      'The muon-neutrino disappearance data, which constrain \u03b8\u2082\u2083.',
      'sin\u00b2\u03b8\u2081\u2083 is not a control: reactor experiments fix it far better than these beams can, and each experiment keeps the value its paper uses.',
      'T2K\u2019s background and right and wrong-sign split come from its 2021 analysis; the 2023 paper prints totals only.',
      'NOvA prints a different \u0394m\u00b2\u2083\u2082 for each octant, so its counts step slightly at sin\u00b2\u03b8\u2082\u2083 = 0.5.',
    ].map((words) => h('li', {}, words))),
  ]);

  const root = h('div', { class: 'cp-page' }, [
    h('p', { class: 'cp-intro' }, 'T2K and NOvA send muon neutrinos, then antineutrinos, through rock and count electron neutrinos at the far end. The CP phase and the mass ordering both move those two counts. Change them and see where the two can be told apart.'),
    verdict,
    presetRow,
    h('div', { class: 'cp-stage' }, [controls,
      h('div', { class: 'cp-plots' }, [h('div', { class: 'cp-panels' }, panels.map((p) => p.figure)), legend])]),
    need,
    check,
    actions, table, method, omitted,
    h('p', { class: 'cp-links' }, ['The experiments: ', h('a', { href: '/atlas/experiment/t2k' }, 'T2K'), ', ', h('a', { href: '/atlas/experiment/nova' }, 'NOvA'), '.']),
  ]);
  host.body.append(root);

  host.method.append(
    h('p', {}, 'Every number, as published:'),
    h('ul', { class: 'cp-facts' }, Object.entries(data.facts).map(([key, f]) => h('li', {}, [`${key.replace(/_/g, ' ')}: ${f.display}. `, h('q', {}, f.quote), ` (${f.locator}) `, link(f.sources[0], 'source')]))),
  );

  // Links inside the Atlas stay in the page.
  root.addEventListener('click', (event) => {
    const a = event.target.closest?.('a[href^="/atlas/"]');
    if (!a || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    ctx.navigate(state.patchFromLink(a.getAttribute('href')));
  });

  host.setExporter(() => ({
    figures: panels.map((p) => p.svg),
    layout: 'row',
    notes: [
      BADGE,
      `\u03b4 = ${phaseText(now.delta)}, ${ORDER_WORDS[now.ordering]}, sin\u00b2\u03b8\u2082\u2083 = ${num(now.sin2Theta23)}, ${num(now.exposure)}\u00d7 the published exposure, ${now.density == null ? 'each paper\u2019s rock density' : `${num(now.density)} g/cm\u00b3`}.`,
      `Solid: normal ordering; dashed: inverted. Circle, square, diamond, triangle: \u03b4 = \u221290\u00b0, 0\u00b0, 90\u00b0, 180\u00b0. Ring: the chosen point, dotted \u00b1\u221aN.${now.exposure === 1 ? ' Cross: counted. \u00d7: the paper\u2019s prediction.' : ''}`,
    ],
  }));

  draw(true);

  return {
    update(next) {
      const incoming = JSON.stringify(next.cpCounts ?? null);
      if (incoming === address) return; // only the year moved
      address = incoming;
      window.clearTimeout(urlTimer);
      view = next.cpCounts ?? null;
      now = normaliseInputs(view || {});
      draw(true);
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(urlTimer);
      window.clearTimeout(needTimer);
      window.clearTimeout(spoken);
    },
  };
}
