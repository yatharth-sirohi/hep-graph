import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as m from '../static/atlas/js/views/time-of-flight-model.js';

const data = JSON.parse(readFileSync(new URL('../data/atlas/models/time-of-flight.json', import.meta.url)));
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not ${b} +- ${tol}`);

test('the published case: ALICE Run 2, by hand', () => {
  const inputs = m.defaultInputs(data);
  assert.deepEqual(inputs, { momentum: 3, path: 3.7, resolution: 56, pair: 'pik' });
  // L/c = 3.7 / 299792458 = 12341.9 ps; 1/beta = sqrt(1 + (m/p)^2): pion 1.0010816, kaon 1.0134511.
  near(m.flightTime(data, 'pion', 3, 3.7), 12341.9 * 1.0010816, 0.1);
  near(m.flightTime(data, 'kaon', 3, 3.7), 12341.9 * 1.0134511, 0.1);
  near(m.timeGap(data, inputs), 152.7, 0.1);
  near(m.separation(data, inputs), 2.73, 0.01);
});

// The papers do not print the number of sigma behind their momentum limits, take the radius as
// the path and use fits; 3 sigma (ALICE's own figure elsewhere) reproduces every ALICE limit
// within 6 % in momentum, and STAR's two (transverse momentum, "< ~100 ps") within 10 %.
test('every published momentum limit comes out near three standard deviations', () => {
  for (const preset of m.PRESETS) {
    const star = preset.id === 'star';
    for (const pair of Object.keys(m.PAIRS)) {
      const inputs = m.presetInputs(data, preset.id, pair);
      near(m.separation(data, inputs), 3, 0.5, `${preset.id} ${pair} sigma`);
      near(m.reachMomentum(data, inputs) / inputs.momentum, 1, star ? 0.1 : 0.06, `${preset.id} ${pair} reach`);
    }
  }
});

test('ALICE’s “more than 3 sigma” sentence is not reproduced: the model gives 1.9, as the paper’s Figure 46 does', () => {
  for (const pair of Object.keys(m.PAIRS)) {
    const inputs = { ...m.presetInputs(data, 'alice-run1', pair), momentum: data.facts[`alice_three_sigma_pt_${pair}`].value };
    near(m.separation(data, inputs), pair === 'pik' ? 1.908 : 1.943, 0.001, pair);
  }
});

test('the reach is where the separation is three', () => {
  const inputs = m.defaultInputs(data);
  near(m.separation(data, { ...inputs, momentum: m.reachMomentum(data, inputs) }), 3, 1e-9);
  assert.equal(m.results(data, { ...inputs, momentum: 2.8 }).identified, true);
  assert.equal(m.results(data, inputs).identified, false);
});

test('scaling: with the path, the resolution and the momentum, at the controls’ ends', () => {
  for (const pair of Object.keys(m.PAIRS)) {
    const at = (o) => m.separation(data, { momentum: 10, path: 0.5, resolution: 200, pair, ...o });
    near(at({ path: 15 }) / at({}), 30, 1e-9, 'gap goes as L');
    near(at({ resolution: 10 }) / at({}), 20, 1e-9, 'sigmas go as 1/resolution');
    // Far above the masses the gap is L (m2^2 - m1^2) / (2 c p^2).
    const [a, b] = m.PAIRS[pair].map((s) => data.facts[`mass_${s}`].value / 1000);
    near(at({}) / ((0.5e12 * (b * b - a * a)) / (2 * 299792458 * 100) / 200), 1, 0.01, 'high momentum');
    // At the low end the gap is far above the 1/p^2 law's: 1289 (pi, K) and 672 (K, p) times that at 10.
    near(at({ momentum: 0.2 }) / at({}), pair === 'pik' ? 1289 : 672, 1, 'low end');
  }
  const inputs = m.defaultInputs(data);
  near(m.separation(data, { ...inputs, resolution: m.neededResolution(data, inputs) }), 3, 1e-9);
  near(m.separation(data, { ...inputs, path: m.neededPath(data, inputs) }), 3, 1e-9);
});

test('the share taken for the other kind', () => {
  near(m.mistaken(0), 0.5, 1e-6);
  near(m.mistaken(2), 0.158655, 1e-6); // one sigma to the cut
  near(m.mistaken(3), 0.066807, 1e-6);
});

test('decay on the way, and the curl in ALICE’s field', () => {
  // c tau = 3.711 m for the kaon: at 0.4937 GeV/c (beta gamma = 1) over 3.711 m, 1/e remain.
  near(m.survival(data, 'kaon', 0.493677, 3.7114), Math.exp(-1), 1e-4);
  near(m.survival(data, 'pion', 0.13957039, 7.8045), Math.exp(-1), 1e-4);
  assert.equal(m.survival(data, 'proton', 0.2, 15), 1);
  near(m.minimumPt(data, 3.7), 0.2773, 1e-4); // 0.299792 * 0.5 T * 1.85 m
  near(m.minimumPt(data, 3.7) / data.facts.alice_curl_pt.value, 1, 0.1); // ALICE prints 0.3 GeV/c
  const inputs = m.defaultInputs(data);
  assert.equal(m.results(data, { ...inputs, momentum: 0.2 }).reachesLayer, false);
  assert.equal(m.results(data, inputs).reachesLayer, true);
  assert.equal(m.results(data, { ...inputs, path: 5 }).reachesLayer, null);
});

test('the drawing: two unit peaks a gap apart', () => {
  const p = m.peaks(data, m.defaultInputs(data), 2001);
  near(p.centres[1], 152.7, 0.1);
  const step = p.points[1].t - p.points[0].t;
  for (const which of ['light', 'heavy']) near(p.points.reduce((s, q) => s + q[which] * step, 0), 1, 1e-3);
  const top = p.points.reduce((a, q) => (q.heavy > a.heavy ? q : a));
  near(top.t, p.centres[1], step);
});

test('inputs are held to the controls', () => {
  const d = m.defaultInputs(data);
  assert.deepEqual(m.normaliseInputs(data, {}), d);
  assert.deepEqual(m.normaliseInputs(data, { momentum: 'x', path: '', resolution: null, pair: 'ee' }), d);
  assert.deepEqual(m.normaliseInputs(data, { momentum: '99', path: 0, resolution: 1, pair: 'kp' }),
    { momentum: 10, path: 0.5, resolution: 10, pair: 'kp' });
  for (const preset of m.PRESETS) {
    for (const pair of Object.keys(m.PAIRS)) {
      const i = m.presetInputs(data, preset.id, pair);
      assert.deepEqual(m.normaliseInputs(data, i), i);
      assert.deepEqual(m.publishedFor(data, i).map((x) => x.id), [preset.id]);
      assert.deepEqual(m.publishedFor(data, { ...i, path: 5 }), []);
    }
  }
});

test('download the numbers', () => {
  const rows = m.downloadRows(data, m.defaultInputs(data));
  assert.equal(rows.filter((r) => r.kind === 'input').length, 4);
  near(rows.find((r) => r.name === 'Separation').value, 2.73, 0.01);
  const published = rows.filter((r) => r.kind === 'published');
  assert.equal(published.length, Object.keys(data.facts).length);
  assert.ok(published.every((r) => r.source && r.paper && !r.paper.includes('undefined') && r.quote && r.locator));
  // The caveats travel with the numbers: STAR's limits are in transverse momentum.
  assert.match(published.find((r) => r.name === 'star_reach_kp').note, /Transverse momentum/);
});

test('the downloaded outputs carry the page\u2019s warnings', () => {
  const at = (o) => m.downloadRows(data, { ...m.defaultInputs(data), ...o }).filter((r) => r.kind === 'output');
  const time = (rows) => rows.find((r) => r.name === 'Flight time, kaon').note;
  const share = (rows) => rows.find((r) => r.name.startsWith('Share taken'));
  assert.equal(time(at({})), '');
  assert.match(time(at({ momentum: 0.2 })), /never arrives/);
  assert.match(time(at({ momentum: 0.5 })), /Only a guide/);
  near(share(at({})).value, 0.0865, 0.0005);
  assert.equal(share(at({ momentum: 0.2 })).value, 'less than 0.0001'); // not a bare 0
  assert.match(share(at({ momentum: 0.2 })).note, /never arrives.*wrong matches/);
  assert.match(at({}).find((r) => r.name.startsWith('Momentum up to')).note, /at least 3 standard deviations/);
});

test('peaks far apart: both are still sampled at their tops', () => {
  const inputs = { momentum: 0.3, path: 15, resolution: 10, pair: 'kp' };
  const p = m.peaks(data, inputs, 481);
  assert.ok(p.centres[1] > 1000 * inputs.resolution);
  const top = 1 / (inputs.resolution * Math.sqrt(2 * Math.PI));
  for (const which of ['light', 'heavy']) {
    near(Math.max(...p.points.map((q) => q[which])) / top, 1, 0.01, which);
  }
});

test('the address keeps only what differs from the published case, inside the controls', () => {
  assert.equal(m.tidy(data, {}), null);
  assert.equal(m.tidy(data, m.defaultInputs(data)), null);
  assert.equal(m.tidy(data, { momentum: null, pair: null }), null);
  assert.deepEqual(m.tidy(data, { momentum: 99, path: 3.7, resolution: 80.12345, pair: 'kp' }),
    { momentum: 10, resolution: 80.123, pair: 'kp' });
});

test('slow particles: the straight path is only a guide below twice the curl momentum', () => {
  // c B L / 2 = 299792458 x 0.5 x 3.7 / 2e9 = 0.277 GeV/c, twice that 0.555.
  near(m.guideBelow(data), 0.5546, 1e-3);
});
