// CRC (A64): the model of "how much ground for the highest-energy cosmic rays", against the papers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import * as m from '../static/atlas/js/views/cosmic-ray-count-model.js';

const data = JSON.parse(readFileSync(new URL('../data/atlas/models/cosmic-ray-count.json', import.meta.url)));
const close = (a, b, rel, what = '') => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${what} ${a} is not ${b} within ${rel}`);
const PUB = m.publishedInputs(data);

test('the published inputs: exposure 60,400 = aperture of 3000 km² to 60° × 8.545 years', () => {
  close(m.aperture(3000, 60), Math.PI * 3000 * 0.75, 1e-12);
  close(PUB.years, 60400 / (Math.PI * 2250), 1e-12);
  close(m.counts(data, {}).exposure, 60400, 1e-12);
});

test('the published case: the fitted spectrum times the exposure is the paper\'s event count', () => {
  const c = m.counts(data, {});
  // 201,976 is the paper's count with the resolution removed, what its fit describes. 0.5%: the
  // rounding of the printed fit (0.2% from the ankle at 5.0e18, 0.15% from the indices) adds to about that.
  close(c.expected, 201976, 0.005, 'unfolded');
  // 215,030 is the detected count; the paper's correction is up to 8%, and the fit must be below it.
  close(c.expected, 215030, 0.08, 'detected');
  assert.ok(c.expected < 215030);
});

test('every published check is inside its tolerance', () => {
  for (const k of m.publishedChecks(data)) close(k.computed, k.published, k.tolerance, k.id);
});

test('a power law by hand: below the first break and far above the last', () => {
  const at = (e) => 1.315e-18 * (e / 10 ** 18.5) ** -3.29;
  close(m.flux(data, 3e18), at(3e18) * (1 + (3e18 / 5e18) ** 20) ** (0.78 * 0.05), 1e-9);
  const slope = (a, b) => -Math.log(m.flux(data, b) / m.flux(data, a)) / Math.log(b / a);
  close(slope(2.6e18, 3e18), 3.29, 1e-3);
  close(slope(7e18, 8e18), 2.51, 0.002);
  close(slope(2.5e19, 2.8e19), 3.05, 0.002);
  close(slope(1e20, 2e20), 5.1, 1e-3);
  // The integral of the last power law: J(E) E / (γ4 − 1).
  close(m.integralFlux(data, 1e20), m.flux(data, 1e20) * 1e20 / 4.1, 1e-4);
});

test('each bin agrees with Table VI within its counting error', () => {
  const { bins } = m.counts(data, {});
  assert.equal(bins.length, 20);
  assert.deepEqual([bins[0].log10Centre, bins[19].log10Centre], [18.45, 20.35]);
  for (const b of bins.filter((x) => x.paper.unfolded > 0)) {
    const allowed = Math.max(3 * Math.sqrt(b.expected), 0.02 * b.expected);
    assert.ok(Math.abs(b.expected - b.paper.unfolded) <= allowed, `${b.log10Centre}: ${b.expected} vs ${b.paper.unfolded}`);
  }
});

test('the bins and the rest add to the total, also when the lowest energy cuts a bin', () => {
  for (const energy of [2.5e18, 1.3e19, 2e20]) {
    const c = m.counts(data, { energy });
    close(c.bins.reduce((s, b) => s + b.expected, 0) + c.above, c.expected, 1e-6, `from ${energy}`);
  }
  const cut = m.counts(data, { energy: 1.3e19 }).bins[0];
  assert.ok(cut.partial && cut.lo === 1.3e19 && cut.paper === null);
});

test('scaling at the ends of the controls', () => {
  for (const energy of [2.5e18, 2e20]) {
    const one = m.counts(data, { area: 1, years: 1, energy }).expected;
    close(m.counts(data, { area: 100000, years: 1, energy }).expected, 1e5 * one, 1e-9, 'area');
    close(m.counts(data, { area: 1, years: 50, energy }).expected, 50 * one, 1e-9, 'years');
  }
  close(m.counts(data, { area: 1500, years: 2 * PUB.years }).expected, m.counts(data, {}).expected, 1e-9, 'half area, twice the years');
  close(m.counts(data, { theta: 30 }).expected, m.counts(data, {}).expected / 3, 1e-9, 'sin² of 30° is a third of sin² 60°');
  close(m.counts(data, { theta: 80 }).expected, m.counts(data, {}).expected * Math.sin(80 * Math.PI / 180) ** 2 / 0.75, 1e-9);
  const none = m.counts(data, { theta: 0 });
  assert.equal(none.expected, 0);
  assert.equal(none.pZero, 1);
  assert.deepEqual(none.range, [0, 0]);
  assert.equal(none.fall.yearsNeeded[0].years, Infinity);
});

test('the footprint, the stations and the events a year', () => {
  const c = m.counts(data, {});
  close(Math.PI * c.radiusKm ** 2, 3000, 1e-12);
  close(c.radiusKm, 30.9, 0.001);
  close(c.cells, 1600, 0.05, 'the paper says about 1600 stations');
  close(c.perYear * PUB.years, c.expected, 1e-12);
});

test('inputs are kept in range, and nonsense takes the published value', () => {
  const i = m.normaliseInputs(data, { area: 1e9, years: 0, theta: 'x', energy: '' });
  assert.deepEqual([i.area, i.years, i.theta, i.energy], [100000, 1, 60, 2.5e18]);
});

test('the Poisson range and the error bar', () => {
  assert.deepEqual(m.poissonRange(1), [0, 2]);
  assert.deepEqual(m.poissonRange(10), [7, 13]);
  assert.deepEqual(m.poissonRange(100), [90, 110]);
  assert.deepEqual(m.poissonRange(5.5), [3, 8]);
  assert.deepEqual(m.poissonRange(0.1), [0, 0]);
  assert.deepEqual(m.poissonRange(10000), [9900, 10100]);
  const c = m.counts(data, { area: 10, years: 1, energy: 5e19 });
  close(c.sd, Math.sqrt(c.expected), 1e-12);
  close(c.pZero, Math.exp(-c.expected), 1e-12);
});

test('seeing the fall: the same number of events needed, whatever the array', () => {
  const f = m.fallAway(data, {});
  // Above 4.6e19: about 375 events with the suppression, 760 if the third power law went on.
  close(f.expected, 375, 0.02);
  close(f.without, 760, 0.02);
  close(f.sigmas, (f.without - f.expected) / Math.sqrt(f.without), 1e-12);
  const five = f.yearsNeeded[1];
  assert.equal(five.z, 5);
  close(five.years, 25 * (f.without / PUB.years) / (((f.without - f.expected) / PUB.years) ** 2), 1e-9);
  close(five.years, 1.09, 0.02);
  close(m.fallAway(data, { area: 30 }).yearsNeeded[1].years, 100 * five.years, 1e-9, 'a hundredth of the area');
  const high = m.fallAway(data, { energy: 1e20 });
  assert.equal(high.from, 1e20);
  close(high.expected, 15.75, 0.01, 'above the lowest energy counted, when that is higher');
  close(m.fallAway(data, { years: five.years }).sigmas, 5, 1e-9);
});

test('presets: Telescope Array and GCOS', () => {
  const ta = m.presetInputs(data, 'ta');
  assert.deepEqual([ta.area, ta.theta, ta.energy], [700, 45, 1e19]);
  close(ta.years, 10.45, 1e-9);
  const gcos = m.presetInputs(data, 'gcos');
  close(m.counts(data, gcos).aperture, 20 * m.aperture(3000, 60), 1e-9);
  assert.deepEqual(m.presetInputs(data, 'auger'), PUB);
  assert.equal(m.presetInputs(data, 'none'), null);
});

test('warnings say where the formula stops', () => {
  const ids = (raw) => m.warnings(data, raw).map((w) => w.id);
  assert.deepEqual(ids({}), []);
  assert.deepEqual(ids({ theta: 80, area: 1, energy: 2e20 }), ['steep', 'tiny', 'beyond-data']);
  assert.deepEqual(ids({ theta: 0 }), ['no-sky']);
});

test('download rows: inputs, outputs and every published value with its source and quote', () => {
  const rows = m.downloadRows(data, {});
  const published = rows.filter((r) => r.kind === 'published');
  assert.equal(published.length, Object.keys(data.facts).length + 2 * data.bins.length);
  for (const r of published) assert.ok(r.source && r.paper && r.quote && r.locator, r.name);
  assert.equal(rows.filter((r) => r.kind === 'input').length, 4);
  close(rows.find((r) => r.name === 'Expected events').value, 201907, 0.001);
  const output = (name) => rows.find((r) => r.kind === 'output' && r.name === name).value;
  close(output('Aperture'), 7068.58, 1e-5);
  close(output('Exposure'), 60400, 1e-9);
  close(output('Radius of a circle of this area'), 30.902, 1e-4);
  const never = m.downloadRows(data, { theta: 0 }).find((r) => r.name.startsWith('Years to see'));
  assert.equal(never.value, 'never');
});
