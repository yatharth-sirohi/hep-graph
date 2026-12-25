// sees-more-model.js — the pure part of "What the detector sees" for the detectors after
// Super-Kamiokande and IceCube (views/sees-more.js). Their sourced numbers and quotes are data,
// /atlas/sees/<slug>.json; the rules that turn a particle and its energy into signals are here,
// and each is said on screen. No DOM: tested in Node.

import { BADGE, random } from './sees-model.js';

export { BADGE };
export const MORE = ['lhcb', 'nova-far-detector', 'lz', 'juno', 'pierre-auger-observatory'];
export const SEEDS = 9999;
const LIGHT = 299792458; // m/s, exact

// ------------------------------------------------------------------ the address: kind.level.seed
export function parseCase(data, text) {
  const [k, l, s] = String(text ?? '').split('.');
  const kind = data.kinds.find((x) => x.id === k) ?? data.kinds[0];
  const level = kind.fixed !== undefined ? kind.level : data.levels.some((x) => x.id === l) ? l : data.levels[1].id;
  const n = /^\d{1,4}$/.test(s ?? '') ? Number(s) : 1;
  return { kind: kind.id, level, seed: n >= 1 && n <= SEEDS ? n : 1 };
}
export const caseText = ({ kind, level, seed }) => `${kind}.${level}.${seed}`;
export const energyOf = (data, { kind, level }) => data.kinds.find((x) => x.id === kind).fixed
  ?? data.levels.find((x) => x.id === level).value;
/** The seed leaves the energy out, so that changing it alone shows what the energy does. */
function seeded({ kind, seed }) {
  let h = 2166136261;
  for (const c of `${kind}.${seed}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return random(h);
}
function gaussian(next) {
  return Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
}
/** A count of rare things with a given mean (Poisson; a rounded normal when the mean is large). */
function poisson(mean, next) {
  if (mean > 30) return Math.max(Math.round(mean + Math.sqrt(mean) * gaussian(next)), 0);
  const limit = Math.exp(-mean);
  let n = 0;
  for (let p = next(); p > limit; p *= next()) n += 1;
  return n;
}

// ------------------------------------------------------------------ LHCb
export const KICK_Z = 5; // the magnet's middle, m, where the drawn path bends once
const CHARGE = { muon: 1, electron: 1, photon: 0, pion: 1 };

/** How far one kind of particle gets, and what each layer records: `layers` is the model's. */
export function lhcbEvent(data, layers, choice) {
  const next = seeded(choice);
  const p = energyOf(data, choice);
  const { fieldTm, muonMinGeV, richMinGeV, richMaxGeV } = data.numbers;
  const sign = next() < 0.5 ? -1 : 1;
  // Our choice of starting angle: wide enough that no path slips through the ECAL's beam hole.
  const slope = sign * (0.1 + next() * 0.06);
  const q = CHARGE[choice.kind] === 0 ? 0 : next() < 0.5 ? -1 : 1;
  const bend = (q * 0.3 * fieldTm) / p; // radians
  const xAt = (z) => slope * z + (z > KICK_Z ? bend * (z - KICK_Z) : 0);
  const spans = Object.fromEntries(layers.map((l) => {
    const g = l.geom;
    const at = g.at?.[2] ?? 0;
    const inner = g.kind === 'tube';
    return [l.id, { z0: at + g.z0, z1: at + g.z1, half: inner ? g.r1 : g.x1 }];
  }));
  const signals = {};
  let stop = 20;
  const end = (id) => { stop = spans[id].z1; };
  if (choice.kind === 'electron' || choice.kind === 'photon') end('ecal');
  else if (choice.kind === 'pion') end('hcal');
  else if (p < muonMinGeV) end('hcal');
  for (const { layer: id } of data.signals) {
    const s = spans[id];
    const mid = (s.z0 + s.z1) / 2;
    if (mid > stop + 0.01 || Math.abs(xAt(mid)) > s.half) continue;
    const charged = q !== 0;
    let what = null;
    if (id === 'ecal') what = choice.kind === 'electron' || choice.kind === 'photon' ? 'shower' : 'faint';
    else if (id === 'hcal') what = choice.kind === 'pion' ? 'shower' : choice.kind === 'muon' ? 'faint' : null;
    else if (id === 'spd-ps') what = charged ? 'hit' : 'shower';
    else if (id === 'rich1') what = charged && p >= richMinGeV && p <= richMaxGeV ? 'light' : null;
    else if (id.startsWith('m') && id !== 'magnet' && id !== 'm1') what = choice.kind === 'muon' ? 'hit' : null;
    else what = charged ? 'hit' : null;
    if (what) signals[id] = what;
  }
  const path = [0, Math.min(KICK_Z, stop), stop].map((z) => [z, xAt(z)]);
  // A slow charged particle can be bent out sideways before the calorimeter that would stop it.
  const out = !signals[choice.kind === 'electron' || choice.kind === 'photon' ? 'ecal' : 'hcal'];
  return { p, q, bend, stop, signals, path, spans, out };
}

// ------------------------------------------------------------------ NOvA
export const SHOWER_M = 0.4; // our choice of an electron shower's length scale

/** Which cells light: {view: 'x' (top view) | 'y' (side view), plane, cell, z, u}. */
export function novaEvent(data, choice) {
  const next = seeded(choice);
  const energy = energyOf(data, choice);
  const { planes, cellsPerPlane, cellWidthM, planeDepthM, widthM, mipMeVPerCm } = data.numbers;
  const zHalf = (planes * planeDepthM) / 2;
  const start = [(next() - 0.5) * 6, (next() - 0.5) * 6, -zHalf + 3 + next() * 20];
  const slope = [(next() - 0.5) * 0.4, (next() - 0.5) * 0.4];
  const first = Math.ceil((start[2] + zHalf) / planeDepthM - 0.5);
  const perCell = mipMeVPerCm * planeDepthM * 100; // MeV left in one cell by one crossing
  const hits = new Map();
  const add = (plane, u) => {
    const cell = Math.floor((u + widthM / 2) / cellWidthM);
    if (plane < 0 || plane >= planes || cell < 0 || cell >= cellsPerPlane) return;
    const view = plane % 2 === 0 ? 'x' : 'y';
    hits.set(`${plane}:${cell}`, {
      view, plane, cell, z: -zHalf + (plane + 0.5) * planeDepthM, u: (cell + 0.5) * cellWidthM - widthM / 2,
    });
  };
  let length;
  if (choice.kind === 'muon') {
    length = energy * 1000 / mipMeVPerCm / 100;
    for (let k = 0; k * planeDepthM < length; k += 1) {
      add(first + k, start[first % 2 === k % 2 ? 0 : 1] + slope[first % 2 === k % 2 ? 0 : 1] * k * planeDepthM);
    }
  } else {
    const wanted = Math.round((energy * 1000) / perCell);
    for (let i = 0; i < wanted; i += 1) {
      // A depth with the shape t·exp(-t): the sum of two exponential steps.
      const depth = -SHOWER_M * Math.log((1 - next()) * (1 - next()));
      const plane = first + Math.floor(depth / planeDepthM);
      const axis = plane % 2 === 0 ? 0 : 1;
      add(plane, start[axis] + slope[axis] * depth + gaussian(next) * (0.03 + 0.05 * depth));
    }
    length = Math.max(...[...hits.values()].map((h) => h.z)) - start[2];
  }
  const list = [...hits.values()].sort((a, b) => a.plane - b.plane);
  return { energy, start, length, hits: list, planesHit: new Set(list.map((h) => h.plane)).size };
}

// ------------------------------------------------------------------ LZ
export const NR_LIGHT = 0.5; // our choice: the light of a nucleus recoil, per keV, against an electron's
export const ELECTRONS_PER_KEV = { er: 30, nr: 8 }; // our choice: freed electrons that reach the gas
export const S2_CAUGHT = 0.1; // our choice: the share of the gas's photons the sensors count

/** Photoelectrons of each photomultiplier in the two flashes: `places` are the model's sensors. */
export function lzEvent(data, places, choice) {
  const next = seeded(choice);
  const keV = energyOf(data, choice);
  const { phePerKeV, maxDriftUs, photonsPerElectron } = data.numbers;
  const radius = Math.max(...places.map(([x, , z]) => Math.hypot(x, z)));
  const top = Math.max(...places.map((p) => p[1]));
  const r = radius * 0.8 * Math.sqrt(next());
  const a = next() * 2 * Math.PI;
  const vertex = [r * Math.cos(a), top * (1.6 * next() - 0.8), r * Math.sin(a)];
  const spread = (total, weights) => {
    const sum = weights.reduce((s, w) => s + w, 0);
    return weights.map((w) => poisson((total * w) / sum, next));
  };
  const s1Mean = keV * phePerKeV * (choice.kind === 'nr' ? NR_LIGHT : 1);
  const s1 = spread(s1Mean, places.map((p) => {
    const d = Math.hypot(...p.map((v, i) => v - vertex[i]));
    return Math.abs(p[1] - vertex[1]) / d ** 3;
  }));
  const s2Mean = keV * ELECTRONS_PER_KEV[choice.kind] * photonsPerElectron * S2_CAUGHT;
  const s2 = spread(s2Mean, places.map((p) => {
    if (p[1] < 0) return 0.45 / places.filter((q) => q[1] < 0).length; // the lower array: faint and even
    const d2 = (p[0] - vertex[0]) ** 2 + (p[2] - vertex[2]) ** 2;
    return Math.exp(-d2 / (2 * 0.1 ** 2)) + 0.002;
  }));
  const sum = (list) => list.reduce((s, v) => s + v, 0);
  const depth = top - vertex[1];
  return { keV, vertex, top, depth, delayUs: (depth / (2 * top)) * maxDriftUs, s1, s2, s1Total: sum(s1), s2Total: sum(s2) };
}

// ------------------------------------------------------------------ JUNO
/** Photoelectrons of each large sensor for one flash of light at one place in the sphere. */
export function junoEvent(data, places, choice) {
  const next = seeded(choice);
  const MeV = energyOf(data, choice);
  const { pePerMeV, sphereM } = data.numbers;
  const r = sphereM * 0.85 * Math.cbrt(next());
  const cos = 2 * next() - 1;
  const a = next() * 2 * Math.PI;
  const vertex = [r * Math.sqrt(1 - cos * cos) * Math.cos(a), r * cos, r * Math.sqrt(1 - cos * cos) * Math.sin(a)];
  // The published yield sums the 20-inch sensors alone, so all of it is shared among them.
  const weights = places.map((p) => {
    const way = p.map((v, i) => vertex[i] - v);
    const d = Math.hypot(...way);
    const facing = -(way[0] * p[0] + way[1] * p[1] + way[2] * p[2]) / (d * Math.hypot(...p));
    return Math.max(-facing, facing, 0) / d ** 2;
  });
  const sum = weights.reduce((s, w) => s + w, 0);
  const pe = weights.map((w) => poisson((MeV * pePerMeV * w) / sum, next));
  return { MeV, vertex, pe, total: pe.reduce((s, v) => s + v, 0), lit: pe.filter((n) => n > 0).length };
}

// ------------------------------------------------------------------ Pierre Auger
export const LDF_SLOPE = 2.5; // our choice of how fast the signal falls with distance
export const TRIGGER_VEM = 3; // our choice of the smallest signal a tank reports
export const ZENITH = { vertical: 0, slanted: 45 };

/** The signal at 1000 m from the shower's middle, VEM, turned round from E = A·S^B. */
export const s1000 = (data, eV) => (eV / data.numbers.aEV) ** (1 / data.numbers.b);
export const signalAt = (data, eV, metres) => s1000(data, eV) * (Math.max(metres, 100) / 1000) ** -LDF_SLOPE;

export function augerEvent(data, places, choice) {
  const next = seeded(choice);
  const eV = energyOf(data, choice);
  const zenith = (ZENITH[choice.kind] * Math.PI) / 180;
  const azimuth = next() * 2 * Math.PI;
  // The way the shower travels, and where its middle meets the ground (inside the array).
  const dir = [Math.sin(zenith) * Math.cos(azimuth), -Math.cos(zenith), Math.sin(zenith) * Math.sin(azimuth)];
  const near = places.filter(([x, , z]) => Math.hypot(x, z) < 15000);
  const from = near[Math.floor(next() * near.length)];
  const core = [from[0] + (next() - 0.5) * 1500, 0, from[2] + (next() - 0.5) * 1500];
  const hits = [];
  places.forEach((p, index) => {
    const d = [p[0] - core[0], 0, p[2] - core[2]];
    const along = d[0] * dir[0] + d[2] * dir[2];
    const metres = Math.sqrt(Math.max(d[0] ** 2 + d[2] ** 2 - along ** 2, 0));
    const signal = signalAt(data, eV, metres);
    if (signal >= TRIGGER_VEM) hits.push({ index, at: p, metres, signal, t: along / LIGHT });
  });
  const start = Math.min(...hits.map((h) => h.t));
  for (const h of hits) h.t -= start;
  return { eV, zenith: ZENITH[choice.kind], dir, core, hits, duration: Math.max(0, ...hits.map((h) => h.t)) };
}

// ------------------------------------------------------------------ words
const n = (v) => v.toLocaleString('en-US');

/** `nameOf` turns a layer's id into the model's name for it. */
export function words(slug, data, choice, event, nameOf = (id) => id) {
  if (slug === 'lhcb') {
    const names = Object.keys(event.signals);
    const tail = event.out ? 'It is bent out of the side of the detector before it reaches the calorimeter that would stop it.'
      : choice.kind === 'muon'
      ? (event.p < data.numbers.muonMinGeV ? 'This muon is too slow to cross the iron to the last muon stations.' : 'Only a muon reaches the last muon stations.')
      : choice.kind === 'pion' ? 'The pion stops in the hadron calorimeter.' : `The ${choice.kind} stops in the electromagnetic calorimeter.`;
    const bend = event.q ? ` The magnet turns its path by about ${((Math.abs(event.bend) * 180) / Math.PI).toFixed(1)}°.` : ' It has no charge, so the magnet does not bend it and the trackers see nothing.';
    return `A made-up ${data.kinds.find((k) => k.id === choice.kind).label.toLowerCase()} of ${event.p} GeV/c gives a signal in ${names.length} layers: ${names.map(nameOf).join(', ')}. ${tail}${bend}`;
  }
  if (slug === 'nova-far-detector') {
    const what = choice.kind === 'muon' ? `The made-up muon leaves a long, thin line about ${event.length.toFixed(1)} m long.`
      : 'The made-up electron leaves a short, fuzzy spray: it starts a shower.';
    return `${what} ${n(event.hits.length)} cells light, in ${n(event.planesHit)} planes, at ${event.energy} GeV.`;
  }
  if (slug === 'lz') {
    return `At ${event.keV} keV the made-up hit gives ${n(event.s1Total)} photoelectrons at once (S1) and ${n(event.s2Total)} later (S2). The hit is ${event.depth.toFixed(2)} m under the top sensors, so S2 comes ${event.delayUs.toFixed(0)} millionths of a second after S1. S2 is ${(event.s2Total / Math.max(event.s1Total, 1)).toFixed(0)} times S1.`;
  }
  if (slug === 'juno') {
    const what = choice.kind === 'neutron' ? `On average ${data.numbers.captureUs.toFixed(0)} millionths of a second after the positron, a hydrogen nucleus catches the neutron and gives ${data.numbers.captureMeV} MeV of light.`
      : 'The made-up antineutrino turns a proton into a neutron and a positron; this is the positron’s flash.';
    return `${what} ${n(event.total)} photoelectrons, in ${n(event.lit)} of ${n(event.pe.length)} large sensors.`;
  }
  if (!event.hits.length) return 'No tank gets a signal above the drawn threshold.';
  return `The made-up shower of ${(event.eV / 1e18).toFixed(0)} × 10¹⁸ eV gives a signal in ${n(event.hits.length)} tanks, the strongest ${n(Math.round(Math.max(...event.hits.map((h) => h.signal))))} VEM. ${event.zenith ? `Their times spread over ${(event.duration * 1e6).toFixed(1)} millionths of a second, which gives away the slant.` : 'They all arrive at once, which says the shower came straight down.'}`;
}

export function leftOut(slug) {
  const first = [
    'This is one made-up event, not data. Its number, shown above, always gives the same event again.',
    'There is no noise: no sensor records anything but this event.',
  ];
  const own = {
    lhcb: ['Each layer either records or does not: what it records is not simulated.',
      'The magnet is drawn as one sharp bend in the middle, by 0.3 × 4 Tm ÷ momentum in radians. Scattering and energy loss are left out.',
      'A muon under about 6 GeV/c is drawn stopping in the hadron calorimeter; an electron or photon never gets past the electromagnetic one, and a pion never past the hadron one. Real showers can leak.',
      'The particle starts at the collision point alone, 6° to 9° from the beam, our choice. A real collision sends out many.',
      'This is LHCb as its 2008 paper describes it, before its later upgrade.',
      'Only the layers of the model are drawn; RICH2 and some trackers are not in it.'],
    'nova-far-detector': [`A muon is drawn straight, losing 2 MeV in each centimetre until it stops.`,
      `An electron’s shower is drawn by chance: one cell hit for each 13 MeV, with a depth scale of ${SHOWER_M * 100} cm, our choice. It is not a simulation of a shower.`,
      'A cell is lit or dark; the real ones record how much light, and when.',
      'The drawings show a window of the detector round the event, stretched up and down so that thin tracks can be seen. Planes alternate between the two views.',
      'The 3D view shows the whole detector; the lit cells are in the flat drawings.'],
    lz: [`The light per keV is a design estimate from before the detector ran. A nucleus recoil is given ${NR_LIGHT} of an electron’s light, and ${ELECTRONS_PER_KEV.nr} freed electrons per keV against ${ELECTRONS_PER_KEV.er}: our choices.`,
      `The share of the gas’s photons that are counted (${S2_CAUGHT * 100}%) and how sharply S2 falls on the top sensors are our choices. The bottom sensors are given about a twentieth of S2, evenly; that too is our choice.`,
      'S1 light goes straight to the sensors: reflection from the walls and the liquid’s surface is left out. In reality it sends more of S1 to the bottom sensors.',
      'The delay is the depth times 800 µs for the full height: a steady drift. No electrons are lost on the way.',
      'Recoils of the two kinds overlap in real data; one made-up event is not enough to tell them apart.',
      'The number of sensors is sourced; their positions are drawn evenly spread.'],
    juno: ['All the light leaves from one point, equally in all directions. No light is absorbed, scattered or bent by the sphere.',
      'The yield is the one measured at the centre; it changes a little with the place and the energy, which is left out.',
      'The published yield counts the light in the large sensors only. The 25,587 3-inch sensors are neither drawn nor counted.',
      'The sensors are drawn evenly spread and larger than they are.'],
    'pierre-auger-observatory': [`The signal falls with distance as (distance ÷ 1000 m) to the power −${LDF_SLOPE}, and a tank reports ${TRIGGER_VEM} VEM or more: both our choices. Closer than 100 m counts as 100 m.`,
      'The signal at 1000 m comes from the published energy formula, which is for showers at 38°; no change with slant is made.',
      'The shower front is flat and moves at the speed of light. The real front is curved and thick.',
      `A slanted shower is drawn at ${ZENITH.slanted}° from straight down, our choice.`,
      'The fluorescence telescopes are not shown. Tanks are drawn much larger than they are.'],
  };
  return [...first, ...own[slug]];
}
