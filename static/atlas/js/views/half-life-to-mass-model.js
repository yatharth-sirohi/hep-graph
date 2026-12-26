// From a half-life limit to an effective Majorana mass: all the physics, no DOM.
// Data: data/atlas/models/half-life-to-mass.json (every constant and published number, quoted).
//
//     1 / T = G gA^4 |M|^2 (mbb / me)^2        so   mbb = me / (gA^2 M sqrt(G T))
//     mbb = | sum_i Uei^2 m_i |                Uei: electron row of the mixing matrix
//
// G is the phase-space factor without gA (arXiv:1209.5722 separates it), M the nuclear matrix
// element, me the electron mass, mbb the effective mass. A half-life limit (longer than T) is an
// upper limit on mbb.
//
// DESIGN NOTE FOR THE PAGE (/atlas/view/half-life-to-mass)
// Controls (address key: name, unit, range, default):
//   hm1  isotope and half-life limit, "xe136_3.8e+26"; isotope one of 76Ge, 82Se, 100Mo, 130Te,
//        136Xe; half-life 1e24..1e29 yr (logarithmic); default 136Xe, 3.8e26 (KamLAND-Zen).
//        Choosing an isotope with a published limit fills it in.
//   hm2  nuclear matrix element: a published calculation ("vaquero-2013", "fang-2018.2" for the
//        second value of a pair) or a typed number 0.5..8; default vaquero-2013 (4.77, the
//        largest for xenon, so the smallest mass: 28 meV).
//   hm3  axial coupling gA, 0.6..1.27, default 1.27.
//   hm4  lightest neutrino mass, meV, 0.1..1000 (logarithmic), default 1.
// Draw:
//   * mbb against the lightest mass (both axes logarithmic), the allowed region of each ordering
//     (band(): best fit dark, 3 sigma light), the visitor's limit as a horizontal line with the
//     whole span of published calculations as a shaded strip (nmeSpan), a mark at hm4.
//   * beside it, on the same mass axis, every limit the double-beta plot holds that this file
//     quotes (compareLimits), and the same limits one calculation at a time (compareByCalculation):
//     which is stronger under which calculation. Overlapping spans alone do not answer that, since
//     one calculation tends to be high, or low, for every isotope.
//   * readouts: mbb for the chosen M; for every calculation (also the table, the text
//     alternative); at hm4 the band edges, the sum of masses and the beta-decay mass beside the
//     KATRIN, Planck and DESI limits; the half-life that would reach the floor of the inverted
//     ordering (halfLifeToReach of invertedFloor).
// Illustrative, and the page must say so on screen:
//   * changing gA by hand multiplies the rate by gA^4 with M fixed: a rough stand-in for
//     "quenching", not a nuclear calculation (every M was computed with the bare gA: caption of
//     Table I, arXiv:2202.01787).
//   * the Majorana phases are unknown: the region is every value they can give.
//   * the 3 sigma region varies each oscillation parameter over its own range, ignoring how they
//     are correlated, so it is a little wide.
// Left out (list on the page): anything but light-neutrino exchange; the short-range (contact)
// term (absent from every M here: same caption); the matrix elements' own uncertainty beyond the spread between calculations; the
// uncertainty of G; the statistics of the half-life limits (90% C.L. or credible interval, which
// differ between experiments) -- so two limits are compared only roughly.
// How far from the papers: with the quoted 3.8e26 yr the formula gives 28.3 meV for M = 4.77
// where KamLAND-Zen Table II prints 28.4, and every row is 0.1..0.8 meV (0.5 to 0.7%) below the
// printed one. One common factor, so an input differs: a half-life near 3.76e26 before rounding, or
// a gA near 1.266, would each do it; the paper does not say which.
// The lightest mass a limit allows: from 28 and 122 meV, 81..346 meV at best fit against the paper's
// 84..353, and 102..438 with every parameter at the worst end of its 3 sigma range. The paper used
// NuFIT 5.0 with its uncertainties and does not say how it combined them, so its numbers fall between.
// LEGEND-200's plan: 34.1 and 77.5 meV against the printed 34 and 78.
// GERDA's 79-180 meV names its matrix elements only by reference: 2.66..6.04 (LEGEND's range for
// germanium) gives 80-183.
// Ends of the controls: the formula holds at all of them, but 1e24 yr with a small M or gA gives an
// effective mass of eV to tens of eV: a limit weaker than KATRIN's 0.45 eV on the beta-decay mass.

export const METHODS = Object.freeze({ shell: 'Shell model', qrpa: 'QRPA', edf: 'Energy-density functional', ibm: 'Interacting boson model' });
export const RANGES = Object.freeze({ halfLife: [1e24, 1e29], nme: [0.5, 8], gA: [0.6, 1.27], lightest: [0.1, 1000] });
export const KEYS = Object.freeze(['hm1', 'hm2', 'hm3', 'hm4']);

const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
const finite = (text) => (typeof text === 'string' && text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : null);

export const isotopeOf = (data, id) => data.isotopes.find((i) => i.id === id) || null;
const phaseSpace = (isotope) => isotope.phase_space.value * 1e-15;          // per year
const meMeV = (data) => data.electron_mass.value * 1e9;                     // electron mass, meV

/** mbb in meV for a half-life in years. */
export function effectiveMass(data, isotopeId, halfLife, nme, gA = data.axial_coupling.value) {
  return meMeV(data) / (gA * gA * nme * Math.sqrt(phaseSpace(isotopeOf(data, isotopeId)) * halfLife));
}

/** The half-life in years whose limit would reach the mass `mbb` (meV). */
export function halfLifeToReach(data, isotopeId, mbb, nme, gA = data.axial_coupling.value) {
  const x = meMeV(data) / (gA * gA * nme * mbb);
  return (x * x) / phaseSpace(isotopeOf(data, isotopeId));
}

/** One row for each published value: `{key, id, method, label, value}`. */
export function calculations(data, isotopeId) {
  return isotopeOf(data, isotopeId).matrix_elements.flatMap((c) => c.values.map((value, n) => (
    { key: n ? `${c.id}.${n + 1}` : c.id, id: c.id, method: c.method, label: c.label, value })));
}

/** mbb for every published calculation of one isotope. */
export function massTable(data, isotopeId, halfLife, gA = data.axial_coupling.value) {
  return calculations(data, isotopeId).map((c) => ({ ...c, mass: effectiveMass(data, isotopeId, halfLife, c.value, gA) }));
}

/** `{low, high, nmeLow, nmeHigh}` over the published calculations (of one method, if given). */
export function nmeSpan(data, isotopeId, halfLife, gA = data.axial_coupling.value, method = null) {
  const rows = calculations(data, isotopeId).filter((c) => !method || c.method === method);
  if (!rows.length) return null;
  const values = rows.map((c) => c.value);
  const nmeLow = Math.min(...values), nmeHigh = Math.max(...values);
  return { low: effectiveMass(data, isotopeId, halfLife, nmeHigh, gA),
    high: effectiveMass(data, isotopeId, halfLife, nmeLow, gA), nmeLow, nmeHigh };
}

/** Every published limit of the file on one mass axis, strongest (smallest `high`) first. */
export function compareLimits(data, gA = data.axial_coupling.value, method = null) {
  return data.isotopes.filter((i) => i.limit).map((i) => {
    const span = nmeSpan(data, i.id, i.limit.value, gA, method);
    return span && { isotope: i.id, label: i.limit.label, level: i.limit.level, halfLife: i.limit.value, ...span };
  }).filter(Boolean).sort((a, b) => a.high - b.high);
}

/** The published limits under one calculation at a time: `{id, method, label, masses}`, `masses`
 * `{isotope: {low, high}}` in meV (low = high unless the calculation prints a pair). An isotope the
 * calculation does not cover is absent. */
export function compareByCalculation(data, gA = data.axial_coupling.value) {
  const rows = new Map();
  for (const i of data.isotopes.filter((x) => x.limit)) {
    for (const c of i.matrix_elements) {
      const mass = c.values.map((v) => effectiveMass(data, i.id, i.limit.value, v, gA));
      if (!rows.has(c.id)) rows.set(c.id, { id: c.id, method: c.method, label: c.label, masses: {} });
      rows.get(c.id).masses[i.id] = { low: Math.min(...mass), high: Math.max(...mass) };
    }
  }
  return [...rows.values()];
}

// ---------------------------------------------------------------------------
// The allowed regions
// ---------------------------------------------------------------------------

/** The three masses (meV) from the lightest one, `ordering` 'NO' or 'IO'; dm in eV^2. */
export function masses(ordering, lightest, dm21, dm3l) {
  const sq = lightest * lightest;
  if (ordering === 'NO') return [lightest, Math.sqrt(sq + dm21 * 1e6), Math.sqrt(sq + dm3l * 1e6)];
  const m2 = Math.sqrt(sq - dm3l * 1e6);                 // dm3l = m3^2 - m2^2 < 0
  return [Math.sqrt(m2 * m2 - dm21 * 1e6), m2, lightest];
}

/** |Uei|^2 from sin^2 theta_12 and sin^2 theta_13. */
export const weights = (s12, s13) => [(1 - s12) * (1 - s13), s12 * (1 - s13), s13];

function points(data, ordering, spread) {
  const p = data.oscillation[ordering];
  const ends = (q) => (spread === 'best' ? [q.value] : [q.low, q.high]);
  const out = [];
  for (const s12 of ends(p.s12)) for (const s13 of ends(p.s13)) for (const a of ends(p.dm21)) for (const b of ends(p.dm3l)) {
    out.push({ s12, s13, dm21: a * 1e-5, dm3l: b * 1e-3 });
  }
  return out;
}

/** The smallest and largest mbb (meV) the unknown phases allow at this lightest mass.
 * `spread` 'best' (best-fit parameters) or '3sigma' (every corner of the 3 sigma ranges). */
export function band(data, ordering, lightest, spread = 'best') {
  let max = 0, min = Infinity, leader = null, cancels = false;
  for (const q of points(data, ordering, spread)) {
    const m = masses(ordering, lightest, q.dm21, q.dm3l);
    const terms = weights(q.s12, q.s13).map((w, i) => w * m[i]);
    const sum = terms[0] + terms[1] + terms[2];
    const top = terms.indexOf(Math.max(...terms));
    const rest = 2 * terms[top] - sum;                     // > 0: the largest cannot be cancelled
    max = Math.max(max, sum);
    // If another term leads at another corner, some point between has none leading: mbb = 0.
    if (rest <= 0 || (leader !== null && leader !== top)) cancels = true;
    leader = top;
    min = Math.min(min, rest);
  }
  return { min: cancels ? 0 : min, max };
}

/** The floor of the inverted ordering, taken at zero lightest mass as is usual. (The edge dips
 * another 0.03 meV near a lightest mass of 3 meV, far below the uncertainty of the parameters.) */
export const invertedFloor = (data, spread = 'best') => band(data, 'IO', 0, spread).min;

/** The largest lightest mass (meV) a limit `mbb` still allows in this ordering, or null if the
 * ordering is excluded altogether. Searched up to 10 mbb, where the low edge is well above mbb. 'best' is comparable with KamLAND-Zen's
 * (84-353) meV; '3sigma' takes every oscillation parameter at its worst and is looser. */
export function lightestAllowed(data, ordering, mbb, spread = 'best') {
  const low = (m) => band(data, ordering, m, spread).min <= mbb;
  let above = Math.max(1e3, 10 * mbb);
  if (low(above)) return above;
  let found = null;
  for (let m = above / 1.02; m > 1e-3; m /= 1.02) {
    if (low(m)) { found = m; break; }
    above = m;
  }
  if (found === null) return low(0) ? 0 : null;
  for (let n = 0; n < 40; n += 1) {
    const mid = (found + above) / 2;
    if (low(mid)) found = mid; else above = mid;
  }
  return found;
}

/** What the same lightest mass means elsewhere, at best fit: sum of masses and beta-decay mass. */
export function elsewhere(data, ordering, lightest) {
  const p = data.oscillation[ordering];
  const m = masses(ordering, lightest, p.dm21.value * 1e-5, p.dm3l.value * 1e-3);
  const w = weights(p.s12.value, p.s13.value);
  return { sum: m[0] + m[1] + m[2], beta: Math.sqrt(w.reduce((t, x, i) => t + x * m[i] * m[i], 0)) };
}

// ---------------------------------------------------------------------------
// The address, the outputs and "Download the numbers"
// ---------------------------------------------------------------------------

export function defaults(data) {
  return { isotope: 'xe136', halfLife: data.comparisons.kamland_zen.half_life, nme: 'vaquero-2013',
    gA: data.axial_coupling.value, lightest: 1 };
}

/** The inputs from address values `{hm1..hm4}`: anything unreadable is the default, anything
 * outside its range is brought to the nearest end. */
export function parseInputs(data, query = {}) {
  const out = defaults(data);
  // A "+" typed by hand into an address (3.8e+26) arrives as a space.
  const [id, life] = String(query.hm1 ?? '').replace(/ /g, '+').split('_');
  const isotope = isotopeOf(data, id);
  if (isotope) {
    out.isotope = id;
    out.halfLife = isotope.limit ? isotope.limit.value : out.halfLife;
    if (finite(life) !== null) out.halfLife = clamp(finite(life), RANGES.halfLife);
  }
  const rows = calculations(data, out.isotope);
  const typed = finite(query.hm2);
  if (typed !== null) out.nme = clamp(typed, RANGES.nme);
  else if (rows.some((c) => c.key === query.hm2)) out.nme = query.hm2;
  else if (!rows.some((c) => c.key === out.nme)) out.nme = rows.reduce((a, c) => (c.value > a.value ? c : a)).key;
  if (finite(query.hm3) !== null) out.gA = clamp(finite(query.hm3), RANGES.gA);
  if (finite(query.hm4) !== null) out.lightest = clamp(finite(query.hm4), RANGES.lightest);
  return out;
}

export function formatInputs(inputs) {
  return { hm1: `${inputs.isotope}_${inputs.halfLife}`, hm2: String(inputs.nme), hm3: String(inputs.gA),
    hm4: String(inputs.lightest) };
}

/** The matrix element the inputs name: `{value, row}`; `row` is null for a typed number. */
export function chosenElement(data, inputs) {
  if (typeof inputs.nme === 'number') return { value: inputs.nme, row: null };
  const row = calculations(data, inputs.isotope).find((c) => c.key === inputs.nme);
  return { value: row.value, row };
}

export function compute(data, inputs) {
  const { isotope, halfLife, gA, lightest } = inputs;
  const nme = chosenElement(data, inputs);
  const orderings = Object.fromEntries(['NO', 'IO'].map((o) => [o, {
    best: band(data, o, lightest, 'best'), wide: band(data, o, lightest, '3sigma'), ...elsewhere(data, o, lightest),
  }]));
  const mass = effectiveMass(data, isotope, halfLife, nme.value, gA);
  return { nme, mass, table: massTable(data, isotope, halfLife, gA), span: nmeSpan(data, isotope, halfLife, gA),
    orderings, floor: invertedFloor(data, 'best'),
    halfLifeForFloor: halfLifeToReach(data, isotope, invertedFloor(data, 'best'), nme.value, gA),
    lightestAllowed: Object.fromEntries(['NO', 'IO'].map((o) => [o, {
      best: lightestAllowed(data, o, mass, 'best'), wide: lightestAllowed(data, o, mass, '3sigma') }])) };
}

/** The rows of "Download the numbers": `{kind, name, value, unit, source_id, locator, quote}`,
 * `kind` one of input, output, published. Inputs and outputs have no source of their own. */
export function downloadRows(data, inputs) {
  const out = compute(data, inputs);
  const rows = [];
  const own = (kind) => (name, value, unit = '') => rows.push({ kind, name, value, unit, source_id: '', locator: '', quote: '' });
  const input = own('input'), output = own('output');
  const published = (name, node, value = node.value, unit = node.unit ?? '') => rows.push({ kind: 'published', name,
    value, unit, source_id: node.sources.join(' '), locator: node.locator, quote: node.quote });
  const isotope = isotopeOf(data, inputs.isotope);

  input('isotope', inputs.isotope);
  input('half-life limit', inputs.halfLife, 'yr');
  input('nuclear matrix element', out.nme.value);
  input('matrix element taken from', out.nme.row ? out.nme.row.label : 'typed by the visitor');
  input('axial coupling gA', inputs.gA);
  input('lightest neutrino mass', inputs.lightest, 'meV');

  output('effective mass, upper limit', out.mass, 'meV');
  for (const c of out.table) output(`effective mass, ${c.label} (M = ${c.value})`, c.mass, 'meV');
  output('effective mass, smallest over calculations', out.span.low, 'meV');
  output('effective mass, largest over calculations', out.span.high, 'meV');
  for (const [o, b] of Object.entries(out.orderings)) {
    output(`${o} allowed, best fit, low edge`, b.best.min, 'meV');
    output(`${o} allowed, best fit, high edge`, b.best.max, 'meV');
    output(`${o} allowed, 3 sigma, low edge`, b.wide.min, 'meV');
    output(`${o} allowed, 3 sigma, high edge`, b.wide.max, 'meV');
    output(`${o} sum of neutrino masses`, b.sum, 'meV');
    output(`${o} beta-decay mass`, b.beta, 'meV');
    output(`${o} largest lightest mass the limit allows, best fit`, out.lightestAllowed[o].best ?? 'excluded', 'meV');
    output(`${o} largest lightest mass the limit allows, 3 sigma`, out.lightestAllowed[o].wide ?? 'excluded', 'meV');
  }
  output('floor of the inverted ordering', out.floor, 'meV');
  output('half-life that would reach it', out.halfLifeForFloor, 'yr');
  const limits = compareLimits(data, inputs.gA);
  for (const l of limits) {
    output(`${l.label}: smallest effective mass limit`, l.low, 'meV');
    output(`${l.label}: largest effective mass limit`, l.high, 'meV');
  }

  for (const c of compareByCalculation(data, inputs.gA)) {
    for (const [id, x] of Object.entries(c.masses)) {
      output(`limit of ${id} under ${c.label}`, x.low === x.high ? x.low : `${Number(x.low.toPrecision(6))} to ${Number(x.high.toPrecision(6))}`, 'meV');
    }
  }

  published('electron mass', data.electron_mass);
  published('axial coupling gA, published', data.axial_coupling);
  published('convention: gA kept out of the phase-space factor', data.convention, 'G gA^4, not G');
  published(`phase-space factor, ${inputs.isotope}`, isotope.phase_space);
  for (const c of isotope.matrix_elements) published(`matrix element, ${c.label}, ${inputs.isotope}`, c, c.values.join(', '));
  // Every limit drawn needs its own phase-space factor and matrix elements.
  for (const i of data.isotopes.filter((x) => x.limit)) {
    published(`${i.limit.label}: half-life limit (${i.limit.level})`, i.limit);
    if (i === isotope) continue;
    published(`phase-space factor, ${i.id}`, i.phase_space);
    for (const c of i.matrix_elements) published(`matrix element, ${c.label}, ${i.id}`, c, c.values.join(', '));
  }
  for (const [o, parts] of Object.entries(data.oscillation)) {
    for (const [key, p] of Object.entries(parts)) published(`${o} ${key} (3 sigma ${p.low} to ${p.high})`, p);
  }
  const c = data.comparisons;
  published('KamLAND-Zen effective mass range', c.kamland_zen, `${c.kamland_zen.low} to ${c.kamland_zen.high}`);
  published('KamLAND-Zen Table II masses', c.kamland_zen_rows, c.kamland_zen_rows.rows.flatMap((r) => r.masses).join(', '));
  published('KamLAND-Zen lightest-mass limit', c.kamland_zen_lightest, `${c.kamland_zen_lightest.low} to ${c.kamland_zen_lightest.high}`);
  published('LEGEND-200 planned sensitivity, half-life', c.legend_200_plan, c.legend_200_plan.half_life, 'yr');
  published('LEGEND-200 planned sensitivity, matrix elements (used here for GERDA too)', c.legend_200_plan,
    `${c.legend_200_plan.matrix_low} to ${c.legend_200_plan.matrix_high}`, '');
  published('LEGEND-200 planned sensitivity, printed result', { ...c.legend_200_plan, quote: c.legend_200_plan.result_quote },
    `${c.legend_200_plan.low} to ${c.legend_200_plan.high}`);
  published('GERDA effective mass range', c.gerda, `${c.gerda.low} to ${c.gerda.high}`);
  published('published floor of the inverted ordering', c.inverted_floor);
  const probes = data.other_probes;
  published('KATRIN beta-decay mass limit', probes.beta_decay);
  published('Planck 2018 limit on the sum of masses', probes.cosmology_planck);
  published('DESI 2025 limit on the sum of masses', probes.cosmology_desi);
  return rows;
}

// ---------------------------------------------------------------------------
// The page (views/half-life-to-mass.js): the published case, the address, the file
// ---------------------------------------------------------------------------

/** Which published result the inputs reproduce: `'kamland_zen'`, `'gerda'`, `'legend_200_plan'`
 * or null. A range over every calculation does not depend on the chosen one; it does on gA. */
export function publishedCase(data, inputs) {
  if (inputs.gA !== data.axial_coupling.value) return null;
  return ['kamland_zen', 'gerda', 'legend_200_plan'].find((key) => {
    const c = data.comparisons[key];
    return c.isotope === inputs.isotope && c.half_life === inputs.halfLife;
  }) ?? null;
}

/** The smallest and largest mbb of a published case, with the matrix elements its paper used
 * (GERDA and LEGEND-200 print their own range of them). */
export function publishedSpan(data, key) {
  const c = data.comparisons[key];
  if (c.matrix_low === undefined) return nmeSpan(data, c.isotope, c.half_life);
  return { low: effectiveMass(data, c.isotope, c.half_life, c.matrix_high),
    high: effectiveMass(data, c.isotope, c.half_life, c.matrix_low), nmeLow: c.matrix_low, nmeHigh: c.matrix_high };
}

/** The address keys that differ from the published case; an empty object for the case itself. */
export function addressValues(data, inputs) {
  const start = formatInputs(defaults(data));
  return Object.fromEntries(Object.entries(formatInputs(inputs)).filter(([key, value]) => value !== start[key]));
}

/** The ids of every source the file stands on, each once. */
export function sourceIds(data) {
  const ids = new Set();
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node.sources)) node.sources.forEach((id) => ids.add(id));
    Object.values(node).forEach(walk);
  };
  walk(data);
  return [...ids];
}

export function referenceText(source) {
  if (!source) return '';
  const r = source.reference || {};
  return [source.title, source.publisher, r.arxiv && `arXiv:${r.arxiv}`, r.doi && `doi:${r.doi}`, source.url]
    .filter(Boolean).join('. ');
}

export const CSV_HEADER = Object.freeze(['kind', 'name', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator']);

/** downloadRows() as CSV rows, each published one with its paper's reference. */
export function csvRows(data, inputs, sources = {}) {
  const num = (x) => (typeof x === 'number' && !Number.isInteger(x) ? Number(x.toPrecision(6)) : x);
  return downloadRows(data, inputs).map((r) => [r.kind, r.name, num(r.value), r.unit, r.source_id,
    r.source_id.split(' ').filter(Boolean).map((id) => referenceText(sources.byId?.[id]) || id).join(' | '),
    r.quote, r.locator]);
}
