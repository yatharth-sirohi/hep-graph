"""A44: `data/atlas/models/baseline-map.json`, the distances and neutrino energies drawn by
"Why each neutrino experiment sits where it does" (views/baseline.js).

`models.py` calls `read` with a reader of no detector.  Every number is a sourced value whose
quote holds the number as printed; every experiment is either plotted, with a distance and an
energy, or listed under `not_plotted` with the reason.
"""
from __future__ import annotations

import math
import re
from typing import Any

SLUG, TYPE = 'baseline-map', 'baseline_map'
SOURCES = ('reactor', 'beam', 'stopped')
ENERGY_KINDS = ('peak', 'mean', 'range')
ENERGY_UNITS = ('MeV', 'GeV')


def is_map(record: dict) -> bool:
    return record.get('type') == TYPE


def _positive(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and 0 < value < math.inf


def printed(value: float) -> str:
    """The digits a quote must hold: 1285 -> '1285', 2.513e-3 -> '2.513' (the power of ten is a unit)."""
    if value >= 0.01:
        return f'{value:g}'
    return f'{value / 10 ** math.floor(math.log10(value)):.4g}'


def holds(quote: str, value: float) -> bool:
    """Whether the quote prints the number as a whole number, not inside another one (5.4 in 45.4)."""
    digits = re.compile(r'\d+(?:\.\d+)?')
    want = float(printed(value))
    # "2,800" is one number and "295,335.2" metres holds 295 km: read the comma both ways.
    return any(float(d) == want for text in (quote, quote.replace(',', '')) for d in digits.findall(text))


def read(reader, record: dict, lookup, schema_name: str, length_units) -> None:
    """Report into `reader` everything wrong with the record."""
    def bad(tokens, message, rule='model-type'):
        reader.error(rule, tokens, message)

    def number(node, tokens, key='value', quote='quote'):
        value = node.get(key) if isinstance(node, dict) else None
        if not _positive(value):
            bad((*tokens, key), f'{value!r} is not a positive number', 'model-dimension')
        elif not holds(str(node.get(quote, '')), value):
            bad((*tokens, quote), f'the quote does not hold {printed(value)}', 'model-quote')

    def sourced(node, tokens):
        return reader.cited(node, tokens) and isinstance(node, dict)

    experiments, spectra = record.get('experiments'), record.get('spectra')
    splittings, not_plotted = record.get('splittings'), record.get('not_plotted')
    if (record.get('schema') != schema_name or record.get('slug') != SLUG
            or not all(isinstance(x, list) and x for x in (experiments, splittings, not_plotted))
            or not isinstance(spectra, dict)):
        bad((), f'the baseline map needs `schema`, `slug` "{SLUG}", `experiments`, `splittings`, '
                '`spectra` and `not_plotted`')
        return
    if sourced(record.get('formula'), ('formula',)):
        number(record['formula'], ('formula',))

    for key, node in spectra.items():
        tokens = ('spectra', key)
        if not sourced(node, tokens):
            continue
        number(node, tokens, 'hi')
        number(node, tokens, 'lo')
        typical = {'quote': node.get('typical_quote'), 'locator': node.get('typical_locator'),
                   'sources': node.get('typical_sources')}
        if sourced(typical, (*tokens, 'typical_quote')):
            number(node, tokens, 'typical', 'typical_quote')

    ids_splitting = set()
    for n, row in enumerate(splittings):
        tokens = ('splittings', n)
        ids_splitting.add(row.get('id'))
        for key in ('dm2', 'sin2'):
            if key == 'sin2' and row.get('hypothetical'):
                if not 0 < row.get('sin2_2theta_drawn', 0) <= 1:
                    bad(tokens, 'a hypothetical splitting says the mixing it is drawn with')
                continue
            if sourced(row.get(key), (*tokens, key)):
                number(row[key], (*tokens, key))

    plotted: set[str] = set()
    for n, row in enumerate(experiments):
        tokens = ('experiments', n)
        ident = row.get('id')
        if lookup(ident) is None or ident in plotted or ident != f'experiment:{row.get("slug")}':
            bad((*tokens, 'id'), f'{ident!r} is not an experiment of the Atlas, or is listed twice')
        plotted.add(ident)
        if not row.get('name') or row.get('source') not in SOURCES:
            bad(tokens, f'needs a `name` and a `source` of {", ".join(SOURCES)}')
        places = row.get('places')
        if not isinstance(places, list) or not places:
            bad((*tokens, 'places'), 'a plotted experiment needs a sourced distance')
            places = []
        for m, place in enumerate(places):
            at = (*tokens, 'places', m, 'distance')
            node = place.get('distance')
            if reader.value(node, at, 'length', length_units) is not None:
                number(node, at)
        energy = row.get('energy')
        at = (*tokens, 'energy')
        if isinstance(energy, dict) and set(energy) == {'spectrum'}:
            if energy['spectrum'] not in spectra:
                bad(at, f'there is no spectrum {energy["spectrum"]!r}')
        elif not isinstance(energy, dict):
            bad(at, 'a plotted experiment needs a sourced energy')
        elif sourced(energy, at):
            if energy.get('kind') not in ENERGY_KINDS or energy.get('unit') not in ENERGY_UNITS:
                bad(at, 'an energy is a `peak`, `mean` or `range` in MeV or GeV', 'model-dimension')
            for key in (('lo', 'hi') if energy.get('kind') == 'range' else ('value',)):
                number(energy, at, key)
        if 'why' in row:
            sourced(row['why'], (*tokens, 'why'))

    listed: set[str] = set()
    for n, group in enumerate(not_plotted):
        tokens = ('not_plotted', n)
        if not str(group.get('reason', '')).strip() or not group.get('ids'):
            bad(tokens, 'needs a `reason` and `ids`')
        for ident in group.get('ids') or []:
            if lookup(ident) is None or ident in listed or ident in plotted:
                bad(tokens, f'{ident!r} is unknown, or already plotted or listed')
            listed.add(ident)

    published = record.get('published')
    if sourced(published, ('published',)):
        number(published, ('published',))
        if published.get('experiment') not in plotted or published.get('splitting') not in ids_splitting:
            bad(('published',), 'names no plotted experiment or no splitting')
