// node --test tests/sterile_consistency_model.test.mjs : the physics of "one sterile neutrino,
// three kinds of experiment" (STE). The lines are the built panel bundles of the sterile plot.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as m from '../static/atlas/js/views/sterile-consistency-model.js';
import { filledBundle } from '../static/atlas/js/views/plot-model.js';

const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url)));
const data = read('../data/atlas/models/sterile-consistency.json');
// Read as the page reads them: the build leaves out what follows from the rest of the file.
const panels = Object.fromEntries(m.PANELS.map((p) => {
  const { panel, papers } = read(`../static/atlas/generated/plots/sterile-neutrinos--${p}.json`);
  const bundle = filledBundle({ panels: [panel], papers });
  return [p, { panel: bundle.panels[0], papers: bundle.papers }];
}));
const near = (got, want, tol, what = '') => assert.ok(Math.abs(got - want) <= tol, `${what} ${got} is not ${want} +- ${tol}`);
const at = (ue4, um4, dm2, without = '') => m.evaluate(data, panels, { ue4, um4, dm2, without });
const published = () => m.evaluate(data, panels, m.defaults(data));
const get = (out, id) => out.rows.find((r) => r.id === id);
const who = (out) => [...new Set([...out.excluders.appearance, ...out.excluders.disappearance].map((r) => r.experiment))].sort();

test('the published case: the appearance best fit, excluded by muon disappearance', () => {
  const inputs = m.defaults(data);
  // By hand: |Ue4|^2 = 0.1^2 = 0.01; |Um4|^2 = 6.31e-3 / (4 * 0.01) = 0.15775; dm2 = 0.559.
  near(inputs.ue4, 0.01, 1e-12);
  near(inputs.um4, 0.15775, 1e-12);
  assert.equal(inputs.dm2, 0.559);
  const out = published();
  // Tolerance 1e-9: the default is built from the printed product, so only rounding of the machine.
  near(out.mixings.sin22_mue, 6.31e-3, 1e-9, 'sin^2 2theta_mue');
  // A slider's three figures (0.158) stay within 0.2% of it: 4 * 0.01 * 0.158 = 0.00632.
  near(at(0.01, 0.158, 0.559).mixings.sin22_mue, 0.00632, 1e-12);
  assert.equal(out.summary, 'excluded');
  assert.equal(out.excluders.appearance.length, 0);              // the appearance limits still allow it
  assert.equal(get(out, 'opera-2018-sterile#appearance-large-dm2').verdict, 'allows');
  assert.equal(get(out, 'minos-plus-2017-sterile#muon-curve').verdict, 'excludes');
  assert.equal(get(out, 'super-kamiokande-2014-sterile#muon').verdict, 'excludes');   // 0.158 > 0.041
  assert.ok(who(out).includes('minos-plus') && who(out).includes('combined'));
  near(out.ratios.lsnd, 6.31 / 3, 1e-9, 'over LSND');
  near(out.ratios.appearanceFit, 1, 1e-9);
  assert.equal(data.tension.sigma.value, 4.7);
});

test('the conversions, to the ends of the controls', () => {
  near(m.mixings({ ue4: 0.02, um4: 0.01 }).sin22_mue, 0.0008, 1e-15);       // the idea's hand check
  assert.equal(m.mixings({ ue4: 0.3, um4: 0 }).sin22_mue, 0);                // no muon mixing, no appearance
  const end = m.mixings({ ue4: 0.3, um4: 0.3 });
  near(end.sin22_14, 0.84, 1e-12);               // 4 * 0.3 * 0.7
  near(end.sin2_24, 3 / 7, 1e-12);               // 0.3 / 0.7
  near(end.sin22_mue, 0.36, 1e-12);
  near(end.sin22_14 * end.sin2_24, end.sin22_mue, 1e-12);   // arXiv:2002.00301, equation (7)
  near(m.mixings({ ue4: 1e-4, um4: 1e-4 }).sin22_mue, 4e-8, 1e-20);
  // |Um4| = cos(theta14) sin(theta24) and |Ue4| = sin(theta14), back from the angles.
  const t14 = Math.asin(Math.sqrt(0.3)), t24 = Math.asin(Math.sqrt(end.sin2_24));
  near((Math.cos(t14) * Math.sin(t24)) ** 2, 0.3, 1e-12);
  near(Math.sin(2 * t14) ** 2, end.sin22_14, 1e-12);
});

test('a line is read between its points on logarithmic axes', () => {
  const line = [[[1, 1], [0.01, 100]]];
  near(m.crossingsAt(line, 10)[0], 0.1, 1e-12);
  near(m.crossingsAt(line, 100)[0], 0.01, 1e-9);                 // the last printed mass counts
  assert.deepEqual(m.crossingsAt(line, 200), []);
  // MINOS+'s released contour and its printed number agree at 0.5 eV^2 (0.006, within 10%).
  near(get(at(0.01, 0.01, 0.5), 'minos-plus-2017-sterile#muon-curve').limit, 0.006, 0.0006, 'MINOS+');
});

test('the muon lines are compared in the variable their paper prints', () => {
  const out = at(0.3, 0.035, 0.5);
  // |Um4|^2 = 0.035 is below Super-K's 0.041; sin^2 theta_24 = 0.05 is what MINOS+ sees.
  near(get(out, 'super-kamiokande-2014-sterile#muon').value, 0.035, 1e-12);
  assert.equal(get(out, 'super-kamiokande-2014-sterile#muon').verdict, 'allows');
  near(get(out, 'minos-plus-2017-sterile#muon').value, 0.05, 1e-12);
});

test('bounds are never carried past the masses they are stated for', () => {
  const minos = (dm2) => get(at(0.01, 0.1, dm2), 'minos-plus-2017-sterile#muon').verdict;
  assert.equal(minos(0.5), 'excludes');
  assert.equal(minos(0.504), 'excludes');                        // within 1%
  assert.equal(minos(0.52), 'silent');
  const bay = (dm2) => get(at(0.01, 0.01, dm2), 'daya-bay-2024-sterile#electron').verdict;
  assert.deepEqual([bay(0.009999), bay(0.05), bay(0.11)], ['silent', 'excludes', 'silent']);
  const sk = (dm2) => get(at(0.01, 0.1, dm2), 'super-kamiokande-2014-sterile#muon').verdict;
  assert.deepEqual([sk(0.09), sk(100)], ['silent', 'excludes']);
  // A limit at maximal mixing says nothing about the mixings reachable here.
  assert.equal(get(at(0.3, 0.3, 100), 'karmen-2002-sterile#appearance-maximal-mixing').verdict, 'silent');
  // A curve outside its drawn masses, and a result only in a figure, are silent.
  assert.equal(get(at(0.3, 0.3, 0.01), 'katrin-2025-sterile#electron').verdict, 'silent');
  assert.equal(get(published(), 'microboone-2025-sterile#appearance').verdict, 'silent');
  assert.equal(get(published(), 'opera-2013-sterile#appearance-large-dm2').counted, false);   // replaced
  assert.equal(get(published(), 'opera-2013-sterile#appearance-large-dm2').verdict, 'silent');
});

test('every published search of the plot is answered once', () => {
  const out = published();
  const ids = [...out.rows, ...out.hints].map((r) => r.id);
  for (const p of m.PANELS) {
    for (const point of [...panels[p].panel.points, ...panels[p].panel.not_drawn]) {
      assert.equal(ids.filter((id) => id === point.id).length, 1, point.id);
    }
  }
});

test('a replaced result names its successor in a reader\'s words', () => {
  assert.equal(get(published(), 'prospect-2018-sterile#electron').reason, 'replaced by a later result (PROSPECT 2024)');
  for (const r of published().rows) assert.doesNotMatch(r.reason, /-sterile/);
});

test('the combined statement holds only inside the drawn region and below its mass', () => {
  const id = 'combined#appearance-allowed-99';
  assert.equal(get(published(), id).verdict, 'excludes');
  assert.equal(get(at(0.01, 0.001, 0.559), id).verdict, 'silent');          // outside the region
  assert.equal(get(at(0.01, 0.15775, 20), id).verdict, 'silent');           // above 1.2 eV^2
  // At 20 eV^2 and sin^2 2theta_mue = 4 * 0.01 * 0.07 = 0.0028 the point is inside the drawn 99%
  // region, and only the stated mass keeps the statement silent.
  const high = at(0.01, 0.07, 20);
  assert.equal(high.hints.find((h) => h.id === 'miniboone-2020-sterile#appearance-allowed-99').inside, true);
  assert.equal(get(high, id).verdict, 'silent');
  assert.equal(published().hints.find((h) => h.id === 'miniboone-2020-sterile#appearance-allowed-99').inside, true);
});

test('one experiment left out, and the one that alone closes the door', () => {
  const without = at(0.01, 0.15775, 0.559, 'minos-plus');
  assert.equal(without.summary, 'excluded');
  assert.ok(!who(without).includes('minos-plus') && !who(without).includes('combined'));
  near(without.pg.value, 4.7e-6, 1e-12);                                     // table VII, w/o MINOS(+)
  assert.equal(published().pg, null);
  const door = m.doors(data, panels, m.defaults(data)).find((d) => d.leftOut === 'minos-plus');
  assert.deepEqual(door.stillExcluding, ['nova', 'super-kamiokande']);     // neither MINOS+ nor the statement
  // At 0.5 eV^2 and |Um4|^2 = 0.0065: above MINOS+ (0.006) and below ANTARES (0.007) and all others.
  const one = at(1e-4, 0.0065, 0.5);
  assert.equal(one.onlyExperiment, 'minos-plus');
  assert.equal(at(1e-4, 0.0065, 0.5, 'minos-plus').summary, 'not excluded');
  assert.equal(at(1e-4, 1e-4, 0.559).summary, 'not excluded');
  // With only MINOS+'s own line and the combined statement (which needs MINOS+) excluding, MINOS+
  // alone closes the door; with the statement alone, any of its three would open it.
  const only = (keep, dm2) => {
    const few = structuredClone(panels);
    few.muon.panel.points = few.muon.panel.points.filter((p) => keep.includes(p.id));
    return m.evaluate(data, few, { ...m.defaults(data), dm2 });
  };
  const two = only(['minos-plus-2017-sterile#muon-curve'], 0.559);
  assert.deepEqual(who(two), ['combined', 'minos-plus']);
  assert.equal(two.onlyExperiment, 'minos-plus');
  assert.deepEqual(who(only([], 0.559)), ['combined']);
  assert.equal(only([], 0.559).onlyExperiment, null);
  assert.equal(published().onlyExperiment, null);
  // The paper's "w/o IceCube" keeps DeepCore, the only IceCube line that is judged here.
  assert.equal(at(0.01, 0.15775, 2, 'icecube').pg, null);
  const slugs = m.experiments(data, panels).map((e) => e.slug);
  for (const s of ['minos-plus', 'bugey', 'katrin', 'opera']) assert.ok(slugs.includes(s), s);
});

test('the paper\'s best fit to all data, against searches newer than the paper', () => {
  const [, global] = m.presets(data);
  const out = m.evaluate(data, panels, global.inputs);
  near(out.mixings.sin22_mue, 4 * 0.04 * 0.01, 1e-12);
  assert.deepEqual(who(out), ['katrin', 'nova', 'prospect']);
});

test('the controls clamp what the address holds', () => {
  const c = m.clampInputs(data, { ue4: '9', um4: 'x', dm2: '0.000001', without: 'nova' });
  assert.deepEqual(c, { ue4: 0.3, um4: m.defaults(data).um4, dm2: 0.01, without: 'nova' });
});

test('the download holds the inputs, the outputs and every published value with its quote', () => {
  const rows = m.downloadRows(data, panels, m.defaults(data));
  const find = (section, part) => rows.filter((r) => r.section === section && r.name.includes(part));
  assert.equal(find('input', 'mass splitting')[0].value, 0.559);
  near(find('output', 'sin^2 2theta_mue')[0].value, 6.31e-3, 1e-9);
  assert.equal(find('output', 'verdict')[0].value, 'excluded');
  for (const r of rows.filter((x) => x.section === 'published' || x.section === 'search')) {
    assert.ok(r.source && r.locator, r.name);
    assert.ok(r.quote, r.name);
  }
  assert.equal(find('search', 'minos-plus-2017-sterile#muon-curve')[0].value, 'excludes');
  // The combined statement never appears without saying that its use here is our reading.
  assert.match(find('search', 'combined#appearance-allowed-99')[0].value, /^excludes \(our reading/);
  // A number read between a curve's points is not called published; a printed bound is.
  assert.equal(find('published', 'minos-plus-2017-sterile#muon-curve: s').length, 0);
  near(find('read from line', 'minos-plus-2017-sterile#muon-curve')[0].value, 0.0062, 1e-4);
  assert.equal(find('published', 'super-kamiokande-2014-sterile#muon: limit')[0].value, 0.041);
  assert.equal(find('published', 'excluded at')[0].value, 4.7);
});
