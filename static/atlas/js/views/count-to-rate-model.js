// count-to-rate-model.js — the arithmetic of "From a handful of events to a branching ratio"
// (/atlas/view/count-to-rate). No DOM: tested in Node (tests/test_atlas_count_to_rate.py). Every
// number comes from data/atlas/models/count-to-rate.json, passed in as `data`.
//
// DESIGN NOTE (for the page, stage 2)
//
// Controls (address key, unit, range, default = the case's published number):
//   cr1  case            'na62' (default) or 'koto': the decay, the panel of the plot, the defaults
//   cr2  observed n      events, whole, 0..60        NA62 20, KOTO 0
//   cr3  "b,sigma_b"     expected background and its uncertainty, events, 0..30 and 0..10
//                        NA62 7.03, 0.935 (mean of +1.05 and -0.82); KOTO 0.252, 0.0813 (stat and
//                        syst in quadrature on each side, then the mean of the two)
//   cr4  SES             branching ratio per signal event, 1e-12..1e-8 (a logarithmic control)
//   cr5  "method,cl"     classical | fc | likelihood, and the confidence level 0.68..0.99
//                        NA62 likelihood, 0.6827 ("68% CL"); KOTO classical, 0.90
//                        ("classical" is only the key: the page must print METHOD_NAMES, because with
//                        a background it is the CLs, flat-prior limit, not the classical Poisson one)
// `inputsFrom` reads the keys, `addressOf` writes them (a key at its default is left out).
//
// The page draws: the headline (a limit, or a value with two errors); the interval on a line of
// signal events and of branching ratio; the three methods side by side (the text alternative); the
// likelihood curve -2 ln L(s)/L(best) with the level of the chosen CL; the significance; the point
// or arrow on the rare-kaon plot's panel (`point`), with the predictions; what one event fewer or
// more would give (`neighbours`), and the first count that is a measurement; how much of each error
// is counting and how much the background (`split`), and the size of the sensitivity's own
// uncertainty (`sesPart`, not folded into any interval).
//
// Illustrative: nothing is made up, but the sum is simpler than the papers'. The page must say so
// beside the headline ("one total count; the paper fits nine categories") and show the published
// number next to its own, from `published`.
//
// Leaves out, and how far the published cases are from the papers:
//  * NA62 fits nine categories, each with its own background and sensitivity. One total count gives
//    10.9 +4.1 -3.6 (x 1e-11) against 10.6 +4.0 -3.4: 3% high, errors within 3% and 5% (10.9 +4.0 -3.5
//    with the background taken as exact). The significance is
//    3.6 sigma here (3.9 with the background taken as exact) against 3.4 in the paper, whose test
//    statistic and background treatment the one total does not reproduce. The paper's +4.0 -3.4 is
//    statistical only, with +-0.9 systematic beside it (`published.syst`); the like-for-like errors
//    here are the exact-background ones, and the page must show the 0.9 next to the 4.0 and 3.4.
//  * KOTO: zero events give 2.303 x SES = 2.15e-9 against the published 2.2e-9. The paper also takes
//    the uncertainty of the sensitivity into account, which this page does not: averaged over a
//    9% Gaussian it would be 2.17e-9, which rounds to the published value.
//  * With zero events the CLs limit does not depend on the background, but the Feldman-Cousins one
//    falls as the expected background grows (2.4 events at b = 0, 0.9 at b = 30, 90% CL): a low limit
//    from a downward fluctuation, not a better experiment. The page must say so beside it.
//  * The sensitivity is taken as exact; its uncertainty (6% NA62, 9% KOTO) is shown apart.
//  * One Gaussian background uncertainty, cut at zero, stands for the papers' separate ones.
//  * The likelihood interval is a large-sample rule: for a few events it does not cover exactly, and
//    its upper end at zero events is well below the classical limit.
//
// The methods. s = expected signal events, BR = s x SES, b0 = expected background, P(n | s) the
// Poisson probability of n with mean s + b, averaged over b when sigma_b > 0 (PDG eq. 40.52).
//  * classical: upper limit only, P(N <= n | s) / P(N <= n | 0) = 1 - CL: the CLs limit, equal to
//    the Bayesian one with a flat prior (PDG eqs. 40.72, 40.82); with b = 0 the classical limit.
//  * fc: Feldman and Cousins' likelihood-ratio ordering (arXiv:physics/9711021), with their
//    rule that the upper end never rises as b grows, kept to 0.06 events. With sigma_b = 0 it gives
//    all 420 entries of their Tables II and IV within 0.025.
//  * likelihood: -2 ln [L(s)/L(best)] <= z^2, b re-fitted for every s (PDG eqs. 40.41, 40.78).

import { zFromP } from './discovery-model.js';

export const METHODS = ['classical', 'fc', 'likelihood'];
export const METHOD_NAMES = { classical: 'Upper limit (CLs, flat prior)', fc: 'Feldman and Cousins', likelihood: 'Likelihood' };

export const caseOf = (data, id) => data.cases.find((c) => c.id === id) || data.cases[0];

/** The case's background uncertainty, in events (see the design note). */
export function caseSigma(row) {
  const v = (key) => row.facts[key].value;
  if (row.facts.background_up) return (v('background_up') + v('background_down')) / 2;
  const stat = v('background_stat');
  return (Math.hypot(stat, v('background_syst_up')) + Math.hypot(stat, v('background_syst_down'))) / 2;
}

/** The published case's inputs. */
export function defaults(data, id) {
  const row = caseOf(data, id);
  const v = (key) => row.facts[key].value;
  return {
    case: row.id, observed: v('observed'), background: v('background'), sigma: caseSigma(row),
    ses: v('ses'), method: row.method, cl: v('cl'),
  };
}

const held = (data, key, value) => Math.min(data.controls[key].max, Math.max(data.controls[key].min, value));
const number = (text) => (typeof text === 'string' && text.trim() !== '' ? Number(text) : NaN);

/** Inputs from the address keys cr1..cr5: what is missing or unreadable is the case's own, what
 * is out of range is held at the end of the range. */
export function inputsFrom(data, address = {}) {
  const out = defaults(data, address.cr1);
  const put = (field, key, text) => {
    const value = number(text);
    if (Number.isFinite(value)) out[field] = held(data, key, value);
  };
  put('observed', 'observed', address.cr2);
  out.observed = Math.round(out.observed);
  const [b, sigma] = String(address.cr3 ?? '').split(',');
  put('background', 'background', b);
  put('sigma', 'background_sigma', sigma);
  put('ses', 'ses', address.cr4);
  const [method, cl] = String(address.cr5 ?? '').split(',');
  if (METHODS.includes(method)) out.method = method;
  put('cl', 'cl', cl);
  return out;
}

const short = (x) => String(Number(x.toPrecision(6)));

export function addressOf(data, inputs) {
  const base = defaults(data, inputs.case);
  const out = {};
  if (inputs.case !== data.cases[0].id) out.cr1 = inputs.case;
  if (inputs.observed !== base.observed) out.cr2 = String(inputs.observed);
  if (short(inputs.background) !== short(base.background) || short(inputs.sigma) !== short(base.sigma)) {
    out.cr3 = `${short(inputs.background)},${short(inputs.sigma)}`;
  }
  if (short(inputs.ses) !== short(base.ses)) out.cr4 = short(inputs.ses);
  if (inputs.method !== base.method || inputs.cl !== base.cl) out.cr5 = `${inputs.method},${short(inputs.cl)}`;
  return out;
}

// ------------------------------------------------------------------ the counting model
const NODES = 40; // Simpson intervals over the background's Gaussian (even)
const AHEAD = 1; // events of background above b that fc searches for a higher upper end

/** The background as a few weighted values: one when sigma = 0, else a Gaussian cut at zero. */
export function backgroundNodes(b0, sigma) {
  if (!(sigma > 0)) return { b: [b0], w: [1] };
  const lo = Math.max(0, b0 - 6 * sigma);
  const step = (b0 + 6 * sigma - lo) / NODES;
  const b = [];
  const w = [];
  let sum = 0;
  for (let i = 0; i <= NODES; i += 1) {
    const x = lo + i * step;
    const weight = (i === 0 || i === NODES ? 1 : i % 2 ? 4 : 2) * Math.exp(-0.5 * ((x - b0) / sigma) ** 2);
    b.push(x);
    w.push(weight);
    sum += weight;
  }
  return { b, w: w.map((x) => x / sum) };
}

/** P(n | s) for n = 0..top, averaged over the background. */
export function probabilities(nodes, s, top) {
  const out = new Float64Array(top + 1);
  for (let j = 0; j < nodes.b.length; j += 1) {
    const mean = s + nodes.b[j];
    let p = nodes.w[j] * Math.exp(-mean);
    for (let n = 0; n <= top; n += 1) {
      out[n] += p;
      p *= mean / (n + 1);
    }
  }
  return out;
}

const topFor = (s, nodes, n) => {
  const mean = s + nodes.b[nodes.b.length - 1];
  return Math.max(n + 20, Math.ceil(mean + 8 * Math.sqrt(mean) + 20));
};

/** The s where `test` changes from true (at lo) to false (at hi). */
function edge(test, lo, hi, tolerance = 1e-4) {
  let a = lo;
  let z = hi;
  while (Math.abs(z - a) > tolerance) {
    const mid = (a + z) / 2;
    if (test(mid)) a = mid; else z = mid;
  }
  return (a + z) / 2;
}

// ------------------------------------------------------------------ classical (CLs, flat prior)
export function classicalInterval(n, b0, sigma, cl) {
  const nodes = backgroundNodes(b0, sigma);
  const atMost = (s) => probabilities(nodes, s, n).reduce((a, x) => a + x, 0);
  const none = atMost(0);
  const allowed = (s) => atMost(s) / none > 1 - cl;
  let hi = n + 5;
  while (allowed(hi)) hi *= 2;
  return { lo: 0, hi: edge(allowed, 0, hi) };
}

// ------------------------------------------------------------------ Feldman and Cousins
function fcTest(n0, b0, sigma, cl) {
  const nodes = backgroundNodes(b0, sigma);
  const best = [];
  // The largest P(n | s) over s >= 0: the denominator of the ranking ratio.
  const bestOf = (n) => {
    if (best[n] !== undefined) return best[n];
    let lnFactorial = 0;
    for (let k = 2; k <= n; k += 1) lnFactorial += Math.log(k);
    /** Sum over the background of P(n) x f(mean): P(n | s) itself, or its slope in s. */
    const sum = (s, f) => {
      let total = 0;
      for (let j = 0; j < nodes.b.length; j += 1) {
        const mean = s + nodes.b[j];
        const p = mean > 0 ? Math.exp(n * Math.log(mean) - mean - lnFactorial) : Number(n === 0);
        total += nodes.w[j] * p * f(mean);
      }
      return total;
    };
    let s = Math.max(0, n - nodes.b[0]);
    if (nodes.b.length > 1) {
      const rising = (x) => n > 0 && sum(x, (mean) => (mean > 0 ? n / mean - 1 : 0)) > 0;
      s = rising(0) ? edge(rising, 0, n + 1, 0.01) : 0;
    }
    best[n] = sum(s, () => 1);
    return best[n];
  };
  /** Is n0 inside the acceptance region of s? */
  return (s) => {
    const p = probabilities(nodes, s, topFor(s, nodes, n0));
    const mine = (p[n0] / bestOf(n0)) * (1 + 1e-10);
    let above = 0;
    for (let n = 0; n < p.length && above < cl; n += 1) {
      if (n !== n0 && p[n] > 1e-12 && p[n] / bestOf(n) > mine) above += p[n];
    }
    return above < cl;
  };
}

/** n0 is left out of s = 0: the interval starts above zero. */
export const fcExcludesZero = (n, b, sigma, cl) => !fcTest(n, b, sigma, cl)(0);

export function fcInterval(n, b, sigma, cl) {
  const accepts = fcTest(n, b, sigma, cl);
  const guess = likelihoodInterval(n, b, sigma, cl);
  // the lowest accepted s
  let lo = 0;
  if (!accepts(0)) {
    let s = Math.max(0, guess.lo - 2);
    while (s > 0 && accepts(s)) s = Math.max(0, s - 2);
    while (!accepts(s + 0.05)) s += 0.05;
    lo = edge((x) => !accepts(x), s, s + 0.05);
  }
  // the highest accepted s
  let top = guess.hi + 4;
  while (accepts(top)) top += 4;
  while (top > 0 && !accepts(top)) top = Math.max(0, top - 0.05);
  let hi = edge(accepts, top, top + 0.05);
  // The paper's rule: the upper end does not increase with b, so it is the highest over b' >= b.
  // The saw-tooth from the whole numbers is still there when b is uncertain (up to 0.3 events), so
  // the search is made for every sigma_b.
  const step = sigma > 0 ? 0.05 : 0.0025;
  for (let k = 1; k <= Math.round(AHEAD / step); k += 1) {
    const further = fcTest(n, b + k * step, sigma, cl);
    for (const d of [0.25, 0.2, 0.15, 0.1, 0.05, 0.002]) {
      if (further(hi + d)) {
        let s = hi + d;
        while (further(s + 0.05)) s += 0.05;
        hi = edge(further, s, s + 0.05);
        break;
      }
    }
  }
  return { lo, hi };
}

// ------------------------------------------------------------------ likelihood
/** ln L at signal s, with the background re-fitted under its Gaussian (constants dropped). */
export function logLikelihood(n, s, b0, sigma) {
  let b = b0;
  if (sigma > 0) {
    const c = sigma * sigma - s - b0;
    const mean = (-c + Math.sqrt(c * c + 4 * n * sigma * sigma)) / 2;
    b = Math.max(0, mean - s);
  }
  const mean = s + b;
  const pull = sigma > 0 ? 0.5 * ((b - b0) / sigma) ** 2 : 0;
  if (n === 0) return -mean - pull;
  return mean > 0 ? n * Math.log(mean) - mean - pull : -Infinity;
}

export const bestSignal = (n, b) => Math.max(0, n - b);

/** -2 ln [L(s) / L(best)]. */
export const deviance = (n, s, b, sigma) => Math.max(0,
  2 * (logLikelihood(n, bestSignal(n, b), b, sigma) - logLikelihood(n, s, b, sigma)));

/** The deviance that bounds an interval at this confidence level: 1.00 at 68.27%, 2.71 at 90%. */
export const devianceLevel = (cl) => zFromP((1 - cl) / 2) ** 2;

export function likelihoodInterval(n, b, sigma, cl) {
  const level = devianceLevel(cl);
  const inside = (s) => deviance(n, s, b, sigma) <= level;
  const s0 = bestSignal(n, b);
  let far = s0 + 5;
  while (inside(far)) far *= 2;
  return { lo: inside(0) ? 0 : edge((s) => !inside(s), 0, s0, 1e-6), hi: edge(inside, s0, far, 1e-6) };
}

export const INTERVALS = { classical: classicalInterval, fc: fcInterval, likelihood: likelihoodInterval };

// ------------------------------------------------------------------ significance
/** p = P(N >= n | background only) and Z. p >= 0.5 is Z = 0; with no background at all p = 0 and
 * Z is null (no finite number). */
export function significance(n, b, sigma) {
  if (n <= 0) return { p: 1, z: 0 };
  const nodes = backgroundNodes(b, sigma);
  const p = probabilities(nodes, 0, topFor(0, nodes, n) + 40);
  let tail = 0;
  for (let k = p.length - 1; k >= n; k -= 1) tail += p[k];
  tail = Math.min(1, tail);
  if (!(tail > 0)) return { p: 0, z: null };
  return { p: tail, z: tail < 0.5 ? zFromP(tail) : 0 };
}

// ------------------------------------------------------------------ what the page shows
/** One method's answer in branching ratio. `kind` is 'measurement' when the interval starts above
 * zero and 'limit' when it reaches zero (the classical method only ever gives a limit). */
export function result(method, { observed: n, background: b, sigma, cl, ses }) {
  const { lo, hi } = INTERVALS[method](n, b, sigma, cl);
  const value = bestSignal(n, b) * ses;
  const kind = lo > 0 ? 'measurement' : 'limit';
  return {
    method, kind, events: { lo, hi }, value, lo: lo * ses, hi: hi * ses,
    plus: kind === 'measurement' ? hi * ses - value : null,
    minus: kind === 'measurement' ? value - lo * ses : null,
  };
}

/** How much of each side of the interval is counting and how much the background's uncertainty
 * (added in quadrature), in branching ratio. For a limit: how far the uncertainty moves it. */
export function split(inputs, mine = result(inputs.method, inputs)) {
  const exact = inputs.sigma > 0 ? result(inputs.method, { ...inputs, sigma: 0 }) : mine;
  if (mine.kind === 'limit') return { kind: 'limit', counting: exact.hi, total: mine.hi, background: mine.hi - exact.hi };
  const side = (total, counting) => ({ total, counting, background: Math.sqrt(Math.max(0, total ** 2 - counting ** 2)) });
  return {
    kind: 'measurement',
    plus: side(mine.hi - mine.value, exact.hi - exact.value),
    minus: side(mine.value - mine.lo, exact.value - exact.lo),
  };
}

/** The smallest observed count (0..max) at which the chosen method starts above zero, or null. */
export function firstMeasurement(data, { method, background: b, sigma, cl }) {
  if (method === 'classical') return null;
  const above = method === 'fc'
    ? (n) => fcExcludesZero(n, b, sigma, cl)
    : (n) => deviance(n, 0, b, sigma) > devianceLevel(cl);
  for (let n = Math.ceil(b); n <= data.controls.observed.max; n += 1) if (n > b && above(n)) return n;
  return null;
}

export function compute(data, inputs) {
  const row = caseOf(data, inputs.case);
  const all = Object.fromEntries(METHODS.map((m) => [m, result(m, inputs)]));
  const mine = all[inputs.method];
  const { max } = data.controls.observed;
  const neighbours = [-1, 0, 1].map((d) => inputs.observed + d).filter((n) => n >= 0 && n <= max)
    .map((observed) => ({ observed, ...(observed === inputs.observed ? mine : result(inputs.method, { ...inputs, observed })) }));
  const relative = row.facts.ses_uncertainty.value / row.facts.ses.value;
  const scale = row.panel_scale;
  return {
    methods: all,
    headline: mine,
    significance: significance(inputs.observed, inputs.background, inputs.sigma),
    countingSignificance: significance(inputs.observed, inputs.background, 0),
    split: split(inputs, mine),
    // the sensitivity's own uncertainty, carried to the result (not inside any interval above)
    sesPart: (mine.kind === 'measurement' ? mine.value : mine.hi) * relative,
    neighbours,
    firstMeasurement: firstMeasurement(data, inputs),
    // in the units of the plot's panel, rare-kaon-decays
    point: mine.kind === 'measurement'
      ? { plot: 'rare-kaon-decays', panel: row.panel, kind: 'value', value: mine.value / scale, lo: mine.lo / scale, hi: mine.hi / scale }
      : { plot: 'rare-kaon-decays', panel: row.panel, kind: 'limit', value: mine.hi / scale, lo: null, hi: null },
  };
}

/** The likelihood curve: deviance against branching ratio, from 0 past the upper end. */
export function likelihoodCurve(inputs, points = 101) {
  const { observed: n, background: b, sigma, cl, ses } = inputs;
  const end = 1.6 * likelihoodInterval(n, b, sigma, Math.max(cl, 0.95)).hi;
  return Array.from({ length: points }, (_, i) => {
    const s = (end * i) / (points - 1);
    return { events: s, br: s * ses, deviance: deviance(n, s, b, sigma) };
  });
}

// ------------------------------------------------------------------ words for numbers
/** The power of ten a result is printed in: that of the single event sensitivity, rounded
 * (NA62 1e-11, KOTO 1e-9, as the papers print them). */
export const exponentFor = (ses) => Math.round(Math.log10(ses));

const SUPER = { '-': '\u207b', 0: '\u2070', 1: '\u00b9', 2: '\u00b2', 3: '\u00b3', 4: '\u2074', 5: '\u2075', 6: '\u2076', 7: '\u2077', 8: '\u2078', 9: '\u2079' };
export const tenTo = (e) => `10${[...String(e)].map((c) => SUPER[c]).join('')}`;

/** Decimals that give `x` three figures. */
const decimals = (x) => (x > 0 ? Math.min(6, Math.max(0, 2 - Math.floor(Math.log10(x) + 1e-9))) : 0);

/** A result in branching ratio as the papers write it: "(10.9 +4.1 \u22123.6) \u00d7 10\u207b\u00b9\u00b9"
 * or "< 2.15 \u00d7 10\u207b\u2079". The errors have the value's decimals. */
export function resultText(r, ses) {
  const e = exponentFor(ses);
  const in10 = (x) => x / 10 ** e;
  if (r.kind === 'limit') return `< ${in10(r.hi).toFixed(decimals(in10(r.hi)))} \u00d7 ${tenTo(e)}`;
  const d = decimals(in10(r.value));
  return `(${in10(r.value).toFixed(d)} +${in10(r.plus).toFixed(d)} \u2212${in10(r.minus).toFixed(d)}) \u00d7 ${tenTo(e)}`;
}

/** The published result of a case, in the same form (the power of ten is the case's own). */
export function publishedText(data, id) {
  const row = caseOf(data, id);
  const e = exponentFor(row.facts.ses.value);
  const main = (row.published.upper || row.published.value).value / 10 ** e;
  // three figures for the central number; its errors get the same decimals, as the paper prints them
  const places = Math.max(0, 2 - Math.floor(Math.log10(main) + 1e-9));
  const v = (key) => (row.published[key].value / 10 ** e).toFixed(places);
  if (row.published.upper) return `< ${Number(v('upper'))} \u00d7 ${tenTo(e)}`;
  return `(${v('value')} +${v('plus')} \u2212${v('minus')} (stat) \u00b1 ${v('syst')} (syst)) \u00d7 ${tenTo(e)}`;
}

/** Which of the page's warnings apply: where the simple sum stops being a good guide. */
export function warnings({ observed, background, sigma, method }) {
  const out = [];
  if (method === 'fc' && observed <= background) out.push('fc-background');
  if (method === 'likelihood' && observed < 5) out.push('likelihood-few');
  if (sigma > 0 && sigma > background / 2) out.push('sigma-wide');
  return out;
}

/** Rows for the published marks of the plot's panel, as the plot's bundle gives them; `bars` adds
 * a row for each end of an error bar (the CSV). */
export function plotRows(panel, papers, bars = false) {
  return panel.points.filter((p) => p.draw !== false && p.series !== 'prediction').flatMap((p) => {
    const paper = papers?.[p.from]?.paper || {};
    const row = {
      what: 'published mark on the plot', name: `${papers?.[p.from]?.label || p.from} (${p.kind === 'limit' ? 'upper limit' : 'value'})`,
      value: p.value, unit: p.unit === '10^-11' ? '10^-11 branching ratio' : 'branching ratio', source: p.sources[0],
      paper: [paper.title, paper.journal, paper.arxiv && `arXiv:${paper.arxiv}`].filter(Boolean).join(', ') || p.sources[0],
      where: p.locator, quote: p.quote,
    };
    if (!bars || !p.bar) return [row];
    return [row, ...['lower', 'upper'].map((end, i) => ({ ...row, name: `${row.name}: ${end} end of the error bar`, value: p.bar[i] }))];
  });
}

// ------------------------------------------------------------------ "Download the numbers"
/** Rows of the CSV: inputs, outputs, the likelihood curve and every published value used, each
 * published value and method with its source id, paper, place and quote. */
export function downloadRows(data, inputs) {
  const row = caseOf(data, inputs.case);
  const out = compute(data, inputs);
  const rows = [];
  const add = (what, name, value, unit = '', node = null) => rows.push({
    what, name, value, unit,
    source: node ? node.sources[0] : '', paper: node ? data.papers[node.sources[0]] : '',
    where: node?.locator ?? '', quote: node?.quote ?? '',
  });
  add('input', 'case', row.name);
  add('input', 'observed events', inputs.observed, 'events');
  add('input', 'expected background', inputs.background, 'events');
  add('input', 'background uncertainty', inputs.sigma, 'events');
  add('input', 'single event sensitivity', inputs.ses, 'branching ratio per event');
  add('input', 'method', METHOD_NAMES[inputs.method]);
  add('input', 'confidence level', inputs.cl);
  add('input', 'background uncertainty of the published case (mean of its two sides)', caseSigma(row), 'events');
  for (const method of METHODS) {
    const r = out.methods[method];
    add('output', `${METHOD_NAMES[method]}: kind`, r.kind);
    if (r.kind === 'measurement') add('output', `${METHOD_NAMES[method]}: best value`, r.value, 'branching ratio');
    add('output', `${METHOD_NAMES[method]}: lower end`, r.lo, 'branching ratio');
    add('output', `${METHOD_NAMES[method]}: upper end`, r.hi, 'branching ratio');
  }
  add('output', 'p-value of background only', out.significance.p);
  add('output', 'significance', out.significance.z ?? 'not finite', 'sigma');
  add('output', 'sensitivity uncertainty carried to the result (not in the intervals)', out.sesPart, 'branching ratio');
  if (out.split.kind === 'measurement') {
    for (const side of ['plus', 'minus']) {
      add('output', `${side} error from counting`, out.split[side].counting, 'branching ratio');
      add('output', `${side} error from the background`, out.split[side].background, 'branching ratio');
    }
  } else add('output', 'limit with the background taken as exact', out.split.counting, 'branching ratio');
  for (const n of out.neighbours) {
    add('output', `with ${n.observed} observed: ${n.kind}, upper end`, n.hi, 'branching ratio');
    add('output', `with ${n.observed} observed: ${n.kind}, lower end`, n.lo, 'branching ratio');
  }
  for (const p of likelihoodCurve(inputs)) add('likelihood curve', `-2 ln L ratio at BR ${p.br.toExponential(4)}`, p.deviance);
  for (const [name, node] of Object.entries(row.facts)) add('published input', name, node.value, node.unit, node);
  for (const [name, node] of Object.entries(row.published)) add('published result', name, node.value, node.unit, node);
  for (const p of row.predictions) {
    add('prediction', p.label, p.value.value, p.value.unit, p.value);
    add('prediction', `${p.label}: uncertainty`, p.uncertainty.value, p.uncertainty.unit, p.uncertainty);
  }
  for (const [name, node] of Object.entries({ 'paper\'s method': row.how, ...data.methods })) {
    add('method', name, node.what, '', node);
  }
  return rows;
}
