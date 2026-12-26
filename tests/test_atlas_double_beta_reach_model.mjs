// node --test for views/double-beta-reach-model.js on data/atlas/models/double-beta-reach.json.
// Every expected number below is worked by hand or typed from the paper, not taken from the model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as m from '../static/atlas/js/views/double-beta-reach-model.js';
import { logPoissonCdf, signalLimit } from '../static/atlas/js/views/set-limit-model.js';
import { filledBundle } from '../static/atlas/js/views/plot-model.js';

const data = JSON.parse(fs.readFileSync(new URL('../data/atlas/models/double-beta-reach.json', import.meta.url), 'utf8'));
const near = (got, want, part, what = '') => assert.ok(Math.abs(got / want - 1) <= part,
  `${what} got ${got}, wanted ${want} within ${part * 100} %`);
const inputsOf = (id, over = {}) => ({ ...m.caseInputs(data, id).inputs, ...over });

test('the continuous Poisson sum is the ordinary one at whole counts', () => {
  for (const [n, mu] of [[0, 0.3], [1, 1.678], [2, 0.2], [13, 7], [40, 55], [360, 359]]) {
    near(m.cumulative(n, mu), Math.exp(logPoissonCdf(n, mu)), 1e-6, `n=${n} mu=${mu}`);
  }
});

test('signal counts needed, worked by hand', () => {
  near(m.signalNeeded(data.method, 'limit', 0), Math.log(10), 1e-7);
  near(m.signalNeeded(data.method, 'limit', 0.5), Math.log(10), 1e-7);      // median count still 0
  near(m.signalNeeded(data.method, 'discovery', 0), Math.log(2), 1e-6);
  // Where P(n <= 1 | b) = 1/2 exactly (e^-b (1 + b) = 0.5, b = 1.67834699), the median count is 1
  // and the limit is the ordinary counting limit with one event seen.
  near(m.signalNeeded(data.method, 'limit', 1.67834699), signalLimit(1, 1.67834699), 1e-6);
  // P(n <= 2 | b) = erf(3/sqrt 2) = 0.9973002 at b = 0.21155; half of experiments then see more
  // than 2 when P(n <= 2 | s + b) = 0.5, at s + b = 2.67406.
  const p = (mu) => Math.exp(-mu) * (1 + mu + (mu * mu) / 2);
  let [low, high] = [0.01, 1];
  for (let i = 0; i < 60; i += 1) { const mid = (low + high) / 2; if (p(mid) > 0.9973002) low = mid; else high = mid; }
  near(m.signalNeeded(data.method, 'discovery', low), 2.67406 - low, 1e-4);
});

test('the window and the background counts', () => {
  const w = m.windowOf(data, 2.5);
  near(w.width, 4 * 2.5 / 2.354820045, 1e-9);                   // 4.2466 keV
  near(w.fraction, 0.954499736, 1e-9);
  near(m.backgroundCounts(data, inputsOf('legend-1000')), 0.42466, 1e-4);
});

test('GERDA (the start): the hand calculation, and the published sensitivity', () => {
  const inputs = inputsOf('gerda-2020');
  assert.equal(data.start, 'gerda-2020');
  near(inputs.efficiency, 57.49 / 103.7 * 100, 1e-3);           // Table I, averaged by exposure
  near(inputs.fwhm, 340.58 / 103.7, 1e-3);
  // 127 200 g / 75.9214 g/mol = 1675.4 mol; x ln2 x 6.022e23 x 0.5544 x 0.9545 / 2.3026 = 1.607e26 yr
  near(m.halfLife(data, inputs), 1.607e26, 0.002);
  // GERDA prints 1.8e26. Within 15 %: they fit the whole peak, we count in +-2 sigma of it.
  near(m.halfLife(data, inputs), 1.8e26, 0.15);
  // What the head of the model file says about that gap: the second phase alone is as far from its own
  // printed limit (1.5e26), and the first phase's background, 11e-3 for 23.5 kg yr, would lower it.
  near(m.halfLife(data, { ...inputs, exposure: 103.7 }), 1.31e26, 0.005);
  const both = (103.7 * 5.2e-4 + 23.5 * 11e-3) / 127.2;
  near(m.halfLife(data, { ...inputs, background: both }), 1.2e26, 0.03);
});

test('more background never helps, more exposure always does, and no corner is slow', () => {
  for (const criterion of m.CRITERIA) {
    let last = 0;
    for (const b of [0, 0.001, 0.0026, 0.0028, 0.01, 0.3, 0.69, 0.7, 2, 50, 1e4, 9.9e5, 1.01e6, 1e10]) {
      const s = m.signalNeeded(data.method, criterion, b);
      assert.ok(s >= last * (1 - 1e-9), `${criterion} at ${b}: ${s} after ${last}`);
      last = s;
    }
    for (const exposure of m.RANGES.exposure) for (const background of m.RANGES.background) for (const fwhm of m.RANGES.fwhm) {
      const inputs = inputsOf('gerda-2020', { criterion, exposure, background, fwhm, efficiency: 10 });
      const start = performance.now();
      const r = m.compute(data, inputs);
      assert.ok(performance.now() - start < 2000, 'a control must answer at once');
      assert.ok(r.tenfold >= 1 - 1e-6 && r.tenfold <= 10.001, `tenfold ${r.tenfold}`);
      assert.ok(m.halfLife(data, { ...inputs, exposure: exposure * 1.05 }) > r.halfLife);
    }
  }
  // Ten times the background of a swamped experiment costs ten times the exposure.
  near(m.compute(data, inputsOf('gerda-2020', { exposure: 1e5, background: 0.1, fwhm: 300 })).tenfold, 10, 0.001);
  // The exposure is also found below the one given, and none is found for an impossible reach.
  const g = inputsOf('gerda-2020');
  near(m.exposureFor(data, g, m.halfLife(data, { ...g, exposure: 0.02 })), 0.02, 1e-6);
  assert.equal(m.exposureFor(data, g, 1e40), Infinity);
});

test('LEGEND-1000: both sensitivities the design report prints by counting', () => {
  // 10 000 kg, 69 %, 1e-5, 2.5 keV: 3.62e28 yr per signal count; S(0.425, discovery) = 2.81
  near(m.halfLife(data, inputsOf('legend-1000')), 1.29e28, 0.01);
  near(m.halfLife(data, inputsOf('legend-1000')), 1.3e28, 0.05);
  near(m.halfLife(data, inputsOf('legend-1000', { criterion: 'limit' })), 1.6e28, 0.05);
});

test('every published case against what is printed for it', () => {
  // The tolerances are explained at the head of the model file.
  const want = {
    'gerda-sensitivity': [1.8e26, 0.15], 'l200-median': [1.0e26, 0.25], 'cuore-median': [4.4e25, 0.05],
    'l200-design-discovery': [1e27, 0.05], 'l1000-discovery': [1.3e28, 0.05], 'l1000-limit': [1.6e28, 0.05],
    'kz-review': [2.0e26, 0.05], 'nexo-review': [7.4e27, 0.05], 'cupid-review': [1.1e27, 0.05],
    'nexo-fit': [1.35e28, 0.15], 'cupid-fit': [1.8e27, 0.1],
  };
  const seen = data.cases.flatMap((c) => m.published(data, c.id));
  assert.deepEqual(seen.map((p) => p.id).sort(), Object.keys(want).sort());
  for (const p of seen) near(p.ours, want[p.id][0], want[p.id][1], p.id);
});

test('the mass bands of the review (its Table IV), from its half-lives', () => {
  for (const [iso, years, low, high] of [['ge76', 1.3e28, 9, 21], ['xe136', 7.4e27, 6, 27],
    ['xe136', 2.0e26, 38, 164], ['mo100', 1.1e27, 12, 34]]) {
    const band = m.massBand(data, iso, years);
    near(band.low, low, 0.07, `${iso} low`);                    // printed to the nearest meV
    near(band.high, high, 0.07, `${iso} high`);
  }
});

test('background-free the reach grows with exposure; swamped, with its square root', () => {
  for (const criterion of m.CRITERIA) {
    const free = inputsOf('gerda-2020', { criterion, background: 1e-6, fwhm: 1, exposure: 1 });
    near(m.halfLife(data, { ...free, exposure: 10 }) / m.halfLife(data, free), 10, 0.001, criterion);
    const swamped = inputsOf('gerda-2020', { criterion, background: 0.1, fwhm: 300, exposure: 1e4 });
    near(m.halfLife(data, { ...swamped, exposure: 1e5 }) / m.halfLife(data, swamped), Math.sqrt(10), 0.01, criterion);
  }
});

test('the signal at high background: 1.645 sigmas for the limit, 2.782 for a discovery', () => {
  near(m.signalNeeded(data.method, 'limit', 1e6), 1.645 * 1000, 0.005);
  near(m.signalNeeded(data.method, 'discovery', 1e6), 2.782 * 1000, 0.005);
});

test('the turn-over, and what ten times the background costs', () => {
  const inputs = inputsOf('gerda-2020', { criterion: 'limit' });
  const at = m.crossover(data, inputs);
  near(at.counts, (Math.log(10) / 1.645) ** 2, 0.01);           // 1.96 counts
  near(m.backgroundCounts(data, { ...inputs, exposure: at.exposure }), at.counts, 1e-9);
  const line = m.curve(data, inputs);
  assert.equal(line.length, 61);
  near(line[0].exposure, 1, 1e-12);
  near(line.at(-1).exposure, 1e5, 1e-12);
  near(line[0].halfLife, line[0].free, 1e-9);
  assert.ok(line.at(-1).halfLife < 0.3 * line.at(-1).free);
  // The square-root line: 1.607e26 yr x (1e5 / 127.2) x 2.3026 / (1.645 sqrt(290.1)) at 1e5 kg yr,
  // where 5.2e-4 x 5.578 keV x 1e5 = 290.1 background counts are expected.
  near(line.at(-1).root, 1.607e26 * (1e5 / 127.2) * 2.3026 / (1.645 * Math.sqrt(290.1)), 0.005);
  // The exposure found reaches the same half-life with ten times the background.
  const r = m.compute(data, inputs);
  near(m.halfLife(data, { ...inputs, background: inputs.background * 10, exposure: inputs.exposure * r.tenfold }),
    r.halfLife, 1e-6);
  assert.ok(r.tenfold > 1 && r.tenfold < 10);
  // Twice GERDA's exposure expects 0.738 counts, just past ln 2, so it gains a little less than 2;
  // just below the turn-over the gain is already far from 2.
  near(r.doubling, 1.962, 0.001);
  near(m.compute(data, { ...inputs, background: 1e-6 }).doubling, 2, 1e-6);
  near(m.compute(data, { ...inputs, exposure: 0.99 * at.exposure }).doubling, 1.55, 0.01);
  near(m.compute(data, { ...inputs, background: 0.1, fwhm: 300, exposure: 1e5 }).doubling, Math.SQRT2, 0.001);
  near(r.perFwhm, 5.2e-4 * inputs.fwhm * 1000, 1e-12);
});

test('controls are held to their ranges, and every case lies inside them', () => {
  assert.equal(m.held(data, 'exposure', '1e9'), 1e5);
  assert.equal(m.held(data, 'background', '1e-6'), 1e-6);
  assert.equal(m.held(data, 'background', '0.00052'), 0.00052);
  assert.equal(m.held(data, 'efficiency', 'x'), null);
  assert.equal(m.held(data, 'isotope', 'xe136'), 'xe136');
  assert.equal(m.held(data, 'isotope', 'u235'), null);
  assert.equal(m.held(data, 'criterion', 'discovery'), 'discovery');
  for (const c of data.cases) {
    const inputs = inputsOf(c.id);
    for (const [key, value] of Object.entries(inputs)) assert.equal(m.held(data, key, value), value, `${c.id} ${key}`);
    assert.equal(m.matchingCase(data, inputs), c.id);
  }
});

test('the download: inputs, outputs, and each published value with its source and quote', () => {
  const inputs = inputsOf('gerda-2020');
  const rows = m.downloadRows(data, inputs);
  assert.deepEqual(rows.filter((r) => r.kind === 'input').map((r) => r.value), m.INPUT_KEYS.map((k) => inputs[k]));
  const out = rows.filter((r) => r.kind === 'output');
  near(out.find((r) => r.name === 'Half-life sensitivity').value, 1.607e26, 0.002);
  assert.ok(out.every((r) => Number.isFinite(r.value)));
  const line = rows.filter((r) => r.kind === 'curve');
  assert.equal(line.length, 61);
  near(line[0].value, 1.607e26 / 127.2, 0.002);
  assert.equal(line.at(-1).note, 'exposure 100000 kg yr');
  const used = rows.filter((r) => r.kind === 'published');
  assert.ok(used.every((r) => r.source.startsWith('src:') && r.quote && r.locator));
  // the constants, the isotope, the window, the case's own figures and the marks of germanium
  for (const value of [6.02214076e23, 1.2724, 75.921402726, 2.363, 2.66, 6.34, 5.2e-4, 127.2, 66.0, 1.8e26, 1.3e28]) {
    assert.ok(used.some((r) => r.value === value), `missing ${value}`);
  }
  assert.ok(!used.some((r) => r.value === 14.58 || r.value === 3.8e26), 'xenon values in a germanium download');
  // inputs of the visitor's own drop the case's figures
  const own = m.downloadRows(data, { ...inputs, exposure: 200 }).filter((r) => r.kind === 'published');
  assert.ok(!own.some((r) => r.value === 127.2));
  assert.ok(own.some((r) => r.value === 1.8e26), 'the mark stays');
});

test('the page: the address carries only what differs from the opening case, held in range', () => {
  const start = m.caseInputs(data, data.start).inputs;
  assert.deepEqual(m.inputsOf(data, null), start);
  assert.equal(m.changesFrom(data, start), null);
  assert.deepEqual(m.changesFrom(data, { ...start, exposure: 5e6, efficiency: 1 }), { exposure: 1e5, efficiency: 10 });
  assert.deepEqual(m.inputsOf(data, { isotope: 'zz99', background: 'abc' }), start);
});

test('the page: the Atlas limits are the current ones of one isotope, strongest first', () => {
  const point = (id, series, value, extra = {}) => ({ id, from: id, series, kind: 'limit', superseded_by: null, unit: 'yr', value,
    sources: ['src:x'], quote: 'q', locator: 'l', ...extra });
  const bundle = { panels: [{ points: [point('a', 'ge76', 2), point('b', 'ge76', 9, { superseded_by: 'a' }),
    point('c', 'xe136', 7), point('d', 'ge76', 5), point('e', 'ge76', 8, { kind: 'interval' })] }] };
  assert.deepEqual(m.atlasLimits(bundle, 'ge76').map((p) => p.id), ['d', 'a']);
  assert.deepEqual(m.atlasRows(data, bundle, 'ge76').map((r) => [r.value, r.source]), [[5, 'src:x'], [2, 'src:x']]);
  // a limit the data file already holds is not written twice
  const held = data.comparisons[0];
  assert.equal(m.atlasRows(data, { panels: [{ points: [point(held.measurement, held.isotope, 1)] }] }, held.isotope).length, 0);
});

test('the page: a changed experiment still says whose numbers it keeps', () => {
  const inputs = inputsOf('gerda-2020', { exposure: 1000 });
  const basis = m.basisCase(data, inputs);
  assert.deepEqual([basis.id, basis.keys], ['gerda-2020', ['background', 'fwhm', 'efficiency']]);
  const rows = m.downloadRows(data, inputs);
  const note = (name) => rows.find((r) => r.kind === 'input' && r.name === name).note;
  assert.equal(note('Exposure'), '');
  assert.match(note('Signal efficiency'), /^as in GERDA.*weighted by exposure/);
  assert.ok(rows.some((r) => r.name.startsWith('gerda-2020 ') && r.source), 'the GERDA figures are listed');
  assert.equal(m.basisCase(data, { ...inputs, background: 1e-3, fwhm: 9, efficiency: 33 }), null);
});

test('the page: large and small numbers are written with a power of ten', () => {
  assert.equal(m.sci(1.61e26), '1.61 × 10²⁶');
  assert.equal(m.sci(2.9e-3), '2.9 × 10⁻³');
  assert.equal(m.sci(127.2), '127');
  assert.equal(m.sci(Infinity), 'more than can be worked out');
});

test('the plot file as the build writes it (packed) gives every limit its unit, paper and source', () => {
  const packed = JSON.parse(fs.readFileSync(new URL('../static/atlas/generated/plots/double-beta-decay.json', import.meta.url)));
  const bundle = filledBundle(packed);
  const limits = m.atlasLimits(bundle, 'ge76');
  assert.ok(limits.length >= 1);
  for (const p of limits) assert.ok(p.unit === 'yr' && bundle.papers[p.from]?.label && p.sources.every((id) => id.startsWith('src:')), p.id);
});
