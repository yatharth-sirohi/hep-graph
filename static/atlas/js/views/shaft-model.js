// shaft-model.js — the arithmetic and the words of the shaft ride (views/shaft.js). Pure: no
// DOM and no fetch, so tests/test_atlas_shaft.py runs it under Node.
//
// A *point* is `{ id, label, mwe, flux (cm^-2 s^-1), quantity, depthQuantity, site? }`. The first
// points are the sourced waypoints of models/shaft-ride.json; the last is the laboratory, with
// the numbers on its own site record. Between two points the flux is a straight line on a log
// scale, and the page says so.

import { depthMwe, muonFluxCm2s, undergroundRows } from './underground-rows.js';

export const DEFAULT_SITE = 'snolab-underground-lab';
export const HAND_AREA_CM2 = 100; // a nominal outstretched hand, held flat
export const SLIDER_STEPS = 200;
export const RIDE_MS = 12000;

// What the page calls each laboratory (display text, not data); others use their own name.
const NAMES = {
  'baksan-sage-underground-lab': 'Baksan',
  'boulby-mine': 'Boulby',
  'cjpl-i': 'CJPL-I',
  'cjpl-ii': 'CJPL-II',
  'juno-jiangmen-underground-lab': 'JUNO',
  'kamioka-kamland': 'Kamioka',
  'kamioka-mozumi-mine-super-kamiokande': 'Super-Kamiokande',
  'lngs-hall-a': 'Gran Sasso',
  'lngs-hall-b': 'Gran Sasso Hall B',
  'lngs-hall-c': 'Gran Sasso Hall C',
  'lsc-canfranc': 'Canfranc',
  'lsm-frejus': 'Modane',
  'snolab-underground-lab': 'SNOLAB',
  'soudan-minos-far-detector': 'Soudan',
  'stawell-underground-physics-laboratory': 'Stawell',
  'surf-davis-campus-lz': 'Sanford Lab',
  'wipp-surface-campus': 'WIPP',
  'y2l-yangyang': 'Yangyang',
  'yemilab-handuk': 'Yemilab',
};
// Halls of one laboratory the picker shows once, as the first of them.
const SAME_LAB = { 'lngs-hall-b': 'lngs-hall-a', 'lngs-hall-c': 'lngs-hall-a' };
// The laboratories whose own record says a mine that is entered by shaft, and no mountain above.
// Every other one is described as reached by road or tunnel: no lift is claimed for it.
const LIFT_SITES = new Set(['boulby-mine', 'snolab-underground-lab', 'soudan-minos-far-detector', 'surf-davis-campus-lz',
  'wipp-surface-campus']);

/** The site's full name; WIPP's record is named for its surface campus, which is not where the ride goes. */
export const placeName = (record) => record.name.replace(' surface campus', '');

export const nameOf = (row) => NAMES[row.slug] || row.label;

const metres = (quantity) => (quantity && quantity.unit === 'm' && quantity.value > 0 ? quantity.value : null);

/** The metres of rock a site records: its depth, or else its depth of rock (overburden). */
const rockOf = (site) => (metres(site.depth) ? site.depth : site.depth_rock);

/** Every site the ride can show: a flux, a depth in m.w.e. and a depth in metres. */
export function rideSites(atlas) {
  return undergroundRows(atlas)
    .filter((row) => metres(rockOf(row.site)))
    .map((row) => ({ ...row, name: nameOf(row), rock: rockOf(row.site), depthM: metres(rockOf(row.site)) }));
}

/** The picker's rows: one for each laboratory, by name. `current` (a slug) is always listed. */
export function pickerSites(sites, current) {
  return sites
    .filter((site) => !SAME_LAB[site.slug] || site.slug === current)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The sea-level and Daya Bay points of models/shaft-ride.json. */
export function waypointPoints(bundle) {
  return bundle.points.map((point) => ({
    id: point.id,
    label: point.id === 'sea-level' ? 'Surface' : point.label,
    mwe: depthMwe(point.depth_mwe) ?? (point.depth_mwe.value === 0 ? 0 : null),
    flux: muonFluxCm2s(point.flux),
    quantity: point.flux,
    depthQuantity: point.depth_mwe,
  }));
}

/** The points of one ride: the waypoints shallower than the laboratory, then the laboratory. */
export function ridePoints(waypoints, site) {
  return [
    ...waypoints.filter((point) => point.mwe < site.depthMwe),
    {
      id: site.slug,
      label: site.name,
      mwe: site.depthMwe,
      flux: site.flux,
      quantity: site.fluxQuantity,
      depthQuantity: site.depthQuantity,
      site,
    },
  ];
}

/** `{ flux, point }`: at a sourced point its own flux and the point; else interpolated, point null. */
export function fluxAt(points, mwe) {
  const at = points.find((point) => point.mwe === mwe);
  if (at) return { flux: at.flux, point: at };
  const next = points.findIndex((point) => point.mwe > mwe);
  if (next <= 0) return { flux: next === 0 ? points[0].flux : points[points.length - 1].flux, point: null };
  const a = points[next - 1];
  const b = points[next];
  const t = (mwe - a.mwe) / (b.mwe - a.mwe);
  return { flux: 10 ** ((1 - t) * Math.log10(a.flux) + t * Math.log10(b.flux)), point: null };
}

/** Metres of rock above the cage: the site's depth times the fraction of m.w.e. reached. */
export function cageMetres(site, mwe) {
  return (site.depthM * mwe) / site.depthMwe;
}

export function clampDepth(mwe, site) {
  if (!Number.isFinite(mwe)) return 0;
  return Math.min(Math.max(Math.round(mwe), 0), site.depthMwe);
}

export const sliderDepth = (index, points, max) => {
  const step = max / SLIDER_STEPS;
  const raw = index * step;
  const stop = points.reduce((best, p) => (Math.abs(p.mwe - raw) < Math.abs(best.mwe - raw) ? p : best));
  return Math.abs(stop.mwe - raw) <= step / 2 ? stop.mwe : Math.round(raw);
};
export const sliderIndex = (mwe, max) => Math.round((mwe / max) * SLIDER_STEPS);

/** The sourced point above or below `mwe` (`by` is +1 deeper, -1 higher), or the end. */
export function stopFrom(points, mwe, by) {
  const list = by > 0 ? points.filter((p) => p.mwe > mwe) : points.filter((p) => p.mwe < mwe).reverse();
  return list.length ? list[0].mwe : mwe;
}

// ---- words ----------------------------------------------------------------------------
const PERIODS = [
  [60, 'a minute'], [3600, 'an hour'], [86400, 'a day'], [86400 * 365.25, 'a year'],
  [86400 * 3652.5, 'in ten years'],
];

const two = (value) => Number(value.toPrecision(2)).toLocaleString('en-US', { maximumFractionDigits: 2 });

/** Muons through the hand in the shortest period that holds at least one: `{ number, period }`. */
export function handRate(flux) {
  const perSecond = flux * HAND_AREA_CM2;
  const [seconds, period] = PERIODS.find(([s]) => perSecond * s >= 1) || PERIODS[PERIODS.length - 1];
  return { number: two(perSecond * seconds), period, value: perSecond * seconds };
}

export function rateSentence(flux) {
  const { number, period } = handRate(flux);
  return `about ${number} ${number === '1' ? 'muon' : 'muons'} ${period} through your hand`;
}

/** A flux in muons per square metre per day: three figures at a measured point, else two. */
export function fluxPerDay(flux, digits = 3) {
  const value = flux * 1e4 * 86400;
  return Number(value.toPrecision(digits)).toLocaleString('en-US', { maximumSignificantDigits: digits });
}

export const metresText = (value) => Math.round(value).toLocaleString('en-US');

/** The notes a site's own record calls for. */
export function siteNotes(site) {
  const shown = String(site.fluxQuantity.display || '');
  const notes = [];
  if (/simulat/i.test(shown)) notes.push('This laboratory\u2019s number is simulated, not measured.');
  const threshold = /E\s*>\s*(\d+(?:\.\d+)?)\s*GeV/.exec(shown);
  if (threshold) notes.push(`This laboratory\u2019s number counts only muons above ${threshold[1]} GeV.`);
  if (/preliminary/i.test(shown)) notes.push('This laboratory\u2019s number is preliminary.');
  notes.push('Rock above a laboratory is rarely flat, so sites at the same depth can differ.');
  return notes;
}

// Neither sentence fits these: JUNO's own records describe a sloping and a vertical shaft, and Yemilab's
// a lift that stops hundreds of metres above the laboratory, so no shaft is drawn down to either.
const NOT_A_LIFT = 'The ride shows the rock above this laboratory, not a real lift.';
const OTHER_ACCESS = {
  'juno-jiangmen-underground-lab': NOT_A_LIFT,
  'yemilab-handuk': `A mine lift goes part of the way down; a sloping tunnel leads on to the laboratory. ${NOT_A_LIFT}`,
};

/** How people get down, claimed only where the record says so. The recorded depth can be that of
 * the detector and not of the lift's last stop (SNOLAB), so the lift itself is given no depth. */
export function accessText(site) {
  if (OTHER_ACCESS[site.slug]) return OTHER_ACCESS[site.slug];
  if (!LIFT_SITES.has(site.slug)) {
    return 'People reach this laboratory by road or tunnel. The ride shows the rock above it, not a real lift.';
  }
  return `People go down by a mine lift. The depth on record: ${site.rock.display.replace(/\.$/, '')}.`;
}

export const hasLift = (site) => LIFT_SITES.has(site.slug);

/** The line under the number: where it comes from, or that it is an illustration. */
export function statusText(point, site) {
  if (!point) {
    const simulated = /simulat/i.test(String(site.fluxQuantity.display || ''));
    return `Between ${simulated ? 'sourced' : 'measured'} points: an illustration.`;
  }
  if (point.id === 'sea-level') return 'At the surface: the Particle Data Group\u2019s rule of thumb';
  if (point.site && /simulat/i.test(String(point.quantity.display || ''))) return `Simulated for ${point.label}, not measured`;
  return `Measured at ${point.label}${point.site ? '' : ', another laboratory this deep'}`;
}
