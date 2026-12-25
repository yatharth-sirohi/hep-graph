"""An experiment page never leaves "who did this?" empty (package CGd).

Every experiment either names a collaboration record or carries `team`, a sourced
sentence saying who did the work, which the record page prints.
"""
from pathlib import Path

from hepgraph.atlas.load import load_atlas

ROOT = Path(__file__).resolve().parents[1]
ATLAS = load_atlas(ROOT / 'data' / 'atlas')
EXPERIMENTS = ATLAS.by_type('experiment')


def test_every_experiment_names_a_collaboration_or_says_who_did_the_work():
    silent = [i for i, e in EXPERIMENTS.items()
              if not e.get('collaboration_ids') and not (e.get('team') or {}).get('value')]
    assert silent == []


def test_team_is_sourced_and_never_stands_beside_a_collaboration():
    for entity_id, record in EXPERIMENTS.items():
        team = record.get('team')
        if not team:
            continue
        assert not record.get('collaboration_ids'), entity_id
        assert team['sources'] and team['quote'] and team['locator'], entity_id


def test_the_collaborations_found_by_the_check_are_linked():
    for slug, result in [('amanda', 'amanda-atmospheric-neutrinos-2001'),
                         ('cuoricino', 'cuoricino-130te-final-limit-2010'),
                         ('flys-eye', 'flys-eye-highest-energy-cosmic-ray-1995'),
                         ('hagar', 'hagar-crab-detection-2019'),
                         ('kamiokande', 'kamiokande-sn1987a-1987'),
                         ('yakutsk-eas-array', 'yakutsk-giant-showers-muon-excess-2025')]:
        wanted = [f'collaboration:{slug}']
        assert EXPERIMENTS[f'experiment:{slug}']['collaboration_ids'] == wanted
        assert ATLAS.by_type('result')[f'result:{result}']['collaboration_ids'] == wanted


def test_kamiokande_was_still_running_when_it_caught_the_1987_supernova():
    running = [i for i in EXPERIMENTS['experiment:kamiokande']['intervals'] if i['status'] == 'active']
    assert any(i['start'] <= '1987-02' <= i['end'] for i in running)
