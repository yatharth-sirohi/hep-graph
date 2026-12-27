> Copied on 24 December 2026 from the build's working notes (design/MODEL_FORMAT.md), kept here so it is not lost. Paths in it point at that temporary working folder.

# The layer model format, as it now stands (for researchers)

One file per detector: `data/atlas/models/<detector-slug>.json`, canonical JSON
(`from hepgraph.atlas.load import dump_json`). The rules live in `hepgraph/atlas/models.py`;
the long form is amendment A32 in `docs/HEP_ATLAS_ONTOLOGY.md`. Numbers below are made up.

```sh
python -m hepgraph.atlas.validate --build-date 2026-12-22 | grep -E "models/|errors"
python -m hepgraph.atlas.build --build-date 2026-12-22        # writes models/<slug>.json
python scripts/atlas_quote_check.py --only models/<slug> --cache "$HEP_ATLAS_CACHE" --json <scratch>.json
```
Always pass `--only` to the quote checker. Never commit `static/atlas/generated`.

## The rule behind everything

Every number is one of three things, never a formula and never something you worked out:

1. **A sourced quantity**
```json
{"value": 1.29, "unit": "m", "dimension": "length", "display": "1.29 m", "approx": false,
 "confidence": "verified", "note": "", "verified_at": "2026-12-22",
 "sources": ["src:..."], "quote": "... at a radius 1.29 m.", "locator": "section 4.1"}
```
2. **The detector record's own spec**: `{"from_spec": "diameter"}` (a `*diameter` spec fills only `d_in`/`d_out`).
3. **A neighbour's face**: `{"bound": "yoke-barrel.z1"}`. The layer is then a ghost and needs `ghost_reason`.

In the examples below `Q(1.29 m)` stands for form 1. Write the whole object in the file.

## The file

```json
{"schema": "hep-atlas/0.2", "type": "detector_model", "slug": "x", "detector_id": "detector:x",
 "template": "collider-barrel", "level": "layered",
 "configuration": {"text": "Which version of the detector (at most 40 words).", "sources": ["src:..."]},
 "frame": {"origin": "What point (0,0,0) is"},
 "envelope": {"shape": "tube", "axis": "z", "dims": {"d_out": {"from_spec": "diameter"}, "length": {"from_spec": "length"}}},
 "layers": [ ... from the inside out; spectrometers along the beam ... ],
 "field": [], "muon_loss": Q(3 GeV), "not_drawn": [{"name": "...", "reason": "..."}],
 "size_note": {"text": "...", "sources": ["src:..."], "quote": "...", "locator": "..."}}
```
Optional: `envelope` (`tube`, `box` or `sphere`; solid, no bounds), `field`, `muon_loss`, `frame.floor_y`,
`size_note`, `draws` (see "What a model draws").
`layered` needs two fully sourced layers; under four layers or three roles is a warning.
`shell` needs one fully sourced layer.

A layer: `id`, `name` (at most 40 characters), `role`, `what` (at most 35 words), `shape`, `dims`,
and as the shape needs `axis`, `form`, `at`, `repeat`, `hole`, `gap_axis`, `face`, `rests_on`,
`material` (`{value, sources, quote, locator}`), `beyond_envelope`, `ghost_reason` (at most 25 words),
`positions_from` and `positions_partial` (string and surface arrays only, see "Real positions"), `grid`
(surface arrays only) and `unit_word` (string and surface arrays, see "Surface arrays and unit words"), and `sheet`, `opening_not_drawn`,
`length_is`, `group` (see "Fields added by the flagship review").
Any other field is an error.

Roles: `beam_pipe`, `tracker`, `particle_id` (time-of-flight, Cherenkov, transition radiation),
`em_calorimeter`, `hadron_calorimeter`, `magnet`, `muon_system`, `target_volume`,
`photodetectors`, `detector_units`, `veto`, `shielding`, `cryostat`, `support`, `cavern`.

`photodetectors` ("Light sensors") is for light sensors only. The units of an array that are not
light sensors (scintillator counters, radio antennas, whole tanks counted as units) are
`detector_units` ("Detector units").

## Coordinates, units, sizes and positions

* Metres, `y` up, `z` along the beam, `x` across. `axis` is required for `tube`, `disk`, `cone`
  and cylindrical `vessel`: `"z"` beam, `"y"` upright, `"x"` across.
* Units: `mm`, `cm`, `m`, `km`, `inch`, `ft` (feet). Keep the number and unit the paper prints; the build
  works out the metres.
* **Sizes are positive. Positions** (`z_from`, `z_to`, every entry of `at`) may be zero or negative.
* `at` is an object by axis: `"at": {"z": Q(-38.87 m)}` (`x`, `y`, `z`). Not together with `z_from` on the same axis.
* **Placed from another part's face** (only when the paper prints the relation):
  `"at": {"y": {"from_face": "water-pool.y0", "plus": Q(45 m)}}` puts this part's **lowest point** 45 m above
  the bottom (`y0`) or top (`y1`) of the layer named; of a vessel, its inside floor or ceiling. `y` only;
  the layer named is a solid with sourced sizes, not a ghost. JUNO's Top Tracker is the worked example.
* Counts: `"unit": ""`, `"dimension": "count"`. Angles: `"deg"`, `"angle"`.

## One example of every dimension form

| Form | `dims` (and layer fields) |
|---|---|
| hollow tube by radii | `"r_in": Q(20 cm), "r_out": Q(116 cm), "length": Q(5.8 m)` |
| by diameters | `"d_in": Q(2.46 m), "d_out": Q(2.56 m), "length": Q(5.8 m)` |
| inner size and thickness | `"d_in": Q(6.3 m), "thickness": Q(312 mm), "length": Q(12.5 m)` |
| solid cylinder | `"d_out": Q(90 mm), "length": Q(10 m)` |
| published half-length | `"r_in": Q(3.9 cm), "thickness": Q(0.2 mm), "half_length": Q(14.1 cm)` |
| from a start to an end | `"r_out": Q(1 m), "z_from": Q(-4000 mm), "z_to": Q(820 mm)` |
| from a start, with depth | `"r_in": Q(12.5 cm), "r_out": Q(130 cm), "z_from": Q(11.2 m), "depth": Q(165 cm)` |
| the pair at plus and minus z | any of the above plus layer field `"repeat": {"mirror": true}` |
| sector of the circle | `"r_in": Q(4.3 m), "r_out": Q(4.55 m), "length": Q(6 m), "phi_from": Q(80 deg), "phi_to": Q(187 deg)` |
| box, full sizes | `"width": Q(8.4 m), "height": Q(6.8 m), "length": Q(1.65 m)` (or `z_from` + `z_to`/`depth`) |
| box, half sizes | `"half_width": Q(384 cm), "half_height": Q(320 cm), "length": Q(5 mm)` with `"at": {"z": Q(1210 cm)}` |
| hollow box | box dims plus `"wall": Q(1 m)` |
| box with a beam hole | box dims; layer field `"hole": {"width": Q(65 cm), "height": Q(65 cm)}` (not with `wall`) |
| vessel, cylinder | `"d_in": Q(33.8 m), "length": Q(36.2 m), "wall": Q(55 cm)`; layer `"form": "cylinder", "axis": "y"` |
| vessel, sphere | `"d_in": Q(35.4 m), "wall": Q(120 mm)`; layer `"form": "sphere"` (no axis) |
| sphere or shell | `"d_out": Q(35.4 m)`, optionally `"r_in"`, `"d_in"` or `"thickness"` |
| cone | `"r_from": Q(1 m), "r_to": Q(2 m), "z_from": Q(1 m), "z_to": Q(3 m)`, optional `wall` |
| toroid | `"count": Q(8), "d_in": Q(9.4 m), "d_out": Q(20.1 m), "length": Q(25.3 m)` |
| dipole | `"width": Q(6.7 m), "height": Q(9 m), "length": Q(4.97 m), "gap": Q(3.5 m)`; layer `"gap_axis": "x"` (default `"y"`) |
| planes by overall length | `"width": Q(15.5 m), "height": Q(15.5 m), "count": Q(896), "length": Q(59.8 m)` |
| planes by pitch | `"width": Q(15.6 m), "height": Q(15.6 m), "count": Q(28), "pitch": Q(2.141 m)` |
| planes with a sourced thickness | planes by pitch plus `"thickness": Q(6 cm)` (of one plane; at most `pitch`) |
| blocks that touch | planes by pitch plus `"thickness"` equal to `pitch`, e.g. both `Q(2.141 m)` |
| planes stacked along x or y | layer `"axis": "x"`; `width`, `height`, `length` still mean x, y, z (`pitch` may replace the stacking one; never give both, and each plane stack needs `count`). With `pitch` the planes are drawn exactly that far apart, e.g. five planes 3.5 m apart across x |
| strings | `"strings": Q(8), "depth_top": Q(2100 m), "depth_bottom": Q(2450 m), "spacing": Q(72 m), "units_per_string": Q(50)` |
| strings measured from the floor | `"strings": Q(12), "floor_depth": Q(2475 m), "height_first": Q(100 m), "height_last": Q(450 m), "spacing": Q(60 m), "units_per_string": Q(25)` |
| surface array | `"units": {"from_spec": "station_count"}, "spacing": {"from_spec": "station_spacing"}, "unit_d": Q(3.6 m), "unit_height": Q(1.2 m)` |
| sensors on a part | `"on": "steel-structure", "count": {"from_spec": "pmt_count"}, "unit_d": Q(20 inch)`; layer `"face": "inner"` (default), `"outer"`, `"ends"` or `"top"` (next but one row). `on` is inside `dims`. |
| strings placed from the lowest sensor | `"strings": Q(8), "depth_bottom": Q(2450 m), "unit_spacing": Q(10 m), "spacing": Q(72 m), "units_per_string": Q(10), "unit_d": Q(13 inch)` |
| a ring of sensors on top | `"on": "water", "count": Q(3), "unit_d": Q(9 inch), "ring_radius": Q(1.2 m)`; layer `"face": "top"` |
| standing on the ground | layer `"rests_on": "floor"` (lowest point on y = 0) |
| ghost | `"z_from": {"bound": "yoke-barrel.z1"}, "z_to": {"bound": "envelope.z1"}, "r_out": {"bound": "yoke-barrel.r1"}` plus `ghost_reason` |

## Strings: depths, or heights above the floor

Give **one** of these forms (a third, from the lowest sensor, is in "Fields added by the flagship
review", `unit_spacing`), never a mix (`model-shape`), and never work one out from the other:

* `depth_top` and `depth_bottom`, below the surface, when the paper prints depths;
* `floor_depth` (the depth of the sea or lake floor at the site), `height_first` and `height_last`
  (heights **above the floor** of the lowest and the highest sensor), when the paper prints those.
  `height_first` < `height_last` < `floor_depth`. The build places the sensors from
  `floor_depth - height_last` to `floor_depth - height_first` deep, and the layer says so.

## Surface arrays and unit words

* `"grid": "triangular"` or `"square"` (layer field, optional): give it only when the source says
  which pattern the stations stand in. The regular grid drawn is then that one, and the text says
  "on a square grid". Without it a triangular grid is drawn and no pattern is claimed. Not with
  `positions_from`. A layout that is neither (a diamond, rows, an irregular one) gets no `grid`.
* `"unit_word"` (surface and string arrays, optional): the source's own word for many of the units,
  lower case and plural: `"telescopes"`, `"eyes"`, `"counters"`, `"antennas"`, `"tanks"`,
  `"optical detectors"`, `"detector stations"`. Without it a surface array's units are "stations".
  One is said in the singular ("1 telescope"). On a string array it names the sensors on each string.
* **One unit** (or one string) needs no `spacing`; do not borrow one. It is drawn in the middle.
  Two units on a grid stand one each side of the middle, along z.
* **Spacing with published positions and a `unit_word`** (and no `stations`): the text says "85 m apart"
  only for an exact spacing; for an approximate one it says the source's printed range when the spacing's
  `display` is that range (`"display": "81 to 127 m"`), and otherwise says no spacing.
* Several units at each station: `units` is the number of units drawn, `dims` also takes
  `stations` (a sourced count), and the layer field `"unit_word"` says what a unit is called.
  `spacing` is then between stations. The text reads "162 tanks in 81 stations on the ground, the
  stations about 125 m apart". `stations` needs `unit_word` and `positions_from` (a grid would not
  stand the units in their stations). Without a published position for each unit, count stations in `units`.
* IceTop (the IceCube model's `icetop` layer, also the IceTop outline, is the worked example):
  `"units": Q(162), "stations": Q(81), "spacing": Q(125 m), "unit_d": Q(1.82 m), "unit_height": Q(1.1 m)`,
  `"unit_word": "tanks"`, `"role": "detector_units"`, `"positions_from":
  ["geometry:icetop-tanks-stations-01-27", "geometry:icetop-tanks-stations-28-54",
  "geometry:icetop-tanks-stations-55-81"]`.

## What a model draws (`draws`, top level, optional)

| `draws` | Said as |
|---|---|
| `whole` | the whole detector's outline |
| `outer_structure` | the detector's outermost structure (yoke, outer tank, shield) |
| `main_volume` | the main sensitive volume |
| `part` | one inner part of the detector |

The gallery shows it on the card and can group outlines by it; the model's first line and description say
it. In a shell of one `support` layer that draws `whole` or `outer_structure`, the legend says that
instead of "Support structure".

## Fields added by the flagship review

| Field | Meaning | Example |
|---|---|---|
| `sheet` | layer, `box`: the depth is not printed; a thin sheet is drawn and no depth is said. No `length`; placed by `at.z` | `"shape": "box", "sheet": true, "at": {"z": Q(12 m)}` with `dims` `width`, `height` |
| `opening_not_drawn` | layer, `box`: an open frame whose opening is not printed; drawn see-through | `"shape": "box", "opening_not_drawn": true` (LHCb's magnet yoke) |
| `group` | layer: the words of one row; layers alike but for their place along z share one list row and one sentence | `"group": "14 air coils"` |
| `size_note` | file: what the drawn size is not; shown with the model, in the text and the page's description | `{"text": "The whole beam line is about 70 m long.", "sources": [...], "quote": "...", "locator": "..."}` |
| `length_is` | layer, cylindrical `vessel`: what `length` is when it is not an inside length, `"outside"` or `"unstated"`; the end walls stay within it | `"shape": "vessel", "form": "cylinder", "length_is": "outside"` |
| `unit_spacing` | `string_array` `dims`: spacing of the sensors along a string, given with `depth_bottom` and `units_per_string` and no `depth_top`; the highest sensor is one spacing per step above the lowest | `"depth_bottom": Q(2000 m), "unit_spacing": Q(10 m), "units_per_string": Q(10)` |
| `unit_d` on strings | `string_array` `dims`, optional: a sensor's size, shown as a fact; the drawn balls stay much larger and the layer says so | `"unit_d": Q(13 inch)` |
| `face: "top"` with `ring_radius` | `surface_units`: on a circle of that radius at the upper end of an upright tube; the two go together | `"face": "top"`, `dims.ring_radius: Q(1.2 m)` |
| `positions_partial` | array layer with `positions_from`: words saying why fewer units are placed than counted; the drawn note repeats them | `"positions_partial": "22 of its stations are drawn with the main array."` |

Also read by the words, with no new field:

* A plane stack whose `count` has a `display` naming other things than planes is said in those
  words: `"display": "28 blocks"`, `"2 stations"`. A stack that fills the space of a stack with more
  planes is drawn as outlines only.
* A quantity whose `display` begins "at most " is said as an upper limit: `"display": "at most 1.6 m"`.
* A field with `"peak": true` is said as "up to 3.6 T".
* In a `forward-spectrometer` the envelope's length is not compared with the layers (it does not
  start at the collision point), so such a layer needs no `beyond_envelope` along z.

## What the text says (so that it claims no more than your numbers)

* "about" is added to a size or number whose quantity has `"approx": true`. Set it whenever the
  paper says "about", "approximately", "~" or gives an average. Do not put "about" in `name` or
  `what` to make up for a missing flag.
* A `d_out`/`r_out` with no inner size (`r_in`, `d_in`, `thickness`) is labelled "Diameter"/"Radius",
  not "Outer ...": enter a paper's "diameter" as `d_out` without worry.
* "inside" is said only of a vessel with a sourced `wall` (or `thickness`), of its `d_in`/`r_in`
  and of a cylindrical vessel's `length`. Without a sourced wall the size is stated plainly
  ("7.6 m across, 6.1 m tall") and the facts read "Diameter" and "Radius", not "Inner ...".
* A cylindrical vessel's `length` is otherwise drawn as its inside length. If the printed length is
  an outside length, or the paper does not say which, give `length_is`.
* The overall size of a string array says the detector record's `specs.string_count` when it has one
  (strings can stand in several layers), except where one layer draws the whole array at its
  published places: then that layer's count.

## Stacks of planes: how long they are

* With `pitch` the planes' centres are exactly `pitch` apart, and the stack runs from the outer face
  of the first plane to that of the last: `(count - 1) x pitch + thickness`.
* `thickness` (optional, one plane) may equal `pitch`: the planes or blocks touch and the stack is
  `count x pitch` long. **If the paper says the blocks are that thick and stand face to face, give
  `thickness`**, or they are drawn thin with gaps and the model says it is shorter.
* Without `thickness` each plane is drawn 0.3 of `pitch` thick, and the length said is the length
  drawn: `(count - 1) x pitch + 0.3 x pitch`.
* A thickness larger than `pitch` is an error.

## Real positions (`positions_from`)

A `string_array` or `surface_array` layer may name the Atlas geometry records that hold the published
place of each string or station:

```json
"positions_from": ["geometry:icecube-strings-1-78"]
```
* The records are in `data/atlas/geometry/` (points, or one small polygon per unit, whose middle is
  taken). Several ids may be listed. Never type coordinates into the model.
* The number of places must equal the layer's sourced `strings` (or `units`: with `stations`, the
  units, not the stations); otherwise it is an error, unless the layer says why fewer are placed
  (`positions_partial`, below).
  `spacing` (and the other dims) stay required.
* The build lays them flat about one centre for the whole model (the middle of every place any layer
  names): `x` east there, `z` south, metres. The layer's drawn note says so. `at` may not move them in
  `x` or `z`. With no record, leave the field out: the regular grid is drawn and labelled.

## Counts

No count (nor strings x sensors per string) may pass 1,000,000 (`model-count`). Very large ones are
drawn in part, and the layer says "Drawn as n of count": at most 5,000 strings or stations, 30,000
sensors on a layer, 64 toroid coils, 400 planes.

## Things that catch people

* **Vessels**: `d_in`/`r_in` and `length` are the *inside*; a sourced `wall` goes outward. With only
  `d_out`, the wall goes inward and `length` is still the inside (with `length_is`, the end walls stay
  within `length`). No wall: a thin one is drawn and labelled.
* **Bounds** fill only `r_in`, `r_out`, `r_from`, `r_to` (faces `r0`, `r1`) and `z_from`, `z_to` (faces
  along the shape's own axis). The neighbour is never a ghost, and must physically adjoin.
* **The other copy of a mirrored neighbour** (amendment A37): `wheel.-z0` or `wheel.-z1` is minus that
  face. A barrel layer that stops at both end-cap wheels runs from `{"bound": "wheel.-z0"}` to
  `{"bound": "wheel.z0"}`. Only the z faces of a mirrored layer take the minus sign.
* A **mirrored** part lies wholly on one side of 0 (start at `z_from` 0, not at `-half`).
* A part known to cover only part of the circle, with **no sourced angles, is not drawn** (`not_drawn`).
* A box in a collider or forward spectrometer without `hole` says "The beam hole is not drawn."
* A size printed **only as a label on a drawing**: no `quote`; `locator` names the figure and `note`
  says "label on the drawing".
* A sourced **range** ("1.58 to 1.66 m"): the value you draw, with the range in `note` and `display`.
* A number in the envelope that differs from the detector record: write it out (not `from_spec`) with
  a `note` naming the other value; the model shows that note. Do not change the record's number.
* A layer past the envelope by more than 2 % needs `beyond_envelope`.
* Arrays with different spacing (DeepCore, an infill) are layers of their own.

## Field

```json
"field": [
 {"id": "central", "region": "solenoid", "kind": "solenoid", "peak": false, "value": Q(3.8 T)},
 {"id": "bend", "region": "magnet", "kind": "dipole", "integral": Q(4 T m)}
]
```
`value`: dimension `magnetic_field`, unit `T`, `mT` or `G`, with `peak`. `integral` (bending power):
dimension `field_integral`, unit `T m`, no `peak`. One per entry; never convert one into the other.
`kind`: `solenoid`, `dipole`, `toroid`, `other`. `muon_loss` is an energy quantity (needed for
"Fire a particle", with a non-peak solenoid field and barrel tubes for tracker, EM, hadron and muon).

## When a part was put in (`installed`, optional; amendment A34)

On a layer: `"installed": {"date": "2007-12-15", "sources": ["src:..."], "quote": "...", "locator": "...",
"confidence": "verified", "verified_at": "2026-12-22", "note": "", "display": ""}`. It is the date that part
was installed, lowered, completed or first operated, never an approval or the experiment's first data. A
season goes in as its last month with the season in `display` (`confidence: derived`). A year not printed in
the quote needs a `note` saying where it comes from. A secondary source (rank over 10) cannot be `verified`.
A group built up over seasons adds `"count": {"total": 86, "word": "strings in the ice", "steps":
[{"date", "count", "sources", "quote", "locator", "confidence", "verified_at"}, ...]}`; the last step reaches
`total` in the month of `installed.date`. The time-lapse needs at least four dated layers.
