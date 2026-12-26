// Tell a kaon from a pion by timing it: the time a particle of known momentum takes to reach a
// timing layer, and how far apart two kinds of particle arrive in units of the clock's resolution.
// Pure functions of data/atlas/models/time-of-flight.json and the visitor's inputs; no DOM.
//
// DESIGN NOTE (stage 1; the page is stage 2, at /atlas/view/time-of-flight, amendment A66).
//
// Controls (CONTROLS below; the inputs object has the same names). Defaults come from the data
// (defaultInputs): the published case, ALICE in LHC Run 2.
//   tf1 momentum    GeV/c, 0.2 to 10, default 3 (ALICE's published pion-kaon limit).
//   tf2 path        flight path, m, 0.5 to 15, default 3.7.
//   tf3 resolution  one particle's total time resolution, ps, 10 to 200, default 56.
//   tf4 pair        'pik' (pion and kaon) or 'kp' (kaon and proton), default 'pik'.
// PRESETS gives the three buttons (ALICE Run 2, ALICE Run 1, STAR).
//
// The page draws: two arrival-time peaks (peaks(): two equal Gaussians of width = resolution,
// centred on the two flight times), with the gap in ps and in standard deviations, and words
// for "identified" (at least identified_sigma = 3) or not, with the fraction taken for the other
// kind by a cut half-way (mistaken(): 6.7 % at 3 sigma). Beside it the momentum up to which this
// layer separates the pair (reachMomentum()), the resolution and the path that would reach 3 sigma
// at the chosen momentum, and the fraction of each kind that has not decayed on the way. A table
// is the text alternative. The page must say the threshold, 3 standard deviations. Where the
// momentum is below minimumPt() and the path is ALICE's, it says a track at right angles to the
// beam curls up in ALICE's field and never arrives. The walk-in ALICE model has this layer as
// `tof` (inner radius 370 cm): link to /atlas/view/model/alice with it picked out; a particle
// drawn flying there is an illustration and needs its badge.
//
// Illustrative, and the page must show a badge saying so: "Ideal bell curves of equal size on a
// straight path from the collision point: not data."
//
// How far the published case is from the papers' own numbers. The simple model gives, at each
// published momentum limit (identified = 3 sigma):
//   ALICE Run 2, 56 ps, 3.7 m: pi/K 3 GeV/c is 2.73 sigma (model reach 2.86, 5 % low);
//                              K/p 5 GeV/c is 2.78 sigma (model reach 4.81, 4 % low).
//   ALICE Run 1, 80 ps:        pi/K 2.5 GeV/c is 2.74 sigma (reach 2.39, 4 % low);
//                              K/p 4 GeV/c is 3.02 sigma (reach 4.01).
//   STAR, 100 ps, 2.2 m:       pi/K 1.6 GeV/c is 3.14 sigma (reach 1.64, 2 % high);
//                              (pi+K)/p 3.0 GeV/c is 2.52 sigma (reach 2.74, 9 % low).
// At the default the tool therefore says "2.73, just short of 3" where ALICE says it separates the
// pair: the page puts ALICE's published limit beside that verdict. Reasons for the gaps: the papers
// do not print the number of sigma behind their limits; "about 3.7 m" is the radius, and a track of
// the same TOTAL momentum at an angle flies further (1.13 times at eta = 0.5); real analyses use
// fits, not one cut. For STAR, whose limits are in TRANSVERSE momentum, an angle works the other way
// (more total momentum, so less separation), and the 105 ps its runs had gives 1.60 and 2.67 GeV/c:
// its (pi+K)/p limit stays about 10 % above the model, and the paper gives no criterion to explain it.
//
// One published sentence is NOT reproduced: ALICE (arXiv:1402.4476, section 7.5) says Run 1's TOF
// gives more than 3 sigma up to 3 GeV/c (pi/K) and 5 GeV/c (K/p) in transverse momentum, |eta| < 0.5.
// This model gives 1.9 sigma at both. Transverse momentum does not explain it (it lowers the model's
// figure). The paper's own Figure 46 disagrees with the sentence and agrees with the model: read by
// eye, its TOF curves cross 3 sigma near 2.5 and 4 GeV/c and are near 2 sigma at 3 and 5 GeV/c. The
// page lists this (facts alice_three_sigma_pt_*, with their notes).
//
// Where the simple model stops. Low momentum: the curled path in 0.5 T is longer than the straight
// one by 0.1 % at 3 GeV/c, 1 % at 1, 6 % at 0.5 and 28 % at 0.3 GeV/c, and below 0.28 (ALICE prints
// 0.3) the track never arrives; slow kaons and protons also lose speed in the material, or stop. So
// below about 0.5 GeV/c the times are only a guide. Large separations: beyond about 8 sigma the share
// "taken for the other kind" is set by tails and wrong matches, not by the bell curve: print "less
// than 0.01 %", never the tiny computed number. The resolution is measured near 1 GeV/c for pions
// (Run 1) and is held constant here at every momentum.
//
// What the simple model leaves out (the page lists these): the curl of the track in the magnetic
// field (and so the longer path); tracks at an angle to the beam; the event start time as its own
// term (it is inside the one resolution figure, and worsens when few tracks reach the layer);
// resolution tails and wrong matches of track and hit; unequal numbers of pions, kaons and
// protons (a rare kaon beside many pions needs more than 3 sigma); energy loss in the material;
// other methods the experiment combines with timing (energy loss, Cherenkov light).
//
// Formulae: t = L / (beta c), beta = p / sqrt(p^2 + m^2) (p in GeV/c, m in GeV/c^2), and the
// surviving fraction exp(-L m / (p c tau)). First-year relativity; nothing else is used.

export const PAIRS = Object.freeze({
  pik: Object.freeze(['pion', 'kaon']),
  kp: Object.freeze(['kaon', 'proton']),
});
export const SPECIES_NAMES = Object.freeze({ pion: 'pion', kaon: 'kaon', proton: 'proton' });

export const CONTROLS = Object.freeze({
  momentum: { key: 'tf1', label: 'Momentum', unit: 'GeV/c', min: 0.2, max: 10, step: 0.01 },
  path: { key: 'tf2', label: 'Flight path', unit: 'm', min: 0.5, max: 15, step: 0.1 },
  resolution: { key: 'tf3', label: 'Time resolution', unit: 'ps', min: 10, max: 200, step: 1 },
  pair: { key: 'tf4', label: 'Particles', unit: '', values: Object.freeze(Object.keys(PAIRS)) },
});

// Each preset names the facts it takes; no number is written here.
export const PRESETS = Object.freeze([
  { id: 'alice-run2', label: 'ALICE, LHC Run 2', path: 'alice_path', resolution: 'alice_resolution_run2',
    reach: { pik: 'alice_reach_pik_run2', kp: 'alice_reach_kp_run2' } },
  { id: 'alice-run1', label: 'ALICE, LHC Run 1', path: 'alice_path', resolution: 'alice_resolution_run1',
    reach: { pik: 'alice_reach_pik_run1', kp: 'alice_reach_kp_run1' } },
  { id: 'star', label: 'STAR at RHIC', path: 'star_path', resolution: 'star_resolution',
    reach: { pik: 'star_reach_pik', kp: 'star_reach_kp' } },
]);

const METRES = { m: 1, cm: 0.01 };
const value = (data, key) => data.facts[key].value;
const metres = (data, key) => value(data, key) * METRES[data.facts[key].unit];
const gev = (data, species) => value(data, `mass_${species}`) / 1000;

/** A preset's inputs for one pair, at its published momentum limit. */
export function presetInputs(data, id, pair = 'pik') {
  const preset = PRESETS.find((p) => p.id === id);
  return {
    momentum: value(data, preset.reach[pair]), path: metres(data, preset.path),
    resolution: value(data, preset.resolution), pair,
  };
}

export const defaultInputs = (data) => presetInputs(data, PRESETS[0].id);

/** Every input inside its control's range; anything unreadable becomes the default. */
export function normaliseInputs(data, raw = {}) {
  const pair = Object.hasOwn(PAIRS, raw.pair) ? raw.pair : 'pik';
  const initial = defaultInputs(data);
  const out = { pair };
  for (const name of ['momentum', 'path', 'resolution']) {
    const { min, max } = CONTROLS[name];
    const given = raw[name];
    const n = given === undefined || given === null || given === '' ? NaN : Number(given);
    out[name] = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : initial[name];
  }
  return out;
}

/** Speed as a fraction of c. */
export function beta(data, species, momentum) {
  return momentum / Math.hypot(momentum, gev(data, species));
}

/** Time from the collision to the layer, ps. */
export function flightTime(data, species, momentum, path) {
  return (path / (beta(data, species, momentum) * value(data, 'speed_of_light'))) * 1e12;
}

/** How much later the heavier of the pair arrives, ps. */
export function timeGap(data, { momentum, path, pair }) {
  const [light, heavy] = PAIRS[pair];
  return flightTime(data, heavy, momentum, path) - flightTime(data, light, momentum, path);
}

/** The gap in units of one particle's time resolution. */
export function separation(data, inputs) {
  return timeGap(data, inputs) / inputs.resolution;
}

// The complementary error function (Numerical Recipes' rational fit, error below 1.2e-7).
function erfc(x) {
  const t = 1 / (1 + 0.5 * Math.abs(x));
  const poly = -x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418
    + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587
      + t * (-0.82215223 + t * 0.17087277))))))));
  const r = t * Math.exp(poly);
  return x >= 0 ? r : 2 - r;
}

/** Of equal numbers of the two, the share on the wrong side of a cut half-way between. */
export function mistaken(sigmas) {
  return 0.5 * erfc(sigmas / 2 / Math.SQRT2);
}

/** The momentum at which the pair is `sigmas` apart (the gap falls as the momentum rises), GeV/c. */
export function reachMomentum(data, inputs, sigmas = value(data, 'identified_sigma')) {
  let low = 1e-3;
  let high = 1e3;
  for (let i = 0; i < 100; i += 1) {
    const mid = Math.sqrt(low * high);
    if (separation(data, { ...inputs, momentum: mid }) > sigmas) low = mid;
    else high = mid;
  }
  return Math.sqrt(low * high);
}

/** The time resolution that would put the pair `sigmas` apart, ps. */
export function neededResolution(data, inputs, sigmas = value(data, 'identified_sigma')) {
  return timeGap(data, inputs) / sigmas;
}

/** The flight path that would put the pair `sigmas` apart, m. */
export function neededPath(data, inputs, sigmas = value(data, 'identified_sigma')) {
  return (inputs.path * sigmas) / separation(data, inputs);
}

/** The share that has not decayed after `path` metres. The proton does not decay. */
export function survival(data, species, momentum, path) {
  if (species === 'proton') return 1;
  const decayLength = (momentum / gev(data, species)) * value(data, 'speed_of_light')
    * value(data, `lifetime_${species}`);
  return Math.exp(-path / decayLength);
}

/** The least transverse momentum (GeV/c) whose circle in ALICE's field is as wide as the path:
 * p_T = e B R with R = path / 2, which in GeV/c, T and m is c B path / 2 / 1e9. */
export function minimumPt(data, path) {
  return (value(data, 'speed_of_light') * value(data, 'alice_field') * path) / 2 / 1e9;
}

/** Everything the page shows. `reachesLayer` is null away from ALICE's path: no field to use. */
export function results(data, inputs) {
  const [light, heavy] = PAIRS[inputs.pair];
  const sigmas = separation(data, inputs);
  return {
    species: [light, heavy],
    times: [light, heavy].map((s) => flightTime(data, s, inputs.momentum, inputs.path)),
    gap: timeGap(data, inputs),
    sigmas,
    identified: sigmas >= value(data, 'identified_sigma'),
    mistaken: mistaken(sigmas),
    reach: reachMomentum(data, inputs),
    neededResolution: neededResolution(data, inputs),
    neededPath: neededPath(data, inputs),
    survival: [light, heavy].map((s) => survival(data, s, inputs.momentum, inputs.path)),
    reachesLayer: inputs.path === metres(data, 'alice_path')
      ? inputs.momentum >= minimumPt(data, inputs.path) : null,
  };
}

/** The two peaks, for the drawing: time after the lighter particle's arrival (ps) against the
 * density of each (per ps, each of unit area). When the peaks are far apart the points are kept
 * close to each of them, so that neither slips between two samples. */
export function peaks(data, inputs, points = 241) {
  const gap = timeGap(data, inputs);
  const s = inputs.resolution;
  const bell = (x) => Math.exp(-0.5 * (x / s) ** 2) / (s * Math.sqrt(2 * Math.PI));
  const spans = gap > 8 * s ? [[-4 * s, 4 * s], [gap - 4 * s, gap + 4 * s]] : [[-4 * s, gap + 4 * s]];
  const n = Math.ceil(points / spans.length);
  return {
    centres: [0, gap],
    points: spans.flatMap(([from, to]) => Array.from({ length: n }, (_, i) => {
      const t = from + ((to - from) * i) / (n - 1);
      return { t, light: bell(t), heavy: bell(t - gap) };
    })),
  };
}

/** What the address holds: only what differs from the published case, to three decimals.
 * `null` when nothing does. */
export function tidy(data, view = {}) {
  const initial = defaultInputs(data);
  const all = normaliseInputs(data, view || {});
  const out = {};
  for (const name of Object.keys(CONTROLS)) {
    if (view?.[name] === undefined || view[name] === null || view[name] === '') continue;
    const v = name === 'pair' ? all.pair : Math.round(all[name] * 1000) / 1000;
    if (v !== initial[name]) out[name] = v;
  }
  return Object.keys(out).length ? out : null;
}

/** Slower than this (GeV/c) the straight path is only a guide: twice the momentum that curls up
 * in ALICE's field, below which the curled path is several per cent longer. */
export const guideBelow = (data) => 2 * minimumPt(data, metres(data, 'alice_path'));

/** The presets whose layer (path and resolution) the inputs are on, with the published limit. */
export function publishedFor(data, inputs) {
  return PRESETS.filter((p) => metres(data, p.path) === inputs.path
    && value(data, p.resolution) === inputs.resolution)
    .map((p) => ({ id: p.id, label: p.label, fact: p.reach[inputs.pair], reach: value(data, p.reach[inputs.pair]) }));
}

/** What a reader of the downloaded outputs must know where the straight path fails; '' elsewhere. */
function caution(data, inputs, r) {
  if (r.reachesLayer === false) return 'A track at right angles to the beam curls up in ALICE\u2019s field and never arrives: this is what a straight path would give.';
  return inputs.momentum < guideBelow(data)
    ? 'Only a guide at this low momentum: a real track curls, and slow particles lose speed or stop on the way.' : '';
}

/** Below this share the bell curve no longer decides what is mistaken: never print the number. */
export const LEAST_SHARE = 1e-4;

/** "Download the numbers": inputs, outputs and every published value, as plain objects. */
export function downloadRows(data, rawInputs) {
  const inputs = normaliseInputs(data, rawInputs);
  const r = results(data, inputs);
  const warned = caution(data, inputs, r);
  const row = (kind, name, v, unit = '', note = kind === 'output' ? warned : '') => ({ kind, name, value: v, unit, source: '', paper: '', quote: '', locator: '', note });
  const tails = r.mistaken < LEAST_SHARE;
  const threshold = `Identified means at least ${data.facts.identified_sigma.display}.`;
  const rows = Object.entries(CONTROLS).map(([name, c]) => row('input', c.label,
    name === 'pair' ? PAIRS[inputs.pair].join(' and ') : inputs[name], c.unit));
  r.species.forEach((s, i) => {
    rows.push(row('output', `Flight time, ${s}`, r.times[i], 'ps'));
    rows.push(row('output', `Share not decayed on the way, ${s}`, r.survival[i]));
  });
  rows.push(
    row('output', 'Time gap', r.gap, 'ps'),
    row('output', 'Separation', r.sigmas, 'standard deviations'),
    row('output', 'Share taken for the other kind (equal numbers, cut half-way)', tails ? `less than ${LEAST_SHARE}` : r.mistaken, '',
      tails ? `${warned} So far apart, long tails and wrong matches decide this, not the bell curve.`.trim() : warned),
    row('output', 'Momentum up to which the pair is identified', r.reach, 'GeV/c', threshold),
    row('output', 'Resolution needed to identify at this momentum', r.neededResolution, 'ps', `${threshold} ${warned}`.trim()),
    row('output', 'Flight path needed to identify at this momentum', r.neededPath, 'm', `${threshold} ${warned}`.trim()),
  );
  for (const [key, fact] of Object.entries(data.facts)) {
    rows.push({
      kind: 'published', name: key, value: fact.value, unit: fact.unit,
      source: fact.sources.join(' '), paper: fact.sources.map((id) => data.references[id]).join('; '),
      quote: fact.quote, locator: fact.locator, note: fact.note,
    });
  }
  return rows;
}
