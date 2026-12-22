"""The hand-picked landmarks that open the Results list (static/atlas/js/result-types.js)."""
from __future__ import annotations

import json
from pathlib import Path
import subprocess

import pytest

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = """
import { LANDMARK_IDS, RESULT_BANDS, compareLandmarksFirst, resultBand } from './static/atlas/js/result-types.js';
import fs from 'node:fs';
const results = Object.entries(JSON.parse(fs.readFileSync('static/atlas/generated/results.json'))).filter(([id]) => id.startsWith('result:')).map(([, r]) => r);
const sorted = results.slice().sort((a, b) => compareLandmarksFirst(a, b) || String(b.date).localeCompare(String(a.date)));
console.log(JSON.stringify({ ids: LANDMARK_IDS, bands: RESULT_BANDS.map((b) => b.label), order: sorted.map((r) => [r.id, resultBand(r)]) }));
"""


@pytest.fixture(scope='module')
def order() -> dict:
    out = subprocess.run(['node', '--input-type=module', '-e', SCRIPT], cwd=ROOT, capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def test_every_landmark_is_a_result_of_the_atlas_and_is_listed_once(order: dict) -> None:
    missing = [i for i in order['ids'] if not (ROOT / 'data/atlas/results' / f'{i.split(":", 1)[1]}.json').is_file()]
    assert missing == [], 'a renamed or deleted result must leave the landmark list too'
    assert len(order['ids']) == len(set(order['ids']))


def test_the_list_opens_with_the_landmarks_in_the_order_they_were_picked(order: dict) -> None:
    ranked = [i for i, _ in order['order']]
    assert ranked[:len(order['ids'])] == order['ids']
    assert ranked[:2] == ['result:atlas-higgs-observation-2012', 'result:cms-higgs-boson-observation-2012']
    top_quark = ranked.index('result:cdf-top-quark-observation-1995')
    assert top_quark < 10, 'the Higgs boson and the top quark lead the list, whatever their papers call the finding'


def test_the_other_bands_follow_and_no_landmark_appears_twice(order: dict) -> None:
    bands = [band for _, band in order['order']]
    assert bands == sorted(bands)
    assert order['bands'][0] == 'Landmarks' and set(bands) == set(range(len(order['bands'])))
    assert len(order['order']) == len({i for i, _ in order['order']})
