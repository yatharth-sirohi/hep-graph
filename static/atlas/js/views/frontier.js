// frontier.js — /atlas/view/frontier: for one question, today's best published result, the goals the
// next experiments have stated (hollow: they are not measurements), each experiment's status and the
// factor between them. The reader gives today's experiment more exposure and sees how far that goes.
// The arithmetic is frontier-model.js's; every number is in models/frontier.json. SVG and HTML only.

import * as state from '../state.js';
import { routeHref } from '../address.js';
import { accessDate, downloadFile, fileName } from '../research/files.js';
import { quoteView } from '../tex.js';
import {
  ILLUSTRATIVE, K_MAX, STAMP, bibtexText, citationText, clampK, csvText, levelText, paperOf, scaleOf, statusText,
  summary, times, valueText, view, yearText,
} from './frontier-model.js';

const CSS_HREF = '/atlas/frontier.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFAULTS = { q: null, k: 1, regime: 'free' };

function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined && value !== false) el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) if (child != null) el.append(child);
  return el;
}

function s(tag, attrs = {}, children = []) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) if (value !== null && value !== undefined) el.setAttribute(key, value);
  for (const child of [].concat(children)) if (child != null) el.append(child);
  return el;
}

function styles() {
  if (document.querySelector(`link[href="${CSS_HREF}"]`)) return Promise.resolve();
  return new Promise((resolve) => {
    const link = h('link', { rel: 'stylesheet', href: CSS_HREF });
    link.onload = () => resolve();
    link.onerror = () => { link.remove(); resolve(); };
    document.head.append(link);
  });
}

export async function mount(ctx) {
  const { host, loader } = ctx;
  let data;
  try {
    [data] = await Promise.all([loader.getFrontier(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  let want = { ...DEFAULTS, ...(ctx.frontier || {}) };
  let model = view(data, want);
  let address = JSON.stringify(ctx.frontier ?? null);
  let urlTimer = 0;
  let destroyed = false;

  host.setTitle('Today’s best, and what comes next');
  host.setSubtitle(h('span', { class: 'fr-stamp' }, `${STAMP}.`));

  const paperLink = (row) => {
    // The paper itself where it has an arXiv identifier: the row's first source may be a data table.
    const url = row.paper?.arxiv ? `https://arxiv.org/abs/${row.paper.arxiv}` : data.sources[row.sources?.[0]]?.url;
    return url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, paperOf(row) || 'source') : paperOf(row);
  };

  // ------------------------------------------------------------------ controls
  const select = h('select', { id: 'fr-question' });
  for (const group of new Set(data.questions.map((q) => q.group))) {
    select.append(h('optgroup', { label: group },
      data.questions.filter((q) => q.group === group).map((q) => h('option', { value: q.id }, q.title))));
  }
  select.addEventListener('change', () => set({ q: select.value }, { speak: true }));
  const steps = 400; // the slider is logarithmic: 0 -> 1, `steps` -> K_MAX
  const slider = h('input', { type: 'range', id: 'fr-k', min: '0', max: String(steps), step: '1' });
  slider.addEventListener('input', () => set({ k: clampK(K_MAX ** (Number(slider.value) / steps)) }));
  const number = h('input', { type: 'number', id: 'fr-k-number', min: '1', max: String(K_MAX), step: 'any', inputmode: 'decimal', 'aria-label': 'Exposure of today’s best experiment, times' });
  number.addEventListener('change', () => set({ k: clampK(number.value) }, { speak: true }));
  const radios = Object.fromEntries(['free', 'bg'].map((key) => {
    const radio = h('input', { type: 'radio', name: 'fr-regime', value: key, id: `fr-${key}` });
    radio.addEventListener('change', () => set({ regime: key }, { speak: true }));
    return [key, radio];
  }));
  const regimeNote = h('p', { class: 'fr-note', id: 'fr-regime-note' });
  const reset = h('button', { type: 'button', class: 'text-btn fr-btn', id: 'fr-reset' }, 'Back to the published numbers');
  reset.addEventListener('click', () => set({ k: 1, regime: 'free' }, { speak: true }));

  const regimes = h('fieldset', { class: 'fr-regimes' }, [
    h('legend', {}, ['How reach grows with exposure ', h('span', { class: 'fr-stamp', id: 'fr-illustrative' }, ILLUSTRATIVE)]),
    h('label', {}, [radios.free, h('span', {}, 'No background, the best case: in step with it')]),
    h('label', {}, [radios.bg, h('span', {}, 'Background or statistics: as its square root')]),
  ]);
  const controls = h('div', { class: 'fr-controls' }, [
    h('label', { class: 'fr-question' }, [h('span', {}, 'Question'), select]),
    h('div', { class: 'fr-exposure' }, [
      h('label', { for: 'fr-k' }, 'Exposure of today’s best experiment, times'),
      h('div', { class: 'fr-exposure-row' }, [slider, number, reset]),
    ]),
    regimes,
  ]);

  // ------------------------------------------------------------------ what is shown
  const what = h('p', { class: 'fr-what', id: 'fr-what' });
  const bestLine = h('p', { class: 'fr-best', id: 'fr-best' });
  const alsoLine = h('p', { class: 'fr-also', id: 'fr-also' });
  const answer = h('p', { class: 'fr-answer', id: 'fr-answer' });
  const figure = h('figure', { class: 'fr-figure' });
  const off = h('section', { class: 'fr-off', 'aria-labelledby': 'fr-off-head' });
  const tbody = h('tbody', {});
  const COLUMNS = ['Who', 'Value', 'Confidence', 'Stated', 'Assumes', 'Beyond today', 'Exposure today would need (illustrative)', 'Status', 'Source and its words'];
  const table = h('div', { class: 'fr-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'fr-table-caption' },
    h('table', { class: 'fr-table', id: 'fr-table', role: 'table' }, [
      h('caption', { id: 'fr-table-caption' }, 'The same as numbers, with the words of each source'),
      h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, COLUMNS.map((words) => h('th', { scope: 'col', role: 'columnheader' }, words)))),
      tbody,
    ]));

  // ------------------------------------------------------------------ the figure
  const narrow = window.matchMedia('(max-width: 600px)');

  function draw() {
    const scale = scaleOf(model);
    figure.hidden = !scale;
    figure.replaceChildren();
    if (!scale) return;
    const { question, best, scaled, onScale, k } = model;
    const W = narrow.matches ? 340 : 760;
    const L = 14;
    const R = 14;
    const slim = narrow.matches; // a phone: one more line in each goal's words
    const ROW = slim ? 82 : 66;
    const TOP = 46;
    const rows = 1 + (k > 1 ? 1 : 0) + onScale.length;
    const H = TOP + rows * ROW + 46;
    const x = (value) => L + (W - L - R) * scale.at(value);
    const title = s('title', { id: 'fr-svg-title' });
    title.textContent = `${question.title}: today’s best and the stated goals on a logarithmic scale`;
    const desc = s('desc', { id: 'fr-svg-desc' });
    desc.textContent = `${summary(model)} ${STAMP}. The table below gives every number.`;
    const svg = s('svg', { class: 'fr-svg', role: 'img', viewBox: `0 0 ${W} ${H}`, 'aria-labelledby': 'fr-svg-title fr-svg-desc', 'data-export-figure': '' }, [title, desc]);
    const text = (cls, tx, ty, words, extra = {}) => { const el = s('text', { class: cls, x: tx, y: ty, ...extra }); el.textContent = words; return el; };
    svg.append(text('fr-svg-stamp', L, 16, STAMP), text('fr-small', W - R, 36, 'better →', { 'text-anchor': 'end' }));
    for (const tick of scale.ticks) {
      const tx = L + (W - L - R) * tick.at;
      const anchor = tick.at < 0.02 ? 'start' : tick.at > 0.98 ? 'end' : 'middle';
      svg.append(s('line', { class: 'fr-grid', x1: tx, x2: tx, y1: TOP - 4, y2: H - 42 }), text('fr-small', tx, H - 26, tick.label, { 'text-anchor': anchor }));
    }
    svg.append(text('fr-small', W / 2, H - 6, question.unit === '%' ? '1σ uncertainty (%), logarithmic' : `${slim ? { yr: 'Half-life', 'cm²': 'Cross section' }[question.unit] || 'Value' : question.quantity}${question.unit ? ` (${question.unit})` : ''}, logarithmic`, { 'text-anchor': 'middle' }));
    // Today's line runs down the whole figure.
    svg.append(s('line', { class: 'fr-today', x1: x(best.value), x2: x(best.value), y1: TOP - 4, y2: H - 42 }));
    let y = TOP;
    const row = (cls, value, name, lines, mark, attrs = {}) => {
      const g = s('g', { class: `fr-row ${cls}`, ...attrs });
      const at = x(value);
      const line = y + ROW - 12;
      g.append(text('fr-name', L, y + 15, name), ...lines.map((words, i) => text('fr-small', L, y + 31 + 15 * i, words)),
        s('line', { class: 'fr-track', x1: L, x2: W - R, y1: line, y2: line }), mark(at, line));
      const left = at > W * 0.6;
      g.append(text('fr-value', left ? at - 12 : at + 12, line - 2, valueText(question, value), { 'text-anchor': left ? 'end' : 'start' }));
      svg.append(g);
      y += ROW;
    };
    row('fr-is-best', best.value, `Today: ${best.name}`, [`a measurement: ${levelText(best)}`],
      (cx, cy) => s('circle', { class: 'fr-mark-best', cx, cy, r: 8 }));
    if (k > 1) {
      row('fr-is-scaled', scaled, `The same with ${times(k)} the exposure`, [slim ? 'illustrative: not a result, not a plan' : 'illustrative rule of thumb, worked out here: not a result and not a plan'],
        (cx, cy) => s('rect', { class: 'fr-mark-scaled', x: cx - 7, y: cy - 7, width: 14, height: 14 }));
    }
    for (const goal of onScale) {
      const beyond = goal.factor > 1 ? `${times(goal.factor)} beyond today` : 'already passed today';
      const status = goal.record ? statusText({ record: { ...goal.record, checked: null } }) : 'no status held';
      const matched = goal.reached && k > 1 ? ' · matched' : '';
      row(`fr-is-goal${goal.reached && k > 1 ? ' fr-reached' : ''}`, goal.value, slim ? goal.name : `${goal.name}: ${beyond}`,
        slim ? [`${beyond}${matched}`, yearText(goal)] : [`${yearText(goal)} · ${status}${matched}`],
        (cx, cy) => s('path', { class: 'fr-mark-goal', d: `M${cx} ${cy - 9}L${cx + 9} ${cy}L${cx} ${cy + 9}L${cx - 9} ${cy}Z` }), { 'data-goal': goal.id });
    }
    figure.append(svg);
  }

  const quoted = (row) => h('details', {}, [h('summary', {}, paperOf(row) || 'source'),
    row.quote ? h('blockquote', {}, quoteView(row.quote)) : null,
    row.level_quote ? h('blockquote', {}, quoteView(row.level_quote)) : null,
    h('p', { class: 'fr-note' }, [row.level_locator ? `${row.locator}; confidence level: ${row.level_locator}` : row.locator, ' · ', paperLink(row)])]);

  function tableRow(kind, row, cells) {
    return h('tr', { role: 'row', class: kind, 'data-row': row.id || 'best' }, cells.map((cell, i) => h(i ? 'td' : 'th',
      { role: i ? 'cell' : 'rowheader', scope: i ? null : 'row', 'data-label': COLUMNS[i] }, cell)));
  }

  function words() {
    const { question, best, goals, offScale, k, regime } = model;
    what.textContent = `${question.quantity}. ${question.definition} ${question.note}`.trim();
    bestLine.replaceChildren(...(best ? [
      h('strong', {}, 'Today’s best: '), `${best.name}, ${question.better === 'higher' ? 'above' : question.kind === 'limit' ? 'below' : ''} ${valueText(question, best.value)} (${levelText(best)}${best.year ? `, ${best.year}` : best.quoted_in ? `, as quoted in ${best.quoted_in}` : ''}). `,
      paperLink(best),
      question.plot ? h('span', {}, [' · ', h('a', { href: routeHref('view', `plot/${question.plot}`) }, 'the history as a plot')]) : null,
    ].filter(Boolean) : [h('strong', {}, 'No number of today is on this definition.')]));
    const { also } = question;
    alsoLine.hidden = !also;
    alsoLine.replaceChildren(...(also ? [h('strong', {}, 'Also published: '), `${also.name}, ${question.better === 'higher' ? 'above' : 'below'} ${valueText(question, also.value)} (${levelText(also)}, ${also.year}). ${also.why} `, paperLink(also)] : []));
    answer.textContent = summary(model);

    off.hidden = !offScale.length;
    off.replaceChildren(h('h3', { id: 'fr-off-head' }, best ? 'Goals stated on another definition (not on the scale)' : 'Goals (no common scale)'),
      h('ul', {}, offScale.map((goal) => h('li', { 'data-goal': goal.id }, [h('strong', {}, goal.name), `: ${valueText(question, goal.value)}; ${yearText(goal)}. ${goal.why_off || ''}`]))));

    tbody.setAttribute('role', 'rowgroup');
    tbody.replaceChildren(
      ...(best ? [tableRow('fr-best-row', best, [`${best.name} (today, measured)`, valueText(question, best.value), levelText(best),
        String(best.year || (best.quoted_in ? `quoted in ${best.quoted_in}` : '–')), '–', '1×', '1×', statusText(best), quoted(best)])] : []),
      ...goals.map((goal) => tableRow('fr-goal-row', goal, [`${goal.name}${goal.on_scale ? '' : ' (not on the scale)'}`, valueText(question, goal.value),
        goal.stated_as.includes(levelText(goal)) ? goal.stated_as : `${levelText(goal)}; ${goal.stated_as}`, yearText(goal), goal.assumes,
        goal.factor === null ? '–' : times(goal.factor), goal.needed === null ? '–' : times(goal.needed), statusText(goal), quoted(goal)])),
    );

    select.value = question.id;
    slider.value = String(Math.round((Math.log(k) / Math.log(K_MAX)) * steps));
    slider.setAttribute('aria-valuetext', `${times(k)} today’s exposure`);
    // Also while the box has the focus: Enter on a value out of range must show the one that is used.
    if (number.value !== String(k)) number.value = String(k);
    for (const key of ['free', 'bg']) radios[key].checked = regime === key;
    radios.free.disabled = question.kind === 'precision';
    regimeNote.textContent = question.kind === 'precision'
      ? 'A measured precision can at best shrink as the square root of the data; systematic uncertainties can stop it sooner.'
      : 'An exposure is mass or beam times running time. Which rule holds depends on the background of the experiment.';
    slider.disabled = number.disabled = !best;
  }

  function render() {
    model = view(data, want);
    words();
    draw();
    host.exportChanged();
  }

  function remember() {
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => {
      if (destroyed) return;
      const frontier = { q: model.question.id, k: model.k, regime: model.regime };
      address = JSON.stringify(frontier);
      state.patchQuietly({ frontier });
    }, 200);
  }

  function set(change, { speak = false } = {}) {
    want = { ...want, ...change };
    render();
    if (speak) host.announce(`${model.question.title}. ${summary(model)}`);
    remember();
  }

  // ------------------------------------------------------------------ download
  const where = () => ({ link: window.location.href, accessed: accessDate() });
  const name = (extension) => fileName(['hep-atlas', 'frontier', model.question.id], extension);
  const action = (label, act) => {
    const button = h('button', { type: 'button', class: 'text-btn fr-btn' }, label);
    button.addEventListener('click', act);
    return button;
  };
  const copyBox = h('div', {});
  const downloads = h('div', { class: 'fr-downloads' }, [
    action('Download the numbers (CSV)', () => downloadFile(name('csv'), csvText(data, model, where()), 'text/csv')),
    action('Copy citation', async () => {
      const text = citationText(data, model, where());
      copyBox.replaceChildren();
      try {
        await navigator.clipboard.writeText(text);
        host.announce('Citation copied.');
        copyBox.append(h('p', { class: 'fr-note' }, 'Citation copied.'));
      } catch {
        const area = h('textarea', { readonly: true, rows: 4, 'aria-label': 'Citation' }, text);
        copyBox.append(h('p', { class: 'fr-note' }, 'Copying was not allowed here. The citation is selected below.'), area);
        area.select();
      }
    }),
    action('Download BibTeX', () => downloadFile(name('bib'), bibtexText(data, model), 'application/x-bibtex')),
  ]);

  const omitted = h('section', { class: 'fr-left', 'aria-labelledby': 'fr-left-head' }, [
    h('h3', { id: 'fr-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'A goal is what a collaboration expected when it wrote the paper named. Budgets, schedules and designs change, and many goals are never reached.',
      'The year is when the goal was stated, not when the result is due. The running time assumed starts when the experiment does.',
      'Only goals whose source has been read are listed: this is not every experiment on the question.',
      'The exposure rule is a rule of thumb for one unchanged experiment. A real next experiment also lowers its background and improves its resolution.',
      'No experiment stays free of background however long it runs: once some background is expected in the whole exposure, the first rule gives way to the square root. For dark matter, neutrinos become a background that no shielding stops. Read large multiples as arithmetic, not as a forecast.',
      'The rule holds for the limit expected on average. It is applied here to the limit observed, which can be luckier or unluckier than that.',
      'A factor in half-life is not the same factor in neutrino mass, and limits on different nuclei are not compared here.',
      'Exclusion sensitivities are medians: a real experiment’s limit scatters around them.',
    ].map((item) => h('li', {}, item))),
  ]);

  host.body.append(h('div', { class: 'fr-page' }, [
    h('p', { class: 'fr-intro' }, 'Pick an open question. See the best published result, what the next experiments aim for, and how far more running of today’s experiment would get.'),
    controls, regimeNote, what, bestLine, alsoLine, answer, figure, off, downloads, copyBox, table, omitted,
  ]));

  const rules = () => ['free', 'background'].map((key) => h('li', {}, [`${data.scaling[key].label}. `, h('q', {}, data.scaling[key].quote), ' (', paperLink(data.scaling[key]), ')']));
  host.method.append(
    h('p', {}, 'Factor beyond today = goal ÷ today’s best for a half-life, today’s best ÷ goal for a rate, cross section or uncertainty. '
      + 'With k times the exposure, today’s experiment reaches its best × kᵖ (÷ kᵖ where lower is better): p = 1 with no background, p = ½ otherwise.'),
    h('ul', {}, rules()),
    h('p', {}, 'The source states the rule for half-life sensitivity; using it for the other limits is the same counting argument and is our assumption.'),
  );

  host.setExporter(() => ({
    figures: [...figure.querySelectorAll('svg')],
    notes: [`${model.question.title}. ${STAMP}.`, `Sources: ${[model.best, ...model.onScale].filter(Boolean).map(paperOf).join('; ')}.`],
  }));

  const onNarrow = () => draw();
  narrow.addEventListener('change', onNarrow);
  render();

  return {
    update(next) {
      const said = JSON.stringify(next.frontier ?? null);
      if (said === address) return; // only something else moved
      address = said;
      want = { ...DEFAULTS, ...(next.frontier || {}) };
      render();
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(urlTimer);
      narrow.removeEventListener('change', onNarrow);
    },
  };
}
