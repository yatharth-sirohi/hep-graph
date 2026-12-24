"""Backlog 1.11: a collaboration count keeps the "over" or "about" its source puts on it."""
from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

from hepgraph.atlas import schema, validate
from hepgraph.atlas.load import load_atlas

FIXTURE = Path(__file__).parent / "fixtures" / "atlas_minimal"


@pytest.mark.parametrize("value, quote, word", [
    (5500, "over 5500 members and 3000 scientific authors", "over"),
    (1500, "1500+ collaborators", "over"),
    (20, "+20 institutions", "over"),
    (2000, "The collaboration includes almost 2000 scientists", "almost"),
    (1565, "about 1565 scientists,", "about"),
    (400, "MORE THAN400 members", "over"),
    (500, "a team of over some 500 people", "over"),
    (60, "about 240 people and about 60 institutions", "about"),
    (60, "about 240 people from 60 institutions", None),
    (25, "over 1,250 authors at 25 institutes", None),
    (50, "over 50.5 per cent", None),
    (203, "made up of 203 scientists", None),
])
def test_the_word_a_quote_puts_on_a_count(value: int, quote: str, word: str | None) -> None:
    assert schema.quoted_qualifier(value, quote) == word


def test_the_validator_and_the_data_agree_both_ways(tmp_path) -> None:
    """A dropped word, or a word the quote does not say, is an error."""
    root = tmp_path / "atlas"
    shutil.copytree(FIXTURE, root)
    path = next(p for p in sorted(root.glob("**/collaborations/*.json"))
                if isinstance((json.loads(p.read_text()).get("membership") or {}).get("institution_count"), dict))
    record = json.loads(path.read_text())
    count = record["membership"]["institution_count"]

    def findings(quote: str, word: str | None) -> list:
        count.update(value=40, quote=quote, qualifier=word)
        path.write_text(json.dumps(record))
        found = validate.validate_atlas(load_atlas(root), build_date="2026-12-22")
        return [f for f in found if f.rule == "count-qualifier"]

    assert findings("over 40 institutes", None)
    assert findings("40 institutes", "over")
    assert not findings("over 40 institutes", "over")
