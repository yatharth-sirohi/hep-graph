"""The numbers of "Would a dark-matter detector have seen it" (ontology amendment A56, type `recoil_facts`).

`data/atlas/models/recoils.json` holds three kinds of number, kept apart:

- `facts` and `targets`: published values, each with a source, a verbatim quote and a locator;
- `choices`: our own assumptions (a smoothed efficiency read by eye from a figure), each with `why`
  and no claim of a source;
- `controls`: the page's inputs, whose defaults are the published case.

`read` checks the file with a `models._Reader`; `build` writes the bundle, adding the points of the
published limit curve the file names, so the page needs no other download.
"""

from __future__ import annotations

import math

TYPE = 'recoil_facts'
SLUG = 'recoils'
BUNDLE = f'models/{SLUG}.json'

#: fact -> (dimension, unit).  Several are no dimension of the ontology's quantities (a speed, a
#: length in fm), so the check is here and not in `schema.UNITS`.
FACTS = {
    'lz_live_days': ('time', 'd'), 'lz_fiducial_mass': ('mass', 't'), 'lz_half_efficiency': ('energy', 'keV'),
    'lz_min_limit': ('cross_section', 'cm^2'), 'lz_min_mass': ('mass_energy', 'GeV/c^2'),
    'lz_median_min_limit': ('cross_section', 'cm^2'), 'lz_unconstrained_min_limit': ('cross_section', 'cm^2'),
    'lz_events_in_window': ('count', ''),
    'halo_density': ('density', 'GeV/cm^3'), 'halo_escape_speed': ('speed', 'km/s'), 'halo_v0': ('speed', 'km/s'),
    **{f'{who}_{axis}': ('speed', 'km/s') for who in ('sun_peculiar', 'earth') for axis in ('r', 'phi', 'theta')},
    **{f'helm_{name}': ('length_fm', 'fm') for name in ('c_coefficient', 'c_offset', 'skin', 'surface')},
    'speed_of_light': ('speed', 'm/s'), 'hbar_c': ('energy_length', 'MeV fm'), 'electron_charge': ('charge', 'C'),
    'proton_mass': ('mass_energy', 'MeV/c^2'), 'atomic_mass_unit': ('mass_energy', 'MeV/c^2'),
}
TARGETS = ('xe', 'ar', 'ge')
CHOICES = ('efficiency_plateau', 'efficiency_low_width', 'efficiency_high_energy', 'efficiency_high_width',
           'nr_acceptance')
CONTROLS = ('mass', 'sigma', 'exposure', 'threshold', 'target', 'vesc')


def is_recoils(record: dict) -> bool:
    return record.get('type') == TYPE


def _number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _sourced(reader, node, tokens, dimension, unit) -> None:
    if not reader.cited(node, tokens):
        return
    if node.get('dimension') != dimension or node.get('unit') != unit:
        reader.error('model-dimension', tokens, f'must be a {dimension} in {unit!r}')
    if not _number(node.get('value')) or not node.get('display'):
        reader.error('model-dimension', tokens, 'needs a finite `value` and a `display`')


def read(reader, record: dict, curves: dict, schema_name: str) -> None:
    """Put the findings on `reader`."""
    facts, targets = record.get('facts'), record.get('targets')
    choices, controls = record.get('choices'), record.get('controls')
    if record.get('schema') != schema_name or record.get('slug') != SLUG \
            or not isinstance(facts, dict) or set(facts) != set(FACTS) \
            or not isinstance(targets, dict) or set(targets) != set(TARGETS) \
            or not isinstance(choices, dict) or set(choices) != set(CHOICES) \
            or not isinstance(controls, list) \
            or [c.get('id') for c in controls if isinstance(c, dict)] != list(CONTROLS):
        reader.error('model-type', (), f'a recoil_facts file needs `slug` "{SLUG}", `facts` {", ".join(FACTS)}; '
                     f'`targets` {", ".join(TARGETS)}; `choices` {", ".join(CHOICES)}; '
                     f'`controls` {", ".join(CONTROLS)}')
        return
    for key, (dimension, unit) in FACTS.items():
        _sourced(reader, facts[key], ('facts', key), dimension, unit)
    for key in TARGETS:
        _sourced(reader, (targets[key] or {}).get('atomic_mass'), ('targets', key, 'atomic_mass'),
                 'molar_mass', 'g/mol')
    method = record.get('method')
    if reader.cited(method, ('method',)) and not method.get('text'):
        reader.error('model-type', ('method',), 'the method needs its formula in `text`')
    held = record.get('power_constraint')                       # the masses the paper says were held
    if reader.cited(held, ('power_constraint',)) and not (
            _number(held.get('from')) and _number(held.get('to')) and 0 < held['from'] < held['to']):
        reader.error('model-type', ('power_constraint',), 'needs the masses `from` and `to`')
    for key in CHOICES:
        choice = choices[key]
        if not isinstance(choice, dict) or not _number(choice.get('value')) or choice['value'] <= 0 \
                or not str(choice.get('why') or '').strip():
            reader.error('model-type', ('choices', key), 'a choice needs a positive `value` and `why`')
    curve = curves.get(record.get('published_curve'))
    if not curve or curve.get('plot') != 'wimp-si' or not curve.get('points'):
        reader.error('model-reference', ('published_curve',), 'must name a WIMP limit curve of the Atlas')
    if reader.failed:
        return
    published = {
        'mass': facts['lz_min_mass']['value'], 'sigma': facts['lz_min_limit']['value'],
        'exposure': facts['lz_live_days']['value'] * facts['lz_fiducial_mass']['value'],
        'threshold': facts['lz_half_efficiency']['value'], 'target': 'xe',
        'vesc': facts['halo_escape_speed']['value'],
    }
    for n, control in enumerate(controls):
        tokens = ('controls', n, 'default')
        ident, default = control['id'], control.get('default')
        if ident == 'target':
            if control.get('options') != list(TARGETS) or default != published[ident]:
                reader.error('model-type', tokens, 'the target control offers the three targets and starts on xe')
            continue
        if not all(_number(control.get(k)) for k in ('min', 'max', 'default')) \
                or not 0 < control['min'] <= default <= control['max'] \
                or not math.isclose(default, published[ident]):
            reader.error('model-type', tokens, f'`{ident}` starts at the published case ({published[ident]:g}), '
                         'inside `min` and `max`')


def build(record: dict, curves: dict) -> dict:
    """The record, plus the published curve's points and where they come from."""
    curve = curves[record['published_curve']]
    check = curve.get('units_check') or {}
    return {**record, 'version': '', 'curve': {
        'slug': curve['slug'], 'label': curve['label'], 'result_id': curve.get('result_id'),
        'points': curve['points'], 'sources': check.get('sources') or [],
        'locator': f"HEPData {curve['hepdata']['table_doi']}, arXiv:{curve['paper']['arxiv']}",
        'note': curve['columns']['y'].get('note', ''),
        # the one point the paper's text prints, and its words
        'quoted': {'mass': check.get('mass'), 'quote': check.get('quote', '')},
    }}
