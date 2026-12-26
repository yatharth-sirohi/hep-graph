"""The search box reaches the collision lesson and the landmark list (screen review, round 1), under Node."""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from atlas_records import whole_atlas

ROOT = Path(__file__).resolve().parent.parent
NODE = shutil.which("node")

pytestmark = pytest.mark.skipif(NODE is None, reason="node is not installed")

SCRIPT = r"""
import fs from 'node:fs';
const js = process.argv[1];
const atlas = JSON.parse(fs.readFileSync(0, 'utf8'));
const rank = await import(`${js}/searchrank.js`);
const frontier = await import(`${js}/views/frontier-rows.js`);
const results = await import(`${js}/views/results-rows.js`);
// atlas.json keeps coordinates the views get lifted; the search rows do not need them.
const entries = [...frontier.frontierSearchEntries(atlas), ...results.resultsSearchEntries(atlas)];
const search = rank.createMatcher(entries, new Map());
const first = (q) => search(q, 5).map((r) => r.entry.id);
const patches = Object.fromEntries(entries.filter((e) => e.patch).map((e) => [e.id, e.patch]));
console.log(JSON.stringify({
  lab: first('collision lab'), target: first('fixed target'), landmarks: first('landmark results'),
  story: first('results story'), patches,
}));
"""


def test_collision_lesson_and_landmarks_are_found():
    atlas = json.dumps(whole_atlas(ROOT / "static" / "atlas" / "generated"))
    done = subprocess.run([NODE, "--input-type=module", "-e", SCRIPT, str(ROOT / "static" / "atlas" / "js")],
                          input=atlas, capture_output=True, text=True, timeout=120, check=False)
    assert done.returncode == 0, done.stderr
    out = json.loads(done.stdout)
    assert out["lab"][0] == "view:energy-frontier/collision"
    assert out["target"][0] == "view:energy-frontier/collision"
    assert out["landmarks"][0] == "view:landmark-results"
    assert out["story"][0] == "view:results-story/all"
    assert out["patches"]["view:landmark-results"] == {"entity": None, "mode": "results"}
