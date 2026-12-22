"""A scheduled restart cannot end the last reported beam condition; a reported one can."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
# Validate the authored evidence at the date the generated Atlas was built.
BUILD_DATE = json.loads((ROOT / 'static/atlas/generated/manifest.json').read_text())['build_date']
AFFECTED = [
    'accelerator:fermilab-main-injector', 'beamline:numi', 'experiment:nova',
    'detector:nova-near-detector', 'detector:nova-far-detector',
]


def test_the_shutdown_ends_with_a_reported_restart_not_with_the_plan():
    """No beam from July 2024. The plan was 1 October 2026; Fermilab reported the beam back on
    13 December 2026 without naming the day, so the end is a range and cites that report."""
    from hepgraph.atlas.load import DATA_DIR, load_atlas
    from hepgraph.atlas import schema
    from hepgraph.atlas.validate import validate_atlas
    atlas = load_atlas(DATA_DIR)
    for entity_id in AFFECTED:
        record = atlas.get(entity_id)
        stop = next(row for row in record['intervals'] if row.get('status') == 'shutdown' and row.get('start') == '2024-07')
        again = next(row for row in record['intervals'] if row.get('status') == 'active' and row.get('start') == stop['end'])
        assert stop['end'].get('planned') is not True and stop['end']['approx'] is True, entity_id
        assert (stop['end']['earliest'], stop['end']['latest']) == ('2026-09', '2026-12'), entity_id
        assert 'src:plans-numi-fnal-year-2026' in stop['sources'] and 'src:plans-numi-fnal-year-2026' in again['sources'], entity_id
        assert 'resumed operations' in again['quote'], entity_id
        assert again['confidence'] != 'verified', f'{entity_id}: the day the beam returned is not known'
        assert not [row for row in record['intervals'] if row.get('status') == 'planned' and str(schema.date_text(row.get('start'))) < BUILD_DATE], entity_id
        assert schema.state_at(record, '2025-06', build_date=BUILD_DATE)['status'] == 'shutdown'
        assert schema.state_at(record, '2023', build_date=BUILD_DATE)['status'] == 'active'
    errors = [f for f in validate_atlas(atlas, build_date=BUILD_DATE) if f.level == 'error']
    assert not errors, [(f.rule, f.entity_id, f.message) for f in errors]


def test_rebuilt_nova_remains_explorable_at_the_current_cutoff():
    from hepgraph.atlas.build import build
    from hepgraph.atlas.load import DATA_DIR
    result = build(DATA_DIR, ROOT / 'static/atlas/generated', build_date=BUILD_DATE, check=True)
    atlas = json.loads(result.files['atlas.json'])
    record = atlas['experiments']['experiment:nova']
    assert record['status'] == 'active'
    assert record['coverage']['validated'] is True
    assert record['coverage']['globe_ready'] is True
    assert any(row[1] == 'experiment:nova' for row in json.loads(result.files['search.json'])['entries'])


@pytest.mark.skipif(not shutil.which('node'), reason='Node is needed for the real browser helper')
def test_unconfirmed_restart_context_respects_precision_history_and_later_reports():
    script = """
      import {unconfirmedRestart} from './static/atlas/js/restart-context.js';
      const shutdown={status:'shutdown',start:'2024-07',end:null};
      const plan={kind:'run',status:'planned',start:{date:'2026-10',planned:true},end:{date:'2027-02',planned:true}};
      const make=rows=>({intervals:rows});
      const at=(rows,date='2026-11-19',year=2026)=>unconfirmedRestart(make(rows),date,{year});
      const base=[shutdown,plan];
      console.log(JSON.stringify({normal:at(base),early:at(base,'2026-10-20'),historical:at(base,'2026-11-19',2023),
       later:at([...base,{status:'active',start:'2026-11-01',end:null}]),
       closed:at([{...shutdown,end:'2026-11-01'},plan]),
       bounded:at([shutdown,{...plan,start:{date:'2026-10',latest:'2026-12',planned:true}}]),
       annual:at([shutdown,{...plan,start:{date:'2026',planned:true}}]),
       day:at([shutdown,{...plan,start:{date:'2026-11-18',planned:true}}]),
       missing:at([]),invalid:at(base,'no-date'),
       range:unconfirmedRestart(make(base),'2026-11-19',{range:[2018,2023]})}));
    """
    result = subprocess.run([shutil.which('node'), '--input-type=module', '-e', script], cwd=ROOT, text=True, capture_output=True)
    assert result.returncode == 0, result.stderr
    data = json.loads(result.stdout)
    assert data['normal']['stateIndex'] == 0 and data['normal']['planIndex'] == 1
    assert data['normal']['start']['date'] == '2026-10'
    assert data['day'] is not None
    assert all(data[key] is None for key in ['early','historical','later','closed','bounded','annual','missing','invalid','range'])
