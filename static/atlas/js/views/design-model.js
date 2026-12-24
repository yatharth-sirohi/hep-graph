// design-model.js — the rules of "Design a detector" (BUILD_PLAN correction 14). Pure: no DOM,
// no fetch, so tests/test_atlas_design.py runs it in Node.
//
// A design is a list of layers from the inside out. Which particle is charged and what kind of
// layer it ends in come from particle-model.js (the rules of "Fire a particle"), and so does the
// path that is drawn. This file only adds: which layers a design has, what each one records, and
// whether two kinds of particle leave the same record.

import { PARTICLES, barrelLayers, particle, trace } from '../model3d/particle-model.js';

export const LAYERS = [
  { id: 'tracker', name: 'Tracker', short: 'Tracker', role: 'tracker', does: 'Records the path of a charged particle. Stops nothing.' },
  { id: 'coil', name: 'Magnet coil', short: 'Coil', role: 'magnet', does: 'Makes a magnetic field in the space it surrounds, which bends charged particles there. Stops nothing.' },
  { id: 'ecal', name: 'Electromagnetic calorimeter', short: 'ECAL', role: 'em_calorimeter', does: 'Stops electrons and photons and measures their energy.' },
  { id: 'hcal', name: 'Hadron calorimeter', short: 'HCAL', role: 'hadron_calorimeter', does: 'Stops charged and neutral hadrons, and any electron or photon that reaches it, and measures their energy.' },
  { id: 'muon', name: 'Muon chambers', short: 'Muon', role: 'muon_system', does: 'Records charged particles that get this far. Stops nothing.' },
];
export const LAYER_IDS = LAYERS.map((l) => l.id);
export const layer = (id) => LAYERS.find((l) => l.id === id) ?? null;

export const KINDS = PARTICLES.map((p) => p.id);
export const ALL = 'all';
/** What this page calls each particle (the pion and neutron of "Fire a particle" stand for
 * any charged and any neutral hadron). */
export const NAMES = {
  electron: 'electron', photon: 'photon', muon: 'muon', pion: 'charged hadron', neutron: 'neutral hadron', neutrino: 'neutrino',
};
export const SYMBOLS = { electron: 'e', photon: 'γ', muon: 'μ', pion: 'π', neutron: 'n', neutrino: 'ν' };
const the = (kind) => `${kind === 'electron' ? 'an' : 'a'} ${NAMES[kind]}`;
const cap = (words) => words[0].toUpperCase() + words.slice(1);
export const list = (items, last = 'and') => (items.length < 2 ? items.join('')
  : `${items.slice(0, -1).join(', ')} ${last} ${items.at(-1)}`);

export const DEFAULT_DESIGN = ['tracker', 'ecal'];

/** Layer ids in order, each at most once; anything else is dropped. */
export function cleanDesign(ids) {
  return [...new Set(ids)].filter((id) => LAYER_IDS.includes(id));
}

// The layers that stop a particle, by the kind of layer particle-model.js says it ends in. An
// electron or photon that meets a hadron calorimeter first is stopped there.
const STOPPERS = { em: ['ecal', 'hcal'], had: ['hcal'], muon: [], none: [] };

/** Where a particle's way ends (the index of the layer, or -1) and what the layers on the way
 * record: {stop, stopAt, marks: ['tracker'|'muon'|'ecal'|'hcal'], bends}. */
export function record(design, kind) {
  const what = particle(kind);
  const stopAt = design.findIndex((id) => STOPPERS[what.ends].includes(id));
  const reach = stopAt < 0 ? design : design.slice(0, stopAt + 1);
  const marks = reach.filter((id, i) => (what.charged && (id === 'tracker' || id === 'muon')) || i === stopAt);
  const bends = marks.includes('tracker') && design.indexOf('coil') > design.indexOf('tracker');
  return { stop: stopAt < 0 ? null : design[stopAt], stopAt, marks, bends };
}

const signature = (rec) => [...rec.marks].sort().join(',');

/** What the record looks like, in words. */
export function evidence(design, rec) {
  if (!rec.marks.length) return 'nothing';
  return list(rec.marks.map((id) => {
    if (id === 'tracker') return rec.bends ? 'a curved track' : 'a straight track';
    if (id === 'muon') return 'hits in the muon chambers';
    return `a stop in the ${layer(id).name.toLowerCase()}`;
  }));
}

/** Whether a particle gets as far as a tracker (so that leaving no track there says something). */
const reachedTracker = (design, rec) => {
  const at = design.indexOf('tracker');
  return at >= 0 && (rec.stopAt < 0 || at < rec.stopAt);
};

/** Why this design cannot notice a neutrino as missing, or null when it can. */
function neutrinoLacks(design) {
  // A charged particle that gets out is still accounted for when its curved track was measured.
  const lost = KINDS.filter((k) => {
    const rec = record(design, k);
    return ['em', 'had'].includes(particle(k).ends) && rec.stop === null && !rec.bends;
  });
  if (lost.length) {
    return { code: 'escape', words: `${list(lost.map((k) => `${NAMES[k]}s`))} can get out unmeasured too, so missing momentum could be ${lost.length > 1 ? 'any of them' : 'one of those'}` };
  }
  if (!record(design, 'muon').bends) {
    return { code: 'muon', words: 'a muon’s momentum is not measured (here that takes a tracker inside the magnet coil), so missing momentum could be a muon’s' };
  }
  return null;
}

/** The verdict on every kind: {kind, record, status: 'named'|'confused'|'missing'|'unseen',
 * with: [kinds], sentence}. */
export function judge(design) {
  const records = Object.fromEntries(KINDS.map((k) => [k, record(design, k)]));
  return Object.fromEntries(KINDS.map((kind) => {
    const rec = records[kind];
    const seen = rec.marks.length > 0;
    const twins = seen ? KINDS.filter((k) => k !== kind && signature(records[k]) === signature(rec)) : [];
    const who = cap(the(kind));
    let status;
    let sentence;
    if (!seen && kind === 'neutrino') {
      const lacks = neutrinoLacks(design);
      status = lacks ? 'unseen' : 'missing';
      sentence = lacks
        ? `${who} gets through unseen, and this design cannot notice that it is missing: ${lacks.words}.`
        : `${who} leaves nothing, but is noticed as missing: every other kind is stopped and recorded here, or has its momentum measured, so momentum across the beam that does not add up gives it away, if the detector is closed all round.`;
    } else if (!seen) {
      status = 'unseen';
      sentence = `${who} gets through unseen: no layer here records it.`;
    } else if (twins.length) {
      status = 'confused';
      sentence = `${who} is seen, but cannot be told from ${list(twins.map(the), 'or')}: each leaves ${evidence(design, rec)}.`;
    } else {
      status = 'named';
      const noTrack = !particle(kind).charged && reachedTracker(design, rec) ? ', and no track' : '';
      sentence = `${who} is seen and named: of the six, only it leaves exactly this: ${evidence(design, rec)}${noTrack}${rec.stop ? '' : ', before it gets out'}.`;
    }
    return [kind, { kind, record: rec, status, with: twins, sentence }];
  }));
}

// ------------------------------------------------------------------ challenges

export const GOALS = [
  { id: 'muon', title: 'Catch a muon and tell it from a pion' },
  { id: 'electron', title: 'Tell an electron from a photon' },
  { id: 'neutrino', title: 'Notice a neutrino' },
];
export const goal = (id) => GOALS.find((g) => g.id === id) ?? null;

function pair(design, a, b, missing, same) {
  const verdicts = judge(design);
  const unseen = [a, b].filter((k) => verdicts[k].status === 'unseen');
  if (unseen.length) {
    return { met: false, why: `${list(unseen.map((k) => `the ${NAMES[k]}`)).replace(/^t/, 'T')} ${unseen.length > 1 ? 'get' : 'gets'} through unseen; ${missing}.` };
  }
  const [x, y] = [a, b].map((k) => evidence(design, verdicts[k].record));
  if (signature(verdicts[a].record) === signature(verdicts[b].record)) {
    return { met: false, why: `The ${NAMES[a]} and the ${NAMES[b]} both leave ${x}; ${same}.` };
  }
  return { met: true, why: `The ${NAMES[a]} leaves ${x}, but the ${NAMES[b]} leaves ${y}.` };
}

/** Does the design meet a goal? {met, why}, or null for no goal. */
export function meets(design, id) {
  if (id === 'muon') {
    // The pion need not be seen: a muon that is seen and leaves another record is told from it.
    const verdicts = judge(design);
    const [mu, pi] = [verdicts.muon, verdicts.pion];
    if (mu.status === 'unseen') return { met: false, why: 'The muon gets through unseen; here only a tracker or muon chambers can record it.' };
    const [x, y] = [evidence(design, mu.record), evidence(design, pi.record)];
    if (signature(mu.record) === signature(pi.record)) {
      return { met: false, why: `The muon and the charged hadron (a pion) both leave ${x}; add a hadron calorimeter, which stops the pion and lets the muon through.` };
    }
    return { met: true, why: `The muon leaves ${x}, but the charged hadron (a pion) leaves ${y}: the hadron calorimeter stops the pion, not the muon.` };
  }
  if (id === 'electron') {
    const result = pair(design, 'electron', 'photon', 'a calorimeter would catch the photon',
      'put a tracker inside the calorimeter that stops them, so that only the charged electron leaves a track on the way');
    if (result.met) result.why = `${result.why.slice(0, -1)}: only the charged one marks a layer before the calorimeter.`;
    return result;
  }
  if (id === 'neutrino') {
    const lacks = neutrinoLacks(design);
    if (!lacks) return { met: true, why: 'Every other kind is stopped and recorded, or has its momentum measured, so in a detector closed all round, momentum across the beam that does not add up gives the neutrino away.' };
    return { met: false, why: `${cap(lacks.words)}.` };
  }
  return null;
}

// ------------------------------------------------------------------ the two real designs

/** The order of a built collider model's layers, from the inside out, in this page's five
 * kinds. The radii are the innermost of each kind among the barrel tubes across the middle;
 * the coil is the part that makes the solenoid's field. */
export function orderFrom(bundle) {
  const barrel = barrelLayers(bundle);
  const region = bundle.field.find((f) => f.kind === 'solenoid')?.region;
  const found = LAYERS.map(({ id, role }) => {
    const parts = barrel.filter((l) => (id === 'coil' ? l.id === region : l.role === role));
    return { id, r: Math.min(...parts.map((l) => l.geom.r0)) };
  });
  return found.filter((f) => Number.isFinite(f.r)).sort((a, b) => a.r - b.r).map((f) => f.id);
}

export const sameDesign = (a, b) => a.length === b.length && a.every((id, i) => id === b[i]);

const coilPlace = (order) => {
  const coil = order.indexOf('coil');
  const calorimeters = ['ecal', 'hcal'].map((id) => order.indexOf(id));
  if (calorimeters.every((i) => i < coil)) return 'outside its calorimeters';
  if (calorimeters.every((i) => i > coil)) return 'inside its calorimeters';
  return 'between its calorimeters';
};

/** What the two real orders share and where they differ, worked out from the orders. */
export function compareReal(cms, atlas) {
  const both = [cms, atlas].every((o) => o[0] === 'tracker' && o.at(-1) === 'muon')
    ? 'Both put the tracker inside and the muon chambers outside. ' : '';
  return `${both}CMS’s coil sits ${coilPlace(cms)}; ATLAS’s central solenoid sits ${coilPlace(atlas)}.`;
}

/** What a real model has that this page's one-of-each layers leave out. */
export function leftOut(bundle) {
  const barrel = barrelLayers(bundle);
  const region = bundle.field.find((f) => f.kind === 'solenoid')?.region;
  const coil = barrel.find((l) => l.id === region);
  const out = [];
  const had = barrel.filter((l) => l.role === 'hadron_calorimeter');
  if (had.some((l) => l.geom.r0 < coil.geom.r0) && had.some((l) => l.geom.r0 > coil.geom.r0)) {
    out.push('a smaller outer part of the hadron calorimeter, outside the coil');
  }
  if (bundle.layers.some((l) => l.role === 'magnet' && l.geom.kind === 'toroid')) {
    out.push('the large toroid magnets among the muon chambers');
  }
  return out;
}

// ------------------------------------------------------------------ the drawing

export const WAYS = { electron: 30, photon: 90, muon: 150, pion: 210, neutron: 270, neutrino: 330 };
const HOLE = 0.55;
const THICK = { coil: 0.35 };
const GAP = 0.12;

/** The rings of the drawing, in drawing units: not sizes of anything. */
export function rings(design) {
  let r = HOLE;
  return design.map((id) => {
    const r0 = r;
    const r1 = r0 + (THICK[id] ?? 0.85);
    r = r1 + GAP;
    return { id, r0, r1 };
  });
}

/** Where a drawn path first crosses `radius`, or null when it does not get that far. */
export function crossing(points, radius) {
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const rb = Math.hypot(bx, by);
    if (rb < radius) continue;
    const ra = Math.hypot(ax, ay);
    const f = rb > ra ? Math.max(0, (radius - ra) / (rb - ra)) : 1;
    return [ax + f * (bx - ax), ay + f * (by - ay)];
  }
  return null;
}

/** One particle's way through the drawing: particle-model.js's `trace` over these rings, with
 * one energy for all and no energy lost (this page has no energies). */
export function way(design, kind) {
  const drawn = rings(design);
  const rec = record(design, kind);
  const what = particle(kind);
  const geom = (ring) => ({ id: ring.id, geom: { r0: ring.r0, r1: ring.r1 } });
  const outer = Math.max(3, drawn.at(-1)?.r1 ?? 0);
  const coil = drawn.find((r) => r.id === 'coil');
  const stop = rec.stop === null ? null : geom(drawn[rec.stopAt]);
  // For the drawing: a curve that can be seen to bend, however small the coil.
  const bend = coil ? coil.r0 * 2.2 : outer * 2.2;
  const det = {
    tesla: 20 / (0.3 * bend),
    coilRadius: coil ? coil.r0 : 1e-6, // no coil: the paths are straight
    tracker: [], em: stop, had: stop,
    muon: rec.marks.includes('muon') ? drawn.filter((r) => r.id === 'muon').map(geom) : [],
    muonLoss: 0,
    outer,
  };
  // A particle that nothing stops is drawn the way "Fire a particle" draws one that leaves.
  const as = stop ? kind : what.charged ? 'muon' : 'neutrino';
  const track = trace(det, { kind: as, energy: 20, charge: -1, phi: (WAYS[kind] * Math.PI) / 180 });
  let { marks } = track;
  if (stop && det.muon.length) {
    // Chambers it crossed before it was stopped.
    marks = det.muon.map((l) => crossing(track.points, (l.geom.r0 + l.geom.r1) / 2)).filter(Boolean);
  }
  return { kind, points: track.points, shower: kind === 'muon' ? [] : track.shower, marks, dashed: !what.charged, outer };
}
