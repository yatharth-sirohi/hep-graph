// Node tests of static/atlas/js/views/neutron-edm-model.js: node --test tests/neutron_edm_model.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import * as M from '../static/atlas/js/views/neutron-edm-model.js';

const data = JSON.parse(fs.readFileSync(new URL('../data/atlas/models/neutron-edm.json', import.meta.url)));
const f = (key) => data.facts[key].value;
const [PSI, N2] = M.presets(data).map((p) => p.inputs);
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const check = (id) => M.publishedChecks(data).find((c) => c.id === id);

test('the published case: PSI 2020, by hand and against the paper', () => {
  assert.deepEqual(PSI, { field: 11, time: 180, neutrons: 11400, cycles: 54068, visibility: 0.76 });
  // hbar / (2 * 0.76 * 11000 V/cm * 180 s * sqrt(11400)) = 6.582e-16 / 3.2134e8 = 2.0483e-24 e cm
  // per cycle; / sqrt(54068) = 232.53 gives 8.81e-27 e cm.
  const stat = M.statistical(data, PSI);
  near(stat, 0.881, 0.001, 'by hand, 10^-26 e cm');
  // The paper: 1.1e-26. The formula is the counting-only best case, so it must lie below, and the
  // factor is 1.25: 1.08 (8 of 56 cycles without field) times 1.02 (working points) times 1.13.
  near(f('psi_stat') / stat, 1.25, 0.01, 'published over formula');
  assert.ok(Math.abs(stat - f('psi_stat')) / f('psi_stat') < 0.25, 'within 25 % of the published error');
  const gap = M.psiGap(data);
  near(gap.zeroField, Math.sqrt(56 / 48), 1e-12, 'zero-field cycles');
  near(gap.rest, 1.133, 0.002, 'the unexplained rest');
  // Midpoint of the two fits' errors, 1.05: 1.05 / 0.8809 = 1.192; / (1.0801 * 1.0204) = 1.0815.
  near(gap.fitRatio, 1.192, 0.001, 'fit errors over formula');
  near(gap.fitRest, 1.0815, 0.001, 'the rest before rounding');
});

test('the published 90 % limit and fringe width follow from the printed numbers', () => {
  near(M.limit90(data, 1.1, 0.2), 1.646 * 1.118, 0.002, 'by hand');
  near(check('psi-limit').computed, f('psi_limit'), 0.05, '1.8e-26, to its last figure');
  // 1 / (360 s + 16 s / pi) = 1 / 365.09 s = 2.739 mHz; the paper prints 2.7.
  near(M.halfWidth(data, 180), 2.739, 0.001, 'half-width');
});

test("the n2EDM design table: the same formula, within the table's two figures", () => {
  assert.deepEqual(N2, { field: 15, time: 180, neutrons: 121000, cycles: 144000, visibility: 0.8 });
  assert.equal(M.days(data, N2), 500);
  // 5 % covers the printed two figures; the largest gap is the final value, printed as 1.1e-27 where
  // the table's own 2.6e-26 per day over sqrt(500 days) is 1.16e-27.
  for (const id of ['n2edm-per-day', 'n2edm-final', 'n2edm-frequency', 'nedm2016-per-day', 'nedm2016-frequency']) {
    const c = check(id);
    assert.ok(Math.abs(c.computed / c.published - 1) < 0.05, `${id}: ${c.computed} against ${c.published}`);
  }
});

test('scaling at the ends of the knobs: field, visibility and T in proportion, counts as a square root', () => {
  const at = (change) => M.statistical(data, M.normaliseInputs({ ...PSI, ...change }));
  near(at({ field: 1 }) / at({ field: 50 }), 50, 1e-9, 'field');
  near(at({ visibility: 0.01 }) / at({ visibility: 1 }), 100, 1e-9, 'visibility');
  near(at({ neutrons: 100 }) / at({ neutrons: 1e6 }), 100, 1e-9, 'neutrons');
  near(at({ cycles: 1 }) / at({ cycles: 1e6 }), 1000, 1e-9, 'cycles');
  near(at({ neutrons: 22800, cycles: 27034 }), at({}), 1e-12, 'only the product counts');
  assert.equal(at({ visibility: 0 }), null);
  assert.equal(M.results(data, { visibility: 0 }).limit, null);
  assert.equal(M.results(data, { visibility: 0 }).shifts.yours, null);
});

test('the time knob: losses by the storage fit', () => {
  // S(180) = exp(-180/78) + exp(-180/191) = 0.09949 + 0.38969 = 0.48918; S(10) = 1.82866; S(1000) = 0.005326
  near(M.survival(data, 180), 0.48918, 2e-5, 'S(180)');
  near(M.counted(data, { ...PSI, time: 10 }), 11400 * 1.82866 / 0.48918, 1, 'at 10 s');
  near(M.counted(data, { ...PSI, time: 1000 }), 11400 * 0.005326 / 0.48918, 0.1, 'at 1000 s');
  assert.equal(M.counted(data, PSI), 11400);
  for (const time of [10, 1000]) {
    near(M.statistical(data, { ...PSI, time }) * time * Math.sqrt(M.counted(data, { ...PSI, time })),
      M.statistical(data, PSI) * 180 * Math.sqrt(11400), 1e-6, `1/(T sqrt N) at ${time} s`);
  }
  const g = M.gains(data, PSI);
  assert.deepEqual([g.field, g.visibility, g.timeWithoutLosses], [0.5, 0.5, 0.5]);
  near(g.neutrons, Math.SQRT1_2, 1e-12, 'neutrons');
  near(g.cycles, Math.SQRT1_2, 1e-12, 'cycles');
  // S(360) = exp(-360/78) + exp(-360/191) = 0.16176; factor 1/2 * sqrt(0.48918/0.16176) = 0.8695
  near(g.time, 0.8695, 0.0005, 'doubling T with losses');
  const best = M.bestStorageTime(data);
  const perDay = (t) => M.statistical(data, { ...PSI, time: t, cycles: 86400 / (t + 120) });
  assert.ok(best > 150 && best < 300 && perDay(best) <= perDay(best - 5) && perDay(best) <= perDay(best + 5), `${best}`);
});

test('the frequency shift of a dipole on reversing the field', () => {
  // 2 d E / (pi hbar) = 2 * 1e-26 e cm * 11000 V/cm / (pi * 6.582e-16 eV s) = 1.064e-7 Hz
  near(M.frequencyShift(data, 1, 11), 0.1064, 0.0001, 'uHz');
  near(M.frequencyShift(data, 3, 50), 0.1064 * 3 * 50 / 11, 0.002, 'scales with d and E');
  // 1 / (2 pi * 0.76 * 180 * sqrt(11400)) = 10.9 uHz in one cycle: a hundred times the shift
  near(M.frequencyError(data, PSI), 10.9, 0.01, 'uHz');
});

test('the fringe fades with visibility and narrows with time; the made-up points scatter by sqrt(N)', () => {
  const width = M.halfWidth(data, 180);
  near(M.asymmetry(data, PSI, 0), -0.76, 1e-12, 'bottom of the fringe');
  near(M.asymmetry(data, PSI, width / 2), 0, 1e-12, 'working point');
  near(M.asymmetry(data, PSI, width), 0.76, 1e-12, 'top');
  assert.ok(M.halfWidth(data, 1000) < M.halfWidth(data, 10) / 50);
  // The axis stays at 8 mHz, and opens only where a short time puts the working points outside it.
  assert.deepEqual([40, 180, 1000].map((time) => M.fringe(data, { ...PSI, time }).span), [8, 8, 8]);
  const short = M.fringe(data, { ...PSI, time: 10 });
  assert.ok(short.working.every((df) => Math.abs(df) < short.span) && short.curve[0].df === -short.span);
  const points = M.scatter(data, PSI, 500, 7);
  assert.deepEqual(points, M.scatter(data, PSI, 500, 7));
  // At 0.45 of the half-width A = -0.76 cos(0.45 pi) = -0.1189: sigma = sqrt((1 - 0.01413) / 11400)
  near(points[500].sigma, 0.0092994, 1e-7, 'sigma of one made-up cycle');
  const z = points.map((p) => (p.a - M.asymmetry(data, PSI, p.df)) / Math.sqrt((1 - M.asymmetry(data, PSI, p.df) ** 2) / 11400));
  near(z.reduce((s, v) => s + v * v, 0) / z.length, 1, 0.1, 'variance in units of (1 - A^2)/N');
  assert.ok(M.scatter(data, { ...PSI, neutrons: 100, time: 1000 }, 5).every((p) => Math.abs(p.a) <= 1));
});

test('what the page shows for the published case, by hand', () => {
  const r = M.results(data, PSI);
  near(r.total, 0.9033, 0.0002, 'sqrt(0.8809^2 + 0.2^2)');
  near(r.limit, 1.487, 0.001, 'sqrt(2.71) * 0.9033: the best case, below the published 1.8');
  near(r.comparisons.find((c) => c.id === 'psi_limit').ratio, 0.826, 0.001, '1.487 / 1.8');
  near(r.shifts.yours, 0.1582, 0.0002, '1.487 * 0.10639 uHz');
  near(r.shifts.psi_limit, 0.1915, 0.0002, '1.8 * 0.10639 uHz');
  // With counts without end the fixed systematic floor stays: at least sqrt(2.71) * 0.2 = 0.329.
  const best = M.results(data, { field: 50, time: 200, neutrons: 1e6, cycles: 1e6, visibility: 1 });
  near(best.limit, 0.329, 0.001, 'the floor');
});

test('days, inputs, the address and the warnings', () => {
  near(M.days(data, PSI), 54068 * 300 / 86400, 1e-9, 'days');
  const address = M.toAddress(PSI);
  assert.deepEqual(address, { ed1: '11', ed2: '180', ed3: '11400x54068', ed4: '0.76' });
  assert.deepEqual(M.fromAddress(M.toAddress(N2)), N2);
  assert.deepEqual(M.fromAddress({}), PSI);
  assert.deepEqual(M.fromAddress({ ed1: '999', ed2: 'x', ed3: '5', ed4: '-1' }),
    { field: 50, time: 180, neutrons: 100, cycles: 54068, visibility: 0 });
  assert.deepEqual(M.warnings(data, PSI), []);
  assert.deepEqual(M.warnings(data, N2), []);
  assert.deepEqual(M.warnings(data, { ...PSI, field: 20, visibility: 0.9, time: 1000, neutrons: 200000 }).map((w) => w.id),
    ['field', 'visibility', 'time', 'neutrons']);
  assert.deepEqual(M.warnings(data, { ...PSI, visibility: 0, neutrons: 100, time: 1000 }).map((w) => w.id), ['nothing', 'time', 'counts']);
  // alpha sqrt(N) = 0.01 * sqrt(11400) = 1.07: no fringe can be seen in one cycle; 0.76 gives 81.
  assert.deepEqual(M.warnings(data, { ...PSI, visibility: 0.01, cycles: 1 }).map((w) => w.id), ['faint']);
  assert.deepEqual(M.warnings(data, { ...PSI, cycles: 1 }), []);
  assert.deepEqual(M.warnings(data, { ...PSI, time: 10 }).map((w) => w.id), ['short']);
});

test('download rows: inputs, outputs, checks and every published value with its source', () => {
  const rows = M.downloadRows(data, PSI);
  const of = (kind) => rows.filter((r) => r.kind === kind);
  assert.equal(of('input').length, 5);
  assert.equal(of('published').length, Object.keys(data.facts).length);
  assert.ok(of('published').every((r) => r.source && r.paper && r.quote && r.locator));
  assert.equal(of('check').length, M.publishedChecks(data).length);
  assert.equal(of('check').find((r) => r.name.includes('psi-statistical')).quote, data.facts.psi_stat.quote);
  const output = (words) => of('output').find((r) => r.name.includes(words)).value;
  near(output('divided by the limit of PSI, 2020'), 0.826, 0.001, '1.487 / 1.8');
  near(output('T is doubled, with storage losses'), 0.8695, 0.0002, 'as on the page');
  assert.equal(output('Best precession time'), M.bestStorageTime(data));
  assert.equal(of('output').find((r) => r.name === 'Statistical error, counting only').value, M.statistical(data, PSI));
  assert.equal(M.downloadRows(data, { visibility: 0 }).find((r) => r.name === 'Total error').value, 'none');
});
