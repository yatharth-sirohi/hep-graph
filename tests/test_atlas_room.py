"""Two detectors in one room (models 4.3): the arithmetic and words (room-layout.js, run under
Node on the built models), its row in the list of things to do, and its page on the server."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import pages

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "static" / "atlas" / "js"
BUILT = ROOT / "static" / "atlas" / "generated" / "models"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed")


def _node(body: str, *slugs: str, data=None):
    """Run `body` with room-layout.js as L and the built bundles of `slugs` as `models`."""
    script = (
        "import fs from 'node:fs';\n"
        f"const L = await import({json.dumps((JS / 'views' / 'room-layout.js').as_uri())});\n"
        "const input = JSON.parse(fs.readFileSync(0, 'utf8'));\n"
        "const models = input.models;\n" + body
    )
    payload = {"models": [json.loads((BUILT / f"{s}.json").read_text(encoding="utf-8")) for s in slugs], "data": data}
    result = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", script],
                            input=json.dumps(payload), capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def _out(expression: str, *slugs: str, data=None):
    return _node(f"console.log(JSON.stringify({expression}));", *slugs, data=data)


def _detector_models() -> list[str]:
    """The built detector models: the index's, not the shaft ride's waypoint file beside them."""
    return sorted(json.loads((BUILT / "index.json").read_text(encoding="utf-8"))["models"])

@needs_node
def test_an_address_names_two_different_known_detectors_or_opens_the_picker():
    known = ["cms", "super-kamiokande", "lz"]
    cases = ["", "lz,cms", "cms,cms", "cms,nothing", "cms", "cms,lz,cms", ","]
    got = _out("input.data.cases.map((arg) => L.parsePair(arg, input.data.known))",
               data={"cases": cases, "known": known})
    assert got == [["cms", "super-kamiokande"], ["lz", "cms"], None, None, None, None, None]


@needs_node
@pytest.mark.parametrize("width, square", [(3, 1), (59, 1), (60, 10), (599, 10), (600, 100), (1200, 100), (60000, 1000)])
def test_the_floor_square_is_the_largest_that_gives_six_across(width, square):
    assert _out("L.gridSquare(input.data)", data=width) == square


@needs_node
@pytest.mark.parametrize("pair", [("cms", "super-kamiokande"), ("atlas", "lz"), ("icecube", "juno"),
                                  ("katrin", "cms"), ("xenon10", "exo-200")])
def test_the_two_stand_on_one_floor_side_by_side_with_the_figures_clear_of_both(pair):
    got = _out("L.roomLayout(models[0], models[1])", *pair)
    bundles = [json.loads((BUILT / f"{s}.json").read_text(encoding="utf-8")) for s in pair]
    widths = [b["bounds"]["max"][0] - b["bounds"]["min"][0] for b in bundles]
    left, right = got["boxes"]
    assert right["min"][0] - left["max"][0] == pytest.approx(max(2, 0.05 * max(widths)))
    for bundle, box, offset in zip(bundles, got["boxes"], got["offsets"]):
        for i in range(3):  # nothing is scaled: the box is the bundle's own, moved
            assert box["max"][i] - box["min"][i] == pytest.approx(bundle["bounds"]["max"][i] - bundle["bounds"]["min"][i])
        if bundle["template"] in ("string-array", "surface-array"):
            assert offset[1] == 0  # the surface stays the floor: an array keeps its depth
        else:
            assert box["min"][1] == pytest.approx(0, abs=1e-9)
    standing = [box for box, b in zip(got["boxes"], bundles) if not b["template"].endswith("-array")]
    front = max(box["max"][2] for box in standing)
    bus, person, building = (got["places"][k] for k in ("bus", "person", "building"))
    assert person[2] - 0.15 > front and person[1] == 0
    assert bus[2] - 1.25 > front
    if got["figuresDefault"]["bus"]:
        assert person[0] + 0.25 < bus[0] - 6  # beside the bus, not inside it
    assert all(building[2] + 7.5 < box["min"][2] for box in standing if box["min"][0] - 7.5 < building[0] < box["max"][0] + 7.5)


@needs_node
def test_the_sizes_are_said_from_the_bundles_and_the_ratio_from_the_drawn_heights():
    got = _out("[L.sizeSentence(models[0]), L.sizeSentence(models[1]), L.ratioSentence(models[0], models[1]),"
               " L.roomTitle(models[0], models[1])]", "cms", "super-kamiokande")
    bundles = [json.loads((BUILT / f"{s}.json").read_text(encoding="utf-8")) for s in ("cms", "super-kamiokande")]
    cms, sk = (b["bounds"]["max"][1] - b["bounds"]["min"][1] for b in bundles)
    assert got == ["CMS is 21.6 m long and 14.6 m across.",
                   "Super-Kamiokande is 39.3 m across and 41.4 m tall.",
                   f"Super-Kamiokande is {sk / cms:.1f} times as tall as CMS.",
                   "CMS and Super-Kamiokande in one room"]


@needs_node
def test_an_outline_of_one_part_names_the_part_and_a_whole_one_does_not():
    slugs = ("xenon1t", "babar", "hawc", "aleph", "minos-far-detector", "cms")
    got = _out("models.map((m) => L.subjectName(m))", *slugs)
    assert got == ["XENON1T (its water tank)", "BaBar (its drift chamber)",
                   "the HAWC water-Cherenkov array (one water tank of 300)", "ALEPH", "the MINOS far detector", "CMS"]
    # every single-part outline says what it draws, unless it draws the whole
    every = _detector_models()
    for slug, (part, name, level, parts) in zip(every, _out(
            "models.map((m) => [L.drawnPart(m), m.layers[0].name, m.level, m.layers.length])", *every)):
        if part is not None:
            assert level == "shell", slug
        elif level == "shell" and parts == 1:  # a shell of two parts is no single-part outline
            assert re.search(r"whole|outline|planes|strings", name, re.I), (slug, name)


@needs_node
def test_an_array_under_the_ice_says_how_deep_and_compares_depth():
    got = _out("[L.depthNote(models[0]), L.depthNote(models[1]), L.ratioSentence(models[0], models[1])]",
               "icecube", "lz")
    assert got[0] == "The IceCube in-ice array lies under the ice. Its top is 1,450 m down."
    assert got[1] is None
    assert got[2].startswith("The IceCube in-ice array reaches ") and got[2].endswith(" times as far down as LZ is tall.")
    wide = _out("L.ratioSentence(models[0], models[1])", "pierre-auger-observatory", "cms")
    assert " times as wide as CMS." in wide  # a ground array's height is one station's


@needs_node
@pytest.mark.parametrize("pair", [("hawc", "exo-200"), ("xenon10", "swgo")])
def test_an_outline_of_one_tank_stands_on_the_floor_like_any_other(pair):
    """It is an array's template, but one tank is drawn: the figures keep clear of it, and
    heights are compared, not widths."""
    got = _out("[L.roomLayout(models[0], models[1]), L.ratioSentence(models[0], models[1])]", *pair)
    layout, ratio = got
    bus = layout["places"]["bus"]
    assert bus[2] - 1.25 > max(box["max"][2] for box in layout["boxes"])
    assert " times as tall as " in ratio


@needs_node
def test_an_array_drawn_as_one_solid_block_stands_in_the_room_as_a_detector_does():
    """KM3NeT/ARCA is an array by its template, but its model is one block for its whole volume,
    1 km across and 612 m tall, standing on the ground line. It is not a spread array: a
    detector to its left stands in line with its front (farther back the block would hide it),
    the figures stand at that front, and the sentence compares heights, not a depth."""
    block = json.loads((BUILT / "km3net-arca.json").read_text(encoding="utf-8"))
    assert block["template"] == "string-array" and [layer["geom"]["kind"] for layer in block["layers"]] == ["tube"]
    got = _out("[['cms', 'km3net-arca'], ['km3net-arca', 'cms'], ['alice', 'km3net-arca'], ['km3net-arca', 'icecube'],"
               " ['antares', 'km3net-arca']].map((pair) => { const [a, b] = pair.map((slug) => "
               "models.find((m) => m.slug === slug)); const l = L.roomLayout(a, b);"
               " return { boxes: l.boxes, places: l.places, ratio: L.ratioSentence(a, b) }; })",
               "cms", "km3net-arca", "alice", "icecube", "antares")
    left, right, tall, with_ice, with_sea = got
    front = left["boxes"][1]["max"][2]
    assert front == 500
    # to the left of the block (the eye is at the front right) the detector comes to the front line
    assert left["boxes"][0]["max"][2] == front and tall["boxes"][0]["max"][2] == front
    # to its right nothing hides it: it stands beside the middle, as beside any other
    assert right["boxes"][1]["min"][2] == -right["boxes"][1]["max"][2]
    for layout in got:   # the bus and the person stand in front of the block, not inside it
        assert layout["places"]["bus"][2] > front and layout["places"]["person"][2] > front
    assert left["ratio"].endswith(" times as tall as CMS.") and "far down" not in left["ratio"]
    assert right["ratio"] == left["ratio"]
    assert with_ice["ratio"].startswith("The IceCube in-ice array reaches 4.0 times as far down as KM3NeT/ARCA")
    assert with_ice["ratio"].endswith(" is tall.")
    assert " times as tall as ANTARES" in with_sea["ratio"]
    # strings hanging under the sea are a spread array still: nothing is moved for them
    assert with_sea["boxes"][0]["max"][1] < 0 and with_sea["boxes"][0]["max"][2] < 200


@needs_node
def test_no_model_is_hidden_behind_a_figure_or_behind_the_other_one():
    """Every pair of built models that brings the bus and the building: seen along the direction
    of the home view (views/room-layout.js VIEW_FROM), no model's front is mostly behind a figure or
    behind the other model. (Spread arrays are far larger than anything that could hide them.)"""
    view = re.search(r"VIEW_FROM = \[([^\]]+)\]", (JS / "views" / "room-layout.js").read_text(encoding="utf-8"))[1]
    assert "viewFrom: VIEW_FROM" in (JS / "views" / "room.js").read_text(encoding="utf-8"), "the view looks from there"
    every = _detector_models()
    hidden = _node("""
const D = input.data.view, sizes = {person: [0.5, 1.8, 0.3], bus: [12, 3, 2.5], building: [15, 30, 15]};
const behind = (p, box) => { let lo = 0, hi = Infinity; for (let i = 0; i < 3; i++) {
  const a = (box.min[i] - p[i]) / D[i], b = (box.max[i] - p[i]) / D[i];
  lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b)); } return lo <= hi; };
const out = [];
for (const a of models) for (const b of models) {
  if (a === b) continue;
  const l = L.roomLayout(a, b);
  if (!l.figuresDefault.bus) continue;
  [a, b].forEach((m, k) => {
    const box = l.boxes[k];
    if (box.max[0] - box.min[0] > 50) return;
    const figures = Object.entries(sizes).filter(([id]) => id === 'person' || l.figuresDefault[id]).map(([id, [w, h, d]]) => { const [x, y, z] = l.places[id];
      return {min: [x - w / 2, y, z - d / 2], max: [x + w / 2, y + h, z + d / 2]}; });
    const points = [0.1, 0.5, 0.9].flatMap((u) => [0.1, 0.5, 0.9].map((v) => [
      box.min[0] + u * (box.max[0] - box.min[0]), box.min[1] + v * (box.max[1] - box.min[1]), box.max[2]]));
    const n = points.filter((p) => [...figures, l.boxes[1 - k]].some((c) => behind(p, c))).length;
    if (n > points.length * 0.4) out.push([a.slug, b.slug, m.slug, n]);
  });
}
console.log(JSON.stringify(out.slice(0, 10)));""", *every, data={"view": [float(v) for v in view.split(",")]})
    assert hidden == []


@needs_node
def test_the_table_and_the_notes_say_where_the_drawing_is_larger_or_differs():
    rows = _out("L.sizeRows(models[0], models[1])", "atlas", "cms")
    bounds = json.loads((BUILT / "cms.json").read_text(encoding="utf-8"))["bounds"]
    drawn = bounds["max"][2] - bounds["min"][2]
    assert rows[0] == ["Size, from the sources", "44 m long, 25 m across", "21.6 m long, 14.6 m across"]
    assert rows[3][2] == f"{float(f'{drawn:.3g}'):g} m"
    notes = _out("[L.roomNotes(models[0]), L.roomNotes(models[1])]", "atlas", "cms")
    assert any(n.startswith("ATLAS: The 2008 detector paper gives 44 m") for n in notes[0])  # DECISIONS 2
    assert any("beyond the stated size" in n for n in notes[1])
    assert any("faint parts" in n for n in notes[1])


@needs_node
def test_a_drawing_that_adds_a_wall_to_the_size_given_says_so():
    notes = _out("[L.roomNotes(models[0]), L.roomNotes(models[1])]", "reno", "xenonnt")
    assert any("drawing adds the wall" in n for n in notes[0])
    assert not any("drawing adds the wall" in n for n in notes[1])


@needs_node
def test_the_list_of_things_to_do_has_the_row_of_the_room():
    script = (f"const M = await import({json.dumps((JS / 'views' / 'activity-rows.js').as_uri())});"
              "console.log(JSON.stringify(M.ACTIVITY_ROWS));")
    out = subprocess.run([NODE, "--input-type=module", "-e", script], capture_output=True, text=True, check=True)
    row = next(r for r in json.loads(out.stdout) if r["slug"] == "room")
    assert row["href"] == "/atlas/view/room" and row["title"] == "Two detectors in one room" and row["lead"]


@pytest.mark.parametrize("key", ["view/room", "view/room/cms,lz", "view/room/cms,cms"])
def test_the_room_opens_on_the_server_and_is_not_offered_to_search_engines(tmp_path, key):
    page = pages.PageIndex(tmp_path / "none.json").find(key, {})
    assert (page.status, page.index, page.title) == (200, False, "Two detectors in one room")


def test_nothing_of_the_room_is_fetched_before_it_is_opened():
    """registry.js may import it only on demand; no start-up module imports its files."""
    for path in JS.rglob("*.js"):
        text = path.read_text(encoding="utf-8")
        static = re.findall(r"^(?:import|export)\b[^;]*?from\s+'([^']+)'", text, re.M | re.S)
        if path.name not in ("room.js", "room-layout.js"):
            assert not any(name.endswith(("/room.js", "/room-layout.js")) for name in static), path
    assert "load: () => import('./room.js')" in (JS / "views" / "registry.js").read_text(encoding="utf-8")


@needs_node
def test_every_detector_says_its_size_as_a_sentence_and_an_array_has_its_units():
    """Every built model, so every kind of pair: the two sentences of a room are said one by
    one. An array's words start with a count of its units, whatever the unit word."""
    every = _detector_models()
    sizes, said, names = _out("[models.map((m) => m.size_text), models.map((m) => L.sizeSentence(m)),"
                              " models.map((m) => m.name)]", *every)
    counted = 0
    for slug, size, sentence, name in zip(every, sizes, said, names):
        count = re.match(r"(about )?[\d,]+ (?!(?:mm|cm|m|km|ft)\b)[^\W\d]", size)
        # (a name that is a plural, "MAGIC telescopes", has a plural verb)
        many = re.search(r"(stations|telescopes|instruments)$", re.sub(r" \([^)]*\)$", "", name))
        verb = (" have " if many else " has ") if count else (" are " if many else " is ")
        counted += bool(count)
        assert verb + size.split(",")[0] in sentence, (slug, sentence)
        assert " and and " not in sentence and "and one more and" not in sentence, (slug, sentence)
        if count:
            assert sentence.endswith(size + "."), (slug, sentence)
    assert counted > 10
    words = dict(zip(every, said))
    assert " has 4 telescopes, " in words["h-e-s-s"]
    assert " has 162 tanks in 81 stations, " in words["icetop"]


@needs_node
def test_the_name_of_what_is_drawn_reads_as_english_for_every_model():
    """A part that is "the two eyes" or "one module" takes no "its"; a name in brackets takes
    the part into them; a name that is a plural has "the", "their" and a plural verb; a name
    that ends in "detectors" is one of several only when it is not an array with them."""
    every = _detector_models()
    said = dict(zip(every, _out("models.map((m) => [L.subjectName(m), L.sizeSentence(m), m.layers[0].name])", *every)))
    for slug, (subject, sentence, _) in said.items():
        assert not re.search(r"\b(its|their) (the|an?|one) ", subject), (slug, subject)
        assert ") (" not in subject and "; )" not in subject and subject.count("(") == subject.count(")"), (slug, subject)
        assert not re.search(r"\((The|An?|One) ", subject), (slug, subject)
        # "detector" is left out after a name only, and stays with an article where it is said
        assert not re.search(r"\b(hybrid|neutrino|fluorescence)( \(| has | is |$)", subject + " "), (slug, subject)
        assert not re.match(r"[^(]*\b[Dd]etector( \(|$)", subject) or subject.startswith("the "), (slug, subject)
        assert not re.search(r"\b(its|their) [^)]* of ", subject), (slug, subject)
        assert sentence.startswith(subject[0].upper() + subject[1:] + " "), (slug, sentence)
        many = re.search(r"(stations|telescopes|instruments)( \(|$)", subject.split(";")[0].split(" (its")[0].split(" (their")[0])
        assert bool(re.search(r"\) (have|are) | (have|are) (about )?\d", sentence)) == bool(many), (slug, sentence)
    assert said["flys-eye"][1] == "The Fly's Eye air-fluorescence detector (the two eyes) has 2 eyes, 3.3 km apart."
    assert said["kascade-grande"][1].startswith("The Grande array with the KASCADE detectors (its Grande stations) has 37 stations, ")
    assert said["reno"][0].startswith("one of the RENO detectors (its ")
    assert said["ingrid"][0] == "INGRID (T2K on-axis near detector; one INGRID module of 16)"
    assert said["hires"][1].startswith("The HiRes air-fluorescence detector (HiRes-I and HiRes-II; its fluorescence stations) has 2 detector stations, ")
    assert said["swgo"][0] == "the SWGO water-Cherenkov array (planned; one planned water tank)"
    assert said["kims"][0] == "the KIMS CsI(Tl) array (one CsI(Tl) crystal)"  # (a bracket inside a name is not one after it)
    assert said["picolon"][0] == "the PICOLON NaI(Tl) detector (its sodium iodide crystal)"
    assert said["magic"][1] == "The MAGIC telescopes (their two 17 m Cherenkov telescopes) have 2 telescopes, 85 m apart."
    assert said["pierre-auger-observatory"][1] == "The Pierre Auger Observatory hybrid detector has 1,660 stations, 1.5 km apart."
    assert said["ccfr-detector"][0] == "the CCFR Lab E neutrino detector (its steel target calorimeter)"
    assert said["faser"][0] == "FASER (the active part of the detector)"
    # the same agreement where two are compared, and where an array hangs under the ice
    got = _out("[L.ratioSentence(models[0], models[1]), L.ratioSentence(models[2], models[1]), L.ratioSentence(models[3], models[1]),"
               " L.depthNote(models[3]), L.roomTitle(models[0], models[1])]", "magic", "edelweiss", "veritas", "ara")
    assert re.fullmatch(r"The MAGIC telescopes \(their two 17 m Cherenkov telescopes\) are [\d,.]+ times as wide as "
                        r"EDELWEISS germanium bolometer array \(one germanium crystal\)\.", got[0].replace("the EDELWEISS", "EDELWEISS")), got[0]
    assert " is " in got[1] and " are " not in got[1], got[1]
    assert re.fullmatch(r"The ARA stations \(the radio antennas of one station\) reach [\d,.]+ times as far down as .+ is tall\.", got[2]), got[2]
    # ARA's model does not say what its strings hang in: the page does not say water
    assert got[3] == "The ARA stations lie below the surface. Their top is 170 m down."
    under = dict(zip(("icecube", "baikal-gvd", "p-one", "trident-detector"),
                     _out("models.map((m) => L.depthNote(m))", "icecube", "baikal-gvd", "p-one", "trident-detector")))
    assert under["icecube"] == "The IceCube in-ice array lies under the ice. Its top is 1,450 m down."
    assert under["baikal-gvd"] == "Baikal-GVD lies under water. Its top is 750 m down."
    assert under["p-one"].startswith("The P-ONE pathfinder instruments (STRAW / STRAW-b / P-ONE-1) lie under water. Their top is ")
    assert " lies under water. " in under["trident-detector"]
    assert got[4].startswith("The MAGIC telescopes and ")


@needs_node
def test_an_array_in_a_line_is_as_wide_as_it_is_far_apart():
    """Fly's Eye and HiRes are two stations in a line from front to back: a box 1 m wide and
    kilometres deep. The room took them for one small thing standing on the floor: "MAGIC is
    64.8 times as wide as Fly's Eye", "CMS is 44.3 times as tall as Fly's Eye", the figures
    1.7 km from CMS at one of the eyes, and 1 m squares over 12.6 km of floor."""
    said = _out("[[0, 1], [2, 1], [3, 1], [2, 3]].map(([i, k]) => L.ratioSentence(models[i], models[k]))",
                "magic", "flys-eye", "cms", "hires")
    assert said[0] == ("The Fly's Eye air-fluorescence detector (the two eyes) is 37.1 times as wide as "
                       "the MAGIC telescopes (their two 17 m Cherenkov telescopes).")
    assert said[1] == "The Fly's Eye air-fluorescence detector (the two eyes) is 223.6 times as wide as CMS."
    assert said[2].endswith(" is 3.8 times as wide as the Fly's Eye air-fluorescence detector (the two eyes).")
    assert said[3].startswith("The HiRes air-fluorescence detector (") and said[3].endswith(" times as wide as CMS.")
    beside_cms, two_lines = _out("[L.roomLayout(models[0], models[1]), L.roomLayout(models[2], models[1])]",
                                 "cms", "flys-eye", "hires")
    # the figures stand by CMS, which stands on the floor; the squares suit the 3.3 km
    assert 0 < beside_cms["places"]["bus"][2] < 40 and 0 < beside_cms["places"]["person"][2] < 40
    assert beside_cms["square"] == 100 and two_lines["square"] == 1000
    # two lines side by side are a twentieth of the longer one apart, not 2 m
    assert two_lines["gap"] == pytest.approx(0.05 * 12601, rel=1e-3)
    assert two_lines["boxes"][1]["min"][0] - two_lines["boxes"][0]["max"][0] == pytest.approx(two_lines["gap"])


@needs_node
def test_every_pair_has_a_floor_that_can_be_drawn_and_the_wider_array_is_called_wider():
    """Every pair of built models: the floor's squares are few enough to rule (the line arrays
    asked for 12,648 lines), and where a ground array is compared by width, the one called
    wider is the one that reaches farther over the ground."""
    every = _detector_models()
    got = _node("""
const reach = (m) => Math.max(m.bounds.max[0] - m.bounds.min[0], m.bounds.max[2] - m.bounds.min[2]);
let most = 0;
const wrong = [];
for (const a of models) for (const b of models) {
  if (a === b) continue;
  const layout = L.roomLayout(a, b);
  const depth = Math.max(...layout.boxes.map((x) => x.max[2])) - Math.min(...layout.boxes.map((x) => x.min[2]));
  most = Math.max(most, (layout.width + depth) / layout.square);
  if (![a, b].every((m) => m.template === 'surface-array' && reach(m) > 50)) continue;
  const said = L.ratioSentence(a, b);
  const [big, small] = reach(a) >= reach(b) ? [a, b] : [b, a];
  const first = L.subjectName(big);
  if (!/ as wide as /.test(said) || !(said.startsWith(first[0].toUpperCase() + first.slice(1) + ' ') || / are about as wide as each other/.test(said))) wrong.push(said);
}
console.log(JSON.stringify({ most, wrong: wrong.slice(0, 5), pairs: models.length * (models.length - 1) }));
""", *every)
    assert got["pairs"] > 30000
    assert got["wrong"] == []
    assert got["most"] <= 400, got["most"]
