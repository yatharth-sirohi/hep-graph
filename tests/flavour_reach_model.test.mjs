// Node tests of views/flavour-reach-model.js (A60). Run: node --test tests/flavour_reach_model.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as m from '../static/atlas/js/views/flavour-reach-model.js';

const data = JSON.parse(fs.readFileSync(new URL('../data/atlas/models/flavour-reach.json', import.meta.url), 'utf8'));
const near = (got, want, rel, what = '') => assert.ok(Math.abs(got / want - 1) <= rel, `${what} got ${got}, want ${want}`);

// Worked by hand, at L = 1 GeV and G_F = 1.1663785e-5 GeV^-2:
//   mu -> e gamma, k -> 0: B L^4 = 48 pi^2 / G_F^2 = 473.74 / 1.36044e-10 = 3.4822e12
//   mu -> 3e, contact alone: B L^4 = 3 / (8 G_F^2) = 2.756e9
//   mu -> 3e over mu -> e gamma, dipole alone: (alpha / 3 pi)(ln(m_mu^2/m_e^2) - 11/4) = 0.006127
//   Al, contact alone: gV (Vp + Vn) = 3 sqrt2/(2 G_F) * 0.0334 = 6074.6; squared, times 2 G_F^2 = 0.010040;
//     times m_mu^5 = 1.3163e-5 GeV^5: 1.3216e-7 GeV; over 0.7054e6/s = 4.643e-19 GeV: 2.846e11
//   Al, dipole alone: A D = sqrt2/(4 G_F) * 0.0362 = 1097.3; the same way: 9.29e9
test('the rates at unit scale against hand-worked values', () => {
  const k = (channel, kappa) => m.rateAtUnitScale(data, channel, kappa, 'al');
  near(k('eg', 0), 3.4822e12, 1e-3, 'eg');
  near(k('eee', 0) / k('eg', 0), 0.006127, 2e-3, 'internal conversion');
  near(k('eee', 1e9), 2.756e9, 2e-3, 'eee contact');
  near(k('conv', 1e9), 2.846e11, 3e-3, 'conv contact');
  near(k('conv', 0), 9.29e9, 3e-3, 'conv dipole');
});

test('dipole and contact add with the same sign', () => {
  // kappa = 1: each term is halved, so conversion is ((sqrt D + sqrt C)/2)^2.
  near(m.rateAtUnitScale(data, 'conv', 1, 'al'), ((Math.sqrt(9.29e9) + Math.sqrt(2.846e11)) / 2) ** 2, 3e-3);
  // mu -> 3e at kappa = 1: (dipole + contact + interference)/4, interference 24 e / (8 G_F^2)
  const e = Math.sqrt(4 * Math.PI / 137.036);
  near(m.rateAtUnitScale(data, 'eee', 1), (0.006127 * 3.4822e12 + 2.756e9 + 24 * e / (8 * 1.1663785e-5 ** 2)) / 4, 2e-3);
});

// The paper rounds its scales (2500, 7000: two figures) and reads them off its curves, so 5 %.
test('the published cases: mu -> e gamma 2500 TeV and conversion 7000 TeV within 5 %', () => {
  const [eg, conv] = m.publishedCases(data);
  near(eg.ours, 2500, 0.05, 'eg');
  near(conv.ours, 7000, 0.05, 'conv');
  near(eg.ours, 2428, 2e-3);
  near(conv.ours, 7302, 2e-3);
});

// The third published number does NOT follow from the paper's Lagrangian and the standard rate
// formula, and the reason is not known: both numbers are kept, and the file says so in words.
test('the published mu -> 3e case is recorded as unexplained: 1289 TeV here, 1800 in the paper', () => {
  const cases = m.publishedCases(data);
  const eee = cases[2];
  assert.equal(eee.paper, 1800);
  near(eee.ours, 1289, 2e-3);
  near(eee.ours, data.published[2].unexplained.model_tev, 2e-3);
  assert.match(eee.unexplained, /1289 TeV.*1800 TeV.*reason is not known/);
  // Every other case is reproduced; one that is not has to say so.
  for (const c of cases) assert.equal(Math.abs(c.difference) > 0.05, c.unexplained !== null, c.id);
  assert.ok(m.downloadRows(data, {}).some((r) => r.section === 'note' && r.value === eee.unexplained));
});

// Curves of the paper, measured from the vector drawing. Figure 3 is compared at small kappa only,
// where the dipole (whose rate has no unexplained factor) decides.
test('the curves of the paper: Figure 2 (aluminium, 1e-16) and the dipole end of Figure 3 (1e-14)', () => {
  near(m.scaleTeV(data, 'conv', 0.01, 1e-16, 'al'), 3253, 0.03);
  near(m.scaleTeV(data, 'conv', 100, 1e-16, 'al'), 7174, 0.03);
  near(m.scaleTeV(data, 'eee', 0.01, 1e-14), 1201, 0.005);
});

test('a rate 10,000 times smaller reaches exactly 10 times higher, at both ends of kappa', () => {
  for (const channel of m.CHANNELS) {
    for (const nucleus of m.NUCLEI) {
      for (const kappa of [m.KAPPA_MIN, 1, m.KAPPA_MAX]) {
        near(m.scaleTeV(data, channel, kappa, 1e-17, nucleus), 10 * m.scaleTeV(data, channel, kappa, 1e-13, nucleus), 1e-12);
      }
    }
  }
});

test('at the ends of kappa each curve goes as its operator', () => {
  // mu -> e gamma sees the dipole only: scale ~ (1 + kappa)^-1/2.
  near(m.scaleTeV(data, 'eg', 1000, 1e-13) / m.scaleTeV(data, 'eg', 0.001, 1e-13), Math.sqrt(1.001 / 1001), 1e-9);
  // Conversion rises from the dipole value to the contact value and stays there.
  const conv = m.curve(data, { channel: 'conv', br: 1e-16, nucleus: 'al' });
  assert.equal(conv.length, 121);
  near(conv[0].kappa, 0.001, 1e-9);
  near(conv.at(-1).kappa, 1000, 1e-9);
  assert.ok(conv.every((p, i) => i === 0 || p.scale > conv[i - 1].scale));
  near(conv.at(-1).scale, (2.846e11 / 1e-16) ** 0.25 / 1000, 2e-3);
});

test('crossings: where mu -> e gamma stops reaching further', () => {
  // Published settings: conversion (1e-16) is ahead of mu -> e gamma (1e-13) everywhere.
  assert.deepEqual(m.crossings(data, m.inputsOf())[0].points, []);
  // Figure 2, mu -> e gamma at 1e-14 against aluminium at 1e-16: they cross near kappa = 0.15.
  // By hand: 4321^2 = (9.29e9^.5 + 2.846e11^.5 k) / 1e-16^.5 / 1e6  ->  k = 0.169.
  const [conv, eee] = m.crossings(data, m.inputsOf({ reach: { eg: 14 } }));
  assert.deepEqual(conv.pair, ['eg', 'conv']);
  assert.equal(conv.points.length, 1);
  near(conv.points[0].kappa, 0.169, 0.01);
  near(conv.points[0].scale, m.scaleTeV(data, 'eg', conv.points[0].kappa, 1e-14), 1e-9);
  assert.equal(eee.points.length, 1);
  const order = (kappa) => m.ranking(data, m.inputsOf({ kappa, reach: { eg: 14 } }))
    .map((r) => [r.lagrangian, ...r.order.map((x) => x.channel)]);
  assert.deepEqual(order(0.01), [['quarks', 'eg', 'conv'], ['electrons', 'eg', 'eee']]);
  assert.deepEqual(order(10), [['quarks', 'conv', 'eg'], ['electrons', 'eee', 'eg']]);
});

// The paper: kappa and Lambda of its two Lagrangians are not the same quantities.
test('mu -> 3e and conversion are never set against each other', () => {
  const together = (channels) => channels.includes('eee') && channels.includes('conv');
  assert.ok(m.LAGRANGIANS.every((l) => !together(l.channels)));
  assert.ok(m.crossings(data, m.inputsOf()).every((c) => !together(c.pair)));
  assert.ok(m.ranking(data, m.inputsOf()).every((r) => !together(r.order.map((x) => x.channel))));
});

test('inputs are held inside the controls', () => {
  assert.deepEqual(m.inputsOf(), { ...m.DEFAULTS, reach: { ...m.DEFAULTS.reach } });
  assert.deepEqual(m.inputsOf({ kappa: 1e9, reach: { eg: 5, eee: 30, conv: 'x' }, nucleus: 'pb', show: '?' }),
    { kappa: 1000, reach: { eg: 11, eee: 18, conv: 16 }, nucleus: 'al', show: 'none' });
  assert.equal(m.inputsOf({ kappa: -1 }).kappa, 0.001);
});

test('limits and aims are reached on their own nucleus', () => {
  const [meg, , sindrum] = m.experiments(data, 'limits', 1);
  near(meg.scale, m.scaleTeV(data, 'eg', 1, 1.5e-13), 1e-12);
  assert.equal(sindrum.nucleus, 'au');
  near(sindrum.scale, m.scaleTeV(data, 'conv', 1, 7e-13, 'au'), 1e-12);
  assert.equal(m.experiments(data, 'aims', 1).length, data.aims.length);
});

test('the downloaded rows: inputs, outputs and every published value with its source and quote', () => {
  const rows = m.downloadRows(data, { show: 'limits' });
  const of = (section) => rows.filter((r) => r.section === section);
  assert.equal(of('input').length, 6);
  for (const r of [...of('published'), ...of('statement')]) {
    assert.ok(r.source.startsWith('src:') && r.quote && r.locator, r.name);
  }
  for (const key of Object.keys(data.facts)) assert.ok(of('published').some((r) => r.name === key), key);
  for (const name of ['d, aluminium-27', 'capture, gold-197', 'rate, MEG II (limit90)', 'paper\'s scale, eee-large-kappa']) {
    assert.ok(of('published').some((r) => r.name === name), name);
  }
  assert.ok(!of('published').some((r) => r.name.includes('titanium')));
  near(of('output').find((r) => r.name === 'scale reached, µ → eγ').value, 2416, 2e-3);
  // Another target: its numbers are in the file, and the conversion reach is computed with it.
  const ti = m.downloadRows(data, { nucleus: 'ti', kappa: 1000 });
  assert.ok(ti.some((r) => r.section === 'published' && r.name === 'd, titanium-48'));
  near(ti.find((r) => r.name === 'scale reached, µ → e conversion').value, 8484, 2e-3);
});
