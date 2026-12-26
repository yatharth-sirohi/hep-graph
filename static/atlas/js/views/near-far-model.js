// "Measure theta-13 with a near and a far detector": all the physics, no DOM.
// Every constant and published number comes from the bundle models/near-far.json (arXiv:1203.1669
// and the papers cited there); this file holds only formulae and the ranges of the controls.
//
// DESIGN NOTE (stage 2, the page, reads this)
//
// Controls (name, unit, range, default; DEFAULTS(data) gives the published case):
//   s2    sin^2 2theta13, none, 0 to 0.2 step 0.001, 0.092
//   dm2   mass splitting |dm2_31| (the paper's name for it), 10^-3 eV^2, 1 to 4 step 0.01, 2.32
//   days  days of data, d, 1 to 3000 step 1, 55
//   flux  uncertainty of the reactor flux, common to all detectors, %, 0 to 5 step 0.1, 3
//         (Table III's correlated value; the flux normalization is constrained to it)
//   det   detector-to-detector uncertainty, %, 0 to 2 step 0.05, 0.2
//   near  near detectors on or off, default on
// Address keys: nf1..nf5 are the five numbers in this order, nf6=0 switches the near detectors off.
//
// Two modes, and the page must say which it is in (evaluate().mode):
//   'data'        days = 55: the fit uses the counts of Table II. s2 is the value being tested
//                 (a marker on the chi-squared curve and a predicted ratio); it moves no data.
//   'projection'  any other days: no data exist. Counts are made from the prediction at (s2, dm2),
//                 scaled by days/55, and the curve shows how well s2 would be measured. The page
//                 labels it "projection from the 2012 rates", not data.
//
// What to draw: the far/near ratio, measured and predicted (with near off: far measured over
// expected, with the flux uncertainty on it); chi^2 - chi^2_min against s2 with the interval at 1
// and the marker at s2; the error on s2 against days, split into statistical and systematic
// (errorAgainstDays); optionally the survival probability against distance with the six detectors.
// The table alternative: the six detectors' candidates, background, expected, predicted.
//
// Illustrative, to be said on screen ("rate only, average energy"):
//   - one survival probability averaged over the antineutrino spectrum stands for the energy
//     spectrum; the spectrum is Mueller et al.'s for 2-8 MeV (extrapolated down to the 1.806 MeV
//     threshold), with the fission fractions of Daya Bay's later 217-day sample;
//   - each reactor pair is one distance per hall (Table I), both cores of equal power, and the
//     power is taken as constant: the flux-weighted distances are then 493, 557 and 1634 m where
//     the paper prints 470, 576 and 1648 m;
//   - with near off the fit's central value is not independent: Table II's predictions were already
//     normalized with all six detectors (centralIndependent = false). Show the width, not the value.
// What the page will meet at the ends: below dm2 about 1.2 the best s2 lies above the slider's 0.2
// (evaluate then draws the curve to a larger s2); in a short projection the
// interval is wider than the slider (the fit allows s2 below 0 so the width stays meaningful); at
// flux 0 the error with near detectors is smaller than at 3% (0.013 against 0.017), because Table
// II's normalized prediction then counts as information: the flux cancels only from about 1% up.
// With near off at 55 days the error is 0.039, 2.2 times the 0.017 with them; its systematic part
// is 0.037 against 0.005, and at 1000 days the totals are 6 times apart. Say it that way.
// Systematic and statistical parts with near detectors are equal at about 600 days.
//
// Projections keep the background rates, their uncertainties and the 0.2% and 0.8% as they were in
// 2012, and six detectors. A longer run in fact measures its backgrounds better and Daya Bay added
// two detectors and the energy spectrum, so the floor at long exposure is that of the 2012 analysis,
// not what the experiment reached. The page must say so beside the long projections.
//
// Left out: the energy spectrum and its shape information, background correlations between halls,
// the uncertainty of dm2 and theta12, the detector response, the reactors' time history.
//
// How far the published case is from the paper, and why: best s2 = 0.093 against 0.092, statistical
// error 0.0164 against 0.016, systematic 0.0053 against 0.005, chi^2 = 3.9 against 4.26 for 4 degrees
// of freedom, far/near 0.941 against 0.940, no oscillation excluded by 5.3 sigma (paper 5.2). The main
// known cause is the constant, equal reactor power: Ling Ao cores were off for part of the run (the
// paper's Fig. 3), and lowering one pair's power by a fifth here moves s2 by 0.001 to 0.002 and chi^2 by
// 0.1 to 0.2. The fission fractions matter less (under 0.0005). The far/near ratio needs no distance
// but the weights of the two near halls: chosen, as in the paper, so that the reactors cancel. What is
// left of one core's uncertainty is then 4% (the paper finds 5%).
// The paper's fit leaves the normalization free; a 3% flux uncertainty here changes s2 by less
// than 0.0003, which is the point of the near detectors.

export const RANGE = Object.freeze({
  s2: { min: 0, max: 0.2, step: 0.001 }, dm2: { min: 1, max: 4, step: 0.01 },
  days: { min: 1, max: 3000, step: 1 }, flux: { min: 0, max: 5, step: 0.1 },
  det: { min: 0, max: 2, step: 0.05 },
});

const HALLS = ['EH1', 'EH2', 'EH3'];
const ISOTOPES = ['u235', 'u238', 'pu239', 'pu241']; // the order of the fission fractions
const BACKGROUNDS = ['accidentals', 'fast_neutron', 'li_he', 'am_c', 'alpha_n'];
const BINS = 240;

export function DEFAULTS(data) {
  const f = data.facts;
  return {
    s2: f.published_sin2.value, dm2: +(f.dm2_31.value * 1e3).toFixed(4), days: f.published_days.value,
    flux: f.flux_correlated.value, det: f.detector_uncorrelated.value, near: true,
  };
}

// Inputs from anywhere (the address too): a missing or unreadable one is the published value,
// one outside its control's range is put at the end of the range.
export function normalize(data, inputs = {}) {
  const out = DEFAULTS(data);
  for (const [key, { min, max }] of Object.entries(RANGE)) {
    const raw = inputs[key];
    const value = raw === '' || raw === null || raw === undefined ? NaN : Number(raw);
    if (Number.isFinite(value)) out[key] = Math.min(max, Math.max(min, value));
  }
  out.days = Math.round(out.days);
  if (inputs.near !== undefined && inputs.near !== null) out.near = !(inputs.near === false || inputs.near === '0' || inputs.near === 'off');
  return out;
}

// The interaction spectrum: emitted flux (all four fissioning isotopes) times the inverse beta
// decay cross section (facts.ibd_cross_section), sigma proportional to E_e p_e with E_e = E - (M_n - M_p).  Weights sum to 1.
export function spectrumWeights(data, bins = BINS) {
  const f = data.facts;
  const me = f.electron_mass.value, mp = f.proton_mass.value, mn = f.neutron_mass.value;
  const threshold = ((mn + me) ** 2 - mp ** 2) / (2 * mp);
  const step = (f.spectrum_end.value - threshold) / bins;
  const energy = [], weight = [];
  for (let i = 0; i < bins; i += 1) {
    const e = threshold + (i + 0.5) * step;
    const flux = ISOTOPES.reduce((sum, name, k) => sum + f.fission_fractions.values[k]
      * Math.exp(data.spectrum[name].reduce((s, c, p) => s + c.value * e ** p, 0)), 0);
    const positron = e - (mn - mp);
    energy.push(e);
    weight.push(flux * positron * Math.sqrt(Math.max(0, positron ** 2 - me ** 2)));
  }
  const total = weight.reduce((a, b) => a + b, 0);
  return { energy, weight: weight.map(w => w / total), threshold };
}

function solve(matrix, vector) {
  const n = vector.length, a = matrix.map((row, i) => [...row, vector[i]]);
  for (let c = 0; c < n; c += 1) {
    let pivot = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(a[r][c]) > Math.abs(a[pivot][c])) pivot = r;
    [a[c], a[pivot]] = [a[pivot], a[c]];
    for (let r = c + 1; r < n; r += 1) {
      const k = a[r][c] / a[c][c];
      for (let j = c; j <= n; j += 1) a[r][j] -= k * a[c][j];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r -= 1) {
    let v = a[r][n];
    for (let j = r + 1; j < n; j += 1) v -= a[r][j] * x[j];
    x[r] = v / a[r][r];
  }
  return x;
}
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

// The six detectors at the published exposure: signal = candidates less background (the IBD rate
// times the efficiency-corrected live time), and the background with its uncertainty.
export function detectors(data) {
  const t = data.table;
  return data.detectors.map(({ id, hall, near }, d) => {
    const h = HALLS.indexOf(hall);
    const live = t.live_days.values[h] * t.efficiency.values[d];
    // a row has one value per detector, per hall (9Li/8He) or for all six (Am-C)
    const at = list => list.length === 6 ? list[d] : list.length === 3 ? list[h] : list[0];
    const rate = BACKGROUNDS.reduce((s, k) => s + at(t[k].values), 0);
    const error = Math.hypot(...BACKGROUNDS.map(k => at(t[k].errors)));
    const background = rate * live;
    return {
      id, hall, near, live, candidates: t.candidates.values[d], background, backgroundError: error * live,
      signal: t.candidates.values[d] - background, expected: t.prediction.values[d],
    };
  });
}

// The reactor pairs seen from a hall: distance (m) and share of the antineutrinos (1/L^2, equal power).
export function pairs(data, hall) {
  const lengths = data.distances[hall].values;
  const total = lengths.reduce((s, l) => s + 1 / l ** 2, 0);
  return lengths.map(length => ({ length, share: 1 / length ** 2 / total }));
}

export function weightedBaseline(data, hall) {
  return pairs(data, hall).reduce((s, p) => s + p.share * p.length, 0);
}

export function createModel(data) {
  const f = data.facts;
  const spectrum = spectrumWeights(data);
  const list = detectors(data);
  const published = f.published_days.value;
  // Six cores: the two of a pair share its weight, and each has its own flux pull.
  const omega = list.map(d => pairs(data, d.hall).flatMap(p => [p.share / 2, p.share / 2]));

  // <sin^2(k dm2 L / E)> over the spectrum
  const meanSin2 = (length, dm2) => spectrum.energy.reduce((s, e, i) =>
    s + spectrum.weight[i] * Math.sin(f.phase_constant.value * dm2 * length / e) ** 2, 0);

  // For one dm2 (eV^2), the two averaged terms of each hall, weighted over the reactor pairs.
  const cache = new Map();
  function terms(dm2) {
    let hit = cache.get(dm2);
    if (!hit) {
      hit = Object.fromEntries(HALLS.map(hall => {
        const sum = m2 => pairs(data, hall).reduce((s, p) => s + p.share * meanSin2(p.length, m2), 0);
        return [hall, { atm: sum(dm2), sol: sum(f.dm2_21.value) }];
      }));
      if (cache.size > 50) cache.clear();
      cache.set(dm2, hit);
    }
    return hit;
  }

  // Survival probability of the paper's reference [29], averaged over spectrum and reactors.
  function survival(hall, s2, dm2) {
    const { atm, sol } = terms(dm2)[hall];
    const cos4 = ((1 + Math.sqrt(1 - Math.min(1, Math.max(0, s2)))) / 2) ** 2; // cos^4 theta13
    return 1 - s2 * atm - cos4 * f.sin2_2th12.value * sol;
  }

  // chi^2(s2) of the paper's eq. (2).  The pulls enter linearly, so their minimum is exact: each
  // is a term of the covariance V of (signal - prediction), and the free or constrained
  // normalization is one more.  `s` holds the settings in fractions; counts are {signal,
  // background, backgroundError} of the detectors in `used`; scale is days/55.
  function setup(s) {
    const used = list.map((d, i) => i).filter(i => s.near || !list[i].near);
    const k = s.days / published;
    const base = used.map(i => ({
      i, hall: list[i].hall, id: list[i].id, expected: list[i].expected * k,
      background: list[i].background * k, backgroundError: list[i].backgroundError * k,
      signal: list[i].signal * k,
    }));
    if (s.mode === 'projection') {
      for (const row of base) row.signal = row.expected * survival(row.hall, s.truth, s.dm2);
    }
    return base;
  }

  function chi2At(rows, s2, s) {
    const t = rows.map(row => row.expected * survival(row.hall, s2, s.dm2));
    const r = rows.map((row, a) => row.signal - t[a]);
    const reactors = omega[0].map((_, c) => rows.map((row, a) => t[a] * omega[row.i][c] * s.reactor));
    const v = rows.map((row, a) => rows.map((other, b) =>
      reactors.reduce((sum, g) => sum + g[a] * g[b], 0) + (a !== b ? 0
        // M_d + B_d, the statistical variance of eq. (2), then the two pulls of one detector
        : row.signal + row.background + (s.backgrounds ? row.backgroundError ** 2 : 0) + (t[a] * s.det) ** 2)));
    if (s.flux !== Infinity) {
      for (let a = 0; a < rows.length; a += 1) for (let b = 0; b < rows.length; b += 1) v[a][b] += t[a] * t[b] * s.flux ** 2;
      return dot(r, solve(v, r));
    }
    const vr = solve(v, r), vt = solve(v, t);
    return dot(r, vr) - dot(t, vr) ** 2 / dot(t, vt); // free normalization, profiled
  }

  // Best s2 and the interval where chi^2 - chi^2_min <= 1.  s2 may go below 0 in the fit, so that
  // the width stays meaningful when the data allow no oscillation.
  function fitRows(rows, s) {
    const chi2 = x => chi2At(rows, x, s);
    let lo = -1, hi = 1;
    const g = (Math.sqrt(5) - 1) / 2;
    for (let n = 0; n < 45; n += 1) {
      const a = hi - g * (hi - lo), b = lo + g * (hi - lo);
      if (chi2(a) < chi2(b)) hi = b; else lo = a;
    }
    const best = (lo + hi) / 2, min = chi2(best);
    const edge = direction => {
      let inner = 0, outer = 0.001;
      while (outer < 4 && chi2(best + direction * outer) - min < 1) { inner = outer; outer *= 2; }
      for (let n = 0; n < 35; n += 1) {
        const mid = (inner + outer) / 2;
        if (chi2(best + direction * mid) - min < 1) inner = mid; else outer = mid;
      }
      return (inner + outer) / 2;
    };
    const minus = edge(-1), plus = edge(1);
    return { best, min, minus, plus, error: (minus + plus) / 2 };
  }

  function settings(inputs) {
    const i = normalize(data, inputs);
    return {
      inputs: i, near: i.near, days: i.days, dm2: i.dm2 * 1e-3, truth: i.s2,
      mode: i.days === published ? 'data' : 'projection',
      flux: i.flux / 100, det: i.det / 100, reactor: f.reactor_uncorrelated.value / 100, backgrounds: true,
    };
  }

  // Statistics only: every uncertainty of eq. (2) at zero.  With no near detector the flux must be
  // known exactly; with them on its constraint stays as set (it matters only for very few days), so
  // that this is never above the total.
  const statistical = s => ({ ...s, flux: s.near ? s.flux : 0, det: 0, reactor: 0, backgrounds: false });

  function fit(inputs) {
    const s = settings(inputs);
    const rows = setup(s);
    const total = fitRows(rows, s);
    const stat = fitRows(rows, statistical(s)).error;
    return { ...total, stat, syst: Math.sqrt(Math.max(0, total.error ** 2 - stat ** 2)), mode: s.mode };
  }

  // The weight of EH1 (EH2 has the rest) with which the two near halls together see the six cores
  // most nearly as the far hall does, and the length of what is left of the cores' shares.
  const cores = HALLS.map(hall => omega[list.findIndex(d => d.hall === hall)]);
  const apart = cores[0].map((v, c) => v - cores[1][c]);
  const weight = dot(cores[2].map((v, c) => v - cores[1][c]), apart) / dot(apart, apart);
  const residual = Math.hypot(...cores[2].map((v, c) => v - weight * cores[0][c] - (1 - weight) * cores[1][c]));

  // The far/near ratio: far signal over expected, divided by the weighted mean of the same for the
  // near halls.  With the near detectors off it is only the first, and carries the flux uncertainty
  // and the cores' own.
  function ratio(s) {
    const rows = setup({ ...s, near: true });
    const [eh1, eh2, far] = HALLS.map(hall => rows.filter(row => row.hall === hall));
    const sum = (set, of) => set.reduce((a, row) => a + of(row), 0);
    const over = (set, of) => sum(set, of) / sum(set, row => row.expected);
    const predicted = row => row.expected * survival(row.hall, s.truth, s.dm2);
    const variance = set => (sum(set, row => row.signal + row.background)
      + sum(set, row => row.backgroundError ** 2 + (row.signal * s.det) ** 2)) / sum(set, row => row.signal) ** 2;
    const mean = of => weight * over(eh1, of) + (1 - weight) * over(eh2, of);
    const signal = row => row.signal;
    const measured = over(far, signal) / (s.near ? mean(signal) : 1);
    const part = (set, w) => (w * over(set, signal) / mean(signal)) ** 2 * variance(set);
    const reactor = s.near ? residual : Math.hypot(...cores[2]);
    return {
      measured, predicted: over(far, predicted) / (s.near ? mean(predicted) : 1),
      error: measured * Math.sqrt(variance(far) + (reactor * s.reactor) ** 2
        + (s.near ? part(eh1, weight) + part(eh2, 1 - weight) : s.flux ** 2)),
      nearWeights: s.near ? { EH1: weight, EH2: 1 - weight } : null, reactorResidual: reactor,
    };
  }

  // Everything the page draws.
  function evaluate(inputs = {}, { points = 101 } = {}) {
    const s = settings(inputs);
    const rows = setup(s);
    const result = fit(inputs);
    // Where the best fit is off the slider, the curve goes far enough to hold it.
    const curveMax = result.best > RANGE.s2.max ? Math.ceil((result.best + result.plus) * 10) / 10 : RANGE.s2.max;
    const curve = Array.from({ length: points }, (_, n) => {
      const x = curveMax * n / (points - 1);
      return { s2: x, delta: chi2At(rows, x, s) - result.min };
    });
    const atS2 = chi2At(rows, s.truth, s) - result.min;
    const nullDelta = chi2At(rows, 0, s) - result.min;
    return {
      inputs: s.inputs, mode: s.mode, fit: result, curve, deltaAtS2: atS2,
      significance: result.best > 0 ? Math.sqrt(Math.max(0, nullDelta)) : 0,
      centralIndependent: s.near || s.mode === 'projection',
      ratio: ratio(s),
      detectors: list.map(d => {
        const k = s.days / published, survive = survival(d.hall, s.truth, s.dm2);
        return {
          id: d.id, hall: d.hall, near: d.near, used: s.near || !d.near,
          baseline: weightedBaseline(data, d.hall), survival: survive,
          signal: s.mode === 'data' ? d.signal : d.expected * k * survive, background: d.background * k,
          expected: d.expected * k, predicted: d.expected * k * survive,
        };
      }),
    };
  }

  // The error on s2 against the days of data, at the other settings: all projections.
  function errorAgainstDays(inputs = {}, days = [1, 3, 10, 30, 55, 100, 300, 1000, 3000]) {
    return days.map(n => {
      const s = { ...settings({ ...inputs, days: n }), mode: 'projection' };
      const rows = setup(s);
      const total = fitRows(rows, s).error, stat = fitRows(rows, statistical(s)).error;
      return { days: n, total, stat, syst: Math.sqrt(Math.max(0, total ** 2 - stat ** 2)) };
    });
  }

  // The paper's own fit: the normalization free, not constrained by a flux prediction.
  function freeFit(inputs = {}) {
    const s = { ...settings(inputs), flux: Infinity };
    return fitRows(setup(s), s);
  }

  // The same survival at one distance from one reactor, for the drawing against distance.
  function survivalAt(length, s2, dm2) {
    const cos4 = ((1 + Math.sqrt(1 - Math.min(1, Math.max(0, s2)))) / 2) ** 2;
    return 1 - s2 * meanSin2(length, dm2) - cos4 * f.sin2_2th12.value * meanSin2(length, f.dm2_21.value);
  }

  return { spectrum, meanSin2, survival, survivalAt, fit, freeFit, ratio: inputs => ratio(settings(inputs)), evaluate, errorAgainstDays };
}

// The distances (m) at which the survival curve is drawn and downloaded.
export const DISTANCES = Object.freeze(Array.from({ length: 81 }, (_, n) => n * 25));

// The rows of "Download the numbers": the visitor's inputs, the outputs on screen, the points of the
// three curves (chi-squared, error against days, survival against distance), and every published value used with its source ids, locator and quote.
export function downloadRows(data, inputs = {}, model = createModel(data)) {
  const got = model.evaluate(inputs);
  const label = got.mode === 'data' ? 'fit of the 2012 counts' : 'projection from the 2012 rates, not data';
  const row = (section, name, value, unit = '', extra = {}) =>
    ({ section, name, value, unit, note: '', sources: [], locator: '', quote: '', ...extra });
  const i = got.inputs;
  const out = [
    row('input', 'sin2_2theta13', i.s2), row('input', 'dm2', i.dm2, '10^-3 eV^2'), row('input', 'days', i.days, 'd'),
    row('input', 'flux_uncertainty', i.flux, '%'), row('input', 'detector_uncertainty', i.det, '%'),
    row('input', 'near_detectors', i.near ? 'on' : 'off'),
    row('output', 'mode', got.mode, '', { note: label }),
  ];
  const note = { note: label };
  if (got.centralIndependent) {
    out.push(row('output', 'best_sin2_2theta13', got.fit.best, '', note),
      row('output', 'no_oscillation_excluded_by', got.significance, 'standard deviations', note),
      row('output', 'delta_chi2_at_input_sin2_2theta13', got.deltaAtS2, '', note));
  }
  out.push(
    row('output', 'error_minus', got.fit.minus, '', note), row('output', 'error_plus', got.fit.plus, '', note),
    row('output', 'error_statistical', got.fit.stat, '', note), row('output', 'error_systematic', got.fit.syst, '', note),
    row('output', 'chi2_min', got.fit.min, '', note),
    row('output', i.near ? 'far_near_ratio_measured' : 'far_expected_ratio_measured', got.ratio.measured, '',
      { note: got.mode !== 'data' ? 'made from the prediction: ' + label
        : i.near ? label : label + '; Table II\'s expected counts were already normalized with all six detectors' }),
    row('output', i.near ? 'far_near_ratio_predicted' : 'far_expected_ratio_predicted', got.ratio.predicted),
    row('output', 'ratio_error', got.ratio.error),
  );
  for (const near of [true, false]) {
    const at = near === i.near ? got.fit : model.fit({ ...i, near });
    const which = near ? 'with_near_detectors' : 'without_near_detectors';
    out.push(row('output', `error_total_${which}`, at.error, '', note), row('output', `error_systematic_${which}`, at.syst, '', note));
  }
  for (const d of got.detectors) {
    const off = d.used ? '' : 'switched off: not in the fit';
    const add = (name, value, unit, words = '') => out.push(row('detector', `${d.id} ${name}`, value, unit, { note: [words, off].filter(Boolean).join('; ') }));
    add('mean_distance', d.baseline, 'm');
    add('survival', d.survival, '');
    add('signal', d.signal, 'events', got.mode === 'data' ? '2012 candidates less background' : label);
    add('background', d.background, 'events');
    add('expected_without_oscillation', d.expected, 'events');
    add('predicted', d.predicted, 'events');
  }
  const curveNote = got.centralIndependent ? note
    : { note: `${label}; where the minimum sits is not an independent measurement, only the width is` };
  for (const p of got.curve) out.push(row('curve', `delta_chi2 at sin2_2theta13=${p.s2.toFixed(3)}`, p.delta, '', curveNote));
  const projected = { note: 'projection from the 2012 rates, not data' };
  for (const p of model.errorAgainstDays(i)) {
    for (const part of ['total', 'stat', 'syst']) out.push(row('days', `error_${part} at ${p.days} d`, p[part], '', projected));
  }
  for (const length of DISTANCES) out.push(row('distance', `survival at ${length} m`, model.survivalAt(length, i.s2, i.dm2 * 1e-3)));

  const cite = node => ({ sources: node.sources, locator: node.locator, quote: node.quote, note: node.note || '' });
  const published = (name, node) => {
    if (node.values) {
      node.values.forEach((value, n) => out.push(row('published', `${name} ${n + 1}`, value, node.unit,
        { ...cite(node), ...(node.errors ? { error: node.errors[n] } : {}) })));
    } else {
      out.push(row('published', name, node.value, node.unit,
        { ...cite(node), ...(node.stat !== undefined ? { stat: node.stat, syst: node.syst } : {}) }));
    }
  };
  for (const [name, node] of Object.entries(data.facts)) published(name, node);
  for (const [name, node] of Object.entries(data.table)) published(`table2 ${name}`, node);
  for (const [name, node] of Object.entries(data.distances)) published(`distances ${name}`, node);
  for (const [name, list] of Object.entries(data.spectrum)) list.forEach((node, n) => published(`spectrum ${name} a${n + 1}`, node));
  return out;
}
