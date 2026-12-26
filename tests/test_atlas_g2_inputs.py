"""Stage 1 of "muon g-2: choose the theory input" (MGT, amendment A55): the data file
data/atlas/models/g-2-inputs.json, its validation and bundle, and the Node tests of
static/atlas/js/views/g-2-inputs-model.js (tests/g_2_inputs_model.test.mjs)."""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import models

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
FILE = json.loads((DATA / "models" / "g-2-inputs.json").read_text(encoding="utf-8"))


def test_the_node_tests_of_the_model_pass() -> None:
    node = shutil.which("node")
    if node is None:
        pytest.skip("Node is not installed")
    run = subprocess.run([node, "--no-warnings", "--test", str(ROOT / "tests" / "g_2_inputs_model.test.mjs")],
                         capture_output=True, text=True, timeout=300)
    assert run.returncode == 0, run.stdout + run.stderr


def test_every_cited_source_exists() -> None:
    ids = {json.loads(p.read_text(encoding="utf-8"))["id"] for p in (DATA / "sources").glob("*.json")}
    reader = models._g2(FILE)
    assert not reader.problems
    assert len(reader.sourced) == len(FILE["terms"]) + len(FILE["statements"]) + 8   # 8: published differences and sigmas
    for tokens, node in reader.sourced:
        assert node["sources"] and set(node["sources"]) <= ids, tokens


def test_the_numbers_are_the_plot_records() -> None:
    """What the muon g-2 plot shows and what the tool starts from are the same numbers."""
    def point(name: str, key: str) -> tuple[float, float]:
        record = json.loads((DATA / "measurements" / f"{name}.json").read_text(encoding="utf-8"))
        found = next(p for p in record["points"] if p["key"] == key)
        return found["value"], found["uncertainties"][0]["plus"]

    for term, name, key in (("total_wp20", "theory-2020-g-2", "amu"), ("total_wp25", "theory-2025-g-2", "amu"),
                            ("exp_fnal21", "muon-g-2-2021-g-2", "amu"), ("exp_world25", "world-average-2025-g-2", "amu-world")):
        assert (FILE["terms"][term]["value"], FILE["terms"][term]["uncertainty"]) == point(name, key), term


def _rules(edit) -> list[tuple[str, tuple]]:
    broken = json.loads(json.dumps(FILE))
    edit(broken)
    return [(rule, tokens) for rule, tokens, _, level in models._g2(broken).problems if level == "error"]


def _wrong_term(key: str, value: float, printed: str, quote: str):
    """A term changed consistently (value, printed form and quote): only the sums can catch it."""
    def edit(d):
        d["terms"][key].update(value=value, as_printed=printed, quote=quote)
    return edit


@pytest.mark.parametrize("edit, rule, where", [
    (lambda d: d["terms"]["lo_wp20"].update(value=6930), "model-quote", ("terms", "lo_wp20", "value")),
    (lambda d: d["terms"]["hlbl_wp25"].update(uncertainty=9.8), "model-quote", ("terms", "hlbl_wp25", "uncertainty")),
    (lambda d: d["terms"]["nnlo_wp20"].update(uncertainty=1), "model-quote", ("terms", "nnlo_wp20", "uncertainty")),
    (lambda d: d["terms"]["nlo_wp20"].update(value=98.3), "model-quote", ("terms", "nlo_wp20", "value")),
    (lambda d: d["terms"]["ew_wp25"].update(quote="154.6"), "model-quote", ("terms", "ew_wp25")),
    (lambda d: d["terms"]["lo_tau"].pop("locator"), "model-quote", ("terms", "lo_tau")),
    (lambda d: d["terms"]["lo_bmw24"].update(unit="10^-9"), "model-dimension", ("terms", "lo_bmw24")),
    (lambda d: d["statements"].pop("rounding"), "model-type", ()),
    (lambda d: d["choices"][0].update(term="nothing"), "model-type", ("choices", 0)),
    (lambda d: d["default"].update(experiment="nobody"), "model-type", ("default", 0)),
    (lambda d: d["controls"].update(hvp=[7250, 6800]), "model-type", ("controls",)),
    (_wrong_term("ew_wp20", 155.6, "155.6(1.0)", "155.6(1.0)"), "model-sum", ("editions", 0)),
    (_wrong_term("qed_wp25", 116584728.8, "116 584 728.8(2)", "116 584 728.8(2)"), "model-sum", ("editions", 1)),
    (_wrong_term("total_bmw24", 11659206.2, "11659206.2(3.6)", "11659206.2(3.6)"), "model-sum", ("choices", 3)),
    (lambda d: d["choices"][3].update(totals={"wp99": "total_bmw24"}), "model-type", ("choices", 3)),
    (lambda d: d["choices"][2].update(drawn="nowhere"), "model-type", ("choices", 2)),
    (lambda d: d["published"][5].update(hvp="nowhere"), "model-type", ("published", 5)),
    (_wrong_term("exp_fnal23", 116592065, "116 592 065(24)", "116 592 065(24)"), "model-sum", ("published", 3)),
])
def test_the_validator_catches(edit, rule: str, where: tuple) -> None:
    assert (rule, where) in _rules(edit)


def test_two_methods_exchanged_are_caught() -> None:
    def edit(d):
        methods = next(c for c in d["choices"] if c["id"] == "babar")["methods"]
        methods[0], methods[1] = methods[1], methods[0]
    assert {rule for rule, _ in _rules(edit)} == {"model-quote"}


def test_the_printed_forms_are_read() -> None:
    for printed, want in (("6931(40)", (6931, 40)), ("12.4(1)", (12.4, 0.1)), ("−9.96(13)", (-9.96, 0.13)),
                          ("116 584 718.931(104)", (116584718.931, 0.104)), ("251 ± 59", (251, 59)),
                          ("715.1(2.5)(2.3)[3.4]", (715.1, 3.4)), ("4.2", (4.2, None))):
        assert models._g2_parse(printed) == want, printed


def test_the_bundle_is_the_file_and_is_not_a_detector_model() -> None:
    from hepgraph.atlas.load import load_atlas

    bundles = models.build_bundles(load_atlas(DATA))
    assert bundles["models/g-2-inputs.json"] == {**FILE, "version": ""}
    assert "g-2-inputs" not in bundles["models/index.json"]["models"]


def test_the_model_page_does_not_take_this_file_for_a_detector() -> None:
    loader = (ROOT / "static" / "atlas" / "js" / "loader.js").read_text(encoding="utf-8")
    refused = loader.split("export async function getModel(slug)")[1].split(".includes(slug)")[0]
    assert "'g-2-inputs'" in refused
