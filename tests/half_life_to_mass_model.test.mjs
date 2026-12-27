// node --test tests/half_life_to_mass_model.test.mjs
// "From a half-life limit to a neutrino mass": the pure model against hand-worked values and the
// numbers the papers print (the published numbers are read from the data file, which quotes them).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as m from '../static/atlas/js/views/half-life-to-mass-model.js';

const d = JSON.parse(fs.readFileSync(new URL('../data/atlas/models/half-life-to-mass.json', import.meta.url)));
const close = (got, want, tol, what = '') => assert.ok(Math.abs(got - want) <= tol, `${what} ${got} is not ${want} +- ${tol}`);
const c = d.comparisons;

test('hand-worked: 76Ge, 1e27 yr, M = 2.66 gives 77.48 meV', () => {
  // G T = 2.363e12, sqrt = 1.537205e6; x gA^2 1.6129 x M 2.66 = 6.5951e6; me 5.1099895e8 meV / that
  close(m.effectiveMass(d, 'ge76', 1e27, 2.66), 77.48, 0.01);
});

test('published case: KamLAND-Zen 28-122 meV and every row of its Table II, within 1 meV', () => {
  // 1 meV: the paper rounds the half-life to 3.8e26 yr and prints three figures; rows are ~0.5% low.
  const span = m.nmeSpan(d, 'xe136', c.kamland_zen.half_life);
  close(span.low, c.kamland_zen.low, 1);
  close(span.high, c.kamland_zen.high, 1);
  let rows = 0;
  for (const row of c.kamland_zen_rows.rows) {
    const got = m.massTable(d, 'xe136', 3.8e26).filter((r) => r.id === row.id);
    assert.equal(got.length, row.masses.length, row.id);
    got.forEach((g, n) => { close(g.mass, row.masses[n], 1, g.key); rows += 1; });
  }
  assert.equal(rows, 16);
  close(m.compute(d, m.defaults(d)).mass, 28, 1);                       // the page's first number
});

test('second case: LEGEND-200 planned sensitivity, 34-78 meV within 1 meV', () => {
  const p = c.legend_200_plan;
  close(m.effectiveMass(d, p.isotope, p.half_life, p.matrix_high), p.low, 1);
  close(m.effectiveMass(d, p.isotope, p.half_life, p.matrix_low), p.high, 1);
});

test('GERDA 79-180 meV to 3 meV (its matrix elements are named only by reference)', () => {
  const p = c.gerda;
  close(m.effectiveMass(d, p.isotope, p.half_life, p.matrix_high), p.low, 3);
  close(m.effectiveMass(d, p.isotope, p.half_life, p.matrix_low), p.high, 3);
});

test('scaling at the ends of the controls', () => {
  const at = (T, M, gA) => m.effectiveMass(d, 'xe136', T, M, gA);
  close(at(1e24, 3, 1.27) / at(1e29, 3, 1.27), Math.sqrt(1e5), 1e-6, 'half-life');
  close(at(1e26, 0.5, 1.27) / at(1e26, 8, 1.27), 16, 1e-9, 'matrix element');
  close(at(1e26, 3, 0.6) / at(1e26, 3, 1.27), (1.27 / 0.6) ** 2, 1e-9, 'gA');
  close(m.effectiveMass(d, 'ge76', 1e26, 3) / at(1e26, 3, 1.27), Math.sqrt(14.54 / 2.363), 1e-9, 'phase space');
  for (const iso of d.isotopes) {
    close(m.halfLifeToReach(d, iso.id, m.effectiveMass(d, iso.id, 4e25, 3, 0.9), 3, 0.9) / 4e25, 1, 1e-9);
  }
});

test('the allowed regions at zero lightest mass, by hand', () => {
  // NO: terms 0, 0.308 x 0.97785 x 8.654 = 2.606, 0.02215 x 50.130 = 1.110 meV
  const no = m.band(d, 'NO', 0);
  close(no.min, 1.496, 0.003);
  close(no.max, 3.716, 0.003);
  // IO: m1 = 49.08, m2 = 49.84; 0.97769 x (0.692 x 49.08 -+ 0.308 x 49.84)
  const io = m.band(d, 'IO', 0);
  close(io.min, 18.20, 0.02);
  close(io.max, 48.21, 0.02);
});

test('floor of the inverted ordering against the published 18.4 +- 1.3 meV', () => {
  close(m.invertedFloor(d), c.inverted_floor.value, c.inverted_floor.uncertainty);
});

test('3 sigma is wider than best fit; a cancellation inside the ranges gives zero', () => {
  for (const o of ['NO', 'IO']) {
    for (const light of [0.1, 1, 30, 1000]) {
      const best = m.band(d, o, light), wide = m.band(d, o, light, '3sigma');
      assert.ok(wide.min <= best.min + 1e-9 && wide.max >= best.max - 1e-9 && best.min <= best.max, `${o} ${light}`);
    }
  }
  assert.equal(m.band(d, 'NO', 5).min, 0);
  assert.ok(m.band(d, 'IO', 0, '3sigma').min > 14);
  // degenerate masses: the edge tends to the sum of weights, and both orderings meet
  close(m.band(d, 'NO', 1000).max / 1000, 1, 0.01);
  close(m.band(d, 'IO', 1000).min / m.band(d, 'NO', 1000).min, 1, 0.01);
});

test('corners led by different terms mean some point between them cancels', () => {
  // Made-up, very wide solar angle: at sin^2 = 0.1 the first mass leads, at 0.9 the second; each
  // corner alone leaves a positive remainder, but sin^2 = 0.5 gives nearly nothing.
  const wide = structuredClone(d);
  Object.assign(wide.oscillation.NO.s12, { low: 0.1, high: 0.9 });
  assert.equal(m.band(wide, 'NO', 1000, '3sigma').min, 0);
});

test('the lightest mass KamLAND-Zen allows, 84-353 meV, to 5%', () => {
  // 5%: the paper used NuFIT 5.0 and the oscillation uncertainties; here NuFIT 6.0 at best fit.
  const most = (mbb) => Math.max(m.lightestAllowed(d, 'NO', mbb), m.lightestAllowed(d, 'IO', mbb));
  close(most(c.kamland_zen.low), c.kamland_zen_lightest.low, 0.05 * 84);
  close(most(c.kamland_zen.high), c.kamland_zen_lightest.high, 0.05 * 353);
  assert.ok(m.lightestAllowed(d, 'NO', 122, '3sigma') > m.lightestAllowed(d, 'NO', 122));
  assert.equal(m.lightestAllowed(d, 'IO', 10), null, 'a 10 meV limit excludes the inverted ordering');
  assert.ok(m.lightestAllowed(d, 'NO', 10) > 0);
});

test('sum of masses and beta-decay mass at zero lightest mass', () => {
  const no = m.elsewhere(d, 'NO', 0), io = m.elsewhere(d, 'IO', 0);
  close(no.sum, 8.654 + 50.130, 0.01);
  close(no.beta, Math.sqrt(0.3012 * 74.9 + 0.02215 * 2513), 0.01);
  close(io.sum, 49.08 + 49.84, 0.02);
});

test('comparing limits: xenon is strongest under the whole span, sorted by the weak end', () => {
  const rows = m.compareLimits(d);
  assert.deepEqual(rows.map((r) => r.isotope), ['xe136', 'ge76', 'te130', 'se82', 'mo100']);
  for (const r of rows) assert.ok(r.low < r.high);
  const shell = m.compareLimits(d, 1.27, 'shell');
  close(shell[0].high, m.effectiveMass(d, 'xe136', 3.8e26, 1.63), 1e-9);
});

test('one calculation at a time: xenon is the stronger limit in each, by very different amounts', () => {
  const rows = Object.fromEntries(m.compareByCalculation(d).map((r) => [r.id, r]));
  assert.equal(Object.keys(rows).length, 13);
  // By hand: xe/ge = (M_ge / M_xe) sqrt(2.363 x 1.8 / (14.54 x 3.8)) = 0.27746 M_ge / M_xe
  const ratio = (id) => rows[id].masses.xe136.low / rows[id].masses.ge76.low;
  close(ratio('mustonen-engel-2013'), 0.27746 * 5.09 / 1.55, 1e-4);      // 0.911, nearly equal
  close(ratio('vaquero-2013'), 0.27746 * 5.55 / 4.77, 1e-4);             // 0.323, xenon far stronger
  for (const r of Object.values(rows)) {
    for (const x of Object.values(r.masses)) assert.ok(x.low <= x.high, r.id);
    if (r.masses.ge76) assert.ok(r.masses.xe136.high < r.masses.ge76.low, `${r.id}: xenon is stronger`);
  }
  assert.ok(rows['fang-2018'].masses.xe136.low < rows['fang-2018'].masses.xe136.high);
  assert.equal(rows['terasaki-2020'].masses.ge76, undefined);            // not computed for germanium
});

test('a weak limit is not cut off: the allowed lightest mass follows the effective mass', () => {
  // nearly equal masses at best fit: edge / m = 0.97785 x (1 - 2 x 0.308) - 0.02215 = 0.35334
  const mbb = m.effectiveMass(d, 'ge76', 1e24, 0.5, 0.6);                // 58 eV, the weakest inputs
  close(m.lightestAllowed(d, 'NO', mbb) / (mbb / 0.35334), 1, 1e-3);
  assert.ok(m.lightestAllowed(d, 'NO', mbb, '3sigma') > m.lightestAllowed(d, 'NO', mbb));
});

test('every output follows the inputs, away from the defaults', () => {
  // 5.1099895e8 / (0.81 x 3 x sqrt(2.363e-15 x 1.8e26) = 6.5218e5) = 322.44 meV
  const inputs = { isotope: 'ge76', halfLife: 1.8e26, nme: 3, gA: 0.9, lightest: 25 };
  const out = m.compute(d, inputs);
  close(out.mass, 322.44, 0.02);
  close(out.halfLifeForFloor / (1.8e26 * (322.44 / 18.199) ** 2), 1, 1e-3);
  close(out.table.find((r) => r.id === 'coraggio-2020').mass, 322.44 * 3 / 2.66, 0.02);
  close(out.span.low, 322.44 * 3 / 6.34, 0.02);
  // best fit: nearly equal masses, 322.44 / 0.35334 = 912.5; 3 sigma is looser
  close(out.lightestAllowed.NO.best, 912.5, 2);
  assert.ok(out.lightestAllowed.NO.wide > 1100);
  const value = (name) => m.downloadRows(d, inputs).find((r) => r.name === name).value;
  close(value('KamLAND-Zen, complete dataset (2024): smallest effective mass limit'), 28.257 * (1.27 / 0.9) ** 2, 0.01);
  close(value('limit of xe136 under López Vaquero et al. 2013'), 28.257 * (1.27 / 0.9) ** 2, 0.01);
  // an isotope the default calculation does not cover starts from its largest matrix element
  const less = structuredClone(d);
  less.isotopes[0].matrix_elements = less.isotopes[0].matrix_elements.filter((c) => c.id !== 'vaquero-2013');
  assert.equal(m.parseInputs(less, { hm1: 'ge76' }).nme, 'deppisch-2020');
});

test('address: round trip, defaults, clamping', () => {
  const start = m.defaults(d);
  assert.deepEqual(m.parseInputs(d, {}), start);
  assert.deepEqual(m.parseInputs(d, m.formatInputs(start)), start);
  const other = { isotope: 'ge76', halfLife: 1.8e26, nme: 'fang-2018.2', gA: 0.9, lightest: 25 };
  assert.deepEqual(m.parseInputs(d, m.formatInputs(other)), other);
  assert.equal(m.parseInputs(d, { hm1: 'ge76' }).halfLife, 1.8e26);      // its published limit
  assert.equal(m.parseInputs(d, { hm1: 'ge76' }).nme, 'vaquero-2013');
  assert.equal(m.parseInputs(d, { hm1: 'mo100', hm2: 'menendez-2018' }).nme, 'vaquero-2013');
  const wild = m.parseInputs(d, { hm1: 'xe136_1e40', hm2: '99', hm3: '0', hm4: '-3' });
  assert.deepEqual([wild.halfLife, wild.nme, wild.gA, wild.lightest], [1e29, 8, 0.6, 0.1]);
  assert.deepEqual(m.parseInputs(d, { hm1: 'u238_1', hm2: 'x', hm3: '', hm4: 'NaN' }), start);
});

test('download rows: inputs, outputs and every published value with source and quote', () => {
  const rows = m.downloadRows(d, m.defaults(d));
  const of = (kind) => rows.filter((r) => r.kind === kind);
  assert.equal(of('input').length, 6);
  assert.equal(of('output').find((r) => r.name === 'effective mass, upper limit').value, m.compute(d, m.defaults(d)).mass);
  assert.equal(of('output').filter((r) => r.name.startsWith('effective mass, ') && r.name.includes('(M = ')).length, 16);
  close(of('output').find((r) => r.name === 'limit of ge76 under Song et al. 2017').value, 80.43, 0.01);
  assert.equal(of('output').find((r) => r.name === 'limit of xe136 under Fang et al. 2018').value, '114.224 to 121.427');
  for (const r of of('published')) assert.ok(r.source_id && r.quote && r.locator && r.value !== undefined && r.value !== '', r.name);
  // LEGEND-200's plan: the row beside the quote of its inputs holds the inputs, not the result
  const plan = of('published').filter((r) => r.name.startsWith('LEGEND-200 planned'));
  assert.deepEqual(plan.map((r) => [r.value, r.unit]), [[1e27, 'yr'], ['2.66 to 6.04', ''], ['34 to 78', 'meV']]);
  // every quote in the data file that the page uses is among the rows
  const quotes = new Set(of('published').map((r) => r.quote));
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.quote) assert.ok(quotes.has(n.quote), `no row for ${n.quote}`);
    Object.values(n).forEach(walk);
  };
  walk(d);
});

test('the page: which published result the inputs are, and its span', () => {
  const start = m.defaults(d);
  assert.equal(m.publishedCase(d, start), 'kamland_zen');
  assert.equal(m.publishedCase(d, { ...start, nme: 3, lightest: 50 }), 'kamland_zen'); // the span does not depend on them
  assert.equal(m.publishedCase(d, { ...start, gA: 1 }), null);
  assert.equal(m.publishedCase(d, { ...start, halfLife: 3.9e26 }), null);
  assert.equal(m.publishedCase(d, m.parseInputs(d, { hm1: 'ge76' })), 'gerda');
  assert.equal(m.publishedCase(d, m.parseInputs(d, { hm1: 'ge76_1e27' })), 'legend_200_plan');
  close(m.publishedSpan(d, 'kamland_zen').low, c.kamland_zen.low, 1);
  close(m.publishedSpan(d, 'legend_200_plan').low, c.legend_200_plan.low, 1);
  close(m.publishedSpan(d, 'legend_200_plan').high, c.legend_200_plan.high, 1);
  close(m.publishedSpan(d, 'gerda').high, c.gerda.high, 3);
});

test('the page: the address holds only what was changed, and a typed plus survives', () => {
  assert.deepEqual(m.addressValues(d, m.defaults(d)), {});
  assert.deepEqual(m.addressValues(d, { ...m.defaults(d), gA: 1 }), { hm3: '1' });
  assert.equal(m.parseInputs(d, { hm1: 'xe136_2e 26' }).halfLife, 2e26); // "+" decoded as a space
});

test('the page: CSV rows name the paper of every published value', () => {
  const sources = { byId: Object.fromEntries(m.sourceIds(d).map((id) => [id, { title: `T ${id}`, reference: { arxiv: '1' } }])) };
  const rows = m.csvRows(d, m.defaults(d), sources);
  assert.equal(rows.length, m.downloadRows(d, m.defaults(d)).length);
  for (const r of rows) {
    assert.equal(r.length, m.CSV_HEADER.length);
    if (r[0] === 'published') assert.ok(r[5].startsWith('T src:') && r[5].includes('arXiv:1') && r[6], r[1]);
  }
  assert.ok(m.sourceIds(d).includes('src:dbd-nist-electron-mass'));
});
