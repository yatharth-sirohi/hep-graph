> Copied on 24 December 2026 from the build's working notes (design/PLOT_FORMAT.md), kept here so it is not lost. Paths in it point at that temporary working folder.

# Measurement files: researcher's guide (as built by P1)

Read with `plots.md` section 6 (rules for the researcher, batches, checks). Where this guide and `plots.md`
differ, this guide describes what the validator does.

One paper on one plot is one file, `data/atlas/measurements/<experiment>-<year>-<plot-word>.json`
(written by the import tool, below). Never edit a plot definition to fit a number;
if a series or panel is missing, report it.

## Plots, panels, units and series

`unit` of a point is the panel's unit exactly. On a plane panel `x` is: axion mass in eV; the mixing
(dimensionless) on the sterile panels.

| plot | panel | unit | y axis | series |
|---|---|---|---|---|
| `neutrino-mixing` | `dm2-32` | `10^-3 eV^2` | linear | `sk-k2k`, `minos`, `t2k`, `nova`, `telescopes`, `other`, `average` (no style: bands/lines) |
| `neutrino-mixing` | `theta23` | `` | linear | `sk-k2k`, `minos`, `t2k`, `nova`, `telescopes`, `other`, `average` (no style: bands/lines) |
| `neutrino-mixing` | `theta13` | `` | linear | `daya-bay`, `reno`, `double-chooz`, `t2k`, `other`, `average` (no style: bands/lines) |
| `neutrino-mixing` | `dm2-21` | `10^-5 eV^2` | linear | `sno`, `kamland`, `sk`, `juno`, `sno-plus`, `average` (no style: bands/lines) |
| `neutrino-mixing` | `theta12` | `` | linear | `sno`, `kamland`, `sk`, `juno`, `sno-plus`, `average` (no style: bands/lines) |
| `double-beta-decay` | `main` | `yr` | log | `ge76`, `xe136`, `te130`, `mo100`, `se82`, `ca48` |
| `proton-decay` | `e-pi0` | `yr` | log | `sk`, `kamiokande`, `imb`, `soudan-frejus`, `kamland`, `sno` |
| `proton-decay` | `nu-kaon` | `yr` | log | `sk`, `kamiokande`, `imb`, `soudan-frejus`, `kamland`, `sno` |
| `proton-decay` | `invisible` | `yr` | log | `sk`, `kamiokande`, `imb`, `soudan-frejus`, `kamland`, `sno` |
| `axion-coupling` | `main` | `GeV^-1` | log | `solar`, `haloscope`, `broadband`, `lsw`, `stars`, `prediction` (no style: bands/lines) |
| `neutrino-mass` | `direct` | `eV` | log | `spectrometer`, `radio`, `holmium` |
| `neutrino-mass` | `cosmology` | `eV` | log | `wmap`, `planck`, `surveys` |
| `muon-g-2` | `value` | `10^-11` | linear | `cern`, `bnl`, `fnal`, `prediction` (no style: bands/lines), `average` (no style: bands/lines) |
| `muon-g-2` | `precision` | `ppm` | log | `cern`, `bnl`, `fnal`, `prediction` (no style: bands/lines), `average` (no style: bands/lines) |
| `higgs-mass` | `main` | `GeV` | linear | `atlas`, `cms`, `combined` |
| `w-mass` | `main` | `MeV` | linear | `lep`, `tevatron`, `atlas`, `cms`, `lhcb`, `combination`, `prediction` (no style: bands/lines), `average` (no style: bands/lines) |
| `rare-kaon-decays` | `charged` | `10^-11` | linear | `bnl`, `na62`, `prediction` (no style: bands/lines) |
| `rare-kaon-decays` | `neutral` | `` | log | `ktev`, `e391a`, `koto`, `prediction` (no style: bands/lines) |
| `neutron-lifetime` | `main` | `s` | linear | `beam-protons`, `beam-electrons`, `bottle-walls`, `bottle-magnetic`, `prediction` (no style: bands/lines), `average` (no style: bands/lines) |
| `sterile-neutrinos` | `electron` | `eV^2` | log | `reactor`, `gallium`, `tritium`, `hints` |
| `sterile-neutrinos` | `appearance` | `eV^2` | log | `exclusions`, `hints` |
| `sterile-neutrinos` | `muon` | `eV^2` | log | `accelerator`, `atmospheric` |

`wimp-si` takes no measurement files (it is built from `data/atlas/limits/`).

## File fields (all required unless said)

- `schema` "hep-atlas/0.2", `type` "measurement", `slug` (= file name), `plot`
- `label`; `short_label` (24 characters at most)
- exactly one of `experiment_id` (an Atlas experiment) and `experiment_name` (the other is `null`)
- `experiment_page_ids` (optional, only with `experiment_name`): experiment records that tell the story of that
  name (a predecessor such as E787 on the E949 page, one part such as CAST-CAPP, or a combination's members)
- `result_id`: the Atlas result from the same paper (same arXiv number/DOI, same experiment), or `null`
- `role`: `data`, `average`, `prediction`. A history panel takes at most one `average` band and two
  `prediction` bands; an earlier combination is `role: "data"` in a combination series with
  `definition` "combination" (w-mass has the series `combination`; if a plot lacks one, report it)
- `paper`: `arxiv`, `doi`, `journal`, `title` (arXiv number or DOI, and a title)
- `date` (YYYY-MM-DD, YYYY-MM or YYYY), `date_kind` (`preprint` = arXiv v1; `publication`; `announcement`),
  `date_quote`, `date_locator`; not after the build date
- `sources`: Atlas source ids that hold the quotes. A new one is `src:plots-<experiment>-<year>`,
  in `data/atlas/sources/`. Use the Atlas result's `publication_source_id` when there is a result.
  Never reuse an `openalex_record` or `inspire_literature_record` source. Never inspirehep.net or Wikipedia.
- `superseded_by`: slug of a later file (same plot, same experiment) that replaces this one, or `null`
- `points`: one or more

## Point fields

Always: `key` (unique in the file), `panel`, `series`, `kind`, `unit`, `quote` (verbatim, 300 characters at
most), `locator`, `confidence` (`verified`, `derived`, `approximate`, `uncertain`; all but `verified` need a
`note`), `verified_at`. Optional: `sources` (replaces the file's for this point), `note`, `definition` (120
characters), `priority` (0 to 3), `conversion`. Not drawn: `"draw": false` and `why_not`; then no values are
needed, but the quote and source still are.

| kind | panel | fields besides the common ones |
|---|---|---|
| `value` | history | `value`, `as_written`, `uncertainties` (list, may be empty: `{type: total\|stat\|syst\|theory\|other, minus, plus, as_written}`; `total` only if the paper prints one) |
| `interval` | history | `lo`, `hi`, `as_written` = `["<lower as printed>", "<upper as printed>"]`, `level`; optional `value` with `value_as_written` |
| `limit` | history | `value`, `as_written`, `side` (`upper`/`lower`), `level`; no uncertainties |
| `curve` | plane | `segments` `[[[x,y],...]]`, `level`, `table`, and `excluded` (`above`/`below`/`right`/`inside`) or `allowed: true`; `thinned` |
| `bound` | plane | `x`, `y` (a number, or `[lo, hi]` with `null` for "to the edge"), `as_written_x`, `as_written_y` (same shape), `excluded`, `level` |
| `best_fit` | plane | `x`, `y` = `{value, minus, plus, as_written}` (`minus`/`plus` optional, must appear in the quote); `level` optional |
| `line` | plane, `role: "prediction"` | `power_law {coefficient, exponent}` or `slope` + `intercept_log10`; `x_range` |

`level` = `{"value": 0.9, "display": "90% CL", "method": "frequentist" | "bayesian" | null}` (required for
interval, limit, curve, bound).

A series whose `style` is `null` takes only `average` and `prediction` files.

## The number and its quote

`as_written` is copied from the quote character for character (TeX, plain text or PDF spacing). The
validator reads one number from it (`3.8 \times 10^{26}`, `3.8 × 10⁻⁴⁷`, `10^{-10}`, `116\,592\,057(25)`,
`11 659 208.0`, a leading `<` or `>`) and requires the stored number to equal it to 1 part in 10^6. Copy
only the number: no unit, no `\pm`. It must be the whole number as printed: `3.8` cut out of `13.8` or
`0.084` out of `0.0841` is refused, and so is a number whose `x 10^n` is left behind (unless the panel's
unit holds a power of ten, or a `conversion` is stated). If the power of ten is outside the brackets and the panel unit
already holds it (10^-3 eV^2), copy the bare number. Asymmetric uncertainty: `as_written` holds one
`+a` and one `-b` (`^{+0.041}_{-0.017}`). The validator cannot see a power of ten that stands apart from
the number (in a table heading, or after `(a ± b)`), so check the order of magnitude yourself.

## A value only the Particle Data Group listing gives

When the original paper cannot be opened, an old value may be quoted from the PDG listing (orchestrator's
decision 7). The source is then the listing itself: `source_type` "pdg", titled as the PDG listing with its
year, `url` on pdg.lbl.gov, and the `excerpt` and point `quote` in the listing's own words. `paper` still
names the original paper (arXiv number or DOI, and title); the point's `locator` names both the listing and
the paper.

## Conversions

History: `"conversion": {"rule": ..., "inputs": {...}, "note": ...}`; plane: per axis,
`"conversion": {"x": {...}, "y": {...}}`. The printed number is `as_written`; the stored number is the
converted one. Uncertainties keep the printed `as_written` and store the converted sizes
(`f(v) - f(v - minus)`, `f(v + plus) - f(v)`). Every rule but `scale` needs `confidence: "derived"` and a
point `note`.

| rule | inputs | result |
|---|---|---|
| `scale` | `factor` (a power of ten) | value x factor |
| `sin2-from-tan2` | none | t / (1 + t) |
| `sin2-from-sin2-2theta-low` | none (only if the paper states the octant) | (1 - sqrt(1 - s)) / 2 |
| `sin2-from-degrees` | none | sin^2 of the angle |
| `ksvz-multiple` | `line` "<file>#<key>", `mass` in eV | multiple x line(mass) |
| `mass-from-frequency` | `frequency_unit` (Hz..THz), `h`, `e` each `{value, as_written, quote, locator, sources}` | h f / e, in eV |

## Curves

Only from a published table (`table.kind`: `hepdata`, `arxiv_ancillary`, `paper_table`,
`collaboration_file`): `url` (https), `name`, `columns {x, y}`, `retrieved`, `sha256` of the downloaded
file, `rows`, `licence`. At most 300 points: else every n-th with `thinned: true` (then `rows` is larger
than the points kept). Nothing is smoothed or read off a figure.

## Entering values: `scripts/atlas_measurements.py`

Do not write measurement or source files by hand. Write a short **spec** (scratch directory, not the
repository) and import it. The tool fetches the paper, fills `date`, `date_quote`, `paper`, `result_id`,
`sources`, `unit`, `verified_at` and the stored numbers, reuses the Atlas's source of that paper (or makes
`src:plots-<experiment>-<year>`), runs the validator and writes. One refusal in a spec file and **nothing**
in it is written. `python scripts/atlas_measurements.py import --help` lists every spec field.

It refuses: a quote not in the cited source word for word (same capitals and punctuation; only spacing,
line-break hyphens and dash/superscript forms may differ; copy from `atlas_import.py fetch` output; a quote
may not start or end inside a word or number; elisions are `...` between parts of 12 characters or more, in
order); a number that is not a whole number both in the quote and where the source prints it; a value
whose minus sign is left out; a power of ten after the number that is not the one the panel unit holds; a title or
date that differs from the listing; an unknown field; a unit that is not the panel's; inspirehep.net and
Wikipedia; a file that exists and differs (`--replace`); any validator error.

It cannot see: a power of ten in a table heading or after `(a ± b)`; which of two numbers in the quote is
the right one; whether the quote is about this quantity; stat and syst swapped. That is the checker's job.

### Researcher: one worked session (run as shown on 2026-12-22)

```sh
python scripts/atlas_import.py fetch 1809.02261                          # title, date, abstract
python scripts/atlas_import.py fetch 1809.02261 --pdf --grep "0\.0856"   # the paper itself
```

`$S/dyb.json` (`$S` is your scratch directory; a list of such objects imports a whole batch):

```json
{
  "slug": "daya-bay-2018-mixing", "plot": "neutrino-mixing",
  "label": "Daya Bay, 1958 days (2018)", "short_label": "Daya Bay 2018",
  "experiment_id": "experiment:daya-bay", "arxiv": "1809.02261",
  "points": [
    {"key": "theta13", "panel": "theta13", "series": "daya-bay", "kind": "value",
     "as_written": "0.0856", "uncertainties": [{"type": "total", "as_written": "0.0029"}],
     "quote": "$\\sin^{2}2θ_{13} = 0.0856\\pm 0.0029$ and $Δm^2_{32}=(2.471^{+0.068}_{-0.070})\\times 10^{-3}~\\mathrm{eV}^2$ assuming the normal hierarchy",
     "locator": "arXiv:1809.02261, abstract"},
    {"key": "dm2-32-no", "panel": "dm2-32", "series": "other", "kind": "value",
     "as_written": "2.471", "uncertainties": [{"type": "total", "as_written": "^{+0.068}_{-0.070}"}],
     "definition": "Δm²₃₂, normal ordering",
     "quote": "$\\sin^{2}2θ_{13} = 0.0856\\pm 0.0029$ and $Δm^2_{32}=(2.471^{+0.068}_{-0.070})\\times 10^{-3}~\\mathrm{eV}^2$ assuming the normal hierarchy",
     "locator": "arXiv:1809.02261, abstract"}
  ]
}
```

(In a JSON file every TeX backslash is doubled.)

```sh
python scripts/atlas_measurements.py import $S/dyb.json --dry-run
```

The first try had `"series": "daya-bay"` on the second point; the answer was

```
REJECTED daya-bay-2018-mixing - point 'dm2-32-no': the panel's series are ['sk-k2k', 'minos', 't2k', 'nova', 'telescopes', 'other', 'average']
Nothing was written.
```

With `other` it answered (and without `--dry-run` writes the two files):

```
OK       daya-bay-2018-mixing  2018-09-07  2 point(s)  src:plots-daya-bay-2018 (new)  result: None
  note: daya-bay-2016-mixing (2016-10-16) is also current in the same series: ...
would write .../data/atlas/sources/plots-daya-bay-2018.json
would write .../data/atlas/measurements/daya-bay-2018-mixing.json
```

To act on that note, if the later paper says it replaces the earlier one:

```sh
python scripts/atlas_measurements.py supersede daya-bay-2016-mixing daya-bay-2018-mixing
```

Then print the sheet:

```sh
python scripts/atlas_measurements.py sheet neutrino-mixing daya-bay-2018-mixing --out $S/sheet.md
```

### Curves from a published table

```sh
python scripts/atlas_measurements.py table --kind arxiv_ancillary https://arxiv.org/src/1806.02784v4/anc/Exclusion_95.txt
# prints: columns: ['Delta(m^{2})', 'sin^{2}(2.theta)']  rows: 174  sha256: fed4...  first row
```

In the point give only `"table": {"kind": "arxiv_ancillary", "url": ..., "columns": {"x": "sin^{2}(2.theta)",
"y": "Delta(m^{2})"}, "licence": "arXiv non-exclusive distribution licence"}` (a column by name, or by its
number from 1) with `excluded` or `allowed`, `level`, `quote`, `locator`. The import downloads the table and
writes `segments`, `sha256`, `rows`, `retrieved`, `thinned`; never type them. HEPData: use the
`.../download/table/<record>/<table>/json` address. A blank line in a text table starts a new segment. A
change of unit is a `scale` conversion per axis (`"conversion": {"x": {...}, "y": {...}}`), applied to the
table by the tool.

### Checker

```sh
python scripts/atlas_measurements.py sheet <plot> <file> <file> ... --refetch --out $S/sheet.md
```

(Without file names: every file of the plot. `--refetch` downloads curve tables again.) One line per point:
box, `file#key`, panel/series and kind, the value as written and as stored, the quote, the locator, the
source URL, `machine: ok` or `FAIL <why>`, and `look:` flags (confidence level not in the quote; derived or
approximate values). `machine` re-verifies the quote and printed numbers against the fetched source and runs
the validator's plot rules on the file, so a stored number edited by hand fails too; exit status 1 if any line
fails. Each file also has a line for the date and supersession, with its own `machine:` result (the date is
compared with the listing). Open each source URL and tick the box only when the
list at the top of the sheet holds; `machine: ok` does not replace reading. Then do plots.md 6.3 items 10
(missing papers) and 11 (look at the whole plot). Send failures back; the researcher fixes the spec and
imports with `--replace`, and you print the sheet again.

## Other commands (from the repository root)

```sh
python -m hepgraph.atlas.validate --build-date 2026-12-22 | grep -E "measurement|plot"
python -m hepgraph.atlas.validate --build-date 2026-12-22 | tail -n 1            # 0 errors
python scripts/atlas_quote_check.py --only measurements/<slug> --cache "$HEP_ATLAS_CACHE" --json <scratch>.json
python -m hepgraph.atlas.build --build-date 2026-12-22 --with-drafts             # look at the bundle; never commit it
python -m pytest -q -p no:cacheprovider tests/test_atlas_plots.py
```

After `--with-drafts`, restore with `git checkout -- static/atlas/generated && git clean -fdq static/atlas/generated`.
`atlas_measurements.py` takes `--offline` to read only the fetch cache.

**HEPData tables:** the import reads HEPData's JSON table from the fetch cache, but the cached fetcher cannot
download it: `www.hepdata.net` answers it with HTTP 403 and a Cloudflare challenge page (seen 2026-12-23). For a
table that is not already cached, `table` and a `hepdata` curve fail. Report such a curve as not entered; do not
type its points. No real HEPData curve has been imported end to end. The commands, once the bytes are cached:

```sh
python scripts/atlas_measurements.py table --kind hepdata "https://www.hepdata.net/download/table/<record>/<table>/json"
python scripts/atlas_measurements.py import $S/spec.json --dry-run     # the point has `table` with kind "hepdata"
```

Percent-encode spaces and `%` in `<table>` (`90%25%20CL`); `table.name` is taken from it.

## Example: a measured value (`daya-bay-2016-mixing`)

```json
{
  "date": "2016-10-16",
  "date_kind": "preprint",
  "date_locator": "arXiv:1610.04802, submission history",
  "date_quote": "Submitted on 16 Oct 2016",
  "experiment_id": "experiment:daya-bay",
  "experiment_name": null,
  "label": "Daya Bay, 1230 days (2016)",
  "paper": {
    "arxiv": "1610.04802",
    "doi": "10.1103/PhysRevD.95.072006",
    "journal": "Phys. Rev. D 95, 072006 (2017)",
    "title": "Measurement of electron antineutrino oscillation based on 1230 days of operation of the Daya Bay experiment"
  },
  "plot": "neutrino-mixing",
  "points": [
    {
      "as_written": "0.0841",
      "confidence": "verified",
      "key": "theta13",
      "kind": "value",
      "locator": "arXiv:1610.04802, abstract",
      "panel": "theta13",
      "quote": "yielded the flavor-mixing angle $\\sin^22θ_{13}=0.0841 \\pm 0.0027(\\mathrm{stat.}) \\pm 0.0019(\\mathrm{syst.})$",
      "series": "daya-bay",
      "uncertainties": [
        {
          "as_written": "0.0027",
          "minus": 0.0027,
          "plus": 0.0027,
          "type": "stat"
        },
        {
          "as_written": "0.0019",
          "minus": 0.0019,
          "plus": 0.0019,
          "type": "syst"
        }
      ],
      "unit": "",
      "value": 0.0841,
      "verified_at": "2026-12-22"
    }
  ],
  "result_id": null,
  "role": "data",
  "schema": "hep-atlas/0.2",
  "short_label": "Daya Bay 2016",
  "slug": "daya-bay-2016-mixing",
  "sources": [
    "src:plots-daya-bay-2016"
  ],
  "superseded_by": null,
  "type": "measurement"
}
```

## Example: a limit (`kamland-zen-2024-double-beta`)

```json
{
  "date": "2024-06-17",
  "date_kind": "preprint",
  "date_locator": "arXiv:2406.11438, submission history",
  "date_quote": "Submitted on 17 Jun 2024 (v1)",
  "experiment_id": "experiment:kamland-zen",
  "experiment_name": null,
  "label": "KamLAND-Zen, complete dataset (2024)",
  "paper": {
    "arxiv": "2406.11438",
    "doi": "10.1103/jkf6-48j8",
    "journal": "Phys. Rev. Lett. 135, 262501 (2025)",
    "title": "Search for Majorana Neutrinos with the Complete KamLAND-Zen Dataset"
  },
  "plot": "double-beta-decay",
  "points": [
    {
      "as_written": "3.8 \\times 10^{26}",
      "confidence": "verified",
      "key": "xe136",
      "kind": "limit",
      "level": {
        "display": "90% CL",
        "method": null,
        "value": 0.9
      },
      "locator": "arXiv:2406.11438, abstract (version 2)",
      "panel": "main",
      "quote": "we obtain a lower limit for the $0\\nu\\beta\\beta$ decay half-life of $T_{1/2}^{0\\nu} > 3.8 \\times 10^{26}$\\,yr at 90\\% C.L.",
      "series": "xe136",
      "side": "lower",
      "unit": "yr",
      "value": 3.8e+26,
      "verified_at": "2026-12-22"
    }
  ],
  "result_id": "result:kamland-zen-800-complete-dataset-2024",
  "role": "data",
  "schema": "hep-atlas/0.2",
  "short_label": "KamLAND-Zen 2024",
  "slug": "kamland-zen-2024-double-beta",
  "sources": [
    "src:kamland-zen-arxiv-2406-complete-dataset"
  ],
  "superseded_by": null,
  "type": "measurement"
}
```

## Example: an exclusion curve (`prospect-2018-sterile`; 3 of its 174 points shown)

```json
{
  "date": "2018-06-07",
  "date_kind": "preprint",
  "date_locator": "arXiv:1806.02784, submission history",
  "date_quote": "Submitted on 7 Jun 2018 (v1)",
  "experiment_id": "experiment:prospect",
  "experiment_name": null,
  "label": "PROSPECT, first search (2018)",
  "paper": {
    "arxiv": "1806.02784",
    "doi": "10.1103/PhysRevLett.121.251802",
    "journal": "Phys. Rev. Lett. 121, 251802 (2018)",
    "title": "First search for short-baseline neutrino oscillations at HFIR with PROSPECT"
  },
  "plot": "sterile-neutrinos",
  "points": [
    {
      "confidence": "verified",
      "excluded": "right",
      "key": "electron",
      "kind": "curve",
      "level": {
        "display": "95% CL",
        "method": null,
        "value": 0.95
      },
      "locator": "arXiv:1806.02784, abstract; the curve is the ancillary file Exclusion_95.txt of version 4",
      "panel": "electron",
      "quote": "A reactor-model independent analysis of the inverse beta decay prompt energy spectrum as a function of baseline constrains significant portions of the previously allowed sterile neutrino oscillation parameter space at 95% confidence level",
      "segments": [
        [
          [
            1.001656,
            0.187532
          ],
          [
            0.965292,
            0.194196
          ],
          [
            0.910459,
            0.20569
          ]
        ]
      ],
      "series": "reactor",
      "table": {
        "columns": {
          "x": "sin^{2}(2.theta)",
          "y": "Delta(m^{2})"
        },
        "kind": "arxiv_ancillary",
        "licence": "arXiv non-exclusive distribution licence",
        "name": "Exclusion_95.txt",
        "retrieved": "2026-12-22",
        "rows": 174,
        "sha256": "fed44a57e75131946ddd6f8136e171d5aee8981c40240bbe56483bd45da9bba2",
        "url": "https://arxiv.org/src/1806.02784v4/anc/Exclusion_95.txt"
      },
      "thinned": false,
      "unit": "eV^2",
      "verified_at": "2026-12-22"
    }
  ],
  "result_id": "result:prospect-first-oscillation-search-2018",
  "role": "data",
  "schema": "hep-atlas/0.2",
  "short_label": "PROSPECT 2018",
  "slug": "prospect-2018-sterile",
  "sources": [
    "src:prospect-prl-2018-first-search"
  ],
  "superseded_by": null,
  "type": "measurement"
}
```

## Fields added when the plots were published (P7)

- Point `superseded_by`: `"<slug>"` or `"<slug>#<series>"`; overrides the file's. A point is replaced only if that file draws a result in the series.
- Point `includes_data_of` (list of file slugs), `includes_quote`, `includes_locator`: allows a file of another experiment to replace them.
- Point `run`: results of different runs do not replace each other.
- Point `tag`: words added to the mark's name.
- Point `maximal_mixing: true`: x = 1 without a printed number; quote says "maximal mixing" or "full mixing"; `note` says the paper says "maximal mixing", which means sin²2θ = 1.
- Series `style` runs 0 to 6; panel `y.compact` is the y title on a narrow chart.

