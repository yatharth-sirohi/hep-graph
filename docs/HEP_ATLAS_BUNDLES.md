# HEP Atlas generated bundles (v0.2)

`hepgraph/atlas/build.py` turns `data/atlas/` into the files under
`static/atlas/generated/`.  **This document is the contract the globe frontend
codes against.**  The ontology (`docs/HEP_ATLAS_ONTOLOGY.md`, amendments
A1-A22) governs the *input*; this governs the *output*.

Rules that hold for every bundle:

* **Canonical JSON.** `json.dumps(sort_keys=True, ensure_ascii=False)` with no
  indentation, plus a trailing newline (A11; bundles are compact since the
  2026-10 release — authored records under `data/atlas/` keep `indent=2`).  Byte-for-byte deterministic: two builds of
  the same data produce identical files.  `build.py --check` rebuilds into a
  temporary directory and fails when anything differs.
* **No provenance in the hot path.** `atlas.json` carries *stripped* values
  only.  `sources`, `verified_at`, `confidence`, `note`, `quote` and `locator`
  for every field move to the lazily loaded `provenance.json` (A14).
* **Derived fields are added here, never authored.** Inverse relations (A1),
  `status`, `state_segments`, `hep_graph`, source `rank` and `cited_by`,
  coverage `validated` / `globe_ready`, and the A25 map links
  `facility.map_id`, `site.map_id` and
  `{accelerator,beamline,detector}.geometry_map_ids`.
* **Months.** Every month index is *months since 1950-01*
  (`(year - 1950) * 12 + (month - 1)`).  Dates before 1950 give negative
  indices; nothing is clamped.  `manifest.epoch` states the epoch.
* **Size.** The build fails when `atlas.json` exceeds 3 000 000 bytes or
  500 000 bytes gzipped (raised from 1.5 MB raw for the A26 coverage wave) and
  prints a per-type size table; the pilot budget is 400 KB for
  `atlas.json` + `manifest.json` together.  A `geometry/<slug>.json` bundle
  fails the build above 2 000 000 bytes (A25), a `plots/` file (A33) above
  120 000 bytes and `plots/index.json` above 40 000.

## Caching (closes P2-2 / part of P1-2 in `REVIEW_performance.md`)

Every response under `/atlas/**` — the app shell, vendored JS, and every
generated bundle — is served by one Python handler,
`hepgraph.server.Handler.respond_atlas`, in both places this runs:

* locally, via `python -m hepgraph.server`;
* in production, because `pyproject.toml` names `hepgraph.server:Handler` as
  the entry point Vercel's Python runtime loads (see
  `docs/VERCEL_SEARCH_EXECUTION_AUDIT.md` §"Runtime"). `vercel.json` carries
  no `routes`/`headers`/static-build config of its own, so there is no
  separate static-hosting layer with independent caching rules to keep in
  sync with the Python one.

Because both environments are the same code path, the bundle-versioning
question (revalidation vs. immutable content-hashed URLs) has one answer
instead of two designs to keep aligned. This build picked **ETag
revalidation over content-hashed URLs**:

* `respond_atlas` computes a strong ETag (`"` + first 32 hex chars of the
  SHA-256 of the file's bytes + `"`) for every file it serves, cached
  in-process keyed by `(path, mtime_ns, size)` so an unchanged file is not
  re-hashed on every request.
* Every response carries `Cache-Control: public, max-age=0, must-revalidate`
  — the browser always revalidates — and, since the 2026-10 release,
  `Vercel-CDN-Cache-Control: max-age=86400, stale-while-revalidate=604800`,
  which only Vercel's CDN reads (it never reaches the browser). Files under
  `/atlas` change only with a deployment, and a deployment starts with an empty
  edge cache, so no reader is served the previous build; before this, every
  file of every page load was a serverless invocation counted against the
  per-address request budget. A browser-visible `stale-while-revalidate` was
  tried first and made Firefox's background revalidations stall page loads.
* A request with a matching `If-None-Match` gets a bodyless `304`; a stale
  or absent one gets the normal `200` with the full bytes and a fresh ETag.

This was chosen over content-hashed, immutably-cached URLs
(`atlas.<hash>.json`, `Cache-Control: max-age=31536000, immutable`) because
that design needs `build.py` (owned by another workstream during this pass)
to rewrite every bundle reference in `manifest.json`/`index.html`/`loader.js`
to a hashed path, and needs a second, unhashed manifest URL to bootstrap the
lookup — real value once the build genuinely never touches an old path
byte-for-byte, but more moving parts than this pass's scope of
`loader.js`/`server.py` justified. Revalidation gets the same practical
result for this app (an unchanged reload costs one small request instead of
re-downloading ~4.9 MB of bundles) with a change contained to the server and
the loader's fetch options. Revisit content-hashed URLs if the entity that
owns `build.py` wants immutable, CDN-cacheable bundle URLs independent of a
live round trip.

`static/atlas/js/loader.js` fetches every bundle without `cache: 'no-store'`
now (default browser cache mode), so the conditional-GET machinery above is
actually used; `manifest.json` is fetched the same way — "revalidated", per
the product requirement, means the browser always asks the server whether
its copy is current, which `max-age=0, must-revalidate` guarantees regardless
of cache mode.

## Stripping rules

| input shape | shape in `atlas.json` |
| --- | --- |
| Sourced value `{"value": V, "sources": …}` | `V` |
| SList `[Sourced<T>, …]` | `[T, …]` |
| Quantity | `{"value", "unit", "dimension", "display", "approx"}` (`min`/`max` instead of `value` for a range) |
| Coordinates | `{"lat", "lon", "precision_m", "kind"}` plus `"approximate": true` when the canonical confidence is approximate/uncertain (A23); the globe draws such points in the approximate style and the panel says "Approximate location" |
| Interval | `{"label", "status", "start", "end", "kind"}` (`specs` kept when present) |
| Date object `{"date": D, …}` | `D` when it carries no qualifier, else `{"date", "approx", "planned", "display"}` |
| Placement / facility role / leadership / lineage / membership row | its non-provenance keys |

A stripped `start` / `end` is always the plain `"YYYY[-MM[-DD]]"` string or a
date object as above, never a `ParsedDate`.

## Provenance pointers

`provenance.json` is keyed by entity id, then by a **JSON pointer into the
authored record** (RFC 6901: `/` separated, array indices are numbers).

```
"experiment:demo": {
  "/key_specs/0/quantity": {
    "sources": ["src:demo-tdr"], "verified_at": "2026-09-16",
    "confidence": "verified", "note": "", "quote": null, "locator": "Vol. I §1.2"
  }
}
```

Membership rows live under the collaboration id with pointers of the form
`/members/3`; person rows under the person id (`/memberships/0`).

---

## `manifest.json`

Loaded first, on every page view.

```json
{
  "schema": "hep-atlas/0.2",
  "version": "9f2c4d6a1b0e5837",
  "build_date": "2026-09-16",
  "epoch": {"year": 1950, "month": 1},
  "counts": {
    "facilities": 1, "sites": 2, "accelerators": 1, "beamlines": 1,
    "experiments": 1, "detectors": 1, "collaborations": 1, "institutions": 2,
    "people": 2, "results": 1, "documents": 1, "topics": 3, "sources": 8,
    "memberships": 1, "coverage": 1
  },
  "timeline": {"min_month": 210, "max_month": 920, "min_year": 1967, "max_year": 2026},
  "bundles": {
    "atlas.json": {"bytes": 23456},
    "memberships/demo.json": {"bytes": 1234}
  }
}
```

`bundles` lists every other generated file with its size; the page asks it whether a
bundle exists before fetching one (`loader.isBundleListed`). It carries no per-file hash:
the manifest is part of the first screen's download, and a hash for each of several hundred
files was most of its size while nothing read them. `version` covers all the content, and the
server sends each file's own hash as its ETag.

`version` is the first 16 hex characters of the SHA-256 of every generated
file's content except `manifest.json` itself, so it changes exactly when the
data changes.  `timeline.min_month` / `max_month` span every entity's
`state_segments`.

## `atlas.json`

Loaded first.  One key per entity type, each an object keyed by id.

```json
{
  "schema": "hep-atlas/0.2",
  "version": "9f2c4d6a1b0e5837",
  "build_date": "2026-09-16",
  "facilities": {"facility:demo-lab": { … }},
  "sites": {"site:demo-lab-campus": { … }},
  "accelerators": { … }, "beamlines": { … }, "experiments": { … },
  "detectors": { … }, "collaborations": { … }, "topics": { … },
  "maps": {"map:demo-lab": { … }}
}
```

`institutions`, `results`, `documents`, `sources` and people are **not** in
`atlas.json`; they have their own bundles.  Long text is not here either
(see `text.json`), nor are the fields that nothing on the first screen reads
(see `details.json`).

A record, using `experiment:demo` (abridged, real fixture output):

```json
{
  "id": "experiment:demo",
  "type": "experiment",
  "name": "Demo Experiment",
  "aliases": ["DEMO", "Demo Neutrino Experiment"],
  "kind": "accelerator_neutrino",
  "secondary_kinds": ["atmospheric_neutrino"],
  "collaboration_ids": ["collaboration:demo"],
  "facility_roles": [{"facility_id": "facility:demo-lab", "role": "host", "start": null, "end": null}],
  "facility_ids": ["facility:demo-lab"],
  "beamline_ids": ["beamline:demo-beam"],
  "accelerator_ids": [{"id": "accelerator:demo-synchrotron", "start": "2010-03", "end": null}],
  "topic_ids": ["topic:neutrino-oscillations", "topic:cp-violation-leptons"],
  "intervals": [
    {"label": "proposal", "status": "proposed", "start": "2005", "end": "2008", "kind": "lifecycle"},
    {"label": "Run 2", "status": "active", "start": "2017", "end": null, "kind": "run"}
  ],
  "state_segments": [[660, 671, "proposed", "possible"], [816, 920, "active", "certain"]],
  "status": "active",
  "lineage": [],
  "site_ids": ["site:demo-far-cavern"],
  "detector_ids": ["detector:demo-far-detector"],
  "result_ids": ["result:demo-oscillation-observation-2020"],
  "document_ids": ["document:demo-tdr"],
  "coverage": {"tier": "A", "researched": "full", "validated": true, "globe_ready": true}
}
```

* `state_segments` is `[[m0, m1, status, certainty], …]`, both months
  inclusive, contiguous runs of equal `(status, certainty)` over the entity's
  existence hull (A3).  `status` may be `"unrecorded"`.  `certainty` is
  `"certain"` or `"possible"` (hatched).
* `status` is the derived state at the build date, which A10 requires to equal
  the authored `status`.
* `detector.experiment_ids` holds ids only. An authored `{id, note, sources}` entry is
  reduced to its id; the note and sources are in `provenance.json`.
* Derived inverse lists, added per A1:
  `facility`: `site_ids`, `accelerator_ids`, `beamline_ids`, `institution_id`,
  `experiment_ids`, `document_ids`;
  `accelerator`: `beamline_ids`, `serves_experiment_ids`,
  `fed_by_accelerator_ids`, `document_ids`;
  `beamline`: `experiment_ids`, `document_ids`;
  `experiment`: `facility_ids`, `site_ids`, `detector_ids`, `result_ids`,
  `document_ids`, plus inverse `lineage` rows (`successor`, `upgraded_to`, and
  the mirror of `same_program` / `complementary`);
  `detector`: `document_ids`;
  `collaboration`: `experiment_ids`, `document_ids`;
  `site`: `document_ids`.

## `details.json`

`{entity_id: {field: value}}`: the fields of `schema.DETAIL_FIELDS`, taken out of the
`atlas.json` records.  They are the plain summary, `specs`, `key_specs`, `technology`,
`subsystems`, `links`, `external`, `energy_regime`, `operator_text` and `observables`.
A record has here exactly the listed fields it has at all, with the values and shapes the
stripping rules give; the two files together are the whole record.  (`specs` inside an
interval stays with the interval.)

```json
{
  "experiment:demo": {
    "summary": {"plain": "A fictional long-baseline neutrino experiment used to test the atlas."},
    "key_specs": [
      {"label": "Baseline",
       "quantity": {"value": 1285, "unit": "km", "dimension": "length", "display": "~1300 km", "approx": true}}
    ],
    "external": {"inspire_experiment": 1234567, "greybook": "DEMO", "wikidata": null}
  }
}
```

Loaded with the first record panel, view, local map or use of the search box.  `loader.getDetails()` fetches it once
and writes the fields back onto the records in memory, so code that draws a record reads them
as if they had always been there.  Whatever draws one of these fields **awaits `getDetails()`
first** (`panels.render`, `views/host.js`, the local map and the search's `load` in `app.js`, and the facility sheet do): before
that a missing field means "not fetched", not "not recorded".  A script or test that needs
whole records reads both files and merges them.

To add a field: list it in `DETAIL_FIELDS`, and run `tests/browser_atlas_first_load.cjs`, which
fails when anything reads a listed field before the file has arrived.

## `provenance.json`

Loaded on first panel open.  `{entity_id: {json_pointer: record}}`, where the
record is `{"sources", "verified_at", "confidence", "note", "quote",
"locator"}`. Anything the author did not give is left out.

## `text.json`

Loaded on first panel open.  `{entity_id: {field: value}}` for the long-text
fields of `schema.LONG_TEXT_FIELDS`:

```json
{
  "experiment:demo": {
    "summary_technical": "Long-baseline nu_mu -> nu_e appearance with a 10 kt LArTPC far detector.",
    "notes": [],
    "physics_goals": ["Measure delta_CP", "Determine the neutrino mass ordering"],
    "unique_capabilities": ["Wide-band beam with a 1285 km baseline"]
  },
  "topic:neutrino-physics": {"overview": "Neutrinos are neutral leptons interacting only weakly."}
}
```

## `pages.json`

Read by the server, not the browser. `{"pages": {"<type>/<slug>":
[title, description]}}`, one row per record, local map, view and tour, and the pages the
layer models (A32) and published plots (A33) name. `hepgraph/atlas/pages.py`
builds it and turns it into each page's HTML head and `/sitemap.xml`
(docs/HEP_ATLAS_ARCHITECTURE.md §6a).

`"share": {"<type>/<slug>": title}` gives the link-preview title (`og:title`) where it is
not the page's title: cut to 60 characters, or told apart from a page of the same name.
Every description is 160 characters at most.

## `results.json`

Not part of the first screen.  Loaded by the first thing that reads it: a record panel,
the Results list, the search box, a view, or an address that names a result or opens on
the list (and at start on a page without WebGL, whose tables list the results).

```json
{"result:demo-oscillation-observation-2020": {
  "id": "result:demo-oscillation-observation-2020",
  "type": "result",
  "name": "Observation of demo oscillations",
  "title": "Observation of demo oscillations",
  "result_type": "observation",
  "date": "2020-03-15",
  "date_kind": "publication",
  "month": 843,
  "announced": "2020-02-11",
  "published": "2020-03-15",
  "experiment_ids": ["experiment:demo"],
  "collaboration_ids": ["collaboration:demo"],
  "facility_ids": ["facility:demo-lab"],
  "detector_ids": ["detector:demo-far-detector"],
  "topic_ids": ["topic:neutrino-oscillations"],
  "key_value": null,
  "key_value_text": "sin^2(2 theta) = 0.5",
  "significance": "5.2σ",
  "publication": {"doi": "10.0000/demo-result", "arxiv": "2003.00001", "inspire": 1790000},
  "official_url": "https://example.org/demo-experiment/results/2020",
  "official_url_kind": "official",
  "hepdata": null,
  "summary": {"plain": "The experiment saw neutrinos change type over 1300 kilometres."}
}}
```

`month` is the result date in months since the epoch, so the slider can filter
without re-parsing dates.  `claim`, `why_it_matters` and the technical summary
are in `text.json`.

`official_url_kind` (added for A4) is derived, never authored: `null` when
`official_url` is absent, else `"arxiv"` or `"doi"` when the URL normalises to
the same target as `publication.arxiv` (an `arxiv.org/abs/<id>` or `/pdf/<id>`
link, any version suffix) or `publication.doi` (a `doi.org/<doi>` link,
case-folded), else `"official"`. This lets the panel avoid showing the same
target twice under both its real link and a redundant "Official page" —
across the generated bundle 37 of 109 results had `official_url` equal to
their own arXiv link before this was added.

## `documents.json`

Not part of the first screen.  Loaded with the first record panel or when the Documents
list is opened.

`{document_id: stripped record}` — `doc_type`, `date`, `owner_ids`,
`reference`, `volumes`, `source_id`, `name`, `summary.plain`.

## `sources.json`

```json
{"src:demo-tdr": {
  "id": "src:demo-tdr",
  "type": "src",
  "source_type": "design_report",
  "rank": 4,
  "title": "Demo Experiment Technical Design Report",
  "publisher": "Demo Collaboration",
  "url": "https://doi.org/10.0000/demo-tdr",
  "archive_url": null,
  "accessed": "2026-09-16",
  "date": "2015-06",
  "excerpt": "The far detector holds 10 kt of liquid argon.",
  "retrieval": "full_text",
  "link_check": {"last_checked": null, "http_status": null, "redirect": null},
  "cited_by": {"experiment:demo": ["/key_specs/0/quantity", "/intervals/1"]}
}}
```

`rank` is always the derived A18 rank of `source_type`; whatever the file said
is ignored.  `cited_by` maps each citing entity id to the sorted list of JSON
pointers that cite it (record-level citations use the pointer `"/sources"`).

## `institutions.json`

`{institution_id: stripped record}` with `coordinates`, `place`, `country`,
`countries`, `kind`, `external`, `facility_id`, `parent_institution_id`,
`name`, `aliases`, `summary.plain`, and two derived fields: the
`collaboration_ids` this institution is a member of, and `rosters`, how each is
known: `{collaboration_id: ["paper" | "list", date]}` (`paper`: printed on a
collaboration paper of that date; `list`: on the collaboration's own list).

## `memberships/<collaboration-slug>.json`

Loaded when a collaboration is selected.

```json
{
  "collaboration_id": "collaboration:demo",
  "as_of": "2026-09",
  "membership_history": "partial",
  "roster_sources": ["src:demo-institution-list"],
  "roster_snapshots": [{"as_of": "2026-09"}],
  "formation": "2005-06",
  "counts": {"confirmed": 2, "undated": 0},
  "members": [
    {
      "institution_id": "institution:university-of-iowa",
      "name": "University of Iowa",
      "country": "US",
      "coordinates": {"lat": 41.6611, "lon": -91.5302, "precision_m": 100, "kind": "campus"},
      "start": null, "end": null,
      "known_since": "2012", "known_until": "2026-09",
      "known_since_month": 744, "known_until_month": 920,
      "evidence_class": "official_institution_list",
      "evidence_label": "On the official institution list (as of 2026-09)",
      "render": "solid",
      "counted": true,
      "note": "join date not published; first seen on the 2012 roster",
      "source_index": 0
    }
  ]
}
```

`source_index` is this row's position in the *authored* roster file, before
the display sort below reorders `members`. The collaboration's provenance
pointers (`/members/3`) are RFC 6901 pointers into that authored order, so a
client resolving one into an institution name (Task A4's claim labels) must
look up `source_index === 3`, not array position 3 of the sorted list.

`render` / `counted` / `counts` are evaluated **at the build date**; the
frontend recomputes them per slider year with the A5 rule using `start`,
`end`, `known_since`, `known_until`, `as_of` and `membership_history`.
`evidence_label` is the exact A19 wording with its placeholders filled.
A member whose institution has no coordinates keeps its row (with
`"coordinates": null`) and is simply not drawn.

## `people/<collaboration-slug>/<institution-slug>.json`

Loaded when an institution dot is clicked.  Rows whose membership names no
institution go to `people/<collaboration-slug>/_unknown.json`.

```json
{
  "collaboration_id": "collaboration:demo",
  "institution_id": "institution:university-of-iowa",
  "people": [
    {
      "id": "person:inspire-1019647",
      "name": "Demo Spokesperson",
      "start": "2012", "end": null,
      "evidence_class": "official_roster",
      "evidence_label": "On the collaboration's own member list (as of 2026-09)",
      "evidence_date": "2026-09",
      "hep_graph": {"available": true, "url": "/?source=1019647&mode=live"}
    }
  ]
}
```

`hep_graph.url` exists only for `person:inspire-*` ids; an unresolved person
gets `{"available": false}` and no URL.


## `atlas.json` &rarr; `maps` (A25)

One entry per local map, keyed by `map:<slug>`.  Present and empty when no
campus has been researched, so the frontend can rely on the key.

```json
"map:demo-lab": {
  "id": "map:demo-lab",
  "name": "Demo Laboratory \u2014 main campus",
  "facility_id": "facility:demo-lab",
  "site_ids": ["site:demo-lab-campus"],
  "center": {"lat": 41.8325, "lon": -88.2525},
  "extent_m": 3000,
  "levels": [{"id": "surface", "name": "Surface", "kind": "surface", "depth_m": null},
             {"id": "ring-tunnel", "name": "Synchrotron tunnel (9 m below grade)",
              "kind": "underground",
              "depth_m": {"value": 9, "unit": "m", "dimension": "length", "display": "9 m",
                          "approx": false}}],
  "feature_count": 4,
  "to_scale_count": 3,
  "unlocated_count": 1,
  "linked_map_ids": [],
  "attribution": ["\u00a9 OpenStreetMap contributors (ODbL-1.0)"],
  "bundle": "geometry/demo-lab.json",
  "coverage": {"tier": "A", "researched": "partial"},
  "state_segments": [[214, 214, "active", "possible"], [215, 920, "active", "certain"]],
  "status": "active"
}
```

* `center` is the stripped Coordinates reduced to `lat`/`lon`; its kind,
  precision and sources are in `provenance.json` at `/center`.  It is the
  default camera position, nothing more.
* `levels[].depth_m` strips like any Quantity: numbers here, sources in
  `provenance.json`.
* `to_scale_count` excludes `inferred_direction` features, which are
  directions rather than structures.
* `linked_map_ids` is the authored list **union** the derived ones: the map
  of any far site a beamline of this facility points at, and the map of any
  `related_facility_ids` entry that has one.
* `attribution` is the sorted unique `"<attribution> (<licence name>)"` of
  every feature that carries a licence; the browser shows it on the map.
* `state_segments` and `status` are the **facility's**.  A map is a view of a
  facility and never claims a history of its own.

## `geometry/<map-slug>.json` (A25)

Lazy, one per map, loaded only when a `/atlas/map/<slug>` route opens.  The build
fails when one exceeds 2 MB.

```json
{
  "schema": "hep-atlas/0.2",
  "version": "9f2c4d6a1b0e5837",
  "build_date": "2026-09-16",
  "map": { "…the stripped map record…",
           "unlocated": [{"entity_id": "experiment:demo", "entity_name": "Demo Experiment",
                          "entity_type": "experiment", "reason": "…", "backlog": "…",
                          "sources": ["src:demo-experiment-site"]}],
           "schematics": [{"title": "… (schematic, not to scale)", "url": "https://…",
                           "source_id": "src:demo-lab-site", "note": "…"}] },
  "bbox": [-88.2787324, 41.8287752, -88.2481587, 41.8382248],
  "attribution": ["\u00a9 OpenStreetMap contributors (ODbL-1.0)"],
  "features": [{
    "id": "geometry:demo-synchrotron-ring",
    "name": "Demo Synchrotron tunnel, full ring",
    "feature_type": "ring", "level_id": "ring-tunnel",
    "entity_id": "accelerator:demo-synchrotron", "entity_type": "accelerator",
    "entity_name": "Demo Synchrotron", "site_id": "site:demo-lab-campus",
    "representation": "derived", "accuracy_m": 120, "method": "…", "depth_m": null,
    "geometry": {"type": "LineString", "coordinates": [[-88.2545, 41.8382248], …]},
    "measured": {"length_m": 3300.0007, "area_m2": null, "centroid": [-88.2545, 41.8335]},
    "checks": [{"kind": "length", "expected_m": 3300.0, "measured_m": 3300.0007,
                "unit": "m", "tolerance": 0.02, "passed": true,
                "sources": ["src:demo-lab-site"]}],
    "state_segments": [[588, 599, "active", "possible"], …], "status": "active",
    "provenance": {"sources": ["src:demo-lab-site"], "verified_at": "2026-09-16",
                   "confidence": "derived", "locator": "…", "quote": null, "note": "…"},
    "license": null, "osm": null
  }],
  "source_titles": {"src:demo-lab-site": {"title": "…", "url": "https://…",
                                          "source_type": "official_facility_site"}},
  "entity_index": {"accelerator:demo-synchrotron": ["geometry:demo-synchrotron-ring"]}
}
```

* `features` are sorted by `id`.  Coordinates are emitted with **7 decimals**
  (about 11 mm), which is what makes the bundle byte-deterministic.
* `geometry` is the **bare GeoJSON object** — the authored value's `sources`,
  `confidence`, `locator`, `quote` and `note` are in `provenance` on the same
  feature (a geometry bundle is already lazy, so its provenance travels with
  it rather than going to `provenance.json`).
* `measured` is recomputed by the build, never authored: geodesic length (a
  polygon's is its outer-ring perimeter), spherical-excess area, and a
  representative centroid.
* `checks[].expected_m` and `measured_m` are in the base unit of the kind —
  metres, square metres, or **degrees** for an `azimuth`; `unit` says which.
  `passed` is `true`/`false`, and `null` only for a row that could not be
  executed (which the validator reports as an error, so it should never
  reach a committed bundle).
* `state_segments` come from the feature's own `valid` window when it has one
  (the entity's segments clipped to the window; uncovered months are `unrecorded` — a window is a structure's lifetime, never an operating state), otherwise from the entity it depicts.  A
  context feature with neither is `null` and is drawn in every year.
* `bbox` is `[minLon, minLat, maxLon, maxLat]` over every feature, `null`
  when the map draws nothing yet.
* `source_titles` covers every source cited anywhere in the bundle — features,
  checks, unlocated rows, level depths, schematics and the map record — so
  the panel can name a source without loading `sources.json`.
* `entity_index` maps an entity id to the features that depict it, so the
  drawer can highlight every shape of one machine at once.  Context features
  depict nothing and are absent from it.

## `tours.json` (A28)

Lazy: the player loads it when a tour is opened, never at first paint. One file
(about 130 KB for the six launch tours; every claim carries its quote so a step
needs no other bundle).

```json
{
  "schema": "hep-atlas/0.2",
  "build_date": "2026-10-26",
  "order": ["tour:neutrino-oscillation-story", "..."],
  "tours": {
    "tour:neutrino-oscillation-story": {
      "id": "tour:neutrino-oscillation-story", "name": "...", "summary": "...",
      "audience": "...", "estimated_minutes": 12,
      "sources": ["src:..."],
      "steps": [{
        "id": "t2k", "title": "...", "text": "one or two sentences",
        "year": 2014, "select": "experiment:t2k", "camera": {"lat": 36.4, "lng": 139.0, "altitude": 0.4},
        "href": "?y=2014#/experiment/t2k",
        "claims": [
          {"covers": "295 km away", "ref": "experiment:t2k", "field": "key_specs.Baseline",
           "value": "295 km", "sources": ["src:t2k-nim-2011"], "quote": "...", "locator": "...", "confidence": "verified"},
          {"covers": "...", "quote": "...", "locator": "...", "sources": ["src:..."], "confidence": "verified", "verified_at": "2026-10-26"}
        ],
        "question": {"prompt": "...", "answer": "...", "claims": [], "calculation": [
          {"name": "L", "ref": "experiment:t2k", "field": "key_specs.Baseline", "unit": "m", "value": 295000.0, "display": "295 km"},
          {"name": "t", "expression": "L / c", "unit": "s", "digits": 3, "value": 0.000984}]}
      }]
    }
  }
}
```

`select`, `map`, `view` and `year` are optional and omitted when absent;
`href` is omitted when a step names none of them. `covers` is a verbatim phrase of
`text` (or of the question's `prompt`/`answer`, then with `"in"`). It is not in
`provenance.json` or the sources' `cited_by`: a tour walks through entities, it
does not cite them. Rules: `docs/HEP_ATLAS_ONTOLOGY.md` A28.

## `models/<detector-slug>.json` and `models/index.json` (A32)

Lazy: a model is fetched when it opens, the index by the gallery and the pickers.
Built by `hepgraph/atlas/models.py` from `data/atlas/models/`; with no model
records there is no `models/` file. The page asks the manifest whether a detector
has a model (`models/<slug>.json` in `bundles`); nothing is added to the detector
record. Everything is in metres and already added up: the viewer converts nothing.
`version` is the data version. Floats are rounded to 6 decimals.

```json
{
  "schema": "hep-atlas/0.2", "slug": "cms", "detector_id": "detector:cms", "name": "CMS",
  "template": "collider-barrel", "level": "layered",
  "configuration": {}, "frame": {"origin": "…", "floor_y": -7.3, "floor_sourced": false},
  "bounds": {"min": [-7.3, -7.3, -12.85], "max": [7.3, 7.3, 12.85]},
  "size_text": "21.6 m long, 14.6 m across",
  "layers": [{
    "id": "solenoid", "name": "Superconducting solenoid", "role": "magnet", "what": "…",
    "ghost": false, "ghost_reason": null, "drawn_note": null, "beyond_envelope": null,
    "geom": {"kind": "tube", "axis": "z", "r0": 3.15, "r1": 3.462, "z0": -6.25, "z1": 6.25,
             "at": [0, 0, 0], "mirror": false},
    "facts": [{"label": "Inner diameter",
               "quantity": {"display": "6.3 m", "quote": "…", "locator": "…", "sources": ["src:…"],
                            "confidence": "verified"}}],
    "material": null
  }],
  "field": [], "not_drawn": [],
  "fire": {"ok": true}, "envelope": null, "size_note": null, "muon_loss": null,
  "text": "…generated description…", "version": "…"
}
```

`draws` (only when the model says it) is `whole`, `outer_structure`,
`main_volume` or `part`, in the bundle and in the model's index row; a lone
`support` layer that is a whole outline then carries `role_words`, said instead of
its role's label. A `strings` or `ground_units` geom may carry `unit_word`.

`envelope` is `{geom, facts}` or null, and `size_note` is what the notes of the
envelope's written-out numbers say (a disagreement with the Atlas record), or
null. `muon_loss` is `{gev, quantity}` or null. A `field` entry is `{id, region,
kind, peak, quantity}` with `value` (T) or `integral` (T m). `not_drawn` is
`[{name, reason}]`. A fact's quantity also carries `value` and `unit` as printed,
and `note` when there is one; a size printed as a label on a drawing has no
`quote`.

`bounds` covers the drawn layers only; `size_text` comes from the envelope, or,
without one, from the sourced numbers of an array or the sizes of the parts
(never counting a wall that is only drawn).
`facts` lists each dimension that is not a bound once, then the beam hole and the
`at` positions; a `from_spec` fact copies the detector's quantity and adds
`"from_spec": "<key>"`. The fields of each `geom` are listed at the top of
`static/atlas/js/model3d/shapes.js`. `geom.kind` is `tube`,
`box`, `sphere`, `cone`, `planes`, `toroid`, `dipole`, `strings`, `ground_units`
or `surface_units`. The index is

```json
{"schema": "hep-atlas/0.2", "version": "…", "models": {"cms": {
  "name": "CMS", "template": "collider-barrel", "level": "layered", "size_text": "…",
  "bounds": {}, "layer_count": 9, "sourced_count": 8, "fire": {"ok": true, "reason": null}}}}
```

`models/shaft-ride.json` (the muon waypoints of the shaft ride, from
`data/atlas/models/shaft-ride.json`, `type: "flux_waypoints"`) is built by the
same module.

`models/discovery-higgs.json` (A36) is `data/atlas/models/discovery-higgs.json` as
authored: the sourced `facts` and reported `stages` of "Watch a discovery grow"
(`views/discovery.js`). `models/discovery-oscillation.json` is the same for neutrino
oscillation; no page reads it yet. Like the other files that are not detector models they are not
in `models/index.json`.

`models/bend.json` (A43) is `data/atlas/models/bend.json` with every model reference
replaced by the sourced value that model's record holds (the value node, with
`from_model` added): the `formulas`, the three `detectors` (`field`, `groups` of
measured points, `published` resolutions) and the ALICE `reasons` of
`/atlas/view/bend` (`views/bend.js`). It is not in `models/index.json`.

`models/decay-check.json` (A47) is `data/atlas/models/decay-check.json` as
authored, the particle values of `/atlas/view/decay-check`; also not in
`models/index.json`.

`models/find-particle.json` (A42) is `data/atlas/models/find-particle.json` as
authored. Its events are not a bundle: `events.path` names
`static/atlas/events/*.bin.gz` (layout in `scripts/atlas_dimuon.py`), which only
`/atlas/view/find-particle` fetches and unpacks.

`models/baseline-map.json` (A44, `baseline_map.py`) is
`data/atlas/models/baseline-map.json` as authored, read by `views/baseline.js`;
it is not in `models/index.json`.

`models/z-peak.json` (A53) is `data/atlas/models/z-peak.json` as authored, read
by `views/z-peak-model.js`. It is not in `models/index.json`.

`models/muon-wiggle.json` (A54) is `data/atlas/models/muon-wiggle.json` as
authored: the sourced values of `/atlas/view/muon-wiggle`
(`views/muon-wiggle.js`). It is not in `models/index.json`.

`models/double-beta-reach.json` (A51) is `data/atlas/models/double-beta-reach.json`
as authored: the sourced `constants`, `isotopes`, counting `window`, `method`,
published `cases` and `comparisons` of `/atlas/view/double-beta-reach`
(`views/double-beta-reach.js`), which also reads the double-beta-decay plot's bundle
for the observed limits. It is not in `models/index.json`.

`models/recoils.json` (A56, `recoil_facts.py`) is `data/atlas/models/recoils.json` plus
`curve` (the points of the published limit it names, with sources and locator), the lazy
bundle of `/atlas/view/recoils` (`views/recoils.js`). It is not in `models/index.json`.

`models/count-to-rate.json` (A59) is `data/atlas/models/count-to-rate.json` as
authored: the `cases`, `controls`, `methods`, `papers` and `fc_table` of
`/atlas/view/count-to-rate` (`views/count-to-rate.js`). It is not in
`models/index.json`.

`models/flavour-reach.json` (A60) is `data/atlas/models/flavour-reach.json` as
authored, for `/atlas/view/flavour-reach` (`views/flavour-reach.js`): `facts`,
`nuclei`, the current `limits`, the design `aims`, the review's `published` scales
and `statements`. It is not in `models/index.json`.

`models/g-2-inputs.json` (A55) is `data/atlas/models/g-2-inputs.json` as authored,
read by `views/g-2-inputs-model.js`. It is not in `models/index.json`.

`models/sterile-consistency.json` (A62) is `data/atlas/models/sterile-consistency.json`
as authored, read by `views/sterile-consistency-model.js` together with the three
panel bundles of the sterile-neutrinos plot. It is not in `models/index.json`.

`models/solar-neutrinos-three.json` (A67) is
`data/atlas/models/solar-neutrinos-three.json` as authored, read by
`views/solar-neutrinos-three-model.js`. It is not in `models/index.json`.

`models/cosmic-ray-count.json` (A64) is `data/atlas/models/cosmic-ray-count.json` as
authored: the sourced `facts`, the paper's counts per energy `bins` and the `presets`
of `/atlas/view/cosmic-ray-count`. It is not in `models/index.json`.

`models/powers-of-ten.json` (A34, `scale_stops.py`) is the lazy bundle of
`/atlas/view/powers`: `person: {m}`, `detector_slug`, `cavern` (`name` and
`length`/`width`/`height`), `ring` (`name`, `site`, `circumference`, `outline` as
`[east, north]` metres from the site: the geometry record's outline, moved as a
whole so that it passes through the site; `shift_m` says how far; `outline_m`,
`outline_sources`, `outline_locator`) and `earth` (`name`, `mean_radius`,
`centre: {lat, lon}`). Each length is `{m, display, quote, locator, sources,
confidence, note?}`.

`models/seminar-kits.json` (A50) is `data/atlas/models/seminar-kits.json` as
authored: the ready-made lists of `/atlas/view/kit/<id>` (`views/kit.js`). It is
not in `models/index.json`.

## `plots/<plot>.json` and `plots/index.json` (A33)

Lazy, one per **published** plot, built by `hepgraph/atlas/plots.py` from
`data/atlas/plots/`, `data/atlas/measurements/` and, for `wimp-si`,
`data/atlas/limits/`; with no plot records there is no `plots/` file.
`build --with-drafts` also writes draft plots, for local work only: it cannot be
combined with `--check`, and its output is never committed. The build fails when
a plot file exceeds 120 000 bytes or the index 40 000 bytes.

A plot with **one panel** is the one file below. A plot with **several panels**
is split, so that a page loads only the panel it draws (the caps apply per file):
`plots/<plot>.json` holds the definition, the captions and the panel list, each
panel with `"bundle": "plots/<plot>--<panel>.json"` and `"counts": {"points",
"not_drawn"}` in place of its points, and `"papers": {}`; each
`plots/<plot>--<panel>.json` is `{"schema", "plot", "panel": {…one panel as
below…}, "papers": {…only that panel's…}, "version"}`.

```json
{
  "schema": "hep-atlas/0.2", "plot": "neutrino-mixing", "title": "…", "description": "…",
  "default_panel": "dm2-32", "full_page": null,
  "panels": [{"id": "theta13", "x": {}, "y": {}, "series": [], "lede": "", "read": "", "left_out": [],
    "points": [{"id": "daya-bay-2016-mixing#theta13", "year": 2016.79,
                "bar": [0.0808, 0.0874], "bar_from": "quadrature", "…": "the authored fields, but see below"}],
    "not_drawn": []}],
  "papers": {"daya-bay-2016-mixing": {"label": "…", "experiment_id": "…", "experiment_text": "Daya Bay",
              "paper": {}, "date": "2016-10-16", "date_kind": "preprint",
              "sources": ["src:plots-daya-bay-2016"]}},
  "version": "…"
}
```

`year` is the decimal year at the middle of the date's precision. `bar` is the
drawn uncertainty: the published `total`, else the published parts added in
quadrature, each side apart; `bar_from` is `total`, `quadrature`, `interval` or
`none`. Source titles and links are copied in, so the view never loads
`sources.json`.

So that every sourced point fits under the cap, a file does not repeat what the
page can work out from the rest of it. `pack` in `hepgraph/atlas/plots.py` leaves
these out and `filledBundle` in `plot-model.js` (`unpack` in Python) puts them
back; a field that differs is written, and a field that is absent and not in this
list is empty:

| left out | filled in with |
|---|---|
| point `from`, `key` | the two halves of `id` (`<from>#<key>`) |
| point `unit` | the panel's `y.unit` |
| point `confidence` | `verified` |
| point `bar_from` | `none` |
| point `sources` | all of its paper's |
| paper `role` | `data` |
| paper `date_kind` | `preprint` |
| source `title`, `url` | the paper's own title and arXiv page; a source that needs neither is its id alone |

What the page never reads stays in the records under `data/atlas/`: of a point
`panel`, `verified_at`, `includes_quote`, `includes_locator`, `level.method`, and of a `conversion` all but
the rule and the inputs `factor` and `mass`; of a row that is not drawn also its
kind, level, side, note, definition and stored numbers (its printed number, quote
and `why_not` are kept); of a paper `date_quote`, `date_locator` and
`result_text`; of a source `publisher`. A view that comes to need one of these
takes it off the lists above `pack`. An authored field that is on no list is
written.

The index, which leaves out `wimp-si`, is

```json
{"version": "…",
 "plots": [{"slug": "…", "title": "…", "description": "…", "panels": [{"id": "…", "title": "…"}]}],
 "experiments": {"experiment:daya-bay": ["neutrino-mixing/theta13"]},
 "results": {"result:…": ["neutrino-mixing/theta13"]}}
```

## `search.json`

Not part of the first screen.  Loaded the first time the search box takes focus
(`js/search.js`), together with `results.json`, which ranks a record by its topics.

```json
{"schema": "hep-atlas/0.2",
 "entries": [["experiment", "experiment:demo", "Demo Experiment",
              ["DEMO", "Demo Neutrino Experiment"], "Accelerator neutrino · Demo Laboratory"]]}
```

Each entry is `[type, id, name, aliases, subtitle]`.  **People are never in
`search.json`** (A14): person search is delegated to HEP Graph live search.
Sorted by `(type, id)`.

A28 adds `tour` entries (`["tour", "tour:higgs-hunt", "The Higgs hunt", [], "Guided tour · 8 steps · <summary>"]`):
a tour is matched by its name and the words of its summary, and opens the player
(`/atlas/tour/<slug>`).

A25 adds `map` entries, whose subtitle is `"Local map · <facility name>"`:

```json
["map", "map:demo-lab", "Demo Laboratory — main campus", [], "Local map · Demo Laboratory"]
```

## `graph.json`

```json
{"schema": "hep-atlas/0.2",
 "edges": [
   {"type": "USES_BEAMLINE", "from": "experiment:demo", "to": "beamline:demo-beam",
    "start": "2010-03", "end": null, "start_month": 723, "end_month": null},
   {"type": "MEMBER_OF", "from": "institution:university-of-iowa", "to": "collaboration:demo",
    "start": "2012", "end": null, "start_month": 744, "end_month": null}
 ]}
```

Edge types are those of ontology §7.  An edge's interval is the **explicit
object form** when the authored `*_ids` entry carried `start`/`end` (A9),
otherwise the intersection of the two endpoints' existence hulls; the months
are the month indices of `lo(start)` and `hi(end)` (`null` for an open end).
Edges are sorted by `(type, from, to)`.

## `glossary.json`

The terms the record panels define in a popover (m.w.e., off-axis angle, CL, σ, ...). It is
written only when `data/atlas/glossary/` holds terms, and listed in `manifest.json` like
any other bundle; the browser fetches it the first time a record with a summary opens, and a
page without it (or with `?data=fixtures`) simply has no glossary.

```json
{ "schema": "hep-atlas/0.2",
  "terms": [ {
    "id": "metres-water-equivalent",
    "term": "metres water equivalent (m.w.e.)",
    "title": "Metres water equivalent (m.w.e.)",
    "definition": "Plain, at most 45 words, supported by the quote.",
    "match": [ {"pattern": "m\\.w\\.e\\.", "case": true}, "met(?:re|er)s? water equivalent" ],
    "quote": "Verbatim, at most 300 characters.",
    "locator": "Where in the source.",
    "source": { "id": "src:...", "title": "...", "publisher": "...", "url": "https://..." },
    "confidence": "verified",
    "verified_at": "2026-10-26"
  } ] }
```

* **Sourced like everything else.** A term in `data/atlas/glossary/*.json` (each file a list)
  carries `quote`, `locator`, `sources`, `confidence` and `verified_at`; the validator rules
  `glossary-*` check the shape, the length limits, that every source resolves and may be
  cited, and that every `match` pattern compiles. `scripts/atlas_quote_check.py --only glossary`
  checks every quote against its source. The bundle inlines each term's first source (title,
  publisher, url) so the popover needs no `sources.json`.
* **`match`** lists JavaScript-compatible regular expressions (no look-behind). An entry is a
  string (case-insensitive) or `{"pattern": ..., "case": true}`. A match must stand alone (the
  characters either side are not letters or digits), and a pattern should name one sense of the
  word only (`fiducial (?:mass|volume)`, not `fiducial`, which also starts "fiducial cross
  section").
* **First use per record.** `js/summary.js` and `js/glossary.js` mark the first match of each
  term in a record's summary paragraphs (and a topic's overview); a term appears at most once
  per record.

## `coverage.json`

```json
{"schema": "hep-atlas/0.2",
 "rows": [{
   "name": "Demo", "entity_id": "experiment:demo", "category": "accelerator_neutrino",
   "facility": "Demo Laboratory", "status": "active", "tier": "A", "priority": 1,
   "researched": "full", "missing_fields": [], "owner": "fixture", "notes": "",
   "validated": true, "globe_ready": true
 }]}
```

`data/atlas/coverage/*.json` are merged; a duplicate `entity_id` fails the
build.  `validated` and `globe_ready` are **build outputs** (A10):

* `validated` — the entity exists and the validator reports no *error*
  attributed to it;
* `globe_ready` — `validated`, and the experiment resolves to at least one
  site with coordinates whose `kind` is `detector` or `underground_lab`, and
  it has at least one interval with a known start.

A25 adds two more keys alongside `rows`:

```json
{"maps": [{"map_id": "map:demo-lab", "name": "Demo Laboratory — main campus",
           "facility_id": "facility:demo-lab", "feature_count": 4,
           "representations": {"surveyed": 1, "georeferenced": 1,
                               "derived": 1, "inferred_direction": 1},
           "unlocated_count": 1, "checks_passed": 1, "checks_failed": 0}],
 "facilities_without_a_map": [{"facility_id": "facility:cern", "name": "CERN"}]}
```

`facilities_without_a_map` names every facility nobody has drawn.  That is
not a defect — it is the only way the coverage report cannot quietly read as
though the atlas maps everything it contains.
