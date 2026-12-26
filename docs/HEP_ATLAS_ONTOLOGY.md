# HEP Atlas ontology and data contract (v0.2, 2026-09-16)

This document is the interface contract between every HEP Atlas workstream:
research agents produce records in this shape, the validator enforces it, the
build step generates the browser bundles from it, and the globe renders those
bundles. Nothing in `hepgraph/` outside `hepgraph/atlas/` depends on it, and
HEP Graph (the people network) is unchanged by it.

Status of this document: **draft under review**. Reviewers challenge it; the
orchestrator resolves conflicts; the version number changes when a field's
meaning changes.


## v0.2 amendments (resolved from the entity-schema and temporal-model reviews)

These override anything below that contradicts them. Files written under v0.1
remain valid where the change is additive; the build normalises the rest.

**A1. One canonical direction per relation; inverses are derived at build.**
Canonical (kept in data files): `site.facility_id`, `accelerator.facility_id`,
`accelerator.feeds_accelerator_ids` (downstream), `beamline.accelerator_id`,
`beamline.facility_id`, `detector.experiment_ids`, `detector.placements`,
`experiment.collaboration_ids`, `experiment.facility_roles`,
`experiment.beamline_ids`, `experiment.accelerator_ids`, `experiment.topic_ids`,
`experiment.lineage` (only `predecessor`, `upgrade_of`, `same_program`,
`complementary`; the latter two live on the lexicographically smaller id),
`result.experiment_ids`, `document.owner_ids`, `institution.facility_id`,
`institution.parent_institution_id`, `facility.primary_site_id` (a choice),
`facility.operator_ids` (+ `operator_text` S). Derived (do not write; the
validator warns and the build ignores them): `facility.site_ids`,
`facility.accelerator_ids`, `facility.beamline_ids`, `facility.institution_id`,
`accelerator.beamline_ids`, `accelerator.serves_experiment_ids`,
`experiment.detector_ids`, `experiment.site_ids`, `experiment.result_ids`,
`*.document_ids`, `collaboration.experiment_ids`, `successor`/`upgraded_to`
lineage rows.

**A2. Placement has role and time.** `detector.placements: [{"site_id", "role":
"main"|"near"|"far"|"prototype"|"storage", "start": Date|null, "end": Date|null,
"sources", "verified_at", "confidence", "note"}]` replaces `detector.site_id`
and `detector.facility_id` (legacy scalar accepted and migrated as one `main`
placement with null dates). `experiment.facility_roles: [{"facility_id",
"role": "host"|"beam_source"|"detector_host"|"prototype_host", "sources"}]`
replaces `experiment.facility_ids` (legacy list accepted, role `host`).
`detector.parent_detector_id` for DeepCore/IceTop-style sub-arrays.

**A3. Timeline semantics (replaces §4 "Timeline semantics").** For an
imprecise date d, `lo(d)`/`hi(d)` are the first/last day it can denote
("2008" → 2008-01-01/2008-12-31). The slider selects a closed range
`[Y_lo, Y_hi]` at its resolution. An interval **covers** the selection iff
`lo(start) ≤ Y_hi` and (`end` null or `hi(end) ≥ Y_lo`); coverage is
**certain** if also `hi(start) ≤ Y_lo` and (`end` null or `lo(end) ≥ Y_hi`),
else **possible** (rendered hatched). `start: null` covers only
`[lo(end), hi(end)]`. Open intervals (`end: null`) extend to the **build date**
from `manifest.json`, not to `verified_at`; for years after the build date they
render dimmed "assumed ongoing" and are not counted as active.
**Presence** at Y uses the entity's existence hull `[lo(earliest start),
lo(earliest terminal start) or build date]`. **State** at Y is chosen among
covering intervals: (1) if any covering interval has status in {construction,
commissioning, active, shutdown, upgrade} or is terminal, drop {proposed,
approved, planned} candidates; (2) pick the latest `lo(start)`; (3) tie-break by
rank decommissioned > cancelled > completed > shutdown > upgrade > active >
commissioning > construction > approved > proposed > planned. Other covering
intervals become `secondary_states` (tooltip). Hull covers Y but no interval
does → state `unrecorded` (grey). Terminal statuses are events: `end` optional;
a non-terminal interval starting after a terminal start is an error (a revived
programme is a new experiment id with lineage). Results appear iff
`lo(result.date) ≤ Y_hi`. The build precomputes per-entity
`state_segments: [[m0, m1, status, certainty], …]` (months since 1950-01) in
`atlas.json`; slider, range mode, playback and the history tests read only
that. Range mode: presence = union; colour = state with the longest clipped
duration; tooltip lists all segments. Optional `Interval.kind:
"lifecycle"|"run"|"phase"` (default lifecycle) and optional `Interval.specs`
(map of Q) for values that change per run (LHC energy per run).

**A4. Dates.** The Date object gains optional `earliest`, `latest`
(`earliest ≤ date ≤ latest`) and `display` (source wording, e.g. "Spring 2008",
"~2030"); seasons: date = middle month, earliest/latest = first/last month
(spring 03–05, summer 06–08, autumn 09–11, winter 12–02). `planned: true` means
"the source is a schedule or plan, not a report of an event" and stays true
after the date passes (UI: "was planned for 2030"). A future date without
`planned: true` is an error.

**A5. Memberships.** `memberships/<collab>.json` gains required file-level
`"membership_history": "unknown"|"partial"|"complete"` and optional
`"roster_snapshots": [{"as_of", "sources"}]`. Rows gain `known_since`,
`known_until` (earliest/latest *evidence* dates, never join dates). A row is a
solid, counted member at Y only when `[start,end]` or `[known_since,
known_until]` covers Y; for Y between collaboration formation and
`known_since` it is a hollow "undated member" excluded from counts (unless
`membership_history: complete`); after `as_of` and before the build date it is
hollow "not re-verified". Count wording: "N confirmed members (+M undated)".
The v0.1 rule "present from formation year" is withdrawn.

**A6. Ids and people.** Person ids are `person:inspire-<recid>` (file
`people/inspire-<recid>.json`) or `person:unresolved-<collab>-<institution>-<name>`
(scoped; never merged across collaborations). Every `person:inspire-*` carries
`identity_evidence: {"method": "orcid"|"collaboration_page_link"|"inspire_profile_affiliation_match"|"institution_page_link", "sources": []}`.
Any entity may carry `superseded_by: id|null`; references resolve through it.
`hep_graph` is build-derived only. `memberships[].role` is dropped from people
(career stage lives on `affiliations[].role`); collaboration-level roles live
in `collaboration.leadership[].role` ∈ {spokesperson, deputy_spokesperson,
physics_coordinator, technical_coordinator, ib_chair, other}.

**A7. Sources.** `rank` is derived from `source_type` (table in
HEP_ATLAS_SOURCES.md); `source_type` gains `geocoder`, `press_release`,
`project_document`, `wikipedia`, `wikidata`, `experiment_registry` (Greybook),
`inspire_record`. `type` field of a source file is `"src"`. The build warns on
two sources with the same normalised DOI/URL. `document.source_id` (optional)
and `result.publication_source_id` (optional) cross-link when the same DOI is
both a source and a document/publication.

**A8. Units added to §2.4:** `energy` += meV, µeV, PeV, EeV; `mass` += g, mg;
`time` += min, h; `magnetic_field` += mT, G; `area` (m^2, km^2, cm^2);
`electric_field` (V/cm, kV/cm, kV/m); `exposure` (kg d, kg yr, t yr, kt yr);
`fraction` (%, ""); `volume` += L; `current` (A, mA); `cross_section` (cm^2,
b, mb, µb, nb, pb, fb, zb); `rate` (Hz, kHz, MHz); `mass_energy` (eV/c^2,
keV/c^2, MeV/c^2, GeV/c^2, TeV/c^2); `luminosity` += nb^-1 s^-1, Hz/nb;
`angle` += rad, µrad, arcmin, arcsec; `count` unit "" only.

**A9. Shapes.** `SList<T>` = `[Sourced<T>]` for `physics_goals`,
`unique_capabilities`, `subsystems[].description`. `result.key_value: Q|null`
and `result.key_value_text: S string|null`. `site.depth_rock: Q(length)`,
`site.depth_mwe: Q(depth_mwe)`. `beamline.primary_beam: {"particle": string,
"energy": Q}`. `countries: []` on facility, site, institution. `result.announced`
and `result.published` optional Dates; `result.date` remains the display date
(earliest non-null). Any `*_ids` list entry may be either an id string or
`{"id", "start", "end", "sources"}` to give a relationship its own interval
(PS → ISR 1971–1984); otherwise the build uses `hull(A) ∩ hull(B)`.
`detector.technology_classes: []` (primary first) alongside the legacy scalar;
`noble_liquid_tpc` is preferred with `specs.target_medium` (S) and
`specs.phase` (S: "single-phase"/"dual-phase") — `lar_tpc`/`xenon_tpc`/
`argon_tpc` remain accepted aliases. `accelerator.is_collider: bool`.

**A10. Coverage and status.** Entity-level `coverage.validated` and
`globe_ready` are build outputs; `registry` rows keep planning fields only
(`entity_id`/`experiment_id`, `tier`, `priority`, `owner`, `researched`,
`missing_fields`, `notes`). Entity `status` must equal the derived state at
the build date, **except** where a terminal interval has already started by
that date: presence ends there, so the derived state is `None` and `status`
must instead equal that terminal interval's own status. A decommissioned
accelerator says `decommissioned`, not nothing.

**A11. Every data file may carry `"schema": "hep-atlas/0.2"`; the build adds
it if missing. Canonical formatting: `json.dumps(sort_keys=True, indent=2,
ensure_ascii=False)` + trailing newline.**

**A12. Additional validations (build-failing unless marked warn):** date
regex/calendar validity, year ∈ [1900, 2100]; `hi(end) < lo(start)` error;
non-terminal after terminal error; result (non-milestone) dated before every
listed experiment's earliest commissioning/active start error; result dated
after build date error; future date without `planned` error; `verified_at`
earlier than a non-planned date in the same value error; membership
`start`/`end` > `as_of` error; `known_since ≤ known_until ≤ as_of` error;
warn: hull gap ≥ 12 months, `active` before `construction`, experiment at a
facility (in any role, from the role's own `start` where it has one) before the
facility's first dated interval (a laboratory that stood there earlier is an
interval of the facility whose `label` begins `Predecessor:`; one founded elsewhere
begins `Moved here:`, and its card says "on this site from"), experiment active while no listed accelerator/beamline
is active, membership `end: null` for a completed collaboration (clamped at
build), build date − `verified_at` > 18 months, `approx` on a day-precision
date, `planned` date passed without a non-planned interval, membership row
whose institution lacks coordinates (dot excluded, not a failure), two sources
sharing a normalised URL/DOI, derived fields present in data files.

**A13. Historical tests** assert derived state, not presence:
`state_at(id, "1990") -> None | {"status", "certainty"}`; e.g. ATLAS 1990 is
None, ATLAS 1994 status ∈ {proposed, approved}, Belle 1997 status ∉ {active,
commissioning}, ALEPH 2001 is None on the default layer, DUNE 2026 status ==
construction.

**A14. Bundles.** `atlas.json` carries stripped values (`value/unit/display`,
`status/start/end/label`, `state_segments`) — provenance (`sources`,
`verified_at`, `confidence`, `note`) for every field moves to a lazy
`provenance.json` keyed by entity id and field path. People are never in
`search.json`; people search is delegated to HEP Graph live search.
`people/<collab>/_unknown.json` holds rows with no institution.

**A15. Claim-level evidence (from the provenance review).** Every sourced
value, quantity, coordinate, interval, membership/affiliation/lineage/
leadership/placement row may carry `quote` (verbatim ≤ 300 chars seen in the
fetched content) and `locator` ("p. 12, Table 1.1", "§4.2", "section
'Institutions'"). One of them is **required** for: coordinates, `key_specs`
quantities, baselines, result `date`/`significance`/`result_type`, membership
rows with an `official_*` class, collaboration `formation`, and interval
bounds at day or month precision. The source-level `excerpt` stays optional.
`sources` (source id → citing paths) is derived at build into `sources.json`;
never authored.

**A16. Results.** `result.claim: {"quote": "...", "locator": "", "sources": [...]}`
is required and must come from the publication title/abstract or the
collaboration's own result page (never a press release, PDG or Wikipedia).
Mechanical check: `result_type: discovery` requires "discover" in
`claim.quote` or the cited source title; `observation` requires "observ";
`evidence` requires "evidence". `result.experiment_ids` rows may be objects
`{"id", "sources"}` when attribution needs its own source. `result.date_kind:
"announcement"|"preprint"|"publication"` is required.

**A17. No from-memory values on critical fields.** Rule 5 of the agent rules
is amended: a critical field is either sourced (non-empty `sources`) or
`null` with a `note`. `confidence: uncertain` still requires a source; it
means the source itself is weak or ambiguous. A `verified` value must cite at
least one source of rank ≤ 10; coordinates of `kind: detector|underground_lab`
may not rely solely on `geocoder` or rank ≥ 8 sources (geocoder coordinates are
`campus|headquarters` only).

**A18. Sources.** `accessed` is required. New optional fields: `retrieval:
"full_text"|"partial"|"summary"|"failed"` (a source with `failed` may not be
cited; a `quote` on a `summary` retrieval is an error), `archive_url`,
`content_hash` (filled by the link checker), `publisher_id` (the
collaboration/facility/institution that publishes it). Rank mapping
(derived): official_experiment_site 1, official_facility_site 2,
experiment_registry 3, inspire_experiment_record 3, design_report 4,
detector_paper 5, hepdata 6, pdg 7, institution_page 8, geocoder 8,
result_page 9, press_release 9, project_document 9, journal_article 10,
arxiv 10, inspire_literature_record 10, wikipedia 12, wikidata 12,
secondary 12. `inspire_record` is retired in favour of the two explicit types.

**A19. Evidence classes.** Add `inspire_author_profile` (INSPIRE author record
lists the collaboration) and `self_reported` (personal page/CV). Every
`publication_affiliation_*` row requires `evidence_date`; `_current` fails
when `as_of − evidence_date > 3 y`; `_historical` requires `end` or
`known_until`. `derived` is forbidden on person rows (institution rows only,
hollow). Precedence when several apply: official_roster >
official_institution_list > inspire_author_profile >
publication_affiliation_current > institutional_page > self_reported >
publication_affiliation_historical > derived. Source-type consistency:
`official_*` ⇒ a source of type official_experiment_site /
official_facility_site / experiment_registry; `publication_*` ⇒
journal_article / arxiv / inspire_literature_record / detector_paper /
design_report; `institutional_page` ⇒ institution_page. Counts labelled
"member institutions" include official_*, inspire_author_profile,
publication_affiliation_current and institutional_page only. Affiliation rows
on people carry `evidence_class` and `evidence_date` too. Per-row
`evidence_class` and `sources` are required in membership files
(`default_evidence_class` is removed; `roster_sources` is documentation).
UI wording: official_roster → "On the collaboration's own member list (as of
<as_of>)"; official_institution_list → "On the official institution list (as
of <as_of>)"; inspire_author_profile → "INSPIRE author profile lists this
collaboration"; publication_affiliation_current → "Listed with this affiliation
on a <collab> paper (<year>); current membership not confirmed";
publication_affiliation_historical → "Listed on a <collab> paper in <year>; may
no longer be a member"; institutional_page → "The institution's own page states
participation (checked <date>)"; self_reported → "Self-reported"; derived →
"Inferred, not verified".

**A20. Duplicate detection (validator).** Fail: two entities of one type share
any `external.*` id, DOI, arXiv id, INSPIRE recid or ORCID; normalised
name/alias collision within a type (lower-case, strip non-alphanumerics and a
leading "the") unless both records list each other in `distinct_from: [id]`;
two `src:` records with the same normalised URL or DOI; alias equal to own
name; duplicate aliases in one record; tier A/B experiment without
`external.inspire_experiment` and without a note. Warn: two sites of one
facility within 100 m; an unresolved person whose normalised name equals a
resolved person's. Every `external.*` id needs a record-level source whose URL
contains that id (inspirehep.net/institutions/<recid>, ror.org/<id>,
inspirehep.net/experiments/<recid>).

**A21. Geometry and plausibility (validator).** `beamline.baselines[].distance`
must agree with the great-circle distance between the two sites within 2 %
(fail). A detector site more than 50 km from its facility's primary site warns
unless the experiment kind is accelerator_neutrino, astrophysical_neutrino or
cosmic_ray. Spec-key → dimension whitelist from Appendix A is enforced; per-key
plausibility ranges (baseline 0.1–20 000 km; overburden 0–12 000 m / 0–15 000
m.w.e.; altitude −500–6 000 m; cms_energy 100 MeV–1 000 TeV; beam_power 1 kW–
10 MW; total_mass 1 kg–10⁹ t) fail outside range; the number parsed from
`display` must match `value` after unit conversion within a factor 10 (fail)
and 5 % (warn). An interval whose `start.planned` is true may not have status
active/commissioning/completed/decommissioned. `power` gains GW; `mass` gains
Mt; `rate` gains "/yr".

**A22. Record-level `sources` is required non-empty on every entity and covers
only identity claims** (name, aliases, kind, external ids, summary, links,
topic_ids, country, place). Everything else listed as critical is a sourced
value or sourced row. `hep_graph` is never authored. A source cited by nothing
warns. Link-check failures never fail the build; a 404/410 that is the sole
source of a `verified` value is listed as "review required".

**A23. Approximate detector placement (2026-09-17).** A site that holds a
detector placement should carry a `detector`/`underground_lab` point. When no
fetched source gives the hall position, the honest record is a `campus` point
with `confidence: approximate` (or `uncertain`) and a `note` saying what is
missing; the validator then warns (`coordinate-kind-approximate`) instead of
failing, the globe draws the approximate marker style and the panel says
"approximate location". Relabelling a campus-grade point as `detector` to
satisfy the validator is forbidden; `kind` describes what the coordinate is,
`confidence` describes how well it is known.

**A24. Technology classes (2026-09-17).** `technology_classes` gains
`helioscope`, `light_shining_through_wall`, `lumped_element_resonator`,
`cryogenic_phonon_detector`, `skipper_ccd`, `spherical_proportional_counter`,
`radiochemical` and `magnetic_spectrometer`, so axion, low-threshold
dark-matter, radiochemical solar-neutrino and direct neutrino-mass detectors no
longer have to file under `other`. `other` remains for anything else, with the
technique described in the sourced `technology` string.

**A25. Local-map geometry layer (2026-09-18).** Two entity types are added:
`map` (`data/atlas/maps/<facility-slug>.json`, id `map:<slug>`) and
`geometry` (`data/atlas/geometry/<slug>.json`, id `geometry:<slug>`). A map is
one to-scale local map of a facility campus: `facility_id`, `site_ids`,
`center` (Coordinates, any kind), `extent_m`, `levels[]` (`id`, `name`,
`kind` ∈ surface|underground|sea|lake|ice|mountain, sourced `depth_m`
positive downwards), `unlocated[]` (`entity_id`, sourced `reason`,
`backlog`), `schematics[]` (links only, "not to scale"), `linked_map_ids`.
A geometry record is one drawable feature: `map_id`, `level_id`,
`entity_id` (accelerator|beamline|detector|site|experiment|facility, or
null for context), `feature_type`, `geometry` = Sourced<GeoJSON geometry>
(`[lon, lat]`, WGS 84; Point/LineString/MultiLineString/Polygon/
MultiPolygon), `representation` ∈ surveyed|georeferenced|derived|
inferred_direction (no schematic class exists), `accuracy_m`, `method`,
`checks[]` (length/area/distance/azimuth/span against a sourced expected
Quantity, validator-executed, failure is an error), optional `valid`
{start,end}, `depth_m`, `license` (ODbL attribution for OpenStreetMap-derived
shapes), `osm` (element ids + timestamp), `site_id`. A `verified` shape
needs a rank ≤ 10 source and either `surveyed` representation or a passing
check citing such a source; OpenStreetMap alone (`source_type:
openstreetmap`, rank 11) gives at most `approximate`. A `derived` shape may
not rest on an anchor coarser than its own accuracy (no footprint from a
campus point). Every accelerator, beamline and detector-hosting site of a
mapped facility is either drawn or listed in `unlocated[]` (warning
otherwise). Build: `atlas.json.maps`, derived `facility.map_id`,
`site.map_id`, `{accelerator,beamline,detector}.geometry_map_ids`, and a
lazy `geometry/<slug>.json` per map. Full contract, validator rule table and
bundle shapes: `docs/HEP_ATLAS_GEOMETRY.md`.

**A26. Coverage of the whole field (2026-10-26).** The Atlas aims to cover
ground-based, underground and underwater experimental high-energy physics:
the energy, neutrino, rare-process and cosmic frontiers, with high-energy
nuclear physics where it shares facilities and methods. (As first
written, A26 left out space missions and gravitational-wave observatories.
A38 brings in particle detectors in space, which have no place on the globe;
A39 brings in the gravitational-wave observatories, as multimessenger
partners.) Added
`facility.kind` `astronomical_observatory` (CMB and dark-energy telescopes)
and `experiment.kind` values `cmb`, `dark_energy_survey`, `nucleon_decay`,
`hadron_structure`, `electroweak_precision` (parity violation and weak-charge
measurements), `antimatter` and `neutron_precision` (EDM, lifetime, decay
correlations).

**A27. Cosmic-ray muon flux underground (2026-10-26).** New quantity
dimension `muon_flux` with units `cm^-2 s^-1` (base), `m^-2 s^-1`,
`m^-2 d^-1` and `cm^-2 min^-1` (for the sea-level rule of thumb; a source quoting per hour or per year is converted, and the
conversion is said in `note`), and an optional site field
`site.muon_flux: Q(muon_flux)`. The value is the **total** flux of
cosmic-ray muons at the site: muons per unit area per unit time summed over
all arrival directions, as the cited source defines it (through a horizontal
surface, through the cross section of a sphere, or a detector's rate divided
by its acceptance over all angles). `note` says which, with the energy
threshold, the hall and the detector when the source gives them. Beam muons
never go here, and the vertical intensity (per steradian) is not a flux: it
appears only in `note`. The measurement's uncertainty goes in `display`,
written so the leading number is the value (`3.4 × 10⁻⁴ m⁻² s⁻¹ (± 0.1)`),
because the A21 display check reads the first number it finds and takes its
unit from the quantity unless `display` names a listed ASCII unit. A
simulated expectation is `approximate` and its `display` says "simulated".
The validator applies a plausibility range of 1e-11 to 5e-2 cm^-2 s^-1 (the
deepest laboratory to sea level) to the site field. The chart of depth
against flux reads `depth_mwe` and `muon_flux` and nothing else.

**A28. Guided tours (2026-10-26).** One entity type is added: `tour`
(`data/atlas/tours/<slug>.json`, id `tour:<slug>`). A tour is an authored walk
through the Atlas for a teaching player (docs/HEP_ATLAS_TEACHING_PLAN.md,
workstream 3). Top level: `name` (a working title), optional `order`,
`summary` (what the tour is, not a fact), `audience`, `estimated_minutes`
(1-60), `sources` (the sources its **own** claims cite) and `steps[]` (5-9).
A step has `id`, `title`, `text` (one or two plain sentences for a first-year
student), `claims[]`, and optionally `camera` `{lat, lng, altitude}` (globe
radii, 0.05-4), `year` (the timeline position, 1900 to the build year),
`select` (an entity id of a routable type: facility, experiment,
collaboration, institution, topic, result, document, site, detector,
accelerator, beamline, map), `map` (the slug of a local map), `view`
`{"name", "arg"}` (name from `beam-section`, whose `arg` is a beamline slug;
`underground`, whose argument is empty; `results-story`, whose argument
is empty or a known topic slug; or `model`, whose `arg` is a walk-in model
slug and which may add `state` `{"layer": <part id>, "cut": true|false,
"walk": 0-100}`: the chosen part, whether the model is cut open and how far
into the walk from the centre the reader stands), and `question`. **Every factual claim in
`text` is a claim.** A claim names the phrase it supports, `covers` (a
verbatim substring of the text), and is either an *own claim* (`quote`
verbatim and non-empty, `locator`, `sources`, `confidence`, `verified_at`;
the sourced-value rules of §2.1, A15 and A17 apply) or a *reference*
`{"covers", "ref": "experiment:t2k", "field": "key_specs.Baseline"}` to an
Atlas field that is already sourced. A path is dotted; a segment into a list
picks the row by `label`, `id`, `name` or `to_site_id` (or by index); a
`key_specs` row resolves to its quantity; the value must sit under a node with
non-empty `sources`, and a reference may not lean on a field whose sources are
all rank 11 or lower (encyclopaedias, OpenStreetMap). A tour does not cite the
entities it walks through: it is left out of `provenance.json` and the
sources' `cited_by`, and its evidence travels in `tours.json`. A question is
`{prompt, answer, claims[], calculation[]}`; a worked answer uses only numbers
the Atlas or a sourced constant carries, and `calculation` is a list of lines,
each an Atlas input (`ref` + `field` + `unit` for a quantity, or `number` for
a figure a record states in words or in its quote), a sourced constant
(`value` + quote) or a computed line (`expression` over earlier names with
`+ - * / **`, `pi`, `sqrt`, `asin`; `digits` significant digits; `value`),
which the validator evaluates. A primary question may optionally include
`choices: [{id, label}, ...]` (two to five alternatives, with distinct lowercase
IDs and distinct non-empty plain-text labels) and `correct_choice` naming one
listed ID. Options are pedagogical alternatives; the sourced answer and its
working explain the supported interpretation. The player requires a prediction
before revealing such an answer, retains the learner's choice and gives text
feedback. Predictions are local to the current question: they are not stored,
tracked or put in the URL. Questions without choices retain their original
reveal behavior. A question may also carry one optional
`worked_example` with prompt, answer, claims and calculation, without choices
or further nesting. Its
claims and arithmetic are validated and resolved by the same rules, and the
existing player puts it behind a “Go deeper” disclosure in the answer. This
keeps a short prediction while preserving the instructor’s sourced exercise.

*The walk-in pages.* A step's `view` may also open a plot or an activity. The
address is `#/view/<name>/<arg>` (no `/<arg>` when empty), and a wrong `arg` is
the error `tour-view-arg`:

| name | `arg` | must be |
|---|---|---|
| `plot` | `<plot>` or `<plot>/<panel>` | a published plot and, if given, one of its panels |
| `shaft` | `<site-slug>` | a site the shaft ride offers (muon flux, depth in m and in m.w.e.) |
| `fire` | `<detector-slug>` (`cms`, `atlas`) | a detector "Fire a particle" can use |
| `ride` | `lhc` or `<beamline-slug>` | the proton's ride, or a beamline with a sourced baseline |
| `powers` | empty | |
| `room` | `<a>,<b>` | two different detector models |
| `detector-scale` | empty | |

Validator rules (`hepgraph/atlas/tours.py`, reported through `validate.py`;
errors unless marked warn): the entity or field a reference names does not
exist or is not sourced; a quote or locator is empty; a step has no text or
more than two sentences; a sentence contains no covered phrase (an answer
sentence that is arithmetic is covered by its calculation); a number in the
text, a prompt or an answer lies outside every covered phrase; a number in a
covered phrase does not agree with the number its reference resolves to
(unit-converted and rounded: "1.5 km" agrees with 1,478 m) or with its quote;
a calculation does not evaluate to the stated value at its stated digits, or
an answer never states the result; `select` is not a routable type or the
selection does not exist in the step's `year` (the timeline would hide it);
`map` is not a map slug; `view.name` is not in the list (warn: `beam-section`
names no beamline); a camera is out of range; a tour has fewer than 5 or more
than 9 steps or fewer than 2 or more than 3 questions; an own claim cites a
source the tour's `sources` does not list; warn: a claim covers under half of
a sentence, a reference rests on a field that is not `verified`, a listed
source no claim cites. Whether a quote supports its sentence is a reviewer's
judgement; `python -m hepgraph.atlas.tours review <slug>` prints each sentence
with its evidence, and `... tours fields <entity-id>` lists the fields a claim
may reference.

Build: `static/atlas/generated/tours.json` (lazy; one file) =
`{"schema", "build_date", "order": [tour ids], "tours": {id: {name, summary,
audience, estimated_minutes, sources (own plus every source a reference
resolves to), steps[]}}}`. Each step keeps its fields, with every reference
resolved in place (`value`, `sources`, and the carrying field's `quote`,
`locator`, `confidence`) and an `href`: the Atlas URL that shows the step,
`?y=<year>#/<type>/<slug>` for a selection, `?y=<year>&sel=<id>#/map/<slug>`
for a map, and `?y=<year>#/view/<name>/<arg>` for a view (a view beats a map beats
a selection). This hash form is internal to `tours.json`: the browser parses it and
writes the page's own address (docs/HEP_ATLAS_ARCHITECTURE.md §6a). The counts in the
manifest gain `tours`.

**A29. Claim level on the results timeline, and published limit curves
(2026-10-26).** (a) *Results.* The "Results as a story" view
(`/atlas/view/results-story`) encodes a result's strength in the form of its mark
from `result_type` and from nothing else. `result_type` is a structured enum
that A16 already checks against the claim's own wording for `discovery`,
`observation`, `evidence` and `first_detection`. Observation-class results
(`observation`, `discovery`, `first_detection`), `evidence` and `limit` each have
a form; every other type (`measurement`, `precision_measurement`, `anomaly`,
`technology_milestone`) has the neutral mark, because the record does not state
a claim level for it. `significance` stays what §3.12 and A15 made it, a sourced
string exactly as reported: the view prints it verbatim, never parses it, never
uses it to choose a form, and where a record has none says "no significance
recorded in the Atlas" (never that none exists). No new result field was needed:
49 of the 109 results carry a sourced `significance` value, quoted from the
abstract or the main text, and 39 more carry a sourced `significance` block with
a null value and a note (why none applies or none was found); the rest have no
block. The conventional 3σ ("evidence") and 5σ ("observation")
thresholds are explained on the page, but a mark follows the paper's wording,
not the number (a Galactic-plane "observation" is 4.5σ). (b) *Limits.* New
auxiliary directory `data/atlas/limits/`, one small file per published limit
curve or published minimum, `type: limit_curve | limit_marker`, `slug` equal
to the file name, `plot` (a key of `schema.LIMIT_PLOTS`; the first is `wimp-si`,
spin-independent WIMP-nucleon cross section against WIMP mass, GeV/c^2 and
cm^2), `label`, `experiment_id`, `result_id` (or null), `confidence_level`,
`columns.{x,y}` (the exact HEPData column names and the units), and for a
curve `hepdata` (`record_url`, `recid`, `inspire_id`, `version`, `doi`,
`table`, `table_doi`, `table_url`, `license: CC0`, `retrieved`, `table_sha256`,
`rows`), `paper` (arXiv id, DOI), `points` (`[x, y]` pairs, x increasing),
`thinned` and `units_check`. HEPData is CC0 and is not INSPIRE: the Atlas may
fetch it, and records the table's hash so the copy can be checked against the
record. HEPData column headers carry no units; the units are justified by the
`units_check`, the number the abstract quotes (verbatim, with locator) equalling
the table value at the lowest point of the plotted column. A curve over 300
points is thinned and says so (`thinned: true`, `hepdata.rows` the table's own
count) and the page states it. Where a paper has no HEPData table, a
`limit_marker` draws only the one number its abstract publishes: `hepdata: null`
with a `hepdata_note`, a `point`, the verbatim `quote` (which must contain
`value_as_written` and `mass_as_written`), its `locator` and `sources`. The
validator (`check_limits`, errors only) requires the HEPData record URL, table,
DOIs, columns and licence; every point to be `[x, y]` with both finite numbers
greater than 0 and x increasing; the units to be the plot's; the units check to
match the curve's lowest point; the references (experiment, result, sources) to
exist. `build` writes `limits/<plot>.json` (lazy, listed in the manifest);
`Atlas.counts()` does not count them.

**A30. Rosters from papers' printed affiliations (2026-12-22).** One source type
is added: `openalex_record` (rank 10), a paper's record in OpenAlex, which is CC0
and is not INSPIRE. It may back `publication_affiliation_*` rows only. The row's
`quote` is the affiliation as printed (`raw_affiliation_string`), its `locator`
names the paper's DOI, and the source's `reference.doi` is the paper. Such a row
says what every publication row says (A19): this institution was on a
collaboration paper on that date. It does not say that it is a member now, and
the UI wording does not change. An institution is attached to a line only when the
words of the line name it: `scripts/atlas_import.py openalex` compares its own
reading of the line with OpenAlex's and leaves a line on which they differ to a
person. Affiliations that could not be placed are named in the `note` of the
roster's snapshot. New institutions come from ROR (CC0), with the town's
coordinates from the ROR record (`precision_m: 500`). A database record can cut a
line short or lack one. A spec may therefore add rows quoted from the same
paper's arXiv copy (`also: {arxiv, members}`); those rows cite a second, `arxiv`
source and say so in their `locator` and `note`. A line that names a laboratory is
placed at the laboratory, not at its parent university or agency. An author's
email address printed after an affiliation is not part of the quote.

**A30. Accelerator chains (2026-10-26).** `accelerator.feeds_accelerator_ids[]`
entries are id strings or A9 objects `{id, start?, end?, sources, quote, locator,
confidence, verified_at, note}`; a link without dates holds for hull(A) ∩ hull(B).
In `atlas.json` the list mixes strings and `{"id": …}` objects, and consumers
accept both. `specs.beam_energy` is the highest energy the machine delivers
(extraction or design; per beam for a collider). The new spec key
`specs.injection_energy` (dimension `energy`) is the energy at which the machine
receives beam in its current configuration. Earlier eras live in `intervals[]`
entries of `kind: "phase"` with their own `specs`. A view at year Y takes the
`specs` of the latest-starting covering interval that has the key, else the
top-level value. Momenta are stored in GeV with the display in GeV/c and a note.
Contract and evidence: `docs/atlas-worklog/ACCELERATOR_CHAINS.md`.

**A31. Detector dimensions for the scale comparison (2026-10-26).** Detector
`specs` gain length-valued keys so the true-scale line-up (`/atlas/view/detector-scale`)
reads every size from a sourced record and never from the view's code:
`width` and `height` (the detector's overall extent, beside the existing `length`
and `diameter`); `inner_detector_diameter` and `inner_detector_height` (a named
inner volume, e.g. Super-Kamiokande's PMT-lined ID inside its tank);
`central_detector_diameter` (JUNO's acrylic sphere); `cryostat_width`,
`cryostat_height` and `cryostat_length` (the internal dimensions of one DUNE
far-detector module's cryostat); `main_spectrometer_length` and
`main_spectrometer_diameter` (KATRIN's MAC-E filter vessel); `string_spacing` (the
horizontal spacing of an in-ice array's strings). All are `length` quantities.
`note` says which volume the number measures (inner or outer, tank or sub-volume)
whenever the source does, and a dimension the source does not label (an
`a × b × c` list with no names) is not recorded.

**A32. Detector layer models (2026-12-22).** A detector may have one hand-written
layer model, `data/atlas/models/<detector-slug>.json`, from which the walk-in 3-D
view is drawn to scale. It is an auxiliary record, not an entity: nothing of it
enters `atlas.json`, and the build writes it to a bundle of its own
(`models/<slug>.json`, `docs/HEP_ATLAS_BUNDLES.md`). Code:
`hepgraph/atlas/models.py`; vocabularies: `schema.MODEL_*`. Nothing is guessed: a
part with no published size is drawn as a ghost or listed as not drawn. The same
directory holds the shaft ride's muon waypoints, `shaft-ride.json` (`slug`
`shaft-ride`, `type` `flux_waypoints`), which is not a detector model.

*Coordinates.* Right-handed, metres, `y` up; `z` runs along the beam or the long
horizontal axis, `x` across. `frame.origin` says in words which point is
`(0,0,0)`. `axis` of a round shape is `x`, `y` or `z` (colliders `z`, upright
tanks `y`). A shape is centred on the origin unless `at` (sourced quantities,
never bare numbers) or `z_from`/`z_to` says otherwise. `at` is an object of
quantities by axis, `{"z": {...}}`. `at.y` may instead be
`{"from_face": "<layer-id>.y0"|"<layer-id>.y1", "plus": {...}}`, when the source
prints the relation: this part's lowest point then stands `plus` above that
layer's bottom or top (of a vessel, its inside floor or ceiling). The layer named
is a solid with sourced sizes, never a ghost (`model-bound`). The facts and, for a
plane stack, the text say "... above the bottom of the ...". `z_from`, `z_to` and the entries of `at`
are positions, not sizes: they may be zero or negative. Sizes are positive. `frame.floor_y` is an
optional sourced quantity; without it the floor is the lowest point of the
non-cavern layers, and the build writes `floor_sourced: false`. String and
surface arrays use `y = 0` as the ground or ice surface.

*Top level.* `schema` (`hep-atlas/0.2`), `type` (`detector_model`), `slug` (the
file name), `detector_id` (`detector:<slug>`, which must exist), `template`,
`level` (`layered` or `shell`), `configuration` (`{text, sources, quote?,
locator?}`: which version of the detector, at most 40 words), `frame`, `layers`
(from the inside out; for spectrometers, along the beam) and `not_drawn`
(`[{name, reason}]`: known parts left out because no size was found; may be
empty). Optional: `envelope` (one solid for the overall size, drawn only when no
layer is visible), `field` (`[{id, region, kind, value, peak, ...}]`, `value` a
quantity in T, `region` a layer id, `kind` `solenoid`, `dipole`, `toroid` or
`other`), `muon_loss` (a sourced energy quantity: what a muon loses in the
calorimeters before the muon system; a model without it cannot be used to fire a
particle) and `draws` (`schema.MODEL_DRAWS`: `whole`, the whole detector's
outline; `outer_structure`, its outermost structure such as a yoke, outer tank or
shield; `main_volume`, its main sensitive volume; `part`, one part of it). `draws`
is in the bundle and the index; the gallery shows it on each card and can group
and count by it; the model's subtitle, description and page description say it.
In a `shell` of one `support` layer drawing `whole` or `outer_structure`, the
legend and the list say that instead of "Support structure".

*Layer.* `id` (a slug, unique in the file, never `envelope`), `name` (at most 40
characters, the experiment's own name first), `role`, `what` (what it does, plain
words, at most 35), `shape` with its `axis` (required for `tube`, `disk`, `cone` and a cylindrical
`vessel`), `dims`, `at`, `repeat`, and optionally `material` (a sourced value, omitted when not sourced),
`beyond_envelope` (one sentence: why the layer reaches past the envelope) and
`ghost_reason` (required when any dimension is a bound, at most 25 words). A
`vessel` also has `form` (`cylinder` or `sphere`), and `repeat: {"mirror": true}`
draws the pair at plus and minus `z`. Further fields, each for the shapes named:
a `dipole` takes `gap_axis` (`x` or `y`, default `y`: the direction across which
the gap opens); a `plane_stack` takes `axis` (the stacking direction, default
`z`); `surface_units` takes `face` (`inner`, `outer`, `ends` or `top`, default
`inner`); a `box` may take `hole`, a sourced beam hole `{width, height}`
(without it the box is solid and `drawn_note` says "The beam hole is not
drawn."); a `string_array` or `surface_array` may take `positions_from` (below);
and any layer may take `rests_on: "floor"`, which puts its lowest
point on `y = 0` (the tanks of a surface array). A `box` whose depth is not
printed takes `sheet: true` (no `length`, placed by `at.z`: a thin sheet is drawn and
no depth is said); a `box` that stands for an open frame whose opening is not printed
takes `opening_not_drawn: true` (drawn see-through). Layers that are alike may share a
`group` (the words of one row, for example "14 air coils"): one row in the list and one
sentence in the text. The file may hold a `size_note` (`text`, `sources`, `quote`,
`locator`) saying what the drawn size is not, shown with the model, in the text and in
the page's description. A plane stack whose count has a `display` naming other things
than planes ("28 blocks") is said in those words; a stack filling the space of a stack
with more planes is drawn as outlines. In a `forward-spectrometer` the envelope's
length is not compared with the layers, because it does not start at the collision point.

*Dimensions.* Each entry of `dims` has exactly one of three forms: (1) an Atlas
quantity with `sources`, `quote` and `locator`; (2) `{"from_spec": "<key>"}`, the
detector record's own spec, so that a number the Atlas holds is never copied;
(3) `{"bound": "<layer-id>.<face>"}`, the face of a neighbour (`r0 r1 x0 x1 y0
y1 z0 z1`: inner, outer, low, high; `envelope.<face>` is allowed). A layer with a
bound is a **ghost**. A bound may name only a part that physically adjoins the
ghost on that face, `ghost_reason` says so, and the neighbour is not itself a
ghost. There are no formulas and no derived values; when a source gives a radius
and a thickness, use the inner dimension and `thickness`. `count`, `strings`,
`units` and `units_per_string` are counts (unit `""`), `area` an area, `phi_from`
and `phi_to` angles in degrees, `on` a layer id, everything else a length, and a
`from_spec` must name a spec of that dimension.

*As the paper prints it.* A published half-size is entered as such,
`half_length`, `half_width` or `half_height`: the part is then symmetric about
the origin, or about `at`, and the resolver doubles it, which is a definition and
not a guess. A length may be in `mm`, `cm`, `m`, `km`, `inch` or `ft` (feet): the quantity
keeps the unit as printed and the resolver converts. A size printed only as a
label on a drawing has a `locator` naming the figure, a `note` saying "label on
the drawing", and no `quote`. A sourced range ("1.58 to 1.66 m") is entered as
the value drawn, with the range in `note` and `display`.

*Azimuth.* A round shape that covers only part of the circle may carry a sourced
sector, `phi_from` and `phi_to`. A part known to be partial whose angles are not
sourced is not drawn.

*Shapes* (`schema.MODEL_SHAPES`; "|" means exactly one of):

| `shape` | `dims` | drawn as |
|---|---|---|
| `tube` | inner `r_in`\|`d_in`, or none for a solid cylinder; outer `r_out`\|`d_out`\|`thickness`; axial `length`, or `z_from` + (`z_to`\|`depth`) | annular sector |
| `disk` | as `tube` | annular sector |
| `box` | `width`\|`half_width` (x), `height`\|`half_height` (y), `length`\|`half_length` (z, or `z_from` + (`z_to`\|`depth`)); optional `wall` | solid or hollow box |
| `sphere` | outer `r_out`\|`d_out`; inner `r_in`, `d_in`, `thickness` or none | shell |
| `vessel` | as `tube` or `sphere` (by `form`), optional `wall`; `d_in`, `r_in` and `length` are its inside and `wall` goes outward | closed shell |
| `cone` | `r_from`, `r_to`, `z_from`, `z_to`, optional `wall` | frustum |
| `plane_stack` | `width` (x), `height` (y), `length` (z), `count` (at least 2); `pitch` may stand for the one along the stacking `axis`, never both; optional `z_from` and `thickness` of one plane (at most `pitch`) | thin boxes, exactly `pitch` apart when it is given; the stack ends at the outer planes' faces, so it is (`count` - 1) x `pitch` + `thickness` long, and `count` x `pitch` when `thickness` equals `pitch` (they touch). Without `thickness` a plane is drawn 0.3 of `pitch` thick |
| `toroid` | `count`, `d_in`, `d_out`, `length` | that many racetrack coils |
| `dipole` | `width`, `height`, `length`, `gap`; optional `z_from` | yoke, gap open along z, two coils |
| `string_array` | `strings`, `spacing` (not needed for one string), and either `depth_top` + `depth_bottom` or `floor_depth` + `height_first` + `height_last`; optional `units_per_string` | vertical lines with units |
| `surface_array` | `units`, `spacing` (not needed for one unit); optional `stations`, `unit_d`, `unit_height`, `area` | cylinders on the ground; two stand one each side of the middle, along `z` |
| `surface_units` | `on`, `count`; optional `unit_d` | units spread over `face` of the layer `on` |

Wherever `length`, `width` or `height` appears above (tube, disk, vessel, box,
plane_stack, toroid, dipole), its half may be given instead.

*Vessels, holes and bounds.* A vessel's `length` is always its inside. With
`d_in` or `r_in` the wall goes outward; with only `d_out` or `r_out` it goes
inward. A wall is given once: `wall`, `thickness`, or both diameters. A box
takes `wall` or `hole`, not both. A bound fills only `r_in`, `r_out`, `r_from`,
`r_to` (from a face `r0` or `r1`) and `z_from`, `z_to` (from the two faces along
the shape's own axis). `surface_units` sits on a `tube`, `disk`, `vessel`,
`sphere` or `box` that is neither mirrored, a sector nor a ghost; a sphere has
no `ends`. A mirrored part lies wholly on one side of 0.

*Heights above the floor.* A `string_array` in water may give, instead of its
depths, the sourced `floor_depth` of the sea or lake floor and the sourced
`height_first` and `height_last` of its lowest and highest sensors above it
(`height_first` < `height_last` < `floor_depth`). The resolver places the
instrumented part from `floor_depth - height_last` to `floor_depth -
height_first` below the surface. That is a definition, not a guess, and
`drawn_note` states it. The two forms are never mixed.

*Surface arrays.* The optional layer field `grid` (`triangular` or `square`,
`schema.MODEL_GRIDS`) records the pattern when the source says which; the
regular grid drawn and the text then name it, and without it a triangular grid
is drawn and no pattern is claimed. A lone unit needs no `spacing`; the note
says it is drawn in the middle. Where each station holds several units, `units`
counts the units, `stations` the stations and `positions_from` places each unit
(`stations` needs `unit_word` and `positions_from`); `spacing` is between
stations and the text reads "162 tanks in 81 stations".

*Unit words.* A `surface_array` or `string_array` may take `unit_word`, the
source's own word for many of its units ("telescopes", "eyes", "counters",
"antennas", "tanks", "optical detectors": lower case, plural,
`schema.MODEL_UNIT_WORD_RE`); one is said in the singular. On strings it names
the sensors ("4 antennas on each"). Named units at published positions with no
`stations` say their spacing only as the source gives it: its printed range ("81
to 127 m apart") when the spacing's `display` is one, nothing when it is only an
approximate figure, "85 m apart" when it is exact.

*Words.* The generated text says "about" before a size or a number whose
quantity is approximate, and "inside" only of a vessel with a sourced `wall`
(or `thickness`): there its `d_in` or `r_in`, and a cylindrical vessel's
`length`, are inside sizes. A vessel without a sourced wall says neither
"inside" nor "Inner": its facts are labelled "Diameter" and "Radius". A `d_out`
or `r_out` with no inner size beside it (`r_in`, `d_in`, `thickness`) is
labelled "Diameter" or "Radius", not "Outer". Except for arrays, the description
ends by comparing the model with a 1.8 m person, or, under 0.3 m in every
direction, with a hand.

*Lengths, caps, rings and totals.* A cylindrical vessel may say `length_is`
(`outside` or `unstated`, `schema.MODEL_VESSEL_LENGTHS`): the end walls then
stay within `length` and the text does not call it an inside length. A quantity
whose `display` begins "at most " is said as an upper limit. A `string_array`
may give `depth_bottom`, `unit_spacing` and `units_per_string` without
`depth_top`; the highest sensor is then one spacing per step above the lowest.
Its optional `unit_d` is shown as a fact, while the sensors stay drawn large and
the note says so. `surface_units` with `face: "top"` take a sourced
`ring_radius` and stand on that circle at the upper end of an upright tube.
The overall size of a string array says the detector record's `string_count`
when it has one and it is no smaller than the model's largest layer, except where
a single layer draws the whole array at its published places: then that layer's
own count is said (Baikal-GVD as it stood in 2021). A layer with `positions_from` may place fewer units than its
count only with `positions_partial`, words saying why, which the note repeats.

*Published positions.* `positions_from` is a list of `geometry:` ids of this
Atlas, whose records place each string, station or unit (points, or one polygon each,
whose middle is taken). Their number must equal the layer's sourced `strings` or
`units` (fewer only with `positions_partial`, above), and a `grid` is not given with them. The build lays them flat with an azimuthal equidistant projection on a
sphere of radius 6,371,008.8 m about one centre for the whole model, the middle
of every place any layer names: `x` east there, `z` south. It writes them as
`geom.positions` ([[x, z]], metres, at most 5,000), adds a "Positions" fact with the
records' sources (one fact for consecutive records that differ only in their locator), and `drawn_note` says they are the published
ones. `at` may not move them in `x` or `z`. Without the field the grid is drawn.

*Counts.* No count, nor `strings` x `units_per_string`, may pass 1,000,000
(`schema.MODEL_MAX_COUNT`, rule `model-count`). A bundle carries counts and
spacings, never a list made from them; the viewer makes at most 5,000 strings or
stations, 30,000 sensors on a layer, 64 toroid coils and 400 planes, and the
layer's `drawn_note` says "Drawn as n of count".

*Field and energy loss.* A `field` entry has `value` (a quantity in T, mT or G,
with `peak` true or false) or `integral` (dimension `field_integral`, unit
`T m`, no `peak`), never both; neither is converted into the other. `muon_loss`
is an energy quantity.

*Rules* (`hepgraph/atlas/models.py`; errors unless said): `model-type`,
`model-detector`, `model-layer-id`, `model-role`, `model-shape` (also an unknown
field), `model-dimension`, `model-quote` (a locator, and a quote or the words
"label on the drawing" in the note), `model-from-spec`, `model-bound`,
`model-order`, `model-envelope`, `model-ghost-reason`, `model-level`,
`model-words`, `model-field`, `model-example`, `model-waypoints`,
`model-count`, `model-positions`, and the
warnings `model-overlap` and `model-layered-thin`, besides the rules every
sourced value obeys. "Fire a particle" needs a layered `collider-barrel` with a
`muon_loss`, a solenoid field with `peak` false, and barrel tubes for the
tracker, both calorimeters and the muon system; the muon tubes may be ghosts in
length when both radii are sourced.

*Drawing choices that are not measurements* are fixed, and the panel shows the
sentence that says so (`drawn_note`): a wall with no sourced thickness is max(1
cm, 0.4 % of the radius); a plane stack above 400 planes is drawn as 400 evenly
spaced ones; arrays with no published positions fill a centred hexagonal grid at
the sourced spacing (square when `grid` says so) and are labelled schematic (number and spacing sourced,
positions not); `surface_units`
are spread evenly, 0.3 m across unless `unit_d` is given; a dipole's or toroid's
coil cross-section is 8 % of the outer size. Parts of an array with different
spacing (IceCube's DeepCore strings, Auger's infill) are layers of their own or
`not_drawn` entries, never folded into the main grid.

*Templates* (`schema.MODEL_TEMPLATES`): `collider-barrel`,
`forward-spectrometer`, `water-tank`, `scintillator-sphere`, `lar-box`,
`xenon-cylinder`, `plane-stack`, `string-array`, `surface-array`,
`long-spectrometer`. A template is a researcher's checklist and a default camera,
not a separate drawing path. *Roles* (`schema.MODEL_ROLES`, in legend order;
words and colours are the viewer's): `beam_pipe`, `tracker`, `particle_id`, `em_calorimeter`,
`hadron_calorimeter`, `magnet`, `muon_system`, `target_volume`, `photodetectors`,
`detector_units`, `veto`, `shielding`, `cryostat`, `support`, `cavern`;
`detector_units` is "Detector units" (units of an array that are not light
sensors: scintillator counters, radio antennas, whole tanks counted as units); `particle_id` is "Particle
identification" (time-of-flight, Cherenkov and transition-radiation detectors).

*Levels.* **layered** (the flagships): at least two fully sourced layers (no
bound) and a `configuration` with sources; every subsystem the detector paper's
overview names is in `layers` or `not_drawn`. A layered model with fewer than
four layers or fewer than three roles is a warning, `model-layered-thin`, which
the flagship reviewer explains in the worklog. **shell**: exactly the
solids its template needs, at least one fully sourced and unbounded; it may draw
a named inner volume when no outer size is published, and the layer's `name` then
names that volume.

*Outer sizes and disagreements.* An outer size the Atlas holds, or that is
researched for a model, is a detector spec (A33's keys among them) and the model
uses `from_spec`. A flagship is drawn from its detector paper: where that differs
from the detector record's spec, neither number is changed, and the spec's `note`
names the other value with its source; the model's envelope then carries the
paper's number with the same `note`, and the panel shows it.

*Adding a model.* Copy the nearest existing file, name it after the detector,
write each dimension in one of the three forms with the number in its `quote`,
list what you could not size under `not_drawn`, never leave the word `EXAMPLE`
in the file, then run `python -m hepgraph.atlas.validate`,
`python scripts/atlas_quote_check.py --only models/<slug> --cache "$HEP_ATLAS_CACHE" --json <file>`
and `python -m hepgraph.atlas.build`.

**A33. Physics plots, measurement files and shared detector sizes (2026-12-22).**
A plot is a definition, `data/atlas/plots/<plot>.json`, which holds axes, panels,
series, words and topics and **no measured value**; each paper's points are a file
of their own, `data/atlas/measurements/<slug>.json`
(`<experiment>-<year>-<plot-word>`). A paper on two plots has two files; a paper
on two panels of one plot has one file with two or more points. Both are auxiliary
records, built into lazy `plots/` bundles; nothing enters `atlas.json`. Code:
`hepgraph/atlas/plots.py`; vocabularies: `schema.PLOT_*`. The exclusion curves of
A29 (`data/atlas/limits/`) stay as they are; the `wimp-si` plot reads them
(`limit_curve` becomes a `curve` excluded above, `limit_marker` a `bound`).

*Definition.* `schema`, `type` (`plot`), `slug`, `order`, `status` (`draft` or
`published`; the build writes only published plots, and `build --with-drafts`,
which cannot be combined with `--check`, writes the drafts too for local work),
`title`, `aliases`, `description`, `default_panel`, `topics`
(`[{topic_id, panel}]`; a topic has at most one plot), optionally `adapter` and
`full_page`, and `panels`: `id`, `title`, `short`, `x` (`kind` `year` for a
history, `log` or `linear` for a plane; `label`), `y` (`kind` `linear` or `log`,
`label`, `unit`, `domain` `null` or `[lo, hi]`, `offset`: the axis prints value
minus offset and its label says so), `series` (`{id, label, style 0..5}`; style
fixes colour and marker shape together; `null` for a series that holds only bands
or lines), `lede` (at most 35 words), `read` (at
most 60) and `left_out`. Neither `lede` nor `read` holds an ASCII digit: a number
on screen is a sourced point. One panel per y-quantity; a single panel is `main`.
A published panel has at least 5 drawn points, at most one `average` band and at
most two `prediction` bands. Only the newest world average is a band; earlier
combinations are marks in a series of their own, with `definition` "combination".

*Measurement file.* `schema`, `type` (`measurement`), `slug`, `plot`, `label`,
`short_label` (at most 24 characters), exactly one of `experiment_id` and
`experiment_name`, `experiment_page_ids` (optional, only with
`experiment_name`: the experiment records that tell the story of that name,
when it is a predecessor, one part of an experiment or a combination; the
point keeps its own name, links to those pages and those pages list the plot),
`result_id` (the Atlas result from the same paper, or
`null`), `role` (`data`, `average`, `prediction`), `paper` (`arxiv`, `doi`,
`journal`, `title`; at least an arXiv number or a DOI), `date`, `date_kind`
(`preprint`, the first arXiv version; else `publication`; else a sourced
`announcement`), `date_quote`, `date_locator`, `sources`, `superseded_by` (a
later file on the same plot, or `null`) and `points`.

*Supersession* is worked out per point. A point may carry its own
`superseded_by`; `"<slug>"` means its own series and `"<slug>#<series>"` the
named one, and the point is shown as replaced only if that file draws a result
there. A file of another experiment may replace it only where one of its points
says so: `includes_data_of: ["<slug>", …]` with the paper's words in
`includes_quote` and `includes_locator`. `run` names a run of one experiment;
another run does not replace it without `includes_data_of`. `tag` tells two
marks of one name apart. `maximal_mixing: true` puts a limit stated "for maximal
mixing" at sin²2θ = 1, which is the definition, with a `note` saying so.

*Point.* `key`, `panel`, `series`, `kind`, `unit` (the panel's, one of
`schema.PLOT_UNITS`), `quote`, `locator`, `confidence`, `verified_at`;
optionally `sources`, `note`, `definition` (which quantity exactly, at most 120
characters), `priority` (0 to 3, labels), `conversion` and `channel` (set only
on a result of one decay channel, such as `diphoton`: two current results of one
experiment in one series are warned about only when they name the same channel
or both name none, and a result whose points all name a channel may be
`superseded_by` a combination that names none even when the combination was made
public first). `draw: false` with
`why_not` keeps a paper in the table of what is not drawn: such a point may leave
out the values, never the quote and the source, and may sit in a series that
otherwise holds only bands (`style: null`). Limits are never given
invented error bars.

| `kind` | panel | fields |
|---|---|---|
| `value` | history | `value`, `as_written`, `uncertainties[]` (`{type: total\|stat\|syst\|theory\|other, minus, plus, as_written}`; `total` only when the paper prints one) |
| `interval` | history | `lo`, `hi`, `level`, `as_written` (`[lower end, upper end]`), optional `value` with `value_as_written` |
| `limit` | history | `value`, `side` (`upper`\|`lower`), `level`, `as_written` |
| `curve` | plane | `segments` (`[[[x,y],...],...]`), `level`, `table`, and one of `excluded` or `allowed: true` |
| `bound` | plane | `x`, `y` (a number or `[lo, hi]`; `null` in the pair: to the edge), `excluded`, `level`, `as_written_x`, `as_written_y` |
| `best_fit` | plane | `x`, `y` (`{value, minus, plus, as_written}`), optional `level` |
| `line` | plane, predictions only | `slope` and `intercept_log10`, or `power_law {coefficient, exponent}`; `x_range` |

`level` is `{value, display, method}`; `excluded` is `above`, `below`, `right`
(larger x) or `inside`. A `curve` comes only from a published table: `table`
holds `kind` (`hepdata`, `arxiv_ancillary`, `paper_table`,
`collaboration_file`), `url`, `name`, `columns: {x, y}`, `retrieved`, `sha256`,
`rows` and `licence`; points are copied, never smoothed, and over 300 points
every n-th is kept with `thinned: true`. **Values are never read off a picture,
and a compilation that digitises figures is not a source.**

*Conversions.* When the paper prints another form, the printed number is kept and
the conversion named, `conversion: {rule, inputs, note}`; the validator repeats the
arithmetic (to the tolerance under "The number and its quote"). Rules
(`schema.PLOT_CONVERSIONS`): `scale` (value times a factor: unit prefixes and
powers of ten), `sin2-from-tan2`, `sin2-from-sin2-2theta-low` (lower octant, only
when the paper states it), `sin2-from-degrees`, `ksvz-multiple` (a multiple of
the KSVZ `line` point at the stated mass), `model-line` (the paper says it
excludes a named axion model and prints no number: `as_written` is the model's
name, KSVZ or DFSZ, and the value is that model's `line` point at the stated
mass, the heaviest of the range so that no bar claims more than the paper) and
`mass-from-frequency` (m = h nu /
c^2, with h and e quoted from a source). Uncertainties convert at both ends. A
plane point names a conversion per axis, `conversion: {x?: ..., y?: ...}`. A
converted point has `confidence: "derived"` and a `note`, except after `scale`.

An axis of a plane panel may name its `unit` (`x.unit`) and a `domain`. A
`bound` given as a pair has `as_written_x` / `as_written_y` of the same shape.
A conversion's printed number is read from `as_written`; `inputs` holds the rest:
`factor` (a power of ten), `frequency_unit` with `h` and `e` (each `{value,
as_written, quote, locator, sources}`), or `line` (`"<file>#<key>"`) and `mass`.
Two current files of one experiment in one series are warned about only when
their `bound` mass ranges overlap (by more than a tenth of the narrower one) or
when a point has no range: searches of different masses do not replace each other.
The definition rules add `plot-bands` (the band limits above).

*The number and its quote.* `as_written` is copied from the `quote`, never
tidied, and is a whole number there: not a piece of a longer one, and not a
number whose power of ten was left behind (unless the unit holds it or a
conversion is stated). It is parsed into a number (TeX, spaces and a trailing
uncertainty in brackets removed), any stated conversion is applied, and the
result must equal the stored number to 1 part in 10^6, so a lost digit, an extra
digit or a wrong power of ten fails.

*Shared detector sizes.* An outer size researched for a layer model (A32) is
written to the detector record first, as a spec, and the model refers to it, so
that Compare and the line-up gain it too. Six length keys are added to the ones
of A31: `active_length`, `active_width`, `active_height` (a liquid-argon active
volume), `tpc_diameter`, `tpc_height` (a xenon or argon TPC's active volume) and
`station_spacing` (a surface array). `note` names the volume measured. A verified
spec is never overwritten with a different number.

**A34. Stretch data: the lengths of the powers-of-ten zoom (2026-12-22).**
`data/atlas/models/powers-of-ten.json` has `type: "scale_stops"`. It holds only
the lengths no other record holds: `cavern` (`name`; sourced `length`, `width`,
`height` of the experiment cavern) and `earth` (`name`; sourced `mean_radius`,
in `m` or `km`). Everything else is named, not copied: `detector_id` (its built
model is drawn), `accelerator_id` (its sourced `circumference`),
`ring_geometry_id` (the ring's outline) and `site_id` (where the outline is
centred). The built outline is moved as a whole so that it passes through the
site, because the detector stands on the beam; the page says by how much. `hepgraph/atlas/scale_stops.py` checks it with the layer models' rules
for sourced values, plus `model-reference` (a named record is missing) and
`model-outline` (the outline's length differs from the circumference by more than
2 %). It is not a detector model: it has no page under `view/model/` and no row
in the model index. A person's height, 1.8 m, is nominal and is not data.

**A35. When a part of a layer model was put in (2026-12-22).** A layer of a
detector model (A32) may carry `installed`: a sourced date saying when that part
was installed, lowered into place, completed or first operated at its site.

```json
{"date": "2007-12-15", "sources": ["src:..."], "quote": "On 15 December 2007, ...",
 "locator": "...", "confidence": "verified", "verified_at": "2026-12-22",
 "note": "", "display": ""}
```

`date` is `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. `sources`, `quote`, `locator`,
`confidence` and `verified_at` are required. Approval, funding, first physics
data of the experiment, delivery to the laboratory, or the whole detector's
completion used for one part are not installation dates: the source must name the
part. A part with no source is left undated; a date is never worked out. A season
is entered as the last month of the season, with the season in `display` and `confidence: derived`, and a span of years
("2009 to 2010") as its last year in the same way; a `note` is required when the quote does not
print the year. Where a source only says a part was in by some time (a report that
finds it installed, or the finish of a chain it belongs to), that time is entered
with `display` "by <month year>", `confidence: derived` and a `note`; the part may
have gone in earlier. Where two sources disagree, the later month is entered and
the `note` gives the other.

A group that went in over several seasons (strings in ice) may also carry
`installed.count`: `{total, word, steps}`, each step a sourced date of the same
form with a `count`. Steps rise in date and in count, the last one reaches
`total` in the month of `installed.date`. Which units came first is not data and
is never drawn.

The build gives each dated layer the month it counts from (a year counts from its
December) and the words to show. The viewer offers the time-lapse ("Watch it
being built", address key `mt=YYYY-MM`) only for a model with at least four dated
layers; at a month it shows exactly the parts dated on or before it, and a part
without a date appears with the last dated one, its row saying "Date not found".

**A36. Stretch data: the figures of "Watch a discovery grow" (2026-12-24).**
`data/atlas/models/discovery-higgs.json` has `type: "discovery_facts"`: the
sourced `facts` the made-up events are drawn from (expected signal and
background counts in the four-lepton window, window, mass resolutions, data
collected, Higgs mass) and the `stages`, the significances the experiments
reported, each with `sigma`, a source, a quote and a locator (`expected` and
`global_sigma` where printed). `models.py` checks it with the layer models'
rules for sourced values. It is not a detector model either. The same type holds `discovery-z` and
`discovery-w` (/atlas/view/discovery/z and /w). Their 1983 papers print no
significance, so a stage holds `events`, `values` (one published measurement for
each event, with `values_label`, `values_quote`, `values_locator`), `lumi` in
nb^-1 (a unit of `integrated_luminosity` since this amendment's extension) with
`lumi_quote`, `background` and `result` as printed, each with its `_quote`, and
no `sigma`. A `caveat` (with `caveat_quote`) says what the paper itself held back about its events.

`data/atlas/models/discovery-top.json` (the top quark) is another file of this
type. Its `stages` are printed checkpoints in time order (`date`, `lumi` with
`lumi_unit`, `result`), each holding only what its paper prints: `events`,
`counts` (observed beside background, with `background_error`, or
`background_plus` and `background_minus` where they differ), `probability`, `sigma`, `mass_gev` and
`cross_section_pb` (`value`, `plus`, `minus`, `syst_plus`, `syst_minus`), each
number held by its quote. `figure` and `caveats` are the words for the page.
`data/atlas/models/discovery-oscillation.json` is another file of the same type,
for neutrino oscillation. Its `facts` are Super-Kamiokande's counts of up-going and
down-going muon-like and e-like events (data, and the simulation without
oscillation, `_mc`) at 25.5 kt·yr, the up-down asymmetry and its statistical
uncertainty, the zenith-angle cuts and flight paths. Its `stages` are published
checkpoints in time order (`date`, YYYY-MM), each on a `strand` (`atmospheric`,
`solar` or `laboratory`). What grows is not a peak, so `sigma` is optional here: a
checkpoint has `sigma`, or `measured`, a list of `{name, label, value, unit, plus,
minus, quote}` (`syst_plus`, `syst_minus`, `theory` and its own `locator` where
printed), and `exposure` (kt yr, growing) and `livedays`, each with `value`, `quote`
and `locator`, where the paper prints them. Every number is held by its quote.
`more_than: true` marks a significance printed as a lower bound ("more than 6");
its quote must say so.

The pages /atlas/view/discovery/top and /oscillation (views/discovery-published.js)
show these two files as printed: nothing is made up and nothing is drawn between
checkpoints. The address keeps the checkpoint shown as `dc`.

**A37. A bound on the other copy of a mirrored neighbour (2026-12-24).** A
mirrored layer of a model (A32) is drawn on both sides of z = 0, and `z0`/`z1`
name the faces of the copy on the side its sizes give. `{"bound":
"<layer-id>.-z0"}` and `.-z1` name minus those positions, the faces of the other
copy, so that one unmirrored part can end at both: ATLAS's inner barrel muon
layer stops at the two inner end-cap wheels. The named layer must be mirrored
(`model-bound` otherwise), and only z faces take the sign.

**A38. Particle detectors in space, and `in_orbit` (2026-12-25).** This amends
A26: particle detectors in space are in scope. Something in orbit has no facility, no site and no ground coordinates.
`experiment` and `detector` gain an optional sourced value `in_orbit`
(`{"value": "On the International Space Station", "quote", "sources", ...}`):
a short phrase saying where it is, shown as "In orbit: ..." with the words
that it is not on the globe. An experiment with `in_orbit` needs no
`facility_roles` entry or site (section 9). The validator fails
(`in-orbit-with-ground-place`) if a record in orbit, or a detector of an
experiment in orbit, names a facility role, a site, a placement or coordinates. A balloon
(ANITA) is not in orbit: it stays at its launch site with its caveat.

**A39. Gravitational-wave multimessenger partners (2026-12-25).** A26's
"gravitational-wave observatories stay out of scope" is narrowed: LIGO, Virgo
and KAGRA have records as multimessenger partners, as section 3.2 of
`HEP_ATLAS_RESEARCH_METHOD.md` always said. Their internal instrumentation is
not researched to Atlas depth (arm length, place and history only), and each
record says so in `notes`. Adds `experiment.kind` `gravitational_wave` and
technology class `laser_interferometer`; facilities are
`astroparticle_observatory`.

**A40. Stretch data: the inputs of "Set a proton-lifetime limit" (2026-12-25).**
`data/atlas/models/set-limit.json` has `type: "limit_facts"`: `constants`
(protons per gram, Avogadro's number, fiducial mass), `channels`, `cases` (a
published search: its `periods` of exposure and efficiency, the expected
`background` and the `observed` count, and the `measurement` record whose lower
limit it is compared with), `start` (the case the page opens on), the review's
tabulated 90% upper limits (`reference_limits`, `unified_zero`) and the cited
`method`. Every number carries `as_written`, which must stand in its quote and
equal its value; the build copies the published limit from the measurement, so
it is never typed again. `models.py` checks the file. It is not a detector model.

**A41. Stretch data: the rules of "Do these measurements agree?" (2026-12-25).**
`data/atlas/models/agree.json` has `type: "agree_facts"`: the `rules` the page
applies (weighted average, chi-square, scale factor, shared error, p-value),
each with a formula, a source, a quote and a locator; `cases`, the published
combinations it can set up per `<plot>/<panel>` (the measurement points that went
in and the point that holds the published value); and `contains`, the experiments
inside a combination whose words name none. It holds no measured number: values
are the plots' own. `models.py` checks that every named point is drawn by some
measurement file. It is not a detector model.

**A42. Stretch data: real collision events of "Find a particle" (2026-12-25).**
`data/atlas/models/find-particle.json` has `type: "dimuon_facts"`: the sourced
`facts` (the muon mass and the PDG masses and widths of the eight particles
marked), a `record` of cited statements from the CERN Open Data record (purpose,
selection, licence, file) and an `events` block (the CSV's address, size and
Adler-32, and the packed file's path, size, SHA-256 and event count).
`models.py` checks it like the other sourced files; the checksum must be the one
the record quotes. `scripts/atlas_dimuon.py` packs the CSV into
`static/atlas/events/`, a committed file outside `generated/`. It is not a
detector model either.

**A43. Three trackers to bend a track through (2026-12-25).**
`data/atlas/models/bend.json` has `type: "bend_facts"`: `formulas` (`curvature`,
the sourced 0.3 of p = 0.3 B R; `sagitta`, `resolution` and `scattering`, quotes;
`low_momentum`, the sourced momentum below which the page warns that scattering
takes over),
`detectors` and `reasons`. A detector has a `field` and `groups` of measured
points. A group places them by `radii` (one each) or by a `span` of two radii and
a count, and gives their hit resolutions as runs `sigma: [{n, value}]`, inner to
outer, or a `ramp: {n, inner, outer}` that varies evenly with radius; a
`count_source` is the printed count. `published` rows are momentum resolutions:
`range` (`momentum`, `low`, `high`), `value` (`momentum`, `value`, and
`momentum_from` where one figure holds over a range up to `momentum`) or `design`
(`a` per GeV/c and `b`, added in quadrature). A field or radius a layer model
(A32) already holds is not typed again: `{"from_model": "<slug>", "field": "<id>"}`
or `{"from_model": "<slug>", "layer": "<id>", "dim": "<key>"}` stands for that
sourced value. `models.py` checks the file (`model-quote`, `model-dimension`,
`model-from-spec`, `model-count`). It is not a detector model.

**A44. Stretch data: where neutrino experiments sit (2026-12-25).**
`data/atlas/models/baseline-map.json` has `type: "baseline_map"` and drives
`/atlas/view/baseline`. `experiments` each have `places` (a sourced `distance`
in m or km per detector) and an `energy` (a `peak`, `mean` or `range` in MeV or
GeV, or the name of a shared entry of `spectra`), and an optional quoted `why`.
`splittings` are the published mass splittings and mixings, `formula` the
quoted 1.267, `published` the statement the page reproduces, and `not_plotted`
lists the other neutrino experiments with a reason. `baseline_map.py` requires
each number to appear in its quote. Not a detector model.

**A45. What a plus-or-minus is made of (2026-12-25).**
`data/atlas/models/error-budget.json` has `type: "error_budget"`. It holds no
new measurement, only what points at the plots' measured values: `sets` (the
quantities the page offers: `plot`, `panels`, `unit`, `default`), `splits` (the
statistical and systematic `parts` a paper prints for a value whose measurement
record holds only a total or nothing, each with `quote`, `locator`, `sources`
and, where the paper prints another unit, `factor`), `named` (the largest
systematic source a paper names) and `remarks` (what a paper that prints no parts
says of its total in words). A split's `note` is shown to the reader. `models.py` checks that each names a drawn,
measured value; that a part is a number of its quote; that no record holding its
own parts is split again (`model-budget`); and that the parts make the record's
total in quadrature within 5 %.
A split may add a third part, `other`, that the paper keeps apart (with its `label`),
and a part may give the printed numbers it is made of (`from`, added in quadrature)
and its own `factor`.  `budgets` are papers' line-by-line tables (the muon g−2): each
has `id`, `set`, `record` (the measurement or prediction of the paper), `unit` (ppb or
10^-11), `total` and `lines` (`name`, `group` stat/syst/external/term, `value`, `quote`,
`locator`, for a theory term its `size`).  A line's value is the last number of its
quoted row or a bracketed uncertainty of it, and the lines make the total in
quadrature within 5 %.

**A46. Goals beside today's best: `frontier.json` (2026-12-25).**
`data/atlas/models/frontier.json` (`type: frontier`, `views/frontier.js`) holds,
for one question at a time, the goals experiments have stated. **A goal is not a
measurement:** goals live only in this file, never in `measurements/` or
`limits/`, and a `projection` kind was deliberately not added to the measurement
format. Each goal has `value`, `quote`, `locator`, `sources`, `year` (when the
goal was stated), `level` (the confidence level the quote prints, or
`"not stated"`, or `"3σ"` for a discovery reach; where the level is printed
away from the value, `level_quote` and `level_locator` give those words), `assumes` (exposure or running time), `stated_as`, and
`on_scale`, with `why_off` for a goal on another definition. Today's `best` is
never read from a goal: its `from` is `measurements`, `precision`, `curves`
(published limit curves read at one mass), `stated` (a result with its own quote)
or `none`, and the build works it out. A question's optional `also` is a published
limit shown beside today's best and never on the scale, with `why` (a limit that
combines several experiments, for instance). `scaling` holds the sourced
exposure-scaling powers (1 and 0.5). `frontier.py` checks it; it is not a
detector model.

**A47. The figures of the decay checker (2026-12-25).**
`data/atlas/models/decay-check.json` has `type: "decay_facts"`: `constants` (c,
ħc), `families` (the summary-table heading that places a particle, with its
baryon number), `particles` (charge, baryon and lepton numbers; `mass`, and a
`lifetime` or a `width`; an `anti` name where the antiparticle is another
particle), published `decays` with the momentum of the products, `searches`
(upper limits on forbidden decays), one quoted statement per conservation law in
`rules`, the `published` flight case and `landmarks` (detector radii). A value
with `printed` (and `exp10`) must hold that number in its quote and equal it.
It is not a detector model.

**A48. Stretch data: the neutrino burst of 1987 (2026-12-25).**
`data/atlas/models/supernova-1987a.json` has `type: "supernova_burst"`: the
sourced `facts` the playback computes from (distance, clock, delay and mass
limits, sidereal time) and `detectors`, each with its `site_id` and `events`
(`n`, `t_ms`, `e_mev`, `de_mev`, `background`). A detector quotes its paper's
columns of `times` and `energies`; each event must stand at its own place in
both. `models.py` checks the file. It is not a detector model.

**A49. The figures of "One second at the LHC" (2026-12-25).**
`data/atlas/models/one-second.json` has `type: "one_second_facts"`: the sourced
`facts` the page computes from (circumference, beam energy, speed of light,
proton rest energy, bunches, protons per bunch, bunch spacing, pile-up (expected
and the highest reported), the
first- and high-level trigger rates of ATLAS and CMS, the rate of CMS's reduced
"scouting" events, which the page does not count as kept, and the published turns
and collisions per second the page reproduces; and, for the luminosity and energy
controls, the Run 3 levelled luminosity, the inelastic, W, Z, top pair and Higgs
cross-sections at 7, 8, 13 and 13.6 TeV, the W and Z branching fractions to one
lepton flavour and the published Higgs counts the page reproduces). Each is a sourced value with a
quote and a locator; `models.py` checks it with the layer models' rules. It is
not a detector model.

**A50. The seminar kit's ready-made kits (2026-12-25).**
`data/atlas/models/seminar-kits.json` has `type: "seminar_kits"`: `kits`, each
with its own `id`, a `title`, a `lede` and distinct `items`. An item is the
address of a page under `/atlas/` (`view/plot/<plot>[/<panel>]`,
`view/model/<detector>`, `view/compare/<a>,<b>`, `result/<slug>`,
`document/<slug>`). The file holds no numbers, so it has no sources of its own.
Every address must have something behind it (`model-kit-item`), and each kit is
for a topic that has a plot, so it lists at least one `view/plot/` address
(same rule id). It is not a detector model and has no row in the model index.

**A51. Stretch data: the figures of the double-beta reach tool (2026-12-25).**
`data/atlas/models/double-beta-reach.json` has `type: "reach_facts"`: `constants`,
the counting `window` and `method`, the `isotopes` (molar mass, phase-space factor,
smallest and largest matrix element), published `cases` as counting inputs (`form`
`periods`, `crystal`, `design` or `review`), each with the half-lives printed for it,
and `comparisons`, further published limits. A case or a comparison may name a
`measurement` (A33), which must exist and, for a comparison, hold the same value.
`models.py` checks it with the layer models' rules for sourced values. It is not a
detector model either.

**A52. Stretch data: from a half-life limit to a neutrino mass (2026-12-25).**
`data/atlas/models/half-life-to-mass.json` has `type: "half_life_facts"`: the
`electron_mass` and `axial_coupling`; per isotope (`isotopes`) its
`phase_space` (unit `1e-15 yr^-1`, gA not included), its `matrix_elements`
(`id`, `method` of shell, qrpa, edf, ibm, `values` as printed) and where the
Atlas plots one, its `limit`; `oscillation` (`NO`, `IO`: `s12`, `s13`, `dm21`,
`dm3l` with `low`, `value`, `high`); the papers' own numbers (`comparisons`) and
`other_probes`. `limit` and `other_probes` entries name a `measurement` and
`key` and must equal that point; the numbers of a `comparisons` entry must stand
in its `quote` (or `result_quote`). `models.py` checks it with the layer models'
rules for sourced values. It is not a detector model either.

**A53. Stretch data: the Z peak and the count of neutrino families (2026-12-25).**
`data/atlas/models/z-peak.json` has `type: "z_peak_facts"`: the constants and
partial widths (`facts`), three published `cases` (mass, width, peak hadronic
cross-section, hadron-to-lepton ratio, the Standard Model width ratio, the
printed neutrino number and the correlation matrix), the cited `formulae`, the
printed `comparisons` and one experiment's measured cross-sections (`points`).
`models.py` checks it with the layer models' rules for sourced values, and that
every number and its error stand in the quote. It is not a detector model.

**A54. The muon g-2 storage ring (2026-12-25).**
`data/atlas/models/muon-wiggle.json` has `type: "wiggle_facts"`: the sourced
constants and published values the storage-ring tool computes with (`facts`),
the J-PARC design's numbers (`jparc`), the Fermilab design report's counting
example (`design`), the four Run-1 beam subsets (`subsets`: field index,
positrons, radial offset and width) and the experiments' counted decays and
uncertainties (`runs`). `models.py` checks it with the layer models' rules for
sourced values; a speed and a momentum, which have no dimension in the schema,
carry `unit` `m/s` and `GeV/c` and are checked by the same provenance rules. It
is not a detector model.

**A55. Stretch data: the muon g-2 theory inputs (2026-12-25).**
`data/atlas/models/g-2-inputs.json` has `type: "g2_inputs"`: every `term` of the
prediction and every experimental value (value, uncertainty, `as_printed`, in
units of 10^-11 or 10^-10), the `choices` of the leading hadronic term (a term,
or the three printed columns of one experiment's row plus the remainder), two
White Paper `editions`, a choice's own printed `totals` by edition and the
statement (`drawn`) that names the figure showing it, `experiments`, the `published` comparisons, cited
`statements` and the ends of the `controls` (our own choice). `models.py` checks
it with the layer models' rules for sourced values, that each value and
uncertainty is what `as_printed` says and stands in the quote, and (`model-sum`)
that each edition's terms add to its printed total and each published difference
and significance comes out of them. It is not a detector model.

**A56. Stretch data: the numbers of "Would a dark-matter detector have seen it" (2026-12-22).**
`data/atlas/models/recoils.json` has `type: "recoil_facts"`. `facts`, `targets.*.atomic_mass`
and `method` are sourced (source, verbatim quote, locator); `choices` are our own assumptions
(a smoothed efficiency read by eye from a figure), each a positive `value` with `why` and no
source claim; `controls` are the page's inputs, whose defaults must equal the published case.
`published_curve` names a `wimp-si` limit curve, whose points the build copies into
`models/recoils.json`. `hepgraph/atlas/recoil_facts.py` checks it (`model-type`,
`model-dimension`, `model-reference`, `model-quote`). It is not a detector model.

**A57. Near and far detectors (2026-12-22).** `models/near-far.json` has `type: near_far_facts`:
`detectors` (AD1 to AD6 with `hall` and `near`), `facts` (sourced quantities, with the local dimensions
`coefficient` and `mass_squared`), `table` (the rows of Daya Bay's 2012 Table II, each `{values, errors?,
unit}` under one source, quote and locator), `distances` (hall to reactor pairs, m) and `spectrum` (six
coefficients per fissioning isotope). The validator requires every value to be printed in the quote that
carries it. The bundle is the record; the physics is `static/atlas/js/views/near-far-model.js`.

**A58. Stretch data: the figures of "weigh the neutrino at the tritium endpoint"
(2026-12-25).** `data/atlas/models/tritium-endpoint.json` has `type:
"tritium_facts"`: the sourced `facts` of the KATRIN 2024 case (best-fit mass
squared and its errors, with their statistical and systematic parts, both published
limits, endpoint, filter width, the KNM5 background, live time and counts, the
molecular final-state variance, a worked example of the Lokhov-Tkachov method) and `fc_table`, rows of Feldman and
Cousins's Table X (`x`, the measured value in units of sigma, and the sourced
`upper`). A new dimension, `mass_squared` (unit `eV^2`), holds squared masses;
only the best fit may be negative. It is not a detector model.

**A59. Event counts to a branching ratio (2026-12-25).**
`data/atlas/models/count-to-rate.json` has `type: "count_facts"`: `cases` (the
published `facts` an experiment's count rests on, its `published` result, the
`predictions`, the paper's method in `how`, and the panel of a plot), `controls`
(the range of each input), `methods` (sourced quotes), `papers` (one reference per
source) and `fc_table` (published entries the interval code is tested against).
`models.py` checks the file. It is not a detector model.

**A60. Three muon searches, one new physics (2026-12-25).**
`data/atlas/models/flavour-reach.json` has `type: "flavour_facts"`: sourced
`facts` (constants and the coefficients of the rate formulas), `nuclei` (overlap
integrals `d`, `vp`, `vn` and the `capture` rate), `limits` (`kind: limit90`) and
`aims` (`design90` or `ses`), each a `channel` (`eg`, `eee`, `conv`) with a rate
`br` (a conversion rate names its `nucleus`), `published` scales of the review at
one end of kappa (`kappa_end`), and quoted `statements`. A published case the page's
model does not reproduce carries `unexplained: {model_tev, text}`. `models.py`
checks the file. It is not a detector model.

**A61. CP phase or mass ordering: the numbers of T2K and NOvA (2026-12-25).**
`data/atlas/models/cp-counts.json` has `type: "cp_counts_facts"`: the sourced
`facts` of `views/cp-counts-model.js` (baselines, beam peak energies, rock
densities, exposures, oscillation parameters of each paper, predicted, observed
and background counts, the point at which T2K's 2021 event table was computed,
T2K's systematic uncertainties and four constants) and `references`, the citation of
each source id used. `models.py` requires exactly its keys and checks them with
the layer models' rules for sourced values; NOvA's signal and background must
add to its best-fit count. It is not a detector model either.
The page is `/atlas/view/cp-counts`; `cp1`..`cp5` hold the CP phase, the mass
ordering, sin² θ23, the exposure multiple and the rock density, each only when
it differs from the opening case.

**A62. Stretch data: one sterile neutrino, three kinds of experiment (2026-12-25).**
`data/atlas/models/sterile-consistency.json` has `type: "sterile_facts"`: the
relations between the mixings (`formulae`), one paper's `best_fits`, its combined
answer (`tension`, `pg_rows`), another paper's printed combined exclusion
(`combined`), and for every line of the muon panel which variable it is printed in
(`muon_variables`). The lines themselves stay in the sterile plot's measurement
records and are not copied. `models.py` checks that every number stands in its
quote and that the named plot points exist, and warns for a drawn muon line with no
variable. It is not a detector model.

**A63. Stretch data: the inputs of "Combine the W mass with shared uncertainties" (2026-12-26).**
`data/atlas/models/combine.json` has `type: "combine_facts"`: per experiment and
parton set the value, total error and proton-structure (PDF) error, the
correlations of the PDF errors, and the combinations and weights the study
prints, each node with a source, a quote and a locator, all from
arXiv:2308.09417. `models.py` requires every number to stand in its quote,
except the correlations, which are printed inside figures (`read_from:
"picture"`, quoting the caption). It is not a detector model.

**A64. The highest-energy cosmic rays: spectrum, exposure and arrays (2026-12-26).**
`data/atlas/models/cosmic-ray-count.json` has `type: "cosmic_ray_count_facts"`:
the sourced `facts` of `views/cosmic-ray-count-model.js` (Auger's fitted
spectrum, exposure and event counts, and the published areas, angles and
apertures of other arrays), `bins` (Table VI of the Auger spectrum paper),
`presets` (fact keys and an optional site id per array), `conventions` and
`references`. `models.py` requires exactly its `facts`, checks them and the bins
with the rules for sourced values, and requires the bins to add to the paper's
two totals. It is not a detector model either.

**A65. Neutron electric-dipole search: the numbers of its four knobs (2026-12-26).**
`data/atlas/models/neutron-edm.json` has `type: "neutron_edm_facts"`: the sourced
`facts` of `views/neutron-edm-model.js` (the PSI 2020 inputs and errors, the n2EDM
design and nEDM 2016 columns, the storage fit, earlier limits and two constants)
and `references`, the citation of each source id used. `models.py` requires
exactly its keys and checks them with the layer models' rules for sourced values;
the printed 90% limit must follow from the printed errors, and the fringe width
from the times. It is not a detector model.

**A66. Kaon or pion by timing: masses, lifetimes and timing layers (2026-12-26).**
`data/atlas/models/time-of-flight.json` has `type: "time_of_flight_facts"`: the
sourced `facts` of `views/time-of-flight-model.js` (speed of light, pion, kaon
and proton masses, pion and kaon mean lives, and the flight path, resolution and
published momentum reach of the ALICE and STAR timing layers,
with the momentum below which tracks curl up in ALICE's field) and `references`,
the citation of each source id used. `models.py` requires exactly its keys and
checks them with the layer models' rules for sourced values. It is not a
detector model.

**A67. Stretch data: solar neutrinos from three reactions (2026-12-26).**
`data/atlas/models/solar-neutrinos-three.json` has `type: "solar_facts"` and
`flux_unit` `10^6 cm^-2 s^-1`: SNO's three fluxes with their two-sided errors,
the two published flavour fluxes and their significance, the solar model's
flux, the elastic-scattering ratio and the 2011 total and survival probability
(`facts`), and the cited statements about the reactions (`formulae`).
`models.py` checks each sourced value and that every number and its errors stand
in the quote. It is not a detector model.

## 0. Ground rules

1. **Canonical data is JSON under `data/atlas/`**, one file per entity, human
   reviewed, diffable. HEP Graph is stdlib-only Python; JSON keeps that true
   (no YAML dependency). Generated bundles live under `static/atlas/generated/`
   and are never hand-edited.
2. **Provenance is data.** Every entity carries record-level `sources`. Every
   *critical* fact (coordinates, intervals, memberships, technical numbers,
   result claims, status) is a *sourced value* (§2.1), never a bare scalar.
3. **Unknown is a value.** `null` plus a `note` is correct when a source does
   not say. Fabricating a start date to make a card look complete is a P0
   defect.
4. **One canonical entity per real thing.** Aliases are lists on the entity.
   Super-K, Super-Kamiokande and SuperK are one experiment.
5. **Facility ≠ institution ≠ collaboration.** CERN exists three times with
   three ids and three roles (`facility:cern`, `institution:cern`,
   membership rows for `institution:cern` in collaborations). Fermilab the
   laboratory is `facility:fermilab`; Fermilab the collaboration member is
   `institution:fermilab`.
6. **Dates carry precision.** `"2008"` is a year, `"2008-09"` a month,
   `"2008-09-10"` a day; `approx: true` marks "~2030" and `planned: true`
   marks a date that has not happened.
7. **Evidence classes are displayed, not hidden.** A person drawn from a
   collaboration author list is labelled as such in the UI.

## 1. Identifiers

Ids are lower-case ASCII slugs with a typed prefix: `<type>:<slug>`.

| Prefix | Example | Notes |
| --- | --- | --- |
| `facility:` | `facility:fermilab`, `facility:lngs` | laboratory / observatory / site operator |
| `site:` | `site:surf-4850-level`, `site:fermilab-main-campus`, `site:south-pole-icecube` | one geographic point where a detector or machine physically is |
| `accelerator:` | `accelerator:lhc`, `accelerator:fermilab-main-injector` | |
| `beamline:` | `beamline:lbnf`, `beamline:numi`, `beamline:bnb`, `beamline:jparc-neutrino` | |
| `experiment:` | `experiment:dune`, `experiment:atlas`, `experiment:t2k` | |
| `detector:` | `detector:dune-fd1-hd`, `detector:super-kamiokande`, `detector:atlas` | |
| `collaboration:` | `collaboration:dune`, `collaboration:atlas` | |
| `institution:` | `institution:university-of-iowa`, `institution:cern` | |
| `person:` | `person:inspire:1019647` | INSPIRE author recid when resolved; `person:unresolved:<slug>` otherwise |
| `result:` | `result:atlas-higgs-observation-2012` | |
| `document:` | `document:dune-fd-tdr-vol-1` | |
| `topic:` | `topic:neutrino-oscillations` | |
| `src:` | `src:dune-collaboration-site`, `src:atlas-detector-jinst-2008` | |
| `tour:` | `tour:higgs-hunt` | A28: a guided tour; never referenced by another entity |

Rules: ids never change once published; renaming means adding an alias and
keeping the id. Slugs use `-` only. A slug should be recognisable by a
physicist without a lookup.

## 2. Shared value types

### 2.1 Sourced value

```json
{
  "value": <any JSON>,
  "sources": ["src:..."],
  "verified_at": "2026-09-16",
  "confidence": "verified" | "derived" | "approximate" | "uncertain",
  "note": "optional free text; REQUIRED when confidence != verified"
}
```

`sources` must be non-empty and every id must exist in `data/atlas/sources/`.
`verified_at` is the date an agent actually read the source. The validator
rejects a sourced value whose `sources` is empty.

### 2.2 Date

A string: `"YYYY"`, `"YYYY-MM"` or `"YYYY-MM-DD"`. Precision is the string
length. Or an object when qualifiers are needed:

```json
{ "date": "2030", "approx": true, "planned": true, "note": "DUNE FD1 physics start per 2024 project schedule" }
```

Only `date` is required inside the object. `approx` means the source gave an
approximate date; `planned` means the date is in the future relative to
`verified_at` of the enclosing sourced value. Seasons ("Spring 2008") are
stored as the month range's first month with `approx: true` and the season in
`note`.

### 2.3 Interval

```json
{
  "label": "Run 2",
  "status": "active",
  "start": <Date|null>,
  "end": <Date|null>,
  "sources": ["src:..."],
  "verified_at": "2026-09-16",
  "confidence": "verified",
  "note": ""
}
```

`status` is one of the experiment status enum (§4). `start: null` means "start
unknown", **not** "since forever"; the validator warns and the UI says
"start unknown". `end: null` with a non-terminal status means "ongoing at
`verified_at`". Intervals on one entity may not overlap unless they carry
different `label`s (e.g. `construction` and `commissioning` may overlap).

### 2.4 Quantity

```json
{
  "value": 1285,
  "unit": "km",
  "dimension": "length",
  "approx": true,
  "display": "~1300 km",
  "sources": ["src:dune-fd-tdr-vol-1"],
  "verified_at": "2026-09-16",
  "confidence": "verified",
  "note": "1284.9 km beam baseline, TDR Vol. I §1"
}
```

`label` (optional) says what the quantity is of, where the field's own name would mislead: a
`total_mass` that is the stock of liquid xenon is labelled "liquid xenon in all", so that it is not
read as the weight of the apparatus. Record cards and panels print it in place of the field name.

Recognised dimensions and units (the validator rejects mismatches):

| dimension | units |
| --- | --- |
| `length` | m, km, cm, mm |
| `mass` | kg, t, kt (1 kt = 1000 t) |
| `energy` | eV, keV, MeV, GeV, TeV |
| `power` | W, kW, MW |
| `luminosity` | cm^-2 s^-1 |
| `integrated_luminosity` | pb^-1, fb^-1, ab^-1 |
| `magnetic_field` | T |
| `depth_mwe` | m.w.e. |
| `muon_flux` | cm^-2 s^-1, m^-2 s^-1, m^-2 d^-1, cm^-2 min^-1 (A27) |
| `volume` | m^3, km^3 |
| `count` | (unit `""`) |
| `time` | s, ms, ns, d, yr |
| `angle` | deg, mrad |
| `temperature` | K, mK |
| `pressure` | bar, Pa |
| `frequency` | Hz, kHz, MHz, GHz |

`display` is the source-conventional string shown in the UI; `value`/`unit`
are for comparison and validation. A range is `{"min": 0.6, "max": 10, "unit": "GeV", ...}`
in place of `value`.

### 2.5 Coordinates

```json
{
  "lat": 44.3520, "lon": -103.7510,
  "precision_m": 200,
  "kind": "detector" | "campus" | "underground_lab" | "headquarters" | "approximate_region",
  "sources": ["src:..."], "verified_at": "...", "confidence": "verified", "note": ""
}
```

`kind` tells the geographic reviewer what the point represents. A globe marker
for a detector must have `kind: detector` or `underground_lab`; a
`headquarters` point may only be used for institutions.

### 2.6 External reference

```json
{ "doi": "10.1016/j.physletb.2012.08.020", "arxiv": "1207.7214", "inspire": 1124337,
  "url": "https://...", "report_number": "CERN-PH-EP-2012-218", "hepdata": "https://www.hepdata.net/record/ins1124337" }
```

All fields optional; at least one must be present where a reference is required.

## 3. Entities

Every entity has: `id`, `type` (the id prefix), `name`, `aliases: []`,
`summary: {"plain": "...", "technical": "..."}` (plain ≤ 60 words, written for
a newcomer; technical for a graduate student), `sources: []` (record-level),
`links: {"website": Sourced(url)|null, ...}`, `notes: []` (free text for
reviewers), `coverage: {"tier": "A"|"B"|"C"|"D"|"E", "researched": "none"|"partial"|"full", "validated": bool}`.
Fields marked **S** are sourced values (§2.1); **Q** are quantities; **I**
are interval lists; **C** are coordinates.

### 3.1 Facility (`data/atlas/facilities/<slug>.json`)

| field | type |
| --- | --- |
| `kind` | `accelerator_laboratory` \| `underground_laboratory` \| `neutrino_observatory` \| `astroparticle_observatory` \| `reactor_site` \| `spallation_source` \| `research_laboratory` \| `polar_station` \| `deep_sea_site` |
| `operator` | **S** string (e.g. "Fermi Research Alliance for the U.S. DOE") |
| `country` | ISO 3166-1 alpha-2 list (CERN: `["CH","FR"]`) |
| `primary_site_id` | `site:` id for the main marker |
| `site_ids` | all `site:` ids belonging to this facility |
| `accelerator_ids`, `beamline_ids` | |
| `intervals` | **I** (founded, operating, closed) |
| `status` | current status from §4 |
| `specs` | map of **Q** (e.g. `depth`, `overburden`, `beam_power`) |
| `topic_ids` | research areas |
| `related_facility_ids` | |
| `institution_id` | the `institution:` id that plays this lab's member role, or null |

### 3.2 Site (`data/atlas/sites/<slug>.json`)

| field | type |
| --- | --- |
| `facility_id` | owning facility or null (e.g. a reactor complex) |
| `coordinates` | **C** (required) |
| `setting` | `surface` \| `underground` \| `ice` \| `sea` \| `lake` \| `balloon` \| `mountain` |
| `depth` | **Q** `length` (rock overburden) and/or `depth_mwe` |
| `muon_flux` | **Q** `muon_flux` (A27): total cosmic-ray muon flux through a horizontal surface |
| `altitude` | **Q** `length` |
| `country` | ISO code |
| `place` | `{"city": "Lead", "region": "South Dakota", "country": "US"}` |

### 3.3 Accelerator

`kind` (`synchrotron`, `linac`, `storage_ring`, `collider`, `cyclotron`,
`booster`), `facility_id`, `site_id`, `particles: []`, `specs` (**Q**:
`beam_energy`, `cms_energy`, `circumference`, `length`, `peak_luminosity`,
`beam_power`, `protons_per_year`), `intervals` (**I**), `status`,
`feeds_accelerator_ids`, `serves_experiment_ids`, `beamline_ids`,
`document_ids`.

### 3.4 Beamline

`facility_id`, `accelerator_id` (parent), `primary_beam` (**S**: particle +
energy **Q**), `target` (**S** string), `secondary_beam` (**S**: e.g.
"muon neutrinos / antineutrinos, off-axis"), `specs` (**Q**: `beam_power`,
`proton_energy`, `peak_neutrino_energy`, `off_axis_angle`), `direction`
(**S** text), `near_detector_site_ids`, `far_detector_site_ids`,
`baselines: [{"from_site_id", "to_site_id", "distance": Q}]`, `intervals`,
`status`, `document_ids`.

### 3.5 Experiment

| field | type |
| --- | --- |
| `kind` | `collider` \| `fixed_target` \| `accelerator_neutrino` \| `reactor_neutrino` \| `solar_neutrino` \| `atmospheric_neutrino` \| `astrophysical_neutrino` \| `direct_dark_matter` \| `axion` \| `double_beta_decay` \| `neutrino_mass` \| `muon_precision` \| `rare_kaon` \| `long_lived_particle` \| `cosmic_ray` \| `gamma_ray` \| `heavy_ion` \| `cevns` \| `other` (an experiment can list a `secondary_kinds` array) |
| `collaboration_ids` | usually one |
| `team` | **S** string, only where `collaboration_ids` is empty: who did the work, as a sourced sentence the record page prints ("No named collaboration is recorded. Who did the work: …"). `notes` still says why there is no collaboration record. A collaboration record is written where the team signs as "the X Collaboration", or publications cite its papers under that name; a passing use of the word by others is not enough |
| `facility_ids`, `site_ids`, `detector_ids`, `beamline_ids`, `accelerator_ids` | |
| `topic_ids` | many-to-many |
| `intervals` | **I** — the historical model; must not collapse to one row when richer information exists |
| `status` | current status (§4) as of the newest `verified_at` |
| `physics_goals` | **S** list of short strings |
| `unique_capabilities` | **S** list |
| `energy_regime` | **S** string |
| `key_specs` | ordered list of `{"label": "Baseline", "quantity": Q}` shown by default (≤ 5) |
| `lineage` | `[{"experiment_id", "relation": "predecessor" \| "successor" \| "upgrade_of" \| "upgraded_to" \| "same_program" \| "complementary", "sources": [...]}]` |
| `external` | `{"inspire_experiment": recid, "greybook": "code", "wikidata": "Q..."}` |
| `document_ids`, `result_ids` | |

### 3.6 Detector

`experiment_ids`, `facility_id`, `site_id`, `technology` (**S** string such
as "single-phase liquid argon TPC"), `technology_class` (`lar_tpc`,
`water_cherenkov`, `liquid_scintillator`, `xenon_tpc`, `argon_tpc`,
`cryogenic_bolometer`, `germanium`, `scintillating_crystal`,
`general_purpose_collider`, `forward_spectrometer`, `ice_cherenkov`,
`sea_cherenkov`, `radio`, `air_shower_array`, `imaging_atmospheric_cherenkov`,
`gaseous_tpc`, `emulsion`, `tracking_calorimeter`, `haloscope`,
`spectrometer`, `other`), `intervals`, `status`, `specs` (**Q** map;
recommended keys per class in Appendix A), `subsystems: [{"name", "description": S}]`,
`document_ids`.

### 3.7 Collaboration

`experiment_ids`, `formation` (**S** Date), `intervals`, `status`,
`membership: {"as_of": "2026-09", "evidence_class": <§5>, "institution_count": S(int), "country_count": S(int), "member_count": S(int), "roster_source_ids": [...]}`,
`leadership: [{"role": "spokesperson", "person_id", "start", "end", "sources"}]`
(optional, sourced), `host_facility_id`, `host_site_id`.

Each of the three counts takes an optional `qualifier`: `over`, `about` or
`almost`, as its quote says ("over 5500", "about 240 people", "1500+"). The
validator rule `count-qualifier` fails where the quote and the field disagree. The
build writes them as `membership.qualifiers`, and every page prints the word before
the number.

Institution memberships are **not** embedded here; see §3.11.

### 3.8 Institution

`kind` (`university`, `national_laboratory`, `research_institute`,
`international_organization`, `agency`, `company`), `coordinates` (**C**,
`kind: campus|headquarters`), `place`, `country`, `external:
{"inspire_institution": recid, "ror": "https://ror.org/...", "grid": ""}`,
`facility_id` (if this institution operates a facility), `links.website`.

### 3.9 Person (`data/atlas/people/<slug>.json`)

Reuses HEP Graph identity: `id` is `person:inspire:<recid>` and
`external.inspire_author = <recid>`; `external.orcid` optional. Name-only
people are `person:unresolved:<slug>` and never receive a HEP Graph link.

```json
{
  "id": "person:inspire:1019647",
  "type": "person",
  "name": "Silvia Pascoli",
  "external": {"inspire_author": 1019647, "orcid": "0000-..."},
  "affiliations": [{"institution_id": "...", "start": Date|null, "end": Date|null, "role": <§6>, "sources": [], "verified_at": "", "confidence": ""}],
  "memberships": [{"collaboration_id": "...", "institution_id": "...", "start": Date|null, "end": Date|null, "role": <§6>, "evidence_class": <§5>, "sources": [], "verified_at": "", "confidence": ""}],
  "topic_ids": [],
  "hep_graph": {"available": true, "url": "/?source=1019647&mode=live"},
  "sources": []
}
```

`hep_graph.url` is derived at build time from the recid, never typed by hand.

### 3.10 Research topic (`data/atlas/topics/topics.json`, one file)

`[{"id": "topic:neutrino-oscillations", "name", "parent_id": "topic:neutrino-physics"|null, "question": "plain-language scientific question", "overview": "technical paragraph", "observables": ["..."], "sources": []}]`.
Depth ≤ 3. Topic ids referenced anywhere must exist here.

### 3.11 Institution membership (`data/atlas/memberships/<collaboration-slug>.json`)

```json
{
  "collaboration_id": "collaboration:dune",
  "as_of": "2026-09",
  "roster_sources": ["src:dune-institutions-page"],
  "default_evidence_class": "official_institution_list",
  "members": [
    {"institution_id": "institution:university-of-iowa", "start": null, "end": null,
     "evidence_class": "official_institution_list", "sources": ["src:dune-institutions-page"],
     "verified_at": "2026-09-16", "confidence": "verified", "note": "start date not published"}
  ]
}
```

Rule: `start: null` → UI shows "member as of <as_of>; join date not published".
The timeline treats a member with `start: null` as present only for years ≥
the collaboration's formation year and ≤ `as_of`, and labels this as
"membership history unknown" in the legend.

### 3.12 Major result (`data/atlas/results/<slug>.json`)

`experiment_ids`, `collaboration_ids`, `facility_ids`, `detector_ids`,
`date` (**S** Date; the publication or announcement date, say which in
`note`), `topic_ids`, `result_type` (`discovery`, `observation`, `evidence`,
`measurement`, `precision_measurement`, `limit`, `anomaly`, `first_detection`,
`technology_milestone`), `title` (the collaboration's wording), `summary`
(`plain`, `technical`), `why_it_matters`, `key_value` (**Q** or **S** string),
`significance` (**S** string exactly as reported, e.g. "5.9σ local"),
`publication` (External reference), `official_url` (**S**), `hepdata`
(url|null), `sources`.

A `key_value` that is a limit says so in its own `display`: it begins with
`<` or `>` (or words it, "excluded below"), followed where the source states
them by the confidence level and the mass it holds at ("< 3.4 x 10^-44 cm^2
(90% CL, at 55 GeV/c²)"). Cards and panels read the side from that wording
(`model.js` `boundOf`) and label the number "upper limit" or "lower limit".
A number of a limit paper that is not itself a limit (a detector's threshold)
carries a `label` that names it, and cards and panels use that label instead.
The validator (`limit-shown-bare`) and `tests/test_atlas_card_facts.py` reject
a limit result with a bare number.

The validator rejects a `discovery` whose `significance` note does not
exist; the scientific reviewer rejects a `discovery` whose source says
"evidence".

### 3.13 Technical document (`data/atlas/documents/<slug>.json`)

`doc_type` (`conceptual_design_report`, `technical_design_report`,
`technical_proposal`, `letter_of_intent`, `detector_paper`,
`performance_paper`, `physics_paper`, `run_plan`, `beam_design`,
`upgrade_report`, `public_note`, `hepdata_record`, `data_release`,
`software_documentation`, `review_article`), `date` (Date), `owner_ids`
(experiments, facilities, accelerators, beamlines, detectors, collaborations),
`reference` (External reference; `url` required), `volumes:
[{"title", "reference"}]` optional, `sources`.

### 3.14 Source (`data/atlas/sources/<slug>.json`)

```json
{
  "id": "src:dune-fd-tdr-vol-1",
  "type": "source",
  "source_type": "official_experiment_site" | "official_facility_site" | "experiment_registry" | "inspire_record" | "design_report" | "detector_paper" | "hepdata" | "pdg" | "institution_page" | "result_page" | "journal_article" | "arxiv" | "secondary",
  "rank": 1,
  "title": "Deep Underground Neutrino Experiment (DUNE) Far Detector Technical Design Report, Volume I: Introduction to DUNE",
  "publisher": "DUNE Collaboration / JINST",
  "url": "https://doi.org/10.1088/1748-0221/15/08/T08008",
  "reference": {"doi": "...", "arxiv": "2002.02967"},
  "accessed": "2026-09-16",
  "date": "2020-08",
  "excerpt": "optional ≤ 300 char quote supporting the claims that cite this source",
  "link_check": {"last_checked": null, "http_status": null, "redirect": null}
}
```

`rank` is the source-hierarchy position (1 = official experiment site … 12 =
secondary). The methodology document states when rank ≥ 11 is acceptable.

### 3.15 Coverage registry (`data/atlas/coverage/*.json`, merged at build)

```json
[{"name": "DUNE", "experiment_id": "experiment:dune", "category": "accelerator_neutrino",
  "facility": "Fermilab / SURF", "status": "construction", "tier": "A", "priority": 1,
  "researched": "full", "validated": true, "globe_ready": true,
  "missing_fields": [], "owner": "neutrino-lead", "notes": ""}]
```

Each workstream writes its own file (`coverage/<workstream>.json`); the build
merges them and fails on duplicate `experiment_id`. Every experiment named in
the specification's required-coverage sections appears here from day one, with `researched: "none"` until an agent does the
work. The registry is the honest statement of what the atlas covers.

## 4. Status enum

`proposed`, `approved`, `construction`, `commissioning`, `active`,
`shutdown` (temporary stop, e.g. LHC long shutdown), `upgrade`, `completed`
(data taking over, analysis may continue), `decommissioned`, `cancelled`,
`planned`.

Terminal statuses: `completed`, `decommissioned`, `cancelled`. A terminal
interval is an **event**: `end` is optional, and where given it may not precede
`start` (A3). (An earlier draft required an end here; it was withdrawn, because
the end of ALEPH's `completed` is not a fact anyone can source.)

Timeline semantics: at year *Y* an entity is **present** if some interval
covers *Y*; its **state** is that interval's status; a `proposed`/`planned`
state renders dimmed and never as "operating". An entity with no interval
covering *Y* is absent.

## 5. Membership evidence classes

| class | meaning | UI wording |
| --- | --- | --- |
| `official_roster` | collaboration's own member/author roster | "Collaboration roster" |
| `official_institution_list` | collaboration or lab published institution list | "Official institution list" |
| `publication_affiliation_current` | affiliation on a collaboration paper within the last 3 years of `as_of` | "Recent collaboration author affiliation" |
| `publication_affiliation_historical` | affiliation on an older collaboration paper | "Historical collaboration author affiliation" |
| `institutional_page` | the institution's own page says its group participates | "Institution states participation" |
| `derived` | inferred; must carry a `note` | "Derived; unverified" |

`derived` members never render as solid dots; they render hollow and are
excluded from counts labelled "member institutions".

## 6. Person roles

`faculty`, `staff_scientist`, `postdoc`, `graduate_student`,
`other_researcher`, `historical_member`, `unknown`. Assign anything other than
`unknown` only when a source states it (institution page, collaboration page).

## 7. Relationships (derived at build time from the fields above)

```
PERSON        --MEMBER_OF(interval, role, evidence)-->  COLLABORATION
PERSON        --AFFILIATED_WITH(interval, role)------->  INSTITUTION
INSTITUTION   --MEMBER_OF(interval, evidence)--------->  COLLABORATION
COLLABORATION --OPERATES----------------------------->  EXPERIMENT
EXPERIMENT    --LOCATED_AT---------------------------->  FACILITY / SITE
EXPERIMENT    --USES----------------------------------> DETECTOR
EXPERIMENT    --USES_BEAMLINE-------------------------> BEAMLINE
BEAMLINE      --FED_BY--------------------------------> ACCELERATOR
DETECTOR      --LOCATED_AT----------------------------> SITE
EXPERIMENT    --STUDIES-------------------------------> TOPIC
RESULT        --PRODUCED_BY---------------------------> EXPERIMENT
RESULT        --MEASURES------------------------------> TOPIC
EXPERIMENT    --PRECEDED_BY / SUCCEEDED_BY / UPGRADE_OF-> EXPERIMENT
DOCUMENT      --DESCRIBES-----------------------------> any owner
PERSON        --HAS_HEP_GRAPH_PROFILE-----------------> (HEP Graph, by INSPIRE recid)
```

The build emits these as an edge list in `generated/graph.json` so a later
feature (recommendations, theory groups, datasets, funders) can add edge
types without changing entity files.

## 8. Generated bundles (`static/atlas/generated/`)

| file | contents | loaded |
| --- | --- | --- |
| `manifest.json` | data version (content hash), build date, entity counts, timeline bounds, bundle sizes | first |
| `atlas.json` | facilities, sites, accelerators, beamlines, experiments (without long text), detectors, collaborations (without memberships), topics, lineage, intervals | first |
| `details.json` | what the first screen does not read of the records in `atlas.json`: plain summaries, specifications, technology, links | first panel, view, map or search |
| `text.json` | long text: technical summaries, physics goals, notes | on first panel open |
| `results.json` | all results | results mode / panel |
| `documents.json` | all documents | panel |
| `sources.json` | all sources | "Sources" disclosure |
| `institutions.json` | all institutions with coordinates | collaboration mode |
| `memberships/<collab>.json` | one collaboration's institution rows | collaboration selected |
| `people/<collab>/<institution>.json` | people for one institution in one collaboration | institution clicked |
| `search.json` | typed search index `[type, id, name, aliases, subtitle]` | search focus |
| `graph.json` | edge list (§7) | on demand |

Bundle budget: `atlas.json` + `manifest.json` ≤ 400 KB uncompressed was set
against the three-experiment pilot and is now a warning threshold rather than a
target; at 30 experiments the bundle is ~457 KB. The build fails above
3 MB raw or 500 KB gzipped (raised for A26) and prints per-type sizes, and the lazily loaded bundles (provenance,
sources, institutions, text, graph) are where growth is expected to land.

## 9. Validation (structural, build-failing)

Duplicate ids; unknown id prefix; dangling references (any `*_id`/`*_ids`);
missing coordinates on a site; latitude/longitude range; a `detector` marker
using `headquarters` coordinates; interval `end < start`; terminal status with
no end; overlapping same-label intervals; a result with no `sources` or no
`publication`/`official_url`; a `discovery` with empty `significance`;
quantity unit not in its dimension's list; sourced value with empty
`sources`; `confidence != verified` without a note; membership rows whose
institution has no coordinates; topic depth > 3; document with no `url`;
person id `person:inspire:` without a numeric recid; two institutions sharing
an INSPIRE institution recid or ROR; an experiment without a collaboration
**or** an explicit `notes` entry saying why; an experiment with no facility and
no site.

Historical tests (§60 of the specification) live in `tests/test_atlas_history.py`
and assert sampled-year states from the researched intervals.

## 10. Research output format for agents

Research agents return **files**, not prose: the JSON entity files above,
written into `data/atlas/…`, plus a short `RESEARCH_LOG` entry
(`docs/atlas-worklog/<agent>.md`) containing: scope, entities written, sources
added, conflicts found (claim / source A / source B / chosen / why),
unresolved fields, confidence. The orchestrator runs the validator on the
result before review.

## Appendix A — recommended detector spec keys by technology class

| class | keys |
| --- | --- |
| `lar_tpc` | `total_mass`, `active_mass`, `fiducial_mass`, `drift_length`, `readout` (S), `cryostat_count`, `drift_field`, `module_count` |
| `water_cherenkov` | `total_mass`, `fiducial_mass`, `pmt_count`, `tank_height`, `tank_diameter`, `photocoverage` |
| `liquid_scintillator` | `target_mass`, `fiducial_mass`, `pmt_count`, `energy_resolution` (S) |
| `xenon_tpc` / `argon_tpc` | `target_mass`, `active_mass`, `fiducial_mass`, `threshold` (energy), `depth`, `shielding` (S), `exposure` |
| `general_purpose_collider` | `length`, `diameter`, `total_mass`, `solenoid_field`, `toroid_field`, `tracker` (S), `calorimeters` (S), `muon_system` (S), `pseudorapidity_coverage` (S), `trigger_rate` |
| `ice_cherenkov` / `sea_cherenkov` | `instrumented_volume`, `sensor_count`, `string_count`, `depth_min`, `depth_max`, `energy_range` (S) |
| `haloscope` | `cavity_volume`, `magnetic_field`, `frequency_range`, `temperature` |
| `air_shower_array` | `area`, `station_count`, `altitude`, `energy_range` (S) |
| `imaging_atmospheric_cherenkov` | `telescope_count`, `mirror_area`, `energy_range` (S), `altitude` |
| `cryogenic_bolometer` / `germanium` | `isotope` (S), `isotope_mass`, `enrichment` (S), `temperature`, `depth` |
