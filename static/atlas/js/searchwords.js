// searchwords.js: what the search box knows beyond the names in search.json. Loaded with the search
// data (app.js), never with the first screen; tests/search_newcomer.mjs builds the same.
//
//   rows     the glossary's terms (a row opens the definition) and the things of the interface that
//            have no record: globe, timeline, poster, time-lapse, projector mode, about, help;
//   rewrite  a few plain-English readings ("atom smasher" is an accelerator, "sun" is solar);
//   ask      questions that want a list, answered from the records' own relations: a kind of thing
//            in a place ("detectors in Japan"), a technology ("liquid argon"), a subject's detectors
//            ("dark matter detector"), a year or a decade;
//   weight   which of two equal matches comes first: the Atlas's coverage tier (A before D), and
//            for results the hand-picked landmarks.

import { LANDMARK_IDS } from './result-types.js';

const page = (id, name, aliases, subtitle, extra) => ({
  type: 'view', id: `view:page/${id}`, name, aliases, subtitle, kind: 'Page', ...extra,
});

export const PAGE_ROWS = [
  page('globe', 'Globe', ['map', 'world map', 'the globe'], 'Every place in the Atlas on a globe', { patch: { entity: null } }),
  page('timeline', 'Timeline', ['time line', 'history of particle physics'], 'The year bar under the globe', { patch: { entity: null } }),
  page('timelapse', 'Time-lapse: watch CMS being built', ['time lapse', 'timelapse', 'being built', 'watch it being built'],
    'A button on a 3D model with dated parts', { patch: { entity: { type: 'view', slug: 'model/cms' } } }),
  page('poster', 'Poster: save a picture of this view', ['poster', 'print a poster', 'save image', 'download a picture'],
    'Menu, then save image', { press: 'export-btn' }),
  page('projector', 'Projector mode for classrooms', ['classroom', 'classroom mode', 'for teachers', 'teachers', 'teaching'],
    'Larger type and a light theme', { press: 'theme-btn' }),
  page('about', 'About the Atlas', ['about', 'methodology', 'how the atlas is made'], 'Sources and coverage', { href: '/atlas/about.html' }),
  page('help', 'Help and questions to start from', ['help', 'how to use the atlas'], 'Guided start', { press: 'help-btn' }),
];

/** Other names for a term, beyond its title and match words. */
const TERM_ALSO = {
  'cherenkov-light': ['Cherenkov radiation'],
  'photomultiplier-tube': ['photomultiplier', 'PMT'],
  'time-projection-chamber': ['TPC'],
  'metres-water-equivalent': ['mwe'],
  'significance-sigma': ['sigma'],
};

export function glossaryRows(terms) {
  return (terms || []).map((term) => {
    const name = term.title.replace(/\s*\([^)]*\)\s*$/, '');
    const bracket = /\(([^)]*)\)\s*$/.exec(term.title);
    return {
      type: 'term', id: `term:${term.id}`, name,
      aliases: [...new Set([term.id.replace(/-/g, ' '), ...(bracket ? [bracket[1]] : []), ...(TERM_ALSO[term.id] || [])])],
      subtitle: 'Glossary', define: term.id,
    };
  });
}

// Read in this order, on the folded words joined by spaces. Each is a plain reading of the words,
// not a fact about any record.
const REWRITES = [
  [/\batom smashers?\b/, 'collider'],
  [/^(?:the )?sun$/, 'solar neutrinos'],
  [/\b(?:what is )?(?:the )?universe made(?: up)?(?: of)?\b/, 'dark matter'],
  [/^(?:how old is )?(?:the )?universe$/, 'cosmology'],
  [/^big bang$/, 'cosmology'],
];

export function rewrite(words) {
  let text = words.join(' ');
  for (const [from, to] of REWRITES) text = text.replace(from, to);
  return text.split(' ').filter(Boolean);
}

// ---- where ------------------------------------------------------------------
const DEMONYMS = {
  american: 'US', british: 'GB', english: 'GB', england: 'GB', uk: 'GB', britain: 'GB', usa: 'US', america: 'US',
  canadian: 'CA', chinese: 'CN', french: 'FR', german: 'DE', indian: 'IN', italian: 'IT', japanese: 'JP',
  korea: 'KR', korean: 'KR', russian: 'RU', spanish: 'ES', swiss: 'CH', antarctic: 'AQ',
};
const AFRICA = ['ZA', 'NA', 'MA', 'EG', 'DZ', 'BW', 'KE', 'TZ'];
const SETTING_WORDS = [
  [/\b(?:in|down) (?:a )?mines?\b/, ['mine']],
  [/\bunder (?:the )?(?:sea|ocean|water)\b|\bunderwater\b/, ['sea', 'lake']],
  [/\bin (?:outer )?space\b|\bin orbit\b|\bspace station\b/, ['space']],
  [/\bunder (?:the )?ice\b/, ['under ice']],
];
// The word that says what kind of thing is wanted, and the records that are that.
const KINDS = [
  [/^(?:labs?|laboratory|laboratories|facility|facilities)$/, ['facility']],
  [/^(?:sites?|places?)$/, ['facility', 'site']],
  [/^experiments?$/, ['experiment', 'detector']],
  [/^(?:detectors?|telescopes?|observatory|observatories)$/, ['detector', 'experiment', 'facility']],
  [/^(?:colliders?|accelerators?)$/, ['accelerator', 'facility']],
];
const FILLERS = new Set(['a', 'an', 'the', 'in', 'on', 'at', 'of', 'is', 'are', 'there', 'any', 'what', 'which', 'where', 'do', 'does']);
const TECHNOLOGIES = [
  [/^liquid argon(?: detectors?| experiments?)?$/, ['lar_tpc', 'argon_tpc']],
  [/^liquid xenon(?: detectors?| experiments?)?$/, ['xenon_tpc']],
  [/^water (?:cherenkov )?(?:detectors?|experiments?)$|^water cherenkov$/, ['water_cherenkov']],
  [/^germanium (?:detectors?|experiments?)$/, ['germanium']],
];

const COUNTRY_NAMES = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
const TIER = { A: 0, B: 1, C: 2, D: 3 };

export function createHints(atlas, results, entries) {
  const table = (name) => atlas[name] || {};
  const sites = table('sites');
  const facilities = table('facilities');
  const experiments = table('experiments');
  const detectors = table('detectors');
  const known = new Set(entries.map((entry) => entry.id));
  const tierOf = (record) => TIER[record?.coverage?.tier] ?? 2;

  // ---- weight
  const weight = new Map();
  for (const records of [experiments, detectors, facilities, table('accelerators'), table('collaborations')]) {
    for (const record of Object.values(records)) weight.set(record.id, tierOf(record));
  }
  // A collaboration or detector without a tier of its own stands where its experiment does.
  for (const experiment of Object.values(experiments)) {
    for (const id of [...(experiment.detector_ids || []), ...(experiment.collaboration_ids || [])]) {
      weight.set(id, Math.min(weight.get(id) ?? 2, tierOf(experiment)));
    }
  }
  LANDMARK_IDS.forEach((id, i) => weight.set(id, -1 + i / 1000));

  // ---- where each record is: country codes, and the settings of its sites
  const places = new Map();
  const at = (id, countries, settings = []) => {
    const had = places.get(id) || { countries: new Set(), settings: new Set() };
    for (const c of [...countries].flat(2)) if (c) had.countries.add(c);
    for (const s of settings) if (s) had.settings.add(s);
    places.set(id, had);
  };
  // A mine is a site whose own name, or whose underground laboratory's, says so.
  const inMine = (s) => s.setting === 'underground'
    && /\bmine\b/i.test([s.name, facilities[s.facility_id]?.name, ...(s.aliases || []), facilities[s.facility_id]?.summary?.text ?? facilities[s.facility_id]?.summary].join(' '));
  // Under the ice is a site on ice with a depth: the telescopes that stand on the polar plateau are not.
  const underIce = (s) => s.setting === 'ice' && s.depth;
  const siteAt = (id, siteId, onTop = false) => {
    const s = sites[siteId];
    if (s) at(id, [s.country], [s.setting, inMine(s) ? 'mine' : null, underIce(s) && !onTop ? 'under ice' : null]);
  };
  for (const site of Object.values(sites)) siteAt(site.id, site.id);
  for (const facility of Object.values(facilities)) {
    at(facility.id, [facility.countries || [], facility.country || []]);
    // Its setting is that of its main site: a far detector in a mine does not put its laboratory there.
    for (const id of facility.site_ids || []) {
      if (!facility.primary_site_id || id === facility.primary_site_id) siteAt(facility.id, id);
      else at(facility.id, [sites[id]?.country]);
    }
  }
  for (const detector of Object.values(detectors)) {
    // An air-shower array (IceTop) lies on the surface above the array that shares its site.
    const onTop = (detector.technology_classes || []).includes('air_shower_array');
    for (const placement of detector.placements || []) siteAt(detector.id, placement.site_id, onTop);
  }
  for (const accelerator of Object.values(table('accelerators'))) {
    siteAt(accelerator.id, accelerator.site_id);
    at(accelerator.id, places.get(accelerator.facility_id)?.countries || []);
  }
  for (const experiment of Object.values(experiments)) {
    for (const id of experiment.site_ids || []) siteAt(experiment.id, id);
    for (const id of [...(experiment.detector_ids || []), ...(experiment.facility_ids || [])]) {
      const there = places.get(id);
      if (there) at(experiment.id, there.countries, detectors[id] ? there.settings : []);
    }
  }
  // Something in orbit has no site: its record says so itself (`in_orbit`).
  for (const record of [...Object.values(experiments), ...Object.values(detectors)]) {
    if (record.in_orbit) at(record.id, [], ['space']);
  }
  const countryOf = new Map();
  for (const { countries } of places.values()) {
    for (const code of countries) {
      const name = COUNTRY_NAMES?.of(code);
      if (name) countryOf.set(name.toLowerCase(), code);
    }
  }
  countryOf.set('antarctica', 'AQ');
  for (const [word, code] of Object.entries(DEMONYMS)) countryOf.set(word, code);
  countryOf.set('south korea', 'KR');

  // In order: the kinds as listed, then the coverage tier, then the shorter name.
  const names = new Map(entries.map((entry) => [entry.id, entry.name]));
  const order = (ids, types) => [...ids].filter((id) => known.has(id)).sort((a, b) => (weight.get(a) ?? 2) - (weight.get(b) ?? 2)
    || types.indexOf(a.split(':')[0]) - types.indexOf(b.split(':')[0])
    || names.get(a).length - names.get(b).length);
  const located = (test, types) => order([...places].filter(([id, p]) => types.includes(id.split(':')[0]) && test(p))
    .map(([id]) => id), types);

  function placeQuestion(words) {
    // "in space" lists what is in orbit, never rows that merely say "space".
    let text = ` ${words.join(' ')} `;
    let test = null;
    for (const [pattern, settings] of SETTING_WORDS) {
      if (!pattern.test(text)) continue;
      text = text.replace(pattern, ' ');
      test = (p) => settings.some((s) => p.settings.has(s));
    }
    let alone = false; // the place word by itself is already a question
    if (!test) {
      if (/ africa /.test(text)) {
        text = text.replace(' africa ', ' ');
        test = (p) => AFRICA.some((c) => p.countries.has(c));
        alone = true;
      }
      // The longest name first: "south korea" before "korea".
      for (const [name, code] of [...countryOf].sort((a, b) => b[0].length - a[0].length)) {
        if (test || !text.includes(` ${name} `)) continue;
        text = text.replace(` ${name} `, ' ');
        test = (p) => p.countries.has(code);
        alone = ['england', 'english', 'british', 'korea', 'korean'].includes(name);
      }
    } else alone = true;
    if (!test) return null;
    const rest = text.split(' ').filter((w) => w && !FILLERS.has(w));
    const kinds = rest.map((word) => KINDS.find(([pattern]) => pattern.test(word)));
    // Anything else in the question ("dark matter Italy") is for the ordinary matcher.
    if (kinds.some((kind) => !kind) || (!rest.length && !alone)) return null;
    if (kinds.length) return located(test, kinds[0][1]);
    // A place alone: its laboratories first, then what runs there.
    const types = ['facility', 'experiment', 'detector', 'site'];
    return located(test, types).sort((a, b) => types.indexOf(a.split(':')[0]) - types.indexOf(b.split(':')[0]));
  }

  function technologyQuestion(words) {
    const text = words.join(' ');
    const found = TECHNOLOGIES.find(([pattern]) => pattern.test(text));
    if (!found) return null;
    const ids = new Set();
    for (const detector of Object.values(detectors)) {
      if (!(detector.technology_classes || []).some((c) => found[1].includes(c))) continue;
      ids.add(detector.id);
      for (const id of detector.experiment_ids || []) ids.add(typeof id === 'string' ? id : id.id);
    }
    return order(ids, ['experiment', 'detector']);
  }

  // "dark matter detector": the subject's page, then what looks for it.
  function subjectQuestion(words) {
    if (words.length < 2 || !/^(?:detectors?|experiments?)$/.test(words[words.length - 1])) return null;
    const subject = words.slice(0, -1).join(' ');
    const plain = (name) => name.toLowerCase().replace(/ physics$/, '').replace(/s$/, ''); // "higgs" is "Higgs physics"
    const topic = Object.values(table('topics')).find((t) => [t.name, ...(t.aliases || [])]
      .some((n) => plain(n) === plain(subject)));
    if (!topic) return null;
    const under = new Set([topic.id]);
    for (let grew = true; grew;) {
      grew = false;
      for (const t of Object.values(table('topics'))) {
        if (!under.has(t.id) && under.has(t.parent_id)) { under.add(t.id); grew = true; }
      }
    }
    const ids = Object.values(experiments).filter((x) => (x.topic_ids || []).some((id) => under.has(id))).map((x) => x.id);
    // Those whose first subject this is, before those that also look for it.
    const own = (id) => Number(!under.has(experiments[id].topic_ids[0]));
    return [topic.id, ...order(ids, ['experiment']).sort((a, b) => own(a) - own(b))];
  }

  // "1983", "2012 discoveries", "discoveries in the 1970s": landmarks first, then what announced a
  // discovery, then the other results of those years; tours named for the year keep the lead.
  function yearQuestion(words) {
    const rest = words.filter((w) => !/^(?:discover\w*|results?|in|the|from|of|physics)$/.test(w));
    const match = rest.length === 1 && /^(19\d0s|20\d0s|19\d\d|20\d\d)$/.exec(rest[0]);
    if (!match) return null;
    const from = Number(match[1].slice(0, 4));
    const to = match[1].endsWith('s') ? from + 9 : from;
    const list = (results || []).filter((r) => {
      const year = Number(String(r.date?.value ?? r.date ?? '').slice(0, 4));
      return year >= from && year <= to && known.has(r.id);
    });
    if (!list.length) return null;
    const standing = (r) => ['discovery', 'first_detection', 'observation', 'evidence'].indexOf(r.result_type);
    const rank = (r) => (standing(r) < 0 ? 4 : standing(r));
    list.sort((a, b) => (weight.get(a.id) ?? 2) - (weight.get(b.id) ?? 2) || rank(a) - rank(b)
      || names.get(a.id).length - names.get(b.id).length);
    const tours = from === to ? entries.filter((e) => e.type === 'tour' && `${e.name} ${e.subtitle}`.includes(match[1])).map((e) => e.id) : [];
    return [...tours, ...list.map((r) => r.id)];
  }

  // null: not such a question. A list, possibly empty: the answer.
  const ask = (words) => placeQuestion(words) ?? technologyQuestion(words) ?? subjectQuestion(words) ?? yearQuestion(words);
  return { rewrite, ask, weight };
}

/** Everything app.js hands the search box: the rows to search and the hints to rank them with. */
export function searchData({ entries, atlas, results, terms }) {
  const rows = [...entries, ...glossaryRows(terms), ...PAGE_ROWS];
  return { entries: rows, hints: atlas ? createHints(atlas, results, rows) : { rewrite } };
}
