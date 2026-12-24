// sees-model.js — the pure part of "What the detector sees" (views/sees.js): where the sensors
// of a built model stand, one made-up event from a seed, which sensors it lights and when, and
// the sentences that say what the drawing leaves out. No DOM: tested in Node.

import { solidsOf } from '../model3d/shapes.js';

// ------------------------------------------------------------------ sourced numbers
/** Index of refraction of water (PDG, at the sodium D line). */
export const WATER_INDEX = 1.333;
/** The speed of light in vacuum, metres per nanosecond (exact, SI). */
export const LIGHT_M_PER_NS = 0.299792458;

const claim = (label, quote, locator, source) => ({ label, quote, locator, sourceIds: [source] });
const FORMULA = claim('Cherenkov angle: cos θ = 1 / (n β)',
  'for a particle with speed βc in a medium with index of refraction n is cos θc = (1/nβ)',
  'Review of Particle Physics 2026, section 34.7.1', 'src:glossary-pdg-2026-passage-of-particles-through-matter');

export const CLAIMS = {
  'super-kamiokande': [
    FORMULA,
    claim('Index of refraction of water: 1.333', 'Index of refraction (Na D) 1.333',
      'PDG, atomic and nuclear properties of water (liquid)', 'src:super-kamiokande-pdg-water-2026'),
    claim('Muons give sharper rings than electrons',
      'Cherenkov rings from electromagnetic cascades exhibit a more diffuse light distribution than those from muons.',
      'arXiv:hep-ex/0501064, particle identification', 'src:super-kamiokande-atmospheric-2005'),
    claim('A muon’s ring has a sharp edge',
      'In this event the boundary of the Cherenkov light is sharp as the muon travels relatively straight as it comes to a stop.',
      'arXiv:hep-ex/0501064, caption of figure 21', 'src:super-kamiokande-atmospheric-2005'),
    claim('An electron’s ring is smeared by its shower',
      'In this event the boundary of the Cherenkov light is smeared over many PMTs as the light comes from numerous positrons and electrons in the electromagnetic shower.',
      'arXiv:hep-ex/0501064, caption of figure 20', 'src:super-kamiokande-atmospheric-2005'),
    claim('The angle depends on the particle’s speed',
      'The opening angle of the Cherenkov cone, which depends on β(≡ v/c), was also used to separate electrons and muons at low momenta.',
      'arXiv:hep-ex/0501064, particle identification', 'src:super-kamiokande-atmospheric-2005'),
  ],
  icecube: [
    claim('Tracks', 'an outgoing muon that emits Cherenkov light in a cone along its track',
      'arXiv:1612.05093, section 1.1.1', 'src:icecube-detector-paper-jinst-2017'),
    claim('Cascades', 'electromagnetic or hadronic showers from interactions of all neutrino flavors, resulting in a more spherical light generation in the detector',
      'arXiv:1612.05093, section 1.1.1', 'src:icecube-detector-paper-jinst-2017'),
    claim('Colours: red early, blue late', 'Colors represent the arrival times of the photons where red indicates early and blue late times.',
      'arXiv:1304.5356, caption of figure 4', 'src:icecube-pev-neutrinos-2013'),
    claim('Cherenkov angle in ice: about 41°', 'with an opening angle, determined by the speed of the particle and refractive index of the ice [3], of about 41◦ for relativistic particles',
      'arXiv:1301.5361, section 1', 'src:icecube-ice-properties-2013'),
    claim('The ice absorbs and scatters the light', 'they are affected by absorption and scattering in the ice',
      'arXiv:1301.5361, section 1', 'src:icecube-ice-properties-2013'),
    claim('Refractive index of the ice (λ in micrometres)', 'n p = 1.55749 − 1.57988 · λ + 3.99993 · λ2 − 4.68271 · λ3 + 2.09354 · λ4',
      'arXiv:1301.5361, ice model', 'src:icecube-ice-properties-2013'),
    claim('Speed of a pulse of light in the ice (group index)', 'ng = n p · (1 + 0.227106 − 0.954648 · λ + 1.42568 · λ2 − 0.711832 · λ3 )',
      'arXiv:1301.5361, ice model', 'src:icecube-ice-properties-2013'),
    claim('Speed of light in vacuum: 299 792 458 m/s', '299 792 458 m s−1',
      'Review of Particle Physics 2026, physical constants, table 1.1', 'src:icecube-pdg-constants-2026'),
  ],
};

/** The angle between the light and the particle's path, degrees. */
export const cherenkovDeg = (n, beta = 1) => (Math.acos(1 / (n * beta)) * 180) / Math.PI;

/** The ice's phase and group indices at a wavelength in micrometres (arXiv:1301.5361). */
export function iceIndex(um) {
  const phase = 1.55749 - 1.57988 * um + 3.99993 * um ** 2 - 4.68271 * um ** 3 + 2.09354 * um ** 4;
  return { phase, group: phase * (1 + 0.227106 - 0.954648 * um + 1.42568 * um ** 2 - 0.711832 * um ** 3) };
}

// ------------------------------------------------------------------ choices of this drawing
export const ICE_UM = 0.4; // blue light, our choice
export const WATER_ANGLE = cherenkovDeg(WATER_INDEX);
export const ICE = iceIndex(ICE_UM);
export const ICE_ANGLE = cherenkovDeg(ICE.phase);
export const MUON_HALF_DEG = 1.3; // half width of the drawn muon ring
export const ELECTRON_SIGMA_DEG = 7; // spread of the drawn electron ring
export const TRACK_REACH_M = 90; // how far from a track a sensor still lights
export const CASCADE_REACH_M = 220;
export const LIT_M = 15; // how large every lit sensor in the ice is drawn, metres
export const SLOWDOWN = 2e6; // the light-up is played this many times slower
export const SEEDS = 9999;

export const SK_SENSORS = 'inner-sensors';
export const ICE_LAYERS = ['in-ice-array', 'deepcore', 'deepcore-veto-cap'];

const unit = (v) => v.map((x) => x / Math.hypot(...v));

export const CHOICES = {
  'super-kamiokande': {
    kinds: [['muon', 'Muon'], ['electron', 'Electron']],
    ways: [['side', 'Toward the side wall', unit([-1, 0, 0])], ['floor', 'Down to the floor', [0, -1, 0]],
      ['corner', 'Slanting down to the foot of the wall', unit([-0.35, -0.7, -0.62])]],
  },
  icecube: {
    kinds: [['track', 'Muon crossing the array'], ['cascade', 'Cascade: one compact burst']],
    ways: [['a', 'First way', unit([0.85, -0.5, 0.15])], ['b', 'Second way', unit([-0.3, -0.2, 0.93])],
      ['c', 'Third way', unit([0.35, 0.75, -0.55])]],
  },
};
/** What the three ways are called for each kind of IceCube event. */
export const WAY_NAMES = {
  track: { a: 'Slanting down', b: 'Nearly level', c: 'Upward, from below' },
  cascade: { a: 'In the middle', b: 'Low, in DeepCore', c: 'Near the edge' },
};
const CASCADE_PLACES = { a: [0, -1950, 0], b: [20, -2280, 40], c: [330, -1750, -150] };

export const wayLegend = (kind) => (kind === 'cascade' ? 'Where it is' : 'Where it goes');
export const wayName = (slug, kind, way) => (slug === 'icecube' ? WAY_NAMES[kind][way]
  : CHOICES[slug].ways.find(([id]) => id === way)[1]);

/** `cs` of the address, "kind.way.seed", to a whole event; anything else falls back. */
export function parseCase(slug, text) {
  const { kinds, ways } = CHOICES[slug];
  const [kind, way, seed] = String(text ?? '').split('.');
  const n = /^\d{1,4}$/.test(seed ?? '') ? Number(seed) : 1;
  return {
    kind: kinds.some(([id]) => id === kind) ? kind : kinds[0][0],
    way: ways.some(([id]) => id === way) ? way : ways[0][0],
    seed: n >= 1 && n <= SEEDS ? n : 1,
  };
}
export const caseText = ({ kind, way, seed }) => `${kind}.${way}.${seed}`;

/** A repeatable stream of numbers in [0, 1) from a whole number (mulberry32). */
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seeded = ({ kind, way, seed }) => {
  const word = `${kind}.${way}.${seed}`;
  let h = 2166136261;
  for (const c of word) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return random(h);
};

/** The places of one layer's units, in the order the stage draws them (nothing cut away). */
export function unitPlaces(bundle, id) {
  const layer = bundle.layers.find((l) => l.id === id);
  const hostGeom = bundle.layers.find((l) => l.id === layer.geom.on)?.geom ?? null;
  return solidsOf(layer.geom, { cut: false, hostGeom }).instances.offsets;
}

// ------------------------------------------------------------------ Super-Kamiokande

/** The radius and half height of the cylinder the sensors stand on. */
export function tankOf(places) {
  return {
    radius: places.reduce((r, [x, , z]) => Math.max(r, Math.hypot(x, z)), 0),
    half: places.reduce((h, [, y]) => Math.max(h, Math.abs(y)), 0),
  };
}

/** How far a ray from `from` along `dir` goes before it meets the sensors' cylinder. */
export function wallDistance(from, dir, { radius, half }) {
  const a = dir[0] ** 2 + dir[2] ** 2;
  const b = from[0] * dir[0] + from[2] * dir[2];
  const c = from[0] ** 2 + from[2] ** 2 - radius ** 2;
  const side = a > 1e-12 ? (-b + Math.sqrt(b * b - a * c)) / a : Infinity;
  const end = Math.abs(dir[1]) > 1e-12 ? ((dir[1] > 0 ? half : -half) - from[1]) / dir[1] : Infinity;
  return { distance: Math.min(side, end), face: side < end ? 'wall' : dir[1] > 0 ? 'top' : 'floor' };
}

/** The angle, degrees, at `vertex` between `dir` (a unit vector) and the way to `point`. */
export function angleTo(vertex, dir, point) {
  const d = point.map((v, i) => v - vertex[i]);
  const cos = (d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2]) / Math.hypot(...d);
  return (Math.acos(Math.min(Math.max(cos, -1), 1)) * 180) / Math.PI;
}

/**
 * One made-up muon or electron: it starts near the middle of the tank and all its light leaves
 * from that one point. Returns {vertex, dir, angle, distance, face, ring, hits: [index]}.
 */
export function waterEvent(places, choice) {
  const next = seeded(choice);
  const dir = CHOICES['super-kamiokande'].ways.find(([id]) => id === choice.way)[2];
  const vertex = [(next() - 0.5) * 2, -4 + next() * 5, (next() - 0.5) * 2];
  const tank = tankOf(places);
  const { distance, face } = wallDistance(vertex, dir, tank);
  const hits = [];
  places.forEach((p, i) => {
    const off = angleTo(vertex, dir, p) - WATER_ANGLE;
    const chance = choice.kind === 'muon'
      ? (Math.abs(off) < MUON_HALF_DEG ? 0.95 : 0)
      : 0.55 * Math.exp(-0.5 * (off / ELECTRON_SIGMA_DEG) ** 2) * (Math.abs(off) < 3 * ELECTRON_SIGMA_DEG ? 1 : 0);
    if (next() < chance) hits.push(i);
  });
  return {
    vertex, dir, angle: WATER_ANGLE, distance, face,
    ring: distance * Math.tan((WATER_ANGLE * Math.PI) / 180),
    hits,
  };
}

/** The tank opened out: the wall as a strip, the roof above it, the floor below. Metres,
 * origin at the middle of the wall strip, y downwards. The strip is cut at +x, +z. */
export const CUT_AT = Math.PI / 4;
export function unroll([x, y, z], { radius, half }) {
  if (Math.abs(y) >= half - 1e-6) {
    // An end cap, hinged to the strip where the reader faces the wall at -x, -z.
    const a = CUT_AT + Math.PI;
    const forward = x * Math.cos(a) + z * Math.sin(a);
    const across = -x * Math.sin(a) + z * Math.cos(a);
    const up = y > 0;
    return [across, up ? -half - radius + forward : half + radius - forward];
  }
  let turn = Math.atan2(z, x) - CUT_AT;
  turn = ((turn % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return [(turn - Math.PI) * radius, -y];
}

/** In 3D the quarter of the wall facing the reader, and the roof, are taken away when dark. */
export const inFront = ([x, y, z], { half }) => y >= half - 1e-6 || (x > 0 && z > 0 && y > -half + 1e-6);

// ------------------------------------------------------------------ IceCube

/** Every light sensor in the ice: [{layer, index, at: [x, y, z], string}]. */
export function iceUnits(bundle) {
  const strings = new Map();
  return ICE_LAYERS.flatMap((layer) => unitPlaces(bundle, layer).map((at, index) => {
    const key = `${at[0].toFixed(1)},${at[2].toFixed(1)}`;
    if (!strings.has(key)) strings.set(key, strings.size);
    return { layer, index, at, string: strings.get(key) };
  }));
}

/**
 * One made-up muon track or cascade. Times are nanoseconds after the first sensor lights.
 * Returns {line: [from, to] | null, centre, hits: [{unit, t}] (early first), duration, strings}.
 */
export function iceEvent(units, choice) {
  const next = seeded(choice);
  const jitter = (size) => (next() - 0.5) * size;
  const c = LIGHT_M_PER_NS;
  const theta = (ICE_ANGLE * Math.PI) / 180;
  const hits = [];
  let line = null;
  let centre;
  if (choice.kind === 'track') {
    const dir = CHOICES.icecube.ways.find(([id]) => id === choice.way)[2];
    centre = [jitter(300), -1950 + jitter(300), jitter(300)];
    line = [-900, 900].map((s) => centre.map((v, i) => v + s * dir[i]));
    for (const u of units) {
      const rel = u.at.map((v, i) => v - centre[i]);
      const s = rel[0] * dir[0] + rel[1] * dir[1] + rel[2] * dir[2];
      const r = Math.sqrt(Math.max(rel[0] ** 2 + rel[1] ** 2 + rel[2] ** 2 - s * s, 0));
      if (Math.abs(s) > 900 || r >= TRACK_REACH_M || next() >= 1 - (r / TRACK_REACH_M) ** 2) continue;
      // The light left the muon where the cone through this sensor began.
      const t = (s - r / Math.tan(theta)) / c + (r / Math.sin(theta)) * (ICE.group / c);
      hits.push({ unit: u, t });
    }
  } else {
    centre = CASCADE_PLACES[choice.way].map((v) => v + jitter(60));
    for (const u of units) {
      const r = Math.hypot(...u.at.map((v, i) => v - centre[i]));
      if (r >= CASCADE_REACH_M || next() >= 1 - (r / CASCADE_REACH_M) ** 2) continue;
      hits.push({ unit: u, t: (r * ICE.group) / c });
    }
  }
  hits.sort((a, b) => a.t - b.t);
  const start = hits[0]?.t ?? 0;
  for (const hit of hits) hit.t -= start;
  return {
    line, centre, hits, duration: hits.at(-1)?.t ?? 0,
    strings: new Set(hits.map((h) => h.unit.string)).size,
  };
}

/** Red for the first light, through yellow and green, to blue for the last: 0 to 1. */
export function timeColour(fraction) {
  const hue = 240 * Math.min(Math.max(fraction, 0), 1);
  const channel = (n) => {
    const k = (n + hue / 30) % 12;
    const v = 0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/** The time colours as drawn: darker on white, and the dark blues lifted a little on black. */
export function drawnColour(fraction, onWhite) {
  const lift = onWhite ? 0 : 0.35 * Math.min(Math.max(fraction, 0), 1) ** 2;
  const hex = timeColour(fraction);
  return `#${[1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(onWhite ? v * 0.72 : v + (255 - v) * lift).toString(16).padStart(2, '0');
  }).join('')}`;
}

// ------------------------------------------------------------------ words

export const BADGE = 'A made-up event, not data. A simplified drawing, not a simulation.';

const degrees = (v) => `${v.toFixed(1)}°`;

export function ringWords(event) {
  const where = event.face === 'floor' ? 'floor' : 'wall';
  let shape = 'The wall curves in on both sides and catches the light sooner there, so the ring is narrower than it is tall. Its top or foot can reach the roof or the floor.';
  if (event.dir[1] === -1) shape = 'The floor is flat and square on to this particle, so the ring is a circle of that radius round the cross; where it would reach past the floor’s edge it climbs the wall.';
  else if (event.dir[1] < 0) shape = `The particle meets the ${where} at a slant, so the ring is not a circle there: part of it lies on the floor and part on the wall.`;
  return `The light leaves at ${degrees(event.angle)} to the particle’s path. Straight ahead, the ${where} is ${event.distance.toFixed(1)} m from where the particle started, so on a flat surface facing it the ring’s radius would be ${event.distance.toFixed(1)} m × tan ${degrees(event.angle)} = ${event.ring.toFixed(1)} m. ${shape}`;
}

export function waterWords(choice, event, total) {
  const what = choice.kind === 'muon'
    ? 'The made-up muon gives a ring with a sharp edge, because it travels nearly straight.'
    : 'The made-up electron gives a fuzzy ring, because it starts a shower: many electrons and positrons give light, each heading a slightly different way.';
  return `${what} ${event.hits.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} sensors light up.`;
}

export function iceWords(choice, event, total) {
  const what = choice.kind === 'track'
    ? 'The made-up muon leaves a long line of light as it crosses the ice.'
    : 'The made-up cascade is a short burst: its light spreads out from one place.';
  return `${what} ${event.hits.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} sensors light up, on ${event.strings} strings, over ${(event.duration / 1000).toFixed(1)} millionths of a second.`;
}

export function leftOut(slug, kind) {
  if (slug === 'super-kamiokande') {
    return [
      'This is one made-up event, not data. Its number, shown above, always gives the same event again.',
      'There is no noise: no sensor lights from anything but this particle.',
      'Which sensors light inside the ring is drawn at random, not worked out from how much light reaches them.',
      `The particle is treated as giving off all its light at one point. A real muon gives light all along its path, which fills in the ring from inside; if it reaches the wall, it makes a filled patch.`,
      `The particle is taken to move at practically the speed of light. A slow one gives light at a smaller angle.`,
      `The sharp edge and the blur are drawn, not simulated: the muon ring is ${2 * MUON_HALF_DEG}° wide and the electron’s is spread by about ${ELECTRON_SIGMA_DEG}°. These widths are our choice.`,
      'No light is scattered, absorbed or reflected in the water.',
      'A sensor is either lit or dark. The real ones record how much light arrives, and when.',
      `The angle uses the refractive index of water for one colour of yellow light (${WATER_INDEX}).`,
      'The number of sensors is sourced; their positions here are drawn evenly spread. Lit sensors are drawn larger than they are, and dark ones smaller.',
      'The roof and the quarter of the wall facing you are taken away in the 3D view, except where they light up.',
    ];
  }
  const own = kind === 'track'
    ? [`A sensor can light if it is within ${TRACK_REACH_M} m of the muon’s path, and the farther it is the less likely. That distance is our choice, not a calculation of how far light gets in the ice.`,
      'The muon is taken to go straight, at practically the speed of light in vacuum, and to lose no energy. Sudden bright bursts along a real track are left out.']
    : [`A sensor can light if it is within ${CASCADE_REACH_M} m of the burst, and the farther it is the less likely. That distance is our choice; in reality it grows with the energy.`,
      'The burst is a single point that shines equally in all directions. A real cascade has a length and is only roughly round.'];
  return [
    'This is one made-up event, not data. Its number, shown above, always gives the same event again.',
    'There is no noise: no sensor lights from anything but this event.',
    ...own,
    'Light is not scattered or absorbed in the ice. In the real ice both happen, and scattering makes some of the light arrive later than shown.',
    `The light-up is slowed ${SLOWDOWN.toLocaleString('en-US')} times.`,
    `The speed of light in the ice is worked out for blue light of ${ICE_UM * 1000} nm, our choice (${(LIGHT_M_PER_NS / ICE.group).toFixed(3)} m per nanosecond).`,
    'Every lit sensor is drawn the same size. The collaboration’s displays also show how much light each one caught.',
    'String positions are the published ones; the sensor depths are spaced evenly between published limits. Sensors are drawn much larger than they are, and the IceTop tanks on the surface are not shown.',
  ];
}
