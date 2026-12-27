"""Stage 1 of "three muon searches, one new physics" (A60): the data file, its rule in the
validator, and the Node tests of static/atlas/js/views/flavour-reach-model.js."""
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
NODE = shutil.which("node")
FILE = json.loads((DATA / "models" / "flavour-reach.json").read_text(encoding="utf-8"))


def errors(record: dict) -> list[str]:
    return [f"{'/'.join(map(str, tokens))}: {message}"
            for _, tokens, message, level in models._flavour(record).problems if level == "error"]


def test_the_model_in_node() -> None:
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run([NODE, "--test", str(ROOT / "tests" / "flavour_reach_model.test.mjs")],
                         capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stdout[-4000:] + run.stderr[-2000:]


def test_the_data_file_passes_and_every_source_exists() -> None:
    assert errors(FILE) == []
    reader = models._flavour(FILE)
    for tokens, node in reader.sourced:
        assert node["sources"], tokens
        for source in node["sources"]:
            assert (DATA / "sources" / f"{source.removeprefix('src:')}.json").exists(), source
    rows = len(FILE["limits"]) + len(FILE["aims"]) + len(FILE["published"])
    assert len(reader.sourced) == len(FILE["facts"]) + 4 * len(FILE["nuclei"]) + rows + len(FILE["statements"])


@pytest.mark.parametrize("broken", [
    lambda r: r["facts"].pop("alpha"),
    lambda r: r["facts"]["muon_mass"].pop("quote"),
    lambda r: r["facts"]["fermi_constant"].update(unit="GeV"),
    lambda r: r["nuclei"][0]["d"].pop("locator"),
    lambda r: r["nuclei"][0].pop("capture"),
    lambda r: r["limits"][2].update(nucleus="pb"),
    lambda r: r["limits"][0].update(kind="ses"),
    lambda r: r["aims"][0].update(channel="tau"),
    lambda r: r["aims"][0]["br"].update(value=2.0),
    lambda r: r["published"][0].update(kappa_end="middle"),
    lambda r: r["published"][0]["scale"].pop("quote"),
    lambda r: r["published"][2]["unexplained"].pop("model_tev"),
    lambda r: r["published"][2]["unexplained"].update(text="They differ."),
    lambda r: r["statements"].pop("kappa_not_same"),
])
def test_the_validator_refuses(broken) -> None:
    record = copy.deepcopy(FILE)
    broken(record)
    assert errors(record)


def test_the_bundle_is_the_record() -> None:
    class Atlas:
        models = {"flavour-reach": FILE}

        def get(self, _):
            return None

    built = models.build_bundles(Atlas())
    assert built == {"models/flavour-reach.json": {**FILE, "version": ""}}
