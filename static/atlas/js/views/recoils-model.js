// recoils-model.js — the physics of "Would a dark-matter detector have seen it"
// (/atlas/view/recoils). Pure functions of data (models/recoils.json) and the visitor's inputs.
// No DOM: it is tested in Node (tests/test_atlas_recoils.py).
//
// DESIGN NOTE FOR THE PAGE (stage 2)
// Controls (address keys wr1..wr6, listed with ranges and defaults in data.controls):
//   wr1 WIMP mass 5 to 10 000 GeV/c2 (log), 36     wr2 cross-section per nucleon 1e-49 to 1e-43 cm2 (log), 9.2e-48
//   wr3 exposure 1 to 100 000 tonne days (log), 330  wr4 recoil energy with half efficiency 0.5 to 20 keV, 5.5
//   wr5 target xenon, argon or germanium, xenon    wr6 galactic escape speed 450 to 650 km/s, 544
// Draw:
//   1. spectrum(): recoils per keV for the exposure, two lines, "all recoils" and "kept by the detector"
//      (the gap is the efficiency); log y; its table is the text alternative.
//   2. summary(): expected events, chance of seeing none, the cross-section a count of zero would exclude.
//   3. The published plot of 90% limits (LZ 2022 from data.curve) with the visitor's point on it, the
//      counting curve from limitCurve() and the same curve scaled once at 36 GeV/c2 (summary().scale).
//      Print BOTH the unscaled and the scaled result, and the ratio summary().scale.ratio.
// Illustrative, and the page must say so with a visible badge ("counting estimate, not the LZ analysis"):
//   a smoothed-step efficiency whose plateau, widths and upper edge were read by eye from a figure
//   (data.choices); the standard halo, a smooth Maxwellian; for argon and germanium the LZ xenon
//   efficiency is reused (no such detector is being described; say "a detector like LZ made of ...");
//   no background.
// What this leaves out: background and its discrimination by signal size; energy resolution and
//   fluctuations near threshold; the likelihood fit and the power constraint; the Earth's motion through
//   the year; isotopes (one average mass number); spin-dependent and unequal proton and neutron couplings;
//   halo substructure.
// Where the simple model stops, at the ends of the controls (the page must say so):
//   large exposure: background is taken as zero, but it grows with exposure, and at thousands of tonne days
//     neutrinos from the Sun and the atmosphere recoil too; a real limit then improves more slowly than
//     1/exposure. LZ itself had 335 events in its search window.
//   low mass, high threshold: every recoil can lie below the threshold (5 GeV/c2 on xenon gives at most about
//     3 keV), so the count rests on the tail of the drawn efficiency and on the escape speed. LZ's published
//     curve starts at 9 GeV/c2: below it `published` is null. A limit weaker than 1e-38 cm2 is given as null.
//   threshold: moving it shifts only the rise of the efficiency; the upper edge stays at LZ's search window
//     (54 keV), which costs argon and germanium many of their harder recoils from heavy particles.
//   many events: chanceOfNone becomes 0 in floating point above about 745 events; print "less than ...".
//   The first view sits ON the published limit: 9.2e-48 is the paper's rounding of the curve's 9.17e-48, so
//     excludedByPublished is true there by rounding only; say "at the limit", not "excluded".
// How far the published case is from the paper, and why: with LZ's exposure, threshold and halo, the count
//   at 36 GeV/c2 and 9.2e-48 cm2 is 1.62 events, while seeing none excludes 2.30, so this estimate excludes
//   1.43 times LZ's number (summary().scale.ratio). The rate is not what differs: at LZ's own limit the
//   events computed here are 1.36, 1.61, 3.7, 4.6 and 4.5 at 21, 36, 110, 1008 and 10 000 GeV/c2, close to
//   the number of events LZ's Figure S1 gives as its limit (about 1.3, 1.6, 3.6, 4.5, 4.5, read by eye; the
//   paper prints no table of it). The statistics differ: LZ does not count, it fits signal size and light
//   against charge on top of the background.
//   - Between 13 and 36 GeV/c2 the paper says background fluctuations gave a limit "substantially smaller
//     than the median expected limit"; LZ then held it at one sigma below that median (the power
//     constraint). That is how LZ's limit is fewer than the 2.3 events a zero count can exclude: at
//     36 GeV/c2 LZ's best limit is partly a lucky fluctuation. Its median expected limit has its minimum at
//     1.9e-47 cm2 (43 GeV/c2), which is weaker than this estimate.
//   - At high mass LZ's limit is about 4.5 events, more than 2.3, because background is there.
//   So the curve scaled at 36 GeV/c2 is above LZ's by up to 1.31 from 9 to 32 GeV/c2 (1.22 from 19), below it
//   from 40 GeV/c2, and falls to 0.35 of it (within a factor of 3) by 1000 GeV/c2. Its lowest point is at
//   45 GeV/c2 (LZ: 36 observed, 43 median expected) and is very flat: within 3% from 38 to 55. The page must
//   say all this.

export const ZERO_EVENT_90 = Math.log(10);   // Poisson: exp(-N) = 0.1 at 90% confidence
const STEPS = 400;                           // midpoints of the energy integral

/** Standard error function to about 1e-12: series below 3, continued fraction above. */
export function erf(x) {
  const a = Math.abs(x);
  if (a > 6) return Math.sign(x);
  let y;
  if (a < 3) {
    let term = a;
    let total = a;
    for (let n = 1; n < 80; n += 1) {
      term *= -(a * a) / n;
      total += term / (2 * n + 1);
      if (Math.abs(term) < 1e-17) break;
    }
    y = (2 / Math.sqrt(Math.PI)) * total;
  } else {
    let f = 0;
    for (let n = 60; n > 0; n -= 1) f = (n / 2) / (a + f);
    y = 1 - Math.exp(-a * a) / Math.sqrt(Math.PI) / (a + f);
  }
  return Math.sign(x) * y;
}

const value = (data, key) => data.facts[key].value;

export function defaults(data) {
  return Object.fromEntries(data.controls.map((c) => [c.id, c.default]));
}

/** Inputs with anything missing, unreadable or out of range put back inside the controls. */
export function clampInputs(data, given = {}) {
  const out = {};
  for (const c of data.controls) {
    const raw = given[c.id];
    if (c.options) out[c.id] = c.options.includes(raw) ? raw : c.default;
    else {
      const n = raw === undefined || raw === null || raw === '' ? NaN : Number(raw);
      out[c.id] = Number.isFinite(n) ? Math.min(c.max, Math.max(c.min, n)) : c.default;
    }
  }
  return out;
}

/** Speed of the Earth through the halo on 9 March, km/s: rotation + Sun's own motion + Earth's orbit. */
export function earthSpeed(data) {
  const r = value(data, 'sun_peculiar_r') + value(data, 'earth_r');
  const phi = value(data, 'halo_v0') + value(data, 'sun_peculiar_phi') + value(data, 'earth_phi');
  const theta = value(data, 'sun_peculiar_theta') + value(data, 'earth_theta');
  return Math.hypot(r, phi, theta);
}

/** Mean inverse speed, the integral of f(v)/v above vmin, in s/km, for a Maxwellian of width v0 cut at
 *  vesc and seen from an observer moving at vE (McCabe, arXiv:1005.0579, appendix B, with beta = 0). */
export function meanInverseSpeed(vmin, vE, v0, vesc) {
  const x = vmin / v0;
  const y = vE / v0;
  const z = vesc / v0;
  if (x >= y + z) return 0;
  const tail = (2 / Math.sqrt(Math.PI)) * Math.exp(-z * z);
  const norm = erf(z) - tail * z;
  const inside = x < z - y
    ? erf(x + y) - erf(x - y) - 2 * y * tail
    : erf(z) - erf(x - y) - (y + z - x) * tail;
  return Math.max(0, inside) / (2 * norm * y * v0);
}

/** Masses of the nucleus and of the reduced systems, MeV/c2. */
export function kinematics(data, inputs) {
  const A = data.targets[inputs.target].atomic_mass.value;
  const nucleus = A * value(data, 'atomic_mass_unit');
  const wimp = inputs.mass * 1000;
  const nucleon = value(data, 'proton_mass');
  return {
    A, nucleus, wimp,
    reducedNucleus: (wimp * nucleus) / (wimp + nucleus),
    reducedNucleon: (wimp * nucleon) / (wimp + nucleon),
  };
}

/** Slowest WIMP that can give a nucleus the recoil energy E (keV): km/s. */
export function minimumSpeed(data, inputs, energy) {
  const k = kinematics(data, inputs);
  const c = value(data, 'speed_of_light') / 1000;
  return c * Math.sqrt((k.nucleus * energy * 1e-3) / 2) / k.reducedNucleus;
}

/** Helm form factor squared with the Lewin-Smith parameters (McCabe, equation 4). */
export function formFactor2(data, inputs, energy) {
  const k = kinematics(data, inputs);
  const q = Math.sqrt(2 * k.nucleus * energy * 1e-3) / value(data, 'hbar_c');   // 1/fm
  if (q <= 0) return 1;
  const c = value(data, 'helm_c_coefficient') * Math.cbrt(k.A) - value(data, 'helm_c_offset');
  const a = value(data, 'helm_surface');
  const s = value(data, 'helm_skin');
  const R = Math.sqrt(c * c + (7 / 3) * Math.PI * Math.PI * a * a - 5 * s * s);
  const x = q * R;
  const j1 = x < 1e-3 ? x / 3 : (Math.sin(x) / x - Math.cos(x)) / x;
  return ((3 * j1) / x) ** 2 * Math.exp(-((q * s) ** 2));
}

/** Recoils per tonne, per day, per keV, at energy E (keV), before any detector:
 *  dR/dE = rho sigma_n A^2 F^2 eta / (2 m_chi mu_n^2). */
export function rate(data, inputs, energy) {
  const k = kinematics(data, inputs);
  const c = value(data, 'speed_of_light');
  const joulesPerEV = value(data, 'electron_charge');
  const kg = (mev) => (mev * 1e6 * joulesPerEV) / (c * c);
  const number = (value(data, 'halo_density') * 1000 / k.wimp) * 1e6;           // WIMPs per m3
  const sigma = inputs.sigma * 1e-4;                                              // m2
  const eta = meanInverseSpeed(minimumSpeed(data, inputs, energy), earthSpeed(data),
    value(data, 'halo_v0'), inputs.vesc) / 1000;                                  // s/m
  const perKgSecondJoule = (number * sigma * k.A * k.A * formFactor2(data, inputs, energy) * eta)
    / (2 * kg(k.reducedNucleon) ** 2);
  return perKgSecondJoule * (1000 * joulesPerEV) * 86400 * 1000;                  // per keV, day, tonne
}

/** Chance that the detector keeps a recoil of energy E: a smoothed step up in ln E (half at the
 *  threshold, nothing at zero energy) to a plateau, and a smoothed step down at the upper edge of the
 *  search window. */
export function efficiency(data, inputs, energy) {
  if (energy <= 0) return 0;
  const v = (key) => data.choices[key].value;
  const plateau = v('efficiency_plateau');
  const width = v('efficiency_low_width');
  const below = (u) => 0.5 * (1 + erf(u / Math.SQRT2));
  // the middle of the step, placed so that the efficiency itself is 0.5 at the threshold
  const middle = inputs.threshold * Math.exp(-width * quantile(0.5 / plateau));
  return plateau * v('nr_acceptance') * below(Math.log(energy / middle) / width)
    * below((v('efficiency_high_energy') - energy) / v('efficiency_high_width'));
}

let known = [NaN, NaN];                      // the last quantile: the integral asks for one value 400 times

/** Inverse of the normal cumulative distribution, by bisection. */
export function quantile(p) {
  if (known[0] === p) return known[1];
  let lo = -9;
  let hi = 9;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if (0.5 * (1 + erf(mid / Math.SQRT2)) < p) lo = mid; else hi = mid;
  }
  known = [p, (lo + hi) / 2];
  return known[1];
}

/** Largest recoil a halo WIMP can give, keV. */
export function maximumEnergy(data, inputs) {
  const k = kinematics(data, inputs);
  const beta = (inputs.vesc + earthSpeed(data)) / (value(data, 'speed_of_light') / 1000);
  return (2 * k.reducedNucleus ** 2 * beta * beta) / k.nucleus * 1000;
}

function upperEnergy(data, inputs) {
  const edge = data.choices.efficiency_high_energy.value + 6 * data.choices.efficiency_high_width.value;
  return Math.min(edge, maximumEnergy(data, inputs));
}

/** Expected number of events kept, for the exposure in tonne days. */
export function expectedEvents(data, inputs) {
  const top = upperEnergy(data, inputs);
  const step = top / STEPS;
  let total = 0;
  for (let i = 0; i < STEPS; i += 1) {
    const e = (i + 0.5) * step;
    total += rate(data, inputs, e) * efficiency(data, inputs, e);
  }
  return total * step * inputs.exposure;
}

/** Recoils per keV for the exposure: all of them, and those the detector keeps. */
export function spectrum(data, inputs, points = 140) {
  const top = Math.min(80, Math.max(maximumEnergy(data, inputs), 2 * inputs.threshold));
  return Array.from({ length: points }, (_, i) => {
    const energy = ((i + 0.5) * top) / points;
    const all = rate(data, inputs, energy) * inputs.exposure;
    return { energy, all, kept: all * efficiency(data, inputs, energy) };
  });
}

export const chanceOfNone = (events) => Math.exp(-events);

// Our own cut, cm2: a limit weaker than this (five orders of magnitude above the top of the cross-section
// control) rests only on the far tail of the drawn efficiency, so it is given as "cannot see".
const CANNOT_SEE = 1e-38;

/** The cross-section at which `events` would be 2.3, so that seeing none would exclude it at 90%
 *  confidence; null when the detector cannot see this mass at all. */
function limitFrom(events, sigma) {
  const limit = events > 0 ? (sigma * ZERO_EVENT_90) / events : Infinity;
  return limit < CANNOT_SEE ? limit : null;
}

export function countingLimit(data, inputs) {
  return limitFrom(expectedEvents(data, inputs), inputs.sigma);
}

/** The published curve at a mass, interpolated in log-log; null outside its range. */
export function publishedAt(data, mass) {
  const p = data.curve.points;
  if (mass < p[0][0] || mass > p[p.length - 1][0]) return null;
  const i = Math.max(1, p.findIndex((row) => row[0] >= mass));
  const [m0, s0] = p[i - 1];
  const [m1, s1] = p[i];
  const t = Math.log(mass / m0) / Math.log(m1 / m0);
  return s0 * (s1 / s0) ** t;
}

/** One number that moves the counting estimate onto the published curve, fixed once at LZ's own case
 *  (36 GeV/c2, its exposure, threshold, escape speed and xenon), whatever the visitor's controls say. */
export function scaling(data) {
  const at = { ...defaults(data), mass: value(data, 'lz_min_mass') };
  const counting = countingLimit(data, at);
  const published = publishedAt(data, at.mass);
  return { mass: at.mass, counting, published, factor: published / counting, ratio: counting / published };
}

export function logMasses(data, count = 61) {
  const c = data.controls.find((row) => row.id === 'mass');
  return Array.from({ length: count }, (_, i) => c.min * (c.max / c.min) ** (i / (count - 1)));
}

/** The exclusion curve a zero count would give with the visitor's exposure, threshold, target and
 *  escape speed: [{mass, counting, scaled}]; null where no recoil is kept. */
export function limitCurve(data, inputs, masses = logMasses(data)) {
  const { factor } = scaling(data);
  return masses.map((mass) => {
    const counting = countingLimit(data, { ...inputs, mass });
    return { mass, counting, scaled: counting === null ? null : counting * factor };
  });
}

/** Everything the page prints about the visitor's point. */
export function summary(data, inputs) {
  const events = expectedEvents(data, inputs);
  const counting = limitFrom(events, inputs.sigma);
  const scale = scaling(data);
  const published = publishedAt(data, inputs.mass);
  return {
    events,
    chanceOfNone: chanceOfNone(events),
    counting,
    scaled: counting === null ? null : counting * scale.factor,
    published,
    excludedByPublished: published === null ? null : inputs.sigma > published,
    scale,
  };
}

/** The rows of "Download the numbers": inputs, outputs, then every published value and choice used. */
export function downloadRows(data, inputs) {
  const s = summary(data, inputs);
  const row = (kind, name, val, unit, extra = {}) => ({
    kind, name, value: val === null ? '' : val, unit, source: '', quote: '', locator: '', note: '', ...extra,
  });
  const rows = data.controls.map((c) => row('input', c.name, inputs[c.id], c.unit || ''));
  rows.push(
    row('output', 'expected events', s.events, 'events'),
    row('output', 'chance of seeing none', s.chanceOfNone, ''),
    row('output', 'cross-section excluded by seeing none (90%, counting only)', s.counting, 'cm²'),
    row('output', 'the same, scaled once to the published curve', s.scaled, 'cm²'),
    row('output', 'published LZ 2022 limit at this mass', s.published, 'cm²'),
    row('output', 'counting estimate over published limit, at LZ’s own case', s.scale.ratio, ''),
  );
  for (const p of spectrum(data, inputs)) {
    rows.push(row('spectrum', `recoils per keV at ${p.energy.toPrecision(4)} keV, all`, p.all, '1/keV'));
    rows.push(row('spectrum', `recoils per keV at ${p.energy.toPrecision(4)} keV, kept`, p.kept, '1/keV'));
  }
  for (const c of limitCurve(data, inputs)) {
    rows.push(row('limit curve', `counting limit at ${c.mass.toPrecision(4)} GeV/c²`, c.counting, 'cm²'));
    rows.push(row('limit curve', `scaled limit at ${c.mass.toPrecision(4)} GeV/c²`, c.scaled, 'cm²'));
  }
  const published = (name, f) => row('published', name, f.value, f.unit, {
    source: f.sources.join(' '), quote: f.quote, locator: f.locator, note: f.note || '' });
  for (const [key, f] of Object.entries(data.facts)) rows.push(published(key, f));
  const target = data.targets[inputs.target];
  rows.push(published(`atomic mass of ${target.name.toLowerCase()}`, target.atomic_mass));
  for (const [mass, limit] of data.curve.points) {
    rows.push(row('published', `LZ 2022 90% limit at ${mass} GeV/c²`, limit, 'cm²', {
      source: data.curve.sources.join(' '), locator: data.curve.locator, note: data.curve.note,
      quote: mass === data.curve.quoted.mass ? data.curve.quoted.quote : '' }));
  }
  const held = data.power_constraint;
  rows.push(row('published', 'LZ 2022 power constraint applied between', `${held.from} to ${held.to}`, 'GeV/c²', {
    source: held.sources.join(' '), quote: held.quote, locator: held.locator, note: held.note }));
  const m = data.method;
  rows.push(row('method', m.text, null, '', { source: m.sources.join(' '), quote: m.quote, locator: m.locator }));
  for (const [key, c] of Object.entries(data.choices)) {
    rows.push(row('our choice', key, c.value, c.unit, { note: c.why }));
  }
  return rows;
}
