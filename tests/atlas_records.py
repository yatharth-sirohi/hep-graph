"""The Atlas's records whole, for tests that read a build's bundles.

A build splits each record: `atlas.json` has what the first screen reads and `details.json`
the rest (`schema.DETAIL_FIELDS`). The page writes them back together before it draws a
record, a view or a map (static/atlas/js/loader.js); so does this.
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from pathlib import Path


def whole_atlas(files: Mapping[str, str] | Path) -> dict:
    """atlas.json with details.json written back, from `BuildResult.files` or a bundle folder."""
    def read(name: str) -> dict:
        return json.loads((files / name).read_text(encoding="utf-8") if isinstance(files, Path) else files[name])

    atlas, details = read("atlas.json"), read("details.json")
    for table in atlas.values():
        if isinstance(table, dict):
            for entity_id, record in table.items():
                record.update(details.get(entity_id, {}))
    return atlas
