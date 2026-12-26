// one-second-model.js — the arithmetic of "One second at the LHC" (views/one-second.js): pure,
// no DOM and no fetch, so the browser and tests/test_atlas_one_second.py run the same code.
// Every number it starts from is in models/one-second.json.
//
//   speed      beta = sqrt(1 - (m c^2 / E)^2)
//   one turn   T = C / (beta c),  turns per second f = 1 / T
//   crossings  n f per second, for n bunches per beam (each taken to meet one of the other)
//   collisions L sigma_inel per second, for luminosity L; pile-up mu = L sigma_inel / (n f)
//   made       L sigma per second; a W or Z cross-section is the published one-flavour
//              sigma x B divided by the branching fraction B
//   in t       every count is its rate times t

import { speedFraction } from './ride-model.js';
import { buildCsv } from '../research/files.js';
import { bibtexEscape, citationFor } from '../research/bibtex.js';

export const EXPERIMENTS = { atlas: 'ATLAS', cms: 'CMS' };
export const STOPS = {
  lap: 'Once round', crossing: 'One crossing', kept: 'One kept event',
};
export const DEFAULT_STOP = 'lap';
/** Screen seconds one window is stretched over. */
export const SCREEN_SECONDS = 8;
/** The collision energies, in TeV, that the data file has predictions for. */
export const ENERGIES = ['7', '8', '13', '13.6'];
/** The luminosity control, in units of 10^34 per cm^2 per second. */
export const LUMI_UNIT = 1e34;
export const LUMI_MIN = 0.1;
export const LUMI_MAX = 7.5;
/** The most crosses drawn in the close-up of a crossing. */
export const MARKS_MAX = 200;
export const MADE = {
  w: 'W bosons', z: 'Z bosons', top: 'Top quark pairs', higgs: 'Higgs bosons',
};
const AREA_CM2 = { mb: 1e-27, nb: 1e-33, pb: 1e-36 };
export const energyKey = (energy) => energy.replace('.', 'p');
/** The slider runs from one bunch spacing to one second, evenly in the logarithm. */
export const SLIDER_STEPS = 1000;

export function published(facts) {
  const v = (key) => facts[key].value;
  const area = (key) => v(key) * AREA_CM2[facts[key].unit];
  const branching = { w: v('br_w_lnu') / 100, z: v('br_z_ll') / 100 };
  const energies = Object.fromEntries(ENERGIES.map((e) => {
    const k = energyKey(e);
    return [e, {
      inelastic: area(`inel_${k}`),
      // the 13.6 TeV value is one ATLAS assumed, which its record marks `approximate`
      inelasticMeasured: facts[`inel_${k}`].confidence === 'verified',
      made: { // cross-sections in cm^2, every decay
        w: area(`w_lnu_${k}`) / branching.w, z: area(`z_ll_${k}`) / branching.z,
        top: area(`top_${k}`), higgs: area(`higgs_${k}`),
      },
    }];
  }));
  return {
    energies,
    luminosity: v('luminosity_run3'),
    pileupUpper: v('pileup_upper'),
    run2Luminosity: v('run2_luminosity'),
    circumference: v('circumference'),
    beamGeV: v('beam_energy') * 1000,
    c: v('speed_of_light'),
    restGeV: v('proton_rest_energy') / 1000,
    spacing: v('bunch_spacing') * 1e-9,
    bunches: v('bunches'),
    pileup: v('pileup'),
    pileupHighest: v('pileup_highest'),
    protons: v('protons_per_bunch'),
    turnsPublished: v('turns_per_second'),
    collisionsPublished: v('collisions_per_second') * 1e6,
    crossingRatePublished: v('atlas_crossing_rate') * 1e6,
    trigger: {
      atlas: { l1: v('atlas_l1') * 1000, hlt: v('atlas_hlt') * 1000 },
      cms: { l1: v('cms_l1') * 1000, hlt: v('cms_hlt') * 1000 },
    },
  };
}

/** The speed of a beam proton, the time of one turn and the turns in a second. */
export function machine(p, s = null) {
  // Each beam has half the collision energy. That is the proton's whole energy; speedFraction
  // takes energy of motion.
  const beamGeV = s ? Number(s.energy) * 500 : p.beamGeV;
  const beta = speedFraction(beamGeV - p.restGeV, p.restGeV);
  const gamma = beamGeV / p.restGeV;
  const speed = beta * p.c;
  const revolution = p.circumference / speed;
  return {
    beta, gamma, speed, revolution, turns: 1 / revolution,
    behindLight: p.c / (gamma * gamma * (1 + beta)), // c - v, without subtracting two near numbers
    slots: Math.floor(revolution / p.spacing),        // bunch places in the ring with no gaps
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const windowRange = (p) => [Math.log10(p.spacing), 0];
export const sliderToLog = (p, position) => {
  const [lo, hi] = windowRange(p);
  return lo + ((hi - lo) * clamp(position, 0, SLIDER_STEPS)) / SLIDER_STEPS;
};
export const logToSlider = (p, log) => {
  const [lo, hi] = windowRange(p);
  return Math.round((SLIDER_STEPS * (clamp(log, lo, hi) - lo)) / (hi - lo));
};

/** The published case. */
export function defaults(p) {
  return { exp: 'atlas', window: DEFAULT_STOP, bunches: p.bunches, lumi: p.luminosity / LUMI_UNIT, energy: '13.6' };
}

/** Anything asked for, made into settings the model can use. */
export function settings(p, asked = null) {
  const base = defaults(p);
  const want = asked || {};
  const whole = (value, lo, hi, fallback) => (value != null && value !== '' && Number.isFinite(Number(value))
    ? clamp(Math.round(Number(value)), lo, hi) : fallback);
  let window_ = base.window;
  if (Object.hasOwn(STOPS, String(want.window))) window_ = String(want.window);
  else if (want.window != null && want.window !== '' && Number.isFinite(Number(want.window))) {
    const [lo, hi] = windowRange(p);
    window_ = clamp(Math.round(Number(want.window) * 1000) / 1000, Math.round(lo * 1000) / 1000, hi);
  }
  return {
    exp: Object.hasOwn(EXPERIMENTS, String(want.exp)) ? String(want.exp) : base.exp,
    window: window_,
    bunches: whole(want.bunches, 1, machine(p).slots, base.bunches),
    lumi: want.lumi != null && want.lumi !== '' && Number.isFinite(Number(want.lumi))
      ? Math.round(clamp(Number(want.lumi), LUMI_MIN, LUMI_MAX) * 10) / 10 : base.lumi,
    energy: ENERGIES.includes(String(want.energy)) ? String(want.energy) : base.energy,
  };
}

/** Rates per second under these settings. A trigger cannot keep more than it is given. */
export function rates(p, s) {
  const m = machine(p, s);
  const crossing = s.bunches * m.turns;
  const collision = s.lumi * LUMI_UNIT * p.energies[s.energy].inelastic;
  const trigger = p.trigger[s.exp];
  const l1 = Math.min(trigger.l1, crossing);
  const hlt = Math.min(trigger.hlt, l1);
  return { turns: m.turns, crossing, collision, pileup: collision / crossing, l1, hlt, l1Published: trigger.l1, hltPublished: trigger.hlt };
}

/** The length in real seconds of a window: a stop, or ten to the slider's number. */
export function windowSeconds(p, s, window_ = s.window) {
  if (window_ === 'lap') return machine(p, s).revolution;
  if (window_ === 'crossing') return p.spacing;
  if (window_ === 'kept') return 1 / rates(p, s).hlt;
  return clamp(10 ** window_, p.spacing, 1);
}

/** What is made: the cross-section (cm^2), how many a second, and the mean wait between two. */
export function made(p, s) {
  return Object.fromEntries(Object.keys(MADE).map((key) => {
    const sigma = p.energies[s.energy].made[key];
    const rate = s.lumi * LUMI_UNIT * sigma;
    return [key, { sigma, rate, every: 1 / rate }];
  }));
}

/** The page's own arithmetic on published settings, beside which the published number is shown. */
export function reproduced(p) {
  const base = defaults(p);
  const r = rates(p, base);
  const atThirteen = made(p, { ...base, energy: '13' }).higgs;
  return {
    turns: r.turns, crossing: r.crossing, collision: r.collision, pileup: r.pileup,
    higgsPerSecond: atThirteen.rate,
    higgsRun2: p.energies['13'].made.higgs * p.run2Luminosity * 1e39, // 1 fb^-1 is 10^39 per cm^2
  };
}

/** What happens, on average, in that much of a second, and how much it is slowed on screen.
 * The "one crossing" stop is one crossing itself (25 ns), not the average 25 ns, which has less
 * than one because of the gaps in the beam. */
export function inWindow(p, s, window_ = s.window) {
  const m = machine(p, s);
  const r = rates(p, s);
  const t = windowSeconds(p, s, window_);
  const crossings = window_ === 'crossing' ? 1 : t * r.crossing;
  const share = (rate) => (crossings * rate) / r.crossing;
  return {
    seconds: t,
    metres: t * m.speed,                    // how far a beam proton goes
    turns: t * r.turns,
    crossings,
    collisions: crossings * r.pileup,
    made: Object.fromEntries(Object.entries(made(p, s)).map(([key, x]) => [key, share(x.rate)])),
    l1: share(r.l1),
    kept: share(r.hlt),
    slow: SCREEN_SECONDS / t,               // how many times slower than the machine
    screenSecondNs: (t / SCREEN_SECONDS) * 1e9, // one second on screen is this many real ns
  };
}

/** One crossing in how many gets past each trigger level. */
export function oneIn(p, s) {
  const r = rates(p, s);
  return { l1: r.crossing / r.l1, kept: r.crossing / r.hlt, hltOfL1: r.l1 / r.hlt };
}

/** Where the simple formulas stop holding, in words; empty at the published case. */
export function warnings(p, s) {
  const r = rates(p, s);
  const m = machine(p, s);
  const base = defaults(p);
  const out = [];
  if (r.crossing < r.l1Published) {
    out.push('With so few bunches there are fewer crossings than the first trigger level can accept, so it is shown taking all of them. A real trigger menu would be changed to suit.');
  }
  if (s.bunches > p.bunches * 1.1) {
    out.push(`More than about ${fmt(p.bunches)} bunches is beyond what the page’s source gives for the LHC. ${fmt(m.slots)} is every ${fmt(p.spacing * 1e9)} ns place in the ring with no gaps; the real filling needs gaps.`);
  }
  if (r.pileup > p.pileupHighest) {
    out.push(`This luminosity shared among ${counted(s.bunches, 'bunch', 'bunches')} needs a pile-up of ${fmt(r.pileup)}, above ${fmt(p.pileupHighest)}, the highest the page’s sources report for Run 3. Nothing here says the machine or the detector could do it, and the trigger rates shown do not change with it, as a real trigger’s thresholds would.`);
  }
  if (s.energy !== base.energy) {
    out.push(`At ${s.energy} TeV the cross-sections and the protons’ speed change. The bunches, the luminosity and the trigger rates stay where they are set, which is not how the LHC ran at that energy.`);
  }
  if (r.crossing >= r.l1Published && (s.bunches !== base.bunches || s.lumi !== base.lumi || s.energy !== base.energy)) {
    out.push('The trigger rates stay the published ones when you change the bunches, the luminosity or the energy: they are set by what the electronics and computers can take, not worked out from the collisions.');
  }
  return out;
}

/** A number for reading: thousands separated, three figures where it is small. */
export function fmt(n) {
  if (!Number.isFinite(n)) return '–';
  if (n === 0) return '0';
  if (Math.abs(n) >= 1e9) return `${trim(n / 1e9)} billion`;
  if (Math.abs(n) >= 1e6) return `${trim(n / 1e6)} million`;
  if (Math.abs(n) >= 100) return Math.round(n).toLocaleString('en-US');
  return Number(n.toPrecision(Math.abs(n) < 0.01 ? 2 : 3)).toString();
}
const trim = (n) => Number(n.toPrecision(3)).toLocaleString('en-US');

/** `1 bunch`, `2,500 bunches`. */
export const counted = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;

/** Seconds in the unit that suits them. */
export function fmtTime(t) {
  const [k, unit] = t >= 1 ? [1, 's'] : t >= 1e-3 ? [1e3, 'ms'] : t >= 1e-6 ? [1e6, 'µs'] : [1e9, 'ns'];
  return `${Number((t * k).toPrecision(3))} ${unit}`;
}

// ------------------------------------------------------------------ taking it away

export const CSV_HEADER = ['role', 'key', 'quantity', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator'];

const NAMES = {
  circumference: 'Circumference of the LHC', beam_energy: 'Energy of each proton beam', speed_of_light: 'Speed of light in vacuum',
  proton_rest_energy: 'Proton rest energy', turns_per_second: 'Turns per second, as published', bunches: 'Bunches per beam',
  protons_per_bunch: 'Protons per bunch', bunch_spacing: 'Time between bunches', collisions_per_second: 'Collisions per second in ATLAS and CMS, as published',
  pileup: 'Collisions per bunch crossing (pile-up) ATLAS expected, lower end',
  pileup_upper: 'Collisions per bunch crossing (pile-up) ATLAS expected, upper end',
  luminosity_run3: 'Luminosity held level in Run 3, as ATLAS expected',
  br_w_lnu: 'Share of W bosons decaying to one lepton flavour', br_z_ll: 'Share of Z bosons decaying to one lepton pair',
  higgs_one_per_second: 'Higgs bosons per second at 13 TeV and 2 × 10³⁴, as published',
  run2_luminosity: 'CMS Run 2 data set', higgs_run2: 'Higgs bosons made at CMS in Run 2, as published',
  ...Object.fromEntries(ENERGIES.flatMap((e) => [['inel', 'Inelastic cross-section measured by ATLAS'], ['w_lnu', 'Predicted W → ℓν cross-section (W+ and W−, one lepton flavour)'],
    ['z_ll', 'Predicted Z → ℓℓ cross-section (one lepton flavour)'], ['top', 'Predicted top quark pair cross-section'], ['higgs', 'Predicted Higgs boson cross-section']]
    .map(([key, words]) => [`${key}_${energyKey(e)}`, `${words}, ${e} TeV`]))),
  inel_13p6: 'Inelastic cross-section assumed by ATLAS for 14 TeV simulations (not measured), used here at 13.6 TeV',
  pileup_highest: 'Pile-up of one Run 3 fill, the highest the page’s sources report', atlas_crossing_rate: 'Bunch crossing rate quoted by ATLAS',
  atlas_l1: 'ATLAS first-level trigger rate', atlas_hlt: 'ATLAS rate kept (high-level trigger)',
  cms_l1: 'CMS first-level trigger rate', cms_hlt: 'CMS rate kept (high-level trigger)',
  cms_scouting: 'CMS reduced “scouting” events, not counted as kept',
};
export const factName = (key) => NAMES[key] || key;

export function paperOf(source) {
  const ref = source?.reference || {};
  return ref.arxiv ? `arXiv:${ref.arxiv}` : ref.doi ? `doi:${ref.doi}` : source?.url || '';
}

/** The inputs, the outputs and every published value, as `[role, key, quantity, value, unit, …]`. */
export function csvRows(p, facts, s, sources) {
  const w = inWindow(p, s);
  const r = rates(p, s);
  const m = machine(p, s);
  const n = oneIn(p, s);
  const inputs = [
    ['experiment', 'Experiment whose trigger is used', EXPERIMENTS[s.exp], ''],
    ['window', 'Part of the second on screen', Object.hasOwn(STOPS, String(s.window)) ? STOPS[s.window] : `10^${s.window} s`, ''],
    ['bunches', 'Bunches per beam', s.bunches, ''],
    ['luminosity', 'Instantaneous luminosity', s.lumi * LUMI_UNIT, 'cm^-2 s^-1'],
    ['energy', 'Collision energy', Number(s.energy), 'TeV'],
  ].map(([key, name, value, unit]) => ['input', key, name, value, unit, '', '', '', '']);
  const outputs = [
    ['beta', 'Proton speed as a fraction of light’s', m.beta.toPrecision(12), ''],
    ['behind_light', 'Light’s speed less the proton’s', m.behindLight, 'm/s'],
    ['revolution', 'Time of one turn', m.revolution, 's'],
    ['turns_per_second', 'Turns per second', m.turns, 'Hz'],
    ['crossing_rate', 'Bunch crossings per second', r.crossing, 'Hz'],
    ['collision_rate', 'Collisions per second', r.collision, 'Hz'],
    ['pileup', 'Collisions per bunch crossing (pile-up)', r.pileup, ''],
    ['one_in_l1', 'One crossing in this many passes the first level', n.l1, ''],
    ['one_in_kept', 'One crossing in this many is kept', n.kept, ''],
    ['window_seconds', 'Real time in the window', w.seconds, 's'],
    ['window_turns', 'Turns in the window', w.turns, ''],
    ['window_crossings', 'Bunch crossings in the window', w.crossings, ''],
    ['window_collisions', 'Collisions in the window', w.collisions, ''],
    ['window_l1', 'Events past the first trigger level in the window', w.l1, ''],
    ['window_kept', 'Events kept in the window', w.kept, ''],
    ['slowed', 'Times slower on screen', w.slow, ''],
    ...Object.entries(made(p, s)).flatMap(([key, x]) => [
      [`cross_section_${key}`, `${MADE[key]}: predicted cross-section, every decay`, x.sigma, 'cm^2'],
      [`rate_${key}`, `${MADE[key]} per second`, x.rate, 'Hz'],
      [`seconds_between_${key}`, `${MADE[key]}: mean time from one to the next`, x.every, 's'],
      [`window_${key}`, `${MADE[key]} in the window`, w.made[key], ''],
    ]),
    // Twelve figures: more would be rounding noise (0.9999999999999999 kept events).
  ].map(([key, name, value, unit]) => ['computed', key, name, Number(Number(value).toPrecision(12)), unit, '', '', '', '']);
  const values = Object.entries(facts).map(([key, fact]) => {
    const source = sources[fact.sources[0]];
    return ['published', key, factName(key), fact.value, fact.unit, fact.sources[0], paperOf(source), fact.quote, fact.locator];
  });
  return [...inputs, ...outputs, ...values];
}

export function csvText(p, facts, s, sources, { link, accessed, version = '' }) {
  return buildCsv({
    preamble: [
      'HEP Atlas: One second at the LHC',
      `Link: ${link}`,
      `Data version: ${version}`,
      `Accessed: ${accessed}`,
      'Published values are as printed; computed rows are HEP Atlas arithmetic on them. Counts are averages.',
    ],
    header: CSV_HEADER,
    rows: csvRows(p, facts, s, sources),
  });
}

export const sourceIds = (facts) => [...new Set(Object.values(facts).flatMap((fact) => fact.sources))].sort();

export function citationText(facts, sources, { link, accessed, version = '' }) {
  const list = sourceIds(facts).map((id) => {
    const src = sources[id];
    return `${src?.title || id}, ${src?.publisher || ''} (${paperOf(src)})`;
  }).join('; ');
  return `HEP Atlas, “One second at the LHC”, data version ${version}, ${link}, accessed ${accessed}. Values from: ${list}.`;
}

/** An entry for every source: a paper's own where it has an identifier, else the web page. */
export function bibtexText(facts, sources) {
  return `${sourceIds(facts).map((id) => {
    const src = sources[id];
    const made = citationFor({ type: 'result', id, title: src.title, date: src.date, publication: src.reference || {} });
    if (made.ok) return made.text.trim();
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${bibtexEscape(src.title)}}},\n  howpublished = {${bibtexEscape(src.publisher || '')}},\n  url = {${src.url}},\n  note = {accessed ${src.accessed}}\n}`;
  }).join('\n\n')}\n`;
}
