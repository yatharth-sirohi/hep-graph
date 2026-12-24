# HEP Atlas improvement backlog

Seeded on 24 December 2026, about 14:00 UTC, from what the walk-in work already knows. The improvement
rounds that follow start from this list and add to it.

**What this file is.** Every known fault, gap, slow spot and idea, each with its evidence, a size, who it
helps and its state. Nothing here is fixed by this file.

**The ranking rule, in the owner's words.** "Write every finding to docs/atlas-worklog/BACKLOG.md with its
evidence, size and who it helps. Rank: errors a reader can see, then gaps newcomers hit, then speed, then
new things."

**How an item is closed.** By a commit and a check. The commit is on the main line (`atlas-walk-in`), and
the check named in the item's evidence (a command, a test, the validator, or a look at the page address
given) no longer shows the fault. The person who closes it moves the item to "Closed" at the end of its
rank, with the commit id and the check that was run. An item is not closed by a commit on a side branch.

**How to read an item.**

- **Size.** S: under an hour for one agent. M: one package (a builder and a checker). L: several packages.
- **Helps.** Newcomer, teacher, physicist, maintainer.
- **State.** Open (nobody is on it; a note says if it waits for something); on branch X (written there,
  not yet on the main line; it still needs the merge and the check); needs the owner's decision (see the
  questions at the end).
- **[first ten]** marks the ten open items to build first. The reasons are in "The ten to build first".

**Where things were checked.** The staging branch at commit `420945da` (the main line plus the record
cards, the data clean-up and the worklog draft). "Here" below means that tree. Side branches were read
with `git log` and `git grep` between 13:50 and 14:00 UTC; several were still being worked on, so their
states move: read `git log wp/<name>` before trusting one. `reports/` is the walk-in build's report folder
(`walkin/reports/` in the build's scratch area, not in the repository). Where a check in the repository
exists, the item gives it, because the scratch area may be cleared.

**Where upkeep goes.** Work that no reader sees (slow or shaky tests, stale maintainers' documents) sits
at the end of rank 3 when it slows the build or its checks, and at the end of rank 4 otherwise.

**Sources read for this list.** The roughly 300 agent reports of the walk-in build (their "for others",
"still open", "not fixed", "needs decision" and "could not check" notes), the orchestrator's plan and decisions,
the viewer findings and shell count, the worklog draft (sections 7 and 8), `docs/HEP_ATLAS_VALIDATION.md`,
`docs/HEP_ATLAS_COVERAGE.md`, the follow-up lists `FOLLOWUPS*.md` and `INTEGRATION_ISSUES.md`, a validator
run, a build of the bundles into a scratch folder, and a cache-only run of the quote checker. No browser
was used.

**Not looked at yet.** The screen review of the whole site (first screen, cards, plots and older views
are under review now; activities and 3D models wait for the final run) has not reported: its findings
join this list. Search quality has no audit yet (a 150-query test is being written, item 2.5). The HEP
Graph side has not been mapped.

---

## The ten to build first

All ten are open: nobody is on them. Work that is already on a side branch is not in this ten; the
largest of it (items 1.1 to 1.5, 2.1 to 2.3) should be merged and checked before anything new is built,
because those faults are in front of readers today.

1. **1.19 Check every quote again, across the whole Atlas.** The owner's first rule is a verbatim quote
   for every number, and the last whole-Atlas check on record covered 3,832 of today's 20,449 quotes.
2. **1.13 Ten experiments begin before the laboratory that hosts them exists.** The year slider is the
   Atlas's main control, and in the 1990s SNO and Super-Kamiokande are dated years ahead of their hosts.
3. **1.9 Collaboration sizes lose "over" and "about".** These are the key numbers on the cards of the
   largest collaborations, and 44 of 149 state less than their own quote.
4. **1.12 Compare shows a shield's size as the detector's size.** Three detectors read far larger than
   they are in a table made for comparing sizes.
5. **1.6 The walk button promises "from the centre" on beam-line detectors.** It is on flagship pages
   (LHCb, KATRIN) and takes one line to make true.
6. **1.14 Four SNOLAB source links are recorded as not found.** SNOLAB is the laboratory the shaft ride
   starts with, so a newcomer who asks "says who?" there should get a page that opens.
7. **1.11 The KamLAND detector page leaves out KamLAND-Zen.** A reader who opens the detector cannot reach
   the double-beta experiment that uses it.
8. **2.12 The shaft ride leaves out Super-Kamiokande and the Sanford laboratory.** They are the
   underground places a newcomer is most likely to look for, and each lacks one sourced number.
9. **3.2 The start-up data file is at 91% of its limit.** Research now waiting to merge adds to it, and
   one byte over the limit fails the build for everyone.
10. **3.3 The first "Sources" opening downloads 2 MB.** Every record has that section, the larger of its
    two files has grown seven-fold since it was last measured, and a phone pays for all of it at once.

---

## Rank 1: errors a reader can see

### On side branches (merge, then run the check)

**1.1 The twelve flagship models still show what reviews one and two found wrong.**
Evidence: 87 findings in round one and 21 in round two (wrong sizes, wrong words, false "not drawn"
reasons) are fixed on `wp/F5a` to `wp/F5d` and `wp/F6a` to `wp/F6d`, joined on `wp/MJ`;
none is merged: `git branch --no-merged HEAD --list 'wp/F[56]*' 'wp/MJ'`. One still here:
`git grep -n "the outline is drawn centred" -- data/atlas/models/alice.json` (no outline is drawn).
Size M (the joins overlap in the walk-text code). Helps: physicist, teacher. State: on branch `wp/MJ`.

**1.2 Review three's five corrections to CMS, ATLAS and JUNO are not on the main line.**
Evidence: `reports/review-F7a-1.json`, `review-F7b-1.json`, `review-F7c-1.json`. CMS: the yoke text puts
three of four barrel muon stations between iron (two are); the endcap "not drawn" words leave out the iron
nose; two locators name section 4.1 for a sentence in section 4.2. ATLAS: two locators name page 11 for
page 10. JUNO: the Top Tracker text does not say the real layers leave room for the chimney. Check:
`git grep -c "section 4.1, page 92" -- data/atlas/models/cms.json` and
`git grep -c "section 1.3, page 11" -- data/atlas/models/atlas.json` (2 each today).
Size S. Helps: physicist. State: JUNO on branch `wp/F7c` (`30216d3f`), ATLAS on branch `wp/F7b`
(`ceea66a8`); CMS was being fixed in the `wp/F7a` worktree, not committed at 13:57 UTC.

**1.3 The model pages use words that are not true.**
Evidence, all here: the gallery heading "Xenon cylinders" stands over crystals and a microwave cavity
(`git grep -n "Xenon cylinders" -- static/atlas/js`); a whole detector's outline is labelled "Support
structure" (open `/atlas/view/model/delphi`); telescopes are counted as stations (H.E.S.S. reads "4
stations, 120 m apart, and one more"; `/atlas/view/models`); the tanks of Auger, IceTop and LHAASO are
labelled as light sensors (`role` `photodetectors` in `data/atlas/models/icetop.json`); a plain tube is
labelled "Outer diameter"; the walk text says "between parts" when the walker is outside the detector, and
"in the The domed top" (`reports/verify-F5c-1.json`, `verify-F6a-1.json`, `check-S9a-1.json`).
Size M (merge and check). Helps: newcomer, teacher. State: on branches `wp/M6c` (`b4e5e44b`) and `wp/MJ`.
After the merge also check the two-detector room's size sentence for a telescope array and for IceTop
(it broke once when the unit words changed; `reports/check-M6b-1.json`).

**1.4 The NuMI ride opens with a broken sentence.**
Evidence: "MINOS has stopped taking data: the trip is one neutrinos made while it ran."
`git grep -n "the trip is one neutrinos" -- static/atlas/js` (2 hits here, none on `wp/M6c`); page
`/atlas/view/ride/numi`.
Size S. Helps: newcomer. State: on branch `wp/M6c` (`2bd6be54`).

**1.5 The About page describes a header that no longer exists.**
Evidence: `static/atlas/about.html` lines 328 to 340 tell the reader to use "the Projector button in the
header" and, on a phone, "Views & filters"; both moved into Menu.
Size S. Helps: newcomer, teacher. State: on branch `wp/EC` (`04174b93`).

### Open

**1.6 The walk button says "Walk in from the centre" on detectors where the walk runs along the beam.**
**[first ten]**
Evidence: `static/atlas/js/model3d/describe.js` line 13 has one label for every template (the same on
`wp/MJ`), while the list beside it is headed "Parts, along the beam" and, on the models branches, the
slider is labelled "Place along the beam"; `reports/verify-F6d-1.json`. See `/atlas/view/model/lhcb`.
Size S. Helps: newcomer, teacher. State: open.

**1.7 ATLAS's barrel muon layers are drawn through the end-cap wheels.**
Evidence: `data/atlas/models/atlas.json`, layers `muon-barrel-inner`, `-middle`, `-outer`: `z_from` and
`z_to` are bound to the barrel toroid's ends (the same on `wp/MJ`). The text says the real layers stop
before the wheels; the picture does not. `reports/fix-F5a-1.json`, `build-M6a-1.json`.
Size M (the format needs a bound that can name a mirrored neighbour's inner face). Helps: physicist,
teacher. State: open.

**1.8 LZ's cryostat is drawn in the middle of its water tank, not at its printed height.**
Evidence: `data/atlas/models/lz.json`: `inner-cryostat` and `outer-cryostat` have no position (the same on
`wp/MJ`); the page's own text gives the 1.017 m from the design report. `reports/verify-F5d-1.json`. A part
can now be placed from another part's face (decision 42, on the models branches).
Size S once the models branches are merged. Helps: physicist. State: open.

**1.9 Collaboration sizes lose "over" and "about".** **[first ten]**
Evidence: in `data/atlas/collaborations/*.json`, 44 of 149 sourced counts under `membership` have a quote
that puts such a word before the number: ATLAS "over 5500", ALICE "almost 2000", Belle II "over 1100",
BaBar "more than 500". The record holds the bare number, and the card prints "≈" for round hundreds only
(`static/atlas/js/card-facts.js`, comment at line 270). Seven of the 44 are marked "verified". See
`/atlas/collaboration/atlas`.
Size S. Helps: newcomer, physicist. State: open; see question 5.

**1.10 The Super-Kamiokande site card says "above sea level" for a height that is not.**
Evidence: `data/atlas/sites/kamioka-mozumi-mine-super-kamiokande.json`, `altitude`: "370 m above the
conventional (WGS-84) geodetic ellipsoid"; the card's label for every altitude is "above sea level"
(`static/atlas/js/card-facts.js` line 260). One site. `reports/C5-build.json`.
Size S. Helps: physicist. State: open.

**1.11 The KamLAND detector page leaves out KamLAND-Zen.** **[first ten]**
Evidence: `data/atlas/detectors/kamland.json`, `experiment_ids`: the second entry is an object with an id
and a note, not an id. The built `atlas.json` keeps the object, and `static/atlas/js/panels.js` line 1850
keeps only entries that are ids. See the experiments listed on `/atlas/detector/kamland`.
Size S. Helps: newcomer. State: open.

**1.12 Compare shows a shield's size as the detector's size.** **[first ten]**
Evidence: the `width`, `height` and `length` of `data/atlas/detectors/cosine-100.json` (220, 270, 300 cm),
`ardm.json` (505 cm) and `pandax-i.json` (316, 368 cm) are shield sizes; each note says so, but notes are
not in `atlas.json`, and Compare's "Detector size" row (`static/atlas/js/views/compare-rows.js` line 392)
prints the numbers bare. `reports/build-S4a-1.json`, `build-S4b-1.json`.
Size S. Helps: physicist, teacher. State: open.

**1.13 Ten experiments begin before the laboratory that hosts them exists.** **[first ten]**
Evidence: validator rule `experiment-before-facility`, 10 findings
(`python -m hepgraph.atlas.validate --build-date 2026-12-22 | grep -A10 '^experiment-before-facility'`):
SNO 1990 against SNOLAB 2011, Super-Kamiokande 1991 against Kamioka Observatory 1995, Homestake 1965
against the Sanford laboratory 2004, and Pierre Auger, HAWC, RNO-G, PICASSO, PICO-60, COUPP-4kg and
ELEGANT V. `docs/atlas-worklog/FOLLOWUPS.md`, "Unresolved". Each host needs a sourced earlier interval
(the mine, the earlier laboratory).
Size M. Helps: newcomer, teacher. State: open.

**1.14 Four SNOLAB source links are recorded as not found.** **[first ten]**
Evidence: `link_check.http_status` is 404 in `data/atlas/sources/snolab-facility-page.json`,
`snolab-underground-facilities.json`, `snolab-about-us.json` and
`dm-noble-liquid-deap-3600-snolab-page.json`. They are the only four 404s among the sources that have
been link-checked. Re-check them; if the pages moved, re-point the sources and re-quote.
Size S. Helps: newcomer, physicist. State: open.

**1.15 Two SNO+ quotes are no longer on the page they cite.**
Evidence: a cache-only run of `scripts/atlas_quote_check.py --offline` classes
`data/atlas/experiments/sno-plus.json` `/physics_goals/1` and `/physics_goals/2` as "missing" against
`src:sno-plus-official-site`.
Size S. Helps: physicist. State: open.

**1.16 Re-importing institutions would bring type keys back into their summaries.**
Evidence: `scripts/atlas_import.py` line 670 still writes "national_laboratory (ROR ...)"; commit
`004bbb70` reworded exactly that in 1,482 institution files.
Size S. Helps: maintainer. State: open.

**1.17 On a phone the front door is announced as "Start here", its old name.**
Evidence: `static/atlas/js/phone.js` line 95 (`dialogLabel`); the header action is now "Start" and the
card's title is "Where to first?". A screen reader says the old name. `reports/build-C34-1.json`.
Size S. Helps: newcomer. State: open.

**1.18 Cut open, some tanks are a solid block and others a hollow shell.**
Evidence: `data/atlas/models/borexino.json` draws its water tank as a solid `tube`, because the paper
prints one size and does not say inside or outside; `xenonnt.json` draws a hollow `vessel`
(`reports/integrate-wave-2a-(models-stream)-1.json`, point 3; `reports/build-S4c-1.json` gives the reason
and names DarkSide-50, LEGEND-200 and PICO-40L as entered the same way). A container with no sourced wall
is already drawn see-through when it holds other parts (decision 23); a lone tank is not.
Size M. Helps: newcomer, teacher. State: open; confirm on the pictures in the final run.

### Checks to run (each turns into errors a reader can see, or into nothing)

**1.19 Check every quote again, across the whole Atlas.** **[first ten]**
Evidence: the last whole-Atlas check on record is `docs/atlas-worklog/RELEASE_QUOTE_CHECK.md` (25 October:
3,832 quotes). The data now holds 20,449; 8,867 of them are roster lines, of which 8,650 were checked on
22 December (`SHARE_LANDMARKS_ROSTERS_2026-12-22.md`). In the walk-in work only the model files, the
detector records they read and the plot points were checked; that run could not fetch 60 of 1,563 quotes
again (worklog section 7). The clean-up builder saw missing quotes
on result records (PandaX-I, PandaX-II, PICO, KASCADE) and on PICO-2L and left them
(`reports/build-D1-1.json`). Other suspects named in reports: the CLAS detector's placement quote, which
no longer matches the PDF its source now points at (`build-S2a-1.json`), and three HAYSTAC detector quotes
(`build-S9a-1.json`). Run `python scripts/atlas_quote_check.py` per record type, politely, and triage
"missing" and "near".
Size M. Helps: physicist. State: open.

**1.20 138 quotes rest only on INSPIRE records, which we never contact, so nobody can re-check them.**
Evidence: the quote checker skips them (88 in experiments, 26 in detectors, 20 in collaborations, 4 in
results); 165 files in `data/atlas/sources/` have an inspirehep.net address
(`grep -rl inspirehep.net data/atlas/sources | wc -l`). Each needs the published paper or the
laboratory's page as its source instead.
Size L. Helps: physicist. State: open.

**1.21 Six research streams, 270 experiments, were never checked by a second agent.**
Evidence: `docs/HEP_ATLAS_COVERAGE.md`, "Independent verification by workstream": colliders-2 (46),
cosmic-2 (36), dark-matter-2 (71), hadron-2 (45), neutrino-2 (41), precision-2 (31); also discoveries (10).
Earlier verifiers found paraphrased quotes in every stream they opened
(`docs/HEP_ATLAS_VALIDATION.md` section 6).
Size L. Helps: physicist. State: open.

**1.22 About 3,350 of 5,070 sources have never been link-checked.**
Evidence: `link_check` in `data/atlas/sources/*.json` is filled in for 1,721 sources
(`docs/HEP_ATLAS_VALIDATION.md` section 8.1 counts them): 1,673 answered 200, 15 gave no answer, 13 gave
403, 10 gave 503, 6 gave 406 and 4 gave 404 (item 1.14). Run `python -m hepgraph.atlas.linkcheck` on the
rest.
Size M. Helps: physicist, maintainer. State: open.

**1.23 Things the flagship reviewers could not check.**
Evidence: the "could not check" notes of `reports/review-F5*.json`, `review-F6*.json` and
`review-F7*.json`. The web pages behind several headline sizes were not reopened (Super-Kamiokande's
39.3 m by 41.4 m and 11,129 sensors, LZ's 494 sensors, ATLAS's 25 m, IceCube's depths, LHCb's 21 by 13 by
10 m, Auger's area and station count); the reviewers confirmed the same numbers in papers. The published
positions of IceCube's strings, IceTop's tanks and Auger's stations were checked by count and spacing, not
row by row. DUNE's inside sizes were not read in the design report itself. NOvA was never compared with a
drawing. Labels read off drawings (seven on CMS figure 7.47, two on LHCb) have no quote to machine-check.
Size M. Helps: physicist. State: open.

**1.24 Nobody has judged the 3D pictures since the fixes of rounds two and three.**
Evidence: by the owner's rule of 24 December the 3D browser suites and 3D screenshots wait for the final
run; round three checked numbers only (`reports/review-F7*-1.json`). The models, stage, room, activities,
sees, tours, time-lapse and ride suites must each run once on a quiet machine, and reviewers then look at
the pictures.
Size M. Helps: newcomer, teacher, physicist. State: open; it waits for the final run.

**1.25 Several outlines rest on a choice between two published sizes.**
Evidence: the research reports each ask for a second look: CLAS12, 13 m used against "about 20 m" in a
later paper (`reports/build-S2b-1.json`); KamLAND's steel sphere, 18 m used against "diameter 9m"
(`build-S3b-1.json`); ZEPLIN-III, 40 cm used against "~190 mm diameter" (`build-S4a-1.json`; the note is in
`data/atlas/detectors/zeplin-iii.json`); SPD, two figures that disagree (`build-S1b-1.json`); the MINOS near
detector's width, 6.2 m used against a figure label of 4.8 m (`build-S5a-1.json`); RENO, a design-report
size against the as-built 5.4 by 5.8 m (`build-S3c-1.json`). Confirm each against the papers, and show
the other value on the model page as ATLAS and LZ do.
Size M. Helps: physicist. State: open.

**1.26 Which older neutrino-mass results a later one replaced is not settled.**
Evidence: `reports/build-R8-1.json`, point 5: no replacement is set for the Zurich, Tokyo, Los Alamos and
Moscow tritium results because no later text was read, and the Mainz, Troitsk, WMAP and Planck links rest
on footnotes of the Particle Data Group listing or on successive releases; worklog section 8. See
`/atlas/view/plot/neutrino-mass`.
Size S to M. Helps: physicist. State: open.

---

## Rank 2: gaps newcomers hit

### On side branches (merge, then run the check)

**2.1 No menu leads to the model gallery, the activities or the plots, and two door tiles open old pages.**
Evidence: `git grep -c "See and do" -- static/atlas/index.html` finds nothing here (2 on `wp/EC`); "Ride
a beam" opens the map of CERN and "Go underground" the underground chart (worklog section 8).
Size M. Helps: newcomer, teacher. State: on branch `wp/EC` (`04174b93`, with
`tests/test_atlas_entry_points.py`).

**2.2 The 25 newcomer questions are not yet proven by tests.**
Evidence: `ls tests | grep newcomer` finds nothing here; the browser test was being written in the
`wp/EC` worktree (`tests/browser_atlas_newcomer.cjs`, not committed at 13:50 UTC).
Size M. Helps: newcomer. State: on branch `wp/EC` (not committed).

**2.3 Topic pages do not show their plot.**
Evidence: 21 of 49 topics have a plot that answers their question (the `topics:` lists in
`static/atlas/js/views/plot-rows.js`); here such a topic page shows the card and no figure, and
`ls static/atlas/js | grep topic-figure` finds nothing.
Size M. Helps: newcomer, teacher. State: on branch `wp/P5`.

**2.4 The first sentence on many cards was not plain.**
Evidence: `reports/build-W1-1.json` and `build-W1b-1.json`: 390 of 760 detector, facility, accelerator,
site and beamline records, and 361 experiment, collaboration, topic and result records, had a card
sentence that was not one sentence, ran past 35 words, said nothing, or opened with jargon. Both batches
are rewritten and not yet checked by a second agent. The checker should look at the country and state
adjectives the rewrite added ("Japanese", "in New York"): they come from linked records.
Size M. Helps: newcomer. State: on branches `wp/W1` and `wp/W1b`.

**2.5 Search has never been measured against the words a newcomer types.**
Evidence: brief `briefs/W2.md` (a 150-query test: nicknames, misspellings, "biggest detector", places,
the new pages); work in the `wp/W2` worktree is not committed.
Size M. Helps: newcomer. State: on branch `wp/W2` (not committed).

**2.6 The new pages use words the glossary does not explain.**
Evidence: brief `briefs/W4.md` (metres of water equivalent, confidence level, half-life limit, mixing
angle and about forty more, counted from the plots, activities and model roles); work in the `wp/W4`
worktree is not committed.
Size M. Helps: newcomer, teacher. State: on branch `wp/W4` (not committed).

**2.7 A pasted link to a new page may show a generic title and description.**
Evidence: brief `briefs/W3.md`: about 180 model pages, the plot pages and their panels, 14 shaft rides, 6
beam rides and the lists were added after the link-preview work; work in the `wp/W3` worktree is not
committed.
Size M. Helps: teacher, newcomer. State: on branch `wp/W3` (not committed).

**2.8 On a phone the year bar covers the bottom of the 3D and activity pages.**
Evidence: at 360 by 780 the bar and footer cover about 130 px, so the room and shaft pictures start
mostly below the first screen (`reports/integrate-wave-3a-resumed-(the-three-core-activities)-1.json`,
`verify-F5a-1.json`). `git grep -c readsYear -- static/atlas/js/views/registry.js`: 0 here, 18 on `wp/M6c`.
Size S. Helps: newcomer. State: on branch `wp/M6c` (`aef5e37a`).

**2.9 Powers of ten and the rides show a blank page for 1 to 9 seconds, with no "Loading".**
Evidence: `reports/integrate-wave-3b-(powers-of-ten-and-ride-the-beam)-1.json`.
Size S. Helps: newcomer. State: on branch `wp/M6c` (`2bd6be54`).

**2.10 A model's opening view can hide its subject.**
Evidence: one of VERITAS's four telescopes stands behind the scale figures; on a phone the person fills
the EDELWEISS view; ANAIS-112's crystal cannot be seen at phone width; LZ is about 100 px wide beside the
ten-storey building (`reports/build-M6b-1.json`, `check-S6-1.json`, `verify-F5d-1.json`).
Size M. Helps: newcomer. State: on branch `wp/M6c` (`5b7388dd`, `6ac49578`, `fe09f148`; building shown
only from 15 m, decision 43). The pictures are to be judged in the final run.

**2.11 The walk-in view often shows little.**
Evidence: ATLAS nearly empty half-way out, DUNE half empty floor, LHCb's walk across the beam, KATRIN's
sideways walk, LZ a plain grey wall, Auger starting inside its tank (`design/M6_FINDINGS.md` in the
build's scratch area; worklog section 3 has the summary). A rebuilt walk on the models branches shows at
least two parts at five points for all twelve flagships.
Size M. Helps: newcomer, teacher. State: on branches `wp/M6c` and `wp/MJ`; to be judged in the final run.

### Open

**2.12 The shaft ride leaves out Super-Kamiokande and the Sanford laboratory.** **[first ten]**
Evidence: `hepgraph/atlas/pages.py`, `shaft_pages`: a site needs `muon_flux`, `depth_mwe` and `depth`.
`data/atlas/sites/kamioka-mozumi-mine-super-kamiokande.json` has no `muon_flux`;
`surf-davis-campus-lz.json` (LZ) has no `depth` in metres, though the facility record holds 1,478 m;
`surf-4850-level-dune-far-detector.json`, `y2l-yangyang.json` and `yemilab-handuk.json` have no
`muon_flux`. Fourteen laboratories ride today.
Size S for each site (one sourced number). Helps: newcomer, teacher. State: open.

**2.13 The short address for the SNOLAB ride does not exist.**
Evidence: `/atlas/view/shaft/snolab` answers 404; the ride is at `/atlas/view/shaft/snolab-underground-lab`
(`reports/integrate-wave-3a-resumed-(the-three-core-activities)-1.json`).
Size S. Helps: teacher. State: needs the owner's decision (question 8).

**2.14 Twelve institutions on rosters are not drawn, because they have no coordinates.**
Evidence: validator rule `membership-institution-without-coordinates`, 12 findings (on the CMS roster:
SAEGIS Campus, Shandong University at Qingdao, the University of Sonora, Tunis El Manar University, ...).
Size S. Helps: newcomer. State: open.

**2.15 Most experiments lack something a newcomer looks for.**
Evidence: `docs/HEP_ATLAS_COVERAGE.md`, "Coverage by category": of 413 experiments, 282 have no document,
40 no history, 23 no membership, 12 no results; 106 are complete. The validator also reports 32 intervals
whose start is unknown (`interval-start-unknown`), which the page says as "start unknown".
Size L. Helps: newcomer, physicist. State: open.

**2.16 53 of 101 facilities have no local map.**
Evidence: `docs/HEP_ATLAS_COVERAGE.md`, "Facilities without a local map (53)", named there (TRIUMF, GSI and
FAIR, Frascati, Dubna, the Institute of High Energy Physics in Beijing, Yemilab, ...).
Size L. Helps: newcomer, teacher. State: open.

**2.17 Nothing has been tried on a real phone, in Safari or Firefox, or with a screen reader.**
Evidence: worklog section 7. Phone checks are a desktop browser at phone size; neither WebKit nor Firefox
is installed in the build machine (the September release ran all three:
`docs/HEP_ATLAS_VALIDATION.md` section 8.7); tilt and touch were only emulated.
Size M. Helps: newcomer. State: needs the owner's decision (question 4).

**2.18 About 69 result cards still open with a sentence that is too long or uses insiders' words.**
Evidence: `reports/build-W1-1.json`: 145 results were flagged and 76 rewritten; the rest are listed in
`W1-scratch/remaining.txt` (for example `result:atlas-wmass-measurement-2017`). Rerun the scan after the
card-sentence branches merge (item 2.4).
Size M. Helps: newcomer. State: open.

---

## Rank 3: speed

### The site

**3.1 The first screen downloads more than our own target.**
Evidence: worklog section 2: 2,170,767 bytes in 81 requests at the last measured run on the merged tree,
against the ceiling of 2,213,982 (the size before the work, enforced by
`tests/browser_atlas_first_load.cjs`) and our own target of 2,140,000. The record card was merged after
that measurement.
Size M. Helps: newcomer (on slow lines and phones). State: on branch `wp/W5` (measurement and safe savings;
not committed).

**3.2 The start-up data file is at 91% of its limit.** **[first ten]**
Evidence: a build of this tree into a scratch folder
(`python -m hepgraph.atlas.build --build-date 2026-12-22 --out <folder>`): `atlas.json` is 2,578,484
bytes (limit 3,000,000) and 456,070 compressed (limit 500,000; `hepgraph/atlas/build.py`, about line
1890). Passing either limit is a build error. Detector sizes for new shells and any new card field add to
it. The plan's remedy (`design/BUILD_PLAN.md`, risks): keep only outer sizes in detector records at
start-up and move text specs to a file loaded later.
Size M. Helps: maintainer, newcomer. State: open.

**3.3 Opening the first "Sources" section downloads 2 MB.** **[first ten]**
Evidence: the same build: `provenance.json` is 10,153,084 bytes (1,420,121 compressed) and `sources.json`
4,011,801 (595,892 compressed). `static/atlas/js/loader.js` (`getProvenance`, line 169) fetches each
whole. At the performance review they were 1.44 MB and 0.79 MB uncompressed
(`docs/atlas-worklog/REVIEW_performance.md`). Splitting by record type, or by record, would cut the
download to what the open record needs.
Size M. Helps: newcomer (phones), physicist. State: open.

**3.4 The hidden globe keeps drawing under the activity and plot pages.**
Evidence: `static/atlas/js/app.js` line 729 pauses the globe only for a model page and the room. Fire,
the shaft ride, powers of ten, the rides and the plots leave it drawing every frame behind them. Pausing
it elsewhere broke a main-suite check that looks for globe markers (`reports/build-M4-1.json`).
Size M. Helps: newcomer (on phones and laptops on battery). State: open.

**3.5 The 3D engine is loaded twice once a model is open.**
Evidence: the vendored globe library carries its own copy of three.js, so the console warns "Multiple
instances of Three.js being imported" on model and fire pages (`reports/check-M6a-1.json`).
Size L (replace or rebuild the vendored globe file so that it shares ours). Helps: newcomer (phones).
State: open; accepted for now by the orchestrator.

**3.6 Graphics memory grew without limit when many models were opened in one tab.**
Evidence: a test browser's graphics process reached 10.6 GB and was killed (orchestrator's log, 24
December 08:37). After the merge, run the check that commit adds (many models opened in one tab).
Size S to verify. Helps: teacher (a lesson opens many models). State: on branch `wp/M6c` (`21ac8674`).

**3.7 Dragging the globe in a large collaboration's view runs at 15 to 20 frames a second.**
Evidence: `docs/atlas-worklog/INTEGRATION_ISSUES.md` row 35, open since September; the comment at
`tests/browser_atlas.cjs` line 3043. Not measured again since: the test machine has no graphics card.
Size M. Helps: teacher, newcomer. State: open.

### The build and its checks

**3.8 The validator prints 1,908 warnings, and 1,479 of them say nothing useful.**
Evidence: `python -m hepgraph.atlas.validate --build-date 2026-12-22`: `derived-field` 1,287 (a field the
build ignores is still written in the record) and `experiment-without-active-beam` 192 (it fires for
experiments that use no beam at all: ADMX, ACT, ABRACADABRA). Real findings, such as items 1.13 and 2.14,
are buried under them. The builder also still warns that `atlas.json` is "over the pilot budget of
400000 bytes", a budget dropped long ago (`hepgraph/atlas/build.py` line 1902).
Size M. Helps: maintainer. State: open.

**3.9 Four tests fail only on a busy machine.**
Evidence: `tests/test_remote_transport.py` (concurrent requests through one client);
`tests/browser_atlas_limit_probe.cjs` line 63 (the wait for the probe on a copied link; it fails on the
code from before this work too); `tests/test_atlas_validation_counts.py` line 27 (a 60-second limit on a
step that takes 59 seconds under load); the frame-rate floor in the main suite on test data. Worklog
section 7; `reports/integrate-wave-1-1.json`.
Size S each. Helps: maintainer. State: open.

**3.10 Two main-suite checks fail when run alone.**
Evidence: "Search finds DUNE" and the "unlocated-reason helper" need a page that an earlier check opened
(`reports/check-P7-1.json`, `check-C34-1.json`).
Size S. Helps: maintainer. State: open.

**3.11 The Save image checks of two suites click a button that moved.**
Evidence: `grep -c "clickMenu\|openMenu" tests/browser_atlas_activities.cjs tests/browser_atlas_powers.cjs`
gives 0 and 0 here; both files press `#export-btn`, which is inside Menu since the header was cut.
Size S. Helps: maintainer. State: on branch `wp/M6c` (`346a42a6`).

**3.12 The every-model browser suite is too slow to run whole.**
Evidence: 50 minutes for 103 models on the shared machine
(`reports/integrate-wave-2a-(models-stream)-1.json`); there are 180 now. On the models branches it samples
26 models and opens all with `HEP_ALL=1`, changing browser context every 20 models.
Size S to verify. Helps: maintainer. State: on branch `wp/M6c`.

**3.13 The whole main browser suite has not passed in one run on the merged tree, and no 3D suite has run
on it.**
Evidence: worklog section 1; the owner's rule keeps 3D suites for the final run on a quiet machine.
Size M. Helps: maintainer. State: open; it waits for the final run.

**3.14 The automatic checks on a push run one browser suite only.**
Evidence: `.github/workflows/checks.yml` line 67 runs `tests/browser_atlas_pages.cjs` and no other; the
plan adds the first-load and first-screen suites (being edited in the `wp/EC` worktree, not committed).
Size S. Helps: maintainer. State: on branch `wp/EC` (not committed).

---

## Rank 4: new things

### On side branches

**4.1 Five more things to do (stretch items 6 to 10).**
Evidence: build time-lapse on `wp/X3` (being built); what the detector sees on `wp/X4` (checked; its
browser suite waits for the final run; the optional "name the particle" quiz is not built); watch a
discovery grow on `wp/X5` (built, check running); design a detector on `wp/X6` (checked); 3D tours,
poster and phone tilt on `wp/X7` (being built).
Size L together. Helps: newcomer, teacher. State: on those branches.

**4.2 Tours that visit plots and activities.**
Evidence: `wp/T0`: a tour step may open a plot or an activity; two new tours (the Higgs mass,
what stops a particle). Four more tour writers wait for a slot (`design/TOUR_BRIEF.md`).
Size M. Helps: teacher. State: on branch `wp/T0`.

**4.3 Classroom activities for the new pages.**
Evidence: brief `briefs/W6.md`: three predict, test, explain lessons (why laboratories are underground,
which particle was it, how a measurement got better); work in the `wp/W6` worktree is not committed.
Size M. Helps: teacher. State: on branch `wp/W6` (not committed).

**4.4 More detector outlines.**
Evidence: `docs/atlas-worklog/walk-in/SHELL_COUNT.md`: 60 candidates were handed back with no outline and
41 outlines draw one part only; about 56 collider and spectrometer candidates were never tried. In
progress: `wp/S9b` (ANTARES, MACE, Whipple 10 m, MiniCLEAN's tank), `wp/S2e` (NA35, WA97) and 22 more
research batches waiting for a slot. The radiochemical tanks (Homestake, SAGE, GALLEX) are allowed since
decision 45 and are on no branch yet.
Size L. Helps: newcomer, physicist. State: partly on branches; the rest open.

**4.5 More points on the ten plots.**
Evidence: ten research batches, one per plot, wait for a slot (`design/Q_BRIEF.md`). Known gaps (worklog
section 5): the IMB 1983 proton-decay limit, ADMX 1998 and the 1989 Rochester-Brookhaven-Fermilab axion
search, the 1977 CERN muon result, NOvA's 2024 sterile limits, MicroBooNE's contours, CDHS and CCFR.
Size L. Helps: physicist, teacher. State: open; the batches wait for a slot, and some points need
question 3.

### Open

**4.6 The sterile-neutrino electron panel shows 11 limits where 14 were planned.**
Evidence: worklog section 5: STEREO 2022, DANSS, RENO, Double Chooz, KATRIN, Mainz, Troitsk and Bugey-3
are missing, because their curves exist only as figures or on HEPData, which refuses automated reading
(decision 32). A decision is also open on showing MicroBooNE 2025 on this panel
(`reports/build-R11-1.json`).
Size M. Helps: physicist. State: needs the owner's decision (question 2).

**4.7 Fire a particle works in CMS and ATLAS only.**
Evidence: the built page list has two `view/fire/` pages among 180 models. ALICE has a sourced solenoid
field (0.5 T) and LHCb a sourced bending power (4 T m; decision 17 says how to use it), but neither meets
the present rule of a full ring of tracker, both calorimeters and a muon system.
Size M to L. Helps: newcomer, teacher. State: open.

**4.8 Parts the flagship models leave out for want of a printed position.**
Evidence: worklog section 3: 98 "not drawn" entries across the twelve, among them ATLAS's extended tile
barrels, end-cap toroids and end-cap calorimeters, CMS's barrel muon stations 1 to 3 and preshower,
LHCb's RICH2 and magnet coils, JUNO's coils. The technical design reports that may print them are on
CERN's document server, which refuses automated reading (`reports/review-F6d-1.json`).
Size L. Helps: physicist, teacher. State: needs the owner's decision (question 3).

**4.9 Plots for the 28 topics that have none.**
Evidence: decision 4: the ten plots answer the question of 21 of 49 topics.
Size L. Helps: newcomer, teacher. State: open.

**4.10 Names of the parts on the walk-in view.**
Evidence: `reports/fix-F5a-1.json`: the bands seen from inside carry no names; it needs labels placed in
the picture without overlapping.
Size M. Helps: newcomer. State: open.

**4.11 A plan view in the flat drawing, for arrays.**
Evidence: without 3D, Auger is a bare line of stations and Fly's Eye shows one of its two eyes, because
the side view hides what lies behind; Super-Kamiokande's and JUNO's sensors hide the inside
(`reports/build-FB-1.json`, `build-M1b-1.json`, `build-S5f-1.json`).
Size M. Helps: newcomer (devices without 3D). State: open.

**4.12 Shapes the model format cannot draw yet.**
Evidence: a tapered vessel and domed ends (LZ's inner vessel, `reports/verify-F5d-1.json`); an array of
buried stations (ARA, `reports/build-S5d-1.json`); a flat footprint with no height (ARGO-YBJ,
`reports/build-S5e-1.json`).
Size M. Helps: physicist. State: open.

**4.13 The line-up draws 71 of 410 detectors.**
Evidence: worklog section 5; the rest have no sourced outer size in their detector record and are listed
with the reason.
Size L. Helps: newcomer, teacher. State: open.

**4.14 Eight colliders have no energy history, and PANDA has no accelerator.**
Evidence: the records of SPEAR, ISR, PETRA, TRISTAN, DORIS, CESR, BEPC and PEP in
`data/atlas/accelerators/` have no interval with an energy
(`docs/atlas-worklog/FOLLOWUPS_2.md`, "Unresolved"); `data/atlas/experiments/panda.json` has an empty
`accelerator_ids` because the HESR ring has no record.
Size M. Helps: physicist, teacher. State: open.

**4.15 118 detector sites are placed at a campus point and say "Approximate location".**
Evidence: validator rule `coordinate-kind-approximate`, 118 findings: most LHC caverns, the reactor halls,
the Fermilab halls.
Size L. Helps: physicist. State: open.

**4.16 Some model papers have no document record.**
Evidence: the physics papers cited by the models of CCM, NEOS, JSNS2, ANNIE and Neutrino-4, and the
papers behind HAGAR and CUORICINO (`reports/build-S3c-1.json`, `build-S9a-1.json`). The shell review added
the twelve that were known (`wp/S6`, in `wp/MJ`).
Size S. Helps: physicist. State: open.

### Upkeep

**4.17 The measurement import tool has four known limits.**
Evidence: it rejects numbers written "5.7 * 10^{25}" (`reports/build-R4-1.json`); it cannot quote
asymmetric errors that the PDF text separates (`build-R2-1.json`, `build-R3-1.json`); the coefficients of
a `line` are not checked against their quote (`check-P1-1.json`); two paper titles that Crossref serves
broken (Fréjus 1991, IMB 1990) were repaired by a one-off script outside the repository, so importing
them again would break them (`build-R6-1.json`).
Size M. Helps: maintainer. State: open.

**4.18 Maintainers' documents say things that are no longer true.**
Evidence: `docs/HEP_ATLAS_VALIDATION.md` section 6 lists BESIII, KLOE, NA61/SHINE, PICO, DAMA/LIBRA,
SuperNEMO and AMoRE as missing, and each has a record (`ls data/atlas/experiments | grep -E
'bes-iii|kloe|na61|pico-60|dama|supernemo|amore'`); section 8.5 has no test counts and section 8.6 a
browser result of 22 December. `docs/atlas-worklog/INTEGRATION_ISSUES.md` still lists four top-priority
rows as "assigned" that were fixed long ago (plain summaries not showing, blank document titles).
Size S to M. Helps: maintainer. State: open.

**4.19 The worklog draft is not final.**
Evidence: `grep -c 'FINAL?' docs/atlas-worklog/2026-12-walk-in.md` gives 45; the working notes copied to
`docs/atlas-worklog/walk-in/` are older than the live ones (the decisions copy lacks items 46 and 47).
Size M. Helps: maintainer. State: open; the last step of the walk-in work.

**4.20 Small rule gaps in the data checks.**
Evidence: ten result claims carry a quote longer than the 300-character rule and the validator says
nothing (for example `data/atlas/results/t2k-electron-neutrino-appearance-observation-2014.json`, 382
characters); ten sources are cited by nothing (`uncited-source`); builders' shorthand is still in record
notes (question 1).
Size S. Helps: maintainer. State: open.

---

## Questions for the owner

Decisions an agent asked for that nobody answered, or that only you can give.

1. **Builders' shorthand in record notes.** About 140 notes still say "integrator", "this stream" or "the
   brief", and about 1,300 strings name records by id ("detector:x"). No page was found showing them, but
   they ship in the data files. Options: clean them in a data pass; translate ids to names when a note is
   shown; leave them as maintainers' notes.
2. **Curves that exist only on HEPData.** hepdata.net refuses automated reading, so three sets of curves
   (STEREO, MiniBooNE) are not entered and one panel is short. Options: you download those tables by hand
   and we cite them as fetched by a person; you ask HEPData whether our reader may fetch them; the curves
   stay missing and the page says why (today).
3. **Papers and design reports we could not open.** CERN's document server, some publishers and the HAL
   archive refuse automated reading (ATLAS and LHCb design reports, IMB 1983, ADMX 1998, Bugey-3, CDHS,
   CCFR). Options: you put the PDFs in the shared cache and we quote from them; for an old paper, allow a
   quote from its abstract as the open index OpenAlex holds it; leave these parts and points out (today).
4. **Real devices.** Nothing was tried on a real phone, in Safari or Firefox, with a screen reader, or in
   a headset. Options: allow WebKit and Firefox to be installed in the build machine; try a short
   checklist yourself on your own devices; leave it untested and say so (today). Headset mode stays
   unbuilt unless you can test it.
5. **"Over 5,500 members."** Should a card say "over" or "about" when the source does (item 1.9), or keep
   the bare number with "≈" on round hundreds (today)?
6. **One old commit subject begins with a product's name** (`git log -1 --format=%s f2a086d9`). The house
   rules allow no such name outside the attribution lines, and they also forbid rewriting history.
   Options: leave it (today); allow one rewrite before the final bundle.
7. **Nine stray scratch folders at the root of the build machine's disk** (`/F2-scratch`, `/P7-scratch`,
   `/R8-scratch`, `/S1c-scratch`, `/S3d-scratch`, `/S5b-scratch`, `/S5e-scratch`, `/S5f-scratch`,
   `/S9a-scratch`; copies of fetched papers and small scripts). Agents were refused permission to remove
   them. Options: you delete them; you allow an agent to.
8. **A short address for the SNOLAB ride.** Should `/atlas/view/shaft/snolab` lead to the ride (item
   2.13), or is the full address enough?

Decided by the orchestrator in your place; say so if you would decide otherwise: the three.js warning is
accepted (item 3.5); on a phone the card keeps the order status, numbers, bar, sentence, which puts the
sentence below the first screen on most records; a detector's panel does not show the note about a second
published size, which stays on the model page; on maps, "Follow the proton" and the legend start open;
the sterile-neutrino electron panel's minimum was lowered from 14 points to 11; Daya Bay, the ESSnuSB far
detector and Jinping count as whole detectors in the outline count (128 with them, 125 without).
