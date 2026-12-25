"""LIGO, Virgo and KAGRA are in the Atlas as multimessenger partners (A38)."""
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data' / 'atlas'
PARTNERS = ('ligo', 'virgo', 'kagra')


def record(kind, slug):
    return json.loads((DATA / kind / f'{slug}.json').read_text(encoding='utf-8'))


class GravitationalWavePartners(unittest.TestCase):
    def test_each_partner_is_on_the_multimessenger_topic_and_says_it_is_a_partner(self):
        for slug in PARTNERS:
            experiment = record('experiments', slug)
            self.assertEqual(experiment['kind'], 'gravitational_wave', slug)
            self.assertIn('topic:multimessenger-astrophysics', experiment['topic_ids'], slug)
            self.assertIn('multimessenger partner', experiment['notes'][0], slug)

    def test_each_interferometer_has_a_sourced_arm_length_and_a_place(self):
        for slug, km in (('ligo-hanford', 4), ('ligo-livingston', 4), ('virgo', 3), ('kagra', 3)):
            detector = record('detectors', slug)
            arm = detector['specs']['arm_length']
            self.assertEqual((arm['value'], arm['unit']), (km, 'km'), slug)
            self.assertIn(f'{km} km', arm['quote'].replace('km-', 'km '), slug)
            site = record('sites', detector['placements'][0]['site_id'].split(':')[1])
            self.assertIsNotNone(site['coordinates'], slug)

    def test_a_geocoded_place_is_marked_approximate(self):
        for slug in ('ligo-hanford', 'ligo-livingston', 'virgo-cascina'):
            self.assertEqual(record('sites', slug)['coordinates']['confidence'], 'approximate', slug)

    def test_the_kind_has_a_label_on_screen(self):
        script = (ROOT / 'static' / 'atlas' / 'js' / 'model.js').read_text(encoding='utf-8')
        self.assertIn("gravitational_wave: 'Gravitational Waves'", script)


if __name__ == '__main__':
    unittest.main()
