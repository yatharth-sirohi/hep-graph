"""Stage 1 of "the missing solar neutrinos, from three reactions" (SOL, amendment A67): the data
file data/atlas/models/solar-neutrinos-three.json, its validation and bundle, and the Node tests of
static/atlas/js/views/solar-neutrinos-three-model.js (tests/solar_neutrinos_three_model.test.mjs)."""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import models

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
FILE = json.loads((DATA / "models" / "solar-neutrinos-three.json").read_text(encoding="utf-8"))


def test_the_node_tests_of_the_model_pass() -> None:
    node = shutil.which("node")
    if node is None:
        pytest.skip("Node is not installed")
    run = subprocess.run([node, "--no-warnings", "--test", str(ROOT / "tests" / "solar_neutrinos_three_model.test.mjs")],
                         capture_output=True, text=True, timeout=300)
    assert run.returncode == 0, run.stdout + run.stderr


def test_every_cited_source_exists() -> None:
    ids = {json.loads(p.read_text(encoding="utf-8"))["id"] for p in (DATA / "sources").glob("*.json")}
    reader = models._solar(FILE)
    assert not reader.problems
    assert len(reader.sourced) == len(models.SOLAR_FACTS) + len(models.SOLAR_FORMULAE)
    for tokens, node in reader.sourced:
        assert node["sources"] and set(node["sources"]) <= ids, tokens


def test_the_published_fluxes_are_the_atlas_records_own() -> None:
    record = json.loads((DATA / "results" / "sno-nc-evidence-2002.json").read_text(encoding="utf-8"))
    words = record["summary"]["technical"]
    for key, printed in (("electron_flux", "1.76"), ("other_flux", "3.41"), ("nc", "5.09")):
        assert f"{FILE['facts'][key]['value']:.2f}" == printed
        assert printed in words
    assert f"{FILE['facts']['significance']['value']} standard deviations" in words


def _rules(edit) -> list[str]:
    broken = json.loads(json.dumps(FILE))
    edit(broken)
    return [rule for rule, *_ in models._solar(broken).problems]


@pytest.mark.parametrize("rule, edit", [
    ("model-quote", lambda d: d["facts"]["cc"].update(value=1.67)),               # not what is printed
    ("model-quote", lambda d: d["facts"]["es"].update(stat=[0.24, 0.32])),
    ("model-quote", lambda d: d["facts"]["ssm_flux"].update(value=5.0)),          # inside "5.05"
    ("model-quote", lambda d: d["facts"]["es_ratio"].pop("quote")),
    ("model-quote", lambda d: d["formulae"]["reactions"].pop("locator")),
    ("model-dimension", lambda d: d["facts"]["nc"].update(unit="cm^-2 s^-1")),
    ("model-dimension", lambda d: d["facts"]["nc"].update(syst=[0.46, -0.43])),
    ("model-type", lambda d: d["facts"]["nc"].pop("syst")),
    ("model-type", lambda d: d["facts"].pop("es_ratio")),
    ("model-type", lambda d: d.update(flux_unit="cm^-2 s^-1")),
])
def test_the_validator_refuses_a_broken_file(rule, edit) -> None:
    assert rule in _rules(edit)


def test_the_bundle_is_the_file_and_no_detector_model() -> None:
    from hepgraph.atlas.build import build

    built = build(DATA, ROOT / "static" / "atlas" / "generated", check=True).files
    bundle = json.loads(built["models/solar-neutrinos-three.json"])
    assert {k: v for k, v in bundle.items() if k != "version"} == FILE
    assert "solar-neutrinos-three" not in json.loads(built["models/index.json"])["models"]
