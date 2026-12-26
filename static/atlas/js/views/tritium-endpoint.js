// tritium-endpoint.js — /atlas/view/tritium-endpoint: move the neutrino mass, the endpoint, the
// resolution, the background and the time and see the end of the tritium spectrum answer; then
// turn a fitted mass squared into KATRIN's two published kinds of upper limit. The arithmetic is
// tritium-endpoint-model.js's (its design note says what to draw and what is illustrative); every
// published figure is in models/tritium-endpoint.json (A58). SVG and HTML only.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import {
  CONTROLS, SET_POINTS, compute, defaults, clampInputs, differentialRate, downloadRows, limits, spectrum,
} from './tritium-endpoint-model.js';

const CSS_HREF = '/atlas/tritium-endpoint.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const TITLE = 'Weigh the neutrino at the tritium endpoint';
/* The stretch of set points that is drawn and tabled: eV below the endpoint (negative: above). */
const FROM = 10; const TO = -5;
const PANEL_ONE = ['massSquared', 'shift', 'resolution', 'background', 'days'];
const PANEL_TWO = ['bestFit', 'error'];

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

const minus = (text) => String(text).replace(/-/g, '\u2212');
const fixed = (x, n) => minus(Number(x).toFixed(n).replace(/^-(0(\.0+)?)$/, '$1'));
const whole = (x) => Math.round(x).toLocaleString('en-US');
const sig = (x, n = 3) => minus(Number(x.toPrecision(n)));
/* a rate in the table: no powers of ten for what is next to nothing */
const rateText = (r) => (r > 0 && r < 0.0001 ? 'below 0.0001' : r === 0 ? '0' : r.toPrecision(3));
const DIGITS = { massSquared: 2, shift: 2, resolution: 1, background: 0, days: 0, bestFit: 2, error: 2 };

/* Round numbers for an axis from lo to hi. */
function ticks(lo, hi, want = 5) {
  const raw = (hi - lo) / want;
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = unit * [1, 2, 5, 10].find((m) => m * unit >= raw);
  const out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

/* A frame with axes, `width` pixels wide so that its letters keep their size on a phone.
 * Returns the parts to draw and the two scales. */
function frame({ width, height, xDomain, yDomain, xLabel, yLabel, xTicks }) {
  const L = 52; const R = 12; const T = 26; const B = 40;
  const x = (v) => L + ((v - xDomain[0]) / (xDomain[1] - xDomain[0])) * (width - L - R);
  const y = (v) => height - B - ((v - yDomain[0]) / (yDomain[1] - yDomain[0])) * (height - T - B);
  const parts = [s('text', { class: 'te-axis', x: 4, y: 17 }, yLabel)];
  for (const v of ticks(...yDomain, 4)) {
    parts.push(s('line', { class: 'te-grid', x1: L, x2: width - R, y1: y(v), y2: y(v) }),
      s('text', { class: 'te-tick', x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, minus(v)));
  }
  for (const v of xTicks || ticks(...xDomain, width < 420 ? 4 : 8)) {
    parts.push(s('line', { class: 'te-mark', x1: x(v), x2: x(v), y1: height - B, y2: height - B + 4 }),
      s('text', { class: 'te-tick', x: x(v), y: height - B + 17, 'text-anchor': 'middle' }, minus(v)));
  }
  parts.push(s('line', { class: 'te-mark', x1: L, x2: width - R, y1: height - B, y2: height - B }),
    s('text', { class: 'te-axis', x: (L + width - R) / 2, y: height - 5, 'text-anchor': 'middle' }, xLabel));
  const path = (points) => points.map(([a, b], i) => `${i ? 'L' : 'M'} ${x(a).toFixed(1)} ${y(b).toFixed(1)}`).join(' ');
  return { parts, x, y, path };
}

const range = (from, to, n) => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail(`There is no such page. \u201c${TITLE}\u201d is at /atlas/view/tritium-endpoint.`);
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getTritium(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const fact = (key) => data.facts[key];
  const published = defaults(data);
  const control = Object.fromEntries(CONTROLS.map((c) => [c.name, c]));
  let view = ctx.tritium ?? null;
  let address = JSON.stringify(view);
  let now = clampInputs(data, view || {});
  let result = null;
  let frameId = 0;
  let timer = 0;
  let spoken = 0;
  let destroyed = false;

  host.setTitle(TITLE);
  host.setSubtitle(h('span', { class: 'te-badge', id: 'te-badge' },
    'Simplified model, not KATRIN data: every curve here is computed, none is measured.'));

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };
  const paper = (key, words) => link(fact(key).sources[0], words);

  // ------------------------------------------------------------------ controls
  const inputs = {};
  const outputs = {};
  const slider = (name) => {
    const c = control[name];
    inputs[name] = h('input', { type: 'range', id: `te-${name}`, min: c.min, max: c.max, step: c.step });
    outputs[name] = h('output', { class: 'te-num', for: `te-${name}` });
    inputs[name].addEventListener('input', () => change({ [name]: Number(inputs[name].value) }));
    return h('label', { class: 'te-control' }, [h('span', { class: 'te-label' }, c.label), inputs[name], outputs[name]]);
  };
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn te-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };
  const resetTo = (names) => Object.fromEntries(names.map((n) => [n, null]));

  // ------------------------------------------------------------------ figures
  const figure = (id, extra = '') => {
    const title = s('title', { id: `te-t-${id}` });
    const desc = s('desc', { id: `te-d-${id}` });
    const svg = s('svg', { class: 'te-svg', id: `te-fig-${id}`, role: 'img', 'aria-labelledby': `te-t-${id} te-d-${id}`, 'data-export-figure': '' });
    const caption = h('figcaption', {});
    return { svg, title, desc, caption, el: h('figure', { class: `te-figure ${extra}`.trim() }, [svg, caption]) };
  };
  const figRate = figure('rate');
  const figPull = figure('pull');
  const figSource = figure('source');
  const figError = figure('error');
  const figLimit = figure('limit');
  const figures = [figRate, figPull, figSource, figError, figLimit];

  const widthOf = (f) => Math.max(260, Math.min(760, Math.round(f.el.clientWidth || 640)));
  const show = (f, width, height, title, desc, parts) => {
    f.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    f.title.textContent = title;
    f.desc.textContent = desc;
    f.svg.replaceChildren(f.title, f.desc, ...parts);
  };

  /* The set points that are drawn, from the farthest below the endpoint to above it. */
  const drawn = () => spectrum(data, now, SET_POINTS.filter((x) => x <= FROM && x >= TO).reverse()).points;
  const pullOf = (q) => (q.countError > 0 ? (q.counts - q.masslessCounts) / q.countError : 0);

  /* The endpoint where the shift puts it: the axes count from the unshifted one. */
  const endpointLine = (f, bottom) => [
    s('line', { class: 'te-end', x1: f.x(now.shift), x2: f.x(now.shift), y1: 26, y2: bottom }),
    s('text', { class: 'te-tick', x: f.x(now.shift) - 4, y: 38, 'text-anchor': 'end' }, 'endpoint'),
  ];

  function drawSpectrum(points) {
    const xs = range(-FROM, -TO, 150);
    const curve = spectrum(data, now, xs.map((e) => -e)).points;
    const top = Math.max(...curve.map((q) => q.rate), ...curve.map((q) => q.massless), 0.1) * 1.08;
    const width = widthOf(figRate);
    const a = frame({ width, height: 260, xDomain: [-FROM, -TO], yDomain: [0, top], xLabel: 'Threshold minus unshifted endpoint, eV', yLabel: 'Electrons above threshold, per second' });
    a.parts.push(
      ...endpointLine(a, 220),
      s('path', { class: 'te-massless', d: a.path(xs.map((e, i) => [e, curve[i].massless])) }),
      s('path', { class: 'te-curve', d: a.path(xs.map((e, i) => [e, curve[i].rate])) }),
      ...points.map((q) => s('circle', { class: 'te-point', cx: a.x(-q.x), cy: a.y(q.rate), r: 3 })),
    );
    const at = points.find((q) => q.x === 2);
    show(figRate, width, 260, 'Rate of electrons above the filter threshold near the endpoint',
      `With mass squared ${fixed(now.massSquared, 2)} eV\u00b2, 2 eV below the unshifted endpoint the model gives ${sig(at.rate)} electrons per second, and ${sig(at.massless)} for zero mass.`, a.parts);
    figRate.caption.replaceChildren(h('span', { class: 'te-key te-key-curve' }, 'your mass'), ' ', h('span', { class: 'te-key te-key-massless' }, 'zero mass'),
      `. Dots are the set points${now.background > 0 ? '; the flat floor is the background' : ''}.`);

    const pulls = points.map(pullOf);
    const reach = Math.max(2, ...pulls.map(Math.abs)) * 1.15;
    const w2 = widthOf(figPull);
    const b = frame({ width: w2, height: 210, xDomain: [-FROM - 0.5, -TO + 0.5], yDomain: [-reach, reach], xLabel: 'Threshold minus unshifted endpoint, eV', yLabel: 'Minus zero mass, in counting errors' });
    b.parts.push(s('rect', { class: 'te-band', x: b.x(-FROM - 0.5), width: b.x(-TO + 0.5) - b.x(-FROM - 0.5), y: b.y(1), height: b.y(-1) - b.y(1) }),
      ...points.flatMap((q, i) => [
        s('line', { class: 'te-bar', x1: b.x(-q.x), x2: b.x(-q.x), y1: b.y(0), y2: b.y(pulls[i]) }),
        s('circle', { class: 'te-point', cx: b.x(-q.x), cy: b.y(pulls[i]), r: 3 }),
      ]));
    const most = pulls.reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m), 0);
    show(figPull, w2, 210, 'How far each set point is from the zero-mass count, in counting errors',
      `The largest departure drawn is ${sig(most, 2)} counting errors. The band is plus or minus one.`, b.parts);
    figPull.caption.textContent = `Expected count minus the zero-mass count, divided by the square root of the zero-mass count. The shaded band is \u00b11. Amplitude, endpoint and background are held fixed here; a real fit frees them and hides part of the difference.`;

    const es = range(-4, 1, 100);
    const w3 = widthOf(figSource);
    const here = es.map((e) => [e, differentialRate(data, now, -e)]);
    const zero = es.map((e) => [e, differentialRate(data, now, -e, 0)]);
    const c = frame({ width: w3, height: 190, xDomain: [-4, 1], yDomain: [0, Math.max(...here.map((p) => p[1]), ...zero.map((p) => p[1]), 0.01) * 1.08], xLabel: 'Energy minus unshifted endpoint, eV', yLabel: 'Electrons per second per eV' });
    c.parts.push(...endpointLine(c, 150), s('path', { class: 'te-massless', d: c.path(zero) }), s('path', { class: 'te-curve', d: c.path(here) }));
    show(figSource, w3, 190, 'The ideal spectrum the source emits, last 4 eV',
      now.massSquared > 0 ? `The spectrum stops ${sig(Math.sqrt(now.massSquared), 2)} eV short of the endpoint, the neutrino mass.` : 'At zero mass or below the spectrum runs up to the endpoint.', c.parts);
    figSource.caption.textContent = 'What the source emits, before the filter and the molecules blur it: a mass cuts the spectrum off that far short of the endpoint.';
  }

  /* The counting error of this model beside KATRIN's two published errors, all in eV². */
  function drawError() {
    const marks = [
      { key: 'model', name: 'This model, counting only', value: result.statError },
      { key: 'stat', name: 'KATRIN, statistical', value: fact('stat_error').value },
      { key: 'syst', name: 'KATRIN, systematic', value: fact('syst_error').value },
    ];
    const top = Math.max(0.2, ...marks.map((m) => m.value)) * 1.02;
    const width = widthOf(figError);
    const x = (v) => 8 + (v / top) * (width - 24);
    const parts = marks.flatMap((m, i) => [
      s('text', { class: 'te-tick', x: 8, y: 14 + i * 40 }, `${m.name}: ${sig(m.value)} eV\u00b2`),
      s('rect', { class: m.key === 'model' ? 'te-fill' : 'te-other', x: 8, y: 20 + i * 40, width: Math.max(1, x(m.value) - 8), height: 12 }),
    ]);
    // across the bars only, so that it strikes through no words
    const at = x(fact('syst_error').value);
    parts.push(...marks.map((m, i) => s('line', { class: 'te-limit-line', x1: at, x2: at, y1: 20 + i * 40, y2: 34 + i * 40 })));
    show(figError, width, 120, 'Uncertainty on the mass squared',
      marks.map((m) => `${m.name}: ${sig(m.value)} eV squared`).join('. '), parts);
    figError.caption.textContent = 'Uncertainty on the mass squared. The dashed line is KATRIN\u2019s systematic error: counting longer does not take a real experiment below it.';
  }

  const limitCurves = new Map();
  function limitCurve(error) {
    if (!limitCurves.has(error)) limitCurves.set(error, range(-1, 1, 80).map((best) => ({ best, ...limits(data, { bestFit: best, error }) })));
    return limitCurves.get(error);
  }

  function drawLimits() {
    const rows = limitCurve(now.error);
    const l = result.limits;
    const top = Math.max(...rows.map((r) => r.lt), 0.5) * 1.08;
    const width = widthOf(figLimit);
    const a = frame({ width, height: 260, xDomain: [-1, 1], yDomain: [0, top], xLabel: 'Best-fit mass squared, eV\u00b2', yLabel: 'Upper limit on the mass, eV (90 % CL)' });
    a.parts.push(
      s('line', { class: 'te-end', x1: a.x(now.bestFit), x2: a.x(now.bestFit), y1: 26, y2: 220 }),
      s('path', { class: 'te-curve', d: a.path(rows.map((r) => [r.best, r.lt])) }),
      s('path', { class: 'te-fc', d: a.path(rows.map((r) => [r.best, r.fc])) }),
      s('circle', { class: 'te-point', cx: a.x(now.bestFit), cy: a.y(l.lt), r: 4 }),
      s('circle', { class: 'te-fc-point', cx: a.x(now.bestFit), cy: a.y(l.fc), r: 4 }),
      ...['limit_lt', 'limit_fc'].map((key) => {
        const [cx, cy] = [a.x(fact('mass_squared_best').value), a.y(fact(key).value)];
        return s('path', { class: 'te-printed', 'data-printed': key, d: `M ${cx - 6} ${cy} L ${cx} ${cy - 6} L ${cx + 6} ${cy} L ${cx} ${cy + 6} Z` });
      }),
    );
    show(figLimit, width, 260, 'Upper limit on the neutrino mass against the best fit, two methods',
      `At a best fit of ${fixed(now.bestFit, 2)} eV\u00b2 with uncertainty ${fixed(now.error, 2)} eV\u00b2: Lokhov-Tkachov ${fixed(l.lt, 2)} eV, Feldman-Cousins ${fixed(l.fc, 2)} eV.`, a.parts);
    figLimit.caption.replaceChildren(h('span', { class: 'te-key te-key-curve' }, 'Lokhov\u2013Tkachov'), ' ', h('span', { class: 'te-key te-key-fc' }, 'Feldman\u2013Cousins'),
      '. Diamonds: the two limits KATRIN prints, for its own fit.');
  }

  // ------------------------------------------------------------------ numbers, verdict, warnings
  const verdict = h('p', { class: 'te-verdict', id: 'te-verdict' });
  const value = (id, words) => {
    const dd = h('dd', { class: 'te-num', id });
    return { dd, el: h('div', {}, [h('dt', {}, words), dd]) };
  };
  const out = {
    mass: value('te-mass', 'Neutrino mass for this mass squared'),
    stat: value('te-stat', 'Counting error on the mass squared (this model)'),
    zero: value('te-zero', 'Mass squared divided by that error'),
    near: value('te-near', 'Counts at the set points from 5 eV below to the unshifted endpoint'),
    zeroNear: value('te-near-zero', 'The same for zero mass'),
    lt: value('te-lt', 'Lokhov\u2013Tkachov limit, mass below'),
    fc: value('te-fc', 'Feldman\u2013Cousins limit, mass below'),
  };
  const warning = (id) => h('p', { class: 'te-warn', id, hidden: true });
  const warnSpectrum = warning('te-warn-spectrum');
  const warnLimit = warning('te-warn-limit');
  const say = (el, words) => { el.textContent = words.join(' '); el.hidden = !words.length; };

  const HEADS = ['Threshold minus unshifted endpoint', 'Rate per second', 'Rate for zero mass', 'Electrons counted', 'For zero mass', 'Difference in counting errors'];
  const tbody = h('tbody', {});
  const table = h('div', { class: 'te-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'te-table-caption' }, h('table', { class: 'te-table', id: 'te-table' }, [
    h('caption', { id: 'te-table-caption' }, 'The set points drawn, as numbers'),
    h('thead', {}, h('tr', {}, HEADS.map((w) => h('th', { scope: 'col' }, w)))),
    tbody,
  ]));

  function words(points) {
    const l = result.limits;
    const same = (names) => names.every((n) => now[n] === published[n]);
    const printed = (key) => fixed(fact(key).value, 2);
    if (same(PANEL_TWO)) {
      verdict.replaceChildren('Published case. KATRIN\u2019s fit, ', h('strong', {}, `m\u03bd\u00b2 = ${fixed(fact('mass_squared_best').value, 2)} +${fact('error_up').value} \u2212${fact('error_down').value} eV\u00b2`),
        ', gives here ', h('strong', {}, `m\u03bd < ${fixed(l.lt, 2)} eV`), ` by Lokhov\u2013Tkachov (the paper prints ${printed('limit_lt')} eV) and `,
        h('strong', {}, `${fixed(l.fc, 2)} eV`), ` by Feldman\u2013Cousins (the paper prints ${printed('limit_fc')} eV), both at 90 % confidence (`,
        paper('limit_lt', 'KATRIN, 259 days'), `). The small gaps: the paper builds its bands from simulated fits with its full likelihood; this page puts one Gaussian with the upper error, ${fact('error_up').value} eV\u00b2, in their place (with the lower error the two would be ${[limits(data, { error: fact('error_down').value }).lt, limits(data, { error: fact('error_down').value }).fc].map((v) => fixed(v, 2)).join(' and ')} eV).`);
    } else {
      verdict.replaceChildren('You have changed the fit: these limits are not KATRIN\u2019s. \u201cPublished fit\u201d brings it back.');
    }
    verdict.dataset.published = same(PANEL_TWO) ? 'yes' : 'no';

    out.mass.dd.textContent = result.mass == null ? 'none: the square is negative' : `${sig(result.mass, 3)} eV`;
    out.stat.dd.textContent = `${sig(result.statError)} eV\u00b2`;
    out.zero.dd.textContent = `${fixed(result.fromZero, 1)} standard errors`;
    out.near.dd.textContent = whole(result.countsNearEnd);
    out.zeroNear.dd.textContent = whole(result.masslessNearEnd);
    out.lt.dd.textContent = `${fixed(l.lt, 2)} eV`;
    out.fc.dd.textContent = `${fixed(l.fc, 2)} eV`;

    const a = [];
    if (now.massSquared < 0) a.push('A negative mass squared is not physics: it is the continuation that lets a fit fluctuate below zero.');
    if (result.statError < fact('syst_error').value) a.push(`Counting is no longer the limit: this error is below KATRIN\u2019s systematic ${fact('syst_error').value} eV\u00b2, which this model leaves out.`);
    if (now.background === 0) a.push('With no background the set points above the endpoint count nothing, and the model takes the background as almost perfectly known.');
    say(warnSpectrum, a);
    say(warnLimit, l.poorFit ? [`The best fit is more than 2.33 errors below zero: a fit this far into the unphysical region is a poor one (Feldman and Cousins mark it). Their limit keeps shrinking although the fit has failed.`] : []);

    tbody.replaceChildren(...points.map((q) => h('tr', { 'data-x': String(q.x) }, [
      h('th', { scope: 'row' }, `${minus(-q.x)} eV`),
      ...[rateText(q.rate), rateText(q.massless), whole(q.counts), whole(q.masslessCounts), fixed(pullOf(q), 1)]
        .map((v, i) => h('td', { 'data-label': HEADS[i + 1] }, v)),
    ])));
  }

  function controlsNow() {
    for (const c of CONTROLS) {
      const n = c.name;
      const text = `${fixed(now[n], DIGITS[n])} ${c.unit}`;
      if (Number(inputs[n].value) !== now[n]) inputs[n].value = String(now[n]);
      inputs[n].setAttribute('aria-valuetext', text);
      outputs[n].textContent = text;
    }
  }

  function draw() {
    frameId = 0;
    if (destroyed) return;
    result = compute(data, now);
    const points = drawn();
    words(points);
    drawSpectrum(points);
    drawError();
    drawLimits();
    host.exportChanged();
    document.querySelector('.te-page')?.setAttribute('data-drawn', JSON.stringify(now));
  }
  // one drawing per frame, however fast a slider moves
  const redraw = () => { if (!frameId) frameId = window.requestAnimationFrame(draw); };

  function change(patch) {
    view = { ...(view || {}), ...patch };
    for (const [k, v] of Object.entries(view)) if (v == null) delete view[k];
    now = clampInputs(data, view);
    controlsNow();
    redraw();
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => {
      if (!result || destroyed) return;
      host.announce(Object.keys(patch).some((k) => PANEL_TWO.includes(k))
        ? `Limits: ${fixed(result.limits.lt, 2)} eV Lokhov-Tkachov, ${fixed(result.limits.fc, 2)} eV Feldman-Cousins.`
        : `Counting error ${sig(result.statError)} eV squared; mass squared ${fixed(result.fromZero, 1)} standard errors from zero.`);
    }, 600);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      const tritium = Object.keys(view).length ? { ...view } : null;
      address = JSON.stringify(tritium);
      state.patchQuietly({ tritium });
    }, 250);
  }

  // ------------------------------------------------------------------ taking the numbers away
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const usedIds = () => [...new Set(downloadRows(data, now).flatMap((r) => r.sources))];
  const referenceText = (src) => {
    if (!src) return '';
    const r = src.reference || {};
    return [src.title, src.publisher, r.arxiv && `arXiv:${r.arxiv}`, r.doi && `doi:${r.doi}`, src.url].filter(Boolean).join('. ');
  };
  const csv = () => buildCsv({
    preamble: [`HEP Atlas: ${TITLE}`, `Link: ${where()}`, `Data version: ${data.version}`, `Accessed: ${accessDate()}`,
      'Simplified model, not KATRIN data. Outputs and curve rows are this page\u2019s own; published rows carry the paper\u2019s words.'],
    header: ['kind', 'id', 'name', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator'],
    rows: downloadRows(data, now).map((r) => [r.kind, r.id, r.label, r.value ?? '', r.unit, r.sources.join(' '),
      r.sources.map((id) => referenceText(sources.byId?.[id])).join(' | '), r.quote, r.locator]),
  });
  const citationList = () => [
    `HEP Atlas, \u201c${TITLE}\u201d, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...usedIds().map((id, i) => `[${i + 1}] ${referenceText(sources.byId?.[id]) || id}`),
  ].join('\n');
  const bibtex = () => `${usedIds().map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    return made.ok ? made.text.trim()
      : `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},\n  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const actions = h('div', { class: 'te-row te-actions' }, [
    button('te-csv', 'Download the numbers (CSV)', () => downloadFile('tritium-endpoint.csv', csv(), 'text/csv')),
    button('te-cite', 'Download the sources (text)', () => downloadFile('tritium-endpoint-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('te-bib', 'Download BibTeX', () => downloadFile('tritium-endpoint.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the page
  const controlSet = (legend, names, resetId, resetWords) => h('fieldset', { class: 'te-controls' }, [
    h('legend', {}, legend), ...names.map(slider),
    button(resetId, resetWords, () => change(resetTo(names))),
  ]);
  const panel = (id, heading, lead, children) => h('section', { class: 'te-panel', 'aria-labelledby': `te-${id}` }, [
    h('h3', { id: `te-${id}` }, heading), h('p', {}, lead), ...children,
  ]);

  const one = panel('end', '1. The end of the spectrum', [
    'Tritium decay shares its energy between the electron and an antineutrino. The most the electron can get is the endpoint energy less the neutrino\u2019s mass (one KATRIN campaign fits an effective endpoint of ',
    paper('endpoint', fact('endpoint').display), `). KATRIN counts the electrons that pass a filter and analyses only the last ${fact('analysis_window').value} eV.`,
  ], [
    controlSet('The neutrino and the experiment', PANEL_ONE, 'te-reset-one', 'Published settings'),
    h('dl', { class: 'te-values' }, [out.mass.el, out.stat.el, out.zero.el, out.near.el, out.zeroNear.el]),
    warnSpectrum,
    h('div', { class: 'te-figures' }, [figRate.el, figPull.el, figSource.el, figError.el]),
    h('p', { class: 'te-note' }, ['Published settings: the best fit ', paper('mass_squared_best', `${fact('mass_squared_best').display}`),
      ', a filter edge ', paper('filter_width', fact('filter_width').display), ' wide, the background of campaign KNM5 (',
      paper('knm5_background', fact('knm5_background').display), ') and ', paper('measurement_days', fact('measurement_days').display),
      '. The counting error is this simple model\u2019s figure, not KATRIN\u2019s. Its counts are a ceiling and are shared evenly over the set points, so they are not to be compared with KATRIN\u2019s total.']),
    table,
  ]);
  const two = panel('fit', '2. From a fit to a limit', [
    'A fit returns a mass squared with an uncertainty, and it can come out below zero. Two published recipes turn it into an upper limit on the mass. Move the best fit below zero and watch them part. These two controls stand apart from those above: set them to any result of a fit.',
  ], [
    controlSet('The result of a fit', PANEL_TWO, 'te-reset-two', 'Published fit'),
    h('dl', { class: 'te-values' }, [out.lt.el, out.fc.el]),
    warnLimit,
    h('div', { class: 'te-figures' }, [figLimit.el]),
  ]);

  const method = h('section', { class: 'te-method', 'aria-labelledby': 'te-method-head' }, [
    h('h3', { id: 'te-method-head' }, 'The method'),
    h('p', {}, ['Spectrum: dN/dE \u221d \u03b5 \u221a(\u03b5\u00b2 \u2212 m\u03bd\u00b2), with \u03b5 the energy still missing to the endpoint. The page adds up everything above the filter threshold, blurs it by the filter\u2019s edge and the molecules, and adds the background (',
      paper('endpoint', 'KATRIN'), ', ', link(fact('fsd_variance').sources[0], 'molecular final states'), ').']),
    h('p', {}, ['Limits, for a fit x \u00b1 \u03c3: Lokhov\u2013Tkachov takes mass squared below max(x, 0) + 1.645 \u03c3, so a negative fit is treated as zero (',
      link(fact('lt_example_factor').sources[0], 'their paper'), '). Feldman\u2013Cousins orders possible outcomes by likelihood ratio, and its limit keeps shrinking as x goes negative (',
      link(data.fc_table[0].upper.sources[0], 'their paper'), '). The limit on the mass is the square root.']),
    h('p', {}, 'The counting error comes from the Poisson counts at 46 set points, with the amplitude, endpoint and background free as well as the mass squared.'),
  ]);
  const omitted = h('section', { class: 'te-left', 'aria-labelledby': 'te-left-head' }, [
    h('h3', { id: 'te-left-head' }, 'What this leaves out'),
    h('p', {}, 'Simplified or made up here:'),
    h('ul', {}, [
      'The absolute rate is an ideal cube law set to 1 electron per second 10 eV below the endpoint, the paper\u2019s upper bound.',
      'The time is shared evenly over 46 set points from 40 eV below to 5 eV above; KATRIN spends more of it near the endpoint.',
      'The share of each day spent counting is campaign KNM5\u2019s. The filter edge is a straight ramp; the molecules add one Gaussian blur.',
    ].map((w) => h('li', {}, w))),
    h('p', {}, 'Left out altogether:'),
    h('ul', {}, [
      'Electrons losing energy by scattering in the source, and electronically excited molecules.',
      'The Fermi function and radiative corrections, nearly constant over the last 40 eV.',
      'Drifts of the voltage and source potential, backgrounds that change with time or voltage, the rear wall.',
      'The detector\u2019s 14 patches, the separate campaigns, and every systematic uncertainty.',
    ].map((w) => h('li', {}, w))),
  ]);

  const root = h('div', { class: 'te-page' }, [
    h('p', { class: 'te-intro' }, 'A neutrino\u2019s mass can be weighed without seeing the neutrino: it takes a little from the fastest electrons of tritium decay. Change the mass and the experiment, then turn a result into a limit.'),
    verdict, one, two, actions, method, omitted,
    h('p', { class: 'te-links' }, ['See also: ', h('a', { href: '/atlas/view/model/katrin' }, 'KATRIN in 3D'), ' and ',
      h('a', { href: '/atlas/view/plot/neutrino-mass' }, 'the limits on the neutrino mass over the years'), '.']),
  ]);
  host.body.append(root);

  host.method.append(
    h('p', {}, 'Every published value used, as the source prints it:'),
    h('ul', {}, [
      ...Object.values(data.facts).map((q) => [q.display, q]),
      ...data.fc_table.map((r) => [`Feldman\u2013Cousins limit ${r.upper.display} \u03c3 for a measured ${minus(r.x)} \u03c3`, r.upper]),
    ].map(([w, q]) => h('li', {}, [`${w}: `, h('q', {}, q.quote), ` (${q.locator}) `, link(q.sources[0], 'source')]))),
  );

  root.addEventListener('click', (event) => {
    const a = event.target.closest?.('a[href^="/atlas/view/"]');
    if (!a || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    ctx.navigate(state.patchFromLink(a.getAttribute('href')));
  });

  host.setExporter(() => ({
    figures: figures.map((f) => f.svg),
    layout: 'column',
    notes: [
      `Simplified model, not KATRIN data. Mass squared ${fixed(now.massSquared, 2)} eV\u00b2, ${fixed(now.days, 0)} days; fit ${fixed(now.bestFit, 2)} \u00b1 ${fixed(now.error, 2)} eV\u00b2.`,
      'Solid: your mass, and Lokhov\u2013Tkachov. Dashed: zero mass, and Feldman\u2013Cousins. Diamonds: KATRIN\u2019s printed limits.',
      'Published figures from KATRIN, arXiv:2406.13516.',
    ],
  }));

  controlsNow();
  draw();
  let lastWidth = root.clientWidth;
  const resize = new ResizeObserver(() => {
    if (root.clientWidth !== lastWidth) { lastWidth = root.clientWidth; redraw(); }
  });
  resize.observe(root);

  return {
    update(next) {
      const said = JSON.stringify(next.tritium ?? null);
      if (said === address) return; // only the year moved
      address = said;
      view = next.tritium ?? null;
      now = clampInputs(data, view || {});
      controlsNow();
      redraw();
    },
    destroy() {
      destroyed = true;
      resize.disconnect();
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(timer);
      window.clearTimeout(spoken);
    },
  };
}
