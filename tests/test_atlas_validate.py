"""Tests for the HEP Atlas v0.2 validator (hepgraph/atlas/validate.py).

The fixture dataset (`tests/fixtures/atlas_minimal/`) is the ground truth: it
must validate with zero errors and zero warnings on its own.  Every other test
here copies that fixture into a temporary directory, mutates exactly one file
to introduce one specific defect, and asserts that the validator catches it
under the expected rule and severity — the same "one defect, one rule"
discipline `validate.py`'s module docstring describes.

Two defects the orchestrator asked to be re-checked against the ontology
(A1/A10, coverage backlog rows) get their own focused section rather than a
mutation, since the real `data/atlas/coverage/backlog.json` already exercises
them at scale.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Callable

import pytest

from hepgraph.atlas import validate as v
from hepgraph.atlas.load import dump_json, load_atlas

FIXTURE = Path(__file__).parent / "fixtures" / "atlas_minimal"
BUILD_DATE = "2026-09-16"


# ---------------------------------------------------------------------------
# Fixture plumbing
# ---------------------------------------------------------------------------

@pytest.fixture
def root(tmp_path: Path) -> Path:
    """A private copy of the fixture tree this test may mutate freely."""
    target = tmp_path / "atlas"
    shutil.copytree(FIXTURE, target)
    return target


def _read(root: Path, relative: str) -> dict:
    return json.loads((root / relative).read_text(encoding="utf-8"))


def _write(root: Path, relative: str, record: dict) -> None:
    (root / relative).write_text(json.dumps(record), encoding="utf-8")


def _mutate(root: Path, relative: str, edit: Callable[[dict], None]) -> None:
    """Read `relative`, apply `edit` in place, and write it back."""
    record = _read(root, relative)
    edit(record)
    _write(root, relative, record)


def _validate(root: Path) -> list[v.Finding]:
    atlas = load_atlas(root)
    assert atlas.problems == [], [str(problem) for problem in atlas.problems]
    return v.validate_atlas(atlas, build_date=BUILD_DATE)


def _findings(findings: list[v.Finding], rule: str) -> list[v.Finding]:
    return [finding for finding in findings if finding.rule == rule]


# ---------------------------------------------------------------------------
# The fixture itself
# ---------------------------------------------------------------------------

def test_fixture_validates_cleanly() -> None:
    """The ground-truth dataset must have no errors and no warnings at all."""
    findings = _validate(FIXTURE)
    assert v.errors(findings) == [], [str(f) for f in v.errors(findings)]
    assert v.warnings(findings) == [], [str(f) for f in v.warnings(findings)]
    assert v.infos(findings) == [], [str(f) for f in v.infos(findings)]


def test_cli_exits_zero_on_the_clean_fixture() -> None:
    assert v.main(["--data", str(FIXTURE)]) == 0


# ---------------------------------------------------------------------------
# One mutation per rule (task 2 of the review)
# ---------------------------------------------------------------------------

def _missing_sources(root: Path) -> None:
    _mutate(root, "experiments/demo.json",
            lambda r: r["energy_regime"].__setitem__("sources", []))


def _confidence_without_note(root: Path) -> None:
    def edit(r: dict) -> None:
        r["energy_regime"]["confidence"] = "uncertain"
        r["energy_regime"]["note"] = ""
    _mutate(root, "experiments/demo.json", edit)


def _dangling_reference(root: Path) -> None:
    _mutate(root, "experiments/demo.json",
            lambda r: r["topic_ids"].append("topic:does-not-exist"))


def _interval_end_before_start(root: Path) -> None:
    def edit(r: dict) -> None:
        # intervals[2] is "Run 1", start 2010-03: give it an end before that.
        assert r["intervals"][2]["label"] == "Run 1"
        r["intervals"][2]["end"] = "2005-01-01"
    _mutate(root, "experiments/demo.json", edit)


def _non_terminal_after_terminal(root: Path) -> None:
    def edit(r: dict) -> None:
        # A terminal interval starting in 2003, before the (non-terminal)
        # "proposal" interval that starts in 2005: A3 forbids exactly this.
        r["intervals"].append({
            "label": "cancelled-branch", "status": "cancelled", "kind": "lifecycle",
            "start": "2003", "end": "2003", "sources": ["src:demo-experiment-site"],
            "verified_at": "2026-09-16", "confidence": "verified", "note": "",
        })
    _mutate(root, "experiments/demo.json", edit)


def _detector_at_headquarters_coordinates(root: Path) -> None:
    _mutate(root, "sites/demo-far-cavern.json",
            lambda r: r["coordinates"].__setitem__("kind", "headquarters"))


def _detector_site_at_bare_campus_point(root: Path) -> None:
    # A23: a campus point with no admission of approximation is still an error.
    def edit(r: dict) -> None:
        r["coordinates"]["kind"] = "campus"
        r["coordinates"]["confidence"] = "verified"
        r["coordinates"]["note"] = ""
    _mutate(root, "sites/demo-far-cavern.json", edit)


def _detector_site_at_admitted_campus_point(root: Path) -> None:
    # A23: the same point, honestly labelled approximate with a note, only warns.
    def edit(r: dict) -> None:
        r["coordinates"]["kind"] = "campus"
        r["coordinates"]["confidence"] = "approximate"
        r["coordinates"]["note"] = "hall position not published; campus centroid"
    _mutate(root, "sites/demo-far-cavern.json", edit)


def _completed_phase_is_not_terminal(root: Path) -> None:
    # A3: a completed prototype *phase* before an active lifecycle interval is
    # not a revival; this mutation must NOT trigger non-terminal-after-terminal.
    def edit(r: dict) -> None:
        phase = dict(r["intervals"][0], status="completed", kind="phase",
                     label="prototype phase", start="2005", end="2007")
        r["intervals"] = [phase] + r["intervals"]
    _mutate(root, "experiments/demo.json", edit)


def _collapsed_history(root: Path) -> None:
    # A3: one terminal row spanning a lifetime derives "completed" for every year.
    def edit(r: dict) -> None:
        r["intervals"] = [dict(r["intervals"][0], status="completed", start="1990", end="2005")]
    _mutate(root, "collaborations/demo.json", edit)


def _baseline_disagrees_with_great_circle(root: Path) -> None:
    def edit(r: dict) -> None:
        r["baselines"][0]["distance"]["value"] = 1
        r["baselines"][0]["distance"]["display"] = "~1 km"
    _mutate(root, "beamlines/demo-beam.json", edit)


def _display_ten_times_the_value(root: Path) -> None:
    def edit(r: dict) -> None:
        # value is 120 GeV; 1300 GeV is a factor ~10.8, over the A21 factor-10 cap.
        r["specs"]["beam_energy"]["display"] = "1300 GeV"
    _mutate(root, "accelerators/demo-synchrotron.json", edit)


def _duplicate_alias(root: Path) -> None:
    _mutate(root, "experiments/demo.json", lambda r: r["aliases"].append("DEMO"))


def _duplicate_external_id(root: Path) -> None:
    _mutate(root, "institutions/university-of-iowa.json",
            lambda r: r["external"].__setitem__("ror", "https://ror.org/020hgte69"))


def _result_before_experiment_began(root: Path) -> None:
    # The experiment's earliest active/commissioning start is Run 1, 2010-03.
    _mutate(root, "results/demo-oscillation-observation-2020.json",
            lambda r: r["date"].__setitem__("value", "2009-01-01"))


def _future_date_without_planned(root: Path) -> None:
    _mutate(root, "collaborations/demo.json",
            lambda r: r["formation"].__setitem__("value", "2030"))


MUTATION_CASES: tuple[tuple[str, Callable[[Path], None], str, str], ...] = (
    ("record id in a summary", lambda root: _mutate(root, "institutions/demo-lab.json", lambda r: r["summary"].__setitem__("plain", "Operates facility:demo-lab.")), "summary-record-id", v.ERROR),
    ("missing sources", _missing_sources, "sourced-value-without-sources", v.ERROR),
    ("confidence without a note", _confidence_without_note, "confidence-note-required", v.ERROR),
    ("dangling reference", _dangling_reference, "dangling-reference", v.ERROR),
    ("end before start", _interval_end_before_start, "interval-end-before-start", v.ERROR),
    ("terminal without a later non-terminal", _non_terminal_after_terminal,
     "non-terminal-after-terminal", v.ERROR),
    ("detector at headquarters coordinates", _detector_at_headquarters_coordinates,
     "coordinate-kind", v.ERROR),
    ("detector site at a bare campus point", _detector_site_at_bare_campus_point,
     "coordinate-kind", v.ERROR),
    ("detector site at an admitted campus point", _detector_site_at_admitted_campus_point,
     "coordinate-kind-approximate", v.WARNING),
    ("collapsed history", _collapsed_history, "collapsed-history", v.WARNING),
    ("baseline disagrees with the great-circle distance", _baseline_disagrees_with_great_circle,
     "baseline-distance", v.ERROR),
    ("display string ten times its value", _display_ten_times_the_value,
     "display-value-mismatch", v.ERROR),
    ("duplicate alias", _duplicate_alias, "duplicate-alias", v.ERROR),
    ("duplicate external id", _duplicate_external_id, "duplicate-external-id", v.ERROR),
    ("result dated before its experiment began", _result_before_experiment_began,
     "result-before-experiment", v.ERROR),
    ("future date without planned", _future_date_without_planned,
     "future-date-not-planned", v.ERROR),
    ("source on wikipedia.org", lambda root: _mutate(root, "sources/demo-experiment-site.json", lambda r: r.__setitem__("url", "https://en.wikipedia.org/wiki/Demo")), "source-wikipedia", v.ERROR),
    ("source archived from wikipedia.org", lambda root: _mutate(root, "sources/demo-experiment-site.json", lambda r: r.__setitem__("url", "https://web.archive.org/web/2026/https://de.wikipedia.org/wiki/Demo")), "source-wikipedia", v.ERROR),
)


@pytest.mark.parametrize("name, mutate, rule, level", MUTATION_CASES, ids=[case[0] for case in MUTATION_CASES])
def test_one_mutation_is_caught_under_its_rule(root: Path, name: str,
                                               mutate: Callable[[Path], None],
                                               rule: str, level: str) -> None:
    mutate(root)
    findings = _validate(root)
    matches = _findings(findings, rule)
    assert matches, f'{name!r}: expected rule {rule!r} to fire; got {[str(f) for f in findings]}'
    assert all(finding.level == level for finding in matches), \
        f'{name!r}: expected every {rule!r} finding at level {level!r}, got {[f.level for f in matches]}'


def test_completed_phase_does_not_read_as_terminal(root: Path) -> None:
    _completed_phase_is_not_terminal(root)
    findings = _validate(root)
    assert not _findings(findings, "non-terminal-after-terminal"), \
        [str(f) for f in _findings(findings, "non-terminal-after-terminal")]


def test_mutations_are_independent_of_each_other(root: Path) -> None:
    """Sanity check on the harness: an untouched copy is still clean."""
    findings = _validate(root)
    assert v.errors(findings) == []


# ---------------------------------------------------------------------------
# Validator defect (a): the coverage backlog is not a wall of dangling refs.
# ---------------------------------------------------------------------------

def _add_coverage_row(root: Path, *, researched: str, entity_id: str = "experiment:not-yet-researched") -> None:
    (root / "coverage" / "backlog.json").write_text(json.dumps([{
        "name": "Not Yet Researched", "entity_id": entity_id, "experiment_id": entity_id,
        "category": "other", "facility": "", "tier": "C", "priority": 9,
        "researched": researched, "missing_fields": ["all"], "owner": None, "notes": "",
    }]), encoding="utf-8")


def test_a10_an_unresearched_backlog_row_naming_a_missing_entity_is_informational(root: Path) -> None:
    _add_coverage_row(root, researched="none")
    findings = _validate(root)
    assert v.errors(findings) == [], [str(f) for f in v.errors(findings)]
    info = _findings(findings, "coverage-not-yet-researched")
    assert len(info) >= 1
    assert all(finding.level == v.INFO for finding in info)
    assert not _findings(findings, "dangling-reference")


@pytest.mark.parametrize("researched", ["partial", "full"])
def test_a10_a_row_claiming_research_for_a_missing_entity_is_still_an_error(root: Path, researched: str) -> None:
    _add_coverage_row(root, researched=researched)
    findings = _validate(root)
    dangling = _findings(findings, "dangling-reference")
    assert dangling, f'researched={researched!r} naming a missing entity must still error'
    assert all(finding.level == v.ERROR for finding in dangling)
    assert not _findings(findings, "coverage-not-yet-researched")


def test_a10_a_backlog_row_naming_an_existing_entity_never_gets_an_info_note(root: Path) -> None:
    """Once an entity exists, its backlog row is ordinary — no info noise."""
    _mutate(root, "coverage/fixture.json", lambda rows: rows[0].__setitem__("researched", "none"))
    findings = _validate(root)
    assert not _findings(findings, "coverage-not-yet-researched")
    assert not _findings(findings, "dangling-reference")


# ---------------------------------------------------------------------------
# Validator defect (b): a derived field is reported once, under its own rule.
# ---------------------------------------------------------------------------

def test_a1_an_authored_derived_field_is_not_also_a_dangling_reference(root: Path) -> None:
    """`detector.document_ids` is derived (A1): authoring it warns once, and
    a target that does not exist must not *also* surface as a dangling
    reference — the build ignores the field's contents entirely."""
    _mutate(root, "detectors/demo-far-detector.json",
            lambda r: r.__setitem__("document_ids", ["document:does-not-exist"]))
    findings = _validate(root)
    derived = _findings(findings, "derived-field")
    assert any(f.entity_id == "detector:demo-far-detector" and "document_ids" in f.pointer
              for f in derived)
    assert not any("document:does-not-exist" in f.message for f in findings
                  if f.rule == "dangling-reference")


def test_a1_a_derived_field_naming_a_real_entity_is_still_only_a_warning(root: Path) -> None:
    """Even when the named entity *does* exist, the field stays derived-only:
    no dangling-reference, no reference-type-mismatch noise from it either."""
    _mutate(root, "detectors/demo-far-detector.json",
            lambda r: r.__setitem__("document_ids", ["document:demo-tdr"]))
    findings = _validate(root)
    assert v.errors(findings) == [], [str(f) for f in v.errors(findings)]
    assert _findings(findings, "derived-field")


# ---------------------------------------------------------------------------
# Validator defect (c): legitimate Appendix A spec keys on accelerators.
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("key, dimension, value, display", [
    ("integrated_luminosity", "integrated_luminosity", 1000, "1000 fb^-1"),
    ("design_luminosity", "luminosity", 6e35, "6e35 cm^-2 s^-1"),
])
def test_a21_appendix_a_luminosity_keys_are_recognised(root: Path, key: str, dimension: str,
                                                       value: float, display: str) -> None:
    def edit(r: dict) -> None:
        r["specs"][key] = {
            "value": value, "unit": "fb^-1" if dimension == "integrated_luminosity" else "cm^-2 s^-1",
            "dimension": dimension, "display": display, "sources": ["src:demo-lab-site"],
            "verified_at": "2026-09-16", "confidence": "verified", "note": "",
        }
    _mutate(root, "accelerators/demo-synchrotron.json", edit)
    findings = _validate(root)
    assert not _findings(findings, "unknown-spec-key")


def test_a21_collision_scheme_is_a_recognised_sourced_string(root: Path) -> None:
    def edit(r: dict) -> None:
        r["specs"]["collision_scheme"] = {
            "value": "nano-beam scheme", "sources": ["src:demo-lab-site"],
            "verified_at": "2026-09-16", "confidence": "verified", "note": "",
        }
    _mutate(root, "accelerators/demo-synchrotron.json", edit)
    findings = _validate(root)
    assert not _findings(findings, "unknown-spec-key")
    assert not _findings(findings, "spec-key-dimension")


# ---------------------------------------------------------------------------
# Validator defect (d): every citation path feeds the A22 "uncited" check.
# ---------------------------------------------------------------------------

_EXTRA_SOURCE_ID = "src:demo-extra-citation-target"


def _add_uncited_source(root: Path) -> None:
    """A brand-new source nothing in the fixture cites yet."""
    (root / "sources" / "demo-extra-citation-target.json").write_text(json.dumps({
        "id": _EXTRA_SOURCE_ID, "type": "src", "source_type": "secondary",
        "rank": 12, "title": "An extra source used only to test citation paths",
        "publisher": "", "url": "https://example.org/demo-extra", "accessed": "2026-09-16",
        "date": "2026", "excerpt": "", "retrieval": "partial",
        "link_check": {"last_checked": None, "http_status": None, "redirect": None},
    }), encoding="utf-8")


@pytest.mark.parametrize("relative, edit", [
    ("experiments/demo.json",
     lambda r: r["intervals"][0].__setitem__("sources", [_EXTRA_SOURCE_ID])),
    ("experiments/demo.json",
     lambda r: r["key_specs"][0]["quantity"].__setitem__("sources", [_EXTRA_SOURCE_ID])),
    ("institutions/demo-lab.json",
     lambda r: r["coordinates"].__setitem__("sources", [_EXTRA_SOURCE_ID])),
    ("detectors/demo-far-detector.json",
     lambda r: r["placements"][0].__setitem__("sources", [_EXTRA_SOURCE_ID])),
    ("collaborations/demo.json",
     lambda r: r["leadership"][0].__setitem__("sources", [_EXTRA_SOURCE_ID])),
    ("memberships/demo.json",
     lambda r: r["members"][0].__setitem__("sources", [_EXTRA_SOURCE_ID])),
    ("results/demo-oscillation-observation-2020.json",
     lambda r: r["claim"].__setitem__("sources", [_EXTRA_SOURCE_ID])),
    ("experiments/demo.json",
     lambda r: r["facility_roles"][0].__setitem__("sources", [_EXTRA_SOURCE_ID])),
    ("beamlines/demo-beam.json",
     lambda r: r["baselines"][0].__setitem__("sources", [_EXTRA_SOURCE_ID])),
    ("experiments/demo.json",
     lambda r: r["lineage"].append({"experiment_id": "experiment:demo", "relation": "same_program",
                                    "sources": [_EXTRA_SOURCE_ID]})),
], ids=["interval", "quantity", "coordinates", "placement", "leadership", "membership-row", "claim",
        "facility-role", "baseline", "lineage-row"])
def test_a22_every_citation_path_marks_a_source_as_cited(root: Path, relative: str,
                                                         edit: Callable[[dict], None]) -> None:
    """A brand-new, otherwise-uncited source is cited through each provenance
    shape in turn; each one must silence `uncited-source` for it, proving the
    A22 traversal reaches every one of these shapes without a special case."""
    _add_uncited_source(root)
    baseline = _findings(_validate(root), "uncited-source")
    assert any(f.entity_id == _EXTRA_SOURCE_ID for f in baseline), \
        f"{_EXTRA_SOURCE_ID} must start out uncited for this test to mean anything"
    _mutate(root, relative, edit)
    findings = _findings(_validate(root), "uncited-source")
    assert not any(f.entity_id == _EXTRA_SOURCE_ID for f in findings)


# ---------------------------------------------------------------------------
# Validator defect (e): the CLI exit code.
# ---------------------------------------------------------------------------

def test_cli_exits_non_zero_when_there_are_errors(root: Path) -> None:
    _dangling_reference(root)
    assert v.main(["--data", str(root)]) == 1


def test_cli_strict_mode_fails_on_warnings_alone(root: Path) -> None:
    _mutate(root, "experiments/demo.json",
            lambda r: r["intervals"].append({
                "label": "gap-warning", "status": "active", "kind": "lifecycle",
                "start": None, "end": None, "sources": ["src:demo-experiment-site"],
                "verified_at": "2026-09-16", "confidence": "verified", "note": "",
            }))
    assert v.main(["--data", str(root)]) == 0
    assert v.main(["--data", str(root), "--strict"]) == 1


# ---------------------------------------------------------------------------
# Second review wave, against the live research data (four more defects).
# ---------------------------------------------------------------------------

# --- (1) A10's amended reading: status vs. a terminal interval already
#     reached, not the raw (and by then necessarily absent) derived state. ---

def _add_terminal_interval(r: dict, *, start: str = "2020", end: str | None = "2020",
                           confidence: str = "verified", note: str = "") -> None:
    r["intervals"].append({
        "label": "decommissioned", "status": "decommissioned", "kind": "lifecycle",
        "start": start, "end": end, "sources": ["src:demo-experiment-site"],
        "verified_at": "2026-09-16", "confidence": confidence, "note": note,
    })


def test_a10_status_matches_a_terminal_interval_already_reached(root: Path) -> None:
    """A3: the existence hull ends at the terminal interval's start, so
    `state_at` at the build date legitimately answers "absent" (None) for a
    decommissioned entity.  A10 must compare `status` against the terminal
    interval's own status in that case, not against that `None`."""
    def edit(r: dict) -> None:
        _add_terminal_interval(r)
        r["status"] = "decommissioned"
    _mutate(root, "experiments/demo.json", edit)
    findings = _validate(root)
    assert not _findings(findings, "status-not-derived-state")


def test_a10_status_still_errors_when_it_disagrees_with_the_reached_terminal_status(root: Path) -> None:
    def edit(r: dict) -> None:
        _add_terminal_interval(r)
        # `status` left at "active": wrong once the terminal event has passed.
    _mutate(root, "experiments/demo.json", edit)
    findings = _validate(root)
    matches = _findings(findings, "status-not-derived-state")
    assert matches and all(finding.level == v.ERROR for finding in matches)
    assert any("decommissioned" in finding.message for finding in matches)


def test_a10_a_future_terminal_interval_does_not_yet_override_the_derived_state(root: Path) -> None:
    """A terminal interval whose start has not happened yet (relative to the
    build date) must not pre-empt A10's comparison — `status` is still
    checked against the ordinary current derived state."""
    def edit(r: dict) -> None:
        _add_terminal_interval(r, start="2030", end=None, confidence="uncertain",
                               note="future decommissioning; exact date not yet fixed")
        r["status"] = "decommissioned"
    _mutate(root, "experiments/demo.json", edit)
    findings = _validate(root)
    matches = _findings(findings, "status-not-derived-state")
    assert matches, ("a not-yet-reached terminal interval must not excuse `status` from matching "
                     "the ordinary derived state")


# --- (2) display_magnitude's parsing bugs, at the validator level (the unit
#     tests for the function itself live in test_atlas_schema.py). ---

def test_a21_display_parsing_fix_stops_flagging_correct_data(root: Path) -> None:
    def edit(r: dict) -> None:
        r["specs"]["circumference"]["value"] = 3300
        r["specs"]["circumference"]["unit"] = "m"
        r["specs"]["circumference"]["display"] = "3 300 m"       # space-grouped thousands
    _mutate(root, "accelerators/demo-synchrotron.json", edit)
    findings = _validate(root)
    assert not _findings(findings, "display-value-mismatch")
    assert not _findings(findings, "display-value-drift")


def test_a21_display_parsing_still_catches_a_real_mismatch(root: Path) -> None:
    """The fix must not turn the check into a no-op: a display that genuinely
    disagrees with `value`, once correctly parsed, still errors."""
    def edit(r: dict) -> None:
        r["specs"]["circumference"]["value"] = 3300
        r["specs"]["circumference"]["unit"] = "m"
        r["specs"]["circumference"]["display"] = "330 000 m"     # a real factor-100 disagreement
    _mutate(root, "accelerators/demo-synchrotron.json", edit)
    findings = _validate(root)
    matches = _findings(findings, "display-value-mismatch")
    assert matches and all(finding.level == v.ERROR for finding in matches)


# --- (3) `part_of` excuses a chapter/volume from sharing its container's DOI. ---

def test_a20_duplicate_source_url_still_errors_without_part_of(root: Path) -> None:
    _mutate(root, "sources/demo-result-paper.json",
            lambda r: r["reference"].__setitem__("doi", "10.0000/demo-tdr"))
    findings = _validate(root)
    matches = _findings(findings, "duplicate-source-url")
    assert matches and all(finding.level == v.ERROR for finding in matches)


def test_a20_part_of_excuses_a_shared_doi_from_its_container(root: Path) -> None:
    def edit(r: dict) -> None:
        r["reference"]["doi"] = "10.0000/demo-tdr"
        r["part_of"] = "src:demo-tdr"
    _mutate(root, "sources/demo-result-paper.json", edit)
    findings = _validate(root)
    assert not _findings(findings, "duplicate-source-url")


def test_a20_part_of_pointing_nowhere_is_still_a_dangling_reference(root: Path) -> None:
    _mutate(root, "sources/demo-result-paper.json",
            lambda r: r.__setitem__("part_of", "src:does-not-exist"))
    findings = _validate(root)
    assert _findings(findings, "dangling-reference")


# --- (3b) URL normalisation keeps the query string: two distinct API
#     queries (or geocoder lookups) must never collapse into one "duplicate"
#     — that would corrupt provenance if anyone acted on the finding. ---

def _add_source(root: Path, slug: str, url: str, *, doi: str | None = None) -> None:
    payload = {
        "id": f"src:{slug}", "type": "src", "source_type": "secondary", "rank": 12,
        "title": slug, "publisher": "", "url": url, "accessed": "2026-09-16",
        "date": "2026", "excerpt": "", "retrieval": "partial",
        "link_check": {"last_checked": None, "http_status": None, "redirect": None},
    }
    if doi is not None:
        payload["reference"] = {"doi": doi}
    (root / "sources" / f"{slug}.json").write_text(json.dumps(payload), encoding="utf-8")


def test_a20_inspire_api_queries_differing_only_in_query_string_are_not_duplicates(root: Path) -> None:
    """The exact scenario that made this dangerous rather than merely noisy:
    folding the query string away would have proposed merging eleven
    distinct INSPIRE searches into one source record."""
    _add_source(root, "inspire-query-t2k", "https://inspirehep.net/api/literature?q=t2k")
    _add_source(root, "inspire-query-dune", "https://inspirehep.net/api/literature?q=dune")
    findings = _validate(root)
    assert not _findings(findings, "duplicate-source-url")


def test_a20_geocoder_lookups_differing_only_in_query_string_are_not_duplicates(root: Path) -> None:
    _add_source(root, "geocoder-fermilab", "https://nominatim.openstreetmap.org/search?q=Fermilab")
    _add_source(root, "geocoder-cern", "https://nominatim.openstreetmap.org/search?q=CERN+Meyrin")
    findings = _validate(root)
    assert not _findings(findings, "duplicate-source-url")


def test_a20_url_normalisation_drops_the_fragment_and_utm_params_but_keeps_the_query(root: Path) -> None:
    _add_source(root, "tracked-a",
                "https://Home.CERN/science/accelerators/lep/?utm_source=x&utm_campaign=y#history")
    _add_source(root, "tracked-b", "https://home.cern/science/accelerators/lep/")
    findings = _validate(root)
    matches = _findings(findings, "duplicate-source-url")
    assert {"src:tracked-a", "src:tracked-b"} <= {finding.entity_id for finding in matches}


def test_a20_url_normalisation_keeps_a_real_query_string_difference_apart(root: Path) -> None:
    """The fix must not become a no-op either: the exact same query string,
    not merely the same host and path, is still a duplicate."""
    _add_source(root, "same-query-a", "https://inspirehep.net/api/literature?q=t2k")
    _add_source(root, "same-query-b", "https://INSPIREHEP.NET/api/literature?q=t2k")
    findings = _validate(root)
    matches = _findings(findings, "duplicate-source-url")
    assert {"src:same-query-a", "src:same-query-b"} <= {finding.entity_id for finding in matches}


def test_a20_part_of_is_the_intended_way_to_cite_a_chapter_of_a_shared_doi(root: Path) -> None:
    """The orchestrator's own dedup pass keeps the whole-document record and
    points a chapter-level record at it with `part_of` — confirm that shape
    validates cleanly end to end, not just that the pair is excused."""
    _add_source(root, "book-whole-document", "https://doi.org/10.0000/demo-book",
               doi="10.0000/demo-book")
    (root / "sources" / "book-chapter.json").write_text(json.dumps({
        "id": "src:book-chapter", "type": "src", "source_type": "secondary", "rank": 12,
        "title": "Chapter 1", "publisher": "", "url": "https://doi.org/10.0000/demo-book",
        "part_of": "src:book-whole-document", "reference": {"doi": "10.0000/demo-book"},
        "accessed": "2026-09-16", "date": "2026", "excerpt": "", "retrieval": "partial",
        "link_check": {"last_checked": None, "http_status": None, "redirect": None},
    }), encoding="utf-8")
    findings = _validate(root)
    assert not _findings(findings, "duplicate-source-url")
    assert not _findings(findings, "dangling-reference")


# --- (4) alias-equals-name says what to do about it. ---

def test_alias_equals_name_message_tells_the_author_what_to_do(root: Path) -> None:
    _mutate(root, "experiments/demo.json", lambda r: r["aliases"].append("Demo Experiment"))
    findings = _validate(root)
    matches = _findings(findings, "alias-equals-name")
    assert matches
    assert all("remove this alias" in finding.message
               and "case or punctuation" in finding.message for finding in matches)


# ---------------------------------------------------------------------------
# Third review wave, against real research-data volume (two more defects).
# ---------------------------------------------------------------------------

# --- (1) A3 supersedes §4: a terminal interval's `end` is optional; only an
#     `end` earlier than `start` is an error. ---

def test_a3_a_terminal_interval_with_no_end_is_not_an_error(root: Path) -> None:
    """The LEP detectors' `completed` event in November 2000 has no `end`,
    and A3 says that is fine: "Terminal statuses are events: `end` is
    optional." The withdrawn §4 sentence required one; it must not fire."""
    def edit(r: dict) -> None:
        r["intervals"].append({
            "label": "completed", "status": "completed", "kind": "lifecycle",
            "start": "2020", "end": None, "sources": ["src:demo-experiment-site"],
            "verified_at": "2026-09-16", "confidence": "verified", "note": "",
        })
    _mutate(root, "experiments/demo.json", edit)
    findings = _validate(root)
    assert not _findings(findings, "terminal-interval-without-end")
    assert "terminal-interval-without-end" not in {finding.rule for finding in findings}


def test_a3_a_terminal_intervals_end_before_its_start_is_still_an_error(root: Path) -> None:
    """A3's actual requirement — `end`, when given, must not precede
    `start` — must still be enforced, just under the general rule that
    already exists for every interval."""
    def edit(r: dict) -> None:
        r["intervals"].append({
            "label": "completed", "status": "completed", "kind": "lifecycle",
            "start": "2020", "end": "2015", "sources": ["src:demo-experiment-site"],
            "verified_at": "2026-09-16", "confidence": "verified", "note": "",
        })
    _mutate(root, "experiments/demo.json", edit)
    findings = _validate(root)
    matches = _findings(findings, "interval-end-before-start")
    assert matches and all(finding.level == v.ERROR for finding in matches)


def test_terminal_interval_without_end_rule_no_longer_exists() -> None:
    """The rule itself is gone, not merely silenced by an excuse clause."""
    source = Path(v.__file__).read_text(encoding="utf-8")
    assert "terminal-interval-without-end" not in source


# --- (2) duplicate-name: name-vs-name real, alias-vs-alias only
#     informational, short aliases (initialisms) ignored entirely. ---

def _write_institution(root: Path, slug: str, name: str, aliases: list[str]) -> None:
    template = _read(root, "institutions/demo-lab.json")
    template.update(id=f"institution:{slug}", name=name, aliases=aliases,
                    external={}, facility_id=None)
    _write(root, f"institutions/{slug}.json", template)


def test_a20_short_acronym_aliases_are_ignored_entirely(root: Path) -> None:
    """"CU" is shared by Chulalongkorn, Columbia and Cornell in the real
    data; none of that is a real duplicate, and it must not even be an
    informational finding."""
    _write_institution(root, "columbia-test", "Columbia Test University", ["CU"])
    _write_institution(root, "cornell-test", "Cornell Test University", ["CU"])
    _write_institution(root, "chulalongkorn-test", "Chulalongkorn Test University", ["CU"])
    findings = _validate(root)
    assert not _findings(findings, "duplicate-name")
    assert not _findings(findings, "duplicate-alias-across-records")


def test_a20_name_vs_name_collision_is_still_an_error(root: Path) -> None:
    _write_institution(root, "iowa-state-a", "Duplicate State University", [])
    _write_institution(root, "iowa-state-b", "Duplicate State University", [])
    findings = _validate(root)
    matches = _findings(findings, "duplicate-name")
    assert matches and all(finding.level == v.ERROR for finding in matches)


def test_a20_name_vs_long_alias_collision_is_still_an_error(root: Path) -> None:
    """"Super-K" duplicating "Super-Kamiokande": a long alias that is
    literally another record's name is exactly the kind of collision A20
    means to keep catching."""
    _write_institution(root, "superk-real", "Super-Kamiokande Test Institute", [])
    _write_institution(root, "superk-impostor", "An Unrelated Institute",
                        ["Super-Kamiokande Test Institute"])
    findings = _validate(root)
    matches = _findings(findings, "duplicate-name")
    assert matches and all(finding.level == v.ERROR for finding in matches)
    assert any(finding.entity_id == "institution:superk-impostor" for finding in matches)


def test_a20_long_alias_vs_long_alias_only_is_informational(root: Path) -> None:
    """Two records that merely share a long shorthand — neither's own
    name — is not build-failing; it is a note for a human to check."""
    _write_institution(root, "alias-holder-a", "Alias Holder Institute A", ["Shorthandalias"])
    _write_institution(root, "alias-holder-b", "Alias Holder Institute B", ["Shorthandalias"])
    findings = _validate(root)
    assert not _findings(findings, "duplicate-name")
    matches = _findings(findings, "duplicate-alias-across-records")
    assert matches and all(finding.level == v.INFO for finding in matches)


def test_a20_distinct_from_excuses_a_genuine_name_collision(root: Path) -> None:
    def edit(a: dict) -> None:
        a["distinct_from"] = ["institution:iowa-state-b"]

    def edit_b(b: dict) -> None:
        b["distinct_from"] = ["institution:iowa-state-a"]

    _write_institution(root, "iowa-state-a", "Distinct State University", [])
    _write_institution(root, "iowa-state-b", "Distinct State University", [])
    _mutate(root, "institutions/iowa-state-a.json", edit)
    _mutate(root, "institutions/iowa-state-b.json", edit_b)
    findings = _validate(root)
    assert not _findings(findings, "duplicate-name")


# ---------------------------------------------------------------------------
# Fourth review wave: A12 active-before-construction, refined against real
# multi-phase histories (a relocated/rebuilt detector, a lab founded before
# its first accelerator broke ground).
# ---------------------------------------------------------------------------

def test_a12_active_before_construction_is_still_only_a_warning(root: Path) -> None:
    def edit(r: dict) -> None:
        r["intervals"] = [
            {"label": "premature", "status": "active", "kind": "lifecycle",
             "start": "2000", "end": "2001", "sources": ["src:demo-lab-site"],
             "verified_at": "2026-09-16", "confidence": "verified", "note": ""},
            {"label": "built", "status": "construction", "kind": "lifecycle",
             "start": "2005", "end": "2008", "sources": ["src:demo-lab-site"],
             "verified_at": "2026-09-16", "confidence": "verified", "note": ""},
        ]
    _mutate(root, "accelerators/demo-synchrotron.json", edit)
    findings = _validate(root)
    matches = _findings(findings, "active-before-construction")
    assert matches and all(finding.level == v.WARNING for finding in matches)
    assert any("relocated" in finding.message for finding in matches)


def test_a12_is_exempted_for_a_detector_relocated_across_multiple_placements(root: Path) -> None:
    """`detector:icarus-t600`'s real shape: active at the first site, a fresh
    `construction` interval for the rebuild at a second site.  A2's own
    `placements` model exists precisely to express this; it must not warn."""
    def edit(r: dict) -> None:
        r["intervals"] = [
            {"label": "operation at site A", "status": "active", "kind": "lifecycle",
             "start": "2010", "end": "2013", "sources": ["src:demo-tdr"],
             "verified_at": "2026-09-16", "confidence": "verified", "note": ""},
            {"label": "rebuild at site B", "status": "construction", "kind": "lifecycle",
             "start": "2017", "end": "2020", "sources": ["src:demo-tdr"],
             "verified_at": "2026-09-16", "confidence": "verified", "note": ""},
        ]
        r["placements"] = [
            {"site_id": "site:demo-lab-campus", "role": "prototype", "start": "2010", "end": "2013",
             "sources": ["src:demo-tdr"], "verified_at": "2026-09-16", "confidence": "verified", "note": ""},
            {"site_id": "site:demo-far-cavern", "role": "main", "start": "2017", "end": None,
             "sources": ["src:demo-tdr"], "verified_at": "2026-09-16", "confidence": "verified", "note": ""},
        ]
    _mutate(root, "detectors/demo-far-detector.json", edit)
    findings = _validate(root)
    assert not _findings(findings, "active-before-construction")


def test_a12_is_exempted_when_a_later_active_interval_follows_construction(root: Path) -> None:
    """Even with only one site, an entity that operates, is upgraded
    (a fresh `construction` interval), and operates again is not the
    "shown running before it was built" mistake this rule targets: not
    *every* `active` start precedes the `construction` start."""
    def edit(r: dict) -> None:
        r["intervals"] = [
            {"label": "first run", "status": "active", "kind": "lifecycle",
             "start": "2000", "end": "2009", "sources": ["src:demo-lab-site"],
             "verified_at": "2026-09-16", "confidence": "verified", "note": ""},
            {"label": "upgrade", "status": "construction", "kind": "lifecycle",
             "start": "2010", "end": "2011", "sources": ["src:demo-lab-site"],
             "verified_at": "2026-09-16", "confidence": "verified", "note": ""},
            {"label": "second run", "status": "active", "kind": "lifecycle",
             "start": "2012", "end": None, "sources": ["src:demo-lab-site"],
             "verified_at": "2026-09-16", "confidence": "verified", "note": ""},
        ]
    _mutate(root, "accelerators/demo-synchrotron.json", edit)
    findings = _validate(root)
    assert not _findings(findings, "active-before-construction")


def test_a12_a_single_placement_detector_is_not_exempted(root: Path) -> None:
    """The relocation exemption is for *more than one* placement; a detector
    with just one still gets the ordinary check."""
    def edit(r: dict) -> None:
        r["intervals"] = [
            {"label": "premature", "status": "active", "kind": "lifecycle",
             "start": "2000", "end": "2001", "sources": ["src:demo-tdr"],
             "verified_at": "2026-09-16", "confidence": "verified", "note": ""},
            {"label": "built", "status": "construction", "kind": "lifecycle",
             "start": "2005", "end": "2008", "sources": ["src:demo-tdr"],
             "verified_at": "2026-09-16", "confidence": "verified", "note": ""},
        ]
        # exactly one placement: the fixture's existing single row.
        assert len(r["placements"]) == 1
    _mutate(root, "detectors/demo-far-detector.json", edit)
    findings = _validate(root)
    matches = _findings(findings, "active-before-construction")
    assert matches and all(finding.level == v.WARNING for finding in matches)


# ---------------------------------------------------------------------------
# A25 — the local-map geometry layer (docs/HEP_ATLAS_GEOMETRY.md §2)
#
# One mutation per rule, against the fixture map (`maps/demo-lab.json`) and its
# four features: a derived ring with a passing length check, an ODbL building
# footprint traced from OpenStreetMap, a surveyed beam axis and an inferred
# direction line aimed at the fixture far site.
# ---------------------------------------------------------------------------

RING = "geometry/demo-synchrotron-ring.json"
HALL = "geometry/demo-target-hall.json"
AXIS = "geometry/demo-beam-axis.json"
DIRECTION = "geometry/demo-beam-direction.json"
MAP = "maps/demo-lab.json"


def _geojson_ring_not_closed(root: Path) -> None:
    """Drop the repeated first position of a polygon ring."""
    _mutate(root, HALL, lambda r: r["geometry"]["value"]["coordinates"][0].pop())


def _geojson_unknown_type(root: Path) -> None:
    _mutate(root, RING, lambda r: r["geometry"]["value"].__setitem__("type", "GeometryCollection"))


def _geojson_coordinate_out_of_range(root: Path) -> None:
    _mutate(root, AXIS, lambda r: r["geometry"]["value"]["coordinates"][0].__setitem__(0, 999.0))


def _unknown_level(root: Path) -> None:
    _mutate(root, RING, lambda r: r.__setitem__("level_id", "mezzanine"))


def _unknown_map(root: Path) -> None:
    _mutate(root, RING, lambda r: r.__setitem__("map_id", "map:does-not-exist"))


def _out_of_extent(root: Path) -> None:
    """Move one vertex 300 km away: past the 60 km a local map may cover."""
    def edit(record: dict) -> None:
        record["geometry"]["value"]["coordinates"][0] = [-91.5, 44.5]
    _mutate(root, AXIS, edit)


def _out_of_extent_warning(root: Path) -> None:
    """Move one vertex past 3 x extent_m (9 km) but inside the 60 km limit."""
    def edit(record: dict) -> None:
        record["geometry"]["value"]["coordinates"][0] = [-88.252, 41.95]
    _mutate(root, AXIS, edit)


def _failing_length_check(root: Path) -> None:
    """Claim a 5 km circumference for a ring that measures 3.3 km."""
    _mutate(root, RING, lambda r: r["checks"][0]["expected"].update(
        {"value": 5.0, "display": "5 km"}))


def _unmeasurable_check(root: Path) -> None:
    """Ask a LineString for its area."""
    def edit(record: dict) -> None:
        record["checks"][0]["kind"] = "area"
        record["checks"][0]["expected"] = {
            "value": 1.0, "unit": "km^2", "dimension": "area", "display": "1 km^2",
            "approx": False}
    _mutate(root, RING, edit)


def _ring_without_length_check(root: Path) -> None:
    _mutate(root, RING, lambda r: r.__setitem__("checks", []))


def _verified_without_evidence(root: Path) -> None:
    """A georeferenced shape calling itself verified with no passing check."""
    def edit(record: dict) -> None:
        record["representation"] = "georeferenced"
        record["method"] = "Traced from the laboratory's own GIS export, georeferenced " \
                           "against three surveyed control points."
    _mutate(root, AXIS, edit)


def _verified_on_openstreetmap_alone(root: Path) -> None:
    """OpenStreetMap is rank 11; on its own it can never reach `verified`."""
    def edit(record: dict) -> None:
        record["geometry"]["confidence"] = "verified"
        record["geometry"]["note"] = ""
    _mutate(root, HALL, edit)


def _derived_from_a_coarse_anchor(root: Path) -> None:
    """Claim 50 m accuracy for a shape derived from a 100 m campus point."""
    _mutate(root, RING, lambda r: r.__setitem__("accuracy_m", 50))


def _representation_schematic(root: Path) -> None:
    _mutate(root, RING, lambda r: r.__setitem__("representation", "schematic"))


def _derived_without_method(root: Path) -> None:
    _mutate(root, RING, lambda r: r.__setitem__("method", ""))


def _osm_shape_without_its_elements(root: Path) -> None:
    _mutate(root, HALL, lambda r: r.__setitem__("osm", None))


def _osm_shape_without_its_licence(root: Path) -> None:
    _mutate(root, HALL, lambda r: r.__setitem__("license", None))


def _missing_accuracy(root: Path) -> None:
    _mutate(root, HALL, lambda r: r.__setitem__("accuracy_m", None))


def _entity_type_not_allowed(root: Path) -> None:
    _mutate(root, RING, lambda r: r.__setitem__("entity_id", "collaboration:demo"))


def _feature_that_needs_an_entity_has_none(root: Path) -> None:
    _mutate(root, RING, lambda r: r.__setitem__("entity_id", None))


def _azimuth_mismatch(root: Path) -> None:
    """Swing the inferred direction line 20 degrees off the far site."""
    def edit(record: dict) -> None:
        start = record["geometry"]["value"]["coordinates"][0]
        record["geometry"]["value"]["coordinates"][1] = [start[0] - 0.02, start[1] - 0.02]
    _mutate(root, DIRECTION, edit)


def _valid_end_before_start(root: Path) -> None:
    _mutate(root, HALL, lambda r: r.__setitem__("valid", {"start": "1999", "end": "1990"}))


def _duplicate_shape(root: Path) -> None:
    """Give the beam axis the direction line's exact coordinates."""
    def edit(root_path: Path) -> None:
        direction = _read(root_path, DIRECTION)
        axis = _read(root_path, AXIS)
        axis["geometry"]["value"] = direction["geometry"]["value"]
        _write(root_path, AXIS, axis)
    edit(root)


def _unlocated_and_drawn(root: Path) -> None:
    """The building depicts the very experiment the map lists as unlocated."""
    _mutate(root, HALL, lambda r: r.__setitem__("entity_id", "experiment:demo"))


def _unlocated_without_a_backlog(root: Path) -> None:
    _mutate(root, MAP, lambda r: r["unlocated"][0].__setitem__("backlog", ""))


def _unlocated_without_sources(root: Path) -> None:
    _mutate(root, MAP, lambda r: r["unlocated"][0].__setitem__("sources", []))


def _extent_out_of_bounds(root: Path) -> None:
    _mutate(root, MAP, lambda r: r.__setitem__("extent_m", 120_000))


def _duplicate_level_id(root: Path) -> None:
    def edit(record: dict) -> None:
        record["levels"].append({"id": "surface", "name": "Surface again",
                                 "kind": "surface", "depth_m": None, "note": ""})
    _mutate(root, MAP, edit)


def _unknown_level_kind(root: Path) -> None:
    _mutate(root, MAP, lambda r: r["levels"][1].__setitem__("kind", "basement"))


def _map_facility_does_not_resolve(root: Path) -> None:
    _mutate(root, MAP, lambda r: r.__setitem__("facility_id", "facility:does-not-exist"))


def _map_site_does_not_resolve(root: Path) -> None:
    _mutate(root, MAP, lambda r: r.__setitem__("site_ids", ["site:does-not-exist"]))


def _site_listed_on_two_maps(root: Path) -> None:
    """A second map of the same campus claiming a site the first already covers."""
    annex = _read(root, MAP)
    annex["id"] = "map:demo-lab-annex"
    annex["name"] = "Demo Laboratory \u2014 annex campus"
    annex["unlocated"] = []
    _write(root, "maps/demo-lab-annex.json", annex)


def _map_centre_far_from_the_primary_site(root: Path) -> None:
    _mutate(root, MAP, lambda r: r["center"].__setitem__("lat", 42.5))


def _accelerator_neither_drawn_nor_unlocated(root: Path) -> None:
    """Delete the ring: the synchrotron is then unaccounted for."""
    (root / RING).unlink()


def _geometry_value_without_a_locator(root: Path) -> None:
    def edit(record: dict) -> None:
        record["geometry"]["locator"] = ""
        record["geometry"]["quote"] = ""
    _mutate(root, AXIS, edit)


GEOMETRY_MUTATION_CASES: tuple[tuple[str, Callable[[Path], None], str, str], ...] = (
    ("polygon ring not closed", _geojson_ring_not_closed, "geometry-geojson-invalid", v.ERROR),
    ("geometry type not allowed", _geojson_unknown_type, "geometry-geojson-invalid", v.ERROR),
    ("coordinate out of range", _geojson_coordinate_out_of_range,
     "geometry-geojson-invalid", v.ERROR),
    ("level the map does not have", _unknown_level, "geometry-unknown-level", v.ERROR),
    ("map that does not exist", _unknown_map, "geometry-unknown-map", v.ERROR),
    ("vertex beyond the 60 km limit", _out_of_extent, "geometry-out-of-extent", v.ERROR),
    ("vertex beyond 3x the extent", _out_of_extent_warning,
     "geometry-out-of-extent", v.WARNING),
    ("length check disagrees with the shape", _failing_length_check,
     "geometry-check-failed", v.ERROR),
    ("area check on a line", _unmeasurable_check, "geometry-check-unmeasurable", v.ERROR),
    ("ring with no length check", _ring_without_length_check,
     "ring-without-length-check", v.WARNING),
    ("verified without surveyed or a passing check", _verified_without_evidence,
     "geometry-confidence", v.ERROR),
    ("verified on OpenStreetMap alone", _verified_on_openstreetmap_alone,
     "geometry-confidence", v.ERROR),
    ("derived from a coarser anchor", _derived_from_a_coarse_anchor,
     "geometry-derived-from-coarse-anchor", v.ERROR),
    ("representation schematic", _representation_schematic,
     "geometry-representation", v.ERROR),
    ("derived without a method", _derived_without_method, "geometry-representation", v.ERROR),
    ("OSM shape without its element ids", _osm_shape_without_its_elements,
     "geometry-representation", v.ERROR),
    ("OSM shape without its licence", _osm_shape_without_its_licence,
     "geometry-representation", v.ERROR),
    ("accuracy missing", _missing_accuracy, "geometry-accuracy", v.ERROR),
    ("entity type a feature may not depict", _entity_type_not_allowed,
     "geometry-entity-type", v.ERROR),
    ("ring with no entity", _feature_that_needs_an_entity_has_none,
     "geometry-entity-type", v.ERROR),
    ("direction line off the far site", _azimuth_mismatch,
     "geometry-direction-azimuth", v.ERROR),
    ("shape valid end before start", _valid_end_before_start, "geometry-valid-order", v.ERROR),
    ("two features with identical coordinates", _duplicate_shape,
     "geometry-duplicate-shape", v.WARNING),
    ("geometry value without a quote or locator", _geometry_value_without_a_locator,
     "claim-evidence-required", v.ERROR),
    ("unlocated entity also drawn", _unlocated_and_drawn, "map-unlocated-drawn", v.ERROR),
    ("unlocated without a backlog", _unlocated_without_a_backlog,
     "map-unlocated-unsourced", v.ERROR),
    ("unlocated without sources", _unlocated_without_sources,
     "map-unlocated-unsourced", v.ERROR),
    ("extent outside 500-60000 m", _extent_out_of_bounds, "map-extent", v.ERROR),
    ("duplicate level id", _duplicate_level_id, "map-level-duplicate", v.ERROR),
    ("level kind not in the vocabulary", _unknown_level_kind, "unknown-enum-value", v.ERROR),
    ("map facility does not resolve", _map_facility_does_not_resolve,
     "map-unknown-facility", v.ERROR),
    ("map site does not resolve", _map_site_does_not_resolve, "map-unknown-site", v.ERROR),
    ("site listed on two maps", _site_listed_on_two_maps, "map-site-elsewhere", v.ERROR),
    ("map centre far from the primary site", _map_centre_far_from_the_primary_site,
     "map-center-far", v.WARNING),
    ("accelerator neither drawn nor unlocated", _accelerator_neither_drawn_nor_unlocated,
     "map-entity-unaccounted", v.WARNING),
)


@pytest.mark.parametrize("name, mutate, rule, level", GEOMETRY_MUTATION_CASES,
                         ids=[case[0] for case in GEOMETRY_MUTATION_CASES])
def test_one_geometry_mutation_is_caught_under_its_rule(root: Path, name: str,
                                                        mutate: Callable[[Path], None],
                                                        rule: str, level: str) -> None:
    mutate(root)
    findings = _validate(root)
    matches = _findings(findings, rule)
    assert matches, f'{name!r}: expected rule {rule!r} to fire; got {[str(f) for f in findings]}'
    assert all(finding.level == level for finding in matches), \
        f'{name!r}: expected every {rule!r} finding at level {level!r}, got {[f.level for f in matches]}'


def test_the_failing_check_message_states_expected_measured_and_tolerance(root: Path) -> None:
    """A failing cross-check has to show its arithmetic, not just its verdict."""
    _failing_length_check(root)
    message = _findings(_validate(root), "geometry-check-failed")[0].message
    assert "expected" in message and "measured" in message and "tolerance" in message
    assert "5,000" in message or "5000" in message
    assert "3,300" in message or "3300" in message


def test_a_passing_check_is_silent(root: Path) -> None:
    """The fixture ring's 3.3 km circumference agrees with the shape."""
    assert _findings(_validate(root), "geometry-check-failed") == []


def test_openstreetmap_ranks_below_the_verified_bar() -> None:
    """A25: rank 11 is what stops OSM alone from making a value verified."""
    from hepgraph.atlas import schema

    assert schema.source_rank("openstreetmap") == 11
    assert schema.source_rank("openstreetmap") > schema.VERIFIED_MAX_RANK


def test_a_level_id_is_not_read_as_a_dangling_entity_reference(root: Path) -> None:
    """`geometry.level_id` names a level of its own map, not an atlas entity."""
    findings = _validate(root)
    assert _findings(findings, "unknown-id-prefix") == []
    assert _findings(findings, "dangling-reference") == []


def test_map_center_range_is_checked_but_its_kind_is_free(root: Path) -> None:
    """A map centre is a camera position: any Coordinates kind, in range."""
    _mutate(root, MAP, lambda r: r["center"].__setitem__("lat", 991.0))
    assert _findings(_validate(root), "coordinates-out-of-range")

    fresh = _read(root, MAP)
    fresh["center"]["lat"] = 41.8325
    fresh["center"]["kind"] = "approximate_region"
    _write(root, MAP, fresh)
    assert _findings(_validate(root), "unknown-enum-value") == []


def test_an_inferred_direction_needs_no_accuracy(root: Path) -> None:
    """A direction is not a structure; `accuracy_m` would be a fiction."""
    assert _read(root, DIRECTION)["accuracy_m"] is None
    assert _findings(_validate(root), "geometry-accuracy") == []


def test_a_direction_line_may_leave_the_map_extent(root: Path) -> None:
    """A far site is 1 300 km away; clipping is the browser's job, not a defect."""
    def edit(record: dict) -> None:
        record["geometry"]["value"]["coordinates"][1] = [-103.751, 44.352]
    _mutate(root, DIRECTION, edit)
    assert _findings(_validate(root), "geometry-out-of-extent") == []


def test_a_feature_standing_at_a_site_accounts_for_it(tmp_path):
    """A25: a detector footprint drawn with `site_id` set accounts for that
    site in the map-entity-unaccounted check; the site must not have to be
    listed as unlocated to silence a warning about something that is drawn."""
    from hepgraph.atlas import validate as _validate
    rows = [('geometry:x', {'entity_id': 'detector:demo-far-detector', 'site_id': 'site:demo-far-cavern'})]
    assert _validate._drawn_entities(rows) == {'detector:demo-far-detector', 'site:demo-far-cavern'}


def test_osm_derived_shape_needs_a_licence():
    """A25: a `derived` shape whose inputs are OpenStreetMap data (including a
    pre-A25 `geocoder` source published by OpenStreetMap) must carry the ODbL
    licence; the georeferenced-only check left a hole for those."""
    from hepgraph.atlas import validate as _validate
    assert _validate._is_osm_source({'source_type': 'openstreetmap'})
    assert _validate._is_osm_source({'source_type': 'geocoder', 'publisher': 'OpenStreetMap contributors / Nominatim', 'url': 'https://nominatim.openstreetmap.org/search'})
    assert not _validate._is_osm_source({'source_type': 'geocoder', 'publisher': 'Google', 'url': 'https://maps.example.com'})
    assert not _validate._is_osm_source(None)
