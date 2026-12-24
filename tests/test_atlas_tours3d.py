"""3D tour steps (models 5.7 part 1): a step may open a walk-in model in a given state,
and the tour "CMS from the inside out" says only what its quotes say."""
from __future__ import annotations

import copy
import datetime

import pytest

from hepgraph.atlas import tours as T
from hepgraph.atlas.load import DATA_DIR, load_atlas

BUILD_DATE = '2026-12-22'
SLUG = 'cms-from-the-inside-out'
#: The order a reader is walked in: from the collision point outwards, then the whole.
PARTS = ['pixel-barrel', 'strip-tracker', 'ecal-barrel', 'hcal-barrel', 'solenoid', 'yoke-barrel', None]


@pytest.fixture(scope='module')
def atlas():
    return load_atlas(DATA_DIR)


@pytest.fixture(scope='module')
def tour(atlas):
    return atlas.get(f'tour:{SLUG}')


def _rules(atlas, record):
    return {i.rule for i in T.validate_tour(atlas, record, datetime.date.fromisoformat(BUILD_DATE))}


def test_the_tour_walks_cms_from_the_collision_point_outwards(atlas, tour) -> None:
    views = [step['view'] for step in tour['steps']]
    assert all(view['name'] == 'model' and view['arg'] == 'cms' for view in views)
    assert [view['state'].get('layer') for view in views] == PARTS
    assert views[0]['state']['walk'] == 0, 'the first step stands at the collision point'
    assert views[-1]['state'] == {'cut': False}, 'the last step is the whole detector'
    radius = {layer['id']: layer['dims']['r_in'] for layer in atlas.models['cms']['layers'] if 'r_in' in layer['dims']}
    assert set(PARTS[:4]) <= set(radius)
    assert _rules(atlas, tour) == set()


def test_each_size_in_the_tour_is_one_the_model_quotes(atlas, tour) -> None:
    model = atlas.models['cms']
    quotes = {q['quote'] for layer in model['layers'] for q in layer['dims'].values() if q.get('quote')}
    with_numbers = [c for step in tour['steps'][:-1] for c in step['claims']
                    if T.number_tokens(c['covers'])]
    assert with_numbers, 'the steps state sizes'
    for claim in with_numbers:
        assert claim['quote'] in quotes, claim['covers']


@pytest.mark.parametrize('state, rule', [
    ({'layer': 'no-such-part'}, 'tour-view-state'),
    ({'cut': 'yes'}, 'tour-view-state'),
    ({'walk': 101}, 'tour-view-state'),
    ({'walk': True}, 'tour-view-state'),
    ({'zoom': 2}, 'tour-view-state'),
])
def test_a_wrong_model_state_is_an_error(atlas, tour, state, rule) -> None:
    record = copy.deepcopy(tour)
    record['steps'][1]['view']['state'] = state
    assert rule in _rules(atlas, record)


def test_an_unknown_model_and_a_state_on_another_view_are_errors(atlas, tour) -> None:
    record = copy.deepcopy(tour)
    record['steps'][1]['view'] = {'name': 'model', 'arg': 'no-such-detector'}
    assert 'tour-view-arg' in _rules(atlas, record)
    record['steps'][1]['view'] = {'name': 'underground', 'arg': '', 'state': {}}
    assert 'tour-view' in _rules(atlas, record)


def test_a_model_step_href_uses_the_names_state_js_reads() -> None:
    view = {'name': 'model', 'arg': 'cms', 'state': {'layer': 'solenoid', 'cut': True, 'walk': 35}}
    assert T.step_href({'view': view}) == '?ml=solenoid&mc=1&mi=35#/view/model/cms'
    assert T.step_href({'view': {'name': 'model', 'arg': 'cms', 'state': {'cut': False}}}) == '?mc=0#/view/model/cms'
    assert T.step_href({'view': {'name': 'model', 'arg': 'cms'}}) == '#/view/model/cms'
