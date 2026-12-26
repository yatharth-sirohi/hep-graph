// node --test tests/z_peak_model.test.mjs : the physics of "count the neutrino families" (ZPK).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as m from '../static/atlas/js/views/z-peak-model.js';

const data = JSON.parse(fs.readFileSync(new URL('../data/atlas/models/z-peak.json', import.meta.url)));
const k = m.constants(data);
const near = (got, want, tol, what = '') => assert.ok(Math.abs(got - want) <= tol, `${what} ${got} is not ${want} +- ${tol}`);
const at = (caseId, more = {}) => ({ ...m.defaults(data, caseId), ...more });
const relative = (a, b, tol, what) => near(a / b, 1, tol, what);

test('the published case reproduces the report', () => {
  // By hand: sqrt(12 pi 20.767 * 389379.3721 / (91.1875^2 * 41.540)) = 29.708;
  // (29.708 - 20.767 - 3 + 0.002263) / 1.99125 = 2.9846.
  const root = Math.sqrt((12 * Math.PI * 20.767 * 389379.3721) / (91.1875 ** 2 * 41.540));
  near(root, 29.708, 0.001);
  const out = m.result(data, at('lep2006'));
  near(out.n, (root - 20.767 - 3 + 0.002263) / 1.99125, 1e-9);
  // Tolerance 0.002: the report prints 2.9840 and its own rounded inputs give 2.9846 (arXiv:1912.02067).
  near(out.n, 2.984, 0.002, 'N');
  // 1e-4: without the printed correlations the error would be 0.0077, not 0.0082.
  near(out.error, 0.0082, 1e-4, 'error');
  // The four parts by hand (0.000344, 0.006644, -0.003575 for mass, peak, ratio with their correlations;
  // 0.001244 for the width ratio alone): 0.008195, and 0.008100 without the width ratio's.
  near(out.error, 0.008195, 5e-6, 'error with the width ratio');
  assert.equal(out.changed, false);
});

test('the two later luminosity corrections give the numbers those papers print', () => {
  // 2019 adds its shift to the report's 2.9840, so it keeps that number's 0.0006 of rounding; 2020 starts
  // from 2.9846, so 1e-4 (the last digit of its inputs) is left. With 2019's width ratio it would be 2.9960.
  for (const [id, n, error, tol] of [['beam2019', 2.9919 + 0.0006, 0.0081, 2e-4], ['bhabha2020', 2.9963, 0.0074, 1e-4]]) {
    const out = m.count(data, at(id));
    near(out.n, n, tol, id);
    near(out.error, error, 1e-4, id);
  }
});

test('the error split is the derivative of the count times each printed error', () => {
  const c = m.caseOf(data);
  const base = { mass: c.mass.value, sigma: c.peak.value, ratio: c.ratio.value, nuRatio: c.nu_ratio.value };
  for (const [key, part, error] of [['mass', 'mass', c.mass.error], ['sigma', 'peak', c.peak.error],
    ['ratio', 'ratio', c.ratio.error], ['nuRatio', 'nu_ratio', c.nu_ratio.error]]) {
    const h = base[key] * 1e-6;
    const slope = (m.countNeutrinos({ ...base, [key]: base[key] + h }, k)
      - m.countNeutrinos({ ...base, [key]: base[key] - h }, k)) / (2 * h);
    relative(m.count(data, at()).parts[part], Math.abs(slope) * error, 1e-6, part);
  }
});

test('the scaling laws of Eq. (7.9): 10.5 per hadron, 3.0 per lepton, 7.5 per luminosity', () => {
  const n = (inputs) => m.count(data, inputs).n;
  const c = m.caseOf(data);
  const [s, r, e] = [c.peak.value, c.ratio.value, 1e-5];
  const slope = (ds, dr) => (n(at('lep2006', { sigma: s * (1 + ds * e), ratio: r * (1 + dr * e) })) - n(at())) / e;
  near(slope(1, 1), -10.5, 0.1, 'hadron events raise sigma and R');
  near(slope(0, -1), 3.0, 0.05, 'lepton events lower R');
  near(slope(-1, 0), 7.5, 0.05, 'luminosity lowers sigma');
  near(slope(-1, 0), data.comparisons.error_per_luminosity.value, 0.05);
});

test('a luminosity correction is a change of the peak cross-section', () => {
  near(m.luminosityShift(41.540, 41.500), 0.0964, 1e-4);
  near(m.sigmaAfterLuminosity(41.540, 0.0964), 41.500, 1e-4);
  const sigma = m.sigmaAfterLuminosity(41.540, 0.1);
  near(m.count(data, at('lep2006', { sigma })).n - m.count(data, at()).n, 7.465e-3, 3e-5);
  near(m.result(data, at('lep2006', { sigma })).luminosityShift, 0.1, 1e-9);
  assert.equal(m.result(data, at('lep2006', { sigma })).changed, true);
});

test('the controls ends: the count falls as the peak or the ratio rises', () => {
  const { sigma, ratio } = m.RANGES;
  const n = (more) => m.count(data, at('lep2006', more)).n;
  // Leading order: N moves by (root/2)/1.99125 = 7.46 per unit of ln(sigma).
  near(n({ sigma: sigma.min }) - n({ sigma: sigma.max }), (29.708 / 1.99125) * (Math.sqrt(41.54 / 40.5) - Math.sqrt(41.54 / 42.5)), 0.001);
  near(n({ sigma: sigma.min }), 3.175, 0.001);
  near(n({ sigma: sigma.max }), 2.816, 0.001);
  assert.ok(n({ ratio: ratio.min }) > n({ ratio: ratio.max }));
});

test('three species fit the peak, two and four do not', () => {
  // By hand: width = 1744.4 + 2.997737*83.985 + 3*1.99125*83.985 = 2497.9 MeV;
  // peak = 12 pi 0.083985 1.7444 / (91.1875*2.49787)^2 * 389379 = 41.45 nb.
  const three = m.prediction(data, 3);
  near(three.width, 2.4979, 1e-4);
  near(three.peak, 41.45, 0.01);
  relative(three.peak, 41.5, 0.005);
  relative(three.width, 2.495, 0.005);
  near(m.prediction(data, 2).peak, 47.6, 0.05);
  near(m.prediction(data, 4).peak, 36.4, 0.05);
  for (const nu of [0, 6]) {
    const got = m.prediction(data, nu);
    near(got.width - m.prediction(data, 0).width, nu * 1.99125 * 0.083985, 1e-12, 'width grows with N');
    relative(got.peak * got.width ** 2, three.peak * three.width ** 2, 1e-12, 'peak falls as 1/width^2');
  }
  const out = m.result(data, at());
  near(out.peakPull, (three.peak - 41.540) / 0.037, 1e-9);
  near(out.widthPull, (three.width - 2.4952) / 0.0023, 1e-9);
  near(out.perNeutrino.peak, m.prediction(data, 4).peak - three.peak, 1e-12);
  near(out.perNeutrino.width, 1.99125 * 0.083985, 1e-12);
});

test('the line shape without radiation', () => {
  const shape = { mass: 91.1875, width: 2.4952, peak: 41.54 };
  near(m.pole(shape.mass, shape), 41.54, 1e-9);
  // At s = M^2 (1 + G/M) the denominator is (MG)^2 (1 + (1+G/M)^2).
  const x = 1 + shape.width / shape.mass;
  near(m.pole(shape.mass * Math.sqrt(x), shape), (41.54 * x) / (1 + x * x), 1e-9);
});

test('the radiated curve is the convolution with Eqs. (B3) to (B5), written out again', () => {
  const [shape, s, a] = [{ mass: 91.1875, width: 2.4952, peak: 41.54 }, 91.2 ** 2, 1 / 137.035999177];
  const L = Math.log(s / 0.00051099895 ** 2);
  const b = ((2 * a) / Math.PI) * (L - 1);
  const d = 1 + (a / Math.PI) * (1.5 * L + Math.PI ** 2 / 3 - 2);
  for (const xmax of [0.99, 0.001]) {           // the second cuts away most of the photons
    const [from, to, n] = [-500, Math.log(xmax), 200000];
    const h = (to - from) / n;
    let sum = 0;
    for (let i = 0; i < n; i += 1) {            // the midpoint rule in ln x
      const x = Math.exp(from + (i + 0.5) * h);
      sum += m.pole(Math.sqrt(s * (1 - x)), shape) * (b * x ** b * d - (a / Math.PI) * (2 - x) * (L - 1) * x) * h;
    }
    relative(m.radiated(91.2, shape, { ...k, xmax }), sum, 1e-6, `xmax ${xmax}`);
  }
  near(k.xmax, 0.99, 1e-12);
});

test('radiation lowers the peak by the printed 36% and moves it up by about 100 MeV', () => {
  const c = m.caseOf(data);
  const shape = { mass: c.mass.value, width: c.width.value, peak: c.peak.value };
  const top = (f) => {
    let best = { e: 0, v: 0 };
    for (let e = 90.9; e < 91.5; e += 0.002) if (f(e) > best.v) best = { e, v: f(e) };
    return best;
  };
  const bare = top((e) => m.pole(e, shape));
  const seen = top((e) => m.radiated(e, shape, k));
  near(100 * (bare.v / seen.v - 1), data.comparisons.pole_excess.value, 1.5, 'excess');
  near(1000 * (seen.e - bare.e), data.comparisons.peak_shift.value, 15, 'shift');
  for (const e of [88, 91.2, 94.2]) relative(m.radiated(e, shape, k), m.radiated(e, shape, k, 20000), 1e-6, `${e}`);
});

test('the radiated curve runs through OPALs measured points, and not with 2 or 4 species', () => {
  const c = m.caseOf(data);
  const shape = { mass: c.mass.value, width: c.width.value, peak: c.peak.value };
  assert.equal(data.points.rows.length, 25);
  for (const p of data.points.rows) relative(m.radiated(p.energy, shape, k), p.sigma, 0.03, p.id);
  assert.ok(m.pointsMismatch(data, at(), { kind: 'measured' }) < 1.2);
  assert.ok(m.pointsMismatch(data, at(), { nu: 3 }) < 1.2);
  assert.ok(m.pointsMismatch(data, at(), { nu: 2 }) > 7);
  assert.ok(m.pointsMismatch(data, at(), { nu: 4 }) > 7);
});

test('curves and inputs', () => {
  const line = m.curve(data, at(), { from: 90, to: 92, step: 0.5 });
  assert.deepEqual(line.map((p) => p.e), [90, 90.5, 91, 91.5, 92]);
  const bare = m.curve(data, at(), { kind: 'measured', radiation: false, from: 91.1875, to: 91.2875, step: 0.1 });
  near(bare[0].sigma, 41.54, 1e-9);
  const moved = m.curve(data, at('lep2006', { sigma: 41 }), { kind: 'measured', radiation: false, from: 91.1875, to: 91.2875, step: 0.1 });
  near(moved[0].sigma, 41, 1e-9, 'the measured curve follows zp2');
  assert.deepEqual(m.clampInputs(data, {}), at());
  assert.deepEqual(m.clampInputs(data, { case: 'nonsense', sigma: '99', ratio: '', nu: '-1' }),
    at('lep2006', { sigma: 42.5, nu: 0 }));
  assert.equal(m.clampInputs(data, { case: 'bhabha2020' }).sigma, 41.4802);
});

test('the downloaded rows hold inputs, outputs, every published value and the curve', () => {
  const inputs = at('beam2019', { nu: 4 });
  const rows = m.downloadRows(data, inputs);
  const of = (section) => rows.filter((r) => r.section === section);
  assert.equal(of('input').find((r) => r.name === 'peak hadronic cross-section').value, 41.5);
  near(of('output').find((r) => r.name === 'number of light neutrino species').value, 2.9919, 0.001);
  assert.ok(of('output').some((r) => r.name === 'its standard error'));
  for (const r of of('published')) assert.ok(r.source.startsWith('src:') && r.quote && r.locator, r.name);
  const c = m.caseOf(data, 'beam2019');
  const values = of('published').map((r) => r.value);
  for (const node of [c.mass, c.width, c.peak, c.ratio, c.nu_ratio, c.published, ...Object.values(data.facts), ...Object.values(data.comparisons)]) {
    assert.ok(values.includes(node.value), node.display);
  }
  for (const p of data.points.rows) assert.ok(values.includes(p.sigma) && values.includes(p.error), p.id);
  assert.equal(of('published').filter((r) => r.name.startsWith('correlation')).length, 6);
  // 2, 3 and 4 species, the prediction with no radiation, and the curve of the inputs' peak
  assert.equal(of('curve').length, 5 * 71);
  assert.ok(of('curve').some((r) => r.name === 'predicted for 4 species, with photon radiation, at 91.2 GeV'));
  const read = (name) => of('curve').find((r) => r.name === `${name} at 91.2 GeV`).value;
  const seen = read('predicted for 4 species, with photon radiation,');
  assert.ok(read('predicted for 4 species, no photon radiation,') > 1.3 * seen);
  near(of('output').find((r) => /with photon radiation$/.test(r.name)).value, seen, 0.1);
});

test('the integral\'s 200 steps are enough at every species and energy drawn', () => {
  const k = m.constants(data);
  for (const nu of [0, 3, 6]) {
    const shape = { mass: 91.1875, ...m.prediction(data, nu, 'lep2006') };
    for (let e = 88; e <= 95; e += 0.5) near(m.radiated(e, shape, k) / m.radiated(e, shape, k, 4000), 1, 2e-6);
  }
});
