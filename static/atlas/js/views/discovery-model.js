// discovery-model.js — the arithmetic of "Watch a discovery grow" (views/discovery.js). No DOM:
// it is tested in Node (tests/test_atlas_discovery.py).
//
// THE TOY  Events are MADE UP, for one of three discoveries: the Higgs boson (four-lepton mass),
// the Z (electron-pair mass) or the W (electron transverse energy). Two streams of events arrive as
// data is collected, each a Poisson process in the integrated luminosity L (fb^-1 for the Higgs,
// nb^-1 for the W and Z): a background flat over the plot, and a signal with a Gaussian shape about
// the mass, or, for the W, the edge-shaped spectrum of a two-body decay. Their rates are fixed by
// the numbers of models/discovery-<key>.json. The same seed gives the same events; switching the
// signal off removes only the signal events.
//
// SIGNIFICANCE  For a counting experiment with a background taken as exactly known: p is the Poisson
// probability that background alone gives n or more events in the window, and Z the number of
// standard deviations of a bell curve with that one-sided tail. p >= 0.5 is written as 0.

export const FIVE = 5;
export const DEFAULT_SEED = 1;
export const SEED_MAX = 999999;
export const CASES = ['higgs', 'z', 'w'];

// The plot, the slider and the W and Z windows are our choices; the numbers in `facts` are not.
const PLOT = {
  higgs: { lo: 100, hi: 160, binGev: 2.5, lumiMax: 100 },
  z: { lo: 50, hi: 130, binGev: 5, lumiMax: 400, window: [80, 105] },
  w: { lo: 15, hi: 55, binGev: 2.5, lumiMax: 100, window: [25, 50] },
};
export const W_SMEAR = 0.1;      // relative: the W's own motion and the detector (our assumption)

const sum = (values) => values.reduce((a, b) => a + b, 0);
const CHANNELS = ['4mu', '2e2mu', '4e'];

/** The toy's parameters, computed from the sourced `facts` of models/discovery-<key>.json. */
export function parameters(facts, key = 'higgs') {
  const v = (name) => facts[name].value;
  const plot = PLOT[key];
  if (key === 'z') {
    const mass = v('peak');
    const sigma = v('spread');
    const inside = normalBelow((plot.window[1] - mass) / sigma) - normalBelow((plot.window[0] - mass) / sigma);
    // The paper prints no predicted number for its sample: the signal is set to what it saw.
    return { key, ...plot, shape: 'gauss', mass, sigma, inside, lumi: v('lumi'), signalInWindow: v('observed'),
      backgroundInWindow: v('background'), observed: v('observed') };
  }
  if (key === 'w') {
    const mass = v('peak');
    // Two upper limits, one for each part of the detector the four events were found in.
    const p = { key, ...plot, shape: 'edge', mass, sigma: W_SMEAR, lumi: v('lumi'), signalInWindow: v('signal'),
      backgroundInWindow: v('background') + v('background_forward'), backgroundIsLimit: true, observed: v('observed') };
    return { ...p, inside: edgeInside(p) };
  }
  const signal = sum(CHANNELS.map((c) => v(`signal_${c}`)));
  const background = sum(CHANNELS.map((c) => v(`zz_${c}`) + v(`zjets_${c}`)));
  const lumi = v('lumi_7tev') + v('lumi_8tev');
  // One resolution for all channels: the printed ones, weighted by the signal each expects
  // (2e2mu and 2mu2e share a row of the table, so their two resolutions are averaged).
  const sigma = (v('signal_4mu') * v('resolution_4mu') + v('signal_2e2mu') * (v('resolution_2e2mu') + v('resolution_2mu2e')) / 2
    + v('signal_4e') * v('resolution_4e')) / signal;
  const mass = v('higgs_mass');
  const window = [v('window_centre') - v('window_half'), v('window_centre') + v('window_half')];
  const inside = normalBelow((window[1] - mass) / sigma) - normalBelow((window[0] - mass) / sigma);
  return {
    key, ...plot, shape: 'gauss', mass, sigma, window, inside,
    lumi,                                   // the paper's data
    signalInWindow: signal,                 // expected for `lumi`
    backgroundInWindow: background,
    observed: sum(CHANNELS.map((c) => v(`observed_${c}`))), // the paper's count (never drawn in the toy)
  };
}

/** The share of the W toy's electrons that fall in the window: a W at rest decaying to an electron
 * and a neutrino gives E_T = (M/2) sin(angle), the angle spread as 1 + cos^2 (both charges
 * together), then smeared by a relative Gaussian. */
function edgeInside(p, steps = 4000) {
  let inside = 0;
  let norm = 0;
  for (let i = 0; i < steps; i += 1) {
    const c = -1 + (2 * (i + 0.5)) / steps;
    const x = (p.mass / 2) * Math.sqrt(1 - c * c);
    const weight = 1 + c * c;
    norm += weight;
    inside += weight * (normalBelow((p.window[1] / x - 1) / p.sigma) - normalBelow((p.window[0] / x - 1) / p.sigma));
  }
  return inside / norm;
}

/** Expected background events in the window after `lumi` of data. */
export const expectedBackground = (p, lumi) => (p.backgroundInWindow * lumi) / p.lumi;
export const expectedSignal = (p, lumi) => (p.signalInWindow * lumi) / p.lumi;

// ------------------------------------------------------------------ random numbers
/** mulberry32: a small seeded generator, the same in every browser. */
export function generator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Each stream has its own generator, so that "No Higgs" keeps the background events as they were.
const streams = (seed) => [generator(Math.imul(seed, 2654435761) + 1), generator(Math.imul(seed, 2246822519) + 7)];

const gap = (random, rate) => -Math.log(1 - random()) / rate;

const normal = (random) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

function signalValue(p, random) {
  if (p.shape === 'gauss') return p.mass + p.sigma * normal(random);
  let c;
  do { c = 2 * random() - 1; } while (2 * random() > 1 + c * c);
  return (p.mass / 2) * Math.sqrt(1 - c * c) * (1 + p.sigma * normal(random));
}

/** One run: every made-up event up to `p.lumiMax`, in the order it arrives:
 * `{ at (luminosity), mass (GeV, or the electron's E_T for the W), signal }`. `higgs: false`
 * switches the signal off, whichever particle it is. */
export function makeRun(p, seed, { higgs = true } = {}) {
  const [bkg, sig] = streams(seed);
  const events = [];
  const bkgRate = (p.backgroundInWindow / p.lumi) * ((p.hi - p.lo) / (p.window[1] - p.window[0]));
  for (let at = gap(bkg, bkgRate); at <= p.lumiMax; at += gap(bkg, bkgRate)) {
    events.push({ at, mass: p.lo + (p.hi - p.lo) * bkg(), signal: false });
  }
  if (higgs) {
    const sigRate = p.signalInWindow / p.inside / p.lumi; // so that the window expects signalInWindow
    for (let at = gap(sig, sigRate); at <= p.lumiMax; at += gap(sig, sigRate)) {
      events.push({ at, mass: signalValue(p, sig), signal: true });
    }
  }
  return events.sort((a, b) => a.at - b.at);
}

export const inWindow = (p, mass) => mass >= p.window[0] && mass < p.window[1];

/** What a run shows after `lumi` fb^-1. */
export function snapshot(p, run, lumi) {
  const bins = new Array(Math.round((p.hi - p.lo) / p.binGev)).fill(0);
  let total = 0;
  let count = 0;
  for (const event of run) {
    if (event.at > lumi) break;
    total += 1;
    if (inWindow(p, event.mass)) count += 1;
    const bin = Math.floor((event.mass - p.lo) / p.binGev);
    if (bin >= 0 && bin < bins.length) bins[bin] += 1;
  }
  const background = expectedBackground(p, lumi);
  return { lumi, bins, total, window: count, background, z: significance(count, background) };
}

/** The first luminosity at which a run's significance reaches `z`, or null. Z jumps up only when
 * an event arrives (between events the expected background grows and Z falls). */
export function firstReaches(p, run, z = FIVE) {
  let count = 0;
  for (const event of run) {
    if (!inWindow(p, event.mass)) continue;
    count += 1;
    if (significance(count, expectedBackground(p, event.at)) >= z) return event.at;
  }
  return null;
}

/** The fewest events in the window that count five standard deviations when `background` are
 * expected there. */
export function eventsForFive(background) {
  let n = 1;
  while (significance(n, background) < FIVE) n += 1;
  return n;
}

/** The luminosity at which a run holds `n` events in the window on average. */
export const lumiHolding = (p, n) => (p.lumi * n) / (p.signalInWindow + p.backgroundInWindow);

/** The luminosity at which a run holding exactly the expected numbers would reach Z = `z`
 * (the large-sample formula for a counting experiment, Cowan et al.). */
export function typicalLumi(p, z = FIVE) {
  const s = p.signalInWindow;
  const b = p.backgroundInWindow;
  const perPaper = 2 * ((s + b) * Math.log(1 + s / b) - s);
  return (p.lumi * z * z) / perPaper;
}

// ------------------------------------------------------------------ significance
/** P(N >= n) for a Poisson count with mean b. */
export function poissonTail(n, b) {
  if (n <= 0) return 1;
  if (b <= 0) return 0;
  let logFactorial = 0;
  for (let k = 2; k <= n; k += 1) logFactorial += Math.log(k);
  let term = Math.exp(-b + n * Math.log(b) - logFactorial);
  let total = 0;
  for (let k = n; term > total * 1e-16 || k < b; k += 1) {
    total += term;
    term *= b / (k + 1);
  }
  return Math.min(1, total);
}

/** erfc, to a relative error of about 1e-7 (Numerical Recipes, Chebyshev fit). */
function erfc(x) {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418
    + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587
      + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}

export const normalBelow = (x) => 1 - 0.5 * erfc(x / Math.SQRT2);
/** The one-sided tail above z standard deviations. */
export const tailAbove = (z) => 0.5 * erfc(z / Math.SQRT2);

/** Z with a one-sided tail equal to p; 0 when p is 0.5 or more. */
export function zFromP(p) {
  if (!(p < 0.5)) return 0;
  if (p <= 0) return 40;
  let lo = 0;
  let hi = 40;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if (tailAbove(mid) > p) lo = mid; else hi = mid;
  }
  return lo;
}

export const significance = (n, b) => zFromP(poissonTail(n, b));

// ------------------------------------------------------------------ words
export const lumiText = (lumi) => (Math.round(lumi * 10) / 10).toFixed(1);
export const zText = (z) => (Math.floor(z * 10 + 1e-9) / 10).toFixed(1); // rounded down: 4.96 is not 5
export const seedOf = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= SEED_MAX ? n : DEFAULT_SEED;
};
