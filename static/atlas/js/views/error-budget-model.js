// error-budget-model.js — pure: what a published uncertainty is made of, and what the same
// measurement's error bar would be with more data or a smaller systematic part.  No DOM,
// so tests/test_atlas_error_budget.py runs it under Node.
//
// THE RULE (two lines).  Independent parts add in quadrature:
//     total(k, s) = sqrt( stat²/k + (s·syst)² + theory² + other² )
// with k times the data and the systematic part scaled by s; each side of an asymmetric
// bar is worked out on its own.  It is a first estimate, not a new measurement.

import { filledBundle } from './plot-model.js';

export const PARTS = ['stat', 'syst', 'theory', 'other'];
export const PART_NAMES = { stat: 'Statistical', syst: 'Systematic', theory: 'Theory or modelling', other: 'Other (as the paper names it)' };
export const SIDES = ['minus', 'plus'];
export const DATA_RANGE = [0.1, 100];
export const SYST_RANGE = [0, 1.5];
/** Units of a panel written in a set's unit: the factor to multiply by. */
const UNIT_FACTOR = { 'GeV>MeV': 1000 };
export const UNIT_TEXT = { GeV: 'GeV', MeV: 'MeV', '': '', '10^-11': '×10⁻¹¹', ppb: 'ppb' };

const tidy = (v) => Number(v.toPrecision(12));
export const clampData = (k) => (Number.isFinite(k) && k > 0 ? Math.min(DATA_RANGE[1], Math.max(DATA_RANGE[0], k)) : 1);
export const clampSyst = (s) => (Number.isFinite(s) ? Math.min(SYST_RANGE[1], Math.max(SYST_RANGE[0], s)) : 1);

/** "0.11", "9.8", "0.0027": three significant digits, no trailing zeros. */
export function number(value) {
  if (value === 0) return '0';
  const text = String(Number(value.toPrecision(3)));
  return text.includes('e') ? value.toFixed(6).replace(/\.?0+$/, '') : text;
}

/** "± 0.11" or "+0.6 −0.5": an asymmetric bar stays asymmetric. */
export function barText(bar) {
  return number(bar.plus) === number(bar.minus) ? `± ${number(bar.plus)}` : `+${number(bar.plus)} −${number(bar.minus)}`;
}

export const resultKey = (id) => String(id).replace('#', '.');

/** One row for each measured value of a set's panels.  `bundles` are the plot bundles of
 * those panels as written (loader.getPlot), `data` is models/error-budget.json. */
export function buildRows(set, bundles, data) {
  const splits = new Map(data.splits.map((row) => [row.point, row]));
  const named = new Map(data.named.map((row) => [row.point, row]));
  const remarks = new Map(data.remarks.map((row) => [row.point, row]));
  const rows = [];
  for (const bundle of bundles.map(filledBundle)) {
    for (const panel of bundle.panels.filter((p) => set.panels.includes(p.id) && p.points)) {
      const factor = UNIT_FACTOR[`${panel.y.unit}>${set.unit}`] || 1;
      for (const point of panel.points) {
        const paper = bundle.papers[point.from];
        if (point.kind !== 'value' || point.value === undefined || paper?.role !== 'data') continue;
        const own = Object.fromEntries((point.uncertainties || []).map((u) => [u.type, u]));
        const split = splits.get(point.id) || null;
        const scaled = (u) => ({ minus: tidy(u.minus * factor), plus: tidy(u.plus * factor) });
        const parts = {};
        for (const type of PARTS) if (own[type]) parts[type] = scaled(own[type]);
        let splitFrom = Object.keys(parts).length ? 'record' : null;
        // A part is never counted twice: a split is read only where the record has none.
        if (!splitFrom && split) {
          for (const u of split.parts) parts[u.type] = scaled(u);
          splitFrom = 'budget';
        }
        let total = own.total ? scaled(own.total) : null;
        let totalFrom = total ? 'printed' : null;
        if (!total && splitFrom) {
          total = Object.fromEntries(SIDES.map((side) => [side, tidy(Math.hypot(...Object.values(parts).map((p) => p[side])))]));
          totalFrom = 'quadrature';
        }
        rows.push({
          id: point.id, key: resultKey(point.id), name: paper.label || paper.short_label, short: paper.short_label || paper.label,
          experiment: paper.experiment_text, date: paper.date, year: point.year, unit: set.unit,
          value: tidy(point.value * factor), parts, splitFrom, total, totalFrom,
          point, paper, panel, split, named: named.get(point.id) || null, remark: remarks.get(point.id) || null,
          superseded: !!point.superseded_by,
          // A paper's own name for the part it keeps apart from "statistical" and "systematic".
          otherName: splitFrom === 'budget' ? split.parts.find((u) => u.type === 'other')?.label || '' : '',
        });
      }
    }
  }
  // Where one paper gives several values, each says which it is.
  for (const row of rows) {
    const others = rows.filter((o) => o !== row && o.name === row.name);
    const same = others.some((o) => o.point.definition === row.point.definition);
    row.which = others.length ? (same && row.point.channel) || row.point.definition || '' : '';
  }
  return rows.sort((a, b) => (a.year - b.year) || a.id.localeCompare(b.id));
}

export const canProject = (row) => !!(row.parts.stat && Object.keys(row.parts).length > 1);

/** The row's parts and total with `k` times the data and the systematic part times `s`;
 * null where the paper read gives no split. */
export function project(row, k = 1, s = 1) {
  if (!canProject(row)) return null;
  const out = {};
  for (const type of PARTS) {
    if (!row.parts[type]) continue;
    const by = type === 'stat' ? 1 / Math.sqrt(clampData(k)) : type === 'syst' ? clampSyst(s) : 1;
    out[type] = Object.fromEntries(SIDES.map((side) => [side, row.parts[type][side] * by]));
  }
  out.total = Object.fromEntries(SIDES.map((side) => [side, Math.hypot(...PARTS.filter((t) => out[t]).map((t) => out[t][side]))]));
  return out;
}

/** Everything that is not statistical, in quadrature, each side apart. */
export function rest(parts) {
  return Object.fromEntries(SIDES.map((side) => [side, Math.hypot(...['syst', 'theory', 'other'].map((t) => parts[t]?.[side] || 0))]));
}

const mean = (bar) => (bar.plus + bar.minus) / 2;

/** The share of the variance that is statistical (0 to 1), the two sides averaged. */
export function statShare(parts) {
  const rows = SIDES.map((side) => parts.stat[side] ** 2 / (parts.stat[side] ** 2 + rest(parts)[side] ** 2));
  return (rows[0] + rows[1]) / 2;
}

/** Which is larger: 'stat', 'rest' or 'equal' (within one part in a hundred). */
export function larger(parts) {
  const a = mean(parts.stat);
  const b = mean(rest(parts));
  if (Math.abs(a - b) <= 0.01 * Math.max(a, b)) return 'equal';
  return a > b ? 'stat' : 'rest';
}

/** How many times the published data make the statistical part equal to all the rest
 * (Infinity where nothing else is left), and the floor that no amount of data goes under. */
export function crossover(row, s = 1) {
  if (!canProject(row)) return null;
  const at = project(row, 1, s);
  const floor = rest(at);
  const size = mean(floor);
  return { factor: size > 0 ? (mean(at.stat) / size) ** 2 : Infinity, floor };
}

/** The two sides averaged, over the data factor, for the curve. */
export function curve(row, s = 1, steps = 60) {
  if (!canProject(row)) return [];
  const [lo, hi] = DATA_RANGE.map(Math.log10);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const k = 10 ** (lo + ((hi - lo) * i) / steps);
    const at = project(row, k, s);
    return { k, stat: mean(at.stat), rest: mean(rest(at)), total: mean(at.total) };
  });
}

export const CSV_HEADER = ['row', 'id', 'name', 'which_value', 'first_public', 'unit', 'value',
  ...[...PARTS, 'total'].flatMap((t) => [`${t}_minus`, `${t}_plus`]), 'total_from', 'split_from',
  'data_factor', 'systematic_factor', 'quote', 'locator', 'split_quote', 'split_locator', 'split_note',
  'said_of_the_total', 'said_of_the_total_quote', 'said_of_the_total_locator',
  'largest_systematic', 'largest_systematic_quote', 'largest_systematic_locator', 'source_ids', 'arxiv', 'doi', 'paper'];

function csvRow(cells) { return CSV_HEADER.map((key) => cells[key] ?? ''); }

const bars = (parts, total) => Object.fromEntries([...PARTS.map((t) => [t, parts[t]]), ['total', total]]
  .flatMap(([t, bar]) => (bar ? SIDES.map((side) => [`${t}_${side}`, tidy(bar[side])]) : [])));

/** The rows of the downloaded file: the visitor's inputs, what was worked out for the
 * chosen result, and every published value used with its quote. */
export function csvRows(rows, chosen, k, s, tables = []) {
  const inputs = csvRow({ row: 'input', id: chosen.id, name: chosen.name, data_factor: k, systematic_factor: s });
  const at = project(chosen, k, s);
  const output = at ? [csvRow({
    row: 'worked out', id: chosen.id, name: chosen.name, unit: chosen.unit, value: chosen.value,
    ...bars(at, at.total), total_from: 'quadrature', data_factor: k, systematic_factor: s,
  })] : [];
  return [inputs, ...output, ...rows.map((r) => csvRow({
    row: 'published', id: r.id, name: r.name, which_value: r.which, first_public: r.date, unit: r.unit, value: r.value,
    ...bars(r.parts, r.total), total_from: r.totalFrom, split_from: r.splitFrom || 'none given by the paper read',
    quote: r.point.quote, locator: r.point.locator, split_quote: r.splitFrom === 'budget' ? r.split.quote : '',
    split_locator: r.splitFrom === 'budget' ? r.split.locator : '', split_note: r.splitFrom === 'budget' ? r.split.note : '',
    said_of_the_total: r.remark?.name, said_of_the_total_quote: r.remark?.quote, said_of_the_total_locator: r.remark?.locator, largest_systematic: r.named?.name,
    largest_systematic_quote: r.named?.quote, largest_systematic_locator: r.named?.locator,
    source_ids: [...new Set([...(r.point.sources || []), ...(r.split?.sources || []), ...(r.named?.sources || []), ...(r.remark?.sources || [])])].join(' '),
    arxiv: r.paper.paper?.arxiv, doi: r.paper.paper?.doi, paper: r.paper.paper?.title,
  })), ...tables.flatMap((b) => [...b.lines, { name: 'Total, as printed', value: b.total, quote: b.quote, locator: b.locator }]
    .map((line) => csvRow({
      row: 'budget line', id: b.id, name: b.title, which_value: line.name, unit: b.unit,
      total_minus: line.value, total_plus: line.value, quote: line.quote, locator: line.locator,
      source_ids: b.sources.join(' '), arxiv: b.paper?.paper?.arxiv, doi: b.paper?.paper?.doi, paper: b.paper?.paper?.title,
    })))];
}

/** What citationText and bibtexText (plot-model.js) read of a model: each paper once. */
export const citable = (title, version, rows, tables = []) => ({
  panelName: title, version,
  items: [...rows.map((r) => ({ name: r.short, paper: r.paper, point: r.point })),
    ...tables.filter((b) => b.paper).map((b) => ({ name: b.paper.short_label || b.title, paper: b.paper, point: { from: b.record } }))],
});

/** A value's digits, all of them; a number of millions is set in threes, as the g−2 papers do. */
export function grouped(value) {
  const [whole, decimals] = String(tidy(value)).split('.');
  const set = whole.length > 6 ? whole.replace(/\B(?=(\d{3})+$)/g, ' ') : whole;
  return decimals ? `${set}.${decimals}` : set;
}

/** The papers' own line-by-line tables of one set, newest first: each line with its share of the
 * total's square (the lines add in quadrature), largest first. */
export function budgetTables(data, slug, bundles) {
  const papers = Object.assign({}, ...bundles.map((b) => b.papers));
  return (data.budgets || []).filter((b) => b.set === slug).map((b) => {
    const sum = b.lines.reduce((all, line) => all + line.value ** 2, 0);
    return {
      ...b, paper: papers[b.record], quadrature: Math.sqrt(sum),
      lines: b.lines.map((line) => ({ ...line, share: line.value ** 2 / sum })).sort((x, y) => y.value - x.value),
    };
  });
}

/** A published number as the paper prints it, each part named.  Its own digits are kept only
 * where they are in the set's unit: a value printed in GeV is written in MeV like its parts. */
export function publishedText(row) {
  const printed = row.point.as_written;
  const value = printed && Number(String(printed).replace(/[\s,]/g, '')) === row.value
    ? printed : grouped(row.value);
  const parts = PARTS.filter((t) => row.parts[t]).map((t) => `${barText(row.parts[t])} (${{ stat: 'stat.', syst: 'syst.', theory: 'theory', other: row.otherName || 'other' }[t]})`);
  const unit = UNIT_TEXT[row.unit];
  if (!parts.length) return [value, row.total ? barText(row.total) : '', unit].filter(Boolean).join(' ');
  const text = [value, ...parts, unit].filter(Boolean).join(' ');
  return row.totalFrom === 'printed' ? `${text}; total ${barText(row.total)}` : text;
}
