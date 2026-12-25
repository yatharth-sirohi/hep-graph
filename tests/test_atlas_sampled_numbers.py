"""What the sampling audit of December 2026 found wrong or overstated stays right: limits show
their side, hedged figures say "about", and dates and sentences agree with their sources."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import validate

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "atlas"


def record(kind: str, slug: str) -> dict:
    return json.loads((DATA / kind / f"{slug}.json").read_text())


def rules(entity: str, document: dict, check) -> list:
    """One check's findings on a single made-up record."""
    class Atlas:
        def iter_entities(self):
            yield entity, f"{entity}:x", document

    class Context:
        atlas = Atlas()

        def path_of(self, _entity_id):
            return "x.json"

    return [f.rule for f in check(Context())]


@pytest.mark.parametrize("display, label, bare", [
    ("3 × 10⁻⁴¹ cm²", None, True),
    ("< 3 × 10⁻⁴¹ cm² (90% CL)", None, False),
    ("monopole masses up to 75 GeV/c² excluded", None, False),
    ("30.1 eV", "nuclear recoil threshold", False),
])
def test_a_limit_is_never_a_bare_number(display: str, label: str | None, bare: bool) -> None:
    value = {"dimension": "cross_section", "value": 3e-41, "display": display, **({"label": label} if label else {})}
    found = rules("result", {"result_type": "limit", "key_value": value}, validate.check_limit_display)
    assert found == (["limit-shown-bare"] if bare else [])


@pytest.mark.parametrize("display, quote, approx, hedged", [
    ("1800 m", "at about 1,800 m above sea level", False, True),
    ("4 keV", "energy threshold of ~4 keV", False, True),
    ("about 1800 m", "at about 1,800 m above sea level", True, False),
    ("300 MWE", "reduced the flux by a factor of ~ 300. The 300 MWE overburden", False, False),
    ("1.32 pb", "$\\sigma$~=~1.32~pb", False, False),
    ("40 m", "about 140 m long; the hall is 40 m", False, False),
])
def test_a_hedged_figure_says_about(display: str, quote: str, approx: bool, hedged: bool) -> None:
    quantity = {"dimension": "length", "value": 1, "display": display, "quote": quote, "approx": approx}
    found = rules("detector", {"specs": {"x": quantity}}, validate.check_quantity_hedges)
    assert found == (["quantity-hedge"] if hedged else [])


def test_both_rules_are_run() -> None:
    assert {validate.check_limit_display, validate.check_quantity_hedges} <= set(validate.CHECKS)


@pytest.mark.parametrize("slug, first, last", [("cdms-ii", "2003", "2008"), ("supercdms-soudan", "2012", "2015")])
def test_soudan_dates_are_the_papers_years(slug: str, first: str, last: str) -> None:
    for kind in ("experiments", "detectors"):
        document = record(kind, slug)
        [run] = [i for i in document["intervals"] if i["status"] == "active"]
        [done] = [i for i in document["intervals"] if i["status"] == "completed"]
        assert (run["start"][:4], done["start"][:4]) == (first, last), kind
        for row in [*document.get("placements", []), *document.get("facility_roles", [])]:
            assert (row["start"][:4], row["end"][:4]) == (first, last), kind
        if kind == "experiments":
            assert re.search(rf"{first}\D+{last}", document["summary"]["plain"])


def test_collaborations_end_with_their_experiments() -> None:
    for slug in ("cdms-ii", "cast"):
        ends = {i.get("end") or i["start"] for kind in ("experiments", "collaborations", "detectors")
                for i in record(kind, slug)["intervals"] if i["status"] == "completed"}
        assert ends == {"2008-09" if slug == "cdms-ii" else "2021"}, slug


def test_limits_carry_the_level_and_the_corrections_of_their_papers() -> None:
    shown = {slug: record("results", slug)["key_value"]["display"] for slug in (
        "newage-0-3a-first-underground-2010", "newsdm-first-directional-emulsion-limit-2023", "pico-60-c3f8-2017",
        "pico-60-c3f8-complete-exposure-2019", "xenon10-light-dark-matter-2011", "simple-phase-ii-final-2012")}
    assert list(shown.values()) == [
        "< 5400 pb (90% CL, at 150 GeV/c²)", "< 1.3 x 10^-28 cm^2 (95% CL, at 10 GeV/c²)",
        "< 3.4 x 10^-41 cm^2 (90% CL, at 30 GeV/c²)", "< 2.5 x 10^-41 cm^2 (90% CL, at 25 GeV)",
        "< 3.5 x 10^-42 cm^2 (90% CL, at 8 GeV, later corrected)", "< 5.7 x 10^-3 pb (at 35 GeV/c²)"]
    assert "weaker" in record("results", "xenon10-light-dark-matter-2011")["summary"]["plain"]


def test_a_registry_date_alone_is_not_verified() -> None:
    wrong = []
    for kind in ("experiments", "detectors", "collaborations", "accelerators", "facilities"):
        for path in sorted((DATA / kind).glob("*.json")):
            for interval in json.loads(path.read_text()).get("intervals") or []:
                sources = interval.get("sources") or []
                if interval.get("confidence") == "verified" and sources and all("inspire" in s for s in sources):
                    wrong.append(f"{path.stem}: {interval.get('label')}")
    assert not wrong, wrong


def test_sentences_agree_with_the_numbers_beside_them() -> None:
    cms = record("detectors", "cms")
    assert "21.6-metre-long, 12 500-tonne" in cms["summary"]["plain"]
    assert (cms["specs"]["length"]["value"], cms["specs"]["total_mass"]["value"]) == (21.6, 12500)
    assert "550 litres" in record("detectors", "argoneut-detector")["summary"]["plain"]
    troitsk = record("experiments", "troitsk-nu-mass")
    assert "below 2.12 electron-volts" in troitsk["summary"]["plain"]
    assert any("< 2.12 eV" in s["quantity"]["display"] for s in troitsk["key_specs"])
    herald = record("results", "herald-first-demonstration-2023")
    assert "for the first time" not in herald["summary"]["plain"]
    assert herald["key_value"]["label"] == "gain of the evaporation signal"


def test_a_quote_of_bare_numbers_names_its_row_or_column() -> None:
    def quantities(node):
        if isinstance(node, dict):
            if "dimension" in node and "quote" in node:
                yield node
            for value in node.values():
                yield from quantities(value)
        elif isinstance(node, list):
            for value in node:
                yield from quantities(value)

    unnamed = []
    for path in sorted((DATA / "models").glob("*.json")):
        for q in quantities(json.loads(path.read_text())):
            if re.fullmatch(r"(?:[\d.\s]|mm?\b|cm\b)+", q["quote"] or "x") and len(re.findall(r"\d+(?:\.\d+)?", q["quote"] or "")) > 1 \
                    and not re.search(r"\b(rows?|column|label)\b", q.get("locator") or ""):
                unnamed.append(f"{path.stem}: {q.get('display')}")
    assert not unnamed, unnamed


@pytest.mark.skipif(not shutil.which("node"), reason="node is not installed")
def test_the_card_and_panel_name_a_limit_for_what_it_is() -> None:
    cases = [{"result_type": "limit", "key_value": {"display": "< 0.81 cm^2 (90% CL)"}},
             {"result_type": "limit", "key_value": {"display": "> 3.0 x 10^23 yr (90% CL)"}},
             {"result_type": "measurement", "key_value": {"display": "0.15", "label": "gain of the evaporation signal"}},
             {"result_type": "measurement", "key_value": {"display": "> 5σ"}}]
    script = (f"import {{ keyValueName }} from {json.dumps((ROOT / 'static/atlas/js/model.js').as_uri())};"
              f"console.log(JSON.stringify({json.dumps(cases)}.map(keyValueName)));")
    run = subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True, check=True)
    assert json.loads(run.stdout) == ["upper limit", "lower limit", "gain of the evaporation signal", None]
