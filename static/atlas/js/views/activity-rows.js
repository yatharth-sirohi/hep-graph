// activity-rows.js — the things to do, one object per line (views/activities.js draws a card per row).
// This is the one list of activities: registry.js also makes the search box's rows from it (by
// title, by lead as the second line, and by the words in ACTIVITY_WORDS). A new row is
// found by search without any other edit. Imported on the first screen: keep it data only.
export const ACTIVITY_ROWS = [
  { slug: 'fire', title: 'Fire a particle', lead: 'Pick a particle and send it out from the collision point. See how far it gets.', href: '/atlas/view/fire' },
  { slug: 'shaft', title: 'Shaft ride', lead: 'Go down to an underground laboratory and watch the muon rain stop.', href: '/atlas/view/shaft' },
  { slug: 'room', title: 'Two detectors in one room', lead: 'Put two detectors side by side at the same scale.', href: '/atlas/view/room' },
  { slug: 'powers', title: 'Powers of ten', lead: 'Zoom from a person to the detector, the cavern, the LHC ring and the Earth.', href: '/atlas/view/powers' },
  { slug: 'discovery', title: 'Watch a discovery grow', lead: 'Fill a histogram with made-up events until the Higgs bump stands out.', href: '/atlas/view/discovery/higgs' },
  { slug: 'ride', title: 'Ride the beam', lead: 'Follow a proton to a collision, or a neutrino through the Earth.', href: '/atlas/view/ride/lhc' },
  { slug: 'design', title: 'Design a detector', lead: 'Choose layers to catch a particle and see what gets through.', href: '/atlas/view/design' },
  { slug: 'sees', title: 'What the detector sees', lead: 'Watch a made-up particle light up the sensors of a real detector.', href: '/atlas/view/sees/super-kamiokande' },
  { slug: 'agree', title: 'Do these measurements agree?', lead: 'Tick published results, average them and see how far each one sits from the rest.', href: '/atlas/view/agree/w-mass' },
  { slug: 'combine', title: 'Combine the W mass with shared uncertainties', lead: 'Put five W mass results together and see what their shared errors change.', href: '/atlas/view/combine/w-mass' },
];

/** Other words a newcomer might type for an activity, by slug. Optional: a row without any is
 * still found by its title. */
export const ACTIVITY_WORDS = {
  fire: ['particle gun', 'what stops a particle', 'what stops a muon'],
  shaft: ['ride down a mine', 'ride down', 'go underground', 'muon rate underground'],
  room: ['two detectors', 'detectors side by side', 'compare detector sizes in 3D'],
  powers: ['how big is CMS', 'zoom from a person to the Earth', 'scale of the LHC'],
  ride: ['ride a beam', 'proton journey'],
  agree: ['combine measurements', 'weighted average', 'chi-square', 'tension between measurements'],
  combine: ['W boson mass combination', 'correlated uncertainties', 'PDF uncertainty', 'CDF anomaly'],
};
