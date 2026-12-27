"""The daily check on what has gone out of date (scripts/atlas_freshness.py)."""
from __future__ import annotations

import copy
import datetime as dt
from pathlib import Path
import re
import sys

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))

import atlas_freshness  # noqa: E402
from hepgraph.atlas import load  # noqa: E402


@pytest.fixture(scope='module')
def atlas():
    return load.load_atlas(load.DATA_DIR)


def test_a_plan_is_overdue_only_once_its_last_possible_day_is_over(atlas):
    original = atlas.get('experiment:dune')
    record = copy.deepcopy(original)
    record['intervals'] = [{'status': 'planned', 'label': 'first beam', 'start': {'date': '2026-10', 'latest': '2026-11', 'planned': True}, 'end': None}]
    atlas.entities['experiment']['experiment:dune'] = record
    mine = lambda day: [s for i, s in atlas_freshness.overdue_plans(atlas, day) if i == 'experiment:dune']  # noqa: E731
    assert mine(dt.date(2026, 11, 30)) == []
    assert mine(dt.date(2026, 12, 1)) == ['the planned start of its `planned` interval (first beam) was 2026-11']
    atlas.entities['experiment']['experiment:dune'] = original


def test_the_report_counts_what_needs_attention_and_names_it(atlas):
    text, count = atlas_freshness.report(atlas, dt.date(2030, 1, 1))
    assert count > 10 and '## Plans whose date has passed' in text and '`experiment:' in text
    assert 'Worth a look' in text and '`wimp-si`' in text, 'an exclusion plot with nothing new for over a year is named'
    assert re.search(r'^\d+ running collaboration.*\n\n.*\bcms\b', text, re.M), 'a roster three years old is named too'


def test_the_daily_job_runs_this_script_and_can_only_write_issues():
    job = (ROOT / '.github/workflows/atlas-data.yml').read_text()
    assert 'python scripts/atlas_freshness.py --date' in job and re.search(r'^\s+- cron:', job, re.M)
    permissions = re.search(r'^permissions:\n((?:  .+\n)+)', job, re.M).group(1)
    assert permissions == '  contents: read\n  issues: write\n'
