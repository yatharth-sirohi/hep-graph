// searchrank.js — how the search box (search.js) matches and ranks a query.
//
// A query is read as words, not as one string. Text and query are folded the
// same way (case, accents, superscripts and punctuation all dropped), so
// "prevessin", "Prévessin" and "PREVESSIN" are one thing and "Super Kamiokande"
// finds "Super-Kamiokande".
//
//   1. Every word has to match (AND), each against the entry's name, its
//      aliases, its subtitle ("Observation · 2012") or — for experiments,
//      facilities and results — the names of the research topics the Atlas
//      files it under. That last step is what lets "Higgs"
//      reach ATLAS, CMS and CERN, and the CMS discovery paper whose own title
//      never says "Higgs". It uses only relations already in the data
//      (`topic_ids` on experiments and results, `experiment_ids` on
//      facilities); nothing is invented, and a row found this way says
//      which topic it came through.
//      A word matches at the start of a word, or across a hyphen or a space typed away
//      ("superkamiokande" finds Super-Kamiokande); never from the middle of a word
//      ("libra" is not "calibration").
//   2. Entries that match every word only once the words are relaxed (a plural
//      or a verb ending dropped: "neutrinos" -> "neutrino", "discovered" ->
//      "discover"; "discovery" also reads as "observation", the word the Atlas
//      uses for a discovery paper) follow the ones that match as typed.
//   3. If nothing matches every word either way, entries matching any word are
//      listed, those matching the most words first. A list that is never
//      empty while some word matches something: "No match" is only said when
//      no word of the query is in the Atlas at all.
//
// A query about a discovery ("Higgs discovery", "where was the Higgs
// discovered") is asking for the paper that announced it, not for every later
// paper that mentions the word. When the query has a word of that family, the
// results of a discovery kind (Discovery, or an Observation whose own title
// announces a new thing: "Observation of a new ...", "Discovery of ...", "First
// observation of ...") that match it come first — and, for an ordinary
// Observation, only the earliest of them for the research topic the query names.
// Nothing is named in the code: the kinds and years come from the entries.
//
// What a newcomer types is forgiven in a few small ways:
//   - a name typed apart or run together is the name ("ice cube", "superk", "belle 2");
//   - "CMS experiment" is CMS, among experiments (the last word names the kind of record);
//   - a country's name finds the facilities there, whose subtitle only carries its code;
//   - one slip of the fingers ("tevetron", "atlass", "dark mater") is corrected, but only when no
//     name holds the query as typed; "grand sasso" is found inside a longer name the same way.
//
// Rows are ordered by how directly they answer: an exact or prefix match on a
// name or alias first (as before), then the words together in a name or alias,
// then spread over name and subtitle, then through a topic. The type order
// (experiment before facility before ...) and shorter names break ties. Two
// exceptions, for a reader who typed one broad word: a research topic whose name
// begins with it comes straight after any exact match, and the many near-alike
// "Beam through the Earth" rows give up all but one of the first ten places
// unless the query asks for a beam.

//: Which kind of thing a person most likely means when several records match. A view (a chart, a
//: section) has a name of its own and few rivals for it, so when it matches as well as a record does,
//: "energy frontier" and "going underground" lead to the chart and not to a topic of the same words.
export const TYPE_ORDER = ['view', 'experiment', 'facility', 'collaboration', 'site', 'detector',
  'accelerator', 'beamline', 'topic', 'term', 'tour', 'result', 'document', 'institution'];

// Question words and fillers: "where was the Higgs discovered" is about the
// Higgs and a discovery. Dropped only while some other word remains.
const STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'is', 'was', 'were', 'are', 'be',
  'by', 'with', 'from', 'what', 'where', 'when', 'who', 'which', 'how', 'why', 'did', 'do', 'does',
  'it', 'its', 'about', 'this', 'that', 'as', 'into',
]);

// More filler, but only in a question ("how long is the LHC"): "long baseline" keeps its "long".
const QUESTION_START = new Set(['what', 'where', 'when', 'who', 'which', 'how', 'why', 'is', 'are', 'can', 'do', 'does', 'did']);
const QUESTION_WORDS = new Set(['there', 'long', 'old', 'made', 'make', 'work', 'works', 'happen', 'happens', 'can',
  'i', 'we', 'you', 'much', 'many']);

// British spellings and a few common misspellings, read as one word on both sides.
const SPELLINGS = new Map([
  ['centre', 'center'], ['centres', 'centers'], ['flavour', 'flavor'], ['flavours', 'flavors'], ['colour', 'color'],
  ['metre', 'meter'], ['metres', 'meters'], ['neutrinoes', 'neutrinos'], ['antartica', 'antarctica'],
  ['acclerator', 'accelerator'], ['acelerator', 'accelerator'], ['detecter', 'detector'], ['detecters', 'detectors'],
]);

// Query words that also mean something the Atlas files under another word,
// keyed by the relaxed (stemmed) form. Kept deliberately tiny.
const SYNONYMS = new Map([
  ['discover', ['observation']],
  ['graph', ['plot']], // the Atlas calls its graphs plots
]);

/** Lower-case, accent-free, superscript-free text. */
export function fold(text) {
  return String(text == null ? '' : text)
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe')
    .replace(/[øð]/g, 'o')
    .replace(/[łŀ]/g, 'l')
    .replace(/đ/g, 'd');
}

/** Words of a text: runs of letters and digits. */
export function tokenize(text) {
  return fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((word) => SPELLINGS.get(word) || word);
}

/** A word with a plural or verb ending taken off ("oscillations" ->
 * "oscillation", "discovered" -> "discover"), when four letters or more are
 * left. Matched as a word *prefix*, so "oscillat" still finds "oscillation". */
export function stem(word) {
  for (const suffix of ['ies', 'ing', 'ed', 'es', 's', 'y']) {
    if (word.length - suffix.length >= 4 && word.endsWith(suffix)) {
      return word.slice(0, word.length - suffix.length);
    }
  }
  return word;
}

// ---- discovery queries ------------------------------------------------------
// The result kind and year are the first and last parts of a result's subtitle
// ("Observation · 2012"), which is where search.json carries them.
const HEADLINE_TITLE = /\b(?:observation|discovery|detection) of (?:a |an )?(?:new|first)\b|\bdiscovery of\b|\bfirst (?:observation|detection|evidence)\b/;

function resultKind(entry) {
  return entry.type === 'result' ? fold(String(entry.subtitle || '').split('\u00b7')[0]).trim() : '';
}

function resultYear(entry) {
  const match = /(\d{4})\s*$/.exec(String(entry.subtitle || ''));
  return match ? Number(match[1]) : Infinity;
}

// How a result stands in a discovery query: 2 when its kind or its own title
// says it announces a discovery, 1 when it is an ordinary Observation (a
// candidate only if it is the earliest for the topic), 0 when it is neither.
function discoveryStanding(entry) {
  const kind = resultKind(entry);
  if (kind === 'discovery' || kind === 'first detection') return 2;
  if (kind !== 'observation') return 0;
  return HEADLINE_TITLE.test(fold(entry.name)) ? 2 : 1;
}

function typeRank(type) {
  const at = TYPE_ORDER.indexOf(type);
  return at < 0 ? TYPE_ORDER.length : at;
}

// One searchable piece of text: its words and, for words of three letters or
// more, the text with spaces and punctuation squeezed out ("superkamiokande"),
// with where each word starts in it.
function piece(text) {
  const words = tokenize(text);
  const starts = [];
  let at = 0;
  for (const word of words) {
    starts.push(at);
    at += word.length;
  }
  return { words, squeezed: words.join(''), starts };
}

function pieceQuality(pieces, variant) {
  // 0 a whole word, 1 the start of a word, 2 the start of a word running on into the next ones (a
  // space or a hyphen typed away: "superkamiokande"). Never from the middle of a word.
  let best = Infinity;
  for (const { words, squeezed, starts } of pieces) {
    for (const word of words) {
      if (word === variant) return 0;
      if (best > 1 && word.startsWith(variant)) best = 1;
    }
    if (best > 2 && variant.length >= 3) {
      for (let i = 0; i < starts.length - 1; i += 1) {
        if (variant.length > words[i].length && squeezed.startsWith(variant, starts[i])) { best = 2; break; }
      }
    }
  }
  return best;
}

// A last word that names the kind of record wanted.
const KIND_WORDS = new Map(['experiment', 'detector', 'accelerator', 'collaboration', 'facility']
  .flatMap((kind) => [[kind, kind], [kind === 'facility' ? 'facilities' : `${kind}s`, kind]]));

// Everyday names of countries, when they are the whole query.
const EVERYDAY_COUNTRIES = new Map([
  ['usa', ['united', 'states']], ['america', ['united', 'states']],
  ['uk', ['united', 'kingdom']], ['britain', ['united', 'kingdom']], ['great britain', ['united', 'kingdom']],
]);

const COUNTRY_NAMES = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;

/** The country's English name for a subtitle that ends in its code ("Underground laboratory · IT"). */
function countryName(entry) {
  if (entry.type !== 'facility' && entry.type !== 'institution') return '';
  const match = /\u00b7\s*([A-Z]{2})$/.exec(String(entry.subtitle || ''));
  const name = match && COUNTRY_NAMES ? COUNTRY_NAMES.of(match[1]) : '';
  return name && name !== match[1] ? fold(name) : '';
}

/** Whether `b` is `a` with at most one letter added, dropped, changed, or two neighbours swapped. */
export function oneSlip(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) {
    return a.slice(i + 1) === b.slice(i + 1)
      || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  }
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  return long.slice(i + 1) === short.slice(i);
}

/** A word with a simple plural taken off ("oscillations" -> "oscillation"), for comparing a typed
 * phrase with a name word for word. Only a final "s" after four letters or more that is not "ss",
 * "us" or "is": "atlas" and "physics" are left as the names they are. */
function singular(word) {
  if (word.length >= 6 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  return word.length >= 5 && word.endsWith('s') && !/(?:ss|us|is)$/.test(word) ? word.slice(0, -1) : word;
}

/** How a whole typed phrase matches a name, word for word with plurals folded: 0 the same, 1 the name starts with
 * it, 2 it is inside the name; undefined when it is not. */
function phraseTier(keyWords, phraseWords) {
  const key = keyWords.map(singular);
  const phrase = phraseWords.map(singular);
  if (!phrase.length || phrase.length > key.length) return undefined;
  if (phrase.length === key.length && phrase.every((word, i) => word === key[i])) return 0;
  if (phrase.every((word, i) => word === key[i])) return 1;
  for (let at = 1; at + phrase.length <= key.length; at += 1) {
    if (phrase.every((word, i) => word === key[at + i])) return 2;
  }
  return undefined;
}

/** Builds the matcher over the search entries. `related` maps an entry id to
 * the research topics it is filed under: `{ id -> [{ name, aliases }] }`. */
export function createMatcher(entries, related = new Map(), hints = {}) {
  const weights = hints.weight || new Map();
  const rows = entries.map((entry) => {
    const own = [piece(entry.name), ...(entry.aliases || []).map(piece)];
    const topics = (related.get(entry.id) || []).map((topic) => ({
      name: topic.name,
      pieces: [piece(topic.name), ...(topic.aliases || []).map(piece)],
    }));
    return {
      entry,
      own,
      ownKeys: [tokenize(entry.name).join(' '), ...(entry.aliases || []).map((a) => tokenize(a).join(' '))],
      ownWords: [tokenize(entry.name), ...(entry.aliases || []).map(tokenize)],
      subtitle: [piece(entry.subtitle), piece(countryName(entry))],
      country: countryName(entry),
      squeezed: [piece(entry.name), ...(entry.aliases || []).map(piece)].map((p) => p.squeezed),
      topics,
      rank: typeRank(entry.type),
      weight: weights.get(entry.id) ?? 2,
    };
  });

  // Every word of every name and alias, with how often it appears: what a slip is corrected to.
  const vocabulary = new Map();
  for (const row of rows) {
    for (const words of row.ownWords) {
      for (const word of words) vocabulary.set(word, (vocabulary.get(word) || 0) + 1);
    }
  }

  const byId = new Map(entries.map((entry) => [entry.id, entry]));

  /** For one row and one word (with its spellings): where it is found. */
  function locate(row, variants) {
    let best = { level: Infinity, quality: Infinity, via: null };
    const consider = (level, quality, via) => {
      if (level < best.level || (level === best.level && quality < best.quality)) best = { level, quality, via };
    };
    for (const variant of variants) {
      const own = pieceQuality(row.own, variant);
      if (own < Infinity) consider(0, own, null);
      const sub = pieceQuality(row.subtitle, variant);
      if (sub < Infinity) consider(1, sub, null);
      // Through a topic only a whole word counts: "super" is not "supernova", and
      // "w" is not the W of "electroweak" — a topic should vouch for a word, not
      // for the start of one.
      if (variant.length >= 3) {
        for (const topic of row.topics) {
          if (pieceQuality(topic.pieces, variant) === 0) consider(2, 0, topic.name);
        }
      }
    }
    return best;
  }

  function score(row, wordVariants, phrases, joined = '') {
    const plain = scoreWords(row, wordVariants, phrases, joined);
    // "CMS experiment" against an experiment is "CMS", unless its own name says it better ("JUNO central detector").
    if (wordVariants.length > 1 && KIND_WORDS.get(wordVariants[wordVariants.length - 1][0]) === row.entry.type) {
      const rest = wordVariants.slice(0, -1);
      const words = rest.map((variants) => variants[0]);
      const named = score(row, rest, [words.join(' ')], words.join(''));
      if (named && named.complete && named.tier < 3 && !(plain && plain.complete && plain.tier <= named.tier)) return named;
    }
    return plain;
  }

  function scoreWords(row, wordVariants, phrases, joined) {
    const phrase = phrases ? phrases[0] : null;
    // The name typed apart ("ice cube") or run together ("superk"); "2" also reads as "II".
    let squeezed;
    if (joined.length >= 4) {
      const spellings = [joined, joined.replace(/2$/, 'ii')];
      if (row.squeezed.some((key) => spellings.includes(key))) squeezed = 0;
      else if (phrase?.includes(' ') && row.squeezed.some((key) => spellings.some((s) => key.startsWith(s)))) squeezed = 1;
    }
    const located = wordVariants.map((variants) => locate(row, variants));
    const matched = located.filter((l) => l.level < Infinity);
    if (!matched.length && squeezed === undefined) return null;
    const complete = matched.length === wordVariants.length || squeezed !== undefined;
    const level = matched.length ? Math.max(...matched.map((l) => l.level)) : 0;
    // The whole name, typed apart or run together, is as good as a word typed whole.
    const quality = squeezed === undefined ? matched.reduce((sum, l) => sum + l.quality, 0) : 0;
    let tier;
    // The phrase as typed, and without its question words: "what is the LHC" is the name "LHC".
    for (const text of complete && phrase ? phrases : []) {
      let found;
      if (row.ownKeys.includes(text)) found = 0;
      else if (row.ownKeys.some((key) => key.startsWith(text))) found = 1;
      else if (row.ownKeys.some((key) => key.includes(text))) found = 2;
      // The same phrase with simple plurals folded ("neutrino oscillation" is the topic "Neutrino
      // oscillations"), word for word: it can only make the match better.
      const folded = row.ownWords.map((words) => phraseTier(words, text.split(' '))).filter((t) => t !== undefined);
      if (folded.length) found = Math.min(found ?? Infinity, ...folded);
      if (found !== undefined) tier = Math.min(tier ?? Infinity, found);
    }
    // A country's name asks for what is there, ahead of names that merely contain it or start with it.
    if (row.country && phrase === row.country && row.entry.type === 'facility') tier = Math.min(tier ?? 0.5, 0.5);
    if (squeezed !== undefined) tier = Math.min(tier ?? squeezed, squeezed);
    if (tier === undefined) tier = 3 + level;
    const via = matched.find((l) => l.via);
    const topicLead = !!phrases && row.entry.type === 'topic'
      && phrases.some((text) => tokenize(row.entry.name).join(' ').startsWith(text));
    return {
      row, complete, count: matched.length, tier, quality, topicLead, via: level === 2 && via ? via.via : null,
    };
  }

  /** 0 for an exact name; 1 for a topic whose name begins with the query; else 2. */
  const lead = (s) => (s.tier === 0 ? 0 : s.topicLead ? 1 : 2);

  const byRank = (a, b) => lead(a) - lead(b)
    || a.tier - b.tier
    || a.quality - b.quality
    || a.row.rank - b.row.rank
    // Of two equal matches, the better-known record (coverage tier, landmark results).
    || a.row.weight - b.row.weight
    // A view's "every question" page before its single topics (entry.lead).
    || Number(!!b.row.entry.lead) - Number(!!a.row.entry.lead)
    || a.row.entry.name.length - b.row.entry.name.length;

  /** Rows whose name holds the query with one slip corrected, ranked just behind a name that holds it
   * as typed (tier 2.5 and up). */
  function corrections(words, joined, shortest) {
    const found = new Map();
    const keep = (row, tier, quality) => {
      const had = found.get(row);
      if (!had || tier < had.tier) found.set(row, { row, complete: true, count: words.length, tier, quality, via: null });
    };
    // A word no name has, against the words names do have (the commonest few).
    let spellings = [words];
    words.forEach((word, i) => {
      if (word.length < shortest || vocabulary.has(word)) return;
      const near = [...vocabulary.keys()].filter((known) => known.length >= 4 && oneSlip(word, known))
        .sort((a, b) => vocabulary.get(b) - vocabulary.get(a)).slice(0, 4);
      if (near.length) spellings = spellings.flatMap((list) => near.map((known) => list.map((w, j) => (j === i ? known : w)))).slice(0, 8);
    });
    // A slip in words that are each real ("grand sasso"): a run of as many words inside a name.
    if (words.length >= 2 && joined.length >= 8) {
      const runs = new Map();
      for (const row of rows) {
        for (const own of row.ownWords) {
          for (let i = 0; i + words.length <= own.length; i += 1) {
            const run = own.slice(i, i + words.length);
            if (oneSlip(joined, run.join(''))) runs.set(run.join(' '), run);
          }
        }
      }
      spellings = [...spellings, ...[...runs.values()].slice(0, 4)];
    }
    for (const list of spellings) {
      if (list === words) continue;
      const head = list[0].slice(0, 4);
      for (const row of rows) {
        // Only a name that holds the start of the first word can score under 3: skip the rest, this runs per keystroke.
        if (!row.country && !row.squeezed.some((key) => key.includes(head))) continue;
        const s = score(row, list.map((word) => [word]), [list.join(' ')], list.join(''));
        if (s && s.complete && s.tier < 3) keep(row, 2.5 + s.tier / 10, s.quality);
      }
    }
    // The whole query, run together, against a whole name run together ("grand sasso", "ice qube").
    if (joined.length >= 6) {
      for (const row of rows) {
        if (row.squeezed.some((key) => oneSlip(joined, key))) keep(row, 2.5, 0);
      }
    }
    return [...found.values()];
  }

  /** The matches of a discovery query: a name that is the query itself first as
   * ever; then the discovery papers (see the header), the headline ones before
   * the earliest-for-the-topic ones and each group earliest first; then the rest
   * in the usual order. */
  function orderForDiscovery(matches, topicWords) {
    const head = matches.filter((m) => m.tier < 3).sort(byRank);
    const tail = matches.filter((m) => m.tier >= 3);
    // The topics a result is filed under that the query names ("Higgs" names
    // "Higgs physics"); the earliest Observation or Discovery under each is the
    // discovery paper, a later one is a further measurement.
    const namedTopics = (match) => match.row.topics
      .filter((topic) => topicWords.some((word) => pieceQuality(topic.pieces, word) === 0))
      .map((topic) => topic.name);
    const earliest = new Map();
    for (const match of tail) {
      if (!discoveryStanding(match.row.entry)) continue;
      for (const name of namedTopics(match)) {
        earliest.set(name, Math.min(earliest.get(name) ?? Infinity, resultYear(match.row.entry)));
      }
    }
    const standing = (match) => {
      const level = discoveryStanding(match.row.entry);
      if (level === 2) return 2;
      const year = resultYear(match.row.entry);
      return level === 1 && namedTopics(match).some((name) => earliest.get(name) === year) ? 1 : 0;
    };
    const rank = new Map(tail.map((match) => [match, standing(match)]));
    tail.sort((a, b) => {
      const ra = rank.get(a);
      const rb = rank.get(b);
      if (ra && rb) {
        return rb - ra || resultYear(a.row.entry) - resultYear(b.row.entry) || byRank(a, b);
      }
      return (rb > 0) - (ra > 0) || byRank(a, b);
    });
    return [...head, ...tail];
  }

  /** At most one beam section among the first ten, unless a beam is what was asked for. */
  function spread(ordered, words) {
    if (words.some((word) => stem(word) === 'beam')) return ordered;
    const first = [];
    const later = [];
    let beams = 0;
    let at = 0;
    for (; at < ordered.length && first.length < 10; at += 1) {
      const beam = ordered[at].row.entry.id.startsWith('view:beam-section/');
      if (beam) beams += 1;
      (beam && beams > 1 ? later : first).push(ordered[at]);
    }
    return [...first, ...later, ...ordered.slice(at)];
  }

  /** Entries answering `query`, best first, as `{ entry, via }` (`via` names
   * the topic an entry was reached through, else null). */
  return function search(query, limit = 40) {
    // "g minus 2" is "g-2" read aloud; "USA" and "UK" are the countries' everyday names.
    const spoken = tokenize(fold(query).replace(/\bg[\s-]*minus[\s-]*(?:2|two)\b/, 'g 2'));
    const typed = hints.rewrite && spoken.length ? hints.rewrite(spoken) : spoken;
    const allWords = EVERYDAY_COUNTRIES.get(typed.join(' ')) || typed;
    if (!allWords.length) return [];
    const phrase = allWords.join(' ');
    const question = QUESTION_START.has(allWords[0]);
    const meaningful = allWords.filter((word) => !STOPWORDS.has(word) && !(question && QUESTION_WORDS.has(word)));
    let words = meaningful.length ? meaningful : allWords;
    // "particle accelerator" is an accelerator: every accelerator here is a particle accelerator (and so a collider).
    if (words.length === 2 && words[0] === 'particle' && (KIND_WORDS.get(words[1]) === 'accelerator'
      || oneSlip(singular(words[1]), 'collider'))) words = [words[1]];

    // A question that asks for a list (a place, a technology, a year) is answered from the records.
    const listed = hints.ask?.(allWords);
    if (listed) return listed.map((id) => byId.get(id)).filter(Boolean).slice(0, limit).map((entry) => ({ entry, via: null }));

    const phrases = [...new Set([phrase, words.join(' ')])];
    const asTyped = words.map((word) => [word]);
    const relaxed = words.map((word) => {
      const root = stem(word);
      return [...new Set([word, root, ...(SYNONYMS.get(root) || [])])];
    });

    // Words as typed first; then the relaxed spellings add whatever else matches
    // every word, after all of those (a sentence about a "discovered" Higgs
    // still reaches the "Observation of ..." papers, but "discovery" papers
    // that say exactly that stay on top).
    const joined = words.join('');
    const exact = rows.map((row) => score(row, asTyped, phrases, joined)).filter((s) => s && s.complete);
    const seen = new Set(exact.map((s) => s.row));
    const looser = rows.filter((row) => !seen.has(row)).map((row) => score(row, relaxed, phrases, joined))
      .filter((s) => s && s.complete)
      .map((s) => ({ ...s, tier: s.tier + 10 }));
    const complete = [...exact, ...looser];
    // No name holds the query as typed: see whether one slip of the fingers explains that.
    // Not slips: "graphs" means plots (not GRAPES), and "India" is a country (not Indiana).
    const otherWord = (words.length === 1 && SYNONYMS.has(stem(words[0]))) || rows.some((row) => row.country === phrase);
    if (!otherWord && !complete.some((s) => s.tier % 10 < 3)) {
      for (const fix of corrections(words, joined, complete.length ? 5 : 4)) {
        const at = complete.findIndex((s) => s.row === fix.row);
        if (at < 0) complete.push(fix);
        else if (fix.tier < complete[at].tier) complete[at] = fix;
      }
    }
    if (complete.length) {
      const ordered = words.some((word) => stem(word) === 'discover')
        ? orderForDiscovery(complete, words.filter((word) => stem(word) !== 'discover'))
        : complete.sort(byRank);
      // One broad word means the thing, not a university or a society whose name holds it.
      if (words.length === 1 && ordered.some((s) => s.row.entry.type !== 'institution' && s.tier % 10 < 3)) {
        const behind = (s) => Number(s.row.entry.type === 'institution' && s.tier > 0);
        ordered.sort((a, b) => behind(a) - behind(b));
      }
      return spread(ordered, words).slice(0, limit).map((s) => ({ entry: s.row.entry, via: s.via }));
    }
    const any = rows.filter((row) => row.entry.kind !== 'Page').map((row) => score(row, relaxed, null)).filter(Boolean);
    // A record named by one of the words ("how deep is SNOLAB") is what the question is about.
    const named = (s) => Number(s.row.ownKeys.some((key) => words.includes(key)));
    const some = any
      .sort((a, b) => named(b) - named(a) || b.count - a.count || byRank(a, b))
      .slice(0, limit)
      .map((s) => ({ entry: s.row.entry, via: s.via }));
    // Said to the reader: none of these holds every word (search.js).
    some.partial = some.length > 0;
    return some;
  };
}

// What a "view" row is, in a reader's words, by the first part of its route.
const VIEW_WORDS = {
  plot: 'Plot', limits: 'Plot', 'energy-frontier': 'Plot', 'results-story': 'Story', model: '3D model', models: '3D models',
  activities: 'Activity', fire: 'Activity', shaft: 'Activity', room: 'Activity', ride: 'Activity',
};

/** The word after a search row's name ("Experiment", "Plot"), or '' when the name already
 * ends with it ("ATLAS detector"). A view's row may bring its own word (`kind`: the registry
 * gives every activity's rows "Activity"). */
export function typeWord(entry) {
  if (entry.type === 'term') return 'Definition';
  const word = entry.type === 'view'
    ? entry.kind || VIEW_WORDS[String(entry.id).replace(/^view:/, '').split('/')[0]] || 'Picture'
    : String(entry.type).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  return fold(entry.name).endsWith(fold(word)) ? '' : word;
}

/** The research topics each searchable record is filed under, from the Atlas's
 * own relations: an experiment's and a result's `topic_ids`, and a facility's
 * through the experiments it hosts. (A collaboration is not given topics: it is
 * its experiment under another name, and listing both would double every row.) */
export function buildRelatedTopics(atlas, results = []) {
  const topics = atlas.topics || {};
  const topicRecords = (ids) => [...new Set(ids)].map((id) => topics[id]).filter(Boolean)
    .map((topic) => ({ name: topic.name, aliases: topic.aliases || [] }));
  const experimentTopics = (experimentIds) => (experimentIds || [])
    .flatMap((id) => (atlas.experiments && atlas.experiments[id] ? atlas.experiments[id].topic_ids || [] : []));
  const related = new Map();
  const put = (id, ids) => {
    const list = topicRecords(ids);
    if (list.length) related.set(id, list);
  };
  for (const experiment of Object.values(atlas.experiments || {})) put(experiment.id, experiment.topic_ids || []);
  for (const facility of Object.values(atlas.facilities || {})) put(facility.id, experimentTopics(facility.experiment_ids));
  for (const result of results) put(result.id, result.topic_ids || []);
  return related;
}
