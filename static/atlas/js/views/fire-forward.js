// fire-forward.js — "Fire a particle" in a forward spectrometer (LHCb): the same page as
// fire.js, with a flat view from above drawn by model3d/forward-draw.js. No three.js.

import * as state from '../state.js';
import { evidenceDetails, h, layerClaims } from '../model3d/layer-list.js';
import { MAX_TRACKS, clampEnergy } from '../model3d/particle-model.js';
import {
  FORWARD_CLAIMS, MUON_REACH_GEV, SLOPES, bendWords, forwardFrom, forwardSimplifications, traceForward,
} from '../model3d/forward-model.js';
import { forwardSvg } from '../model3d/forward-draw.js';
import { SIMPLE_NAME, createControls } from './fire-controls.js';

const LEAD = 'Pick a particle and send it out from the collision point. Change its energy and watch the magnet bend it.';
const SIMPLIFIED = 'A simplified drawing from above, not a simulation. Sizes, the magnet’s bending power and the momentum limits are sourced; the paths follow simple rules.';
const themeNow = () => (document.documentElement.getAttribute('data-theme') === 'projector' ? 'projector' : 'standard');

export function mountForward(ctx, { slug, eligible, bundle }) {
  const { host, loader } = ctx;
  const det = forwardFrom(bundle);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let tracks = [];
  let count = 0;
  let written = 'null';
  let destroyed = false;

  host.setTitle('Fire a particle');
  host.setSubtitle(`${bundle.name}, seen from above`);

  const controls = createControls({
    ctx, slug, eligible,
    onFire: (spec) => fire(spec, true),
    onClear: () => { setTracks([]); host.announce('Tracks cleared.'); },
    lastTrack: () => tracks.at(-1),
  });
  const latest = h('div', { class: 'fp-latest' });
  const list = h('ol', { class: 'fp-tracks', id: 'fp-tracks' });
  const picture = h('div', { class: 'fp-forward', id: 'fp-forward', role: 'img', 'aria-label': `${bundle.name} seen from above, with your tracks`, 'aria-describedby': 'fp-tracks' });

  const draw = (animate = null) => {
    const width = Math.max(300, Math.floor(picture.clientWidth || 640));
    picture.innerHTML = forwardSvg(det, tracks, { theme: themeNow(), width, animate: reducedMotion ? null : animate }).svg;
  };
  function words() {
    const last = tracks.at(-1);
    latest.replaceChildren(...(last ? [
      h('p', { class: 'fp-sentence' }, last.sentence),
      h('p', { class: 'fp-radius' }, bendWords(last, det)),
      last.dashed ? h('p', { class: 'm3-note' }, 'Dashed line: it leaves no track.') : null,
    ] : [h('p', { class: 'm3-note' }, 'No particle fired yet.')]).filter(Boolean));
    list.replaceChildren(...tracks.map((t) => h('li', { value: String(t.n), 'data-outcome': t.outcome }, [
      h('strong', {}, SIMPLE_NAME(t)),
      h('span', {}, ` ${t.sentence} ${bendWords(t, det)}`),
    ])));
    controls.clearButton.disabled = !tracks.length;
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
  function setTracks(next, animate = null) {
    tracks = next;
    if (!tracks.length) count = 0;
    words();
    draw(animate);
    writeURL();
  }
  function fire(spec, byReader = false) {
    if (tracks.length >= MAX_TRACKS) tracks = tracks.slice(1);
    const used = new Set(tracks.map((t) => t.slot));
    const slot = SLOPES.findIndex((s, i) => !used.has(i));
    count += 1;
    // A charge of 0 comes from an address of a neutral particle.
    const track = { ...traceForward(det, { ...spec, slope: SLOPES[slot] }), n: count, slot };
    setTracks([...tracks, track], track.n);
    if (byReader && window.matchMedia('(max-width: 900px)').matches) {
      picture.scrollIntoView({ block: 'nearest', behavior: reducedMotion ? 'auto' : 'smooth' });
    }
    host.announce(`Track ${track.n}. ${SIMPLE_NAME(track)}. ${track.sentence} ${bendWords(track, det)}`);
  }
  function apply(view) {
    tracks = [];
    count = 0;
    if (view?.signal) view = null;
    controls.set(view);
    if (view) fire({ kind: view.kind, energy: clampEnergy(view.energy), charge: view.charge });
    else setTracks([]);
  }

  const bending = det.field.quantity;
  const claims = det.parts.flatMap((p) => layerClaims(bundle, p.layer).map((c) => ({ ...c, label: `${p.name}: ${c.label}` })))
    .concat(FORWARD_CLAIMS);
  const numbers = [
    ['Magnet bending power', `${bending.display}. ${bending.note ?? ''}`],
    ['Momentum to reach the stations behind the magnet', FORWARD_CLAIMS[0].label.split(': ')[1]],
    ['Momentum a muon needs to reach stations M2 and M3', `about ${MUON_REACH_GEV} GeV`],
    ['Momentum a muon needs for all five muon stations', `about ${FORWARD_CLAIMS[1].label.split(': ')[1]}`],
  ];
  const root = h('div', { class: 'fp-root' }, [
    h('p', { class: 'm3-lead' }, LEAD),
    h('div', { class: 'fp-top' }, [
      h('div', { class: 'fp-console' }, [controls.form, latest]),
      h('div', { class: 'fp-view' }, [h('p', { class: 'm3-note fp-simplified' }, SIMPLIFIED), picture]),
    ]),
    h('h3', { class: 'm3-heading', id: 'fp-tracks-h' }, 'Your tracks'),
    list,
    h('section', { class: 'fp-leaves', 'aria-labelledby': 'fp-leaves-h' }, [
      h('h3', { class: 'm3-heading', id: 'fp-leaves-h' }, 'What this leaves out'),
      h('ul', {}, forwardSimplifications.map((s) => h('li', {}, s))),
    ]),
    h('section', { class: 'fp-numbers', 'aria-labelledby': 'fp-numbers-h' }, [
      h('h3', { class: 'm3-heading', id: 'fp-numbers-h' }, 'The numbers used'),
      h('dl', { class: 'm3-facts' }, numbers.map(([label, value]) => h('div', {}, [h('dt', {}, `${label}:`), ' ', h('dd', {}, value)]))),
      evidenceDetails(claims, () => loader.getSources()),
      h('p', {}, h('a', { href: `/atlas/view/model/${slug}` }, `${bundle.name}, part by part`)),
    ]),
  ]);
  host.body.append(root);
  host.method.append(
    h('p', {}, 'Inside the magnet the field is taken as even, B = bending power divided by the yoke’s length. The sine of the track’s angle to the beam then grows by 0.3 × (bending power in T m) / (momentum in GeV) across it; before and after, the path is straight.'),
    h('p', {}, 'Electrons and photons end in the electromagnetic calorimeter, hadrons in the hadron calorimeter. A track that passes beside a part of the spectrometer flies out; one through the calorimeter’s beam hole is not stopped.'),
  );

  async function exportPicture() {
    const holder = h('div', { class: 'export-holder', 'aria-hidden': 'true' });
    holder.innerHTML = forwardSvg(det, tracks, { theme: themeNow(), width: 900 }).svg;
    document.body.append(holder);
    const notes = [SIMPLIFIED, ...tracks.map((t) => `${t.n}. ${SIMPLE_NAME(t)}. ${t.sentence} ${bendWords(t, det)}`),
      ...numbers.map(([label, value]) => `${label}: ${value}`)];
    const ids = [...new Set(claims.flatMap((c) => c.sourceIds ?? []))];
    try {
      const sources = await loader.getSources();
      for (const id of ids) {
        const source = sources.byId[id];
        notes.push(`Source: ${source ? [source.title, source.url].filter(Boolean).join('. ') : id}`);
      }
    } catch (error) {
      notes.push(`Sources: ${ids.join(', ')}`);
    }
    return { figures: [holder.querySelector('svg')], notes, release: () => holder.remove() };
  }
  host.setExporter(exportPicture);

  const onTheme = () => draw();
  document.addEventListener('atlas:themechange', onTheme);
  let lastWidth = 0;
  const resized = new ResizeObserver(() => {
    if (Math.abs(picture.clientWidth - lastWidth) < 2) return;
    lastWidth = picture.clientWidth;
    draw();
  });
  resized.observe(picture);
  apply(ctx.fireView);

  return {
    update(next) {
      if (JSON.stringify(next.fireView ?? null) !== written) apply(next.fireView);
    },
    destroy() {
      destroyed = true;
      document.removeEventListener('atlas:themechange', onTheme);
      resized.disconnect();
    },
  };
}
