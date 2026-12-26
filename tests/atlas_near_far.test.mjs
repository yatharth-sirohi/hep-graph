// node --test tests/atlas_near_far.test.mjs
// views/near-far-model.js against Daya Bay's 2012 paper (arXiv:1203.1669), with hand-worked values.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const M = await import('../static/atlas/js/views/near-far-model.js');
const data = JSON.parse(readFileSync(new URL('../data/atlas/models/near-far.json', import.meta.url)));
const model = M.createModel(data);
const published = data.facts.published_sin2;
const near = (got, want, tolerance, what = '') =>
  assert.ok(Math.abs(got - want) <= tolerance, `${what} ${got} is not ${want} +- ${tolerance}`);

test('the page starts in the published case, and a bad input is put right', () => {
  assert.deepEqual(M.DEFAULTS(data), { s2: 0.092, dm2: 2.32, days: 55, flux: 3, det: 0.2, near: true });
  assert.deepEqual(M.normalize(data, { s2: '9', dm2: 'x', days: '54.6', flux: -1, near: '0' }),
    { s2: 0.2, dm2: 2.32, days: 55, flux: 0, det: 0.2, near: false });
});

test('Table II hangs together: rate = candidates over live time, less background', () => {
  const list = M.detectors(data);
  list.forEach((d, i) => near(d.signal / d.live, data.table.ibd_rate.values[i], 0.015, d.id));
  // AD1 by hand: 49.5530 d x 0.8019 = 39.7365 d; 9.82+0.84+3.1+0.2+0.04 = 14.00 a day
  near(list[0].live, 39.7365, 1e-3);
  near(list[0].background, 14.00 * 39.7365, 0.02);
  near(list[3].background, (3.29 + 0.04 + 0.16 + 0.2 + 0.03) * 48.9473 * 0.9547, 1e-6);
  assert.equal(list.slice(3).reduce((s, d) => s + d.candidates, 0), 10416); // the far hall, abstract
  // the two electron and nucleon masses give the paper's "E - 0.78 MeV"
  const f = data.facts;
  near(f.neutron_mass.value - f.proton_mass.value - f.electron_mass.value, f.ibd_offset.value, 0.005);
});

test('spectrum, distances and survival, by hand', () => {
  const { threshold, weight, energy } = model.spectrum;
  near(threshold, 1.806, 0.001); // ((939.565+0.511)^2 - 938.272^2) / (2 x 938.272)
  near(weight.reduce((a, b) => a + b, 0), 1, 1e-12);
  const peak = energy[weight.indexOf(Math.max(...weight))];
  assert.ok(peak > 3 && peak < 4.5, `the detected spectrum peaks near 4 MeV, not ${peak}`);
  // EH3: (1/1912 + 1/1540 + 1/1548) / (1/1912^2 + 1/1540^2 + 1/1548^2)
  near(M.weightedBaseline(data, 'EH3'),
    (1 / 1912 + 1 / 1540 + 1 / 1548) / (1 / 1912 ** 2 + 1 / 1540 ** 2 + 1 / 1548 ** 2), 1e-9);
  near(M.weightedBaseline(data, 'EH3'), 1634, 1);
  // a short baseline: sin^2(x) ~ x^2, so <sin^2> ~ (1.267 dm2 L)^2 <1/E^2>
  const inverse = energy.reduce((s, e, i) => s + weight[i] / e ** 2, 0);
  near(model.meanSin2(10, 2.32e-3) / ((1.267 * 2.32e-3 * 10) ** 2 * inverse), 1, 1e-3);
  // and linear in sin^2 2theta13 apart from the small solar term: 1 - s <sin^2>
  const far = s2 => model.survival('EH3', s2, 2.32e-3);
  near(far(0) - far(0.1), 0.1 * 0.81, 0.005);
  near(far(0.2) - far(0.1), far(0.1) - far(0), 1e-4);
  assert.ok(far(0) > 0.998 && far(0) < 1, 'the solar term alone takes about a tenth of a per cent');
});

test('THE PUBLISHED CASE: sin^2 2theta13 = 0.092 +- 0.016 (stat) +- 0.005 (syst)', () => {
  // Tolerances: 0.005 is the paper's own systematic error (our constant, equal reactor power and one
  // distance per reactor pair are cruder than its Monte Carlo); 0.003 on the errors (G7).
  const fit = model.fit();
  assert.equal(fit.mode, 'data');
  near(fit.best, published.value, 0.005, 'best');
  near(fit.stat, published.stat, 0.003, 'stat');
  near(fit.syst, published.syst, 0.002, 'syst');
  near(fit.min, data.facts.published_chi2.value, 1, 'chi2 (4 degrees of freedom)');
  const got = model.evaluate();
  near(got.significance, data.facts.published_significance.value, 0.3, 'sigma');
  // R = 0.940 +- 0.011 +- 0.004.  By hand: the halls have 0.9836, 0.9865 and 0.9274 of the expected
  // events; with 0.248 of EH1 and 0.752 of EH2, 0.9274 / 0.9858 = 0.9408.
  near(got.ratio.measured, data.facts.published_ratio.value, 0.0015, 'R');
  near(got.ratio.nearWeights.EH1, 0.248, 0.001);
  // so weighted, 4% of one core's uncertainty is left; the paper finds 5%
  near(got.ratio.reactorResidual, data.facts.residual_reactor.value / 100, 0.015, 'reactor residual');
  near(got.ratio.predicted, got.ratio.measured, 0.004, 'R predicted at 0.092');
  near(got.ratio.error, Math.hypot(data.facts.published_ratio.stat, data.facts.published_ratio.syst), 0.001, 'R error');
  near(got.curve.find(p => Math.abs(p.s2 - 0.092) < 1e-9).delta, got.deltaAtS2, 1e-9);
  near(got.deltaAtS2, ((0.092 - fit.best) / fit.error) ** 2, 0.001);
});

test('near detectors: the flux uncertainty cancels with them and swallows the signal without', () => {
  const on = model.fit(), free = model.freeFit();
  near(on.best, free.best, 3e-4, 'a 3% constraint against the paper\'s free normalization');
  near(on.error, free.error, 5e-4);
  near(model.fit({ flux: 5 }).error, model.fit({ flux: 1 }).error, 0.0015, 'near on: flux hardly matters');
  const off = model.fit({ near: false });
  // by hand: 3% of the far rate over its <sin^2> of 0.81 is 0.037
  near(off.syst, 0.03 / 0.81, 0.004);
  assert.ok(off.error > 2 * on.error, 'published exposure: more than twice the total error');
  assert.ok(off.syst > 6 * on.syst, 'and several-fold the systematic');
  assert.ok(model.fit({ near: false, days: 1000 }).error > 5 * model.fit({ days: 1000 }).error);
  // without near detectors the error is in proportion to the flux uncertainty
  near(model.fit({ near: false, flux: 5 }).syst / off.syst, 5 / 3, 0.05);
  assert.ok(model.fit({ near: false, flux: 0 }).error < on.error, 'a perfectly known flux needs no near hall');
  assert.equal(model.evaluate({ near: false }).centralIndependent, false);
  assert.equal(model.evaluate({ near: false, days: 100 }).centralIndependent, true);
  assert.equal(model.evaluate({ near: false }).detectors.filter(d => d.used).length, 3);
  // flux known and 3000 days, the far hall alone still has its six cores: 0.8% x 0.413 = 0.33%
  assert.ok(model.ratio({ near: false, flux: 0, days: 3000 }).error > 0.0033 * 0.92);
  near(model.ratio({ near: false }).error / model.ratio({ near: false }).measured, Math.hypot(0.03, 0.0103), 0.002);
});

test('projections scale: statistics as 1/sqrt(days), systematics stay', () => {
  const [a, b, c] = model.errorAgainstDays({}, [300, 1200, 3000]);
  near(a.stat / b.stat, 2, 0.06);
  near(c.syst, b.syst, 3e-4);
  assert.ok(a.stat > a.syst && c.stat < c.syst, 'systematics take over between 300 and 3000 days');
  assert.ok(model.fit({ days: 1000, det: 0 }).error < model.fit({ days: 1000 }).error);
  assert.ok(model.fit({ days: 3000, det: 2 }).error > 4 * model.fit({ days: 3000, det: 0.2 }).error);
  // Asimov counts: the fit gives back what went in, at both ends of the mixing
  for (const s2 of [0, 0.092, 0.2]) {
    const fit = model.fit({ s2, days: 100 });
    assert.equal(fit.mode, 'projection');
    near(fit.best, s2, 1e-6);
    near(fit.min, 0, 1e-9);
  }
  near(model.fit({ s2: 0.1, dm2: 4, days: 200 }).best, 0.1, 1e-6);
  near(model.evaluate({ s2: 0.1, days: 200 }).significance, 0.1 / model.fit({ s2: 0.1, days: 200 }).error, 0.4);
  const day = model.fit({ days: 1 });
  assert.ok(day.stat <= day.error + 1e-9 && day.error > 0.05 && day.error < 0.2, `one day: ${day.error}`);
  // double the days, twice the far counts
  const far = days => model.evaluate({ days }).detectors[3];
  near(far(200).predicted / far(100).predicted, 2, 1e-9);
  near(far(110).background / far(55).background, 2, 1e-9);
  near(far(110).expected, 2 * 3566.5, 1e-6); // Table II's own exposure is the 55 days
  // the far hall alone at 55 days: root of its 10416 candidates (signal and background both
  // fluctuate) over 10675.4 expected times <sin^2> 0.769
  near(model.fit({ near: false, flux: 0 }).stat, Math.sqrt(10416) / (10675.4 * 0.769), 1e-4);
});

test('the mass splitting moves the answer as the oscillation phase says', () => {
  // The deficit in the data is fixed, so s2 goes as 1 / (<sin^2> far - <sin^2> near).  That
  // difference is largest with the far hall near the oscillation maximum, near 2.4 x 10^-3 eV^2:
  // the best mixing is smallest there and rises on both sides.
  const best = dm2 => model.fit({ dm2 }).best;
  const difference = dm2 => model.survival('EH1', 1, dm2 * 1e-3) - model.survival('EH3', 1, dm2 * 1e-3);
  assert.ok(best(1) > 2 * best(2.32) && best(4) > 1.4 * best(2.32) && best(2.32) < best(1.7));
  near(best(1) / best(2.32), difference(2.32) / difference(1), 0.35);
});

test('the far hall alone, error by error, by hand', () => {
  // flux known, 3000 days: statistics 0.0017; detectors 0.2% / sqrt(3) / 0.81 = 0.0014; background
  // 0.23 of 70.6 a day, / sqrt(3) / 0.81 = 0.0023; six cores at 0.8% with the far hall's shares,
  // 0.8% x 0.413 / 0.81 = 0.0041.  In quadrature 0.0052: each of the four is needed.
  const s = 0.81;
  const share = M.pairs(data, 'EH3').map(p => p.share / 2);
  const cores = 0.008 * Math.hypot(...share, ...share);
  const parts = [model.fit({ near: false, flux: 0, days: 3000 }).stat, 0.002 / Math.sqrt(3) / s,
    0.23 / 70.6 / Math.sqrt(3) / s, cores / s];
  near(Math.hypot(...parts), 0.0052, 0.0002);
  near(model.fit({ near: false, flux: 0, days: 3000 }).error, Math.hypot(...parts), 0.0002);
});

test('Download the numbers: inputs, outputs, the curve and every published value with its quote', () => {
  const rows = M.downloadRows(data, {}, model);
  const of = section => rows.filter(r => r.section === section);
  assert.equal(of('input').length, 6);
  assert.equal(of('curve').length, 101);
  assert.equal(of('detector').length, 36);
  // the error against days and the survival curve, as drawn
  assert.equal(of('days').length, 27);
  assert.equal(of('distance').length, 81);
  assert.ok(of('days').every(r => /not data/.test(r.note)));
  near(rows.find(r => r.name === 'survival at 1650 m').value, model.survivalAt(1650, 0.092, 2.32e-3), 1e-12);
  // both positions of the switch, whichever is on
  for (const [name, inputs] of [['with', {}], ['without', { near: false }]]) {
    for (const from of [rows, M.downloadRows(data, { near: false }, model)]) {
      near(from.find(r => r.name === `error_total_${name}_near_detectors`).value, model.fit(inputs).error, 1e-12, name);
    }
  }
  // the best fit off the slider: the curve downloaded reaches it
  const far = M.downloadRows(data, { dm2: 1 }, model).filter(r => r.section === 'curve');
  assert.equal(far[far.length - 1].name, 'delta_chi2 at sin2_2theta13=0.300');
  const off = M.downloadRows(data, { near: false }, model).filter(r => r.section === 'detector' && /switched off/.test(r.note));
  assert.equal(off.length, 18);
  assert.equal(rows.find(r => r.name === 'AD4 signal').note, '2012 candidates less background');
  near(rows.find(r => r.name === 'best_sin2_2theta13').value, 0.092, 0.005);
  for (const r of of('published')) {
    assert.ok(r.quote && r.locator && r.sources[0].startsWith('src:'), r.name);
  }
  const values = node => (node.values ? node.values.length : 1);
  const count = Object.values(data.facts).concat(Object.values(data.table), Object.values(data.distances),
    Object.values(data.spectrum).flat()).reduce((s, node) => s + values(node), 0);
  assert.equal(of('published').length, count);
  assert.equal(rows.find(r => r.name === 'table2 candidates 4').value, 3528);
  assert.equal(rows.find(r => r.name === 'published_sin2').stat, 0.016);
  const projected = M.downloadRows(data, { days: 500 }, model);
  assert.match(projected.find(r => r.name === 'mode').note, /projection from the 2012 rates, not data/);
  assert.equal(M.downloadRows(data, { near: false }, model).find(r => r.name === 'best_sin2_2theta13'), undefined);
});

test('what the page draws and downloads: survival at a distance, and the outputs on screen', () => {
  // with one reactor at distance L, the curve is the same formula as a hall's average over its reactors
  const byPairs = M.pairs(data, 'EH3').reduce((s, p) => s + p.share * model.survivalAt(p.length, 0.092, 2.32e-3), 0);
  near(byPairs, model.survival('EH3', 0.092, 2.32e-3), 1e-12);
  near(model.survivalAt(0, 0.092, 2.32e-3), 1, 1e-12);
  const names = inputs => M.downloadRows(data, inputs, model).filter(r => r.section === 'output').map(r => r.name);
  assert.ok(names({}).includes('no_oscillation_excluded_by'));
  assert.ok(names({}).includes('delta_chi2_at_input_sin2_2theta13'));
  // near off on the real counts: nothing that gives the central value away as a result
  assert.ok(!names({ near: false }).includes('no_oscillation_excluded_by'));
  const curve = M.downloadRows(data, { near: false }, model).find(r => r.section === 'curve');
  assert.match(curve.note, /only the width/);
});
