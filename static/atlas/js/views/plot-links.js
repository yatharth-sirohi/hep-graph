// plot-links.js — the plots an experiment's or a result's points are on (A33), from
// plots/index.json, as links for a record panel's "See the physics" line.
import * as loader from '../loader.js';
import { PLOTS, VIEW_NAME } from './plot-rows.js';

/** At most three, one a plot (at the first panel the record is on), then one to the list. */
export async function plotLinksFor(id) {
  const index = await loader.getPlotIndex();
  const found = new Map();
  for (const place of index[id.startsWith('result:') ? 'results' : 'experiments']?.[id] || []) {
    const [plot] = place.split('/');
    if (!found.has(plot) && PLOTS[plot]) {
      found.set(plot, { slug: `${VIEW_NAME}/${place.replace(/\/main$/, '')}`, title: PLOTS[plot].title });
    }
  }
  const links = [...found.values()];
  return links.length > 3 ? [...links.slice(0, 3), { slug: VIEW_NAME, title: `and ${links.length - 3} more` }] : links;
}
