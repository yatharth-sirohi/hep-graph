// forward-model.js — "Fire a particle" in a forward spectrometer (LHCb), seen from above: z
// along the beam, x sideways, metres. Pure: no DOM, no fetch, so Node tests run it.
//
// The magnet's field is vertical, so it bends tracks sideways. Its whole sourced bending power
// (tesla metres) is spread evenly over the length of the iron yoke; then dp_x/dz = 0.3 q B,
// so the sine of the track's angle to the beam grows by exactly 0.3 × BL / p across the magnet.

import { particle, STOP_CLAIMS } from './particle-model.js';

const SOURCE = 'src:lhcb-performance-arxiv-2015';
const claim = (label, quote, locator) => ({ label, quote, locator, sourceIds: [SOURCE] });
/** Momentum, GeV/c, under which a charged particle does not reach T1 to T3. */
export const REACH_GEV = 1.5;
/** Momentum, GeV/c, a muon needs to cross all five muon stations. */
export const MUON_GEV = 6;
/** Momentum, GeV/c, a muon needs to cross the calorimeters and reach stations M2 and M3. */
export const MUON_REACH_GEV = 3;
export const FORWARD_CLAIMS = [
  claim(`Momentum needed to reach T1 to T3: ${REACH_GEV} GeV`, 'Charged particles require a minimum momentum of 1.5 GeV/c to reach the tracking stations, T1\u2013T3.', 'arXiv:1412.6352, section 1.2, Overview of the experimental setup'),
  claim(`Momentum a muon needs to cross the five stations: ${MUON_GEV} GeV`, 'The minimum momentum that a muon must have to traverse the five stations is approximately 6 GeV/c.', 'arXiv:1412.6352, section 1.2, Overview of the experimental setup'),
  claim(`Momentum a muon needs to reach M2 and M3: ${MUON_REACH_GEV} GeV`, 'A minimum momentum of 3 GeV/c is necessary for a muon to traverse the calorimeters and reach the M2 and M3 stations', 'arXiv:1412.6352, section 4.3, Muon system based particle identification'),
  claim('The field is reversed regularly', 'This is achieved by changing the direction of the magnetic field regularly', 'arXiv:1412.6352, section 1.3, Data taking periods and operating conditions'),
  claim('The magnet bends in the horizontal plane', 'which deflects charged particles in the horizontal plane', 'arXiv:1412.6352, section 1.2, Overview of the experimental setup'),
  ...STOP_CLAIMS,
];

/** Where each of the six tracks starts, radians from the beam in the bending plane (a choice). */
export const SLOPES = [0.12, -0.12, 0.18, -0.18, 0.07, -0.07];

const PARTS = [
  // id in the model, short label on the drawing
  ['velo-vessel', 'VELO'], ['rich1', 'RICH1'], ['tt', 'TT'], ['magnet', 'Magnet'], ['t-stations', 'T1\u2013T3'],
  ['m1', 'M1'], ['ecal', 'ECAL'], ['hcal', 'HCAL'], ['m2', 'M2'], ['m3', 'M3'], ['m4', 'M4'], ['m5', 'M5'],
];

export function forwardFrom(bundle) {
  const parts = PARTS.map(([id, short]) => {
    const layer = bundle.layers.find((l) => l.id === id);
    if (!layer) return null;
    const g = layer.geom;
    const at = g.at?.[2] ?? 0;
    return {
      id, short, name: layer.name, role: layer.role, layer,
      z0: at + g.z0, z1: at + g.z1, half: g.x1 ?? g.r1, hole: g.hole ? g.hole[0] / 2 : 0,
    };
  }).filter(Boolean);
  const byId = Object.fromEntries(parts.map((p) => [p.id, p]));
  const field = bundle.field.find((f) => f.kind === 'dipole' && f.integral);
  return {
    slug: bundle.slug, name: bundle.name, parts, byId, field,
    bending: field.integral, magnet: byId[field.region], end: Math.max(...parts.map((p) => p.z1)),
  };
}

const short = (kind) => (particle(kind).short ?? particle(kind).name).toLowerCase();
const degrees = (rad) => Math.abs((rad * 180) / Math.PI);

/**
 * One particle: {kind, energy, charge, slope, outcome, layer, sentence, note, bend (degrees or
 * null), dashed, points: [[z, x]], shower: [[[z, x], [z, x]]], marks: [[z, x]]}.
 * `outcome` is 'stopped', 'swept', 'missed', 'hole', 'through' or 'left'.
 */
export function traceForward(det, { kind, energy, charge = -1, slope = SLOPES[0] }) {
  const q = particle(kind).charged ? Math.sign(charge) || -1 : 0;
  const { magnet, byId } = det;
  const length = magnet.z1 - magnet.z0;
  const s0 = Math.sin(slope);
  const rate = q ? (-q * 0.3 * (det.bending / length)) / energy : 0; // d(sin angle)/dz
  const points = [[0, 0]];
  const marks = [];
  const shower = [];
  const result = (outcome, layer, sentence, more = {}) => ({
    kind, energy, charge: q, slope, outcome, layer, sentence, note: '', bend: null, dashed: !q, points, marks, shower, ...more,
  });
  const xStraight = (z) => Math.tan(slope) * z; // before the magnet
  const mark = (id, x) => { if (q && Math.abs(x) <= byId[id].half) marks.push([(byId[id].z0 + byId[id].z1) / 2, x]); };

  // Inside the magnet the path is a circle's arc: sin(angle) grows evenly with z.
  const x1 = xStraight(magnet.z0);
  points.push([magnet.z0, x1]);
  if (byId.tt) mark('tt', xStraight((byId.tt.z0 + byId.tt.z1) / 2));
  const s1 = s0 + rate * length;
  const inMagnet = (z) => {
    const s = s0 + rate * (z - magnet.z0);
    return q ? x1 + (Math.sqrt(1 - s0 * s0) - Math.sqrt(1 - s * s)) / rate : xStraight(z);
  };

  if (q && energy < REACH_GEV) {
    // Swept: the arc up to the yoke's side, a right angle, or the far face.
    for (let i = 1; i <= 60; i++) {
      const z = magnet.z0 + (length * i) / 60;
      if (Math.abs(s0 + rate * (z - magnet.z0)) >= 1) break;
      const x = inMagnet(z);
      if (Math.abs(x) > magnet.half) break;
      points.push([z, x]);
    }
    return result('swept', magnet.id, `The ${short(kind)} was swept aside: under ${REACH_GEV} GeV, LHCb\u2019s charged particles do not reach the tracking stations behind the magnet.`);
  }

  for (let i = 1; i <= 30; i++) {
    const z = magnet.z0 + (length * i) / 30;
    points.push([z, inMagnet(z)]);
  }
  const xOut = inMagnet(magnet.z1);
  const tan = s1 / Math.sqrt(1 - s1 * s1);
  const xAt = (z) => xOut + tan * (z - magnet.z1);
  const bend = q ? degrees(Math.asin(s1) - slope) : null;
  const to = (z) => points.push([z, xAt(z)]);
  const done = (z, ...args) => { to(z); return result(...args, { bend }); };
  const misses = (id) => Math.abs(xAt(byId[id].z0)) > byId[id].half;
  const beside = (id, words) => done(byId[id].z0 + 0.3, 'missed', null, `The ${short(kind)} flew out of the side of the spectrometer, past the ${words}.`);

  if (misses('t-stations')) return beside('t-stations', 'tracking stations T1 to T3');
  mark('t-stations', xAt(byId['t-stations'].z0));
  const after = det.end + 0.4;
  if (kind === 'neutrino') return done(after, 'left', null, 'The neutrino left nothing in any part of the spectrometer.');
  if (byId.m1 && !misses('m1') && kind === 'muon') mark('m1', xAt(byId.m1.z0));
  if (misses('ecal')) return beside('ecal', 'electromagnetic calorimeter');
  // The model has no sourced hole in the HCAL; the ECAL's is used for both. What ends in the ECAL
  // needs only that hole; a hadron or muon that leaves it on a slant still meets the HCAL.
  const inHole = (z) => Math.abs(xAt(z)) < byId.ecal.hole;
  if (inHole(byId.ecal.z0) && (particle(kind).ends === 'em' || inHole(byId.hcal.z1))) {
    return done(after, 'hole', null, `The ${short(kind)} went down the beam hole in the middle of the calorimeter and was not stopped.`);
  }

  const ending = particle(kind).ends;
  const stopIn = (id, reach, sentence) => {
    const part = byId[id];
    const z = part.z0 + 0.25 * (part.z1 - part.z0);
    const point = [z, xAt(z)];
    const heading = Math.atan(tan);
    for (let i = 0; i < 12; i++) {
      const a = heading + 0.45 * ((2 * i) / 11 - 1);
      const l = reach * (i % 2 ? 0.7 : 1);
      shower.push([point, [z + l * Math.cos(a), point[1] + l * Math.sin(a)]]);
    }
    return done(z, 'stopped', part.id, sentence);
  };
  const track = q ? 'left a bent track' : 'left no track';
  if (ending === 'em') return stopIn('ecal', 0.5, `The ${short(kind)} ${track} and stopped in the electromagnetic calorimeter.`);
  if (misses('hcal')) return beside('hcal', 'hadron calorimeter');
  if (ending === 'had') return stopIn('hcal', 0.9, `The ${short(kind)} ${track} and stopped in the hadron calorimeter.`);
  // A muon.
  if (energy < MUON_REACH_GEV) {
    return done(byId.hcal.z1, 'stopped', 'hcal', `The muon did not get through the calorimeters: it needs about ${MUON_REACH_GEV} GeV to reach the muon stations behind them.`);
  }
  if (energy < MUON_GEV) {
    for (const id of ['m2', 'm3']) mark(id, xAt(byId[id].z0));
    if (misses('m3')) return beside('m3', 'muon station M3');
    return done((byId.m3.z1 + byId.m4.z0) / 2, 'stopped', 'm3', `The muon crossed the calorimeters and reached stations M2 and M3. Under about ${MUON_GEV} GeV it does not cross all five.`);
  }
  for (const id of ['m2', 'm3', 'm4', 'm5']) mark(id, xAt(byId[id].z0));
  if (misses('m5')) return beside('m5', 'last muon station');
  return done(after, 'through', null, 'The muon went through the calorimeters and the iron to the last muon station, M5.');
}

/** The words about the bend, for the latest track. */
export const bendWords = (track, det) => {
  if (!track.charge) return 'It has no electric charge, so the magnet does not bend its path.';
  if (track.bend === null) return `The magnet\u2019s ${det.bending} T m bends a ${track.energy} GeV particle out of the way.`;
  return `At ${track.energy} GeV the magnet (${det.bending} T m) turns the track by ${Number(track.bend.toPrecision(2))}\u00b0.`;
};

export const forwardSimplifications = [
  'It shows one particle at a time. A real collision makes hundreds.',
  'The view is from above, in the plane the magnet bends tracks in. The starting angles are chosen for the drawing.',
  'All of the magnet\u2019s bending is put inside its iron yoke, spread evenly. The real field is uneven and reaches a little beyond.',
  'Which way the field points is a choice here, so the side a track turns to is too. LHCb reverses its field regularly; that opposite charges turn opposite ways is not a choice.',
  `Energy is treated as momentum. The limits of ${REACH_GEV} GeV to reach T1 to T3, and of ${MUON_REACH_GEV} and ${MUON_GEV} GeV for a muon, are the paper\u2019s approximate figures, applied as sharp cuts.`,
  'Parts are drawn with their sourced widths and positions; thin stations have no sourced depth. The hadron calorimeter\u2019s beam hole is taken to be as wide as the electromagnetic one\u2019s and is not drawn. RICH2, the iron muon filters and the magnet\u2019s opening are not drawn.',
  'Some hadrons start their shower early and a few get through. Showers and hits are drawings. The speed is not real.',
];
