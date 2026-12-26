// fire-filter.js — "Fire a particle" at KATRIN: which electrons get through the spectrometer.
// Two SVG pictures, no three.js. The numbers and words are data: models/fire-katrin.json.
// The address holds the last electron: `fa` its starting angle, `fx` eV above the filter.

import * as state from '../state.js';
import { evidenceDetails, h } from '../model3d/layer-list.js';
import { respond, signed } from '../model3d/fire-filter-model.js';
import { beamSvg, mapSvg } from '../model3d/fire-filter-draw.js';

const SIMPLIFIED = 'A simplified drawing, not a simulation. The fields and the filter’s width are sourced; the electron follows a simple rule.';
const themeNow = () => (document.documentElement.getAttribute('data-theme') === 'projector' ? 'projector' : 'standard');
const MAX_EVENTS = 6;

export async function mountFilter(ctx, { slug, eligible, bundle }) {
  const { host, loader } = ctx;
  let record;
  try {
    record = await loader.getFireResponse(slug);
  } catch (error) {
    host.fail(`What this detector records could not be loaded: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }
  const layerName = (id) => bundle.layers.find((l) => l.id === id)?.name ?? id;
  let events = [];
  let count = 0;
  let written = 'null';
  let destroyed = false;

  host.setTitle('Fire a particle');
  host.setSubtitle(bundle.name);

  const radios = (name, legend, rows, checked) => h('fieldset', { class: 'fp-set', id: name }, [
    h('legend', {}, legend),
    ...rows.map(([value, label]) => h('label', { class: 'fp-choice' }, [
      h('input', { type: 'radio', name, value, checked: value === checked }), h('span', {}, label),
    ])),
  ]);
  const angles = radios('ff-angle', record.angles.label, record.angles.values.map((v) => [String(v), `${v}°`]), String(record.angles.start));
  const energies = radios('ff-surplus', record.surplus.label, record.surplus.values.map((v) => [String(v), signed(v)]), String(record.surplus.start));
  const chosen = (set) => Number(set.querySelector('input:checked').value);
  const check = (set, value) => { for (const input of set.querySelectorAll('input')) input.checked = input.value === String(value); };
  const picker = h('select', { id: 'fp-detector' }, eligible.map(([s, row]) => h('option', { value: s, selected: s === slug }, row.name)));
  picker.addEventListener('change', () => ctx.navigate({ entity: { type: 'view', slug: `fire/${picker.value}` }, fire: null }));
  const clearButton = h('button', { type: 'button', class: 'text-btn m3-btn', id: 'fp-clear' }, 'Clear');
  const form = h('form', { class: 'fp-controls' }, [
    angles, energies,
    h('div', { class: 'fp-detector' }, [h('label', { for: 'fp-detector' }, 'Detector'), picker]),
    h('div', { class: 'fp-buttons' }, [h('button', { type: 'submit', class: 'text-btn m3-btn fp-fire', id: 'fp-fire' }, 'Fire'), clearButton]),
  ]);

  const latest = h('div', { class: 'fp-latest' });
  const doing = h('ul', { class: 'fs-layers' });
  const doingBox = h('section', { 'aria-labelledby': 'fs-layers-h' }, [h('h3', { class: 'm3-heading', id: 'fs-layers-h' }, 'What each part does'), doing]);
  const list = h('ol', { class: 'fp-tracks', id: 'fp-tracks' });
  const beam = h('div', { class: 'fp-forward', id: 'ff-beam', role: 'img', 'aria-label': 'The electron’s way from the source to the detector', 'aria-describedby': 'fp-tracks' });
  const map = h('div', { class: 'fp-forward', id: 'ff-map', role: 'img', 'aria-label': 'Which starting angles and energies get through', 'aria-describedby': 'ff-map-words' });
  const mapWords = h('p', { class: 'm3-note', id: 'ff-map-words' }, 'The shaded part gets through. Each electron you fire is marked: a dot if counted, a cross if the voltage turns it back, a square if the pinch magnet does.');

  const said = (ev) => `${ev.sentence} ${ev.rule}`;
  const named = (ev) => `Electron at ${ev.angle}°, ${signed(ev.surplus)}`;
  const widthOf = (box) => Math.max(300, Math.floor(box.clientWidth || 640));
  const draw = () => {
    beam.innerHTML = beamSvg(record, events.at(-1) ?? null, { theme: themeNow(), width: widthOf(beam) }).svg;
    map.innerHTML = mapSvg(record, events, { theme: themeNow(), width: widthOf(map) }).svg;
  };
  function words() {
    const last = events.at(-1);
    latest.replaceChildren(...(last ? [
      h('p', { class: 'fp-sentence' }, last.sentence),
      h('p', { class: 'fp-radius' }, last.rule),
      h('p', { class: 'fp-radius ff-share' }, last.share),
    ] : [h('p', { class: 'm3-note' }, 'No electron fired yet.')]));
    doingBox.hidden = !last;
    doing.replaceChildren(...(last?.layers ?? []).map((l) => h('li', {}, [h('strong', {}, `${layerName(l.id)}: `), l.does])));
    list.replaceChildren(...events.map((ev) => h('li', { value: String(ev.n), 'data-outcome': ev.outcome }, [
      h('strong', {}, named(ev)), h('span', {}, ` ${said(ev)}`),
    ])));
    clearButton.disabled = !events.length;
  }

  function writeURL() {
    const last = events.at(-1);
    const fireState = last ? { angle: last.angle, surplus: last.surplus } : null;
    written = JSON.stringify(fireState);
    const current = state.get();
    if (!destroyed && current.entity?.type === 'view' && String(current.entity.slug).split('/')[0] === 'fire') {
      state.patchQuietly({ fire: fireState });
    }
  }
  function show(next) {
    events = next;
    if (!events.length) count = 0;
    words();
    draw();
    writeURL();
  }
  function fire(spec, byReader = false) {
    count += 1;
    const ev = { ...respond(record, spec), n: count };
    show([...events.slice(events.length >= MAX_EVENTS ? 1 : 0), ev]);
    if (byReader && window.matchMedia('(max-width: 900px)').matches) beam.scrollIntoView({ block: 'nearest' });
    host.announce(`${named(ev)}. ${said(ev)} ${ev.share}`);
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    fire({ angle: chosen(angles), surplus: chosen(energies) }, true);
  });
  clearButton.addEventListener('click', () => { show([]); host.announce('Cleared.'); });
  function apply(view) {
    events = [];
    count = 0;
    if (view && 'angle' in view) {
      const ev = respond(record, view);
      check(angles, ev.angle);
      check(energies, ev.surplus);
      fire(view);
    } else show([]);
  }

  const claims = Object.values(record.outcomes).flatMap((o) => o.claims)
    .filter((c, i, all) => all.findIndex((d) => d.label === c.label) === i)
    .concat(Object.values(record.numbers).map((n) => ({ ...n, label: `${n.label}: ${n.display}` })))
    .map((c) => ({ label: c.label, quote: c.quote, locator: c.locator, sourceIds: c.sources }));
  const numbers = Object.values(record.numbers);
  const root = h('div', { class: 'fp-root' }, [
    h('p', { class: 'm3-lead' }, record.lead),
    h('div', { class: 'fp-top' }, [
      h('div', { class: 'fp-console' }, [form, latest]),
      h('div', { class: 'fp-view' }, [h('p', { class: 'm3-note fp-simplified' }, SIMPLIFIED), beam, map, mapWords]),
    ]),
    doingBox,
    h('h3', { class: 'm3-heading', id: 'fp-tracks-h' }, 'Your electrons'),
    list,
    h('section', { class: 'fp-leaves', 'aria-labelledby': 'fp-leaves-h' }, [
      h('h3', { class: 'm3-heading', id: 'fp-leaves-h' }, 'What this leaves out'),
      h('ul', {}, record.leaves_out.map((s) => h('li', {}, s))),
    ]),
    h('section', { class: 'fp-numbers', 'aria-labelledby': 'fp-numbers-h' }, [
      h('h3', { class: 'm3-heading', id: 'fp-numbers-h' }, 'The numbers and sources used'),
      h('dl', { class: 'm3-facts' }, numbers.map((n) => h('div', {}, [h('dt', {}, `${n.label}:`), ' ', h('dd', {}, n.display)]))),
      evidenceDetails(claims, () => loader.getSources()),
      h('p', {}, h('a', { href: `/atlas/view/model/${slug}` }, `${bundle.name}, part by part`)),
    ]),
  ]);
  host.body.append(root);
  host.method.append(h('p', {}, 'An electron gets through when the energy still in its circling motion at the middle of the spectrometer is less than what it has above the voltage, and its starting angle is small enough for the pinch magnet. The sideways energy and the share that get through are computed from the two fields and the filter’s width.'));

  async function exportPicture() {
    const holder = h('div', { class: 'export-holder', 'aria-hidden': 'true' });
    holder.innerHTML = beamSvg(record, events.at(-1) ?? null, { theme: themeNow(), width: 900 }).svg
      + mapSvg(record, events, { theme: themeNow(), width: 900 }).svg;
    document.body.append(holder);
    const notes = [SIMPLIFIED, ...events.slice(-1).map((ev) => `${named(ev)}. ${said(ev)} ${ev.share}`),
      ...numbers.map((n) => `${n.label}: ${n.display}`)];
    const ids = [...new Set(claims.flatMap((c) => c.sourceIds))];
    try {
      const sources = await loader.getSources();
      for (const id of ids) {
        const source = sources.byId[id];
        notes.push(`Source: ${source ? [source.title, source.url].filter(Boolean).join('. ') : id}`);
      }
    } catch (error) {
      notes.push(`Sources: ${ids.join(', ')}`);
    }
    return { figures: [...holder.querySelectorAll('svg')], notes, release: () => holder.remove() };
  }
  host.setExporter(exportPicture);

  const onTheme = () => draw();
  document.addEventListener('atlas:themechange', onTheme);
  let lastWidth = 0;
  const resized = new ResizeObserver(() => {
    if (Math.abs(beam.clientWidth - lastWidth) < 2) return;
    lastWidth = beam.clientWidth;
    draw();
  });
  resized.observe(beam);
  apply(ctx.fireView);

  return {
    update(next) {
      if (JSON.stringify(next.fireView ?? null) !== written) apply(next.fireView);
    },
    destroy() {
      destroyed = true;
      resized.disconnect();
      document.removeEventListener('atlas:themechange', onTheme);
    },
  };
}
