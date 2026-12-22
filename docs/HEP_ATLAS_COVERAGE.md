# HEP Atlas coverage

Generated 2026-12-22 by `scripts/atlas_coverage_report.py`. Every number here is
computed from `data/atlas/`; none of it is asserted by hand. The atlas does not
claim to contain every experiment in experimental high-energy physics, and the
interface says only "coverage updated" with this date.

## Entities in the atlas

| Type | Count |
| --- | ---: |
| accelerator | 65 |
| beamline | 7 |
| collaboration | 348 |
| detector | 410 |
| document | 87 |
| experiment | 413 |
| facility | 101 |
| geometry | 368 |
| institution | 1512 |
| map | 50 |
| person | 12 |
| result | 670 |
| site | 177 |
| source | 4785 |
| topic | 49 |
| tour | 6 |
| membership rows | 8867 |

## Coverage by tier

Tier A experiments are flagships researched to full depth (results, technical
documents, key specifications); tiers B–D are researched to the mandatory bar
(identity, status, dated intervals, a located site, topics, summaries, an
official site, at least one authoritative source, a collaboration where one
exists) unless the row says otherwise. "Full" and "partial" are the
researcher's own claim in the registry row; the per-experiment table below
lists what each record still lacks regardless of that claim.

| Tier | Rows | Researched: full | Researched: partial | Not researched |
| --- | ---: | ---: | ---: | ---: |
| A | 23 | 21 | 2 | 0 |
| B | 162 | 11 | 151 | 0 |
| C | 125 | 2 | 123 | 0 |
| D | 103 | 4 | 99 | 0 |

## Independent verification by workstream

A workstream is independently verified when a different agent re-fetched its
cited sources and left a report at `docs/atlas-worklog/VERIFY_<owner>.md`.
Rows without one were verified only by their researcher and the validator.

| Workstream (owner) | Experiments | Independently verified |
| --- | ---: | --- |
| accelerator-neutrino-historical | 4 | yes — VERIFY_accelerator-neutrino-historical.md |
| astro-neutrino | 9 | yes — VERIFY_astro-neutrino.md |
| axions | 7 | yes — VERIFY_axions.md |
| cern-cms | 1 | yes — REVIEW_data_quality_wave1.md |
| cevns | 4 | yes — VERIFY_cevns.md |
| colliders-2 | 46 | no |
| colliders-historical | 6 | yes — VERIFY_colliders-historical.md |
| colliders-lhc | 7 | yes — VERIFY_colliders-lhc.md |
| cosmic-2 | 36 | no |
| cosmic-gamma | 8 | yes — VERIFY_cosmic-gamma.md |
| dark-matter | 2 | yes — REVIEW_data_quality_wave1.md |
| dark-matter-2 | 71 | no |
| discoveries | 10 | no |
| dm-cryogenic-low-threshold | 9 | yes — VERIFY_dm-cryogenic-low-threshold.md |
| dm-noble-liquid | 6 | yes — VERIFY_dm-noble-liquid.md |
| dune-atlas-completion | 2 | yes — REVIEW_scientific.md |
| fermilab-neutrino-other | 8 | yes — REVIEW_scientific.md |
| fixed-target | 10 | yes — VERIFY_fixed-target.md |
| flavor | 2 | yes — REVIEW_data_quality_wave1.md |
| followups | 1 | no |
| hadron-2 | 45 | no |
| heavy-ions | 3 | yes — VERIFY_heavy-ions.md |
| historic-cern | 6 | yes — REVIEW_scientific.md |
| icecube | 4 | yes — REVIEW_data_quality_wave1.md |
| japan-neutrino | 5 | yes — REVIEW_scientific.md |
| muons | 6 | yes — VERIFY_muons.md |
| neutrino-2 | 41 | no |
| neutrino-mass-0vbb | 11 | yes — VERIFY_neutrino-mass-0vbb.md |
| precision-2 | 31 | no |
| reactor-solar-neutrino | 11 | yes — VERIFY_reactor-solar-neutrino.md |
| tours | 1 | no |

## Coverage by category

Identified means the experiment is in the registry. Researched means a record
exists with sourced content. Gaps are computed per record, not declared.

| Category | Identified | Researched | Fully complete | Missing membership | Missing history | Missing results | Missing documents |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Accelerator neutrinos | 29 | 29 | 10 | 1 | 1 | 1 | 19 |
| Atmospheric neutrinos | 3 | 3 | 2 | 0 | 0 | 0 | 0 |
| Axions and ALPs | 7 | 7 | 0 | 0 | 1 | 0 | 7 |
| Coherent elastic neutrino-nucleus scattering | 5 | 5 | 1 | 0 | 0 | 0 | 4 |
| Colliders | 64 | 64 | 6 | 1 | 2 | 0 | 54 |
| Cosmic rays, gamma rays and astroparticle | 13 | 13 | 0 | 2 | 3 | 0 | 13 |
| Dark matter direct detection | 85 | 85 | 3 | 3 | 8 | 5 | 82 |
| Direct neutrino mass | 6 | 6 | 0 | 1 | 0 | 0 | 6 |
| Fixed target, rare kaons and long-lived particles | 18 | 18 | 1 | 4 | 1 | 0 | 17 |
| Gamma rays | 15 | 15 | 0 | 2 | 2 | 0 | 15 |
| Heavy ions | 21 | 21 | 0 | 0 | 4 | 1 | 21 |
| High-energy and astrophysical neutrinos | 14 | 14 | 2 | 2 | 1 | 0 | 11 |
| Muon precision and rare processes | 16 | 16 | 5 | 0 | 2 | 0 | 10 |
| Neutrinoless double beta decay | 18 | 18 | 0 | 1 | 4 | 0 | 18 |
| Reactor and low-energy neutrinos | 17 | 17 | 1 | 2 | 1 | 0 | 16 |
| Solar and radiochemical neutrinos | 7 | 7 | 0 | 0 | 1 | 0 | 7 |
| antimatter | 9 | 9 | 1 | 0 | 0 | 0 | 8 |
| cmb | 12 | 12 | 0 | 1 | 1 | 1 | 12 |
| dark_energy_survey | 6 | 6 | 0 | 0 | 0 | 0 | 6 |
| electroweak_precision | 7 | 7 | 1 | 1 | 1 | 1 | 6 |
| hadron_structure | 23 | 23 | 1 | 0 | 6 | 1 | 21 |
| neutron_precision | 11 | 11 | 0 | 1 | 0 | 1 | 11 |
| nucleon_decay | 5 | 5 | 0 | 0 | 0 | 0 | 5 |
| rare_kaon | 2 | 2 | 0 | 1 | 1 | 1 | 2 |
| **All** | **413** | **413** | **34** | **23** | **40** | **12** | **371** |

## Per-experiment detail


### Accelerator neutrinos

| Experiment | State | Still missing |
| --- | --- | --- |
| AGS two-neutrino experiment | researched | collaboration, detector, technical documents |
| ANNIE | researched | technical documents |
| ArgoNeuT | researched | technical documents |
| CCFR | researched | technical documents |
| CCM | researched | technical documents |
| CDHS | researched | technical documents |
| CHARM | researched | technical documents |
| CHARM II | researched | technical documents |
| CHORUS | researched | technical documents |
| DONUT | researched | technical documents |
| DUNE | researched | — |
| ESSnuSB | researched | historical intervals, major results, technical documents |
| Gargamelle | researched | placeable geography, technical documents |
| ICARUS | researched | — |
| JSNS2 | researched | technical documents |
| K2K | researched | technical documents |
| KARMEN | researched | technical documents |
| LSND | researched | technical documents |
| MINERvA | researched | — |
| MINOS | researched | — |
| MINOS+ | researched | — |
| MicroBooNE | researched | — |
| MiniBooNE | researched | — |
| NOMAD | researched | technical documents |
| NOvA | researched | — |
| NuTeV | researched | technical documents |
| OPERA | researched | technical documents |
| SBND | researched | — |
| T2K | researched | — |

### Atmospheric neutrinos

| Experiment | State | Still missing |
| --- | --- | --- |
| Hyper-Kamiokande | researched | — |
| IceCube Upgrade | researched | detector |
| Super-Kamiokande | researched | — |

### Axions and ALPs

| Experiment | State | Still missing |
| --- | --- | --- |
| ABRACADABRA | researched | technical documents |
| ADMX | researched | technical documents |
| ALPS II | researched | technical documents |
| CAST | researched | technical documents |
| DMRadio | researched | historical intervals, technical documents |
| HAYSTAC | researched | technical documents |
| IAXO | researched | placeable geography, technical documents |

### Coherent elastic neutrino-nucleus scattering

| Experiment | State | Still missing |
| --- | --- | --- |
| COHERENT | researched | — |
| CONNIE | researched | technical documents |
| CONUS / CONUS+ | researched | technical documents |
| NUCLEUS | researched | technical documents |
| Ricochet | researched | technical documents |

### Colliders

| Experiment | State | Still missing |
| --- | --- | --- |
| ALEPH | researched | placeable geography |
| ALICE | researched | — |
| AMY | researched | technical documents |
| ARGUS | researched | technical documents |
| ATLAS | researched | — |
| BCF | researched | technical documents |
| BES | researched | technical documents |
| BES-II | researched | technical documents |
| BES-III | researched | technical documents |
| BaBar | researched | technical documents |
| Baryon-Antibaryon (ADONE) | researched | technical documents |
| Belle | researched | — |
| Belle II | researched | — |
| Boson (ADONE) | researched | technical documents |
| CDF | researched | technical documents |
| CELLO | researched | technical documents |
| CLEO | researched | technical documents |
| CMD-1 | researched | technical documents |
| CMD-2 | researched | technical documents |
| CMD-3 | researched | technical documents |
| CMS | researched | — |
| CUSB | researched | technical documents |
| Crystal Ball | researched | technical documents |
| D0 | researched | technical documents |
| DELPHI | researched | placeable geography |
| FASER | researched | technical documents |
| FENICE | researched | technical documents |
| Gamma-Gamma (ADONE) | researched | technical documents |
| Gamma-Gamma 2 (ADONE) | researched | technical documents |
| H1 | researched | technical documents |
| High Resolution Spectrometer (HRS) at PEP | researched | technical documents |
| JADE | researched | technical documents |
| KEDR | researched | technical documents |
| KLOE | researched | technical documents |
| KLOE-2 | researched | technical documents |
| L3 | researched | placeable geography |
| LHCb | researched | — |
| LHCf | researched | technical documents |
| MAC | researched | technical documents |
| MARK J | researched | technical documents |
| MEA | researched | technical documents |
| Mark I | researched | technical documents |
| Mark II | researched | technical documents |
| Mark III | researched | technical documents |
| MoEDAL | researched | technical documents |
| Mu-Pion (ADONE) | researched | technical documents |
| ND | researched | technical documents |
| OPAL | researched | placeable geography |
| PEP-4 TPC | researched | technical documents |
| PLUTO | researched | technical documents |
| SCTF | researched | collaboration, historical intervals, technical documents |
| SLD | researched | technical documents |
| SND | researched | technical documents |
| SND@LHC | researched | technical documents |
| STCF | researched | historical intervals, placeable geography, technical documents |
| TASSO | researched | technical documents |
| TOPAZ | researched | technical documents |
| TOTEM | researched | technical documents |
| UA1 | researched | placeable geography, technical documents |
| UA2 | researched | placeable geography, technical documents |
| UA4 | researched | technical documents |
| UA5 | researched | technical documents |
| VENUS | researched | technical documents |
| ZEUS | researched | technical documents |

### Cosmic rays, gamma rays and astroparticle

| Experiment | State | Still missing |
| --- | --- | --- |
| AGASA | researched | technical documents |
| Baksan Underground Scintillation Telescope | researched | historical intervals, technical documents |
| Fly's Eye | researched | collaboration, technical documents |
| GRAPES-3 | researched | historical intervals, technical documents |
| HiRes | researched | technical documents |
| KASCADE | researched | technical documents |
| KASCADE-Grande | researched | technical documents |
| MACRO | researched | technical documents |
| Pierre Auger Observatory | researched | technical documents |
| TAIGA | researched | technical documents |
| Telescope Array | researched | technical documents |
| Tunka-133 | researched | historical intervals, technical documents |
| Yakutsk EAS array | researched | collaboration, technical documents |

### Dark matter direct detection

| Experiment | State | Still missing |
| --- | --- | --- |
| ANAIS-112 | researched | technical documents |
| ARGO | researched | historical intervals, major results, technical documents |
| ArDM | researched | technical documents |
| BULLKID-DM | researched | technical documents |
| C-4 | researched | historical intervals, major results, technical documents |
| CDEX-1 | researched | technical documents |
| CDEX-10 | researched | technical documents |
| CDEX-50 | researched | historical intervals, major results, technical documents |
| CDMS I | researched | technical documents |
| CDMS II | researched | technical documents |
| COSINE-100 | researched | technical documents |
| COSINE-100U | researched | technical documents |
| COSINUS | researched | technical documents |
| COSME | researched | technical documents |
| COUPP-2kg | researched | technical documents |
| COUPP-4kg | researched | technical documents |
| CRESST | researched | technical documents |
| CYGNO | researched | technical documents |
| CoGeNT | researched | technical documents |
| DAMA/LIBRA | researched | technical documents |
| DAMA/NaI | researched | technical documents |
| DAMIC | researched | technical documents |
| DAMIC-M | researched | technical documents |
| DEAP-3600 | researched | technical documents |
| DELight | researched | technical documents |
| DM-Ice17 | researched | technical documents |
| DM32 | researched | collaboration, technical documents |
| DMTPC | researched | technical documents |
| DRIFT | researched | technical documents |
| DarkSPHERE | researched | historical intervals, major results, technical documents |
| DarkSide-20k | researched | historical intervals, technical documents |
| DarkSide-50 | researched | technical documents |
| DarkSide-LowMass | researched | historical intervals, major results, technical documents |
| EDELWEISS | researched | technical documents |
| ELEGANT V (NaI dark matter detector) | researched | collaboration, technical documents |
| GENIUS-TF | researched | technical documents |
| HDMS (Heidelberg Dark Matter Search) | researched | technical documents |
| HeRALD | researched | technical documents |
| IGEX-DM | researched | technical documents |
| InDEx | researched | technical documents |
| KIMS | researched | technical documents |
| KIMS-NaI | researched | technical documents |
| LUX (Large Underground Xenon) | researched | — |
| LZ (LUX-ZEPLIN) | researched | — |
| MIMAC | researched | technical documents |
| MOSCAB | researched | technical documents |
| MiniCLEAN | researched | technical documents |
| NEWAGE | researched | technical documents |
| NEWS-G | researched | technical documents |
| NEWSdm | researched | technical documents |
| NaIAD | researched | technical documents |
| ORPHEUS | researched | technical documents |
| Oscura | researched | historical intervals, technical documents |
| PICASSO | researched | technical documents |
| PICO-2L | researched | technical documents |
| PICO-40L | researched | technical documents |
| PICO-500 | researched | technical documents |
| PICO-60 (COUPP-60) | researched | technical documents |
| PICOLON | researched | technical documents |
| PandaX-4T | researched | technical documents |
| PandaX-I | researched | technical documents |
| PandaX-II | researched | technical documents |
| PandaX-xT | researched | historical intervals, technical documents |
| ROSEBUD | researched | technical documents |
| SABRE North | researched | technical documents |
| SABRE South | researched | technical documents |
| SENSEI | researched | technical documents |
| SIMPLE | researched | technical documents |
| SPICE | researched | technical documents |
| Scintillating Bubble Chamber (SBC) | researched | technical documents |
| SuperCDMS | researched | technical documents |
| SuperCDMS Soudan | researched | technical documents |
| TESSERACT | researched | technical documents |
| TEXONO | researched | technical documents |
| TREX-DM | researched | technical documents |
| Tokyo Dark Matter Search (LiF/NaF bolometers) | researched | collaboration, technical documents |
| WArP (WIMP Argon Programme) | researched | technical documents |
| XENON10 | researched | technical documents |
| XENON100 | researched | technical documents |
| XENON1T | researched | technical documents |
| XENONnT | researched | — |
| XMASS | researched | technical documents |
| ZEPLIN-I | researched | technical documents |
| ZEPLIN-II | researched | technical documents |
| ZEPLIN-III | researched | technical documents |

### Direct neutrino mass

| Experiment | State | Still missing |
| --- | --- | --- |
| ECHo | researched | technical documents |
| HOLMES | researched | technical documents |
| KATRIN | researched | technical documents |
| Mainz neutrino-mass experiment | researched | collaboration, technical documents |
| Project 8 | researched | technical documents |
| Troitsk nu-mass experiment | researched | technical documents |

### Fixed target, rare kaons and long-lived particles

| Experiment | State | Still missing |
| --- | --- | --- |
| AGS 80-inch bubble chamber omega-minus experiment | researched | collaboration, detector, technical documents |
| AGS E598 (J-particle discovery run) | researched | collaboration, detector, technical documents |
| APEX (A' Experiment) | researched | technical documents |
| Bevatron antiproton experiment | researched | collaboration, detector, technical documents |
| DarkQuest | researched | collaboration, historical intervals, detector, technical documents |
| E949 | researched | technical documents |
| Fermilab E288 | researched | detector, technical documents |
| HERA-B | researched | technical documents |
| HPS | researched | technical documents |
| KOTO | researched | technical documents |
| KTeV | researched | technical documents |
| MATHUSLA | researched | detector, technical documents |
| NA48 | researched | technical documents |
| NA62 | researched | — |
| NA64 | researched | technical documents |
| PADME | researched | technical documents |
| SHiP | researched | technical documents |
| SeaQuest | researched | technical documents |

### Gamma rays

| Experiment | State | Still missing |
| --- | --- | --- |
| ARGO-YBJ | researched | technical documents |
| CANGAROO | researched | technical documents |
| CTAO | researched | technical documents |
| H.E.S.S. | researched | technical documents |
| HAGAR | researched | collaboration, technical documents |
| HAWC | researched | technical documents |
| HEGRA | researched | technical documents |
| LHAASO | researched | historical intervals, technical documents |
| MACE | researched | collaboration, technical documents |
| MAGIC | researched | technical documents |
| Milagro | researched | technical documents |
| SWGO | researched | historical intervals, technical documents |
| Tibet ASgamma | researched | technical documents |
| VERITAS | researched | technical documents |
| Whipple 10 m Gamma-Ray Telescope | researched | technical documents |

### Heavy ions

| Experiment | State | Still missing |
| --- | --- | --- |
| BM@N | researched | historical intervals, technical documents |
| BRAHMS | researched | technical documents |
| CBM | researched | historical intervals, technical documents |
| CERES | researched | technical documents |
| HADES | researched | historical intervals, technical documents |
| HELIOS (NA34/2) | researched | technical documents |
| MPD | researched | historical intervals, major results, technical documents |
| NA35 | researched | technical documents |
| NA38 | researched | technical documents |
| NA44 | researched | technical documents |
| NA49 | researched | technical documents |
| NA50 | researched | technical documents |
| NA57 | researched | technical documents |
| NA60 | researched | technical documents |
| NA61/SHINE | researched | technical documents |
| PHENIX | researched | technical documents |
| PHOBOS | researched | technical documents |
| STAR | researched | technical documents |
| WA97 | researched | technical documents |
| WA98 | researched | technical documents |
| sPHENIX | researched | technical documents |

### High-energy and astrophysical neutrinos

| Experiment | State | Still missing |
| --- | --- | --- |
| AMANDA | researched | collaboration, detector, technical documents |
| ANITA | researched | technical documents |
| ANTARES | researched | technical documents |
| ARA | researched | technical documents |
| ARIANNA | researched | technical documents |
| Baikal-GVD | researched | technical documents |
| GRAND | researched | technical documents |
| IceCube | researched | — |
| IceCube-Gen2 | researched | detector |
| KM3NeT | researched | — |
| Kamiokande | researched | collaboration, detector, technical documents |
| P-ONE | researched | technical documents |
| RNO-G | researched | technical documents |
| TRIDENT | researched | historical intervals, technical documents |

### Muon precision and rare processes

| Experiment | State | Still missing |
| --- | --- | --- |
| COMET | researched | historical intervals |
| DeeMe | researched | technical documents |
| E821 | researched | technical documents |
| J-PARC muon g-2/EDM | researched | — |
| MEG | researched | technical documents |
| MEG II | researched | technical documents |
| MUSE | researched | — |
| Mu2e | researched | — |
| Mu3e | researched | technical documents |
| MuLan | researched | technical documents |
| Muon g-2 | researched | — |
| PEN | researched | technical documents |
| PIONEER | researched | — |
| PiENu | researched | technical documents |
| TWIST | researched | technical documents |
| muEDM | researched | historical intervals, technical documents |

### Neutrinoless double beta decay

| Experiment | State | Still missing |
| --- | --- | --- |
| AMoRE-I | researched | technical documents |
| AMoRE-II | researched | historical intervals, technical documents |
| AMoRE-Pilot | researched | technical documents |
| CANDLES | researched | historical intervals, technical documents |
| CUORE | researched | technical documents |
| CUORICINO | researched | collaboration, technical documents |
| CUPID | researched | historical intervals, technical documents |
| EXO-200 | researched | technical documents |
| GERDA | researched | technical documents |
| Heidelberg-Moscow | researched | technical documents |
| KamLAND-Zen | researched | detector, technical documents |
| LEGEND | researched | technical documents |
| Majorana Demonstrator | researched | technical documents |
| NEMO-3 | researched | technical documents |
| NEXT | researched | technical documents |
| PandaX-III | researched | historical intervals, technical documents |
| SuperNEMO demonstrator | researched | technical documents |
| nEXO | researched | technical documents |

### Reactor and low-energy neutrinos

| Experiment | State | Still missing |
| --- | --- | --- |
| Bugey | researched | technical documents |
| CHOOZ | researched | technical documents |
| Cowan-Reines Hanford reactor-neutrino attempt | researched | collaboration, detector, technical documents |
| Cowan-Reines reactor neutrino experiment | researched | collaboration, detector, technical documents |
| DANSS | researched | historical intervals, technical documents |
| Daya Bay | researched | technical documents |
| Double Chooz | researched | technical documents |
| JUNO | researched | — |
| JUNO-TAO | researched | technical documents |
| KamLAND | researched | technical documents |
| NEOS | researched | technical documents |
| Neutrino-4 | researched | technical documents |
| PROSPECT | researched | technical documents |
| Palo Verde | researched | technical documents |
| RENO | researched | technical documents |
| STEREO | researched | technical documents |
| SoLid | researched | technical documents |

### Solar and radiochemical neutrinos

| Experiment | State | Still missing |
| --- | --- | --- |
| Borexino | researched | technical documents |
| GALLEX/GNO | researched | technical documents |
| Homestake | researched | technical documents |
| Jinping Neutrino Experiment | researched | historical intervals, technical documents |
| SAGE | researched | technical documents |
| SNO | researched | technical documents |
| SNO+ | researched | technical documents |

### antimatter

| Experiment | State | Still missing |
| --- | --- | --- |
| AEgIS | researched | technical documents |
| ALPHA | researched | technical documents |
| ASACUSA | researched | technical documents |
| ATHENA | researched | technical documents |
| ATRAP | researched | technical documents |
| BASE | researched | technical documents |
| GBAR | researched | technical documents |
| PS210 | researched | technical documents |
| PUMA | researched | — |

### cmb

| Experiment | State | Still missing |
| --- | --- | --- |
| Atacama Cosmology Telescope | researched | technical documents |
| BICEP Array | researched | historical intervals, technical documents |
| BICEP1 | researched | technical documents |
| BICEP2 | researched | technical documents |
| BICEP3 | researched | technical documents |
| CLASS | researched | technical documents |
| CMB-S4 | researched | major results, technical documents |
| DASI | researched | collaboration, technical documents |
| Keck Array | researched | technical documents |
| POLARBEAR / Simons Array | researched | technical documents |
| Simons Observatory | researched | technical documents |
| South Pole Telescope | researched | technical documents |

### dark_energy_survey

| Experiment | State | Still missing |
| --- | --- | --- |
| BOSS | researched | technical documents |
| DES | researched | technical documents |
| DESI | researched | technical documents |
| Rubin Observatory LSST | researched | technical documents |
| Sloan Digital Sky Survey | researched | technical documents |
| eBOSS | researched | technical documents |

### electroweak_precision

| Experiment | State | Still missing |
| --- | --- | --- |
| CREX | researched | technical documents |
| MOLLER | researched | — |
| Nevis parity-violation experiment in pion and muon decay | researched | collaboration, detector, technical documents |
| P2 (MESA) | researched | historical intervals, major results, technical documents |
| PREX | researched | technical documents |
| Qweak | researched | technical documents |
| SLAC E158 | researched | technical documents |

### hadron_structure

| Experiment | State | Still missing |
| --- | --- | --- |
| A1 (MAMI) | researched | historical intervals, technical documents |
| A2 (MAMI) | researched | historical intervals, technical documents |
| A4 (MAMI) | researched | technical documents |
| AMBER | researched | technical documents |
| CLAS | researched | technical documents |
| CLAS12 | researched | technical documents |
| COMPASS | researched | technical documents |
| DEAR | researched | technical documents |
| FINUDA | researched | technical documents |
| G0 | researched | technical documents |
| GlueX | researched | historical intervals, technical documents |
| HAPPEX | researched | technical documents |
| HERMES | researched | technical documents |
| MAGIX | researched | historical intervals, technical documents |
| PANDA | researched | technical documents |
| PRad | researched | technical documents |
| SIDDHARTA | researched | technical documents |
| SIDDHARTA-2 | researched | technical documents |
| SLAC-MIT deep inelastic electron scattering | researched | detector, technical documents |
| SPD | researched | historical intervals, major results |
| SoLID | researched | historical intervals, technical documents |
| SpinQuest | researched | technical documents |
| ePIC | researched | — |

### neutron_precision

| Experiment | State | Still missing |
| --- | --- | --- |
| ILL neutron EDM experiment | researched | technical documents |
| NIST beam neutron lifetime experiment BL1 | researched | technical documents |
| NIST beam neutron lifetime experiment BL2 | researched | technical documents |
| NIST beam neutron lifetime experiment BL3 | researched | institution membership, major results, technical documents |
| Nab | researched | technical documents |
| PERKEO III | researched | technical documents |
| TUCAN | researched | technical documents |
| UCNτ | researched | technical documents |
| n2EDM | researched | technical documents |
| nEDM experiment at PSI | researched | technical documents |
| nEDM@SNS | researched | technical documents |

### nucleon_decay

| Experiment | State | Still missing |
| --- | --- | --- |
| Frejus | researched | technical documents |
| IMB (Irvine-Michigan-Brookhaven) | researched | detector, technical documents |
| Kolar Gold Fields experiments | researched | technical documents |
| NUSEX | researched | technical documents |
| Soudan 2 | researched | technical documents |

### rare_kaon

| Experiment | State | Still missing |
| --- | --- | --- |
| AGS neutral-kaon CP-violation experiment | researched | collaboration, detector, technical documents |
| KOTO II | researched | historical intervals, major results, technical documents |

## Local map geometry

To-scale campus maps (ontology A25). A feature is `surveyed` when the laboratory
published its coordinates, `georeferenced` when a third party traced it from
imagery or an official plan, `derived` when it was computed from sourced numbers,
and `inferred_direction` when it is a neutrino direction rather than a structure.
Checks are independent official figures the validator re-measures on every run.

| Map | Facility | Features | Surveyed | Georeferenced | Derived | Inferred direction | Unlocated | Checks passed | Checks failed |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Amundsen-Scott South Pole Station: IceCube, DeepCore and IceTop | Amundsen-Scott South Pole Station | 7 | 0 | 1 | 6 | 0 | 5 | 1 | 0 |
| Argonne National Laboratory — campus, Advanced Photon Source and Physics Building | Argonne National Laboratory | 6 | 0 | 5 | 1 | 0 | 1 | 1 | 0 |
| Baikal-GVD: clusters of strings in southern Lake Baikal | Baikal Deep Underwater Neutrino Telescope | 12 | 1 | 0 | 11 | 0 | 0 | 11 | 0 |
| BNO — Baksan Neutrino Observatory | Baksan Neutrino Observatory | 3 | 0 | 3 | 0 | 0 | 1 | 0 | 0 |
| Boulby Underground Laboratory | Boulby Underground Laboratory | 5 | 0 | 5 | 0 | 0 | 1 | 0 | 0 |
| Brokdorf — reactor building and the CONUS position | Brokdorf Nuclear Power Plant | 4 | 0 | 3 | 1 | 0 | 0 | 1 | 0 |
| Brookhaven National Laboratory — Upton campus, RHIC and AGS rings | Brookhaven National Laboratory | 11 | 0 | 11 | 0 | 0 | 2 | 2 | 0 |
| LSC — Laboratorio Subterráneo de Canfranc | Laboratorio Subterráneo de Canfranc | 4 | 0 | 4 | 0 | 0 | 0 | 1 | 0 |
| CERN — Meyrin, Prévessin and the LHC ring | CERN | 28 | 1 | 24 | 2 | 1 | 3 | 11 | 0 |
| Chooz — reactor cores (Double Chooz / NUCLEUS site) | Chooz Reactor Neutrino Site | 6 | 0 | 4 | 2 | 0 | 1 | 4 | 0 |
| China Jinping Underground Laboratory (CJPL) | China Jinping Underground Laboratory | 3 | 0 | 1 | 2 | 0 | 0 | 1 | 0 |
| CTAO-South — Paranal | CTAO-South (Paranal) | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| Daya Bay — reactor cores and experimental halls | Daya Bay Reactor Neutrino Laboratory | 9 | 0 | 6 | 3 | 0 | 0 | 18 | 0 |
| DESY — Hamburg-Bahrenfeld campus and the HERA ring | Deutsches Elektronen-Synchrotron | 4 | 0 | 4 | 0 | 0 | 1 | 1 | 0 |
| Fermilab — Batavia, Illinois | Fermi National Accelerator Laboratory | 34 | 7 | 14 | 11 | 2 | 11 | 16 | 0 |
| VERITAS — Fred Lawrence Whipple Observatory | Fred Lawrence Whipple Observatory | 6 | 0 | 5 | 1 | 0 | 0 | 6 | 0 |
| H.E.S.S. — Khomas Highland | H.E.S.S. site, Khomas Highland | 9 | 0 | 8 | 1 | 0 | 0 | 9 | 0 |
| Institut Laue-Langevin — reactor building and guide halls on the EPN campus | Institut Laue-Langevin | 5 | 0 | 4 | 1 | 0 | 1 | 1 | 0 |
| ISIS Neutron and Muon Source — Rutherford Appleton Laboratory campus and target-station buildings | ISIS Neutron and Muon Source | 3 | 0 | 3 | 0 | 0 | 2 | 0 | 0 |
| J-PARC — Tokai accelerator complex | J-PARC (Japan Proton Accelerator Research Complex) | 9 | 0 | 8 | 0 | 1 | 0 | 4 | 0 |
| Jefferson Lab — Newport News campus | Thomas Jefferson National Accelerator Facility | 11 | 0 | 10 | 1 | 0 | 0 | 2 | 0 |
| JUNO — underground experimental hall and surface campus (Kaiping, Jiangmen) | Jiangmen Underground Neutrino Observatory | 2 | 1 | 1 | 0 | 0 | 1 | 0 | 0 |
| JUNO — experimental hall and the Yangjiang and Taishan reactor buildings | Jiangmen Underground Neutrino Observatory | 9 | 1 | 8 | 0 | 0 | 0 | 10 | 0 |
| Kamioka Observatory — Mozumi and Tochibora mines | Kamioka Observatory (ICRR, University of Tokyo) | 6 | 1 | 2 | 2 | 1 | 0 | 3 | 0 |
| KEK — Tsukuba campus | KEK (High Energy Accelerator Research Organization) | 11 | 0 | 10 | 0 | 1 | 1 | 2 | 0 |
| KIT Campus North — KATRIN experiment and Tritium Laboratory | Karlsruhe Institute of Technology, Campus North | 6 | 0 | 4 | 2 | 0 | 1 | 3 | 0 |
| KM3NeT/ARCA — Capo Passero deep-sea site | KM3NeT | 2 | 1 | 0 | 1 | 0 | 0 | 0 | 0 |
| KM3NeT/ORCA — Toulon deep-sea site | KM3NeT | 2 | 1 | 0 | 1 | 0 | 0 | 0 | 0 |
| Leibstadt — reactor building and the CONUS+ position | Leibstadt Nuclear Power Plant | 3 | 0 | 2 | 1 | 0 | 0 | 0 | 0 |
| LHAASO (Daocheng): KM2A detectors and WCDA pools | LHAASO (Daocheng) | 20 | 1 | 0 | 19 | 0 | 0 | 5 | 0 |
| LNGS — Laboratori Nazionali del Gran Sasso | Laboratori Nazionali del Gran Sasso | 7 | 1 | 2 | 4 | 0 | 0 | 1 | 0 |
| Los Alamos National Laboratory, LANSCE (Technical Area 53) | Los Alamos National Laboratory | 9 | 0 | 9 | 0 | 0 | 1 | 1 | 0 |
| McMurdo Long Duration Balloon Facility — Williams Field and McMurdo Station | McMurdo Long Duration Balloon Facility | 2 | 0 | 2 | 0 | 0 | 2 | 0 | 0 |
| MIT — campus and the Winslow Lab buildings (Compton Laboratories and Building 24) | Massachusetts Institute of Technology | 3 | 0 | 3 | 0 | 0 | 1 | 0 | 0 |
| LSM — Laboratoire Souterrain de Modane | Laboratoire Souterrain de Modane | 3 | 0 | 3 | 0 | 0 | 0 | 1 | 0 |
| Oak Ridge National Laboratory, Spallation Neutron Source | Oak Ridge National Laboratory | 5 | 0 | 5 | 0 | 0 | 2 | 0 | 0 |
| Pierre Auger Observatory: Malargüe surface-detector array | Pierre Auger Observatory | 23 | 21 | 0 | 2 | 0 | 0 | 1 | 0 |
| PSI — Villigen and Wurenlingen campus | Paul Scherrer Institute | 6 | 0 | 6 | 0 | 0 | 1 | 2 | 0 |
| Roque de los Muchachos — MAGIC and CTAO-North | Roque de los Muchachos Observatory | 8 | 0 | 7 | 1 | 0 | 0 | 2 | 0 |
| HAWC — Sierra Negra | Sierra Negra (HAWC site) | 3 | 0 | 2 | 1 | 0 | 0 | 3 | 0 |
| SLAC National Accelerator Laboratory, Menlo Park campus | SLAC National Accelerator Laboratory | 7 | 0 | 7 | 0 | 0 | 1 | 1 | 0 |
| SNOLAB — Vale Creighton Mine, Sudbury, Ontario | SNOLAB | 3 | 0 | 2 | 1 | 0 | 0 | 1 | 0 |
| Soudan Underground Laboratory, Soudan, Minnesota | Soudan Underground Laboratory | 4 | 1 | 2 | 1 | 0 | 1 | 0 | 0 |
| Summit Station, Greenland — RNO-G stations, skiway and camp | Summit Station, Greenland | 10 | 1 | 2 | 7 | 0 | 1 | 9 | 0 |
| SURF — Sanford Underground Research Facility, Lead, South Dakota | Sanford Underground Research Facility | 8 | 1 | 5 | 2 | 0 | 0 | 2 | 0 |
| Telescope Array (Utah): surface-detector array, fluorescence stations and laser | Telescope Array (Utah) | 12 | 1 | 0 | 11 | 0 | 0 | 4 | 0 |
| CENPA — North Physics Laboratory, University of Washington | Center for Experimental Nuclear Physics and Astrophysics (CENPA) | 1 | 0 | 1 | 0 | 0 | 2 | 0 | 0 |
| WIPP — Waste Isolation Pilot Plant, Carlsbad, New Mexico | Waste Isolation Pilot Plant | 3 | 0 | 3 | 0 | 0 | 0 | 0 | 0 |
| Yale Wright Laboratory — building at 272 Whitney Avenue, New Haven | Yale Wright Laboratory | 1 | 0 | 1 | 0 | 0 | 1 | 0 | 0 |
| Hanbit (Yonggwang) — reactor units and the RENO detector halls | Yonggwang (Hanbit) Reactor Neutrino Site | 9 | 0 | 7 | 2 | 0 | 0 | 12 | 0 |

### Facilities without a local map (53)

Named rather than counted, so the gap cannot be read as coverage:

Akeno Observatory, Almirante Alvaro Alberto Nuclear Power Plant (Angra), Apache Point Observatory, Budker Institute of Nuclear Physics, Bugey Nuclear Power Plant, Cerro Tololo Inter-American Observatory, Cosmic Ray Laboratory, Ooty, Dugway Proving Ground (Fly's Eye and HiRes site), European Spallation Source, Fairport Harbor Morton Salt Mine (IMB site), GSI Helmholtzzentrum für Schwerionenforschung / FAIR, Hanford Site, Hanle Observatory, INFN Frascati National Laboratories, Institute for Nuclear Research of the Russian Academy of Sciences, Troitsk, Institute of High Energy Physics, Chinese Academy of Sciences, Institute of Nuclear Physics, Johannes Gutenberg University Mainz (MAMI and MESA), Jaduguda Underground Science Laboratory, Johannes Gutenberg University Mainz (Institute of Physics), Joint Institute for Nuclear Research (JINR), Dubna, Kalinin Nuclear Power Plant, Kirchhoff Institute for Physics, Heidelberg University, Kitt Peak National Observatory, Kolar Gold Fields underground laboratory, Kuo-Sheng Reactor Neutrino Laboratory, Laboratoire Souterrain à Bas Bruit, Lawrence Berkeley National Laboratory, Mont Blanc Laboratory, NIST Center for Neutron Research, Nevis Laboratories, Oto Cosmo Observatory, Palo Verde Nuclear Generating Station, Parque Astronómico Atacama, SCK CEN, Mol (BR2 reactor), SM-3 research reactor, Dimitrovgrad (RIAR), Savannah River Site, Stanford Underground Facility, Stawell Underground Physics Laboratory, Super Tau-Charm Facility site, Hefei (proposed), TRIDENT site, north-eastern South China Sea, TRIUMF, Taishan Nuclear Power Plant, Tunka Valley (TAIGA astrophysical facility), University of Bern underground laboratory, University of Milano-Bicocca (HOLMES cryogenic laboratory), Vera C. Rubin Observatory, Vue-des-Alpes underground laboratory, Wilson Synchrotron Laboratory, Cornell University, Woomera CANGAROO Site, Yakutsk Extensive Air Shower Array, Yangbajing Cosmic Ray Observatory, Yangyang Underground Laboratory, Yemilab.


## What is deliberately out of scope

See `docs/HEP_ATLAS_RESEARCH_METHOD.md` for the scope boundary and the
reasons behind each inclusion and exclusion.

