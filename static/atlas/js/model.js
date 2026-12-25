// model.js — small shared helpers used by globe/timeline/panels/modes/search
// so each of those files can stay focused on its own concern.

export const EPOCH_YEAR = 1950;

export function monthIndex(year, month = 7) {
  return (year - EPOCH_YEAR) * 12 + (month - 1);
}

export function monthToYear(month) {
  return EPOCH_YEAR + Math.floor(month / 12);
}

// Rough priority for collapsing several overlapping segments (range mode)
// into one representative status: "most alive" wins.
export const STATUS_PRIORITY = [
  'active', 'upgrade', 'commissioning', 'construction', 'approved',
  'proposed', 'completed', 'decommissioned', 'shutdown', 'unrecorded',
];

export const DIMMED_STATUSES = new Set(['proposed', 'approved', 'planned']);

// The status palette, as hex for the canvas/SVG code (globe markers, map arcs)
// that cannot read a CSS custom property. The same values are the --status-*
// tokens at the top of atlas.css (Okabe-Ito hues lightened for dark surfaces,
// checked for contrast and for colour-vision deficiency there);
// tests/test_atlas_static_css.py fails if the two sets drift apart. A status is
// never colour alone: every use also carries its label, a fade or a dash.
export const STATUS_COLOR = {
  active: '#34d3a0', upgrade: '#b4e6ff', commissioning: '#f0a81a',
  construction: '#f0a81a', approved: '#c47fd0', proposed: '#c47fd0', planned: '#c47fd0',
  completed: '#b3bec5', decommissioned: '#8a97a2', shutdown: '#8a97a2',
  unrecorded: '#6e7b86',
};

export function statusColor(status) {
  return STATUS_COLOR[status] || '#b3bec5';
}

// Which of three coarse eras a lifecycle status belongs to, used to group
// an entity's related experiments into "current" / "historical" / "future"
// lists (facility and topic panels). Under construction, commissioning,
// upgrade and shutdown all count as *current* (the thing is happening now,
// even if it isn't taking data this second); only a genuinely finished
// program is historical; proposed/approved/planned things haven't started.
export const STATUS_ERA = {
  active: 'current', construction: 'current', commissioning: 'current', upgrade: 'current', shutdown: 'current',
  completed: 'historical', decommissioned: 'historical', cancelled: 'historical',
  proposed: 'future', approved: 'future', planned: 'future',
};

export function statusEra(status) {
  return STATUS_ERA[status] || 'future';
}

/** Resolves the status (+certainty) an entity's `state_segments` show at the
 * currently selected timeline position — a single year, or an inclusive
 * [lo, hi] range — instead of its static build-time `status`. Mirrors what
 * globe.js already does per marker (statusAtMonth / statusInRange), so the
 * detail panel's badge and the globe's dimming agree at every year. Returns
 * `null` when the entity has no recorded state at that selection (it hadn't
 * started yet, or it had already ended, or it carries no state_segments). */
export function statusForTimeline(segments, timelineState) {
  if (!segments || !timelineState) return null;
  if (timelineState.range) {
    const [lo, hi] = timelineState.range;
    return statusInRange(segments, monthIndex(lo, 1), monthIndex(hi, 12));
  }
  if (timelineState.year != null) {
    return statusAtMonth(segments, monthIndex(timelineState.year, 7));
  }
  return null;
}

/** Whether a record was active at any time in the selected year or range: what every
 * "active in 2026" counts. The badge and the globe show one month (July); a count for a
 * year does not leave out what ran until June. */
export function activeIn(segments, timelineState) {
  if (!segments || !timelineState) return false;
  const [lo, hi] = timelineState.range || [timelineState.year, timelineState.year];
  if (lo == null) return false;
  return segments.some(([m0, m1, status]) => status === 'active' && m1 >= monthIndex(lo, 1) && m0 <= monthIndex(hi, 12));
}

/** When statusForTimeline() returns null, explains *why* in one of:
 * "no_history" (no state_segments at all), "not_yet" (selection is entirely
 * before the entity's first recorded segment), "ended" (entirely after its
 * last), or "gap" (falls between two segments, which the model doesn't
 * currently produce but is handled rather than mis-explained). */
export function timelineAbsenceReason(segments, timelineState) {
  if (!segments || !segments.length) return 'no_history';
  const first = segments[0][0];
  const last = segments[segments.length - 1][1];
  let lo;
  let hi;
  if (timelineState.range) {
    [lo, hi] = timelineState.range;
    lo = monthIndex(lo, 1);
    hi = monthIndex(hi, 12);
  } else {
    lo = monthIndex(timelineState.year, 7);
    hi = lo;
  }
  if (hi < first) return 'not_yet';
  if (lo > last) return 'ended';
  return 'gap';
}

/** Status (+certainty) covering a single month, or null if absent there. */
export function statusAtMonth(segments, month) {
  if (!segments) return null;
  for (const [m0, m1, status, certainty] of segments) {
    if (month >= m0 && month <= m1) return { status, certainty };
  }
  return null;
}

/** Status (+certainty) representative of a [m0, m1] range, or null if the
 * entity has no segment overlapping the range at all. */
export function statusInRange(segments, lo, hi) {
  if (!segments) return null;
  let best = null;
  let bestRank = Infinity;
  let anyPossible = false;
  for (const [m0, m1, status, certainty] of segments) {
    if (m1 < lo || m0 > hi) continue;
    if (certainty === 'possible') anyPossible = true;
    const rank = STATUS_PRIORITY.indexOf(status);
    const effectiveRank = rank === -1 ? STATUS_PRIORITY.length : rank;
    if (effectiveRank < bestRank) {
      bestRank = effectiveRank;
      best = status;
    }
  }
  if (best === null) return null;
  return { status: best, certainty: anyPossible ? 'possible' : 'certain' };
}

// facility "kind" -> a shape id (rendered as inline SVG in globe.js) and a
// colour independent of status, so shape encodes kind and colour encodes
// kind too (status modulates opacity/dimming, not hue, for facilities).
export const FACILITY_KIND_SHAPE = {
  accelerator_laboratory: { shape: 'ring', color: '#54c6ba', label: 'Accelerator laboratory' },
  underground_laboratory: { shape: 'triangle-down', color: '#c98bd6', label: 'Underground laboratory' },
  neutrino_observatory: { shape: 'hexagon', color: '#6fa8dc', label: 'Neutrino observatory' },
  astroparticle_observatory: { shape: 'diamond', color: '#d68b6f', label: 'Astroparticle observatory' },
  polar_station: { shape: 'snowflake', color: '#bfe6f2', label: 'Polar station' },
  reactor_site: { shape: 'square', color: '#e0c25c', label: 'Reactor site' },
  research_laboratory: { shape: 'flask', color: '#d98bb2', label: 'Research laboratory' },
  spallation_source: { shape: 'starburst', color: '#ffa65c', label: 'Spallation source' },
  astronomical_observatory: { shape: 'telescope', color: '#9ccf7a', label: 'Astronomical observatory' },
};

export function facilityShape(kind) {
  return FACILITY_KIND_SHAPE[kind] || { shape: 'circle', color: '#9aa7b0', label: kind || 'Facility' };
}

export function idKind(id) {
  return id.split(':')[0];
}

export function idSlug(id) {
  return id.split(/:(.+)/)[1];
}

export function titleCase(s) {
  return (s || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** A country's English name for its ISO code. */
export function regionName(code) {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code;
  } catch (error) {
    return code;
  }
}

// Labels for the keys of `specs` whose plain Title Case reads badly ("Tpc Diameter",
// "Depth Max"); any other key is Title Cased.
export const SPEC_LABELS = {
  tpc_diameter: 'TPC Diameter',
  tpc_height: 'TPC Height',
  tank_diameter: 'Tank Diameter',
  tank_height: 'Tank Height',
  station_count: 'Number of Stations',
  station_spacing: 'Spacing Between Stations',
  string_count: 'Number of Strings',
  string_spacing: 'Spacing Between Strings',
  telescope_count: 'Number of Telescopes',
  sensor_count: 'Number of Sensors',
  module_count: 'Number of Modules',
  cryostat_count: 'Number of Cryostats',
  crystal_count: 'Number of Crystals',
  pixel_count: 'Number of Pixels',
  pmt_count: 'Number of Photomultiplier Tubes',
  ccd_count: 'Number of CCDs',
  ccd_mass: 'CCD Mass',
  detector_count: 'Number of Detectors',
  ge_detector_count: 'Number of Germanium Detectors',
  ge_detector_mass: 'Germanium Detector Mass',
  si_detector_count: 'Number of Silicon Detectors',
  si_detector_mass: 'Silicon Detector Mass',
  cms_energy: 'Collision Energy',
  depth_max: 'Greatest Depth',
  depth_min: 'Shallowest Depth',
  area: 'Area Covered',
  off_axis_angle: 'Angle Off the Beam Axis',
  sphere_diameter_s140: 'Sphere Diameter (S140 Sphere)',
  sphere_diameter_sedine: 'Sphere Diameter (SEDINE Sphere)',
  gigatracker_track_time_resolution: 'GigaTracker Track Time Resolution',
  pseudorapidity_coverage: 'Angular (Pseudorapidity) Coverage',
  muon_system: 'Muon System',
};

export function specLabel(key) {
  return SPEC_LABELS[key] || titleCase(key);
}

// Names of data fields that maintainers' notes use as words. Only these are replaced, and only
// where they stand alone (not inside a web address, a file name or a `key=value` tag).
const FIELD_WORDS = {
  date_proposed: 'proposal date', date_approved: 'approval date', date_started: 'start date', date_completed: 'end date',
  key_value: 'key value', state_segments: 'timeline', facility_roles: 'roles', accuracy_m: 'stated accuracy',
  precision_m: 'stated precision', depth_m: 'depth', beam_energy: 'beam energy',
};
const FIELD_PATTERN = new RegExp(`(?<![\\w/.:="'-])(${Object.keys(FIELD_WORDS).join('|')})(?![\\w=/-]|\\.\\w)`, 'g');

/** A record's note as a reader sees it: the maintainers' own words (a data key, "see the
 * record notes") are replaced or dropped. Quotes from sources are never passed through this. */
export function readerNote(text) {
  return String(text || '')
    .replace(FIELD_PATTERN, (key) => FIELD_WORDS[key])
    .replace(/\batlas (accelerator )?entity\b/gi, (match, kind) => `Atlas ${kind || ''}record`)
    .replace(/The cryostat_\* values are its inside size\./g, 'The cryostat length, width and height are its inside size.')
    .replace(/tank_diameter x tank_height/g, 'given by the tank diameter and tank height')
    .replace(/\s*[(—–;,-]*\s*\bsee (?:the )?(?:record notes|conflicts|notes|record-level note|note on the [a-z ]+ value)\b\)?/gi, '')
    .replace(/\s+([.,;])/g, '$1')
    // A whole sentence dropped above leaves its full stop behind; an ellipsis is left alone.
    .replace(/(?<!\.)\.\.(?!\.)/g, '.')
    .trim();
}

// Display labels for the schema's `kind` / `technology_class` enums
// (hepgraph/atlas/schema.py FACILITY_KINDS, EXPERIMENT_KINDS, ACCELERATOR_KINDS,
// TECHNOLOGY_CLASSES). The ids stay the slugs the data uses — this is only
// what a person reads. titleCase() turns "cevns" into "Cevns" and "lar_tpc"
// into "Lar Tpc", so any slug whose natural spelling is not plain Title Case
// is listed here; the rest fall through to titleCase().
export const KIND_LABELS = {
  // experiment kinds
  cevns: 'CEvNS',
  long_lived_particle: 'Long-Lived Particle (LLP)',
  gamma_ray: 'Gamma-Ray',
  cmb: 'Cosmic Microwave Background (CMB)',
  dark_energy_survey: 'Dark-Energy Survey',
  hadron_structure: 'Hadron Structure & Spectroscopy',
  neutron_precision: 'Neutron Precision',
  gravitational_wave: 'Gravitational Waves',
  // technology classes
  lar_tpc: 'Liquid-Argon TPC',
  xenon_tpc: 'Liquid-Xenon TPC',
  argon_tpc: 'Liquid-Argon TPC',
  noble_liquid_tpc: 'Noble-Liquid TPC',
  gaseous_tpc: 'Gaseous TPC',
  imaging_atmospheric_cherenkov: 'Imaging Atmospheric Cherenkov (IACT)',
  skipper_ccd: 'Skipper CCD',
  light_shining_through_wall: 'Light-Shining-Through-Wall',
  lumped_element_resonator: 'Lumped-Element Resonator',
};

/** Human label for a facility/experiment/accelerator kind or a detector
 * technology class: the explicit KIND_LABELS entry if there is one, else
 * titleCase(). */
export function kindLabel(value) {
  if (value == null || value === '') return '';
  return KIND_LABELS[value] || titleCase(value);
}

/** A topic and every topic under it: what "a result on neutrino physics" covers, oscillations
 * and double-beta decay included. The record, its counts, the lit places and the topic filter
 * all read a parent topic this way. */
export function topicFamily(atlas, topicId) {
  const family = new Set([topicId]);
  const topics = Object.values((atlas && atlas.topics) || {});
  for (const id of family) {
    for (const topic of topics) if (topic.parent_id === id) family.add(topic.id);
  }
  return family;
}

/** The globe markers that stand for a research topic: the facilities and sites
 * of the experiments that carry it in `topic_ids` — exactly the experiments the
 * topic panel lists. (A topic record carries no experiment list of its own; the
 * link is stored on the experiment.) Returns an empty set for a topic nothing
 * in the Atlas is tagged with, which callers must treat as "nothing to
 * highlight" rather than "mute the whole globe". */
export function topicMarkerIds(atlas, topicId) {
  const family = topicFamily(atlas, topicId);
  const ids = new Set();
  const facilities = atlas.facilities || {};
  const sites = atlas.sites || {};
  for (const experiment of Object.values(atlas.experiments || {})) {
    if (!(experiment.topic_ids || []).some((id) => family.has(id))) continue;
    for (const facilityId of experiment.facility_ids || []) {
      if (facilities[facilityId]) ids.add(facilityId);
    }
    for (const siteId of experiment.site_ids || []) {
      const site = sites[siteId];
      if (!site) continue;
      ids.add(siteId);
      if (site.facility_id && facilities[site.facility_id]) ids.add(site.facility_id);
    }
  }
  return ids;
}

/** The `{ lat, lon }` of each marker id in `ids` (a site, or a facility, which sits
 * at its primary site); an id with no coordinates is left out. */
export function markerPoints(atlas, ids) {
  const sites = atlas.sites || {};
  const facilities = atlas.facilities || {};
  const points = [];
  for (const id of ids) {
    const site = sites[id] || sites[(facilities[id] || {}).primary_site_id];
    if (!site) continue;
    const c = site.coordinates || site;
    const lat = Number(c.lat);
    const lon = Number(c.lon);
    if (c.lat != null && c.lon != null && Number.isFinite(lat) && Number.isFinite(lon)) points.push({ lat, lon });
  }
  return points;
}

/** Great-circle angle in degrees between two `{ lat, lon }` points. */
export function angleDeg(a, b) {
  const rad = Math.PI / 180;
  const cos = Math.sin(a.lat * rad) * Math.sin(b.lat * rad)
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((a.lon - b.lon) * rad);
  return Math.acos(Math.max(-1, Math.min(1, cos))) / rad;
}

// A view of the whole Earth, for a set of places too far apart for any closer view to
// hold them (a topic whose experiments sit on three continents). The camera sees every
// point within acos(1 / (1 + altitude)) degrees of where it looks: 76.9 degrees at
// WORLD_MAX_ALTITUDE, which is as far out as the camera goes before the globe is too
// small to read. The view looks from the middle latitudes (never beyond 60 degrees,
// where the globe would be seen from above its pole and every coastline would turn
// on its head), at the spot from which the most of the places can be seen, the nearest
// to all of them winning a tie. A place on the far side of the Earth from the rest (the
// South Pole's IceCube, with the northern labs) cannot be in the same view as them; the
// picture shows the most that one view can, and the person can turn the globe.
export const WORLD_MIN_ALTITUDE = 2.6;
export const WORLD_MAX_ALTITUDE = 3.4;
const WORLD_SEES_DEG = 76;
const WORLD_MAX_LATITUDE = 60;

/** `{ lat, lng, altitude }`, or null for no points. */
export function worldView(points) {
  if (!points || !points.length) return null;
  let best = null;
  for (let lat = -WORLD_MAX_LATITUDE; lat <= WORLD_MAX_LATITUDE; lat += 5) {
    for (let lng = -180; lng < 180; lng += 5) {
      const centre = { lat, lon: lng };
      let seen = 0;
      let total = 0;
      let farthest = 0;
      for (const p of points) {
        const d = angleDeg(centre, p);
        if (d <= WORLD_SEES_DEG) {
          seen += 1;
          total += d;
          farthest = Math.max(farthest, d);
        }
      }
      if (!best || seen > best.seen || (seen === best.seen && total < best.total)) {
        best = { lat, lng, seen, total, farthest };
      }
    }
  }
  // Far enough out to hold the farthest place it shows, with a margin; never nearer
  // than a whole-Earth view, never farther than the camera goes.
  const reach = Math.min(best.farthest + 4, 80) * (Math.PI / 180);
  const altitude = Math.min(WORLD_MAX_ALTITUDE, Math.max(WORLD_MIN_ALTITUDE, 1 / Math.cos(reach) - 1));
  return { lat: best.lat, lng: best.lng, altitude };
}

// ---- fitting the camera to a set of places ---------------------------------
// Opening a topic mutes every marker but the ones it is about; the camera should go
// where they are, and every one of them must be on the part of the stage a person can
// see: the camera's field of view, the stage's shape and whatever a sheet covers all
// count, not only the globe's horizon. A set that cannot be shown whole at the
// overview's height is left to worldView.
const FIT_MAX_ALTITUDE = 2.4; // the opening overview
const FIT_MIN_ALTITUDE = 0.5; // globe.js FOCUS_ALTITUDE
const FIT_DENSE_RADIUS_DEG = 25;
export const CAMERA_FOV_DEG = 50; // vertical; three-globe's camera

function centreOf(points) {
  const rad = Math.PI / 180;
  const sum = [0, 0, 0];
  for (const p of points) {
    sum[0] += Math.cos(p.lat * rad) * Math.cos(p.lon * rad);
    sum[1] += Math.cos(p.lat * rad) * Math.sin(p.lon * rad);
    sum[2] += Math.sin(p.lat * rad);
  }
  const norm = Math.hypot(...sum);
  if (norm < 1e-9) return { lat: points[0].lat, lon: points[0].lon };
  return { lat: Math.asin(sum[2] / norm) / rad, lon: Math.atan2(sum[1], sum[0]) / rad };
}

/** Where `point` is drawn when a north-up camera at `altitude` globe radii looks at
 * `centre` on a canvas `height` px tall: `{ x, y }` px from the view's centre (y down),
 * or null when it is over the horizon. */
export function projectPoint(centre, point, altitude, height) {
  const rad = Math.PI / 180;
  const lat0 = centre.lat * rad;
  const lat = point.lat * rad;
  const dLon = (point.lon - (centre.lon ?? centre.lng)) * rad;
  const east = Math.cos(lat) * Math.sin(dLon);
  const north = Math.cos(lat0) * Math.sin(lat) - Math.sin(lat0) * Math.cos(lat) * Math.cos(dLon);
  const towards = Math.sin(lat0) * Math.sin(lat) + Math.cos(lat0) * Math.cos(lat) * Math.cos(dLon);
  const distance = 1 + altitude;
  if (towards <= 1 / distance) return null;
  const focal = height / 2 / Math.tan((CAMERA_FOV_DEG / 2) * rad);
  return { x: (focal * east) / (distance - towards), y: (-focal * north) / (distance - towards) };
}

/** True when `point` is drawn inside `box`: `{ height, halfW, halfH }`, the canvas's
 * height and the half sizes of the free rectangle about the view's centre. */
export function insideBox(centre, point, altitude, box) {
  const at = projectPoint(centre, point, altitude, box.height);
  return !!at && Math.abs(at.x) <= box.halfW && Math.abs(at.y) <= box.halfH;
}

/** The lowest altitude at which every point is inside `box`, or Infinity. */
function altitudeToFrame(points, centre, box) {
  const fits = (altitude) => points.every((p) => insideBox(centre, p, altitude, box));
  let lo = 0.01;
  let hi = 20;
  if (!fits(hi)) return Infinity;
  for (let i = 0; i < 30; i += 1) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid; else lo = mid;
  }
  return hi;
}

/** `{ lat, lon, altitude, whole }` for a set of `{lat, lon}` places: the view that shows
 * all of them on the free stage (`box`, see insideBox), or, when no overview height can
 * (`whole` false), the densest region of them. null for an empty set. */
export function fitView(points, box = null) {
  if (!points || !points.length) return null;
  const centre = centreOf(points);
  const spread = Math.max(...points.map((p) => angleDeg(centre, p)));
  const half = Math.min(85, Math.max(10, spread * 1.3 + 6));
  let needed = 1 / Math.cos(half * (Math.PI / 180)) - 1;
  if (box) needed = Math.max(needed, altitudeToFrame(points, centre, box));
  if (needed <= FIT_MAX_ALTITUDE) return { ...centre, altitude: Math.max(FIT_MIN_ALTITUDE, needed), whole: true };
  let best = null;
  for (const anchor of points) {
    const near = points.filter((p) => angleDeg(anchor, p) <= FIT_DENSE_RADIUS_DEG);
    if (!best || near.length > best.length) best = near;
  }
  return { ...centreOf(best), altitude: 2, whole: false };
}

/** The camera for a set of places on the free stage: `{ lat, lng, altitude, whole }`.
 * All of them when they fit; else the whole-Earth view from the spot that shows the
 * most (worldView), or, on a stage too small for any of them to be on it from there,
 * one that turns to their densest region. */
export function frameFor(points, box) {
  const fit = fitView(points, box);
  if (!fit) return null;
  if (fit.whole) return { lat: fit.lat, lng: fit.lon, altitude: fit.altitude, whole: true };
  const world = worldView(points);
  const seen = points.some((p) => insideBox({ lat: world.lat, lon: world.lng }, p, world.altitude, box));
  return seen ? { ...world, whole: false }
    : { lat: fit.lat, lng: fit.lon, altitude: world.altitude, whole: false };
}

/** A flat entity index over atlas.json, so any id can be resolved to its
 * record and coarse "kind" in O(1). */
export function buildIndex(atlas) {
  const index = new Map();
  for (const group of ['facilities', 'sites', 'accelerators', 'beamlines',
    'experiments', 'detectors', 'collaborations', 'topics']) {
    for (const [id, record] of Object.entries(atlas[group] || {})) {
      index.set(id, record);
    }
  }
  return index;
}

// A date is a plain string ("2012-07-04") or a structured value
// `{date, approx, planned, earliest, latest, display}` (an interval end that is
// only known roughly). A structured value reads as its own `display` wording
// when the record has one ("end of 2014"); otherwise as the date, with "c."
// for an approximate one and the bounds it carries ("2028 (between 2027 and
// 2028)"). An object is never printed as "[object Object]".
export function fmtDate(d) {
  if (!d) return '';
  if (typeof d === 'string') return d;
  if (typeof d === 'object') {
    if (d.display) return String(d.display);
    if (!d.date) return '';
    const base = `${d.approx ? 'c. ' : ''}${d.date}`;
    const { earliest, latest } = d;
    if (earliest && latest && earliest !== latest) return `${base} (between ${earliest} and ${latest})`;
    if (earliest && earliest !== d.date) return `${base} (no earlier than ${earliest})`;
    if (latest && latest !== d.date) return `${base} (no later than ${latest})`;
    return base;
  }
  return String(d);
}

// "2009–present" for an interval whose ends are strings or structured dates. An
// open end reads "present", except after a planned start (a detector not yet
// built is not "present"), which reads "planned from <start>". An end the record
// words itself ("end of 2014", "summer of 2022") is a phrase, not a year, so a
// range reads "since end of 2014" / "from X to Y" instead of a dash between
// phrases. Empty when neither end is recorded.
export function fmtInterval(start, end) {
  const from = fmtDate(start);
  const to = fmtDate(end);
  if (!from && !to) return '';
  const phrased = (d) => !!d && typeof d === 'object' && !!d.display;
  if (from && !to) {
    if (start && typeof start === 'object' && start.planned) {
      // A wording of its own ("before the end of 2028") is not put after "from".
      if (!phrased(start)) return `planned from ${from}`;
      return /^planned\b/i.test(from) ? from : `planned ${from}`;
    }
    return phrased(start) ? `since ${from}` : `${from}\u2013present`;
  }
  if (!from) return phrased(end) ? `until ${to}` : `?\u2013${to}`;
  return phrased(start) || phrased(end) ? `from ${from} to ${to}` : `${from}\u2013${to}`;
}

// "in routine operation by 2008", "by the end of 1953": the date is when the record first
// knows of it, not when it began.
const BY_YEAR = /\bby (?:the end of |late |early |mid-|[A-Z][a-z]+ )?\d{4}\b/;
export function startsBy(start) {
  return Boolean(start && typeof start === 'object' && BY_YEAR.test(start.display || ''));
}

const raised = (text) => (text ? text[0].toUpperCase() + text.slice(1) : '');
const startText = (iv) => String((iv.start && iv.start.date) || (typeof iv.start === 'string' ? iv.start : '') || '9999');

/** A record's dated stages, earliest first (authored order where two start together). */
export function byStart(intervals) {
  return [...(intervals || [])].sort((a, b) => startText(a).localeCompare(startText(b)));
}

/** Which side of a limit a result's key value bounds, read from its authored wording ("<",
 * ">", "excluded"): 'upper limit', 'lower limit', 'exclusion limit', or null. A value quoted
 * with an error is a measurement, whatever range its wording names; a number of standard
 * deviations ("> 5σ") is a significance. */
export function boundOf(q) {
  const text = String((q && q.display) || '');
  if (/±|\+-|\d\s*σ/.test(text)) return null;
  if (/[<≤]|\bupper (limit|bound)\b/i.test(text)) return 'upper limit';
  if (/[>≥]|\blower (limit|bound)\b|\bexcluded below\b/i.test(text)) return 'lower limit';
  return /\bexclu(ded|sion)\b/i.test(text) ? 'exclusion limit' : null;
}

/** One stage in words: its label as written, the status only where the label does not say
 * it, then its dates. */
export function stageLine(iv) {
  const when = fmtInterval(iv.start, iv.end) || '?\u2013present';
  const label = raised(iv.label || '');
  const status = String(iv.status || '').replace(/_/g, ' ');
  const saidByDates = status === 'planned' && /^planned\b/.test(when);
  if (!label) return saidByDates ? raised(when) : `${raised(status)} (${when})`;
  return label.toLowerCase().includes(status) || saidByDates ? `${label} (${when})` : `${label}: ${raised(status)} (${when})`;
}

/** What a result's headline number is, where the record says it: its own `label`, or the side of
 * a limit (`boundOf`). Null for anything else. */
export function keyValueName(result) {
  const kv = result.key_value || {};
  return kv.label || boundOf(kv);
}

export function quantityText(q) {
  if (q == null) return '';
  if (typeof q === 'object') {
    if (q.display) return q.display;
    if (q.min != null || q.max != null) return `${q.min ?? '?'}–${q.max ?? '?'} ${q.unit || ''}`.trim();
    return `${q.value ?? ''} ${q.unit || ''}`.trim();
  }
  return String(q);
}
