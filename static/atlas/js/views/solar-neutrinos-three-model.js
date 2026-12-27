// The missing solar neutrinos, from three reactions (/atlas/view/solar-neutrinos-three, A67).
// Pure physics over data/atlas/models/solar-neutrinos-three.json: no DOM, no constants of its own
// beside the control ranges.  All fluxes are boron-8 solar neutrinos in 10^6 cm^-2 s^-1.
//
// DESIGN NOTE for the page (stage 2)
//
// The idea: heavy water counts three reactions.  CC (nu_e + d -> p p e) sees only electron type,
// NC (nu + d -> p n nu) sees every type alike, ES (nu + e -> nu + e) sees all, but mu and tau types
// only r = 0.154 times as well.  With a flux PHI arriving, of which a share f is still electron type:
//   phi_e = f PHI, phi_mt = (1 - f) PHI
//   CC = phi_e,   NC = phi_e + phi_mt = PHI,   ES = phi_e + r phi_mt
// (each written, as SNO writes it, as the flux an all-electron Sun would need).
//
// Controls (address keys):
//   so1  total flux arriving PHI, 10^6 cm^-2 s^-1, 0 to 10, step 0.01, default 5.17 (1.76 + 3.41)
//   so2  share still electron type f, %, 0 to 100, step 0.1, default 34.0 (1.76 / 5.17)
//   so3  reactions counted, a list out of cc.es.nc (at least one), default all three
// Buttons (presets(data)): the SNO 2002 result; the solar model with no change of type (5.05, 100 %);
// "a dim Sun" (all electron type, PHI = the CC flux 1.76: CC alone is satisfied, the others are
// missed); SNO 2011 (5.25, 31.7 %).  The last moves only the visitor's point: the bands stay the
// 2002 measurements, and 31.7 % is a day-time survival probability at 10 MeV from a spectrum fit,
// not a three-flux share.  The page must say both.
//
// What to draw: the plane phi_e (across) against phi_mt (up), as in the paper's Figure 3: one band
// (measured +- 1 standard deviation, `bands`) for each counted reaction, CC vertical, NC at 45
// degrees, ES steep; lines of equal total flux; the visitor's point; the best point of the counted
// reactions (`fit`); the horizontal axis phi_mt = 0 labelled "no neutrino changes type" with the
// best point on it (`noChange`).  Beside it, the three predicted fluxes against the measured ones
// with their pulls, and the sentence: with one reaction an all-electron Sun of the right brightness
// fits exactly; with the counted set it is worse by `noChange.sigma` standard deviations.
// Table as the text alternative; "Download the numbers" from `downloadRows`.
//
// Illustrative, and how the page says so: nothing is made up.  The bands are the published errors
// drawn as independent bell curves (statistical and systematic added in quadrature, the two sides
// averaged); the page must carry a visible "simplified errors" badge and show the paper's numbers
// beside its own.  Any drawing of neutrinos striking the detector would be badged as made up.
//
// What this leaves out: the correlations between the three extracted fluxes (the paper notes
// anti-correlated CC and NC systematics and prints no matrix); the asymmetry of the errors; the
// shape of the 8B spectrum, assumed undistorted (the paper also fits NC with a free shape); the
// energy dependence of r (it is one number here, which the 2001 Letter prints for
// Super-Kamiokande's elastic-scattering flux; the 2002 Letter prints none for its own 5 MeV
// threshold, and r between 0.150 and 0.156 moves phi_mt by less than 0.01);
// sterile neutrinos; why the type changes (the mixing angle and the matter effect).
//
// How far from the paper: the fit of the three printed fluxes gives phi_e 1.773 (paper 1.76, 0.7 %)
// and phi_mt 3.40 (paper 3.41, 0.3 %), and phi_mt stands 5.6 standard deviations above zero (paper
// 5.3).  The paper gets phi_e and phi_mt by changing variables in its own signal fit, which carries
// the correlations; with them left out here the error on phi_mt comes out 0.61 against +0.66 -0.64.
// The sign is right: an anti-correlation of CC and NC widens that error.  Putting one of -0.2 into
// this fit by hand (a trial, not a published number) gives 0.64 and 5.3; the paper's own is unknown.

export const REACTIONS = ['cc', 'es', 'nc'];
export const REACTION_NAMES = { cc: 'charged current', es: 'elastic scattering', nc: 'neutral current' };
export const LIMITS = {
  total: { min: 0, max: 10, step: 0.01 },
  share: { min: 0, max: 100, step: 0.1 },
};

const snap = (value, { min, max, step }) => {
  const places = Math.round(-Math.log10(step));
  return Number(Math.min(max, Math.max(min, Math.round(value / step) * step)).toFixed(places));
};

/** The counted reactions of an address value such as "cc.nc", in order; all three if none. */
export function reactions(value) {
  const given = Array.isArray(value) ? value : String(value ?? '').split(/[.,]/);
  const kept = REACTIONS.filter((key) => given.includes(key));
  return kept.length ? kept : [...REACTIONS];
}

export function presets(data) {
  const f = data.facts;
  const of = (id, label, total, share) => ({ id, label, total: snap(total, LIMITS.total), share: snap(share, LIMITS.share) });
  const published = f.electron_flux.value + f.other_flux.value;
  return [
    of('sno2002', 'SNO 2002: the published result', published, 100 * f.electron_flux.value / published),
    of('model', 'Solar model, no neutrino changes type', f.ssm_flux.value, 100),
    of('dim', 'A dim Sun: only what charged current sees', f.cc.value, 100),
    of('sno2011', 'SNO 2011: total flux and day survival at 10 MeV', f.total_2011.value, 100 * f.survival_2011.value),
  ];
}

/** The inputs of the page from address values; missing or unreadable ones give the published case. */
export function inputs(data, query = {}) {
  const [start] = presets(data);
  const number = (text, fallback, limits) => {
    const value = text === undefined || text === null || String(text).trim() === '' ? NaN : Number(text);
    return Number.isFinite(value) ? snap(value, limits) : fallback;
  };
  return {
    total: number(query.so1, start.total, LIMITS.total),
    share: number(query.so2, start.share, LIMITS.share),
    counted: reactions(query.so3),
  };
}

/** How each reaction answers to (phi_e, phi_mt). */
export function response(data) {
  return { cc: [1, 0], es: [1, data.facts.es_ratio.value], nc: [1, 1] };
}

export function predict(data, total, share) {
  const electron = total * share / 100;
  const other = total - electron;
  const out = { electron, other, total };
  for (const [key, [a, b]] of Object.entries(response(data))) out[key] = a * electron + b * other;
  return out;
}

/** A measured flux and one standard deviation: each side in quadrature, the two sides averaged. */
export function measured(node) {
  const [sUp, sDown] = node.stat;
  const [yUp, yDown] = node.syst;
  return { value: node.value, sigma: (Math.hypot(sUp, yUp) + Math.hypot(sDown, yDown)) / 2 };
}

/** The band of one reaction in the plane: phi_mt as a function of phi_e.  CC is a band in phi_e
 *  alone (`vertical`). */
export function bands(data) {
  const out = {};
  for (const [key, [a, b]] of Object.entries(response(data))) {
    const { value, sigma } = measured(data.facts[key]);
    const lines = { low: value - sigma, mid: value, high: value + sigma };
    if (b === 0) out[key] = { vertical: true, ...Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, v / a])) };
    else out[key] = { vertical: false, ...Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, (e) => (v - a * e) / b])) };
  }
  return out;
}

/** The visitor's point against the counted reactions: (predicted - measured) / sigma of each. */
export function compare(data, point, counted = REACTIONS) {
  const rows = REACTIONS.map((key) => {
    const { value, sigma } = measured(data.facts[key]);
    const pull = (point[key] - value) / sigma;
    return { key, predicted: point[key], measured: value, sigma, pull, counted: counted.includes(key), inBand: Math.abs(pull) <= 1 };
  });
  const used = rows.filter((r) => r.counted);
  return { rows, chi2: used.reduce((s, r) => s + r.pull ** 2, 0), crosses: used.every((r) => r.inBand) };
}

function terms(data, counted) {
  return counted.map((key) => ({ a: response(data)[key], ...measured(data.facts[key]) }));
}

const chi2At = (list, e, m) => list.reduce((s, t) => s + ((t.a[0] * e + t.a[1] * m - t.value) / t.sigma) ** 2, 0);

/** The best (phi_e, phi_mt) of the counted reactions by weighted least squares.  One reaction does
 *  not fix two numbers: `determined` is false. */
export function fit(data, counted = REACTIONS) {
  if (counted.length < 2) return { determined: false };
  const list = terms(data, counted);
  let aa = 0, ab = 0, bb = 0, ya = 0, yb = 0;
  for (const { a: [a, b], value, sigma } of list) {
    const w = 1 / sigma ** 2;
    aa += w * a * a; ab += w * a * b; bb += w * b * b;
    ya += w * a * value; yb += w * b * value;
  }
  const det = aa * bb - ab * ab;
  const electron = (bb * ya - ab * yb) / det;
  const other = (aa * yb - ab * ya) / det;
  const electronError = Math.sqrt(bb / det);
  const otherError = Math.sqrt(aa / det);
  return {
    determined: true, electron, other, total: electron + other, electronError, otherError,
    totalError: Math.sqrt((aa + bb - 2 * ab) / det),
    share: 100 * electron / (electron + other),
    chi2: chi2At(list, electron, other),
    sigma: other / otherError,            // how many standard deviations phi_mt stands above zero
  };
}

/** The best Sun whose neutrinos all stay electron type.  `sigma` is the square root of how much
 *  worse it fits than letting phi_mt be free (0 with one reaction: a dim Sun then explains it). */
export function noChange(data, counted = REACTIONS) {
  const list = terms(data, counted);
  let num = 0, den = 0;
  for (const { a: [a], value, sigma } of list) { num += a * value / sigma ** 2; den += (a / sigma) ** 2; }
  const electron = num / den;
  const chi2 = chi2At(list, electron, 0);
  const best = fit(data, counted);
  return {
    electron, chi2,
    ofModel: electron / data.facts.ssm_flux.value,
    sigma: best.determined ? Math.sqrt(Math.max(0, chi2 - best.chi2)) : 0,
  };
}

export function result(data, given) {
  const point = predict(data, given.total, given.share);
  return {
    point,
    compare: compare(data, point, given.counted),
    fit: fit(data, given.counted),
    noChange: noChange(data, given.counted),
  };
}

// --- "Download the numbers" -----------------------------------------------------------------

const UNIT = '10^6 cm^-2 s^-1';

function row(kind, name, value, unit, node) {
  return {
    kind, name, value, unit,
    source: node?.sources?.join(' ') ?? '',
    locator: node?.locator ?? '',
    quote: node?.quote ?? '',
  };
}

const PUBLISHED_NAMES = {
  cc: 'measured flux, charged current', es: 'measured flux, elastic scattering', nc: 'measured flux, neutral current',
  electron_flux: 'published electron-type flux', other_flux: 'published mu- and tau-type flux',
  significance: 'published significance of the mu- and tau-type flux', ssm_flux: 'solar model flux',
  es_ratio: 'elastic scattering of mu and tau type relative to electron type',
  es_ratio_2011: 'the same ratio in the previous SNO analysis, recalled in 2011 (comparison only)',
  total_2011: 'SNO 2011 total flux', survival_2011: 'SNO 2011 day survival probability at 10 MeV',
};

export function downloadRows(data, given) {
  const out = result(data, given);
  const rows = [
    row('input', 'total flux arriving', given.total, UNIT),
    row('input', 'share still electron type', given.share, '%'),
    row('input', 'reactions counted', given.counted.map((k) => REACTION_NAMES[k]).join(', '), ''),
    row('output', 'electron-type flux at your point', out.point.electron, UNIT),
    row('output', 'mu- and tau-type flux at your point', out.point.other, UNIT),
  ];
  for (const r of out.compare.rows) {
    rows.push(row('output', `predicted flux, ${REACTION_NAMES[r.key]}`, r.predicted, UNIT),
      row('output', `one standard deviation used, ${REACTION_NAMES[r.key]}`, r.sigma, UNIT),
      row('output', `pull of your point, ${REACTION_NAMES[r.key]}${r.counted ? '' : ' (not counted)'}`, r.pull, ''));
  }
  rows.push(row('output', 'chi-squared of your point', out.compare.chi2, ''));
  if (out.fit.determined) {
    rows.push(row('output', 'best electron-type flux', out.fit.electron, UNIT),
      row('output', 'its standard error', out.fit.electronError, UNIT),
      row('output', 'best mu- and tau-type flux', out.fit.other, UNIT),
      row('output', 'its standard error', out.fit.otherError, UNIT),
      row('output', 'best total flux', out.fit.total, UNIT),
      row('output', 'its standard error', out.fit.totalError, UNIT),
      row('output', 'chi-squared of the best point', out.fit.chi2, ''),
      row('output', 'mu- and tau-type flux above zero', out.fit.sigma, 'standard deviations'));
  }
  rows.push(row('output', 'best flux if no neutrino changes type', out.noChange.electron, UNIT),
    row('output', 'chi-squared if no neutrino changes type', out.noChange.chi2, ''),
    row('output', 'evidence against no change of type', out.noChange.sigma, 'standard deviations'));
  for (const [key, node] of Object.entries(data.facts)) {
    const unit = node.dimension === 'neutrino_flux' ? UNIT : node.unit;
    const name = PUBLISHED_NAMES[key] ?? key.replaceAll('_', ' ');
    rows.push(row('published', name, node.value, unit, node));
    for (const [field, words] of [['stat', 'statistical error'], ['syst', 'systematic error'], ['error', 'error']]) {
      if (node[field]) {
        rows.push(row('published', `${name}, ${words} up`, node[field][0], unit, node),
          row('published', `${name}, ${words} down`, node[field][1], unit, node));
      }
    }
  }
  for (const [key, node] of Object.entries(data.formulae)) {
    rows.push(row('published', `statement: ${key.replaceAll('_', ' ')}`, '', '', node));
  }
  return rows;
}
