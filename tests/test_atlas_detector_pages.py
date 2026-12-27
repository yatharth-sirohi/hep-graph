"""Every experiment has a detector page: some detector record names it.

Without one an experiment has no detector card, no size and no placement of its own.
"""

from __future__ import annotations

from pathlib import Path

from hepgraph.atlas import schema
from hepgraph.atlas.load import load_atlas

ROOT = Path(__file__).resolve().parents[1]


def test_every_experiment_has_a_detector_record():
    atlas = load_atlas(ROOT / "data" / "atlas")
    named = {schema.canonical_id(ref)
             for detector in atlas.by_type("detector").values()
             for ref in schema.ref_ids(detector.get("experiment_ids"))}
    missing = sorted(set(atlas.by_type("experiment")) - named)
    assert not missing, f"no detector record names: {missing}"


def test_every_detector_stands_somewhere_or_is_in_orbit():
    """The nine older records without a placement have one now (package CGa); only a detector
    in orbit (A38) has no place on the ground."""
    atlas = load_atlas(ROOT / "data" / "atlas")
    detectors = atlas.by_type("detector")
    unplaced = {key for key, record in detectors.items() if not record.get("placements")}
    assert unplaced == {key for key, record in detectors.items() if record.get("in_orbit")}
