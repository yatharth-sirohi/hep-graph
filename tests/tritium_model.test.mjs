/* `node --test` for static/atlas/js/views/tritium-endpoint-model.js (A58), on the sourced numbers.
 * Every expected value is worked by hand here or read from the data file (a published number). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const m = await import('../static/atlas/js/views/tritium-endpoint-model.js');
const data = JSON.parse(fs.readFileSync(new URL('../data/atlas/models/tritium-endpoint.json', import.meta.url)));
const fact = (key) => data.facts[key].value;
const near = (got, want, tol, what = '') => assert.ok(Math.abs(got - want) <= tol, `${what} ${got} is not ${want} ± ${tol}`);
/* midpoint rule */
const integral = (f, a, b, n = 20000) => {
  const h = (b - a) / n;
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += f(a + (i + 0.5) * h);
  return sum * h;
};

test('the differential shape is eps*sqrt(eps^2 - m2) above the threshold', () => {
  assert.equal(m.shape(5, 9), 20);
  assert.equal(m.shape(2, 9), 0);
  assert.equal(m.shape(2, -5), 6);
  assert.equal(m.shape(-1, -5), 0);
});

test('the integral over the last electronvolt of a massless neutrino is the cube law, 1/3', () => {
  near(m.integralShape(1, 0), 1 / 3, 1e-12);
  near(m.integralShape(10, 0), 1000 / 3, 1e-9);
  near(m.integralShape(5, 16), 27 / 3, 1e-12);
  for (const m2 of [-1, -0.14, 0.5, 4]) {
    near(m.integralShape(7, m2), integral((e) => m.shape(e, m2), 0, 7), 1e-4, `m2 ${m2}`);
  }
});

test('the ramp filter averages the integral over its width', () => {
  near(m.seenShape(10, 0, 2), (10 ** 4 - 8 ** 4) / 24, 1e-9);   // = 246
  near(m.seenShape(10, 0, 0), 1000 / 3, 1e-9);
  for (const [x, m2, width] of [[6, 4, 5], [3, -1, 0.5], [1.5, 1, 2.7], [2, 1e-9, 1]]) {
    near(m.seenShape(x, m2, width), integral((u) => m.integralShape(u, m2), x - width, x) / width, 1e-3,
      `${x} ${m2} ${width}`);
  }
});

test('leaving out the molecules would move the mass squared by -2 sigma^2', () => {
  const s = Math.sqrt(fact('fsd_variance'));
  near(m.seenShape(20, 0, 0, s), 20 ** 3 / 3 + 20 * s * s, 1e-4);        // E[(x + s z)^3 / 3]
  near(m.seenShape(20, 0, 0, s), m.integralShape(20, -2 * s * s), 0.1);   // k^3 / 3 = 0.08
});

test('the published settings, rate and time, worked by hand', () => {
  const p = m.defaults(data);
  assert.deepEqual(p, { massSquared: -0.14, shift: 0, resolution: 2.7, background: 140, days: 259, bestFit: -0.14, error: 0.13 });
  near(m.amplitude(data), 3 / 1000, 1e-12);                 // one count a second 10 eV below
  // 10 eV below, zero mass: ramp (10^4 - 7.3^4) / 32.4 = 220.99, molecules +8.65 * 0.194 = 1.68
  near(m.rate(data, { massSquared: 0 }, 10), 0.003 * 222.67 + 0.14, 2e-4);
  assert.ok(m.rate(data, {}, 10) - 0.14 < fact('signal_rate_bound'), 'below the paper\'s bound');
  near(m.rate(data, {}, -5), 0.14, 1e-9);                                 // above the endpoint
  near(m.liveSeconds(data, 259), 259 * 86400 * 1226 / (72 * 24), 1e-3);
  near(m.spectrum(data, {}).secondsPerPoint, m.liveSeconds(data, 259) / 46, 1e-6);
  near(m.differentialRate(data, { massSquared: 0, shift: 0 }, 2), 0.003 * 4, 1e-12);
});

test('each spectrum control moves the curve the right way at its ends', () => {
  const at = (inputs, x = 2) => m.rate(data, inputs, x);
  assert.ok(at({ massSquared: -1 }) > at({ massSquared: 0 }) && at({ massSquared: 0 }) > at({ massSquared: 4 }));
  near(at({ shift: 1 }, 2), at({ shift: 0 }, 3), 1e-12);
  assert.ok(at({ shift: -1 }) < at({ shift: 0 }));
  assert.ok(at({ resolution: 0.5 }) > at({ resolution: 5 }));
  near(at({ background: 500 }) - at({ background: 0 }), 0.5, 1e-12);
  const [short, long] = [10, 1000].map((days) => m.spectrum(data, { days }, [3]).points[0]);
  near(long.counts / short.counts, 100, 1e-9);                     // counts go as the time
  near(long.countError / short.countError, 10, 1e-9);              // and their error as its root
});

test('the counting error scales as 1/sqrt(time), grows with background, is near the paper\'s', () => {
  near(m.statError(data, { days: 10 }) / m.statError(data, { days: 1000 }), 10, 1e-6);
  assert.ok(m.statError(data, { background: 500 }) > m.statError(data, {}));
  assert.ok(m.statError(data, {}) > m.statError(data, { background: 0 }));
  // beyond these ends the systematic error, which the model leaves out, would rule (design note)
  assert.ok(m.statError(data, { background: 0 }) < fact('syst_error'));
  assert.ok(m.statError(data, { days: 1000 }) < fact('syst_error') && fact('syst_error') < m.statError(data, {}));
  // brute-force sum over a 0.01 eV grid, done apart from this code
  near(m.statError(data, {}), 0.1143, 5e-4);
  // the model's even time share and scaled rate are illustrative: within a quarter of Table 2
  near(m.statError(data, {}) / fact('stat_error'), 1, 0.25);
});

test('the published case gives the two published limits', () => {
  const got = m.limits(data, {});
  // by hand: sqrt(1.6449 * 0.13) = 0.4624; the paper's 0.45 comes from its full likelihood,
  // so a Gaussian of the upper error is allowed 0.015 eV (0.31: the table's 0.77, 0.01 eV)
  near(got.lt, Math.sqrt(1.6448536 * 0.13), 1e-5);
  near(got.lt, fact('limit_lt'), 0.015);
  near(got.fc, fact('limit_fc'), 0.01);
  // independent construction of the belt (likelihood ordering by bisection): 0.76626 sigma
  near(got.fc, Math.sqrt(0.7662644 * 0.13), 2e-5);
  const lower = m.limits(data, { error: fact('error_down') });
  near(lower.lt, 0.4967, 1e-3);
  near(lower.fc, 0.3585, 1e-3);
});

test('Lokhov-Tkachov does not move below zero; Feldman-Cousins shrinks', () => {
  near(m.centralZ(0.9), 1.644854, 1e-5);
  const at = (bestFit) => m.limits(data, { bestFit });
  assert.equal(at(-1).lt, at(0).lt);
  near(at(0.5).ltMassSquared, 0.5 + 1.6448536 * 0.13, 1e-5);
  assert.ok(at(-0.5).fc < at(-0.14).fc && at(-0.14).fc < at(0).fc);
  assert.ok(at(-1).poorFit && !at(-0.14).poorFit);
  // far above zero both are the plain central limit
  near(at(1).fcMassSquared, at(1).ltMassSquared, 1e-4);
});

test('Feldman-Cousins reproduces its own Table X', () => {
  for (const row of data.fc_table) near(m.fcUpperUnit(row.x, 0.9), row.upper.value, 0.006, `x0 ${row.x}`);
});

test('Lokhov-Tkachov reproduces its own Mainz example at 95 % CL', () => {
  near(m.centralZ(0.95), fact('lt_example_factor'), 0.001);
  near(Math.sqrt(m.ltUpper(-1.2, fact('lt_example_sigma'), 0.95)), fact('lt_example_limit'), 0.05);
});

test('inputs are clamped, and unreadable ones are the published ones', () => {
  const p = m.clampInputs(data, { massSquared: 9, shift: -7, resolution: 0, background: 'x', days: '', error: 0 });
  assert.deepEqual([p.massSquared, p.shift, p.resolution, p.background, p.days, p.error], [4, -1, 0.5, 140, 259, 0.05]);
  const r = m.compute(data, { massSquared: 4 });
  assert.equal(r.mass, 2);
  assert.equal(m.compute(data, {}).mass, null);
});

test('the download rows hold the inputs, the outputs, the curve and every published value', () => {
  const rows = m.downloadRows(data, { bestFit: -0.3 });
  const of = (kind) => rows.filter((r) => r.kind === kind);
  assert.equal(of('input').length, 7);
  assert.equal(of('input').find((r) => r.id === 'te6').value, -0.3);
  near(of('output').find((r) => r.id === 'lt').value, Math.sqrt(1.6448536 * 0.13), 1e-5);
  assert.equal(of('curve').length, 2 * 46);
  assert.equal(of('published').length, Object.keys(data.facts).length + data.fc_table.length);
  for (const r of of('published')) assert.ok(r.sources.length && r.quote && r.locator && r.label, r.id);
  assert.deepEqual(Object.keys(m.FACT_LABELS).sort(), Object.keys(data.facts).sort());
  assert.match(rows.find((r) => r.id === 'rate@-5').label, /5 eV above/);
  assert.match(rows.find((r) => r.id === 'rate@5').label, /5 eV below/);
});

test('the numbers on screen and in the download are the ones worked out', () => {
  const inputs = { massSquared: 4, bestFit: -0.3 };
  const r = m.compute(data, inputs);
  const { points } = m.spectrum(data, inputs);
  const last = points.filter((q) => q.x >= 0 && q.x <= 5);
  assert.equal(last.length, 6);
  near(r.countsNearEnd, last.reduce((sum, q) => sum + q.counts, 0), 1e-6);
  near(r.countsTotal, points.reduce((sum, q) => sum + q.counts, 0), 1e-3);
  assert.ok(r.countsNearEnd < r.masslessNearEnd, 'a mass takes counts away near the endpoint');
  for (const q of last.slice(2)) near(q.difference, q.rate - q.massless, 1e-15);
  assert.ok(last.at(-1).difference < 0);
  near(r.fromZero * r.statError, 4, 1e-9);
  const out = Object.fromEntries(m.downloadRows(data, inputs).filter((q) => q.kind === 'output').map((q) => [q.id, q.value]));
  assert.deepEqual(out, {
    mass: 2, countsTotal: r.countsTotal, countsNearEnd: r.countsNearEnd, masslessNearEnd: r.masslessNearEnd,
    statError: r.statError, fromZero: r.fromZero, ltMassSquared: r.limits.ltMassSquared, lt: r.limits.lt,
    fcMassSquared: r.limits.fcMassSquared, fc: r.limits.fc,
  });
});
