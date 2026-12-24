"""The appearance and muon panels of the sterile-neutrino plot (research batch R12),
and the import tool's reading of a contour listed as its two edges."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import atlas_measurements as am  # noqa: E402

MEASUREMENTS = ROOT / "data" / "atlas" / "measurements"


def points(panel):
    found = []
    for path in sorted(MEASUREMENTS.glob("*.json")):
        record = json.loads(path.read_text(encoding="utf-8"))
        if record["plot"] == "sterile-neutrinos":
            found += [(record, p) for p in record["points"] if p["panel"] == panel]
    return found


def drawn(panel):
    return [(r, p) for r, p in points(panel) if p.get("draw") is not False and not r["superseded_by"]]


def test_a_contour_listed_by_rows_is_read_as_its_two_edges():
    # x, y: one crossing in the first row, two in the next two, a missing stretch, two again
    body = b"9 1\n5 2\n9 2\n8 4\n2 4\n1 8\n7 8\n3 64\n4 64\n3 128\n4 128\n"
    segments, rows, thinned = am.table_segments(body, "1", "2", layout="edges")
    assert segments == [[[9, 1], [5, 2], [2, 4], [1, 8]], [[3, 64], [3, 128]],
                        [[9, 2], [8, 4], [7, 8]], [[4, 64], [4, 128]]]
    assert (rows, thinned) == (11, False)
    with pytest.raises(am.Rejected):
        am.table_segments(b"1 1\n2 1\n3 1\n1 2\n", "1", "2", layout="edges")
    with pytest.raises(am.Rejected):
        am.table_segments(body, "1", "2", layout="zigzag")


def test_the_miniboone_regions_are_drawn_as_edges_not_zigzags():
    curves = [p for _, p in drawn("appearance") if p["kind"] == "curve"]
    assert [p["level"]["display"] for p in curves] == ["90% CL", "99% CL"]
    for curve in curves:
        assert curve["allowed"] is True and "excluded" not in curve
        for segment in curve["segments"]:
            assert [y for _, y in segment] == sorted(y for _, y in segment)


def test_hints_are_allowed_and_exclusions_exclude():
    for panel in ("appearance", "muon"):
        for record, point in drawn(panel):
            if point["series"] == "hints":
                assert point["kind"] == "best_fit" or point.get("allowed") is True, record["slug"]
            else:
                assert point.get("excluded") in ("right", "above") and "allowed" not in point, record["slug"]


def test_each_panel_has_enough_drawn_points():
    assert len(drawn("appearance")) >= 8      # current files only; the two superseded stars and limits are extra
    assert len(drawn("muon")) >= 5        # fewer would make it a table (BUILD_PLAN section 4, answer 5)


def test_a_double_angle_is_never_put_on_the_muon_axis():
    """The muon axis is sin²θ₂₄ or |Uμ4|²; a paper's sin²2θ is listed as printed, not converted."""
    for record, point in points("muon"):
        printed = point["quote"].replace("\\theta", "θ").replace(" ", "")
        if "sin^2(2θ" in printed or "2θ_{24}" in printed:
            assert point.get("draw") is False, record["slug"]
        assert "conversion" not in point, record["slug"]
