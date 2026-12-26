// double-beta-reach.js — /atlas/view/double-beta-reach: change the isotope, size, background and
// resolution of a search for neutrinoless double-beta decay and see the half-life it reaches. The
// physics is double-beta-reach-model.js's; every constant and published figure is in
// models/double-beta-reach.json (A51), the observed limits in the double-beta-decay plot. SVG and
// HTML only.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import { filledBundle } from './plot-model.js';
import {
  CRITERIA, RANGES, atlasLimits, atlasRows, caseInputs, changesFrom, compute, curve, downloadRows,
  inputsOf, isotopeOf, marks, matchingCase, published, sci,
} from './double-beta-reach-model.js';

const CSS_HREF = '/atlas/double-beta-reach.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const PLOT = '/atlas/view/plot/double-beta-decay';
// Where the page warns (its own choice of thresholds, not a published one).
const WEAK_SIGNAL = 0.01;  // signal below a hundredth of the background (CUORE, a real count, needs 9%)
const WIDE_FWHM = 30;      // keV: a flat background is a poor description; further up the two-neutrino decay leaks in
const NUMBERS = [
  { key: 'exposure', label: 'Exposure: mass × time (kg yr)', unit: 'kg yr', log: true },
  { key: 'background', label: 'Background index (counts per keV, kg and year)', unit: 'counts per keV per kg per year', log: true },
  { key: 'fwhm', label: 'Energy resolution, full width at half maximum (keV)', unit: 'keV', log: true },
  { key: 'efficiency', label: 'Signal efficiency (%)', unit: 'per cent', log: false },
];
const CRITERION_WORDS = { limit: '90% limit if nothing is there', discovery: '3σ discovery' };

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

// The logarithmic sliders run over 1000 steps of their range.
const toStep = (key, value) => Math.round((1000 * Math.log(value / RANGES[key][0])) / Math.log(RANGES[key][1] / RANGES[key][0]));
const fromStep = (key, n) => Number((RANGES[key][0] * (RANGES[key][1] / RANGES[key][0]) ** (n / 1000)).toPrecision(3));
// What a number box shows: a very small number as 2.203e-5, which fits the box and can be typed back.
const typed = (value) => (value < 1e-4 ? value.toExponential() : String(value));
const percent = (x) => `${Number(x.toPrecision(x >= 100 ? 3 : 2))}%`;
const referenceText = (source) => {
  if (!source) return '';
  const r = source.reference || {};
  return [source.title, source.publisher, r.arxiv && `arXiv:${r.arxiv}`, r.doi && `doi:${r.doi}`, source.url].filter(Boolean).join('. ');
};

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail('There is no such page. “How big, how clean” is at /atlas/view/double-beta-reach.');
    return null;
  }
  let data;
  let sources;
  let plot;
  try {
    [data, sources, plot] = await Promise.all([loader.getDoubleBetaReach(), loader.getSources(), loader.getPlot('double-beta-decay'), styles()]);
    plot = filledBundle(plot); // the build packs plot files
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  let view = ctx.dbReach ?? null;
  let address = JSON.stringify(view);
  let inputs = inputsOf(data, view);
  let result;
  let timer = 0;
  let spoken = 0;
  let frame = 0;
  let width = 640;
  let destroyed = false;

  host.setTitle('How big, how clean: a double-beta experiment');
  host.setSubtitle(h('span', { class: 'db-badge', id: 'db-badge' }, 'Counting estimate, not the collaboration’s fit.'));

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn db-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };

  // ------------------------------------------------------------------ controls
  const caseSelect = h('select', { id: 'db-case' }, [
    ...data.cases.map((c) => h('option', { value: c.id }, c.label)),
    h('option', { value: 'own', disabled: true }, 'Your own experiment'),
  ]);
  const isotope = h('select', { id: 'db-isotope' }, data.isotopes.map((i) => h('option', { value: i.id }, i.label)));
  const criterion = h('select', { id: 'db-criterion' }, CRITERIA.map((c) => h('option', { value: c }, CRITERION_WORDS[c])));
  const select = (label, el) => h('div', { class: 'db-control' }, [h('label', { for: el.id }, label), el]);
  const numbers = NUMBERS.map((n) => {
    const [low, high] = RANGES[n.key];
    const range = h('input', { type: 'range', id: `db-${n.key}`, min: n.log ? 0 : low, max: n.log ? 1000 : high, step: 1, 'aria-label': n.label });
    const box = h('input', { type: 'number', id: `db-${n.key}-box`, min: low, max: high, step: 'any', inputmode: 'decimal', 'aria-label': `${n.label}, typed` });
    range.addEventListener('input', () => change({ [n.key]: n.log ? fromStep(n.key, Number(range.value)) : Number(range.value) }));
    box.addEventListener('change', () => { if (box.value !== '') change({ [n.key]: Number(box.value) }, true); box.value = typed(inputs[n.key]); });
    return { ...n, range, box, row: h('div', { class: 'db-control' }, [h('label', { for: range.id }, n.label), range, box]) };
  });
  caseSelect.addEventListener('change', () => change(caseInputs(data, caseSelect.value).inputs, true));
  isotope.addEventListener('change', () => change({ isotope: isotope.value }, true));
  criterion.addEventListener('change', () => change({ criterion: criterion.value }, true));
  const reset = button('db-reset', 'Back to the published case', () => change(caseInputs(data, data.start).inputs, true));
  const caseNote = h('p', { class: 'db-note', id: 'db-case-note' });
  const controls = h('fieldset', { class: 'db-controls' }, [h('legend', {}, 'Your experiment'),
    select('Start from a published one', caseSelect), caseNote,
    select('Isotope that might decay', isotope), ...numbers.map((n) => n.row),
    select('What counts as reaching a half-life', criterion), reset]);

  // ------------------------------------------------------------------ what comes out
  const answer = h('div', { class: 'db-answer', id: 'db-answer' });
  const factsList = h('dl', { class: 'db-facts', id: 'db-facts' });
  const reading = h('div', { id: 'db-reading' });
  const title = s('title', { id: 'db-svg-title' });
  const desc = s('desc', { id: 'db-svg-desc' });
  const svg = s('svg', { class: 'db-svg', id: 'db-chart', role: 'img', 'aria-labelledby': 'db-svg-title db-svg-desc', 'data-export-figure': '' });
  const key = h('ul', { class: 'db-key' }, ['Thick line: this counting estimate', 'Long dashes: if there were no background',
    'Dots: square-root growth, many background counts', 'Large round mark: your experiment', 'Numbered dot: published, by counting',
    'Numbered diamond: published, from a fit', 'Amber line: strongest limit observed by one experiment'].map((words) => h('li', {}, words)));
  const figure = h('figure', { class: 'db-figure' }, [svg, key]);

  function table(id, caption, heads) {
    const body = h('tbody', {});
    const wrap = h('div', { class: 'db-scroll', tabindex: '0', role: 'region', 'aria-labelledby': `${id}-caption` },
      h('table', { class: 'db-table', id }, [h('caption', { id: `${id}-caption` }, caption),
        h('thead', {}, h('tr', {}, heads.map((words) => h('th', { scope: 'col' }, words)))), body]));
    const fill = (rows) => body.replaceChildren(...rows.map(([attrs, head, ...cells]) => h('tr', attrs, [
      h('th', { scope: 'row' }, head), ...cells.map((cell, i) => h('td', { 'data-label': heads[i + 1] }, cell))])));
    return { wrap, fill };
  }
  const reachTable = table('db-reach', 'Your experiment at other sizes (the thick line as numbers)',
    ['Exposure', 'Half-life reached', 'Background counts']);
  const markTable = table('db-marks', 'Published half-lives for this isotope (the numbered marks)',
    ['Mark and experiment', 'Published', 'Kind', 'Exposure', 'This page, same inputs', 'Difference']);
  const limitTable = table('db-limits', 'Observed limits for this isotope in the Atlas, each from one experiment', ['Result', 'Half-life at least', 'Source']);

  // ------------------------------------------------------------------ the drawing
  function draw(points, list, limits) {
    const W = width; const H = W < 500 ? 360 : 430;
    const L = 52; const R = 12; const T = 26; const B = 44;
    const xs = RANGES.exposure.map(Math.log10);
    const seen = [...points.map((p) => p.halfLife), result.halfLife, ...list.map((m) => m.fact.value), ...limits.slice(0, 1).map((p) => p.value)];
    const low = Math.floor(Math.log10(Math.min(...seen)));
    const high = Math.ceil(Math.log10(Math.max(...seen)) + 0.1);
    const x = (v) => L + ((Math.log10(v) - xs[0]) / (xs[1] - xs[0])) * (W - L - R);
    const y = (v) => T + ((high - Math.log10(v)) / (high - low)) * (H - T - B);
    const path = (field) => points.filter((p) => Number.isFinite(p[field]))
      .map((p, i) => `${i ? 'L' : 'M'} ${x(p.exposure).toFixed(1)} ${y(p[field]).toFixed(1)}`).join(' ');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const parts = [title, desc, s('clipPath', { id: 'db-clip' }, s('rect', { x: L, y: T, width: W - L - R, height: H - T - B }))];
    for (let d = xs[0]; d <= xs[1]; d += 1) {
      parts.push(s('line', { class: 'db-grid', x1: x(10 ** d), x2: x(10 ** d), y1: T, y2: H - B }),
        s('text', { x: x(10 ** d), y: H - B + 17, 'text-anchor': d === xs[1] ? 'end' : 'middle' }, d < 4 ? String(10 ** d) : sci(10 ** d).replace('1 × ', '')));
    }
    const every = Math.max(1, Math.ceil((high - low) / 8));
    for (let d = low; d <= high; d += every) {
      parts.push(s('line', { class: 'db-grid', x1: L, x2: W - R, y1: y(10 ** d), y2: y(10 ** d) }),
        s('text', { x: L - 6, y: y(10 ** d) + 4, 'text-anchor': 'end' }, sci(10 ** d).replace('1 × ', '')));
    }
    const lines = s('g', { 'clip-path': 'url(#db-clip)' }, [
      s('path', { class: 'db-free', d: path('free') }), s('path', { class: 'db-root', d: path('root') }),
      s('path', { class: 'db-curve', d: path('halfLife') })]);
    parts.push(s('rect', { class: 'db-frame', x: L, y: T, width: W - L - R, height: H - T - B }), lines,
      s('text', { x: 4, y: 14 }, 'Half-life reached (years)'),
      s('text', { x: W - R, y: H - 8, 'text-anchor': 'end' }, 'Exposure (kg × years), ten times per step'));
    const turn = result.crossover.exposure;
    if (turn >= RANGES.exposure[0] && turn <= RANGES.exposure[1]) {
      parts.push(s('line', { class: 'db-cross', id: 'db-crossover', x1: x(turn), x2: x(turn), y1: T, y2: H - B }),
        s('text', { x: x(turn) + (turn > 1000 ? -5 : 5), y: H - B - 8, 'text-anchor': turn > 1000 ? 'end' : 'start' }, 'growth turns over'));
    }
    if (limits.length) {
      const yy = y(limits[0].value);
      const name = plot.papers?.[limits[0].from]?.label || 'limit';
      const words = W < 500 ? name : `Observed: ${name}`;   // the key says what the amber line is
      // At either end of the line, above or below: the first place clear of the marks and their numbers.
      const long = 6.5 * words.length;
      const taken = [...list.map((m) => [x(Math.max(1, m.exposure)), y(m.fact.value)]), [x(inputs.exposure), y(result.halfLife)]];
      const places = [[L + 6, -5], [W - R - 6 - long, -5], [L + 6, 15], [W - R - 6 - long, 15]];
      const [left, down] = places.find(([from, by]) => !taken.some(([cx, cy]) => cx + 18 > from && cx - 18 < from + long
        && cy + 14 > yy + by - 12 && cy - 18 < yy + by + 3)) || places[0];
      const end = left > L + 6;
      parts.push(s('line', { class: 'db-limit', x1: L, x2: W - R, y1: yy, y2: yy }),
        s('text', { class: 'db-limit-label', x: end ? W - R - 6 : left, y: yy + down, 'text-anchor': end ? 'end' : 'start' }, words));
    }
    // under the published marks, so that a mark at the same place stays visible
    parts.push(s('circle', { class: 'db-you', id: 'db-you', cx: x(inputs.exposure).toFixed(1), cy: y(result.halfLife).toFixed(1), r: 9 }));
    list.forEach((m, i) => {
      const cx = x(Math.max(1, m.exposure)); const cy = y(m.fact.value);
      parts.push(m.by === 'counting'
        ? s('circle', { class: 'db-counting', cx, cy, r: 4, 'data-mark': m.id })
        : s('path', { class: 'db-fit', d: `M ${cx} ${cy - 6} L ${cx + 6} ${cy} L ${cx} ${cy + 6} L ${cx - 6} ${cy} Z`, 'data-mark': m.id }),
      s('text', { x: cx + (i % 2 ? -8 : 8), y: cy + (i % 2 ? 12 : -6), 'text-anchor': i % 2 ? 'end' : 'start' }, String(i + 1)));
    });
    title.textContent = `Half-life reached against exposure, ${isotopeOf(data, inputs.isotope).label}`;
    desc.textContent = `Your experiment, ${sci(inputs.exposure)} kg years, reaches ${sci(result.halfLife)} years. The tables below give the numbers.`;
    svg.replaceChildren(...parts);
  }

  // ------------------------------------------------------------------ the words
  function verdictParts(caseId) {
    if (!caseId) return [h('p', { class: 'db-note' }, 'Your own experiment: no paper prints a figure for exactly these numbers.')];
    const row = data.cases.find((c) => c.id === caseId);
    const same = published(data, caseId).filter((p) => p.criterion === inputs.criterion);
    if (!same.length) return [h('p', { class: 'db-note' }, `${row.label} has no published figure for a ${CRITERION_WORDS[inputs.criterion]}. Switch the last choice back to compare.`)];
    return same.map((p) => {
      const fact = row.published.find((q) => q.id === p.id);
      const off = 100 * (p.ours / p.paper - 1);
      const close = Math.abs(off) < 0.5 ? 'the same to better than 1%' : `${percent(Math.abs(off))} ${off < 0 ? 'below' : 'above'} it`;
      return h('p', { 'data-published': p.id }, [`${row.label}: ${fact.label}: `, h('strong', {}, `${sci(p.paper, 2)} yr`), ' (',
        link(fact.value.sources[0], fact.value.locator), `). This page’s count is ${close}.`,
        p.by !== 'fit' ? '' : p.ours >= p.paper ? ' That figure comes from a fit, not from one counting window.' : ` That figure comes from a fit; one counting window drops the ${percent(100 * (1 - result.fraction))} of the peak outside it, among other things a fit uses.`]);
    });
  }

  function words() {
    const caseId = matchingCase(data, inputs);
    const row = data.cases.find((c) => c.id === caseId);
    const iso = isotopeOf(data, inputs.isotope).label;
    answer.replaceChildren(
      h('p', {}, [`If ${iso} can decay without emitting neutrinos, this experiment reaches a half-life of `,
        h('strong', { class: 'db-big', id: 'db-halflife' }, `${sci(result.halfLife)} years`),
        ` (${CRITERION_WORDS[inputs.criterion]}). In the usual picture (light neutrinos exchanged) that is an effective neutrino mass of `,
        h('strong', { id: 'db-mass' }, `${sci(result.mass.low, 2)} to ${sci(result.mass.high, 2)} meV`),
        ', the range coming from the published nuclear matrix elements.']),
      ...verdictParts(caseId));
    const ratio = result.signal / result.background;
    const rows = [
      ['background', 'Background counts expected in the window', sci(result.background)],
      ['signal', 'Signal counts needed', sci(result.signal)],
      ['ratio', 'Signal ÷ background', sci(ratio, 2)],
      ['window', 'Window around the decay energy', `${sci(result.width)} keV, ${percent(100 * result.fraction)} of the peak`],
      ['perfwhm', 'Background per resolution width', `${sci(result.perFwhm)} counts per FWHM, tonne and year`],
      ['crossover', 'Growth turns over at', `${sci(result.crossover.exposure)} kg yr`],
      ['doubling', 'Twice the exposure gives', `${sci(result.doubling)} times the half-life`],
      ['tenfold', 'Ten times the background needs', Number.isFinite(result.tenfold) ? `${sci(result.tenfold)} times the exposure` : 'no exposure that can be worked out'],
    ];
    factsList.replaceChildren(...rows.map(([id, dt, dd]) => h('div', {}, [h('dt', {}, dt), h('dd', { 'data-value': id }, dd)])));
    const bits = [h('p', { id: 'db-regime' }, `${inputs.exposure < result.crossover.exposure
      ? 'Your experiment is below the turn-over, where background costs little.'
      : 'Your experiment is past the turn-over, where background rules: a cleaner detector or a sharper energy measurement helps about as much as a bigger one.'
    } Twice the exposure would buy ${sci(result.doubling)} times the half-life (2 with no background, 1.41 with a great deal).`)];
    if (ratio < WEAK_SIGNAL) bits.push(h('p', { class: 'db-warn', id: 'db-weak' },
      `The signal is only ${percent(100 * ratio)} of the background, so the background would have to be known better than that. Systematic uncertainties, left out here, would then probably set the reach, not the counting.`));
    if (inputs.fwhm > WIDE_FWHM) bits.push(h('p', { class: 'db-warn', id: 'db-wide' },
      'With a resolution this coarse, one flat background index describes the window poorly, and the coarser it gets the more the ordinary two-neutrino decay leaks in. The index here has to stand for all of that.'));
    reading.replaceChildren(...bits);
    caseSelect.value = caseId || 'own';
    caseNote.textContent = row ? row.note : 'Choose a published experiment to go back to its numbers.';
  }

  function tables(list, limits) {
    reachTable.fill([1, 10, 100, 1000, 1e4, 1e5].map((exposure) => {
      const here = compute(data, { ...inputs, exposure });
      return [{}, `${sci(exposure)} kg yr`, `${sci(here.halfLife)} yr`, sci(here.background)];
    }));
    markTable.fill(list.map((m, i) => {
      const p = published(data, m.caseId).find((q) => q.id === m.id);
      return [{ 'data-row': m.id }, `${i + 1}. ${m.label}`, h('span', {}, [`${sci(m.fact.value, 2)} yr, ${CRITERION_WORDS[m.criterion]} `, '(', link(m.fact.sources[0], 'source'), ')']),
        m.by === 'fit' ? 'from a fit' : 'by counting', `${sci(m.exposure)} kg yr`, `${sci(p.ours)} yr`,
        `${p.ours < p.paper ? '−' : '+'}${percent(Math.abs(100 * (p.ours / p.paper - 1)))}`];
    }));
    limitTable.fill(limits.map((p) => [{}, plot.papers?.[p.from]?.label || p.from, `${sci(p.value, 2)} yr`,
      h('span', {}, [link(p.sources[0], p.locator), p.note ? `. ${p.note}` : ''])]));
  }

  function render() {
    frame = 0;
    if (destroyed) return;
    result = compute(data, inputs);
    const list = marks(data, inputs.isotope).filter((m) => m.by !== 'observed');
    const limits = atlasLimits(plot, inputs.isotope);
    words();
    draw(curve(data, inputs), list, limits);
    tables(list, limits);
    host.exportChanged();
  }

  function showControls() {
    isotope.value = inputs.isotope;
    criterion.value = inputs.criterion;
    for (const n of numbers) {
      n.range.value = String(n.log ? toStep(n.key, inputs[n.key]) : Math.round(inputs[n.key]));
      n.range.setAttribute('aria-valuetext', `${inputs[n.key]} ${n.unit}`);
      if (document.activeElement !== n.box) n.box.value = typed(inputs[n.key]);
    }
  }

  function change(patch, atOnce = false) {
    view = changesFrom(data, { ...inputs, ...patch });
    inputs = inputsOf(data, view);
    showControls();
    // One drawing per frame: a slider sends many steps, and each costs a few hundred solutions.
    if (!frame) frame = window.requestAnimationFrame(render);
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => {
      host.announce(`Half-life reached: ${sci(result.halfLife)} years; ${sci(result.background)} background counts.`);
    }, atOnce ? 50 : 600);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      address = JSON.stringify(view);
      state.patchQuietly({ dbReach: view });
    }, 250);
  }

  // ------------------------------------------------------------------ taking the numbers away
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const rowsNow = () => [...downloadRows(data, inputs), ...atlasRows(data, plot, inputs.isotope)];
  const idsOf = (rows) => [...new Set(rows.flatMap((r) => (r.source ? r.source.split('; ') : [])))];
  const csv = () => buildCsv({
    preamble: ['HEP Atlas: How big and how clean must a double-beta experiment be', `Link: ${where()}`, `Data version: ${plot.version}`,
      `Accessed: ${accessDate()}`, 'Outputs are a counting estimate with no systematic uncertainties, not a collaboration’s fit. Published rows carry the source’s own words.'],
    header: ['kind', 'name', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator', 'note'],
    rows: rowsNow().map((r) => [r.kind, r.name, typeof r.value === 'number' && !Number.isFinite(r.value) ? 'infinite' : r.value, r.unit, r.source,
      r.source ? r.source.split('; ').map((id) => referenceText(sources.byId?.[id])).join(' | ') : '', r.quote, r.locator, r.note]),
  });
  const citationList = () => [
    `HEP Atlas, “How big and how clean must a double-beta experiment be”, data version ${plot.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...idsOf(rowsNow()).map((id, i) => `[${i + 1}] ${referenceText(sources.byId?.[id]) || id}`),
  ].join('\n');
  const bibtex = () => `${idsOf(rowsNow()).map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    if (made.ok) return made.text.trim();
    // A page with neither a DOI nor an arXiv number on file: cited by its address.
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},\n${src.date ? `  year = {${String(src.date).slice(0, 4)}},\n` : ''}  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const actions = h('div', { class: 'db-row db-actions' }, [
    button('db-csv', 'Download the numbers (CSV)', () => downloadFile('double-beta-reach.csv', csv(), 'text/csv')),
    button('db-cite', 'Download the sources (text)', () => downloadFile('double-beta-reach-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('db-bib', 'Download BibTeX', () => downloadFile('double-beta-reach.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the method, and what is left out
  const paper = data.method.discovery.sources[0];
  const method = h('section', { class: 'db-method', 'aria-labelledby': 'db-method-head' }, [
    h('h3', { id: 'db-method-head' }, 'The method'),
    h('p', {}, 'T = ln 2 × (atoms of the isotope) × time × efficiency × (share of the peak in the window) ÷ S(b), and b = background index × window width × exposure.'),
    h('p', {}, ['In words: the half-life is how many atom-years are watched, divided by the number of signal counts S needed to stand out from the b background counts expected within ±2σ of the decay energy (one counting window, as in ',
      link(paper, 'Agostini, Benato and Detwiler, Appendix B'), '). The mass is m = mₑ / (gA² |M| √(G T)), with M the nuclear matrix element and G the phase-space factor.']),
  ]);
  const omitted = h('section', { class: 'db-left', 'aria-labelledby': 'db-left-head' }, [
    h('h3', { id: 'db-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'The fit real experiments make to each event’s energy (and position).',
      'Different resolution, efficiency and background for each detector: here each is one number.',
      'The shape of the background, and the leakage of the two-neutrino decay into the window.',
      'A window chosen for each background: it is always ±2σ here.',
      'Systematic uncertainties, how well the background is known, and luck in the counts observed.',
      'The mass range spans published matrix elements only, with no quenching of gA and no short-range term.',
      'Exposure is the mass of the material counted times years; the efficiency is the share of the decays that mass would give, were it all the isotope, that are counted, so it includes enrichment where the exposure is of the enriched element.',
    ].map((text) => h('li', {}, text))),
  ]);

  const root = h('div', { class: 'db-page' }, [
    h('p', { class: 'db-intro' }, 'Some nuclei might decay by emitting two electrons and no neutrinos, which would show that the neutrino is its own antiparticle. Nobody has seen it, so each search reports how long the half-life must at least be. How large, and how quiet, must the next detector be?'),
    h('div', { class: 'db-main' }, [controls, h('div', {}, [answer, figure])]),
    factsList, reading, actions, markTable.wrap, limitTable.wrap, reachTable.wrap,
    h('p', {}, ['All these limits over the years: ', h('a', { href: PLOT }, 'the Atlas plot of double-beta half-life limits'), '.']),
    method, omitted,
  ]);
  host.body.append(root);

  const sourced = (label, q) => h('li', {}, [`${label}: ${q.display}. `, h('q', {}, q.quote), ` (${q.locator}) `, link(q.sources[0], 'source')]);
  host.method.append(
    h('p', {}, 'The method’s inputs, as published:'),
    h('ul', {}, [sourced('Discovery', data.method.discovery), sourced('Confidence of a limit', data.method.limit_cl),
      sourced('Window', data.window.half_width), sourced('Avogadro constant', data.constants.avogadro),
      sourced('Electron mass', data.constants.electron_mass), sourced('Axial coupling gA', data.constants.g_a)]),
    ...data.isotopes.map((i) => h('div', {}, [h('h4', {}, i.label), h('ul', {}, [sourced('Molar mass', i.molar_mass),
      sourced('Phase-space factor', i.phase_space), sourced('Smallest matrix element', i.nme_low), sourced('Largest matrix element', i.nme_high)])])),
  );

  // Links inside the Atlas stay in the page.
  root.addEventListener('click', (event) => {
    const a = event.target.closest?.('a[href^="/atlas/view/"]');
    if (!a || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    ctx.navigate(state.patchFromLink(a.getAttribute('href')));
  });

  host.setExporter(() => ({
    figures: [svg],
    notes: [
      `Counting estimate, not a collaboration’s fit: ${isotopeOf(data, inputs.isotope).label}, ${sci(inputs.exposure)} kg yr, ${sci(inputs.background)} counts/(keV kg yr), FWHM ${sci(inputs.fwhm)} keV, efficiency ${inputs.efficiency}%, ${CRITERION_WORDS[inputs.criterion]}.`,
      'Published marks and limits: the papers cited on the page.',
    ],
  }));

  // The drawing is made at the size it is shown, so its words stay readable on a phone.
  const measure = () => Math.round(Math.min(900, Math.max(280, figure.clientWidth || 640)));
  const observer = new ResizeObserver(() => {
    const now = measure();
    if (now !== width) { width = now; if (!frame) frame = window.requestAnimationFrame(render); }
  });
  width = measure();
  showControls();
  render();
  observer.observe(figure);

  return {
    update(next) {
      const said = JSON.stringify(next.dbReach ?? null);
      if (said === address) return; // only the year moved
      address = said;
      view = next.dbReach ?? null;
      inputs = inputsOf(data, view);
      showControls();
      render();
    },
    destroy() {
      destroyed = true;
      observer.disconnect();
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.clearTimeout(spoken);
    },
  };
}
