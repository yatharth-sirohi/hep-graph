// plot-draw.js — draws one panel of a plot bundle (A33): the chart and its legend, at the
// width it is given.  Used by the plot page (plot.js) and by the figure on a topic page.
//
//   const figure = await drawPlot(container, bundle, panelId, { onOpen(id), time, showLabels, height });
//   figure.model          plot-model.js buildModel
//   figure.select(id)     the chosen mark (null: none)
//   figure.setTime(t)     { year } or { range } of the timeline: later marks fade
//   figure.setSince(year) draw only the results from that year on (null: all)
//   figure.exportFigures(), figure.focus(id), figure.destroy()
//
// One chart at a time lives in `container`; it is drawn again when the width crosses the
// narrow-screen boundary, where ticks, labels and the y title change.

import { createChart, createScale, s } from './chart.js';
import { buildModel, chartSpec, domains, fadedByTime } from './plot-model.js';

const NARROW = 560;
let styles = null;

/** The plot's stylesheet, added once; resolves when it applies (or could not be loaded). */
export function ensureStyles() {
  if (!styles) {
    styles = new Promise((resolve) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = '/atlas/plots.css';
      link.addEventListener('load', () => resolve());
      link.addEventListener('error', () => { styles = null; link.remove(); resolve(); });
      document.head.appendChild(link);
    });
  }
  return styles;
}

/** A small picture of a plot's default panel for the list of plots: marks, lines and bands where
 * the plot has them, no words. It is decoration; the card's words and the plot say what it shows. */
export function thumbnail(bundle) {
  const model = buildModel(bundle, bundle.default_panel);
  const { x, y } = domains(model);
  const { panel, history } = model;
  const offset = panel.y.offset || 0;
  const xs = createScale({ kind: history ? 'linear' : panel.x.kind, domain: x, range: [6, 154] });
  const ys = createScale({ kind: panel.y.kind, domain: y, range: [84, 6] });
  const at = (v) => Math.max(6, Math.min(84, ys(v))).toFixed(1);
  const across = (v) => Math.max(6, Math.min(154, xs(v))).toFixed(1);
  const svg = s('svg', { class: 'pp-thumb', viewBox: '0 0 160 90', 'aria-hidden': 'true', focusable: 'false' });
  svg.append(s('path', { class: 'pp-thumb-axis', d: 'M4 4V86H156' }));
  for (const { point, kind, tone } of model.items) {
    const cls = `ch-tone-${tone}`;
    if (kind === 'band') {
      const [lo, hi] = point.bar || [point.value, point.value];
      svg.append(s('rect', { class: `pp-thumb-band ${cls}`, x: 6, width: 148, y: at(hi - offset), height: Math.max(2, at(lo - offset) - at(hi - offset)) }));
    } else if (point.segments) {
      for (const segment of point.segments) svg.append(s('path', { class: `pp-thumb-line ${cls}`, d: `M${segment.map(([a, b]) => `${across(a)} ${at(b)}`).join('L')}` }));
    } else if (kind === 'bound') {
      const [a, b] = [point.x].flat();
      const [c] = [point.y].flat();
      if (b === undefined) svg.append(s('circle', { class: `pp-thumb-mark ${cls}`, cx: across(a), cy: at(c), r: 2.6 }));
      else svg.append(s('path', { class: `pp-thumb-line ${cls}`, d: `M${across(a ?? x[0])} ${at(c ?? y[0])}H${across(b ?? x[1])}` }));
    } else if (point.kind === 'best_fit') {
      svg.append(s('circle', { class: `pp-thumb-mark ${cls}`, cx: across(point.x.value), cy: at(point.y.value), r: 3 }));
    } else if (history) {
      const value = point.value ?? (point.bar ? (point.bar[0] + point.bar[1]) / 2 : null);
      if (value === null) continue;
      if (point.bar) svg.append(s('path', { class: `pp-thumb-line ${cls}`, d: `M${across(point.year)} ${at(point.bar[0] - offset)}V${at(point.bar[1] - offset)}` }));
      svg.append(s('circle', { class: `pp-thumb-mark ${cls}`, cx: across(point.year), cy: at(value - offset), r: 2.6 }));
    }
  }
  return svg;
}

export async function drawPlot(container, bundle, panelId, options = {}) {
  await ensureStyles();
  const model = buildModel(bundle, panelId);
  if (!model) throw new Error(`The plot has no panel called “${panelId}”.`);
  let chart = null;
  let compact = null;
  let selected = null;
  let time = options.time || {};
  let since = null;
  let shownWindow = null;
  let destroyed = false;

  const paintTime = () => {
    const faded = fadedByTime(model, time);
    chart.setFaded(faded.ids, faded.note);
    chart.setXMarker(faded.marker, faded.markerText);
  };

  function make(again = false) {
    const width = container.clientWidth;
    // Held out of the page (a panel being drawn again): no width to draw at.
    if (width === 0 && chart && !again) return;
    const narrow = width > 0 && width < NARROW;
    if (narrow === compact && !again) return;
    if (!narrow) since = null;               // the control is a narrow screen's
    compact = narrow;
    const focused = container.contains(document.activeElement) ? document.activeElement.getAttribute('data-id') : null;
    if (chart) { chart.destroy(); chart.element.remove(); }
    const shown = since === null ? model
      : { ...model, items: model.items.filter((i) => i.kind === 'band' || i.point.year >= since) };
    const spec = chartSpec(shown, { compact, window: shownWindow });
    chart = createChart(container, {
      ...spec,
      omitCrowdedLabels: true,
      compactLeaderMinPriority: 100,
      showLabels: options.showLabels ?? !compact,
      height: options.height || (compact ? () => 320 : undefined),
      onOpen: (mark) => options.onOpen?.(mark.id),
    });
    chart.setSelected(selected);
    paintTime();
    if (focused) window.requestAnimationFrame(() => focus(focused));
  }

  function focus(id) {
    container.querySelector(`.ch-point[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  }

  make();
  const observer = new ResizeObserver(() => { if (!destroyed) make(); });
  observer.observe(container);

  return {
    model,
    select(id) { selected = id; chart.setSelected(id); },
    setTime(next) { time = next || {}; paintTime(); },
    setSince(year) { since = year; make(true); },
    setWindow(next) { shownWindow = next; make(true); },
    focus,
    exportFigures: () => chart.exportFigures(),
    destroy() {
      destroyed = true;
      observer.disconnect();
      chart?.destroy();
      chart?.element.remove();
    },
  };
}
