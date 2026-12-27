"""Stage 1 of "count the neutrino families" (ZPK, amendment A53): the data file
data/atlas/models/z-peak.json, its validation and bundle, and the Node tests of
static/atlas/js/views/z-peak-model.js (tests/z_peak_model.test.mjs)."""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import models

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
FILE = json.loads((DATA / "models" / "z-peak.json").read_text(encoding="utf-8"))


def test_the_node_tests_of_the_model_pass() -> None:
    node = shutil.which("node")
    if node is None:
        pytest.skip("Node is not installed")
    run = subprocess.run([node, "--no-warnings", "--test", str(ROOT / "tests" / "z_peak_model.test.mjs")],
                         capture_output=True, text=True, timeout=300)
    assert run.returncode == 0, run.stdout + run.stderr


def test_every_cited_source_exists() -> None:
    ids = {json.loads(p.read_text(encoding="utf-8"))["id"] for p in (DATA / "sources").glob("*.json")}
    reader = models._z_peak(FILE)
    assert not reader.problems
    assert len(reader.sourced) > 50
    for tokens, node in reader.sourced:
        assert node["sources"] and set(node["sources"]) <= ids, tokens


def _rules(edit) -> list[str]:
    broken = json.loads(json.dumps(FILE))
    edit(broken)
    return [rule for rule, *_ in models._z_peak(broken).problems]


@pytest.mark.parametrize("rule, edit", [
    ("model-quote", lambda d: d["cases"][0]["peak"].update(value=41.45)),           # not what is printed
    ("model-quote", lambda d: d["cases"][0]["peak"].update(value=41.5)),            # a cut-off number
    ("model-quote", lambda d: d["cases"][0]["peak"].update(error=0.038)),
    ("model-quote", lambda d: d["cases"][0]["correlations"]["rows"][2].__setitem__(1, -0.29)),
    ("model-quote", lambda d: d["facts"]["lepton_width"].pop("quote")),
    ("model-quote", lambda d: d["facts"]["tau_correction"].update(value=-0.0023)),
    ("model-quote", lambda d: d["points"]["rows"][3].update(sigma=30.9)),
    ("model-quote", lambda d: d["formulae"]["radiator"].pop("locator")),
    ("model-dimension", lambda d: d["cases"][1]["width"].update(unit="nb")),
    ("model-dimension", lambda d: d["facts"]["hbar_c_squared"].update(unit="GeV^2")),
    ("model-type", lambda d: d["cases"][0]["correlations"]["rows"][2].__setitem__(1, -1.2)),
    ("model-type", lambda d: d["cases"][0]["correlations"].update(order=["mass", "peak", "width", "ratio"])),
    ("model-type", lambda d: d["cases"][2]["ratio"].pop("error")),
    ("model-type", lambda d: d.update(default_case="nothing")),
    ("model-type", lambda d: d["facts"].pop("hadron_width")),
])
def test_the_validator_refuses_a_broken_file(rule, edit) -> None:
    assert rule in _rules(edit)


def test_the_bundle_is_the_file_and_no_detector_model() -> None:
    from hepgraph.atlas.build import build

    built = build(DATA, ROOT / "static" / "atlas" / "generated", check=True).files
    bundle = json.loads(built["models/z-peak.json"])
    assert {k: v for k, v in bundle.items() if k != "version"} == FILE
    assert "z-peak" not in json.loads(built["models/index.json"])["models"]
