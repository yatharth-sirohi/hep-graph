// flavour-reach-model.js — the physics of "three muon searches, one new physics" (A60). Pure
// functions of data/atlas/models/flavour-reach.json and the visitor's inputs; no DOM. Tested in
// Node (tests/flavour_reach_model.test.mjs, run by tests/test_atlas_flavour_reach.py).
//
// THE MODEL (de Gouvea and Vogel, arXiv:1303.4097, Eqs. 2 and 3). Two operators at a time, with
// the paper's coefficients: a dipole m_mu/((1+k) L^2), shared by both, and a four-fermion term
// k/((1+k) L^2): with u and d quarks (Eq. 2, used for mu-to-e conversion) or with two electrons
// (Eq. 3, used for mu -> 3e). k (kappa) sets the mix, L (Lambda) is the scale. Every rate is
// K(k)/L^4, so the scale a search reaches is (K/B)^(1/4) for a rate B.
//   mu -> e gamma  B = 384 pi^2 A^2                                   (Kuno and Okada, Eq. 105)
//   mu -> 3e       B = 2 g^2 + g^2 + 32 (ln(m_mu^2/m_e^2) - 11/4) e^2 A^2 + (16 + 8) e A g
//                                                                     (Kuno and Okada, Eq. 117)
//   conversion     B = 2 G_F^2 m_mu^5 (A D + gp Vp + gn Vn)^2 / capture rate
//                                                             (Kitano, Koike and Okada, Eq. 14)
// with, at L = 1 GeV, A = sqrt2/(4 G_F (1+k)), g = k sqrt2/(4 G_F (1+k)), and for each quark
// g_LV = k sqrt2/(2 G_F (1+k)) (half of a left-handed quark current is vector).
// Words for the page: each search reaches a scale; the dipole gives a photon directly, the other
// term does not; a rate 10,000 times smaller reaches 10 times higher.
//
// CONTROLS (stage 2; keys fl1..fl4)
//   fl1  kappa             0.001 to 1000, logarithmic; default 0.01
//   fl2  reach of the three searches "x,y,z": B = 10^-x (mu -> e gamma), 10^-y (mu -> 3e),
//        10^-z (conversion); each 11 to 18 in steps of 0.1; default 13,15,16 (the paper's rates)
//   fl3  target nucleus    al | ti | au; default al (conversion slider only: a published limit
//        or design aim is always drawn on its own nucleus)
//   fl4  what else to draw none | limits | aims; default none
//
// THE PAGE DRAWS scale (TeV, log) against kappa (log) in TWO panels, one per Lagrangian, as the
// paper does in its Figures 2 and 3: "contact with quarks" (mu -> e gamma and conversion) and
// "contact with electrons" (mu -> e gamma and mu -> 3e). A marker at the chosen kappa, the crossing
// inside each panel, the order of the two searches in each panel, and a table. Never mu -> 3e and
// conversion on one pair of axes: they would look as if they crossed. With fl4, the current limits
// or the design aims as further curves (say which are 90% C.L. and which are single-event
// sensitivities: they are not the same thing).
//
// ILLUSTRATIVE, and the page must say so: "scale" means mass over coupling, so a weakly coupled
// new particle would be far lighter; only two operators with coefficients set by kappa; the
// mu -> 3e curve belongs to a different Lagrangian from the conversion curve, and the paper warns
// that kappa and Lambda are not the same quantity in the two (statements.kappa_not_same), so
// neither `crossings` nor `ranking` sets those two against each other.
//
// LEFT OUT: running of the operators between scales; other operators and chiralities; loop-made
// dipole and contact terms (the four-fermion term gives mu -> e gamma only through loops, so the
// scale it reaches falls as (1+k)^(-1/2) here); the mu -> 3e Lagrangian's own conversion and the quark Lagrangian's
// own mu -> 3e; only the dipole's photon is kept; overlap integrals assume neutrons spread
// like protons (method 1); the sign of dipole against contact is taken as printed (both positive).
//
// WHERE THE SIMPLE MODEL STOPS. mu -> e gamma at large kappa: the curve is the dipole of the
// Lagrangian alone, and falls without end. The paper says that the four-fermion term gives
// mu -> e gamma through loops; that part is not in the model, so the far right of that
// curve is no prediction, and the page must say so. Mid-range kappa: dipole and contact add; with the opposite
// sign (equally allowed) conversion would vanish near kappa = 0.18 on aluminium.
//
// HOW FAR FROM THE PAPER'S OWN NUMBERS (Figures 2 and 3 are vector drawings; the curves were
// measured from the PDF, calibrated on their mu -> e gamma curve; the axis marks agree)
//   mu -> e gamma, 1e-13, kappa -> 0:   2428 TeV here, 2500 in the paper's text (-3%): rounding,
//                                       the curve in the figure is the same as ours to 0.3%
//   conversion Al, 1e-16, kappa -> inf: 7302 TeV here, 7000 in the text (+4%). The figure's curve
//                                       reaches 7174 at kappa = 100 (7275 here): most of the gap is
//                                       rounding; the paper does not list its nuclear inputs
//   mu -> 3e, 1e-15, kappa -> inf:      1289 TeV here, 1800 in the text (-28%). NOT rounding. The
//     two differ and the reason is not known; the page must show both (published[].unexplained).
//     By hand from Eq. 3 as printed: the electron current is left plus right, so g4 = g6 = g with
//     (4 G_F/sqrt2) g = 1/L^2, and g1 = g2 = g3 = g5 = 0. The left-left term has two identical
//     positrons: amplitude x 2, rate x 1/2, so 2 g^2; the left-right term gives g^2. In all
//     B = 3 g^2 = 3/(8 G_F^2 L^4). "+ h.c." is the decay of the other charge and adds nothing.
//     In units of 1/(8 G_F^2 L^4 (1+k)^2) this model is 32 l e^2 + 24 e k + 3 k^2, with
//     l = ln(m_mu^2/m_e^2) - 11/4; the figure's curves are 32 l e^2 + 32 e k + 12 k^2 to 0.2%.
//     So the dipole agrees, but the figure has 4 times the contact square and 4/3 of the
//     interference. Nothing printed in the paper gives those factors, so they are not used here.

export const CHANNELS = Object.freeze(['eg', 'eee', 'conv']);
// The two Lagrangians of the paper: kappa and Lambda of one are not those of the other.
export const LAGRANGIANS = Object.freeze([
  Object.freeze({ id: 'quarks', channels: Object.freeze(['eg', 'conv']) }),       // Eq. 2, Figure 2
  Object.freeze({ id: 'electrons', channels: Object.freeze(['eg', 'eee']) }),     // Eq. 3, Figure 3
]);
export const NUCLEI = Object.freeze(['al', 'ti', 'au']);
export const SHOW = Object.freeze(['none', 'limits', 'aims']);
export const KAPPA_MIN = 0.001;
export const KAPPA_MAX = 1000;
export const EXPONENT_MIN = 11;
export const EXPONENT_MAX = 18;
export const DEFAULTS = Object.freeze({
  kappa: 0.01, reach: Object.freeze({ eg: 13, eee: 15, conv: 16 }), nucleus: 'al', show: 'none',
});
export const CHANNEL_NAMES = Object.freeze({ eg: 'µ → eγ', eee: 'µ → eee', conv: 'µ → e conversion' });

const clamp = (value, lo, hi, other) => (Number.isFinite(value) ? Math.min(hi, Math.max(lo, value)) : other);

/** The visitor's inputs, held inside the controls' ranges; anything unreadable is the default. */
export function inputsOf(raw = {}) {
  const reach = {};
  for (const c of CHANNELS) {
    const x = clamp(Number(raw.reach?.[c] ?? DEFAULTS.reach[c]), EXPONENT_MIN, EXPONENT_MAX, DEFAULTS.reach[c]);
    reach[c] = Math.round(x * 10) / 10;
  }
  return {
    kappa: clamp(Number(raw.kappa ?? DEFAULTS.kappa), KAPPA_MIN, KAPPA_MAX, DEFAULTS.kappa),
    reach,
    nucleus: NUCLEI.includes(raw.nucleus) ? raw.nucleus : DEFAULTS.nucleus,
    show: SHOW.includes(raw.show) ? raw.show : DEFAULTS.show,
  };
}

/** The branching ratio (or conversion rate) of one search at L = 1 GeV: K in B = K / L^4. */
export function rateAtUnitScale(data, channel, kappa, nucleus = DEFAULTS.nucleus) {
  const f = (key) => data.facts[key].value;
  const gf = f('fermi_constant');
  const mmu = f('muon_mass') / 1000;            // GeV
  const me = f('electron_mass') / 1000;
  const dipole = 1 / (1 + kappa);
  const contact = kappa / (1 + kappa);
  const a = (Math.SQRT2 / (4 * gf)) * dipole;   // A of -(4 G_F/sqrt2) m_mu A
  if (channel === 'eg') return f('eg_coefficient') * Math.PI ** 2 * a * a;
  if (channel === 'eee') {
    const g = (Math.SQRT2 / (4 * gf)) * contact; // g4 = g6: the electron current is a vector
    const e = Math.sqrt(4 * Math.PI * f('alpha'));
    const log = Math.log((mmu / me) ** 2) - f('eee_log_offset');
    return (f('eee_c24_coefficient') + f('eee_c34_coefficient')) * g * g
      + f('eee_photon_coefficient') * log * (e * a) ** 2
      + (f('eee_c7_coefficient') + f('eee_c9_coefficient')) * e * a * g;
  }
  if (channel !== 'conv') throw new Error(`no search called ${channel}`);
  const target = data.nuclei.find((n) => n.id === nucleus);
  if (!target) throw new Error(`no nucleus called ${nucleus}`);
  const gq = (Math.SQRT2 / (2 * gf)) * contact; // g_LV(u) = g_LV(d)
  const gp = (f('quarks_u_in_proton') + f('quarks_d_in_proton')) * gq;
  const gn = gp;                                // Eq. 18: the same count with u and d swapped
  const amplitude = a * target.d.value + gp * target.vp.value + gn * target.vn.value;
  const width = f('conv_coefficient') * gf * gf * mmu ** 5 * amplitude ** 2;       // GeV
  const capture = target.capture.value * 1e6 * f('reduced_planck') * 1e-3;         // MHz -> GeV
  return width / capture;
}

/** The scale in TeV that a search sensitive to the rate `br` reaches at this kappa. */
export function scaleTeV(data, channel, kappa, br, nucleus) {
  return (rateAtUnitScale(data, channel, kappa, nucleus) / br) ** 0.25 / 1000;
}

const rateOf = (exponent) => 10 ** -exponent;

/** One search of the visitor's settings, as a curve's recipe. */
export const searchOf = (inputs, channel) => ({
  channel, br: rateOf(inputs.reach[channel]), nucleus: channel === 'conv' ? inputs.nucleus : undefined,
});

const at = (data, search, kappa) => scaleTeV(data, search.channel, kappa, search.br, search.nucleus);

/** `n + 1` points {kappa, scale} across the kappa range, evenly in log. */
export function curve(data, search, n = 120) {
  const lo = Math.log10(KAPPA_MIN);
  const hi = Math.log10(KAPPA_MAX);
  return Array.from({ length: n + 1 }, (_, i) => {
    const kappa = 10 ** (lo + ((hi - lo) * i) / n);
    return { kappa, scale: at(data, search, kappa) };
  });
}

/** Where two searches reach the same scale, inside the kappa range: [{kappa, scale}]. */
export function crossingsOf(data, one, other) {
  const difference = (x) => Math.log(at(data, one, 10 ** x) / at(data, other, 10 ** x));
  const out = [];
  const lo = Math.log10(KAPPA_MIN);
  const step = (Math.log10(KAPPA_MAX) - lo) / 600;
  for (let i = 0; i < 600; i += 1) {
    let a = lo + i * step;
    let b = a + step;
    const fa = difference(a);
    if (fa * difference(b) >= 0) continue;
    for (let k = 0; k < 50; k += 1) {
      const m = (a + b) / 2;
      if (difference(m) * fa > 0) a = m;
      else b = m;
    }
    const kappa = 10 ** ((a + b) / 2);
    out.push({ kappa, scale: at(data, one, kappa) });
  }
  return out;
}

/** The crossings the page may mark: mu -> e gamma against each of the others. mu -> 3e against
 *  conversion is left out: their kappa and Lambda belong to different Lagrangians. */
export function crossings(data, inputs) {
  return LAGRANGIANS.map(({ id, channels: [, channel] }) => ({
    lagrangian: id,
    pair: ['eg', channel],
    points: crossingsOf(data, searchOf(inputs, 'eg'), searchOf(inputs, channel)),
  }));
}

/** For each Lagrangian, its two searches at the chosen kappa, the furthest reach first. */
export function ranking(data, inputs) {
  return LAGRANGIANS.map(({ id, channels }) => ({
    lagrangian: id,
    order: channels.map((channel) => ({ channel, scale: at(data, searchOf(inputs, channel), inputs.kappa) }))
      .sort((a, b) => b.scale - a.scale),
  }));
}

/** The published limits or design aims as searches, with their reach at this kappa. */
export function experiments(data, group, kappa) {
  return data[group].map((row) => {
    const search = { channel: row.channel, br: row.br.value, nucleus: row.nucleus };
    return { ...search, id: row.id, experiment: row.experiment, kind: row.kind, scale: at(data, search, kappa) };
  });
}

/** Each of the paper's three statements beside this module's number at that end of kappa. */
export function publishedCases(data) {
  return data.published.map((row) => {
    const kappa = row.kappa_end === 'small' ? KAPPA_MIN : KAPPA_MAX;
    const ours = scaleTeV(data, row.channel, kappa, row.br, row.nucleus);
    return { id: row.id, channel: row.channel, br: row.br, kappa, paper: row.scale.value, ours,
      difference: ours / row.scale.value - 1, unexplained: row.unexplained?.text ?? null };
  });
}

/** The rows of "Download the numbers": the inputs, the outputs and every published value used. */
export function downloadRows(data, raw) {
  const inputs = inputsOf(raw);
  const rows = [];
  const row = (section, name, value, unit, node) => rows.push({
    section, name, value, unit,
    source: node ? node.sources.join(' ') : '', locator: node?.locator ?? '', quote: node?.quote ?? '',
  });
  row('input', 'kappa', inputs.kappa, '');
  for (const c of CHANNELS) row('input', `rate reached, ${CHANNEL_NAMES[c]}`, rateOf(inputs.reach[c]), '');
  row('input', 'target nucleus', inputs.nucleus, '');
  row('input', 'also drawn', inputs.show, '');
  for (const c of CHANNELS) {
    row('output', `scale reached, ${CHANNEL_NAMES[c]}`, at(data, searchOf(inputs, c), inputs.kappa), 'TeV');
  }
  for (const { pair, points } of crossings(data, inputs)) {
    for (const p of points) {
      row('output', `kappa where ${CHANNEL_NAMES[pair[0]]} and ${CHANNEL_NAMES[pair[1]]} cross`, p.kappa, '');
      row('output', 'scale at that crossing', p.scale, 'TeV');
    }
  }
  if (inputs.show !== 'none') {
    for (const r of experiments(data, inputs.show, inputs.kappa)) {
      row('output', `scale reached, ${r.experiment} (${r.kind})`, r.scale, 'TeV');
    }
  }
  for (const c of publishedCases(data)) {
    row('output', `this model for the paper's case ${c.id}`, c.ours, 'TeV');
    if (c.unexplained) row('note', `the paper's case ${c.id}`, c.unexplained, '');
  }
  for (const [key, node] of Object.entries(data.facts)) row('published', key, node.value, node.unit, node);
  // The nuclei the numbers on screen were computed with: the chosen one and those of the rates drawn.
  const used = new Set([inputs.nucleus, 'al', ...(inputs.show === 'none' ? [] : data[inputs.show].map((r) => r.nucleus))]);
  for (const n of data.nuclei.filter((x) => used.has(x.id))) {
    for (const key of ['d', 'vp', 'vn', 'capture']) row('published', `${key}, ${n.name}`, n[key].value, n[key].unit, n[key]);
  }
  if (inputs.show !== 'none') {
    for (const r of data[inputs.show]) row('published', `rate, ${r.experiment} (${r.kind})`, r.br.value, '', r.br);
  }
  for (const r of data.published) row('published', `paper's scale, ${r.id}`, r.scale.value, r.scale.unit, r.scale);
  for (const [key, node] of Object.entries(data.statements)) row('statement', key, '', '', node);
  return rows;
}
