// geo.js — great-circle distance and bearing, shared by the record panels and the local map
// (which re-exports them) so that the panels do not have to load the map to measure.

export const EARTH_R = 6371008.8; // mean Earth radius in metres (schema.great_circle_m)

function toRad(d) { return (d * Math.PI) / 180; }
function toDeg(r) { return (r * 180) / Math.PI; }

/** Great-circle metres between two [lat, lon] pairs (schema.great_circle_m). */
export function greatCircleM(a, b) {
  const p1 = toRad(a[0]);
  const p2 = toRad(b[0]);
  const dp = p2 - p1;
  const dl = toRad(b[1] - a[1]);
  const x = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(x)));
}

/** Initial great-circle bearing in degrees from [lat, lon] a to b. */
export function initialBearing(a, b) {
  const p1 = toRad(a[0]);
  const p2 = toRad(b[0]);
  const dl = toRad(b[1] - a[1]);
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}
