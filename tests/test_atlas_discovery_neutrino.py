"""Checks of models/discovery-neutrino.json, the data of "Watch a discovery grow" for neutrino
oscillation (ontology A36).

The counts are Super-Kamiokande's Table 2 of hep-ex/9805006 (25.5 kt·yr). What the paper prints
beside them (the asymmetry, its uncertainty, 5.7 sigma) is worked out again here from the counts,
so that a mistyped count shows. The validator must refuse the file when a figure is missing, has
lost its quote or says "more than" without its words.
"""
from __future__ import annotations

import copy
import json
import math
from pathlib import Path

import pytest

from hepgraph.atlas import models

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
SLUG = "discovery-neutrino"
FILE = json.loads((DATA / "models" / f"{SLUG}.json").read_text(encoding="utf-8"))
FACTS = {key: fact["value"] for key, fact in FILE["facts"].items()}
STAGES = {stage["id"]: stage for stage in FILE["stages"]}


def asymmetry(up: float, down: float) -> tuple[float, float]:
    """(U - D) / (U + D) and its statistical uncertainty (binomial in U out of U + D)."""
    a = (up - down) / (up + down)
    return a, math.sqrt((1 - a * a) / (up + down))


def test_the_counts_give_the_printed_asymmetry_and_significance():
    a, error = asymmetry(FACTS["up_mu"], FACTS["down_mu"])
    assert round(a, 3) == FACTS["asymmetry_mu"]
    assert round(error, 3) == FACTS["asymmetry_mu_stat"]
    assert round(abs(a) / error, 1) == STAGES["sk-414d"]["sigma"]


@pytest.mark.parametrize("up, down, printed", [
    ("up_e", "down_e", -0.084), ("up_mu_mc", "down_mu_mc", -0.011), ("up_e_mc", "down_e_mc", 0.006)])
def test_the_control_counts_give_the_printed_asymmetries(up, down, printed):
    assert asymmetry(FACTS[up], FACTS[down])[0] == pytest.approx(printed, abs=0.0006)


def test_every_figure_quotes_its_number():
    for key, fact in FILE["facts"].items():
        shown = f"{abs(fact['value']):,g}" if fact["value"] < 10000 else f"{fact['value']:,}"
        assert shown in fact["quote"], key
    for stage in FILE["stages"]:
        assert f"{stage['sigma']:g}" in stage["quote"], stage["id"]


def test_every_source_is_the_paper_the_locator_names():
    cited = list(FILE["facts"].values()) + FILE["stages"]
    for node in cited:
        [source] = node["sources"]
        record = json.loads((DATA / "sources" / f"{source[4:]}.json").read_text(encoding="utf-8"))
        assert record["id"] == source
        assert record["reference"]["arxiv"] in node["locator"], node["locator"]


def _findings(record: dict) -> list[str]:
    return [message for _, _, message, level in models._discovery(record).problems if level == "error"]


def test_the_validator_reads_the_file():
    reader = models._discovery(FILE)
    assert not reader.problems
    assert len(reader.sourced) == len(models.NEUTRINO_FACTS) + len(FILE["stages"])


@pytest.mark.parametrize("damage", [
    lambda r: r["facts"].pop("up_mu"),
    lambda r: r["facts"]["down_mu"].update(quote=""),
    lambda r: r["facts"]["up_mu"].update(value=-102),
    lambda r: r["facts"]["exposure"].update(unit="t yr"),
    lambda r: r["stages"][0].update(more_than=True),
    lambda r: r.update(slug="discovery-nothing"),
], ids=["missing", "no-quote", "negative-count", "unit", "more-than-without-words", "unknown-slug"])
def test_the_validator_refuses_a_damaged_file(damage):
    record = copy.deepcopy(FILE)
    damage(record)
    assert _findings(record)


def test_more_than_is_said_only_where_the_paper_says_it():
    assert [s["id"] for s in FILE["stages"] if s.get("more_than")] == ["sk-535d"]
    assert "more than 6 standard deviations" in STAGES["sk-535d"]["quote"]


def test_the_file_is_published_as_a_bundle_and_is_no_detector_model():
    class Atlas:
        models = {SLUG: FILE}

        def get(self, _):
            return None

    files = models.build_bundles(Atlas())
    assert list(files) == [f"models/{SLUG}.json"]
    assert files[f"models/{SLUG}.json"] == {**FILE, "version": ""}
    loader = (ROOT / "static" / "atlas" / "js" / "loader.js").read_text(encoding="utf-8")
    refused = loader.split("export async function getModel(slug)")[1].split("includes(slug)")[0]
    assert f"'{SLUG}'" in refused
