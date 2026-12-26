// g-2-inputs.js — /atlas/view/g-2-inputs: choose which theory input the muon g-2 prediction
// rests on and watch the difference from experiment, and its number of sigma, change.
// The arithmetic is g-2-inputs-model.js's; every number is in models/g-2-inputs.json (A55).
// SVG and HTML only.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import {
  changes, choiceValue, compute, curve, downloadRows, formatState, isDataSet, needed, parseState, term, versus,
} from './g-2-inputs-model.js';

const CSS_HREF = '/atlas/g-2-inputs.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const W = 360; const H = 270;
const PREFIX = 116590000; // the axis of the two points shows a_mu minus this, in 1e-11
const TITLE = 'Muon g\u22122: choose the theory input';
const GROUPS = [['published', 'White Papers'], ['lattice', 'Lattice QCD calculations'], ['data-set', 'One data set for two pions']];
// Short names for the marks on the curve.
const MARKS = [['wp20', 'WP20'], ['bmw20', 'BMW20'], ['wp25', 'WP25']];
const STATUS = {
  published: 'A published prediction',
  figure: 'Drawn in a published figure, which prints no total for it',
  yours: 'Your own combination, not a published prediction',
};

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

const minus = (text) => String(text).replace(/^-/, '\u2212');
const one = (x) => minus(Math.round(x * 10) / 10);
const whole = (x) => minus(Math.round(x));
const grouped = (x) => minus(String(Math.round(x * 10) / 10).replace(/\d+/, (d) => d.replace(/\B(?=(\d{3})+$)/g, '\u2009')));
const signed = (x) => (Math.round(x * 10) > 0 ? `+${one(x)}` : one(x));
const capital = (words) => words[0].toUpperCase() + words.slice(1);
const sigmaText = (x) => `${x.toFixed(1)}\u03c3`;

function referenceText(source) {
  if (!source) return '';
  const r = source.reference || {};
  return [source.title, source.publisher, r.arxiv && `arXiv:${r.arxiv}`, r.doi && `doi:${r.doi}`, source.url].filter(Boolean).join('. ');
}

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail('There is no such page. \u201cMuon g\u22122: choose the theory input\u201d is at /atlas/view/g-2-inputs.');
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getG2Inputs(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  let now = parseState(data, ctx.g2 || {});
  let address = JSON.stringify(ctx.g2 ?? null);
  let timer = 0;
  let spoken = 0;
  let destroyed = false;
  let figureNotes = [];
  const controls = data.controls;

  host.setTitle(TITLE);
  host.setSubtitle(h('span', { class: 'gt-unit' }, 'The muon\u2019s anomaly a = (g\u22122)/2, in units of 10\u207b\u00b9\u00b9'));

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };
  const cite = (node) => h('span', { class: 'gt-cite' }, [' (', link(node.sources[0], node.locator), ')']);

  // ------------------------------------------------------------------ controls
  const choiceSelect = h('select', { id: 'gt-choice' }, [
    ...GROUPS.map(([group, label]) => h('optgroup', { label }, data.choices.filter((c) => c.group === group)
      .map((c) => h('option', { value: c.id }, `${c.label}: ${one(choiceValue(data, c.id).value)}`)))),
    h('option', { value: 'own' }, 'Your own value'),
  ]);
  const numberBox = (id, label, [min, max]) => h('input', { type: 'number', id, min, max, step: 'any', inputmode: 'decimal', 'aria-label': label });
  const hvpRange = h('input', { type: 'range', id: 'gt-hvp', min: controls.hvp[0], max: controls.hvp[1], step: 1 });
  const hvpBox = numberBox('gt-hvp-box', 'Leading-order HVP, typed, in units of 1e-11', controls.hvp);
  const hvpUnc = numberBox('gt-hvp-unc', 'Uncertainty of the leading-order HVP, in units of 1e-11', controls.hvp_uncertainty);
  const edition = h('select', { id: 'gt-edition' }, data.editions.map((e) => h('option', { value: e.id }, e.label)));
  const hlblBox = numberBox('gt-hlbl', 'Hadronic light-by-light, in units of 1e-11', controls.hlbl);
  const hlblUnc = numberBox('gt-hlbl-unc', 'Uncertainty of the light-by-light term, in units of 1e-11', controls.hlbl_uncertainty);
  const experiment = h('select', { id: 'gt-exp' }, data.experiments.map((e) => h('option', { value: e.id }, e.label)));
  const reset = h('button', { type: 'button', class: 'text-btn gt-btn', id: 'gt-reset' }, 'Published case (April 2021)');

  const typed = (input, fallback) => (input.value === '' || !Number.isFinite(Number(input.value)) ? fallback : Math.max(0, Number(input.value)));
  const tenth = (x) => Math.round(x * 10) / 10;
  // The LO HVP as typed: it starts from the numbers on screen.
  const ownHvp = (value, uncertainty) => {
    const out = compute(data, now);
    change({ hvp: { value: value ?? tenth(out.hvp.value), uncertainty: uncertainty ?? tenth(out.hvp.uncertainty) } });
  };
  const ownHlbl = () => {
    const out = compute(data, now);
    change({ hlbl: { value: typed(hlblBox, out.hlbl.value), uncertainty: typed(hlblUnc, out.hlbl.uncertainty) } });
  };
  choiceSelect.addEventListener('change', () => (choiceSelect.value === 'own' ? ownHvp() : change({ hvp: choiceSelect.value })));
  hvpRange.addEventListener('input', () => ownHvp(Number(hvpRange.value)));
  hvpBox.addEventListener('change', () => ownHvp(typed(hvpBox, undefined), undefined));
  hvpUnc.addEventListener('change', () => ownHvp(undefined, typed(hvpUnc, undefined)));
  edition.addEventListener('change', () => change({ edition: edition.value, hlbl: null }));
  hlblBox.addEventListener('change', ownHlbl);
  hlblUnc.addEventListener('change', ownHlbl);
  experiment.addEventListener('change', () => change({ experiment: experiment.value }));
  reset.addEventListener('click', () => change(parseState(data, {})));

  const labelled = (words, input, cls = '') => h('label', { class: `gt-control ${cls}` }, [h('span', { class: 'gt-label' }, words), input]);
  const hlblWords = h('p', { class: 'gt-small', id: 'gt-hlbl-note' });
  const expWords = h('p', { class: 'gt-small', id: 'gt-exp-note' });
  const form = h('div', { class: 'gt-controls' }, [
    h('fieldset', { class: 'gt-main' }, [h('legend', {}, '1. Leading-order hadronic term (HVP)'),
      labelled('Taken from', choiceSelect),
      h('div', { class: 'gt-row' }, [labelled('Value', hvpBox), labelled('\u00b1 uncertainty', hvpUnc), labelled('Slide the value', hvpRange, 'gt-grow')])]),
    h('fieldset', {}, [h('legend', {}, '2. All the other terms'),
      labelled('Taken from', edition),
      h('div', { class: 'gt-row' }, [labelled('3. Light-by-light', hlblBox), labelled('\u00b1 uncertainty', hlblUnc)]),
      hlblWords]),
    h('fieldset', {}, [h('legend', {}, '4. The measurement'), labelled('Experimental value', experiment), expWords, reset]),
  ]);

  // ------------------------------------------------------------------ the answer
  const big = h('p', { class: 'gt-big', id: 'gt-answer' });
  const badge = h('p', { class: 'gt-badge', id: 'gt-status' });
  const printed = h('p', { class: 'gt-small', id: 'gt-printed' });
  const spread = h('p', { class: 'gt-warn', id: 'gt-spread' }, [
    `White Paper 2025 on single data sets: \u201c${data.statements.data_sets_spread.quote}\u201d. So this number of sigma shows the spread; it is not a significance.`,
    cite(data.statements.data_sets_spread)]);
  const answer = h('div', { class: 'gt-answer' }, [big, badge, spread, printed]);

  // ------------------------------------------------------------------ the three pictures
  const figure = (id, caption) => {
    const title = s('title', { id: `gt-t-${id}` });
    const desc = s('desc', { id: `gt-d-${id}` });
    const svg = s('svg', {
      class: 'gt-svg', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-labelledby': `gt-t-${id} gt-d-${id}`, 'data-export-figure': '', 'data-figure': id,
    });
    const words = h('p', { class: 'gt-small', id: `gt-w-${id}` });
    return { svg, title, desc, words, node: h('figure', { class: 'gt-figure' }, [h('figcaption', {}, caption), svg, words]) };
  };
  const points = figure('points', 'Prediction and measurement');
  const curveFig = figure('curve', 'Number of sigma against the hadronic term');
  const stack = figure('terms', 'What the prediction is made of');

  const text = (x, y, words, attrs = {}) => s('text', { x, y, ...attrs }, words);
  const line = (x1, y1, x2, y2, cls) => s('line', { x1, y1, x2, y2, class: cls });
  const span = (lo, hi, n) => {
    const raw = (hi - lo) / n;
    const unit = 10 ** Math.floor(Math.log10(raw));
    const step = unit * [1, 2, 5, 10].find((m) => m * unit >= raw);
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(v);
    return out;
  };

  function drawPoints(out) {
    const rows = [
      { id: 'experiment', label: 'Experiment', value: out.experiment.value - PREFIX, unc: out.experiment.uncertainty, y: 66 },
      { id: 'theory', label: 'Prediction', value: out.theory.value - PREFIX, unc: out.theory.uncertainty, y: 156 },
    ];
    const lo = Math.min(1600, ...rows.map((r) => r.value - r.unc - 30));
    const hi = Math.max(2200, ...rows.map((r) => r.value + r.unc + 30));
    const x = (v) => 26 + ((v - lo) / (hi - lo)) * (W - 52);
    const parts = [points.title, points.desc];
    for (const v of span(lo, hi, 5)) parts.push(line(x(v), 30, x(v), 214, 'gt-grid'), text(x(v), 232, grouped(v), { class: 'gt-tick', 'text-anchor': 'middle' }));
    for (const r of rows) {
      const anchor = x(r.value) > W * 0.6 ? 'end' : x(r.value) < W * 0.4 ? 'start' : 'middle';
      parts.push(text(x(r.value), r.y - 18, `${r.label} ${grouped(r.value)} \u00b1 ${one(r.unc)}`, { class: `gt-head gt-${r.id}`, 'text-anchor': anchor }),
        line(x(r.value - r.unc), r.y, x(r.value + r.unc), r.y, `gt-bar gt-${r.id}`),
        ...[-1, 1].map((k) => line(x(r.value + k * r.unc), r.y - 7, x(r.value + k * r.unc), r.y + 7, `gt-bar gt-${r.id}`)),
        s('circle', { cx: x(r.value), cy: r.y, r: 5.5, class: `gt-dot gt-${r.id}`, 'data-point': r.id }));
    }
    parts.push(line(x(rows[1].value), 190, x(rows[0].value), 190, 'gt-gap'),
      // The measurement's line stops for the prediction's label, which it would strike through.
      line(x(rows[0].value), rows[0].y + 8, x(rows[0].value), rows[1].y - 34, 'gt-drop'),
      ...rows.map((r) => line(x(r.value), rows[1].y + (r === rows[1] ? 8 : -12), x(r.value), 196, 'gt-drop')),
      text((x(rows[0].value) + x(rows[1].value)) / 2, 208, `difference ${whole(out.difference)}`, { class: 'gt-note', 'text-anchor': 'middle' }),
      text(W / 2, 254, 'a\u03bc \u2212 116\u2009590\u2009000, in 10\u207b\u00b9\u00b9', { class: 'gt-tick', 'text-anchor': 'middle' }));
    points.title.textContent = 'The prediction and the measurement, each with its uncertainty';
    points.desc.textContent = `Experiment ${grouped(out.experiment.value)} \u00b1 ${whole(out.experiment.uncertainty)}; prediction ${grouped(out.theory.value)} \u00b1 ${whole(out.theory.uncertainty)}; difference ${whole(out.difference)}.`;
    points.svg.replaceChildren(...parts);
  }

  function drawCurve(out, want) {
    const list = curve(data, now, { step: 2 });
    const [lo, hi] = controls.hvp;
    const top = Math.max(6, Math.ceil(Math.max(out.sigma, ...list.map((p) => p.sigma))));
    const x = (v) => 34 + ((v - lo) / (hi - lo)) * (W - 46);
    const y = (v) => 220 - (v / top) * 196;
    const parts = [curveFig.title, curveFig.desc];
    for (const v of span(0, top, 5)) parts.push(line(x(lo), y(v), x(hi), y(v), 'gt-grid'), text(28, y(v) + 4, String(v), { class: 'gt-tick', 'text-anchor': 'end' }));
    for (const v of span(lo, hi, 5)) parts.push(text(x(v), 236, String(v), { class: 'gt-tick', 'text-anchor': 'middle' }));
    parts.push(line(x(lo), y(want.target), x(hi), y(want.target), 'gt-target'),
      text(x(hi), y(want.target) - 5, `${want.target}\u03c3`, { class: 'gt-note', 'text-anchor': 'end' }),
      s('path', { class: 'gt-curve', d: list.map((p, i) => `${i ? 'L' : 'M'} ${x(p.hvp).toFixed(1)} ${y(p.sigma).toFixed(1)}`).join(' ') }));
    // Every choice is a tick at its value; three are named.
    for (const c of data.choices) {
      const v = choiceValue(data, c.id).value;
      parts.push(line(x(v), 220, x(v), 211, 'gt-mark'));
    }
    MARKS.forEach(([id, name], i) => {
      const v = choiceValue(data, id).value;
      parts.push(line(x(v), 220, x(v), 24 + i * 14, 'gt-drop'), text(x(v) + 3, 22 + i * 14, name, { class: 'gt-tick' }));
    });
    parts.push(s('circle', { class: 'gt-dot gt-theory', 'data-point': 'chosen', cx: x(out.hvp.value).toFixed(1), cy: y(out.sigma).toFixed(1), r: 6 }),
      text(10, 12, '\u03c3', { class: 'gt-tick' }),
      text(W / 2, 256, 'leading-order HVP, 10\u207b\u00b9\u00b9 (short marks: every choice)', { class: 'gt-tick', 'text-anchor': 'middle' }));
    curveFig.title.textContent = 'Number of sigma against the leading-order hadronic term';
    curveFig.desc.textContent = `At the chosen value ${one(out.hvp.value)} the difference is ${sigmaText(out.sigma)}. It reaches ${want.target} sigma below ${whole(want.hvpBelow)} or above ${whole(want.hvpAbove)}.`;
    curveFig.svg.replaceChildren(...parts);
    curveFig.words.textContent = `The curve moves only the value: the uncertainties and other terms stay as chosen. It reaches ${want.target}\u03c3 below ${whole(want.hvpBelow)} or above ${whole(want.hvpAbove)}.`;
  }

  const SHORT = { qed: 'QED', ew: 'Electroweak', hvp_lo: 'HVP, leading', nlo: 'HVP, next order', nnlo: 'HVP, next again', hlbl: 'Light-by-light' };

  function drawStack(out) {
    const parts = [stack.title, stack.desc];
    const qed = out.terms.find((t) => t.id === 'qed');
    const rest = out.terms.filter((t) => t.id !== 'qed');
    let run = 0;
    const bars = rest.map((t) => { const from = run; run += t.value; return { ...t, from, to: run }; });
    const hi = Math.max(7600, ...bars.map((b) => Math.max(b.from, b.to)));
    const x = (v) => 126 + (v / hi) * 145;
    parts.push(text(4, 16, `QED ${grouped(qed.value)} (not drawn)`, { class: 'gt-head' }));
    [...bars, { id: 'sum', from: 0, to: run, value: run, uncertainty: null }].forEach((b, i) => {
      const y = 42 + i * 34;
      parts.push(text(4, y + 4, b.id === 'sum' ? 'Sum, no QED' : SHORT[b.id], { class: b.id === 'sum' ? 'gt-head' : 'gt-tick' }),
        s('rect', { class: `gt-term gt-term-${b.id}`, 'data-term': b.id, x: x(Math.min(b.from, b.to)).toFixed(1), y: y - 8, height: 16, width: Math.max(1.5, x(Math.abs(b.value)) - x(0)).toFixed(1) }),
        text(W - 4, y + 4, b.uncertainty === null ? grouped(b.value) : `${one(b.value)} \u00b1 ${one(b.uncertainty)}`, { class: 'gt-tick', 'text-anchor': 'end' }));
    });
    stack.title.textContent = 'The terms of the prediction';
    stack.desc.textContent = `QED ${grouped(qed.value)}; ${rest.map((t) => `${t.label} ${one(t.value)}`).join('; ')}.`;
    stack.svg.replaceChildren(...parts);
    const biggest = rest.reduce((a, t) => (t.uncertainty > a.uncertainty ? t : a));
    stack.words.textContent = `QED is nearly all of the value and almost none of the doubt. The largest uncertainty here is from ${biggest.label === 'HVP, leading order' ? 'the leading-order HVP' : `the ${biggest.label}`}.`;
  }

  // ------------------------------------------------------------------ the readings and the tables
  const reading = h('ul', { class: 'gt-reading', id: 'gt-reading' });
  const scroll = (caption, heads, tbody, id) => h('div', { class: 'gt-scroll', tabindex: '0', role: 'region', 'aria-labelledby': `${id}-caption` },
    h('table', { class: 'gt-table', id }, [h('caption', { id: `${id}-caption` }, caption),
      h('thead', {}, h('tr', {}, heads.map((words) => h('th', { scope: 'col' }, words)))), tbody]));
  const termsBody = h('tbody', {});
  const TERM_HEADS = ['Term', 'Value', 'Uncertainty'];
  const termsTable = scroll('The chosen prediction and measurement, term by term (10\u207b\u00b9\u00b9)', TERM_HEADS, termsBody, 'gt-terms');
  const all = versus(data);
  const experimentLabel = (id) => data.experiments.find((e) => e.id === id).label;
  const allBody = h('tbody', {}, all.map((row) => h('tr', { 'data-choice': row.id }, [
    h('th', { scope: 'row' }, row.label),
    ...row.cells.map((cell) => h('td', { 'data-label': experimentLabel(cell.experiment.id), 'data-experiment': cell.experiment.id },
      `${whole(cell.difference)} \u00b1 ${whole(cell.differenceUncertainty)} (${sigmaText(cell.sigma)})`)),
  ])));
  const allTable = scroll('Experiment minus prediction, every choice against every measurement (10\u207b\u00b9\u00b9)',
    ['Leading-order HVP', ...data.experiments.map((e) => e.label)], allBody, 'gt-all');
  const allNote = h('p', { class: 'gt-small' }, 'Each White Paper value is taken with its own other terms; every other choice with White Paper 2025\u2019s. For single data sets the number of sigma is not a significance.');

  function draw() {
    const out = compute(data, now);
    const want = needed(data, now);
    const delta = changes(data, now);
    const chosen = data.choices.find((c) => c.id === out.hvp.choice);
    const isOwn = typeof now.hvp !== 'string';

    big.replaceChildren('Experiment minus prediction: ', h('strong', { id: 'gt-diff' }, `${whole(out.difference)} \u00b1 ${whole(out.differenceUncertainty)}`),
      ' \u00d7 10\u207b\u00b9\u00b9, or ', h('strong', { id: 'gt-sigma' }, sigmaText(out.sigma)));
    badge.replaceChildren(STATUS[out.status], out.drawn ? cite(out.drawn) : '');
    badge.dataset.status = out.status;
    spread.hidden = !isDataSet(data, out.hvp.choice);
    const said = out.comparison;
    const bits = [];
    if (said?.difference) bits.push(`${said.difference.as_printed}`);
    if (said?.sigma) bits.push(`${said.sigma.as_printed}\u03c3`);
    printed.replaceChildren(...(said
      ? ['The paper prints ', h('strong', {}, bits.join(', ')), '.', cite(said.difference || said.sigma), ' This page works from the rounded terms.']
      : []));
    printed.hidden = !said;

    drawPoints(out);
    drawCurve(out, want);
    drawStack(out);
    points.words.replaceChildren(...(out.theory.printedUsed
      ? ['The prediction\u2019s uncertainty is the one the paper prints for its total, smaller than the rounded terms give in quadrature.', cite(data.statements.correlations)]
      : ['Bars are one standard uncertainty; the prediction\u2019s is its terms\u2019 added in quadrature, or the paper\u2019s printed total where smaller.']));

    const items = [
      want.theoryUncertainty === null
        ? `For ${want.target}\u03c3 with this measurement: not even a perfect prediction would do it at this difference.`
        : `For ${want.target}\u03c3 at this difference, the whole prediction would need an uncertainty of at most ${whole(want.theoryUncertainty)} (now ${whole(out.theory.uncertainty)})${want.hvpUncertainty === null
          ? '; even an exact leading-order HVP would not be enough' : `, or the leading-order HVP alone at most ${whole(want.hvpUncertainty)} (now ${whole(out.hvp.uncertainty)})`}.`,
    ];
    if (Math.abs(delta.fromTheory) > 0.05 || Math.abs(delta.fromExperiment) > 0.05) {
      items.push(`Since the April 2021 case (${one(delta.from)}, ${sigmaText(delta.sigmaFrom)}) the difference has changed by ${signed(delta.to - delta.from)}: ${signed(delta.fromTheory)} from the change of prediction and ${signed(delta.fromExperiment)} from the change of measurement.`);
    }
    reading.replaceChildren(...items.map((words) => h('li', {}, words)));

    termsBody.replaceChildren(...[
      ...out.terms.map((t) => [t.id, capital(t.label), grouped(t.value), one(t.uncertainty)]),
      ['prediction', 'Prediction (sum)', grouped(out.theory.value), one(out.theory.uncertainty)],
      ['experiment', 'Experiment', grouped(out.experiment.value), one(out.experiment.uncertainty)],
      ['difference', 'Experiment minus prediction', one(out.difference), one(out.differenceUncertainty)],
    ].map(([id, label, value, unc]) => h('tr', { 'data-row': id }, [h('th', { scope: 'row' }, label),
      h('td', { 'data-label': TERM_HEADS[1] }, String(value)), h('td', { 'data-label': TERM_HEADS[2] }, String(unc))])));
    for (const row of allBody.rows) row.classList.toggle('is-chosen', row.dataset.choice === out.hvp.choice);

    choiceSelect.value = isOwn ? 'own' : now.hvp;
    hvpRange.value = String(Math.round(out.hvp.value));
    hvpRange.setAttribute('aria-valuetext', `${one(out.hvp.value)} times 1e-11`);
    hvpBox.value = String(tenth(out.hvp.value));
    hvpUnc.value = String(tenth(out.hvp.uncertainty));
    edition.value = now.edition;
    hlblBox.value = String(tenth(out.hlbl.value));
    hlblUnc.value = String(tenth(out.hlbl.uncertainty));
    experiment.value = now.experiment;
    const own = data.editions.find((e) => e.id === now.edition);
    hlblWords.textContent = out.hlbl.own
      ? `Your own light-by-light value; ${own.label} has ${one(term(data, own.hlbl).value)} \u00b1 ${one(term(data, own.hlbl).uncertainty)}.`
      : `Light-by-light as ${own.label} prints it.`;
    expWords.textContent = now.experiment === 'bnl06'
      ? `Brookhaven here is White Paper 2020\u2019s adjusted 116\u2009592\u2009089(63). The Atlas plot of g\u22122 shows E821\u2019s own 116\u2009592\u2009080.`
      : `${grouped(out.experiment.value)} \u00b1 ${one(out.experiment.uncertainty)}`;

    figureNotes = [
      `${STATUS[out.status]}. Leading-order HVP ${one(out.hvp.value)} \u00b1 ${one(out.hvp.uncertainty)} (${chosen ? chosen.label : 'your own value'}); other terms ${own.label}${out.hlbl.own ? ', own light-by-light' : ''}; ${experimentLabel(now.experiment)}.`,
      `Difference ${whole(out.difference)} \u00b1 ${whole(out.differenceUncertainty)} (10^-11), ${sigmaText(out.sigma)}.${spread.hidden ? '' : ' One data set: not a significance.'}`,
    ];
    host.exportChanged();
  }

  function change(patch) {
    // Through the address form and back: values are kept in the controls' ranges.
    const next = { ...now, ...patch };
    now = parseState(data, formatState(data, next));
    draw();
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => {
      const out = compute(data, now);
      host.announce(`Difference ${whole(out.difference)} plus or minus ${whole(out.differenceUncertainty)}, ${out.sigma.toFixed(1)} sigma. ${STATUS[out.status]}.`);
    }, 500);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      const said = formatState(data, now);
      const g2 = Object.keys(said).length ? said : null;
      address = JSON.stringify(g2);
      state.patchQuietly({ g2 });
    }, 250);
  }

  // ------------------------------------------------------------------ taking the numbers away
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const used = () => [...new Set(downloadRows(data, now).flatMap((r) => (r.source ? r.source.split(' ') : [])))];
  const csv = () => buildCsv({
    preamble: [`HEP Atlas: ${TITLE}`, `Link: ${where()}`, `Data version: ${data.version}`, `Accessed: ${accessDate()}`,
      'Outputs are this page\u2019s sums (terms and experiment taken as independent, Gaussian errors). Published rows carry the paper\u2019s own words.'],
    header: ['section', 'name', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator'],
    rows: downloadRows(data, now).map((r) => [r.section, r.name, typeof r.value === 'number' && r.section !== 'published' ? Number(r.value.toFixed(3)) : r.value,
      r.unit, r.source, r.source ? r.source.split(' ').map((id) => referenceText(sources.byId?.[id])).join(' | ') : '', r.quote, r.locator]),
  });
  const citationList = () => [
    `HEP Atlas, \u201c${TITLE}\u201d, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...used().map((id, i) => `[${i + 1}] ${referenceText(sources.byId?.[id]) || id}`),
  ].join('\n');
  const bibtex = () => `${used().map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    if (made.ok) return made.text.trim();
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},\n  year = {${String(src.date).slice(0, 4)}},\n  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn gt-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };
  const actions = h('div', { class: 'gt-row gt-actions' }, [
    button('gt-csv', 'Download the numbers (CSV)', () => downloadFile('muon-g-2-inputs.csv', csv(), 'text/csv')),
    button('gt-cite', 'Download the sources (text)', () => downloadFile('muon-g-2-inputs-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('gt-bib', 'Download BibTeX', () => downloadFile('muon-g-2-inputs.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the method, and what is left out
  const wp20 = data.terms.total_wp20.sources[0];
  const wp25 = data.terms.total_wp25.sources[0];
  const method = h('section', { class: 'gt-method', 'aria-labelledby': 'gt-method-head' }, [
    h('h3', { id: 'gt-method-head' }, 'The method'),
    h('p', {}, ['Prediction = QED + electroweak + hadronic vacuum polarisation (leading order and higher orders) + hadronic light-by-light, as split in ',
      link(wp20, 'White Paper 2020'), ' and ', link(wp25, 'White Paper 2025'), '.']),
    h('p', {}, 'Number of sigma = |experiment \u2212 prediction| / \u221a(\u03b4exp\u00b2 + \u03b4th\u00b2): the difference in units of its own uncertainty, the two added in quadrature.'),
  ]);
  const omitted = h('section', { class: 'gt-left', 'aria-labelledby': 'gt-left-head' }, [
    h('h3', { id: 'gt-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'Correlations between the terms, and between the experiments and the theory. Errors are taken as Gaussian.',
      `The data sets for two pions disagree by more than their errors. White Paper 2025 says this \u201c${data.statements.no_data_average.quote}\u201d HVP, so there is no data average to choose.`,
      'Each single data set is the average of three published ways of combining it, plus the rest of the term from White Paper 2020; only the mean of their uncertainties is used.',
      'Looking in many places (the look-elsewhere effect), and what new physics a difference would mean.',
      `The ranges you can type for the hadronic terms, and the ${controls.target_sigma}\u03c3 line, are this page\u2019s choices. A value you type is yours, not a calculation.`,
      'Brookhaven is White Paper 2020\u2019s adjusted value, 116\u2009592\u2009089(63), not E821\u2019s own 116\u2009592\u2009080 shown on the g\u22122 plot.',
    ].map((words) => h('li', {}, words))),
  ]);

  const root = h('div', { class: 'gt-page' }, [
    h('p', { class: 'gt-intro' }, 'The muon\u2019s magnetism has been measured very finely. Whether it disagrees with theory depends on one term that is hard to calculate. Choose where that term comes from.'),
    answer,
    form,
    h('div', { class: 'gt-figures' }, [points.node, curveFig.node, stack.node]),
    reading, actions, termsTable, allTable, allNote, method, omitted,
    h('p', { class: 'gt-links' }, ['See the measurements and predictions over time: ', h('a', { href: '/atlas/view/plot/muon-g-2' }, 'the muon g\u22122 plot'), '.']),
  ]);
  host.body.append(root);

  host.method.append(
    h('p', {}, 'Every published number this page can use, as printed:'),
    h('ul', {}, Object.values(data.terms).map((node) => h('li', {}, [`${node.display}. `, h('q', {}, node.quote), ` (${node.locator}) `, link(node.sources[0], 'source')]))),
  );

  // Links inside the Atlas stay in the page.
  root.addEventListener('click', (event) => {
    const a = event.target.closest?.('a[href^="/atlas/view/"]');
    if (!a || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    ctx.navigate(state.patchFromLink(a.getAttribute('href')));
  });

  host.setExporter(() => ({ figures: [points.svg, curveFig.svg, stack.svg], layout: 'row', notes: figureNotes }));

  draw();

  return {
    update(next) {
      const said = JSON.stringify(next.g2 ?? null);
      if (said === address) return; // only the year moved
      address = said;
      now = parseState(data, next.g2 || {});
      draw();
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(timer);
      window.clearTimeout(spoken);
    },
  };
}
