"""The quote checker (scripts/atlas_quote_check.py): JSON pages, and pages missing from the cache offline."""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import atlas_quote_check as qc  # noqa: E402

PAPER = "The detector ran for three years and the measured rate was twelve events per day. " * 5
ABSTRACT = "Submitted on 9 Jul 2026, last revised in November"
SOURCE = {"id": "src:x", "url": "https://arxiv.org/abs/2601.00001"}


def store(cache, url, text):
    stem = cache / hashlib.sha1(url.encode()).hexdigest()
    stem.with_suffix(".txt").write_text(text)
    stem.with_suffix(".meta.json").write_text(json.dumps({"url": url}))


def classes(cache, quotes):
    found = qc.check_source("src:x", SOURCE, quotes, qc.Fetcher(cache, offline=True))
    return [found[i]["class"] for i in range(len(quotes))]


def test_a_json_page_matches_by_value_and_by_the_line_with_its_key():
    body = '{"approvalDate" : "03-02-1983", "title" : "Caf\\u00e9 \\"study\\" of nuclear collisions"}'
    text = qc.SourceText(qc.extract_text(body.encode(), "application/json", Path("unused")))
    assert text.classify('"approvalDate" : "03-02-1983"')["class"] == "verbatim"
    assert text.classify('Café "study" of nuclear collisions')["class"] == "verbatim"
    assert text.classify('"approvalDate" : "04-02-1983"')["class"] == "missing"


def test_offline_a_page_not_in_the_cache_leaves_the_quote_undecided(tmp_path):
    store(tmp_path, "https://arxiv.org/pdf/2601.00001", PAPER)
    quotes = ["the measured rate was twelve events per day", ABSTRACT]
    assert classes(tmp_path, quotes) == ["verbatim", "unfetchable"]      # the abstract page was never fetched
    store(tmp_path, "https://arxiv.org/abs/2601.00001", "An abstract page without that line. " * 10)
    assert classes(tmp_path, quotes) == ["verbatim", "missing"]          # both pages read: now it is a verdict


def test_a_json_page_cached_by_an_older_run_is_read_again_from_its_bytes(tmp_path):
    url = "https://greybook.example/record"
    stem = tmp_path / hashlib.sha1(url.encode()).hexdigest()
    stem.with_suffix(".raw").write_text('{"approvalDate" : "03-02-1983"}')
    stem.with_suffix(".txt").write_text("03-02-1983")
    stem.with_suffix(".meta.json").write_text(json.dumps({"url": url, "content_type": "application/json"}))
    text, _ = qc.Fetcher(tmp_path, offline=True).get_text(url)
    assert '"approvalDate" : "03-02-1983"' in text


def test_an_experiment_number_that_reads_as_a_huge_power_of_ten_does_not_crash():
    quote = "< 580 90 WEAVER 94 E799"
    assert qc.number_in_quote(580, quote)
    for text in (quote, "1 x 10^999", "10^999", "(2.2 +/- 0.7) x 10^999"):
        qc.numbers_in(text)
    assert qc.number_in_quote(2.2e-39, "(2.2 +/- 0.7) x 10^-39")


def test_an_archive_copy_on_inspire_is_never_requested(tmp_path):
    fetcher = qc.Fetcher(tmp_path)
    fetcher.opener = None  # any request would fail loudly
    text, meta = fetcher.get_text("https://inspirehep.net/literature/1")
    assert text is None and meta["error"] == "never contacted"
