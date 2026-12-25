// describe.js — the words shared by every model view (the viewer, its flat fallback, fire,
// the room), and the few formatting rules behind them. Pure: no DOM, no fetch, no three.js.
//
// The long text description of a model is NOT made here: models.describe (Python) writes it
// into the built bundle as `text`, so that it exists without any of this code. Sizes of
// parts are printed from the sourced `display` of their facts; a unit is never converted.

import { ROLES, roleLabel } from './palette.js';

export const WORDS = Object.freeze({
  lead: 'Drag to turn it. Choose a part to see what it does and where its size comes from.',
  cut: 'Cut open',
  walk: 'Walk in from the centre',
  walkBeam: 'Walk along the beam',
  stepOutside: 'Step outside',
  showBuilding: 'Show bus and building',
  hideBuilding: 'Hide bus and building',
  reset: 'Reset view',
  goTo: 'Go to this part',
  previous: 'Previous part',
  next: 'Next part',
  notDrawn: 'Not drawn',
  sizeNotSourced: 'Size not sourced.',
  sizePartlySourced: 'Size only partly sourced.',
  ghostDrawing: 'It is drawn faintly, filling the space between its neighbours.',
  evidence: 'Where these numbers come from',
  sourcesFailed: 'The sources did not load. Try again.',
  tryAgain: 'Try again',
  describeSummary: 'Describe this model in words',
  distanceLabel: 'Distance from the centre',
  figuresNote: 'Person, bus and building are typical sizes, for scale.',
  person: 'Person, 1.8 m',
  bus: 'Bus, 12 m long',
  building: 'Ten-storey building, 30 m',
  tooSmall: ': too small to see from here',
  noWebGL: 'This browser cannot show the 3D view. Here is a flat drawing at the same scale.',
  loadFailed: 'The 3D view did not load.',
  stopped: 'The 3D view stopped. Reload to try again.',
  method: 'Every solid shape is drawn at one scale, in metres, from the numbers quoted beside it. '
    + 'Faint shapes have no sourced size. Colours show what a part does; they are not its real colours.',
  faintNote: 'Faint parts have no fully sourced size.',
  enlargedNote: 'Stations are marked larger than they are.',
  thinned: 'Sensors are thinned, so the inside shows:',
});

const ARRAYS = new Set(['string-array', 'surface-array']);

/** Whether a model can be shown cut open. Units standing on the ground have no inside to open,
 * and neither has an outline that is one filled solid (`solid_outline`, hepgraph/atlas/models.py):
 * a cut takes a station away, or shows grey where nothing is drawn. (An array with one station
 * drawn in detail can: that tank opens.) */
export const canCut = (bundle) => !bundle.solid_outline && bundle.layers.some((l) => l.geom.kind !== 'ground_units');
/** Whether it starts cut open (and is cut in a room): strings in ice or water start closed. */
export const opensCut = (bundle) => canCut(bundle) && !ARRAYS.has(bundle.template);
/** Whether there is anything to walk into. */
export const canWalk = (bundle) => !bundle.solid_outline;
const SPECTROMETERS = new Set(['forward-spectrometer', 'long-spectrometer']);

/** The heading of the list of parts, by the model's template. */
export function listHeading(template) {
  if (ARRAYS.has(template) || template === 'plane-stack') return 'Parts';
  return SPECTROMETERS.has(template) ? 'Parts, along the beam' : 'Parts, from the inside out';
}

export const stageLabel = (name) => `3D model of ${name}. Use the arrow keys to turn it.`;

/** A model's `draws` in words (hepgraph/atlas/models.py DRAWS_WORDS; a test compares), and
 * the gallery's heading for the outlines that draw it. */
export const DRAWS = Object.freeze({
  whole: { words: "The whole detector's outline", heading: 'Whole detectors' },
  outer_structure: { words: "The detector's outermost structure", heading: 'Outermost structures' },
  main_volume: { words: 'The main sensitive volume', heading: 'Main sensitive volumes' },
  part: { words: 'One part of the detector', heading: 'One part' },
});

/** "Telescopes are marked larger than they are.", or of one: "The telescope is marked ...". */
export function enlargedNote(unit, lone = false) {
  if (!lone) return WORDS.enlargedNote.replace('Stations', unit.charAt(0).toUpperCase() + unit.slice(1));
  const one = unit.replace(/ies$/, 'y').replace(/(x|ch|sh|ss)es$/, '$1').replace(/s$/, '');
  return `The ${one} is marked larger than it is.`;
}

/**
 * The note under a drawing whose units are marked: from [{unit, count}] of the marked parts,
 * one sentence for each kind of unit ("Telescopes are marked larger than they are.").
 */
export function enlargedWords(marked) {
  const counts = new Map();
  for (const { unit, count } of marked) counts.set(unit, (counts.get(unit) ?? 0) + count);
  return [...counts].map(([unit, count]) => enlargedNote(unit, count === 1)).join(' ');
}

/** A part's role as said: an outline of a whole detector is not called support structure. */
export const layerRole = (layer) => layer.role_words ?? roleLabel(layer.role);

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "21.6 m long, 14.6 m across. 7 parts, 6 with sourced sizes." */
export function modelSubtitle(bundle) {
  const parts = bundle.layers.length;
  const sourced = bundle.layers.filter((l) => !l.ghost).length;
  const size = bundle.size_text.charAt(0).toUpperCase() + bundle.size_text.slice(1); // may start "about"
  const said = `${plural(parts, 'part')}, ${sourced} with sourced sizes.`;
  if (!bundle.draws) return `${size}. ${said}`;
  // Where one part alone is drawn, which one.
  const which = bundle.draws === 'part' && parts === 1 ? `, ${namedPart(bundle.layers[0].name)}` : '';
  return `${DRAWS[bundle.draws].words}${which}: ${bundle.size_text}. ${said}`;
}

/** A number to `digits` significant figures, with no trailing zeros. */
export function formatNumber(value, digits = 3) {
  if (!Number.isFinite(value)) return '';
  const rounded = Number(value.toPrecision(digits));
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 10 });
}

/** A length in metres as it is said about a drawn position (not about a sourced size). */
export function formatMetres(metres, digits = 2) {
  return `${formatNumber(metres, digits)} m`;
}

// How a fact's label reads after its value: "6.3 m inner diameter". An inner diameter says so in
// full: in one list it stands beside inner radii, and the two must not be taken for each other.
const SUFFIX = {
  'inner diameter': 'inner diameter', 'outer diameter': 'across', 'inner radius': 'inner radius',
  'outer radius': 'outer radius', diameter: 'across', radius: 'radius', length: 'long', width: 'wide', height: 'tall', thickness: 'thick',
};

/** One fact in a few words, from its sourced display. */
export function factPhrase(fact) {
  const display = fact?.quantity?.display;
  if (!display) return '';
  const label = String(fact.label ?? '').toLowerCase();
  if (Object.hasOwn(SUFFIX, label)) return `${display} ${SUFFIX[label]}`;
  // A count: "25,587 of them", "494 PMTs", "78 strings" (never "number 494 PMTs").
  if (label === 'number' || label === 'strings') return /^[\d,. ]+$/.test(display) ? `${display} of them` : display;
  return label ? `${label} ${display}` : display;
}

/** What is said of a faint part: it may still have a sourced width or height of its own. */
export function ghostWords(layer) {
  const partly = (layer.facts ?? []).some((f) => f.label !== 'Number' && !/^(Position|Lowest point)/.test(f.label));
  return partly ? WORDS.sizePartlySourced : WORDS.sizeNotSourced;
}

/** The notes under a part's numbers; a part is not said to be see-through twice. */
export function panelNotes(layer, extraNote) {
  const twice = layer.drawn_note?.includes('Drawn see-through');
  return [layer.drawn_note, twice ? null : extraNote, layer.beyond_envelope].filter(Boolean);
}

/** A field as said: a peak is the most it reaches, not what it is. */
export function fieldText(field) {
  const display = field.quantity.display;
  return field.peak && !/^(up to|at most|peak|max)/i.test(display) ? `up to ${display}` : display;
}

/** The list's rows: a part each, and one row holding the parts that share a `group`. */
export function listRows(layers) {
  const rows = [];
  const groups = new Map();
  for (const layer of layers) {
    if (!layer.group) rows.push({ layer });
    else if (groups.has(layer.group)) groups.get(layer.group).layers.push(layer);
    else {
      groups.set(layer.group, { group: layer.group, layers: [layer] });
      rows.push(groups.get(layer.group));
    }
  }
  return rows;
}

const detail = (layer) => (layer.ghost ? ghostWords(layer).slice(0, -1).toLowerCase() : factPhrase(layer.facts?.[0]));

/** The second line of a part's row: "Magnet · 6.3 m inner diameter". */
export function rowDetail(layer) {
  const second = detail(layer);
  return second ? `${layerRole(layer)} · ${second}` : layerRole(layer);
}

/** What the live region says when a part is chosen. */
export function announceLayer(layer) {
  const second = detail(layer);
  const sentence = second ? ` ${second[0].toUpperCase()}${second.slice(1)}.` : '';
  return `${layer.name}. ${layerRole(layer)}.${sentence}`;
}

export const visibilityLabel = (layer, visible) => `${visible ? 'Hide' : 'Show'} ${layer.name}`;

// "Silicon strip tracker" -> "silicon strip tracker". Only these ordinary first words are
// lowered: a part is named as the experiment names it, so an unknown word may be a proper
// name ("Borexino", "Cherenkov", "Daya Bay") and keeps its capital.
const ORDINARY = new Set(('Active Argon Barrel Beam Brass Buffer Calorimeter Central Coil Cryostat Detector '
  + 'Dipole Electromagnetic Endcap Endcaps Forward Hadron Hadronic Inner Instrumented Iron Lead Light '
  + 'Liquid Magnet Main Mineral Muon Neutron Outer Photomultiplier Pixel Plastic Shield Silicon Solenoid '
  + 'Steel Superconducting Surface Target Tank Time Toroid Tracker Tracking Transition Vertex Veto Water '
  + 'Xenon Acrylic Air Anode Assembly End-cap Field Infill Liquid-argon Photomultipliers Pinch Scintillator '
  + 'Sensor Stainless Straw Tile Trigger Tritium Bubble Copper Cylindrical Drift Gas Germanium Liquid-scintillator '
  + 'Liquid-xenon Microwave Stainless-steel').split(' '));
const lowerFirst = (name) => (ORDINARY.has(name.split(/[ ,]/)[0]) ? name[0].toLowerCase() + name.slice(1) : name);

/** A part as it is named inside a sentence: "the hadron calorimeter, barrel". A name in
 * capitals all through ("Time Projection Chamber") keeps its first one, and a name that
 * counts ("One CsI(Tl) crystal", "The two eyes") takes no second "the". */
export function namedPart(name) {
  if (/^(The|A|An|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten) /.test(name)) return `${name[0].toLowerCase()}${name.slice(1)}`;
  return `the ${/^[A-Z][a-z]+ [A-Z][a-z]/.test(name) ? name : lowerFirst(name)}`;
}

/** Down a spectrometer's beam, what the walk's distances are measured from, in the words of the
 * model's frame ("the collision point"); null for every other template. */
export function beamZero(bundle) {
  if (!SPECTROMETERS.has(bundle.template)) return null;
  const words = bundle.frame?.origin?.split(/[.;](?:\s|$)/)[0];
  return words ? words[0].toLowerCase() + words.slice(1) : 'the zero of the model';
}

/** The words on the button that starts the walk. Down a spectrometer's beam the walk runs
 * beside the beam line, from the model's zero point on: it does not start from a centre. */
export const walkButtonWords = (bundle) => (beamZero(bundle) ? WORDS.walkBeam : WORDS.walk);

/** The label of the walk's slider. */
export const walkLabel = (bundle) => (beamZero(bundle) ? 'Place along the beam' : WORDS.distanceLabel);

/**
 * What the walk's words need to know of a model: `drawn`, where it draws only a piece of the
 * detector (to be outside that piece is not to be outside the detector), and `among`, the units
 * of a ground array, which one walks among and does not face.
 */
export function walkContext(bundle) {
  const piece = bundle.draws === 'part' || bundle.draws === 'main_volume';
  const one = piece && bundle.layers.length === 1;
  const units = bundle.template === 'surface-array'
    ? bundle.layers.find((l) => l.geom.kind === 'ground_units' && l.geom.count > 1) : null;
  return {
    drawn: piece ? { name: one ? namedPart(bundle.layers[0].name) : 'the parts drawn', only: one } : null,
    among: units ? units.geom.unit_word ?? 'stations' : null,
  };
}

/** The line that says where the walker is: "You are inside the hadron calorimeter, barrel."
 * `where` is walkState's ('inside', 'facing' or 'outside'); `context` is walkContext's. */
export function whereWords(where, layer, { drawn = null, among = null } = {}) {
  if (where === 'outside') {
    if (!drawn) return 'You are outside the detector.';
    return `You are outside ${drawn.name}${drawn.only ? ', the only part drawn' : ''}.`;
  }
  if (among && where === 'facing') return `You are among the ${among}.`;
  if (!layer) return 'You are between parts.';
  return `You are ${where} ${namedPart(layer.name)}.`;
}

/** The slider's value in words while walking, agreeing with whereWords: a part is one the eye
 * is "in" only when it holds the eye. Down a beam (`zero`: beamZero) the distance is that of
 * the point looked at and stands alone: the part faced may be metres nearer. */
export function walkText(distance, layer, where = 'inside', zero = null, { drawn = null, among = null } = {}) {
  const metres = formatMetres(distance);
  if (zero) return `Looking at a point ${metres} from ${zero}`;
  if (where === 'outside') return `${metres}, outside ${drawn?.name ?? 'the detector'}`;
  if (among && where === 'facing') return `${metres}, among the ${among}`;
  return `${metres}, ${layer ? `${where === 'inside' ? 'in' : 'facing'} ${namedPart(layer.name)}` : 'between parts'}`;
}

/** The note added to a picture saved while walking (`where`, `zero` and `context` as in
 * walkText). Down a beam the eye is beside the line, so the picture is not said to be taken
 * from inside. */
export function walkNote(distance, where = 'inside', zero = null, { drawn = null, among = null } = {}) {
  const metres = formatMetres(distance);
  if (zero) return `Seen from beside the beam line, looking at a point ${metres} from ${zero}.`;
  let from = 'inside';
  if (where === 'outside') from = `outside ${drawn?.name ?? 'the detector'}`;
  else if (among && where === 'facing') from = `among the ${among}`;
  return `Seen from ${from}, ${metres} from the centre.`;
}

/** The roles present in a set of layers, in legend order: [{role, label}]. */
export function legendRoles(layers) {
  return Object.keys(ROLES).flatMap((role) => {
    const labels = [...new Set(layers.filter((l) => l.role === role).map(layerRole))];
    return labels.map((label) => ({ role, label }));
  });
}
