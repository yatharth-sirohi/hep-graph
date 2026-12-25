// entry-links.js — the links a record's panel offers into the walk-in pages, as `{ slug, title,
// hint }` view links. Loaded with the first record opened, never on the first screen. Which
// detectors have a model, and which of them are layered, is read from the built model index.

import { beamRows } from './views/beam-rows.js';

const ONE_SECOND = { slug: 'one-second', title: 'One second at the LHC', hint: 'What fits in it, and what is kept' };

const slugOf = (id) => id.split(':')[1];

/** "Look inside" for a layered model, "See it in 3D" for an outline. */
export const modelWords = (row) => (row.level === 'layered' ? 'Look inside' : 'See it in 3D');

function modelLinks(atlas, models, detectorIds, named) {
  return detectorIds.filter((id) => models[slugOf(id)] && atlas.detectors[id]).map((id) => ({
    slug: `model/${slugOf(id)}`,
    title: modelWords(models[slugOf(id)]),
    // No size here: a model is drawn from its paper's envelope, which can differ from the round
    // figure on the card just above (ATLAS: 44 m in the paper, 46 m on the card).
    hint: named ? atlas.detectors[id].name
      : models[slugOf(id)].level === 'layered' ? 'Layer by layer, in 3D' : 'Its outline at true size, in 3D',
  }));
}

export async function entryLinks(atlas, loader, type, id) {
  if (type === 'detector' || type === 'experiment') {
    const ids = type === 'detector' ? [id]
      : Object.values(atlas.detectors || {}).filter((d) => (d.experiment_ids || []).includes(id)).map((d) => d.id);
    if (!ids.length || !(await loader.isBundleListed('models/index.json'))) return [];
    const { models } = await loader.getModelIndex();
    const second = ids.some((d) => d === 'detector:atlas' || d === 'detector:cms') ? [ONE_SECOND] : [];
    return [...modelLinks(atlas, models, ids, type === 'experiment'), ...second];
  }
  if (type === 'site') {
    const { rideSites } = await import('./views/shaft-model.js');
    const row = rideSites(atlas).find((site) => site.site.id === id);
    return row ? [{ slug: `shaft/${slugOf(id)}`, title: 'Ride down to this laboratory', hint: 'Count the muons on the way' }] : [];
  }
  if (type === 'accelerator') {
    const { CHAIN_IDS } = await import('./views/ride-model.js');
    const ride = CHAIN_IDS.includes(id) ? [{ slug: 'ride/lhc', title: 'Ride this beam', hint: 'A proton to a collision' }] : [];
    return id === 'accelerator:lhc' ? [...ride, ONE_SECOND] : ride;
  }
  if (type === 'beamline') {
    return beamRows(atlas).filter((row) => row.sourcedKm && row.beamline.id === id)
      .map((row) => ({ slug: `ride/${row.arg}`, title: 'Ride this beam', hint: `A neutrino, ${row.label}` }));
  }
  return [];
}
