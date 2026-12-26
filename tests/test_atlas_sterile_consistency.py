"""Stage 1 of "one sterile neutrino, three kinds of experiment" (STE, amendment A62): the data
file data/atlas/models/sterile-consistency.json, its validation and bundle, and the Node tests of
static/atlas/js/views/sterile-consistency-model.js (tests/sterile_consistency_model.test.mjs)."""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import models, pages
from hepgraph.atlas.load import load_atlas

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
FILE = json.loads((DATA / "models" / "sterile-consistency.json").read_text(encoding="utf-8"))
NODE = shutil.which("node")


@pytest.fixture(scope="module")
def atlas():
    return load_atlas(DATA)


def test_the_node_tests_of_the_model_pass() -> None:
    node = shutil.which("node")
    if node is None:
        pytest.skip("Node is not installed")
    run = subprocess.run([node, "--no-warnings", "--test", str(ROOT / "tests" / "sterile_consistency_model.test.mjs")],
                         capture_output=True, text=True, timeout=300)
    assert run.returncode == 0, run.stdout + run.stderr


def test_no_findings_and_every_cited_source_exists(atlas) -> None:
    ids = {json.loads(p.read_text(encoding="utf-8"))["id"] for p in (DATA / "sources").glob("*.json")}
    reader = models._sterile(FILE, atlas)
    assert not reader.problems        # no warning either: every drawn muon line has its variable
    assert len(reader.sourced) > 30
    for tokens, node in reader.sourced:
        assert node["sources"] and set(node["sources"]) <= ids, tokens


def _variable(data, point):
    return next(v for v in data["muon_variables"] if v["point"] == point)


@pytest.mark.parametrize("rule, edit", [
    ("model-quote", lambda d: d["best_fits"]["appearance"]["sin22_mue"].update(value=0.0631)),
    ("model-quote", lambda d: d["best_fits"]["appearance"]["dm2"].update(value=0.55)),     # a cut-off number
    ("model-quote", lambda d: d["tension"]["sigma"].pop("quote")),
    ("model-quote", lambda d: d["pg_rows"][2].update(value=4.7e-7)),
    ("model-quote", lambda d: d["combined"]["statements"][1].update(value=12)),
    ("model-quote", lambda d: d["formulae"]["appearance"].pop("locator")),
    ("model-quote", lambda d: _variable(d, "km3net-2025-sterile#muon").update(variable="sin2_24")),
    ("model-dimension", lambda d: d["best_fits"]["global"]["dm2"].update(unit="eV")),
    ("model-type", lambda d: d["combined"]["statements"][0].update(region="nowhere")),
    ("model-type", lambda d: d["compare_points"].append("nowhere")),
    ("model-type", lambda d: d["muon_variables"][0].update(point="katrin-2025-sterile#electron")),
    ("model-type", lambda d: d["muon_variables"][0].update(variable="theta")),
    ("model-type", lambda d: d["muon_variables"].pop(0)),                                   # a warning
    ("model-type", lambda d: d.pop("tension")),
])
def test_the_validator_refuses_a_broken_file(atlas, rule, edit) -> None:
    broken = json.loads(json.dumps(FILE))
    edit(broken)
    assert rule in [found for found, *_ in models._sterile(broken, atlas).problems]


def test_the_bundle_is_the_file_and_no_detector_model() -> None:
    from hepgraph.atlas.build import build

    built = build(DATA, ROOT / "static" / "atlas" / "generated", check=True).files
    bundle = json.loads(built["models/sterile-consistency.json"])
    assert {k: v for k, v in bundle.items() if k != "version"} == FILE
    assert "sterile-consistency" not in json.loads(built["models/index.json"])["models"]
    loader = (ROOT / "static" / "atlas" / "js" / "loader.js").read_text(encoding="utf-8")
    refused = loader.split("export async function getModel(slug)")[1].split(".includes(slug)")[0]
    assert "'sterile-consistency'" in refused


# ------------------------------------------------------------------ the page's hooks (stage 2)
def test_the_page_has_an_address_a_title_and_one_row_among_the_things_to_do() -> None:
    assert pages.VIEW_PAGES["view/sterile-consistency"][0] == "One sterile neutrino, three kinds of experiment"
    rows = (ROOT / "static" / "atlas" / "js" / "views" / "activity-rows.js").read_text(encoding="utf-8")
    assert rows.count("href: '/atlas/view/sterile-consistency'") == 1


STATE_SCRIPT = """
const at = (path) => { window.location = new URL('http://atlas.test' + path); };
globalThis.window = { location: null, addEventListener: () => {},
  history: { pushState: (s, t, url) => at(url), replaceState: (s, t, url) => at(url) } };
at('/atlas/view/sterile-consistency?st1=0.04&st2=0.15775000000000001&st3=6.03&st4=minos-plus');
const state = await import(process.argv[1]);
state.init();
const opened = state.get().sterile;
state.patchQuietly({ sterile: { dm2: 1.2, without: '' } });
const written = window.location.search;
const linked = state.patchFromLink('/atlas/view/sterile-consistency?st4=nova').sterile;
const bad = state.patchFromLink('/atlas/view/sterile-consistency?st1=x&st4=%3Cb').sterile;
state.navigate({ entity: { type: 'view', slug: 'design' } });
console.log(JSON.stringify({ opened, written, linked, bad, left: [window.location.search, state.get().sterile] }));
"""


def test_the_address_keeps_the_point() -> None:
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", STATE_SCRIPT,
                          (ROOT / "static" / "atlas" / "js" / "state.js").as_uri()],
                         capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr
    got = json.loads(run.stdout)
    assert got["opened"] == {"ue4": 0.04, "um4": 0.15775000000000001, "dm2": 6.03, "without": "minos-plus"}
    assert got["written"] == "?st3=1.2"
    assert got["linked"] == {"without": "nova"}
    assert got["bad"] is None
    assert got["left"] == ["", None]
