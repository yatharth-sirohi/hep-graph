"""Checks for "How big and how clean must a double-beta experiment be", stage 1 (model first).

The physics is tested under Node (tests/test_atlas_double_beta_reach_model.mjs); here: that run,
the data file's rule in the validator, the sources it cites, and its bundle.
"""
from __future__ import annotations

import copy
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import models
from hepgraph.atlas.load import load_atlas

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
NODE = shutil.which("node")


@pytest.fixture(scope="module")
def atlas():
    return load_atlas(DATA)


@pytest.mark.skipif(NODE is None, reason="node is not installed")
def test_the_model_under_node():
    run = subprocess.run([NODE, "--test", str(ROOT / "tests" / "test_atlas_double_beta_reach_model.mjs")],
                         capture_output=True, text=True, timeout=300)
    assert run.returncode == 0, run.stdout[-4000:] + run.stderr[-2000:]


def test_the_file_passes_its_rule_and_every_source_exists(atlas):
    reader = models._read(atlas, "double-beta-reach")
    assert reader.problems == []
    assert len(reader.sourced) > 90
    for tokens, node in reader.sourced:
        assert node["sources"] and node["quote"] and node["locator"], tokens
        for source in node["sources"]:
            record = atlas.get(source)
            assert record is not None, (tokens, source)
            assert record["retrieval"] not in ("summary", "failed"), (tokens, source)


def _first(record):
    return next(c for c in record["cases"] if c["id"] == "gerda-2020")


BREAKS = {
    "no quote": lambda r: _first(r)["periods"][0]["efficiency"].update(quote=""),
    "no locator": lambda r: r["window"]["half_width"].update(locator=""),
    "wrong unit": lambda r: _first(r)["exposure"].update(unit="kg d"),
    "wrong dimension": lambda r: r["constants"]["avogadro"].update(dimension="count"),
    "negative": lambda r: r["isotopes"][0]["phase_space"].update(value=-1),
    "matrix elements the wrong way": lambda r: r["isotopes"][0]["nme_low"].update(value=99),
    "no published figure": lambda r: _first(r).update(published=[]),
    "unknown isotope": lambda r: _first(r).update(isotope="u235"),
    "unknown start": lambda r: r.update(start="nothing"),
    "unknown measurement": lambda r: _first(r).update(measurement="gerda-1999-double-beta"),
    "not the Atlas's limit": lambda r: r["comparisons"][0]["value"].update(value=3.9e26),
    "a missing constant": lambda r: r["constants"].pop("g_a"),
    "a background without its exposure": lambda r: next(
        c for c in r["cases"] if c["id"] == "legend-200-2025")["background"][1].pop("exposure"),
    "placeholder": lambda r: _first(r).update(note="EXAMPLE"),
}


@pytest.mark.parametrize("name", sorted(BREAKS))
def test_the_rule_refuses(atlas, name):
    record = copy.deepcopy(atlas.models["double-beta-reach"])
    BREAKS[name](record)
    reader = models._reach(record, atlas.measurements)
    assert [p for p in reader.problems if p[3] == "error"], name


def test_the_bundle_is_the_file(atlas):
    bundle = models.build_bundles(atlas)["models/double-beta-reach.json"]
    record = json.loads((DATA / "models" / "double-beta-reach.json").read_text(encoding="utf-8"))
    assert bundle == {**record, "version": ""}
    assert "double-beta-reach" not in models.build_bundles(atlas)["models/index.json"]["models"]
