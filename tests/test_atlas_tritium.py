"""Weigh the neutrino at the tritium endpoint (A58), stage 1: the sourced file, the validator's
rule, the bundle and, through `node --test`, the model (tests/tritium_model.test.mjs)."""

from __future__ import annotations

import copy
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import models

ROOT = Path(__file__).resolve().parents[1]
FILE = json.loads((ROOT / "data" / "atlas" / "models" / "tritium-endpoint.json").read_text(encoding="utf-8"))
NODE = shutil.which("node")


def _rules(record: dict) -> list[str]:
    return [rule for rule, *_ in models._tritium(record).problems]


def test_the_file_has_no_findings_and_every_value_is_sourced() -> None:
    reader = models._tritium(FILE)
    assert not reader.problems
    assert len(reader.sourced) == len(FILE["facts"]) + len(FILE["fc_table"])
    for _, node in reader.sourced:
        for source in node["sources"]:
            assert (ROOT / "data" / "atlas" / "sources" / f"{source[4:]}.json").is_file(), source


def test_the_rule_finds_what_is_broken() -> None:
    def broken(change) -> list[str]:
        record = copy.deepcopy(FILE)
        change(record)
        return _rules(record)

    assert broken(lambda r: r["facts"].pop("limit_lt")) == ["model-type"]
    assert broken(lambda r: r.update(fc_table=[])) == ["model-type"]
    assert "model-quote" in broken(lambda r: r["facts"]["limit_fc"].update(quote=""))
    assert "model-quote" in broken(lambda r: r["fc_table"][0]["upper"].pop("locator"))
    assert "model-type" in broken(lambda r: r["fc_table"][0].pop("x"))
    assert "model-dimension" in broken(lambda r: r["facts"]["endpoint"].update(unit="keV"))
    assert "model-dimension" in broken(lambda r: r["facts"]["error_up"].update(value=-0.13))
    assert not broken(lambda r: r["facts"]["mass_squared_best"].update(value=-0.5))


def test_the_build_copies_the_file_and_keeps_it_out_of_the_detector_index(tmp_path: Path) -> None:
    from hepgraph.atlas import load

    atlas = load.load_atlas()
    assert not [p for p in models._read(atlas, "tritium-endpoint").problems]
    built = models.build_bundles(atlas)
    assert built["models/tritium-endpoint.json"]["facts"] == FILE["facts"]
    assert "tritium-endpoint" not in built["models/index.json"]["models"]


@pytest.mark.skipif(NODE is None, reason="node is not installed")
def test_the_model_under_node() -> None:
    done = subprocess.run([NODE, "--test", str(ROOT / "tests" / "tritium_model.test.mjs")],
                          capture_output=True, text=True, timeout=300)
    assert done.returncode == 0, done.stdout[-4000:] + done.stderr[-2000:]
