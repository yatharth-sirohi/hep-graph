"""A38: particle detectors in space carry `in_orbit` instead of a place on the ground."""
import copy
import json
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from hepgraph.atlas import validate
from hepgraph.atlas.load import load_atlas

SPACE = ('ams-02', 'calet', 'dampe', 'fermi-lat')
ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(scope='module')
def atlas():
    return load_atlas()


def codes(atlas, change):
    """Codes the two placement checks raise after `change` edits a copy of one record pair."""
    tables = {kind: copy.deepcopy(atlas.by_type(kind)) for kind in ('experiment', 'detector')}
    change(tables['experiment']['experiment:ams-02'], tables['detector']['detector:ams-02'])
    only = {'experiment': {'experiment:ams-02': tables['experiment']['experiment:ams-02']},
            'detector': {'detector:ams-02': tables['detector']['detector:ams-02']}}
    ctx = SimpleNamespace(atlas=SimpleNamespace(by_type=lambda kind: only.get(kind, {})),
                          path_of=lambda entity_id: entity_id)
    return [finding.rule for check in (validate.check_experiments, validate.check_in_orbit)
            for finding in check(ctx)]


@pytest.mark.parametrize('slug', SPACE)
def test_space_records_are_in_orbit_and_nowhere_on_the_ground(atlas, slug):
    experiment = atlas.by_type('experiment')[f'experiment:{slug}']
    detector = atlas.by_type('detector')[f'detector:{slug}']
    for record in (experiment, detector):
        assert record['in_orbit']['value'] and record['in_orbit']['quote'] and record['in_orbit']['sources']
    assert experiment['facility_roles'] == [] and detector['placements'] == []


def test_a_record_in_orbit_needs_no_facility_but_one_without_the_marker_does(atlas):
    assert codes(atlas, lambda e, d: None) == []
    assert codes(atlas, lambda e, d: (e.pop('in_orbit'), d.pop('in_orbit'))) == ['experiment-without-facility-or-site']
    assert 'experiment-without-facility-or-site' in codes(atlas, lambda e, d: e['in_orbit'].update(value=None))


def test_a_record_in_orbit_may_not_name_a_place_on_the_ground(atlas):
    def facility(e, d):
        e['facility_roles'] = [{'facility_id': 'facility:cern', 'role': 'host'}]

    def placement(e, d):
        d['placements'] = [{'site_id': 'site:x', 'role': 'main'}]

    def placement_of_unmarked_detector(e, d):
        d.pop('in_orbit')
        placement(e, d)

    def coordinates(e, d):
        e['coordinates'] = {'lat': 46.2, 'lon': 6.05}

    for change in (facility, placement, coordinates, placement_of_unmarked_detector):
        assert 'in-orbit-with-ground-place' in codes(atlas, change), change.__name__
    assert validate.check_in_orbit in validate.CHECKS


def test_the_built_records_say_where_they_are(tmp_path):
    out = tmp_path / 'generated'
    subprocess.run([sys.executable, '-m', 'hepgraph.atlas.build', '--build-date', '2026-12-22', '--out', str(out)],
                   check=True, capture_output=True, cwd=ROOT)
    bundle = json.loads((out / 'atlas.json').read_text())
    for slug in SPACE:
        experiment = bundle['experiments'][f'experiment:{slug}']
        assert isinstance(experiment['in_orbit'], str) and experiment['in_orbit']
        assert not experiment.get('site_ids') and not experiment.get('facility_ids')
        assert bundle['detectors'][f'detector:{slug}']['in_orbit']
        assert experiment['result_ids'], slug
