"""Checks of models/discovery-oscillation.json, the data of "Watch a discovery grow" for neutrino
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
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import models

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
SLUG = "discovery-oscillation"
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
        if "sigma" in stage:
            assert f"{stage['sigma']:g}" in stage["quote"], stage["id"]


def test_every_source_is_the_paper_the_locator_names():
    cited = list(FILE["facts"].values()) + FILE["stages"]
    for node in cited:
        [source] = node["sources"]
        record = json.loads((DATA / "sources" / f"{source[4:]}.json").read_text(encoding="utf-8"))
        assert record["id"] == source
        arxiv = record["reference"]["arxiv"]
        inner = [node[key] for key in ("exposure", "livedays") if key in node] + node.get("measured", [])
        for part in [node, *inner]:
            assert arxiv in part.get("locator", node["locator"]), part


def _stage(record: dict, key: str) -> dict:
    return next(stage for stage in record["stages"] if stage["id"] == key)


def _findings(record: dict) -> list[str]:
    return [message for _, _, message, level in models._discovery(record).problems if level == "error"]


def test_the_validator_reads_the_file():
    reader = models._discovery(FILE)
    assert not reader.problems
    assert len(reader.sourced) == len(models.OSCILLATION_FACTS) + len(FILE["stages"])


@pytest.mark.parametrize("damage", [
    lambda r: r["facts"].pop("up_mu"),
    lambda r: r["facts"]["down_mu"].update(quote=""),
    lambda r: r["facts"]["up_mu"].update(value=-102),
    lambda r: r["facts"]["exposure"].update(unit="t yr"),
    lambda r: r["stages"][0].update(more_than=True),
    lambda r: r.update(slug="discovery-nothing"),
    lambda r: r["stages"].reverse(),
    lambda r: _stage(r, "sk-1489d")["exposure"].update(value=9.2),
    lambda r: _stage(r, "sk-535d")["exposure"].update(value=20.0, quote="20.0 kiloton-year"),
    lambda r: _stage(r, "sno-2002")["measured"][2].update(plus=0.45),
    lambda r: _stage(r, "sk-414d")["measured"][0].update(quote="0.313 ± 0.055 ± 0.01"),
    lambda r: _stage(r, "sk-535d").update(sigma=6.5),
    lambda r: _stage(r, "kamiokande-ratio").pop("measured"),
    lambda r: _stage(r, "sno-2001").update(strand="reactor"),
], ids=["missing", "no-quote", "negative-count", "unit", "more-than-without-words", "unknown-slug", "time-order",
        "exposure-not-in-quote", "exposure-shrinks", "error-not-in-quote", "sign-lost", "sigma-not-in-quote",
        "nothing-measured", "strand"])
def test_the_validator_refuses_a_damaged_file(damage):
    record = copy.deepcopy(FILE)
    damage(record)
    assert _findings(record)


def test_more_than_is_said_only_where_the_paper_says_it():
    assert [s["id"] for s in FILE["stages"] if s.get("more_than")] == ["sk-535d", "sk-1489d"]
    assert "more than 6 standard deviations" in STAGES["sk-535d"]["quote"]
    assert "more than 12 standard deviations" in STAGES["sk-1489d"]["quote"]


def test_the_checkpoints_are_in_time_order_and_the_evidence_grows():
    dates = [stage["date"] for stage in FILE["stages"]]
    assert dates == sorted(dates)
    grown = [STAGES[key] for key in ("sk-414d", "sk-535d", "sk-1489d")]
    for key in ("exposure", "livedays"):
        values = [stage[key]["value"] for stage in grown]
        assert values == sorted(set(values))
    assert [stage["sigma"] for stage in grown] == [5.7, 6, 12]


def test_the_checkpoints_agree_with_each_other():
    """Arithmetic between printed numbers: a mistyped flux or error shows here."""
    [first] = STAGES["sk-414d"]["measured"]
    assert (first["value"], first["plus"]) == (FACTS["asymmetry_mu"], FACTS["asymmetry_mu_stat"])
    assert STAGES["sk-414d"]["exposure"]["value"] == FACTS["exposure"]
    [second] = STAGES["sk-535d"]["measured"]
    assert abs(second["value"]) / math.hypot(second["plus"], second["syst_plus"]) > 6
    [ratio] = STAGES["sk-1489d"]["measured"]          # up / down below 1
    assert (1 - ratio["value"]) / math.hypot(ratio["plus"], ratio["syst_plus"]) > 12
    old = {row["name"]: row for row in STAGES["sno-2001"]["measured"]}
    assert old["flux_es_sk"]["value"] - old["flux_cc"]["value"] == pytest.approx(0.57)   # printed in the paper
    new = {row["name"]: row for row in STAGES["sno-2002"]["measured"]}
    other = new["flux_mutau"]
    assert other["value"] / math.hypot(other["minus"], other["syst_minus"]) == pytest.approx(5.3, abs=0.07)
    assert new["flux_nc"]["value"] - new["flux_cc"]["value"] == pytest.approx(other["value"], abs=0.1)


@pytest.mark.skipif(shutil.which("node") is None, reason="Node is not installed")
def test_the_page_model_reads_every_reported_significance():
    """views/discovery-model.js words each significance as the paper prints it and gives its tail."""
    script = """
import fs from 'node:fs';
const m = await import(process.argv[1]);
const stages = JSON.parse(fs.readFileSync(0, 'utf8')).filter((s) => 'sigma' in s);
console.log(JSON.stringify(stages.map((s) => [s.id, m.zText(s.sigma), m.zFromP(m.tailAbove(s.sigma))])));
"""
    model = ROOT / "static" / "atlas" / "js" / "views" / "discovery-model.js"
    done = subprocess.run(["node", "--input-type=module", "-e", script, str(model)], check=True, text=True,
                          input=json.dumps(FILE["stages"]), capture_output=True, timeout=120)
    rows = json.loads(done.stdout)
    assert len(rows) == 9
    for key, words, back in rows:
        assert float(words) == STAGES[key]["sigma"]
        assert back == pytest.approx(STAGES[key]["sigma"], abs=1e-3)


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
