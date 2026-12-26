// neutron-edm.js — /atlas/view/neutron-edm: the four knobs of a neutron electric-dipole search.
// Change the electric field, the precession time, the number of neutrons and the fringe visibility,
// and see the Ramsey fringe, the sensitivity beside the published limits and the days of running.
// The arithmetic is neutron-edm-model.js's; every constant and published number is in
// models/neutron-edm.json (A65). SVG and HTML only; the drawings do not move on their own.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import {
  CONTROLS, asymmetry, bestStorageTime, downloadRows, frequencyShift, fringe, fromAddress, gains, normaliseInputs,
  presets, psiGap, publishedChecks, results, scatter, toAddress, warnings,
} from './neutron-edm-model.js';

const CSS_HREF = '/atlas/neutron-edm.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const PSI = 'src:precision-2-psi-nedm-prl-2020-arxiv';
const N2 = 'src:precision-2-n2edm-design-arxiv-2101-08730';
const KEYS = ['ed1', 'ed2', 'ed3', 'ed4'];
const CSV_HEADER = ['kind', 'name', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator'];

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

// Three figures, without an exponent for the sizes this page meets.
const three = (v) => (v == null ? 'none' : Number(v.toPrecision(3)).toLocaleString('en-US', { maximumSignificantDigits: 3 }));
const two = (v) => v.toFixed(2);
const sup = (n) => String(n).replace(/./g, (c) => ({ '-': '\u207b' }[c] ?? '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079'[c]));
const E26 = '\u00d7 10\u207b\u00b2\u2076 e cm';
const dipole = (v) => (v == null ? 'none' : `${three(v)} ${E26}`);
const minus = (text) => text.replace('-', '\u2212');
const microhertz = (v) => (v == null ? 'none' : `${three(v)} \u00b5Hz`);

// The counts have logarithmic sliders of 1000 steps.
const toStep = (v, c) => Math.round((1000 * Math.log(v / c.min)) / Math.log(c.max / c.min));
const fromStep = (n, c) => Math.round(Number((c.min * (c.max / c.min) ** (n / 1000)).toPrecision(3)));

/** A typed or dragged value as the address can say it: three decimals at most, counts whole. */
const said = (name, v) => {
  if (v === '' || v == null || !Number.isFinite(Number(v))) return null;
  return CONTROLS[name].integer ? Math.round(Number(v)) : Math.round(Number(v) * 1000) / 1000;
};

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail('There is no such page. The neutron electric-dipole page is at /atlas/view/neutron-edm.');
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getNeutronEdm(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const fact = (key) => data.facts[key].value;
  const cases = presets(data);
  const published = cases[0].inputs;
  const defaults = toAddress(published);
  const gap = psiGap(data);
  const checks = Object.fromEntries(publishedChecks(data).map((c) => [c.id, c]));
  const best = bestStorageTime(data);
  const restore = (view) => fromAddress({ ...defaults, ...(view || {}) });
  let address = JSON.stringify(ctx.edm ?? null);
  let inputs = restore(ctx.edm);
  let now = results(data, inputs);
  let timer = 0;
  let spoken = 0;
  let destroyed = false;

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };

  host.setTitle('The four knobs of a neutron electric-dipole search');
  host.setSubtitle(h('span', { class: 'ed-badge', id: 'ed-badge' },
    `Counting statistics only: the best case. PSI\u2019s published statistical error is ${Math.round(100 * (gap.ratio - 1))} % larger.`));

  // ------------------------------------------------------------------ the knobs
  const fields = {};
  const boxes = {};
  const sliders = {};
  const gainOut = {};
  const logged = (name) => CONTROLS[name].integer;

  function knob(name, label, unit) {
    const c = CONTROLS[name];
    const slider = h('input', { type: 'range', id: `ed-${name}`, min: logged(name) ? 0 : c.min, max: logged(name) ? 1000 : c.max, step: logged(name) ? 1 : c.step });
    const box = h('input', { type: 'number', id: `ed-${name}-box`, class: 'ed-box', min: c.min, max: c.max, step: 'any', inputmode: 'decimal', 'aria-label': `${label}${unit ? ` in ${unit}` : ''}, typed` });
    sliders[name] = slider;
    boxes[name] = box;
    slider.addEventListener('input', () => change({ [name]: logged(name) ? fromStep(Number(slider.value), c) : Number(slider.value) }));
    box.addEventListener('change', () => change({ [name]: box.value === '' ? published[name] : Number(box.value) }, true));
    fields[name] = h('div', { class: 'ed-control' }, [
      h('label', { class: 'ed-label', for: `ed-${name}` }, label), slider, box, h('span', { class: 'ed-unit' }, unit)]);
    return fields[name];
  }
  const gainLine = (id) => { gainOut[id] = h('p', { class: 'ed-gain', 'data-gain': id }); return gainOut[id]; };
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn ed-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };
  const caseButtons = cases.map((p) => button(`ed-case-${p.id}`, p.label, () => set(p.inputs)));
  const countLine = h('p', { class: 'ed-gain', id: 'ed-counted' });

  const controls = h('div', { class: 'ed-controls' }, [
    h('fieldset', {}, [h('legend', {}, 'E: the electric field'), knob('field', 'Electric field', 'kV/cm'), gainLine('field')]),
    h('fieldset', {}, [h('legend', {}, 'T: the precession time'), knob('time', 'Free precession time', 's'), countLine, gainLine('time')]),
    h('fieldset', {}, [h('legend', {}, 'N: the neutrons counted'), knob('neutrons', `Neutrons per cycle at ${fact('psi_time')} s`, ''), knob('cycles', 'Cycles', ''), gainLine('neutrons')]),
    h('fieldset', {}, [h('legend', {}, '\u03b1: the fringe visibility'), knob('visibility', 'Visibility, 0 to 1', ''), gainLine('visibility')]),
  ]);
  const caseRow = h('div', { class: 'ed-row', role: 'group', 'aria-label': 'Published cases' }, [h('span', {}, 'Start from:'), ...caseButtons]);

  // ------------------------------------------------------------------ what comes out
  const verdict = h('p', { class: 'ed-verdict', id: 'ed-verdict' });
  const warnBox = h('ul', { class: 'ed-warnings', id: 'ed-warnings' });
  const cardOut = {};
  const card = (id, words) => {
    cardOut[id] = h('dd', { class: 'ed-num', 'data-value': id });
    return h('div', {}, [h('dt', {}, words), cardOut[id]]);
  };
  const cards = h('dl', { class: 'ed-cards' }, [
    card('stat', 'Statistical error, counting only (1\u03c3)'),
    card('limit', `90 % limit a null result would set (with the ${fact('psi_sys')} ${E26} floor)`),
    card('days', `Days of non-stop running (cycles \u00d7 (T + ${fact('dead_time')} s))`),
    card('counted', 'Neutrons counted in all cycles'),
  ]);

  const figure = (id, caption) => {
    const title = s('title', { id: `ed-t-${id}` });
    const desc = s('desc', { id: `ed-d-${id}` });
    const svg = s('svg', { class: 'ed-svg', role: 'img', 'aria-labelledby': `ed-t-${id} ed-d-${id}`, 'data-export-figure': '', id: `ed-${id}` });
    return { svg, title, desc, el: h('figure', { class: 'ed-figure', 'data-figure': id }, [svg, h('figcaption', {}, caption)]) };
  };
  const fringeFig = figure('fringe', [h('span', { class: 'ed-badge', id: 'ed-madeup' }, 'Made-up counts'),
    ' The curve is calculated; the points are random counting scatter, not data: eight cycles at each of the four working points, spread sideways so they can be seen. Longer T: a narrower fringe. Lower visibility: a flatter one.']);
  const axisFig = figure('axis', `Smaller is better; each step along the axis is a factor of ten. The n2EDM goal is a 1\u03c3 sensitivity, not a limit: compare it with your statistical error, not with your 90 % limit.`);

  const W = 340; const L = 40; const R = 8; const TOP = 14; const BOT = 190;
  function drawFringe() {
    const f = fringe(data, inputs);
    const x = (df) => L + ((df + f.span) / (2 * f.span)) * (W - L - R);
    const y = (a) => TOP + ((1 - a) / 2) * (BOT - TOP);
    const d = f.curve.map((p, i) => `${i ? 'L' : 'M'} ${two(x(p.df))} ${two(y(p.a))}`).join(' ');
    // The made-up points are spread sideways, never over more than half a fringe half-width.
    const step = Math.min(2.4, (x(f.halfWidth) - x(0)) / 14);
    const parts = [fringeFig.title, fringeFig.desc];
    for (const a of [-1, 0, 1]) {
      parts.push(s('line', { class: 'ed-grid', x1: L, x2: W - R, y1: y(a), y2: y(a) }),
        s('text', { x: L - 6, y: y(a) + 4, 'text-anchor': 'end' }, a > 0 ? '+1' : String(a).replace('-', '\u2212')));
    }
    for (const t of [-1, -0.5, 0, 0.5, 1]) {
      const df = t * f.span;
      parts.push(s('text', { x: x(df), y: BOT + 16, 'text-anchor': t === -1 ? 'start' : t === 1 ? 'end' : 'middle' }, minus(three(df))));
    }
    parts.push(s('text', { x: (L + W - R) / 2, y: BOT + 34, 'text-anchor': 'middle' }, 'Frequency offset from resonance, mHz'),
      s('text', { x: 12, y: (TOP + BOT) / 2, 'text-anchor': 'middle', transform: `rotate(-90 12 ${(TOP + BOT) / 2})` }, 'Asymmetry'),
      s('path', { class: 'ed-curve', d }),
      ...scatter(data, inputs).map((p, i) => s('circle', { class: 'ed-point', cx: two(x(p.df) + ((i % 8) - 3.5) * step), cy: two(y(p.a)), r: 1.8 })));
    fringeFig.title.textContent = 'The Ramsey fringe: asymmetry against frequency offset';
    fringeFig.desc.textContent = `A cosine of height ${inputs.visibility} and half-width ${three(f.halfWidth)} mHz, drawn from minus to plus ${three(f.span)} mHz, with made-up points at four working points.`;
    fringeFig.svg.setAttribute('viewBox', `0 0 ${W} ${BOT + 42}`);
    fringeFig.svg.replaceChildren(...parts);
  }

  // The marks on the sensitivity axis, one row each.
  const marks = () => [
    { id: 'your-limit', label: 'Your 90 % limit', value: now.limit, kind: 'yours', what: '90 % limit, floor included' },
    { id: 'your-stat', label: 'Your statistical error (1\u03c3)', value: now.stat, kind: 'yours', what: '1\u03c3, counting only' },
    ...now.comparisons.map((c) => ({ id: c.id, label: `${c.label} limit`, value: c.limit, printed: data.facts[c.id].value.toFixed(1), kind: 'limit', what: '90 % limit, published', source: data.facts[c.id].sources[0] })),
    { id: 'goal', label: 'n2EDM goal (1\u03c3, not a limit)', value: now.goal.sigma, printed: String(now.goal.sigma), kind: 'goal', what: '1\u03c3 sensitivity, design', source: data.facts.n2_sigma_final.sources[0] },
  ];

  function drawAxis() {
    const list = marks();
    const values = list.map((m) => m.value).filter((v) => v > 0);
    const lo = Math.floor(Math.log10(Math.min(...values)) - 0.05);
    const hi = Math.ceil(Math.log10(Math.max(...values)) + 0.05);
    const x = (v) => 12 + ((Math.log10(v) - lo) / (hi - lo)) * (W - 24);
    const ROW = 36;
    const end = list.length * ROW + 4;
    const every = Math.max(1, Math.ceil((hi - lo) / 6));
    const parts = [axisFig.title, axisFig.desc];
    for (let p = lo; p <= hi; p += 1) {
      parts.push(s('line', { class: 'ed-grid', x1: x(10 ** p), x2: x(10 ** p), y1: 0, y2: end }));
      if ((p - lo) % every === 0) {
        parts.push(s('text', { x: x(10 ** p), y: end + 16, 'text-anchor': p === lo ? 'start' : p === hi ? 'end' : 'middle' }, `10${sup(p - 26)}`));
      }
    }
    parts.push(s('text', { x: W / 2, y: end + 34, 'text-anchor': 'middle' }, 'Neutron electric dipole moment, e cm'));
    list.forEach((m, i) => {
      const top = i * ROW;
      parts.push(s('text', { class: 'ed-marklabel', x: 8, y: top + 15 }, `${m.label}: ${m.value == null ? 'no measurement' : `${m.printed ?? three(m.value)}\u00d710\u207b\u00b2\u2076`}`));
      if (m.value == null) return;
      const cx = x(m.value);
      const cy = top + 26;
      parts.push(s('line', { class: 'ed-lane', x1: 8, x2: W - 8, y1: cy, y2: cy }));
      parts.push(m.kind === 'goal'
        ? s('path', { class: 'ed-mark ed-goal', 'data-mark': m.id, d: `M ${two(cx)} ${cy - 7} l 7 7 l -7 7 l -7 -7 z` })
        : s('circle', { class: `ed-mark ed-${m.kind}`, 'data-mark': m.id, cx: two(cx), cy, r: 6 }));
    });
    axisFig.title.textContent = 'Sensitivity on a logarithmic axis: yours beside the published limits';
    axisFig.desc.textContent = list.map((m) => `${m.label}: ${dipole(m.value)}.`).join(' ');
    axisFig.svg.setAttribute('viewBox', `0 0 ${W} ${end + 42}`);
    axisFig.svg.replaceChildren(...parts);
  }

  // ------------------------------------------------------------------ the frequency shift, in numbers
  const shiftText = h('p', { id: 'ed-shift' });
  const shiftNote = h('p', { class: 'ed-small', id: 'ed-shift-note' });
  const shiftBox = h('section', { class: 'ed-shift', 'aria-labelledby': 'ed-shift-head' }, [
    h('h3', { id: 'ed-shift-head' }, 'What you would have to see'),
    shiftText,
    shiftNote,
  ]);

  const HEADS = ['Mark', 'What it is', 'Dipole moment', 'Frequency shift on reversing your E', 'Your 90 % limit \u00f7 this limit'];
  const tbody = h('tbody', {});
  const pointsBody = h('tbody', {});
  const scroll = (id, caption, heads, body) => h('div', { class: 'ed-scroll', tabindex: '0', role: 'region', 'aria-labelledby': `${id}-caption` },
    h('table', { class: 'ed-table', id }, [h('caption', { id: `${id}-caption` }, caption),
      h('thead', {}, h('tr', {}, heads.map((words) => h('th', { scope: 'col' }, words)))), body]));
  const table = scroll('ed-table', 'The sensitivity axis as numbers', HEADS, tbody);
  const POINT_HEADS = ['Working point, mHz', 'Calculated asymmetry', 'Mean of the made-up points'];
  const points = scroll('ed-points', 'The fringe at its four working points (the points are made up)', POINT_HEADS, pointsBody);
  const rowOf = (id, heads, cells) => h('tr', { 'data-row': id }, [h('th', { scope: 'row' }, cells[0]),
    ...cells.slice(1).map((v, i) => h('td', { 'data-label': heads[i + 1] }, v))]);

  // ------------------------------------------------------------------ the reading of the case
  function sayVerdict() {
    const at = JSON.stringify(toAddress(inputs));
    const which = cases.find((p) => JSON.stringify(toAddress(p.inputs)) === at)?.id ?? 'own';
    verdict.dataset.case = which;
    caseButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(cases[i].id === which)));
    if (which === 'psi-2020') {
      verdict.replaceChildren('Published case: PSI\u2019s 2020 measurement. Counting neutrons alone, the formula gives a statistical error of ',
        h('strong', {}, dipole(now.stat)), '; ', link(PSI, 'the paper publishes'), ' ', h('strong', {}, dipole(fact('psi_stat'))),
        `, ${two(gap.ratio)} times larger. ${fact('psi_zero_field_cycles')} of every ${fact('psi_zero_field_cycles') + fact('psi_field_cycles')} cycles had no electric field (\u00d7${two(gap.zeroField)}) and the working points were off the best ones (\u00d7${two(gap.workingPoints)}). That leaves \u00d7${two(gap.rest)}, of which some is rounding (\u00d7${two(gap.fitRest)} against the two analyses\u2019 fit errors, ${fact('psi_fit_error_1')} and ${fact('psi_fit_error_2')}); the paper does not break down the rest. The formula\u2019s 90 % limit, ${dipole(now.limit)}, is therefore a best case: from the published errors the same rule gives ${three(checks['psi-limit'].computed)}, and PSI quotes ${fact('psi_limit')}.`);
    } else if (which === 'n2edm') {
      verdict.replaceChildren('Design case: n2EDM, ', link(N2, 'the next PSI experiment'), '. The formula gives a statistical error of ',
        h('strong', {}, dipole(now.stat)), `; the design paper\u2019s goal is ${dipole(fact('n2_sigma_final'))} (1\u03c3). The floor kept on this page, ${fact('psi_sys')} ${E26}, is PSI\u2019s and is larger than that goal: n2EDM is built to lower it, which this page does not model. Compare the goal with the statistical error alone.`);
    } else verdict.replaceChildren('Your own case. The buttons under \u201cStart from\u201d bring back a published one.');
  }

  function draw() {
    now = results(data, inputs);
    const g = gains(data, inputs);
    sayVerdict();
    for (const name of Object.keys(CONTROLS)) {
      const c = CONTROLS[name];
      const v = inputs[name];
      sliders[name].value = String(logged(name) ? toStep(v, c) : v);
      sliders[name].setAttribute('aria-valuetext', `${v.toLocaleString('en-US')} ${c.unit}`.trim());
      // Also while the box has the focus: Enter on a value out of range must show the one that is used.
      if (boxes[name].value !== String(v)) boxes[name].value = String(v);
    }
    const times = (f) => `multiplies the statistical error by ${two(f)}`;
    gainOut.field.textContent = `Doubling E ${times(g.field)}.`;
    gainOut.neutrons.textContent = `Doubling the neutrons, per cycle or in cycles, ${times(g.neutrons)}.`;
    gainOut.visibility.textContent = `Doubling \u03b1 ${times(g.visibility)}.`;
    gainOut.time.textContent = `Doubling T ${times(g.time)} with storage losses, ${two(g.timeWithoutLosses)} if none were lost. With these losses, a given number of days is best spent at T = ${best} s. The losses are the n2EDM simulation\u2019s: these two figures are not PSI\u2019s own.`;
    countLine.textContent = `Counted per cycle at T = ${three(inputs.time)} s: ${Math.round(now.counted).toLocaleString('en-US')} neutrons.`;
    cardOut.stat.textContent = dipole(now.stat);
    cardOut.limit.textContent = dipole(now.limit);
    cardOut.days.textContent = three(now.days);
    cardOut.counted.textContent = three(now.totalCounted);
    warnBox.replaceChildren(...warnings(data, inputs).map((w) => h('li', { 'data-warning': w.id }, w.text)));
    drawFringe();
    drawAxis();
    shiftText.replaceChildren(...(now.limit == null ? ['With no visibility there is no measurement.'] : [
      'A dipole at your 90 % limit would move the frequency by ', h('strong', { 'data-value': 'shift' }, microhertz(now.shifts.yours)),
      ' when E is reversed. One cycle measures the frequency to ', h('strong', { 'data-value': 'ferr' }, microhertz(now.frequencyError)),
      now.frequencyError > now.shifts.yours && inputs.cycles > 1 ? ', counting only; all the cycles together are needed.' : ', counting only.']));
    // One unit of the drawing's width is about 0.055 mHz at the usual axis: below that nothing would move.
    const seen = now.limit != null && now.shifts.yours / 1000 > (2 * fringe(data, inputs, undefined, 1).span) / (W - L - R);
    shiftNote.textContent = `Reversing E against the magnetic field changes the neutron\u2019s frequency by 2 d E / (\u03c0\u210f). ${seen ? 'The fringe above is drawn without it.' : 'For the dipoles on the axis it is far too small to see on the fringe above, so it is written here and in the table.'}`;
    tbody.replaceChildren(...marks().map((m) => rowOf(m.id, HEADS, [
      m.source ? link(m.source, m.label) : m.label, m.what, m.printed ? `${m.printed} ${E26}` : dipole(m.value),
      m.value == null ? 'none' : microhertz(frequencyShift(data, m.value, inputs.field)),
      m.kind === 'limit' && now.limit != null ? three(now.limit / m.value) : '\u2013',
    ])));
    const made = scatter(data, inputs);
    pointsBody.replaceChildren(...fringe(data, inputs, undefined, 1).working.map((df, i) => {
      const mine = made.slice(8 * i, 8 * i + 8);
      return rowOf(`w${i}`, POINT_HEADS, [three(df), asymmetry(data, inputs, df).toFixed(3), (mine.reduce((sum, p) => sum + p.a, 0) / mine.length).toFixed(3)].map(minus));
    }));
    host.exportChanged();
  }

  // ------------------------------------------------------------------ changing
  function set(next) {
    inputs = normaliseInputs(next);
    draw();
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => {
      host.announce(now.stat == null ? 'No visibility: no measurement.'
        : `Statistical error ${three(now.stat)}, 90 percent limit ${three(now.limit)} times 10 to the minus 26 e centimetres, ${three(now.days)} days.`);
    }, 600);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      const at = toAddress(inputs);
      const changed = Object.fromEntries(KEYS.filter((k) => at[k] !== defaults[k]).map((k) => [k, at[k]]));
      const edm = Object.keys(changed).length ? changed : null;
      address = JSON.stringify(edm);
      state.patchQuietly({ edm });
    }, 250);
  }
  function change(patch) {
    const next = { ...inputs };
    for (const [name, v] of Object.entries(patch)) next[name] = said(name, v) ?? published[name];
    set(next);
  }

  // ------------------------------------------------------------------ taking the numbers away
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const ids = Object.keys(data.references);
  const citationList = () => [
    `HEP Atlas, \u201cThe four knobs of a neutron electric-dipole search\u201d, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...ids.map((id, i) => `[${i + 1}] ${data.references[id]}. ${sources.byId?.[id]?.url ?? ''}`.trim()),
  ].join('\n');
  const bibtex = () => `${ids.map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    if (made.ok) return made.text.trim();
    // A page or review with neither a DOI nor an arXiv number on file: cited by its address.
    const year = src.date ? `\n  year = {${String(src.date).slice(0, 4)}},` : '';
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},${year}\n  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const csv = () => buildCsv({
    preamble: ['HEP Atlas: the four knobs of a neutron electric-dipole search', `Link: ${where()}`, `Data version: ${data.version}`, `Accessed: ${accessDate()}`,
      'Outputs are this page\u2019s estimates: counting statistics only, a fixed systematic floor. The fringe points on screen are made up and are not listed.'],
    header: CSV_HEADER,
    rows: downloadRows(data, inputs).map((r) => [r.kind, r.name, r.value, r.unit, r.source, r.paper, r.quote, r.locator]),
  });
  const actions = h('div', { class: 'ed-row ed-actions' }, [
    button('ed-csv', 'Download the numbers (CSV)', () => downloadFile('neutron-edm.csv', csv(), 'text/csv')),
    button('ed-cite', 'Download the sources (text)', () => downloadFile('neutron-edm-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('ed-bib', 'Download BibTeX', () => downloadFile('neutron-edm.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the method, and what is left out
  const method = h('section', { class: 'ed-method', 'aria-labelledby': 'ed-method-head' }, [
    h('h3', { id: 'ed-method-head' }, 'The method'),
    h('p', {}, ['\u03c3(d) = \u210f / (2 \u03b1 E T \u221aN). The error on the dipole moment falls in proportion to the visibility \u03b1, the field E and the time T, and only as the square root of the number N of neutrons counted: the counting error of a spin that precesses for T in a field E. ',
      link(N2, 'n2EDM design paper, Eq. 14'), '.']),
    h('p', {}, [`A null result then limits |d| to \u221a${fact('delta_chi2_90')} \u00d7 \u221a(statistical\u00b2 + systematic\u00b2) at 90 % (`,
      link(data.facts.delta_chi2_90.sources[0], 'PDG review of statistics'), `). The number of neutrons falls with storage time as exp(\u2212T/${fact('storage_tau_fast')} s) + exp(\u2212T/${fact('storage_tau_slow')} s).`]),
  ]);
  const assumed = h('section', { class: 'ed-assumed', 'aria-labelledby': 'ed-assumed-head' }, [
    h('h3', { id: 'ed-assumed-head' }, 'What is held fixed, and whose it is'),
    h('ul', {}, [
      `Systematic floor: ${fact('psi_sys')} ${E26}, PSI 2020\u2019s, held fixed. Real systematics change with the knobs.`,
      'Storage losses: the n2EDM chambers\u2019 simulated curve, also used for the smaller PSI chamber, whose own measured counts fall more slowly at long times.',
      `Time between precessions: ${fact('dead_time')} s, the n2EDM design\u2019s, used for every case.`,
    ].map((words) => h('li', {}, words))),
  ]);
  const omitted = h('section', { class: 'ed-left', 'aria-labelledby': 'ed-left-head' }, [
    h('h3', { id: 'ed-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'Every systematic effect beyond the fixed floor: magnetic-field gradients and the motional field grow or shrink with the knobs.',
      `Visibility falling with storage time (${fact('visibility_initial')} at the start, about ${fact('psi_visibility')} after ${fact('psi_time')} s): here the knobs are independent.`,
      'The spread of neutron speeds, the fit at the four working points, the two chambers of n2EDM and the downtime of the neutron source.',
      `The ${fact('psi_pulse_time')} s pulses in the counting formula (they do enter the fringe width): with them the error would be 1.4 % smaller at 180 s and 20 % smaller at 10 s.`,
    ].map((words) => h('li', {}, words))),
  ]);

  const root = h('div', { class: 'ed-page' }, [
    h('p', { class: 'ed-intro' }, 'A neutron with an electric dipole moment would precess a little faster or slower when an electric field is turned round. None has been seen. How small a moment a search can exclude depends on four numbers: turn them.'),
    verdict, caseRow, controls, warnBox, cards,
    h('div', { class: 'ed-figures' }, [fringeFig.el, axisFig.el]),
    shiftBox, actions, table, points, method, assumed, omitted,
  ]);
  host.body.append(root);

  host.method.append(
    h('p', {}, 'Every constant and published number on this page, as its source prints it:'),
    h('ul', {}, Object.values(data.facts).map((f) => h('li', {}, [`${f.display}: `, h('q', {}, f.quote), ` (${f.locator}) `, link(f.sources[0], 'source')]))),
  );

  host.setExporter(() => ({
    figures: [fringeFig.svg, axisFig.svg],
    layout: 'row',
    notes: [
      `E = ${inputs.field} kV/cm, T = ${inputs.time} s, ${inputs.neutrons} neutrons per cycle, ${inputs.cycles} cycles, visibility ${inputs.visibility}.`,
      'Counting statistics only, the best case. The points on the fringe are made up.',
    ],
  }));

  draw();

  return {
    update(next) {
      const text = JSON.stringify(next.edm ?? null);
      if (text === address) return; // only the year moved
      address = text;
      inputs = restore(next.edm);
      draw();
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(timer);
      window.clearTimeout(spoken);
    },
  };
}
