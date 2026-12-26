// flavour-reach.js — /atlas/view/flavour-reach: what mass scale three muon searches reach, and
// which search reaches furthest, as the visitor changes the mix of two kinds of new physics
// (kappa) and how rare a rate each search can see. The physics is flavour-reach-model.js's; every
// constant, limit, design aim and published scale is in models/flavour-reach.json (A60).
// SVG and HTML only. Nothing moves on its own, so reduced motion needs no other path.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import {
  CHANNELS, CHANNEL_NAMES, DEFAULTS, EXPONENT_MAX, EXPONENT_MIN, KAPPA_MAX, KAPPA_MIN, LAGRANGIANS,
  crossings, curve, downloadRows, experiments, inputsOf, publishedCases, ranking, scaleTeV, searchOf,
} from './flavour-reach-model.js';

const CSS_HREF = '/atlas/flavour-reach.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
// One drawing per Lagrangian: scale (TeV, log) against kappa (log), the same axes in both.
const W = 380; const H = 270; const LEFT = 52; const RIGHT = 118; const TOP = 30; const BOTTOM = 40;
const Y_LO = 1;   // log10 of 10 TeV
const Y_HI = 5;   // log10 of 100,000 TeV
const X_LO = Math.log10(KAPPA_MIN);
const X_HI = Math.log10(KAPPA_MAX);
const PX = (kappa) => LEFT + ((Math.log10(kappa) - X_LO) / (X_HI - X_LO)) * (W - LEFT - RIGHT);
const PY = (tev) => TOP + ((Y_HI - Math.log10(tev)) / (Y_HI - Y_LO)) * (H - TOP - BOTTOM);
const KAPPA_STEPS = 100; // slider steps per factor of ten
const TITLES = { quarks: 'Contact with quarks', electrons: 'Contact with electrons' };
const SHORT = { eg: 'µ → eγ', eee: 'µ → eee', conv: 'µ → e conv.' };
const TAGS = {
  'meg-ii-2025': 'MEG II', 'sindrum-1988': 'SINDRUM', 'sindrum-ii-2006': 'SINDRUM II (Au)', 'meg-ii-design': 'MEG II aim',
  'mu3e-phase-1': 'Mu3e I', 'mu3e-final': 'Mu3e', 'comet-phase-1': 'COMET I', 'comet-phase-2': 'COMET II', mu2e: 'Mu2e',
};
const KINDS = { limit90: 'limit, 90% C.L.', design90: 'design aim, 90% C.L.', ses: 'design aim, single-event sensitivity' };
// What the thin lines are: a 90% C.L. rate and a single-event sensitivity are not the same thing.
const LINES = {
  limits: 'Thin solid lines: today’s limits, at 90% C.L.',
  aims: 'Thin lines are design aims: dashed at 90% C.L., dotted for the rate that would give one event.',
};
const PAPER_NAMES = { 'eg-small-kappa': 'small κ', 'conv-large-kappa': 'large κ, aluminium', 'eee-large-kappa': 'large κ' };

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

const SUPER = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
/** A branching ratio as words: 1.5×10⁻¹³. */
function rateText(br) {
  let exponent = Math.floor(Math.log10(br));
  let mantissa = br / 10 ** exponent;
  if (Number(mantissa.toPrecision(3)) >= 10) { mantissa /= 10; exponent += 1; }
  return `${Number(mantissa.toPrecision(3))}×10${[...String(exponent)].map((c) => SUPER[c]).join('')}`;
}
const tev = (value) => `${Math.round(value).toLocaleString('en-US')} TeV`;
const kappaText = (kappa) => String(Number(kappa.toPrecision(3)));
const percent = (difference) => `${difference >= 0 ? '+' : '−'}${Math.abs(100 * difference).toFixed(0)}%`;

/** The inputs the address holds (`fl1`..`fl4`, see state.js) as the model's inputs. */
function fromAddress(view) {
  const [eg, eee, conv] = String(view?.reach ?? '').split(',').map((x) => (x === '' ? undefined : Number(x)));
  return inputsOf({ kappa: view?.kappa ?? undefined, reach: { eg, eee, conv }, nucleus: view?.nucleus, show: view?.show });
}
/** Only what differs from the published case goes back to the address. */
function toAddress(inputs) {
  const out = {};
  if (inputs.kappa !== DEFAULTS.kappa) out.kappa = inputs.kappa;
  if (CHANNELS.some((c) => inputs.reach[c] !== DEFAULTS.reach[c])) out.reach = CHANNELS.map((c) => inputs.reach[c]).join(',');
  if (inputs.nucleus !== DEFAULTS.nucleus) out.nucleus = inputs.nucleus;
  if (inputs.show !== DEFAULTS.show) out.show = inputs.show;
  return Object.keys(out).length ? out : null;
}

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail('There is no such page. “Three muon searches, one new physics” is at /atlas/view/flavour-reach.');
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getFlavourReach(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  let now = fromAddress(ctx.flavour);
  let address = JSON.stringify(ctx.flavour ?? null);
  let timer = 0;
  let spoken = 0;
  let destroyed = false;

  host.setTitle('Three muon searches, one new physics');
  host.setSubtitle(h('span', { class: 'fl-badge', id: 'fl-badge' },
    'A simplified model: two kinds of new interaction at a time. “Scale” is a mass divided by a coupling, not a particle’s mass.'));

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };
  const nucleusName = (id) => data.nuclei.find((n) => n.id === id)?.name ?? id;

  // ------------------------------------------------------------------ controls
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn fl-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };
  const kappaRange = h('input', { type: 'range', id: 'fl-kappa', min: 0, max: (X_HI - X_LO) * KAPPA_STEPS, step: 1 });
  const kappaBox = h('input', { type: 'number', id: 'fl-kappa-box', min: KAPPA_MIN, max: KAPPA_MAX, step: 'any', inputmode: 'decimal', 'aria-label': 'Kappa, typed' });
  const reachRanges = {};
  const reachOuts = {};
  const reachFields = CHANNELS.map((c) => {
    reachRanges[c] = h('input', { type: 'range', id: `fl-${c}`, min: EXPONENT_MIN, max: EXPONENT_MAX, step: 0.1 });
    reachOuts[c] = h('output', { class: 'fl-num', for: `fl-${c}`, id: `fl-${c}-out` });
    reachRanges[c].addEventListener('input', () => change({ reach: { ...now.reach, [c]: Number(reachRanges[c].value) } }));
    return h('label', { class: 'fl-control' }, [h('span', { class: 'fl-label' }, c === 'conv' ? 'µ → e conversion' : CHANNEL_NAMES[c]), reachRanges[c], reachOuts[c]]);
  });
  const nucleus = h('select', { id: 'fl-nucleus' }, data.nuclei.map((n) => h('option', { value: n.id }, n.name)));
  const show = h('select', { id: 'fl-show' }, [['none', 'nothing else'], ['limits', 'today’s limits'], ['aims', 'design aims']]
    .map(([value, words]) => h('option', { value }, words)));
  kappaRange.addEventListener('input', () => change({ kappa: Number((10 ** (X_LO + Number(kappaRange.value) / KAPPA_STEPS)).toPrecision(3)) }));
  // A typed value is kept to three figures, as the slider's is (so the address can hold it), and the
  // box then says what is used: out of range is the nearest end, empty is the published case.
  kappaBox.addEventListener('change', () => {
    change({ kappa: kappaBox.value === '' ? undefined : Number(Number(kappaBox.value).toPrecision(3)) }, true);
    kappaBox.value = String(now.kappa);
  });
  nucleus.addEventListener('change', () => change({ nucleus: nucleus.value }, true));
  show.addEventListener('change', () => change({ show: show.value }, true));

  const kappaOut = h('output', { class: 'fl-num', for: 'fl-kappa' });
  const controls = h('div', { class: 'fl-controls' }, [
    h('fieldset', {}, [h('legend', {}, 'The new physics'),
      h('div', { class: 'fl-row' }, [h('label', { class: 'fl-control' }, [
        h('span', { class: 'fl-label' }, 'κ: small is a photon-like (dipole) interaction, large a four-particle contact'), kappaRange, kappaOut]), kappaBox])]),
    h('fieldset', {}, [h('legend', {}, 'The rarest rate each search can see (right is rarer)'),
      h('div', { class: 'fl-row' }, reachFields)]),
    h('div', { class: 'fl-row' }, [
      h('label', { class: 'fl-inline' }, [h('span', {}, 'Conversion target'), nucleus]),
      h('label', { class: 'fl-inline' }, [h('span', {}, 'Also draw'), show]),
      button('fl-reset', 'Published case', () => change(null, true)),
    ]),
  ]);

  // ------------------------------------------------------------------ the two drawings
  const panels = LAGRANGIANS.map(({ id, channels }) => {
    const title = s('title', { id: `fl-t-${id}` });
    const desc = s('desc', { id: `fl-d-${id}` });
    const svg = s('svg', {
      class: 'fl-svg', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-labelledby': `fl-t-${id} fl-d-${id}`, 'data-export-figure': '', 'data-lagrangian': id,
    });
    const words = h('div', { class: 'fl-words', id: `fl-words-${id}` });
    return { id, channels, svg, title, desc, words, figure: h('figure', { class: 'fl-panel', 'data-panel': id }, [svg, words]) };
  });

  const pathOf = (search) => curve(data, search).map((p, i) => `${i ? 'L' : 'M'} ${PX(p.kappa).toFixed(2)} ${PY(p.scale).toFixed(2)}`).join(' ');

  function axes(id) {
    const parts = [s('text', { class: 'fl-head', x: 4, y: 14 }, `${TITLES[id]}: scale reached (TeV)`)];
    for (let e = Y_LO; e <= Y_HI; e += 1) {
      const y = PY(10 ** e);
      parts.push(s('line', { class: 'fl-grid', x1: LEFT, x2: W - RIGHT, y1: y, y2: y }),
        s('text', { x: LEFT - 5, y: y + 4, 'text-anchor': 'end' }, (10 ** e).toLocaleString('en-US')));
    }
    for (let e = Math.round(X_LO); e <= X_HI; e += 1) {
      const x = PX(10 ** e);
      parts.push(s('line', { class: 'fl-grid', x1: x, x2: x, y1: TOP, y2: H - BOTTOM }),
        s('text', { x, y: H - BOTTOM + 14, 'text-anchor': 'middle' }, String(Number((10 ** e).toPrecision(1)))));
    }
    parts.push(s('text', { x: (LEFT + W - RIGHT) / 2, y: H - 8, 'text-anchor': 'middle' }, 'κ (dipole ← → contact)'));
    return parts;
  }

  function drawPanel(panel, extras) {
    const parts = [panel.title, panel.desc, ...axes(panel.id)];
    const labels = []; // at the right-hand end of each curve, moved apart below
    const lines = (search, cls, tag, data_) => {
      parts.push(s('path', { class: cls, d: pathOf(search), ...data_ }));
      labels.push({ y: PY(scaleTeV(data, search.channel, KAPPA_MAX, search.br, search.nucleus)), text: tag, cls });
    };
    for (const r of extras.filter((x) => panel.channels.includes(x.channel))) {
      lines({ channel: r.channel, br: r.br, nucleus: r.nucleus }, `fl-curve fl-extra fl-${r.channel} fl-${r.kind}`, TAGS[r.id] ?? r.experiment, { 'data-extra': r.id });
    }
    for (const c of panel.channels) lines(searchOf(now, c), `fl-curve fl-${c}`, SHORT[c], { 'data-curve': c });

    // The kappa chosen, and what each search reaches there.
    const x = PX(now.kappa);
    parts.push(s('line', { class: 'fl-marker', x1: x, x2: x, y1: TOP, y2: H - BOTTOM }));
    for (const c of panel.channels) {
      parts.push(s('circle', { class: `fl-dot fl-${c}`, cx: x, cy: PY(scaleTeV(data, c, now.kappa, searchOf(now, c).br, searchOf(now, c).nucleus)), r: 4 }));
    }
    for (const p of crossings(data, now).find((q) => q.lagrangian === panel.id).points) {
      const cx = PX(p.kappa); const cy = PY(p.scale);
      parts.push(s('path', { class: 'fl-cross', d: `M ${cx} ${cy - 6} L ${cx + 6} ${cy} L ${cx} ${cy + 6} L ${cx - 6} ${cy} Z` }));
    }
    // The review's own number, where the rate on screen is the review's.
    for (const row of data.published) {
      const c = row.channel;
      if (!panel.channels.includes(c) || Math.abs(-Math.log10(row.br) - now.reach[c]) > 1e-9) continue;
      if (row.nucleus && row.nucleus !== now.nucleus) continue;
      const small = row.kappa_end === 'small';
      const px = PX(small ? KAPPA_MIN : KAPPA_MAX); const py = PY(row.scale.value);
      // The square sits at the end of kappa the review speaks of.
      parts.push(s('rect', { class: 'fl-paper', x: px - 4, y: py - 4, width: 8, height: 8, 'data-paper': row.id }),
        // (above or below the square, whichever side the curve drawn there leaves free)
        s('text', { class: 'fl-review', x: small ? px + 7 : px - 7, y: c === 'eee' ? py - 7 : py + 19, 'text-anchor': small ? 'start' : 'end' }, `review: ${row.scale.value.toLocaleString('en-US')}`));
    }

    labels.sort((a, b) => a.y - b.y);
    const gap = 13;
    labels.forEach((l, i) => { l.at = Math.max(l.y, i ? labels[i - 1].at + gap : TOP); });
    for (let i = labels.length - 1, limit = H - BOTTOM; i >= 0; i -= 1, limit -= gap) labels[i].at = Math.min(labels[i].at, limit);
    for (const l of labels) {
      parts.push(s('path', { class: `${l.cls} fl-lead`, d: `M ${W - RIGHT} ${l.y} L ${W - RIGHT + 8} ${l.at}` }),
        s('text', { class: 'fl-tag', x: W - RIGHT + 10, y: l.at + 4 }, l.text));
    }

    panel.title.textContent = `${TITLES[panel.id]}: the scale reached by ${panel.channels.map((c) => CHANNEL_NAMES[c]).join(' and ')} against kappa`;
    panel.desc.textContent = `At kappa ${kappaText(now.kappa)}: ${panel.channels.map((c) => `${CHANNEL_NAMES[c]} ${tev(at(c))}`).join(', ')}. The table below gives the numbers.`;
    panel.svg.replaceChildren(...parts);
  }

  const at = (c, kappa = now.kappa) => scaleTeV(data, c, kappa, searchOf(now, c).br, searchOf(now, c).nucleus);

  function fill(panel) {
    const order = ranking(data, now).find((r) => r.lagrangian === panel.id).order;
    const points = crossings(data, now).find((q) => q.lagrangian === panel.id).points;
    const [eg, other] = panel.channels;
    panel.words.replaceChildren(
      h('p', { 'data-order': order.map((o) => o.channel).join(' ') }, [`At κ = ${kappaText(now.kappa)}, `,
        h('strong', {}, CHANNEL_NAMES[order[0].channel]), ` reaches further: ${tev(order[0].scale)} against ${tev(order[1].scale)} for ${CHANNEL_NAMES[order[1].channel]}.`]),
      h('p', { class: 'fl-crossing' }, points.length
        ? `The two cross (diamond) at ${points.map((p) => `κ = ${kappaText(p.kappa)}, ${tev(p.scale)}`).join(' and ')}.`
        : `At these rates ${CHANNEL_NAMES[eg]} and ${CHANNEL_NAMES[other]} do not cross between κ = ${KAPPA_MIN} and ${KAPPA_MAX}.`),
      h('p', { class: 'fl-note' }, 'The right-hand end of µ → eγ is no prediction: the contact term’s loops, which also give a photon, are left out.'),
    );
  }

  // ------------------------------------------------------------------ the published case
  const cases = publishedCases(data);
  const verdict = h('section', { class: 'fl-verdict', id: 'fl-verdict', 'aria-labelledby': 'fl-verdict-head' }, [
    h('h3', { id: 'fl-verdict-head' }, 'The published case: the review’s three numbers'),
    h('ul', {}, cases.map((c) => {
      const row = data.published.find((r) => r.id === c.id);
      return h('li', { 'data-case': c.id }, [
        `${CHANNEL_NAMES[c.channel]} at ${rateText(c.br)}, ${PAPER_NAMES[c.id]}: the review says `, h('strong', {}, tev(c.paper)),
        ' (', link(row.scale.sources[0], 'de Gouvêa and Vogel 2013'), `), this page gets ${tev(c.ours)} (${percent(c.difference)}).`,
        c.unexplained ? h('span', { class: 'fl-warn' }, ` ${c.unexplained}`) : null]);
    })),
  ]);
  const status = h('p', { class: 'fl-status', id: 'fl-status' });

  // ------------------------------------------------------------------ the table
  const HEADS = ['Search', 'Interaction with', 'Rate seen', 'Target', 'Scale at this κ'];
  const tbody = h('tbody', {});
  const table = h('div', { class: 'fl-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'fl-table-caption' }, h('table', { class: 'fl-table', id: 'fl-table' }, [
    h('caption', { id: 'fl-table-caption' }, 'The drawings as numbers'),
    h('thead', {}, h('tr', {}, HEADS.map((words) => h('th', { scope: 'col' }, words)))),
    tbody,
  ]));
  const WITH = { eg: 'photon (both drawings)', eee: 'electrons', conv: 'quarks' };
  const tableRow = (id, name, channel, br, target, scale, source) => h('tr', { 'data-row': id }, [
    h('th', { scope: 'row' }, source ? [name, ' (', link(source, 'source'), ')'] : name),
    ...[WITH[channel], rateText(br), target, tev(scale)].map((v, i) => h('td', { 'data-label': HEADS[i + 1] }, v)),
  ]);

  function draw() {
    const extras = now.show === 'none' ? [] : experiments(data, now.show, now.kappa);
    for (const panel of panels) { drawPanel(panel, extras); fill(panel); }
    tbody.replaceChildren(
      ...CHANNELS.map((c) => tableRow(c, `${CHANNEL_NAMES[c]} (yours)`, c, searchOf(now, c).br,
        c === 'conv' ? nucleusName(now.nucleus) : '—', at(c))),
      ...extras.map((r) => tableRow(r.id, `${r.experiment}: ${KINDS[r.kind]}`, r.channel, r.br,
        r.nucleus ? nucleusName(r.nucleus) : '—', r.scale, data[now.show].find((x) => x.id === r.id).br.sources[0])),
    );
    // (drawing the limits or aims as well changes no input)
    const published = toAddress({ ...now, show: 'none' }) === null;
    status.textContent = [published
      ? 'Shown: the review’s rates (10⁻¹³, 10⁻¹⁵, 10⁻¹⁶) on aluminium, at κ = 0.01.'
      : 'You have changed the inputs. The “Published case” button brings back the review’s rates.',
    root.querySelector('[data-paper]') && 'The open squares are the review’s own numbers.',
    LINES[now.show]].filter(Boolean).join(' ');
    status.dataset.published = published ? 'yes' : 'no';

    kappaRange.value = String(Math.round((Math.log10(now.kappa) - X_LO) * KAPPA_STEPS));
    kappaRange.setAttribute('aria-valuetext', `kappa ${kappaText(now.kappa)}`);
    if (document.activeElement !== kappaBox) kappaBox.value = String(now.kappa);
    kappaOut.textContent = `κ = ${kappaText(now.kappa)}`;
    for (const c of CHANNELS) {
      const br = searchOf(now, c).br;
      reachRanges[c].value = String(now.reach[c]);
      reachRanges[c].setAttribute('aria-valuetext', `rate ${rateText(br)}`);
      reachOuts[c].textContent = rateText(br);
    }
    nucleus.value = now.nucleus;
    show.value = now.show;
    host.exportChanged();
  }

  /** `patch` null is the published case again. */
  function change(patch, atOnce = false) {
    now = inputsOf(patch === null ? {} : { ...now, ...patch });
    draw();
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => {
      host.announce(`Kappa ${kappaText(now.kappa)}. ${CHANNELS.map((c) => `${CHANNEL_NAMES[c]} reaches ${tev(at(c))}`).join(', ')}.`);
    }, atOnce ? 0 : 600);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      const flavour = toAddress(now);
      address = JSON.stringify(flavour);
      state.patchQuietly({ flavour });
    }, 250);
  }

  // ------------------------------------------------------------------ taking the numbers away
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const referenceText = (id) => {
    const src = sources.byId?.[id];
    if (!src) return id;
    const r = src.reference || {};
    return [src.title, src.publisher, r.arxiv && `arXiv:${r.arxiv}`, r.doi && `doi:${r.doi}`, src.url].filter(Boolean).join('. ');
  };
  const sourceIds = () => [...new Set(downloadRows(data, now).flatMap((r) => r.source.split(' ').filter(Boolean)))];
  const csv = () => buildCsv({
    preamble: ['HEP Atlas: Three muon searches, one new physics', `Link: ${where()}`, `Data version: ${data.version}`, `Accessed: ${accessDate()}`,
      'Outputs are this page’s calculation in a simplified two-operator model. Published rows carry the paper’s own words.'],
    header: ['kind', 'name', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator'],
    rows: downloadRows(data, now).map((r) => [r.section, r.name, r.value, r.unit, r.source,
      r.source.split(' ').filter(Boolean).map(referenceText).join(' | '), r.quote, r.locator]),
  });
  const citationList = () => [
    `HEP Atlas, “Three muon searches, one new physics”, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...sourceIds().map((id, i) => `[${i + 1}] ${referenceText(id)}`),
  ].join('\n');
  const bibtex = () => `${sourceIds().map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    if (made.ok) return made.text.trim();
    // A source with neither a DOI nor an arXiv number on file: cited by its address.
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},\n  year = {${String(src.date).slice(0, 4)}},\n  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const actions = h('div', { class: 'fl-row fl-actions' }, [
    button('fl-csv', 'Download the numbers (CSV)', () => downloadFile('muon-searches.csv', csv(), 'text/csv')),
    button('fl-cite', 'Download the sources (text)', () => downloadFile('muon-searches-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('fl-bib', 'Download BibTeX', () => downloadFile('muon-searches.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the method, and what is left out
  const formula = data.facts;
  const method = h('section', { class: 'fl-method', 'aria-labelledby': 'fl-method-head' }, [
    h('h3', { id: 'fl-method-head' }, 'The method'),
    h('p', {}, ['Every rate here is B = K(κ) / Λ⁴, so a search that can see the rate B reaches the scale Λ = (K / B)', h('sup', {}, '1/4'), ': a rate 10,000 times rarer reaches 10 times higher. The two interactions are those of ',
      link(data.statements.lagrangians.sources[0], 'de Gouvêa and Vogel, Eqs. 2 and 3'), '.']),
    h('p', {}, ['K for µ → eγ and µ → eee is from ', link(formula.eg_coefficient.sources[0], 'Kuno and Okada, Eqs. 105 and 117'),
      '; for conversion, the nuclear overlaps and capture rates of ', link(formula.conv_coefficient.sources[0], 'Kitano, Koike and Okada'), '.']),
  ]);
  const omitted = h('section', { class: 'fl-left', 'aria-labelledby': 'fl-left-head' }, [
    h('h3', { id: 'fl-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'Λ stands for a mass divided by a coupling. A weakly coupled new particle would be far lighter than the scale shown.',
      'Only two interactions at a time, with their sizes set by κ. Other operators and chiralities, and the running of operators between energy scales, are left out.',
      ['The two drawings are different models, so µ → eee is never set against conversion. The review says: ',
        h('q', { id: 'fl-not-same' }, data.statements.kappa_not_same.quote), ' (', link(data.statements.kappa_not_same.sources[0], 'source'), ').'],
      'Loops: the contact interaction also gives µ → eγ through loops, which is left out, so that curve’s right-hand end falls too fast.',
      'The two interactions are added with the same sign, as printed. With the opposite sign, equally allowed, conversion could vanish at one value of κ.',
      'The electron model’s own conversion, and the quark model’s own µ → eee.',
      'The nuclear overlaps assume neutrons spread like protons.',
      'A 90% C.L. limit or aim and a single-event sensitivity are not the same thing, though both are drawn as a rate.',
    ].map((words) => h('li', {}, words))),
  ]);

  const root = h('div', { class: 'fl-page' }, [
    h('p', { class: 'fl-intro' }, 'A muon normally decays to an electron and two neutrinos. It has never been seen to turn into an electron without neutrinos. Three kinds of search look for it, and each rules out new physics up to some mass scale. Change what the new physics is like, and how rare a decay each search can see.'),
    controls, status,
    h('div', { class: 'fl-panels' }, panels.map((p) => p.figure)),
    verdict, actions, table, method, omitted,
  ]);
  host.body.append(root);

  const sourced = (words, q) => h('li', {}, [`${words}: ${q.display}. `, h('q', {}, q.quote), ` (${q.locator}) `, link(q.sources[0], 'source')]);
  host.method.append(
    h('p', {}, 'Every input, as published:'),
    h('ul', {}, Object.entries(data.facts).map(([key, q]) => sourced(key.replaceAll('_', ' '), q))),
    ...data.nuclei.map((n) => h('div', {}, [h('h4', {}, n.name), h('ul', {}, [
      sourced('dipole overlap D', n.d), sourced('vector overlap, protons', n.vp), sourced('vector overlap, neutrons', n.vn), sourced('muon capture rate', n.capture)])])),
    h('h4', {}, 'Limits and design aims'),
    h('ul', {}, [...data.limits, ...data.aims].map((r) => sourced(`${r.experiment}, ${CHANNEL_NAMES[r.channel]}, ${KINDS[r.kind]}`, r.br))),
  );

  host.setExporter(() => ({
    figures: panels.map((p) => p.svg),
    layout: 'row',
    notes: [
      `Simplified two-operator model; κ = ${kappaText(now.kappa)}; rates ${CHANNELS.map((c) => `${CHANNEL_NAMES[c]} ${rateText(searchOf(now, c).br)}`).join(', ')}; conversion on ${nucleusName(now.nucleus)}.`,
      'The two drawings are different models: their κ and Λ are not the same quantity.',
    ],
  }));

  draw();

  return {
    update(next) {
      const said = JSON.stringify(next.flavour ?? null);
      if (said === address) return; // only the year moved
      address = said;
      now = fromAddress(next.flavour);
      draw();
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(timer);
      window.clearTimeout(spoken);
    },
  };
}
