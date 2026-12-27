# HEP Atlas improvement backlog

Seeded on 24 December 2026, about 14:00 UTC, from what the walk-in work already knows. The improvement
rounds that follow start from this list and add to it.

**State on 26 December 2026.** The owner has stopped the rounds. This is the list as it stands at the end; nobody is
working on it. What the last days left, and every idea not built, is in "Close-out, 26 December", the last section.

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
with `git log` and `git grep` between 13:50 and 14:10 UTC; several were still being worked on, so their
states move: read `git log wp/<name>` before trusting one. `reports/` is the walk-in build's report folder
(`walkin/reports/` in the build's scratch area, not in the repository). Where a check in the repository
exists, the item gives it, because the scratch area may be cleared.

**Merged since (25 December).** Every branch this list names under "on branch" (`wp/M6c`, `wp/MJ`, `wp/W1`,
`wp/W1b`, `wp/T0`, `wp/EC`, `wp/X3` to `wp/X7`, `wp/F7a` to `wp/F7c`) and `wp/I3` is in the tree; those items close
when their check is run in the final run. The last wave (39 branches) is merged by `wp/I5`; what each closed is
said in the item and under "Round 1 audits".

**The final run (26 December).** Every suite has now run on the result (`e8846d57`): all pass, except one check in
each of two suites (see "Close-out"). So an item whose state reads "on branch X", "done on `wp/I3`" or "waits for the
final run" is merged, and is closed if the check it names is one of those suites or tests. An item whose check is a
look at a page or a `grep` still needs that look.

**Where upkeep goes.** Work that no reader sees (slow or shaky tests, stale maintainers' documents) sits
at the end of rank 3 when it slows the build or its checks, and at the end of rank 4 otherwise.

**Sources read for this list.** The roughly 300 agent reports of the walk-in build (their "for others",
"still open", "not fixed", "needs decision" and "could not check" notes), the orchestrator's plan and decisions,
the viewer findings and shell count, the worklog draft (sections 7 and 8), `docs/HEP_ATLAS_VALIDATION.md`,
`docs/HEP_ATLAS_COVERAGE.md`, the follow-up lists `FOLLOWUPS*.md` and `INTEGRATION_ISSUES.md`, a validator
run, a build of the bundles into a scratch folder, and a cache-only run of the quote checker (item 1.20
says how much it could check). No browser was used; the plot faults were seen in the screen review's
pictures. A second agent then checked 25 items, picked at random across the four ranks, and the ten below.

**Not looked at yet.** The screen review of the whole site has reported on the plots only (items 1.6,
1.7 and 2.12); the first screen, the cards and the older views are under review, and activities and 3D
models wait for the final run. Those findings join this list. Search, the HEP Graph
side, coverage, sources and a sample of the numbers have since been audited: see "Round 1 audits".

---

## The ten to build first

Of the ten, 1.8, 1.9, 1.11, 1.13 to 1.15 and 3.2 are done, and 1.20 and 3.3 are done in part, on the
integrated branch; see each item's state. The rest are open. Work that is already on a side branch is not
in this ten; the largest of it (items 1.1 to 1.7, 2.1 to 2.3) should be merged and checked before anything new is built,
because those faults are in front of readers today.

1. **1.20 About 100 quotes in 59 records are not found in the source they cite.** The owner's first rule is
   a verbatim quote for every number, and these are the ones a reader who checks would find wanting.
2. **1.15 Ten experiments begin before the laboratory that hosts them exists.** The year slider is the
   Atlas's main control, and in the 1990s SNO and Super-Kamiokande are dated years ahead of their hosts.
3. **1.9 ATLAS's inner barrel muon layer is drawn through the small end-cap wheel.** It is a
   wrong picture on the model a newcomer is most likely to open first.
4. **1.13 The KamLAND detector page leaves out KamLAND-Zen.** A reader who opens the detector cannot reach
   the double-beta experiment that uses it.
5. **1.14 A shield's size stands as the detector's size.** The cards of three detectors, and the line-up
   for two of them, show the shield's size and say nothing about it.
6. **1.11 Collaboration sizes lose "over" and "about".** These are key numbers on cards, and 30 counts
   read as exact when their own quote says they are not.
7. **1.8 The walk button promises "from the centre" on beam-line detectors.** It is on flagship pages
   (LHCb, KATRIN) and takes one line to make true.
8. **2.13 The shaft ride leaves out Super-Kamiokande and the Sanford laboratory.** They are the
   underground places a newcomer is most likely to look for, and each lacks one sourced number.
9. **3.2 The start-up data file was at 91% of its limit.** Done on 26 December: it is at 64%, and 53%
   compressed.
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
Size M (the joins overlap in the walk-text code). Helps: physicist, teacher. State: open in part: `wp/RS1` settled the eight of the round 1 audit and `wp/ST` stopped the
checker crashing; the sentences need the checker run again to see what is left.

**1.2 Review three's five corrections to CMS, ATLAS and JUNO are not on the main line.**
Evidence: `reports/review-F7a-1.json`, `review-F7b-1.json`, `review-F7c-1.json`. CMS: the yoke text puts
three of four barrel muon stations between iron (two are); the endcap "not drawn" words leave out the iron
nose; two locators name section 4.1 for a sentence in section 4.2. ATLAS: two locators name page 11 for
page 10. JUNO: the Top Tracker text does not say the real layers leave room for the chimney. Check:
`git grep -c "section 4.1, page 92" -- data/atlas/models/cms.json` and
`git grep -c "section 1.3, page 11" -- data/atlas/models/atlas.json` (2 each today).
Size S. Helps: physicist. State: on branches `wp/F7a` (CMS, `00f276bc`), `wp/F7b` (ATLAS, `ceea66a8`) and
`wp/F7c` (JUNO, `30216d3f`); none is in `wp/MJ` yet.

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
Size S. Helps: newcomer, teacher. State: done on `wp/I3` (merges `e651f44f1` and `362893fcf`);
closes when that branch reaches the main line. Check: `tests/test_atlas_screen_review.py`.

**1.6 Several plots draw unlike things as if they were the same.**
Evidence: `reports/review-VC-1.json` (all 21 plot panels and the WIMP page, looked at in three sizes);
the ones marked * were confirmed again in the data. On `/atlas/view/plot/neutrino-mixing/dm2-32` the
NuFIT band, JUNO 2026 and KM3NeT are a different mass splitting from the axis title*. Marks whose error
bar could not be entered (KamLAND 2013*, Super-Kamiokande with T2K 2024) look the most precise, because
the page says "shorter means better known". Fits to several experiments stand under "as each experiment
measured them" (SNO+ 2025 on the angle θ₁₂*). 90% ranges and 68% errors share one line style (K2K*). The
W-mass "World average" leaves out CDF 2022, and only the table says so*. On the W-mass and kaon plots,
predictions from 2018 and 2021 are drawn back to the 1990s. On the kaon plots the names of the two theory
bands stand by the wrong band. Axion limits at one mass are drawn like a range. KOTO 2018 reads
"replaced" by a weaker limit from other data*. The short axis title for proton decay changes the
quantity*. The Higgs list promises "every published measurement"*. The sterile-neutrino appearance plot
does not say that its strongest exclusions are missing.
Size M. Helps: physicist, teacher, newcomer. State: done on `wp/I3` (merge `62104a586`);
closes when that branch reaches the main line. Check: `tests/browser_atlas_plots.cjs` and
`tests/test_atlas_plots.py`.

**1.7 Some names, links and formulas on the plot pages are broken.**
Evidence: `reports/review-VC-1.json`. On a phone, names collide on `/atlas/view/limits/wimp-si` and the
axis title is printed over the numbers. The link of E391a 2006 holds two DOIs in one address
(`grep -n '"doi"' data/atlas/measurements/e391a-2006-kaon.json`). Source links show raw LaTeX, because
`sourceRow` in `static/atlas/js/provenance.js` (line 372) prints the title as stored. Downloaded BibTeX
gives the preprint's year beside the journal's (K2K 2002: journal 2003). Some quotes lose their powers of
ten ("1.9 × 1029 years"). Notes say "the importer cannot quote it"
(`grep -rl importer data/atlas/measurements`: 3 files).
Size M. Helps: newcomer, physicist. State: done on `wp/I3` (merge `62104a586`);
closes when that branch reaches the main line. Check: `tests/browser_atlas_plots.cjs`. See item 1.28.

### Open

**1.8 The walk button says "Walk in from the centre" on detectors where the walk runs along the beam.**
**[first ten]**
Evidence: `static/atlas/js/model3d/describe.js` line 13 has one label for every template (the same on
`wp/MJ`), while the list beside it is headed "Parts, along the beam" and, on the models branches, the
slider is labelled "Place along the beam"; `reports/verify-F6d-1.json`. See `/atlas/view/model/lhcb`.
Size S. Helps: newcomer, teacher. State: done on `wp/I3` (`4ea7c7d4`);
closes when that branch reaches the main line. Check: "Walk along the beam" in
`static/atlas/js/model3d/describe.js`.

**1.10 LZ's cryostat is drawn in the middle of its water tank, not at its printed height.**
Evidence: `data/atlas/models/lz.json`: `inner-cryostat` and `outer-cryostat` have no position (the same on
`wp/MJ`); the page's own text gives the 1.017 m from the design report. `reports/verify-F5d-1.json`. A part
can now be placed from another part's face (decision 42, on the models branches).
Size S once the models branches are merged. Helps: physicist. State: open.

**1.11 Collaboration sizes lose "over" and "about".** **[first ten]**
Evidence: in `data/atlas/collaborations/*.json`, 46 of 149 counts under `membership` have a quote that
puts such a word before the number. The card prints "≈" for round hundreds only
(`static/atlas/js/card-facts.js`, `headline`, line 271). So 16 read as "about" even where the source says
"over" or "almost" (ATLAS "over 5500", Belle II "over 1100", ALICE "almost 2000"), and 30 read as exact
(LHCb "about 1565", Super-Kamiokande "about 240", IceCube "About 450", CDF "about 60 institutions"). Seven
of the 46 are marked "verified". See `/atlas/collaboration/super-kamiokande`.
Size S. Helps: newcomer, physicist. State: done on `wp/I3` (merge `ed8a52bbe`);
closes when that branch reaches the main line. Check: validator rule `count-qualifier` and
`tests/test_atlas_card_facts.py`. Settles question 5 as "say over or about".

**1.12 The Super-Kamiokande site card says "above sea level" for a height that is not.**
Evidence: `data/atlas/sites/kamioka-mozumi-mine-super-kamiokande.json`, `altitude`: "370 m above the
conventional (WGS-84) geodetic ellipsoid"; the card's label for every altitude is "above sea level"
(`static/atlas/js/card-facts.js` line 260). One site. `reports/C5-build.json`.
Size S. Helps: physicist. State: done on `wp/I3` (merge `ed8a52bbe`);
closes when that branch reaches the main line. Check: the site card says "above the WGS-84 ellipsoid".

**1.13 The KamLAND detector page leaves out KamLAND-Zen.** **[first ten]**
Evidence: `data/atlas/detectors/kamland.json`, `experiment_ids`: the second entry is an object with an id
and a note, not an id. The built `atlas.json` keeps the object, and `static/atlas/js/panels.js` line 1850
keeps only entries that are ids, while the card above counts both. See `/atlas/detector/kamland`. While
there: the card of the experiment (`data/atlas/experiments/kamland.json`, `summary.plain`) says "the first
direct proof", and its own technical summary says "evidence" (`reports/check-W1-1.json`).
Size S. Helps: newcomer. State: done on `wp/I3` (merge `ed8a52bbe`);
closes when that branch reaches the main line. Check: `experiment_ids` of KamLAND in the built
`atlas.json` holds two ids.

**1.14 A shield's size stands as the detector's size.** **[first ten]**
Evidence: the `width`, `height` and `length` of `data/atlas/detectors/cosine-100.json` (220, 270, 300 cm),
`ardm.json` (505 cm) and `pandax-i.json` (316, 368 cm) are shield sizes. Each note says so, but the
record's card prints the number bare: "300 cm long", "505 cm high", "368 cm high"
(`/atlas/detector/ardm`). The line-up (`/atlas/view/detector-scale`) draws COSINE-100 and PandaX-I as
boxes of that size with no word about the shield (`static/atlas/js/views/scale-detectors.js`,
`lineupEntry` gives no `part`). Compare is right: it prints the note under the size.
`reports/build-S4a-1.json`, `build-S4b-1.json`.
Size S. Helps: physicist, teacher. State: done on `wp/I3` (merge `ed8a52bbe`);
closes when that branch reaches the main line. Check: the shield test in
`tests/test_atlas_detector_specs.py`.

**1.15 Ten experiments begin before the laboratory that hosts them exists.** **[first ten]**
Evidence: validator rule `experiment-before-facility`, 10 findings
(`python -m hepgraph.atlas.validate --build-date 2026-12-22 | grep -A10 '^experiment-before-facility'`):
SNO 1990 against SNOLAB 2011, Super-Kamiokande 1991 against Kamioka Observatory 1995, Homestake 1965
against the Sanford laboratory 2004, and Pierre Auger, HAWC, RNO-G, PICASSO, PICO-60, COUPP-4kg and
ELEGANT V. `docs/atlas-worklog/FOLLOWUPS.md`, "Unresolved". Each host needs a sourced earlier interval
(the mine, the earlier laboratory).
Size M. Helps: newcomer, teacher. State: done on `wp/I3` (merge `ed8a52bbe`);
closes when that branch reaches the main line. Check: the validator reports no
`experiment-before-facility`.

**1.16 Four SNOLAB source links are recorded as not found.**
Evidence: `link_check.http_status` is 404 in `data/atlas/sources/snolab-facility-page.json`,
`snolab-underground-facilities.json`, `snolab-about-us.json` and
`dm-noble-liquid-deap-3600-snolab-page.json`. They are the only four 404s among the sources that have
been link-checked. The check was on 25 October, and three of the four records note that the laboratory's
whole site then showed a maintenance page, so the pages may be back. Re-check them first; only if the
pages moved, re-point the sources and re-quote.
Size S. Helps: newcomer, physicist. State: done on `wp/I3` (merge `ed8a52bbe`);
closes when that branch reaches the main line. Check: the four `link_check.http_status` values are 200.

**1.17 Two SNO+ quotes are no longer on the page they cite.**
Evidence: the run in item 1.20 classes
`data/atlas/experiments/sno-plus.json` `/physics_goals/1` and `/physics_goals/2` as "missing" against
`src:sno-plus-official-site`.
Size S. Helps: physicist. State: done on `wp/I3` (the quote fixes, kept in merge `ed8a52bbe`);
closes when that branch reaches the main line. Check: both goals now quote
the abstracts of arXiv:1812.03355 and arXiv:2511.11856.

**1.18 On a phone the front door is announced as "Start here", its old name.**
Evidence: `static/atlas/js/phone.js` line 95 (`dialogLabel`); the header action is now "Start" and the
card's title is "Where to first?". A screen reader says the old name. `reports/build-C34-1.json`.
Size S. Helps: newcomer. State: done on `wp/I3` (merge `ed8a52bbe`);
closes when that branch reaches the main line. Check: `tests/test_atlas_phone_names.py`. The card was
in fact never announced by the old name; the unused label is corrected.

**1.19 Cut open, some tanks are a solid block and others a hollow shell.**
Evidence: `data/atlas/models/borexino.json` draws its water tank as a solid `tube`, because the paper
prints one size and does not say inside or outside; `xenonnt.json` draws a hollow `vessel`
(`reports/integrate-wave-2a-(models-stream)-1.json`, point 3; `reports/build-S4c-1.json` gives the reason
and names DarkSide-50, LEGEND-200 and PICO-40L as entered the same way). A container with no sourced wall
is already drawn see-through when it holds other parts (decision 23); a lone tank is not.
Size M. Helps: newcomer, teacher. State: open; confirm on the pictures in the final run.

**1.28 On the axion plot in Projector mode, "ALPS II 2025" reads as another bar's name.**
Evidence: `/atlas/view/plot/axion-coupling?theme=projector` at 1920 by 1080: the name stood at the end of a faint
pink bar and above its own line. The check in `static/atlas/js/views/chart.js` that a name is not nearer to
another result covered marks only, not the lines of range limits. `reports/verify-VC-1.json`.
Size S. Helps: physicist, teacher. State: done on `wp/I3`; closes when that branch reaches
the main line. Check: `tests/test_atlas_charts.py` (a name does not stand just past the end of another line).

**1.29 Some "total mass" values may be the target's or the liquid's.**
Evidence: `total_mass` of Super-Kamiokande, LUX, PandaX-II, ZEPLIN-II, ZEPLIN-III, CCFR and NuTeV; the stored quotes do not settle
it. `reports/verify-VB-1.json`.
Size S. Helps: physicist. State: open.

**1.30 KM3NeT/ARCA is drawn as one block.**
Evidence: the design has two building blocks of 115 lines each; the model draws one.
Size S. Helps: physicist. State: open.

### Quotes and checks (each turns into errors a reader can see, or into nothing)

**1.20 About 100 quotes in 59 records are not found in the source they cite.** **[first ten]**
Evidence: `python scripts/atlas_quote_check.py --offline --cache "$HEP_ATLAS_CACHE"` on 24 December, with
the build's stored copies of the sources and no new fetching. (Give `--report` a scratch file too: without it the
run overwrites `RELEASE_QUOTE_CHECK.md`.) Of 20,449 quotes, 18,025 are word for word
in their source, 333 are "missing", 101 are "near", 1,802 could not be checked (no stored copy, or the
site refused) and 188 are skipped (item 1.21 and map look-ups). Sorted by a script: 202 of the 333 are
dates or journal lines, many of them quoted from an arXiv listing page but checked against the PDF, and 35
are lines of CERN's experiment database; those look like the checker's limit, to be confirmed. The other
96 are sentences: 46 in results, 22 in experiments, 17 in detectors, 7 in collaborations, 4 elsewhere.
Examples: "weighs 12,000 tonnes" in `data/atlas/detectors/cms.json`, the claims of
`milagro-10tev-excess-2008.json` and `meg-ii-mu-to-e-gamma-limit-2024.json`. Some pages may have been
reworded since. Work: triage the 96, then the 101 "near", then fetch the 1,802 politely. The last
whole-Atlas check on record (`docs/atlas-worklog/RELEASE_QUOTE_CHECK.md`, 25 October) covered 3,832
quotes. Other suspects named in reports: the CLAS detector's placement quote (`build-S2a-1.json`) and
three HAYSTAC detector quotes (`build-S9a-1.json`).
Size M. Helps: physicist. State: open in part: a first set of quotes was corrected on `wp/INT` and is in `wp/I3`; the 96 sentences
need the checker run again to see what is left.

**1.21 157 quotes rest only on INSPIRE records, which we never contact, so nobody can re-check them.**
Evidence: the quote checker skips them (97 in experiments, 34 in detectors, 22 in collaborations, 4 in
results); 165 files in `data/atlas/sources/` have an inspirehep.net address
(`grep -rl inspirehep.net data/atlas/sources | wc -l`). Each needs the published paper or the
laboratory's page as its source instead.
Size L. Helps: physicist. State: open. The link checker and the quote checker now refuse INSPIRE and HEPData, also
through a redirect (`wp/ST`), so the 165 records keep the dated result of an old check.

**1.22 Six research streams, 270 experiments, were never checked by a second agent.**
Evidence: `docs/HEP_ATLAS_COVERAGE.md`, "Independent verification by workstream": colliders-2 (46),
cosmic-2 (36), dark-matter-2 (71), hadron-2 (45), neutrino-2 (41), precision-2 (31); also discoveries (10).
Earlier verifiers found paraphrased quotes in every stream they opened
(`docs/HEP_ATLAS_VALIDATION.md` section 6).
Size L. Helps: physicist. State: open.

**1.23 About 3,350 of 5,070 sources have never been link-checked.**
Evidence: `link_check` in `data/atlas/sources/*.json` is filled in for 1,721 sources
(`docs/HEP_ATLAS_VALIDATION.md` section 8.1 counts them): 1,673 answered 200, 15 gave no answer, 13 gave
403, 10 gave 503, 6 gave 406 and 4 gave 404 (item 1.16). Run `python -m hepgraph.atlas.linkcheck` on the
rest.
Size M. Helps: physicist, maintainer. State: open.

**1.24 Things the flagship reviewers could not check.**
Evidence: the "could not check" notes of `reports/review-F5*.json`, `review-F6*.json` and
`review-F7*.json`. The web pages behind several headline sizes were not reopened (Super-Kamiokande's
39.3 m by 41.4 m and 11,129 sensors, LZ's 494 sensors, ATLAS's 25 m, IceCube's depths, LHCb's 21 by 13 by
10 m, Auger's area and station count); the reviewers confirmed the same numbers in papers. The published
positions of IceCube's strings, IceTop's tanks and Auger's stations were checked by count and spacing, not
row by row. DUNE's inside sizes were not read in the design report itself. NOvA was never compared with a
drawing. Labels read off drawings (seven on CMS figure 7.47, two on LHCb) have no quote to machine-check.
Size M. Helps: physicist. State: open.

**1.25 Nobody has judged the 3D pictures since the fixes of rounds two and three.**
Evidence: by the owner's rule of 24 December the 3D browser suites and 3D screenshots wait for the final
run; round three checked numbers only (`reports/review-F7*-1.json`). The models, stage, room, activities,
sees, tours, time-lapse and ride suites must each run once on a quiet machine, and reviewers then look at
the pictures.
Size M. Helps: newcomer, teacher, physicist. State: open; it waits for the final run.

**1.26 Several outlines rest on a choice between two published sizes.**
Evidence: the research reports each ask for a second look: CLAS12, 13 m used against "about 20 m" in a
later paper (`reports/build-S2b-1.json`); KamLAND's steel sphere, 18 m used against "diameter 9m"
(`build-S3b-1.json`); ZEPLIN-III, 40 cm used against "~190 mm diameter" (`build-S4a-1.json`; the note is in
`data/atlas/detectors/zeplin-iii.json`); SPD, two figures that disagree (`build-S1b-1.json`); the MINOS near
detector's width, 6.2 m used against a figure label of 4.8 m (`build-S5a-1.json`); RENO, a design-report
size against the as-built 5.4 by 5.8 m (`build-S3c-1.json`). Confirm each against the papers, and show
the other value on the model page as ATLAS and LZ do.
Size M. Helps: physicist. State: open.

**1.27 Which older neutrino-mass results a later one replaced is not settled.**
Evidence: `reports/build-R8-1.json`, point 5: no replacement is set for the Zurich, Tokyo, Los Alamos and
Moscow tritium results because no later text was read, and the Mainz, Troitsk, WMAP and Planck links rest
on footnotes of the Particle Data Group listing or on successive releases; worklog section 8. See
`/atlas/view/plot/neutrino-mass`.
Size S to M. Helps: physicist. State: open.

### Closed

**1.9 ATLAS's inner barrel muon layer was drawn through the small end-cap wheel.** Closed on the integrated
branch by `c7e2eaa5e` (the inner layer stops at the wheel) and `1a378c3d6` (the middle and outer layers end
at the printed 9.66 m and 12.85 m, from Table 6.9 of the detector paper; amendment A37). Check: the new test
in the models' Python tests, which fails on the old data. The picture itself is looked at in the final 3D run.

**1.31 On a phone, Menu closed at once while a list or a record was open.** Older than the walk-in work; found
by the check of the first-load package. Closed by `35f74f1fd`. Check: `tests/browser_atlas_header.cjs`, "phone:
Menu opens over a list and over a record, and makes way when another opens". A list chosen from that Menu
opened under the record; it now takes the record's place.

---

## Rank 2: gaps newcomers hit

### On side branches (merge, then run the check)

**2.1 No menu leads to the model gallery, the activities or the plots, and two door tiles open old pages.**
Evidence: `git grep -c "See and do" -- static/atlas/index.html` finds nothing here (2 on `wp/EC`); "Ride
a beam" opens the map of CERN and "Go underground" the underground chart (worklog section 8).
Size M. Helps: newcomer, teacher. State: done on `wp/I3` (merge `e651f44f1`);
closes when that branch reaches the main line. Check: `tests/browser_atlas_entry_points.cjs` and
`tests/test_atlas_entry_points.py`.

**2.2 The 25 newcomer questions are not yet proven by tests.**
Evidence: `ls tests | grep newcomer` finds nothing here; the browser test was being written in the
`wp/EC` worktree (`tests/browser_atlas_newcomer.cjs`, not committed at 13:50 UTC).
Size M. Helps: newcomer. State: done on `wp/I3` (merge `e651f44f1`);
closes when that branch reaches the main line. Check: `tests/browser_atlas_newcomer.cjs`.

**2.3 Topic pages do not show their plot.**
Evidence: 21 of 49 topics have a plot that answers their question (the `topics:` lists in
`static/atlas/js/views/plot-rows.js`); here such a topic page shows the card and no figure, and
`ls static/atlas/js | grep topic-figure` finds nothing.
Size M. Helps: newcomer, teacher. State: done on `wp/I3` (merge `6256c372b`);
closes when that branch reaches the main line. Check: the topic-figure checks in
`tests/browser_atlas_plots.cjs`.

**2.4 The first sentence on many cards was not plain.**
Evidence: `reports/build-W1-1.json` and `build-W1b-1.json`: 390 of 760 detector, facility, accelerator,
site and beamline records, and 361 experiment, collaboration, topic and result records, had a card
sentence that was not one sentence, ran past 35 words, said nothing, or opened with jargon. Both batches
are rewritten, and a second agent checked each and corrected 45 records (`reports/check-W1-1.json`,
`check-W1b-1.json`). The new sentences have not been seen on a page.
Size M. Helps: newcomer. State: on branches `wp/W1` (`333049a9`) and `wp/W1b` (`fbf44ace`).

**2.5 Search has never been measured against the words a newcomer types.**
Evidence: brief `briefs/W2.md` (a 150-query test: nicknames, misspellings, "biggest detector", places,
the new pages); work in the `wp/W2` worktree is not committed.
Size M. Helps: newcomer. State: closed: measured by `tests/test_atlas_search_newcomer.py`, and raised by `wp/SQ`
to 284 of 290 queries with the right page in the first three.

**2.6 The new pages use words the glossary does not explain.**
Evidence: brief `briefs/W4.md` (metres of water equivalent, confidence level, half-life limit, mixing
angle and about forty more, counted from the plots, activities and model roles); work in the `wp/W4`
worktree is not committed.
Size M. Helps: newcomer, teacher. State: done on `wp/I3` (merge `92c5d6a48`);
closes when that branch reaches the main line. Check: `tests/test_atlas_glossary.py`. The words are not yet
marked on every page: item 2.20.

**2.7 A pasted link to a new page may show a generic title and description.**
Evidence: brief `briefs/W3.md`: about 180 model pages, the plot pages and their panels, 14 shaft rides, 6
beam rides and the lists were added after the link-preview work; work in the `wp/W3` worktree is not
committed.
Size M. Helps: teacher, newcomer. State: done on `wp/I3` (merge `2a7ba7740`);
closes when that branch reaches the main line. Check: `tests/test_atlas_pages.py`.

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

**2.12 The plot pages are hard to use on every screen size.**
Evidence: `reports/review-VC-1.json`. On a laptop, clicking a mark opens its record below the visible
part of the page, so nothing seems to happen. On a phone the plot starts more than half a screen down,
"Next result" leaves the reader at the foot of the new record, and only some bands have names. On a
projector the plot does not grow with the text. The axion searches near the theory lines are specks. The
axis symbols, the inner error ticks and some arrows are never explained. The list of plots has no picture.
Size M. Helps: newcomer, teacher. State: done on `wp/I3` (merge `62104a586`);
closes when that branch reaches the main line. Check: `tests/browser_atlas_plots.cjs`.

**2.13 The shaft ride leaves out Super-Kamiokande and the Sanford laboratory.** **[first ten]**
Evidence: `hepgraph/atlas/pages.py`, `shaft_pages`: a site needs `muon_flux`, `depth_mwe` and `depth`.
`data/atlas/sites/kamioka-mozumi-mine-super-kamiokande.json` has no `muon_flux`;
`surf-davis-campus-lz.json` (LZ) has no `depth` in metres, though the facility record holds 1,478 m;
`surf-4850-level-dune-far-detector.json`, `y2l-yangyang.json` and `yemilab-handuk.json` have no
`muon_flux`. Fourteen laboratories ride today.
Size S for each site (one sourced number). Helps: newcomer, teacher. State: open.

**2.14 The short address for the SNOLAB ride does not exist.**
Evidence: `/atlas/view/shaft/snolab` answers 404; the ride is at `/atlas/view/shaft/snolab-underground-lab`
(`reports/integrate-wave-3a-resumed-(the-three-core-activities)-1.json`).
Size S. Helps: teacher. State: needs the owner's decision (question 8).

**2.15 Twelve institutions on rosters are not drawn, because they have no coordinates.**
Evidence: validator rule `membership-institution-without-coordinates`, 12 findings (on the CMS roster:
SAEGIS Campus, Shandong University at Qingdao, the University of Sonora, Tunis El Manar University, ...).
Size S. Helps: newcomer. State: open.

**2.16 Most experiments lack something a newcomer looks for.**
Evidence: `docs/HEP_ATLAS_COVERAGE.md`, "Coverage by category": of 413 experiments, 282 have no document,
40 no history, 23 no membership, 12 no results; 106 are complete. The validator also reports 32 intervals
whose start is unknown (`interval-start-unknown`), which the page says as "start unknown".
Size L. Helps: newcomer, physicist. State: open in part: `wp/CGc` added 58 websites, `wp/CGe` a first number for the 43
experiments that had none anywhere, `wp/CGk` 17 detector pages, `wp/CGd` who did the work where there is no
collaboration. See "Round 1 audits" for what is left.

**2.17 53 of 101 facilities have no local map.**
Evidence: `docs/HEP_ATLAS_COVERAGE.md`, "Facilities without a local map (53)", named there (TRIUMF, GSI and
FAIR, Frascati, Dubna, the Institute of High Energy Physics in Beijing, Yemilab, ...).
Size L. Helps: newcomer, teacher. State: open.

**2.18 Nothing has been tried on a real phone, in Safari or Firefox, or with a screen reader.**
Evidence: worklog section 7. Phone checks are a desktop browser at phone size; neither WebKit nor Firefox
is installed in the build machine (the September release ran all three:
`docs/HEP_ATLAS_VALIDATION.md` section 8.7); tilt and touch were only emulated.
Size M. Helps: newcomer. State: needs the owner's decision (question 4).

**2.19 About 68 result cards still open with a sentence that is too long or uses insiders' words.**
Evidence: `reports/build-W1-1.json`: 145 results were flagged and 76 rewritten; the 69 left (one a false alarm) are listed in
`W1-scratch/remaining.txt` (for example `result:atlas-wmass-measurement-2017`). Rerun the scan after the
card-sentence branches merge (item 2.4).
Size M. Helps: newcomer. State: closed by `wp/W1c`: all 69 rewritten and read against their records. Check:
`tests/test_atlas_card_words.py`.

**2.20 Glossary words are not marked on the fire, powers of ten and ride pages.**
Evidence: the forty terms of `wp/W4` are defined, but these three kinds of page do not mark them.
Size S. Helps: newcomer, teacher. State: open.

**2.21 Phone introductions stand at full length under the figure.**
Evidence: energy frontier, underground, line-up and beam section at 360 by 780; the reviewer asked for one sentence
and "More". `reports/verify-VF-1.json`.
Size S. Helps: newcomer. State: open.

**2.22 The results story is hard to read on a projector, and on a phone it can open off its landmark.**
Evidence: names stay at about 11.5 px in Projector mode (`LABEL_SIZE` in `static/atlas/js/views/results-story.js`); with the
year at 2026, `/atlas/view/results-story/higgs-physics` at 360 by 780 cuts both 2012 names. `reports/verify-VF-1.json`.
Size S. Helps: teacher, newcomer. State: open.

**2.23 An institution with no recorded position turns the globe to its host, without saying why.**
Evidence: `/atlas/institution/sonora-u` shows CERN. `reports/verify-VB-1.json`. See item 2.15.
Size S. Helps: newcomer. State: open.

---

## Rank 3: speed

### The site

**3.1 The first screen downloads more than our own target.**
Evidence before: 2,175,472 bytes in 81 requests. Merged from `wp/W5` (`b53fbcd9d`): search, results and
documents wait for their first reader, the manifest carries no hashes, the interface's symbols have a small
font file. Measured on the integrated tree on 25 December: 1,773,388 bytes in 79 requests. Our own target was
2,140,000; the ceiling stays 2,213,982 (`tests/browser_atlas_first_load.cjs`). What is left is item 3.2.
On the joined round 2 tree (package I7, 26 December): 1,819,014 bytes in 79 requests, 9,326 more than the larger
of its two parents: the new tools' address state, routes and activity rows load with the first screen; the start-up
data file is 491,654 bytes compressed.
Size M. Helps: newcomer (on slow lines and phones). State: target met.

**3.2 The start-up data file is at 91% of its limit.** **[first ten]**
Evidence: a build of this tree into a scratch folder
(`python -m hepgraph.atlas.build --build-date 2026-12-22 --out <folder>`): `atlas.json` is 2,578,484
bytes (limit 3,000,000) and 456,070 compressed (limit 500,000; `hepgraph/atlas/build.py`, about line
1890). Passing either limit is a build error. Detector sizes for new shells and any new card field add to
it. The plan's remedy (`design/BUILD_PLAN.md`, risks): keep only outer sizes in detector records at
start-up and move text specs to a file loaded later.
Update, 25 December: with 83 more shells merged, `atlas.json` is 2,554,181 bytes and 449,321 compressed. As
the server sends it, it is 26 per cent of the whole first screen. The first-load package measured two ways to
cut it and left both for a decision: a first-screen slice would save about 330 kB, moving only the prose and
the text specs about 184 kB (`docs/HEP_ATLAS_ARCHITECTURE.md`, "What the first screen downloads"). Either
changes the loader, every reader of a record and the bundle contract.
Update, 25 December, after the last wave: 2,741,212 bytes (91%) and 480,251 compressed as the build measures it
(96% of the limit; 491,496 at the level the server uses). One more wave of records of this size crosses the
limit: do the move before it. Experiments are 37% of the compressed file, detectors 28%, collaborations 12%.
Update, 26 December: done by moving ten fields that the first screen never reads (`schema.DETAIL_FIELDS`) into
`details.json`, fetched with the first record, view, map or search. `atlas.json` is 1,921,139 bytes (64%) and 267,177
compressed (53%); a test now fails at 90% of either limit, before the build does.
Size M. Helps: maintainer, newcomer. State: done.

**3.3 Opening the first "Sources" section downloads 2 MB.** **[first ten]**
Evidence: the same build: `provenance.json` is 10,153,084 bytes (1,420,121 compressed) and `sources.json`
4,011,801 (595,892 compressed). `static/atlas/js/loader.js` (`getProvenance`, line 169) fetches each
whole. At the performance review they were 1.44 MB and 0.79 MB uncompressed
(`docs/atlas-worklog/REVIEW_performance.md`). Splitting by record type, or by record, would cut the
download to what the open record needs.
Update, 25 December: the first-load package made `search.json`, `results.json` and `documents.json` wait for
their first reader (a cold visit no longer pays for them). It did not split `provenance.json` or `sources.json`.
Size M. Helps: newcomer (phones), physicist. State: open (the split).

**3.5 The 3D engine is loaded twice once a model is open.**
Evidence: the vendored globe library carries its own copy of three.js, so the console warns "Multiple
instances of Three.js being imported" on model and fire pages (`reports/check-M6a-1.json`).
Size L (replace or rebuild the vendored globe file so that it shares ours). Helps: newcomer (phones).
State: open; accepted for now by the orchestrator.

**3.6 Graphics memory grew without limit when many models were opened in one tab.**
Evidence: a test browser's graphics process reached 10.6 GB and was killed (orchestrator's log, 24
December 08:37). After the merge, run the check that commit adds (many models opened in one tab).
Size S to verify. Helps: teacher (a lesson opens many models). State: on branch `wp/M6c` (`21ac8674`).

**3.7 Dragging the globe in a large collaboration's view has not been measured on a real graphics card
since it was improved.**
Evidence: it ran at 15 to 20 frames a second in September. A fix (grouped markers, fewer arcs) made it 1.5
to 1.9 times faster on the test machine, which has no graphics card; the expected 30 to 40 was never
measured (`docs/atlas-worklog/REVIEW_performance.md`, "Closure of P1-3"). `INTEGRATION_ISSUES.md` row 35
still says "open". The main suite's check at `tests/browser_atlas.cjs` line 3041 asks for 30 frames a
second on a real card: run it once on one.
Size S. Helps: teacher, newcomer. State: open; it needs a machine with a graphics card (question 4).

**3.15 The turning globe keeps one processor core busy on the first screen.**
Evidence: with motion allowed and nothing selected, the globe turns until the first touch, and the page's main
thread is 96 to 105 per cent busy (`reports/build-O3-1.json`, software graphics). So is the topics
list's. Views, maps and record panels now rest.
Options: leave it; stop after one turn or some seconds (a visible change); draw the turning at 20 to 30 frames
a second (each step is under a pixel, so it should look the same).
Size S. Helps: newcomer (on phones and laptops on battery). State: needs the owner's decision.

### The build and its checks

**3.8 The validator prints 1,908 warnings, and 1,479 of them say nothing useful.**
Evidence: `python -m hepgraph.atlas.validate --build-date 2026-12-22`: `derived-field` 1,287 (a field the
build ignores is still written in the record) and `experiment-without-active-beam` 192 (it fires for
experiments that use no beam at all: ADMX, ACT, ABRACADABRA). Real findings, such as items 1.15 and 2.15,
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

### Closed

**3.4 The hidden globe kept drawing under the activity and plot pages.** Closed on the integrated branch by the
merge of `wp/O3` (`c03ff574e`; the drawing schedule is `createDrawSchedule` in `static/atlas/js/globe.js`): under
every view and map, in a hidden tab, and on a record panel or a still first screen, the globe draws no frame.
Check: `tests/browser_atlas_idle.cjs` and `tests/test_atlas_idle.py`.

---

## Rank 4: new things

### On side branches

**4.1 Five more things to do (stretch items 6 to 10).**
Evidence: `wp/X3` to `wp/X7`, all merged: build time-lapse, what the detector sees, watch a discovery grow, design a
detector, and the 3D tour, poster and phone tilt. Still not built: the "name the particle" quiz (idea N6 below) and
headset mode.
Size L together. Helps: newcomer. State: closed, but for those two. Check: the timelapse, sees, discovery, design and
tours3d suites.

**4.2 Tours that visit plots and activities.**
Evidence: `wp/T0`: a tour step may open a plot or an activity; two new tours (the Higgs mass,
what stops a particle). Four more tour writers wait for a slot (`design/TOUR_BRIEF.md`).
Size M. Helps: teacher. State: closed: ten tours visit plots and activities, eight of them from `wp/T1` to
`wp/T4` (17 tours in all). Check: `tests/test_atlas_tours.py`.

**4.3 ~~Classroom activities for the new pages.~~ Out of scope.**
The owner decided on 25 December that the Atlas is for undergraduates and graduate students in physics, not
school classes, and to stop building classroom material (decision 64). Branch `wp/W6` (three classroom
activities, built and checked) is not merged. Ideas that ask for worksheets, lesson plans, class activities or
a "start here" path are struck for the same reason; the test of a new idea is that the visitor changes a real
quantity and sees the physics respond.

**4.4 More detector outlines.**
Evidence: `docs/atlas-worklog/walk-in/SHELL_COUNT.md`: 60 candidates were handed back with no outline and
41 outlines draw one part only; about 56 collider and spectrometer candidates were never tried. In
progress: `wp/S9b` (ANTARES, MACE, Whipple 10 m, one KM3NeT ARCA block, one CTAO telescope, MiniCLEAN's
tank), `wp/S2e` (KOTO, KOTO II, LHCf, NA35, NA64, SpinQuest, WA97) and 22 more
research batches waiting for a slot. The radiochemical tanks (Homestake, SAGE, GALLEX) are allowed since
decision 45 and are on no branch yet.
Size L. Helps: newcomer, physicist. State: open in part: the outline batches `wp/S2f`, `wp/N1` to `wp/N12` and `wp/H2` to `wp/H5`
are merged (the count is in the Round 1 audits, "detectors without a 3D model").

**4.5 More points on the ten plots.**
Evidence: ten research batches, one per plot, wait for a slot (`design/Q_BRIEF.md`). Known gaps (worklog
section 5): the IMB 1983 proton-decay limit, ADMX 1998 and the 1989 Rochester-Brookhaven-Fermilab axion
search, the 1977 CERN muon result, NOvA's 2024 sterile limits, MicroBooNE's contours, CDHS and CCFR.
Size L. Helps: physicist, teacher. State: open in part: `wp/PB` brought the double-beta plot back to 75 points and made
the plot files smaller, and `wp/CGb` linked 63 points to their experiments. Some points need question 3.

### Open

**4.6 The sterile-neutrino electron panel shows 11 limits where 14 were planned.**
Evidence: worklog section 5: STEREO 2022, DANSS, RENO, Double Chooz, KATRIN, Mainz, Troitsk and Bugey-3
are missing, because their curves exist only as figures or on HEPData, which refuses automated reading
(decision 32). A decision is also open on showing MicroBooNE 2025 on this panel
(`reports/build-R11-1.json`).
Size M. Helps: physicist. State: needs the owner's decision (question 2).

**4.8 Parts the flagship models leave out for want of a printed position.**
Evidence: worklog section 3: 98 "not drawn" entries across the twelve, among them ATLAS's extended tile
barrels, end-cap toroids and end-cap calorimeters, CMS's barrel muon stations 1 to 3 and preshower,
LHCb's RICH2 and magnet coils, JUNO's coils. The technical design reports that may print them are on
CERN's document server, which refuses automated reading (`reports/review-F6d-1.json`).
Size L. Helps: physicist, teacher. State: needs the owner's decision (question 3).

**4.9 Plots for the 20 topics that have none.**
Evidence: 22 plots and the dark-matter limits page answer the question of 29 of 49 topics
(`static/atlas/js/views/plot-rows.js`). Of the six plots of `wp/PL7` to `wp/PL12`, hadron structure and charm
physics gained a figure; lepton universality, the dipole moments and the weak mixing angle belong to topics that show another plot.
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
Size L. Helps: newcomer, teacher. State: closed as far as the sources go by `wp/CG2`: 109 are drawn. Check:
`tests/test_atlas_detector_specs.py`. The rest have no sourced outer size. After round 2 it draws 124 of 455.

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

**4.23 A lone flat plate cannot be drawn.**
Evidence: a flat `sheet` needs a sourced position along the beam, so a detector whose paper prints only a
chip's or a tile's size has no shape for it: ECHo's 10 by 5 mm chip, HOLMES's sensor chip, HAPPEX's 10 by
150 cm stack (`reports/check-N6-1.json`, `build-N7-1.json`). The sizes are sourced and ready.
Size S to M. Helps: physicist, teacher. State: open.

**4.24 KM3NeT's strings are not drawn.**
Evidence: `data/atlas/models/km3net-arca.json` draws one building block as a plain volume; its own list of what
is not drawn says the paper read gives the lowest sensor's height and not the highest. ORCA has no model.
Size S to M (one more sourced height). Helps: newcomer, physicist. State: open.

**4.25 A limit whose source states no confidence level cannot be entered.**
Evidence: the measurement format asks for a level on every limit. The 1977 tellurium-ore proton-decay limit
(1.6 x 10^25 years) was taken out for that reason (`reports/check-Q3-1.json`). It could come back marked
"confidence level not stated"; the change is in `hepgraph/atlas/plots.py`.
Size S. Helps: physicist. State: open.

**4.26 The model's size line mislabels upright tanks and drops an "about".**
Evidence: `hepgraph/atlas/models.py`: with two or more layers it takes z as the length, so an upright tube's
height and diameter can be swapped in words; MuLan reads "81 cm across" though its paper says approximately;
a hollow vessel's headline gives its inside size (PEN: 52 cm, drawn 96 cm). `reports/build-N7-1.json`,
`check-N7-1.json`, `build-S1f-1.json`.
Size S. Helps: physicist. State: open in part: `wp/N11` stopped a tank a fifth taller than wide from reading "across";
the upright tube, MuLan and PEN are as they were.

**4.27 One second at the LHC: luminosity and energy controls, and production rates.**
Evidence: `/atlas/view/one-second` varies the trigger, the bunches and the pile-up, but not the luminosity or
the collision energy, and it has no production rates of the W, the Z, the top quark and the Higgs from sourced
cross-sections; the owner's brief asked for both.
Size M. Helps: newcomer, teacher. State: closed by `wp/SEC2` (address keys `os1` to `os5`).

**4.28 The top quark discovery has its data and no page.**
Evidence: `data/atlas/models/discovery-top.json` (`wp/DS2`) holds eight published checkpoints. The page
`views/discovery.js` draws a made-up mass histogram with one counting window, one luminosity unit and one
paper; the top needs checkpoints only: three CDF channels (tagged jets, not events) and D0's count, each beside
its background with its uncertainty, a stated significance or probability, then the mass and the rate with
theirs. The file's own caveat says a plain count does not give the paper's significance.
Size M. Helps: newcomer, teacher. State: closed by `wp/DS4` (`/atlas/view/discovery/top`).

**4.29 The neutrino oscillation discovery has its data and no page.**
Evidence: `data/atlas/models/discovery-oscillation.json` (`wp/DS3`) holds ten checkpoints. The quantity is an
up-down asymmetry with its uncertainty against exposure in kt yr, not a peak: the page needs up-going and
down-going counts with the no-oscillation simulation beside them, a value with uncertainties, checkpoints with
no significance, "more than" before a lower bound, and three strands (atmospheric, solar, laboratory).
Size M. Helps: newcomer, teacher. State: closed by `wp/DS4` (`/atlas/view/discovery/oscillation`).

### Upkeep

**4.30 Eleven plot papers give a report number as their journal.**
Evidence: `grep -n '"journal": ".*-PUB-' data/atlas/sources/plots-*.json`: the import tool reads arXiv's "Report
number" where there is no "Journal reference", and the citation and the BibTeX file print it. The 2020 theory
review was corrected by hand (`wp/I8`); the tool and the rest are not.
Size S. Helps: physicist. State: open.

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
State: closed on 26 December by `wp/WL3`: the worklog is final and the copied notes are up to date. Check:
`grep -c 'FINAL?' docs/atlas-worklog/2026-12-walk-in.md` gives 0.

**4.20 Small rule gaps in the data checks.**
Evidence: ten result claims carry a quote longer than the 300-character rule and the validator says
nothing (for example `data/atlas/results/t2k-electron-neutrino-appearance-observation-2014.json`, 382
characters); ten sources are cited by nothing (`uncited-source`); builders' shorthand is still in record
notes (question 1).
Size S. Helps: maintainer. State: open.

**4.21 Re-importing institutions would bring type keys back into their summaries.**
Evidence: `scripts/atlas_import.py` line 670 still writes "national_laboratory (ROR ...)"; commit
`004bbb70` reworded exactly that in 1,482 institution files. No reader sees it until someone re-imports.
Size S. Helps: maintainer. State: open.

**4.22 The build date is pinned at 22 December 2026.**
Evidence: `HEP_ATLAS_TODAY` and `--build-date 2026-12-22`; pages read on 24 December are recorded as 22 December, because the validator
refuses a later date. `reports/check-KD-1.json`, `reports/verify-VB-1.json`.
Size S. Helps: maintainer. State: open; move the date at the release.

### Closed

**A slow view shut a Menu the reader had just opened** (landing review, 25 December). Closed by the merge of
`wp/MNU` (`741596b24`). Check: `tests/browser_atlas_header.cjs`.

**4.7 Fire a particle worked in CMS and ATLAS only.** Closed by the merge of `wp/FP2` (`2bad16a59`): ten detectors
now, each at `/atlas/view/fire/<detector>`. Check: `tests/test_atlas_activities.py` and
`tests/browser_atlas_fire_signals.cjs`, `browser_atlas_fire_forward.cjs`.

---

## Round 1 audits, 24 to 25 December

Six read-only audits (the HEP Graph page, search, coverage, a physicist's sample of the numbers, the sources).
Each line below is a finding, or the part of one, that no merged branch closed: where, what, evidence, size,
who it helps. The file ranks them; the order here is the file's.

Closed by the merged branches: the four faults of the HEP Graph page (`wp/HG1`); search, all nine findings
(`wp/SQ`); space detectors (`wp/CGh`), the line-up (`wp/CG2`), LEP-era detectors on the globe and two empty topics
(`wp/CGa`), 17 detector pages (`wp/CGk`), experiments with no number anywhere (`wp/CGe`), older landmark experiments
(`wp/CGj`), gravitational-wave partners (`wp/CGi`), experiments with no collaboration (`wp/CGd`); limits shown as
limits, dates, sentences and hedges (`wp/RD1`, `wp/RD2`); link and quote checker faults (`wp/ST`), the Kamioka pages'
503 and the eight near or missing quotes (`wp/RS1`).

### Rank 1: errors a reader can see

- **A.1 Dates that rest only on INSPIRE.** `data/atlas/{experiments,collaborations,detectors}`: 78 intervals (54 and
  24) are now "approximate", not checked against a paper; both that were checked had been wrong by years.
  Evidence: `check-RD1`. M. Physicist.
- **A.2 Model sizes read off a figure.** 23 of 425 shell dimensions have no quote (veritas, babar, danss,
  heidelberg-moscow); the figure is named. Evidence: physicist-sample 10. S. Physicist.
- **A.3 A result's year wraps over "Show the dates" at 360 px** where the result is later than its experiment's end
  (SELEX, Gottfried, E821). Evidence: `check-CGj`, `check-CGg`, `check-W1c`. S. Every phone reader.
- **A.4 A card can borrow its site's depth** for a surface or deeper detector at a shared site
  (`static/atlas/js/card-facts.js`); fixed in the data for five records, not by a rule. Evidence: `check-CGk`. S. Newcomer.
- **A.5 Powers written "10^-N" or "10⁻9" in result texts** (at least 15 values) may show the exponent half raised.
  Evidence: `check-CGa`. S. Physicist.
- **A.6 "Davis experiment experiment"** on a result card. Evidence: `check-W1c`. S. Newcomer.

### Rank 2: gaps newcomers hit

- **A.7 HEP Graph's first screen offers nothing to try** and does not say what INSPIRE or a hop is
  (`static/index.html`). Evidence: hepgraph-map 5. S. Newcomer. Closed by `wp/HG2`, checked and merged.
- **A.8 HEP Graph's tabs have no address,** so Lineage and the Family map cannot be linked (`static/app.js`,
  `showTab`). Evidence: hepgraph-map 6. S. Physicist. Closed by `wp/HG2`, checked and merged.
- **A.9 84 plot points still name an experiment with no page** (147 before `wp/CGb`): ITEP, Tokyo INS, Zurich, Los Alamos,
  BEST, MADMAX, OSQAR. Evidence: `check-CGb`. L. Physicist.
- **A.10 Most underground places have no published muon flux** (42 of 57 before `wp/SH` added six), so they cannot be ridden
  or compared. Evidence: coverage-gaps 5. M. Newcomer.
- **A.11 A third of collaborations show no member institutions** (125 of 348; PHENIX, sPHENIX, UA1, LUX). Evidence:
  coverage-gaps 6. L. Newcomer, physicist.
- **A.12 26 tier A and B experiments and 6 accelerators have no official website** (MINOS, Double Chooz, EXO-200; Tristan, PEP);
  many addresses refuse our tools. Evidence: `check-CGc`. S. Newcomer.
- **A.13 The note that a website is a history page is dropped by the build,** so the reader sees only the address
  (`hepgraph/atlas/build.py`). Evidence: `check-CGc`. S. Newcomer.
- **A.14 Detectors without a 3D model:** 126 of 455 (147 of 410 before); HERA-B, HADES, A1, UA2 and others were handed back
  because no source prints an overall size. Evidence: coverage-gaps 9, the outline batches' reports. L. Physicist.
- **A.15 A third of detector records held no sourced number** (129 of 410; ALPHA, AEgIS, A1). Evidence: coverage-gaps 10. L.
  Physicist.
- **A.16 About 85 experiments have no key number of their own** though a detector or result of theirs has one. Evidence:
  `build-CGe`. M. Newcomer.
- **A.17 108 results have no key number,** and some limits give only a mass range (CDEX-1, IGEX, PICO-60), because the
  abstract has none. Evidence: `check-CGf`. M. Physicist.
- **A.18 Half the experiments have no technical paper or design report** (213 of 413; SNO, KamLAND, CDF). Evidence:
  coverage-gaps 13. L. Physicist.
- **A.19 E821 and ALPHA have no 3D model.** Evidence: coverage-gaps 16, `check-CGg`. M. Physicist.
- **A.20 One in ten plot points rests on the Particle Data Group's table,** not the experiment's paper (66 of 629, and nine of the
  restored double-beta points); each says so. Evidence: physicist-sample 11, `check-PB`. M. Physicist.
- **A.21 217 DUNE membership quotes cannot be re-checked** (`data/atlas/memberships/dune.json`; the page refuses our tools
  with 403). Evidence: stale-sources 4. S. Physicist. State: needs the owner's decision (question 9).
- **A.22 1,709 quotes could not be fetched for the offline check** (1,111 with no stored copy, the rest refused).
  Evidence: stale-sources 5. M. Physicist, maintainer.
- **A.23 Weak searches left:** "black hole", "newest experiments", "heaviest particle" give a partial list with its notice.
  Evidence: `check-SQ`. S. Newcomer.
- **A.24 On a phone a tour's card covers most of a plot** until "Hide text" is pressed. Evidence: `check-T1`, `check-T2`,
  `check-T3`. S. Every phone reader.
- **A.25 The underground chart's labels are crowded on a phone** (SURF and Baksan, CJPL-II and SNOLAB; JUNO and Y2L
  coincide). Evidence: `check-SH`. S. Physicist.
- **A.26 LIGO, Virgo and KAGRA use the dish icon.** Evidence: `check-CGi`. S. Newcomer.

### Rank 4: new things and upkeep

- **A.27 More than half the topics have no plot** (28 of 49; QCD, hadron structure and cosmic rays first). Evidence:
  coverage-gaps 20. L. Student, physicist.
- **A.28 The HEP Graph screen has no automatic test in CI,** and its database tests are skipped there
  (`.github/workflows/checks.yml`). Evidence: hepgraph-map 7. M. Maintainer.
- **A.29 Several HEP Graph documents describe a removed design** (`docs/ARCHITECTURE.md`, `GRAPH_OPERATIONS.md`,
  `SECURITY_REVIEW.md`), and `README.md` line 34 says the deployed graph has no adviser records while the page describes them.
  Evidence: hepgraph-map 8, `check-HG1`. M. Maintainer.
- **A.30 The container recipe installs no database driver** (`Dockerfile`). Evidence: hepgraph-map 9. S. Maintainer.
- **A.31 The front end carries warm-up code for the removed live mode** (`static/app.js` 207-265). Evidence: hepgraph-map 10. S.
  Maintainer.
- **A.32 Most source records were never link-checked** (3,573 of 5,411). Evidence: stale-sources 8 (extends 1.23). M. Maintainer.
- **A.33 Failed links without an archived copy** (16 before `wp/RS1` added six), and no record has a content hash. Evidence:
  stale-sources 10. S. Maintainer.
- **A.34 Quotes from ADONE and CDHS rest on archived copies our tools cannot open.** Evidence: stale-sources 11. S. Maintainer.
- **A.35 The model format has no micrometre, foot or rectangular frustum** (CONNIE's sensors, Homestake's record size, SHiP).
  Evidence: `check-N4`, `check-H3`, `check-H5`. S. Physicist.
- **A.36 The axion plot is near its size test:** the test measures indented JSON (about 119 of 120 kB), the shipped file is 86 kB.
  Evidence: `check-PB`. S. Maintainer.
- **A.37 ~~"Export image on a view" fails in the main browser suite~~** Closed by `wp/FX`: the check returned to the globe
  by emptying the hash, which a view with a path address ignores; it now uses the view's Back button. Evidence: `check-CG2`.

## Questions for the owner

Decisions an agent asked for that nobody answered, or that only you can give.

1. **Builders' shorthand in record notes.** About 140 notes still say "integrator", "this stream" or "the
   brief", and about 1,300 strings name records by id ("detector:x"). No page was found showing them, but
   they ship in the data files. Options: clean them in a data pass; translate ids to names when a note is
   shown; leave them as maintainers' notes.
2. **Curves that exist only on HEPData.** hepdata.net refuses automated reading (early attempts to get past that
   were stopped: worklog, section 7), so three sets of curves
   (STEREO, MiniBooNE) are not entered and one panel is short. Options: you download those tables by hand
   and we cite them as fetched by a person; you ask HEPData whether our reader may fetch them; the curves
   stay missing and the page says why (today).
3. **Papers and design reports we could not open.** CERN's document server, some publishers and the HAL
   archive refuse automated reading (ATLAS and LHCb design reports, IMB 1983, ADMX 1998, Bugey-3, CDHS,
   CCFR). Options: you put the PDFs in the shared cache and we quote from them; for an old paper, allow a
   quote from its abstract as the open index OpenAlex holds it; leave these parts and points out (today).
4. **Real devices.** Nothing was tried on a real phone, a computer with a graphics card, in Safari or
   Firefox, with a screen reader, or in a headset. Options: allow WebKit and Firefox to be installed in the build machine; try a short
   checklist yourself on your own devices; leave it untested and say so (today). Headset mode stays
   unbuilt unless you can test it.
5. **"Over 5,500 members."** Should a card say "over" or "about" when the source does (item 1.11), or keep
   the bare number with "≈" on round hundreds (today)?
6. **One old commit subject begins with a product's name** (`git log -1 --format=%s f2a086d9`). The house
   rules allow no such name outside the attribution lines, and they also forbid rewriting history.
   Options: leave it (today); allow one rewrite before the final bundle.
7. **Nine stray scratch folders at the root of the build machine's disk** (`/F2-scratch`, `/P7-scratch`,
   `/R8-scratch`, `/S1c-scratch`, `/S3d-scratch`, `/S5b-scratch`, `/S5e-scratch`, `/S5f-scratch`,
   `/S9a-scratch`; copies of fetched papers and small scripts). Agents were refused permission to remove
   them. Options: you delete them; you allow an agent to.
8. **A short address for the SNOLAB ride.** Should `/atlas/view/shaft/snolab` lead to the ride (item
   2.14), or is the full address enough?
9. **DUNE's 217 membership quotes** (item A.21). The official page answers a reader but refuses our tools.
   Options: you approve reading the Internet Archive's copy; someone finds another openly served official
   list; the quotes stay, labelled as not re-checked (today).

10. **May the live HEP Graph database be read?** Twelve ideas (see "Close-out") need it, and the work was told not to
    contact it. Options: read-only access for an agent; you run the queries; leave the ideas out (today).
11. **The unfinished branches.** 24 packages and two pages were saved as they stood when you stopped the work, unchecked.
    Options: finish them; keep the branches as they are (today); drop them.
12. **A fifth address key for the vertex-detector tool** (`vx5`, the momentum the cursor stands at). Its checker asks for
    it; the tools' brief allows four. It matters only if the page is built.
13. **The wording at the top of a ground-array walk.** "You are among the stations" is untrue 14.7 km above them.
    Suggested: "You are above the stations".
14. **README against About.** README line 34 says the deployed HEP Graph has no adviser records, while About and Family
    map describe them. Which is true?
15. **The slowly turning globe** (item 3.15). It keeps one processor core busy on the first screen. Keep it, or let it
    stop?

Decided by the orchestrator in your place; say so if you would decide otherwise: the three.js warning is
accepted (item 3.5); on a phone the card keeps the order status, numbers, bar, sentence, which puts the
sentence below the first screen on most records; a detector's panel does not show the note about a second
published size, which stays on the model page; on maps, "Follow the proton" and the legend start open;
the sterile-neutrino electron panel's minimum was lowered from 14 points to 11; Daya Bay, the ESSnuSB far
detector and Jinping count as whole detectors in the outline count (128 with them, 125 without).

## Landing review, 25 December

Findings of the one review round (flagship models and 3D screens) that are not wrong facts, broken pages or
unreadable. Open. One line each: where, what, evidence, size.

- `data/atlas/models/cms.json`, not_drawn: the shielding round the forward calorimeters (40 cm steel, 40 cm concrete, 5 cm polyethylene) is neither drawn nor listed. Evidence: CMS paper section 5.4, page 146, figure 7.47. Size S.
- `data/atlas/models/cms.json`, outer HCAL: the printed radial distance 4.07 m is the outer face of the middle ring and the inner face of rings 1 and 2, and no note says so. Evidence: CMS paper section 5.3, pages 138 and 139. Size S.
- `data/atlas/models/cms.json`, hcal-barrel dims.r_in (1.77 m): no note that figure 7.47 labels 1.930 m for the bottom of the HB box. Evidence: CMS paper figure 7.47, page 198, and page 122. Size S.
- Walk inside a model (CMS, LZ): a part selected before the walk leaves all others faded, a see-through haze in which the selection is hard to make out. Evidence: /atlas/view/model/cms, choose the forward calorimeter, then walk in; clear with nothing selected. Size S.
- `data/atlas/models/lz.json`, line above the picture: begins "From the 2017 design report." without saying that it is about the water tank's size. Evidence: /atlas/view/model/lz, first screen. Size S.
- `data/atlas/models/super-kamiokande.json`, not_drawn "Rock cavern": says the paper gives no cavern dimensions; figure 40 labels one outline 4000 cm by 4200 cm without saying whether it is tank or rock. Evidence: Nucl. Instrum. Meth. A 501, page 452. Size S.
- ATLAS model at 360x780, "Cut open" off: about six long black lines on the closed outer muon barrel, apparently barrel toroid coil edges showing through (cause not traced; try tighter camera near and far planes or less depth bias on edge lines); evidence: seen at 360 wide, not at 1440 or 1920; size: small.
- IceCube model, DeepCore layer: the text reads as if DeepCore were its eight strings only; add that it also uses the seven standard strings around them, drawn with the main array; evidence: arXiv:1612.05093, section 1.1.2; size: one sentence.
- Walk-in view of string arrays (IceCube): says "You are facing the In-ice array, 78 primary strings" while the viewer is inside the array, at 0, 30 and 60 on the slider, with a capital mid-sentence; say "You are inside the in-ice array" within its outline and depth range and lower-case the first letter; evidence: walk-in screenshots at 1440; size: small code change.
- ALICE model, `l3-magnet`: the yoke and coil are eight-sided but drawn round, and only a closed source note says so; say it in `what` (or draw an octagon). Evidence: JINST 3 S08002, section 2.3.1 ("octagonal aluminium coil", "octagonal steel flux return yoke"). Size: small (wording) or medium (octagon shape).
- ALICE model, `tof`: the barrel is drawn as a whole ring and nothing says three of its 90 modules were left out in front of PHOS; add the sentence to `what`. Evidence: JINST 3 S08002, section 3.4.2. Size: small.
- JUNO model, `large-sensors`: the 20-inch sensors are drawn on the frame, their faces really sit about 0.8 m further in, and only a note on `unit_d` says so; say it in `what`. Evidence: arXiv:2104.02565, section 3.2.1 (1.42 m water buffer). Size: small.
- JUNO model, configuration and `not_drawn`: "The sphere is taken to sit in the middle of the water pool" could cite the printed depth of the centre (22.25 m below the hall floor), and the experimental hall is missing from `not_drawn`. Evidence: arXiv:2104.02565, section 1.2 (floor -430.5 m, dome -403.5 m, centre -452.75 m). Size: small.
- JUNO model, `large-sensors` parts list: the row reads "17596 (4939 dynode-PMTs + 12657 MCP-PMTs)", jargon with no thousands separator that wraps; give a written count "17,596" sourced from arXiv:2511.14590, section 2.1. Evidence: parts list at 1440 and 1920 wide. Size: small.
- LHCb model, "Walk along the beam" (`walkPlace` in static/atlas/js/model3d/scene.js, `whereWords`/`walkText` in describe.js): "You are facing the tracking stations T1 to T3" (halfway: "facing the muon station M3") names the part at the point looked at while other parts stand in front of it; say "looking towards" for beam walks, leaving decision 49's slider wording otherwise. Evidence: shots/FR4/lhcb-1440-3walk.png, -3walk50.png. Size: small.
- LHCb parts list, M1 to M5: rows say "half-width 480 cm" beside calorimeters given by full width, so M2 (9.6 m wide) reads narrower than the HCAL (8.4 m); show the full width in the row, keep the printed half-width in the panel. Evidence: shots/FR4/lhcb-1440-1first.png; JINST 3 S08005 table 6.5 gives one quadrant. Size: small.
- Pierre Auger model, not_drawn "Buried muon detectors (AMIGA)" (data/atlas/models/pierre-auger-observatory.json): the reason could also give what the paper prints (modules 2 x 10 m2 + 2 x 5 m2, 5 m of sideways clearance from the tank), leaving only their arrangement to the drawing. Evidence: arXiv:1502.01323, caption of figure 53 (PDF page 75). Size: small.

### Activities

Screen review of fire, shaft, powers, the rides and the activities list: the findings that are wording,
layout or looks. Pictures named are in the review's screenshot folder. All Open.

- Fire a particle at 360x780 (`/atlas/view/fire/cms`, `/atlas`): the first screenful is the form; the Fire button (y=713) is partly under the bottom bar and the picture starts at y=904. Put the picture first and tighten the controls. Evidence: firecms-phone.png. S
- Fire a particle, all sizes: nothing beside the picture says which coloured ring stopped the particle; the colour key is the parts list further down (y=2542 on a phone). Add a one-line key under the picture and "Press a ring to see what it is". Evidence: fire-cms-20.png. S
- Rides (`/atlas/view/ride/lbnf` and "Other rides"): DUNE and the other experiment names are missing from rows, title and picture; the ride picker is a folded line at the bottom; the proton page does not say there are neutrino rides. Evidence: picker text "A neutrino, Fermilab → SURF"; y=1843 on a phone. S
- Neutrino rides, stops 1 and 4: record text shown as page text (decay volume, off-axis, mrad, wide band, m.w.e., "high-power production target") with no explanation; "the section view of this beam" is not a link (ride.js, "What this leaves out"). Evidence: ride-nova-laptop-full.png, ride-dune-laptop-full.png. S
- Powers of ten, Cavern stop, "Where these numbers come from": the record id "(src:cms-official-civil-engineering-page)" is printed twice (data/atlas/models/powers-of-ten.json, the cavern width and height notes). Evidence: press key 3 and open the sources. S
- Proton ride, Booster stop (`/atlas/view/ride/lhc`): the 157 m ring is drawn over itself because a stretch is SEEN_M + 260 m long (ride-3d.js build() and placeFrames()); limit a closed ring to one lap. Evidence: ridelhc-stop2.png. S
- Proton ride map strip: the LHC ring's line runs through the word "ATLAS" (ride.js, the collision label); at the collision stop there is no real close-up around Point 1 (the close-up that repeated the whole chain's map is now left out). Evidence: ridelhc-map5.png. S
- Neutrino rides, section picture: "Depth stretched ×N" sits on the frame's bottom border (crowded under "100 km along" on a phone); "The trip is this" in the small Earth does not read as a sentence. Evidence: ride-nova-phone.png, ride-dune-phone.png. S
- Activities list (`/atlas/view/activities`): eight text boxes, no pictures, rows of five and three on a projector. Give each card a small drawing and a 4 by 2 grid. Evidence: activities-laptop.png, activities-projector.png. M
- Fire a particle: the Detector picker is an unstyled browser control (static/atlas/model3d.css, .fp-detector select); "Your tracks" heads nothing before the first shot. Evidence: firecms-laptop.png, firecms-projector.png. S
- Fire a particle, parts list (`/atlas/view/fire/cms`, `/atlas`): each row now names its quantity in full, but inner radii and inner diameters still alternate and the units still mix cm, mm and m ("4550 mm", "7.100 m"); show one quantity in one unit. Evidence: fire-cms-20-full-full.png. S
- Fire a particle: a positive muon's track title does not add "(antimuon)", as a positive electron's now says "Positron" (views/fire.js, trackName). Evidence: words under "Your tracks". S

### What a detector sees, discoveries, tours and saved pictures

One line each: where; what; evidence; size (S under an hour, M a few hours). From the screen review of the landed tree (screenshots were on the build machine).

- `view/sees/*` at 360x780; no part of the picture is in the first screen, and a chosen event plays below the fold: put the stage after the notice and scroll to it on Play; picture starts 850-920 px down (`sees.js`, `sees.css`); M.
- `view/sees/*` at 1440x900; about 490 px of heading and controls above the picture cut off the later track and the foot of the array and tank: controls beside the stage from 1000 px; `sees.css`; M.
- `view/design` at 360x780; the drawing is about two screens down, so adding or moving a layer shows no change: drawing under the notice, shorter intro; starts near 1400 of 4068 px; M.
- `view/model/*` time-lapse; parts not yet installed are struck through like hidden or cancelled ones: muted text without the strike; `model3d.css` `.m3-row.is-hidden`; S.
- `view/discovery/higgs` projector theme at 1920x1080; page capped at 1100 px, plot lettering about 14 px, explanation taller than the plot: wider cap, fold the explanation; `discovery.css`; S.
- `view/discovery` with no name; 404 reading 'no discovery called ""' with no link to the Higgs one: open `higgs` by default; `discovery.js`, `pages.py`; S.
- `view/discovery/higgs` with No Higgs; "Chance of 43 or more from background alone: about an even chance or more." does not parse: "Background alone gives 43 or more at least half the time."; `discovery.js`; S.
- `tour/cms-from-the-inside-out?present=1` at 1920x1080; the 3D picture gets about 37% of the width beside a second card and the parts list: hide them when presenting; `tours.css`, `model3d.css`; M.
- `tour/what-stops-a-particle` steps 1-6; the same map while the text explains CMS layers: give each step a view of the CMS model with that layer; tour record; M.
- `tour/what-stops-a-particle` step 7; caption says compare with an electron but the page opens on Muon, and the Detector select is unstyled: preset Electron, style the select; tour record, fire page CSS; S.
- CMS record card; "12500 t" has no digit grouping; `tour-wha-j-6` panel; S.
- Poster of `view/model/cms` and `view/sees/super-kamiokande`; only the person is labelled (over the bus), no bus or building label, no scale for the tank: draw the on-screen labels and a scale bar; `export-poster.js`, `model3d/scene.js`, `sees.js`; M.
- Poster of a model; could state "As of the 2008 detector paper" where the year used to be (the note under the picture already says so); `export-poster.js`; S.
- Poster of `view/sees/*`; prints the internal code (`muon.side.1`, `track.a.1`) where the page says "Made-up event number 1": use the names in CHOICES; `sees.js`; S.
- Poster of `view/design`; the source prints as a note and "Sources" shows the fallback line: accept "Source for ...:" in SOURCE_LINE or change the note; `export-poster.js`, `design.js`; S.

### 3D pages

Screen review of the 3D pages (the findings not fixed in the one round; screenshots were in the
reviewer's scratch folder, named here as evidence).

- `views/model.js`, `model3d.css` (a model at 360x780, walking): the walk's slider is off the screen, below three rows of buttons; put it under the picture and hide the disabled buttons. Evidence: x-cms-phone-walkpressed.png. Size: small.
- `views/room.js`, `model3d.css` (a room, all sizes): the ratio sentence is below the first screen and the buttons are cut by the bottom bar; say the ratio in the lead and lower the stage about 60 px. Evidence: room-cms_super-kamiokande-laptop-first.png. Size: small.
- `model3d/scene.js` (model/antares, all sizes): the first picture is almost empty and nothing names the sea surface or the 2 km gap; label the surface, mark the depth, offer "Go to this part". Evidence: antares-laptop-first.png. Size: medium.
- `views/models-list.js` (view/models): a gallery of 3D detectors with no picture; draw small ones for the layered models and an icon per shape for outlines. Evidence: gallery-phone-first.png. Size: large.
- `views/models-list.js` (view/models): the filter searches the outlines only, so "cms" shows "0 of 251"; one filter over both groups with a "no match" sentence. Evidence: g-laptop-cms.png. Size: small.
- `views/model.js`, `views/room.js` (all sizes): the button reads "Cut open" while cut; change the words with the state. Evidence: aleph-laptop-first.png. Size: small.
- `hepgraph/atlas/models.py` or `model3d/layer-list.js` (array panels: veritas, H.E.S.S., IceCube): repeated "Positions: 1 published position" rows and a note about map projections; merge the rows, move the note to "Inputs and method". Evidence: r-h-e-s-s_icetop-phone-part.png. Size: small.
- `hepgraph/atlas/models.py` (model/hyper-kamiokande and other upright cylinders): the panel calls the vertical size "Length" where the page says "tall"; label it "Height". Evidence: x-hyper-kamiokande-phone-panel.png. Size: small.
- `views/model.js` startFlat (no WebGL): the lead still says "Drag to turn it". Evidence: flat-model_aleph-laptop.png. Size: small.
- `model3d/describe.js`, `model3d/layer-list.js` (one-part models): "1 part, 1 with sourced sizes", "Parts, from the inside out" and previous/next buttons for one row. Evidence: aleph-laptop-first.png. Size: small.
- `views/room-layout.js` subjectName (room/h-e-s-s,icetop): "IceTop (its IceTop surface stations)" repeats the name. Evidence: room-h-e-s-s_icetop-phone-p1.png. Size: small.

## Round 2 merge, 25 December

What the checkers of the merged branches left open (`wp/BND` to `wp/HG2`, and `wp/LOE`). One line each: where, what, evidence, size.

### Things to do

- `view/agree`, `view/agree/muon-g-2`, `view/agree/neutrino-mixing`: these short addresses answer 404 (the site's links use the full ones); send them to the plot's first panel. Evidence: check of `wp/AGR`. S.
- `view/find-particle`: check that the deployed host serves `static/atlas/events/*.gz` as raw gzip, with no `Content-Encoding`. Evidence: check of `wp/OPD`. S.
- `view/supernova-1987a`: the Kamiokande paper's abstract (Phys. Rev. Lett. 58, 1490) answered 403, so its time and ±1 minute rest on the existing source record. Evidence: check of `wp/SNV`. S.
- `view/decay-check`: the particle board and the set questions of the ideas list are not built. Evidence: check of `wp/DEC`. M.
- `view/frontier`: SNO+, DARWIN and DarkSide-20k stay "not stated". Evidence: check of `wp/NXT`. S.
- `view/kit`: many BibTeX entries have no authors, because the Atlas holds none; the page says so. Evidence: check of `wp/KIT`. M.
- `view/baseline`: every reactor experiment is placed at one typical energy, 3 MeV, and ESSnuSB at the computed middle of a published range (both labelled); give each its own printed energy where one exists. Evidence: check of `wp/LOE`. S.
- `tests/browser_atlas_first_load.cjs`, "a map left before it arrives": it waits a fixed 1.5 s and fails on a loaded machine with correct behaviour; wait for the state. Evidence: check of `wp/LOE`. S.
- `view/fire`: KATRIN and Pierre Auger do not offer "Fire a particle"; each needs its own particles and picture. Evidence: check of `wp/FP2`. M.
- Time-lapse: LZ, Super-Kamiokande, Pierre Auger and DUNE have none (too few dated parts found for the first three; DUNE not researched). Evidence: check of `wp/TL2`. M.
- `tests/browser_atlas.cjs`, "Export image on a view": its last step sets an empty hash on an address that has none, so it never returns to the globe. Evidence: check of `wp/KIT`. S.

### Layered detectors

- Gallery cards of Daya Bay and CDF: they show the size of the drawn part (the water pool; 6.4 m by 8.14 m) with no note that it is not the whole detector (CDF: about 16 m by 12 m). Evidence: checks of `wp/LD2`, `wp/LD5`. S.
- Daya Bay's gamma catcher is called "target volume": the model format has no closer role. Evidence: check of `wp/LD2`. S.
- KamLAND's parts list reads "1879" with no comma, from the detector record. Evidence: check of `wp/LD1`. S.
- Belle II's "about 7.04 m" length is a sum made here (4.4 m barrel yoke and two 1.321 m end yokes, taken to touch); a reviewer should confirm it. Evidence: check of `wp/LD4`. S.

### Discoveries and plots

- Neutrino oscillation checkpoints: IMB has no printed ratio in a readable source, and Kamiokande's 0.60 is quoted from a 1996 review. Evidence: check of `wp/DS3`. S, with journal access.
- `plot/top-mass`: CDF 2012 is lepton and jets only but has a full-size mark; the 2022 to 2025 marks have no printed names at 1440 px. Evidence: check of `wp/PL2`. S.
- `plot/bs-to-mumu`: the 2020 combination of ATLAS, CMS and LHCb is a conference note, which the format cannot cite, so it is listed as not drawn. Evidence: check of `wp/PL3`. S.
- `plot/muon-to-e-gamma`: ten of the 14 marks of the second panel, and the 1980 and 1983 limits, rest on the Particle Data Group's listing; the name "MEG II 2025" touches an arrow tip at 1440 px. Evidence: check of `wp/PL4`. S to M.
- `plot/neutron-lifetime` at 360 px: the 2024 UCNτ and J-PARC marks partly overlap; the table lists both. Evidence: check of `wp/PL1`. S.
- `plot/strong-coupling`: NNPDF 2018 and ABM11 stay filled, because no text was found that says a later paper replaces them. Evidence: check of `wp/PL6`. S.
- `topic/b-physics` opens with the Bs plot; the angle β, which also asked for it, heads CP violation only, since a topic shows one plot. Evidence: the merge of `wp/PL5`. S.

### HEP Graph

- The example search: after deployment, press it once on the live site; if a person is missing or there is no route, change the pair in `static/index.html` and `tests/browser_database.cjs`. Evidence: check of `wp/HG2`. S.
- The person chosen in Lineage is not in the address. Evidence: check of `wp/HG2`. S.
- The "Atlas" link in the header sits too high and is underlined (`static/styles.css`). Evidence: check of `wp/HG1`. S.
- README line 34 says the deployed graph has no certified doctoral overlay, while About and Family map describe adviser records: the owner should confirm which is true. Evidence: check of `wp/HG1`. S.
- `tests/browser_database.cjs` is not run by CI. Evidence: checks of `wp/HG1`, `wp/HG2`. S.
- ~~`views/host.js` show() (every view): when a slow view finishes opening, focus moves to its title even if the reader has meanwhile opened the header's Menu, which shuts it; move focus only when the reader has not moved it since the view was asked for. Evidence: the tours3d check "poster: any view with Save image" failed twice on a loaded machine, with and without this round's changes. Size: small.~~ Done on `wp/I5`: the title takes focus only when the reader has not moved it, and never from a tour's card (main suite, "a view that opens slowly").

## Close-out, 26 December

What was left when the owner stopped the rounds. The [worklog](2026-12-walk-in.md), section 6, says how each branch
ended.

### Faults and upkeep

- `view/model/pierre-auger-observatory` and the other ground arrays, end of the walk: the line still says "You are among the stations" though the eye is about 14.7 km above the array (`model3d/describe.js`, `model3d/scene.js`). Evidence: check of `wp/FX3`. S. Physicist.
- Browser suites, "reduced motion: nothing moves": the check counts the site's own 0.01 ms transitions, so it can fail by chance. It failed in the cosmic-ray and neutron-dipole suites in the last full run (both corrected and checked in `wp/FX4`, `249ecdc5`). 19 other suites have the same bare line (`grep -n getAnimations tests/*.cjs`); `browser_atlas_solar_neutrinos_three.cjs` shows the cure: ignore animations of 1 ms or less. S. Maintainer.
- Search: "has dark matter been seen" opens the recoils tool on Enter, not the limits plot. Evidence: check of `wp/I8`. S. Newcomer.
- `view/flavour-reach`: the model reaches 1289 TeV for a muon into three electrons, the review prints 1800 TeV, and the reason is not known (decision 65; the page says so). Evidence: check of `wp/FLV`. M. Physicist.
- Four papers have two source records each, one for the abstract and one for the PDF (arXiv 2002.02967, 2512.20294, 1207.7214, 1102.0208). Evidence: check of `wp/I7`. S. Maintainer.
- The twelve layered models and the activity pages added after 25 December have had no review round on screenshots, only their own builder and checker. M. Physicist.
- The check of every quote was last run on 25 December, before round 2 (`scripts/atlas_quote_check.py`). S to run. Physicist.

### Twelve tools that need only a page

Data file, validator rule, calculation, tests and design note are done and checked; no page. Each needs the page, its
browser suite and a merge. M each. Helps: physicist, student.
What every tool page must have, and the reserved names, are in [walk-in/TOOLS_BRIEF.md](walk-in/TOOLS_BRIEF.md).

| Branch | Tool | Address and keys kept for it |
|---|---|---|
| `wp/OBX` | choose your cut blind, then open the box | `open-the-box/bs-mumu`, ob1 to ob4 |
| `wp/MDB` | when more data stops helping (a page is begun on `wip/MDB-page`) | `more-data-or-better-background`, md1 to md4 |
| `wp/LEE` | how surprising is a bump when you looked everywhere | `look-elsewhere`, lk1 to lk4 |
| `wp/ABC` | predict a background from control regions | `abcd`, ab1 to ab4 |
| `wp/PHS` | how much light do you need | `light-yield`, ly1 to ly4 |
| `wp/VTX` | a vertex detector's first layers | `vertex-layers`, vx1 to vx4 (question 12) |
| `wp/LAR` | keep the argon clean | `argon-purity`, ap1 to ap4 |
| `wp/CAL` | what limits an electromagnetic calorimeter | `calorimeter`, ca1 to ca4 |
| `wp/DIP` | one dipole operator, four experiments (a page is begun on `wip/DIP-page`) | `dipole`, do1 to do4 |
| `wp/STU` | move S and T in the electroweak fit | `s-t`, sx1 to sx3 |
| `wp/AXM` | is this axion model excluded | `axion-model`, am1 to am4 |
| `wp/HPO` | the Higgs portal and dark matter | `higgs-portal`, hp1 to hp3 |

Ontology amendments A68 to A79 are kept for them, in this order. A new page reads plot files through `filledBundle`,
and a new check in `hepgraph/atlas/models.py` needs a unique name and a row in `_AS_WRITTEN`.

### Packages stopped before they were finished

Unchecked, all cut from the round 2 tree `707688cd`, so each needs the round 3 tree merged in first. M each.
Their briefs are in [walk-in/STOPPED_PACKAGES.md](walk-in/STOPPED_PACKAGES.md).

- Fire a particle: `wp/FP3a` (ALEPH, Belle II, CDF, D0, STAR), `wp/FP3b` (SNO, KamLAND, Borexino, Daya Bay, Hyper-Kamiokande), `wp/FP3c` (XENONnT, MicroBooNE).
- `wp/SE3`: what the detector sees, six more. Leave its generated files out (commit `332784e1`).
- `wp/TL3`: time-lapse for Belle II and Borexino.
- Layered models: `wp/LD7` (AMS-02, Fermi-LAT), `wp/LD8` (UA1, Gargamelle), `wp/LD9` (BaBar, H1), `wp/LD10` (muon g-2 ring, Mu2e), `wp/LD11` (CUORE, LEGEND-200), `wp/LD12` (ICARUS T600; ND280 not begun).
- Discovery data without a page: `wp/DS5` (tau neutrinos at OPERA), `wp/DS6` (θ13), `wp/DS7` (Higgs to bottom quarks).
- Plots: `wp/PL13` (Hubble constant), `wp/PL14` (dark energy), `wp/PL15` (matter against antimatter), `wp/PL16` (end of the cosmic-ray spectrum), `wp/PL17` (astrophysical neutrinos), `wp/PL18` (coherent scattering), `wp/PL19` (jet quenching), `wp/PL20` (Z′ mass limit), `wp/PL21` (supernova background neutrinos), `wp/PL22` (Higgs to invisible). Highest-energy photons (`wp/PL23`) was not begun.

### Ideas not built

The full texts are in [walk-in/IDEAS_ROUND2.md](walk-in/IDEAS_ROUND2.md), [walk-in/IDEAS_ROUND3.md](walk-in/IDEAS_ROUND3.md) and [walk-in/IDEAS_ROUND4.md](walk-in/IDEAS_ROUND4.md). The owner's test applies to each: the visitor changes a real quantity
and sees the physics respond.

**From the first ideas pass (letters S and N there):**

- S3: one question, several kinds of detector: how the methods differ. L.
- S7: a detector family through time, for example XENON10 to XENONnT. M.
- N2: what is passing through you right now. M.
- N4: every link shows its own picture. M.
- N5: stand a detector next to something you know. M.
- N6: which particle was it? Ten flashes to name. S.
- N8: the particles, and the machines that found them. M.
- N9: what is near me? M.
- N10: ten questions everyone asks, each answered by a picture. M.
- "Start here" (N1) and the classroom ideas (T1 to T10) are out of scope since decision 64.

**From the second pass:**

- P8: how much of the rare-kaon prediction is really |Vcb|? S.

**From the third pass, none of them started:**

- A4: can a background explain the MiniBooNE excess? M.
- A5: fit a peak on real CMS upsilons. M.
- A6: how much xenon to keep: XENON1T's fiducial volume. M.
- A8: calibrate the muon momentum on real Z bosons. M.
- I5: trigger dead time. M.
- I6: radiation damage in a silicon sensor. M.
- I7: two hundred collisions at once, separated by place and time. M.
- I8: choose a detector's radius and field for jets. S.
- T3: which Wilson coefficient? R(K), R(K*) and Bs to two muons together. M.
- T4: neutrino interactions beyond the Standard Model. M.
- T6: from three couplings to a proton lifetime. M.
- T8: new physics in the K to πνν plane. S.

**Held, because they need the live HEP Graph database (question 10):**

- Second pass. P9: who can review this proposal without a conflict of interest. P10: is particle physics really four handshakes wide. G9: how independent are two competing results. G10: does a connection survive stricter rules. U9: which institutions work on the fields I am weighing. U10: how much of particle physics is large teams.
- Third pass. A9: did the same people measure it twice. A10: what "four steps apart" means. I9: who carried the technique on. I10: what a 3000-author paper does to the graph. T9: are these determinations independent. T10: how connected is theory.

**From the owner's own list:** plots for instrumentation, detector research, dark photons, long-lived particles and heavy
neutral leptons; the shaft ride beyond 19 laboratories (item A.10: most places have no published muon flux); headset mode.
