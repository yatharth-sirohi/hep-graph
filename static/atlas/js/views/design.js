// design.js — /atlas/view/design: "Design a detector" (BUILD_PLAN correction 14). The reader
// picks layers and their order from the inside out, sends particles, and reads what the
// detector can tell. The rules are design-model.js (on particle-model.js); this file is the
// page: the controls, an end-on SVG drawing and the words.
// The address holds the design: `dl` layers from the inside out, `dp` particle, `dg` goal.

import * as state from '../state.js';
import { evidenceDetails, h } from '../model3d/layer-list.js';
import { roleColour, stageColours } from '../model3d/palette.js';
import { STOP_CLAIMS } from '../model3d/particle-model.js';
import { ensureStyles } from './model.js';
import {
  ALL, DEFAULT_DESIGN, GOALS, KINDS, LAYERS, NAMES, SYMBOLS, cleanDesign, compareReal, crossing, goal, judge,
  layer, leftOut, list, meets, orderFrom, rings, sameDesign, way,
} from './design-model.js';

const CSS_HREF = '/atlas/design.css';
const LEAD = 'Choose the layers, put them in order from the inside out, send particles through, and see what the detector can tell.';
const SIMPLIFIED = 'A rule-of-thumb drawing, not a design study: a layer either stops a kind of particle or it does not, and the rings are not to scale.';
const STATUS = {
  named: 'Seen and named', confused: 'Seen, not told apart', missing: 'Noticed as missing', unseen: 'Unseen',
};
const REAL = [['cms', 'CMS'], ['atlas', 'ATLAS']];
const LEAVES_OUT = [
  'There are no energies and no thicknesses: a layer either stops a kind of particle or it does not.',
  'Real calorimeters leak. Some hadrons reach the muon chambers, many start their shower in the electromagnetic calorimeter, and a muon leaves a little energy in both calorimeters.',
  'Real muons can stop: a muon of low energy never gets through the calorimeters.',
  'The tracker and the coil stop nothing here. In a real detector they are material, and electrons and photons can start to shower in them.',
  'A hadron calorimeter is taken to stop electrons and photons too: in dense material they shower quickly.',
  'There are only six kinds here, and “named” means told from the other five. A charged hadron could be a pion, a kaon or a proton. Particles that decay, and jets of many particles, are not shown.',
  'It sends one particle of each kind, far apart. A real collision makes hundreds at once.',
  'Real detectors use more than which layers were reached: the shape of a shower, and its energy compared with the track’s momentum.',
  'Here a track that gets through a hadron calorimeter is enough to name a muon. Real experiments want muon chambers to confirm it.',
  'Noticing a neutrino needs a detector closed all round, with end caps, and good measurements of energy. At a proton collider such as the LHC, only the momentum across the beam can be checked.',
  'The field is only inside the coil. The return field outside it, and ATLAS’s toroid magnets, are not drawn. In the real CMS and ATLAS they bend muons a second time, so the muon chambers measure momentum too.',
  'No cost and no size: what fits, and what it would take to build, are not considered.',
];

let styles = null;
function ownStyles() {
  styles ??= new Promise((resolve) => {
    const link = h('link', { rel: 'stylesheet', href: CSS_HREF });
    link.onload = () => resolve();
    link.onerror = () => { link.remove(); styles = null; resolve(); };
    document.head.append(link);
  });
  return styles;
}

const themeNow = () => (document.documentElement.getAttribute('data-theme') === 'projector' ? 'projector' : 'standard');
const cap = (words) => words[0].toUpperCase() + words.slice(1);

/** The state an address names: the defaults for whatever it does not say or says wrongly. */
function read(view) {
  const layers = view?.layers == null ? [...DEFAULT_DESIGN]
    : cleanDesign(String(view.layers).split('.'));
  return {
    layers,
    particle: KINDS.includes(view?.particle) ? view.particle : ALL,
    goal: goal(view?.goal) ? view.goal : null,
  };
}

function write({ layers, particle, goal: aim }) {
  const out = {
    layers: sameDesign(layers, DEFAULT_DESIGN) ? null : layers.join('.') || 'none',
    particle: particle === ALL ? null : particle,
    goal: aim,
  };
  return out.layers === null && out.particle === null && out.goal === null ? null : out;
}

// ------------------------------------------------------------------ the drawing

const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, children = []) {
  const el = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) if (value !== null && value !== undefined) el.setAttribute(key, String(value));
  el.append(...[].concat(children).filter((c) => c !== null && c !== undefined));
  return el;
}
const fix = (n) => Math.round(n * 1000) / 1000;
const xy = ([x, y]) => `${fix(x)},${fix(-y)}`;

/** The end-on picture: the rings, the path of each particle sent, and what was recorded. */
function picture(design, kinds, verdicts, theme) {
  const colours = stageColours(theme);
  const drawn = rings(design);
  const ways = kinds.map((k) => way(design, k));
  const half = Math.max(3, drawn.at(-1)?.r1 ?? 0) * 1.05 + 0.4;
  const stroke = half * 0.009;
  const text = half * 0.07;
  const words = (x, y, value, size = text) => s('text', {
    x: fix(x), y: fix(-y), 'font-size': fix(size), 'font-family': 'system-ui, sans-serif', 'font-weight': 700,
    'text-anchor': 'middle', 'dominant-baseline': 'central', fill: colours.text,
    stroke: colours.background, 'stroke-width': fix(size * 0.3), 'paint-order': 'stroke',
  }, value);

  const ringMarks = drawn.map(({ id, r0, r1 }, i) => {
    const colour = roleColour(layer(id).role, theme);
    const a = (60 * Math.PI) / 180;
    const mid = (r0 + r1) / 2;
    return s('g', { class: 'dd-ring', 'data-layer': id }, [
      s('circle', { r: fix(mid), fill: 'none', stroke: colour, 'stroke-width': fix(r1 - r0), 'stroke-opacity': 0.3 }),
      ...[r0, r1].map((r) => s('circle', { r: fix(r), fill: 'none', stroke: colour, 'stroke-width': fix(stroke * 0.5) })),
      words(mid * Math.cos(a), mid * Math.sin(a), String(i + 1)),
    ]);
  });

  const paths = ways.map((w) => {
    const rec = verdicts[w.kind].record;
    const seen = rec.marks.length > 0;
    const line = (points, width, extra = {}) => s('polyline', {
      points: points.map(xy).join(' '), fill: 'none', stroke: colours.text, 'stroke-width': fix(width), ...extra,
    });
    // Dots where the tracker records the path.
    const ring = drawn.find((r) => r.id === 'tracker');
    const hits = rec.marks.includes('tracker') ? [0.2, 0.5, 0.8].map((f) => {
      return crossing(w.points, ring.r0 + f * (ring.r1 - ring.r0));
    }).filter(Boolean) : [];
    const end = w.points.at(-1);
    const far = Math.max(Math.hypot(...end), ...w.shower.map(([, p]) => Math.hypot(...p))) + text * 0.8;
    const grow = far / Math.hypot(...end);
    return s('g', { class: 'dd-way', 'data-kind': w.kind, 'data-seen': seen ? '1' : '0', opacity: seen ? 1 : 0.6 }, [
      line(w.points, stroke, { class: 'dd-path', 'stroke-dasharray': w.dashed ? `${fix(stroke * 4)} ${fix(stroke * 3)}` : null }),
      ...w.shower.map((points) => line(points, stroke * 0.6, { class: 'dd-shower' })),
      ...hits.map(([x, y]) => s('circle', { class: 'dd-hit', cx: fix(x), cy: fix(-y), r: fix(stroke * 1.6), fill: colours.text })),
      ...w.marks.map(([x, y]) => s('rect', {
        class: 'dd-mark', x: fix(x - stroke * 2), y: fix(-y - stroke * 2), width: fix(stroke * 4), height: fix(stroke * 4), fill: colours.text,
      })),
      words(end[0] * grow, end[1] * grow, SYMBOLS[w.kind], text * 1.15),
    ]);
  });

  const order = design.length
    ? `From the inside out: ${design.map((id, i) => `${i + 1}, ${layer(id).name.toLowerCase()}`).join('; ')}.`
    : 'No layers: every particle flies out unrecorded.';
  return s('svg', {
    xmlns: NS, viewBox: `${fix(-half)} ${fix(-half)} ${fix(2 * half)} ${fix(2 * half)}`,
    role: 'img', 'aria-labelledby': 'dd-svg-title dd-svg-desc',
  }, [
    s('title', { id: 'dd-svg-title' }, 'Your detector seen end-on, along the beam'),
    s('desc', { id: 'dd-svg-desc' }, `${order} ${kinds.map((k) => verdicts[k].sentence).join(' ')}`),
    s('rect', { x: fix(-half), y: fix(-half), width: fix(2 * half), height: fix(2 * half), fill: colours.background }),
    ...ringMarks,
    s('circle', { r: fix(stroke * 2), fill: colours.text }),
    ...paths,
  ]);
}

// ------------------------------------------------------------------ the page

export async function mount(ctx) {
  const { host, loader } = ctx;
  const loading = h('p', { class: 'loading-note', role: 'status' }, 'Loading…');
  host.body.replaceChildren(loading);
  await Promise.all([ensureStyles(), ownStyles()]);
  loading.remove();

  let now = read(ctx.designView);
  let written = JSON.stringify(write(now));
  let real = null; // {cms: {order, leftOut}, atlas: …}
  let destroyed = false;

  host.setTitle('Design a detector');
  host.setSubtitle('Which particles can it see, and which can it name?');

  const layersList = h('ol', { class: 'dd-layers', id: 'dd-layers' });
  const addRow = h('div', { class: 'dd-add', id: 'dd-add' });
  const presetRow = h('div', { class: 'dd-presets' });
  const compareWords = h('p', { class: 'dd-compare' });
  const presetWords = h('div', { class: 'dd-preset-words' });
  const figure = h('div', { class: 'dd-picture', id: 'dd-picture' });
  const legend = h('p', { class: 'm3-note dd-legend' }, 'Solid line: a charged particle. Dashed line: no electric charge. Dots, squares and short lines: what a layer records. A faint path was not recorded at all. The numbers are your layers.');
  const fieldWords = h('p', { class: 'm3-note dd-field' });
  const results = h('ul', { class: 'dd-results', id: 'dd-results' });
  const verdict = h('p', { class: 'dd-verdict', id: 'dd-verdict' });

  const particleSet = h('fieldset', { class: 'dd-set', id: 'dd-particle' }, [
    h('legend', {}, 'Send'),
    ...[[ALL, 'One of each'], ...KINDS.map((k) => [k, `${cap(NAMES[k])} (${SYMBOLS[k]})`])].map(([value, label]) => (
      h('label', { class: 'dd-choice' }, [h('input', { type: 'radio', name: 'dd-particle', value }), h('span', {}, label)]))),
  ]);
  particleSet.addEventListener('change', (event) => change({ particle: event.target.value }));
  const goalSelect = h('select', { id: 'dd-goal' }, [
    h('option', { value: '' }, 'No goal'), ...GOALS.map((g) => h('option', { value: g.id }, g.title)),
  ]);
  goalSelect.addEventListener('change', () => change({ goal: goalSelect.value || null }));

  const button = (label, attrs, onClick) => {
    const b = h('button', { type: 'button', class: 'text-btn m3-btn', ...attrs }, label);
    b.addEventListener('click', onClick);
    return b;
  };

  function move(id, by) {
    const layers = [...now.layers];
    const at = layers.indexOf(id);
    [layers[at], layers[at + by]] = [layers[at + by], layers[at]];
    change({ layers }, [`[data-layer="${id}"][data-act="${by < 0 ? 'in' : 'out'}"]`, `[data-layer="${id}"][data-act="${by < 0 ? 'out' : 'in'}"]`]);
  }

  function renderBuilder() {
    const last = now.layers.length - 1;
    layersList.replaceChildren(...now.layers.map((id, i) => {
      const what = layer(id);
      return h('li', { 'data-id': id }, [
        h('div', { class: 'dd-layer-words' }, [
          h('span', { class: 'dd-swatch', 'aria-hidden': 'true' }),
          h('strong', {}, `${i + 1}. ${what.name}`), h('span', { class: 'dd-does' }, what.does),
        ]),
        h('div', { class: 'dd-layer-buttons' }, [
          button('Inward', { 'data-layer': id, 'data-act': 'in', 'aria-label': `Move the ${what.name.toLowerCase()} inward`, disabled: i === 0 }, () => move(id, -1)),
          button('Outward', { 'data-layer': id, 'data-act': 'out', 'aria-label': `Move the ${what.name.toLowerCase()} outward`, disabled: i === last }, () => move(id, 1)),
          button('Remove', { 'data-layer': id, 'data-act': 'remove', 'aria-label': `Remove the ${what.name.toLowerCase()}` },
            () => change({ layers: now.layers.filter((l) => l !== id) }, [`[data-layer="${id}"][data-act="add"]`])),
        ]),
      ]);
    }));
    layersList.querySelectorAll('li').forEach((li) => {
      li.querySelector('.dd-swatch').style.background = roleColour(layer(li.dataset.id).role, themeNow());
    });
    if (!now.layers.length) layersList.replaceChildren(h('li', { class: 'dd-none' }, 'No layers yet.'));
    const missing = LAYERS.filter((l) => !now.layers.includes(l.id));
    addRow.replaceChildren(...(missing.length ? [h('span', { class: 'dd-add-word' }, 'Add outside:'), ...missing.map((l) => (
      button(`+ ${l.name}`, { 'data-layer': l.id, 'data-act': 'add', 'aria-label': `Add the ${l.name.toLowerCase()} outside the others` },
        () => change({ layers: [...now.layers, l.id] }, [`[data-layer="${l.id}"][data-act="remove"]`]))))] : []));
  }

  function renderPresets() {
    presetRow.replaceChildren(...REAL.map(([slug, name]) => button(`Start from ${name}`, {
      'data-preset': slug, disabled: !real?.[slug], 'aria-pressed': String(Boolean(real?.[slug]) && sameDesign(now.layers, real[slug].order)),
    }, () => change({ layers: [...real[slug].order] }))));
    if (!real) return;
    compareWords.textContent = compareReal(real.cms.order, real.atlas.order);
    presetWords.replaceChildren(...[
      ...REAL.filter(([slug]) => real[slug]).map(([slug, name]) => h('p', { class: 'm3-note', 'data-real': slug }, [
        `${name}, from the inside out: ${list(real[slug].order.map((id) => layer(id).name.toLowerCase()))}.`,
        real[slug].leftOut.length ? ` The real detector also has ${list(real[slug].leftOut)}, not drawn here.` : '',
        sameDesign(now.layers, real[slug].order) ? ` Your design now has this order.` : '',
        ' ', h('a', { href: `/atlas/view/model/${slug}` }, `See the ${name} model`),
      ])),
    ].filter(Boolean));
  }

  const shown = () => (now.particle === ALL ? KINDS : [now.particle]);

  function renderOutcome() {
    const verdicts = judge(now.layers);
    figure.replaceChildren(picture(now.layers, shown(), verdicts, themeNow()));
    results.replaceChildren(...shown().map((kind) => {
      const v = verdicts[kind];
      return h('li', { 'data-kind': kind, 'data-status': v.status }, [
        h('span', { class: 'dd-status' }, STATUS[v.status]),
        h('span', { class: 'dd-sentence' }, v.sentence),
      ]);
    }));
    const tracker = now.layers.indexOf('tracker');
    const coil = now.layers.indexOf('coil');
    fieldWords.textContent = tracker < 0 ? ''
      : coil > tracker ? 'The tracker is inside the coil, so tracks bend: the bend gives a charged particle’s momentum and the sign of its charge.'
        : 'No magnetic field reaches the tracker, so tracks are straight: neither momentum nor the sign of the charge is measured.';
    const result = meets(now.layers, now.goal);
    verdict.hidden = !result;
    verdict.dataset.met = result ? String(result.met) : '';
    verdict.replaceChildren(...(result ? [h('strong', {}, result.met ? 'Goal met. ' : 'Not yet. '), result.why] : []));
    return { verdicts, result };
  }

  function render() {
    for (const input of particleSet.querySelectorAll('input')) input.checked = input.value === now.particle;
    goalSelect.value = now.goal ?? '';
    renderBuilder();
    renderPresets();
    return renderOutcome();
  }

  function change(patch, focus = []) {
    now = { ...now, ...patch };
    const active = document.activeElement;
    const { verdicts, result } = render();
    for (const selector of focus) {
      const target = root.querySelector(`${selector}:not(:disabled)`);
      if (target) { target.focus(); break; }
    }
    if (active?.dataset?.preset) presetRow.querySelector(`[data-preset="${active.dataset.preset}"]`)?.focus();
    const view = write(now);
    written = JSON.stringify(view);
    const current = state.get();
    if (!destroyed && current.entity?.type === 'view' && /^design\/?$/.test(current.entity.slug)) {
      state.patchQuietly({ designView: view });
    }
    host.exportChanged();
    const named = KINDS.filter((k) => verdicts[k].status === 'named').length;
    const said = now.particle === ALL ? `${named} of six kinds seen and named.` : verdicts[now.particle].sentence;
    host.announce(result ? `${said} ${result.met ? 'Goal met.' : 'Goal not met yet.'} ${result.why}` : said);
  }

  const section = (id, title, children) => h('section', { class: `dd-${id}`, 'aria-labelledby': `dd-${id}-h` }, [
    h('h3', { class: 'm3-heading', id: `dd-${id}-h` }, title), ...children,
  ]);
  const root = h('div', { class: 'dd-root' }, [
    h('p', { class: 'm3-note dd-simplified' }, SIMPLIFIED),
    h('p', { class: 'm3-lead' }, LEAD),
    h('div', { class: 'dd-grid' }, [
      h('div', { class: 'dd-console' }, [
        section('build', 'Your detector, from the inside out', [layersList, addRow]),
        section('start', 'Or start from a real one', [presetRow, compareWords]),
      ]),
      h('div', { class: 'dd-view' }, [
        particleSet,
        h('div', { class: 'dd-goal' }, [h('label', { for: 'dd-goal' }, 'Challenge'), goalSelect]),
        verdict,
        figure, legend, fieldWords,
        section('tell', 'What your detector can tell', [results]),
      ]),
    ]),
    section('real', 'CMS and ATLAS, as modelled in the Atlas', [presetWords,
      h('p', {}, h('a', { href: '/atlas/view/bend' }, 'Bend a track: how well their trackers measure momentum'))]),
    section('leaves', 'What this leaves out', [h('ul', {}, LEAVES_OUT.map((words) => h('li', {}, words)))]),
  ]);
  host.body.append(root);
  const claims = STOP_CLAIMS.map((c) => ({ ...c, label: `What stops where: ${c.label.toLowerCase()}` }));
  host.method.append(
    h('p', {}, 'A kind of particle is named when the set of layers that record it differs from that of each of the other five. A tracker records charged particles, and so do muon chambers; a calorimeter records what it stops. A neutrino is noticed as missing only when electrons, photons and both kinds of hadron are all stopped in a calorimeter and a muon’s momentum is measured by a tracker inside the coil.'),
    h('p', {}, 'Which particle stops in which calorimeter follows the CMS particle-flow paper, as in “Fire a particle”. The orders for CMS and ATLAS are read from the Atlas’s models of them, whose sizes are sourced there.'),
    evidenceDetails(claims, () => loader.getSources()),
  );

  host.setExporter(async () => {
    const holder = h('div', { class: 'export-holder', 'aria-hidden': 'true' });
    const verdicts = judge(now.layers);
    const svg = picture(now.layers, shown(), verdicts, themeNow());
    svg.setAttribute('width', '800');
    svg.setAttribute('height', '800');
    holder.append(svg);
    document.body.append(holder);
    const result = meets(now.layers, now.goal);
    const notes = [
      SIMPLIFIED,
      now.layers.length ? `Layers from the inside out: ${now.layers.map((id, i) => `${i + 1}. ${layer(id).name}`).join(', ')}.` : 'No layers.',
      ...shown().map((k) => verdicts[k].sentence),
      ...(result ? [`Challenge “${goal(now.goal).title}”: ${result.met ? 'met' : 'not met'}. ${result.why}`] : []),
    ];
    try {
      const sources = await loader.getSources();
      const source = sources.byId[STOP_CLAIMS[0].sourceIds[0]];
      notes.push(`Source for what stops where: ${[source.title, source.url].filter(Boolean).join('. ')}`);
    } catch (error) {
      notes.push(`Source: ${STOP_CLAIMS[0].sourceIds[0]}`);
    }
    return { figures: [svg], notes, release: () => holder.remove() };
  });

  render();

  Promise.all(REAL.map(([slug]) => loader.getModel(slug).then((bundle) => [slug, { order: orderFrom(bundle), leftOut: leftOut(bundle) }])))
    .then((rows) => {
      if (destroyed) return;
      real = Object.fromEntries(rows);
      renderPresets();
    })
    .catch((error) => {
      window.console.error(error);
      if (!destroyed) presetWords.replaceChildren(h('p', { role: 'alert' }, 'The CMS and ATLAS models could not be loaded. Reload to try again.'));
    });

  const onTheme = () => { renderBuilder(); renderOutcome(); };
  document.addEventListener('atlas:themechange', onTheme);

  return {
    update(next) {
      const view = read(next.designView);
      if (JSON.stringify(write(view)) === written) return;
      now = view;
      written = JSON.stringify(write(now));
      render();
    },
    destroy() {
      destroyed = true;
      document.removeEventListener('atlas:themechange', onTheme);
    },
  };
}
