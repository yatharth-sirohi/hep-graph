"""Validator: text a reader sees has no record field names, and no uncertainty stripped of its power of ten."""
from __future__ import annotations

import datetime as dt
from pathlib import Path

import pytest

from hepgraph.atlas import load, validate

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture(scope="module")
def atlas():
    loaded = load.load_atlas(ROOT / "data" / "atlas")
    assert not loaded.problems
    return loaded


def _rules(atlas):
    ctx = validate._Context(atlas=atlas, build_date=dt.date(2026, 12, 22), raw=validate._RawIndex(), selection="2026-12")
    return {(f.rule, f.entity_id) for f in validate.check_reader_text(ctx)}


def test_the_shipped_records_are_written_in_words(atlas):
    assert _rules(atlas) == set()


@pytest.mark.parametrize("text,rule", [
    ("3.432 × 10⁻⁴ m⁻² s⁻¹ (± 0.003)", "uncertainty-outside-power"),
    ("4.77 × 10⁻⁷ cm⁻² s⁻¹ (+0.08 −0.10)", "uncertainty-outside-power"),
    ("The tank is tank_diameter across.", "field-name-in-text"),
])
def test_the_faults_are_caught(atlas, text, rule):
    site = atlas.by_type("site")["site:lngs-hall-c"]
    was = site["muon_flux"]["display"]
    try:
        site["muon_flux"]["display"] = text
        assert (rule, "site:lngs-hall-c") in _rules(atlas)
    finally:
        site["muon_flux"]["display"] = was


def test_a_power_inside_the_bracket_is_fine():
    assert not validate._BARE_ERROR_AFTER_POWER.search("2.2 × 10⁻³⁹ cm² (± 0.7 × 10⁻³⁹)")
    assert not validate._BARE_ERROR_AFTER_POWER.search("(3.432 ± 0.003) × 10⁻⁴ m⁻² s⁻¹")
