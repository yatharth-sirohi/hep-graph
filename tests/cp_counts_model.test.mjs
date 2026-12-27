// Node tests of static/atlas/js/views/cp-counts-model.js: node --test tests/cp_counts_model.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import * as M from '../static/atlas/js/views/cp-counts-model.js';

const data = JSON.parse(fs.readFileSync(new URL('../data/atlas/models/cp-counts.json', import.meta.url)));
const f = (key) => data.facts[key].value;
const START = M.normaliseInputs({});
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);

// Textbook constants, typed here by hand (not read from the data file):
// phase = 1.26693 dm2[eV^2] L[km] / E[GeV]; matter potential = 7.63e-14 eV * Ye * rho[g/cm^3].
const PHASE = 1.26693;
const V = (rho) => 7.63e-14 * 0.5 * rho;
const BASE = { baselineKm: 295, energyGeV: 0.6, sin2Theta23: 0.5, sin2Theta13: 0.025, sin2Theta12: 0.307,
  dm21: 0, dm31: 2.5e-3, deltaDeg: 0, density: 0 };
const S22 = 4 * 0.025 * 0.975;

test('with no solar splitting and no matter: the two-flavour formula, by hand', () => {
  // phase = 1.26693 * 2.5e-3 * 295 / 0.6 = 1.55727, sin^2 = 0.999817; P = 0.5 * 0.0975 * 0.999817
  near(M.appearance(data, BASE), 0.048741, 2e-6, 'P');
  near(M.appearance(data, { ...BASE, baselineKm: 147.5 }), 0.5 * S22 * Math.sin(1.55727 / 2) ** 2, 2e-6, 'half way');
});

test('matter: A and the (A - 1) resonance form, by hand; the two orderings and beams mirror', () => {
  const A = 2 * V(2.6) * 0.6e9 / 2.5e-3;                        // 0.0476
  near(M.matterParameter(data, 0.6, 2.6, 2.5e-3), A, 1e-4, 'A');
  const D = PHASE * 2.5e-3 * 295 / 0.6;
  const at = (a) => 0.5 * S22 * (Math.sin((1 - a) * D) / (1 - a)) ** 2;
  near(M.appearance(data, { ...BASE, density: 2.6 }), at(A), 1e-5, 'neutrino');
  near(M.appearance(data, { ...BASE, density: 2.6, anti: true }), at(-A), 1e-5, 'antineutrino');
  near(M.appearance(data, { ...BASE, density: 2.6, dm31: -2.5e-3 }), at(-A), 1e-5, 'inverted');
});

test('the CP term has the hand-worked size and opposite signs for the two beams', () => {
  const p = { ...BASE, dm21: 7.53e-5, deltaDeg: -90 };
  const D31 = PHASE * 2.5e-3 * 295 / 0.6;
  // A -> 0: sin(A D)/A -> D. Interference = 2 half = 2 alpha J0 D31 sin^2 D31.
  const J0 = Math.sqrt(4 * 0.307 * 0.693) * Math.sqrt(S22) * 1 * Math.sqrt(0.975);
  const half = (7.53e-5 / 2.5e-3) * J0 * D31 * Math.sin(D31) ** 2;
  near(M.appearance(data, p) - M.appearance(data, { ...p, anti: true }), 2 * half, 1e-5, 'nu minus anti');
});

test('no matter and phase zero: neutrino and antineutrino probabilities are equal', () => {
  for (const x of M.EXPERIMENTS) {
    for (const ordering of M.ORDERINGS) {
      const p = M.probabilities(data, x, { ...START, ordering, delta: 0, density: 0 });
      assert.equal(p.nu, p.antinu);
      const matter = M.probabilities(data, x, { ...START, ordering, delta: 0 });
      // Matter favours neutrinos in the normal ordering, antineutrinos in the inverted one.
      assert.equal(matter.nu > p.nu, ordering === 'no');
      assert.equal(matter.antinu > p.antinu, ordering === 'io');
    }
  }
});

// The published case. The scale is set on T2K's Table 9 at phase 0; the other three phases are
// predictions. The package's specification allows 3 events in neutrino mode and 1 in antineutrino
// mode; the design note promises 1.0 and 0.6, so that is what is held here.
const TOL = { nu: 1, antinu: 0.6 };
test('T2K Table 9 is reproduced at phase -90, 90 and 180', () => {
  const table = { '-90': [96.55, 16.56], 0: [81.59, 18.81], 90: [66.89, 20.75], 180: [81.85, 18.49] };
  const rows = M.publishedComparison(data);
  assert.equal(rows.length, 8);
  for (const r of rows) {
    const printed = table[r.delta][M.MODES.indexOf(r.mode)];
    assert.equal(r.published, printed);
    near(r.model, printed, r.delta === 0 ? 1e-9 : TOL[r.mode], `${r.mode} ${r.delta}`);
    near(r.difference, r.model - printed, 1e-12, 'difference');
  }
  // The start of the page is the paper's phase -90 case.
  const start = M.counts(data, 't2k', START);
  near(start.nu, rows[0].model, 1e-9, 'start, nu');
  near(start.antinu, rows[1].model, 1e-9, 'start, antinu');
});

// A second table the scale never saw (2021 paper, Table XI, less data): the change from phase 0,
// brought to its protons on target.
test('T2K 2021 Table XI: the changes with phase', () => {
  const zero = M.counts(data, 't2k', { ...START, delta: 0 });
  for (const [delta, key] of [[-90, 'm90'], [90, 'p90'], [180, '180']]) {
    const at = M.counts(data, 't2k', { ...START, delta });
    for (const mode of M.MODES) {
      const scaled = (at[mode] - zero[mode]) * f(`t2k_pot_2021_${mode}`) / f(`t2k_pot_${mode}`);
      near(scaled, f(`t2k_predicted_2021_${mode}_${key}`) - f(`t2k_predicted_2021_${mode}_0`),
        mode === 'nu' ? 1.5 : 1, `${mode} ${delta}`);
    }
  }
});

test('NOvA: its best fit gives Table II, its other best fits still sit on the data', () => {
  const best = M.counts(data, 'nova', M.fitInputs(data, 'no_uo'));
  near(best.nu, 85.8, 1e-9, 'nu');
  near(best.antinu, 33.2, 1e-9, 'antinu');
  // Table III's other fits are within 1.1 sigma of the best one: each must predict the observed
  // counts within 1.5 counting errors, which the disfavoured corner (inverted, +90) must not.
  for (const fit of ['no_lo', 'io_uo', 'io_lo']) {
    for (const v of Object.values(M.pulls(data, 'nova', M.fitInputs(data, fit)))) near(v, 0, 1.5, fit);
  }
  const bad = M.pulls(data, 'nova', { ...M.fitInputs(data, 'io_uo'), delta: 90 });
  assert.ok(bad.nu > 2 && bad.antinu < -1.5, JSON.stringify(bad));
});

test('counts grow in proportion to exposure, at both ends of the control', () => {
  for (const x of M.EXPERIMENTS) {
    const one = M.counts(data, x, START);
    for (const exposure of [0, 8]) {
      const n = M.counts(data, x, { ...START, exposure });
      for (const mode of M.MODES) near(n[mode], exposure * one[mode], 1e-9, `${x} ${exposure}`);
    }
  }
});

test('the other controls move the counts the way the physics does, and stay positive', () => {
  for (const x of M.EXPERIMENTS) {
    const low = M.counts(data, x, { ...START, sin2Theta23: 0.35 });
    const high = M.counts(data, x, { ...START, sin2Theta23: 0.65 });
    assert.ok(high.nu > low.nu && high.antinu > low.antinu, x);
    for (const delta of [-180, -90, 90, 180]) {
      for (const density of [0, 5]) {
        for (const ordering of M.ORDERINGS) {
          const n = M.counts(data, x, { ...START, delta, density, ordering, sin2Theta23: 0.35 });
          assert.ok(n.nu > 0 && n.antinu > 0 && Number.isFinite(n.nu + n.antinu));
        }
      }
    }
  }
});

test('the ellipse closes and passes through the point', () => {
  const e = M.ellipse(data, 'nova', START, 'no');
  assert.equal(e.length, 73);
  near(e[0].nu, e[72].nu, 1e-9, 'closed');
  near(e[18].nu, M.counts(data, 'nova', START).nu, 1e-9, 'delta -90');
});

test('exposure needed: chi-squared 9 at the returned factor; null where nothing separates', () => {
  const s = M.separation(data, START);
  const point = M.counts(data, 't2k', START);
  const chi2 = Math.min(...M.ORDERINGS.flatMap((ordering) => [0, 180].map((delta) => {
    const h = M.counts(data, 't2k', { ...START, ordering, delta });
    return (point.nu - h.nu) ** 2 / h.nu + (point.antinu - h.antinu) ** 2 / h.antinu;
  })));
  near(s.cp.t2k * chi2, 9, 1e-9, 'T2K');
  assert.ok(s.cp.both < Math.min(s.cp.t2k, s.cp.nova), 'two experiments need less than either');
  assert.deepEqual(M.separation(data, { ...START, exposure: 8 }), s);
  // A CP-conserving point is never separated from CP conservation.
  assert.deepEqual(M.separation(data, { ...START, delta: 0 }).cp, { t2k: null, nova: null, both: null });
  // Normal ordering at +90 is where T2K's and NOvA's inverted ellipses pass: no exposure does it.
  const hidden = M.separation(data, { ...START, delta: 90 }).ordering;
  assert.equal(hidden.t2k, null);
  assert.equal(hidden.nova, null);
  // At -90 normal, NOvA's matter effect is outside the inverted ellipse.
  assert.ok(s.ordering.nova < 2, String(s.ordering.nova));
});

test('inputs are clamped to the controls, and an unusable address value falls back', () => {
  assert.deepEqual(M.normaliseInputs({ delta: '999', ordering: 'x', sin2Theta23: '0', exposure: -1, density: '' }),
    { delta: 180, ordering: 'no', sin2Theta23: 0.35, exposure: 0, density: null });
  assert.equal(M.normaliseInputs({ density: '9' }).density, 5);
});

test('the download holds the inputs, the outputs and every published value with its source', () => {
  const rows = M.downloadRows(data, { delta: 45, density: 1 });
  const of = (kind) => rows.filter((r) => r.kind === kind);
  assert.equal(of('input').find((r) => r.name === 'CP phase').value, 45);
  assert.equal(of('published').length, Object.keys(data.facts).length);
  for (const r of of('published')) assert.ok(r.source && r.paper && r.quote && r.locator && !r.paper.includes('undefined'), r.name);
  const out = of('output').find((r) => r.name === 'T2K expected events, nu');
  near(out.value, M.counts(data, 't2k', M.normaliseInputs({ delta: 45, density: 1 })).nu, 1e-12, 'output');
  assert.equal(of('output').filter((r) => r.name.startsWith('NOvA expected events at phase')).length, 8);
});

test('the fixed and oscillating events of each sample, by hand', () => {
  // T2K neutrino: (0.27 + 8.79 + 4.21) x 19.7 / 14.94 = 17.498 fixed, 81.59 - 17.498 oscillate.
  // Antineutrino: 6.23 x 16.3 / 16.35 = 6.211 fixed, 12.599 oscillate. The 2021 table is at phase
  // -1.601 rad; from there to phase 0 the neutrino probability falls by 0.8563 (0.0618 to 0.0529)
  // and the antineutrino one grows by 1.5182 (0.0288 to 0.0437), so the splits are
  // 58.53 x 0.8563 : 0.38 x 1.5182 and 7.37 x 1.5182 : 2.65 x 0.8563.
  const hand = {
    t2k: { nu: [17.498, 63.363, 0.7293], antinu: [6.211, 10.475, 2.1244] },
    nova: { nu: [25.8, 59, 1], antinu: [11.7, 19.2, 2.3] },
  };
  for (const x of M.EXPERIMENTS) {
    for (const mode of M.MODES) {
      const c = M.components(data, x, mode);
      [c.background, c.right, c.wrong].forEach((v, i) => near(v, hand[x][mode][i], 2e-3, `${x} ${mode} ${i}`));
    }
  }
  // The wrong-sign events follow the other beam's probability.
  const at = { ...START, ordering: 'io', delta: 90 };
  const p = M.probabilities(data, 'nova', at);
  const p0 = M.probabilities(data, 'nova', M.referenceInputs(data, 'nova'));
  near(M.counts(data, 'nova', at).antinu, 11.7 + 19.2 * p.antinu / p0.antinu + 2.3 * p.nu / p0.nu, 1e-9, 'antinu');
});

test('each ordering and octant takes its paper\'s own mass splitting', () => {
  // dm2_31 in 10^-3 eV^2, by hand from the printed values: dm2_32 + 0.0753, T2K inverted -|dm2_31|.
  const hand = [['t2k', 'no', 0.561, 2.5693], ['t2k', 'io', 0.561, -2.463],
    ['nova', 'no', 0.57, 2.4853], ['nova', 'no', 0.46, 2.4653], ['nova', 'io', 0.56, -2.3747], ['nova', 'io', 0.46, -2.3647]];
  for (const [x, ordering, sin2Theta23, dm31] of hand) {
    const own = x === 't2k' ? { baselineKm: 295, energyGeV: 0.6, sin2Theta13: 0.0218 } : { baselineKm: 810, energyGeV: 1.8, sin2Theta13: 0.021 };
    const p = M.appearance(data, { ...own, sin2Theta23, sin2Theta12: 0.307, dm21: 7.53e-5, dm31: dm31 * 1e-3, deltaDeg: 40, density: 1 });
    near(M.probabilities(data, x, { delta: 40, ordering, sin2Theta23, density: 1 }).nu, p, 1e-12, `${x} ${ordering} ${sin2Theta23}`);
  }
});

test('observed counts carry sqrt(N); both experiments together share one phase', () => {
  const t2k = M.observation(data, 't2k');
  assert.deepEqual([t2k.nu.n, t2k.antinu.n], [94, 16]);
  near(t2k.nu.error, 9.695, 1e-3, 'sqrt 94');
  near(t2k.antinu.error, 4, 1e-12, 'sqrt 16');
  let low = Infinity;
  for (let delta = -180; delta <= 180; delta += 1) {
    let sum = 0;
    for (const x of M.EXPERIMENTS) {
      const point = M.counts(data, x, START);
      const h = M.counts(data, x, { ...START, ordering: 'io', delta });
      for (const mode of M.MODES) sum += (point[mode] - h[mode]) ** 2 / h[mode];
    }
    low = Math.min(low, sum);
  }
  near(M.separation(data, START).ordering.both, 9 / low, 1e-3, 'joint');
});

// An exact three-flavour calculation, written apart from the model: exp(-iHL) by Taylor series.
function exactAppearance(p, anti) {
  const mul = (a, b) => a.map((_, i) => b[0].map((__, j) => a[i].reduce(([r, m], [x, y], k) =>
    [r + x * b[k][j][0] - y * b[k][j][1], m + x * b[k][j][1] + y * b[k][j][0]], [0, 0])));
  const sign = anti ? -1 : 1;
  const [s12, s13, s23] = [p.sin2Theta12, p.sin2Theta13, p.sin2Theta23].map(Math.sqrt);
  const [c12, c13, c23] = [p.sin2Theta12, p.sin2Theta13, p.sin2Theta23].map((v) => Math.sqrt(1 - v));
  const d = sign * p.deltaDeg * Math.PI / 180;
  const [c, s] = [Math.cos(d), Math.sin(d)];
  const U = [[[c12 * c13, 0], [s12 * c13, 0], [s13 * c, -s13 * s]],
    [[-s12 * c23 - c12 * s23 * s13 * c, -c12 * s23 * s13 * s], [c12 * c23 - s12 * s23 * s13 * c, -s12 * s23 * s13 * s], [s23 * c13, 0]],
    [[s12 * s23 - c12 * c23 * s13 * c, -c12 * c23 * s13 * s], [-c12 * s23 - s12 * c23 * s13 * c, -s12 * c23 * s13 * s], [c23 * c13, 0]]];
  // Phases over the whole path: 2 x 1.26693 dm2 L / E, and the potential x L / (hbar c).
  const mass = [0, p.dm21, p.dm31].map((v) => 2 * PHASE * v * p.baselineKm / p.energyGeV);
  const matter = sign * V(p.density) * p.baselineKm * 1000 / 1.973269804e-7;
  const N = 256;
  const step = U.map((a, i) => U.map((b, j) => {                  // -i H L / N
    let [r, m] = [i === 0 && j === 0 ? matter : 0, 0];
    for (let k = 0; k < 3; k += 1) {
      r += mass[k] * (a[k][0] * b[k][0] + a[k][1] * b[k][1]);
      m += mass[k] * (a[k][1] * b[k][0] - a[k][0] * b[k][1]);
    }
    return [m / N, -r / N];
  }));
  const one = [0, 1, 2].map((i) => [0, 1, 2].map((j) => [i === j ? 1 : 0, 0]));
  let [sum, term] = [one, one];
  for (let k = 1; k <= 10; k += 1) {
    term = mul(term, step).map((row) => row.map(([r, m]) => [r / k, m / k]));
    sum = sum.map((row, i) => row.map(([r, m], j) => [r + term[i][j][0], m + term[i][j][1]]));
  }
  for (let n = 1; n < N; n *= 2) sum = mul(sum, sum);
  return sum[0][1][0] ** 2 + sum[0][1][1] ** 2;                   // muon to electron
}

test('against an exact calculation: within what the page says, over the controls', () => {
  for (const [x, own, dense] of [['t2k', 0.02, 0.03], ['nova', 0.03, 0.04]]) {
    for (const [density, limit] of [[f(`${x}_density`), own], [5, dense]]) {
      let worst = 0;
      for (const ordering of M.ORDERINGS) for (const s23 of [0.35, 0.49, 0.561, 0.65]) for (let delta = -180; delta < 180; delta += 15) {
        const dm21 = f(`${x}_dm2_21`) * 1e-5;
        const dm31 = x === 't2k' ? (ordering === 'no' ? f('t2k_dm2_32_no') * 1e-3 + dm21 : -f('t2k_dm2_31_io_abs') * 1e-3)
          : f(`nova_${ordering}_${s23 < 0.5 ? 'lo' : 'uo'}_dm2_32`) * 1e-3 + dm21;
        const p = { baselineKm: f(`${x}_baseline`), energyGeV: f(`${x}_energy`), density, sin2Theta23: s23, deltaDeg: delta, dm21, dm31,
          sin2Theta12: f(`${x}_sin2_theta12`), sin2Theta13: x === 't2k' ? 0.0218 : 0.021 };
        const model = M.probabilities(data, x, { ...START, ordering, delta, sin2Theta23: s23, density });
        for (const mode of M.MODES) worst = Math.max(worst, Math.abs(model[mode] / exactAppearance(p, mode === 'antinu') - 1));
      }
      assert.ok(worst < limit && worst > limit / 4, `${x} at ${density} g/cm3: ${worst}, said to be within ${limit}`);
    }
  }
});

test('the download says so when the point conserves CP', () => {
  const said = (delta) => M.downloadRows(data, { delta }).filter((r) => r.name.startsWith('Exposure to separate from CP')).map((r) => r.value);
  assert.deepEqual(said(180), Array(3).fill('none: this point conserves CP'));
  assert.ok(said(-90).every((v) => typeof v === 'number'));
});
