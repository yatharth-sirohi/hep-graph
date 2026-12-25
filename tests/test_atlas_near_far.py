"""`data/atlas/models/near-far.json` (A57): the validator's rule for it, its bundle, and the Node
tests of views/near-far-model.js (tests/atlas_near_far.test.mjs)."""

from __future__ import annotations

import copy
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "atlas"
NODE = shutil.which("node")


@pytest.fixture(scope="module")
def atlas():
    return load.load_atlas(DATA)


@pytest.fixture()
def record(atlas):
    return copy.deepcopy(atlas.models["near-far"])


def rules(record):
    return {rule for rule, _, _, level in models._near_far(record).problems if level == "error"}


def test_the_file_is_clean_and_every_value_is_sourced(atlas, record):
    reader = models._read(atlas, "near-far")
    assert reader.problems == []
    # 29 facts, the fission fractions, 10 rows of Table II, 3 of distances, 24 coefficients
    assert len(reader.sourced) == len(models.NEAR_FAR_FACTS) + 1 + 10 + 3 + 24
    for tokens, node in reader.sourced:
        assert node["quote"] and node["locator"], tokens
        assert all(atlas.get(source) for source in node["sources"]), tokens


def test_the_bundle_is_the_record(atlas):
    bundles = models.build_bundles(atlas)
    assert bundles["models/near-far.json"] == {**atlas.models["near-far"], "version": ""}
    assert "near-far" not in bundles["models/index.json"]["models"]


def set_in(path, value):
    def mutate(record):
        node = record
        for step in path[:-1]:
            node = node[step]
        node[path[-1]] = value
    return mutate


@pytest.mark.parametrize("rule, mutate", [
    ("model-quote", set_in(("table", "candidates", "values", 3), 3529)),
    ("model-quote", set_in(("table", "li_he", "errors", 0), 1.7)),
    ("model-quote", set_in(("distances", "EH2", "values", 0), 1346)),
    ("model-quote", set_in(("spectrum", "u235", 3, "value"), -0.369 * 10)),
    ("model-quote", set_in(("facts", "published_sin2", "value"), 0.093)),
    ("model-quote", set_in(("facts", "published_sin2", "syst"), 0.006)),
    ("model-quote", set_in(("facts", "dm2_31", "value"), 0.00242)),
    ("model-quote", set_in(("facts", "electron_mass", "value"), 0.511)),
    ("model-quote", set_in(("facts", "flux_correlated", "quote"), "")),
    ("model-dimension", set_in(("facts", "flux_correlated", "unit"), "")),
    ("model-dimension", set_in(("table", "am_c", "values"), [0.2, 0.2])),
    ("model-dimension", set_in(("table", "am_c", "unit"), "")),
    ("model-type", set_in(("detectors", 2, "hall"), "EH1")),
    ("model-type", lambda record: record["facts"].pop("phase_constant")),
    ("model-type", lambda record: record["table"].pop("alpha_n")),
])
def test_a_broken_file_is_refused(record, rule, mutate):
    mutate(record)
    assert rule in rules(record)


@pytest.mark.skipif(NODE is None, reason="node is not installed")
def test_the_model_in_node():
    got = subprocess.run([NODE, "--test", str(ROOT / "tests" / "atlas_near_far.test.mjs")],
                         capture_output=True, text=True, cwd=ROOT, timeout=120)
    assert got.returncode == 0, got.stdout + got.stderr
