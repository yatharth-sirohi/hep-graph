// panels.js — detail panels with progressive disclosure (native <details>).
// Facility / experiment / collaboration / institution / topic / result /
// document. Long text (text.json) and citations (provenance.json) are
// fetched lazily, on first panel open, via loader.js (which itself caches).

import * as loader from './loader.js';
import { headerPopupOpen } from './header-menus.js';
import {
  quantityText, fmtDate, fmtInterval, titleCase, specLabel, kindLabel, regionName, readerNote, statusEra, statusForTimeline, activeIn, byStart, stageLine, timelineAbsenceReason, topicFamily, keyValueName,
} from './model.js';
import * as provenance from './provenance.js';
import { greatCircleM, initialBearing } from './geo.js';
import {
  VIEW_NAME, WORKING_TITLE, rowGeometry, rowsForBeamline, rowsForExperiment,
} from './views/beam-rows.js';
import * as underground from './views/underground-rows.js';
import * as frontier from './views/frontier-rows.js';
import { limitsLinkForRecord } from './views/limits-rows.js';
import { storyLinkForTopic } from './views/results-rows.js';
import { testedBy } from './tested-by.js';
import {
  ICECUBE, lineupEntry, VIEW_NAME as SCALE_VIEW_NAME, WORKING_TITLE as SCALE_WORKING_TITLE,
} from './views/scale-detectors.js';
import { quoteView, readableName, readableText, readableView } from './tex.js';
import { tourMeta, tourSlug, toursCoveringTopic } from './tour-data.js';
import { createTourStepLink, createMapStepLink, syncTourLinkThemes } from './tour-link.js';
import { beamDependencyAvailable, DEPENDENCY_ENTRY } from './proton-dependency.js';
import { unconfirmedRestart } from './restart-context.js';
import { facilityPrintAction } from './export-lazy.js';
import {
  HEP_GRAPH_SEARCH_URL, authorIdOf, hepGraphPersonUrl, personViewRoute, rosterPeople,
} from './hepgraph.js';
import { summaryParagraph, decorate as decorateSummaries } from './summary.js';
import { RESULT_TYPE_HELP } from './result-types.js';
import { compareControl } from './research/compare-tray.js';
import { citeBody } from './research/cite-panel.js';
import { isPlainClick, routeHref } from './address.js';
// Physics plots (A33): the figure on a topic page, and the lines to the plots a record is on.
import { placeTopicFigure, plotLinksFor } from './topic-figure.js';

let ATLAS = null;
let INDEX = null;
let CALLBACKS = {};
let lastCollaborationId = null;
let container = null;
// §23 "focus returning to the trigger": whatever had keyboard focus the
// moment a *new* entity was opened (a search result, a globe marker, a link
// inside another panel) — not re-captured on a timeline-driven re-render of
// the same entity, so a slider drag while a panel is open doesn't overwrite
// it. Restored when the panel closes (render(null, ...)).
let openerElement = null;
let lastRenderedId = null;
let renderTicket = 0;
// Whether the panel draws its own close button. Not in the local map's drawer, which has
// its own: a second × there would close the whole map (`entity: null`), not the selection.
let ownCloseButton = true;
let tourLinkThemeBound = false;

export function init({ el, atlas, index, navigate, focusGlobe, viewOnGlobe, closeButton = true }) {
  container = el;
  ATLAS = atlas;
  INDEX = index;
  CALLBACKS = { navigate, focusGlobe, viewOnGlobe };
  ownCloseButton = closeButton;
  provenance.configure(index);
  if (!tourLinkThemeBound) {
    document.addEventListener('atlas:themechange', syncTourLinkThemes);
    tourLinkThemeBound = true;
  }
}

export function setCollaborationContext(id) {
  lastCollaborationId = id;
}

function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) el.setAttribute(k, v);
  }
  for (const child of [].concat(children)) {
    if (child == null) continue;
    el.appendChild((typeof child === 'string' || typeof child === 'number') ? document.createTextNode(String(child)) : child);
  }
  return el;
}

function linkTo(route, text, extraClass) {
  const a = h('a', { href: routeHref(route), class: `entity-link ${extraClass || ''}`.trim() }, text);
  a.addEventListener('click', (event) => {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    CALLBACKS.navigate({ entity: route });
  });
  return a;
}


// The same native deep-link behavior serves topic lists, evidence and labs.
function tourStepLink(slug, step, text) {
  return createTourStepLink(slug, step, text, CALLBACKS.navigate);
}

function idRoute(id) {
  const [type, slug] = id.split(/:(.+)/);
  return { type, slug };
}

// Every section under the record card starts closed. `lists` names what a counted number on
// the card opens (card-facts.js `opens`).
function section(titleText, contentNodes, { open = false, count = null, lists = null } = {}) {
  const details = h('details', {
    class: 'panel-section', open: open ? '' : null, 'data-title': titleText, 'data-lists': lists,
  });
  details.appendChild(h('summary', {}, [
    titleText,
    // Real text, so the name reads "Detectors 5".
    count != null ? ' ' : null,
    count != null ? h('span', { class: 'section-count' }, String(count)) : null,
  ]));
  const body = h('div', { class: 'panel-section-body' }, contentNodes);
  details.appendChild(body);
  return details;
}

// A figure and its unit never split across lines ("1285 km", "17.5 kt"): each
// pair is wrapped in a nowrap span. The text itself is unchanged, so copying a
// value still gives "1285 km", and a value too long for the line still wraps
// between pairs rather than overflowing the panel.
const FIGURE_WITH_UNIT = /(\d[\d.,]*(?:[-–]\d[\d.,]*)?)\s+([A-Za-zµΩ°%][\w.µΩ°%/^·²³⁻-]*)/g;
function keepFiguresWithUnits(value) {
  if (typeof value !== 'string') return value;
  const nodes = [];
  let last = 0;
  for (const match of value.matchAll(FIGURE_WITH_UNIT)) {
    if (match.index > last) nodes.push(value.slice(last, match.index));
    nodes.push(h('span', { class: 'nowrap' }, `${match[1]} ${match[2]}`));
    last = match.index + match[0].length;
  }
  if (!nodes.length) return value;
  if (last < value.length) nodes.push(value.slice(last));
  return nodes;
}

// Label/value facts. Returns null when no row has a value, so callers can hand
// it straight to a section that then does not appear.
/** A quantity's display, readable: its plain-text exponents ("1.75 x 10^-40 cm^2") are
 * whole exponents, not TeX's one-character script ("10⁻40"), so they are braced first. */
function quantityReadable(quantity) {
  if (!quantity) return null;
  const display = quantityText(quantity)
    .replace(/(\d)\s*x\s*10\^/g, '$1 × 10^')
    .replace(/\^([+-]?\d+(?:\.\d+)?)/g, '^{$1}');
  return readableText(display);
}

/** The row name over a result's number: a limit is never just a "Key value". */
function foundLabel(result) {
  const named = result.key_value_text ? null : keyValueName(result);
  if (named) return named[0].toUpperCase() + named.slice(1);
  return result.result_type === 'limit' && result.key_value_text ? 'Limit' : 'Key value';
}

function keyValueList(pairs) {
  const rows = pairs.filter(([, value]) => value != null && value !== '');
  if (!rows.length) return null;
  const dl = h('dl', { class: 'kv-list' });
  for (const [key, value] of rows) {
    dl.appendChild(h('div', { class: 'kv-row' }, [
      h('dt', {}, key),
      h('dd', {}, keepFiguresWithUnits(value)),
    ]));
  }
  return dl;
}

// A list of links to atlas records, or null when there are none.
function recordLinks(records) {
  return records.length
    ? h('ul', { class: 'entity-list' }, records.map((r) => h('li', {}, linkTo(idRoute(r.id), r.name))))
    : null;
}

const EXTERNAL_NAMES = { inspire_experiment: 'INSPIRE experiment', greybook: 'CERN Greybook' };

/** The experiments of a facility or topic that the card's "active in 2026" counted: they come
 * first in each of the lists and are marked, so the lists add up to the card's number. */
function eraLinks(records, timelineState) {
  if (!records.length) return null;
  const { running, when } = activeOf(records, timelineState);
  const ordered = [...running, ...records.filter((r) => !running.has(r))];
  return h('ul', { class: 'entity-list' }, ordered.map((r) => h('li', {}, [linkTo(idRoute(r.id), r.name),
    running.has(r) ? h('span', { class: 'entity-meta current-mark' }, ` · active in ${when}`) : null])));
}

function activeOf(records, timelineState) {
  const t = timelineState && (timelineState.range || timelineState.year) ? timelineState : { year: new Date().getFullYear() };
  return { running: new Set(records.filter((r) => activeIn(r.state_segments, t))), when: t.range ? `${t.range[0]}–${t.range[1]}` : String(t.year) };
}

/** The "current" list. The word takes in more than the card's "active in 2026", so the list
 * says so; it also says how many the card counted that are listed as historical (`ended`). */
function currentLinks(records, ended, timelineState) {
  if (!records.length) return null;
  const { running, when } = activeOf(records, timelineState);
  const since = activeOf(ended, timelineState).running.size;
  return [
    h('p', { class: 'panel-hint current-note' }, ['Running, being built, upgraded or paused.',
      running.size ? `Those active in ${when} come first, marked.` : '',
      since ? `${since} more active in ${when} ${since === 1 ? 'has' : 'have'} ended since: see the historical list.` : ''].filter(Boolean).join(' ')),
    eraLinks(records, timelineState),
  ];
}

function resultLinks(results) {
  return results.length
    ? h('ul', { class: 'entity-list' }, results.map((r) => h('li', {}, linkTo(idRoute(r.id), readableName(r)))))
    : null;
}

function documentLinks(documents) {
  return documents.length
    ? h('ul', { class: 'entity-list' }, documents.map((d) => h('li', {},
      h('a', { href: d.reference && d.reference.url, target: '_blank', rel: 'noopener' }, d.name))))
    : null;
}

function emptyNote(text) {
  return h('p', { class: 'empty-note' }, text);
}

// A record panel is a stack of sections, and a section the Atlas has nothing for
// is not drawn: a heading that opens onto "none" is a click that tells a reader
// nothing. Each skipped section is remembered, and note() closes the panel with
// one line naming them all — worded as absence from the Atlas, never as absence
// in the world (the Atlas covers part of the field, and an empty list here is
// not evidence that none exist; that is also why this is a line and not silence).
//   add(title, content, { open, label, missing, quiet })
//       content: a node, an array, or null/[] to skip the section.
//       label:   what the closing line calls the section when it is skipped
//                (default: its title).
//       quiet:   skip it without naming it (a section most records have no
//                reason to carry, like a document's separate volumes).
//       missing: pieces absent from a section that is drawn anyway (the
//                plain-language summary of an otherwise filled Overview).
//   groups(title, [[heading, node, label?], ...], { lists, optional })
//       sub-headed lists; only the filled ones show. `optional` headings are
//       not worth naming when empty.
function panelSections(frag) {
  const omitted = [];
  const nodesOf = (content) => [].concat(content).filter((node) => node != null && node !== false);
  return {
    add(titleText, content, { label, missing = [], quiet = false, ...options } = {}) {
      const nodes = nodesOf(content);
      if (!nodes.length) {
        if (!quiet) omitted.push(label || titleText);
        return null;
      }
      omitted.push(...missing.filter(Boolean));
      // A section that is one list says how long it is, so a reader can tell what is
      // inside a closed one without opening it.
      const rest = nodes.filter((node) => !(node.matches && node.matches('.current-note')));
      const list = rest.length === 1 && rest[0].matches && rest[0].matches('ul.entity-list, ol.entity-list') ? rest[0] : null;
      const el = section(titleText, nodes, { count: list ? list.children.length : null, ...options });
      frag.appendChild(el);
      return el;
    },
    groups(titleText, entries, { optional = [], ...options } = {}) {
      const filled = entries.filter(([, node]) => node != null);
      if (!filled.length) {
        omitted.push(titleText);
        return null;
      }
      for (const [heading, node, label] of entries) {
        if (node == null && !optional.includes(heading)) omitted.push(label || heading);
      }
      const nodes = filled.flatMap(([heading, node]) => [h('h4', {}, heading), ...[].concat(node)]);
      const el = section(titleText, nodes, options);
      frag.appendChild(el);
      return el;
    },
    note() {
      if (!omitted.length) return;
      frag.appendChild(h('p', { class: 'omitted-note' }, [
        `None recorded in the Atlas: ${omitted.join(', ')}. Coverage is partial, so this is not evidence that none exist (`,
        h('a', { href: '/atlas/about.html#coverage' }, 'coverage report'),
        ').',
      ]));
    },
  };
}

// A record's summary paragraph comes from js/summary.js: the plain-language one by
// default, the technical one when the reader chose it (the generated bundle keeps the
// plain summary on the record and the technical one in the lazily loaded text bundle;
// the fixtures keep both in the text bundle). summaryParagraph() returns a <p> (or null
// when the record has neither), and decorate() adds the toggle and the glossary terms.

// A23 (docs/HEP_ATLAS_ONTOLOGY.md): a site's stripped `coordinates` carry
// `approximate: true` when the canonical confidence was `approximate` or
// `uncertain` — a campus-grade stand-in for a detector position no fetched
// source gives. The record must never be presented as if that point *were*
// the detector position, so this names the coordinate's own kind instead of
// echoing the site's `(setting)` label the way a real detector point would.
function siteLocationNote(site) {
  const coordinates = site && site.coordinates;
  if (!coordinates || !coordinates.approximate) return null;
  const kindLabel = (coordinates.kind || '').replace(/_/g, ' ');
  return h('div', { class: 'site-location-note' },
    `Approximate location${kindLabel ? ` (${kindLabel} point)` : ''} — not the detector position`);
}

// site/detector/accelerator/beamline panels (below): the generated bundle
// carries depth/depth_mwe/altitude as full Quantity objects (quantityText
// handles those already); the dev fixtures instead flatten them to plain
// numbers under `_m`-suffixed keys with no unit string at all (A23 predates
// these four record types getting fixture coverage). This covers both shapes
// without the caller needing to know which tree it's reading.
function siteQuantity(value, unit) {
  if (value == null) return null;
  if (typeof value === 'object') return quantityText(value);
  return `${value} ${unit}`;
}

// A detector's `subsystems` entries are inconsistent even within one bundle:
// most are `{name, description}` objects, a handful (e.g. detector:alice,
// detector:sphenix, detector:star in the generated tree) are bare strings,
// and `description` itself is sometimes a list of strings rather than one
// (e.g. detector:cdms-ii) rather than a single string. Render whatever shape
// shows up instead of assuming the common case.
function subsystemNode(sub) {
  if (sub == null) return null;
  if (typeof sub === 'string') return h('li', {}, sub);
  const description = Array.isArray(sub.description) ? sub.description.join(' ') : sub.description;
  return h('li', {}, sub.name
    ? [h('strong', {}, sub.name), description ? `: ${description}` : '']
    : (description || ''));
}

// Shared by the four location/instrument panels below: a document's
// `owner_ids` lists every entity it documents, and the owning record's own
// `document_ids` (a build-derived inverse, per docs/HEP_ATLAS_BUNDLES.md) is
// read too so a document is found even if one side of that pair is thin.
async function documentsFor(id, record) {
  const { list } = await loader.getDocuments();
  return list.filter((d) => (d.owner_ids || []).includes(id) || (record.document_ids || []).includes(d.id));
}


// Sources are ~2.2 MB combined (provenance.json + sources.json) and the
// disclosure they render into is collapsed by default — P1-2 in
// docs/atlas-worklog/REVIEW_performance.md found every panel open fetching
// both regardless, because this used to be `await`-ed unconditionally before
// the panel even rendered. Now nothing is fetched until the <details> is
// actually opened (a native `toggle` event fires whether that came from a
// click or the keyboard), the body shows a visible loading state while the
// request is in flight, and a failure renders a real message plus a retry
// button rather than leaving the disclosure silently empty.
// `record` is the entity's own already-loaded record (facility/experiment/
// collaboration/result/…, whatever the caller is rendering) — claimLabel()
// reads it to turn a pointer like `/key_specs/0/quantity` into "Baseline:
// ~1300 km" using the record's own content, instead of showing the pointer
// itself. For a collaboration, pass `membershipMembers` (the loaded roster,
// reordered to each row's authored `source_index`) so `/members/N` resolves
// to the right institution's name.
function sourcesDisclosure(entityId, record, { approximateSites = [], membershipMembers = null } = {}) {
  // data-state (idle → loading → loaded | error) says where the lazy load is,
  // so nothing has to guess from the placeholder text.
  const details = h('details', { class: 'panel-section', 'data-state': 'idle' });
  details.appendChild(h('summary', {}, 'Sources'));
  const body = h('div', { class: 'panel-section-body' }, [
    emptyNote('Opens to load this entity’s sources.'),
  ]);
  details.appendChild(body);

  let loaded = false;
  let inFlight = false;

  async function load() {
    if (loaded || inFlight) return;
    inFlight = true;
    details.dataset.state = 'loading';
    body.innerHTML = '';
    body.appendChild(h('p', { class: 'loading-note', role: 'status' }, 'Loading sources…'));
    try {
      const [provenanceBundle, sourcesBundle] = await Promise.all([loader.getProvenance(), loader.getSources()]);
      const entries = provenanceBundle[entityId];
      const labelRecord = membershipMembers ? { ...record, members: membershipMembers } : record;
      const items = provenance.renderClaimItems(entries, sourcesBundle, labelRecord);
      // A23: a linked site's admitted-approximate coordinate explains *why*
      // in its own provenance note (e.g. "campus point, real hall position
      // not yet sourced") — the visible location line only says *that* it
      // is approximate. provenance.json is keyed by entity id, so the
      // site's own entry is already sitting in the same object this
      // disclosure just fetched for its own entity; no extra request.
      for (const site of approximateSites) {
        const siteEntry = provenanceBundle[site.id] && provenanceBundle[site.id]['/coordinates'];
        if (siteEntry && siteEntry.note) {
          items.push(provenance.renderApproximateLocationNote(site, siteEntry.note));
        }
      }
      body.innerHTML = '';
      body.appendChild(items.length
        ? h('ul', { class: 'source-list' }, items)
        : emptyNote('No sourced fields recorded for this record yet.'));
      loaded = true;
      details.dataset.state = 'loaded';
    } catch (error) {
      details.dataset.state = 'error';
      body.innerHTML = '';
      body.appendChild(h('p', { class: 'error-note', role: 'alert' },
        `Could not load sources: ${error.message}`));
      const retry = h('button', { type: 'button', class: 'text-btn' }, 'Retry');
      retry.addEventListener('click', load);
      body.appendChild(retry);
    } finally {
      inFlight = false;
    }
  }

  details.addEventListener('toggle', () => {
    if (details.open) load();
  });
  return details;
}

// ---- local map view hook (docs/HEP_ATLAS_GEOMETRY.md §4) -- begin -------
// How a local map depicts one entity, from the map's own geometry bundle:
//   drawn      a surveyed, georeferenced or derived feature stands for it
//   direction  only an inferred bearing points toward it (a line, not a place)
//   none       the map covers the entity's area but draws nothing for it
//   unknown    the bundle could not be read, so nothing is claimed
// `map_id` / `geometry_map_ids` only say that a map is *about* the entity; the
// wording a panel may use ("shown to scale") depends on this.
async function depictionOn(mapId, entityId) {
  const meta = ((ATLAS && ATLAS.maps) || {})[mapId];
  if (!meta || !meta.bundle) return 'unknown';
  try {
    const bundle = await loader.getGeometry(meta.bundle);
    const featureIds = new Set(((bundle.entity_index || {})[entityId]) || []);
    const features = (bundle.features || []).filter((f) => featureIds.has(f.id));
    if (!features.length) return 'none';
    return features.some((f) => f.representation !== 'inferred_direction' && f.feature_type !== 'direction_line')
      ? 'drawn' : 'direction';
  } catch (error) {
    return 'unknown';
  }
}

/**
 * The maps that concern a record, each with how it depicts it. `map_id` on a
 * facility or a site, `geometry_map_ids` on an accelerator, beamline or
 * detector (the maps that draw something for it). A detector that no map draws
 * itself, but whose own site is drawn to scale on one, also gets that map (kind
 * `site`): the site is where the detector is, and that is what the map shows.
 */
/**
 * Every local map of a facility, the one its record names first. A facility can
 * have several (JUNO has its campus and its reactor baselines; KM3NeT has ARCA
 * and ORCA), and `map_id` on the record only names one of them.
 */
function mapIdsOfFacility(facilityId) {
  const maps = (ATLAS && ATLAS.maps) || {};
  const facility = ATLAS && ATLAS.facilities && ATLAS.facilities[facilityId];
  const first = facility && facility.map_id;
  return Object.keys(maps)
    .filter((mapId) => maps[mapId].facility_id === facilityId || mapId === first)
    .sort((a, b) => (b === first) - (a === first));
}

// The facilities an experiment runs at: the ones it names, and those of its sites.
function facilityIdsOfExperiment(experiment) {
  const ids = new Set(experiment.facility_ids || []);
  for (const siteId of experiment.site_ids || []) {
    const site = ATLAS.sites && ATLAS.sites[siteId];
    if (site && site.facility_id) ids.add(site.facility_id);
  }
  return [...ids];
}

async function mapDepictions(record) {
  if (!record) return [];
  const maps = (ATLAS && ATLAS.maps) || {};
  const kind = record.id ? record.id.split(':')[0] : '';
  // A facility, or an experiment (which has no map of its own), is linked to
  // every map of its facility; anything else to the map(s) built for it.
  let ids;
  if (kind === 'facility') ids = mapIdsOfFacility(record.id);
  else if (kind === 'experiment') ids = [...new Set(facilityIdsOfExperiment(record).flatMap(mapIdsOfFacility))];
  else ids = record.map_id ? [record.map_id] : (record.geometry_map_ids || []);
  const rows = [];
  for (const mapId of ids.filter((id) => maps[id])) {
    // A facility is the map's host, not a feature on it.
    const how = kind === 'facility' || kind === 'experiment' ? 'host' : await depictionOn(mapId, record.id);
    rows.push({ mapId, meta: maps[mapId], how });
  }
  if (record.id && record.id.startsWith('detector:') && !rows.some((row) => row.how === 'drawn')) {
    for (const placement of record.placements || []) {
      const site = placement.site_id && ATLAS.sites[placement.site_id];
      if (!site || !site.map_id || !maps[site.map_id] || rows.some((row) => row.mapId === site.map_id && row.how === 'site')) continue;
      if (await depictionOn(site.map_id, site.id) === 'drawn') {
        rows.push({ mapId: site.map_id, meta: maps[site.map_id], how: 'site' });
      }
    }
  }
  // What is drawn to scale first, then what is only a direction or not drawn.
  const rank = { host: 0, drawn: 0, site: 1, none: 2, unknown: 3, direction: 4 };
  return rows.sort((a, b) => rank[a.how] - rank[b.how]);
}

/**
 * The "Open local map" affordance for any record the build has linked to a
 * local map. Returns null when the build linked none, so a caller can append it
 * unconditionally and nothing appears for a facility whose campus has not been
 * mapped yet — which means "not researched", not "has no layout". What each
 * row says about the map depends on how that map really depicts the record
 * (see mapDepictions): a direction line is never described as drawn to scale.
 */
export async function localMapLinks(record) {
  const rows = await mapDepictions(record);
  if (!rows.length) return null;
  const noun = record.id ? record.id.split(':')[0] : 'record';
  const items = rows.map(({ mapId, meta, how }) => {
    const drawn = `${meta.to_scale_count} feature${meta.to_scale_count === 1 ? '' : 's'} drawn to scale`;
    const unlocated = meta.unlocated_count
      ? ` \u00b7 ${meta.unlocated_count} not drawn: position not verified` : '';
    const note = {
      direction: noun === 'beamline'
        ? 'Draws only an inferred beam direction \u2014 a bearing, not to scale'
        : `Draws only an inferred direction toward this ${noun} \u2014 a bearing, not to scale`,
      none: `This map covers its area, but nothing is drawn for this ${noun}: its position is not verified`,
      site: 'Its site is drawn to scale on this map',
    }[how] || `${drawn}${unlocated}`;
    return h('li', { class: 'entity-link-with-meta' }, [
      linkTo(idRoute(mapId), `Open local map \u2014 ${meta.name}`, 'local-map-link'),
      h('div', { class: 'source-meta' }, note),
    ]);
  });
  return section(items.length === 1 ? 'Local map' : 'Local maps', [h('ul', { class: 'entity-list' }, items)],
    { count: items.length });
}

/**
 * The same affordance as one compact line for a panel's subtitle area, so a
 * reader looking at a site, accelerator, beamline or detector sees how it
 * appears on a local map before scrolling. "Shown to scale" is said only when a
 * surveyed, georeferenced or derived feature depicts the record; an inferred
 * direction line, a covered-but-undrawn area and an unreadable bundle each have
 * their own wording. Returns null when the build linked none.
 */
export async function localMapChip(record) {
  const rows = await mapDepictions(record);
  if (!rows.length) return null;
  const noun = record.id ? record.id.split(':')[0] : 'record';
  // One row, one chip per line: the sentences are long, and two of them run
  // together with a dot between read as one.
  const wrap = h('p', { class: 'panel-subtitle local-map-chip-row' });
  rows.forEach(({ mapId, meta, how }, i) => {
    if (i) wrap.appendChild(h('br'));
    const text = {
      drawn: `\u25ce Shown to scale on the ${meta.name} local map`,
      site: `\u25ce Its site is shown to scale on the ${meta.name} local map`,
      direction: noun === 'beamline'
        ? `\u25ce Beam direction drawn on the ${meta.name} map (an inferred bearing, not to scale)`
        : `\u25ce Direction toward this ${noun} drawn on the ${meta.name} map (an inferred bearing, not to scale)`,
      none: `\u25ce Within the ${meta.name} local map \u2014 not drawn there`,
    }[how] || `\u25ce On the ${meta.name} local map`;
    wrap.appendChild(linkTo(idRoute(mapId), text, 'local-map-chip'));
  });
  return wrap;
}
/**
 * A facility's local maps, as links in the head of its panel (under the status),
 * each with a line saying what the map holds. A facility can have several (JUNO,
 * KM3NeT); each gets its own link. Null when the build linked none. The link used to
 * sit in a "Local map" card at the foot of the panel, 400 px below the first screen
 * on CERN's; a map is a main way into a facility, so it comes first.
 */
export async function localMapHeader(record) {
  const rows = await mapDepictions(record);
  if (!rows.length) return null;
  const wrap = h('div', { class: 'local-map-header' });
  for (const { mapId, meta } of rows) {
    const drawn = `${meta.to_scale_count} feature${meta.to_scale_count === 1 ? '' : 's'} drawn to scale`;
    const unlocated = meta.unlocated_count
      ? ` \u00b7 ${meta.unlocated_count} not drawn: position not verified` : '';
    wrap.appendChild(h('p', { class: 'local-map-entry' }, [
      linkTo(idRoute(mapId), `\u25ce Open local map: ${meta.name}`, 'local-map-chip local-map-link'),
      h('span', { class: 'source-meta' }, `${drawn}${unlocated}`),
    ]));
  }
  return wrap;
}
// ---- local map view hook -- end ----------------------------------------

// Renders the status pill from the entity's per-year `state_segments` at the
// currently selected timeline position, never from its static build-time
// `status` — the globe's own markers already do this (model.js's
// statusAtMonth/statusInRange), and the panel must agree with them instead
// of showing a frozen, potentially anachronistic label (e.g. an experiment
// reading "Active" at a year decades before it existed).
function restartFollowUp(record, pending) {
  const details = h('details', { class: 'panel-section', 'data-state': 'idle' }, [
    h('summary', {}, 'Read the schedule and evidence'),
  ]);
  const body = h('div', { class: 'panel-section-body' }, emptyNote('Opens to load the reported condition and the planned run.'));
  details.appendChild(body);
  let busy = false;
  async function load() {
    if (busy || details.dataset.state === 'loaded') return;
    busy = true;
    details.dataset.state = 'loading';
    body.replaceChildren(h('p', { class: 'loading-note', role: 'status' }, 'Loading evidence…'));
    try {
      const [bundle, sources] = await Promise.all([loader.getProvenance(), loader.getSources()]);
      const prefixes = [pending.stateIndex, pending.planIndex].map(index => `/intervals/${index}`);
      const entries = Object.fromEntries(Object.entries(bundle[record.id] || {}).filter(([pointer]) =>
        prefixes.some(prefix => pointer === prefix || pointer.startsWith(`${prefix}/`))));
      const items = provenance.renderClaimItems(entries, sources, record);
      body.replaceChildren(items.length ? h('ul', { class: 'source-list' }, items) : emptyNote('No source evidence is available for these intervals.'));
      details.dataset.state = 'loaded';
    } catch (error) {
      details.dataset.state = 'error';
      const retry = h('button', { type: 'button', class: 'text-btn' }, 'Retry');
      retry.addEventListener('click', () => {
        // The button is replaced by the loading state; retain the reader's place.
        if (details.isConnected && document.activeElement === retry) details.querySelector('summary').focus();
        load();
      });
      body.replaceChildren(h('p', { class: 'error-note', role: 'alert' }, `Could not load evidence: ${error.message}`), retry);
    } finally { busy = false; }
  }
  details.addEventListener('toggle', () => { if (details.open) load(); });
  return h('section', { class: 'status-follow-up', 'aria-label': 'Unconfirmed restart' }, [
    h('p', {}, [h('strong', {}, 'Restart not confirmed in Atlas sources. '),
      `Last reported condition: ${(record.intervals[pending.stateIndex].label || 'shutdown').replace(/^last reported:\s*/i, '')}. A run was planned from ${fmtDate(pending.start)}; current operation has not been confirmed here.`]),
    beamDependencyAvailable(ATLAS) ? h('p', {class:'status-next-question'},
      createMapStepLink(DEPENDENCY_ENTRY.map,DEPENDENCY_ENTRY.year,DEPENDENCY_ENTRY.proton,
        'Predict which beam needs Main Injector',CALLBACKS.navigate)) : null,
    details,
  ]);
}

// A beam outage that has ended is still worth its question: which beam needs which machine?
// Shown from the outage's first year on, beside the status, whenever the lesson's map is in the data.
function beamOutageContext(record, timelineState) {
  if (!beamDependencyAvailable(ATLAS)) return null;
  const outage = (record.intervals || []).filter((row) => (row.kind || 'lifecycle') === 'lifecycle' && row.status === 'shutdown'
    && row.end != null && /^no (NuMI|Main Injector) beam$/i.test(row.label || '')).pop();
  if (!outage) return null;
  const selected = timelineState && (timelineState.range ? timelineState.range[1] : timelineState.year);
  const began = Number(String(typeof outage.start === 'object' ? outage.start.date : outage.start).slice(0, 4));
  if (selected && Number(selected) < began) return null;
  const dateOf = (value) => (value && typeof value === 'object' ? value.date : value);
  const after = (record.intervals || []).find((row) => (row.kind || 'lifecycle') === 'lifecycle' && row.status === 'active'
    && row.label && dateOf(row.start) === dateOf(outage.end));
  return h('section', { class: 'status-context', 'aria-label': 'Beam outage' }, [
    h('p', {}, `${outage.label.replace(/^no /i, 'No ')} from ${fmtDate(outage.start)} to ${fmtDate(outage.end)}.${after ? ` Since then: ${after.label}.` : ''}`),
    h('p', { class: 'status-next-question' },
      createMapStepLink(DEPENDENCY_ENTRY.map, DEPENDENCY_ENTRY.year, DEPENDENCY_ENTRY.proton,
        'Predict which beam needs Main Injector', CALLBACKS.navigate)),
  ]);
}

function experimentBadge(record, timelineState) {
  const segments = record.state_segments;
  const resolved = statusForTimeline(segments, timelineState);
  const when = timelineState && timelineState.range
    ? `${timelineState.range[0]}–${timelineState.range[1]}`
    : String((timelineState && timelineState.year) || '');
  if (resolved) {
    const pending = resolved.status === 'shutdown' && unconfirmedRestart(record, ATLAS.build_date, timelineState);
    const label = titleCase(resolved.status) + (pending ? ' · last reported' : resolved.certainty === 'possible' ? ' (uncertain)' : '');
    const badge = h('div', { class: `status-badge status-${resolved.status}` }, label);
    const context = pending ? restartFollowUp(record, pending) : beamOutageContext(record, timelineState);
    if (!context) return badge;
    const group = document.createDocumentFragment();
    group.append(badge, context);
    return group;
  }
  const reason = timelineAbsenceReason(segments, timelineState || {});
  // No history at all: the card says so in words, once, and there is no status to badge.
  if (reason === 'no_history') return document.createDocumentFragment();
  const text = {
    not_yet: `Not yet proposed in ${when}`,
    ended: `No longer active in ${when}`,
    gap: `No recorded status in ${when}`,
  }[reason] || 'No timeline data recorded';
  return h('div', { class: 'status-badge is-outside-timeline' }, text);
}

// ------------------------------------------------------------------ facility
/** The record's own addresses (links.website and any other), each as a link; null when none. */
function officialLinks(record) {
  const links = Object.entries(record.links || {}).filter(([, v]) => v);
  return links.length
    ? h('ul', { class: 'entity-list official-links' }, links.map(([k, v]) => h('li', {}, h('a', { href: v, target: '_blank', rel: 'noopener' }, `${titleCase(k)}: ${v}`))))
    : null;
}

async function renderFacility(id, timelineState) {
  const facility = ATLAS.facilities[id];
  if (!facility) return emptyNote('Unknown facility.');
  const text = await loader.getText();
  const t = text[id] || {};

  const experiments = (facility.experiment_ids || []).map((eid) => ATLAS.experiments[eid]).filter(Boolean);
  const current = experiments.filter((e) => statusEra(e.status) === 'current');
  const historical = experiments.filter((e) => statusEra(e.status) === 'historical');
  const future = experiments.filter((e) => statusEra(e.status) === 'future');

  const { list: allResults } = await loader.getResults();
  const { list: allDocuments } = await loader.getDocuments();
  const results = allResults.filter((r) => (r.facility_ids || []).includes(id));
  const documents = allDocuments.filter((d) => (d.owner_ids || []).includes(id)
    || (facility.document_ids || []).includes(d.id));

  const frag = document.createDocumentFragment();
  const sections = panelSections(frag);
  frag.appendChild(h('h2', {}, facility.name));
  frag.appendChild(h('p', { class: 'panel-subtitle' }, kindLabel(facility.kind)));
  frag.appendChild(experimentBadge(facility, timelineState));
  if (facility.kind === 'underground_laboratory') {
    const chartLink = undergroundCta(facility);
    if (chartLink) frag.appendChild(chartLink);
  }
  const mapHeader = await localMapHeader(facility);
  if (mapHeader) frag.appendChild(mapHeader);
  frag.appendChild(facilityPrintAction(id));

  const facilitySummary = summaryParagraph(facility, t);
  sections.add('Overview', [
    facilitySummary,
    keyValueList([
      ['Aliases', (facility.aliases || []).join(', ')],
      // Generated bundle: `operator_text` (no `operator` field at all).
      // Fixtures: `operator` (no `operator_text`). Read whichever exists.
      ['Operator', facility.operator_text || facility.operator],
      ['Country', (facility.country || []).join(', ')],
    ]),
  ], { missing: [!facilitySummary && 'Plain-language summary'] });

  const specRows = Object.entries(facility.specs || {}).map(([k, v]) => [specLabel(k), quantityText(v)]);
  sections.add('Technical information', keyValueList(specRows));

  sections.add('Current experiments', currentLinks(current, historical, timelineState), { lists: 'experiments' });
  sections.add('Historical experiments', eraLinks(historical, timelineState), { lists: 'experiments' });
  sections.add('Future / planned experiments', recordLinks(future), { lists: 'experiments' });
  sections.add('Results', resultLinks(results), { lists: 'results' });
  sections.add('Documents', documentLinks(documents));

  sections.add('Official links', officialLinks(facility));

  const related = (facility.related_facility_ids || []).map((rid) => ATLAS.facilities[rid]).filter(Boolean);
  sections.add('Related facilities', recordLinks(related));

  sections.note();
  frag.appendChild(sourcesDisclosure(id, facility));
  CALLBACKS.focusGlobe(id);
  return frag;
}

// ---- "Beam through the Earth" (js/views/beam-section.js) ---------------------
// A baseline row is a drawable cross-section of the Earth, so every beamline panel,
// and every experiment panel whose far detector a baseline reaches, links to it, one
// link per row. The numbers in the hint are the view's own (views/beam-rows.js and
// beam-geometry.js), computed from the two recorded coordinates; the view shows
// their formulas, inputs and uncertainty. Pure arithmetic: nothing is fetched here.
function beamSectionHint(row) {
  const { geometry } = rowGeometry(row);
  const distance = row.baseline.distance ? row.baseline.distance.display : '';
  return [distance, `dips ${geometry.dipDeg.toFixed(1)}\u00b0 below the horizon`,
    `${geometry.sagittaKm.toFixed(1)} km deep at mid-path`]
    .filter(Boolean).join(' \u00b7 ');
}

function beamSectionRoute(row) {
  return { type: 'view', slug: `${VIEW_NAME}/${row.arg}` };
}

// The beamline panel's call to action: a card, one prominent link per baseline row.
function beamSectionCta(rows) {
  const route = (row) => beamSectionRoute(row);
  return h('div', { class: 'beam-section-cta' }, [
    h('p', { class: 'beam-section-cta-kicker' }, 'See the physics'),
    ...rows.map((row) => {
      const a = h('a', {
        class: 'beam-section-link',
        href: routeHref(route(row)),
      }, [
        h('span', { class: 'beam-section-link-title' }, rows.length > 1 ? `${WORKING_TITLE}: ${row.label}` : WORKING_TITLE),
        h('span', { class: 'beam-section-link-hint' }, `${row.label} \u00b7 ${beamSectionHint(row)}`),
      ]);
      a.addEventListener('click', (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        CALLBACKS.navigate({ entity: route(row) });
      });
      return a;
    }),
  ]);
}

// The experiment panel's quieter line: the same links, in running text.
function beamSectionLinkLine(rows) {
  return h('p', { class: 'beam-section-links' }, [
    'See the physics: ',
    ...rows.flatMap((row, i) => [
      i ? document.createTextNode(' \u00b7 ') : null,
      linkTo(beamSectionRoute(row), `${WORKING_TITLE}: ${row.label}`),
    ]),
  ]);
}

// ---- "Going underground" and "The energy frontier" (js/views/underground.js, energy-frontier.js) ----
// A card like the beam section's, in the chart's tone: the facility panel of an underground laboratory
// links to the chart of depth against muon flux, an accelerator panel to the chart of energy against
// year. The hints are the views' own numbers (views/underground-rows.js, frontier-rows.js), read from
// atlas.json with nothing fetched; a record the chart cannot place says so instead of linking blindly.
function chartCta(route, title, hint) {
  const a = h('a', { class: 'chart-link', href: routeHref(route) }, [
    h('span', { class: 'chart-link-title' }, title),
    hint ? h('span', { class: 'chart-link-hint' }, hint) : null,
  ]);
  a.addEventListener('click', (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    CALLBACKS.navigate({ entity: route });
  });
  return h('div', { class: 'chart-cta' }, [h('p', { class: 'chart-cta-kicker' }, 'See the physics'), a]);
}

function undergroundCta(facility) {
  const rows = underground.rowsForFacility(ATLAS, facility.id);
  const depthOnly = underground.depthOnlyRows(ATLAS).filter((row) => row.site.facility_id === facility.id);
  if (!rows.length && !depthOnly.length) return null;
  let hint;
  if (rows.length === 1) hint = `${rows[0].depthQuantity.display} \u00b7 muon flux ${underground.fluxText(rows[0].flux)}`;
  else if (rows.length > 1) hint = `${rows.length} sites on the chart: ${rows.map((row) => row.label).sort().join(', ')}`;
  else hint = `Depth recorded (${depthOnly[0].depthQuantity.display}); no muon flux, so no marker`;
  return chartCta({ type: 'view', slug: underground.VIEW_NAME }, underground.WORKING_TITLE, hint);
}

function frontierCta(accelerator) {
  if (!frontier.frontierRows(ATLAS).length) return null;
  const entry = frontier.frontierFor(ATLAS, accelerator.id);
  if (!entry) return null;
  let hint;
  if (entry.plotted) {
    const row = entry.plotted;
    const quantity = row.collider ? '\u221as' : 'beam energy';
    const steps = row.points.filter((point) => point.kind === 'era');
    hint = steps.length > 1
      ? `${quantity}: ${steps.map((point) => `${frontier.energyText(point.gev)} (${point.year})`).join(' \u2192 ')}`
      : `${frontier.energyText(row.points[0].gev)} ${quantity}${row.points[0].kind === 'today' ? ', as recorded today' : ` from ${row.points[0].year}`} \u00b7 began operating ${row.first.year}`;
  } else {
    hint = `Not plotted: ${entry.skipped.reason}`;
  }
  return chartCta({ type: 'view', slug: frontier.VIEW_NAME }, frontier.WORKING_TITLE, hint);
}

// ---- links to the M4 views (js/views/results-*.js, js/views/limits*.js) --------
// `link` is `{ slug, title, hint }` from the views' own pure modules (results-rows.js,
// limits-rows.js), or null when the view has nothing to show for this record: a
// record the view cannot draw gets no link at all rather than a dead one.
function viewRoute(link) {
  return { type: 'view', slug: link.slug };
}

// A card with one prominent link per view (a topic panel's "See the results as a story").
function viewCta(links, kicker = 'See the physics') {
  const shown = links.filter(Boolean);
  if (!shown.length) return null;
  return h('div', { class: 'beam-section-cta view-cta' }, [
    h('p', { class: 'beam-section-cta-kicker' }, kicker),
    ...shown.map((link) => {
      const route = viewRoute(link);
      const a = h('a', { class: 'beam-section-link', href: routeHref(route) }, [
        h('span', { class: 'beam-section-link-title' }, link.title),
        link.hint ? h('span', { class: 'beam-section-link-hint' }, link.hint) : null,
      ]);
      a.addEventListener('click', (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        CALLBACKS.navigate({ entity: route });
      });
      return a;
    }),
  ]);
}

// The quieter line an experiment or a result carries: the same links in running text.
function viewLinkLine(links) {
  const shown = links.filter(Boolean);
  if (!shown.length) return null;
  return h('p', { class: 'beam-section-links' }, [
    'See the physics: ',
    ...shown.flatMap((link, i) => [
      i ? document.createTextNode(' \u00b7 ') : null,
      linkTo(viewRoute(link), link.title),
    ]),
  ]);
}

// "Why each neutrino experiment sits where it does" (js/views/baseline.js): a link from the panel of
// an experiment on its chart, opening on it. The map is fetched only for neutrino experiments.
const NEUTRINO_TOPICS = ['topic:neutrino-oscillations', 'topic:sterile-neutrinos', 'topic:reactor-neutrinos'];
async function baselineLinkLine(exp) {
  if (exp.kind !== 'accelerator_neutrino' && !(exp.topic_ids || []).some((t) => NEUTRINO_TOPICS.includes(t))) return null;
  const map = await loader.getBaselineMap().catch(() => null); // older data has none: no link
  const row = map?.experiments.find((e) => e.id === exp.id);
  if (!row) return null;
  const route = { type: 'view', slug: 'baseline' };
  const a = h('a', { href: routeHref(route, { le5: row.slug }), class: 'entity-link' }, 'Why it sits where it does');
  a.addEventListener('click', (event) => {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    CALLBACKS.navigate({ entity: route, baseline: { exp: row.slug } });
  });
  return h('p', { class: 'baseline-link' }, ['Distance and energy: ', a]);
}

// ---- distance between an experiment's sites ------------------------------
// formatDistance/compassPoint mirror the local map view's own "off-campus
// destination" rows (which compute the same great-circle figures with the same
// two exported helpers), so a distance read here and on the map agree.
function formatDistance(metres) {
  if (metres >= 10000) return `${Math.round(metres / 1000)} km`;
  if (metres >= 1000) return `${(metres / 1000).toFixed(1)} km`;
  return `${Math.round(metres)} m`;
}

function compassPoint(bearing) {
  const names = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
    'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return names[Math.round(bearing / 22.5) % 16];
}

/**
 * Where two sites of one experiment lie from each other: great-circle distance
 * and the initial bearing, with links to the local maps of both ends (DUNE:
 * Fermilab to the SURF 4850 Level, 1285 km away, to the west-north-west). Shown
 * for every pair of the experiment's sites that have coordinates; an
 * experiment has at most three, so this is at most three short lines. The pair
 * is oriented along the beam when a beamline names one site as near and the
 * other as far (or as a baseline), otherwise in the order the record lists the
 * sites. Returns null with fewer than two located sites.
 */
function siteDistances(sites, beamlines) {
  const located = sites.filter((s) => s.lat != null && s.lon != null);
  if (located.length < 2) return null;
  const along = (from, to) => beamlines.some((b) => (
    ((b.near_detector_site_ids || []).includes(from.id) && (b.far_detector_site_ids || []).includes(to.id))
    || (b.baselines || []).some((base) => base.from_site_id === from.id && base.to_site_id === to.id)));
  const pairs = [];
  for (let i = 0; i < located.length; i += 1) {
    for (let j = i + 1; j < located.length; j += 1) {
      let [from, to] = [located[i], located[j]];
      if (along(to, from) && !along(from, to)) [from, to] = [to, from];
      const a = [from.lat, from.lon];
      const b = [to.lat, to.lon];
      pairs.push({ from, to, metres: greatCircleM(a, b), bearing: initialBearing(a, b) });
    }
  }
  pairs.sort((x, y) => x.metres - y.metres);
  const maps = (ATLAS && ATLAS.maps) || {};
  const placeName = (site, other) => {
    const facility = site.facility_id && ATLAS.facilities[site.facility_id];
    const otherFacility = other.facility_id && ATLAS.facilities[other.facility_id];
    return facility && facility !== otherFacility ? facility.name : site.name;
  };
  const items = pairs.map(({ from, to, metres, bearing }) => {
    const approximate = [from, to].some((s) => s.coordinates && s.coordinates.approximate);
    const mapIds = [...new Set([from, to].map((s) => s.map_id).filter((id) => id && maps[id]))];
    // A campus-grade coordinate is good to a few kilometres, so a figure
    // between two such points is not quoted to the metre (1288 km would sit
    // beside the beamline's own 1285 km as a disagreement it is not).
    const shown = approximate && metres >= 100000 ? Math.round(metres / 10000) * 10000 : metres;
    return h('li', { class: 'entity-link-with-meta' }, [
      `${placeName(from, to)} \u2192 ${placeName(to, from)}: ${approximate ? '\u2248 ' : ''}${formatDistance(shown)}, `
        + `bearing ${bearing.toFixed(0)}\u00b0 (${compassPoint(bearing)})`,
      mapIds.length ? h('div', { class: 'source-meta' }, [
        mapIds.length === 1 ? 'Local map: ' : 'Local maps: ',
        ...mapIds.flatMap((mapId, i) => [
          i ? document.createTextNode(' \u00b7 ') : null,
          linkTo(idRoute(mapId), maps[mapId].name, 'local-map-link'),
        ]),
      ]) : null,
    ]);
  });
  return h('div', { class: 'site-distances' }, [
    h('h4', {}, 'Distance between sites'),
    h('ul', { class: 'entity-list' }, items),
    h('p', { class: 'source-meta' }, [
      'Great-circle distance and initial bearing between the recorded site coordinates',
      pairs.some((p) => [p.from, p.to].some((s) => s.coordinates && s.coordinates.approximate))
        ? '; \u2248 marks a campus-grade (approximate) coordinate, so that distance is rounded to 10 km.' : '.',
    ]),
  ]);
}

// ---------------------------------------------------- people in HEP Graph (M6)
// "People in HEP Graph →" on a collaboration or experiment. HEP Graph's front end takes
// only person ids (`?source=`, `?target=`) and filters: it has no query for a
// collaboration, an experiment or a name, and no endpoint lists a collaboration's people
// (docs/atlas-worklog/HEPGRAPH_ATLAS.md). So the link opens its person search, and says so;
// the people the Atlas itself has matched to INSPIRE author ids are listed beneath it,
// each with a link to HEP Graph and to the Atlas's own page for them. Partial, and said.
async function peopleInHepGraph(collaborationIds) {
  const people = new Map();
  let failure = null;
  try {
    const scans = await Promise.all(collaborationIds.map((cid) => rosterPeople(cid)));
    for (const { rows } of scans) {
      for (const row of rows) {
        const authorId = authorIdOf(row.id);
        if (authorId && !people.has(authorId)) people.set(authorId, row.name || `INSPIRE author ${authorId}`);
      }
    }
  } catch (error) {
    failure = error;
  }
  const nodes = [
    h('a', { class: 'hg-people-link', href: HEP_GRAPH_SEARCH_URL, target: '_blank', rel: 'noopener' }, 'People in HEP Graph \u2192'),
    h('p', { class: 'hg-people-note' }, 'HEP Graph cannot list the members of a collaboration or an experiment: it is searched by a '
      + 'person\u2019s name and has no collaboration query. This link opens its person search; it is not filtered.'),
  ];
  if (failure) {
    nodes.push(h('p', { class: 'hg-people-note hg-people-failed', role: 'alert' },
      `The Atlas\u2019s own people records could not be read (${failure.message}), so which people it has matched to INSPIRE `
      + 'author records is unknown here \u2014 not none.'));
  } else if (people.size) {
    nodes.push(
      h('p', { class: 'hg-people-note' }, `The Atlas has matched ${people.size} named ${people.size === 1 ? 'person' : 'people'} to `
        + 'INSPIRE author records. Its rosters are partial, so this is not the author list.'),
      h('ul', { class: 'hg-people-list' }, [...people].map(([authorId, name]) => h('li', {}, [
        `${name} \u00b7 `,
        linkTo(personViewRoute(authorId), 'on the Atlas'),
        ' \u00b7 ',
        h('a', { href: hepGraphPersonUrl(authorId), target: '_blank', rel: 'noopener', class: 'hep-graph-link' }, 'in HEP Graph'),
      ]))),
    );
  } else {
    nodes.push(h('p', { class: 'hg-people-note' }, 'The Atlas has not matched any named member of the collaboration to an INSPIRE author '
      + 'record yet. Its rosters are partial, so that says nothing about whether it has members.'));
  }
  return nodes;
}

// ---------------------------------------------------------------- experiment
// A38: something in orbit has no place on the ground, so the globe cannot show it; say so.
function orbitLine(record) {
  return record.in_orbit
    ? h('p', { class: 'orbit-line' }, [h('strong', {}, 'In orbit: '), `${record.in_orbit}. It is not on the globe, which shows places on the ground.`])
    : null;
}

async function renderExperiment(id, timelineState) {
  const exp = ATLAS.experiments[id];
  if (!exp) return emptyNote('Unknown experiment.');
  const text = await loader.getText();
  const t = text[id] || {};

  const frag = document.createDocumentFragment();
  const sections = panelSections(frag);
  frag.appendChild(h('h2', {}, exp.name));
  // "In orbit" stands under the name, where the card keeps it in view; the sentence follows below.
  frag.appendChild(h('p', { class: 'panel-subtitle' }, exp.in_orbit ? `${kindLabel(exp.kind)} · In orbit` : kindLabel(exp.kind)));
  frag.appendChild(experimentBadge(exp, timelineState));
  if (exp.in_orbit) frag.appendChild(orbitLine(exp));

  const collabs = (exp.collaboration_ids || []).map((cid) => ATLAS.collaborations[cid]).filter(Boolean);
  if (collabs.length) {
    frag.appendChild(h('p', { class: 'collab-line' }, [
      'Collaboration: ',
      ...collabs.flatMap((c, i) => (i === 0 ? [linkTo(idRoute(c.id), c.name, 'collab-link')] : [document.createTextNode(', '), linkTo(idRoute(c.id), c.name, 'collab-link')])),
    ]));
  } else if (exp.team) {
    frag.appendChild(h('p', { class: 'collab-line team-line' }, `No named collaboration is recorded. Who did the work: ${exp.team}`));
  }

  const experimentBeamRows = rowsForExperiment(ATLAS, exp);
  if (experimentBeamRows.length) frag.appendChild(beamSectionLinkLine(experimentBeamRows));
  const baselineLine = await baselineLinkLine(exp);
  if (baselineLine) frag.appendChild(baselineLine);
  // "Add to compare": the tray of research/compare-tray.js, up to four experiments.
  frag.appendChild(compareControl(exp, CALLBACKS.navigate));
  const experimentLimits = viewLinkLine([
    limitsLinkForRecord(ATLAS, exp),
    ...(await plotLinksFor(id)), // the plots its results are points of
  ]);
  if (experimentLimits) frag.appendChild(experimentLimits);

  const expPlainSummary = summaryParagraph(exp, t, 'plain-summary');
  sections.add('What it studies', [
    expPlainSummary,
    exp.topic_ids && exp.topic_ids.length
      ? h('p', {}, ['Research topics: ', ...exp.topic_ids.flatMap((tid, i) => {
        const topic = ATLAS.topics[tid];
        const link = topic ? linkTo(idRoute(tid), topic.name) : document.createTextNode(tid);
        return i === 0 ? [link] : [document.createTextNode(', '), link];
      })])
      : null,
  ], { missing: [!expPlainSummary && 'Plain-language summary'] });

  const keySpecRows = (exp.key_specs || []).map((s) => [s.label, quantityText(s.quantity)]);
  sections.add('Key specifications', keyValueList(keySpecRows));

  sections.add('Full technical section', [
    // Shown at the top of the record instead while the reader has chosen the technical summary.
    t.summary_technical ? h('p', { 'data-hide-when': 'technical' }, t.summary_technical) : null,
    keyValueList([
      ['Energy regime', exp.energy_regime],
      ['External IDs', Object.entries(exp.external || {}).filter(([, v]) => v).map(([k, v]) => `${EXTERNAL_NAMES[k] || titleCase(k)} ${v}`).join(' · ')],
    ]),
  ], { missing: [!t.summary_technical && 'Technical summary'] });

  const detectors = (exp.detector_ids || []).map((did) => ATLAS.detectors[did]).filter(Boolean);
  sections.add('Detectors', recordLinks(detectors), { lists: 'detectors' });

  const beamlines = (exp.beamline_ids || []).map((bid) => ATLAS.beamlines[bid]).filter(Boolean);
  const sites = (exp.site_ids || []).map((sid) => ATLAS.sites[sid]).filter(Boolean);
  // A23: an admitted-approximate site coordinate (a campus point standing
  // in for a real hall position no fetched source gives) must say so
  // wherever it's shown, and must never read as the detector's own
  // position — so the location line names the coordinate's kind instead of
  // silently reusing the same "(setting)" phrasing a real detector point gets.
  const approximateSites = sites.filter((s) => s.coordinates && s.coordinates.approximate);
  if (!exp.in_orbit) sections.add('Beam and sites', [
    beamlines.length ? h('ul', { class: 'entity-list' }, beamlines.map((b) => {
      const distances = (b.baselines || []).map((base) => (base.distance ? base.distance.display : '')).filter(Boolean);
      return h('li', {}, distances.length ? `${b.name}: ${distances.join(', ')}` : b.name);
    })) : null,
    sites.length ? h('ul', { class: 'entity-list' }, sites.map((s) => h('li', {}, [
      linkTo({ type: 'facility', slug: (s.facility_id || s.id).split(':')[1] }, `${s.name} (${s.setting})`),
      siteLocationNote(s),
    ]))) : null,
    siteDistances(sites, beamlines),
  ]);

  const { byId: resultById } = await loader.getResults();
  const results = (exp.result_ids || []).map((rid) => resultById.get(rid)).filter(Boolean)
    .sort((a, b) => (a.month || 0) - (b.month || 0));
  // Task A5: an experiment that hasn't started operating yet has no results
  // *because there is nothing to report yet* — a scientifically meaningful
  // absence, not a curation gap — so the closing note names it as such
  // instead of leaving it among the sections the Atlas simply has not filled.
  const notYetOperating = statusEra(exp.status) === 'future';
  sections.add('Results timeline', results.length
    ? h('ol', { class: 'entity-list timeline-list' }, results.map((r) => h('li', {}, [
      h('span', { class: 'result-date' }, r.date || String(r.year || '')),
      ' ',
      linkTo(idRoute(r.id), readableName(r)),
    ])))
    : null, { lists: 'results', label: notYetOperating ? 'Results (not yet operating, none expected)'
      : exp.status === 'cancelled' ? 'Results (cancelled, none expected)' : 'Results' });

  const { byId: docById } = await loader.getDocuments();
  const documents = (exp.document_ids || []).map((did) => docById.get(did)).filter(Boolean);
  sections.add('Documents', documentLinks(documents));

  const predecessors = (exp.lineage || []).filter((l) => ['predecessor', 'upgrade_of'].includes(l.relation));
  const successors = (exp.lineage || []).filter((l) => ['successor', 'upgraded_to'].includes(l.relation));
  const others = (exp.lineage || []).filter((l) => !predecessors.includes(l) && !successors.includes(l));
  function lineageList(rows) {
    return rows.length
      ? h('ul', { class: 'entity-list' }, rows.map((l) => {
        const other = ATLAS.experiments[l.experiment_id];
        return h('li', {}, [other ? linkTo(idRoute(l.experiment_id), other.name) : document.createTextNode(l.experiment_id), ` (${l.relation.replace(/_/g, ' ')})`]);
      }))
      : null;
  }
  sections.groups('Predecessors and successors', [
    ['Predecessors', lineageList(predecessors)],
    ['Successors', lineageList(successors)],
    ['Related programs', lineageList(others)],
  ], { optional: ['Related programs'] });

  if (collabs.length) {
    sections.add('In HEP Graph', await peopleInHepGraph(collabs.map((c) => c.id)));
  }

  // The local maps of the facility it runs at (every one of them).
  const mapSection = await localMapLinks(exp);
  if (mapSection) frag.appendChild(mapSection);

  sections.add('Official links', officialLinks(exp));
  sections.note();
  frag.appendChild(sourcesDisclosure(id, exp, { approximateSites }));
  CALLBACKS.focusGlobe(id);
  return frag;
}

// ------------------------------------------------------------- collaboration
// What the roster's rows are, by `evidence_class`, for a roster none of whose
// rows is individually dated: an official list of member institutions, or the
// affiliations printed on a paper. Any other class is named by its own label.
const ROSTER_ROW_WORDS = {
  official_institution_list: (n, asOf) => `${n} institutions on the official list${asOf}, not individually dated`,
  publication_affiliation_current: (n, asOf) => `${n} institutions listed on a collaboration paper${asOf}; `
    + 'current membership not confirmed, not individually dated. The full membership is larger',
  publication_affiliation_historical: (n, asOf) => `${n} institution${n === 1 ? '' : 's'} listed on a collaboration paper`
    + `${asOf.replace(' as of ', ' of ')}. Others may have been members before or after it`,
};

// Why a collaboration's own count is lower than the rows, where its list says why (atlaspo's
// institutions page: 175 institutions, 21 of them clusters, 246 institutes).
const ROSTER_COUNT_REASONS = { 'collaboration:atlas': ', because some are clusters of several institutes' };

/** A roster's institutions as links, by country, with what could not be placed named below. */
function rosterList(membership) {
  const byCountry = new Map();
  for (const row of membership.members || []) {
    const country = row.country ? regionName(row.country) : 'Country not recorded';
    byCountry.set(country, [...(byCountry.get(country) || []), row]);
  }
  const notes = (membership.roster_snapshots || []).map((snapshot) => readerNote(snapshot.note)).filter(Boolean);
  return [
    ...[...byCountry].sort(([a], [b]) => a.localeCompare(b)).flatMap(([country, rows]) => [
      h('h4', {}, `${country} (${rows.length})`),
      recordLinks(rows.map((row) => ({ id: row.institution_id, name: row.name }))),
    ]),
    ...notes.map((note) => h('p', { class: 'membership-note' }, note)),
  ];
}

/** The collaborations an institution is known in, and how: newest evidence first. */
function collaborationsOf(institution) {
  const rosters = institution.rosters || {};
  const known = (institution.collaboration_ids || []).filter((id) => ATLAS.collaborations[id])
    .map((id) => ({ id, name: ATLAS.collaborations[id].name, kind: (rosters[id] || [])[0], date: (rosters[id] || [])[1] || '' }))
    .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  if (!known.length) return null;
  return h('ul', { class: 'entity-list' }, known.map(({ id, name, kind, date }) => h('li', {}, [
    linkTo(idRoute(id), name),
    date ? h('span', { class: 'roster-evidence' }, kind === 'list' ? ` on its own list, ${date}` : ` on a paper, ${date}`) : null,
  ])));
}

// The headline over a roster. A roster whose rows carry dates is counted as
// confirmed and undated members. One whose rows carry none (`counts` all zero)
// is not "0 confirmed institutions": it has a list, and the sentence says what
// kind of list it is and that nothing on it is dated.
// `own` is the collaboration's own count of institutions. Where the rows are another number,
// the sentence gives both: the rows are what the Atlas could match, not what the list counts.
function rosterCountLabel(membership, own) {
  const counts = membership.counts || {};
  const confirmed = counts.confirmed || 0;
  const undated = counts.undated || 0;
  const asOf = membership.as_of ? ` as of ${membership.as_of}` : '';
  const history = membership.membership_history;
  const rows = membership.members || [];
  if (confirmed + undated === 0) {
    if (!rows.length) return 'No institutions are listed in the Atlas roster for this collaboration yet';
    const byClass = new Map();
    for (const row of rows) {
      const key = row.evidence_class || row.evidence_label || 'unspecified';
      byClass.set(key, [...(byClass.get(key) || []), row]);
    }
    const theirs = own && own !== rows.length ? ` The collaboration itself counts ${own} institutions` : '';
    if (theirs && byClass.size === 1 && byClass.has('official_institution_list')) {
      return `${rows.length} entries of the official list matched in the Atlas${asOf}, not individually dated.${theirs}`
        + `${(own < rows.length && ROSTER_COUNT_REASONS[membership.collaboration_id]) || ''}.`;
    }
    const sentence = [...byClass].map(([key, group]) => {
      const words = ROSTER_ROW_WORDS[key];
      return words ? words(group.length, asOf)
        : `${group.length} institutions on the roster${asOf} (${group[0].evidence_label || key}), not individually dated`;
    }).join('; ');
    // "The full membership is larger" is not to be said of rows that outnumber the own count.
    if (!theirs) return sentence;
    return `${own < rows.length ? sentence.replace('. The full membership is larger', '') : sentence}.${theirs}.`;
  }
  return (history === 'partial' || history === 'unknown')
    ? `Partial roster: ${confirmed} confirmed institutions (+${undated} undated)${asOf}; the full membership is larger`
    : `${confirmed} confirmed institutions (+${undated} undated)${asOf}`;
}

/** A collaboration's own count, after the "over" or "about" its source puts on it. */
function ownCount(membership, field) {
  const word = membership && membership.qualifiers && membership.qualifiers[field];
  return word ? `${word} ${membership[field]}` : membership && membership[field];
}

async function renderCollaboration(id, timelineState) {
  const collab = ATLAS.collaborations[id];
  if (!collab) return emptyNote('Unknown collaboration.');
  const text = await loader.getText();
  const t = text[id] || {};
  const host = collab.host_facility_id && ATLAS.facilities[collab.host_facility_id];

  const frag = document.createDocumentFragment();
  const sections = panelSections(frag);
  frag.appendChild(h('h2', {}, collab.name));
  frag.appendChild(experimentBadge(collab, timelineState));

  const summary = summaryParagraph(collab, t)
    || h('p', { class: 'panel-lede' }, `Formed ${collab.formation || 'at an unrecorded date'}${host ? `, hosted at ${host.name}` : ''}.`);
  sections.add('Summary', summary);

  sections.add('Host facility', host ? linkTo(idRoute(host.id), host.name) : null);

  // The collaboration record's own `membership` block does not carry a
  // confirmed-member count (only institution_count / country_count / as_of
  // headline stats) — the actual roster counts, split into confirmed and
  // undated per ontology amendment A5, live in the membership bundle itself.
  // The loader answers `null` for a collaboration the build wrote no roster
  // for (manifest.json does not list it): that is not the
  // same absence as a roster that exists but is only partially researched, so
  // the two stay distinct instead of collapsing both into "0 members" or a
  // stale count. A listed roster that fails to load is an error, and renders
  // as one (render()'s catch), never as an empty roster.
  const membership = await loader.getMembership(id);

  const viewBtn = h('button', { type: 'button', id: 'view-on-globe', class: 'primary-btn' }, 'View collaboration on globe');
  if (membership && (membership.members || []).length) {
    viewBtn.addEventListener('click', () => CALLBACKS.viewOnGlobe(id));
  } else {
    viewBtn.disabled = true;
    viewBtn.setAttribute('aria-disabled', 'true');
    viewBtn.title = 'No institution roster curated yet for this collaboration.';
  }
  frag.appendChild(h('div', { class: 'panel-actions' }, viewBtn));

  let membershipMembers = null;
  if (!membership) {
    // The reason the button above is disabled, in text a reader can see (a
    // title attribute is invisible on a phone and to most keyboard users).
    frag.appendChild(emptyNote('Institution roster not yet curated for this collaboration.'));
  } else {
    sections.add('Membership', [
      h('p', { class: 'membership-count' }, rosterCountLabel(membership, collab.membership && collab.membership.institution_count)),
      keyValueList([
        ['Institutions (collaboration’s own count)', ownCount(collab.membership, 'institution_count')],
        ['Countries (collaboration’s own count)', ownCount(collab.membership, 'country_count')],
        ['As of', collab.membership && collab.membership.as_of],
      ]),
    ]);
    sections.add('Institutions', rosterList(membership), { lists: 'institutions', count: (membership.members || []).length || null });
    // `/members/N` provenance pointers index the roster's *authored* file
    // order (`source_index`), not this display-sorted `members` array — see
    // build.py's `_membership_row` and docs/HEP_ATLAS_BUNDLES.md.
    membershipMembers = [];
    for (const row of membership.members || []) {
      if (typeof row.source_index === 'number') membershipMembers[row.source_index] = row;
    }
  }

  sections.add('In HEP Graph', await peopleInHepGraph([id]));

  sections.add('Official links', officialLinks(collab));
  sections.note();
  frag.appendChild(sourcesDisclosure(id, collab, { membershipMembers }));
  return frag;
}

// -------------------------------------------------------------- institution
const ROLE_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'faculty_permanent', label: 'Faculty and permanent staff' },
  { id: 'postdocs', label: 'Postdocs' },
  { id: 'students', label: 'Students' },
  { id: 'unknown', label: 'Unknown' },
];

async function renderInstitution(id) {
  const institutions = await loader.getInstitutions();
  const institution = institutions[id];
  if (!institution) return emptyNote('Unknown institution.');

  const frag = document.createDocumentFragment();
  const sections = panelSections(frag);
  frag.appendChild(h('h2', {}, institution.name));
  frag.appendChild(h('p', { class: 'panel-subtitle' }, [
    titleCase(institution.kind), institution.place ? ` · ${institution.place.city}, ${institution.place.country}` : '',
  ].join('')));
  const institutionSummary = summaryParagraph(institution, {});
  if (institutionSummary) frag.appendChild(institutionSummary);

  // The one it was reached from is described in full; every one it is known in is listed.
  const collaborationIds = institution.collaboration_ids || [];
  let collabId = collaborationIds.includes(lastCollaborationId) ? lastCollaborationId : null;
  if (!collabId) {
    // Otherwise the one whose people the Atlas has, or the first.
    const slug = idRoute(id).slug;
    const listed = await Promise.all(collaborationIds.map((one) => loader.isBundleListed(`people/${idRoute(one).slug}/${slug}.json`)));
    collabId = collaborationIds[Math.max(0, listed.indexOf(true))];
  }

  if (!collabId) {
    frag.appendChild(emptyNote('No collaboration membership recorded in the Atlas for this institution.'));
    return frag;
  }

  const membership = await loader.getMembership(collabId);
  const row = membership ? (membership.members || []).find((m) => m.institution_id === id) : null;
  const collab = ATLAS.collaborations[collabId];

  sections.add(`Membership in ${collab ? collab.name : collabId}`, [
    row ? h('p', { class: 'evidence-label' }, row.evidence_label) : null,
    row && row.note ? h('p', { class: 'membership-note' }, readerNote(row.note)) : null,
  ]);
  if (collaborationIds.length > 1) sections.add('Collaborations', collaborationsOf(institution), { lists: 'collaborations' });

  const peopleSection = h('div', { class: 'people-section' });
  const peopleList = h('ul', { class: 'people-list', id: 'people-list' });

  let people = [];
  if (row && row.people_bundle) {
    // `null` when the manifest does not list the bundle the row points at.
    const bundle = await loader.getPeople(row.people_bundle);
    people = (bundle && bundle.people) || [];
  }

  // The role-filter buttons only mean anything when the people bundle
  // actually carries a `role_group` per person — the generated bundle
  // currently never does (only the dev fixtures do), so showing four
  // buttons that all silently return "no people" except "All" would be its
  // own false statement. Only wire the filter row up when it can work.
  const hasRoleData = people.some((p) => p.role_group);
  const filterRow = hasRoleData
    ? h('div', { class: 'role-filter', role: 'group', 'aria-label': 'Filter by role' },
      ROLE_FILTERS.map((f) => h('button', { type: 'button', class: `role-btn${f.id === 'all' ? ' is-active' : ''}`, 'data-role': f.id }, f.label)))
    : null;
  peopleSection.append(...(filterRow ? [filterRow, peopleList] : [peopleList]));

  function renderPeople(filter) {
    peopleList.innerHTML = '';
    const filtered = filter === 'all' ? people : people.filter((p) => p.role_group === filter);
    if (!filtered.length) {
      peopleList.appendChild(h('li', { class: 'empty-note' }, 'No people recorded in the Atlas for this filter.'));
      return;
    }
    for (const person of filtered) {
      const li = h('li', {}, [
        h('span', { class: 'person-name' }, person.name),
        // `role` isn't part of the real bundle's person records at all (see
        // above) — only show it when a value actually exists, rather than a
        // dangling " — " with nothing after the separator.
        person.role ? h('span', { class: 'person-role' }, ` — ${titleCase(person.role)}`) : null,
        h('div', { class: 'person-evidence' }, person.evidence_label),
      ]);
      if (person.hep_graph && person.hep_graph.available && person.hep_graph.url) {
        li.appendChild(h('a', { href: person.hep_graph.url, target: '_blank', rel: 'noopener', class: 'hep-graph-link' }, 'Open in HEP Graph'));
      }
      peopleList.appendChild(li);
    }
  }
  if (filterRow) {
    filterRow.addEventListener('click', (event) => {
      const btn = event.target.closest('.role-btn');
      if (!btn) return;
      for (const b of filterRow.querySelectorAll('.role-btn')) b.classList.toggle('is-active', b === btn);
      renderPeople(btn.dataset.role);
    });
  }
  renderPeople('all');

  sections.add(`People (${people.length})`, people.length ? peopleSection : null, {
    label: (row && row.people_count)
      ? `People (${row.people_count} recorded, not yet resolved to named records)` : 'People',
  });

  sections.note();
  return frag;
}

// -------------------------------------------------------------------- topic
async function renderTopic(id, timelineState = {}) {
  const topic = ATLAS.topics[id];
  if (!topic) return emptyNote('Unknown topic.');
  const text = await loader.getText();
  const t = text[id] || {};

  const frag = document.createDocumentFragment();
  const sections = panelSections(frag);
  // The panel answers the question the topic is named for, in the order a newcomer
  // asks it: the plain question, then who studies it and where, and only then the
  // physicist's overview. That overview is a paragraph of notation (mixing
  // matrices, CP phases); it is one click away, not the first thing on the page.
  frag.appendChild(h('h2', {}, topic.name));
  frag.appendChild(h('p', { class: 'plain-question' }, topic.question || ''));
  // The topic's results drawn as a timeline (and, for dark matter, its exclusion plot).
  const topicResults = (await loader.getResults()).list;
  const topicViews = viewCta([storyLinkForTopic(ATLAS, id, topicResults), limitsLinkForRecord(ATLAS, topic)]);
  if (topicViews) frag.appendChild(topicViews);

  // `topic.experiment_ids` / `topic.result_ids` are not derived fields in
  // the generated bundle (unlike facility/experiment/collaboration, topics
  // get no inverse relation at build time — see docs/HEP_ATLAS_BUNDLES.md's
  // list of derived inverse lists, which does not include topic). The link
  // does exist the other way round (`experiment.topic_ids`, `result.topic_ids`),
  // so resolve it here instead of reading a field that is always undefined.
  const family = topicFamily(ATLAS, id);
  const onTopic = (record) => (record.topic_ids || []).some((topicId) => family.has(topicId));
  const experiments = Object.values(ATLAS.experiments || {}).filter(onTopic);
  const current = experiments.filter((e) => statusEra(e.status) === 'current');
  const historical = experiments.filter((e) => statusEra(e.status) === 'historical');
  const future = experiments.filter((e) => statusEra(e.status) === 'future');
  if (experiments.length) {
    // Coverage is partial, so the count is of what the Atlas holds, said as such.
    frag.appendChild(h('p', { class: 'panel-hint topic-count' },
      `${experiments.length} experiment${experiments.length === 1 ? '' : 's'} in the Atlas study this`
      + `${family.size > 1 ? ', counting its sub-topics' : ''}. `
      + 'Their sites are lit on the globe; the rest is dimmed.'));
  }
  const counted = (title, list) => `${title} (${list.length})`;
  sections.groups('Experiments', [
    [counted('Current', current), currentLinks(current, historical, timelineState), 'Current experiments'],
    [counted('Historical', historical), eraLinks(historical, timelineState), 'Historical experiments'],
    [counted('Future / planned', future), recordLinks(future), 'Future / planned experiments'],
  ], { lists: 'experiments' });

  const { list: allResults } = await loader.getResults();
  const results = allResults.filter(onTopic);
  // Physics results first. A technology milestone (a cavern excavated, a
  // prototype's performance, a luminosity record) belongs to the topic's
  // instruments, not to what the topic has found, so it follows under its own
  // heading instead of sitting among the findings.
  const milestones = results.filter((r) => r.result_type === 'technology_milestone');
  const physics = results.filter((r) => r.result_type !== 'technology_milestone');
  sections.add('Related results', [
    resultLinks(physics),
    milestones.length ? h('h4', {}, 'Technology milestones') : null,
    resultLinks(milestones),
  ], { lists: 'results', label: 'Related results' });

  // The guided tours with a step about this topic. tours.json is not fetched before this
  // panel is open, and not waited for: the section appears when it has arrived, and a
  // failure leaves it out (an extra, not a claim that no tour exists).
  const toursSection = h('div', { class: 'topic-tours', hidden: '' });
  frag.appendChild(toursSection);
  fillTopicTours(toursSection, id, allResults);

  sections.add('Technical overview', t.overview ? h('p', { 'data-gloss': '' }, t.overview) : null, {
    label: 'Technical overview',
  });
  sections.add('Observables', topic.observables && topic.observables.length
    ? h('ul', { class: 'entity-list' }, topic.observables.map((o) => h('li', {}, o)))
    : null, { lists: 'observables' });

  sections.note();
  return frag;
}

async function fillTopicTours(slot, topicId, results) {
  let data;
  try {
    data = await loader.getTours();
  } catch (error) {
    return;
  }
  if (!data || !slot.isConnected) return;
  const resultTopics = new Map(results.map((r) => [r.id, r.topic_ids || []]));
  const topicsOf = (entityId) => {
    if (resultTopics.has(entityId)) return resultTopics.get(entityId);
    const record = INDEX && INDEX.get ? INDEX.get(entityId) : null;
    return (record && record.topic_ids) || [];
  };
  const rows = toursCoveringTopic(topicId, data.list, ATLAS.topics, topicsOf);
  if (!rows.length) return;
  const list = h('ul', { class: 'entity-list tour-links' }, rows.map(({ tour, steps }) => {
    const slug = tourSlug(tour.id);
    const a = tourStepLink(slug, steps[0], tour.name);
    return h('li', {}, [
      a,
      h('span', { class: 'source-meta' }, ` · ${steps.length} of ${tour.steps.length} step${tour.steps.length === 1 ? '' : 's'} · ${tourMeta(tour)}`),
    ]);
  }));
  const el = section('Guided tours', [
    h('p', { class: 'source-meta' }, 'Tours with a step about this topic; each opens at the first such step.'),
    list,
  ]);
  slot.replaceChildren(el);
  slot.hidden = false;
}

// ------------------------------------------------------------------- result
// Lower-case letters and digits only, so a quote and a title compare equal
// despite TeX, typesetting, hyphens or case.
function plainKey(text) {
  return readableText(text).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

// What the verbatim claim is called ("From the abstract"), from the claim's
// `locator` (where in the source it was read). null when the quote should not
// be shown under the lede: it is the paper's title, which the page already
// carries. `always` keeps it even then (no plain-language summary to lead with).
function claimExcerptLabel(result, quote, locator, always) {
  const where = String(locator || '').toLowerCase();
  const titleOnly = /\btitle\b/.test(where) && !/\babstract\b/.test(where);
  const key = plainKey(quote);
  const isTitle = titleOnly || [result.title, result.name].some((title) => title && plainKey(title) === key);
  if (isTitle && !always) return null;
  if (isTitle) return 'From the paper\u2019s title';
  return /\babstract\b/.test(where) ? 'From the abstract' : 'From the paper';
}

// The results announced the same day, at the same facility and on the same topic, as
// `result` (ATLAS's and CMS's Higgs papers were presented together at one seminar on
// 4 July 2012; CDF and DØ announced the top quark on one day in 1995). Found by that
// rule from the records, never authored, and only when both carry the same kind of
// date ("announcement"; a preprint date or a publication date is not an announcement)
// down to the day: a year, or a month, is not a day.
function sameDayResults(result, list) {
  if (!result.date || !/^\d{4}-\d{2}-\d{2}$/.test(result.date)) return [];
  const facilities = new Set(result.facility_ids || []);
  const topics = new Set(result.topic_ids || []);
  return list.filter((other) => other.id !== result.id
    && other.date === result.date
    && other.date_kind === result.date_kind
    && other.result_type === result.result_type
    && (other.facility_ids || []).some((f) => facilities.has(f))
    && (other.topic_ids || []).some((topic) => topics.has(topic)));
}

const DATE_KIND_SAME_DAY = {
  announcement: 'Announced the same day',
  preprint: 'Preprint dated the same day',
  publication: 'Published the same day',
};

// "Tested by" on a result that states a claim (tested-by.js): what other experiments' results say
// about it, neutrally. The first TESTED_BY_SHOWN are listed (those whose own text names this
// experiment first, newest first); the rest are counted and their experiments linked.
const TESTED_BY_SHOWN = 8;

function testedByBody(tested) {
  const nameOf = (id) => (ATLAS.experiments[id] || {}).name || id;
  const shown = tested.items.slice(0, TESTED_BY_SHOWN);
  const rest = tested.items.slice(TESTED_BY_SHOWN);
  const restExperiments = [...new Set(rest.flatMap((item) => item.experimentIds))].filter((id) => ATLAS.experiments[id]);
  return [
    h('p', { class: 'tested-by-lead' }, 'Results from other experiments that test this claim:'),
    h('ul', { class: 'entity-list tested-by-list' }, shown.map((item) => {
      const year = String(item.result.date || '').slice(0, 4);
      const where = item.experimentIds.map(nameOf).join(', ');
      return h('li', {}, [
        linkTo(idRoute(item.result.id), readableText(item.result.name || item.result.title)),
        h('span', { class: 'tested-by-meta' }, ` \u2014 ${[where, year, titleCase(item.result.result_type)].filter(Boolean).join(' \u00b7 ')}`),
      ]);
    })),
    rest.length
      ? h('p', { class: 'tested-by-more' }, [
        `${rest.length} more result${rest.length === 1 ? '' : 's'} in the Atlas, from `,
        ...restExperiments.flatMap((id, i) => [i ? document.createTextNode(', ') : null, linkTo(idRoute(id), nameOf(id))]),
        '.',
      ])
      : null,
    h('p', { class: 'tested-by-note source-meta' },
      'Listed because their experiments are recorded as complementary to this one, or their own text names it. '
      + 'The Atlas does not judge here whether a result confirms or contradicts the claim: open it to read what it found.'),
  ];
}

async function renderResult(id) {
  const { byId, list: resultList } = await loader.getResults();
  const result = byId.get(id);
  if (!result) return emptyNote('Unknown result.');
  const text = await loader.getText();
  const t = text[id] || {};

  const frag = document.createDocumentFragment();
  const sections = panelSections(frag);
  // The heading is the Atlas's own name (typeset notation); the paper's title
  // is kept verbatim underneath when it differs, as it was published.
  // A name that carries TeX ($Λ$CDM) is set as the notation it stands for, never as the source.
  frag.appendChild(h('h2', {}, readableView(result.name || result.title)));
  frag.appendChild(h('p', {
    class: 'panel-subtitle',
    title: RESULT_TYPE_HELP[result.result_type] || null,
  }, `${titleCase(result.result_type)} · ${fmtDate(result.date)}`));
  // The answer first: the Atlas's plain sentence, then where it was done and what was
  // announced with it, then what was found (its significance and key value). The paper's
  // own title follows as context; then the paper's wording of the claim, as an excerpt.
  const lede = summaryParagraph(result, t, 'plain-summary result-lede');
  if (lede) frag.appendChild(lede);
  // The facility records the result names (the globe is looking at the same place:
  // app.js selects the result's facility), each with its local map when the Atlas has
  // drawn one (an absent link means not mapped yet), then the results announced with it.
  const facilities = (result.facility_ids || []).map((fid) => ATLAS.facilities[fid]).filter(Boolean);
  if (facilities.length) {
    const maps = (ATLAS && ATLAS.maps) || {};
    frag.appendChild(h('p', { class: 'result-where' }, [
      h('strong', {}, 'Where: '),
      ...facilities.flatMap((facility, i) => [
        i ? document.createTextNode(', ') : null,
        linkTo(idRoute(facility.id), facility.name),
        // One map reads "local map"; a facility with several names each.
        (() => {
          const mapIds = mapIdsOfFacility(facility.id).filter((mapId) => maps[mapId]);
          return mapIds.length
            ? h('span', { class: 'result-where-map' }, [
              ' (',
              ...mapIds.flatMap((mapId, k) => [
                k ? document.createTextNode(', ') : null,
                linkTo(idRoute(mapId), mapIds.length === 1 ? 'local map' : maps[mapId].name, 'local-map-link'),
              ]),
              ')',
            ])
            : null;
        })(),
      ]),
    ]));
  }
  const alongside = sameDayResults(result, resultList);
  if (alongside.length) {
    const shared = (result.facility_ids || []).map((fid) => ATLAS.facilities[fid])
      .filter((facility) => facility && alongside.some((other) => (other.facility_ids || []).includes(facility.id)))
      .map((facility) => facility.name);
    frag.appendChild(h('p', { class: 'result-companions' }, [
      h('strong', {}, `${DATE_KIND_SAME_DAY[result.date_kind] || 'Dated the same day'}${shared.length ? ` at ${shared.join(', ')}` : ''}: `),
      ...alongside.flatMap((other, i) => {
        const names = (other.experiment_ids || []).map((eid) => ATLAS.experiments[eid]).filter(Boolean).map((e) => e.name);
        return [
          i ? document.createTextNode('; ') : null,
          linkTo(idRoute(other.id), `${names.length ? `${names.join(', ')} \u2014 ` : ''}${readableName(other)}`),
        ];
      }),
    ]));
  }
  // The bundle carries one `date` plus a `date_kind` ("announcement" |
  // "preprint" | "publication"), not separate `announced` / `published`
  // fields — those never exist on a real result record, so this used to
  // silently drop both rows every time.
  const facts = keyValueList([
    // Both may be copied from an arXiv abstract with its TeX ("$S_m$=-0.0044$\pm$…");
    // the panel shows the readable form, as it does for the quote.
    ['Significance', result.significance ? readableText(String(result.significance)) : result.significance],
    // A sentence when the paper gives one; otherwise the sourced number itself.
    [foundLabel(result), result.key_value_text ? readableText(result.key_value_text) : quantityReadable(result.key_value)],
    [titleCase(result.date_kind) || 'Date', fmtDate(result.date)],
  ]);
  if (facts) frag.appendChild(h('div', { class: 'result-found' }, [h('p', { class: 'result-found-title' }, 'What was found'), facts]));
  const { renderEvidenceTrail } = await import('./result-evidence.js');
  const evidenceTrail = renderEvidenceTrail(id, linkTo, tourStepLink);
  if (evidenceTrail) frag.appendChild(evidenceTrail);
  if (result.title && result.name && result.title !== result.name) {
    frag.appendChild(h('p', { class: 'source-meta' }, ['Paper title: ', readableView(result.title)]));
  }
  // The paper's wording of the claim follows under a label that says where it was
  // taken from, so it reads as an excerpt and not as the Atlas speaking; a quote that
  // is only the paper's title is not repeated (the title is already on the page).
  const resultLimits = viewLinkLine([
    limitsLinkForRecord(ATLAS, result),
    ...(await plotLinksFor(id)), // the plots this result is a point of
  ]);
  if (resultLimits) frag.appendChild(resultLimits);
  const claim = (t.claim && t.claim.quote) || (result.claim && result.claim.quote) || '';
  const locator = (t.claim && t.claim.locator) || (result.claim && result.claim.locator) || '';
  const excerpt = claim && claimExcerptLabel(result, claim, locator, !lede);
  if (excerpt) {
    frag.appendChild(h('p', { class: 'result-excerpt' }, [
      h('span', { class: 'excerpt-label' }, `${excerpt}: `),
      quoteView(claim),
    ]));
  }
  const experiments = (result.experiment_ids || []).map((eid) => ATLAS.experiments[eid]).filter(Boolean);
  sections.add('Experiment', recordLinks(experiments));
  // A claim does not stand alone: what other experiments' results say about it, open by default.
  const tested = testedBy(result, { atlas: ATLAS, resultList, text });
  if (tested) sections.add('Tested by', testedByBody(tested));
  const pub = result.publication || {};
  const pubLinks = [];
  if (pub.doi) pubLinks.push(h('li', {}, h('a', { href: `https://doi.org/${pub.doi}`, target: '_blank', rel: 'noopener' }, `DOI ${pub.doi} (journal)`)));
  if (pub.arxiv) pubLinks.push(h('li', {}, h('a', { href: `https://arxiv.org/abs/${pub.arxiv}`, target: '_blank', rel: 'noopener' }, `arXiv ${pub.arxiv} (preprint)`)));
  // A4: `official_url_kind` (build-derived) says whether `official_url`
  // just restates the arXiv/DOI link already shown above under another
  // name — in that case it is not a second link, so showing a redundant
  // "Official page" pointed at the same target is never correct. Only a
  // `kind` the build could not match to either (`"official"`, or the field
  // absent from a bundle the build hasn't run against — never silently
  // dropped) gets its own row.
  if (result.official_url && result.official_url_kind !== 'arxiv' && result.official_url_kind !== 'doi') {
    pubLinks.push(h('li', {}, h('a', { href: result.official_url, target: '_blank', rel: 'noopener' }, 'Collaboration result page')));
  }
  sections.add('Publication', pubLinks.length ? h('ul', { class: 'entity-list' }, pubLinks) : null);
  // BibTeX from the record's own DOI, arXiv id, title and collaboration (research/bibtex.js).
  sections.add('Cite', citeBody({ record: result, atlas: ATLAS }), { quiet: true });

  sections.note();
  frag.appendChild(sourcesDisclosure(id, result));
  return frag;
}

// ----------------------------------------------------------------- document
async function renderDocument(id) {
  const { byId } = await loader.getDocuments();
  const document_ = byId.get(id);
  if (!document_) return emptyNote('Unknown document.');
  const frag = document.createDocumentFragment();
  const sections = panelSections(frag);
  // The bundle's document records carry `name` and `date`, not `title` and
  // `year` — reading the latter left every document panel's heading blank
  // and its subtitle a dangling "Technical Design Report · " with nothing
  // after the separator, for all ~56 documents in the atlas.
  frag.appendChild(h('h2', {}, document_.name));
  frag.appendChild(h('p', { class: 'panel-subtitle' }, `${titleCase(document_.doc_type)} · ${fmtDate(document_.date)}`));
  const documentSummary = summaryParagraph(document_, {});
  if (documentSummary) frag.appendChild(documentSummary);
  frag.appendChild(h('p', {}, h('a', { href: document_.reference && document_.reference.url, target: '_blank', rel: 'noopener' }, 'Open document (new tab)')));
  sections.add('Volumes', document_.volumes && document_.volumes.length
    ? h('ul', { class: 'entity-list' }, document_.volumes.map((v) => h('li', {}, h('a', { href: v.url, target: '_blank', rel: 'noopener' }, v.title))))
    : null, { quiet: true });
  const owners = (document_.owner_ids || []).map((oid) => ({ id: oid, route: idRoute(oid), record: INDEX.get(oid) })).filter((o) => o.record);
  sections.add('Owners', owners.length
    ? h('ul', { class: 'entity-list' }, owners.map((o) => h('li', {}, linkTo(o.route, o.record.name))))
    : null, { lists: 'owners' });
  sections.add('Cite', citeBody({ record: document_, atlas: ATLAS }), { quiet: true });
  sections.note();
  return frag;
}

// ---------------------------------------------------------------------- site
async function renderSite(id, timelineState) {
  const site = ATLAS.sites[id];
  if (!site) return emptyNote('Unknown site.');
  const text = await loader.getText();
  const t = text[id] || {};

  const frag = document.createDocumentFragment();
  const sections = panelSections(frag);
  frag.appendChild(h('h2', {}, site.name));
  const place = site.place ? [site.place.city, site.place.country].filter(Boolean).join(', ') : '';
  frag.appendChild(h('p', { class: 'panel-subtitle' }, [titleCase(site.setting), place].filter(Boolean).join(' · ')));
  frag.appendChild(experimentBadge(site, timelineState));
  // ---- local map view hook (§4): the compact subtitle-area affordance
  const mapChip = await localMapChip(site);
  if (mapChip) frag.appendChild(mapChip);

  // A23: coordinates.approximate only exists on the generated tree's nested
  // shape; the fixtures' flat lat/lon predate the amendment and are never
  // approximate, so siteLocationNote() silently returns null there.
  const locationNote = siteLocationNote(site);
  const coordText = (site.lat != null && site.lon != null)
    ? `${site.lat.toFixed(4)}, ${site.lon.toFixed(4)}${site.precision_m != null ? ` (±${site.precision_m} m${site.coord_kind ? `, ${titleCase(site.coord_kind)}` : ''})` : ''}`
    : '';
  const siteSummary = summaryParagraph(site, t);
  sections.add('Overview', [
    siteSummary,
    keyValueList([
      ['Aliases', (site.aliases || []).join(', ')],
      ['Country', (site.countries && site.countries.length ? site.countries.join(', ') : site.country) || ''],
      ['Coordinates', coordText],
    ]),
    locationNote,
  ], { missing: [!siteSummary && 'Plain-language summary'] });

  const quantRows = [
    ['Depth', siteQuantity(site.depth != null ? site.depth : site.depth_m, 'm')],
    ['Depth (water equivalent)', siteQuantity(site.depth_mwe, 'm.w.e.')],
    // A27: the cosmic-ray muon flux, in the unit its source uses (the chart converts).
    ['Cosmic-ray muon flux', siteQuantity(site.muon_flux, 'cm^-2 s^-1')],
    ['Altitude', siteQuantity(site.altitude != null ? site.altitude : site.altitude_m, 'm')],
  ].filter(([, v]) => v);
  sections.add('Depth and altitude', keyValueList(quantRows));

  const facility = site.facility_id && ATLAS.facilities[site.facility_id];
  sections.add('Facility', facility ? linkTo(idRoute(facility.id), facility.name) : null);

  // Sites carry no derived `detector_ids` inverse list in the generated
  // bundle (docs/HEP_ATLAS_BUNDLES.md's inverse-list table stops at `site:
  // document_ids`) — derive "placed here" by scanning every detector's own
  // `placements` for this site id, which both trees carry.
  const detectorsHere = Object.values(ATLAS.detectors || {})
    .map((detector) => ({ detector, placement: (detector.placements || []).find((p) => p.site_id === id) }))
    .filter((row) => row.placement);
  sections.add('Detectors placed here', detectorsHere.length
    ? h('ul', { class: 'entity-list' }, detectorsHere.map(({ detector, placement }) => h('li', { class: 'entity-link-with-meta' }, [
      linkTo(idRoute(detector.id), detector.name),
      placement.role ? ` — ${titleCase(placement.role)}` : '',
      (placement.start || placement.end) ? ` (${fmtInterval(placement.start, placement.end)})` : '',
    ])))
    : null, { lists: 'detectors' });

  const experimentIds = new Set();
  for (const { detector } of detectorsHere) {
    for (const eid of detector.experiment_ids || []) experimentIds.add(eid);
  }
  const experimentsHosted = [...experimentIds].map((eid) => ATLAS.experiments[eid]).filter(Boolean);
  sections.add('Experiments hosted', recordLinks(experimentsHosted), { lists: 'experiments' });

  const acceleratorsHere = Object.values(ATLAS.accelerators || {}).filter((a) => a.site_id === id);
  sections.add('Accelerators sited here', recordLinks(acceleratorsHere), { lists: 'accelerators' });

  const beamlinesHere = Object.values(ATLAS.beamlines || {}).filter((b) => (b.near_detector_site_ids || []).includes(id)
    || (b.far_detector_site_ids || []).includes(id));
  sections.add('Beamlines', recordLinks(beamlinesHere));

  const documents = await documentsFor(id, site);
  sections.add('Documents', documentLinks(documents));

  // ---- local map view hook (§4)
  const mapSection = await localMapLinks(site);
  if (mapSection) frag.appendChild(mapSection);

  sections.note();
  const approximateSites = (site.coordinates && site.coordinates.approximate) ? [site] : [];
  frag.appendChild(sourcesDisclosure(id, site, { approximateSites }));
  CALLBACKS.focusGlobe(id);
  return frag;
}

// ------------------------------------------------------------------ detector
const DETECTOR_PHRASES = {
  general_purpose_collider: 'General-purpose collider detector', spectrometer: 'Spectrometer',
  magnetic_spectrometer: 'Magnetic spectrometer', forward_spectrometer: 'Forward spectrometer',
  noble_liquid_tpc: 'Noble-liquid detector', lar_tpc: 'Liquid-argon detector', argon_tpc: 'Liquid-argon detector',
  xenon_tpc: 'Liquid-xenon detector', scintillating_crystal: 'Scintillating-crystal detector',
  tracking_calorimeter: 'Tracking calorimeter', liquid_scintillator: 'Liquid-scintillator detector',
  germanium: 'Germanium detector', cryogenic_bolometer: 'Cryogenic bolometer',
  cryogenic_phonon_detector: 'Cryogenic phonon detector', air_shower_array: 'Air-shower array',
  gaseous_tpc: 'Gas time projection chamber', water_cherenkov: 'Water Cherenkov detector',
  ice_cherenkov: 'Ice Cherenkov detector', sea_cherenkov: 'Sea-water Cherenkov telescope',
  imaging_atmospheric_cherenkov: 'Imaging air Cherenkov telescope', radio: 'Radio detector',
  emulsion: 'Nuclear emulsion detector', skipper_ccd: 'Skipper-CCD detector',
  lumped_element_resonator: 'Resonant-circuit axion detector', haloscope: 'Axion haloscope',
  helioscope: 'Axion helioscope', spherical_proportional_counter: 'Spherical proportional counter',
  light_shining_through_wall: 'Light-shining-through-wall experiment',
  laser_interferometer: 'Laser interferometer',
};

/** One readable phrase for what a detector is, or ''. */
function detectorPhrase(detector) {
  const wording = detector.technology || '';
  const classes = detector.technology_classes || [];
  const main = detector.technology_class || classes.find((c) => c !== 'other');
  if (main === 'xenon_tpc') {
    if (/two[- ]phase|dual[- ]phase/i.test(wording)) return 'Two-phase liquid-xenon detector';
    if (/\bgas/i.test(wording)) return 'Xenon gas detector';
  }
  if (DETECTOR_PHRASES[main]) return DETECTOR_PHRASES[main];
  // "Other" names nothing: a short description of its own does, else nothing is printed.
  return wording.length <= 60 ? wording : '';
}

async function renderDetector(id, timelineState) {
  const detector = ATLAS.detectors[id];
  if (!detector) return emptyNote('Unknown detector.');
  const text = await loader.getText();
  const t = text[id] || {};

  const frag = document.createDocumentFragment();
  const sections = panelSections(frag);
  frag.appendChild(h('h2', {}, detector.name));
  // The line under the name says, in one phrase, what kind of thing it is. The fuller wording
  // of its technology is read in the first section.
  const phrase = detectorPhrase(detector);
  const under = [phrase, detector.in_orbit ? 'In orbit' : ''].filter(Boolean).join(' · ');
  if (under) frag.appendChild(h('p', { class: 'panel-subtitle' }, under));
  frag.appendChild(experimentBadge(detector, timelineState));
  if (detector.in_orbit) frag.appendChild(orbitLine(detector));
  // ---- local map view hook (§4): the compact subtitle-area affordance
  const mapChip = await localMapChip(detector);
  if (mapChip) frag.appendChild(mapChip);
  // The detector line-up (js/views/detector-scale.js) draws this detector at true scale.
  if (id === ICECUBE.id || lineupEntry(detector)) {
    frag.appendChild(h('p', { class: 'beam-section-links' }, [
      'See its size at true scale: ', linkTo({ type: 'view', slug: SCALE_VIEW_NAME }, SCALE_WORKING_TITLE),
    ]));
  }

  const detectorSummary = summaryParagraph(detector, t);
  sections.add('Overview', [
    detectorSummary,
    keyValueList([['Technology', detector.technology && detector.technology !== phrase ? detector.technology : null], ['Aliases', (detector.aliases || []).join(', ')]]),
  ], { missing: [!detectorSummary && 'Plain-language summary'] });

  const specRows = Object.entries(detector.specs || {}).map(([k, v]) => [(v && v.label) ? v.label[0].toUpperCase() + v.label.slice(1) : specLabel(k), quantityText(v)]);
  sections.add('Specifications', keyValueList(specRows));

  const placements = detector.placements || [];
  // Something in orbit has no site to be placed at: no section, and nothing "missing".
  if (!detector.in_orbit) sections.add('Placements', placements.length
    ? h('ul', { class: 'entity-list' }, placements.map((p) => {
      const site = ATLAS.sites[p.site_id];
      return h('li', { class: 'entity-link-with-meta' }, [
        site ? linkTo(idRoute(site.id), site.name) : document.createTextNode(p.site_id),
        p.role ? ` — ${titleCase(p.role)}` : '',
        (p.start || p.end) ? ` (${fmtInterval(p.start, p.end)})` : '',
      ]);
    }))
    : null, { lists: 'placements' });

  const experimentsHere = (detector.experiment_ids || []).map((eid) => ATLAS.experiments[eid]).filter(Boolean);
  sections.add('Experiments', recordLinks(experimentsHere), { lists: 'experiments' });

  const parent = detector.parent_detector_id && ATLAS.detectors[detector.parent_detector_id];
  const children = Object.values(ATLAS.detectors || {}).filter((d) => d.parent_detector_id === id);
  sections.groups('Parent and child detectors', [
    ['Parent', parent ? h('p', {}, linkTo(idRoute(parent.id), parent.name)) : null, 'Parent detector'],
    ['Child detectors', recordLinks(children)],
  ]);

  const subsystems = (detector.subsystems || []).map(subsystemNode).filter(Boolean);
  sections.add('Subsystems', subsystems.length ? h('ul', { class: 'entity-list' }, subsystems) : null, { lists: 'subsystems' });

  const documents = await documentsFor(id, detector);
  sections.add('Documents', documentLinks(documents));

  // ---- local map view hook (§4)
  const mapSection = await localMapLinks(detector);
  if (mapSection) frag.appendChild(mapSection);

  sections.add('Official links', officialLinks(detector));
  sections.note();
  frag.appendChild(sourcesDisclosure(id, detector));
  const focusSite = placements.map((p) => p.site_id).find(Boolean);
  if (focusSite) CALLBACKS.focusGlobe(focusSite);
  return frag;
}

// --------------------------------------------------------------- accelerator
async function renderAccelerator(id, timelineState) {
  const accelerator = ATLAS.accelerators[id];
  if (!accelerator) return emptyNote('Unknown accelerator.');
  const text = await loader.getText();
  const t = text[id] || {};

  const frag = document.createDocumentFragment();
  const sections = panelSections(frag);
  frag.appendChild(h('h2', {}, accelerator.name));
  frag.appendChild(h('p', { class: 'panel-subtitle' }, kindLabel(accelerator.kind)));
  frag.appendChild(experimentBadge(accelerator, timelineState));
  // ---- local map view hook (§4): the compact subtitle-area affordance
  const mapChip = await localMapChip(accelerator);
  if (mapChip) frag.appendChild(mapChip);
  const frontierLink = frontierCta(accelerator);
  if (frontierLink) frag.appendChild(frontierLink);

  const acceleratorSummary = summaryParagraph(accelerator, t);
  sections.add('Overview', [
    acceleratorSummary,
    keyValueList([
      ['Aliases', (accelerator.aliases || []).join(', ')],
      ['Collider', accelerator.is_collider ? 'Yes' : 'No'],
      ['Particles', (accelerator.particles || []).join(', ')],
    ]),
  ], { missing: [!acceleratorSummary && 'Plain-language summary'] });

  const specRows = Object.entries(accelerator.specs || {}).map(([k, v]) => [specLabel(k), quantityText(v)]);
  sections.add('Specifications', keyValueList(specRows));

  const facility = accelerator.facility_id && ATLAS.facilities[accelerator.facility_id];
  const site = accelerator.site_id && ATLAS.sites[accelerator.site_id];
  sections.add('Facility and site', [
    facility ? h('p', { class: 'entity-link-with-meta' }, ['Facility: ', linkTo(idRoute(facility.id), facility.name)]) : null,
    site ? h('p', { class: 'entity-link-with-meta' }, ['Site: ', linkTo(idRoute(site.id), site.name)]) : null,
  ], { missing: [!facility && 'Facility', !site && 'Site'] });

  const feeds = (accelerator.feeds_accelerator_ids || []).map((aid) => ATLAS.accelerators[aid]).filter(Boolean);
  // `fed_by_accelerator_ids` is a generated-tree-only derived field (never
  // present, not even empty, on the fixtures' accelerator records).
  const fedBy = (accelerator.fed_by_accelerator_ids || []).map((aid) => ATLAS.accelerators[aid]).filter(Boolean);
  sections.groups('Accelerator chain', [
    ['Feeds', recordLinks(feeds), 'Accelerators it feeds'],
    ['Fed by', recordLinks(fedBy), 'Accelerators feeding it'],
  ], { lists: 'chain' });

  const beamlinesHere = (accelerator.beamline_ids || []).map((bid) => ATLAS.beamlines[bid]).filter(Boolean);
  sections.add('Beamlines', recordLinks(beamlinesHere), { lists: 'beamlines' });

  const servedExperiments = (accelerator.serves_experiment_ids || []).map((eid) => ATLAS.experiments[eid]).filter(Boolean);
  sections.add('Experiments served', recordLinks(servedExperiments), { lists: 'experiments' });

  // `intervals` is absent on the fixtures' accelerator/beamline records (only
  // the generated tree's build derives it) — state_segments still drives the
  // status badge above either way, so this only ever loses the fixtures'
  // human-readable timeline, not their status.
  const intervals = accelerator.intervals || [];
  sections.add('Timeline', intervals.length
    ? h('ul', { class: 'entity-list' }, byStart(intervals).map((iv) => h('li', {}, stageLine(iv))))
    : null, { lists: 'timeline' });

  const documents = await documentsFor(id, accelerator);
  sections.add('Documents', documentLinks(documents), { lists: 'documents' });

  // ---- local map view hook (§4)
  const mapSection = await localMapLinks(accelerator);
  if (mapSection) frag.appendChild(mapSection);

  sections.add('Official links', officialLinks(accelerator));
  sections.note();
  frag.appendChild(sourcesDisclosure(id, accelerator));
  if (accelerator.site_id) CALLBACKS.focusGlobe(accelerator.site_id);
  return frag;
}

// ------------------------------------------------------------------ beamline
async function renderBeamline(id, timelineState) {
  const beamline = ATLAS.beamlines[id];
  if (!beamline) return emptyNote('Unknown beamline.');
  const text = await loader.getText();
  const t = text[id] || {};

  const frag = document.createDocumentFragment();
  const sections = panelSections(frag);
  frag.appendChild(h('h2', {}, beamline.name));
  frag.appendChild(experimentBadge(beamline, timelineState));
  // ---- local map view hook (§4): the compact subtitle-area affordance
  const mapChip = await localMapChip(beamline);
  if (mapChip) frag.appendChild(mapChip);
  const beamlineRows = rowsForBeamline(ATLAS, beamline);
  if (beamlineRows.length) frag.appendChild(beamSectionCta(beamlineRows));

  const beamlineSummary = summaryParagraph(beamline, t);
  const primaryBeam = beamline.primary_beam || {};
  const primaryBeamText = [primaryBeam.particle, primaryBeam.energy ? quantityText(primaryBeam.energy) : null]
    .filter(Boolean).join(' · ');
  sections.add('Overview', [
    beamlineSummary,
    keyValueList([
      ['Aliases', (beamline.aliases || []).join(', ')],
      ['Primary beam', primaryBeamText],
      ['Secondary beam', beamline.secondary_beam],
      ['Target', beamline.target],
      ['Direction', beamline.direction],
    ]),
  ], { missing: [!beamlineSummary && 'Plain-language summary'] });

  const specRows = Object.entries(beamline.specs || {}).map(([k, v]) => [specLabel(k), quantityText(v)]);
  sections.add('Specifications', keyValueList(specRows));

  const facility = beamline.facility_id && ATLAS.facilities[beamline.facility_id];
  const accelerator = beamline.accelerator_id && ATLAS.accelerators[beamline.accelerator_id];
  sections.add('Facility and accelerator', [
    facility ? h('p', { class: 'entity-link-with-meta' }, ['Facility: ', linkTo(idRoute(facility.id), facility.name)]) : null,
    accelerator ? h('p', { class: 'entity-link-with-meta' }, ['Accelerator: ', linkTo(idRoute(accelerator.id), accelerator.name)]) : null,
  ], { missing: [!facility && 'Facility', !accelerator && 'Accelerator'] });

  function siteItems(siteIds) {
    return siteIds.length ? h('ul', { class: 'entity-list' }, siteIds.map((sid) => {
      const site = ATLAS.sites[sid];
      return h('li', {}, site ? linkTo(idRoute(site.id), site.name) : document.createTextNode(sid));
    })) : null;
  }
  const baselines = beamline.baselines || [];
  sections.groups('Near and far detector sites', [
    ['Near', siteItems(beamline.near_detector_site_ids || []), 'Near detector sites'],
    ['Far', siteItems(beamline.far_detector_site_ids || []), 'Far detector sites'],
    ['Baselines', baselines.length ? h('ul', { class: 'entity-list' }, baselines.map((b) => {
      const from = ATLAS.sites[b.from_site_id];
      const to = ATLAS.sites[b.to_site_id];
      const distance = b.distance ? quantityText(b.distance) : '';
      return h('li', {}, `${from ? from.name : b.from_site_id} → ${to ? to.name : b.to_site_id}${distance ? `: ${distance}` : ''}`);
    })) : null],
  ], { optional: ['Baselines'] });

  const beamlineExperiments = (beamline.experiment_ids || []).map((eid) => ATLAS.experiments[eid]).filter(Boolean);
  sections.add('Experiments', recordLinks(beamlineExperiments), { lists: 'experiments' });

  const intervals = beamline.intervals || [];
  sections.add('Timeline', intervals.length
    ? h('ul', { class: 'entity-list' }, byStart(intervals).map((iv) => h('li', {}, stageLine(iv))))
    : null);

  const documents = await documentsFor(id, beamline);
  sections.add('Documents', documentLinks(documents));

  // ---- local map view hook (§4)
  const mapSection = await localMapLinks(beamline);
  if (mapSection) frag.appendChild(mapSection);

  sections.note();
  frag.appendChild(sourcesDisclosure(id, beamline));
  const focusSite = (beamline.near_detector_site_ids || [])[0] || (beamline.far_detector_site_ids || [])[0];
  if (focusSite) CALLBACKS.focusGlobe(focusSite);
  return frag;
}

const RENDERERS = {
  facility: renderFacility,
  experiment: renderExperiment,
  collaboration: renderCollaboration,
  institution: renderInstitution,
  topic: renderTopic,
  result: renderResult,
  document: renderDocument,
  site: renderSite,
  detector: renderDetector,
  accelerator: renderAccelerator,
  beamline: renderBeamline,
};

// `timelineState` is `{ year }` or `{ range: [lo, hi] }`, the same shape
// app.js already tracks from the URL/slider — passed through so the
// facility/experiment/collaboration badges (the only ones with a lifecycle)
// can read the entity's state *at that selection* instead of its frozen
// build-time status. app.js re-invokes render() on every timeline change
// (it is itself a state.navigate() subscriber), so this also re-renders the
// whole panel whenever the year or range moves.
// ---- a record's head, in reading order (docs/HEP_ATLAS_UX_PLAN.md) ------------
// Every renderer builds its head the same way: the name, a line on what kind of thing it
// is, its status, then whatever it links to (a local map, a chart, the beam through the
// Earth, compare, print), then its sections, the first of which holds the summary. A
// newcomer met five controls before the sentence that says what the thing is. This puts
// the same nodes in reading order: the name; kind and status on one line; the summary;
// who runs it and where; then the links together under "Explore"; then the sections.
// Nothing is added or dropped.
const EXPLORE_SELECTOR = [
  '.local-map-header', '.local-map-chip-row', '.beam-section-links', '.beam-section-cta',
  '.chart-cta', '.view-cta', '.compare-control', '.panel-actions',
].join(', ');
const CONTEXT_SELECTOR = '.collab-line';

function arrangePanel(container) {
  const heading = [...container.children].find((el) => el.tagName === 'H2');
  if (!heading) return;
  const meta = h('div', { class: 'panel-meta' });
  for (let next = heading.nextElementSibling; next
    && (next.matches('p.panel-subtitle:not(.local-map-chip-row)') || next.matches('.status-badge'));) {
    const node = next;
    next = next.nextElementSibling;
    meta.appendChild(node);
  }
  if (meta.childElementCount) heading.after(meta);
  let after = meta.childElementCount ? meta : heading;
  // A qualification of the status belongs with the badge, before the introduction.
  const followUp = container.querySelector(':scope > .status-follow-up, :scope > .status-context');
  if (followUp) { after.after(followUp); after = followUp; }

  // The summary: the panel's own, or the one that opens its first section.
  const firstSection = container.querySelector(':scope > details.panel-section');
  // (A topic's lede is its plain question.)
  const lede = container.querySelector(':scope > [data-summary], :scope > .plain-question')
    || (firstSection && firstSection.querySelector(':scope > .panel-section-body > [data-summary]'));
  if (lede) {
    const fromSection = lede.closest('details.panel-section');
    if (lede.hasAttribute('data-summary')) lede.classList.add('panel-lede');
    after.after(lede);
    after = lede;
    if (fromSection) {
      const body = fromSection.querySelector(':scope > .panel-section-body');
      const title = fromSection.querySelector(':scope > summary');
      if (body && !body.children.length) fromSection.remove();
      else if (title && /^(Overview|Summary)$/.test(title.textContent.trim())) title.textContent = 'At a glance';
    }
  }
  // Where a result was found, and what was, stay with the sentence that says it.
  while (after.nextElementSibling && after.nextElementSibling.matches('.result-where, .result-companions, .result-found')) after = after.nextElementSibling;
  for (const line of [...container.children].filter((el) => el.matches(CONTEXT_SELECTOR))) {
    after.after(line);
    after = line;
  }
  const actions = [...container.children].filter((el) => el.matches(EXPLORE_SELECTOR));
  if (actions.length) {
    const row = h('div', { class: 'panel-explore' }, [h('p', { class: 'panel-explore-title' }, 'Explore'), ...actions]);
    after.after(row);
  }
}

// ---- the record card (record-card.js, loaded the first time a record is opened) ----
const CARD_TABLES = {
  facility: 'facilities', experiment: 'experiments', collaboration: 'collaborations', site: 'sites',
  detector: 'detectors', accelerator: 'accelerators', beamline: 'beamlines', topic: 'topics',
};

/** Fetches what a record's card needs and returns a function that draws it into the drawn
 * panel, or null. A card fault is logged and the record is shown without it. */
async function prepareCard(type, id, timelineState) {
  try {
    const [{ recordCard, activeLine }, results, documents, institutions, membership] = await Promise.all([
      import('./record-card.js'), loader.getResults(), loader.getDocuments(),
      type === 'institution' ? loader.getInstitutions() : null,
      type === 'collaboration' ? loader.getMembership(id) : null,
    ]);
    const record = CARD_TABLES[type] ? ATLAS[CARD_TABLES[type]][id]
      : type === 'result' ? results.byId.get(id)
        : type === 'document' ? documents.byId.get(id)
          : institutions && institutions[id];
    if (!record) return null;
    const find = (x) => INDEX.get(x);
    let life = null;
    let status = null;
    if (type === 'result' || type === 'document') {
      const owner = [...(record.experiment_ids || []), ...(record.owner_ids || [])].map(find)
        .find((r) => r && (r.state_segments || []).length);
      if (owner) life = { record: owner, date: record.date };
      status = type === 'document' ? 'Published'
        : { announcement: 'Announced', preprint: 'Preprint', publication: 'Published' }[record.date_kind];
    } else if (type === 'topic') {
      const family = topicFamily(ATLAS, id);
      life = { rows: Object.values(ATLAS.experiments).filter((e) => (e.topic_ids || []).some((t) => family.has(t))), noun: 'Experiments' };
    } else if (type === 'institution') {
      life = { rows: (record.collaboration_ids || []).map(find).filter(Boolean), noun: 'Collaborations' };
    }
    if (life && life.rows) status = activeLine(life.rows, timelineState, life.noun);
    return (panel) => {
      try {
        const sectionsOf = (name) => [...panel.querySelectorAll(`details.panel-section[data-lists~="${name}"]`)];
        const card = recordCard(type, id, record, {
          atlas: ATLAS, results: results.list, documents: documents.list, institutions, membership, timelineState, life,
          recordOf: (x) => find(x) || record,
          opener: {
            has: (name) => sectionsOf(name).length > 0,
            open: (name) => {
              const all = sectionsOf(name);
              for (const details of all) details.open = true;
              const summary = all[0].querySelector(':scope > summary');
              summary.focus({ preventScroll: true });
              summary.scrollIntoView({ block: 'nearest' });
            },
          },
        });
        placeCard(panel, card, status);
      } catch (error) {
        console.error('record card', id, error);
      }
    };
  } catch (error) {
    console.error('record card', id, error);
    return null;
  }
}

// ---- entry links: walk in, ride down, ride the beam (entry-links.js, loaded with the first record) ----
async function prepareEntryLinks(type, id) {
  try {
    const { entryLinks } = await import('./entry-links.js');
    const links = await entryLinks(ATLAS, loader, type, id);
    if (!links.length) return null;
    return (panel) => {
      let explore = panel.querySelector(':scope > .panel-explore');
      if (!explore) {
        explore = h('div', { class: 'panel-explore' }, [h('p', { class: 'panel-explore-title' }, 'Explore')]);
        (panel.querySelector(':scope > .panel-lede') || panel.querySelector(':scope > h2')).after(explore);
      }
      const cta = viewCta(links, type === 'site' ? 'Go there' : 'See it for yourself');
      cta.classList.add('entry-links');
      explore.querySelector(':scope > .panel-explore-title').after(cta);
    };
  } catch (error) {
    console.error('entry links', id, error);
    return null;
  }
}

/** Name; kind and status; the card; the sentence. A topic's question comes right after its name. */
function placeCard(panel, card, status) {
  const child = (selector) => panel.querySelector(`:scope > ${selector}`);
  let meta = child('.panel-meta');
  const question = child('.plain-question');
  if (status) {
    if (!meta) {
      meta = h('div', { class: 'panel-meta' });
      (question || child('h2')).after(meta);
    }
    meta.appendChild(h('p', { class: 'card-status' }, status));
  }
  const lede = child('.panel-lede');
  if (question) (meta || question).after(card);
  else if (lede) lede.before(card);
  else (child('.status-follow-up, .status-context') || meta || child('h2')).after(card);
}

export async function render(route, timelineState = { year: new Date().getFullYear() }, { focus = true } = {}) {
  // Two renders can overlap (Next pressed twice in a tour, a fast pair of clicks): only the
  // latest one may write the panel, so a slow earlier record never lands on top of a later
  // one, or reopens a panel that has since been closed.
  const ticket = ++renderTicket;
  if (!route) {
    container.innerHTML = '';
    container.classList.add('hidden');
    lastRenderedId = null;
    placeTopicFigure(container, null); // physics plots: nothing left drawing in a closed panel
    // Return keyboard focus to whatever opened this panel — otherwise
    // closing it (the close button or Escape) drops focus to <body> and a
    // keyboard user loses their place entirely.
    if (openerElement && document.body.contains(openerElement)) {
      openerElement.focus({ preventScroll: true });
    }
    openerElement = null;
    return;
  }
  const id = `${route.type}:${route.slug}`;
  if (id !== lastRenderedId) {
    openerElement = document.activeElement;
    lastRenderedId = id;
  }
  const renderer = RENDERERS[route.type];
  container.classList.remove('hidden');
  // The same record drawn again (the timeline moved) keeps the sections the reader opened.
  const opened = container.dataset.record === id
    ? [...container.querySelectorAll('details.panel-section[open][data-title]')].map((d) => d.dataset.title) : [];
  delete container.dataset.record;
  container.setAttribute('aria-busy', 'true');
  container.innerHTML = '<p class="loading-note">Loading…</p>';
  if (!renderer) {
    container.innerHTML = '';
    container.appendChild(emptyNote(`Unknown entity type: ${route.type}`));
    container.removeAttribute('aria-busy');
    return;
  }
  try {
    // The record's own summary, numbers and links are not in atlas.json (loader.js, getDetails):
    // nothing here is drawn without them. text.json, which almost every record reads next, sets
    // off beside them; if it fails, the renderer that awaits it says so.
    if (INDEX.has(id)) loader.getText().catch(() => {});
    await loader.getDetails();
    if (ticket !== renderTicket) return;
    const [frag, addCard, addEntries] = await Promise.all([renderer(id, timelineState), prepareCard(route.type, id, timelineState),
      prepareEntryLinks(route.type, id)]); // entry links
    if (ticket !== renderTicket) return;
    container.innerHTML = '';
    if (ownCloseButton) {
      const closeBtn = h('button', {
        type: 'button', class: 'close-btn', id: 'close-detail', 'aria-label': 'Close panel',
      }, '×');
      closeBtn.addEventListener('click', () => CALLBACKS.navigate({ entity: null }));
      container.appendChild(closeBtn);
    }
    container.appendChild(frag);
    arrangePanel(container);
    if (addCard) addCard(container);
    // Physics plots: the figure goes under the card (only now, so a stale render makes none).
    placeTopicFigure(container, route.type === 'topic' ? id : null, timelineState, CALLBACKS.navigate);
    if (addEntries) addEntries(container); // entry links: first inside Explore
    container.dataset.record = id;
    for (const details of container.querySelectorAll('details.panel-section[data-title]')) {
      if (opened.includes(details.dataset.title)) details.open = true;
    }
    // The summary toggle and the glossary terms; the glossary loads on its own, so the
    // panel is already readable (and focused) while it arrives.
    decorateSummaries(container);
    const heading = container.querySelector('h2');
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      // A guided tour keeps focus in its own card (`focus: false`): its Next button stays
      // where the reader's keyboard is while the record changes beside it.
      // Nor while a header menu is open: a late record must not close it.
      if (focus && !headerPopupOpen()) heading.focus({ preventScroll: true });
    }
    if (route.type === 'collaboration') setCollaborationContext(id);
  } catch (error) {
    if (ticket !== renderTicket) return;
    container.innerHTML = '';
    container.appendChild(emptyNote(`Could not load this entity: ${error.message}`));
  }
  container.removeAttribute('aria-busy');
}
