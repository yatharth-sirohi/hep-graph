// scale-detectors.js — which detectors the true-scale line-up draws, and which
// recorded `specs` give each one its size. Pure data and arithmetic over atlas.json
// (no DOM, no fetch), so the view and the browser check read the same table.
//
// Every detector whose record carries two outer sizes is drawn. The ROSTER holds no sizes:
// for the detectors in it, it says what SHAPE to draw and which spec key supplies each
// dimension; for every other detector, RULES take the shape from which sizes the record
// has. Every number comes from the detector's record (`specs.<key>`, a sourced quantity —
// its quote and sources are listed on the page). A detector that lacks a number is not
// drawn, and the view counts it and says why: a missing number is never filled in, and the
// size of an inner volume (active_*, tpc_*) is never drawn as the detector.

import { monthIndex, statusAtMonth, timelineAbsenceReason, statusForTimeline } from '../model.js';

export const VIEW_NAME = 'detector-scale';
// The owner names features; this is the working title and the only place it is written.
export const WORKING_TITLE = 'Detector line-up';

/** Height of the person drawn beside every row, metres. A drawing convention, not data. */
export const PERSON_HEIGHT_M = 1.8;

/**
 * shape:
 *   'cylinder-v'  a cylinder standing on its end: width = diameter, height = height
 *   'cylinder-h'  a cylinder lying on its side: width = length, height = diameter
 *   'sphere'      a sphere: both = diameter
 *   'box'         a box seen from the side: width = length, height = height
 * `label` is the short name drawn under the shape (presentation, not a fact); `part`
 * names the piece of the instrument that is measured when it is not all of it.
 * `inner` is a second, inner outline (a volume inside the first), of the same shape unless it
 * names its own. `prefer` lists sizes to take instead when the record carries them: the
 * outer tank or the outer cryostat rather than the vessel inside it.
 */
export const ROSTER = [
  { id: 'detector:hyper-kamiokande', label: 'Hyper-Kamiokande', shape: 'cylinder-v', width: 'tank_diameter', height: 'tank_height', part: 'tank' },
  {
    id: 'detector:super-kamiokande', label: 'Super-Kamiokande', shape: 'cylinder-v', width: 'tank_diameter', height: 'tank_height', part: 'tank',
    inner: { width: 'inner_detector_diameter', height: 'inner_detector_height', part: 'inner detector' },
  },
  {
    id: 'detector:dune-far-detector-1', label: 'DUNE far-detector module', shape: 'box', width: 'cryostat_length', height: 'cryostat_height', part: 'one module’s cryostat',
    prefer: [{ width: 'length', height: 'height', part: 'one module’s cryostat, outside' }],
  },
  { id: 'detector:nova-far-detector', label: 'NOvA far detector', shape: 'box', width: 'length', height: 'height', part: 'far detector' },
  { id: 'detector:atlas', label: 'ATLAS', shape: 'cylinder-h', width: 'length', height: 'diameter' },
  {
    id: 'detector:juno', label: 'JUNO', shape: 'sphere', width: 'central_detector_diameter', height: 'central_detector_diameter', part: 'central detector',
    prefer: [{
      shape: 'cylinder-v', width: 'tank_diameter', height: 'tank_height', part: 'water pool',
      inner: { shape: 'sphere', width: 'central_detector_diameter', height: 'central_detector_diameter', part: 'central detector' },
    }],
  },
  { id: 'detector:alice', label: 'ALICE', shape: 'box', width: 'length', height: 'diameter' },
  { id: 'detector:katrin', label: 'KATRIN', shape: 'cylinder-h', width: 'main_spectrometer_length', height: 'main_spectrometer_diameter', part: 'main spectrometer' },
  { id: 'detector:cms', label: 'CMS', shape: 'cylinder-h', width: 'length', height: 'diameter' },
  { id: 'detector:lhcb', label: 'LHCb', shape: 'box', width: 'length', height: 'height' },
  { id: 'detector:miniboone', label: 'MiniBooNE', shape: 'sphere', width: 'tank_diameter', height: 'tank_diameter', part: 'tank' },
  { id: 'detector:sno', label: 'SNO', shape: 'sphere', width: 'tank_diameter', height: 'tank_diameter', part: 'acrylic vessel' },
  { id: 'detector:lz', label: 'LZ', shape: 'cylinder-v', width: 'tank_diameter', height: 'tank_height', part: 'water shield' },
  { id: 'detector:star', label: 'STAR', shape: 'cylinder-h', width: 'length', height: 'diameter', part: 'TPC' },
];

/** IceCube is drawn on its own scale (its depth is a kilometre): the specs it reads. */
export const ICECUBE = {
  id: 'detector:icecube',
  depthMin: 'depth_min',
  depthMax: 'depth_max',
  volume: 'instrumented_volume',
  spacing: 'string_spacing',
  // The footprint comes from the geometry record that draws it on the South Pole map.
  footprintGeometry: 'geometry:icecube-array-footprint',
  footprintMap: 'map:amundsen-scott-south-pole-station',
};

const UNIT_TO_M = { m: 1, cm: 0.01, mm: 0.001, km: 1000, ft: 0.3048, in: 0.0254 };

/** A length quantity as metres, or null when it is not a number or not a length. */
export function metresOf(quantity) {
  if (!quantity || typeof quantity !== 'object') return null;
  if (typeof quantity.value !== 'number' || !Number.isFinite(quantity.value) || quantity.value <= 0) return null;
  if (quantity.dimension && quantity.dimension !== 'length') return null;
  const factor = UNIT_TO_M[quantity.unit];
  return factor ? quantity.value * factor : null;
}

/** `{ key, value (m), display, approx }` for one spec of a record, or null. */
export function lengthSpec(record, key) {
  const quantity = record && record.specs ? record.specs[key] : null;
  const metres = metresOf(quantity);
  if (metres == null) return null;
  return { key, metres, display: quantity.display || `${quantity.value} ${quantity.unit}`, approx: !!quantity.approx };
}

// The shape a detector outside the ROSTER gets, from the sizes its record has: the first
// rule with both wins. The whole detector's size comes before a structure around or in it.
const RULES = [
  { shape: 'box', width: 'length', height: 'height' },
  { shape: 'cylinder-h', width: 'length', height: 'diameter' },
  { shape: 'box', width: 'width', height: 'height' },
  { shape: 'cylinder-v', width: 'diameter', height: 'height' },
  { shape: 'cylinder-v', width: 'tank_diameter', height: 'tank_height', part: 'tank' },
  { shape: 'box', width: 'cryostat_length', height: 'cryostat_height', part: 'cryostat' },
  // a cryostat recorded without a length is a round one: its width is its diameter
  { shape: 'cylinder-v', width: 'cryostat_width', height: 'cryostat_height', part: 'cryostat' },
  // a scintillator vessel recorded as its diameter and its height (a detector with a water
  // tank round a central detector records the tank's diameter too, and matched above)
  { shape: 'cylinder-v', width: 'central_detector_diameter', height: 'tank_height', part: 'vessel' },
  { shape: 'cylinder-v', width: 'central_detector_diameter', height: 'height', part: 'central detector' },
  // only where no size of the whole detector is recorded: else this is a part of it
  { shape: 'cylinder-h', width: 'main_spectrometer_length', height: 'main_spectrometer_diameter', part: 'main spectrometer', alone: true },
];
// What a size is the size of, for the detectors whose recorded outline is not the whole
// instrument (the record's note on each quantity says the same at length). A word under the
// shape, not a number.
export const PARTS = {
  'detector:belle': 'barrel iron yoke',
  'detector:belle-ii': 'barrel iron yoke',
  'detector:c-4': 'water shield',
  'detector:cdms-i': 'layered shield',
  'detector:cmd-3': 'iron yoke, 2001 design',
  'detector:cuore': 'copper outer vessel of the cryostat',
  'detector:cupid': 'copper outer vessel of CUORE’s cryostat',
  'detector:darkside-lowmass': 'inside of the argon cryostat',
  'detector:dmradio': 'vacuum chamber (50L)',
  'detector:heidelberg-moscow-detector': 'common shield',
  'detector:igex-dm': 'lead shield',
  'detector:juno-tao-detector': 'central detector',
  'detector:l3': 'magnet',
  'detector:miniclean': 'water shield tank',
  'detector:neutrino-4-detector': 'shielding cabin',
  'detector:next-100': 'pressure vessel without its ends',
  'detector:next-white': 'pressure vessel without its ends',
  'detector:prospect-antineutrino-detector': 'inside of its tank',
  'detector:sphenix': 'outer hadron calorimeter',
  'detector:stcf': 'barrel muon detector',
  'detector:ua1': 'magnet',
  'detector:warp-2-3-litre': 'chamber vessel',
  'detector:double-chooz': 'inner-veto tank',
  'detector:epic': 'central detector',
  'detector:argoneut-detector': 'cryostat',
  'detector:drift': 'steel vacuum vessel',
  'detector:dune-far-detector-2': 'one module’s cryostat',
  'detector:gargamelle': 'bubble chamber body',
  'detector:iaxo': 'magnet system',
  'detector:mpd': 'flux-return yoke',
  'detector:muedm': 'storage solenoid',
  'detector:nd280': 'UA1 magnet around it',
  'detector:nemo-3-detector': 'magnet coil',
  'detector:n2edm': 'magnetically shielded room',
  'detector:nedm-sns': 'inside of its shielded enclosure',
  'detector:nucleus-calorimeter-array': 'outer veto',
  'detector:palo-verde-detector': 'muon veto around it',
  'detector:twist': 'steel yoke around its magnet',
  'detector:pandax-iii-detector': 'pressure vessel',
  'detector:sno-plus': 'acrylic vessel',
  'detector:soudan-2-detector': 'tracking calorimeter',
};

// Balls of which one diameter is recorded (a shape, not a number, is what the code adds).
const SPHERES = {
  'detector:sno-plus': { key: 'central_detector_diameter' },
  'detector:darksphere': { key: 'diameter' },
  'detector:kamland': { key: 'central_detector_diameter', part: 'containment vessel' },
};

/** Specs that carry a size's key and are not the size of the detector: Mainz's `length` is
 * the distance from its source to its detector, not the length of the vessel. */
export const NOT_THE_SIZE = { 'detector:mainz-neutrino-mass-detector': ['length'] };

const WHOLE_KEYS = ['length', 'width', 'height', 'diameter'];
const OUTER_KEYS = [...WHOLE_KEYS, 'tank_diameter', 'tank_height', 'cryostat_length', 'cryostat_width', 'cryostat_height',
  'central_detector_diameter', 'main_spectrometer_length', 'main_spectrometer_diameter', 'sphere_diameter_s140', 'sphere_diameter_sedine'];
const INNER_KEY = /^(active_(length|width|height|volume)|tpc_(diameter|height)|inner_detector_|drift_length|fiducial_volume|sensitive_volume|demonstrator_volume)/;
const EXTENT_KEYS = ['area', 'instrumented_volume', 'depth_max', 'string_spacing', 'station_spacing', 'mirror_area'];

/** Why a detector can be left out, in the order the page counts them. */
export const LEFT_OUT = {
  one: 'record an outer size, but not the two a shape needs',
  extent: 'record an area, a volume, a depth or a spacing, not a width and a height (arrays, strings, mirrors)',
  inner: 'record only the size of an inner volume, which is not the size of the detector',
  none: 'have no sourced size of the detector in their record (a 3D model may show one part of it)',
};

function leftOutWhy(record) {
  const keys = Object.keys(record.specs || {});
  if (keys.some((key) => OUTER_KEYS.includes(key) && lengthSpec(record, key))) return 'one';
  if (keys.some((key) => EXTENT_KEYS.includes(key))) return 'extent';
  return keys.some((key) => INNER_KEY.test(key)) ? 'inner' : 'none';
}

// Where a record's size is a shield's and not the detector's, its wording says so in
// brackets ("505 cm (neutron shield)"), and the line-up writes that under the shape.
const shieldPart = (quantity) => (/\(([^()]*shield[^()]*)\)$/i.exec(quantity.display) || [])[1] || null;

/** How one record is drawn (shape, part, width, height, inner), or null. */
export function lineupEntry(record, roster = ROSTER) {
  if (!record || record.id === ICECUBE.id) return null;
  const size = (key) => ((NOT_THE_SIZE[record.id] || []).includes(key) ? null : lengthSpec(record, key));
  const make = (rule, label) => {
    const width = size(rule.width);
    const height = size(rule.height);
    if (!width || !height) return null;
    let inner = null;
    if (rule.inner) {
      const iw = lengthSpec(record, rule.inner.width);
      const ih = lengthSpec(record, rule.inner.height);
      // An inner outline that is missing or larger than the outer one is left out, not guessed.
      if (iw && ih && iw.metres <= width.metres && ih.metres <= height.metres) inner = { width: iw, height: ih, part: rule.inner.part, shape: rule.inner.shape || rule.shape };
    }
    return { id: record.id, label, record, shape: rule.shape, part: PARTS[record.id] || rule.part || shieldPart(width) || shieldPart(height), width, height, inner };
  };
  const listed = roster.find((entry) => entry.id === record.id);
  if (listed) {
    for (const rule of [...(listed.prefer || []).map((better) => ({ ...listed, ...better })), listed]) {
      const entry = make(rule, listed.label);
      if (entry) return entry;
    }
  }
  const whole = WHOLE_KEYS.some((key) => size(key));
  for (const rule of RULES) {
    if (rule.alone && whole) continue;
    const entry = make(rule, record.name);
    if (entry) return entry;
  }
  const ball = SPHERES[record.id];
  return ball ? make({ shape: 'sphere', width: ball.key, height: ball.key, part: ball.part }, record.name) : null;
}

/**
 * The line-up of every detector in the data: `drawn` entries, and `skipped` — every other
 * detector with the LEFT_OUT key that says why (IceCube, drawn in its own panel, is neither).
 */
export function buildLineup(atlas, roster = ROSTER) {
  const drawn = [];
  const skipped = [];
  for (const record of Object.values(atlas.detectors || {})) {
    if (record.id === ICECUBE.id) continue;
    const entry = lineupEntry(record, roster);
    if (entry) drawn.push(entry);
    else skipped.push({ id: record.id, name: record.name, why: leftOutWhy(record) });
  }
  return { drawn, skipped };
}

/**
 * Shelf-pack the shapes into rows at one scale: tallest first, a new row when the next
 * slot would pass `rowWidthM`. A shape's slot is `slotOf(entry)` metres wide (at least
 * its own width: the view widens it to fit the label). Every row shares the scale; a
 * row's height is its tallest shape. Returns
 * [{ items: [{ entry, x (metres from the row's start to the slot) }], widthM, heightM }].
 */
export function packRows(entries, rowWidthM, gapM, slotOf = (entry) => entry.width.metres) {
  const sorted = entries.slice().sort((a, b) => b.height.metres - a.height.metres || b.width.metres - a.width.metres);
  const rows = [];
  let row = null;
  for (const entry of sorted) {
    const need = slotOf(entry);
    if (!row || (row.items.length && row.widthM + gapM + need > rowWidthM)) {
      row = { items: [], widthM: 0, heightM: 0 };
      rows.push(row);
    }
    const x = row.items.length ? row.widthM + gapM : 0;
    row.items.push({ entry, x });
    row.widthM = x + need;
    row.heightM = Math.max(row.heightM, entry.height.metres);
  }
  return rows;
}

/** Search rows, so the search box reaches the line-up. */
export function scaleSearchEntries() {
  return [{
    type: 'view',
    id: `view:${VIEW_NAME}`,
    name: WORKING_TITLE,
    aliases: ['detector sizes', 'detector scale', 'how big is a detector', 'detector size comparison',
      'scale comparison', 'detectors to scale', 'Super-Kamiokande size', 'ATLAS size', 'IceCube size',
      'biggest detector', 'largest detector', 'biggest water tank', 'largest water tank'],
    subtitle: 'Detectors drawn at one true scale beside a person',
  }];
}

// ---- the word under a name -----------------------------------------------------------
const STATUS_WORDS = {
  active: '', upgrade: '', construction: 'under construction', commissioning: 'commissioning',
  proposed: 'proposed', approved: 'approved', planned: 'planned', completed: 'completed',
  decommissioned: 'decommissioned', shutdown: 'temporarily shut down',
};

/** A detector's state for the timeline, in words ('' while it runs). One selected year is read at
 * its end, and the current year today, so a pause that is over does not stand under a name. A
 * shutdown is a pause, and is never worded like an end. */
export function statusWord(segments, timelineState, now = new Date()) {
  const state = timelineState || {};
  let resolved = null;
  let month = null;
  if (!state.range && state.year != null) {
    month = monthIndex(state.year, state.year === now.getFullYear() ? now.getMonth() + 1 : 12);
    resolved = statusAtMonth(segments || [], month);
  } else {
    resolved = statusForTimeline(segments || [], state);
  }
  const status = resolved ? resolved.status : null;
  if (!status) {
    let reason = timelineAbsenceReason(segments || [], state.range || state.year != null ? state : { year: 2026 });
    if (month !== null && segments && segments.length) {
      reason = month > segments[segments.length - 1][1] ? 'ended' : (month < segments[0][0] ? 'not_yet' : 'gap');
    }
    if (reason === 'ended') return 'no longer operating';
    if (reason === 'not_yet') return 'not yet built';
    return 'no state recorded';
  }
  return Object.prototype.hasOwnProperty.call(STATUS_WORDS, status) ? STATUS_WORDS[status] : status;
}
