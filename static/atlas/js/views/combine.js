// combine.js — /atlas/view/combine/w-mass: "Combine the W mass with shared uncertainties" (A63).
// Tick the experiments, choose a proton-structure (PDF) set, or assume a correlation of your own;
// the page combines the results with their shared errors and puts the paper's own row beside it.
// The arithmetic is combine-model.js's; every number and its words are models/combine.json.

import { h, s } from './chart.js';
import {
  CSV_HEADER, abstractApplies, acrossSets, cleanInputs, downloadRows, evaluate, leaveOneOut, rhoRange, verdict,
} from './combine-model.js';
import { pText } from './agree-model.js';
import * as state from '../state.js';
import { isPlainClick, routeHref } from '../address.js';
import { quoteView } from '../tex.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';

const CSS_HREF = '/atlas/combine.css';
export const TITLE = 'Combine the W mass with shared uncertainties';
export const BADGE = 'Combination made on this page, not the published fit';

function styles() {
  if (document.querySelector(`link[href="${CSS_HREF}"]`)) return Promise.resolve();
  return new Promise((resolve) => {
    const link = h('link', { rel: 'stylesheet', href: CSS_HREF });
    link.addEventListener('load', resolve);
    link.addEventListener('error', resolve);
    document.head.append(link);
  });
}

const external = (url, words) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, words);
const one = (x) => x.toFixed(1);
const signed = (x) => `${x >= 0.05 ? '+' : x <= -0.05 ? '−' : ''}${Math.abs(x).toFixed(1)}`;
const percent = (w) => `${(w * 100).toFixed(w < 0.095 ? 1 : 0)} %`;
const probability = (p) => (p === null ? 'none' : `${pText(p)}${p >= 0.001 && p <= 0.995 ? ` (${(p * 100).toFixed(p < 0.1 ? 1 : 0)} %)` : ''}`);
const two = (x) => `${x < 0 ? '−' : ''}${Math.abs(x).toFixed(2)}`;

/** The address keys, as the model's inputs. */
const rawOf = (view) => ({
  experiments: view?.cw1 ? view.cw1.split(',') : undefined,
  pdfSet: view?.cw2,
  rho: view?.cw3 ?? null,
  scale: view?.cw4 === '1',
});

export async function mount(ctx) {
  const { host, loader } = ctx;
  host.setTitle(TITLE);
  if (ctx.arg !== 'w-mass') {
    host.fail('There is no such page. “Combine the W mass” is at /atlas/view/combine/w-mass.');
    return null;
  }
  let facts;
  let sources;
  try {
    [facts, sources] = await Promise.all([loader.getCombine(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const unit = facts.unit;
  const all = facts.experiments.map((e) => e.id);
  const labelOf = (id) => facts.experiments.find((e) => e.id === id).label;
  const sourceOf = (id) => sources.byId?.[id];
  const rule = (id) => facts.rules.find((r) => r.id === id);
  const appLink = (slug, words) => {
    const route = { type: 'view', slug };
    const link = h('a', { href: routeHref(route) }, words);
    link.addEventListener('click', (event) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      ctx.navigate({ entity: route });
    });
    return link;
  };

  let view = ctx.combineView ?? null;
  let written = JSON.stringify(view);
  let now;

  host.setSubtitle(h('span', { class: 'cw-badge', id: 'cw-badge' }, BADGE));

  // ------------------------------------------------------------------ the controls
  const boxes = new Map(all.map((id) => {
    const box = h('input', { type: 'checkbox', id: `cw-x-${id}`, 'data-id': id });
    box.addEventListener('change', () => {
      const ids = all.filter((x) => boxes.get(x).checked);
      if (!ids.length) {
        box.checked = true;
        host.announce('At least one result must stay ticked.');
        return;
      }
      change({ cw1: ids.length === all.length ? null : ids.join(',') });
    });
    return [id, box];
  }));
  const set = h('select', { id: 'cw-set' }, facts.pdf_sets.map((name) => h('option', { value: name }, name === facts.default_set ? `${name} (the study’s choice)` : name)));
  set.addEventListener('change', () => change({ cw2: set.value === facts.default_set ? null : set.value }));
  const assume = h('input', { type: 'checkbox', id: 'cw-assume' });
  const slider = h('input', { type: 'range', id: 'cw-rho', step: '0.01', max: '1', min: '-1', 'aria-describedby': 'cw-rho-note' });
  const rhoOut = h('output', { class: 'cw-num', id: 'cw-rho-text', for: 'cw-rho' });
  const rhoNote = h('p', { class: 'cw-note', id: 'cw-rho-note' });
  assume.addEventListener('change', () => change({ cw3: assume.checked ? '0' : null }));
  slider.addEventListener('input', () => change({ cw3: String(Number(Number(slider.value).toFixed(2))) }));
  const scaleBox = h('input', { type: 'checkbox', id: 'cw-scale' });
  scaleBox.addEventListener('change', () => change({ cw4: scaleBox.checked ? '1' : null }));
  const action = (id, words, run) => {
    const button = h('button', { type: 'button', class: 'text-btn cw-btn', id }, words);
    button.addEventListener('click', run);
    return button;
  };
  const reset = action('cw-reset', 'Published case', () => change({ cw1: null, cw2: null, cw3: null, cw4: null }));

  const controls = h('div', { class: 'cw-controls' }, [
    h('fieldset', {}, [h('legend', {}, 'Experiments in the combination'),
      h('div', { class: 'cw-row' }, all.map((id) => h('label', { class: 'cw-check' }, [boxes.get(id), ` ${labelOf(id)}`])))]),
    h('fieldset', {}, [h('legend', {}, 'The shared uncertainty'),
      h('label', { class: 'cw-field' }, ['Proton-structure (PDF) set', set]),
      h('label', { class: 'cw-check' }, [assume, ' Assume one correlation of my own']),
      h('div', { class: 'cw-row cw-slider' }, [h('label', { for: 'cw-rho' }, 'Correlation of PDF errors'), slider, rhoOut]),
      rhoNote,
      h('label', { class: 'cw-check' }, [scaleBox, ' Enlarge the error by √(χ²/ndof) if it exceeds 1']),
      h('div', { class: 'cw-row' }, [reset]),
    ]),
  ]);

  // ------------------------------------------------------------------ result, picture, tables
  const result = h('section', { class: 'cw-result', 'aria-label': 'Result' });
  const paper = h('section', { class: 'cw-paper-box', 'aria-label': 'The paper’s combination' });
  const svg = s('svg', { class: 'cw-svg', role: 'img', 'aria-labelledby': 'cw-svg-title cw-svg-desc', 'data-export-figure': '' });
  const figure = h('figure', { class: 'cw-figure' }, [svg, h('p', { class: 'cw-note' },
    'Thin line: total error. Thick line: its proton-structure part, the part experiments can share. Faint: not ticked. Band: the combination made here. Dashed line: the paper’s, where it prints one.')]);

  const table = (id, caption, heads) => {
    const body = h('tbody', {});
    const el = h('table', { class: 'cw-table', id }, [
      h('caption', { id: `${id}-caption` }, caption),
      h('thead', {}, h('tr', {}, heads.map((t) => h('th', { scope: 'col' }, t)))),
      body,
    ]);
    const wrap = h('div', { class: 'cw-scroll', tabindex: '0', role: 'region', 'aria-labelledby': `${id}-caption` }, el);
    const fill = (rows) => body.replaceChildren(...rows.map(([key, cells, attrs = {}]) => h('tr', { 'data-row': key, ...attrs }, [
      h('th', { scope: 'row' }, cells[0]),
      ...cells.slice(1).map((v, i) => h('td', { 'data-label': heads[i + 1] }, v)),
    ])));
    return { wrap, fill, el };
  };
  const inputs = table('cw-inputs', 'The five results as the study uses them, under the chosen set', ['Experiment', `Value (${unit})`, `Total error (${unit})`, `PDF part (${unit})`, 'Weight', 'Pull (σ)']);
  const sets = table('cw-sets', 'The same choice under each PDF set', ['PDF set', `Mass here (${unit})`, `Error (${unit})`, 'χ² / ndof', 'Probability', 'The paper’s row']);
  const without = table('cw-without', 'Each ticked experiment left out in turn', ['Left out', `Mass (${unit})`, `Error (${unit})`, 'χ² / ndof', 'Probability']);
  const setNotes = h('div', { id: 'cw-set-notes' });
  /** The tables follow the visitor's assumption and scaling, so their captions say so. */
  const caption = (t, words) => {
    const extra = [now.assumption ? 'your assumed correlation' : '', now.inputs.scale ? 'errors enlarged where χ² exceeds the degrees of freedom' : ''].filter(Boolean);
    t.el.caption.textContent = `${words}${extra.length ? ` (${extra.join('; ')})` : ''}`;
  };
  const matrixHost = h('div', { class: 'cw-scroll', tabindex: '0', role: 'region', 'aria-label': 'Correlation of the PDF errors' });

  // ------------------------------------------------------------------ drawing the numbers
  const meanText = (r) => `${one(r.mean)} ± ${one(r.quoted)} ${unit}`;
  const enlarged = (r) => (r.inputs.scale && r.factor > 1 ? `, error enlarged ${r.factor.toFixed(2)} times` : '');
  const chiText = (r) => (r.ndof ? `${one(r.chi2)} / ${r.ndof}` : 'none');
  const has = (r, group) => r.ids.some((id) => facts.experiments.find((e) => e.id === id).group === group);

  function paperRow(r) {
    const { row, table: where, label } = r.published;
    const src = sourceOf(row.sources[0]);
    return h('div', { class: 'cw-published', id: 'cw-published' }, [
      h('p', {}, ['The paper’s own combination (', `${label}, ${where}`, '): ',
        h('strong', { class: 'cw-num' }, `${one(row.value)} ± ${one(row.error)} ${unit}`),
        `, of which ${one(row.pdf)} ${unit} is the proton-structure part; χ² ${row.chi2}, probability ${row.p} %. `, src?.url ? external(src.url, 'arXiv:2308.09417') : null]),
      h('p', { id: 'cw-gap' }, `This page minus the paper: ${signed(r.gap.value)} ${unit} in the mass, ${signed(r.gap.error)} ${unit} in the error before any scaling.`),
      has(r, 'atlas') && has(r, 'tevatron') && r.gap.error < -0.2 ? h('p', { class: 'cw-note', id: 'cw-why' },
        'The smaller error here is in the proton-structure part, where ATLAS meets the Tevatron experiments: this page gives ATLAS one averaged correlation with them, while the paper combines its separate fits and channels, and it does not print enough to close the gap.') : null,
      row.note ? h('p', { class: 'cw-warn', id: 'cw-rownote' }, `About the printed row: ${row.note}`) : null,
      abstractApplies(facts, r) ? h('p', { id: 'cw-abstract' }, `The paper’s abstract gives ${facts.abstract_without_cdf.p} % without CDF; its Table 17 prints ${row.p} %.`) : null,
      h('details', {}, [h('summary', {}, 'The paper’s line'), quoteView(row.quote), h('p', { class: 'cw-note' }, row.locator)]),
    ]);
  }

  function resultBlock(r) {
    const stat = (name, value, id) => h('div', {}, [h('dt', {}, name), h('dd', { id, class: 'cw-num' }, value)]);
    const out = [
      h('p', { class: 'cw-what' }, `${BADGE}: ${r.ids.length} result${r.ids.length > 1 ? 's' : ''}, PDF set ${r.inputs.pdfSet}${enlarged(r)}`),
      r.assumption ? h('p', { class: 'cw-assumption', id: 'cw-assumption' }, [h('strong', {}, 'ASSUMPTION'), ` Correlation ${two(r.inputs.rho)}: your assumption, not the published one.`]) : null,
      h('p', { class: 'cw-mean', id: 'cw-mean' }, `mW = ${meanText(r)}`),
      h('p', { class: 'cw-verdict', id: 'cw-verdict' }, verdict(r)),
      h('dl', { class: 'cw-stats' }, [
        stat('χ² / degrees of freedom', chiText(r), 'cw-chi2'),
        stat('Probability (p-value)', probability(r.p), 'cw-p'),
        stat('PDF part of the error', `${one(r.pdf)} ${unit}`, 'cw-pdf'),
        stat('Ignoring every correlation', `${one(r.simple.mean)} ± ${one(r.simple.error)} ${unit}`, 'cw-simple'),
      ]),
    ];
    return out;
  }

  /** Under the picture: the scaling's warning, and the paper's own row beside what was made here. */
  function paperBlock(r) {
    const out = [];
    if (r.inputs.scale) {
      const scale = rule('scale');
      out.push(h('div', { class: 'cw-warn', id: 'cw-scaled' }, [
        h('p', {}, r.factor > 1 ? `Error enlarged by ${r.factor.toFixed(2)}, from ${one(r.error)} ${unit}. The paper calls this scaling unlikely to be right for these measurements.`
          : 'χ² is not above the degrees of freedom, so nothing is enlarged. The paper calls this scaling unlikely to be right for these measurements.'),
        h('details', {}, [h('summary', {}, 'The paper’s words'), quoteView(scale.quote), h('p', { class: 'cw-note' }, scale.locator)]),
      ]));
    }
    if (r.published) out.push(paperRow(r));
    else {
      out.push(h('p', { class: 'cw-note', id: 'cw-nopublished' }, r.assumption
        ? 'The paper has no row for an assumed correlation.' : 'The paper prints no combination of exactly these experiments.'));
    }
    return out;
  }

  // ------------------------------------------------------------------ the picture
  const narrow = window.matchMedia('(max-width: 600px)');
  function drawFigure(r) {
    const thin = narrow.matches;
    const W = thin ? 340 : 760;
    const L = thin ? 96 : 130;
    const R = thin ? 46 : 64;
    const ROW = 30;
    const rows = r.entries.map((e) => ({ key: e.id, name: e.label, value: e.value, error: e.error, pdf: e.pdf, on: e.included, side: e.included ? percent(e.weight) : 'out' }));
    rows.push({ key: 'here', name: 'This page', value: r.mean, error: r.quoted, pdf: r.pdf, on: true, side: '', cls: 'cw-here' });
    if (r.published) rows.push({ key: 'paper', name: 'The paper', value: r.published.row.value, error: r.published.row.error, pdf: r.published.row.pdf, on: true, side: '', cls: 'cw-paper' });
    const H = 22 + rows.length * ROW + 40;
    // The axis holds every result of every set, so changing the set moves marks, not the scale.
    const marks = facts.pdf_sets.flatMap((name) => all.flatMap((id) => {
      const node = facts.values[id][id === 'lep' ? 'all' : name];
      return [node.value - node.error, node.value + node.error];
    }));
    marks.push(r.mean - r.quoted, r.mean + r.quoted);
    const lo = Math.floor((Math.min(...marks) - 4) / 10) * 10;
    const hi = Math.ceil((Math.max(...marks) + 4) / 10) * 10;
    const x = (v) => L + ((W - L - R) * (v - lo)) / (hi - lo);
    const base = 22 + rows.length * ROW;
    const parts = [
      s('title', { id: 'cw-svg-title' }, `W mass: the results and their combination, ${meanText(r)}`),
      s('desc', { id: 'cw-svg-desc' }, `${r.ids.length} of 5 results combined with the ${r.inputs.pdfSet} set. ${verdict(r)} The same numbers are in the tables below.`),
      s('text', { x: W - 2, y: 14, class: 'cw-tick', 'text-anchor': 'end' }, 'weight'),
      s('rect', { class: 'cw-band', x: x(r.mean - r.quoted), y: 20, width: Math.max(1, x(r.mean + r.quoted) - x(r.mean - r.quoted)), height: base - 20 }),
      s('line', { class: 'cw-avg', x1: x(r.mean), x2: x(r.mean), y1: 20, y2: base }),
    ];
    if (r.published) parts.push(s('line', { class: 'cw-ref', x1: x(r.published.row.value), x2: x(r.published.row.value), y1: 20, y2: base }));
    rows.forEach((row, i) => {
      const y = 22 + i * ROW + ROW / 2;
      parts.push(s('g', { class: `cw-mark${row.on ? '' : ' is-off'} ${row.cls || ''}`, 'data-id': row.key }, [
        s('text', { x: 2, y: y + 4 }, thin ? row.name.replace(/ \(.*\)/, '') : row.name),
        s('line', { class: 'cw-bar', x1: x(row.value - row.error), x2: x(row.value + row.error), y1: y, y2: y }),
        ...[-1, 1].map((d) => s('line', { class: 'cw-bar', x1: x(row.value + d * row.error), x2: x(row.value + d * row.error), y1: y - 5, y2: y + 5 })),
        row.pdf ? s('line', { class: 'cw-shared', x1: x(row.value - row.pdf), x2: x(row.value + row.pdf), y1: y, y2: y }) : null,
        s('circle', { class: 'cw-dot', cx: x(row.value), cy: y, r: 4.5 }),
        s('text', { x: W - 2, y: y + 4, 'text-anchor': 'end' }, row.side),
      ]));
    });
    parts.push(s('line', { class: 'cw-axis', x1: L, x2: W - R, y1: base, y2: base }));
    const step = [10, 20, 25, 50, 100, 200].find((k) => (hi - lo) / k <= (thin ? 3 : 7)) || 500;
    for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) {
      parts.push(s('line', { class: 'cw-axis', x1: x(t), x2: x(t), y1: base, y2: base + 4 }));
      parts.push(s('text', { class: 'cw-tick', x: x(t), y: base + 17, 'text-anchor': 'middle' }, String(t)));
    }
    parts.push(s('text', { class: 'cw-tick', x: W - R, y: H - 4, 'text-anchor': 'end' }, `W boson mass (${unit})`));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren(...parts);
  }

  // ------------------------------------------------------------------ drawing it all
  function draw() {
    const raw = rawOf(view);
    now = evaluate(facts, raw);
    const { inputs: i } = now;
    for (const [id, box] of boxes) box.checked = i.experiments.includes(id);
    set.value = i.pdfSet;
    scaleBox.checked = i.scale;

    const range = rhoRange(facts, i.experiments);
    const asked = view?.cw3 != null && view.cw3 !== '' && Number.isFinite(Number(view.cw3)) ? Number(view.cw3) : null;
    assume.checked = asked !== null;
    assume.disabled = !range;
    slider.disabled = !range || asked === null;
    slider.min = String(range ? range[0] : -1);
    slider.value = String(i.rho ?? 0);
    const words = i.rho === null ? 'published' : two(i.rho);
    rhoOut.textContent = words;
    slider.setAttribute('aria-valuetext', i.rho === null ? 'the published correlations' : `${words}, no unit`);
    if (!range) rhoNote.textContent = 'This changes nothing unless two of these are ticked: CDF or D0, ATLAS, LHCb. LEP shares no error.';
    else if (i.rho !== null && asked !== i.rho) rhoNote.textContent = `The link or your earlier choice asked for ${two(asked)}. With these experiments the value can only run from ${two(range[0])} to 1, so ${two(i.rho)} is used.`;
    else rhoNote.textContent = `One number between the Tevatron, ATLAS and LHCb; with these experiments it can run from ${two(range[0])} to 1${range[0] > -1 ? ' (all three cannot each be fully opposite to the other two)' : ''}. CDF with D0 stays 1.`;

    result.replaceChildren(...resultBlock(now).filter(Boolean));
    paper.replaceChildren(...paperBlock(now));
    drawFigure(now);

    inputs.fill(now.entries.map((e) => [e.id, [
      h('label', { class: 'cw-name', for: `cw-x-${e.id}` }, e.label),
      one(e.value), one(e.error), e.id === 'lep' ? 'none shared' : one(e.pdf), e.included ? percent(e.weight) : 'not ticked',
      e.pull === null ? '—' : `${e.pull >= 0 ? '+' : '−'}${Math.abs(e.pull).toFixed(2)}`,
    ], { class: e.included ? '' : 'is-off' }]));
    caption(sets, 'The same choice under each PDF set');
    caption(without, 'Each ticked experiment left out in turn');
    const each = acrossSets(facts, raw);
    setNotes.replaceChildren(...each.filter((r) => r.published?.row.note)
      .map((r) => h('p', { class: 'cw-note' }, `Note on the paper’s ${r.inputs.pdfSet} row: ${r.published.row.note}`)));
    sets.fill(each.map((r) => [r.inputs.pdfSet, [
      r.inputs.pdfSet, one(r.mean), one(r.quoted), chiText(r), probability(r.p),
      r.published ? `${one(r.published.row.value)} ± ${one(r.published.row.error)}, χ² ${r.published.row.chi2}, ${r.published.row.p} %${r.published.row.note ? ' (see note)' : ''}` : 'none printed',
    ], r.inputs.pdfSet === i.pdfSet ? { class: 'is-on', 'aria-current': 'true' } : {}]));
    const left = leaveOneOut(facts, raw);
    without.wrap.hidden = !left.length;
    without.fill(left.map(({ left: id, result: r }) => [id, [labelOf(id), one(r.mean), one(r.quoted), chiText(r), probability(r.p)]]));
    matrixHost.replaceChildren(h('table', { class: 'cw-matrix', id: 'cw-matrix' }, [
      h('caption', {}, `Correlation of the PDF errors used${now.assumption ? ' (your assumption)' : ''}`),
      h('thead', {}, h('tr', {}, [h('td', {}), ...now.ids.map((id) => h('th', { scope: 'col' }, labelOf(id).replace(/ \(.*\)/, '')))])),
      h('tbody', {}, now.ids.map((a, row) => h('tr', {}, [h('th', { scope: 'row' }, labelOf(a).replace(/ \(.*\)/, '')), ...now.correlation[row].map((v) => h('td', { class: 'cw-num' }, two(v)))]))),
    ]));
    host.exportChanged();
  }

  let spoken = 0;
  function change(patch) {
    const next = { ...(view || {}), ...patch };
    for (const key of Object.keys(next)) if (next[key] == null) delete next[key];
    view = Object.keys(next).length ? next : null;
    written = JSON.stringify(view);
    state.patchQuietly({ combineView: view });
    draw();
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => host.announce(`Combined W mass ${meanText(now)}${now.assumption ? ', with your assumed correlation' : ''}. ${verdict(now)}`), 500);
  }

  // ------------------------------------------------------------------ taking it away
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const rowsNow = () => downloadRows(facts, rawOf(view), sources.byId || {});
  const usedSources = () => [...new Set(rowsNow().flatMap((row) => (row.source_id ? String(row.source_id).split(' ') : [])))];
  const csv = () => buildCsv({
    preamble: [`HEP Atlas: ${TITLE}`, `Link: ${where()}`, `Accessed: ${accessDate()}`,
      'Outputs are this page’s combination, not the published fit. Published rows carry the paper’s own words.'],
    header: CSV_HEADER,
    rows: rowsNow().map((row) => CSV_HEADER.map((k) => row[k])),
  });
  const reference = (src) => (src?.reference?.arxiv ? `arXiv:${src.reference.arxiv}` : src?.url);
  const citationList = () => [
    `HEP Atlas, “${TITLE}”, ${where()}, accessed ${accessDate()}. ${BADGE}. Values from:`,
    ...usedSources().map((id, i) => `[${i + 1}] ${sourceOf(id)?.title || id}, ${reference(sourceOf(id)) || ''}`),
  ].join('\n');
  const bibtex = () => `${usedSources().map((id) => {
    const src = sourceOf(id) || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    return made.ok ? made.text.trim() : `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const actions = h('div', { class: 'cw-row cw-actions' }, [
    action('cw-csv', 'Download the numbers (CSV)', () => downloadFile('combine-w-mass.csv', csv(), 'text/csv')),
    action('cw-cite', 'Download the sources (text)', () => downloadFile('combine-w-mass-sources.txt', `${citationList()}\n`, 'text/plain')),
    action('cw-bib', 'Download BibTeX', () => downloadFile('combine-w-mass.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the method, and what is left out
  const study = sourceOf(rule('covariance').sources[0]);
  const method = h('section', { class: 'cw-method', 'aria-labelledby': 'cw-method-head' }, [
    h('h3', { id: 'cw-method-head' }, 'The method'),
    h('p', { class: 'cw-formula' }, 'w = V⁻¹1 / (1ᵀV⁻¹1),  mW = Σ wᵢ xᵢ,  σ² = 1 / (1ᵀV⁻¹1),  χ² = rᵀV⁻¹r with rᵢ = xᵢ − mW'),
    h('p', {}, ['In words: V holds each result’s error squared, and for two results the part of their proton-structure errors that moves together (correlation × PDF error × PDF error). The weights make the error of the average as small as it can be; a result that repeats what others already say gets less. ',
      study?.url ? external(study.url, 'The study’s combination (arXiv:2308.09417)') : null, '.']),
  ]);
  const simplified = h('section', { class: 'cw-simplified', 'aria-labelledby': 'cw-simplified-head' }, [
    h('h3', { id: 'cw-simplified-head' }, 'What is simplified'),
    h('ul', {}, [
      h('li', {}, 'Each experiment is one number here; the paper combines its separate fits and channels first.'),
      h('li', {}, 'ATLAS has one correlation with each other experiment here: the mean of the W+ and W− values the paper’s figures print. It is an approximation.'),
      h('li', {}, 'The inputs are the study’s values, moved to one common model and PDF set, not the numbers the experiments published.'),
    ]),
  ]);
  const omitted = h('section', { class: 'cw-left', 'aria-labelledby': 'cw-left-head' }, [
    h('h3', { id: 'cw-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'Correlations other than the proton-structure ones, such as the paper’s QED and other modelling terms.',
      'The separate W+, W−, electron and muon fits, and their own χ².',
      'Correlations between PDF sets: one set is used at a time.',
      'Results newer than the study: ATLAS 2024, which replaces the 2017 value used here, and CMS 2024.',
      'The correlations are read from the paper’s figures, which print two decimals.',
    ].map((line) => h('li', {}, line))),
  ]);

  const root = h('div', { class: 'cw-page' }, [
    h('p', { class: 'cw-intro' }, ['Experiments that measure the W mass lean on the same knowledge of what is inside a proton, so their errors move together. Change which results go in and how strongly they are linked. It opens on the published case. ',
      appLink('agree/w-mass', 'The experiments’ own published values, averaged as if independent'), '.']),
    result, controls, figure, paper,
    inputs.wrap, sets.wrap, setNotes, without.wrap, matrixHost,
    actions, method, simplified, omitted,
  ]);
  host.body.append(root);

  host.method.append(
    h('p', {}, 'The rules, in the paper’s words:'),
    h('ul', {}, facts.rules.map((r) => h('li', {}, [
      h('strong', {}, `${r.title}: `), h('span', {}, r.formula),
      h('details', {}, [h('summary', {}, 'Source'), quoteView(r.quote), h('p', { class: 'cw-note' }, [r.locator, '. ', ...r.sources.map((id) => (sourceOf(id)?.url ? external(sourceOf(id).url, sourceOf(id).title) : id))])]),
    ]))),
    h('p', {}, 'Every number used, with its words, is in the downloaded file.'),
  );

  host.setExporter(() => ({
    figures: [svg],
    notes: [
      `${BADGE}: ${meanText(now)}, PDF set ${now.inputs.pdfSet}${enlarged(now)}.${now.assumption ? ` ASSUMPTION: correlation ${two(now.inputs.rho)}, not the published one.` : ''}`,
      `Inputs from arXiv:2308.09417. ${where()}`,
    ],
  }));

  const onNarrow = () => drawFigure(now);
  narrow.addEventListener('change', onNarrow);
  draw();

  return {
    update(next) {
      const said = JSON.stringify(next.combineView ?? null);
      if (said === written) return;
      written = said;
      view = next.combineView ?? null;
      draw();
    },
    destroy() {
      narrow.removeEventListener('change', onNarrow);
      window.clearTimeout(spoken);
    },
  };
}
