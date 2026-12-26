// model.js — /atlas/view/model/<detector-slug>: one detector, to scale, to turn, cut open and
// walk into (models 3.6 to 3.13). The page is the list of parts, the panel and the words;
// the picture is model3d/scene.js (three.js, fetched here and only here) or, where there is
// no WebGL2, model3d/flat.js's drawing. Both show the same parts, chosen and hidden by the
// same controls, and the choice lives in the address (`ml`, `mh`, `mc`, `mi`).

import * as state from '../state.js';
import { renderEvidenceItem } from '../provenance.js';
import {
  WORDS, enlargedWords, announceLayer, beamZero, legendRoles, modelSubtitle, stageLabel, walkButtonWords, walkLabel, walkNote,
  walkText, whereWords, canCut, canWalk, opensCut, walkContext,
} from '../model3d/describe.js';
import { defaultFigures, figureWords, nextFigures } from '../model3d/figure-sizes.js';
import { createLayerList, createLayerPanel, evidenceDetails, h, layerClaims } from '../model3d/layer-list.js';
import { roleColour, stageColours } from '../model3d/palette.js';
import { createTimelapse, hasTimelapse, monthWords, visibleAt } from './model-timelapse.js';
import { createTilt } from './model-tilt.js';
import { createTourCamera } from './model-tour.js';
import { pageName } from './model-rows.js';

const CSS_HREF = '/atlas/model3d.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const WALK_STEP = 0.05;

let styles = null;
export function ensureStyles() {
  styles ??= new Promise((resolve) => {
    if (document.querySelector(`link[href="${CSS_HREF}"]`)) { resolve(); return; }
    const link = h('link', { rel: 'stylesheet', href: CSS_HREF });
    link.onload = () => resolve();
    link.onerror = () => { link.remove(); styles = null; resolve(); };
    document.head.append(link);
  });
  return styles;
}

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

/** The largest of 1, 2, 5 x 10^k that is at most `metres`. */
function roundLength(metres) {
  const power = 10 ** Math.floor(Math.log10(metres));
  return power * ([5, 2, 1].find((m) => m * power <= metres * (1 + 1e-9)) ?? 1);
}

const KEYS = [
  ['← →', 'turn', 'turn your head'],
  ['↑ ↓', 'tilt', 'walk outwards or inwards'],
  ['+ −', 'zoom', 'walk outwards or inwards'],
  ['N, P', 'next or previous part', 'next or previous part'],
  ['C', 'cut open', ''],
  ['W', 'walk in', 'step outside'],
  ['0', 'reset', 'reset'],
  ['Esc', 'clear the chosen part', 'step outside'],
];

export async function mount(ctx) {
  const { host, loader, arg: slug } = ctx;
  const loading = h('p', { class: 'loading-note', role: 'status' }, 'Loading…');
  host.body.replaceChildren(loading);
  let bundle;
  try {
    [bundle] = await Promise.all([loader.getModel(slug), ensureStyles()]);
  } catch (error) {
    host.fail(`This model could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }
  loading.remove();

  const ids = new Set(bundle.layers.map((l) => l.id));
  const byId = new Map(bundle.layers.map((l) => [l.id, l]));
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const narrow = window.matchMedia('(max-width: 900px)');

  let selected = null;
  let hidden = new Set();
  let unbuilt = new Set(); // parts not there yet in the month the time-lapse is at
  const away = () => new Set([...hidden, ...unbuilt]); // what the picture leaves out
  // Arrays and filled outlines start closed (describe.opensCut); some cannot be opened at all.
  const cutDefault = opensCut(bundle);
  const context = walkContext(bundle);
  let cut = cutDefault;
  let walk = null; // percent of the path, or null
  const [x, y, z] = bundle.bounds.max.map((v, i) => v - bundle.bounds.min[i]);
  const size = Math.max(x, y, z);
  let figures = defaultFigures(size); // {bus, building} beside the person
  let stage = null;
  let flat = null; // {box, width}
  let walkSaid;
  let destroyed = false;
  let urlTimer = 0;
  let written = '';

  // ------------------------------------------------------------------ the page
  host.setTitle(pageName(bundle.name, bundle));
  host.setSubtitle(modelSubtitle(bundle));

  const button = (id, words, on) => {
    const el = h('button', { type: 'button', class: 'text-btn m3-btn', id }, words);
    el.addEventListener('click', on);
    return el;
  };
  const cutButton = button('m3-cut', WORDS.cut, () => toggleCut());
  const walkButton = button('m3-walk', walkButtonWords(bundle), () => toggleWalk());
  const figureButton = button('m3-building', figureWords(figures, size), () => toggleFigures());
  const homeButton = button('m3-home', WORDS.reset, () => reset());
  const timelapse = hasTimelapse(bundle) ? createTimelapse({
    bundle, loadSources: () => loader.getSources(), reducedMotion,
    announce: (words) => host.announce(words),
    onChange: (month, byUser) => {
      root.classList.toggle('is-building', Boolean(month));
      unbuilt = month ? new Set([...ids].filter((id) => !visibleAt(bundle, month).has(id))) : new Set();
      showParts();
      paint();
      if (byUser) writeSoon();
    },
  }) : null;
  const tiltButton = button('m3-tilt', 'Tilt to look around', () => {});
  const tilt = createTilt({ button: tiltButton, turn: (by) => stage?.nudge(by) });
  const controls = h('div', { class: 'm3-controls' },
    [cutButton, walkButton, tiltButton, figureButton, homeButton, timelapse?.button ?? null]);
  const goButton = button('m3-go', WORDS.goTo, () => {
    stage?.frame(selected);
    goButton.hidden = true;
  });
  goButton.hidden = true;

  const distance = h('input', {
    type: 'range', id: 'm3-distance', min: '0', max: '100', step: '1', value: '3',
  });
  const distanceText = h('span', { class: 'm3-distance-text', 'aria-hidden': 'true' });
  const slider = h('div', { class: 'm3-slider', hidden: true }, [
    h('label', { for: 'm3-distance' }, walkLabel(bundle)), distance, distanceText,
  ]);
  distance.addEventListener('input', () => stage?.walkTo(Number(distance.value) / 100));

  const stageBox = h('div', {
    class: 'm3-stage', id: 'm3-stage', tabindex: '0', role: 'application',
    'aria-label': stageLabel(bundle.name), 'aria-describedby': 'm3-description',
  });
  const stageWords = h('div', { class: 'm3-stage-words' });
  const tourCamera = createTourCamera({ getStage: () => stage, getFigures: () => figures, picture: stageBox });
  // While walking: the part the eye is in or facing (said aloud through the view's status line).
  const whereLine = h('p', { class: 'm3-where', id: 'm3-where', hidden: true });
  const walkingNote = h('p', { class: 'm3-note', id: 'm3-walking-note', hidden: true },
    'While you walk, liquids and closed vessels are drawn see-through.');
  const figuresNote = h('p', { class: 'm3-note' }, WORDS.figuresNote);
  const enlargedNote = h('p', { class: 'm3-note', id: 'm3-enlarged', hidden: true });

  const keyboard = h('details', { class: 'm3-keyboard' }, [
    h('summary', {}, 'Keyboard'),
    h('table', {}, [
      h('thead', {}, h('tr', {}, ['Key', 'Outside', 'Walking'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, KEYS.filter(([key]) => (key !== 'C' || canCut(bundle)) && (key !== 'W' || canWalk(bundle))).map(([key, outside, walking]) => h('tr', {}, [
        h('th', { scope: 'row' }, key), h('td', {}, outside), h('td', {}, walking),
      ]))),
    ]),
  ]);
  const described = h('details', { class: 'm3-describe' }, [
    h('summary', {}, WORDS.describeSummary), h('p', { id: 'm3-description' }, bundle.text),
  ]);

  const loadSources = () => loader.getSources();
  const list = createLayerList({
    bundle,
    onPick: (id, fromKeyboard) => select(id, { fromKeyboard, fromList: true }),
    onToggle: (id) => toggleLayer(id),
  });
  const panel = createLayerPanel({ bundle, loadSources, onStep: (by) => stepPart(by) });
  const side = h('div', { class: 'm3-side' }, [goButton, panel.element, list.element]);

  const version = bundle.configuration;
  // A phone's first screen is for the picture: there the note about the size, and the way on
  // to the other models, go under it.
  const sizeNote = bundle.size_note ? h('p', { class: 'm3-note m3-size-note' }, bundle.size_note) : null;
  const tool = { cms: ['bend', 'Bend a track through its tracker'], atlas: ['bend?bt3=atlas', 'Bend a track through its tracker'],
    alice: ['bend?bt3=alice', 'Bend a track through its tracker'],
    katrin: ['tritium-endpoint', 'Weigh the neutrino at its endpoint'] }[slug]; // the tool that uses this detector's numbers
  const more = h('p', { class: 'm3-more' }, [h('a', { href: '/atlas/view/models' }, 'All walk-in detectors'),
    ...(tool ? [' \u00b7 ', h('a', { href: `/atlas/view/${tool[0]}` }, tool[1])] : [])]);
  const root = h('div', { class: 'm3-root' }, [
    h('p', { class: 'm3-lead' }, WORDS.lead),
    narrow.matches ? null : more,
    narrow.matches ? null : sizeNote,
    h('div', { class: 'm3-grid' }, [
      h('div', { class: 'm3-main' }, [
        stageWords, stageBox, timelapse?.transport ?? null, whereLine, controls, slider, walkingNote,
        timelapse?.element ?? null,
        narrow.matches ? sizeNote : null,
        narrow.matches ? more : null,
        // under the drawing, so that a phone's first screen still shows the model
        version?.text ? h('p', { class: 'm3-note m3-version' }, `Which version: ${version.text}`) : null,
        figuresNote, enlargedNote, keyboard, described,
      ]),
      side,
    ]),
  ]);
  host.body.append(root);

  host.method.append(
    h('p', {}, WORDS.method),
    version?.sources?.length ? evidenceDetails([{
      label: 'Which version of the detector', quote: version.quote, locator: version.locator,
      sourceIds: version.sources,
    }], loadSources) : '',
  );

  // ------------------------------------------------------------------ state
  function writeURL() {
    window.clearTimeout(urlTimer);
    urlTimer = 0;
    if (destroyed) return;
    const view = {
      layer: selected, hidden: [...hidden], cut: cut === cutDefault ? null : cut, walk,
      month: timelapse?.month ?? null,
    };
    written = JSON.stringify(view);
    const current = state.get();
    if (current.entity?.type === 'view' && current.entity.slug === `model/${slug}`) state.patchQuietly({ modelView: view });
  }
  // A slider or a drag changes the walk many times a second; a browser limits address changes.
  function writeSoon() {
    if (!urlTimer) urlTimer = window.setTimeout(writeURL, 250);
  }

  const extraNote = (id) => (stage?.seeThrough.includes(id) ? seeThroughNote(byId.get(id)) : null);
  let seeThroughNote = null;

  function paint() {
    list.update({ selected, hidden });
    timelapse?.decorate(list.element, hidden);
    panel.show(selected, { extraNote: extraNote(selected) });
    const debugCut = stage ? stage.debug().cut : cut;
    cutButton.setAttribute('aria-pressed', String(debugCut));
    cutButton.disabled = walk !== null && Boolean(stage);
    figureButton.disabled = walk !== null && Boolean(stage);
    figureButton.textContent = figureWords(figures, size);
    walkButton.textContent = walk === null || !stage ? walkButtonWords(bundle) : WORDS.stepOutside;
    slider.hidden = walk === null || !stage;
    tilt.sync(!slider.hidden);
    whereLine.hidden = slider.hidden;
    walkingNote.hidden = slider.hidden || !bundle.layers.some((l) => l.geom.closed || l.role === 'target_volume');
    goButton.hidden = !(selected && !away().has(selected) && stage?.isOutOfScale(selected));
    drawFlat();
  }

  function select(id, { fromKeyboard = false, fromList = false, quiet = false } = {}) {
    selected = ids.has(id) ? id : null;
    stage?.select(selected);
    paint();
    if (selected) {
      if (!quiet) host.announce(announceLayer(byId.get(selected)));
      if (fromKeyboard) panel.show(selected, { extraNote: extraNote(selected), focus: true });
      if (fromList || fromKeyboard) {
        side.scrollTop = 0;
        if (narrow.matches) panel.element.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
      } else {
        side.scrollTop = 0;
      }
    }
    writeURL();
  }

  function stepPart(by) {
    const shown = bundle.layers.filter((l) => !away().has(l.id)).map((l) => l.id);
    if (!shown.length) return;
    const at = shown.indexOf(selected);
    const next = at < 0 ? (by > 0 ? 0 : shown.length - 1) : (at + by + shown.length) % shown.length;
    select(shown[next]);
  }

  function toggleLayer(id) {
    if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
    showParts();
    paint();
    writeURL();
  }

  function showParts() {
    const out = away();
    for (const id of ids) stage?.setVisible(id, !out.has(id));
  }

  function toggleCut() {
    if (walk !== null || !stage || !canCut(bundle)) return;
    cut = !cut;
    stage.setCut(cut);
    host.announce(cut ? 'Cut open.' : 'Closed.');
    paint();
    writeURL();
  }

  function toggleWalk() {
    if (!stage || !canWalk(bundle)) return;
    if (walk === null) stage.enterWalk(); else stage.leaveWalk();
  }

  function toggleFigures() {
    figures = nextFigures(figures, size);
    stage?.setFigures(figures);
    paint();
  }

  function reset() {
    timelapse?.set(null);
    selected = null;
    hidden = new Set();
    cut = cutDefault;
    stage?.home();
    walk = null;
    figures = defaultFigures(size);
    paint();
    host.announce('View reset.');
    writeURL();
  }

  /** Put the page and the picture into the state an address names; unknown ids are dropped. */
  function apply(view) {
    const next = view ?? { layer: null, hidden: [], cut: null, walk: null };
    selected = ids.has(next.layer) ? next.layer : null;
    hidden = new Set((next.hidden ?? []).filter((id) => ids.has(id)));
    cut = canCut(bundle) && (next.cut ?? cutDefault);
    timelapse?.stop();
    timelapse?.set(next.month ?? null);
    const target = canWalk(bundle) ? next.walk ?? null : null;
    if (stage) {
      stage.leaveWalk();
      stage.setCut(cut);
      showParts();
      stage.select(selected);
      walk = target;
      if (target !== null) stage.enterWalk(target / 100);
    } else {
      walk = target;
    }
    paint();
    writeURL();
  }

  function onStageChange(event) {
    if (destroyed) return;
    if (event.type === 'lost') {
      stage.destroy();
      stage = null;
      walk = null;
      startFlat(WORDS.stopped);
    } else if (event.type === 'marks') {
      enlargedNote.textContent = enlargedWords(event.marked);
      enlargedNote.hidden = !event.enlarged;
    } else if (event.type === 'walk') {
      if (!event.walk) {
        walk = null;
        walkSaid = undefined;
        if (document.activeElement === distance) walkButton.focus({ preventScroll: true });
        paint();
        host.announce('Outside.');
        writeURL();
        return;
      }
      const entering = walk === null;
      const { fraction, distance: metres, layer, where } = event.walk;
      walk = Math.round(fraction * 100);
      const words = walkText(metres, layer, where, beamZero(bundle), context);
      const said = whereWords(where, layer, context);
      distance.value = String(walk);
      distance.setAttribute('aria-valuetext', words);
      distanceText.textContent = words;
      whereLine.textContent = said;
      if (entering || walkSaid !== said) host.announce(said);
      walkSaid = said;
      if (entering) paint();
      writeSoon();
    }
  }

  // ------------------------------------------------------------------ keys
  stageBox.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const walking = walk !== null;
    const move = (by) => stage?.walkTo(walk / 100 + by);
    const actions = {
      ArrowLeft: () => stage?.nudge({ turn: -10 }),
      ArrowRight: () => stage?.nudge({ turn: 10 }),
      ArrowUp: () => (walking ? move(WALK_STEP) : stage?.nudge({ tilt: 10 })),
      ArrowDown: () => (walking ? move(-WALK_STEP) : stage?.nudge({ tilt: -10 })),
      '+': () => (walking ? move(WALK_STEP) : stage?.nudge({ zoom: 1 / 1.1 })),
      '-': () => (walking ? move(-WALK_STEP) : stage?.nudge({ zoom: 1.1 })),
      n: () => stepPart(1),
      p: () => stepPart(-1),
      c: () => toggleCut(),
      w: () => toggleWalk(),
      0: () => reset(),
    };
    Object.assign(actions, { '=': actions['+'], _: actions['-'], N: actions.n, P: actions.p, C: actions.c, W: actions.w });
    if (!Object.hasOwn(actions, event.key)) return; // Escape, Tab and the rest reach the page
    event.preventDefault();
    event.stopPropagation();
    actions[event.key]();
  });
  // Escape anywhere on the model: first step outside, then let go of the part, then leave.
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || (walk === null && !selected)) return;
    event.preventDefault();
    event.stopPropagation();
    if (walk !== null && stage) stage.leaveWalk(); else select(null);
  });
  // A press on the picture takes the keyboard there too.
  stageBox.addEventListener('pointerdown', () => stageBox.focus({ preventScroll: true }));

  // ------------------------------------------------------------------ the flat drawing
  let flatModule = null;
  function drawFlat() {
    if (!flat || !flatModule) return;
    const width = Math.max(280, Math.floor(flat.box.clientWidth || 640));
    const drawn = flatModule.flatSvg(bundle, {
      theme: themeNow(), width, // (on a phone the time-lapse's slider must share the screen with the drawing)
      height: timelapse?.month && narrow.matches ? 320 : Math.max(320, Math.floor(window.innerHeight * 0.55)),
      hidden: [...away()], selected,
      figures: figures.building ? true : figures.bus && 'bus',
    });
    flat.width = width;
    flat.box.innerHTML = drawn.svg;
  }

  async function startFlat(message, { retry = false } = {}) {
    stageBox.hidden = true;
    for (const el of [cutButton, walkButton, slider, enlargedNote, keyboard]) el.hidden = true;
    figuresNote.textContent = WORDS.figuresNote;
    const box = h('div', { class: 'm3-flat' });
    box.addEventListener('click', (event) => {
      const part = event.target.closest('g[data-layer]');
      if (part) select(part.dataset.layer);
    });
    const again = retry ? button(null, WORDS.tryAgain, () => { startStage(); }) : null;
    stageWords.replaceChildren(...[h('p', { class: 'm3-fallback-words' }, message), again, box].filter(Boolean));
    host.setExporter(exportPicture);
    try {
      flatModule ??= await import('../model3d/flat.js');
    } catch (error) {
      window.console.error(error);
      box.textContent = WORDS.loadFailed;
      return;
    }
    if (destroyed) return;
    flat = { box, width: 0 };
    paint();
  }
  const resized = new ResizeObserver(() => {
    if (flat && Math.abs(flat.box.clientWidth - flat.width) > 8) drawFlat();
  });
  resized.observe(root);

  // ------------------------------------------------------------------ the 3D stage
  async function startStage() {
    if (!hasWebGL2()) {
      await startFlat(WORDS.noWebGL);
      return;
    }
    stageWords.replaceChildren();
    stageBox.hidden = false;
    flat = null;
    keyboard.hidden = false;
    cutButton.hidden = !canCut(bundle);
    walkButton.hidden = !canWalk(bundle);
    try {
      const scene = await import('../model3d/scene.js');
      if (destroyed) return;
      seeThroughNote = scene.seeThroughNote;
      stage = scene.createStage(stageBox, {
        theme: themeNow(), models: [{ bundle }], reducedMotion, onChange: onStageChange,
        onPick: (id) => select(id),
      });
    } catch (error) {
      window.console.error(error);
      if (!destroyed) await startFlat(WORDS.loadFailed, { retry: true });
      return;
    }
    stage.setFigures(figures); // what was chosen while three.js travelled
    host.setExporter(exportPicture);
    apply(JSON.parse(written || JSON.stringify(ctx.modelView ?? null)));
    if (tourStep) tourCamera.go(tourStep.key, tourStep.view);
  }

  // ------------------------------------------------------------------ Save image
  async function exportNotes() {
    const shown = bundle.layers.filter((l) => !away().has(l.id));
    const notes = [];
    if (timelapse?.month) notes.push(`As being built, ${monthWords(timelapse.month)}: only parts dated by then are shown.`);
    if (version?.text) notes.push(version.text);
    if (shown.some((l) => l.ghost)) notes.push(WORDS.faintNote);
    if (bundle.size_note) notes.push(bundle.size_note);
    if (walk !== null && stage) {
      const { distance: metres, where } = stage.walkState();
      notes.push(walkNote(metres, where, beamZero(bundle), context));
    }
    const used = new Set(shown.flatMap((l) => layerClaims(bundle, l).flatMap((c) => c.sourceIds ?? [])));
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

  // The poster wants the stage's own pixels, far larger than the screen (export-poster.js).
  function posterPicture({ width: maxWidth, height: maxHeight }, notes) {
    const aspect = stageBox.clientWidth / stageBox.clientHeight;
    const width = Math.round(Math.min(maxWidth, maxHeight * aspect));
    const height = Math.round(width / aspect);
    const picture = stage.picture({ width, height });
    const paper = picture.getContext('2d');
    const colours = stageColours(themeNow());
    const unit = width / 100;
    paper.font = `600 ${Math.round(unit * 1.4)}px Inter, system-ui, sans-serif`;
    paper.fillStyle = colours.text;
    paper.strokeStyle = colours.text;
    paper.lineWidth = unit / 6;
    const seen = stage.debug();
    if (walk === null) {
      const person = seen.figures.find((f) => f.id === 'person').box;
      const top = stage.project([(person.min[0] + person.max[0]) / 2, person.max[1], (person.min[2] + person.max[2]) / 2],
        { width, height });
      if (top) {
        // ringed in the ground's colour, so that it reads over whatever stands behind it
        const at = [top[0] - unit * 3, Math.max(top[1] - unit, unit * 2)];
        paper.save();
        paper.strokeStyle = colours.background;
        paper.lineWidth = unit / 2;
        paper.strokeText(WORDS.person, ...at);
        paper.restore();
        paper.fillText(WORDS.person, ...at);
      }
      const away = Math.hypot(...seen.camera.position.map((v, i) => v - seen.camera.target[i]));
      const perMetre = height / (2 * away * Math.tan((seen.fov * Math.PI) / 360));
      const bar = roundLength(width / 4 / perMetre);
      const y = height - unit * 2;
      paper.beginPath();
      paper.moveTo(unit, y - unit);
      paper.lineTo(unit, y);
      paper.lineTo(unit + bar * perMetre, y);
      paper.lineTo(unit + bar * perMetre, y - unit);
      paper.stroke();
      paper.fillText(`${bar.toLocaleString('en-US')} m at the middle of the model`, unit * 2 + bar * perMetre, y);
    }
    const shown = bundle.layers.filter((l) => !away().has(l.id));
    return {
      figures: [], notes,
      poster: {
        picture, size: bundle.size_text,
        legend: legendRoles(shown).map(({ role, label }) => ({ colour: roleColour(role, themeNow()), label })),
      },
    };
  }

  async function exportPicture(_choice, options) {
    const notes = await exportNotes();
    if (stage && options?.poster) return posterPicture(options.poster, notes);
    if (!stage) {
      return { figures: [flat?.box.querySelector('svg')].filter(Boolean), notes };
    }
    const theme = themeNow();
    const colours = stageColours(theme);
    const width = 800;
    const height = Math.round((width * stageBox.clientHeight) / stageBox.clientWidth);
    const url = stage.snapshot({ width: width * 2, height: height * 2 });
    const roles = legendRoles(bundle.layers.filter((l) => !away().has(l.id)));
    const line = theme === 'projector' ? 24 : 20;
    const font = theme === 'projector' ? 17 : 14;
    const columns = 3;
    const total = height + line * (3 + Math.ceil(roles.length / columns));
    const svg = document.createElementNS(SVG_NS, 'svg');
    const add = (name, attributes, words) => {
      const el = document.createElementNS(SVG_NS, name);
      for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, String(value));
      if (words !== undefined) el.textContent = words;
      svg.append(el);
      return el;
    };
    const text = (tx, ty, words) => add('text', {
      x: tx, y: ty, fill: colours.text, 'font-size': font, 'font-family': 'Inter, system-ui, sans-serif',
    }, words);
    for (const [key, value] of Object.entries({ width, height: total, viewBox: `0 0 ${width} ${total}` })) {
      svg.setAttribute(key, String(value));
    }
    add('rect', { x: 0, y: 0, width, height: total, fill: colours.background });
    add('image', { href: url, x: 0, y: 0, width, height });
    const seen = stage.debug();
    if (walk === null) {
      const person = seen.figures.find((f) => f.id === 'person').box;
      const top = stage.project([(person.min[0] + person.max[0]) / 2, person.max[1], (person.min[2] + person.max[2]) / 2],
        { width, height });
      if (top) { // ringed in the ground's colour, as on the poster: it may stand over the bus
        const label = text(Math.min(Math.max(top[0] - 40, 4), width - 130), Math.max(top[1] - 6, font), WORDS.person);
        for (const [key, value] of [['stroke', colours.background], ['stroke-width', 4], ['paint-order', 'stroke']]) label.setAttribute(key, value);
      }
    }
    let row = height + line;
    text(12, row, `${bundle.name}: ${bundle.size_text}${timelapse?.month ? ` As of ${monthWords(timelapse.month)}.` : ''}`);
    row += line;
    if (walk === null) {
      const away = Math.hypot(...seen.camera.position.map((v, i) => v - seen.camera.target[i]));
      const perMetre = height / (2 * away * Math.tan((seen.fov * Math.PI) / 360));
      const bar = roundLength(width / 4 / perMetre);
      add('path', {
        d: `M12 ${row - 8}v8h${bar * perMetre}v-8`, fill: 'none', stroke: colours.text, 'stroke-width': 1.5,
      });
      text(20 + bar * perMetre, row, `${bar.toLocaleString('en-US')} m at the middle of the model`);
    }
    roles.forEach(({ role, label }, i) => {
      if (i % columns === 0) row += line;
      const at = 12 + (i % columns) * ((width - 24) / columns);
      add('rect', { x: at, y: row - 11, width: 11, height: 11, fill: roleColour(role, theme) });
      text(at + 16, row, label);
    });
    const holder = h('div', { class: 'export-holder', 'aria-hidden': 'true' });
    holder.append(svg);
    document.body.append(holder);
    return { figures: [svg], notes, release: () => holder.remove() };
  }

  // ------------------------------------------------------------------ start
  function onTheme() {
    stage?.setTheme(themeNow());
    list.setTheme(themeNow());
    drawFlat();
  }
  document.addEventListener('atlas:themechange', onTheme);
  list.setTheme(themeNow());
  list.update({ selected, hidden });
  // The page is usable while three.js travels: apply the address again once the stage is up.
  let tourStep = ctx.tourKey ? { key: ctx.tourKey, view: ctx.modelView } : null;
  apply(ctx.modelView);
  startStage();

  return {
    update(next) {
      const view = next.modelView ?? { layer: null, hidden: [], cut: null, walk: null, month: null };
      if (next.tourKey) {
        if (!tourCamera.isNew(next.tourKey)) return;
        tourStep = { key: next.tourKey, view };
        apply(view);
        tourCamera.go(tourStep.key, view);
        return;
      }
      tourStep = null;
      if (JSON.stringify(view) !== written) apply(view);
    },
    destroy() {
      destroyed = true;
      timelapse?.destroy();
      tilt.stop();
      window.clearTimeout(urlTimer);
      document.removeEventListener('atlas:themechange', onTheme);
      resized.disconnect();
      stage?.destroy();
      stage = null;
    },
  };
}
