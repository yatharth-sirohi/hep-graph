// double-beta-reach-model.js — the physics of "how big and how clean must a neutrinoless
// double-beta experiment be" (/atlas/view/double-beta-reach). Pure: no DOM, no fetching; every
// published number comes from models/double-beta-reach.json.
//
// METHOD. One counting window, a flat background, no systematic uncertainties (Agostini, Benato
// and Detwiler, arXiv:1705.02996, Appendix B):
//   decays counted  s = ln2 N_A (exposure / molar mass) x efficiency x f_window / T(1/2)
//   background      b = index x window width x exposure,  window = Q +- 2 sigma,  f_window = 95.4 %
//   sensitivity     T = ln2 N_A (exposure / molar mass) x efficiency x f_window / S(b)
// S(b) is the signal the data must reach. Poisson counts are made continuous with the incomplete
// gamma function, so that the curve has no steps:
//   discovery (3 sigma in half of all experiments): C with P(n <= C | b) = 0.99730 (erf(3/sqrt 2)),
//     then S with P(n <= C | S + b) = 0.5;                  S(0) = ln 2, large b: 2.78 sqrt(b)
//     (below b = 0.0027 one event is a discovery, and S stays ln 2)
//   limit (median 90 % limit with no signal): C the median of background alone, then S with
//     P(n <= C | S + b) = 0.1 P(n <= C | b) (the counting limit of set-limit-model.js, at a
//     whole C);                                             S(0) = ln 10, large b: 1.64 sqrt(b)
//     (below b = ln 2 the median experiment sees nothing, and S stays ln 10)
// so T grows with the exposure while b is small and with its square root when b is large.
// Effective neutrino mass (light-neutrino exchange): m = m_e / (g_A^2 |M| sqrt(G T)).
//
// CONTROLS (stage 2; address keys db1..db6). Start: the case named by the file's `start` (GERDA).
//   db1 isotope     76Ge, 130Te, 136Xe, 100Mo                 (select)
//   db2 exposure    kg yr, 1 to 100 000, logarithmic          start 127.2
//   db3 background  counts/(keV kg yr), 1e-6 to 0.1, log      start 5.2e-4
//   db4 fwhm        keV, 1 to 300, logarithmic                start about 3.3
//   db5 efficiency  %, 10 to 100                              start about 55
//   db6 criterion   'limit' (90 % limit) or 'discovery' (3 sigma)
// Exposure is kg of the material counted x years, and the efficiency is the share of the decays
// that kg would give, were it all the isotope, that end up counted: it includes enrichment when
// the exposure is that of the enriched element. The window share is applied on top. Also offer a
// choice of published cases (`cases`), each a preset of db1..db6 (caseInputs).
//
// THE PAGE SHOULD DRAW: half-life against exposure (curve(): both axes logarithmic), the straight
// background-free line and the square-root line beside it, the crossover marked, the visitor's
// experiment as a movable point, the published half-lives of the same isotope as separate marks
// (marks(); those `by: 'fit'` styled apart from `by: 'counting'`), the Atlas's limits from the
// double-beta-decay plot, the expected background and signal counts, the mass band, and "with ten
// times the background you would need N times the exposure" (tenfold).
//
// ILLUSTRATIVE, to be said on screen: "counting estimate, not the collaboration's fit". Any drawn
// spectrum is made-up events and needs the badge.
//
// WHAT IT LEAVES OUT: fits to each event's energy (and position); different resolution,
// efficiency and background for each detector; the shape of the background and leakage from the
// two-neutrino decay; a window chosen for each background (fixed at +-2 sigma here; liquid
// scintillators use an upper half window, folded into their efficiency); systematic uncertainties
// and how well the background is known; luck in the observed counts. The mass band spans
// published matrix elements only, with no quenching of g_A and no short-range term.
//
// WHERE IT STOPS (say so when a control is there). At the ends of the controls the arithmetic holds
// but the experiment does not: 100 000 kg yr at 0.1 counts/(keV kg yr) and 300 keV is 5 million
// background counts, and the limit then rests on a signal of 0.07 % of them, so the background
// would have to be known better than that. The smaller signal / background is (show it), the more
// systematic uncertainties, left out here, and not counting set the reach. Above some tens of keV a
// flat background describes the window poorly, and further up the two-neutrino decay leaks in.
//
// HOW FAR THE PUBLISHED CASES ARE (tests/test_atlas_double_beta_reach_model.mjs):
//   GERDA 1.8e26 yr: 11 % below. 4.5 points are the part of the peak outside the window, which a fit
//     still uses; the rest is the fit itself, each group's own efficiency and the rounding of 1.8.
//     Using second-phase figures for the first phase is NOT the reason: the second phase alone (103.7
//     kg yr) gives 1.31e26 against the 1.5e26 limit printed for it, also 13 % below, and the first
//     phase's own background (11e-3) in the same window would bring the answer down to 1.2e26. The
//     paper's fit keeps the two phases apart, which one window cannot.
//   LEGEND-200 2025, median 1.0e26 yr: 22 % below. Again 4.5 points are the window. The printed
//     median then stands for about 1.9 decays in the whole peak, fewer than the 2.3 that a count of
//     zero excludes; it comes from simulated experiments with a likelihood fit, detector by
//     detector, and the paper does not say what the difference is made of. Nor should the page.
//   CUORE 4.4e25, the LEGEND designs and the review's table: within 3 %. The review and the LEGEND
//     report count as we do, so these test the arithmetic, not the approximation.
//   The 90 % limits CUPID (1.8e27) and nEXO (1.35e28) print from fits, set beside the review's
//     counting inputs: 5 % and 11 % below. nEXO's fit also uses where in the detector an event is.

import { logFactorial } from './set-limit-model.js';

export const RANGES = { exposure: [1, 1e5], background: [1e-6, 1e-1], fwhm: [1, 300], efficiency: [10, 100] };
export const CRITERIA = ['limit', 'discovery'];
export const INPUT_KEYS = ['isotope', 'exposure', 'background', 'fwhm', 'efficiency', 'criterion'];
const FWHM_PER_SIGMA = 2 * Math.sqrt(2 * Math.LN2);
const UNIT = { 'kg yr': 1, 't yr': 1000, 'counts/(keV kg yr)': 1, 'counts/(keV t yr)': 1e-3 };
const MANY = 1e6;   // counts above which S(b) is taken to grow exactly as sqrt(b): right to 0.06 %, and quick
const inUnits = (fact) => fact.value * UNIT[fact.unit];

// ---- counting --------------------------------------------------------------------------------

/** The regularised upper incomplete gamma function Q(a, x), for a >= 1. */
export function gammaQ(a, x) {
  if (x <= 0) return 1;
  const front = Math.exp(a * Math.log(x) - x - (logFactorial(a + 1) - Math.log(a * (a + 1))));
  const steps = 200 + Math.ceil(12 * Math.sqrt(a));
  if (x < a + 1) {                       // the series for P = 1 - Q
    let term = 1 / a;
    let sum = term;
    for (let n = 1; n < steps && term > 1e-16 * sum; n += 1) { term *= x / (a + n); sum += term; }
    return 1 - front * sum;
  }
  const tiny = 1e-300;                   // Lentz's continued fraction for Q
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let n = 1; n < steps; n += 1) {
    const an = -n * (n - a);
    b += 2;
    d = an * d + b; if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    if (Math.abs(d * c - 1) < 1e-15) break;
  }
  return front * h;
}

/** P(n <= count | mean), with `count` any number >= 0. */
export const cumulative = (count, mean) => gammaQ(count + 1, mean);

/** Where a monotonic `f` crosses `target` between 0 and above; `rising` says which way it goes. */
function solve(f, target, rising) {
  let low = 0;
  let high = 4;
  while (rising ? f(high) < target : f(high) > target) { low = high; high *= 2; }
  for (let i = 0; i < 100 && high - low > 1e-11 * high; i += 1) {
    const mid = (low + high) / 2;
    if ((f(mid) < target) === rising) low = mid; else high = mid;
  }
  return (low + high) / 2;
}

/** The count C with P(n <= C | b) = p; 0 when even no events at all are that likely. */
function countFor(p, b) {
  return cumulative(0, b) >= p ? 0 : solve((c) => cumulative(c, b), p, true);
}

function erf(x) {                        // by its series; used at x <= 2.2
  let term = x;
  let sum = x;
  for (let n = 1; n < 80; n += 1) { term *= -x * x / n; sum += term / (2 * n + 1); }
  return (2 / Math.sqrt(Math.PI)) * sum;
}

/** S(b): the mean number of signal counts the sensitivity half-life gives. `method` is the file's. */
export function signalNeeded(method, criterion, b) {
  if (b > MANY) return signalNeeded(method, criterion, MANY) * Math.sqrt(b / MANY);
  if (criterion === 'discovery') {
    const count = countFor(erf(method.discovery.value / Math.SQRT2), b);
    // Under 0.0027 counts one event is a discovery and S is ln 2 (the paper, below its Eq. B2);
    // without this floor a little background would seem to help.
    return Math.max(Math.LN2, solve((s) => cumulative(count, s + b), 0.5, false));
  }
  const count = countFor(0.5, b);
  const target = (1 - method.limit_cl.value / 100) * cumulative(count, b);
  return solve((s) => cumulative(count, s + b), target, false);
}

// ---- the experiment --------------------------------------------------------------------------

export const isotopeOf = (data, id) => data.isotopes.find((row) => row.id === id);

/** The share of a Gaussian peak inside the window, and the window's width in keV. */
export function windowOf(data, fwhm) {
  const half = data.window.half_width.value;
  const sigma = fwhm / FWHM_PER_SIGMA;
  return { sigma, width: 2 * half * sigma, fraction: erf(half / Math.SQRT2) };
}

/** Signal counts times half-life, in years: what the exposure and efficiency give. */
function decayYears(data, inputs) {
  const moles = (inputs.exposure * 1000) / isotopeOf(data, inputs.isotope).molar_mass.value;
  return Math.LN2 * data.constants.avogadro.value * moles * (inputs.efficiency / 100)
    * windowOf(data, inputs.fwhm).fraction;
}

export const backgroundCounts = (data, inputs) =>
  inputs.background * windowOf(data, inputs.fwhm).width * inputs.exposure;

/** The mean number of signal counts a half-life of `years` would give. */
export const signalAt = (data, inputs, years) => decayYears(data, inputs) / years;

export const halfLife = (data, inputs) =>
  decayYears(data, inputs) / signalNeeded(data.method, inputs.criterion, backgroundCounts(data, inputs));

/** The effective Majorana mass in meV that a half-life corresponds to, over the matrix elements. */
export function massBand(data, isotope, years) {
  const row = isotopeOf(data, isotope);
  const { electron_mass: me, g_a: ga } = data.constants;
  const root = Math.sqrt(row.phase_space.value * 1e-15 * years);
  const mass = (element) => (me.value * 1e9) / (ga.value ** 2 * element * root);
  return { low: mass(row.nme_high.value), high: mass(row.nme_low.value) };
}

/** The exposure at which the background-free line meets the square-root one: where linear growth
 * turns over. Infinite when there is no background. */
export function crossover(data, inputs) {
  const free = signalNeeded(data.method, inputs.criterion, 0);
  const perRoot = signalNeeded(data.method, inputs.criterion, MANY) / Math.sqrt(MANY);
  const counts = (free / perRoot) ** 2;                 // background counts in the window there
  const exposure = counts / (inputs.background * windowOf(data, inputs.fwhm).width);
  return { exposure, counts };
}

/** The exposure that reaches `years` with these other inputs; Infinity past 1e12 kg yr. */
export function exposureFor(data, inputs, years) {
  const reaches = (log) => halfLife(data, { ...inputs, exposure: 10 ** log }) >= years;
  // Step out by decades from the exposure given, then halve: far exposures are slow to count.
  let high = Math.log10(inputs.exposure);
  while (!reaches(high)) { high += 1; if (high > 12) return Infinity; }
  let low = high - 1;
  while (low > -6 && reaches(low)) { high = low; low -= 1; }
  for (let i = 0; i < 34; i += 1) {
    const mid = (low + high) / 2;
    if (reaches(mid)) high = mid; else low = mid;
  }
  return 10 ** ((low + high) / 2);
}

/** Everything the page shows for one set of inputs. */
export function compute(data, inputs) {
  const window = windowOf(data, inputs.fwhm);
  const background = backgroundCounts(data, inputs);
  const needed = signalNeeded(data.method, inputs.criterion, background);
  const years = decayYears(data, inputs) / needed;
  const tenfold = exposureFor(data, { ...inputs, background: inputs.background * 10 }, years);
  return {
    sigma: window.sigma, width: window.width, fraction: window.fraction,
    background, signal: needed, halfLife: years,
    // the same index as proposals often write it: counts per FWHM, tonne and year
    perFwhm: inputs.background * inputs.fwhm * 1000,
    mass: massBand(data, inputs.isotope, years),
    crossover: crossover(data, inputs),
    // what twice the exposure would multiply the half-life by: 2 with no background, 1.41 with much
    doubling: halfLife(data, { ...inputs, exposure: 2 * inputs.exposure }) / years,
    tenfold: tenfold / inputs.exposure,
  };
}

/** The reach against exposure: `points` steps, evenly spaced in the logarithm over RANGES. */
export function curve(data, inputs, points = 61) {
  const [low, high] = RANGES.exposure.map(Math.log10);
  const free = signalNeeded(data.method, inputs.criterion, 0);
  const perRoot = signalNeeded(data.method, inputs.criterion, MANY) / Math.sqrt(MANY);
  return Array.from({ length: points }, (_, i) => {
    const exposure = 10 ** (low + ((high - low) * i) / (points - 1));
    const here = { ...inputs, exposure };
    const counts = backgroundCounts(data, here);
    return {
      exposure,
      halfLife: halfLife(data, here),
      free: decayYears(data, here) / free,
      root: counts > 0 ? decayYears(data, here) / (perRoot * Math.sqrt(counts)) : Infinity,
    };
  });
}

// ---- the published cases ---------------------------------------------------------------------

const weighted = (rows, key) => rows.reduce((sum, r) => sum + inUnits(r.exposure) * r[key].value, 0)
  / rows.reduce((sum, r) => sum + inUnits(r.exposure), 0);
const tidy = (x) => Number(x.toPrecision(4));

/** A published case as db1..db6, with `how` each derived value was got. */
export function caseInputs(data, id) {
  const row = data.cases.find((c) => c.id === id);
  if (!row) return null;
  const isotope = isotopeOf(data, row.isotope);
  const how = {};
  let exposure; let efficiency; let fwhm; let background;
  if (row.form === 'review') {
    const moles = row.isotope_mass.value;
    const years = row.live_time.value;
    const sensitive = row.sensitive_exposure.value;
    const { fraction } = windowOf(data, 1);
    exposure = (moles * isotope.molar_mass.value * years) / 1000;
    efficiency = (100 * sensitive) / (moles * fraction);
    fwhm = FWHM_PER_SIGMA * row.sigma.value;
    background = (row.sensitive_background.value * sensitive * years) / (windowOf(data, fwhm).width * exposure);
    how.exposure = 'isotope moles × molar mass × live time';
    how.efficiency = 'sensitive exposure ÷ (isotope moles × share of the peak in ±2σ)';
    how.fwhm = '2.355 σ';
    how.background = 'the same expected background counts as B × E × live time, spread over ±2σ';
  } else {
    exposure = inUnits(row.exposure);
    background = row.background.length > 1
      ? row.background.reduce((s, b) => s + inUnits(b.index) * inUnits(b.exposure), 0)
        / row.background.reduce((s, b) => s + inUnits(b.exposure), 0)
      : inUnits(row.background[0].index);
    if (row.background.length > 1) how.background = 'weighted by the exposure of each data set';
    if (row.form === 'periods') {
      efficiency = weighted(row.periods, 'efficiency');
      fwhm = weighted(row.periods, 'fwhm');
      how.efficiency = how.fwhm = 'average over the detector groups, weighted by exposure';
    } else {
      fwhm = row.fwhm.value;
      if (row.form === 'crystal') {
        efficiency = row.efficiencies.reduce((p, f) => p * (f.value / 100), 100);
        background *= inUnits(row.crystal_exposure) / exposure;
        how.efficiency = 'product of the printed efficiencies';
        how.background = 'index per kg of crystal × crystal exposure ÷ isotope exposure';
      } else efficiency = row.efficiency.value;
    }
  }
  return {
    inputs: {
      isotope: row.isotope, exposure: tidy(exposure), background: tidy(background), fwhm: tidy(fwhm),
      efficiency: tidy(efficiency), criterion: row.published[0].criterion,
    },
    how,
  };
}

/** The case these inputs are (the criterion may differ: it is a question, not the experiment). */
export function matchingCase(data, inputs) {
  const keys = INPUT_KEYS.filter((k) => k !== 'criterion');
  return data.cases.find((c) => {
    const own = caseInputs(data, c.id).inputs;
    return keys.every((k) => own[k] === inputs[k]);
  })?.id ?? null;
}

/** A case computed beside each half-life printed for it. */
export function published(data, id) {
  const row = data.cases.find((c) => c.id === id);
  const { inputs } = caseInputs(data, id);
  return row.published.map((p) => ({
    id: p.id, by: p.by, criterion: p.criterion, paper: p.value.value,
    ours: halfLife(data, { ...inputs, criterion: p.criterion }),
  }));
}

/** The published half-lives to draw beside the visitor's mark: the same isotope only. */
export function marks(data, isotope) {
  const own = data.cases.filter((c) => c.isotope === isotope).flatMap((c) => {
    const { exposure } = caseInputs(data, c.id).inputs;
    return c.published.map((p) => ({
      id: p.id, caseId: c.id, label: `${c.label}: ${p.label}`, exposure, criterion: p.criterion, by: p.by, fact: p.value,
    }));
  });
  const limits = data.comparisons.filter((c) => c.isotope === isotope)
    .map((c) => ({ id: c.id, label: c.label, exposure: null, criterion: 'limit', by: 'observed', fact: c.value }));
  return [...own, ...limits];
}

/** A value typed or read from a link, held inside its range; null if it is not one. */
export function held(data, key, value) {
  if (key === 'isotope') return isotopeOf(data, value) ? value : null;
  if (key === 'criterion') return CRITERIA.includes(value) ? value : null;
  if (!RANGES[key]) return null;
  const n = typeof value === 'number' ? value
    : (/^\d{1,7}(\.\d{1,8})?(e-?\d{1,2})?$/.test(String(value)) ? Number(value) : NaN);
  if (!Number.isFinite(n)) return null;
  const [low, high] = RANGES[key];
  return Math.min(high, Math.max(low, n));
}

// ---- "Download the numbers" ------------------------------------------------------------------

const NAMES = {
  isotope: ['Isotope', ''], exposure: ['Exposure', 'kg yr'], background: ['Background index', 'counts/(keV kg yr)'],
  fwhm: ['Energy resolution (FWHM)', 'keV'], efficiency: ['Signal efficiency', '%'], criterion: ['Criterion', ''],
};

/** Every fact inside `node`, with the path that names it. */
function facts(node, path, out = []) {
  if (Array.isArray(node)) node.forEach((n, i) => facts(n, `${path} ${n.label || n.id || i + 1}`, out));
  else if (node && typeof node === 'object') {
    if (node.sources && 'value' in node) out.push([path.trim(), node]);
    else Object.entries(node).forEach(([k, n]) => facts(n, `${path} ${k.replace(/_/g, ' ')}`, out));
  }
  return out;
}

/** The published case the visitor's numbers still come from: the case they are, or else the one of
 * the same isotope that shares most of them. `keys` are the shared inputs; a round exposure alone
 * does not count, so null when no background, resolution or efficiency is shared. */
export function basisCase(data, inputs) {
  return data.cases.filter((c) => c.isotope === inputs.isotope).map((c) => {
    const { inputs: own, how } = caseInputs(data, c.id);
    return { id: c.id, how, keys: ['exposure', 'background', 'fwhm', 'efficiency'].filter((k) => own[k] === inputs[k]) };
  }).filter((c) => c.keys.some((k) => k !== 'exposure')).sort((a, b) => b.keys.length - a.keys.length)[0] || null;
}

/** The rows of the download: the inputs, the outputs, the reach curve, and every published value used or drawn. */
export function downloadRows(data, inputs) {
  const basis = basisCase(data, inputs);
  const chosen = data.cases.find((c) => c.id === basis?.id);
  // Which of the inputs are a published experiment's, and how each was got from what it prints.
  const from = (k) => (basis?.keys.includes(k)
    ? [`as in ${chosen.label}`, basis.how[k]].filter(Boolean).join(': ') : '');
  const row = (kind, name, value, unit, extra = {}) =>
    ({ kind, name, value, unit, source: '', quote: '', locator: '', note: '', ...extra });
  const out = INPUT_KEYS.map((k) => row('input', NAMES[k][0], inputs[k], NAMES[k][1], { note: from(k) }));
  const r = compute(data, inputs);
  const results = [
    ['Half-life sensitivity', r.halfLife, 'yr'], ['Counting window width', r.width, 'keV'],
    ['Share of the peak in the window', r.fraction * 100, '%'], ['Expected background counts', r.background, 'counts'],
    ['Signal counts at that half-life', r.signal, 'counts'],
    ['Background index per resolution width', r.perFwhm, 'counts/(FWHM t yr)'], ['Effective neutrino mass, low', r.mass.low, 'meV'],
    ['Effective neutrino mass, high', r.mass.high, 'meV'], ['Exposure where growth turns over', r.crossover.exposure, 'kg yr'],
    ['Half-life factor for twice the exposure', r.doubling, 'times'],
    ['Exposure factor for ten times the background', r.tenfold, 'times'],
  ];
  out.push(...results.map(([name, value, unit]) => row('output', name, value, unit)));
  out.push(...curve(data, inputs).map((p) => row('curve', 'Half-life sensitivity at this exposure', p.halfLife, 'yr',
    { note: `exposure ${Number(p.exposure.toPrecision(4))} kg yr` })));
  const used = [
    ...facts(data.constants, 'constant'),
    ...facts(isotopeOf(data, inputs.isotope), inputs.isotope),
    ...facts(data.window, 'window'), ...facts(data.method, 'method'),
    // the case's printed exposure goes only with the exposure itself
    ...(chosen ? facts({ ...chosen, published: undefined, ...(basis.keys.includes('exposure') ? {} : { exposure: undefined }) }, chosen.id) : []),
    ...marks(data, inputs.isotope).map((m) => [m.label, m.fact]),
  ];
  out.push(...used.map(([name, f]) => row('published', name, f.value, f.unit,
    { source: f.sources.join('; '), quote: f.quote, locator: f.locator, note: f.note || '' })));
  return out;
}

// ---- what the page needs besides the physics ------------------------------------------------

/** The Atlas's current half-life limits for one isotope, strongest first, from the bundle of the
 * double-beta-decay plot (claims and superseded results left out). */
export function atlasLimits(bundle, isotope) {
  return (bundle?.panels || []).flatMap((panel) => panel.points || [])
    .filter((p) => p.series === isotope && p.kind === 'limit' && !p.superseded_by && p.unit === 'yr')
    .sort((a, b) => b.value - a.value);
}

/** Those limits as rows of the download; the ones the file already holds are not repeated. */
export function atlasRows(data, bundle, isotope) {
  const inFile = new Set(data.comparisons.map((c) => c.measurement));
  return atlasLimits(bundle, isotope).filter((p) => !inFile.has(p.from)).map((p) => ({
    kind: 'published', name: `Atlas half-life limit: ${bundle.papers?.[p.from]?.label || p.from}`,
    value: p.value, unit: p.unit, source: p.sources.join('; '), quote: p.quote, locator: p.locator, note: p.note || '',
  }));
}

/** The inputs the page opens with, changed by what the address or the visitor says. */
export function inputsOf(data, view) {
  const inputs = { ...caseInputs(data, data.start).inputs };
  for (const key of INPUT_KEYS) {
    const value = view?.[key] == null ? null : held(data, key, view[key]);
    if (value !== null) inputs[key] = value;
  }
  return inputs;
}

/** What differs from the case the page opens with, held in range: all that the address carries. */
export function changesFrom(data, inputs) {
  const own = inputsOf(data, inputs);
  const start = caseInputs(data, data.start).inputs;
  const out = Object.fromEntries(INPUT_KEYS.filter((k) => own[k] !== start[k]).map((k) => [k, own[k]]));
  return Object.keys(out).length ? out : null;
}

/** 1.61e26 as "1.61 × 10²⁶". */
export function sci(value, digits = 3) {
  if (!Number.isFinite(value)) return 'more than can be worked out';
  if (value === 0) return '0';
  if (value >= 0.01 && value < 1e4) return String(Number(value.toPrecision(digits)));
  const [mantissa, power] = value.toExponential(digits - 1).split('e');
  const up = String(Number(power)).replace(/[-0-9]/g, (c) => '⁻⁰¹²³⁴⁵⁶⁷⁸⁹'['-0123456789'.indexOf(c)]);
  return `${Number(mantissa)} × 10${up}`;
}
