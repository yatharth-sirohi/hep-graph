"""CRC (A64): the data file of "the highest-energy cosmic rays", its rule, bundle and model."""
import copy
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which('node')


@pytest.fixture(scope='module')
def atlas():
    return load.load_atlas(ROOT / 'data' / 'atlas')


def findings(record, lookup=None):
    reader = models._cr_count(record, lookup)
    return [(rule, message) for rule, _, message, level in reader.problems if level == 'error']


def test_the_file_passes_and_every_value_is_checked_for_provenance(atlas):
    record = atlas.models['cosmic-ray-count']
    assert findings(record, atlas.get) == []
    reader = models._cr_count(record)
    assert len(reader.sourced) == len(models.CR_COUNT_FACTS) + len(record['bins'])


@pytest.mark.parametrize('change', [
    lambda r: r['facts'].pop('auger_exposure'),
    lambda r: r['facts']['spectrum_gamma2'].pop('quote'),
    lambda r: r['facts']['auger_area'].update(unit='m^2'),
    lambda r: r['facts']['spectrum_j0'].update(value=-1),
    lambda r: r['facts']['spectrum_e23'].update(value=6e19),
    lambda r: r['bins'][0].update(events=83144),
    lambda r: r['bins'][3].update(events_unfolded=16971, quote='18.75 17843 16971'),
    lambda r: r['bins'][2].update(log10_centre=18.7),
    lambda r: r['presets'][0].update(area='no_such_fact'),
    lambda r: r['presets'][1].update(site='site:nowhere'),
    lambda r: r['references'].pop('src:cosmic-ray-count-auger-spectrum-prd-2020'),
    lambda r: r.pop('conventions'),
], ids=['missing', 'no-quote', 'unit', 'negative', 'order', 'bin-not-quoted', 'bin-total', 'bin-centre',
        'preset-fact', 'preset-site', 'reference', 'levels'])
def test_a_broken_file_is_an_error(atlas, change):
    record = copy.deepcopy(atlas.models['cosmic-ray-count'])
    change(record)
    assert findings(record, atlas.get)


def test_the_build_writes_the_bundle_and_refuses_a_broken_one(atlas):
    built = models.build_bundles(atlas)
    bundle = built['models/cosmic-ray-count.json']
    assert bundle['facts'] == atlas.models['cosmic-ray-count']['facts'] and bundle['version'] == ''
    assert 'cosmic-ray-count' not in built['models/index.json']['models']
    broken = copy.deepcopy(atlas)
    broken.models['cosmic-ray-count']['facts'].pop('spectrum_j0')
    with pytest.raises(models.ModelError):
        models.build_bundles(broken)


@pytest.mark.skipif(NODE is None, reason='node is not installed')
def test_the_model_in_node():
    result = subprocess.run([NODE, '--test', 'tests/cosmic_ray_count_model.test.mjs'], cwd=ROOT,
                            capture_output=True, text=True, timeout=300)
    assert result.returncode == 0, result.stdout + result.stderr
