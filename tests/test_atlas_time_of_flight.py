"""TOF (A66): the data file of "Tell a kaon from a pion by timing it", its rule, bundle and model."""
import copy
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models, pages

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which('node')


@pytest.fixture(scope='module')
def atlas():
    return load.load_atlas(ROOT / 'data' / 'atlas')


def findings(record):
    reader = models._tof(record)
    return [(rule, message) for rule, _, message, level in reader.problems if level == 'error']


def test_the_file_passes_and_every_value_is_checked_for_provenance(atlas):
    record = atlas.models['time-of-flight']
    assert findings(record) == []
    assert len(models._read(atlas, 'time-of-flight').sourced) == len(record['facts']) == len(models.TOF_FACTS)


@pytest.mark.parametrize('change', [
    lambda r: r['facts'].pop('mass_kaon'),
    lambda r: r['facts']['alice_path'].pop('quote'),
    lambda r: r['facts']['alice_resolution_run2'].update(unit='ns'),
    lambda r: r['facts']['star_path'].update(value=-220),
    lambda r: r['facts']['mass_kaon'].update(value=1000.0),
    lambda r: r['references'].pop('src:tof-star-pid-arxiv-2005'),
], ids=['missing', 'no-quote', 'unit', 'negative', 'mass-order', 'reference'])
def test_a_broken_file_is_an_error(atlas, change):
    record = copy.deepcopy(atlas.models['time-of-flight'])
    change(record)
    assert findings(record)


def test_the_build_writes_the_bundle_and_refuses_a_broken_one(atlas):
    bundle = models.build_bundles(atlas)['models/time-of-flight.json']
    assert bundle['facts'] == atlas.models['time-of-flight']['facts'] and bundle['version'] == ''
    assert 'time-of-flight' not in models.build_bundles(atlas)['models/index.json']['models']
    broken = copy.deepcopy(atlas)
    broken.models['time-of-flight']['facts'].pop('alice_path')
    with pytest.raises(models.ModelError):
        models.build_bundles(broken)


@pytest.mark.skipif(NODE is None, reason='node is not installed')
def test_the_model_in_node():
    result = subprocess.run([NODE, '--test', 'tests/time_of_flight_model.test.mjs'], cwd=ROOT,
                            capture_output=True, text=True, timeout=120)
    assert result.returncode == 0, result.stdout + result.stderr


def test_the_page_is_hooked_in():
    """One row in each shared list, and the bundle is not taken for a detector model."""
    assert pages.VIEW_PAGES["view/time-of-flight"][0] == "Tell a kaon from a pion by timing it"
    js = ROOT / "static" / "atlas" / "js"
    rows = (js / "views" / "activity-rows.js").read_text(encoding="utf-8")
    assert rows.count("href: '/atlas/view/time-of-flight'") == 1
    refused = (js / "loader.js").read_text(encoding="utf-8").split("export async function getModel(slug)")[1].split(".includes(slug)")[0]
    assert "'time-of-flight'" in refused
