// loader.js — fetches HEP Atlas bundles lazily and normalizes the handful of
// shapes that differ between the shipped fixtures and the bundle contract in
// docs/HEP_ATLAS_BUNDLES.md (edges as [from,type,to] triples, results/documents
// wrapped in {order, results|documents}, sources split into {sources, cited_by}).
// `?data=fixtures` forces the fixtures/ tree. Otherwise generated/ is tried
// first. If generated/manifest.json is missing: on a dev host (localhost /
// 127.0.0.1) we fall back to fixtures/ with a visible notice, same as always;
// on any other host — a real deployment — falling back would silently show
// development fixture data in place of the real atlas, so resolveBase()
// instead reports an error and app.js shows the existing accessible error
// state (docs/atlas-worklog/REVIEW_performance.md P1-4) rather than a
// fixture banner. See `--browser-results`-driven test in browser_atlas.cjs
// ("A non-localhost host with no generated bundle...").

const cache = new Map();
let BASE = null;
let FALLBACK_NOTICE = null;
let LOAD_ERROR = null;

// Absolute (not page-relative) so this works whether the page was reached
// as /atlas or /atlas/ — the handler serves both, but relative URLs would
// resolve differently for each.
const ROOT = '/atlas/';

function paramsBase() {
  const params = new URLSearchParams(window.location.search);
  return params.get('data') === 'fixtures' ? `${ROOT}fixtures/` : null;
}

async function probe(base) {
  try {
    // Not `no-store`: the server sends a strong ETag plus
    // `Cache-Control: public, max-age=0, must-revalidate` on every atlas
    // asset (see hepgraph/server.py's respond_atlas), so the default cache
    // mode already revalidates with the server on every request via
    // If-None-Match — manifest.json is never served stale, it just avoids
    // re-downloading identical bytes when nothing changed.
    const response = await fetch(`${base}manifest.json`);
    if (!response.ok) return false;
    // Kept for getManifest(), so the manifest travels once; a body that is not JSON
    // counts as a failed probe.
    cache.set(`${base}manifest.json`, Promise.resolve(await response.json()));
    return true;
  } catch (error) {
    return false;
  }
}

// A dev host is one where showing fixtures in place of missing real data is
// a convenience, not a misrepresentation: a developer running the server
// locally knows the generated tree may not exist yet. Anywhere else (a
// staging or production hostname), the same silent fallback would masquerade
// development data as the real atlas, so it is not offered there.
function isDevHost() {
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '';
}

async function resolveBase() {
  const forced = paramsBase();
  if (forced) return { base: forced, notice: null, error: null };
  if (await probe(`${ROOT}generated/`)) return { base: `${ROOT}generated/`, notice: null, error: null };
  if (isDevHost()) {
    return {
      base: `${ROOT}fixtures/`,
      notice: 'generated/manifest.json is not available yet — showing development fixture data instead.',
      error: null,
    };
  }
  return {
    base: null,
    notice: null,
    error: 'The atlas data bundle is missing from this deployment.',
  };
}

async function fetchJSON(relativePath) {
  const key = `${BASE}${relativePath}`;
  if (cache.has(key)) return cache.get(key);
  // Default cache mode, not `no-store`: every bundle is served with a
  // strong ETag and `max-age=0, must-revalidate`, so the browser always
  // asks the server whether its cached copy is still good and only pays
  // for the bytes again when the content actually changed (a 304 otherwise).
  const promise = fetch(key).then((response) => {
    if (!response.ok) {
      throw new Error(`HEP Atlas: failed to load ${key} (${response.status})`);
    }
    return response.json();
  });
  cache.set(key, promise);
  try {
    return await promise;
  } catch (error) {
    cache.delete(key);
    throw error;
  }
}

/** Initialize the loader: pick the base path. Must run before any get*().
 *
 * When `error` is set, `base` is null and no get*() call should be made —
 * the caller must show the error state instead (see app.js's main()).
 */
export async function init() {
  const resolved = await resolveBase();
  BASE = resolved.base;
  FALLBACK_NOTICE = resolved.notice;
  LOAD_ERROR = resolved.error;
  return { base: BASE, notice: FALLBACK_NOTICE, error: LOAD_ERROR };
}

export function base() {
  return BASE;
}

export function fallbackNotice() {
  return FALLBACK_NOTICE;
}

export function loadError() {
  return LOAD_ERROR;
}

export async function getManifest() {
  return fetchJSON('manifest.json');
}

/** Lift a site's coordinates to the top level.
 *
 * The generated bundle keeps them in a `coordinates` object, as the canonical
 * data files do; the fixtures flatten them. The globe wants one shape, and a
 * site whose latitude reads as undefined silently becomes a NaN position that
 * draws no marker at all, so this normalisation is load-bearing.
 */
function flattenSiteCoordinates(atlas) {
  for (const site of Object.values(atlas.sites || {})) {
    const coordinates = site.coordinates;
    if (site.lat == null && coordinates && coordinates.lat != null) {
      site.lat = coordinates.lat;
      site.lon = coordinates.lon;
      site.coord_kind = site.coord_kind || coordinates.kind;
      site.precision_m = site.precision_m ?? coordinates.precision_m;
    }
  }
  return atlas;
}

export async function getAtlas() {
  return flattenSiteCoordinates(await fetchJSON('atlas.json'));
}

/** Writes the fields of details.json back onto the records of `atlas`, in place: every holder of
 * a record (the index, the globe, a view) then has the whole of it. */
export function mergeDetails(atlas, details) {
  for (const table of Object.values(atlas)) {
    if (!table || typeof table !== 'object') continue;
    for (const [id, record] of Object.entries(table)) {
      if (Object.hasOwn(details, id)) Object.assign(record, details[id]);
    }
  }
  return atlas;
}

/** The parts of the records that the first screen does not read (`schema.DETAIL_FIELDS`: the plain
 * summary, specifications, technology, links and so on). atlas.json does not carry them; this
 * fetches them once and completes the records. What draws a record, a view or a local map waits
 * for it first: before then those fields are absent, which must not be read as "not recorded".
 * The fixtures keep the whole records in atlas.json, and there is nothing to fetch. */
let detailsMerged = null;
export function getDetails() {
  if (!detailsMerged) {
    detailsMerged = (async () => {
      if (!(await isBundleListed('details.json'))) return;
      const [atlas, details] = await Promise.all([getAtlas(), fetchJSON('details.json')]);
      mergeDetails(atlas, details);
    })();
    detailsMerged.catch(() => { detailsMerged = null; }); // the next reader asks again
  }
  return detailsMerged;
}

export async function getInstitutions() {
  const raw = await fetchJSON('institutions.json');
  return raw.institutions || raw;
}

export async function getText() {
  return fetchJSON('text.json');
}

/** The glossary (`glossary.json`: `{ terms: [...] }`), or `{ terms: [] }` when the build
 * wrote none (the fixtures have no glossary). It only decorates panels, so a bundle the
 * manifest lists that fails to load throws and the caller carries on without it. */
export async function getGlossary() {
  if (!(await isBundleListed('glossary.json'))) return { terms: [] };
  return fetchJSON('glossary.json');
}

export async function getProvenance() {
  return fetchJSON('provenance.json');
}

/** Returns { list: [record,...] (in canonical order), byId: Map }.
 *
 * The generated bundles are a flat map of id to record; the fixtures wrap the
 * same map under a named key alongside an explicit order. Reading only the
 * wrapped form left results and documents silently empty against real data.
 */
function orderedBundle(raw, key) {
  const table = raw[key]
    || Object.fromEntries(Object.entries(raw).filter(([id]) => id.includes(':')));
  const order = Array.isArray(raw.order) ? raw.order : Object.keys(table).sort();
  const list = order.filter((id) => table[id]).map((id) => table[id]);
  const byId = new Map(list.map((record) => [record.id, record]));
  return { list, byId };
}

let resultsCache = null;
export async function getResults() {
  if (resultsCache) return resultsCache;
  const raw = await fetchJSON('results.json');
  resultsCache = orderedBundle(raw, 'results');
  return resultsCache;
}

let documentsCache = null;
export async function getDocuments() {
  if (documentsCache) return documentsCache;
  const raw = await fetchJSON('documents.json');
  documentsCache = orderedBundle(raw, 'documents');
  return documentsCache;
}

/** The guided tours (A28): `{ list, byId }` in the authored order, or `null` when this
 * data build has no `tours.json` (the manifest does not list it: the fixtures). The
 * file is lazy: nothing asks for it until a tour, the Tours list or a topic panel is
 * opened. A listed file that fails to load throws; that is an error, not "no tours". */
let toursCache = null;
export async function getTours() {
  if (toursCache) return toursCache;
  if (!(await isBundleListed('tours.json'))) return null;
  const raw = await fetchJSON('tours.json');
  const table = raw.tours || {};
  const order = Array.isArray(raw.order) ? raw.order.filter((id) => table[id]) : Object.keys(table).sort();
  const list = order.map((id) => table[id]);
  toursCache = { list, byId: new Map(list.map((tour) => [tour.id, tour])) };
  return toursCache;
}

let sourcesCache = null;
export async function getSources() {
  if (sourcesCache) return sourcesCache;
  const raw = await fetchJSON('sources.json');
  const sources = raw.sources || raw;
  const citedBy = raw.cited_by || {};
  sourcesCache = { byId: sources, citedBy };
  return sourcesCache;
}

/** One local map's geometry bundle (`maps[id].bundle` in atlas.json, e.g.
 * `geometry/fermilab.json`). Panels read only its `entity_index` and each
 * feature's `representation` — to say truthfully how a map depicts an entity —
 * so this is the same cached request the map view itself makes later. */
export async function getGeometry(bundlePath) {
  return fetchJSON(bundlePath);
}

/** One exclusion plot's bundle (`limits/<plot>.json`, A29): its axes and every curve and
 * published minimum drawn on it. A plot the build did not write is an error with a message
 * a reader can act on, never an empty plot: a missing curve must not read as "no limits". */
export async function getLimits(plot) {
  const bundlePath = `limits/${plot}.json`;
  if (!(await isBundleListed(bundlePath))) {
    throw new Error(`the Atlas data has no exclusion plot called \u201c${plot}\u201d`);
  }
  return fetchJSON(bundlePath);
}

// ---- physics plots (A33) ------------------------------------------------
/** One plot's bundle (`plots/<plot>.json`) with the points of one panel. A plot with several
 * panels keeps each panel's points in a file of its own, fetched only when that panel is
 * asked for (`panelId`, else the default panel). A plot the build did not write is an
 * error marked `unknown`. */
export async function getPlot(slug, panelId = null) {
  const bundlePath = `plots/${slug}.json`;
  if (!/^[a-z0-9-]+$/.test(slug) || slug === 'index' || !(await isBundleListed(bundlePath))) {
    throw Object.assign(new Error(`The Atlas has no plot called \u201c${slug}\u201d.`), { unknown: true });
  }
  const bundle = await fetchJSON(bundlePath);
  const wanted = panelId || bundle.default_panel;
  const row = bundle.panels.find((panel) => panel.id === wanted);
  if (!row || !row.bundle) return bundle;
  const part = await fetchJSON(row.bundle);
  return { ...bundle, panels: bundle.panels.map((panel) => (panel === row ? part.panel : panel)), papers: part.papers };
}

/** Which plots there are and which records appear on them (`plots/index.json`); empty
 * when the data has none. */
export async function getPlotIndex() {
  if (!(await isBundleListed('plots/index.json'))) return { plots: [], experiments: {}, results: {} };
  return fetchJSON('plots/index.json');
}

export async function getSearchEntries() {
  const raw = await fetchJSON('search.json');
  const entries = Array.isArray(raw) ? raw : (raw.entries || []);
  return entries.map(([type, id, name, aliases, subtitle]) => ({
    type, id, name, aliases: aliases || [], subtitle: subtitle || '',
  }));
}

let graphCache = null;
export async function getGraph() {
  if (graphCache) return graphCache;
  const raw = await fetchJSON('graph.json');
  graphCache = (raw.edges || []).map((edge) => (
    Array.isArray(edge)
      ? { from: edge[0], type: edge[1], to: edge[2] }
      : edge
  ));
  return graphCache;
}

/** Returns `{ rows: [{entity_id, tier, researched}, ...] }`, one row per
 * experiment in the coverage registry (docs/HEP_ATLAS_COVERAGE.md).
 *
 * The generated bundle's `coverage.json` already carries exactly this: a
 * flat `rows` array scoped to the registry (one row per experiment,
 * `scripts/atlas_coverage_report.py`'s source of truth). The fixture bundle
 * predates that shape and instead carries an `entities` map keyed by id,
 * covering every entity type (facilities, sites, accelerators, ...) with
 * `tier`/`researched` attached to all of them, not just the registry —
 * this is a known fixture/generated drift (see the "Integration defects"
 * section of docs/HEP_ATLAS_VALIDATION.md). Filtering to `experiment:` keys
 * recovers the same registry rows from the fixture tree, so a page like
 * about.html that renders live coverage numbers reads one shape regardless
 * of which tree is loaded.
 */
export async function getCoverage() {
  const raw = await fetchJSON('coverage.json');
  if (Array.isArray(raw.rows)) return { rows: raw.rows };
  const entities = raw.entities || {};
  const rows = Object.entries(entities)
    .filter(([id]) => id.startsWith('experiment:'))
    .map(([entity_id, row]) => ({ entity_id, tier: row.tier, researched: row.researched }));
  return { rows };
}

/** Whether the build wrote the bundle at `relativePath`.
 *
 * manifest.json lists every bundle in the data tree, and some collaborations
 * have no membership roster, so asking the server for `memberships/<slug>.json`
 * unconditionally would be a 404 (and a console error) for those. The manifest is already loaded and cached;
 * a path it does not list does not exist. A manifest with no `bundles` table
 * cannot answer, and then the only honest move is to try the request.
 */
export async function isBundleListed(relativePath) {
  const manifest = await getManifest();
  const bundles = manifest && manifest.bundles;
  if (Array.isArray(bundles)) return bundles.includes(relativePath);
  if (bundles && typeof bundles === 'object') return Object.hasOwn(bundles, relativePath);
  return true;
}

/** The membership roster of a collaboration, or `null` when the build has none
 * for it (no roster curated yet). A listed roster that fails to load throws:
 * that is an error, not "no members". */
export async function getMembership(collaborationId) {
  const slug = collaborationId.split(':')[1];
  const bundlePath = `memberships/${slug}.json`;
  if (!(await isBundleListed(bundlePath))) return null;
  const roster = await fetchJSON(bundlePath);
  // Same nested-versus-flat coordinate split as the site records: an
  // institution whose latitude reads as undefined silently draws no dot, so
  // collaboration mode would come up empty against the generated bundles.
  for (const member of roster.members || []) {
    const coordinates = member.coordinates;
    if (member.lat == null && coordinates && coordinates.lat != null) {
      member.lat = coordinates.lat;
      member.lon = coordinates.lon;
    }
  }
  return roster;
}

/** relPath is the exact value of a membership row's `people_bundle` field.
 * `null` when the manifest does not list it (the row says people exist, the
 * build has not written their names). */
export async function getPeople(relPath) {
  if (!(await isBundleListed(relPath))) return null;
  return fetchJSON(relPath);
}

export async function getLandOutline() {
  const key = '/atlas/vendor/land-110m.json';
  if (cache.has(key)) return cache.get(key);
  const promise = fetch(key, { cache: 'force-cache' }).then((r) => r.json());
  cache.set(key, promise);
  return promise;
}

// ---- walk-in detector models (A32): lazy, one bundle per detector ------------
// ---- ride the beam (views/ride.js): the sourced constants it computes with.
export async function getRideFacts() {
  return fetchJSON('models/ride-facts.json');
}

/** `models/index.json`: `{ models: { slug: { name, template, level, size_text, … } } }`. */
export async function getModelIndex() {
  if (!(await isBundleListed('models/index.json'))) throw new Error('this Atlas data has no detector models');
  return fetchJSON('models/index.json');
}

/** One built model, `models/<slug>.json`. A detector with none is an error with a sentence
 * a reader can act on, never an empty model. */
export async function getModel(slug) {
  const bundlePath = `models/${slug}.json`;
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug) || [
    'index', 'shaft-ride', 'powers-of-ten', 'ride-facts', 'discovery-higgs', 'bend', 'decay-check',
    'supernova-1987a', 'one-second', 'error-budget', 'find-particle', 'set-limit', 'agree',
    'frontier', 'discovery-z', 'discovery-w', 'discovery-top', 'discovery-oscillation',
    'seminar-kits', 'baseline-map',
    'near-far',
    'z-peak',
    'half-life-to-mass',
    'muon-wiggle',
    'tritium-endpoint',
    'double-beta-reach',
    'recoils',
    'count-to-rate',
    'flavour-reach',
    'g-2-inputs',
    'cp-counts',
    'sterile-consistency',
    'neutron-edm',
    'time-of-flight',
    'solar-neutrinos-three',
    'combine',
    'cosmic-ray-count',
  ].includes(slug)
      || slug.startsWith('fire-') || !(await isBundleListed(bundlePath))) {
    throw new Error(`the Atlas has no model of a detector called \u201c${slug}\u201d`);
  }
  return fetchJSON(bundlePath);
}

/** What one detector records of a fired particle, `models/fire-<slug>.json`. */
export async function getFireResponse(slug) {
  const bundlePath = `models/fire-${slug}.json`;
  if (!(await isBundleListed(bundlePath))) throw new Error(`the Atlas has no particles to fire at \u201c${slug}\u201d`);
  return fetchJSON(bundlePath);
}

/** The shaft ride's sourced sea-level and Daya Bay points, `models/shaft-ride.json`. */
export async function getShaftRide() {
  if (!(await isBundleListed('models/shaft-ride.json'))) throw new Error('this Atlas data has no shaft ride points');
  return fetchJSON('models/shaft-ride.json');
}

// ---- the tritium endpoint (views/tritium-endpoint.js, A58): KATRIN's published figures
export async function getTritium() {
  if (!(await isBundleListed('models/tritium-endpoint.json'))) throw new Error('this Atlas data has no tritium endpoint figures');
  return fetchJSON('models/tritium-endpoint.json');
}

// ---- watch a discovery grow (views/discovery.js): the toy's inputs and the reported significances
export async function getDiscovery(key) {
  const path = `models/discovery-${key}.json`;
  if (!(await isBundleListed(path))) throw new Error('this Atlas data has no discovery figures');
  return fetchJSON(path);
}

// ---- bend a track (views/bend.js, A43): fields, radii, hit resolutions and published figures
export async function getBend() {
  if (!(await isBundleListed('models/bend.json'))) throw new Error('this Atlas data has no trackers to bend a track through');
  return fetchJSON('models/bend.json');
}

// ---- the decay checker (views/decay-check.js): particle masses, lifetimes and published decays
export async function getDecayFacts() {
  if (!(await isBundleListed('models/decay-check.json'))) throw new Error('this Atlas data has no particle figures');
  return fetchJSON('models/decay-check.json');
}

// ---- the 1987 supernova (views/supernova-1987a.js): the events and the sourced constants
export async function getSupernova() {
  if (!(await isBundleListed('models/supernova-1987a.json'))) throw new Error('this Atlas data has no supernova events');
  return fetchJSON('models/supernova-1987a.json');
}

// ---- one second at the LHC (views/one-second.js): the machine's and the triggers' numbers
export async function getOneSecond() {
  if (!(await isBundleListed('models/one-second.json'))) throw new Error('this Atlas data has no figures for the LHC\u2019s second');
  return fetchJSON('models/one-second.json');
}

// ---- what the plus-or-minus is made of (views/error-budget.js, A45) ------------
export async function getErrorBudget() {
  if (!(await isBundleListed('models/error-budget.json'))) throw new Error('this Atlas data has no error budgets');
  return fetchJSON('models/error-budget.json');
}

// ---- find a particle (views/find-particle.js): published masses and what the events file is
export async function getFindParticle() {
  if (!(await isBundleListed('models/find-particle.json'))) throw new Error('this Atlas data has no dimuon events');
  return fetchJSON('models/find-particle.json');
}

// ---- set a proton-lifetime limit (A40, views/set-limit.js): the searches' inputs and published limits
export async function getSetLimit() {
  if (!(await isBundleListed('models/set-limit.json'))) throw new Error('this Atlas data has no proton-decay search figures');
  return fetchJSON('models/set-limit.json');
}

// ---- do these measurements agree (A41, views/agree.js): the rules and the published combinations
export async function getAgree() {
  if (!(await isBundleListed('models/agree.json'))) throw new Error('this Atlas data has no combining rules');
  return fetchJSON('models/agree.json');
}

// ---- today's best and the next goals (views/frontier.js, A46)
export async function getFrontier() {
  if (!(await isBundleListed('models/frontier.json'))) throw new Error('this Atlas data has no list of goals');
  return fetchJSON('models/frontier.json');
}

// ---- the seminar kit (views/kit.js): the ready-made kits, lists of addresses
export async function getKits() {
  if (!(await isBundleListed('models/seminar-kits.json'))) return { kits: [] };
  return fetchJSON('models/seminar-kits.json');
}

// ---- where neutrino experiments sit (views/baseline.js): sourced distances and energies.
export async function getBaselineMap() {
  if (!(await isBundleListed('models/baseline-map.json'))) throw new Error('this Atlas data has no neutrino distances');
  return fetchJSON('models/baseline-map.json');
}

// ---- near and far (views/near-far.js, A57): Daya Bay's 2012 numbers for theta-13
export async function getNearFar() {
  if (!(await isBundleListed('models/near-far.json'))) throw new Error('this Atlas data has no near and far detector counts');
  return fetchJSON('models/near-far.json');
}

// ---- count the neutrino families (views/z-peak.js, A53): the Z peak's published figures
export async function getZPeak() {
  if (!(await isBundleListed('models/z-peak.json'))) throw new Error('this Atlas data has no Z peak to count from');
  return fetchJSON('models/z-peak.json');
}

// ---- half-life to neutrino mass (views/half-life-to-mass.js, A52): matrix elements and published cases
export async function getHalfLife() {
  if (!(await isBundleListed('models/half-life-to-mass.json'))) throw new Error('this Atlas data has no half-life figures');
  return fetchJSON('models/half-life-to-mass.json');
}

// ---- the muon g-2 storage ring (views/muon-wiggle.js, A54): fields, counts and published figures
export async function getWiggle() {
  if (!(await isBundleListed('models/muon-wiggle.json'))) throw new Error('this Atlas data has no muon storage ring figures');
  return fetchJSON('models/muon-wiggle.json');
}

// ---- how big and how clean (views/double-beta-reach.js, A51): constants, isotopes, published cases
export async function getDoubleBetaReach() {
  if (!(await isBundleListed('models/double-beta-reach.json'))) throw new Error('this Atlas data has no double-beta figures');
  return fetchJSON('models/double-beta-reach.json');
}

// ---- would a detector have seen it (views/recoils.js, A56): constants, controls and LZ's curve
export async function getRecoils() {
  if (!(await isBundleListed('models/recoils.json'))) throw new Error('this Atlas data has no dark-matter detector figures');
  return fetchJSON('models/recoils.json');
}

// ---- from events to a branching ratio (views/count-to-rate.js, A59): counts, sensitivities, papers
export async function getCountToRate() {
  if (!(await isBundleListed('models/count-to-rate.json'))) throw new Error('this Atlas data has no event counts to work from');
  return fetchJSON('models/count-to-rate.json');
}

// ---- three muon searches (views/flavour-reach.js, A60): constants, limits, aims, published scales
export async function getFlavourReach() {
  if (!(await isBundleListed('models/flavour-reach.json'))) throw new Error('this Atlas data has no muon searches to compare');
  return fetchJSON('models/flavour-reach.json');
}

// ---- muon g-2: choose the theory input (views/g-2-inputs.js, A55): every term and measurement
export async function getG2Inputs() {
  if (!(await isBundleListed('models/g-2-inputs.json'))) throw new Error('this Atlas data has no muon g-2 inputs');
  return fetchJSON('models/g-2-inputs.json');
}

// ---- CP violation or mass ordering (views/cp-counts.js, A61): what T2K and NOvA published
export async function getCpCounts() {
  if (!(await isBundleListed('models/cp-counts.json'))) throw new Error('this Atlas data has no T2K and NOvA event counts');
  return fetchJSON('models/cp-counts.json');
}

// ---- one sterile neutrino (views/sterile-consistency.js, A62): fits, p-values and formulae
export async function getSterile() {
  if (!(await isBundleListed('models/sterile-consistency.json'))) throw new Error('this Atlas data has no sterile-neutrino figures');
  return fetchJSON('models/sterile-consistency.json');
}

// ---- the neutron electric-dipole knobs (views/neutron-edm.js, A65): constants and published numbers
export async function getNeutronEdm() {
  if (!(await isBundleListed('models/neutron-edm.json'))) throw new Error('this Atlas data has no neutron electric-dipole figures');
  return fetchJSON('models/neutron-edm.json');
}

// ---- kaon or pion by timing (views/time-of-flight.js, A66): masses, lifetimes, timing layers
export async function getTimeOfFlight() {
  if (!(await isBundleListed('models/time-of-flight.json'))) throw new Error('this Atlas data has no timing figures');
  return fetchJSON('models/time-of-flight.json');
}

// ---- solar neutrinos from three reactions (views/solar-neutrinos-three.js, A67)
export async function getSolar() {
  if (!(await isBundleListed('models/solar-neutrinos-three.json'))) throw new Error('this Atlas data has no solar neutrino measurements');
  return fetchJSON('models/solar-neutrinos-three.json');
}

// ---- combine the W mass (A63, views/combine.js): the study's values, errors and correlations
export async function getCombine() {
  if (!(await isBundleListed('models/combine.json'))) throw new Error('this Atlas data has no W mass inputs to combine');
  return fetchJSON('models/combine.json');
}

// ---- how much ground for cosmic rays (views/cosmic-ray-count.js, A64): spectrum, exposure, arrays
export async function getCosmicRayCount() {
  if (!(await isBundleListed('models/cosmic-ray-count.json'))) throw new Error('this Atlas data has no cosmic-ray figures');
  return fetchJSON('models/cosmic-ray-count.json');
}

// ---- powers of ten (A34): the lengths views/powers.js zooms through ------------
export async function getScaleStops() {
  if (!(await isBundleListed('models/powers-of-ten.json'))) throw new Error('this Atlas data has no lengths to zoom through');
  return fetchJSON('models/powers-of-ten.json');
}
