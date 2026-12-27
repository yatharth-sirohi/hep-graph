// globe.js — Globe.gl wrapper. Facility/site/institution markers are real
// focusable DOM elements (htmlElementsData) holding inline SVG, per
// docs/HEP_ATLAS_GLOBE_LIBRARY.md's own recommendation: this keeps markers
// accessible and clickable without needing access to the bundled three.js
// classes (which globe.gl does not expose on window). Beam and institution
// arcs use the built-in arcsData canvas layer.
//
// Clustering and semantic zoom (docs/HEP_ATLAS_ARCHITECTURE.md "Clustering
// and filters"): the raw entity lists are rebuilt into DOM markers only on
// meaningful events (initial load, a zoom change, a timeline/filter change,
// entering or leaving collaboration mode) — never per animation frame — and
// nearby markers merge into a single focusable cluster marker whose size
// depends on the camera altitude, so a drag never has to reposition more
// DOM nodes than are actually going to be visible.

import {
  facilityShape, statusAtMonth, statusInRange, statusColor, timelineAbsenceReason, DIMMED_STATUSES, frameFor, CAMERA_FOV_DEG,
} from './model.js';
import * as filtersModule from './filters.js';
import { buildGlyph, cssToken, withAlpha } from './globeicons.js';

function reducedMotion() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function supportsWebGL2() {
  try {
    const canvas = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && canvas.getContext('webgl2'));
  } catch (error) {
    return false;
  }
}

// ---- clustering / LOD constants (docs/atlas-worklog/REVIEW_performance.md
// "Closure of P1-3") -------------------------------------------------------
// Arcs to a collaboration's institutions default OFF above this many
// *rendered* (post-filter, post-timeline) members — dragging with hundreds
// of always-on arcs was the reviewed worst case (P1-3). The existing
// "Show institution connections" toggle can still turn them back on.
export const INSTITUTION_ARC_THRESHOLD = 150;
// "do not show 5,000 labels simultaneously" (spec §70) — a hard ceiling on
// simultaneously visible marker labels, independent of how many markers are
// on screen. Applied to the captions actually on screen by declutterLabels,
// after overlap removal; cluster badges (which *are* the count), the selected
// marker and the hovered one always count toward it.
export const LABEL_BUDGET = 40;
// Below this altitude the camera is close enough that individual facility
// pins are unambiguous; at or above it, nearby facilities merge into one
// cluster marker (§17, §70 "far zoom: major facilities").
const FACILITY_CLUSTER_ALTITUDE = 0.6;
// Below this altitude, site/experiment-tier pins are shown at all (§70
// "medium zoom: experiments/sites"); at or above it only facility-tier
// markers (individual or clustered) are drawn.
const SITE_VISIBLE_ALTITUDE = 1.3;
// Below this altitude facilities and beams are named at rest. At or above it a name
// appears only for the marker that is hovered, keyboard-focused or selected (cluster
// numbers always show). It equals SITE_VISIBLE_ALTITUDE, so names arrive with the sites.
export const LABEL_ALTITUDE = SITE_VISIBLE_ALTITUDE;
// At or below this altitude, clustering is disabled outright — every
// facility/institution renders as its own marker, however close together.
// This is what makes cluster expansion *terminate*: whatever altitude an
// expansion's geometry math targets, it is clamped to no less than this, so
// repeated activation always converges here instead of asymptoting forever
// against a cluster radius floor no altitude can shrink below (see
// `facilityClusterRadiusDeg`'s own floor of 1°/`institutionClusterRadiusDeg`'s
// 0.4° — two points closer together than that in raw degrees can never be
// separated by the radius formula alone, only by disabling it).
const MIN_CLUSTER_ALTITUDE = 0.12;
// Camera altitude (globe radii) a selection flies to: roughly 30 degrees of
// latitude top to bottom — a country or a US state group is readable, and the
// site tier (below SITE_VISIBLE_ALTITUDE) is on. Selections whose markers are
// far apart (a long-baseline beam, a collaboration's hosts) get the wider one.
const FOCUS_ALTITUDE = 0.5;
const FOCUS_ALTITUDE_WIDE = 1.1;
const FOCUS_WIDE_SPREAD_DEG = 18;
const FOCUS_FLIGHT_MS = 1000;
// The range showView accepts: just above the surface to well clear of the globe.
const MIN_VIEW_ALTITUDE = 0.05;
const MAX_VIEW_ALTITUDE = 4;
// showView lowers a requested altitude on a stage too short to show the globe at least
// this big (radius, px).
const MIN_GLOBE_RADIUS_PX = 105;
// Throttles (ms). Camera moves fire per animation frame; rebuilding every DOM
// marker or re-measuring every label that often would cost more than the
// frame itself.
const REBUILD_THROTTLE_MS = 100;
const DECLUTTER_DELAY_MS = 120;
// A caption is dropped for a marker this close to the globe's edge (as a
// fraction of the angle to the horizon): foreshortened and sitting on the
// atmosphere glow, its name would only add noise. Beyond the horizon itself the
// marker is not drawn at all.
const LIMB_LABEL_FRACTION = 0.9;
const EDGE_CLEAR_PX = 24;
// Optional scenery loaded during initialization (see loadBorders, loadEarthTexture).
const BORDERS_URL = '/atlas/vendor/countries-borders-110m.json';
const BORDER_COLOR = 'rgba(176, 216, 204, 0.34)';
const COAST_COLOR = 'rgba(190, 228, 216, 0.62)';
// Just above the land polygons (polygonAltitude 0.006) so the lines never
// z-fight with the fill, and below every marker layer.
const BORDER_ALTITUDE = 0.0075;
// The shaded-relief Earth (static/atlas/vendor/README.md has its source and
// recipe). It replaces the flat land polygons once it has loaded; until then, or
// if it never does, the globe keeps its original look.
const EARTH_URL = '/atlas/vendor/earth-dark-4096.webp';
const BASE_LAND_COLOR = 'rgb(36,50,61)'; // atlas_earth_texture.py's land ramp, mid-way
const BASE_OCEAN_COLOR = '#0b1f2c'; // and its ocean ramp
const BASE_COAST_COLOR = 'rgba(150,188,184,0.42)';
const ATMOSPHERE_COLOR = '#2f9c96';
const ATMOSPHERE_ALTITUDE = 0.09;

// ---- facility glyph size -----------------------------------------------------
// A facility's marker grows with how many experiments it hosts (square root, so
// the area follows the count), clamped so CERN and Fermilab read as major
// without hiding a one-experiment site beside them.
const FACILITY_SIZE_MIN = 19;
const FACILITY_SIZE_MAX = 38;
const FACILITY_SIZE_BASE = 14.5;
const FACILITY_SIZE_SLOPE = 5.4;
export function facilityGlyphSize(experimentCount) {
  const n = Math.max(0, Number(experimentCount) || 0);
  return Math.round(clamp(FACILITY_SIZE_BASE + FACILITY_SIZE_SLOPE * Math.sqrt(n), FACILITY_SIZE_MIN, FACILITY_SIZE_MAX));
}

// ---- beams -------------------------------------------------------------------
// A long-baseline beam is drawn as an animated arc from its source to each far
// detector, labelled at mid-arc. A baseline shorter than this is a near-detector
// distance (BNB, NuMI's near hall): on the globe it would be a dot, so it is
// left to the to-scale local map.
export const BEAM_MIN_KM = 15;
const KM_PER_DEG = 111.195;
const BEAM_FLOW_MS = 2800;
const BEAM_COLOR = ['rgba(150,244,255,0.98)', 'rgba(70,180,255,0.88)'];
const BEAM_COLOR_SELECTED = ['rgba(255,255,255,1)', 'rgba(110,205,255,0.9)'];
// Beam arcs are drawn as tubes whose thickness is in degrees of arc on the globe,
// so a fixed value is a hair on the opening overview and a 20 px smear one zoom in.
// styleBeamArc turns these on-screen widths (px) into degrees for the camera
// altitude of the moment.
const BEAM_PX = 3;
const BEAM_PX_SELECTED = 4.6;
// A live beam also gets a wide, faint, solid arc underneath: a glow the tube
// geometry cannot give.
const BEAM_GLOW_PX = 9;
const BEAM_GLOW_PX_SELECTED = 13;
const BEAM_GLOW_COLOR = ['rgba(90,200,255,0.2)', 'rgba(60,150,255,0.1)'];
const BEAM_GLOW_COLOR_SELECTED = ['rgba(150,225,255,0.34)', 'rgba(90,180,255,0.2)'];
// A beam that is not running (under construction, shut down, completed): the same
// hue family, but fine static dashes instead of a flowing stream, and dimmer.
const BEAM_COLOR_QUIET = ['rgba(165,205,236,0.95)', 'rgba(140,180,218,0.82)'];
const BEAM_COLOR_QUIET_SELECTED = ['rgba(235,246,255,1)', 'rgba(160,200,232,0.9)'];
// Heavy enough to read from the back of a room, and still the quieter of the two: no
// glow, no flow, a paler hue and gaps in the line.
const BEAM_PX_QUIET = 4.6;
const BEAM_PX_QUIET_SELECTED = 5.8;
// The dashes of a quiet beam are a size on the screen, not a share of the arc (a
// share made a 730 km arc a row of specks). A beam that is yet to run (under
// construction, approved, proposed) is dotted; one that has stopped is dashed.
const BEAM_DASH_PX = 10;
const BEAM_DASH_GAP_PX = 6;
const BEAM_DOT_PX = 5;
const BEAM_DOT_GAP_PX = 8;
const FUTURE_BEAM_STATUSES = new Set(['construction', 'commissioning', 'approved', 'proposed', 'planned', 'absent']);
// Arcs that leave and land at (nearly) the same places are drawn side by side, this
// many px apart, so that they do not read as one stub: a difference in height is
// invisible when the globe is seen from above.
const BEAM_BUNDLE_SPACING_PX = 12;
// A beam selection flies to show the whole baseline with room round it: about this
// many globe radii of altitude per degree of baseline, and never closer than the
// minimum. Closer than ~0.30 the 4096-px Earth image is magnified past 3.5x on a
// dense screen and its relief turns to mush; at 0.30 a 295 km beam is ~120 px long,
// which still carries its glow and labels.
const BEAM_FOCUS_ALTITUDE_PER_DEG = 0.054;
const BEAM_FOCUS_ALTITUDE_MIN = 0.3;
// An unselected beam's label needs its arc on screen to be at least as long as
// the label's shortest form (the distance alone, ~50 px) and never under this many
// pixels: a pill with no arc beside it is only noise. The full name needs the arc
// to be nearly as long as the name.
const BEAM_LABEL_MIN_PX = 26;

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/** Shortest signed angular distance between two longitudes, so clustering
 * near the antimeridian (e.g. the IceCube site at lon 0 near the pole, or
 * any future Pacific facility) doesn't see a false 350°+ gap. */
function lonDelta(a, b) {
  let d = a - b;
  d = ((d + 180) % 360 + 360) % 360 - 180;
  return d;
}

/** Great-circle angle in degrees (angularDistDeg below is a flat lat/lon
 * distance, good enough for clustering but wrong near the poles). */
function greatCircleDeg(aLat, aLon, bLat, bLon) {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLon = lonDelta(bLon, aLon) * rad;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
  return (2 * Math.asin(Math.min(1, Math.sqrt(h)))) / rad;
}

// ---- beam helpers --------------------------------------------------------------
/** What a beam is called in a few letters: "CNGS", "NuMI", "K2K", else its name without "beamline". */
export function beamShortName(beamline) {
  const short = (beamline.aliases || []).find((name) => name.length <= 6) || (/\(([A-Z0-9]{2,6})\)/.exec(beamline.name) || [])[1];
  return short || beamline.name.replace(/\s*\(.*?\)/g, '').replace(/\s+beam(line)?s?$/i, '');
}

/** The beamlines that belong to what is open, or null when nothing is (every beam is then drawn).
 * `experimentIds` are a result's experiments. */
export function relatedBeams(id, experimentIds, atlas) {
  if (!id) return null;
  const beamlines = Object.values(atlas.beamlines || {});
  const experiments = new Set(experimentIds);
  const [type] = id.split(':');
  const record = type === 'topic' ? (atlas.topics || {})[id] : (atlas[`${type}s`] || atlas[type === 'facility' ? 'facilities' : ''] || {})[id];
  if (type === 'experiment') experiments.add(id);
  if (type === 'collaboration') for (const e of (record && record.experiment_ids) || []) experiments.add(e);
  if (type === 'detector') for (const e of Object.values(atlas.experiments || {})) if ((e.detector_ids || []).includes(id)) experiments.add(e.id);
  if (type === 'topic') {
    const below = new Set([id]);
    for (let grew = true; grew;) {
      grew = false;
      for (const t of Object.values(atlas.topics || {})) if (below.has(t.parent_id) && !below.has(t.id)) { below.add(t.id); grew = true; }
    }
    for (const e of Object.values(atlas.experiments || {})) if ((e.topic_ids || []).some((t) => below.has(t))) experiments.add(e.id);
  }
  const sites = (b) => [...(b.near_detector_site_ids || []), ...(b.far_detector_site_ids || []),
    ...(b.baselines || []).flatMap((row) => [row.from_site_id, row.to_site_id])];
  return new Set(beamlines.filter((b) => b.id === id
    || b.accelerator_id === id
    || (type === 'facility' && b.facility_id === id)
    || (type === 'site' && sites(b).includes(id))
    || (b.experiment_ids || []).some((e) => experiments.has(e))
    || [...experiments].some((e) => (((atlas.experiments || {})[e] || {}).beamline_ids || []).includes(b.id)))
    .map((b) => b.id));
}

// A baseline row is `{ from_site_id, to_site_id, distance: { value, unit, display,
// approx }, status? }`. The globe never invents a distance: the label formats the
// recorded value (the full `display`, with its uncertainty, is in the panel and the
// tooltip), and a row without a value is labelled with its endpoints alone.

/** The baseline's length in km, or null when no usable value is recorded. */
export function baselineKm(distance) {
  if (!distance || typeof distance.value !== 'number' || !Number.isFinite(distance.value)) return null;
  const unit = String(distance.unit || 'km').toLowerCase();
  if (unit === 'km') return distance.value;
  if (unit === 'm') return distance.value / 1000;
  if (unit === 'mi' || unit === 'mile' || unit === 'miles') return distance.value * 1.609344;
  return null;
}

/** The baseline as a short label: the recorded value with the places its source gave
 * it (735.3 km stays "735.3 km", never "735 km"), cut at one decimal because the
 * panel has the full figure and the label has to fit a pill. An approximate one
 * is marked the way its source marks it: "~810 km", "about 295 km". `display` is the
 * source's own wording of the figure. */
export function formatBaselineKm(km, approx, display = '') {
  const rounded = Math.round(km * 10) / 10;
  const text = `${rounded.toLocaleString('en-US', { maximumFractionDigits: 1 })} km`;
  if (!approx) return text;
  return /^\s*(about|approximately|approx\.?|roughly)\b/i.test(String(display || '')) ? `about ${text}` : `~${text}`;
}

const ENDED_STATUSES = new Set(['completed', 'decommissioned', 'cancelled']);

// What a beam arc is, for whoever cannot see (or is misled by) its curve: the arc is
// lifted off the globe so that it can be seen; the beam itself runs straight through
// the rock.
export const BEAM_ARC_NOTE = 'Drawn as an arc above the surface so it can be seen; the beam itself travels in a straight line through the Earth.';

// How a lifecycle status reads in a beam's label and tooltip. `active` is the only
// status drawn as a live, flowing beam; every other one is drawn quieter.
const BEAM_STATUS_PHRASE = {
  construction: 'under construction',
  commissioning: 'commissioning',
  approved: 'approved, not built',
  proposed: 'proposed',
  planned: 'planned',
  completed: 'completed',
  decommissioned: 'decommissioned',
  shutdown: 'shut down',
  upgrade: 'in upgrade shutdown',
  cancelled: 'cancelled',
};
export function beamStatusPhrase(status) {
  if (!status || status === 'active') return '';
  return BEAM_STATUS_PHRASE[status] || String(status).replace(/_/g, ' ');
}

function stripParen(text) {
  return String(text || '').replace(/\s*\([^)]*\)/g, '').trim();
}

/** A short name for a facility or site: its own name when it fits, else the first
 * alias that does ("Fermi National Accelerator Laboratory" -> "Fermilab"). */
export function shortPlaceName(record, max = 20) {
  if (!record) return '';
  const name = stripParen(record.name);
  if (name && name.length <= max) return name;
  for (const alias of record.aliases || []) {
    const short = stripParen(alias);
    if (short.length >= 3 && short.length <= max) return short;
  }
  return name.length > max ? `${name.slice(0, max - 1).trimEnd()}…` : name;
}

/** A detector's short name: "Super-Kamiokande detector" -> "Super-K" through its
 * aliases, "MINOS far detector" -> "MINOS". */
export function shortDetectorName(record) {
  const clean = (text) => stripParen(text).replace(/\s+((far|near)\s+)?detector$/i, '').trim();
  const candidates = [record.name, ...(record.aliases || [])].map(clean).filter((t) => t.length >= 4);
  candidates.sort((a, b) => a.length - b.length);
  return candidates[0] || stripParen(record.name);
}

/** The name a narrow screen uses: a long one gives way to the record's shortest alias
 * ("Deutsches Elektronen-Synchrotron" -> "DESY") rather than being cut off. */
export function phoneName(record) {
  const name = stripParen((record && record.name) || '');
  if (name.length <= 14) return name;
  const short = ((record && record.aliases) || []).map(stripParen)
    .filter((alias) => alias.length >= 3 && alias.length <= 14)
    .sort((a, b) => a.length - b.length)[0];
  return short || name;
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// The centre of a set of `{lat, lon}` places (a beam's ends).
function unitVector(lat, lon) {
  const rad = Math.PI / 180;
  return [Math.cos(lat * rad) * Math.cos(lon * rad), Math.cos(lat * rad) * Math.sin(lon * rad), Math.sin(lat * rad)];
}

function centreOf(points) {
  const sum = [0, 0, 0];
  for (const p of points) {
    const v = unitVector(p.lat, p.lon);
    sum[0] += v[0];
    sum[1] += v[1];
    sum[2] += v[2];
  }
  const norm = Math.hypot(...sum);
  if (norm < 1e-9) return { lat: points[0].lat, lon: points[0].lon };
  const deg = 180 / Math.PI;
  return { lat: Math.asin(sum[2] / norm) * deg, lon: Math.atan2(sum[1], sum[0]) * deg };
}

function angularDistDeg(aLat, aLon, bLat, bLon) {
  const dLat = aLat - bLat;
  const dLon = lonDelta(aLon, bLon);
  return Math.sqrt(dLat * dLat + dLon * dLon);
}

// Cluster radius (degrees) as a function of camera altitude: clamp(altitude
// * SCALE, FLOOR_DEG, CEIL_DEG). Tuned so that facilities roughly a country
// apart (e.g. CERN and LNGS, ~730 km / ~8.4°) merge at the default overview
// altitude, while different continents never accidentally merge.
function facilityClusterRadiusDeg(altitude) {
  return clamp(altitude * 3.8, 1, 30);
}
// Institution dots are far denser (a single collaboration can have hundreds
// in a small region), so their cluster radius grows faster with altitude.
function institutionClusterRadiusDeg(altitude) {
  return clamp(altitude * 6, 0.4, 45);
}

/**
 * The camera altitude to fly to when a cluster marker is activated.
 *
 * A first version derived this from just the clicked cluster's own members'
 * pairwise spread (zoom in exactly enough to separate *those* points). That
 * broke down in a real, densely-populated region: the wave-3 tree has a
 * chain of ~14 European facilities each within a few hundred km of a
 * neighbour (CERN-LNGS ~8.4°, CERN-Brokdorf ~8.3°, CERN-Leibstadt ~2.5°,
 * Leibstadt-Karlsruhe ~1.5°, and so on). Zooming in "just enough" to split
 * the two clicked members apart routinely lands the camera at an altitude
 * where the clicked pair separates — into two *different* clusters, each
 * freshly re-merged with other nearby facilities the click never
 * mentioned — so a single activation on "CERN, Brokdorf" could still never
 * produce a lone `facility:cern` marker.
 *
 * The fix is not to chase this cluster's specific neighbours; it's to
 * guarantee that one activation disables clustering for the *entire tier*,
 * unconditionally, by targeting an altitude below whichever fixed gate
 * governs that tier: `FACILITY_CLUSTER_ALTITUDE` for facilities (below it,
 * `rebuildVisibleLayer` never clusters facilities at all, dense region or
 * not), and `MIN_CLUSTER_ALTITUDE` for institutions (which have no
 * intermediate gate — they cluster "at every zoom" by design, so this
 * floor is the only altitude at which they don't). This also guarantees
 * termination in the general case: every activation strictly decreases the
 * altitude (`currentAltitude * 0.6` bounds it above), so repeated clicks
 * converge to MIN_CLUSTER_ALTITUDE — where clustering is off for
 * everything, everywhere — in a bounded number of steps regardless of
 * local density.
 */
function expandTargetAltitude(currentAltitude, disableClusteringBelow) {
  const belowGate = disableClusteringBelow * 0.75;
  const upperBound = Math.max(MIN_CLUSTER_ALTITUDE, currentAltitude * 0.6);
  return clamp(Math.min(belowGate, upperBound), MIN_CLUSTER_ALTITUDE, upperBound);
}

/** Greedy single-pass clustering: each item joins the first existing
 * cluster within `radiusDeg` of that cluster's running centroid, else it
 * starts a new one. Deterministic for a stable input order and cheap enough
 * to re-run on every zoom/filter change (never per animation frame). */
function clusterByRadius(items, radiusDeg) {
  const clusters = [];
  for (const item of items) {
    let target = null;
    for (const c of clusters) {
      if (angularDistDeg(c.lat, c.lon, item.lat, item.lon) <= radiusDeg) { target = c; break; }
    }
    if (target) {
      target.items.push(item);
      target.lat = target.items.reduce((s, p) => s + p.lat, 0) / target.items.length;
      target.lon = target.items.reduce((s, p) => s + p.lon, 0) / target.items.length;
    } else {
      clusters.push({ lat: item.lat, lon: item.lon, items: [item] });
    }
  }
  return clusters.map((c) => (
    c.items.length === 1
      ? { kind: 'single', lat: c.items[0].lat, lon: c.items[0].lon, item: c.items[0] }
      : { kind: 'cluster', lat: c.lat, lon: c.lon, items: c.items }
  ));
}

/** Coordinates may be flat (`{lat, lon}`, the dev fixtures) or nested under
 * `coordinates` (`{coordinates: {lat, lon}}`, the real build — see
 * docs/HEP_ATLAS_BUNDLES.md's "Coordinates" stripping rule). Reading only
 * the flat shape silently collapsed every site/institution in the real
 * bundle onto the same undefined point. */
function coordsOf(record) {
  if (!record) return null;
  const c = record.coordinates;
  const lat = c ? c.lat : record.lat;
  const lon = c ? c.lon : record.lon;
  if (lat == null || lon == null) return null;
  // A23: a site's stripped `coordinates` may carry `approximate: true` — a
  // campus-grade point standing in for a detector hall that hasn't been
  // pinned precisely yet. Only the nested (real-bundle) shape carries this;
  // the flat dev-fixture shape predates A23 and is never approximate.
  return { lat, lon, approximate: !!(c && c.approximate) };
}

// ---- drawing only when something changes ---------------------------------------
// globe.gl draws the whole scene on every animation frame for as long as its loop
// runs, whether or not anything moved: most of a core on a machine without a
// graphics card, heat and battery on a laptop or a phone. The schedule below keeps
// the loop for the times there is something to draw.
/** How long the globe goes on drawing after the last change: longer than the library's
 * own transitions (a marker gliding to a new place takes 1 s, the opening spin 1.2 s). */
export const REST_AFTER_MS = 2000;
// A raised arc shows a little beyond the horizon, and its line and glow have a width.
const FLOW_LIMB_MARGIN_DEG = 15;
const FLOW_EDGE_MARGIN_PX = 40;

/**
 * When the globe's drawing loop runs:
 *   - never while the stage is covered (`cover(true)`: a full-page view or a local map
 *     holds it) or the tab is hidden (`hide(true)`);
 *   - otherwise for `restAfterMs` after the last `wake()`, which is called for every
 *     change: data, camera, size, input on the stage;
 *   - and for as long as `movesByItself()` is true (the opening auto-rotation, a
 *     flowing beam in view): it is asked again every `restAfterMs`.
 * `pause` and `resume` stop and start the loop, which is running when this is made.
 * `clock` is `{ now(), later(fn, ms), cancel(id) }`; a test passes its own.
 */
export function createDrawSchedule({
  pause, resume, movesByItself, restAfterMs = REST_AFTER_MS, clock,
}) {
  let covered = false;
  let hidden = false;
  let drawing = true;
  let restAt = clock.now() + restAfterMs;
  let timer = null;
  function stop() {
    if (timer !== null) clock.cancel(timer);
    timer = null;
    if (!drawing) return;
    drawing = false;
    pause();
  }
  function rest() {
    timer = null;
    const left = restAt - clock.now();
    if (left > 0) timer = clock.later(rest, left);
    else if (movesByItself()) timer = clock.later(rest, restAfterMs);
    else stop();
  }
  function wake() {
    restAt = clock.now() + restAfterMs;
    if (covered || hidden) return;
    if (!drawing) {
      drawing = true;
      resume();
    }
    if (timer === null) timer = clock.later(rest, restAfterMs);
  }
  timer = clock.later(rest, restAfterMs);
  return {
    wake,
    cover(on) {
      covered = !!on;
      if (covered) stop(); else wake();
    },
    hide(on) {
      hidden = !!on;
      if (hidden) stop(); else wake();
    },
    drawing: () => drawing,
  };
}

/**
 * True when a flowing beam arc (`arcs`: what the globe draws) can be seen: an end of it is
 * on the side of the globe that faces the camera (`pov`: lat, lng, altitude in globe
 * radii), and the box round its ends and its top meets the stage (`size`: width and
 * height in px). `project(lat, lng, altitude)` gives a point's place on the stage.
 */
export function beamFlowInView(arcs, pov, size, project) {
  const horizonDeg = (Math.acos(1 / (1 + pov.altitude)) * 180) / Math.PI + FLOW_LIMB_MARGIN_DEG;
  return arcs.some((arc) => {
    if (!arc.beamline || !arc.flow) return false;
    const ends = [[arc.startLat, arc.startLng, 0], [arc.endLat, arc.endLng, 0]];
    if (!ends.some(([lat, lng]) => greatCircleDeg(pov.lat, pov.lng, lat, lng) < horizonDeg)) return false;
    if (arc.mid) ends.push([arc.mid.lat, arc.mid.lng, arc.apex || 0]);
    const at = ends.map((point) => project(...point)).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
    if (at.length < ends.length) return true; // no place on the stage to judge by: draw
    const xs = at.map((p) => p.x);
    const ys = at.map((p) => p.y);
    return Math.max(...xs) >= -FLOW_EDGE_MARGIN_PX && Math.min(...xs) <= size.width + FLOW_EDGE_MARGIN_PX
      && Math.max(...ys) >= -FLOW_EDGE_MARGIN_PX && Math.min(...ys) <= size.height + FLOW_EDGE_MARGIN_PX;
  });
}

/**
 * Creates the globe inside `container`.
 * `atlas` is the parsed atlas.json. `index` maps any id -> its record.
 * `onSelect(route)` fires when a marker is activated (click or Enter).
 * `coverElements` are panels that may be laid over the bottom of the stage
 * (the phone layout's bottom sheets); the view is centred on what they leave
 * visible, so a selected marker is not parked underneath one.
 */
export function createGlobe(container, {
  atlas, index, onSelect, coverElements = [], sideElements = [],
}) {
  const Globe = window.Globe;
  // `animateIn` scales and spins the globe into place over ~1 s at start-up
  // (markers glide ~100 px with the camera standing still): skip it for a
  // reader who asked for reduced motion.
  const globe = Globe({ animateIn: !reducedMotion() })(container)
    .backgroundColor('rgba(0,0,0,0)')
    .showAtmosphere(true)
    .atmosphereColor(ATMOSPHERE_COLOR)
    .atmosphereAltitude(ATMOSPHERE_ALTITUDE)
    // The first paint, before the Earth image arrives (and the look if it never
    // does): the same dark slate land on navy ocean as the image's own ramps, so
    // the swap to the relief reads as detail arriving, not as a change of colour.
    .polygonCapColor(() => BASE_LAND_COLOR)
    .polygonSideColor(() => 'rgba(0,0,0,0)')
    .polygonStrokeColor(() => BASE_COAST_COLOR)
    .polygonAltitude(0.006)
    .htmlAltitude((d) => d.altitude)
    .htmlElement((d) => d.el)
    // three-globe tweens a marker to its new position over 1 s whenever the
    // layer is rebuilt (a cluster re-forming moved ~130 px on load): motion a
    // reader who asked for reduced motion must not get.
    .htmlTransitionDuration(reducedMotion() ? 0 : 1000)
    .arcsData([])
    .arcStartLat((d) => d.startLat)
    .arcStartLng((d) => d.startLng)
    .arcEndLat((d) => d.endLat)
    .arcEndLng((d) => d.endLng)
    .arcColor((d) => (d.selected ? d.colorSelected : d.color))
    .arcStroke((d) => (d.selected ? d.strokeSelected : d.stroke))
    .arcAltitude((d) => (d.altitude == null ? null : d.altitude))
    .arcLabel((d) => d.label)
    .arcAltitudeAutoScale(0.35)
    // Dash motion re-animates an arc's material on every rendered frame
    // regardless of user interaction; with a couple hundred institution arcs
    // this was a standing, avoidable cost (REVIEW_performance.md P1-3), so only
    // the handful of beam arcs flow — and not at all for a reader who asked for
    // reduced motion, who gets the same dashes standing still. An institution
    // arc's static dash still reads as directional without the redraw.
    .arcDashLength((d) => (d.beamline ? d.dashLength : 0.4))
    .arcDashGap((d) => (d.beamline ? d.dashGap : 0.18))
    .arcDashAnimateTime((d) => (d.beamline && d.flow && !reducedMotion() ? BEAM_FLOW_MS : 0))
    .onArcClick((d) => {
      // A beam arc opens its beamline, like its label does.
      if (d && d.beamline && onSelect) onSelect({ type: 'beamline', slug: d.beamline.id.split(':')[1] });
    })
    .arcsTransitionDuration(0)
    // Country borders and coastlines (static/atlas/vendor/countries-borders-
    // 110m.json): 1px lines, low contrast, loaded asynchronously.
    .pathsData([])
    .pathPoints('points')
    .pathPointLat((p) => p[1])
    .pathPointLng((p) => p[0])
    .pathPointAlt(BORDER_ALTITUDE)
    .pathColor((d) => (d.kind === 'coastline' ? COAST_COLOR : BORDER_COLOR))
    .pathStroke(null)
    .pathTransitionDuration(0)
    .pathLabel(() => '');

  try {
    const mat = globe.globeMaterial();
    if (mat && mat.color && typeof mat.color.setStyle === 'function') {
      mat.color.setStyle(BASE_OCEAN_COLOR);
      if ('shininess' in mat) mat.shininess = 2;
    }
  } catch (error) {
    // Cosmetic only — the sphere still renders with the library default.
  }

  // Evaluated at the moment of use, not once at start-up: a person can switch
  // "reduce motion" on while the page is open.
  const controls = globe.controls();
  controls.autoRotate = !reducedMotion();
  controls.autoRotateSpeed = 0.28;
  controls.enableDamping = true;

  // The drawing loop runs only while there is something to draw (createDrawSchedule).
  // A wake-up loses nothing: OrbitControls takes pointer, wheel and touch events itself,
  // loop or no loop, and applies them on the next frame, which the wake-up asks for in
  // the same task as the event. The pointer is traced for hover and click on a drawn
  // frame, so its moving over the stage is a change too.
  const drawSchedule = createDrawSchedule({
    pause: () => globe.pauseAnimation(),
    resume: () => globe.resumeAnimation(),
    movesByItself: () => controls.autoRotate || (!reducedMotion() && beamFlowInView(
      globe.arcsData(), globe.pointOfView(), { width: container.clientWidth, height: container.clientHeight },
      (lat, lng, altitude) => globe.getScreenCoords(lat, lng, altitude),
    )),
    clock: {
      now: () => performance.now(),
      later: (fn, ms) => window.setTimeout(fn, ms),
      cancel: (id) => window.clearTimeout(id),
    },
  });
  // Every call that hands the globe something (data, a camera position, a size, an
  // offset) is a change to draw; a call with nothing in it, or one that only converts
  // coordinates, is a question.
  for (const name of Object.keys(globe)) {
    const method = globe[name];
    if (typeof method !== 'function' || /^(_|get[A-Z]|to[A-Z])/.test(name)) continue;
    globe[name] = (...args) => {
      if (args.length) drawSchedule.wake();
      return method.apply(globe, args);
    };
  }
  controls.addEventListener('change', drawSchedule.wake); // a drag's coast, a flight
  for (const type of ['pointerdown', 'pointermove', 'wheel', 'touchstart', 'keydown', 'focusin']) {
    container.addEventListener(type, drawSchedule.wake, { capture: true, passive: true });
  }
  // The browser took the graphics context away (a phone short of memory) and gave it back:
  // the picture is gone until it is drawn again.
  globe.renderer().domElement.addEventListener('webglcontextrestored', drawSchedule.wake);
  const onVisibility = () => drawSchedule.hide(document.hidden);
  document.addEventListener('visibilitychange', onVisibility);
  onVisibility();

  // Auto-rotation is an idle attract mode, and it ends for good the first time
  // the person does anything: drag, wheel/pinch zoom, select something, or move
  // keyboard focus onto a marker. It never resumes — a globe that starts turning
  // again after a pause carries the facility someone is reading about out of
  // view (and is moving content with no way to stop it, WCAG 2.2.2).
  function stopAutoRotate() {
    if (!controls.autoRotate) return;
    controls.autoRotate = false;
    drawSchedule.wake();
    // With damping on, OrbitControls keeps the last rotation steps as momentum
    // and keeps applying them for a second or so after auto-rotation is off —
    // enough to nudge the camera off a facility it has just flown to (more so
    // on a slow frame rate, where each step is bigger). Turning damping off for
    // two frames applies that momentum in one go and clears it.
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      controls.enableDamping = damping;
    }));
  }
  controls.addEventListener('start', stopAutoRotate); // OrbitControls: pointer down, wheel, touch
  container.addEventListener('focusin', stopAutoRotate);
  const motionQuery = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  if (motionQuery && typeof motionQuery.addEventListener === 'function') {
    motionQuery.addEventListener('change', () => {
      if (reducedMotion()) stopAutoRotate();
      globe.htmlTransitionDuration(reducedMotion() ? 0 : 1000);
      rebuildVisibleLayer(); // re-reads each beam arc's flow
    });
  }

  fetch('/atlas/vendor/land-110m.json').then((r) => r.json()).then((land) => {
    globe.polygonsData(land.features || []);
  }).catch(() => {});

  // ---- scenery: the shaded-relief Earth and the country lines ------------------
  // Requests start during initialization and complete asynchronously. The
  // base globe remains usable while either optional asset loads or fails: flat
  // land polygons stay until the Earth image is in place, and keep their own
  // coast stroke until the line work is.
  let earthApplied = false;
  let bordersApplied = false;
  function syncScenery() {
    if (earthApplied) {
      // The picture is the land now: no flat fill over it. Its coasts come from
      // the line layer, or, if that never arrives, from the polygons' outline.
      globe.polygonCapColor(() => 'rgba(0,0,0,0)');
      if (bordersApplied) globe.polygonsData([]);
      else globe.polygonStrokeColor(() => COAST_COLOR);
    } else if (bordersApplied) {
      // The coastline now comes from the path layer; drop the land polygons' own
      // (dark, doubled) outline.
      globe.polygonStrokeColor(() => null);
    }
  }

  let earthRequested = false;
  function loadEarthTexture() {
    if (earthRequested) return;
    earthRequested = true;
    fetch(EARTH_URL)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.blob();
      })
      .then((blob) => new Promise((resolve, reject) => {
        // Decode it here first: a corrupt or truncated file is found out before
        // the globe is told to use it. The blob URL (an object of this page, so
        // inside the CSP's img-src) also spares three.js a second request.
        const url = URL.createObjectURL(blob);
        const image = new Image();
        image.onload = () => resolve(url);
        image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('earth image did not decode')); };
        image.src = url;
      }))
      .then((url) => {
        globe.globeImageUrl(url);
        // three-globe attaches the texture when its own loader finishes (a frame
        // or two later); swap the scenery when it has, not before, so the globe
        // never shows a bare sphere.
        let tries = 0;
        const wait = () => {
          let ready = false;
          try { ready = !!globe.globeMaterial().map; } catch (error) { ready = false; }
          if (ready) {
            earthApplied = true;
            syncScenery();
            URL.revokeObjectURL(url);
          } else if ((tries += 1) < 120) {
            window.requestAnimationFrame(wait);
          }
        };
        window.requestAnimationFrame(wait);
      })
      .catch(() => {});
  }

  let bordersRequested = false;
  function loadBorders() {
    if (bordersRequested) return;
    bordersRequested = true;
    fetch(BORDERS_URL)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((collection) => {
        const paths = [];
        for (const feature of collection.features || []) {
          const kind = feature.properties && feature.properties.kind;
          const lines = (feature.geometry && feature.geometry.coordinates) || [];
          for (const points of lines) {
            if (points.length > 1) paths.push({ kind, points });
          }
        }
        if (!paths.length) return;
        globe.pathsData(paths);
        bordersApplied = true;
        syncScenery();
      })
      .catch(() => {});
  }

  // --- marker model -------------------------------------------------
  const markerEls = new Map(); // id -> element
  const markerMeta = new Map(); // id -> { segments, tier, route }
  const beamEls = new Map(); // arc id -> { outer, pill, leader, arc, text, shortText, measureLong, measureShort }
  // The one sentence every beam label points to (aria-describedby), kept out of sight.
  const BEAM_NOTE_ID = 'atlas-beam-arc-note';
  const arcNote = document.createElement('span');
  arcNote.id = BEAM_NOTE_ID;
  arcNote.className = 'visually-hidden';
  arcNote.textContent = BEAM_ARC_NOTE;
  container.appendChild(arcNote);
  // A hidden element in the type size captions and pills use, so that code that
  // sizes things after the type (cluster badges) can read it in px.
  const labelProbe = document.createElement('div');
  labelProbe.className = 'atlas-label-probe';
  labelProbe.setAttribute('aria-hidden', 'true');
  container.appendChild(labelProbe);
  let labelPx = 12;
  let builtLabelPx = 12; // the size the markers on screen were built for
  function readLabelPx() {
    const px = parseFloat(window.getComputedStyle(labelProbe).fontSize);
    labelPx = Number.isFinite(px) && px >= 8 ? Math.round(px) : 12;
    return labelPx;
  }
  let arcsEnabled = false;
  let arcsForcedOff = false; // true once a collaboration exceeds INSTITUTION_ARC_THRESHOLD
  let beamArcs = [];
  let highlightSet = null;
  let currentAltitude = 2.4;
  // What the open panel is about: the entity id, the globe markers that stand
  // for it (highlighted, kept out of clusters, always captioned) and, for an
  // institution, its id (its markers are ids of the form `<collab>::<id>`).
  let selection = {
    id: null, markerIds: new Set(), beamlineIds: new Set(), institutionId: null, anchor: null, altitude: FOCUS_ALTITUDE,
  };
  let filterState = filtersModule.emptyFilterState();
  const topicIndex = filtersModule.buildTopicIndex(atlas.topics || {});
  const siteExperimentIndex = filtersModule.buildSiteExperimentIndex(atlas);

  function makeInteractiveElement({
    id, name, ariaLabel, size, shape, kind, color, hollow, hatched, approximate, tier, extraClass, onActivate,
  }) {
    const el = document.createElement('div');
    el.className = `atlas-marker tier-${tier}${extraClass ? ` ${extraClass}` : ''}`;
    if (approximate) el.classList.add('is-approximate-location');
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    // A23 + §23 (non-colour-only encoding): an approximate coordinate (a
    // campus-grade stand-in, not a pin on the actual hall) and an "uncertain"
    // certainty (docs/HEP_ATLAS_ARCHITECTURE.md's "the globe hatches" possible
    // segments) each say so in the accessible name, not only by shape/pattern
    // — a dashed outline or a diagonal hatch is invisible to a screen reader.
    const label0 = ariaLabel || name;
    const suffixes = [];
    if (hatched) suffixes.push('uncertain');
    if (approximate) suffixes.push('approximate location');
    const fullLabel = suffixes.length ? `${label0} (${suffixes.join(', ')})` : label0;
    el.setAttribute('aria-label', fullLabel);
    el.title = fullLabel;
    el.dataset.id = id;
    // Read by the selected-marker halo in atlas.css so the ring clears the glyph.
    el.style.setProperty('--marker-size', `${size}px`);
    el.appendChild(buildGlyph({
      shape, kind, color, size, hollow, hatched, approximate,
    }));
    const label = document.createElement('span');
    label.className = 'atlas-marker-label';
    label.textContent = name;
    el.appendChild(label);
    // A selected caption that had to move off its marker (see declutterLabels) is
    // tied back to it by this line.
    const leader = document.createElement('span');
    leader.className = 'atlas-marker-leader';
    leader.setAttribute('aria-hidden', 'true');
    el.appendChild(leader);
    el.addEventListener('click', onActivate);
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onActivate();
      }
    });
    return el;
  }

  function makeMarkerElement({
    id, name, route, size, shape, kind, color, hollow, hatched, approximate, tier,
  }) {
    return makeInteractiveElement({
      id,
      name,
      size,
      shape,
      kind,
      color,
      hollow,
      hatched,
      approximate,
      tier,
      onActivate: () => {
        // Clicking the marker whose panel is already open puts the camera back
        // on it (the navigation itself is a no-op for an unchanged route).
        if (selection.markerIds.has(id)) flyToSelection();
        if (onSelect) onSelect(route);
      },
    });
  }

  function makeClusterElement({
    id, lat, lng, tier, count, names, expand,
  }) {
    // The count is type, so the badge that holds it grows with the type size.
    const size = Math.round(clamp(18 + Math.log2(count + 1) * 4, 18, 34) * Math.max(1, labelPx / 12));
    const label = `${count} ${tier === 'facility' ? 'facilities' : tier === 'site' ? 'sites' : 'institutions'}`;
    const namesPreview = names.slice(0, 4).join(', ') + (names.length > 4 ? ', …' : '');
    const el = makeInteractiveElement({
      id,
      name: String(count),
      ariaLabel: `${label} near here — ${namesPreview}. Press Enter to zoom in and expand.`,
      size,
      shape: 'cluster',
      color: cssToken('--globe-amber', '#f2b441'),
      hollow: false,
      tier,
      extraClass: 'tier-cluster',
      onActivate: () => expand(lat, lng),
    });
    el.classList.add('is-cluster');
    return { id, lat, lng, altitude: tier === 'institution' ? 0.02 : 0.03, el, size, count };
  }

  function siteCoords(siteId) {
    return coordsOf(index.get(siteId));
  }

  /** Zooms to `lat`/`lng` at an altitude below `disableClusteringBelow`
   * (see `expandTargetAltitude`), so activating a cluster disables
   * clustering for its whole tier rather than just nudging its own two
   * members apart. */
  function expandAt(lat, lng, disableClusteringBelow) {
    const nextAltitude = expandTargetAltitude(currentAltitude, disableClusteringBelow);
    currentAltitude = nextAltitude;
    globe.pointOfView({ lat, lng, altitude: nextAltitude }, reducedMotion() ? 0 : 700);
    rebuildVisibleLayer();
  }

  // --- raw entity lists (built once; re-clustered on demand, not rebuilt
  // from atlas every time) -------------------------------------------------
  let facilityEntities = [];
  let siteEntities = [];
  let institutionEntities = [];
  let institutionCollaborationId = null;
  let institutionCollaborationExperiments = [];
  let hostCoords = null;
  let rawInstitutionCount = 0;

  function buildFacilityEntities() {
    const out = [];
    for (const facility of Object.values(atlas.facilities || {})) {
      const coords = siteCoords(facility.primary_site_id);
      if (!coords) continue;
      out.push({
        id: facility.id,
        name: facility.name,
        lat: coords.lat,
        lon: coords.lon,
        approximate: coords.approximate,
        record: facility,
      });
    }
    return out;
  }

  function buildSiteEntities() {
    const out = [];
    for (const site of Object.values(atlas.sites || {})) {
      const coords = coordsOf(site);
      if (!coords) continue;
      out.push({
        id: site.id,
        name: site.name,
        lat: coords.lat,
        lon: coords.lon,
        approximate: coords.approximate,
        record: site,
      });
    }
    return out;
  }

  // ---- beams: one arc per baseline row ------------------------------------------
  // The far end of a beam is named for the detector there when the site holds a
  // single far (else main) detector — "Super-K", "MINOS" — and for the facility
  // when it holds several (LNGS Hall C, the DUNE caverns): never a guess.
  const detectorsBySite = new Map();
  for (const detector of Object.values(atlas.detectors || {})) {
    for (const placement of detector.placements || []) {
      if (!placement.site_id) continue;
      const list = detectorsBySite.get(placement.site_id) || [];
      list.push({ record: detector, role: placement.role });
      detectorsBySite.set(placement.site_id, list);
    }
  }
  function siteFacility(siteId, fallbackFacilityId) {
    const site = atlas.sites && atlas.sites[siteId];
    const facilityId = (site && site.facility_id) || fallbackFacilityId;
    return (atlas.facilities && atlas.facilities[facilityId]) || null;
  }
  function farEndName(siteId, beamlineFacilityId) {
    const placed = detectorsBySite.get(siteId) || [];
    let pool = placed.filter((p) => p.role === 'far');
    if (!pool.length) pool = placed.filter((p) => p.role === 'main');
    if (pool.length === 1) return shortDetectorName(pool[0].record);
    return shortPlaceName(siteFacility(siteId, beamlineFacilityId)) || shortPlaceName(atlas.sites && atlas.sites[siteId]);
  }

  function buildBeamArcs() {
    const out = [];
    for (const beamline of Object.values(atlas.beamlines || {})) {
      (beamline.baselines || []).forEach((baseline, row) => {
        const from = siteCoords(baseline.from_site_id);
        const to = siteCoords(baseline.to_site_id);
        if (!from || !to) return;
        const spanDeg = greatCircleDeg(from.lat, from.lon, to.lat, to.lon);
        const recordedKm = baselineKm(baseline.distance);
        // Under BEAM_MIN_KM (BNB's 110 m, NuMI's near hall) the arc would be a dot
        // on top of its own marker: those baselines belong on the local map.
        // Coordinates that fall on the same point cannot be drawn at all.
        if ((recordedKm != null && recordedKm < BEAM_MIN_KM) || spanDeg * KM_PER_DEG < BEAM_MIN_KM / 3) return;
        const approx = !!(baseline.distance && baseline.distance.approx);
        const km = recordedKm;
        const sites = atlas.sites || {};
        const fromName = (sites[baseline.from_site_id] || {}).name || baseline.from_site_id;
        const toName = (sites[baseline.to_site_id] || {}).name || baseline.to_site_id;
        const source = shortPlaceName(siteFacility(baseline.from_site_id, beamline.facility_id))
          || shortPlaceName(sites[baseline.from_site_id]);
        const far = farEndName(baseline.to_site_id, beamline.facility_id);
        const distanceText = km == null ? '' : formatBaselineKm(km, approx, baseline.distance && baseline.distance.display);
        const mid = centreOf([{ lat: from.lat, lon: from.lon }, { lat: to.lat, lon: to.lon }]);
        out.push({
          id: `${beamline.id}:${baseline.from_site_id}:${baseline.to_site_id}:${row}`,
          kind: 'beam',
          beamline,
          baselineStatus: baseline.status || null,
          startLat: from.lat,
          startLng: from.lon,
          endLat: to.lat,
          endLng: to.lon,
          // Where the baseline really runs; the drawn ends above may be moved aside
          // a few px (placeBeamArc) so that arcs of one bundle can be told apart.
          trueStart: { lat: from.lat, lng: from.lon },
          trueEnd: { lat: to.lat, lng: to.lon },
          bundleSize: 1,
          spanDeg,
          mid: { lat: mid.lat, lng: mid.lon },
          rank: 0,
          fromName,
          toName,
          distanceDisplay: baseline.distance ? baseline.distance.display || distanceText : '',
          nameText: `${source} → ${far}`,
          beamName: beamShortName(beamline),
          distanceText,
        });
      });
    }
    // Baselines that begin and end at (nearly) the same places — T2K's Super-K and
    // T2HK's Hyper-K arcs leave J-PARC together and land 8 km apart — would be drawn
    // on top of each other. Each further arc in such a bundle rides higher.
    const SAME_PLACE_DEG = 0.3;
    const samePlace = (a, b) => greatCircleDeg(a.startLat, a.startLng, b.startLat, b.startLng) <= SAME_PLACE_DEG
      && greatCircleDeg(a.endLat, a.endLng, b.endLat, b.endLng) <= SAME_PLACE_DEG;
    out.sort((a, b) => (a.id < b.id ? -1 : 1));
    for (let i = 0; i < out.length; i += 1) {
      for (let j = 0; j < i; j += 1) {
        if (samePlace(out[j], out[i])) out[i].rank = Math.max(out[i].rank, out[j].rank + 1);
      }
    }
    for (const arc of out) {
      arc.bundleSize = 1 + out.filter((other) => other !== arc && samePlace(other, arc)).length;
      // three-globe's arc rises to 1.125 x its `altitude` at mid-span.
      arc.altitude = clamp(0.42 * (arc.spanDeg * Math.PI) / 180, 0.012, 0.3) * (1 + 0.6 * arc.rank);
      arc.apex = 1.125 * arc.altitude;
    }
    return out;
  }

  /** The beam arc's state for the current timeline selection: null when its
   * beamline had not yet begun then (the arc is not drawn), else the status it is
   * drawn in. A beam that ended before the selected year is drawn, as a completed
   * one, only while it (or an experiment of it) is open, while a baseline row's own status wins over
   * its beamline's: the Hyper-K arm is under construction while the beamline it
   * hangs from is running. */
  function beamStatus(arc) {
    const { beamline } = arc;
    let status = beamline.status || 'active';
    if (timelineMode && beamline.state_segments && beamline.state_segments.length) {
      const present = segmentsPresence(beamline.state_segments);
      if (present) {
        status = present.status;
      } else if (timelineAbsenceReason(beamline.state_segments, filterTimelineState()) === 'ended') {
        // A beam that ended before the selected year is drawn only when it is what is open.
        if (!selection.beamlineIds.has(beamline.id)) return null;
        status = ENDED_STATUSES.has(beamline.status) ? beamline.status : 'completed';
      } else {
        // Not yet built in the selected year: drawn only for the beam a panel is
        // open on, which the panel itself explains.
        return selection.beamlineIds.has(beamline.id) ? 'absent' : null;
      }
    }
    if (arc.baselineStatus) status = arc.baselineStatus;
    return status;
  }

  /** The tube diameter, in degrees of arc, that shows `px` pixels at the current
   * camera altitude (the vertical field of view is 50 degrees). */
  function beamStrokeDeg(px) {
    const height = Math.max(200, container.clientHeight || 700);
    return Math.max(0.004, (px * beamScale * 2 * Math.tan((25 * Math.PI) / 180) * Math.max(currentAltitude, 0.05) * (180 / Math.PI)) / height);
  }

  /** The theme's beam-stroke multiplier (--beam-stroke-scale: 1, and 1.5 in projector
   * mode, whose beams must carry across a lecture hall). */
  function readBeamScale() {
    const value = Number.parseFloat(window.getComputedStyle(document.documentElement).getPropertyValue('--beam-stroke-scale'));
    return Number.isFinite(value) && value > 0 ? value : 1;
  }
  let beamScale = readBeamScale();

  /** Degrees of arc that span `px` pixels on the screen at the current camera altitude
   * (signed, unlike beamStrokeDeg, which is a thickness). */
  function pxToDeg(px) {
    const height = Math.max(200, container.clientHeight || 700);
    return (px * 2 * Math.tan((25 * Math.PI) / 180) * Math.max(currentAltitude, 0.05) * (180 / Math.PI)) / height;
  }

  /** Where an arc is drawn: its baseline's own ends, or, for one of several arcs
   * that leave and land at the same places (T2K's Super-K and Hyper-K arcs), those
   * ends moved sideways so that the bundle fans out into parallel lines BEAM_BUNDLE_
   * SPACING_PX apart on the screen, wherever the camera is. The shift is a few px, which
   * is under the glyph that sits on each end. Also moves the label's anchor. */
  function placeBeamArc(arc) {
    const { trueStart: a, trueEnd: b } = arc;
    let shiftNorth = 0;
    let shiftEast = 0;
    if (arc.bundleSize > 1) {
      const offsetDeg = pxToDeg((arc.rank - (arc.bundleSize - 1) / 2) * BEAM_BUNDLE_SPACING_PX);
      const rad = Math.PI / 180;
      const dLng = lonDelta(b.lng, a.lng) * rad;
      const bearing = Math.atan2(
        Math.sin(dLng) * Math.cos(b.lat * rad),
        Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos(dLng),
      );
      // To the right of the direction of travel.
      shiftNorth = offsetDeg * Math.cos(bearing + Math.PI / 2);
      shiftEast = offsetDeg * Math.sin(bearing + Math.PI / 2);
    }
    const move = (p) => ({
      lat: clamp(p.lat + shiftNorth, -89.5, 89.5),
      lng: p.lng + shiftEast / Math.max(0.05, Math.cos((p.lat * Math.PI) / 180)),
    });
    const from = move(a);
    const to = move(b);
    arc.startLat = from.lat;
    arc.startLng = from.lng;
    arc.endLat = to.lat;
    arc.endLng = to.lng;
    const mid = centreOf([{ lat: from.lat, lon: from.lng }, { lat: to.lat, lon: to.lng }]);
    arc.mid = { lat: mid.lat, lng: mid.lon };
  }

  /** Styles one arc for its status and selection, in place (three-globe reads
   * these back through the accessors set up with the globe). Returns the arc. */
  function styleBeamArc(arc, status) {
    const quiet = status !== 'active';
    const phrase = status === 'absent' ? 'not yet built in the selected year' : beamStatusPhrase(status);
    arc.status = status;
    arc.quiet = quiet;
    arc.statusPhrase = phrase;
    arc.selected = selection.beamlineIds.has(arc.beamline.id);
    arc.flow = !quiet;
    arc.dotted = quiet && FUTURE_BEAM_STATUSES.has(status);
    arc.dashLength = 0.1;
    arc.dashGap = 0.07;
    if (quiet) {
      // Dashes (or dots) of a fixed size on the screen, whatever the length of the arc;
      // an arc too short to carry three of them is drawn solid.
      const lengthPx = Math.max(1, (arc.spanDeg / pxToDeg(1)) * 1.3);
      const dash = arc.dotted ? BEAM_DOT_PX : BEAM_DASH_PX;
      const gap = arc.dotted ? BEAM_DOT_GAP_PX : BEAM_DASH_GAP_PX;
      if (lengthPx < 3 * (dash + gap)) {
        arc.dashLength = 1;
        arc.dashGap = 0;
      } else {
        arc.dashLength = dash / lengthPx;
        arc.dashGap = gap / lengthPx;
      }
    }
    arc.color = quiet ? BEAM_COLOR_QUIET : BEAM_COLOR;
    arc.colorSelected = quiet ? BEAM_COLOR_QUIET_SELECTED : BEAM_COLOR_SELECTED;
    arc.stroke = beamStrokeDeg(quiet ? BEAM_PX_QUIET : BEAM_PX);
    arc.strokeSelected = beamStrokeDeg(quiet ? BEAM_PX_QUIET_SELECTED : BEAM_PX_SELECTED);
    // The glow under a live beam shares its geometry, tooltip and click.
    if (!quiet) {
      const glow = arc.glow || (arc.glow = {
        kind: 'beam-glow', beamline: arc.beamline, dashLength: 1, dashGap: 0, flow: false,
      });
      Object.assign(glow, {
        startLat: arc.startLat,
        startLng: arc.startLng,
        endLat: arc.endLat,
        endLng: arc.endLng,
        altitude: arc.altitude,
        selected: arc.selected,
        color: BEAM_GLOW_COLOR,
        colorSelected: BEAM_GLOW_COLOR_SELECTED,
        stroke: beamStrokeDeg(BEAM_GLOW_PX),
        strokeSelected: beamStrokeDeg(BEAM_GLOW_PX_SELECTED),
      });
    }
    const lines = [`${escapeHtml(arc.beamline.name)}`, `${escapeHtml(arc.fromName)} → ${escapeHtml(arc.toName)}`];
    if (arc.distanceDisplay) lines.push(`${escapeHtml(arc.distanceDisplay)} baseline`);
    if (phrase) lines.push(`<em>${escapeHtml(phrase)}</em>`);
    lines.push(`<small>${escapeHtml(BEAM_ARC_NOTE)}</small>`);
    arc.label = lines.join('<br>');
    if (arc.glow) arc.glow.label = arc.label;
    return arc;
  }

  function makeBeamLabelElement(arc) {
    const outer = document.createElement('div');
    outer.className = 'atlas-beam-label';
    const pill = document.createElement('div');
    pill.className = 'bl-pill';
    pill.setAttribute('role', 'button');
    pill.setAttribute('tabindex', '0');
    const phrase = arc.statusPhrase ? `, ${arc.statusPhrase}` : '';
    const text = `${arc.beamName}: ${arc.nameText}${arc.distanceText ? ` · ${arc.distanceText}` : ''}${arc.statusPhrase ? ` · ${arc.statusPhrase}` : ''}`;
    const aria = `${arc.beamline.name}: ${arc.fromName} to ${arc.toName}`
      + `${arc.distanceDisplay ? `, ${arc.distanceDisplay} baseline` : ''}${phrase}. Press Enter to open the beamline.`;
    pill.setAttribute('aria-label', aria);
    // The arc is lifted off the globe to be seen; say so for whoever it would mislead.
    pill.setAttribute('aria-describedby', BEAM_NOTE_ID);
    pill.title = `${aria.replace(/\. Press Enter.*$/, '')}. ${BEAM_ARC_NOTE}`;
    const long = document.createElement('span');
    long.className = 'bl-long';
    long.textContent = text;
    const short = document.createElement('span');
    short.className = 'bl-short';
    short.textContent = [arc.beamName, arc.distanceText].filter(Boolean).join(' · ');
    pill.appendChild(long);
    pill.appendChild(short);
    const leader = document.createElement('span');
    leader.className = 'bl-leader';
    leader.setAttribute('aria-hidden', 'true');
    // Unseen copies of the two forms, so that declutterLabels can read the true width
    // of either in this engine's own type (a canvas measure leaves out italics, tabular
    // figures and the pill's padding, and a pill wider than measured overlaps its
    // neighbour).
    const measure = (content) => {
      const copy = document.createElement('span');
      copy.className = 'bl-measure';
      copy.setAttribute('aria-hidden', 'true');
      copy.textContent = content;
      return copy;
    };
    const measureLong = measure(text);
    const measureShort = measure(short.textContent);
    outer.appendChild(leader);
    outer.appendChild(pill);
    outer.appendChild(measureLong);
    outer.appendChild(measureShort);
    const open = () => {
      if (onSelect) onSelect({ type: 'beamline', slug: arc.beamline.id.split(':')[1] });
    };
    pill.addEventListener('click', open);
    pill.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    });
    return {
      outer, pill, leader, arc, text, shortText: short.textContent, measureLong, measureShort,
    };
  }

  // --- timeline filtering ---------------------------------------------
  let timelineMode = null; // { kind: 'year', year, month } | { kind: 'range', lo, hi } | null
  // The same selection, shaped for filters.js's statusForTimeline (A3).
  function filterTimelineState() {
    if (!timelineMode) return null;
    return timelineMode.kind === 'year'
      ? { year: timelineMode.year }
      : { range: [Math.floor(timelineMode.lo / 12) + 1950, Math.floor(timelineMode.hi / 12) + 1950] };
  }

  function segmentsPresence(segments) {
    if (!segments || segments.length === 0 || !timelineMode) return null;
    return timelineMode.kind === 'year'
      ? statusAtMonth(segments, timelineMode.month)
      : statusInRange(segments, timelineMode.lo, timelineMode.hi);
  }

  function applyTimelineClasses(el, segments) {
    if (!segments || segments.length === 0 || !timelineMode) {
      el.classList.remove('is-dimmed', 'is-possible', 'is-absent');
      return;
    }
    const result = segmentsPresence(segments);
    if (!result && filtersModule.asksForEnded(segments, filterState, filterTimelineState())) {
      el.classList.remove('is-absent', 'is-possible');
      el.classList.add('is-dimmed');
      return;
    }
    if (!result) {
      el.classList.add('is-absent');
      el.classList.remove('is-dimmed', 'is-possible');
      return;
    }
    el.classList.remove('is-absent');
    el.classList.toggle('is-dimmed', DIMMED_STATUSES.has(result.status));
    el.classList.toggle('is-possible', result.certainty === 'possible');
  }

  // --- the actual render pipeline --------------------------------------
  // Runs only on real state changes (never per animation frame): initial
  // load, a camera zoom, a timeline move, a filter change, or entering/
  // leaving a collaboration. Each run fully replaces htmlElementsData and
  // arcsData with a freshly clustered set sized for the current altitude.
  function rebuildVisibleLayer() {
    lastRebuildAt = performance.now();
    builtLabelPx = readLabelPx();
    markerEls.clear();
    markerMeta.clear();
    const tls = filterTimelineState();

    // ---- facilities: always shown, clustered when zoomed out ----------
    // The selected facility is shown whatever the filters say (its panel is
    // open, so it must be findable) and is never merged into a cluster.
    const passingFacilities = facilityEntities.filter(
      (f) => selection.markerIds.has(f.id)
        || filtersModule.facilityMatchesWithTopics(f.record, filterState, tls, topicIndex),
    );
    const selectedFacilities = passingFacilities.filter((f) => selection.markerIds.has(f.id));
    const clusterableFacilities = selectedFacilities.length
      ? passingFacilities.filter((f) => !selection.markerIds.has(f.id)) : passingFacilities;
    // Facilities also disable clustering outright below FACILITY_CLUSTER_ALTITUDE
    // (see `expandTargetAltitude`, which always zooms cluster-expansion below
    // it) — the `> MIN_CLUSTER_ALTITUDE` guard is redundant here in practice
    // but keeps this condition correct if that gate is ever lowered.
    //
    // A facility that does not exist in the selected year or range is hidden
    // (is-absent), so it must not be counted in, or named by, a cluster either:
    // only the members present in the selection are clustered; the absent ones
    // stay as (hidden) single markers, which is what they are on their own.
    const absentInSelection = (f) => !!timelineMode
      && !!(f.record.state_segments && f.record.state_segments.length)
      && !segmentsPresence(f.record.state_segments)
      && !filtersModule.asksForEnded(f.record.state_segments, filterState, filterTimelineState());
    const presentFacilities = clusterableFacilities.filter((f) => !absentInSelection(f));
    const absentFacilities = clusterableFacilities.filter(absentInSelection);
    const facilityClustered = (currentAltitude >= FACILITY_CLUSTER_ALTITUDE && currentAltitude > MIN_CLUSTER_ALTITUDE)
      ? clusterByRadius(presentFacilities, facilityClusterRadiusDeg(currentAltitude))
      : presentFacilities.map((f) => ({ kind: 'single', lat: f.lat, lon: f.lon, item: f }));
    for (const f of absentFacilities) {
      facilityClustered.push({ kind: 'single', lat: f.lat, lon: f.lon, item: f });
    }
    for (const f of selectedFacilities) {
      facilityClustered.push({ kind: 'single', lat: f.lat, lon: f.lon, item: f });
    }

    // ---- sites: only at medium/close zoom; not clustered (kept
    // individually addressable — see docs/HEP_ATLAS_ARCHITECTURE.md) -----
    const sitesVisibleTier = currentAltitude < SITE_VISIBLE_ALTITUDE;
    // A selected site is drawn at any zoom (it is what the panel is about).
    const passingSites = siteEntities.filter((s) => (
      selection.markerIds.has(s.id)
      || (sitesVisibleTier
        && filtersModule.siteMatches(s.record, filterState, tls, siteExperimentIndex, topicIndex))
    ));

    // ---- institutions: clustered at every zoom (collaboration mode) ---
    const passingInstitutions = institutionEntities.filter(
      (m) => filtersModule.institutionMatches(
        m.record, filterState, institutionCollaborationExperiments, topicIndex,
      ),
    );
    const isSelectedInstitution = (m) => !!selection.institutionId
      && m.record.institution_id === selection.institutionId;
    const clusterableInstitutions = selection.institutionId
      ? passingInstitutions.filter((m) => !isSelectedInstitution(m)) : passingInstitutions;
    const institutionClustered = currentAltitude > MIN_CLUSTER_ALTITUDE
      ? clusterByRadius(clusterableInstitutions, institutionClusterRadiusDeg(currentAltitude))
      : clusterableInstitutions.map((m) => ({ kind: 'single', lat: m.lat, lon: m.lon, item: m }));
    for (const m of passingInstitutions.filter(isSelectedInstitution)) {
      institutionClustered.push({ kind: 'single', lat: m.lat, lon: m.lon, item: m });
    }

    const htmlLayer = [];

    for (const entry of facilityClustered) {
      if (entry.kind === 'single') {
        const { record } = entry.item;
        const info = facilityShape(record.kind);
        // §23 / docs/HEP_ATLAS_ARCHITECTURE.md "certainty ... which the globe
        // hatches": must be known before the glyph is built, since the hatch
        // pattern is baked into the marker's own SVG, not toggled after the
        // fact by a CSS class the way dimming is.
        const presence = segmentsPresence(record.state_segments);
        const uncertain = !!(presence && presence.certainty === 'possible');
        const el = makeMarkerElement({
          id: record.id,
          name: record.name,
          route: { type: 'facility', slug: record.id.split(':')[1] },
          // Sized by how many experiments the facility hosts, so the major
          // laboratories read first.
          size: facilityGlyphSize((record.experiment_ids || []).length),
          shape: info.shape,
          kind: record.kind,
          color: info.color,
          hollow: false,
          hatched: uncertain,
          approximate: entry.item.approximate,
          tier: 'facility',
        });
        markerEls.set(record.id, el);
        // phone.js ranks captions by the same weight, and names a place shortly.
        el.dataset.weight = String((record.experiment_ids || []).length);
        el.dataset.short = phoneName(record);
        // `weight` ranks captions in declutterLabels: a facility that hosts more
        // experiments keeps its name when two would collide.
        markerMeta.set(record.id, {
          segments: record.state_segments, tier: 'facility', weight: (record.experiment_ids || []).length,
        });
        applyTimelineClasses(el, record.state_segments);
        htmlLayer.push({
          id: record.id, lat: entry.lat, lng: entry.lon, altitude: 0.02, el,
        });
      } else {
        const id = `cluster:facility:${entry.items.map((i) => i.id).sort().join('+')}`;
        const marker = makeClusterElement({
          id,
          lat: entry.lat,
          lng: entry.lon,
          tier: 'facility',
          count: entry.items.length,
          names: entry.items.map((i) => i.name),
          expand: (lat, lng) => expandAt(lat, lng, FACILITY_CLUSTER_ALTITUDE),
        });
        markerEls.set(id, marker.el);
        markerMeta.set(id, { segments: null, tier: 'facility', cluster: true, weight: entry.items.length });
        htmlLayer.push(marker);
      }
    }

    for (const site of passingSites) {
      const sitePresence = segmentsPresence(site.record.state_segments);
      const siteUncertain = !!(sitePresence && sitePresence.certainty === 'possible');
      const el = makeMarkerElement({
        id: site.id,
        name: site.record.name,
        // Sites have their own detail panel (routes added with the local-map
        // release), so a site marker opens the site, not its parent facility.
        route: { type: 'site', slug: site.id.split(':')[1] },
        size: 12,
        shape: 'circle',
        color: statusColor(site.record.status),
        hollow: false,
        hatched: siteUncertain,
        approximate: site.approximate,
        tier: 'site',
      });
      el.classList.add('is-site-tier');
      markerEls.set(site.id, el);
      markerMeta.set(site.id, {
        segments: site.record.state_segments, tier: 'site', weight: (siteExperimentIndex.get(site.id) || []).length,
      });
      applyTimelineClasses(el, site.record.state_segments);
      htmlLayer.push({
        id: site.id, lat: site.lat, lng: site.lon, altitude: 0.012, el,
      });
    }

    const instArcs = [];
    for (const entry of institutionClustered) {
      if (entry.kind === 'single') {
        const member = entry.item.record;
        const id = `${institutionCollaborationId}::${member.institution_id}`;
        const hollow = member.render === 'hollow';
        const el = makeMarkerElement({
          id,
          name: member.name,
          route: { type: 'institution', slug: member.institution_id.split(':')[1] },
          size: 9,
          shape: 'circle',
          // An institution has its own hue (atlas.css --institution); amber is the
          // cluster badges' and the selection's.
          color: cssToken('--institution', '#a3b0ff'),
          hollow,
          tier: 'institution',
        });
        el.dataset.collaboration = institutionCollaborationId;
        markerEls.set(id, el);
        markerMeta.set(id, { segments: null, tier: 'institution', weight: 0 });
        htmlLayer.push({
          id, lat: entry.lat, lng: entry.lon, altitude: 0.015, el,
        });
        if (hostCoords) {
          instArcs.push({
            id: `conn:${id}`,
            startLat: hostCoords.lat,
            startLng: hostCoords.lon,
            endLat: entry.lat,
            endLng: entry.lon,
            color: [withAlpha(cssToken('--institution', '#a3b0ff'), 0.55), withAlpha(cssToken('--institution', '#a3b0ff'), 0.05)],
            stroke: 0.25,
            label: `${member.name} ↔ collaboration host`,
          });
        }
      } else {
        const id = `cluster:institution:${institutionCollaborationId}:${entry.items.map((i) => i.record.institution_id).sort().join('+')}`;
        const marker = makeClusterElement({
          id,
          lat: entry.lat,
          lng: entry.lon,
          tier: 'institution',
          count: entry.items.length,
          names: entry.items.map((i) => i.record.name),
          expand: (lat, lng) => expandAt(lat, lng, MIN_CLUSTER_ALTITUDE),
        });
        markerEls.set(id, marker.el);
        markerMeta.set(id, { segments: null, tier: 'institution', cluster: true, weight: entry.items.length });
        htmlLayer.push(marker);
        if (hostCoords) {
          instArcs.push({
            id: `conn:${id}`,
            startLat: hostCoords.lat,
            startLng: hostCoords.lon,
            endLat: entry.lat,
            endLng: entry.lon,
            color: [withAlpha(cssToken('--institution', '#a3b0ff'), 0.55), withAlpha(cssToken('--institution', '#a3b0ff'), 0.05)],
            stroke: 0.25,
            label: `${entry.items.length} institutions ↔ collaboration host`,
          });
        }
      }
    }

    // ---- an institution open outside collaboration mode: one marker of its own ----
    if (selection.point && !htmlLayer.some((d) => isSelectedMarker(d.id))) {
      const id = `focus:${selection.id}`;
      const el = makeMarkerElement({
        id,
        name: selection.point.name,
        route: { type: 'institution', slug: selection.id.split(':')[1] },
        size: 9,
        shape: 'circle',
        color: cssToken('--institution', '#a3b0ff'),
        hollow: false,
        tier: 'institution',
      });
      markerEls.set(id, el);
      markerMeta.set(id, { segments: null, tier: 'institution', weight: 0 });
      htmlLayer.push({ id, lat: selection.point.lat, lng: selection.point.lon, altitude: 0.015, el });
    }

    // ---- captions carry over a rebuild ------------------------------------
    // A rebuild replaces every marker element. Starting the new ones with the
    // caption decisions of the last declutter pass (and unknown facilities
    // hidden until the next pass reveals them) means captions do not flash
    // cluttered for a frame and then disappear. Clusters keep their count.
    for (const [id, el] of markerEls) {
      const meta = markerMeta.get(id);
      if (meta.cluster || meta.tier !== 'facility' || isSelectedMarker(id)) continue;
      const hidden = labelHidden.has(id) ? labelHidden.get(id) : true;
      if (hidden) el.classList.add('is-label-hidden');
    }

    // ---- highlight (topic mode) carries over the rebuild --------------
    if (highlightSet) {
      for (const [id, el] of markerEls) {
        const lit = isHighlighted(id);
        el.classList.toggle('is-highlighted', lit);
        el.classList.toggle('is-muted', !lit);
      }
    }

    // ---- the selected entity's markers (halo + caption, atlas.css) ----------
    // A site that sits under a selected facility's glyph (a facility marker is
    // drawn on its primary site) gets no halo of its own: one ring, not two
    // nested ones, and one caption.
    const selectedFacilityPoints = htmlLayer.filter(
      (d) => markerMeta.get(d.id).tier === 'facility' && !markerMeta.get(d.id).cluster && isSelectedMarker(d.id),
    );
    // Within ~5 km: closer than a facility glyph is wide at the zoom a selection
    // flies to.
    const isUnderSelectedFacility = (d) => selectedFacilityPoints.some(
      (f) => Math.abs(f.lat - d.lat) < 0.05 && Math.abs(lonDelta(f.lng, d.lng)) < 0.05,
    );
    for (const d of htmlLayer) {
      if (!isSelectedMarker(d.id)) continue;
      const el = d.el;
      el.setAttribute('aria-current', 'true');
      const under = markerMeta.get(d.id).tier === 'site' && isUnderSelectedFacility(d);
      if (!under) el.classList.add('is-selected');
      // Timeline: an entity that did not exist in the selected year is hidden
      // (is-absent), but one whose panel is open must stay findable. The panel
      // says why it is not operating; the marker is drawn dimmed.
      if (el.classList.contains('is-absent')) {
        el.classList.remove('is-absent');
        el.classList.add('is-dimmed');
      }
    }

    for (const d of htmlLayer) markerMeta.get(d.id).pos = { lat: d.lat, lng: d.lng };

    // ---- beams: an arc per baseline row, its label riding at mid-arc ------------
    const arcs = [];
    beamEls.clear();
    const beamLayer = [];
    for (const arc of beamArcs) {
      // With a record, a topic or a tour step open, only its own beams are drawn: a long bright
      // line that has nothing to do with it is otherwise the loudest thing on the map.
      if (selection.relatedBeams && !selection.relatedBeams.has(arc.beamline.id)) continue;
      const status = beamStatus(arc);
      if (status == null) continue; // the beamline did not exist in the selected year
      if (!selection.beamlineIds.has(arc.beamline.id)
        && !filtersModule.beamlineMatches(arc.beamline, filterState, tls, atlas, topicIndex)) continue;
      placeBeamArc(arc);
      styleBeamArc(arc, status);
      if (!arc.quiet) arcs.push(arc.glow); // under the beam itself
      arcs.push(arc);
      const parts = makeBeamLabelElement(arc);
      if (arc.selected) parts.outer.classList.add('is-selected');
      if (arc.quiet) parts.outer.classList.add('is-quiet');
      const wasHidden = labelHidden.get(`beam:${arc.id}`);
      if (!arc.selected && wasHidden !== false) parts.outer.classList.add('is-label-hidden');
      beamEls.set(arc.id, parts);
      beamLayer.push({
        id: `beam:${arc.id}`, lat: arc.mid.lat, lng: arc.mid.lng, altitude: arc.apex, el: parts.outer,
      });
    }

    globe.htmlElementsData(htmlLayer.concat(beamLayer));
    // Marker boxes only get their screen positions on the next rendered frame,
    // so caption decluttering waits for it.
    scheduleDeclutter(DECLUTTER_DELAY_MS);

    // ---- arcs: capped to what's actually drawn (never the full roster —
    // only the currently visible/clustered institution markers get an arc).
    // The >INSTITUTION_ARC_THRESHOLD *default*-off behaviour is enforced by
    // app.js resetting the `arcs` URL/UI state when a large collaboration is
    // first entered (isArcsForcedOff()); the toggle itself always reflects
    // and controls what's actually drawn here, so it never lies to the user.
    if (arcsEnabled) arcs.push(...instArcs);
    globe.arcsData(arcs);
  }

  function reapplyTimeline() {
    rebuildVisibleLayer();
  }

  // ---- camera-driven work, throttled -----------------------------------
  // `onZoom` fires for every camera movement — a drag, a damped coast, a
  // programmatic flight — once per animation frame. Re-clustering (a full DOM
  // rebuild) and re-measuring labels at that rate is wasted work, so both run
  // at most every ~100 ms with a trailing call, which always fires after the
  // last movement and so always sees the camera's final position.
  let lastRebuildAt = 0;
  let rebuildTimer = null;
  function scheduleRebuild() {
    if (rebuildTimer) return;
    const wait = Math.max(0, REBUILD_THROTTLE_MS - (performance.now() - lastRebuildAt));
    rebuildTimer = window.setTimeout(() => {
      rebuildTimer = null;
      rebuildVisibleLayer();
    }, wait);
  }

  globe.onZoom(({ altitude }) => {
    if (Math.abs(altitude - currentAltitude) >= 0.01) {
      currentAltitude = altitude;
      scheduleRebuild();
    }
    scheduleDeclutter(DECLUTTER_DELAY_MS);
  });

  // Projector mode (js/classroom.js) thickens the beams through a token; the arcs are
  // WebGL tubes, so they take the new width on the next rebuild.
  document.addEventListener('atlas:themechange', () => {
    beamScale = readBeamScale();
    scheduleRebuild();
  });

  // ---- caption decluttering ---------------------------------------------
  // Facility names are drawn under their glyph. In dense regions (Europe, the
  // US west, Japan) the captions collide with each other and with other
  // markers, so after each camera change we measure what is actually on screen
  // and hide the caption of any marker whose box would overlap one that
  // matters more. Priority: selected > hovered/focused > cluster badge >
  // facilities hosting more experiments > everything else. A hidden caption is
  // `visibility: hidden` (class `is-label-hidden`), never removed: the marker
  // keeps its glyph and its click/focus target, and the caption returns on
  // hover or keyboard focus (atlas.css). Markers on the far side of the globe
  // are display:none (CSS2DRenderer), have no box, and so never take part.
  let declutterTimer = null;
  // marker id -> last decision (true = caption hidden); read by the next rebuild.
  const labelHidden = new Map();
  // A request is never dropped. One that arrives while a pass is already waiting (a
  // flight asks every frame, a rebuild replaces the markers a waiting pass was going to
  // measure) makes that pass be followed by another, so the last word is always spoken
  // by a pass that began after the last change. A pass is also followed by another when
  // the camera had moved since the one before it (a coast that never raised a request of
  // its own) and when a marker or beam it should have placed had no screen position yet.
  let declutterAgain = false;
  let declutterFollowUps = 0;
  let lastPassView = '';
  const DECLUTTER_MAX_FOLLOW_UPS = 30;
  const CROWD_LIMB_FRACTION = 0.7; // of the angle to the horizon
  const GREAT_LAB_EXPERIMENTS = 10; // a facility hosting this many is always worth a name
  function viewKey() {
    const pov = globe.pointOfView();
    return `${pov.lat.toFixed(3)},${pov.lng.toFixed(3)},${pov.altitude.toFixed(4)}|${insetKey}|${container.clientWidth}x${container.clientHeight}|${readLabelPx()}`;
  }
  function scheduleDeclutter(delay = DECLUTTER_DELAY_MS) {
    declutterFollowUps = 0;
    armDeclutter(delay);
  }
  function armDeclutter(delay) {
    drawSchedule.wake(); // the pass measures markers where a drawn frame has put them
    if (declutterTimer) {
      declutterAgain = true;
      return;
    }
    declutterAgain = false;
    declutterTimer = window.setTimeout(() => {
      // CSS2DRenderer attaches and positions a marker on a rendered frame, so
      // measure two animation frames from now: by then the globe's own loop has
      // drawn at least once since whatever scheduled this (a rebuild's fresh
      // markers have no screen position until it has).
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
        declutterTimer = null;
        const askedMeanwhile = declutterAgain;
        declutterAgain = false;
        // The caption type size was changed (projector mode, a wider window): the
        // cluster badges are sized after it, so rebuild them first; the rebuild asks for
        // its own pass.
        if (readLabelPx() !== builtLabelPx && markerEls.size) {
          rebuildVisibleLayer();
          return;
        }
        const { pending } = declutterLabels();
        const view = viewKey();
        const moved = view !== lastPassView;
        lastPassView = view;
        if ((askedMeanwhile || moved || pending) && declutterFollowUps < DECLUTTER_MAX_FOLLOW_UPS) {
          declutterFollowUps += 1;
          armDeclutter(delay);
        }
      }));
    }, delay);
  }

  const LABEL_PAD = 1; // px of breathing room between captions (each side)
  function padded(r) {
    return {
      left: r.left - LABEL_PAD, top: r.top - LABEL_PAD, right: r.right + LABEL_PAD, bottom: r.bottom + LABEL_PAD,
    };
  }
  function overlaps(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }
  function boxAt(cx, cy, w, h) {
    return padded({
      left: cx - w / 2, top: cy - h / 2, right: cx + w / 2, bottom: cy + h / 2,
    });
  }
  /** A rectangle against a circle (a selection ring). */
  function hitsCircle(rect, cx, cy, radius) {
    const nx = Math.min(Math.max(cx, rect.left), rect.right);
    const ny = Math.min(Math.max(cy, rect.top), rect.bottom);
    return (nx - cx) ** 2 + (ny - cy) ** 2 < radius * radius;
  }

  // The selection halo reaches this far past the glyph's edge (atlas.css).
  const RING_REACH = 12;

  /** Centres, relative to an anchor, at which a `w` x `h` caption can sit clear of
   * a circle of radius `r` around it: the usual place first, then the other sides,
   * the corners, and finally columns stacked further out. */
  function captionOffsets(r, w, h, preferAbove) {
    const gap = 2;
    const step = h + 3;
    const down = r + gap + h / 2;
    const up = -down;
    const side = r + gap + w / 2;
    const diagX = r * 0.72 + w / 2;
    const diagY = r * 0.72 + h / 2;
    const list = preferAbove
      ? [[0, up], [0, down], [side, 0], [-side, 0], [diagX, -diagY], [-diagX, -diagY], [diagX, diagY], [-diagX, diagY]]
      : [[0, down], [0, up], [side, 0], [-side, 0], [diagX, diagY], [-diagX, diagY], [diagX, -diagY], [-diagX, -diagY]];
    for (let k = 1; k <= 6; k += 1) {
      const lift = k * step;
      const above = [[0, up - lift], [side, -lift], [-side, -lift]];
      const below = [[0, down + lift], [side, lift], [-side, lift]];
      list.push(...(preferAbove ? [...above, ...below] : [...below, ...above]));
    }
    return list;
  }

  /** Where the caption of a selected marker or beam goes: the first of the
   * candidate places that is on the stage and clear of every caption already
   * placed and every selection ring; a first pass also keeps clear of the other
   * facilities' glyphs, a second gives that up before giving up the caption. */
  function placeCaption({
    cx, cy, radius, w, h, preferAbove, stage, placed, rings, glyphs, strict = false,
  }) {
    const inStage = (r) => r.left >= stage.left + 2 && r.right <= stage.right - 2
      && r.top >= stage.top + 2 && r.bottom <= stage.bottom - 2;
    const offsets = captionOffsets(radius, w, h, preferAbove);
    for (const clearOfGlyphs of strict ? [true] : [true, false]) {
      for (let i = 0; i < offsets.length; i += 1) {
        let [dx, dy] = offsets[i];
        let box = boxAt(cx + dx, cy + dy, w, h);
        // A caption wider than the room beside its marker (a phone) slides along
        // the row until it is on the stage; its leader line ties it back.
        let slid = false;
        if (box.left < stage.left + 2 && w <= stage.width - 4) {
          dx += stage.left + 2 - box.left;
          slid = true;
        } else if (box.right > stage.right - 2 && w <= stage.width - 4) {
          dx -= box.right - (stage.right - 2);
          slid = true;
        }
        if (slid) box = boxAt(cx + dx, cy + dy, w, h);
        if (!inStage(box)) continue;
        if (placed.some((r) => overlaps(box, r))) continue;
        if (rings.some((ring) => hitsCircle(box, ring.cx, ring.cy, ring.r))) continue;
        if (clearOfGlyphs && glyphs.some((g) => overlaps(box, g))) continue;
        return {
          dx, dy, index: i, moved: i > 0 || slid, box,
        };
      }
    }
    return null;
  }

  /** Places the captions and beam labels that should be shown and hides the rest.
   * Returns `{ pending }`: how many selected markers and selected beams that are on
   * the near side of the globe had no screen position yet (their element was only
   * just built), so that the caller measures again. */
  function declutterLabels() {
    let pending = 0;
    if (!markerEls.size && !beamEls.size) return { pending };
    const stage = container.getBoundingClientRect();
    if (!stage.width || !stage.height) return { pending };
    const items = [];
    const hide = new Map(); // element -> true/false (marker) or { hidden, ... } (beam)
    const pov = globe.pointOfView();
    const horizonDeg = (Math.acos(1 / (1 + pov.altitude)) * 180) / Math.PI;
    const limbDeg = LIMB_LABEL_FRACTION * horizonDeg;
    const onNearSide = (at) => !!at && greatCircleDeg(pov.lat, pov.lng, at.lat, at.lng) < horizonDeg * 0.97;
    // ---- reads only (no style writes until every box is measured) ----------
    for (const [id, el] of markerEls) {
      const meta = markerMeta.get(id) || {};
      // A marker on the far side of the globe is never attached (or is
      // display:none): no box, so it takes no part.
      if (!el.isConnected || !el.style.transform) {
        if (el.classList.contains('is-selected') && onNearSide(meta.pos)) pending += 1;
        continue;
      }
      const glyph = el.getBoundingClientRect();
      if (!glyph.width && !glyph.height) continue;
      if (glyph.right < stage.left || glyph.left > stage.right
        || glyph.bottom < stage.top || glyph.top > stage.bottom) continue; // off screen
      const selected = el.classList.contains('is-selected');
      const hovered = el.matches(':hover') || el === document.activeElement;
      const cluster = !!meta.cluster;
      const labelled = selected || hovered || cluster || (meta.tier === 'facility' && pov.altitude < LABEL_ALTITUDE);
      // A facility that is not named at this height has its caption hidden; hover and
      // keyboard focus still show it (atlas.css).
      if (!labelled && meta.tier === 'facility') hide.set(el, true);
      const label = labelled ? el.querySelector('.atlas-marker-label') : null;
      const nearLimb = !!meta.pos
        && greatCircleDeg(pov.lat, pov.lng, meta.pos.lat, meta.pos.lng) > limbDeg;
      items.push({
        type: 'marker',
        nearLimb,
        limb: meta.pos ? greatCircleDeg(pov.lat, pov.lng, meta.pos.lat, meta.pos.lng) / horizonDeg : 0,
        el, selected, hovered, cluster, meta, glyph: padded(glyph),
        cx: glyph.left + glyph.width / 2,
        cy: glyph.top + glyph.height / 2,
        half: glyph.width / 2,
        // A hidden caption keeps its box (visibility), so it can be re-measured.
        label: label ? padded(label.getBoundingClientRect()) : null,
        // Natural size, unaffected by where the caption currently sits.
        labelSize: label ? { w: label.offsetWidth, h: label.offsetHeight } : null,
        leader: selected ? el.querySelector('.atlas-marker-leader') : null,
        name: el.dataset.id,
      });
    }
    for (const [id, parts] of beamEls) {
      const { arc } = parts;
      if (!parts.pill.getClientRects().length) { // far side of the globe, or not drawn yet
        if (arc.selected && onNearSide(arc.mid)) pending += 1;
        continue;
      }
      const anchor = parts.outer.getBoundingClientRect();
      const a = globe.getScreenCoords(arc.startLat, arc.startLng, 0);
      const b = globe.getScreenCoords(arc.endLat, arc.endLng, 0);
      const lengthPx = Math.hypot(a.x - b.x, a.y - b.y);
      const hovered = parts.pill.matches(':hover') || parts.pill === document.activeElement;
      // The pill's true size in either form, from its unseen copies (they are laid
      // out like the pill itself, so they carry its type, italics and padding).
      const longBox = parts.measureLong.getBoundingClientRect();
      const shortBox = parts.measureShort.getBoundingClientRect();
      const longW = longBox.width;
      const shortW = shortBox.width;
      const pillH = shortBox.height;
      if (!longW || !shortW || !pillH) { pending += 1; continue; }
      items.push({
        type: 'beam',
        name: `beam:${id}`,
        parts,
        selected: arc.selected,
        hovered,
        cluster: false,
        meta: { weight: 1e6 - arc.rank },
        cx: anchor.left,
        cy: anchor.top,
        lengthPx,
        longW,
        shortW,
        pillH,
        label: null,
        glyph: null,
      });
    }
    // ---- decide ------------------------------------------------------------
    const rank = (it) => {
      if (it.type === 'beam') return it.selected ? -1 : it.hovered ? 1 : 2.5;
      return it.selected ? (it.meta.tier === 'facility' ? 0 : 0.5) : it.hovered ? 1 : it.cluster ? 2 : 3;
    };
    const order = items.slice().sort((a, b) => (
      rank(a) - rank(b)
      || (b.meta.weight || 0) - (a.meta.weight || 0)
      || (a.name < b.name ? -1 : 1)
    ));
    // Toward the limb the globe turns away and symbols that are apart on the ground are
    // drawn on top of one another. There the lesser of two is put away until the globe is
    // turned (is-crowded): rings before symbols, then the place that hosts more.
    const markerItems = items.filter((it) => it.type === 'marker');
    // With a topic open, a lit place never gives way to a dimmed one.
    const standing = (it) => (it.selected || it.hovered ? 0
      : (it.cluster ? 1 : it.meta.tier === 'facility' ? 2 : 3)
        + (highlightSet && !it.el.classList.contains('is-highlighted') ? 3 : 0));
    const kept = [];
    const crowded = new Set();
    for (const it of markerItems.slice().sort((a, b) => standing(a) - standing(b)
      || (b.meta.weight || 0) - (a.meta.weight || 0) || (a.name < b.name ? -1 : 1))) {
      const covered = standing(it) > 0 && kept.some((other) => Math.max(it.limb, other.limb) > CROWD_LIMB_FRACTION
        && Math.hypot(it.cx - other.cx, it.cy - other.cy) < 0.8 * (it.half + other.half));
      if (covered) crowded.add(it); else kept.push(it);
    }
    // A caption keeps clear of every facility symbol and ring on screen but its own.
    const obstacles = kept.filter((it) => it.cluster || it.meta.tier === 'facility' || it.selected);
    const glyphBoxes = obstacles.map((o) => o.glyph);
    const rings = markerItems.filter((it) => it.selected).map((it) => ({
      cx: it.cx, cy: it.cy, r: it.half + RING_REACH,
    }));
    const placed = [];
    const moves = new Map(); // element -> placement of a selected caption
    const shifted = new Map(); // element -> placement of another caption away from its usual place
    // LABEL_BUDGET (spec §70) caps how many captions are on screen at once;
    // clusters, the selection and the hovered marker are always inside it.
    let budgetLeft = LABEL_BUDGET;
    const beamDecisions = [];
    const beamIsSubject = items.some((it) => it.type === 'beam' && it.selected);
    for (const it of order) {
      if (it.type === 'beam') {
        const decision = { it, hidden: true, short: true };
        beamDecisions.push(decision);
        const idle = !it.selected && !it.hovered;
        // While a beam is the subject, the other beams' labels stay out of its way
        // (hover or focus still brings one up).
        // High up, a beam is named only on hover, focus or selection. Its pill then stays
        // focusable but unseen (is-resting, globe.css), so the keyboard still reaches it.
        decision.resting = idle && pov.altitude >= LABEL_ALTITUDE;
        if (decision.resting) continue;
        if (idle && (it.lengthPx < Math.max(BEAM_LABEL_MIN_PX, it.shortW * 0.9) || budgetLeft <= 0 || beamIsSubject)) continue;
        // The full name when the arc is long enough to carry it (or the beam is the
        // one a panel is open for), else the distance alone: a short label is tried
        // before a long one is given up.
        const forms = [];
        if (it.selected || it.lengthPx >= it.longW * 0.85) forms.push({ short: false, w: it.longW });
        forms.push({ short: true, w: it.shortW });
        for (const form of forms) {
          const spot = placeCaption({
            cx: it.cx,
            cy: it.cy,
            radius: 5,
            w: form.w,
            h: it.pillH,
            preferAbove: true,
            stage,
            placed,
            // The halo of a selected marker is decoration: a beam label may lie over
            // it, but never over a glyph.
            rings: [],
            glyphs: glyphBoxes,
          });
          // An unselected label keeps to its own place (above, below or beside its arc) or is
          // dropped; only a selected one is moved about to find room.
          if (!spot || (idle && spot.index > 3)) continue;
          decision.hidden = false;
          decision.short = form.short;
          decision.spot = spot;
          placed.push(spot.box);
          budgetLeft -= 1;
          break;
        }
        continue;
      }
      if (!it.label || crowded.has(it)) continue;
      if (it.selected) {
        // Selected captions (an experiment selects every site and facility it
        // uses) never overlap: each takes the first free place around its ring,
        // joined to it by a leader line when it is not the usual one below.
        const spot = placeCaption({
          cx: it.cx,
          cy: it.cy,
          radius: it.half + RING_REACH,
          w: it.labelSize.w,
          h: it.labelSize.h,
          preferAbove: false,
          stage,
          placed,
          rings,
          glyphs: glyphBoxes.filter((g) => g !== it.glyph),
        });
        if (!spot) { hide.set(it.el, true); continue; }
        placed.push(spot.box);
        moves.set(it.el, { it, spot });
        hide.set(it.el, false);
        budgetLeft -= 1;
        continue;
      }
      if (it.hovered || it.cluster) {
        // The hovered marker and cluster badges are never hidden.
        placed.push(it.label);
        hide.set(it.el, false);
        budgetLeft -= 1;
        continue;
      }
      if (budgetLeft <= 0 || it.nearLimb) { hide.set(it.el, true); continue; }
      // Below the symbol, else above or beside it, wherever it is clear; else not at all.
      const spot = placeCaption({
        cx: it.cx,
        cy: it.cy,
        radius: it.half,
        w: it.labelSize.w,
        h: it.labelSize.h,
        preferAbove: false,
        stage,
        placed,
        rings,
        glyphs: glyphBoxes.filter((g) => g !== it.glyph),
        strict: true,
      });
      // (index 0 is the usual place; 1 to 7 are above, the sides and the corners. Further
      // out, joined by a line, only for a great laboratory: CERN is not left unnamed.)
      if (!spot || (spot.index > 7 && (it.meta.weight || 0) < GREAT_LAB_EXPERIMENTS)) { hide.set(it.el, true); continue; }
      hide.set(it.el, false);
      if (spot.moved) shifted.set(it.el, spot);
      placed.push(spot.box);
      budgetLeft -= 1;
    }

    // ---- writes ------------------------------------------------------------
    for (const [el, hidden] of hide) {
      labelHidden.set(el.dataset.id, hidden);
      if (el.classList.contains('is-label-hidden') !== hidden) el.classList.toggle('is-label-hidden', hidden);
    }
    for (const it of markerItems) {
      it.el.classList.toggle('is-crowded', crowded.has(it));
      if (it.selected) { it.el.classList.remove('is-label-moved'); continue; }
      const spot = shifted.get(it.el);
      it.el.classList.toggle('is-label-moved', !!spot);
      if (spot) {
        it.el.style.setProperty('--label-x', `${spot.dx.toFixed(1)}px`);
        it.el.style.setProperty('--label-y', `${spot.dy.toFixed(1)}px`);
      }
      const leader = it.el.querySelector('.atlas-marker-leader');
      if (spot && spot.index > 7) applyLeader(it.el, leader, spot, it.half, it.cx, it.cy);
      else it.el.classList.remove('has-label-offset');
    }
    for (const [el, { it, spot }] of moves) {
      el.style.setProperty('--label-x', `${spot.dx.toFixed(1)}px`);
      el.style.setProperty('--label-y', `${spot.dy.toFixed(1)}px`);
      applyLeader(el, it.leader, spot, it.half + RING_REACH - 3, it.cx, it.cy);
    }
    for (const { it, hidden, short, spot, resting } of beamDecisions) {
      const { outer, pill, leader } = it.parts;
      outer.classList.toggle('is-resting', !!resting);
      labelHidden.set(it.name, hidden);
      if (outer.classList.contains('is-label-hidden') !== hidden) outer.classList.toggle('is-label-hidden', hidden);
      if (outer.classList.contains('is-short') !== short) outer.classList.toggle('is-short', short);
      if (spot) {
        pill.style.setProperty('--bx', `${spot.dx.toFixed(1)}px`);
        pill.style.setProperty('--by', `${spot.dy.toFixed(1)}px`);
        applyLeader(outer, leader, spot, 4, it.cx, it.cy);
      }
    }
    return { pending };
  }

  /** Draws (or clears) the leader line from an anchor out to the caption placed at
   * `spot`, starting `start` px out from the anchor along the way. */
  function applyLeader(host, leader, spot, start, cx, cy) {
    if (!leader) return;
    const nx = Math.min(Math.max(cx, spot.box.left + LABEL_PAD), spot.box.right - LABEL_PAD);
    const ny = Math.min(Math.max(cy, spot.box.top + LABEL_PAD), spot.box.bottom - LABEL_PAD);
    const dx = nx - cx;
    const dy = ny - cy;
    const distance = Math.hypot(dx, dy);
    const length = distance - start;
    // The caption sits in its usual place (or touches the ring): no line needed.
    if (!spot.moved || length < 5) {
      host.classList.remove('has-label-offset');
      return;
    }
    const angle = Math.atan2(dy, dx);
    leader.style.width = `${length.toFixed(1)}px`;
    leader.style.transform = `translate(${(Math.cos(angle) * start).toFixed(1)}px, ${(Math.sin(angle) * start).toFixed(1)}px) rotate(${angle.toFixed(4)}rad)`;
    host.classList.add('has-label-offset');
  }

  // ---- selection: which markers an open panel stands for, and where to look
  const facilitiesBySite = new Map();
  for (const facility of Object.values(atlas.facilities || {})) {
    if (!facility.primary_site_id) continue;
    const list = facilitiesBySite.get(facility.primary_site_id) || [];
    list.push(facility.id);
    facilitiesBySite.set(facility.primary_site_id, list);
  }

  /** Whether the highlight set (a topic's facilities and sites) covers a marker.
   * A cluster stands for several markers — its id lists them, `cluster:<tier>:
   * <id>+<id>…` — so it is lit when any of them is, rather than muted over the
   * very facility being pointed at. */
  function isHighlighted(id) {
    if (!highlightSet) return false;
    if (highlightSet.has(id)) return true;
    if (!id.startsWith('cluster:')) return false;
    return id.replace(/^cluster:[^:]+:/, '').split('+').some((member) => highlightSet.has(member));
  }

  function isSelectedMarker(id) {
    return selection.markerIds.has(id)
      || (!!selection.institutionId && id.endsWith(`::${selection.institutionId}`));
  }

  function facilityAnchor(facilityId) {
    const facility = atlas.facilities && atlas.facilities[facilityId];
    return facility ? siteCoords(facility.primary_site_id) : null;
  }

  /** The markers and camera target for an entity id (`facility:fermilab`,
   * `experiment:dune`, ...). An entity with no place on the globe — a person,
   * a result, a topic — resolves to an empty selection: nothing highlighted
   * and nowhere to fly. A facility's marker sits on its primary site, so a
   * site that hosts a facility highlights that facility's marker too: it is
   * the glyph a person can actually see there. */
  function resolveSelection(id, point = null) {
    const out = {
      point,
      id, markerIds: new Set(), beamlineIds: new Set(), institutionId: null, anchor: null, altitude: FOCUS_ALTITUDE,
    };
    if (!id) return out;
    const record = index.get(id);
    // The beams a panel is about: a beamline's own, or those an experiment uses
    // (the link is stored on both records, so either one counts).
    if (id.startsWith('beamline:') && atlas.beamlines && atlas.beamlines[id]) out.beamlineIds.add(id);
    if (id.startsWith('experiment:')) {
      for (const beamline of Object.values(atlas.beamlines || {})) {
        if ((beamline.experiment_ids || []).includes(id) || (record && (record.beamline_ids || []).includes(beamline.id))) {
          out.beamlineIds.add(beamline.id);
        }
      }
    }
    const addSite = (siteId) => {
      if (!siteId || !atlas.sites || !atlas.sites[siteId]) return;
      out.markerIds.add(siteId);
      for (const facilityId of facilitiesBySite.get(siteId) || []) out.markerIds.add(facilityId);
    };
    const addFacility = (facilityId) => {
      if (facilityId && atlas.facilities && atlas.facilities[facilityId]) out.markerIds.add(facilityId);
    };
    switch (id.split(':')[0]) {
      case 'facility':
        addFacility(id);
        out.anchor = facilityAnchor(id);
        break;
      case 'site':
        addSite(id);
        out.anchor = siteCoords(id);
        break;
      case 'experiment': {
        if (!record) break;
        const host = (record.facility_roles || []).find((r) => r.role === 'host');
        (record.site_ids || []).forEach(addSite);
        (record.facility_ids || []).forEach(addFacility);
        out.anchor = (host && facilityAnchor(host.facility_id))
          || (record.site_ids || []).map(siteCoords).find(Boolean)
          || (record.facility_ids || []).map(facilityAnchor).find(Boolean) || null;
        break;
      }
      case 'detector': {
        if (!record) break;
        const siteIds = (record.placements || []).map((p) => p.site_id).filter(Boolean);
        siteIds.forEach(addSite);
        out.anchor = siteIds.map(siteCoords).find(Boolean) || null;
        break;
      }
      case 'accelerator':
        if (!record) break;
        addSite(record.site_id);
        addFacility(record.facility_id);
        out.anchor = siteCoords(record.site_id) || facilityAnchor(record.facility_id);
        break;
      case 'beamline': {
        if (!record) break;
        const siteIds = [...(record.near_detector_site_ids || []), ...(record.far_detector_site_ids || [])];
        addFacility(record.facility_id);
        siteIds.forEach(addSite);
        out.anchor = siteIds.map(siteCoords).find(Boolean) || facilityAnchor(record.facility_id);
        break;
      }
      case 'collaboration':
        if (!record) break;
        addSite(record.host_site_id);
        addFacility(record.host_facility_id);
        out.anchor = siteCoords(record.host_site_id) || facilityAnchor(record.host_facility_id);
        break;
      case 'institution': {
        out.institutionId = id;
        const member = institutionEntities.find((m) => m.record.institution_id === id);
        out.anchor = member ? { lat: member.lat, lon: member.lon } : point && { lat: point.lat, lon: point.lon };
        // Its own marker, drawn where no collaboration's roster already draws one.
        if (point) out.markerIds.add(`focus:${id}`);
        break;
      }
      default:
        break;
    }
    // A beam selection frames the whole baseline, centred between its ends.
    if (out.beamlineIds.size) {
      const ends = [];
      for (const beamlineId of out.beamlineIds) {
        for (const baseline of atlas.beamlines[beamlineId].baselines || []) {
          const from = siteCoords(baseline.from_site_id);
          const to = siteCoords(baseline.to_site_id);
          const km = baselineKm(baseline.distance);
          if (!from || !to || (km != null && km < BEAM_MIN_KM)) continue;
          ends.push({ lat: from.lat, lon: from.lon }, { lat: to.lat, lon: to.lon });
        }
      }
      if (ends.length) {
        const middle = centreOf(ends);
        let span = 0;
        for (const a of ends) for (const b of ends) span = Math.max(span, greatCircleDeg(a.lat, a.lon, b.lat, b.lon));
        out.anchor = { lat: middle.lat, lon: middle.lon };
        out.altitude = clamp(span * BEAM_FOCUS_ALTITUDE_PER_DEG, BEAM_FOCUS_ALTITUDE_MIN, FOCUS_ALTITUDE_WIDE);
        return out;
      }
    }
    if (out.anchor) {
      let spread = 0;
      for (const markerId of out.markerIds) {
        const at = atlas.sites && atlas.sites[markerId] ? siteCoords(markerId) : facilityAnchor(markerId);
        if (at) spread = Math.max(spread, angularDistDeg(out.anchor.lat, out.anchor.lon, at.lat, at.lon));
      }
      out.altitude = spread > FOCUS_WIDE_SPREAD_DEG ? FOCUS_ALTITUDE_WIDE : FOCUS_ALTITUDE;
    }
    return out;
  }

  /** Flies the camera to the selection (~1 s, or an instant jump under
   * prefers-reduced-motion). Auto-rotation is switched off first: left on, it
   * keeps turning the globe under the flight and the facility drifts away. */
  function flyToSelection() {
    const { anchor, altitude } = selection;
    if (!anchor) return;
    stopAutoRotate();
    endViewRequest(true); // the subject changed: ease back to the centre of the view
    globe.pointOfView(
      { lat: anchor.lat, lng: anchor.lon, altitude },
      reducedMotion() ? 0 : FOCUS_FLIGHT_MS,
    );
  }

  /** The part of the stage a fitted view may use, as fitView wants it: clear of a
   * phone's sheet, with room round the edges for a glyph and its caption. */
  function freeBox() {
    const width = container.clientWidth - coveredLeft();
    const height = container.clientHeight;
    const free = height - coveredBottom();
    // A ring stands above the place it is drawn for: on a large stage there is room to spare.
    const edge = container.clientWidth >= 900 ? 64 : 40;
    return {
      height,
      halfW: width / 2 - Math.min(edge, width * 0.12),
      halfH: free / 2 - Math.min(edge, free * 0.2),
    };
  }

  function highlightPoints() {
    const points = [];
    for (const id of highlightSet || []) {
      const at = atlas.sites && atlas.sites[id] ? siteCoords(id) : facilityAnchor(id);
      if (at) points.push({ lat: at.lat, lon: at.lon });
    }
    return points;
  }

  /** Flies the camera to the places the current highlight (a topic's
   * facilities and sites) is about: all of them on the free stage, or a whole-Earth
   * view when they span too much of the globe (see frameFor). Framed again when the
   * stage changes size (the record's panel opening). Instant under
   * prefers-reduced-motion. */
  function fitHighlight() {
    const points = highlightPoints();
    if (!points.length) return;
    const view = frameFor(points, freeBox());
    stopAutoRotate();
    endViewRequest(true);
    viewRequest = {
      view, offset: { x: 0, y: 0 }, clearOf: null, held: true, altitude: view.altitude, points,
    };
    if (reducedMotion()) currentAltitude = view.altitude;
    globe.pointOfView(
      { lat: view.lat, lng: view.lng, altitude: view.altitude },
      reducedMotion() ? 0 : FOCUS_FLIGHT_MS,
    );
    if (reducedMotion()) rebuildVisibleLayer();
  }

  // ---- a panel laid over the bottom of the stage ---------------------------
  // On a phone the detail panel is a fixed bottom sheet over the globe. The
  // camera looks at the middle of the *canvas*, so a selected marker lands
  // right under the sheet. A projection offset moves the centre of the view up
  // by half of what the sheet covers, so the camera target sits in the middle
  // of the part that is still visible. Desktop panels are grid columns (the
  // canvas itself shrinks) or sit inside the stage, so nothing is covered.
  let insetKey = '';
  // Where showView's caller wants its subject, as a pixel shift of the view centre
  // (positive x: to the right; positive y: down), on top of the bottom-sheet inset.
  let framing = { x: 0, y: 0 };
  let framingTween = 0;
  function coveredBottom() {
    const stage = container.getBoundingClientRect();
    let covered = 0;
    for (const el of coverElements) {
      if (!el || el.getClientRects().length === 0) continue; // display:none
      if (window.getComputedStyle(el).position !== 'fixed') continue;
      const top = el.getBoundingClientRect().top;
      if (top < stage.bottom) covered = Math.max(covered, stage.bottom - Math.max(top, stage.top));
    }
    // Never push the view centre past the point where little globe would be
    // left on screen.
    return Math.min(covered, stage.height * 0.7);
  }
  /** How many px of the stage's left side a panel lies over (the lists, the Start card on a
   * laptop or projector), so that the globe can stand clear of it. A view asked to clear
   * that very element (showView's `clearOf`) accounts for it itself. */
  function coveredLeft() {
    const stage = container.getBoundingClientRect();
    let covered = 0;
    for (const el of sideElements) {
      if (!el || el.getClientRects().length === 0) continue;
      if (viewRequest && viewRequest.clearOf === el) continue;
      const box = el.getBoundingClientRect();
      const beside = box.width < stage.width * 0.7 && box.left <= stage.left + 80
        && Math.min(box.bottom, stage.bottom) - Math.max(box.top, stage.top) > stage.height * 0.4;
      if (beside) covered = Math.max(covered, box.right - stage.left);
    }
    return Math.max(0, Math.min(covered, stage.width * 0.5));
  }
  // While a phone's sheet leaves the globe a strip this short, the markers are
  // reduced to their glyphs: a world of captions and cluster counts in a 150 px strip
  // is a pile of overprinted numbers (the sheet itself names what is selected).
  const SHORT_STRIP_PX = 220;
  function syncStripClass() {
    const visible = container.clientHeight - coveredBottom();
    container.classList.toggle('is-short-strip', visible > 0 && visible < SHORT_STRIP_PX);
  }
  function applyViewInset(width, height) {
    const inset = Math.round(coveredBottom());
    const side = Math.round(coveredLeft());
    // globe.gl's own `globeOffset` moves the picture by this many pixels (right, down)
    // and keeps doing so through resizes and the library's own start-up digest, which
    // clear a view window set on the camera directly. A bottom sheet moves the picture
    // up by half of what it covers, so its subject sits mid-way in what is left.
    const shiftX = Math.round(framing.x + side / 2);
    const shiftY = Math.round(framing.y - inset / 2);
    const key = `${width}x${height}:${shiftX},${shiftY}`;
    if (key === insetKey) return;
    insetKey = key;
    globe.globeOffset([shiftX, shiftY]);
    scheduleDeclutter(DECLUTTER_DELAY_MS);
  }

  /** Eases the framing shift to `target` over `ms` (at once when 0, or under
   * prefers-reduced-motion). */
  function moveFraming(target, ms) {
    window.cancelAnimationFrame(framingTween);
    framingTween = 0;
    const from = { ...framing };
    if (!ms || reducedMotion() || (Math.abs(target.x - from.x) < 0.5 && Math.abs(target.y - from.y) < 0.5)) {
      framing = { ...target };
      applyViewInset(globe.width(), globe.height());
      return;
    }
    const start = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - start) / ms);
      const e = p < 0.5 ? 2 * p * p : 1 - ((-2 * p + 2) ** 2) / 2;
      framing = { x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e };
      applyViewInset(globe.width(), globe.height());
      framingTween = p < 1 ? window.requestAnimationFrame(step) : 0;
    };
    framingTween = window.requestAnimationFrame(step);
  }

  /** The pixel shift that puts the middle of the stage's free part at the centre
   * of the view, for an element laid over the stage (the Start-here card): a sheet
   * spanning the stage's width frees the other end; a panel spanning its height
   * frees the other side; a card floating at one side is judged by the nearest
   * edge it hangs from. An element that does not overlap the stage (a phone sheet
   * that shrinks the stage instead of covering it) shifts nothing. */
  function clearanceShift(element) {
    if (!element || element.getClientRects().length === 0) return { x: 0, y: 0 };
    const stage = container.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    const ox = Math.min(box.right, stage.right) - Math.max(box.left, stage.left);
    const oy = Math.min(box.bottom, stage.bottom) - Math.max(box.top, stage.top);
    if (!(ox > 0 && oy > 0) || !stage.width || !stage.height) return { x: 0, y: 0 };
    const limit = (v, size) => clamp(v, -0.35 * size, 0.35 * size);
    const above = box.top + box.height / 2 < stage.top + stage.height / 2;
    const leftOf = box.left + box.width / 2 < stage.left + stage.width / 2;
    if (ox >= 0.9 * stage.width) {
      return { x: 0, y: limit(above ? (box.bottom - stage.top) / 2 : -(stage.bottom - box.top) / 2, stage.height) };
    }
    if (oy >= 0.9 * stage.height) {
      return { x: limit(leftOf ? (box.right - stage.left) / 2 : -(stage.right - box.left) / 2, stage.width), y: 0 };
    }
    const gaps = [
      ['left', box.left - stage.left], ['right', stage.right - box.right],
      ['top', box.top - stage.top], ['bottom', stage.bottom - box.bottom],
    ].sort((a, b) => a[1] - b[1]);
    switch (gaps[0][0]) {
      case 'left': return { x: limit((box.right - stage.left) / 2, stage.width), y: 0 };
      case 'right': return { x: limit(-(stage.right - box.left) / 2, stage.width), y: 0 };
      case 'top': return { x: 0, y: limit((box.bottom - stage.top) / 2, stage.height) };
      default: return { x: 0, y: limit(-(stage.bottom - box.top) / 2, stage.height) };
    }
  }

  /** The highest camera altitude at which the globe still shows at least
   * MIN_GLOBE_RADIUS_PX across its radius in what is left of the stage: a view
   * written for a full-height stage (2.6 for the opening look) would be a 40 px
   * marble in the 120 px strip a phone's sheet leaves. */
  function altitudeCeiling() {
    const visible = Math.max(80, container.clientHeight - coveredBottom());
    const u = (MIN_GLOBE_RADIUS_PX * Math.tan((25 * Math.PI) / 180)) / (visible / 2);
    return 1 / (u / Math.sqrt(1 + u * u)) - 1;
  }

  // What showView was last asked for. While it stands, a change in the stage's size
  // (a sheet opening, a rotation) or in the element it clears is answered by framing
  // the same view again; any other camera command ends it, and a person taking the
  // camera ends the re-aiming (`held`) but not the shift. A shift ends by easing
  // back to the centre.
  let viewRequest = null;
  function endViewRequest(animate) {
    viewRequest = null;
    if (framing.x || framing.y) moveFraming({ x: 0, y: 0 }, animate ? FOCUS_FLIGHT_MS : 0);
  }
  function reframe(animate) {
    if (!viewRequest) return;
    if (viewRequest.points) {
      if (!viewRequest.held) return;
      const next = frameFor(viewRequest.points, freeBox());
      const was = viewRequest.view;
      if (Math.abs(next.altitude - was.altitude) < 0.01 && Math.abs(next.lat - was.lat) < 0.5
        && Math.abs(next.lng - was.lng) < 0.5) return;
      viewRequest.view = next;
      globe.pointOfView({ lat: next.lat, lng: next.lng, altitude: next.altitude }, reducedMotion() ? 0 : FOCUS_FLIGHT_MS);
      if (reducedMotion()) {
        currentAltitude = next.altitude;
        rebuildVisibleLayer();
      }
      return;
    }
    const { view, offset, clearOf } = viewRequest;
    const shift = clearanceShift(clearOf);
    moveFraming({ x: shift.x + offset.x, y: shift.y + offset.y }, animate ? 450 : 0);
    if (viewRequest.held) {
      const altitude = clamp(Math.min(view.altitude, altitudeCeiling()), MIN_VIEW_ALTITUDE, MAX_VIEW_ALTITUDE);
      if (Math.abs(altitude - viewRequest.altitude) > 0.01) {
        viewRequest.altitude = altitude;
        // A flight begun by showView may still be running, and the library never
        // cancels one: a new flight of the same length starts later, so it ends last
        // and wins.
        globe.pointOfView({ lat: view.lat, lng: view.lng, altitude }, reducedMotion() ? 0 : FOCUS_FLIGHT_MS);
        if (reducedMotion()) {
          currentAltitude = altitude;
          rebuildVisibleLayer();
        }
      }
    }
  }
  controls.addEventListener('start', () => { if (viewRequest) viewRequest.held = false; });

  /** The overview height; on a narrow screen far enough out that the globe's edge, and
   * the middle of any symbol on it, is EDGE_CLEAR_PX inside the stage. */
  function openingAltitude() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height || width >= 600) return 2.4;
    const focal = height / 2 / Math.tan((CAMERA_FOV_DEG / 2) * (Math.PI / 180));
    const radius = width / 2 - EDGE_CLEAR_PX;
    return clamp(Math.sqrt(1 + (focal / radius) ** 2) - 1, 2.4, 4.2);
  }

  // --- public API -------------------------------------------------------
  const api = {
    ready() {
      // No fly-in intro: an animated initial camera move is exactly the kind
      // of motion prefers-reduced-motion asks us to skip, and it also left
      // marker screen positions a moving target for a second or two after
      // load. Frame a stable default view instantly instead.
      currentAltitude = openingAltitude();
      globe.pointOfView({ lat: 20, lng: 10, altitude: currentAltitude }, 0);
      facilityEntities = buildFacilityEntities();
      siteEntities = buildSiteEntities();
      beamArcs = buildBeamArcs();
      rebuildVisibleLayer();
      // Start requests while ready() still owns the active document. A deferred
      // frame/timeout can run after navigation begins, when WebKit refuses new
      // fetches. Decoding and applying scenery remain asynchronous, so the base
      // globe can paint while these optional assets arrive.
      loadEarthTexture();
      loadBorders();
    },
    /** Points the camera at `{ lat, lng, altitude }` (altitude in globe radii; 2.4
     * is the opening overview, 0.5 a country). Animated by default, instant when
     * `animate` is false or under prefers-reduced-motion. Ends auto-rotation, like
     * any other deliberate camera move, so the framed view stays framed.
     *
     * Options for a view that is meant to sit beside something laid over the stage:
     *   offset   `{ x, y }` px — where the subject goes relative to the stage's centre
     *            (x > 0: right of it, y > 0: below it)
     *   clearOf  an element over the stage (the Start-here card): the subject goes to the
     *            middle of what that element leaves free, and follows it as it moves,
     *            resizes, or is dismissed (the view eases back to the centre)
     * The altitude asked for is lowered on a stage too short to show a globe of a
     * useful size (the strip a phone's sheet leaves). The shift ends, easing back,
     * when anything else moves the camera (a selection, a topic, a collaboration). */
    showView(view, { animate = true, offset = null, clearOf = null } = {}) {
      const lat = Number(view && view.lat);
      const lng = Number(view && view.lng);
      const altitude = Number(view && view.altitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(altitude)) return;
      stopAutoRotate();
      const instant = !animate || reducedMotion();
      const wanted = {
        lat: clamp(lat, -90, 90),
        lng: ((((lng + 180) % 360) + 360) % 360) - 180,
        altitude,
      };
      const dx = Number(offset && offset.x);
      const dy = Number(offset && offset.y);
      const extra = { x: Number.isFinite(dx) ? dx : 0, y: Number.isFinite(dy) ? dy : 0 };
      if (viewRequest && viewRequest.clearOf && viewRequest.clearOf !== clearOf && resizeObserver
        && !sideElements.includes(viewRequest.clearOf)) {
        resizeObserver.unobserve(viewRequest.clearOf);
      }
      viewRequest = {
        view: wanted, offset: extra, clearOf: clearOf || null, held: true, altitude: null,
      };
      if (clearOf && resizeObserver) resizeObserver.observe(clearOf);
      const shift = clearanceShift(clearOf);
      moveFraming({ x: shift.x + extra.x, y: shift.y + extra.y }, instant ? 0 : FOCUS_FLIGHT_MS);
      const target = {
        lat: wanted.lat,
        lng: wanted.lng,
        altitude: clamp(Math.min(altitude, altitudeCeiling()), MIN_VIEW_ALTITUDE, MAX_VIEW_ALTITUDE),
      };
      viewRequest.altitude = target.altitude;
      if (instant) currentAltitude = target.altitude;
      globe.pointOfView(target, instant ? 0 : FOCUS_FLIGHT_MS);
      if (instant) rebuildVisibleLayer(); // markers cluster for the new altitude at once
    },
    setYear(year) {
      timelineMode = { kind: 'year', year, month: Math.round((year - 1950) * 12 + 6) };
      reapplyTimeline();
    },
    setRange(lo, hi) {
      timelineMode = {
        kind: 'range', lo: Math.round((lo - 1950) * 12), hi: Math.round((hi - 1950) * 12 + 11),
      };
      reapplyTimeline();
    },
    clearTimeline() {
      timelineMode = null;
      reapplyTimeline();
    },
    setFilters(nextFilters) {
      const next = nextFilters || filtersModule.emptyFilterState();
      // app.js pushes the filters on every route change; rebuilding every DOM
      // marker for an unchanged set is wasted work and drops hover state.
      if (JSON.stringify(next) === JSON.stringify(filterState)) return;
      filterState = next;
      rebuildVisibleLayer();
    },
    setArcsEnabled(enabled) {
      if (enabled === arcsEnabled) return;
      arcsEnabled = enabled;
      rebuildVisibleLayer();
    },
    /** True once a collaboration's raw member count exceeded
     * INSTITUTION_ARC_THRESHOLD and arcs were defaulted off for it — lets
     * app.js keep the toggle's checked state honest. */
    isArcsForcedOff() {
      return arcsForcedOff;
    },
    setHighlight(idSet) {
      highlightSet = idSet;
      if (viewRequest && viewRequest.points) viewRequest = null; // a fit belongs to its highlight
      for (const [id, el] of markerEls) {
        const lit = isHighlighted(id);
        el.classList.toggle('is-highlighted', lit);
        el.classList.toggle('is-muted', !!highlightSet && !lit);
      }
    },
    fitHighlight,
    overviewAltitude: openingAltitude,
    /** True while the last showView still stands: nothing else has moved the camera since. */
    viewHeld() {
      return !!(viewRequest && viewRequest.held);
    },
    async setCollaboration(collaborationId, membership) {
      institutionCollaborationId = collaborationId;
      const collaboration = index.get(collaborationId);
      institutionCollaborationExperiments = ((collaboration && collaboration.experiment_ids) || [])
        .map((id) => atlas.experiments[id]).filter(Boolean);
      hostCoords = collaboration && siteCoords(collaboration.host_site_id);
      const rows = (membership && membership.members) || [];
      institutionEntities = [];
      for (const member of rows) {
        if (!member.institution_id) continue;
        const coords = coordsOf(member);
        if (!coords) continue;
        institutionEntities.push({ lat: coords.lat, lon: coords.lon, record: member });
      }
      rawInstitutionCount = institutionEntities.length;
      arcsForcedOff = rawInstitutionCount > INSTITUTION_ARC_THRESHOLD;
      rebuildVisibleLayer();
      if (hostCoords) {
        endViewRequest(true);
        currentAltitude = 1.6;
        globe.pointOfView({ lat: hostCoords.lat, lng: hostCoords.lon, altitude: currentAltitude }, reducedMotion() ? 0 : 900);
        rebuildVisibleLayer();
      }
    },
    clearCollaboration() {
      institutionCollaborationId = null;
      institutionCollaborationExperiments = [];
      institutionEntities = [];
      hostCoords = null;
      arcsForcedOff = false;
      rebuildVisibleLayer();
    },
    /** The open panel's entity (or null when the panel closes). Highlights its
     * markers, keeps them out of clusters, and — unless `fly` is false, as in
     * collaboration mode where setCollaboration() owns the camera — flies there.
     * Selecting what is already selected does nothing, so re-rendering the panel
     * (a filter or a timeline move) never yanks the camera back. */
    select(id, { fly = true, point = null, experimentIds = [] } = {}) {
      const next = id || null;
      if (next === selection.id) return;
      selection = resolveSelection(next, point);
      selection.relatedBeams = relatedBeams(next, experimentIds || [], atlas);
      if (next) stopAutoRotate();
      rebuildVisibleLayer();
      if (next && fly) flyToSelection();
    },
    /** Stop drawing while the globe is off screen (a full-page view or a local map holds
     * the stage), and start again when it is back. */
    setPaused(paused) {
      drawSchedule.cover(paused);
    },
    /** True while the drawing loop runs (a test hook: tests/browser_atlas_idle.cjs). */
    isDrawing() {
      return drawSchedule.drawing();
    },
    resize() {
      const width = container.clientWidth;
      const height = container.clientHeight;
      // A hidden stage (no-WebGL fallback showing, or a 0-sized container) has
      // no size to fit; keep the last good one.
      if (!width || !height) return;
      const resized = globe.width() !== width || globe.height() !== height;
      if (resized) globe.width(width).height(height);
      applyViewInset(width, height);
      syncStripClass();
      // The caption type size follows the viewport's width: badges built for another
      // size are rebuilt.
      if (readLabelPx() !== builtLabelPx && markerEls.size) rebuildVisibleLayer();
      if (resized && viewRequest) reframe(false); // a stage of another size: the same view, re-aimed
      scheduleDeclutter(DECLUTTER_DELAY_MS);
    },
    /** The pixels the picture is moved by (right, down), for the browser checks. */
    viewShift() {
      return globe.globeOffset();
    },
    /** True when no marker rebuild and no caption declutter is waiting to run, so what is
     * on screen is the final layout for the camera where it is (export.js waits for this
     * before it takes a picture, and never takes one in the middle of a layout). */
    isSettled() {
      return !rebuildTimer && !declutterTimer;
    },
    /** The globe as a picture, for export.js: the frame on screen, drawn again at
     * `pixelRatio` device pixels per CSS pixel and copied to a new canvas that is the
     * stage's size times that. The WebGL canvas is not kept once it has been shown
     * (preserveDrawingBuffer would cost every frame), so the frame is rendered and
     * copied in the same task, before the browser presents it; the renderer then goes
     * back to its own ratio and draws the frame it had. The markers, captions and beam
     * labels are DOM elements, not part of this canvas (export.js draws them from the
     * elements themselves). */
    captureFrame(pixelRatio) {
      const renderer = globe.renderer();
      const original = renderer.getPixelRatio();
      try {
        renderer.setPixelRatio(pixelRatio);
        renderer.render(globe.scene(), globe.camera());
        const source = renderer.domElement;
        const copy = document.createElement('canvas');
        copy.width = source.width;
        copy.height = source.height;
        copy.getContext('2d').drawImage(source, 0, 0);
        return copy;
      } finally {
        renderer.setPixelRatio(original);
        renderer.render(globe.scene(), globe.camera());
      }
    },
    destroy() {
      document.removeEventListener('visibilitychange', onVisibility);
      drawSchedule.cover(true);
      if (resizeObserver) resizeObserver.disconnect();
      if (typeof globe._destructor === 'function') globe._destructor();
    },
  };
  api.resize();

  // Keep the canvas sized to its container whatever changes it: the window, a
  // detail panel opening or closing (the grid gives the globe a different
  // width), or the timeline bar finishing its own layout after the globe was
  // created — the canvas was sized once at start-up, before the timeline
  // existed, and stayed taller than the stage it sits in.
  let resizeObserver = null;
  if (typeof ResizeObserver === 'function') {
    let frame = 0;
    resizeObserver = new ResizeObserver(() => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        api.resize();
        // The element a view clears moved, resized or went away: follow it.
        if (viewRequest) reframe(true);
      });
    });
    resizeObserver.observe(container);
    // A bottom sheet appearing or changing height does not resize the stage,
    // but it does change what is visible of it.
    for (const el of [...coverElements, ...sideElements]) if (el) resizeObserver.observe(el);
  }
  // A test hook (tests/browser_atlas.cjs, the label checks): the camera can be put at an
  // exact altitude. Nothing in the app reads it.
  container.atlasGlobe = api;
  return api;
}
