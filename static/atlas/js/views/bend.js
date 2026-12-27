// bend.js — /atlas/view/bend: send one made-up particle through the trackers of CMS, ATLAS and
// ALICE and see how far its path bows from a straight line, and how well that bow can be measured.
// The arithmetic is bend-model.js's; every field, radius, resolution and published figure is in
// models/bend.json (A43). SVG and HTML only.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import {
  CSV_HEADER, FIELD_MAX, OUTER_MAX, OUTER_MIN, PT_MAX, PT_MIN, csvRows, enlargement, estimates,
  isPublishedCase, lengthText, pathPoint, percentText, publishedAt, referenceText, sourceIds, stateOf, three, tidy, trackerOf,
} from './bend-model.js';

const CSS_HREF = '/atlas/bend.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const W = 320; const H = 232; const CX = 160; const CY = 196; const REACH = 148;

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

// The momentum slider is logarithmic: 0.2 to 1000 GeV/c in 1000 steps.
const toStep = (pt) => Math.round((1000 * Math.log(pt / PT_MIN)) / Math.log(PT_MAX / PT_MIN));
const fromStep = (n) => Number((PT_MIN * (PT_MAX / PT_MIN) ** (n / 1000)).toPrecision(2));

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail('There is no such page. \u201cBend a track\u201d is at /atlas/view/bend.');
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getBend(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const k = data.formulas.curvature.value;
  const trackers = data.detectors.map(trackerOf);
  const recordOf = (id) => data.detectors.find((d) => d.id === id);
  let view = ctx.bend ?? null;
  let address = JSON.stringify(view);
  let now = stateOf(view, trackers);
  let results = [];
  let factor = 1;
  let timer = 0;
  let destroyed = false;

  host.setTitle('Bend a track');
  host.setSubtitle(h('span', { class: 'bt-badge', id: 'bt-badge' },
    'A made-up particle. Paths are simplified: a uniform field, no scattering, no energy loss.'));

  // ------------------------------------------------------------------ controls
  const range = (id, min, max, step) => h('input', { type: 'range', id, min, max, step });
  const field = (label, input, out) => h('label', { class: 'bt-control' }, [h('span', { class: 'bt-label' }, label), input, out]);
  const ptRange = range('bt-pt', 0, 1000, 1);
  const ptBox = h('input', { type: 'number', id: 'bt-pt-box', min: PT_MIN, max: PT_MAX, step: 'any', inputmode: 'decimal', 'aria-label': 'Transverse momentum in GeV/c, typed' });
  const charge = h('select', { id: 'bt-charge' }, [h('option', { value: '1' }, 'positive (+e)'), h('option', { value: '-1' }, 'negative (\u2212e)')]);
  const preset = h('select', { id: 'bt-det' }, trackers.map((t) => h('option', { value: t.id }, t.name)));
  const bRange = range('bt-field', 0, FIELD_MAX, 0.1);
  const rRange = range('bt-outer', OUTER_MIN, OUTER_MAX, 0.01);
  const ptOut = h('output', { class: 'bt-num', for: 'bt-pt' });
  const bOut = h('output', { class: 'bt-num', for: 'bt-field' });
  const rOut = h('output', { class: 'bt-num', for: 'bt-outer' });
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn bt-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };
  const reset = button('bt-reset', 'Published case', () => { change({ pt: null, q: null, det: null, b: null, r: null }, true); });

  ptRange.addEventListener('input', () => change({ pt: fromStep(Number(ptRange.value)) }));
  ptBox.addEventListener('change', () => change({ pt: ptBox.value === '' ? null : Number(ptBox.value) }, true));
  charge.addEventListener('change', () => change({ q: Number(charge.value) }, true));
  preset.addEventListener('change', () => change({ det: preset.value, b: null, r: null }, true));
  bRange.addEventListener('input', () => change({ b: Number(bRange.value) }));
  rRange.addEventListener('input', () => change({ r: Number(rRange.value) }));

  const controls = h('div', { class: 'bt-controls' }, [
    h('fieldset', {}, [h('legend', {}, 'The particle (the same one everywhere)'),
      h('div', { class: 'bt-row' }, [field('Momentum across the field, pT', ptRange, ptOut), ptBox,
        h('label', { class: 'bt-inline' }, [h('span', {}, 'Charge'), charge])])]),
    h('fieldset', {}, [h('legend', {}, 'Your tracker (the fourth panel)'),
      h('div', { class: 'bt-row' }, [h('label', { class: 'bt-inline' }, [h('span', {}, 'Layout of'), preset]),
        field('Magnetic field B', bRange, bOut), field('Outer radius', rRange, rOut)])]),
    h('div', { class: 'bt-row' }, [reset]),
  ]);

  // ------------------------------------------------------------------ the panels
  const panels = [...trackers.map((t) => t.id), 'yours'].map((id) => {
    const title = s('title', { id: `bt-t-${id}` });
    const desc = s('desc', { id: `bt-d-${id}` });
    const svg = s('svg', {
      class: 'bt-svg', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-labelledby': `bt-t-${id} bt-d-${id}`, 'data-export-figure': '', 'data-tracker': id,
    });
    const words = h('div', { class: 'bt-words' });
    return { id, svg, title, desc, words, figure: h('figure', { class: 'bt-panel', 'data-panel': id }, [svg, words]) };
  });

  const half = (r, cls) => s('path', { class: cls, d: `M ${CX - r} ${CY} A ${r} ${r} 0 0 1 ${CX + r} ${CY}` });

  function drawPanel(panel, e, largest) {
    const scale = REACH / largest; // pixels per metre, the same in all four panels
    const px = ([x, y]) => [CX + x * scale, CY - y * scale];
    const d = (points) => points.map((p, i) => `${i ? 'L' : 'M'} ${px(p).map((v) => v.toFixed(2)).join(' ')}`).join(' ');
    const yours = e.id === 'yours';
    const q = now.charge;
    const parts = [panel.title, panel.desc,
      half(e.outer * scale, 'bt-edge'), half(e.inner * scale, 'bt-edge bt-inner'),
      s('text', { class: 'bt-head', x: 8, y: 18 }, `${e.name}: ${three(e.field)} T, to ${three(e.outer)} m`),
      s('circle', { class: 'bt-beam', cx: CX, cy: CY, r: 3 })];
    let note;
    if (e.curlsUp) {
      // Drawn as it is: a circle that turns back before the outer radius.
      // (only the outward half is drawn; the other half brings it back to the beam line)
      const r = Math.max(1, e.rho * scale);
      parts.push(s('path', { class: 'bt-path', d: `M ${CX} ${CY} A ${r} ${r} 0 0 ${q > 0 ? 1 : 0} ${CX + 2 * q * r} ${CY}` }));
      note = 'Curls up: never reaches the outside';
    } else {
      const a = pathPoint(e.rho, e.inner, q);
      const b = pathPoint(e.rho, e.outer, q);
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
      // Only the distance from the straight line is enlarged.
      const grown = (r) => {
        const p = pathPoint(e.rho, r, q);
        const off = (p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1];
        return [p[0] + (factor - 1) * off * n[0], p[1] + (factor - 1) * off * n[1]];
      };
      const radii = Array.from({ length: 49 }, (_, i) => e.inner + ((e.outer - e.inner) * i) / 48);
      parts.push(
        s('path', { class: 'bt-straight', d: d([a, b]) }),
        s('path', { class: 'bt-path bt-before', d: d([[0, 0], a]) }),
        s('path', { class: 'bt-path', d: d(radii.map(grown)) }),
        ...e.points.map((p) => {
          const [x, y] = px(grown(p.r));
          return s('circle', { class: 'bt-hit', cx: x.toFixed(2), cy: y.toFixed(2), r: e.points.length > 60 ? 1 : 2 });
        }),
        s('path', { class: 'bt-bow', d: d([[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], grown((e.inner + e.outer) / 2)]) }),
      );
      note = e.field === 0 ? 'No field: a straight line, no momentum'
        : `Bow ${lengthText(e.bow)}${factor > 1 ? `, drawn \u00d7${factor.toLocaleString('en-US')}` : ', drawn to scale'}`;
    }
    parts.push(s('text', { class: 'bt-note', x: 8, y: H - 14 }, note));
    panel.title.textContent = `${e.name}${yours ? ` (layout of ${e.base})` : ''}: the path of a particle of ${three(now.pt)} GeV/c`;
    panel.desc.textContent = e.curlsUp
      ? `In ${three(e.field)} T the particle turns in a circle of radius ${lengthText(e.rho)} and never reaches ${three(e.outer)} m.`
      : e.field === 0 ? 'With no field the path is straight.'
        : `The path bows ${lengthText(e.bow)} from a straight line over ${lengthText(e.span)}, turning to the ${q > 0 ? 'right' : 'left'}${factor > 1 ? `; the drawing shows it ${factor} times larger` : ''}.`;
    panel.svg.replaceChildren(...parts);
    panel.svg.dataset.factor = String(e.curlsUp ? 1 : factor);
  }

  const publishedWords = (id) => publishedAt(recordOf(id), now.pt).map((p) => {
    const value = p.percent === undefined ? `${p.low}\u2013${p.high}%` : `${Number(p.percent.toPrecision(2))}%`;
    const at = p.row.kind === 'design' ? `at ${three(now.pt)} GeV/c` : `at ${p.from < p.pt ? `${three(p.from)}\u2013` : ''}${three(p.pt)} GeV/c`;
    return { ...p, text: `${value} ${at}`, words: p.row.words, source: (p.row.value || p.row.low || p.row.a).sources[0], locator: (p.row.value || p.row.low || p.row.a).locator };
  });

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };

  function fill(panel, e) {
    const rows = [
      ['Radius of curvature', e.field === 0 ? 'none (straight)' : lengthText(e.rho)],
      [`Bow over ${lengthText(e.span)} of tracker`, e.curlsUp ? 'not defined: curls up' : lengthText(e.bow)],
      ['Error on pT from hit resolution (estimate)', e.fraction == null ? 'no estimate' : percentText(e.fraction)],
    ];
    const bits = [h('dl', {}, rows.map(([dt, dd], i) => h('div', {}, [h('dt', {}, dt), h('dd', { class: 'bt-num', 'data-value': ['rho', 'bow', 'resolution'][i] }, dd)])))];
    if (e.strong) bits.push(h('p', { class: 'bt-warn' }, 'The path turns strongly: the bow formula and the error estimate are rough here.'));
    if (e.curlsUp) bits.push(h('p', { class: 'bt-warn' }, `Its circle is ${lengthText(2 * e.rho)} across, less than the tracker\u2019s radius.`));
    if (e.id !== 'yours') {
      bits.push(h('ul', { class: 'bt-published' }, publishedWords(e.id).map((p) => h('li', { 'data-published': p.id, 'data-here': p.here ? 'yes' : 'no' }, [
        p.row.kind === 'design' ? 'Worked out from the published formula: ' : 'Published: ', h('strong', {}, p.text), '. ', link(p.source, p.words), p.here ? '' : ' (another momentum)',
      ]))));
    }
    panel.words.replaceChildren(...bits);
  }

  // ------------------------------------------------------------------ the table and the reading
  const verdict = h('p', { class: 'bt-verdict', id: 'bt-verdict' });
  const low = data.formulas.low_momentum;
  const lowNote = h('p', { class: 'bt-warn', id: 'bt-low' }, [
    `Up to about ${low.display} the real error is much larger than this estimate, because scattering in the material, left out here, takes over (`,
    link(low.sources[0], 'CMS tracking paper'), ').']);
  const tbody = h('tbody', {});
  const HEADS = ['Tracker', 'Field', 'Outer radius', 'Points', 'Radius of curvature', 'Bow', 'Error on pT (estimate)', 'Error reaches 100% at'];
  const table = h('div', { class: 'bt-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'bt-table-caption' }, h('table', { class: 'bt-table', id: 'bt-table' }, [
    h('caption', { id: 'bt-table-caption' }, 'The four drawings as numbers'),
    h('thead', {}, h('tr', {}, HEADS.map((words) => h('th', { scope: 'col' }, words)))),
    tbody,
  ]));

  function draw() {
    results = estimates(now, trackers, k);
    const largest = Math.max(...results.map((e) => e.outer));
    factor = enlargement(results.map((e) => e.bow), largest);
    results.forEach((e, i) => { drawPanel(panels[i], e, largest); fill(panels[i], e); });
    tbody.replaceChildren(...results.map((e) => h('tr', { 'data-row': e.id }, [
      h('th', { scope: 'row' }, e.name),
      ...[`${three(e.field)} T`, `${three(e.outer)} m`, e.points.length, e.field === 0 ? 'straight' : lengthText(e.rho),
        e.curlsUp ? 'curls up' : lengthText(e.bow), e.fraction == null ? 'none' : percentText(e.fraction),
        e.field === 0 ? 'no field' : `${three(e.ptLimit)} GeV/c`].map((v, c) => h('td', { 'data-label': HEADS[c + 1] }, String(v))),
    ])));
    const cms = results.find((e) => e.id === 'cms');
    const design = publishedWords('cms').find((p) => p.id === 'design');
    const later = publishedWords('cms').find((p) => p.id === 'tracking');
    if (isPublishedCase(now, trackers) && design && later) {
      const inside = 100 * cms.fraction >= design.low && 100 * cms.fraction <= design.high;
      verdict.replaceChildren('Published case: a 100 GeV/c track in CMS. This page estimates ', h('strong', {}, percentText(cms.fraction)),
        `; the CMS design paper gives around ${design.low}\u2013${design.high}% (`, link(design.source, design.locator), `). ${inside ? 'The estimate lies inside it.' : 'The estimate lies outside it.'} It counts hit resolution alone, so it is a best case: the later CMS tracking paper, also from simulation, gives `,
        h('strong', {}, `${later.percent}%`), ' (', link(later.source, '|\u03b7| < 1.4'), ').');
    } else verdict.replaceChildren('You have left the published case. The \u201cPublished case\u201d button brings it back.');
    verdict.dataset.published = isPublishedCase(now, trackers) ? 'yes' : 'no';
    lowNote.hidden = now.pt > low.value;

    ptRange.value = String(toStep(now.pt));
    ptRange.setAttribute('aria-valuetext', `${three(now.pt)} GeV per c`);
    // Also while the box has the focus: Enter on a value out of range must show the one that is used.
    if (ptBox.value !== String(now.pt)) ptBox.value = String(now.pt);
    ptOut.textContent = `${three(now.pt)} GeV/c`;
    charge.value = String(now.charge);
    preset.value = now.det;
    bRange.value = String(now.field);
    bRange.setAttribute('aria-valuetext', `${three(now.field)} tesla`);
    bOut.textContent = `${three(now.field)} T`;
    rRange.value = String(now.outer);
    rRange.setAttribute('aria-valuetext', `${three(now.outer)} metres`);
    rOut.textContent = `${three(now.outer)} m`;
    host.exportChanged();
  }

  let spoken = 0;
  function change(patch, atOnce = false) {
    view = tidy({ ...(view || {}), ...patch });
    now = stateOf(view, trackers);
    draw();
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => {
      const yours = results[results.length - 1];
      host.announce(`${three(now.pt)} GeV/c. Your tracker: ${yours.curlsUp ? 'the particle curls up' : `bow ${lengthText(yours.bow)}, momentum ${yours.fraction == null ? 'not measured' : `known to ${percentText(yours.fraction)}`}`}.`);
    }, atOnce ? 0 : 600);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      const said = Object.fromEntries(Object.entries(view).filter(([, v]) => v != null));
      const bend = Object.keys(said).length ? said : null;
      address = JSON.stringify(bend);
      state.patchQuietly({ bend });
    }, 250);
  }

  // ------------------------------------------------------------------ taking the numbers away
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const citationList = () => [
    `HEP Atlas, \u201cBend a track\u201d, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...sourceIds(data).map((id, i) => `[${i + 1}] ${referenceText(sources.byId?.[id]) || id}`),
  ].join('\n');
  const bibtex = () => `${sourceIds(data).map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    if (made.ok) return made.text.trim();
    // A review with neither a DOI nor an arXiv number on file: cited by its address.
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},\n  year = {${String(src.date).slice(0, 4)}},\n  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const csv = () => buildCsv({
    preamble: ['HEP Atlas: Bend a track', `Link: ${where()}`, `Data version: ${data.version}`, `Accessed: ${accessDate()}`,
      'Outputs are this page\u2019s estimates (uniform field, hit resolution only). Published rows carry the paper\u2019s own words.'],
    header: CSV_HEADER,
    rows: csvRows(now, results, data, sources),
  });
  const actions = h('div', { class: 'bt-row bt-actions' }, [
    button('bt-csv', 'Download the numbers (CSV)', () => downloadFile('bend-a-track.csv', csv(), 'text/csv')),
    button('bt-cite', 'Download the sources (text)', () => downloadFile('bend-a-track-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('bt-bib', 'Download BibTeX', () => downloadFile('bend-a-track.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the method, and what is left out
  const method = h('section', { class: 'bt-method', 'aria-labelledby': 'bt-method-head' }, [
    h('h3', { id: 'bt-method-head' }, 'The method'),
    h('p', {}, ['A field bends a charge into a circle of radius \u03c1 = pT / (0.3 B) (pT in GeV/c, B in tesla, \u03c1 in metres), so over a length \u2113 the path bows by s \u2248 0.3 B \u2113\u00b2 / (8 pT): the higher the momentum, the smaller the bow. ',
      link(data.formulas.curvature.sources[0], 'PDG review, eqs. 35.57 and 35.66'), '.']),
    h('p', {}, ['The error on the momentum is how well a circle can be fitted to the measured points: \u03b4pT / pT = \u03c1 \u00d7 \u03b4(1/\u03c1), with \u03b4(1/\u03c1) from each point\u2019s radius and resolution (PDG eq. 35.69). It grows in proportion to pT and falls as B \u2113\u00b2 grows.']),
  ]);
  const why = h('section', { class: 'bt-why', 'aria-labelledby': 'bt-why-head' }, [
    h('h3', { id: 'bt-why-head' }, 'Why ALICE can use a weak field'),
    h('p', {}, 'ALICE has many points over a long radius, and it was built to follow particles of low momentum too, which a strong field would curl up before they could be measured. Try 0.2 GeV/c. Its paper says:'),
    ...(data.reasons || []).map((r) => h('blockquote', {}, [h('p', {}, `\u201c${r.quote}\u201d`), h('footer', {}, [link(r.sources[0], `${r.who} detector paper`), `, ${r.locator}`])])),
  ]);
  const omitted = h('section', { class: 'bt-left', 'aria-labelledby': 'bt-left-head' }, [
    h('h3', { id: 'bt-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      `Scattering in the material. The CMS tracking paper: \u201c${data.formulas.scattering.quote}\u201d.`,
      'Energy loss, and the photons an electron radiates.',
      'The field is taken as uniform and along the beam. Only the track across the beam (the barrel, at right angles) is treated.',
      'Perfect alignment, every layer hit, no confusion with other tracks, and no constraint from the collision point. So the estimate is usually smaller than what the experiments report.',
      'Points of a subsystem given only by its extent are spread evenly across it. Each silicon-strip point is given one resolution; ALICE\u2019s gas chamber is taken to improve evenly from its innermost to its outermost published value.',
      'Your tracker keeps the chosen layout and stretches its radii together; the hit resolutions do not change.',
      'The particle is made up, drawn crossing every layer. Its mass plays no part here.',
    ].map((words) => h('li', {}, words))),
  ]);

  const root = h('div', { class: 'bt-page' }, [
    h('p', { class: 'bt-intro' }, 'A magnet measures momentum by bending: the higher the momentum, the straighter the track. Change the momentum, then the field and the size of your own tracker.'),
    verdict,
    controls, lowNote,
    h('div', { class: 'bt-panels' }, panels.map((p) => p.figure)),
    actions, table, method, why, omitted,
    h('p', { class: 'bt-links' }, ['See the trackers: ', ...trackers.flatMap((t, i) => [i ? ', ' : '',
      h('a', { href: `/atlas/view/model/${t.id}` }, `${t.name} in 3D`)]), '. Or ', h('a', { href: '/atlas/view/fire' }, 'fire a particle'), ' or ', h('a', { href: '/atlas/view/design' }, 'design a detector'), '.']),
  ]);
  host.body.append(root);

  const sourced = (words, q) => h('li', {}, [`${words}: ${q.display}. `, h('q', {}, q.quote), ` (${q.locator}) `, link(q.sources[0], 'source')]);
  host.method.append(
    h('p', {}, 'The formulas, from the Particle Data Group:'),
    h('ul', {}, ['curvature', 'sagitta', 'resolution'].map((key) => h('li', {}, [h('q', {}, data.formulas[key].quote), ` (${data.formulas[key].locator}) `, link(data.formulas[key].sources[0], 'PDG 2026')]))),
    h('p', {}, 'Every input, as published:'),
    ...data.detectors.map((det) => h('div', {}, [h('h4', {}, det.name), h('ul', {}, [
      sourced('Field', det.field),
      ...det.groups.flatMap((g) => [
        ...(g.radii || g.span).map((q, i) => sourced(`${g.name}, ${g.radii ? `layer ${i + 1}` : ['from', 'to'][i]}`, q)),
        ...(g.sigma || []).map((run) => sourced(`${g.name}, resolution of ${run.n} layers`, run.value)),
        ...(g.ramp ? [sourced(`${g.name}, resolution innermost`, g.ramp.inner), sourced(`${g.name}, resolution outermost`, g.ramp.outer)] : []),
        ...(g.count_source ? [sourced(`${g.name}, points`, g.count_source)] : []),
      ]),
      ...det.published.flatMap((row) => ['low', 'high', 'value', 'a', 'b'].filter((key) => row[key]).map((key) => sourced(`Published resolution (${row.words})`, row[key]))),
    ])])),
  );

  // Links inside the Atlas stay in the page.
  root.addEventListener('click', (event) => {
    const a = event.target.closest?.('a[href^="/atlas/view/"]');
    if (!a || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    ctx.navigate(state.patchFromLink(a.getAttribute('href')));
  });

  host.setExporter(() => ({
    figures: panels.map((p) => p.svg),
    layout: 'row',
    notes: [
      `A made-up particle of ${three(now.pt)} GeV/c in a uniform field; no scattering or energy loss.${factor > 1 ? ` Bows drawn ${factor} times larger.` : ''}`,
      `Fields, radii and resolutions from the CMS, ATLAS and ALICE papers.`,
    ],
  }));

  draw();

  return {
    update(next) {
      const said = JSON.stringify(next.bend ?? null);
      if (said === address) return; // only the year moved
      address = said;
      view = next.bend ?? null;
      now = stateOf(view, trackers);
      draw();
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(timer);
      window.clearTimeout(spoken);
    },
  };
}
