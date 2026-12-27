"""CPC (A61): the data file of "CP violation or mass ordering", its rule, bundle and model."""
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


def findings(record):
    reader = models._cp_counts(record)
    return [(rule, message) for rule, _, message, level in reader.problems if level == 'error']


def test_the_file_passes_and_every_value_is_checked_for_provenance(atlas):
    record = atlas.models['cp-counts']
    assert findings(record) == []
    assert len(models._cp_counts(record).sourced) == len(record['facts']) == len(models.CP_COUNTS_FACTS)


@pytest.mark.parametrize('change', [
    lambda r: r['facts'].pop('nova_signal_nu'),
    lambda r: r['facts']['t2k_predicted_nu_0'].pop('quote'),
    lambda r: r['facts']['t2k_density'].update(unit='kg/m^3'),
    lambda r: r['facts']['nova_signal_nu'].update(value=60.0),
    lambda r: r['facts']['nova_wrong_sign_antinu'].update(value=20.0),
    lambda r: r['facts']['t2k_baseline'].update(value=-295),
    lambda r: r['references'].pop('src:plots-t2k-2023'),
], ids=['missing', 'no-quote', 'unit', 'sum', 'wrong-sign', 'negative', 'reference'])
def test_a_broken_file_is_an_error(atlas, change):
    record = copy.deepcopy(atlas.models['cp-counts'])
    change(record)
    assert findings(record)


def test_the_build_writes_the_bundle_and_refuses_a_broken_one(atlas):
    bundle = models.build_bundles(atlas)['models/cp-counts.json']
    assert bundle['facts'] == atlas.models['cp-counts']['facts'] and bundle['version'] == ''
    assert 'cp-counts' not in models.build_bundles(atlas)['models/index.json']['models']
    broken = copy.deepcopy(atlas)
    broken.models['cp-counts']['facts'].pop('t2k_energy')
    with pytest.raises(models.ModelError):
        models.build_bundles(broken)


@pytest.mark.skipif(NODE is None, reason='node is not installed')
def test_the_model_in_node():
    result = subprocess.run([NODE, '--test', 'tests/cp_counts_model.test.mjs'], cwd=ROOT,
                            capture_output=True, text=True, timeout=120)
    assert result.returncode == 0, result.stdout + result.stderr
