"""Energy frontier: why a machine has no point is said in words, not in the data model's language."""
from __future__ import annotations

import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = """
import { frontierEntry } from './static/atlas/js/views/frontier-rows.js';
const reason = (statuses) => frontierEntry({ id: 'accelerator:x', name: 'X', intervals: statuses.map((status) => ({ status })) }).skipped.reason;
console.log(JSON.stringify([reason(['approved', 'construction', 'planned']), reason(['construction', 'commissioning'])]));
"""


def test_a_machine_not_yet_built_says_so() -> None:
    out = subprocess.run(['node', '--input-type=module', '-e', SCRIPT], cwd=ROOT, capture_output=True, text=True, check=True)
    built, running = json.loads(out.stdout)
    assert built.startswith('Not built yet (approved; under construction; planned).')
    assert running.startswith('Not running yet (under construction; being commissioned).')
    assert 'interval' not in built + running
