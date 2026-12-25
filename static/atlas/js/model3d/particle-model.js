// particle-model.js — the physics of "Fire a particle" (models.md 4.1; BUILD_PLAN corrections
// 1, 9 and 36): what one particle does in one collider barrel, seen along the beam. Pure: no
// DOM, no fetch, no three.js, so tests/test_atlas_activities.py runs it in Node.
//
// It is a drawing with rules, not a simulation. Every size, the field and the energy a muon
// loses come from the built model bundle; the rules are stated on screen (SIMPLIFICATIONS).
//
// Coordinates are the model's: metres, z along the beam, the end-on view looks down -z.
// The field is drawn along +z (towards the reader). The sources give its strength and say it
// lies along the beam, not which way, so the sense of the bend is the drawing's choice.

export const PARTICLES = [
  { id: 'electron', name: 'Electron', charged: true, ends: 'em' },
  { id: 'photon', name: 'Photon', charged: false, ends: 'em' },
  { id: 'muon', name: 'Muon', charged: true, ends: 'muon' },
  { id: 'pion', name: 'Pion (a charged hadron)', short: 'Pion', charged: true, ends: 'had' },
  { id: 'neutron', name: 'Neutron (a neutral hadron)', short: 'Neutron', charged: false, ends: 'had' },
  { id: 'neutrino', name: 'Neutrino', charged: false, ends: 'none' },
];
export const particle = (id) => PARTICLES.find((p) => p.id === id) ?? null;

export const ENERGY_MIN = 0.5;
export const ENERGY_MAX = 100;
export const MAX_TRACKS = 6;
/** The slider's stops, GeV: closer together at low energy, where the outcome changes. */
export const ENERGIES = (() => {
  const run = (from, to, step) => Array.from({ length: Math.round((to - from) / step) },
    (_, i) => Math.round((from + i * step) * 10) / 10);
  return [...run(0.5, 3, 0.1), ...run(3, 10, 0.5), ...run(10, 30, 1), ...run(30, 100, 5), 100];
})();

export const clampEnergy = (value) => Number(Math.min(Math.max(value, ENERGY_MIN), ENERGY_MAX).toPrecision(3));

/** Radius of the curve, metres, of a unit charge with momentum `gev` at right angles to `tesla`. */
export const curveRadius = (gev, tesla) => gev / (0.3 * tesla);

/** Where the words about "what stops where" come from (the CMS particle-flow paper). */
export const STOP_SOURCE = 'src:cms-particle-flow-arxiv-2017';
export const STOP_CLAIMS = [
  { label: 'Electrons and photons', quote: 'Electrons and photons are then absorbed in an electromagnetic calorimeter (ECAL).' },
  { label: 'Charged and neutral hadrons', quote: 'Charged and neutral hadrons may initiate a hadronic shower in the ECAL as well, which is subsequently fully absorbed in the hadron calorimeter (HCAL).' },
  { label: 'Muons and neutrinos', quote: 'Muons and neutrinos traverse the calorimeters with little or no interactions.' },
  { label: 'Muon detectors', quote: 'While neutrinos escape undetected, muons produce hits in additional tracking layers called muon detectors, located outside the calorimeters.' },
].map((c) => ({ ...c, locator: 'arXiv:1706.04965, section 1, Introduction', sourceIds: [STOP_SOURCE] }));

const SHOWER = { em: 0.25, had: 0.45 }; // half angle of the drawn cone, radians
const SHOWER_LINES = 12;
const SHOWER_REACH = 0.6; // of the layer's depth
const END_DEPTH = 0.25; // a particle's end is a quarter of the way into the layer
// A muon under this many times the calorimeters' loss gets a note that a real one might not get
// so far: the line says every muon above the loss leaves, and near it that is too kind.
const LITTLE_TO_SPARE = 2;
const BEYOND = 1.05; // a particle that leaves is drawn this far out, in outer radii

const zOf = (g) => g.at?.[2] ?? 0;
const acrossMiddle = (g) => (g.z0 + zOf(g) <= 0 && g.z1 + zOf(g) >= 0) || (g.mirror && g.z0 === 0);
const onAxis = (g) => g.kind === 'tube' && g.axis === 'z' && !g.at?.[0] && !g.at?.[1] && acrossMiddle(g);
const radiiSourced = (layer) => !layer.ghost || (layer.role === 'muon_system'
  && layer.facts.filter((f) => /radius|diameter|Thickness/.test(f.label)).length === 2);

/** The barrel tubes the slice shows, from the inside out. */
export function barrelLayers(bundle) {
  return bundle.layers.filter((l) => onAxis(l.geom) && radiiSourced(l)).sort((a, b) => a.geom.r0 - b.geom.r0);
}

/** Where ALICE's missing all-round calorimeter is said (the ALICE performance paper). */
export const TRACKING_CLAIMS = [
  { label: 'ITS, TPC, TRD and TOF go all the way round; PHOS and the electromagnetic calorimeter (EMCal) do not', quote: 'The first four cover the full azimuth' },
  { label: 'The muon spectrometer is on one side, along the beam, not all round', quote: 'The MUON spectrometer covers \u22124.0 < \u03b7 < \u22122.5' },
].map((c) => ({ ...c, locator: 'arXiv:1402.4476, section 1 and figure 1', sourceIds: ['src:alice-performance-arxiv-2014'] }));

/** What the physics needs, read from a bundle whose `fire.ok` is true. A barrel with no
 * calorimeter layer at all (ALICE) is a "tracking" barrel: nothing in it stops a particle. */
export function detectorFrom(bundle) {
  const field = bundle.field.find((f) => f.kind === 'solenoid' && f.value && f.peak === false);
  const barrel = barrelLayers(bundle);
  const role = (name) => barrel.filter((l) => l.role === name);
  const coil = bundle.layers.find((l) => l.id === field.region);
  return {
    slug: bundle.slug,
    name: bundle.name,
    tesla: field.value,
    field,
    coil,
    coilRadius: coil.geom.r0,
    tracker: role('tracker'),
    em: role('em_calorimeter')[0],
    had: role('hadron_calorimeter')[0],
    muon: role('muon_system'),
    tracking: !role('em_calorimeter').length && !role('hadron_calorimeter').length,
    idLayers: role('particle_id'),
    muonLoss: bundle.muon_loss?.gev ?? null,
    muonLossQuantity: bundle.muon_loss?.quantity ?? null,
    outer: Math.max(...barrel.map((l) => l.geom.r1)),
  };
}

/** The end-on slice (correction 36): the barrel tubes only, each 0.5 m long about z = 0. */
export function sliceBundle(bundle) {
  const layers = barrelLayers(bundle).map((l) => ({
    ...l,
    ghost: false, // only the radii are drawn, and they are sourced
    drawn_note: l.ghost ? 'Its radii are sourced; its length is not, and this slice does not show it.' : l.drawn_note,
    geom: { ...l.geom, z0: -0.25, z1: 0.25, at: [l.geom.at?.[0] ?? 0, l.geom.at?.[1] ?? 0, 0], mirror: false },
  }));
  const outer = Math.max(...layers.map((l) => l.geom.r1));
  return {
    ...bundle,
    layers,
    not_drawn: [],
    envelope: null,
    bounds: { min: [-outer, -outer, -0.25], max: [outer, outer, 0.25] },
    frame: { ...bundle.frame, floor_y: -outer },
    text: `${bundle.name} seen along the beam: a thin slice of ${layers.length} barrel layers.`,
  };
}

const LAYER_WORDS = { em: 'electromagnetic calorimeter', had: 'hadron calorimeter' };

/** The particle's name for a track of this charge: a positive electron is a positron. */
export const trackKindName = (kind, charge) => (kind === 'electron' && charge > 0
  ? 'Positron' : particle(kind).short ?? particle(kind).name);

function words(kind, outcome, ending, charge) {
  const short = trackKindName(kind, charge).toLowerCase();
  if (outcome === 'curled') {
    return `The field bent it so tightly that it turned back before reaching the ${LAYER_WORDS[ending]}.`;
  }
  if (outcome === 'through') return 'The muon went through everything and left hits in the muon system.';
  if (outcome === 'left') return 'The neutrino left nothing. Physicists notice it only because some momentum is missing.';
  if (kind === 'muon') return 'The muon ran out of energy before the muon system.';
  if (particle(kind).charged) return `The ${short} left a curved track and stopped in the ${LAYER_WORDS[ending]}.`;
  return `The ${short} left no track. It stopped in the ${LAYER_WORDS[ending]}.`;
}

function trackingWords(kind, outcome, charge) {
  const short = trackKindName(kind, charge).toLowerCase();
  if (outcome === 'curled') return 'The field bent it so tightly that it turned back inside the tracking layers.';
  if (kind === 'neutrino') return 'The neutrino left nothing in any layer.';
  if (outcome === 'left') return `The ${short} left no track, and no layer of this slice stops it.`;
  return `The ${short} left a curved track through the tracking layers and left the slice. Nothing here stops it.`;
}

export const radiusWords = (track, det) => (track.radius === null
  ? 'It has no electric charge, so the field does not bend its path.'
  : `At ${track.energy} GeV in a ${det.tesla} T field the curve has a radius of ${formatRadius(track.radius)}.`);
export const formatRadius = (m) => `${Number(m.toPrecision(3))}\u00a0m`;

/**
 * One particle: {kind, energy, charge, phi, radius, outcome, layer, sentence, note,
 * dashed, points: [[x, y]], shower: [[[x, y], [x, y]]], marks: [[x, y]]}.
 * `outcome` is 'stopped', 'curled', 'through' or 'left'; `layer` is the id of the layer the
 * path ends in (null when it leaves the detector). `phi` is the starting direction, radians.
 */
export function trace(det, { kind, energy, charge = -1, phi = 0 }) {
  const what = particle(kind);
  const q = what.charged ? Math.sign(charge) || -1 : 0;
  const radius = q ? curveRadius(energy, det.tesla) : null;
  const coil = det.coilRadius;
  let ending = what.ends;
  if (ending === 'muon') ending = energy <= det.muonLoss ? 'had' : 'through'; // at the loss itself, nothing is left
  const layerFor = { em: det.em, had: det.had }[ending] ?? null;

  if (det.tracking) ending = 'out';

  const polar = (r, a) => [r * Math.cos(a), r * Math.sin(a)];
  const turnAt = (r) => 2 * Math.asin(Math.min(r / (2 * radius), 1));
  const onArc = (turn) => polar(2 * radius * Math.sin(turn / 2), phi - (q * turn) / 2);
  const arc = (to) => {
    const n = Math.max(16, Math.ceil(to / 0.03));
    return Array.from({ length: n + 1 }, (_, i) => onArc((to * i) / n));
  };
  // The point of the path at `r` from the beam, and the direction of travel there.
  const at = (r) => {
    if (!q) return { point: polar(r, phi), heading: phi };
    if (r <= coil) return { point: onArc(turnAt(r)), heading: phi - q * turnAt(r) };
    const exit = onArc(turnAt(coil));
    const heading = phi - q * turnAt(coil);
    const along = exit[0] * Math.cos(heading) + exit[1] * Math.sin(heading);
    const s = -along + Math.sqrt(along * along + r * r - coil * coil);
    return { point: [exit[0] + s * Math.cos(heading), exit[1] + s * Math.sin(heading)], heading };
  };
  const pathTo = (r) => {
    if (!q) return [[0, 0], polar(r, phi)];
    if (r <= coil) return arc(turnAt(r));
    return [...arc(turnAt(coil)), at(r).point];
  };
  const result = (fields) => ({
    kind, energy, charge: q, phi, radius, dashed: !q, shower: [], marks: [], note: '', ...fields,
    sentence: det.tracking ? trackingWords(kind, fields.outcome, q) : words(kind, fields.outcome, ending === 'through' ? 'had' : ending, q),
  });

  if (ending === 'out') {
    // Where a tracking barrel marks a charged particle: the tracker and identification layers.
    const seen = [...det.tracker, ...det.idLayers];
    if (q && 2 * radius < coil) {
      const end = Math.min(2 * radius, det.tracker.at(-1).geom.r1) * 0.95;
      return result({
        outcome: 'curled', layer: det.tracker.filter((l) => l.geom.r0 < end).at(-1)?.id ?? null,
        points: arc(2 * Math.PI - turnAt(end)),
      });
    }
    const marks = q ? seen.filter((l) => l.geom.r1 < coil).map((l) => at((l.geom.r0 + l.geom.r1) / 2).point) : [];
    return result({ outcome: q ? 'through' : 'left', layer: null, points: pathTo(det.outer * BEYOND), marks });
  }

  // Correction 1: a charged particle that cannot reach the coil, or the layer it would end
  // in, goes round in the field instead.
  const firstWall = ending === 'through' ? det.muon[0] : layerFor;
  if (q && firstWall && 2 * radius < Math.min(coil, firstWall.geom.r0)) {
    const inside = det.tracker.filter((l) => l.geom.r0 < 2 * radius);
    const track = inside.at(-1) ?? det.tracker[0];
    const end = (track.geom.r0 + Math.min(track.geom.r1, 2 * radius)) / 2;
    const turn = 2 * Math.PI - turnAt(end); // round once, and part of the way back
    const crossesEm = kind !== 'electron' && 2 * radius > det.em.geom.r0;
    return result({
      outcome: 'curled',
      layer: track.id,
      points: arc(turn),
      note: crossesEm ? 'Its loop crosses the electromagnetic calorimeter, where a real particle might stop.' : '',
    });
  }

  if (ending === 'through' || ending === 'none') {
    const r = det.outer * BEYOND;
    const note = ending === 'through' && energy < LITTLE_TO_SPARE * det.muonLoss
      ? 'It had little energy to spare after the calorimeters. A real muon like this might not get so far.' : '';
    const marks = ending === 'through' ? det.muon.map((l) => at((l.geom.r0 + l.geom.r1) / 2).point) : [];
    return result({ outcome: ending === 'none' ? 'left' : 'through', layer: null, points: pathTo(r), marks, note });
  }

  const { r0, r1 } = layerFor.geom;
  const end = r0 + END_DEPTH * (r1 - r0);
  // (A circle that reaches the layer but not this far into it ends at its furthest point.)
  const { point, heading } = at(end);
  const length = Math.min(SHOWER_REACH * (r1 - r0), r1 - end);
  const half = SHOWER[ending];
  // A muon runs out of energy bit by bit; it makes no shower.
  const shower = Array.from({ length: kind === 'muon' ? 0 : SHOWER_LINES }, (_, i) => {
    const a = heading + half * ((2 * i) / (SHOWER_LINES - 1) - 1);
    const l = length * (i % 2 ? 0.7 : 1);
    return [point, [point[0] + l * Math.cos(a), point[1] + l * Math.sin(a)]];
  });
  return result({ outcome: 'stopped', layer: layerFor.id, points: pathTo(end), shower });
}

/** What the page says it leaves out, for this detector. */
export function simplifications(det) {
  if (det.tracking) {
    return [
      'It shows one particle at a time. A real collision of lead nuclei makes thousands.',
      'Every particle leaves at right angles to the beam.',
      'No calorimeter goes all the way round ALICE: the electromagnetic calorimeter and PHOS cover only part of the circle and are not drawn, so here nothing stops a particle. A real electron, photon or hadron would often be absorbed in them or in the magnet.',
      'The field is the same everywhere inside the magnet and zero outside it. The sources say it runs along the beam, not which way, so the side a track turns to is a choice. That opposite charges turn opposite ways is not.',
      'Energy is treated as momentum times the speed of light. That is close for light particles and poor for a slow neutron.',
      'No energy is lost on the way, so each curve keeps one radius. A photon may turn into an electron and a positron in the material; that is not drawn.',
      'The marks where a track crosses a layer are drawings. The speed is not real.',
      'Only a thin slice across the middle is drawn: the barrel layers around the beam. The muon arm and other parts are not.',
    ];
  }
  const outside = det.had.geom.r0 < det.coilRadius
    ? 'In the real iron yoke outside the coil, muons bend back the other way and lose more energy; neither is shown.'
    : 'The outer toroid magnets, which bend muons along the beam direction, are not shown bending the track.';
  return [
    'It shows one particle at a time. A real collision makes hundreds.',
    'Every particle leaves at right angles to the beam.',
    `The field is the same everywhere inside the coil and zero outside it. ${outside}`,
    'The sources say the field runs along the beam, not which way. The drawing points it towards you, so the side a track turns to is a choice. That opposite charges turn opposite ways is not.',
    'Energy is treated as momentum times the speed of light. That is close for light particles and poor for a slow neutron.',
    `Real particles lose energy on the way; here each curve keeps one radius. Here every muon above ${det.muonLoss} GeV reaches the muon system and leaves, and no other does (the sourced loss is ${det.muonLossQuantity.display}). Real ones vary.`,
    'Some hadrons start their shower early, and a few get through. Electrons and photons can begin to shower in the tracker.',
    'Where a particle stops, the shower shapes and the muon hits are drawings. The speed is not real.',
    'Only a thin slice across the middle is drawn: the barrel layers around the beam. End caps and other parts are not.',
  ];
}

// ------------------------------------------------------------------ flat ribbons for drawing

/** A polyline cut into dashes of `dash` metres with `gap` metres between them. */
export function dashes(points, dash, gap) {
  const out = [];
  let run = [];
  let travelled = 0;
  const tiny = (dash + gap) * 1e-6; // a smaller step could round away to nothing and never end
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const length = Math.hypot(bx - ax, by - ay);
    let done = 0;
    while (done < length - tiny) {
      let phase = travelled % (dash + gap);
      if (phase > dash + gap - tiny) phase = 0;
      const on = phase < dash - tiny;
      const step = Math.min((on ? dash : dash + gap) - phase, length - done);
      const point = (d) => [ax + ((bx - ax) * d) / length, ay + ((by - ay) * d) / length];
      if (on) {
        if (!run.length) run.push(point(done));
        run.push(point(done + step));
      } else if (run.length) { out.push(run); run = []; }
      done += step;
      travelled += step;
    }
  }
  if (run.length) out.push(run);
  return out;
}

/** Two triangles per segment of a polyline, `width` metres wide, in the plane z; in order
 * along the path, so that a draw range reveals it from the start. */
export function ribbon(points, width, z) {
  const out = [];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const length = Math.hypot(bx - ax, by - ay);
    if (length < 1e-9) continue;
    const [ux, uy] = [(bx - ax) / length, (by - ay) / length];
    const [nx, ny] = [(-uy * width) / 2, (ux * width) / 2];
    // Half a width past each end, so that bends have no gaps.
    const [sx, sy, ex, ey] = [ax - (ux * width) / 4, ay - (uy * width) / 4, bx + (ux * width) / 4, by + (uy * width) / 4];
    out.push(sx + nx, sy + ny, z, sx - nx, sy - ny, z, ex - nx, ey - ny, z,
      sx + nx, sy + ny, z, ex - nx, ey - ny, z, ex + nx, ey + ny, z);
  }
  return out;
}
