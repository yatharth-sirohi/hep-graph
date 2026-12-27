/* The muon g-2 storage ring: all the physics, no DOM (stage 1, "model first").
 * `data` is data/atlas/models/muon-wiggle.json; every number comes from it.
 *
 * DESIGN NOTE for stage 2 (/atlas/view/muon-wiggle)
 *
 * Controls (see CONTROLS; the default is Fermilab's published Run-1 case):
 *   mw1 field      magnetic field B, T, 0.5 to 3, default 1.45
 *   mw2 momentum   muon momentum p, GeV/c, 0.1 to 5, default 3.094 (logarithmic slider)
 *   mw3 positrons  decay positrons in the fit N, 1e6 to 1e12, default 8.18e9 (logarithmic)
 *   mw4 anomaly    the anomaly a in units of 1e-3, 0.5 to 2, default 1.16592040
 *   mw5 ring       'electric' (Fermilab: electrostatic quadrupoles, field index of Run-1,
 *                  muons 95% polarised) or 'none' (J-PARC design: no electric focusing,
 *                  50% polarised, that design's own asymmetry 0.42)
 * The two published cases are caseInputs(data, 'run1') and caseInputs(data, 'jparc').
 *
 * To draw: the ring to scale at radius r = p/(cB) (beside the published 7.112 m and 333 mm
 * rings); the decay histogram N(t) from histogram(), one bin per 149.2 ns, with its smooth
 * five-parameter curve, and a table of the bins as its text alternative; the readouts of
 * ring() and precision(); the electric-field shift in ppb beside the statistical precision,
 * with the magic momentum marked on the momentum control; runsTable() as "how far each run
 * took it", linked to both panels of /atlas/view/plot/muon-g-2.
 *
 * Illustrative, and the page must say so with the made-up-data badge: the histogram's counts
 * are random draws (seeded) around the five-parameter formula; its starting phase is set to
 * zero; the asymmetry is one number for each ring, whatever the momentum.  The Run-1 beam's radial offsets and
 * widths are reused for any momentum and field the visitor picks: a real ring built for
 * another momentum would have another beam.  Where ring().electric.small is false the
 * electric term is no longer a small correction and the page must say the formula has
 * stopped holding (and show no shift as if it were a measurement).  Where
 * precision().enoughWiggles is false (fewer than one wiggle in a stretched lifetime: low
 * field, low momentum, small a) the page must say the same of the precision: the formula
 * assumes many wiggles.  Against a full five-parameter fit it is good to about 7% at one
 * wiggle per lifetime, but too optimistic by up to 30% at 0.4 and by 3 to 7 times at 0.1.
 * The asymmetry belongs to positrons thrown forward by a fast muon.  J-PARC's 0.42 shows it
 * still holds at 0.3 GeV/c; below that (beta 0.69 at 0.1 GeV/c) the boost mixes the energies
 * and the real asymmetry is smaller, so the precision shown there is too good.
 *
 * Left out: pileup, beam oscillations (coherent betatron motion), lost muons, the pitch
 * correction, detector gain drifts, the positron energy threshold and acceptance, muons that
 * cannot be injected or stored, the field measurement's own uncertainty (the field is taken
 * as exact), and every systematic uncertainty.  Precision is statistical only.
 *
 * How far the published cases are from the papers, and why:
 *   - frequency at 1.45 T: 228.87 kHz against Run-1's 229.081 kHz (0.09% low): "1.45 T" is a
 *     rounded field.  The same ring at Brookhaven is quoted at 1.4513 T, which gives 229.078
 *     kHz, against 229.074 measured there.
 *   - radius 7.118 m against 7.112 m (0.08%): the same rounding of the field.
 *   - statistical precision 444 ppb against Run-1's 434 (2%): the paper weighted each
 *     positron by its asymmetry and used those above 1 GeV; we use the simple count above
 *     1.7 GeV (8.18e9) and A = 0.4, printed to one figure, so 2% is partly luck.
 *   - J-PARC 453 ppb against its 450 (0.7%), with its own A = 0.42 and P = 0.5: rounding.
 *   - electric correction of the Run-1 beam 478 ppb against 489 (2%, the paper's uncertainty
 *     is 53): the paper repeats the beam analysis in bins of positron energy and weights them
 *     by their statistical power.  At the default 3.094 GeV/c, a rounded magic momentum,
 *     the total reads about 455 ppb.
 */

export const CONTROLS = Object.freeze([
  { key: 'mw1', id: 'field', label: 'Magnetic field', unit: 'T', min: 0.5, max: 3 },
  { key: 'mw2', id: 'momentum', label: 'Muon momentum', unit: 'GeV/c', min: 0.1, max: 5, log: true },
  { key: 'mw3', id: 'positrons', label: 'Decay positrons counted', unit: '', min: 1e6, max: 1e12, log: true },
  { key: 'mw4', id: 'anomaly', label: 'The anomaly a', unit: '×10⁻³', min: 0.5, max: 2 },
  { key: 'mw5', id: 'ring', label: 'Focusing', unit: '', options: ['electric', 'none'] },
]);

export const DEFAULT_SEED = 1;
/* Above this fraction of the frequency the electric term is not a small correction. */
export const SMALL_SHIFT = 0.01;
/* Below this many wiggles per stretched lifetime the precision formula stops holding. */
export const MIN_WIGGLES = 1;

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const countOf = (nodes) => sum(nodes.map((n) => n.value));
const runCounts = (data) => sum(data.subsets.map((s) => s.positrons.value));

export function caseInputs(data, id = 'run1') {
  const f = data.facts;
  if (id === 'jparc') {
    const j = data.jparc;
    return { field: j.field.value, momentum: j.momentum.value, positrons: j.positrons.value,
      anomaly: f.anomaly.value * 1e3, ring: 'none' };
  }
  return { field: f.field_fermilab.value, momentum: f.momentum_magic.value, positrons: runCounts(data),
    anomaly: f.anomaly.value * 1e3, ring: 'electric' };
}

/* Whatever the address holds, made into a usable set of inputs. */
export function clampInputs(data, raw = {}) {
  const out = caseInputs(data);
  for (const c of CONTROLS) {
    const v = raw[c.id];
    if (c.options) {
      if (c.options.includes(v)) out[c.id] = v;
    } else if (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v))) {
      out[c.id] = Math.min(c.max, Math.max(c.min, Number(v)));
    }
  }
  return out;
}

function kinematics(data, inputs) {
  const f = data.facts;
  const c = f.speed_of_light.value;
  const massGeV = f.muon_mass.value / 1000;
  const a = inputs.anomaly / 1000;
  const p = inputs.momentum;
  const gamma = Math.hypot(1, p / massGeV);
  const beta = (p / massGeV) / gamma;
  const radiusM = (p * 1e9) / (c * inputs.field);
  /* omega_a = a e B / m, and e/m = c^2 / (mc^2 in eV) */
  const omega = (a * c * c * inputs.field) / (massGeV * 1e9);
  return { c, massGeV, a, p, gamma, beta, radiusM, omega, lifetimeS: gamma * f.muon_lifetime.value,
    magicGeVc: massGeV / Math.sqrt(a) };
}

/* The shift of the measured frequency by the focusing electric field, as a fraction of it.
 * arXiv:2104.03240: E_r = n beta c B x / R, the electric term of the precession formula is
 * (1 - 1/(a gamma^2 - a)) beta E_r / (c B) = (1 - p_magic^2/p^2), and dp/p = (1 - n) x/R.
 * Averaged over a beam with mean radial offset x and width s:
 *   -n beta^2 [ (1 - pm^2/p^2) x/R + 2 (1-n) (pm^2/p^2) (x^2 + s^2)/R^2 ]
 * The first term vanishes at the magic momentum pm = m c / sqrt(a); the second is what is
 * left there, the paper's C_e = 2 n (1-n) beta^2 <x^2>/R^2.  `radiusM` may be given to
 * check against the paper's own radius. */
export function electricShift(data, inputs, radiusM) {
  if (inputs.ring !== 'electric') return { central: 0, spread: 0, total: 0, small: true };
  const k = kinematics(data, inputs);
  const R = radiusM ?? k.radiusM;
  const q = (k.magicGeVc / k.p) ** 2;
  const all = runCounts(data);
  let central = 0;
  let spread = 0;
  for (const s of data.subsets) {
    const n = s.field_index.value;
    const x = s.offset.value / 1000 / R;
    const w = s.width.value / 1000 / R;
    const share = s.positrons.value / all;
    central -= share * n * k.beta ** 2 * (1 - q) * x;
    spread -= share * n * k.beta ** 2 * 2 * (1 - n) * q * (x * x + w * w);
  }
  const total = central + spread;
  return { central, spread, total, small: Math.abs(total) < SMALL_SHIFT };
}

export function ring(data, inputs) {
  const k = kinematics(data, inputs);
  const hz = k.omega / (2 * Math.PI);
  const e = electricShift(data, inputs);
  return {
    radiusM: k.radiusM,
    gamma: k.gamma,
    beta: k.beta,
    lifetimeUs: k.lifetimeS * 1e6,
    cyclotronNs: (2 * Math.PI * k.radiusM) / (k.beta * k.c) * 1e9,
    anomalousKHz: hz / 1000,
    periodUs: 1e6 / hz,
    wigglesPerLifetime: hz * k.lifetimeS,
    magicGeVc: k.magicGeVc,
    electric: { centralPpb: e.central * 1e9, spreadPpb: e.spread * 1e9, totalPpb: e.total * 1e9, small: e.small },
  };
}

export function polarisation(data, inputs) {
  return inputs.ring === 'electric' ? data.facts.polarisation_fermilab.value : data.jparc.polarisation.value;
}

/* The average decay asymmetry of the counted positrons, for a fully polarised beam. */
export function decayAsymmetry(data, inputs) {
  return inputs.ring === 'electric' ? data.facts.asymmetry.value : data.jparc.asymmetry.value;
}

/* The statistical uncertainty of the frequency (and so of a, the field taken as exact):
 *   d omega / omega = sqrt(2 / N) / (omega gamma tau A P)
 * (arXiv:1501.06858, chapter 16). */
export function precision(data, inputs) {
  const k = kinematics(data, inputs);
  const asymmetry = decayAsymmetry(data, inputs) * polarisation(data, inputs);
  const lever = k.omega * k.lifetimeS * asymmetry;
  const ppb = (Math.sqrt(2 / inputs.positrons) / lever) * 1e9;
  const enoughWiggles = (k.omega * k.lifetimeS) / (2 * Math.PI) >= MIN_WIGGLES;
  return { ppb, asymmetry, enoughWiggles, positronsFor: (target) => 2 / (target * 1e-9 * lever) ** 2 };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function poisson(mean, random) {
  if (mean <= 0) return 0;
  if (mean > 50) { // normal approximation
    const z = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    return Math.max(0, Math.round(mean + z * Math.sqrt(mean)));
  }
  const floor = Math.exp(-mean);
  let n = 0;
  let product = random();
  while (product > floor) {
    n += 1;
    product *= random();
  }
  return n;
}

/* The five-parameter decay histogram, from the fit's start: expected counts
 * N0 e^-(t-t0)/(gamma tau) [1 + A P cos(2 pi f t)] per bin, and made-up counts around them.
 * The N positrons are those after the start; N0 allows for the wiggle's own share of the
 * total (large when there is less than one wiggle per lifetime), so the bins over all time
 * add up to N. */
export function histogram(data, inputs, { spanUs, binUs, seed = DEFAULT_SEED } = {}) {
  const r = ring(data, inputs);
  const amplitude = precision(data, inputs).asymmetry;
  const startUs = data.facts.fit_start.value * 1e6;
  const width = binUs ?? data.facts.cyclotron_fermilab.value / 1000;
  const span = spanUs ?? Math.min(100, 6 * r.lifetimeUs);
  const random = mulberry32(seed);
  const turn = (2 * Math.PI * r.lifetimeUs) / r.periodUs;
  const phase = (2 * Math.PI * startUs) / r.periodUs;
  const share = 1 + (amplitude * (Math.cos(phase) - turn * Math.sin(phase))) / (1 + turn * turn);
  const scale = inputs.positrons / share;
  const bins = [];
  for (let i = 0; i < Math.ceil(span / width - 1e-9); i += 1) {
    const from = i * width;
    const mid = startUs + from + width / 2;
    const decays = scale * (Math.exp(-from / r.lifetimeUs) - Math.exp(-(from + width) / r.lifetimeUs));
    const expected = decays * (1 + amplitude * Math.cos((2 * Math.PI * mid) / r.periodUs));
    bins.push({ tUs: mid, widthUs: width, expected, counts: poisson(expected, random) });
  }
  return bins;
}

/* What each experiment counted and reached.  Only counts made the same way can be compared:
 * `scaledPpb` is Run-1's published statistical uncertainty scaled as 1/sqrt(N), for the runs
 * analysed alike (positrons above 1 GeV, asymmetry weighted); A = 0.4 does not belong to
 * those counts.  `formulaPpb` is the formula with A = 0.4 and Fermilab's polarisation, for
 * the other rows (Brookhaven: an estimate; the J-PARC paper's Table 1 rounds the
 * polarisation of both rings to 100%). */
export function runsTable(data) {
  const base = data.runs.find((row) => row.id === 'run1');
  return data.runs.map((row) => {
    const positrons = countOf(row.counts);
    return {
      id: row.id,
      label: row.label,
      positrons,
      publishedStatPpb: row.statistical.value * 1e9,
      publishedTotalPpb: row.total.value * 1e9,
      formulaPpb: row.same_method ? null : precision(data, { ...caseInputs(data), positrons }).ppb,
      scaledPpb: row.same_method
        ? base.statistical.value * 1e9 * Math.sqrt(countOf(base.counts) / positrons) : null,
    };
  });
}

/* Every published number the model can be held against: {id, computed, published, unit,
 * tolerance}.  The tolerances are explained in the note at the top. */
export function publishedChecks(data) {
  const f = data.facts;
  const j = data.jparc;
  const one = caseInputs(data);
  const two = caseInputs(data, 'jparc');
  const a = ring(data, one);
  const b = ring(data, two);
  const e821 = ring(data, { ...one, field: f.field_e821.value });
  const atPaper = electricShift(data, { ...one, momentum: a.magicGeVc }, f.radius_fermilab.value);
  const runs = Object.fromEntries(runsTable(data).map((row) => [row.id, row]));
  const rows = [
    ['radius', a.radiusM, f.radius_fermilab.value, 'm', 0.001],
    ['cyclotron', a.cyclotronNs, f.cyclotron_fermilab.value, 'ns', 0.0015],
    ['lifetime', a.lifetimeUs, f.lifetime_dilated_fermilab.value * 1e6, 'µs', 0.001],
    ['magic-momentum', a.magicGeVc, f.momentum_magic.value, 'GeV/c', 0.0003],
    ['frequency', a.anomalousKHz, f.frequency_run1.value, 'kHz', 0.001],
    ['frequency-e821-field', e821.anomalousKHz, f.frequency_e821.value, 'kHz', 0.00005],
    ['statistical-run1', precision(data, one).ppb, runs.run1.publishedStatPpb, 'ppb', 0.05],
    ['electric-correction', -atPaper.total * 1e9, f.electric_correction_run1.value * 1e9, 'ppb', 0.05],
    ['jparc-radius', b.radiusM * 1000, j.radius.value, 'mm', 0.005],
    ['jparc-lifetime', b.lifetimeUs, j.lifetime_dilated.value * 1e6, 'µs', 0.005],
    ['jparc-cyclotron', b.cyclotronNs, j.cyclotron.value, 'ns', 0.005],
    ['jparc-wiggle-period', b.periodUs, j.wiggle_period.value * 1e6, 'µs', 0.005],
    ['jparc-statistical', precision(data, two).ppb, j.statistical.value * 1e9, 'ppb', 0.01],
    ['design-statistical', precision(data, { ...one, positrons: data.design.positrons.value }).ppb,
      data.design.statistical.value * 1e9, 'ppb', 0.01],
    ['run23-scaling', runs.run23.scaledPpb, runs.run23.publishedStatPpb, 'ppb', 0.01],
    ['run456-scaling', runs.run456.scaledPpb, runs.run456.publishedStatPpb, 'ppb', 0.01],
  ];
  return rows.map(([id, computed, published, unit, tolerance]) => ({ id, computed, published, unit, tolerance }));
}

/* Every sourced value of the file, with a name that says where it sits. */
export function publishedValues(data) {
  const out = [];
  const walk = (node, name) => {
    if (Array.isArray(node)) {
      node.forEach((item, i) => walk(item, `${name}.${item.id ?? i + 1}`));
    } else if (node && typeof node === 'object') {
      if ('value' in node && node.sources) {
        out.push({ name, node });
      } else {
        for (const [key, child] of Object.entries(node)) walk(child, name ? `${name}.${key}` : key);
      }
    }
  };
  walk(data, '');
  return out;
}

/* The rows of "Download the numbers": inputs, outputs, every published value used. */
export function downloadRows(data, inputs) {
  const rows = [];
  // Twelve digits: more than any paper prints, and none of the floating-point tail (4.3400000000000005e-7).
  const tidy = (v) => (typeof v === 'number' ? Number(v.toPrecision(12)) : v);
  const add = (kind, name, value, unit, node) => rows.push({ kind, name, value: tidy(value), unit,
    source: node ? node.sources.join(' ') : '', quote: node?.quote ?? '', locator: node?.locator ?? '' });
  for (const c of CONTROLS) add('input', c.label, inputs[c.id], c.unit, null);
  const r = ring(data, inputs);
  const s = precision(data, inputs);
  const outputs = [
    ['Ring radius', r.radiusM, 'm'], ['Lorentz factor', r.gamma, ''], ['Stretched muon lifetime', r.lifetimeUs, 'µs'],
    ['Cyclotron period', r.cyclotronNs, 'ns'], ['Anomalous precession frequency', r.anomalousKHz, 'kHz'],
    ['Time for one wiggle', r.periodUs, 'µs'],
    ['Wiggles per lifetime', r.wigglesPerLifetime, ''], ['Magic momentum', r.magicGeVc, 'GeV/c'],
    ['Electric-field shift, beam centre', r.electric.centralPpb, 'ppb'],
    ['Electric-field shift, beam spread', r.electric.spreadPpb, 'ppb'],
    ['Electric-field shift, total', r.electric.totalPpb, 'ppb'],
    ['Effective asymmetry A × P', s.asymmetry, ''], ['Statistical precision', s.ppb, 'ppb'],
    ['Positrons needed for 100 ppb', Math.round(s.positronsFor(100)), ''],
  ];
  // Where a formula does not hold, the file holds no number either (as the page shows none).
  const invalid = (name) => (/^(Statistical precision|Positrons needed)/.test(name) && !s.enoughWiggles)
    || (name.startsWith('Electric-field shift') && !r.electric.small);
  for (const [name, value, unit] of outputs) {
    if (invalid(name)) add('output', `${name} (the formula does not hold here)`, '', unit, null);
    else add('output', name, value, unit, null);
  }
  for (const row of runsTable(data)) {
    if (row.scaledPpb !== null && row.id !== 'run1') add('comparison', `${row.label}: Run-1 scaled as 1/√N`, row.scaledPpb, 'ppb', null);
    if (row.formulaPpb !== null) add('comparison', `${row.label}: formula with Fermilab's A and P (an estimate)`, row.formulaPpb, 'ppb', null);
  }
  for (const { name, node } of publishedValues(data)) add('published', name, node.value, node.unit, node);
  return rows;
}
