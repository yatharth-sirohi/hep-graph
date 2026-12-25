// supernova-1987a.js — /atlas/view/supernova-1987a: the 1987 supernova, neutrino by neutrino. The
// published times and energies play back at true speed; the reader changes the neutrino's mass, the
// distance, which events count and how the Kamiokande clock is set, and sees when each neutrino would
// have left the star. All physics is in supernova-1987a-model.js; every number is in
// models/supernova-1987a.json. SVG and HTML only. Where a flash sits in a tank is made up.

import * as state from '../state.js';
import { citationFor } from '../research/bibtex.js';
import { accessDate, buildCsv, downloadFile, fileName } from '../research/files.js';
import {
  DISTANCE_MAX, DISTANCE_MIN, MASS_MAX, SETS, SHIFT_MAX, defaults, hoursText, inputs, leadSeconds,
  madeUpSpot, project, run, skyAt, subSourcePoint,
} from './supernova-1987a-model.js';

const CSS_HREF = '/atlas/supernova.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const COAST_URL = '/atlas/vendor/countries-borders-110m.json';
const LY_PER_KPC = 3261.56;             // a unit: light years in a kiloparsec
export const CSV_HEADER = ['row', 'detector', 'event', 'quantity', 'value', 'unit', 'source_ids', 'references', 'locator', 'quote'];
const FLASH_S = 0.35;                   // how long a tank flash stands out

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

const s2 = (v) => `${v.toFixed(Math.abs(v) < 10 ? 2 : 1)} s`;
const tidy = (v) => (Math.abs(v) < 5e-4 ? '0.000' : v.toFixed(3));

function niceStep(span, most) {
  return [0.5, 1, 2, 5, 10, 20, 50, 100].find((step) => span / step <= most) || 200;
}

// ------------------------------------------------------------------ taking it away

const paper = (src) => (src?.reference?.arxiv ? `arXiv:${src.reference.arxiv}` : src?.reference?.doi ? `doi:${src.reference.doi}` : src?.url || '');

/** Every published node the page uses, as `[name, node, detector]`. */
function published(data, result) {
  const out = Object.entries(data.facts).map(([key, node]) => [key, node, '']);
  for (const row of result.rows) {
    const d = row.detector;
    for (const key of ['times', 'energies', 'background_note', 'clock_note']) if (d[key]) out.push([key, d[key], d.short]);
    out.push(['place', d.place, d.short]);
  }
  return out;
}

export function sourceIds(data, result) {
  return [...new Set(published(data, result).flatMap(([, node]) => node.sources))];
}

export function csvText(data, result, sources, { link, accessed }) {
  const byId = sources.byId || {};
  const row = (kind, more) => CSV_HEADER.map((key) => ({ row: kind, ...more })[key] ?? '');
  const refs = (ids) => ids.map((id) => paper(byId[id])).join('; ');
  const given = result.inputs;
  const rows = [
    row('input', { quantity: 'neutrino_mass', value: given.mass, unit: 'eV' }),
    row('input', { quantity: 'distance', value: given.distance, unit: 'kpc' }),
    row('input', { quantity: 'event_set', value: given.set }),
    row('input', { quantity: 'kamiokande_clock_shift', value: given.shift, unit: 's' }),
    row('output', { quantity: 'light_travel_time', value: Math.round(given.distance * LY_PER_KPC / 1000) * 1000, unit: 'years' }),
    row('output', { quantity: 'neutrinos_ahead_of_first_photograph', value: Math.round(leadSeconds(data) / 60), unit: 'min' }),
  ];
  for (const r of result.rows) {
    const who = r.detector.short;
    const sky = skyAt(data, r.detector.place);
    rows.push(row('output', { detector: who, quantity: 'events', value: r.count }),
      row('output', { detector: who, quantity: 'supernova_height_above_horizon', value: sky.altitude.toFixed(1), unit: 'deg' }),
      row('output', { detector: who, quantity: 'earth_crossed', value: Math.round(sky.throughKm / 100) * 100, unit: 'km' }),
      row('output', { detector: who, quantity: 'span_at_earth', value: tidy(r.span), unit: 's' }),
      row('output', { detector: who, quantity: 'span_leaving_the_star', value: tidy(r.sourceSpan), unit: 's' }));
    for (const e of r.events) {
      const cite = { detector: who, event: e.n, source_ids: r.detector.energies.sources.join('; '), references: refs(r.detector.energies.sources), locator: r.detector.energies.locator };
      rows.push(row('published', { ...cite, quantity: 'time_after_first_event', value: e.t_ms, unit: 'ms', quote: r.detector.times.quote }),
        row('published', { ...cite, quantity: 'positron_energy', value: e.e_mev, unit: 'MeV', quote: r.detector.energies.quote }),
        row('published', { ...cite, quantity: 'positron_energy_error', value: e.de_mev, unit: 'MeV', quote: r.detector.energies.quote }),
        row('output', { detector: who, event: e.n, quantity: 'neutrino_energy', value: e.energy.toFixed(2), unit: 'MeV' }),
        row('output', { detector: who, event: e.n, quantity: 'delay_behind_light', value: tidy(e.delay), unit: 's' }),
        row('output', { detector: who, event: e.n, quantity: 'left_the_star', value: tidy(e.emitted), unit: 's' }));
    }
  }
  for (const [name, node, who] of published(data, result)) {
    rows.push(row('published', {
      detector: who, quantity: name, value: node.value ?? (node.lat === undefined ? '' : `${node.lat} ${node.lon}`), unit: node.unit,
      source_ids: node.sources.join('; '), references: refs(node.sources), locator: node.locator, quote: node.quote,
    }));
  }
  return buildCsv({
    preamble: [
      'HEP Atlas: the 1987 supernova, neutrino by neutrino',
      `Link: ${link}`, `Data version: ${data.version}`, `Accessed: ${accessed}`,
      `delay = ${data.facts.dt_coefficient.value} s x (mass/eV)^2 x (E/MeV)^-2 x (D/${data.facts.reference_distance.value} kpc), E = positron energy + ${data.facts.neutron_proton.value} MeV (Loredo and Lamb, equations 4.10 and 4.13).`,
      'Times are counted from each detector\'s first event, not from one clock. left_the_star = time after the first event, plus the clock shift for Kamiokande, minus the delay.',
    ],
    header: CSV_HEADER,
    rows,
  });
}

export function citationText(data, result, sources, { link, accessed }) {
  const values = sourceIds(data, result).map((id) => sources.byId?.[id]).filter(Boolean)
    .map((src) => `${src.publisher}, “${src.title}” (${paper(src)})`).join('; ');
  return `HEP Atlas, “The 1987 supernova, neutrino by neutrino”, data version ${data.version}, ${link}, accessed ${accessed}. Values from: ${values}.`;
}

export function bibtexText(data, result, sources) {
  return `${sourceIds(data, result).map((id) => [id, sources.byId?.[id]]).filter(([, src]) => src).map(([id, src]) => citationFor({
    type: 'result', id, title: src.title, date: src.date, date_kind: 'publication', publication: src.reference,
  })).filter((made) => made.ok).map((made) => made.text.trim()).join('\n\n')}\n`;
}

// ------------------------------------------------------------------ the page

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail(`There is nothing called “${ctx.arg}” on this page.`);
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getSupernova(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const narrow = window.matchMedia('(max-width: 600px)');
  let given = inputs(data, ctx.supernova || {});
  let result = run(data, given);
  let now = null;        // the playback time in s; null: not playing, every event shown
  let frame = 0;
  let timer = 0;
  let urlTimer = 0;
  let audio = null;
  let heard = new Set();
  let marks = [];        // { t, key, detector, e, dot, flash }
  let clocks = [];       // the playback cursor of each strip
  let destroyed = false;
  const said = (v) => JSON.stringify(v ? inputs(data, v) : inputs(data, {}));
  let address = said(ctx.supernova);

  host.setTitle('The 1987 supernova, neutrino by neutrino');
  host.setSubtitle(h('span', { class: 'sn-madeup', id: 'sn-madeup' },
    'Times and energies are published. Where a flash sits in a tank is made up.'));

  const fact = (key) => data.facts[key];
  const lead = leadSeconds(data);

  // ---------------------------------------------------------------- controls
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn sn-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };
  const slider = (id, label, min, max, step, key) => {
    const input = h('input', { type: 'range', id, min, max, step });
    const out = h('span', { class: 'sn-num', id: `${id}-text` });
    input.addEventListener('input', () => set({ [key]: input.value }));
    return { input, out, el: h('div', { class: 'sn-control' }, [h('label', { for: id }, label), input, out]) };
  };
  const mass = slider('sn-mass', 'Neutrino mass', 0, MASS_MAX, 0.1, 'mass');
  const distance = slider('sn-distance', 'Distance to the star', DISTANCE_MIN, DISTANCE_MAX, 1, 'distance');
  const shift = slider('sn-shift', 'Move Kamiokande’s clock', -SHIFT_MAX, SHIFT_MAX, 1, 'shift');
  const which = h('select', { id: 'sn-set' }, SETS.map((o) => h('option', { value: o.id }, o.label)));
  which.addEventListener('change', () => set({ set: which.value }));

  const massButtons = h('div', { class: 'sn-row' }, [
    h('span', {}, 'Try a mass:'),
    button('sn-m0', 'none', () => set({ mass: 0 }, true)),
    button('sn-mlimit', `${fact('mass_limit').value} eV, a limit from the 1987 data`, () => set({ mass: fact('mass_limit').value }, true)),
    button('sn-m20', '20 eV', () => set({ mass: 20 }, true)),
  ]);

  const play = button('sn-play', 'Play at true speed', () => (now !== null && (frame || timer) ? pause() : start()));
  const stepButton = button('sn-step', 'Next event', () => step());
  const all = button('sn-all', 'Show all', () => { pause(); now = null; scrub.value = scrub.max; draw(); host.announce('All events shown.'); });
  const clock = h('output', { class: 'sn-num sn-clock', id: 'sn-clock' });
  const scrub = h('input', { type: 'range', id: 'sn-time', step: '0.001', 'aria-label': 'Playback time, seconds after the first events' });
  scrub.addEventListener('input', () => { pause(); now = Number(scrub.value); heard = seen(); draw(); });

  const sound = h('input', { type: 'checkbox', id: 'sn-sound' });
  sound.checked = false;
  sound.addEventListener('change', () => {
    // The audio context is made by this tap and no earlier.
    const Context = window.AudioContext || window.webkitAudioContext;
    if (sound.checked && !audio && Context) audio = new Context();
    if (sound.checked) audio?.resume?.();
  });
  const buzz = h('input', { type: 'checkbox', id: 'sn-buzz' });
  buzz.checked = false;

  // ---------------------------------------------------------------- figures
  const readout = h('dl', { class: 'sn-readout', id: 'sn-readout' });
  const verdict = h('p', { class: 'sn-verdict', id: 'sn-verdict' });
  const strips = h('div', { class: 'sn-strips', id: 'sn-strips' });
  const globeBox = h('figure', { class: 'sn-globe' });
  const tableWords = h('p', { id: 'sn-events-words' });
  const tableBox = h('div', { class: 'sn-table', tabindex: '0', role: 'region', 'aria-label': 'Table of every event' });
  const copyBox = h('div', { class: 'sn-copy' });
  let coast = null;

  function key() {
    return h('p', { class: 'sn-key', id: 'sn-key' }, [
      h('span', {}, `Each strip starts at its own first event, because Kamiokande’s clock was only good to ${fact('kamioka_clock').display}.`), ' ',
      h('span', {}, 'Dot: when the neutrino reached the Earth.'), ' ',
      h('span', {}, 'Open diamond (with a mass above zero): when it would have had to leave, counted on the same clock.'), ' ',
      h('span', {}, 'Height: the energy of the positron it made. Bar: its error.'),
    ]);
  }

  function drawStrips() {
    const width = narrow.matches ? 320 : 960;
    const height = narrow.matches ? 200 : 180;
    const L = 40; const R = 12; const T = 18; const B = 44;
    let [lo, hi] = result.domain;
    const pad = (hi - lo) * 0.03;
    lo -= pad; hi += pad;
    const top = 10 * Math.ceil(Math.max(...result.events.map((e) => e.e_mev + e.de_mev)) / 10);
    const x = (t) => L + (t - lo) / (hi - lo) * (width - L - R);
    const y = (e) => T + (1 - e / top) * (height - T - B);
    const tick = niceStep(hi - lo, narrow.matches ? 5 : 10);
    marks = [];
    clocks = [];
    strips.replaceChildren(key(), ...result.rows.map((row) => {
      const d = row.detector;
      const title = `${d.short}: ${row.count} events in ${s2(row.span)} at Earth`;
      const svg = s('svg', {
        class: 'sn-svg', viewBox: `0 0 ${width} ${height}`, role: 'img',
        'aria-label': `${title}. They left the star over ${s2(row.sourceSpan)} for a mass of ${result.inputs.mass} eV. The table below lists each event.`,
      });
      for (let e = 0; e <= top; e += top > 30 ? 20 : 10) {
        svg.append(s('line', { class: 'sn-grid', x1: L, x2: width - R, y1: y(e), y2: y(e) }),
          s('text', { x: L - 5, y: y(e) + 4, 'text-anchor': 'end' }, String(e)));
      }
      for (let t = Math.ceil(lo / tick) * tick; t <= hi; t += tick) {
        svg.append(s('line', { class: 'sn-grid', x1: x(t), x2: x(t), y1: height - B, y2: height - B + 4 }),
          s('text', { x: x(t), y: height - B + 18, 'text-anchor': 'middle' }, String(Number(t.toFixed(1)))));
      }
      svg.append(s('text', { x: width - R, y: height - 5, 'text-anchor': 'end' }, d.id === 'kamiokande' && result.inputs.shift ? `seconds, clock moved by ${result.inputs.shift} s` : 'seconds after the first event'),
        s('text', { x: 2, y: T - 4 }, 'MeV'),
        s('line', { class: 'sn-zero', x1: x(0), x2: x(0), y1: T, y2: height - B }));
      const tank = s('svg', { class: 'sn-tank', viewBox: '-1.15 -1.15 2.3 2.3', 'aria-hidden': 'true' },
        s('circle', { class: 'sn-water', cx: 0, cy: 0, r: 1 }));
      for (const e of row.events) {
        const g = s('g', { class: `sn-event sn-${d.id}${e.background ? ' sn-background' : ''}`, 'data-event': `${d.id}-${e.n}` });
        g.append(s('line', { class: 'sn-bar', x1: x(e.t), x2: x(e.t), y1: y(e.e_mev + e.de_mev), y2: y(Math.max(0, e.e_mev - e.de_mev)) }));
        if (result.inputs.mass > 0) {
          const ex = x(e.emitted); const ey = y(e.e_mev);
          g.append(s('line', { class: 'sn-back', x1: x(e.t), x2: ex, y1: ey, y2: ey }),
            s('path', { class: 'sn-left', d: `M${ex} ${ey - 5}l5 5l-5 5l-5 -5z`, 'data-emitted': e.emitted.toFixed(3) }));
        }
        const dot = s('circle', { class: 'sn-dot', cx: x(e.t), cy: y(e.e_mev), r: 5 }, s('title', {},
          `Event ${e.n}: ${e.e_mev} ± ${e.de_mev} MeV at ${tidy(e.t)} s${e.background ? '; counted as background by others' : ''}`));
        g.append(dot);
        svg.append(g);
        const at = madeUpSpot(d.id, e.n);
        const flash = s('circle', { class: 'sn-flash', cx: at.x, cy: at.y, r: 0.05 + Math.sqrt(e.e_mev) * 0.02 });
        tank.append(flash);
        marks.push({ t: e.t, key: `${d.id}-${e.n}`, e: e.e_mev, group: g, flash });
      }
      const cursor = s('line', { class: 'sn-cursor', x1: 0, x2: 0, y1: T, y2: height - B });
      svg.append(cursor);
      clocks.push({ cursor, x });
      return h('section', { class: 'sn-strip', 'data-detector': d.id }, [
        h('h3', {}, title),
        h('div', { class: 'sn-strip-body' }, [
          h('figure', { class: 'sn-tankbox' }, [tank, h('figcaption', {}, 'Made-up positions')]),
          svg,
        ]),
      ]);
    }));
  }

  function drawReadout() {
    const slow = result.slowest;
    const rows = [
      ['Neutrino mass', `${result.inputs.mass} eV`],
      ['Events', result.rows.map((r) => `${r.count} at ${r.detector.short}`).join(', ')],
      ['Spread at Earth', result.rows.map((r) => `${r.detector.short} ${s2(r.span)}`).join(', ')],
      ['Spread leaving the star', result.rows.map((r) => `${r.detector.short} ${s2(r.sourceSpan)}`).join(', ')],
      ['Longest delay behind light', result.inputs.mass === 0 ? 'none: no mass, no delay' : `${s2(slow.delay)} (${slow.detector === 'imb' ? 'IMB' : slow.detector === 'baksan' ? 'Baksan' : 'Kamiokande'} event ${slow.n}, ${slow.e_mev} MeV)`],
      ['Light travel time', `${Math.round(result.inputs.distance * LY_PER_KPC / 1000)},000 years (ESA/Hubble rounds the distance to ${fact('esa_distance').display})`],
      ['Neutrinos ahead of the first photograph', hoursText(lead)],
    ];
    readout.replaceChildren(...rows.flatMap(([k, v], i) => [h('dt', {}, k), h('dd', { id: `sn-out-${i}` }, v)]));
    const m = result.inputs.mass;
    verdict.textContent = m === 0
      ? 'With no mass every neutrino keeps the speed of light, so they left the star as far apart as they arrived.'
      : m <= fact('mass_limit').value
        ? `At ${m} eV the slowest of these fell ${s2(slow.delay)} behind light. The 1987 data alone do not exclude it: Loredo and Lamb’s fit allows up to ${fact('mass_limit').value} eV. A laboratory measurement (KATRIN) now says ${fact('katrin_limit').display}.`
        : `At ${m} eV the slowest of these fell ${s2(slow.delay)} behind light, the fastest only ${s2(Math.min(...result.events.map((e) => e.delay)))}. That is above the ${fact('mass_limit').value} eV that Loredo and Lamb’s preferred fit of the 1987 data allows (95% probability), and far above KATRIN’s laboratory limit of ${fact('katrin_limit').value} eV (90% CL).`;
  }

  function drawTable() {
    const columns = ['Detector', 'Event', 'Arrived (s)', 'Positron energy (MeV)', 'Delay (s)', 'Left the star (s)', 'Note'];
    // Beside the table, not a caption in it: a phone scrolls the table sideways and would cut the words.
    tableWords.textContent = `Every event shown, for a mass of ${result.inputs.mass} eV at ${result.inputs.distance} kpc. Times count from each detector’s first event${result.inputs.shift ? `, with Kamiokande’s clock moved by ${result.inputs.shift} s` : ''}.`;
    tableBox.replaceChildren(h('table', { class: 'data-table', id: 'sn-events', 'aria-labelledby': 'sn-events-words' }, [
      h('thead', {}, h('tr', {}, columns.map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, result.rows.flatMap((r) => r.events.map((e) => h('tr', {}, [
        h('th', { scope: 'row' }, r.detector.short), h('td', {}, String(e.n)), h('td', {}, tidy(e.t)),
        h('td', {}, r.detector.energies.quote.split(' ')[e.n - 1].replace('±', ' ± ')), h('td', {}, tidy(e.delay)), h('td', {}, tidy(e.emitted)),
        h('td', {}, e.background ? 'Background, say others' : ''),
      ])))),
    ]));
  }

  function drawGlobe() {
    const view = subSourcePoint(data);
    const svg = s('svg', {
      class: 'sn-svg', id: 'sn-globe', viewBox: '-1.08 -1.08 2.16 2.16', role: 'img',
      'aria-label': 'The Earth seen from the direction of the supernova. All the detectors are on the far side: the neutrinos crossed the Earth to reach them.',
    }, s('circle', { class: 'sn-sea', cx: 0, cy: 0, r: 1 }));
    for (const feature of coast?.features || []) {
      const g = feature.geometry;
      for (const line of g.type === 'MultiLineString' ? g.coordinates : [g.coordinates]) {
        const paths = { near: '', far: '' };
        let was = null;
        for (const [lon, lat] of line) {
          const p = project(view, lat, lon);
          const side = p.front ? 'near' : 'far';
          paths[side] += `${side === was ? 'L' : 'M'}${p.x.toFixed(3)} ${(-p.y).toFixed(3)}`;
          was = side;
        }
        if (paths.far) svg.append(s('path', { class: 'sn-far', d: paths.far }));
        if (paths.near) svg.append(s('path', { class: 'sn-near', d: paths.near }));
      }
    }
    for (const r of result.rows) {
      const p = project(view, r.detector.place.lat, r.detector.place.lon);
      svg.append(s('circle', { class: `sn-site sn-${r.detector.id}${p.front ? '' : ' sn-behind'}`, cx: p.x, cy: -p.y, r: 0.035 }),
        s('text', { class: 'sn-label', x: p.x + (p.x > 0.3 ? -0.05 : 0.05), y: -p.y - 0.045, 'text-anchor': p.x > 0.3 ? 'end' : 'start' }, r.detector.short));
    }
    globeBox.replaceChildren(svg, h('figcaption', {}, [
      h('p', {}, 'The Earth seen from the supernova, which lies far to the south. Hollow marks are on the far side: every one of these neutrinos came up through the ground.'),
      h('ul', { id: 'sn-sky' }, result.rows.map((r) => {
        const sky = skyAt(data, r.detector.place);
        return h('li', {}, `${r.detector.short}: the supernova was ${Math.abs(sky.altitude).toFixed(0)}° below the horizon, behind ${(Math.round(sky.throughKm / 100) * 100).toLocaleString('en-US')} km of Earth.`);
      })),
    ]));
  }

  // ---------------------------------------------------------------- playback
  const seen = () => new Set(marks.filter((m) => now === null || m.t <= now).map((m) => m.key));

  function beep(mark) {
    if (sound.checked && audio) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = 220 + mark.e * 18;
      gain.gain.setValueAtTime(0.15, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.18);
      osc.connect(gain).connect(audio.destination);
      osc.start();
      osc.stop(audio.currentTime + 0.2);
    }
    if (buzz.checked) navigator.vibrate?.(40);
  }

  /** Light what has arrived by `now`; no drawing is rebuilt. */
  function draw() {
    for (const m of marks) {
      const arrived = now === null || m.t <= now + 1e-9;
      m.group.classList.toggle('sn-waiting', !arrived);
      m.flash.classList.toggle('sn-lit', arrived);
      m.flash.classList.toggle('sn-fresh', arrived && now !== null && now - m.t < FLASH_S);
      if (arrived && now !== null && !heard.has(m.key)) beep(m);
      if (arrived) heard.add(m.key);
    }
    for (const c of clocks) {
      c.cursor.classList.toggle('sn-on', now !== null);
      if (now !== null) { c.cursor.setAttribute('x1', c.x(now)); c.cursor.setAttribute('x2', c.x(now)); }
    }
    const count = marks.filter((m) => now === null || m.t <= now + 1e-9).length;
    if (now !== null) scrub.value = String(now);
    clock.textContent = now === null ? `All ${count} events shown` : `t = ${now.toFixed(2)} s: ${count} of ${marks.length} events`;
    scrub.setAttribute('aria-valuetext', clock.textContent);
    play.textContent = frame || timer ? 'Pause' : 'Play at true speed';
  }

  const first = () => Math.min(...result.events.map((e) => e.t));
  const last = () => Math.max(...result.events.map((e) => e.t));
  const times = () => [...new Set(result.events.map((e) => e.t))].sort((a, b) => a - b);

  function pause() {
    if (frame) window.cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    frame = 0;
    timer = 0;
    draw();
  }

  function start() {
    const from = now === null || now >= last() ? first() - 0.5 : now;
    if (now === null || now >= last()) heard = new Set();
    pause();
    now = from;
    const began = performance.now();
    if (motion.matches) {
      // No sweep: the picture changes only when an event arrives, at the same true times.
      const jump = () => {
        const next = times().find((t) => t > now + 1e-9);
        if (next === undefined) { timer = 0; draw(); host.announce('Playback finished.'); return; }
        timer = window.setTimeout(() => { now = next; jump(); }, Math.max(0, (next - from) * 1000 - (performance.now() - began)));
        draw();
      };
      jump();
      return;
    }
    const tick = () => {
      now = from + (performance.now() - began) / 1000;
      if (now >= last() + 0.5) { now = last(); frame = 0; draw(); host.announce('Playback finished.'); return; }
      frame = window.requestAnimationFrame(tick);
      draw();
    };
    frame = window.requestAnimationFrame(tick);
    draw();
  }

  function step() {
    const fromStart = now === null || now >= last();
    pause();
    if (fromStart) heard = new Set();
    const next = times().find((t) => fromStart || t > now + 1e-9);
    now = next;
    draw();
    const here = result.events.filter((e) => e.t === next);
    host.announce(`t = ${next.toFixed(3)} s: ${here.map((e) => `${e.detector} event ${e.n}, ${e.e_mev} MeV`).join('; ')}.`);
  }

  // ---------------------------------------------------------------- state
  function sync() {
    const g = result.inputs;
    mass.input.value = String(g.mass);
    mass.out.textContent = `${g.mass.toFixed(1)} eV`;
    distance.input.value = String(g.distance);
    distance.out.textContent = `${g.distance} kpc`;
    shift.input.value = String(g.shift);
    shift.out.textContent = `${g.shift > 0 ? '+' : ''}${g.shift} s`;
    for (const c of [mass, distance, shift]) c.input.setAttribute('aria-valuetext', c.out.textContent);
    which.value = g.set;
  }

  function redraw() {
    pause();
    now = null;
    result = run(data, given);
    sync();
    scrub.min = String(first() - 0.5);
    scrub.max = String(last());
    scrub.value = scrub.max;
    drawStrips();
    drawReadout();
    drawTable();
    drawGlobe();
    draw();
    host.exportChanged();
  }

  function remember() {
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => {
      if (destroyed) return;
      const d = defaults(data);
      const changed = Object.fromEntries(Object.entries(given).filter(([k, v]) => v !== d[k]));
      const supernova = Object.keys(changed).length ? changed : null;
      address = said(supernova);
      state.patchQuietly({ supernova });
    }, 250);
  }

  function set(patch, speak = false) {
    given = inputs(data, { ...given, ...patch });
    redraw();
    remember();
    if (speak) host.announce(`${given.mass} eV: longest delay ${s2(result.slowest.delay)}.`);
  }

  // ---------------------------------------------------------------- taking it away
  const where = () => ({ link: window.location.href, accessed: accessDate() });
  const name = (extension) => fileName(['supernova-1987a'], extension);
  const actions = h('div', { class: 'sn-row' }, [
    button('sn-csv', 'Download the numbers (CSV)', () => downloadFile(name('csv'), csvText(data, result, sources, where()), 'text/csv')),
    button('sn-cite', 'Copy citation', async () => {
      const text = citationText(data, result, sources, where());
      copyBox.replaceChildren();
      try {
        await navigator.clipboard.writeText(text);
        host.announce('Citation copied.');
        copyBox.append(h('p', {}, 'Citation copied.'));
      } catch (error) {
        const area = h('textarea', { readonly: true, rows: 6, 'aria-label': 'Citation' }, text);
        copyBox.append(h('p', {}, 'Copying was not allowed here. The citation is selected below.'), area);
        area.focus();
        area.select();
      }
    }),
    button('sn-bib', 'Download BibTeX', () => downloadFile(name('bib'), bibtexText(data, result, sources), 'application/x-bibtex')),
  ]);

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : null;
  };
  const intro = h('p', { class: 'sn-intro', id: 'sn-intro' },
    `On 23 February 1987 at 7:35:35 UT (${fact('kamioka_clock').display}) a few tanks of water and oil, built to look for other things, caught neutrinos from a star exploding in the Large Magellanic Cloud, `
    + `${hoursText(lead)} before the first photograph that shows it. Play them back, then give the neutrino a mass and see when each would have had to leave.`);

  const omitted = h('section', { class: 'sn-omitted' }, [
    h('h2', {}, 'What this leaves out'),
    h('ul', {}, [
      h('li', {}, 'One subtraction is not a measurement. The mass limit comes from fitting models of how a star emits neutrinos to all the energies and times, with their errors.'),
      h('li', {}, `The limit depends on the model: Loredo and Lamb find ${fact('mass_limit').value} eV with the model they prefer and ${fact('mass_limit_simple').value} eV with a simpler one.`),
      h('li', {}, 'The energy errors (the bars) are large, and are not carried into the delays.'),
      h('li', {}, 'Every event is treated as an electron antineutrino hitting a proton, and the neutron’s recoil is ignored.'),
      h('li', {}, `The clocks of the detectors do not agree well enough to order events between them: Kamiokande’s was good to ${fact('kamioka_clock').display}, and Baksan’s had an error that leaves its times ${data.detectors.find((d) => d.id === 'baksan').clock_note.quote}. Each strip starts at its own first event.`),
      h('li', {}, 'The five events others call background are probably noise; they are hidden unless you ask for them.'),
      h('li', {}, ['Five events that the LSD detector under Mont Blanc saw hours earlier are not shown: they are usually left aside (', link('src:snv-vissani-2015', 'Vissani, arXiv:1409.4710'), ').']),
      h('li', {}, 'The tanks are drawn as circles and every flash is placed at random. Where in the water each neutrino struck is not used.'),
    ]),
  ]);

  const root = h('div', { class: 'sn-page' }, [
    intro,
    h('div', { class: 'sn-controls', id: 'sn-controls' }, [
      mass.el, distance.el,
      h('div', { class: 'sn-control' }, [h('label', { for: 'sn-set' }, 'Events counted'), which]),
      shift.el,
    ]),
    massButtons,
    h('div', { class: 'sn-row sn-player' }, [play, stepButton, all, clock,
      scrub,
      h('label', { class: 'sn-check' }, [sound, h('span', {}, 'Sound')]),
      'vibrate' in navigator ? h('label', { class: 'sn-check' }, [buzz, h('span', {}, 'Vibrate')]) : null,
    ]),
    strips, readout, verdict, globeBox, actions, copyBox,
    h('h2', {}, 'Every event'), tableWords, tableBox, omitted,
  ]);
  host.body.append(root);

  host.method.append(
    h('p', {}, 'A neutrino of mass m and energy E is slower than light, and over a distance D it loses Δt = (D / 2c)(mc² / E)²: the longer the trip and the lower the energy, the later it comes.'),
    h('p', {}, `In numbers, Δt = ${fact('dt_coefficient').value} s × (m / eV)² × (E / MeV)⁻² × (D / ${fact('reference_distance').value} kpc), with E the positron’s energy plus ${fact('neutron_proton').value} MeV (Loredo and Lamb, equations 4.10 and 4.13). It holds while the mass is far smaller than the energy: here at most tens of eV against millions, at every setting of the controls. “Left the star” is the arrival time minus this delay.`),
    h('p', {}, 'The place with the supernova overhead follows from its position (1950 coordinates, not precessed to 1987, a difference of under a degree) and Greenwich sidereal time.'),
    h('p', {}, 'Published values used:'),
    h('ul', {}, published(data, run(data, { set: 'all' })).map(([what, node, who]) => h('li', {}, [
      `${who ? `${who}, ` : ''}${what.replace(/_/g, ' ')}: `, h('q', {}, node.quote), ` (${node.locator}) `, link(node.sources[0], 'source'),
      node.note ? ` ${node.note}` : null,
    ]))),
  );

  host.setExporter(() => ({
    figures: [...strips.querySelectorAll('.sn-svg')],
    notes: [
      `Neutrino mass ${result.inputs.mass} eV, distance ${result.inputs.distance} kpc.`,
      result.rows.map((r) => `${r.detector.short}: ${r.count} events in ${s2(r.span)}`).join('; '),
      'Times and energies: arXiv:1409.4710, Table 1. Delays: arXiv:astro-ph/0107260, equation 4.10.',
    ],
  }));

  const onMotion = () => pause();
  const onNarrow = () => redraw();
  motion.addEventListener('change', onMotion);
  narrow.addEventListener('change', onNarrow);
  redraw();
  fetch(COAST_URL).then((r) => (r.ok ? r.json() : null)).then((json) => {
    if (!destroyed && json) { coast = json; drawGlobe(); }
  }).catch(() => {});

  return {
    update(next) {
      const want = said(next.supernova);
      if (want === address) return; // only the year moved
      address = want;
      given = inputs(data, next.supernova || {});
      redraw();
    },
    destroy() {
      destroyed = true;
      if (frame) window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.clearTimeout(urlTimer);
      motion.removeEventListener('change', onMotion);
      narrow.removeEventListener('change', onNarrow);
      audio?.close?.();
    },
  };
}
