/* Weigh the neutrino at the tritium endpoint: all the physics, pure functions of the data file
 * data/atlas/models/tritium-endpoint.json and the visitor's inputs. No DOM. (Stage 1; A58.)
 *
 * DESIGN NOTE FOR THE PAGE (/atlas/view/tritium-endpoint)
 *
 * Controls (CONTROLS below holds key, range, step; defaults come from the data file):
 *   Panel 1, "the end of the spectrum"
 *     te1  neutrino mass squared, eV^2, -1..4, default -0.14 (KATRIN's best fit)
 *     te2  endpoint shift, eV, -1..1, default 0 (from the effective endpoint 18 573.66 eV)
 *     te3  energy resolution (width of the filter's edge), eV, 0.5..5, default 2.7
 *     te4  background, counts per 1000 s, 0..500, default 140 (KNM5's 0.14 per second)
 *     te5  measuring time, measurement days, 10..1000, default 259
 *   Panel 2, "from a fit to a limit" (NB: two keys more than the five first reserved)
 *     te6  best-fit mass squared, eV^2, -1..1, default -0.14
 *     te7  its uncertainty, eV^2, 0.05..1, default 0.13 (the paper's upper error)
 *
 * Draw: (a) the measured quantity, the rate of electrons above the filter's threshold against
 * the distance below the endpoint (spectrum().points: rate, massless, difference, with the
 * statistical error bar of the massless count); the ideal differential spectrum as an inset
 * (differentialRate). (b) limits(): the two upper limits on the mass side by side, against
 * te6, so the visitor sees Feldman-Cousins shrink as te6 goes negative and Lokhov-Tkachov stay.
 * A table carries the same numbers. Every input has its visible unit.
 *
 * Illustrative, and the page must say so with a badge ("simplified model, not KATRIN data"):
 *   - the curve is computed, never measured points;
 *   - the absolute rate is an ideal cube law scaled to 1 count per second 10 eV below the
 *     endpoint, the paper's upper bound ("less than one");
 *   - the time is shared evenly over 46 set points from 40 eV below to 5 eV above; KATRIN
 *     spends it unevenly, most near the endpoint;
 *   - the live fraction of a measurement day is KNM5's (1226 h in 72 days);
 *   - the filter edge is a straight ramp; the molecules add one Gaussian of variance
 *     0.194 eV^2 (ground state, J = 0);
 *   - for a negative mass squared the spectrum is eps*sqrt(eps^2 - m^2), eps > 0: a
 *     continuation so a fit may fluctuate below zero, not physics. KATRIN continues its
 *     spectrum the same way (supplement, section 4: "with mν = 0 in the Heaviside function's
 *     argument" of its equation 4).
 *
 * Left out: energy loss by scattering in the source, the electronically excited molecular
 * states, the Fermi function and radiative corrections (nearly constant over the last 40 eV),
 * voltage and source-potential drifts, the time- and voltage-dependent backgrounds, the rear
 * wall, the 14 detector patches and seven campaigns, all systematic uncertainties.
 *
 * How far from the paper:
 *   - limits: from -0.14 and +0.13, Lokhov-Tkachov gives 0.462 eV (paper 0.45), Feldman-Cousins
 *     0.316 eV (paper 0.31). To two digits the page shows 0.46 and 0.32, so say why they differ:
 *     the paper builds its bands from simulated fits with its full likelihood; here one Gaussian
 *     with the rounded upper error stands in for them. The paper's 0.45 is what a Gaussian of
 *     width 0.12 eV^2 would give. With the lower error 0.15 the two would be 0.50 and 0.36.
 *   - counting error on the mass squared (statError: amplitude, endpoint and background also
 *     free): 0.114 eV^2 at the published settings against the paper's statistical 0.108. The
 *     closeness is partly luck, given the illustrative choices above; present it as this
 *     model's figure, not KATRIN's.
 *   - counts: 206 million over all set points in 259 days against the paper's 36 million, for
 *     two reasons: the time is shared evenly, so far more of it is spent well below the endpoint,
 *     where the rate is high; and the rate is set at the paper's upper bound, so it is a ceiling.
 *     Do not put the two side by side as if they should agree.
 *
 * Where the simple model stops (say it on the page at these settings):
 *   - statError has no systematic part. With no background it falls to 0.050 eV^2 and after 1000
 *     days to 0.058, both below KATRIN's systematic 0.072 (`syst_error`): there a real experiment
 *     is no longer limited by counting. Draw that line beside it.
 *   - with zero background the set points above the endpoint count nothing, and the model takes
 *     the background as almost perfectly known.
 *   - te6 far below zero in units of te7 (limits().poorFit, below -2.33): the Feldman-Cousins
 *     limit keeps shrinking (0.04 of te7 at -20) though the fit itself has failed.
 */

export const SLUG = 'tritium-endpoint';

/** Where `signal_rate_bound` holds: its quote says qU >= E0 - 10 eV. */
export const SIGNAL_BOUND_AT_EV = 10;

export const CONTROLS = [
  { key: 'te1', name: 'massSquared', label: 'Neutrino mass squared', unit: 'eV²', min: -1, max: 4, step: 0.01 },
  { key: 'te2', name: 'shift', label: 'Endpoint shift', unit: 'eV', min: -1, max: 1, step: 0.05 },
  { key: 'te3', name: 'resolution', label: 'Energy resolution', unit: 'eV', min: 0.5, max: 5, step: 0.1 },
  { key: 'te4', name: 'background', label: 'Background', unit: 'counts per 1000 s', min: 0, max: 500, step: 5 },
  { key: 'te5', name: 'days', label: 'Measuring time', unit: 'days', min: 10, max: 1000, step: 1 },
  { key: 'te6', name: 'bestFit', label: 'Best-fit mass squared', unit: 'eV²', min: -1, max: 1, step: 0.01 },
  { key: 'te7', name: 'error', label: 'Uncertainty of the fit', unit: 'eV²', min: 0.05, max: 1, step: 0.01 },
];

/** The set points the time is shared over: eV below the endpoint. */
export const SET_POINTS = Array.from({ length: 46 }, (_, i) => i - 5);

const fact = (data, key) => data.facts[key].value;

/** The published case. */
export function defaults(data) {
  return {
    massSquared: fact(data, 'mass_squared_best'), shift: 0, resolution: fact(data, 'filter_width'),
    background: Math.round(fact(data, 'knm5_background') * 1000), days: fact(data, 'measurement_days'),
    bestFit: fact(data, 'mass_squared_best'), error: fact(data, 'error_up'),
  };
}

/** Inputs inside their ranges; a missing or unreadable one is the published value. */
export function clampInputs(data, inputs = {}) {
  const out = defaults(data);
  for (const c of CONTROLS) {
    const raw = inputs[c.name];
    if (raw === undefined || raw === null || raw === '' || !Number.isFinite(Number(raw))) continue;
    out[c.name] = Math.min(c.max, Math.max(c.min, Number(raw)));
  }
  return out;
}

/* ---- the spectrum ------------------------------------------------------------------- */

/** Shape of the differential spectrum, eps eV below the endpoint: eps*sqrt(eps^2 - m2). */
export function shape(eps, m2) {
  return eps > 0 && eps * eps > m2 ? eps * Math.sqrt(eps * eps - m2) : 0;
}

/** Its integral from the endpoint to u: the rate an ideal filter u below the endpoint passes. */
export function integralShape(u, m2) {
  if (u <= 0 || u * u <= m2) return 0;
  const s3 = (u * u - m2) ** 1.5;
  return (s3 - (m2 < 0 ? (-m2) ** 1.5 : 0)) / 3;
}

/* The integral of integralShape from 0 to u (closed form), for the filter's ramp. */
function doubleIntegral(u, m2) {
  if (u <= 0 || u * u <= m2) return 0;
  if (m2 === 0) return u ** 4 / 12;
  const s = Math.sqrt(u * u - m2);
  const log = m2 > 0 ? Math.log((u + s) / Math.sqrt(m2)) : Math.asinh(u / Math.sqrt(-m2));
  const whole = u * s ** 3 / 4 - (3 * m2 / 8) * u * s + (3 * m2 * m2 / 8) * log;
  return (whole - (m2 < 0 ? (-m2) ** 1.5 * u : 0)) / 3;
}

/* Gaussian weights for the molecular broadening. */
const NODES = (() => {
  const z = Array.from({ length: 81 }, (_, i) => (i - 40) / 8);
  const w = z.map((v) => Math.exp(-v * v / 2));
  const sum = w.reduce((a, b) => a + b, 0);
  return z.map((v, i) => [v, w[i] / sum]);
})();

/** Signal shape seen x eV below the endpoint through a ramp `width` eV wide, then broadened by
 * a Gaussian of standard deviation `sigma`. Units eV^3 (width and sigma may be 0). */
export function seenShape(x, m2, width, sigma = 0) {
  const ramp = (u) => (width > 0
    ? (doubleIntegral(u, m2) - doubleIntegral(u - width, m2)) / width
    : integralShape(u, m2));
  if (!(sigma > 0)) return ramp(x);
  return NODES.reduce((sum, [z, w]) => sum + w * ramp(x + sigma * z), 0);
}

export const molecularSigma = (data) => Math.sqrt(fact(data, 'fsd_variance'));

/** Signal normalisation, counts per second per eV^3 (illustrative): an ideal cube law that gives
 * the paper's bound, one signal count per second, 10 eV below the endpoint. */
export function amplitude(data) {
  return 3 * fact(data, 'signal_rate_bound') / SIGNAL_BOUND_AT_EV ** 3;
}

export const liveFraction = (data) => fact(data, 'knm5_live_time') / (fact(data, 'knm5_days') * 24);

export const liveSeconds = (data, days) => days * 86400 * liveFraction(data);

/** Ideal differential rate, counts per second per eV, x eV below the unshifted endpoint. */
export function differentialRate(data, inputs, x, m2 = clampInputs(data, inputs).massSquared) {
  return amplitude(data) * shape(x + clampInputs(data, inputs).shift, m2);
}

/** Measured rate, counts per second, with the filter set x eV below the unshifted endpoint. */
export function rate(data, inputs, x, m2 = clampInputs(data, inputs).massSquared) {
  const p = clampInputs(data, inputs);
  return amplitude(data) * seenShape(x + p.shift, m2, p.resolution, molecularSigma(data))
    + p.background / 1000;
}

/** The end of the spectrum, with the massless case beside it. Counts are per set point. */
export function spectrum(data, inputs, xs = SET_POINTS) {
  const p = clampInputs(data, inputs);
  const seconds = liveSeconds(data, p.days) / SET_POINTS.length;
  return {
    secondsPerPoint: seconds,
    points: xs.map((x) => {
      const r = rate(data, p, x);
      const zero = rate(data, p, x, 0);
      return {
        x, rate: r, massless: zero, difference: r - zero, counts: r * seconds,
        masslessCounts: zero * seconds, countError: Math.sqrt(zero * seconds),
      };
    }),
  };
}

/* ---- the statistical error of this model --------------------------------------------- */

function invert(matrix) {
  const n = matrix.length;
  const a = matrix.map((row, i) => [...row, ...row.map((_, j) => Number(i === j))]);
  for (let c = 0; c < n; c += 1) {
    for (let r = 0; r < n; r += 1) {
      if (r === c) continue;
      const f = a[r][c] / a[c][c];
      a[r] = a[r].map((v, j) => v - f * a[c][j]);
    }
  }
  return a.map((row, i) => row.slice(n).map((v) => v / row[i]));
}

/** The one-standard-deviation counting error on m2 (eV^2) from the set points, with the
 * amplitude, the endpoint and the background also free: the Fisher information of Poisson
 * counts. No systematic uncertainty. */
export function statError(data, inputs) {
  const p = clampInputs(data, inputs);
  const t = liveSeconds(data, p.days) / SET_POINTS.length;
  const sigma = molecularSigma(data);
  const a = amplitude(data);
  const rows = SET_POINTS.map((x) => {
    const s = (m2, shift) => seenShape(x + shift, m2, p.resolution, sigma);
    const here = s(p.massSquared, p.shift);
    const h = 0.02;
    return {
      mu: t * (a * here + p.background / 1000),
      d: [
        t * a * (s(p.massSquared + h, p.shift) - s(p.massSquared - h, p.shift)) / (2 * h),
        t * here * a,                                          // relative amplitude
        t * a * (s(p.massSquared, p.shift + h) - s(p.massSquared, p.shift - h)) / (2 * h),
        t,                                                     // background rate
      ],
    };
  }).filter((r) => r.mu > 0);
  const info = [0, 1, 2, 3].map((i) => [0, 1, 2, 3]
    .map((j) => rows.reduce((sum, r) => sum + r.d[i] * r.d[j] / r.mu, 0)));
  return Math.sqrt(invert(info)[0][0]);
}

/* ---- from a fit to a limit ------------------------------------------------------------ */

/** Standard normal cumulative distribution (error below 2e-7). */
export function phi(z) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.5 * x);
  const e = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418
    + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587
      + t * (-0.82215223 + t * 0.17087277)))))))));
  return z >= 0 ? 1 - e / 2 : e / 2;
}

function solve(lo, hi, below) {
  let a = lo;
  let b = hi;
  for (let i = 0; i < 60; i += 1) {
    const m = (a + b) / 2;
    if (below(m)) a = m; else b = m;
  }
  return (a + b) / 2;
}

/** The half-width, in standard deviations, of a central interval of probability cl. */
export const centralZ = (cl) => solve(0, 8, (z) => phi(z) - phi(-z) < cl);

/** Lokhov and Tkachov's sensitivity limit for a Gaussian estimate of a quantity >= 0: the
 * central upper limit, and for a negative estimate the same as for zero. */
export function ltUpper(estimate, sigma, cl) {
  return Math.max(estimate, 0) + centralZ(cl) * sigma;
}

/* Feldman-Cousins acceptance interval for a true mean mu >= 0, unit Gaussian: the x with a
 * likelihood ratio above the value that makes the probability cl. */
function fcAcceptance(mu, cl) {
  const ends = (k) => {                              // k = sqrt(-2 ln R)
    const low = k <= mu ? mu - k : (mu > 0 ? (mu - k * k / mu) / 2 : -Infinity);
    return [low, mu + k];
  };
  const k = solve(0, 40, (v) => { const [a, b] = ends(v); return phi(b - mu) - phi(a - mu) < cl; });
  return ends(k);
}

/** Feldman-Cousins upper limit on a Gaussian mean >= 0, in units of sigma. */
export function fcUpperUnit(x0, cl) {
  return solve(0, Math.max(x0, 0) + 10, (mu) => fcAcceptance(mu, cl)[0] <= x0);
}

export const fcUpper = (estimate, sigma, cl) => sigma * fcUpperUnit(estimate / sigma, cl);

/** Both upper limits, on the mass squared (eV^2) and on the mass (eV). */
export function limits(data, inputs) {
  const p = clampInputs(data, inputs);
  const cl = fact(data, 'confidence_level') / 100;
  const lt = ltUpper(p.bestFit, p.error, cl);
  const fc = fcUpper(p.bestFit, p.error, cl);
  return {
    cl, ltMassSquared: lt, lt: Math.sqrt(lt), fcMassSquared: fc, fc: Math.sqrt(fc),
    // Feldman and Cousins print in italics the cases whose goodness of fit is below 1 %
    poorFit: p.bestFit / p.error < -2.33,
  };
}

/* ---- everything on screen, and the download ------------------------------------------ */

export function compute(data, inputs) {
  const p = clampInputs(data, inputs);
  const { points, secondsPerPoint } = spectrum(data, p);
  const total = (key, keep) => points.filter((q) => keep(q.x)).reduce((s, q) => s + q[key], 0);
  const error = statError(data, p);
  return {
    inputs: p,
    mass: p.massSquared >= 0 ? Math.sqrt(p.massSquared) : null,
    countsTotal: total('counts', () => true),
    countsNearEnd: total('counts', (x) => x >= 0 && x <= 5),
    masslessNearEnd: total('masslessCounts', (x) => x >= 0 && x <= 5),
    secondsPerPoint,
    statError: error,
    fromZero: p.massSquared / error,
    limits: limits(data, p),
  };
}

/* What each published value is, for the download. */
export const FACT_LABELS = {
  mass_squared_best: 'KATRIN best-fit mass squared', error_up: 'Its upper error', error_down: 'Its lower error',
  stat_error: 'Statistical part of the error', syst_error: 'Systematic part of the error',
  limit_lt: 'KATRIN upper limit on the mass, Lokhov-Tkachov', limit_fc: 'KATRIN upper limit on the mass, Feldman-Cousins',
  confidence_level: 'Confidence level of the limits', endpoint: 'Effective endpoint, campaign KNM4-NOM',
  filter_width: 'Width of the filter\'s edge', analysis_window: 'Depth of the analysis window below the endpoint',
  measurement_days: 'Measurement days, five campaigns', total_counts: 'Electrons counted, five campaigns',
  knm5_days: 'Measurement days, campaign KNM5', knm5_live_time: 'Live time, campaign KNM5',
  knm5_counts: 'Electrons counted, campaign KNM5', knm5_background: 'Background rate, campaign KNM5',
  signal_rate_bound: 'Upper bound on the signal rate 10 eV below the endpoint',
  fsd_variance: 'Variance of the molecular final states (T2, J = 0, ground state)',
  lt_example_sigma: 'Mainz example: error on the mass squared', lt_example_limit: 'Mainz example: limit on the mass, 95 % CL',
  lt_example_factor: 'Mainz example: limit over error, 95 % CL',
};

/* "3 eV below the endpoint", "3 eV above the endpoint" */
const place = (x) => (x < 0 ? `${-x} eV above the unshifted endpoint` : `${x} eV below the unshifted endpoint`);

const OUTPUTS = [
  ['mass', 'Neutrino mass for this mass squared', 'eV', (r) => r.mass],
  ['countsTotal', 'Counts expected over all set points', 'counts', (r) => r.countsTotal],
  ['countsNearEnd', 'Counts at the set points from 5 eV below to the unshifted endpoint', 'counts', (r) => r.countsNearEnd],
  ['masslessNearEnd', 'The same for zero mass', 'counts', (r) => r.masslessNearEnd],
  ['statError', 'Counting error on the mass squared, this simple model', 'eV²', (r) => r.statError],
  ['fromZero', 'Mass squared over that error', 'standard deviations', (r) => r.fromZero],
  ['ltMassSquared', 'Upper limit on the mass squared, Lokhov-Tkachov', 'eV²', (r) => r.limits.ltMassSquared],
  ['lt', 'Upper limit on the mass, Lokhov-Tkachov, 90 % CL', 'eV', (r) => r.limits.lt],
  ['fcMassSquared', 'Upper limit on the mass squared, Feldman-Cousins', 'eV²', (r) => r.limits.fcMassSquared],
  ['fc', 'Upper limit on the mass, Feldman-Cousins, 90 % CL', 'eV', (r) => r.limits.fc],
];

/** The rows of "Download the numbers": inputs, outputs, the curve, every published value. */
export function downloadRows(data, inputs) {
  const result = compute(data, inputs);
  const row = (kind, id, label, value, unit, more = {}) => ({
    kind, id, label, value, unit, sources: [], quote: '', locator: '', ...more,
  });
  const published = (id, label, node) => row('published', id, label, node.value, node.unit,
    { sources: node.sources, quote: node.quote, locator: node.locator });
  return [
    ...CONTROLS.map((c) => row('input', c.key, c.label, result.inputs[c.name], c.unit)),
    ...OUTPUTS.map(([id, label, unit, get]) => row('output', id, label, get(result), unit)),
    ...spectrum(data, result.inputs).points.flatMap((q) => [
      row('curve', `rate@${q.x}`, `Modelled rate, ${place(q.x)}`, q.rate, 'counts per s'),
      row('curve', `massless@${q.x}`, `Modelled rate for zero mass, ${place(q.x)}`,
        q.massless, 'counts per s'),
    ]),
    ...Object.entries(data.facts).map(([id, node]) => published(id, FACT_LABELS[id], node)),
    ...data.fc_table.map((r) => published(`fc_table@${r.x}`,
      `Feldman-Cousins 90 % upper limit for a measured value of ${r.x} sigma`, r.upper)),
  ];
}
