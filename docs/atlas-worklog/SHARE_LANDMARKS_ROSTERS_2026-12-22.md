# HEP Atlas: landmarks, shareable pages, current data, results and rosters (22 December 2026)

The owner asked for four fixes: the order of "Landmarks first", pages that can be shared, up-to-date data with an automatic check, and the two largest gaps (141 experiments without a result; membership for three collaborations only). Work is on branch `atlas-share-landmarks-coverage`. Nothing was merged or deployed, and neither HEP Graph's database nor INSPIRE was contacted.

## 1. Landmarks first

"Landmarks first" now opens with a hand-picked list of 35 results (`LANDMARK_IDS` in `static/atlas/js/result-types.js`), the Higgs boson first. Everything after the list keeps the earlier order. A test fails if an id on the list stops existing.

## 2. Shareable pages

* Every record has its own address, `/atlas/<type>/<slug>`, served with its own title, description, canonical address and link-preview tags (`hepgraph/atlas/pages.py`, `static/atlas/js/address.js`, `page-title.js`). Old `/atlas#/…` links still open and are rewritten.
* `sitemap.xml` and `robots.txt` list the pages; the preview picture is `static/atlas/share.jpg` (made by `scripts/atlas_share_image.cjs`).

## 3. Current data

* The four status errors (SNO+, BULLKID-DM) are fixed from the experiments' own pages and papers.
* Every plan whose date had passed by 22 December 2026 was looked up and replaced by what happened, or by the new plan, with its source: the NuMI beam and NOvA after the Fermilab shutdown, Mu3e, the IceCube Upgrade, P-ONE and RNO-G. ADMX, NEXT, KTeV and PandaX-4T records were corrected on the way.
* The WIMP plot gained PandaX-4T (2024), XENONnT (2025) and LZ (December 2025), with two low-mass limits (PandaX-4T 2025, XENONnT 2026); it now has nine series.
* `scripts/atlas_freshness.py` fails on a status error or a plan whose date has passed, and names (without failing) running collaborations whose roster paper is more than three years old. `.github/workflows/atlas-data.yml` runs it daily; `checks.yml` runs the tests and the validator on every push. GitHub only starts a scheduled workflow once it is on the default branch.

## 4. Results

147 results were added. 401 of 413 experiments now have at least one. The other twelve have none to give, and each record says why: argo, c-4, cdex-50, darkside-lowmass, darksphere, essnusb, koto-ii, spd-nica (proposed), mpd, nist-bl3, p2-mesa (being built), cmb-s4 (cancelled).

Quotes were checked against the fetched source: 372 of 386 verbatim, none missing. The other 14 (in 13 files) are on publisher pages that refuse automated reading; each was confirmed against the title or abstract that OpenAlex holds.

## 5. Rosters

Before this work three collaborations had a roster (ATLAS, CMS, DUNE). Now 347 of 348 do: 344 new rosters, 8,209 new rows, 983 new institutions (1,512 in all, in 86 countries). BL3 has none: no paper with a full author list and no institution list was found.

**Where a roster comes from.** One collaboration paper each, chosen as the newest full-collaboration paper with affiliations (for a finished experiment, a paper from its own time). 305 are read from the paper's record in OpenAlex (CC0; source type `openalex_record`, amendment A30), 36 from the paper's arXiv PDF, and 5 are the collaboration's own institution list (Belle II, ePIC, MAGIX and the earlier ATLAS and DUNE). Institutions are placed with the ROR registry (CC0). INSPIRE was not contacted and Wikipedia is not cited.

**What a row claims.** That the institution was printed on that paper on that date: `publication_affiliation_current` when the paper is under three years old and the collaboration still runs (137 rosters), otherwise `publication_affiliation_historical` (205). The panel says so ("listed on a collaboration paper of 2023-04. Others may have been members before or after it"), and a historical row ends on the paper's date on the timeline.

**How rows were checked.**
1. A line is placed automatically only when the importer's own reading of its words and OpenAlex's guess agree; every other line went to a reviewer.
2. Review workflow, 14 batches: one agent reviewed each roster (right paper, every open line placed or left out with a reason, automatic matches read), then a second agent tried to find mistakes. Of 345 collaborations: 224 kept, 98 moved to a better paper, 19 redrafted from arXiv, 3 moved to an official list, 1 none. The checkers judged 286 correct, fixed 54 and left 5 for a person.
3. Gap pass, 8 batches: each paper's arXiv copy was compared with its roster. 66 institutions that the journal record had dropped or cut short ("University of California") were added, quoted from the arXiv copy (`also` in the spec; 59 rows after de-duplication cite that second source). A second agent checked every added row.
4. By rule, across all rosters: a line that names a laboratory is placed at the laboratory, not its parent (63 rows moved, mostly IJCLab, CPPM, LPNHE, IRFU); rows that are only an author's other or later address ("Also at", "Now at", "Present address") are left out (102 rows; 4 kept because the institution is some author's only affiliation); author email addresses are cut from 17 quotes.
5. Every one of the 8,650 quotes outside the DUNE roster is verbatim in its cached source (`scripts/atlas_quote_check.py`; DUNE's own page could not be fetched from here and was not changed).

**Known limits.**
* A roster is one paper. 126 rosters name lines they left out (campus not named, institution not in ROR, a present address). An institution can also be missing because the database record lacks it and the paper has no arXiv copy; this is likeliest for papers before the 1990s.
* Four rosters say in each row that they are partial: muEDM (an 18-author paper), POLARBEAR (the 2025 team of 23), SoLID (a 30-author overview) and Gargamelle (the record lacks some authors' affiliations).
* 29 running collaborations rest on a paper more than three years old; `scripts/atlas_freshness.py` lists them.
* Decisions a person may want to revisit: NEXT keeps Fermilab (printed, but no author carries the number); SND@LHC keeps the Pontifical Catholic University of Chile (printed, attached to no author); DELPHI keeps Warwick and NA62 keeps Gumilyov Eurasian National University (printed as "now at" or "also at", but the only affiliation the record gives that author); DEAP-3600 lacks AstroCeNT Warsaw (no ROR record).

**Also changed with the rosters.** Collaboration notes and coverage rows that said "no member list is recorded" were corrected (51 patterns, 110 files). 21 institutions that are also an Atlas facility now link to it. The collaboration panel lists its institutions by country; an institution's panel lists every collaboration it is known in, with the kind and date of the evidence. Result titles with TeX in them are typeset in lists, links and search (they had shown as source).

## 6. Checks

* Validator at 2026-12-22: 0 errors, 1,894 warnings, 17 informational. `python -m hepgraph.atlas.build --check`: 429 files current. `scripts/atlas_freshness.py --date 2026-12-22`: exit 0.
* `python -m pytest -q`: 903 passed, 139 skipped.
* Browser checks: `tests/browser_atlas.cjs` in Chromium: 143 of 143 on the real data, 104 of 104 on the fixture data. The 20 other suites pass (`browser_live_database.cjs` was not run: it needs the live database). Three assertions that were already stale before this work were corrected (a chart label, the Compare examples on fixture data, a Start-here link). The two beam-outage suites were rewritten: the NuMI restart is now reported, so they check the ended outage on the real data and the earlier "restart not confirmed" notice on a patched copy.
* Accessibility: `browser_atlas_a11y.cjs` (56 checks, 67 states) and `browser_atlas_classroom.cjs` report no WCAG A/AA violation with axe-core 4.10. axe-core 4.14 enforces one more rule (`label-content-name-mismatch`, WCAG 2.5.3) and flags three controls that this work did not change: the Projector button, the beam labels on the globe and the links in the detector line-up. They are not fixed here.
* Not done: WebKit and Firefox runs, a screen-reader walkthrough, and physical devices.
* Bundle sizes: `atlas.json` 2,545,011 bytes (limit 3,000,000); `institutions.json`, loaded only when an institution or a roster is opened, 241 kB compressed (was 61 kB).


## 7. Left for the owner

* Nothing is merged or deployed. The daily check starts once `.github/workflows/atlas-data.yml` is on the default branch.
* The address written into canonical links and the sitemap is `SITE_URL` in `hepgraph/server.py`; set the `HEPGRAPH_SITE_URL` environment variable if the site moves.
* The rosters' open points are listed under "Known limits" above.
