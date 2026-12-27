""""Fire a particle" at KATRIN: which electrons get through the spectrometer.

The numbers and words are data (data/atlas/models/fire-katrin.json). The rule and the two
pictures (static/atlas/js/model3d/fire-filter-*.js) are run in Node on the built file. The
rule is checked against the adiabatic invariant written out here from the fields.
"""

from __future__ import annotations

import copy
import datetime as dt
import json
import math
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models, validate

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed")
DAY = "2026-12-22"


@pytest.fixture(scope="module")
def atlas():
    return load.load_atlas(DATA)


@pytest.fixture(scope="module")
def bundles(atlas):
    return models.build_bundles(atlas)


def _node(body: str, data=None):
    script = "import fs from 'node:fs';\nconst input = JSON.parse(fs.readFileSync(0, 'utf8'));\n" + body
    result = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", script], cwd=ROOT,
                            input=json.dumps(data), capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


@pytest.fixture(scope="module")
def fired(bundles):
    """{(angle, surplus): respond + the two pictures} for every electron offered."""
    rows = _node(f"""
const M = await import({json.dumps((JS / 'model3d' / 'fire-filter-model.js').as_uri())});
const D = await import({json.dumps((JS / 'model3d' / 'fire-filter-draw.js').as_uri())});
const out = [];
for (const angle of input.angles.values) for (const surplus of input.surplus.values) {{
  const ev = M.respond(input, {{ angle, surplus }});
  out.push({{ ...ev, beam: D.beamSvg(input, ev, {{ theme: 'standard', width: 360 }}).svg,
    map: D.mapSvg(input, [{{ ...ev, n: 1 }}], {{ theme: 'standard' }}).svg }});
}}
console.log(JSON.stringify(out));
""", bundles["models/fire-katrin.json"])
    return {(ev["angle"], ev["surplus"]): ev for ev in rows}


def test_katrin_is_offered_with_its_own_page(bundles):
    assert bundles["models/index.json"]["models"]["katrin"]["fire"] == {"ok": True, "reason": None, "kind": "filter"}
    assert bundles["models/katrin.json"]["fire"]["kind"] == "filter"
    assert "fire-katrin" not in bundles["models/index.json"]["models"]
    assert bundles["models/fire-katrin.json"]["detector"] == "katrin"
    assert models.pages(bundles)["view/fire/katrin"] == (
        "Fire a particle in the KATRIN spectrometer",
        "Fire an electron into the KATRIN spectrometer and see whether it gets through to the detector.")


def _expected(angle, surplus):
    """Energy 18.6 keV in 2.52 T: the invariant sin²θ/B gives the sideways energy where the
    field is smallest, the resolution 2.77 eV fixes that field as 4.2 T x 2.77 / 18600."""
    b_min = 4.2 * 2.77 / 18600
    sideways = 18600 * math.sin(math.radians(angle)) ** 2 * b_min / 2.52
    if surplus <= sideways:
        return "turned-back"
    return "mirrored" if math.sin(math.radians(angle)) ** 2 * 4.2 / 2.52 > 1 else "detected"


@needs_node
def test_every_electron_ends_where_the_fields_say(fired):
    assert len(fired) == 30
    for key, ev in fired.items():
        assert ev["outcome"] == _expected(*key), key
    assert {ev["outcome"] for ev in fired.values()} == {"detected", "turned-back", "mirrored"}
    assert fired[20, 1]["outcome"] == "detected" and fired[40, 1]["outcome"] == "turned-back"
    assert fired[60, 5]["outcome"] == "mirrored" and fired[50, 5]["outcome"] == "detected"
    assert all(fired[a, -2]["outcome"] == "turned-back" for a in (0, 20, 40, 50, 60, 75))


@needs_node
def test_the_largest_angle_is_the_papers_and_the_share_is_a_solid_angle(bundles, fired):
    out = _node(f"""
const M = await import({json.dumps((JS / 'model3d' / 'fire-filter-model.js').as_uri())});
console.log(JSON.stringify({{ limit: M.largestAngle(input), edge: M.sidewaysEnergy(input, M.largestAngle(input)),
  shares: [-1, 0, 1.385, 2.77, 50].map((x) => M.shareThrough(input, x)) }}));
""", bundles["models/fire-katrin.json"])
    assert out["limit"] == pytest.approx(math.degrees(math.asin(math.sqrt(0.6))))
    assert 50 < out["limit"] <= 51
    assert out["edge"] == pytest.approx(2.77)
    top = 1 - math.sqrt(0.4)
    assert out["shares"] == pytest.approx([0, 0, 1 - math.sqrt(0.7), top, top])
    assert "about 37 in 100" in fired[0, 5]["share"] and "none reaches" in fired[0, -2]["share"]


@needs_node
def test_the_pictures_end_the_electron_where_the_words_do(fired):
    for key, ev in fired.items():
        for svg in (ev["beam"], ev["map"]):
            assert "NaN" not in svg and "undefined" not in svg, key
        assert f'data-drawing="{ev["outcome"]}"' in ev["beam"], key
        assert f'ff-shot ff-{ev["outcome"]}' in ev["map"], key
        assert ("ff-hit" in ev["beam"]) == (ev["outcome"] == "detected"), key
        assert ("ff-back" in ev["beam"]) == (ev["outcome"] != "detected"), key
        end = float(re.search(r'<polyline points="([^"]+)"', ev["beam"])[1].split()[-1].split(",")[0]) / 360
        assert end == pytest.approx({"turned-back": 0.47, "mirrored": 0.775, "detected": 0.91}[ev["outcome"]], abs=0.002), key


@needs_node
def test_the_map_shades_exactly_the_electrons_that_get_through(bundles, fired):
    """A marker lies inside the shaded shape if and only if its electron is counted."""
    for key, ev in fired.items():
        shape = [tuple(map(float, p.split(","))) for p in re.search(r'<polygon points="([^"]+)"', ev["map"])[1].split()]
        circle = re.search(r'class="ff-shot ff-detected"', ev["map"])
        if circle:
            x, y = map(float, re.search(r'<circle cx="([\d.]+)" cy="([\d.]+)"', ev["map"]).groups())
        elif ev["outcome"] == "mirrored":
            x, y = (float(v) + 5.5 for v in re.search(r'<rect x="([\d.]+)" y="([\d.]+)" width="11"', ev["map"]).groups())
        else:
            x, y = map(float, re.search(r'<path d="M([\d.]+),([\d.]+)', ev["map"]).groups())
            x, y = x + 5, y + 5
        y -= 0.2  # an electron straight along the field sits on the axis, the edge of the shape
        inside = False
        for (ax, ay), (bx, by) in zip(shape, shape[1:] + shape[:1]):
            if (ay > y) != (by > y) and x < ax + (y - ay) * (bx - ax) / (by - ay):
                inside = not inside
        assert inside == (ev["outcome"] == "detected"), (key, x, y)


def test_the_printed_numbers_are_in_their_quotes(bundles):
    numbers = bundles["models/fire-katrin.json"]["numbers"]
    assert {k: (n["value"], n["unit"]) for k, n in numbers.items()} == {
        "energy": (18.6, "keV"), "resolution": (2.77, "eV"), "source_field": (2.52, "T"), "max_field": (4.2, "T")}
    for number in numbers.values():
        assert number["printed"] in number["quote"] and number["sources"] == ["src:geo-kit-katrin-design-paper"]


@pytest.mark.parametrize("break_it, rule", [
    (lambda r: r["numbers"]["resolution"].update(quote="a resolution of a few eV"), "model-quote"),
    (lambda r: r["numbers"]["source_field"].update(unit="mT"), "model-dimension"),
    (lambda r: r["numbers"]["max_field"].update(value=2.0, printed="6T"), "model-dimension"),
    (lambda r: r["numbers"].pop("max_field"), "model-type"),
    (lambda r: r["outcomes"].pop("mirrored"), "model-type"),
    (lambda r: r["outcomes"]["detected"]["layers"][0].update(id="no-such-part"), "model-type"),
    (lambda r: r["angles"].update(start=33), "model-type"),
    (lambda r: r["outcomes"]["detected"]["claims"][0].pop("sources"), None),
])
def test_the_validator_refuses_a_broken_filter_file(atlas, break_it, rule):
    saved = atlas.models
    atlas.models = {**saved, "fire-katrin": copy.deepcopy(saved["fire-katrin"])}
    try:
        context = validate._Context(atlas=atlas, build_date=dt.date.fromisoformat(DAY),
                                    raw=validate._read_raw(Path(atlas.root)), selection=DAY[:7])
        errors = lambda: {(f.rule, f.pointer, f.message) for f in models.check(context) if f.level == "error"}
        before = errors()
        break_it(atlas.models["fire-katrin"])
        new = errors() - before
    finally:
        atlas.models = saved
    assert new if rule is None else rule in {r for r, _, _ in new}


@needs_node
def test_the_address_holds_the_angle_and_the_energy_even_below_the_filter():
    out = _node("""
globalThis.window = { location: new URL('http://atlas.test/atlas/view/fire/katrin?fa=0&fx=-2'), addEventListener() {},
  history: { pushState(s, _, u) { window.location = new URL(u, window.location); }, replaceState(s, _, u) { window.location = new URL(u, window.location); } } };
const state = await import('./static/atlas/js/state.js');
const first = state.init().fire;
state.patchQuietly({ fire: { angle: 40, surplus: 0.5 } });
const edited = window.location.search;
const barrel = state.patchFromLink('/atlas/view/fire/cms?fp=muon&fm=20&fq=1').fire;
console.log(JSON.stringify({ first, edited, barrel }));
""")
    assert out["first"] == {"angle": 0, "surplus": -2}
    assert out["edited"] == "?fa=40&fx=0.5"
    assert out["barrel"] == {"kind": "muon", "energy": 20, "charge": 1}
