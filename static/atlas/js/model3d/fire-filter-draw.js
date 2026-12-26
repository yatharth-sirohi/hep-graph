// fire-filter-draw.js — two SVG pictures for one electron fired at KATRIN, as strings. Pure.
// The beam line from the side (a sketch, not to scale) and the map of which starting angles and
// energies get through (to scale).

import { stageColours } from './palette.js';
import { largestAngle, sidewaysEnergy, signed } from './fire-filter-model.js';

const FONT = 'font-family="system-ui, sans-serif"';
const num = (v) => Math.round(v * 10) / 10;
const attrs = (o) => Object.entries(o).map(([k, v]) => ` ${k}="${typeof v === 'number' ? num(v) : v}"`).join('');

function pen(theme, width, height, extra) {
  const c = stageColours(theme);
  const out = [];
  const add = (tag, o, inner) => out.push(inner == null ? `<${tag}${attrs(o)}/>` : `<${tag}${attrs(o)} ${FONT}>${inner}</${tag}>`);
  return {
    c,
    add,
    line: (x1, y1, x2, y2, o = {}) => add('line', { x1, y1, x2, y2, stroke: c.text, 'stroke-width': 1.5, ...o }),
    text: (x, y, words, o = {}) => add('text', { x, y, fill: c.text, 'font-size': width < 480 ? 12 : 14, ...o }, words),
    svg: () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"${extra}>`
      + `<rect width="${width}" height="${height}" fill="${c.background}"/>${out.join('')}</svg>`,
  };
}

/** A wiggling path from `a` to `b` (shares of the width). The circle grows where the field is
 * weak, in the middle of the tank, and with the starting angle. */
function path(width, y, a, b, angle) {
  const points = [];
  const steps = Math.max(2, Math.round((Math.abs(b - a) * width) / 2));
  for (let i = 0; i <= steps; i += 1) {
    const at = a + ((b - a) * i) / steps;
    const wide = 1 + 1.6 * Math.max(0, 1 - ((at - 0.47) / 0.27) ** 2);
    const amp = 8 * Math.sin((angle * Math.PI) / 180) * wide;
    points.push(`${num(at * width)},${num(y + amp * Math.sin((at * width) / 5))}`);
  }
  return points.join(' ');
}

/** The beam line with the electron's way along it. `ev` null: nothing fired. */
export function beamSvg(record, ev, { theme, width = 640 } = {}) {
  const height = 220;
  const p = pen(theme, width, height, ` data-drawing="${ev ? ev.outcome : 'empty'}"`);
  const x = (share) => share * width;
  const mid = 108;
  const box = (a, b, half, o = {}) => p.add('rect', {
    x: x(a), y: mid - half, width: x(b - a), height: 2 * half, fill: 'none', stroke: p.c.text, 'stroke-opacity': 0.6, ...o,
  });
  box(0.02, 0.17, 20); // source tube
  p.add('ellipse', { cx: x(0.47), cy: mid, rx: x(0.25), ry: 56, fill: 'none', stroke: p.c.text, 'stroke-opacity': 0.6 });
  p.line(x(0.47), mid - 56, x(0.47), mid + 56, { 'stroke-dasharray': '3 4', 'stroke-opacity': 0.7 });
  for (const side of [-1, 1]) box(0.765, 0.805, 9, { y: mid + side * 30 - 9, fill: p.c.text, 'fill-opacity': 0.25 });
  box(0.9, 0.975, 22); // detector
  const field = (key) => record.numbers[key].display;
  p.text(x(0.01), 20, 'Source');
  p.text(x(0.01), 36, field('source_field'), { fill: p.c.muted });
  p.text(x(0.47), 20, 'Spectrometer', { 'text-anchor': 'middle' });
  p.text(x(0.47), 36, 'the voltage', { 'text-anchor': 'middle', fill: p.c.muted });
  p.text(x(0.785), 190, 'Pinch magnet', { 'text-anchor': 'middle' });
  p.text(x(0.785), 206, field('max_field'), { 'text-anchor': 'middle', fill: p.c.muted });
  p.text(x(0.99), 20, 'Detector', { 'text-anchor': 'end' });
  if (ev) {
    const end = { detected: 0.91, 'turned-back': 0.47, mirrored: 0.775 }[ev.outcome];
    p.add('polyline', { points: path(width, mid, 0.04, end, ev.angle), fill: 'none', stroke: p.c.person, 'stroke-width': 2, class: 'ff-way' });
    if (ev.outcome === 'detected') {
      p.add('circle', { cx: x(end) + 4, cy: mid, r: 7, fill: p.c.person, class: 'ff-hit' });
      p.text(x(0.99), 36, 'counted', { 'text-anchor': 'end' });
    } else {
      const back = mid + 44;
      p.line(x(end), mid, x(end) - 6, back, { stroke: p.c.person, 'stroke-dasharray': '5 4', class: 'ff-back' });
      p.line(x(end) - 6, back, x(0.14), back, { stroke: p.c.person, 'stroke-dasharray': '5 4', class: 'ff-back' });
      p.add('path', { d: `M${num(x(0.14) - 9)},${back}l11,-6v12z`, fill: p.c.person });
      p.text(x(0.01), 190, 'turned back');
    }
  }
  return { svg: p.svg(), height };
}

/** The marker of one electron on the map: a dot when counted, a cross when the voltage turns it
 * back, a square when the pinch magnet does. `below`: its number goes under it, clear of the edge. */
function marker(p, x, y, outcome, label, below) {
  const o = { class: `ff-shot ff-${outcome}` };
  if (outcome === 'detected') p.add('circle', { cx: x, cy: y, r: 6, fill: p.c.person, ...o });
  else if (outcome === 'mirrored') p.add('rect', { x: x - 5.5, y: y - 5.5, width: 11, height: 11, fill: 'none', stroke: p.c.person, 'stroke-width': 2.5, ...o });
  else p.add('path', { d: `M${num(x - 5)},${num(y - 5)}l10,10M${num(x - 5)},${num(y + 5)}l10,-10`, stroke: p.c.person, 'stroke-width': 2.5, fill: 'none', ...o });
  if (label != null) p.text(x + 9, below ? y + 14 : y - 5, String(label));
}

export const MAP = { from: -3, to: 6, top: 90 };

/** Starting angle against energy above the filter: the shaded part gets through. */
export function mapSvg(record, shots, { theme, width = 640 } = {}) {
  const height = 300;
  const p = pen(theme, width, height, ' class="ff-map"');
  const left = 44;
  const right = width - 14;
  const top = 30;
  const bottom = height - 46;
  const sx = (eV) => left + ((eV - MAP.from) / (MAP.to - MAP.from)) * (right - left);
  const sy = (deg) => bottom - (deg / MAP.top) * (bottom - top);
  const limit = largestAngle(record);
  const edge = [];
  for (let i = 0; i <= 40; i += 1) {
    const deg = (limit * i) / 40;
    edge.push(`${num(sx(sidewaysEnergy(record, deg)))},${num(sy(deg))}`);
  }
  p.add('polygon', { points: [...edge, `${right},${num(sy(limit))}`, `${right},${bottom}`].join(' '), fill: p.c.floor, 'fill-opacity': 0.4, class: 'ff-through' });
  p.add('polyline', { points: edge.join(' '), fill: 'none', stroke: p.c.text, 'stroke-width': 2 });
  p.line(sx(sidewaysEnergy(record, limit)), sy(limit), right, sy(limit), { 'stroke-width': 2, 'stroke-dasharray': '6 4' });
  p.text(right, sy(limit) - 7, `magnetic mirror, ${limit.toFixed(0)}°`, { 'text-anchor': 'end' });
  p.text(right, bottom - 10, 'gets through', { 'text-anchor': 'end' });
  p.line(left, bottom, right, bottom);
  p.line(left, top, left, bottom);
  for (let eV = MAP.from; eV <= MAP.to; eV += 1) {
    p.line(sx(eV), bottom, sx(eV), bottom + 5);
    if (eV % 2 === 0) p.text(sx(eV), bottom + 19, signed(eV).replace(' eV', ''), { 'text-anchor': 'middle' });
  }
  for (const deg of [0, 30, 60, 90]) {
    p.line(left - 5, sy(deg), left, sy(deg));
    p.text(left - 8, sy(deg) + 4, `${deg}°`, { 'text-anchor': 'end' });
  }
  p.text(left - 36, 16, 'Starting angle');
  p.text((left + right) / 2, height - 8, 'Energy above the filter (eV)', { 'text-anchor': 'middle' });
  shots.forEach((ev) => marker(p, sx(ev.surplus), sy(ev.angle), ev.outcome, ev.n, ev.outcome === 'detected' && ev.angle > 0));
  return { svg: p.svg(), height, sx, sy };
}
