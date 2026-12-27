// flat.js — a built model as a flat drawing to scale, with a person beside it: what a
// reader without WebGL sees (and the end-on slice of "Fire a particle"). Pure: it returns
// outlines in metres and SVG text; no DOM, no fetch, no three.js.
//
// view 'side' looks along x: z runs to the right, y up. view 'end' looks along z: x to the
// right, y up. Shapes are drawn as sections through the middle; nothing is cut away.

import { PERSON_HEIGHT_M } from '../views/scale-detectors.js';
import { WORDS, enlargedNote, formatNumber, ghostWords, layerRole, legendRoles } from './describe.js';
import { roleColour, stageColours } from './palette.js';
import { DRAWING, azimuthSpans, boundsOf, geomBounds, outlineOnlyIds, planeCentres, solidsOf, spanAngles, stringLayout } from './shapes.js';

const rect = (u0, u1, v0, v1) => ({ type: 'polygon', points: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] });
const ringPoints = (cu, cv, r, n = 72) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2;
  return [cu + r * Math.cos(a), cv + r * Math.sin(a)];
});
/** A disc, or an annulus when r0 > 0 (the hole is left by the even-odd rule). */
const disc = (u, v, r0, r1) => ({
  type: 'polygon', points: ringPoints(u, v, r1), hole: r0 > 0 ? ringPoints(u, v, r0) : null,
});
const hollowRect = (u0, u1, v0, v1, wall) => ({
  ...rect(u0, u1, v0, v1),
  hole: wall > 0 && 2 * wall < Math.min(u1 - u0, v1 - v0)
    ? rect(u0 + wall, u1 - wall, v0 + wall, v1 - wall).points : null,
});

const RAD = Math.PI / 180;
/** Is the direction `deg` inside the geom's sector? */
const covers = (geom, deg) => geom.phi_from === undefined
  || ((((deg - geom.phi_from) % 360) + 360) % 360) <= geom.phi_to - geom.phi_from + 1e-9;

/**
 * A round part of a sector seen along its axis: a slice of a ring. `flip` exchanges the
 * two screen directions (about x the sector turns from y towards z, and z runs right).
 */
function slice(cu, cv, r0, r1, geom, flip) {
  const angles = azimuthSpans(geom.phi_from, geom.phi_to).spans.flatMap((span) => spanAngles(span));
  const point = (r, a) => {
    const [u, v] = [r * Math.cos(a * RAD), r * Math.sin(a * RAD)];
    return flip ? [cu + v, cv + u] : [cu + u, cv + v];
  };
  const inner = r0 > 0 ? [...angles].reverse().map((a) => point(r0, a)) : [[cu, cv]];
  return { type: 'polygon', points: [...angles.map((a) => point(r1, a)), ...inner] };
}

/**
 * The cross reach of a sector seen from the side: [[lo, hi]] multiples of the radius at
 * each section met through the middle, where `first` is the angle of the screen's cross
 * direction. A sector that misses both is drawn as its silhouette.
 */
function sectorBands(geom, r0, r1, first) {
  const met = [[first, 1], [first + 180, -1]].filter(([deg]) => covers(geom, deg))
    .map(([, s]) => [s * r0, s * r1]);
  if (met.length) return met;
  const reach = azimuthSpans(geom.phi_from, geom.phi_to).spans.flatMap((span) => spanAngles(span))
    .flatMap((a) => [r0, r1].map((r) => r * Math.cos((a - first) * RAD)));
  return [[Math.min(...reach), Math.max(...reach)]];
}

// Sensors all over a wall would cover everything behind them in a drawing: only those near
// the section through the middle are drawn, and never more than MOST_SENSORS of a layer.
const SLAB = 0.04; // half the thickness of the section, as a share of the wall's own depth
const MOST_SENSORS = 400;

function middleSensors(offsets, depth) {
  if (offsets.length <= 120) return offsets;
  let low = Infinity;
  let high = -Infinity;
  for (const p of offsets) {
    low = Math.min(low, p[depth]);
    high = Math.max(high, p[depth]);
  }
  const near = offsets.filter((p) => Math.abs(p[depth] - (low + high) / 2) <= SLAB * (high - low));
  const from = near.length >= 24 ? near : offsets;
  const step = Math.max(from.length / MOST_SENSORS, 1);
  return Array.from({ length: Math.floor(from.length / step) }, (_, i) => from[Math.floor(i * step)]);
}

/** Outlines of one geom: [{type:'polygon', points, hole?} | {type:'line', from, to} | {type:'dot', at, r}]. */
function outlines(geom, view, hostGeom) {
  if (geom.mirror) {
    const at = [...(geom.at ?? [0, 0, 0])];
    const round = geom.kind === 'tube' || geom.kind === 'cone' || geom.kind === 'toroid';
    const i = round ? { x: 0, y: 1, z: 2 }[geom.axis ?? 'z'] : 2;
    at[i] = -at[i];
    const copy = { ...geom, at, mirror: false, z0: -geom.z1, z1: -geom.z0 };
    if (geom.kind === 'cone') Object.assign(copy, { r_from: geom.r_to, r_to: geom.r_from });
    return [...outlines({ ...geom, mirror: false }, view, hostGeom), ...outlines(copy, view, hostGeom)];
  }
  const at = geom.at ?? [0, 0, 0];
  const h = view === 'end' ? 0 : 2; // which world axis runs to the right
  const cu = at[h];
  const cv = at[1];
  const axis = geom.axis ?? 'z';
  switch (geom.kind) {
    case 'tube': case 'cone': {
      const cone = geom.kind === 'cone';
      const from = cone ? geom.r_from : geom.r1;
      const to = cone ? geom.r_to : geom.r1;
      const inner = (r) => (cone ? (geom.wall ? Math.max(0, r - geom.wall) : 0) : geom.r0 ?? 0);
      const axisIsDepth = axis === (view === 'end' ? 'z' : 'x');
      if (axisIsDepth) {
        const r = Math.max(from, to);
        // Through the middle of a closed vessel, its end walls are not met: a ring.
        return [geom.phi_from === undefined ? disc(cu, cv, inner(r), r)
          : slice(cu, cv, inner(r), r, geom, axis === 'x')];
      }
      const t0 = geom.z0 + (axis === 'y' ? cv : cu);
      const t1 = geom.z1 + (axis === 'y' ? cv : cu);
      const p = axis === 'y' ? (t, r) => [cu + r, t] : (t, r) => [t, cv + r];
      if (geom.phi_from !== undefined) {
        // The screen's cross direction is the shape's first cross direction (0 degrees) or its second (90).
        const first = { z: view === 'end' ? 0 : 90, y: view === 'end' ? 90 : 0, x: 0 }[axis];
        const low = sectorBands(geom, inner(from), from, first);
        return sectorBands(geom, inner(to), to, first).map(([a, b], i) => ({
          type: 'polygon', points: [p(t0, low[i][0]), p(t1, a), p(t1, b), p(t0, low[i][1])],
        }));
      }
      if (geom.closed) {
        const wall = geom.r1 - geom.r0;
        return [axis === 'y' ? hollowRect(cu - geom.r1, cu + geom.r1, t0, t1, wall)
          : hollowRect(t0, t1, cv - geom.r1, cv + geom.r1, wall)];
      }
      if (inner(from) <= 0 && inner(to) <= 0) {
        return [{ type: 'polygon', points: [p(t0, -from), p(t1, -to), p(t1, to), p(t0, from)] }];
      }
      return [1, -1].map((s) => ({
        type: 'polygon',
        points: [p(t0, s * inner(from)), p(t1, s * inner(to)), p(t1, s * to), p(t0, s * from)],
      }));
    }
    case 'sphere': {
      if (geom.phi_from === undefined) return [disc(cu, cv, geom.r0 ?? 0, geom.r1)];
      // About y from z towards x: the side view meets 0 degrees (+z), the end view 90 (+x).
      const first = view === 'end' ? 90 : 0;
      const half = (r, s, a) => [cu + s * r * Math.sin(a * RAD), cv - r * Math.cos(a * RAD)];
      const arc = Array.from({ length: 37 }, (_, i) => i * 5);
      const met = [[first, 1], [first + 180, -1]].filter(([deg]) => covers(geom, deg));
      if (!met.length) return [disc(cu, cv, geom.r0 ?? 0, geom.r1)];
      return met.map(([, s]) => ({
        type: 'polygon',
        points: [...arc.map((a) => half(geom.r1, s, a)), ...[...arc].reverse().map((a) => half(geom.r0 ?? 0, s, a))],
      }));
    }
    case 'toroid': {
      if (view !== 'end') {
        return [1, -1].map((s) => rect(cu + geom.z0, cu + geom.z1, cv + s * geom.r0, cv + s * geom.r1));
      }
      const half = 0.08 * geom.r1;
      const n = Math.min(geom.count, DRAWING.maxCoils);
      return Array.from({ length: n }, (_, k) => {
        const phi = ((k + 0.5) / n) * Math.PI * 2;
        const c = Math.cos(phi);
        const s = Math.sin(phi);
        const at2 = (r, t) => [cu + r * c - t * s, cv + r * s + t * c];
        return { type: 'polygon', points: [at2(geom.r0, -half), at2(geom.r1, -half), at2(geom.r1, half), at2(geom.r0, half)] };
      });
    }
    case 'box': {
      const [a0, a1] = view === 'end' ? [geom.x0, geom.x1] : [geom.z0, geom.z1];
      const [y0, y1] = [cv + geom.y0, cv + geom.y1];
      if (!geom.hole) return [hollowRect(cu + a0, cu + a1, y0, y1, geom.wall ?? 0)];
      const [w, h2] = [geom.hole[0] / 2, geom.hole[1] / 2];
      const mid = (y0 + y1) / 2;
      // From the side, the section through the middle meets the hole: two bands.
      if (view !== 'end') return [rect(cu + a0, cu + a1, mid + h2, y1), rect(cu + a0, cu + a1, y0, mid - h2)];
      const cx = cu + (a0 + a1) / 2;
      return [{ ...rect(cu + a0, cu + a1, y0, y1), hole: rect(cx - w, cx + w, mid - h2, mid + h2).points }];
    }
    case 'dipole': {
      const [y0, y1] = [cv + geom.y0, cv + geom.y1];
      const mid = (y0 + y1) / 2;
      const sideways = geom.gap_axis === 'x';
      // Gap across x: from the side the section through the middle is in the opening, and
      // the limbs beyond it fill the outline; from the end the opening is upright.
      if (view !== 'end') {
        if (sideways) return [rect(cu + geom.z0, cu + geom.z1, y0, y1)];
        return [rect(cu + geom.z0, cu + geom.z1, mid + geom.gap / 2, y1),
          rect(cu + geom.z0, cu + geom.z1, y0, mid - geom.gap / 2)];
      }
      const [across, along] = sideways ? [y1 - y0, geom.x1 - geom.x0] : [geom.x1 - geom.x0, y1 - y0];
      let limb = (along - geom.gap) / 2;
      if (limb >= across / 2) limb = across / 4;
      const centre = cu + (geom.x0 + geom.x1) / 2;
      const opening = sideways ? rect(centre - geom.gap / 2, centre + geom.gap / 2, y0 + limb, y1 - limb)
        : rect(cu + geom.x0 + limb, cu + geom.x1 - limb, mid - geom.gap / 2, mid + geom.gap / 2);
      return [{ ...rect(cu + geom.x0, cu + geom.x1, y0, y1), hole: opening.points }];
    }
    case 'planes': {
      const [a0, a1] = view === 'end' ? [geom.x0, geom.x1] : [geom.z0, geom.z1];
      const stack = geom.axis ?? 'z';
      const { thickness, centres } = planeCentres(geom);
      const half = thickness / 2;
      if (stack === 'y') return centres.map((y) => rect(cu + a0, cu + a1, cv + y - half, cv + y + half));
      // Stacked towards the viewer: one outline.
      if (stack !== (view === 'end' ? 'x' : 'z')) return [rect(cu + a0, cu + a1, cv + geom.y0, cv + geom.y1)];
      return centres.map((u) => rect(cu + u - half, cu + u + half, cv + geom.y0, cv + geom.y1));
    }
    case 'strings': {
      const { strings } = stringLayout(geom);
      const seen = new Set(strings.map(([x, z]) => Math.round((view === 'end' ? x : z) * 1000) / 1000));
      return [...seen].map((u) => ({ type: 'line', from: [cu + u, cv + geom.y0], to: [cu + u, cv + geom.y1] }));
    }
    case 'ground_units': case 'surface_units': {
      const { instances } = solidsOf(geom, { hostGeom });
      const unit = boundsOf(instances.mesh.positions);
      const half = (unit.max[0] - unit.min[0]) / 2;
      const drawn = geom.kind === 'surface_units' ? middleSensors(instances.offsets, view === 'end' ? 2 : 0)
        : instances.offsets;
      const seen = new Map();
      for (const p of drawn) seen.set(`${p[h].toFixed(2)},${p[1].toFixed(2)}`, p);
      const shapes = [...seen.values()].map((p) => (geom.kind === 'ground_units'
        ? { ...rect(p[h] - half, p[h] + half, p[1], p[1] + unit.max[1]), mark: true }
        : { type: 'dot', at: [p[h], p[1]], r: half }));
      if (drawn.length < instances.offsets.length) shapes.thinned = [drawn.length, instances.offsets.length];
      return shapes;
    }
    default: throw new Error(`unknown geom kind: ${geom.kind}`);
  }
}

/** The 'side' or 'end' outlines of the visible layers, largest first (drawn first). */
export function flatOutlines(bundle, { view = 'side', hidden = [] } = {}) {
  const skip = new Set(hidden);
  const geoms = new Map(bundle.layers.map((l) => [l.id, l.geom]));
  const outlined = new Set(outlineOnlyIds(bundle));
  const h = view === 'end' ? 0 : 2;
  return bundle.layers.filter((l) => !skip.has(l.id)).map((layer) => {
    const hostGeom = geoms.get(layer.geom.on) ?? null;
    const box = geomBounds(layer.geom, { hostGeom, segments: 16 });
    return {
      id: layer.id,
      name: layer.name,
      role: layer.role,
      roleWords: layerRole(layer),
      ghost: Boolean(layer.ghost),
      ghostWords: layer.ghost ? ghostWords(layer) : '',
      open: Boolean(layer.geom.open), // an open frame drawn as a box: see-through
      outline: outlined.has(layer.id),
      area: (box.max[h] - box.min[h]) * (box.max[1] - box.min[1]),
      shapes: outlines(layer.geom, view, hostGeom),
    };
  }).sort((a, b) => b.area - a.area);
}

// The smallest width and height of a station on the ground, pixels.
const MARK = [2, 4];

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n2 = (v) => Math.round(v * 100) / 100;

/** Is the model two units on the ground that stand mostly across x (MAGIC's telescopes at
 * their published places)? Seen along x one would hide the other, so it is drawn along z. */
function pairAcross(bundle) {
  const arrays = bundle.layers.filter((l) => l.geom.kind === 'ground_units');
  if (arrays.length !== 1 || arrays[0].geom.count !== 2 || !arrays[0].geom.positions) return false;
  const [[x0, z0], [x1, z1]] = arrays[0].geom.positions;
  return Math.abs(x1 - x0) > Math.abs(z1 - z0);
}

/** The height of the ground the person stands on: the surface for arrays. */
export function floorY(bundle) {
  if (bundle.template === 'string-array' || bundle.template === 'surface-array') return 0;
  return bundle.frame?.floor_y ?? bundle.bounds.min[1];
}

// A standing person 1 unit tall, feet at (0, 0), y up.
const BODY = [[-0.13, 0], [-0.03, 0], [0, 0.42], [0.03, 0], [0.13, 0], [0.1, 0.55], [0.13, 0.8], [0.17, 0.5],
  [0.21, 0.52], [0.16, 0.83], [0.05, 0.85], [-0.05, 0.85], [-0.16, 0.83], [-0.21, 0.52], [-0.17, 0.5], [-0.13, 0.8], [-0.1, 0.55]];

/** The largest of 1, 2, 5 × 10^k metres that is at most `metres`. */
function roundLength(metres) {
  const power = 10 ** Math.floor(Math.log10(metres));
  return power * [5, 2, 1].find((m) => m * power <= metres * (1 + 1e-9));
}

/**
 * The drawing as SVG text.
 *   width, height  the most room to use, CSS pixels
 *   pxPerM         a fixed scale instead (two drawings in one room share it)
 *   view, hidden   as flatOutlines;   selected  a layer id
 *   paths          [{points: [[u, v]] in metres, dashed, colour}], drawn over the model
 *   person, legend false to leave them out
 *   figures        true to draw the bus and the building too, right of the model; 'bus' for the
 *                  bus alone (DECISIONS 43: the building from 15 m)
 * Returns {svg, width, height, pxPerM, thinned}: thinned is null, or [drawn, total] sensors
 * when some were left out (the drawing says so).
 */
export function flatSvg(bundle, {
  theme = 'standard', view = 'side', width = 640, height = 420, pxPerM = null,
  hidden = [], selected = null, paths = [], person = true, legend = true, figures = false,
} = {}) {
  const colours = stageColours(theme);
  if (view === 'side' && pairAcross(bundle)) view = 'end';
  const layers = flatOutlines(bundle, { view, hidden });
  const h = view === 'end' ? 0 : 2;
  const floor = floorY(bundle);
  let left = bundle.bounds.min[h];
  let right = bundle.bounds.max[h];
  let bottom = bundle.bounds.min[1];
  let top = bundle.bounds.max[1];
  for (const layer of layers) {
    for (const s of layer.shapes) {
      for (const [u, v] of s.points ?? (s.type === 'line' ? [s.from, s.to] : [s.at])) {
        left = Math.min(left, u); right = Math.max(right, u);
        bottom = Math.min(bottom, v); top = Math.max(top, v);
      }
    }
  }
  for (const [u, v] of paths.flatMap((path) => path.points)) {
    left = Math.min(left, u); right = Math.max(right, u);
    bottom = Math.min(bottom, v); top = Math.max(top, v);
  }
  const gap = Math.max(0.6, (right - left) * 0.04);
  const personU = left - gap;
  const busU = right + Math.min(gap, 4) + 6; // the middle of the bus, then of the building
  const buildingU = busU + 6 + Math.min(gap, 4) + 7.5;
  if (person) {
    left = personU - 0.6;
    bottom = Math.min(bottom, floor);
    top = Math.max(top, floor + PERSON_HEIGHT_M);
  }
  const tower = Boolean(figures) && figures !== 'bus';
  if (figures) {
    right = tower ? buildingU + 7.5 : busU + 6;
    bottom = Math.min(bottom, floor);
    top = Math.max(top, floor + (tower ? 30 : 3));
  }

  // Room for the words under the drawing, in pixels.
  const margin = 12;
  const lineH = theme === 'projector' ? 20 : 17;
  const font = theme === 'projector' ? 15 : 12;
  const roles = legend ? legendRoles(bundle.layers.filter((l) => !hidden.includes(l.id))) : [];
  const perRow = Math.max(1, Math.floor((width - 2 * margin) / (font * 17)));
  const notes = [
    ...(person ? ['person'] : []),
    // (the scale is not known yet: the two names get a line each, in case both are too small)
    ...(figures ? ['bus'] : []), ...(tower ? ['building'] : []),
    ...(layers.some((l) => l.ghost) ? ['faint'] : []),
  ];
  const thinnedLayers = layers.map((l) => l.shapes.thinned).filter(Boolean);
  const thinned = thinnedLayers.length
    ? thinnedLayers.reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0]) : null;
  if (thinned) notes.push('thinned', 'thinned2');
  const footerFor = (count) => lineH * (1 + count + Math.ceil(roles.length / perRow)) + 8;
  // A ground array is far wider than its stations: keep a line for saying they are enlarged.
  const marks = layers.flatMap((l) => l.shapes).filter((s) => s.mark);
  // Where the marks are not stations but the units in them, the note says their word.
  const words = new Set(bundle.layers.filter((l) => l.geom.kind === 'ground_units' && !hidden.includes(l.id))
    .map((l) => l.geom.unit_word ?? 'stations'));
  const [unit] = words.size === 1 ? words : ['stations'];
  const lone = marks.length === 1;
  let footer = footerFor(notes.length + (marks.length ? 1 : 0));
  const k = pxPerM ?? Math.min(
    (width - 2 * margin) / (right - left),
    Math.max(60, height - footer - 2 * margin) / (top - bottom),
  );
  // A station smaller than MARK pixels is widened or raised to it, and the drawing says so.
  const size = (s, d) => (Math.max(...s.points.map((p) => p[d])) - Math.min(...s.points.map((p) => p[d]))) * k;
  const enlarged = marks.some((s) => size(s, 0) < MARK[0] || size(s, 1) < MARK[1]);
  if (enlarged) notes.push('enlarged');
  footer = footerFor(notes.length);
  const drawW = (right - left) * k;
  const drawH = (top - bottom) * k;
  const W = Math.ceil(Math.max(width, drawW + 2 * margin));
  const H = Math.ceil(drawH + 2 * margin + footer);
  const x0 = (W - drawW) / 2;
  const X = (u) => n2(x0 + (u - left) * k);
  const Y = (v) => n2(margin + (top - v) * k);
  const d = (points) => `M${points.map(([u, v]) => `${X(u)} ${Y(v)}`).join('L')}Z`;

  const markPath = (points) => {
    const us = points.map((p) => X(p[0]));
    const vs = points.map((p) => Y(p[1]));
    const wide = Math.max(Math.max(...us) - Math.min(...us), MARK[0]);
    const tall = Math.max(Math.max(...vs) - Math.min(...vs), MARK[1]);
    const u = n2((Math.max(...us) + Math.min(...us) - wide) / 2);
    return `M${u} ${n2(Math.max(...vs))}v${n2(-tall)}h${n2(wide)}v${n2(tall)}Z`;
  };

  const out = [];
  // The ground goes under the parts, so that it does not hide what stands on it.
  if (person) {
    out.push(`<line x1="${X(left)}" y1="${Y(floor)}" x2="${X(right)}" y2="${Y(floor)}" stroke="${colours.floor}" stroke-width="1"/>`);
  }
  for (const layer of layers) {
    const colour = roleColour(layer.role, theme);
    const chosen = layer.id === selected;
    const faded = selected && !chosen;
    const fill = layer.outline ? 0 : layer.ghost || layer.open ? 0.15 : 0.55;
    const stroke = chosen ? colours.selected : colour;
    const dash = layer.ghost && !chosen ? ' stroke-dasharray="5 4"' : '';
    out.push(`<g data-layer="${esc(layer.id)}"${layer.ghost ? ' data-ghost="1"' : ''}${faded ? ' opacity="0.35"' : ''}>`
      + `<title>${esc(`${layer.name}. ${layer.roleWords}.${layer.ghost ? ` ${layer.ghostWords}` : ''}`)}</title>`);
    for (const s of layer.shapes) {
      if (s.type === 'line') {
        out.push(`<line x1="${X(s.from[0])}" y1="${Y(s.from[1])}" x2="${X(s.to[0])}" y2="${Y(s.to[1])}" stroke="${stroke}" stroke-width="${chosen ? 2 : 1}"${dash}/>`);
      } else if (s.type === 'dot') {
        out.push(`<circle cx="${X(s.at[0])}" cy="${Y(s.at[1])}" r="${n2(Math.max(s.r * k, 0.7))}" fill="${colour}" fill-opacity="${layer.ghost ? 0.15 : 0.9}"/>`);
      } else {
        out.push(`<path d="${s.mark ? markPath(s.points) : d(s.points)}${s.hole ? d(s.hole) : ''}" fill="${colour}" fill-opacity="${fill}" fill-rule="evenodd" stroke="${stroke}" stroke-width="${chosen ? 2 : 1}"${dash}/>`);
      }
    }
    out.push('</g>');
  }
  for (const path of paths) {
    out.push(`<polyline data-path points="${path.points.map(([u, v]) => `${X(u)},${Y(v)}`).join(' ')}" fill="none" stroke="${esc(path.colour ?? colours.text)}" stroke-width="2"${path.dashed ? ' stroke-dasharray="6 4"' : ''}/>`);
  }
  if (person) {
    const tall = PERSON_HEIGHT_M;
    out.push(`<g data-figure="person" fill="${colours.person}"><path d="${d(BODY.map(([u, v]) => [personU + u * tall, floor + v * tall]))}"/>`
      + `<circle cx="${X(personU)}" cy="${Y(floor + 0.925 * tall)}" r="${n2(0.075 * tall * k)}"/></g>`);
    // A figure a few pixels tall still needs finding: a mark under it.
    if (tall * k < 6) out.push(`<path d="M${X(personU)} ${n2(Y(floor) + 2)}l4 7h-8z" fill="${colours.person}"/>`);
  }

  if (figures) {
    const box2 = (u0, u1, v0, v1) => d([[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    const floors = Array.from({ length: 9 }, (_, i) => `M${X(buildingU - 7.5)} ${Y(floor + 3 * (i + 1))}H${X(buildingU + 7.5)}`).join('');
    out.push(`<g data-figure="bus" fill="${colours.floor}"><path d="${box2(busU - 6, busU + 6, floor + 0.6, floor + 3)}"/>`
      + [-4, 4].map((u) => `<circle cx="${X(busU + u)}" cy="${Y(floor + 0.45)}" r="${n2(0.45 * k)}"/>`).join('') + '</g>');
    if (tower) {
      out.push(`<g data-figure="building"><path d="${box2(buildingU - 7.5, buildingU + 7.5, floor, floor + 30)}" fill="${colours.floor}" fill-opacity="0.4" stroke="${colours.floor}"/>`
        + `<path d="${floors}" stroke="${colours.floor}" fill="none"/></g>`);
    }
  }

  let line = margin + drawH + margin + font;
  const text = (x, s, extra = '') => `<text x="${n2(x)}" y="${n2(line)}" fill="${colours.text}" font-size="${font}"${extra}>${esc(s)}</text>`;
  const bar = roundLength((width - 2 * margin) / 4 / k);
  out.push(`<path data-scalebar="${bar}" d="M${margin} ${n2(line - 8)}v8h${n2(bar * k)}v-8" fill="none" stroke="${colours.text}" stroke-width="1.5"/>`);
  out.push(text(margin + bar * k + 8, `${formatNumber(bar)} m`));
  for (const note of notes) {
    line += lineH;
    if (note === 'faint') out.push(text(margin, WORDS.faintNote));
    else if (note === 'bus' || note === 'building') {
      // the building is 30 m tall: under 6 px, neither it nor the bus can be made out
      out.push(text(margin, `${WORDS[note]}${30 * k < 6 ? WORDS.tooSmall : ''}`));
    }
    else if (note === 'thinned') out.push(text(margin, WORDS.thinned));
    else if (note === 'thinned2') {
      out.push(text(margin, `${thinned[0].toLocaleString('en-US')} of ${thinned[1].toLocaleString('en-US')} drawn, near the middle.`));
    }
    else if (note === 'enlarged') {
      out.push(text(margin, enlargedNote(unit, lone)));
    }
    else {
      out.push(`<circle cx="${margin + 4}" cy="${n2(line - font / 3)}" r="4" fill="${colours.person}"/>`);
      out.push(text(margin + 14, `${WORDS.person}${PERSON_HEIGHT_M * k < 6 ? WORDS.tooSmall : ''}`));
    }
  }
  roles.forEach(({ role, label }, i) => {
    if (i % perRow === 0) line += lineH;
    const x = margin + (i % perRow) * ((W - 2 * margin) / perRow);
    out.push(`<rect x="${n2(x)}" y="${n2(line - font + 2)}" width="10" height="10" fill="${roleColour(role, theme)}"/>`);
    out.push(text(x + 15, label));
  });

  const label = bundle.text || `${bundle.name}: a flat drawing to scale.`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(label)}" font-family="Inter, system-ui, sans-serif">`
    + `<rect width="${W}" height="${H}" fill="${colours.background}"/>${out.join('')}</svg>`;
  return { svg, width: W, height: H, pxPerM: k, thinned };
}
