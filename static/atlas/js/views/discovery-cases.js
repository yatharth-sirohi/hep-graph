// discovery-cases.js — what differs between the three "Watch a discovery grow" pages
// (views/discovery.js): the words, the axis, the steps of the slider and what is left out. The
// numbers come from models/discovery-<key>.json through discovery-model.js. No DOM.

/** The pages of the chooser, in its order. */
export const LINKS = {
  higgs: 'Higgs boson (2012)', z: 'Z boson (1983)', w: 'W boson (1983)', top: 'Top quark (1995)',
  oscillation: 'Neutrino oscillation (1998)',
};

const EACH_1983 = [
  'Counting in one window. The experiments argued from what each event looked like, and from finding no background that could make such events.',
  'Systematic uncertainties: the expected background is treated as exactly known. It is not.',
  'Looking after every new event, as this page does, gives chance more tries at a high number.',
  'The background is drawn flat across the plot. Real backgrounds have shapes.',
  'Real events are not drawn from a formula: each is picked out of an enormous number of collisions and reconstructed from the tracks and energy its particles leave.',
];

export function words(key, data, p) {
  if (key === 'z') {
    return {
      link: LINKS.z, name: 'Z', title: 'the Z boson', unit: 'nb\u207b\u00b9', unitWords: 'inverse nanobarns',
      made: 'electron-pair', axis: 'Electron-pair mass (GeV); shaded: the window', xStep: 10,
      steps: [0, 10, 25, 40, 55, 80, 100, 131, 175, 250, 325, 400], tableAt: [10, 25, 55, 131, 250, 400],
      paperName: 'the 1983 UA2 paper', paperRow: 'UA2', sourceWords: '1983 paper',
      off: 'No Z (background only)',
      intro: (go) => `${go}, or drag \u201cData collected\u201d. A Z that decays to an electron and a positron lands near ${p.mass.toFixed(0)} GeV, `
        + 'and hardly anything else lands there. Count how few events it takes to pass five. Then switch the Z off, or try another run.',
      left: [
        'One decay only: the Z to an electron and a positron. UA1 also saw one pair of muons.',
        `The paper prints no predicted number of Z events for its sample, so the signal is set to what UA2 saw: ${p.observed} events in ${p.lumi} nb\u207b\u00b9. That is our assumption.`,
        `The window, ${p.window[0]}\u2013${p.window[1]} GeV, is our choice, made knowing where the answer is.`,
        `One Gaussian shape about ${p.mass} GeV, ${p.sigma} GeV wide, the spread of the four events UA2 used for the mass.`,
        ...EACH_1983,
      ],
    };
  }
  if (key === 'w') {
    return {
      link: LINKS.w, name: 'W', title: 'the W boson', unit: 'nb\u207b\u00b9', unitWords: 'inverse nanobarns',
      made: 'electron', axis: 'Electron ET (GeV); shaded: the window', xStep: 10,
      steps: [0, 2, 5, 10, 15, 20, 30, 45, 60, 80, 100], tableAt: [2, 5, 10, 20, 50, 100],
      paperName: 'the 1983 UA2 paper', paperRow: 'UA2', sourceWords: '1983 paper',
      off: 'No W (background only)',
      intro: (go) => `${go}, or drag \u201cData collected\u201d. The neutrino from a W escapes unseen, so there is no mass peak to draw. `
        + 'Instead the plot shows the electron\u2019s transverse energy (ET, its energy across the beam), which piles up below half the W\u2019s mass. Then switch the W off, or try another run.',
      left: [
        'One decay only: the W to an electron and a neutrino. The missing energy of the neutrino, which both experiments used, is not drawn.',
        `The signal is the paper\u2019s own expectation, about four events in ${p.lumi} nb\u207b\u00b9, all counted as falling in the window.`,
        `The window, ${p.window[0]}\u2013${p.window[1]} GeV, has the paper\u2019s lower edge for its background estimate; the upper edge is our choice.`,
        'The background is the paper\u2019s two upper limits added up, as if both were the real number: under 0.2 events in the central calorimeter, where it found three events, and under 0.2 (charged hadrons taken for electrons) in the forward detectors, where it found the fourth.',
        `The shape of the signal is a W at rest, smeared by ${Math.round(100 * p.sigma)}% for its motion and the detector. That is our assumption.`,
        ...EACH_1983,
      ],
    };
  }
  const observation = data.stages.find((row) => row.id === 'atlas-all');
  return {
    link: LINKS.higgs, name: 'Higgs', title: 'the Higgs boson', unit: 'fb\u207b\u00b9', unitWords: 'inverse femtobarns',
    made: 'four-lepton', axis: 'Four-lepton mass (GeV); shaded: the window', xStep: 10,
    steps: [0, 1, 2.5, 5, 10.6, 15, 20, 30, 40, 50, 60, 70, 80, 90, 100], tableAt: [1, 5, 10.6, 25, 50, 100],
    paperName: 'the 2012 paper', paperRow: 'ATLAS',
    off: 'No Higgs (background only)',
    intro: (go) => `${go}, or drag \u201cData collected\u201d. At first the bump near ${p.mass.toFixed(0)} GeV looks like any other bump chance makes. `
      + 'Then switch the Higgs off, or try another run.',
    left: [
      'One channel only (two Z bosons decaying to four electrons or muons). The discovery combined several channels, which is how ATLAS and CMS reached five.',
      'Counting in one window. The real analyses fit the shape of the mass distribution, separately for each mix of electrons and muons, so they do better than counting.',
      `The look-elsewhere effect. A bump could turn up at any mass, so a chance bump somewhere is more likely than one at a mass chosen beforehand. ATLAS reports ${observation.sigma.toFixed(1)} \u03c3 at its mass and about ${observation.global_sigma.toFixed(1)} \u03c3 allowing for that, over masses from 110 to 600 GeV.`,
      'The window and the mass here are chosen knowing where the answer is.',
      'Systematic uncertainties: the expected background is treated as exactly known. It is not.',
      'Looking after every new event, as this page does, gives chance more tries at a high number. A real analysis fixes its plan before looking.',
      'The background is drawn flat from 100 to 160 GeV. Real backgrounds have shapes; only the number expected in the window is from the paper.',
      'One Gaussian shape for the signal. Real resolutions differ between electrons and muons, and have tails.',
      'The two collision energies of 2011 and 2012 are mixed into one rate per amount of data.',
      'Real events are not drawn from a formula: each is picked out of an enormous number of collisions and reconstructed from the tracks and energy its particles leave.',
    ],
  };
}
