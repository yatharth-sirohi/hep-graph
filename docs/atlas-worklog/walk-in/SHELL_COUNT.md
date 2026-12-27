> Copied on 24 December 2026 from the build's working notes (design/SHELL_COUNT.md), kept here so it is not lost. Paths in it point at that temporary working folder.
> This is the count of 24 December (169 outlines, 128 counted). On 26 December there are 305 outlines, 175 of which count: see section 3 of [the worklog](../2026-12-walk-in.md).

# Shell count (package S6)

A shell is every detector model that is not one of the twelve flagships. Each says what it draws
(`draws`). Only the first three classes count towards the hundred (DECISIONS item 27).

**128 shells count. 41 more draw one part and are reported separately. 169 shells in all.**

Every quote of the shell model files, and of the detector specs they read, was found word for word, or in
word-for-word segments, by `scripts/atlas_quote_check.py`, with one exception: MINERvA, SeaQuest and SPD have
sizes printed only as labels on a drawing, so there is no quote; the reviewer read those labels on the
rendered figures (`tests/fixtures/atlas_shell_quote_check.json`, BUILD_PLAN correction 44).

## Judgement calls a reader of this count should know

- Daya Bay (8 modules), ESSnuSB far detector (2 tanks) and Jinping (2 proposed detectors) draw one of several
  identical units, and are counted, because each unit is a complete detector with its own vessel. Without
  these three the count is three lower.
- XENONnT, XMASS and COSINUS draw the water tank round the inner detector: outermost structure (DECISIONS 27
  names the outer tank), as for XENON1T and LUX.
- LHAASO draws the central electron-detector array, one of several LHAASO instruments, over about the whole
  site: main volume.

## By class and template

| Template | whole | outer_structure | main_volume | part | counted | all |
|---|---|---|---|---|---|---|
| collider-barrel | 8 | 6 | 0 | 13 | 14 | 27 |
| forward-spectrometer | 3 | 0 | 0 | 1 | 3 | 4 |
| lar-box | 1 | 3 | 3 | 2 | 7 | 9 |
| long-spectrometer | 4 | 1 | 0 | 5 | 5 | 10 |
| plane-stack | 8 | 3 | 9 | 4 | 20 | 24 |
| scintillator-sphere | 2 | 11 | 8 | 0 | 21 | 21 |
| string-array | 2 | 0 | 1 | 2 | 3 | 5 |
| surface-array | 16 | 0 | 2 | 5 | 18 | 23 |
| water-tank | 1 | 14 | 2 | 1 | 17 | 18 |
| xenon-cylinder | 0 | 11 | 9 | 8 | 20 | 28 |
| **Total** | **45** | **49** | **34** | **41** | **128** | **169** |

## Shells that draw one part (41)

| Shell | What is drawn |
|---|---|
| admx | the insert that goes into the magnet |
| amy | its magnet cryostat |
| anais-112 | a single sodium-iodide crystal of the nine |
| ara | one ARA station in its baseline design |
| argus | its solenoid magnet |
| babar | its drift chamber |
| cdf | its solenoid magnet |
| cdms-ii | the innermost of its six cryostat cans, which holds the crystals |
| cello | its solenoid magnet |
| clas | its torus magnet |
| comet | the cylindrical drift chamber of the Phase-I detector |
| cuoricino-detector | a single 5 cm tellurium dioxide crystal of its tower |
| cygno | one of its two back-to-back drift volumes |
| d0 | the two end toroids of its muon system |
| donut | one emulsion target module |
| dune-near-detector | the proposed liquid-argon part (ND-LAr) |
| edelweiss | a single germanium crystal of the EDELWEISS-III FID type |
| essnusb-near-detector | its water Cherenkov detector |
| finuda | its superconducting solenoid |
| g0 | the cylindrical shell of its magnet vessel |
| gluex | its solenoid magnet |
| hawc | a single water tank of the 300 |
| hegra | four telescopes of the stereoscopic system |
| icarus-t600 | one of its two identical liquid-argon containers |
| ingrid | one of its 16 modules |
| kims | a single cesium iodide crystal of the twelve in the array |
| kloe | its drift chamber |
| meg-ii | its positron drift chamber |
| mu2e | the Detector Solenoid cryostat, the magnet that holds the tracker and calorimeter |
| na45-ceres | the time projection chamber used in the 1999 and 2000 runs |
| na49 | one of its two Main TPCs, which stand side by side behind the magnets |
| p-one | STRAW, two mooring lines that tested the site |
| panda | the target spectrometer magnet yoke |
| sctf | its drift chamber |
| star | its time projection chamber, the central subsystem |
| supercdms-soudan | the innermost copper can of the CDMS II cryostat |
| supercdms | a single germanium or silicon crystal detector |
| supernemo-demonstrator-detector | one of its two gas tracking volumes |
| swgo | a single water tank of the baseline inner array |
| taiga | its 120 HiSCORE Cherenkov stations |
| tunka-133 | one of its 25 clusters of seven light detectors |

## Candidates handed back with no shell (60)

Why, as the research batches and their checkers reported it (short form).

| Candidate | Template tried | Reason |
|---|---|---|
| phenix | collider-barrel | no length found |
| bes-ii | collider-barrel | no overall size found |
| brahms | collider-barrel | no size found (two spectrometer arms) |
| phobos | collider-barrel | no overall size found |
| cusb | collider-barrel | no printed size found |
| snd | collider-barrel | no calorimeter radius or overall size |
| nd | collider-barrel | no size obtained |
| adone-gamma-gamma-2 | collider-barrel | no size found |
| hades | forward-spectrometer | no overall size |
| hermes | forward-spectrometer | no overall width, height or length |
| amber | forward-spectrometer | no spectrometer length or size |
| bmn | forward-spectrometer | no overall length |
| ua2 | forward-spectrometer | no overall size |
| p2-mesa | long-spectrometer | solenoid size and detector ring thickness not found |
| hera-b | long-spectrometer | no overall or magnet size |
| totem | long-spectrometer | no whole size printed |
| hps | long-spectrometer | only the tracker's length |
| qweak | long-spectrometer | coil parts only |
| ship | long-spectrometer | decay volume is a frustum lacking a downstream size |
| cbm | long-spectrometer | no overall length |
| na60 | long-spectrometer | no sizes |
| na50 | long-spectrometer | no usable size |
| moller | long-spectrometer | no overall length |
| mace | surface-array | one dish: no height; the format needs a spacing |
| ctao | surface-array | no spacing |
| whipple-10m | surface-array | one dish: the format needs a spacing |
| argo-ybj | surface-array | no height; clusters do not fit the array grid |
| yakutsk-eas-array | surface-array | two spacings, no single one |
| palo-verde-detector | scintillator-sphere | no overall cross-section |
| bugey-detector | scintillator-sphere | no size read (HAL answers with a bot challenge) |
| coherent-cenns-10 | lar-box | figure label does not say which number is the diameter |
| dama-libra | xenon-cylinder | no overall size |
| zeplin-i | xenon-cylinder | only masses |
| zeplin-ii | xenon-cylinder | no matching pair of sizes |
| argo | xenon-cylinder | no size found |
| pico-2l | xenon-cylinder | jar radius only |
| amore-i | xenon-cylinder | no overall size |
| amore-ii | xenon-cylinder | hall size and shield thicknesses only |
| coupp-4kg | xenon-cylinder | jar diameter only |
| majorana-demonstrator | xenon-cylinder | shield layer thicknesses only |
| pico-500 | xenon-cylinder | no size found |
| cresst | xenon-cylinder | one crystal's size only, not the array's |
| sbc-lar10 | xenon-cylinder | height label only |
| sbc-snolab | xenon-cylinder | no overall size |
| warp | xenon-cylinder | depths only |
| km3net-arca | string-array | instrumented depths not printed |
| km3net-orca | string-array | instrumented depths not printed |
| antares | string-array | no sensor depths below the surface |
| snd-lhc | plane-stack | no detector width |
| chorus-detector | plane-stack | no overall size |
| nusex-detector | plane-stack | no stack height |
| moedal | plane-stack | no overall size |
| kolar-gold-fields-phase-i-detector | plane-stack | no height |
| kolar-gold-fields-phase-ii-detector | plane-stack | no height |
| charm-detector | plane-stack | no overall length or plate pitch |
| mainz-neutrino-mass-detector | long-spectrometer | no vessel length |
| muon-g-2 | long-spectrometer | storage ring: the template would misrepresent it (correction 46) |
| gallex-gno | water-tank | radiochemical tank (correction 46) |
| sage | water-tank | radiochemical tank (correction 46) |
| homestake | water-tank | radiochemical tank (correction 46) |
