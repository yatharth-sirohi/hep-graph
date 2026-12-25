// sees-more.js — "What the detector sees" for LHCb, NOvA, LZ, JUNO and the Pierre Auger
// Observatory. sees.js hands these addresses over; the two older detectors stay in sees.js.
// The sourced numbers and quotes come from /atlas/sees/<slug>.json, the rules from
// sees-more-model.js. A flat drawing on a canvas stands alone; the 3D stage (fetched only here)
// shows the model with the sensors or layers this made-up event reaches.

import * as state from '../state.js';
import { evidenceDetails, h } from '../model3d/layer-list.js';
import { stageColours } from '../model3d/palette.js';
import { ensureStyles } from './model.js';
import { drawnColour, random, unitPlaces } from './sees-model.js';
import {
  BADGE, SEEDS, augerEvent, caseText, junoEvent, leftOut, lhcbEvent, lzEvent, novaEvent, parseCase, words,
} from './sees-more-model.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const UNIT_LAYER = { lz: 'tpc-sensors', juno: 'large-sensors', 'pierre-auger-observatory': 'main-array' };
export const PAGES = {
  lhcb: 'LHCb: layer after layer',
  'nova-far-detector': 'NOvA: tracks in crossed cells',
  lz: 'LZ: two flashes in liquid xenon',
  juno: 'JUNO: a glowing sphere',
  'pierre-auger-observatory': 'Pierre Auger: an air shower on the plain',
};

const themeNow = () => (document.documentElement.getAttribute('data-theme') === 'projector' ? 'projector' : 'standard');
const INK = {
  standard: { lit: '#ffe08a', dim: '#3b5265', mark: '#ff7d6b', faint: '#8a7a45' },
  projector: { lit: '#9a3c00', dim: '#c2ccd4', mark: '#1746a2', faint: '#d29a78' },
};

function hasWebGL2() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(gl);
  } catch (error) {
    return false;
  }
}

export async function mount(ctx) {
  const { host, loader } = ctx;
  const slug = ctx.arg;
  const loading = h('p', { class: 'loading-note', role: 'status' }, 'Loading…');
  host.body.replaceChildren(loading);
  let bundle;
  let data;
  try {
    [bundle, data] = await Promise.all([
      loader.getModel(slug),
      fetch(`/atlas/sees/${slug}.json`).then((r) => {
        if (!r.ok) throw new Error(`its numbers were not found (${r.status})`);
        return r.json();
      }),
      ensureStyles(), ensureSheet(),
    ]);
  } catch (error) {
    host.fail(`This detector could not be loaded: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }
  loading.remove();

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const unitLayer = UNIT_LAYER[slug] ?? null;
  const places = unitLayer ? unitPlaces(bundle, unitLayer) : null;
  const claims = Object.values(data.claims);
  const layerName = (id) => bundle.layers.find((l) => l.id === id)?.name ?? id;

  let choice = parseCase(data, ctx.seesCase);
  let event = null;
  let stage = null;
  let destroyed = false;
  let written = null;

  host.setTitle('What the detector sees');
  host.setSubtitle(PAGES[slug]);

  const radioSet = (id, legend, rows) => h('fieldset', { class: 'fp-set', id }, [
    h('legend', {}, legend),
    ...rows.map(([value, label]) => h('label', { class: 'fp-choice' }, [
      h('input', { type: 'radio', name: id, value }), h('span', {}, label),
    ])),
  ]);
  const kindSet = radioSet('se-kind', data.kindLegend, data.kinds.map((k) => [k.id, k.label]));
  const levelSet = radioSet('se-level', data.levelLegend, data.levels.map((l) => [l.id, l.label]));
  const fixed = h('p', { class: 'm3-note', id: 'se-fixed', hidden: true });
  const again = h('button', { type: 'button', class: 'text-btn m3-btn', id: 'se-again' }, 'Another made-up event');
  const number = h('span', { class: 'se-number', id: 'se-number' });
  const controls = h('form', { class: 'se-controls' }, [kindSet, levelSet, fixed, h('div', { class: 'se-buttons' }, [again, number])]);
  controls.addEventListener('submit', (e) => e.preventDefault());
  const sentence = h('p', { class: 'se-sentence', id: 'se-sentence' });

  const stageBox = h('div', {
    class: 'm3-stage se-stage', id: 'se-stage', role: 'img', 'aria-describedby': 'se-sentence',
    'aria-label': `${data.name} in 3D with what this made-up event reaches`,
  });
  const stageWords = h('div', { class: 'm3-stage-words' });
  const turns = h('div', { class: 'm3-controls se-turns', role: 'group', 'aria-label': 'Turn the 3D view' },
    [['Turn left', { turn: -20 }], ['Turn right', { turn: 20 }], ['Tilt up', { tilt: 12 }],
      ['Tilt down', { tilt: -12 }], ['Closer', { zoom: 0.8 }], ['Farther', { zoom: 1.25 }]].map(([label, by]) => {
      const button = h('button', { type: 'button', class: 'text-btn m3-btn' }, label);
      button.addEventListener('click', () => stage?.nudge(by));
      return button;
    }));
  turns.hidden = true;
  const canvas = h('canvas', { class: 'se-flat', id: 'se-flat', role: 'img', 'aria-describedby': 'se-sentence' });
  const CAPTIONS = {
    lhcb: 'From above: the beam goes to the right from the collision point. Lit layers are bright, those with only a faint trace are duller; the line is the particle’s path, dashed for a particle without charge.',
    'nova-far-detector': 'Two views of the same event: from the side (top picture) and from above (bottom picture). Each mark is a lit cell. Up and down is stretched compared with left to right.',
    lz: 'The top and bottom arrays of sensors, seen from above; a bigger dot caught more light. The top shows S1 and S2 together; the bottom shows S1 only, with dots drawn larger for the same light. Below them, the time of the two flashes.',
    juno: 'All the large sensors on the sphere, unrolled like a map of the world. A bright dot caught light.',
    'pierre-auger-observatory': 'The array from above, north up. Red tanks were reached first, blue last; a bigger dot had a stronger signal.',
  };
  canvas.setAttribute('aria-label', CAPTIONS[slug]);
  const signals = h('ul', { id: 'se-signals' });

  const sources = () => loader.getSources();
  const root = h('div', { class: 'se-root' }, [
    h('p', { class: 'm3-lead' }, data.lead),
    h('p', { class: 'se-badge', id: 'se-badge' }, BADGE),
    h('p', { class: 'se-others' }, ['More detectors: ', ...others(slug)]),
    controls,
    sentence,
    stageWords, stageBox, turns,
    h('figure', { class: 'se-figure' }, [canvas, h('figcaption', { class: 'm3-note' }, CAPTIONS[slug])]),
    h('section', { 'aria-labelledby': 'se-signals-h' }, [
      h('h3', { class: 'm3-heading', id: 'se-signals-h' }, 'What each part records'), signals,
    ]),
    h('section', { class: 'se-leaves', 'aria-labelledby': 'se-leaves-h' }, [
      h('h3', { class: 'm3-heading', id: 'se-leaves-h' }, 'What this leaves out'),
      h('ul', {}, leftOut(slug).map((s) => h('li', {}, s))),
    ]),
    evidenceDetails(claims, sources),
  ]);
  host.body.append(root);
  host.method.append(...method().map((s) => h('p', {}, s)));

  function method() {
    const v = data.numbers;
    if (slug === 'lhcb') return [`The path bends once, at 5 m, by 0.3 × ${v.fieldTm} Tm × charge ÷ momentum (radians). A layer records a signal if the path crosses it before the particle stops. Muon stations past the calorimeters need ${v.muonMinGeV} GeV/c.`];
    if (slug === 'nova-far-detector') return [`A muon’s length is its energy ÷ ${v.mipMeVPerCm} MeV per cm. Each cell is ${v.cellWidthM * 100} cm wide and each plane ${v.planeDepthM * 100} cm deep; even planes measure across, odd planes up and down.`];
    if (slug === 'lz') return [`S1 = energy × ${v.phePerKeV} photoelectrons per keV (halved for a nucleus recoil). S2 = freed electrons × ${v.photonsPerElectron} photons each, a tenth of them counted. S2 is late by depth ÷ full height × ${v.maxDriftUs} µs.`];
    if (slug === 'juno') return [`Photoelectrons = energy × ${v.pePerMeV.toLocaleString('en-US')} per MeV. They are shared among the large sensors by how large each looks from the flash, and drawn at random (Poisson).`];
    return [`The signal at 1000 m is S = (E / ${v.aEV / 1e17} × 10¹⁷ eV) to the power 1 / ${v.b}, in VEM. Farther out it falls as a power of the distance. A tank’s time is its distance along the shower’s way ÷ the speed of light.`];
  }

  // ------------------------------------------------------------------ the flat drawing
  function setUp(width, height, colours) {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const g = canvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = colours.background;
    g.fillRect(0, 0, width, height);
    g.font = `${themeNow() === 'projector' ? 16 : 12}px system-ui, sans-serif`;
    return g;
  }
  const dot = (g, x, y, r, colour) => {
    g.fillStyle = colour;
    g.beginPath();
    g.arc(x, y, r, 0, 2 * Math.PI);
    g.fill();
  };
  const bar = (g, x, y, length, label, colours) => {
    g.strokeStyle = colours.muted;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, y); g.lineTo(x + length, y);
    g.stroke();
    g.fillStyle = colours.muted;
    g.fillText(label, x, y - 5);
  };

  function drawFlat() {
    const colours = stageColours(themeNow());
    const ink = INK[themeNow()];
    const w = Math.min(Math.max(Math.floor(canvas.parentElement.clientWidth), 260), 720);
    let marks = 0;
    if (slug === 'lhcb') {
      const height = Math.round(Math.max(w * 0.55, 220));
      const g = setUp(w, height, colours);
      const sx = (z) => 8 + (z + 1) * ((w - 16) / 21);
      const sy = (x) => height / 2 - x * ((height - 30) / 13);
      for (const { layer: id } of data.signals) {
        const s = event.spans[id];
        const what = event.signals[id];
        const left = sx(s.z0);
        const wide = Math.max(sx(s.z1) - left, 3);
        g.fillStyle = !what ? ink.dim : what === 'faint' ? ink.faint : ink.lit;
        g.globalAlpha = what ? 1 : 0.45;
        g.fillRect(left, sy(s.half), wide, sy(-s.half) - sy(s.half));
        g.globalAlpha = 1;
        if (what) marks += 1;
      }
      g.strokeStyle = ink.mark;
      g.lineWidth = 2.5;
      g.setLineDash(event.q ? [] : [6, 5]);
      g.beginPath();
      event.path.forEach(([z, x], i) => (i ? g.lineTo(sx(z), sy(x)) : g.moveTo(sx(z), sy(x))));
      g.stroke();
      g.setLineDash([]);
      dot(g, sx(0), sy(0), 4, ink.mark);
      bar(g, 10, height - 8, sx(5) - sx(0), '5 m', colours);
    } else if (slug === 'nova-far-detector') {
      const z0 = event.start[2] - 1;
      const span = Math.max(event.length + 2, 7);
      // Metres shown up and down in each picture: 3, or more when the track wanders farther.
      const middles = {};
      let across = 3;
      for (const view of ['x', 'y']) {
        const us = event.hits.filter((x) => x.view === view).map((x) => x.u);
        const [low, high] = us.length ? [Math.min(...us), Math.max(...us)] : [0, 0];
        middles[view] = (low + high) / 2;
        across = Math.max(across, high - low + 0.6);
      }
      const panel = Math.round(Math.max(w * 0.3, 130));
      const g = setUp(w, panel * 2 + 36, colours);
      const sx = (z) => 6 + (z - z0) * ((w - 12) / span);
      for (const [view, top, label] of [['y', 0, 'From the side'], ['x', panel + 8, 'From above']]) {
        g.strokeStyle = colours.floor;
        g.strokeRect(1, top + 1, w - 2, panel - 2);
        g.fillStyle = colours.muted;
        g.fillText(label, 6, top + 15);
        for (const hit of event.hits.filter((x) => x.view === view)) {
          const y = top + panel / 2 - (hit.u - middles[view]) * (panel / across);
          g.fillStyle = ink.lit;
          g.fillRect(sx(hit.z) - 1.5, y - 1.5, 3, 3);
          marks += 1;
        }
      }
      bar(g, 8, panel * 2 + 30, (w - 12) / span, `1 m along; each picture is ${across.toFixed(1)} m high`, colours);
    } else if (slug === 'lz') {
      const half = Math.floor(w / 2);
      const height = half + 110;
      const g = setUp(w, height, colours);
      const radius = 0.73;
      const scale = (half - 14) / (2 * radius);
      for (const [top, cx, label] of [[true, half / 2, 'Top sensors'], [false, half + half / 2, 'Bottom sensors']]) {
        places.forEach((p, i) => {
          if ((p[1] > 0) !== top) return;
          const count = (top ? event.s2[i] : 0) + event.s1[i];
          const x = cx + p[0] * scale;
          const y = half / 2 + 8 + p[2] * scale;
          dot(g, x, y, count ? Math.min(1.2 + Math.sqrt(count) * (top ? 0.12 : 0.5), 8) : 1, count ? ink.lit : ink.dim);
          if (count) marks += 1;
        });
        g.fillStyle = colours.muted;
        g.fillText(label, cx - half / 2 + 4, 14);
      }
      // The time line: S1 at once, S2 after the drift.
      const base = height - 22;
      const sx = (us) => 12 + us * ((w - 24) / data.numbers.maxDriftUs);
      g.strokeStyle = colours.muted;
      g.beginPath();
      g.moveTo(sx(0), base); g.lineTo(sx(data.numbers.maxDriftUs), base);
      g.stroke();
      const tall = (count) => 8 + 52 * Math.min(Math.log10(1 + count) / 5.5, 1);
      for (const [name, us, count] of [['S1', 0, event.s1Total], ['S2', event.delayUs, event.s2Total]]) {
        g.fillStyle = ink.mark;
        g.fillRect(sx(us) - 2, base - tall(count), 4, tall(count));
        g.fillText(name, Math.min(sx(us) + 5, w - 22), base - tall(count) + 10);
      }
      g.fillStyle = colours.muted;
      g.fillText(`0 to ${data.numbers.maxDriftUs} µs. Spike height grows with the light, on a squeezed scale.`, 12, height - 6, w - 24);
    } else if (slug === 'juno') {
      const height = Math.round(w / 2);
      const g = setUp(w, height, colours);
      places.forEach(([x, y, z], i) => {
        const lon = Math.atan2(z, x);
        const lat = Math.asin(y / Math.hypot(x, y, z));
        const px = ((lon + Math.PI) / (2 * Math.PI)) * (w - 4) + 2;
        const py = (0.5 - lat / Math.PI) * (height - 4) + 2;
        const count = event.pe[i];
        g.fillStyle = count ? ink.lit : ink.dim;
        const size = count ? Math.min(1 + count * 0.6, 4) : 0.8;
        g.fillRect(px - size / 2, py - size / 2, size, size);
        if (count) marks += 1;
      });
    } else {
      const g = setUp(w, w, colours);
      const reach = 40000;
      const sx = (x) => w / 2 + x * ((w / 2 - 6) / reach);
      for (const p of places) dot(g, sx(p[0]), sx(p[2]), 1, ink.dim);
      for (const hit of event.hits) {
        dot(g, sx(hit.at[0]), sx(hit.at[2]), Math.min(2 + Math.log10(hit.signal) * 1.6, 8),
          drawnColour(event.duration ? hit.t / event.duration : 0, themeNow() === 'projector'));
        marks += 1;
      }
      const [cx, , cz] = event.core;
      g.strokeStyle = ink.mark;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(sx(cx) - 6, sx(cz) - 6); g.lineTo(sx(cx) + 6, sx(cz) + 6);
      g.moveTo(sx(cx) - 6, sx(cz) + 6); g.lineTo(sx(cx) + 6, sx(cz) - 6);
      g.stroke();
      bar(g, 10, w - 10, sx(10000) - sx(0), '10 km', colours);
    }
    canvas.dataset.lit = String(marks);
  }

  // ------------------------------------------------------------------ the 3D stage
  function styleStage() {
    if (!stage) return;
    const ink = INK[themeNow()];
    if (slug === 'lhcb') {
      for (const { layer: id } of data.signals) stage.setVisible(id, Boolean(event.signals[id]));
    } else if (slug === 'lz') {
      stage.styleUnits(unitLayer, (i) => (event.s1[i] + event.s2[i]
        ? { colour: ink.lit, scale: Math.min(1 + Math.sqrt(event.s1[i] + event.s2[i]) / 20, 2), lit: true }
        : { colour: ink.dim, scale: 0.6 }));
    } else if (slug === 'juno') {
      stage.styleUnits(unitLayer, (i, p) => (event.pe[i] ? { colour: ink.lit, scale: 1.6, lit: true }
        : p[0] > 0 && p[2] > 0 ? null : { colour: ink.dim, scale: 0.6 }));
    } else if (slug === 'pierre-auger-observatory') {
      const hit = new Map(event.hits.map((x) => [x.index, x]));
      stage.styleUnits(unitLayer, (i) => {
        const x = hit.get(i);
        return x ? {
          colour: drawnColour(event.duration ? x.t / event.duration : 0, themeNow() === 'projector'), scale: 180, lit: true,
        } : { colour: ink.dim, scale: 40 };
      });
    }
  }

  async function startStage() {
    const fail = (text) => {
      stageBox.hidden = true;
      turns.hidden = true;
      stageWords.replaceChildren(h('p', { class: 'm3-fallback-words' }, text));
      root.dataset.stage = 'flat';
    };
    if (!hasWebGL2()) {
      fail('This browser cannot show the 3D view. The flat drawing below shows the same event.');
      return;
    }
    try {
      const scene = await import('../model3d/scene.js');
      if (destroyed) return;
      const made = scene.createStage(stageBox, {
        theme: themeNow(), models: [{ bundle }], reducedMotion, view: 'sees', from: null,
        onChange: (change) => {
          if (change.type !== 'lost' || destroyed) return;
          stage.destroy();
          stage = null;
          fail('The 3D view stopped. Reload to try again.');
        },
      });
      made.setFigures(false);
      if (unitLayer) {
        made.setCut(false);
        for (const layer of bundle.layers) if (layer.id !== unitLayer) made.setVisible(layer.id, false);
      } else if (slug === 'lhcb') {
        made.setCut(false);
        for (const layer of bundle.layers) if (!data.signals.some((s) => s.layer === layer.id)) made.setVisible(layer.id, false);
      }
      stage = made;
      turns.hidden = false;
      styleStage();
      root.dataset.stage = '3d';
    } catch (error) {
      window.console.error(error);
      if (!destroyed) fail('The 3D view did not load. The flat drawing below shows the same event.');
    }
  }

  // ------------------------------------------------------------------ one event
  function make() {
    if (slug === 'lhcb') return lhcbEvent(data, bundle.layers, choice);
    if (slug === 'nova-far-detector') return novaEvent(data, choice);
    if (slug === 'lz') return lzEvent(data, places, choice);
    if (slug === 'juno') return junoEvent(data, places, choice);
    return augerEvent(data, places, choice);
  }
  function apply(next, { byReader = false } = {}) {
    choice = next;
    const kind = data.kinds.find((k) => k.id === choice.kind);
    for (const input of kindSet.querySelectorAll('input')) input.checked = input.value === choice.kind;
    for (const input of levelSet.querySelectorAll('input')) input.checked = input.value === choice.level;
    levelSet.hidden = kind.fixed !== undefined;
    fixed.hidden = !levelSet.hidden;
    fixed.textContent = levelSet.hidden ? `This flash is always ${kind.fixed} MeV.` : '';
    number.textContent = `Made-up event number ${choice.seed}`;
    event = make();
    sentence.textContent = words(slug, data, choice, event, layerName);
    signals.replaceChildren(...data.signals.map((s) => h('li', {}, [
      h('strong', {}, `${layerName(s.layer)}: `), s.says,
      slug === 'lhcb' ? ` (${event.signals[s.layer] ? 'signal' : 'nothing'} this time)` : '',
    ])));
    styleStage();
    drawFlat();
    root.dataset.event = caseText(choice);
    if (byReader) {
      written = caseText(choice);
      const current = state.get();
      if (current.entity?.type === 'view' && String(current.entity.slug).split('/')[0] === 'sees') {
        state.patchQuietly({ seesCase: written });
      }
      host.announce(sentence.textContent);
    }
  }
  const picked = (set) => set.querySelector('input:checked')?.value;
  controls.addEventListener('change', () => {
    const kind = data.kinds.find((k) => k.id === picked(kindSet));
    // A fixed flash has one level; coming back from it, the middle energy is taken.
    const was = data.kinds.find((k) => k.id === choice.kind).fixed !== undefined ? data.levels[1].id : picked(levelSet);
    apply({ ...choice, kind: kind.id, level: kind.fixed !== undefined ? kind.level : was }, { byReader: true });
  });
  again.addEventListener('click', () => {
    apply({ ...choice, seed: 1 + Math.floor(random(choice.seed * 7919)() * SEEDS) }, { byReader: true });
  });

  // ------------------------------------------------------------------ Save image
  async function exportPicture() {
    const colours = stageColours(themeNow());
    const width = 800;
    const pictures = [];
    if (stage) {
      const height = Math.round((width * stageBox.clientHeight) / stageBox.clientWidth);
      pictures.push({ url: stage.snapshot({ width: width * 2, height: height * 2 }), w: width, height });
    }
    drawFlat();
    const flatW = Math.min(width, parseFloat(canvas.style.width));
    pictures.push({ url: canvas.toDataURL('image/png'), w: flatW, height: (flatW * canvas.height) / canvas.width });
    const svg = document.createElementNS(SVG_NS, 'svg');
    const add = (name, attributes, text) => {
      const el = document.createElementNS(SVG_NS, name);
      for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, String(value));
      if (text !== undefined) el.textContent = text;
      svg.append(el);
    };
    const size = themeNow() === 'projector' ? 17 : 14;
    const total = pictures.reduce((sum, p) => sum + p.height, 0) + size * 4;
    for (const [key, value] of Object.entries({ width, height: total, viewBox: `0 0 ${width} ${total}` })) svg.setAttribute(key, String(value));
    add('rect', { x: 0, y: 0, width, height: total, fill: colours.background });
    let y = size * 2;
    for (const text of [`${data.name}: made-up event ${caseText(choice)}`, BADGE]) {
      add('text', { x: 12, y, fill: colours.text, 'font-size': size, 'font-family': 'Inter, system-ui, sans-serif' }, text);
      y += size * 1.5;
    }
    y = size * 4;
    for (const p of pictures) {
      add('image', { href: p.url, x: (width - p.w) / 2, y, width: p.w, height: p.height });
      y += p.height;
    }
    const holder = h('div', { class: 'export-holder', 'aria-hidden': 'true' });
    holder.append(svg);
    document.body.append(holder);
    const notes = [BADGE, sentence.textContent, ...leftOut(slug)];
    const used = new Set(claims.flatMap((c) => c.sourceIds));
    try {
      const list = await loader.getSources();
      for (const id of used) {
        const source = list.byId[id];
        notes.push(`Source: ${source ? [source.title, source.url].filter(Boolean).join('. ') : id}`);
      }
    } catch (error) {
      notes.push(`Sources: ${[...used].join(', ')}`);
    }
    return { figures: [svg], notes, release: () => holder.remove() };
  }

  apply(choice);
  host.setExporter(exportPicture);
  const onTheme = () => {
    stage?.setTheme(themeNow());
    styleStage();
    drawFlat();
  };
  document.addEventListener('atlas:themechange', onTheme);
  const resized = new ResizeObserver(() => drawFlat());
  resized.observe(root);
  startStage();

  return {
    update(next) {
      const wanted = next.seesCase ?? null;
      if (wanted !== written && caseText(parseCase(data, wanted)) !== caseText(choice)) {
        written = wanted;
        apply(parseCase(data, wanted));
      }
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

/** Links to every other detector that has this page, the two older ones included. */
function others(slug) {
  const all = [['super-kamiokande', 'Super-Kamiokande'], ['icecube', 'IceCube'],
    ...Object.keys(PAGES).map((s) => [s, PAGES[s].split(':')[0]])];
  return all.filter(([s]) => s !== slug).flatMap(([s, name], i) => [
    i ? ' · ' : '', h('a', { href: `/atlas/view/sees/${s}` }, name),
  ]);
}

let sheet = null;
function ensureSheet() {
  sheet ??= new Promise((resolve) => {
    const href = '/atlas/sees.css';
    if (document.querySelector(`link[href="${href}"]`)) { resolve(); return; }
    const link = h('link', { rel: 'stylesheet', href });
    link.onload = () => resolve();
    link.onerror = () => { link.remove(); sheet = null; resolve(); };
    document.head.append(link);
  });
  return sheet;
}
