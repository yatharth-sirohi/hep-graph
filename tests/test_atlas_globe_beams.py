"""The globe draws only the open record's own beams, and names each beam."""
from __future__ import annotations

import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = """
import { beamShortName, relatedBeams } from './static/atlas/js/globe.js';
import fs from 'node:fs';
const atlas = JSON.parse(fs.readFileSync('static/atlas/generated/atlas.json'));
const of = (id, about = []) => { const set = relatedBeams(id, about, atlas); return set && [...set].sort(); };
console.log(JSON.stringify({
  none: of(null), higgs: of('topic:higgs-physics'), lhc: of('accelerator:lhc'),
  atlas2012: of('result:atlas-higgs-observation-2012', ['experiment:atlas']),
  oscillation: of('topic:neutrino-oscillations'), opera: of('experiment:opera'), fnal: of('facility:fermilab'),
  names: Object.values(atlas.beamlines).map(beamShortName),
}));
"""


def test_only_the_open_records_beams_and_every_beam_is_named() -> None:
    out = subprocess.run(['node', '--input-type=module', '-e', SCRIPT], cwd=ROOT, capture_output=True, text=True, check=True)
    got = json.loads(out.stdout)
    assert got['none'] is None
    assert got['higgs'] == got['lhc'] == got['atlas2012'] == []
    assert 'beamline:cngs' in got['oscillation'] and got['opera'] == ['beamline:cngs']
    assert 'beamline:numi' in got['fnal'] and 'beamline:cngs' not in got['fnal']
    assert {'CNGS', 'NuMI', 'K2K', 'LBNF'} <= set(got['names'])
