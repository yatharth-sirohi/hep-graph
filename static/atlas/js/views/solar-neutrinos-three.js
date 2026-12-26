// solar-neutrinos-three.js — /atlas/view/solar-neutrinos-three: move a point in the plane of
// electron-type against mu- and tau-type flux and see which of SNO's three reactions it satisfies.
// The arithmetic is solar-neutrinos-three-model.js's; every published number is in
// models/solar-neutrinos-three.json (A67). SVG and HTML only; nothing moves by itself.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import {
  LIMITS, REACTIONS, REACTION_NAMES, bands, downloadRows, inputs, measured, presets, result,
} from './solar-neutrinos-three-model.js';

const CSS_HREF = '/atlas/solar-neutrinos-three.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const UNIT = '\u00d710\u2076 per cm\u00b2 per second';
const SHORT = { cc: 'CC', es: 'ES', nc: 'NC' };
const LEFT = 46; const TOP = 14; const RIGHT = 14;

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

const two = (x) => x.toFixed(2);
const one = (x) => x.toFixed(1);
const signed = (x) => (Math.abs(x) < 0.05 ? '0.0' : `${x < 0 ? '\u2212' : '+'}${Math.abs(x).toFixed(1)}`);
const listed = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const referenceText = (source) => {
  if (!source) return '';
  const r = source.reference || {};
  return [source.title, source.publisher, r.arxiv && `arXiv:${r.arxiv}`, r.doi && `doi:${r.doi}`, source.url].filter(Boolean).join('. ');
};

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail('There is no such page. \u201cThe missing solar neutrinos\u201d is at /atlas/view/solar-neutrinos-three.');
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getSolar(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const facts = data.facts;
  const cases = presets(data);
  const published = cases[0];
  const lines = bands(data);
  let view = ctx.solar ?? null;
  let address = JSON.stringify(view);
  let now = inputs(data, view || {});
  let timer = 0;
  let spoken = 0;
  let destroyed = false;

  host.setTitle('The missing solar neutrinos, from three reactions');
  host.setSubtitle(h('span', { class: 'sn-badge', id: 'sn-badge' },
    'Simplified errors: each published error is drawn as an independent bell curve.'));

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };
  const cite = (node, words) => link(node.sources[0], words);

  // ------------------------------------------------------------------ controls
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn sn-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };
  const quantity = (id, key, words, unit) => {
    const range = h('input', { type: 'range', id, ...LIMITS[key] });
    const box = h('input', { type: 'number', id: `${id}-box`, ...LIMITS[key], inputmode: 'decimal', 'aria-label': `${words}, ${unit}, typed` });
    const param = key === 'total' ? 'so1' : 'so2';
    range.addEventListener('input', () => change({ [param]: range.value }));
    box.addEventListener('change', () => {
      change({ [param]: box.value === '' ? null : box.value }, true);
      box.value = String(now[key]); // Enter keeps the focus here: show the value used, not the one typed
    });
    const el = h('div', { class: 'sn-control' }, [h('label', { class: 'sn-label', for: id }, `${words} (${unit})`), range, box]);
    return { el, range, box };
  };
  const total = quantity('sn-total', 'total', 'Total flux arriving', UNIT);
  const share = quantity('sn-share', 'share', 'Share still electron type', '%');
  const boxes = REACTIONS.map((key) => {
    const box = h('input', { type: 'checkbox', id: `sn-count-${key}`, value: key });
    box.addEventListener('change', () => {
      const counted = boxes.filter((b) => b.box.checked).map((b) => b.key);
      if (!counted.length) {
        box.checked = true;
        host.announce('At least one reaction stays counted.');
        return;
      }
      change({ so3: counted.join('.') }, true);
    });
    return { key, box, el: h('label', { class: `sn-check sn-${key}` }, [box, `${REACTION_NAMES[key]} (${SHORT[key]})`]) };
  });
  const PRESET_WORDS = { sno2002: 'SNO 2002 (published)', model: 'Solar model, no change of type', dim: 'A dim Sun', sno2011: 'SNO 2011' };
  const presetButtons = cases.map((p) => {
    const el = button(`sn-preset-${p.id}`, PRESET_WORDS[p.id], () => change({ so1: String(p.total), so2: String(p.share) }, true));
    el.title = p.label;
    return { p, el };
  });
  const controls = h('div', { class: 'sn-controls' }, [
    h('fieldset', {}, [h('legend', {}, 'Your Sun'), total.el, share.el]),
    h('fieldset', {}, [h('legend', {}, 'Reactions counted'), h('div', { class: 'sn-row' }, boxes.map((b) => b.el))]),
    h('fieldset', {}, [h('legend', {}, 'Put your point at'), h('div', { class: 'sn-row' }, presetButtons.map((b) => b.el))]),
  ]);

  // ------------------------------------------------------------------ the plane
  const title = s('title', { id: 'sn-svg-title' }, 'Mu- and tau-type flux against electron-type flux');
  const desc = s('desc', { id: 'sn-svg-desc' });
  const svg = s('svg', { class: 'sn-svg', role: 'img', 'aria-labelledby': 'sn-svg-title sn-svg-desc', 'data-export-figure': '' });

  function drawPlane(out) {
    const wide = out.point.electron > 7 || out.point.other > 8;
    const xMax = wide ? 10 : 7;
    const yMax = wide ? 10 : 8;
    // The same number of pixels per unit both ways, so that equal total flux is a line at 45 degrees.
    const u = wide ? 36 : 50;
    const w = xMax * u; const hgt = yMax * u;
    const X = (e) => Number((LEFT + e * u).toFixed(2));
    const Y = (m) => Number((TOP + hgt - m * u).toFixed(2));
    const height = TOP + hgt + 118;
    svg.setAttribute('viewBox', `0 0 ${LEFT + w + RIGHT} ${height}`);
    svg.dataset.xmax = String(xMax);
    const seg = (cls, e1, m1, e2, m2) => s('line', { class: cls, x1: X(e1), y1: Y(m1), x2: X(e2), y2: Y(m2) });
    const word = (cls, x, y, text, anchor) => s('text', { class: cls, x, y, 'text-anchor': anchor }, text);
    const inside = [];
    for (const t of [2, 4, 6, 8, 10].filter((v) => v <= yMax)) {
      inside.push(seg('sn-total-line', 0, t, t, 0));
    }
    for (const key of REACTIONS) {
      const band = lines[key];
      const off = out.compare.rows.find((r) => r.key === key).counted ? '' : ' sn-off';
      const cls = `sn-band sn-${key}${off}`;
      if (band.vertical) {
        inside.push(s('rect', { class: cls, 'data-band': key, x: X(band.low), y: TOP, width: Number(((band.high - band.low) * u).toFixed(2)), height: hgt }),
          seg(`sn-mid sn-${key}${off}`, band.mid, 0, band.mid, yMax));
      } else {
        const points = [[0, band.low(0)], [xMax, band.low(xMax)], [xMax, band.high(xMax)], [0, band.high(0)]];
        inside.push(s('polygon', { class: cls, 'data-band': key, points: points.map(([e, m]) => `${X(e)},${Y(m)}`).join(' ') }),
          seg(`sn-mid sn-${key}${off}`, 0, band.mid(0), xMax, band.mid(xMax)));
      }
    }
    const names = [];
    for (const t of [2, 4, 6, 8].filter((v) => v < yMax)) names.push(word('sn-faint', X(0) + 4, Y(t) - 4, `total ${t}`));
    const label = (key, x, y) => names.push(word(`sn-name sn-${key}`, x, y, `${SHORT[key]}${out.compare.rows.find((r) => r.key === key).counted ? '' : ' (not counted)'}`));
    label('cc', X(lines.cc.high) + 5, TOP + 18);
    label('es', X(facts.es.value - facts.es_ratio.value * 6.6) - 30, Y(6.6));
    label('nc', X(3.3), Y(lines.nc.high(3.3)) - 6);

    const px = X(out.point.electron); const py = Y(out.point.other);
    const marks = [];
    const nx = X(out.noChange.electron);
    marks.push(s('path', { class: 'sn-nochange', 'data-mark': 'nochange', d: `M ${nx} ${Y(0) - 8} l 8 8 l -8 8 l -8 -8 z` }));
    if (out.fit.determined) {
      const bx = X(out.fit.electron); const by = Y(out.fit.other);
      marks.push(s('path', { class: 'sn-best', 'data-mark': 'best', d: `M ${bx - 9} ${by - 9} L ${bx + 9} ${by + 9} M ${bx - 9} ${by + 9} L ${bx + 9} ${by - 9}` }));
    }
    marks.push(s('circle', { class: 'sn-point', 'data-mark': 'point', cx: px, cy: py, r: 7 }));

    const axes = [s('rect', { class: 'sn-frame', x: LEFT, y: TOP, width: w, height: hgt })];
    for (let v = 0; v <= xMax; v += 1) axes.push(seg('sn-tick', v, 0, v, -5 / u), word('sn-num-tick', X(v), Y(0) + 20, String(v), 'middle'));
    for (let v = 1; v <= yMax; v += 1) axes.push(seg('sn-tick', 0, v, -5 / u, v), word('sn-num-tick', X(0) - 9, Y(v) + 5, String(v), 'end'));
    axes.push(
      word('sn-axis', LEFT + w / 2, TOP + hgt + 40, 'electron-type flux, 10\u2076 cm\u207b\u00b2 s\u207b\u00b9', 'middle'),
      s('text', { class: 'sn-axis', transform: `translate(14 ${TOP + hgt / 2}) rotate(-90)`, 'text-anchor': 'middle' }, 'mu- and tau-type flux'),
    );
    const key = TOP + hgt + 64;
    const legend = [
      s('circle', { class: 'sn-point', cx: LEFT + 7, cy: key - 5, r: 6 }), word('sn-key', LEFT + 20, key, 'your point'),
      s('path', { class: 'sn-best', d: `M ${LEFT + 140} ${key - 11} l 12 12 m -12 0 l 12 -12` }),
      word('sn-key', LEFT + 160, key, out.fit.determined ? 'best fit of the counted' : 'best fit: needs two reactions'),
      s('path', { class: 'sn-nochange', d: `M ${LEFT + 7} ${key + 13} l 7 7 l -7 7 l -7 -7 z` }),
      word('sn-key', LEFT + 20, key + 25, 'best if no neutrino changes type'),
      word('sn-faint', LEFT, key + 48, 'Bottom edge: mu and tau flux zero, no change of type.'),
    ];
    const clip = s('clipPath', { id: 'sn-clip' }, s('rect', { x: LEFT, y: TOP, width: w, height: hgt }));
    desc.textContent = `Bands of one standard deviation for ${listed(out.compare.rows.filter((r) => r.counted).map((r) => REACTION_NAMES[r.key]))}. Your point is at ${two(out.point.electron)} electron type and ${two(out.point.other)} mu and tau type.`;
    svg.replaceChildren(title, desc, s('defs', {}, clip), s('g', { 'clip-path': 'url(#sn-clip)' }, inside), ...axes, ...names, ...marks, ...legend);
  }

  // ------------------------------------------------------------------ the numbers
  const verdict = h('p', { class: 'sn-verdict', id: 'sn-verdict' });
  const evidence = h('p', { id: 'sn-evidence' });
  const yours = h('p', { id: 'sn-yours' });
  const later = h('p', { class: 'sn-warn', id: 'sn-2011', hidden: true }, [
    `You are at SNO\u2019s 2011 numbers. Only your point moved: the bands are still the 2002 measurements. And ${facts.survival_2011.display.split(' ')[0]} is the chance that an electron neutrino of 10 MeV is still one by day, from a fit to the energy spectrum, not a share of the flux measured with three reactions. `,
    cite(facts.survival_2011, 'SNO 2011'), '.']);

  const HEADS = ['Reaction', 'Measured, as published', 'One standard deviation used', 'At your point', 'Pull', 'Counted'];
  const tbody = h('tbody', {});
  const FIT_HEADS = ['Quantity', 'Fit of the counted reactions', 'In the paper'];
  const fitBody = h('tbody', {});
  const table = (id, caption, heads, body) => h('div', { class: 'sn-scroll', tabindex: '0', role: 'region', 'aria-labelledby': `${id}-caption` },
    h('table', { class: 'sn-table', id }, [
      h('caption', { id: `${id}-caption` }, caption),
      h('thead', {}, h('tr', {}, heads.map((words) => h('th', { scope: 'col' }, words)))),
      body,
    ]));
  const tr = (key, heads, name, values) => h('tr', { 'data-row': key }, [
    h('th', { scope: 'row' }, name), ...values.map((v, i) => h('td', { 'data-label': heads[i + 1] }, v))]);

  function words(out) {
    const counted = out.compare.rows.filter((r) => r.counted);
    const names = listed(counted.map((r) => REACTION_NAMES[r.key]));
    const atPublished = now.total === published.total && now.share === published.share && now.counted.length === REACTIONS.length;
    verdict.dataset.published = atPublished ? 'yes' : 'no';
    if (atPublished) {
      verdict.replaceChildren('Published case, SNO 2002. Fitting the three measured fluxes here gives ',
        h('strong', {}, `${two(out.fit.electron)} electron type`), ' and ', h('strong', {}, `${two(out.fit.other)} mu and tau type`),
        `; the paper gives ${facts.electron_flux.value} and ${facts.other_flux.value} (`, cite(facts.other_flux, 'SNO, 2002'),
        `). Here the mu and tau flux stands ${one(out.fit.sigma)} standard deviations above zero; the paper, which keeps the correlations left out here, says ${facts.significance.value}.`);
    } else verdict.replaceChildren('You have left the published case. The \u201cSNO 2002\u201d button, with all three reactions counted, brings it back.');

    const n = out.noChange;
    const need = `${two(n.electron)} (${Math.round(100 * n.ofModel)}% of the solar model\u2019s ${facts.ssm_flux.value})`;
    if (counted.length < 2) {
      evidence.textContent = `Counting only ${names}, a Sun in which no neutrino changes type fits exactly if it sends ${need}. One reaction cannot say whether any changed.`;
    } else {
      evidence.textContent = `Counting ${names}: the best Sun in which no neutrino changes type sends ${need}. It fits worse than the best point by ${one(n.sigma)} standard deviations.`;
    }
    evidence.dataset.sigma = String(n.sigma);
    const missed = counted.filter((r) => !r.inBand);
    yours.textContent = missed.length
      ? `Your point misses ${listed(missed.map((r) => `${REACTION_NAMES[r.key]} by ${one(Math.abs(r.pull))} standard deviations`))}.`
      : 'Your point is within one standard deviation of every counted reaction.';
    const p2011 = cases.find((p) => p.id === 'sno2011');
    later.hidden = !(now.total === p2011.total && now.share === p2011.share);

    tbody.replaceChildren(...out.compare.rows.map((r) => tr(r.key, HEADS, `${REACTION_NAMES[r.key]} (${SHORT[r.key]})`, [
      facts[r.key].display, `\u00b1${two(r.sigma)}`, two(r.predicted), signed(r.pull), r.counted ? 'yes' : 'no'])));
    const f = out.fit;
    const fitted = (v, e) => (f.determined ? `${two(v)} \u00b1 ${two(e)}` : 'not fixed by one reaction');
    fitBody.replaceChildren(
      tr('electron', FIT_HEADS, 'Electron-type flux', [fitted(f.electron, f.electronError), facts.electron_flux.display]),
      tr('other', FIT_HEADS, 'Mu- and tau-type flux', [fitted(f.other, f.otherError), facts.other_flux.display]),
      tr('sigma', FIT_HEADS, 'Above zero, in standard deviations', [f.determined ? one(f.sigma) : 'not fixed by one reaction', String(facts.significance.value)]),
      tr('total', FIT_HEADS, 'Total flux', [fitted(f.total, f.totalError), `solar model: ${facts.ssm_flux.display}`]),
    );
  }

  function draw() {
    const out = result(data, now);
    drawPlane(out);
    words(out);
    for (const [c, value, unit] of [[total, now.total, `${two(now.total)} million per square centimetre per second`], [share, now.share, `${one(now.share)} percent`]]) {
      c.range.value = String(value);
      c.range.setAttribute('aria-valuetext', unit);
      if (document.activeElement !== c.box) c.box.value = String(value);
    }
    for (const b of boxes) b.box.checked = now.counted.includes(b.key);
    for (const { p, el } of presetButtons) el.setAttribute('aria-pressed', String(p.total === now.total && p.share === now.share));
    host.exportChanged();
    return out;
  }

  // Only what differs from the published case goes in the address.
  const said = (given) => {
    const out = {};
    if (given.total !== published.total) out.so1 = String(given.total);
    if (given.share !== published.share) out.so2 = String(given.share);
    if (given.counted.length !== REACTIONS.length) out.so3 = given.counted.join('.');
    return Object.keys(out).length ? out : null;
  };

  function change(patch, atOnce = false) {
    const merged = { ...(view || {}), ...patch };
    now = inputs(data, merged);
    view = said(now);
    const out = draw();
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => {
      host.announce(`Total ${two(now.total)}, ${one(now.share)} percent electron type. ${yours.textContent}${out.fit.determined ? '' : ' One reaction counted.'}`);
    }, atOnce ? 0 : 600);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      address = JSON.stringify(view);
      state.patchQuietly({ solar: view });
    }, 250);
  }

  // ------------------------------------------------------------------ taking the numbers away
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const ids = [...new Set([...Object.values(facts), ...Object.values(data.formulae)].flatMap((node) => node.sources))];
  const citationList = () => [
    `HEP Atlas, \u201cThe missing solar neutrinos, from three reactions\u201d, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...ids.map((id, i) => `[${i + 1}] ${referenceText(sources.byId?.[id]) || id}`),
  ].join('\n');
  const bibtex = () => `${ids.map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    if (made.ok) return made.text.trim();
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},\n  year = {${String(src.date).slice(0, 4)}},\n  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const csv = () => buildCsv({
    preamble: ['HEP Atlas: The missing solar neutrinos, from three reactions', `Link: ${where()}`, `Data version: ${data.version}`, `Accessed: ${accessDate()}`,
      'Outputs are this page\u2019s own: published errors taken as independent bell curves, no correlations. Published rows carry the paper\u2019s own words.'],
    header: ['kind', 'name', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator'],
    rows: downloadRows(data, now).map((r) => [r.kind, r.name,
      typeof r.value === 'number' && r.kind === 'output' ? Number(r.value.toPrecision(6)) : r.value, r.unit, r.source,
      r.source.split(' ').filter(Boolean).map((id) => referenceText(sources.byId?.[id])).join(' | '), r.quote, r.locator]),
  });
  const actions = h('div', { class: 'sn-row sn-actions' }, [
    button('sn-csv', 'Download the numbers (CSV)', () => downloadFile('solar-neutrinos-three.csv', csv(), 'text/csv')),
    button('sn-cite', 'Download the sources (text)', () => downloadFile('solar-neutrinos-three-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('sn-bib', 'Download BibTeX', () => downloadFile('solar-neutrinos-three.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the method, and what is left out
  const r = facts.es_ratio.value;
  const method = h('section', { class: 'sn-method', 'aria-labelledby': 'sn-method-head' }, [
    h('h3', { id: 'sn-method-head' }, 'The method'),
    h('p', {}, [`With \u03c6e the electron-type and \u03c6\u03bc\u03c4 the mu- and tau-type flux, each reaction reports the flux an all-electron Sun would need: CC = \u03c6e, NC = \u03c6e + \u03c6\u03bc\u03c4, ES = \u03c6e + ${r} \u03c6\u03bc\u03c4. `,
      'In words: charged current sees only electron type, neutral current sees every type alike, and elastic scattering sees the other two types weakly (',
      cite(data.formulae.sensitivity, 'SNO, 2002'), `; the ${r} from `, cite(facts.es_ratio, 'SNO, 2001'), ').']),
    h('p', {}, 'A pull is (your flux \u2212 measured flux) \u00f7 one standard deviation. The best point makes the sum of the squared pulls of the counted reactions smallest.'),
  ]);
  const omitted = h('section', { class: 'sn-left', 'aria-labelledby': 'sn-left-head' }, [
    h('h3', { id: 'sn-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      ['The correlations between the three extracted fluxes. The paper notes anti-correlated CC and NC systematic errors and prints no matrix. Leaving them out goes the right way to explain why this page finds more standard deviations than the paper, but how much they matter is not printed.'],
      ['The difference between the upward and downward errors: the two sides are averaged.'],
      ['The energy spectrum of the boron-8 neutrinos is taken as undistorted; the paper also fits the neutral current with a free shape.'],
      [`How the ${r} changes with energy. The 2001 paper prints it for Super-Kamiokande\u2019s elastic scattering; the 2002 paper prints none for its own threshold, so using it here is an approximation. A value between 0.150 and ${facts.es_ratio_2011.value} moves the mu and tau flux by less than 0.01.`],
      ['Sterile neutrinos.'],
      ['Why the type changes (mixing and the effect of matter in the Sun).'],
    ].map(([text]) => h('li', {}, text))),
  ]);

  const root = h('div', { class: 'sn-page' }, [
    h('p', { class: 'sn-intro' }, 'The Sun\u2019s nuclear reactions make electron neutrinos. SNO, a tank of heavy water, counted the arriving ones with three reactions that answer differently to each type. Move your point until it satisfies all three.'),
    verdict,
    h('div', { class: 'sn-main' }, [
      h('figure', { class: 'sn-figure' }, svg),
      h('div', { class: 'sn-side' }, [controls, evidence, yours, later,
        h('p', { class: 'sn-faint-note' }, `All fluxes are boron-8 solar neutrinos, in ${UNIT}.`)]),
    ]),
    table('sn-table', 'The three reactions: measured and at your point', HEADS, tbody),
    table('sn-fit', 'The best point, beside the paper (which counts all three reactions)', FIT_HEADS, fitBody),
    actions, method, omitted,
  ]);
  host.body.append(root);

  host.method.append(
    h('p', {}, 'Every published value used, with the words of the paper:'),
    h('ul', {}, [...Object.entries(facts), ...Object.entries(data.formulae)].map(([, q]) => h('li', {}, [
      q.display ? `${q.display}. ` : '', h('q', {}, q.quote), ` (${q.locator}) `, link(q.sources[0], 'source')]))),
  );

  host.setExporter(() => ({
    figures: [svg],
    layout: 'row',
    notes: [
      `Your point: total ${two(now.total)}, ${one(now.share)}% electron type. Bands: SNO 2002, one standard deviation, correlations left out.`,
      `Simplified errors. Counted: ${listed(now.counted.map((k) => REACTION_NAMES[k]))}.`,
    ],
  }));

  draw();

  return {
    update(next) {
      const asked = JSON.stringify(next.solar ?? null);
      if (asked === address) return; // only the year moved
      address = asked;
      view = next.solar ?? null;
      now = inputs(data, view || {});
      draw();
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(timer);
      window.clearTimeout(spoken);
    },
  };
}
