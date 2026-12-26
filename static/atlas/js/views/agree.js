// agree.js — /atlas/view/agree/<plot>[/<panel>]: "Do these measurements agree?" (A41).
// Tick published results of one plot's panel; the page averages them, says how far each sits
// from the average and whether the set agrees.  All the arithmetic is agree-model.js; the
// values and their words are the plot's bundle; the rules are models/agree.json.

import { h, s, rich } from './chart.js';
import {
  PANELS, clash, combine, coverage, csvText, distinctNames, fixed, maxShared, measurementOf, pText,
  parseArg, places, pull, quantityOf, relation, selectionFrom, selectionParam, sharedFrom, standingSet, verdict,
} from './agree-model.js';
import { UNIT_TEXT, bibtexText, buildModel, citationText, paperId } from './plot-model.js';
import { PLOTS } from './plot-rows.js';
import * as state from '../state.js';
import { isPlainClick, routeHref, routePath } from '../address.js';
import { quoteView } from '../tex.js';
import { accessDate, downloadFile, fileName } from '../research/files.js';

const CSS_HREF = '/atlas/agree.css';
export const BADGE = 'Simple average made on this page, not a published result';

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

export async function mount(ctx) {
  const { host, loader } = ctx;
  const { plot, panel: panelId } = parseArg(ctx.arg);
  host.setTitle('Do these measurements agree?');
  const appLink = (slug, words, attrs = {}) => {
    const route = { type: 'view', slug };
    const link = h('a', { href: routeHref(route), ...attrs }, words);
    link.addEventListener('click', (event) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      ctx.navigate({ entity: route });
    });
    return link;
  };
  const slugOf = (p, id, page = 'agree') => `${page}/${p}${id === 'main' ? '' : `/${id}`}`;
  const panelLinks = () => h('nav', { class: 'ag-panels', 'aria-label': 'Which quantity to combine' },
    h('ul', {}, Object.entries(PANELS).flatMap(([p, ids]) => ids.map((id) => {
      const row = PLOTS[p];
      const name = ids.length === 1 ? row.title : row.panels.find((x) => x.id === id).title;
      return h('li', {}, appLink(slugOf(p, id), name, p === plot && id === panelId ? { 'aria-current': 'page' } : {}));
    }))));

  if (!PANELS[plot]?.includes(panelId)) {
    host.fail(plot === 'muon-g-2' && panelId === 'precision'
      ? 'The precision panel shows how large the uncertainties were, not measurements of one quantity, so there is nothing to average. Choose the size of the extra magnetism instead.'
      : `There are no measurements to combine at “${ctx.arg}”.`);
    host.body.append(panelLinks());
    return null;
  }

  let bundle;
  let facts;
  let sources;
  try {
    [bundle, facts, sources] = await Promise.all([loader.getPlot(plot, panelId), loader.getAgree(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const model = distinctNames(buildModel(bundle, panelId));
  const panel = model.panel;
  const byId = new Map(model.items.map((item) => [item.id, item]));
  const rules = { covers: coverage(model), contains: facts.contains };
  const cases = (facts.cases[`${plot}/${panelId}`] || []).filter((c) => byId.has(c.published) && c.points.every((id) => byId.has(id)));
  const usable = model.items.filter((i) => measurementOf(i).ok);
  const unusable = model.items.filter((i) => !measurementOf(i).ok);
  const references = [...new Set([
    ...cases.map((c) => c.published),
    ...model.items.filter((i) => ['average', 'prediction'].includes(i.paper.role) && i.point.value !== undefined && i.point.bar).map((i) => i.id),
  ])];
  const defaultIds = cases[0]?.points || standingSet(model, rules);
  const defaultRef = cases[0]?.published
    || references.filter((id) => byId.get(id).paper.role === 'average').sort((a, b) => byId.get(b).point.year - byId.get(a).point.year)[0]
    || 'none';
  // A published case that quotes its error unscaled starts, and is restored, with S off.
  const defaultScale = cases[0]?.scale !== false;
  const offset = panel.y.offset || 0;
  const unit = UNIT_TEXT[usable[0]?.point.unit]?.[0] ?? usable[0]?.point.unit ?? '';
  const withUnit = (text) => (unit ? `${text} ${unit.replace(/ /g, '\u00a0')}` : text);
  // The shared error's step: a hundredth or so of the smallest error among all results.
  const smallest = Math.min(...usable.map((i) => measurementOf(i).sigma));
  const step = 10 ** Math.floor(Math.log10(smallest / 20));
  const stepDigits = Math.max(0, -Math.floor(Math.log10(step)));

  // ------------------------------------------------------------------ the state
  let chosen;
  let shared;
  let scale;
  let reference;
  let dropped = 0;
  let written = '';
  const read = (view) => {
    const got = selectionFrom(view?.ag1, model, rules);
    chosen = new Set(got ? got.ids : defaultIds);
    dropped = got?.dropped || 0;
    shared = sharedFrom(view?.ag2);
    scale = view?.ag3 === '0' || view?.ag3 === '1' ? view.ag3 === '1' : defaultScale;
    reference = view?.ag4 === 'none' ? 'none' : references.find((id) => id.replace('#', '.') === view?.ag4) || defaultRef;
  };
  const viewNow = () => {
    const view = {};
    const ordered = model.items.filter((i) => chosen.has(i.id)).map((i) => i.id);
    const isDefault = ordered.length === defaultIds.length && defaultIds.every((id) => chosen.has(id));
    if (!isDefault) view.ag1 = selectionParam(ordered);
    if (shared > 0) view.ag2 = String(Number(shared.toFixed(stepDigits)));
    if (scale !== defaultScale) view.ag3 = scale ? '1' : '0';
    if (reference !== defaultRef) view.ag4 = reference.replace('#', '.');
    return Object.keys(view).length ? view : null;
  };
  const remember = () => {
    const view = viewNow();
    written = JSON.stringify(view);
    state.patchQuietly({ agreeView: view });
  };
  read(ctx.agreeView);
  written = JSON.stringify(ctx.agreeView ?? null);

  // ------------------------------------------------------------------ the page
  host.setSubtitle(h('span', {}, [`${bundle.title}${panel.id === 'main' ? '' : `: ${panel.title}`}`]));
  const badge = h('p', { class: 'ag-badge' }, BADGE);
  const lede = h('p', { class: 'ag-lede' }, [
    'Tick published results and see whether they agree. The page weighs each by 1/σ² (the smaller the error, the more it counts). ',
    appLink(slugOf(plot, panelId, 'plot'), 'The plot of these results'),
    ' shows every paper’s words.',
    plot === 'w-mass' && panelId === 'main' ? ' ' : null,
    plot === 'w-mass' && panelId === 'main' ? appLink('combine/w-mass', 'Account for shared uncertainties') : null,
  ]);

  const caseButtons = cases.map((c) => {
    const button = h('button', { type: 'button', class: 'text-btn ag-btn', 'data-case': c.id, 'aria-pressed': 'false' }, c.label);
    button.addEventListener('click', () => {
      chosen = new Set(c.points);
      reference = c.published;
      shared = 0;
      scale = c.scale !== false;
      dropped = 0;
      draw();
      remember();
      host.announce(`${c.label}. ${summary()}`);
    });
    return button;
  });

  const slider = h('input', { type: 'range', id: 'ag-shared', min: '0', step: String(step), 'aria-describedby': 'ag-shared-note' });
  const number = h('input', { type: 'number', id: 'ag-shared-n', min: '0', step: String(step), inputmode: 'decimal', 'aria-label': `Shared error${unit ? ` in ${unit}` : ''}, as a number` });
  const sharedOut = h('output', { class: 'ag-num', id: 'ag-shared-text', for: 'ag-shared' });
  const setShared = (value) => { shared = sharedFrom(String(value)); draw(); remember(); };
  slider.addEventListener('input', () => setShared(slider.value));
  number.addEventListener('change', () => setShared(number.value));
  const scaleBox = h('input', { type: 'checkbox', id: 'ag-scale' });
  scaleBox.addEventListener('change', () => { scale = scaleBox.checked; draw(); remember(); host.announce(summary()); });
  const compare = h('select', { id: 'ag-compare' }, [
    h('option', { value: 'none' }, 'Nothing'),
    ...references.map((id) => {
      const item = byId.get(id);
      return h('option', { value: id }, `${item.fullName}: ${item.valueText}`);
    }),
  ]);
  compare.addEventListener('change', () => { reference = compare.value; draw(); remember(); host.announce(summary()); });

  const controls = h('fieldset', { class: 'ag-controls' }, [
    h('legend', {}, 'Change the assumptions'),
    h('div', { class: 'ag-control' }, [
      h('label', { for: 'ag-shared' }, `An error all the ticked results share${unit ? ` (${unit})` : ''}`),
      h('div', { class: 'ag-row' }, [slider, number, sharedOut]),
      h('p', { id: 'ag-shared-note', class: 'ag-note' }, 'Zero means they are independent. The shared part cannot be averaged away; it must be smaller than the smallest error ticked. It moves all the results together, so it cannot explain a difference between them: raising it raises χ².'),
    ]),
    h('label', { class: 'ag-check' }, [scaleBox, ' Enlarge the error by the scale factor S when they scatter too much']),
    h('label', { class: 'ag-select' }, ['Compare with', compare]),
  ]);

  const result = h('section', { class: 'ag-result', 'aria-label': 'Result' });
  const problem = h('p', { class: 'ag-problem', role: 'alert', hidden: true });

  const svg = s('svg', { class: 'ag-svg', role: 'img', 'aria-labelledby': 'ag-svg-title ag-svg-desc', 'data-export-figure': '' });
  const figure = h('figure', { class: 'ag-figure' }, [svg, h('p', { class: 'ag-note' }, 'Filled marks are ticked, hollow ones are not. The band is the average made on this page; the dashed line is what it is compared with.')]);

  // ---- the table: one row for every result that can be averaged
  const showAll = h('input', { type: 'checkbox', id: 'ag-all' });
  showAll.addEventListener('change', () => draw());
  const ordered = usable.slice().sort((a, b) => (a.point.year || 0) - (b.point.year || 0) || a.id.localeCompare(b.id));
  const cells = new Map();
  const rows = ordered.map((item) => {
    const id = `ag-r-${item.id.replace(/[^a-z0-9]+/gi, '-')}`;
    const box = h('input', { type: 'checkbox', id, 'data-id': item.id, 'aria-describedby': `${id}-note` });
    box.addEventListener('change', () => toggle(item, box));
    const note = h('span', { class: 'ag-sub', id: `${id}-note` });
    const pullCell = h('td', { 'data-label': 'Pull (σ)', class: 'ag-pull' });
    const weightCell = h('td', { 'data-label': 'Weight', class: 'ag-weight' });
    const source = item.paper.sources?.[0];
    const row = h('tr', { 'data-id': item.id }, [
      h('th', { scope: 'row' }, [h('label', { for: id, class: 'ag-name' }, [box, h('span', {}, item.fullName)]), note]),
      h('td', { 'data-label': 'Value' }, [h('span', { class: 'ag-num' }, rich(item.valueText)), item.superseded ? h('span', { class: 'ag-sub' }, 'Replaced by a later result') : null]),
      pullCell,
      weightCell,
      h('td', { 'data-label': 'Source' }, h('details', {}, [
        h('summary', {}, paperId(item.paper.paper) || 'Source'),
        quoteView(item.point.quote),
        h('p', { class: 'ag-sub' }, item.point.locator),
        source?.url ? h('p', { class: 'ag-sub' }, external(source.url, source.title || source.url)) : null,
      ])),
    ]);
    cells.set(item.id, { box, note, pullCell, weightCell, row });
    return row;
  });
  const table = h('table', { class: 'ag-table' }, [
    h('caption', {}, 'Published results: tick the ones to average'),
    h('thead', {}, h('tr', {}, ['Result', 'Value', 'Pull (σ)', 'Weight', 'Source'].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, rows),
  ]);
  const cannot = unusable.length ? h('details', { class: 'ag-cannot' }, [
    h('summary', {}, `Marks of the plot that cannot go into an average (${unusable.length})`),
    h('ul', {}, unusable.map((item) => h('li', {}, [h('strong', {}, item.fullName), `: ${measurementOf(item).why}`]))),
  ]) : null;

  const tell = (text) => { problem.textContent = text; problem.hidden = !text; };

  function toggle(item, box) {
    if (box.checked) {
      const held = clash(item, [...chosen].map((id) => byId.get(id)), rules);
      if (held) {
        box.checked = false;
        tell(`Not added: ${item.fullName} and ${held.with.fullName} overlap. ${held.why} Untick ${held.with.fullName} first.`);
        return;
      }
      chosen.add(item.id);
    } else chosen.delete(item.id);
    dropped = 0;
    draw();
    remember();
    host.announce(`${box.checked ? 'Added' : 'Removed'} ${item.fullName}. ${summary()}`);
  }

  // ------------------------------------------------------------------ the numbers
  const entries = () => ordered.filter((i) => chosen.has(i.id)).map((item) => ({ item, ...measurementOf(item) }));
  function compute() {
    const list = entries();
    const got = combine(list, { shared, scale });
    list.forEach((entry, i) => { entry.weight = got.weights[i]; entry.pull = pull(entry, got, true); });
    const item = byId.get(reference);
    const bar = item?.point.bar;
    const ref = item ? { item, value: item.point.value, sigma: (bar[1] - bar[0]) / 2 } : null;
    return { list, got, ref };
  }
  let now;
  const meanText = () => {
    const { got } = now;
    const digits = places(got.quoted);
    return withUnit(`${fixed(got.mean, digits)} ± ${fixed(got.quoted, digits)}`);
  };
  function summary() {
    return now.got ? `Average ${meanText()}. ${verdict(now.got)}` : 'Nothing is ticked.';
  }

  function resultBlock() {
    const { got, ref, list } = now;
    if (!got) return [h('p', { class: 'ag-verdict' }, 'Nothing is ticked. Tick at least one result in the table, or choose a published combination.')];
    const stat = (name, value, id) => h('div', {}, [h('dt', {}, name), h('dd', { id, class: 'ag-num' }, value)]);
    const out = [
      h('p', { class: 'ag-what' }, `${BADGE}: ${got.n} result${got.n > 1 ? 's' : ''}`),
      h('p', { class: 'ag-mean', id: 'ag-mean' }, meanText()),
      h('p', { class: 'ag-verdict', id: 'ag-verdict' }, verdict(got)),
      h('dl', { class: 'ag-stats' }, [
        stat('χ²', got.ndof ? `${got.chi2.toFixed(2)} for ${got.ndof} degree${got.ndof > 1 ? 's' : ''} of freedom` : 'none', 'ag-chi2'),
        stat('p-value', pText(got.p), 'ag-p'),
        stat('Scale factor S', got.factor > 1 ? `${got.factor.toFixed(2)} (${got.scaled ? `applied; ${withUnit(`± ${fixed(got.error, places(got.error))}`)} without it` : 'not applied'})` : '1 (not needed)', 'ag-s'),
      ]),
    ];
    if (got.left) out.push(h('p', { class: 'ag-note' }, `S is worked out without ${got.left} result${got.left > 1 ? 's' : ''} whose error is far larger than the rest.`));
    if (got.ndof > 0 && got.chi2 / got.ndof > 4) out.push(h('p', { class: 'ag-problem' }, `χ²/(N − 1) is ${(got.chi2 / got.ndof).toFixed(1)} here. When it is very large the Particle Data Group may quote no average at all: do not trust this single number.`));
    if (ref) {
      const difference = got.mean - ref.value;
      const digits = places(Math.min(got.quoted, ref.sigma));
      const how = relation(ref.item, list.map((e) => e.item), rules);
      const current = cases.find((c) => c.published === ref.item.id && c.points.length === list.length && c.points.every((id) => chosen.has(id)));
      const link = ref.item.paper.sources?.[0];
      out.push(h('div', { class: 'ag-published', id: 'ag-published' }, [
        h('p', {}, [`Compared with ${ref.item.fullName}: `, h('strong', {}, rich(ref.item.valueText)), '. ', link?.url ? external(link.url, paperId(ref.item.paper.paper) || 'source') : null]),
        h('p', {}, Number(fixed(Math.abs(difference), digits)) === 0 ? 'The average here is the same, to the precision shown.' : `The average here is ${withUnit(fixed(Math.abs(difference), digits))} ${difference >= 0 ? 'higher' : 'lower'}${how === 'independent'
          ? `, ${(Math.abs(difference) / Math.hypot(got.quoted, ref.sigma)).toFixed(1)} σ (the two errors added in quadrature).`
          : how === 'average' ? '. It is not given in σ: a published average may already include these results.'
            : '. It is not given in σ: the two share data, or may do.'}`),
        quantityOf(ref.item) && !list.every((e) => quantityOf(e.item) === quantityOf(ref.item))
          ? h('p', { class: 'ag-problem', id: 'ag-quantity' }, ['It is ', ...rich(quantityOf(ref.item)), ', a near relative of the quantity averaged here, not the same one.']) : null,
        current ? h('p', { class: 'ag-casenote' }, current.note) : null,
        current ? h('details', {}, [h('summary', {}, 'What the paper says it combined'), quoteView(current.quote), h('p', { class: 'ag-sub' }, current.locator)]) : null,
      ]));
    }
    return out;
  }

  // ------------------------------------------------------------------ the picture
  const narrow = window.matchMedia('(max-width: 600px)');
  function drawFigure() {
    const { got, ref } = now;
    const shown = ordered.filter((i) => !cells.get(i.id).row.hidden);
    const W = narrow.matches ? 340 : 760;
    const L = narrow.matches ? 122 : 230;
    const R = 12;
    const ROW = 24;
    const H = shown.length * ROW + 52;
    const spans = shown.map((i) => { const m = measurementOf(i); return [m.value - offset, m.sigma]; });
    const marks = [...spans.flatMap(([v, e]) => [v - e, v + e])];
    if (got) marks.push(got.mean - offset - got.quoted, got.mean - offset + got.quoted);
    if (ref) marks.push(ref.value - offset);
    // One very long bar must not flatten the rest: the axis is set by the marks and short bars.
    const typical = spans.map((x) => x[1]).sort((a, b) => a - b)[Math.floor(spans.length / 2)] || 1;
    const inside = [...spans.flatMap(([v, e]) => (e <= 4 * typical ? [v - e, v + e] : [v])), ...marks.slice(spans.length * 2)];
    let lo = Math.min(...(inside.length ? inside : [0]));
    let hi = Math.max(...(inside.length ? inside : [1]));
    const pad = (hi - lo) * 0.06 || 1;
    lo -= pad; hi += pad;
    const x = (v) => L + ((W - L - R) * (Math.min(hi, Math.max(lo, v)) - lo)) / (hi - lo);
    const most = narrow.matches ? 3 : 6;
    const raw = (hi - lo) / most;
    const power = 10 ** Math.floor(Math.log10(raw));
    const tick = [1, 2, 5, 10].find((k) => k * power >= raw) * power;
    const ticks = [];
    for (let t = Math.ceil(lo / tick) * tick; t <= hi + tick * 1e-6; t += tick) ticks.push(Number(t.toPrecision(12)));
    const base = H - 36;
    const parts = [
      s('title', { id: 'ag-svg-title' }, `${model.panelName}: the results, and their simple average`),
      s('desc', { id: 'ag-svg-desc' }, `${shown.length} results. ${summary()} The same numbers are in the table below.`),
    ];
    if (got) {
      const [a, b] = [x(got.mean - offset - got.quoted), x(got.mean - offset + got.quoted)];
      parts.push(s('rect', { class: 'ag-band', x: a, y: 4, width: Math.max(1, b - a), height: base - 4 }));
      parts.push(s('line', { class: 'ag-avg', x1: x(got.mean - offset), x2: x(got.mean - offset), y1: 4, y2: base }));
    }
    if (ref) parts.push(s('line', { class: 'ag-ref', x1: x(ref.value - offset), x2: x(ref.value - offset), y1: 4, y2: base }));
    shown.forEach((item, i) => {
      const [v, e] = spans[i];
      const y = 14 + i * ROW;
      const on = chosen.has(item.id);
      const name = item.name.length > (narrow.matches ? 19 : 36) ? `${item.name.slice(0, narrow.matches ? 18 : 35)}…` : item.name;
      const g = s('g', { class: `ag-mark${on ? ' is-on' : ''}`, 'data-id': item.id }, [
        s('text', { x: 2, y: y + 4, class: 'ag-label' }, name),
        s('line', { class: 'ag-bar', x1: x(v - e), x2: x(v + e), y1: y, y2: y }),
      ]);
      for (const [end, dir] of [[v - e, -1], [v + e, 1]]) {
        const at = x(end);
        g.append(end < lo || end > hi
          ? s('path', { class: 'ag-bar', d: `M${at - dir * 6} ${y - 4}L${at} ${y}L${at - dir * 6} ${y + 4}`, fill: 'none' })
          : s('line', { class: 'ag-bar', x1: at, x2: at, y1: y - 4, y2: y + 4 }));
      }
      g.append(s('circle', { class: 'ag-dot', cx: x(v), cy: y, r: 4.5 }));
      parts.push(g);
    });
    parts.push(s('line', { class: 'ag-axis', x1: L, x2: W - R, y1: base, y2: base }));
    const decimals = Math.max(0, -Math.floor(Math.log10(tick) + 1e-9));
    for (const t of ticks) {
      parts.push(s('line', { class: 'ag-axis', x1: x(t), x2: x(t), y1: base, y2: base + 4 }));
      parts.push(s('text', { class: 'ag-tick', x: x(t), y: base + 16, 'text-anchor': 'middle' }, t.toFixed(decimals)));
    }
    parts.push(s('text', { class: 'ag-tick', x: W - R, y: H - 4, 'text-anchor': 'end' }, panel.y.label));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren(...parts);
  }

  // ------------------------------------------------------------------ drawing it all
  function draw() {
    tell(dropped ? `${dropped} result${dropped > 1 ? 's' : ''} named in this link ${dropped > 1 ? 'were' : 'was'} left out: unknown here, or sharing data with another.` : '');
    const sigmas = entries().map((e) => e.sigma);
    const cap = sigmas.length ? maxShared(sigmas) : 0;
    const top = Math.floor(cap / step) * step;
    if (shared > top) shared = Number(top.toFixed(stepDigits));
    slider.max = String(Number(top.toFixed(stepDigits)));
    number.max = slider.max;
    slider.value = String(shared);
    number.value = String(Number(shared.toFixed(stepDigits)));
    sharedOut.textContent = `${withUnit(shared.toFixed(stepDigits))} of at most ${withUnit(top.toFixed(stepDigits))}`;
    slider.setAttribute('aria-valuetext', withUnit(shared.toFixed(stepDigits)));
    scaleBox.checked = scale;
    compare.value = reference;
    now = compute();
    for (const button of caseButtons) {
      const c = cases.find((x) => x.id === button.dataset.case);
      button.setAttribute('aria-pressed', String(c.points.length === chosen.size && c.points.every((id) => chosen.has(id))));
    }
    const byCase = new Set(cases.flatMap((c) => c.points));
    for (const item of ordered) {
      const cell = cells.get(item.id);
      const on = chosen.has(item.id);
      cell.row.hidden = !(showAll.checked || on || byCase.has(item.id) || !item.superseded);
      cell.row.classList.toggle('is-on', on);
      cell.box.checked = on;
      const measured = measurementOf(item);
      const held = on ? null : clash(item, now.list.map((e) => e.item), rules);
      // A result that shares data with a ticked one is not independent of the average: no pull.
      const value = held ? null : pull(measured, now.got, on);
      cell.pullCell.textContent = value === null ? '—' : `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(2)}`;
      const entry = now.list.find((e) => e.item.id === item.id);
      cell.weightCell.textContent = entry ? `${(entry.weight * 100).toFixed(entry.weight < 0.1 ? 1 : 0)} %` : '—';
      cell.note.textContent = held ? `Overlaps ${held.with.fullName}: ${held.why}`
        : measured.uneven ? 'Unequal errors up and down: their mean is used.' : '';
    }
    result.replaceChildren(...resultBlock());
    drawFigure();
  }

  // ------------------------------------------------------------------ taking it away
  const where = () => {
    const view = viewNow();
    const query = view ? `?${new URLSearchParams(view)}` : '';
    return { link: `${window.location.origin}${routePath({ type: 'view', slug: slugOf(plot, panelId) })}${query}`, accessed: accessDate() };
  };
  const ruleSources = sources.byId || {};
  const used = () => {
    const items = now.list.map((e) => e.item);
    if (now.ref && !chosen.has(now.ref.item.id)) items.push(now.ref.item);
    return { ...model, items };
  };
  const csv = () => csvText({
    model, unit, result: now.got, scale, chosen: now.list, reference: now.ref, rules: facts.rules, ruleSources,
  }, where());
  const citation = () => {
    const methods = [...new Set(facts.rules.flatMap((r) => r.sources))].map((id) => `${ruleSources[id]?.title} (${ruleSources[id]?.url})`).join('; ');
    return `${citationText(used(), where())} Method: ${methods}. The average is made on the page, not published.`;
  };
  const action = (id, words, run) => {
    const button = h('button', { type: 'button', class: 'text-btn ag-btn', id }, words);
    button.addEventListener('click', run);
    return button;
  };
  const copyBox = h('div', {});
  const name = (ext) => fileName(['agree', plot, panelId === 'main' ? '' : panelId], ext);
  const actions = h('div', { class: 'ag-actions' }, [
    action('ag-csv', 'Download the numbers (CSV)', () => downloadFile(name('csv'), csv(), 'text/csv')),
    action('ag-cite', 'Copy citation', async () => {
      const text = citation();
      copyBox.replaceChildren();
      try {
        await navigator.clipboard.writeText(text);
        host.announce('Citation copied.');
        copyBox.append(h('p', { class: 'ag-note' }, 'Citation copied.'));
      } catch (error) {
        const area = h('textarea', { class: 'ag-citation', readonly: true, rows: 6, 'aria-label': 'Citation' }, text);
        copyBox.append(h('p', { class: 'ag-note' }, 'Copying was not allowed here. The citation is selected below.'), area);
        area.focus();
        area.select();
      }
    }),
    action('ag-bib', 'Download BibTeX', () => downloadFile(name('bib'), bibtexText(used()), 'application/x-bibtex')),
  ]);

  const leftOut = h('section', { class: 'ag-left' }, [
    h('h3', {}, 'What this leaves out'),
    h('ul', {}, [
      'Errors shared between some results and not others: parton distributions, energy scales, detector models. Experts give each pair its own correlation, so their answer differs. The slider is one common error for all of them, no more.',
      'Shifting each result to the same assumptions before combining, as a published combination does.',
      'The shape of an uneven error: the two sides are averaged, and every error is treated as Gaussian.',
      'Which data two results share is judged from what the Atlas records (which result replaced which, the experiment, the decay channel, the run). Where that is not enough to show the data are separate, the pair is refused.',
      ...panel.left_out,
    ].map((line) => h('li', {}, line))),
  ]);

  const root = h('div', { class: 'ag' }, [
    badge, lede,
    cases.length
      ? h('div', { class: 'ag-cases', role: 'group', 'aria-label': 'Published combinations to start from' }, [h('span', {}, 'Start from a published combination:'), ...caseButtons])
      : h('p', { class: 'ag-note' }, 'The Atlas holds no published combination with a list of inputs for this quantity. The ticked set to start with is this page’s own choice: results still standing that share no data, the most precise first.'),
    result, controls, problem, figure,
    h('label', { class: 'ag-check' }, [showAll, ' Also list results that later ones replaced']),
    h('div', { class: 'ag-tablewrap' }, table),
    cannot, actions, copyBox, leftOut,
    h('h3', {}, 'Another quantity'), panelLinks(),
  ]);
  host.body.append(root);

  host.method.append(
    h('p', {}, 'Each result counts with weight 1/σ², so the average sits nearest the most precise ones. χ² adds up how far each sits from it in units of its own error; if the results only scatter by chance it comes out near the number of results minus one.'),
    h('ul', { class: 'ag-rules' }, facts.rules.map((rule) => h('li', {}, [
      h('strong', {}, `${rule.title}: `), h('span', {}, rule.formula),
      h('details', {}, [
        h('summary', {}, 'Source'),
        quoteView(rule.quote),
        h('p', { class: 'ag-sub' }, [rule.locator, '. ', ...rule.sources.map((id) => (ruleSources[id] ? external(ruleSources[id].url, ruleSources[id].title) : id))]),
      ]),
    ]))),
    h('p', {}, 'Pull of a ticked result: (x − x̄) / √(σ² − δx̄²), because it is part of the average it is compared with. Of an unticked one: (x − x̄) / √(σ² + δx̄²); none is given where it shares data with a ticked one.'),
  );

  // A shared error is one more assumption of this page; the sentence goes with the picture.
  host.setExporter(() => ({
    figures: [svg],
    notes: [
      `${BADGE}. ${now.got ? `${meanText()}, from ${now.got.n} results` : 'Nothing ticked'}${shared > 0 ? `, with a shared error of ${withUnit(shared.toFixed(stepDigits))}` : ''}.`,
      `Every value is cited at ${where().link}`,
    ],
  }));

  const onNarrow = () => drawFigure();
  narrow.addEventListener('change', onNarrow);
  draw();

  return {
    update(next) {
      const said = JSON.stringify(next.agreeView ?? null);
      if (said === written) return;
      written = said;
      read(next.agreeView);
      draw();
    },
    destroy() { narrow.removeEventListener('change', onNarrow); },
  };
}
