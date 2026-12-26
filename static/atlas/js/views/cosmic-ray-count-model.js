// How much ground must you cover to catch the highest-energy cosmic rays? (A64, CRC.)
// Pure functions of data/atlas/models/cosmic-ray-count.json and the visitor's inputs; no DOM.
//
// DESIGN NOTE for stage 2 (/atlas/view/cosmic-ray-count)
//
// Controls (CONTROLS below; defaults are the published case, from publishedInputs):
//   cc1 area     km², 1 to 100,000 (log slider), default 3000 (Auger's array)
//   cc2 years    years of the whole array running, 1 to 50, default 8.54: the paper's exposure of
//                60,400 km² sr yr divided by the aperture of 3000 km² to 60°. The calendar span
//                (2004 to 2018, 14.7 years) is longer because the array was still being built and
//                only live cells count; the page must say this beside the control.
//   cc3 theta    steepest arrival angle accepted, degrees from vertical, 0 to 80, default 60
//   cc4 energy   lowest energy counted, eV, 2.5e18 to 2e20 (log slider), default 2.5e18
// Presets (data.presets, presetInputs): Auger, Telescope Array, GCOS.
//
// The page draws
//   - the expected number in total (counts.total) with the 68% Poisson range (counts.range) and, when
//     it is small, the chance of seeing none (counts.pZero);
//   - the number in each 0.1 step of log10 E (counts.bins, log scale) with the same error bars; in the
//     published case only, the paper's Table VI beside it (bin.paper), the corrected counts being the
//     ones to compare with;
//   - the footprint: a circle of radiusKm(area) on the local map, at the preset's site record
//     (site:malargue-auger when there is none), and about cells(data, area) stations;
//   - "Does the spectrum fall away?": the events above the suppression energy with and without the
//     last break (counts.fall), and the years needed to see the difference.
//
// Illustrative, to be said on screen:
//   - the circle is only a shape of the right area ("a plain circle of this area, not the array's
//     outline"); Auger's campus point is approximate and not the centre of its array;
//   - the array is taken to be fully efficient from the lowest energy chosen up to the angle chosen. That is
//     shown only for Auger's own 1.5 km grid (from 2.5e18 eV, to 60°). Every array has its own threshold, set by
//     its detectors as well as their spacing: Telescope Array's 1.2 km grid is given as fully efficient above
//     1e19 eV, to 45°, and GCOS names a trigger threshold of 1e19 eV; their presets start there. Say this
//     when the visitor changes the area alone. The station count is Auger's grid, not the preset's.
//
// What this leaves out (the page's list)
//   - energy resolution: the paper's factors for it are up to about 8% at the lowest energies and
//     under 5% at the highest (correction_*), so detected counts exceed those from the fitted spectrum;
//   - the energy scale (14%): the spectrum being steep, moving every energy by that much moves this model's
//     total by about a third and the count above 5e19 eV by about two thirds; the paper puts the whole
//     uncertainty of the flux at 60% at the highest energies (flux_uncertainty_highest);
//   - the edge of the array, stations out of service, and the build-up of a new array;
//   - which part of the sky is seen, and any difference between the sky of the north and of the south
//     (the spectrum is Auger's, also used for Telescope Array);
//   - showers above 60° need a different reconstruction, and have a different threshold;
//   - above 10^20.2 eV the paper has no events: the numbers there are the fit carried on;
//   - "seeing the fall" is a counting test with a normal approximation, against the third power law
//     carried on unchanged, with every other parameter known exactly.
//
// How far the published case is from the paper
//   - fit × exposure from the first bin edge 10^18.4 eV gives 201,900 events; the paper's unfolded
//     count is 201,976 (under 0.1%), its detected count 215,030 (6% more: the resolution moves more
//     events up across the steep spectrum than down, which the paper removes before fitting);
//   - this shows that the sum is done right; it does not test the spectrum, which was fitted to these same
//     events. It cannot be closer than about 0.5%, the rounding of the printed fit (mostly the ankle's);
//   - above 5e19 eV: 269 against 269; above 1e20 eV: 15.7 against 14 (within one Poisson error).

export const SITE_FALLBACK = 'site:malargue-auger';

export const CONTROLS = {
  area: { key: 'cc1', label: 'Area of the array', unit: 'km²', min: 1, max: 100000, log: true },
  years: { key: 'cc2', label: 'Years of the whole array running', unit: 'years', min: 1, max: 50 },
  theta: { key: 'cc3', label: 'Steepest arrival angle accepted', unit: 'degrees', min: 0, max: 80 },
  energy: { key: 'cc4', label: 'Lowest energy counted', unit: 'eV', min: 2.5e18, max: 2e20, log: true },
};

const TOP = 1e22;                 // the integrals stop here; the spectrum above adds nothing visible
const SIN = (deg) => Math.sin((deg * Math.PI) / 180);
const value = (data, key) => data.facts[key].value;

/** log10 E at the upper edge of the last bin of Table VI that holds events. */
const lastEventLog10 = (data) => Math.max(...data.bins.filter((b) => b.events > 0).map((b) => b.log10_centre))
  + value(data, 'bin_width') / 2;

/** km² sr: a flat array of area A accepting zenith angles from thetaMin to thetaMax. */
export function aperture(area, thetaMax, thetaMin = 0) {
  return Math.PI * area * (SIN(thetaMax) ** 2 - SIN(thetaMin) ** 2);
}

/** The radius in km of a circle of this area. */
export const radiusKm = (area) => Math.sqrt(area / Math.PI);

/** About how many stations on Auger's grid, one per cell. */
export const cells = (data, area) => area / value(data, 'auger_cell_area');

export function publishedInputs(data) {
  const area = value(data, 'auger_area');
  const theta = value(data, 'auger_theta_max');
  return { area, theta, energy: value(data, 'auger_threshold'),
    years: value(data, 'auger_exposure') / aperture(area, theta) };
}

export function presetInputs(data, id) {
  const p = data.presets.find((q) => q.id === id);
  if (!p) return null;
  const area = value(data, p.area);
  const theta = value(data, p.theta);
  const years = p.years_from_exposure
    ? value(data, p.years_from_exposure) / aperture(area, theta)
    : value(data, p.years) * (p.duty ? value(data, p.duty) / 100 : 1);
  return { area, theta, energy: value(data, p.energy), years };
}

/** Each control inside its range; anything missing or not a number takes the published value. */
export function normaliseInputs(data, raw = {}) {
  const base = publishedInputs(data);
  const out = {};
  for (const [name, c] of Object.entries(CONTROLS)) {
    const v = raw[name] === '' || raw[name] == null ? NaN : Number(raw[name]);
    out[name] = Math.min(c.max, Math.max(c.min, Number.isFinite(v) ? v : base[name]));
  }
  return out;
}

/** J(E) in km⁻² sr⁻¹ yr⁻¹ eV⁻¹. `breaks` = 2 leaves out the suppression (the third power law goes on). */
export function flux(data, energy, breaks = 3) {
  const w = value(data, 'spectrum_width');
  const g = [1, 2, 3, 4].map((i) => value(data, `spectrum_gamma${i}`));
  const at = ['spectrum_e12', 'spectrum_e23', 'spectrum_e34'].map((k) => value(data, k));
  let j = value(data, 'spectrum_j0') * (energy / value(data, 'spectrum_reference_energy')) ** -g[0];
  for (let i = 0; i < breaks; i += 1) j *= (1 + (energy / at[i]) ** (1 / w)) ** ((g[i] - g[i + 1]) * w);
  return j;
}

/** ∫J dE from lo to hi, km⁻² sr⁻¹ yr⁻¹ (Simpson's rule in ln E). */
export function integralFlux(data, lo, hi = TOP, breaks = 3) {
  if (!(hi > lo)) return 0;
  const from = Math.log(lo);
  const n = 2 * Math.ceil((Math.log(hi) - from) / 0.02);
  const step = (Math.log(hi) - from) / n;
  let sum = 0;
  for (let k = 0; k <= n; k += 1) {
    const e = Math.exp(from + k * step);
    sum += flux(data, e, breaks) * e * (k === 0 || k === n ? 1 : k % 2 ? 4 : 2);
  }
  return (sum * step) / 3;
}

/** The paper calls its first edge, 10^18.4 eV, "2.5 × 10^18 eV": nothing is counted below it. */
const floorEnergy = (data, energy) => Math.max(energy, value(data, 'fit_first_edge'));

/** [low, high]: the 16% and 84% points of the Poisson distribution of mean mu. */
export function poissonRange(mu) {
  if (!(mu > 0)) return [0, 0];
  if (mu > 500) return [Math.round(mu - Math.sqrt(mu)), Math.round(mu + Math.sqrt(mu))];
  let p = Math.exp(-mu);
  let cumulative = p;
  let k = 0;
  const upTo = (q) => {
    while (cumulative < q) { k += 1; p *= mu / k; cumulative += p; }
    return k;
  };
  return [upTo(0.1587), upTo(0.8413)];
}

const count = (mu) => ({ expected: mu, sd: Math.sqrt(mu), range: poissonRange(mu), pZero: Math.exp(-mu) });

/**
 * Whether the fall at the top of the spectrum would show: events above the suppression energy (or above
 * the lowest energy counted, if higher) with the last break and without it. The shortfall is z standard
 * deviations of the no-break count after z² m0 / (m0 − m1)² years (m0, m1: events a year).
 */
export function fallAway(data, rawInputs) {
  const inputs = normaliseInputs(data, rawInputs);
  const from = Math.max(value(data, 'spectrum_e34'), inputs.energy);
  const a = aperture(inputs.area, inputs.theta);
  const withBreak = a * integralFlux(data, from);
  const without = a * integralFlux(data, from, TOP, 2);
  const gap = without - withBreak;
  const t = inputs.years;
  return {
    from,
    expected: withBreak * t,
    without: without * t,
    sigmas: gap > 0 ? (gap * t) / Math.sqrt(without * t) : 0,
    yearsNeeded: data.conventions.sigma_levels.map((z) => ({ z, years: gap > 0 ? (z * z * without) / (gap * gap) : Infinity })),
  };
}

export function warnings(data, rawInputs) {
  const inputs = normaliseInputs(data, rawInputs);
  const out = [];
  const add = (id, text) => out.push({ id, text });
  if (inputs.theta === 0) add('no-sky', 'At 0° no direction is accepted, so nothing is counted.');
  if (inputs.theta > value(data, 'auger_theta_max')) add('steep', `The Auger analysis used here counts showers only up to ${value(data, 'auger_theta_max')}°, where its array is shown to be fully efficient; steeper than that, these numbers are geometry alone.`);
  if (inputs.area < value(data, 'auger_cell_area') * 7) add('tiny', 'This is less than one station and its six neighbours on Auger’s grid; the simple area formula no longer describes such an array.');
  const last = lastEventLog10(data);
  if (inputs.energy > 10 ** last) add('beyond-data', `Auger recorded no event above 10^${last.toFixed(1)} eV in this data set; the numbers here are the fitted curve carried on.`);
  return out;
}

export function counts(data, rawInputs) {
  const inputs = normaliseInputs(data, rawInputs);
  const a = aperture(inputs.area, inputs.theta);
  const exposure = a * inputs.years;
  const published = publishedInputs(data);
  const isPublished = Object.keys(published).every((k) => Math.abs(inputs[k] - published[k]) <= 1e-6 * published[k]);
  const lowest = floorEnergy(data, inputs.energy);
  const first = Math.log10(value(data, 'fit_first_edge'));
  const width = value(data, 'bin_width');
  const bins = [];
  for (let k = 0; k < data.bins.length; k += 1) {
    const lo = 10 ** (first + k * width);
    const hi = 10 ** (first + (k + 1) * width);
    if (hi <= lowest * (1 + 1e-9)) continue;
    const row = data.bins[k];
    const partial = lowest > lo * (1 + 1e-9);
    bins.push({ log10Centre: row.log10_centre, lo: partial ? lowest : lo, hi, partial,
      paper: isPublished ? { events: row.events, unfolded: row.events_unfolded } : null,
      ...count(exposure * integralFlux(data, partial ? lowest : lo, hi)) });
  }
  const top = 10 ** (first + data.bins.length * width);
  return {
    inputs, isPublished, aperture: a, exposure, radiusKm: radiusKm(inputs.area), cells: cells(data, inputs.area),
    ...count(exposure * integralFlux(data, lowest)),
    perYear: a * integralFlux(data, lowest),
    bins,
    above: exposure * integralFlux(data, top),
    fall: fallAway(data, inputs),
    warnings: warnings(data, inputs),
  };
}

/** The numbers the model reproduces, each beside the paper's. `tolerance` is relative. */
export function publishedChecks(data) {
  const exposure = value(data, 'auger_exposure');
  const from = value(data, 'fit_first_edge');
  const check = (id, label, computed, key, tolerance) => ({ id, label, computed, published: value(data, key), unit: data.facts[key].unit, tolerance, key });
  return [
    check('unfolded', 'Events above 2.5 × 10¹⁸ eV, after the paper removes the resolution effect', exposure * integralFlux(data, from), 'auger_events_unfolded', 0.005),
    check('detected', 'Events above 2.5 × 10¹⁸ eV, as detected', exposure * integralFlux(data, from), 'auger_events', 0.08),
    check('above5e19', 'Events above 5 × 10¹⁹ eV (unfolded)', exposure * integralFlux(data, 5e19), 'auger_unfolded_above_5e19', 0.02),
    check('intensity', 'Flux above 5 × 10¹⁹ eV', integralFlux(data, 5e19), 'auger_intensity_above_5e19', 0.02),
    check('cell', 'Aperture of one Auger cell to 60°', aperture(value(data, 'auger_cell_area'), value(data, 'auger_theta_max')), 'auger_cell_aperture', 0.005),
    check('ta', 'Telescope Array aperture to 45°', aperture(value(data, 'ta_area'), value(data, 'ta_theta_max')), 'ta_aperture', 0.005),
    check('grand', 'GRAND200k aperture, 65° to 85°', aperture(value(data, 'grand200k_area'), value(data, 'grand_theta_max'), value(data, 'grand_theta_min')), 'grand_aperture', 0.005),
    check('gcos', 'Auger-years GCOS collects in one year', value(data, 'gcos_area') / value(data, 'auger_area') * value(data, 'gcos_years'), 'gcos_auger_years', 0.001),
  ];
}

/** Rows of "Download the numbers": inputs, outputs, then every published value. */
export function downloadRows(data, rawInputs) {
  const c = counts(data, rawInputs);
  const row = (kind, name, v, unit = '') => ({ kind, name, value: v, unit, source: '', paper: '', quote: '', locator: '' });
  const rows = Object.entries(CONTROLS).map(([name, k]) => row('input', k.label, c.inputs[name], k.unit));
  rows.push(row('output', 'Aperture', c.aperture, 'km^2 sr'), row('output', 'Exposure', c.exposure, 'km^2 sr yr'),
    row('output', 'Radius of a circle of this area', c.radiusKm, 'km'),
    row('output', 'Expected events', c.expected, 'events'), row('output', 'Poisson standard deviation', c.sd, 'events'),
    row('output', '68% range, low', c.range[0], 'events'), row('output', '68% range, high', c.range[1], 'events'));
  for (const b of c.bins) {
    const name = `Expected events, log10(E/eV) ${Math.log10(b.lo).toFixed(2)} to ${Math.log10(b.hi).toFixed(2)}`;
    rows.push(row('output', name, b.expected, 'events'), row('output', `${name}, standard deviation`, b.sd, 'events'));
  }
  rows.push(row('output', 'Expected events above log10(E/eV) 20.4', c.above, 'events'));
  const f = c.fall;
  rows.push(row('output', 'Energy above which the fall is tested', f.from, 'eV'),
    row('output', 'Expected there, with the suppression', f.expected, 'events'),
    row('output', 'Expected there, without it', f.without, 'events'),
    row('output', 'Shortfall in standard deviations', f.sigmas));
  for (const y of f.yearsNeeded) {
    rows.push(row('output', `Years to see the fall at ${y.z} standard deviations`, Number.isFinite(y.years) ? y.years : 'never', 'years'));
  }
  const published = (name, v, unit, node) => ({ kind: 'published', name, value: v, unit,
    source: node.sources.join(' '), paper: node.sources.map((id) => data.references[id]).join('; '),
    quote: node.quote, locator: node.locator });
  for (const [key, fact] of Object.entries(data.facts)) rows.push(published(key, fact.value, fact.unit, fact));
  for (const b of data.bins) {
    rows.push(published(`events detected, log10(E/eV) ${b.log10_centre}`, b.events, 'events', b),
      published(`events after unfolding, log10(E/eV) ${b.log10_centre}`, b.events_unfolded, 'events', b));
  }
  return rows;
}
