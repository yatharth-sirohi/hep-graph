// model-rows.js — the start-up half of the walk-in detector pages: titles, search rows and
// which detectors are layered. Pure and tiny: registry.js imports it on the first screen, so
// it imports nothing from model3d/ (the viewer and the gallery load only when opened).

export const VIEW_NAME = 'model';
export const WORKING_TITLE = 'Walk-in detector';
export const GALLERY_NAME = 'models';
export const GALLERY_TITLE = 'Walk-in detectors';

/** The detectors whose model is `layered`: the twelve in the owner's order, then twelve more. A test compares
 * this with data/atlas/models/ (test_layered_set_in_js_matches_data). */
export const LAYERED = [
  'atlas', 'cms', 'alice', 'lhcb', 'super-kamiokande', 'juno', 'dune-far-detector-1', 'lz',
  'nova-far-detector', 'icecube', 'katrin', 'pierre-auger-observatory',
  'sno', 'kamland', 'borexino', 'daya-bay-antineutrino-detectors', 'hyper-kamiokande', 'xenonnt',
  'belle-ii', 'star', 'cdf', 'd0', 'microboone', 'aleph',
];

/** A detector's name without its last word: "CMS", "Super-Kamiokande". The word stays where the
 * rest names nothing without it ("Pierre Auger Observatory hybrid detector", or the crystal
 * alone: "PICOLON NaI(Tl) detector"). */
export function detectorName(name) {
  const bare = name.replace(/( central)?(?<! far| near) detector$/i, '');
  return /(hybrid|neutrino|fluorescence|\S\([^)]*\))$/i.test(bare) ? name : bare;
}

/** A model page's title (hepgraph/atlas/models.py page_title; a test compares). "Inside and
 * out" is not said of a model that draws one piece, or an outline with nothing inside. */
export function pageName(name, model) {
  if (model?.solid_outline) return `${name}, its outline`;
  if (model?.draws === 'part') return `${name}, one part of it`;
  if (model?.draws === 'main_volume') return `${name}, its main sensitive volume`;
  return `${name}, inside and out`;
}

const record = (atlas, slug) => (atlas.detectors || {})[`detector:${slug}`];

/** The tab's title for `view/model/<slug>`, or null when there is no such model. */
export async function modelPageTitle(slug, atlas, loader) {
  const detector = record(atlas, slug);
  if (!detector) return null;
  if (LAYERED.includes(slug)) return pageName(detector.name);
  if (loader?.isBundleListed && !(await loader.isBundleListed(`models/${slug}.json`))) return null;
  // what an outline draws is in the index of models; without it the title says no more than the name
  const row = await loader?.getModelIndex?.().then((index) => index.models[slug]).catch(() => null);
  return row ? pageName(detector.name, row) : detector.name;
}

export function modelParent(slug, atlas) {
  const detector = record(atlas, slug);
  return detector ? { route: { type: 'detector', slug }, label: `Back to ${detector.name}` } : null;
}

export function modelSearchEntries(atlas) {
  const rows = [{
    type: 'view',
    id: `view:${GALLERY_NAME}`,
    name: GALLERY_TITLE,
    aliases: ['3D detector', '3D model', 'detector model', 'inside a detector', 'look inside a detector', 'cutaway'],
    subtitle: 'Detectors to turn, cut open and walk through',
  }];
  for (const slug of LAYERED) {
    const detector = record(atlas, slug);
    if (!detector) continue;
    rows.push({
      type: 'view',
      id: `view:${VIEW_NAME}/${slug}`,
      name: pageName(detector.name),
      aliases: [],
      subtitle: '3D model, to scale',
    });
  }
  return rows;
}
