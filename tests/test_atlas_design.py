"""Design a detector (BUILD_PLAN correction 14).

The rules of static/atlas/js/views/design-model.js are run in Node on every order of every
choice of the five layers, and held against the same physics written again here from the
first principles the page states.  The page itself is checked in
tests/browser_atlas_design.cjs.
"""

from __future__ import annotations

import itertools
import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models, pages

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed")

LAYERS = ["tracker", "coil", "ecal", "hcal", "muon"]
KINDS = ["electron", "photon", "muon", "pion", "neutron", "neutrino"]
# Every choice of layers in every order: 1 + 5 + 20 + 60 + 120 + 120.
DESIGNS = [list(p) for n in range(6) for p in itertools.permutations(LAYERS, n)]


def _node(body: str, data=None) -> object:
    script = (
        "import fs from 'node:fs';\n"
        f"const D = await import({json.dumps((JS / 'views' / 'design-model.js').as_uri())});\n"
        "const input = JSON.parse(fs.readFileSync(0, 'utf8'));\n" + body
    )
    result = subprocess.run([NODE, "--no-warnings", "--experimental-detect-module", "--input-type=module", "-e", script],
                            input=json.dumps(data), capture_output=True, text=True, timeout=120)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


@pytest.fixture(scope="module")
def judged():
    if NODE is None:
        pytest.skip("node is not installed")
    rows = _node("""
console.log(JSON.stringify(input.map((design) => ({
  verdicts: D.judge(design),
  goals: Object.fromEntries(D.GOALS.map((g) => [g.id, D.meets(design, g.id)])),
  ways: D.KINDS.map((kind) => D.way(design, kind)),
  rings: D.rings(design),
}))));
""", DESIGNS)
    return {tuple(design): row for design, row in zip(DESIGNS, rows)}


@pytest.fixture(scope="module")
def bundles():
    return models.build_bundles(load.load_atlas(DATA))


# ------------------------------------------------------------- the physics, said again

def _records(design):
    """What each kind leaves: a set of the layers that record it."""
    out = {}
    for kind in KINDS:
        charged = kind in ("electron", "muon", "pion")
        stoppers = {"electron": {"ecal", "hcal"}, "photon": {"ecal", "hcal"},
                    "pion": {"hcal"}, "neutron": {"hcal"}}.get(kind, set())
        left = set()
        for part in design:
            if charged and part in ("tracker", "muon"):
                left.add(part)
            if part in stoppers:
                left.add(part)
                break
        out[kind] = left
    return out


def _bends_muon(design):
    return "tracker" in design and "coil" in design and design.index("tracker") < design.index("coil")


def _expected(design):
    records = _records(design)
    status = {}
    for kind, left in records.items():
        if left:
            twins = [k for k in KINDS if k != kind and records[k] == left]
            status[kind] = ("confused" if twins else "named", twins)
        else:
            noticed = kind == "neutrino" and "hcal" in design and _bends_muon(design)
            status[kind] = ("missing" if noticed else "unseen", [])
    return status


def test_there_are_all_the_orders():
    assert len(DESIGNS) == 326


@needs_node
def test_every_order_gives_the_outcome_the_rules_imply(judged):
    for design, row in judged.items():
        expected = _expected(list(design))
        for kind in KINDS:
            verdict = row["verdicts"][kind]
            assert (verdict["status"], verdict["with"]) == expected[kind], (design, kind)
            assert verdict["sentence"].endswith(".") and verdict["sentence"].count(". ") == 0, verdict["sentence"]


@needs_node
def test_each_goal_is_met_exactly_when_the_rules_say(judged):
    met = {"muon": 0, "electron": 0, "neutrino": 0}
    for design, row in judged.items():
        records = _records(list(design))
        expected = {
            "muon": bool(records["muon"]) and records["muon"] != records["pion"],
            "electron": bool(records["electron"]) and bool(records["photon"]) and records["electron"] != records["photon"],
            "neutrino": _expected(list(design))["neutrino"][0] == "missing",
        }
        for goal, want in expected.items():
            assert row["goals"][goal]["met"] is want, (design, goal)
            assert row["goals"][goal]["why"].endswith("."), (design, goal)
            met[goal] += want
    assert all(0 < n < len(DESIGNS) for n in met.values()), met


@needs_node
def test_the_reason_a_neutrino_is_not_noticed_names_only_what_escapes_unmeasured(judged):
    plural = {"electron": "Electrons", "photon": "Photons", "pion": "Charged hadrons", "neutron": "Neutral hadrons"}
    for design, row in judged.items():
        calorimeters = {"ecal", "hcal"} & set(design)
        lost = [k for k in ("electron", "photon", "pion", "neutron")
                if not (calorimeters if k in ("electron", "photon") else "hcal" in design)
                and not (k in ("electron", "pion") and _bends_muon(list(design)))]
        why = row["goals"]["neutrino"]["why"]
        for kind, name in plural.items():
            assert (name.lower() in why.lower()) is (kind in lost), (design, why)


@needs_node
def test_the_cases_a_reader_meets_first(judged):
    def status(*design):
        return {k: v["status"] for k, v in judged[design]["verdicts"].items()}

    # No tracker: an electron and a photon cannot be told apart.
    assert status("ecal", "hcal", "muon")["electron"] == "confused"
    assert judged[("ecal", "hcal", "muon")]["verdicts"]["electron"]["with"] == ["photon"]
    assert status("tracker", "ecal", "hcal")["electron"] == "named"
    # No hadron calorimeter before the muon chambers: a muon and a hadron look alike.
    assert judged[("tracker", "ecal", "muon")]["verdicts"]["muon"]["with"] == ["pion"]
    assert status("tracker", "ecal", "hcal", "muon")["muon"] == "named"
    # A calorimeter inside the tracker stops the electron before it can leave a track.
    assert status("ecal", "tracker")["electron"] == "confused"
    # A neutrino is only ever noticed, and only with a hadron calorimeter and a measured muon.
    assert status("tracker", "coil", "ecal", "hcal", "muon")["neutrino"] == "missing"
    assert status("tracker", "ecal", "hcal", "muon")["neutrino"] == "unseen"
    assert status("coil", "tracker", "ecal", "hcal", "muon")["neutrino"] == "unseen"
    assert status("tracker", "coil", "ecal", "muon")["neutrino"] == "unseen"
    assert set(status().values()) == {"unseen"}


@needs_node
def test_the_drawn_paths_end_where_the_words_say(judged):
    stopped = {"electron": ("ecal", "hcal"), "photon": ("ecal", "hcal"), "pion": ("hcal",), "neutron": ("hcal",)}
    for design, row in judged.items():
        rings = {r["id"]: (r["r0"], r["r1"]) for r in row["rings"]}
        outer = max([3.0] + [r1 for _r0, r1 in rings.values()])
        for way in row["ways"]:
            kind = way["kind"]
            end = (way["points"][-1][0] ** 2 + way["points"][-1][1] ** 2) ** 0.5
            stop = next((p for p in design if p in stopped.get(kind, ())), None)
            if stop:
                r0, r1 = rings[stop]
                assert r0 < end < r1 and way["shower"], (design, kind)
            else:
                assert end > outer and not way["shower"], (design, kind)
            assert way["dashed"] is (kind in ("photon", "neutron", "neutrino"))
            # A square for chambers it reaches, and for no others.
            reached = "muon" in _records(list(design))[kind]
            assert len(way["marks"]) == int(reached), (design, kind)
            for x, y in way["marks"]:
                assert rings["muon"][0] <= (x * x + y * y) ** 0.5 <= rings["muon"][1] + 0.1, (design, kind)


@needs_node
def test_a_track_called_curved_is_drawn_curved(judged):
    def turn(points):
        first, last = [math.atan2(b[1] - a[1], b[0] - a[0]) for a, b in (points[:2], points[-2:])]
        return abs(math.remainder(last - first, 2 * math.pi))

    for design, row in judged.items():
        for way in row["ways"]:
            if row["verdicts"][way["kind"]]["record"]["bends"] and way["kind"] == "muon":
                assert turn(way["points"]) > math.radians(15), design
            if way["dashed"] or "coil" not in design:
                assert turn(way["points"]) < 1e-6, (design, way["kind"])


@needs_node
def test_the_two_real_designs_are_the_models_orders(bundles):
    real = _node("""
const out = {};
for (const [slug, bundle] of Object.entries(input)) {
  const order = D.orderFrom(bundle);
  out[slug] = { order, verdicts: D.judge(order), leftOut: D.leftOut(bundle) };
}
out.compare = D.compareReal(out.cms.order, out.atlas.order);
console.log(JSON.stringify(out));
""", {slug: bundles[f"models/{slug}.json"] for slug in ("cms", "atlas")})
    # From the authored models' own radii: CMS's coil is outside its calorimeters, ATLAS's inside.
    for slug, coil, ecal, hcal in (("cms", "solenoid", "ecal-barrel", "hcal-barrel"),
                                   ("atlas", "solenoid", "lar-barrel", "tile-barrel")):
        inner = {l["id"]: l["geom"]["r0"] for l in bundles[f"models/{slug}.json"]["layers"] if "r0" in l["geom"]}
        order = real[slug]["order"]
        assert sorted(order) == sorted(LAYERS)
        assert (order.index("coil") > order.index("hcal")) is (inner[coil] > inner[hcal])
        assert (order.index("coil") < order.index("ecal")) is (inner[coil] < inner[ecal])
    assert real["cms"]["order"] == ["tracker", "ecal", "hcal", "coil", "muon"]
    assert real["atlas"]["order"] == ["tracker", "coil", "ecal", "hcal", "muon"]
    assert real["compare"] == ("Both put the tracker inside and the muon chambers outside. CMS’s coil sits outside its "
                               "calorimeters; ATLAS’s central solenoid sits inside its calorimeters.")
    assert real["cms"]["leftOut"] == ["a smaller outer part of the hadron calorimeter, outside the coil"]
    assert real["atlas"]["leftOut"] == ["the large toroid magnets among the muon chambers"]
    for slug in ("cms", "atlas"):
        statuses = [real[slug]["verdicts"][k]["status"] for k in KINDS]
        assert statuses == ["named"] * 5 + ["missing"], slug


@needs_node
def test_the_words_do_not_claim_more_than_the_physics(judged):
    # Told from none of several: "or", never "and".
    alone = judged[("tracker",)]["verdicts"]["muon"]["sentence"]
    assert "cannot be told from an electron or a charged hadron" in alone
    # Real muon chambers in a field measure momentum too; only this page's do not.
    assert "(here that takes a tracker inside the magnet coil)" in judged[("tracker", "hcal")]["goals"]["neutrino"]["why"]
    page = (JS / "views" / "design.js").read_text(encoding="utf-8")
    # An electron-positron collider can check the momentum along the beam as well.
    assert "At a proton collider such as the LHC, only the momentum across the beam can be checked." in page
    assert "so the muon chambers measure momentum too" in page


@needs_node
def test_addresses_keep_the_design_and_drop_it_elsewhere():
    out = _node(f"""
const listeners = {{}};
const at = (path) => {{ window.location = new URL('http://atlas.test' + path); }};
globalThis.window = {{ location: new URL('http://atlas.test/atlas/view/design?dl=coil.tracker&dp=muon&dg=neutrino'),
  addEventListener: (n, f) => {{ listeners[n] = f; }},
  history: {{ pushState: (s, t, url) => at(url), replaceState: (s, t, url) => at(url) }} }};
const state = await import({json.dumps((JS / 'state.js').as_uri())});
state.init();
const opened = state.get().designView;
state.patchQuietly({{ designView: {{ layers: 'none', particle: null, goal: null }} }});
const written = window.location.search;
const linked = state.patchFromLink('/atlas/view/design?dl=ecal').designView;
state.navigate({{ entity: {{ type: 'view', slug: 'fire' }} }});
console.log(JSON.stringify({{ opened, written, linked, away: window.location.search, kept: state.get().designView }}));
""")
    assert out["opened"] == {"layers": "coil.tracker", "particle": "muon", "goal": "neutrino"}
    assert out["written"] == "?dl=none"
    assert out["linked"] == {"layers": "ecal", "particle": None, "goal": None}
    assert out["away"] == "" and out["kept"] is None


def test_the_page_is_served_and_listed():
    assert pages.VIEW_PAGES["view/design"][0] == "Design a detector"
    registry = (JS / "views" / "registry.js").read_text(encoding="utf-8")
    assert "load: () => import('./design.js')" in registry
    rows = [line for line in (JS / "views" / "activity-rows.js").read_text(encoding="utf-8").splitlines()
            if "slug: 'design'" in line]
    assert len(rows) == 1 and "href: '/atlas/view/design'" in rows[0]
    # The rules of "what stops where" and the paths are particle-model.js's, not a second copy.
    model = (JS / "views" / "design-model.js").read_text(encoding="utf-8")
    assert "from '../model3d/particle-model.js'" in model and "trace(det," in model
