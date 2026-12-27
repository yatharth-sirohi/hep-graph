"""`data/atlas/models/frontier.json` (ontology amendment A46): for one question, today's best
published result beside the goals the next experiments have stated.

A goal is not a measurement.  Goals live only in this file, never in `measurements/` or
`limits/`, so no plot can draw one as a mark; and today's best is read only from the
measurements, the limit curves, or a `stated` result written out as one, never from a goal.
"""
from __future__ import annotations

import math
import re

SLUG = 'frontier'
TYPE = 'frontier'
NOT_STATED = 'not stated'
ONE_SIGMA = '1σ'      # what an uncertainty of a measured value is; a goal may be stated as "3σ"
_WORDS = {1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten'}


def is_frontier(record: dict) -> bool:
    return record.get('type') == TYPE


def _number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value > 0


def _text(value) -> str:
    return value.strip() if isinstance(value, str) else ''


def prints(quote: str, value: float) -> bool:
    """Does `quote` hold the digits of `value` (7.4e-48 -> "7.4"), or its number word?"""
    mantissa = f'{value:.6e}'.split('e')[0].rstrip('0').rstrip('.')
    plain = f'{value:g}'
    word = _WORDS.get(value)
    return any(re.search(rf'(?<![\d.]){re.escape(text)}', quote) for text in (mantissa, plain)) \
        or bool(word and re.search(rf'\b{word}\b', quote))


def _year(paper: dict, date: str = '') -> int | None:
    if date:
        return int(date[:4])
    found = re.match(r'(\d\d)\d\d\.\d+', str(paper.get('arxiv') or ''))
    return 2000 + int(found.group(1)) if found else None


def _relative(point: dict) -> float | None:
    """One standard deviation over the value: the parts of an uncertainty added in quadrature,
    the two sides of an uneven one averaged."""
    parts = point.get('uncertainties') or []
    total = [p for p in parts if p.get('type') == 'total'] or parts
    if not total or not point.get('value'):
        return None
    return math.sqrt(sum(((p['plus'] + p['minus']) / 2) ** 2 for p in total)) / abs(point['value'])


def curve_at(points: list, mass: float) -> float | None:
    """The limit at `mass`, interpolated in the logarithm of both axes; None outside the curve."""
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        if x0 <= mass <= x1 and x1 > x0:
            return y0 * (y1 / y0) ** (math.log(mass / x0) / math.log(x1 / x0))
    return None


def best_of(question: dict, atlas) -> dict | None:
    """Today's best for a question, or None when the Atlas holds none that applies."""
    rule = question.get('best') or {}
    how = rule.get('from')
    if how == 'stated':
        return {k: rule.get(k) for k in ('name', 'experiment_id', 'value', 'level', 'quote', 'locator', 'sources')} \
            | {'paper': {'arxiv': rule.get('arxiv'), 'title': rule.get('title')}, 'year': rule.get('year'),
               'quoted_in': rule.get('quoted_in')}
    found = []
    if how == 'curves':
        for slug, record in sorted(atlas.limits.items()):
            value = curve_at(record.get('points') or [], rule.get('mass_gev')) if record.get('plot') == rule.get('plot') else None
            if value is None:
                continue
            table = record.get('hepdata') or {}
            found.append((value, slug, {
                'name': record.get('label'), 'experiment_id': record.get('experiment_id'), 'value': float(f'{value:.3g}'),
                'level': record['confidence_level']['value'], 'paper': record.get('paper'), 'year': _year(record.get('paper') or {}),
                'quote': None, 'locator': f'HEPData table {table.get("table_doi")}, interpolated at {rule["mass_gev"]} GeV/c² '
                                          '(straight line between the two nearest rows in the logarithms)',
                'sources': record.get('sources') or []}))
    elif how in ('measurements', 'precision'):
        for slug, record in sorted(atlas.measurements.items()):
            if record.get('plot') != rule.get('plot') or record.get('role') != 'data' or record.get('superseded_by'):
                continue
            for point in record.get('points') or []:
                if how == 'measurements':
                    if point.get('series') != rule.get('series') or point.get('kind') != 'limit' or point.get('side') != 'lower':
                        continue
                    value, order = point['value'], -point['value']
                    level = (point.get('level') or {}).get('value') or NOT_STATED
                    display = (point.get('level') or {}).get('display')
                else:
                    share = _relative(point) if point.get('panel') == rule.get('panel') and point.get('kind') == 'value' else None
                    if share is None:
                        continue
                    value = order = float(f'{100 * share:.3g}')
                    level, display = ONE_SIGMA, None
                found.append((order, slug, {
                    'name': record.get('short_label') or record.get('label'), 'experiment_id': record.get('experiment_id'),
                    'value': value, 'level': level, 'level_display': display, 'paper': record.get('paper'), 'year': _year({}, record.get('date') or ''),
                    'quote': point.get('quote'), 'locator': point.get('locator'), 'sources': record.get('sources') or []}))
    return min(found, key=lambda row: (row[0], row[1]))[2] if found else None


def read(reader, record: dict, atlas, schema_name: str) -> None:
    """Report to `reader` (models._Reader's `error` and `cited`) everything wrong with the file."""
    questions, scaling = record.get('questions'), record.get('scaling')
    if record.get('schema') != schema_name or record.get('slug') != SLUG or not isinstance(questions, list) or not questions \
            or not isinstance(scaling, dict) or set(scaling) != {'free', 'background'}:
        reader.error('model-type', (), 'the frontier file needs `schema`, `slug` "frontier", `questions` and `scaling` free and background')
        return
    for key, rule in scaling.items():
        if reader.cited(rule, ('scaling', key)) and rule.get('power') != {'free': 1, 'background': 0.5}[key]:
            reader.error('model-dimension', ('scaling', key, 'power'), 'the power is 1 without background and 0.5 with it')
    ids = [q.get('id') for q in questions]
    if len(set(ids)) != len(ids) or record.get('default') not in ids:
        reader.error('model-type', (), 'question ids are unique and `default` is one of them')
    for n, question in enumerate(questions):
        at = ('questions', n)
        if not all(_text(question.get(k)) for k in ('id', 'group', 'title', 'quantity', 'definition')) \
                or question.get('better') not in ('higher', 'lower') or question.get('kind') not in ('limit', 'precision'):
            reader.error('model-type', at, 'a question needs `id`, `group`, `title`, `quantity`, `definition`, `better` and `kind`')
            continue
        rule = question.get('best') or {}
        if rule.get('from') not in ('measurements', 'precision', 'curves', 'stated', 'none'):
            reader.error('model-type', (*at, 'best'), 'today’s best comes from measurements, precision, curves, a stated result, or none')
        elif rule['from'] == 'stated':
            if reader.cited(rule, (*at, 'best')) and not (_number(rule.get('value')) and prints(rule['quote'], rule['value'])):
                reader.error('model-quote', (*at, 'best'), 'the quote must print the value')
        elif rule['from'] != 'none' and best_of(question, atlas) is None:
            reader.error('model-type', (*at, 'best'), 'no record of the Atlas answers this rule')
        also = question.get('also')       # a published limit shown beside today's best, never as it
        if also is not None and reader.cited(also, (*at, 'also')):
            if not (_number(also.get('value')) and prints(also['quote'], also['value'])):
                reader.error('model-quote', (*at, 'also'), 'the quote must print the value')
            if not _text(also.get('why')):
                reader.error('model-type', (*at, 'also'), 'needs `why` it is not today’s best here')
        for m, goal in enumerate(question.get('goals') or []):
            _goal(reader, goal, (*at, 'goals', m), atlas)
        if not question.get('goals'):
            reader.error('model-type', at, 'a question needs `goals`')


def _goal(reader, goal: dict, at: tuple, atlas) -> None:
    if not reader.cited(goal, at):
        return
    if not all(_text(goal.get(k)) for k in ('id', 'name', 'assumes', 'stated_as')):
        reader.error('model-type', at, 'a goal needs `id`, `name`, `assumes` (or "not stated") and `stated_as`')
    if not (_number(goal.get('value')) and prints(goal['quote'], goal['value'])):
        reader.error('model-quote', (*at, 'value'), 'the quote must print the value')
    year = goal.get('year')
    if not (isinstance(year, int) and 1990 <= year <= 2100):
        reader.error('model-dimension', (*at, 'year'), 'a goal needs the year it was stated')
    level, said = goal.get('level'), f"{goal['quote']} {_text(goal.get('level_quote'))}"
    if bool(_text(goal.get('level_quote'))) != bool(_text(goal.get('level_locator'))):
        reader.error('model-quote', (*at, 'level_quote'), 'a second quote for the level has its own `level_locator`')
    if not (level == NOT_STATED or level == '3σ' and re.search(r'3\s*\$?(σ|\\sigma)', said)
            or _number(level) and level < 1 and re.search(rf'(?<![\d.]){100 * level:g}\s*(\\?%|-?%)', said)):
        reader.error('model-quote', (*at, 'level'), 'a goal needs the confidence level its quote prints, or "not stated"')
    if not isinstance(goal.get('on_scale'), bool) or (goal.get('on_scale') is False) != bool(_text(goal.get('why_off'))):
        reader.error('model-type', (*at, 'on_scale'), 'a goal off the scale says `why_off`, and only then')
    if goal.get('experiment_id') and atlas.get(goal['experiment_id']) is None:
        reader.error('model-type', (*at, 'experiment_id'), 'no such experiment')


def _status(atlas, experiment_id: str | None) -> dict | None:
    """The experiment's status today as its record holds it, with the day it was last checked."""
    record = atlas.get(experiment_id) if experiment_id else None
    if not record or not record.get('status'):
        return None
    checked = max((i.get('verified_at') or '' for i in record.get('intervals') or [] if isinstance(i, dict)), default='')
    return {'status': record['status'], 'checked': checked or None, 'slug': experiment_id.split(':', 1)[1]}


def build(record: dict, atlas) -> dict:
    """The bundle: today's best worked out, each experiment's status, and the sources named."""
    used: set[str] = set()

    def entry(row: dict) -> dict:
        used.update(row.get('sources') or [])
        return {k: v for k, v in row.items() if k not in ('confidence', 'verified_at', 'arxiv', 'title')} \
            | {'paper': row.get('paper') or {'arxiv': row.get('arxiv'), 'title': row.get('title')},
               'record': _status(atlas, row.get('experiment_id'))}

    questions = []
    for question in record['questions']:
        best = best_of(question, atlas)
        questions.append({**{k: v for k, v in question.items() if k not in ('best', 'also', 'goals')},
                          'best': entry(best) if best else None, 'also': entry(question['also']) if question.get('also') else None, 'goals': [entry(g) for g in question['goals']]})
    scaling = {key: entry(rule) for key, rule in record['scaling'].items()}
    sources = {}
    for source_id in sorted(used):
        source = atlas.get(source_id) or {}
        sources[source_id] = {'title': source.get('title'), 'url': source.get('url')}
    return {'schema': record['schema'], 'slug': SLUG, 'title': record['title'], 'default': record['default'],
            'scaling': scaling, 'questions': questions, 'sources': sources, 'version': ''}
