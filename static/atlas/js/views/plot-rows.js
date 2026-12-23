// plot-rows.js — the start-up half of the physics plots (A33): which plots are published,
// and how links, search rows and "Back" name them.  Pure (no DOM, no fetch), imports only
// address.js: registry.js loads it on the first screen.
//
//   /atlas/view/plot                     the list of plots
//   /atlas/view/plot/<plot>[/<panel>]    one plot (plot.js); no panel: its default panel
//
// PLOTS holds the published plots only, one row each, equal to the definition in
// data/atlas/plots/ (tests/test_atlas_plot_view.py).  Publishing a plot is two edits: its
// `status` there and its row here.  A row with `page` has a page of its own already
// (the WIMP exclusion plot), so it gets no search row of its own.

import { routeHref } from '../address.js';

export const VIEW_NAME = 'plot';
export const WORKING_TITLE = 'Physics plots';

export const PLOTS = {
  'wimp-si': {
    slug: 'wimp-si',
    title: 'How far have dark matter searches ruled out WIMPs?',
    page: 'limits/wimp-si',
    panels: [{ id: 'main', title: 'Spin-independent cross section' }],
    topics: [
      { topic_id: 'topic:dark-matter', panel: 'main' },
      { topic_id: 'topic:direct-dark-matter-detection', panel: 'main' },
    ],
    aliases: ['wimp', 'dark matter exclusion plot', 'direct detection'],
  },
};

export function plotHref(slug, panel = null) {
  return routeHref({ type: 'view', slug: [VIEW_NAME, slug, panel].filter(Boolean).join('/') });
}

/** `{ slug, panel, row }` for a route argument: `row` is the published plot, or null. */
export function plotFor(arg) {
  const [slug = '', panel = ''] = String(arg || '').split('/');
  return { slug, panel: panel || null, row: Object.prototype.hasOwnProperty.call(PLOTS, slug) ? PLOTS[slug] : null };
}

/** The title the server wrote for a published plot's page (hepgraph/atlas/plots.py `pages`), or null. */
export function plotPageTitle(arg) {
  const { panel, row } = plotFor(arg);
  if (!row) return null;
  const found = panel && row.panels.find((p) => p.id === panel);
  return found && found.id !== 'main' ? `${row.title}: ${found.title}` : row.title;
}

/** `{ plot, panel }` of the figure at the top of a topic page, or null. */
export function figureForTopic(topicId) {
  for (const row of Object.values(PLOTS)) {
    const found = row.topics.find((topic) => topic.topic_id === topicId);
    if (found) return { plot: row.slug, panel: found.panel };
  }
  return null;
}

export function plotSearchEntries() {
  return Object.values(PLOTS).filter((row) => !row.page).map((row) => ({
    type: 'view',
    id: `view:${VIEW_NAME}/${row.slug}`,
    name: row.title,
    aliases: row.aliases,
    subtitle: 'Physics plot · every point cited',
  }));
}

/** Where "Back" goes from a pasted link: the topic of the panel, else the first of the plot. */
export function plotParent(arg, atlas) {
  const { panel, row } = plotFor(arg);
  if (!row) return null;
  const wanted = row.topics.find((topic) => topic.panel === panel) || row.topics[0];
  const topic = wanted && (atlas.topics || {})[wanted.topic_id];
  return topic ? { route: { type: 'topic', slug: wanted.topic_id.split(':')[1] }, label: `Back to ${topic.name}` } : null;
}
