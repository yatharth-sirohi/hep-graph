// combine-model.js — pure: "Combine the W mass with shared uncertainties" (A63). The generalised
// weighted average of five W-mass results whose proton-structure (PDF) errors are correlated, with
// every number from data/atlas/models/combine.json. No DOM; tests/test_atlas_combine.py runs it
// under Node. The chi-square probability and the simple average are the agreement page's
// (agree-model.js).
//
// DESIGN NOTE (stage 1; the page is stage 2's, at /atlas/view/combine/w-mass)
//
// Controls (key, name, unit, range, default = the published case):
//   cw1  experiments in the combination: any non-empty set of cdf, d0, atlas, lhcb, lep. All five.
//   cw2  proton-structure (PDF) set: one of facts.pdf_sets (seven). CT18.
//   cw3  correlation of the PDF errors between the Tevatron, ATLAS and LHCb, one common number, no
//        unit, -1 to 1. Empty: the published correlations of the chosen set. rhoRange() gives the
//        part of -1..1 that exists: three quantities cannot each be opposite to the other two, so
//        with all three present the smallest is -0.5. CDF with D0 stays 1 and LEP stays 0.
//   cw4  multiply the error by sqrt(chi2/ndof) when that exceeds 1: 0 or 1. 0 (the paper does not).
//
// What to draw: one bar per experiment (value, total error, its PDF part, its weight; unticked ones
// stay, faint); the combined value with its error; chi-square, probability and verdict; the same
// combination under all seven sets (acrossSets); each experiment left out in turn (leaveOneOut);
// the simple average that ignores the correlations (result.simple); the paper's own row and the
// gap to it (result.published, result.gap) whenever it prints one for the choice; the matrix of
// correlations. Every weight stays positive wherever the controls reach (the smallest is 4.7 %).
//
// Illustrative, and the page must say so: (1) "Each experiment is one number here; the paper
// combines its separate fits and channels first." (2) "ATLAS has one correlation with each other
// experiment here: the mean of the W+ and W- values the paper's figures print." (An approximation:
// the charges' errors are not fully correlated with each other, so their average correlates more
// strongly with a third result than the mean says. The paper prints no error per charge.)
// (3) With cw3 set, next to the result: ASSUMPTION ("your assumption, not the published one").
// (4) With cw4 on: the paper calls this scaling unlikely to be right for these measurements.
//
// Also to be said: the inputs are the study's values, moved to one common model and PDF set, not the
// experiments' published ones (CDF printed 80433.5; under CT18 the study uses 80432.0).
//
// What this leaves out: correlations other than PDF ones (the paper's QED and other modelling
// terms); the separate W+, W-, electron and muon fits and their own chi-square; correlations
// between PDF sets; results newer than the study (ATLAS 2024, which replaces the 2017 value used
// here, and CMS 2024); the figures give correlations to two decimals.
//
// How far from the paper, and why. CT18, all five: 80394.7 against 80394.6 MeV; error 10.9 against
// 11.5; weights CDF 41, ATLAS 30, LHCb 12, LEP 11, D0 5 % against 41, 28, 13, 12, 5; chi-square 14.6 against 15, probability 0.56 against 0.5 %.
// Without CDF: 80369.3 against 80369.2 MeV, error 12.9 against 13.3, probability 91 % (the abstract's
// 91; Table 17 prints 92).
// The missing error is in the PDF part (7.0 against 7.7; the rest agrees, 8.4 against 8.5), and only
// where ATLAS meets the Tevatron: without ATLAS, or for the Tevatron alone, every error agrees within
// 0.1. The one ATLAS-Tevatron correlation is what is too small: the paper's PDF error without LHCb
// (9.0) needs about 0.34 where the mean of the figure's -0.03 and 0.10 is 0.035, more than either
// charge; the paper does not print what would settle it. The left-out QED terms (Tables 9 and 10)
// are not the reason: they add about 0.02 MeV.
// All seven sets and all eight combinations the paper prints: central values within 1.8 MeV, errors
// within 0.7 MeV, weights within 3 points, chi-square within 2 (one exception below).
// One printed chi-square is not reproduced: ABMP16 with all five, 29 against 18.5;
// the paper's own leave-LEP-out row gives 19 (see that row's `note` in the data). Two printed
// probabilities do not follow from the chi-square beside them (a `note` each): NNPDF3.1 with all
// five, 0.1 % for 23, and MMHT2014 without LEP, 0.7 % for 17. Show the note beside such a row.

import { chi2Prob, combine as simpleAverage, verdict } from './agree-model.js';

export { verdict };

/** The hadron-collider entries of the paper's correlation figures. */
const PDF_GROUPS = ['tevatron', 'atlas', 'lhcb'];

const groupOf = (facts, id) => facts.experiments.find((e) => e.id === id).group;

/** The visitor's inputs made legal: `{ experiments, pdfSet, rho: null | number, scale }`. */
export function cleanInputs(facts, raw = {}) {
  const all = facts.experiments.map((e) => e.id);
  const asked = all.filter((id) => (raw.experiments ?? all).includes(id));
  const experiments = asked.length ? asked : all;
  const pdfSet = facts.pdf_sets.includes(raw.pdfSet) ? raw.pdfSet : facts.default_set;
  let rho = null;
  const range = rhoRange(facts, experiments);
  if (range && raw.rho !== null && raw.rho !== undefined && raw.rho !== '' && Number.isFinite(Number(raw.rho))) {
    rho = Math.min(range[1], Math.max(range[0], Number(raw.rho)));
  }
  return { experiments, pdfSet, rho, scale: !!raw.scale };
}

/** The values the common correlation can take for these experiments, or null where it changes
 * nothing (fewer than two of the Tevatron, ATLAS and LHCb). */
export function rhoRange(facts, experiments) {
  const k = new Set(experiments.map((id) => groupOf(facts, id)).filter((g) => PDF_GROUPS.includes(g))).size;
  return k < 2 ? null : [Math.max(-1, -1 / (k - 1)), 1];
}

/** The published correlation of two groups' PDF errors for one set. */
export function publishedRho(facts, pdfSet, a, b) {
  if (a === 'lep' || b === 'lep') return facts.lep_uncorrelated.value;
  if (a === b) return a === 'tevatron' ? facts.within_tevatron.value : 1;
  const row = facts.correlations[pdfSet];
  const pair = [a, b].sort().join(' ');
  if (pair === 'lhcb tevatron') return row.lhcb_tevatron;
  const other = pair.startsWith('atlas ') ? pair.slice(6) : null;
  return (row[`wplus_${other}`] + row[`wminus_${other}`]) / 2;
}

/** `{ value, error }` of one experiment under one set, in MeV. */
export function measurement(facts, id, pdfSet) {
  return facts.values[id][id === 'lep' ? 'all' : pdfSet];
}

/** The PDF part of one experiment's error, in MeV. */
export const pdfError = (facts, id, pdfSet) => (id === 'lep' ? 0 : facts.pdf_errors[pdfSet][id]);

/** The covariance of the results `ids`: each total error squared on the diagonal, and off it only
 * the shared PDF part, rho x sigmaPDF(a) x sigmaPDF(b). `rho` null: the published ones. */
export function covariance(facts, ids, pdfSet, rho = null) {
  const correlation = ids.map((a) => ids.map((b) => {
    if (a === b) return 1;
    const [ga, gb] = [a, b].map((id) => groupOf(facts, id));
    const common = rho !== null && ga !== gb && PDF_GROUPS.includes(ga) && PDF_GROUPS.includes(gb);
    return common ? rho : publishedRho(facts, pdfSet, ga, gb);
  }));
  const matrix = ids.map((a, i) => ids.map((b, j) => (a === b
    ? measurement(facts, a, pdfSet).error ** 2
    : correlation[i][j] * pdfError(facts, a, pdfSet) * pdfError(facts, b, pdfSet))));
  return { matrix, correlation };
}

/** Solve M y = v for a small symmetric positive-definite M (Gauss with pivoting). */
export function solve(matrix, vector) {
  const m = matrix.map((row, i) => [...row, vector[i]]);
  const n = m.length;
  for (let c = 0; c < n; c += 1) {
    let best = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r;
    [m[c], m[best]] = [m[best], m[c]];
    for (let r = 0; r < n; r += 1) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= n; k += 1) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

/** The paper's own row for this choice, or null (none printed, or the correlation is assumed). */
export function publishedCase(facts, inputs) {
  if (inputs.rho !== null) return null;
  const found = facts.published.find((c) => same(c.experiments, inputs.experiments));
  if (!found) return null;
  const at = facts.pdf_sets.indexOf(inputs.pdfSet);
  return {
    id: found.id, label: found.label, table: found.table, row: found.rows[inputs.pdfSet],
    weights: Object.fromEntries(Object.entries(found.weights).map(([id, w]) => [id, w.values[at]])),
  };
}

/**
 * The generalised weighted average (best linear unbiased estimate): weights V^-1 1 / (1 V^-1 1),
 * variance 1 / (1 V^-1 1), chi2 = r V^-1 r with r the distances from the mean. `entries` lists all
 * five experiments, ticked or not, each with its pull: (x - mean) over the standard deviation of
 * that difference, sigma² + error² - 2 Σ w_j V_xj.
 */
export function evaluate(facts, raw = {}) {
  const inputs = cleanInputs(facts, raw);
  const { experiments: ids, pdfSet, rho, scale } = inputs;
  const at = (id) => measurement(facts, id, pdfSet);
  const { matrix, correlation } = covariance(facts, ids, pdfSet, rho);
  const inverseOne = solve(matrix, ids.map(() => 1));
  const total = inverseOne.reduce((a, b) => a + b, 0);
  const weights = inverseOne.map((x) => x / total);
  const mean = ids.reduce((sum, id, i) => sum + weights[i] * at(id).value, 0);
  const error = Math.sqrt(1 / total);
  const residuals = ids.map((id) => at(id).value - mean);
  const chi2 = solve(matrix, residuals).reduce((sum, y, i) => sum + y * residuals[i], 0);
  const ndof = ids.length - 1;
  const pdfPart = ids.reduce((sum, a, i) => sum + ids.reduce((s, b, j) => s
    + weights[i] * weights[j] * correlation[i][j] * pdfError(facts, a, pdfSet) * pdfError(facts, b, pdfSet), 0), 0);
  const factor = ndof > 0 && chi2 > ndof ? Math.sqrt(chi2 / ndof) : 1;

  const entries = facts.experiments.map(({ id, label }) => {
    const i = ids.indexOf(id);
    const { value, error: sigma } = at(id);
    let shared = error ** 2; // Σ w_j V_ij of a ticked result is the variance of the mean
    if (i < 0) {
      const extended = covariance(facts, [...ids, id], pdfSet, rho).matrix[ids.length];
      shared = weights.reduce((sum, w, j) => sum + w * extended[j], 0);
    }
    const variance = sigma ** 2 + error ** 2 - 2 * shared;
    return {
      id, label, value, error: sigma, pdf: pdfError(facts, id, pdfSet), included: i >= 0,
      weight: i < 0 ? 0 : weights[i],
      pull: variance > sigma ** 2 * 1e-9 && (i < 0 || ndof > 0) ? (value - mean) / Math.sqrt(variance) : null,
    };
  });

  const published = publishedCase(facts, inputs);
  const result = {
    inputs, ids, matrix, correlation, entries, mean, error, pdf: Math.sqrt(Math.max(0, pdfPart)),
    chi2, ndof, p: ndof > 0 ? chi2Prob(chi2, ndof) : null, factor,
    quoted: scale ? error * factor : error,
    assumption: rho !== null,
    simple: simpleAverage(ids.map((id) => ({ value: at(id).value, sigma: at(id).error })), { scale: false }),
    published,
    gap: published ? { value: mean - published.row.value, error: error - published.row.error } : null,
  };
  return result;
}

/** The same choice under each of the seven sets. */
export const acrossSets = (facts, raw = {}) => facts.pdf_sets.map((pdfSet) => evaluate(facts, { ...raw, pdfSet }));

/** The chosen experiments with each left out in turn (none where only one is chosen). */
export function leaveOneOut(facts, raw = {}) {
  const { experiments } = cleanInputs(facts, raw);
  if (experiments.length < 2) return [];
  return experiments.map((left) => ({ left, result: evaluate(facts, { ...raw, experiments: experiments.filter((id) => id !== left) }) }));
}

/** The abstract's "91 % without CDF" belongs to the default set and published correlations. */
export const abstractApplies = (facts, result) => result.published?.id === 'no-cdf' && result.inputs.pdfSet === facts.default_set;

// ------------------------------------------------------------------ taking it away

export const CSV_HEADER = ['section', 'name', 'value', 'error', 'unit', 'source_id', 'reference', 'locator', 'quote', 'note'];

/** The rows of "Download the numbers", as objects with CSV_HEADER's keys. `sources` maps a source
 * id to its record (for the reference column). */
export function downloadRows(facts, raw = {}, sources = {}) {
  const r = evaluate(facts, raw);
  const { pdfSet, rho, scale } = r.inputs;
  const unit = facts.unit;
  const rows = [];
  const add = (section, name, more = {}) => rows.push(Object.fromEntries(CSV_HEADER.map((k) => [k, ({ section, name, ...more })[k] ?? ''])));
  const reference = (node) => {
    const source = sources[node.sources[0]];
    return source?.reference?.arxiv ? `arXiv:${source.reference.arxiv}` : source?.url;
  };
  const published = (name, node, more = {}) => {
    add('published value', name, {
      source_id: node.sources.join(' '), reference: reference(node),
      locator: node.locator, quote: node.quote, note: node.note, ...more,
    });
  };
  const label = (id) => facts.experiments.find((e) => e.id === id).label;

  add('input', 'Experiments', { value: r.ids.map(label).join(' + ') });
  add('input', 'Proton-structure (PDF) set', { value: pdfSet });
  add('input', 'Correlation of PDF errors between experiments', { value: rho ?? 'published', note: rho === null ? '' : 'Your assumption, not the published one' });
  add('input', 'Error scaled by sqrt(chi2/ndof)', { value: scale ? 'yes' : 'no' });

  add('output', 'Combination made on this page, not the published fit', { value: r.mean, error: r.quoted, unit, note: r.assumption ? 'Your assumption, not the published one' : '' });
  add('output', 'Error before any scaling', { value: r.error, unit });
  add('output', 'PDF part of the error', { value: r.pdf, unit });
  add('output', 'Chi-square', { value: r.chi2 });
  add('output', 'Degrees of freedom', { value: r.ndof });
  add('output', 'p-value', { value: r.p ?? '' });
  add('output', 'sqrt(chi2/ndof), at least 1', { value: r.factor });
  add('output', 'Average that ignores the correlations', { value: r.simple.mean, error: r.simple.error, unit });
  r.ids.forEach((id) => add('weight', label(id), { value: r.entries.find((e) => e.id === id).weight }));
  r.ids.forEach((a, i) => r.ids.forEach((b, j) => {
    if (j >= i) add('covariance used', `${label(a)} x ${label(b)}`, { value: r.matrix[i][j], unit: `${unit}^2` });
  }));

  for (const id of r.ids) {
    const node = measurement(facts, id, pdfSet);
    published(label(id), node, { value: node.value, error: node.error, unit });
  }
  if (r.ids.some((id) => id !== 'lep')) {
    const node = facts.pdf_errors[pdfSet];
    for (const id of r.ids.filter((i) => i !== 'lep')) published(`PDF error, ${label(id)}`, node, { value: node[id], unit });
  }
  if (rho === null && rhoRange(facts, r.ids)) {
    const node = facts.correlations[pdfSet];
    for (const [key, what] of [['wplus_wminus', 'ATLAS W+ with W-'], ['wplus_lhcb', 'ATLAS W+ with LHCb'], ['wplus_tevatron', 'ATLAS W+ with Tevatron'],
      ['wminus_lhcb', 'ATLAS W- with LHCb'], ['wminus_tevatron', 'ATLAS W- with Tevatron'], ['lhcb_tevatron', 'LHCb with Tevatron']]) {
      published(`PDF correlation, ${what}`, node, { value: node[key], note: 'Read from the numbers printed in the figure' });
    }
  }
  if (r.ids.includes('cdf') && r.ids.includes('d0')) published('PDF correlation, CDF with D0', facts.within_tevatron, { value: facts.within_tevatron.value });
  if (r.ids.includes('lep') && r.ids.length > 1) published('Correlation of LEP with the others', facts.lep_uncorrelated, { value: facts.lep_uncorrelated.value });
  if (r.published) {
    const { row, table, weights } = r.published;
    published(`The paper's combination (${table})`, row, { value: row.value, error: row.error, unit });
    published(`The paper's PDF part of the error (${table})`, row, { value: row.pdf, unit });
    published(`The paper's chi-square (${table})`, row, { value: row.chi2 });
    published(`The paper's probability, per cent (${table})`, row, { value: row.p });
    const found = facts.published.find((c) => c.id === r.published.id);
    for (const id of r.ids) published(`The paper's weight of ${label(id)}, per cent`, found.weights[id], { value: weights[id] });
  }
  // the two tables under the result: every PDF set, and each experiment left out in turn
  // (they follow the visitor's assumption and scaling, so each row says so)
  const own = `${r.assumption ? '; your assumption, not the published correlation' : ''}${scale ? '; error scaled where chi2 exceeds ndof' : ''}`;
  for (const other of acrossSets(facts, raw)) {
    const set = other.inputs.pdfSet;
    add('output under each PDF set', set, { value: other.mean, error: other.quoted, unit, note: `chi-square ${other.chi2}, probability ${other.p ?? 'none'}${own}` });
    if (other.published && set !== pdfSet) {
      const { row, table } = other.published;
      published(`The paper's combination under ${set} (${table})`, row, { value: row.value, error: row.error, unit });
      published(`The paper's chi-square under ${set} (${table})`, row, { value: row.chi2 });
      published(`The paper's probability under ${set}, per cent (${table})`, row, { value: row.p });
    }
  }
  for (const { left, result } of leaveOneOut(facts, raw)) {
    add('output leaving one out', `without ${label(left)}`, { value: result.mean, error: result.quoted, unit, note: `chi-square ${result.chi2}, probability ${result.p ?? 'none'}${own}` });
  }
  if (abstractApplies(facts, r)) {
    published("The abstract's probability without CDF, per cent", facts.abstract_without_cdf, { value: facts.abstract_without_cdf.p });
  }
  for (const rule of facts.rules) {
    add('method', rule.title, { source_id: rule.sources.join(' '), reference: reference(rule), locator: rule.locator, quote: rule.quote, note: rule.formula });
  }
  return rows;
}
