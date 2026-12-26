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
  'neutrino-mixing': {
    slug: 'neutrino-mixing',
    title: 'Neutrino mixing over time',
    panels: [
      { id: 'dm2-32', title: 'Mass splitting |Δm²₃₂|' },
      { id: 'theta23', title: 'Mixing angle θ₂₃' },
      { id: 'theta13', title: 'Mixing angle θ₁₃' },
      { id: 'dm2-21', title: 'Mass splitting Δm²₂₁' },
      { id: 'theta12', title: 'Mixing angle θ₁₂' },
    ],
    topics: [
      { topic_id: 'topic:neutrino-physics', panel: 'theta13' },
      { topic_id: 'topic:neutrino-oscillations', panel: 'dm2-32' },
      { topic_id: 'topic:reactor-neutrinos', panel: 'theta13' },
      { topic_id: 'topic:atmospheric-neutrinos', panel: 'theta23' },
    ],
    aliases: ['theta13', 'neutrino mixing angles', 'delta m squared', 'neutrino oscillation parameters'],
  },
  'double-beta-decay': {
    slug: 'double-beta-decay',
    title: 'The search for neutrinoless double-beta decay',
    panels: [
      { id: 'main', title: 'Half-life limit' },
    ],
    topics: [
      { topic_id: 'topic:neutrinoless-double-beta-decay', panel: 'main' },
    ],
    aliases: ['neutrinoless double beta decay', '0vbb', 'majorana neutrino', 'half-life limit'],
  },
  'proton-decay': {
    slug: 'proton-decay',
    title: 'How long does a proton live?',
    panels: [
      { id: 'e-pi0', title: 'Proton to positron and neutral pion' },
      { id: 'nu-kaon', title: 'Proton to antineutrino and kaon' },
      { id: 'mu-pi0', title: 'Proton to muon and neutral pion' },
      { id: 'invisible', title: 'Neutron to nothing visible' },
    ],
    topics: [
      { topic_id: 'topic:nucleon-decay', panel: 'e-pi0' },
    ],
    aliases: ['proton lifetime', 'nucleon decay', 'grand unification'],
  },
  'axion-coupling': {
    slug: 'axion-coupling',
    title: 'Where the axion could still hide',
    panels: [
      { id: 'main', title: 'Axion coupling to light against mass' },
    ],
    topics: [
      { topic_id: 'topic:axions-alps', panel: 'main' },
    ],
    aliases: ['axion', 'axion photon coupling', 'haloscope', 'axion-like particles'],
  },
  'neutrino-mass': {
    slug: 'neutrino-mass',
    title: 'How heavy is a neutrino?',
    panels: [
      { id: 'direct', title: 'Direct laboratory limits' },
      { id: 'cosmology', title: 'Limits from cosmology' },
    ],
    topics: [
      { topic_id: 'topic:neutrino-mass-direct', panel: 'direct' },
      { topic_id: 'topic:cosmology', panel: 'cosmology' },
      { topic_id: 'topic:cmb', panel: 'cosmology' },
    ],
    aliases: ['neutrino mass', 'KATRIN', 'tritium endpoint', 'sum of neutrino masses'],
  },
  'muon-g-2': {
    slug: 'muon-g-2',
    title: 'The muon’s magnetism',
    panels: [
      { id: 'value', title: 'The size of the extra magnetism' },
      { id: 'precision', title: 'How finely it has been measured' },
    ],
    topics: [
      { topic_id: 'topic:muon-precision-physics', panel: 'value' },
      { topic_id: 'topic:precision-and-rare-processes', panel: 'precision' },
    ],
    aliases: ['muon g-2', 'g-2', 'anomalous magnetic moment', 'muon magnetic moment'],
  },
  'higgs-mass': {
    slug: 'higgs-mass',
    title: 'The mass of the Higgs boson',
    panels: [
      { id: 'main', title: 'Higgs boson mass' },
    ],
    topics: [
      { topic_id: 'topic:higgs-physics', panel: 'main' },
      { topic_id: 'topic:collider-physics', panel: 'main' },
    ],
    aliases: ['mass of the Higgs', '125 GeV'],
  },
  'w-mass': {
    slug: 'w-mass',
    title: 'The mass of the W boson',
    panels: [
      { id: 'main', title: 'W boson mass' },
      { id: 'first', title: 'First measurements' },
    ],
    topics: [
      { topic_id: 'topic:electroweak-physics', panel: 'main' },
    ],
    aliases: ['w boson mass', 'w mass', 'electroweak fit'],
  },
  'weak-mixing-angle': {
    slug: 'weak-mixing-angle',
    title: 'The weak mixing angle',
    panels: [{ id: 'main', title: 'Weak mixing angle' }],
    topics: [],   // topic:electroweak-physics already shows the W mass, and a topic has one figure
    aliases: ['weak mixing angle', 'weinberg angle', 'sin2 theta w', 'effective leptonic weak mixing angle', 'electroweak mixing angle'],
  },
  'rare-kaon-decays': {
    slug: 'rare-kaon-decays',
    title: 'Two very rare kaon decays',
    panels: [
      { id: 'charged', title: 'Charged kaon decay' },
      { id: 'neutral', title: 'Neutral kaon decay' },
    ],
    topics: [
      { topic_id: 'topic:rare-kaon-physics', panel: 'charged' },
      { topic_id: 'topic:flavor-physics', panel: 'neutral' },
    ],
    aliases: ['rare kaon decays', 'K to pi nu nu', 'NA62', 'KOTO'],
  },
  'bs-to-mumu': {
    slug: 'bs-to-mumu',
    title: 'The hunt for a Bs meson turning into two muons',
    panels: [
      { id: 'main', title: 'How often a Bs meson decays to two muons' },
    ],
    topics: [
      { topic_id: 'topic:b-physics', panel: 'main' },
    ],
    aliases: ['Bs to mu mu', 'B_s dimuon decay', 'rare B decays', 'bs2mumu'],
  },
  'sterile-neutrinos': {
    slug: 'sterile-neutrinos',
    title: 'The hunt for a fourth neutrino',
    panels: [
      { id: 'electron', title: 'Electron neutrinos disappearing' },
      { id: 'appearance', title: 'Electron neutrinos appearing' },
      { id: 'muon', title: 'Muon neutrinos disappearing' },
    ],
    topics: [
      { topic_id: 'topic:sterile-neutrinos', panel: 'electron' },
    ],
    aliases: ['sterile neutrino', 'fourth neutrino', '3+1', 'reactor anomaly'],
  },
  'top-mass': {
    slug: 'top-mass',
    title: 'The mass of the top quark',
    panels: [
      { id: 'main', title: 'Top quark mass' },
      { id: 'early', title: 'Before and at discovery' },
    ],
    topics: [
      { topic_id: 'topic:top-physics', panel: 'main' },
    ],
    aliases: ['top quark mass', 'top mass', 'discovery of the top quark'],
  },
  'muon-to-e-gamma': {
    slug: 'muon-to-e-gamma',
    title: 'A muon into an electron and a photon?',
    panels: [
      { id: 'main', title: 'Limit on the decay' },
      { id: 'others', title: 'Three electrons, or a nucleus' },
    ],
    topics: [
      { topic_id: 'topic:lepton-flavor-violation', panel: 'main' },
    ],
    aliases: ['mu to e gamma', 'muon to electron photon', 'lepton flavour violation', 'MEG', 'mu to three electrons', 'muon to electron conversion'],
  },
  'strong-coupling': {
    slug: 'strong-coupling',
    title: 'How strong is the strong force?',
    panels: [
      { id: 'main', title: 'Strong coupling at the Z mass' },
    ],
    topics: [
      { topic_id: 'topic:qcd', panel: 'main' },
    ],
    aliases: ['strong coupling', 'alpha_s', 'alpha s', 'alphas'],
  },
  'lepton-universality': {
    slug: 'lepton-universality',
    title: 'Do electrons and muons behave alike?',
    panels: [
      { id: 'rk', title: 'R(K)' },
      { id: 'rkstar', title: 'R(K*)' },
    ],
    topics: [], // topic:b-physics shows the rare Bs decay, and a topic has one figure
    aliases: ['lepton universality', 'lepton flavour universality', 'R(K)', 'R(K*)', 'electrons and muons'],
  },
  'electric-dipole-moment': {
    slug: 'electric-dipole-moment',
    title: 'The search for an electric dipole moment',
    panels: [
      { id: 'neutron', title: 'The neutron' },
      { id: 'electron', title: 'The electron' },
    ],
    topics: [], // topic:neutron-physics shows the neutron's lifetime, and a topic has one figure
    aliases: ['electric dipole moment', 'EDM', 'neutron EDM', 'electron EDM'],
  },
  'charm-cp-violation': {
    slug: 'charm-cp-violation',
    title: 'CP violation in charm: the long road to a discovery',
    panels: [
      { id: 'difference', title: 'The difference that gave the discovery' },
      { id: 'kk', title: 'Decay into two kaons' },
      { id: 'pipi', title: 'Decay into two pions' },
    ],
    topics: [
      { topic_id: 'topic:charm-physics', panel: 'difference' },
    ],
    aliases: ['charm cp violation', 'delta a cp', 'D0 decays'],
  },
  'wimp-si': {
    slug: 'wimp-si',
    title: 'How far have dark matter searches ruled out WIMPs?',
    description: 'What three xenon experiments have ruled out, mass by mass, with an exercise to try.',
    page: 'limits/wimp-si',
    panels: [{ id: 'main', title: 'Spin-independent cross section' }],
    topics: [
      { topic_id: 'topic:dark-matter', panel: 'main' },
      { topic_id: 'topic:direct-dark-matter-detection', panel: 'main' },
    ],
    aliases: ['wimp', 'dark matter exclusion plot', 'direct detection'],
  },
  'neutron-lifetime': {
    slug: 'neutron-lifetime',
    title: 'How long a neutron lives',
    panels: [
      { id: 'main', title: 'Neutron lifetime: beam against bottle' },
    ],
    topics: [
      { topic_id: 'topic:neutron-physics', panel: 'main' },
    ],
    aliases: ['neutron lifetime', 'neutron lifetime puzzle', 'beam and bottle', 'how long does a neutron live'],
  },
  'cp-angle-beta': {
    slug: 'cp-angle-beta',
    title: 'Matter against antimatter: the angle β',
    panels: [
      { id: 'main', title: 'The angle β since 2001' },
      { id: 'first', title: 'First attempts' },
    ],
    topics: [
      { topic_id: 'topic:cp-violation', panel: 'main' },
    ],
    aliases: ['sin2beta', 'sin 2 beta', 'angle beta', 'phi1', 'CP violation in B mesons', 'unitarity triangle'],
  },
  'missing-solar-neutrinos': {
    slug: 'missing-solar-neutrinos',
    title: 'The missing solar neutrinos, found',
    panels: [
      { id: 'boron', title: 'Seen one way, then every way' },
      { id: 'counting', title: 'The first counts, atom by atom' },
    ],
    topics: [
      { topic_id: 'topic:solar-neutrinos', panel: 'boron' },
    ],
    aliases: ['solar neutrino problem', 'missing solar neutrinos', 'solar neutrino deficit', 'boron-8 flux', 'SNO neutral current'],
  },
  'proton-radius': {
    slug: 'proton-radius',
    title: 'How big is a proton?',
    panels: [
      { id: 'main', title: 'Proton charge radius' },
    ],
    topics: [
      { topic_id: 'topic:hadron-structure', panel: 'main' },
    ],
    aliases: ['proton radius puzzle', 'proton radius', 'proton charge radius', 'size of the proton'],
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
  const list = {
    type: 'view', id: `view:${VIEW_NAME}`, name: WORKING_TITLE, aliases: ['plots', 'graphs', 'charts of results'],
    subtitle: 'The list of the Atlas’s plots',
  };
  return [list, ...Object.values(PLOTS).filter((row) => !row.page).map((row) => ({
    type: 'view',
    id: `view:${VIEW_NAME}/${row.slug}`,
    name: row.title,
    aliases: row.aliases,
    subtitle: 'Physics plot · every point cited',
  }))];
}

/** Where "Back" goes from a pasted link: the topic of the panel, else the first of the plot. */
export function plotParent(arg, atlas) {
  const { panel, row } = plotFor(arg);
  if (!row) return null;
  const wanted = row.topics.find((topic) => topic.panel === panel) || row.topics[0];
  const topic = wanted && (atlas.topics || {})[wanted.topic_id];
  return topic ? { route: { type: 'topic', slug: wanted.topic_id.split(':')[1] }, label: `Back to ${topic.name}` } : null;
}
