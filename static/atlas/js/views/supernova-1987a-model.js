// supernova-1987a-model.js — the physics of views/supernova-1987a.js, pure (tests run it in Node).
// Every number it uses comes from models/supernova-1987a.json (the events, the delay coefficient,
// the neutron-proton mass difference, the sidereal-time constants); none is typed here.
//
// A neutrino of mass m and energy E takes longer than light over a distance D by
//   dt = k (m / eV)^2 (E / MeV)^-2 (D / Dref)   seconds, k = 2.57 s at Dref = 50 kpc
// (Loredo and Lamb, equation 4.10), with E = E(positron) + 1.29 MeV (their equation 4.13 without recoil).

export const SETS = [
  { id: 'published', label: 'Reported: 11 and 8' },
  { id: 'baksan', label: 'Reported, and 5 at Baksan' },
  { id: 'all', label: 'All 29, with likely noise' },
];
export const MASS_MAX = 30;        // eV: the slider's end
export const DISTANCE_MIN = 30;    // kpc
export const DISTANCE_MAX = 70;
export const SHIFT_MAX = 60;       // s: the Kamiokande clock was good to one minute

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
const round = (v, step) => Number((Math.round(v / step) * step).toFixed(6));

export function defaults(data) {
  return { mass: 0, distance: data.facts.reference_distance.value, set: 'published', shift: 0 };
}

/** Inputs from anything (an address, a control): out-of-range values go to the nearest end. */
export function inputs(data, raw = {}) {
  const d = defaults(data);
  const pick = (value, fallback, lo, hi, step) => {
    const v = num(value);
    return Number.isFinite(v) ? round(clamp(v, lo, hi), step) : fallback;
  };
  return {
    mass: pick(raw.mass, d.mass, 0, MASS_MAX, 0.1),
    distance: pick(raw.distance, d.distance, DISTANCE_MIN, DISTANCE_MAX, 1),
    set: SETS.some((s) => s.id === raw.set) ? raw.set : d.set,
    shift: pick(raw.shift, d.shift, -SHIFT_MAX, SHIFT_MAX, 1),
  };
}

/** The neutrino's energy, MeV, from the detected positron's. */
export const neutrinoEnergy = (data, eMeV) => eMeV + data.facts.neutron_proton.value;

/** Seconds a neutrino of `mass` eV and energy `E` MeV arrives after light, over `distance` kpc. */
export function delay(data, mass, energy, distance) {
  return data.facts.dt_coefficient.value * mass ** 2 / energy ** 2 * distance / data.facts.reference_distance.value;
}

function detectorsIn(data, set) {
  return data.detectors.filter((d) => set !== 'published' || d.id !== 'baksan');
}

const extent = (list) => (list.length ? Math.max(...list) - Math.min(...list) : 0);

/** Everything the page shows. Times are seconds from each detector's first event, which is where the
 * strips are lined up; `shift` moves Kamiokande's. */
export function run(data, raw) {
  const given = inputs(data, raw);
  const rows = detectorsIn(data, given.set).map((detector) => {
    const events = detector.events.filter((e) => given.set === 'all' || !e.background).map((e) => {
      const energy = neutrinoEnergy(data, e.e_mev);
      const t = e.t_ms / 1000 + (detector.id === 'kamiokande' ? given.shift : 0);
      const late = delay(data, given.mass, energy, given.distance);
      return { ...e, detector: detector.id, energy, t, delay: late, emitted: t - late };
    });
    return {
      detector, events, count: events.length,
      span: extent(events.map((e) => e.t)), sourceSpan: extent(events.map((e) => e.emitted)),
    };
  });
  const all = rows.flatMap((r) => r.events).sort((a, b) => a.t - b.t || a.detector.localeCompare(b.detector));
  const slowest = all.length ? all.reduce((a, b) => (b.delay > a.delay ? b : a)) : null;
  return {
    inputs: given, rows, events: all, slowest,
    span: extent(all.map((e) => e.t)), sourceSpan: extent(all.map((e) => e.emitted)),
    domain: [Math.min(0, ...all.map((e) => Math.min(e.t, e.emitted))), Math.max(1, ...all.map((e) => e.t))],
  };
}

/** Seconds from the neutrinos to the first photograph of the supernova. */
export function leadSeconds(data) {
  const day = data.facts.first_light.value;          // a day of February 1987 with its fraction
  return (day - Math.floor(day)) * 86400 - data.facts.kamioka_start.value;
}

export function hoursText(seconds) {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

const RAD = Math.PI / 180;
const wrap = (deg) => ((deg % 360) + 540) % 360 - 180;

/** The point of the Earth with the supernova overhead when the neutrinos came. */
export function subSourcePoint(data) {
  const f = data.facts;
  const jd0 = Date.UTC(1987, 1, 23) / 86400000 + 2440587.5;
  const hours = f.kamioka_start.value / 3600;
  const gmst = f.gmst_start.value + f.gmst_per_day.value * (jd0 - 2451545.0) + f.gmst_per_hour.value * hours;
  return { lat: f.source_dec.value, lon: wrap(f.source_ra.value - (((gmst % 24) + 24) % 24) * 15) };
}

/** Height of the supernova above a place's horizon (degrees) and, when below, the km of Earth crossed. */
export function skyAt(data, place) {
  const s = subSourcePoint(data);
  const sin = Math.sin(place.lat * RAD) * Math.sin(s.lat * RAD)
    + Math.cos(place.lat * RAD) * Math.cos(s.lat * RAD) * Math.cos((s.lon - place.lon) * RAD);
  return { altitude: Math.asin(clamp(sin, -1, 1)) / RAD, throughKm: sin < 0 ? -2 * data.facts.earth_radius.value * sin : 0 };
}

/** Orthographic view centred on `c`: x, y in Earth radii (y up), `front` on the visible half. */
export function project(c, lat, lon) {
  const p = lat * RAD; const p0 = c.lat * RAD; const l = (lon - c.lon) * RAD;
  return {
    x: Math.cos(p) * Math.sin(l),
    y: Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l),
    front: Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l) >= 0,
  };
}

/** Where a flash is drawn in a tank: MADE UP, the same every time. A point of the unit disc. */
export function madeUpSpot(detector, n) {
  let h = 2166136261;
  for (const ch of `${detector}:${n}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const a = (h % 3600) / 3600 * 2 * Math.PI;
  const r = 0.85 * Math.sqrt(((h >>> 12) % 1000) / 1000);
  return { x: r * Math.cos(a), y: r * Math.sin(a) };
}
