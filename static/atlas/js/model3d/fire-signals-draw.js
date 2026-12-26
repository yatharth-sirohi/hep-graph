// fire-signals-draw.js — the picture of one fired particle in a detector that is not a collider
// one, as an SVG string. Pure (no DOM). Schematic: only what the page says is to scale is.

import { LDF_SLOPE, TRIGGER_VEM } from '../views/sees-more-model.js';
import { stageColours } from './palette.js';

export const WIDTH = 640;
const HEIGHT = 380;
const FONT = 'font-family="system-ui, sans-serif"';
// Metres of detector shown across the width, where the picture is to scale.
export const WINDOW_M = { drift: 25, planes: 60 };
/** A photon's signal falls faster with distance: by this power (our choice; the others use LDF_SLOPE). */
export const PHOTON_SLOPE = 3;
// Each shower in the air picture: how it arrives (degrees from straight down), where it starts and
// where it is largest (picture y; only their order is meant), and how many muons are drawn.
const SHOWERS = {
  'proton-shower': { zenith: 38, start: 80, max: 220, muons: 8 },
  'iron-shower': { zenith: 38, start: 58, max: 165, muons: 16 },
  'photon-shower': { zenith: 38, start: 130, max: 272, muons: 1 },
  'neutrino-shower': { zenith: 80, start: 276, max: 302, muons: 3 },
};

/** A repeatable "random" sequence: the same particle always draws the same way. */
function dice(seed) {
  let s = seed % 2147483647 || 1;
  return () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
}

/** How many dots or branches to draw for an energy: grows with it, not to scale. */
const amount = (record, energy) => 1 + record.energy.values.indexOf(energy);

function pen(theme, font) {
  const c = stageColours(theme);
  const out = [];
  const attrs = (o) => Object.entries(o).map(([k, v]) => ` ${k}="${typeof v === 'number' ? Math.round(v * 10) / 10 : v}"`).join('');
  return {
    c,
    out,
    line: (x1, y1, x2, y2, o = {}) => out.push(`<line${attrs({ x1, y1, x2, y2, stroke: c.text, 'stroke-width': 1.5, ...o })}/>`),
    rect: (x, y, width, height, o = {}) => out.push(`<rect${attrs({ x, y, width, height, fill: 'none', stroke: c.text, 'stroke-opacity': 0.6, ...o })}/>`),
    circle: (cx, cy, r, o = {}) => out.push(`<circle${attrs({ cx, cy, r, fill: c.text, ...o })}/>`),
    text: (x, y, words, o = {}) => out.push(`<text${attrs({ x, y, fill: c.text, 'font-size': font, ...o })} ${FONT}>${words}</text>`),
  };
}

/** A shower: short branches spreading from (x, y) towards `angle`, `length` pixels long. */
function shower(p, x, y, angle, length, n, roll) {
  for (let i = 0; i < 8 + n * 6; i += 1) {
    const from = roll() * length * 0.6;
    const a = angle + (roll() - 0.5) * 0.9;
    const x0 = x + Math.cos(angle) * from + (roll() - 0.5) * from * 0.4 * Math.sin(angle);
    const y0 = y + Math.sin(angle) * from + (roll() - 0.5) * from * 0.4 * Math.cos(angle);
    const l = length * (0.12 + roll() * 0.28);
    p.line(x0, y0, x0 + Math.cos(a) * l, y0 + Math.sin(a) * l, { class: 'fs-shower' });
  }
}

const unseenPath = (p, x1, y1, x2, y2) => {
  p.line(x1, y1, x2, y2, { 'stroke-dasharray': '4 8', 'stroke-opacity': 0.5, class: 'fs-unseen' });
  p.text((x1 + x2) / 2, (y1 + y2) / 2 - 10, 'leaves no trace', { 'text-anchor': 'middle' });
};

const PICTURES = {
  ring(p, record, ev, roll) {
    p.rect(20, 60, 270, 260);
    p.text(20, 48, 'The tank from the side');
    p.text(470, 48, 'The wall, unrolled', { 'text-anchor': 'middle' });
    p.circle(470, 195, 130, { fill: 'none', stroke: p.c.text, 'stroke-opacity': 0.3 });
    if (ev.drawing === 'empty') return;
    p.circle(100, 190, 4);
    const n = amount(record, ev.energy);
    if (ev.drawing === 'unseen') {
      unseenPath(p, 100, 190, 290, 190);
      p.text(470, 199, 'no ring', { 'text-anchor': 'middle' });
      return;
    }
    const rings = ev.drawing === 'two-fuzzy-rings' ? [[430, 165, 46, -0.45], [515, 230, 38, 0.45]] : [[470, 195, 75, 0]];
    for (const [cx, cy, r, tilt] of rings) {
      const fuzzy = ev.drawing !== 'sharp-ring';
      const dots = 40 + n * 22;
      for (let i = 0; i < dots; i += 1) {
        const a = (i / dots) * 2 * Math.PI;
        const rr = r + (fuzzy ? (roll() + roll() + roll() - 1.5) * r * 0.45 : (roll() - 0.5) * 2);
        p.circle(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 1.8, { class: 'fs-hit' });
      }
      const angle = tilt;
      const tx = 100 + Math.cos(angle) * 70;
      const ty = 190 + Math.sin(angle) * 70;
      p.line(100, 190, tx, ty, { 'stroke-width': 3, class: 'fs-track', 'stroke-dasharray': ev.drawing === 'two-fuzzy-rings' ? '6 5' : 'none' });
      for (const side of [-0.55, 0.55]) {
        const [dx, dy] = [Math.cos(angle + side), Math.sin(angle + side)];
        const far = Math.min((290 - tx) / dx, dy > 0 ? (320 - ty) / dy : (ty - 60) / -dy); // stop at the tank wall
        p.line(tx, ty, tx + dx * far, ty + dy * far, { 'stroke-opacity': 0.45 });
      }
      if (fuzzy) shower(p, tx - 20, ty, angle, 45, 1, roll);
    }
  },

  sphere(p, record, ev) {
    p.rect(150, 40, 340, 250);
    p.text(158, 58, 'water pool');
    const lit = ev.drawing === 'crossing';
    p.rect(190, 18, 260, 12, { fill: p.c.text, 'fill-opacity': lit ? 0.9 : 0.12 });
    p.text(460, 29, 'Top Tracker');
    p.circle(320, 168, 105, { fill: p.c.text, 'fill-opacity': 0.06, stroke: p.c.text });
    // A crossing muon runs through the top of the sphere, so its name moves out of the way.
    p.text(lit ? 325 : 320, lit ? 205 : 85, 'liquid scintillator', { 'text-anchor': lit ? 'end' : 'middle' });
    if (ev.drawing === 'empty') return;
    const r = 10 + 7 * amount(record, ev.energy);
    const flash = (x, y, radius, label) => {
      p.circle(x, y, radius, { 'fill-opacity': 0.25, stroke: p.c.text, class: 'fs-flash' });
      p.circle(x, y, 4);
      p.text(x, y - radius - 6, label, { 'text-anchor': 'middle' });
    };
    if (lit) {
      p.line(250, 8, 385, 300, { 'stroke-width': 4, class: 'fs-track' });
      p.text(398, 280, 'muon');
      return;
    }
    p.line(40, 330, 600, 330);
    p.text(40, 366, 'time →');
    const spike = (x, height, label) => {
      p.line(x, 330, x, 330 - height, { 'stroke-width': 5, class: 'fs-pulse' });
      p.text(x + 8, 346, label);
    };
    if (ev.drawing === 'two-flashes') {
      flash(285, 185, r, '1: prompt');
      flash(370, 200, 22, '2: later');
      spike(120, Math.min(r, 34), 'prompt flash');
      spike(340, 22, `neutron caught (~${record.numbers.delay.value} ${record.numbers.delay.unit})`);
    } else {
      flash(320, 180, r, 'one flash');
      spike(120, Math.min(r, 34), 'one flash, nothing after');
    }
  },

  drift(p, record, ev, roll) {
    const scale = 600 / WINDOW_M.drift;
    const x0 = 20 + 2 * scale;
    const y = 200;
    const n = amount(record, ev.energy);
    p.rect(20, 56, 600, 288);
    p.text(20, 46, 'Liquid argon, seen from the side');
    p.line(30, 362, 30 + 5 * scale, 362, { 'stroke-width': 3 });
    p.text(40 + 5 * scale, 366, '5 m');
    if (ev.drawing === 'empty') return;
    p.circle(x0, y, 4);
    p.text(x0 + 6, y + (ev.drawing === 'two-gap-showers' ? 110 : 56), 'starts here', { 'text-anchor': 'middle' });
    const reach = (2 + n * 0.6) * scale;
    const converted = (angle) => {
      const gx = x0 + Math.cos(angle) * ev.gap * scale;
      const gy = y + Math.sin(angle) * ev.gap * scale;
      // The gap is far too short to see at this scale, so it is marked and named.
      p.line(x0, y, gx, gy, { 'stroke-dasharray': '1 2', 'stroke-opacity': 0.5, class: 'fs-gap' });
      p.circle(gx, gy, 3.5, { fill: 'none', stroke: p.c.text });
      shower(p, gx, gy, angle, reach, n, roll);
    };
    if (ev.drawing === 'track') {
      const end = x0 + ev.length * scale;
      p.line(x0, y, Math.min(end, 620), y, { 'stroke-width': 3, class: 'fs-track', 'data-length': ev.length });
      p.text(Math.min(end, 614), y - 12, end > 620 ? 'leaves the picture →' : 'stops', { 'text-anchor': 'end' });
    } else if (ev.drawing === 'shower') shower(p, x0, y, 0, reach, n, roll);
    else if (ev.drawing === 'gap-shower') {
      converted(0);
      p.text(x0 + 6, y - 34, `gap of ${Math.round(ev.gap * 100)} cm first`);
    } else if (ev.drawing === 'two-gap-showers') {
      converted(-0.45);
      converted(0.45);
      p.text(x0 + 6, y - 80, `a gap of ${Math.round(ev.gap * 100)} cm before each`);
    } else unseenPath(p, x0, y, 600, y);
  },

  planes(p, record, ev, roll) {
    const scale = 600 / WINDOW_M.planes;
    const x0 = 20 + 6 * scale;
    const y = 190;
    const n = amount(record, ev.energy);
    p.text(20, 46, 'The planes from the side');
    for (let x = 20; x <= 620; x += 10) p.line(x, 70, x, 310, { 'stroke-opacity': 0.18 });
    p.line(30, 340, 30 + 10 * scale, 340, { 'stroke-width': 3 });
    p.text(40 + 10 * scale, 344, '10 m');
    if (ev.drawing === 'empty') return;
    p.circle(x0, y, 4);
    const cell = (x, yy) => p.rect(20 + Math.floor((x - 20) / 10) * 10 + 1, Math.floor(yy / 6) * 6, 8, 5, { fill: p.c.text, stroke: 'none', class: 'fs-hit' });
    const burst = (x, yy, angle) => {
      for (let i = 0; i < 6 + n * 9; i += 1) {
        const d = roll() * (20 + n * 14);
        cell(x + Math.cos(angle) * d, yy + Math.sin(angle) * d + (roll() + roll() - 1) * (6 + d * 0.3));
      }
    };
    if (ev.drawing === 'track') {
      const end = Math.min(x0 + ev.length * scale, 618);
      for (let x = x0; x <= end; x += 5) cell(x, y - (x - x0) * 0.08);
      p.line(x0, y + 16, end, y + 16 - (end - x0) * 0.08, { 'stroke-opacity': 0.5, class: 'fs-track', 'data-length': ev.length });
      p.text(x0, y + 48, `about ${Number(ev.length.toPrecision(2))} m of lit cells`);
    } else if (ev.drawing === 'shower') burst(x0, y, 0);
    else if (ev.drawing === 'two-gap-showers') {
      for (const angle of [-0.4, 0.4]) {
        p.line(x0, y, x0 + Math.cos(angle) * 40, y + Math.sin(angle) * 40, { 'stroke-dasharray': '2 4', 'stroke-opacity': 0.5 });
        burst(x0 + Math.cos(angle) * 40, y + Math.sin(angle) * 40, angle);
      }
    } else unseenPath(p, x0, y, 600, y);
  },

  'two-phase': function twoPhase(p, record, ev) {
    p.rect(40, 50, 220, 280);
    p.line(40, 90, 260, 90, { 'stroke-dasharray': '6 4' });
    p.text(150, 32, 'xenon gas on top', { 'text-anchor': 'middle' }); // clear of the S2 flash
    p.text(150, 318, 'liquid xenon', { 'text-anchor': 'middle' });
    for (let x = 52; x < 256; x += 20) {
      p.circle(x, 58, 5, { 'fill-opacity': 0.4 });
      p.circle(x, 340, 5, { 'fill-opacity': 0.4 });
    }
    const tagged = ev.drawing === 's1s2-neutron';
    p.rect(14, 40, 18, 310, { fill: p.c.text, 'fill-opacity': tagged ? 0.8 : 0.08 });
    p.rect(268, 40, 18, 310, { fill: p.c.text, 'fill-opacity': tagged ? 0.8 : 0.08 });
    if (ev.drawing === 'empty') {
      p.text(14, 370, 'outer detector');
      return;
    }
    p.text(14, 370, tagged ? 'outer detector: flagged, vetoed' : 'outer detector: quiet');
    const size = 3 + amount(record, ev.energy) * 3;
    p.circle(150, 210, size, { class: 'fs-flash' });
    p.text(150 + size + 6, 214, 'S1: light');
    p.line(150, 200 - size, 150, 98, { 'stroke-dasharray': '3 4', class: 'fs-drift' });
    p.text(142, 145, 'electrons', { 'text-anchor': 'end' });
    p.text(142, 167, 'rise', { 'text-anchor': 'end' });
    p.circle(150, 88, size * (ev.drawing === 's1s2-electron' ? 2.2 : 1.3), { 'fill-opacity': 0.5, stroke: p.c.text });
    p.text(196, 108, 'S2');
    if (tagged) {
      p.line(150, 210, 277, 260, { 'stroke-dasharray': '6 5' });
      p.circle(277, 260, 6);
    }
    // The two pulses as the sensors record them.
    p.line(320, 290, 620, 290);
    const s1 = 20 + amount(record, ev.energy) * 14;
    const s2 = s1 * (ev.drawing === 's1s2-electron' ? 3.4 : 1.7);
    p.line(350, 290, 350, 290 - s1, { 'stroke-width': 7, class: 'fs-pulse', 'data-pulse': 's1' });
    p.line(560, 290, 560, 290 - s2, { 'stroke-width': 7, class: 'fs-pulse', 'data-pulse': 's2' });
    p.text(350, 310, 'S1', { 'text-anchor': 'middle' });
    p.text(560, 310, 'S2', { 'text-anchor': 'middle' });
    p.text(455, 336, `${ev.delay} µs apart`, { 'text-anchor': 'middle' });
    p.text(320, 60, 'What the sensors record');
  },

  // Left: the air from the side. Right: the tanks seen from above, to scale.
  'air-shower': function airShower(p, record, ev, roll) {
    const ground = 320;
    const shape = SHOWERS[ev.drawing];
    p.text(20, 28, 'From the side');
    p.text(630, 28, 'Tanks from above', { 'text-anchor': 'end' });
    p.line(20, ground, 390, ground);
    for (let x = 62; x < 390; x += 46) p.rect(x - 5, ground - 6, 10, 6, { fill: p.c.text });
    p.rect(20, ground - 18, 20, 18, { fill: p.c.text, 'fill-opacity': 0.3 });
    p.text(20, 366, 'telescope');
    p.text(390, 366, 'water tanks', { 'text-anchor': 'end' });
    if (shape) p.text(196, 345, 'long dashes: muons', { 'text-anchor': 'middle' });

    const spacing = record.numbers.spacing.value;
    const pxPerM = 28 / spacing;
    const box = { x0: 415, x1: 630, y0: 44, y1: ground };
    const core = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
    p.rect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0, { 'stroke-opacity': 0.3 });
    p.line(box.x0, 340, box.x0 + spacing * pxPerM, 340, { 'stroke-width': 3 });
    p.text(box.x0 + spacing * pxPerM + 8, 345, `${spacing.toLocaleString('en-US')} m`);
    const zenith = ((shape?.zenith ?? 0) * Math.PI) / 180;
    const slope = ev.drawing === 'photon-shower' ? PHOTON_SLOPE : LDF_SLOPE;
    const size = shape ? (ev.energy * 1e18 / record.numbers.a.value) ** (1 / record.numbers.b.value) : 0;
    const row = spacing * pxPerM * (Math.sqrt(3) / 2);
    for (let j = -6; j <= 6; j += 1) {
      for (let i = -5; i <= 5; i += 1) {
        // The grid sits a little off the shower's middle, as tanks do.
        const x = core[0] + (i + (j % 2 ? 0.5 : 0)) * spacing * pxPerM + 7;
        const y = core[1] + j * row + 5;
        if (x < box.x0 + 8 || x > box.x1 - 8 || y < box.y0 + 8 || y > box.y1 - 8) continue;
        // Distance from the shower's axis, which leans along the east-west line of the map.
        const metres = Math.hypot(((x - core[0]) / pxPerM) * Math.cos(zenith), (y - core[1]) / pxPerM);
        const signal = shape ? size * (Math.max(metres, 100) / 1000) ** -slope : 0;
        if (signal >= TRIGGER_VEM) {
          p.circle(x, y, Math.min(3.5 + 3 * Math.log10(signal / TRIGGER_VEM), 12), { class: 'fs-hit' });
        } else p.circle(x, y, 1.8, { 'fill-opacity': 0.4 });
      }
    }
    if (!shape) return;

    const lean = Math.tan(zenith);
    const onAxis = ev.drawing === 'neutrino-shower' ? 70 : 150;
    const axis = (y) => onAxis + (ground - y) * lean;
    const top = Math.max(40, ev.drawing === 'neutrino-shower' ? ground - (370 - onAxis) / lean : 40);
    p.line(axis(top), top, axis(shape.start), shape.start, { 'stroke-dasharray': '4 8', 'stroke-opacity': 0.6, class: 'fs-primary' });
    p.circle(axis(shape.start), shape.start, 4);
    p.text(Math.min(axis(top) + 8, 240), ev.drawing === 'neutrino-shower' ? top - 8 : 52, record.particles.find((q) => q.id === ev.id).name.split(' (')[0].toLowerCase());
    // The shower: short strokes, thickest at its largest and thinning below it.
    const along = [-Math.sin(zenith), Math.cos(zenith)];
    const count = 50 + 40 * amount(record, ev.energy);
    for (let i = 0; i < count; i += 1) {
      const f = (roll() + roll()) / 2;
      const y = f < 0.5 ? shape.start + (shape.max - shape.start) * f * 2 : shape.max + (ground - 8 - shape.max) * (f - 0.5) * 2;
      const wide = 6 + 44 * Math.sin(Math.PI * Math.min(f, 0.92));
      const aside = (roll() - 0.5) * wide * (ev.drawing === 'neutrino-shower' ? 0.5 : 1.3);
      const x = axis(y) + aside * along[1];
      const yy = Math.min(y - aside * along[0], ground - 8);
      p.line(x, yy, x + along[0] * 8, Math.min(yy + along[1] * 8, ground), { class: 'fs-shower' });
    }
    // Muons run straight on to the ground.
    for (let i = 0; i < shape.muons; i += 1) {
      const end = Math.max(52, axis(ground) + ((i + 0.5) / shape.muons - 0.5) * 140);
      const from = shape.start + (shape.max - shape.start) * (0.3 + 0.7 * roll());
      p.line(axis(from), from, end, ground, { 'stroke-dasharray': '10 4', 'stroke-opacity': 0.55, class: 'fs-muon' });
    }
    // The glow of the air, seen from the side by a fluorescence telescope.
    p.line(40, ground - 16, axis(shape.max), shape.max, { 'stroke-dasharray': '2 6', 'stroke-opacity': 0.6, class: 'fs-glow' });
  },

  ice(p, record, ev, roll) {
    p.line(20, 56, 620, 56);
    p.text(20, 28, 'IceTop, on the surface');
    p.text(620, 28, 'strings deep in the ice', { 'text-anchor': 'end' });
    const sensors = [];
    for (let i = 0; i < 9; i += 1) {
      const x = 80 + i * 60;
      p.line(x, 56, x, 350, { 'stroke-opacity': 0.2 });
      for (let j = 0; j < 12; j += 1) sensors.push([x, 130 + j * 20]);
      sensors.push([x, 50]);
    }
    const n = amount(record, ev.energy);
    const nearLine = ([ax, ay], [bx, by]) => ([x, y]) => {
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
    };
    let lit = () => false;
    if (ev.drawing === 'ice-track') {
      p.line(40, 340, 320, 250, { 'stroke-dasharray': '4 8', 'stroke-opacity': 0.5 });
      p.text(30, 366, 'neutrino');
      p.line(320, 250, 630, 150, { 'stroke-width': 3, class: 'fs-track' });
      p.circle(320, 250, 6);
      lit = (s) => nearLine([320, 250], [630, 150])(s) < 8 + n * 7;
    } else if (ev.drawing === 'down-track') {
      p.line(230, 6, 420, 372, { 'stroke-width': 3, class: 'fs-track' });
      lit = (s) => nearLine([230, 6], [420, 372])(s) < 8 + n * 7;
    } else if (ev.drawing === 'cascade') {
      p.line(40, 370, 320, 225, { 'stroke-dasharray': '4 8', 'stroke-opacity': 0.5 });
      p.text(30, 366, 'neutrino');
      lit = ([x, y]) => y > 60 && Math.hypot(x - 320, y - 225) < 24 + n * 24;
    }
    for (const s of sensors) {
      const on = lit(s);
      p.circle(s[0], s[1], on ? 4.5 + roll() * 2 : 1.6, on ? { class: 'fs-hit' } : { 'fill-opacity': 0.4 });
    }
  },
};

/** The picture of one `respond` result, or the empty detector when nothing is fired. */
export function signalsSvg(record, ev, { theme, width = WIDTH } = {}) {
  // The words stay readable when the picture is shrunk onto a phone.
  const p = pen(theme, Math.round(Math.min(Math.max(11 * (WIDTH / width), 13), 19)));
  const seed = ev ? 7 + record.particles.findIndex((q) => q.id === ev.id) * 101 + amount(record, ev.energy) : 1;
  const shown = ev ?? { drawing: 'empty', energy: record.energy.start };
  PICTURES[record.picture](p, record, shown, dice(seed));
  const height = Math.round((width * HEIGHT) / WIDTH);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${width}" height="${height}" data-picture="${record.picture}" data-drawing="${shown.drawing}">`
    + `<rect width="${WIDTH}" height="${HEIGHT}" fill="${p.c.background}"/>${p.out.join('')}</svg>`;
  return { svg, width, height };
}
