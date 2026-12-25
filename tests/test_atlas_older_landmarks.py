"""The older landmark experiments a physicist looks for by name (coverage audit, finding 14)."""
import json
from pathlib import Path

import pytest

DATA = Path(__file__).resolve().parents[1] / 'data' / 'atlas'

# the name a reader types -> the experiment record that must answer to it
EXPERIMENTS = {
    'CPLEAR': 'cplear', 'NA31': 'na31', 'E731': 'e731', 'EMC': 'emc', 'NMC': 'nmc', 'BCDMS': 'bcdms',
    'SINDRUM': 'sindrum', 'SINDRUM II': 'sindrum-ii', 'Crystal Barrel': 'crystal-barrel',
    'E791': 'e791', 'FOCUS': 'focus', 'SELEX': 'selex',
}


def load(folder):
    return {r['id']: r for r in (json.loads(p.read_text()) for p in (DATA / folder).glob('*.json'))}


def names(record):
    return {record['name'].casefold(), *(a.casefold() for a in record.get('aliases', []))}


@pytest.mark.parametrize('name, slug', sorted(EXPERIMENTS.items()))
def test_landmark_has_experiment_apparatus_and_result(name, slug):
    eid = f'experiment:{slug}'
    experiments = load('experiments')
    assert eid in experiments, f'no experiment record for {name}'
    found = [i for i, r in experiments.items() if name.casefold() in names(r) | {n.removeprefix('fermilab ') for n in names(r)}]
    assert found == [eid]
    assert any(eid in d['experiment_ids'] for d in load('detectors').values()), f'{name}: no detector'
    assert any(eid in r['experiment_ids'] for r in load('results').values()), f'{name}: no result'
    assert experiments[eid]['collaboration_ids'][0] in load('collaborations')


def test_protvino_u70_is_there():
    u70 = load('accelerators')['accelerator:u-70']
    facility = load('facilities')[u70['facility_id']]
    assert facility['primary_site_id'] in load('sites')
    assert 'Protvino' in facility['name']


def test_unconfirmed_selex_claim_says_so():
    result = load('results')['result:selex-doubly-charmed-baryon-2002']
    assert 'not confirmed' in result['title'] and 'not confirmed' in result['summary']['plain']


@pytest.mark.parametrize('slug, start, end', [('na31', '1986', '1989'), ('emc', '1978', '1985'), ('sindrum-ii', '1989', '2000')])
def test_running_years_are_the_sourced_ones(slug, start, end):
    """Each was first entered with wrong or partial years: NA31's 1988 claim rests on its 1986 data."""
    run = load('experiments')[f'experiment:{slug}']['intervals'][0]
    assert (run['start'], run['end']) == (start, end)


def test_every_experiment_has_a_row_in_the_coverage_registry() -> None:
    """The coverage table counts registry rows: an experiment without one is left out of it."""
    data = Path(__file__).resolve().parent.parent / "data" / "atlas"
    rows = {row["entity_id"] for path in (data / "coverage").glob("*.json")
            for row in json.loads(path.read_text(encoding="utf-8")) if row.get("entity_id")}
    rows |= {row["experiment_id"] for path in (data / "coverage").glob("*.json")
             for row in json.loads(path.read_text(encoding="utf-8")) if row.get("experiment_id")}
    known = {json.loads(path.read_text(encoding="utf-8"))["id"] for path in (data / "experiments").glob("*.json")}
    assert sorted(known - rows) == []
