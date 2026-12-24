"""Powers of ten (views/powers.js): its lengths (amendment A34, type `scale_stops`), the
page's bundle, the pure arithmetic in powers-model.js (run in Node) and the small hooks."""
from __future__ import annotations

import copy
import datetime as dt
import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models, pages, scale_stops, validate

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed")


@pytest.fixture(scope="module")
def atlas():
    return load.load_atlas(DATA)


@pytest.fixture(scope="module")
def context(atlas):
    day = dt.date(2026, 12, 22)
    return validate._Context(atlas=atlas, build_date=day, raw=validate._read_raw(Path(atlas.root)),
                             selection=day.isoformat()[:7])


@pytest.fixture(scope="module")
def record(atlas):
    return atlas.models[scale_stops.SLUG]


@pytest.fixture(scope="module")
def bundle(atlas):
    return models.build_bundles(atlas)[scale_stops.BUNDLE]


def rules(atlas, context, record):
    saved = atlas.models
    atlas.models = {scale_stops.SLUG: record}
    try:
        return {f.rule for f in models.check(context) if f.level == "error"}
    finally:
        atlas.models = saved


def test_the_shipped_file_validates_and_is_not_a_detector_model(atlas, context, record):
    assert rules(atlas, context, record) == set()
    files = models.build_bundles(atlas)
    assert scale_stops.SLUG not in files["models/index.json"]["models"]
    assert f"view/model/{scale_stops.SLUG}" not in models.pages(files)


@pytest.mark.parametrize("change, rule", [
    (lambda r: r.pop("cavern"), "model-dimension"),
    (lambda r: r["cavern"]["width"].pop("quote"), "model-quote"),
    (lambda r: r["cavern"]["height"].update(unit="TeV"), "model-dimension"),
    (lambda r: r["cavern"]["length"].update(sources=["src:no-such-source"]), "dangling-reference"),
    (lambda r: r["earth"]["mean_radius"].update(value=-1), "model-dimension"),
    (lambda r: r.update(accelerator_id="accelerator:no-such"), "model-reference"),
    (lambda r: r.update(ring_geometry_id="geometry:ti18-snd-lhc-point"), "model-outline"),
    (lambda r: r.update(schema="other"), "model-type"),
])
def test_each_rule_catches_its_fault(atlas, context, record, change, rule):
    broken = copy.deepcopy(record)
    change(broken)
    assert rule in rules(atlas, context, broken)


def test_the_bundle_is_the_sources_in_metres(atlas, record, bundle):
    assert bundle["person"] == {"m": 1.8}
    assert [bundle["cavern"][k]["m"] for k in ("length", "width", "height")] == [53, 24.3, 24.5]
    assert bundle["earth"]["mean_radius"]["m"] == 6371 * 1000
    assert bundle["ring"]["circumference"]["m"] == atlas.get("accelerator:lhc")["specs"]["circumference"]["value"]
    for part in (bundle["cavern"]["length"], bundle["earth"]["mean_radius"], bundle["ring"]["circumference"]):
        assert part["quote"] and part["sources"] and part["locator"]
    # The outline is centred on Point 5, so it passes by the collision point.
    outline = bundle["ring"]["outline"]
    assert 0 < bundle["ring"]["shift_m"] < 60

    def from_origin(a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        t = min(1.0, max(0.0, -(a[0] * dx + a[1] * dy) / ((dx * dx + dy * dy) or 1)))
        return math.hypot(a[0] + t * dx, a[1] + t * dy)

    assert min(from_origin(outline[i - 1], p) for i, p in enumerate(outline)) < 0.2
    length = sum(math.dist(outline[i - 1], outline[i]) for i in range(len(outline)))
    assert length == pytest.approx(bundle["ring"]["outline_m"], abs=1)
    assert length == pytest.approx(26659, rel=scale_stops.TOLERANCE)


def test_the_cavern_holds_the_detector(atlas, bundle):
    built = models.build_bundles(atlas)["models/cms.json"]["envelope"]["geom"]
    assert bundle["cavern"]["length"]["m"] > built["z1"] - built["z0"]
    assert min(bundle["cavern"]["width"]["m"], bundle["cavern"]["height"]["m"]) > 2 * built["r1"]


@needs_node
def test_the_arithmetic(atlas, bundle):
    cms = models.build_bundles(atlas)["models/cms.json"]
    script = """
      import * as m from './static/atlas/js/views/powers-model.js';
      const [data, model] = JSON.parse(await new Response(process.stdin).text());
      const rows = m.objects(data, model);
      const person = m.personAt(data, model);
      const ring = m.ringPoints(data.ring);
      const middle = m.middleOf(ring);
      const views = [];
      for (let pt = rows[0].pt; pt < rows[2].pt; pt += 0.02) {
        const span = m.spanM(pt);
        const [cx, cy] = m.centreFor(pt, person, middle);
        views.push({ pt, dx: Math.abs(person[0] - cx) / span, dy: Math.abs(person[1] + 0.9 - cy) / span });
      }
      const length = (p) => p.reduce((s, q, i) => s + Math.hypot(q[0] - p.at(i - 1)[0], q[1] - p.at(i - 1)[1]), 0);
      console.log(JSON.stringify({ rows, views, ring: length(ring),
        ringCentre: m.centreFor(rows[3].pt, person, middle), middle,
        bars: [400, 0.02, 1e-4].map((k) => m.barFor(k, 200)),
        words: [1.8, 53, 26659, 6371000].map(m.lengthWords),
        said: [m.detectorSize(model).diameterFact?.display, m.detectorSize(model).lengthFact?.display],
        north: m.orthographic([6, 90], { lat: 0, lon: 6 }, 10),
        far: m.orthographic([180, 0], { lat: 0, lon: 0.5 }, 10),
        between: [m.between(rows[1].pt, rows), m.between(3.2, rows)].map((b) => [b.at?.id ?? null, b.near.id]),
        clamp: [m.clampPt(-3), m.clampPt(99), m.clampPt(NaN)] }));
    """
    run = subprocess.run([NODE, "--input-type=module", "-e", script], cwd=ROOT, input=json.dumps([bundle, cms]),
                         capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr
    out = json.loads(run.stdout)
    assert [r["id"] for r in out["rows"]] == ["person", "detector", "cavern", "ring", "earth"]
    assert [r["across"] for r in out["rows"][:3]] == [1.8, 21.6, 53]
    assert out["rows"][4]["across"] == 2 * 6371000
    for row in out["rows"]:     # at its stop an object fills 0.6 of the shorter side
        assert row["across"] / 10 ** row["pt"] == pytest.approx(0.6)
    # The person never leaves the picture while the view slides to the collision point.
    assert max(v["dx"] for v in out["views"]) < 0.48 and max(v["dy"] for v in out["views"]) < 0.48
    assert out["views"][0]["dx"] == pytest.approx(0, abs=1e-9)
    assert out["ring"] == pytest.approx(26659, rel=1e-5)
    assert out["ringCentre"] == pytest.approx(out["middle"])
    assert [b["label"] for b in out["bars"]] == ["0.5 m", "10 km", "2,000 km"]
    assert all(b["px"] <= 200 for b in out["bars"])
    assert out["words"] == ["1.8 m", "53 m", "26.7 km", "6,371 km"]
    assert out["north"]["at"] == pytest.approx([0, 10]) and out["north"]["near"]
    assert not out["far"]["near"] and math.hypot(*out["far"]["at"]) == pytest.approx(10)
    assert out["between"] == [["detector", "detector"], [None, "ring"]]
    assert out["clamp"] == [0.4, 7.4, 0.4]
    assert out["said"] == ["14.6 m", "21.6 m"]  # the page words the detector with these two facts


@needs_node
def test_the_address_keeps_pt_only_on_its_own_view():
    script = """
      const listeners={};globalThis.window={location:new URL('http://atlas.test/atlas/view/powers?pt=4.2'),
        addEventListener(k,f){listeners[k]=f},history:{pushState(s,_,u){window.location=new URL(u,window.location)},
        replaceState(s,_,u){window.location=new URL(u,window.location)}}};
      const state=await import('./static/atlas/js/state.js');const first=state.init().powersPt;
      state.patchQuietly({powersPt:1.234});const edited=window.location.href;
      state.navigate({entity:{type:'view',slug:'underground'}});const left=[window.location.href,state.get().powersPt];
      window.location=new URL('http://atlas.test/atlas/view/powers?pt=99');listeners.popstate();const high=state.get().powersPt;
      window.location=new URL('http://atlas.test/atlas/view/powers?pt=abc');listeners.popstate();const bad=state.get().powersPt;
      console.log(JSON.stringify({first,edited,left,high,bad}));
    """
    run = subprocess.run([NODE, "--input-type=module", "-e", script], cwd=ROOT,
                         capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr
    out = json.loads(run.stdout)
    assert out["first"] == 4.2 and out["edited"].endswith("pt=1.23")
    assert "pt=" not in out["left"][0] and out["left"][1] is None
    assert out["high"] == 7.4 and out["bad"] is None


def test_the_page_and_its_one_activity_row():
    assert "view/powers" in pages.VIEW_PAGES
    lines = [line.strip() for line in (JS / "views" / "activity-rows.js").read_text().splitlines()]
    rows = [line for line in lines if line.startswith("{ slug: 'powers'")]
    assert len(rows) == 1 and "href: '/atlas/view/powers'" in rows[0]
    assert all(f"{key}:" in rows[0] for key in ("slug", "title", "lead", "href"))
    assert "load: () => import('./powers.js')" in (JS / "views" / "registry.js").read_text()
