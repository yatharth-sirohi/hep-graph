"""The muon g-2 storage ring: data/atlas/models/muon-wiggle.json, the validator's
rule for it (hepgraph/atlas/models.py) and the Node tests of the pure model
(tests/muon_wiggle_model.test.mjs)."""
from __future__ import annotations

import copy
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import models, pages

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"


def _record(folder: str, slug: str) -> dict:
    return json.loads((DATA / folder / f"{slug}.json").read_text(encoding="utf-8"))


FILE = _record("models", "muon-wiggle")


def _errors(record: dict) -> list[str]:
    return [rule for rule, _, _, level in models._wiggle(record).problems if level == "error"]


def test_the_file_passes_and_every_published_node_is_checked_for_provenance():
    reader = models._wiggle(FILE)
    assert reader.problems == []
    assert len(reader.sourced) == json.dumps(FILE).count('"quote":')
    for _, node in reader.sourced:
        for source in node["sources"]:
            assert (DATA / "sources" / f"{source[4:]}.json").is_file(), source


@pytest.mark.parametrize("path, value, rule", [
    (("facts", "anomaly", "value"), 0.00116592061, "model-quote"),
    (("facts", "muon_mass", "unit"), "GeV/c^2", "model-dimension"),
    (("facts", "speed_of_light", "value"), 299792000, "model-quote"),
    (("facts", "momentum_magic", "unit"), "MeV/c", "model-dimension"),
    (("facts", "asymmetry", "locator"), "", "model-quote"),
    (("jparc", "radius", "value"), 330, "model-quote"),
    (("jparc", "asymmetry", "value"), 0.4, "model-quote"),
    (("facts", "frequency_run1", "value"), 229.0736, "model-quote"),
    (("design", "statistical", "value"), 2e-7, "model-quote"),
    (("subsets", 2, "offset", "value"), 6.4, "model-quote"),
    (("runs", 3, "counts", 0, "value"), 87e9, "model-quote"),
    (("runs", 1, "statistical", "value"), 4.35e-7, "model-quote"),
    (("runs", 0, "same_method"), "no", "model-type"),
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
    del record["jparc"]["momentum"]
    assert _errors(record) == ["model-type"]


def test_the_bundle_is_the_record():
    class Atlas:
        models = {"muon-wiggle": FILE}

        def get(self, _):
            return None

    assert models.build_bundles(Atlas()) == {"models/muon-wiggle.json": {**FILE, "version": ""}}


def test_the_values_are_the_ones_the_plot_of_the_atlas_holds():
    points = {p["key"]: p for p in _record("measurements", "muon-g-2-2021-g-2")["points"]}
    assert FILE["facts"]["anomaly"]["value"] * 1e11 == pytest.approx(points["amu"]["value"], abs=1e-3)
    total = next(row for row in FILE["runs"] if row["id"] == "run1")["total"]["value"]
    assert total * 1e6 == pytest.approx(points["ppm"]["value"])


def test_no_run_has_a_statistical_uncertainty_above_its_total():
    for row in FILE["runs"]:
        assert row["statistical"]["value"] < row["total"]["value"], row["id"]


def test_the_model_against_hand_worked_and_published_values():
    node = shutil.which("node")
    if node is None:
        pytest.skip("Node is not installed")
    run = subprocess.run([node, "--test", str(ROOT / "tests" / "muon_wiggle_model.test.mjs")],
                         capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stdout + run.stderr


def test_the_page_is_served_listed_and_loaded_only_when_opened():
    assert pages.VIEW_PAGES["view/muon-wiggle"][0] == "The muon g-2 storage ring: field, momentum, counts"
    registry = (JS / "views" / "registry.js").read_text(encoding="utf-8")
    assert "load: () => import('./muon-wiggle.js')" in registry
    rows = (JS / "views" / "activity-rows.js").read_text(encoding="utf-8")
    assert rows.count("href: '/atlas/view/muon-wiggle'") == 1
    # Nothing is typed into the view: the published figures come from the data file.
    view = (JS / "views" / "muon-wiggle.js").read_text(encoding="utf-8")
    for figure in ("434", "450 ppb", "229", "7.112", "3.094", "1.45 *", "8.18"):
        assert figure not in view, figure
