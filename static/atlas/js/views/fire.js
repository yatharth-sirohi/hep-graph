// fire.js — /atlas/view/fire[/<detector-slug>]: "Fire a particle" (models.md 4.1). A particle
// leaves the collision point of a collider barrel, seen along the beam; model3d/particle-model.js
// says what it does, model3d/scene.js draws the slice (model3d/flat.js where there is no WebGL2),
// and the page says it in words. three.js is fetched here and only when a stage is made.
// The address holds the last track: `fp` particle, `fm` GeV, `fq` charge.

import * as state from '../state.js';
import { createLayerList, createLayerPanel, evidenceDetails, h, layerClaims } from '../model3d/layer-list.js';
import { stageColours } from '../model3d/palette.js';
import {
  ENERGIES, MAX_TRACKS, PARTICLES, STOP_CLAIMS, clampEnergy, dashes, detectorFrom, particle,
  radiusWords, ribbon, simplifications, sliceBundle, trace, trackKindName,
} from '../model3d/particle-model.js';
import { ensureStyles } from './model.js';

const LEAD = 'Pick a particle and send it out from the collision point. See how far it gets.';
const SIMPLIFIED = 'A simplified drawing, not a simulation. The sizes, the field and the muon’s energy loss are sourced; the paths follow simple rules.';
// Where each of the six tracks leaves, degrees from the x axis, and what to call it.
const WAYS = [[30, 'upper right'], [90, 'up'], [150, 'upper left'], [210, 'lower left'], [270, 'down'], [330, 'lower right']];
const DRAW_MS = 1500;
const LINE_PX = 2.5;
const Z = 0.3; // in front of the slice, which ends at z = 0.25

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

const trackName = (t) => {
  const what = particle(t.kind);
  const charge = what.charged ? `, ${t.charge > 0 ? 'positive' : 'negative'} charge` : '';
  return `${trackKindName(t.kind, t.charge)}, ${t.energy} GeV${charge}`;
};

export async function mount(ctx) {
  const { host, loader } = ctx;
  const slug = ctx.arg || 'cms';
  let index;
  try {
    [index] = await Promise.all([loader.getModelIndex(), ensureStyles()]);
  } catch (error) {
    host.fail(`The list of detectors could not be loaded: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }
  const eligible = Object.entries(index.models).filter(([, row]) => row.fire?.ok)
    .sort(([a], [b]) => (b === 'cms') - (a === 'cms'));
  if (!eligible.some(([s]) => s === slug)) {
    const row = index.models[slug];
    host.body.append(h('div', { class: 'fp-none' }, [
      h('p', {}, row ? `${row.name} is not offered here. ${row.fire.reason}` : 'There is no detector model at this address.'),
      h('p', {}, h('a', { href: '/atlas/view/fire' }, 'Fire a particle in another detector')),
    ]));
    host.method.parentElement.hidden = true;
    return null;
  }
  let bundle;
  try {
    bundle = await loader.getModel(slug);
  } catch (error) {
    host.fail(`This detector could not be loaded: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const det = detectorFrom(bundle);
  const slice = sliceBundle(bundle);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const narrow = window.matchMedia('(max-width: 900px)');
  const loadSources = () => loader.getSources();

  let tracks = []; // {n, slot, kind, energy, charge, phi, …trace}
  let count = 0; // tracks fired on this page, for their numbers
  let selected = null;
  const hidden = new Set();
  let stage = null;
  let three = null;
  let flat = null; // {box, module}
  let zoomed = false;
  let width = 0; // of a track, metres
  let animation = 0;
  let destroyed = false;
  let written = 'null';

  host.setTitle('Fire a particle');
  host.setSubtitle(`${bundle.name}, seen along the beam`);

  // ------------------------------------------------------------------ controls
  const radios = (name, rows, checked) => rows.map(([value, label]) => h('label', { class: 'fp-choice' }, [
    h('input', { type: 'radio', name, value, checked: value === checked }), h('span', {}, label),
  ]));
  const kindSet = h('fieldset', { class: 'fp-set', id: 'fp-kind' }, [
    h('legend', {}, 'Particle'), ...radios('fp-kind', PARTICLES.map((p) => [p.id, p.name]), 'muon'),
  ]);
  const chargeSet = h('fieldset', { class: 'fp-set', id: 'fp-charge' }, [
    h('legend', {}, 'Charge'), ...radios('fp-charge', [['-1', 'Negative'], ['1', 'Positive']], '-1'),
  ]);
  const energyLabel = h('label', { for: 'fp-momentum' });
  const slider = h('input', { type: 'range', id: 'fp-momentum', min: '0', max: String(ENERGIES.length - 1), step: '1' });
  let energy = 20;
  const showEnergy = () => {
    energyLabel.textContent = `Energy: ${energy} GeV`;
    slider.setAttribute('aria-valuetext', `${energy} GeV`);
  };
  const setEnergy = (value) => {
    energy = value;
    slider.value = String(ENERGIES.reduce((best, e, i) => (
      Math.abs(Math.log(e / value)) < Math.abs(Math.log(ENERGIES[best] / value)) ? i : best), 0));
    showEnergy();
  };
  slider.addEventListener('input', () => { energy = ENERGIES[Number(slider.value)]; showEnergy(); });
  const chosenKind = () => kindSet.querySelector('input:checked').value;
  const chosenCharge = () => Number(chargeSet.querySelector('input:checked').value);
  const showCharge = () => { chargeSet.hidden = !particle(chosenKind()).charged; };
  kindSet.addEventListener('change', showCharge);

  const fireButton = h('button', { type: 'submit', class: 'text-btn m3-btn fp-fire', id: 'fp-fire' }, 'Fire');
  const clearButton = h('button', { type: 'button', class: 'text-btn m3-btn', id: 'fp-clear' }, 'Clear tracks');
  clearButton.addEventListener('click', () => { setTracks([]); host.announce('Tracks cleared.'); });
  const picker = h('select', { id: 'fp-detector' }, eligible.map(([s, row]) => h('option', { value: s, selected: s === slug }, row.name)));
  picker.addEventListener('change', () => {
    const last = tracks.at(-1);
    ctx.navigate({
      entity: { type: 'view', slug: `fire/${picker.value}` },
      fire: last ? { kind: last.kind, energy: last.energy, charge: last.charge } : null,
    });
  });
  const others = eligible.length < 2 ? Object.entries(index.models)
    .filter(([, row]) => row.level === 'layered' && !row.fire.ok && /collider|forward/.test(row.template))
    .map(([, row]) => h('p', { class: 'm3-note' }, `${row.name} is not offered here. ${row.fire.reason}`)) : [];

  const form = h('form', { class: 'fp-controls' }, [
    kindSet,
    h('div', { class: 'fp-row' }, [
      h('div', { class: 'fp-energy' }, [energyLabel, slider]),
      chargeSet,
      h('div', { class: 'fp-detector' }, [h('label', { for: 'fp-detector' }, 'Detector'), picker]),
    ]),
    h('div', { class: 'fp-buttons' }, [fireButton, clearButton]),
  ]);
  form.addEventListener('submit', (event) => { event.preventDefault(); fire(undefined, true); });

  // ------------------------------------------------------------------ words
  const latest = h('div', { class: 'fp-latest' });
  const list = h('ol', { class: 'fp-tracks', id: 'fp-tracks' });
  function words() {
    const last = tracks.at(-1);
    latest.replaceChildren(...(last ? [
      h('p', { class: 'fp-sentence' }, last.sentence),
      h('p', { class: 'fp-radius' }, radiusWords(last, det)),
      last.note ? h('p', { class: 'm3-note' }, last.note) : null,
      last.dashed ? h('p', { class: 'm3-note' }, 'Dashed line: it leaves no track.') : null,
    ] : [h('p', { class: 'm3-note' }, 'No particle fired yet.')]).filter(Boolean));
    list.replaceChildren(...tracks.map((t) => h('li', { value: String(t.n), 'data-outcome': t.outcome }, [
      h('strong', {}, `${trackName(t)} (${WAYS[t.slot][1]})`),
      h('span', {}, ` ${t.sentence} ${radiusWords(t, det)}${t.note ? ` ${t.note}` : ''}${t.dashed ? ' Dashed line: it leaves no track.' : ''}`),
    ])));
    clearButton.disabled = !tracks.length;
  }

  const facts = (layer) => layer.facts.filter((f) => f.label !== 'Length')
    .map((f) => `${f.label.toLowerCase()} ${f.quantity.display}`).join(', ');
  const numbers = [
    ['Magnetic field inside the coil', `${det.field.quantity.display}. ${det.field.quantity.note ?? ''}`],
    [det.coil.name, facts(det.coil)],
    [det.em.name, facts(det.em)],
    [det.had.name, facts(det.had)],
    ['Energy a muon loses on the way to the muon system', det.muonLossQuantity.display],
  ];
  const claims = [det.coil, det.em, det.had, ...det.muon].flatMap((l) => layerClaims(bundle, l))
    .concat({
      label: `Muon energy loss: ${det.muonLossQuantity.display}`, quote: det.muonLossQuantity.quote,
      locator: det.muonLossQuantity.locator, sourceIds: det.muonLossQuantity.sources,
    }, STOP_CLAIMS.map((c) => ({ ...c, label: `What stops where: ${c.label.toLowerCase()}` })));
  const sourced = h('section', { class: 'fp-numbers', 'aria-labelledby': 'fp-numbers-h' }, [
    h('h3', { class: 'm3-heading', id: 'fp-numbers-h' }, 'The numbers used'),
    h('dl', { class: 'm3-facts' }, numbers.map(([label, value]) => h('div', {}, [h('dt', {}, `${label}:`), ' ', h('dd', {}, value)]))),
    evidenceDetails(claims, loadSources),
  ]);

  // ------------------------------------------------------------------ the picture
  const stageBox = h('div', {
    class: 'm3-stage fp-stage', id: 'fp-stage', role: 'img',
    'aria-label': `${bundle.name} seen along the beam, with your tracks`, 'aria-describedby': 'fp-tracks',
  });
  const stageWords = h('div', { class: 'm3-stage-words' });
  const badges = h('div', { class: 'fp-badges', 'aria-hidden': 'true' });
  const zoomButton = h('button', { type: 'button', class: 'text-btn m3-btn', id: 'fp-zoom', hidden: true }, 'Zoom in on the middle');
  zoomButton.addEventListener('click', () => {
    zoomed = !zoomed;
    if (zoomed) stage.frame(det.had.id); else stage.setFigures(false);
    zoomButton.textContent = zoomed ? 'Show the whole detector' : 'Zoom in on the middle';
  });

  const legend = createLayerList({
    bundle: slice, onPick: (id, fromKeyboard) => select(id, fromKeyboard), onToggle: toggle,
  });
  const panel = createLayerPanel({
    bundle: slice, loadSources,
    onStep: (by) => {
      const shown = slice.layers.filter((l) => !hidden.has(l.id)).map((l) => l.id);
      if (!shown.length) return;
      const at = shown.indexOf(selected);
      select(shown[at < 0 ? 0 : (at + by + shown.length) % shown.length]);
    },
  });
  function select(id, fromKeyboard = false) {
    selected = slice.layers.some((l) => l.id === id) ? id : null;
    stage?.select(selected);
    legend.update({ selected, hidden });
    panel.show(selected, { focus: fromKeyboard });
    if (selected && narrow.matches) panel.element.scrollIntoView({ block: 'nearest' });
    drawFlat();
  }
  function toggle(id) {
    if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
    stage?.setVisible(id, !hidden.has(id));
    legend.update({ selected, hidden });
    drawFlat();
  }

  const root = h('div', { class: 'fp-root' }, [
    h('p', { class: 'm3-lead' }, LEAD),
    h('div', { class: 'fp-top' }, [
      h('div', { class: 'fp-console' }, [form, ...others, latest]),
      h('div', { class: 'fp-view' }, [
        h('p', { class: 'm3-note fp-simplified' }, SIMPLIFIED),
        stageWords, stageBox,
        h('div', { class: 'm3-controls' }, [zoomButton]),
      ]),
    ]),
    h('div', { class: 'm3-grid' }, [
      h('div', { class: 'm3-main' }, [
        h('h3', { class: 'm3-heading', id: 'fp-tracks-h' }, 'Your tracks'),
        list,
        h('section', { class: 'fp-leaves', 'aria-labelledby': 'fp-leaves-h' }, [
          h('h3', { class: 'm3-heading', id: 'fp-leaves-h' }, 'What this leaves out'),
          h('ul', {}, simplifications(det).map((s) => h('li', {}, s))),
        ]),
        sourced,
      ]),
      h('div', { class: 'm3-side' }, [panel.element, legend.element]),
    ]),
  ]);
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !selected) return;
    event.preventDefault();
    event.stopPropagation();
    select(null);
  });
  root.append(h('p', { class: 'm3-note' }, h('a', { href: '/atlas/view/bend' }, 'Bend a track: how a magnet measures momentum')));
  host.body.append(root);
  host.method.append(
    h('p', {}, 'A charged particle in a magnetic field goes round a circle of radius r = p / (0.3 × B) metres, with p in GeV/c and B in tesla, for one unit of charge; 0.3 is the speed of light in these units. Inside the coil the path is that arc; outside it is a straight line. Particles with no charge go straight.'),
    h('p', {}, 'A charged particle whose circle does not reach as far as the coil, or the part it would end in, turns back inside the tracker. Electrons and photons end in the electromagnetic calorimeter, hadrons in the hadron calorimeter, a quarter of the way into it.'),
  );

  // ------------------------------------------------------------------ drawing the tracks
  const pxPerMetre = () => {
    const a = stage.project([0, 0, Z]);
    const b = stage.project([1, 0, Z]);
    return a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
  };

  function mesh(positions, colour, order) {
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', new three.BufferAttribute(new Float32Array(positions), 3));
    const made = new three.Mesh(geometry, new three.MeshBasicMaterial({
      color: colour, side: three.DoubleSide, depthTest: false, depthWrite: false, transparent: true,
    }));
    made.renderOrder = order;
    return made;
  }

  function overlayFor(t) {
    const colours = stageColours(themeNow());
    const pieces = t.dashed ? dashes(t.points, width * 5, width * 4) : [t.points];
    const group = new three.Group();
    const path = [
      mesh(pieces.flatMap((p) => ribbon(p, width * 2.6, Z)), colours.background, 10),
      mesh(pieces.flatMap((p) => ribbon(p, width, Z)), colours.text, 12),
    ];
    const d = width * 2;
    const extra = [
      ...t.shower.map((line) => ribbon(line, width * 0.7, Z)),
      ...t.marks.map(([x, y]) => ribbon([[x - d, y], [x + d, y]], d * 2, Z)),
    ].flat();
    group.add(...path);
    if (extra.length) group.add(mesh(extra, colours.text, 11));
    group.userData.path = path;
    group.userData.extra = group.children[2] ?? null;
    group.userData.track = {
      n: t.n, kind: t.kind, energy: t.energy, charge: t.charge, outcome: t.outcome, layer: t.layer,
      end: t.points.at(-1), start: t.points[1], radius: t.radius, dashed: t.dashed,
    };
    return group;
  }

  let groups = new Map();
  function drawTracks() {
    if (!stage || !three) return;
    const scale = pxPerMetre();
    if (!scale) return;
    width = LINE_PX / scale;
    stage.clearOverlay();
    groups = new Map(tracks.map((t) => [t.n, overlayFor(t)]));
    for (const group of groups.values()) stage.addOverlay(group);
  }

  function reveal(group, fraction) {
    for (const part of group.userData.path) {
      const total = part.geometry.getAttribute('position').count;
      part.geometry.setDrawRange(0, Math.floor((total * fraction) / 6) * 6);
    }
    if (group.userData.extra) group.userData.extra.visible = fraction >= 1;
  }

  function animate(n) {
    window.cancelAnimationFrame(animation);
    if (reducedMotion || !groups.has(n)) return;
    let start = null;
    reveal(groups.get(n), 0);
    const step = (now) => {
      start ??= now;
      const fraction = Math.min((now - start) / DRAW_MS, 1);
      const group = groups.get(n);
      if (destroyed || !stage || !group) return;
      reveal(group, fraction);
      stage.requestRender();
      if (fraction < 1) animation = window.requestAnimationFrame(step);
    };
    animation = window.requestAnimationFrame(step);
  }

  // After each picture: the numbers beside the tracks follow the camera, and the lines are
  // redrawn when the scale has moved far enough to change their width on screen.
  function onDraw() {
    if (!stage) return;
    const scale = pxPerMetre();
    if (tracks.length && width && scale && Math.abs(Math.log(LINE_PX / scale / width)) > 0.2) {
      drawTracks();
      return;
    }
    const taken = [];
    badges.replaceChildren(...tracks.map((t) => {
      // Past the end of the path and its shower; on the loop of a particle that curls up.
      let [x, y] = t.outcome === 'curled' ? t.points[Math.floor(t.points.length / 3)] : t.points.at(-1);
      if (t.shower.length) {
        const far = Math.max(...t.shower.map(([, p]) => Math.hypot(...p)));
        const grow = far / Math.hypot(x, y);
        [x, y] = [x * grow, y * grow];
      }
      const at = stage.project([x, y, Z]);
      if (!at) return null;
      const w = stageBox.clientWidth;
      const hh = stageBox.clientHeight;
      const length = Math.hypot(x, y) || 1;
      let px = at[0] + (x / length) * 16;
      let py = at[1] - (y / length) * 16;
      // A track that leaves the zoomed picture is numbered where it crosses the frame.
      const cx = w / 2;
      const cy = hh / 2;
      const over = Math.max(Math.abs(px - cx) / (cx - 14), Math.abs(py - cy) / (cy - 14), 1);
      px = cx + (px - cx) / over;
      py = cy + (py - cy) / over;
      while (taken.some(([a, b]) => Math.hypot(a - px, b - py) < 18)) py += 18;
      taken.push([px, py]);
      const badge = h('span', { class: 'fp-badge', 'data-track': String(t.n) }, String(t.n));
      badge.style.transform = `translate(${Math.round(px)}px, ${Math.round(py)}px) translate(-50%, -50%)`;
      return badge;
    }).filter(Boolean));
  }

  function flatPaths() {
    const d = det.outer * 0.012;
    return tracks.flatMap((t) => [
      { points: t.points, dashed: t.dashed },
      ...t.shower.map((points) => ({ points })),
      ...t.marks.flatMap(([x, y]) => [{ points: [[x - d, y], [x + d, y]] }, { points: [[x, y - d], [x, y + d]] }]),
    ]);
  }
  const flatOptions = (size) => ({
    theme: themeNow(), view: 'end', ...size, hidden: [...hidden], selected, figures: false, paths: flatPaths(),
  });
  function drawFlat() {
    if (!flat?.module) return;
    const size = { width: Math.max(280, Math.floor(flat.box.clientWidth || 640)), height: Math.max(360, Math.floor(window.innerHeight * 0.6)) };
    flat.box.innerHTML = flat.module.flatSvg(slice, flatOptions(size)).svg;
  }

  // ------------------------------------------------------------------ firing
  function newTrack({ kind, energy: gev, charge }) {
    const used = new Set(tracks.map((t) => t.slot));
    const slot = WAYS.findIndex((w, i) => !used.has(i));
    count += 1;
    const spec = { n: count, slot, kind, energy: gev, charge, phi: (WAYS[slot][0] * Math.PI) / 180 };
    return { ...trace(det, spec), n: count, slot };
  }

  function writeURL() {
    const last = tracks.at(-1);
    const fireState = last ? { kind: last.kind, energy: last.energy, charge: last.charge } : null;
    written = JSON.stringify(fireState);
    const current = state.get();
    if (!destroyed && current.entity?.type === 'view' && String(current.entity.slug).split('/')[0] === 'fire') {
      state.patchQuietly({ fire: fireState });
    }
  }

  function setTracks(next) {
    tracks = next;
    if (!tracks.length) count = 0;
    words();
    drawTracks();
    drawFlat();
    stage?.requestRender();
    writeURL();
  }

  function fire(spec = { kind: chosenKind(), energy, charge: chosenCharge() }, byReader = false) {
    if (tracks.length >= MAX_TRACKS) tracks = tracks.slice(1); // the oldest makes room
    const track = newTrack(spec);
    setTracks([...tracks, track]);
    animate(track.n);
    if (byReader && narrow.matches && stage) {
      stageBox.scrollIntoView({ block: 'nearest', behavior: reducedMotion ? 'auto' : 'smooth' });
    }
    host.announce(`Track ${track.n}. ${trackName(track)}. ${track.sentence} ${radiusWords(track, det)}`);
  }

  /** Put the controls and the picture into the state an address names. */
  function apply(view) {
    tracks = [];
    count = 0;
    if (view) {
      for (const input of kindSet.querySelectorAll('input')) input.checked = input.value === view.kind;
      for (const input of chargeSet.querySelectorAll('input')) input.checked = input.value === String(view.charge);
      setEnergy(clampEnergy(view.energy));
    }
    showCharge();
    if (view) fire({ kind: view.kind, energy: clampEnergy(view.energy), charge: view.charge }, false);
    else setTracks([]);
  }

  // ------------------------------------------------------------------ start
  setEnergy(energy);
  legend.setTheme(themeNow());
  legend.update({ selected, hidden });

  async function startFlat(message) {
    stageBox.hidden = true;
    zoomButton.hidden = true;
    const box = h('div', { class: 'm3-flat' });
    stageWords.replaceChildren(h('p', { class: 'm3-fallback-words' }, message), box);
    const module = await import('../model3d/flat.js');
    if (destroyed) return;
    flat = { box, module };
    drawFlat();
  }

  async function startStage() {
    if (!hasWebGL2()) {
      await startFlat('This browser cannot show the 3D view. Here is a flat drawing at the same scale.');
      return;
    }
    try {
      const [scene, lib] = await Promise.all([
        import('../model3d/scene.js'), import('../../vendor/three/three.module.min.js'),
      ]);
      if (destroyed) return;
      three = lib;
      const made = scene.createStage(stageBox, {
        theme: themeNow(), models: [{ bundle: slice }], reducedMotion, view: 'fire',
        from: [0, 0, 1], fixed: true,
        onDraw: () => onDraw(),
        onPick: (id) => select(id),
        onChange: (event) => {
          if (event.type !== 'lost' || destroyed) return;
          stage.destroy();
          stage = null;
          badges.remove();
          startFlat('The 3D view stopped. Reload to try again.');
        },
      });
      made.setCut(false);
      made.setFigures(false);
      stage = made;
      stageBox.append(badges);
      zoomButton.hidden = false;
      for (const id of hidden) stage.setVisible(id, false);
      stage.select(selected);
      drawTracks();
      if (tracks.length) animate(tracks.at(-1).n);
    } catch (error) {
      window.console.error(error);
      if (!destroyed) await startFlat('The 3D view did not load.');
    }
  }

  async function exportPicture() {
    const module = await import('../model3d/flat.js');
    const holder = h('div', { class: 'export-holder', 'aria-hidden': 'true' });
    holder.innerHTML = module.flatSvg(slice, flatOptions({ width: 800, height: 760 })).svg;
    document.body.append(holder);
    const notes = [SIMPLIFIED, ...tracks.map((t) => `${t.n}. ${trackName(t)} (${WAYS[t.slot][1]}). ${t.sentence} ${radiusWords(t, det)}`)];
    try {
      const sources = await loader.getSources();
      for (const id of new Set(claims.flatMap((c) => c.sourceIds ?? []))) {
        const source = sources.byId[id];
        notes.push(`Source: ${source ? [source.title, source.url].filter(Boolean).join('. ') : id}`);
      }
    } catch (error) {
      notes.push(`Sources: ${[...new Set(claims.flatMap((c) => c.sourceIds ?? []))].join(', ')}`);
    }
    return { figures: [holder.querySelector('svg')], notes, release: () => holder.remove() };
  }
  host.setExporter(exportPicture);

  function onTheme() {
    stage?.setTheme(themeNow());
    legend.setTheme(themeNow());
    drawTracks();
    drawFlat();
  }
  document.addEventListener('atlas:themechange', onTheme);
  const resized = new ResizeObserver(() => drawFlat());
  resized.observe(root);
  apply(ctx.fireView);
  startStage();

  return {
    update(next) {
      if (JSON.stringify(next.fireView ?? null) !== written) apply(next.fireView);
    },
    destroy() {
      destroyed = true;
      window.cancelAnimationFrame(animation);
      document.removeEventListener('atlas:themechange', onTheme);
      resized.disconnect();
      stage?.destroy();
      stage = null;
    },
  };
}
