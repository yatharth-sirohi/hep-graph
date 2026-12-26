// sterile-consistency.js — /atlas/view/sterile-consistency: choose one point of the simplest
// sterile-neutrino model (two mixings and one mass splitting) and see which published searches
// rule it out, drawn on the three panels of the sterile plot. All the physics is
// sterile-consistency-model.js's; the constants are in models/sterile-consistency.json (A62) and
// the lines are the sterile plot's own bundles. SVG and HTML only.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import { filledBundle } from './plot-model.js';
import {
  PANELS, RANGES, clampInputs, defaults, doors, downloadRows, entries, evaluate, experiments, presets,
} from './sterile-consistency-model.js';

const CSS_HREF = '/atlas/sterile-consistency.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const NOT_A_FIT = 'Not a joint fit. Each search only says which side of its own published line your point is on, at that line\u2019s own confidence level; lines at different levels and methods are not added up.';
const NOT_FAVOURED = 'Not excluded means no drawn line excludes it, not that the data favour it.';
const PANEL_TEXT = {
  electron: { title: 'Electron neutrinos disappearing', x: 'sin\u00b22\u03b8\u2081\u2084', words: 'sin squared 2 theta 14' },
  appearance: { title: 'Electron neutrinos appearing', x: 'sin\u00b22\u03b8\u03bce', words: 'sin squared 2 theta mu e' },
  muon: { title: 'Muon neutrinos disappearing', x: '|U\u03bc4|\u00b2 (or sin\u00b2\u03b8\u2082\u2084)', words: 'muon mixing' },
};
const CONTROLS = [
  { key: 'ue4', id: 'sx-ue4', name: 'Electron mixing |Ue4|\u00b2', unit: '' },
  { key: 'um4', id: 'sx-um4', name: 'Muon mixing |U\u03bc4|\u00b2', unit: '' },
  { key: 'dm2', id: 'sx-dm2', name: 'Mass splitting \u0394m\u00b2\u2084\u2081', unit: 'eV\u00b2' },
];
// The drawing: every panel has the same two logarithmic axes.
const W = 340; const H = 312;
const BOX = { x: 46, y: 34, w: 282, h: 226 };
const XD = [1e-4, 1];
const YD = [RANGES.dm2.min, RANGES.dm2.max];
const logAt = (v, [lo, hi]) => Math.log(v / lo) / Math.log(hi / lo);
const px = (v) => BOX.w * logAt(v, XD);                 // inside the clipped plot area
const py = (v) => BOX.h * (1 - logAt(v, YD));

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

const SUPER = '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079';
/** A number as a reader writes it: three figures, powers of ten for the small ones. */
export function num(value) {
  if (value === null || value === undefined) return '';
  if (value === 0 || (Math.abs(value) >= 0.001 && Math.abs(value) < 10000)) return String(Number(value.toPrecision(3)));
  const [m, e] = value.toExponential(2).split('e');
  const power = String(Math.abs(Number(e))).split('').map((d) => SUPER[d]).join('');
  return `${Number(m)}\u00d710${Number(e) < 0 ? '\u207b' : ''}${power}`;
}

const STEPS = 1000;
const toStep = (key, v) => Math.round((STEPS * Math.log(v / RANGES[key].min)) / Math.log(RANGES[key].max / RANGES[key].min));
const fromStep = (key, n) => Number((RANGES[key].min * (RANGES[key].max / RANGES[key].min) ** (n / STEPS)).toPrecision(3));

const referenceText = (source) => {
  if (!source) return '';
  const r = source.reference || {};
  return [source.title, source.publisher, r.arxiv && `arXiv:${r.arxiv}`, r.doi && `doi:${r.doi}`, source.url].filter(Boolean).join('. ');
};

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail('There is no such page. \u201cOne sterile neutrino\u201d is at /atlas/view/sterile-consistency.');
    return null;
  }
  let data;
  let sources;
  const panels = {};
  try {
    let bundles;
    [data, sources, , ...bundles] = await Promise.all([loader.getSterile(), loader.getSources(), styles(),
      ...PANELS.map((id) => loader.getPlot('sterile-neutrinos', id))]);
    PANELS.forEach((id, i) => {
      const bundle = filledBundle(bundles[i]); // the build packs plot files
      panels[id] = { panel: bundle.panels.find((p) => p.id === id), papers: bundle.papers };
    });
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const start = defaults(data);
  const list = experiments(data, panels);
  const all = entries(data, panels);
  const NAMES = new Map([...list.map((x) => [x.slug, x.label]), ['combined', data.combined.label]]);
  const nameOf = (slug) => NAMES.get(slug) || slug;
  let view = ctx.sterile ?? null;
  let address = JSON.stringify(view);
  let inputs;
  let out;
  let timer = 0;
  let spoken = 0;
  let destroyed = false;
  const read = () => {
    inputs = clampInputs(data, view || {});
    if (!list.some((x) => x.slug === inputs.without)) inputs.without = '';
  };
  read();

  host.setTitle('One sterile neutrino, three kinds of experiment');
  host.setSubtitle(h('span', { class: 'sx-badge', id: 'sx-badge' }, NOT_A_FIT));

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };

  // ------------------------------------------------------------------ controls
  const sliders = {};
  const boxes = {};
  const fields = CONTROLS.map(({ key, id, name, unit }) => {
    const range = h('input', { type: 'range', id, min: 0, max: STEPS, step: 1 });
    const box = h('input', { type: 'number', id: `${id}-box`, min: RANGES[key].min, max: RANGES[key].max, step: 'any', inputmode: 'decimal', 'aria-label': `${name}${unit ? ` in ${unit}` : ''}, typed` });
    range.addEventListener('input', () => change({ [key]: fromStep(key, Number(range.value)) }));
    box.addEventListener('change', () => change({ [key]: box.value === '' ? null : Number(box.value) }, true));
    sliders[key] = range;
    boxes[key] = box;
    return h('div', { class: 'sx-control' }, [h('label', { for: id }, `${name}${unit ? ` (${unit})` : ''}`),
      h('div', { class: 'sx-pair' }, [range, box])]);
  });
  const leave = h('select', { id: 'sx-without' }, [h('option', { value: '' }, 'none: use them all'),
    ...list.map((x) => h('option', { value: x.slug }, x.label))]);
  leave.addEventListener('change', () => change({ without: leave.value }, true));
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn sx-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };
  const presetButtons = presets(data).map((p) => button(`sx-preset-${p.id}`, p.label, () => {
    change({ ue4: p.inputs.ue4, um4: p.inputs.um4, dm2: p.inputs.dm2, without: '' }, true);
  }));
  const controls = h('fieldset', { class: 'sx-controls' }, [
    h('legend', {}, 'Your sterile neutrino'),
    h('div', { class: 'sx-grid' }, [...fields,
      h('div', { class: 'sx-control' }, [h('label', { for: 'sx-without' }, 'Leave out one experiment'), leave])]),
    h('div', { class: 'sx-row' }, [h('span', {}, 'Start from:'), ...presetButtons]),
  ]);

  // ------------------------------------------------------------------ the three panels
  const drawn = (id) => all.filter((e) => e.panel === id && e.drawn && !e.superseded);
  const figures = PANELS.map((id) => {
    const title = s('title', { id: `sx-t-${id}` });
    const desc = s('desc', { id: `sx-d-${id}` });
    const svg = s('svg', { class: 'sx-svg', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-labelledby': `sx-t-${id} sx-d-${id}`, 'data-export-figure': '', 'data-panel-figure': id });
    const words = h('div', { class: 'sx-words' });
    return { id, svg, title, desc, words, figure: h('figure', { class: 'sx-panel', 'data-panel': id }, [svg, words]) };
  });

  const pathOf = (segment) => `M${segment.map(([x, y]) => `${px(x).toFixed(1)} ${py(y).toFixed(1)}`).join('L')}`;
  const star = (x, y) => `M${x} ${y - 6}L${x + 1.8} ${y - 1.8}L${x + 6} ${y - 1.8}L${x + 2.6} ${y + 1.2}L${x + 3.9} ${y + 5.6}L${x} ${y + 3}L${x - 3.9} ${y + 5.6}L${x - 2.6} ${y + 1.2}L${x - 6} ${y - 1.8}L${x - 1.8} ${y - 1.8}Z`;

  function marks(e, rows) {
    const p = e.point;
    const label = (words) => s('title', {}, `${e.label}: ${words}`);
    if (p.kind === 'curve' && p.allowed) {
      return [s('path', { class: 'sx-region', d: p.segments.map(pathOf).join(''), 'data-mark': p.id }, label(`allowed region, ${p.level?.display || ''} (a hint)`))];
    }
    if (p.kind === 'best_fit') {
      return p.x.value == null ? [] : [s('path', { class: 'sx-star', d: star(px(p.x.value), py(p.y.value)), 'data-mark': p.id }, label('best fit (a hint)'))];
    }
    const row = rows.get(p.id);
    if (!row || p.excluded === 'above') return []; // a limit at maximal mixing cannot speak here
    const verdict = row.leftOut ? 'silent' : row.verdict;
    const attrs = { class: `sx-line sx-${verdict}`, 'data-mark': p.id, 'data-verdict': verdict };
    const words = label(row.leftOut ? 'left out' : row.verdict === 'silent' ? row.reason : `${row.verdict} your point, ${row.level}`);
    if (p.kind === 'curve') return [s('path', { ...attrs, d: p.segments.map(pathOf).join('') }, words)];
    const x = px(p.x);
    // One bound: a tick at its mass, or a line over the masses it is stated for; ruled out to the right.
    const [y0, y1] = Array.isArray(p.y) ? [py(p.y[0]), py(p.y[1] ?? YD[1])] : [py(p.y) + 7, py(p.y) - 7];
    const mid = (y0 + y1) / 2;
    return [s('path', { ...attrs, d: `M${x} ${y0}V${y1}M${x} ${mid}h9l-4 -3m4 3l-4 3` }, words)];
  }

  function axes() {
    const parts = [s('rect', { class: 'sx-frame', x: BOX.x, y: BOX.y, width: BOX.w, height: BOX.h })];
    for (let k = -4; k <= 0; k += 1) {
      const x = BOX.x + px(10 ** k);
      parts.push(s('path', { class: 'sx-grid-line', d: `M${x} ${BOX.y}v${BOX.h}` }),
        s('text', { class: 'sx-tick', x, y: BOX.y + BOX.h + 19, 'text-anchor': k === 0 ? 'end' : 'middle' }, k === 0 ? '1' : num(10 ** k).replace('1\u00d7', '')));
    }
    for (const v of [0.01, 0.1, 1, 10, 100]) {
      const y = BOX.y + py(v);
      parts.push(s('path', { class: 'sx-grid-line', d: `M${BOX.x} ${y}h${BOX.w}` }),
        s('text', { class: 'sx-tick', x: BOX.x - 5, y: y + 4, 'text-anchor': 'end' }, String(v)));
    }
    return parts;
  }

  function drawPanel(panel) {
    const t = PANEL_TEXT[panel.id];
    const rows = new Map(out.rows.filter((r) => r.panel === panel.id).map((r) => [r.id, r]));
    const value = out.axes[panel.id];
    const beyond = value < XD[0];
    const x = px(Math.max(XD[0], value));
    const y = py(inputs.dm2);
    const items = drawn(panel.id);
    const order = { silent: 0, allows: 1, excludes: 2 };
    const lines = items.flatMap((e) => marks(e, rows)).sort((a, b) => (order[a.dataset?.verdict] ?? -1) - (order[b.dataset?.verdict] ?? -1));
    const excluding = out.rows.filter((r) => r.panel === panel.id && r.counted && r.verdict === 'excludes');
    const allowing = out.rows.filter((r) => r.panel === panel.id && r.counted && r.verdict === 'allows');
    // The combined statement is in this panel's variable but is no line of the drawing, and it rests on disappearance data.
    const said = (r) => (r.kind === 'statement' ? `${r.label}, a statement from disappearance data and not a line drawn here` : r.label);
    const excludedBy = excluding.length ? `Excluded here by ${excluding.map(said).join(', ')}` : 'No drawn line excludes it here';
    panel.title.textContent = `${t.title}: your point and the published lines`;
    panel.desc.textContent = `Your point is at ${t.words} ${num(value)} and a mass splitting of ${num(inputs.dm2)} eV squared. ${excludedBy}.`;
    panel.svg.replaceChildren(panel.title, panel.desc,
      s('text', { class: 'sx-head', x: 6, y: 17 }, t.title),
      ...axes(),
      s('svg', { x: BOX.x, y: BOX.y, width: BOX.w, height: BOX.h, class: 'sx-area' }, [
        ...lines,
        s('path', { class: 'sx-cross', d: `M0 ${y}H${BOX.w}M${x} 0V${BOX.h}` }),
      ]),
      s('g', { class: 'sx-you', 'data-you': panel.id, 'data-x': String(value), 'data-y': String(inputs.dm2), 'data-beyond': beyond ? 'yes' : 'no' }, [
        s('circle', { class: 'sx-ring', cx: BOX.x + x, cy: BOX.y + y, r: 7 }),
        s('circle', { class: 'sx-dot', cx: BOX.x + x, cy: BOX.y + y, r: 2.5 }),
        s('title', {}, beyond ? 'Your point lies left of this drawing' : 'Your point'),
      ]),
      s('text', { class: 'sx-axis', x: BOX.x + BOX.w / 2, y: H - 14, 'text-anchor': 'middle' }, t.x),
      s('text', { class: 'sx-axis', x: 6, y: H - 14 }, '\u0394m\u00b2 (eV\u00b2)'),
    );
    panel.words.replaceChildren(...[
      h('p', { class: 'sx-value' }, ['Your point: ', h('strong', {}, `${t.x.replace(/ \(.*/, '')} = ${num(value)}`), beyond ? ' (left of this drawing)' : '']),
      h('p', { class: excluding.length ? 'sx-out' : '', 'data-excluded-by': panel.id }, `${excludedBy}.`),
      h('p', { class: 'sx-small' }, allowing.length ? `Allowed by ${allowing.map((r) => r.label).join(', ')}.` : 'No drawn line here says it is allowed.'),
      panel.id === 'muon' ? h('p', { class: 'sx-small' }, 'The point is drawn as |U\u03bc4|\u00b2. Lines printed in sin\u00b2\u03b8\u2082\u2084 are compared with sin\u00b2\u03b8\u2082\u2084 = |U\u03bc4|\u00b2 / (1 \u2212 |Ue4|\u00b2): the table says which.') : null,
      panels[panel.id].panel.warning ? h('p', { class: 'sx-warn' }, panels[panel.id].panel.warning) : null,
    ].filter(Boolean));
  }

  // ------------------------------------------------------------------ the reading
  const verdict = h('section', { class: 'sx-verdict', id: 'sx-verdict', 'aria-labelledby': 'sx-verdict-head' });
  const more = h('div', { class: 'sx-more', id: 'sx-more' });
  const paper = h('section', { class: 'sx-paper', id: 'sx-paper', 'aria-labelledby': 'sx-paper-head' });
  const names = (rows) => rows.map((r) => `${r.label}${r.level ? ` (${r.level})` : ''}`).join(', ');
  const isStart = () => ['ue4', 'um4', 'dm2', 'without'].every((key) => inputs[key] === start[key]);

  function drawVerdict() {
    const { appearance, disappearance } = out.excluders;
    const excluded = out.summary === 'excluded';
    const fit = data.best_fits.appearance;
    const combined = out.rows.find((r) => r.experiment === 'combined' && r.counted && r.verdict === 'excludes');
    verdict.dataset.summary = out.summary;
    verdict.dataset.published = isStart() ? 'yes' : 'no';
    verdict.classList.toggle('sx-is-out', excluded);
    verdict.replaceChildren(...[
      h('h3', { id: 'sx-verdict-head' }, excluded ? 'Your point is excluded by the drawn lines' : 'No drawn line excludes your point'),
      h('p', { id: 'sx-appearance' }, `Appearance searches: ${appearance.length ? `excluded by ${names(appearance)}` : 'none excludes it'}.`),
      h('p', { id: 'sx-disappearance' }, `Disappearance searches: ${disappearance.length ? `excluded by ${names(disappearance)}` : 'none excludes it'}.`),
      // The control leaves out one experiment at a time, so with one out already this is no advice.
      out.onlyExperiment ? h('p', { id: 'sx-only' }, inputs.without
        ? `With ${nameOf(inputs.without)} left out, only ${nameOf(out.onlyExperiment)} still excludes it.`
        : `Only ${nameOf(out.onlyExperiment)} stands in the way: leave it out and nothing drawn here excludes the point.`) : null,
      inputs.without ? h('p', { id: 'sx-left' }, `Left out: ${nameOf(inputs.without)}.`) : null,
    ].filter(Boolean));
    more.replaceChildren(...[
      combined?.note ? h('p', { class: 'sx-small', id: 'sx-note' }, [`The combined Daya Bay, MINOS+ and Bugey-3 verdict is ${combined.note}. `, link(combined.sources[0], 'The paper')]) : null,
      h('p', { class: 'sx-small' }, NOT_FAVOURED),
      isStart() ? h('p', { class: 'sx-start', id: 'sx-start' }, [
        `This is the point that appearance data alone prefer: \u0394m\u00b2 = ${num(fit.dm2.value)} eV\u00b2 and sin\u00b22\u03b8\u03bce = 4 |Ue4|\u00b2 |U\u03bc4|\u00b2 = ${num(out.mixings.sin22_mue)} (`,
        link(fit.dm2.sources[0], 'Dentler and others 2018, table VI'),
        `), reproduced by construction. Appearance fixes only the product of the two mixings; the split into |Ue4|\u00b2 = ${num(start.ue4)} and |U\u03bc4|\u00b2 = ${num(start.um4)} is our choice (|Ue4| = ${data.best_fits.nue_disappearance.ue4.value} is the same paper\u2019s electron-disappearance best fit).`,
      ]) : h('p', { class: 'sx-small' }, 'You have left the starting point. \u201cAppearance data\u2019s best fit\u201d brings it back.'),
    ].filter(Boolean));

    const { p_value: p, sigma } = data.tension;
    let row;
    if (!inputs.without) row = 'Leave an experiment out above to see the paper\u2019s own p-value without it, where it prints one.';
    else if (out.pg) row = `The paper\u2019s row \u201c${out.pg.label}\u201d: p = ${out.pg.display} for appearance and disappearance agreeing (reactor fluxes free).`;
    else if (inputs.without === 'icecube') row = 'The paper prints no row for DeepCore alone. Its row \u201cwithout IceCube\u201d removes IceCube\u2019s high-energy sample and keeps DeepCore\u2019s, so it is not shown here.';
    else row = `The paper prints no row without ${nameOf(inputs.without)}.`;
    paper.replaceChildren(
      h('h3', { id: 'sx-paper-head' }, 'What a real combined analysis says'),
      h('p', {}, [`Dentler and others (2018) fitted the data together: appearance and disappearance disagree at ${sigma.display} (p < ${p.display}, reactor fluxes fixed). `,
        link(p.sources[0], 'arXiv:1803.10661, abstract'), '. It is their answer for the data of 2018, not for your point.']),
      h('p', { id: 'sx-pg' }, [row, out.pg ? ' ' : '', out.pg ? link(out.pg.sources[0], 'Table VII') : null].filter(Boolean)),
    );
  }

  const doorsBody = h('div', { id: 'sx-doors' });
  function drawDoors() {
    const found = doors(data, panels, inputs);
    doorsBody.replaceChildren(found.length ? h('ul', {}, found.map((d) => h('li', { 'data-door': d.leftOut }, [
      h('strong', {}, `Without ${nameOf(d.leftOut)}: `),
      d.stillExcluding.length ? `still excluded by ${d.stillExcluding.map(nameOf).join(', ')}.` : 'nothing drawn here excludes it any more.',
    ]))) : h('p', {}, 'Nothing excludes the point, so there is no experiment to take away.'));
  }

  const hintsBody = h('ul', { id: 'sx-hints' });
  function drawHints() {
    const shown = out.hints.filter((x) => !x.superseded);
    // Two fits of one paper carry one label: the end of the record's id tells them apart.
    const twice = (x) => shown.filter((o) => o.kind === x.kind && o.label === x.label && (x.kind !== 'region')).length > 1;
    const rows = shown.map((x) => {
      const words = x.kind === 'region'
        ? `your point is ${x.inside ? 'inside' : 'outside'} the ${x.level} allowed region`
        : x.ratio === null ? `best fit at \u0394m\u00b2 = ${num(x.dm2)} eV\u00b2`
          : `best fit at ${num(x.mixing)} and \u0394m\u00b2 = ${num(x.dm2)} eV\u00b2; your mixing is ${num(x.ratio)} times that`;
      return h('li', { 'data-hint': x.id }, [h('strong', {}, twice(x) ? `${x.label} (${x.id.split('#')[1].replace(/-/g, ' ')})` : x.label), `: ${words}. `, link(x.sources[0], 'source')]);
    });
    hintsBody.replaceChildren(...rows);
  }

  const HEADS = ['Search', 'Kind', 'Your value', 'Its limit', 'Level', 'Verdict', 'Source'];
  const KIND = { electron: 'electron disappearance', appearance: 'appearance', muon: 'muon disappearance' };
  const VAR = { sin22_14: 'sin\u00b22\u03b8\u2081\u2084', sin22_mue: 'sin\u00b22\u03b8\u03bce', sin2_24: 'sin\u00b2\u03b8\u2082\u2084', um4: '|U\u03bc4|\u00b2' };
  const bodies = [h('tbody', {}), h('tbody', {})];
  const table = (id, caption, tbody) => h('div', { class: 'sx-scroll', tabindex: '0', role: 'region', 'aria-labelledby': `${id}-cap` }, h('table', { class: 'sx-table', id }, [
    h('caption', { id: `${id}-cap` }, caption),
    h('thead', {}, h('tr', {}, HEADS.map((words) => h('th', { scope: 'col' }, words)))),
    tbody,
  ]));
  const quiet = h('summary', { id: 'sx-quiet-head' });
  const tableRow = (r) => {
    const said = r.leftOut ? 'left out' : r.verdict === 'silent' ? `silent: ${r.reason}` : r.verdict;
    const limit = r.limit == null ? (r.experiment === 'combined' ? 'a statement, no number' : '\u2014')
      : `${num(r.limit)}${r.kind === 'curve' ? ' (read off the line)' : ''}`;
    const cells = [
      r.kind === 'statement' ? 'disappearance data, about appearance' : KIND[r.panel], r.value == null ? '\u2014' : `${VAR[r.variable]} = ${num(r.value)}`, limit, r.level || '\u2014', said,
    ];
    return h('tr', { 'data-row': r.id, 'data-verdict': r.verdict, 'data-counted': r.counted ? 'yes' : 'no' }, [
      h('th', { scope: 'row' }, r.label),
      ...cells.map((v, i) => h('td', { 'data-label': HEADS[i + 1], class: i === 4 ? `sx-said-${r.leftOut ? 'silent' : r.verdict}` : null }, v)),
      h('td', { 'data-label': 'Source' }, h('details', {}, [h('summary', {}, 'quote'),
        h('q', {}, r.quote), ` (${r.locator}) `, ...r.sources.flatMap((id, i) => [i ? ', ' : '', link(id, 'paper')])])),
    ]);
  };
  function drawTable() {
    const speaks = (r) => r.verdict !== 'silent';
    const rank = (r) => (r.verdict === 'excludes' ? 0 : 1) + (r.leftOut ? 2 : 0);
    const said = out.rows.filter(speaks).sort((a, b) => rank(a) - rank(b));
    const silent = out.rows.filter((r) => !speaks(r));
    bodies[0].replaceChildren(...said.map(tableRow));
    bodies[1].replaceChildren(...silent.map(tableRow));
    quiet.textContent = `Silent at this point: ${silent.length} more published searches, each with the reason`;
  }

  // ------------------------------------------------------------------ changing
  function draw() {
    out = evaluate(data, panels, inputs);
    for (const panel of figures) drawPanel(panel);
    drawVerdict();
    drawDoors();
    drawHints();
    drawTable();
    for (const { key, unit } of CONTROLS) {
      sliders[key].value = String(toStep(key, inputs[key]));
      sliders[key].setAttribute('aria-valuetext', `${inputs[key]}${unit ? ' electron volts squared' : ''}`);
      if (document.activeElement !== boxes[key]) boxes[key].value = String(inputs[key]);
    }
    leave.value = inputs.without;
    host.exportChanged();
  }

  function change(patch, atOnce = false) {
    const next = clampInputs(data, { ...inputs, ...patch });
    // The address holds only what differs from the starting point, unrounded.
    const said = Object.fromEntries(Object.entries(next).filter(([key, v]) => v !== start[key]));
    view = Object.keys(said).length ? said : null;
    read();
    for (const [key, box] of Object.entries(boxes)) if (key in patch) box.value = String(inputs[key]);
    draw();
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => {
      const by = [...out.excluders.appearance, ...out.excluders.disappearance];
      host.announce(by.length ? `Excluded by ${by.map((r) => r.label).join(', ')}.` : 'No drawn line excludes your point.');
    }, atOnce ? 0 : 600);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      address = JSON.stringify(view);
      state.patchQuietly({ sterile: view });
    }, 250);
  }

  // ------------------------------------------------------------------ taking the numbers away
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const numbers = () => downloadRows(data, panels, inputs);
  const idsOf = () => [...new Set(numbers().flatMap((r) => r.source.split(' ').filter(Boolean)))];
  const citationList = () => [
    `HEP Atlas, \u201cOne sterile neutrino, three kinds of experiment\u201d, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...idsOf().map((id, i) => `[${i + 1}] ${referenceText(sources.byId?.[id]) || id}`),
  ].join('\n');
  const bibtex = () => `${idsOf().map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    if (made.ok) return made.text.trim();
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},\n  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const csv = () => buildCsv({
    preamble: ['HEP Atlas: One sterile neutrino, three kinds of experiment', `Link: ${where()}`, `Data version: ${data.version}`,
      `Accessed: ${accessDate()}`, NOT_A_FIT, NOT_FAVOURED,
      'Appearance data\u2019s best fit is from arXiv:1803.10661; its split into the two mixings is this page\u2019s choice.'],
    header: ['section', 'name', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator'],
    rows: numbers().map((r) => [r.section, r.name, r.value, r.unit, r.source,
      r.source.split(' ').filter(Boolean).map((id) => referenceText(sources.byId?.[id])).join(' | '), r.quote, r.locator]),
  });
  const actions = h('div', { class: 'sx-row sx-actions' }, [
    button('sx-csv', 'Download the numbers (CSV)', () => downloadFile('sterile-neutrino-point.csv', csv(), 'text/csv')),
    button('sx-cite', 'Download the sources (text)', () => downloadFile('sterile-neutrino-point-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('sx-bib', 'Download BibTeX', () => downloadFile('sterile-neutrino-point.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the method, and what is left out
  const { appearance: fa, disappearance: fd } = data.formulae;
  const section = (cls, id, head, children) => h('section', { class: cls, 'aria-labelledby': id }, [h('h3', { id }, head), ...children]);
  const method = section('sx-method', 'sx-method-head', 'The method', [
    h('p', {}, ['A fourth neutrino that feels no weak force mixes a little with the other three. Appearance experiments see sin\u00b22\u03b8\u03bce = 4 |Ue4|\u00b2 |U\u03bc4|\u00b2; disappearance experiments see sin\u00b22\u03b8\u03b1\u03b1 = 4 |U\u03b14|\u00b2 (1 \u2212 |U\u03b14|\u00b2) for their own flavour \u03b1. So a muon-to-electron signal needs electrons and muons to disappear too. ',
      link(fa.sources[0], `arXiv:1803.10661, ${fa.locator.replace(/^arXiv:1803\.10661, /, '')} and ${fd.locator.replace(/^arXiv:1803\.10661, /, '')}`), '.']),
    h('p', {}, ['Each published line is read at your mass splitting, between its printed points on logarithmic axes; a limit printed at one mass is used only within 1% of it. In the muon panel |U\u03bc4| = cos\u03b8\u2081\u2084 sin\u03b8\u2082\u2084.']),
  ]);
  const omitted = section('sx-left-out', 'sx-left-head', 'What this leaves out', [h('ul', {}, [
    'The joint likelihood. Only the paper\u2019s 4.7\u03c3 is a combined answer.',
    'More than one new neutrino. Short-baseline formulae only: no CP phases, no \u03b8\u2083\u2084, no matter effects (the IceCube, MINOS+ and NOvA lines were fitted with their own assumptions about them).',
    'The other mixing in a one-mixing limit. Super-Kamiokande\u2019s |U\u03bc4|\u00b2 < 0.041 assumes |Ue4|\u00b2 = 0, and its paper (figure 9) finds less sensitivity when |Ue4|\u00b2 is free, so its verdict is least safe at large electron mixing.',
    'Near 0.01 eV\u00b2 the new splitting is only about four times the atmospheric one, and sin\u00b22\u03b8\u03bce is no longer simply the size of the appearance signal.',
    'Results published only as figures or grids (MicroBooNE 2025 among them) are silent.',
    'Limits at one mass, and bars, are never stretched to other masses; limits at maximal mixing say nothing about the mixings reachable here.',
    'The combined Daya Bay, MINOS+ and Bugey-3 statement is applied to MiniBooNE\u2019s allowed region of 2020; its paper wrote about the LSND and MiniBooNE regions of its day. The LSND region itself is not tested.',
    'MINOS+\u2019s small second region and NOvA\u2019s small low-mass regions are not drawn.',
  ].map((words) => h('li', {}, words)))]);

  const root = h('div', { class: 'sx-page' }, [
    h('p', { class: 'sx-intro' }, 'LSND and MiniBooNE reported more electron neutrinos in their muon-neutrino beams than three neutrinos account for. Could a fourth, sterile one explain it? Choose it, and see which experiments say no.'),
    controls, verdict,
    h('div', { class: 'sx-panels' }, figures.map((p) => p.figure)),
    h('p', { class: 'sx-small', id: 'sx-key' }, 'In the drawings: your point is the ring. Thick line: excludes it. Thin line: allows it. Dashed: says nothing at this mass, or left out. A line rules out what is to its right. Stars and dotted outlines are hints. Replaced results are not drawn.'),
    more, paper,
    section('sx-doors-box', 'sx-doors-head', 'If one experiment is left out', [doorsBody]),
    section('sx-hints-box', 'sx-hints-head', 'The hints', [hintsBody]),
    table('sx-table', 'Every search that says something about your point', bodies[0]),
    h('details', { class: 'sx-quiet' }, [quiet, table('sx-table-silent', 'Searches that say nothing about your point', bodies[1])]),
    actions, method, omitted,
    h('p', {}, ['The lines themselves, paper by paper: ', h('a', { href: '/atlas/view/plot/sterile-neutrinos' }, 'the sterile-neutrino plot'), '.']),
  ]);
  host.body.append(root);

  const sourced = (words, q) => h('li', {}, [`${words}: `, h('q', {}, q.quote), ` (${q.locator}) `, link(q.sources[0], 'source')]);
  host.method.append(
    h('p', {}, 'The numbers and formulas this page adds to the plot\u2019s lines, as published:'),
    h('ul', {}, [
      sourced('Appearance formula', fa), sourced('Disappearance formula', fd),
      ...Object.values(data.best_fits).flatMap((fit) => Object.entries(fit).filter(([k]) => k !== 'label').map(([k, q]) => sourced(`Best fit, ${fit.label}, ${k}`, q))),
      sourced('Tension', data.tension.p_value), sourced('Tension', data.tension.sigma),
      ...data.pg_rows.map((r) => sourced(`p-value, ${r.label}`, r)),
      ...data.combined.statements.map((r) => sourced(`${data.combined.label}, ${r.level}`, r)),
      ...data.muon_variables.map((r) => sourced(`Muon variable of ${r.point}`, r)),
    ]),
  );

  // Links inside the Atlas stay in the page.
  root.addEventListener('click', (event) => {
    const a = event.target.closest?.('a[href^="/atlas/view/"]');
    if (!a || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    ctx.navigate(state.patchFromLink(a.getAttribute('href')));
  });

  host.setExporter(() => ({
    figures: figures.map((p) => p.svg),
    layout: 'row',
    notes: [
      `Your point: |Ue4|\u00b2 = ${num(inputs.ue4)}, |U\u03bc4|\u00b2 = ${num(inputs.um4)}, \u0394m\u00b2 = ${num(inputs.dm2)} eV\u00b2${inputs.without ? `; ${nameOf(inputs.without)} left out` : ''}. Thick line: excludes it; thin: allows it; dashed: silent.`,
      NOT_A_FIT,
    ],
  }));

  draw();

  return {
    update(next) {
      const said = JSON.stringify(next.sterile ?? null);
      if (said === address) return; // only the year moved
      address = said;
      view = next.sterile ?? null;
      read();
      draw();
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(timer);
      window.clearTimeout(spoken);
    },
  };
}
