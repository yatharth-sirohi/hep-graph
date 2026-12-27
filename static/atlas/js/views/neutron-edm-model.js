// The four knobs of a neutron electric-dipole search: counting statistics of a Ramsey measurement
// with stored ultracold neutrons. Pure functions of data/atlas/models/neutron-edm.json and the
// visitor's inputs; no DOM.
//
// DESIGN NOTE (stage 1; the page is stage 2, at /atlas/view/neutron-edm, amendment A65).
//
// Four knobs, the four quantities of  sigma(d) = hbar / (2 alpha E T sqrt(N))  (CONTROLS below;
// the defaults are the published PSI 2020 case):
//   ed1 field        electric field E, kV/cm, 1 to 50, default 11.
//   ed2 time         free precession time T, s, 10 to 1000, default 180.
//   ed3 neutrons     neutrons counted per cycle at T = 180 s, 100 to 1,000,000, default 11400, AND
//       cycles       the number of cycles, 1 to 1,000,000, default 54068. One knob in two boxes:
//                    only the product N enters sigma. One address key, "11400x54068".
//   ed4 visibility   fringe visibility alpha, 0 to 1, default 0.76. At 0 there is no measurement
//                    (results are null).
// toAddress() and fromAddress() write and read the four keys; PRESETS from presets().
//
// Neutrons are lost while stored, so T is not free: the count in a cycle is
// neutrons * S(T) / S(180 s), S(T) = exp(-T/78 s) + exp(-T/191 s), the n2EDM design paper's fit to
// its simulated storage curve (Fig. 6). Show the count at the chosen T beside the knob, both gains
// of a doubled T (with and without losses, gains()) and the best time (bestStorageTime()).
//
// The page draws: (1) the Ramsey fringe, asymmetry against frequency offset (fringe()), flatter as
// alpha falls and narrower as T grows, with the made-up points of scatter(); (2) the frequency shift
// a chosen dipole would make when E is reversed (frequencyShift(); results().shifts has it for the
// published limits and for the visitor's own limit), written in numbers because it is far too small
// to see on the fringe; (3) a logarithmic sensitivity axis with the visitor's mark and the published
// limits (results().comparisons) and the n2EDM goal (a 1 sigma sensitivity, not a limit: label it
// so); (4) the days of non-stop running, cycles * (T + 120 s): the 120 s between precessions is
// the n2EDM design's, used for every case (say so). A table is the text alternative.
//
// Illustrative, and the page must say so on screen:
//   badge "Made-up counts" on the fringe points ("The curve is calculated; the points are random
//   counting scatter, not data.");
//   "Counting statistics only: the best case. PSI's published statistical error is 25 % larger."
//   "Systematic floor: 0.2e-26 e cm, PSI 2020's, held fixed. Real systematics change with the knobs."
//   (With the n2EDM preset the floor is larger than the goal: compare the goal with the statistical
//   error alone and say that n2EDM is built to lower the floor, which this page does not model.)
//   "Storage losses: the n2EDM chambers' simulated curve, also used for the smaller PSI chamber,
//   whose own measured counts fall more slowly at long times."
//   (Same paper, Fig. 6, read off the plot: from 200 s to 680 s of storage PSI's counts fall about 6
//   times, the fitted curve 15 times. By PSI's points a doubled T would give about 0.73, not 0.87,
//   so the page must not present the time knob's gain or best time as PSI's own.)
// warnings() lists the knob settings outside what has been run or where the formula fails.
//
// How far the published case is from the paper's own number. PSI 2020 (arXiv:2001.11966): the
// formula gives 0.88e-26 e cm against the published statistical 1.1e-26, a factor 1.25. Part of it
// is in the papers: 8 of every 56 cycles had no electric field (factor 1.08) and the working points
// were off the optimum (2 %, factor 1.02). That leaves 1.13. Some of it is the printed rounding: the
// two analyses' fits give 1.03 and 1.07, and against their midpoint 1.05 the factor is 1.19 and the
// rest 1.08 (psiGap()). The paper does not break that rest down. What it does say: the fit errors
// hold three small systematic effects (7, 10 and 5e-28, together 0.13e-26), and the tilt from the
// mercury pulse acts as an additional random error; the formula also uses one average visibility
// and count. The same formula matches the n2EDM paper's Table 1 within 5 % (that table is itself
// counting statistics; its caption gives the frequency error "for one cycle and one chamber", but
// the printed 3.2 uHz is what the count of both chambers together gives), and the 90 % limit 1.8e-26 follows from the published 1.1
// and 0.2 as sqrt(2.71) * their quadrature sum.
//
// What the simple model leaves out (the page lists these): all systematic effects beyond the fixed
// floor (magnetic field gradients and the motional field grow or shrink with the knobs); visibility
// falling with storage time (0.86 at the start, 0.75 to 0.76 at 180 s) - the knobs are independent
// here; the spread of neutron speeds; the four working points and the fit; two chambers; downtime
// of the source; the 2 s pulses in the counting formula (they do enter the fringe width): with them
// the error is 1.4 % smaller at 180 s and 20 % smaller at 10 s.
//
// Frequencies: the paper's Eq. 1, f_n = |mu_n B0 + d_n E| / (pi hbar), so reversing E against B
// changes f_n by 2 d E / (pi hbar). Fringe: its Eq. 2 with no offset and no phase,
// A = -alpha cos(pi df / dnu), dnu = 1 / (2T + 8 t_pulse / pi).

export const UNIT = 1e-26;                       // e cm; every dipole below is in this unit
export const UNIT_LABEL = '10^-26 e cm';

export const CONTROLS = Object.freeze({
  field: { key: 'ed1', label: 'Electric field', unit: 'kV/cm', min: 1, max: 50, step: 0.1, initial: 11 },
  time: { key: 'ed2', label: 'Precession time', unit: 's', min: 10, max: 1000, step: 1, initial: 180 },
  neutrons: { key: 'ed3', label: 'Neutrons counted per cycle at 180 s', unit: '', min: 100, max: 1e6, step: 1, initial: 11400, integer: true },
  cycles: { key: 'ed3', label: 'Cycles', unit: '', min: 1, max: 1e6, step: 1, initial: 54068, integer: true },
  visibility: { key: 'ed4', label: 'Fringe visibility', unit: '', min: 0, max: 1, step: 0.01, initial: 0.76 },
});

const unusable = (v) => v == null || String(v).trim() === '' || !Number.isFinite(Number(v));

/** Any inputs (or an address's strings) made valid: clamped to the controls' ranges. */
export function normaliseInputs(raw = {}) {
  return Object.fromEntries(Object.entries(CONTROLS).map(([name, c]) => {
    if (unusable(raw[name])) return [name, c.initial];
    const v = Math.min(c.max, Math.max(c.min, Number(raw[name])));
    return [name, c.integer ? Math.round(v) : v];
  }));
}

export function toAddress(inputs) {
  const i = normaliseInputs(inputs);
  return { ed1: String(i.field), ed2: String(i.time), ed3: `${i.neutrons}x${i.cycles}`, ed4: String(i.visibility) };
}

export function fromAddress(keys = {}) {
  const [neutrons, cycles] = String(keys.ed3 ?? '').split('x');
  return normaliseInputs({ field: keys.ed1, time: keys.ed2, neutrons, cycles, visibility: keys.ed4 });
}

const value = (data, key) => data.facts[key].value;

/** The "published case" buttons. n2EDM's cycles are its 500 days at one cycle per T + dead time. */
export function presets(data) {
  const n2Cycles = value(data, 'n2_days') * 86400 / (value(data, 'n2_time') + value(data, 'dead_time'));
  return [
    { id: 'psi-2020', label: 'PSI, 2020 measurement', inputs: normaliseInputs({
      field: value(data, 'psi_field'), time: value(data, 'psi_time'), neutrons: value(data, 'psi_neutrons'),
      cycles: value(data, 'psi_cycles'), visibility: value(data, 'psi_visibility') }) },
    { id: 'n2edm', label: 'n2EDM design, 500 days', inputs: normaliseInputs({
      field: value(data, 'n2_field'), time: value(data, 'n2_time'), neutrons: value(data, 'n2_neutrons'),
      cycles: n2Cycles, visibility: value(data, 'n2_visibility') }) },
  ];
}

/** S(T): proportional to the neutrons still in the chamber after precession time T. */
export function survival(data, timeS) {
  return Math.exp(-timeS / value(data, 'storage_tau_fast')) + Math.exp(-timeS / value(data, 'storage_tau_slow'));
}

/** Neutrons counted in one cycle at the chosen precession time. */
export function counted(data, inputs) {
  return inputs.neutrons * survival(data, inputs.time) / survival(data, value(data, 'psi_time'));
}

/** hbar / (2 alpha E T sqrt(N)) in e cm: hbar in eV s, E in V/cm. null without visibility. */
export function formula(data, { visibility, fieldKVcm, timeS, neutrons }) {
  const denom = 2 * visibility * fieldKVcm * 1000 * timeS * Math.sqrt(neutrons);
  return denom > 0 ? value(data, 'hbar') / denom : null;
}

/** The counting-only error of all cycles, in UNIT. */
export function statistical(data, inputs) {
  const one = formula(data, { visibility: inputs.visibility, fieldKVcm: inputs.field, timeS: inputs.time,
    neutrons: counted(data, inputs) });
  return one === null ? null : one / Math.sqrt(inputs.cycles) / UNIT;
}

/** The 90 % limit a null result would set, from statistical and systematic errors in UNIT. */
export function limit90(data, stat, sys) {
  return stat === null ? null : Math.sqrt(value(data, 'delta_chi2_90')) * Math.hypot(stat, sys);
}

/** Change of the neutron frequency when E is reversed against B, for a dipole d in UNIT: uHz. */
export function frequencyShift(data, dipole, fieldKVcm) {
  return 2 * dipole * UNIT * fieldKVcm * 1000 / (Math.PI * value(data, 'hbar')) * 1e6;
}

/** Counting error of the frequency in one cycle, uHz: 1 / (2 pi alpha T sqrt(N)). */
export function frequencyError(data, inputs) {
  const denom = 2 * Math.PI * inputs.visibility * inputs.time * Math.sqrt(counted(data, inputs));
  return denom > 0 ? 1e6 / denom : null;
}

export const days = (data, inputs) => inputs.cycles * (inputs.time + value(data, 'dead_time')) / 86400;

/** Factor on the statistical error when one knob is doubled (the clamps do not apply). */
export function gains(data, inputs) {
  const s = (i) => formula(data, { visibility: i.visibility, fieldKVcm: i.field, timeS: i.time,
    neutrons: counted(data, i) }) / Math.sqrt(i.cycles);
  const i = { ...inputs, visibility: inputs.visibility || 1 };
  const twice = (name) => s({ ...i, [name]: 2 * i[name] }) / s(i);
  return { field: twice('field'), visibility: twice('visibility'), neutrons: twice('neutrons'),
    cycles: twice('cycles'), time: twice('time'), timeWithoutLosses: 0.5 };
}

/** The precession time (within the knob's range) with the smallest error for a given number of days. */
export function bestStorageTime(data) {
  const { min, max } = CONTROLS.time;
  const cost = (t) => Math.sqrt(t + value(data, 'dead_time')) / (t * Math.sqrt(survival(data, t)));
  let best = min;
  for (let t = min + 1; t <= max; t += 1) if (cost(t) < cost(best)) best = t;
  return best;
}

/** Everything the page shows. Dipoles in UNIT; null where there is no visibility. */
export function results(data, rawInputs) {
  const inputs = normaliseInputs(rawInputs);
  const stat = statistical(data, inputs);
  const sys = value(data, 'psi_sys');
  const total = stat === null ? null : Math.hypot(stat, sys);
  const limit = limit90(data, stat, sys);
  const comparisons = [
    ['ill2006_limit', 'Sussex-RAL-ILL, 2006'], ['ill2015_limit', 'Sussex-RAL-ILL, 2015 re-analysis'],
    ['psi_limit', 'PSI, 2020'],
  ].map(([key, label]) => ({ id: key, label, limit: value(data, key),
    ratio: limit === null ? null : limit / value(data, key) }));
  const shift = (d) => (d === null ? null : frequencyShift(data, d, inputs.field));
  return {
    inputs, counted: counted(data, inputs), totalCounted: counted(data, inputs) * inputs.cycles,
    days: days(data, inputs), stat, sys, total, limit,
    frequencyError: frequencyError(data, inputs),
    halfWidth: halfWidth(data, inputs.time),
    comparisons,
    goal: { id: 'n2_sigma_final', label: 'n2EDM goal (1σ sensitivity)', sigma: value(data, 'n2_sigma_final') },
    shifts: { yours: shift(limit), ...Object.fromEntries(comparisons.map((c) => [c.id, shift(c.limit)])) },
  };
}

/** The fringe's half-width dnu in mHz (the paper's "resonance linewidth"). */
export function halfWidth(data, timeS) {
  return 1000 / (2 * timeS + 8 * value(data, 'psi_pulse_time') / Math.PI);
}

/** Asymmetry at frequency offset df (mHz) from resonance. */
export function asymmetry(data, inputs, df) {
  return -inputs.visibility * Math.cos(Math.PI * df / halfWidth(data, inputs.time));
}

/**
 * The curve over `span` mHz either side of resonance: 8 (fixed, so that a longer T narrows it), and
 * wider only below about 35 s, where the working points would lie outside. The axis shows the span.
 */
export function fringe(data, inputs, span = Math.max(8, 0.6 * halfWidth(data, inputs.time)), steps = 400) {
  const curve = Array.from({ length: steps + 1 }, (_, i) => {
    const df = -span + 2 * span * i / steps;
    return { df, a: asymmetry(data, inputs, df) };
  });
  const dnu = halfWidth(data, inputs.time);
  return { halfWidth: dnu, span, curve, working: [-0.55, -0.45, 0.45, 0.55].map((x) => x * dnu) };
}

// mulberry32: a small seeded generator, so that an address redraws the same made-up points.
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** MADE-UP cycles at the four working points: one asymmetry each with its counting scatter. */
export function scatter(data, inputs, perPoint = 8, seed = 1) {
  const n = counted(data, inputs);
  const next = random(seed);
  const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return fringe(data, inputs, undefined, 1).working.flatMap((df) => {
    const a = asymmetry(data, inputs, df);
    const sigma = n >= 1 ? Math.sqrt((1 - a * a) / n) : 1;
    return Array.from({ length: perPoint }, () => ({ df, a: Math.min(1, Math.max(-1, a + sigma * normal())), sigma }));
  });
}

/** The knob settings beyond what a source says has been run, and where the formula fails. */
export function warnings(data, inputs) {
  const out = [];
  const add = (id, text) => out.push({ id, text });
  if (inputs.field > value(data, 'field_tested')) add('field', `Above ${value(data, 'field_tested')} kV/cm, the highest field tested in the PSI apparatus.`);
  if (inputs.visibility > value(data, 'visibility_initial')) add('visibility', `Above ${value(data, 'visibility_initial')}, the polarisation PSI measured before any storage.`);
  if (inputs.visibility === 0) add('nothing', 'With no visibility there is no fringe and no measurement.');
  if (inputs.visibility > 0 && inputs.visibility * Math.sqrt(counted(data, inputs) * inputs.cycles) < 5) {
    add('faint', 'The fringe is lost in the counting scatter of all cycles together: the error formula no longer holds.');
  }
  if (inputs.time < 25) add('short', 'Below 25 s the 2 s pulses are no longer short: the formula overstates the error by 10 to 25 %.');
  if (inputs.time > 800) add('time', 'Beyond 800 s the storage fit is extrapolated past the plotted curve.');
  if (inputs.neutrons > value(data, 'n2_neutrons')) add('neutrons', `More than the ${value(data, 'n2_neutrons').toLocaleString('en-US')} per cycle that the n2EDM design expects.`);
  if (counted(data, inputs) < 10) add('counts', 'Fewer than ten neutrons survive each cycle: the error formula no longer holds.');
  return out;
}

/** The formula against each published number: {id, computed, published, unit, fact} (fact: its key). */
export function publishedChecks(data) {
  const [psi, n2] = presets(data).map((p) => p.inputs);
  const nedm = { field: value(data, 'nedm16_field'), time: value(data, 'nedm16_time'),
    neutrons: value(data, 'nedm16_neutrons'), visibility: value(data, 'nedm16_visibility') };
  const perDay = (i) => statistical(data, { ...i, cycles: 86400 / (i.time + value(data, 'dead_time')) });
  const row = (id, computed, published, unit) => ({ id, computed, published: value(data, published), unit, fact: published });
  return [
    row('psi-statistical', statistical(data, psi), 'psi_stat', UNIT_LABEL),
    row('psi-limit', limit90(data, value(data, 'psi_stat'), value(data, 'psi_sys')), 'psi_limit', UNIT_LABEL),
    row('psi-linewidth', halfWidth(data, psi.time), 'psi_linewidth', 'mHz'),
    row('n2edm-per-day', perDay(n2), 'n2_sigma_day', UNIT_LABEL),
    row('n2edm-final', statistical(data, n2), 'n2_sigma_final', UNIT_LABEL),
    row('n2edm-frequency', frequencyError(data, n2), 'n2_sigma_frequency', 'uHz'),
    row('nedm2016-per-day', perDay({ ...nedm }), 'nedm16_sigma_day', UNIT_LABEL),
    row('nedm2016-frequency', frequencyError(data, nedm), 'nedm16_sigma_frequency', 'uHz'),
  ];
}

/**
 * The part of the published-to-formula factor that the papers account for, and the rest; `fitRatio`
 * and `fitRest` are the same against the midpoint of the two analyses' own fit errors, before rounding.
 */
export function psiGap(data) {
  const ratio = value(data, 'psi_stat') / statistical(data, presets(data)[0].inputs);
  const zeroField = Math.sqrt(1 + value(data, 'psi_zero_field_cycles') / value(data, 'psi_field_cycles'));
  const workingPoints = 1 / (1 - value(data, 'working_point_loss') / 100);
  const known = zeroField * workingPoints;
  const fitRatio = ratio * (value(data, 'psi_fit_error_1') + value(data, 'psi_fit_error_2')) / 2 / value(data, 'psi_stat');
  return { ratio, zeroField, workingPoints, rest: ratio / known, fitRatio, fitRest: fitRatio / known };
}

/** "Download the numbers": inputs, outputs and every published value, as plain objects. */
export function downloadRows(data, rawInputs) {
  const r = results(data, rawInputs);
  const g = gains(data, r.inputs);
  const cited = (fact) => ({
    source: fact.sources.join(' '), paper: fact.sources.map((id) => data.references[id]).join('; '),
    quote: fact.quote, locator: fact.locator,
  });
  const row = (kind, name, v, unit = '') => ({ kind, name, value: v ?? 'none', unit, source: '', paper: '', quote: '', locator: '' });
  const rows = Object.entries(CONTROLS).map(([name, c]) => row('input', c.label, r.inputs[name], c.unit));
  rows.push(
    row('output', 'Neutrons counted per cycle at this precession time', r.counted),
    row('output', 'Neutrons counted in all cycles', r.totalCounted),
    row('output', 'Days of non-stop running', r.days, 'days'),
    row('output', 'Fringe half-width', r.halfWidth, 'mHz'),
    row('output', 'Frequency error of one cycle', r.frequencyError, 'uHz'),
    row('output', 'Statistical error, counting only', r.stat, UNIT_LABEL),
    row('output', 'Systematic floor, held fixed', r.sys, UNIT_LABEL),
    row('output', 'Total error', r.total, UNIT_LABEL),
    row('output', '90% limit a null result would set', r.limit, UNIT_LABEL),
    row('output', 'Frequency shift on reversing E, dipole at your limit', r.shifts.yours, 'uHz'),
    ...r.comparisons.map((c) => row('output', `Frequency shift on reversing E, dipole at the limit of ${c.label}`, r.shifts[c.id], 'uHz')),
    ...r.comparisons.map((c) => row('output', `Your 90% limit divided by the limit of ${c.label}`, c.ratio)),
    row('output', 'Factor on the statistical error when E is doubled', g.field),
    row('output', 'Factor when T is doubled, with storage losses', g.time),
    row('output', 'Factor when T is doubled, if no neutrons were lost', g.timeWithoutLosses),
    row('output', 'Factor when the neutrons or the cycles are doubled', g.neutrons),
    row('output', 'Factor when the visibility is doubled', g.visibility),
    row('output', 'Best precession time for a given number of days', bestStorageTime(data), 's'),
    // The source columns of a check are those of the published number it is held against.
    ...publishedChecks(data).map((c) => ({ ...row('check', `Formula for ${c.id} (published ${c.published})`, c.computed, c.unit), ...cited(data.facts[c.fact]) })),
  );
  for (const [key, fact] of Object.entries(data.facts)) {
    rows.push({
      kind: 'published', name: key, value: fact.value, unit: fact.unit, ...cited(fact),
    });
  }
  return rows;
}
