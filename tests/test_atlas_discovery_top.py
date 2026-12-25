"""The top quark's data file for "Watch a discovery grow" (data/atlas/models/discovery-top.json).

The file holds published checkpoints: CDF's 1994 evidence, the 1995 observations of CDF and D0 and
the later measurements. Here: it passes the validator's rules, its checkpoints are in time order
with growing data, its significances are the ones the papers print (and agree with the printed
probabilities through the page's own arithmetic, run under Node), and it matches the Atlas's records.
"""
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
TOP = json.loads((DATA / "models" / "discovery-top.json").read_text(encoding="utf-8"))
STAGES = {s["id"]: s for s in TOP["stages"]}
PB = {"pb^-1": 1.0, "fb^-1": 1000.0}


def _errors(record: dict) -> list[str]:
    return [rule for rule, _, _, level in models._discovery(record).problems if level == "error"]


def test_the_file_validates() -> None:
    assert _errors(TOP) == []
    for node in [*TOP["facts"].values(), *TOP["stages"]]:
        for source in node["sources"]:
            assert (DATA / "sources" / f"{source[4:]}.json").is_file(), source
    atlas = type("Atlas", (), {"models": {"discovery-top": TOP}, "get": lambda self, _: None})()
    files = models.build_bundles(atlas)
    assert files["models/discovery-top.json"]["stages"] == TOP["stages"]
    assert "discovery-top" not in files.get("models/index.json", {}).get("models", {})   # not a detector


@pytest.mark.parametrize("change", [
    lambda d: d["facts"].pop("d0_background"),
    lambda d: d["stages"][0].update(lumi=20.0),                 # not what the quote says
    lambda d: d["stages"][0].pop("lumi_unit"),
    lambda d: d["stages"][0].update(sigma=3.0),
    lambda d: d["stages"][1].update(probability=2),
    lambda d: d["stages"][1]["mass_gev"].update(value=175),
    lambda d: d["stages"][2]["counts"][0].update(background=3.9),
    lambda d: d["stages"][0]["counts"][0].update(observed=9),   # printed as a word
    lambda d: d["stages"][0]["counts"][0].update(background_plus=0.35),
    lambda d: d["stages"][1]["counts"][2].update(observed=7),   # small counts are checked too
    lambda d: d["stages"][1]["counts"][0].update(background_error=2.0001),
    lambda d: d["stages"][1].update(sigma=8),                   # a digit of 4.8 is not the number
    lambda d: d["stages"][1].update(probability=2e-6),
    lambda d: d["stages"][0].update(probability=0.0027),
    lambda d: d["stages"][6].update(lumi_unit="pb^-1"),
    lambda d: d["stages"][2].pop("date"),
    lambda d: d["stages"][3].pop("result"),
])
def test_the_validator_refuses_a_broken_file(change) -> None:
    broken = copy.deepcopy(TOP)
    change(broken)
    assert _errors(broken)


def test_checkpoints_are_in_time_order_with_growing_data() -> None:
    dates = [s["date"] for s in TOP["stages"]]
    assert dates == sorted(dates)
    # An experiment's data only grows; the combinations of the two hold far more than either did.
    for who in ("CDF", "D0", "CDF and D0"):
        data = [s["lumi"] * PB[s["lumi_unit"]] for s in TOP["stages"] if s["experiment"] == who]
        assert len(data) >= 2 and data == sorted(data), who
    alone = [s["lumi"] * PB[s["lumi_unit"]] for s in TOP["stages"] if s["experiment"] != "CDF and D0"]
    together = [s["lumi"] * PB[s["lumi_unit"]] for s in TOP["stages"] if s["experiment"] == "CDF and D0"]
    assert min(together) > 10 * max(alone)


def test_the_significances_are_the_papers_and_only_theirs() -> None:
    assert {s["id"]: s["sigma"] for s in TOP["stages"] if "sigma" in s} == {"cdf-1994": 2.8, "cdf-1995": 4.8, "d0-1995": 4.6}


def test_the_1995_numbers_match_the_atlas_records() -> None:
    for slug, stage in (("cdf-top-quark-observation-1995", "cdf-1995"), ("d0-top-quark-observation-1995", "d0-1995")):
        record = json.loads((DATA / "results" / f"{slug}.json").read_text(encoding="utf-8"))
        assert f"{STAGES[stage]['sigma']:g}" in record["significance"]["value"]


def test_the_model_page_does_not_take_it_for_a_detector() -> None:
    loader = (ROOT / "static" / "atlas" / "js" / "loader.js").read_text(encoding="utf-8")
    refused = loader.split("export async function getModel(slug)")[1].split(".includes(slug)")[0]
    assert "'discovery-top'" in refused


NODE_SCRIPT = r"""
import fs from 'node:fs';
const m = await import(`${process.argv[1]}/views/discovery-model.js`);
const stages = JSON.parse(fs.readFileSync(0, 'utf8'));
console.log(JSON.stringify(stages.map((s) => ({
  id: s.id, lumi: m.lumiText(s.lumi),
  fromP: s.probability ? m.zFromP(s.probability) : null,
  counts: (s.counts || []).map((c) => m.significance(c.observed, c.background)),
}))));
"""


@pytest.mark.skipif(NODE is None, reason="Node is not installed")
def test_the_pages_arithmetic_accepts_the_checkpoints() -> None:
    run = subprocess.run([NODE, "--input-type=module", "-e", NODE_SCRIPT, str(ROOT / "static" / "atlas" / "js")],
                         input=json.dumps(TOP["stages"]), capture_output=True, text=True, check=True, timeout=60)
    for row in json.loads(run.stdout):
        stage = STAGES[row["id"]]
        assert float(row["lumi"]) == pytest.approx(stage["lumi"], abs=0.05)
        if "sigma" in stage:
            # The papers turn their probability into a one-sided Gaussian tail, as the page does.
            assert row["fromP"] == pytest.approx(stage["sigma"], abs=0.06), row["id"]
        for z, count in zip(row["counts"], stage.get("counts", [])):
            assert z > 0 if count["observed"] > count["background"] else z == 0
