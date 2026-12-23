// models-list.js — /atlas/view/models: every detector that has a model. The layered ones
// first as cards, then the simple outlines grouped by kind, with a filter. Words only: no
// pictures and no three.js.

import { LAYERED } from './model-rows.js';
import { ensureStyles } from './model.js';
import { h } from '../model3d/layer-list.js';

const LEAD = 'Turn a detector around, cut it open, and walk through it. Every one is drawn to scale.';

export const TEMPLATE_WORDS = {
  'collider-barrel': 'Collider detectors',
  'forward-spectrometer': 'Forward spectrometers',
  'long-spectrometer': 'Long spectrometers',
  'water-tank': 'Water tanks',
  'scintillator-sphere': 'Scintillator spheres',
  'lar-box': 'Liquid-argon boxes',
  'xenon-cylinder': 'Xenon cylinders',
  'plane-stack': 'Stacked planes',
  'string-array': 'Strings in ice or water',
  'surface-array': 'Surface arrays',
};

const parts = (n) => `${n} part${n === 1 ? '' : 's'}`;

function entry(slug, row) {
  return h('li', {}, [h('a', { class: 'm3-card', href: `/atlas/view/model/${slug}`, 'data-model': slug }, [
    h('span', { class: 'm3-card-name' }, row.name),
    h('span', { class: 'm3-card-size' }, `${row.size_text} · ${parts(row.layer_count)}`),
  ])]);
}

export async function mount(ctx) {
  const { host, loader } = ctx;
  let index;
  try {
    [index] = await Promise.all([loader.getModelIndex(), ensureStyles()]);
  } catch (error) {
    host.fail(`The list of models could not be loaded: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }
  const models = Object.entries(index.models);
  const order = (slug) => (LAYERED.indexOf(slug) + 1) || LAYERED.length + 1;
  const layered = models.filter(([, row]) => row.level === 'layered').sort(([a], [b]) => order(a) - order(b));
  const shells = models.filter(([, row]) => row.level !== 'layered').sort(([, a], [, b]) => a.name.localeCompare(b.name));

  const groups = h('div', { class: 'm3-shells' });
  const count = h('p', { class: 'm3-note', role: 'status' });
  function fill(filter) {
    const words = filter.trim().toLowerCase();
    const found = shells.filter(([, row]) => `${row.name} ${TEMPLATE_WORDS[row.template] ?? row.template}`
      .toLowerCase().includes(words));
    groups.replaceChildren(...Object.entries(TEMPLATE_WORDS).flatMap(([template, heading]) => {
      const rows = found.filter(([, row]) => row.template === template);
      return rows.length ? [h('h4', {}, heading), h('ul', { class: 'm3-cards' }, rows.map(([s, r]) => entry(s, r)))] : [];
    }));
    count.textContent = words ? `${found.length} of ${shells.length} outlines shown.` : '';
  }
  const filter = h('input', { type: 'search', id: 'm3-filter', autocomplete: 'off' });
  filter.addEventListener('input', () => fill(filter.value));
  fill('');

  host.body.append(h('div', { class: 'm3-gallery' }, [
    h('p', { class: 'm3-lead' }, LEAD),
    h('h3', { class: 'm3-heading' }, 'Layer by layer'),
    h('ul', { class: 'm3-cards m3-flagships' }, layered.map(([slug, row]) => entry(slug, row))),
    shells.length ? h('h3', { class: 'm3-heading' }, 'Simple outlines') : null,
    shells.length ? h('p', { class: 'm3-filter' }, [h('label', { for: 'm3-filter' }, 'Filter the outlines'), filter]) : null,
    count,
    groups,
  ].filter(Boolean)));
  host.method.append(h('p', {}, 'Each model is drawn from sizes in the detector’s own papers; its page gives them with their sources.'));
  return null;
}
