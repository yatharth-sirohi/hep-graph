// node --test tests/g_2_inputs_model.test.mjs
// The arithmetic of /atlas/view/g-2-inputs against hand-worked values and the published cases.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as m from '../static/atlas/js/views/g-2-inputs-model.js';

const data = JSON.parse(fs.readFileSync(new URL('../data/atlas/models/g-2-inputs.json', import.meta.url)));
const near = (got, want, tol = 1e-6) => assert.ok(Math.abs(got - want) <= tol, `${got} is not ${want} +- ${tol}`);
const run = (params) => m.compute(data, m.parseState(data, params));
// Published numbers are printed to whole units and sigma to one decimal: half of the last digit.
const PRINTED = 0.5;
const SIGMA = 0.05;

test('April 2021, the starting page: 251(59), 4.2 sigma', () => {
  const out = m.compute(data, m.defaults(data));
  // 116584718.931 + 153.6 + 6931 - 98.3 + 12.4 + 92 = 116591809.631
  near(out.theory.value, 116591809.631, 1e-3);
  near(out.theory.value, 116591810, PRINTED);
  near(out.theory.quadrature, Math.sqrt(0.104 ** 2 + 1 + 1600 + 0.49 + 0.01 + 324), 1e-6);
  assert.equal(out.theory.uncertainty, 43);          // the paper's total, the smaller one
  near(out.difference, 251.369, 1e-3);
  near(out.difference, 251, PRINTED);
  near(out.differenceUncertainty, Math.sqrt(43 ** 2 + 41 ** 2), 1e-9);   // 59.41
  near(out.differenceUncertainty, 59, PRINTED);
  near(out.sigma, 4.2, SIGMA);
  assert.equal(out.status, 'published');
  assert.equal(out.comparison.id, 'april-2021');
});

test('June 2025: 38(63)', () => {
  const out = run({ gt1: 'wp25', gt2: 'wp25', gt3: 'world25' });
  // 116584718.8 + 154.4 + 7132 - 99.6 + 12.4 + 115.5 = 116592033.5
  near(out.theory.value, 116592033.5, 1e-6);
  near(out.theory.uncertainty, Math.sqrt(0.04 + 0.16 + 61 ** 2 + 1.3 ** 2 + 0.01 + 9.9 ** 2), 1e-9);
  near(out.difference, 38, PRINTED);
  near(out.differenceUncertainty, 63, PRINTED);
  assert.equal(out.status, 'published');
});

test('every published comparison comes out of the terms', () => {
  assert.equal(data.published.length, 6);
  for (const p of data.published) {
    const hvp = p.hvp ?? data.editions.find((e) => e.id === p.edition).hvp;
    const out = m.compute(data, { hvp, edition: p.edition, hlbl: null, experiment: p.experiment });
    assert.equal(out.comparison.id, p.id);
    if (p.difference) {
      near(out.difference, p.difference.value, PRINTED);
      near(out.differenceUncertainty, p.difference.uncertainty, PRINTED);
    }
    if (p.sigma) near(out.sigma, p.sigma.value, SIGMA);
  }
});

test('BMW 2024 with the other terms of 2025 is the prediction that paper prints; the drawn ones are named', () => {
  const out = run({ gt1: 'bmw24', gt2: 'wp25', gt3: 'world25' });
  // 116584718.8 + 154.4 + 7151 - 99.6 + 12.4 + 115.5 = 116592052.5, printed 11659205.2(3.6) x 10^-10
  near(out.theory.value, 116592052.5, 1e-6);
  near(out.theory.value, 116592052, PRINTED + 1e-6);
  near(out.theory.uncertainty, 36, 1);
  assert.equal(out.status, 'published');
  assert.equal(out.theory.printed.key, 'total_bmw24');
  assert.equal(out.comparison.id, 'bmw-2024');
  assert.equal(run({ gt1: 'bmw24' }).status, 'yours');
  for (const [id, where] of [['wp20', /Figure 27/], ['tau', /Figure 27/], ['kloe', /Figure 27/], ['bmw20', /2407.*Figure 3/]]) {
    const drawn = run({ gt1: id, gt2: 'wp25' });
    assert.equal(drawn.status, 'figure', id);
    assert.match(drawn.drawn.locator, where);
    assert.equal(drawn.theory.printed, null);
  }
});

test('swapping only the leading hadronic term removes the 2021 tension', () => {
  const out = run({ gt1: 'wp25' });
  near(out.difference, 251.369 - 201, 1e-3);
  assert.ok(out.sigma < 1);
  assert.equal(out.status, 'yours');                 // the other terms are still those of 2020
  near(out.theory.uncertainty, out.theory.quadrature);
  const c = m.changes(data, m.parseState(data, { gt1: 'wp25' }));
  near(c.fromTheory, -201, 1e-6);
  assert.equal(c.fromExperiment, 0);
  near(m.changes(data, m.parseState(data, { gt3: 'world25' })).fromExperiment, 10.5, 1e-6);
});

test('a data set is the mean of its three methods plus the remainder, as Figure 27 does', () => {
  const v = m.choiceValue(data, 'babar');
  near(v.value, (5122 + 5141 + 5144) / 3 + 1873, 1e-6);
  near(v.uncertainty, Math.hypot((37 + 38 + 38) / 3, 22), 1e-9);
  assert.equal(run({ gt1: 'babar', gt2: 'wp25' }).status, 'figure');
  assert.equal(run({ gt1: 'babar' }).status, 'yours');
  assert.ok(m.choiceValue(data, 'cmd3').value > m.choiceValue(data, 'kloe').value + 200);
});

test('at the ends of the controls the difference is linear in each term and sigma goes as 1/uncertainty', () => {
  const low = run({ gt1: '6800~10' });
  const high = run({ gt1: '7250~10' });
  near(low.difference - high.difference, 450, 1e-6);
  const wide = run({ gt1: '6800~200' });
  near(wide.difference, low.difference, 1e-6);
  near(wide.theory.uncertainty ** 2 - low.theory.uncertainty ** 2, 200 ** 2 - 10 ** 2, 1e-6);
  near(wide.sigma * wide.differenceUncertainty, low.sigma * low.differenceUncertainty, 1e-6);
  near(run({ gt2: 'wp20~0~1' }).difference - run({ gt2: 'wp20~250~1' }).difference, 250, 1e-6);
  near(run({ gt2: 'wp20~92~100' }).theory.uncertainty, Math.sqrt(low.theory.uncertainty ** 2 - 100 - 18 ** 2 + 40 ** 2 + 100 ** 2), 1e-6);
});

test('typing a choice\'s own numbers is that choice; anything else is the visitor\'s', () => {
  assert.equal(run({ gt1: '6931~40' }).status, 'published');
  assert.equal(run({ gt1: '7132~61', gt2: 'wp25' }).status, 'published');
  assert.equal(run({ gt1: '6931~41' }).status, 'yours');
  assert.equal(run({ gt2: 'wp20~92~18' }).status, 'published');
  const own = run({ gt2: 'wp20~93~18' });
  assert.equal(own.status, 'yours');
  assert.equal(own.comparison, null);
});

test('curve: passes through the chosen point, falls to zero at the experiment, linear either side', () => {
  const state = m.defaults(data);
  const out = m.compute(data, state);
  const points = m.curve(data, state, { step: 1 });
  assert.equal(points.length, 451);
  near(points.find((p) => p.hvp === 6931).sigma, out.sigma, 1e-9);
  const best = points.reduce((a, b) => (b.sigma < a.sigma ? b : a));
  assert.equal(best.hvp, Math.round(6931 + out.difference));
  near(points[0].sigma, (out.difference + 131) / out.differenceUncertainty, 1e-9);
  near(points.at(-1).sigma, Math.abs(out.difference - 319) / out.differenceUncertainty, 1e-9);
});

test('needed: the theory precision and the hadronic values that give five sigma', () => {
  const want = m.needed(data, m.defaults(data));
  assert.equal(want.target, 5);
  near(want.theoryUncertainty, Math.sqrt((251.369 / 5) ** 2 - 41 ** 2), 1e-3);   // 29.1
  // The other terms carry 43^2 - 40^2 = 249 of the variance.
  near(want.hvpUncertainty, Math.sqrt(want.theoryUncertainty ** 2 - 249), 1e-6);
  near(want.hvpBelow, 6931 + 251.369 - 5 * Math.sqrt(43 ** 2 + 41 ** 2), 1e-3);
  near(want.hvpAbove - want.hvpBelow, 10 * Math.sqrt(43 ** 2 + 41 ** 2), 1e-6);
  const none = m.needed(data, m.parseState(data, { gt1: 'wp25', gt2: 'wp25', gt3: 'world25' }));
  assert.equal(none.theoryUncertainty, null);        // 38/5 is below the experiment's 14.5
  assert.equal(none.hvpUncertainty, null);
});

test('address: defaults left out, round trip, nonsense and out-of-range values', () => {
  assert.deepEqual(m.formatState(data, m.defaults(data)), {});
  for (const params of [{ gt1: 'cmd3', gt2: 'wp25', gt3: 'world25' }, { gt1: '7000~55' }, { gt2: 'wp20~100~20', gt3: 'bnl06' }]) {
    assert.deepEqual(m.formatState(data, m.parseState(data, params)), params);
  }
  assert.deepEqual(m.parseState(data, { gt1: 'x', gt2: 'wp99~1~1', gt3: 'none' }), m.defaults(data));
  assert.deepEqual(m.parseState(data, { gt1: '1~9999' }).hvp, { value: 6800, uncertainty: 200 });
  assert.deepEqual(m.parseState(data, { gt2: 'wp25~999~0' }).hlbl, { value: 250, uncertainty: 1 });
});

test('versus: every choice against every experiment', () => {
  const table = m.versus(data);
  assert.equal(table.length, data.choices.length);
  assert.ok(table.every((line) => line.cells.length === data.experiments.length));
  assert.equal(table.find((l) => l.id === 'wp20').edition, 'wp20');
  assert.equal(table.find((l) => l.id === 'kloe').status, 'figure');
  assert.equal(table.find((l) => l.id === 'bmw24').status, 'published');
});

test('download rows: inputs, outputs, and every published value with its source and quote', () => {
  const rows = m.downloadRows(data, m.defaults(data));
  const get = (section, name) => rows.find((r) => r.section === section && r.name === name);
  assert.equal(get('input', 'leading-order HVP').value, 6931);
  near(get('output', 'number of sigma').value, 4.2, SIGMA);
  assert.equal(get('published', 'printed difference').value, 251);
  assert.match(get('published', 'printed difference').quote, /251 ± 59/);
  const published = rows.filter((r) => r.section === 'published');
  assert.ok(published.every((r) => r.source.startsWith('src:') && r.quote && r.locator));
  // The table uses every term of the data file, so each is listed once with value and uncertainty.
  for (const key of Object.keys(data.terms)) {
    assert.equal(published.filter((r) => r.name === m.termName(data, key)).length, 1, key);
    assert.equal(get('published', `${m.termName(data, key)}, uncertainty`).value, data.terms[key].uncertainty);
  }
  assert.equal(rows.filter((r) => r.section === 'table').length, 3 * data.choices.length * data.experiments.length);
  // No two rows of a section share a name.
  assert.equal(new Set(rows.map((r) => `${r.section}|${r.name}`)).size, rows.length);
  const own = m.downloadRows(data, m.parseState(data, { gt1: '7000~55' }));
  assert.ok(own.some((r) => r.value === 'your own combination, not a published prediction'));
  // One data set: the paper's warning is on the row of the number itself; not for the tau or lattice values.
  const warning = (gt1) => m.downloadRows(data, m.parseState(data, { gt1, gt2: 'wp25' })).find((r) => r.name === 'number of sigma').quote;
  assert.match(warning('cmd3'), /cannot be interpreted as uncertainties/);
  assert.equal(warning('tau'), '');
  assert.equal(warning('wp25'), '');
});
