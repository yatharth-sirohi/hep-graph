"""Every experiment gives a reader at least one sourced number (a key figure of its own,
one on a detector of it, or the headline value of one of its results)."""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'data' / 'atlas'


def _records(folder):
    return [json.loads(path.read_text(encoding='utf-8')) for path in sorted((DATA / folder).glob('*.json'))]


def _ids(rows):
    return [row if isinstance(row, str) else row['id'] for row in rows or []]


def _is_number(quantity):
    """A sourced quantity with a figure in it (not a text spec such as "TPC")."""
    if not isinstance(quantity, dict) or not quantity.get('sources'):
        return False
    return quantity.get('value') is not None or quantity.get('min') is not None \
        or bool(re.search(r'\d', str(quantity.get('display') or '')))


class ExperimentNumbersTest(unittest.TestCase):

    def test_every_experiment_has_a_sourced_number(self):
        numbered = set()
        for detector in _records('detectors'):
            if any(_is_number(q) for q in (detector.get('specs') or {}).values()):
                numbered.update(_ids(detector.get('experiment_ids')))
        for result in _records('results'):
            if result.get('key_value') or result.get('key_value_text'):
                numbered.update(_ids(result.get('experiment_ids')))
        without = [
            experiment['id'] for experiment in _records('experiments')
            if experiment['id'] not in numbered
            and not any(_is_number(row.get('quantity')) for row in experiment.get('key_specs') or [])
        ]
        self.assertEqual(without, [])


if __name__ == '__main__':
    unittest.main()
