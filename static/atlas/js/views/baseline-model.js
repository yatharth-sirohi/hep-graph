// baseline-model.js — the physics of "Why each neutrino experiment sits where it does" (views/baseline.js):
// two-flavour oscillation in vacuum, the same function the beam lab draws (oscillation-model.js). Pure: no
// DOM, no fetch. Distances are in km and energies in MeV here; every published number comes from
// models/baseline-map.json.

import { MODEL, firstMaximumEnergy, oscillationProbability } from './oscillation-model.js';
import { citationFor } from '../research/bibtex.js';
import { buildCsv } from '../research/files.js';

export const PHASE = MODEL.phaseFactor; // 1.267 for eV^2, km, GeV (equally eV^2, m, MeV)
export const LIMITS = Object.freeze({
  E: [1, 100000],     // MeV
  L: [0.003, 3000],   // km: the chart's own range
  dm2: [1e-5, 100],   // eV^2
  s2: [0.01, 1],      // sin^2 2theta
});
/** "Strongest": sin^2(phase) at least one half around the first maximum, phase from pi/4 to 3 pi/4. */
export const BAND = Object.freeze([0.5, 1.5]); // times the distance of the first maximum
/** Above this phase the wiggles are too fine to draw: their average is drawn. */
export const FAST_PHASE = 20 * Math.PI;

const theta = (s2) => (Math.asin(Math.sqrt(s2)) * 90) / Math.PI; // degrees, from sin^2 2theta
export const phase = (km, mev, dm2) => (PHASE * dm2 * km) / (mev / 1000);
export const probability = (km, mev, dm2, s2) => oscillationProbability(km, mev / 1000, { deltaM2: dm2, thetaDeg: theta(s2) });
/** The distance of the first oscillation maximum, phase = pi/2 (n = 2 is the second, 3 pi/2). */
export const maximumDistance = (mev, dm2, n = 1) => ((2 * n - 1) * Math.PI * (mev / 1000)) / (2 * PHASE * dm2);
/** The energy of the first maximum at a distance, from oscillation-model.js. */
export const maximumEnergy = (km, dm2) => 1000 * firstMaximumEnergy(km, { deltaM2: dm2 });
export const inBand = (km, mev, dm2) => {
  const ratio = km / maximumDistance(mev, dm2);
  return ratio >= BAND[0] - 1e-9 && ratio <= BAND[1] + 1e-9;
};

/** sin^2 2theta of a splitting row: from the fitted sin^2 theta, or the value a hypothesis is drawn with. */
export const amplitudeOf = (row) => (row.hypothetical ? row.sin2_2theta_drawn : 4 * row.sin2.value * (1 - row.sin2.value));
export const splittingOf = (data, id) => data.splittings.find((row) => row.id === id);
export const presetOf = (data, dm2, s2) => data.splittings.find((row) => close(row.dm2.value, dm2) && close(amplitudeOf(row), s2)) || null;
const close = (a, b) => Math.abs(a - b) <= 2e-3 * Math.abs(b);

export const toKm = (q) => (q.unit === 'm' ? q.value / 1000 : q.value);
const toMeV = (value, unit) => (unit === 'GeV' ? value * 1000 : value);

/** The energy of an experiment: { typical, lo, hi, kind, how, sourced } in MeV. */
export function energyOf(data, experiment) {
  const own = experiment.energy;
  if (own.spectrum) {
    const s = data.spectra[own.spectrum];
    return { typical: toMeV(s.typical, s.unit), lo: toMeV(s.lo, s.unit), hi: toMeV(s.hi, s.unit), kind: 'range', how: `${s.name}: a range`, sourced: s };
  }
  if (own.kind === 'range') {
    const lo = toMeV(own.lo, own.unit);
    const hi = toMeV(own.hi, own.unit);
    return { typical: Math.sqrt(lo * hi), lo, hi, kind: 'range', how: 'A range; the dot is its middle on this axis', sourced: own };
  }
  const value = toMeV(own.value, own.unit);
  return { typical: value, lo: null, hi: null, kind: own.kind, how: own.kind === 'peak' ? 'Peak of the beam' : 'Mean energy', sourced: own };
}

/** Every plotted experiment with its energy and its places (km); `main` is the farthest one. */
export function points(data) {
  return data.experiments.map((experiment) => {
    const places = experiment.places.map((p) => ({ ...p, km: toKm(p.distance) })).sort((a, b) => a.km - b.km);
    return { ...experiment, places, main: places[places.length - 1], energy: energyOf(data, experiment) };
  });
}
export const pointOf = (data, slug) => points(data).find((p) => p.slug === slug) || null;

/** Which of the fitted or assumed splittings have their strongest band over a place of an experiment. */
export function testedBy(data, point) {
  const seen = new Set();
  return data.splittings.filter((row) => {
    const key = row.dm2.value;
    if (seen.has(key) || !point.places.some((p) => inBand(p.km, point.energy.typical, key))) return false;
    seen.add(key);
    return true;
  });
}

const number = (value, [lo, hi]) => {
  const v = typeof value === 'number' ? value : parseFloat(value);
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null;
};
export const clampTo = (value, key) => number(value, LIMITS[key]);
/** Four significant figures: what the address and the number boxes carry. */
export const tidy = (value) => Number(value.toPrecision(4));

/** What the page shows for an address: the chosen experiment's published case unless a control moved. */
export function resolve(data, view) {
  const all = points(data);
  const chosen = all.find((p) => p.slug === view?.exp) || all.find((p) => `experiment:${p.slug}` === data.published.experiment);
  const reactorLike = chosen.source === 'reactor';
  // Which splitting a chosen experiment opens with: the first whose band covers its main place, else the
  // atmospheric one (reactor experiments with theta13's small amplitude).
  const first = testedBy(data, { ...chosen, places: [chosen.main] })[0];
  let row = first && splittingOf(data, first.id);
  // No band over it: under a kilometre it is a short-distance search; a reactor far beyond is solar.
  if (!row) row = splittingOf(data, chosen.main.km < 1 ? 'sterile' : reactorLike && chosen.main.km > 100 ? 'solar' : 'atmospheric');
  if (row.id === 'atmospheric' && reactorLike) row = splittingOf(data, 'theta13');
  return {
    experiment: chosen,
    dm2: clampTo(view?.dm2, 'dm2') ?? row.dm2.value,
    s2: clampTo(view?.s2, 's2') ?? tidy(amplitudeOf(row)),
    km: clampTo(view?.L, 'L') ?? chosen.main.km,
    mev: clampTo(view?.E, 'E') ?? tidy(chosen.energy.typical),
  };
}

/** Where an experiment outside every band stands: the splitting it opens with and its distance in units of that first maximum. */
export function standing(data, point) {
  const own = resolve(data, { exp: point.slug });
  const row = presetOf(data, own.dm2, own.s2);
  const ratio = point.main.km / maximumDistance(point.energy.typical, row.dm2.value);
  return { row, ratio, where: ratio < BAND[0] ? 'short' : ratio <= BAND[1] ? 'first' : ratio >= 2.5 && ratio <= 3.5 ? 'second' : 'beyond' };
}

/** The numbers the page reads out. */
export function reading({ km, mev, dm2, s2 }) {
  const ph = phase(km, mev, dm2);
  const fast = ph > FAST_PHASE;
  return {
    lOverE: km / (mev / 1000), // km per GeV
    phase: ph,
    fast,
    change: fast ? s2 / 2 : probability(km, mev, dm2, s2),
    maxKm: maximumDistance(mev, dm2),
    maxMeV: maximumEnergy(km, dm2),
    ratio: km / maximumDistance(mev, dm2),
    strong: inBand(km, mev, dm2),
  };
}

/** The published statement against the page's formula: the first maximum at T2K's 295 km. */
export function publishedCheck(data) {
  const experiment = pointOf(data, data.published.experiment.split(':')[1]);
  const row = splittingOf(data, data.published.splitting);
  const computed = maximumEnergy(experiment.main.km, row.dm2.value);
  const printed = toMeV(data.published.value, data.published.unit);
  return { experiment, row, km: experiment.main.km, computed, printed, off: (computed - printed) / printed };
}

/** The curve of the chance of change against energy at a distance: [mev, p, averaged]. */
export function curve({ km, dm2, s2 }, lo, hi, steps = 900) {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const mev = lo * (hi / lo) ** (i / steps);
    const averaged = phase(km, mev, dm2) > FAST_PHASE;
    return [mev, averaged ? s2 / 2 : probability(km, mev, dm2, s2), averaged];
  });
}

const RAISED = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
/** A number to `digits` figures; very small and very large ones as a power of ten. */
export const trim = (n, digits = 3) => {
  if (n !== 0 && (n < 1e-3 || n >= 1e6)) {
    const [mantissa, power] = n.toExponential(digits - 1).split('e');
    return `${Number(mantissa)} × 10${[...String(Number(power))].map((c) => RAISED[c]).join('')}`;
  }
  return Number(n.toPrecision(digits)).toLocaleString('en-US', { maximumSignificantDigits: digits });
};
export const kmText = (km) => (km < 1 ? `${trim(km * 1000)} m` : `${trim(km, 4)} km`);
export const mevText = (mev) => (mev < 1000 ? `${trim(mev)} MeV` : `${trim(mev / 1000)} GeV`);
export const dm2Text = (dm2) => `${trim(dm2, 4)} eV²`;

// ------------------------------------------------------------------ taking it away

export const CSV_HEADER = ['section', 'item', 'quantity', 'value', 'unit', 'source_id', 'reference', 'locator', 'quote'];

const reference = (source) => (source?.reference?.arxiv ? `arXiv:${source.reference.arxiv}`
  : source?.reference?.doi ? `doi:${source.reference.doi}` : source?.url || '');

/** Every published value the page uses: { item, quantity, value, unit, sources, locator, quote }. */
export function publishedValues(data) {
  const out = [];
  const add = (item, quantity, value, unit, node) => out.push({ item, quantity, value, unit, sources: node.sources, locator: node.locator, quote: node.quote });
  add('formula', 'phase factor', data.formula.value, 'for eV^2, m, MeV', data.formula);
  for (const row of data.splittings) {
    add(row.id, 'delta m^2', row.dm2.value, 'eV^2', row.dm2);
    if (row.sin2) add(row.id, row.sin2.unit, row.sin2.value, '', row.sin2);
  }
  for (const [key, s] of Object.entries(data.spectra)) {
    add(`spectrum ${key}`, 'energy range', `${s.lo}..${s.hi}`, s.unit, s);
    add(`spectrum ${key}`, 'typical energy', s.typical, s.unit, { sources: s.typical_sources, locator: s.typical_locator, quote: s.typical_quote });
  }
  for (const e of data.experiments) {
    for (const p of e.places) add(e.name, `distance (${p.label.toLowerCase()})`, p.distance.value, p.distance.unit, p.distance);
    if (e.energy.spectrum) out.push({ item: e.name, quantity: 'energy', value: `see spectrum ${e.energy.spectrum}`, unit: '', sources: [], locator: '', quote: '' });
    else add(e.name, `energy (${e.energy.kind})`, e.energy.kind === 'range' ? `${e.energy.lo}..${e.energy.hi}` : e.energy.value, e.energy.unit, e.energy);
    if (e.why) add(e.name, 'why there, in their words', '', '', e.why);
  }
  add('published check', 'energy of the first maximum, as stated', data.published.value, data.published.unit, data.published);
  return out;
}

export function csvText(data, state, sources, { link, accessed }) {
  const r = reading(state);
  const cited = (v) => [v.sources.join(' '), v.sources.map((id) => reference(sources[id])).join(' '), v.locator, v.quote];
  const mine = [
    ['your input', state.experiment.name, 'experiment chosen', state.experiment.slug, ''],
    ['your input', '', 'delta m^2', state.dm2, 'eV^2'], ['your input', '', 'sin^2 2theta', state.s2, ''],
    ['your input', '', 'distance', state.km, 'km'], ['your input', '', 'neutrino energy', state.mev, 'MeV'],
    ['computed', '', 'L/E', tidy(r.lOverE), 'km/GeV'], ['computed', '', 'phase', tidy(r.phase), 'rad'],
    ['computed', '', r.fast ? 'chance of change (averaged)' : 'chance of change', tidy(r.change), ''],
    ['computed', '', 'distance of first maximum at this energy', tidy(r.maxKm), 'km'],
    ['computed', '', 'energy of first maximum at this distance', tidy(r.maxMeV), 'MeV'],
  ].map((row) => [...row, ...(row[0] === 'computed' ? cited(data.formula) : ['', '', 'set on the page', ''])]);
  const published = publishedValues(data).map((v) => ['published', v.item, v.quantity, v.value, v.unit, ...cited(v)]);
  return buildCsv({
    preamble: [
      'HEP Atlas: why each neutrino experiment sits where it does',
      `Link: ${link}`, `Data version: ${data.version}`, `Accessed: ${accessed}`,
      'Computed rows use two-flavour oscillation in vacuum: P = sin^2(2theta) sin^2(1.267 dm2 L / E).',
    ],
    header: CSV_HEADER,
    rows: [...mine, ...published],
  });
}

const citedIds = (data) => [...new Set(publishedValues(data).flatMap((v) => v.sources))];

export function citationText(data, sources, { link, accessed }) {
  const list = citedIds(data).map((id) => `${sources[id]?.title || id} (${reference(sources[id])})`);
  return `HEP Atlas, “Why each neutrino experiment sits where it does”, data version ${data.version}, ${link}, accessed ${accessed}. Sources:\n${list.join('\n')}\n`;
}

export function bibtexText(data, sources) {
  return `${citedIds(data).map((id) => {
    const source = sources[id];
    if (!source) return null;
    const made = citationFor({ type: 'result', id, title: source.title, date: source.date, publication: { ...source.reference, url: source.url } });
    return made.ok ? made.text : `@misc{${id.split(':')[1]},\n  title = {{${String(source.title).replace(/[{}\\]/g, '')}}},\n  url = {${source.url}}\n}`;
  }).filter(Boolean).join('\n\n')}\n`;
}
