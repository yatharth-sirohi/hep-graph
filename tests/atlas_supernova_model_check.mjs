// Node checks of views/supernova-1987a-model.js (SNV), hand-worked. Run by tests/test_atlas_supernova.py.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as m from '../static/atlas/js/views/supernova-1987a-model.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const data = JSON.parse(fs.readFileSync(path.join(root, 'data/atlas/models/supernova-1987a.json'), 'utf8'));
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not ${b} +- ${tol}`);
const places = {
  kamiokande: { lat: 36.425722, lon: 137.310306 }, imb: { lat: 41.7519155, lon: -81.2723464 }, baksan: { lat: 43.2756023, lon: 42.6921682 },
};
for (const d of data.detectors) d.place = places[d.id];

// The published case: 11 events in about 13 s, 8 in about 6 s, and no mass.
const base = m.run(data, {});
assert.deepEqual(base.inputs, { mass: 0, distance: 50, set: 'published', shift: 0 });
const [kam, imb] = base.rows;
assert.deepEqual([kam.detector.id, imb.detector.id, base.rows.length], ['kamiokande', 'imb', 2]);
assert.equal(kam.count, 11);
near(kam.span, 12.439, 1e-9, 'Kamiokande span');
assert.equal(imb.count, 8);
near(imb.span, 5.582, 1e-9, 'IMB span');
near(kam.sourceSpan, kam.span, 1e-12, 'no mass, no change');
assert.ok(base.events.every((e) => e.delay === 0 && e.emitted === e.t));

// The delay by hand: (D / 2c)(m c^2 / E)^2 with D = 50 kpc, m = 20 eV, E = 10 MeV.
const c = 299792458; const kpc = 3.0856775814913673e19;
const exact = 50 * kpc / (2 * c) * (20 / 10e6) ** 2;
near(m.delay(data, 20, 10, 50), exact, 0.003 * exact, 'the published coefficient is D/2c');
near(m.delay(data, 20, 10, 50), 10.28, 1e-9, '2.57 x 400 / 100');
near(m.delay(data, 10, 10, 50), 2.57, 1e-9, 'quadratic in the mass');
near(m.delay(data, 20, 20, 50), 2.57, 1e-9, 'inverse square in the energy');
near(m.delay(data, 20, 10, 70), 10.28 * 1.4, 1e-9, 'linear in the distance');
// Kamiokande event 1 at 20 eV: E = 20.0 + 1.29 MeV.
const heavy = m.run(data, { mass: 20 });
near(heavy.rows[0].events[0].delay, 2.57 * 400 / 21.29 ** 2, 1e-9, 'event 1 uses the neutrino energy');
near(heavy.rows[0].events[0].emitted, -2.267, 0.001, 'and leaves before it arrives');
assert.equal(heavy.slowest.detector, 'kamiokande');
near(heavy.slowest.delay, 2.57 * 400 / (7.5 + 1.29) ** 2, 1e-9, 'the slowest is the lowest energy');
assert.ok(heavy.rows[0].sourceSpan > 18 && heavy.domain[0] < -10);

// The other sets of events.
assert.deepEqual(m.run(data, { set: 'baksan' }).rows.map((r) => r.count), [11, 8, 5]);
assert.deepEqual(m.run(data, { set: 'all' }).rows.map((r) => r.count), [16, 8, 5]);
// Kamiokande's clock moves only Kamiokande.
const moved = m.run(data, { shift: -7 });
near(moved.rows[0].events[0].t, -7, 1e-12, 'moved');
near(moved.rows[1].events[0].t, 0, 1e-12, 'IMB stays');
near(moved.rows[0].span, kam.span, 1e-9, 'a shift changes no span');
near(moved.span, 12.582, 1e-9, 'together: from -7 s to IMB\'s 5.582 s');
// Inputs out of range go to the ends.
assert.deepEqual(m.inputs(data, { mass: 99, distance: 1, set: 'x', shift: -999 }), { mass: 30, distance: 30, set: 'published', shift: -60 });
assert.deepEqual(m.inputs(data, { mass: -1, distance: '', shift: 'a' }), { mass: 0, distance: 50, set: 'published', shift: 0 });

// Hours before the light: 23.443 February is 10:37:55 UT; the burst was at 7:35:35 UT.
near(m.leadSeconds(data), (10 * 3600 + 37 * 60 + 55.2) - (7 * 3600 + 35 * 60 + 35), 0.1, 'lead');
assert.equal(m.hoursText(m.leadSeconds(data)), '3 h 02 min');

// The sky: the supernova never rises at these places, so every neutrino crossed the Earth.
const source = m.subSourcePoint(data);
near(source.lat, -69.3, 0.01, 'declination');
near(source.lon, 177.4, 0.2, 'longitude under the source at 7:35:35 UT');
for (const [id, depth] of [['kamiokande', 4300], ['imb', 8600], ['baksan', 10480]]) {
  const sky = m.skyAt(data, places[id]);
  assert.ok(sky.altitude < -15, id);
  near(sky.throughKm, depth, 30, `${id} chord`);
  assert.equal(m.project(source, places[id].lat, places[id].lon).front, false, `${id} is on the far side`);
}
near(m.skyAt(data, source).altitude, 90, 1e-4, 'overhead at the point itself');
// The made-up spots are inside the tank and the same every time.
assert.deepEqual(m.madeUpSpot('imb', 3), m.madeUpSpot('imb', 3));
for (let n = 1; n <= 16; n += 1) assert.ok(Math.hypot(m.madeUpSpot('kamiokande', n).x, m.madeUpSpot('kamiokande', n).y) <= 0.85 + 1e-9);
console.log('supernova model: ok');
