// time-of-flight.js — /atlas/view/time-of-flight: time a particle of known momentum to a timing
// layer and see whether a kaon can be told from a pion (or a proton). The arithmetic is
// time-of-flight-model.js's; every mass, lifetime, path, resolution and published limit is in
// models/time-of-flight.json (A66). SVG and HTML only.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import {
  CONTROLS, LEAST_SHARE, PAIRS, PRESETS, defaultInputs, downloadRows, guideBelow, minimumPt, normaliseInputs,
  peaks, presetInputs, publishedFor, reachMomentum, results, tidy,
} from './time-of-flight-model.js';

const CSS_HREF = '/atlas/time-of-flight.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const W = 400; const H = 250; const LEFT = 14; const RIGHT = 386; const BASE = 196; const TOP = 56;
const BADGE = 'Ideal bell curves of equal size on a straight path from the collision point: not data.';

function element(ns, tag, attrs, children) {
  const el = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined && value !== false) el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) if (child != null && child !== false) el.append(child);
  return el;
}
const h = (tag, attrs = {}, children = []) => element(null, tag, attrs, children);
const s = (tag, attrs = {}, children = []) => element(SVG_NS, tag, attrs, children);

function styles() {
  if (document.querySelector(`link[href="${CSS_HREF}"]`)) return Promise.resolve();
  return new Promise((resolve) => {
    const link = h('link', { rel: 'stylesheet', href: CSS_HREF });
    link.onload = () => resolve();
    link.onerror = () => { link.remove(); resolve(); };
    document.head.append(link);
  });
}

// ------------------------------------------------------------------ numbers as words
/** Three figures, with thousands separated and no exponent. */
const num = (v, figures = 3) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US')
  : String(Number(v.toPrecision(figures))));
/** The separation; one that does not reach the threshold is never rounded up to it. */
function sigmaText(r) {
  if (r.sigmas >= 100) return num(r.sigmas);
  if (r.sigmas >= 10) return r.sigmas.toFixed(1);
  const text = r.sigmas.toFixed(2);
  return !r.identified && text === '3.00' ? '2.99' : text;
}
const shareText = (m) => (m < LEAST_SHARE ? 'less than 0.01%' : `${num(100 * m, 2)}%`);
const aliveText = (f) => (f > 0.9995 ? 'more than 99.9%' : f < 1e-3 ? 'less than 0.1%' : `${(100 * f).toFixed(1)}%`);

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail('There is no such page. \u201cKaon or pion?\u201d is at /atlas/view/time-of-flight.');
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getTimeOfFlight(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const fact = (key) => data.facts[key];
  let view = ctx.tof ?? null;
  let address = JSON.stringify(view);
  let now = normaliseInputs(data, view || {});
  let r = null;
  let timer = 0;
  let spoken = 0;
  let destroyed = false;

  host.setTitle('Kaon or pion? Time it');
  host.setSubtitle(h('span', { class: 'tf-badge', id: 'tf-badge' }, BADGE));

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };
  const cite = (key, words) => link(fact(key).sources[0], words || fact(key).locator);

  // ------------------------------------------------------------------ controls
  const button = (id, words, act, extra = {}) => {
    const el = h('button', { type: 'button', class: 'text-btn tf-btn', id, ...extra }, words);
    el.addEventListener('click', act);
    return el;
  };
  const sliders = ['momentum', 'path', 'resolution'].map((name) => {
    const c = CONTROLS[name];
    const range = h('input', { type: 'range', id: `tf-${name}`, min: c.min, max: c.max, step: c.step });
    const box = h('input', { type: 'number', id: `tf-${name}-box`, min: c.min, max: c.max, step: 'any', inputmode: 'decimal', 'aria-label': `${c.label} in ${c.unit}, typed` });
    range.addEventListener('input', () => change({ [name]: Number(range.value) }));
    box.addEventListener('change', () => change({ [name]: box.value === '' ? null : Number(box.value) }, true));
    const el = h('div', { class: 'tf-control' }, [h('label', { for: `tf-${name}` }, c.label), range,
      h('span', { class: 'tf-typed' }, [box, h('span', { class: 'tf-unit' }, c.unit)])]);
    return { name, unit: c.unit, range, box, el };
  });
  const pairWords = { pik: 'pion or kaon', kp: 'kaon or proton' };
  const pair = h('select', { id: 'tf-pair' }, Object.keys(PAIRS).map((id) => h('option', { value: id }, pairWords[id])));
  pair.addEventListener('change', () => change({ pair: pair.value }, true));
  const presetButtons = PRESETS.map((p) => button(`tf-preset-${p.id}`, p.label, () => {
    const { momentum, path, resolution } = presetInputs(data, p.id, now.pair);
    change({ momentum, path, resolution }, true);
  }, { 'aria-pressed': 'false', 'data-preset': p.id }));
  const reset = button('tf-reset', 'Published case', () => {
    change({ momentum: null, path: null, resolution: null, pair: null }, true);
  });
  const controls = h('fieldset', { class: 'tf-controls' }, [h('legend', {}, 'Your measurement'),
    h('div', { class: 'tf-row' }, [h('span', { class: 'tf-muted' }, 'Start from a real layer:'), ...presetButtons, reset]),
    h('div', { class: 'tf-sliders' }, [...sliders.map((x) => x.el),
      h('label', { class: 'tf-inline' }, [h('span', {}, 'Which two particles'), pair])]),
  ]);

  // ------------------------------------------------------------------ the answer, the drawing, the numbers
  const verdict = h('p', { class: 'tf-verdict', id: 'tf-verdict' });
  const published = h('p', { class: 'tf-published', id: 'tf-published' });
  const warn = h('div', { class: 'tf-warnings', id: 'tf-warnings' });
  const title = s('title', { id: 'tf-svg-title' });
  const desc = s('desc', { id: 'tf-svg-desc' });
  const svg = s('svg', { class: 'tf-svg', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-labelledby': 'tf-svg-title tf-svg-desc', 'data-export-figure': '' });
  const stats = h('dl', { class: 'tf-stats', id: 'tf-stats' });

  function drawPeaks() {
    const { centres, points } = peaks(data, now, 481);
    const [light, heavy] = r.species;
    const from = points[0].t;
    const to = points[points.length - 1].t;
    const x = (t) => LEFT + ((t - from) / (to - from)) * (RIGHT - LEFT);
    const top = 1 / (now.resolution * Math.sqrt(2 * Math.PI));
    const y = (v) => BASE - (v / top) * (BASE - TOP);
    const line = (which) => points.map((p, i) => `${i ? 'L' : 'M'} ${x(p.t).toFixed(2)} ${y(p[which]).toFixed(2)}`).join(' ');
    const area = (which) => `${line(which)} L ${x(to)} ${BASE} L ${x(from)} ${BASE} Z`;
    const [a, b] = centres.map(x);
    const mid = (a + b) / 2;
    // The names sit outside their own peaks, so that they never meet when the peaks do.
    const name = (at, words, side, cls) => {
      const inside = side < 0 ? at - LEFT < 60 : RIGHT - at < 60;
      return s('text', { class: `tf-name ${cls}`, x: at + (inside ? -side : side) * 5, y: TOP - 8, 'text-anchor': (side < 0) !== inside ? 'end' : 'start' }, words);
    };
    title.textContent = `Arrival times of a ${light} and a ${heavy} of ${num(now.momentum)} GeV/c`;
    desc.textContent = `Two bell curves of width ${num(now.resolution)} ps. The ${heavy} arrives ${num(r.gap)} ps after the ${light}: ${sigmaText(r)} standard deviations.`;
    svg.replaceChildren(title, desc,
      s('path', { class: 'tf-fill-light', d: area('light') }),
      s('path', { class: 'tf-fill-heavy', d: area('heavy') }),
      s('path', { class: 'tf-peak tf-light', d: line('light') }),
      s('path', { class: 'tf-peak tf-heavy', d: line('heavy') }),
      s('path', { class: 'tf-axis', d: `M ${LEFT} ${BASE} H ${RIGHT}` }),
      s('path', { class: 'tf-cut', d: `M ${mid} ${TOP} V ${BASE}` }),
      s('path', { class: 'tf-gap', d: `M ${a} 26 V 36 M ${a} 31 H ${b} M ${b} 26 V 36` }),
      s('text', { class: 'tf-gap-words', x: Math.min(W - 110, Math.max(110, mid)), y: 19, 'text-anchor': 'middle' }, `${num(r.gap)} ps = ${sigmaText(r)} \u00d7 resolution`),
      name(a, light, -1, 'tf-light'), name(b, heavy, 1, 'tf-heavy'),
      s('text', { class: 'tf-tick', x: Math.max(30, a), y: BASE + 18, 'text-anchor': 'middle' }, '0'),
      b - a > 40 ? s('text', { class: 'tf-tick', x: Math.min(W - 30, b), y: BASE + 18, 'text-anchor': 'middle' }, num(r.gap)) : null,
      s('text', { class: 'tf-axis-words', x: W / 2, y: H - 8, 'text-anchor': 'middle' }, `time after the ${light}, ps (dashed: half-way cut)`));
    svg.dataset.gap = String(r.gap);
  }

  function writeStats() {
    const [light, heavy] = r.species;
    const rows = [
      ['gap', `The ${heavy} is late by`, `${num(r.gap)} ps`],
      ['sigmas', 'Separation', `${sigmaText(r)} standard deviations`],
      ['mistaken', 'Taken for the other kind', `${shareText(r.mistaken)} (equal numbers, cut half-way)`],
      ['reach', 'This layer separates them up to', `${num(r.reach)} GeV/c`],
      ['needed-resolution', `Resolution for ${fact('identified_sigma').value} standard deviations here`, `${num(r.neededResolution)} ps`],
      ['needed-path', `Flight path for ${fact('identified_sigma').value} standard deviations here`, `${num(r.neededPath)} m`],
    ];
    stats.replaceChildren(...rows.map(([id, dt, dd]) => h('div', {}, [h('dt', {}, dt), h('dd', { class: 'tf-num', 'data-value': id }, dd)])));
  }

  function writeVerdict() {
    const [light, heavy] = r.species;
    const threshold = fact('identified_sigma').value;
    const curls = r.reachesLayer === false;
    let words;
    if (curls) words = 'Never arrives: the track curls up before the layer.';
    else if (r.identified) words = `Identified: ${sigmaText(r)} standard deviations, at least the ${threshold} this page asks for.`;
    else if (r.sigmas >= threshold - 0.5) words = `Not quite: ${sigmaText(r)} standard deviations, just short of ${threshold}.`;
    else words = `Not identified: ${sigmaText(r)} standard deviations; this page asks for ${threshold}.`;
    verdict.replaceChildren(h('strong', {}, words), ` A ${light} and a ${heavy} of ${num(now.momentum)} GeV/c over ${num(now.path)}\u00a0m, timed to ${num(now.resolution)}\u00a0ps.`);
    verdict.dataset.state = curls ? 'curls' : r.identified ? 'identified' : 'not';

    const matches = publishedFor(data, now);
    published.replaceChildren(...(matches.length ? matches.map((p) => {
      const star = p.id === 'star';
      const who = star && now.pair === 'kp' ? 'pions and kaons together from protons' : `${PAIRS[now.pair][0]}s from ${PAIRS[now.pair][1]}s`;
      const ours = reachMomentum(data, presetInputs(data, p.id, now.pair));
      return h('span', { 'data-published': p.id }, [`Published: ${p.label} separates ${who} up to `,
        h('strong', {}, `${fact(p.fact).display.replace(' (pT)', '')}${star ? ' in transverse momentum' : ''}`),
        ' (', cite(p.fact), `). This page\u2019s straight path reaches ${num(ours)} GeV/c. `]);
    }) : ['This path and resolution are not one of the three real layers, so no published limit to set beside them.']));
    published.dataset.matches = matches.map((p) => p.id).join(' ');

    const notes = [];
    if (curls) notes.push(`A track at right angles to the beam with less than ${num(minimumPt(data, now.path), 2)} GeV/c curls up in ALICE\u2019s ${fact('alice_field').display} field and never reaches ${num(now.path)} m. The times below are what a straight path would give. ALICE prints ${fact('alice_curl_pt').display}.`);
    else if (now.momentum < guideBelow(data)) notes.push(`Below about ${num(guideBelow(data), 2)} GeV/c the times are only a guide: a real track curls (a longer path), and slow particles lose speed or stop on the way.`);
    if (r.mistaken < LEAST_SHARE) notes.push('So far apart, the bell curve no longer decides what is mistaken: rare long tails and wrong matches of track and hit do.');
    warn.replaceChildren(...notes.map((words2) => h('p', { class: 'tf-warn' }, words2)));
  }

  // ------------------------------------------------------------------ the tables (the text alternative)
  const particles = h('tbody', {});
  const wrap = (id, caption, heads, body) => h('div', { class: 'tf-scroll' }, h('table', { class: 'tf-table', id }, [
    h('caption', {}, caption),
    h('thead', {}, h('tr', {}, heads.map((words) => h('th', { scope: 'col' }, words)))),
    body,
  ]));
  const PARTICLE_HEADS = ['Particle', 'Mass', 'Flight time', 'Not decayed on the way'];
  const particleTable = wrap('tf-particles', 'The drawing as numbers', PARTICLE_HEADS, particles);
  const LAYER_HEADS = ['Layer', 'Path', 'Resolution', 'Pair', 'Published limit', 'This page: reach', 'This page: at the limit'];
  const layerRows = PRESETS.flatMap((p) => Object.keys(PAIRS).map((id) => {
    const inputs = presetInputs(data, p.id, id);
    const at = results(data, inputs);
    const key = p.reach[id];
    const cells = [fact(p.path).display, fact(p.resolution).display,
      p.id === 'star' && id === 'kp' ? '(pion + kaon) or proton' : pairWords[id],
      h('span', {}, [`${fact(key).display} `, cite(key, 'source')]),
      `${num(at.reach)} GeV/c`, `${sigmaText(at)} standard deviations`];
    return h('tr', { 'data-layer': `${p.id} ${id}` }, [h('th', { scope: 'row' }, p.label),
      ...cells.map((v, i) => h('td', { 'data-label': LAYER_HEADS[i + 1] }, v))]);
  }));
  const layerTable = wrap('tf-layers', 'Three real timing layers, and how close this simple page comes to their published limits', LAYER_HEADS, h('tbody', {}, layerRows));

  function writeParticles() {
    particles.replaceChildren(...r.species.map((sp, i) => h('tr', { 'data-species': sp }, [
      h('th', { scope: 'row' }, sp),
      ...[fact(`mass_${sp}`).display, `${r.times[i].toFixed(1)} ps`, sp === 'proton' ? 'does not decay' : aliveText(r.survival[i])]
        .map((v, c) => h('td', { 'data-label': PARTICLE_HEADS[c + 1] }, v)),
    ])));
  }

  function draw() {
    r = results(data, now);
    writeVerdict();
    drawPeaks();
    writeStats();
    writeParticles();
    for (const x of sliders) {
      x.range.value = String(now[x.name]);
      x.range.setAttribute('aria-valuetext', `${num(now[x.name])} ${x.unit}`);
      if (document.activeElement !== x.box) x.box.value = String(Math.round(now[x.name] * 1000) / 1000);
    }
    pair.value = now.pair;
    for (const b of presetButtons) {
      const p = presetInputs(data, b.dataset.preset, now.pair);
      b.setAttribute('aria-pressed', String(p.path === now.path && p.resolution === now.resolution));
    }
    host.exportChanged();
  }

  function change(patch, atOnce = false) {
    view = tidy(data, { ...(view || {}), ...patch });
    now = normaliseInputs(data, view || {});
    draw();
    // A box left holding the focus still shows what was kept.
    if (atOnce) for (const x of sliders) x.box.value = String(now[x.name]);
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => host.announce(`${verdict.querySelector('strong').textContent} Gap ${num(r.gap)} picoseconds.`), atOnce ? 0 : 600);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      address = JSON.stringify(view);
      state.patchQuietly({ tof: view });
    }, 250);
  }

  // ------------------------------------------------------------------ taking the numbers away
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const ids = [...new Set(Object.values(data.facts).flatMap((f) => f.sources))].sort();
  const citationList = () => [
    `HEP Atlas, \u201cKaon or pion? Time it\u201d, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...ids.map((id, i) => `[${i + 1}] ${data.references[id]} ${sources.byId?.[id]?.url || ''}`.trim()),
  ].join('\n');
  const bibtex = () => `${ids.map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    if (made.ok) return made.text.trim();
    // A listing with neither a DOI nor an arXiv number on file: cited by its address.
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},\n${src.date ? `  year = {${String(src.date).slice(0, 4)}},\n` : ''}  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const CSV_HEADER = ['kind', 'name', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator', 'note'];
  const csv = () => buildCsv({
    preamble: ['HEP Atlas: Kaon or pion? Time it', `Link: ${where()}`, `Data version: ${data.version}`, `Accessed: ${accessDate()}`,
      `Outputs are this page\u2019s estimates. ${BADGE}`],
    header: CSV_HEADER,
    rows: downloadRows(data, now).map((row) => [row.kind, row.name, row.value, row.unit, row.source, row.paper, row.quote, row.locator, row.note]),
  });
  const actions = h('div', { class: 'tf-row tf-actions' }, [
    button('tf-csv', 'Download the numbers (CSV)', () => downloadFile('time-of-flight.csv', csv(), 'text/csv')),
    button('tf-cite', 'Download the sources (text)', () => downloadFile('time-of-flight-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('tf-bib', 'Download BibTeX', () => downloadFile('time-of-flight.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the method, and what is left out
  const section = (id, heading, children) => h('section', { class: id, 'aria-labelledby': `${id}-head` }, [h('h3', { id: `${id}-head` }, heading), ...children]);
  const method = section('tf-method', 'The method', [
    h('p', {}, 'A particle of momentum p and mass m moves at \u03b2 = p / \u221a(p\u00b2 + m\u00b2) of the speed of light, so over a path L it takes t = L / (\u03b2c). Two particles of the same momentum and different mass arrive apart; divide that gap by the clock\u2019s resolution to get the separation in standard deviations.'),
    h('p', {}, 'On the way a pion or kaon may decay: the share left is exp(\u2212L m / (p c \u03c4)), with mean life \u03c4. All of this is first-year relativity.'),
  ]);
  const pt = ['alice_three_sigma_pt_pik', 'alice_three_sigma_pt_kp'];
  const omitted = section('tf-left', 'What this leaves out', [h('ul', {}, [
    'The curl of the track in the magnetic field, and so its longer path.',
    'Tracks at an angle to the beam: at the same total momentum they fly further; at the same transverse momentum they carry more momentum.',
    'The event start time as its own term (it is inside the one resolution figure, and is worse when few tracks reach the layer). The resolution is taken as the same at every momentum.',
    'Long tails of the resolution, and wrong matches of track and hit.',
    'Unequal numbers: a rare kaon among many pions needs more than three standard deviations.',
    'Energy lost in the material, and the other methods an experiment adds to timing (energy loss, Cherenkov light).',
    'The papers do not say how many standard deviations stand behind their momentum limits; three is this page\u2019s choice, so it gets close to them, not onto them.',
  ].map((words) => h('li', {}, words))),
    h('p', { id: 'tf-disagrees' }, ['One published sentence this page does not reproduce. ALICE also writes of its Run 1 layer: ',
      h('q', {}, fact(pt[0]).quote), ' (', cite(pt[0]), '), in transverse momentum. This model gives about two standard deviations there, not three. ',
      fact(pt[0]).note.replace(/^Transverse momentum, \|\u03b7\| < 0\.5\. /, '')]),
  ]);

  const root = h('div', { class: 'tf-page' }, [
    h('p', { class: 'tf-intro' }, 'At the same momentum a kaon is slower than a pion. A timing layer a few metres out can tell them apart, until the particles are so fast that the difference is lost in the clock\u2019s blur. Change the momentum, the distance and the clock.'),
    verdict, published, warn, controls,
    h('div', { class: 'tf-main' }, [h('figure', { class: 'tf-figure' }, [svg]), stats]),
    particleTable, actions, layerTable, method, omitted,
    h('p', { class: 'tf-links' }, ['See this layer in the detector: ', h('a', { href: '/atlas/view/model/alice?ml=tof', 'data-layer': 'tof' }, 'ALICE\u2019s time-of-flight layer in 3D'), '.']),
  ]);
  host.body.append(root);

  host.method.append(
    h('p', {}, 'Every value used, as published:'),
    h('ul', {}, Object.entries(data.facts).map(([key, f]) => h('li', { 'data-fact': key }, [`${key.replaceAll('_', ' ')}: ${f.display}. `, h('q', {}, f.quote), ' (', cite(key), ') ', f.note]))),
  );

  // Links inside the Atlas stay in the page.
  root.addEventListener('click', (event) => {
    const a = event.target.closest?.('a[href^="/atlas/view/"]');
    if (!a || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    const patch = state.patchFromLink(a.getAttribute('href'));
    // The layer to pick out (`ml`): a link's model view is not carried by patchFromLink.
    if (a.dataset.layer) patch.modelView = { layer: a.dataset.layer, hidden: [], cut: null, walk: null, month: null };
    ctx.navigate(patch);
  });

  host.setExporter(() => ({
    figures: [svg],
    layout: 'row',
    notes: [
      `${BADGE} ${num(now.momentum)} GeV/c, ${num(now.path)} m, ${num(now.resolution)} ps: ${sigmaText(r)} standard deviations.`,
      'Masses and lifetimes from the Particle Data Group; layers from the ALICE and STAR papers.',
    ],
  }));

  draw();

  return {
    update(next) {
      const said = JSON.stringify(next.tof ?? null);
      if (said === address) return; // only the year moved
      address = said;
      view = next.tof ?? null;
      now = normaliseInputs(data, view || {});
      draw();
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(timer);
      window.clearTimeout(spoken);
    },
  };
}
