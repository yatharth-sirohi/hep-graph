// g-2-inputs-model.js — the arithmetic of "Muon g-2: choose the theory input"
// (/atlas/view/g-2-inputs, models amendment A55). No DOM: tested in Node
// (tests/g_2_inputs_model.test.mjs). All numbers come from data/atlas/models/g-2-inputs.json;
// everything here is in units of 1e-11 of a_mu = (g - 2)/2.
//
// THE METHOD  Prediction = QED + electroweak + leading hadronic vacuum polarisation (LO HVP)
// + HVP at higher orders (NLO, NNLO) + hadronic light-by-light (HLbL). Difference = experiment
// - prediction. Its uncertainty is the two uncertainties added in quadrature, the terms of the
// prediction likewise (taken as independent), and the number of sigma is |difference| over it,
// assuming Gaussian errors. One exception: for a White Paper's own set of terms the paper's
// printed total uncertainty is used when it is the smaller one (2020 prints 43 where the rounded
// terms give 44: the paper keeps more digits and the correlations between orders,
// `statements.rounding` and `statements.correlations`); any change of a term returns to plain quadrature.
//
// CONTROLS FOR THE PAGE (stage 2). Start in the published case of April 2021 (difference
// 251(59), 4.2 sigma). Address keys, defaults left out:
//   1. LO HVP, units 1e-11 (gt1): a select of data.choices (grouped by `group`) or "your own"
//      with a value (6800 to 7250, step 1) and its uncertainty (10 to 200, step 1).
//      gt1 = a choice id, or "<value>~<uncertainty>". Default wp20 = 6931(40).
//   2. Which White Paper the OTHER terms come from (gt2): wp20 (default) or wp25. Choosing an
//      LO HVP value never changes it, so that one control changes one thing.
//   3. Light-by-light, value (0 to 250) and uncertainty (1 to 100): the edition's own unless
//      typed (our ranges). gt2 = "<edition>~<value>~<uncertainty>".
//   4. Experimental value (gt3): data.experiments; default world21.
//
// WHAT TO DRAW  The prediction as a stack of its terms (the QED term is more than ten thousand
// times the rest: draw the stack without it, or show it as a number), the prediction and the
// measurement as two points with error bars on one axis, the difference and its sigma large,
// and curve(): sigma against the LO HVP value, with the chosen point, the target (5) and the
// published choices marked. needed() gives how precise theory must be; changes() how much of
// the change since April 2021 came from theory and how much from experiment; versus() is the
// text alternative and the table of every experiment against every LO HVP choice.
//
// WHAT IS ILLUSTRATIVE  Nothing is made up. The page must show a badge when compute().status is
// 'yours' ("your own combination, not a published prediction"), and for 'figure' say that a
// published figure draws this combination but prints no total for it: compute().drawn is the
// statement that names the figure. A hand-typed value is the visitor's, not a calculation. For a
// choice of the group 'data-set' other than tau, say beside the number of sigma that White Paper
// 2025 calls these ranges an illustration of the spread, not uncertainties with a statistical
// meaning (`statements.data_sets_spread`), so that number is not a significance.
//
// WHAT IS LEFT OUT (list on the page)  Correlations between the terms and between experiments
// and theory; non-Gaussian errors; that the data sets disagree beyond their errors, so White
// Paper 2025 gives no data-driven average (`statements.no_data_average`); look-elsewhere and any
// new-physics interpretation. The HLbL range and the 5 sigma target are our choices.
//
// HOW FAR FROM THE PAPERS  With the rounded terms the April 2021 case gives 251.37(59.4),
// 4.23 sigma against the printed 251(59), 4.2; June 2025 gives 38.0(63.5) against 38(63)
// (the printed total 116592033 differs from the sum of its rounded terms, 116592033.5, so the
// sum is used); BMW 2024 gives 116592052.5(35.4), 0.50 sigma, against 116592052(36), 0.5. Each data-set choice is the mean of three printed methods (two pions up to
// 1.8 GeV) plus the White Paper 2020 remainder, as Figure 27 does it; only the inner range
// (mean uncertainty) is used, not the full spread of the methods.

export const KEYS = ['gt1', 'gt2', 'gt3'];
const SCALE = { '10^-11': 1, '10^-10': 10 };
const UNIT = '10^-11';
const OTHER_TERMS = [['qed', 'QED'], ['ew', 'electroweak'], ['nlo', 'HVP, next-to-leading order'],
  ['nnlo', 'HVP, next-to-next-to-leading order']];
const same = (a, b) => Math.abs(a - b) < 1e-6;
const clamp = (x, [lo, hi]) => Math.min(hi, Math.max(lo, x));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const find = (list, id) => list.find((x) => x.id === id);

/** A term of the data file as {value, uncertainty} in units of 1e-11. */
export function term(data, key) {
  const node = data.terms[key];
  return { value: node.value * SCALE[node.unit], uncertainty: node.uncertainty * SCALE[node.unit] };
}

/** The LO HVP of one of data.choices, with the data keys it came from. */
export function choiceValue(data, id) {
  const choice = find(data.choices, id);
  if (!choice.methods) return { ...term(data, choice.term), keys: [choice.term] };
  const cells = choice.methods.map((k) => term(data, k));
  const offset = term(data, choice.offset);
  return {
    value: mean(cells.map((c) => c.value)) + offset.value,
    uncertainty: Math.hypot(mean(cells.map((c) => c.uncertainty)), offset.uncertainty),
    keys: [...choice.methods, choice.offset],
  };
}

/** Whether a choice is one electron-positron data set, whose sigma is no significance (the tau value is not one). */
export const isDataSet = (data, id) => Boolean(find(data.choices, id)?.methods);

/** The starting inputs: {hvp: id | {value, uncertainty}, edition, hlbl: null | {value, uncertainty}, experiment}. */
export function defaults(data) {
  return { ...data.default, hlbl: null };
}

function typed(data, parts, name) {
  if (parts.length !== 2 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  return {
    value: clamp(Number(parts[0]), data.controls[name]),
    uncertainty: clamp(Number(parts[1]), data.controls[`${name}_uncertainty`]),
  };
}

/** Inputs from the address: {gt1, gt2, gt3}, each optional. Anything not understood is the default. */
export function parseState(data, params = {}) {
  const state = defaults(data);
  const gt1 = String(params.gt1 ?? '');
  if (find(data.choices, gt1)) state.hvp = gt1;
  else state.hvp = typed(data, gt1.split('~'), 'hvp') ?? state.hvp;
  const [edition, ...hlbl] = String(params.gt2 ?? '').split('~');
  if (find(data.editions, edition)) {
    state.edition = edition;
    state.hlbl = typed(data, hlbl, 'hlbl');
  }
  if (find(data.experiments, params.gt3)) state.experiment = params.gt3;
  return state;
}

/** The address keys of a state; a default is left out. */
export function formatState(data, state) {
  const base = defaults(data);
  const out = {};
  if (typeof state.hvp !== 'string') out.gt1 = `${state.hvp.value}~${state.hvp.uncertainty}`;
  else if (state.hvp !== base.hvp) out.gt1 = state.hvp;
  if (state.hlbl) out.gt2 = `${state.edition}~${state.hlbl.value}~${state.hlbl.uncertainty}`;
  else if (state.edition !== base.edition) out.gt2 = state.edition;
  if (state.experiment !== base.experiment) out.gt3 = state.experiment;
  return out;
}

/** Everything the page shows for one set of inputs. */
export function compute(data, state) {
  const edition = find(data.editions, state.edition);
  const hvp = typeof state.hvp === 'string' ? choiceValue(data, state.hvp) : { ...state.hvp, keys: [] };
  // Which choice the number is: typing a choice's own value and uncertainty is that choice.
  const choice = typeof state.hvp === 'string' ? find(data.choices, state.hvp)
    : data.choices.find((c) => {
      const v = choiceValue(data, c.id);
      return same(v.value, hvp.value) && same(v.uncertainty, hvp.uncertainty);
    }) ?? null;
  const printedHlbl = term(data, edition.hlbl);
  const hlbl = state.hlbl ?? printedHlbl;
  const totalKey = !choice ? null : choice.id === edition.hvp ? edition.total : choice.totals?.[edition.id] ?? null;
  const ownHlbl = !same(hlbl.value, printedHlbl.value) || !same(hlbl.uncertainty, printedHlbl.uncertainty);

  const terms = OTHER_TERMS.map(([id, label]) => ({ id, label, ...term(data, edition[id]), keys: [edition[id]] }));
  terms.splice(2, 0, { id: 'hvp_lo', label: 'HVP, leading order', value: hvp.value, uncertainty: hvp.uncertainty, keys: hvp.keys });
  terms.push({ id: 'hlbl', label: 'hadronic light-by-light', value: hlbl.value, uncertainty: hlbl.uncertainty, keys: ownHlbl ? [] : [edition.hlbl] });

  let status = 'yours';
  if (!ownHlbl && choice) {
    if (totalKey) status = 'published';
    else if (choice.drawn && edition.id === data.editions.at(-1).id) status = 'figure';
  }
  const value = terms.reduce((a, t) => a + t.value, 0);
  const quadrature = Math.sqrt(terms.reduce((a, t) => a + t.uncertainty ** 2, 0));
  const printed = status === 'published' ? { ...term(data, totalKey), key: totalKey } : null;
  const printedUsed = printed !== null && printed.uncertainty < quadrature;
  const uncertainty = printedUsed ? printed.uncertainty : quadrature;
  const experiment = term(data, find(data.experiments, state.experiment).term);
  const difference = experiment.value - value;
  const differenceUncertainty = Math.hypot(uncertainty, experiment.uncertainty);
  return {
    hvp: { value: hvp.value, uncertainty: hvp.uncertainty, choice: choice?.id ?? null },
    hlbl: { value: hlbl.value, uncertainty: hlbl.uncertainty, own: ownHlbl },
    terms, edition: edition.id, status, drawn: status === 'figure' ? data.statements[choice.drawn] : null,
    theory: { value, uncertainty, quadrature, printed, printedUsed },
    experiment: { id: state.experiment, ...experiment },
    difference, differenceUncertainty,
    sigma: Math.abs(difference) / differenceUncertainty,
    comparison: status === 'published'
      ? data.published.find((p) => (p.hvp ?? edition.hvp) === choice.id && p.edition === edition.id && p.experiment === state.experiment) ?? null : null,
  };
}

/** Sigma against the LO HVP value, everything else (uncertainties too) as chosen. */
export function curve(data, state, { step = 5 } = {}) {
  const out = compute(data, state);
  const [lo, hi] = data.controls.hvp;
  const points = [];
  for (let i = 0; lo + i * step <= hi + 1e-9; i += 1) {
    const hvp = lo + i * step;
    const difference = out.difference - (hvp - out.hvp.value);
    points.push({ hvp, difference, sigma: Math.abs(difference) / out.differenceUncertainty });
  }
  return points;
}

/**
 * What it would take to show `target` sigma with the chosen experiment. `theoryUncertainty`: the
 * largest total theory uncertainty that does it at the present difference (null: not even a
 * perfect prediction would); `hvpUncertainty`: the same for the LO HVP term alone, the other
 * terms' uncertainties kept (null: not even an exact LO HVP); `hvpBelow` and `hvpAbove`: the
 * LO HVP values at which the present uncertainties give `target` sigma (experiment above and
 * below the prediction).
 */
export function needed(data, state, target = data.controls.target_sigma) {
  const out = compute(data, state);
  const root = (x) => (x >= 0 ? Math.sqrt(x) : null);
  const allowed = (out.difference / target) ** 2 - out.experiment.uncertainty ** 2;
  const others = out.theory.uncertainty ** 2 - out.hvp.uncertainty ** 2;
  const match = out.hvp.value + out.difference;            // the LO HVP that meets the experiment
  return {
    target,
    theoryUncertainty: root(allowed),
    hvpUncertainty: allowed >= 0 ? root(allowed - others) : null,
    hvpBelow: match - target * out.differenceUncertainty,
    hvpAbove: match + target * out.differenceUncertainty,
  };
}

/** The difference now against the published starting case, split into its two sides. */
export function changes(data, state) {
  const now = compute(data, state);
  const then = compute(data, defaults(data));
  return {
    from: then.difference, to: now.difference,
    fromTheory: then.theory.value - now.theory.value,
    fromExperiment: now.experiment.value - then.experiment.value,
    sigmaFrom: then.sigma, sigmaTo: now.sigma,
  };
}

/**
 * Every experiment against every LO HVP choice. A White Paper's own value takes its own other
 * terms; every other choice takes the newest White Paper's (as its Figure 27 does).
 */
export function versus(data) {
  return data.choices.map((choice) => {
    const edition = data.editions.find((e) => e.hvp === choice.id) ?? data.editions.at(-1);
    const cells = data.experiments.map((e) => compute(data, { hvp: choice.id, edition: edition.id, hlbl: null, experiment: e.id }));
    return { id: choice.id, label: choice.label, edition: edition.id, status: cells[0].status, theory: cells[0].theory, cells };
  });
}

const row = (section, name, value, unit, node) => ({
  section, name, value, unit,
  source: node ? node.sources.join(' ') : '',
  quote: node ? node.quote : '',
  locator: node ? node.locator : '',
});

/** What a published value is, in words, for the download. */
export function termName(data, key) {
  for (const e of data.editions) {
    const label = [...OTHER_TERMS, ['hlbl', 'hadronic light-by-light'], ['total', 'printed prediction']]
      .find(([id]) => e[id] === key)?.[1];
    if (label) return `${e.label}: ${label}`;
  }
  const experiment = data.experiments.find((e) => e.term === key);
  if (experiment) return `Experiment: ${experiment.label}`;
  for (const c of data.choices) {
    if (c.term === key) return `Leading-order HVP: ${c.label}`;
    if (Object.values(c.totals ?? {}).includes(key)) return `Printed prediction: ${c.label}`;
    if (c.offset === key) return 'Leading-order HVP without two pions up to 1.8 GeV, from White Paper 2020';
    const method = c.methods?.indexOf(key) ?? -1;
    if (method >= 0) return `Two pions up to 1.8 GeV: ${c.label}, method ${['CHKLS', 'DHMZ', 'KNTW'][method]}`;
  }
  throw new Error(`no name for the term ${key}`);
}

/** "Download the numbers": plain rows {section, name, value, unit, source, quote, locator}. */
export function downloadRows(data, state) {
  const out = compute(data, state);
  const experiment = find(data.experiments, state.experiment);
  const edition = find(data.editions, state.edition);
  const want = needed(data, state);
  const rows = [
    row('input', 'leading-order HVP', out.hvp.value, UNIT),
    row('input', 'leading-order HVP, uncertainty', out.hvp.uncertainty, UNIT),
    row('input', 'leading-order HVP taken from', out.hvp.choice ? find(data.choices, out.hvp.choice).label : 'your own value', ''),
    row('input', 'other terms taken from', edition.label, ''),
    row('input', 'light-by-light', out.hlbl.value, UNIT),
    row('input', 'light-by-light, uncertainty', out.hlbl.uncertainty, UNIT),
    row('input', 'light-by-light taken from', out.hlbl.own ? 'your own value' : edition.label, ''),
    row('input', 'experimental value taken from', experiment.label, ''),
  ];
  for (const t of out.terms) {
    rows.push(row('output', t.label, t.value, UNIT), row('output', `${t.label}, uncertainty`, t.uncertainty, UNIT));
  }
  rows.push(
    row('output', 'prediction, sum of the terms', out.theory.value, UNIT),
    row('output', 'prediction uncertainty', out.theory.uncertainty, UNIT, out.theory.printedUsed ? data.statements.rounding : null),
    row('output', 'experiment', out.experiment.value, UNIT),
    row('output', 'experiment uncertainty', out.experiment.uncertainty, UNIT),
    row('output', 'experiment minus prediction', out.difference, UNIT),
    row('output', 'experiment minus prediction, uncertainty', out.differenceUncertainty, UNIT),
    // For a single data set the paper's warning goes with the number.
    row('output', 'number of sigma', out.sigma, '', isDataSet(data, out.hvp.choice) ? data.statements.data_sets_spread : null),
    row('output', 'combination', { published: 'a published prediction', figure: 'drawn in a published figure, which prints no total for it',
      yours: 'your own combination, not a published prediction' }[out.status], '', out.drawn),
    row('output', `largest theory uncertainty for ${want.target} sigma`, want.theoryUncertainty ?? 'none reaches it', want.theoryUncertainty === null ? '' : UNIT),
  );
  // Every published value used: the chosen terms, the measurement and the printed total.
  const used = new Set([...out.terms.flatMap((t) => t.keys), experiment.term, out.theory.printed?.key ?? edition.total]);
  const published = (name, key) => {
    const node = data.terms[key];
    rows.push(row('published', name, node.value, node.unit, node),
      row('published', `${name}, uncertainty`, node.uncertainty, node.unit, node));
  };
  for (const key of used) published(termName(data, key), key);
  if (out.comparison?.difference) {
    const node = out.comparison.difference;
    rows.push(row('published', 'printed difference', node.value, node.unit, node),
      row('published', 'printed difference, uncertainty', node.uncertainty, node.unit, node));
  }
  if (out.comparison?.sigma) rows.push(row('published', 'printed number of sigma', out.comparison.sigma.value, '', out.comparison.sigma));
  for (const [key, node] of Object.entries(data.statements)) {
    rows.push(row('published', `statement: ${key.replaceAll('_', ' ')}`, '', '', node));
  }
  // The table of every experiment against every choice, then the values it needs that are not above.
  for (const line of versus(data)) {
    line.cells.forEach((cell) => {
      const name = `${line.label} against ${find(data.experiments, cell.experiment.id).label}`;
      rows.push(row('table', `${name}: difference`, cell.difference, UNIT),
        row('table', `${name}: its uncertainty`, cell.differenceUncertainty, UNIT),
        row('table', `${name}: sigma`, cell.sigma, ''));
    });
    for (const key of line.cells.flatMap((cell) => [...cell.terms.flatMap((t) => t.keys),
      find(data.experiments, cell.experiment.id).term]).concat(line.theory.printed?.key ?? [])) {
      if (!used.has(key)) { used.add(key); published(termName(data, key), key); }
    }
  }
  return rows;
}
