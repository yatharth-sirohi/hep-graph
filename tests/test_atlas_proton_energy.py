"""Follow the proton: the energy of any run that overlaps the selected year, never a design value in its place."""
from __future__ import annotations

import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = """
import { specAt } from './static/atlas/js/proton-chain.js';
const beam = (v) => ({ beam_energy: { display: v } });
const lhc = { specs: beam('7 TeV per beam (design)'), intervals: [
  { kind: 'run', label: 'Run 3', start: '2022-07-05', end: '2026-06-27', status: 'active', specs: beam('6.8 TeV per beam') },
  { status: 'shutdown', start: '2026-06-29' }] };
console.log(JSON.stringify([2025, 2026, 2028].map((year) => specAt(lhc, 'beam_energy', year))));
"""


def test_a_run_that_ended_before_july_still_gives_the_years_energy() -> None:
    out = subprocess.run(['node', '--input-type=module', '-e', SCRIPT], cwd=ROOT, capture_output=True, text=True, check=True)
    during, ended, later = json.loads(out.stdout)
    assert during['quantity']['display'] == ended['quantity']['display'] == '6.8 TeV per beam'
    assert during['edge'] is None and (ended['edge'], ended['edgeDate']) == ('end', '2026-06-27')
    assert later['quantity']['display'] == '7 TeV per beam (design)' and later['eraGap']
