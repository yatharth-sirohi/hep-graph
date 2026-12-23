#!/usr/bin/env python3
"""Start a shell model for one detector: a draft of data/atlas/models/<slug>.json.

    python scripts/atlas_model_new.py SLUG --template ID [--shape NAME] [--out FILE]
    python scripts/atlas_model_new.py --templates

The draft holds `{"from_spec": ...}` for each size the detector record already has, and the
literal text EXAMPLE for every size (and sentence) still to be found.  The validator refuses
EXAMPLE, so a draft cannot pass by accident.  The list of what to find goes to standard error.
Nothing is fetched and nothing is guessed.  After adding sizes to the detector record's specs,
run the tool again (with --force) and it fills them in.  The playbook for researchers is
SHELL_PLAYBOOK.md in the build notes.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from hepgraph.atlas import schema  # noqa: E402
from hepgraph.atlas.load import dump_json  # noqa: E402

TODO = 'EXAMPLE'
# These spec keys are the size of the whole detector: Compare and the line-up read them as that.
OUTER_KEYS = ('diameter', 'length', 'width', 'height')


def size(dim, what, key=None, count=False):
    """One dimension of a shell: its key in `dims`, what it is in words, and the detector spec
    key that holds it (None when the record has no such spec)."""
    return {'dim': dim, 'what': what, 'key': key, 'count': count}


def option(shape, role, ident, name, sizes, *, form=None, axis=None):
    return {'shape': shape, 'role': role, 'id': ident, 'name': name, 'sizes': sizes,
            'form': form, 'axis': axis}


def _box(role, ident, name, prefix, what):
    return option('box', role, ident, name, [
        size('width', f'width (across, x) of {what}', f'{prefix}width'),
        size('height', f'height (y) of {what}', f'{prefix}height'),
        size('length', f'length (along the beam, z) of {what}', f'{prefix}length')])


def _round(shape, role, ident, name, axis, diameter, length, what, *, form=None,
           diameter_dim='d_out'):
    return option(shape, role, ident, name, [
        size(diameter_dim, f'diameter of {what}', diameter),
        size('length', f'{"height" if axis == "y" else "length"} of {what}', length)],
        form=form, axis=axis)


def _dipole():
    return option('dipole', 'magnet', 'magnet', 'Spectrometer magnet', [
        size('width', 'outer width (x) of the magnet'), size('height', 'outer height (y) of the magnet'),
        size('length', 'length along the beam of the magnet'), size('gap', 'gap between the poles')])


# template -> shape name -> what a shell of it needs.  The first is the usual one.
TEMPLATES = {
    'collider-barrel': {
        'outline': _round('tube', 'support', 'detector', 'Whole detector', 'z', 'diameter', 'length',
                          'the whole detector (or of one named volume)')},
    'forward-spectrometer': {
        'box': _box('support', 'detector', 'Whole detector', '', 'the whole detector'),
        'dipole': _dipole()},
    'water-tank': {
        'cylinder': _round('vessel', 'target_volume', 'tank', 'Water tank', 'y', 'tank_diameter',
                           'tank_height', 'the water tank', form='cylinder', diameter_dim='d_in'),
        'box': _box('target_volume', 'tank', 'Water tank', '', 'the tank')},
    'scintillator-sphere': {
        'sphere': option('vessel', 'target_volume', 'vessel', 'Main vessel', [
            size('d_in', 'diameter of the main vessel', 'central_detector_diameter|tank_diameter|diameter')],
            form='sphere'),
        'cylinder': _round('vessel', 'target_volume', 'vessel', 'Main vessel', 'y',
                           'central_detector_diameter|tank_diameter', 'tank_height', 'the main vessel',
                           form='cylinder', diameter_dim='d_in')},
    'lar-box': {
        'cryostat': _box('cryostat', 'cryostat', 'Cryostat', 'cryostat_', 'the cryostat'),
        'active': _box('target_volume', 'active-volume', 'Liquid-argon active volume', 'active_',
                       'the liquid-argon active volume')},
    'xenon-cylinder': {
        'cylinder': _round('tube', 'target_volume', 'active-volume', 'Active volume', 'y', 'tpc_diameter',
                           'tpc_height', 'the active volume (or crystal array)'),
        'box': _box('target_volume', 'active-volume', 'Crystal array', '', 'the active volume or array')},
    'plane-stack': {
        'planes': option('plane_stack', 'tracker', 'planes', 'Planes', [
            size('width', 'width (x) of a plane', 'width'), size('height', 'height (y) of a plane', 'height'),
            size('length', 'overall length of the stack', 'length'),
            size('count', 'number of planes (not of modules)', count=True)]),
        'box': _box('target_volume', 'detector', 'Detector', '', 'the detector (no plane count published)'),
        'cylinder': _round('vessel', 'target_volume', 'vessel', 'Chamber', 'z', 'diameter', 'length',
                           'the chamber', form='cylinder', diameter_dim='d_in')},
    'string-array': {
        'strings': option('string_array', 'photodetectors', 'strings', 'Sensor strings', [
            size('strings', 'number of strings', 'string_count', count=True),
            size('depth_top', 'depth of the top of the sensors', 'depth_min'),
            size('depth_bottom', 'depth of the bottom of the sensors', 'depth_max'),
            size('spacing', 'distance between neighbouring strings', 'string_spacing')])},
    'surface-array': {
        'units': option('surface_array', 'photodetectors', 'stations', 'Stations', [
            size('units', 'number of stations or telescopes', 'station_count', count=True),
            size('spacing', 'distance between neighbouring stations', 'station_spacing'),
            size('unit_d', 'diameter of one station (or of a telescope mirror)')])},
    'long-spectrometer': {
        'tube': _round('tube', 'support', 'spectrometer', 'Main vessel', 'z',
                       'main_spectrometer_diameter|diameter', 'main_spectrometer_length|length',
                       'the main vessel or magnet'),
        'box': _box('support', 'spectrometer', 'Spectrometer', '', 'the spectrometer'),
        'dipole': _dipole()},
}

# BUILD_PLAN correction 46: the template would misrepresent these.
REFUSED = {
    'gallex-gno': 'a radiochemical tank without light sensors; no template draws it truthfully',
    'sage': 'a radiochemical target without light sensors; no template draws it truthfully',
    'homestake': 'a radiochemical tank without light sensors; no template draws it truthfully',
    'muon-g-2': 'a storage ring; no template draws it',
    'e821': 'a storage ring; no template draws it',
}
WARNED = {
    ('coherent-cenns-10', 'lar-box'): 'do not draw it as a box unless its paper says it is one',
}


class DraftError(Exception):
    pass


def _read(path: Path) -> dict | None:
    return json.loads(path.read_text(encoding='utf-8')) if path.is_file() else None


def usable(specs: dict, key: str, count: bool) -> str | None:
    """Why `specs[key]` cannot fill a size, or None when it can."""
    quantity = specs[key]
    dimension = 'count' if count else 'length'
    if not isinstance(quantity, dict) or not isinstance(quantity.get('value'), (int, float)):
        return 'it has no number'
    if quantity.get('dimension') != dimension:
        return f'it is a {quantity.get("dimension")}, not a {dimension}'
    if quantity.get('unit') not in schema.UNIT_SCALE[dimension]:
        return f'its unit {quantity.get("unit")!r} cannot be converted'
    value = quantity['value']
    if value <= 0 or (count and value != int(value)):
        return 'it is not a size that can be drawn'
    return None


def choose_shape(template: str, specs: dict, shape: str | None) -> str:
    options = TEMPLATES[template]
    if shape:
        if shape not in options:
            raise DraftError(f'{template} has no shape {shape!r}; choose from {", ".join(options)}')
        return shape

    def held(name):
        return sum(any(k in specs and not usable(specs, k, s['count']) for k in (s['key'] or '').split('|'))
                   for s in options[name]['sizes'])

    # Only the two argon volumes are equally usual: take the one the record knows more of.
    if template == 'lar-box':
        return max(options, key=held)  # a tie keeps the first
    return next(iter(options))


def build(slug: str, template: str, detector: dict, shape: str | None = None):
    """(draft record, checklist lines) for one detector."""
    specs = detector.get('specs') or {}
    name = choose_shape(template, specs, shape)
    choice = TEMPLATES[template][name]
    dims, found, missing, sources = {}, [], [], []
    for item in choice['sizes']:
        keys = item['key'].split('|') if item['key'] else []
        key = next((k for k in keys if k in specs and not usable(specs, k, item['count'])), None)
        if key:
            quantity = specs[key]
            dims[item['dim']] = {'from_spec': key}
            sources += [s for s in quantity.get('sources', []) if s not in sources]
            found.append(
                f'  {item["dim"]} = specs.{key}: {quantity.get("display")}  [{item["what"]}]\n'
                f'      quote: {quantity.get("quote") or "(none)"}\n'
                f'      note: {quantity.get("note") or "(none)"}; locator: {quantity.get("locator") or "MISSING: add it to the spec"}')
            continue
        spec = keys[0] if keys else None
        # `dims.length` of a shape reads better than a bare key when there is none.
        where = (f'write it into specs.{spec} of the detector record, then put {{"from_spec": "{spec}"}} here'
                 if spec else 'write it here, with its source, quote and locator')
        if spec in OUTER_KEYS:
            where += ' (the whole detector only; a named inner volume is written here, not on the record)'
        dims[item['dim']] = {
            'value': TODO, 'unit': '' if item['count'] else TODO,
            'dimension': 'count' if item['count'] else 'length', 'display': TODO, 'approx': False,
            'confidence': 'verified', 'note': f'{TODO}: {item["what"]}; {where}',
            'sources': [TODO], 'quote': TODO, 'locator': TODO, 'verified_at': TODO}
        line = f'  {item["dim"]}: {item["what"]} -> ' + (f'specs.{spec}' if spec else 'in the model file')
        if spec in OUTER_KEYS:
            line += (f'\n      specs.{spec} is for the whole detector only. The size of a named inner volume '
                     'goes in the model file, not on the record.')
        if item['dim'] in ('d_in', 'd_out'):
            line += (f'\n      If the source prints a radius, rename the dimension to r_{item["dim"][2:]} and write it in the '
                     'model file; never double it.')
        for k in keys:
            if k in specs:
                line += f'\n      specs.{k} exists but cannot be used: {usable(specs, k, item["count"])}'
        missing.append(line)

    layer = {'id': choice['id'], 'name': choice['name'], 'role': choice['role'],
             'what': f'{TODO}: what this part does, in plain words (at most 35 words)',
             'shape': choice['shape'], 'dims': dims}
    for field in ('form', 'axis'):
        if choice[field]:
            layer[field] = choice[field]
    record = {
        'schema': 'hep-atlas/0.2', 'type': 'detector_model', 'slug': slug, 'detector_id': f'detector:{slug}',
        'template': template, 'level': 'shell',
        'configuration': {'text': f'{TODO}: which version of the detector these sizes describe (at most 40 words)',
                          'sources': sources or [TODO]},
        'frame': {'origin': 'The middle of ' + ('the sensor strings, at the surface' if name == 'strings'
                                               else 'the array, on the ground' if name == 'units'
                                               else 'the ' + choice['name'].lower())},
        'layers': [layer], 'field': [], 'not_drawn': [],
    }
    lines = [f'Draft shell for detector:{slug} ({detector.get("name", slug)}), template {template}, shape {name}'
             f' (others: {", ".join(n for n in TEMPLATES[template] if n != name) or "none"}).']
    if missing:
        lines += [f'SIZES TO FIND ({len(missing)}). Each must be printed in a source; never work one out:', *missing]
        used = {d.get('from_spec') for d in dims.values()}
        others = [f'  specs.{k}: {q.get("display")}  (note: {q.get("note") or "none"})' for k, q in sorted(specs.items())
                  if k not in used and isinstance(q, dict) and q.get('dimension') == 'length']
        if others:
            lines += ['Other lengths on the record. If one is exactly a missing size (same volume), use it with '
                      'from_spec instead:', *others]
    else:
        lines.append('No size is missing from the draft.')
    if found:
        lines += ['SIZES THE RECORD ALREADY HAS. Check that all describe the same volume, and that volume is the '
                  'one the layer name says (a diameter may be an aperture or a ring):', *found]
    lines += ['ALSO REPLACE: layers[0].what, configuration.text; check name, role and frame.origin.',
              'A size without which the shape cannot be drawn and which no source prints: hand the detector back '
              'as failed (paper tried, size missing). Do not keep the file.']
    return record, lines


def shown(url: str) -> str:
    """A url a researcher may open: never inspirehep.net or Wikipedia."""
    if any(host in url for host in ('inspirehep.net', 'wikipedia.org')):
        return '(a site this project never opens: find the paper itself)'
    return url


def reading_list(root: Path, slug: str, detector: dict) -> list[str]:
    """The detector record's own sources and documents, detector papers and reports first."""
    rows = []
    for ident in detector.get('sources') or []:
        source = _read(root / 'sources' / f'{ident.removeprefix("src:")}.json') or {}
        rows.append((source.get('source_type') not in ('detector_paper', 'design_report', 'technical_design_report'),
                     f'  {ident} [{source.get("source_type", "?")}] {shown(source.get("url", ""))}'))
    for path in sorted((root / 'documents').glob('*.json')):
        document = _read(path)
        if f'detector:{slug}' in document.get('owner_ids', []):
            rows.append((False, f'  {document["id"]} [{document.get("doc_type")}] '
                                f'{shown((document.get("reference") or {}).get("url", ""))}'))
    return ['READ FIRST (the record\'s own sources and documents):',
            *([line for _, line in sorted(rows, key=lambda row: row[0])] or ['  none: search arXiv'])]


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('slug', nargs='?', help="the detector's slug (data/atlas/detectors/<slug>.json)")
    parser.add_argument('--template', choices=schema.MODEL_TEMPLATES)
    parser.add_argument('--shape', help='another shape of the template (see --templates)')
    parser.add_argument('--out', help='write the draft here (default: standard output)')
    parser.add_argument('--force', action='store_true', help='overwrite --out')
    parser.add_argument('--templates', action='store_true', help='list the templates and their sizes')
    parser.add_argument('--root', default=str(ROOT / 'data' / 'atlas'), help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    if args.templates:
        for template, options in TEMPLATES.items():
            for name, choice in options.items():
                print(f'{template} --shape {name}: ' + ', '.join(
                    f'{s["dim"]} ({s["key"] or "no spec"})' for s in choice['sizes']))
        return 0
    if not args.slug or not args.template:
        parser.error('a slug and --template are needed')
    root = Path(args.root)
    try:
        if args.slug in REFUSED:
            raise DraftError(f'{args.slug} gets no shell: {REFUSED[args.slug]}')
        detector = _read(root / 'detectors' / f'{args.slug}.json')
        if detector is None:
            raise DraftError(f'there is no detector record {args.slug!r}')
        record, lines = build(args.slug, args.template, detector, args.shape)
        out = Path(args.out) if args.out else None
        if out and out.exists() and not args.force:
            raise DraftError(f'{out} exists; --force overwrites it')
    except DraftError as error:
        print(f'atlas_model_new: {error}', file=sys.stderr)
        return 2
    if (args.slug, args.template) in WARNED:
        lines.append(f'WARNING: {WARNED[args.slug, args.template]}.')
    if (root / 'models' / f'{args.slug}.json').exists():
        lines.append(f'WARNING: models/{args.slug}.json already exists.')
    lines += reading_list(root, args.slug, detector)
    print('\n'.join(lines), file=sys.stderr)
    if out:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(dump_json(record), encoding='utf-8')
    else:
        sys.stdout.write(dump_json(record))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
