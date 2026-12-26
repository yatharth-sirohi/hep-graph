// CP violation or mass ordering: electron-neutrino and antineutrino counts in T2K and NOvA.
// Pure functions of data/atlas/models/cp-counts.json and the visitor's inputs; no DOM.
//
// DESIGN NOTE (stage 1; the page is stage 2, at /atlas/view/cp-counts, amendment A61).
//
// Controls (CONTROLS below; inputs object of the same names):
//   cp1 delta        CP phase delta_CP, degrees, -180 to 180, default -90.
//   cp2 ordering     mass ordering, 'no' (normal) or 'io' (inverted), default 'no'.
//   cp3 sin2Theta23  sin^2 theta23, no unit, 0.35 to 0.65, default 0.561 (T2K's best fit).
//   cp4 exposure     protons on target as a multiple of each experiment's published exposure in
//                    each beam mode, 0 to 8 (8 x 13.6e20 = 109e20), default 1. Show the protons
//                    on target beside it.
//   cp5 density      rock density, g/cm^3, 0 to 5, default empty (null): each paper's own value
//                    (T2K 2.6, NOvA 2.84). 0 switches the matter effect off.
// sin^2 theta13 is not a control (five address keys, and reactors fix it far better than these
// beams do); each experiment keeps the value its paper uses.
//
// The page draws, side by side for T2K and NOvA, in the plane (nu_e count, anti-nu_e count):
// one ellipse per mass ordering (ellipse(), delta running through 360 degrees), the visitor's
// point on its ordering, marks at delta = -90, 0, 90, 180, the observed counts with bars of
// +- sqrt(N), and the published prediction. A table is the text alternative (referencePhases()).
// The observed counts belong to the published exposure: at any other exposure the page must hide
// them or say so, never set them against the scaled prediction. publishedComparison() gives the
// list "model against T2K's Table 9".
// It says in words the exposure needed to tell the point from CP conservation and from the other
// ordering (separation()); null means "no exposure up to 1000 times the published one".
// presets() gives the "published case" buttons.
//
// Illustrative, and the page must show a badge saying so: "One energy per experiment (T2K 0.6,
// NOvA 1.8 GeV), scaled to the experiment's own prediction. Not a simulation of its spectrum."
//
// Scale. For each experiment and beam mode, N = x * (B + S_r P_r/P_r0 + S_w P_w/P_w0):
// x the exposure multiple, B the events that do not follow the appearance probability, S_r and
// S_w the right-sign and wrong-sign appearance events at a reference point, P the probability for
// that mode (P_r) and for the other (P_w), P0 at the reference point.
//   T2K: reference delta = 0, normal ordering. S_r + S_w = (2023 paper, Table 9, at phase 0) - B;
//   B and the right/wrong split come from the 2021 paper's Table V, B scaled by protons on target.
//   That table was computed at delta = -1.601 rad (its Table III), so its right-sign and
//   wrong-sign events are first carried to phase 0 with the ratio of probabilities.
//   NOvA: reference its normal-ordering, upper-octant best fit; B, S_r, S_w from its Table II.
//
// How far the published case is from the papers' own numbers.
//   T2K Table 9 at delta = -90, 90, 180 (0 is the input): the model is within 1.0 event in
//   neutrino mode and 0.6 in antineutrino mode (at -90: 97.39 against 96.55, 16.61 against 16.56;
//   the largest antineutrino gap is at 180: 19.01 against 18.49).
//   The default point, delta -90 and sin^2 theta23 0.561, is that -90 case.
//   NOvA at its best fit is 85.8 and 33.2 by construction; that is an input, not a test. Its other
//   three best fits (Table III) are predictions: see the Node tests.
//   Reasons for the difference: one energy instead of a spectrum and selection; a formula that is
//   first order in the matter effect; T2K's background composition taken from the 2021 analysis
//   (its 2023 paper prints totals only); background held fixed.
//
// Where the simple model stops. Against an exact three-flavour calculation in constant density,
// the formula below is within 2 % (T2K) and 3 % (NOvA) at the papers' densities, and within 3 %
// and 4 % at 5 g/cm^3, over the whole range of the other controls (a Node test does that calculation). The counts are less certain
// than that away from the published points, because one energy stands for the spectrum.
// NOvA prints a different dm2_32 for each octant, so its counts step slightly at sin^2 theta23 = 0.5.
//
// What the simple model leaves out (the page lists these): the energy spectrum and its shape
// (which carries cos delta information); detection efficiency; systematic uncertainties (T2K
// quotes 4.7 % and 5.9 % for these two samples, 2023 paper, Table 10); the small oscillation of the beam's own nu_e and of
// other backgrounds; T2K's 1-ring-plus-decay-electron sample; NOvA's bins in purity and energy;
// fitting theta23 and dm2 together with delta (separation() holds them fixed, so it is
// optimistic); the disappearance data that constrain theta23.
//
// Appearance probability: three flavours, constant density, first order in the matter effect, as
// printed in T2K, arXiv:2303.03222, Eq. 1 (from its ref. [21]); antineutrinos flip the sign of
// delta and of A. With n_e = density * <Z/A> / atomic mass unit:
//   A = 2 sqrt2 G_F n_e E / dm2_31,  alpha = dm2_21 / dm2_31,  D = dm2_31 L / 4E.

export const EXPERIMENTS = Object.freeze(['t2k', 'nova']);
export const EXPERIMENT_NAMES = Object.freeze({ t2k: 'T2K', nova: 'NOvA' });
export const MODES = Object.freeze(['nu', 'antinu']);
export const ORDERINGS = Object.freeze(['no', 'io']);
export const PHASES = Object.freeze([-90, 0, 90, 180]);

export const CONTROLS = Object.freeze({
  delta: { key: 'cp1', label: 'CP phase', unit: 'degrees', min: -180, max: 180, step: 1, initial: -90 },
  ordering: { key: 'cp2', label: 'Mass ordering', unit: '', values: ORDERINGS, initial: 'no' },
  sin2Theta23: { key: 'cp3', label: 'sin² θ23', unit: '', min: 0.35, max: 0.65, step: 0.001, initial: 0.561 },
  exposure: { key: 'cp4', label: 'Exposure, times the published one', unit: '×', min: 0, max: 8, step: 0.1, initial: 1 },
  density: { key: 'cp5', label: 'Rock density', unit: 'g/cm³', min: 0, max: 5, step: 0.01, initial: null },
});

const unusable = (v) => v == null || String(v).trim() === '' || !Number.isFinite(Number(v));

/** Any inputs (or an address's strings) made valid: clamped to the controls' ranges. */
export function normaliseInputs(raw = {}) {
  const out = {};
  for (const [name, c] of Object.entries(CONTROLS)) {
    const v = raw[name];
    if (c.values) out[name] = c.values.includes(v) ? v : c.initial;
    else out[name] = unusable(v) ? c.initial : Math.min(c.max, Math.max(c.min, Number(v)));
  }
  return out;
}

const value = (data, key) => data.facts[key].value;

/** The matter parameter A (dimensionless) for neutrinos; antineutrinos take -A. */
export function matterParameter(data, energyGeV, densityGcm3, dm31) {
  const gf = value(data, 'fermi_constant');                       // GeV^-2
  const hbarc = value(data, 'hbar_c') * 1e-18;                    // GeV m
  const grams = value(data, 'atomic_mass_unit') * 1e3;
  const electronsPerM3 = densityGcm3 * value(data, 'rock_z_over_a') / grams * 1e6;
  const potential = Math.SQRT2 * gf * electronsPerM3 * hbarc ** 3 * 1e9; // eV
  return 2 * potential * energyGeV * 1e9 / dm31;
}

/** P(nu_mu -> nu_e), or the antineutrino one with `anti`. dm in eV^2, baseline km, energy GeV. */
export function appearance(data, { anti = false, baselineKm, energyGeV, density, sin2Theta23,
  sin2Theta13, sin2Theta12, dm21, dm31, deltaDeg }) {
  const hbarcEvM = value(data, 'hbar_c') * 1e-9;                   // eV m
  const sign = anti ? -1 : 1;
  const A = sign * matterParameter(data, energyGeV, density, dm31);
  const delta = sign * deltaDeg * Math.PI / 180;
  const D31 = dm31 * (baselineKm * 1000 / hbarcEvM) / (4 * energyGeV * 1e9);
  const alpha = dm21 / dm31;
  const s22 = (s) => 4 * s * (1 - s);                             // sin^2 2theta from sin^2 theta
  const J0 = Math.sqrt(s22(sin2Theta12) * s22(sin2Theta13) * s22(sin2Theta23) * (1 - sin2Theta13));
  const X = A === 0 ? D31 : Math.sin(A * D31) / A;                // the A -> 0 limit
  const Y = Math.sin((1 - A) * D31) / (1 - A);
  return sin2Theta23 * s22(sin2Theta13) * Y ** 2
    + alpha * J0 * X * Y * (Math.cos(delta) * Math.cos(D31) - Math.sin(delta) * Math.sin(D31))
    + alpha ** 2 * (1 - sin2Theta23) * s22(sin2Theta12) * X ** 2;
}

// Each paper's own splittings (and theta13) for the chosen ordering; NOvA's also go with the octant.
function mixing(data, x, ordering, sin2Theta23) {
  const dm21 = value(data, `${x}_dm2_21`) * 1e-5;
  let dm31;
  if (x === 't2k') {
    dm31 = ordering === 'no' ? value(data, 't2k_dm2_32_no') * 1e-3 + dm21 : -value(data, 't2k_dm2_31_io_abs') * 1e-3;
  } else {
    dm31 = value(data, `nova_${ordering}_${sin2Theta23 < 0.5 ? 'lo' : 'uo'}_dm2_32`) * 1e-3 + dm21;
  }
  const theta13 = x === 't2k' ? value(data, 't2k_sin2_theta13') * 1e-2 : value(data, 'nova_sin2_theta13');
  return { dm21, dm31, sin2Theta13: theta13, sin2Theta12: value(data, `${x}_sin2_theta12`) };
}

/** The probability of each beam mode at the experiment's one energy. */
export function probabilities(data, x, inputs) {
  const p = {
    ...mixing(data, x, inputs.ordering, inputs.sin2Theta23),
    baselineKm: value(data, `${x}_baseline`),
    energyGeV: value(data, `${x}_energy`),
    density: inputs.density ?? value(data, `${x}_density`),
    sin2Theta23: inputs.sin2Theta23,
    deltaDeg: inputs.delta,
  };
  return { nu: appearance(data, p), antinu: appearance(data, { ...p, anti: true }) };
}

/** The point the experiment's prediction is scaled at. */
export function referenceInputs(data, x) {
  if (x === 't2k') return { delta: 0, ordering: 'no', sin2Theta23: value(data, 't2k_sin2_theta23'), exposure: 1, density: null };
  return fitInputs(data, 'no_uo');
}

/** One of NOvA's four best fits (Table III) as inputs. */
export function fitInputs(data, fit) {
  return {
    delta: wrapDegrees(value(data, `nova_${fit}_delta_over_pi`) * 180), ordering: fit.slice(0, 2),
    sin2Theta23: value(data, `nova_${fit}_sin2_theta23`), exposure: 1, density: null,
  };
}

const wrapDegrees = (d) => (d > 180 ? d - 360 : d);

/** The "published case" buttons. */
export function presets(data) {
  return [
    { id: 't2k', label: 'T2K, 2023: phase −90°', inputs: normaliseInputs({}) },
    { id: 'nova', label: 'NOvA, 2022 best fit', inputs: fitInputs(data, 'no_uo') },
  ];
}

// The probabilities at the point where T2K's 2021 Table V was computed (its Table III).
function table2021Probabilities(data) {
  const at = (name) => value(data, `t2k_2021_${name}`);
  const dm21 = at('dm2_21') * 1e-5;
  const p = {
    baselineKm: value(data, 't2k_baseline'), energyGeV: value(data, 't2k_energy'), density: value(data, 't2k_density'),
    sin2Theta23: at('sin2_theta23'), sin2Theta13: at('sin2_theta13'), sin2Theta12: at('sin2_theta12'),
    dm21, dm31: at('dm2_32') * 1e-3 + dm21, deltaDeg: at('delta') * 180 / Math.PI,
  };
  return { nu: appearance(data, p), antinu: appearance(data, { ...p, anti: true }) };
}

/** {background, right, wrong} events of one mode at the reference point and published exposure. */
export function components(data, x, mode) {
  if (x === 'nova') {
    const wrong = value(data, `nova_wrong_sign_${mode}`);
    return { background: value(data, `nova_background_${mode}`) - wrong, right: value(data, `nova_signal_${mode}`), wrong };
  }
  const part = (name) => value(data, `t2k_${mode}_${name}`);
  const scale = value(data, `t2k_pot_${mode}`) / value(data, `t2k_pot_2021_${mode}`);
  const background = (part('numu_cc') + part('nue_cc') + part('nc')) * scale;
  const signal = value(data, `t2k_predicted_${mode}_0`) - background;
  // The 2021 table's appearance events, carried from its own oscillation point to phase 0.
  const now = probabilities(data, x, referenceInputs(data, x));
  const then = table2021Probabilities(data);
  const nu = part('mu_to_e') * now.nu / then.nu;
  const antinu = part('mubar_to_ebar') * now.antinu / then.antinu;
  const [r, w] = mode === 'nu' ? [nu, antinu] : [antinu, nu];
  return { background, right: signal * r / (r + w), wrong: signal * w / (r + w) };
}

/** Expected counts {nu, antinu} of experiment `x` for the inputs. */
export function counts(data, x, inputs) {
  const p = probabilities(data, x, inputs);
  const p0 = probabilities(data, x, referenceInputs(data, x));
  const out = {};
  for (const mode of MODES) {
    const other = mode === 'nu' ? 'antinu' : 'nu';
    const c = components(data, x, mode);
    out[mode] = inputs.exposure * (c.background + c.right * p[mode] / p0[mode] + c.wrong * p[other] / p0[other]);
  }
  return out;
}

/** The observed counts, as published, with their counting errors. */
export function observation(data, x) {
  const out = {};
  for (const mode of MODES) {
    const n = value(data, `${x}_observed_${mode}`);
    out[mode] = { n, error: Math.sqrt(n) };
  }
  return out;
}

/** (observed - expected) / sqrt(expected) per mode, at the published exposure. */
export function pulls(data, x, inputs) {
  const expected = counts(data, x, { ...inputs, exposure: 1 });
  return Object.fromEntries(MODES.map((mode) =>
    [mode, (value(data, `${x}_observed_${mode}`) - expected[mode]) / Math.sqrt(expected[mode])]));
}

/** The closed curve of one ordering: [{delta, nu, antinu}] as delta goes round. */
export function ellipse(data, x, inputs, ordering, steps = 72) {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const delta = -180 + 360 * i / steps;
    return { delta, ...counts(data, x, { ...inputs, ordering, delta }) };
  });
}

/** The visitor's other settings at delta = -90, 0, 90, 180. */
export function referencePhases(data, x, inputs) {
  return PHASES.map((delta) => {
    const at = { ...inputs, delta };
    return { delta, probability: probabilities(data, x, at), counts: counts(data, x, at) };
  });
}

const PHASE_KEYS = Object.freeze({ '-90': 'm90', 0: '0', 90: 'p90', 180: '180' });

/** T2K's Table 9 against the model: [{delta, mode, model, published, difference}]; phase 0 sets the scale. */
export function publishedComparison(data) {
  return referencePhases(data, 't2k', referenceInputs(data, 't2k')).flatMap((at) => MODES.map((mode) => {
    const published = value(data, `t2k_predicted_${mode}_${PHASE_KEYS[at.delta]}`);
    return { delta: at.delta, mode, model: at.counts[mode], published, difference: at.counts[mode] - published };
  }));
}

// Counting-only chi-squared of expecting `a` when `b` is the hypothesis, at the published exposure.
const chi2 = (a, b) => MODES.reduce((sum, m) => sum + (a[m] - b[m]) ** 2 / b[m], 0);

/** The other ordering's smallest chi-squared over its own phase (0 where the ellipse passes through). */
function nearestPhase(data, x, point, at) {
  const f = (delta) => chi2(point, counts(data, x, { ...at, delta }));
  let best = -180;
  let low = f(best);
  for (let d = -178; d <= 180; d += 2) if (f(d) < low) { best = d; low = f(d); }
  let [a, b] = [best - 2, best + 2];
  for (let i = 0; i < 60; i += 1) {                               // ternary search round the best
    const [m, n] = [a + (b - a) / 3, b - (b - a) / 3];
    if (f(m) < f(n)) b = n; else a = m;
  }
  return Math.min(low, f((a + b) / 2));
}

export const SIGMAS = 3;
export const MAX_EXPOSURE_NEEDED = 1000;
// chi2 below this is a degeneracy (the search's own noise).
const needed = (x2) => (x2 > SIGMAS ** 2 / MAX_EXPOSURE_NEEDED ? SIGMAS ** 2 / x2 : null);

/** How many times the published exposure separates the visitor's point, by SIGMAS standard
 * deviations of counting statistics alone, from CP conservation (delta 0 or 180, either
 * ordering) and from the other ordering (any delta). theta23 and density are held. For 't2k',
 * 'nova' and 'both'; null: not within MAX_EXPOSURE_NEEDED. Independent of inputs.exposure. */
export function separation(data, inputs) {
  const one = { ...inputs, exposure: 1 };
  const other = inputs.ordering === 'no' ? 'io' : 'no';
  const hypotheses = ORDERINGS.flatMap((ordering) => [0, 180].map((delta) => ({ ...one, ordering, delta })));
  const cp = {};
  const ordering = {};
  const perHypothesis = hypotheses.map(() => 0);
  let orderingSum = 0;
  for (const x of EXPERIMENTS) {
    const point = counts(data, x, one);
    const each = hypotheses.map((h) => chi2(point, counts(data, x, h)));
    each.forEach((v, i) => { perHypothesis[i] += v; });
    cp[x] = needed(Math.min(...each));
    ordering[x] = needed(nearestPhase(data, x, point, { ...one, ordering: other }));
  }
  cp.both = needed(Math.min(...perHypothesis));
  // Both experiments share one phase: search it jointly.
  const points = EXPERIMENTS.map((x) => counts(data, x, one));
  const joint = (delta) => EXPERIMENTS.reduce((sum, x, i) =>
    sum + chi2(points[i], counts(data, x, { ...one, ordering: other, delta })), 0);
  let best = -180;
  orderingSum = joint(best);
  for (let d = -179.5; d <= 180; d += 0.5) {
    const v = joint(d);
    if (v < orderingSum) { best = d; orderingSum = v; }
  }
  ordering.both = needed(orderingSum);
  return { sigmas: SIGMAS, cp, ordering };
}

/** "Download the numbers": inputs, outputs and every published value, as plain objects. */
export function downloadRows(data, rawInputs) {
  const inputs = normaliseInputs(rawInputs);
  const row = (kind, name, v, unit = '') => ({ kind, name, value: v, unit, source: '', paper: '', quote: '', locator: '' });
  const rows = Object.entries(CONTROLS).map(([name, c]) =>
    row('input', c.label, inputs[name] ?? 'each paper’s own', c.unit === '×' ? '× published' : c.unit));
  for (const x of EXPERIMENTS) {
    const n = EXPERIMENT_NAMES[x];
    for (const mode of MODES) rows.push(row('input', `${n} protons on target, ${mode}`, inputs.exposure * value(data, `${x}_pot_${mode}`), '10^20'));
    const p = probabilities(data, x, inputs);
    const c = counts(data, x, inputs);
    for (const mode of MODES) {
      rows.push(row('output', `${n} probability, ${mode}`, p[mode]));
      rows.push(row('output', `${n} expected events, ${mode}`, c[mode], 'events'));
    }
    for (const at of referencePhases(data, x, inputs)) {
      for (const mode of MODES) {
        rows.push(row('output', `${n} probability at phase ${at.delta}, ${mode}`, at.probability[mode]));
        rows.push(row('output', `${n} expected events at phase ${at.delta}, ${mode}`, at.counts[mode], 'events'));
      }
    }
  }
  for (const at of publishedComparison(data)) {
    rows.push(row('output', `Published case, T2K Table 9 at phase ${at.delta}, ${at.mode}: model minus paper`, Number(at.difference.toFixed(6)), 'events'));
  }
  const s = separation(data, inputs);
  const conserving = [0, 180, -180].includes(inputs.delta);
  for (const [what, label] of [['cp', 'CP conservation'], ['ordering', 'the other ordering']]) {
    for (const [x, factor] of Object.entries(s[what])) {
      rows.push(row('output', `Exposure to separate from ${label} at ${s.sigmas} sigma, ${EXPERIMENT_NAMES[x] ?? 'both'}`,
        what === 'cp' && conserving ? 'none: this point conserves CP' : factor ?? `more than ${MAX_EXPOSURE_NEEDED}`, '× published'));
    }
  }
  for (const [key, fact] of Object.entries(data.facts)) {
    rows.push({
      kind: 'published', name: key, value: fact.value, unit: fact.unit,
      source: fact.sources.join(' '), paper: fact.sources.map((id) => data.references[id]).join('; '),
      quote: fact.quote, locator: fact.locator,
    });
  }
  return rows;
}
