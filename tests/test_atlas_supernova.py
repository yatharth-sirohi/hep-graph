"""SNV: the 1987 supernova's events (`data/atlas/models/supernova-1987a.json`) and the page's model."""
from __future__ import annotations

import copy
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models, pages

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data' / 'atlas'
NODE = shutil.which('node')


@pytest.fixture(scope='module')
def atlas():
    return load.load_atlas(DATA)


@pytest.fixture(scope='module')
def record():
    return json.loads((DATA / 'models' / 'supernova-1987a.json').read_text(encoding='utf-8'))


def _rules(atlas, record):
    reader = models._supernova(record, atlas.get)
    return [(rule, '/'.join(map(str, tokens)), message) for rule, tokens, message, _ in reader.problems]


def test_the_file_is_clean_and_every_node_is_checked(atlas, record):
    assert _rules(atlas, record) == []
    reader = models._supernova(record, atlas.get)
    assert len(reader.sourced) == len(models.SUPERNOVA_FACTS) + 3 * 2 + 2
    assert all(node['sources'] and node['quote'] and node['locator'] for _, node in reader.sourced)


@pytest.mark.parametrize('field, value', [('t_ms', 108), ('e_mev', 13.6), ('de_mev', 3.3)])
def test_an_event_that_is_not_the_quoted_one_is_refused(atlas, record, field, value):
    broken = copy.deepcopy(record)
    broken['detectors'][0]['events'][1][field] = value
    assert [(r, p) for r, p, _ in _rules(atlas, broken)] == [('model-quote', 'detectors/0/events/1')]


def test_a_missing_event_and_a_missing_quote_are_refused(atlas, record):
    broken = copy.deepcopy(record)
    broken['detectors'][1]['events'].pop()
    assert any(r == 'model-quote' for r, _, _ in _rules(atlas, broken))
    broken = copy.deepcopy(record)
    del broken['facts']['dt_coefficient']['quote']
    assert any(r == 'model-quote' for r, _, _ in _rules(atlas, broken))
    broken = copy.deepcopy(record)
    broken['detectors'][0]['site_id'] = 'site:nowhere'
    assert any(p == 'detectors/0/site_id' for _, p, _ in _rules(atlas, broken))


def test_the_times_agree_with_the_second_reprint(record):
    """Table III of astro-ph/0107260 prints the same times in seconds (read from the fetched paper)."""
    second = {'kamiokande': '0 0.107 0.303 0.324 0.507 0.686 1.541 1.728 1.915 9.219 10.433 12.439 17.641 20.257 21.355 23.814',
              'imb': '0 0.412 0.650 1.141 1.562 2.684 5.010 5.582', 'baksan': '0 0.435 1.710 7.687 9.099'}
    for detector in record['detectors']:
        assert [e['t_ms'] for e in detector['events']] == [round(float(t) * 1000) for t in second[detector['id']].split()]


def test_counts_and_spans_match_the_two_result_records(atlas, record):
    by_id = {d['id']: d for d in record['detectors']}
    for key, count, span, words in (('kamiokande', 11, 13, ('11 electron events', 'time interval of 13 sec')),
                                    ('imb', 8, 6, ('eight neutrino events', 'spanning six seconds'))):
        detector = by_id[key]
        result = atlas.get(detector['result_id'])
        text = json.dumps(result, ensure_ascii=False)
        assert all(w in text for w in words), (key, words)
        kept = [e for e in detector['events'] if not e['background']]
        assert len(kept) == count
        assert round((kept[-1]['t_ms'] - kept[0]['t_ms']) / 1000) == pytest.approx(span, abs=1)
    kamioka = [e['e_mev'] for e in by_id['kamiokande']['events'] if not e['background']]
    imb = [e['e_mev'] for e in by_id['imb']['events']]
    # "7.5 to 36 MeV" and "20-40 MeV" (IMB's abstract rounds its 19 MeV event up).
    assert (min(kamioka), round(max(kamioka))) == (7.5, 35)
    assert (min(imb), max(imb)) == (19.0, 39.0)


def test_the_bundle_places_each_detector_at_its_site(atlas):
    bundle = models.build_bundles(atlas)['models/supernova-1987a.json']
    for detector in bundle['detectors']:
        point = atlas.get(detector['site_id'])['coordinates']
        assert (detector['place']['lat'], detector['place']['lon']) == (point['lat'], point['lon'])
        assert detector['place']['sources']


def test_the_page_has_a_title_and_its_address_keys():
    title, text = pages.VIEW_PAGES['view/supernova-1987a']
    assert 'supernova' in title.lower() and 'mass' in text
    state = (ROOT / 'static' / 'atlas' / 'js' / 'state.js').read_text(encoding='utf-8')
    assert all(f"'sn{i}'" in state for i in range(1, 5))


@pytest.mark.skipif(NODE is None, reason='node is not installed')
def test_the_model_in_node():
    run = subprocess.run([NODE, str(ROOT / 'tests' / 'atlas_supernova_model_check.mjs')],
                         capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr
    assert 'supernova model: ok' in run.stdout
