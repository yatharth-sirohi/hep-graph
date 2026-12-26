// agree-model.js — pure: "Do these measurements agree?" (A41). The combining rules of the
// Particle Data Group's introduction (weighted average, chi-square, scale factor), one common
// error shared by every chosen result, which results may be combined, and the CSV.
// The marks, their words and their numbers are the plot's own (plot-model.js buildModel).
// No DOM, so tests/test_atlas_agree.py runs it under Node.

import { buildCsv } from '../research/files.js';
import { conversionText, paperId } from './plot-model.js';

/** The panels the tool opens on: history plots whose y axis is one physical quantity. */
export const PANELS = {
  'w-mass': ['main', 'first'],
  'higgs-mass': ['main'],
  'muon-g-2': ['value'],
  'neutrino-mixing': ['dm2-32', 'theta23', 'theta13', 'dm2-21', 'theta12'],
};

export const combinable = (plot, panel) => !!PANELS[plot]?.includes(panel);

/** `{ plot, panel }` of an address's argument; no panel: the plot's first. */
export function parseArg(arg) {
  const [plot = '', panel = ''] = String(arg || 'w-mass').split('/');
  return { plot: plot || 'w-mass', panel: panel || PANELS[plot || 'w-mass']?.[0] || '' };
}

// ------------------------------------------------------------------ the statistics

/** ln Γ(x), Lanczos. */
function lnGamma(x) {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x;
  const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let sum = 1.000000000190015;
  for (const k of c) sum += k / ++y;
  return -t + Math.log(2.5066282746310005 * sum / x);
}

/** The probability that chi-square with `ndof` degrees of freedom is at least `chi2`: the
 * upper regularised gamma function Q(ndof/2, chi2/2). */
export function chi2Prob(chi2, ndof) {
  if (!(ndof > 0)) return null;
  if (!(chi2 > 0)) return 1;
  const a = ndof / 2;
  const x = chi2 / 2;
  const front = Math.exp(-x + a * Math.log(x) - lnGamma(a));
  if (x < a + 1) {
    let term = 1 / a;
    let sum = term;
    for (let n = 1; n < 500; n += 1) {
      term *= x / (a + n);
      sum += term;
      if (term < sum * 1e-15) break;
    }
    return Math.max(0, 1 - sum * front);
  }
  let b = x + 1 - a;
  let c = 1e300;
  let d = 1 / b;
  let h = d;
  for (let n = 1; n < 500; n += 1) {
    const an = -n * (n - a);
    b += 2;
    d = an * d + b;
    d = 1 / (Math.abs(d) < 1e-300 ? 1e-300 : d);
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    h *= d * c;
    if (Math.abs(d * c - 1) < 1e-15) break;
  }
  return front * h;
}

/** The largest shared error the chosen results can hold: just under the smallest error. */
export function maxShared(sigmas) {
  return sigmas.length ? Math.min(...sigmas) * 0.99 : 0;
}

/**
 * Combine `rows` (`{ value, sigma }`) with a `shared` error carried by all of them, in the
 * same unit: V = diag(σ² − c²) + c². Its best linear average weighs by 1/(σ² − c²), its
 * variance is 1/Σw + c², and chi-square is Σ w (x − x̄)². With c = 0 these are the Particle
 * Data Group's Eqs. (1) and (2). `scale: false` leaves the scale factor off the error.
 * Returns null for no rows.
 */
export function combine(rows, { shared = 0, scale = true } = {}) {
  const n = rows.length;
  if (!n) return null;
  const c = Math.min(Math.max(0, shared), maxShared(rows.map((r) => r.sigma)));
  const weights = rows.map((r) => 1 / (r.sigma ** 2 - c ** 2));
  const total = weights.reduce((a, b) => a + b, 0);
  // Worked about the first value, so that a muon's 116 592 070 loses no digits.
  const base = rows[0].value;
  const mean = base + rows.reduce((sum, r, i) => sum + weights[i] * (r.value - base), 0) / total;
  const error = Math.sqrt(1 / total + c ** 2);
  const parts = rows.map((r, i) => weights[i] * (r.value - mean) ** 2);
  const chi2 = parts.reduce((a, b) => a + b, 0);
  const ndof = n - 1;
  // S from the precise results only (PDG's ceiling), and only when chi-square exceeds N − 1.
  const ceiling = 3 * Math.sqrt(n) * error;
  const precise = rows.map((r, i) => i).filter((i) => rows[i].sigma <= ceiling);
  let factor = 1;
  if (ndof > 0 && chi2 > ndof && precise.length > 1) {
    factor = Math.max(1, Math.sqrt(precise.reduce((sum, i) => sum + parts[i], 0) / (precise.length - 1)));
  }
  return {
    n, mean, error, shared: c, chi2, ndof,
    p: ndof > 0 ? chi2Prob(chi2, ndof) : null,
    factor, scaled: scale && factor > 1,
    quoted: scale ? error * factor : error,
    weights: weights.map((w) => w / total),
    // Only where S was worked out at all.
    left: factor > 1 ? rows.length - precise.length : 0,
  };
}

/** How far a result sits from the average, in standard deviations. A result inside the average
 * is correlated with it, so its difference has variance σ² − δx̄²; one outside is independent,
 * σ² + δx̄². Null where that is nothing (the only result in the average). */
export function pull(row, result, inside) {
  if (!result) return null;
  const variance = inside ? row.sigma ** 2 - result.error ** 2 : row.sigma ** 2 + result.error ** 2;
  if (inside && (result.n < 2 || !(variance > row.sigma ** 2 * 1e-9))) return null;
  return (row.value - result.mean) / Math.sqrt(variance);
}

/** The result of a set in words. */
export function verdict(result) {
  if (!result) return 'Nothing is chosen.';
  if (result.ndof < 1) return 'One result: there is nothing to compare it with.';
  if (result.chi2 <= result.ndof) return 'These results agree: they scatter no more than their errors allow.';
  if (result.p >= 0.05) return 'More scatter than the errors lead one to expect, but not unusual.';
  return 'These results are in tension: scatter like this would be rare if every error were right.';
}

// ------------------------------------------------------------------ what may be combined

const fileOf = (id) => id.split('#')[0];

/** The experiments a paper's words name: "CDF and D0" is two. */
export function membersOf(paper) {
  return String(paper?.experiment_text || '').replace(/\s*\([^)]*\)/g, '').split(/\s*,\s*|\s+and\s+/).filter(Boolean);
}

/** `value` and `sigma` of one mark of the plot, or why it cannot go into an average. */
export function measurementOf(item) {
  const { point, paper } = item;
  const no = (why) => ({ ok: false, why });
  if (paper.role === 'average') return no('It is already an average of measurements. Compare with it instead.');
  if (paper.role === 'prediction') return no('It is a prediction, not a measurement. Compare with it instead.');
  if (point.kind !== 'value' || point.value === undefined) return no('The paper gives a range or a limit, not a value with an error.');
  if (!point.bar) return no('No uncertainty of this value is entered in the Atlas.');
  const level = point.level?.value;
  if (level !== undefined && !(level >= 0.68 && level <= 0.69)) return no(`Its error is a ${Math.round(level * 100)}% range, not one standard deviation.`);
  const sigma = (point.bar[1] - point.bar[0]) / 2;
  if (!(sigma > 0)) return no('No uncertainty of this value is entered in the Atlas.');
  return { ok: true, value: point.value, sigma, uneven: Math.abs((point.bar[1] - point.value) - (point.value - point.bar[0])) > sigma * 1e-6 };
}

const CHANNELS = { 'four-lepton': 'four leptons', diphoton: 'two photons' };

/** The plot's model with its marks told apart by name: one paper's results in several decay
 * channels print one label, so those say their channel too. A copy: the plot's is not changed. */
export function distinctNames(model) {
  const count = new Map();
  for (const { fullName } of model.items) count.set(fullName, (count.get(fullName) || 0) + 1);
  const named = (item) => (count.get(item.fullName) > 1 && item.point.channel
    ? { ...item, fullName: `${item.fullName}, ${CHANNELS[item.point.channel] || item.point.channel}` } : item);
  return { ...model, items: model.items.map(named) };
}

/** How the value compared with stands to the ticked results: 'independent' (a prediction, or a
 * measurement sharing no data with any of them), 'average' (its inputs are not recorded here,
 * so it may share data), or 'shared'. */
export function relation(reference, chosen, rules) {
  if (reference.paper.role === 'prediction') return 'independent';
  if (reference.paper.role === 'average') return 'average';
  return chosen.some((item) => item.id === reference.id || overlap(reference, item, rules)) ? 'shared' : 'independent';
}

/** Which file holds which other's data: it replaced it, or its paper says it adds its data. */
export function coverage(model) {
  const direct = new Map();
  const add = (holder, held) => {
    if (!direct.has(holder)) direct.set(holder, new Set());
    direct.get(holder).add(held);
  };
  for (const { point } of [...model.items, ...model.notDrawn]) {
    if (point.superseded_by) add(point.superseded_by, fileOf(point.id));
    for (const older of point.includes_data_of || []) add(fileOf(point.id), older);
  }
  return (holder, held) => {
    const seen = new Set([holder]);
    const queue = [holder];
    while (queue.length) {
      for (const next of direct.get(queue.pop()) || []) {
        if (next === held) return true;
        if (!seen.has(next)) { seen.add(next); queue.push(next); }
      }
    }
    return false;
  };
}

/** A mark's quantity where it is not quite the axis's own: the record's `quantity`, or the
 * reactors' Δm²ee, which only its definition names. */
export function quantityOf({ point }) {
  return point.quantity || (/^\|?Δm²ee/.test(point.definition || '') ? 'Δm²ee' : '');
}

/** Why two marks must not be averaged together, or null where nothing says they share data.
 * `covers` is coverage(model); `contains` is agree.json's. */
export function overlap(a, b, { covers, contains = {} }) {
  const [fa, fb] = [a, b].map((i) => fileOf(i.id));
  const differ = (key) => !!a.point[key] && !!b.point[key] && a.point[key] !== b.point[key];
  const [qa, qb] = [a, b].map(quantityOf);
  if (qa !== qb) return `They are not the same quantity (${qa || 'the axis’s own'} and ${qb || 'the axis’s own'}).`;
  if (fa === fb) return differ('channel') ? null : 'Both are from one paper, and nothing here shows that their data are separate.';
  if (covers(fa, fb)) return `${a.fullName} uses the data of ${b.fullName}, or replaces it.`;
  if (covers(fb, fa)) return `${b.fullName} uses the data of ${a.fullName}, or replaces it.`;
  if (a.point.with_others || b.point.with_others) return 'One is a fit that also uses other experiments’ data, so the two may share data.';
  const ma = contains[a.id]?.experiments || membersOf(a.paper);
  const mb = contains[b.id]?.experiments || membersOf(b.paper);
  const both = ma.filter((name) => mb.includes(name));
  if (!both.length) return null;
  if (differ('channel') || differ('run')) return null;
  return `Both use ${both.join(' and ')} data, and nothing here shows that the two data sets are separate.`;
}

/** The chosen ids that `item` overlaps, as `{ with, why }`, or null. */
export function clash(item, chosen, rules) {
  for (const other of chosen) {
    if (other.id === item.id) continue;
    const why = overlap(item, other, rules);
    if (why) return { with: other, why };
  }
  return null;
}

/** A panel without a published case starts from results still standing, the most precise
 * first (the axis's own quantity before a near relative such as Δm²₃₁), each kept only if it
 * shares no data with those before it. */
export function standingSet(model, rules) {
  const chosen = [];
  const open = model.items.filter((i) => !i.superseded && measurementOf(i).ok)
    .sort((a, b) => !!quantityOf(a) - !!quantityOf(b) || measurementOf(a).sigma - measurementOf(b).sigma || a.id.localeCompare(b.id));
  for (const item of open) if (!clash(item, chosen, rules)) chosen.push(item);
  return chosen.map((i) => i.id);
}

// ------------------------------------------------------------------ the address

/** `#` of a mark's id is written `.` in the address. */
export const idToParam = (id) => id.replace('#', '.');

export function selectionParam(ids) {
  return ids.length ? ids.map(idToParam).join(',') : 'none';
}

/** The ids `ag1` names, in the model's order, skipping what cannot be combined or overlaps
 * what came before it; null where the address says nothing usable. */
export function selectionFrom(text, model, rules) {
  if (!text) return null;
  if (text === 'none') return { ids: [], dropped: 0 };
  const asked = new Set(String(text).split(','));
  const found = model.items.filter((i) => asked.has(idToParam(i.id)));
  if (!found.length) return null;
  const chosen = [];
  for (const item of found) if (measurementOf(item).ok && !clash(item, chosen, rules)) chosen.push(item);
  return { ids: chosen.map((i) => i.id), dropped: asked.size - chosen.length };
}

export function sharedFrom(text) {
  const n = Number(text);
  return /^(\d+\.?\d*|\.\d+)(e-?\d+)?$/.test(String(text || '')) && Number.isFinite(n) ? n : 0;
}

// ------------------------------------------------------------------ numbers in words

/** Decimal places that give an error two significant figures. */
export function places(error) {
  if (!(error > 0)) return 0;
  return Math.max(0, 1 - Math.floor(Math.log10(error)));
}

export const fixed = (value, digits) => value.toFixed(Math.min(12, digits));

export function pText(p) {
  if (p === null) return 'none';
  if (p < 0.001) return `${p.toExponential(1)}`;
  return p > 0.995 ? 'over 0.99' : p.toFixed(p < 0.1 ? 3 : 2);
}

// ------------------------------------------------------------------ taking it away

export const CSV_HEADER = ['section', 'name', 'value', 'error', 'unit', 'weight', 'pull', 'source_id', 'reference', 'locator', 'quote', 'note'];

/** What was done to the printed numbers of a mark, for whoever checks a row against its quote. */
const noteOf = (item, model) => {
  const how = conversionText(item.point, model.panel);
  return [quantityOf(item) && `This is ${quantityOf(item)}`, how && `Converted: ${how}`, measurementOf(item).uneven && 'Unequal errors: their mean is given'].filter(Boolean).join('. ');
};

const sourceOf = (item) => (item.paper.sources || []).find((s) => (item.point.sources || []).includes(s.id)) || (item.paper.sources || [])[0];

/**
 * `view`: `{ model, unit, result, shared, scale, chosen: [{ item, value, sigma, weight, pull }],
 * reference: { item, value, sigma } | null, rules: agree.json's rules, contains, ruleSources }`.
 */
export function csvText(view, { link, accessed }) {
  const { model, unit, result, chosen, reference, scale, rules } = view;
  const row = (section, name, more = {}) => {
    const all = { section, name, ...more };
    return CSV_HEADER.map((key) => all[key] ?? '');
  };
  const published = (section, entry, more) => row(section, entry.item.fullName, {
    value: entry.value, error: entry.sigma, unit,
    source_id: sourceOf(entry.item)?.id, reference: paperId(entry.item.paper.paper) || sourceOf(entry.item)?.url,
    locator: entry.item.point.locator, quote: entry.item.point.quote, note: noteOf(entry.item, model), ...more,
  });
  const rows = [
    row('input', 'Results ticked', { value: chosen.length }),
    row('input', 'Error shared by all of them', { value: result?.shared ?? 0, unit }),
    row('input', 'Scale factor applied', { value: scale ? 'yes' : 'no' }),
  ];
  if (result) {
    rows.push(
      row('output', 'Simple average made on this page, not a published result', { value: result.mean, error: result.quoted, unit }),
      row('output', 'Error before the scale factor', { value: result.error, unit }),
      row('output', 'Chi-square', { value: result.chi2 }),
      row('output', 'Degrees of freedom', { value: result.ndof }),
      row('output', 'p-value', { value: result.p ?? '' }),
      row('output', 'Scale factor S', { value: result.factor }),
    );
  }
  rows.push(...chosen.map((entry) => published('published value, ticked', entry, { weight: entry.weight, pull: entry.pull ?? '' })));
  if (reference) rows.push(published('published value, compared with', reference));
  for (const rule of rules) {
    rows.push(row('method', rule.title, { source_id: rule.sources.join(' '), reference: view.ruleSources?.[rule.sources[0]]?.url, locator: rule.locator, quote: rule.quote }));
  }
  return buildCsv({
    preamble: [
      `HEP Atlas: do these measurements agree? ${model.panelName}`,
      `Link: ${link}`,
      `Data version: ${model.version}`,
      `Accessed: ${accessed}`,
      'The average is made on this page from published values. It is not a published result.',
      'Errors: half the drawn bar (published parts added in quadrature where the paper prints no total; two sides averaged).',
    ],
    header: CSV_HEADER,
    rows,
  });
}

/** A result's name cut to `most` characters for the figure. Where the cut would leave two results
 * with one name ("…, without CDF" and "…, with CDF"), the middle goes instead of the end. */
export function shortName(name, all, most) {
  if (name.length <= most) return name;
  const start = name.slice(0, most - 1);
  if (all.filter((other) => other.startsWith(start)).length < 2) return `${start}…`;
  const tail = Math.min(12, most - 2);
  return `${name.slice(0, most - 1 - tail)}…${name.slice(-tail)}`;
}
