// limits.js — "WIMP exclusion plot": the published limits on the spin-independent
// WIMP–nucleon cross section, against WIMP mass, on logarithmic axes.
//
//   /atlas/view/limits/<plot-slug>   today: wimp-si
//
// Published curves and diamonds are data: every curve is a table fetched from
// HEPData (CC0) and stored in data/atlas/limits/<slug>.json (A29), served as
// limits/<plot>.json. A curve is the points of the table's limit column joined by
// straight segments; nothing is smoothed, fitted or interpolated. A paper with no
// HEPData table is drawn as the one number its text publishes (its minimum, or its limit
// at a mass it names), as a hollow diamond that says so. The colour is the experiment's;
// its older curves are dashed, and every series is named on the plot. Every curve is cited under the figure (record, table, DOI,
// arXiv id, confidence level, the exact columns and units), and the figure's numbers
// are in tables. The optional labelled triangle is a hypothetical multiplier of
// one exact table limit, never a published measurement. Mounted by host.js through registry.js.

import { readableText } from '../tex.js';
import { LIMIT_PROBE_SLUG, comparisonDomain } from './limit-probe-model.js';
import { createLimitProbe } from './limit-probe.js';
import { PLOTS, WORKING_TITLE, plotFor } from './limits-rows.js';
import { routeHref } from '../address.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// ---------------------------------------------------------------- small helpers
function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (value !== null && value !== undefined) el.setAttribute(key, value);
  }
  for (const child of [].concat(children)) {
    if (child == null) continue;
    el.appendChild((typeof child === 'string' || typeof child === 'number') ? document.createTextNode(String(child)) : child);
  }
  return el;
}

function s(tag, attrs = {}, children = []) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (key === 'class') el.setAttribute('class', value);
    else if (key === 'text') el.textContent = value;
    else if (value !== null && value !== undefined) el.setAttribute(key, String(value));
  }
  for (const child of [].concat(children)) {
    if (child == null) continue;
    el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
}

const SUPERSCRIPT = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '-': '⁻' };
const sup = (n) => String(n).replace('−', '-').split('').map((c) => SUPERSCRIPT[c] || c).join('');

/** 2.18 × 10⁻⁴⁸ (three significant figures by default), the way a physicist writes it. */
function sci(value, digits = 3) {
  const [mantissa, exponent] = Number(value).toExponential(digits - 1).split('e');
  return `${mantissa} × 10${sup(Number(exponent))}`;
}

/** A mass in GeV/c²: "40", "1 000", "10 000" (a thin space between thousands). */
function massText(value) {
  const rounded = Number(value) >= 100 ? Math.round(value) : Number(Number(value).toPrecision(3));
  return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

const UNIT_TEXT = { 'GeV/c^2': 'GeV/c²', 'cm^2': 'cm²' };
const unitText = (unit) => UNIT_TEXT[unit] || unit;

let uid = 0;

// ------------------------------------------------------------------- the model
/** The bundle's rows as the figure draws them: a series per curve or marker, in the bundle's order.
 * An experiment has one colour; a curve is dashed once a newer one of the same experiment covers its masses. */
function buildModel(bundle) {
  const experiments = [...new Set(bundle.curves.map((row) => row.experiment_id))];
  const middle = (row) => row.points[Math.floor(row.points.length / 2)][0];
  const covers = (row, mass) => row.points[0][0] <= mass && mass <= row.points[row.points.length - 1][0];
  const replacedBy = (old) => bundle.curves.slice(bundle.curves.indexOf(old) + 1)
    .filter((row) => row.type !== 'limit_marker' && row.experiment_id === old.experiment_id && covers(row, middle(old))).length;
  const series = bundle.curves.map((row, index) => {
    const isMarker = row.type === 'limit_marker';
    const points = isMarker ? [[row.point.x, row.point.y]] : row.points;
    let lowest = points[0];
    for (const point of points) if (point[1] < lowest[1]) lowest = point;
    const older = isMarker ? 0 : replacedBy(row);
    const isMinimum = !isMarker || /\(min\.\)$/.test(row.short_label || '');
    return {
      row, index, isMarker, isMinimum, points, lowest, slug: row.slug, label: row.label,
      short: row.short_label || row.label, className: `lm-s${experiments.indexOf(row.experiment_id) % 6}${older ? ` is-older-${Math.min(older, 2)}` : ''}`,
      // What the number is, for the read-out, the tables and the keyboard.
      kind: !isMarker ? '90% CL upper limit' : isMinimum ? 'published minimum' : 'published value at this mass',
    };
  });
  const xs = series.flatMap((one) => one.points.map((p) => p[0]));
  const ys = series.flatMap((one) => one.points.map((p) => p[1]));
  // Quarter-decade bounds in mass that hold every point with room at both ends; whole decades in cross section.
  const x0 = 10 ** (Math.floor((Math.log10(Math.min(...xs)) - 0.02) * 4) / 4);
  const x1 = 10 ** (Math.ceil((Math.log10(Math.max(...xs)) + 0.05) * 4) / 4);
  const y0 = 10 ** Math.floor(Math.log10(Math.min(...ys)));
  const y1 = 10 ** Math.ceil(Math.log10(Math.max(...ys)));
  return { series, domain: { x0, x1, y0, y1 } };
}

// ------------------------------------------------------------------- the figure
const LABEL_LINE = 17;

/** Where each series' name goes. A curve that reaches the right edge is named there; a curve that
 * stops short is named at its end. The diamonds sit close together near the minimum of every
 * experiment, so their names are stacked above them, in the excluded region where nothing else is
 * drawn, each with a thin line to its diamond. */
function placeLabels(series, { lx, ly, area, compact, projected }) {
  const line = projected ? LABEL_LINE + 6 : LABEL_LINE;
  const letter = projected ? 10.5 : 7.6;
  const out = [];
  const markers = [];
  for (const one of series) {
    // A phone has no room for six diamonds' names: the chips under the plot name them.
    if (one.isMarker && compact) continue;
    if (one.isMarker) {
      markers.push({ one, x: lx(one.points[0][0]), y: ly(one.points[0][1]) });
      continue;
    }
    const last = one.points[one.points.length - 1];
    const [x, y] = [lx(last[0]), ly(last[1])];
    if (x > area.left + (area.right - area.left) * 0.8) out.push({ one, x: area.right - 6, y: y - 11, anchor: 'end' });
    else {
      // Below and left of its end, where a falling curve leaves room; a phone has room for the year only.
      const text = compact ? one.short.replace(/^(.*?\d{4}).*$/, '$1') : one.short;
      out.push({ one, text, x: Math.max(area.left + 6, x - 12 - text.length * letter), y: Math.min(y + (compact ? 30 : line), area.bottom - 8), anchor: 'start' });
    }
  }
  // A diamond with room round it carries its name beside it.
  const near = (a, b) => a !== b && Math.abs(a.x - b.x) < 180 && Math.abs(a.y - b.y) < line + 4;
  const crowded = markers.filter((m) => markers.some((other) => near(m, other)));
  const beside = markers.filter((m) => !crowded.includes(m)).map((m) => ({ one: m.one, x: m.x + 12, y: m.y + 4, anchor: 'start' }));
  out.push(...beside);
  if (crowded.length) {
    crowded.sort((a, b) => a.x - b.x || a.y - b.y); // leftmost on top: the lines do not cross
    const left = Math.max(...crowded.map((m) => m.x)) + (compact ? 14 : 44);
    // On a phone the names are a little smaller and go right under the ones beside a diamond.
    const step = compact ? 14 : line;
    const base = compact ? Math.max(area.top + 14, ...beside.map((label) => label.y + step + 1))
      : Math.max(area.top + 14, Math.min(...crowded.map((m) => m.y)) - 62 - (crowded.length - 1) * step);
    crowded.forEach((m, i) => {
      const y = base + i * step;
      const text = compact ? m.one.short.replace(/ \(min\.\)$/, '') : m.one.short;
      out.push({ one: m.one, x: left, y, text, small: compact, anchor: 'start', leader: `M${(left - 5).toFixed(1)},${(y - 4).toFixed(1)}L${m.x.toFixed(1)},${(m.y - 7).toFixed(1)}` });
    });
  }
  return out;
}

function drawPlot(model, bundle, width, comparison = null) {
  const domain = comparisonDomain(model.domain, comparison);
  const id = `lm${++uid}`;
  const compact = width < 560;
  const W = width;
  // In Projector mode a wide plot is read from the back of a room (views.css sets the larger type).
  const projected = W >= 1000 && document.documentElement.getAttribute('data-theme') === 'projector';
  const margin = { left: compact ? 70 : (projected ? 104 : 74), right: compact ? 10 : 18, top: 14, bottom: compact ? 48 : (projected ? 64 : 54) };
  const H = compact ? 480 : (projected ? 640 : 500);
  const pw = W - margin.left - margin.right;
  const ph = H - margin.top - margin.bottom;
  const lx = (v) => margin.left + ((Math.log10(v) - Math.log10(domain.x0)) / (Math.log10(domain.x1) - Math.log10(domain.x0))) * pw;
  const ly = (v) => margin.top + ph - ((Math.log10(v) - Math.log10(domain.y0)) / (Math.log10(domain.y1) - Math.log10(domain.y0))) * ph;
  const xUnit = unitText(bundle.x.unit);
  const yUnit = unitText(bundle.y.unit);
  const fx = (v) => v.toFixed(1);

  const svg = s('svg', {
    // A group, not an image: the points inside it are focusable (an image's children are presentational).
    class: projected ? 'lm-svg is-projected' : 'lm-svg', viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'group',
    'aria-labelledby': `${id}-t ${id}-d`, focusable: 'false',
  });
  const curveNames = model.series.filter((one) => !one.isMarker).map((one) => one.label).join('; ');
  const markerNames = model.series.filter((one) => one.isMarker).map((one) => one.label).join('; ');
  svg.append(
    s('title', { id: `${id}-t` }, bundle.title),
    s('desc', { id: `${id}-d` },
      `A log–log plot. The horizontal axis is ${bundle.x.label.toLowerCase()} in ${xUnit}, from ${massText(domain.x0)} to ${massText(domain.x1)}; `
      + `the vertical axis is the ${bundle.y.label.toLowerCase()} in ${yUnit}, from ${sci(domain.y0, 1)} to ${sci(domain.y1, 1)}. `
      + `Each line is the 90% confidence-level upper limit published for one result (${curveNames}); the region above a line is excluded. `
      + (markerNames ? `Hollow diamonds mark the one number published by a result whose curve is not in HEPData (${markerNames}). ` : '')
      + 'The same numbers are in the tables under the figure.'
      + (comparison ? ` Interpretation exercise: a circle marks the published LZ limit at ${comparison.massGeV} GeV/c², ${sci(comparison.limitCm2)} cm²; a triangle marks a hypothetical cross section ${sci(comparison.modelCm2)} cm² at the same mass, ${comparison.factor} times this limit. The triangle is not a measurement.` : '')),
  );
  const clipId = `${id}-clip`;
  svg.append(s('defs', {}, s('clipPath', { id: clipId }, s('rect', { x: margin.left, y: margin.top, width: pw, height: ph }))));

  // ---- grid and axes
  const grid = s('g', { class: 'lm-grid' });
  const axes = s('g', { class: 'lm-axes' });
  for (let e = Math.ceil(Math.log10(domain.x0)); e <= Math.floor(Math.log10(domain.x1)); e += 1) {
    const x = lx(10 ** e);
    grid.append(s('line', { class: 'lm-gridline', x1: fx(x), x2: fx(x), y1: margin.top, y2: margin.top + ph }));
    axes.append(s('text', { class: 'lm-tick', x: fx(x), y: margin.top + ph + 18, 'text-anchor': 'middle', text: e === 0 ? '1' : e === 1 ? '10' : `10${sup(e)}` }));
  }
  for (let e = Math.floor(Math.log10(domain.x0)); e <= Math.floor(Math.log10(domain.x1)); e += 1) {
    for (let m = 2; m <= 9; m += 1) {
      const v = m * 10 ** e;
      if (v > domain.x0 && v < domain.x1) {
        const xm = lx(v);
        grid.append(s('line', { class: 'lm-minor', x1: fx(xm), x2: fx(xm), y1: margin.top + ph, y2: margin.top + ph - 5 }));
      }
    }
  }
  const lowY = Math.round(Math.log10(domain.y0));
  const highY = Math.round(Math.log10(domain.y1));
  const yStep = highY - lowY > 7 ? 2 : 1;
  for (let e = lowY; e <= highY; e += 1) {
    const y = ly(10 ** e);
    grid.append(s('line', { class: 'lm-gridline', x1: margin.left, x2: margin.left + pw, y1: fx(y), y2: fx(y) }));
    if ((e - lowY) % yStep === 0) axes.append(s('text', { class: 'lm-tick', x: margin.left - 8, y: fx(y + 4), 'text-anchor': 'end', text: `10${sup(e)}` }));
  }
  axes.append(
    s('rect', { class: 'lm-frame', x: margin.left, y: margin.top, width: pw, height: ph }),
    s('text', { class: 'lm-axis-title', x: fx(margin.left + pw / 2), y: H - 10, 'text-anchor': 'middle', text: `${bundle.x.label} (${xUnit})` }),
    s('text', {
      class: 'lm-axis-title', transform: `translate(${compact ? 12 : 14} ${fx(margin.top + ph / 2)}) rotate(-90)`, 'text-anchor': 'middle',
      text: compact ? `SI cross section (${yUnit})` : `${bundle.y.label} (${yUnit})`,
    }),
  );
  svg.append(grid, axes);

  // ---- the series
  const layer = s('g', { class: 'lm-layer', 'clip-path': `url(#${clipId})` });
  const labels = s('g', { class: 'lm-labels' });
  const hit = []; // every drawn point in pixels, for the read-out
  for (const one of model.series) {
    const g = s('g', { class: `lm-series ${one.className}${one.isMarker ? ' is-marker' : ''}`, 'data-slug': one.slug });
    const px = one.points.map(([x, y]) => [lx(x), ly(y)]);
    const dots = []; // the element of each point, for the keyboard
    if (!one.isMarker) {
      const line = px.map(([x, y], i) => `${i ? 'L' : 'M'}${fx(x)},${fx(y)}`).join('');
      // The region above the line is what the result excludes.
      g.append(
        s('path', { class: 'lm-excluded', d: `${line}L${fx(px[px.length - 1][0])},${margin.top}L${fx(px[0][0])},${margin.top}Z` }),
        s('path', { class: 'lm-line', d: line }),
      );
      for (const [x, y] of px) {
        const dot = s('circle', { class: 'lm-dot', cx: fx(x), cy: fx(y), r: compact ? 2.4 : 3 });
        dots.push(dot);
        g.append(dot);
      }
      g.append(s('circle', { class: 'lm-min-ring', cx: fx(lx(one.lowest[0])), cy: fx(ly(one.lowest[1])), r: 8 }));
    } else {
      const [x, y] = px[0];
      const r = compact ? 6 : 7;
      const diamond = s('path', { class: 'lm-diamond', d: `M${fx(x)},${fx(y - r)}L${fx(x + r)},${fx(y)}L${fx(x)},${fx(y + r)}L${fx(x - r)},${fx(y)}Z` });
      dots.push(diamond);
      g.append(diamond);
    }
    layer.append(g);
    one.points.forEach((point, i) => hit.push({ one, point, px: px[i][0], py: px[i][1], el: dots[i] }));
  }
  svg.append(layer);

  // ---- direct labels: at the line end for a curve, beside the diamond for a marker
  const area = { left: margin.left, right: margin.left + pw, top: margin.top + 26, bottom: margin.top + ph };
  for (const at of placeLabels(model.series, { lx, ly, area, compact, projected })) {
    if (at.leader) labels.append(s('path', { class: `lm-leader ${at.one.className}`, 'data-slug': at.one.slug, d: at.leader }));
    labels.append(s('text', { class: `lm-label ${at.one.className}${at.small ? ' is-small' : ''}`, x: fx(at.x), y: fx(at.y), 'text-anchor': at.anchor, 'data-slug': at.one.slug, text: at.text || at.one.short }));
  }
  svg.append(labels);
  svg.append(s('text', { class: 'lm-region-note', x: margin.left + 10, y: margin.top + 20, text: compact ? 'Excluded at 90% CL: above each line' : 'Excluded at 90% CL: the region above each line' }));

  // ---- the read-out target
  const cross = s('g', { class: 'lm-cross', visibility: 'hidden' }, s('circle', { class: 'lm-cross-ring', r: 10, cx: 0, cy: 0 }));
  svg.append(cross);
  const overlay = s('rect', { class: 'lm-overlay', x: margin.left, y: margin.top, width: pw, height: ph, fill: 'transparent' });
  svg.append(overlay);
  if (comparison) {
    const x = lx(comparison.massGeV), limitY = ly(comparison.limitCm2), trialY = ly(comparison.modelCm2);
    const r = 7;
    svg.append(s('g', { class:'lm-probe-overlay', 'pointer-events':'none', 'aria-hidden':'true' }, [
      s('line', { class:'lm-probe-guide', x1:fx(x), x2:fx(x), y1:fx(limitY), y2:fx(trialY) }),
      s('circle', { class:'lm-probe-limit', cx:fx(x), cy:fx(limitY), r:comparison.factor === 1 ? 12 : 9 }),
      s('path', { class:'lm-probe-trial', d:`M${fx(x)},${fx(trialY-r)}L${fx(x+r)},${fx(trialY+r)}L${fx(x-r)},${fx(trialY+r)}Z` }),
    ]));
  }
  return { svg, hit, cross, overlay, width, height: H };
}

/** The legend as an SVG, for the exported picture: one swatch and name per series, in rows that wrap
 * at `width` (the on-screen legend is a row of buttons). The caller puts it in the document. */
function legendFigure(series, width, comparison = null) {
  const measure = document.createElement('canvas').getContext('2d');
  measure.font = `13px ${window.getComputedStyle(document.body).fontFamily}`;
  const svg = s('svg', { class: 'lm-legend-fig', width, role: 'img', 'aria-hidden': 'true', focusable: 'false' });
  const ROW = 26;
  let x = 6;
  let y = 4;
  for (const one of series) {
    const labelWidth = measure.measureText(one.label).width;
    if (x > 6 && x + 30 + 6 + labelWidth > width - 6) {
      x = 6;
      y += ROW;
    }
    svg.append(
      s('g', { class: one.className, transform: `translate(${x} ${y + 4})` }, one.isMarker
        ? s('path', { class: 'lm-diamond', d: 'M15,1L22,7L15,13L8,7Z' })
        : [s('path', { class: 'lm-line', d: 'M1,7L29,7' }), s('circle', { class: 'lm-dot', cx: 15, cy: 7, r: 3 })]),
      s('text', { class: 'lm-legend-fig-text', x: x + 36, y: y + 15.5 }, one.label),
    );
    x += 30 + 6 + labelWidth + 22;
  }
  if (comparison) {
    y += ROW;
    svg.append(s('text', { class:'lm-legend-fig-text', x:6, y:y+15.5 }, '○ Selected published LZ limit'));
    y += ROW;
    svg.append(s('text', { class:'lm-legend-fig-text', x:6, y:y+15.5 }, '△ Hypothetical model (exercise only)'));
  }
  const height = y + ROW + 2;
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  return svg;
}

// ---------------------------------------------------------------------- mount
export async function mount(ctx) {
  const { host, loader } = ctx;
  const plot = plotFor(ctx.arg);
  if (!plot) {
    host.fail(`The Atlas has no exclusion plot called “${ctx.arg}”. The plot it has is “${PLOTS['wimp-si'].slug}”.`);
    return null;
  }
  let bundle;
  try {
    bundle = await loader.getLimits(plot.slug);
  } catch (error) {
    // A missing or failed bundle is an error, never an empty plot: nothing drawn must read as "no limits".
    host.fail(`The limits could not be loaded: ${error.message}.`, {
      retry: () => window.location.reload(),
    });
    return null;
  }
  if (!bundle || !Array.isArray(bundle.curves) || !bundle.curves.length) {
    host.fail('This plot has no curves in the Atlas data, so there is nothing to draw.');
    return null;
  }
  // Every point must be a finite number in the plot's units, or the figure would lie.
  for (const row of bundle.curves) {
    const points = row.type === 'limit_marker' ? [[row.point.x, row.point.y]] : row.points;
    const unitsOk = row.columns && row.columns.x.unit === bundle.x.unit && row.columns.y.unit === bundle.y.unit;
    if (!unitsOk || points.some((p) => !(Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[0] > 0 && p[1] > 0))) {
      host.fail(`The data of “${row.label}” is not made of finite positive numbers in ${unitText(bundle.x.unit)} and ${unitText(bundle.y.unit)}, so the plot is not drawn.`);
      return null;
    }
  }

  const model = buildModel(bundle);
  const link = (route, text) => {
    const a = h('a', { class: 'entity-link', href: routeHref(route) }, text);
    a.addEventListener('click', (event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      ctx.navigate({ entity: route });
    });
    return a;
  };
  const external = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
  const recordRoute = (id) => ({ type: id.split(':')[0], slug: id.split(':')[1] });
  // Results live in their own (already fetched) bundle, not in atlas.json: a name that cannot be
  // found is shown as its id, never as a blank.
  let resultsById = new Map();
  try {
    resultsById = (await loader.getResults()).byId;
  } catch (error) {
    window.console.error(error);
  }
  const nameOf = (id) => {
    const record = ctx.index.get(id) || resultsById.get(id);
    return record ? readableText(record.name || record.title || id) : id;
  };
  const swatchOf = (one, width = 30) => s('svg', {
    class: `lm-swatch ${one.className}`, width, height: 14, viewBox: '0 0 30 14', 'aria-hidden': 'true', focusable: 'false',
  }, one.isMarker
    ? s('path', { class: 'lm-diamond', d: 'M15,1L22,7L15,13L8,7Z' })
    : [s('path', { class: 'lm-line', d: 'M1,7L29,7' }), s('circle', { class: 'lm-dot', cx: 15, cy: 7, r: 3 })]);

  host.setSubtitle(bundle.title);

  // ---- the lede
  const lede = h('p', { class: 'lm-lede' }, 'No experiment has found a WIMP. Each line shows what one search has ruled out: everything above it.');
  // What a limit means in full stands in "How to read it", under the plot.
  const meaning = 'A dark-matter search can constrain a model without detecting a WIMP. At each mass, a model whose spin-independent cross section on a nucleon is above the published upper-limit line is excluded at 90% confidence under that result’s assumptions. A point below the line is not excluded by that result; this is not a detection. The lines are the numbers the collaborations published; nothing here is fitted or smoothed. ';

  // ---- the legend (also the way to pick one series out of the others)
  const legend = h('div', { class: 'lm-legend', role: 'group', 'aria-label': 'Curves: press one to pick it out' },
    model.series.map((one) => h('button', { type: 'button', class: 'lm-chip', 'aria-pressed': 'false', 'data-slug': one.slug, title: one.label }, [
      swatchOf(one), h('span', { class: 'lm-chip-label' }, one.short),
    ])));
  const plotWrap = h('div', { class: 'lm-plot' });
  const readout = h('p', { class: 'lm-readout', 'aria-live': 'off' },
    'Move over the plot, or tap it, to read the nearest point. With a keyboard, Tab to a curve and use the arrow keys to move along its points.');
  const probeKey = h('p', { class:'lm-probe-key' }, '○ Selected published LZ limit · △ Hypothetical model point (exercise only)');
  probeKey.hidden = true;
  const figure = h('figure', { class: 'lm-figure' }, [
    plotWrap, legend, readout, probeKey,
    h('figcaption', { class: 'lm-caption' }, [
      h('strong', {}, 'How to read it. '),
      meaning,
      'Both axes are logarithmic. The region above a line is excluded at 90% confidence by that result; a lower curve excludes more. Each experiment has one colour; a dashed curve is one that the same experiment has since improved on. ',
      'Hollow diamonds are not curves: each marks the one number a paper states, for papers whose limit curve is not on HEPData. That is the lowest point of its limit, except where the name gives another mass.',
    ]),
  ]);

  // ---- the lowest point of each series
  const stats = h('dl', { class: 'lm-stats' }, model.series.map((one) => h('div', { class: `lm-stat ${one.className}` }, [
    h('dt', {}, one.isMarker ? one.label : `${one.label}: lowest point`),
    h('dd', {}, [
      h('span', { class: 'lm-stat-value' }, `${sci(one.lowest[1])} ${unitText(bundle.y.unit)}`),
      h('span', { class: 'lm-stat-note' }, `at ${massText(one.lowest[0])} ${unitText(bundle.x.unit)}${one.isMarker ? (one.isMinimum ? ' · the lowest point, as its paper states it' : ' · as its paper states it, not the lowest point of its limit') : ` · of ${one.points.length} published points`}`),
    ]),
  ])));

  // ---- the citations
  const citation = (one) => {
    const row = one.row;
    const rows = [];
    rows.push(['Experiment', link(recordRoute(row.experiment_id), nameOf(row.experiment_id))]);
    if (row.result_id) rows.push(['Result in the Atlas', link(recordRoute(row.result_id), nameOf(row.result_id))]);
    const paper = row.paper || {};
    const paperLinks = [];
    if (paper.arxiv) paperLinks.push(external(`https://arxiv.org/abs/${paper.arxiv}`, `arXiv:${paper.arxiv}`));
    if (paper.doi) paperLinks.push(external(`https://doi.org/${paper.doi}`, `DOI ${paper.doi}`));
    rows.push(['Paper', [paper.title ? `${paper.title}. ` : '', paper.journal ? `${paper.journal}. ` : '', ...paperLinks.flatMap((a, i) => (i ? [' · ', a] : [a]))]]);
    rows.push(['Confidence level', row.confidence_level.display]);
    if (one.isMarker) {
      rows.push(['Why a diamond', row.hepdata_note]);
      rows.push(['What the paper says', h('blockquote', { class: 'lm-quote' }, `“${row.quote}”`)]);
      rows.push(['Where', `${row.locator}. Taken from the Atlas record named above; not read again for this page.`]);
      rows.push(['The point', `${massText(row.point.x)} ${unitText(row.columns.x.unit)}, ${sci(row.point.y)} ${unitText(row.columns.y.unit)}`]);
    } else {
      const hd = row.hepdata;
      rows.push(['HEPData record', [external(hd.record_url, hd.record_url.replace('https://www.', '')), ` · version ${hd.version} · ${hd.license}`]]);
      rows.push(['Table', [`“${hd.table}” · `, external(`https://doi.org/${hd.table_doi}`, `DOI ${hd.table_doi}`)]]);
      rows.push(['Columns used', `${row.columns.x.name} → ${unitText(row.columns.x.unit)} (x); ${row.columns.y.name} → ${unitText(row.columns.y.unit)} (y)`]);
      rows.push(['Points', `${row.points.length} of the table’s ${hd.rows} rows${row.thinned ? ', thinned' : ', not thinned'}`]);
    }
    return h('article', { class: `lm-cite ${one.className}` }, [
      h('h4', {}, [swatchOf(one, 24), ` ${one.label}`]),
      h('dl', { class: 'lm-cite-list' }, rows.flatMap(([key, value]) => [h('dt', {}, key), h('dd', {}, value)])),
    ]);
  };
  const cites = h('section', { class: 'lm-cites', 'aria-labelledby': 'lm-cites-h' }, [
    h('h3', { id: 'lm-cites-h' }, 'Where each line comes from'),
    ...model.series.map(citation),
  ]);

  // ---- the numbers, per series
  const numbers = h('section', { class: 'lm-numbers', 'aria-labelledby': 'lm-numbers-h' }, [
    h('h3', { id: 'lm-numbers-h' }, 'The numbers'),
    h('p', { class: 'lm-numbers-note' }, `Every plotted point, in ${unitText(bundle.x.unit)} and ${unitText(bundle.y.unit)}, exactly as stored.`),
    ...model.series.map((one) => h('details', { class: 'lm-data' }, [
      h('summary', {}, `${one.label} · ${one.points.length} point${one.points.length === 1 ? '' : 's'}`),
      h('div', { class: 'lm-table-scroll' }, h('table', { class: 'lm-table' }, [
        h('caption', {}, `${one.label}: ${one.row.quantity}`),
        h('thead', {}, h('tr', {}, [
          h('th', { scope: 'col' }, `${bundle.x.label} (${unitText(bundle.x.unit)})`),
          h('th', { scope: 'col' }, `${!one.isMarker ? one.row.columns.y.name : one.isMinimum ? 'Published minimum' : 'Published value'} (${unitText(bundle.y.unit)})`),
        ])),
        h('tbody', {}, one.points.map(([x, y]) => h('tr', {}, [h('td', { class: 'lm-num' }, String(x)), h('td', { class: 'lm-num' }, String(y))]))),
      ])),
    ])),
  ]);

  const pilot = bundle.curves.find(row => row.slug === LIMIT_PROBE_SLUG);
  const probe = pilot ? createLimitProbe({ row:pilot, value:ctx.wimpProbe, host,
    onChange() { probeKey.hidden = !probe.comparison; draw(); host.exportChanged?.(); },
    onLocate(comparison) {
      const series = model.series.find(one => one.slug === LIMIT_PROBE_SLUG);
      const at = series.points.findIndex(point => point[0] === comparison.massGeV);
      const dot = plotWrap.querySelector(`.lm-series[data-slug="${LIMIT_PROBE_SLUG}"]`)?.querySelectorAll('.lm-dot')[at];
      if (dot) { dot.focus(); dot.scrollIntoView({ block:'center' }); }
    },
  }) : null;
  probeKey.hidden = !probe?.comparison;
  host.body.append(lede, figure);
  if (probe) host.body.append(probe.element);
  host.body.append(stats, cites, numbers);
  fillMethod(host.method, { bundle, model });
  // "Export image": the plot, and under it the legend as an SVG made for the call.
  host.setExporter(() => {
    const svg = plotWrap.querySelector('svg.lm-svg');
    if (!svg) return { figures: [] };
    const holder = h('div', { class: 'export-holder', 'aria-hidden': 'true' });
    const legendSvg = legendFigure(model.series, Math.floor(svg.getBoundingClientRect().width), probe?.comparison);
    holder.append(legendSvg);
    document.body.append(holder);
    return { figures: [legendSvg, svg], layout: 'column', notes:probe?.exportNotes() || [], release: () => holder.remove() };
  });

  // ---- draw, and keep drawing as the stage resizes
  let focused = null;
  let lastEntry = null;
  let frame = 0;
  const describe = (entry) => {
    const { one, point } = entry;
    return `${one.label}: ${massText(point[0])} ${unitText(bundle.x.unit)}, ${sci(point[1])} ${unitText(bundle.y.unit)} (${one.kind}).`;
  };
  const applyFocus = () => {
    figure.dataset.focus = focused || '';
    for (const chip of legend.querySelectorAll('.lm-chip')) chip.setAttribute('aria-pressed', chip.dataset.slug === focused ? 'true' : 'false');
    // Picking one series out dims the others (the legend's chips, the lines and the labels).
    for (const el of figure.querySelectorAll('.lm-series, .lm-label, .lm-leader')) {
      el.classList.toggle('is-dim', !!focused && el.dataset.slug !== focused);
    }
  };
  function draw() {
    const width = Math.floor(plotWrap.clientWidth || 0);
    if (width < 280) return;
    const drawn = drawPlot(model, bundle, width, probe?.comparison);
    plotWrap.replaceChildren(drawn.svg);
    const { hit, cross, overlay } = drawn;
    const nearest = (event) => {
      const box = drawn.svg.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * drawn.width;
      const y = ((event.clientY - box.top) / box.height) * drawn.height;
      let best = null;
      let bestD = Infinity;
      for (const entry of hit) {
        if (focused && entry.one.slug !== focused) continue;
        const d = (entry.px - x) ** 2 + (entry.py - y) ** 2;
        if (d < bestD) { bestD = d; best = entry; }
      }
      return best;
    };
    const show = (entry) => {
      lastEntry = { one: entry.one, point: entry.point };
      cross.setAttribute('visibility', 'visible');
      cross.setAttribute('transform', `translate(${entry.px.toFixed(1)} ${entry.py.toFixed(1)})`);
      cross.setAttribute('class', `lm-cross ${entry.one.className}`);
      readout.textContent = describe(entry);
    };
    // The keyboard: every point is focusable, named by what it is, and a curve is one tab stop (its
    // first point) with the arrow keys moving along it, Home and End to its ends, Enter to hear it
    // again: a screen reader or a keyboard reaches the numbers the pointer reads off the plot.
    const bySeries = new Map();
    for (const entry of hit) {
      if (!bySeries.has(entry.one.slug)) bySeries.set(entry.one.slug, []);
      bySeries.get(entry.one.slug).push(entry);
    }
    for (const entries of bySeries.values()) {
      entries.forEach((entry, i) => {
        const { el } = entry;
        el.setAttribute('tabindex', i === 0 ? '0' : '-1');
        el.setAttribute('role', 'img');
        el.setAttribute('aria-label', describe(entry));
        el.addEventListener('focus', () => show(entry));
        el.addEventListener('blur', () => { if (!el.matches(':hover')) cross.setAttribute('visibility', 'hidden'); });
        el.addEventListener('keydown', (event) => {
          const target = {
            ArrowRight: entries[i + 1], ArrowUp: entries[i + 1], ArrowLeft: entries[i - 1], ArrowDown: entries[i - 1],
            Home: entries[0], End: entries[entries.length - 1],
          }[event.key];
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            host.announce(describe(entry));
            return;
          }
          if (!target) return;
          event.preventDefault();
          for (const other of entries) other.el.setAttribute('tabindex', other === target ? '0' : '-1');
          target.el.focus();
        });
      });
    }
    overlay.addEventListener('pointermove', (event) => { const entry = nearest(event); if (entry) show(entry); });
    overlay.addEventListener('pointerdown', (event) => {
      const entry = nearest(event);
      if (!entry) return;
      show(entry);
      host.announce(describe(entry));
    });
    overlay.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse') cross.setAttribute('visibility', 'hidden');
    });
    applyFocus();
    // A resize redraws the figure; the point the reader was reading stays on screen.
    if (lastEntry) {
      const again = hit.find((entry) => entry.one.slug === lastEntry.one.slug && entry.point === lastEntry.point);
      if (again) show(again);
    }
  }
  const redraw = () => {
    window.cancelAnimationFrame(frame);
    frame = window.requestAnimationFrame(draw);
  };
  legend.addEventListener('click', (event) => {
    const chip = event.target.closest('.lm-chip');
    if (!chip) return;
    focused = focused === chip.dataset.slug ? null : chip.dataset.slug;
    applyFocus();
  });
  let observer = null;
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(redraw);
    observer.observe(plotWrap);
  }
  draw();
  window.requestAnimationFrame(draw);

  host.announce(`${WORKING_TITLE}: ${bundle.title}. ${model.series.length} results are drawn, ${model.series.filter((one) => !one.isMarker).length} as curves.`);

  return {
    update(next) { probe?.update(next.wimpProbe); },
    destroy() {
      window.cancelAnimationFrame(frame);
      if (observer) observer.disconnect();
      probe?.destroy();
    },
  };
}

// ----------------------------------------------------------- the method disclosure
function fillMethod(el, { bundle, model }) {
  const curves = model.series.filter((one) => !one.isMarker);
  const markers = model.series.filter((one) => one.isMarker);
  const maxPoints = Math.max(...curves.map((one) => one.points.length));
  const fileRows = model.series.map((one) => {
    const row = one.row;
    return h('tr', {}, [
      h('th', { scope: 'row' }, one.label),
      h('td', {}, one.isMarker ? `a ${one.kind} (no HEPData table)` : `HEPData ins${row.hepdata.inspire_id}, “${row.hepdata.table}”`),
      h('td', {}, one.isMarker ? 'the quoted value' : `${row.columns.x.name}, ${row.columns.y.name}`),
      h('td', { class: 'lm-num' }, one.isMarker ? '1' : `${row.points.length} of ${row.hepdata.rows}`),
      h('td', {}, one.isMarker ? 'not applicable' : `${row.hepdata.retrieved}; sha-256 ${row.hepdata.table_sha256.slice(0, 12)}…`),
      h('td', {}, `data/atlas/limits/${row.slug}.json`),
    ]);
  });
  el.replaceChildren(
    h('p', { class: 'bs-method-intro' }, [
      'Each published curve is a table copied from HEPData, the open repository of published numbers, where it is licensed CC0. The optional exercise multiplies an exact LZ table limit by the chosen factor to make a hypothetical point; that triangle is not published data. ',
      'the Atlas stores the points in a small file of its own, with the record, the table, the DOIs, the confidence level, the exact columns and the units, ',
      'and its validator refuses a file whose points are not finite positive numbers in the plot’s units.',
    ]),
    h('h3', {}, 'Inputs'),
    h('div', { class: 'lm-table-scroll' }, h('table', { class: 'lm-table' }, [
      h('caption', {}, 'The data files behind the figure'),
      h('thead', {}, h('tr', {}, ['Series', 'Source', 'Columns used', 'Points kept', 'Fetched', 'File'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, fileRows),
    ])),
    h('h3', {}, 'What is drawn'),
    h('ul', { class: 'bs-method-list' }, [
      h('li', {}, `Axes: ${bundle.x.label.toLowerCase()} in ${unitText(bundle.x.unit)} against the ${bundle.y.label.toLowerCase()} in ${unitText(bundle.y.unit)}, both logarithmic (base 10). A point is drawn at (log₁₀ x, log₁₀ y); the figure applies no other transformation.`),
      h('li', {}, 'A curve is its published points joined by straight segments on the logarithmic axes. Between two points the table does not say what the limit is; the segment is a guide to the eye, not a measurement.'),
      h('li', {}, 'The tinted region above a line is what that result excludes at the stated confidence level. Regions of different results overlap, so the most excluded area is the darkest.'),
      h('li', {}, 'Each limit rests on its own paper’s assumptions (the dark-matter halo, the nuclear physics of spin-independent scattering, the statistical method). They are not restated here: read them in the paper cited under the figure.'),
    ]),
    h('h3', {}, 'Units'),
    h('p', {}, [
      'HEPData’s column headers carry names but no units. The units are fixed by a check on every curve: the number its paper quotes, with its unit (cm² at a stated mass in GeV/c²), equals the table’s lowest value in the plotted column at that mass. ',
      ...curves.map((one) => `${one.label}: the paper’s ${sci(one.row.units_check.value, 2)} cm² at ${massText(one.row.units_check.mass)} GeV/c² is the table’s ${sci(one.lowest[1], 4)} at ${massText(one.lowest[0])}. `),
    ]),
    h('h3', {}, 'Thinning'),
    h('p', {}, `No curve is thinned: the longest has ${maxPoints} points, under the 300 the Atlas keeps. A longer table would be thinned, its data file would say so (thinned: true, with the table’s own row count), and this section would state it.`),
    h('h3', {}, 'What is not drawn, and why'),
    h('ul', { class: 'bs-method-list' }, [
      h('li', {}, markers.length
        ? `${markers.map((one) => one.short.replace(/ \([^)]*\)$/, '')).join(', ')}: no limit curve is drawn because none was found in HEPData. Each entry under “Where each line comes from” says when and how it was searched for. The diamonds are the one number each paper states. They are not curves, and they do not say that nothing better was published.`
        : 'Every result with a published curve is drawn.'),
      h('li', {}, 'The neutrino “fog” (the floor where solar, atmospheric and supernova neutrinos begin to mimic a WIMP) is not drawn. It would be drawn only from a published curve obtained the same way, from a HEPData table with its record and DOI; no such table is in HEPData, so the Atlas leaves it out rather than redraw it from a figure.'),
      h('li', {}, 'Other limits (spin-dependent, other detectors, other runs of the same experiments) are not on this plot: it shows what the Atlas has sourced, which is a part of the field and not all of it.'),
    ]),
    h('h3', {}, 'Licence'),
    h('p', {}, 'The HEPData tables are CC0 (public domain). The papers’ own text appears only where a quotation is marked.'),
  );
}
