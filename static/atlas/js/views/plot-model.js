// plot-model.js — pure: one panel of a plot bundle (hepgraph/atlas/plots.py, A33) as the
// marks to draw, the words for each of them, the table rows, the CSV and the citation.
// No DOM, so tests/test_atlas_plot_view.py runs it under Node.
//
// Nothing here computes a value.  A number on screen is the paper's own, as printed where
// the record keeps it (`as_written`), else the stored number; the only arithmetic is the
// build's (the bar in quadrature, a stated conversion) and the axis offset.

import { formatNumber, logTicks, powerOfTen, superscript } from './chart.js';
import { buildCsv } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';

export const SHAPES = ['circle', 'square', 'diamond', 'triangle', 'triangle-down', 'pentagon', 'hexagon'];
export const DASHES = [null, '8 4', '2 3', '10 3 2 3', '16 5', '4 2 1 2', '1 5'];
const ALLOWED_DASH = '2 6';
const CROWDED = 10;
const LINE_DASH = '12 6';

/** `[after the number, in an axis title]` for each unit of schema.PLOT_UNITS. */
export const UNIT_TEXT = {
  '': ['', ''],
  '10^-3 eV^2': ['× 10⁻³ eV²', '10⁻³ eV²'],
  '10^-5 eV^2': ['× 10⁻⁵ eV²', '10⁻⁵ eV²'],
  yr: ['years', 'years'],
  eV: ['eV', 'eV'],
  fm: ['fm', 'fm'],
  MeV: ['MeV', 'MeV'],
  GeV: ['GeV', 'GeV'],
  'GeV^-1': ['GeV⁻¹', 'GeV⁻¹'],
  'eV^2': ['eV²', 'eV²'],
  'cm^2': ['cm²', 'cm²'],
  'e cm': ['e·cm', 'e·cm'],
  'GeV/c^2': ['GeV/c²', 'GeV/c²'],
  '10^-11': ['× 10⁻¹¹', '10⁻¹¹'],
  ppm: ['ppm', 'ppm'],
  '10^-10': ['× 10⁻¹⁰', '10⁻¹⁰'],
  '10^-9': ['× 10⁻⁹', '10⁻⁹'],
  s: ['s', 's'],
  '10^6 cm^-2 s^-1': ['× 10⁶ cm⁻² s⁻¹', '10⁶ cm⁻² s⁻¹'],
  SNU: ['SNU', 'SNU'],
  '%': ['%', '%'],
};

const join = (...parts) => parts.filter(Boolean).join(' ');

/** A stored number: `3.8 × 10²⁶` outside everyday sizes. With `digits`, a number worked
 * out from a printed one keeps as many significant digits as that one has. */
export function formatValue(value, digits) {
  if (value === 0) return '0';
  // A long whole number (aμ × 10¹¹) reads as papers print it, not as a power of ten.
  if (Math.abs(value) >= 1e7 && Math.abs(value) < 1e10 && String(value).length <= 13) {
    const [whole, part] = String(value).split('.');
    return [whole.replace(/\B(?=(\d{3})+$)/g, ' '), part].filter(Boolean).join('.');
  }
  if (digits) {
    const [mantissa, exponent] = value.toExponential(digits - 1).split('e').map((part, i) => (i ? Number(part) : part));
    if (Math.abs(value) >= 1e5 || Math.abs(value) < 1e-3) return `${mantissa} × 10${superscript(exponent)}`;
    return Number(value.toPrecision(digits)).toFixed(Math.max(0, digits - 1 - exponent));
  }
  const size = Math.abs(value);
  if (size >= 1e5 || size < 1e-3) {
    const exponent = Math.floor(Math.log10(size) + 1e-9);
    const mantissa = Number((value / 10 ** exponent).toPrecision(12));
    return mantissa === 1 ? `10${superscript(exponent)}` : `${mantissa} × 10${superscript(exponent)}`;
  }
  return String(Number(value.toPrecision(12)));
}

/** A number copied from a paper (TeX or PDF text) made readable, digits untouched. */
export function printedNumber(text) {
  return String(text)
    .replace(/\$/g, '')
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/\\(?:times|cdot)|×|·|(?<=\d)\s*x\s*(?=10)/g, ' × ')
    .replace(/10\^\{?\s*([+−-]?\d+)\s*\}?/g, (all, e) => `10${superscript(e.replace('−', '-'))}`)
    .replace(/× +10\s*([−-])(\d+)/g, (all, sign, e) => `× 10${superscript(`-${e}`)}`)
    // A power of ten whose raised digits the text of the paper lost ("5.6 × 1022" is 10²²),
    // and the same number in computer form ("1.8E24").
    .replace(/× +10([1-9]\d)(?!\d|[.,]\d)/g, (all, e) => `× 10${superscript(e)}`)
    .replace(/(?<=\d)E\+?(-?\d+)/g, (all, e) => ` × 10${superscript(e)}`)
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    // A gap left inside a number by a scanned page ("4 6" is 46). Groups of three digits
    // ("11 659 208") are how papers print long numbers, and stay.
    .replace(/(?<=\d) (?!\d{3}(?!\d))(?=\d)/g, '')
    .trim()
    // Five digits are written as one number ("80 360.2" and "80, 420" are 80360.2 and 80420), as the rest of a plot is.
    .replace(/^(\d{2}),? (\d{3})(?=(\.\d+)?($| ×| ±| [a-zA-Z(]))/, '$1$2');
}

/** How many significant digits a printed number has: at least two, so that a round "3"
 * does not turn a converted value into one digit. */
function printedDigits(text) {
  const mantissa = printedNumber(text).split('×')[0].replace(/[,\s]/g, '');
  const found = /\d*\.?\d+/.exec(mantissa);
  return found ? Math.min(12, Math.max(2, found[0].replace('.', '').replace(/^0+/, '').length)) : undefined;
}

/** The conversion of one coordinate: a history point has one, a plane point one per axis. */
const conversionOf = (point, axis) => (point.conversion?.rule ? point.conversion : point.conversion?.[axis]);

/** The model whose line a point is drawn on, where the paper prints no value of its own. */
export const modelOf = (point) => (point.conversion?.y?.rule === 'model-line' ? String(point.as_written_y) : null);

export function modelNote(point) {
  const model = modelOf(point);
  return model ? `The paper reports reaching the ${model} model’s line and prints no coupling value, so the bar is drawn on that line.` : null;
}

const CHANNELS = { 'four-lepton': '4ℓ', diphoton: 'γγ', hydrogen: 'H' };

const flat = (text) => text.replace(/²/g, '2').replace(/\^/g, '');

/** A printed number without a unit the paper wrote after it (`2.58 × 10⁻⁴⁷ cm2`): the unit
 * is said once, after it. */
function withoutUnit(text, unit) {
  if (!unit || !flat(text).endsWith(` ${flat(unit)}`)) return text;
  return text.slice(0, text.lastIndexOf(' '));
}

/** `value` of a point as the paper printed it; where it was converted, the stored number
 * with the printed number's digits. */
function printedValue(point, asWritten, number, unit, axis = 'y') {
  if (typeof asWritten !== 'string') return formatValue(number);
  return conversionOf(point, axis) ? formatValue(number, printedDigits(asWritten)) : withoutUnit(printedNumber(asWritten), unit);
}

function uncertaintyText(row, converted, value) {
  const text = String(row.as_written || '');
  // "0.1183(8)" counts in the last digits of the value: "± 0.0008", with the value's decimals.
  const decimals = /^\d+\.(\d+)$/.exec(String(value ?? '').trim());
  if (/^\(\d+\)$/.test(text.trim()) && decimals && !converted) return `± ${row.plus.toFixed(decimals[1].length)}`;
  const plus = /\+\s*\{?\s*(\d*\.?\d+)/.exec(text);
  const minus = /[-−]\s*\{?\s*(\d*\.?\d+)/.exec(text);
  if (plus && minus && !converted) return `+${plus[1]} −${minus[1]}`;
  const size = (number, printed) => formatValue(number, converted && printed ? printedDigits(printed[1]) : undefined);
  if (row.minus === row.plus) {
    if (row.plus === undefined) return '';
    const plain = /^\d*\.?\d+$/.test(text.trim()) && !converted;
    return `± ${plain ? text.trim() : size(row.plus, plus || /(\d*\.?\d+)/.exec(text))}`;
  }
  // A best fit may state one side only.
  return join(row.plus === undefined ? '' : `+${size(row.plus, plus)}`, row.minus === undefined ? '' : `−${size(row.minus, minus)}`);
}

function uncertaintiesText(point) {
  const rows = point.uncertainties || [];
  return rows.map((row) => {
    const name = row.type === 'total' && rows.length === 1 ? '' : `(${row.type})`;
    return join(uncertaintyText(row, !!point.conversion, point.as_written), name);
  }).join(' ');
}

/** `[lo, hi]` of a plane coordinate in words: null is "to the edge of the plot". */
function rangeText(value, written, point, unit, axis) {
  if (!Array.isArray(value)) return printedValue(point, written, value, unit, axis);
  const [lo, hi] = [0, 1].map((i) => (value[i] === null ? null : printedValue(point, (written || [])[i], value[i], unit, axis)));
  if (lo === null) return `up to ${hi}`;
  if (hi === null) return `${lo} and above`;
  return `${lo} to ${hi}`;
}

/** The name of the y quantity, without its unit. */
const axisName = (panel) => String(panel.y.label || '').replace(/\s*\([^()]*\)$/, '');

/** What a chosen value is of, or '' where the value's own words say it (a mixing plane): the
 * axis's name without its unit, except where that would read twice ("at most: less than") or
 * name another number (an axis with an offset). */
export function quantityName(panel) {
  if (String((panel.x || {}).label || '').startsWith('sin')) return '';
  if ((panel.x || {}).kind === 'year' && !panel.y.offset && !/at (least|most)/.test(panel.y.label)) return axisName(panel);
  return panel.y.compact ? panel.y.compact.replace(/\s*\([^()]*\)$/, '').replace(/,? at (least|most)$/, '') : panel.short;
}

/** A plane limit on a mixing: "sin²θ < 0.016 at 0.5 eV²", "Δm² < 0.4 eV² at sin²2θ = 1". */
function mixingLimit(point, panel, unit, xUnit) {
  const xName = panel.x.label;
  const yName = axisName(panel);
  const x = rangeText(point.x, point.as_written_x, point, xUnit, 'x');
  const at = (value, written, axis, name) => {
    if (!Array.isArray(value)) return join(printedValue(point, written, value, name, axis), name);
    const [lo, hi] = [0, 1].map((i) => (value[i] === null ? null : printedValue(point, (written || [])[i], value[i], name, axis)));
    if (lo === null) return join('up to', hi, name);
    return hi === null ? join(lo, name, 'and above') : join(lo, 'to', hi, name);
  };
  if (point.excluded === 'above' || point.excluded === 'below') {
    const sign = point.excluded === 'above' ? '<' : '>';
    return `${join(yName, sign, printedValue(point, point.as_written_y, point.y, unit, 'y'), unit)} at ${xName} = ${x}`;
  }
  const sign = point.excluded === 'left' ? '>' : '<';
  return `${join(xName, sign, x, xUnit)} at ${at(point.y, point.as_written_y, 'y', unit)}`;
}

export function valueText(point, panel) {
  const unit = UNIT_TEXT[point.unit]?.[0] ?? point.unit;
  const xUnit = UNIT_TEXT[(panel.x || {}).unit || '']?.[0] || '';
  const written = point.as_written;
  switch (point.kind) {
    case 'value':
      return join(printedValue(point, written, point.value, unit), uncertaintiesText(point), unit);
    case 'interval': {
      const [a, b] = Array.isArray(written) ? written : [];
      const range = join(`${printedValue(point, a, point.lo, unit)} to ${printedValue(point, b, point.hi, unit)}`, unit);
      return point.value === undefined ? range
        : `${range}, best fit ${printedValue(point, point.value_as_written, point.value, unit)}`;
    }
    case 'limit':
      return join(point.side === 'lower' ? 'more than' : 'less than', printedValue(point, written, point.value, unit), unit);
    case 'curve':
      return `${point.allowed ? 'Region' : 'Limit curve'} of ${point.segments.reduce((n, s) => n + s.length, 0)} points`;
    case 'bound': {
      const xName = String((panel.x || {}).label || '');
      if (xName.startsWith('sin')) return mixingLimit(point, panel, unit, xUnit);
      const model = modelOf(point);
      const y = model ? `the ${model} model’s line` : join(rangeText(point.y, point.as_written_y, point, unit, 'y'), unit);
      return `${y} at ${join(rangeText(point.x, point.as_written_x, point, xUnit, 'x'), xUnit)}`;
    }
    case 'best_fit': {
      const part = (axis, u, name) => {
        const bar = uncertaintyText({ ...axis, as_written: '' }, true);
        return join(printedValue(point, axis.as_written, axis.value, u, name), bar, u);
      };
      const xName = String((panel.x || {}).label || '');
      if (xName.startsWith('sin')) return `${axisName(panel)} = ${part(point.y, unit, 'y')}, ${xName} = ${part(point.x, xUnit, 'x')}`;
      return `${part(point.y, unit, 'y')} at ${part(point.x, xUnit, 'x')}`;
    }
    case 'line':
      return 'A theory’s line';
    default:
      return '';
  }
}

export function kindText(point, role) {
  const level = point.level?.display;
  const prefix = role === 'average' ? 'average' : role === 'prediction' ? 'prediction' : null;
  const name = {
    value: prefix || 'measured',
    interval: join(prefix, 'range'),
    limit: `${point.side === 'lower' ? 'lower' : 'upper'} limit`,
    curve: point.allowed ? 'region pointed to' : 'excluded region',
    bound: 'limit',
    best_fit: 'best fit',
    line: 'prediction',
  }[point.kind];
  const whole = [name, level, point.with_others ? 'fit with other experiments’ data' : null].filter(Boolean).join(', ');
  return point.channel ? `${whole}, one channel only` : whole;
}

function barNote(point) {
  if (point.bar_from === 'quadrature' && (point.uncertainties || []).length > 1) {
    return 'Bar: statistical and systematic, added in quadrature';
  }
  return point.level?.display || null;
}

/** "arXiv:1610.04802", else "doi:…". */
export function paperId(paper) {
  if (paper?.arxiv) return `arXiv:${paper.arxiv}`;
  return paper?.doi ? `doi:${paper.doi}` : '';
}

function yNumbers(item) {
  const p = item.point;
  if (item.plane) return [];
  return [p.value, ...(p.bar || [])].filter((v) => typeof v === 'number');
}

const median = (list) => {
  const sorted = list.slice().sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : 0;
};

/** What an automatic linear y axis spans: every value, and every bar end that is not far
 * longer than the rest (more than four times the median half bar): such a bar runs off the
 * plot and ends in a chevron, so that one early range does not flatten all the others. */
function linearExtent(items) {
  const half = (p) => (p.bar ? (p.bar[1] - p.bar[0]) / 2 : 0);
  const typical = median(items.map((i) => half(i.point)).filter((w) => w > 0));
  const numbers = [];
  let clipped = false;
  for (const { point } of items) {
    if (point.value !== undefined) numbers.push(point.value);
    if (!point.bar) continue;
    const short = !typical || half(point) <= 4 * typical;
    const middle = point.value ?? (point.bar[0] + point.bar[1]) / 2;
    if (point.value === undefined) numbers.push(middle);
    for (const end of point.bar) {
      if (short || Math.abs(end - middle) <= 4 * typical) numbers.push(end);
      else clipped = true;
    }
  }
  return { numbers, clipped };
}

function linearDomain(numbers) {
  if (!numbers.length) return [0, 1];
  const min = Math.min(...numbers);
  const max = Math.max(...numbers);
  const pad = (max - min) * 0.08 || Math.abs(max) * 0.08 || 1;
  if (min >= 0 && min <= 0.2 * max) return [0, max + pad];
  return [min >= 0 ? Math.max(0, min - pad) : min - pad, max + pad];
}

/** Whole decades around the numbers, with `room` (a part of a decade) kept free at either
 * end: a history plot's limits carry arrows. */
function logDomain(numbers, room = 0.25) {
  const positive = numbers.filter((v) => v > 0);
  if (!positive.length) return [1, 10];
  const min = Math.log10(Math.min(...positive));
  const max = Math.log10(Math.max(...positive));
  let lo = Math.floor(min + 1e-9);
  let hi = Math.ceil(max - 1e-9);
  if (min - lo < room) lo -= 1;
  if (hi - max < room) hi += 1;
  if (hi <= lo) hi = lo + 1;
  return [Number(`1e${lo}`), Number(`1e${hi}`)];
}

function yearTicks([lo, hi], most) {
  const step = [1, 2, 5, 10, 20, 50].find((s) => (hi - lo) / s <= most) || 100;
  const ticks = [];
  for (let year = Math.ceil(lo / step) * step; year <= hi; year += step) ticks.push(year);
  return ticks;
}

function decadeTicks(domain, most) {
  const major = logTicks(...domain).major;
  const step = Math.max(1, Math.ceil(major.length / most));
  return major.filter((t) => t.exponent % step === 0).map((t) => t.value);
}

const powerLabel = (value) => {
  const exponent = Math.round(Math.log10(value));
  return Math.abs(exponent) >= 4 ? powerOfTen(exponent) : formatNumber(value);
};

function lineSegments(point) {
  const law = point.power_law;
  const at = (x) => (law ? law.coefficient * x ** law.exponent
    : 10 ** (point.slope * Math.log10(x) + point.intercept_log10));
  return [point.x_range.map((x) => [x, at(x)])];
}

/** A bundle as its records are: the build leaves out what follows from the rest of the file
 * (hepgraph/atlas/plots.py `pack`), and this puts it back. A field that is there stays. */
export function filledBundle(bundle) {
  const papers = Object.fromEntries(Object.entries(bundle.papers).map(([slug, row]) => {
    const own = { title: row.paper?.title, url: `https://arxiv.org/abs/${row.paper?.arxiv}` };
    const sources = (row.sources || []).map((s) => ({ ...own, ...(typeof s === 'string' ? { id: s } : s) }));
    return [slug, { role: 'data', date_kind: 'preprint', ...row, sources }];
  }));
  const filled = (panel) => (point) => {
    const [from, key] = point.id.split('#');
    const sources = (papers[from]?.sources || []).map((s) => s.id);
    return { from, key, unit: panel.y.unit, confidence: 'verified', bar_from: 'none', sources, ...point };
  };
  const panels = bundle.panels.map((panel) => (!panel.points ? panel
    : { ...panel, points: panel.points.map(filled(panel)), not_drawn: (panel.not_drawn || []).map(filled(panel)) }));
  return { ...bundle, panels, papers };
}

/** One panel: `{ panel, items, notDrawn, papers, … }` from a bundle that holds its points. */
export function buildModel(written, panelId) {
  const bundle = filledBundle(written);
  const panel = bundle.panels.find((p) => p.id === (panelId || bundle.default_panel));
  if (!panel || !panel.points) return null;
  const history = panel.x.kind === 'year';
  const series = new Map(panel.series.map((row, index) => [row.id, { ...row, index }]));

  const item = (point) => {
    const paper = bundle.papers[point.from] || {};
    const row = series.get(point.series) || { id: point.series, label: point.series, style: null, index: 99 };
    const style = Number.isInteger(row.style) ? row.style : null;
    let kind = 'point';
    if (history && paper.role !== 'data' && (point.kind === 'value' || point.kind === 'interval')) kind = 'band';
    else if (point.kind === 'curve' || point.kind === 'line') kind = 'curve';
    else if (point.kind === 'bound') kind = 'bound';
    const year = point.year ? Math.floor(point.year) : null;
    // A theory's line is named by its model: two lines of one paper would read alike.
    const model = point.kind === 'line' && /^(ksvz|dfsz)$/.test(point.key) ? point.key.toUpperCase() : null;
    // `tag` tells two marks of one paper apart ("SNO 2011, all solar").
    // `quantity` says that a mark is not quite the axis's own quantity (Δm²₃₁ among Δm²₃₂).
    const tagged = (text) => `${point.tag ? `${text}, ${point.tag}` : text}${point.quantity ? ` (${point.quantity})` : ''}`;
    const channel = CHANNELS[point.channel];
    const short = paper.short_label || paper.label || point.from;
    // One channel's result says which in its name.
    const named = channel && !short.includes(channel) && !point.tag ? short.replace(/( \d{4})?$/, ` ${channel}$1`) : short;
    const name = model || tagged(named);
    const text = point.draw === false ? '' : valueText(point, panel);
    return {
      id: point.id, kind, point, paper, plane: !history, series: row, style, year, name,
      fullName: model ? `${model} model, from ${paper.label || paper.short_label}` : tagged(paper.label || paper.short_label || name), date: paper.date || null,
      tone: style === null ? 'plain' : `s${style}`,
      shape: style === null ? 'circle' : SHAPES[style],
      star: row.id === 'gallium' ? 'star4' : 'star',
      hollow: !!point.superseded_by || point.kind === 'best_fit',
      superseded: !!point.superseded_by,
      valueText: text, kindText: point.draw === false ? '' : kindText(point, paper.role),
    };
  };
  const bySeries = (a, b) => (a.series.index - b.series.index) || ((a.point.year || 0) - (b.point.year || 0))
    || a.id.localeCompare(b.id);
  const items = panel.points.map(item).sort(bySeries);
  const notDrawn = (panel.not_drawn || []).map(item).sort(bySeries);
  return {
    plot: bundle.plot, title: bundle.title, version: bundle.version, fullPage: bundle.full_page,
    panel, panelId: panel.id, history, items, notDrawn,
    panelName: panel.id === 'main' ? bundle.title : `${bundle.title}: ${panel.title}`,
  };
}

const whenText = (entry) => (entry.year ? `${entry.name} (${entry.year})` : entry.name);

export const ariaText = (entry) => `${whenText(entry)}: ${entry.valueText}. ${entry.kindText}`
  + `${entry.superseded ? ', replaced by a later result' : ''}.`;

const WITH_OTHERS = 'A fit that also uses other experiments’ data';
const NO_BAR = 'No bar: the uncertainty is not drawn here, not zero';
const ninety = (point) => point.level?.value === 0.9 && !!point.bar;

/** Whether a mark of a history panel lacks the bar that its neighbours have. */
const unbarred = (model, entry) => model.history && entry.kind === 'point' && entry.point.kind === 'value' && !entry.point.bar
  && model.items.some((other) => other.kind === 'point' && other.point.bar);

export const tipLines = (entry, noBar = false) => [...new Set([
  entry.name.includes(String(entry.year)) ? entry.name : whenText(entry),
  entry.point.quantity ? `${entry.point.quantity} = ${entry.valueText}` : entry.valueText,
  barNote(entry.point) || entry.kindText,
  ...(entry.point.with_others ? [WITH_OTHERS] : []),
  ...(noBar ? [NO_BAR] : []),
  'Click for the source',
])];

/** The axes' domains, and whether a far longer bar was left to run off the plot. */
export function domains(model) {
  const { panel, items, history } = model;
  const offset = panel.y.offset || 0;
  let x;
  let y;
  let clipped = false;
  if (history) {
    const years = items.map((i) => i.point.year).filter(Boolean);
    x = years.length ? [Math.floor(Math.min(...years)) - 1, Math.floor(Math.max(...years)) + 2] : [2000, 2001];
    if (panel.y.kind === 'log') y = logDomain(items.flatMap(yNumbers));
    else {
      const extent = linearExtent(items);
      clipped = extent.clipped;
      y = linearDomain(extent.numbers.map((v) => v - offset));
    }
  } else {
    const xs = [];
    const ys = [];
    for (const { point } of items) {
      if (point.segments || point.kind === 'line') {
        for (const [a, b] of (point.segments || lineSegments(point)).flat()) { xs.push(a); ys.push(b); }
      } else if (point.kind === 'bound') {
        xs.push(...[point.x].flat().filter((v) => v !== null));
        ys.push(...[point.y].flat().filter((v) => v !== null));
      } else if (point.kind === 'best_fit') {
        xs.push(point.x.value);
        ys.push(point.y.value);
      }
    }
    x = panel.x.kind === 'log' ? logDomain(xs, 0) : linearDomain(xs);
    y = panel.y.kind === 'log' ? logDomain(ys, 0) : linearDomain(ys);
  }
  return { x: panel.x.domain || x, y: panel.y.domain || y, clipped };
}

/** The y title on a narrow chart: the axis's own where that is short (`sin²θ₂₃` is not to be
 * cut to `θ₂₃`, which names another number), else the panel's short name with the unit. */
function shortAxisTitle(panel) {
  if (panel.y.compact) return panel.y.compact;
  if (panel.y.offset || panel.y.label.length <= 24) return panel.y.label;
  const unit = UNIT_TEXT[panel.y.unit]?.[1];
  return unit ? `${panel.short} (${unit})` : panel.short;
}

/** How far a mark is moved sideways, as a part of the year axis, when two would hide one
 * another. Under the one part in a hundred a mark may stand from its value. */
export const DODGE = 0.006;

/** Marks of a history plot whose year and height (or bars) all but coincide are set a
 * little apart sideways, earlier one to the left: `Map(id -> years to add)`. */
export function dodges(model) {
  const moved = new Map();
  if (!model.history) return moved;
  const { x, y } = domains(model);
  const offset = model.panel.y.offset || 0;
  const log = model.panel.y.kind === 'log';
  const place = (v) => {
    const [lo, hi] = log ? y.map(Math.log10) : y;
    return ((log ? Math.log10(v) : v - offset) - lo) / (hi - lo);
  };
  const extent = ({ point }) => {
    const values = point.bar || [point.value];
    return [place(values[0]) - 0.012, place(values[values.length - 1]) + 0.012];
  };
  const list = model.items.filter((i) => i.kind === 'point').sort((a, b) => (a.point.year - b.point.year) || a.id.localeCompare(b.id));
  const groups = [];
  for (const entry of list) {
    const [lo, hi] = extent(entry);
    const near = groups.find((group) => group.some((other) => {
      const [a, b] = extent(other);
      const close = Math.abs(entry.point.year - other.point.year) < 2 * DODGE * (x[1] - x[0]);
      const sameMark = entry.point.value !== undefined && other.point.value !== undefined
        && Math.abs(place(entry.point.value) - place(other.point.value)) < 0.04;
      const sameBar = !!entry.point.bar && !!other.point.bar && lo < b && a < hi;
      return close && (sameMark || sameBar);
    }));
    if (near) near.push(entry);
    else groups.push([entry]);
  }
  for (const group of groups.filter((g) => g.length > 1)) {
    group.forEach((entry, i) => moved.set(entry.id, (i / (group.length - 1) * 2 - 1) * DODGE * (x[1] - x[0])));
  }
  return moved;
}

/** The mark of one entry, in chart.js's words, with the list of spec it belongs to. */
function mark(entry, offset, { shift = 0, labelled = true, noBar = false } = {}) {
  const { point } = entry;
  const base = {
    id: point.id, series: entry.series.id, tone: entry.tone, label: labelled ? entry.name : undefined,
    aria: `${ariaText(entry)}${noBar ? ` ${NO_BAR}.` : ''}`, tip: tipLines(entry, noBar),
  };
  const less = (value) => (value === undefined ? value : value - offset);
  const bar = point.bar ? point.bar.map(less) : undefined;
  if (entry.kind === 'band') {
    const centre = less(point.value);
    return ['bands', {
      ...base,
      x: point.span === 'from_date' ? [point.year, null] : null,
      y: bar || [centre, centre], line: centre,
      hatched: entry.paper.role === 'prediction',
    }];
  }
  if (entry.kind === 'curve') {
    const isLine = point.kind === 'line';
    return ['curves', {
      ...base,
      replaced: entry.superseded,
      priority: (point.priority || 0) * 10,
      segments: isLine ? lineSegments(point) : point.segments,
      excluded: isLine || point.allowed ? null : point.excluded,
      dash: isLine ? LINE_DASH : point.allowed ? ALLOWED_DASH : DASHES[entry.style ?? 0],
    }];
  }
  if (entry.kind === 'bound') {
    return ['bounds', {
      ...base, priority: (point.priority || 0) * 10, x: point.x, y: point.y, excluded: point.excluded, shape: entry.shape, hollow: entry.superseded,
      replaced: entry.superseded,
    }];
  }
  const out = {
    ...base, hollow: entry.hollow, shape: entry.shape, role: 'button',
    // Current results are labelled first; a replaced one only where there is room.
    priority: (point.priority || 0) * 10 + (entry.superseded ? 0 : 5),
    ...(point.channel ? { small: true } : {}),
    ...(point.with_others ? { core: true } : {}),
    ...(noBar ? { unbarred: true } : {}),
    ...(ninety(point) ? { wideCap: true } : {}),
  };
  if (point.kind === 'best_fit') {
    const range = (axis) => (axis.minus === undefined && axis.plus === undefined ? undefined
      : [axis.value - (axis.minus || 0), axis.value + (axis.plus || 0)]);
    return ['points', { ...out, x: point.x.value, y: point.y.value, xErr: range(point.x), yErr: range(point.y), shape: entry.star, ...(entry.superseded ? { replaced: true } : {}) }];
  }
  out.x = point.year + shift;
  out.y = point.value === undefined ? null : less(point.value);
  if (point.value === undefined) {
    out.shape = 'none';
    out.dash = DASHES[entry.style ?? 0] || undefined; // no mark to carry the series' shape
  }
  if (point.kind === 'limit') out.arrow = point.side === 'lower' ? 'up' : 'down';
  else if (bar) out.yErr = bar;
  const stat = (point.uncertainties || []).find((u) => u.type === 'stat');
  if (stat && (point.uncertainties || []).some((u) => u.type === 'syst')) {
    out.yErrInner = [point.value - stat.minus, point.value + stat.plus].map(less);
  }
  return ['points', out];
}

/** The legend: the series drawn, then what each way of drawing that occurs means. */
export function legendFor(model) {
  const { items } = model;
  const shown = new Map();
  for (const entry of items) {
    if (entry.style === null || shown.has(entry.series.id)) continue;
    const own = items.filter((i) => i.series.id === entry.series.id);
    const marked = own.find((i) => i.kind === 'point' || (i.kind === 'bound' && !Array.isArray(i.point.x) && !Array.isArray(i.point.y)));
    const bare = own.some((i) => i.kind === 'point' && i.point.kind === 'interval' && i.point.value === undefined);
    const lined = bare || own.some((i) => i.kind === 'curve' || (i.kind === 'bound' && i !== marked));
    shown.set(entry.series.id, {
      text: entry.series.label, tone: entry.tone,
      shape: marked ? (marked.point.kind === 'best_fit' ? marked.star : entry.shape) : undefined,
      hollow: marked?.point.kind === 'best_fit' || undefined,
      line: lined || undefined,
      dash: lined ? DASHES[entry.style] || undefined : undefined,
    });
  }
  const has = (test) => items.some(test);
  const keys = [];
  // A range or a curve has no mark to leave hollow, and a star is hollow already: those are faint instead.
  const isFaint = (i) => i.kind === 'curve' || i.point.kind === 'best_fit'
    || (i.kind === 'bound' && (Array.isArray(i.point.x) || Array.isArray(i.point.y)));
  const faint = has((i) => i.superseded && isFaint(i));
  const open = has((i) => i.superseded && !isFaint(i));
  const how = [open ? 'Hollow' : null, faint ? 'faint' : null].filter(Boolean).join(' or ');
  // Not "of the same experiment": the later paper may be another's that adds these data.
  if (how) keys.push({ ...(open ? { shape: 'circle', hollow: true } : { line: true, faint: true }), tone: 'plain', text: `${how[0].toUpperCase()}${how.slice(1)}: a later result takes its place` });
  if (has((i) => i.point.channel && i.kind === 'point')) keys.push({ shape: 'circle', tone: 'plain', small: true, text: 'Small mark: one channel only, not the experiment’s combined value' });
  const limits = items.filter((i) => i.point.kind === 'limit');
  if (limits.length) keys.push({ arrow: limits[0].point.side === 'lower' ? 'up' : 'down', tone: 'plain', text: 'Arrow: a limit; the true value lies that way' });
  if (has((i) => i.point.kind === 'interval' && i.point.value === undefined && i.kind === 'point')) {
    keys.push({ line: true, tone: 'plain', text: 'A bar with no mark: a range, with no best value stated' });
  }
  if (has((i) => i.point.with_others)) keys.push({ shape: 'circle', tone: 'plain', core: true, text: 'A dot in the mark: the fit also uses other experiments’ data' });
  if (has((i) => unbarred(model, i))) keys.push({ shape: 'circle', tone: 'plain', unbarred: true, text: `Dotted ring. ${NO_BAR}` });
  if (has((i) => i.kind === 'point' && ninety(i.point))) keys.push({ bar: 'double', text: 'Double end caps: a 90% range, longer than a 68% error' });
  if (has((i) => i.kind === 'point' && i.point.bar_from !== 'interval' && ['stat', 'syst'].every((type) => (i.point.uncertainties || []).some((u) => u.type === type)))) {
    keys.push({ bar: 'inner', text: 'Inner ticks: the statistical part of the uncertainty' });
  }
  if (model.history && has((i) => i.kind === 'point' && i.point.bar)) {
    const [lo, hi] = domains(model).y;
    const offset = model.panel.y.offset || 0;
    if (has((i) => i.kind === 'point' && (i.point.bar || []).some((v) => v - offset < lo || v - offset > hi))) {
      keys.push({ bar: 'past', text: 'Arrowhead at the end of a bar: it runs beyond the plot' });
    }
  }
  if (!model.history && has((i) => i.kind === 'bound' && i.point.excluded && !Array.isArray(i.point.x) && !Array.isArray(i.point.y))) {
    const one = /mass/i.test(model.panel.x.label) ? 'one mass' : 'one mass splitting';
    keys.push({ single: true, shape: 'circle', tone: 'plain', text: `A mark with an arrow: a limit at ${one} only, ruled out the way it points` });
  }
  if (has((i) => i.kind === 'band' && i.paper.role === 'prediction')) keys.push({ band: 'hatched', tone: 'plain', text: 'Hatched band: prediction' });
  if (has((i) => i.kind === 'band' && i.paper.role !== 'prediction')) keys.push({ band: 'plain', tone: 'plain', text: 'Plain band: average of several experiments' });
  if (has((i) => (i.kind === 'curve' && i.point.excluded && !i.point.allowed) || (i.kind === 'bound' && i.point.excluded))) {
    keys.push({ shaded: true, tone: 'plain', text: 'Shading or ticks: the ruled-out side' });
  }
  if (has((i) => i.point.allowed)) keys.push({ line: true, dash: ALLOWED_DASH, tone: 'plain', text: 'Dotted outline: region an experiment’s excess points to' });
  if (has((i) => i.point.kind === 'line')) keys.push({ line: true, dash: LINE_DASH, tone: 'plain', text: 'Dashed line: a theory’s prediction' });
  return [{ items: [...shown.values()] }, { items: keys }];
}

/** The words of the figure for a screen reader. */
export function describe(model) {
  const { items, panel, history } = model;
  const parts = [`${items.length} results.`];
  if (history && items.length) {
    const years = items.map((i) => i.year).filter(Boolean);
    parts.push(`From ${Math.min(...years)} to ${Math.max(...years)}.`);
    // A later result of one channel is not an experiment's value: where a series has both,
    // its latest is taken from the results that name no channel.  Of one paper's several results
    // (`theta13`, then `theta13-h` for one sample alone) a variant does not replace the base.
    const latest = new Map();
    for (const entry of items) {
      const held = latest.get(entry.series.id);
      const lesser = held && ((!held.point.channel && entry.point.channel)
        || (held.point.from === entry.point.from && String(entry.point.key).startsWith(`${held.point.key}-`)));
      if (!entry.superseded && !lesser) latest.set(entry.series.id, entry);
    }
    parts.push(`Latest of each series: ${[...latest.values()].map((e) => `${e.series.label}, ${e.valueText}`).join('; ')}.`);
  }
  parts.push(`Vertical axis: ${panel.y.label}. The same numbers are in the table below.`);
  return parts.join(' ');
}

/** The entries named on a crowded panel: of a history plot the latest standing result of
 * each series, of a plane the latest of each experiment; and any a file marks as a
 * landmark (`priority` 2 or more). A later result of one channel does not stand for a series. */
export function standingEntries(model) {
  const latest = new Map();
  const chosen = new Set();
  for (const entry of model.items) {
    if (entry.superseded) continue;
    // A range with no best value has no mark for the eye to find: it keeps its name.
    if ((entry.point.priority || 0) >= 2 || (entry.point.kind === 'interval' && entry.point.value === undefined)) chosen.add(entry);
    if (entry.kind === 'band' || entry.point.kind === 'line') { chosen.add(entry); continue; }  // each model by name
    const key = model.history ? entry.series.id
      : `${entry.paper.experiment_text || entry.name} ${entry.series.id} ${entry.point.tag || ''}`;
    const held = latest.get(key);
    const better = !held || (!!held.point.channel && !entry.point.channel)
      || (!!held.point.channel === !!entry.point.channel && ((entry.point.year || 0) - (held.point.year || 0)
        || (entry.point.priority || 0) - (held.point.priority || 0)) > 0);
    if (better) latest.set(key, entry);
  }
  for (const entry of latest.values()) chosen.add(entry);
  return chosen;
}

/** Where "Recent years only" starts: the last eight years of a history plot, or null where
 * that would set nothing aside, or leave too little to be worth a picture. */
export function recentFrom(model) {
  if (!model.history) return null;
  const years = model.items.map((i) => i.point.year).filter(Boolean);
  const from = Math.floor(Math.max(...years)) - 8;
  const kept = years.filter((year) => year >= from).length;
  return kept >= 5 && years.length - kept >= 3 ? from : null;
}

/** Whether any of a plane point stands inside a window: a range by overlap, a number by value.
 * A curve and a theory's line are cut at the edge by the drawing, so they stay. */
function inWindow(point, window) {
  const meets = (value, [lo, hi]) => {
    const [a, b] = Array.isArray(value) ? value : [value, value];
    return (a === null || a <= hi) && (b === null || b >= lo);
  };
  if (point.kind === 'bound') return meets(point.x, window.x) && meets(point.y, window.y);
  if (point.kind === 'best_fit') return meets(point.x.value, window.x) && meets(point.y.value, window.y);
  return true;
}

/** The chart.js spec of a panel. `compact` is a chart narrower than 560 px. */
export function chartSpec(model, { compact = false, window = null } = {}) {
  const { panel, history } = model;
  // `window`: a closer look at part of a plane, `{ x: [lo, hi], y: [lo, hi] }` from the plot's file.
  const { x, y } = window || domains(model);
  const offset = panel.y.offset || 0;
  const lists = { points: [], bands: [], curves: [], bounds: [] };
  const moved = dodges(model);
  // On a crowded plot only results still standing are named beside their marks.
  const crowded = model.items.length > CROWDED;
  // One paper's several results (two analyses, two mass ranges) carry its name once: on the
  // first of those with the highest priority, a star before the region around it.
  const rank = (entry) => (entry.point.priority || 0) * 2 + (entry.point.kind === 'best_fit' ? 1 : 0);
  const named = new Map();
  for (const entry of model.items) {
    const key = `${entry.point.from} ${entry.name}`;
    const held = named.get(key);
    if (!held || rank(entry) > rank(held)) named.set(key, entry);
  }
  const standing = crowded ? standingEntries(model) : null;
  for (const entry of model.items) {
    if (window && !inWindow(entry.point, window)) continue;
    const [name, made] = mark(entry, offset, {
      shift: moved.get(entry.id) || 0,
      noBar: unbarred(model, entry),
      labelled: named.get(`${entry.point.from} ${entry.name}`) === entry && (!standing || standing.has(entry)),
    });
    made.aria = made.aria || entry.name;
    lists[name].push(made);
  }
  // A second prediction is hatched the other way, so that the legend can tell the two apart.
  lists.bands.filter((band) => band.hatched).slice(1, 2).forEach((band) => { band.back = true; });
  const legend = legendFor(model);
  // A narrow chart has no room for every name beside its band: the legend names each.
  if (compact && lists.bands.length) {
    const names = lists.bands.map((band) => ({
      band: band.hatched ? (band.back ? 'back' : 'hatched') : 'plain', tone: band.tone,
      text: `${model.items.find((i) => i.id === band.id).name}${band.hatched ? ' (prediction)' : ''}`,
    }));
    legend[1].items.push(...names);
  }
  const xAxis = { kind: history ? 'linear' : panel.x.kind, domain: x, label: compact && history ? 'Year first public' : panel.x.label };
  if (history) {
    xAxis.ticks = yearTicks(x, compact ? 4 : 9);
    xAxis.tickLabel = String;
  } else if (panel.x.kind === 'log') {
    xAxis.ticks = decadeTicks(x, compact ? 5 : 9);
    xAxis.tickLabel = powerLabel;
  }
  return {
    title: model.panelName,
    description: describe(model),
    x: xAxis,
    y: { kind: panel.y.kind, domain: y, label: compact ? shortAxisTitle(panel) : panel.y.label, short: shortAxisTitle(panel) },
    ...lists,
    legend,
    roving: true,
  };
}

// ------------------------------------------------------------------ taking it away

export const CSV_HEADER = ['id', 'name', 'experiment', 'date', 'series', 'kind', 'value', 'minus_total', 'plus_total',
  'bar_from', 'minus_stat', 'plus_stat', 'minus_syst', 'plus_syst', 'minus_theory', 'plus_theory', 'minus_other',
  'plus_other', 'lo', 'hi', 'side', 'x', 'x_minus', 'x_plus', 'segment', 'unit', 'confidence_level', 'superseded_by',
  'quote', 'locator', 'arxiv', 'doi', 'source_url'];

const range = (value) => (Array.isArray(value) ? value.map((v) => (v === null ? '' : v)).join('..') : value);

function csvRows(entry) {
  const { point, paper } = entry;
  const part = (type, side) => (point.uncertainties || []).find((u) => u.type === type)?.[side];
  const total = (side, i) => part('total', side) ?? (point.bar && point.bar_from === 'quadrature' && point.value !== undefined
    ? Number(Math.abs(point.value - point.bar[i]).toPrecision(12)) : undefined);
  const source = (paper.sources || []).find((s) => (point.sources || []).includes(s.id));
  const base = {
    id: point.id, name: entry.fullName, experiment: paper.experiment_text, date: entry.date, series: entry.series.label,
    kind: modelOf(point) ? `${entry.kindText}; no value printed, this is the ${modelOf(point)} model line` : entry.kindText, value: point.value, minus_total: total('minus', 0), plus_total: total('plus', 1),
    bar_from: point.bar_from, minus_stat: part('stat', 'minus'), plus_stat: part('stat', 'plus'),
    minus_syst: part('syst', 'minus'), plus_syst: part('syst', 'plus'), minus_theory: part('theory', 'minus'),
    plus_theory: part('theory', 'plus'), minus_other: part('other', 'minus'), plus_other: part('other', 'plus'),
    lo: point.lo, hi: point.hi, side: point.side, unit: point.unit, confidence_level: point.level?.value,
    superseded_by: point.superseded_by, quote: point.quote, locator: point.locator, arxiv: paper.paper?.arxiv,
    doi: paper.paper?.doi, source_url: source?.url,
  };
  const row = (more = {}) => { const all = { ...base, ...more }; return CSV_HEADER.map((key) => all[key] ?? ''); };
  if (point.segments || point.kind === 'line') {
    return (point.segments || lineSegments(point))
      .flatMap((segment, n) => segment.map(([x, value]) => row({ x, value, segment: n + 1 })));
  }
  if (point.kind === 'bound') return [row({ x: range(point.x), value: range(point.y) })];
  if (point.kind === 'best_fit') {
    return [row({
      x: point.x.value, x_minus: point.x.minus, x_plus: point.x.plus,
      value: point.y.value, minus_total: point.y.minus, plus_total: point.y.plus,
    })];
  }
  return [row()];
}

export function csvText(model, { link, accessed }) {
  return buildCsv({
    preamble: [
      `HEP Atlas plot: ${model.title}`,
      ...(model.panelId === 'main' ? [] : [`Panel: ${model.panel.title}`]),
      `Link: ${link}`,
      `Data version: ${model.version}`,
      `Accessed: ${accessed}`,
      'Quoted values are the papers’ own; bars marked quadrature were combined by HEP Atlas.',
    ],
    header: CSV_HEADER,
    rows: model.items.flatMap(csvRows),
  });
}

/** Each paper drawn on the panel, once. */
export function papersOf(model) {
  const found = new Map();
  for (const entry of model.items) if (!found.has(entry.point.from)) found.set(entry.point.from, entry);
  return [...found.entries()];
}

export function citationText(model, { link, accessed }) {
  const values = papersOf(model).map(([, e]) => `${e.name} (${paperId(e.paper.paper) || e.paper.sources?.[0]?.title || e.paper.paper?.title})`).join('; ');
  return `HEP Atlas, “${model.panelName}”, data version ${model.version}, ${link}, accessed ${accessed}. Values from: ${values}.`;
}

export function bibtexText(model) {
  return `${papersOf(model).map(([slug, e]) => citationFor({
    type: 'result', id: `measurement:${slug}`, title: e.paper.paper?.title, date: e.paper.date,
    date_kind: e.paper.date_kind, publication: e.paper.paper,
  })).filter((made) => made.ok).map((made) => made.text.trim()).join('\n\n')}\n`;
}

// ------------------------------------------------------------------ the method

const CONVERSIONS = {
  scale: (c) => `the printed number × ${formatValue(c.inputs.factor)}`,
  'model-line': (c) => `the value of the model line the paper names, at ${formatValue(c.inputs.mass)} eV`,
  'sin2-from-tan2': () => 't / (1 + t) from the printed tan²θ = t',
  'sin2-from-sin2-2theta-low': () => '(1 − √(1 − s)) / 2 from the printed sin²2θ = s, in the lower octant',
  'sin2-from-degrees': () => 'sin² of the printed angle in degrees',
  'mass-from-frequency': () => 'mass = h × frequency / c², with h and e as quoted',
  'ksvz-multiple': () => 'the printed multiple × the KSVZ line at the stated mass',
};

/** What was done to a point's printed numbers, in words; null for none. */
export function conversionText(point, panel) {
  const words = (c) => (CONVERSIONS[c.rule] ? CONVERSIONS[c.rule](c) : c.rule);
  if (!point.conversion) return null;
  if (point.conversion.rule) return words(point.conversion);
  return ['x', 'y'].filter((axis) => point.conversion[axis])
    .map((axis) => `${panel[axis].label}: ${words(point.conversion[axis])}`).join('; ');
}

/** The sentences of "Inputs and method". */
export function methodLines(model) {
  const lines = [
    'Each result is placed at the date it was first public: the first arXiv version, else the journal date, else a sourced announcement.',
  ];
  const added = model.items.filter((i) => i.point.bar_from === 'quadrature' && (i.point.uncertainties || []).length > 1).length;
  if (added) lines.push(`For ${added} of the marks, HEP Atlas added the statistical and systematic parts in quadrature to draw the bar; the parts are shown as published.`);
  const converted = [...model.items, ...model.notDrawn].filter((i) => i.point.conversion);
  for (const line of new Set(converted.map((e) => `${e.name}: converted, ${conversionText(e.point, model.panel)}.`))) lines.push(line);
  for (const entry of model.items.filter((i) => i.point.table)) {
    const table = entry.point.table;
    lines.push(`${entry.name}: the curve is the table “${table.name}”, retrieved ${table.retrieved}, ${table.rows} rows${entry.point.thinned ? ', thinned' : ''}, SHA-256 ${table.sha256}.`);
  }
  if (model.items.some((i) => i.superseded)) lines.push('A hollow or faint result has a later one that takes its place: the same experiment’s, or another’s whose paper says it adds these data.');
  if (dodges(model).size) lines.push('Marks that would hide one another are set a little apart sideways, by under one part in a hundred of the time axis; the table gives each date.');
  if (domains(model).clipped) lines.push('A bar far longer than the others runs off the plot and ends in an open chevron; the table gives its ends.');
  if (model.panel.y.kind === 'linear' && domains(model).y[0] > 0) lines.push('The vertical axis does not start at zero; the break mark at its foot says so.');
  lines.push('Nothing is fitted, smoothed or read off a picture.');
  return lines;
}

/** Which of the panel's marks were first public after the timeline's year or range. */
export function fadedByTime(model, { year = null, range: span = null } = {}) {
  const [from, to] = span || [null, year];
  if (!model.history || to === null) return { ids: [], marker: null, note: '' };
  const out = model.items.filter((i) => i.year && (i.year > to || (from !== null && i.year < from)));
  if (!out.length) return { ids: [], marker: null, note: '' };
  return {
    ids: out.map((i) => i.id),
    marker: to + 1,
    markerText: `end of ${to}`,
    note: span ? `First public outside ${from} to ${to}.` : `First public after ${to}.`,
  };
}

