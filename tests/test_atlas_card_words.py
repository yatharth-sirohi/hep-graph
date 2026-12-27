"""What the record cards and the panels say: the pure functions behind the words, run under Node
on small records made for the rule being checked.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "static" / "atlas" / "js"
CHECK = ROOT / "tests" / "card_words_check.mjs"
NODE = shutil.which("node")


def month(year: int, m: int = 1) -> int:
    return (year - 1950) * 12 + m - 1


def calls(*each: list) -> list:
    if NODE is None:
        pytest.skip("node is not installed")
    run = subprocess.run([NODE, str(CHECK), str(JS)], input=json.dumps(list(each)),
                         capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout)


def rows(*segments: list) -> list:
    return [{"state_segments": s} for s in segments]


def test_active_in_a_year_takes_in_what_ran_for_part_of_it():
    # Ran until June, so July shows an upgrade: it was still active in 2026.
    stopped = [[month(2022), month(2026, 6), "active", "certain"],
               [month(2026, 7), month(2029, 12), "upgrade", "certain"]]
    upgrade, before, line = calls(
        ["model.js", "activeIn", stopped, {"year": 2026}],
        ["model.js", "activeIn", stopped, {"year": 2027}],
        ["record-card.js", "activeLine", rows(stopped), {"year": 2026}, "Experiments"])
    assert upgrade is True and before is False
    assert line == "1 experiment active in 2026"


def test_the_status_line_says_what_it_counts():
    running = [[month(2000), month(2026, 12), "active", "certain"]]
    two, none, empty = calls(
        ["record-card.js", "activeLine", rows(running, running), {"year": 2026}, "Collaborations"],
        ["record-card.js", "activeLine", rows(running), {"year": 1980}, "Collaborations"],
        ["record-card.js", "activeLine", [], {"year": 2026}, "Collaborations"])
    assert two == "2 collaborations active in 2026"
    assert none == "No collaborations active in 1980"
    assert empty is None


def test_the_story_link_says_when_it_counts_the_topics_below():
    atlas = {"topics": {"topic:a": {"id": "topic:a", "name": "A"},
                        "topic:b": {"id": "topic:b", "name": "B", "parent_id": "topic:a"}}}
    own = {"id": "result:1", "date": "2020", "topic_ids": ["topic:a"]}
    below = {"id": "result:2", "date": "2021", "topic_ids": ["topic:b"]}
    both, alone = calls(["views/results-rows.js", "storyLinkForTopic", atlas, "topic:a", [own, below]],
                        ["views/results-rows.js", "storyLinkForTopic", atlas, "topic:a", [own]])
    assert both["hint"].startswith("2 results, with those of the topics under this one, on a timeline")
    assert alone["hint"].startswith("1 result on a timeline")


def record(*intervals: tuple) -> dict:
    """A record and the month segments the build would give it."""
    return {"intervals": [iv for iv, _ in intervals],
            "state_segments": [segment for _, segments in intervals for segment in segments]}


def test_years_known_only_as_years_are_counted_and_called_about():
    # "Runs 2008-2010": 2008 is possible, 2009 certain; dropping 2008 read as one year.
    pen = record(({"status": "active", "start": "2008", "end": "2010"},
                  [[month(2008), month(2008, 12), "active", "possible"],
                   [month(2009), month(2009, 12), "active", "certain"]]),
                 ({"status": "completed", "start": "2010"},
                  [[month(2010), month(2010), "completed", "possible"]]))
    facts, life = calls(["card-facts.js", "cardFacts", "beamline", pen],
                        ["record-card.js", "lifecycleOf", pen])
    years = next(f for f in facts if f["key"] == "years")
    assert (years["figure"], years["label"]) == ("≈2", "years active")
    # 2010 is stated as the end, though its months go to the stage after.
    assert life["words"] == "Active 2008–2010; Completed 2010"


def test_a_start_known_only_by_a_year_is_said_as_by():
    beam = record(({"status": "active",
                    "start": {"approx": True, "date": "2008", "earliest": "1999", "latest": "2008",
                              "display": "in routine operation by 2008"}},
                   [[month(1999), month(2007, 12), "active", "possible"],
                    [month(2008), month(2026, 12), "active", "certain"]]))
    facts, life = calls(["card-facts.js", "cardFacts", "beamline", beam],
                        ["record-card.js", "lifecycleOf", beam])
    by = next(f for f in facts if f["key"] == "start")
    assert (by["figure"], by["label"]) == ("2008", "operating by")
    assert not [f for f in facts if f["key"] == "years"]
    assert life["from"] == month(2008) and life["by"] is True
    assert life["words"] == "Active by 2008–2026"


def test_a_stage_is_said_once_and_in_order():
    stages = [
        {"label": "Run 1 at 8 TeV (2012)", "status": "active", "start": "2012", "end": "2013"},
        {"label": "commissioning", "status": "commissioning", "start": "2008", "end": "2009"},
        {"label": "first module operational", "status": "planned",
         "start": {"planned": True, "date": "2028", "display": "before the end of 2028"}},
        {"label": "DUNE formed from LBNE", "status": "proposed", "start": "2015", "end": "2016"},
    ]
    ordered = calls(["model.js", "byStart", stages])[0]
    said = calls(*[["model.js", "stageLine", iv] for iv in ordered])
    assert said == [
        "Commissioning (2008–2009)",
        "Run 1 at 8 TeV (2012): Active (2012–2013)",
        "DUNE formed from LBNE: Proposed (2015–2016)",
        "First module operational (planned before the end of 2028)",
    ]


def test_a_quote_copied_from_a_pdf_shows_its_powers_raised():
    flattened = "a centre-of √ mass energy of 𝑠 = 14 TeV with a luminosity of L = 1034 cm−2 s−1"
    said = calls(["tex.js", "raisePowers", flattened],
                 ["tex.js", "raisePowers", "(3.31±0.09)×10−10 µ/s/cm2"],
                 ["tex.js", "raisePowers", "7 × 107 decay events"],
                 ["tex.js", "raisePowers", "100 × 100 mm, 1,034 cm and 2 × 10 cm"])
    assert said == [
        "a centre-of-mass energy of √𝑠 = 14 TeV with a luminosity of L = 10³⁴ cm⁻² s⁻¹",
        "(3.31±0.09)×10⁻¹⁰ µ/s/cm2",
        "7 × 10⁷ decay events",
        "100 × 100 mm, 1,034 cm and 2 × 10 cm",
    ]


def test_a_lost_power_is_raised_in_the_text_or_named_in_a_note_not_both():
    """Two review rounds met in one function: the panels raise a flattened power in the text,
    the plots name it in a note. A quote gets the note only where the text cannot raise it."""
    in_text = "a lower limit on the half-life of 1.9 × 1029 years at 90% confidence"
    pdg = "τ N → e+ π LIMIT (1030 years) ... > 540 p 90 0 0.2 MCGREW 99"
    below_one = "a lower limit on the halflife of 0νββ decay of 0.5×1026 yr at 90% confidence level"
    said = calls(["tex.js", "raisePowers", in_text], ["tex.js", "lostPowerNote", in_text],
                 ["tex.js", "raisePowers", pdg], ["tex.js", "lostPowerNote", pdg],
                 ["tex.js", "lostPowerNote", below_one], ["tex.js", "lostPowerNote", "about 1034 cm long"])
    assert said == [
        "a lower limit on the half-life of 1.9 × 10²⁹ years at 90% confidence", "",
        pdg, " The paper prints 10³⁰; the raised figure is lost in the copied text.",
        " The paper prints 10²⁶; the raised figure is lost in the copied text.", "",
    ]


def test_a_quantity_that_says_what_it_is_of_is_labelled_so():
    detector = {"specs": {"total_mass": {"label": "liquid xenon in all", "value": 10, "unit": "t",
                                         "dimension": "mass", "display": "10 t"}}}
    facts = calls(["card-facts.js", "cardFacts", "detector", detector, {"atlas": {"sites": {}, "experiments": {}}}])[0]
    assert [f["label"] for f in facts if f["key"] == "total_mass"] == ["liquid xenon in all"]


def test_lz_mass_is_its_xenon():
    lz = json.loads((ROOT / "data" / "atlas" / "detectors" / "lz.json").read_text(encoding="utf-8"))
    assert lz["specs"]["total_mass"]["label"] == "liquid xenon in all"
