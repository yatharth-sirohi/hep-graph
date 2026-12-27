"""Physics plots (ontology amendment A33): `data/atlas/plots/<plot>.json` (the definitions)
and `data/atlas/measurements/<slug>.json` (each paper's points).

`validate.py`, `build.py` and `pages.py` call `check`, `build_bundles` and `pages`.  This
module may import `schema` (and `load`), never `validate`, `build` or `pages`: they import it.

A definition holds axes, panels, series and words and no measured value.  A measurement file
holds one paper's points, each with its verbatim quote; the number stored must be the number
that `as_written`, copied from that quote, says (after a stated conversion).  The `wimp-si`
plot has no measurement files: its points are adapted from `data/atlas/limits/`.

The records are `atlas.plots` and `atlas.measurements`, keyed by slug.  With no records,
every function returns nothing, so that the build writes no `plots/` file at all.
"""
from __future__ import annotations

import datetime as _dt
import json
import math
import re

from . import schema

ADAPTERS: tuple[str, ...] = ('limits:wimp-si',)
EXCLUDED_SIDES: tuple[str, ...] = ('above', 'below', 'right', 'inside')
CONFIDENCE: tuple[str, ...] = ('verified', 'derived', 'approximate', 'uncertain')
SHORT_LABEL_MAX = 24
DEFINITION_MAX = 120
REL_TOL = 1e-6                                     # the stored number against its printed form
BANDS_MAX = {'average': 1, 'prediction': 2}        # per history panel
MODEL_NAMES = ('KSVZ', 'DFSZ')                    # what `model-line` may name
_MAXIMAL = re.compile(r'maximal(ly)?[\s-]+mix|full[\s-]+mixing', re.I)
SAME_RANGE = 0.1                                   # overlap (of the narrower range) that is one search
FREQUENCY_UNITS = {'Hz': 1.0, 'kHz': 1e3, 'MHz': 1e6, 'GHz': 1e9, 'THz': 1e12}


# ---------------------------------------------------------------------------
# Numbers as papers print them
# ---------------------------------------------------------------------------

_SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺'


def _plain(text: str) -> str:
    """`as_written` without TeX, spaces and thousands separators: `3.8x10^26`."""
    text = re.sub(f'[{_SUPERSCRIPTS}]+', lambda m: '^' + m.group(0).translate(
        str.maketrans(_SUPERSCRIPTS, '0123456789-+')), text)
    text = text.replace('−', '-').replace('×', 'x').replace('·', 'x')
    text = re.sub(r'\\(times|cdot)', 'x', text)
    text = re.sub(r'\\[,;:! ]|\\left|\\right|[{}$~]', '', text)
    text = re.sub(r'\s+', '', text)
    return re.sub(r'(?<=\d),(?=\d{3}(?!\d))', '', text)


_NUMBER = re.compile(r'([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:(?:x10\^?|[eE])([+-]?\d+))?')
_POWER = re.compile(r'10\^([+-]?\d+)')


def parse_number(as_written) -> float | None:
    """The one number `as_written` states, or None.  A leading `<`, `>` or `~` and a
    trailing uncertainty in brackets, as in `116592057(25)`, are not part of it."""
    if not isinstance(as_written, str):
        return None
    text = re.sub(r'^(?:\\(?:leq?|geq?|sim|lesssim|approx)|[<>=≤≥≲~])+', '', _plain(as_written))
    text = re.sub(r'\([\d.]+\)(?=$|x10|[eE])', '', text)
    if match := _POWER.fullmatch(text):
        return float(f'1e{match.group(1)}')
    if match := _NUMBER.fullmatch(text):
        return float(f'{match.group(1)}e{match.group(2) or 0}')
    return None


def parse_uncertainty(as_written, centre=None, kind=None) -> tuple[float, float] | None:
    """(minus, plus) as printed: one number for both sides, a `+a` and a `-b`, or `(61)`,
    which counts in the last printed digits of `centre`: `7.73(61)` is 7.73 +- 0.61.
    A stacked pair, `^{+a+b}_{-c-d}`, is read by `kind`: the first of each side is `stat`, the
    second `syst` (the order papers print them in; the point's quote should say so)."""
    if not isinstance(as_written, str):
        return None
    if bracket := re.fullmatch(r'\((\d+)\)', _plain(as_written)):
        number = _NUMBER.fullmatch(re.sub(r'\(\d+\)(?=$|x10|[eE])', '', _plain(centre or '')))
        if not number:
            return None
        places = len(number.group(1).partition('.')[2])
        side = float(f'{bracket.group(1)}e{int(number.group(2) or 0) - places}')
        return side, side
    single = parse_number(as_written)
    if single is not None:
        return abs(single), abs(single)
    text = _plain(as_written).replace('_', ' ').replace('^', ' ')
    text = re.sub(r'\\pm|±', '', text)
    plus = re.findall(r'\+(\d*\.?\d+)', text)
    minus = re.findall(r'-(\d*\.?\d+)', text)
    if len(plus) == 1 and len(minus) == 1:
        return float(minus[0]), float(plus[0])
    if len(plus) == len(minus) == 2 and kind in ('stat', 'syst'):
        side = ('stat', 'syst').index(kind)
        return float(minus[side]), float(plus[side])
    return None


# What may stand between a number and the `x 10^n` that belongs to it, in TeX or plain text.
_TIMES = r'(?:×|\\times|\\cdot|x(?=[\s{]*10))'
_GAP = r'(?:\s|\\[,;:! ]|[{}$~)\]])*'
_POWER_FOLLOWS = re.compile(f'{_GAP}{_TIMES}{_GAP}10')


def quoted_whole(quote: str, as_written: str, unit: str | None = None, at: int | None = None) -> bool:
    """Whether the quote prints `as_written` as a whole number and not as a piece of a
    longer one: `3.8` is not in `13.8`, nor `0.084` in `0.0841`.  With `unit` given (a
    number stored without conversion), a power of ten beside it may be left out only when
    the unit holds one, as `10^-11` does.  With `at`, only the occurrence there counts."""
    start = quote.find(as_written) if at is None else at
    while start >= 0:
        before, after = quote[:start], quote[start + len(as_written):]
        cut = (as_written[0] in '.0123456789' and re.search(r'\d\.?$', before)) \
            or (re.match(r'\d{3}(?!\d)', as_written) and re.search(r'\d(,|\\,)$', before)) \
            or (as_written[-1].isdigit() and re.match(f'\\.?\\d|[{_SUPERSCRIPTS}]', after))
        if unit is not None and not unit.startswith('10^'):
            cut = cut or _POWER_FOLLOWS.match(after) \
                or (as_written.startswith('10') and re.search(f'{_TIMES}{_GAP}$', before))
        if not cut:
            return True
        start = quote.find(as_written, start + 1) if at is None else -1
    return False


def _number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _close(a: float, b: float) -> bool:
    return math.isclose(a, b, rel_tol=REL_TOL, abs_tol=0.0)


# ---------------------------------------------------------------------------
# Conversions
# ---------------------------------------------------------------------------

class ConversionError(ValueError):
    pass


def _quoted_constant(inputs: dict, name: str) -> float:
    node = inputs.get(name)
    if not isinstance(node, dict) or not _number(node.get('value')):
        raise ConversionError(f'`inputs.{name}` is a sourced value: value, as_written, quote, locator, sources')
    parsed = parse_number(node.get('as_written'))
    if parsed is None or not _close(parsed, node['value']) or node['as_written'] not in str(node.get('quote')):
        raise ConversionError(f'`inputs.{name}`: the value must be its `as_written`, copied from its quote')
    return float(node['value'])


def converter(conversion: dict, measurements: dict | None = None):
    """The function from the number a paper prints to the number stored."""
    if not isinstance(conversion, dict) or conversion.get('rule') not in schema.PLOT_CONVERSIONS:
        raise ConversionError(f'`conversion.rule` is one of {list(schema.PLOT_CONVERSIONS)}')
    rule = conversion['rule']
    inputs = conversion.get('inputs') or {}
    if rule == 'scale':
        factor = inputs.get('factor')
        if not (_number(factor) and factor > 0 and _close(10.0 ** round(math.log10(factor)), factor)):
            raise ConversionError('`inputs.factor` is a power of ten')
        return lambda value: value * factor
    if rule == 'sin2-from-tan2':
        return lambda t: t / (1 + t)
    if rule == 'sin2-from-sin2-2theta-low':
        def low(s):
            if not 0 <= s <= 1:
                raise ConversionError('sin²2θ lies between 0 and 1')
            return (1 - math.sqrt(1 - s)) / 2
        return low
    if rule == 'sin2-from-degrees':
        return lambda degrees: math.sin(math.radians(degrees)) ** 2
    if rule == 'mass-from-frequency':
        scale = FREQUENCY_UNITS.get(inputs.get('frequency_unit'))
        if scale is None:
            raise ConversionError(f'`inputs.frequency_unit` is one of {list(FREQUENCY_UNITS)}')
        h, e = _quoted_constant(inputs, 'h'), _quoted_constant(inputs, 'e')
        return lambda frequency: h * frequency * scale / e          # eV/c^2
    # ksvz-multiple: a multiple of the KSVZ line at the stated mass.
    # model-line: the paper excludes a named model and prints no number; the named line itself.
    slug, _, key = str(inputs.get('line')).partition('#')
    line = next((p for p in ((measurements or {}).get(slug) or {}).get('points') or []
                 if p.get('key') == key and p.get('kind') == 'line'), None)
    mass = inputs.get('mass')
    if line is None or not (_number(mass) and mass > 0):
        raise ConversionError('`inputs` name a `line` point ("<file>#<key>") and the `mass` in eV')
    if rule == 'model-line':
        return lambda _: _line_value(line, mass)
    return lambda multiple: multiple * _line_value(line, mass)


def _line_value(point: dict, x: float) -> float:
    law = point.get('power_law')
    if law:
        return law['coefficient'] * x ** law['exponent']
    return 10 ** (point['slope'] * math.log10(x) + point['intercept_log10'])


# ---------------------------------------------------------------------------
# Shared reading of the records
# ---------------------------------------------------------------------------

def _points(record: dict) -> list[dict]:
    points = record.get('points')
    return [p for p in points if isinstance(p, dict)] if isinstance(points, list) else []


def _panels(plot: dict) -> dict[str, dict]:
    return {p.get('id'): p for p in plot.get('panels') or [] if isinstance(p, dict)}


def _drawn(point: dict) -> bool:
    return point.get('draw', True) is not False


def _history(panel: dict) -> bool:
    return (panel.get('x') or {}).get('kind') == 'year'


def _adapter_rows(atlas, plot: dict) -> list[dict]:
    """The limit files an adapted plot draws."""
    name = str(plot.get('adapter') or '').partition(':')[2]
    rows = [row for row in atlas.limits.values() if row.get('plot') == name]
    return sorted(rows, key=lambda row: (row.get('order', 0), row['slug']))


def _paper_keys(record: dict) -> set[str]:
    paper = record.get('paper') or {}
    return {f'{k}:{str(paper[k]).lower()}' for k in ('arxiv', 'doi') if paper.get(k)}


# ---------------------------------------------------------------------------
# Supersession
# ---------------------------------------------------------------------------

def _named(record: dict, point: dict) -> tuple[str, str] | None:
    """(file, series) a point says replaced it: its own `superseded_by`, else its file's;
    `"<slug>"` means the point's own series, `"<slug>#<series>"` the named one."""
    raw = point.get('superseded_by') or record.get('superseded_by')
    if not isinstance(raw, str):
        return None
    slug, _, series = raw.partition('#')
    return slug, series or point.get('series')


def _in_series(record: dict, panel, series) -> list[dict]:
    return [p for p in _points(record) if _drawn(p) and p.get('panel') == panel and p.get('series') == series]


def successor(record: dict, point: dict, measurements: dict) -> str | None:
    """The file that replaces this point: the one it names, and only if that file draws a
    result in the same panel and series (or the named series).  A later paper says nothing
    about a quantity it does not report."""
    named = _named(record, point)
    if named is None or not _in_series(measurements.get(named[0]) or {}, point.get('panel'), named[1]):
        return None
    return named[0]


def includes(record: dict, slug: str) -> bool:
    """Whether some point of this file says, in its paper's words, that it holds the data of `slug`."""
    return any(slug in (p.get('includes_data_of') or []) and p.get('includes_quote') for p in _points(record))


def _experiment(record: dict) -> tuple:
    return record.get('experiment_id'), record.get('experiment_name')


def _check_experiment_pages(ctx, bad, record: dict):
    """`experiment_page_ids`: the experiment pages that tell the story of a name that has no
    record of its own (a predecessor, one part of an experiment, or a combination of several)."""
    pages = record.get('experiment_page_ids')
    if pages is None:
        return
    at = ('experiment_page_ids',)
    if record.get('experiment_id'):
        yield bad('measurement-reference', at, 'only a file with `experiment_name` has `experiment_page_ids`')
    if not isinstance(pages, list) or not pages or len(set(map(str, pages))) != len(pages):
        yield bad('measurement-reference', at, 'a list of experiment ids, each once')
        return
    for experiment_id in pages:
        found = ctx.atlas.get(experiment_id) if isinstance(experiment_id, str) else None
        if found is None or schema.id_type(found.get('id', '')) != 'experiment':
            yield bad('measurement-reference', at, f'{experiment_id!r} is not an experiment')


def _check_superseded(ctx, bad, slug: str, record: dict):
    """Every `superseded_by` of a file and of its points."""
    measurements = ctx.atlas.measurements
    points = _points(record)
    claims = [(('superseded_by',), record.get('superseded_by'), points)]
    claims += [(('points', i, 'superseded_by'), p.get('superseded_by'), [p])
               for i, p in enumerate(points) if p.get('superseded_by') is not None]
    for at, raw, rows in claims:
        if raw is None:
            continue
        name, _, series = str(raw).partition('#')
        target = measurements.get(name)
        same = target is not None and _experiment(target) == _experiment(record)
        if (target is None or name == slug or target.get('plot') != record.get('plot')
                or not (same or includes(target, slug))
                or (str(target.get('date')) < str(record.get('date')) and not _channel_of_combination(record, target))):
            yield bad('measurement-superseded', at,
                      f'{raw!r} must be a later file on the same plot, of the same experiment or one '
                      f'whose point names this file in `includes_data_of`')
            continue
        found = [(p, _in_series(target, p.get('panel'), series or p.get('series'))) for p in rows]
        if at[0] == 'points' or series:
            if not any(theirs for _, theirs in found):
                yield bad('measurement-superseded', at, f'{name} draws nothing in the series that {raw!r} names')
                continue
        elif not any(theirs for _, theirs in found) and any(_drawn(p) for p in rows):
            yield bad('measurement-superseded', at, f'{name} draws nothing in any series of this file')
            continue
        for point, theirs in found:
            if theirs and point.get('run') and not includes(target, slug) \
                    and all(other.get('run') != point['run'] for other in theirs):
                yield bad('measurement-superseded', at,
                          f'a result of {point["run"]} is not replaced by another run unless the later '
                          f'paper says it includes the data (`includes_data_of`)')
                break


def _check_includes(ctx, bad, at, record: dict, point: dict):
    named = point.get('includes_data_of')
    if named is None:
        return
    if not (isinstance(named, list) and named):
        yield bad('measurement-superseded', (*at, 'includes_data_of'), '`includes_data_of` is a list of files')
        return
    for name in named:
        earlier = ctx.atlas.measurements.get(name)
        if earlier is None or earlier.get('plot') != record.get('plot') \
                or str(earlier.get('date')) > str(record.get('date')):
            yield bad('measurement-superseded', (*at, 'includes_data_of'),
                      f'{name!r} is not an earlier file of the same plot')
    if not point.get('includes_quote') or not point.get('includes_locator'):
        yield bad('measurement-quote', (*at, 'includes_quote'),
                  '`includes_data_of` needs the later paper\'s words: `includes_quote` and `includes_locator`')


# ---------------------------------------------------------------------------
# Validation
# ---------------------------------------------------------------------------

def check(ctx):
    """The validator's findings about `ctx.atlas.plots` and `ctx.atlas.measurements`."""
    claimed: dict[str, str] = {}
    for slug, plot in sorted(ctx.atlas.plots.items()):
        yield from _check_plot(ctx, slug, plot, claimed)
    seen: dict[tuple, str] = {}
    current: dict[tuple, str] = {}
    for slug, record in sorted(ctx.atlas.measurements.items()):
        yield from _check_measurement(ctx, slug, record, seen, current)


def _check_plot(ctx, slug: str, plot: dict, claimed: dict[str, str]):
    path = f'plots/{slug}.json'

    def bad(rule, tokens, message):
        return ctx.finding(rule, path, tokens, message)

    for key in ('title', 'description'):
        if not isinstance(plot.get(key), str) or not plot[key].strip():
            yield bad('plot-definition', (key,), f'`{key}` is required')
    if plot.get('schema') != schema.SCHEMA_TAG or plot.get('type') != 'plot':
        yield bad('plot-definition', ('type',), f'`schema` is {schema.SCHEMA_TAG!r} and `type` is "plot"')
    if plot.get('status') not in schema.PLOT_STATUSES:
        yield bad('plot-definition', ('status',), f'`status` is one of {list(schema.PLOT_STATUSES)}')
    if not isinstance(plot.get('order'), int) or not isinstance(plot.get('aliases'), list):
        yield bad('plot-definition', ('order',), '`order` is a whole number and `aliases` a list')
    adapter = plot.get('adapter')
    if adapter is not None and adapter not in ADAPTERS:
        yield bad('plot-definition', ('adapter',), f'`adapter` is one of {list(ADAPTERS)}')
    panels = plot.get('panels')
    if not isinstance(panels, list) or not panels or not all(isinstance(p, dict) for p in panels):
        yield bad('plot-definition', ('panels',), '`panels` is a list with at least one panel')
        return
    ids = [p.get('id') for p in panels]
    if len(set(ids)) != len(ids) or not all(isinstance(i, str) and i for i in ids):
        yield bad('plot-definition', ('panels',), f'panel ids are unique names: {ids}')
    if plot.get('default_panel') not in ids:
        yield bad('plot-definition', ('default_panel',), f'no panel {plot.get("default_panel")!r}')

    for index, panel in enumerate(panels):
        at = ('panels', index)
        x, y = panel.get('x') or {}, panel.get('y') or {}
        for key in ('title', 'short'):
            if not panel.get(key):
                yield bad('plot-definition', (*at, key), f'`{key}` is required')
        if x.get('kind') not in ('year', 'log', 'linear') or not x.get('label'):
            yield bad('plot-definition', (*at, 'x'), '`x` needs a `label` and a `kind`: year, log or linear')
        if y.get('kind') not in ('log', 'linear') or not y.get('label'):
            yield bad('plot-definition', (*at, 'y'), '`y` needs a `label` and a `kind`: log or linear')
        if y.get('unit') not in schema.PLOT_UNITS or x.get('unit', '') not in schema.PLOT_UNITS:
            yield bad('plot-definition', (*at, 'y', 'unit'), f'a unit is one of {list(schema.PLOT_UNITS)}')
        if not _number(y.get('offset', 0)):
            yield bad('plot-definition', (*at, 'y', 'offset'), '`offset` is a number')
        for name, axis in (('x', x), ('y', y)):
            domain = axis.get('domain')
            if domain is not None and not (isinstance(domain, list) and len(domain) == 2
                                           and all(_number(v) for v in domain) and domain[0] < domain[1]):
                yield bad('plot-definition', (*at, name, 'domain'), '`domain` is null or [low, high]')
        series = panel.get('series')
        if not isinstance(series, list) or not all(isinstance(s, dict) and s.get('id') and s.get('label')
                                                   for s in series):
            yield bad('plot-definition', (*at, 'series'), '`series` is a list of {id, label, style}')
        else:
            names = [s['id'] for s in series]
            styles = [s.get('style') for s in series if s.get('style') is not None]
            if len(set(names)) != len(names):
                yield bad('plot-definition', (*at, 'series'), f'duplicate series id in {names}')
            if len(set(styles)) != len(styles) or not all(
                    isinstance(s, int) and 0 <= s < schema.PLOT_MAX_STYLES for s in styles):
                yield bad('plot-definition', (*at, 'series'),
                          f'`style` is 0 to {schema.PLOT_MAX_STYLES - 1}, used once in a panel '
                          f'(null for a series that only holds bands or lines): {styles}')
        if not isinstance(panel.get('left_out'), list):
            yield bad('plot-definition', (*at, 'left_out'), '`left_out` is a list of sentences')
        for key, limit in (('lede', schema.PLOT_LEDE_MAX_WORDS), ('read', schema.PLOT_READ_MAX_WORDS)):
            words = panel.get(key)
            if not isinstance(words, str) or (plot.get('status') == 'published' and not words.strip()):
                yield bad('plot-words', (*at, key), f'a published panel needs a `{key}`')
            elif len(words.split()) > limit or re.search(r'[0-9]', words):
                yield bad('plot-words', (*at, key),
                          f'`{key}` is at most {limit} words with no digit: a number on screen is a sourced point')

    topics = plot.get('topics')
    for index, row in enumerate(topics if isinstance(topics, list) else []):
        row = row if isinstance(row, dict) else {}
        topic = row.get('topic_id')
        record = ctx.atlas.get(topic) if isinstance(topic, str) else None
        if record is None or schema.id_type(record.get('id', '')) != 'topic':
            yield bad('plot-topic', ('topics', index), f'{topic!r} is not a topic of the Atlas')
        elif row.get('panel') not in ids:
            yield bad('plot-topic', ('topics', index), f'no panel {row.get("panel")!r}')
        elif topic in claimed:
            yield bad('plot-topic', ('topics', index), f'{topic} already has the plot {claimed[topic]!r}')
        else:
            claimed[topic] = slug
    if not isinstance(topics, list):
        yield bad('plot-topic', ('topics',), '`topics` is a list of {topic_id, panel}')

    own = [r for r in ctx.atlas.measurements.values() if r.get('plot') == slug]
    for index, panel in enumerate(panels):
        rows = [(r, p) for r in own for p in _points(r) if p.get('panel') == panel.get('id') and _drawn(p)]
        count = len(_adapter_rows(ctx.atlas, plot)) if adapter else len(rows)
        if plot.get('status') == 'published' and count < schema.PLOT_MIN_POINTS:
            yield bad('plot-too-few', ('panels', index),
                      f'{count} drawn points; a published panel needs {schema.PLOT_MIN_POINTS}')
        if _history(panel):
            for role, most in BANDS_MAX.items():
                bands = sum(1 for r, _ in rows if r.get('role') == role)
                if bands > most:
                    yield bad('plot-bands', ('panels', index),
                              f'{bands} {role} bands; at most {most}. Draw earlier combinations as marks of '
                              f'their own series, with `role` "data" and `definition` "combination"')


def _check_measurement(ctx, slug: str, record: dict, seen: dict, current: dict):
    path = f'measurements/{slug}.json'

    def bad(rule, tokens, message, level='error'):
        return ctx.finding(rule, path, tokens, message, level=level)

    if 'EXAMPLE' in json.dumps(record, ensure_ascii=False):
        yield bad('measurement-example', (), 'the word EXAMPLE marks an illustration, not data')
    if record.get('schema') != schema.SCHEMA_TAG or record.get('type') != 'measurement':
        yield bad('measurement-kind', ('type',), f'`schema` is {schema.SCHEMA_TAG!r}, `type` is "measurement"')
    for key in ('label', 'short_label'):
        if not isinstance(record.get(key), str) or not record[key].strip():
            yield bad('measurement-kind', (key,), f'`{key}` is required')
    if len(str(record.get('short_label'))) > SHORT_LABEL_MAX:
        yield bad('measurement-kind', ('short_label',), f'at most {SHORT_LABEL_MAX} characters')
    if record.get('role') not in schema.PLOT_ROLES:
        yield bad('measurement-kind', ('role',), f'`role` is one of {list(schema.PLOT_ROLES)}')

    paper = record.get('paper') if isinstance(record.get('paper'), dict) else {}
    if not (paper.get('arxiv') or paper.get('doi')) or not paper.get('title'):
        yield bad('measurement-paper', ('paper',), '`paper` needs an arXiv number or a DOI, and a title')
    if re.search(r'\s', str(paper.get('doi') or '')):
        yield bad('measurement-paper', ('paper', 'doi'), 'one DOI, with no space; a second one goes in a note')

    date = record.get('date')
    day = schema.as_date(date) if isinstance(date, str) and re.fullmatch(r'\d{4}(-\d\d(-\d\d)?)?', date) else None
    if (day is None or record.get('date_kind') not in schema.RESULT_DATE_KINDS
            or not record.get('date_quote') or not record.get('date_locator')):
        yield bad('measurement-date', ('date',), '`date` needs a readable value, a `date_kind` '
                  f'({", ".join(schema.RESULT_DATE_KINDS)}), a `date_quote` and a `date_locator`')
    elif day > ctx.build_date:
        yield bad('measurement-date', ('date',), f'{date} is after the build date')

    plot = ctx.atlas.plots.get(record.get('plot'))
    if plot is None or plot.get('adapter'):
        yield bad('measurement-reference', ('plot',),
                  f'no plot {record.get("plot")!r} takes measurement files')
        return
    experiment_id, name = record.get('experiment_id'), record.get('experiment_name')
    if bool(experiment_id) == bool(name):
        yield bad('measurement-reference', ('experiment_id',),
                  'exactly one of `experiment_id` and `experiment_name`')
    elif experiment_id:
        found = ctx.atlas.get(experiment_id)
        if found is None or schema.id_type(found.get('id', '')) != 'experiment':
            yield bad('measurement-reference', ('experiment_id',), f'{experiment_id!r} is not an experiment')
    yield from _check_experiment_pages(ctx, bad, record)
    result_id = record.get('result_id')
    if result_id is not None:
        result = ctx.atlas.get(result_id)
        if result is None or schema.id_type(result.get('id', '')) != 'result':
            yield bad('measurement-reference', ('result_id',), f'{result_id!r} is not a result')
        else:
            if experiment_id and experiment_id not in (result.get('experiment_ids') or []):
                yield bad('measurement-reference', ('result_id',), f'{result_id} is not of {experiment_id}')
            publication = result.get('publication') or {}
            for key in ('arxiv', 'doi'):
                ours, theirs = paper.get(key), publication.get(key)
                if ours and theirs and str(ours).lower() != str(theirs).lower():
                    yield bad('measurement-reference', ('result_id',),
                              f'{result_id} reports another paper ({key} {theirs}, not {ours})')
                    break

    file_sources = record.get('sources')
    if not isinstance(file_sources, list) or not file_sources:
        yield bad('measurement-reference', ('sources',), '`sources` lists the sources that hold the quotes')

    yield from _check_superseded(ctx, bad, slug, record)

    points = record.get('points')
    if not isinstance(points, list) or not points or len(_points(record)) != len(points):
        yield bad('measurement-kind', ('points',), '`points` is a list with at least one point')
        return
    panels = _panels(plot)
    keys = [p.get('key') for p in points]
    for index, point in enumerate(points):
        at = ('points', index)
        key = point.get('key')
        if not key or keys.count(key) > 1:
            yield bad('measurement-kind', (*at, 'key'), 'each point has its own `key`')
        identities = [(paper_key, record.get('plot'), point.get('panel'), key) for paper_key in _paper_keys(record)]
        other = next((seen[i] for i in identities if i in seen and seen[i] != slug), None)
        if other:
            yield bad('measurement-duplicate', at, f'{other} gives the same paper, panel and key')
        seen.update(dict.fromkeys(identities, slug))

        panel = panels.get(point.get('panel'))
        series = {s.get('id'): s for s in (panel or {}).get('series') or []}
        if panel is None or point.get('series') not in series:
            yield bad('measurement-reference', (*at, 'series'),
                      f'no series {point.get("series")!r} in panel {point.get("panel")!r}')
            continue

        own = point.get('sources', file_sources)
        own = own if isinstance(own, list) else []
        missing = [s for s in own if ctx.source(s) is None]
        if missing or ('sources' in point and not own):
            yield bad('measurement-reference', (*at, 'sources'), f'not sources of the Atlas: {missing or own}')
        elif own:
            yield from ctx.provenance(path, at, {**point, 'sources': own})

        yield from _check_point(ctx, bad, at, record, point, panel, series[point['series']])
        yield from _check_includes(ctx, bad, at, record, point)

        if _drawn(point) and experiment_id and successor(record, point, ctx.atlas.measurements) is None:
            identity = (record.get('plot'), point.get('panel'), point.get('series'), experiment_id,
                        point.get('channel'), point.get('run'))   # nor one channel or run another
            span = _span(point)
            earlier = current.setdefault(identity, [])
            other = next((s for s, theirs in earlier if s != slug and _same_range(span, theirs)), None)
            if other:
                yield bad('measurement-same-experiment', at,
                          f'{other} is also a current result of {experiment_id} here: '
                          f'is one of them superseded?', level='warning')
            earlier.append((slug, span))


def _span(point: dict) -> tuple[float, float] | None:
    """The range of x a `bound` covers; None for every other kind."""
    x = point.get('x')
    if point.get('kind') != 'bound':
        return None
    low, high = x if isinstance(x, list) and len(x) == 2 else (x, x)
    low, high = (0 if low is None else low), (math.inf if high is None else high)
    return (low, high) if _number(low) and (_number(high) or high == math.inf) else None


def _same_range(a, b) -> bool:
    """Whether two current results of one experiment cover the same ground.  Searches of
    different mass ranges do not replace each other; anything without a range is the same."""
    if a is None or b is None:
        return True
    shared = min(a[1], b[1]) - max(a[0], b[0])
    narrower = min(a[1] - a[0], b[1] - b[0])
    return shared >= 0 if narrower == 0 else shared > SAME_RANGE * narrower


def _channel_of_combination(record: dict, target: dict) -> bool:
    """A result of one decay channel (every drawn point names its `channel`) may be replaced by a
    combination of channels (no drawn point names one) that was made public before it."""
    def channels(row):
        return [bool(p.get('channel')) for p in _points(row) if _drawn(p)]
    mine, theirs = channels(record), channels(target)
    return bool(mine) and all(mine) and bool(theirs) and not any(theirs)


def _check_point(ctx, bad, at, record: dict, point: dict, panel: dict, series: dict):
    quote = point.get('quote')
    if not isinstance(quote, str) or not quote.strip() or not point.get('locator'):
        yield bad('measurement-quote', (*at, 'quote'), 'every point needs its verbatim `quote` and a `locator`')
        quote = ''
    elif len(quote) > schema.QUOTE_MAX_CHARS:
        # `quote-too-long` is already reported with the provenance rules.
        pass
    if point.get('unit') != (panel.get('y') or {}).get('unit'):
        yield bad('measurement-unit', (*at, 'unit'),
                  f'`unit` is the panel\'s, {(panel.get("y") or {}).get("unit")!r}')
    if point.get('confidence') not in CONFIDENCE or not point.get('verified_at'):
        yield bad('measurement-kind', (*at, 'confidence'), '`confidence` and `verified_at` are required')
    if len(str(point.get('definition') or '')) > DEFINITION_MAX:
        yield bad('measurement-kind', (*at, 'definition'), f'at most {DEFINITION_MAX} characters')
    if point.get('priority', 0) not in (0, 1, 2, 3):
        yield bad('measurement-kind', (*at, 'priority'), '`priority` is 0 to 3')

    kind = point.get('kind')
    history = _history(panel)
    allowed = schema.PLOT_KINDS_HISTORY if history else schema.PLOT_KINDS_PLANE
    if kind not in allowed:
        yield bad('measurement-kind', (*at, 'kind'), f'this panel takes {list(allowed)}, not {kind!r}')
        return
    if series.get('style') is None and record.get('role') == 'data' and _drawn(point):
        yield bad('measurement-kind', (*at, 'series'), 'a series without a style holds only bands and lines')
    if kind == 'line' and record.get('role') != 'prediction':
        yield bad('measurement-kind', (*at, 'kind'), 'a `line` is only for predictions')
    if not _drawn(point):
        if not point.get('why_not'):
            yield bad('measurement-kind', (*at, 'why_not'), 'a point not drawn says `why_not`')
        return

    yield from _check_level(bad, at, point, kind)
    conversion = point.get('conversion')
    if conversion is not None:
        per_axis = [conversion] if history else (
            [conversion[k] for k in ('x', 'y') if k in conversion] if isinstance(conversion, dict) else [])
        if not per_axis or (not history and isinstance(conversion, dict) and set(conversion) - {'x', 'y'}):
            yield bad('measurement-conversion', (*at, 'conversion'),
                      'a plane point names a conversion per axis: {"x": ..., "y": ...}')
            return
        if any((c or {}).get('rule') != 'scale' for c in per_axis) and (
                point.get('confidence') != 'derived' or not point.get('note')):
            yield bad('measurement-conversion', (*at, 'confidence'),
                      'a converted point has `confidence: "derived"` and a `note`')

    def missing(what):
        return bad('measurement-kind', at, f'a {kind} needs {what}')

    def number(value, axis, tokens):
        """A drawn number: finite, above 0 on a log axis, inside an authored domain."""
        spec = panel.get(axis) or {}
        if not _number(value):
            yield bad('measurement-number', tokens, f'{value!r} is not a finite number')
        elif spec.get('kind') == 'log' and value <= 0:
            yield bad('measurement-number', tokens, f'{value} on a log axis')
        elif isinstance(spec.get('domain'), list) and len(spec['domain']) == 2 \
                and not spec['domain'][0] <= value <= spec['domain'][1]:
            yield bad('measurement-domain', tokens, f'{value} lies outside the domain {spec["domain"]}')

    def written(value, as_written, tokens, axis='y'):
        """`as_written` is copied from the quote and is the stored number."""
        converted = conversion if history else (conversion or {}).get(axis)
        unit = None if converted else (panel.get(axis) or {}).get('unit', '')
        if not isinstance(as_written, str) or not as_written \
                or (quote and not quoted_whole(quote, as_written, unit)):
            yield bad('measurement-quote', tokens, f'`as_written` {as_written!r} is not a whole number of the '
                      f'quote (a longer number, or its power of ten, is cut off)')
            return
        if not _number(value):
            return
        parsed = parse_number(as_written)
        rule = conversion if history else (conversion or {}).get(axis)
        if rule is None:
            if parsed is None or not _close(parsed, value):
                yield bad('measurement-written', tokens, f'{value!r} is not what {as_written!r} says')
            return
        try:
            convert = converter(rule, ctx.atlas.measurements)
            stated = (rule.get('inputs') or {}).get('value')
            if rule.get('rule') == 'model-line':
                # What is copied from the quote is the model's name, which names the line.
                named = str((rule.get('inputs') or {}).get('line')).rpartition('#')[2]
                if as_written not in MODEL_NAMES or as_written.lower() != named:
                    yield bad('measurement-conversion', tokens,
                              f'{as_written!r} is not the model of the line `{named}`')
                elif not _close(convert(None), value):
                    yield bad('measurement-conversion', tokens, f'{value!r} is not on that line')
            elif parsed is None or (stated is not None and not _close(stated, parsed)) \
                    or not _close(convert(parsed), value):
                yield bad('measurement-conversion', tokens,
                          f'{rule["rule"]} of {as_written!r} does not give {value!r}')
        except (ConversionError, KeyError, TypeError, ZeroDivisionError) as error:
            yield bad('measurement-conversion', tokens, str(error))

    if kind in ('value', 'limit'):
        if 'value' not in point:
            yield missing('a `value`')
            return
        yield from number(point['value'], 'y', (*at, 'value'))
        yield from written(point['value'], point.get('as_written'), (*at, 'as_written'))
        if kind == 'limit' and point.get('side') not in ('upper', 'lower'):
            yield missing('a `side`: upper or lower')
        if kind == 'limit' and point.get('uncertainties'):
            yield bad('measurement-kind', (*at, 'uncertainties'), 'a limit is never given error bars')
        if kind == 'value':
            yield from _check_uncertainties(ctx, bad, at, point, quote, conversion,
                                            (panel.get('y') or {}).get('unit', ''))
    elif kind == 'interval':
        texts = point.get('as_written')
        if not ('lo' in point and 'hi' in point and isinstance(texts, list) and len(texts) == 2):
            yield missing('`lo`, `hi` and `as_written`: [the lower end, the upper end] as printed')
            return
        for name, text in zip(('lo', 'hi'), texts):
            yield from number(point[name], 'y', (*at, name))
            yield from written(point[name], text, (*at, 'as_written'))
        if _number(point['lo']) and _number(point['hi']) and point['lo'] >= point['hi']:
            yield bad('measurement-number', (*at, 'lo'), '`lo` is below `hi`')
        if point.get('value') is not None:
            yield from number(point['value'], 'y', (*at, 'value'))
            yield from written(point['value'], point.get('value_as_written'), (*at, 'value_as_written'))
    elif kind == 'bound':
        if point.get('excluded') not in EXCLUDED_SIDES:
            yield missing(f'`excluded`: {", ".join(EXCLUDED_SIDES)}')
        maximal = point.get('maximal_mixing') is True
        if maximal:                  # by definition sin²2θ = 1: the paper's words, not a number
            note = str(point.get('note'))
            if point.get('x') != 1 or 'sin²2θ' not in str((panel.get('x') or {}).get('label')):
                yield bad('measurement-maximal', (*at, 'x'), '`maximal_mixing` puts the point at sin²2θ = 1')
            if not _MAXIMAL.search(quote):
                yield bad('measurement-maximal', (*at, 'quote'), 'the quote says "maximal mixing" or "full mixing"')
            if 'maximal mixing' not in note or 'sin²2θ = 1' not in note:
                yield bad('measurement-maximal', (*at, 'note'),
                          'the note says: the paper says "maximal mixing", which means sin²2θ = 1')
        for axis in ('x', 'y'):
            value, text = point.get(axis), point.get(f'as_written_{axis}')
            if maximal and axis == 'x':
                continue
            if isinstance(value, list):
                if not (len(value) == 2 and isinstance(text, list) and len(text) == 2
                        and any(v is not None for v in value)):
                    yield missing(f'`{axis}` [low, high] with `as_written_{axis}` of the same shape')
                    continue
                pairs = [(v, t) for v, t in zip(value, text) if v is not None]
                if len(pairs) == 2 and all(_number(v) for v in value) and value[0] >= value[1]:
                    yield bad('measurement-number', (*at, axis), 'the pair is [low, high]')
            elif value is None:
                yield missing(f'`{axis}`')
                continue
            else:
                pairs = [(value, text)]
            for one, one_text in pairs:
                yield from number(one, axis, (*at, axis))
                yield from written(one, one_text, (*at, f'as_written_{axis}'), axis)
    elif kind == 'best_fit':
        for axis in ('x', 'y'):
            node = point.get(axis)
            if not isinstance(node, dict) or 'value' not in node:
                yield missing(f'`{axis}` as {{value, minus, plus, as_written}}')
                continue
            yield from number(node['value'], axis, (*at, axis, 'value'))
            yield from written(node['value'], node.get('as_written'), (*at, axis, 'as_written'), axis)
            for side in ('minus', 'plus'):
                part = node.get(side)
                if part is None:
                    continue
                if not (_number(part) and part > 0):
                    yield bad('measurement-number', (*at, axis, side), 'an uncertainty is above 0')
                elif (conversion or {}).get(axis) is None and not _in_quote(part, quote):
                    yield bad('measurement-written', (*at, axis, side), f'{part} is not in the quote')
    elif kind == 'curve':
        yield from _check_curve(bad, at, point, panel)
    else:                                                    # line
        law = point.get('power_law')
        span = point.get('x_range')
        numbers = [law.get('coefficient'), law.get('exponent')] if isinstance(law, dict) else [
            point.get('slope'), point.get('intercept_log10')]
        if not all(_number(v) for v in numbers) or (isinstance(law, dict) and not law['coefficient'] > 0):
            yield missing('`power_law` {coefficient above 0, exponent}, or `slope` and `intercept_log10`')
        if not (isinstance(span, list) and len(span) == 2 and all(_number(v) and v > 0 for v in span)
                and span[0] < span[1]):
            yield bad('measurement-number', (*at, 'x_range'), '`x_range` is [low, high], above 0')


def _in_quote(value: float, quote: str) -> bool:
    """Whether some number printed in the quote is `value` (the uncertainties of a fit)."""
    found = re.findall(r'\d+(?:\.\d+)?|\.\d+', _plain(quote))
    return any(_close(float(text), value) for text in found)


def _check_level(bad, at, point: dict, kind: str):
    level = point.get('level')
    if level is None:
        if kind in ('interval', 'limit', 'curve', 'bound'):
            yield bad('measurement-kind', (*at, 'level'), f'a {kind} needs its confidence `level`')
        return
    if not isinstance(level, dict) or not level.get('display'):
        yield bad('measurement-kind', (*at, 'level'), '`level` is {value, display, method}')
    elif not (_number(level.get('value')) and 0 < level['value'] < 1):
        yield bad('measurement-number', (*at, 'level', 'value'), 'a confidence level lies between 0 and 1')
    elif level.get('method') not in (None, 'frequentist', 'bayesian'):
        yield bad('measurement-kind', (*at, 'level', 'method'), 'frequentist, bayesian or null')


def _check_uncertainties(ctx, bad, at, point: dict, quote: str, conversion, unit: str):
    rows = point.get('uncertainties')
    if not isinstance(rows, list):
        yield bad('measurement-kind', (*at, 'uncertainties'), 'a value lists its `uncertainties` (may be empty)')
        return
    types = [r.get('type') for r in rows if isinstance(r, dict)]
    if len(types) != len(rows) or len(set(types)) != len(types) \
            or set(types) - set(schema.PLOT_UNCERTAINTY_TYPES):
        yield bad('measurement-kind', (*at, 'uncertainties'),
                  f'each has its own `type`: {list(schema.PLOT_UNCERTAINTY_TYPES)}')
        return
    for index, row in enumerate(rows):
        here = (*at, 'uncertainties', index)
        if not all(_number(row.get(s)) and row[s] > 0 for s in ('minus', 'plus')):
            yield bad('measurement-number', here, '`minus` and `plus` are above 0')
            continue
        text = row.get('as_written')
        if not isinstance(text, str) or not text \
                or (quote and not quoted_whole(quote, text, None if conversion else unit)):
            yield bad('measurement-quote', (*here, 'as_written'),
                      f'{text!r} is not a whole number of the quote')
            continue
        printed = parse_uncertainty(text, point.get('as_written'), row.get('type'))
        if conversion is None:
            if printed is None or not (_close(printed[0], row['minus']) and _close(printed[1], row['plus'])):
                yield bad('measurement-written', here,
                          f'-{row["minus"]} +{row["plus"]} is not what {text!r} says')
            continue
        try:
            convert = converter(conversion, ctx.atlas.measurements)
            centre = parse_number(point.get('as_written'))
            if printed is None or centre is None \
                    or not math.isclose(convert(centre) - convert(centre - printed[0]), row['minus'], rel_tol=1e-3) \
                    or not math.isclose(convert(centre + printed[1]) - convert(centre), row['plus'], rel_tol=1e-3):
                yield bad('measurement-conversion', here, f'{text!r} does not convert to these')
        except (ConversionError, KeyError, TypeError, ZeroDivisionError, ValueError) as error:
            yield bad('measurement-conversion', here, str(error))


def _check_curve(bad, at, point: dict, panel: dict):
    allowed = point.get('allowed') is True
    if allowed == ('excluded' in point) or (not allowed and point.get('excluded') not in EXCLUDED_SIDES):
        yield bad('measurement-kind', (*at, 'excluded'),
                  f'a curve has `excluded` ({", ".join(EXCLUDED_SIDES)}) or `allowed: true`, not both')
    segments = point.get('segments')
    if not (isinstance(segments, list) and segments and all(
            isinstance(s, list) and len(s) >= 2
            and all(isinstance(p, list) and len(p) == 2 for p in s) for s in segments)):
        yield bad('measurement-kind', (*at, 'segments'), '`segments` is [[[x, y], ...], ...]')
        return
    pairs = [p for segment in segments for p in segment]
    for index, axis in enumerate(('x', 'y')):
        log = (panel.get(axis) or {}).get('kind') == 'log'
        wrong = [p[index] for p in pairs if not _number(p[index]) or (log and p[index] <= 0)]
        if wrong:
            yield bad('measurement-number', (*at, 'segments'), f'{axis} = {wrong[0]!r} cannot be drawn')

    table = point.get('table')
    table = table if isinstance(table, dict) else {}
    columns = table.get('columns') if isinstance(table.get('columns'), dict) else {}
    rows = table.get('rows')
    complete = (table.get('kind') in schema.PLOT_TABLE_KINDS and str(table.get('url')).startswith('https://')
                and all(table.get(k) for k in ('name', 'retrieved', 'licence'))
                and columns.get('x') and columns.get('y')
                and re.fullmatch(r'[0-9a-f]{64}', str(table.get('sha256'))) and isinstance(rows, int))
    if not complete:
        yield bad('measurement-table', (*at, 'table'),
                  'a curve needs `table`: kind, https url, name, columns {x, y}, retrieved, sha256, rows, licence')
        return
    if len(pairs) > schema.PLOT_MAX_CURVE_POINTS:
        yield bad('measurement-table', (*at, 'segments'),
                  f'{len(pairs)} points; keep every n-th, at most {schema.PLOT_MAX_CURVE_POINTS}, and set `thinned`')
    if (rows <= len(pairs)) if point.get('thinned') is True else (rows != len(pairs)):
        yield bad('measurement-table', (*at, 'table', 'rows'),
                  f'the table has {rows} rows, {len(pairs)} points are kept, `thinned` is {point.get("thinned")!r}')


# ---------------------------------------------------------------------------
# Bundles
# ---------------------------------------------------------------------------

def decimal_year(date: str | None) -> float | None:
    """The year as a fraction, at the middle of the date's precision."""
    if not date:
        return None
    parts = [int(p) for p in date.split('-')]
    year = parts[0]
    if len(parts) == 1:
        return year + 0.5
    start = _dt.date(year, 1, 1)
    length = (_dt.date(year + 1, 1, 1) - start).days
    if len(parts) == 2:
        following = _dt.date(year + parts[1] // 12, parts[1] % 12 + 1, 1)
        first = _dt.date(year, parts[1], 1)
        middle = (first - start).days + (following - first).days / 2
    else:
        middle = (_dt.date(*parts) - start).days + 0.5
    return round(year + middle / length, 3)


def drawn_bar(point: dict) -> tuple[list[float] | None, str]:
    """The bar a history mark is drawn with and where it comes from: the published total,
    else the published parts added in quadrature, each side apart."""
    if point.get('kind') == 'interval':
        return [point['lo'], point['hi']], 'interval'
    rows = point.get('uncertainties') if point.get('kind') == 'value' else None
    if not rows or 'value' not in point:
        return None, 'none'
    total = next((r for r in rows if r['type'] == 'total'), None)
    parts = [total] if total else rows
    minus, plus = (math.sqrt(sum(r[side] ** 2 for r in parts)) for side in ('minus', 'plus'))
    value = point['value']
    return [float(f'{value - minus:.12g}'), float(f'{value + plus:.12g}')], 'total' if total else 'quadrature'


def _source_row(atlas, source_id: str) -> dict:
    source = atlas.get(source_id) or {}
    return {'id': source_id, **{k: source.get(k) for k in ('title', 'url', 'publisher')}}


def _paper_row(atlas, record: dict, sources: list[str]) -> dict:
    experiment = atlas.get(record['experiment_id']) if record.get('experiment_id') else None
    result = atlas.get(record['result_id']) if record.get('result_id') else None
    row = {key: record.get(key) for key in
           ('label', 'short_label', 'experiment_id', 'result_id', 'role', 'paper', 'date', 'date_kind',
            'date_quote', 'date_locator')}
    row['experiment_text'] = experiment.get('name') if experiment else record.get('experiment_name')
    row['result_text'] = (result.get('title') or result.get('name')) if result else None
    if record.get('experiment_page_ids'):
        row['experiment_pages'] = [{'id': page, 'name': (atlas.get(page) or {}).get('name') or page}
                                   for page in record['experiment_page_ids']]
    row['sources'] = [_source_row(atlas, source_id) for source_id in sources]
    return row


def _bundle_point(slug: str, point: dict, sources: list, date: str | None,
                  replaced_by: str | None = None) -> dict:
    row = {**point, 'id': f'{slug}#{point["key"]}', 'from': slug, 'sources': point.get('sources', sources),
           'year': decimal_year(date), 'superseded_by': replaced_by}
    if _drawn(point):
        row['bar'], row['bar_from'] = drawn_bar(point)
    return row


def _adapted(atlas, plot: dict):
    """(points, papers) of the `wimp-si` plot, from the limit files: nothing is retyped."""
    points, papers = [], {}
    for limit in _adapter_rows(atlas, plot):
        slug = limit['slug']
        result = atlas.get(limit['result_id']) if limit.get('result_id') else None
        arxiv = (limit.get('paper') or {}).get('arxiv')
        if result:
            date, kind = (result.get('date') or {}).get('value'), result.get('date_kind')
            if not (isinstance(date, str) and re.fullmatch(r'\d{4}(-\d\d(-\d\d)?)?', date)):
                date = None
        else:                                   # the arXiv number states the month of the preprint
            match = re.fullmatch(r'(\d\d)(\d\d)\.\d+', arxiv or '')
            date, kind = (f'20{match.group(1)}-{match.group(2)}', 'preprint') if match else (None, None)
        common = {'key': slug, 'panel': 'main', 'series': str(limit['experiment_id']).split(':', 1)[1],
                  'unit': limit['columns']['y']['unit'], 'excluded': 'above', 'confidence': 'verified',
                  'level': {**limit['confidence_level'], 'method': None}}
        if limit['type'] == 'limit_curve':
            table = limit['hepdata']
            check_ = limit['units_check']
            point = {**common, 'kind': 'curve', 'segments': [limit['points']], 'thinned': limit.get('thinned', False),
                     'table': {'kind': 'hepdata', 'url': table['table_url'], 'name': table['table'],
                               'columns': {a: limit['columns'][a]['name'] for a in ('x', 'y')},
                               'retrieved': table['retrieved'], 'sha256': table['table_sha256'],
                               'rows': table['rows'], 'licence': table['license']},
                     'quote': check_['quote'], 'locator': check_['locator'], 'sources': check_['sources']}
        else:
            point = {**common, 'kind': 'bound', 'x': limit['point']['x'], 'y': limit['point']['y'],
                     'as_written_x': limit['mass_as_written'], 'as_written_y': limit['value_as_written'],
                     'quote': limit['quote'], 'locator': limit['locator'], 'sources': limit['sources']}
        points.append(_bundle_point(slug, point, [], date))
        record = {**limit, 'role': 'data', 'date': date, 'date_kind': kind}
        papers[slug] = _paper_row(atlas, record, point['sources'])
    return points, papers


def _bundle(atlas, slug: str, plot: dict) -> dict:
    papers: dict[str, dict] = {}
    points: list[dict] = []
    if plot.get('adapter'):
        points, papers = _adapted(atlas, plot)
    else:
        for name, record in sorted(atlas.measurements.items()):
            if record.get('plot') != slug:
                continue
            cited = list(record.get('sources') or [])
            for point in _points(record):
                points.append(_bundle_point(name, point, record.get('sources') or [], record.get('date'),
                                            successor(record, point, atlas.measurements)))
                cited += [s for s in point.get('sources') or [] if s not in cited]
            papers[name] = _paper_row(atlas, record, cited)
        points.sort(key=lambda p: (p['year'] or 0, p['id']))
    panels = []
    for panel in plot.get('panels') or []:
        here = [p for p in points if p.get('panel') == panel.get('id')]
        panels.append({**panel, 'points': [p for p in here if _drawn(p)],
                       'not_drawn': [p for p in here if not _drawn(p)]})
    used = {p['from'] for panel in panels for p in panel['points'] + panel['not_drawn']}
    return {
        'schema': schema.SCHEMA_TAG, 'plot': slug, 'title': plot.get('title'),
        'description': plot.get('description'), 'default_panel': plot.get('default_panel'),
        'full_page': plot.get('full_page'), 'panels': panels,
        'papers': {name: row for name, row in papers.items() if name in used}, 'version': '',
    }


def panel_path(slug: str, panel_id: str) -> str:
    return f'plots/{slug}--{panel_id}.json'


def _files(bundle: dict) -> dict[str, dict]:
    """The files one plot is written as.  A plot with one panel is one file.  A plot with
    several is `plots/<plot>.json` (the definition, the captions, the panel list and the
    counts) and one `plots/<plot>--<panel>.json` for each panel, with that panel's points and
    their papers: a page loads only the panel it draws, and the size cap holds per file."""
    slug = bundle['plot']
    if len(bundle['panels']) < 2:
        return {f'plots/{slug}.json': bundle}
    found: dict[str, dict] = {}
    panels = []
    for panel in bundle['panels']:
        path = panel_path(slug, panel['id'])
        rows = panel['points'] + panel['not_drawn']
        found[path] = {'schema': bundle['schema'], 'plot': slug, 'panel': panel,
                       'papers': {p['from']: bundle['papers'][p['from']] for p in rows}, 'version': ''}
        panels.append({**{k: v for k, v in panel.items() if k not in ('points', 'not_drawn')},
                       'bundle': path, 'counts': {'points': len(panel['points']),
                                                  'not_drawn': len(panel['not_drawn'])}})
    return {f'plots/{slug}.json': {**bundle, 'panels': panels, 'papers': {}}, **found}


# What no page reads stays in `data/atlas/`; `pack` leaves it out of the files. ("Do these
# measurements agree?" reads `includes_data_of`: which values share data.)
UNREAD_POINT_KEYS = ('panel', 'verified_at', 'includes_quote', 'includes_locator')
# Of a row that is not drawn the page shows the printed number, the quote and why (`why_not`).
UNREAD_NOT_DRAWN_KEYS = ('kind', 'level', 'excluded', 'side', 'definition', 'note', 'value', 'lo', 'hi', 'x', 'y',
                         'uncertainties')
# What most papers say, filled in again by the page. (Every paper has a `date_kind`.)
PAPER_DEFAULTS = {'role': 'data', 'date_kind': 'preprint'}
UNREAD_PAPER_KEYS = ('date_quote', 'date_locator', 'result_text')
CONVERSION_INPUTS_SHOWN = ('factor', 'mass')


def _shown_conversion(conversion: dict) -> dict:
    """The rule of a conversion and the inputs its words name (plot-model.js `conversionText`)."""
    if 'rule' not in conversion:                        # a plane point: one conversion an axis
        return {axis: _shown_conversion(one) for axis, one in conversion.items() if isinstance(one, dict)}
    inputs = {k: v for k, v in (conversion.get('inputs') or {}).items() if k in CONVERSION_INPUTS_SHOWN}
    return {'rule': conversion['rule'], **({'inputs': inputs} if inputs else {})}


def _own_source(paper: dict) -> dict:
    """The title and link of a source that is the paper itself."""
    ids = paper.get('paper') or {}
    return {'title': ids.get('title'), 'url': f'https://arxiv.org/abs/{ids.get("arxiv")}'}


def _point_defaults(point_id: str, panel: dict, paper: dict) -> dict:
    slug, _, key = point_id.partition('#')
    return {'from': slug, 'key': key, 'unit': (panel.get('y') or {}).get('unit'), 'confidence': 'verified',
            'bar_from': 'none', 'sources': [s['id'] for s in paper.get('sources') or []]}


def _pack_point(point: dict, panel: dict, paper: dict) -> dict:
    unread = UNREAD_POINT_KEYS if _drawn(point) else UNREAD_POINT_KEYS + UNREAD_NOT_DRAWN_KEYS
    row = {k: v for k, v in point.items() if v is not None and k not in unread}
    if 'conversion' in row:
        row['conversion'] = _shown_conversion(row['conversion'])
    if isinstance(row.get('level'), dict):
        row['level'] = {k: v for k, v in row['level'].items() if k != 'method'}
    defaults = _point_defaults(point['id'], panel, paper)
    return {k: v for k, v in row.items() if k not in defaults or v != defaults[k]}


def _pack_paper(paper: dict) -> dict:
    own = _own_source(paper)
    sources = []
    for source in paper['sources']:
        row = {k: v for k, v in source.items() if k != 'publisher' and (k not in own or v != own[k])}
        sources.append(row if len(row) > 1 else row['id'])
    row = {k: v for k, v in paper.items() if v is not None and k not in UNREAD_PAPER_KEYS}
    return {**{k: v for k, v in row.items() if PAPER_DEFAULTS.get(k) != v}, 'sources': sources}


def _each_panel(bundle: dict, change) -> dict:
    """The file with `change(panel)` in place of each panel that holds points."""
    if 'panel' in bundle:
        return {**bundle, 'panel': change(bundle['panel'])}
    return {**bundle, 'panels': [change(p) if 'points' in p else p for p in bundle['panels']]}


def pack(bundle: dict) -> dict:
    """One plot file as it is written: without the fields the page never reads, and without
    those it can fill in itself (docs/HEP_ATLAS_BUNDLES.md lists both).  `unpack` here and
    `filledBundle` in plot-model.js fill them in again; the three change together."""
    papers = bundle['papers']

    def packed(panel):
        return {**panel, **{name: [_pack_point(p, panel, papers[p['from']]) for p in panel[name]]
                            for name in ('points', 'not_drawn')}}

    return {**_each_panel(bundle, packed), 'papers': {slug: _pack_paper(row) for slug, row in papers.items()}}


def unpack(bundle: dict) -> dict:
    """A written plot file with the filled-in fields back: `pack` undone, but for what the
    page never reads and the empty (null) fields."""
    papers = {}
    for slug, row in bundle['papers'].items():
        own = _own_source(row)
        papers[slug] = {**PAPER_DEFAULTS, **row, 'sources': [
            {**own, **(source if isinstance(source, dict) else {'id': source})} for source in row['sources']]}

    def filled(panel):
        return {**panel, **{name: [{**_point_defaults(p['id'], panel, papers[p['id'].partition('#')[0]]), **p}
                                   for p in panel[name]] for name in ('points', 'not_drawn')}}

    return {**_each_panel(bundle, filled), 'papers': papers}


def build_bundles(ctx, *, drafts: bool = False) -> dict[str, dict]:
    """Bundle path (`plots/<plot>.json`, `plots/<plot>--<panel>.json` for a plot with several
    panels, `plots/index.json`) -> bundle.  Draft plots are written only when `drafts` is true;
    the build holds the size caps, per file."""
    atlas = ctx.atlas
    plots = sorted(((slug, plot) for slug, plot in atlas.plots.items()
                    if drafts or plot.get('status') == 'published'),
                   key=lambda item: (item[1].get('order', 0), item[0]))
    if not plots:
        return {}
    bundles: dict[str, dict] = {}
    rows: list[dict] = []
    links: dict[str, dict[str, list[str]]] = {'experiments': {}, 'results': {}}
    for slug, plot in plots:
        bundle = _bundle(atlas, slug, plot)
        bundles.update({path: pack(file) for path, file in _files(bundle).items()})
        if plot.get('adapter'):
            continue                            # limits-rows.js already links the WIMP plot
        rows.append({'slug': slug, 'title': plot.get('title'), 'description': plot.get('description'),
                     'panels': [{'id': p.get('id'), 'title': p.get('title')} for p in bundle['panels']]})
        for panel in bundle['panels']:
            for point in panel['points']:
                paper = bundle['papers'][point['from']]
                for table, key in (('experiments', 'experiment_id'), ('results', 'result_id')):
                    found = [paper[key]] if paper.get(key) else []
                    if table == 'experiments':
                        found += [page['id'] for page in paper.get('experiment_pages') or []]
                    for entity_id in found:
                        here = links[table].setdefault(entity_id, [])
                        if f'{slug}/{panel["id"]}' not in here:
                            here.append(f'{slug}/{panel["id"]}')
    bundles['plots/index.json'] = {
        'schema': schema.SCHEMA_TAG, 'plots': rows,
        **{table: dict(sorted(found.items())) for table, found in links.items()}, 'version': '',
    }
    return bundles


def pages(bundles: dict[str, dict]) -> dict[str, tuple[str, str]]:
    """Page path (`view/plot`, `view/plot/<plot>[/<panel>]`) -> (title, description)."""
    found: dict[str, tuple[str, str]] = {}
    for path, bundle in bundles.items():
        if 'panels' not in bundle:                      # the index, or one panel's file
            continue
        found['view/plot'] = ('Physics plots', 'Sourced plots of particle physics, every mark with the '
                                               'words of the paper it comes from.')
        slug, title, text = bundle['plot'], bundle['title'], bundle.get('description') or ''
        found[f'view/plot/{slug}'] = (title, text)
        for panel in bundle['panels']:
            name = title if panel.get('id') == 'main' else f'{title}: {panel.get("title")}'
            found[f'view/plot/{slug}/{panel.get("id")}'] = (name, text)
    return found
