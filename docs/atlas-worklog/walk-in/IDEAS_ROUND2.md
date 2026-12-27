> Copied on 26 December 2026 from the build's working notes (audit/IDEAS_ROUND2.md), written between 24 and 26 December 2026.
> The first ideas pass of the worklog and backlog (30 ideas; the file name counts it as round 2). Ten were written for a physics student, ten for a curious newcomer and ten for a school teacher, before the owner's audience correction of 25 December. The audience is physics undergraduates and graduate students. Which ideas were built is in the [worklog](../2026-12-walk-in.md), section 6, and in the close-out section of the [backlog](../BACKLOG.md).

# ideas student: A physics student: an undergraduate or beginning graduate student choosing a field, preparing a seminar talk or a summer-school project

## S1. Where a limit comes from: set the proton-lifetime limit yourself (size M)
**Gain:** The student sets the detector mass, running time, efficiency, expected background and events seen, and watches a lifetime limit form beside the published Super-Kamiokande points. They learn what '90% confidence, no events seen' means, and why ten times the exposure gains a factor of ten without background but only about three with it.

**Lives at:** /atlas/view/limit-lab/proton-decay, linked from the proton-decay plot; a second preset, /atlas/view/limit-lab/double-beta, follows once the first is checked.

**Data:** Held: the measurements behind plot proton-decay (Super-Kamiokande 1998, 2009, 2016 and 2020 for the positron channel) and plot double-beta-decay, the Super-Kamiokande and Hyper-Kamiokande records and models, and the 450 kiloton-year exposure in topic:nucleon-decay. To research: efficiency, expected background and candidate count per run period from the same Super-Kamiokande papers on arXiv, and a published statistics reference for the counting-limit formula (a Feldman-Cousins or Particle Data Group statistics text).

**Illustrative:** The student's own limit is made up and is drawn dashed and labelled 'your made-up experiment'. The page says it uses one counting bin with no systematic uncertainty, and shows how far this simple sum lands from the published limit instead of hiding the difference.

**Depends on:** The chart toolkit and the existing proton-decay measurements. The research and the calculator can start in parallel.

**Tested by:** A Node test of the pure limit function against tabulated reference values. A check that the published preset lands within a stated tolerance of the paper, with the difference printed. Keyboard, table, phone and reduced-motion checks.

## S2. What is still open: today's best against what the next experiments aim for (size L)
**Gain:** For one question, the student sees today's best result, the goal each planned or running experiment has published, the status of each, and the factor between them. They can tell which experiments compete for the same answer and which questions will be live during a doctorate.

**Lives at:** /atlas/view/open/<topic>, starting with double-beta decay, muon-to-electron conversion, neutrino oscillation and direct dark matter; linked from each topic, plot and 'Results as a story' lane.

**Data:** Held: experiment statuses and dates (amore-ii, cupid, legend, nexo and pandax-iii for double beta; comet, deeme, mu2e and mu3e for muon conversion; dune, hyper-kamiokande and km3net for oscillation), today's best values in the plots, and topic questions. Only about eleven experiments hold a key number labelled as a sensitivity (among them mu2e, comet, mu3e, meg-ii and project-8). To research: the other goals, each with its confidence level and assumed running time, from design reports and sensitivity papers on arXiv.

**Illustrative:** Nothing is invented, but goals are not results. They are drawn hollow, labelled 'goal stated in <year>, not a measurement', with the assumed exposure beside each. Goals quoted on different definitions are listed and not placed on one scale.

**Depends on:** A small 'projection' kind in the measurement format, kept off the ordinary plots by default. After that, one independent research package per topic.

**Tested by:** A validator rule that every goal has a quote, a year and a confidence level or 'not stated'. A test that a goal can never be drawn as a data mark or counted as today's best. A second agent re-reads a random sample of goals against the papers.

## S3. One question, several kinds of detector: how the methods differ and why (size L)
**Gain:** The student sees the rival techniques for one question side by side, for example germanium crystals, a xenon chamber, loaded scintillator, cold crystals and tracking foils for double-beta decay. For each they read what signal is collected, what background it fights, what it gives up, and how far it has got.

**Lives at:** /atlas/view/methods/<topic>, first for neutrinoless double-beta decay and direct dark matter; each column opens its walk-in model, and a button opens the same experiments in Compare.

**Data:** Held: models gerda, legend-200, exo-200, nexo, kamland, cuore, nemo-3-detector and supernemo-demonstrator-detector; models lz, xenonnt, darkside-50, pico-60, supercdms and damic; detector fields for technology class, target medium, isotope mass and exposure; double-beta-decay points by isotope. To research: energy resolution, background rate and signal channel for each detector, from its performance or results paper, plus one review article per topic for the trade-offs.

**Illustrative:** The small drawing of the signal path (light, charge, heat, bubbles or tracks) is a simplified sketch, not to scale, and says so beneath it. The detector outlines beside it remain the sourced models at their true scale.

**Depends on:** The existing models, flat drawings and Compare rows. The page shell comes first; each topic is then one independent package.

**Tested by:** Every cell has a source marker or reads 'not recorded', checked by script. A unit test covers shared units for resolution. A physicist-style review compares each stated trade-off with its quoted review sentence. The page is checked without 3D.

## S4. Do these measurements agree? Combine them and see (size M)
**Gain:** The student ticks measurements on a plot and sees their simple weighted average, how far each one sits from it in standard deviations, and whether the set agrees. On the W mass they can take the CDF 2022 value in and out and see what 'tension' means and why a single number should not be trusted blindly.

**Lives at:** A 'Combine' tool on existing plots, opened first on /atlas/view/plot/w-mass, then higgs-mass, muon-g-2 and the neutrino-mixing panels; the selection is kept in the address so it can be shared.

**Data:** Held: 32 W-mass, 18 Higgs-mass, 13 muon g-2 and 92 neutrino-mixing data records with quoted uncertainties, their published averages where present, and the fields superseded_by and includes_data_of that mark overlapping data. To research: only a citable reference for the weighted-average, chi-square and scale-factor rules, such as the Particle Data Group's introduction.

**Illustrative:** The student's average is labelled 'simple average made on this page, not a published result'. The page says it treats measurements as independent and errors as symmetric, lists shared systematic errors as the reason experts get a different answer, and shows the published average beside it. Overlapping data sets are refused with an explanation.

**Depends on:** plot-model.js and the measurement bundles only.

**Tested by:** Node tests with hand-worked averages, asymmetric errors and one-point selections. A test that superseded or overlapping records cannot be combined. A test that the plot's own marks and CSV file are unchanged by the tool.

## S5. Find a particle in real collision data (size M)
**Gain:** The student takes real pairs of muons, computes the mass of each pair, and watches known particles such as the J/psi, the upsilon and the Z stand out as peaks. They can move cuts, zoom in on a peak, read its position and width, compare it with the sourced mass and download the exact events used for a summer-school project.

**Lives at:** /atlas/view/discovery/dimuon, beside the existing made-up Higgs version and labelled 'real data'.

**Data:** Not held: an openly licensed dimuon event table from the CERN Open Data portal, with its record page, licence and selection notes, and sourced particle masses. A person may have to download the file if the portal refuses automated reading. Held: the CMS record and model, and results herb-e288-upsilon-observation-1977 and ua1-z-boson-observation-1983 for the history.

**Illustrative:** The events are real. The page says they are a selected teaching sample, not enough for a measurement, and that no efficiency or background correction is made. Any fitted curve is labelled as this page's own simple fit.

**Depends on:** A first short check that the file can be fetched and its licence allows reuse. Then the histogram code of 'Watch a discovery grow'. The data loads only when the page is opened.

**Tested by:** The invariant-mass function is checked against worked four-vectors and against the mass column of the published table if it has one. A checksum and the event count are compared with the source record. Peaks must fall within a stated window of the sourced masses. Load size is checked on the phone version.

## S6. Seminar kit: collect figures, numbers and references for one talk (size M)
**Gain:** The student adds plots, detector pictures, comparison tables and results to one tray while exploring, then downloads them together with a caption for each picture, the numbers as CSV and one BibTeX file. Today each plot, table and picture must be exported alone, and the references joined by hand.

**Lives at:** An 'Add to my talk' button beside the existing save and cite buttons, and /atlas/view/kit for the tray; ready-made kits at /atlas/view/kit/<topic> for topics that have a plot.

**Data:** All held: the plot CSV and BibTeX exports, the Compare CSV, the picture and poster export, the Cite section for results and documents, and the source records. Ready-made kits only list existing addresses, for example a neutrino-mass kit with plot neutrino-mass, model katrin and the KATRIN results. Reuse terms for map tiles and any third-party image must be stated from their existing licence records.

**Illustrative:** Nothing new is illustrated. A picture of an activity with made-up events carries its 'made-up events' line inside the image and in its caption, so the warning survives when the slide is copied.

**Depends on:** The existing export and research modules. The tray lives in the browser and in a shareable address, with no account.

**Tested by:** Build a kit with one item of each kind, open the archive and check every file, caption and link. Check that duplicate references merge and the BibTeX file parses. Check that illustrative warnings are present in the captions, and that the tray works by keyboard and after a reload.

## S7. A detector family through time: what growing bigger bought (size M)
**Gain:** The student steps along one line of detectors, such as XENON10, XENON100, XENON1T and XENONnT, drawn at one scale, while a chart below marks the limit each one reached. They can separate how much came from a larger target, how much from longer running, and how much from a cleaner detector.

**Lives at:** /atlas/view/family/<name>: xenon first, then germanium double-beta (GERDA to LEGEND), PandaX, CDMS, and Super-Kamiokande to Hyper-Kamiokande.

**Data:** Held: models xenon10, xenon100, xenon1t and xenonnt; pandax-i, pandax-ii, pandax-4t and pandax-xt; cdms-i, cdms-ii and supercdms; gerda and legend-200; super-kamiokande and hyper-kamiokande; many target masses and exposures; double-beta and proton-decay points. To research: the older dark-matter limit minima, since the Atlas's WIMP limits cover only LZ, XENONnT and PandaX-4T from 2021 on; a quoted background rate per generation; and the sentence that states each succession, because the experiments' lineage fields are empty in the records sampled.

**Illustrative:** The detectors keep their sourced sizes. Missing stages are listed, not guessed. A dashed 'if only the exposure had changed' line is labelled as a simple estimate with its formula and no background.

**Depends on:** The two-detectors-in-one-room layout extended to a row, and the chart toolkit. After the first family, each further family is one small package.

**Tested by:** Layout tests that all members share one scale and never overlap. A test that each limit names its reference mass, so unlike limits are not joined. A quote check on every new limit. The page is checked with flat drawings only.

## S8. What the plus-or-minus is made of (size S)
**Gain:** On a precision plot the student can split each error bar into its statistical and systematic parts and see year by year which one was larger. They learn when more data would help and when a better detector or theory is needed, which is the first question a referee or a seminar audience asks.

**Lives at:** An 'Error bars apart' switch on /atlas/view/plot/higgs-mass, /atlas/view/plot/w-mass and /atlas/view/plot/neutrino-mixing (the theta-13 panel), with a short 'How to read this number' example taken from one real result.

**Data:** Partly held with both parts recorded: 19 Higgs-mass points, 17 W-mass points across two panels and 12 theta-13 points; about 90 neutrino-mixing points record a total only. To research: the split for the remaining points, from the same papers already cited, and the largest named systematic source for about ten headline results.

**Illustrative:** Nothing is illustrated. Where a paper prints only a total, the bar stays whole and says 'the paper read gives no split'. If a total is computed from the parts, the page states that they were added in quadrature.

**Depends on:** plot-model.js and plot-draw.js. The extra research can follow in separate batches, one per plot.

**Tested by:** A unit test that parts and total are never both counted and that asymmetric errors stay asymmetric. A check that the table and CSV show the same split as the picture. A contrast and pattern check, so that colour is not the only cue.

## S9. Why each neutrino experiment sits where it does (size M)
**Gain:** The student sees reactor, accelerator and short-baseline experiments on one chart of distance against neutrino energy, with the bands where each oscillation is strongest. They can see at a glance why JUNO is about 52.5 km from its reactors, why Daya Bay's far hall is at 1,648 m, and which experiments test the same thing.

**Lives at:** /atlas/view/baselines, linked from the neutrino-mixing plot, each beam section and the experiment pages; choosing a beam experiment opens its existing two-flavour calculator.

**Data:** Held: sourced baselines for about twenty experiments, including daya-bay, reno, double-chooz, juno, t2k, nova, dune, hyper-kamiokande, minos, opera, microboone, sbnd, stereo and prospect; mass splittings in plot neutrino-mixing; the oscillation calculator. To research: the energy range or peak for each experiment that lacks one, from its design or flux paper.

**Illustrative:** The bands are computed from the two-flavour formula in vacuum with a named published mass splitting. The page says it ignores the third flavour and matter in the Earth, and that a horizontal bar is an energy range, not the full spectrum.

**Depends on:** oscillation-model.js and the chart toolkit. The energy research is one small independent package.

**Tested by:** Node tests that the band positions match the existing oscillation function. A check that every plotted experiment has both a sourced distance and a sourced energy and that the rest are listed with the reason. Keyboard, table and phone checks.

## S10. Bend a track: how a magnet measures momentum (size M)
**Gain:** The student sends the same charged particle through the trackers of CMS, ATLAS and ALICE and sees how far its path bows away from a straight line in each. By changing momentum, field and tracker radius they find why a very fast particle is hard to measure and why ALICE could choose a much weaker field than CMS.

**Lives at:** /atlas/view/track/<detector>,<detector>, starting with cms,alice; linked from 'Fire a particle', 'Design a detector' and the three models.

**Data:** Held: sourced fields in models cms (3.8 T), atlas (2 T) and alice (0.5 T), and sourced inner and outer radii of the CMS silicon tracker. To check in the models or research: matching radii for ATLAS and ALICE, single-point position resolution for each, and one published momentum-resolution value per detector from its performance paper, for comparison; also a citable source for the bending and resolution formulas.

**Illustrative:** The particle is made up. The page says the field is taken as uniform and that scattering and energy loss are ignored, and it prints the published resolution beside the simple estimate. If the sideways bow is enlarged to be visible, the enlargement factor is written on the drawing.

**Depends on:** The path rules in particle-model.js and the flat drawing. It needs no full set of detector layers, so ALICE can be used although 'Fire a particle' does not cover it.

**Tested by:** Node tests of radius and bow against hand-worked values, the zero-field limit and charge sign. A test that every field and radius comes from the built model and is not typed in the page. A text description and number table replace the drawing for readers who cannot see it, and nothing moves under reduced motion.

# ideas newcomer: A curious newcomer: an adult or teenager who knows no particle physics, arrives on a phone from a link or a search, has ten minutes, and wants to see something amazing, understand one thing and send it to a friend

## N1. Start here: catch a ghost in ten minutes (size M)
**Gain:** Someone who has never heard the word neutrino follows one story in six screens: a particle that passes through almost everything, where it comes from, why you must go underground to catch it, the giant tank, the flash of light, and what was learned. They leave able to say in one sentence what a neutrino is and how one is caught; today the first card offers four doors ('Where to first?') and no path that assumes nothing.

**Lives at:** /atlas/tour/start-here, played by the existing tour player, and a fifth, widest tile at the top of the first-visit card ('New to all this? Start here, 10 minutes'). Each step has one picture, at most 40 words, one thing to touch, and no word that has not been shown first. The last step offers three ways on and a 'send this' button.

**Data:** Mostly held: the ride along LBNF, the shaft ride, the Super-Kamiokande model and its 'what the detector sees' page, the Super-Kamiokande 1998 and SNO results, the oscillation lab, and glossary entries for neutrino, muon, cosmic ray and Cherenkov light. To research: one plain statement of how many solar neutrinos cross a person or a square centimetre each second, and one of how rarely they interact (a laboratory or energy-department explainer, or the Particle Data Group review).

**Illustrative:** The particle's path and the flash in the tank are made up. The existing on-screen badge ('A made-up event, not data') stays, and the step says in words what was simplified.

**Depends on:** Nothing that is unbuilt: tour steps can already open an activity. It is better once the Super-Kamiokande shaft ride (being built) can replace the SNOLAB one.

**Tested by:** Tour validator and the tour browser suite at phone width, by keyboard and with reduced motion. A new check that every glossary word is explained at or before the step that first uses it, and a word limit per step. A reading by an agent told to know no physics, who must answer 'what is a neutrino?' from the tour alone.

## N2. What is passing through you right now (size M)
**Gain:** The visitor sees an outline of a person with muons and solar neutrinos streaming through it, and a counter that starts when the page opens: 'since you arrived, about this many went through you'. They can then take the person into a deep laboratory and see one stream almost stop while the other does not change, which is the whole reason such laboratories exist.

**Lives at:** /atlas/view/through-you, a new row in the things to do. The shaft ride today counts muons through a hand only, and shows no neutrinos and no running total.

**Data:** Held: the sea-level muon rate (Particle Data Group, in data/atlas/models/shaft-ride.json) and measured rates at the underground sites the shaft ride uses. To research: the solar neutrino flux at the Earth (a Borexino paper or a solar-model paper on arXiv) and a sourced body cross-section or a stated nominal area (a public-health or radiation-protection document). Optional: natural radioactivity inside the body, from a radiation-protection agency.

**Illustrative:** The dots are drawn, not detected, and only one in a stated large number of neutrinos is shown. The screen says: 'An average worked out from measured rates; the dots are placed at random; the body is taken as a flat area of so many square metres.' The formula is in Inputs and method.

**Depends on:** Reuses shaft-model.js (rate interpolation, hand area, sentences). Can be built independently of every other idea here.

**Tested by:** Unit tests of the count from rate, area and time against hand-worked values, including zero time and the deepest site. A browser check with reduced motion (numbers only, updated politely for screen readers), by keyboard, at phone width, and that the counter pauses when the tab is hidden.

## N3. The day an exploding star reached Earth (size M)
**Gain:** The visitor plays back the burst of 23 February 1987 at true speed: 11 flashes in Kamiokande II over about 13 seconds and 8 in IMB over 6 seconds, from a star that exploded in another galaxy. They learn that a few tanks of water, built to look for something else, caught it hours before its light was seen.

**Lives at:** /atlas/view/supernova-1987a, linked from both result records, the supernova-neutrino topic and the things to do. The globe shows the two detectors and the direction; two strips below fill with dots, with optional sound or phone vibration, both off by default.

**Data:** Held: results kamiokande-sn1987a-1987 and imb-sn1987a-neutrino-burst-observation-1987 with sourced counts, durations and energy ranges; experiments kamiokande, imb and the Baksan telescope. To research: the time and energy of each event (tables in the two 1987 Physical Review Letters papers, or arXiv re-analyses that reprint them), the star's distance (a space-agency page) and the time the light was first seen.

**Illustrative:** Times and energies are the published ones; where in the tank each flash is drawn is made up. Kamiokande's clock was only good to about a minute, so the two strips are lined up at their first event, and the screen says so.

**Depends on:** The event tables being readable. If they are not, the page shows counts and durations only and does not invent times. Reuses the results data and the chart toolkit; no 3D is needed.

**Tested by:** Validator quotes for every event row. A unit test that the counts and spans match the two result records (11 in about 13 s, 8 in 6 s). A browser test of play, pause and step by keyboard, a table as the text alternative, and no sound without a tap.

## N4. Every link you send shows its own picture (size M)
**Gain:** A person who sends the Super-Kamiokande page or the shaft ride to a friend sends that detector's picture and one astonishing sentence, so the friend knows what they are opening. Today every page of the Atlas sends the same single picture (static/atlas/share.jpg), whatever the page.

**Lives at:** The page head made by hepgraph/atlas/pages.py, for models, activities, plots, tours and the main records. Also one 'Send this' button on each of those pages that opens the phone's own share sheet and falls back to the existing Copy share link.

**Data:** All held: model pictures, plots, plain summaries and headline sizes. The sentence is taken from the sourced summary and never newly written, so no new fact enters.

**Illustrative:** The pictures are of the existing models, so each carries the model's own caption in small type ('drawn from published sizes'). Pages of made-up events print 'made-up event' inside the picture itself, because it travels without the page.

**Depends on:** A build step that draws the pictures once with the existing offscreen drawing scripts, with a size limit for each file. Needs one check of the hosting's file limits.

**Tested by:** A Python test over every shareable page: its picture exists, is 1200 by 630, is under the size limit and has its own alternative text, and no two flagship pages share one. A browser test of the button with and without phone sharing available.

## N5. Stand it next to something you know (size M)
**Gain:** The visitor picks a detector and a familiar thing (a person, a bus, a house, a jumbo jet, the Statue of Liberty) and sees both at one scale, then switches the ruler to weight, depth or cold. They get answers they can repeat, such as how many aeroplanes balance CMS, or how much colder a dark-matter detector is than outer space; today sizes can be compared only with other detectors or a person.

**Lives at:** /atlas/view/next-to/<detector>, for example /atlas/view/next-to/super-kamiokande, with four tabs: size, weight, depth, cold. Reached from a button on each model page beside 'Two detectors in one room'.

**Data:** Held: sizes in the models, 63 detector records with a total mass (CMS 12,500 t, ATLAS 7,000 t, Super-Kamiokande 50 kt), depths of underground sites, temperatures of ten detectors (COSINUS 9.3 mK, CRESST about 15 mK, ADMX 90 mK) and the LHC magnets at 1.9 K. To research: about twelve everyday objects, each from its owner or maker (the park service that runs the statue, an aircraft maker's data sheet, a transport operator, a space agency for the temperature of space).

**Illustrative:** Everyday objects are plain outlines drawn to their sourced height and length only. The screen says: 'Outline to size; its shape is simplified.' Masses that count only the liquid say so.

**Depends on:** The room view's layout code and the compare units code. The four rulers can be built one after another, with size first. A detector without a sourced value for a ruler shows that tab as unavailable with the reason.

**Tested by:** Data tests that every object has a quote and a source. Unit tests of the ratios and their rounding ('about 3 times'). Browser checks of the flat drawing without 3D, phone width, keyboard and the sentence for screen readers.

## N6. Which particle was it? A game with ten flashes (size S)
**Gain:** The visitor is shown a ring of light in Super-Kamiokande, chooses 'muon' or 'electron', and sees why: sharp edge or fuzzy edge. After ten rounds they can do by eye, in simple cases, a job that physicists do for real, and they have a score to send to a friend with the same ten flashes.

**Lives at:** /atlas/view/sees/super-kamiokande?play=1, as a 'Play' button on the existing page, with a second level at /atlas/view/sees/icecube (long track or round burst). The seed is in the address, so a friend plays the identical ten.

**Data:** All held: the event generator with seeds, and the sourced claims on fuzzy electron rings and sharp muon rings in sees-model.js. One figure to research: how often Super-Kamiokande itself mistakes one for the other (a collaboration paper on arXiv), for the closing line.

**Illustrative:** Every flash is made up. The existing badge stays on screen throughout, and the result says: 'Real events are messier; these are drawn to show the difference.'

**Depends on:** Only the existing page. The backlog lists this quiz as optional and not built (item 4.1).

**Tested by:** Unit tests that a seed always gives the same ten rounds, a fair mix, and one right answer each. A browser test by keyboard and at phone width. The text alternative describes the edge of the ring ('sharp' or 'blurred') without naming the particle before the answer.

## N7. One second at the LHC (size M)
**Gain:** The visitor stretches a single second with a slider and sees what fits in it: a proton goes round the 27 km ring about 11,000 times, bunches meet tens of millions of times, and only a small number of collisions are kept. They understand both the speed and the main trick of the experiment, which is throwing nearly everything away.

**Lives at:** /atlas/view/one-second, a new row in the things to do, linked from the LHC, ATLAS and CMS records and from the end of the LHC ride. Three linked stops: once round, one crossing, one kept event.

**Data:** Held: the LHC's 26,659 m circumference and beam energy, the proton mass (NIST) and the ring drawn on the map; laps per second follow from these. To research: the time between bunch crossings, collisions per crossing, and the rates before and after the ATLAS and CMS triggers (CERN fact pages and the collaborations' trigger papers on arXiv).

**Illustrative:** Time is slowed by a stated factor that is always on screen ('one second here is so many real nanoseconds'). The dots stand for bunches, not single protons, and the page says how many protons a bunch holds only if that number is sourced.

**Depends on:** Reuses ride-model.js and the ring geometry. Independent of the other ideas.

**Tested by:** A unit test of laps per second from the circumference and the speed at the stated energy, and of the slow-down factor at each stop. Quotes for every rate. With reduced motion the page is three still pictures with the same numbers and a table.

## N8. Meet the particles, and the machines that met them (size M)
**Gain:** The visitor taps a family portrait of the known particles and gets, for each, one plain sentence (what it is, where you find it, whether it is in you) and the machine that found it, ready to walk into. Words such as muon, quark and boson become faces they recognise; today a word opens only a definition, and nothing shows the whole family at once.

**Lives at:** /atlas/view/particles, with one address for each particle such as /atlas/view/particles/muon. Every glossary pop-up for a particle gets a 'Meet the family' link.

**Data:** Held: glossary entries for muon, neutrino, photon, quark, W boson and Higgs boson; results for the W, the top quark (CDF and D0), the tau neutrino (DONUT) and the Higgs; models of UA1, CDF, D0, DONUT, ATLAS and CMS. To research: a sentence and mass for each remaining particle (the Particle Data Group's public pages and listings) and the older discoveries such as the electron (the original papers or laboratory history pages).

**Illustrative:** The portraits are symbols, and the page says: 'Nobody knows a shape for these; colours and faces are ours.' Circle areas can show mass on a separate switch, with its scale printed, because the range is too large for one plain picture.

**Depends on:** Nothing unbuilt. A discovery with no record in the Atlas shows its source and no link, and is not left out.

**Tested by:** A data test that each particle has a sourced sentence and either a linked record or a stated reason for none. A check that all links open. Grid navigation by arrow keys, each tile read out as name, family and sentence, one column on a phone.

## N9. What is near me? (size M)
**Gain:** The visitor types a town or taps the globe and is told the nearest places where particles are studied, how far away they are, and what is inside each, with the nearest detector they can walk into. Many will find that something astonishing happens within a day's travel of home, and that is what people send to a friend from the same town.

**Lives at:** /atlas/view/near-me, with the chosen place in the address rounded to a whole degree, and a button on the globe. A second line gives the deepest laboratory and the longest neutrino beam on the same continent.

**Data:** Held: sourced places and coordinates for the Atlas's sites and laboratories, status (running or closed), links to models, and the great-circle code. To research: a list of a few thousand towns with coordinates under an open licence (GeoNames or a national mapping agency), and, for a dozen laboratories, whether the public may visit (each laboratory's own visit page, with the date read).

**Illustrative:** Nothing is made up. Distances are straight over the Earth's surface and say so, and sites the Atlas holds only as 'Approximate location' keep that label.

**Depends on:** The town list being small enough to load only when this page opens. The place search now being built may give part of it. The device's own location is asked for only after a tap, is used on the phone and is never sent.

**Tested by:** Unit tests of the nearest sites for ten known towns, and at the date line and the poles. A network test that no request carries the location. Keyboard entry, and a plain list as the text alternative to the map.

## N10. Ten questions everyone asks, each answered by a picture (size M)
**Gain:** The visitor finds the questions people really type ('Could the LHC make a black hole?', 'Why does it have to be so big?', 'Why is it a mile underground?', 'What use is any of this?', 'What have they not found?') and gets a three-sentence sourced answer beside a picture they can move. Today the first card's questions are about neutrino beams and similar topics, and typing 'black hole' led to a university.

**Lives at:** /atlas/view/questions, and one address each such as /atlas/view/questions/black-hole, so that a web search can land on the answer. They become the first rows under 'Or start from a question' and answers for the new question search to open.

**Data:** Held for the pictures: energy frontier chart, shaft ride, powers of ten, fire a particle, exclusion plot, oscillation lab, and the accelerator, dark matter and antimatter glossary entries. To research: the LHC safety review and CERN's public safety page; a laboratory or health-agency page on medical uses of accelerators and detectors; cost and who paid, from official budgets where they can be read.

**Illustrative:** The pictures are existing pages and keep their own labels. Where the honest answer is 'nobody knows', the answer says so in its first sentence and does not draw a guess.

**Depends on:** The question search being built is a partner and not a requirement: it opens pages, and these are the pages it lacks. Ten answers can be split among independent agents once the first one fixes the format.

**Tested by:** Validator quotes for each sentence of fact. A length limit of three sentences before the picture. A search test that each question and two rewordings bring its page first. Phone-width check that the answer and picture both show without scrolling, and an outsider's reading for unexplained words.

# ideas teacher: A secondary-school physics teacher with a projector, thirty students aged 14 to 18 (many on phones) and forty minutes

## T1. Mystery particles: name what went through the detector (size M: one package. The path rules, the drawing and the flat fallback exist; new work is hiding names, the answer sheet and the clue text.)
**Gain:** Each phone shows numbered tracks in the CMS or ATLAS slice with the particle's name hidden; students name each one from its curve, where it stops and what is missing, then press Check to see which clue decided it. Today 'Fire a particle' tells you the answer before you look, so a class cannot be tested on it; the teacher projects the same set from one link and opens the answers when everyone has finished.

**Lives at:** /atlas/view/mystery/cms?set=7 (and /mystery/atlas): a new row in 'Things to do', linked from /atlas/view/fire. The set number in the address gives every phone the same particles; ?set=7&answers=1 is the teacher's view.

**Data:** All held: the CMS and ATLAS slice models, particle-model.js (energies, field, muon loss) and its quotes from the CMS particle-flow paper (src:cms-particle-flow-arxiv-2017). No new research. The current classroom activity 'Which particle was it?' is a paper table over the ordinary Fire page; this is the page that could replace the table.

**Illustrative:** The particles are dealt by a seeded generator and the paths follow simple rules. The page says 'Made-up particles, simplified paths; not real collisions' beside the picture and reuses the list of simplifications already on Fire a particle.

**Depends on:** Fire a particle (built). It gains more detectors when Fire does, but does not wait for them.

**Tested by:** Node: the same set number always gives the same particles; every question has exactly one right answer from the clues shown (charge sign is asked only where the bend shows it); the name appears nowhere in the page, its text alternative or its aria labels before Check. Browser: phone, keyboard only, reduced motion, Projector theme.

## T2. Thirty phones, one discovery (size M: one package. No server or accounts: the class size and seat give each phone its share, and the board accepts typed counts, so it works when the school network blocks everything else. A 'fill missing seats' button covers absent students.)
**Gain:** Each student's phone collects a small made-up share of Higgs-search data and shows a histogram that proves nothing; the class calls out its counts, the teacher types them in, and the bump and its significance grow on the projector. They feel why one person's data is not evidence and why physicists wait for five sigma, which a single person dragging today's slider does not show.

**Lives at:** /atlas/view/discovery/higgs?class=30&seat=12 for a student (choose a seat number) and /atlas/view/discovery/higgs?class=30&board=1 for the projector; reached by a 'Use with a class' button on the existing page.

**Data:** All held: models/discovery-higgs.json (the 2012 ATLAS four-lepton table: expected signal and background, observed counts, luminosity) and discovery-model.js for the significance.

**Illustrative:** All events are made up at sourced rates, as the page already states. It must add that splitting the data among seats is a classroom device, that the class shares one made-up run, and that another class number may cross five sigma sooner or later.

**Depends on:** The existing Higgs discovery page. The same mode would later suit W and Z or the top quark.

**Tested by:** Node: the shares of all seats add up exactly to the single run for that class; the board's significance equals the existing model's for the same totals; impossible typed counts are refused with a message. Browser: the seat view at phone width, the board in Projector theme at 1920 by 1080, keyboard entry.

## T3. Print a worksheet, and its answer sheet, for any activity (size M for the sheet format, the print style, the teach page and six sheets; then S per further sheet, one agent each, in parallel.)
**Gain:** A teacher opens an activity, presses 'Worksheet' and prints one A4 page with prediction boxes, a table to fill in and three discussion questions; a second page gives the answers worked from the same numbers as the screen. Today two of the three classroom activities have teacher notes only as files in the repository's docs, and nothing on the site prints as a student sheet.

**Lives at:** /atlas/view/worksheet/<activity> (for example /worksheet/fire, /worksheet/shaft, /worksheet/w-mass), with a Student / Teacher switch, gathered at /atlas/view/teach: a list filtered by topic (energy, momentum, waves, radioactivity, particles, uncertainty), age and minutes.

**Data:** Held: the three classroom activities (wp/W6), the shaft, fire, discovery, design and sees pages, the eleven plots and the tours' questions. To research: the wording of a few published curriculum documents (for example England's national curriculum and AQA specifications, NGSS, the IB physics guide), quoted and linked, so that 'fits this topic' is a sourced statement.

**Illustrative:** Nothing new is drawn. Each sheet repeats its activity's 'What is simplified' box in print, and the curriculum tags say 'our reading of the document', with the quoted line.

**Depends on:** wp/W6 merged (its lesson pattern and its notes become the first three sheets).

**Tested by:** Python: every worksheet names a page that exists, and every number in an answer is read from a record or model and never typed by hand. Browser: print to PDF gives one A4 page per side with no clipped table, black and white is readable, and the /teach filters work by keyboard and on a phone.

## T4. Two results: do they agree? (size M: one package on the chart toolkit; S more for each further plot.)
**Gain:** Students pick any two published measurements of the same thing, predict from the error bars whether they agree, then see the difference divided by the combined uncertainty, worked line by line. This is the 'evidence and uncertainty' part of every curriculum, and the plots today let you look at the bars but not test two of them.

**Lives at:** A 'Compare two' button on plots with plain values and errors, with an address such as /atlas/view/plot/w-mass?pair=cdf-2022-w-mass,cms-2024-w-mass. First: W mass, Higgs mass, muon g-2 and the neutrino-mixing panels.

**Data:** Held: the measurement records with their statistical and systematic uncertainties and quotes (for example CDF 2022 at 80433.5 MeV with 6.4 and 6.9; CMS 2024 at 80360.2 with 9.9), and the PDG statistics review already cited by the glossary (src:glossary-pdg-2026-statistics) for the method. Quotes for the two-value formula need checking there.

**Illustrative:** The marks are real; the comparison is ours. The page says: 'This treats the two results as independent, with bell-curve errors. Results that share data or methods are not independent.' It refuses pairs where one replaces or combines the other, limits, and values with no stated uncertainty, and says why.

**Depends on:** The plots (built). The Higgs tour already works one such example, whose wording and method can be reused.

**Tested by:** Node: hand-worked pairs, asymmetric errors, symmetric order (A,B equals B,A); every superseded or combined pair in the data is refused. Browser: choose two marks by keyboard and by touch, a pasted pair address opens the same comparison, large type in Projector theme.

## T5. Weigh a particle you never see (size M: one package if the data file is reachable; S to M for the made-up version.)
**Gain:** Students read the energies and directions of two muons, combine them with conservation of energy and momentum, and get the mass of the particle that made them; repeated over many events the masses pile up at the Z boson. It turns textbook momentum conservation into the way new particles are found, which no Atlas page lets you calculate.

**Lives at:** /atlas/view/weigh/z: one event at a time with a vector diagram and the sum shown step by step, then 'add 100 more' to fill a histogram; linked from the W and Z tour and result:ua1-z-boson-observation-1983.

**Data:** Held: the UA1 Z result (about 95 GeV) and the LEP/SLC precision electroweak paper (src:lep-arxiv-precision-electroweak-2006), whose Z mass needs its own quote. To research: real two-muon events from CMS on the CERN Open Data portal (a dataset record with a licence and citation), and the PDG kinematics review for the formula. Check first that the portal allows automated reading.

**Illustrative:** With open data the events are real, and the page says which dataset, which selection and that no detector corrections are applied. If the data cannot be fetched, events are made up from the sourced mass and width and the page says 'Made-up events' beside the plot. The diagram neglects the muons' own mass and says so.

**Depends on:** One fetch check of the open-data portal. Reuses the discovery page's histogram.

**Tested by:** Node: recomputed masses match the dataset's own mass column within rounding, and back-to-back equal-energy muons give twice the energy. Python: file checksum, licence and citation present, size limit kept. Browser: typed student answers are marked with a stated tolerance; phone and Projector.

## T6. Measure momentum with a ruler (size M: one package. The path geometry, the slice and Save image exist; new are the three-point circle, the marking and the print scale.)
**Gain:** A curved track is laid over a scale; the student drags three points along it (or prints it and uses a real ruler), reads the radius, and works out the particle's momentum from the magnet's field. They then change the field or the momentum and find out why fast particles are hard to measure: the curve becomes almost straight.

**Lives at:** /atlas/view/measure/cms: a 'Measure this track' mode beside Fire a particle, with a printable track sheet at true printed scale.

**Data:** Held: the CMS field and tracker sizes in the detector model, and the curve rule already in particle-model.js (radius = momentum / (0.3 x field)). To research: a verbatim quote for that rule from the PDG detectors review (the topic source src:topic-pdg-2026-particle-detectors-accelerators is a starting point).

**Illustrative:** The track is made up, in a uniform field, with no energy loss and no scatter in the hits. The page says so, and says real trackers fit many hits and state an uncertainty. The student's own reading spread is the honest uncertainty in the lesson.

**Depends on:** Fire a particle. Pairs well with the worksheet format but works alone.

**Tested by:** Node: the circle through three points of a known track returns the radius and momentum within a stated tolerance; nearly straight tracks give 'too straight to measure' and never infinity. Browser: arrow keys move each point, touch targets fit a phone, the printed scale bar measures its stated length in the PDF.

## T7. The claim court: would you believe it? (size M: one package for the player and two cases; S per further case, in parallel.)
**Gain:** Groups get a real claim as it stood on the day (its evidence, its significance, its team), vote 'believe', 'wait' or 'reject', and list what they would want next; then later results are revealed one date at a time and they may change their vote. It teaches that strong statistics can still be wrong and how science corrects itself, using real cases that sit in separate records today.

**Lives at:** /atlas/view/claim/<case>: first four cases bicep2, dama, xenon1t-excess and w-mass-cdf; a printable card per case.

**Data:** Mostly held: BICEP2's 2014 claim and the 2015 joint analysis with Planck; DAMA's results with COSINE-100 and the COSINE-100/ANAIS-112 combined result of 2025; the 2020 XENON1T excess; the CDF W mass with the ATLAS and CMS values. To research: a quote from XENONnT's follow-up of the XENON1T excess, and checks that each claim's significance is quoted. Kamiokande's and IMB's SN1987A results could serve as a claim that held up.

**Illustrative:** Nothing is made up and no vote is stored beyond the page. Every reveal is a dated quote; where the question is still open, the page says 'not settled' and gives no verdict of its own.

**Depends on:** Existing results records; the tour player's step format can carry the reveals.

**Tested by:** Python: every reveal cites a result or measurement record, dates run forward, and a case marked settled names the record that settles it. Browser: later evidence is not in the visible or accessible text before its reveal, Back keeps the vote, Projector theme readable from the last row.

## T8. Can this happen? A particle zoo with a rule checker (size L: two packages (the sourced particle data and board; then the checker and twelve set questions). Particle batches can run in parallel.)
**Gain:** Students see the quarks, leptons, force carriers and common hadrons on one board, build a decay such as neutron to proton, electron and antineutrino, and predict whether nature allows it; the page then checks charge, baryon number, lepton number and energy one by one and shows which rule breaks. The Atlas has glossary words for some particles but no page showing them together and nothing on conservation laws.

**Lives at:** /atlas/view/zoo for the board and /atlas/view/zoo/check?in=n&out=p,e-,anti-nu-e for a built decay. Each particle card links to its discovery record and to a detector you can walk into.

**Data:** Held: discovery results (antiproton 1955, omega minus 1964, J/psi 1974, Upsilon 1977, W and Z 1983, top 1995, tau neutrino 2001, Higgs 2012), the proton-decay and neutrinoless double-beta plots, and the proton mass source. To research: about 25 particles' masses, charges and quantum numbers from the PDG listings, one quote each.

**Illustrative:** The board's icons are drawings with no size meaning, and the page says so. 'Allowed' means only that these rules permit it, not that it is common or seen; the checker says it leaves out spin, strangeness and forces.

**Depends on:** A small new record type or bundle for particles. Forbidden decays link to the proton-decay and double-beta plots.

**Tested by:** Node: at least thirty known decays and forbidden ones, each failing for exactly the listed rule; a free proton cannot decay to a neutron, for lack of energy. Python: every mass has a quote. Browser: build a decay with keyboard only and by touch, and hear the result as one sentence.

## T9. How long until one decays? Half-life from dice to double beta (size M: one package, 2D only. A dice version (thirty students, one die each) goes on the worksheet at no extra cost.)
**Gain:** Students watch a grid of atoms decay at random and predict when half are gone; then they change the half-life and the number of atoms to see how an experiment can measure 2.11 x 10^21 years by watching very many atoms at once. It joins the half-life they already study to why detectors hold tonnes of xenon or water, which no page demonstrates.

**Lives at:** /atlas/view/half-life, with settings in the address (?isotope=xe136&kg=100&years=1); linked from the double-beta and proton-decay plots and from the 'half-life' glossary word.

**Data:** Held: EXO-200's two-neutrino half-life of xenon-136 (2.11 x 10^21 years) and NEXT-White's; the lower limits on the double-beta and proton-decay plots; glossary half-life and radioactivity. To research: two familiar isotopes such as carbon-14 and cobalt-60 (a national metrology or evaluated nuclear data table), atomic masses and the Avogadro constant (NIST).

**Illustrative:** The decays on the grid are made up and time is speeded up, both stated on screen with the speed. Expected counts assume every decay is seen and no background; the page says real detectors see fewer. For limits it says 'no decay has been seen; this is the most there could be'.

**Depends on:** Nothing. It is stronger beside the double-beta and proton-decay tours already in progress.

**Tested by:** Node: average survivors over many seeds match the half-life law within stated bounds; kilograms to atoms to decays per year checked by hand; very large and very small numbers do not overflow. Browser: reduced motion shows stepped states, the count is announced politely and not at every decay, phone.

## T10. Why see smaller things with bigger machines? (size M: one package. Reuses the Powers of ten zoom and the collision lab's input controls.)
**Gain:** Students choose a real accelerator from the Atlas and see the wavelength of its beam particles beside an atom, a nucleus and a proton; they predict which machine first gets below the size of a proton. It uses the de Broglie wavelength from the syllabus to explain why accelerators grew, which the energy-frontier chart shows but does not explain.

**Lives at:** /atlas/view/wavelength (one machine: /atlas/view/wavelength/lep): a slider that zooms down as energy rises, in the manner of Powers of ten; linked from the energy-frontier chart and accelerator pages.

**Data:** Held: sourced beam energies for machines such as the Bevatron, SPEAR, PS, SPS, LEP, HERA, Tevatron and LHC, the proton mass (src:ride-nist-proton-mass) and the SLAC-MIT 1969 scattering result for 'seeing inside the proton'. To research: Planck's constant and the proton charge radius (NIST CODATA), one atom's and one nucleus's size, and a quote for wavelength and resolution from a PDG or laboratory teaching page.

**Illustrative:** The wave is drawn, not photographed, and its brightness means nothing. The page says that wavelength sets a rough limit, that in a proton collider the quarks carry only part of the beam's energy, and that beam-on-target and head-on machines are not the same comparison.

**Depends on:** Nothing blocking. Machines without a sourced energy (several older colliders, backlog 4.14) appear when their records gain one.

**Tested by:** Node: wavelengths for three machines checked by hand with the relativistic formula, including a low-energy case where the rest mass matters; machines with no energy are listed as left out. Browser: slider by keyboard, a table as the text alternative, no zoom animation under reduced motion, Projector and phone.
