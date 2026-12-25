// modes.js — the browsing modes that sit beside the default globe view: a
// research-topic tree, a filterable results list, the document library and the
// list of guided tours. Each renders into the #mode-panel container.
//
// results.json and documents.json are not fetched with the first screen. A list whose
// data is not here yet opens on a note, asks for it (ctx.loadResults, ctx.loadDocuments)
// and is drawn when it arrives; a failure says so with a Retry, as the tours list does.

import { titleCase, fmtDate, buildIndex } from './model.js';
import * as loader from './loader.js';
import { tourMeta, tourSlug } from './tour-data.js';
import { exportBar } from './research/list-export.js';
import { RESULT_TYPE_HELP, RESULT_BANDS, compareLandmarksFirst, resultBand } from './result-types.js';
import { isPlainClick, routeHref } from './address.js';
import { readableName } from './tex.js';

let ctx = null; // { container, atlas, results, documents, loadResults, loadDocuments, navigate, getState, setTimelineYear }
// Flat id->record index over atlas.json (same groups buildIndex covers:
// facilities/sites/accelerators/beamlines/experiments/detectors/
// collaborations/topics), built once per init() and reused to resolve a
// document's owner_ids to names — those ids point at experiment/detector/
// collaboration/beamline records, never at a separate "people" bundle.
let entityIndex = null;
// Set by the Results panel while it is on screen: brings it in line with the
// view the address names (see state.js's `results`).
let resultsSync = null;

/** The human label of a record.
 *
 * Documents carry `name`; results carry both a `name` (the atlas's short
 * label) and a `title` (the publication's own wording). Reading only `title`
 * left every document in the library blank.
 */
function labelOf(record) {
  return readableName(record);
}

/** The year of a record, from its date; there is no `year` field. */
function yearOf(record) {
  const date = record.date && (record.date.date || record.date);
  const match = typeof date === 'string' ? /^(\d{4})/.exec(date) : null;
  return match ? Number(match[1]) : null;
}

/** A sortable timestamp, as precise as the record's own `date` string is:
 * day-precision when the date carries one ("2018-08-24"), month-precision
 * when it doesn't ("2019-07"), year-precision as a last resort. This is
 * *not* the same thing as the record's own `month` field (a coarser month
 * index used elsewhere only to gate "Move timeline here") — sorting by
 * that alone ties every result within the same calendar month regardless
 * of which day of the month it actually carries, which is not newest-first
 * once two results share a month. Falls back to `month` only when `date`
 * itself can't be parsed at all. */
function timeKey(record) {
  const raw = record.date && (record.date.date || record.date);
  if (typeof raw === 'string') {
    const match = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(raw);
    if (match) {
      const parsed = Date.parse(`${match[1]}-${match[2] || '01'}-${match[3] || '01'}`);
      if (!Number.isNaN(parsed)) return parsed;
    }
  }
  if (typeof record.month === 'number') return record.month * 2629800000; // ~1 month in ms, same rough scale as Date.parse results
  return -Infinity;
}

function nameOf(id) {
  const record = entityIndex && entityIndex.get(id);
  return (record && record.name) || id;
}

export function init(context) {
  ctx = context;
  entityIndex = buildIndex(ctx.atlas);
}

function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) el.setAttribute(k, v);
  }
  for (const child of [].concat(children)) {
    if (child == null) continue;
    el.appendChild((typeof child === 'string' || typeof child === 'number') ? document.createTextNode(String(child)) : child);
  }
  return el;
}

function goto(route) {
  ctx.navigate({ entity: route, mode: null });
}

// A group-header row inside a <ul> of <li>s — valid markup (a heading can
// sit inside a list item) that axe's list/listitem rules accept, unlike
// splicing a bare <h3> directly between <li> siblings.
function groupHeaderRow(label, count) {
  return h('li', { class: 'result-group-header' }, h('h3', {}, `${label} (${count})`));
}

// -------------------------------------------------------------- topic mode
function topicChildren(topics, parentId) {
  return Object.values(topics).filter((t) => t.parent_id === parentId);
}

function renderTopicNode(topics, topic, depth = 0) {
  const children = topicChildren(topics, topic.id);
  const li = h('li', { class: depth === 0 ? 'topic-field' : null });
  const link = h('a', { href: routeHref({ type: 'topic', slug: topic.id.split(':')[1] }), class: 'topic-link' }, topic.name);
  // The globe highlight for the chosen topic is not set here: it follows the
  // route (app.js), so it stays for as long as the topic is open and goes when
  // the reader leaves it, whichever way they arrived (this tree, search, a link).
  link.addEventListener('click', (event) => {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    goto({ type: 'topic', slug: topic.id.split(':')[1] });
  });
  li.appendChild(link);
  // A field of physics says what it asks, so a newcomer can choose by the question.
  if (depth === 0 && topic.question) li.appendChild(h('p', { class: 'topic-question' }, topic.question));
  if (children.length) {
    li.appendChild(h('ul', { class: 'topic-tree-children' }, children.map((c) => renderTopicNode(topics, c, depth + 1))));
  }
  return li;
}

function renderTopicMode() {
  const topics = ctx.atlas.topics;
  const roots = topicChildren(topics, null).concat(topicChildren(topics, undefined));
  const tree = h('ul', { class: 'topic-tree' }, roots.map((r) => renderTopicNode(topics, r)));
  return h('div', { class: 'mode-body' }, [
    h('h2', {}, 'Research topics'),
    h('p', { class: 'mode-lede' }, 'The fields of particle physics and the questions they ask. Choose one to light up its '
      + 'experiments and facilities on the globe.'),
    h('div', { class: 'mode-scroll' }, [tree]),
  ]);
}

// ------------------------------------------------------------- results mode
// The Results controls start closed on every screen (see renderResultsMode); the
// reader opens them, and they stay as the reader left them.
const phoneControls = { el: null };

function uniqueSorted(values) {
  return [...new Set(values.filter(Boolean))].sort();
}

/** Orders a filtered result list per the sort control: newest first by
 * date (the default), else alphabetically by primary experiment or by
 * result type — always with newest-first as the tiebreaker so the order
 * stays stable and useful even when many rows share a sort key. */
/** An experiment id as the string it is. A16 allows a sourced `{ id, sources }` row; the builder flattens it to the id,
 * but a bundle made another way may still hold `{ id }`, and sorting or grouping by experiment must not die on it. */
const expKey = (value) => (typeof value === 'string' ? value : (value && typeof value.id === 'string' ? value.id : ''));
const expIds = (result) => (result.experiment_ids || []).map(expKey).filter(Boolean);

function sortResults(list, sortBy, experimentNames) {
  const arr = list.slice();
  if (sortBy === 'highlights') {
    // The hand-picked landmarks in their own order, then discoveries and first detections,
    // observations and evidence, and everything else; newest first within each of those.
    arr.sort((a, b) => compareLandmarksFirst(a, b) || (timeKey(b) - timeKey(a)));
  } else if (sortBy === 'experiment') {
    arr.sort((a, b) => {
      const an = experimentNames.get(expIds(a)[0]) || '';
      const bn = experimentNames.get(expIds(b)[0]) || '';
      return an.localeCompare(bn) || (timeKey(b) - timeKey(a));
    });
  } else if (sortBy === 'type') {
    arr.sort((a, b) => (
      (a.result_type || '').localeCompare(b.result_type || '') || (timeKey(b) - timeKey(a))
    ));
  } else {
    arr.sort((a, b) => timeKey(b) - timeKey(a));
  }
  return arr;
}

/** Buckets an already-sorted list into [label, items[]] groups per the
 * grouping toggle, ordering the groups themselves (newest year first;
 * experiments alphabetically) — 'none' returns everything as one ungrouped
 * bucket so the caller can share the same rendering loop either way. */
function groupResults(sortedList, groupBy, experimentNames, sortBy = 'date') {
  if (groupBy === 'none' && sortBy === 'highlights') {
    // The landmark bands are headed, so a reader knows where the landmarks end.
    return RESULT_BANDS.map((band, i) => [band.label, sortedList.filter((r) => resultBand(r) === i)])
      .filter(([, items]) => items.length);
  }
  if (groupBy === 'none') return [[null, sortedList]];
  const buckets = new Map();
  for (const r of sortedList) {
    const key = groupBy === 'year' ? (yearOf(r) ?? '__unknown') : (expIds(r)[0] || '__unknown');
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(r);
  }
  const keys = [...buckets.keys()];
  if (groupBy === 'year') {
    keys.sort((a, b) => {
      if (a === '__unknown') return 1;
      if (b === '__unknown') return -1;
      return b - a;
    });
  } else {
    keys.sort((a, b) => {
      const an = a === '__unknown' ? '' : (experimentNames.get(a) || a);
      const bn = b === '__unknown' ? '' : (experimentNames.get(b) || b);
      return an.localeCompare(bn);
    });
  }
  return keys.map((key) => {
    const label = key === '__unknown'
      ? (groupBy === 'year' ? 'Unknown year' : 'Unknown experiment')
      : (groupBy === 'year' ? String(key) : (experimentNames.get(key) || key));
    return [label, buckets.get(key)];
  });
}

function renderResultsMode() {
  const results = ctx.results.list;
  const experimentNames = new Map(Object.values(ctx.atlas.experiments).map((e) => [e.id, e.name]));
  const facilityNames = new Map(Object.values(ctx.atlas.facilities).map((f) => [f.id, f.name]));
  const topicNames = new Map(Object.values(ctx.atlas.topics).map((t) => [t.id, t.name]));

  const years = uniqueSorted(results.map((r) => yearOf(r)));
  const types = uniqueSorted(results.map((r) => r.result_type));
  // Every experiment in the atlas, not just ones a result already cites —
  // otherwise the dropdown could never offer an experiment with zero
  // curated results, and the distinct "No results curated yet for this
  // experiment" empty state (below) would be unreachable dead code.
  const experiments = uniqueSorted(Object.keys(ctx.atlas.experiments || {}));
  const facilities = uniqueSorted(results.flatMap((r) => r.facility_ids || []));
  const topics = uniqueSorted(results.flatMap((r) => r.topic_ids || []));

  const filters = { year: '', experiment: '', facility: '', topic: '', type: '' };
  let sortBy = 'highlights';
  let groupBy = 'none';
  // The view the address carries (state.js): filters, sort and grouping survive
  // opening a result and pressing Back, and travel in a shared link.
  const startView = (ctx.getState && ctx.getState().results) || null;

  // Options are listed in the order a reader sees them: by the name shown
  // (case and accents ignored, numbers in numeric order), not by the id or
  // acronym behind it — "Deep Underground Neutrino Experiment" sorts under D
  // although its id says "dune". A list with no names (the years) keeps its order.
  const byLabel = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  function select(id, label, plural, options, nameMap) {
    const sel = h('select', { id, 'aria-label': label });
    sel.appendChild(h('option', { value: '' }, `All ${plural}`));
    const shown = options.map((opt) => ({ opt, text: nameMap ? (nameMap.get(opt) || opt) : String(opt) }));
    if (nameMap) shown.sort((a, b) => byLabel.compare(a.text, b.text));
    for (const { opt, text } of shown) sel.appendChild(h('option', { value: opt }, text));
    return sel;
  }

  const yearSel = select('results-filter-year', 'Year', 'years', years);
  const expSel = select('results-filter-experiment', 'Experiment', 'experiments', experiments, experimentNames);
  const facSel = select('results-filter-facility', 'Facility', 'facilities', facilities, facilityNames);
  const topicSel = select('results-filter-topic', 'Topic', 'topics', topics, topicNames);
  const typeSel = select('results-filter-type', 'Result type', 'result types', types, new Map(types.map((t) => [t, titleCase(t)])));

  const sortSel = h('select', { id: 'results-sort', 'aria-label': 'Sort by' }, [
    h('option', { value: 'highlights' }, 'Landmarks first'),
    h('option', { value: 'date' }, 'Date (newest first)'),
    h('option', { value: 'experiment' }, 'Experiment (A–Z)'),
    h('option', { value: 'type' }, 'Result type (A–Z)'),
  ]);

  const groupYearBtn = h('button', {
    type: 'button', class: 'text-btn group-toggle', id: 'results-group-year', 'aria-pressed': 'false',
  }, 'Group by year');
  const groupExpBtn = h('button', {
    type: 'button', class: 'text-btn group-toggle', id: 'results-group-experiment', 'aria-pressed': 'false',
  }, 'Group by experiment');

  const countEl = h('p', { class: 'mode-count', role: 'status', id: 'results-count' }, '');
  const list = h('ul', { class: 'results-list', id: 'results-mode-list' });
  // The rows on screen, in the order on screen: what "Download CSV" and "Download JSON" export.
  let visible = [];

  // The controls are a disclosure, closed until opened, so the panel opens on the
  // list and not on nine controls above it; its summary says how many are in force.
  const controls = h('details', { class: 'results-controls', id: 'results-controls' });
  const controlsSummary = h('summary', { id: 'results-controls-summary' }, 'Filter, sort and download');
  // Closed on every screen: the list comes first, and the summary says what is in force.
  controls.open = false;
  phoneControls.el = controls;
  function updateControlsSummary() {
    const active = [yearSel, expSel, facSel, topicSel, typeSel].filter((sel) => sel.value).length
      + (sortSel.value !== 'highlights' ? 1 : 0) + (groupBy !== 'none' ? 1 : 0);
    controlsSummary.textContent = active ? `Filter, sort and download \u00b7 ${active} active` : 'Filter, sort and download';
  }

  function buildResultRow(result) {
    const li = h('li', { class: 'result-row' });
    li.appendChild(h('span', { class: 'result-date' }, fmtDate(result.date) || String(yearOf(result) || '')));
    const main = h('div', { class: 'result-main' });
    const link = h('a', { href: routeHref({ type: 'result', slug: result.id.split(':')[1] }), class: 'result-title' }, labelOf(result));
    link.addEventListener('click', (event) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      goto({ type: 'result', slug: result.id.split(':')[1] });
    });
    main.appendChild(link);
    const metaParts = [];
    const expNames = expIds(result).map((id) => experimentNames.get(id) || id);
    if (expNames.length) metaParts.push(h('span', { class: 'result-tag' }, expNames.join(', ')));
    if (result.result_type) {
      metaParts.push(h('span', { class: 'result-tag', title: RESULT_TYPE_HELP[result.result_type] || null }, titleCase(result.result_type)));
    }
    if (result.significance) metaParts.push(h('span', { class: 'result-tag result-significance' }, result.significance));
    if (metaParts.length) main.appendChild(h('div', { class: 'result-meta' }, metaParts));
    li.appendChild(main);
    if (result.month != null) {
      const jump = h('button', {
        type: 'button', class: 'text-btn jump-year-btn', title: `Set the globe to ${yearOf(result)}, to see what was running then`,
      }, `Set the year to ${yearOf(result)}`);
      jump.addEventListener('click', () => ctx.setTimelineYear(yearOf(result)));
      li.appendChild(jump);
    }
    return li;
  }

  // "No results match these filters" (any combination can cause zero rows)
  // vs. the more specific "No results curated yet for this experiment" —
  // the latter only when the *experiment* filter alone (ignoring every
  // other active filter) already has nothing, i.e. the atlas simply has no
  // curated results for that experiment at all, not just an unlucky filter
  // combination on top of results that do exist.
  function emptyMessage() {
    if (filters.experiment) {
      const anyForExperiment = results.some((r) => expIds(r).includes(filters.experiment));
      if (!anyForExperiment) return 'No results curated yet for this experiment.';
    }
    return 'No results match these filters.';
  }

  function apply() {
    filters.year = yearSel.value;
    filters.experiment = expSel.value;
    filters.facility = facSel.value;
    filters.topic = topicSel.value;
    filters.type = typeSel.value;
    sortBy = sortSel.value;
    const filtered = results.filter((r) => (
      (!filters.year || String(yearOf(r)) === filters.year)
      && (!filters.experiment || expIds(r).includes(filters.experiment))
      && (!filters.facility || (r.facility_ids || []).includes(filters.facility))
      && (!filters.topic || (r.topic_ids || []).includes(filters.topic))
      && (!filters.type || r.result_type === filters.type)
    ));
    countEl.textContent = `Showing ${filtered.length} of ${results.length} results`;
    updateControlsSummary();
    list.innerHTML = '';
    visible = [];
    if (!filtered.length) {
      list.appendChild(h('li', { class: 'empty-note' }, emptyMessage()));
      return;
    }
    const sorted = sortResults(filtered, sortBy, experimentNames);
    for (const [label, group] of groupResults(sorted, groupBy, experimentNames, sortBy)) {
      if (label != null) list.appendChild(groupHeaderRow(label, group.length));
      for (const result of group) {
        list.appendChild(buildResultRow(result));
        visible.push(result);
      }
    }
  }

  // The filters in words, for the header of a downloaded file.
  function describeFilter() {
    const chosen = (sel) => sel.options[sel.selectedIndex].textContent;
    const parts = [
      [yearSel, 'Year'], [expSel, 'Experiment'], [facSel, 'Facility'], [topicSel, 'Topic'], [typeSel, 'Result type'],
    ].filter(([sel]) => sel.value).map(([sel, name]) => `${name}: ${chosen(sel)}`);
    const order = `sorted by ${chosen(sortSel).toLowerCase()}${groupBy !== 'none' ? `, grouped by ${groupBy}` : ''}`;
    return `${parts.length ? parts.join('; ') : 'none (all results)'}; ${order}`;
  }

  function showGroupBy(next) {
    groupBy = next;
    groupYearBtn.setAttribute('aria-pressed', String(groupBy === 'year'));
    groupYearBtn.classList.toggle('is-active', groupBy === 'year');
    groupExpBtn.setAttribute('aria-pressed', String(groupBy === 'experiment'));
    groupExpBtn.classList.toggle('is-active', groupBy === 'experiment');
  }

  // A <select> takes a value only when it is one of its options; a link that
  // names a filter this list does not offer falls back to "All" rather than
  // leaving the box blank.
  function setSelect(sel, value) {
    sel.value = value || '';
    if (sel.value !== (value || '')) sel.value = '';
  }

  function viewNow() {
    return {
      year: yearSel.value, experiment: expSel.value, facility: facSel.value,
      topic: topicSel.value, type: typeSel.value, sort: sortSel.value, group: groupBy,
    };
  }

  function sameView(a, b) {
    return ['year', 'experiment', 'facility', 'topic', 'type', 'sort', 'group']
      .every((key) => (a[key] || '') === (b[key] || ''));
  }

  function setView(view) {
    setSelect(yearSel, view.year);
    setSelect(expSel, view.experiment);
    setSelect(facSel, view.facility);
    setSelect(topicSel, view.topic);
    setSelect(typeSel, view.type);
    setSelect(sortSel, view.sort || 'highlights');
    showGroupBy(['year', 'experiment'].includes(view.group) ? view.group : 'none');
  }

  // Writes the view into the address (replacing the entry, like the globe
  // filters do), so Back from an opened result and a shared link both land on
  // this same list. The panel is not rebuilt for its own change: show() sees
  // the address already agrees with what is on screen.
  function persist() {
    const saved = (ctx.getState && ctx.getState().results) || {};
    const view = viewNow();
    if (!sameView(saved, view)) ctx.navigate({ results: view }, { replace: true });
  }

  function setGroupBy(next) {
    showGroupBy(groupBy === next ? 'none' : next);
    apply();
    persist();
  }
  groupYearBtn.addEventListener('click', () => setGroupBy('year'));
  groupExpBtn.addEventListener('click', () => setGroupBy('experiment'));

  for (const sel of [yearSel, expSel, facSel, topicSel, typeSel, sortSel]) {
    sel.addEventListener('change', () => { apply(); persist(); });
  }
  if (startView) setView(startView);
  apply();
  // The address changed under an open panel (Back or Forward between two
  // filtered lists): follow it.
  resultsSync = (view) => {
    if (!view || sameView(view, viewNow())) return;
    setView(view);
    apply();
  };

  controls.append(
    controlsSummary,
    h('div', { class: 'results-filters' }, [yearSel, expSel, facSel, topicSel, typeSel]),
    h('div', { class: 'mode-toolbar' }, [
      sortSel,
      h('div', { class: 'group-toggle-row', role: 'group', 'aria-label': 'Group results by' }, [groupYearBtn, groupExpBtn]),
    ]),
    // The list as filtered, for a spreadsheet or a script: with the controls, not above the list.
    exportBar({
      kind: 'results',
      atlas: ctx.atlas,
      snapshot: () => ({ records: visible, filter: describeFilter(), total: results.length }),
    }),
  );
  updateControlsSummary();
  // The same results, drawn by year and physics question (js/views/results-story.js).
  const storyLink = h('a', { href: routeHref({ type: 'view', slug: 'results-story' }), class: 'results-story-link' }, 'See the results as a story');
  storyLink.addEventListener('click', (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    ctx.navigate({ entity: { type: 'view', slug: 'results-story' }, mode: null });
  });
  // What the list is and how it is ordered, with what each kind of result means.
  const typeGuide = h('details', { class: 'result-type-guide' }, [
    h('summary', {}, 'What the result types mean'),
    h('dl', { class: 'result-type-list' }, Object.entries(RESULT_TYPE_HELP).flatMap(([type, text]) => [
      h('dt', {}, titleCase(type)),
      h('dd', {}, text.replace(/^[^:]+:\s*/, '')),
    ])),
  ]);
  return h('div', { class: 'mode-body' }, [
    h('h2', {}, 'Results'),
    h('p', { class: 'mode-lede results-lede' }, 'What the experiments found. Hand-picked landmarks come first, from the Higgs boson and the top quark on; '
      + 'then discoveries and first detections, observations and evidence, and measurements, limits and milestones.'),
    h('p', { class: 'mode-hint' }, storyLink),
    typeGuide,
    countEl,
    controls,
    h('div', { class: 'mode-scroll' }, [list]),
  ]);
}

// --------------------------------------------------------- document library
const DOC_TYPE_ORDER = [
  'technical_design_report', 'detector_paper', 'conceptual_design_report', 'performance_paper', 'physics_paper',
  'technical_proposal', 'letter_of_intent', 'review_article', 'beam_design',
];
function renderDocsMode() {
  const documents = ctx.documents.list;
  const countEl = h('p', { class: 'mode-count', role: 'status', id: 'docs-count' }, '');
  const filterInput = h('input', {
    type: 'search',
    id: 'docs-text-filter',
    'aria-label': 'Filter documents by title or experiment',
    placeholder: 'Filter by title or experiment…',
  });
  const list = h('ul', { class: 'entity-list document-library', id: 'docs-mode-list' });
  // The rows on screen, in the order on screen (see the Results list).
  let visible = [];

  function matchesText(doc, needle) {
    if (!needle) return true;
    const owners = (doc.owner_ids || []).map(nameOf);
    const haystack = [labelOf(doc), ...owners].join(' ').toLowerCase();
    return haystack.includes(needle);
  }

  function buildDocRow(doc) {
    const owners = (doc.owner_ids || []).map(nameOf);
    const year = yearOf(doc);
    const metaBits = [titleCase(doc.doc_type)];
    if (year) metaBits.push(String(year));
    const li = h('li', { class: 'document-row' }, [
      h('a', {
        href: (doc.reference && doc.reference.url) || '#', target: '_blank', rel: 'noopener', class: 'document-title',
      }, labelOf(doc)),
      // Its own line: inline after a title that wraps, " — Conceptual Design
      // Report, 2021" used to begin a line of its own with a dangling dash.
      h('div', { class: 'document-meta' }, metaBits.join(' · ')),
    ]);
    if (owners.length) {
      li.appendChild(h('div', { class: 'document-owners' }, `About: ${owners.join(', ')}`));
    }
    return li;
  }

  function apply() {
    const needle = filterInput.value.trim().toLowerCase();
    const filtered = documents.filter((d) => matchesText(d, needle));
    countEl.textContent = `Showing ${filtered.length} of ${documents.length} documents`;
    list.innerHTML = '';
    visible = [];
    if (!filtered.length) {
      list.appendChild(h('li', { class: 'empty-note' }, (
        documents.length ? 'No documents match this filter.' : 'No documents curated yet.'
      )));
      return;
    }
    // Group by document type, each group sorted newest first.
    const buckets = new Map();
    for (const doc of filtered) {
      const key = doc.doc_type || 'other';
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(doc);
    }
    // The design reports and detector papers first; any kind not listed goes last.
    const place = (key) => (DOC_TYPE_ORDER.indexOf(key) + 1 || DOC_TYPE_ORDER.length + 1);
    const keys = [...buckets.keys()].sort((a, b) => place(a) - place(b) || titleCase(a).localeCompare(titleCase(b)));
    for (const key of keys) {
      const group = buckets.get(key).slice().sort((a, b) => timeKey(b) - timeKey(a));
      list.appendChild(groupHeaderRow(titleCase(key), group.length));
      for (const doc of group) {
        list.appendChild(buildDocRow(doc));
        visible.push(doc);
      }
    }
  }

  filterInput.addEventListener('input', apply);
  apply();

  return h('div', { class: 'mode-body' }, [
    h('h2', {}, 'Document library'),
    h('p', { class: 'mode-hint' }, 'Design reports and detector papers, grouped by kind. A title opens the paper.'),
    countEl,
    h('div', { class: 'results-filters' }, [filterInput]),
    h('div', { class: 'mode-scroll' }, [list]),
    // The downloads are for after the reading, so they sit under the list.
    exportBar({
      kind: 'documents',
      atlas: ctx.atlas,
      snapshot: () => {
        const needle = filterInput.value.trim();
        return {
          records: visible,
          total: documents.length,
          filter: `${needle ? `title or experiment contains “${needle}”` : 'none (all documents)'}; grouped by document type, newest first`,
        };
      },
    }),
  ]);
}

// -------------------------------------------------------------- tours mode
// The guided tours (js/tours.js): each with what it is, how long it takes and a way in.
// tours.json is fetched when this list opens (never at first paint), and a failure says
// so with a Retry: an empty list would read as "this Atlas has no tours".
function renderToursMode() {
  const body = h('div', { class: 'mode-body tours-mode' });
  const scroll = h('div', { class: 'mode-scroll' });

  function startTour(slug, present) {
    ctx.navigate({ entity: { type: 'tour', slug }, step: 1, present, mode: null });
  }

  function row(tour) {
    const slug = tourSlug(tour.id);
    const start = h('a', { href: routeHref({ type: 'tour', slug }, { step: 1 }), class: 'primary-btn tour-start' }, 'Start the tour');
    start.addEventListener('click', (event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      startTour(slug, false);
    });
    const present = h('a', { href: routeHref({ type: 'tour', slug }, { step: 1, present: 1 }), class: 'text-btn tour-start-present' }, 'Present it');
    present.addEventListener('click', (event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      startTour(slug, true);
    });
    const steps = h('ol', { class: 'tour-steps' }, (tour.steps || []).map((s) => h('li', {}, s.title)));
    return h('li', { class: 'tour-row' }, [
      h('h3', { class: 'tour-row-title' }, tour.name),
      h('p', { class: 'tour-row-meta' }, tourMeta(tour)),
      tour.summary ? h('p', { class: 'tour-row-summary' }, tour.summary) : null,
      tour.audience ? h('p', { class: 'tour-row-audience' }, tour.audience) : null,
      h('details', { class: 'tour-row-steps' }, [h('summary', {}, 'The steps'), steps]),
      h('div', { class: 'tour-row-actions' }, [start, present]),
    ]);
  }

  async function fill() {
    scroll.replaceChildren(h('p', { class: 'loading-note', role: 'status' }, 'Loading the tours…'));
    try {
      const data = await loader.getTours();
      if (!scroll.isConnected) return;
      if (!data || !data.list.length) {
        scroll.replaceChildren(h('p', { class: 'empty-note' }, 'This data build has no guided tours.'));
        return;
      }
      scroll.replaceChildren(h('ul', { class: 'tour-list' }, data.list.map(row)));
    } catch (error) {
      if (!scroll.isConnected) return;
      const retry = h('button', { type: 'button', class: 'text-btn' }, 'Retry');
      retry.addEventListener('click', fill);
      scroll.replaceChildren(h('p', { class: 'error-note', role: 'alert' }, `The tours could not be loaded: ${error.message}.`), retry);
    }
  }

  body.append(
    h('h2', {}, 'Guided tours'),
    h('p', { class: 'mode-hint' }, 'Short walks through the Atlas, one story each. Every sentence is sourced; open Sources on a step to see where.'),
    scroll,
  );
  fill();
  return body;
}

const MODE_RENDERERS = {
  topic: renderTopicMode, results: renderResultsMode, docs: renderDocsMode, tours: renderToursMode,
};

// The lists drawn from a bundle that may not be here yet: where it is kept on `ctx`, what
// fetches it, and the heading and words to show meanwhile.
const MODE_DATA = {
  results: { key: 'results', load: 'loadResults', title: 'Results', noun: 'results' },
  docs: { key: 'documents', load: 'loadDocuments', title: 'Document library', noun: 'documents' },
};

/** The list's own heading over a note, until its data arrives and the list replaces it. */
function renderWaiting(mode) {
  const { container } = ctx;
  const data = MODE_DATA[mode];
  const body = h('div', { class: 'mode-body' }, h('h2', {}, data.title));
  const note = h('div', {});
  body.appendChild(note);

  async function fill() {
    note.replaceChildren(h('p', { class: 'loading-note', role: 'status' }, `Loading the ${data.noun}\u2026`));
    try {
      ctx[data.key] = await ctx[data.load]();
    } catch (error) {
      if (!body.isConnected) return;
      const retry = h('button', { type: 'button', class: 'text-btn' }, 'Retry');
      retry.addEventListener('click', fill);
      note.replaceChildren(h('p', { class: 'error-note', role: 'alert' }, `The ${data.noun} could not be loaded. Check the connection and try again.`), retry);
      return;
    }
    // Left for another list, or closed, while it travelled: that one is on screen now.
    if (!body.isConnected || lastMode !== mode) return;
    // Focus that was on this heading (the Start card puts it there) stays on the list's.
    const held = body.contains(document.activeElement);
    body.replaceWith(MODE_RENDERERS[mode]()); // the panel's own × stays
    if (held) {
      const heading = container.querySelector('h2');
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    }
  }

  fill();
  return body;
}

// §23 "focus returning to the trigger" — same contract as panels.js's
// openerElement: capture whatever was focused (the Topics/Results/Documents
// button) only on a real mode change, restore it when the mode panel closes
// (via the Globe button or the app-level Escape handler).
let modeOpener = null;
let lastMode = null;

export function show(mode, current = null) {
  const { container } = ctx;
  if (!mode || !MODE_RENDERERS[mode]) {
    container.innerHTML = '';
    container.classList.add('hidden');
    resultsSync = null;
    lastMode = null;
    if (modeOpener && document.body.contains(modeOpener)) {
      modeOpener.focus({ preventScroll: true });
    }
    modeOpener = null;
    return;
  }
  // app.js calls show() on every state change — a timeline move, a filter, the
  // "Move timeline here" button on a result row — and none of them changes what
  // this panel lists (results, documents and topics do not depend on the
  // timeline or the filters). Rebuilding it anyway threw away the person's
  // scroll position, the selects and the text they had typed, and dropped
  // keyboard focus onto <body>.
  if (mode === lastMode && container.querySelector('.mode-body') && !container.classList.contains('hidden')) {
    if (mode === 'results' && resultsSync && current) resultsSync(current.results);
    return;
  }
  if (mode !== lastMode) {
    modeOpener = document.activeElement;
    lastMode = mode;
  }
  container.classList.remove('hidden');
  container.innerHTML = '';
  const close = h('button', { type: 'button', class: 'close-btn mode-close', 'aria-label': 'Close this list' }, '×');
  close.addEventListener('click', () => ctx.navigate({ mode: null }));
  container.appendChild(close);
  const data = MODE_DATA[mode];
  container.appendChild(data && !ctx[data.key] ? renderWaiting(mode) : MODE_RENDERERS[mode]());
}
