# HEP Atlas architecture

HEP Atlas is a source-backed geographic and historical knowledge graph of
experimental high-energy physics. Its primary visualisation is a globe, but the
globe is a view over the graph, not the product. HEP Graph — the existing
researcher-to-researcher network over live INSPIRE data — is unchanged by it and
remains the people layer; the two connect through INSPIRE author identifiers.

```text
HEP Atlas
├── People        → HEP Graph (live INSPIRE, existing app)
├── Globe         → facilities, sites, experiments, collaborations, institutions
├── Research      → hierarchical topics
├── Major Results → curated, sourced result registry
└── History       → intervals on every entity and relationship
```

## 1. Layers

| Layer | Where | Nature |
| --- | --- | --- |
| Canonical data | `data/atlas/**/*.json` | Human-reviewed, one file per entity, diffable, provenance-carrying |
| Schema and rules | `hepgraph/atlas/schema.py` | Enums, units, date/interval semantics, derived-state rules |
| Geometry | `hepgraph/atlas/geo.py` | Geodesy and GeoJSON for the local-map layer: lengths, perimeters, spherical areas, centroids, azimuths, bbox, validation, simplification (A25) |
| Loader | `hepgraph/atlas/load.py` | Reads the canonical tree into a typed in-memory model |
| Validator | `hepgraph/atlas/validate.py` | Structural, referential, temporal, provenance, geometric and unit checks |
| Build | `hepgraph/atlas/build.py` | Generates the browser bundles under `static/atlas/generated/` |
| Link checker | `hepgraph/atlas/linkcheck.py` | Manual, polite; records link status back into source records |
| OSM extractor | `scripts/atlas_osm_extract.py` | Manual, one Overpass request; writes *draft* geometry records a researcher finishes by hand (A25) |
| Scaffold | `hepgraph/atlas/scaffold.py` | Creates skeleton files so adding an experiment is one command |
| Page list | `hepgraph/atlas/pages.py` | Title, description and address of every page (`pages.json`); the server's HTML head, sitemap and robots.txt |
| Freshness | `scripts/atlas_freshness.py` | What has gone out of date as of a day; run every morning by `.github/workflows/atlas-data.yml` |
| Importer | `scripts/atlas_import.py` | Adds results and collaboration rosters from a spec, refusing any quote its source does not contain |
| Server | `hepgraph/server.py` | Additive routes `/atlas`, `/atlas/<type>/<slug>`, `/atlas/<file>`, `/sitemap.xml` and `/robots.txt`; no change to HEP Graph routes |
| Browser app | `static/atlas/` | Vanilla HTML/CSS/JS, vendored WebGL library, no build step |

The canonical data is never read by the browser. The browser reads only
generated bundles, so runtime browsing makes essentially no external requests
— in deliberate contrast to HEP Graph, whose pathfinding is live against
INSPIRE.

**One exception, added with the local-map layer (A25):** a local map route
(`/atlas/map/<slug>`) offers OpenStreetMap standard basemap tiles behind the
to-scale geometry, which are fetched from `openstreetmap.org` while that
route is open. They are optional and toggleable (`bm=0` hides them), need no
API key and cost nothing; on tile failure the features still render on the
dark background and a notice says the basemap is unavailable. Nothing else in
the application fetches anything at runtime, and no other route loads tiles.
The geometry itself is atlas data and is never fetched from a third party at
runtime — it is built into `geometry/<slug>.json` like every other bundle.

## 2. Ontology

The full contract is `docs/HEP_ATLAS_ONTOLOGY.md`; the v0.2 amendment block at
its top is normative where it differs from the body. In summary:

- **Entities**: facility, site, accelerator, beamline, experiment, detector,
  collaboration, institution, person, result, document, topic, source.
- **Facility ≠ institution ≠ collaboration.** CERN is a facility, an
  institution and a collaboration member, with three ids and three roles.
- **Geography lives on sites.** An experiment has `facility_roles` (host, beam
  source, detector host, prototype host); a detector has `placements` with role
  and dates, so ICARUS can sit at Gran Sasso, then CERN, then Fermilab.
- **Relations have one canonical direction**; inverses are derived at build
  time, so two agents editing different partitions cannot desynchronise them.
- **Specs are typed quantities** with dimension and unit, not free text, so a
  1300 m versus 1300 km error is mechanically detectable.
- **Provenance is a value type.** Critical facts carry `sources`,
  `verified_at`, `confidence` and a claim-level `quote` or `locator`.
- **Membership carries an evidence class** — official roster, official
  institution list, INSPIRE author profile, current or historical publication
  affiliation, institutional page, self-reported, derived — and the interface
  says which one it is in words.

## 3. Temporal model

Every entity carries intervals with status, start, end, precision and sources.
Dates are strings whose precision is their length, optionally with `earliest`,
`latest`, `display` and a `planned` flag meaning "this comes from a schedule".

At build time each entity is reduced to `state_segments`: run-length-encoded
`[m0, m1, status, certainty]` in months since 1950-01. The slider, range mode,
playback and the historical tests all read that one structure.

- **Presence** is the existence hull from the earliest start to the earliest
  terminal event (or the build date).
- **State** at a time is chosen among covering intervals: operational statuses
  beat proposed/planned, then the latest start wins, then a fixed rank.
- **Certainty** is `certain` when the whole selection lies inside the interval
  at its stated precision, otherwise `possible`, which the globe hatches.
- Open intervals extend to the build date, not to the date someone verified
  them, so two records verified months apart behave identically.

This is what makes "show me 1995" defensible: nothing is displayed as operating
unless a sourced interval says it was.

## 4. Provenance and the source hierarchy

Sources are records with a type whose rank is derived, an access date, and a
retrieval mode (full text, partial, summary, failed). A value may not cite a
source that failed to retrieve, and a verbatim quote may not come from a
summarised retrieval. Rank ordering runs from the official experiment site
through laboratory sites, experiment registries, design reports, detector
papers, HEPData and the Particle Data Group, to journals and, last, secondary
sources. A `verified` value must cite something better than a secondary source.

The build splits provenance out of the main bundle into `provenance.json`,
keyed by entity and JSON pointer, so the globe stays small while every claim in
a panel can still be expanded to "why is this here".

## 5. Ingestion pipeline

```text
research agent (writes JSON + sources)
      ↓  validator (structure, references, time, units, geometry, provenance)
domain review  →  independent verifier (different agent, re-opens the sources)
      ↓  build (bundles, derived inverses, state segments, coverage outputs)
functional / UX / performance testing
      ↓  release
```

Adding an experiment is: `python -m hepgraph.atlas.scaffold experiment <slug>`,
fill the skeleton, add sources, validate, build. The coverage registry records
what is covered and what is only identified; `data/atlas/coverage/backlog.json`
holds every experiment named in the coverage scope that has not been researched
yet, so incompleteness is visible rather than implied.

## 6. Frontend rendering

The library choice and its justification are in
`docs/HEP_ATLAS_GLOBE_LIBRARY.md`. The application is plain modules loaded by
`static/atlas/index.html`: data loader, hash router and URL state, globe
renderer, timeline, detail panels, collaboration mode, topic mode, results
mode, search, and a non-WebGL fallback that renders the same data as lists and
tables. Bundles load lazily: the globe needs the manifest and `atlas.json`;
text, provenance, results, documents, institutions, memberships and people
arrive only when something asks for them. A collaboration's people are fetched
per institution, so ATLAS-scale rosters never load at once.

### What the first screen downloads

A cold first visit to `/atlas` (the Start card over the globe, 1440x900, response
bodies as served with gzip) is measured by `tests/browser_atlas_first_load.cjs`,
which holds a ceiling of 2,213,982 bytes and prints every file with
`HEP_FIRST_LOAD_ALL=1`. On 25 December 2026 it was 1,749,035 bytes in 77 requests
(2,175,472 in 81 before the work described here). Merged with the other branches the same day it is
1,773,388 bytes in 79 requests; the table is of the first figure. On 26 December, with
`details.json` split off, it was 1,595,403 bytes in 79 requests (1,809,688 just before), and
`atlas.json` was 276,491 of them:

| part | files | bytes |
| --- | --- | --- |
| the globe library, the Earth picture, the country lines and the land outline | 4 | 883,969 |
| `atlas.json` (466,484) and `manifest.json` (6,339) | 2 | 472,823 |
| the modules that `app.js` and `phone.js` import statically | 55 | 265,952 |
| the page and its nine stylesheets | 10 | 70,834 |
| Inter's Latin file and the interface's thirteen symbols | 2 | 49,572 |
| the door's four pictures | 4 | 5,885 |

What waits, and for what:

- `search.json` (140,711 bytes) for the first focus of the search box, together with
  `results.json`, which ranks a record by its topics (`js/search.js` takes a `load()`).
- `results.json` (178,863) and `documents.json` (24,359) for the first reader: a record
  panel, the Results or Documents list (`js/modes.js` draws the list's heading over
  "Loading the results…", then the list, or a message with Retry), a view, the search, or
  a result's place on the globe. An address that opens on one of the lists gets its data
  before the first draw.
- The notation face `stix-two-math-subset.woff2` (56,244) for the first Greek letter,
  superscript or operator on the page. The symbols the interface draws (× ▶ ⋯ ← → and
  eight more) are `stix-two-math-interface.woff2`, 1,316 bytes
  (`static/atlas/vendor/README.md` says how to add one).
- `details.json` (197,778) for the first record, view, local map or use of the search box: the parts of the records in
  `atlas.json` that the first screen does not read (`docs/HEP_ATLAS_BUNDLES.md`).
- `js/fallback.js` for a page without WebGL, which is the only page that runs it.
- As before: the local map, the views' drawing code and stylesheets, three.js, the
  export code, `provenance.json`, `sources.json`, `text.json` and the institutions.

`manifest.json` lists each generated file with its size only. It gave a SHA-256 for each
of several hundred files, which does not compress and which nothing read (26,860 bytes).

To keep it so: a module that only a later page runs is loaded with `import()` from that
page; a bundle is asked for by its first reader, not in `app.js`'s `main()`; a symbol
shown on the first screen is one of the thirteen, or is added to them.
`tests/test_atlas_first_load.py` checks the import graph, the page's stylesheets, the
two font ranges and the known files against the ceiling without a browser.

Not done, with what each would save (estimates, as served):

- `atlas.json` still carries fields the first screen does not read (`lineage`, `placements`,
  `document_ids` and others). Moving one is a line in `schema.DETAIL_FIELDS`, if its readers
  all wait for `details.json`; each is worth 3 to 10 kB.
- `js/panels.js` and the eight modules only it imports (about 51 kB) are not run until a record is
  opened, but `app.js` calls into them in many places.
- `land-110m.json` (27,372) is the flat land drawn until the Earth picture arrives and
  kept if it never does. Fetching it only on that failure would change how the globe
  looks while it loads.
- The globe library (481,568) and the Earth picture (333,232) are the first screen.
- The door's pictures are minified SVG already (5,885 for the four).

### 6a. Addresses

Every record, map, view and tour is a page with an address of its own:

| Address | Opens |
| --- | --- |
| `/atlas` | the globe; `?m=results`, `topic`, `docs`, `tours` open the lists |
| `/atlas/<type>/<slug>` | a record, e.g. `/atlas/experiment/dune` |
| `/atlas/map/<facility>` | a local map |
| `/atlas/view/<name>/<arg>` | a figure, e.g. `/atlas/view/limits/wimp-si` |
| `/atlas/tour/<slug>?step=<n>` | a guided tour |

The query holds settings (`y`, `r`, `theme`, filters), never the page. The server fills the
page's `<title>`, description, canonical address, link-preview tags and a plain-text heading
from `pages.json`, answers 404 for a slug the Atlas does not have, and lists every page in
`/sitemap.xml`. The browser keeps the title in step (`js/page-title.js`); a test compares the
two for every page. `js/address.js` is the only module that spells or reads an address:
write links with `routeHref()`.

The host in canonical addresses comes from `HEPGRAPH_SITE_URL` (default
`https://hep-graph.vercel.app`), never from the request.

Until December 2026 the page was written after a hash (`/atlas#/experiment/dune`). Those
links are read for good, and rewritten to the form above when opened.

### 6b. Local map view

The to-scale campus view (`/atlas/map/<facility-slug>`) implements
`docs/HEP_ATLAS_GEOMETRY.md` §4. It is a separate surface from the globe, not
a zoom level of it: the globe is a sphere of facilities; this is a Web
Mercator plan of one campus with a metre scale bar.

**Module map.** `static/atlas/js/localmap.js` owns the whole view — layout,
Leaflet instance, feature drawing, left-hand list, drawer and depth diagram.
`static/atlas/js/mapstyle.js` holds the four encoding tables and the legend
rows, as data, so nothing about how a feature looks is decided inside the
renderer. `app.js` contributes one block: it puts `.is-map-route` on
`#atlas-main`, points `panels.js` at the drawer's panel container, and hands
the route to `localmap.show()`. `panels.js` contributes one exported hook,
`localMapLinks(record)`, which renders the "Open local map" section for any
record carrying `map_id` or `geometry_map_ids`; the facility renderer and the
no-WebGL fallback table both offer it.

**Route and state.** `state.js` knows `map` as a route type and carries three
extra params, written only while a map route is active: `lv` (comma list of
visible level ids; absent means all), `bm` (`0` hides the basemap), and `sel`
(the entity id in the drawer, or a `geometry:` id for a context feature that
depicts no entity). The existing `y`/`r` timeline state applies unchanged, so
a link can name a campus, a level, a selection and a year at once. Everything
round-trips through back/forward, because selections are `pushState` and the
view is rebuilt from `popstate` like every other route.

**Layout.** Three columns: the layers-and-places list, the map stage, and a
collapsible drawer. The map holds at least 60 % of a 1280 px viewport with the
drawer open and the rest of the stage when it is shut. At ≤ 760 px the columns
stack (map, then list) and the drawer becomes a bottom sheet.

**Styling.** Four encodings, each on its own channel so none can be read as
another: feature **type** (line weight, fill, base hue), **status at the
selected year** resolved from `state_segments` through
`model.js statusForTimeline` (dash pattern; amber for construction and
commissioning, grey for finished), **level** (a pale casing behind subsurface
features), and **representation** (stroke opacity plus a text badge).
Boundaries and inferred-direction lines keep their own dot pattern, because
that pattern is what identifies them; their status reads from hue and from the
list. A feature outside the selected year is hidden, and only comes back —
ghosted — when "show features outside the selected year" is on. "Depth view"
opens an explicitly labelled vertical section with a metres axis; it is never
a second plan.

**Accessibility.** The left list is the accessible equivalent of the map, not
a summary of it: a browser test asserts the set of listed features equals the
set of drawn ones, and every row states the feature's type, level, status,
positional accuracy and representation class in words. Toggles are buttons
with `aria-pressed`; selection is announced through an `aria-live` region; the
map surface is `role="application"` with an `aria-label` that names the
keyboard alternative; the legend explains all four encodings as text; Escape
closes the depth diagram, then the drawer, then (through `app.js`) the route,
returning focus to whatever opened each. Colours are the existing dark-theme
tokens, and the a11y suite measures the rendered contrast of the view's own
text.

**Lazy loading and tiles.** Leaflet 1.9.4 is vendored at
`static/atlas/vendor/leaflet/` and its script and stylesheet are injected on
the first map route, never during the globe's cold load; the per-map geometry
bundle (`geometry/<slug>.json`) is fetched at the same moment. A browser test
asserts that loading the globe requests neither. The basemap is OpenStreetMap
standard tiles — no key, nothing paid, the mandatory attribution always
visible, and toggleable; on repeated tile failure the features stay on the
dark background and a notice says the basemap is unavailable. Those tile hosts
are the one third-party origin in the server's CSP, and only under `img-src`.

**Projection.** Web Mercator, with the opening view computed analytically
from the record's own `center` and `extent_m` — never `fitBounds` over the
features, because several maps carry an `inferred_direction` line hundreds of
kilometres long (T2K 295 km, CNGS 731 km) and fitting those would zoom the
campus out to nothing for a line that is not a structure. Those lines are
themselves trimmed where they leave 1.4 × the map's extent, and the tooltip
and shape facts say the line is drawn cut off and give its full length.
A map whose centre lies inside a polar cap (|lat| > 85°) cannot use Web
Mercator at all — Leaflet clamps latitude at ±85.0511 and projecting the view
corners yields NaN — so it gets a local azimuthal-equidistant projection in
metres (the axis convention of EPSG:3031 for the southern cap). There the
arrow is labelled "grid north (0° meridian)", because true north is not a
direction at the pole, and the basemap toggle is disabled with a notice
saying OpenStreetMap's tiles cannot represent latitude 90°.

**Point features.** About a quarter of the real geometry is `Point`: a
cavern, an instrument or an array whose footprint no source gives. Leaflet's
default would be a pin marker, which asserts a footprint; instead each is
drawn to scale as a circle of its own `accuracy_m` with a screen-sized centre
mark, and its row, tooltip and the legend all say "position only — no sourced
footprint".

**The selected entity.** If the reader selects an entity whose shapes the
timeline excludes, the map would otherwise be silent about why its panel is
open and its shape absent. That entity's shapes are drawn ghosted anyway,
with a notice in the drawer and on the map naming the years its own
`state_segments` cover and a button that sets the timeline to them. The
override is narrow: it does not touch level toggles, unselected features, or
the global "show features outside the selected year" switch.

**What it refuses to do.** It draws nothing the build did not emit: an entity
with no sourced shape appears in the "Unlocated / geometry not verified" list
with its reason and research backlog, never as an invented circle. A failed
bundle fetch renders an error with a retry, never an empty map, because a
campus with no structures on it reads as a claim.

### 6c. When the globe draws

globe.gl draws the whole scene on every animation frame for as long as its
loop runs, whether or not anything moved. On a machine without a graphics
card that is most of a core, and it went on while a plot or an activity
covered the globe. `createDrawSchedule` in `static/atlas/js/globe.js` keeps
the loop for the times there is something to draw:

- never while a full-page view or a local map holds the stage (`app.js`
  calls `setPaused` for every view and map route, and before the globe's
  first frame when a link opens straight onto one), and never while the tab
  is hidden;
- for `REST_AFTER_MS` (2 s, longer than the library's own transitions) after
  the last change. A change is any call that hands the globe something (data,
  a camera position, a size, an offset: every setter of the globe object is
  wrapped), any camera movement (a drag's coast, a flight), any input on the
  stage (pointer down or move, wheel, touch, key, focus), a caption pass, a
  graphics context that the browser took away and gave back;
- for as long as something moves by itself: the opening auto-rotation, which
  runs until the reader first touches the globe, and a flowing beam in view
  (`beamFlowInView`: an end on the near side and the arc's box on the stage).

Waking loses no input: OrbitControls takes pointer, wheel and touch events in
its own listeners, loop or no loop, and applies them on the next frame, which
the wake-up asks for in the same task as the event. New code that changes
what the globe shows through a setter of the globe object needs nothing more;
code that changes it another way calls `drawSchedule.wake()`.
`tests/test_atlas_idle.py` drives the schedule with its own clock;
`tests/browser_atlas_idle.cjs` counts frames in the page.

The library also starts four frame tickers as its file is read, for
throw-away instances it makes to list its settings, and never stops them:
four callbacks on every animation frame for as long as the page lives.
`loadVendorScript(..., { dropFrames: true })` in `app.js` does not grant an
animation frame that the script asks for while it is itself being read, so
those tickers never start. With both in place a page left alone asks for no
animation frame at all.

## 6a. Clustering, semantic zoom and filters

`static/atlas/js/globe.js` rebuilds the globe's marker/arc layer only on
real state changes — initial load, a camera zoom, a timeline move, a filter
change, or entering/leaving a collaboration — never per animation frame.
Each rebuild:

* **Coordinates.** `coordsOf()` reads either the flat dev-fixture shape
  (`{lat, lon}`) or the real build's nested shape
  (`{coordinates: {lat, lon, approximate}}`, A9/A23); a marker whose entity
  carries `coordinates.approximate: true` (typically a campus-grade point
  standing in for a not-yet-pinned hall) renders as a dashed, unfilled
  glyph and its accessible name gets an "(approximate location)" suffix —
  shape encodes it for sighted users, the label for everyone else. The
  fallback tables carry the same distinction as a "Location" column.
* **Semantic zoom (§70).** Below `FACILITY_CLUSTER_ALTITUDE` nearby
  facilities render individually; at or above it they merge into a cluster
  marker (§17). Below `SITE_VISIBLE_ALTITUDE` site/experiment-tier markers
  are drawn at all; above it only the facility tier is (far zoom = "major
  facilities only"). Site markers are intentionally **not** geometrically
  clustered — each stays individually addressable by id — since the far
  zoom tier already keeps them off-screen entirely and merging them would
  make specific caverns/halls unreachable by direct id (used elsewhere for
  timeline/testing).
* **Clustering algorithm.** A single-pass greedy radius merge
  (`clusterByRadius`): each item joins the first existing cluster within a
  radius (degrees) of that cluster's running centroid, else it starts a new
  one. The radius scales with camera altitude (`facilityClusterRadiusDeg`,
  `institutionClusterRadiusDeg`) and uses the shortest signed longitude
  delta so clustering near the antimeridian doesn't see a false 350°+ gap.
  Grid-bucket clustering was tried first and rejected: two markers a few
  hundred km apart can fall into different buckets purely from where the
  grid lines land, which is exactly the class of bug this feature exists to
  fix (see the CERN/LNGS example below).
* **Cluster expansion always disables clustering for the whole tier, not
  just the clicked pair** (`expandTargetAltitude`). A first version zoomed
  in exactly enough to separate the *clicked* cluster's own two members by
  their angular spread — this broke down the moment a cluster sat inside a
  denser region than that pair alone: the wave-3 tree has a run of ~14
  European facilities each within a few hundred km of a neighbour (CERN,
  LNGS, Brokdorf, DESY, Leibstadt, Karlsruhe, …), so zooming in "just
  enough" for one pair routinely landed the camera at an altitude where
  that pair separated into two *different* clusters, each freshly
  re-merged with other nearby facilities the click never mentioned —
  `facility:cern` never appeared as its own marker no matter how many
  times "CERN, Brokdorf" was clicked. The fix: every activation zooms below
  the fixed altitude at which clustering turns off for that entire tier
  (`FACILITY_CLUSTER_ALTITUDE` for facilities; `MIN_CLUSTER_ALTITUDE` for
  institutions, which have no intermediate gate — see below), which is
  local-density-independent by construction and also guarantees
  termination: altitude strictly decreases on every activation, converging
  to `MIN_CLUSTER_ALTITUDE` (clustering off for every tier, everywhere) in
  a bounded number of clicks regardless of how tightly packed the region
  is.
* **Institutions.** In collaboration mode, institution dots cluster the
  same way, at every zoom level (not just "far"), since a single
  collaboration can have hundreds of members in a small region.
  `INSTITUTION_ARC_THRESHOLD` (150) is a real constant, not a heuristic:
  above that many rendered (post-filter, post-timeline) members, arcs
  default off for that collaboration (`isArcsForcedOff()`), and app.js
  resets the `arcs` URL/UI state accordingly the first time a large
  collaboration is entered. The "Show institution connections" checkbox
  always reflects and controls exactly what's drawn — it is never silently
  overridden — so re-enabling it after the reset still works.
* **Arcs are capped to what's drawn.** An institution connection arc exists
  only for the currently visible/clustered institution marker set (a
  cluster gets one arc to its centroid, not one per member), so zooming out
  to cluster institutions also shrinks the arc count, and arc dash
  animation is off unconditionally (a continuously re-animated dash on a
  couple hundred arcs was a standing per-frame cost regardless of user
  interaction — REVIEW_performance.md P1-3).
* **Label budget (§70, "do not show 5,000 labels simultaneously").**
  `LABEL_BUDGET` (40) caps simultaneously visible marker *labels* — glyphs
  and click/focus targets are never hidden by the budget, only the text
  caption. It is applied by `declutterLabels` (globe.js) to the captions that
  are actually on screen, after overlap removal: that pass measures every
  marker box after each (throttled) camera change and hides — as
  `.atlas-marker.is-label-hidden`, `visibility: hidden` — the caption of any
  marker that would overlap a higher-priority one (selected > hovered or
  focused > cluster badge > facilities hosting more experiments), cover another
  facility's glyph, or run past the stage edge. A hidden caption returns on
  hover or keyboard focus. Cluster badges (the count *is* the label), the
  selected marker and the hovered marker always count toward the budget first.
* **Filters** (`static/atlas/js/filters.js`) are pure predicate functions —
  `facilityMatches`, `siteMatches`, `experimentMatches`,
  `collaborationMatches`, `institutionMatches` — shared verbatim by
  `globe.js` (marker/cluster visibility), `fallback.js` (the no-WebGL
  tables) and the filter panel's own per-option counts, so a filtered-out
  entity disappears from every surface identically. Facets: experiment
  status (the exact derived status at the selected year, A3), the coarser
  active/completed/planned era group (a relabelling of `model.js`'s
  `statusEra`, never a second ranking rule), research topic (hierarchical —
  selecting a parent matches every descendant, `buildTopicIndex`), facility
  kind, experiment kind, and geographic region (`REGION_BY_COUNTRY`, a
  static ISO-3166 alpha-2 → continent table; an unmapped code is visible as
  "Unknown" rather than silently dropped). Facets AND together; multiple
  values within one facet OR. A site itself carries no kind/topic of its
  own, so an experiment-kind/topic filter matches a site through the
  experiments hosted there (`buildSiteExperimentIndex`); an institution
  matches through its collaboration's experiment(s), and status/era facets
  don't apply to institutions at all (a membership row has no lifecycle
  status). Filters live in the URL (`t`, `s`, `er`, `fk`, `ek`, `rg` — the
  first two predate the filter panel and are reused with comma-separated
  OR-lists) alongside the existing timeline/mode/collab state, so they are
  deep-linkable and survive reload and back/forward through `state.js`'s
  existing `navigate`/`init` contract.

Concrete example this design fixed: in the real bundle, CERN and LNGS
(Laboratori Nazionali del Gran Sasso, ~730 km apart) sat close enough on
screen at the default overview zoom that clicking the CERN marker could hit
LNGS's DOM element instead — a real, user-visible bug, not just a
performance concern. Clustering the two into one "2 facilities" marker
(expandable by click or Enter) removes the overlap entirely: there is
exactly one hit-testable element at that position until the user zooms in
or expands it.

## 7. HEP Graph integration

People reuse INSPIRE author identifiers. Where a person is resolved, the build
derives a link into HEP Graph's existing researcher view; no pathfinding,
identity or evidence logic is duplicated. Unresolved people are kept, labelled,
and never linked. The atlas adds no write paths and no new upstream requests to
the existing application.

## 8. Deployment

The atlas is served by the same Python handler as HEP Graph, from static files
with a content-hashed data version. Generated bundles are cacheable for five
minutes; the application shell is not cached. Nothing in the atlas holds server
state, so it is unaffected by the per-process job and cache behaviour that
governs HEP Graph's live searches.
