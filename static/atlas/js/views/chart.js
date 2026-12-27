// chart.js — the small chart toolkit the Atlas views share: SVG axes on a linear or
// a log scale with proper tick labels (10⁻⁸, not 1e-8), labelled points that open
// their record, a legend, and an accessible data table built from the same rows.
//
//   const chart = createChart(container, {
//     id, title, description,                     the SVG's accessible name and description
//     x: { kind: 'linear', domain: [1000, 7000], label: 'Depth (m.w.e.)' },
//     y: { kind: 'log',    domain: [1e-10, 1e-6],  label: 'Muon flux (cm⁻² s⁻¹)' },
//     points: [{ id, x, y, yErr: [lo, hi]?, label, shape, tone, hollow, ring, group, href, aria, tip: [lines], priority }],
//     lines: [{ tone, ids: [pointId, ...] }],      thin lines joining points in order (a machine's track)
//     legend: [{ title?, items: [{ shape, tone, hollow, text }] }],
//     onOpen(point),                              a click, Enter or a click on the label
//   });
// Further fields, all optional; a spec without them draws as it always did.
//
//   point.xErr: [lo, hi]                          a horizontal bar
//   point.yErrInner: [lo, hi]                     inner ticks (the statistical part of the bar)
//   point.arrow: 'up' | 'down'                    a limit: a 22 px arrow from the mark, in place of the y bar
//   point.shape: 'triangle-down' | 'pentagon' | 'hexagon' | 'star' | 'star4' | 'none'    'none' is a bar with no mark (y may then be left out)
//   point.role: 'button'                          with no href; Space then works like Enter
//   point.dash: '8 4'                             with shape 'none': the bar's dashes, to tell its series by
//   y.short: 'Cross section (cm²)'                said instead of y.label where that does not fit the height
//   bands:  [{ id, y: [lo, hi], x?: [lo, hi], line?, hatched?, label, tone, aria, tip }]
//           behind the marks, labelled at the right end; hatched (a prediction) unless hatched is false (an average);
//           `line` is the y of a centre line
//   curves: [{ id, segments: [[[x, y], ...], ...], excluded: 'above'|'below'|'right'|'inside'|null, dash, tone, label, aria, tip }]
//   bounds: [{ id, x, y, excluded, tone, label, hollow, replaced, aria, tip }]  (`replaced`: its line is faint)
//             x, y: a number, or [lo, hi] with null for
//           "to the edge of the plot"; two numbers draw a diamond, else a line with ticks on the excluded side
//   roving: true                                  one Tab stop: Left/Right by x, Up/Down by series, Home/End
//   oneTabStop: true                              the same keys, without the physics plots' label rules
//   compactLabel(point) -> bool                   narrow (a phone): only these points are named
//   tapCard: true                                 narrow: a first tap names the mark under the chart, with a
//                                                 link to open it (the keyboard's Enter opens at once)
//   xMarkerAbove: true                            the year marker's text stands above the plot, not in it
//   showLabels: false                             no text beside marks (bands keep their label)
//   point.small                                   a smaller mark (one channel of a measurement)
//   point.core, point.unbarred                    a dot inside the mark; a dotted ring round it (no bar is drawn)
//   point.wideCap                                 a second cap at each end of the y bar
//   bands[].back                                  hatched the other way
//   point.replaced                                drawn faint (a star is hollow already)
//   curves[].replaced                             drawn faint, as `bounds[].replaced`
//   omitCrowdedLabels                             also leaves out a band's name that would cover a mark
//
// A series is `series` on a mark, else its `group`, else its shape and tone, in the order of first appearance.
// A bar, band or line that runs past an axis stops there with an open chevron.
// Legend items also take { arrow: 'up'|'down' }, { band: 'hatched'|'plain' }, { shaded: true } and { line: true, dash }.
//
//   chart.setSelected(id)                         marks one mark as the chosen one (null: none)
//   chart.setFaded(ids, note)     points drawn faint (and said so to a screen reader); a line fades with the point it
//                                 ends at, a label with its group (the points sharing `group`) once all of them fade
//   chart.destroy()
//
//   dataTable({ caption, columns, rows })         the same rows as an HTML table
//
// What is here and not in a view: the scales and their ticks (pure, so a unit check
// can run them under Node), label placement that keeps labels off each other and off
// the markers, and the rules every chart follows (a title and description on the SVG,
// a focus ring, a tooltip that never carries anything the table does not, no
// animation). A view supplies rows and words; the colours are the tokens in views.css
// (`tone` names one: it becomes the class `ch-tone-<tone>`).

const SVG_NS = 'http://www.w3.org/2000/svg';

// ---------------------------------------------------------------- small DOM helpers
export function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (value !== null && value !== undefined && value !== false) el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) {
    if (child == null || child === false) continue;
    el.appendChild((typeof child === 'string' || typeof child === 'number') ? document.createTextNode(String(child)) : child);
  }
  return el;
}

export function s(tag, attrs = {}, children = []) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (key === 'class') el.setAttribute('class', value);
    else if (key === 'text') el.textContent = value;
    else if (value !== null && value !== undefined && value !== false) el.setAttribute(key, String(value));
  }
  for (const child of [].concat(children)) {
    if (child == null || child === false) continue;
    el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
}

const f1 = (value) => (Math.round(value * 10) / 10).toString();

// ------------------------------------------------------------------- subscripts
// Greek letters have no subscript forms in Unicode, so sin²2θμe, |Uμ4|² and aμ would read as
// products. These runs are set as real subscripts.
const SUBSCRIPTED = /((?<=θ)μe|(?<=U)μ4|(?<=\ba)μ)/;

/** `text` cut into plain runs (even places) and subscript runs (odd places). */
export const subscriptParts = (text) => String(text).split(SUBSCRIPTED);

/** `text` as children for `h()`, with its subscripts as <sub>. */
export const rich = (text) => subscriptParts(text).map((part, i) => (i % 2 ? h('sub', { text: part }) : part)).filter((part) => part !== '');

/** The same inside an SVG <text>: tspans moved down and back (baseline-shift is not in every browser). */
function richSvg(node, text) {
  const parts = subscriptParts(text);
  if (parts.length === 1) { node.textContent = text; return node; }
  node.textContent = '';
  let down = 0;
  parts.forEach((part, i) => {
    if (!part) return;
    const at = i % 2 ? 3 : 0;
    node.appendChild(s('tspan', { dy: at - down, 'font-size': i % 2 ? '80%' : null, text: part }));
    down = at;
  });
  return node;
}

/** An axis title: a text node as before, or tspans where it has a subscript. */
const axisTitle = (attrs, text) => (subscriptParts(text).length > 1 ? richSvg(s('text', attrs), text) : s('text', attrs, text));

// -------------------------------------------------------------------- the projector
/** How much larger a figure is drawn in Projector mode on a wide screen: its layout is made for a
 * stage that many times narrower and then enlarged, so its text is about 20 px and its labels are
 * placed for that size. 1 everywhere else. */
export function figureScale() {
  return document.documentElement?.getAttribute('data-theme') === 'projector' && window.innerWidth >= 1200 ? 1.7 : 1;
}

/** Enlarge a drawn SVG (which has a viewBox) by `by`. */
export function enlarge(svg, by) {
  if (by === 1 || !svg) return svg;
  for (const side of ['width', 'height']) svg.setAttribute(side, Number(svg.getAttribute(side)) * by);
  return svg;
}

// ------------------------------------------------------------------------ numbers
const SUPERSCRIPTS = {
  0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹',
  '-': '⁻', '+': '⁺',
};

/** An integer as superscript characters: -8 -> "⁻⁸". */
export function superscript(value) {
  return String(value).replace(/[0-9+-]/g, (c) => SUPERSCRIPTS[c]);
}

/** 10 to an integer power as it is printed on a log axis: -8 -> "10⁻⁸", 1 -> "10", 0 -> "1". */
export function powerOfTen(exponent) {
  if (exponent === 0) return '1';
  if (exponent === 1) return '10';
  return `10${superscript(exponent)}`;
}

/** A number with thousands separators and no trailing zeros, for a linear axis. */
export function formatNumber(value) {
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: 6 });
}

/** The decades of a log axis: `{ major: [{ value, exponent, label }], minor: [value] }`. Major ticks
 * sit on every power of ten inside [lo, hi]; minor ones on 2..9 times a power of ten. */
export function logTicks(lo, hi) {
  if (!(lo > 0) || !(hi > lo)) throw new RangeError('a log axis needs 0 < lo < hi');
  const eFirst = Math.ceil(Math.log10(lo) - 1e-9);
  const eLast = Math.floor(Math.log10(hi) + 1e-9);
  const major = [];
  for (let e = eFirst; e <= eLast; e += 1) major.push({ value: Number(`1e${e}`), exponent: e, label: powerOfTen(e) });
  const minor = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e += 1) {
    for (let m = 2; m <= 9; m += 1) {
      const value = Number(`${m}e${e}`);
      if (value > lo && value < hi) minor.push(value);
    }
  }
  return { major, minor };
}

/** Round-number ticks for a linear axis: a step of 1, 2, 2.5 or 5 times a power of ten, about `target` of them. */
export function linearTicks(lo, hi, target = 6) {
  if (!(hi > lo)) throw new RangeError('a linear axis needs lo < hi');
  const raw = (hi - lo) / Math.max(1, target);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((candidate) => candidate >= raw * 0.999) || 10 * magnitude;
  const ticks = [];
  const first = Math.ceil(lo / step - 1e-9);
  for (let i = first; i * step <= hi + step * 1e-9; i += 1) ticks.push(Number((i * step).toPrecision(12)));
  return { ticks, step };
}

/** A scale: `scale(value)` is the pixel, `scale.invert(pixel)` the value. */
export function createScale({ kind = 'linear', domain, range }) {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const log = kind === 'log';
  if (log && !(d0 > 0 && d1 > 0)) throw new RangeError('a log scale needs a positive domain');
  const t = log ? Math.log10 : (v) => v;
  const u = log ? (v) => 10 ** v : (v) => v;
  const scale = (value) => r0 + ((t(value) - t(d0)) / (t(d1) - t(d0))) * (r1 - r0);
  scale.invert = (pixel) => u(t(d0) + ((pixel - r0) / (r1 - r0)) * (t(d1) - t(d0)));
  scale.kind = kind;
  scale.domain = domain;
  scale.range = range;
  return scale;
}

// ---------------------------------------------------------------- label placement
function overlapArea(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const hgt = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && hgt > 0 ? w * hgt : 0;
}

function rectCircleOverlap(rect, circle) {
  const nx = Math.max(rect.x, Math.min(circle.x, rect.x + rect.w));
  const ny = Math.max(rect.y, Math.min(circle.y, rect.y + rect.h));
  const d = Math.hypot(circle.x - nx, circle.y - ny);
  return d < circle.r ? (circle.r - d) * 12 : 0;
}

/**
 * Where each point's label goes. `items`: `{ id, x, y, r, w, h, priority }` (the marker's centre and
 * radius, the label's size; higher priority is placed first and kept when room runs out), `bounds`:
 * `{ x0, y0, x1, y1 }`, the area labels may use (an item may ask for its label on the left: `side: 'left'`),
 * `options.segments`: lines `{ x1, y1, x2, y2 }` a label should stay off, `options.flat`: level lines `{ id, x1, x2, y }`
 * that are results too, past whose ends another's name should not stand, `options.omit`: drop a label that cannot be placed
 * clear of the others instead of crowding it, `options.leaderMinPriority`: drop a label that would need
 * a leader line unless its priority is at least this, `options.marks`: every mark `{ id, x, y }`; a label
 * set nearer to one of them than to its own, where it would seem to name that one, is moved or (with
 * `omit`) dropped. Returns `Map(id -> { x, y, w, h, leader })`, where
 * (x, y) is the label's top-left corner and `leader` says it sits away from its marker and wants a
 * line back to it.
 *
 * Markers that lie on top of one another (three halls with the same depth and a flux within a few
 * per cent) are labelled as a stack, in the order the markers sit, so the order of the labels still
 * says which marker is which.
 */
export function placeLabels(items, bounds, options = {}) {
  const gap = 4;
  const placed = new Map();
  const taken = (options.obstacles || []).slice(); // labels already set down
  const circles = items.map((it) => ({ x: it.x, y: it.y, r: it.r }));
  // With `clearLeaders` a leader line is kept from running through a name, and names keep off it.
  const lines = (options.segments || []).slice();
  const leaders = []; // those already drawn: a new one does not cross them
  const turn = (ax, ay, bx, by, cx, cy) => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
  const crosses = (a, b) => turn(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1) * turn(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2) < 0
    && turn(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1) * turn(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2) < 0;
  const leaderTo = (it, rect) => ({
    x1: it.x, y1: it.y, x2: Math.max(rect.x, Math.min(it.x, rect.x + rect.w)), y2: Math.max(rect.y, Math.min(it.y, rect.y + rect.h)),
  });
  // One that starts inside a band counts by how much of it runs there.
  const through = (line) => taken.reduce((sum, r) => {
    let hits = 0;
    let starts = false;
    for (let i = 0; i <= 24; i += 1) {
      const px = line.x1 + ((line.x2 - line.x1) * i) / 24;
      const py = line.y1 + ((line.y2 - line.y1) * i) / 24;
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) { hits += 1; starts = starts || i === 0; }
    }
    return sum + (r.band && starts ? hits / 25 : Math.min(1, hits));
  }, 0);
  // Nor may it run over another mark, where it would seem to name that one.
  const over = (line, self) => (options.marks?.length ? options.marks.map((m) => ({ ...m, r: self.r })) : items).filter((o) => {
    const dx = line.x2 - line.x1;
    const dy = line.y2 - line.y1;
    const at = Math.max(0, Math.min(1, ((o.x - line.x1) * dx + (o.y - line.y1) * dy) / (dx * dx + dy * dy || 1)));
    return o !== self && o.id !== self.id && Math.hypot(o.x - line.x1 - at * dx, o.y - line.y1 - at * dy) < o.r;
  }).length;
  // A leader that runs up or down its own mark's error bar (`bar`: its top and bottom in
  // pixels) cannot be seen. A name centred over or under the bar still reads as that mark's; one
  // off to a side then seems to belong to whatever it stands beside.
  const hiddenLeader = (rect, it) => {
    if (!it.bar || Math.abs(rect.x + rect.w / 2 - it.x) <= rect.w / 4) return false;
    const line = leaderTo(it, rect);
    return Math.abs(line.x2 - line.x1) < 8 && (line.y2 < line.y1 ? it.bar[0] < it.y : it.bar[1] > it.y);
  };
  // Set down beside another mark a name reads as that mark's, whatever its leader says.
  const misread = (rect, it, leader) => {
    const own = near(it, rect);
    return (options.marks || []).some((mark) => mark.id !== it.id
      && Math.hypot(mark.x - it.x, mark.y - it.y) > it.r * 1.1        // a stack is told apart by its order
      && near(mark, rect) < (leader ? Math.max(it.r + 7, it.priority >= 30 ? 0 : own - 0.5) : own - 0.5));
  };
  const inside = (rect) => rect.x >= bounds.x0 && rect.y >= bounds.y0 && rect.x + rect.w <= bounds.x1 && rect.y + rect.h <= bounds.y1;

  const cost = (rect, self) => {
    let total = 0;
    if (!inside(rect)) total += 1e5;
    for (const other of taken) total += overlapArea(rect, other) * 40;
    // A label stays off the thin lines of the tracks too (about two pixels of cost for each pixel of line it covers).
    for (const seg of lines) {
      const length = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1);
      const steps = Math.max(1, Math.ceil(length / 3));
      for (let i = 0; i <= steps; i += 1) {
        const px = seg.x1 + ((seg.x2 - seg.x1) * i) / steps;
        const py = seg.y1 + ((seg.y2 - seg.y1) * i) / steps;
        if (px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h) total += 6 * (seg.weight || 1);
      }
    }
    circles.forEach((circle, i) => { if (items[i] !== self) total += rectCircleOverlap(rect, circle) * 6; });
    // Just past the end of another result's flat line (`flat`), on its row, a name reads as that line's.
    for (const line of options.flat || []) {
      const past = Math.max(rect.x - line.x2, line.x1 - rect.x - rect.w);
      if (line.id !== self.id && line.x2 - line.x1 > rect.w / 2 && Math.abs(rect.y + rect.h / 2 - line.y) < rect.h && past >= 0 && past < 3 * rect.h) total += 400;
    }
    // The label's own marker too: a label never covers the mark it names.
    total += rectCircleOverlap(rect, { x: self.x, y: self.y, r: self.r + 1 }) * 6;
    return total;
  };

  const near = (it, rect) => {
    const cx = Math.max(rect.x, Math.min(it.x, rect.x + rect.w));
    const cy = Math.max(rect.y, Math.min(it.y, rect.y + rect.h));
    return Math.hypot(it.x - cx, it.y - cy);
  };

  const candidates = (it) => {
    const { x, y, r, w, h: hgt } = it;
    const near0 = r + gap;
    const list = [
      { x: x + near0, y: y - hgt / 2, leader: false },
      { x: x - near0 - w, y: y - hgt / 2, leader: false },
      { x: x - w / 2, y: y - r - gap - hgt, leader: false },
      { x: x - w / 2, y: y + r + gap, leader: false },
      { x: x + near0 * 0.8, y: y - r - hgt, leader: false },
      { x: x + near0 * 0.8, y: y + r * 0.6, leader: false },
      { x: x - near0 * 0.8 - w, y: y - r - hgt, leader: false },
      { x: x - near0 * 0.8 - w, y: y + r * 0.6, leader: false },
    ];
    // A mark a file makes a landmark may look further for a clear place for its name.
    for (const distance of it.priority >= 30 ? [18, 30, 46, 66, 90, 125, 165] : [18, 30, 46, 66, 90]) {
      for (let k = 0; k < 12; k += 1) {
        const angle = (k * Math.PI) / 6;
        const cx = x + Math.cos(angle) * (distance + w / 2 * Math.abs(Math.cos(angle)));
        const cy = y + Math.sin(angle) * distance;
        list.push({ x: cx - w / 2, y: cy - hgt / 2, leader: true });
      }
    }
    // A landmark near the right edge may also stand straight above or below, ending at the edge.
    if (it.priority >= 30) {
      for (const d of [40, 65, 95, 135]) {
        for (const at of [y - d - hgt, y + d]) list.push({ x: Math.min(bounds.x1 - w, x - w / 2), y: at, leader: true });
      }
    }
    // A marker that is the start of a line (a machine's track runs to the right) prefers its label on the left.
    if (it.side === 'left') {
      [list[0], list[1]] = [list[1], list[0]];
      [list[4], list[6]] = [list[6], list[4]];
      [list[5], list[7]] = [list[7], list[5]];
    }
    return list.map((c) => ({ ...c, w, h: hgt }));
  };

  // Markers within a few pixels of one another are one cluster.
  const clusters = [];
  const seen = new Set();
  for (const it of items) {
    if (seen.has(it.id)) continue;
    const group = items.filter((o) => !seen.has(o.id) && Math.hypot(o.x - it.x, o.y - it.y) <= Math.max(it.r, o.r) * 1.1);
    group.forEach((o) => seen.add(o.id));
    clusters.push(group);
  }

  const order = clusters
    .map((group) => ({ group, priority: Math.max(...group.map((it) => it.priority || 0)), crowd: group.length }))
    .sort((a, b) => (b.priority - a.priority) || (b.crowd - a.crowd) || (a.group[0].y - b.group[0].y));

  for (const { group } of order) {
    if (group.length === 1) {
      const it = group[0];
      let best = null;
      for (const candidate of candidates(it)) {
        const rect = { x: candidate.x, y: candidate.y, w: candidate.w, h: candidate.h };
        let c = cost(rect, it) + (candidate.leader ? 30 + near(it, rect) : 0);
        if (options.clearLeaders && candidate.leader) {
          const line = leaderTo(it, rect);
          c += 300 * through(line) + 900 * over(line, it) + 1000 * leaders.filter((other) => crosses(line, other)).length;
        }
        if (candidate.leader && hiddenLeader(rect, it)) c += 600;
        if (misread(rect, it, candidate.leader)) c += 1000;
        if (!best || c < best.c) best = { c, rect, leader: candidate.leader };
        if (c === 0) break;
      }
      if (options.omit && best.c >= 1000) continue;
      // With crowded labels omitted, a label that would still lie over another one is
      // dropped too (its marker stays, and the table and tooltip keep its name).
      if (options.omit && taken.some((other) => overlapArea(best.rect, other) > 4)) continue;
      // A label that has to stand away from its marker is kept only for a marker important enough to need one.
      if (best.leader && (it.priority || 0) < (options.leaderMinPriority || 0)) continue;
      taken.push(best.rect);
      if (options.clearLeaders && best.leader) { lines.push(leaderTo(it, best.rect)); leaders.push(leaderTo(it, best.rect)); }
      placed.set(it.id, { ...best.rect, leader: best.leader });
      continue;
    }
    // A stack: the labels in the order of the markers (top to bottom), to one side of the cluster.
    const stack = group.slice().sort((a, b) => a.y - b.y);
    const cx = stack.reduce((sum, it) => sum + it.x, 0) / stack.length;
    const cy = stack.reduce((sum, it) => sum + it.y, 0) / stack.length;
    const rowH = Math.max(...stack.map((it) => it.h)) + 2;
    const reach = Math.max(...stack.map((it) => it.r)) + 14;
    let best = null;
    for (const side of [1, -1]) {
      for (const dy of [0, -rowH, rowH, -2 * rowH, 2 * rowH]) {
        const rects = stack.map((it, i) => ({
          x: side === 1 ? cx + reach : cx - reach - it.w,
          y: cy + dy - (stack.length * rowH) / 2 + i * rowH,
          w: it.w, h: it.h,
        }));
        let c = 0;
        rects.forEach((rect, i) => { c += cost(rect, stack[i]); });
        if (!best || c < best.c) best = { c, rects, side };
        if (c === 0) break;
      }
      if (best && best.c === 0) break;
    }
    stack.forEach((it, i) => {
      // The same rule for a stacked label: with crowded labels omitted, one that would lie over another is dropped.
      if (options.omit && taken.some((other) => overlapArea(best.rects[i], other) > 4)) return;
      taken.push(best.rects[i]);
      if (options.clearLeaders) lines.push(leaderTo(it, best.rects[i]));
      placed.set(it.id, { ...best.rects[i], leader: true });
    });
  }
  return placed;
}

// ------------------------------------------------------------------- marker shapes
/** The SVG element of one marker, centred on (0, 0). */
export function markerShape(shape, r) {
  switch (shape) {
    case 'square': return s('rect', { x: -r * 0.9, y: -r * 0.9, width: r * 1.8, height: r * 1.8, rx: 1 });
    case 'diamond': return s('path', { d: `M0 ${-r * 1.25}L${r * 1.25} 0L0 ${r * 1.25}L${-r * 1.25} 0Z` });
    case 'triangle': return s('path', { d: `M0 ${-r * 1.2}L${r * 1.15} ${r * 0.85}L${-r * 1.15} ${r * 0.85}Z` });
    case 'triangle-down': return s('path', { d: `M0 ${r * 1.2}L${r * 1.15} ${-r * 0.85}L${-r * 1.15} ${-r * 0.85}Z` });
    case 'pentagon': return s('path', { d: polygon(5, () => r * 1.18) });
    case 'star': return s('path', { d: polygon(10, (i) => r * (i % 2 ? 0.66 : 1.5)) });
    case 'star4': return s('path', { d: polygon(8, (i) => r * (i % 2 ? 0.55 : 1.6)) });
    case 'hexagon': return s('path', { d: polygon(6, () => r * 1.15) });
    default: return s('circle', { r });
  }
}

/** A closed path of `n` corners around (0, 0), the first one straight up. */
function polygon(n, radius) {
  const corners = Array.from({ length: n }, (_, i) => {
    const angle = (2 * Math.PI * i) / n - Math.PI / 2;
    return `${f1(Math.cos(angle) * radius(i))} ${f1(Math.sin(angle) * radius(i))}`;
  });
  return `M${corners.join('L')}Z`;
}

/** The arrow of a limit, from (0, 0): `dir` -1 up, 1 down. */
const arrowPath = (dir, from, to) => `M0 ${from * dir}V${to * dir}M-4 ${(to - 5) * dir}L0 ${to * dir}L4 ${(to - 5) * dir}`;

/** 45 degree hatching of a rectangle, as line segments (a pattern would not reach the exported picture). */
function hatchPath(x0, y0, x1, y1, step = 8, back = false) {
  const way = back ? -1 : 1; // the second prediction of a panel is hatched the other way
  if (back) [x0, x1] = [-x1, -x0];
  let d = '';
  for (let c = x0 + y0 + step; c < x1 + y1; c += step) {
    const from = Math.max(x0, c - y1);
    const to = Math.min(x1, c - y0);
    if (to > from) d += `M${f1(way * from)} ${f1(c - from)}L${f1(way * to)} ${f1(c - to)}`;
  }
  return d;
}

/** An open chevron at (x, y) pointing the way a bar leaves the plot. */
function chevron(x, y, way) {
  const [dx, dy] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[way];
  return `M${f1(x - dx * 5 - dy * 5)} ${f1(y - dy * 5 - dx * 5)}L${f1(x)} ${f1(y)}L${f1(x - dx * 5 + dy * 5)} ${f1(y - dy * 5 + dx * 5)}`;
}

const PAST_EDGE = 'The bar continues past the edge.';

/** The pixel of a value, kept finite: zero or less on a log axis lies far below the axis, not nowhere. */
function pixel(scale, value) {
  const [r0, r1] = scale.range;
  if (scale.kind === 'log' && !(value > 0)) return r0 - Math.sign(r1 - r0) * 1e5;
  return Math.max(-1e5, Math.min(1e5, scale(value)));
}

/** A pixel held inside [lo, hi], and which side it came from: -1, 0 or 1. */
function clip(value, lo, hi) {
  if (value < lo - 0.5) return { at: lo, out: -1 };
  if (value > hi + 0.5) return { at: hi, out: 1 };
  return { at: value, out: 0 };
}

/** A bar from value pixel `a` to `b` along y (`vertical`) or x, at `across`: capped, or a chevron where it leaves. */
function barPath(a, b, across, [lo, hi], vertical, double = false) {
  const ends = [clip(a, lo, hi), clip(b, lo, hi)];
  const [p, q] = ends;
  let d = vertical ? `M${f1(across)} ${f1(p.at)}V${f1(q.at)}` : `M${f1(p.at)} ${f1(across)}H${f1(q.at)}`;
  for (const end of ends) {
    if (vertical) d += end.out ? chevron(across, end.at, end.out < 0 ? 'up' : 'down') : `M${f1(across - 4)} ${f1(end.at)}h8`;
    else d += end.out ? chevron(end.at, across, end.out < 0 ? 'left' : 'right') : `M${f1(end.at)} ${f1(across - 4)}v8`;
    // A second cap just inside the first marks a wider range (a 90% one among 68% errors).
    if (vertical && double && !end.out) d += `M${f1(across - 4)} ${f1(end.at + (end.at === Math.min(p.at, q.at) ? 3 : -3))}h8`;
  }
  return { d, past: !!(p.out || q.out) };
}

const wideSwatch = (item) => !!(item.line || item.band || item.shaded);

function legendSwatch(item) {
  const { shape, tone, hollow, ring, line, dash, arrow, band, shaded, small, faint, core, unbarred, bar, single } = item;
  const wide = wideSwatch(item);
  const svg = s('svg', { class: 'ch-swatch', width: wide ? 34 : 22, height: 22, viewBox: wide ? '-17 -11 34 22' : '-11 -11 22 22', 'aria-hidden': 'true', focusable: 'false' });
  const toned = `ch-tone-${tone || 'plain'}`;
  if (band || shaded) {
    svg.appendChild(s('rect', { class: `${band ? `ch-band-area${band === 'plain' ? ' is-plain' : ''}` : 'ch-curve-fill'} ${toned}`, x: -15, y: -7, width: 30, height: 14 }));
    if (band === 'hatched' || band === 'back') svg.appendChild(s('path', { class: `ch-hatch ${toned}`, d: hatchPath(-15, -7, 15, 7, 7, band === 'back') }));
    if (shaded) svg.appendChild(s('line', { class: `ch-curve-line ${toned}`, x1: -15, x2: 15, y1: -7, y2: -7 }));
    return svg;
  }
  if (line) svg.appendChild(s('line', { class: `ch-track ${toned}${faint ? ' is-replaced' : ''}`, x1: -15, x2: 15, y1: 0, y2: 0, 'stroke-dasharray': dash }));
  if (ring) svg.appendChild(s('circle', { class: `ch-ring ${toned}`, r: 9 }));
  if (bar) { // a way of drawing an error bar: 'double' caps, 'inner' ticks, 'past' the edge
    const ends = { double: 'M-4 -9h8M-4 -6h8M-4 9h8M-4 6h8', inner: 'M-4 -9h8M-4 9h8', past: `${chevron(0, -10, 'up')}M-4 9h8` }[bar];
    svg.appendChild(s('path', { class: 'ch-errbar', d: `M0 ${bar === 'past' ? -10 : -9}V9${ends}` }));
    if (bar === 'inner') svg.appendChild(s('path', { class: 'ch-errbar ch-errbar-inner', d: 'M-4 -4h8M-4 4h8' }));
    return svg;
  }
  if (single) {
    const mark = markerShape(shape || 'circle', 4.5);
    mark.setAttribute('class', `ch-mark ${toned}`);
    mark.setAttribute('transform', 'translate(-4 0)');
    svg.append(s('path', { class: `ch-bound-line ${toned}`, d: 'M-4 0H10M5 -4L10 0L5 4' }), mark);
    return svg;
  }
  if (unbarred) svg.appendChild(s('circle', { class: 'ch-nobar', r: 9 }));
  if (arrow) {
    const dir = arrow === 'up' ? -1 : 1;
    const mark = markerShape(shape || 'circle', 4);
    mark.setAttribute('class', `ch-mark ${toned}${hollow ? ' is-hollow' : ''}`);
    mark.setAttribute('transform', `translate(0 ${-5 * dir})`);
    svg.append(s('path', { class: `ch-arrow ${toned}`, d: arrowPath(dir, -5, 10) }), mark);
    return svg;
  }
  if (!line || shape) {
    const mark = markerShape(shape || 'circle', small ? 3.6 : 5.5);
    mark.setAttribute('class', `ch-mark ch-tone-${tone || 'plain'}${hollow ? ' is-hollow' : ''}`);
    svg.appendChild(mark);
  }
  if (core) svg.appendChild(s('circle', { class: 'ch-core', r: 2.2 }));
  return svg;
}

/** The legend: groups of (swatch, words), as HTML so they wrap on a phone. */
export function buildLegend(groups) {
  return h('div', { class: 'ch-legend' }, groups.map((group) => h('div', { class: 'ch-legend-group' }, [
    group.title ? h('p', { class: 'ch-legend-title' }, group.title) : null,
    h('ul', { class: 'ch-legend-list' }, group.items.map((item) => h('li', { class: 'ch-legend-item' }, [
      legendSwatch(item),
      h('span', {}, item.text),
    ]))),
  ])));
}

/** The legend as an SVG, for the exported picture: the same swatches and words, in rows that
 * wrap at `width`. The caller puts it in the document (off screen) so its style resolves. */
export function legendFigure(groups, width) {
  const measure = document.createElement('canvas').getContext('2d');
  measure.font = `13px ${window.getComputedStyle(document.body).fontFamily}`;
  const svg = s('svg', { class: 'ch-legend-fig', width, role: 'img', 'aria-hidden': 'true', focusable: 'false' });
  const ROW = 26;
  let y = 4;
  for (const group of groups) {
    if (group.title) {
      svg.append(s('text', { class: 'ch-legend-fig-title', x: 6, y: y + 12 }, group.title.toUpperCase()));
      y += 20;
    }
    let x = 6;
    for (const item of group.items) {
      const swatchWidth = wideSwatch(item) ? 34 : 22;
      const textWidth = measure.measureText(item.text).width;
      if (x > 6 && x + swatchWidth + 6 + textWidth > width - 6) {
        x = 6;
        y += ROW;
      }
      const mark = s('g', { transform: `translate(${x + swatchWidth / 2} ${y + 11})` });
      for (const child of [...legendSwatch(item).childNodes]) mark.append(child);
      svg.append(mark, s('text', { class: 'ch-legend-fig-text', x: x + swatchWidth + 6, y: y + 15.5 }, item.text));
      x += swatchWidth + 6 + textWidth + 22;
    }
    y += ROW + 4;
  }
  svg.setAttribute('height', String(y));
  svg.setAttribute('viewBox', `0 0 ${width} ${y}`);
  return svg;
}

// ------------------------------------------------------------------------ the chart
let chartCounter = 0;

/** Estimated width of a label before it is measured (about 0.58 em a character). */
const estimateWidth = (text, size) => text.length * size * 0.58;

export function createChart(container, spec) {
  const uid = `ch${++chartCounter}`;
  const figure = h('figure', { class: 'ch-figure' });
  const stage = h('div', { class: 'ch-stage' });
  const tip = h('div', { class: 'ch-tip', role: 'presentation' });
  tip.hidden = true;
  stage.appendChild(tip);
  const picked = spec.tapCard ? h('div', { class: 'ch-picked', role: 'status' }) : null;
  figure.append(...[stage, picked, buildLegend(spec.legend || [])].filter(Boolean));
  container.appendChild(figure);

  let width = 0;
  let svg = null;
  let fade = { ids: new Set(), note: '' };
  let highlights = new Map();
  let parts = new Map(); // id -> { link, label, leader, point }
  let tracks = new Map(); // id of the point a line ends at -> the line
  let groups = new Map(); // group -> ids of its points
  let geometry = null; // { xs, plot } of the last drawing, for the year marker
  let xMarker = null; // { value, text }
  let markerLayer = null;
  let destroyed = false;
  let frame = 0;
  let zoom = 1; // figureScale() at the last drawing
  let current = null; // roving: the mark that holds the one Tab stop
  let selected = null;

  const oneStop = !!(spec.roving || spec.oneTabStop);

  function hideTip() {
    tip.hidden = true;
  }

  function showTip(point, cx, cy) {
    const lines = [].concat(point.tip || []);
    if (parts.get(point.id)?.past) lines.push(PAST_EDGE);
    if (fade.ids.has(point.id) && fade.note) lines.push(fade.note);
    if (!lines.length) return;
    tip.replaceChildren(...lines.map((line, i) => h('span', { class: i === 0 ? 'ch-tip-head' : 'ch-tip-line' }, rich(line))));
    tip.hidden = false;
    const stageWidth = stage.clientWidth;
    const w = tip.offsetWidth;
    const hgt = tip.offsetHeight;
    cx *= zoom;
    cy *= zoom;
    let left = cx + 14;
    if (left + w > stageWidth - 4) left = cx - 14 - w;
    left = Math.max(4, Math.min(left, stageWidth - w - 4));
    let top = cy - hgt - 12;
    if (top < 4) top = cy + 14;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  function activate(point, event) {
    if (event && (event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
    if (event) event.preventDefault();
    const pointer = !event || (event.type === 'click' && event.detail > 0);
    if (picked && pointer && width < 560) { pick(point); return; }
    if (spec.onOpen) spec.onOpen(point);
  }

  /** Narrow: the tapped mark's name and energy (the tip's first two lines), and the way on. */
  function pick(point) {
    hideTip();
    const lines = [].concat(point.tip || []);
    const open = h('a', { class: 'ch-picked-open', href: point.href || '#' }, 'Open record');
    open.addEventListener('click', (event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (spec.onOpen) spec.onOpen(point);
    });
    picked.replaceChildren(h('p', {}, [h('strong', {}, lines[0] || point.label || ''), ...lines.slice(1, 4).map((line) => h('span', {}, line))]), open);
    picked.scrollIntoView({ block: 'nearest' }); // it stands under the chart, often below the screen's edge
  }

  function paintFade() {
    for (const [id, part] of parts) {
      const faded = fade.ids.has(id);
      part.link.classList.toggle('is-faded', faded);
      for (const el of part.bars || []) el.classList.toggle('is-faded', faded);
      // A label belongs to a machine, not to one of its points: it fades when all of them have.
      const group = groups.get(part.point.group || part.point.id) || [id];
      const labelFaded = group.every((member) => fade.ids.has(member));
      if (part.label) part.label.classList.toggle('is-faded', labelFaded);
      if (part.leader) part.leader.classList.toggle('is-faded', labelFaded);
      // A mark given neither `aria` nor `label` (a bound may have no label) is named by its tip, never "undefined".
      const name = part.point.aria || part.point.label || [].concat(part.point.tip || []).join(', ') || (part.extra ? id : undefined);
      const base = `${highlights.has(id) ? `Comparison ${highlights.get(id)}. ` : ''}${name}`;
      part.link.setAttribute('aria-label', faded && fade.note ? `${base}. ${fade.note}` : base);
    }
    for (const [id, line] of tracks) line.classList.toggle('is-faded', fade.ids.has(id));
  }

  function paintSelected() {
    for (const [id, part] of parts) {
      part.link.classList.toggle('is-selected', id === selected);
      if (id === selected) part.link.setAttribute('aria-current', 'true');
      else part.link.removeAttribute('aria-current');
    }
  }

  /** The interactions of one mark, whatever its kind. A long mark's tip follows the pointer. */
  function wire(link, item, cx, cy, extra = false) {
    link.addEventListener('click', (event) => activate(item, event));
    link.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') activate(item, event);
      else if (event.key === ' ' && (oneStop || link.getAttribute('role') === 'button')) { event.preventDefault(); activate(item); }
    });
    link.addEventListener('pointerenter', (event) => {
      if (!extra) { showTip(item, cx, cy); return; }
      const box = stage.getBoundingClientRect();
      showTip(item, (event.clientX - box.left) / zoom, (event.clientY - box.top) / zoom);
    });
    link.addEventListener('pointerleave', hideTip);
    link.addEventListener('focus', () => {
      if (oneStop) setCurrent(item.id);
      // A tap focuses the mark too: its words go in the card below, not over the chart.
      if (!(picked && width < 560 && !link.matches(':focus-visible'))) showTip(item, cx, cy);
    });
    link.addEventListener('blur', hideTip);
  }

  const linkAttrs = (item, kind, role) => ({
    class: kind ? `ch-point ${kind}` : 'ch-point', href: item.href || null, tabindex: oneStop ? -1 : 0,
    role: item.role || role, 'aria-label': item.aria || item.label, 'data-id': item.id,
  });

  function setCurrent(id) {
    if (!parts.has(id)) return;
    if (parts.has(current)) parts.get(current).link.setAttribute('tabindex', '-1');
    current = id;
    parts.get(id).link.setAttribute('tabindex', '0');
  }

  /** One Tab stop: the arrows, Home and End move between the marks. `series` is their order of appearance. */
  function rove(node, series) {
    const entries = () => [...parts.values()].sort((a, b) => (a.cx - b.cx) || (series.indexOf(a.series) - series.indexOf(b.series)) || (a.cy - b.cy));
    const first = entries()[0];
    if (!first) return;
    setCurrent(parts.has(current) ? current : first.point.id);
    node.addEventListener('keydown', (event) => {
      const from = parts.get(current);
      const list = entries();
      const i = list.indexOf(from);
      let to;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'ArrowLeft') to = list[i - 1];
      else if (event.key === 'ArrowRight') to = list[i + 1];
      else if (event.key === 'Home') to = list[0];
      else if (event.key === 'End') to = list[list.length - 1];
      else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        const want = series[series.indexOf(from.series) + (event.key === 'ArrowUp' ? -1 : 1)];
        const far = (e) => Math.hypot(e.cx - from.cx, e.cy - from.cy);
        to = list.filter((e) => e.series === want).sort((a, b) => far(a) - far(b))[0];
      } else return;
      event.preventDefault();
      event.stopPropagation();
      if (to) to.link.focus({ preventScroll: true });
    });
    // Marks that crowd (a phone): a click or tap goes to the nearest one within 24 px, not to the one drawn on top.
    node.addEventListener('click', (event) => {
      if (!event.detail || event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (event.target.closest('.ch-label')) return;
      const box = node.getBoundingClientRect();
      const x = (event.clientX - box.left) / zoom;
      const y = (event.clientY - box.top) / zoom;
      let best = null;
      for (const entry of parts.values()) {
        if (!entry.tap) continue;
        const d = Math.hypot(entry.cx - x, entry.cy - y);
        if (d <= 24 && (!best || d < best.d)) best = { d, entry };
      }
      if (!best || event.target.closest('.ch-point') === best.entry.link) return;
      event.preventDefault();
      event.stopPropagation();
      best.entry.link.focus({ preventScroll: true });
      activate(best.entry.point);
    }, true);
  }

  function paintMarker() {
    if (!markerLayer || !geometry) return;
    markerLayer.replaceChildren();
    if (!xMarker) return;
    const { xs, plot } = geometry;
    const [d0, d1] = spec.x.domain;
    if (xMarker.value < d0 || xMarker.value > d1) return;
    const x = f1(xs(xMarker.value));
    const flip = Number(x) > plot.x1 - 56;
    markerLayer.append(
      s('line', { class: 'ch-xmarker', x1: x, x2: x, y1: plot.y0, y2: plot.y1 }),
      s('text', { class: 'ch-xmarker-label', x: Number(x) + (flip ? -5 : 5), y: spec.xMarkerAbove ? plot.y0 - 8 : plot.y0 + 14, 'text-anchor': flip ? 'end' : 'start' }, xMarker.text),
    );
  }

  function draw() {
    // A physics plot (roving) has its own Projector layout: a wider page and larger type, drawn at
    // size (`projected`, below). Every other chart is laid out narrower and enlarged.
    zoom = spec.roving ? 1 : figureScale();
    const W = width / zoom;
    const compact = W < 560;
    const wide = W >= 1000;
    // In Projector mode a wide chart is read from the back of a room (plots.css sets the same sizes).
    const projected = wide && !!spec.roving && document.documentElement?.getAttribute('data-theme') === 'projector';
    const labelSize = projected ? 19 : (wide ? 15 : 13);
    const tickSize = projected ? 19 : (wide ? 14 : 12);
    const xTicks = spec.x.ticks || (spec.x.kind === 'log' ? logTicks(...spec.x.domain).major.map((t) => t.value) : linearTicks(...spec.x.domain, compact ? 5 : 8).ticks);
    const yLog = spec.y.kind === 'log' ? logTicks(...spec.y.domain) : null;
    const yTicks = yLog ? yLog.major.map((t) => t.value) : (spec.y.ticks || linearTicks(...spec.y.domain, 6).ticks);
    const xText = (v) => (spec.x.tickLabel ? spec.x.tickLabel(v) : formatNumber(v));
    const yText = (v) => {
      if (spec.y.tickLabel) return spec.y.tickLabel(v);
      if (yLog) return powerOfTen(Math.round(Math.log10(v)));
      return formatNumber(v);
    };
    const yLabelWidth = Math.max(...yTicks.map((v) => estimateWidth(yText(v), tickSize)));
    const margin = {
      top: spec.xMarkerAbove ? 28 : 14,
      right: compact ? 14 : 26,
      bottom: compact ? 54 : 60,
      left: Math.ceil(yLabelWidth) + (compact ? 34 : 42),
    };
    const full = spec.height ? spec.height(W) : Math.round(Math.min(compact ? 520 : (projected ? 660 : 600), Math.max(compact ? 380 : 400, W * (compact ? 1.12 : (wide ? 0.46 : 0.55)))));
    // Enlarged, it still fits the screen it is shown on.
    const H = zoom > 1 ? Math.min(full, Math.round((window.innerHeight * 0.8) / zoom)) : full;
    const plot = { x0: margin.left, x1: W - margin.right, y0: margin.top, y1: H - margin.bottom };
    const xs = createScale({ kind: spec.x.kind || 'linear', domain: spec.x.domain, range: [plot.x0, plot.x1] });
    const ys = createScale({ kind: spec.y.kind || 'linear', domain: spec.y.domain, range: [plot.y1, plot.y0] });

    const node = s('svg', {
      class: `ch-svg${compact ? ' is-compact' : ''}${wide ? ' is-wide' : ''}`,
      viewBox: `0 0 ${W} ${H}`, width: W * zoom, height: H * zoom,
      role: 'group', 'aria-labelledby': `${uid}-t`, 'aria-describedby': `${uid}-d`, focusable: 'false',
    });
    node.append(
      s('title', { id: `${uid}-t` }, spec.title),
      s('desc', { id: `${uid}-d` }, typeof spec.description === 'function' ? spec.description() : spec.description),
    );

    // ---- grid and axes
    const grid = s('g', { class: 'ch-grid', 'aria-hidden': 'true' });
    const axes = s('g', { class: 'ch-axes', 'aria-hidden': 'true' });
    if (yLog) {
      for (const v of yLog.minor) grid.appendChild(s('line', { class: 'ch-grid-minor', x1: plot.x0, x2: plot.x1, y1: f1(ys(v)), y2: f1(ys(v)) }));
    }
    for (const v of yTicks) {
      const y = f1(ys(v));
      grid.appendChild(s('line', { class: 'ch-grid-major', x1: plot.x0, x2: plot.x1, y1: y, y2: y }));
      axes.append(
        s('line', { class: 'ch-tick', x1: plot.x0 - 5, x2: plot.x0, y1: y, y2: y }),
        s('text', { class: 'ch-tick-label', x: plot.x0 - 9, y: Number(y) + tickSize * 0.35, 'text-anchor': 'end' }, yText(v)),
      );
    }
    for (const v of xTicks) {
      const x = f1(xs(v));
      grid.appendChild(s('line', { class: 'ch-grid-major', x1: x, x2: x, y1: plot.y0, y2: plot.y1 }));
      axes.append(
        s('line', { class: 'ch-tick', x1: x, x2: x, y1: plot.y1, y2: plot.y1 + 5 }),
        s('text', { class: 'ch-tick-label', x, y: plot.y1 + 8 + tickSize, 'text-anchor': 'middle' }, xText(v)),
      );
    }
    axes.append(
      s('line', { class: 'ch-axis-line', x1: plot.x0, x2: plot.x1, y1: plot.y1, y2: plot.y1 }),
      s('line', { class: 'ch-axis-line', x1: plot.x0, x2: plot.x0, y1: plot.y0, y2: plot.y1 }),
      axisTitle({ class: 'ch-axis-title', x: (plot.x0 + plot.x1) / 2, y: H - 8, 'text-anchor': 'middle' }, spec.x.label),
      axisTitle({ class: 'ch-axis-title', transform: `translate(${projected ? 18 : 14} ${(plot.y0 + plot.y1) / 2}) rotate(-90)`, 'text-anchor': 'middle' }, spec.y.label),
    );
    // A linear y axis that does not start from zero says so at its foot.
    if (!yLog && (Math.min(...spec.y.domain) > 0 || Math.max(...spec.y.domain) < 0)) {
      axes.appendChild(s('path', { class: 'ch-axis-break', d: `M${plot.x0 - 6} ${plot.y1 - 5}l12 -5M${plot.x0 - 6} ${plot.y1 - 10}l12 -5` }));
    }
    node.append(grid, axes);
    markerLayer = s('g', { class: 'ch-xmarker-layer', 'aria-hidden': 'true' });
    node.appendChild(markerLayer);
    geometry = { xs, plot };

    // ---- points
    // The physics plots pack decades of results into a phone's width: smaller marks hide less.
    const markR = compact ? (spec.roving ? 4.5 : 5.5) : (projected ? 8.5 : 6.5);
    const trackLayer = s('g', { class: 'ch-tracks', 'aria-hidden': 'true' });
    const bars = s('g', { class: 'ch-bars', 'aria-hidden': 'true' });
    const leaders = s('g', { class: 'ch-leaders', 'aria-hidden': 'true' });
    const marks = s('g', { class: 'ch-points' });
    const labels = s('g', { class: 'ch-labels', 'aria-hidden': 'true' });
    node.append(trackLayer, bars, leaders, marks, labels);
    const next = new Map();
    const labelNodes = [];
    const inX = [plot.x0, plot.x1];
    const inY = [plot.y0, plot.y1];
    const bandNames = [];
    const bandBoxes = [];
    const seriesOf = (item, shape) => item.series || item.group || `${shape || ''} ${item.tone || ''}`;
    const extras = [...(spec.bands || []), ...(spec.curves || []), ...(spec.bounds || [])];
    if (extras.length) drawExtras();

    function drawExtras() {
      const bandLayer = s('g', { class: 'ch-bands' });
      const lineLayer = s('g', { class: 'ch-curves' });
      node.insertBefore(bandLayer, trackLayer);
      node.insertBefore(lineLayer, trackLayer);
      if ((spec.curves || []).length) {
        node.insertBefore(s('defs', {}, s('clipPath', { id: `${uid}-clip` }, s('rect', { x: plot.x0, y: plot.y0, width: plot.x1 - plot.x0, height: plot.y1 - plot.y0 }))), bandLayer);
      }
      const clipped = `url(#${uid}-clip)`;
      // `null` in a range is the edge of the plot; a number past the axis stops there and says so.
      const range = (pair, scale, [lo, hi]) => {
        const rising = scale.range[1] > scale.range[0];
        const ends = [0, 1].map((i) => (pair[i] === null ? (rising === (i === 0) ? lo : hi) : pixel(scale, pair[i])));
        const [a, b] = ends.sort((p, q) => p - q).map((end) => clip(end, lo, hi));
        return [a, b];
      };
      const finish = (item, layer, kind, shapes, at, { shape, past = false, tap = false } = {}) => {
        const link = s('a', linkAttrs(item, kind, item.href ? 'link' : 'button'), [
          ...shapes,
          s('g', { transform: `translate(${f1(at.x)} ${f1(at.y)})` }, s('circle', { class: 'ch-focus', r: markR + 6 })),
        ]);
        wire(link, item, at.x, at.y, !tap);
        layer.appendChild(link);
        const part = { link, label: null, leader: null, point: item, cx: at.x, cy: at.y, past, tap, extra: true, series: seriesOf(item, shape) };
        next.set(item.id, part);
        return part;
      };

      for (const band of spec.bands || []) {
        const [left, right] = range(band.x || [null, null], xs, inX);
        const [top, bottom] = range(band.y, ys, inY);
        const tone = `ch-tone-${band.tone || 'plain'}`;
        const plain = band.hatched === false;
        const w = right.at - left.at;
        // A prediction stays a visible hatched strip where its uncertainty is thinner than one.
        const least = plain ? 1 : 7;
        const thin = Math.max(0, least - (bottom.at - top.at)) / 2;
        const [high, low] = [top.at - thin, bottom.at + thin];
        const shapes = [s('rect', { class: `ch-band-area${plain ? ' is-plain' : ''} ${tone}`, x: f1(left.at), y: f1(high), width: f1(w), height: f1(Math.max(1, low - high)) })];
        if (!plain) shapes.push(s('path', { class: `ch-hatch ${tone}`, d: hatchPath(left.at, high, right.at, low, 8, !!band.back) }));
        if (band.line != null) {
          const y = pixel(ys, band.line);
          if (!clip(y, ...inY).out) shapes.push(s('line', { class: `ch-band-line ${tone}`, x1: f1(left.at), x2: f1(right.at), y1: f1(y), y2: f1(y) }));
        }
        let gone = '';
        if (top.out) gone += chevron(right.at - 14, plot.y0, 'up');
        if (bottom.out) gone += chevron(right.at - 14, plot.y1, 'down');
        if (left.out) gone += chevron(plot.x0, (top.at + bottom.at) / 2, 'left');
        if (right.out) gone += chevron(plot.x1, (top.at + bottom.at) / 2, 'right');
        if (gone) shapes.push(s('path', { class: 'ch-errbar', d: gone }));
        const part = finish(band, bandLayer, 'ch-band', shapes, { x: right.at - 10, y: (top.at + bottom.at) / 2 }, { shape: 'band', past: !!gone });
        bandBoxes.push({ x: left.at, y: high, w, h: low - high });
        const centre = band.line != null ? pixel(ys, band.line) : (top.at + bottom.at) / 2;
        if (band.label) bandNames.push({ part, centre, top: high, bottom: low, left: left.at, right: right.at });
      }

      for (const curve of spec.curves || []) {
        const tone = `ch-tone-${curve.tone || 'plain'}`;
        const segments = curve.segments.map((segment) => segment.map(([x, y]) => [pixel(xs, x), pixel(ys, y)])).filter((segment) => segment.length);
        const path = (points) => `M${points.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L')}`;
        const shapes = [];
        for (const points of segments) {
          const [fx, fy] = points[0];
          const [lx, ly] = points[points.length - 1];
          const close = {
            above: `L${f1(lx)} ${plot.y0}L${f1(fx)} ${plot.y0}Z`,
            below: `L${f1(lx)} ${plot.y1}L${f1(fx)} ${plot.y1}Z`,
            right: `L${plot.x1} ${f1(ly)}L${plot.x1} ${f1(fy)}Z`,
            inside: 'Z',
          }[curve.excluded];
          if (close) shapes.push(s('path', { class: `ch-curve-fill ${tone}`, d: path(points) + close }));
        }
        const d = segments.map(path).join('');
        const old = curve.replaced ? ' is-replaced' : '';
        shapes.forEach((fill) => old && fill.classList.add('is-replaced'));
        shapes.push(s('path', { class: 'ch-curve-hit', d }), s('path', { class: `ch-curve-line ${tone}${old}`, d, 'stroke-dasharray': curve.dash }));
        // The anchor (focus, label, keyboard order): the point in view nearest the middle of the curve.
        const all = segments.flat();
        const seen = all.map((p, i) => ({ p, i })).filter(({ p }) => !clip(p[0], ...inX).out && !clip(p[1], ...inY).out)
          .sort((a, b) => Math.abs(a.i - all.length / 2) - Math.abs(b.i - all.length / 2))[0];
        const [ax, ay] = seen ? seen.p : [clip(all[0][0], ...inX).at, clip(all[0][1], ...inY).at];
        const part = finish(curve, lineLayer, 'ch-curve', [s('g', { 'clip-path': clipped }, shapes)], { x: ax, y: ay }, { shape: curve.id });
        part.segments = segments;
        if (curve.label && spec.showLabels !== false) labelNodes.push(curve);
      }

      for (const bound of spec.bounds || []) {
        const tone = `ch-tone-${bound.tone || 'plain'}`;
        const flatX = !Array.isArray(bound.x);
        const flatY = !Array.isArray(bound.y);
        let part;
        if (flatX && flatY) {
          const at = { x: pixel(xs, bound.x), y: pixel(ys, bound.y) };
          const mark = markerShape(bound.shape || 'diamond', markR);
          mark.setAttribute('class', `ch-mark ${tone}${bound.hollow ? ' is-hollow' : ''}`);
          const side = { right: [1, 0], left: [-1, 0], above: [0, -1], below: [0, 1] }[bound.excluded];
          let limit = null;
          if (side) {
            const [dx, dy] = side;
            // One arrow, not a bracket: a bracket reads as a range, and this limit holds at one value only.
            const d = dx ? `M0 0H${18 * dx}M${13 * dx} -4L${18 * dx} 0L${13 * dx} 4` : `M0 0V${18 * dy}M-4 ${13 * dy}L0 ${18 * dy}L4 ${13 * dy}`;
            limit = s('path', { class: `ch-bound-line ch-bound-limit ${tone}${bound.replaced ? ' is-replaced' : ''}`, d });
          }
          part = finish(bound, lineLayer, 'ch-bound', [s('g', { transform: `translate(${f1(at.x)} ${f1(at.y)})` }, [s('circle', { class: 'ch-hit', r: 12 }), limit, mark].filter(Boolean))], at, { shape: bound.shape || 'diamond', tap: true });
        } else {
          const [left, right] = flatX ? [{ at: pixel(xs, bound.x), out: 0 }, { at: pixel(xs, bound.x), out: 0 }] : range(bound.x, xs, inX);
          const [top, bottom] = flatY ? [{ at: pixel(ys, bound.y), out: 0 }, { at: pixel(ys, bound.y), out: 0 }] : range(bound.y, ys, inY);
          const x0 = left.at;
          const x1 = right.at;
          const y0 = top.at;
          const y1 = bottom.at;
          const d = flatY ? `M${f1(x0)} ${f1(y0)}H${f1(x1)}` : (flatX ? `M${f1(x0)} ${f1(y0)}V${f1(y1)}` : `M${f1(x0)} ${f1(y0)}H${f1(x1)}V${f1(y1)}H${f1(x0)}Z`);
          // Ticks on the excluded side: from the edge of the line or box that faces it, or inward all round.
          const sides = bound.excluded === 'inside' ? (flatX || flatY ? [] : ['below', 'above', 'left', 'right']) : [bound.excluded];
          let ticks = '';
          for (const side of sides) {
            const inward = bound.excluded === 'inside';
            const across = side === 'above' || side === 'below';
            if (across ? flatX : flatY) continue;
            const [from, to] = across ? [x0, x1] : [y0, y1];
            const edge = { above: y0, below: y1, right: x1, left: x0 }[inward ? { below: 'above', above: 'below', left: 'right', right: 'left' }[side] : side];
            const step = (side === 'above' || side === 'left' ? -6 : 6);
            const n = Math.max(1, Math.round((to - from) / 14));
            for (let i = 0; i <= n; i += 1) {
              const along = from + ((to - from) * i) / n;
              ticks += across ? `M${f1(along)} ${f1(edge)}v${step}` : `M${f1(edge)} ${f1(along)}h${step}`;
            }
          }
          let gone = '';
          if (left.out) gone += chevron(x0, (y0 + y1) / 2, 'left');
          if (right.out) gone += chevron(x1, (y0 + y1) / 2, 'right');
          if (top.out) gone += chevron((x0 + x1) / 2, y0, 'up');
          if (bottom.out) gone += chevron((x0 + x1) / 2, y1, 'down');
          part = finish(bound, lineLayer, 'ch-bound', [
            s('path', { class: 'ch-curve-hit', d }),
            s('path', { class: `ch-bound-line ${tone}${bound.replaced ? ' is-replaced' : ''}`, d: d + ticks + gone }),
          ], { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, { shape: 'bound', past: !!gone });
        }
        // The lines labels should stay off: the one line, or the four sides of a box.
        if (!flatX || !flatY) {
          const [a, b] = flatX ? [{ at: part.cx }, { at: part.cx }] : range(bound.x, xs, inX);
          const [c, d] = flatY ? [{ at: part.cy }, { at: part.cy }] : range(bound.y, ys, inY);
          part.segments = [flatX || flatY ? [[a.at, c.at], [b.at, d.at]]
            : [[a.at, c.at], [b.at, c.at], [b.at, d.at], [a.at, d.at], [a.at, c.at]]];
        }
        if (bound.label && spec.showLabels !== false) labelNodes.push(bound);
      }
    }

    for (const point of spec.points) {
      const cx = xs(point.x);
      const err = point.yErr && Number.isFinite(point.yErr[0]) && Number.isFinite(point.yErr[1]) ? point.yErr : null;
      // A bar with no mark (an interval) stands in the middle of the part of its bar that is in the plot.
      const cy = point.y == null && err ? (clip(pixel(ys, err[0]), ...inY).at + clip(pixel(ys, err[1]), ...inY).at) / 2 : ys(point.y);
      let bar = null;
      let past = false;
      const drawnBars = [];
      const addBar = (made, kind = '') => {
        const el = s('path', { class: kind ? `ch-errbar ${kind}` : 'ch-errbar', d: made.d });
        bars.appendChild(el);
        drawnBars.push(el);
        past = past || made.past;
        return el;
      };
      // A bar with no mark carries its series' tone itself: nothing else on it can.
      if (err && !point.arrow) bar = addBar(barPath(pixel(ys, err[0]), pixel(ys, err[1]), cx, inY, true, !!point.wideCap), point.shape === 'none' && point.tone ? `ch-errbar-bare ch-tone-${point.tone}` : '');
      if (bar && point.shape === 'none' && point.dash) bar.setAttribute('stroke-dasharray', point.dash);
      if (point.xErr) addBar(barPath(pixel(xs, point.xErr[0]), pixel(xs, point.xErr[1]), cy, inX, false), 'ch-errbar-x');
      if (point.yErrInner && !point.arrow) {
        const d = point.yErrInner.map((v) => pixel(ys, v)).filter((y) => !clip(y, ...inY).out).map((y) => `M${f1(cx - 4)} ${f1(y)}h8`).join('');
        if (d) addBar({ d, past: false }, 'ch-errbar-inner');
      }
      const link = s('a', { ...linkAttrs(point, '', 'link'), 'data-highlight': highlights.get(point.id) });
      const g = s('g', { transform: `translate(${f1(cx)} ${f1(cy)})` });
      const mark = point.shape === 'none' ? null : markerShape(point.shape || 'circle', point.small ? markR * 0.68 : markR);
      if (mark) mark.setAttribute('class', `ch-mark ch-tone-${point.tone || 'plain'}${point.hollow ? ' is-hollow' : ''}${point.replaced ? ' is-replaced' : ''}`);
      g.append(...[
        s('circle', { class: 'ch-hit', r: compact ? 12 : 11 }),
        highlights.has(point.id) ? s('rect', { class: 'ch-highlight', x: -markR-4, y: -markR-4, width: 2*(markR+4), height: 2*(markR+4), rx: 2 }) : null,
        s('circle', { class: 'ch-focus', r: markR + 6 }),
        point.ring ? s('circle', { class: `ch-ring ch-tone-${point.tone || 'plain'}`, r: markR + 3.5 }) : null,
        point.arrow ? s('path', { class: `ch-arrow ch-tone-${point.tone || 'plain'}`, d: arrowPath(point.arrow === 'up' ? -1 : 1, 0, 22) }) : null,
        point.unbarred ? s('circle', { class: 'ch-nobar', r: markR + 3.5 }) : null,
        mark,
        point.core ? s('circle', { class: 'ch-core', r: markR * 0.36 }) : null,
      ].filter(Boolean));
      link.appendChild(g);
      wire(link, point, cx, cy);
      marks.appendChild(link);
      next.set(point.id, { link, label: null, leader: null, point, cx, cy, bar, bars: drawnBars, past, tap: true, series: seriesOf(point, point.shape || 'circle') });
      if (point.label && spec.showLabels !== false && (!compact || !spec.compactLabel || spec.compactLabel(point))) labelNodes.push(point);
    }

    // ---- the lines that join a machine's points, drawn under the markers
    const nextTracks = new Map();
    for (const line of spec.lines || []) {
      for (let i = 1; i < line.ids.length; i += 1) {
        const from = next.get(line.ids[i - 1]);
        const to = next.get(line.ids[i]);
        if (!from || !to) continue;
        const el = s('line', { class: `ch-track ch-tone-${line.tone || 'plain'}`, x1: f1(from.cx), y1: f1(from.cy), x2: f1(to.cx), y2: f1(to.cy) });
        trackLayer.appendChild(el);
        nextTracks.set(line.ids[i], el);
      }
    }
    tracks = nextTracks;
    groups = new Map();
    for (const point of [...spec.points, ...extras]) {
      const key = point.group || point.id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(point.id);
    }

    // ---- labels (measured in place, then moved off each other and off the markers)
    stage.querySelector('.ch-svg')?.remove();
    stage.insertBefore(node, tip);
    // A y title too long for the chart's height (the projector's larger face) gives way to its short form.
    if (spec.y.short) {
      const title = node.querySelector('.ch-axis-title[transform]');
      const middle = (plot.y0 + plot.y1) / 2;
      if (title.getBBox().width > 2 * Math.min(middle, H - middle)) richSvg(title, spec.y.short);
    }
    // Band labels first: at the right end, above the band, else under it, else inside, clear of one another.
    // On a roving chart the left end is tried too, and a name keeps its distance from a mark, whose
    // name it would seem to be.
    const uprights = spec.roving ? spec.points.filter((p) => p.yErr || p.arrow).map((p) => {
      const { cx, cy } = next.get(p.id);
      const ends = p.arrow ? [cy, cy + (p.arrow === 'up' ? -22 : 22)] : p.yErr.map((v) => pixel(ys, v));
      return { x: cx - 1, y: Math.min(...ends), w: 2, h: Math.abs(ends[1] - ends[0]) };
    }) : [];
    const clear = markR + (spec.roving ? 10 : 2);
    const taken = [];
    // Higher values first, so that names stand in the order of their bands.
    const order = bandNames.slice().sort((p, q) => p.centre - q.centre);
    const named = [];
    for (const entry of order) {
      const { part, centre, top, bottom, left, right } = entry;
      const band = part.point;
      const t = richSvg(s('text', { class: 'ch-label ch-band-label', 'data-for': band.id, 'text-anchor': 'end' }), band.label);
      t.setAttribute('x', f1(right - 4));
      labels.appendChild(t);
      let box = null;
      try { box = t.getBBox(); } catch (error) { box = null; }
      const w = box && box.width > 0 ? box.width + 2 : estimateWidth(band.label, labelSize);
      const rowH = labelSize * 1.25;
      // The other bands that share part of its width: their names must not be taken for its own.
      const beside = order.filter((o) => o !== entry && o.left < right && left < o.right);
      const hasLower = beside.some((o) => o.centre > centre);
      const hasHigher = beside.some((o) => o.centre <= centre);
      const rows = spec.roving ? [0, 1, 2, 3, 4, 5] : [0];
      const above = rows.map((k) => top - 5 - k * rowH);
      const below = rows.map((k) => bottom + labelSize + 2 + k * rowH);
      const inside = [top + labelSize + 1, bottom - 5];
      const at = hasLower && !hasHigher ? [above[0], inside[0], ...above.slice(1), below[0], inside[1], ...below.slice(1)]
        : hasHigher && !hasLower ? [below[0], inside[1], ...below.slice(1), above[0], inside[0], ...above.slice(1)]
          : [above[0], below[0], ...inside, ...above.slice(1), ...below.slice(1)];
      const xsAt = [right - 4 - w];
      if (spec.roving && right - left > 2 * w + 8) xsAt.push(left + 4);
      if (spec.roving) for (const part_ of [0.75, 0.5, 0.25]) xsAt.push(Math.max(plot.x0 + 4, Math.min(plot.x1 - w - 4, left + (right - left - w) * part_)));
      const tries = xsAt.flatMap((x) => at.map((y) => ({ y, rect: { x, y: y - labelSize, w, h: rowH } })));
      const marksHere = [...next.values()].filter((e) => e.tap);
      // A name set away from its band points back to it, from over or under the band itself, which may be short.
      const leaderAt = (rect) => Math.max(left + 1, Math.min(right - 1, rect.x + w / 2));
      const away = (rect) => Math.max(top - (rect.y + rect.h), rect.y - bottom) > 8;
      const strikes = (rect) => marksHere.filter((e) => Math.abs(e.cx - leaderAt(rect)) < markR + 2
        && (rect.y > centre ? e.cy > centre && e.cy < rect.y : e.cy < centre && e.cy > rect.y)).length;
      // What makes a place bad, worst first; compared in this order.
      const score = ({ y, rect }) => {
        const middle = rect.y + rect.h / 2;
        const out = rect.y < plot.y0 - 12 || rect.y + rect.h > plot.y1 + 2 ? 1 : 0;
        const covered = taken.reduce((sum, other) => sum + overlapArea(rect, other), 0)
          + marksHere.reduce((sum, e) => sum + rectCircleOverlap(rect, { x: e.cx, y: e.cy, r: clear }), 0);
        const swapped = named.filter((o) => beside.includes(o.entry) && (o.entry.centre < centre ? y <= o.y : y >= o.y)).length;
        const misread = beside.filter((o) => Math.abs(middle - o.centre) + 0.5 < Math.abs(middle - centre)).length;
        const crossed = uprights.reduce((sum, bar) => sum + overlapArea(rect, bar), 0);
        const gap = Math.max(0, top - (rect.y + rect.h), rect.y - bottom);
        return [out, covered, spec.roving && away(rect) ? strikes(rect) : 0, spec.roving ? swapped : 0, spec.roving ? misread : 0, spec.roving ? Math.round(gap / rowH) : 0, crossed];
      };
      const worse = (p, q) => p.reduce((found, v, i) => found || v - q[i], 0);
      let spot = null;
      let best = null;
      for (const candidate of tries) {
        const got = score(candidate);
        if (!best || worse(got, best) < 0) { spot = candidate; best = got; }
      }
      // With no clear place the name is left to the legend, the tip and the table.
      if (spec.omitCrowdedLabels && (best[0] || best[1] > 0)) { t.remove(); continue; }
      taken.push(spot.rect);
      named.push({ entry, y: spot.y });
      t.setAttribute('x', f1(spot.rect.x + w));
      t.setAttribute('y', f1(spot.y));
      // A plain panel behind the letters, so that no line runs through them.
      if (spec.roving) {
        labels.insertBefore(s('rect', { class: 'ch-label-bg', x: f1(spot.rect.x - 2), y: f1(spot.y - labelSize * 0.9), width: f1(w + 3), height: f1(labelSize * 1.15) }), t);
        // A name set away from its band points back to the band's line.
        if (away(spot.rect)) {
          const x = leaderAt(spot.rect);
          const line = s('line', { class: `ch-leader ch-tone-${band.tone || 'plain'}`, x1: f1(x), y1: f1(spot.rect.y > centre ? spot.rect.y : spot.rect.y + spot.rect.h), x2: f1(x), y2: f1(centre) });
          leaders.appendChild(line);
          part.leader = line;
        }
      }
      t.addEventListener('click', (event) => activate(band, event));
      t.addEventListener('pointerenter', () => showTip(band, spot.rect.x + w / 2, spot.y - labelSize));
      t.addEventListener('pointerleave', hideTip);
      part.label = t;
    }
    const items = [];
    const textFor = new Map();
    for (const point of labelNodes) {
      const label = highlights.has(point.id) ? `${highlights.get(point.id)} · ${point.label}` : point.label;
      const t = s('text', { class: 'ch-label', 'data-for': point.id }, label);
      labels.appendChild(t);
      textFor.set(point.id, t);
      let box = null;
      try { box = t.getBBox(); } catch (error) { box = null; }
      // Two names set side by side on the physics plots keep a space between them.
      const w = (box && box.width > 0 ? box.width + 2 : estimateWidth(label, labelSize)) + (spec.roving ? 8 : 0);
      const hgt = box && box.height > 0 ? box.height : labelSize * 1.25;
      const part = next.get(point.id);
      const bar = spec.roving && point.yErr ? point.yErr.map((v) => pixel(ys, v)).sort((p, q) => p - q) : null;
      items.push({ id: point.id, x: part.cx, y: part.cy, r: markR + 1, w, h: hgt, priority: point.priority || 0, side: point.labelSide || null, bar });
    }
    const segments = [];
    for (const line of spec.lines || []) {
      for (let i = 1; i < line.ids.length; i += 1) {
        const from = next.get(line.ids[i - 1]);
        const to = next.get(line.ids[i]);
        if (from && to) segments.push({ x1: from.cx, y1: from.cy, x2: to.cx, y2: to.cy });
      }
    }
    // A label stays off a horizontal bar and a limit's arrow too, or they would read as strokes through the word.
    for (const point of spec.points) {
      const { cx, cy } = next.get(point.id);
      if (point.xErr) {
        const [x1, x2] = point.xErr.map((v) => clip(pixel(xs, v), ...inX).at);
        segments.push({ x1, y1: cy, x2, y2: cy });
      }
      if (point.arrow) segments.push({ x1: cx, y1: cy, x2: cx, y2: cy + (point.arrow === 'up' ? -22 : 22) });
    }
    for (const item of [...(spec.curves || []), ...(spec.bounds || [])]) {
      for (const points of next.get(item.id).segments || []) {
        for (let i = 1; i < points.length; i += 1) segments.push({ x1: points[i - 1][0], y1: points[i - 1][1], x2: points[i][0], y2: points[i][1] });
      }
    }
    // On a roving chart (the physics plots) a label stays off every mark, named or not.
    for (const point of spec.roving ? spec.points : []) {
      const { cx, cy } = next.get(point.id);
      if (!textFor.has(point.id) && point.shape !== 'none') taken.push({ x: cx - markR, y: cy - markR, w: 2 * markR, h: 2 * markR });
    }
    const allMarks = [...next.entries()].filter(([, e]) => e.tap).map(([id, e]) => ({ id, x: e.cx, y: e.cy }));
    // And it stays off the bars and limit arrows.
    for (const point of spec.roving ? spec.points : []) {
      const { cx, cy } = next.get(point.id);
      if (point.arrow) {
        const arrow = { x1: cx, y1: cy, x2: cx, y2: cy + (point.arrow === 'up' ? -22 : 22) };
        segments.push(arrow, arrow, arrow);
      }
      else if (point.yErr) {
        const bar = { x1: cx, y1: pixel(ys, point.yErr[0]), x2: cx, y2: pixel(ys, point.yErr[1]), weight: 30 };
        segments.push(bar); // a name with a bar all the way through it is moved, or left to the tip and the table
      }
      if (point.xErr) {
        const bar = { x1: pixel(xs, point.xErr[0]), y1: cy, x2: pixel(xs, point.xErr[1]), y2: cy };
        segments.push(bar, bar);
      }
    }
    const flat = [];
    for (const bound of spec.roving ? spec.bounds || [] : []) {
      const line = (next.get(bound.id).segments || []).flat();
      const level = line.map((at) => at[1]);
      if (line.length && Math.max(...level) - Math.min(...level) < 2) flat.push({ id: bound.id, x1: Math.min(...line.map((at) => at[0])), x2: Math.max(...line.map((at) => at[0])), y: level[0] });
    }
    const placement = placeLabels(items, { x0: plot.x0 + 2, y0: plot.y0 - 2, x1: plot.x1 + margin.right - 4, y1: plot.y1 - 2 }, { segments, flat, marks: spec.roving ? allMarks : [], obstacles: spec.roving ? [...taken, ...bandBoxes.map((box) => ({ ...box, band: true }))] : taken, omit: !!spec.omitCrowdedLabels, clearLeaders: !!spec.roving, leaderMinPriority: compact ? (spec.compactLeaderMinPriority || 0) : 0 });
    for (const point of labelNodes) {
      const t = textFor.get(point.id);
      const spot = placement.get(point.id);
      const part = next.get(point.id);
      if (!spot) { t.remove(); continue; }
      const baseline = spot.y + spot.h * 0.76;
      t.setAttribute('x', f1(spot.x + (spec.roving ? 5 : 1)));
      t.setAttribute('y', f1(baseline));
      if (spot.leader) {
        // From the marker's rim to the nearest edge of the label.
        const lx = part.cx < spot.x ? spot.x : (part.cx > spot.x + spot.w ? spot.x + spot.w : part.cx);
        const ly = part.cy < spot.y ? spot.y : (part.cy > spot.y + spot.h ? spot.y + spot.h : spot.y + spot.h / 2);
        const dx = lx - part.cx;
        const dy = ly - part.cy;
        const len = Math.hypot(dx, dy) || 1;
        const line = s('line', { class: spec.roving ? `ch-leader ch-tone-${point.tone || 'plain'}` : 'ch-leader', x1: f1(part.cx + (dx / len) * markR), y1: f1(part.cy + (dy / len) * markR), x2: f1(lx), y2: f1(ly) });
        leaders.appendChild(line);
        part.leader = line;
      }
      t.addEventListener('click', (event) => activate(point, event));
      t.addEventListener('pointerenter', () => showTip(point, part.cx, part.cy));
      t.addEventListener('pointerleave', hideTip);
      part.label = t;
    }

    parts = next;
    svg = node;
    if (oneStop) rove(node, [...new Set([...spec.points, ...extras].map((item) => next.get(item.id).series))]);
    paintSelected();
    paintFade();
    paintMarker();
    if (spec.onDraw) spec.onDraw({ width: W, labelled: placement.size, total: labelNodes.length });
  }

  function redraw() {
    const active = document.activeElement && document.activeElement.getAttribute ? document.activeElement.getAttribute('data-id') : null;
    const hadFocus = active && stage.contains(document.activeElement);
    draw();
    if (hadFocus && parts.has(active)) parts.get(active).link.focus({ preventScroll: true });
  }

  function measure() {
    if (destroyed) return;
    const w = Math.floor(stage.clientWidth || 0);
    if (w < 200 || w === width) return;
    width = w;
    redraw();
  }

  let observer = null;
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(measure);
    });
    observer.observe(stage);
  }
  measure();
  frame = window.requestAnimationFrame(measure);
  const retheme = () => window.requestAnimationFrame(() => { width = 0; measure(); });
  document.addEventListener?.('atlas:themechange', retheme);
  // Labels are measured in the face the page uses: when the fonts arrive after the first drawing, draw again.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (destroyed || !width) return;
      width = 0;
      measure();
    });
  }
  stage.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !tip.hidden) { hideTip(); event.stopPropagation(); } });

  return {
    element: figure,
    /** Labelled outlines retain the mark's measured/hollow shape and its separate focus ring. */
    setHighlights(items = []) {
      const next = new Map(items.map(item=>[item.id,item.label]));
      if(next.size===highlights.size && [...next].every(([id,label])=>highlights.get(id)===label))return;
      highlights=next;
      if(width)redraw();
    },
    /** The chosen mark (its ring stays on, `aria-current`); null clears it. */
    setSelected(id) {
      selected = id;
      paintSelected();
    },
    /** Points drawn faint: `ids` (a Set), and `note`, the words that go with them for a screen reader. */
    setFaded(ids, note = '') {
      fade = { ids: new Set(ids), note };
      paintFade();
    },
    /** A thin vertical line across the plot at `value` (a year, say), with `text` beside it; null removes it. */
    setXMarker(value, text = '') {
      xMarker = value == null ? null : { value, text };
      paintMarker();
    },
    /** Which points are on the page (for a check), as ids. */
    pointIds() {
      return [...parts.keys()];
    },
    svg: () => svg,
    /** What "Export image" draws (views/host.js setExporter): the chart, and under it its legend as
     * an SVG made for the call (the on-screen legend is HTML). `release` removes that legend. */
    exportFigures() {
      if (!svg || !svg.isConnected) return null;
      const groups = (spec.legend || []).filter((group) => group.items && group.items.length);
      if (!groups.length) return { figures: [svg], layout: 'column', release() {} };
      const holder = h('div', { class: 'export-holder', 'aria-hidden': 'true' });
      const legend = legendFigure(groups, Math.floor(svg.getBoundingClientRect().width) || width);
      holder.append(legend);
      document.body.append(holder);
      return { figures: [svg, legend], layout: 'column', release: () => holder.remove() };
    },
    destroy() {
      destroyed = true;
      document.removeEventListener?.('atlas:themechange', retheme);
      window.cancelAnimationFrame(frame);
      if (observer) observer.disconnect();
    },
  };
}

// ------------------------------------------------------------------------- the table
/**
 * The same rows as a table. `columns`: `{ key?, label, cell(row) -> string | Node, numeric?, header? }`; the
 * column marked `header` becomes the row header. Each cell carries its label in `data-label`, so a phone
 * (views.css) can stack a row as a card with every value still named.
 */
export function dataTable({ caption, columns, rows, rowId, className = '' }) {
  const body = h('tbody', {}, rows.map((row) => {
    const tr = h('tr', { 'data-id': rowId ? rowId(row) : null });
    for (const column of columns) {
      const value = column.cell ? column.cell(row) : row[column.key];
      const attrs = { 'data-label': column.label, class: column.numeric ? 'ch-num' : null };
      tr.appendChild(column.header
        ? h('th', { scope: 'row', ...attrs }, value)
        : h('td', attrs, value));
    }
    return tr;
  }));
  const table = h('table', { class: `ch-table ${className}`.trim() }, [
    h('caption', {}, caption),
    h('thead', {}, h('tr', {}, columns.map((column) => h('th', { scope: 'col' }, column.label)))),
    body,
  ]);
  return h('div', { class: 'ch-table-scroll' }, table);
}
