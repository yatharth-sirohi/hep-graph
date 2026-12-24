"""The year slider never shows an experiment at a laboratory that does not exist yet (backlog
1.15), and the earlier laboratory entered for that reason does not date the card of the later one.
"""
from __future__ import annotations

import datetime as dt
import json
import shutil
from pathlib import Path

from hepgraph.atlas import validate as v
from hepgraph.atlas.build import build
from hepgraph.atlas.load import load_atlas

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
FIXTURE = ROOT / "tests" / "fixtures" / "atlas_minimal"


def month(text: str) -> int:
    return (int(text[:4]) - 1950) * 12 + (int(text[5:7]) if len(text) > 4 else 1) - 1


def test_no_experiment_is_on_the_slider_before_its_laboratory():
    files = build(DATA, ROOT / "static" / "atlas" / "generated", check=True).files
    atlas = json.loads(files["atlas.json"])
    early = []
    for key, experiment in atlas["experiments"].items():
        segments = experiment.get("state_segments")
        if not segments:
            continue
        roles = experiment.get("facility_roles") or []
        for facility_id in {r["facility_id"] for r in roles} | set(experiment.get("facility_ids") or []):
            starts = [r.get("start") for r in roles if r["facility_id"] == facility_id]
            first = segments[0][0]
            if starts and all(starts):
                first = max(first, min(month(s if isinstance(s, str) else s["date"]) for s in starts))
            there = atlas["facilities"][facility_id].get("state_segments")
            if not there or first < there[0][0]:
                early.append((key, facility_id))
    assert early == []


def _mutate(root: Path, relative: str, edit) -> None:
    path = root / relative
    record = json.loads(path.read_text(encoding="utf-8"))
    edit(record)
    path.write_text(json.dumps(record), encoding="utf-8")


def _found(root: Path) -> list:
    findings = v.validate_atlas(load_atlas(root), build_date=dt.date(2026, 9, 1))
    return [f for f in findings if f.rule == "experiment-before-facility"]


def test_the_rule_reads_every_laboratory_link_and_the_links_own_start(tmp_path):
    root = tmp_path / "atlas"
    shutil.copytree(FIXTURE, root)
    assert _found(root) == []
    experiment = next(p for p in sorted((root / "experiments").glob("*.json"))
                      if json.loads(p.read_text())["facility_roles"])
    relative = f"experiments/{experiment.name}"
    role = json.loads(experiment.read_text())["facility_roles"][0]
    facility = f"facilities/{role['facility_id'].split(':')[1]}.json"

    def late(record):
        for row in record["intervals"]:
            row["start"] = "2025"

    _mutate(root, facility, late)
    for name in ("host", "prototype_host"):
        _mutate(root, relative, lambda r: r["facility_roles"][0].update(role=name))
        assert any(f.entity_id == f"experiment:{experiment.stem}" for f in _found(root)), name
    # A link that begins when the laboratory does is not early.
    _mutate(root, relative, lambda r: [x.update(start="2025") for x in r["facility_roles"]])
    assert not any(f.entity_id == f"experiment:{experiment.stem}" for f in _found(root))
