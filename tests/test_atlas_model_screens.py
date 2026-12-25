"""The 3D pages as a reader meets them (screen review of 25 December): what is cut, what can be
walked into, and what the pages then say. Node and Python only: no browser."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models, pages

ROOT = Path(__file__).resolve().parent.parent
ATLAS = ROOT / "static" / "atlas"
JS = ATLAS / "js"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed")


@pytest.fixture(scope="module")
def bundles():
    atlas = load.load_atlas(ROOT / "data" / "atlas")
    return {path.removeprefix("models/").removesuffix(".json"): bundle
            for path, bundle in models.build_bundles(atlas).items()
            if path.startswith("models/") and "layers" in bundle}


def _node(body, data=None):
    modules = (("D", "model3d/describe"), ("S", "model3d/scene"), ("R", "views/model-rows"), ("L", "views/room-layout"))
    script = "import fs from 'node:fs';\n" + "".join(
        f"const {name} = await import({json.dumps((JS / (module + '.js')).as_uri())});\n" for name, module in modules
    ) + "const input = JSON.parse(fs.readFileSync(0, 'utf8'));\n" + body
    result = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", script],
                            input=json.dumps(data), capture_output=True, text=True, timeout=240)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


@needs_node
def test_the_walk_starts_inside_every_model_that_can_be_walked_into(bundles):
    got = _node("console.log(JSON.stringify(Object.values(input).filter(D.canWalk)"
                ".filter((b) => S.walkPlace(b, S.walkPose(b, 0)).where === 'outside').map((b) => b.slug)));", bundles)
    assert got == [] and len(bundles) > 200


@needs_node
def test_outside_one_drawn_part_is_not_said_to_be_outside_the_detector(bundles):
    got = _node("""
console.log(JSON.stringify(['babar', 'microboone', 'cms'].map((slug) => {
  const c = D.walkContext(input[slug]);
  return [D.whereWords('outside', null, c), D.walkText(1.2, null, 'outside', null, c), D.walkNote(1.2, 'outside', null, c)];
})));""", bundles)
    assert got[0] == ["You are outside the drift chamber, the only part drawn.", "1.2 m, outside the drift chamber",
                      "Seen from outside the drift chamber, 1.2 m from the centre."]
    assert got[1][0] == "You are outside the liquid-argon active volume, the only part drawn."
    assert got[2][:2] == ["You are outside the detector.", "1.2 m, outside the detector"]


@needs_node
def test_a_surface_array_is_never_cut_and_is_walked_among(bundles):
    got = _node("""
const b = input.veritas, c = D.walkContext(b);
console.log(JSON.stringify([D.canCut(b), D.opensCut(input.icecube), D.canCut(input.icecube), D.opensCut(input.cms),
  D.whereWords('facing', b.layers[0], c), D.walkText(29, b.layers[0], 'facing', null, c),
  D.canCut(input['pierre-auger-observatory']), D.opensCut(input['pierre-auger-observatory'])]));""", bundles)
    # (Auger's one station drawn in detail has an inside: it can still be opened)
    assert got == [False, False, True, True, "You are among the telescopes.", "29 m, among the telescopes", True, False]
    room = (JS / "views" / "room.js").read_text(encoding="utf-8")
    scene = (JS / "model3d" / "scene.js").read_text(encoding="utf-8")
    assert "bundles.filter(opensCut)" in room and "cut && entry.cuttable && !whole" in scene
    assert "layer.geom.kind !== 'ground_units' && (view === 'room' ? opensCut(bundle) : canCut(bundle))" in scene


@needs_node
def test_titles_claim_inside_and_out_only_where_there_is_an_inside(bundles):
    said = _node("console.log(JSON.stringify(Object.fromEntries(Object.entries(input)"
                 ".map(([s, b]) => [s, [R.pageName(b.name, b), D.canWalk(b), D.canCut(b)]]))));", bundles)
    for slug, bundle in bundles.items():
        assert said[slug][0] == models.page_title(bundle["name"], bundle), slug
    assert said["aleph"] == ["ALEPH detector, its outline", False, False]
    assert said["babar"][0] == "BaBar detector, one part of it"
    assert said["microboone"][0] == "MicroBooNE detector, its main sensitive volume"
    assert said["cms"] == ["CMS detector, inside and out", True, True]
    assert said["hyper-kamiokande"][0].endswith(", inside and out")
    long = "A" * 30 + " " + "B" * 40 + ", its outline"
    assert pages.fit_title(long).endswith("…, its outline")
    subtitle = _node("console.log(JSON.stringify(D.modelSubtitle(input.babar)));", bundles)
    assert subtitle.startswith("One part of the detector, the drift chamber: ")


@needs_node
def test_the_katrin_room_explains_its_gap_and_stands_the_building_clear(bundles):
    got = _node("""
const l = L.roomLayout(input.katrin, input.cms);
console.log(JSON.stringify({ places: l.places, boxes: l.boxes, notes: L.roomNotes(input.katrin) }));""", bundles)
    building, katrin = got["places"]["building"], got["boxes"][0]
    assert building[0] + 7.5 < katrin["min"][0], "beside the long one, not behind its far end"
    assert any("58 m runs from the source tube at the far end to the tank" in n for n in got["notes"])


def test_only_the_content_area_scrolls():
    """A caption kept for screen readers is placed absolutely: the scroller has to hold it."""
    css = (ATLAS / "views.css").read_text(encoding="utf-8")
    rule = css[css.index("\n.view-host {"):]
    assert "position: relative;" in rule[:rule.index("}")]
