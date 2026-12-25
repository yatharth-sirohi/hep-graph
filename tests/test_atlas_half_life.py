"""From a half-life limit to a neutrino mass, stage 1: data/atlas/models/half-life-to-mass.json,
the validator's rule for it (hepgraph/atlas/models.py) and the Node tests of the pure model
(tests/half_life_to_mass_model.test.mjs)."""
from __future__ import annotations

import copy
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import models

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"


def _record(folder: str, slug: str) -> dict:
    return json.loads((DATA / folder / f"{slug}.json").read_text(encoding="utf-8"))


FILE = _record("models", "half-life-to-mass")
MEASUREMENTS = {path.stem: json.loads(path.read_text(encoding="utf-8"))
                for path in (DATA / "measurements").glob("*.json")}


def _errors(record: dict) -> list[str]:
    reader = models._half_life(record, MEASUREMENTS)
    return [rule for rule, _, _, level in reader.problems if level == "error"]


def test_the_file_passes_and_every_published_node_is_checked_for_provenance():
    reader = models._half_life(FILE, MEASUREMENTS)
    assert reader.problems == []
    checked = {node["quote"] for _, node in reader.sourced}

    def quotes(node):
        if isinstance(node, dict):
            yield from ([node["quote"]] if "quote" in node else [])
            for value in node.values():
                yield from quotes(value)
        elif isinstance(node, list):
            for value in node:
                yield from quotes(value)

    assert set(quotes(FILE)) <= checked
    for _, node in reader.sourced:
        for source in node["sources"]:
            assert (DATA / "sources" / f"{source[4:]}.json").is_file(), source


@pytest.mark.parametrize("path, value, rule", [
    (("isotopes", 0, "matrix_elements", 0, "values", 0), 2.98, "model-quote"),
    (("isotopes", 0, "phase_space", "value"), 2.5, "model-quote"),
    (("isotopes", 0, "phase_space", "unit"), "yr^-1", "model-dimension"),
    (("isotopes", 0, "matrix_elements", 0, "method"), "ab-initio", "model-type"),
    (("isotopes", 0, "limit", "value"), 1.9e26, "model-copy"),
    (("other_probes", "beta_decay", "value"), 0.8, "model-copy"),
    (("axial_coupling", "value"), 1.25, "model-quote"),
    (("oscillation", "IO", "dm3l", "value"), 2.484, "model-dimension"),
    (("oscillation", "NO", "s12", "high"), 0.3, "model-dimension"),
    (("oscillation", "NO", "s12", "high"), 0.355, "model-quote"),
    (("electron_mass", "unit"), "keV", "model-dimension"),
    (("comparisons", "gerda", "locator"), "", "model-quote"),
    (("comparisons", "kamland_zen", "low"), 29, "model-quote"),
    (("comparisons", "kamland_zen", "half_life"), 3.7e26, "model-copy"),
    (("comparisons", "kamland_zen_rows", "rows", 0, "masses", 0), 59.5, "model-quote"),
    (("comparisons", "legend_200_plan", "high"), 77, "model-quote"),
    (("comparisons", "legend_200_plan", "matrix_low"), 2.67, "model-quote"),
    (("comparisons", "inverted_floor", "uncertainty"), 1.4, "model-quote"),
])
def test_a_wrong_number_is_refused(path, value, rule):
    record = copy.deepcopy(FILE)
    node = record
    for step in path[:-1]:
        node = node[step]
    assert node[path[-1]] != value
    node[path[-1]] = value
    assert rule in _errors(record)


def test_a_missing_part_is_refused():
    record = copy.deepcopy(FILE)
    del record["comparisons"]["inverted_floor"]
    assert _errors(record) == ["model-type"]


def test_the_bundle_is_the_record():
    class Atlas:
        models = {"half-life-to-mass": FILE}
        measurements = MEASUREMENTS

        def get(self, _):
            return None

    assert models.build_bundles(Atlas()) == {"models/half-life-to-mass.json": {**FILE, "version": ""}}


def test_normal_ordering_parameters_agree_with_the_plotted_global_fit():
    points = {p["key"]: p for p in MEASUREMENTS["nufit-2024-mixing"]["points"]}
    mine = FILE["oscillation"]["NO"]
    for key, theirs in (("s12", "theta12"), ("dm21", "dm2-21"), ("dm3l", "dm2-32")):
        assert mine[key]["value"] == points[theirs]["value"]


def test_the_model_against_hand_worked_and_published_values():
    node = shutil.which("node")
    if node is None:
        pytest.skip("Node is not installed")
    run = subprocess.run([node, "--test", str(ROOT / "tests" / "half_life_to_mass_model.test.mjs")],
                         capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stdout + run.stderr


def test_the_model_page_does_not_take_it_for_a_detector():
    loader = (ROOT / "static" / "atlas" / "js" / "loader.js").read_text(encoding="utf-8")
    refused = loader.split("export async function getModel(slug)")[1].split(".includes(slug)")[0]
    assert "'half-life-to-mass'" in refused
