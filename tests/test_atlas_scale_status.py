"""The word under a name in the detector line-up: a pause is not an end, and a year is read at its end."""
from __future__ import annotations

import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = """
import { statusWord } from './static/atlas/js/views/scale-detectors.js';
import { monthIndex as m } from './static/atlas/js/model.js';
const seg = (a, b, s) => [a, b, s, 'known'];
const nova = [seg(m(2014, 2), m(2024, 6), 'active'), seg(m(2024, 7), m(2026, 8), 'shutdown'), seg(m(2026, 9), m(2026, 12), 'active')];
const ended = [seg(m(1996, 1), m(2018, 3), 'active')];
const now = new Date(2026, 11, 22);
console.log(JSON.stringify([2026, 2025].map((year) => statusWord(nova, { year }, now))
  .concat([statusWord(nova, { year: 2026 }, new Date(2026, 6, 1)), statusWord(ended, { year: 2018 }, now)])));
"""


def test_a_pause_that_is_over_stands_under_no_name() -> None:
    out = subprocess.run(['node', '--input-type=module', '-e', SCRIPT], cwd=ROOT, capture_output=True, text=True, check=True)
    assert json.loads(out.stdout) == ['', 'temporarily shut down', 'temporarily shut down', 'no longer operating']
