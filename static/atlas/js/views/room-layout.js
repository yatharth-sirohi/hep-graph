// room-layout.js — the arithmetic and the words of "Two detectors in one room" (models 4.3):
// where the two built models stand, where the figures and the floor's squares go, and the
// sentence that says their sizes. Pure: no DOM, no fetch, no three.js.

import { defaultFigures } from '../model3d/figure-sizes.js';
import { floorY } from '../model3d/flat.js';
import { detectorName } from './model-rows.js';

export const DEFAULT_PAIR = Object.freeze(['cms', 'super-kamiokande']);
export const CHOOSE_WORDS = 'Choose two different detectors.';
const SQUARES = [1, 10, 100, 1000];
const LEAST_SQUARES = 6;
const BUS = { x: 12, z: 2.5 };
const BUILDING = { x: 15, height: 30, z: 15 };
/** A model lower than this can be hidden by the bus or a deeper neighbour; the bus this far
 * in front of it hides none of it. */
const LOW_M = 8;
const CLEAR_M = 7;
const ARRAYS = new Set(['string-array', 'surface-array']);
/** An array outline that draws one tank alone is this narrow or narrower, in metres. */
const SPREAD_FROM_M = 50;

/** The shapes that draw an array unit by unit. */
const UNIT_KINDS = new Set(['strings', 'ground_units', 'surface_units']);
/** The direction the home view looks back along (views/room.js): from the front, only a
 * little to the right (more, and the right one stands in front of the left) and well from
 * above (so that lengths show and the cuts open towards the reader). */
export const VIEW_FROM = [0.157, 0.423, 0.892];

const extent = (box, i) => box.max[i] - box.min[i];
/** How far a model reaches over the ground: the larger of its two extents there. */
const across = (bundle) => Math.max(extent(bundle.bounds, 0), extent(bundle.bounds, 2));
const drawsUnits = (bundle, kinds = UNIT_KINDS) => bundle.layers.some((layer) => kinds.has(layer.geom.kind));
// An array that is really drawn spread out: not the one unit of it that an outline draws, and
// not one solid block for the whole of its volume (KM3NeT/ARCA's, 1 km across), which stands
// in the room as any other detector does.
// (Two stations in a line make a box with no width: how far apart counts, not which way.)
const spread = (bundle) => ARRAYS.has(bundle.template) && across(bundle) > SPREAD_FROM_M && drawsUnits(bundle);
const moved = (box, offset) => ({ min: box.min.map((v, i) => v + offset[i]), max: box.max.map((v, i) => v + offset[i]) });

/** Whether most of a box's front would be out of sight behind another box in the home view:
 * nine points of the front, each followed towards the eye. */
function outOfSight(box, other) {
  const steps = [0.1, 0.5, 0.9];
  const points = steps.flatMap((u) => steps.map((v) => [
    box.min[0] + u * extent(box, 0), box.min[1] + v * extent(box, 1), box.max[2]]));
  const behind = (point) => {
    let from = 0;
    let to = Infinity;
    VIEW_FROM.forEach((d, i) => {
      const ends = [(other.min[i] - point[i]) / d, (other.max[i] - point[i]) / d];
      from = Math.max(from, Math.min(...ends));
      to = Math.min(to, Math.max(...ends));
    });
    return from <= to;
  };
  return points.filter(behind).length > 0.4 * points.length;
}

/** The two slugs an address names (none: the default pair), or null when it names no pair. */
export function parsePair(arg, known) {
  const pair = arg ? String(arg).split(',') : [...DEFAULT_PAIR];
  return pair.length === 2 && pair[0] !== pair[1] && pair.every((slug) => known.includes(slug)) ? pair : null;
}

/** The largest of 1, 10, 100 (or 1,000) m that gives at least six squares across `width`. */
export function gridSquare(width) {
  return SQUARES.filter((s) => width / s >= LEAST_SQUARES).at(-1) ?? SQUARES[0];
}

/**
 * Where the pair stands. Both on one floor at y = 0 (arrays keep their depth: their floor is
 * the surface), side by side along x about x = 0, each centred on z = 0 (a low one: see below).
 * Returns {offsets, boxes, gap, width, square, places, figuresDefault}.
 */
export function roomLayout(a, b) {
  const pair = [a, b];
  // (an array in a line from front to back is as wide, for this, as it is long: two such
  // lines a couple of metres apart would be one line)
  const wide = (bundle) => (spread(bundle) ? across(bundle) : extent(bundle.bounds, 0));
  const gap = Math.max(2, 0.05 * Math.max(wide(a), wide(b)));
  const offsets = pair.map((bundle, i) => [
    i === 0 ? -gap / 2 - bundle.bounds.max[0] : gap / 2 - bundle.bounds.min[0],
    -floorY(bundle) + 0, // (+ 0: never a negative zero)
    -(bundle.bounds.min[2] + bundle.bounds.max[2]) / 2 + 0,
  ]);
  const boxes = pair.map((bundle, i) => moved(bundle.bounds, offsets[i]));
  // A low one does not stand back beside a deeper one, which (seen from the front right) would
  // be in front of it: their fronts are then in one line. A spread array hides only what hangs
  // below the floor, as it does itself (a few short strings on the sea bed beside IceCube).
  // A taller one stands back all the same, unless the other would then hide most of its front
  // (anything beside a block 1 km across).
  const sunk = (box) => box.max[1] < 0;
  boxes.forEach((box, i) => {
    const other = boxes[1 - i];
    if (spread(pair[i]) || other.max[2] <= box.max[2]) return;
    const low = box.max[1] < LOW_M && !(spread(pair[1 - i]) && !sunk(box));
    if (!low && !outOfSight(box, other)) return;
    offsets[i][2] += other.max[2] - box.max[2];
    boxes[i] = moved(pair[i].bounds, offsets[i]);
  });
  const width = boxes[1].max[0] - boxes[0].min[0];
  // The floor's squares are sized for the width, or for an array that reaches farther front to
  // back than the pair is wide (two eyes 12.6 km apart in a line, beside anything).
  const reach = Math.max(width, ...pair.filter(spread).map((bundle) => extent(bundle.bounds, 2)));
  // The bus and the building come with the larger of the two (DECISIONS 43).
  const figuresDefault = defaultFigures(Math.max(...pair.flatMap((bundle) => [0, 1, 2].map((i) => extent(bundle.bounds, i)))));

  // The figures stand by what stands on the floor: an array is far wider than they are, and
  // what hangs wholly below the floor is not by them.
  const standing = boxes.filter((box, i) => !spread(pair[i]) && !sunk(box));
  const front = standing.length ? Math.max(...standing.map((box) => box.max[2])) : 0;
  // A low one just behind the bus would be out of sight (seen from above, the bus hides the
  // floor for twice its height): the bus then stands farther forward.
  const covered = standing.filter((box) => box.max[1] < LOW_M && box.min[0] < BUS.x / 2 && box.max[0] > -BUS.x / 2 - 2);
  const busZ = Math.max(front + 3, ...covered.map((box) => box.max[2] + CLEAR_M)) + BUS.z / 2;
  // The building goes behind the lower of the two, so that it is not hidden; beside its
  // outer end when even that one is as tall as the building.
  const low = standing.length
    ? boxes.indexOf([...standing].sort((p, q) => p.max[1] - q.max[1])[0]) : null;
  let buildingX = 0;
  let back = 0;
  if (low !== null) {
    const box = boxes[low];
    const hidden = box.max[1] >= BUILDING.height;
    // One in a long row from front to back has its far end high in the picture, where a building
    // behind it would seem to stand on it: the building then stands beside that end.
    const long = extent(box, 2) > Math.max(3 * extent(box, 0), BUILDING.height);
    const outer = low === 0 ? box.min[0] - BUILDING.x / 2 - 2 : box.max[0] + BUILDING.x / 2 + 2;
    buildingX = hidden || long ? outer : (box.min[0] + box.max[0]) / 2;
    // and never into the other one
    const other = boxes[1 - low];
    if (standing.includes(other)) {
      buildingX = low === 0 ? Math.min(buildingX, other.min[0] - BUILDING.x / 2 - 2)
        : Math.max(buildingX, other.max[0] + BUILDING.x / 2 + 2);
    }
    back = box.min[2];
    if (long) back += BUILDING.z + 4; // level with the far end, not behind it
  }
  const places = {
    // beside each other, so that their names do not fall on one another
    // (in a pair too small to bring them, the person stands close, so as not to shrink the pair)
    person: figuresDefault.bus ? [-BUS.x / 2 - 2, 0, busZ + BUS.z / 2] : [0, 0, front + 1],
    bus: [0, 0, busZ],
    building: [buildingX, 0, back - 4 - BUILDING.z / 2],
  };
  return { offsets, boxes, gap, width, square: gridSquare(reach), places, figuresDefault };
}

export const squareWords = (square) => `Each square is ${square.toLocaleString('en-US')} m.`;

// ------------------------------------------------------------------ words

// Ordinary first words only are lowered in the middle of a sentence; a name keeps its capital.
const PROPER = new Set(['Cherenkov', 'Grande', 'Range']);
// A part named with an article or as one of several: "The two eyes", "One INGRID module".
const COUNTED = /^(the|an?|one) /i;
function inSentence(name) {
  const [first, second = ''] = name.split(/[ ,]+/);
  // (after "One" a name may follow: the count is lowered all the same)
  const ordinary = /^[A-Z][a-z]+(-[a-z]+)*$/.test(first) && !PROPER.has(first)
    && (COUNTED.test(name) || !/^[A-Z]/.test(second));
  return ordinary ? name[0].toLowerCase() + name.slice(1) : name;
}

const unbracketed = (name) => name.replace(/ \([^)]*\)$/, '');
/** A name that is a plural ("MAGIC telescopes", "RNO-G stations") takes "the", "have" and "their". */
const plural = (bundle) => /(stations|telescopes|instruments)$/.test(unbracketed(bundle.name));

/**
 * The one part a simple outline draws, or null when it draws the whole (a shell whose layer
 * says "whole" or "outline", a stack of planes, the strings of an array, or a layered model).
 */
export function drawnPart(bundle) {
  if (bundle.level !== 'shell' || bundle.layers.length !== 1) return null;
  const { id, name } = bundle.layers[0];
  // A stack of planes is the whole only when its name says planes: NuTeV's calorimeter is a part.
  if ((id === 'planes' && /planes/i.test(name)) || id === 'strings' || /whole|outline/i.test(name)) return null;
  const words = name.replace(/ \((of [\d,]+)\)/, ' $1').replace(/ \([^)]*\)/g, '');
  return inSentence(words);
}

/** The detector's name as it is said here: "CMS", "one of the RENO detectors". */
export function shortName(bundle) {
  // Several detectors of one kind. ("Grande array with the KASCADE detectors" is an array.)
  if (/ detectors$/.test(bundle.name) && !/ with /.test(bundle.name)) return `one of the ${bundle.name}`;
  const name = detectorName(bundle.name);
  // "KATRIN spectrometer", "IceCube in-ice array", "MAGIC telescopes": a thing with an article,
  // whatever follows the name in brackets ("SWGO water-Cherenkov array (planned)").
  const thing = /(spectrometer|array|apparatus|chamber|counter|complex|detector|telescope|calorimeter|outriggers|module|prototype|TPC)( with .+)?$/i.test(unbracketed(name));
  return thing || plural(bundle) ? `the ${name}` : name;
}

/** The name, and after it the part that is drawn when that is not the whole detector. */
export function subjectName(bundle) {
  const name = shortName(bundle);
  const part = drawnPart(bundle);
  if (!part) return name;
  // "one water tank of 300" and "the two eyes" are said as they are; any other part is the detector's.
  // (and "the radio antennas of one station", which says itself what it is of)
  const words = COUNTED.test(part) ? part
    : `${/ of /.test(part) ? 'the' : plural(bundle) ? 'their' : 'its'} ${part}`;
  // A name that ends in brackets takes the part into them, not a second pair after them.
  return name !== unbracketed(name) ? `${name.slice(0, -1)}; ${words})` : `${name} (${words})`;
}

export const sentenceStart = (words) => words.charAt(0).toUpperCase() + words.slice(1);

export const roomTitle = (a, b) => `${sentenceStart(shortName(a))} and ${shortName(b)} in one room`;

/** "CMS is 21.6 m long and 14.6 m across." from the sourced words of the model. */
export function sizeSentence(bundle) {
  const parts = bundle.size_text.split(', ');
  // An array's words start with a count ("4 telescopes", "162 tanks in 81 stations"), in any
  // unit word; a size starts with a length.
  const count = /^(about )?[\d,]+ (?!(?:mm|cm|m|km|ft|inch|inches)\b)[a-z][a-z -]*( in (about )?[\d,]+ [a-z]+)?$/i.test(parts[0]);
  const words = !count && parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : bundle.size_text;
  const verb = plural(bundle) ? ['have', 'are'] : ['has', 'is'];
  return `${sentenceStart(subjectName(bundle))} ${verb[count ? 0 : 1]} ${words}.`;
}

const times = (r) => r.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * How the two compare, from the drawn boxes (the bundles' bounds): heights; the depth an
 * array under ice or water reaches against the other's height; widths when an array is spread
 * over the ground, where its height is only that of one station.
 */
export function ratioSentence(a, b) {
  const surface = [a, b].some((m) => m.template === 'surface-array' && spread(m));
  // (an array is as wide as it reaches, whichever way its stations lie)
  const size = (m) => (!surface ? extent(m.bounds, 1) : spread(m) ? across(m) : extent(m.bounds, 0));
  const [big, small] = size(a) >= size(b) ? [a, b] : [b, a];
  const ratio = size(big) / size(small);
  const [B, S] = [sentenceStart(subjectName(big)), subjectName(small)];
  const word = surface ? 'wide' : 'tall';
  if (times(ratio) === '1.0') return `${B} and ${S} are about as ${word} as each other.`;
  // (strings hang down from the surface; an array drawn as one block of its volume stands)
  const deep = (m) => !surface && m.template === 'string-array' && drawsUnits(m, new Set(['strings']));
  const is = (m) => (plural(m) ? 'are' : 'is');
  if (deep(big)) {
    const reaches = plural(big) ? 'reach' : 'reaches';
    return deep(small) ? `${B} ${reaches} ${times(ratio)} times as far down as ${S}.`
      : `${B} ${reaches} ${times(ratio)} times as far down as ${S} ${is(small)} tall.`;
  }
  return `${B} ${is(big)} ${times(ratio)} times as ${word} as ${S}.`;
}

/** What a reader must be told about an array that hangs below the floor, or null. */
export function depthNote(bundle) {
  if (bundle.template !== 'string-array') return null;
  const tops = bundle.layers.filter((l) => l.geom.kind === 'strings').map((l) => -l.geom.y1);
  if (!tops.length) return null;
  // Ice or water as the model's own frame says; where it says neither (ARA), neither is claimed.
  const origin = bundle.frame?.origin ?? '';
  const under = /\bice\b/i.test(origin) ? 'under the ice'
    : /\b(sea|lake|ocean|water)\b/i.test(origin) ? 'under water' : 'below the surface';
  const top = Math.round(Math.min(...tops)).toLocaleString('en-US');
  const [lies, its] = plural(bundle) ? ['lie', 'Their'] : ['lies', 'Its'];
  return `${sentenceStart(shortName(bundle))} ${lies} ${under}. ${its} top is ${top} m down.`;
}

const metres = (v) => `${Number(v.toPrecision(3)).toLocaleString('en-US')} m`;

/** The rows of the table of sizes: [heading, of the left one, of the right one]. */
export function sizeRows(a, b) {
  const tall = [a, b].some((m) => m.template === 'string-array') ? 'Drawn from top to bottom' : 'Drawn height';
  return [
    ['Size, from the sources', a.size_text, b.size_text],
    [tall, metres(extent(a.bounds, 1)), metres(extent(b.bounds, 1))],
    ['Drawn left to right', metres(extent(a.bounds, 0)), metres(extent(b.bounds, 0))],
    ['Drawn front to back', metres(extent(a.bounds, 2)), metres(extent(b.bounds, 2))],
  ];
}

/** An outline of one vessel, given by its inside size and a sourced wall that the drawing adds. */
const walled = (bundle) => Boolean(drawnPart(bundle))
  && ['Inner diameter', 'Wall thickness'].every((label) => bundle.layers[0].facts.some((f) => f.label === label));

/** The notes under the sentence: depth, parts drawn beyond the stated size, faint parts, the model's own note. */
export function roomNotes(bundle) {
  const name = sentenceStart(shortName(bundle));
  const beyond = bundle.layers.filter((l) => l.beyond_envelope).map((l) => l.name);
  return [
    depthNote(bundle),
    // (KATRIN's vessels are apart: without this the far tube reads as a loose line)
    bundle.slug === 'katrin' ? `The ${metres(extent(bundle.bounds, 2))} runs from the source tube at the far end to the tank; the sections between them are not drawn.` : null,
    drawnPart(bundle) ? bundle.configuration?.text : null,
    beyond.length ? `${name}: ${beyond.join(', ')} ${beyond.length === 1 ? 'reaches' : 'reach'} beyond the stated size, so the drawing is larger than the sentence says.` : null,
    walled(bundle) ? `${name}: the size given is inside the wall. The drawing adds the wall, so it is larger.` : null,
    bundle.size_note ? `${name}: ${bundle.size_note}` : null,
    bundle.layers.some((l) => l.ghost) ? `${name}: faint parts have no sourced size.` : null,
  ].filter(Boolean);
}
