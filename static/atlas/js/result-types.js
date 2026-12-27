// result-types.js — what each kind of result is, for a reader new to the field, and the
// bands the Results list opens in (landmarks first). Shared by the result panel (panels.js)
// and the Results list (modes.js).

/** A result type's meaning, in a sentence: shown on hover and focus wherever it is named. */
export const RESULT_TYPE_HELP = {
  discovery: 'Discovery: something new, established beyond reasonable doubt (in particle physics, usually at 5 standard deviations)',
  first_detection: 'First detection: the first time this was seen at all',
  observation: 'Observation: a signal seen clearly enough to claim it (usually 5 standard deviations)',
  evidence: 'Evidence: a signal that is strong but not yet conclusive (usually 3 standard deviations)',
  anomaly: 'Anomaly: a result that does not fit the expected picture, not yet explained or confirmed',
  measurement: 'Measurement: a quantity determined with a stated uncertainty',
  precision_measurement: 'Precision measurement: a quantity pinned down very precisely, often to test a theory',
  limit: 'Limit: a search that found no signal, and so sets a bound on how large the effect can be',
  technology_milestone: 'Technology milestone: a detector or accelerator achievement, not a physics result',
};

/**
 * The landmarks: the results a newcomer should meet first, picked by hand and in this order.
 *
 * A result's type cannot choose them. The papers that found the Higgs boson and the top
 * quark claim an "observation", which ranks below any "first detection", so an order made
 * from types and dates alone opened the list with a telescope's first look at the Crab Nebula.
 *
 * The list is an editorial choice, not a claim about the results, and it changes nothing in
 * the records. To add one, put its id where it should appear (tests/test_atlas_landmarks.py
 * checks that every id exists).
 */
export const LANDMARK_IDS = [
  // The last pieces of the Standard Model, and the ones most readers have heard of.
  'result:atlas-higgs-observation-2012',
  'result:cms-higgs-boson-observation-2012',
  'result:cdf-top-quark-observation-1995',
  'result:d0-top-quark-observation-1995',
  // Neutrinos change flavour, so they have mass.
  'result:sk-atmospheric-oscillation-evidence-1998',
  'result:sno-nc-evidence-2002',
  // The carriers of the weak and strong forces.
  'result:ua1-w-boson-observation-1983',
  'result:ua2-w-boson-observation-1983',
  'result:ua1-z-boson-observation-1983',
  'result:mark-j-three-jet-discovery-1979',
  'result:gargamelle-neutral-currents-1973',
  // Quarks.
  'result:aubert-ting-j-particle-observation-1974',
  'result:mark-i-psi-discovery-1974',
  'result:herb-e288-upsilon-observation-1977',
  'result:slac-mit-bjorken-scaling-observation-1969',
  'result:barnes-omega-minus-observation-1964',
  // Leptons, and how many families there are.
  'result:cowan-reines-neutrino-detection-1956',
  'result:ags-two-neutrinos-observation-1962',
  'result:mark-i-anomalous-lepton-evidence-1975',
  'result:donut-tau-neutrino-observation-2001',
  'result:lep-three-neutrino-species-1989',
  // Broken symmetries, and antimatter.
  'result:garwin-lederman-weinrich-parity-observation-1957',
  'result:christenson-cronin-fitch-turlay-k2-2pi-evidence-1964',
  'result:ktev-direct-cp-violation-1999',
  'result:babar-b0-cp-violation-2001',
  'result:belle-cp-violation-observation-2001',
  'result:chamberlain-segre-antiproton-observation-1955',
  // Neutrinos from the Sun, a supernova, reactors and beyond the Galaxy.
  'result:homestake-flux-measurement-1998',
  'result:kamiokande-sn1987a-1987',
  'result:imb-sn1987a-neutrino-burst-observation-1987',
  'result:daya-bay-observation-2012',
  'result:icecube-evidence-extraterrestrial-neutrinos-2013',
  'result:coherent-observation-2017',
  // The sky.
  'result:whipple-crab-observation-1989',
  'result:dasi-first-cmb-polarization-detection-2002',
];
const LANDMARK_RANK = new Map(LANDMARK_IDS.map((id, index) => [id, index]));

/** The Results list's "Landmarks first" order: the hand-picked landmarks, then the rest by
 * type, newest first within each band. */
export const RESULT_BANDS = [
  { label: 'Landmarks', landmarks: true },
  { label: 'Discoveries and first detections', types: ['discovery', 'first_detection'] },
  { label: 'Observations, evidence and anomalies', types: ['observation', 'evidence', 'anomaly'] },
  { label: 'Measurements, limits and milestones' },
];

export function resultBand(result) {
  if (LANDMARK_RANK.has(result.id)) return 0;
  const index = RESULT_BANDS.findIndex((band) => band.types && band.types.includes(result.result_type));
  return index === -1 ? RESULT_BANDS.length - 1 : index;
}

/** By band, and within the landmarks by the order picked above; 0 leaves the date to decide. */
export function compareLandmarksFirst(a, b) {
  const band = resultBand(a) - resultBand(b);
  if (band) return band;
  return LANDMARK_RANK.has(a.id) ? LANDMARK_RANK.get(a.id) - LANDMARK_RANK.get(b.id) : 0;
}
