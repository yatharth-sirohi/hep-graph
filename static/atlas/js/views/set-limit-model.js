// set-limit-model.js — the physics of "set the proton-lifetime limit yourself" (views/set-limit.js).
// One counting experiment, no systematic uncertainties: n events seen where b are expected from
// background and s from the decays looked for. Pure: no DOM, no fetching; the numbers come from
// models/set-limit.json. The limit is the statistics review's (PDG 2026, §40.4.1): a flat prior
// on s >= 0, and the s below which 90% of the probability lies. That is the s where the chance of
// seeing n events or fewer falls to 10% of what it is with background alone (Eqs. 40.72, 40.73).

export const CL = 0.9;
/** The controls' ranges: kt yr, per cent, events per Mt yr, events. */
export const RANGES = {
  exposure: [1, 10000], efficiency: [1, 100], rate: [0, 20], observed: [0, 300],
};
export const INPUT_KEYS = ['exposure', 'efficiency', 'rate', 'observed'];

const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61503916999185,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];

/** ln(n!), by Lanczos' formula for the gamma function. */
export function logFactorial(n) {
  if (n < 2) return 0;
  let sum = 0.99999999999980993;
  for (let i = 0; i < LANCZOS.length; i += 1) sum += LANCZOS[i] / (n + i + 1);
  const t = n + LANCZOS.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (n + 0.5) * Math.log(t) - t + Math.log(sum);
}

/** ln of the Poisson chance of exactly n when the mean is mu. */
export function logPoisson(n, mu) {
  if (mu === 0) return n === 0 ? 0 : -Infinity;
  return n * Math.log(mu) - mu - logFactorial(n);
}

/** ln of the chance of n or fewer. Summed from the largest term, so that it never underflows. */
export function logPoissonCdf(n, mu) {
  if (mu === 0) return 0;
  const top = Math.min(n, Math.floor(mu));       // the largest term among 0..n
  let sum = 1;
  let term = 1;
  for (let k = top; k > 0 && term > 1e-17 * sum; k -= 1) { term *= k / mu; sum += term; }
  term = 1;
  for (let k = top + 1; k <= n && term > 1e-17 * sum; k += 1) { term *= mu / k; sum += term; }
  return logPoisson(top, mu) + Math.log(sum);
}

/** The upper limit s_up on the mean number of signal events: n seen, b expected from background. */
export function signalLimit(n, b, cl = CL) {
  const target = Math.log(1 - cl) + logPoissonCdf(n, b);
  let low = 0;
  let high = 4;
  while (logPoissonCdf(n, high + b) > target) { low = high; high *= 2; }
  for (let i = 0; i < 60 && high - low > 1e-10 * high; i += 1) {
    const mid = (low + high) / 2;
    if (logPoissonCdf(n, mid + b) > target) low = mid; else high = mid;
  }
  return (low + high) / 2;
}

/** The average s_up over experiments that see background only (n drawn from a Poisson of mean b):
 * what an experiment can expect to set if there is no signal. Summed over n for b up to 100, and
 * above that over evenly spaced points of the bell curve the Poisson has become. */
export function expectedSignalLimit(b, cl = CL) {
  if (b === 0) return signalLimit(0, 0, cl);
  const points = [];
  if (b <= 100) {
    const last = Math.ceil(b + 8 * Math.sqrt(b) + 8);
    for (let n = 0; n <= last; n += 1) points.push([n, Math.exp(logPoisson(n, b))]);
  } else {
    for (let z = -4; z <= 4.001; z += 0.25) points.push([Math.max(0, Math.round(b + z * Math.sqrt(b))), Math.exp((-z * z) / 2)]);
  }
  const total = points.reduce((sum, [, w]) => sum + w, 0);
  return points.reduce((sum, [n, w]) => sum + w * signalLimit(n, b, cl), 0) / total;
}

/** The probability density of s given n and b (flat prior), normalised over s >= 0. */
export function posterior(s, n, b) {
  return Math.exp(logPoisson(n, s + b) - logPoissonCdf(n, b));
}

/** Protons in one kiloton (10^9 g) of water: <Z/A> moles of protons per gram. */
export function protonsPerKiloton(constants) {
  return constants.proton_fraction.value * constants.avogadro.value * 1e9;
}

export const expectedBackground = (exposure, rate) => (exposure * rate) / 1000;

/** The lower limit on lifetime / branching fraction, in years, for a signal limit `sUp`. */
export function lifetimeLimit({ exposure, efficiency }, sUp, ppk) {
  return (exposure * ppk * (efficiency / 100)) / sUp;
}

/** Everything the page shows for one set of inputs. */
export function compute(inputs, ppk, cl = CL) {
  const background = expectedBackground(inputs.exposure, inputs.rate);
  const sUp = signalLimit(inputs.observed, background, cl);
  return {
    protonYears: inputs.exposure * ppk,
    background,
    sUp,
    lifetime: lifetimeLimit(inputs, sUp, ppk),
    // The chance of seeing as many as this, or more, from background alone.
    excess: inputs.observed === 0 ? 1 : -Math.expm1(logPoissonCdf(inputs.observed - 1, background)),
  };
}

/** The lifetime limit expected at `exposure` if only background is seen. */
export function expectedLifetime(exposure, efficiency, rate, ppk) {
  return lifetimeLimit({ exposure, efficiency }, expectedSignalLimit(expectedBackground(exposure, rate)), ppk);
}

/** A published search added up into one counting bin: its total exposure, the exposure-weighted
 * efficiency (the momentum regions of one period add), the printed background and candidates. */
export function caseInputs(row) {
  let exposure = 0;
  let weighted = 0;
  for (const period of row.periods) {
    const own = period.exposure.reduce((sum, f) => sum + f.value, 0);
    exposure += own;
    weighted += own * period.efficiency.reduce((sum, f) => sum + f.value, 0);
  }
  return {
    exposure: Number(exposure.toFixed(3)),
    efficiency: Number((weighted / exposure).toFixed(3)),
    rate: Number(((row.background.value / exposure) * 1000).toFixed(5)),
    observed: row.observed.value,
  };
}

/** The published case: the inputs of `row`, and its own background count rather than the rounded rate. */
export function published(row, ppk) {
  const inputs = caseInputs(row);
  const sUp = signalLimit(inputs.observed, row.background.value);
  return { inputs, sUp, lifetime: lifetimeLimit(inputs, sUp, ppk), paper: row.published.value };
}

/** A value typed or read from a link, held inside its range; null if it is not a number. */
export function held(key, value) {
  const n = typeof value === 'number' ? value : (/^\d{1,6}(\.\d{1,6})?$/.test(String(value)) ? Number(value) : NaN);
  if (!Number.isFinite(n)) return null;
  const [low, high] = RANGES[key];
  const inside = Number(Math.min(high, Math.max(low, n)).toFixed(6));   // what an address can hold
  return key === 'observed' ? Math.round(inside) : inside;
}

/** "2.4 × 10³⁴" for 2.4e34. */
export function scientific(value, digits = 2) {
  if (!Number.isFinite(value) || value <= 0) return '0';
  const [mantissa, power] = value.toExponential(digits - 1).split('e');
  const sup = String(Number(power)).replace(/./g, (c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[c] || '⁻');
  return `${mantissa} × 10${sup}`;
}

/** Why the one-bin sum and the paper differ. With nothing seen the chance of the data is
 * exp(-rate x sum of exposure x efficiency) however the data are divided, so keeping the periods
 * and momentum regions apart changes nothing and the background drops out: only the uncertainty on
 * the efficiency and exposure, and the rounding, are left. */
export function differenceReason(observed) {
  return observed === 0
    ? 'the paper also folds in the uncertainties (with no events seen, those on the efficiency and exposure), and prints its limit to two figures.'
    : 'the paper also folds in the uncertainties, and keeps its data periods and momentum regions apart.';
}

/** How far the one-bin sum lands from the paper, in words. */
export function differenceText(ours, paper) {
  const percent = Math.round(100 * (ours / paper - 1));
  if (percent === 0) return 'the same to within 1%';
  return `${Math.abs(percent)}% ${percent > 0 ? 'higher' : 'lower'}`;
}
