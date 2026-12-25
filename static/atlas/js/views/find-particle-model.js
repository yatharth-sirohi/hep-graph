// find-particle-model.js — the physics of "Find a particle in real collision data": reading the
// packed CMS events, the mass of a pair of muons, the cuts, the histogram, the page's own simple
// peak fit, the address and the downloaded files. Pure (no DOM): the unit check runs it in Node.

import { buildCsv } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';

// ------------------------------------------------------------------ the events

const INT_COLUMNS = ['run', 'event', 'px1', 'py1', 'pz1', 'px2', 'py2', 'pz2', 'm'];
const SCALE = 10000;

/** The unpacked file (scripts/atlas_dimuon.py describes it) as typed arrays, momenta and the
 * table's own mass `recorded` in GeV. */
export function decode(buffer, count) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length !== count * (4 * INT_COLUMNS.length + 1)) {
    throw new Error(`the events file holds ${bytes.length} bytes, not those of ${count} events`);
  }
  const out = { count };
  INT_COLUMNS.forEach((name, column) => {
    const at = column * 4 * count;
    const whole = new Int32Array(count);
    for (let i = 0; i < count; i += 1) {
      whole[i] = bytes[at + i] | (bytes[at + count + i] << 8) | (bytes[at + 2 * count + i] << 16) | (bytes[at + 3 * count + i] << 24);
    }
    out[name === 'm' ? 'recorded' : name] = name === 'run' || name === 'event' ? whole : Float64Array.from(whole, (v) => v / SCALE);
  });
  out.flags = bytes.subarray(4 * INT_COLUMNS.length * count);
  return out;
}

/** Invariant mass of two particles [E, px, py, pz] (c = 1). */
export function invariantMass(a, b) {
  const e = a[0] + b[0];
  const x = a[1] + b[1];
  const y = a[2] + b[2];
  const z = a[3] + b[3];
  return Math.sqrt(Math.max(0, e * e - x * x - y * y - z * z));
}

export const fourVector = (px, py, pz, mass) => [Math.sqrt(px * px + py * py + pz * pz + mass * mass), px, py, pz];

export const transverse = (px, py) => Math.hypot(px, py);
export const pseudorapidity = (px, py, pz) => Math.asinh(pz / Math.hypot(px, py));

/** Each event's mass, its smaller muon pT, its larger muon |eta| and whether both muons are
 * "global"; `muonGeV` is the muon mass. */
export function derive(events, muonGeV) {
  const { count, px1, py1, pz1, px2, py2, pz2, flags } = events;
  const mass = new Float64Array(count);
  const ptMin = new Float64Array(count);
  const etaMax = new Float64Array(count);
  const both = new Uint8Array(count);
  for (let i = 0; i < count; i += 1) {
    mass[i] = invariantMass(fourVector(px1[i], py1[i], pz1[i], muonGeV), fourVector(px2[i], py2[i], pz2[i], muonGeV));
    ptMin[i] = Math.min(transverse(px1[i], py1[i]), transverse(px2[i], py2[i]));
    etaMax[i] = Math.max(Math.abs(pseudorapidity(px1[i], py1[i], pz1[i])), Math.abs(pseudorapidity(px2[i], py2[i], pz2[i])));
    both[i] = (flags[i] & 3) === 3 ? 1 : 0;
  }
  return { mass, ptMin, etaMax, both };
}

// ------------------------------------------------------------------ the reader's choices

export const PT_MAX = 30;           // GeV, the top of the slider
export const ETA_MIN = 0.4;
export const ETA_MAX = 2.4;         // the record's own selection
export const M_LO = 0.3;            // the record's own selection
export const M_HI = 300;
export const BINS_MIN = 20;
export const BINS_MAX = 200;
export const LOG_FROM = 8;          // a window whose ends differ by this factor is drawn on logarithmic axes

/** The published case: the whole table as the record selected it. */
export const DEFAULTS = Object.freeze({ lo: M_LO, hi: M_HI, pt: 0, eta: ETA_MAX, bins: 150, global: false });

/** The windows offered as buttons; `peaks` names what is fitted in each. */
export const WINDOWS = [
  { id: 'all', words: 'Everything', lo: M_LO, hi: M_HI, bins: 150 },
  { id: 'omega', words: '\u03c1/\u03c9', lo: 0.65, hi: 0.92, bins: 54, peaks: ['omega'] },
  { id: 'phi', words: '\u03c6', lo: 0.94, hi: 1.1, bins: 64, peaks: ['phi'] },
  { id: 'jpsi', words: 'J/\u03c8', lo: 2.8, hi: 3.4, bins: 60, peaks: ['jpsi'] },
  { id: 'psi2s', words: '\u03c8(2S)', lo: 3.4, hi: 4, bins: 60, peaks: ['psi2s'] },
  { id: 'upsilon', words: '\u03a5', lo: 8.6, hi: 11.4, bins: 70, peaks: ['upsilon1s', 'upsilon2s', 'upsilon3s'] },
  { id: 'z', words: 'Z', lo: 70, hi: 110, bins: 40, peaks: ['z'], shape: 'bw' },
];
export const FIT_WINDOWS = WINDOWS.filter((w) => w.peaks);

export const NAMES = {
  omega: '\u03c9(782), with the \u03c1 under it', phi: '\u03c6(1020)', jpsi: 'J/\u03c8', psi2s: '\u03c8(2S)',
  upsilon1s: '\u03a5(1S)', upsilon2s: '\u03a5(2S)', upsilon3s: '\u03a5(3S)', z: 'Z',
};
export const SHORT = { omega: '\u03c1/\u03c9', phi: '\u03c6', jpsi: 'J/\u03c8', psi2s: '\u03c8(2S)', upsilon1s: '\u03a5', z: 'Z' };

const TO_GEV = { keV: 1e-6, MeV: 1e-3, GeV: 1 };
export const inGeV = (quantity) => quantity.value * TO_GEV[quantity.unit];

/** A published number in GeV or MeV with exactly the figures its source prints: none added, none dropped. */
export function publishedText(quantity, unit) {
  const printed = / = (\d+(?:\.(\d+))?)/.exec(quantity.quote);
  const shift = Math.round(Math.log10(TO_GEV[unit] / TO_GEV[quantity.unit]));
  return (Number(printed[1]) / 10 ** shift).toFixed(Math.max(0, (printed[2] || '').length + shift));
}

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const finite = (value, fallback) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
  ? fallback : Number(value));
const places = (value, n) => Math.round(value * 10 ** n) / 10 ** n;

/** Choices as the controls can hold them (whatever the address said). */
export function normalise(view = {}) {
  const v = view || {};
  let lo = places(clamp(finite(v.lo, DEFAULTS.lo), M_LO, M_HI), 3);
  let hi = places(clamp(finite(v.hi, DEFAULTS.hi), M_LO, M_HI), 3);
  if (hi - lo < 0.02) { lo = DEFAULTS.lo; hi = DEFAULTS.hi; }
  return {
    lo,
    hi,
    pt: places(clamp(finite(v.pt, DEFAULTS.pt), 0, PT_MAX), 1),
    eta: places(clamp(finite(v.eta, DEFAULTS.eta), ETA_MIN, ETA_MAX), 1),
    bins: Math.round(clamp(finite(v.bins, DEFAULTS.bins), BINS_MIN, BINS_MAX)),
    global: v.global === true || v.global === '1',
  };
}

/** The window after one edge is typed. An edge typed past the other one stands, and the other moves
 * out to the end of the range: typing 70 into the lower box of a 2.8 to 3.4 window must not be lost. */
export function typedEdge(view, edge, value) {
  const typed = normalise({ [edge]: value })[edge];
  const next = { ...view, [edge]: typed };
  if (next.hi - next.lo < 0.02) Object.assign(next, edge === 'lo' ? { hi: M_HI } : { lo: M_LO });
  return normalise(next);
}

export const windowOf = (view) => WINDOWS.find((w) => Math.abs(w.lo - view.lo) < 1e-9 && Math.abs(w.hi - view.hi) < 1e-9) || null;

/** 1 for each event passing the muon cuts (the mass window is not a cut). */
export function passing(derived, view) {
  const { ptMin, etaMax, both } = derived;
  const out = new Uint8Array(ptMin.length);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = ptMin[i] >= view.pt && etaMax[i] <= view.eta && (!view.global || both[i]) ? 1 : 0;
  }
  return out;
}

// ------------------------------------------------------------------ the histogram

/** Bins of the window [lo, hi): logarithmic (heights are events per GeV) when hi/lo >= LOG_FROM,
 * else equal (heights are events per bin). */
export function histogram(mass, pass, view) {
  const { lo, hi, bins } = view;
  const log = hi / lo >= LOG_FROM;
  const edges = Array.from({ length: bins + 1 }, (_, i) => (log ? lo * (hi / lo) ** (i / bins) : lo + ((hi - lo) * i) / bins));
  const counts = new Array(bins).fill(0);
  const step = log ? Math.log(hi / lo) / bins : (hi - lo) / bins;
  let inside = 0;
  let passed = 0;
  for (let i = 0; i < mass.length; i += 1) {
    if (!pass[i]) continue;
    passed += 1;
    const m = mass[i];
    if (!(m >= lo && m < hi)) continue;
    const at = Math.min(bins - 1, Math.floor((log ? Math.log(m / lo) : m - lo) / step));
    counts[at] += 1;
    inside += 1;
  }
  const heights = log ? counts.map((n, i) => n / (edges[i + 1] - edges[i])) : counts.slice();
  return { log, edges, counts, heights, inside, passed };
}

// ------------------------------------------------------------------ the page's own simple fit

const gauss = (x, mu, s) => Math.exp(-0.5 * ((x - mu) / s) ** 2) / (s * Math.sqrt(2 * Math.PI));
const breitWigner = (x, mu, g) => g / (2 * Math.PI) / ((x - mu) ** 2 + (g * g) / 4);

/** Gauss-Jordan inverse; null when the matrix is singular. */
function invert(matrix) {
  const n = matrix.length;
  const a = matrix.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c += 1) {
    let p = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    if (!(Math.abs(a[p][c]) > 1e-300)) return null;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c];
    for (let j = 0; j < 2 * n; j += 1) a[c][j] /= d;
    for (let r = 0; r < n; r += 1) {
      if (r === c) continue;
      const f = a[r][c];
      if (f) for (let j = 0; j < 2 * n; j += 1) a[r][j] -= f * a[c][j];
    }
  }
  return a.map((row) => row.slice(n));
}

export const FIT_BINS = 80;

/**
 * Least squares (Levenberg-Marquardt), each bin weighted by 1 / (the curve's own value), of a
 * straight-line background plus one peak per starting mass. `shape` 'gauss': the width is sigma;
 * 'bw' (Breit-Wigner): the width is the full width at half maximum. Several peaks share one
 * width, scaled with their mass. `counts` are events in equal bins from `lo` to `hi`.
 * Returns null when there is no clear peak: fewer than 20 events in a peak, a peak under three
 * times its uncertainty, a position that ran away, or a width no narrower than the window.
 */
export function fitPeaks(counts, lo, hi, starts, shape = 'gauss') {
  const n = counts.length;
  const w = (hi - lo) / n;
  const x = counts.map((_, i) => lo + (i + 0.5) * w);
  const total = counts.reduce((a, b) => a + b, 0);
  if (total < 30) return null;
  const k = starts.length;
  const peak = shape === 'bw' ? breitWigner : gauss;
  const mid = (lo + hi) / 2;
  // p = [background at mid, slope, width of the first, mass..., events...]
  const widthStart = shape === 'bw' ? 0.06 * starts[0] : 0.012 * starts[0];
  const sides = (counts.slice(0, 4).concat(counts.slice(-4)).reduce((a, b) => a + b, 0)) / 8;
  const p = [sides, 0, widthStart, ...starts, ...starts.map(() => Math.max(10, (total - sides * n) / k))];
  const curve = (q, at) => {
    let y = q[0] + q[1] * (at - mid);
    for (let j = 0; j < k; j += 1) y += q[3 + k + j] * w * peak(at, q[3 + j], (q[2] * q[3 + j]) / q[3]);
    return y;
  };
  const allowed = (q) => q[2] > 0.1 * w && q[2] < (hi - lo) / 3
    && starts.every((m, j) => Math.abs(q[3 + j] - m) < Math.min(0.03 * m, (hi - lo) / 4) && q[3 + k + j] >= 0);
  const chi2 = (q, weights) => counts.reduce((sum, c, i) => sum + weights[i] * (c - curve(q, x[i])) ** 2, 0);
  let lambda = 1e-3;
  let covariance = null;
  for (let step = 0; step < 200; step += 1) {
    const value = x.map((at) => curve(p, at));
    const weights = value.map((v) => 1 / Math.max(v, 1));
    const jac = p.map((_, a) => {
      const h = Math.max(Math.abs(p[a]) * 1e-6, 1e-7);
      const up = p.slice();
      up[a] += h;
      return x.map((at, i) => (curve(up, at) - value[i]) / h);
    });
    const grad = jac.map((col) => col.reduce((sum, d, i) => sum + weights[i] * d * (counts[i] - value[i]), 0));
    const hess = jac.map((a) => jac.map((b) => a.reduce((sum, d, i) => sum + weights[i] * d * b[i], 0)));
    covariance = invert(hess);
    const damped = invert(hess.map((row, a) => row.map((v, b) => (a === b ? v * (1 + lambda) + 1e-12 : v))));
    if (!damped) return null;
    const move = damped.map((row) => row.reduce((sum, v, b) => sum + v * grad[b], 0));
    const next = p.map((v, a) => v + move[a]);
    const before = chi2(p, weights);
    if (allowed(next) && chi2(next, weights) <= before) {
      const gain = before - chi2(next, weights);
      next.forEach((v, a) => { p[a] = v; });
      lambda = Math.max(lambda / 4, 1e-7);
      if (gain < 1e-6) break;
    } else {
      lambda *= 8;
      if (lambda > 1e8) break;
    }
  }
  if (!covariance) return null;
  const error = (a) => Math.sqrt(Math.max(0, covariance[a][a]));
  const peaks = starts.map((m, j) => ({
    mass: p[3 + j],
    massError: error(3 + j),
    width: (p[2] * p[3 + j]) / p[3],
    widthError: (error(2) * p[3 + j]) / p[3],
    events: p[3 + k + j],
    eventsError: error(3 + k + j),
  }));
  for (const [j, one] of peaks.entries()) {
    if (!(one.events >= 20 && one.events > 3 * one.eventsError && one.massError > 0)) return null;
    if (Math.abs(one.mass - starts[j]) >= 0.98 * Math.min(0.03 * starts[j], (hi - lo) / 4)) return null;
  }
  if (p[2] >= 0.98 * ((hi - lo) / 3)) return null;
  return { peaks, shape, lo, hi, binWidth: w, curve: (at) => curve(p, at) };
}

/** The fit of one window on the events passing the cuts. It uses its own FIT_BINS equal bins,
 * so it does not change with the window or the bins the reader draws. */
export function fitWindow(window_, mass, pass, facts) {
  const binned = histogram(mass, pass, { lo: window_.lo, hi: window_.hi, bins: FIT_BINS });
  const starts = window_.peaks.map((id) => inGeV(facts[`mass_${id}`]));
  return fitPeaks(binned.counts, window_.lo, window_.hi, starts, window_.shape);
}

/** One row per particle: the published mass and width beside this page's fit (or null). */
export function peakRows(mass, pass, facts) {
  return FIT_WINDOWS.flatMap((window_) => {
    const fit = fitWindow(window_, mass, pass, facts);
    return window_.peaks.map((id, j) => ({
      id, window: window_.id, shape: window_.shape || 'gauss', published: facts[`mass_${id}`], width: facts[`width_${id}`], fit: fit ? fit.peaks[j] : null,
    }));
  });
}

// ------------------------------------------------------------------ numbers in words

/** A mass in GeV to the figures its uncertainty supports. */
export function massText(value, error) {
  const digits = error > 0 ? clamp(1 - Math.floor(Math.log10(error)), 0, 5) : 4;
  return value.toFixed(digits);
}

export const signed = (value) => `${value > 0 ? '+' : value < 0 ? '\u2212' : ''}${Math.abs(value).toFixed(2)}`;
/** Fitted minus published, in per cent of the published mass. */
export const offset = (row) => (row.fit ? (100 * (row.fit.mass - inGeV(row.published))) / inGeV(row.published) : null);

// ------------------------------------------------------------------ the downloads

export const NUMBERS_HEADER = ['row', 'name', 'value', 'unit', 'uncertainty', 'source_id', 'reference', 'locator', 'quote'];

export function referenceOf(source) {
  if (!source) return '';
  const paper = source.reference?.arxiv ? `arXiv:${source.reference.arxiv}` : '';
  return [source.publisher, source.title, paper, source.url].filter(Boolean).join('. ');
}

function published(name, node, sources) {
  const id = node.sources[0];
  return {
    row: 'published', name, value: node.value ?? '', unit: node.unit ?? '', source_id: id,
    reference: referenceOf(sources.byId[id]), locator: node.locator, quote: node.quote,
  };
}

/** Everything on screen as CSV: the choices, what they give, the fits, the bins and every
 * published value used with its source and quote. A computed row names the events' record. */
export function numbersCsv({ view, data, hist, rows, sources, link, accessed }) {
  const out = [];
  const eventsId = data.record.selection.sources[0];
  const computed = {
    source_id: eventsId, reference: referenceOf(sources.byId[eventsId]), locator: `computed by this page from ${data.events.file}`,
  };
  const add = (row, name, value, unit = '', uncertainty = '') => out.push({
    row, name, value, unit, uncertainty, ...(row === 'input' ? { locator: 'chosen on this page' } : computed),
  });
  add('input', 'mass window, low edge', view.lo, 'GeV');
  add('input', 'mass window, high edge', view.hi, 'GeV');
  add('input', 'smallest muon pT kept', view.pt, 'GeV');
  add('input', 'largest muon |eta| kept', view.eta);
  add('input', 'bins drawn', view.bins);
  add('input', 'both muons global', view.global ? 'yes' : 'no');
  add('output', 'events in the file', data.events.count);
  add('output', 'events passing the muon cuts', hist.passed);
  add('output', 'events in the mass window', hist.inside);
  for (const row of rows) {
    const shape = row.shape === 'bw' ? 'full width at half maximum' : 'sigma';
    if (!row.fit) { add('fit', `${row.id}: no clear peak`, ''); continue; }
    add('fit', `${row.id}: fitted mass (this page's own simple fit)`, places(row.fit.mass, 6), 'GeV', places(row.fit.massError, 6));
    add('fit', `${row.id}: fitted ${shape}`, places(row.fit.width, 6), 'GeV', places(row.fit.widthError, 6));
    add('fit', `${row.id}: events in the fitted peak`, Math.round(row.fit.events), '', Math.round(row.fit.eventsError));
  }
  hist.counts.forEach((count, i) => add('bin', `${hist.edges[i].toPrecision(7)} to ${hist.edges[i + 1].toPrecision(7)} GeV`, count, 'events'));
  for (const [key, node] of Object.entries(data.facts)) out.push(published(key, node, sources));
  for (const [key, node] of Object.entries(data.record)) out.push(published(`record: ${key}`, node, sources));
  return buildCsv({
    preamble: [
      'HEP Atlas, Find a particle in real collision data',
      'Real CMS events (CERN Open Data record 545, CC0): a selected teaching sample, not enough for a measurement; no efficiency or background correction.',
      `Link: ${link}`, `Accessed: ${accessed}`, `Data version: ${data.version}`,
    ],
    header: NUMBERS_HEADER,
    rows: out.map((row) => NUMBERS_HEADER.map((key) => row[key] ?? '')),
  });
}

export const EVENTS_HEADER = ['Run', 'Event', 'type1', 'px1', 'py1', 'pz1', 'Q1', 'type2', 'px2', 'py2', 'pz2', 'Q2', 'M_record', 'M_this_page'];

/** The exact events in the window that pass the cuts, the record's own numbers. */
export function eventsCsv({ events, derived, pass, view, link, accessed }) {
  const rows = [];
  for (let i = 0; i < events.count; i += 1) {
    const m = derived.mass[i];
    if (!pass[i] || !(m >= view.lo && m < view.hi)) continue;
    const plus = events.flags[i] & 4 ? 1 : -1;
    const type = (bit) => (events.flags[i] & bit ? 'G' : 'T');
    rows.push([events.run[i], events.event[i],
      type(1), events.px1[i].toFixed(4), events.py1[i].toFixed(4), events.pz1[i].toFixed(4), plus,
      type(2), events.px2[i].toFixed(4), events.py2[i].toFixed(4), events.pz2[i].toFixed(4), -plus,
      events.recorded[i].toFixed(4), m.toFixed(4)]);
  }
  return buildCsv({
    preamble: [
      'CMS dimuon events from CERN Open Data record 545, Dimuon_DoubleMu.csv (CC0, McCauley, Thomas)',
      `Selection here: ${view.lo} <= mass < ${view.hi} GeV, muon pT >= ${view.pt} GeV, |eta| <= ${view.eta}${view.global ? ', both muons global' : ''}. Momenta in GeV.`,
      `Link: ${link}`, `Accessed: ${accessed}`,
    ],
    header: EVENTS_HEADER,
    rows,
  });
}

export function sourceIds(data) {
  return [...new Set([...Object.values(data.record), ...Object.values(data.facts)].map((node) => node.sources[0]))];
}

export function citationText(data, sources, { link, accessed }) {
  const list = sourceIds(data).map((id) => referenceOf(sources.byId[id])).join('; ');
  return `HEP Atlas, \u201cFind a particle in real collision data\u201d, data version ${data.version}, ${link}, accessed ${accessed}. Sources: ${list}.`;
}

export function bibtexText(data, sources) {
  return `${sourceIds(data).map((id) => {
    const source = sources.byId[id];
    const made = citationFor({ type: 'result', id, title: source.title, publication: source.reference || {} });
    if (made.ok) return made.text.trim();
    // A dataset or web table with neither DOI nor arXiv number: a @misc with its address.
    return `@misc{${id.replace('src:', '')},\n  title = {${source.title}},\n  howpublished = {\\url{${source.url}}},\n  author = {{${source.publisher}}},\n  year = {${String(source.date).slice(0, 4)}}\n}`;
  }).join('\n\n')}\n`;
}
