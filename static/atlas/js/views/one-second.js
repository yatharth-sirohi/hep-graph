// one-second.js — /atlas/view/one-second: stretch one second of the LHC and see what fits in it.
// Three linked stops (once round, one crossing, one kept event) and a slider between one bunch
// spacing and one second. The arithmetic is one-second-model.js's; the numbers it starts from are
// sourced in models/one-second.json. SVG and HTML only. The drawing is slowed and simplified, and
// says so; with reduced motion it is three still pictures.

import * as state from '../state.js';
import { routePath } from '../address.js';
import { accessDate, downloadFile, fileName } from '../research/files.js';
import { pathLength, pointAt, ringPath, toMetres } from './ride-model.js';
import {
  ENERGIES, EXPERIMENTS, LUMI_MAX, LUMI_MIN, MADE, MARKS_MAX, SCREEN_SECONDS, SLIDER_STEPS, STOPS,
  bibtexText, citationText, counted, csvText, defaults, factName, fmt, fmtTime, inWindow, logToSlider, machine, made, oneIn,
  published, rates, reproduced, settings, sliderToLog, sourceIds, warnings,
} from './one-second-model.js';

const CSS_HREF = '/atlas/one-second.css';
const GEOMETRY_BUNDLE = 'geometry/cern.json';
const SVG_NS = 'http://www.w3.org/2000/svg';
const DOTS = 40;            // bunches drawn per beam: each dot stands for many
const MAX_CELLS = 10000;    // squares in the "what fits" panel
const MAX_TURNS_DRAWN = 12; // more turns than this in one loop cannot be followed by eye
const SITES = { atlas: 'site:cern-point-1-atlas', cms: 'site:cern-point-5-cms' };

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
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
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

/** What a window is called: a stop's name, the slider's far end, or the visitor's own. */
const nameOf = (window_) => STOPS[window_] || (window_ === 0 ? 'One second' : 'Your window');

/** The LHC's outline as the map has it, scaled to exactly the published length, in metres. */
function ring(atlas, bundle, circumference) {
  const features = new Map((bundle.features || []).map((f) => [f.id, f]));
  const outline = ((bundle.entity_index || {})['accelerator:lhc'] || []).map((id) => features.get(id))
    .find((f) => f && f.feature_type === 'ring' && f.geometry.type === 'LineString');
  if (!outline) throw new Error('the map holds no outline of the LHC ring');
  const origin = outline.geometry.coordinates[0];
  const { path } = ringPath(toMetres(outline.geometry.coordinates, origin), circumference);
  const xs = path.map((q) => q[0]);
  const ys = path.map((q) => q[1]);
  const centre = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  // Where along the ring each experiment's site is: the nearest of many points round it.
  const sites = {};
  const total = pathLength(path);
  for (const [exp, id] of Object.entries(SITES)) {
    const site = atlas.sites[id];
    if (!site) continue;
    const [at] = toMetres([[site.lon ?? site.coordinates.lon, site.lat ?? site.coordinates.lat]], origin);
    let best = { d: Infinity, u: 0 };
    for (let i = 0; i < 720; i += 1) {
      const q = pointAt(path, (total * i) / 720, true);
      const d = Math.hypot(q.x - at[0], q.y - at[1]);
      if (d < best.d) best = { d, u: i / 720 };
    }
    sites[exp] = best.u;
  }
  return { path, total, centre, span, sites };
}

// Positions in the made-up pictures: fixed by the index, so a picture is the same every time.
const scatter = (i, k) => {
  const x = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

export async function mount(ctx) {
  const { host, loader, atlas } = ctx;
  let data;
  let sources;
  let lhc;
  let p;
  try {
    let bundle;
    let sourceBundle;
    [data, sourceBundle, bundle] = await Promise.all([loader.getOneSecond(), loader.getSources(),
      loader.getGeometry(GEOMETRY_BUNDLE), styles()]);
    sources = Object.fromEntries(sourceIds(data.facts).map((id) => [id, sourceBundle.byId?.[id] ?? sourceBundle.byId?.get?.(id)]));
    const missing = Object.keys(sources).find((id) => !sources[id]);
    if (missing) throw new Error(`the source ${missing} is not in this Atlas data`);
    p = published(data.facts);
    lhc = ring(atlas, bundle, p.circumference);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const narrow = window.matchMedia('(max-width: 600px)');
  let now = settings(p, ctx.oneSecond);
  let playing = true;
  let frame = 0;
  let urlTimer = 0;
  let began = null;
  let phase = 0;
  let destroyed = false;
  let figures = [];
  let address = JSON.stringify(ctx.oneSecond ?? null);

  host.setTitle('One second at the LHC');
  host.setSubtitle(h('span', { class: 'os-badge', id: 'os-badge' },
    'Illustration: slowed down, and each dot stands for many bunches. The numbers are worked out from published ones.'));

  const sourceLink = (id) => (sources[id]?.url
    ? h('a', { href: sources[id].url, target: '_blank', rel: 'noopener noreferrer' }, sources[id].title) : null);

  // ------------------------------------------------------------------ controls
  const button = (id, words, act, cls = '') => {
    const el = h('button', { type: 'button', class: `text-btn os-btn ${cls}`.trim(), id }, words);
    el.addEventListener('click', act);
    return el;
  };
  const stopButtons = Object.entries(STOPS).map(([key, words]) => button(`os-stop-${key}`, words,
    () => set({ window: key }, { speak: true }), 'os-stop'));
  const play = button('os-play', 'Pause', () => { playing = !playing; run(); });
  const reset = button('os-reset', 'Published case', () => set(defaults(p), { speak: true }));

  const range = (id, min, max, label, on) => {
    const input = h('input', { type: 'range', id, min: String(min), max: String(max), step: '1' });
    const value = h('output', { class: 'os-value', id: `${id}-text`, for: id });
    input.addEventListener('input', () => on(Number(input.value)));
    return { input, value, row: h('div', { class: 'os-control' }, [h('label', { for: id }, label), input, value]) };
  };
  const windowRow = range('os-window', 0, SLIDER_STEPS, 'Part of one second on screen',
    (at) => set({ window: sliderToLog(p, at) }));
  const bunchRow = range('os-bunches', 1, machine(p).slots, 'Bunches in each beam', (n) => set({ bunches: n }));
  // The slider counts tenths of 10^34.
  const lumiRow = range('os-lumi', LUMI_MIN * 10, LUMI_MAX * 10, 'Luminosity', (n) => set({ lumi: n / 10 }));
  const energy = h('select', { id: 'os-energy' }, ENERGIES.map((e) => h('option', { value: e }, `${e} TeV`)));
  energy.addEventListener('change', () => set({ energy: energy.value }, { speak: true }));
  const experiment = h('select', { id: 'os-exp' }, Object.entries(EXPERIMENTS)
    .map(([key, words]) => h('option', { value: key }, words)));
  experiment.addEventListener('change', () => set({ exp: experiment.value }, { speak: true }));

  // ------------------------------------------------------------------ one picture
  function figure(windowOf, id) {
    const title = s('title', { id: `${id}-title` });
    const desc = s('desc', { id: `${id}-desc` });
    const body = s('g', {});
    const svg = s('svg', { class: 'os-svg', role: 'img', 'aria-labelledby': `${id}-title ${id}-desc`, 'data-export-figure': '', id }, [title, desc, body]);
    const caption = h('figcaption', { class: 'os-slow' });
    let movers = null;

    function build() {
      const win = windowOf();
      const w = inWindow(p, now, win);
      const [W, H] = narrow.matches ? [360, 784] : [760, 400];
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      body.replaceChildren();
      const slow = `Slowed ${fmt(w.slow)} times: one second here is ${fmt(w.screenSecondNs)} real nanoseconds.`;
      caption.textContent = slow;
      body.append(s('text', { class: 'os-stamp', x: 12, y: 18 }, `${nameOf(win)}: ${fmtTime(w.seconds)} of the machine`),
        s('text', { class: 'os-small', x: 12, y: 36 }, `one second here = ${fmt(w.screenSecondNs)} real ns`));

      // ---- the ring
      const R = 150;
      const cx = narrow.matches ? 180 : 195;
      const cy = 215;
      const scale = (2 * R) / lhc.span;
      const at = (u) => {
        const q = pointAt(lhc.path, lhc.total * u, true);
        return [cx + (q.x - lhc.centre[0]) * scale, cy - (q.y - lhc.centre[1]) * scale];
      };
      const fast = w.turns > MAX_TURNS_DRAWN;
      body.append(s('path', { class: `os-ring${fast ? ' os-ring-fast' : ''}`, d: `M${lhc.path.map(([x, y]) => `${(cx + (x - lhc.centre[0]) * scale).toFixed(1)} ${(cy - (y - lhc.centre[1]) * scale).toFixed(1)}`).join('L')}Z` }));
      const dots = [];
      if (!fast) {
        const drawn = Math.min(DOTS, now.bunches);
        for (let beam = 0; beam < 2; beam += 1) {
          for (let i = 0; i < drawn; i += 1) {
            const dot = s('circle', { class: `os-dot os-beam${beam}`, r: 3 });
            dots.push({ dot, u: (i + beam * 0.5) / drawn, way: beam ? -1 : 1 });
            body.append(dot);
          }
        }
      }
      const siteU = lhc.sites[now.exp] ?? 0;
      const [sx, sy] = at(siteU);
      body.append(s('circle', { class: 'os-site', cx: sx, cy: sy, r: 8 }),
        s('text', { class: 'os-small os-halo', x: sx, y: sy + (sy > cy ? -14 : 24), 'text-anchor': 'middle' }, EXPERIMENTS[now.exp]));
      const proton = fast ? null : s('circle', { class: 'os-proton', r: 6 });
      if (proton) body.append(proton);
      body.append(s('text', { class: 'os-small', x: cx, y: cy - 8, 'text-anchor': 'middle' }, fast ? `${fmt(w.turns)} turns:` : `LHC, ${fmt(p.circumference / 1000)} km`),
        s('text', { class: 'os-small', x: cx, y: cy + 10, 'text-anchor': 'middle' }, fast ? 'too fast to draw' : `${fmt(w.turns)} turn${w.turns === 1 ? '' : 's'}`),
        s('text', { class: 'os-small', x: cx, y: 390, 'text-anchor': 'middle' }, fast ? 'the whole ring is lit' : now.bunches > DOTS ? `${DOTS} dots per beam stand for ${fmt(now.bunches)} bunches`
          : `one dot for each bunch: ${now.bunches} per beam`));

      // ---- what fits: a close-up of one crossing, or a square for every crossing
      const panel = s('g', { transform: narrow.matches ? 'translate(0 380)' : 'translate(380 0)' });
      body.append(panel);
      const X = narrow.matches ? 20 : 30;
      const SIDE = 320;
      const Y = 50;
      const close = w.crossings <= 1.5;
      let near = null;
      let cover = null;
      if (close) {
        panel.append(s('text', { class: 'os-small', x: X, y: 30 }, 'Close up: two bunches meet (a drawing)'));
        const mid = [X + SIDE / 2, Y + SIDE / 2 - 30];
        const bunch = (beam) => {
          const g = s('g', { class: `os-bunch os-beam${beam}` });
          for (let i = 0; i < 60; i += 1) {
            g.append(s('circle', { cx: (scatter(i, beam) - 0.5) * 80, cy: (scatter(i, beam + 2) - 0.5) * 16 * (0.3 + scatter(i, 9)), r: 2 }));
          }
          panel.append(g);
          return g;
        };
        const marks = s('g', { class: 'os-hits' });
        const mu = rates(p, now).pileup;
        const count = Math.min(MARKS_MAX, Math.round(mu));
        for (let i = 0; i < count; i += 1) {
          const x = mid[0] + (scatter(i, 4) - 0.5) * 120 * (0.2 + scatter(i, 6));
          const y = mid[1] + (scatter(i, 5) - 0.5) * 34;
          marks.append(s('path', { d: `M${x - 4} ${y}h8M${x} ${y - 4}v8` }));
        }
        near = { a: bunch(0), b: bunch(1), marks, mid };
        panel.append(marks,
          s('text', { class: 'os-small', x: mid[0], y: Y + 230, 'text-anchor': 'middle' }, `${counted(mu, 'collision', 'collisions')} in this crossing${mu > MARKS_MAX ? ` (${MARKS_MAX} crosses drawn)` : ' (the crosses)'}`),
          s('text', { class: 'os-small', x: mid[0], y: Y + 250, 'text-anchor': 'middle' }, `${fmt(p.protons)} protons in each bunch`),
          s('text', { class: 'os-small', x: mid[0], y: Y + 270, 'text-anchor': 'middle' }, 'sizes and places are made up'));
      } else {
        const per = Math.max(1, Math.ceil(w.crossings / MAX_CELLS));
        const cells = Math.max(1, Math.round(w.crossings / per));
        const cols = Math.ceil(Math.sqrt(cells));
        const size = SIDE / cols;
        const square = (i, grow = 0) => {
          const a = Math.max(0.6, size * 0.82) + 2 * grow;
          return `M${(X + (i % cols) * size - grow).toFixed(2)} ${(Y + Math.floor(i / cols) * size - grow).toFixed(2)}h${a.toFixed(2)}v${a.toFixed(2)}h${(-a).toFixed(2)}z`;
        };
        const l1 = Math.min(cells, Math.round(w.l1 / per));
        const kept = Math.min(cells, Math.round(w.kept / per));
        const chosen = Array.from({ length: l1 }, (_, i) => Math.floor(((i + scatter(i, 7)) * cells) / l1));
        const saved = Array.from({ length: kept }, (_, i) => Math.floor(((i + 0.6) * cells) / kept));
        const first = new Set(saved);
        let all = '';
        for (let i = 0; i < cells; i += 1) all += square(i);
        panel.append(s('text', { class: 'os-small', x: X, y: 30 }, per === 1 ? 'One square is one bunch crossing' : `One square is ${fmt(per)} bunch crossings`),
          s('path', { class: 'os-cells', d: all, 'data-cells': String(cells) }),
          s('path', { class: 'os-l1', d: chosen.filter((i) => !first.has(i)).map((i) => square(i, 0.6)).join(''), 'data-l1': String(l1) }),
          s('path', { class: 'os-kept', d: saved.map((i) => square(i, Math.max(2, 4 - size / 4))).join(''), 'data-kept': String(kept) }));
        cover = s('rect', { class: 'os-cover', x: X - 6, width: SIDE + 12, y: Y, height: 0 });
        panel.append(cover,
          s('rect', { class: 'os-key-l1', x: X, y: 374, width: 10, height: 10 }),
          s('text', { class: 'os-small', x: X + 16, y: 384 }, 'past level 1'),
          s('rect', { class: 'os-key-kept', x: X + 130, y: 374, width: 10, height: 10 }),
          s('text', { class: 'os-small', x: X + 146, y: 384 }, kept ? 'kept (places made up)' : `kept: ${fmt(w.kept)} on average`));
        cover.dataset.top = String(Y);
        cover.dataset.tall = String(Math.ceil(cells / cols) * size + 4);
      }
      title.textContent = `${nameOf(win)}: ${fmtTime(w.seconds)} of the LHC, ${slow.toLowerCase()}`;
      desc.textContent = `The ring of the LHC with ${EXPERIMENTS[now.exp]} marked, and ${close ? `one bunch crossing close up with ${fmt(rates(p, now).pileup)} collisions` : `${fmt(w.crossings)} bunch crossings as squares, ${fmt(w.l1)} past the first trigger level and ${fmt(w.kept)} kept`}. The same numbers are in the table below.`;
      movers = { dots, proton, near, cover, at, turns: w.turns, siteU };
      paint(motion.matches ? 1 : phase);
    }

    /** `u` is how much of the window has gone by, 0 to 1. */
    function paint(u) {
      if (!movers) return;
      const { dots, proton, near, cover, at, turns, siteU } = movers;
      for (const d of dots) {
        const [x, y] = at(d.u + d.way * u * turns);
        d.dot.setAttribute('cx', x.toFixed(1));
        d.dot.setAttribute('cy', y.toFixed(1));
      }
      if (proton) {
        const [x, y] = at(siteU + u * turns);
        proton.setAttribute('cx', x.toFixed(1));
        proton.setAttribute('cy', y.toFixed(1));
      }
      if (near) {
        // Still pictures show the moment just after the bunches have met, side by side.
        const off = motion.matches ? 46 : 150 * (1 - 2 * u);
        near.a.setAttribute('transform', `translate(${near.mid[0] - off} ${near.mid[1] - (motion.matches ? 34 : 0)})`);
        near.b.setAttribute('transform', `translate(${near.mid[0] + off} ${near.mid[1] + (motion.matches ? 34 : 0)})`);
        near.marks.style.opacity = motion.matches || u >= 0.5 ? '1' : '0';
      }
      if (cover) {
        const top = Number(cover.dataset.top);
        const tall = Number(cover.dataset.tall);
        cover.setAttribute('y', String(top + tall * u));
        cover.setAttribute('height', String(tall * (1 - u)));
      }
    }

    return { el: h('figure', { class: 'os-figure' }, [svg, caption]), svg, build, paint };
  }

  // ------------------------------------------------------------------ the words and numbers
  const stage = h('div', { class: 'os-stage' });
  const headline = h('p', { class: 'os-headline', id: 'os-headline' });
  const second = h('p', { class: 'os-second', id: 'os-second' });
  const warn = h('ul', { class: 'os-warn', id: 'os-warn' });
  const counts = h('dl', { class: 'os-counts', id: 'os-counts' });

  function words() {
    const w = inWindow(p, now);
    const r = rates(p, now);
    const m = machine(p, now);
    const n = oneIn(p, now);
    const exp = EXPERIMENTS[now.exp];
    if (now.window === 'lap') {
      return `${fmtTime(w.seconds)}: a proton goes once round the ${fmt(p.circumference / 1000)} km ring, only ${fmt(m.behindLight)} m/s slower than light. `
        + `In one second it does this ${fmt(m.turns)} times. In this one turn, bunches cross ${fmt(w.crossings)} times at ${exp}.`;
    }
    if (now.window === 'crossing') {
      return `${fmtTime(w.seconds)}: the time from one bunch to the next. A proton moves ${fmt(w.metres)} m. One crossing holds on average ${counted(r.pileup, 'proton\u2013proton collision', 'proton\u2013proton collisions')}. `
        + `Because of the gaps in the beam, only ${fmt(r.crossing * w.seconds)} crossings happen in an average ${fmtTime(w.seconds)}. ${exp} keeps one crossing in ${fmt(n.kept)}.`;
    }
    if (now.window === 'kept') {
      return `${fmtTime(w.seconds)}: the average wait in ${exp} from one kept event to the next. In it, ${fmt(w.crossings)} crossings with ${fmt(w.collisions)} collisions go by, `
        + `${fmt(w.l1)} get past the first trigger level, and 1 is kept: one crossing in ${fmt(n.kept)}.`;
    }
    return `${fmtTime(w.seconds)} of the machine: a proton goes ${fmt(w.turns)} turns, bunches cross ${fmt(w.crossings)} times with ${fmt(w.collisions)} collisions, `
      + `and ${exp} keeps ${fmt(w.kept)} events on average (${fmt(r.hlt)} a second).`;
  }

  function readNumbers() {
    const w = inWindow(p, now);
    const r = rates(p, now);
    const n = oneIn(p, now);
    headline.textContent = words();
    second.textContent = `One whole second: ${fmt(r.turns)} turns, ${fmt(r.crossing)} bunch crossings, ${fmt(r.collision)} collisions. `
      + `${EXPERIMENTS[now.exp]}\u2019s first level passes ${fmt(r.l1)} and it keeps ${fmt(r.hlt)}: one crossing in ${fmt(n.kept)}. No full record of the rest is stored.`;
    warn.replaceChildren(...warnings(p, now).map((text) => h('li', {}, text)));
    warn.hidden = !warn.children.length;
    counts.replaceChildren(...[
      ['turns', 'Turns of the ring', w.turns], ['crossings', 'Bunch crossings', w.crossings],
      ['collisions', 'Proton\u2013proton collisions', w.collisions], ['l1', 'Past the first trigger level', w.l1],
      ['kept', 'Events kept', w.kept],
    ].map(([key, label, value]) => h('div', {}, [h('dt', {}, label), h('dd', { id: `os-${key}`, 'data-value': String(value) }, fmt(value))])));
  }

  // ------------------------------------------------------------------ what is made
  const madeHead = h('thead', {});
  const madeBody = h('tbody', {});
  const madeNote = h('p', { class: 'os-note', id: 'os-pileup-note' });
  const madeSection = h('section', { class: 'os-made', 'aria-labelledby': 'os-made-caption' }, [
    h('div', { class: 'os-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'os-made-caption' },
      h('table', { class: 'os-table', id: 'os-made' }, [h('caption', { id: 'os-made-caption' }, 'What is made'), madeHead, madeBody])),
    madeNote,
  ]);
  /** A mean wait, in the words that suit its length. */
  const wait = (t) => (t >= 1 ? `${fmt(t)} s` : fmtTime(t));
  function drawMade() {
    const w = inWindow(p, now);
    const r = rates(p, now);
    madeHead.replaceChildren(h('tr', {}, ['Made', `Predicted cross-section at ${now.energy} TeV`, 'A second', 'One every', `In the ${fmtTime(w.seconds)} on screen`]
      .map((label) => h('th', { scope: 'col' }, label))));
    madeBody.replaceChildren(...Object.entries(made(p, now)).map(([key, x]) => h('tr', {}, [
      h('th', { scope: 'row' }, MADE[key]),
      h('td', {}, x.sigma >= 1e-33 ? `${fmt(x.sigma / 1e-33)} nb` : `${fmt(x.sigma / 1e-36)} pb`),
      h('td', { id: `os-rate-${key}`, 'data-value': String(x.rate) }, fmt(x.rate)),
      h('td', {}, wait(x.every)),
      h('td', { id: `os-made-${key}`, 'data-value': String(w.made[key]) }, fmt(w.made[key])),
    ])));
    madeNote.textContent = `Pile-up: ${fmt(r.pileup)} collisions per crossing = ${now.lumi} \u00d7 10\u00b3\u2074 per cm\u00b2 per second `
      + `\u00d7 ${fmt(p.energies[now.energy].inelastic / 1e-27)} mb \u00f7 ${fmt(r.crossing)} crossings a second. `
      + `The inelastic cross-section, ${fmt(p.energies[now.energy].inelastic / 1e-27)} mb, is ${p.energies[now.energy].inelasticMeasured ? 'measured by ATLAS' : 'one ATLAS assumed for 14 TeV simulations, not a measurement'}. `
      + 'The W, Z, top and Higgs cross-sections are Standard Model predictions; W and Z include every decay; top counts pairs, not single tops.';
  }

  // ------------------------------------------------------------------ the table and the check
  const thead = h('thead', {});
  const tbody = h('tbody', {});
  const table = h('div', { class: 'os-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'os-table-caption' },
    h('table', { class: 'os-table', id: 'os-table' }, [
      h('caption', { id: 'os-table-caption' }, 'The stops side by side (averages; “one crossing” is a single crossing)'), thead, tbody,
    ]));
  function drawTable() {
    const columns = [...Object.entries(STOPS), ...(Object.hasOwn(STOPS, String(now.window)) || now.window === 0 ? [] : [[now.window, 'Your window']]), [0, 'One second']];
    const values = columns.map(([key]) => inWindow(p, now, key));
    thead.replaceChildren(h('tr', {}, [h('th', { scope: 'col' }, 'Quantity'), ...columns.map(([, label]) => h('th', { scope: 'col' }, label))]));
    tbody.replaceChildren(...[
      ['Real time', (w) => fmtTime(w.seconds)], ['A proton goes', (w) => (w.metres >= 1000 ? `${fmt(w.metres / 1000)} km` : `${fmt(w.metres)} m`)],
      ['Turns', (w) => fmt(w.turns)], ['Bunch crossings', (w) => fmt(w.crossings)], ['Collisions', (w) => fmt(w.collisions)],
      ['Past level 1', (w) => fmt(w.l1)], ['Kept', (w) => fmt(w.kept)], ['Slowed on screen', (w) => `${fmt(w.slow)} times`],
    ].map(([label, of]) => h('tr', {}, [h('th', { scope: 'row' }, label), ...values.map((w) => h('td', {}, of(w)))])));
  }

  const fact = (key) => data.facts[key];
  const check = h('ul', { id: 'os-check' });
  function drawCheck() {
    const at = defaults(p);
    const got = reproduced(p);
    const row = (text, key, said = fact(key).display) => h('li', {}, [`${text} Published: ${said} (`, sourceLink(fact(key).sources[0]), ').']);
    check.replaceChildren(
      row(`Turns per second from the length of the ring and the speed: ${fmt(got.turns)}.`, 'turns_per_second'),
      row(`Pile-up from ${at.lumi} \u00d7 10\u00b3\u2074, ${fmt(at.bunches)} bunches and the inelastic cross-section: ${fmt(got.pileup)}.`, 'pileup_upper',
        `between ${fact('pileup').value} and ${fact('pileup_upper').value} collisions per crossing`),
      row(`Collisions per second, luminosity \u00d7 inelastic cross-section: ${fmt(got.collision)}. CERN\u2019s figure is rounded and names no luminosity.`, 'collisions_per_second'),
      row(`Crossings per second if every ${fmt(p.spacing * 1e9)} ns place were filled: ${fmt(1 / p.spacing)}. With gaps, ${fmt(at.bunches)} bunches give ${fmt(got.crossing)} on average.`, 'atlas_crossing_rate'),
      row(`Higgs bosons a second at 13 TeV and ${at.lumi} \u00d7 10\u00b3\u2074: ${fmt(got.higgsPerSecond)}.`, 'higgs_one_per_second'),
      row(`Higgs bosons in ${fact('run2_luminosity').display} at 13 TeV (cross-section \u00d7 integrated luminosity): ${fmt(got.higgsRun2)}.`, 'higgs_run2'),
    );
  }

  // ------------------------------------------------------------------ take the numbers away
  const where = () => ({
    link: window.location.origin + routePath({ type: 'view', slug: 'one-second' }) + query(),
    accessed: accessDate(), version: data.version,
  });
  const copyBox = h('div', {});
  const downloads = h('div', { class: 'os-controls os-actions' }, [
    button('os-csv', 'Download the numbers (CSV)', () => downloadFile(fileName(['lhc-one-second'], 'csv'), csvText(p, data.facts, now, sources, where()), 'text/csv')),
    button('os-cite', 'Copy citation', async () => {
      const text = citationText(data.facts, sources, where());
      copyBox.replaceChildren();
      try {
        await navigator.clipboard.writeText(text);
        host.announce('Citation copied.');
        copyBox.append(h('p', { class: 'os-note' }, 'Citation copied.'));
      } catch {
        const area = h('textarea', { class: 'os-citation', readonly: true, rows: 6, 'aria-label': 'Citation' }, text);
        copyBox.append(h('p', { class: 'os-note' }, 'Copying was not allowed here. The citation is selected below.'), area);
        area.focus();
        area.select();
      }
    }),
    button('os-bib', 'Download BibTeX', () => downloadFile(fileName(['lhc-one-second'], 'bib'), bibtexText(data.facts, sources), 'application/x-bibtex')),
  ]);

  const omitted = h('section', { class: 'os-left', 'aria-labelledby': 'os-left-head' }, [
    h('h3', { id: 'os-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'Every count is an average. Real crossings come in trains with gaps between them, and the number of collisions varies from one crossing to the next.',
      'Every bunch is taken to meet a bunch of the other beam at the experiment. In a real filling scheme somewhat fewer do.',
      'The bunches, their protons and the pile-up fall during a fill. The values here are round or start-of-fill ones.',
      'The luminosity is taken as constant. It is set separately from the bunches and protons, not worked out from them.',
      'The W, Z, top and Higgs cross-sections are predictions, shown without their uncertainties (from about 1% for W and Z at 13 TeV to 9% for the Higgs at 7 TeV). The energies offered are those with a published prediction here; nothing is interpolated.',
      'The Z figure counts lepton pairs with a mass of 60 to 120 GeV, so it includes some made through a photon instead of a Z.',
      'The inelastic cross-section at 13.6 TeV is a value ATLAS assumed in simulations made for 14 TeV, not a measurement. At 7, 8 and 13 TeV it is measured.',
      'Making a particle is not seeing it: most W, Z, top and Higgs decays are lost in other collisions or never pass the trigger.',
      'The trigger rates are typical ones for Run 3 and do not change with your bunches, luminosity or energy. CMS\u2019s figure counts all full events written out, some of them processed only later.',
      `CMS also stores ${data.facts.cms_scouting.display} of \u201cscouting\u201d events, not counted here as kept: only what the trigger itself reconstructed is saved, not the raw data.`,
      `The starting luminosity is what ATLAS expected to hold level in Run 3, used for CMS too.`,
      'A kept event is the whole record of one crossing, with all its collisions, not one collision.',
      'The drawing: the large dot follows one proton, the small dots are not single bunches, the two beams are drawn on one line, the close-up is not to scale, and which squares are marked is made up.',
      'These are the machine\u2019s figures for Run 3, which ended in 2026.',
    ].map((text) => h('li', {}, text))),
  ]);

  const root = h('div', { class: 'os-page' }, [
    h('div', { class: 'os-controls', role: 'group', 'aria-label': 'Stops' }, [...stopButtons, play, reset]),
    windowRow.row,
    stage,
    headline,
    counts,
    second,
    warn,
    h('div', { class: 'os-inputs' }, [
      h('div', { class: 'os-control' }, [h('label', { for: 'os-exp' }, 'Whose trigger'), experiment]),
      h('div', { class: 'os-control' }, [h('label', { for: 'os-energy' }, 'Collision energy'), energy]),
      lumiRow.row, bunchRow.row,
    ]),
    madeSection,
    h('section', { 'aria-labelledby': 'os-check-head' }, [h('h3', { id: 'os-check-head' }, 'Published numbers, reproduced'), check]),
    table, downloads, copyBox, omitted,
  ]);
  host.body.append(root);

  host.method.append(
    h('p', {}, 'Turns per second f = \u03b2c / C, with \u03b2 = \u221a(1 \u2212 (mc\u00b2/E)\u00b2): the proton\u2019s speed over the length of the ring.'),
    h('p', {}, 'Crossings per second = bunches \u00d7 f; in a time t every count is its rate \u00d7 t.'),
    h('p', {}, 'Events per second = luminosity L \u00d7 cross-section \u03c3: collisions from the inelastic one, W, Z, top pairs and Higgs from theirs. Pile-up = collisions per second \u00f7 crossings per second. A W or Z total is the published one-flavour \u03c3 \u00d7 B divided by B, the share of decays to that flavour.'),
    h('h4', {}, 'Every published value'),
    h('ul', { id: 'os-values' }, Object.entries(data.facts).map(([key, v]) => h('li', {}, [
      `${factName(key)}: ${v.display}. `, h('q', {}, v.quote), ` (${v.locator}) `, sourceLink(v.sources[0]),
      v.note ? ` ${v.note}` : null,
    ]))),
  );

  host.setExporter(() => ({
    figures: figures.map((f) => f.svg),
    notes: [
      `Illustration, slowed down. ${EXPERIMENTS[now.exp]} trigger, ${now.energy} TeV, ${now.lumi} \u00d7 10\u00b3\u2074 per cm\u00b2 per second, ${fmt(now.bunches)} bunches per beam, ${fmt(rates(p, now).pileup)} collisions per crossing.`,
      'Published numbers: CERN, the Particle Data Group, and ATLAS and CMS papers.',
    ],
  }));

  // ------------------------------------------------------------------ drawing and moving
  function layout() {
    const wanted = motion.matches ? [...Object.keys(STOPS), ...(Object.hasOwn(STOPS, String(now.window)) ? [] : ['yours'])] : ['live'];
    if (wanted.join() !== stage.dataset.figures) {
      stage.dataset.figures = wanted.join();
      figures = wanted.map((key) => figure(key === 'live' || key === 'yours' ? () => now.window : () => key, `os-fig-${key}`));
      stage.replaceChildren(...figures.map((f) => f.el));
    }
    for (const f of figures) f.build();
  }

  function draw() {
    layout();
    readNumbers();
    drawTable();
    drawMade();
    const w = inWindow(p, now);
    for (const [i, key] of Object.keys(STOPS).entries()) stopButtons[i].setAttribute('aria-pressed', String(now.window === key));
    windowRow.input.value = String(logToSlider(p, Math.log10(w.seconds)));
    windowRow.value.textContent = fmtTime(w.seconds);
    windowRow.input.setAttribute('aria-valuetext', `${fmtTime(w.seconds)}: ${counted(w.turns, 'turn', 'turns')}, ${fmt(w.crossings)} crossings`);
    bunchRow.input.value = String(now.bunches);
    bunchRow.value.textContent = counted(now.bunches, 'bunch', 'bunches');
    bunchRow.input.setAttribute('aria-valuetext', `${counted(now.bunches, 'bunch', 'bunches')} in each beam`);
    lumiRow.input.value = String(Math.round(now.lumi * 10));
    lumiRow.value.textContent = `${now.lumi} \u00d7 10\u00b3\u2074 /cm\u00b2/s`;
    lumiRow.input.setAttribute('aria-valuetext', `${now.lumi} times 10 to the 34 per square centimetre per second`);
    energy.value = now.energy;
    experiment.value = now.exp;
    host.exportChanged();
  }

  /** The address holds only what differs from the published case. */
  function asked() {
    const base = defaults(p);
    const out = Object.fromEntries(Object.entries(now).filter(([key, value]) => value !== base[key]));
    return Object.keys(out).length ? out : null;
  }
  function query() {
    const params = new URLSearchParams();
    const out = asked() || {};
    for (const [param, key] of [['os1', 'exp'], ['os2', 'window'], ['os3', 'bunches'], ['os4', 'lumi'], ['os5', 'energy']]) {
      if (out[key] != null) params.set(param, String(out[key]));
    }
    const text = params.toString();
    return text ? `?${text}` : '';
  }

  function remember() {
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => {
      if (destroyed) return;
      const oneSecond = asked();
      address = JSON.stringify(oneSecond);
      state.patchQuietly({ oneSecond });
    }, 200);
  }

  function set(patch, { speak = false } = {}) {
    const before = now.window;
    now = settings(p, { ...now, ...patch });
    if (now.window !== before) { phase = 0; began = null; }
    draw();
    remember();
    if (speak) host.announce(words());
  }

  function tick(time) {
    if (began === null) began = time - phase * SCREEN_SECONDS * 1000;
    phase = (((time - began) / 1000) % SCREEN_SECONDS) / SCREEN_SECONDS;
    for (const f of figures) f.paint(phase);
    frame = window.requestAnimationFrame(tick);
  }
  function run() {
    if (frame) window.cancelAnimationFrame(frame);
    frame = 0;
    began = null;
    play.hidden = motion.matches;
    play.textContent = playing ? 'Pause' : 'Play';
    if (playing && !motion.matches) frame = window.requestAnimationFrame(tick);
  }

  const onMotion = () => { stage.dataset.figures = ''; draw(); run(); };
  const onNarrow = () => draw();
  motion.addEventListener('change', onMotion);
  narrow.addEventListener('change', onNarrow);
  draw();
  drawCheck();
  run();

  return {
    update(next) {
      const said = JSON.stringify(next.oneSecond ?? null);
      if (said === address) return; // only something else moved
      address = said;
      now = settings(p, next.oneSecond);
      draw();
    },
    destroy() {
      destroyed = true;
      if (frame) window.cancelAnimationFrame(frame);
      window.clearTimeout(urlTimer);
      motion.removeEventListener('change', onMotion);
      narrow.removeEventListener('change', onNarrow);
    },
  };
}
