// room.js — /atlas/view/room[/<a>,<b>]: two detectors side by side at one scale, on one floor,
// with a person, a bus and a building (models 4.3). The picture is model3d/scene.js with two
// models (fetched here and only here) or, without WebGL2, two flat drawings at one scale.
// The same pair is always said in words: a sentence and a table of sizes. The arithmetic is
// room-layout.js; the chosen part and the cut live in the address (`ml`, `mc`).

import { figureWords, nextFigures } from '../model3d/figure-sizes.js';
import * as state from '../state.js';
import { WORDS, enlargedWords, announceLayer, legendRoles, opensCut } from '../model3d/describe.js';
import { createLayerList, createLayerPanel, h, layerClaims } from '../model3d/layer-list.js';
import { roleColour, stageColours } from '../model3d/palette.js';
import { ensureStyles } from './model.js';
import { TEMPLATE_WORDS } from './models-list.js';
import {
  CHOOSE_WORDS, VIEW_FROM, parsePair, ratioSentence, roomLayout, roomNotes, roomTitle, sentenceStart, shortName,
  sizeRows, sizeSentence, squareWords, subjectName,
} from './room-layout.js';

const LEAD = 'Both are drawn at the same scale. Swap one to compare.';
const NO_WEBGL = 'This browser cannot show the 3D view. Here are two flat drawings at one scale.';
const SIDES = ['Left', 'Right'];
// Seen along VIEW_FROM (room-layout.js, which places the pair for that view), through a long
// lens so that the nearer one hardly looks larger than the farther.
const LENS = 6;

const themeNow = () => (document.documentElement.getAttribute('data-theme') === 'projector' ? 'projector' : 'standard');

function hasWebGL2() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(gl);
  } catch (error) {
    return false;
  }
}

// The select the reader last used: the page is made anew for the new pair, and the keyboard
// goes back to it.
let refocus = null;

/** The two selects ("Left", "Right"), every model in its template's group. */
function createPicker(index, chosen, onChange) {
  const rows = Object.entries(index.models);
  return SIDES.map((side, i) => {
    const select = h('select', { id: `rm-${side.toLowerCase()}` }, [
      chosen[i] ? null : h('option', { value: '' }, 'Choose a detector'),
      ...Object.entries(TEMPLATE_WORDS).map(([template, words]) => {
        const group = rows.filter(([, row]) => row.template === template)
          .sort(([, a], [, b]) => a.name.localeCompare(b.name));
        return group.length ? h('optgroup', { label: words },
          group.map(([slug, row]) => h('option', { value: slug }, row.name))) : null;
      }),
    ]);
    select.value = chosen[i] ?? '';
    select.addEventListener('change', () => onChange(i, select.value));
    return h('label', { for: select.id }, [side, select]);
  });
}

export async function mount(ctx) {
  const { host, loader, arg } = ctx;
  let index;
  try {
    [index] = await Promise.all([loader.getModelIndex(), ensureStyles()]);
  } catch (error) {
    host.fail(`The detectors could not be loaded: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }
  const known = Object.keys(index.models);
  const pair = parsePair(arg, known);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const go = (next, control, view) => {
    refocus = control;
    state.navigate({
      entity: { type: 'view', slug: `room/${next.join(',')}` },
      modelView: { layer: null, hidden: [], cut: view, walk: null },
    });
  };

  if (!pair) {
    // The picker alone: what the address names is kept where it is a real detector.
    const named = String(arg).split(',');
    const chosen = [0, 1].map((i) => (known.includes(named[i]) ? named[i] : null));
    host.setTitle('Two detectors in one room');
    host.body.append(h('div', { class: 'm3-root' }, [
      h('p', { class: 'm3-lead', id: 'rm-choose', role: 'alert' }, CHOOSE_WORDS),
      h('div', { class: 'rm-picker' }, createPicker(index, chosen, (i, slug) => {
        chosen[i] = slug || null;
        if (chosen[0] && chosen[1]) go(chosen, `rm-${SIDES[i].toLowerCase()}`, true);
      })),
    ]));
    host.method.append(h('p', {}, 'Both detectors are drawn in metres at one scale, from the sizes their models quote.'));
    host.setExportReason('Choose two detectors first.');
    return null;
  }

  let bundles;
  try {
    bundles = await Promise.all(pair.map((slug) => loader.getModel(slug)));
  } catch (error) {
    host.fail(`These models could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }
  const [a, b] = bundles;
  const layout = roomLayout(a, b);
  const parts = new Map(bundles.flatMap((bundle, side) => bundle.layers.map((layer) => (
    [`${bundle.slug}/${layer.id}`, { layer, side }]))));

  let selected = null;
  let cut = true;
  const largest = Math.max(...bundles.flatMap((m) => m.bounds.max.map((v, i) => v - m.bounds.min[i])));
  let figures = layout.figuresDefault;
  let smaller = null;
  let stage = null;
  let flats = null; // the element of the two drawings
  let flatModule = null;
  let destroyed = false;
  let written = '';

  // ------------------------------------------------------------------ the page
  host.setTitle(roomTitle(a, b));

  const picker = createPicker(index, pair, (i, slug) => {
    const next = [...pair];
    next[i] = slug;
    go(next, `rm-${SIDES[i].toLowerCase()}`, cut);
  });
  const button = (id, words, on) => {
    const el = h('button', { type: 'button', class: 'text-btn m3-btn', id }, words);
    el.addEventListener('click', on);
    return el;
  };
  const swapButton = button('rm-swap', 'Swap sides', () => go([pair[1], pair[0]], 'rm-swap', cut));
  // Arrays and filled outlines are left whole (describe.opensCut).
  const opened = bundles.filter(opensCut).length;
  const cutButton = button('rm-cut', opened === 2 ? 'Cut both open' : 'Cut open', () => toggleCut());
  cutButton.hidden = !opened;
  const figureButton = button('rm-building', figureWords(figures, largest), () => toggleFigures());
  const smallButton = button('rm-smaller', 'Go to the smaller one', () => {
    stage?.frameModel(smaller);
    host.announce(`Looking at ${shortName(bundles[pair.indexOf(smaller)])}. Reset view shows both again.`);
  });
  smallButton.hidden = true;
  const homeButton = button('rm-home', WORDS.reset, () => reset());
  const controls = h('div', { class: 'm3-controls' }, [swapButton, cutButton, figureButton, smallButton, homeButton]);

  const squareNote = h('p', { class: 'm3-note', id: 'rm-square' }, squareWords(layout.square));
  const stageBox = h('div', {
    class: 'm3-stage', id: 'm3-stage', tabindex: '0', role: 'application',
    'aria-label': `${roomTitle(a, b)}, in 3D. Use the arrow keys to turn it.`, 'aria-describedby': 'rm-sentence',
  });
  const stageWords = h('div', { class: 'm3-stage-words' });
  const figuresNote = h('p', { class: 'm3-note' }, WORDS.figuresNote);
  const enlargedNote = h('p', { class: 'm3-note', id: 'm3-enlarged', hidden: true });

  const words = h('div', { class: 'rm-words' }, [
    h('p', { class: 'rm-sentence', id: 'rm-sentence' }, [sizeSentence(a), sizeSentence(b), ratioSentence(a, b)].join(' ')),
    ...bundles.flatMap(roomNotes).map((note) => h('p', { class: 'm3-note' }, note)),
    h('table', { class: 'rm-table', id: 'rm-table' }, [
      h('caption', { class: 'visually-hidden' }, 'Sizes of the two detectors'),
      h('thead', {}, h('tr', {}, [h('td', {}), ...bundles.map((m) => h('th', { scope: 'col' }, sentenceStart(subjectName(m))))])),
      h('tbody', {}, sizeRows(a, b).map(([label, left, right]) => h('tr', {}, [
        h('th', { scope: 'row' }, label), h('td', {}, left), h('td', {}, right),
      ]))),
    ]),
  ]);

  const keyboard = h('details', { class: 'm3-keyboard' }, [
    h('summary', {}, 'Keyboard'),
    h('table', {}, h('tbody', {}, [
      ['← →', 'turn'], ['↑ ↓', 'tilt'], ['+ −', 'zoom'], ['N, P', 'next or previous part'],
      ['C', 'cut both open'], ['0', 'reset'], ['Esc', 'clear the chosen part'],
    ].map(([key, what]) => h('tr', {}, [h('th', { scope: 'row' }, key), h('td', {}, what)])))),
  ]);
  const described = h('details', { class: 'm3-describe' }, [
    h('summary', {}, 'Describe both detectors in words'), ...bundles.map((m) => h('p', {}, m.text)),
  ]);

  const loadSources = () => loader.getSources();
  const lists = bundles.map((bundle) => createLayerList({
    bundle, onPick: (id, fromKeyboard) => select(`${bundle.slug}/${id}`, { fromKeyboard, fromList: true }),
    onToggle: (id) => toggleLayer(`${bundle.slug}/${id}`),
  }));
  lists.forEach((list, side) => { // one id each: there are two lists on this page
    list.element.querySelector('#m3-list').id = `rm-list-${side}`;
    list.element.querySelector('#m3-list-heading').id = `rm-list-heading-${side}`;
  });
  const panels = bundles.map((bundle) => createLayerPanel({ bundle, loadSources, onStep: (by) => stepPart(by) }));
  const side = h('div', { class: 'm3-side rm-side' }, [
    ...panels.map((panel) => panel.element),
    ...lists.map((list, i) => h('details', { class: 'rm-parts' }, [
      h('summary', {}, `Parts of ${shortName(bundles[i])}`), list.element,
    ])),
  ]);

  const root = h('div', { class: 'm3-root' }, [
    h('p', { class: 'm3-lead' }, LEAD),
    h('div', { class: 'rm-picker' }, picker),
    h('div', { class: 'm3-grid' }, [
      h('div', { class: 'm3-main' }, [
        stageWords, stageBox, squareNote, controls, words, figuresNote, enlargedNote, keyboard, described,
      ]),
      side,
    ]),
  ]);
  host.body.append(root);
  host.method.append(
    h('p', {}, WORDS.method),
    h('p', {}, 'The two stand side by side on one floor, at one scale. An array under ice or water keeps its real depth below the floor. The heights compared are those of the drawings.'),
    ...bundles.map((m) => h('p', {}, `${sentenceStart(shortName(m))}: ${m.configuration?.text ?? ''}`)),
  );

  // ------------------------------------------------------------------ state
  const viewNow = () => ({ layer: selected, hidden: [], cut, walk: null });
  function writeURL() {
    if (destroyed) return;
    written = JSON.stringify(viewNow());
    const current = state.get();
    if (current.entity?.type === 'view' && current.entity.slug === (arg ? `room/${arg}` : 'room')) {
      state.patchQuietly({ modelView: viewNow() });
    }
  }

  const hidden = new Set();
  function paint() {
    lists.forEach((list, i) => {
      const own = (id) => (parts.get(id)?.side === i ? parts.get(id).layer.id : null);
      list.update({ selected: own(selected), hidden: new Set([...hidden].map(own).filter(Boolean)) });
      const id = own(selected);
      panels[i].show(id, { extraNote: stage?.seeThrough.includes(selected) ? seeThroughNote : null });
    });
    cutButton.setAttribute('aria-pressed', String(cut && opened > 0));
    figureButton.textContent = figureWords(figures, largest);
    smallButton.hidden = !stage || !smaller;
    drawFlat();
  }

  function select(id, { fromKeyboard = false, fromList = false } = {}) {
    selected = parts.has(id) ? id : null;
    stage?.select(selected);
    paint();
    if (selected) {
      const { layer, side: at } = parts.get(selected);
      host.announce(`${sentenceStart(shortName(bundles[at]))}. ${announceLayer(layer)}`);
      if (fromKeyboard) panels[at].show(layer.id, { focus: true });
      side.scrollTop = 0;
      if ((fromList || fromKeyboard) && window.matchMedia('(max-width: 900px)').matches) {
        panels[at].element.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
      }
    }
    writeURL();
  }

  /** The next or previous part of the detector whose part is chosen (the left one at first). */
  function stepPart(by) {
    const at = selected ? parts.get(selected).side : 0;
    const shown = [...parts].filter(([id, p]) => p.side === at && !hidden.has(id)).map(([id]) => id);
    if (!shown.length) return;
    const i = shown.indexOf(selected);
    select(shown[i < 0 ? (by > 0 ? 0 : shown.length - 1) : (i + by + shown.length) % shown.length]);
  }

  function toggleLayer(id) {
    if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
    stage?.setVisible(id, !hidden.has(id));
    paint();
  }

  function toggleCut() {
    if (!stage || !opened) return;
    cut = !cut;
    stage.setCut(cut);
    if (opened === 2) host.announce(cut ? 'Both cut open.' : 'Both closed.');
    else host.announce(cut ? 'Cut open.' : 'Closed.');
    paint();
    writeURL();
  }

  function toggleFigures() {
    figures = nextFigures(figures, largest);
    stage?.setFigures(figures);
    paint();
  }

  function reset() {
    selected = null;
    hidden.clear();
    cut = true;
    figures = layout.figuresDefault;
    stage?.home();
    paint();
    host.announce('View reset.');
    writeURL();
  }

  function apply(view) {
    selected = parts.has(view?.layer) ? view.layer : null;
    cut = view?.cut !== false;
    stage?.setCut(cut);
    stage?.select(selected);
    paint();
    writeURL();
  }

  // ------------------------------------------------------------------ keys
  stageBox.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const actions = {
      ArrowLeft: () => stage?.nudge({ turn: -10 }),
      ArrowRight: () => stage?.nudge({ turn: 10 }),
      ArrowUp: () => stage?.nudge({ tilt: 10 }),
      ArrowDown: () => stage?.nudge({ tilt: -10 }),
      '+': () => stage?.nudge({ zoom: 1 / 1.1 }),
      '-': () => stage?.nudge({ zoom: 1.1 }),
      n: () => stepPart(1),
      p: () => stepPart(-1),
      c: () => toggleCut(),
      0: () => reset(),
    };
    Object.assign(actions, { '=': actions['+'], _: actions['-'], N: actions.n, P: actions.p, C: actions.c });
    if (!Object.hasOwn(actions, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    actions[event.key]();
  });
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !selected) return;
    event.preventDefault();
    event.stopPropagation();
    select(null);
  });
  stageBox.addEventListener('pointerdown', () => stageBox.focus({ preventScroll: true }));

  // ------------------------------------------------------------------ flat drawings
  let drawnWidth = 0;
  function drawFlat() {
    if (!flats || !flatModule) return;
    const columns = window.matchMedia('(max-width: 900px)').matches ? 1 : 2;
    const total = flats.clientWidth || 640;
    const width = Math.max(240, Math.floor(total / columns) - 12);
    const options = (i, more) => ({
      theme: themeNow(), width, height: Math.max(320, Math.floor(window.innerHeight * 0.55)),
      figures: figures.building ? true : figures.bus && 'bus', person: true, hidden: [...hidden].filter((id) => parts.get(id).side === i).map((id) => parts.get(id).layer.id),
      selected: selected && parts.get(selected).side === i ? parts.get(selected).layer.id : null, ...more,
    });
    // One scale for both: the smaller of the two that each would take alone.
    const pxPerM = Math.min(...bundles.map((m, i) => flatModule.flatSvg(m, options(i)).pxPerM));
    flats.replaceChildren(...bundles.map((m, i) => {
      const figure = h('figure', { 'data-model': m.slug, 'data-px-per-m': pxPerM });
      figure.innerHTML = flatModule.flatSvg(m, options(i, { pxPerM })).svg;
      figure.prepend(h('figcaption', {}, sentenceStart(subjectName(m))));
      figure.addEventListener('click', (event) => {
        const part = event.target.closest('g[data-layer]');
        if (part) select(`${m.slug}/${part.dataset.layer}`);
      });
      return figure;
    }));
    drawnWidth = total;
  }

  async function startFlat(message) {
    for (const el of [stageBox, squareNote, cutButton, smallButton, homeButton, enlargedNote, keyboard]) el.hidden = true;
    const box = h('div', { class: 'rm-flats' });
    stageWords.replaceChildren(h('p', { class: 'm3-fallback-words' }, message), box);
    try {
      flatModule = await import('../model3d/flat.js');
    } catch (error) {
      window.console.error(error);
      box.textContent = WORDS.loadFailed;
      return;
    }
    if (destroyed) return;
    flats = box;
    paint();
    host.setExporter(async () => ({
      figures: [...flats.querySelectorAll('svg')], layout: 'row', notes: await exportNotes(),
    }));
  }
  const resized = new ResizeObserver(() => {
    if (flats && Math.abs(flats.clientWidth - drawnWidth) > 8) drawFlat();
  });
  resized.observe(root);

  // ------------------------------------------------------------------ Save image
  async function exportNotes() {
    const notes = [sizeSentence(a), sizeSentence(b), ratioSentence(a, b), ...bundles.flatMap(roomNotes)];
    const used = new Set(bundles.flatMap((m) => m.layers.flatMap((l) => layerClaims(m, l).flatMap((c) => c.sourceIds ?? []))));
    try {
      const sources = await loader.getSources();
      for (const id of used) {
        const source = sources.byId[id];
        notes.push(`Source: ${source ? [source.title, source.url].filter(Boolean).join('. ') : id}`);
      }
    } catch (error) {
      notes.push(`Sources: ${[...used].join(', ')}`);
    }
    return notes;
  }
  async function exportPicture(options) {
    const notes = await exportNotes();
    const width = 800;
    const height = Math.round((width * stageBox.clientHeight) / stageBox.clientWidth);
    // A poster is drawn large, so the stage draws itself in tiles at the sheet's own width.
    const url = options?.poster
      ? stage.picture({ width: width * 4.75, height: Math.round(height * 4.75) }).toDataURL('image/png')
      : stage.snapshot({ width: width * 2, height: height * 2 });
    const colours = stageColours(themeNow());
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    const lines = [`Left: ${sentenceStart(subjectName(a))}. Right: ${subjectName(b)}.`, squareWords(layout.square)];
    const add = (name, attributes, text) => {
      const el = document.createElementNS(NS, name);
      for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, String(value));
      if (text) el.textContent = text;
      svg.append(el);
    };
    const total = height + 20 * lines.length + 8;
    for (const [key, value] of Object.entries({ width, height: total, viewBox: `0 0 ${width} ${total}` })) svg.setAttribute(key, value);
    add('rect', { x: 0, y: 0, width, height: total, fill: colours.background });
    add('image', { href: url, x: 0, y: 0, width, height });
    lines.forEach((line, i) => add('text', {
      x: 12, y: height + 20 * (i + 1), fill: colours.text, 'font-size': 14, 'font-family': 'Inter, system-ui, sans-serif',
    }, line));
    const holder = h('div', { class: 'export-holder', 'aria-hidden': 'true' });
    holder.append(svg);
    document.body.append(holder);
    const legend = legendRoles(bundles.flatMap((m) => m.layers))
      .map(({ role, label }) => ({ colour: roleColour(role, themeNow()), label }));
    return { figures: [svg], notes, poster: { legend }, release: () => holder.remove() };
  }

  // ------------------------------------------------------------------ the 3D stage
  let seeThroughNote = null;
  function onStageChange(event) {
    if (destroyed) return;
    if (event.type === 'lost') {
      stage.destroy();
      stage = null;
      startFlat(WORDS.stopped);
    } else if (event.type === 'marks') {
      enlargedNote.textContent = enlargedWords(event.marked);
      enlargedNote.hidden = !event.enlarged;
    } else if (event.type === 'small') {
      smaller = event.slug;
      if (!smaller && document.activeElement === smallButton) homeButton.focus({ preventScroll: true });
      smallButton.hidden = !smaller;
    }
  }

  async function startStage() {
    if (!hasWebGL2()) {
      await startFlat(NO_WEBGL);
      return;
    }
    try {
      const scene = await import('../model3d/scene.js');
      if (destroyed) return;
      seeThroughNote = scene.SEE_THROUGH_NOTE;
      stage = scene.createStage(stageBox, {
        theme: themeNow(), view: 'room', reducedMotion, onChange: onStageChange, onPick: (id) => select(id),
        models: bundles.map((bundle, i) => ({ bundle, offset: layout.offsets[i] })),
        room: {
          places: layout.places, figuresDefault: layout.figuresDefault, square: layout.square,
          viewFrom: VIEW_FROM, fov: LENS,
          names: Object.fromEntries(bundles.map((m) => [m.slug, sentenceStart(shortName(m))])),
        },
      });
    } catch (error) {
      window.console.error(error);
      if (!destroyed) await startFlat(WORDS.loadFailed);
      return;
    }
    host.setExporter((_choice, options) => exportPicture(options));
    apply(JSON.parse(written));
  }

  // ------------------------------------------------------------------ start
  function onTheme() {
    stage?.setTheme(themeNow());
    for (const list of lists) list.setTheme(themeNow());
    drawFlat();
  }
  document.addEventListener('atlas:themechange', onTheme);
  for (const list of lists) list.setTheme(themeNow());
  apply(ctx.modelView);
  if (refocus) {
    root.querySelector(`#${refocus}`)?.focus({ preventScroll: true });
    refocus = null;
  }
  startStage();

  return {
    update(next) {
      const view = next.modelView ?? { layer: null, hidden: [], cut: true, walk: null };
      if (JSON.stringify(view) !== written) apply(view);
    },
    destroy() {
      destroyed = true;
      document.removeEventListener('atlas:themechange', onTheme);
      resized.disconnect();
      stage?.destroy();
      stage = null;
    },
  };
}
