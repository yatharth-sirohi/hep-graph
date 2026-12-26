"""EDM (A65): the data file of the neutron electric-dipole tool, its rule, bundle and model."""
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
    reader = models._nedm(record)
    return [(rule, message) for rule, _, message, level in reader.problems if level == 'error']


def test_the_file_passes_and_every_value_is_checked_for_provenance(atlas):
    record = atlas.models['neutron-edm']
    assert findings(record) == []
    assert len(models._nedm(record).sourced) == len(record['facts']) == len(models.NEDM_FACTS)
    assert all(atlas.get(source) for source in record['references'])


@pytest.mark.parametrize('change', [
    lambda r: r['facts'].pop('psi_field'),
    lambda r: r['facts']['psi_cycles'].pop('quote'),
    lambda r: r['facts']['psi_field'].update(unit='V/cm'),
    lambda r: r['facts']['n2_visibility'].update(value=1.2),
    lambda r: r['facts']['psi_limit'].update(value=1.1),
    lambda r: r['facts']['psi_linewidth'].update(value=5.4),
    lambda r: r['facts']['storage_tau_fast'].update(value=200),
    lambda r: r['facts']['dead_time'].update(value=-120),
    lambda r: r['references'].pop('src:precision-2-psi-nedm-prl-2020-arxiv'),
], ids=['missing', 'no-quote', 'unit', 'visibility', 'limit', 'width', 'storage', 'negative', 'reference'])
def test_a_broken_file_is_an_error(atlas, change):
    record = copy.deepcopy(atlas.models['neutron-edm'])
    change(record)
    assert findings(record)


def test_the_build_writes_the_bundle_and_refuses_a_broken_one(atlas):
    bundle = models.build_bundles(atlas)['models/neutron-edm.json']
    assert bundle['facts'] == atlas.models['neutron-edm']['facts'] and bundle['version'] == ''
    assert 'neutron-edm' not in models.build_bundles(atlas)['models/index.json']['models']
    broken = copy.deepcopy(atlas)
    broken.models['neutron-edm']['facts'].pop('psi_time')
    with pytest.raises(models.ModelError):
        models.build_bundles(broken)


@pytest.mark.skipif(NODE is None, reason='node is not installed')
def test_the_model_in_node():
    result = subprocess.run([NODE, '--test', 'tests/neutron_edm_model.test.mjs'], cwd=ROOT,
                            capture_output=True, text=True, timeout=120)
    assert result.returncode == 0, result.stdout + result.stderr


def test_the_page_is_hooked_in_once():
    from hepgraph.atlas.pages import VIEW_PAGES

    js = Path(__file__).resolve().parents[1] / "static" / "atlas" / "js"
    assert VIEW_PAGES["view/neutron-edm"][0] == "The four knobs of a neutron electric-dipole search"
    rows = (js / "views" / "activity-rows.js").read_text(encoding="utf-8")
    assert rows.count("href: '/atlas/view/neutron-edm'") == 1
    assert "edm: state.edm" in (js / "views" / "host.js").read_text(encoding="utf-8")
