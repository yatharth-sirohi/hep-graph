// The model of "The missing solar neutrinos, from three reactions" (A67), on the sourced numbers.
// The expected values are worked by hand from the printed fluxes:
//   one standard deviation (10^6 cm^-2 s^-1), each side in quadrature, the sides averaged:
//     CC (sqrt(.06^2 + .09^2) + sqrt(.05^2 + .09^2)) / 2 = (.10817 + .10296) / 2 = .10556
//     ES (sqrt(.24^2 + .12^2) + sqrt(.23^2 + .12^2)) / 2 = (.26833 + .25942) / 2 = .26387
//     NC (sqrt(.44^2 + .46^2) + sqrt(.43^2 + .43^2)) / 2 = (.63655 + .60811) / 2 = .62233
//   weights 89.74, 14.36, 2.582; with r = 0.154 the normal equations are
//     [106.68 4.793; 4.793 2.923] (e, m) = (205.4, 18.42),  so e = 1.773, m = 3.398,
//     error of m = sqrt(106.68 / 288.8) = 0.608,  m / error = 5.59.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as M from '../static/atlas/js/views/solar-neutrinos-three-model.js';

const data = JSON.parse(fs.readFileSync(new URL('../data/atlas/models/solar-neutrinos-three.json', import.meta.url), 'utf8'));
const near = (got, want, tolerance, what) => assert.ok(Math.abs(got - want) <= tolerance,
  `${what}: ${got}, expected ${want} +- ${tolerance}`);
const all = ['cc', 'es', 'nc'];

test('the page starts in the published case', () => {
  const start = M.inputs(data);
  assert.deepEqual(start, { total: 5.17, share: 34, counted: all });
  const point = M.predict(data, start.total, start.share);
  near(point.electron, 1.76, 0.005, 'electron type');     // the slider step of 0.1 %
  near(point.other, 3.41, 0.005, 'mu and tau type');
  near(point.es, 1.76 + 0.154 * 3.41, 0.006, 'ES');
  assert.equal(point.nc, 5.17);
  const c = M.compare(data, point);
  assert.ok(c.crosses, 'the published point is inside all three bands');
  for (const r of c.rows) assert.ok(r.inBand, r.key);
});

test('the three printed fluxes give back the two published ones', () => {
  const f = M.fit(data);
  // Within 3 %: the paper extracts these two in its own signal fit, which carries the correlations.
  near(f.electron, data.facts.electron_flux.value, 0.03 * 1.76, 'electron type');
  near(f.other, data.facts.other_flux.value, 0.03 * 3.41, 'mu and tau type');
  near(f.electron, 1.773, 0.001, 'hand-worked electron type');
  near(f.other, 3.398, 0.001, 'hand-worked mu and tau type');
  near(f.otherError, 0.608, 0.001, 'hand-worked error');
  near(f.electronError, 0.1006, 0.0002, 'sqrt(2.923 / 288.8)');
  near(f.total, 5.171, 0.001, 'total');
  near(f.totalError, 0.5885, 0.001, 'sqrt((106.68 + 2.923 - 2 x 4.793) / 288.8)');
  near(f.share, 34.29, 0.02, '100 x 1.773 / 5.171');
  // Published 5.3; 0.4 allows for the correlations the paper does not print (error 0.61 here, 0.66 there).
  near(f.sigma, data.facts.significance.value, 0.4, 'significance');
  near(f.sigma, 5.59, 0.01, 'hand-worked significance');
  near(M.noChange(data).sigma, f.sigma, 1e-9, 'the two ways of saying it agree');
  near(M.noChange(data).electron, 205.4 / 106.68, 0.001, 'best all-electron Sun');
  near(M.noChange(data).ofModel, 1.9254 / 5.05, 0.001, 'share of the solar model');
});

test('the measured errors are those of the paper', () => {
  near(M.measured(data.facts.cc).sigma, 0.10556, 1e-4, 'CC');
  near(M.measured(data.facts.es).sigma, 0.26387, 1e-4, 'ES');
  near(M.measured(data.facts.nc).sigma, 0.62233, 1e-4, 'NC');
});

test('the pulls and chi-squared of a point', () => {
  // The solar model with no change of type: (5.05 - 1.76) / .10556, (5.05 - 2.39) / .26387, (5.05 - 5.09) / .62233.
  const c = M.compare(data, M.predict(data, 5.05, 100));
  [31.167, 10.081, -0.0643].forEach((pull, i) => near(c.rows[i].pull, pull, 0.003, c.rows[i].key));
  near(c.chi2, 1073.0, 0.3, 'sum of the squares');
  near(M.compare(data, M.predict(data, 5.05, 100), ['nc']).chi2, 0.00413, 1e-4, 'only the counted ones');
  // NC 6.00 is (6.00 - 5.09) / .62233 = 1.46 away: outside a band of one standard deviation.
  const near2 = M.compare(data, M.predict(data, 6, 29.3));
  assert.deepEqual(near2.rows.map((r) => r.inBand), [true, true, false]);
  assert.equal(near2.crosses, false);
});

test('with every neutrino still electron type the three fluxes are equal', () => {
  for (const total of [0, 1.76, 5.05, 10]) {
    const p = M.predict(data, total, 100);
    assert.deepEqual([p.cc, p.es, p.nc, p.other], [total, total, total, 0]);
  }
});

test('the ends of the controls', () => {
  const none = M.predict(data, 10, 0);
  assert.equal(none.cc, 0);
  assert.equal(none.nc, 10);
  near(none.es, 1.54, 1e-12, 'ES sees mu and tau 0.154 times as well');
  for (const key of all) assert.equal(M.predict(data, 0, 34)[key], 0);
  // Linear in the total flux.
  for (const key of all) near(M.predict(data, 8, 34)[key], 2 * M.predict(data, 4, 34)[key], 1e-12, key);
});

test('one reaction can be a dim Sun, two or three cannot', () => {
  for (const key of all) {
    assert.equal(M.fit(data, [key]).determined, false);
    const dim = M.noChange(data, [key]);
    near(dim.chi2, 0, 1e-12, key);
    assert.equal(dim.sigma, 0);
    near(dim.electron, data.facts[key].value, 1e-12, key);
  }
  // CC and ES alone: phi_mt = (2.39 - 1.76) / 0.154 = 4.09, error sqrt(.26387^2 + .10556^2) / .154 = 1.845.
  const early = M.fit(data, ['cc', 'es']);
  near(early.other, 4.0909, 1e-3, 'CC+ES');
  near(early.sigma, 2.217, 0.002, 'CC+ES sigma');
  // CC and NC alone: 5.09 - 1.76 = 3.33, error sqrt(.62233^2 + .10556^2) = .6312.
  const pair = M.fit(data, ['cc', 'nc']);
  near(pair.other, 3.33, 1e-9, 'CC+NC');
  near(pair.sigma, 5.275, 0.002, 'CC+NC sigma');
});

test('bands: a crossing on each band is a flux that reaction measures', () => {
  const b = M.bands(data);
  near(b.cc.mid, 1.76, 1e-12, 'CC line');
  near(b.cc.high - b.cc.low, 2 * 0.10556, 1e-4, 'CC width');
  near(b.nc.mid(1.76), 3.33, 1e-12, 'NC');
  near(b.es.mid(1.76), 0.63 / 0.154, 1e-9, 'ES');
  near(b.es.high(1.76) - b.es.mid(1.76), 0.26387 / 0.154, 1e-3, 'ES width');
});

test('the presets, and the address', () => {
  const p = Object.fromEntries(M.presets(data).map((x) => [x.id, [x.total, x.share]]));
  assert.deepEqual(p, { sno2002: [5.17, 34], model: [5.05, 100], dim: [1.76, 100], sno2011: [5.25, 31.7] });
  const misses = (id) => M.compare(data, M.predict(data, ...p[id])).rows.filter((r) => !r.inBand).map((r) => r.key);
  assert.deepEqual(misses('model'), ['cc', 'es']);
  assert.deepEqual(misses('dim'), ['es', 'nc']);
  assert.deepEqual(misses('sno2011'), []);
  assert.deepEqual(M.inputs(data, { so1: '99', so2: '-3', so3: 'nc.cc' }), { total: 10, share: 0, counted: ['cc', 'nc'] });
  assert.deepEqual(M.inputs(data, { so1: 'x', so2: '', so3: 'zz' }), M.inputs(data));
  assert.deepEqual(M.inputs(data, { so1: '5.053', so2: '31.66' }), { total: 5.05, share: 31.7, counted: all });
});

test('the download holds the inputs, the outputs and every published value with its quote', () => {
  const rows = M.downloadRows(data, M.inputs(data));
  const named = (kind, name) => rows.find((r) => r.kind === kind && r.name === name);
  assert.equal(named('input', 'total flux arriving').value, 5.17);
  assert.equal(named('input', 'share still electron type').value, 34);
  near(named('output', 'predicted flux, elastic scattering').value, 2.2833, 1e-3, 'ES row');
  near(named('output', 'best mu- and tau-type flux').value, 3.398, 0.001, 'fit row');
  near(named('output', 'evidence against no change of type').value, 5.59, 0.01, 'sigma row');
  const published = rows.filter((r) => r.kind === 'published');
  for (const r of published) assert.ok(r.source && r.quote && r.locator, r.name);
  for (const node of [...Object.values(data.facts), ...Object.values(data.formulae)]) {
    assert.ok(published.some((r) => r.quote === node.quote), node.quote);
  }
  assert.equal(named('published', 'measured flux, elastic scattering, statistical error down').value, 0.23);
  assert.equal(named('published', 'measured flux, neutral current, systematic error up').value, 0.46);
  // One reaction fixes no point: no best-point rows, and no made-up number.
  const one = M.downloadRows(data, M.inputs(data, { so3: 'cc' }));
  assert.ok(!one.some((r) => r.name === 'best mu- and tau-type flux'));
  assert.ok(one.every((r) => typeof r.value !== 'number' || Number.isFinite(r.value)));
});
