"""The strip of "Results as a story" (static/atlas/js/views/results-layout.js): years on the axis,
and labels that are never dropped from a landmark or from the timeline's year."""
from __future__ import annotations

import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent.parent


def run(script: str):
    head = "import { LANDMARK_LABELS, MARK, layoutLane, markLabel, yearTicks } from './static/atlas/js/views/results-layout.js';\n"
    out = subprocess.run(['node', '--input-type=module', '-e', head + script], cwd=ROOT, capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def test_every_landmark_has_a_few_words_and_no_other_result_does() -> None:
    ids = run("import { LANDMARK_IDS } from './static/atlas/js/result-types.js';\n"
              "console.log(JSON.stringify([Object.keys(LANDMARK_LABELS), LANDMARK_IDS]));")
    assert sorted(ids[0]) == sorted(ids[1])


def test_a_landmark_says_what_it_found_and_when() -> None:
    out = run("""console.log(JSON.stringify([
      markLabel({ id: 'result:sk-atmospheric-oscillation-evidence-1998', date: { value: '1998-06' } }, 'SK'),
      markLabel({ id: 'result:x', date: '1998' }, 'NOMAD')]));""")
    assert out == ['★ Super-Kamiokande: neutrinos change type, 1998', 'NOMAD']


def test_the_axis_names_at_least_three_years_of_a_short_or_a_long_span() -> None:
    spans = run("console.log(JSON.stringify([[1994.5, 2026.25, 900], [2009.5, 2022.25, 1000], [1954.5, 2026.25, 904]]"
                ".map(([a, b, w]) => ({ ticks: yearTicks(a, b, w), px: w / (b - a) }))));")
    for span in spans:
        assert len(span['ticks']) >= 3
        step = span['ticks'][1] - span['ticks'][0]
        assert 52 <= step * span['px'] < 150, 'a few screenfuls of a phone strip always show two'


def test_owed_labels_survive_a_crowd_and_dimmed_ones_give_way() -> None:
    out = run("""
    const at = (t, label, more = {}) => ({ t, label, must: false, dim: false, ...more });
    const items = [at(2012, 'ATLAS', { must: true }), at(2012.01, 'CMS', { must: true }),
      at(2013, 'dimmed', { dim: true }), at(2014, 'later', { dim: true }), at(2026, 'END', { must: true })];
    const xOf = (t) => (t - 2000) * 10;
    const { placed } = layoutLane(items, { xOf, trackW: 262, padL: 8, padR: 22, band: { left: 120, right: 130 }, measure: (s) => s.length * 7 });
    console.log(JSON.stringify(placed.map((p) => ({ x: p.x, row: p.row, left: p.labelLeft, label: p.item.label, must: p.item.must }))));
    """)
    by = {p['label']: p for p in out}
    assert all(by[name]['left'] is not None for name in ('ATLAS', 'CMS', 'END'))
    assert by['END']['left'] < by['END']['x'], 'at the end of the strip the label goes to the left'
    spans = [(p['row'], p['x'] - 12, p['x'] + 12, p['label']) for p in out]
    spans += [(p['row'], p['left'], p['left'] + len(p['label']) * 7, p['label']) for p in out if p['left'] is not None]
    for row, a, b, name in spans:
        for other_row, c, d, other in spans:
            if row == other_row and name != other:
                assert b <= c + 1.01 or d <= a + 1.01, f'{name} and {other} overlap'


def test_an_owed_label_over_the_band_says_so() -> None:
    out = run("""
    const xOf = (t) => (t - 2000) * 10;
    const items = [{ t: 2025, label: 'a long landmark label', must: true }, { t: 2001, label: 'NOMAD', must: true }];
    const { placed } = layoutLane(items.reverse(), { xOf, trackW: 262, band: { left: 180, right: 190 }, measure: (s) => s.length * 7 });
    console.log(JSON.stringify(placed.map((p) => [p.item.label, p.overBand])));
    """)
    assert dict(out) == {'a long landmark label': True, 'NOMAD': False}
