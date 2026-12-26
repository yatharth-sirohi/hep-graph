// muon-wiggle.js — /atlas/view/muon-wiggle: the muon g-2 storage ring. Change the field, the muons'
// momentum, the number of decay positrons, the anomaly and the focusing; see the ring, the decay
// histogram's wiggle, the statistical precision and the electric-field shift respond. The
// arithmetic is muon-wiggle-model.js's; every published figure is in models/muon-wiggle.json
// (A54). SVG and HTML only; nothing moves.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import {
  CONTROLS, caseInputs, clampInputs, decayAsymmetry, downloadRows, histogram, polarisation, precision,
  publishedChecks, publishedValues, ring, runsTable,
} from './muon-wiggle-model.js';

const CSS_HREF = '/atlas/muon-wiggle.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const NAME = 'The muon g-2 storage ring';
const PLACES = { field: 4, momentum: 4, anomaly: 8 };
const SLIDER = { momentum: 1000, positrons: 600 };
// The checks against the papers, in a reader's words.
const CHECK_NAMES = {
  radius: 'Fermilab ring radius', cyclotron: 'Fermilab, one turn of the ring', lifetime: 'Fermilab, stretched muon lifetime',
  'magic-momentum': 'Magic momentum', frequency: 'Wiggle frequency, Fermilab Run-1d',
  'frequency-e821-field': 'Wiggle frequency at Brookhaven’s field', 'statistical-run1': 'Statistical precision, Fermilab Run-1',
  'electric-correction': 'Electric-field correction, Fermilab Run-1', 'jparc-radius': 'J-PARC design, ring radius',
  'jparc-lifetime': 'J-PARC design, stretched muon lifetime', 'jparc-cyclotron': 'J-PARC design, one turn of the ring',
  'jparc-wiggle-period': 'J-PARC design, one wiggle', 'jparc-statistical': 'J-PARC design, statistical precision',
  'design-statistical': 'Fermilab design goal, statistical precision', 'run23-scaling': 'Run-1 scaled to Run-2 and 3',
  'run456-scaling': 'Run-1 scaled to Run-4, 5 and 6',
};
const LIMITS = Object.fromEntries(CONTROLS.map((c) => [c.id, c]));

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

const SUPER = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const power = (n) => `${n < 0 ? '⁻' : ''}${String(Math.abs(n)).split('').map((d) => SUPER[Number(d)]).join('')}`;
const num = (x, digits = 3) => Number(x.toPrecision(digits)).toLocaleString('en-US', { maximumSignificantDigits: digits });
/** A count of positrons, as "4.2 × 10⁶". */
function many(n) {
  let e = Math.floor(Math.log10(n));
  let m = Number((n / 10 ** e).toPrecision(3));
  if (m >= 10) { m /= 10; e += 1; }
  return `${m} × 10${power(e)}`;
}
const metres = (m) => (m < 1 ? `${num(m * 1000)} mm` : `${num(m, 4)} m`);

// The momentum and positron sliders are logarithmic.
const toStep = (id, v) => Math.round((SLIDER[id] * Math.log(v / LIMITS[id].min)) / Math.log(LIMITS[id].max / LIMITS[id].min));
const fromStep = (id, n) => Number((LIMITS[id].min * (LIMITS[id].max / LIMITS[id].min) ** (n / SLIDER[id])).toPrecision(3));

/** A value as the address holds it. */
function rounded(id, v) {
  if (id === 'ring') return v;
  if (id === 'positrons') return Number(v.toPrecision(4));
  return Number(v.toFixed(PLACES[id]));
}

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail(`There is no such page. “${NAME}” is at /atlas/view/muon-wiggle.`);
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getWiggle(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const f = data.facts;
  const published = { run1: caseInputs(data, 'run1'), jparc: caseInputs(data, 'jparc') };
  // J-PARC's own momentum: its paper shows the asymmetry still holds there.
  const boostLimit = data.jparc.momentum.value;
  const isCase = (inputs, id) => CONTROLS.every((c) => rounded(c.id, inputs[c.id]) === rounded(c.id, published[id][c.id]));
  // What the address holds: only what differs from the Run-1 case, rounded and in range.
  function tidy(patch) {
    const inputs = clampInputs(data, patch);
    const out = {};
    for (const c of CONTROLS) {
      if (patch[c.id] == null) continue;
      const v = rounded(c.id, inputs[c.id]);
      if (v !== rounded(c.id, published.run1[c.id])) out[c.id] = v;
    }
    return Object.keys(out).length ? out : null;
  }

  let view = ctx.wiggle ?? null;
  let address = JSON.stringify(view);
  let now = clampInputs(data, view || {});
  let r;
  let p;
  let bins = [];
  let timer = 0;
  let spoken = 0;
  let destroyed = false;

  host.setTitle(NAME);
  host.setSubtitle(h('span', { class: 'mw-badge', id: 'mw-badge' },
    'Made-up data: the histogram’s counts are random draws around the published decay formula. The ring is a simplified circle in a uniform field.'));

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };
  const cite = (node, words) => link(node.sources[0], words || node.locator);

  // ------------------------------------------------------------------ controls
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn mw-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };
  const inputs = {};
  function quantity(id, words, unit, step) {
    const c = LIMITS[id];
    const slider = h('input', { type: 'range', id: `mw-${id}`, min: c.log ? 0 : c.min, max: c.log ? SLIDER[id] : c.max, step: c.log ? 1 : step });
    const box = h('input', { type: 'number', id: `mw-${id}-box`, min: c.min, max: c.max, step: 'any', inputmode: 'decimal', 'aria-label': `${words}${unit ? `, in ${unit}` : ''}, typed` });
    const out = h('output', { class: 'mw-num', for: `mw-${id}` });
    slider.addEventListener('input', () => change({ [id]: c.log ? fromStep(id, Number(slider.value)) : Number(slider.value) }));
    box.addEventListener('change', () => change({ [id]: box.value === '' ? null : Number(box.value) }, true));
    inputs[id] = { slider, box, out };
    return h('div', { class: 'mw-control' }, [h('label', { class: 'mw-label', for: `mw-${id}` }, words), slider, out, box]);
  }
  const ringSelect = h('select', { id: 'mw-ring' }, [
    h('option', { value: 'electric' }, 'electric quadrupoles (Fermilab)'),
    h('option', { value: 'none' }, 'no electric focusing (J-PARC design)'),
  ]);
  ringSelect.addEventListener('change', () => change({ ring: ringSelect.value }, true));

  const magicValue = h('span', { class: 'mw-num', id: 'mw-magic-value' });

  const asymmetryUsed = h('span', { class: 'mw-num', id: 'mw-asymmetry' });

  const controls = h('div', { class: 'mw-controls' }, [
    h('fieldset', {}, [h('legend', {}, 'The ring'),
      quantity('field', 'Magnetic field B', 'T', 0.01),
      quantity('momentum', 'Muon momentum p', 'GeV/c'),
      h('p', { class: 'mw-magic' }, ['Magic momentum for this a, where the electric field drops out to first order: ', magicValue, ' GeV/c. ',
        button('mw-magic', 'Set it', () => change({ momentum: r.magicGeVc }, true))]),
      h('label', { class: 'mw-inline' }, [h('span', {}, 'Focusing'), ringSelect]),
      h('p', { class: 'mw-small' }, ['This also switches to that experiment’s own asymmetry A and polarisation P: ', asymmetryUsed, '.'])]),
    h('fieldset', {}, [h('legend', {}, 'The data and the muon'),
      quantity('positrons', 'Decay positrons in the fit N', '', 1),
      quantity('anomaly', 'The anomaly a, in units of 10⁻³', '', 0.01)]),
    h('div', { class: 'mw-row mw-cases' }, [
      h('span', {}, 'Published cases:'),
      button('mw-run1', 'Fermilab Run-1', () => change({ field: null, momentum: null, positrons: null, anomaly: null, ring: null }, true)),
      button('mw-jparc', 'J-PARC design', () => change(published.jparc, true)),
    ]),
  ]);

  // ------------------------------------------------------------------ the ring
  const ringTitle = s('title', { id: 'mw-ring-title' });
  const ringDesc = s('desc', { id: 'mw-ring-desc' });
  const ringSvg = s('svg', { class: 'mw-svg mw-ringsvg', viewBox: '0 0 320 320', role: 'img', 'aria-labelledby': 'mw-ring-title mw-ring-desc', 'data-export-figure': '' });
  function drawRing() {
    const fermi = f.radius_fermilab.value;
    const jparc = data.jparc.radius.value / 1000;
    const largest = Math.max(r.radiusM, fermi);
    const scale = 122 / largest;
    const circle = (m, cls) => s('circle', { class: cls, cx: 160, cy: 154, r: (m * scale).toFixed(2) });
    const bar = [20, 10, 5, 2, 1].find((m) => m * scale <= 120) || 1;
    const text = (x, y, words, cls) => s('text', { class: cls, x, y }, words);
    ringTitle.textContent = 'The storage ring to scale, beside the Fermilab and J-PARC rings';
    ringDesc.textContent = `Muons of ${num(now.momentum, 4)} GeV/c in ${num(now.field, 4)} T circle at a radius of ${metres(r.radiusM)}. Fermilab's ring has ${metres(fermi)}, J-PARC's design ${metres(jparc)}.`;
    ringSvg.replaceChildren(ringTitle, ringDesc,
      circle(fermi, 'mw-fermi'), circle(jparc, 'mw-jparc'), circle(r.radiusM, 'mw-yours'),
      text(8, 16, `Your ring: radius ${metres(r.radiusM)}`, 'mw-key-yours'),
      text(8, 300, `- - Fermilab ${metres(fermi)}`, 'mw-key'),
      text(8, 315, `··· J-PARC ${metres(jparc)}`, 'mw-key'),
      s('path', { class: 'mw-bar', d: `M ${312 - bar * scale} 306 h ${bar * scale} m 0 -4 v 8 m ${-bar * scale} -8 v 8` }),
      s('text', { class: 'mw-key', x: 312, y: 298, 'text-anchor': 'end' }, `${bar} m`));
  }

  // ------------------------------------------------------------------ the readings
  const readings = h('dl', { class: 'mw-readings' });
  const reading = (key, term, words) => h('div', {}, [h('dt', {}, term), h('dd', { class: 'mw-num', 'data-value': key }, words)]);
  const warnings = h('div', { class: 'mw-warnings', id: 'mw-warnings' });
  const compare = h('div', { class: 'mw-compare', id: 'mw-compare' });

  function fillReadings() {
    readings.replaceChildren(
      reading('frequency', 'Spin wiggle frequency ωa/2π', `${num(r.anomalousKHz, 6)} kHz`),
      reading('period', 'One wiggle takes', `${num(r.periodUs, 4)} µs`),
      reading('lifetime', 'Muon lifetime, stretched by γ', `${num(r.lifetimeUs, 4)} µs`),
      reading('wiggles', 'Wiggles per lifetime', num(r.wigglesPerLifetime)),
      reading('radius', 'Ring radius', metres(r.radiusM)),
      reading('cyclotron', 'One turn of the ring takes', `${num(r.cyclotronNs, 4)} ns`),
      reading('gamma', 'Lorentz factor γ', num(r.gamma, 4)),
      reading('precision', 'Statistical precision', p.enoughWiggles ? `${num(p.ppb)} ppb` : 'formula does not hold here'),
      reading('needed', 'Positrons needed for 100 ppb', p.enoughWiggles ? many(p.positronsFor(100)) : 'formula does not hold here'),
    );
  }

  function fillCompare() {
    const e = r.electric;
    const rows = [];
    const bar = (kind, label, words, size, largest) => h('div', { class: 'mw-barrow', 'data-bar': kind }, [
      h('span', {}, label), h('strong', { class: 'mw-num' }, words),
      h('span', { class: 'mw-track', 'aria-hidden': 'true' }, size == null ? [] : [h('span', { class: `mw-fill mw-${kind}`, style: `width:${Math.max(0.5, (100 * size) / largest).toFixed(2)}%` })]),
    ]);
    const stat = p.enoughWiggles ? p.ppb : null;
    const shift = now.ring === 'electric' && e.small ? Math.abs(e.totalPpb) : null;
    const largest = Math.max(stat || 0, shift || 0) || 1;
    rows.push(bar('stat', 'Statistical precision', stat == null ? 'formula does not hold here' : `${num(stat)} ppb`, stat, largest));
    if (now.ring !== 'electric') {
      rows.push(bar('shift', 'Shift by the focusing electric field', 'none: no electric field', null, largest));
    } else if (!e.small) {
      rows.push(bar('shift', 'Shift by the focusing electric field', 'formula has stopped holding', null, largest));
    } else {
      rows.push(bar('shift', 'Shift by the focusing electric field', `${num(shift)} ppb ${e.totalPpb < 0 ? 'lower' : 'higher'}`, shift, largest));
      rows.push(h('p', { class: 'mw-small' }, `Of this, being off the magic momentum makes the frequency ${num(Math.abs(e.centralPpb))} ppb ${e.centralPpb < 0 ? 'lower' : 'higher'}, and the beam’s width ${num(Math.abs(e.spreadPpb))} ppb ${e.spreadPpb < 0 ? 'lower' : 'higher'}. The experiment corrects for it.`));
    }
    compare.replaceChildren(...rows);
  }

  function fillWarnings() {
    const said = [];
    const warn = (key, words) => said.push(h('p', { class: 'mw-warn', 'data-warn': key }, words));
    if (now.ring === 'electric' && !r.electric.small) warn('electric', `The electric field would move the frequency by more than 1%. The formula treats it as a small correction, so it has stopped holding at ${num(now.momentum, 4)} GeV/c: no shift is shown.`);
    if (!p.enoughWiggles) warn('wiggles', 'Fewer than one wiggle fits in a muon lifetime. The precision formula assumes many wiggles and becomes too optimistic (by up to 30% at 0.4 wiggles per lifetime, 3 to 7 times at 0.1), so no precision is shown.');
    if (now.momentum < boostLimit) warn('boost', `Below ${boostLimit} GeV/c the decay positrons are no longer thrown forward as sharply: the real asymmetry is smaller, so the wiggle drawn is too large${p.enoughWiggles ? ' and the precision shown too good' : ''}.`);
    if (now.ring === 'electric' && (rounded('momentum', now.momentum) !== rounded('momentum', published.run1.momentum) || now.field !== published.run1.field)) {
      warn('beam', 'The beam’s radial offsets and widths are Run-1’s, reused: a real ring built for another field or momentum would have another beam.');
    }
    warnings.replaceChildren(...said);
  }

  // ------------------------------------------------------------------ the decay histogram
  const histTitle = s('title', { id: 'mw-hist-title' });
  const histDesc = s('desc', { id: 'mw-hist-desc' });
  const histSvg = s('svg', { class: 'mw-svg mw-hist', role: 'img', 'aria-labelledby': 'mw-hist-title mw-hist-desc', 'data-export-figure': '' });
  const histBox = h('div', { class: 'mw-histbox' }, histSvg);

  function drawHistogram() {
    const W = Math.max(280, Math.round(histBox.clientWidth) || 720);
    const H = Math.round(Math.min(360, Math.max(260, W * 0.45)));
    const left = 44; const right = 8; const top = 26; const bottom = 40;
    const last = bins[bins.length - 1];
    const startUs = f.fit_start.value * 1e6;
    const t1 = last.tUs + last.widthUs / 2;
    const all = bins.flatMap((b) => [b.expected, b.counts]).filter((v) => v > 0);
    const lo = Math.floor(Math.log10(Math.max(0.5, Math.min(...all))));
    const hi = Math.max(lo + 1, Math.ceil(Math.log10(Math.max(1, ...all))));
    const x = (t) => left + ((t - startUs) / (t1 - startUs)) * (W - left - right);
    const y = (v) => top + ((hi - Math.log10(Math.max(10 ** lo, v))) / (hi - lo)) * (H - top - bottom);
    const parts = [histTitle, histDesc, s('text', { class: 'mw-head', x: 4, y: 15 }, `Made-up decays per ${num(last.widthUs * 1000, 4)} ns (log scale)`)];
    const every = Math.max(1, Math.ceil((hi - lo) / 6));
    for (let k = lo; k <= hi; k += every) {
      parts.push(s('path', { class: 'mw-grid', d: `M ${left} ${y(10 ** k).toFixed(1)} H ${W - right}` }),
        s('text', { class: 'mw-tick', x: left - 5, y: y(10 ** k) + 4, 'text-anchor': 'end' }, `10${power(k)}`));
    }
    const step = [2, 5, 10, 20, 50].find((v) => (t1 - startUs) / v <= (W < 500 ? 5 : 10)) || 50;
    for (let t = Math.ceil(startUs / step) * step; t <= t1; t += step) {
      parts.push(s('text', { class: 'mw-tick', x: x(t), y: H - bottom + 16, 'text-anchor': 'middle' }, num(t, 4)));
    }
    parts.push(s('text', { class: 'mw-tick', x: (left + W - right) / 2, y: H - 6, 'text-anchor': 'middle' }, 'Time into the fill (µs)'),
      s('path', { class: 'mw-curve', d: bins.map((b, i) => `${i ? 'L' : 'M'} ${x(b.tUs).toFixed(1)} ${y(b.expected).toFixed(1)}`).join(' ') }),
      s('path', { class: 'mw-dots', d: bins.filter((b) => b.counts > 0).map((b) => `M ${x(b.tUs).toFixed(1)} ${y(b.counts).toFixed(1)} h 0.01`).join(' ') }));
    histTitle.textContent = 'Decay positrons against time: the wiggle of the muon’s spin';
    histDesc.textContent = `${bins.length} time bins from ${num(startUs)} to ${num(t1, 4)} µs. The counts fall with the stretched muon lifetime of ${num(r.lifetimeUs, 4)} µs and wiggle every ${num(r.periodUs, 4)} µs. Dots are made-up counts, the line is the five-parameter formula. The table below has every bin.`;
    histSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    histSvg.dataset.bins = String(bins.length);
    histSvg.replaceChildren(...parts);
  }

  const binBody = h('tbody', {});
  const binTable = h('details', { class: 'mw-bins', id: 'mw-bins' }, [
    h('summary', {}, 'The histogram as a table'),
    h('div', { class: 'mw-scroll mw-tall', tabindex: '0', role: 'region', 'aria-label': 'The histogram as a table' },
      h('table', { class: 'mw-table', id: 'mw-bin-table' }, [
        h('caption', {}, 'Every time bin: made-up counts and the formula’s expectation'),
        h('thead', {}, h('tr', {}, ['Time (µs, bin middle)', 'Made-up counts', 'Formula'].map((w) => h('th', { scope: 'col' }, w)))),
        binBody,
      ])),
  ]);
  function fillBins() {
    binBody.replaceChildren(...(binTable.open ? bins.map((b) => h('tr', {}, [b.tUs.toFixed(3), String(b.counts), b.expected.toFixed(1)].map((v) => h('td', { class: 'mw-num' }, v)))) : []));
  }
  binTable.addEventListener('toggle', fillBins);

  // ------------------------------------------------------------------ how far each run took it
  const RUN_HEADS = ['Run', 'Positrons or electrons counted', 'Published statistical', 'Published total', 'This page, for comparison'];
  const runs = runsTable(data);
  const runTable = h('div', { class: 'mw-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'mw-runs-caption' }, h('table', { class: 'mw-table mw-runs', id: 'mw-runs' }, [
    h('caption', { id: 'mw-runs-caption' }, 'How far each run took it'),
    h('thead', {}, h('tr', {}, RUN_HEADS.map((w) => h('th', { scope: 'col' }, w)))),
    h('tbody', {}, runs.map((run) => {
      const node = data.runs.find((row) => row.id === run.id);
      return h('tr', { 'data-run': run.id }, [h('th', { scope: 'row' }, run.label),
        ...[many(run.positrons), h('span', {}, [`${num(run.publishedStatPpb)} ppb `, cite(node.statistical, 'source')]),
          h('span', {}, [`${num(run.publishedTotalPpb)} ppb `, cite(node.total, 'source')]),
          run.id === 'run1' ? 'the one the others are scaled from'
            : run.scaledPpb != null ? `Run-1 scaled as 1/√N: ${num(run.scaledPpb)} ppb` : `formula with A = 0.4: ${num(run.formulaPpb)} ppb (an estimate)`,
        ].map((v, i) => h('td', { 'data-label': RUN_HEADS[i + 1], class: 'mw-num' }, v))]);
    })),
  ]));
  const runsNote = h('p', { class: 'mw-small' }, [
    `Fermilab’s counts here are positrons above 1 GeV, so Run-1 has ${many(runs.find((x) => x.id === 'run1').positrons)}; the published case above counts those above 1.7 GeV, ${many(published.run1.positrons)}, which the simple formula with A = 0.4 needs. See the measured values: `,
    h('a', { href: '/atlas/view/plot/muon-g-2/value' }, 'the size of the anomaly'), ' and ',
    h('a', { href: '/atlas/view/plot/muon-g-2/precision' }, 'how precisely it is known'), '.',
  ]);

  // ------------------------------------------------------------------ the verdict
  const verdict = h('p', { class: 'mw-verdict', id: 'mw-verdict' });
  function fillVerdict() {
    const which = isCase(now, 'run1') ? 'run1' : isCase(now, 'jparc') ? 'jparc' : null;
    if (which === 'run1') {
      const node = data.runs.find((row) => row.id === 'run1').statistical;
      verdict.replaceChildren('Published case: Fermilab Run-1. ', `${many(now.positrons)} positrons give `, h('strong', {}, `${num(p.ppb)} ppb`),
        ' of statistical uncertainty; the experiment published ', h('strong', {}, node.display), ' (', cite(node, 'arXiv:2308.06230'), '). The spin wiggles at ',
        h('strong', {}, `${num(r.anomalousKHz, 6)} kHz`), '; Run-1d measured ', cite(f.frequency_run1, f.frequency_run1.display), ' (the field here is rounded to 1.45 T).');
    } else if (which === 'jparc') {
      verdict.replaceChildren('Published case: the J-PARC design, a small ring with no electric field. This page gets ', h('strong', {}, `${num(p.ppb)} ppb`),
        ' of statistical uncertainty; its paper expects ', h('strong', {}, data.jparc.statistical.display), ' (', cite(data.jparc.statistical, 'arXiv:1901.03047'), ').');
    } else verdict.replaceChildren('You have left the published cases. The buttons under the controls bring them back.');
    verdict.dataset.published = which || 'no';
  }

  // ------------------------------------------------------------------ drawing it all
  function draw() {
    r = ring(data, now);
    p = precision(data, now);
    bins = histogram(data, now);
    for (const c of CONTROLS) {
      if (c.options) continue;
      const { slider, box, out } = inputs[c.id];
      const words = c.id === 'positrons' ? many(now[c.id]) : `${rounded(c.id, now[c.id])}${c.id === 'anomaly' ? '' : ` ${c.unit}`}`;
      slider.value = String(c.log ? toStep(c.id, now[c.id]) : now[c.id]);
      slider.setAttribute('aria-valuetext', words);
      box.value = String(rounded(c.id, now[c.id]));
      out.textContent = words;
    }
    ringSelect.value = now.ring;
    asymmetryUsed.textContent = `A\u00a0=\u00a0${decayAsymmetry(data, now)}, P\u00a0=\u00a0${polarisation(data, now)}`;
    magicValue.textContent = num(r.magicGeVc, 4);
    fillVerdict();
    drawRing();
    fillReadings();
    fillCompare();
    fillWarnings();
    drawHistogram();
    fillBins();
    host.exportChanged();
  }

  function change(patch, atOnce = false) {
    view = tidy({ ...(view || {}), ...patch });
    now = clampInputs(data, view || {});
    draw();
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => {
      host.announce(`Ring radius ${metres(r.radiusM)}, ${num(r.anomalousKHz)} kilohertz, ${p.enoughWiggles ? `statistical precision ${num(p.ppb)} parts per billion` : 'the precision formula does not hold here'}.`);
    }, atOnce ? 0 : 600);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      address = JSON.stringify(view);
      state.patchQuietly({ wiggle: view });
    }, 250);
  }

  // ------------------------------------------------------------------ taking the numbers away
  const sourceIds = () => [...new Set(publishedValues(data).flatMap((v) => v.node.sources))];
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const reference = (id) => {
    const src = sources.byId?.[id];
    if (!src) return '';
    const ref = src.reference || {};
    return [src.title, src.publisher, ref.arxiv ? `arXiv:${ref.arxiv}` : '', ref.doi ? `doi:${ref.doi}` : '', src.date, src.url].filter(Boolean).join(', ');
  };
  const citationList = () => [
    `HEP Atlas, “${NAME}”, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...sourceIds().map((id, i) => `[${i + 1}] ${reference(id) || id}`),
  ].join('\n');
  const bibtex = () => `${sourceIds().map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    if (made.ok) return made.text.trim();
    // A listing with neither a DOI nor an arXiv number on file: cited by its address.
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},\n  year = {${String(src.date).slice(0, 4)}},\n  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const csv = () => buildCsv({
    preamble: [`HEP Atlas: ${NAME}`, `Link: ${where()}`, `Data version: ${data.version}`, `Accessed: ${accessDate()}`,
      'Outputs are this page’s simple formulas (statistical only, uniform field). The bin counts are made up: random draws around the formula.'],
    header: ['kind', 'name', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator'],
    rows: [
      ...downloadRows(data, now).map((row) => [row.kind, row.name, row.value, row.unit, row.source,
        row.source.split(' ').filter(Boolean).map(reference).join('; '), row.quote, row.locator]),
      ...bins.map((b) => ['made-up count', `bin centred at ${b.tUs.toFixed(3)} µs`, b.counts, 'positrons']),
      ...bins.map((b) => ['formula count', `bin centred at ${b.tUs.toFixed(3)} µs`, Number(b.expected.toPrecision(6)), 'positrons']),
    ],
  });
  const actions = h('div', { class: 'mw-row mw-actions' }, [
    button('mw-csv', 'Download the numbers (CSV)', () => downloadFile('muon-g-2-ring.csv', csv(), 'text/csv')),
    button('mw-cite', 'Download the sources (text)', () => downloadFile('muon-g-2-ring-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('mw-bib', 'Download BibTeX', () => downloadFile('muon-g-2-ring.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the method, and what is left out
  const method = h('section', { class: 'mw-method', 'aria-labelledby': 'mw-method-head' }, [
    h('h3', { id: 'mw-method-head' }, 'The method'),
    h('p', {}, 'In a field B the muon circles at radius r = p / (eB), and its spin turns ahead of its momentum at ωa = a eB / m: the wiggle frequency measures the anomaly a, the part of the muon’s magnetism beyond the simplest theory.'),
    h('p', {}, ['Decays follow N(t) = N₀ e^(−t/γτ) [1 + A P cos(ωa t)], and the statistical error is δa/a = √(2/N) / (ωa γτ A P): more positrons, more wiggles per lifetime (a stronger field, a faster muon), a larger asymmetry A or polarisation P all help. ',
      cite(f.asymmetry, 'Fermilab design report, chapter 16'), '. A focusing electric field adds a shift that drops out to first order at p = mc/√a (',
      cite(f.momentum_magic, 'E821 final report'), '; ', link('src:muons-arxiv-2104-03240', 'Run-1 beam dynamics'), ').']),
  ]);
  const omitted = h('section', { class: 'mw-left', 'aria-labelledby': 'mw-left-head' }, [
    h('h3', { id: 'mw-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'Every systematic uncertainty. The precision here is statistical only.',
      'The uncertainty of the field measurement: the field is taken as exact and uniform.',
      'Pileup, beam oscillations (coherent betatron motion), lost muons, the pitch correction and detector gain drifts.',
      'The positron energy threshold and acceptance: the asymmetry is one number for each ring, whatever the momentum.',
      'Muons that cannot be injected into a ring or stored in it.',
      `The histogram is made up, with the starting phase set to zero. For every ring it starts ${num(f.fit_start.value * 1e6)} µs into the fill and has one bin per ${f.cyclotron_fermilab.value} ns, as at Fermilab.`,
    ].map((w) => h('li', {}, w))),
  ]);

  const root = h('div', { class: 'mw-page' }, [
    h('p', { class: 'mw-intro' }, 'Muons circle in a magnet while their spins slowly turn ahead. Each decay positron remembers where the spin pointed, so the count wiggles in time. Change the ring and the data and watch how well the anomaly can be measured.'),
    verdict, controls, warnings,
    h('div', { class: 'mw-top' }, [h('figure', { class: 'mw-figure' }, ringSvg), readings]),
    h('section', { 'aria-labelledby': 'mw-compare-head' }, [h('h3', { id: 'mw-compare-head' }, 'Electric-field shift beside the statistical precision'), compare]),
    h('figure', { class: 'mw-figure' }, histBox),
    binTable, runTable, runsNote, actions, method, omitted,
  ]);
  host.body.append(root);

  const checks = publishedChecks(data);
  host.method.append(
    h('p', {}, 'This page against the papers, each computed at that paper’s own inputs:'),
    h('ul', { id: 'mw-checks' }, checks.map((c) => h('li', {}, `${CHECK_NAMES[c.id] || c.id}: ${num(c.computed, 6)} ${c.unit} here, ${num(c.published, 6)} ${c.unit} published`))),
    h('p', {}, 'Every value used, as published:'),
    h('ul', {}, publishedValues(data).map(({ name, node }) => h('li', {}, [`${name}: ${node.display}. `, h('q', {}, node.quote), ` (${node.locator}) `, link(node.sources[0], 'source')]))),
  );

  // Links inside the Atlas stay in the page.
  root.addEventListener('click', (event) => {
    const a = event.target.closest?.('a[href^="/atlas/view/"]');
    if (!a || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    ctx.navigate(state.patchFromLink(a.getAttribute('href')));
  });

  host.setExporter(() => ({
    figures: [ringSvg, histSvg],
    layout: 'column',
    notes: [
      `${num(now.momentum, 4)} GeV/c muons in ${num(now.field, 4)} T, ${many(now.positrons)} positrons, a = ${rounded('anomaly', now.anomaly)} × 10⁻³.`,
      'The histogram is made up: random draws around the five-parameter formula.',
    ],
  }));

  draw();
  let width = histBox.clientWidth;
  const observer = new ResizeObserver(() => {
    if (histBox.clientWidth === width) return;
    width = histBox.clientWidth;
    drawHistogram();
  });
  observer.observe(histBox);

  return {
    update(next) {
      const said = JSON.stringify(next.wiggle ?? null);
      if (said === address) return; // only the year moved
      address = said;
      view = next.wiggle ?? null;
      now = clampInputs(data, view || {});
      draw();
    },
    destroy() {
      destroyed = true;
      observer.disconnect();
      window.clearTimeout(timer);
      window.clearTimeout(spoken);
    },
  };
}
