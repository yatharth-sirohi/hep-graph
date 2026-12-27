> Copied on 26 December 2026 from the build's working notes (design/TOOLS_BRIEF.md), written between 24 and 26 December 2026.
> The brief every tool page follows, with the reserved addresses, address keys and amendment numbers. The audience is physics undergraduates and graduate students. Which ideas were built is in the [worklog](../2026-12-walk-in.md), section 6, and in the close-out section of the [backlog](../BACKLOG.md). `<not-in-repository>/` stands for a helper script of the build that is not in the repository.

# Brief for the "change a quantity, see the physics respond" tools (round 2, from 25 December)

## Who it is for, in the owner's words
"HEP Atlas is for undergraduates and graduate students in physics, not school classes. Stay readable for a
newcomer, but stop building classroom material (worksheets, lesson plans, class activities, 'start here' paths)."

"Judge every idea by this: the visitor changes a real quantity and sees the physics respond, using published
numbers with sources. Explaining is secondary to doing."

"Each tool should let the visitor download its numbers with sources."

Standing rules (unchanged): every number has a fetched source with a verbatim quote and locator; never Wikipedia;
never contact inspirehep.net; hepdata.net is never fetched; anything illustrative (a simplified path, a made-up
event) says so on screen and states its simplifications; no push, no deploy; a different agent checks each piece.

## What every tool page must have
1. **A real quantity to change.** One to four controls with units (native range, number or select inputs; every
   control works by keyboard; a visible value with its unit). The picture and the numbers respond at once.
   Start the page in the PUBLISHED case: the inputs of a real experiment or paper, so the first thing the visitor
   sees is a published number reproduced, with its source one click away.
2. **Published numbers with sources.** Every constant, default input and comparison value sits in a data file
   (`data/atlas/models/<tool>.json`, the way `discovery-higgs.json`, `shaft-ride.json` and `powers-of-ten.json`
   do: read `hepgraph/atlas/models.py` for how such non-detector files are validated and bundled, and follow it),
   each with `sources`, a verbatim `quote` and a `locator`. Nothing typed into the JavaScript. Fetch through the
   project's cached fetcher (`$HEP_ATLAS_CACHE`); reuse sources the Atlas already holds where they print the number.
3. **"Download the numbers".** A button that saves what is on screen as CSV: the visitor's inputs, the computed
   outputs, and every published value used, each row with its source id, paper reference and quote; plus the
   sources as a citation list and BibTeX. Reuse the plot page's download code (`views/plot.js` and its helpers for
   CSV, citation and BibTeX) rather than writing a second exporter. Test the file's content.
4. **The method in two lines.** The formula in symbols and in plain words, with the source of anything that is
   not first-year physics (the Particle Data Group's reviews are the usual source). An open "What this leaves out"
   list on the page. If anything drawn is made up or simplified, a visible badge says so.
5. **The usual page furniture.** A table as the text alternative; reduced motion steps instead of animating;
   works at 360x780; Save image through Menu; the state lives in the address so a link reproduces the page.
6. **Loaded only when opened.** One view module `static/atlas/js/views/<name>.js`, a pure helper
   `views/<name>-model.js` (all the physics; testable in Node), its own stylesheet, and ONE small hook each in
   `views/registry.js` (declare `readsYear`), `state.js` (your address keys), `loader.js` (your bundle, if any),
   `hepgraph/atlas/pages.py` (title and description for the page) and one row in `views/activity-rows.js`.
   The first screen's download must not grow (`tests/browser_atlas_first_load.cjs` forbids new start-up files).
7. **Tests.** Python tests for the data file and its validation; Node tests of the model with hand-worked values,
   including that the published case reproduces the published number within a stated tolerance; a small browser
   suite `tests/browser_atlas_<name>.cjs` (these pages are not 3D: run it with `bash <not-in-repository>/suite.sh PORT <suite>`):
   keyboard only, phone, axe, the address restores the state, the downloaded CSV has the expected rows.
   Tests that click Save image reach it through Menu (`clickMenu` in `tests/browser_support/atlas_shell.cjs`).

## Names reserved for each tool (do not use another tool's)
| package | address | address keys | amendment number (if the format changes) |
|---|---|---|---|
| LIM set a proton-lifetime limit | /atlas/view/set-limit | lm1..lm6 | A40 |
| AGR do these measurements agree | /atlas/view/agree/<plot>/<panel> | ag1..ag4 | A41 |
| OPD find a particle in real collision data | /atlas/view/find-particle | od1..od6 | A42 |
| BND bend a track | /atlas/view/bend | bt1..bt5 | A43 |
| LOE why each neutrino experiment sits where it does | /atlas/view/baseline | le1..le5 | A44 |
| ERR what the plus-or-minus is made of | /atlas/view/error-budget/<slug> | eb1..eb4 | A45 |
| NXT today's best against what the next experiments aim for | /atlas/view/frontier | nx1..nx3 | A46 |
| DEC the decay checker | /atlas/view/decay-check | dk1..dk4 | A47 |
| SNV the 1987 supernova playback | /atlas/view/supernova-1987a | sn1..sn4 | A48 |
| SEC one second at the LHC | /atlas/view/one-second | os1..os4 | A49 |
| KIT the seminar kit | /atlas/view/kit | kt1..kt2 | A50 |

Address keys already in use by other pages: pt, rs, dl, dp, dg, cs, ds, df, dh, mt, ml, mh, mc, mi (and the
older ones in state.js: read it). Amendments A38 (in orbit) and A39 (gravitational-wave kinds) are taken.

## What the checker does (a different agent, chosen for physics judgement)
Open every source: each constant and published value verbatim, with the right unit and meaning. Recompute the
published case by hand. Push every control to its ends: does the physics stay true, and does the page say where
the simple formula stops being valid? Is anything illustrative unlabelled? Download the numbers and read the
file. Break the model's key formula and see a test fail. Look at the page at 1440x900, 360x780 and 1920x1080
with ?theme=projector.

## Round 3 tools: built in two stages (model first, page second)
The machine's browser test queue is the bottleneck, so round-3 tools are built in two stages by different engineers.

**Stage 1, "model first" (no browser, no server, no page):** the sourced data file, the validator's rule for it, the
pure model module and its tests. Exactly: (a) `data/atlas/models/<tool>.json` with every constant, default input,
published case and comparison value, each with `sources`, a verbatim `quote` and a `locator` (items 1 and 2 above);
(b) the validator rule and bundle hook for that file in `hepgraph/atlas/models.py`, following how the newest such
file is handled (search models.py for `discovery_facts` and `scale_stops`), with Python tests; (c)
`static/atlas/js/views/<name>-model.js`: ALL the physics as pure functions of the data file and the visitor's
inputs, no DOM, plus a function that returns the rows of "Download the numbers" (inputs, outputs, every published
value used with its source id and quote) as plain objects; (d) Node tests (`node --test`) with hand-worked values:
the PUBLISHED CASE reproduces the published number within a tolerance you state and justify, the scaling laws hold
at the controls' ends, and each test fails when its formula is broken (try it); (e) a short design note at the top
of the model file: the controls (name, unit, range, default), what the page should draw, what is illustrative and
how the page must say so, what the simple model leaves out and how far the published case is from the paper's own
number and why. Do NOT write the view, the stylesheet, a registry or state hook, or a browser suite: stage 2 does.
Checks for stage 1: the validator at 0 errors; your Python and Node tests; `python -m pytest -q -p no:cacheprovider
tests/test_atlas_models.py tests/test_atlas_validate.py tests/test_atlas_build.py`. Never commit generated files.

**Stage 2, "page" (later, another engineer):** the view, stylesheet, hooks, downloads, browser suite (items 3 to 7).

| package | address (stage 2) | address keys | amendment |
|---|---|---|---|
| DBR how big and how clean must a double-beta experiment be | /atlas/view/double-beta-reach | db1..db6 | A51 |
| HLM from a half-life limit to a neutrino mass | /atlas/view/half-life-to-mass | hm1..hm4 | A52 |
| ZPK count the neutrino families from the Z peak | /atlas/view/z-peak | zp1..zp4 | A53 |
| MGW the muon g-2 storage ring: field, momentum, counts | /atlas/view/muon-wiggle | mw1..mw5 | A54 |
| MGT muon g-2: choose the theory input | /atlas/view/g-2-inputs | gt1..gt3 | A55 |
| WMP would a dark-matter detector have seen it | /atlas/view/recoils | wr1..wr6 | A56 |
| NFR measure theta-13 with a near and a far detector | /atlas/view/near-far | nf1..nf5 | A57 |
| TRE weigh the neutrino at the tritium endpoint | /atlas/view/tritium-endpoint | te1..te5 | A58 |
| CTR from a handful of events to a branching ratio | /atlas/view/count-to-rate | cr1..cr5 | A59 |
| FLV three muon searches, one new physics | /atlas/view/flavour-reach | fl1..fl4 | A60 |
| CPC CP violation or mass ordering: T2K and NOvA event counts | /atlas/view/cp-counts | cp1..cp5 | A61 |
| STE one sterile neutrino, three kinds of experiment | /atlas/view/sterile-consistency | st1..st4 | A62 |

### Round 3, further tools (names reserved 26 December)
| package | address (stage 2) | address keys | amendment |
|---|---|---|---|
| CWM combine the W mass with shared uncertainties | /atlas/view/combine/w-mass | cw1..cw4 | A63 |
| CRC how much ground to catch the highest-energy cosmic rays | /atlas/view/cosmic-ray-count | cc1..cc4 | A64 |
| EDM the four knobs of a neutron electric-dipole search | /atlas/view/neutron-edm | ed1..ed4 | A65 |
| TOF tell a kaon from a pion by timing it | /atlas/view/time-of-flight | tf1..tf4 | A66 |
| SOL the missing solar neutrinos, from three reactions | /atlas/view/solar-neutrinos-three | so1..so3 | A67 |

### Round 4 tools (ideas: docs/atlas-worklog/walk-in/IDEAS_ROUND4.md; names reserved 26 December)
| package | address (stage 2) | address keys | amendment |
|---|---|---|---|
| OBX choose your cut blind, then open the box | /atlas/view/open-the-box/bs-mumu | ob1..ob4 | A68 |
| MDB when more data stops helping | /atlas/view/more-data-or-better-background | md1..md4 (md4 approved 26 Dec: the scaling rule, fixed or root) | A69 |
| LEE how surprising is a bump when you looked everywhere | /atlas/view/look-elsewhere | lk1..lk4 | A70 |
| ABC predict a background from control regions (ABCD) | /atlas/view/abcd | ab1..ab4 | A71 |
| PHS how much light do you need | /atlas/view/light-yield | ly1..ly4 | A72 |
| VTX how thin and how close: a vertex detector's first layers | /atlas/view/vertex-layers | vx1..vx4 | A73 |
| LAR keep the argon clean | /atlas/view/argon-purity | ap1..ap4 | A74 |
| CAL what limits an electromagnetic calorimeter | /atlas/view/calorimeter | ca1..ca4 | A75 |
| DIP one dipole operator, four experiments | /atlas/view/dipole | do1..do4 (do4 approved 26 Dec: the factor away from naive scaling) | A76 |
| STU move S and T: the electroweak fit | /atlas/view/s-t | sx1..sx3 | A77 |
| AXM is this axion model excluded | /atlas/view/axion-model | am1..am4 | A78 |
| HPO the Higgs portal: an invisible-Higgs limit against direct detection | /atlas/view/higgs-portal | hp1..hp3 | A79 |
