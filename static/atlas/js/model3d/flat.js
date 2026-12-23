// flat.js — a built model as a flat drawing to scale, with a person beside it: what a
// reader without WebGL sees (and the end-on slice of "Fire a particle"). Pure: it returns
// outlines in metres and SVG text; no DOM, no fetch, no three.js.
//
// view 'side' looks along x: z runs to the right, y up. view 'end' looks along z: x to the
// right, y up. Shapes are drawn as sections through the middle; nothing is cut away.

import { PERSON_HEIGHT_M } from '../views/scale-detectors.js';
import { WORDS, formatNumber } from './describe.js';
import { ROLES, roleColour, roleLabel, stageColours } from './palette.js';
import { boundsOf, geomBounds, planeCentres, solidsOf, stringLayout } from './shapes.js';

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
        return [disc(cu, cv, inner(r), r)];
      }
      const t0 = geom.z0 + (axis === 'y' ? cv : cu);
      const t1 = geom.z1 + (axis === 'y' ? cv : cu);
      const p = axis === 'y' ? (t, r) => [cu + r, t] : (t, r) => [t, cv + r];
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
    case 'sphere': return [disc(cu, cv, geom.r0 ?? 0, geom.r1)];
    case 'toroid': {
      if (view !== 'end') {
        return [1, -1].map((s) => rect(cu + geom.z0, cu + geom.z1, cv + s * geom.r0, cv + s * geom.r1));
      }
      const half = 0.08 * geom.r1;
      return Array.from({ length: geom.count }, (_, k) => {
        const phi = ((k + 0.5) / geom.count) * Math.PI * 2;
        const c = Math.cos(phi);
        const s = Math.sin(phi);
        const at2 = (r, t) => [cu + r * c - t * s, cv + r * s + t * c];
        return { type: 'polygon', points: [at2(geom.r0, -half), at2(geom.r1, -half), at2(geom.r1, half), at2(geom.r0, half)] };
      });
    }
    case 'box': {
      const [a0, a1] = view === 'end' ? [geom.x0, geom.x1] : [geom.z0, geom.z1];
      return [hollowRect(cu + a0, cu + a1, cv + geom.y0, cv + geom.y1, geom.wall ?? 0)];
    }
    case 'dipole': {
      const [y0, y1] = [cv + geom.y0, cv + geom.y1];
      const mid = (y0 + y1) / 2;
      if (view !== 'end') {
        return [rect(cu + geom.z0, cu + geom.z1, mid + geom.gap / 2, y1),
          rect(cu + geom.z0, cu + geom.z1, y0, mid - geom.gap / 2)];
      }
      const width = geom.x1 - geom.x0;
      let limb = (y1 - y0 - geom.gap) / 2;
      if (limb >= width / 2) limb = width / 4;
      return [{
        ...rect(cu + geom.x0, cu + geom.x1, y0, y1),
        hole: rect(cu + geom.x0 + limb, cu + geom.x1 - limb, mid - geom.gap / 2, mid + geom.gap / 2).points,
      }];
    }
    case 'planes': {
      if (view === 'end') return [rect(cu + geom.x0, cu + geom.x1, cv + geom.y0, cv + geom.y1)];
      const { thickness, centres } = planeCentres(geom);
      return centres.map((z) => rect(cu + z - thickness / 2, cu + z + thickness / 2, cv + geom.y0, cv + geom.y1));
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
      const seen = new Map();
      for (const p of instances.offsets) seen.set(`${p[h].toFixed(2)},${p[1].toFixed(2)}`, p);
      return [...seen.values()].map((p) => (geom.kind === 'ground_units'
        ? { ...rect(p[h] - half, p[h] + half, p[1], p[1] + unit.max[1]), mark: true }
        : { type: 'dot', at: [p[h], p[1]], r: half }));
    }
    default: throw new Error(`unknown geom kind: ${geom.kind}`);
  }
}

/** The 'side' or 'end' outlines of the visible layers, largest first (drawn first). */
export function flatOutlines(bundle, { view = 'side', hidden = [] } = {}) {
  const skip = new Set(hidden);
  const geoms = new Map(bundle.layers.map((l) => [l.id, l.geom]));
  const h = view === 'end' ? 0 : 2;
  return bundle.layers.filter((l) => !skip.has(l.id)).map((layer) => {
    const hostGeom = geoms.get(layer.geom.on) ?? null;
    const box = geomBounds(layer.geom, { hostGeom, segments: 16 });
    return {
      id: layer.id,
      name: layer.name,
      role: layer.role,
      ghost: Boolean(layer.ghost),
      area: (box.max[h] - box.min[h]) * (box.max[1] - box.min[1]),
      shapes: outlines(layer.geom, view, hostGeom),
    };
  }).sort((a, b) => b.area - a.area);
}

// The smallest width and height of a station on the ground, pixels.
const MARK = [2, 4];

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n2 = (v) => Math.round(v * 100) / 100;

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
 * Returns {svg, width, height, pxPerM}.
 */
export function flatSvg(bundle, {
  theme = 'standard', view = 'side', width = 640, height = 420, pxPerM = null,
  hidden = [], selected = null, paths = [], person = true, legend = true,
} = {}) {
  const colours = stageColours(theme);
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
  const personU = left - Math.max(0.6, (right - left) * 0.04);
  if (person) {
    left = personU - 0.6;
    bottom = Math.min(bottom, floor);
    top = Math.max(top, floor + PERSON_HEIGHT_M);
  }

  // Room for the words under the drawing, in pixels.
  const margin = 12;
  const lineH = theme === 'projector' ? 20 : 17;
  const font = theme === 'projector' ? 15 : 12;
  const roles = legend ? Object.keys(ROLES).filter((r) => layers.some((l) => l.role === r)) : [];
  const perRow = Math.max(1, Math.floor((width - 2 * margin) / (font * 17)));
  const notes = [
    ...(person ? ['person'] : []),
    ...(layers.some((l) => l.ghost) ? ['faint'] : []),
  ];
  const footerFor = (count) => lineH * (1 + count + Math.ceil(roles.length / perRow)) + 8;
  // A ground array is far wider than its stations: keep a line for saying they are enlarged.
  const marks = layers.flatMap((l) => l.shapes).filter((s) => s.mark);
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
    const fill = layer.ghost ? 0.15 : 0.55;
    const stroke = chosen ? colours.selected : colour;
    const dash = layer.ghost && !chosen ? ' stroke-dasharray="5 4"' : '';
    out.push(`<g data-layer="${esc(layer.id)}"${layer.ghost ? ' data-ghost="1"' : ''}${faded ? ' opacity="0.35"' : ''}>`
      + `<title>${esc(`${layer.name}. ${roleLabel(layer.role)}.${layer.ghost ? ` ${WORDS.sizeNotSourced}` : ''}`)}</title>`);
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

  let line = margin + drawH + margin + font;
  const text = (x, s, extra = '') => `<text x="${n2(x)}" y="${n2(line)}" fill="${colours.text}" font-size="${font}"${extra}>${esc(s)}</text>`;
  const bar = roundLength((width - 2 * margin) / 4 / k);
  out.push(`<path data-scalebar="${bar}" d="M${margin} ${n2(line - 8)}v8h${n2(bar * k)}v-8" fill="none" stroke="${colours.text}" stroke-width="1.5"/>`);
  out.push(text(margin + bar * k + 8, `${formatNumber(bar)} m`));
  for (const note of notes) {
    line += lineH;
    if (note === 'faint') out.push(text(margin, WORDS.faintNote));
    else if (note === 'enlarged') out.push(text(margin, WORDS.enlargedNote));
    else {
      out.push(`<circle cx="${margin + 4}" cy="${n2(line - font / 3)}" r="4" fill="${colours.person}"/>`);
      out.push(text(margin + 14, `${WORDS.person}${PERSON_HEIGHT_M * k < 6 ? WORDS.tooSmall : ''}`));
    }
  }
  roles.forEach((role, i) => {
    if (i % perRow === 0) line += lineH;
    const x = margin + (i % perRow) * ((W - 2 * margin) / perRow);
    out.push(`<rect x="${n2(x)}" y="${n2(line - font + 2)}" width="10" height="10" fill="${roleColour(role, theme)}"/>`);
    out.push(text(x + 15, roleLabel(role)));
  });

  const label = bundle.text || `${bundle.name}: a flat drawing to scale.`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(label)}" font-family="Inter, system-ui, sans-serif">`
    + `<rect width="${W}" height="${H}" fill="${colours.background}"/>${out.join('')}</svg>`;
  return { svg, width: W, height: H, pxPerM: k };
}
