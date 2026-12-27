// address.js — how a page of the Atlas is spelled in the address bar, and read back.
//
//   /atlas                                    the globe, or a list (`?m=results`)
//   /atlas/<type>/<slug>                      a record, a local map, a view or a tour
//   /atlas/view/energy-frontier/collision     a view keeps its own slashes
//
// Each record has an address of its own so that a shared link has its own title and
// preview, and a search engine has a page to list: the server fills those in from the path
// (hepgraph/atlas/pages.py), and never sees anything after a `#`.
//
// Until December 2026 the route was written after a hash (`/atlas#/experiment/dune`).
// Those links are in papers, course pages and mail, so they are read for good; state.js
// rewrites them to the form above when they are opened.
//
// Pure functions, no DOM: imported by state.js, every module that writes a link, and
// (through node) the tests.

export const ATLAS_ROOT = '/atlas';

/** The route types: `<type>` in the address. */
export const ROUTE_TYPES = new Set([
  'facility', 'experiment', 'collaboration', 'institution', 'topic', 'result', 'document',
  'site', 'detector', 'accelerator', 'beamline',
  // `map/<facility>`: a facility's local map (docs/HEP_ATLAS_GEOMETRY.md §4).
  'map',
  // `view/<name>/<arg>`: js/views/registry.js. The slug is `<name>/<arg>`, slash and all.
  'view',
  // `tour/<slug>`: js/tours.js. The step rides in `?step=<n>`, presenter mode in `?present=1`.
  // The step's own year, selection, map or view are not in the address: the tour supplies them.
  'tour',
]);

/** Settings of the visit rather than of the page: carried by every link inside the Atlas. */
export const VISIT_PARAMS = ['data', 'embed', 'theme'];

const spell = (slug) => encodeURI(String(slug)).replace(/[?#]/g, encodeURIComponent);

function unspell(text) {
  try { return decodeURIComponent(text); } catch (error) { return text; }
}

/** `/atlas/experiment/dune`, or `/atlas` for no route. */
export function routePath(route) {
  return route ? `${ATLAS_ROOT}/${route.type}/${spell(route.slug)}` : ATLAS_ROOT;
}

/** The visit's own settings in `search`, as URLSearchParams. */
export function visitParams(search = '') {
  const context = new URLSearchParams(search);
  const params = new URLSearchParams();
  for (const key of VISIT_PARAMS) if (context.has(key)) params.set(key, context.get(key));
  return params;
}

/** The href of a link to `route`: its address, the visit's settings and any `query` of its own. */
export function routeHref(route, query = null, search = typeof window === 'undefined' ? '' : window.location.search) {
  const params = visitParams(search);
  for (const [key, value] of Object.entries(query || {})) if (value !== null && value !== undefined) params.set(key, String(value));
  const text = params.toString();
  return `${routePath(route)}${text ? `?${text}` : ''}`;
}

function parseRoute(text) {
  const [type, ...rest] = text.replace(/\/+$/, '').split('/');
  const slug = rest.join('/');
  return ROUTE_TYPES.has(type) && slug ? { type, slug } : null;
}

/** The route after the hash of an old-style link (`#/experiment/dune`), or null. */
export function routeOfHash(hash) {
  return /^#\//.test(hash || '') ? parseRoute(hash.slice(2)) : null;
}

/** The route in the path, or null. */
export function routeOfPath(pathname) {
  const path = String(pathname || '');
  return path.startsWith(`${ATLAS_ROOT}/`) ? parseRoute(unspell(path.slice(ATLAS_ROOT.length + 1))) : null;
}

/** What an address opens. A hash route wins over the path: it is the newer of the two when
 * an old-style link is followed from a page that already has an address of its own. */
export function routeOf({ pathname, hash }) {
  return routeOfHash(hash) || routeOfPath(pathname);
}

/** Whether a click on a link is for the page to handle: not a new tab, a new window or a download. */
export function isPlainClick(event) {
  return !(event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
}
