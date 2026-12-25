// bend-model.js — the physics of "Bend a track" (views/bend.js). No DOM, so Node tests it.
// Every number it starts from comes from models/bend.json (A43): the only constant written
// here is what the formulas themselves hold (the 8 of s = qBℓ²/8p, the 4 of the fit).
//
//   radius of curvature   ρ = pT / (0.3 B)              PDG eq. (35.66), with 0.3 from the file
//   bow (sagitta)         s = ρ − √(ρ² − (ℓ/2)²)        ≈ 0.3 B ℓ² / (8 pT)  (PDG eq. 35.57)
//   curvature error       δk² = (4/w) Vss / (Vss Vs²s² − Vss²²)   PDG eq. (35.69), hit resolution only
//   momentum error        δpT / pT = δk ρ

export const PT_MIN = 0.2;
export const PT_MAX = 1000;
export const FIELD_MAX = 8;
export const OUTER_MIN = 0.2;
export const OUTER_MAX = 4;
export const DEFAULT_PT = 100;
export const DEFAULT_DET = 'cms';

const METRES = { m: 1, cm: 0.01, mm: 0.001 };
export const metres = (q) => q.value * METRES[q.unit];

const spread = (a, b, n) => Array.from({ length: n }, (_, i) => a + ((i + 0.5) * (b - a)) / n);

/** The measured points of a tracker: `{ r, sigma }` in metres, from the inside out. Points of a
 * group with only a span are spread evenly across it. */
export function pointsOf(det) {
  const points = [];
  for (const group of det.groups) {
    let radii;
    if (group.radii) radii = group.radii.map(metres);
    else {
      const n = group.ramp ? group.ramp.n : group.sigma.reduce((sum, run) => sum + run.n, 0);
      radii = spread(metres(group.span[0]), metres(group.span[1]), n);
    }
    let sigmas;
    if (group.ramp) {
      const [a, b] = group.span.map(metres);
      const [s0, s1] = [metres(group.ramp.inner), metres(group.ramp.outer)];
      sigmas = radii.map((r) => s0 + ((s1 - s0) * (r - a)) / (b - a));
    } else sigmas = group.sigma.flatMap((run) => Array(run.n).fill(metres(run.value)));
    radii.forEach((r, i) => points.push({ r, sigma: sigmas[i] }));
  }
  return points.sort((a, b) => a.r - b.r);
}

/** A tracker as the page uses it: its published field, its inner and outer radius and its points. */
export function trackerOf(det) {
  const edges = det.groups.flatMap((g) => (g.radii || g.span).map(metres));
  return {
    id: det.id, name: det.name, field: det.field.value, inner: Math.min(...edges), outer: Math.max(...edges), points: pointsOf(det),
  };
}

/** Radius of curvature in metres of transverse momentum `pt` (GeV/c) in `field` (T); no field, no bend. */
export function curvatureRadius(pt, field, k) {
  return field > 0 ? pt / (k * field) : Infinity;
}

/** How far an arc of radius `rho` bows from a chord of length `chord`; null if the arc is too small. */
export function sagitta(rho, chord) {
  if (rho === Infinity) return 0;
  const half = chord / 2;
  if (half > rho) return null;
  return (half * half) / (rho + Math.sqrt(rho * rho - half * half)); // no loss of digits for a huge rho
}

/** δ(1/ρ) in 1/m from the hit resolutions alone: PDG eq. (35.69). */
export function curvatureError(points) {
  const w = points.reduce((sum, p) => sum + p.sigma ** -2, 0);
  const mean = (f) => points.reduce((sum, p) => sum + f(p.r) * p.sigma ** -2, 0) / w;
  const centre = mean((r) => r);
  // measured from the weighted middle: the same answer, with smaller numbers to subtract
  const s2 = mean((r) => (r - centre) ** 2);
  const s3 = mean((r) => (r - centre) ** 3);
  const s4 = mean((r) => (r - centre) ** 4);
  const v22 = s4 - s2 * s2;
  return Math.sqrt((4 / w) * (s2 / (s2 * v22 - s3 * s3)));
}

/** What one tracker makes of one particle. `field` (T) and `outer` (m) default to the published
 * ones; another outer radius stretches every radius in proportion. */
export function estimate(tracker, { pt, k, field = tracker.field, outer = tracker.outer }) {
  const scale = outer / tracker.outer;
  const inner = tracker.inner * scale;
  const points = scale === 1 ? tracker.points : tracker.points.map((p) => ({ r: p.r * scale, sigma: p.sigma }));
  const rho = curvatureRadius(pt, field, k);
  const span = outer - inner;
  const curlsUp = 2 * rho < outer;
  const bow = curlsUp ? null : sagitta(rho, span);
  const dk = curvatureError(points);
  const fraction = curlsUp || field === 0 ? null : dk * rho;
  return {
    id: tracker.id, name: tracker.name, field, inner, outer, span, points, rho, curlsUp, bow,
    bowApprox: curlsUp ? null : (k * field * span * span) / (8 * pt),
    strong: !curlsUp && outer / (2 * rho) > 0.5,
    dk, fraction,
    ptLimit: field > 0 ? (k * field) / dk : 0, // the momentum whose error is as large as itself
  };
}

/** Where a particle from the beam line is when it is `r` metres out: it starts heading up (+y).
 * A positive charge in a field out of the page bends to the right. */
export function pathPoint(rho, r, charge) {
  if (rho === Infinity) return [0, r];
  const turn = 2 * Math.asin(Math.min(1, r / (2 * rho)));
  return [charge * rho * (1 - Math.cos(turn)), rho * Math.sin(turn)];
}

/** How many times the bow is drawn larger than it is: one factor for every panel, a round number,
 * so that the largest bow is about a fifth of the largest tracker's radius. Never below 1. */
export function enlargement(bows, largest) {
  const most = Math.max(0, ...bows.filter((b) => b != null));
  if (!most) return 1;
  const want = (0.2 * largest) / most;
  if (want < 2) return 1;
  const step = 10 ** Math.floor(Math.log10(want));
  return step * [5, 2, 1].find((m) => m * step <= want);
}

const near = (a, b) => Math.abs(a / b - 1) < 0.005;

/** The published figures of a detector beside an estimate at `pt`: `percent` or `[low, high]`, and
 * whether it speaks of this momentum. A design formula speaks of every momentum. */
export function publishedAt(det, pt) {
  return (det.published || []).map((row) => {
    if (row.kind === 'design') {
      return { id: row.id, row, pt, here: true, percent: Math.hypot(row.a.value * pt, row.b.value) };
    }
    const at = row.momentum.value;
    const from = row.momentum_from?.value ?? at;
    const here = near(pt, at) || (pt >= from && pt <= at);
    return row.kind === 'range'
      ? { id: row.id, row, pt: at, here, low: row.low.value, high: row.high.value }
      : { id: row.id, row, pt: at, from, here, percent: row.value.value };
  });
}

/** Three figures, without an exponent in sight for the sizes a reader meets. */
export const three = (x) => (x === 0 ? '0' : String(Number(x.toPrecision(3))));

export const percentText = (fraction) => `${fraction >= 1 ? 'more than 100' : Number((100 * fraction).toPrecision(2))}%`;

export function lengthText(m) {
  if (m === Infinity) return 'a straight line';
  if (m >= 1000) return `${three(m / 1000)} km`;
  if (m >= 1) return `${three(m)} m`;
  if (m >= 0.01) return `${three(m * 100)} cm`;
  if (m >= 0.001) return `${three(m * 1000)} mm`;
  return `${three(m * 1e6)} µm`;
}

/** The whole state of the page from what the address holds (null: the published value). */
export function stateOf(view, trackers) {
  const clamp = (v, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
  const det = trackers.some((t) => t.id === view?.det) ? view.det : DEFAULT_DET;
  const base = trackers.find((t) => t.id === det);
  return {
    pt: clamp(view?.pt, PT_MIN, PT_MAX) ?? DEFAULT_PT,
    charge: view?.q === -1 ? -1 : 1,
    det,
    field: clamp(view?.b, 0, FIELD_MAX) ?? base.field,
    outer: clamp(view?.r, OUTER_MIN, OUTER_MAX) ?? Number(base.outer.toPrecision(3)),
  };
}

/** What the visitor set, made fit for the address: inside the ranges, three decimals at most. */
export function tidy(view) {
  const fit = (v, lo, hi) => (Number.isFinite(v) ? Number(Math.min(hi, Math.max(lo, v)).toFixed(3)) : null);
  return { ...view, pt: fit(view.pt, PT_MIN, PT_MAX), b: fit(view.b, 0, FIELD_MAX), r: fit(view.r, OUTER_MIN, OUTER_MAX) };
}

/** Is `state` the published case: CMS as built, at the momentum its design paper quotes? */
export function isPublishedCase(state, trackers) {
  const cms = trackers.find((t) => t.id === DEFAULT_DET);
  return state.det === DEFAULT_DET && near(state.pt, DEFAULT_PT) && state.field === cms.field && near(state.outer, cms.outer);
}

/** Every estimate on the page: the three detectors as published, then the visitor's tracker. */
export function estimates(state, trackers, k) {
  const own = trackers.find((t) => t.id === state.det);
  const same = state.field === own.field && near(state.outer, own.outer);
  return [
    ...trackers.map((t) => estimate(t, { pt: state.pt, k })),
    { ...estimate(own, { pt: state.pt, k, field: state.field, outer: same ? own.outer : state.outer }), id: 'yours', name: 'Your tracker', base: own.name },
  ];
}

// ------------------------------------------------------------------ the download

export const CSV_HEADER = ['kind', 'name', 'detector', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator'];

/** Every sourced value in the file, with what it is: `[{ name, detector, node }]`. */
export function sourcedValues(data) {
  const out = [];
  const add = (name, node, detector = '') => { if (node) out.push({ name, detector, node }); };
  add('constant in p = 0.3 B ρ', data.formulas.curvature);
  add('bow formula s = qBℓ²/8p', data.formulas.sagitta);
  add('curvature resolution formula', data.formulas.resolution);
  add('multiple scattering (left out)', data.formulas.scattering);
  add('momentum below which scattering dominates', data.formulas.low_momentum);
  for (const det of data.detectors) {
    add('magnetic field', det.field, det.name);
    for (const group of det.groups) {
      (group.radii || group.span).forEach((q, i) => add(`${group.name}: ${group.radii ? `layer ${i + 1} radius` : ['inner radius', 'outer radius'][i]}`, q, det.name));
      for (const run of group.sigma || []) add(`${group.name}: hit resolution (${run.n} layers)`, run.value, det.name);
      if (group.ramp) {
        add(`${group.name}: hit resolution, innermost`, group.ramp.inner, det.name);
        add(`${group.name}: hit resolution, outermost`, group.ramp.outer, det.name);
      }
      add(`${group.name}: points on a track`, group.count_source, det.name);
    }
    for (const row of det.published || []) {
      for (const key of ['momentum_from', 'momentum', 'low', 'high', 'value', 'a', 'b']) add(`published momentum resolution (${row.words}): ${key}`, row[key], det.name);
    }
  }
  for (const reason of data.reasons || []) add('why this field', reason, reason.who);
  return out;
}

export function referenceText(source) {
  if (!source) return '';
  const r = source.reference || {};
  return [source.title, source.publisher, r.arxiv && `arXiv:${r.arxiv}`, r.doi && `doi:${r.doi}`, source.url].filter(Boolean).join('. ');
}

/** The rows of the CSV: what the visitor set, what the page worked out, and every published value. */
export function csvRows(state, results, data, sources) {
  const row = (kind, name, detector, value, unit, more = []) => [kind, name, detector, value, unit, ...(more.length ? more : ['', '', '', ''])];
  const num = (x) => (x == null ? '' : Number.isFinite(x) ? Number(x.toPrecision(6)) : 'infinite');
  const rows = [
    row('input', 'transverse momentum', '', state.pt, 'GeV/c'),
    row('input', 'charge', '', state.charge, 'e'),
    row('input', 'your tracker starts from', '', state.det, ''),
    row('input', 'your tracker: magnetic field', 'Your tracker', state.field, 'T'),
    row('input', 'your tracker: outer radius', 'Your tracker', state.outer, 'm'),
  ];
  for (const e of results) {
    rows.push(
      row('output', 'magnetic field', e.name, num(e.field), 'T'),
      row('output', 'measured span (outer less inner radius)', e.name, num(e.span), 'm'),
      row('output', 'points on the track', e.name, e.points.length, ''),
      row('output', 'radius of curvature', e.name, num(e.rho), 'm'),
      row('output', 'bow over the measured span', e.name, num(e.bow), 'm'),
      row('output', 'estimated momentum resolution, hit resolution only', e.name, num(e.fraction == null ? null : 100 * e.fraction), '%'),
      row('output', 'momentum at which the estimated error reaches 100%', e.name, num(e.ptLimit), 'GeV/c'),
    );
  }
  for (const { name, detector, node } of sourcedValues(data)) {
    for (const id of node.sources) {
      rows.push(row('published', name, detector, node.value ?? '', node.unit ?? '',
        [id, referenceText(sources.byId?.[id]), node.quote, node.locator]));
    }
  }
  return rows;
}

/** The ids of the sources the file stands on, each once. */
export const sourceIds = (data) => [...new Set(sourcedValues(data).flatMap((v) => v.node.sources))];
