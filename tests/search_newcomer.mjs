// search_newcomer.mjs: what a newcomer types into the search box, and what should be in the first three.
//
// Runs the app's own ranking (static/atlas/js/searchrank.js) over the built search index plus the rows
// the views add in the browser (views/registry.js), exactly as app.js hands them to search.js.
//
//   node tests/search_newcomer.mjs [bundle-dir] [--all]     (default static/atlas/generated)
//
// Prints the score and every failing query; with --json prints them as JSON (tests/test_atlas_search_newcomer.py).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const JS = process.env.ATLAS_SEARCH_JS || path.join(ROOT, 'static', 'atlas', 'js');

// A target is an entry id; a trailing `*` matches any id with that start. Several targets: any one will do.
// `country:XX` is a facility whose subtitle ends in that country code.
const e = (s) => `experiment:${s}`;
const d = (s) => `detector:${s}`;
const f = (s) => `facility:${s}`;
const a = (s) => `accelerator:${s}`;
const t = (s) => `topic:${s}`;
const v = (s) => `view:${s}`;
const r = (s) => `result:${s}`;

const LHC = [a('lhc')];
const ATLAS = [e('atlas'), d('atlas')];
const CMS = [e('cms'), d('cms')];
const SK = [e('super-kamiokande'), d('super-kamiokande')];
const HK = [e('hyper-kamiokande'), d('hyper-kamiokande')];
const ICECUBE = [e('icecube'), d('icecube')];
const DUNE = [e('dune')];
const LZ = [e('lz'), d('lz')];
const SNO = [e('sno'), d('sno')];
const KATRIN = [e('katrin'), d('katrin')];
const CERN = [f('cern')];
const FNAL = [f('fermilab')];
const SNOLAB = [f('snolab'), 'site:snolab-underground-lab'];
const GRANSASSO = [f('lngs*'), f('gran-sasso*'), 'site:lngs*', f('laboratori-nazionali-del-gran-sasso')];
const AUGER = [e('pierre-auger-observatory'), d('pierre-auger-observatory'), f('pierre-auger-observatory')];
const POLE = [f('amundsen-scott-south-pole-station'), 'site:south-pole*', ...ICECUBE];
const HIGGS = [t('higgs-physics'), r('atlas-higgs-observation-2012'), r('cms-higgs*'), v('results-story/higgs-physics'), v('plot/higgs-mass'), 'tour:higgs-hunt'];
const DM = [t('dark-matter'), v('limits/wimp-si'), v('results-story/dark-matter'), 'tour:going-underground-dark-matter'];
const G2 = [e('muon-g-2'), d('muon-g-2'), v('plot/muon-g-2'), r('muon-g-2*')];
const NUMASS = [v('plot/neutrino-mass'), t('neutrino-mass'), ...KATRIN];
const OSC = [t('neutrino-oscillations'), v('plot/neutrino-mixing'), v('results-story/neutrino-oscillations'), 'tour:neutrino-oscillation-story'];
const UNDERGROUND = [v('underground'), v('shaft'), 'tour:going-underground-dark-matter'];
const MODELS = [v('models'), 'view:model/*'];
const BIGGEST = [v('detector-scale'), v('room'), v('powers'), ...HK];

export const QUERIES = [
  // names, with and without accents, hyphens and spaces
  ['superkamiokande', SK], ['super kamiokande', SK], ['Super-K', SK], ['Super K', SK], ['superk', SK],
  ['super-kamiokande detector', [d('super-kamiokande')]], ['hyperkamiokande', HK], ['hyper k', HK], ['kamiokande', [e('kamiokande'), ...SK, f('kamioka-observatory')]],
  ['ice cube', ICECUBE], ['icecube', ICECUBE], ['Ice-Cube', ICECUBE], ['deep core', [d('icecube-deepcore')]],
  ['atlas', ATLAS], ['ATLAS detector', [d('atlas')]], ['cms', CMS], ['CMS experiment', [e('cms')]],
  ['alice', [e('alice'), d('alice')]], ['lhcb', [e('lhcb'), d('lhcb')]], ['LHC b', [e('lhcb'), d('lhcb')]],
  ['dune', DUNE], ['deep underground neutrino experiment', DUNE], ['juno', [e('juno'), d('juno')]],
  ['nova', [e('nova'), d('nova-far-detector')]], ['katrin', KATRIN], ['pierre auger', AUGER], ['auger', AUGER],
  ['lz', LZ], ['lux zeplin', LZ], ['luxzeplin', LZ], ['xenon nt', [e('xenonnt'), d('xenonnt')]], ['xenon', [e('xenonnt'), v('model/xenonnt'), e('xenon1t'), e('xenon100'), e('xenon10')]],
  ['sno', SNO], ['SNO+', [e('sno-plus'), d('sno-plus')]], ['sno plus', [e('sno-plus'), d('sno-plus')]], ['snolab', SNOLAB], ['sudbury', [...SNO, ...SNOLAB]],
  ['kamland', [e('kamland'), d('kamland')]], ['kam land zen', [e('kamland-zen')]], ['borexino', [e('borexino'), d('borexino')]],
  ['t2k', [e('t2k')]], ['minos', [e('minos'), d('minos-far-detector')]], ['opera', [e('opera'), d('opera')]], ['icarus', [e('icarus'), d('icarus-t600')]],
  ['microboone', [e('microboone'), d('microboone')]], ['micro boone', [e('microboone'), d('microboone')]], ['daya bay', [e('daya-bay')]], ['dayabay', [e('daya-bay')]],
  ['na62', [e('na62'), d('na62')]], ['babar', [e('babar'), d('babar')]], ['belle 2', [e('belle-ii'), d('belle-ii')]], ['belle II', [e('belle-ii'), d('belle-ii')]],
  ['CDF', [e('cdf'), d('cdf')]], ['D zero', [e('d0'), d('d0')]], ['dzero', [e('d0'), d('d0')]], ['km3net', [e('km3net'), f('km3net')]],
  ['antares', [e('antares'), d('antares')]], ['hess', [e('hess'), f('hess-khomas-highland')]], ['H.E.S.S.', [e('hess'), f('hess-khomas-highland')]],
  ['prevessin', [f('cern'), 'site:cern-ehn2-north-area', 'site:cern-prevessin-north-area', 'site:cern-neutrino-platform-ehn1']],
  ['meyrin', ['site:cern-meyrin', ...CERN]], ['frejus', [e('frejus'), f('modane-underground-laboratory'), r('frejus*')]], ['modane', [f('modane-underground-laboratory')]],
  // misspellings
  ['super kamiokonde', SK], ['superkamiokand', SK], ['kamiokanda', [e('kamiokande'), ...SK]], ['icecub', ICECUBE], ['ice qube', ICECUBE],
  ['large hadron colider', LHC], ['hadron collider', [...LHC, a('fermilab-tevatron'), a('hera'), t('collider-physics')]], ['large hardon collider', LHC], ['large haldron collider', LHC],
  ['fermi lab', FNAL], ['fermilabb', FNAL], ['tevetron', [a('fermilab-tevatron')]], ['neutrion', [t('neutrino-physics'), t('neutrino-oscillations'), v('plot/neutrino-mass')]],
  ['nutrino', [t('neutrino-physics'), t('neutrino-oscillations'), v('plot/neutrino-mass')]], ['neutrino oscilations', OSC], ['higs boson', HIGGS], ['higgs bosson', HIGGS],
  ['dark mater', DM], ['darkmatter', DM], ['gran saso', GRANSASSO], ['grand sasso', GRANSASSO], ['cern lab', CERN], ['atlass', ATLAS], ['snolabs', SNOLAB],
  ['axion', [t('axions'), t('axion*'), v('plot/axion-coupling')]], ['telescop', ['experiment:*', 'facility:*', 'detector:*', 'topic:*']], ['colider', [t('collider-physics'), a('lhc'), v('energy-frontier')]],
  // nicknames and acronyms
  ['LHC', LHC], ['Large Hadron Collider', LHC], ['tevatron', [a('fermilab-tevatron')]], ['LEP', [a('lep')]], ['RHIC', [a('rhic'), a('bnl-rhic'), a('brookhaven-rhic')]],
  ['CERN', CERN], ['european particle physics lab', CERN], ['fermilab', FNAL], ['FNAL', FNAL], ['SLAC', [f('slac')]], ['DESY', [f('desy')]], ['KEK', [f('kek')]],
  ['Brookhaven', [f('brookhaven-national-laboratory')]], ['J-PARC', [f('j-parc')]], ['jparc', [f('j-parc')]], ['gran sasso', GRANSASSO], ['LNGS', GRANSASSO],
  ['SURF', [f('sanford-underground-research-facility'), 'site:surf*', f('surf')]], ['sanford lab', [f('sanford-underground-research-facility'), 'site:surf*', f('surf')]], ['homestake', [e('homestake'), d('homestake'), f('sanford-underground-research-facility')]],
  ['the God particle', HIGGS], ['god particle', HIGGS], ['ghost particle', [t('neutrino-physics'), t('neutrino-oscillations')]], ['antimatter', [a('cern-ad'), t('cp-violation'), t('antimatter*'), e('alpha*')]],
  ['big bang machine', LHC], ['particle accelerator', ['accelerator:*', v('energy-frontier'), 'tour:how-a-collider-complex-works']],
  ['particle collider', ['accelerator:*', v('energy-frontier'), t('collider-physics')]], ['particle colider', ['accelerator:*', v('energy-frontier'), t('collider-physics')]],
  ['cerm', CERN], ['anti matter', [a('cern-ad'), t('antimatter*')]], ['dark energy', [t('dark-energy')]], ['wimp', [v('limits/wimp-si'), t('direct-dark-matter-detection')]],
  ['neutrino telescope', [e('km3net'), e('antares'), ...ICECUBE]], ['fcc', [a('fcc-ee')]], ['lhc experiments', [...ATLAS, ...CMS, e('lhcb'), e('alice')]],
  // the words of a question
  ['what is dark matter', DM], ['discovery of the top quark', [r('cdf-top*'), r('d0-top*')]],
  ['biggest detector', BIGGEST], ['largest detector', BIGGEST], ['how big is a detector', BIGGEST], ['biggest collider', [...LHC, v('energy-frontier')]],
  ['highest energy', [v('energy-frontier'), ...LHC]], ['energy frontier', [v('energy-frontier')]], ['dark matter', DM], ['has dark matter been seen', DM],
  ['neutrino mass', NUMASS], ['how heavy is a neutrino', NUMASS], ['neutrino', [t('neutrino-physics'), t('neutrino-oscillations'), v('plot/neutrino-mass')]],
  ['neutrino oscillation', OSC], ['underground lab', UNDERGROUND.concat(SNOLAB)], ['underground laboratory', UNDERGROUND.concat(SNOLAB)], ['why underground', UNDERGROUND],
  ['deepest lab', UNDERGROUND.concat(f('china-jinping*'), f('jinping*'))], ['cosmic rays', [t('cosmic-rays'), t('cosmic-ray*'), ...AUGER, v('underground')]],
  ['Higgs discovery', [r('atlas-higgs-observation-2012'), r('cms-higgs-observation-2012'), r('cms*higgs*')]], ['who found the higgs', HIGGS], ['higgs', HIGGS], ['higgs mass', [v('plot/higgs-mass')]],
  ['muon g-2', G2], ['muon g 2', G2], ['g-2', G2], ['gminus2', G2], ['muon magnet', G2], ['w boson', [v('plot/w-mass'), t('electroweak-physics')]], ['muon to electron photon', [v('plot/muon-to-e-gamma')]], ['top quark', [t('top-physics'), r('cdf-top*'), r('d0-top*')]],
  ['electric dipole moment', [v('plot/electric-dipole-moment'), t('neutron-physics'), t('muon-precision-physics')]],
  ['gravitational waves', [t('gravitational-wave*'), 'result:*gravitational*', r('bicep*')]], ['proton decay', [v('plot/proton-decay'), t('proton-decay'), t('nucleon-decay')]],
  ['double beta decay', [v('plot/double-beta-decay'), t('neutrinoless*'), t('double-beta*')]], ['sterile neutrino', [v('plot/sterile-neutrinos'), t('sterile-neutrinos'), v('results-story/sterile-neutrinos')]],
  ['solar neutrinos', [t('solar-neutrinos'), v('results-story/solar-neutrinos')]], ['supernova', [t('supernova*'), v('results-story/supernova-neutrinos')]], ['quark gluon plasma', [t('heavy-ion*'), v('results-story/heavy-ion-physics-qgp')]],
  ['antineutrinos from reactors', [t('reactor*'), e('juno'), e('daya-bay'), e('kamland')]], ['what stops a muon', [v('fire'), v('underground')]],
  // kinds
  ['telescopes', ['experiment:*', 'facility:*', 'detector:magic', 'detector:veritas']], ['colliders', ['accelerator:*', t('collider-physics'), v('energy-frontier')]],
  ['accelerators', ['accelerator:*', v('energy-frontier'), t('accelerator*'), 'tour:how-a-collider-complex-works']], ['neutrino detector', ['detector:*', 'experiment:*', t('neutrino*')]],
  ['dark matter experiments', [t('dark-matter'), 'experiment:*', v('limits/wimp-si')]], ['underground labs', UNDERGROUND.concat(SNOLAB)],
  // places
  ['Geneva', [...CERN, ...LHC, 'institution:university-of-geneva']], ['South Pole', POLE], ['antarctica', POLE], ['Japan', ['facility:j-parc', f('kek'), f('kamioka-observatory')]],
  ['Italy', ['country:IT']], ['Canada', [...SNOLAB, f('triumf')]], ['China', ['country:CN']], ['France', ['country:FR']],
  ['Switzerland', ['facility:cern', 'facility:psi']], ['Chicago', [...FNAL, 'institution:university-of-chicago']], ['Antarctic ice', POLE], ['Mediterranean', [e('antares'), e('km3net'), f('km3net'), 'site:antares*', 'site:km3net*']],
  ['Lake Baikal', [e('baikal-gvd'), f('baikal*'), d('baikal-gvd'), 'site:baikal*', 'map:baikal*']], ['Argentina', AUGER], ['South Dakota', ['site:surf*', f('sanford-underground-research-facility'), f('surf'), ...DUNE]],
  ['Germany', ['country:DE']], ['Spain', ['country:ES']], ['India', ['country:IN']], ['Russia', ['country:RU']], ['South Korea', ['country:KR']],
  ['United States', ['country:US']], ['USA', ['country:US']], ['UK', ['country:GB']], ['where is cern', CERN],
  // people are not in the search box (ontology A14); institutions are
  ['Aalto University', ['institution:aalto-university']], ['MIT', ['institution:massachusetts-institute-of-technology']], ['Oxford', ['institution:university-of-oxford', 'institution:oxford*']],
  // the new pages
  ['3D', MODELS], ['3d model', MODELS], ['walk into', MODELS], ['walk into a detector', MODELS], ['inside a detector', MODELS],
  ['plots', ['view:plot*', 'view:limits*']], ['physics plots', ['view:plot*', 'view:limits*']], ['graphs', ['view:plot*', 'view:limits*', 'view:energy-frontier']],
  ['ride a beam', [v('ride/lhc'), 'view:ride/*', v('beam-section/*')]], ['fire a particle', [v('fire')]], ['go underground', UNDERGROUND],
  ['compare', [v('compare/')]], ['powers of ten', [v('powers')]], ['things to do', [v('activities')]], ['games', [v('activities'), v('fire')]],
  ['tour', ['tour:*']], ['guided tour', ['tour:*']],
  // ---- a newcomer's own way of asking (audit "search-quality", round 1) ----
  // a question or "the" in front of a name
  ['what is the LHC', LHC], ['the LHC', LHC], ['what is a muon', [t('muon*'), v('plot/muon-g-2'), v('shaft')]], ['what did LEP do', [a('lep')]],
  ['how long is the LHC', LHC], ['how does a particle detector work', [v('design')]], ['is there a detector in Antarctica', POLE],
  ['what is the universe made of', DM], ['how old is the universe', [t('cosmology')]], ['can I see a neutrino', [v('sees/*')]],
  ['what happens when protons collide', [v('energy-frontier/collision')]],
  // the glossary
  ['luminosity', ['term:luminosity']], ['what is luminosity', ['term:luminosity']], ['scintillator', ['term:scintillator']],
  ['photomultiplier', ['term:photomultiplier-tube']], ['PMT', ['term:photomultiplier-tube']], ['calorimeter', ['term:calorimeter']],
  ['time projection chamber', ['term:time-projection-chamber']], ['overburden', ['term:overburden']], ['cherenkov radiation', ['term:cherenkov-light']],
  // a kind of thing in a place
  ['detectors in Japan', [...SK, ...HK, d('belle'), d('belle-ii')]], ['experiments in China', [e('juno'), d('juno'), e('lhaaso')]], ['labs in Italy', [f('lngs'), f('infn-lnf-frascati')]],
  ['England', [f('boulby*')]], ['British labs', [f('boulby*')]], ['telescope Argentina', AUGER], ['Korea', ['country:KR']],
  ['under the sea', [e('km3net'), e('antares'), f('km3net'), f('baikal*')]], ['Africa', [e('h*e*s*s'), f('hess*')]], ['in a mine', ['facility:*']],
  // the parts of the interface
  ['time lapse', [v('page/timelapse')]], ['timelapse', [v('page/timelapse')]], ['poster', [v('page/poster')]], ['classroom', [v('page/projector')]],
  ['for teachers', [v('page/projector')]], ['timeline', [v('page/timeline')]], ['help', [v('page/help')]], ['globe', [v('page/globe')]], ['about', [v('page/about')]],
  // technologies and subjects
  ['liquid argon', [...DUNE, e('icarus'), e('microboone'), d('protodune*'), d('dune*')]], ['liquid xenon', [...LZ, e('xenonnt'), d('xenonnt')]],
  ['water detector', [...SK, ...HK]], ['dark matter detector', [t('dark-matter'), e('xenonnt'), ...LZ]], ['atom smasher', [v('energy-frontier*'), t('collider-physics')]],
  // spelling and slips
  ['center of mass energy', [v('energy-frontier'), 'term:centre-of-mass-energy']], ['neutrino flavour', [r('sno-nc*'), t('neutrino-oscillations'), r('minos*')]],
  ['particle acclerator', ['accelerator:*', v('energy-frontier*'), t('accelerator*')]], ['antartica neutrino', POLE],
  // years
  ['2012', HIGGS], ['1998', [r('sk-atmospheric-oscillation-evidence-1998')]], ['1983', [r('ua1-w*'), r('ua2-w*'), 'tour:w-and-z-at-cern']],
  ['discoveries in the 1970s', [r('gargamelle*'), r('mark*'), r('aubert*'), r('herb*')]],
  // a broad word
  ['Sun', [t('solar-neutrinos')]], ['universe', [t('cosmology')]], ['synchrotron', ['term:synchrotron']], ['muons', [v('plot/muon-g-2')]],
  // the checker's own, in the same patterns
  ['how deep is SNOLAB', SNOLAB], ['can I visit CERN', CERN], ['is the LHC dangerous', LHC], ['where is Fermilab', FNAL], ['what is the Tevatron', [a('fermilab-tevatron')]],
  ['who discovered the top quark', [r('cdf-top*'), r('d0-top*')]], ['what is a calorimeter', ['term:calorimeter']], ['cross section', ['term:cross-section']], ['5 sigma', ['term:significance-sigma']],
  ['neutrino detector', [t('neutrino-physics'), ...SK, ...ICECUBE]], ['neutrino experiments', [t('neutrino-physics'), ...SK, ...ICECUBE]], ['higgs experiments', [t('higgs-physics'), ...ATLAS, ...CMS]],
  ['detectors in Canada', [d('sno'), d('sno-plus'), d('deap-3600')]], ['labs in Germany', [f('desy'), f('gsi-fair')]], ['experiments in Antarctica', ICECUBE], ['detectors under the ice', ICECUBE],
  ['1995', [r('cdf-top*'), r('d0-top*')]], ['1956', [r('cowan-reines*')]], ['discoveries in the 1990s', [r('cdf-top*'), r('sk-atmos*')]], ['centre of mass', [v('energy-frontier'), 'term:centre-of-mass-energy']],
];

const matches = (id, target) => (target.endsWith('*') || target.includes('*')
  ? new RegExp(`^${target.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(id)
  : id === target);

export async function load(dir) {
  const rank = await import(path.join(JS, 'searchrank.js'));
  const { viewSearchEntries } = await import(path.join(JS, 'views', 'registry.js'));
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  // The page completes its records before the search is ready (app.js), and so does this.
  const { mergeDetails } = await import(path.join(JS, 'loader.js'));
  const atlas = mergeDetails(read('atlas.json'), read('details.json'));
  const results = read('results.json');
  const list = (Array.isArray(results) ? results : Object.values(results.results || results)).filter((x) => x && x.id);
  const entries = read('search.json').entries
    .map(([type, id, name, aliases, subtitle]) => ({ type, id, name, aliases: aliases || [], subtitle: subtitle || '' }));
  const words = await import(path.join(JS, 'searchwords.js'));
  const data = words.searchData({
    entries: [...entries, ...viewSearchEntries(atlas)], atlas, results: list, terms: read('glossary.json').terms,
  });
  return rank.createMatcher(data.entries, rank.buildRelatedTopics(atlas, list), data.hints);
}

export async function run(dir) {
  const search = await load(dir);
  const failures = [];
  let first = 0;
  for (const [query, targets] of QUERIES) {
    const found = search(query, 3).map((x) => x.entry);
    const top = found.map((entry) => entry.id);
    const at = found.findIndex((entry) => targets.some((target) => (target.startsWith('country:')
      ? entry.type === 'facility' && entry.subtitle.endsWith(`\u00b7 ${target.slice(8)}`)
      : matches(entry.id, target))));
    if (at === 0) first += 1;
    if (at < 0) failures.push({ query, top });
  }
  // A question about the discovery opens on the papers that announced it, not on an activity.
  const discovery = search('Higgs discovery', 2).map((x) => x.entry.id);
  return { total: QUERIES.length, passed: QUERIES.length - failures.length, first, failures, discovery };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const dir = args.find((x) => !x.startsWith('--')) || path.join(ROOT, 'static', 'atlas', 'generated');
  const out = await run(dir);
  if (args.includes('--json')) console.log(JSON.stringify(out));
  else {
    console.log(`in the first three: ${out.passed}/${out.total}; first: ${out.first}/${out.total}`);
    for (const x of out.failures) console.log(`  FAIL ${JSON.stringify(x.query)} -> ${x.top.join(', ') || '(nothing)'}`);
  }
}
