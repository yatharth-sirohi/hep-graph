// node --test tests/combine_model.test.mjs — "Combine the W mass with shared uncertainties" (A63).
// Hand-worked numbers, the published case, the controls' ends and the download rows.
// Tolerances against the paper (arXiv:2308.09417): the model makes one number of each experiment and
// leaves out the correlated errors that are not from parton distributions, so it is held to the
// package's 2 MeV in the mean, 3 points in a weight and 1 MeV in the error.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const A = await import(pathToFileURL(path.join(ROOT, 'static/atlas/js/views/combine-model.js')));
const facts = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/atlas/models/combine.json'), 'utf8'));
const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: ${got} is not ${want} +- ${tol}`);
const weight = (result, id) => 100 * result.entries.find((e) => e.id === id).weight;
const ALL = ['cdf', 'd0', 'atlas', 'lhcb', 'lep'];

test('CDF and D0 by hand: a fully shared PDF error', () => {
  // V = [[16.1², 13.4·14.9], [13.4·14.9, 25.5²]] = [[259.21, 199.66], [199.66, 650.25]]
  // w_CDF = (650.25 − 199.66) / (259.21 + 650.25 − 399.32) = 450.59 / 510.14
  const r = A.evaluate(facts, { experiments: ['cdf', 'd0'] });
  near(r.entries[0].weight, 450.59 / 510.14, 1e-9, 'weight of CDF');
  near(r.mean, 80372 + 60 * 450.59 / 510.14, 1e-6, 'mean');
  near(r.error, Math.sqrt((259.21 * 650.25 - 199.66 ** 2) / 510.14), 1e-9, 'error');
  near(r.chi2, 3600 / 510.14, 1e-9, 'chi2');
  near(r.published.row.value, 80424.9, 0, 'Table 13');
  near(r.gap.value, 0, 0.15, 'against Table 13');
});

test('ATLAS and LHCb by hand, at both ends of the correlation', () => {
  // cov = ρ·10.0·12.2; w_ATLAS = (32.7² − cov) / (20.3² + 32.7² − 2 cov)
  for (const rho of [-1, 1]) {
    const cov = rho * 122;
    const den = 412.09 + 1069.29 - 2 * cov;
    const r = A.evaluate(facts, { experiments: ['atlas', 'lhcb'], rho });
    near(r.entries[2].weight, (1069.29 - cov) / den, 1e-9, `weight at ${rho}`);
    near(r.error, Math.sqrt((412.09 * 1069.29 - cov ** 2) / den), 1e-9, `error at ${rho}`);
    near(r.chi2, 27.2 ** 2 / den, 1e-9, `chi2 at ${rho}`);
    assert.equal(r.assumption, true);
    assert.equal(r.published, null);
  }
});

test('the published correlations: the figure’s, with ATLAS the mean of its two charges', () => {
  near(A.publishedRho(facts, 'CT18', 'atlas', 'lhcb'), (-0.46 - 0.52) / 2, 1e-12, 'ATLAS-LHCb');
  near(A.publishedRho(facts, 'CT18', 'tevatron', 'atlas'), (-0.03 + 0.10) / 2, 1e-12, 'ATLAS-Tevatron');
  near(A.publishedRho(facts, 'CT18', 'lhcb', 'tevatron'), 0.08, 0, 'LHCb-Tevatron');
  near(A.publishedRho(facts, 'CT18', 'tevatron', 'tevatron'), 1, 0, 'CDF-D0');
  near(A.publishedRho(facts, 'CT18', 'lep', 'atlas'), 0, 0, 'LEP');
});

test('the published case: CT18, all five', () => {
  const r = A.evaluate(facts);
  near(r.mean, 80394.6, 2, 'mean');
  near(r.error, 11.5, 1, 'error');
  for (const [id, want] of [['cdf', 41], ['atlas', 28], ['lhcb', 13], ['lep', 12], ['d0', 5]]) near(weight(r, id), want, 3, id);
  near(r.chi2, 15, 1, 'chi2');
  assert.equal(r.ndof, 4);
  near(100 * r.p, 0.5, 0.1, 'probability in per cent');
});

test('without CDF the probability rises to about 91 %', () => {
  const r = A.evaluate(facts, { experiments: ['d0', 'atlas', 'lhcb', 'lep'] });
  near(r.mean, 80369.2, 2, 'mean');
  near(r.error, 13.3, 1, 'error');
  near(100 * r.p, 91, 1.5, 'probability (abstract 91, Table 17 92)');
  assert.equal(r.entries[0].included, false);
  near(r.entries[0].pull, 3.6, 0.2, 'CDF against the others (the conclusion: 3.6)');
});

test('every combination the paper prints, under all seven sets', () => {
  let rows = 0;
  for (const combination of facts.published) {
    for (const r of A.acrossSets(facts, { experiments: combination.experiments })) {
      const where = `${combination.id} ${r.inputs.pdfSet}`;
      near(r.mean, r.published.row.value, 2, where);
      near(r.error, r.published.row.error, 1, where);
      near(r.pdf, r.published.row.pdf, 1, `${where} PDF part`);
      for (const id of r.ids) near(weight(r, id), r.published.weights[id], 3, `${where} ${id}`);
      // one printed chi-square contradicts its own leave-LEP-out row (see its note)
      if (where === 'all ABMP16') assert.ok(r.published.row.note && r.chi2 < 20 && r.published.row.chi2 === 29);
      else near(r.chi2, r.published.row.chi2, 2, `${where} chi2`);
      rows += 1;
    }
  }
  assert.equal(rows, 56);
});

test('the gap in the error is the ATLAS-Tevatron correlation, as the design note says', () => {
  for (const combination of facts.published) {
    if (combination.experiments.includes('atlas')) continue;
    for (const r of A.acrossSets(facts, { experiments: combination.experiments })) near(r.error, r.published.row.error, 0.1, `${combination.id} ${r.inputs.pdfSet}`);
  }
  const r = A.evaluate(facts);
  near(r.pdf, 7.03, 0.01, 'PDF part, against the paper’s 7.7');
  near(Math.sqrt(r.error ** 2 - r.pdf ** 2), Math.sqrt(11.5 ** 2 - 7.7 ** 2), 0.2, 'the rest of the error');
});

test('no weight is negative and no error exceeds the best single one, over all the controls', () => {
  for (let mask = 1; mask < 32; mask += 1) {
    const experiments = ALL.filter((_, i) => (mask >> i) & 1);
    for (const rho of [null, -1, 0, 1]) {
      for (const r of A.acrossSets(facts, { experiments, rho })) {
        const used = r.entries.filter((e) => e.included);
        assert.ok(Math.min(...used.map((e) => e.weight)) > 0.04, `${experiments} ${rho}`);
        assert.ok(r.error <= Math.min(...used.map((e) => e.error)) + 1e-9 && r.pdf <= r.error, `${experiments} ${rho}`);
      }
    }
  }
});

test('the controls’ ends', () => {
  assert.deepEqual(A.rhoRange(facts, ALL), [-0.5, 1]);
  assert.deepEqual(A.rhoRange(facts, ['cdf', 'atlas', 'lep']), [-1, 1]);
  assert.equal(A.rhoRange(facts, ['cdf', 'd0', 'lep']), null);
  assert.equal(A.evaluate(facts, { rho: -1 }).inputs.rho, -0.5);
  assert.equal(A.evaluate(facts, { rho: 7 }).inputs.rho, 1);
  assert.equal(A.evaluate(facts, { experiments: ['lep'], rho: 0.5 }).inputs.rho, null);
  assert.deepEqual(A.cleanInputs(facts, { experiments: ['nobody'], pdfSet: 'X', rho: 'x' }),
    { experiments: ALL, pdfSet: 'CT18', rho: null, scale: false });
  // every set, both ends: a positive error, weights that add to 1
  for (const rho of [-0.5, 1]) {
    for (const r of A.acrossSets(facts, { rho })) {
      assert.ok(r.error > 0 && r.chi2 > 0);
      near(r.entries.reduce((s, e) => s + e.weight, 0), 1, 1e-9, 'weights');
    }
  }
});

test('one result is itself; independent results weigh by 1/σ²', () => {
  const one = A.evaluate(facts, { experiments: ['lep'] });
  near(one.mean, 80376, 1e-9, 'mean');
  near(one.error, 33, 1e-9, 'error');
  assert.equal(one.p, null);
  assert.deepEqual(A.leaveOneOut(facts, { experiments: ['lep'] }), []);
  const two = A.evaluate(facts, { experiments: ['atlas', 'lhcb'], rho: 0 });
  near(two.mean, two.simple.mean, 1e-9, 'no correlation: the simple average');
  near(two.error, (20.3 ** -2 + 32.7 ** -2) ** -0.5, 1e-9, 'error');
});

test('scaling the error is off unless asked for, and is sqrt(χ²/ndof)', () => {
  const off = A.evaluate(facts);
  const on = A.evaluate(facts, { scale: true });
  near(off.quoted, off.error, 0, 'off');
  near(on.quoted, on.error * Math.sqrt(on.chi2 / 4), 1e-9, 'on');
  near(A.evaluate(facts, { experiments: ['atlas', 'lep'], scale: true }).factor, 1, 0, 'no scatter');
});

test('leave one out', () => {
  const rows = A.leaveOneOut(facts);
  assert.deepEqual(rows.map((r) => r.left), ALL);
  const best = rows.reduce((a, b) => (b.result.p > a.result.p ? b : a));
  assert.equal(best.left, 'cdf');
});

test('the download rows: inputs, outputs, the covariance, every published value with its quote', () => {
  const sources = { 'src:plots-lhc-tevatron-2023': { reference: { arxiv: '2308.09417' } } };
  const rows = A.downloadRows(facts, {}, sources);
  const of = (section) => rows.filter((r) => r.section === section);
  for (const row of rows) assert.deepEqual(Object.keys(row), A.CSV_HEADER);
  assert.equal(of('input').length, 4);
  assert.equal(of('weight').length, 5);
  assert.equal(of('covariance used').length, 15);
  near(of('output')[0].value, A.evaluate(facts).mean, 0, 'mean');
  // 5 values, 4 PDF errors, 6 + CDF-D0 + LEP correlations, the paper's value, PDF part, chi2, p and 5 weights
  // ... and the paper's value, chi2 and p under each of the six other sets
  assert.equal(of('published value').length, 5 + 4 + 8 + 9 + 6 * 3);
  assert.equal(rows.find((row) => row.name.startsWith("The paper's PDF part")).value, 7.7);
  const ownRows = A.downloadRows(facts, { rho: 0.3, scale: true }, sources).filter((row) => /^output (under|leaving)/.test(row.section));
  assert.equal(ownRows.length, 12);
  assert.ok(ownRows.every((row) => /your assumption/.test(row.note) && /error scaled/.test(row.note)));
  assert.equal(of('output under each PDF set').length, 7);
  assert.equal(of('output leaving one out').length, 5);
  near(of('output leaving one out')[0].value, A.leaveOneOut(facts)[0].result.mean, 0, 'without CDF');
  const noCdf = A.downloadRows(facts, { experiments: ['d0', 'atlas', 'lhcb', 'lep'] }, sources);
  assert.equal(noCdf.find((row) => row.name.startsWith("The abstract's")).value, 91);
  for (const row of of('published value')) {
    assert.ok(row.source_id && row.quote && row.locator && row.reference === 'arXiv:2308.09417', row.name);
    if (!row.name.startsWith('PDF correlation, ') || row.name.endsWith('D0')) assert.notEqual(row.value, '', row.name);
  }
  for (const row of of('method')) assert.equal(row.reference, 'arXiv:2308.09417', row.name);
  const noted = A.downloadRows(facts, { pdfSet: 'NNPDF3.1' }, sources).find((row) => row.name.startsWith("The paper's probability"));
  assert.match(noted.note, /cannot both hold/);
  const assumed = A.downloadRows(facts, { rho: 0.3 }, sources);
  assert.ok(assumed.some((r) => r.note === 'Your assumption, not the published one'));
  assert.ok(!assumed.some((r) => r.name.startsWith('PDF correlation, ATLAS')));
  assert.ok(!assumed.some((r) => r.name.startsWith("The paper's")));
});

test('the visitor’s correlation leaves CDF with D0, and LEP, as published', () => {
  for (const rho of [-1, 0]) {
    near(A.evaluate(facts, { experiments: ['cdf', 'd0'], rho }).mean, 80372 + 60 * 450.59 / 510.14, 1e-6, 'CDF-D0');
    const c = A.covariance(facts, ALL, 'CT18', rho).correlation;
    assert.deepEqual([c[0][1], c[0][2], c[0][4], c[2][3]], [1, rho, 0, rho]);
  }
});
