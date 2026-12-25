// frontier-model.js — pure: the arithmetic and the words of "today's best against what the next
// experiments aim for" (views/frontier.js). No DOM, so tests/browser_support and Node run it.
// The data is models/frontier.json as the build makes it (hepgraph/atlas/frontier.py, A46).
//
// A goal is never a result: today's best is `question.best`, which the build takes only from the
// Atlas's measurements and published limits, and nothing here ever picks it from the goals.

import { formatNumber, powerOfTen, superscript } from './chart.js';
import { buildCsv } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';

export const K_MAX = 10000;
export const REGIMES = ['free', 'bg'];
export const STATUS_WORDS = {
  proposed: 'proposed', approved: 'approved', construction: 'being built', commissioning: 'commissioning',
  active: 'running', upgrade: 'stopped for an upgrade', shutdown: 'paused', completed: 'finished', decommissioned: 'taken apart', cancelled: 'cancelled',
};
export const STAMP = 'Hollow marks are goals, not measurements';

export function questionOf(data, id) {
  return data.questions.find((q) => q.id === id) || data.questions.find((q) => q.id === data.default);
}

/** The exposure multiple: 1 (the published case) to K_MAX, three figures. */
export function clampK(value) {
  const k = Number(value);
  return Number.isFinite(k) && k > 1 ? Number(Math.min(K_MAX, k).toPrecision(3)) : 1;
}

/** A statistics-only precision improves as the square root and no faster; a limit can do either. */
export const regimeOf = (question, regime) => (question.kind === 'precision' ? 'bg' : regime === 'bg' ? 'bg' : 'free');
export const powerOf = (data, regime) => data.scaling[regime === 'bg' ? 'background' : 'free'].power;

/** How many times better than `best` the number `value` is (below 1: not as good). */
export function factor(question, best, value) {
  return question.better === 'higher' ? value / best : best / value;
}

/** Where today's best would reach with `k` times its exposure. */
export function reach(question, best, k, power) {
  const gain = k ** power;
  return question.better === 'higher' ? best * gain : best / gain;
}

/** The exposure multiple today's experiment would need to match a goal `f` times beyond it. */
export function exposureNeeded(f, power) {
  return f <= 1 ? 1 : f ** (1 / power);
}

/** 36 -> "36×", 1.557 -> "1.6×", 1129 -> "1,100×": two figures, which is all a goal is good for. */
export function times(value) {
  const two = Number(value.toPrecision(2));
  return `${two >= 1e6 ? powerOfTen(two) : two.toLocaleString('en-US')}×`;
}

/** A value of the question's quantity, as a reader writes it: "1.35×10²⁸ yr", "0.5%", "23°". */
export function valueText(question, value) {
  const unit = question.unit;
  let number;
  if (value >= 0.01 && value < 1000) number = String(Number(value.toPrecision(3)));
  else {
    const [m, e] = value.toExponential(2).split('e');
    number = `${Number(m)}×10${superscript(Number(e))}`;
  }
  if (unit === '%') return `${number}%`;
  if (unit === 'degrees') return `${number}°`;
  return unit ? `${number} ${unit}` : number;
}

export const levelText = (row) => row.level_display || (typeof row.level === 'number' ? `${Number((100 * row.level).toPrecision(4))}% CL`
  : /σ$/.test(row.level) ? row.level : 'confidence level not stated');
/** Said wherever the exposure rule is used. */
export const ILLUSTRATIVE = 'Illustrative rule of thumb';
export const yearText = (goal) => `goal stated in ${goal.year}, not a measurement`;
export const statusText = (row) => (row.record
  ? `${STATUS_WORDS[row.record.status] || row.record.status}${row.record.checked ? ` (checked ${row.record.checked})` : ''}`
  : 'no status in the Atlas');

/** Everything the page shows for one state {q, k, regime}. */
export function view(data, { q, k = 1, regime = 'free' } = {}) {
  const question = questionOf(data, q);
  const how = regimeOf(question, regime);
  const power = powerOf(data, how);
  const times_ = clampK(k);
  const best = question.best;
  const scaled = best ? reach(question, best.value, times_, power) : null;
  const goals = question.goals.map((goal) => {
    const f = best && goal.on_scale ? factor(question, best.value, goal.value) : null;
    return {
      ...goal, factor: f, needed: f === null ? null : exposureNeeded(f, power),
      // Within a millionth: a goal exactly matched counts as matched.
      reached: f !== null && factor(question, scaled, goal.value) <= 1 + 1e-6,
    };
  }).sort((a, b) => (a.on_scale === b.on_scale
    ? (question.better === 'higher' ? a.value - b.value : b.value - a.value) : a.on_scale ? -1 : 1));
  return { question, k: times_, regime: how, power, best, scaled, goals,
    onScale: goals.filter((g) => g.on_scale && best), offScale: goals.filter((g) => !(g.on_scale && best)) };
}

/** The decades of the scale: every value drawn lies inside, and better is always to the right. */
export function scaleOf(model) {
  if (!model.best) return null;
  const all = [model.best.value, model.scaled, ...model.onScale.map((g) => g.value)].map(Math.log10);
  let lo = Math.floor(Math.min(...all) - 0.05);
  let hi = Math.ceil(Math.max(...all) + 0.05);
  if (hi - lo < 2) { lo -= 1; hi = lo + 3; }
  const reversed = model.question.better === 'lower';
  const at = (value) => {
    const t = (Math.log10(value) - lo) / (hi - lo);
    return reversed ? 1 - t : t;
  };
  const step = Math.max(1, Math.ceil((hi - lo) / 6));
  const ticks = [];
  for (let e = lo; e <= hi; e += step) ticks.push({ value: 10 ** e, at: at(10 ** e), label: e >= 0 && e <= 2 ? formatNumber(10 ** e) : `10${superscript(e)}` });
  return { lo, hi, reversed, at, ticks };
}

/** The sentence under the controls. */
export function summary(model) {
  const { question, best, k, scaled, onScale } = model;
  if (!best) return 'The Atlas holds no number of today on the definition these goals use, so no factor is worked out.';
  if (k === 1) {
    const ahead = onScale.filter((g) => g.factor > 1);
    if (!ahead.length) return 'Today’s best already matches every goal on this scale.';
    const near = ahead.reduce((a, b) => (a.factor < b.factor ? a : b));
    const far = ahead.reduce((a, b) => (a.factor > b.factor ? a : b));
    return ahead.length === 1 ? `The goal on this scale is ${times(near.factor)} beyond today’s best.`
      : `The goals on this scale are from ${times(near.factor)} to ${times(far.factor)} beyond today’s best.`;
  }
  const met = onScale.filter((g) => g.reached).length;
  const far = onScale.length === 1 ? `${met ? 'as far as' : 'not as far as'} the goal on this scale` : `as far as ${met} of the ${onScale.length} goals on this scale`;
  return `${ILLUSTRATIVE}: with ${times(k)} its exposure, ${best.name} would reach about ${valueText(question, scaled)}: ${far}.`;
}

// ------------------------------------------------------------------ download

export const paperOf = (row) => (row.paper?.arxiv ? `arXiv:${row.paper.arxiv}` : row.paper?.title || '');

export const CSV_HEADER = ['row', 'name', 'value', 'unit', 'confidence level', 'year', 'factor beyond today’s best',
  'exposure multiple needed (illustrative rule of thumb)', 'on the scale', 'assumed exposure or why not on the scale', 'status', 'source ids', 'paper', 'locator', 'quote'];

export function csvRows(data, model) {
  const { question } = model;
  const unit = question.unit;
  const published = (kind, row, extra) => [kind, row.name, row.value, unit, levelText(row), row.year ?? (row.quoted_in ? `quoted in ${row.quoted_in}` : ''),
    ...extra, statusText(row), (row.sources || []).join(' '), paperOf(row),
    [row.locator, row.level_locator].filter(Boolean).join('; '), [row.quote, row.level_quote].filter(Boolean).join(' […] ')];
  const computed = (name, value, u) => ['computed', name, value, u, '', '', '', '', '', '', '', '', '', '', ''];
  const input = (name, value) => ['input', name, value, '', '', '', '', '', '', '', '', '', '', '', ''];
  const scaling = data.scaling[model.regime === 'bg' ? 'background' : 'free'];
  return [
    input('question', question.id), input('exposure of today’s best experiment, times', model.k),
    input('how reach grows', scaling.label),
    ...(model.best ? [computed('reach with that exposure (illustrative rule of thumb, not a result)', Number(model.scaled.toPrecision(3)), unit),
      published('today’s best (measurement)', model.best, ['', '', '', ''])] : []),
    ...(question.also ? [published('also published (measurement, not on the scale)', question.also, ['', '', 'no', question.also.why])] : []),
    ...model.goals.map((goal) => published(goal.on_scale && model.best ? 'goal (not a measurement)' : 'goal, not on the scale (not a measurement)', goal, [
      goal.factor === null ? '' : Number(goal.factor.toPrecision(3)),
      goal.needed === null ? '' : Number(goal.needed.toPrecision(3)),
      goal.on_scale ? 'yes' : 'no', goal.on_scale ? goal.assumes : `${goal.why_off} Assumes: ${goal.assumes}`])),
    ['scaling rule (illustrative)', scaling.label, scaling.power, 'power of exposure', '', '', '', '', '', '', '', scaling.sources.join(' '), paperOf(scaling), scaling.locator, scaling.quote],
  ];
}

export function csvText(data, model, { link, accessed }) {
  return buildCsv({
    preamble: [`HEP Atlas: ${model.question.title}`, `Quantity: ${model.question.quantity}. ${model.question.definition}`,
      `Link: ${link}`, `Data version: ${data.version}`, `Accessed: ${accessed}`,
      'Goals are what experiments have said they expect to reach. They are not results.'],
    header: CSV_HEADER,
    rows: csvRows(data, model),
  });
}

/** Every published row on screen, one per paper. */
function papers(data, model) {
  const found = new Map();
  const scaling = data.scaling[model.regime === 'bg' ? 'background' : 'free'];
  for (const row of [model.best, model.question.also, ...model.goals, scaling]) {
    const key = row && (row.paper?.arxiv || row.paper?.doi || row.paper?.title);
    if (key && !found.has(key)) found.set(key, row);
  }
  return [...found.values()];
}

export function citationText(data, model, { link, accessed }) {
  return `HEP Atlas, “${model.question.title}”, data version ${data.version}, ${link}, accessed ${accessed}. Values from: ${papers(data, model).map(paperOf).join('; ')}.`;
}

export function bibtexText(data, model) {
  const entries = papers(data, model).map((row) => citationFor({
    type: 'result', id: `frontier:${row.paper.arxiv || row.paper.doi}`, title: row.paper.title || data.sources[row.sources?.[0]]?.title,
    publication: row.paper,
  })).filter((made) => made.ok).map((made) => made.text.trim());
  return `${entries.join('\n\n')}\n`;
}
