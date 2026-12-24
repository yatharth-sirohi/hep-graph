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
