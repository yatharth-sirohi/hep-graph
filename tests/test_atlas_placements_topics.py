"""Every detector has a place on the globe, and no research topic leads to an empty list."""
from __future__ import annotations

import pytest

from hepgraph.atlas import load

LEP_POINTS = {
    'detector:l3': 'site:cern-lep-point-2-l3',
    'detector:aleph': 'site:cern-lep-point-4-aleph',
    'detector:opal': 'site:cern-lep-point-6-opal',
    'detector:delphi': 'site:cern-lep-point-8-delphi',
}
SPS_SECTIONS = {
    'detector:ua1': ('site:cern-sps-lss5-ua1', 'LSS5'),
    'detector:ua2': ('site:cern-sps-lss4-ua2', 'LSS4'),
}


@pytest.fixture(scope='module')
def atlas():
    return load.load_atlas()


def test_every_detector_is_placed_at_a_site_with_coordinates(atlas):
    """Only a detector in orbit (A38) has no place on the ground."""
    missing = []
    for detector_id, detector in atlas.by_type('detector').items():
        sites = [atlas.get(p.get('site_id')) for p in detector.get('placements') or []]
        if not any(s and (s.get('coordinates') or {}).get('lat') is not None for s in sites):
            missing.append(detector_id)
    in_orbit = [key for key, record in atlas.by_type('detector').items() if record.get('in_orbit')]
    assert missing == in_orbit


def test_each_lep_detector_stands_at_its_own_interaction_point(atlas):
    for detector_id, site_id in LEP_POINTS.items():
        assert [p['site_id'] for p in atlas.get(detector_id)['placements']] == [site_id]


def test_ua1_and_ua2_stand_at_the_section_the_greybook_quote_names(atlas):
    for detector_id, (site_id, section) in SPS_SECTIONS.items():
        placement, = atlas.get(detector_id)['placements']
        assert placement['site_id'] == site_id
        assert section in placement['quote']


def _family(topics, topic_id):
    family = {topic_id}
    while True:
        more = {t for t, r in topics.items() if r.get('parent_id') in family} - family
        if not more:
            return family
        family |= more


@pytest.mark.parametrize('kind', ['experiment', 'result'])
def test_no_topic_leads_to_an_empty_list(atlas, kind):
    """The topic panel lists a topic together with its sub-topics."""
    topics = atlas.by_type('topic')
    records = list(atlas.by_type(kind).values())
    empty = [t for t in topics
             if not any(_family(topics, t) & set(r.get('topic_ids') or []) for r in records)]
    assert empty == []
