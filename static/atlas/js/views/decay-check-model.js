// decay-check-model.js — the physics of /atlas/view/decay-check: the conservation laws a decay
// must pass, the momentum of a two-body decay, and how far a particle flies. No DOM. Every number
// comes from models/decay-check.json (the data argument); nothing is typed in here.

import { buildCsv } from '../research/files.js';
import { bibtexEscape, bibtexKey, bibtexVerbatim } from '../research/bibtex.js';

export const MAX_DAUGHTERS = 4;
export const P_MIN = 0.001;       // GeV/c, the slider's ends (0 can be typed: at rest)
export const P_MAX = 10000;
export const LOG_D_MIN = -18;     // metres, the slider's ends
export const LOG_D_MAX = 13;

const ENERGY = { keV: 1e-3, MeV: 1, GeV: 1e3 };                  // to MeV
const MASS = { 'MeV/c^2': 1, 'GeV/c^2': 1e3 };                   // to MeV/c^2
const LENGTH = { cm: 0.01, m: 1 };
export const RULES = [
  { key: 'charge', label: 'Electric charge', of: (p) => p.charge },
  { key: 'baryon', label: 'Baryon number', of: (p) => p.baryon },
  { key: 'le', label: 'Electron lepton number', of: (p) => p.le, source: 'lepton' },
  { key: 'lmu', label: 'Muon lepton number', of: (p) => p.lmu, source: 'lepton' },
  { key: 'ltau', label: 'Tau lepton number', of: (p) => p.ltau, source: 'lepton' },
];

/** id -> particle, antiparticles included (opposite charge, baryon and lepton numbers, same mass and life). */
export function particles(data) {
  const out = new Map();
  for (const row of data.particles) {
    const base = {
      id: row.id, name: row.name, symbol: row.symbol, family: row.family, charge: row.charge, baryon: row.baryon,
      le: row.le, lmu: row.lmu, ltau: row.ltau, broad: Boolean(row.broad), conjugate: row.anti?.id ?? row.id,
      massFact: row.mass ?? null, mass: row.mass ? row.mass.value * MASS[row.mass.unit] : 0,
      lifeFact: row.lifetime ?? row.width ?? null, tau: row.lifetime?.value ?? null,
      width: row.width ? row.width.value * ENERGY[row.width.unit] : null,
    };
    out.set(row.id, base);
    if (row.anti) {
      const flip = (n) => (n ? -n : 0);
      out.set(row.anti.id, {
        ...base, ...row.anti, conjugate: row.id, charge: flip(row.charge), baryon: flip(row.baryon),
        le: flip(row.le), lmu: flip(row.lmu), ltau: flip(row.ltau),
      });
    }
  }
  return out;
}

export const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${-n}` : '0');

const RAISED = { '-': '\u207b', 0: '\u2070', 1: '\u00b9', 2: '\u00b2', 3: '\u00b3' };
const raise = (exp) => String(exp).replace(/./g, (c) => RAISED[c] || String.fromCharCode(0x2070 + Number(c)));
/** "10^-8" as the reader writes it. */
export const powers = (text) => text.replace(/10\^(-?\d+)/g, (_m, exp) => `10${raise(exp)}`);

/** Three significant figures without trailing zeros. */
export function sig(value, digits = 3) {
  if (value === 0) return '0';
  const size = Math.abs(value);
  if (size >= 1e5 || size < 1e-3) {
    const exp = Math.floor(Math.log10(size) + 1e-12);
    const lead = Number((value / 10 ** exp).toPrecision(digits));
    return `${Math.abs(lead) >= 10 ? Number((lead / 10).toPrecision(digits)) : lead} \u00d7 10${raise(exp)}`;
  }
  return String(Number(value.toPrecision(digits)));
}

export const massText = (mev) => (mev >= 1000 ? `${sig(mev / 1000, 5)} GeV/c\u00b2` : `${sig(mev, 5)} MeV/c\u00b2`);
export const energyText = (mev) => (Math.abs(mev) >= 1000 ? `${sig(mev / 1000, 4)} GeV` : `${sig(mev, 4)} MeV`);

/** A distance in the unit that keeps the number small. */
export function lengthText(m) {
  if (m === Infinity) return 'no limit';
  if (m === 0) return '0 m';
  const steps = [[1e-15, 'fm'], [1e-12, 'pm'], [1e-9, 'nm'], [1e-6, '\u00b5m'], [1e-3, 'mm'], [1e-2, 'cm'], [1, 'm'], [1e3, 'km']];
  let [size, unit] = steps[0];
  for (const [s, u] of steps) if (Math.abs(m) >= s * 0.9995) [size, unit] = [s, u];
  return `${sig(m / size)} ${unit}`;
}

/** Momentum (MeV/c) of each product of M -> m1 m2 in the parent's rest frame; null when it cannot go. */
export function twoBodyMomentum(M, m1, m2) {
  if (!(M > m1 + m2)) return null;
  return Math.sqrt((M * M - (m1 + m2) ** 2) * (M * M - (m1 - m2) ** 2)) / (2 * M);
}

/** Does parent -> daughters pass the laws checked here? `rows` one per law, in order. */
export function check(parts, parentId, daughterIds) {
  const parent = parts.get(parentId);
  const daughters = daughterIds.map((id) => parts.get(id));
  const rows = RULES.map((rule) => {
    const before = rule.of(parent);
    const after = daughters.reduce((sum, d) => sum + rule.of(d), 0);
    return {
      key: rule.key, label: rule.label, ok: before === after, source: rule.source || rule.key,
      before: signed(before), after: daughters.map((d) => signed(rule.of(d))).join(' ') + (daughters.length > 1 ? ` = ${signed(after)}` : ''),
    };
  });
  const sum = daughters.reduce((total, d) => total + d.mass, 0);
  const q = parent.mass - sum;
  const several = daughters.length >= 2;
  const ok = several && q > 0;
  rows.push({
    key: 'energy', label: 'Energy and momentum', ok, source: null,
    before: parent.mass ? massText(parent.mass) : '0 (massless)',
    after: sum ? massText(sum) : '0 (massless)',
  });
  const broken = rows.filter((r) => !r.ok).map((r) => r.key);
  const notes = [];
  if (!several) notes.push('One product alone cannot take both the energy and the momentum of the parent: a decay needs at least two.');
  else if (!parent.mass) notes.push('A massless particle has no rest frame and no mass to turn into products: this page counts every decay of one as forbidden. Neutrinos are taken as massless here.');
  else if (q <= 0) notes.push(`The products weigh ${q === 0 ? 'as much as' : `${energyText(-q)}/c\u00b2 more than`} the parent: at rest it has not the energy to make them, and no momentum changes that.`);
  if (q <= 0 && [parent, ...daughters].some((p) => p.broad)) {
    notes.push('W, Z and H live so briefly that their mass is not sharp. This check uses the listed (central) mass, so it misses decays through an \u201coff-shell\u201d boson lighter than that, such as H \u2192 Z Z*.');
  }
  return { rows, broken, allowed: broken.length === 0, q: several ? q : null, sum, notes, parent, daughters };
}

export const decayText = (parent, daughters) => `${parent.symbol} \u2192 ${daughters.map((d) => d.symbol).join(' ')}`;

/** The result as one sentence (also what a screen reader hears). */
export function verdict(result) {
  const reaction = decayText(result.parent, result.daughters);
  if (result.allowed) return `${reaction}: allowed by the laws checked here.`;
  const names = result.rows.filter((r) => !r.ok).map((r) => r.label.toLowerCase().replace('energy and momentum', 'energy and momentum conservation'));
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  return `${reaction}: forbidden. It breaks ${list}.`;
}

const key = (parent, daughters) => `${parent}>${[...daughters].sort().join(',')}`;

/** The row of `rows` (data.decays or data.searches) for this decay or for its charge conjugate. */
export function findListed(rows, parts, parentId, daughterIds) {
  const wanted = key(parentId, daughterIds);
  const flipped = key(parts.get(parentId).conjugate, daughterIds.map((id) => parts.get(id).conjugate));
  return rows.find((row) => key(row.parent, row.daughters) === wanted || key(row.parent, row.daughters) === flipped) || null;
}

/**
 * The Particle Data Group's line for a listed decay. Its branching fraction is printed in per cent, or
 * (H) as a plain fraction, and is repeated in the form printed (the exponent raised again). Its momentum is that of each product
 * for two bodies; for three or more it is the largest that any one product can have.
 */
export function listedText(listed, parentId) {
  const printed = listed.fraction.trim().replace(/\s+/g, ' ');
  const share = printed.includes('%')
    ? `${printed.replace(/[()]/g, '').replace(/%/, '').replace(/\s*±\s*/, ' ± ').trim()}% of the time`
    : `a fraction ${printed.replace(/\( /g, '(').replace(/\s*±\s*/, ' ± ').replace(/10\u2212(\d+)/, (_m, exp) => powers(`10^-${exp}`))} of all decays`;
  const p = `${listed.momentum.value} MeV/c`;
  const momentum = listed.daughters.length === 2 ? `with a momentum of ${p} for each product` : `with at most ${p} of momentum for any one product`;
  return `The Particle Data Group lists this decay (${share}${listed.parent === parentId ? '' : ', as its charge conjugate'}), ${momentum}.`;
}

/** Mean flight in the parent's own frame, c times its mean life, in metres; Infinity if it is not known to decay. */
export function cTau(particle, data) {
  if (particle.tau != null) return data.constants.c.value * particle.tau;
  if (particle.width != null) return (data.constants.hbar_c.value * 1e-15) / particle.width; // MeV fm / MeV -> m
  return Infinity;
}

/** How far `particle` of momentum p (GeV/c) flies on average. Null for a massless particle. */
export function flight(particle, p, data) {
  if (!particle.mass) return null;
  const ct = cTau(particle, data);
  const betaGamma = (p * 1000) / particle.mass;
  const gamma = Math.hypot(1, betaGamma);
  return {
    ctau: ct, betaGamma, gamma, beta: betaGamma / gamma, energy: (gamma * particle.mass) / 1000,
    stable: ct === Infinity, length: ct === Infinity ? Infinity : betaGamma * ct,
  };
}

/** The fraction still undecayed after d metres, e^(-d/L). */
export function surviving(d, length) {
  if (length === Infinity) return 1;
  if (!(length > 0)) return d > 0 ? 0 : 1;
  return Math.exp(-d / length);
}

export function fractionText(f) {
  if (f === 1) return '100%';
  if (f >= 0.9995) return 'more than 99.9%';
  if (f >= 0.001) return `${sig(100 * f)}%`;
  if (f > 1e-300) return `${sig(100 * f, 2)}%`;
  return 'essentially none';
}

/** The published case: the inputs the page opens with. */
export function publishedCase(data) {
  const { parent, daughters, momentum, flight: published } = data.published;
  return { parent, daughters: [...daughters], p: momentum.value / 1000, d: published.value * LENGTH[published.unit] };
}

/** The inputs an address asks for, over the published case; unknown ids fall back. */
export function inputs(data, parts, view) {
  const base = publishedCase(data);
  const parent = view?.parent && parts.has(view.parent) ? view.parent : base.parent;
  const named = view?.daughters?.filter((id) => parts.has(id));
  return {
    parent,
    daughters: named?.length ? named.slice(0, MAX_DAUGHTERS) : base.daughters,
    p: view?.p != null ? Math.min(P_MAX, view.p) : base.p,
    d: view?.d != null ? Math.min(10 ** LOG_D_MAX, Math.max(10 ** LOG_D_MIN, view.d)) : base.d,
  };
}

// ------------------------------------------------------------------ download

/** Every published value the page is using now: [quantity, printed value, node]. */
export function usedValues(data, parts, now) {
  const out = [];
  const seen = new Set();
  const add = (what, node) => {
    if (!node || seen.has(what)) return;
    seen.add(what);
    out.push({ what, node, display: powers(node.display ?? '') });
  };
  for (const id of [now.parent, ...now.daughters]) {
    const p = parts.get(id);
    const named = p.massFact ? data.particles.find((row) => row.id === id || row.anti?.id === id) : null;
    add(`mass of ${named && named.id !== id ? named.name : p.name}`, p.massFact);
  }
  const parent = parts.get(now.parent);
  add(`${parent.tau != null ? 'mean life' : 'full width'} of ${parent.name}`, parent.lifeFact);
  add('speed of light c', data.constants.c);
  if (parent.width != null) add('\u0127c', data.constants.hbar_c);
  const listed = findListed(data.decays, parts, now.parent, now.daughters);
  if (listed) add(`published ${listed.daughters.length === 2 ? 'momentum of each product' : 'largest momentum of any product'} (fraction of decays in the quote)`, listed.momentum);
  const searched = findListed(data.searches, parts, now.parent, now.daughters);
  if (searched) add('published upper limit on the branching fraction', searched.limit);
  const published = publishedCase(data);
  if (published.parent === now.parent) {
    add('published momentum of this parent (KLOE case)', data.published.momentum);
    add('published mean flight (KLOE case)', data.published.flight);
  }
  for (const mark of data.landmarks) add(`radius: ${mark.label}`, mark.radius);
  for (const [law, node] of Object.entries(data.rules)) add(`conservation law: ${law}`, node);
  add(`family of ${parent.name}`, data.families[parent.family]);
  return out;
}

const ref = (source) => source?.reference?.arxiv ? `arXiv:${source.reference.arxiv}` : source?.publisher || '';

export function csvText(data, parts, now, sources, { link, accessed }) {
  const parent = parts.get(now.parent);
  const result = check(parts, now.parent, now.daughters);
  const way = flight(parent, now.p, data);
  const input = (what, value, unit = '') => ['input', what, value, unit, '', '', '', ''];
  const output = (what, value, unit = '') => ['output', what, value, unit, '', '', '', ''];
  const rows = [
    input('parent', parent.name), input('products', now.daughters.map((id) => parts.get(id).name).join('; ')),
    input('momentum of the parent', now.p, 'GeV/c'), input('distance', now.d, 'm'),
    output('verdict', verdict(result)),
    ...result.rows.map((r) => output(r.label, `${r.ok ? 'kept' : 'broken'}; before ${r.before}; after ${r.after}`)),
  ];
  if (result.q != null && result.q > 0) rows.push(output('energy released Q', result.q, 'MeV'));
  if (result.allowed && result.daughters.length === 2) {
    rows.push(output('momentum of each product at rest', twoBodyMomentum(parent.mass, result.daughters[0].mass, result.daughters[1].mass), 'MeV/c'));
  }
  if (way) {
    rows.push(output('c tau', way.stable ? 'not known to decay' : way.ctau, way.stable ? '' : 'm'),
      output('beta gamma = p / (m c)', way.betaGamma), output('beta', way.beta), output('gamma', way.gamma),
      output('mean flight length', way.stable ? 'stable' : way.length, way.stable ? '' : 'm'),
      output('fraction still undecayed at the distance', surviving(now.d, way.length)));
  }
  for (const used of usedValues(data, parts, now)) {
    const source = sources.byId?.[used.node.sources[0]];
    rows.push(['published', used.what, used.node.value ?? '', used.node.unit ?? '', used.node.sources.join(' '), ref(source), used.node.quote, used.node.locator]);
  }
  return buildCsv({
    preamble: [`HEP Atlas decay checker: ${decayText(parent, result.daughters)}`, `Link: ${link}`,
      `Data version: ${data.version}`, `Accessed: ${accessed}`],
    header: ['kind', 'quantity', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator'],
    rows,
  });
}

/** The sources of the values in use, each once. */
export function usedSources(data, parts, now, sources) {
  const ids = [...new Set(usedValues(data, parts, now).flatMap((u) => u.node.sources))];
  return ids.map((id) => sources.byId?.[id]).filter(Boolean);
}

export function citationText(data, parts, now, sources, { link, accessed }) {
  const list = usedSources(data, parts, now, sources)
    .map((s) => `${s.title} (${s.reference?.arxiv ? `arXiv:${s.reference.arxiv}` : s.publisher})`).join('; ');
  return `HEP Atlas, \u201cCan this decay happen?\u201d, data version ${data.version}, ${link}, accessed ${accessed}. Values from: ${list}.`;
}

export function bibtexText(data, parts, now, sources) {
  return `${usedSources(data, parts, now, sources).map((s) => {
    const fields = [['title', `{${bibtexEscape(s.title)}}`], ['howpublished', bibtexEscape(s.publisher || '')],
      ['year', String(s.date || '').slice(0, 4)], ['url', bibtexVerbatim(s.url)]];
    if (s.reference?.arxiv) fields.push(['eprint', bibtexVerbatim(s.reference.arxiv)], ['archivePrefix', 'arXiv']);
    return `@misc{${bibtexKey(s.id)},\n${fields.filter(([, v]) => v).map(([n, v]) => `  ${n} = {${v}}`).join(',\n')}\n}`;
  }).join('\n\n')}\n`;
}
