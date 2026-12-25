// sees.js — /atlas/view/sees/<super-kamiokande|icecube>: "What the detector sees". One made-up
// event lights the sensors of a detector model: a Cherenkov ring on Super-Kamiokande's wall, or
// IceCube's strings in time order. sees-model.js decides what lights and when; this module draws
// it on the 3D stage (model3d/scene.js, fetched here and only when this page is open) and on a
// flat canvas that also stands alone without WebGL2. The address holds the event: `cs`.

import * as state from '../state.js';
import { evidenceDetails, h } from '../model3d/layer-list.js';
import { stageColours } from '../model3d/palette.js';
import {
  BADGE, CHOICES, CLAIMS, ICE_ANGLE, ICE_LAYERS, ICE_UM, LIGHT_M_PER_NS, LIT_M, SEEDS, SK_SENSORS, SLOWDOWN,
  WATER_ANGLE, WATER_INDEX, ICE, caseText, drawnColour, iceEvent, iceUnits, iceWords, inFront, leftOut, parseCase,
  random, ringWords, tankOf, unitPlaces, unroll, wallDistance, waterEvent, waterWords, wayLegend, wayName,
} from './sees-model.js';
import { ensureStyles } from './model.js';

const CSS_HREF = '/atlas/sees.css';
const SVG_NS = 'http://www.w3.org/2000/svg';

const PAGES = {
  'super-kamiokande': {
    name: 'Super-Kamiokande',
    lead: 'A fast charged particle in water gives off a cone of light. See the ring it lights on the wall.',
    other: ['icecube', 'IceCube: strings in the ice light up'],
  },
  icecube: {
    name: 'IceCube',
    lead: 'Light sensors frozen into the South Pole ice catch the light of a passing particle. Watch them light up in order.',
    other: ['super-kamiokande', 'Super-Kamiokande: a ring of light on the wall'],
  },
};

/** The detectors sees-more.js draws (sees-more-model.js holds their rules). */
const MORE_LINKS = [['lhcb', 'LHCb'], ['nova-far-detector', 'NOvA'], ['lz', 'LZ'], ['juno', 'JUNO'],
  ['pierre-auger-observatory', 'Pierre Auger']];
const MORE = MORE_LINKS.map(([s]) => s);
const themeNow = () => (document.documentElement.getAttribute('data-theme') === 'projector' ? 'projector' : 'standard');
const INK = {
  standard: { lit: '#ffe08a', dim: '#3b5265', mark: '#ff7d6b' },
  projector: { lit: '#9a3c00', dim: '#c2ccd4', mark: '#1746a2' },
};
const shade = (fraction) => drawnColour(fraction, themeNow() === 'projector');

let styles = null;
function ownStyles() {
  styles ??= new Promise((resolve) => {
    if (document.querySelector(`link[href="${CSS_HREF}"]`)) { resolve(); return; }
    const link = h('link', { rel: 'stylesheet', href: CSS_HREF });
    link.onload = () => resolve();
    link.onerror = () => { link.remove(); styles = null; resolve(); };
    document.head.append(link);
  });
  return styles;
}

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
  const slug = ctx.arg || 'super-kamiokande';
  // The detectors after the first two have their own module, fetched only when one is opened.
  if (MORE.includes(slug)) return (await import('./sees-more.js')).mount(ctx);
  if (!PAGES[slug]) {
    host.body.append(h('div', { class: 'se-none' }, [
      h('p', {}, 'There is no light-up picture at this address.'),
      h('p', {}, h('a', { href: '/atlas/view/sees/super-kamiokande' }, 'What Super-Kamiokande sees')),
      h('p', {}, h('a', { href: '/atlas/view/sees/icecube' }, 'What IceCube sees')),
    ]));
    host.method.parentElement.hidden = true;
    return null;
  }
  const water = slug === 'super-kamiokande';
  const page = PAGES[slug];
  const loading = h('p', { class: 'loading-note', role: 'status' }, 'Loading…');
  host.body.replaceChildren(loading);
  let bundle;
  try {
    [bundle] = await Promise.all([loader.getModel(slug), ensureStyles(), ownStyles()]);
  } catch (error) {
    host.fail(`This detector could not be loaded: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }
  loading.remove();

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const places = water ? unitPlaces(bundle, SK_SENSORS) : null;
  const tank = water ? tankOf(places) : null;
  const units = water ? null : iceUnits(bundle);

  let choice = parseCase(slug, ctx.seesCase);
  let event = null;
  let litAt = new Map(); // IceCube: "layer:index" -> time, ns
  let now = 0; // IceCube: the time shown, ns after the first light
  let stage = null;
  let animation = 0;
  let destroyed = false;
  let written = null;

  host.setTitle('What the detector sees');
  host.setSubtitle(water ? 'Super-Kamiokande: a Cherenkov ring on the wall' : 'IceCube: strings lighting up');

  // ------------------------------------------------------------------ controls
  const radioSet = (id, legend, rows) => h('fieldset', { class: 'fp-set', id }, [
    h('legend', {}, legend),
    ...rows.map(([value, label]) => h('label', { class: 'fp-choice' }, [
      h('input', { type: 'radio', name: id, value }), h('span', {}, label),
    ])),
  ]);
  const kindSet = radioSet('se-kind', water ? 'Particle' : 'Event', CHOICES[slug].kinds);
  const waySet = radioSet('se-way', 'Where it goes', CHOICES[slug].ways.map(([id, name]) => [id, name]));
  const again = h('button', { type: 'button', class: 'text-btn m3-btn', id: 'se-again' }, 'Another made-up event');
  const number = h('span', { class: 'se-number', id: 'se-number' });
  const play = h('button', { type: 'button', class: 'text-btn m3-btn', id: 'se-play', hidden: reducedMotion }, 'Play the light-up');
  const slider = h('input', { type: 'range', id: 'se-time', min: '0', max: '1000', step: '1', value: '1000' });
  const timeWords = h('span', { id: 'se-time-words' });
  const clock = water ? null : h('div', { class: 'se-clock' }, [
    h('label', { for: 'se-time' }, ['Time: ', timeWords]), slider,
    h('div', { class: 'se-key' }, [h('span', {}, 'Early'), h('span', { class: 'se-key-bar', 'aria-hidden': 'true' }), h('span', {}, 'Late')]),
    h('p', { class: 'm3-note' }, 'Red marks the first light and blue the last, as in the collaboration’s own event pictures.'),
  ]);
  const controls = h('form', { class: 'se-controls' }, [
    kindSet, waySet, h('div', { class: 'se-buttons' }, [again, water ? null : play, number]),
  ]);
  controls.addEventListener('submit', (e) => e.preventDefault());

  const sentence = h('p', { class: 'se-sentence', id: 'se-sentence' });
  const ring = water ? h('p', { id: 'se-ring' }) : null;

  // ------------------------------------------------------------------ pictures
  const stageBox = h('div', {
    class: 'm3-stage se-stage', id: 'se-stage', role: 'img', 'aria-describedby': 'se-sentence',
    'aria-label': `${page.name} in 3D with the sensors this made-up event lights`,
  });
  const stageWords = h('div', { class: 'm3-stage-words' });
  const turnButtons = [['Turn left', { turn: -20 }], ['Turn right', { turn: 20 }], ['Tilt up', { tilt: 12 }],
    ['Tilt down', { tilt: -12 }], ['Closer', { zoom: 0.8 }], ['Farther', { zoom: 1.25 }]].map(([label, by]) => {
    const button = h('button', { type: 'button', class: 'text-btn m3-btn' }, label);
    button.addEventListener('click', () => stage?.nudge(by));
    return button;
  });
  const turns = h('div', { class: 'm3-controls se-turns', role: 'group', 'aria-label': 'Turn the 3D view' }, turnButtons);
  turns.hidden = true;
  const canvas = h('canvas', { class: 'se-flat', id: 'se-flat', role: 'img', 'aria-describedby': 'se-sentence' });
  canvas.setAttribute('aria-label', water
    ? 'The inside of the tank opened out flat: roof, wall and floor, with the lit sensors'
    : 'The IceCube strings seen from the side, with the lit sensors');
  const flatCaption = water
    ? 'The tank opened out flat: the roof above, the wall as a strip, the floor below. The cross marks where the particle was heading.'
    : 'The same event seen from the side, looking north: east to the right, depth downwards. Strings behind one another overlap.';

  const sources = () => loader.getSources();
  const root = h('div', { class: 'se-root' }, [
    h('p', { class: 'm3-lead' }, page.lead),
    h('p', { class: 'se-badge', id: 'se-badge' }, BADGE),
    h('p', {}, h('a', { href: `/atlas/view/sees/${page.other[0]}` }, page.other[1])),
    h('p', { class: 'se-others' }, ['More detectors: ', ...MORE_LINKS.flatMap(([s, name], i) => [
      i ? ' · ' : '', h('a', { href: `/atlas/view/sees/${s}` }, name),
    ])]),
    controls,
    sentence,
    stageWords, stageBox, turns,
    clock,
    h('figure', { class: 'se-figure' }, [canvas, h('figcaption', { class: 'm3-note' }, flatCaption)]),
    water ? h('section', { 'aria-labelledby': 'se-ring-h' }, [
      h('h3', { class: 'm3-heading', id: 'se-ring-h' }, 'How big the ring is'), ring,
    ]) : null,
    h('section', { class: 'se-leaves', 'aria-labelledby': 'se-leaves-h' }, [
      h('h3', { class: 'm3-heading', id: 'se-leaves-h' }, 'What this leaves out'),
      h('ul', { id: 'se-left' }),
    ]),
    evidenceDetails(CLAIMS[slug], sources),
  ].filter(Boolean));
  host.body.append(root);
  host.method.append(...(water ? [
    h('p', {}, `A particle moving at speed β (as a share of the speed of light) in water of refractive index n gives off light at an angle θ to its path, with cos θ = 1 / (n β). With n = ${WATER_INDEX} and β = 1, θ = ${WATER_ANGLE.toFixed(1)}°. A sensor lights when the line from the particle’s starting point to the sensor makes about that angle with its path. On a flat surface at distance d, square on to the path, that is a circle of radius d × tan θ.`),
  ] : [
    h('p', {}, `The ice’s refractive index at ${ICE_UM * 1000} nm, from the formulas of the South Pole ice study, is ${ICE.phase.toFixed(3)} for the angle (θ = ${ICE_ANGLE.toFixed(1)}°) and ${ICE.group.toFixed(3)} for the speed of a pulse of light. The muon is taken to move at practically the speed of light in vacuum, c = ${LIGHT_M_PER_NS} m per nanosecond.`),
    h('p', {}, 'For a sensor at distance r from the track, at s along it, the light left the muon at s − r / tan θ and travelled r / sin θ through the ice. For a cascade the light travels straight from one point.'),
  ]));

  // ------------------------------------------------------------------ drawing
  const duration = () => Math.max(event.duration, 1);
  const stageStyle = () => {
    const ink = INK[themeNow()];
    if (water) {
      const hits = new Set(event.hits);
      stage.styleUnits(SK_SENSORS, (i, p) => {
        if (hits.has(i)) return { colour: ink.lit, scale: 1.5, lit: true };
        return inFront(p, tank) ? null : { colour: ink.dim, scale: 0.7 };
      });
      return;
    }
    for (const layer of ICE_LAYERS) {
      const large = LIT_M / bundle.layers.find((l) => l.id === layer).geom.unit_d; // the same for every string
      stage.styleUnits(layer, (i) => {
        const t = litAt.get(`${layer}:${i}`);
        return t === undefined || t > now ? { colour: ink.dim, scale: 0.8 }
          : { colour: shade(t / duration()), scale: large, lit: true };
      });
    }
  };

  function drawFlat() {
    // The key shows the colours as they are drawn in this theme.
    if (clock) clock.querySelector('.se-key-bar').style.background = `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map(shade).join(', ')})`;
    const width = Math.max(Math.floor(canvas.parentElement.clientWidth), 260);
    const limit = water ? 640 : 760;
    const w = Math.min(width, limit);
    const colours = stageColours(themeNow());
    const ink = INK[themeNow()];
    const view = water
      ? { x: [-Math.PI * tank.radius, Math.PI * tank.radius], y: [-tank.half - 2 * tank.radius, tank.half + 2 * tank.radius] }
      : { x: [-640, 640], y: [1360, 2540] };
    const scale = (w - 8) / (view.x[1] - view.x[0]);
    const height = Math.round((view.y[1] - view.y[0]) * scale) + 8;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${height}px`;
    const g = canvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = colours.background;
    g.fillRect(0, 0, w, height);
    const at = (x, y) => [4 + (x - view.x[0]) * scale, 4 + (y - view.y[0]) * scale];
    const dot = ([x, y], r, colour) => {
      g.fillStyle = colour;
      g.beginPath();
      g.arc(x, y, r, 0, 2 * Math.PI);
      g.fill();
    };
    if (water) {
      g.strokeStyle = colours.floor;
      const { radius, half } = tank;
      const [x0, y0] = at(view.x[0], -half);
      const [x1, y1] = at(view.x[1], half);
      g.strokeRect(x0, y0, x1 - x0, y1 - y0);
      for (const y of [-half - radius, half + radius]) {
        const [cx, cy] = at(0, y);
        g.beginPath();
        g.arc(cx, cy, radius * scale, 0, 2 * Math.PI);
        g.stroke();
      }
      const hits = new Set(event.hits);
      const small = Math.max(0.28 * scale, 0.7);
      places.forEach((p, i) => {
        if (!hits.has(i)) dot(at(...unroll(p, tank)), small * 0.7, ink.dim);
      });
      for (const i of event.hits) dot(at(...unroll(places[i], tank)), Math.max(small * 1.5, 1.6), ink.lit);
      // Where the particle was heading.
      const { distance } = wallDistance(event.vertex, event.dir, tank);
      const end = event.vertex.map((v, i) => v + distance * event.dir[i]);
      if (event.face !== 'wall') end[1] = Math.sign(end[1]) * half;
      const [cx, cy] = at(...unroll(end, tank));
      g.strokeStyle = ink.mark;
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(cx - 7, cy - 7); g.lineTo(cx + 7, cy + 7);
      g.moveTo(cx - 7, cy + 7); g.lineTo(cx + 7, cy - 7);
      g.stroke();
      g.fillStyle = colours.muted;
      g.font = `${themeNow() === 'projector' ? 17 : 13}px system-ui, sans-serif`;
      g.fillText('Roof', ...at(view.x[0] + 4, -half - radius));
      g.fillText('Floor', ...at(view.x[0] + 4, half + radius));
    } else {
      for (const u of units) {
        if (!(litAt.get(`${u.layer}:${u.index}`) <= now)) dot(at(u.at[0], -u.at[1]), Math.max(2.4 * scale, 0.6), ink.dim);
      }
      for (const hit of event.hits) {
        if (hit.t > now) break;
        const { at: p } = hit.unit;
        dot(at(p[0], -p[1]), Math.max(9 * scale, 2.2), shade(hit.t / duration()));
      }
      g.fillStyle = colours.muted;
      g.strokeStyle = colours.muted;
      g.lineWidth = 2;
      g.font = `${themeNow() === 'projector' ? 17 : 13}px system-ui, sans-serif`;
      for (const depth of [1450, 2450]) g.fillText(`${depth.toLocaleString('en-US')} m down`, ...at(-636, depth + (depth < 2000 ? -30 : 66)));
      const [bx, by] = at(340, 2510);
      g.beginPath();
      g.moveTo(bx, by); g.lineTo(bx + 250 * scale, by);
      g.stroke();
      g.fillText('250 m', bx, by - 6);
    }
    canvas.dataset.lit = String(water ? event.hits.length : event.hits.filter((x) => x.t <= now).length);
  }

  function showTime(t) {
    now = t;
    slider.value = String(Math.round((now / duration()) * 1000));
    const words = `${(now / 1000).toFixed(2)} millionths of a second after the first light`;
    timeWords.textContent = words;
    slider.setAttribute('aria-valuetext', words);
    if (stage) stageStyle();
    drawFlat();
  }

  function stop() {
    window.cancelAnimationFrame(animation);
    animation = 0;
  }
  function playIt() {
    stop();
    if (reducedMotion) { showTime(event.duration); return; }
    let start = null;
    showTime(0);
    const step = (time) => {
      start ??= time;
      const t = Math.min(((time - start) * 1e6) / SLOWDOWN, event.duration);
      showTime(t);
      if (t < event.duration && !destroyed) animation = window.requestAnimationFrame(step);
    };
    animation = window.requestAnimationFrame(step);
  }

  // ------------------------------------------------------------------ one event
  function apply(next, { byReader = false, autoplay = false } = {}) {
    stop();
    choice = next;
    for (const input of kindSet.querySelectorAll('input')) input.checked = input.value === choice.kind;
    for (const input of waySet.querySelectorAll('input')) {
      input.checked = input.value === choice.way;
      input.nextElementSibling.textContent = wayName(slug, choice.kind, input.value);
    }
    waySet.querySelector('legend').textContent = wayLegend(choice.kind);
    number.textContent = `Made-up event number ${choice.seed}`;
    event = water ? waterEvent(places, choice) : iceEvent(units, choice);
    if (water) {
      sentence.textContent = waterWords(choice, event, places.length);
      ring.textContent = ringWords(event);
      if (stage) stageStyle();
      drawFlat();
    } else {
      litAt = new Map(event.hits.map((x) => [`${x.unit.layer}:${x.unit.index}`, x.t]));
      sentence.textContent = iceWords(choice, event, units.length);
      if (autoplay && !reducedMotion) playIt(); else showTime(event.duration);
    }
    root.querySelector('#se-left').replaceChildren(...leftOut(slug, choice.kind).map((s) => h('li', {}, s)));
    root.dataset.event = caseText(choice);
    root.dataset.lit = String(event.hits.length);
    if (byReader) {
      written = caseText(choice);
      const current = state.get();
      if (current.entity?.type === 'view' && String(current.entity.slug).split('/')[0] === 'sees') {
        state.patchQuietly({ seesCase: written });
      }
      host.announce(sentence.textContent);
    }
  }

  const picked = (set) => set.querySelector('input:checked').value;
  controls.addEventListener('change', () => {
    apply({ ...choice, kind: picked(kindSet), way: picked(waySet) }, { byReader: true, autoplay: true });
  });
  again.addEventListener('click', () => {
    // The next number is drawn from this one, so that the walk through events can be repeated.
    const seed = 1 + Math.floor(random(choice.seed * 7919)() * SEEDS);
    apply({ ...choice, seed }, { byReader: true, autoplay: true });
  });
  play.addEventListener('click', playIt);
  slider.addEventListener('input', () => { stop(); showTime((Number(slider.value) / 1000) * event.duration); });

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
    pictures.push({
      url: canvas.toDataURL('image/png'), w: flatW, height: (flatW * canvas.height) / canvas.width,
    });
    const svg = document.createElementNS(SVG_NS, 'svg');
    const add = (name, attributes, words) => {
      const el = document.createElementNS(SVG_NS, name);
      for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, String(value));
      if (words !== undefined) el.textContent = words;
      svg.append(el);
    };
    const size = themeNow() === 'projector' ? 17 : 14;
    const total = pictures.reduce((sum, p) => sum + p.height, 0) + size * 4;
    for (const [key, value] of Object.entries({ width, height: total, viewBox: `0 0 ${width} ${total}` })) svg.setAttribute(key, String(value));
    add('rect', { x: 0, y: 0, width, height: total, fill: colours.background });
    let y = size * 2;
    for (const words of [`${page.name}: made-up event ${caseText(choice)}`, BADGE]) {
      add('text', { x: 12, y, fill: colours.text, 'font-size': size, 'font-family': 'Inter, system-ui, sans-serif' }, words);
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
    const notes = [BADGE, sentence.textContent, ...(water ? [ringWords(event)] : []), ...leftOut(slug, choice.kind)];
    const used = new Set(CLAIMS[slug].flatMap((c) => c.sourceIds));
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

  // ------------------------------------------------------------------ start
  let framed = ''; // the stage's size when the strings were last framed
  async function startStage() {
    const fail = (words) => {
      stageBox.hidden = true;
      turns.hidden = true;
      stageWords.replaceChildren(h('p', { class: 'm3-fallback-words' }, words));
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
        theme: themeNow(), models: [{ bundle }], reducedMotion, view: 'sees',
        from: water ? null : [0.25, 0.22, 1], // nearly as the flat picture: looking north
        onChange: (change) => {
          if (change.type !== 'lost' || destroyed) return;
          stage.destroy();
          stage = null;
          fail('The 3D view stopped. Reload to try again.');
        },
      });
      const shown = water ? [SK_SENSORS] : ICE_LAYERS;
      made.setCut(false);
      made.setFigures(false);
      for (const layer of bundle.layers) if (!shown.includes(layer.id)) made.setVisible(layer.id, false);
      stage = made;
      turns.hidden = false;
      stageStyle();
      // The ice above the array is empty: frame the strings, not the whole depth.
      if (!water) made.frame(ICE_LAYERS[0]);
      framed = `${stageBox.clientWidth}x${stageBox.clientHeight}`;
      root.dataset.stage = '3d';
    } catch (error) {
      window.console.error(error);
      if (!destroyed) fail('The 3D view did not load. The flat drawing below shows the same event.');
    }
  }

  apply(choice);
  host.setExporter(exportPicture);
  const onTheme = () => {
    stage?.setTheme(themeNow());
    if (stage) stageStyle();
    drawFlat();
  };
  document.addEventListener('atlas:themechange', onTheme);
  const resized = new ResizeObserver(() => {
    drawFlat();
    const size = `${stageBox.clientWidth}x${stageBox.clientHeight}`;
    if (!water && stage && framed && size !== framed) stage.frame(ICE_LAYERS[0]);
    if (stage) framed = size;
  });
  resized.observe(root);
  startStage().then(() => {
    if (!destroyed && !water && !reducedMotion) playIt();
  });

  return {
    update(next) {
      const wanted = next.seesCase ?? null;
      if (wanted !== written && caseText(parseCase(slug, wanted)) !== caseText(choice)) {
        written = wanted;
        apply(parseCase(slug, wanted));
      }
    },
    destroy() {
      destroyed = true;
      stop();
      document.removeEventListener('atlas:themechange', onTheme);
      resized.disconnect();
      stage?.destroy();
      stage = null;
    },
  };
}
