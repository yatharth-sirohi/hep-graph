// card-facts.js — the key numbers of a record card (js/record-card.js draws them).
// Pure: no DOM, no fetch. Everything comes from bundles the page already holds.
//
// cardFacts(type, record, { atlas, results, documents, institutions, membership,
// timelineState }) gives at most five facts; fewer than three only where the Atlas holds
// no more (some people). `results` and `documents` are the record lists (loader's `.list`),
// `institutions` the institutions map, `membership` a collaboration's roster bundle. For a
// person, `record` is the rows of views/person.js buildRows(). The text is not yet drawn:
// figures may hold TeX-like exponents, which the card passes through tex.js.
//
// A fact is { key, figure, unit, label, note, detail, kind, pointer, of, opens, worded, mark }:
//   kind 'sourced'  a quantity of this record (or of `of`, a record it names) with its own
//                   source; `pointer` is the provenance pointer to show it by.
//   kind 'date'     a year from the record's own dated history; `pointer` as above. A
//                   document's date has no pointer: it is on the document (`mark`).
//   kind 'count'    how many Atlas records say so, counted here. Never a claim about the
//                   world. `opens` names the panel section that lists what was counted:
//                   experiments, results, detectors, subsystems, placements, accelerators,
//                   beamlines, timeline, documents, chain, institutions, collaborations,
//                   observables or owners.
//   kind 'derived'  arithmetic on recorded values, explained in `detail`.
// `note` is a short remainder of the source's wording, shown in brackets after the label;
// `worded` marks a figure that is the whole wording and is set in smaller type.
import {
  activeIn, statusForTimeline, monthToYear, startsBy, titleCase, regionName, keyValueName,
} from './model.js';

export const MAX_FACTS = 5;
export const MIN_FACTS = 3;

const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);
const yearOf = (d) => {
  const text = typeof d === 'string' ? d : d && d.date;
  const m = /^(\d{4})/.exec(text || '');
  return m ? Number(m[1]) : null;
};

// ---- quantities -------------------------------------------------------------
const NUM = '[+-]?\\d(?:[\\d.,]|[ \u202f\u2009](?=\\d{3}(?!\\d)))*(?:[eE][+-]?\\d+)?(?:\\s*[×x]\\s*10(?:\\^?\\{?[-−+]?\\d+\\}?|[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+))?';
// What may follow the first word of a unit: "cm^-2 s^-1", "kg yr", "ton x yr", "m w.e.".
const UNIT_MORE = '(?:\\s+(?:(?:cm|m|s|d|yr|sr)[\\^⁻][-\\d⁻¹²³]+|(?:x\\s+)?(?:yr|years?|y|d|days?)(?![\\w-])|w\\.e\\.|(?:of )?water[- ]equivalent))*';
const LEAD = new RegExp(`^((?:at least|more than|greater than|over|above|below|up to|less than|about|around|approximately|approx\\.|roughly|nearly|almost|minimal|~|≈|≃|∼|>|<|≥|≤|±)?\\s*${NUM}(?:\\s*(?:-|–|to)\\s*${NUM})?)\\s*((?:%|°|[A-Za-zµμΩσ][\\w.µμΩ/^·²³⁻¹⁰⁴-]*)${UNIT_MORE})?`, 'i');
const MAX_FIGURE = 48; // longer wording than this is not a tile
const MAX_NOTE = 28;
const MAX_PER_NOTE = 40; // "per colliding gold-gold nucleon pair" changes what the number means

const about = (text) => text.replace(/~\s*/g, '≈');

/** A value whose wording is not "figure unit": printed as written, in smaller type (`worded`).
 * A bracketed aside at its end goes to the detail; still too long for a tile, it is not a tile. */
function whole(display) {
  const figure = about(display.replace(/\s*\[[^\]]*\]\s*$/, ''));
  return figure.length > MAX_FIGURE ? null : { figure, unit: '', note: '', detail: figure === about(display) ? '' : display, worded: true };
}

const outsideBrackets = (text) => {
  let out = text;
  let before;
  do { before = out; out = out.replace(/\([^()]*\)/g, ''); } while (out !== before);
  return out.trim();
};

/** The text inside the bracket that opens `text`, and whether that bracket is all of it. */
function leadingGroup(text) {
  if (text[0] !== '(') return null;
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') {
      depth -= 1;
      if (!depth) return { inner: text.slice(1, i), all: i === text.length - 1 };
    }
  }
  return null;
}

const balanced = (text) => outsideBrackets(text).search(/[()]/) < 0;

/** The part of a remainder short enough to stand after the label, or ''. */
function noteOf(rest, isCount) {
  let text = rest.replace(/^[,;\s]+/, '');
  // "scintillation counters" only says again what the label of a count says.
  if (isCount) text = text.replace(/^(?:[A-Za-z][\w-]*\s)*[A-Za-z][\w-]*s(?=$|\s*\()/, '').trim();
  const group = leadingGroup(text);
  if (group && group.all) text = group.inner;
  // The card brackets the note itself: "per beam (design)" reads "per beam, design".
  if (text.length <= MAX_NOTE && balanced(text)) return text.replace(/(\S)\s+\(([^()]*)\)/g, '$1, $2');
  if (group && !group.all) return group.inner.length <= MAX_NOTE ? group.inner : '';
  const head = text.split(/[(;]|,(?!\d)/)[0].trim(); // not inside "1,000"
  return head && head.length <= (/^per /.test(head) ? MAX_PER_NOTE : MAX_NOTE) ? head : '';
}

/** The figure and unit a card prints, always the authored `display`'s own characters (only
 * "~" is printed "≈"). `keepUnit` keeps the word after a count, for a value whose label does
 * not name what is counted. */
export function figureOf(q, { keepUnit = false } = {}) {
  if (q == null) return null;
  if (typeof q === 'number') return { figure: q.toLocaleString('en-US'), unit: '', note: '', detail: '' };
  // "10~kg" is TeX's unbreakable space, not "about".
  const display = (typeof q === 'string' ? q : q.display ? String(q.display) : '').replace(/(\d)~(?=[A-Za-z])/g, '$1 ').trim();
  if (!display) {
    const n = q.value != null ? String(q.value) : (q.min != null && q.max != null ? `${q.min}–${q.max}` : null);
    return n == null ? null : { figure: `${q.approx ? '≈' : ''}${n}`, unit: q.unit || '', note: '', detail: '' };
  }
  const m = LEAD.exec(display);
  if (!m) return whole(display);
  const rest = display.slice(m[0].length).trim();
  // A count's word ("strings") is left to the label; a symbol (σ, %) is part of the number.
  const isCount = q.dimension === 'count' && !keepUnit && !/^[σ%°]/.test(m[2] || '');
  let unit = isCount ? '' : (m[2] || '').replace(/[,;]$/, '');
  if (!/(?:w\.e|mwe)\.$/.test(unit)) unit = unit.replace(/\.$/, '');
  // Never a bare number shorn of its unit, its error or the rest of a list or product.
  const hasError = /^[±+/|]/.test(rest) || /^\([^)]*[±+]/.test(rest) || /^ton/.test(rest) || /^-[A-Za-z]/.test(display.slice(m[0].trimEnd().length));
  const goesOn = /^(?:and |or |to |e[⁻⁺])/.test(rest) || /(?:^|\s)[×x]\s*[\d~≈]/.test(outsideBrackets(rest));
  if (hasError || goesOn || (q.unit && !unit && !isCount && q.dimension !== 'count')) return whole(display);
  const lead = m[1].trim();
  const figure = about(q.approx && /^\d/.test(lead) ? `≈${lead}` : lead);
  // Too long for a note, but never lose that a number is only a design.
  const aim = /(?:^|[(,;]\s*)(design|planned)\b/i.exec(rest);
  return { figure, unit, note: noteOf(rest, isCount) || (aim ? aim[1].toLowerCase() : ''), detail: rest ? display : '' };
}
const sourced = (key, label, q, pointer, extra = {}, options = {}) => {
  const f = figureOf(q, options);
  if (!f) return null;
  // A height measured from the WGS-84 ellipsoid (a GPS figure) is not one above the sea.
  if (label === 'above sea level' && /ellipsoid/i.test(q.display || '')) label = 'above the WGS-84 ellipsoid';
  // Not "aperture (aperture)".
  if (f.note && label.toLowerCase().includes(f.note.toLowerCase())) f.note = '';
  return { key, label, kind: 'sourced', pointer, ...f, ...extra };
};
const count = (key, n, one, many, extra = {}) => (n > 0
  ? { key, figure: n.toLocaleString('en-US'), unit: '', label: plural(n, one, many), kind: 'count', detail: '', ...extra } : null);
const date = (key, year, label, extra = {}) => (year
  ? { key, figure: String(year), unit: '', label, kind: 'date', detail: '', ...extra } : null);
const derived = (key, figure, label, detail, unit = '') => ({ key, figure, unit, label, kind: 'derived', detail });

const bare = (figure) => figure.replace(/^(?:≈|over |about |almost )/, '');
/** Whether two facts print the same number: one card never says it twice. */
const sameNumber = (a, b) => Boolean(a && b) && a.unit === b.unit && bare(a.figure) === bare(b.figure);
const unlessShown = (fact, shown) => (shown.some((other) => sameNumber(other, fact)) ? null : fact);
// Countries that take "the" after "in".
const THE = new Set(['AE', 'GB', 'NL', 'PH', 'US']);
const inCountry = (code) => `${THE.has(code) ? 'the ' : ''}${regionName(code)}`;

// ---- joins, built once per atlas --------------------------------------------
const NONE = [];
const cache = new WeakMap();
export function joinsOf(atlas, results = NONE, documents = NONE) {
  const hit = cache.get(atlas);
  if (hit && hit.results === results && hit.documents === documents) return hit;
  const j = { results, documents };
  const push = (map, id, row) => { if (id) (map.get(id) || map.set(id, []).get(id)).push(row); };
  const group = (rows, idsOf) => { const map = new Map(); for (const r of rows) for (const id of new Set(idsOf(r))) push(map, id, r); return map; };
  const experiments = Object.values(atlas.experiments || {});
  const detectors = Object.values(atlas.detectors || {});
  j.resultsByExperiment = group(results, (r) => r.experiment_ids || []);
  j.resultsByFacility = group(results, (r) => r.facility_ids || []);
  // A topic counts what is filed under its sub-topics too.
  const withParents = (row) => (row.topic_ids || []).flatMap((id) => {
    const chain = [];
    for (let at = id; at && !chain.includes(at); at = ((atlas.topics || {})[at] || {}).parent_id) chain.push(at);
    return chain;
  });
  j.resultsByTopic = group(results, withParents);
  j.experimentsByTopic = group(experiments, withParents);
  j.detectorsBySite = group(detectors, (d) => (d.placements || []).map((p) => p.site_id));
  j.acceleratorsBySite = group(Object.values(atlas.accelerators || {}), (a) => [a.site_id]);
  j.documentsByOwner = group(documents, (d) => d.owner_ids || []);
  cache.set(atlas, j);
  return j;
}

// ---- lifecycle --------------------------------------------------------------
const TOOK_DATA = new Set(['active']);
/** An interval of the laboratory that stood here before this one (the SNO cavern before
 * SNOLAB). It dates the place on the year slider, not this laboratory on its card. */
const earlier = (iv) => /^Predecessor:/.test(iv.label || '');
/** The first lifecycle interval that says the thing ran, with its pointer. */
function firstRun(record) {
  let best = null;
  (record.intervals || []).forEach((iv, i) => {
    if (!TOOK_DATA.has(iv.status) || (iv.start && iv.start.planned) || earlier(iv)) return;
    const y = yearOf(iv.start);
    if (y && (!best || y < best.year)) best = { year: y, pointer: `/intervals/${i}` };
  });
  return best;
}
function firstStart(record) {
  let best = null;
  (record.intervals || []).forEach((iv, i) => {
    if ((iv.start && iv.start.planned) || earlier(iv)) return;
    const y = yearOf(iv.start);
    if (y && (!best || y < best.year)) best = { year: y, pointer: `/intervals/${i}`, status: iv.status };
  });
  return best;
}
/** An experiment's short name: "CMS", else "its experiment". */
export function experimentName(experiment) {
  const names = [experiment.name, ...(experiment.aliases || [])].filter((name) => name && name.length <= 16);
  return names[0] || (/\(([^)]{2,16})\)\s*$/.exec(experiment.name || '') || [])[1] || 'its experiment';
}
/** What a result's headline number is, in words. A limit is called one. A mass is said where the result's own name says
 * the quoted energy is one; only a value with an error is called measured. */
function measuredWhat(r) {
  const kv = r.key_value || {};
  const named = keyValueName(r);
  if (named) return named;
  const measured = /±|\+-/.test(kv.display || '');
  if (measured && /eV/.test(kv.unit || '')) {
    if (/\bnew (boson|particle)\b/i.test(r.name || '')) return 'mass of the new boson';
    if (/\b(mass of|a mass|boson mass|quark mass)\b/i.test(r.name || '')) return 'measured mass';
  }
  return measured ? 'measured value' : 'key value';
}
/** The first year this record says is planned (a detector not built yet). */
function firstPlan(record) {
  let best = null;
  (record.intervals || []).forEach((iv, i) => {
    if (!(iv.start && iv.start.planned) && iv.status !== 'planned') return;
    const y = yearOf(iv.start);
    if (y && (!best || y < best.year)) best = { year: y, pointer: `/intervals/${i}` };
  });
  return best;
}
const BY_WORDS = { 'operating from': 'operating by', 'working since': 'working by', 'construction began': 'under construction by', 'commissioning began': 'commissioning by', 'recorded from': 'recorded by', proposed: 'proposed by', approved: 'approved by', 'planned start': 'planned by' };
const STARTED = { construction: 'construction began', proposed: 'proposed', approved: 'approved', commissioning: 'commissioning began', completed: 'recorded from', shutdown: 'shut down', cancelled: 'cancelled', planned: 'planned start' };
/** A dated fact of an interval, "≈" where the record calls its start approximate. */
function intervalDate(record, key, found, label) {
  const i = Number(found.pointer.split('/')[2]);
  const { start } = record.intervals[i];
  // "by 2008" is a bound, said as one: not "about 2008".
  if (startsBy(start)) return date(key, found.year, BY_WORDS[label] || label, { pointer: found.pointer });
  return date(key, found.year, label, { pointer: found.pointer, ...(start && start.approx ? { figure: `≈${found.year}` } : {}) });
}
function startFact(record, word) {
  const run = firstRun(record);
  // MIT is older than its campus here (and than the years the Atlas can date): not "operating from 1916".
  const moved = run && /^Moved here:/.test(record.intervals[run.pointer.split('/')[2]].label || '');
  if (run) return intervalDate(record, 'start', run, moved ? 'on this site from' : word);
  const start = firstStart(record);
  if (start) return intervalDate(record, 'start', start, STARTED[start.status] || 'first recorded');
  const plan = firstPlan(record);
  if (plan) return intervalDate(record, 'start', plan, 'planned start');
  const seg = (record.state_segments || [])[0];
  return seg ? derived('start', String(monthToYear(seg[0])), 'first recorded', 'The first year of the status the Atlas records') : null;
}
/** Months the state segments cover as active, as whole years. A date that names only a
 * year leaves months that are merely possible: they count, and the figure reads "about".
 * No tile where they are most of it, or where the first run is only known to be "by" a date. */
function yearsRunning(record) {
  const run = firstRun(record);
  if (run && startsBy(record.intervals[Number(run.pointer.split('/')[2])].start)) return null;
  const months = { certain: 0, possible: 0 };
  for (const [a, b, status, certainty] of record.state_segments || []) {
    if (TOOK_DATA.has(status)) months[certainty === 'certain' ? 'certain' : 'possible'] += b - a + 1;
  }
  if (months.possible > months.certain) return null;
  const years = Math.round((months.certain + months.possible) / 12);
  if (years < 1) return null;
  // A month or so in doubt (a start given to the month) does not make the figure "about".
  const about = months.possible >= 6;
  const detail = `Months the Atlas records it as active, added up${about ? '; about, because some of its dates are not exact' : ''}`;
  return derived('years', `${about ? '≈' : ''}${years}`, plural(years, 'year active', 'years active'), detail);
}
/** Where it is. Every place has coordinates, so they say little: see cardFacts(). */
function placeFact(coordinates, of) {
  const c = coordinates || {};
  if (c.lat == null || c.lon == null) return null;
  const one = (v, pos, neg) => `${c.approximate ? '≈' : ''}${Math.abs(v).toFixed(1)} ${v < 0 ? neg : pos}`;
  return { key: 'position', figure: `${one(c.lat, '°N', '°S')}, ${one(c.lon, '°E', '°W')}`, unit: '', label: 'position', kind: 'sourced',
    pointer: '/coordinates', of, worded: true, detail: c.approximate ? 'An approximate position for the place' : '',
    // The same position as two facts, for a record with too little else to make three.
    split: [['latitude', one(c.lat, '°N', '°S')], ['longitude', one(c.lon, '°E', '°W')]] };
}
const planFact = (record) => { const p = firstPlan(record); return p ? intervalDate(record, 'plan', p, 'planned next step') : null; };
const runningAt = (rows, t) => rows.filter((r) => activeIn(r.state_segments, t)).length;
const when = (t) => (t && t.range ? `${t.range[0]}–${t.range[1]}` : String((t && t.year) || ''));

const specFacts = (record, keys) => keys.map(([key, label, one]) => {
  const q = record.specs && record.specs[key];
  // A quantity may say itself what it is of ("liquid xenon in all", not "total mass").
  const fact = q && typeof q === 'object' ? sourced(key, q.label || label, q, `/specs/${key}`) : null;
  if (fact && one && fact.figure === '1') fact.label = one;
  return fact;
});

// Detector specs, most telling first; the third entry is the label for exactly one. Text
// specs are skipped by specFacts.
export const DETECTOR_KEYS = [
  ['total_mass', 'total mass'], ['target_mass', 'target mass'], ['fiducial_mass', 'fiducial mass'], ['active_mass', 'active mass'],
  ['isotope_mass', 'isotope mass'], ['length', 'long'], ['diameter', 'across'], ['tank_diameter', 'tank diameter'], ['tank_height', 'tank height'],
  ['cryostat_length', 'cryostat length'], ['cryostat_width', 'cryostat width'], ['cryostat_height', 'cryostat height'],
  ['central_detector_diameter', 'central detector diameter'], ['main_spectrometer_length', 'main spectrometer length'],
  ['main_spectrometer_diameter', 'main spectrometer diameter'], ['tpc_diameter', 'TPC diameter'], ['tpc_height', 'TPC height'],
  ['active_length', 'active length'], ['active_width', 'active width'], ['active_height', 'active height'],
  ['solenoid_field', 'solenoid field'], ['magnetic_field', 'magnetic field'], ['instrumented_volume', 'instrumented volume'], ['area', 'area covered'],
  ['mirror_area', 'mirror area'], ['string_count', 'strings', 'string'], ['station_count', 'stations', 'station'],
  ['station_spacing', 'between stations'], ['telescope_count', 'telescopes', 'telescope'],
  ['pmt_count', 'light sensors', 'light sensor'], ['sensor_count', 'sensors', 'sensor'], ['module_count', 'modules', 'module'],
  ['cryostat_count', 'cryostats', 'cryostat'], ['crystal_count', 'crystals', 'crystal'], ['pixel_count', 'pixels', 'pixel'],
  ['baseline', 'from the source'], ['depth', 'depth'], ['overburden', 'rock overhead'], ['altitude', 'altitude'], ['drift_length', 'drift length'],
  ['active_volume', 'active volume'], ['sensitive_volume', 'sensitive volume'], ['temperature', 'operating temperature'], ['threshold', 'energy threshold'],
  ['exposure', 'exposure'], ['energy_resolution', 'energy resolution'], ['height', 'high'], ['width', 'wide'], ['depth_max', 'deepest sensors'],
];
const SITE_KEYS = [['depth', 'underground'], ['depth_mwe', 'of shielding'], ['muon_flux', 'cosmic-ray muon flux'], ['altitude', 'above sea level'], ['depth_rock', 'of rock overhead']];

// Names that keep their capital at the start of a label.
const PROPER = /^(?:Bevatron|Cherenkov|Fly|Gd|Ge|Grande|Higgs|Low Background Chamber|Nuclear Track Detector|Roman|Technical Run)\b/;
/** Lower-case first letter for use inside a card, unless the first word is a name, a symbol
 * or an acronym ("NaI", "CsI[Na]", "B physics"). */
const lower = (label) => (/^[A-Z][a-z]+(?=$|[\s:,]|-[a-z])/.test(label) && !PROPER.test(label)
  ? label[0].toLowerCase() + label.slice(1) : label);

/** A collaboration's own headline count, with the "over", "about" or "almost" its source
 * puts on it. A round hundred with no such word is still printed as approximate. */
function headline(key, label, m) {
  const field = `${{ members: 'member', institutions: 'institution', countries: 'country' }[key]}_count`;
  const n = m[field];
  const word = m.qualifiers && m.qualifiers[field];
  const lead = word ? `${word} ` : (key !== 'countries' && n >= 100 && n % 100 === 0 ? '≈' : '');
  return { key, figure: `${lead}${n.toLocaleString('en-US')}`, unit: '', label, kind: 'sourced',
    pointer: `/membership/${field}`,
    detail: m.as_of ? `The collaboration's own count, as of ${m.as_of}` : "The collaboration's own count" };
}

const BY_TYPE = {
  facility(r, { j, t, atlas }) {
    const experiments = (r.experiment_ids || []).map((id) => atlas.experiments[id]).filter(Boolean);
    const site = atlas.sites[r.primary_site_id] || {};
    const running = runningAt(experiments, t);
    const specs = specFacts(r, [['depth', 'underground'], ['overburden', 'rock overhead'], ['altitude', 'above sea level'], ['area', 'area']]).filter(Boolean);
    return [
      count('experiments', experiments.length, 'experiment', undefined, { opens: 'experiments' }),
      count('running', running, `active in ${when(t)}`, `active in ${when(t)}`, { opens: 'experiments' }),
      ...specs,
      r.specs && r.specs.depth ? null : unlessShown(sourced('depth', 'underground', site.depth, '/depth', { of: site.id }), specs),
      r.specs && r.specs.altitude ? null : sourced('altitude', 'above sea level', site.altitude, '/altitude', { of: site.id }),
      startFact(r, 'operating from'),
      count('results', (j.resultsByFacility.get(r.id) || []).length, 'result', undefined, { opens: 'results' }),
      count('accelerators', (r.accelerator_ids || []).length, 'accelerator'),
      count('sites', (r.site_ids || []).length, 'site'),
      placeFact(site.coordinates, site.id),
    ];
  },
  experiment(r, { j, t, atlas }) {
    const specs = (r.key_specs || []).slice(0, 3).map((s, i) => sourced(`spec-${i}`, lower(s.label || ''), s.quantity, `/key_specs/${i}/quantity`));
    const collab = (r.collaboration_ids || []).map((id) => atlas.collaborations[id]).find((c) => c && c.membership && c.membership.institution_count);
    let institutions = collab ? { ...headline('institutions', 'institutions', collab.membership), of: collab.id } : null;
    // L3 lists its participating institutes as a key spec already.
    if (specs.some((s) => s && /institut/i.test(s.label) && sameNumber(s, institutions))) institutions = null;
    return [
      ...specs, startFact(r, 'operating from'),
      count('results', (j.resultsByExperiment.get(r.id) || []).length, 'result', undefined, { opens: 'results' }),
      institutions,
      yearsRunning(r),
      count('detectors', (r.detector_ids || []).length, 'detector', undefined, { opens: 'detectors' }),
      count('topics', (r.topic_ids || []).length, 'research topic'),
    ];
  },
  detector(r, { j, t, atlas }) {
    const experiments = (r.experiment_ids || []).map((e) => (typeof e === 'string' ? e : e.id)).filter((id) => atlas.experiments[id]);
    const results = new Set(experiments.flatMap((id) => (j.resultsByExperiment.get(id) || []).map((x) => x.id)));
    const site = (r.placements || []).map((p) => atlas.sites[p.site_id]).find(Boolean) || {};
    const specs = specFacts(r, DETECTOR_KEYS).filter(Boolean).slice(0, 4);
    return [
      ...specs, startFact(r, 'operating from'),
      // A string array's deepest sensors are often its site's depth.
      specs.some((s) => s.key === 'depth') ? null : unlessShown(sourced('site-depth', 'underground', site.depth, '/depth', { of: site.id }), specs),
      specs.some((s) => s.key === 'altitude') ? null : sourced('site-altitude', 'above sea level', site.altitude, '/altitude', { of: site.id }),
      count('subsystems', (r.subsystems || []).length, 'part described', 'parts described', { opens: 'subsystems' }),
      yearsRunning(r),
      count('results', results.size, 'result from its experiment', 'results from its experiment'),
      count('experiments', experiments.length, 'experiment', undefined, { opens: 'experiments' }),
      count('sites', new Set((r.placements || []).map((p) => p.site_id)).size, 'site recorded', 'sites recorded', { opens: 'placements' }),
    ];
  },
  site(r, { j, t, atlas }) {
    // Those of the detectors placed here, as the panel's "Experiments hosted" lists them.
    const experiments = [...new Set((j.detectorsBySite.get(r.id) || []).flatMap((d) => d.experiment_ids || []))].filter((id) => atlas.experiments[id]);
    const map = (atlas.maps || {})[r.map_id];
    return [
      ...SITE_KEYS.filter(([k]) => k !== 'depth_rock' || !r.depth).map(([k, label]) => sourced(k, label, r[k], `/${k}`)),
      count('detectors', (j.detectorsBySite.get(r.id) || []).length, 'detector', undefined, { opens: 'detectors' }),
      count('experiments', experiments.length, 'experiment', undefined, { opens: 'experiments' }),
      (r.state_segments || []).length ? derived('start', String(monthToYear(r.state_segments[0][0])), 'in use from', 'The first year of the experiments and dates the Atlas records here') : null,
      count('accelerators', (j.acceleratorsBySite.get(r.id) || []).length, 'accelerator', undefined, { opens: 'accelerators' }),
      placeFact(r.coordinates),
      map ? count('drawn', map.to_scale_count, 'thing drawn to scale on its map', 'things drawn to scale on its map') : null,
      count('lab-experiments', ((atlas.facilities[r.facility_id] || {}).experiment_ids || []).length, 'experiment at its laboratory', 'experiments at its laboratory'),
    ];
  },
  accelerator(r, { j }) {
    const runs = (r.intervals || []).filter((i) => i.kind === 'run').length;
    return [
      ...specFacts(r, [['cms_energy', 'collision energy'], ['beam_energy', 'beam energy'], ['circumference', 'around'], ['length', 'long'], ['peak_luminosity', 'peak luminosity'], ['injection_energy', 'injection energy'], ['depth', 'underground']]).filter(Boolean).slice(0, 4),
      startFact(r, 'operating from'),
      count('experiments', (r.serves_experiment_ids || []).length, 'experiment served', 'experiments served', { opens: 'experiments' }),
      yearsRunning(r), count('runs', runs, 'run recorded', 'runs recorded', { opens: 'timeline' }),
      count('beamlines', (r.beamline_ids || []).length, 'beamline', undefined, { opens: 'beamlines' }),
      planFact(r),
      count('documents', (j.documentsByOwner.get(r.id) || []).length, 'design document', undefined, { opens: 'documents' }),
      count('chain', (r.fed_by_accelerator_ids || []).length + (r.feeds_accelerator_ids || []).length, 'machine linked to it', 'machines linked to it', { opens: 'chain' }),
    ];
  },
  beamline(r) {
    const i = (r.baselines || []).findIndex((b) => b.distance);
    return [
      i >= 0 ? sourced('baseline', 'to the far detector', r.baselines[i].distance, `/baselines/${i}/distance`) : null,
      ...specFacts(r, [['proton_energy', 'proton energy'], ['beam_power', 'beam power']]),
      startFact(r, 'operating from'),
      count('experiments', (r.experiment_ids || []).length, 'experiment', undefined, { opens: 'experiments' }),
      yearsRunning(r),
    ];
  },
  collaboration(r, { j, atlas, membership }) {
    const experiments = (r.experiment_ids || []).map((id) => atlas.experiments[id]).filter(Boolean);
    const m = r.membership || {};
    const results = new Set((r.experiment_ids || []).flatMap((id) => (j.resultsByExperiment.get(id) || []).map((x) => x.id)));
    return [
      m.member_count ? headline('members', 'members', m) : null,
      m.institution_count ? headline('institutions', 'institutions', m) : null,
      m.country_count ? headline('countries', 'countries', m) : null,
      m.institution_count ? null : count('roster', ((membership && membership.members) || []).length, 'institution on the Atlas roster', 'institutions on the Atlas roster', { opens: 'institutions' }),
      yearOf(r.formation) ? date('formed', yearOf(r.formation), 'formed', { pointer: '/formation' }) : startFact(r, 'working since'),
      count('results', results.size, 'result', undefined),
      count('experiments', (r.experiment_ids || []).length, 'experiment'),
      yearsRunning(r),
      count('detectors', new Set(experiments.flatMap((e) => e.detector_ids || [])).size, 'detector'),
      count('topics', new Set(experiments.flatMap((e) => e.topic_ids || [])).size, 'research topic'),
      count('documents', (j.documentsByOwner.get(r.id) || []).length, 'document'),
    ];
  },
  institution(r, { j, atlas, institutions }) {
    const collabs = (r.collaboration_ids || []).map((id) => atlas.collaborations[id]).filter(Boolean);
    const experiments = new Set(collabs.flatMap((c) => c.experiment_ids || []));
    const facilities = new Set([...experiments].flatMap((id) => (atlas.experiments[id] || {}).facility_ids || []));
    const same = Object.values(institutions || {}).filter((x) => x.country === r.country).length;
    return [
      count('collaborations', collabs.length, 'collaboration', undefined, collabs.length > 1 ? { opens: 'collaborations' } : {}),
      count('experiments', experiments.size, 'experiment'),
      count('facilities', facilities.size, 'laboratory it works at', 'laboratories it works at'),
      count('same-country', same, `Atlas institution in ${inCountry(r.country)}`, `Atlas institutions in ${inCountry(r.country)}`),
      placeFact(r.coordinates),
    ];
  },
  result(r, { j, atlas }) {
    const year = yearOf(r.date);
    const others = new Set((r.experiment_ids || []).flatMap((id) => (j.resultsByExperiment.get(id) || []).map((x) => x.id)).filter((id) => id !== r.id));
    const start = (r.experiment_ids || []).map((id) => atlas.experiments[id]).filter(Boolean).map((e) => { const run = firstRun(e); return run && { ...run, experiment: e }; }).filter(Boolean).sort((a, b) => a.year - b.year)[0];
    const topic = atlas.topics[(r.topic_ids || [])[0]];
    const onTopic = topic ? (j.resultsByTopic.get(topic.id) || []).length : 0;
    const topicName = topic && (topic.name.length <= 30 ? lower(topic.name) : 'this topic');
    const significance = /^\W*\d[\d.]*\s*σ/.test(r.significance || '') ? sourced('significance', 'significance', r.significance, '/significance') : null;
    // Many key values are limits: the label says which side they bound (measuredWhat).
    const kv = r.key_value;
    const value = sourced('key_value', measuredWhat(r), kv, '/key_value', {}, { keepUnit: true });
    const repeats = value && significance && `${value.figure}${value.unit}` === `${significance.figure}${significance.unit}`;
    return [
      repeats ? null : value,
      significance,
      date('year', year, { announcement: 'announced', preprint: 'preprint', publication: 'published' }[r.date_kind] || 'dated', { pointer: '/date' }),
      start && year - start.year >= 1 ? derived('after', String(year - start.year), `${plural(year - start.year, 'year', 'years')} after ${experimentName(start.experiment)} began taking data`, `${year} minus ${start.year}, the year its experiment began operating`) : null,
      count('others', others.size, 'other result from this experiment', 'other results from this experiment'),
      topic ? count('topic', onTopic, `result on ${topicName}`, `results on ${topicName}`) : null,
      count('experiments', (r.experiment_ids || []).length, 'experiment'),
    ];
  },
  document(r, { j, atlas }) {
    const owners = r.owner_ids || [];
    const experiments = new Set(owners.flatMap((id) => (atlas.experiments[id] ? [id] : ((atlas.detectors[id] || atlas.collaborations[id] || atlas.facilities[id] || atlas.accelerators[id] || {}).experiment_ids || []))).map((e) => (typeof e === 'string' ? e : e.id)));
    const siblings = new Set(owners.flatMap((id) => (j.documentsByOwner.get(id) || []).map((d) => d.id)).filter((id) => id !== r.id));
    const results = new Set([...experiments].flatMap((id) => (j.resultsByExperiment.get(id) || []).map((x) => x.id)));
    return [
      date('year', yearOf(r.date), 'published', { mark: 'on the document' }),
      count('owners', owners.length, 'Atlas record it describes', 'Atlas records it describes', { opens: 'owners' }),
      count('siblings', siblings.size, 'other document on the same project', 'other documents on the same project'),
      count('results', results.size, 'result from the experiment', 'results from the experiment'),
      count('topics', new Set([...experiments].flatMap((id) => (atlas.experiments[id] || {}).topic_ids || [])).size, 'research topic'),
    ];
  },
  topic(r, { j, t, atlas }) {
    const experiments = j.experimentsByTopic.get(r.id) || [];
    const results = j.resultsByTopic.get(r.id) || [];
    const first = results.map((x) => yearOf(x.date)).filter(Boolean).sort((a, b) => a - b)[0];
    const facilities = new Set(experiments.flatMap((e) => e.facility_ids || []));
    return [
      count('experiments', experiments.length, 'experiment', undefined, { opens: 'experiments' }),
      count('running', runningAt(experiments, t), `active in ${when(t)}`, `active in ${when(t)}`, { opens: 'experiments' }),
      count('results', results.length, 'result', undefined, { opens: 'results' }),
      first ? derived('first', String(first), 'earliest result here', 'The oldest result on this topic that the Atlas holds, not the first ever') : null,
      count('facilities', facilities.size, 'laboratory', 'laboratories'),
      count('observables', (r.observables || []).length, 'thing measured', 'things measured', { opens: 'observables' }),
    ];
  },
  map(r, { atlas, t }) {
    // The first number of a ring's laboratory is the ring: the largest one there, running that year.
    const ring = Object.values((atlas && atlas.accelerators) || {})
      .filter((a) => a.facility_id === r.facility_id && a.specs && a.specs.circumference && a.specs.circumference.value >= 1000
        && ['active', 'upgrade', 'shutdown', 'commissioning'].includes((statusForTimeline(a.state_segments, t && (t.year != null || t.range) ? t : { year: new Date().getFullYear() }) || {}).status))
      .sort((a, b) => b.specs.circumference.value - a.specs.circumference.value)[0];
    const km = r.extent_m / 1000;
    const below = (r.levels || []).filter((l) => l.depth_m).length;
    return [
      ring ? sourced('ring', `around the ${(ring.aliases || []).filter((n) => n.length >= 3).sort((a, b) => a.length - b.length)[0] || ring.name}`, ring.specs.circumference, '/specs/circumference', { of: ring.id }) : null,
      derived('extent', km >= 1 ? km.toLocaleString('en-US', { maximumFractionDigits: 1 }) : String(r.extent_m), 'across', 'Width of the area the map draws', km >= 1 ? 'km' : 'm'),
      count('drawn', r.to_scale_count, 'thing drawn to scale', 'things drawn to scale'),
      count('unlocated', r.unlocated_count, 'thing not drawn: position not verified', 'things not drawn: positions not verified'),
      count('below', below, 'level underground', 'levels underground'),
      count('sites', (r.site_ids || []).length, 'site'),
    ];
  },
  person(rows) { // [{ collaboration, experiments, institution, row }] from views/person.js buildRows()
    const uniq = (list) => new Set(list.filter(Boolean)).size;
    const starts = rows.map((x) => yearOf(x.row.start)).filter(Boolean).sort((a, b) => a - b);
    return [
      count('collaborations', uniq(rows.map((x) => x.row.collaboration_id)), 'collaboration'),
      count('experiments', uniq(rows.flatMap((x) => x.experiments.map((e) => e.id))), 'experiment'),
      count('institutions', uniq(rows.map((x) => x.row.institution_id)), 'institution'),
      count('places', uniq(rows.flatMap((x) => x.experiments.flatMap((e) => e.site_ids || []))), 'experiment site'),
      date('since', starts[0], 'first membership recorded'),
    ];
  },
};

/** Up to five facts, sourced ones first in the order the type names them. A position counts
 * as a key number only where fewer than three others exist; on a facility or an institution
 * it may also fill a free place, after everything else. */
export function cardFacts(type, record, ctx = {}) {
  const make = BY_TYPE[type];
  if (!make || !record) return [];
  const j = ctx.atlas ? joinsOf(ctx.atlas, ctx.results, ctx.documents) : null;
  const seen = new Set();
  let facts = make(record, { ...ctx, j, t: ctx.timelineState || {} })
    .filter((f) => f && f.figure && !seen.has(f.key) && seen.add(f.key));
  const others = facts.filter((f) => f.key !== 'position').length;
  const fills = type === 'facility' || type === 'institution';
  if (!fills && others >= MIN_FACTS) facts = facts.filter((f) => f.key !== 'position');
  facts = facts.flatMap(({ split, ...fact }) => (split && others + 1 < MIN_FACTS
    ? split.map(([name, figure]) => ({ ...fact, key: name, label: name, figure, worded: false })) : [fact]));
  return facts.slice(0, MAX_FACTS);
}
