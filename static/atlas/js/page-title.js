// page-title.js — the browser tab's title, for every page of the Atlas.
//
// It is the title the server wrote into the page's HTML (hepgraph/atlas/pages.py), kept in
// step as the reader moves about without loading a page. tests/test_atlas_pages.py compares
// the two for every record. A tour writes its own, with the step (js/tours.js).

import { hasTex, readableText } from './tex.js';
import { getView, parseViewSlug } from './views/registry.js';
import { plotPageTitle } from './views/plot-rows.js';

const SITE = 'HEP Atlas';
const HOME = 'HEP Atlas · Explore facilities, experiments and results';
const MISSING = 'Page not found';
const LISTS = { results: 'Results', topic: 'Topics', docs: 'Documents', tours: 'Guided tours' };

const TABLES = {
  facility: 'facilities', experiment: 'experiments', collaboration: 'collaborations', topic: 'topics',
  site: 'sites', detector: 'detectors', accelerator: 'accelerators', beamline: 'beamlines',
};
/** Records whose title carries the acronym they are known by. */
const ACRONYM_TYPES = new Set(['facility', 'experiment', 'collaboration', 'site', 'detector', 'accelerator', 'beamline']);
const LAZY = { result: 'getResults', document: 'getDocuments', institution: 'getInstitutions' };

/** The first alias that is an acronym of the name, for a name that does not already show it. */
export function acronymOf(record) {
  const name = record.name || '';
  if ((name.match(/[A-Za-zÀ-ž]+/g) || []).length < 3) return null;
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return (record.aliases || []).find((alias) => {
    if (!/^[A-Z][A-Z0-9-]{1,11}$/.test(alias) || name.toLowerCase().includes(alias.toLowerCase())) return false;
    let at = 0;
    for (const char of alias.replace(/-/g, '')) { // every letter of the acronym, in order, in the name
      at = letters.indexOf(char, at) + 1;
      if (!at) return false;
    }
    return true;
  }) || null;
}

export function recordTitle(type, record) {
  const raw = record.name || record.title || record.id || '';
  const name = (hasTex(raw) ? readableText(raw) : raw).replace(/\s+/g, ' ').trim();
  const short = ACRONYM_TYPES.has(type) ? acronymOf(record) : null;
  return short ? `${name} (${short})` : name;
}

function viewTitle(slug, atlas) {
  const { name, arg } = parseViewSlug(slug);
  const view = getView(name);
  if (!view) return null;
  if (name === 'energy-frontier' && arg.startsWith('collision')) return 'Collision energies';
  if (name === 'plot') return plotPageTitle(arg) || view.title;
  const about = name === 'beam-section' ? (atlas.beamlines || {})[`beamline:${arg.split('~')[0]}`]
    : name === 'results-story' && arg ? (atlas.topics || {})[`topic:${arg}`] : null;
  return about ? `${view.title}: ${about.name}` : view.title;
}

/** The title of what `state` shows, or null for a tour (which writes its own). */
export async function pageTitle({ entity, mode }, { atlas, loader }) {
  if (!entity) return LISTS[mode] ? `${LISTS[mode]} · ${SITE}` : HOME;
  const { type, slug } = entity;
  if (type === 'tour') return null;
  let title = MISSING;
  const { name, arg } = type === 'view' ? parseViewSlug(slug) : {};
  const named = type === 'view' && getView(name)?.pageTitle;
  if (named) title = await named(arg, atlas, loader) || MISSING;
  else if (type === 'view') title = viewTitle(slug, atlas) || MISSING;
  else if (type === 'map') {
    const facility = atlas.facilities[`facility:${slug}`];
    title = facility ? `Map of ${recordTitle('facility', facility)}` : MISSING;
  } else {
    const id = `${type}:${slug}`;
    const table = TABLES[type] ? atlas[TABLES[type]] : await loader[LAZY[type]]().catch(() => null);
    if (!table) return HOME; // the list did not load: the panel says so
    const record = (table.byId instanceof Map ? table.byId.get(id) : (table.byId || table)[id]);
    title = record ? recordTitle(type, record) : MISSING;
  }
  return `${title} · ${SITE}`;
}

let latest = 0;

/** Set the tab's title for `state`. A slow bundle never overwrites a newer page's title. */
export async function syncPageTitle(state, context) {
  const mine = (latest += 1);
  const title = await pageTitle(state, context);
  if (title && mine === latest) document.title = title;
}
