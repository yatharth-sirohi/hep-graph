// activity-rows.js — the things to do, one object per line (views/activities.js draws a card per row).
// This is the one list of activities: registry.js also makes the search box's rows from it (by
// title, by lead as the second line, and by the words in ACTIVITY_WORDS). A new row is
// found by search without any other edit. Imported on the first screen: keep it data only.
export const ACTIVITY_ROWS = [
  { slug: 'fire', title: 'Fire a particle', lead: 'Pick a particle and send it into a detector. See what the detector records.', href: '/atlas/view/fire' },
  { slug: 'shaft', title: 'Shaft ride', lead: 'Go down to an underground laboratory and watch the muon rain stop.', href: '/atlas/view/shaft' },
  { slug: 'room', title: 'Two detectors in one room', lead: 'Put two detectors side by side at the same scale.', href: '/atlas/view/room' },
  { slug: 'powers', title: 'Powers of ten', lead: 'Zoom from a person to the detector, the cavern, the LHC ring and the Earth.', href: '/atlas/view/powers' },
  { slug: 'discovery', title: 'Watch a discovery grow', lead: 'Fill a histogram with made-up events until a discovery stands out: the Higgs, Z or W boson.', href: '/atlas/view/discovery/higgs' },
  { slug: 'one-second', title: 'One second at the LHC', lead: 'Stretch one second and see how much fits in it, and how little is kept.', href: '/atlas/view/one-second' },
  { slug: 'find-particle', title: 'Find a particle in real collision data', lead: 'Real CMS muon pairs: cut them and watch the J/psi, the upsilon and the Z stand out.', href: '/atlas/view/find-particle' },
  { slug: 'frontier', title: 'Today’s best, and what comes next', lead: 'How much further must the next experiments reach? Give today’s more running and see.', href: '/atlas/view/frontier' },
  { slug: 'muon-wiggle', title: 'The muon g-2 ring', lead: 'Change the field, momentum and decays; see how well the anomaly is measured.', href: '/atlas/view/muon-wiggle' },
  { slug: 'ride', title: 'Ride the beam', lead: 'Follow a proton to a collision, or a neutrino through the Earth.', href: '/atlas/view/ride/lhc' },
  { slug: 'bend', title: 'Bend a track', lead: 'See how a magnet measures momentum in CMS, ATLAS and ALICE.', href: '/atlas/view/bend' },
  { slug: 'decay', title: 'Can this decay happen?', lead: 'Pick a particle and its products. Check the conservation laws, then see how far it flies.', href: '/atlas/view/decay-check' },
  { slug: 'near-far', title: 'Near and far detectors', lead: 'Measure theta-13 on Daya Bay\u2019s numbers, then switch the near detectors off.', href: '/atlas/view/near-far' },
  { slug: 'z-peak', title: 'Count the neutrino families', lead: 'Change the Z peak measured at LEP and see how many kinds of neutrino it allows.', href: '/atlas/view/z-peak' },
  { slug: 'half-life-to-mass', title: 'From a half-life to a neutrino mass', lead: 'Turn a double-beta decay limit into a mass, and see what the nuclear calculation does to it.', href: '/atlas/view/half-life-to-mass' },
  { slug: 'tritium', title: 'Weigh the neutrino', lead: 'See a neutrino mass at the end of the tritium spectrum, and set KATRIN\u2019s limit.', href: '/atlas/view/tritium-endpoint' },
  { slug: 'double-beta-reach', title: 'How big, how clean: double-beta decay', lead: 'Size a search for neutrinoless double-beta decay and see what half-life it reaches.', href: '/atlas/view/double-beta-reach' },
  { slug: 'recoils', title: 'Would a detector have seen it?', lead: 'Set a dark-matter particle and a detector, and count the events against the published limit.', href: '/atlas/view/recoils' },
  { slug: 'design', title: 'Design a detector', lead: 'Choose layers to catch a particle and see what gets through.', href: '/atlas/view/design' },
  { slug: 'supernova', title: 'The 1987 supernova', lead: 'Play back the neutrinos from an exploding star, then give them a mass.', href: '/atlas/view/supernova-1987a' },
  { slug: 'error-budget', title: 'What the plus-or-minus is made of', lead: 'Split published error bars into statistical and systematic parts, and add data.', href: '/atlas/view/error-budget/higgs-mass' },
  { slug: 'set-limit', title: 'Set a proton-lifetime limit', lead: 'Choose how long to watch for proton decay and see the limit that follows.', href: '/atlas/view/set-limit' },
  { slug: 'kit', title: 'Seminar kit', lead: 'Collect plots, pictures and numbers for one talk, with their references.', href: '/atlas/view/kit' },
  { slug: 'baseline', title: 'Place a neutrino detector', lead: 'Change the distance, energy or mass splitting and see why each neutrino experiment sits where it does.', href: '/atlas/view/baseline' },
  { slug: 'sees', title: 'What the detector sees', lead: 'Watch a made-up particle light up the sensors of a real detector.', href: '/atlas/view/sees/super-kamiokande' },
  { slug: 'agree', title: 'Do these measurements agree?', lead: 'Tick published results, average them and see how far each one sits from the rest.', href: '/atlas/view/agree/w-mass' },
];

/** Other words a newcomer might type for an activity, by slug. Optional: a row without any is
 * still found by its title. */
export const ACTIVITY_WORDS = {
  fire: ['particle gun', 'what stops a particle', 'what stops a muon'],
  shaft: ['ride down a mine', 'ride down', 'go underground', 'muon rate underground'],
  room: ['two detectors', 'detectors side by side', 'compare detector sizes in 3D'],
  decay: ['decay checker', 'conservation laws', 'particle lifetime', 'decay length', 'how far does a particle fly'],
  powers: ['how big is CMS', 'zoom from a person to the Earth', 'scale of the LHC'],
  ride: ['ride a beam', 'proton journey'],
  bend: ['how a magnet measures momentum', 'sagitta', 'momentum resolution'],
  supernova: ['SN 1987A', 'supernova neutrinos'],
  'one-second': ['bunch crossings', 'trigger rate', 'pile-up'],
  'set-limit': ['proton decay limit', 'no events seen', '90% confidence level', 'set your own limit'],
  agree: ['combine measurements', 'weighted average', 'chi-square', 'tension between measurements'],
  frontier: ['next generation', 'projected sensitivity', 'future experiments'],
  kit: ['my talk', 'slides for a talk', 'BibTeX for a talk'],
  baseline: ['neutrino baselines', 'why is JUNO 53 km away', 'neutrino oscillation distance'],
  design: ['how a particle detector works', 'particle detector'],
  sees: ['see a neutrino'],
  'near-far': ['theta13', 'reactor antineutrino oscillation', 'Daya Bay near and far detectors'],
  'z-peak': ['number of neutrino generations', 'Z boson invisible width', 'LEP line shape'],
  'half-life-to-mass': ['neutrinoless double beta decay', 'effective Majorana mass', 'nuclear matrix element'],
  tritium: ['neutrino mass', 'tritium beta decay endpoint', 'KATRIN limit'],
  'double-beta-reach': ['neutrinoless double-beta decay', 'half-life sensitivity', 'exposure and background'],
  recoils: ['dark matter limit', 'WIMP recoil spectrum', 'exclusion curve'],
};
