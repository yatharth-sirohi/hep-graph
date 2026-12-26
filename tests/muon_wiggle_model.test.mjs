/* The muon g-2 storage ring (static/atlas/js/views/muon-wiggle-model.js) on the sourced file
 * data/atlas/models/muon-wiggle.json: published cases, hand-worked values, scaling laws. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as m from '../static/atlas/js/views/muon-wiggle-model.js';

const data = JSON.parse(fs.readFileSync(new URL('../data/atlas/models/muon-wiggle.json', import.meta.url)));
const run1 = m.caseInputs(data, 'run1');
const jparc = m.caseInputs(data, 'jparc');
const near = (got, want, rel, what = '') => assert.ok(Math.abs(got / want - 1) <= rel, `${what} ${got} != ${want}`);
const at = (changes, base = run1) => ({ ...base, ...changes });

test('every published case is reproduced within its stated tolerance', () => {
  const checks = m.publishedChecks(data);
  assert.equal(checks.length, 16);
  for (const c of checks) near(c.computed, c.published, c.tolerance, c.id);
});

test('the default is Run-1, and 8.18 billion positrons', () => {
  near(run1.positrons, 8.18e9, 1e-12);
  assert.deepEqual([run1.field, run1.momentum, run1.ring], [1.45, 3.094, 'electric']);
});

test('the ring, by hand', () => {
  const r = m.ring(data, run1);
  near(r.radiusM, 3.094e9 / (299792458 * 1.45), 1e-12);                       // p / (c B)
  near(r.gamma, Math.sqrt(1 + (3.094 / 0.1056583755) ** 2), 1e-12);
  near(r.lifetimeUs, 29.3001 * 2.1969811, 1e-5);
  const hz = 0.0011659204 * 1.45 * 299792458 ** 2 / (105.6583755e6 * 2 * Math.PI);  // a e B / (2 pi m)
  near(r.anomalousKHz, hz / 1000, 1e-12);
  near(r.wigglesPerLifetime, hz * r.lifetimeUs * 1e-6, 1e-12);
});

test('the frequency goes as a B and not as p; the radius as p / B', () => {
  const r = m.ring(data, run1);
  for (const [field, momentum, anomaly] of [[0.5, 0.1, 0.5], [3, 5, 2], [3, 0.1, 1.1659204]]) {
    const o = m.ring(data, at({ field, momentum, anomaly }));
    near(o.anomalousKHz, r.anomalousKHz * (field / 1.45) * (anomaly / run1.anomaly), 1e-12);
    near(o.radiusM, r.radiusM * (momentum / 3.094) * (1.45 / field), 1e-12);
    near(o.magicGeVc, 0.1056583755 / Math.sqrt(anomaly * 1e-3), 1e-12);
  }
});

test('the statistical precision, by hand and by its scaling laws', () => {
  const s = m.precision(data, run1);
  const r = m.ring(data, run1);
  const omega = 2 * Math.PI * r.anomalousKHz * 1000;
  near(s.ppb, Math.sqrt(2 / 8.18e9) / (omega * r.lifetimeUs * 1e-6 * 0.4 * 0.95) * 1e9, 1e-10);
  near(m.precision(data, at({ positrons: 1e6 })).ppb, m.precision(data, at({ positrons: 1e12 })).ppb * 1000, 1e-12);
  near(m.precision(data, at({ field: 2.9 })).ppb, s.ppb / 2, 1e-12);
  near(s.positronsFor(s.ppb / 10), 8.18e9 * 100, 1e-9);
  near(s.asymmetry, 0.38, 1e-12);
  near(m.precision(data, at({ ring: 'none' })).asymmetry, 0.42 * 0.5, 1e-12);
});

test('fewer than one wiggle per lifetime: the precision formula is flagged', () => {
  assert.equal(m.precision(data, run1).enoughWiggles, true);
  assert.equal(m.precision(data, jparc).enoughWiggles, true);
  const weak = at({ field: 0.5, anomaly: 0.5 });
  assert.equal(m.precision(data, { ...weak, momentum: 0.1 }).enoughWiggles, false);
  assert.equal(m.precision(data, { ...weak, momentum: 1 }).enoughWiggles, false);   // 0.71 wiggles
  assert.equal(m.precision(data, { ...weak, momentum: 5 }).enoughWiggles, true);
});

test('the histogram adds up to N even when the wiggle is slower than the decay', () => {
  for (const changes of [{ field: 0.5, momentum: 0.1, anomaly: 0.5 }, { field: 3, momentum: 0.1, anomaly: 0.5 }]) {
    const inputs = at({ ...changes, positrons: 1e9 });
    const bins = m.histogram(data, inputs, { spanUs: 80, binUs: 0.01 });
    near(bins.reduce((s, b) => s + b.expected, 0), 1e9, 0.001);
  }
});

test('the electric field drops out at the magic momentum, leaving the spread term', () => {
  const magic = m.ring(data, run1).magicGeVc;
  const e = m.ring(data, at({ momentum: magic })).electric;
  assert.ok(Math.abs(e.centralPpb) < 1e-6, `central ${e.centralPpb}`);
  assert.ok(e.spreadPpb < -400 && e.spreadPpb > -550);
  // one subset by hand: C_e = 2 n (1-n) beta^2 (x^2 + s^2) / R^2
  const one = { ...data, subsets: [data.subsets[0]] };
  const r = m.ring(one, at({ momentum: magic }));
  near(-r.electric.totalPpb, 2 * 0.108 * 0.892 * r.beta ** 2 * (6.1e-3 ** 2 + 9.2e-3 ** 2) / r.radiusM ** 2 * 1e9, 1e-9);
});

test('off the magic momentum the centre term is n beta^2 (x/R) (pm^2/p^2 - 1)', () => {
  const one = { ...data, subsets: [data.subsets[0]] };
  for (const momentum of [1, 5]) {
    const r = m.ring(one, at({ momentum }));
    const want = 0.108 * r.beta ** 2 * (6.1e-3 / r.radiusM) * ((r.magicGeVc / momentum) ** 2 - 1) * 1e9;
    near(r.electric.centralPpb, want, 1e-9);
    assert.equal(Math.sign(r.electric.centralPpb), momentum < 3 ? 1 : -1);
  }
});

test('without electric focusing there is no shift; at 0.1 GeV/c it is no longer small', () => {
  assert.deepEqual(m.ring(data, at({ momentum: 0.1, ring: 'none' })).electric,
    { centralPpb: 0, spreadPpb: 0, totalPpb: 0, small: true });
  assert.equal(m.ring(data, at({ momentum: 0.1 })).electric.small, false);
  assert.equal(m.ring(data, run1).electric.small, true);
});

test('the histogram: seeded, adds up to N, decays and wiggles as the formula says', () => {
  const inputs = at({ positrons: 1e9 });
  const r = m.ring(data, inputs);
  const all = m.histogram(data, inputs, { spanUs: 20 * r.lifetimeUs });
  near(all.reduce((s, b) => s + b.expected, 0), 1e9, 0.01);
  near(all.reduce((s, b) => s + b.counts, 0), 1e9, 0.01);
  near(all[1].tUs - all[0].tUs, 0.1492, 1e-9);
  const decay = (b) => 1e9 * (Math.exp(-(b.tUs - 30 - b.widthUs / 2) / r.lifetimeUs)
    - Math.exp(-(b.tUs - 30 + b.widthUs / 2) / r.lifetimeUs));
  const x = 2 * Math.PI * r.lifetimeUs / r.periodUs;   // the wiggle's share of all decays after 30 us
  const start = 2 * Math.PI * 30 / r.periodUs;
  const share = 1 + 0.38 * (Math.cos(start) - x * Math.sin(start)) / (1 + x * x);
  for (const b of [all[0], all[57], all[400]]) {
    near(b.expected, decay(b) / share * (1 + 0.38 * Math.cos(2 * Math.PI * b.tUs / r.periodUs)), 1e-9);
    assert.ok(Math.abs(b.counts - b.expected) < 6 * Math.sqrt(b.expected));
  }
  assert.deepEqual(m.histogram(data, inputs), m.histogram(data, inputs));
  assert.notDeepEqual(m.histogram(data, inputs), m.histogram(data, inputs, { seed: 2 }));
  const few = m.histogram(data, at({ positrons: 1e6 }), { seed: 3 });
  assert.ok(few.every((b) => Number.isInteger(b.counts) && b.counts >= 0));
  for (const momentum of [0.1, 5]) assert.ok(m.histogram(data, at({ momentum })).length <= 671);
});

test('each run: the published uncertainty, and Run-1 scaled by the count', () => {
  const rows = Object.fromEntries(m.runsTable(data).map((r) => [r.id, r]));
  near(rows.run456.positrons, 222.2e9, 1e-9);
  near(rows.run23.scaledPpb, 434 * Math.sqrt(15.4 / 70.9), 1e-9);
  assert.equal(rows.run23.formulaPpb, null);
  assert.equal(rows.e821.scaledPpb, null);
  near(rows.e821.formulaPpb, 460, 0.07);
});

test('the address: anything typed becomes a usable set of inputs', () => {
  assert.deepEqual(m.clampInputs(data, {}), run1);
  assert.deepEqual(m.clampInputs(data, { field: '9', momentum: '-1', positrons: 'x', anomaly: '', ring: 'no' }),
    at({ field: 3, momentum: 0.1 }));
  assert.equal(m.clampInputs(data, { ring: 'none' }).ring, 'none');
  assert.deepEqual(m.CONTROLS.map((c) => c.key), ['mw1', 'mw2', 'mw3', 'mw4', 'mw5']);
});

test('download the numbers: inputs, outputs and every published value with its quote', () => {
  const rows = m.downloadRows(data, run1);
  assert.equal(rows.filter((r) => r.kind === 'input').length, 5);
  near(rows.find((r) => r.name === 'Statistical precision').value, m.precision(data, run1).ppb, 1e-11);
  const published = rows.filter((r) => r.kind === 'published');
  const quoted = JSON.stringify(data).match(/"quote":/g).length;
  assert.equal(published.length, quoted);
  for (const r of published) assert.ok(r.source.startsWith('src:') && r.quote && r.locator, r.name);
});

test('download the numbers: no number where a formula does not hold', () => {
  const rows = m.downloadRows(data, at({ momentum: 0.1, field: 0.5, anomaly: 0.5 }));
  const found = rows.filter((r) => /does not hold here/.test(r.name));
  assert.deepEqual(found.map((r) => r.name.split(' (')[0]), ['Electric-field shift, beam centre',
    'Electric-field shift, beam spread', 'Electric-field shift, total', 'Statistical precision', 'Positrons needed for 100 ppb']);
  assert.ok(found.every((r) => r.value === ''));
  assert.ok(m.downloadRows(data, run1).every((r) => !/does not hold/.test(r.name)));
});

test('download the numbers: every number the page shows, without a floating-point tail', () => {
  const rows = m.downloadRows(data, run1);
  const value = (name) => rows.find((r) => r.name.startsWith(name)).value;
  assert.ok(Math.abs(value('Time for one wiggle') - 4.3693) < 1e-3);
  assert.ok(Math.abs(value('Positrons needed for 100 ppb') / 1.616e11 - 1) < 0.01);
  assert.deepEqual(rows.filter((r) => r.kind === 'comparison').map((r) => Math.round(r.value)), [434, 202, 114]);
  assert.equal(value('The anomaly a'), 1.1659204);
  for (const r of rows.filter((x) => typeof x.value === 'number')) assert.equal(r.value, Number(r.value.toPrecision(12)), r.name);
});
