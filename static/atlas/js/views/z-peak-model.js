// "Count the neutrino families from the Z peak": all the physics, as pure functions of
// data/atlas/models/z-peak.json (`data`) and the visitor's inputs. No DOM. Stage 2 draws the page.
//
// CONTROLS (page /atlas/view/z-peak; every default is the published case)
//   zp1  published case     select          lep2006 (default) | beam2019 | bhabha2020
//   zp2  peak cross-section nb              40.5 to 42.5, step 0.001, default: the case's (41.540)
//   zp3  ratio of hadronic to leptonic      20.5 to 21.0, step 0.001, default: the case's (20.767)
//        Z decays
//   zp4  neutrino species of the drawn      0 to 6, step 0.01, default 3 (a hypothesis to test
//        prediction                         against the peak; it does not change the count)
// The count comes from zp1 to zp3. zp4 changes only the predicted curve, peak and width; zp3 changes
// only the count and moves no curve (say so beside the control).
// Choosing a case resets zp2 and zp3 to its values.
//
// WHAT THE PAGE DRAWS (cross-section against collision energy, 88 to 95 GeV, `curve`)
//   * the prediction for zp4 species, as measured (with photon radiation), and for 2, 3 and 4;
//   * the same prediction with radiation removed (dashed): the switch between them is `radiation`;
//   * the peak of zp2 with the case's measured width, as a second curve;
//   * OPAL's measured cross-sections (`points`), with their error bars; they are one
//     experiment's, not the combination, and are not rescaled when the case changes.
// Beside it: N and its plus-or-minus (`result`), the error split by input, the predicted peak and
// width against the measured ones, and what a luminosity shift of zp2's size would be.
//
// TWO BUTTONS "apply the 2019 luminosity corrections" set zp1 to beam2019 and bhabha2020.
//
// ILLUSTRATIVE, and the page must say so in these words:
//   "Simplified line shape: the count is computed from the peak formula, not from this drawing."
//   A curve with a number of species that is not 3 (or is fractional) is a thought experiment.
//
// WHAT THE SIMPLE MODEL LEAVES OUT (list it on the page)
//   * photon exchange and its interference with the Z (both in the experiments' fits);
//   * radiation from the final state (the 1 + 3 alpha/4 pi factor on the peak, about 0.2%) and
//     beyond the one-loop exponentiated radiator; the experiments used third-order radiators;
//   * the experiments' acceptance beyond the cut s'/s > 0.01; the spread of the beam energy is
//     already removed in the plotted points;
//   * the predicted curve's hadron and lepton widths are the 2006 ones for every case. They were
//     fitted from the same LEP peak and width, so "three species fit" is a consistency check, not an
//     independent prediction, and their own errors (2.0 MeV on the hadron width) are not in the
//     pulls of `result`, which divide by the measurement's error alone;
//   * the width stays the case's when zp2 moves;
//   * the count assumes lepton universality, Standard Model couplings for every neutrino, and that
//     all invisible decays are neutrinos lighter than half the Z mass;
//   * the plus-or-minus keeps the case's measurement errors and correlations when zp2 or zp3 move.
// HOW FAR FROM THE PAPERS
//   * lep2006: 2.9846 where the report prints 2.9840. arXiv:1912.02067 (footnote 1) finds the same
//     2.9846 and puts the 0.0006 down to rounding.
//   * beam2019: 2.9924 where the paper prints 2.9919. The paper adds its shift (+0.00787) to the
//     2006 report's 2.9840, so it carries the same 0.0006.
//   * bhabha2020: 2.9964 where the paper prints 2.9963. This paper starts again from 2.9846, so only
//     the last digit of its printed inputs is left. It uses a newer width ratio (1.99060) than 2019.
//   * With radiation removed the peak is 35% higher (the report says 36%) and 108 MeV lower in
//     energy (the report says about 100).
//   * The drawn curve with radiation lies within 3% of each of OPAL's 25 points, 18 of them within
//     1%. At the peak it is about 0.6% high, several times the best points' errors (0.1%): it is a
//     picture, not a fit.

export const RANGES = {
  sigma: { min: 40.5, max: 42.5, step: 0.001 },
  ratio: { min: 20.5, max: 21, step: 0.001 },
  nu: { min: 0, max: 6, step: 0.01 },
};
export const DEFAULT_NU = 3;
export const COMPARED = [2, 3, 4];             // the species drawn beside zp4's
export const PLOT_RANGE = { from: 88, to: 95 };   // GeV: it holds all the measured points

export const caseOf = (data, id) =>
  data.cases.find((c) => c.id === id) || data.cases.find((c) => c.id === data.default_case);

export function defaults(data, caseId = data.default_case) {
  const c = caseOf(data, caseId);
  return { case: c.id, sigma: c.peak.value, ratio: c.ratio.value, nu: DEFAULT_NU };
}

/** The inputs as the controls can hold them: an unreadable one takes the case's value. */
export function clampInputs(data, raw = {}) {
  const out = defaults(data, raw.case);
  for (const [key, { min, max }] of Object.entries(RANGES)) {
    const v = raw[key] === '' || raw[key] == null ? NaN : Number(raw[key]);
    if (Number.isFinite(v)) out[key] = Math.min(max, Math.max(min, v));
  }
  return out;
}

export function constants(data) {
  const f = data.facts;
  return {
    hadron: f.hadron_width.value,                    // MeV
    lepton: f.lepton_width.value,                    // MeV, one massless charged lepton
    tau: f.tau_correction.value,                     // fraction of `lepton`, negative
    alpha: 1 / f.inverse_alpha.value,
    me: f.electron_mass.value / 1000,                // GeV
    hbarc2: f.hbar_c_squared.value * 1e6,            // GeV^2 nb
    xmax: 1 - f.min_energy_fraction.value,
  };
}

// ---------------------------------------------------------------------------
// The count: N * (Gamma_nu/Gamma_ll) = sqrt(12 pi R / (m^2 sigma)) - R - 3 - delta_tau
// ---------------------------------------------------------------------------

export function countNeutrinos({ mass, sigma, ratio, nuRatio }, k) {
  const root = Math.sqrt((12 * Math.PI * ratio * k.hbarc2) / (mass * mass * sigma));
  return (root - ratio - 3 - k.tau) / nuRatio;
}

/** N with its standard error, by linear propagation with the printed correlations. */
export function count(data, inputs) {
  const c = caseOf(data, inputs.case);
  const k = constants(data);
  const at = { mass: c.mass.value, sigma: inputs.sigma, ratio: inputs.ratio, nuRatio: c.nu_ratio.value };
  const n = countNeutrinos(at, k);
  const root = n * at.nuRatio + at.ratio + 3 + k.tau;
  // What each input's printed error moves N by, with its sign.
  const shift = {
    mass: (-root / at.mass / at.nuRatio) * c.mass.error,
    peak: (-root / (2 * at.sigma) / at.nuRatio) * c.peak.error,
    ratio: ((root / (2 * at.ratio) - 1) / at.nuRatio) * c.ratio.error,
    nu_ratio: (-n / at.nuRatio) * c.nu_ratio.error,
  };
  const { order, rows } = c.correlations;
  let variance = shift.nu_ratio ** 2;                // the theory ratio is independent of the data
  order.forEach((a, i) => order.forEach((b, j) => {
    if (a in shift && b in shift) variance += shift[a] * shift[b] * (i >= j ? rows[i][j] : rows[j][i]);
  }));
  const parts = Object.fromEntries(Object.entries(shift).map(([key, v]) => [key, Math.abs(v)]));
  return { n, error: Math.sqrt(variance), parts };
}

/** A luminosity larger by `percent` lowers the measured cross-section in proportion. */
export const sigmaAfterLuminosity = (sigma, percent) => sigma / (1 + percent / 100);
/** The luminosity change, in percent, that would turn the cross-section `from` into `to`. */
export const luminosityShift = (from, to) => (from / to - 1) * 100;

// ---------------------------------------------------------------------------
// The shape
// ---------------------------------------------------------------------------

/** The total width (GeV) and peak hadronic cross-section (nb) with `nu` species. */
export function prediction(data, nu, caseId) {
  const c = caseOf(data, caseId);
  const k = constants(data);
  const width = (k.hadron + (3 + k.tau) * k.lepton + nu * c.nu_ratio.value * k.lepton) / 1000;
  const peak = ((12 * Math.PI * (k.lepton / 1000) * (k.hadron / 1000)) / (c.mass.value * width) ** 2) * k.hbarc2;
  return { width, peak };
}

/** A Breit-Wigner peak with an s-dependent width: no photon radiation. nb at energy `e` (GeV). */
export function pole(e, { mass, width, peak }) {
  const s = e * e;
  const g2 = width * width;
  return (peak * s * g2) / ((s - mass * mass) ** 2 + (s * s * g2) / (mass * mass));
}

/**
 * The same peak as measured, with photons radiated by the beams before they collide:
 * the integral over x (the fraction of s carried off) of pole(s(1-x)) G(x), from 0 to xmax.
 * Substituting u = x^beta removes the singularity at x = 0. Simpson's rule in `steps` (even):
 * 200 is within one part in a million of 4000 for every curve the page can draw.
 */
export function radiated(e, shape, k, steps = 200) {
  const L = Math.log((e * e) / (k.me * k.me));
  const beta = ((2 * k.alpha) / Math.PI) * (L - 1);
  const delta = 1 + (k.alpha / Math.PI) * (1.5 * L + Math.PI ** 2 / 3 - 2);
  const top = k.xmax ** beta;
  const h = top / steps;
  let sum = 0;
  for (let i = 0; i <= steps; i += 1) {
    const x = (i * h) ** (1 / beta);
    const weight = i === 0 || i === steps ? 1 : i % 2 ? 4 : 2;
    sum += weight * pole(e * Math.sqrt(1 - x), shape) * (delta - ((2 - x) * x ** (1 - beta)) / 2);
  }
  return (sum * h) / 3;
}

const shapeFor = (data, inputs, kind, nu) => {
  const c = caseOf(data, inputs.case);
  return kind === 'measured'
    ? { mass: c.mass.value, width: c.width.value, peak: inputs.sigma }
    : { mass: c.mass.value, ...prediction(data, nu ?? inputs.nu, c.id) };
};

/**
 * Points {e, sigma} of one curve. kind 'predicted' (for `nu` species, else the inputs' zp4) or
 * 'measured' (the inputs' peak with the case's width); `radiation` false removes the photons.
 */
export function curve(data, inputs, { kind = 'predicted', nu, radiation = true, step = 0.05,
  from = PLOT_RANGE.from, to = PLOT_RANGE.to } = {}) {
  const k = constants(data);
  const shape = shapeFor(data, inputs, kind, nu);
  const n = Math.round((to - from) / step);
  return Array.from({ length: n + 1 }, (_, i) => {
    const e = from + (i * (to - from)) / n;
    return { e, sigma: radiation ? radiated(e, shape, k) : pole(e, shape) };
  });
}

/** The root-mean-square difference, in percent, between a radiated curve and the points. */
export function pointsMismatch(data, inputs, { kind = 'predicted', nu } = {}) {
  const k = constants(data);
  const shape = shapeFor(data, inputs, kind, nu);
  const squares = data.points.rows.map((p) => (radiated(p.energy, shape, k) / p.sigma - 1) ** 2);
  return 100 * Math.sqrt(squares.reduce((a, b) => a + b, 0) / squares.length);
}

/** The highest point of the predicted curve as measured, nb. It lies just above the Z mass. */
export function radiatedTop(data, inputs, nu) {
  const mass = caseOf(data, inputs.case).mass.value;
  return Math.max(...curve(data, inputs, { nu, step: 0.01, from: mass - 0.2, to: mass + 0.4 }).map((p) => p.sigma));
}

/** Everything the page prints for these inputs. A pull is (predicted - measured) / measured error. */
export function result(data, inputs) {
  const c = caseOf(data, inputs.case);
  const counted = count(data, inputs);
  const predicted = prediction(data, inputs.nu, c.id);
  return {
    ...counted,
    predicted,
    peakPull: (predicted.peak - inputs.sigma) / c.peak.error,
    widthPull: (predicted.width - c.width.value) / c.width.error,
    luminosityShift: luminosityShift(c.peak.value, inputs.sigma),
    perNeutrino: {                                   // what one species more than zp4 changes
      peak: prediction(data, inputs.nu + 1, c.id).peak - predicted.peak,
      width: prediction(data, inputs.nu + 1, c.id).width - predicted.width,
    },
    pointsRms: pointsMismatch(data, inputs),
    published: { n: c.published.value, error: c.published.error },
    changed: inputs.sigma !== c.peak.value || inputs.ratio !== c.ratio.value,
  };
}

// ---------------------------------------------------------------------------
// "Download the numbers"
// ---------------------------------------------------------------------------

const row = (section, name, value, unit, node) => ({
  section, name, value, unit,
  source: node ? node.sources.join(' ') : '',
  quote: node ? node.quote : '',
  locator: node ? node.locator : '',
});

/** Plain rows {section, name, value, unit, source, quote, locator}, sections input, output, published, curve. */
export function downloadRows(data, inputs) {
  const c = caseOf(data, inputs.case);
  const out = result(data, inputs);
  const rows = [
    row('input', 'published case', c.label, ''),
    row('input', 'peak hadronic cross-section', inputs.sigma, 'nb'),
    row('input', 'ratio of hadronic to leptonic decays', inputs.ratio, ''),
    row('input', 'neutrino species of the drawn prediction', inputs.nu, ''),
    row('output', 'number of light neutrino species', out.n, ''),
    row('output', 'its standard error', out.error, ''),
    row('output', 'error from the cross-section alone', out.parts.peak, ''),
    row('output', 'error from the ratio alone', out.parts.ratio, ''),
    row('output', 'error from the Z mass alone', out.parts.mass, ''),
    row('output', 'error from the Standard Model width ratio alone', out.parts.nu_ratio, ''),
    row('output', 'predicted total width', out.predicted.width, 'GeV'),
    row('output', 'predicted peak cross-section, no photon radiation', out.predicted.peak, 'nb'),
    row('output', 'predicted peak cross-section as measured, with photon radiation', radiatedTop(data, inputs, inputs.nu), 'nb'),
    row('output', 'root-mean-square distance of that curve from the OPAL points', out.pointsRms, '%'),
    row('output', 'equivalent change of luminosity from the published case', out.luminosityShift, '%'),
  ];
  const published = (name, node, unit = node.unit ?? '') => {
    rows.push(row('published', name, node.value, unit, node));
    if (node.error != null) rows.push(row('published', `${name}, standard error`, node.error, unit, node));
  };
  for (const [key, name] of [['mass', 'Z mass'], ['width', 'Z total width'], ['peak', 'peak hadronic cross-section'],
    ['ratio', 'ratio of hadronic to leptonic decays'], ['nu_ratio', 'Standard Model neutrino to lepton width'],
    ['published', 'number of light neutrino species']]) published(name, c[key]);
  c.correlations.order.forEach((a, i) => c.correlations.order.slice(0, i).forEach((b, j) => {
    rows.push(row('published', `correlation ${a} with ${b}`, c.correlations.rows[i][j], '', c.correlations));
  }));
  for (const [key, node] of Object.entries(data.facts)) published(key.replaceAll('_', ' '), node);
  for (const [key, node] of Object.entries(data.comparisons)) published(`comparison: ${key.replaceAll('_', ' ')}`, node);
  for (const [key, node] of Object.entries(data.formulae)) rows.push(row('published', `formula: ${key}`, node.note, '', node));
  for (const p of data.points.rows) {
    const what = `${data.points.experiment} ${p.year} ${p.sample} at ${p.energy} GeV`;
    rows.push(row('published', what, p.sigma, 'nb', p), row('published', `${what}, statistical error`, p.error, 'nb', p));
  }
  // Every curve the page draws, each saying whether photon radiation is in it.
  const drawn = [...new Set([inputs.nu, ...COMPARED])].map((nu) => [`predicted for ${nu} species, with photon radiation,`, { nu }]);
  drawn.push([`predicted for ${inputs.nu} species, no photon radiation,`, { radiation: false }],
    ['from the peak of the inputs, with photon radiation,', { kind: 'measured' }]);
  for (const [name, options] of drawn) {
    for (const p of curve(data, inputs, { ...options, step: 0.1 })) rows.push(row('curve', `${name} at ${p.e.toFixed(1)} GeV`, p.sigma, 'nb'));
  }
  return rows;
}
