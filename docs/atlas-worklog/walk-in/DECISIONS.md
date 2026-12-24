> Copied on 24 December 2026 from the build's working notes (design/DECISIONS.md), kept here so it is not lost. Paths in it point at that temporary working folder. Two AI model names in items 1 and 12 are replaced by the role words "integrator" and "physics-review" (the project names no model).

# Orchestrator's decisions (these override the specifications and BUILD_PLAN.md where they differ)

1. **Working method.** One git worktree and branch per package (`wp/<ID>`), as BUILD_PLAN section 3 says. An
   integrator merges at the end of each wave in the main checkout, rebuilds the bundles and commits them.
2. **ATLAS and LZ sizes.** Draw the model from the detector paper. Keep the detector record's sourced value, and
   add to that spec's `note` the other value with its source ("The 2008 detector paper gives 44 m"), and show the
   same note in the model. Do not silently change either number.
3. **Inner-volume shells count** towards the 100 when the volume is named on screen ("liquid-argon active volume"),
   and are counted separately in the worklog. If fewer than 100 pass review, research more candidates; never
   loosen the sourcing rule. Report the honest numbers.
4. **Plots on 21 of 49 topic pages** is accepted: the other 28 topics have no plot among the ten that answers
   their question.
5. **CMS / ATLAS endcaps**: decided when F1 reports. Until then: draw what is sourced, list the rest under
   "not drawn" with the reason.
6. **Headset mode** (part of stretch item 10) is not shipped: it cannot be tested here. The worklog says so.
7. **Old values quoted from the Particle Data Group listing** are allowed when the original paper cannot be
   opened: the source record is the PDG listing, named as such, with the listing's own words as the quote.
8. **Cluster numbers on the globe count** as words on the first screen.
9. **Every section under the record card starts closed**; a counted key number opens the section it counts.
10. **IceCube and Auger positions**: a regular grid labelled as schematic, unless a public position table is
    found and can be cited; string counts and spacings as the papers give them (78 + 8 DeepCore for IceCube).
11. **Scale figures**: the person is always shown; the bus and the building are in every model and shown by
    default when the detector's largest size is 5 m or more, otherwise one press away ("Show bus and building").
12. **Checker roles.** A package is built by one agent and checked by a different one. Physics wording and the
    particle model are reviewed by a physics-review agent before the activity ships.

## Added 23 Dec, after the first flagship research and the wave-1 builds

13. **Commit attribution.** Each agent ends its commit messages with the attribution lines its own session
    instructions give. (TOOLS.md says the same now.) Existing commits are left as they are.
14. **The layer format must take what the papers actually print** (M1 implements; shapes.js follows):
    a. Positions may be zero or negative: `z_from`, `z_to` and every entry of `at` are positions, not sizes.
       Sizes stay positive. `at` is an object of sourced quantities by axis, e.g. `{"z": {...}}`.
    b. Published half-sizes are entered as such: `half_length`, `half_width`, `half_height` (the part is then
       symmetric about the origin or about `at`). The resolver doubles them; that is a definition, not a guess.
    c. Units: mm, cm, m, km and inches are converted by the resolver; the quantity keeps the unit as printed.
    d. `dipole` takes `gap_axis: "x" | "y"` (default "y"); `plane_stack` takes `axis` for the stacking direction.
    e. A round shape may carry a sourced azimuth sector (`phi_from`, `phi_to`, degrees) for parts that cover
       only part of the circle (ALICE EMCal, PHOS). No sourced angles: the part is not drawn.
    f. A `box` may carry a sourced beam `hole` (`width`, `height`); without it the box is solid and the
       layer's drawn_note says "The beam hole is not drawn."
    g. `surface_units` takes `face: "inner" | "outer" | "ends"` (default inner), with `on` and `count` in `dims`.
    h. A layer may say `rests_on: "floor"`: its lowest point sits on y = 0 (tanks of a surface array).
    i. A `vessel`'s `d_in`/`r_in` and `length` are its inside; a sourced `wall` goes outward.
    j. A size printed only as a label on a drawing has a `locator` naming the figure, a `note` saying
       "label on the drawing", and no `quote`.
    k. A sourced range ("1.58 to 1.66 m") is entered as the value drawn, with the range in `note` and `display`.
    l. New role `particle_id` ("Particle identification": time-of-flight, Cherenkov and transition-radiation
       detectors). Counts have unit "".
15. **What "layered" means.** The validator requires of a `layered` model at least two fully sourced layers.
    Fewer than four layers or fewer than three roles is a WARNING (`model-layered-thin`) that the flagship
    reviewer must explain in the worklog (NOvA is one stack of planes: that is the detector, not a gap).
    NOvA stays a flagship: add everything its papers do give (the two plane orientations and their counts,
    blocks, the overburden if its extent is published), and set its level to `layered`.
16. **Usage limits.** Agents work in small committed steps. At most five agents at once from now on.
17. **Magnetic field of a dipole spectrometer.** A `field` entry may give `value` (tesla, with `peak: true|false`)
    or `integral` (tesla metres, the bending power the paper states), each with its own quote. Never convert one
    into the other. Fire-a-particle uses the radius r = p / (0.3 B) where a field in tesla is sourced, and the
    bend angle = 0.3 x integral / p where only the bending power is sourced, and says which it used.
18. **Real positions for arrays.** The Atlas already holds IceCube's string positions as geometry records
    (`geometry:icecube-strings-1-78`, `geometry:icecube-deepcore-strings-79-86`, sourced from the collaboration's
    published table). A `string_array` or `surface_array` layer may therefore say
    `positions_from: ["geometry:<id>", ...]`: the resolver turns those records' published coordinates into
    metres about the array's centre (a plain local projection, stated in the layer's drawn note), and the units
    are drawn where they really are. With no such record the regular grid stays, labelled as a drawing.
    (Built as a small follow-up to M1, then IceCube's model uses it.)
19. **NOvA's hall stays undrawn.** Its size is printed (with two values that disagree) but not where the
    detector stands in it. The `not_drawn` entry gives the printed size and says why it is not drawn.
20. **Names the researchers used are the names** (M1 accepts them): dims `half_length`, `half_width`,
    `half_height`; layer-level `hole: {width, height}` and `gap_axis`; field `integral` with unit "T m"
    (dimension `field_integral`); a bound may name a later layer; `particle_id` has its own colour and
    legend entry in palette.js.
21. **Item 5 is settled.** CMS and ATLAS ship with the endcaps that are sourced; parts with no printed position
    (ATLAS extended tile barrels, end-cap toroids, EMEC/HEC inside their vessel, CMS preshower, MB1-3) are listed
    under "not drawn" with the reason. One more targeted search is made in stage B (the ATLAS Run 3 detector
    paper, arXiv 2305.16623, and the technical design reports if they can be opened) before that is final.
    For Fire a particle, a muon barrel whose radii are sourced takes part even when its length is a ghost.
22. **`plane_stack` takes an optional sourced `thickness`** per plane (DUNE's anode frames); without it the
    planes are drawn thin with the usual drawn note.
23. **Big containers must not hide what is inside.** In 3D, a solid with no sourced wall that encloses other
    layers (a cryostat box, a hall) is drawn see-through, with the drawn note "Drawn see-through so the parts
    inside can be seen. Its wall thickness is not sourced here." The flat drawing caps the sensors it draws.
24. **LZ's 120 outer-detector sensors stay under "not drawn"**: they hang on ladders at a printed radius with
    no part to carry them. The entry gives the count and the radius.
25. **HEPData tables.** hepdata.net is an open-data service meant to be read by programs. The shared fetcher may
    fetch it with a plain, generic client name (no personal or project details) and, if the Python client is
    still refused, through a `curl` subprocess, caching the bytes like any other source. This applies to
    hepdata.net only. Publisher sites and CERN's document server that refuse automated reading stay refused:
    do not try to get round them.
26. **No conversions of published values.** A result printed only as sin^2(2 theta) is not turned into
    sin^2(theta): it is listed in the plot's table as printed and not drawn on the sin^2(theta) axis. If the
    plot page can show such points in a small panel of their own with the axis as published, P7 may add it.
    Asymmetric errors that the PDF text separates are entered from the passage that prints them together
    (often the abstract or a table); if none does, the point has no bar and its note says why.
27. **What counts as a shell.** In order of preference: the whole detector's size; its outermost structure
    (yoke, outer tank, outer cryostat, muon system); its main sensitive volume when that is the detector.
    These count towards the hundred. A lone inner part is allowed as a model, says so on screen, and is
    reported separately (SHELL_PLAYBOOK.md, last section). The S6 reviewer classifies every shell.
28. **Supersession across experiments** is allowed where the later paper itself says it analyses the earlier
    experiment's data too (MINOS+ 2020 includes all MINOS data): the later measurement names the earlier
    experiment in `includes_data_of` with the sentence that says so, and the validator then accepts
    `superseded_by` between them. (Built with P7, when the plots are published.)
29. **Plot bundles are split per panel.** A plot with several panels is built as `plots/<plot>.json` (definition,
    captions, panel list, counts) plus one `plots/<plot>--<panel>.json` per panel with that panel's points; the
    size caps apply per file. The plot page loads a panel when it is shown; a topic page loads only the panel
    it draws. (Built with P4, in hepgraph/atlas/plots.py and the plot page.)
30. **One measurement file per paper, shared between batches.** Where two research batches entered different
    panels' points from the same paper, the files are combined point by point (never by keeping one side),
    through the import tool, by a merge package that a second agent checks.
31. **IceTop at its real places.** The Atlas holds IceTop's 162 tank positions (geometry:icetop-tanks-stations-*).
    The IceTop layer (in the IceCube model and in the IceTop shell) is entered as 162 tanks with
    `positions_from` those records, and its words say "162 tanks in 81 stations" with both numbers sourced.
    (Done in the data polish that follows the flagship review.)
32. **Item 25 is WITHDRAWN.** hepdata.net answers automated clients with a bot challenge, so it is a site that
    refuses automated reading: do not fetch it by curl or any other route. A curve whose numbers exist only
    there is not entered. A researcher may use the same numbers where the collaboration itself publishes them
    for reading by programs (an arXiv ancillary file, the experiment's own data-release page), cited as such;
    otherwise the plot shows the ranges and benchmark values that the paper states in words, and the worklog
    says which curves are missing and why.
33. **Role `detector_units`** ("Detector units") for the units of an array that are not light sensors:
    scintillator counters, radio antennas, whole tanks counted as units. (schema.MODEL_ROLES,
    models.ROLE_LABELS, palette.js with its own colour and legend entry.)
34. **Strings measured from the sea floor.** A `string_array` may give, instead of `depth_top`/`depth_bottom`,
    a sourced `floor_depth` with sourced `height_first` and `height_last` above the floor (ANTARES, KM3NeT
    print these). The resolver places the instrumented part at floor_depth - height: a definition, stated in
    the layer's drawn note, not a guess.
35. **Words must not claim more than the numbers.** The generated text says "inside" only when the size
    entered is an inside size (`d_in`, `r_in`, or a vessel's inside length), keeps "about" when the quantity is
    approximate, and a surface array may say `grid: "triangular" | "square"` when the paper says which.
36. **Double-beta plot: a seventh series "Other isotopes"** (cadmium-116, neodymium-150 and any other with a
    published neutrinoless limit), each point labelled with its isotope. (Definition change made with P7.)
37. **Headline rule for a point.** Use the value the paper's abstract gives for that experiment's own data.
    Where the abstract's value combines the experiment with an EARLIER PHASE of itself, use it and say so in the
    definition. Where it combines with ANOTHER experiment's data, use the experiment's own value if the paper
    prints one; otherwise use the combined value with the label "combined with <experiment>". P7 applies this
    across all batches (R4 and R5 differ today) and sets supersession across CUORICINO, CUORE-0 and CUORE
    under item 28.
38. **"Inside" needs a sourced wall.** The generated words call a size "inside" (and a fact "Inner diameter")
    only when the layer gives an inside size AND a sourced wall thickness; otherwise the size is stated plainly
    ("7.6 m across, 6.1 m tall"), because the paper does not say which it is and the drawing cannot show the
    difference. (Polish package after M1c.)
39. **Supersession is per point where a file feeds several series.** `superseded_by` on a point may name
    "<measurement-slug>" (as today) or "<measurement-slug>#<series>"; a point is shown as superseded only when
    the later file has a point in the same series (or the named one). Fixes NEMO-3 2005 and the three undrawn
    theta13 rows after the merge. (P7 implements with the cross-experiment rule of item 28.)
40. **Unit `ft`** (feet) is allowed in model sizes, like `inch`: the paper's number and unit are kept as
    written and shown, and metres are computed for drawing. (Polish package after M1c, with item 38.)
41. **"Maximal mixing" is sin²2θ = 1 by definition.** Where a paper states a limit on Δm² "for maximal mixing"
    or "at full mixing", the point may be drawn at sin²2θ = 1, with the paper's words as the quote and a note
    on the point saying: the paper says "maximal mixing", which means sin²2θ = 1. This is a definition, not a
    conversion of a published value (item 26 stands for everything else). (P7 applies it to NOMAD and OPERA 2018.)
42. **A part may be placed from another part's face** when the paper states that relation with a number: a layer's
    position may name another layer's face plus a sourced offset (quote and locator as for any quantity). Used
    for parts such as JUNO's Top Tracker above the water pool. Without a printed relation the part stays not
    drawn, with the true reason. (M6 implements if the change is small; otherwise the reason text alone is fixed.)
43. **Scale figures by size (refines item 11).** The person is always shown. The bus is shown by default when
    the model's largest dimension is 5 m or more. The ten-storey building is shown by default only from 15 m;
    below that it is one press away ("Show building"), so that a small detector is not dwarfed on its own page.
    Every model still offers all three. (M6.)
44. **Separate runs of one experiment may be current together.** A point may carry `run` (for example "Run I",
    "Run II"); like `channel`, results of different runs do not replace each other unless a later paper says it
    includes the earlier run's data. Used for the CDF 2000 and D0 2002 W-mass results (Run I), which the 2012
    Tevatron combination still uses beside Run II. (P7.)
