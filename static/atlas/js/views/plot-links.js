// plot-links.js — the plots an experiment's or a result's points are on (A33), from
// plots/index.json, as links for a record panel's "See the physics" line.
import * as loader from '../loader.js';
import { PLOTS, VIEW_NAME } from './plot-rows.js';

/** The question of "today's best, and what comes next" (views/frontier.js) that goes with a plot,
 * or with one panel of it where the panels are different questions. */
const FRONTIER_PLOT = {
  'double-beta-decay': 'xe136',
  'wimp-si': 'dm-40',
  'neutrino-mixing': { 'dm2-21': 'osc-dm21', theta12: 'osc-th12', 'dm2-32': 'osc-dm3x' },
};
/** The same for a lane of "Results as a story". */
const FRONTIER_TOPIC = {
  'topic:neutrinoless-double-beta-decay': 'xe136',
  'topic:neutrino-oscillations': 'osc-dm21',
  'topic:dark-matter': 'dm-40',
  'topic:precision-and-rare-processes': 'mu-conv',
  'topic:lepton-flavor-violation': 'mu-conv',
};
const href = (question) => (question ? `/atlas/view/frontier?nx1=${question}` : null);
export function frontierHref(plot, panel) {
  const found = FRONTIER_PLOT[plot];
  return href(typeof found === 'object' ? found[panel] : found);
}
export const frontierTopicHref = (topicId) => href(FRONTIER_TOPIC[topicId]);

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
