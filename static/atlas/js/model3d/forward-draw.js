// forward-draw.js — the top view of a forward spectrometer with fired tracks, as an SVG
// string. Pure (no DOM). The same scale along and across the beam.

import { roleColour, stageColours } from './palette.js';

const Z0 = -1;
const HALF = 6.2; // metres either side of the beam
const HEAD = 34; // pixels for the labels above
const FOOT = 20;
const LABELLED = { 'velo-vessel': 0, tt: 1, magnet: 0, 't-stations': 0, ecal: 1, hcal: 0, m5: 1 };

export function forwardSvg(det, tracks, { theme, width = 800, animate = null } = {}) {
  const z1 = det.end + 1;
  const scale = width / (z1 - Z0);
  const height = Math.round(2 * HALF * scale + HEAD + FOOT);
  const colours = stageColours(theme);
  const px = (z) => ((z - Z0) * scale).toFixed(1);
  const py = (x) => (HEAD + (HALF - x) * scale).toFixed(1);
  const line = (points) => points.map(([z, x]) => `${px(z)},${py(x)}`).join(' ');
  const font = 'font-family="system-ui, sans-serif" font-size="11"';
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `<rect width="${width}" height="${height}" fill="${colours.background}"/>`,
    `<line x1="0" y1="${py(0)}" x2="${width}" y2="${py(0)}" stroke="${colours.text}" stroke-opacity="0.3" stroke-dasharray="2 4"/>`];
  for (const part of det.parts) {
    const fill = roleColour(part.role, theme);
    const w = Math.max((part.z1 - part.z0) * scale, 3);
    const x = (((part.z0 + part.z1) / 2 - Z0) * scale - w / 2).toFixed(1);
    // The calorimeter's beam hole is sourced; the other parts are drawn whole.
    const spans = part.hole ? [[part.half, part.hole], [-part.hole, -part.half]] : [[part.half, -part.half]];
    for (const [top, bottom] of spans) {
      out.push(`<rect data-part="${part.id}" x="${x}" y="${py(top)}" width="${w.toFixed(1)}" height="${((top - bottom) * scale).toFixed(1)}" fill="${fill}" fill-opacity="${part.id === 'magnet' ? 0.25 : 0.55}" stroke="${fill}"><title>${part.name}</title></rect>`);
    }
    if (part.id in LABELLED) {
      const at = Math.min(Math.max(Number(px((part.z0 + part.z1) / 2)), 16), width - 12);
      out.push(`<text x="${at}" y="${13 + 14 * LABELLED[part.id]}" ${font} text-anchor="middle" fill="${colours.text}">${part.short}</text>`);
    }
  }
  out.push(`<circle cx="${px(0)}" cy="${py(0)}" r="3" fill="${colours.text}"/>`);
  for (const t of tracks) {
    const moving = t.n === animate && !t.dashed ? ' class="fp-draw" pathLength="1"' : '';
    out.push(`<polyline data-track="${t.n}" data-outcome="${t.outcome}" points="${line(t.points)}" fill="none" stroke="${colours.text}" stroke-width="2.2"${t.dashed ? ' stroke-dasharray="7 5"' : ''}${moving}/>`);
    for (const piece of t.shower) out.push(`<polyline points="${line(piece)}" fill="none" stroke="${colours.text}" stroke-width="1"/>`);
    for (const [z, x] of t.marks) out.push(`<circle class="fp-hit" cx="${px(z)}" cy="${py(x)}" r="3.5" fill="${colours.text}"/>`);
  }
  // Numbers where the tracks end, kept inside the picture and apart.
  const taken = [];
  for (const t of tracks) {
    const [z, x] = t.points.at(-1);
    const clear = t.shower.length ? 8 + 0.9 * scale : 10; // past the shower drawing
    const bx = Math.min(Math.max(Number(px(z)) + clear, 8), width - 8);
    let by = Math.min(Math.max(Number(py(x)), HEAD + 8), height - FOOT - 8);
    while (taken.some(([a, b]) => Math.hypot(a - bx, b - by) < 15)) by += by > height - FOOT - 24 ? -15 : 15;
    taken.push([bx, by]);
    out.push(`<circle cx="${bx}" cy="${by}" r="7" fill="${colours.background}" stroke="${colours.text}"/><text x="${bx}" y="${by + 4}" ${font} text-anchor="middle" fill="${colours.text}">${t.n}</text>`);
  }
  const bar = (5 * scale).toFixed(1);
  out.push(`<line x1="8" y1="${height - 6}" x2="${(8 + 5 * scale).toFixed(1)}" y2="${height - 6}" stroke="${colours.text}" stroke-width="2"/><text x="${Number(bar) + 14}" y="${height - 3}" ${font} fill="${colours.text}">5 m</text>`,
    `<text x="${width - 6}" y="${height - 3}" ${font} text-anchor="end" fill="${colours.text}">beam \u2192</text></svg>`);
  return { svg: out.join(''), width, height };
}
