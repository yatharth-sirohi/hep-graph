"""The four pictures on the front door (static/atlas/door/*.svg, drawn by scripts/atlas_door_pictures.cjs).

Small, self-contained drawings of our own; the bars of the last one count the Atlas's results,
so it has to be redrawn when results for a new year are added.
"""
from __future__ import annotations

import gzip
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DOOR = ROOT / "static" / "atlas" / "door"
GENERATED = ROOT / "static" / "atlas" / "generated"
SCRIPT = ROOT / "scripts" / "atlas_door_pictures.cjs"
NAMES = ("detector", "beam", "underground", "results")


def read(name: str) -> str:
    return (DOOR / f"{name}.svg").read_text(encoding="utf-8")


def test_the_four_pictures_exist_and_are_small() -> None:
    assert sorted(p.name for p in DOOR.iterdir()) == sorted(f"{name}.svg" for name in NAMES)
    sizes = {name: len(gzip.compress((DOOR / f"{name}.svg").read_bytes(), 9)) for name in NAMES}
    assert all(size <= 6 * 1024 for size in sizes.values()), sizes
    assert sum(sizes.values()) <= 15 * 1024, sizes


@pytest.mark.parametrize("name", NAMES)
def test_a_picture_is_a_drawing_with_nothing_outside_it(name: str) -> None:
    text = read(name)
    assert text.startswith("<svg ") and 'viewBox="0 0 640 400"' in text
    for forbidden in ("<text", "<script", "<image", "<foreignObject", "font-family", "href=", "@import"):
        assert forbidden not in text, f"{name}.svg holds {forbidden}"
    assert not re.search(r"url\((?!#)", text), "only the drawing's own gradients are referred to"


def test_the_results_picture_has_one_bar_for_each_year_of_results() -> None:
    results = json.loads((GENERATED / "results.json").read_text(encoding="utf-8"))
    rows = results.get("results", results)
    years = {row["date"][:4] for row in rows.values() if isinstance(row, dict) and row.get("date")}
    bars = re.findall(r"<rect [^>]*rx=\"1\.5\"", read("results"))
    assert len(bars) == len(years), "rerun: node scripts/atlas_door_pictures.cjs"


def test_the_starred_years_are_years_of_the_atlas_landmarks() -> None:
    """Seven gold bars, each in a year that has a result on the Results list's landmark band."""
    results = json.loads((GENERATED / "results.json").read_text(encoding="utf-8"))
    rows = results.get("results", results)
    dates = {key: row["date"][:4] for key, row in rows.items() if isinstance(row, dict) and row.get("date")}
    source = (ROOT / "static" / "atlas" / "js" / "result-types.js").read_text(encoding="utf-8")
    landmarks = {dates[found] for found in re.findall(r"'(result:[^']+)'", source)}
    first, last = int(min(dates.values())), int(max(dates.values()))
    lit = re.findall(r'<rect x="([\d.]+)"[^>]*fill="#f2b441"', read("results"))
    starred = {str(first + round((float(x) - 20.8) / (600 / (last - first + 1)))) for x in lit}
    assert len(starred) == 7 and starred <= landmarks, sorted(starred - landmarks)


def test_the_script_draws_the_same_pictures_every_time(tmp_path: Path) -> None:
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    assert (GENERATED / "models" / "atlas.json").is_file(), "build the bundles first: python -m hepgraph.atlas.build"
    first, second = tmp_path / "first", tmp_path / "second"
    for out in (first, second):
        subprocess.run([node, str(SCRIPT), str(out)], check=True, capture_output=True, timeout=60)
    for name in NAMES:
        assert (first / f"{name}.svg").read_bytes() == (second / f"{name}.svg").read_bytes()
    # The committed drawings are the script's own (the results bars move with the data; their
    # count is held by the test above).
    for name in ("detector", "beam", "underground"):
        assert (first / f"{name}.svg").read_text(encoding="utf-8") == read(name), f"rerun the script: {name}.svg is stale"
