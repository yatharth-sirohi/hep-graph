"""Citations a reader can follow: a dead page says so and offers its archived copy (no network)."""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from hepgraph.atlas import linkcheck

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
import atlas_quote_check as qc  # noqa: E402

ARCHIVE = 'https://web.archive.org/web/2026/https://example.org/'


def _source(status, *, error=None, archive=ARCHIVE):
    check = {'last_checked': '2026-12-22', 'http_status': status}
    if error:
        check['error'] = error
    return {'id': 'src:x', 'title': 'A page', 'url': 'https://example.org/', 'archive_url': archive,
            'link_check': check}


@pytest.mark.skipif(shutil.which('node') is None, reason='node is not installed')
def test_a_source_row_offers_the_archived_copy_and_warns_only_for_a_dead_page():
    cases = [_source(503), _source(404, archive=None), _source(None, error='timed out'),
             _source(403), _source(200, archive=None), _source(None, archive=None)]
    run = subprocess.run(['node', str(ROOT / 'tests' / 'citation_health_check.mjs'), json.dumps(cases)],
                         capture_output=True, text=True, check=True, timeout=60)
    rows = json.loads(run.stdout)
    assert [row['warned'] for row in rows] == [True, True, True, False, False, False]
    assert [row['href'] for row in rows] == [ARCHIVE, None, ARCHIVE, ARCHIVE, None, None]
    assert [row['nodes'] for row in rows] == [2, 1, 2, 1, 0, 0]
    assert [row['compared'] for row in rows] == [2, 1, 2, 1, 0, 0]


def test_the_link_checker_never_contacts_inspire(tmp_path):
    record = {'schema': 'hep-atlas/0.2', 'id': 'src:i', 'type': 'src', 'title': 't', 'accessed': '2026-12-22',
              'source_type': 'arxiv', 'url': 'https://inspirehep.net/literature/1'}
    (tmp_path / 'sources').mkdir()
    (tmp_path / 'sources' / 'i.json').write_text(json.dumps(record), encoding='utf-8')
    asked = []
    report = linkcheck.run(tmp_path, fetch=asked.append, sleep=lambda _: None)
    assert asked == [] and report.skipped == [('src:i', 'INSPIRE is never contacted')]


def test_a_406_to_head_is_retried_with_get(monkeypatch):
    methods = []

    def refuse_head(request, timeout):
        methods.append(request.get_method())
        raise linkcheck.urllib.error.HTTPError(request.full_url, 406, 'Not Acceptable', {}, None)

    monkeypatch.setattr(linkcheck.urllib.request, 'urlopen', refuse_head)
    assert linkcheck.check_url('https://arxiv.org/abs/1').http_status == 406
    assert methods == ['HEAD', 'GET']


def test_an_experiment_number_is_not_an_exponent():
    """'94 E799' once read as 94 x 10^799 and stopped the whole quote check."""
    assert 580 in qc.numbers_in('< 580 90 WEAVER 94 E799')
    assert qc.numbers_in('1.5e3 events')[0] == 1500
