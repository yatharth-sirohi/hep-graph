"""Words on the HEP Graph page that a visitor reads and that no server call supplies."""

import html
import json
import re
from pathlib import Path

STATIC = Path(__file__).resolve().parents[1] / "static"
HTML = " ".join((STATIC / "index.html").read_text(encoding="utf-8").split())
APP = (STATIC / "app.js").read_text(encoding="utf-8")


def test_no_data_date_is_written_into_the_page() -> None:
    for source in (HTML, APP):
        assert "09/16/2026" not in source


def test_the_page_gives_one_account_of_adviser_records() -> None:
    assert "exactly as INSPIRE documents them" not in HTML
    assert "INSPIRE's own supervision records" not in HTML
    assert "Adviser ties come from four sources" in HTML
    assert "where it comes from: INSPIRE, Wikidata or a published page." in HTML
    assert "not recorded by INSPIRE" not in APP


def test_the_notice_names_this_product() -> None:
    assert "HEP-Atlas" not in HTML
    assert HTML.count("HEP Graph is independent research software") == 1
    assert "HEP Graph is an independently developed research software project" in HTML


def test_the_example_names_the_people_its_ids_belong_to() -> None:
    found = re.search(r'href="\?source=(\d+)&amp;target=(\d+)" ?>([^<]+)</a', HTML)
    assert found
    people = STATIC.parent / "data" / "atlas" / "people"
    names = [
        json.loads((people / f"inspire-{i}.json").read_text(encoding="utf-8"))["name"]
        for i in found.groups()[:2]
    ]
    assert html.unescape(found[3]) == f"Try an example: {names[0]} and {names[1]}"
