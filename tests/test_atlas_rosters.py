"""Rosters read from the affiliations printed on papers (scripts/atlas_import.py; ontology A19, A30)."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))

import atlas_import  # noqa: E402

MEMBERSHIPS = {path.stem: json.loads(path.read_text()) for path in (ROOT / 'data' / 'atlas' / 'memberships').glob('*.json')}


def ror(code, name, city, types=('education',), aliases=()):
    return {'id': f'https://ror.org/{code}', 'status': 'active', 'types': list(types), 'links': [], 'established': 1900,
            'names': [{'value': name, 'types': ['ror_display', 'label'], 'lang': 'en'}, *({'value': a, 'types': ['alias'], 'lang': None} for a in aliases)],
            'locations': [{'geonames_details': {'name': city, 'country_code': 'DE', 'country_name': 'Germany', 'lat': 50.0, 'lng': 8.0}}]}


def drafted(line, openalex, records, tmp_path):
    dump = tmp_path / 'ror.json'
    dump.write_text(json.dumps(records))
    work = {'lines': {line: {'authors': 3, 'ror': [f'https://ror.org/{code}' for code in openalex]}}}
    return atlas_import.draft_members(work, {}, {}, atlas_import.Ror(str(dump)))[0]


def test_a_line_is_placed_only_where_its_words_and_openalex_agree(tmp_path):
    records = [ror('aaa', 'Northfield University', 'Northfield'), ror('bbb', 'Southmoor University', 'Southmoor'),
               ror('ccc', 'Ministry of Particles', 'Northfield', ('funder', 'government'))]
    line = 'Department of Physics, Northfield University, Northfield, Germany'
    assert drafted(line, ['aaa'], records, tmp_path)['institution_id'] == ['https://ror.org/aaa']
    # OpenAlex names another place than the line does: a person decides.
    disputed = drafted(line, ['bbb'], records, tmp_path)
    assert 'institution_id' not in disputed and 'Southmoor' in str(disputed['check'])
    # OpenAlex alone is not enough when the line does not name what it says.
    assert 'institution_id' not in drafted('Physics Department, Unknown Town', ['bbb'], records, tmp_path)
    # Nor is a funding body an affiliation.
    assert 'institution_id' not in drafted('Ministry of Particles, Northfield, Germany', ['ccc'], records, tmp_path)


def test_a_row_from_a_paper_claims_no_more_than_the_paper_does():
    for slug, roster in MEMBERSHIPS.items():
        for row in roster['members']:
            if not row['evidence_class'].startswith('publication_affiliation'):
                continue
            where = f"{slug}: {row['institution_id']}"
            assert row['quote'] and row['sources'] and row['locator'], where
            assert row['start'] is None and row['end'] is None, f'{where}: a paper gives no joining or leaving date'
            assert row['known_since'] == row['known_until'] == row['evidence_date'] == roster['as_of'], where


def test_most_collaborations_have_a_roster():
    collaborations = {path.stem for path in (ROOT / 'data' / 'atlas' / 'collaborations').glob('*.json')}
    assert set(MEMBERSHIPS) <= collaborations
    assert len(MEMBERSHIPS) > 0.9 * len(collaborations)


def test_an_author_address_is_dropped_from_an_affiliation_line():
    clean = lambda line: atlas_import.EMAIL.sub("", line).strip(" ;,.")  # noqa: E731
    assert clean("Physics Division, Argonne National Laboratory, Lemont, IL, USA. someone@anl.gov") == "Physics Division, Argonne National Laboratory, Lemont, IL, USA"
    assert clean("DESY, Platanenallee 6, 15738 Zeuthen, Germany; a.b@uni-potsdam.de") == "DESY, Platanenallee 6, 15738 Zeuthen, Germany"
    assert clean("CERN, Geneva") == "CERN, Geneva"


def test_no_roster_row_quotes_an_email_address():
    for path in sorted((ROOT / "data" / "atlas" / "memberships").glob("*.json")):
        for row in json.loads(path.read_text())["members"]:
            assert not re.search(r"[\w.+-]+@[\w-]+\.[a-z]{2,}", row.get("quote") or ""), (path.name, row["quote"])
