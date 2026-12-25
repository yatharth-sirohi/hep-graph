// fire-signals.js — "Fire a particle" in a detector that is not a collider one (water, liquid
// scintillator, argon, xenon, segmented cells, ice). One SVG picture, no three.js. What each
// particle does is data: models/fire-<slug>.json.
// The address holds the last particle: `fs` which, `fe` its energy.

import * as state from '../state.js';
import { evidenceDetails, h } from '../model3d/layer-list.js';
import { nearestEnergy, respond } from '../model3d/fire-signals-model.js';
import { signalsSvg } from '../model3d/fire-signals-draw.js';

const SIMPLIFIED = 'A simplified drawing, not a simulation. What each particle does and the numbers used are sourced; the picture follows simple rules.';
const themeNow = () => (document.documentElement.getAttribute('data-theme') === 'projector' ? 'projector' : 'standard');
const MAX_EVENTS = 6;

export async function mountSignals(ctx, { slug, eligible, bundle }) {
  const { host, loader } = ctx;
  let record;
  try {
    record = await loader.getFireResponse(slug);
  } catch (error) {
    host.fail(`What this detector records could not be loaded: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }
  const { unit, values } = record.energy;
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
  const kinds = radios('fs-kind', 'Particle', record.particles.map((p) => [p.id, p.name]), record.particles[0].id);
  const energies = radios('fs-energy', record.energy.label, values.map((v) => [String(v), `${v} ${unit}`]), String(record.energy.start));
  const chosen = (set) => set.querySelector('input:checked').value;
  const check = (set, value) => { for (const input of set.querySelectorAll('input')) input.checked = input.value === String(value); };
  const picker = h('select', { id: 'fp-detector' }, eligible.map(([s, row]) => h('option', { value: s, selected: s === slug }, row.name)));
  picker.addEventListener('change', () => ctx.navigate({ entity: { type: 'view', slug: `fire/${picker.value}` }, fire: null }));
  const clearButton = h('button', { type: 'button', class: 'text-btn m3-btn', id: 'fp-clear' }, 'Clear');
  const form = h('form', { class: 'fp-controls' }, [
    kinds, energies,
    h('div', { class: 'fp-detector' }, [h('label', { for: 'fp-detector' }, 'Detector'), picker]),
    h('div', { class: 'fp-buttons' }, [h('button', { type: 'submit', class: 'text-btn m3-btn fp-fire', id: 'fp-fire' }, 'Fire'), clearButton]),
  ]);

  const latest = h('div', { class: 'fp-latest' });
  const doing = h('ul', { class: 'fs-layers' });
  const doingBox = h('section', { 'aria-labelledby': 'fs-layers-h' }, [h('h3', { class: 'm3-heading', id: 'fs-layers-h' }, 'What each part does'), doing]);
  const list = h('ol', { class: 'fp-tracks', id: 'fp-tracks' });
  const picture = h('div', { class: 'fp-forward', id: 'fp-signals', role: 'img', 'aria-label': `What ${bundle.name} records`, 'aria-describedby': 'fp-tracks' });

  const said = (ev) => `${ev.sentence} Recorded: ${ev.records} ${ev.rule}`;
  const named = (ev) => `${ev.name}, ${ev.energy} ${ev.unit}`;
  const draw = () => {
    const width = Math.max(300, Math.floor(picture.clientWidth || 640));
    picture.innerHTML = signalsSvg(record, events.at(-1) ?? null, { theme: themeNow(), width }).svg;
  };
  function words() {
    const last = events.at(-1);
    latest.replaceChildren(...(last ? [
      h('p', { class: 'fp-sentence' }, last.sentence),
      h('p', {}, `Recorded: ${last.records}`),
      h('p', { class: 'fp-radius' }, last.rule),
    ] : [h('p', { class: 'm3-note' }, 'No particle fired yet.')]));
    doingBox.hidden = !last;
    doing.replaceChildren(...(last?.layers ?? []).map((l) => h('li', {}, [h('strong', {}, `${layerName(l.id)}: `), l.does])));
    list.replaceChildren(...events.map((ev) => h('li', { value: String(ev.n), 'data-drawing': ev.drawing }, [
      h('strong', {}, named(ev)), h('span', {}, ` ${said(ev)}`),
    ])));
    clearButton.disabled = !events.length;
  }

  function writeURL() {
    const last = events.at(-1);
    const fireState = last ? { signal: last.id, energy: last.energy } : null;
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
    if (byReader && window.matchMedia('(max-width: 900px)').matches) picture.scrollIntoView({ block: 'nearest' });
    host.announce(`${named(ev)}. ${said(ev)}`);
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    fire({ id: chosen(kinds), energy: Number(chosen(energies)) }, true);
  });
  clearButton.addEventListener('click', () => { show([]); host.announce('Cleared.'); });
  function apply(view) {
    events = [];
    count = 0;
    if (view?.signal) {
      check(kinds, respond(record, { id: view.signal, energy: view.energy }).id);
      check(energies, nearestEnergy(record, view.energy));
      fire({ id: view.signal, energy: view.energy });
    } else show([]);
  }

  const claims = record.particles.flatMap((p) => p.claims.map((c) => ({
    label: `${p.name}: ${c.label.toLowerCase()}`, quote: c.quote, locator: c.locator, sourceIds: c.sources,
  }))).concat(Object.values(record.numbers).map((n) => ({
    label: `${n.label}: ${n.display}`, quote: n.quote, locator: n.locator, sourceIds: n.sources,
  })));
  const numbers = Object.values(record.numbers);
  const root = h('div', { class: 'fp-root' }, [
    h('p', { class: 'm3-lead' }, record.lead),
    h('div', { class: 'fp-top' }, [
      h('div', { class: 'fp-console' }, [form, latest]),
      h('div', { class: 'fp-view' }, [h('p', { class: 'm3-note fp-simplified' }, SIMPLIFIED), picture]),
    ]),
    doingBox,
    h('h3', { class: 'm3-heading', id: 'fp-tracks-h' }, 'Your particles'),
    list,
    h('section', { class: 'fp-leaves', 'aria-labelledby': 'fp-leaves-h' }, [
      h('h3', { class: 'm3-heading', id: 'fp-leaves-h' }, 'What this leaves out'),
      h('ul', {}, record.leaves_out.map((s) => h('li', {}, s))),
    ]),
    h('section', { class: 'fp-numbers', 'aria-labelledby': 'fp-numbers-h' }, [
      h('h3', { class: 'm3-heading', id: 'fp-numbers-h' }, 'The numbers and sources used'),
      numbers.length ? h('dl', { class: 'm3-facts' }, numbers.map((n) => h('div', {}, [h('dt', {}, `${n.label}:`), ' ', h('dd', {}, n.display)]))) : null,
      evidenceDetails(claims, () => loader.getSources()),
      h('p', {}, h('a', { href: `/atlas/view/model/${slug}` }, `${bundle.name}, part by part`)),
    ].filter(Boolean)),
  ]);
  host.body.append(root);
  host.method.append(h('p', {}, 'Each particle’s picture follows what the cited papers say it looks like. Where a number is computed from the energy, the rule is written beside the picture.'));

  async function exportPicture() {
    const holder = h('div', { class: 'export-holder', 'aria-hidden': 'true' });
    holder.innerHTML = signalsSvg(record, events.at(-1) ?? null, { theme: themeNow(), width: 900 }).svg;
    document.body.append(holder);
    const notes = [SIMPLIFIED, ...events.slice(-1).map((ev) => `${named(ev)}. ${said(ev)}`),
      ...numbers.map((n) => `${n.label}: ${n.display}`)];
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
      resized.disconnect();
      document.removeEventListener('atlas:themechange', onTheme);
    },
  };
}
