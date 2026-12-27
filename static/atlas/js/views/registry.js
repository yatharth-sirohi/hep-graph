// registry.js — the table of Atlas "views": full-stage pages that draw a physics
// figure from Atlas records (a cross-section of the Earth along a neutrino beam
// today, and the detector line-up; the energy-frontier chart, the underground chart
// and "follow the proton" next). A view is ONE module plus ONE line in VIEWS below.
//
// ROUTE      /atlas/view/<name>/<arg>       (state.js: address.js ROUTE_TYPES)
//            It is an ordinary route: Back/Forward, a pasted link, the `?y=` year and
//            the search box all reach it through the code every other route uses. The
//            `<arg>` is the view's own business (the beam section: `lbnf` or `numi~1`).
//
// THE ENTRY  VIEWS[name] = {
//              title,                    working title (the owner names features), shown
//                                        in the heading while the module loads
//              load,                     () => import('./<name>.js') — nothing loads
//                                        until the route is opened
//              parent(arg, atlas),       optional: { route, label } where "Back" goes
//                                        when the reader did not arrive from inside the
//                                        Atlas (a pasted link); `route` is { type, slug }
//              pageTitle(arg, atlas, loader), optional: the tab's title (or a promise of
//                                        it), null for an address with nothing behind it
//              searchEntries(atlas),     optional: search rows { type: 'view',
//                                        id: 'view:<name>/<arg>', name, aliases,
//                                        subtitle } so the search box reaches the view.
//                                        Imported statically, so keep it small and pure.
//              readsYear,                does the figure follow the timeline's year or
//                                        range? Without it the year bar is not shown.
//            }
//
// THE MODULE exports  mount(ctx)  and may return { update(ctx), destroy() }, directly
//            or as a promise. `update` runs when only the year/range changed; `destroy`
//            when the route leaves or another view takes over (stop observers, timers).
//
//   ctx = {
//     arg,            the part of the route after `<name>/`
//     atlas, index,   atlas.json (site coordinates already lifted to lat/lon) and the id -> record map
//     loader,         lazy bundles: getProvenance(), getSources(), getText(), …
//     navigate,       state.navigate — open a record (`navigate({ entity: { type, slug } })`)
//     timelineState,  { year } or { range: [lo, hi] }, the selected timeline position
//     energyGeV, mixingDeg, keepRatio, scoped beam-lab inputs (GeV, degrees, boolean)
//     wimpProbe, scoped exact-mass/hypothetical-factor setup for the limit exercise
//     collisionEnergyGeV, scoped total proton energy for the energy-frontier lab
//     host,           the framework's frame (below)
//   }
//   host = {
//     body,                      element for the figure and its numbers (the module owns it)
//     method,                    element inside the "Inputs and method" disclosure
//     setTitle(text), setSubtitle(textOrNode),
//     setBack({ label, route }), where "Back" goes without history (default: the globe)
//     announce(text),            polite live-region message
//     fail(message, { retry }),  show an error instead of a figure: a view that cannot
//                                draw says so; it never draws an empty chart
//   }
//
// RULES  (docs/HEP_ATLAS_TEACHING_PLAN.md, principle 1)
//   * Every mark is traceable: a computed number states its formula and inputs in
//     `host.method`, with its uncertainty; a plotted record names its source.
//   * A failure is an error message, never an empty or default figure.
//   * Use only the tokens in atlas.css; the view's own rules live in views.css.
//   * Respect prefers-reduced-motion (no animation) and give the SVG a <title>/<desc>
//     and its numbers in a table.

import { VIEW_NAME, WORKING_TITLE, beamRows, beamSearchEntries, parseArg } from './beam-rows.js';
import * as underground from './underground-rows.js';
import * as frontier from './frontier-rows.js';
import { PERSON_VIEW, PERSON_VIEW_TITLE } from '../hepgraph.js';
import {
  VIEW_NAME as COMPARE_NAME, WORKING_TITLE as COMPARE_TITLE, compareSearchEntries,
} from './compare-route.js';
import {
  VIEW_NAME as RESULTS_VIEW, WORKING_TITLE as RESULTS_TITLE, resultsParent, resultsSearchEntries,
} from './results-rows.js';
import {
  VIEW_NAME as LIMITS_VIEW, WORKING_TITLE as LIMITS_TITLE, limitsParent, limitsSearchEntries,
} from './limits-rows.js';
import {
  VIEW_NAME as SCALE_VIEW_NAME, WORKING_TITLE as SCALE_WORKING_TITLE, scaleSearchEntries,
} from './scale-detectors.js';
import * as models from './model-rows.js';
import * as plots from './plot-rows.js';
import { ACTIVITY_ROWS, ACTIVITY_WORDS } from './activity-rows.js';

export const VIEWS = {
  [VIEW_NAME]: {
    title: WORKING_TITLE,
    load: () => import('./beam-section.js'),
    readsYear: true,
    parent(arg, atlas) {
      const parsed = parseArg(arg);
      const beamline = parsed && (atlas.beamlines || {})[`beamline:${parsed.slug}`];
      return beamline ? { route: { type: 'beamline', slug: parsed.slug }, label: `Back to ${beamline.name}` } : null;
    },
    searchEntries: beamSearchEntries,
  },
  [underground.VIEW_NAME]: {
    title: underground.WORKING_TITLE,
    load: () => import('./underground.js'),
    readsYear: false,
    searchEntries: underground.undergroundSearchEntries,
  },
  [frontier.VIEW_NAME]: {
    title: frontier.WORKING_TITLE,
    load: () => import('./energy-frontier.js'),
    readsYear: true,
    searchEntries: frontier.frontierSearchEntries,
  },
  // `/atlas/view/person/<inspire-author-id>`: where the Atlas places one HEP Graph researcher.
  // No search entries: people are never in the search box (ontology A14); the route is
  // reached from HEP Graph's person panel and from the collaboration and experiment panels.
  [PERSON_VIEW]: {
    title: PERSON_VIEW_TITLE,
    load: () => import('./person.js'),
    readsYear: false,
  },
  // Two to four experiments side by side: /atlas/view/compare/dune,juno (compare-route.js).
  [COMPARE_NAME]: {
    title: COMPARE_TITLE,
    load: () => import('./compare.js'),
    readsYear: true,
    searchEntries: compareSearchEntries,
  },
  // ---- M4: results timeline and the exclusion plot (views/results-*.js, views/limits*.js)
  [RESULTS_VIEW]: {
    title: RESULTS_TITLE,
    load: () => import('./results-story.js'),
    readsYear: true,
    parent: resultsParent,
    searchEntries: resultsSearchEntries,
  },
  [LIMITS_VIEW]: {
    title: LIMITS_TITLE,
    load: () => import('./limits.js'),
    readsYear: false,
    parent: limitsParent,
    searchEntries: limitsSearchEntries,
  },
  // The detector line-up: no argument (`/atlas/view/detector-scale`). It uses only the sourced
  // dimensions in the detector records; "Compare with…" on a local map is the other half
  // of the scale comparisons and lives in js/localmap-compare.js.
  [SCALE_VIEW_NAME]: {
    title: SCALE_WORKING_TITLE,
    load: () => import('./detector-scale.js'),
    readsYear: true,
    searchEntries: scaleSearchEntries,
  },
  // ---- walk-in detectors: the gallery and one viewer per built model (model-rows.js)
  [models.GALLERY_NAME]: {
    title: models.GALLERY_TITLE,
    load: () => import('./models-list.js'),
    readsYear: false,
    searchEntries: models.modelSearchEntries,
  },
  [models.VIEW_NAME]: {
    title: models.WORKING_TITLE,
    load: () => import('./model.js'),
    readsYear: false,
    parent: models.modelParent,
    pageTitle: models.modelPageTitle,
  },
  // ---- things to do: the list, and "Fire a particle" (/atlas/view/fire[/<detector-slug>])
  activities: {
    title: 'Things to do',
    load: () => import('./activities.js'),
    readsYear: false,
    searchEntries: () => [{
      type: 'view', id: 'view:activities', name: 'Things to do', aliases: ['activities', 'things to try', 'games'],
      subtitle: 'Short things to try in the Atlas',
    }],
  },
  fire: {
    title: 'Fire a particle',
    load: () => import('./fire.js'),
    readsYear: false,
    parent(arg, atlas) {
      const detector = (atlas.detectors || {})[`detector:${arg}`];
      return detector ? { route: { type: 'detector', slug: arg }, label: `Back to ${detector.name}` } : null;
    },
    async pageTitle(arg, atlas, loader) {
      if (!arg) return 'Fire a particle';
      const name = (atlas.detectors || {})[`detector:${arg}`]?.name;
      if (!name || (loader?.getModelIndex && !(await loader.getModelIndex()).models[arg]?.fire?.ok)) return null;
      return `Fire a particle in ${/(detector|array|spectrometer)$/.test(name) ? 'the ' : ''}${name}`;
    },
  },
  // ---- shaft ride: /atlas/view/shaft/<site-slug> (no slug: SNOLAB)
  shaft: {
    title: 'Shaft ride',
    load: () => import('./shaft.js'),
    readsYear: false,
    pageTitle(arg, atlas) {
      const site = (atlas.sites || {})[`site:${arg || 'snolab-underground-lab'}`];
      return site?.muon_flux && site.depth_mwe && (site.depth || site.depth_rock) ? `Shaft ride: ${site.name.replace(/\s*\([^)]*\)| surface campus/g, '')}` : null;
    },
  },
  // ---- where neutrino experiments sit: /atlas/view/baseline
  baseline: {
    title: 'Why each neutrino experiment sits where it does',
    load: () => import('./baseline.js'),
    readsYear: false,
  },
  // ---- what the detector sees: /atlas/view/sees/<super-kamiokande|icecube> (views/sees.js)
  sees: {
    title: 'What the detector sees',
    load: () => import('./sees.js'),
    readsYear: false,
    parent(arg, atlas) {
      const detector = (atlas.detectors || {})[`detector:${arg}`];
      return detector ? { route: { type: 'detector', slug: arg }, label: `Back to ${detector.name}` } : null;
    },
    pageTitle: (arg) => ({
      '': 'What the detector sees',
      'super-kamiokande': 'What Super-Kamiokande sees: a ring of light',
      icecube: 'What IceCube sees: strings lighting up',
      lhcb: 'What LHCb sees: layer after layer',
      'nova-far-detector': 'What NOvA sees: tracks in crossed cells',
      lz: 'What LZ sees: two flashes in liquid xenon',
      juno: 'What JUNO sees: a glowing sphere',
      'pierre-auger-observatory': 'What Pierre Auger sees: an air shower',
    })[arg] ?? null,
    searchEntries: () => [{
      type: 'view', id: 'view:sees/super-kamiokande', name: 'What the detector sees',
      aliases: ['cherenkov ring', 'event display'], subtitle: 'Super-Kamiokande: a ring of light on the wall',
    }, {
      type: 'view', id: 'view:sees/icecube', name: 'What IceCube sees',
      aliases: ['strings light up', 'muon track', 'cascade'], subtitle: 'Strings lighting up in the ice',
    }, ...[['lhcb', 'LHCb', 'Layer after layer'], ['nova-far-detector', 'NOvA', 'Tracks in crossed cells'],
      ['lz', 'LZ', 'Two flashes in liquid xenon'], ['juno', 'JUNO', 'A glowing sphere'],
      ['pierre-auger-observatory', 'Pierre Auger', 'An air shower on the plain']].map(([slug, name, subtitle]) => ({
      type: 'view', id: `view:sees/${slug}`, name: `What ${name} sees`, aliases: [`${name} event`], subtitle,
    }))],
  },
  // ---- two detectors in one room: /atlas/view/room[/<a>,<b>] (views/room.js)
  room: {
    title: 'Two detectors in one room',
    load: () => import('./room.js'),
    readsYear: false,
    pageTitle: (arg, atlas) => {
      const names = String(arg).split(',').map((slug) => atlas.detectors?.[`detector:${slug}`]?.name).map((name) => name && models.detectorName(name));
      return names.length === 2 && names[0] && names[1] && names[0] !== names[1]
        ? `${names[0]} and ${names[1]} in one room` : 'Two detectors in one room';
    },
  },
  // ---- powers of ten: one zoom from a person to the Earth (views/powers.js) ----
  powers: {
    title: 'Powers of ten',
    load: () => import('./powers.js'),
    readsYear: false,
  },
  // ---- how much ground for cosmic rays: /atlas/view/cosmic-ray-count (does not read the year)
  'cosmic-ray-count': {
    title: 'How much ground for cosmic rays',
    load: () => import('./cosmic-ray-count.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'How much ground for the highest-energy cosmic rays?'),
  },
  // ---- the neutron electric-dipole knobs: /atlas/view/neutron-edm (views/neutron-edm.js)
  'neutron-edm': {
    title: 'The four knobs of a neutron electric-dipole search',
    load: () => import('./neutron-edm.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'The four knobs of a neutron electric-dipole search'),
  },
  // ---- one sterile neutrino: /atlas/view/sterile-consistency (does not read the year)
  'sterile-consistency': {
    title: 'One sterile neutrino, three kinds of experiment',
    load: () => import('./sterile-consistency.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'One sterile neutrino, three kinds of experiment'),
  },
  // ---- three muon searches: /atlas/view/flavour-reach (views/flavour-reach.js)
  'flavour-reach': {
    title: 'Three muon searches, one new physics',
    load: () => import('./flavour-reach.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'Three muon searches, one new physics'),
  },
  // ---- from a handful of events to a branching ratio: /atlas/view/count-to-rate (does not read the year)
  'count-to-rate': {
    title: 'From events to a branching ratio',
    load: () => import('./count-to-rate.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'From a handful of events to a branching ratio'),
  },
  // ---- would a dark-matter detector have seen it: /atlas/view/recoils (views/recoils.js)
  recoils: {
    title: 'Would a detector have seen it?',
    load: () => import('./recoils.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'Would a dark-matter detector have seen it?'),
  },
  // ---- the tritium endpoint: /atlas/view/tritium-endpoint (does not read the year)
  'tritium-endpoint': {
    title: 'Weigh the neutrino at the tritium endpoint',
    load: () => import('./tritium-endpoint.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'Weigh the neutrino at the tritium endpoint'),
  },
  // ---- half-life to neutrino mass: /atlas/view/half-life-to-mass (views/half-life-to-mass.js)
  'half-life-to-mass': {
    title: 'From a half-life limit to a neutrino mass',
    load: () => import('./half-life-to-mass.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'From a half-life limit to a neutrino mass'),
  },
  // ---- count the neutrino families: /atlas/view/z-peak (views/z-peak.js; does not read the year)
  'z-peak': {
    title: 'Count the neutrino families',
    load: () => import('./z-peak.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'Count the neutrino families from the Z peak'),
  },
  // ---- near and far: /atlas/view/near-far (views/near-far.js; does not read the year)
  'near-far': {
    title: 'Near and far detectors',
    load: () => import('./near-far.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'Measure theta-13 with a near and a far detector'),
  },
  // ---- bend a track: /atlas/view/bend (views/bend.js; does not read the year)
  bend: {
    title: 'Bend a track',
    load: () => import('./bend.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'Bend a track: how a magnet measures momentum'),
  },
  // ---- one second at the LHC: /atlas/view/one-second (views/one-second.js)
  'one-second': {
    title: 'One second at the LHC',
    load: () => import('./one-second.js'),
    pageTitle: (arg) => (arg ? null : 'One second at the LHC'),
    readsYear: false,
    searchEntries: () => [{
      type: 'view', id: 'view:one-second', name: 'One second at the LHC',
      aliases: ['bunch crossings', 'trigger rate', 'pile-up', 'collisions per second'],
      subtitle: 'Turns, crossings, collisions and what is kept',
    }],
  },
  // ---- watch a discovery grow: /atlas/view/discovery/{higgs,z,w,top,oscillation} (views/discovery.js)
  discovery: {
    title: 'Watch a discovery grow',
    load: () => import('./discovery.js'),
    pageTitle: (arg) => ({ higgs: 'Watch a discovery grow: the Higgs boson', z: 'Watch a discovery grow: the Z boson',
      w: 'Watch a discovery grow: the W boson', top: 'Watch a discovery grow: the top quark',
      oscillation: 'Watch a discovery grow: neutrino oscillation' })[arg] ?? null,
    readsYear: false,
    searchEntries: () => [{
      type: 'view', id: 'view:discovery/higgs', name: 'Watch a discovery grow',
      aliases: ['five sigma', 'why five sigma takes data', 'Higgs bump histogram'],
      subtitle: 'Made-up events fill a histogram until the bump appears',
    }, {
      type: 'view', id: 'view:discovery/z', name: 'Watch the Z boson discovery grow',
      aliases: ['Z boson discovery 1983', 'UA1 UA2 Z events'],
      subtitle: 'Eight events and almost no background',
    }, {
      type: 'view', id: 'view:discovery/w', name: 'Watch the W boson discovery grow',
      aliases: ['W boson discovery 1983', 'UA1 UA2 W events'],
      subtitle: 'Single electrons with missing energy',
    }, {
      type: 'view', id: 'view:discovery/top', name: 'Watch the top quark discovery grow',
      aliases: ['top quark discovery 1995', 'CDF D0 top', 'discovery of the top quark'],
      subtitle: 'Published checkpoints from CDF and D0',
    }, {
      type: 'view', id: 'view:discovery/oscillation', name: 'Watch the discovery of neutrino oscillation grow',
      aliases: ['neutrino oscillation discovery', 'atmospheric neutrino anomaly', 'up-down asymmetry'],
      subtitle: 'Published checkpoints: atmospheric, solar and laboratory',
    }],
  },
  // ---- the decay checker: /atlas/view/decay-check (views/decay-check.js)
  'decay-check': {
    title: 'Can this decay happen?',
    load: () => import('./decay-check.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'Can this decay happen? And how far does it fly?'),
  },
  // ---- the 1987 supernova, neutrino by neutrino: /atlas/view/supernova-1987a (views/supernova-1987a.js)
  'supernova-1987a': {
    title: 'The 1987 supernova, neutrino by neutrino',
    load: () => import('./supernova-1987a.js'),
    pageTitle: (arg) => (arg ? null : 'The 1987 supernova, neutrino by neutrino'),
    readsYear: false,
    searchEntries: () => [{
      type: 'view', id: 'view:supernova-1987a', name: 'The 1987 supernova, neutrino by neutrino',
      aliases: ['SN 1987A', 'supernova 1987A', 'neutrino mass from a supernova'],
      subtitle: 'Play back the burst; give the neutrino a mass',
    }],
  },
  // ---- what the plus-or-minus is made of: /atlas/view/error-budget/<higgs-mass|w-mass|theta13|muon-g-2>
  'error-budget': {
    title: 'What the plus-or-minus is made of',
    load: () => import('./error-budget.js'),
    readsYear: false,
    pageTitle: (arg) => ({
      '': 'What the plus-or-minus is made of',
      'higgs-mass': 'What the plus-or-minus is made of: the Higgs mass',
      'w-mass': 'What the plus-or-minus is made of: the W mass',
      theta13: 'What the plus-or-minus is made of: θ₁₃',
      'muon-g-2': 'What the plus-or-minus is made of: the muon g−2',
    })[arg] ?? null,
    searchEntries: () => [{
      type: 'view', id: 'view:error-budget/higgs-mass', name: 'What the plus-or-minus is made of',
      aliases: ['error budget', 'statistical and systematic uncertainty', 'error bars apart'],
      subtitle: 'Split published uncertainties and see what more data would change',
    }],
  },
  // ---- find a particle in real collision data (views/find-particle.js)
  'find-particle': {
    title: 'Find a particle in real collision data',
    load: () => import('./find-particle.js'),
    pageTitle: (arg) => (arg ? null : 'Find a particle in real collision data'),
    readsYear: false,
    searchEntries: () => [{
      type: 'view', id: 'view:find-particle', name: 'Find a particle in real collision data',
      aliases: ['dimuon mass', 'invariant mass', 'J/psi peak', 'Z peak', 'CMS open data'],
      subtitle: 'Real CMS muon pairs: watch the J/psi, the upsilons and the Z stand out',
    }],
  },
  // ---- set a proton-lifetime limit: /atlas/view/set-limit (views/set-limit.js)
  'set-limit': {
    title: 'Set the proton-lifetime limit yourself',
    load: () => import('./set-limit.js'),
    readsYear: false,
  },
  // ---- today's best against what the next experiments aim for: /atlas/view/frontier
  frontier: {
    title: 'Today\u2019s best, and what comes next',
    load: () => import('./frontier.js'),
    readsYear: false,
    searchEntries: () => [{
      type: 'view', id: 'view:frontier', name: 'Today\u2019s best, and what comes next',
      aliases: ['open questions', 'next generation experiments', 'projected sensitivity', 'future experiments', 'neutrinoless double beta decay goals'],
      subtitle: 'Best limits today against what the next experiments aim for',
    }],
  },
  // ---- the muon g-2 storage ring: /atlas/view/muon-wiggle (views/muon-wiggle.js)
  'muon-wiggle': {
    title: 'The muon g-2 storage ring',
    load: () => import('./muon-wiggle.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'The muon g-2 storage ring: field, momentum, counts'),
  },
  // ---- how big and how clean must a double-beta experiment be (views/double-beta-reach.js)
  'double-beta-reach': {
    title: 'How big, how clean',
    load: () => import('./double-beta-reach.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'How big and how clean must a double-beta experiment be'),
  },
  // ---- muon g-2, choose the theory input: /atlas/view/g-2-inputs (views/g-2-inputs.js)
  'g-2-inputs': {
    title: 'Muon g\u22122: choose the theory input',
    load: () => import('./g-2-inputs.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'Muon g\u22122: choose the theory input'),
  },
  // ---- CP violation or mass ordering: /atlas/view/cp-counts (views/cp-counts.js)
  'cp-counts': {
    title: 'CP violation or mass ordering?',
    load: () => import('./cp-counts.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'CP violation or mass ordering? T2K and NOvA event counts'),
    searchEntries: () => [{
      type: 'view', id: 'view:cp-counts', name: 'CP violation or mass ordering?',
      aliases: ['CP phase', 'delta CP', 'neutrino mass ordering', 'T2K and NOvA event counts'],
      subtitle: 'What the two beams should count, against what they counted',
    }],
  },
  // ---- kaon or pion by timing: /atlas/view/time-of-flight (views/time-of-flight.js)
  'time-of-flight': {
    title: 'Kaon or pion? Time it',
    load: () => import('./time-of-flight.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'Tell a kaon from a pion by timing it'),
  },
  // ---- the missing solar neutrinos: /atlas/view/solar-neutrinos-three (does not read the year)
  'solar-neutrinos-three': {
    title: 'Solar neutrinos from three reactions',
    load: () => import('./solar-neutrinos-three.js'),
    readsYear: false,
    pageTitle: (arg) => (arg ? null : 'The missing solar neutrinos, from three reactions'),
  },
  // ---- ride the beam (ride.js): a proton through CERN's chain (`ride/lhc`), or a neutrino
  // through the Earth (`ride/<beamline>[~<row>]`).
  ride: {
    title: 'Ride the beam',
    load: () => import('./ride.js'),
    readsYear: false,
    pageTitle(arg, atlas) {
      if (arg === 'lhc') return 'Ride the beam: a proton to a collision';
      const parsed = parseArg(arg);
      const beamline = parsed && (atlas.beamlines || {})[`beamline:${parsed.slug}`];
      return beamline ? `Ride the beam: ${beamline.name}` : null;
    },
    searchEntries: (atlas) => [['lhc', 'a proton to a collision', ['LHC ride']],
      ...beamRows(atlas).filter((r) => r.sourcedKm).map((r) => [r.arg, `a neutrino, ${r.label}`, [`${r.to.short} ride`, `${r.beamline.name} ride`]])]
      .map(([arg, what, aliases]) => ({
        type: 'view', id: `view:ride/${arg}`, name: `Ride the beam: ${what}`, aliases, subtitle: 'A ride along the beam',
      })),
  },
  // ---- design a detector: /atlas/view/design (views/design.js; does not read the year)
  design: {
    title: 'Design a detector',
    load: () => import('./design.js'),
    readsYear: false,
    searchEntries: () => [{
      type: 'view', id: 'view:design', name: 'Design a detector',
      aliases: ['build a detector', 'detector layers'], subtitle: 'Choose layers and see what gets through',
    }],
  },
  // ---- do these measurements agree? /atlas/view/agree/<plot>[/<panel>] (views/agree.js, A41)
  agree: {
    title: 'Do these measurements agree?',
    load: () => import('./agree.js'),
    readsYear: false,
    pageTitle: (arg) => {
      const { row, panel } = plots.plotFor(arg || 'w-mass');
      const found = row?.panels.find((p) => p.id === (panel || row.panels[0].id));
      return found ? `Do these measurements agree? ${row.title}${found.id === 'main' ? '' : `: ${found.title}`}` : null;
    },
  },
  // ---- the seminar kit: /atlas/view/kit[/<topic>] (views/kit.js)
  kit: {
    title: 'Seminar kit',
    load: () => import('./kit.js'),
    readsYear: false,
    async pageTitle(arg, atlas, loader) {
      if (!arg) return 'Seminar kit';
      const kit = loader?.getKits && (await loader.getKits()).kits.find((k) => k.id === arg);
      return kit ? `Seminar kit: ${kit.title}` : null;
    },
  },
  // ---- combine the W mass with shared uncertainties: /atlas/view/combine/w-mass (views/combine.js, A63)
  combine: {
    title: 'Combine the W mass with shared uncertainties',
    load: () => import('./combine.js'),
    readsYear: false,
    pageTitle: (arg) => (arg === 'w-mass' ? 'Combine the W mass with shared uncertainties' : null),
  },
  // ---- the physics plots (A33): /atlas/view/plot[/<plot>[/<panel>]] (views/plot*.js)
  [plots.VIEW_NAME]: {
    title: plots.WORKING_TITLE,
    load: () => import('./plot.js'),
    readsYear: true,
    parent: plots.plotParent,
    searchEntries: plots.plotSearchEntries,
  },
};

/** `{ name, arg }` from the route's slug (`beam-section/lbnf~1`). */
export function parseViewSlug(slug) {
  const at = String(slug || '').indexOf('/');
  if (at < 0) return { name: String(slug || ''), arg: '' };
  return { name: slug.slice(0, at), arg: slug.slice(at + 1) };
}

export function getView(name) {
  return Object.prototype.hasOwnProperty.call(VIEWS, name) ? VIEWS[name] : null;
}

/** Search rows of every registered view, for the search box. The activities (activity-rows.js, the
 * one list of them) are each found by title; a view that has a row of its own for the same address
 * keeps its name and second line, and gains the activity's title and words as aliases. */
export function viewSearchEntries(atlas, activities = ACTIVITY_ROWS) {
  const rows = new Map(Object.values(VIEWS)
    .flatMap((view) => (view.searchEntries ? view.searchEntries(atlas) : [])).map((row) => [row.id, row]));
  // A plot with a page of its own (WIMP) is found through that page's row: also by its title.
  for (const plot of Object.values(plots.PLOTS)) {
    const row = plot.page && rows.get(`view:${plot.page}`);
    if (row) rows.set(row.id, { ...row, aliases: [...row.aliases, plot.title] });
  }
  for (const activity of activities) {
    const id = `view:${activity.href.replace('/atlas/view/', '')}`;
    const own = rows.get(id);
    const aliases = [...(own?.aliases || []), ...(ACTIVITY_WORDS[activity.slug] || [])];
    if (own && own.name !== activity.title) aliases.unshift(activity.title);
    rows.set(id, {
      type: 'view', id, name: own?.name || activity.title, aliases: [...new Set(aliases)],
      subtitle: own?.subtitle || activity.lead,
    });
  }
  // What the search box calls a row (searchrank.js typeWord): every address of an activity is an
  // "Activity", also one added to activity-rows.js tomorrow.
  const parts = new Set(activities.map((activity) => activity.href.replace('/atlas/view/', '').split('/')[0]));
  for (const row of rows.values()) if (parts.has(row.id.replace(/^view:/, '').split('/')[0])) row.kind = 'Activity';
  return [...rows.values()];
}
