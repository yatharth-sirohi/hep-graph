// baseline.js — /atlas/view/baseline: why each neutrino experiment sits where it does. Distance against
// neutrino energy on log axes, with the band where the chosen mass splitting oscillates most strongly.
// The arithmetic is baseline-model.js's (two flavours, vacuum); every published number is sourced in
// models/baseline-map.json. SVG and HTML only.

import * as state from '../state.js';
import { routeHref } from '../address.js';
import { accessDate, downloadFile, fileName } from '../research/files.js';
import { rowsForExperiment, viewHref } from './beam-rows.js';
import {
  BAND, LIMITS, amplitudeOf, bibtexText, citationText, clampTo, csvText, curve, dm2Text, inBand, kmText, maximumDistance, mevText,
  points, presetOf, publishedCheck, reading, resolve, splittingOf, standing, testedBy, tidy, trim,
} from './baseline-model.js';

const CSS_HREF = '/atlas/baseline.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const KINDS = { reactor: 'Reactor', beam: 'Accelerator beam', stopped: 'Muons at rest' };
const SHORT = { solar: 'solar Δm²₂₁', atmospheric: 'atmospheric Δm²₃₁', theta13: 'atmospheric Δm²₃₁', sterile: '1 eV² (sterile?)' };
const PRESET_WORDS = { solar: 'Solar Δm²₂₁', atmospheric: 'Atmospheric, muon ν', theta13: 'Atmospheric, reactor ν̄', sterile: 'Sterile 1 eV²?' };
// Labelled on the chart always (the others are named by hover, the table and the menu), with the
// side of the dot the words go.
const LABELLED = { 'daya-bay': 'r', juno: 'r', kamland: 'r', t2k: 'l', nova: 'l', dune: 'r', miniboone: 'l', lsnd: 'l', stereo: 'r', sbnd: 'r', nomad: 'l' };
const E_DOMAIN = [1, 100000];    // MeV
const L_DOMAIN = [0.003, 3000];  // km
const CURVE_E = [1, 100000];

function el(ns, tag, attrs, children) {
  const node = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined && value !== false) node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) if (child != null && child !== false) node.append(child);
  return node;
}
const h = (tag, attrs = {}, children = []) => el(null, tag, attrs, children);
const s = (tag, attrs = {}, children = []) => el(SVG_NS, tag, attrs, children);

function styles() {
  if (document.querySelector(`link[href="${CSS_HREF}"]`)) return Promise.resolve();
  return new Promise((done) => {
    const link = h('link', { rel: 'stylesheet', href: CSS_HREF });
    link.onload = () => done();
    link.onerror = () => { link.remove(); done(); };
    document.head.append(link);
  });
}

const logAt = (value, [lo, hi]) => Math.log(value / lo) / Math.log(hi / lo);
const logFrom = (t, [lo, hi]) => lo * (hi / lo) ** t;

export async function mount(ctx) {
  const { host, loader, atlas } = ctx;
  if (ctx.arg) {
    host.fail(`There is nothing at “baseline/${ctx.arg}”: the chart is one page.`);
    return null;
  }
  let data;
  let sources;
  try {
    let loaded;
    [data, loaded] = await Promise.all([loader.getBaselineMap(), loader.getSources(), styles()]);
    sources = loaded.byId || {};
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const all = points(data);
  const byName = [...all].sort((a, b) => a.name.localeCompare(b.name));
  const narrow = window.matchMedia('(max-width: 600px)');
  let view = { ...(ctx.baseline || {}) };
  let now = resolve(data, view);
  let address = JSON.stringify(ctx.baseline ?? null);
  let urlTimer = 0;
  let destroyed = false;

  host.setTitle('Why each neutrino experiment sits where it does');
  host.setSubtitle(h('span', { class: 'bl-badge', id: 'bl-badge' }, 'Simplified: two neutrino flavours, in vacuum'));

  const link = (id, words) => {
    const src = sources[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : null;
  };
  const cite = (node) => h('span', { class: 'bl-cite' }, [h('q', {}, node.quote), ` (${node.locator}) `, link(node.sources[0], 'source')]);

  // ------------------------------------------------------------------ controls
  const move = (patch, { say = false } = {}) => {
    view = { ...view, ...patch };
    now = resolve(data, view);
    draw();
    remember();
    if (say) host.announce(said());
  };
  const choose = (slug) => move({ exp: slug, dm2: null, s2: null, L: null, E: null }, { say: true });

  const select = h('select', { id: 'bl-exp' }, Object.entries(KINDS).map(([kind, words]) => h('optgroup', { label: words },
    byName.filter((p) => p.source === kind).map((p) => h('option', { value: p.slug }, p.name)))));
  select.addEventListener('change', () => choose(select.value));

  const sliders = {};
  function control(key, id, label, unitWords, domain) {
    const range = h('input', { type: 'range', id: `${id}-range`, min: '0', max: '1000', step: '1', 'aria-label': `${label}, slider` });
    const box = h('input', { type: 'number', id, step: 'any', inputmode: 'decimal', min: String(domain[0]), max: String(domain[1]) });
    const out = h('span', { class: 'bl-num', id: `${id}-text` });
    range.addEventListener('input', () => move({ [key]: tidy(logFrom(Number(range.value) / 1000, domain)) }));
    box.addEventListener('change', () => move({ [key]: clampTo(box.value, key) }, { say: true }));
    sliders[key] = { range, box, out, domain };
    return h('div', { class: 'bl-control' }, [h('label', { for: id }, `${label} (${unitWords})`), range, box, out]);
  }
  const presets = data.splittings.map((row) => {
    const button = h('button', { type: 'button', class: 'text-btn bl-preset', 'data-preset': row.id, 'aria-pressed': 'false' }, PRESET_WORDS[row.id]);
    button.addEventListener('click', () => move({ dm2: row.dm2.value, s2: tidy(amplitudeOf(row)) }, { say: true }));
    return button;
  });
  const reset = h('button', { type: 'button', class: 'text-btn bl-preset', id: 'bl-reset' }, 'Back to this experiment’s own values');
  reset.addEventListener('click', () => move({ dm2: null, s2: null, L: null, E: null }, { say: true }));

  const controls = h('div', { class: 'bl-controls' }, [
    h('div', { class: 'bl-control bl-wide' }, [h('label', { for: 'bl-exp' }, 'Start from an experiment'), select]),
    h('div', { class: 'bl-presets', role: 'group', 'aria-label': 'Published mass splittings' }, [...presets, reset]),
    control('L', 'bl-l', 'Distance', 'km', LIMITS.L),
    control('E', 'bl-e', 'Neutrino energy', 'MeV', LIMITS.E),
    control('dm2', 'bl-dm2', 'Mass splitting Δm²', 'eV²', LIMITS.dm2),
    control('s2', 'bl-s2', 'Mixing sin²2θ', '0 to 1', LIMITS.s2),
  ]);

  // ------------------------------------------------------------------ the chart
  let W = 760;
  let H = 520;
  const M = { l: 58, r: 14, t: 26, b: 46 };
  const x = (mev) => M.l + logAt(mev, E_DOMAIN) * (W - M.l - M.r);
  const y = (km) => H - M.b - logAt(km, L_DOMAIN) * (H - M.t - M.b);
  const title = s('title', { id: 'bl-svg-title' }, 'Distance against neutrino energy for neutrino experiments');
  const desc = s('desc', { id: 'bl-svg-desc' });
  const svg = s('svg', { class: 'bl-svg', role: 'img', 'aria-labelledby': 'bl-svg-title bl-svg-desc', 'data-export-figure': '' });
  const clipId = 'bl-clip';

  const diagonal = (dm2, factor) => [E_DOMAIN[0], E_DOMAIN[1]].map((mev) => [x(mev), y(factor * maximumDistance(mev, dm2))]);
  function shape(point, place, filled, chosen) {
    const cx = x(point.energy.typical);
    const cy = y(place.km);
    const r = (narrow.matches ? 4 : 5) + (chosen ? 1.5 : 0) + (point.places.some((q) => inBand(q.km, point.energy.typical, now.dm2)) ? 1.5 : 0);
    const attrs = { class: `bl-mark bl-${point.source}${filled ? '' : ' bl-near'}` };
    if (point.source === 'reactor') return s('circle', { ...attrs, cx, cy, r });
    if (point.source === 'beam') return s('rect', { ...attrs, x: cx - r, y: cy - r, width: 2 * r, height: 2 * r });
    return s('path', { ...attrs, d: `M${cx} ${cy - r * 1.3}L${cx + r * 1.2} ${cy + r}H${cx - r * 1.2}Z` });
  }

  function chart() {
    [W, H] = narrow.matches ? [360, 430] : [760, 540];
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const frame = s('g', {});
    const eTicks = [[1, '1 MeV'], [10, '10 MeV'], [100, '100 MeV'], [1000, '1 GeV'], [10000, '10 GeV'], [100000, '100 GeV']];
    const lTicks = [[0.01, '10 m'], [0.1, '100 m'], [1, '1 km'], [10, '10 km'], [100, '100 km'], [1000, '1000 km']];
    for (const [v, words] of eTicks.filter(([v]) => !(narrow.matches && v === 10000))) {
      frame.append(s('line', { class: 'bl-grid', x1: x(v), x2: x(v), y1: M.t, y2: H - M.b }),
        s('text', { class: 'bl-tick', x: x(v), y: H - M.b + 17, 'text-anchor': v === 1 ? 'start' : v === 100000 ? 'end' : 'middle' }, words));
    }
    for (const [v, words] of lTicks) {
      frame.append(s('line', { class: 'bl-grid', x1: M.l, x2: W - M.r, y1: y(v), y2: y(v) }),
        s('text', { class: 'bl-tick', x: M.l - 5, y: y(v) + 4, 'text-anchor': 'end' }, words));
    }
    frame.append(s('rect', { class: 'bl-box', x: M.l, y: M.t, width: W - M.l - M.r, height: H - M.t - M.b }),
      s('text', { class: 'bl-axis', x: (M.l + W - M.r) / 2, y: H - 8, 'text-anchor': 'middle' }, 'Neutrino energy'),
      s('text', { class: 'bl-axis', x: M.l, y: 17 }, 'Distance from source to detector'));

    const inside = s('g', { 'clip-path': `url(#${clipId})` });
    const low = diagonal(now.dm2, BAND[0]);
    const high = diagonal(now.dm2, BAND[1]);
    inside.append(s('polygon', { class: 'bl-band', id: 'bl-band', points: [...low, ...[...high].reverse()].map((p) => p.join(',')).join(' ') }));
    const mid = diagonal(now.dm2, 1);
    inside.append(s('line', { class: 'bl-max', id: 'bl-max', x1: mid[0][0], y1: mid[0][1], x2: mid[1][0], y2: mid[1][1] }));
    const seen = new Set();
    for (const row of data.splittings) {
      if (seen.has(row.dm2.value)) continue;
      seen.add(row.dm2.value);
      const line = diagonal(row.dm2.value, 1);
      inside.append(s('line', { class: 'bl-ref', 'data-split': row.id, x1: line[0][0], y1: line[0][1], x2: line[1][0], y2: line[1][1] }));
      // The words ride on the line, low at the left for the steep end of the chart.
      const km = { solar: 900, atmospheric: 40, sterile: 0.12 }[row.id];
      const mev = (km / maximumDistance(1000, row.dm2.value)) * 1000;
      if (km && mev > E_DOMAIN[0] && mev < E_DOMAIN[1]) {
        const angle = (Math.atan2(line[1][1] - line[0][1], line[1][0] - line[0][0]) * 180) / Math.PI;
        inside.append(s('text', { class: 'bl-refword', transform: `translate(${x(mev)} ${y(km) - 5}) rotate(${angle})`, 'text-anchor': 'middle' }, SHORT[row.id]));
      }
    }

    const marks = s('g', { class: 'bl-marks' });
    const words = s('g', {});
    // A standing label gives way to the chosen experiment's when the two would touch.
    const [ox, oy] = [x(now.experiment.energy.typical), y(now.experiment.main.km)];
    const hidden = (p) => Math.abs(y(p.main.km) - oy) < 15 && Math.abs(x(p.energy.typical) - ox) < 95;
    for (const point of all) {
      const chosen = point.slug === now.experiment.slug;
      const strong = point.places.some((p) => inBand(p.km, point.energy.typical, now.dm2));
      const group = s('g', { class: `bl-point${strong ? ' bl-strong' : ''}${chosen ? ' bl-chosen' : ''}`, 'data-exp': point.slug },
        s('title', {}, `${point.name}: ${point.places.map((p) => kmText(p.km)).join(' and ')}, ${energyWords(point)}`));
      if (point.energy.lo) {
        for (const place of point.places) {
          group.append(s('line', { class: 'bl-bar', x1: x(point.energy.lo), x2: x(point.energy.hi), y1: y(place.km), y2: y(place.km) }));
        }
      }
      if (point.places.length > 1) {
        group.append(s('line', { class: 'bl-pair', x1: x(point.energy.typical), x2: x(point.energy.typical), y1: y(point.places[0].km), y2: y(point.main.km) }));
      }
      for (const place of point.places) group.append(shape(point, place, place === point.main, chosen));
      group.addEventListener('click', (event) => { event.stopPropagation(); choose(point.slug); });
      marks.append(group);
      const side = (narrow.matches && point.slug === 'nomad' && !chosen) ? null : LABELLED[point.slug] || (chosen ? (x(point.energy.typical) > W * 0.6 ? 'l' : 'r') : null);
      if (side && !(hidden(point) && !chosen)) {
        words.append(s('text', {
          class: `bl-name${chosen ? ' bl-chosen' : ''}`, x: x(point.energy.typical) + (side === 'r' ? 9 : -9),
          y: y(point.main.km) + 4, 'text-anchor': side === 'r' ? 'start' : 'end',
        }, point.name.replace(/\s*\([^)]*\)/g, '')));
      }
    }
    const cx = x(Math.min(E_DOMAIN[1], Math.max(E_DOMAIN[0], now.mev)));
    const cy = y(Math.min(L_DOMAIN[1], Math.max(L_DOMAIN[0], now.km)));
    const you = s('g', { class: 'bl-you', id: 'bl-you' }, [
      s('line', { x1: M.l, x2: W - M.r, y1: cy, y2: cy }), s('line', { x1: cx, x2: cx, y1: M.t, y2: H - M.b }),
      s('circle', { cx, cy, r: 9 }),
    ]);
    svg.replaceChildren(title, desc,
      s('defs', {}, s('clipPath', { id: clipId }, s('rect', { x: M.l, y: M.t, width: W - M.l - M.r, height: H - M.t - M.b }))),
      frame, inside, you, marks, words);
  }
  // A click on the chart puts "your detector" there.
  svg.addEventListener('click', (event) => {
    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
    if (at.x < M.l || at.x > W - M.r || at.y < M.t || at.y > H - M.b) return;
    move({
      E: tidy(logFrom((at.x - M.l) / (W - M.l - M.r), E_DOMAIN)),
      L: tidy(logFrom((H - M.b - at.y) / (H - M.t - M.b), L_DOMAIN)),
    }, { say: true });
  });

  function energyWords(point) {
    const e = point.energy;
    return e.lo ? `${mevText(e.lo)} to ${mevText(e.hi)}` : `${mevText(e.typical)} (${e.kind})`;
  }

  // ------------------------------------------------------------------ the chance of change against energy
  const wave = s('svg', { class: 'bl-svg bl-wave', role: 'img', 'aria-labelledby': 'bl-wave-title', 'data-export-figure': '' });
  function drawWave() {
    const [w, ht] = narrow.matches ? [360, 190] : [760, 200];
    const m = { l: 40, r: 14, t: 22, b: 34 };
    wave.setAttribute('viewBox', `0 0 ${w} ${ht}`);
    const wx = (mev) => m.l + logAt(mev, CURVE_E) * (w - m.l - m.r);
    const wy = (p) => ht - m.b - p * (ht - m.t - m.b);
    const samples = curve(now, CURVE_E[0], CURVE_E[1], 1400);
    const path = (rows) => rows.map(([mev, p], i) => `${i ? 'L' : 'M'}${wx(mev).toFixed(1)} ${wy(p).toFixed(1)}`).join('');
    const averaged = samples.filter((row) => row[2]);
    const nodes = [s('title', { id: 'bl-wave-title' }, `Chance of change against neutrino energy at ${kmText(now.km)}`),
      s('text', { class: 'bl-axis', x: m.l, y: 14 }, `Chance of change at ${kmText(now.km)}, against energy`)];
    for (const p of [0, 0.5, 1]) {
      nodes.push(s('line', { class: 'bl-grid', x1: m.l, x2: w - m.r, y1: wy(p), y2: wy(p) }),
        s('text', { class: 'bl-tick', x: m.l - 5, y: wy(p) + 4, 'text-anchor': 'end' }, String(p)));
    }
    for (const [v, words] of [[1, '1 MeV'], [10, '10 MeV'], [100, '100 MeV'], [1000, '1 GeV'], [10000, '10 GeV'], [100000, '100 GeV']].filter(([v]) => !(narrow.matches && v === 10000))) {
      nodes.push(s('text', { class: 'bl-tick', x: wx(v), y: ht - 14, 'text-anchor': v === 1 ? 'start' : v === 100000 ? 'end' : 'middle' }, words));
    }
    if (averaged.length > 1) {
      nodes.push(s('rect', { class: 'bl-fast', x: wx(averaged[0][0]), y: wy(now.s2), width: wx(averaged.at(-1)[0]) - wx(averaged[0][0]), height: wy(0) - wy(now.s2) }),
        s('path', { class: 'bl-curve bl-average', d: path(averaged) }));
    }
    const smooth = samples.filter((row) => !row[2]);
    if (smooth.length > 1) nodes.push(s('path', { class: 'bl-curve', d: path(smooth) }));
    const r = reading(now);
    nodes.push(s('line', { class: 'bl-at', x1: wx(now.mev), x2: wx(now.mev), y1: m.t, y2: ht - m.b }),
      s('circle', { class: 'bl-dot', cx: wx(now.mev), cy: wy(r.change), r: 5 }));
    wave.replaceChildren(...nodes);
  }

  // ------------------------------------------------------------------ the reading
  const readout = h('section', { class: 'bl-readout', 'aria-label': 'What these inputs give', id: 'bl-readout' });
  const why = h('section', { class: 'bl-why', 'aria-labelledby': 'bl-why-head' });
  // Both chances of a pair take the decimals of the smaller one, so they add up to 100%.
  const pct = (p) => (p > 0 && p < 0.0005 ? 'under 0.1%' : p < 1 && p > 0.9995 ? 'over 99.9%' : `${(100 * p).toFixed(Math.min(p, 1 - p) < 0.1 ? 1 : 0)}%`);
  const num = (v) => trim(v);
  function said() {
    const r = reading(now);
    return `${kmText(now.km)} at ${mevText(now.mev)}: chance of change ${pct(r.change)}${r.fast ? ', averaged' : ''}.`;
  }
  function drawReadout() {
    const r = reading(now);
    const row = (words, value, id) => h('div', {}, [h('dt', {}, words), h('dd', { id, class: 'bl-num' }, value)]);
    readout.replaceChildren(h('dl', {}, [
      row('Chance the neutrino has changed flavour', `${pct(r.change)}${r.fast ? ' (average)' : ''}`, 'bl-change'),
      row('Chance it has not', pct(1 - r.change), 'bl-stay'),
      row('Distance ÷ energy (L/E)', `${num(r.lOverE)} km/GeV`, 'bl-loe'),
      row('Phase 1.267 Δm² L / E', `${num(r.phase)} rad (first maximum: ${(Math.PI / 2).toFixed(2)})`, 'bl-phase'),
      row('First maximum at this energy', `${kmText(r.maxKm)} away`, 'bl-maxkm'),
      row('First maximum at this distance', `${mevText(r.maxMeV)} neutrinos`, 'bl-maxe'),
    ]), h('p', { id: 'bl-verdict' }, r.strong
      ? `Inside the band: this distance is ${num(r.ratio)} times that of the first maximum.`
      : `Outside the band: this distance is ${num(r.ratio)} times that of the first maximum, so ${r.ratio < 1 ? 'less than half of the possible change has happened' : r.fast ? 'the chance swings too quickly with energy to draw and only its average is given' : 'the chance has begun to fall and rise again as the energy changes'}.`));
  }

  // Said of an experiment outside every band; where a source gives the reason, `why` quotes it below.
  const standingWords = ({ row, ratio, where }) => {
    const times = `${num(ratio)} times the distance of the first maximum for ${SHORT[row.id]}`;
    return where === 'second' ? `It stands at ${times}, close to the second maximum (3 times).`
      : `It stands ${where === 'short' ? 'short of the band' : 'beyond the band'}, at ${times}.`;
  };

  function drawWhy() {
    const e = now.experiment;
    const at = e.main;
    const tests = testedBy(data, e);
    const own = maximumDistance(e.energy.typical, now.dm2);
    const record = (atlas.experiments || {})[`experiment:${e.slug}`];
    const beam = e.source === 'beam' && record ? rowsForExperiment(atlas, record) : [];
    const same = tests.length ? all.filter((p) => p.slug !== e.slug && testedBy(data, p).some((t) => t.dm2.value === tests[0].dm2.value)) : [];
    const energy = e.energy.sourced;
    why.replaceChildren(
      h('h3', { id: 'bl-why-head' }, `Why ${e.name} is there`),
      h('p', { id: 'bl-place' }, [`${KINDS[e.source]}. `, e.places.map((p) => `${p.label}: ${kmText(p.km)}`).join('; '), '. ',
        `${e.energy.how}: ${e.energy.lo ? energyWords(e) : mevText(e.energy.typical)}.`]),
      h('p', { id: 'bl-own' }, `For ${dm2Text(now.dm2)} and ${mevText(e.energy.typical)}, the first maximum is ${kmText(own)} away. `
        + `${e.places.length > 1 ? 'Its farthest detector stands at' : 'This experiment stands at'} ${num(at.km / own)} times that distance.`),
      h('p', { id: 'bl-tests' }, tests.length
        ? `In the strongest band at its own energy: ${tests.map((t) => SHORT[t.id]).join(', ')}.${same.length ? ` Others there too: ${same.map((p) => p.name).join(', ')}.` : ''}`
        : `At its own energy it sits in none of the three strongest bands. ${standingWords(standing(data, e))}`),
      ...[e.places.length > 1 && h('p', {}, e.source === 'reactor' && e.slug === 'bugey' ? 'The open mark is its nearest detector.' : 'The open mark is the near detector: it measures the neutrinos before they have had far to change.'),
        e.why && h('p', { id: 'bl-words' }, ['In the source’s words: ', cite(e.why)])].filter(Boolean),
      h('details', {}, [h('summary', {}, 'Sources for these numbers'), h('ul', {}, [
        ...e.places.map((p) => h('li', {}, [`${p.label}, ${kmText(p.km)}: `, cite(p.distance)])),
        h('li', {}, [`Energy: `, cite(energy)]),
        energy.typical_quote && h('li', {}, [`Typical energy ${mevText(e.energy.typical)}: `,
          cite({ quote: energy.typical_quote, locator: energy.typical_locator, sources: energy.typical_sources })]),
        energy.note && h('li', {}, energy.note),
      ].filter(Boolean))]),
      h('p', {}, [
        h('a', { href: routeHref({ type: 'experiment', slug: e.slug }) }, `The Atlas page of ${e.name}`),
        ...beam.slice(0, 1).flatMap((b) => [' · ', h('a', { href: viewHref(b.arg) }, 'Its beam, with a two-flavour calculator')]),
      ]),
    );
  }

  const check = publishedCheck(data);
  const published = h('p', { class: 'bl-published', id: 'bl-published' }, [
    `Published case: T2K’s beam, in the words of the Hyper-Kamiokande design report: “${data.published.quote}”. `,
    `The formula here, with NuFIT’s Δm² = ${dm2Text(check.row.dm2.value)}, gives ${mevText(check.computed)} at ${kmText(check.km)}. `,
    link(data.published.sources[0], 'Design report'), ' · ', link(check.row.dm2.sources[0], 'NuFIT 6.0'),
  ]);

  // ------------------------------------------------------------------ the table
  const columns = ['Experiment', 'Source', 'Distance', 'Neutrino energy', 'Strongest band there'];
  const tbody = h('tbody', {}, [...all].sort((a, b) => a.main.km - b.main.km).map((p) => {
    const button = h('button', { type: 'button', class: 'text-btn bl-pick', 'data-exp': p.slug }, p.name);
    button.addEventListener('click', () => { choose(p.slug); why.scrollIntoView({ block: 'nearest' }); });
    const cells = [KINDS[p.source], p.places.map((q) => kmText(q.km)).join(', '), energyWords(p),
      testedBy(data, p).map((t) => SHORT[t.id]).join(', ') || 'none'];
    return h('tr', { 'data-exp': p.slug }, [h('th', { scope: 'row' }, button), ...cells.map((value, i) => h('td', { 'data-label': columns[i + 1] }, value))]);
  }));
  const table = h('div', { class: 'bl-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'bl-table-cap' }, h('table', { class: 'bl-table', id: 'bl-table' }, [
    h('caption', { id: 'bl-table-cap' }, 'The chart as a table, nearest detector first'),
    h('thead', {}, h('tr', {}, columns.map((words) => h('th', { scope: 'col' }, words)))), tbody,
  ]));
  const rest = h('details', { class: 'bl-rest', id: 'bl-rest' }, [
    h('summary', {}, `Not on the chart (${data.not_plotted.reduce((n, g) => n + g.ids.length, 0)} neutrino experiments), and why`),
    h('ul', {}, data.not_plotted.map((group) => h('li', {}, [`${group.reason} `,
      ...group.ids.flatMap((id, i) => {
        const slug = id.split(':')[1];
        const name = (atlas.experiments || {})[id]?.name || slug;
        return [i ? ', ' : '', h('a', { href: routeHref({ type: 'experiment', slug }) }, name)];
      })]))),
  ]);

  // ------------------------------------------------------------------ taking it away
  const where = () => ({ link: window.location.href, accessed: accessDate() });
  const name = (extension) => fileName(['neutrino-baselines'], extension);
  const copyBox = h('div', {});
  const action = (id, words, run) => {
    const button = h('button', { type: 'button', class: 'text-btn bl-preset', id }, words);
    button.addEventListener('click', run);
    return button;
  };
  const actions = h('div', { class: 'bl-presets' }, [
    action('bl-csv', 'Download the numbers (CSV)', () => { flush(); downloadFile(name('csv'), csvText(data, now, sources, where()), 'text/csv'); }),
    action('bl-cite', 'Copy citation', async () => {
      const text = citationText(data, sources, where());
      try {
        await navigator.clipboard.writeText(text);
        copyBox.replaceChildren(h('p', {}, 'Citation and source list copied.'));
        host.announce('Citation copied.');
      } catch (error) {
        const area = h('textarea', { class: 'bl-citation', readonly: true, rows: '6', 'aria-label': 'Citation' }, text);
        copyBox.replaceChildren(h('p', {}, 'Copying was not allowed here. The citation is selected below.'), area);
        area.focus();
        area.select();
      }
    }),
    action('bl-bib', 'Download BibTeX', () => downloadFile(name('bib'), bibtexText(data, sources), 'application/x-bibtex')),
  ]);

  const omitted = h('section', { class: 'bl-left', 'aria-labelledby': 'bl-left-head' }, [
    h('h3', { id: 'bl-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'The third flavour. Real neutrinos come in three, with two splittings acting at once; this page takes one at a time. '
        + `From an L/E of about ${trim(BAND[0] * maximumDistance(1000, splittingOf(data, 'solar').dm2.value), 2)} km/GeV, where the solar band begins, both matter together (JUNO, KamLAND) and one splitting alone is no longer enough.`,
      'Matter in the Earth, which changes the chance for the long beams (NOvA, DUNE) and tells neutrinos from antineutrinos.',
      'The spectrum. A dot is a peak, a mean or a typical energy, a bar a range; a real experiment sees many energies, each with its own chance.',
      'Which flavour is looked for, how often neutrinos interact, backgrounds and detector resolution. These, the available sites and the money also decide where an experiment goes.',
      'One distance for each detector: several reactors or a long decay tunnel spread it.',
    ].map((words) => h('li', {}, words))),
  ]);
  const key = h('p', { class: 'bl-key' }, 'Circle: reactor. Square: accelerator beam. Triangle: muons decaying at rest. Open mark: near detector. '
    + 'Horizontal line: energy range. Shaded: where the chosen Δm² changes the flavour most (the phase within a half of its first maximum); '
    + 'dashed: first maximum of each published splitting. Ringed cross: your distance and energy. Click a mark to start from it, or the chart to move the cross.');

  const root = h('div', { class: 'bl-page' }, [
    h('p', { class: 'bl-intro' }, 'A neutrino changes flavour as it travels, most strongly at a distance proportional to its energy divided by the mass splitting. '
      + 'Pick a splitting, move your detector, and see which experiments were built where it matters.'),
    published,
    h('div', { class: 'bl-stage' }, [
      h('div', { class: 'bl-col' }, [h('figure', { class: 'bl-figure bl-chart' }, svg), h('figure', { class: 'bl-figure bl-below' }, [wave, key])]),
      h('div', { class: 'bl-col' }, [h('div', { class: 'bl-panel' }, [controls, readout]), why]),
    ]),
    actions, copyBox, table, rest, omitted,
  ]);
  host.body.append(root);

  host.method.append(
    h('p', { id: 'bl-formula' }, 'P(change) = sin²2θ × sin²(1.267 Δm² L / E), with Δm² in eV², L in m and E in MeV (or km and GeV): '
      + 'the chance of change swings with the distance divided by the energy, up to the mixing sin²2θ. The first maximum is where the phase is π/2. '),
    h('p', {}, ['The formula as the Daya Bay paper prints it: ', cite(data.formula)]),
    h('p', {}, 'The published splittings and mixings:'),
    h('ul', {}, data.splittings.map((row) => h('li', {}, [`${row.label}: Δm² = ${dm2Text(row.dm2.value)} `, cite(row.dm2),
      row.sin2 ? [` ${row.sin2.unit.replace('sin^2', 'sin²').replace('theta', 'θ')} = ${row.sin2.value} `, cite(row.sin2)] : ` Drawn with sin²2θ = ${row.sin2_2theta_drawn}: a chosen number, no such neutrino has been found.`].flat()))),
    h('p', {}, 'Above a phase of 20π the curve is too fine to draw: its average, half the mixing, is drawn and shaded. A detector that measures energy very precisely could still resolve some of it.'),
  );

  function draw() {
    chart();
    drawWave();
    drawReadout();
    drawWhy();
    select.value = now.experiment.slug;
    const values = { L: now.km, E: now.mev, dm2: now.dm2, s2: now.s2 };
    for (const [k, c] of Object.entries(sliders)) {
      c.range.value = String(Math.round(1000 * logAt(values[k], c.domain)));
      c.box.value = String(tidy(values[k]));
      c.out.textContent = k === 'L' ? kmText(values[k]) : k === 'E' ? mevText(values[k]) : k === 'dm2' ? dm2Text(values[k]) : String(tidy(values[k]));
      c.range.setAttribute('aria-valuetext', c.out.textContent);
    }
    const preset = presetOf(data, now.dm2, now.s2);
    for (const button of presets) button.setAttribute('aria-pressed', String(button.dataset.preset === preset?.id));
    for (const tr of tbody.children) tr.classList.toggle('bl-row-chosen', tr.dataset.exp === now.experiment.slug);
    const strong = all.filter((p) => p.places.some((q) => inBand(q.km, p.energy.typical, now.dm2)));
    desc.textContent = `${all.length} experiments plotted. For a mass splitting of ${dm2Text(now.dm2)} the strongest band holds `
      + `${strong.map((p) => p.name).join(', ') || 'none of them'}. Your detector: ${said()}`;
    host.exportChanged();
  }

  function flush() {
    window.clearTimeout(urlTimer);
    urlTimer = 0;
    const baseline = Object.fromEntries(Object.entries(view).filter(([, v]) => v !== null && v !== undefined));
    const next = Object.keys(baseline).length ? baseline : null;
    address = JSON.stringify(next);
    state.patchQuietly({ baseline: next });
  }
  function remember() {
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => { if (!destroyed) flush(); }, 250);
  }

  host.setExporter(() => ({
    figures: [svg, wave],
    notes: [
      `Two flavours in vacuum: Δm² ${dm2Text(now.dm2)}, your detector ${kmText(now.km)} at ${mevText(now.mev)}.`,
      'Distances and energies from the experiments’ papers; splittings from NuFIT 6.0 (arXiv:2410.05380).',
    ],
  }));

  const onNarrow = () => draw();
  narrow.addEventListener('change', onNarrow);
  draw();

  return {
    update(next) {
      const json = JSON.stringify(next.baseline ?? null);
      if (json === address) return;
      address = json;
      view = { ...(next.baseline || {}) };
      now = resolve(data, view);
      draw();
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(urlTimer);
      narrow.removeEventListener('change', onNarrow);
    },
  };
}
