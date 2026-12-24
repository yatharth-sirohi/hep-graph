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

import { createChart } from './chart.js';
import { buildModel, chartSpec, fadedByTime } from './plot-model.js';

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

export async function drawPlot(container, bundle, panelId, options = {}) {
  await ensureStyles();
  const model = buildModel(bundle, panelId);
  if (!model) throw new Error(`The plot has no panel called “${panelId}”.`);
  let chart = null;
  let compact = null;
  let selected = null;
  let time = options.time || {};
  let since = null;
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
    const spec = chartSpec(shown, { compact });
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
