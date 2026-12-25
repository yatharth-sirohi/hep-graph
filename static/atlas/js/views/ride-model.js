// ride-model.js — the arithmetic and the stops of "Ride the beam" (views/ride.js): pure, no
// DOM and no fetch, so the browser and tests/test_atlas_ride.py run the same code.
//
// The proton ride walks CERN's chain (proton-chain.js decides the order and the energies)
// round the ring outlines the map holds. An outline is a drawing and is not exactly as long as
// the published circumference, so it is scaled about its middle until one turn is exactly that
// long. The neutrino ride is a chord of a sphere: the sourced baseline is taken as the chord
// and the Earth's sourced mean radius gives how deep it runs (beam-geometry.js).

import { chainAt, rangeGeV, specAt } from '../proton-chain.js';
import { fromAngle } from './beam-geometry.js';

/** The year the chain is ridden in: the last year of running before CERN's Long Shutdown 3. */
export const RIDE_YEAR = 2025;
export const CHAIN_IDS = [
  'accelerator:linac4', 'accelerator:psb', 'accelerator:ps', 'accelerator:sps', 'accelerator:lhc',
];
export const COLLISION_SITE = 'site:cern-point-1-atlas';
export const GEOMETRY_BUNDLE = 'geometry/cern.json';

/** The seconds one stage, or the whole neutrino trip, takes on screen. */
export const STAGE_SECONDS = { line: 5, ring: 9, neutrino: 14 };
export const LIGHT_KM_S = 299792.458;
/** The schematic drawing numbers of the tunnel, in metres: none is a tunnel's real size. */
export const TUNNEL_RADIUS_M = 3;
export const FRAME_EVERY_M = 10;

const EARTH_M = 6371008.8; // the flat-earth metres of the map's own lengths (proton-chain.js)
const RAD = Math.PI / 180;

/** [lon, lat] pairs as metres east and north of `origin`. */
export function toMetres(coordinates, origin) {
  const k = Math.cos(origin[1] * RAD);
  return coordinates.map(([lon, lat]) => [
    (lon - origin[0]) * RAD * EARTH_M * k, (lat - origin[1]) * RAD * EARTH_M,
  ]);
}

export function pathLength(path) {
  let total = 0;
  for (let i = 1; i < path.length; i += 1) total += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  return total;
}

const mean = (points) => points.reduce((a, p) => [a[0] + p[0] / points.length, a[1] + p[1] / points.length], [0, 0]);

/** A closed outline scaled about its middle to be exactly `length` metres round. */
export function ringPath(outline, length) {
  const open = outline.length > 2 && Math.hypot(outline[0][0] - outline.at(-1)[0], outline[0][1] - outline.at(-1)[1]) < 1
    ? outline.slice(0, -1) : outline.slice();
  const closed = [...open, open[0]];
  const drawn = pathLength(closed);
  const centre = mean(open);
  const k = length / drawn;
  return {
    drawnLength: drawn,
    path: closed.map(([x, y]) => [centre[0] + (x - centre[0]) * k, centre[1] + (y - centre[1]) * k]),
  };
}

/** The same closed path, starting (and so ending) at its vertex nearest to `near`. */
export function startNear(path, near) {
  const open = path.slice(0, -1);
  let best = 0;
  open.forEach((p, i) => {
    if (Math.hypot(p[0] - near[0], p[1] - near[1]) < Math.hypot(open[best][0] - near[0], open[best][1] - near[1])) best = i;
  });
  const turned = [...open.slice(best), ...open.slice(0, best)];
  return [...turned, turned[0]];
}

/** The point `metres` along a path, and the direction of travel there (a unit vector). Past
 * either end a line carries straight on and a ring goes round again. */
export function pointAt(path, metres, closed = false) {
  const total = pathLength(path);
  let s = closed ? ((metres % total) + total) % total : metres;
  for (let i = 1; i < path.length; i += 1) {
    const [ax, ay] = path[i - 1];
    const [bx, by] = path[i];
    const step = Math.hypot(bx - ax, by - ay);
    if (step > 0 && (s <= step || i === path.length - 1)) {
      const t = s / step;
      return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, dx: (bx - ax) / step, dy: (by - ay) / step };
    }
    s -= step;
  }
  return { x: path[0][0], y: path[0][1], dx: 1, dy: 0 };
}

/** The speed, as a part of light's, of a particle of rest energy `restGeV` with `energyGeV`
 * of energy of motion. */
export function speedFraction(energyGeV, restGeV) {
  const gamma = 1 + energyGeV / restGeV;
  return Math.sqrt(1 - 1 / (gamma * gamma));
}

const METRES = { m: 1, km: 1000 };
export function metresOf(quantity) {
  return quantity && typeof quantity.value === 'number' && METRES[quantity.unit]
    ? quantity.value * METRES[quantity.unit] : null;
}

const UNIT_GEV = { MeV: 1e-3, GeV: 1, TeV: 1e3 };

/**
 * The proton ride: `{year, stages, collision}`. Each stage is
 * `{id, slug, name, kind: 'line'|'ring', length, lengthSpec, path, drawnLength, before,
 *   energyIn, energyOut, beta, seconds, centre}`; `before` is the metres ridden before it.
 * Throws with words for the reader when a record or an outline is missing.
 */
export function protonRide(atlas, bundle, facts) {
  const chain = chainAt(atlas, 'facility:cern', RIDE_YEAR, bundle);
  const found = new Map(chain.stages.map((s) => [s.id, s]));
  const site = atlas.sites[COLLISION_SITE];
  const lat = site.lat ?? site.coordinates.lat;
  const lon = site.lon ?? site.coordinates.lon;
  const features = new Map((bundle.features || []).map((f) => [f.id, f]));
  const featuresOf = (id) => ((bundle.entity_index || {})[id] || []).map((x) => features.get(x)).filter(Boolean);
  const ringOutline = (id) => featuresOf(id).find((f) => f.feature_type === 'ring' && f.geometry.type === 'LineString');
  const lhcOutline = ringOutline('accelerator:lhc');
  if (!lhcOutline) throw new Error('the map holds no outline of the LHC ring');
  const origin = mean(lhcOutline.geometry.coordinates);
  const collisionAt = toMetres([[lon, lat]], origin)[0];
  const restGeV = facts.proton_rest_energy.value * UNIT_GEV[facts.proton_rest_energy.unit];

  const stages = CHAIN_IDS.map((id) => {
    const stage = found.get(id);
    if (!stage) throw new Error(`the records give no ${id.split(':')[1]} in CERN’s chain in ${RIDE_YEAR}`);
    const record = stage.record;
    const kind = id === 'accelerator:linac4' ? 'line' : 'ring';
    const lengthSpec = specAt(record, kind === 'line' ? 'length' : 'circumference', RIDE_YEAR);
    const length = lengthSpec && metresOf(lengthSpec.quantity);
    if (!length) throw new Error(`${record.name} has no sourced ${kind === 'line' ? 'length' : 'circumference'}`);
    const energyOut = stage.energies.energyOut;
    const out = rangeGeV(energyOut && energyOut.quantity);
    if (!out) throw new Error(`${record.name} has no sourced energy`);
    return {
      id, slug: id.split(':')[1], name: record.name, kind, length, lengthSpec,
      energyIn: stage.energies.energyIn, energyOut, beta: speedFraction(out.hi, restGeV),
      seconds: STAGE_SECONDS[kind],
    };
  });

  // Where each machine is, to choose where a lap starts: the next machine's middle.
  for (const stage of stages) {
    const ring = stage.kind === 'ring' ? ringOutline(stage.id) : null;
    if (stage.kind === 'ring') {
      if (!ring) throw new Error(`the map holds no outline of ${stage.name}`);
      stage.outline = toMetres(ring.geometry.coordinates, origin);
      stage.centre = mean(stage.outline.slice(0, -1));
    } else {
      const building = featuresOf(stage.id)[0];
      const corners = building && building.geometry.type === 'Polygon' ? building.geometry.coordinates[0] : null;
      if (!corners) throw new Error(`the map holds no position for ${stage.name}`);
      stage.centre = mean(toMetres(corners.slice(0, -1), origin));
    }
  }
  let before = 0;
  stages.forEach((stage, i) => {
    const next = i + 1 < stages.length ? stages[i + 1].centre : collisionAt;
    if (stage.kind === 'ring') {
      const scaled = ringPath(stage.outline, stage.length);
      stage.drawnLength = scaled.drawnLength;
      stage.path = startNear(scaled.path, next);
    } else {
      // The map draws only the building: the line inside is drawn straight, eastwards.
      stage.drawnLength = null;
      stage.path = [[stage.centre[0] - stage.length / 2, stage.centre[1]], [stage.centre[0] + stage.length / 2, stage.centre[1]]];
    }
    stage.before = before;
    before += stage.length;
  });

  const lhc = stages.at(-1);
  const collisionEnergy = specAt(atlas.accelerators['accelerator:lhc'], 'cms_energy', RIDE_YEAR);
  if (!collisionEnergy) throw new Error('the LHC has no sourced collision energy');
  return {
    year: RIDE_YEAR,
    stages,
    total: before,
    collision: {
      site, at: lhc.path.at(-1), energy: collisionEnergy, miss: Math.hypot(
        lhc.path.at(-1)[0] - collisionAt[0], lhc.path.at(-1)[1] - collisionAt[1],
      ),
    },
  };
}

/** How long the ride takes to get as far as this, and how many times slower than the proton
 * that is, at the speed the proton leaves the stage with. */
export function slowdown(stage) {
  const real = stage.length / (stage.beta * LIGHT_KM_S * 1000);
  return { realSeconds: real, times: stage.seconds / real };
}

/**
 * The neutrino's trip for one baseline row (beam-rows.js): the sourced distance is the
 * chord; the Earth is a sphere of the sourced mean radius.
 */
export function neutrinoRide(row, facts) {
  if (!(row.sourcedKm > 0)) throw new Error('this beam has no sourced baseline');
  const radius = metresOf(facts.earth_radius) / 1000;
  const chord = row.sourcedKm;
  const angle = 2 * Math.asin(chord / (2 * radius));
  const geometry = fromAngle(angle, radius);
  const crust = metresOf(facts.continental_crust) / 1000;
  return {
    chord,
    radius,
    geometry,
    crust,
    seconds: STAGE_SECONDS.neutrino,
    realSeconds: chord / LIGHT_KM_S,
    times: STAGE_SECONDS.neutrino / (chord / LIGHT_KM_S),
  };
}

/** How far below the surface of the sphere the chord is, `s` km from its start. */
export function depthAlong(ride, s) {
  const half = ride.geometry.centralAngleRad / 2;
  const x = s - ride.chord / 2;
  return ride.radius - Math.hypot(ride.radius * Math.cos(half), x);
}

/** What a neutrino ride says of a beam or a far detector that is not there yet: the end of the
 * page's subtitle (the one line above the picture at every size) and the first stop's words,
 * which are in the future when the beam itself has not run. */
export function notYet({ unbuilt, farEndOnly, phrase, farName }) {
  const planned = unbuilt && !farEndOnly;
  let subtitle = '';
  if (planned) subtitle = ` (not running yet: the beam is ${phrase})`;
  else if (farEndOnly) subtitle = ` (${farName} is ${phrase})`;
  return {
    subtitle,
    target: planned
      ? 'Protons will hit a target. The particles that come out will fly on, decay, and leave neutrinos going the same way, aimed downwards into the ground.'
      : 'Protons hit a target. The particles that come out fly on, decay, and leave neutrinos going the same way, aimed downwards into the ground.',
  };
}

/** Lengths as a reader says them. */
export function lengthWords(metres) {
  if (metres >= 1000) return `${(metres / 1000).toFixed(metres >= 100000 ? 0 : 1)} km`;
  return `${Math.round(metres)} m`;
}

export function timeWords(seconds) {
  if (seconds >= 1e-3) return `${(seconds * 1e3).toFixed(2)} thousandths of a second`;
  return `${(seconds * 1e6).toFixed(seconds >= 1e-5 ? 0 : 2)} millionths of a second`;
}

/** 89,000 for 88,931: two figures, for "times slower". */
export function roundTimes(times) {
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(times)) - 1);
  return (Math.round(times / unit) * unit).toLocaleString('en-US');
}
