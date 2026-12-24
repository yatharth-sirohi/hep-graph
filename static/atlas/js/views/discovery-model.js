// discovery-model.js — the arithmetic of "Watch a discovery grow" (views/discovery.js). No DOM:
// it is tested in Node (tests/test_atlas_discovery.py).
//
// THE TOY  Four-lepton events are MADE UP. Two streams of events arrive as data is collected, each
// a Poisson process in the integrated luminosity L (fb^-1): a background flat in mass over the plot,
// and a signal with a Gaussian shape about the Higgs mass. Their rates are fixed by the numbers of
// models/discovery-higgs.json (the 2012 ATLAS four-lepton table). The same seed gives the same
// events; switching the signal off removes only the signal events.
//
// SIGNIFICANCE  For a counting experiment with a background taken as exactly known: p is the Poisson
// probability that background alone gives n or more events in the window, and Z the number of
// standard deviations of a bell curve with that one-sided tail. p >= 0.5 is written as 0.

export const MASS_LO = 100;      // GeV, the plot (our choice)
export const MASS_HI = 160;
export const BIN_GEV = 2.5;      // the window 120-130 is four bins
export const LUMI_MAX = 100;     // fb^-1, the end of the slider
export const FIVE = 5;
export const DEFAULT_SEED = 1;
export const SEED_MAX = 999999;

const sum = (values) => values.reduce((a, b) => a + b, 0);
const CHANNELS = ['4mu', '2e2mu', '4e'];

/** The toy's parameters, computed from the sourced `facts` of models/discovery-higgs.json. */
export function parameters(facts) {
  const v = (key) => facts[key].value;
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
    mass, sigma, window, inside,
    lumi,                                   // the paper's data, fb^-1
    signalInWindow: signal,                 // expected for `lumi`
    backgroundInWindow: background,
    observed: sum(CHANNELS.map((c) => v(`observed_${c}`))), // the paper's count (never drawn in the toy)
  };
}

/** Expected background events in the window after `lumi` fb^-1. */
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

/** One run: every made-up event up to LUMI_MAX fb^-1, in the order it arrives:
 * `{ at (fb^-1), mass (GeV), signal }`. */
export function makeRun(p, seed, { higgs = true } = {}) {
  const [bkg, sig] = streams(seed);
  const events = [];
  const bkgRate = (p.backgroundInWindow / p.lumi) * ((MASS_HI - MASS_LO) / (p.window[1] - p.window[0]));
  for (let at = gap(bkg, bkgRate); at <= LUMI_MAX; at += gap(bkg, bkgRate)) {
    events.push({ at, mass: MASS_LO + (MASS_HI - MASS_LO) * bkg(), signal: false });
  }
  if (higgs) {
    const sigRate = p.signalInWindow / p.inside / p.lumi; // so that the window expects signalInWindow
    for (let at = gap(sig, sigRate); at <= LUMI_MAX; at += gap(sig, sigRate)) {
      const radius = Math.sqrt(-2 * Math.log(1 - sig()));
      const mass = p.mass + p.sigma * radius * Math.cos(2 * Math.PI * sig());
      events.push({ at, mass, signal: true });
    }
  }
  return events.sort((a, b) => a.at - b.at);
}

export const inWindow = (p, mass) => mass >= p.window[0] && mass < p.window[1];

/** What a run shows after `lumi` fb^-1. */
export function snapshot(p, run, lumi) {
  const bins = new Array(Math.round((MASS_HI - MASS_LO) / BIN_GEV)).fill(0);
  let total = 0;
  let count = 0;
  for (const event of run) {
    if (event.at > lumi) break;
    total += 1;
    if (inWindow(p, event.mass)) count += 1;
    const bin = Math.floor((event.mass - MASS_LO) / BIN_GEV);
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
