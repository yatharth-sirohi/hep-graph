// powers-model.js — the arithmetic of the powers-of-ten zoom (views/powers.js). Pure: no
// DOM, no fetch. Everything is in metres in one frame whose origin is the collision point
// of CMS; `pt` is the power of ten of the metres shown across the shorter side of the picture.

export const PT_MIN = 0.4;
export const PT_MAX = 7.4;
/** How much of the shorter side an object fills at its own stop. */
export const FILL = 0.6;
/** Air between the person and the end of the detector, metres (a placement, not a size). */
export const PERSON_GAP_M = 1.2;

export const clampPt = (pt) => (Number.isFinite(pt) ? Math.min(PT_MAX, Math.max(PT_MIN, pt)) : PT_MIN);
export const spanM = (pt) => 10 ** pt;
/** Pixels per metre in a picture `width` by `height` pixels. */
export const scaleFor = (pt, width, height) => Math.min(width, height) / spanM(pt);

const fact = (bundleFacts, label) => bundleFacts.find((f) => f.label === label)?.quantity;

/** The detector's published overall size, from its built model. */
export function detectorSize(model) {
  const { geom, facts } = model.envelope;
  return {
    length: geom.z1 - geom.z0, diameter: 2 * geom.r1,
    lengthFact: fact(facts, 'Length'), diameterFact: fact(facts, 'Diameter') ?? fact(facts, 'Outer diameter'),
  };
}

/** Where the person stands: beside the detector, on its floor. [x, y] of the feet. */
export function personAt(data, model) {
  return [-(detectorSize(model).length / 2 + PERSON_GAP_M), model.frame.floor_y];
}

/**
 * The five objects, smallest first. `across` is the largest extent drawn, metres (the ring's
 * is the diameter of a circle of its circumference, used only to frame it).
 */
export function objects(data, model) {
  const detector = detectorSize(model);
  const rows = [
    { id: 'person', name: 'A person', short: 'Person', across: data.person.m },
    { id: 'detector', name: model.name, short: 'CMS', across: Math.max(detector.length, detector.diameter) },
    { id: 'cavern', name: data.cavern.name, short: 'Cavern', across: data.cavern.length.m },
    { id: 'ring', name: data.ring.name, short: 'LHC ring', across: data.ring.circumference.m / Math.PI },
    { id: 'earth', name: data.earth.name, short: 'Earth', across: 2 * data.earth.mean_radius.m },
  ];
  return rows.map((row) => ({ ...row, pt: clampPt(Math.log10(row.across / FILL)) }));
}

/** `{at}` when the zoom is at an object, else `{from, to}` between two; and `near` for the caption. */
export function between(pt, rows) {
  const near = rows.reduce((a, b) => (Math.abs(b.pt - pt) < Math.abs(a.pt - pt) ? b : a));
  if (Math.abs(near.pt - pt) <= 0.15) return { near, at: near };
  const next = rows.findIndex((row) => row.pt > pt);
  const from = rows[next < 0 ? rows.length - 1 : Math.max(0, next - 1)];
  const to = next <= 0 ? null : rows[next];
  return { near, at: to ? null : near, from, to };
}

/** The point the picture is centred on: the person at first, sliding to the collision point
 * as the view widens, never so fast that the person leaves the picture. */
export function centreFor(pt, person, ring = [0, 0], height = 1.8) {
  const [x, y] = [person[0], person[1] + height / 2];
  const span = spanM(pt);
  const share = (from, to) => Math.min(1, Math.max(0, (span - from) / (to - from)));
  const keep = 1 - share(height / FILL, 2.4 * Math.hypot(x, y));
  // Then on to the middle of the ring, which passes through the collision point.
  const out = share(100, Math.max(200, 2.4 * Math.hypot(...ring)));
  return [x * keep + ring[0] * out, y * keep + ring[1] * out];
}

/** The middle of the box round the ring's outline. */
export function middleOf(points) {
  return [0, 1].map((i) => (Math.min(...points.map((p) => p[i])) + Math.max(...points.map((p) => p[i]))) / 2);
}

/** A length in words: metres below a kilometre, kilometres above. */
export function lengthWords(metres) {
  const km = metres >= 1000;
  const value = km ? metres / 1000 : metres;
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  const text = Number(value.toFixed(digits)).toLocaleString('en-US');
  return `${text} ${km ? 'km' : 'm'}`;
}

/** The scale bar: the largest 1, 2 or 5 × 10^k metres no longer than `maxPx`. */
export function barFor(k, maxPx) {
  const most = maxPx / k;
  const power = 10 ** Math.floor(Math.log10(most));
  const metres = power * ([5, 2, 1].find((m) => m * power <= most * (1 + 1e-9)) ?? 1);
  return { m: metres, px: metres * k, label: lengthWords(metres) };
}

/** The ring's outline scaled about the site so that its length is the published circumference. */
export function ringPoints(ring) {
  const factor = ring.circumference.m / ring.outline_m;
  return ring.outline.map(([x, y]) => [x * factor, y * factor]);
}

const RAD = Math.PI / 180;
/** An orthographic view of a sphere of `radius` from above (lat0, lon0): [x east, y north] in
 * metres, and whether the point is on the near side. A far point is put on the rim. */
export function orthographic([lon, lat], { lat: lat0, lon: lon0 }, radius) {
  const [p, p0, d] = [lat * RAD, lat0 * RAD, (lon - lon0) * RAD];
  const x = Math.cos(p) * Math.sin(d);
  const y = Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(d);
  const near = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(d) >= 0;
  const stretch = near ? 1 : 1 / (Math.hypot(x, y) || 1);
  return { at: [x * radius * stretch, y * radius * stretch], near };
}
