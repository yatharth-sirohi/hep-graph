"""The lengths of the powers-of-ten zoom (ontology amendment A34, type `scale_stops`).

One file under `data/atlas/models/` holds the sizes no other record holds (the experiment
cavern, the Earth's radius) and names the records that hold the rest: the detector, whose
built model the page draws; the accelerator, whose record has the ring's circumference;
the geometry record of the ring's outline; and the site the outline is centred on.

`read` checks the file with a `models._Reader` (so its numbers obey the same rules as any
layer's), and `build` writes the page's bundle: sizes in metres and the ring's outline in
metres east and north of the site.
"""

from __future__ import annotations

import math

TYPE = 'scale_stops'
SLUG = 'powers-of-ten'
BUNDLE = f'models/{SLUG}.json'
PERSON_M = 1.8          # nominal, as beside every model (views/scale-detectors.js)
_IDS = ('detector_id', 'accelerator_id', 'ring_geometry_id', 'site_id')
_PREFIX = ('detector:', 'accelerator:', 'geometry:', 'site:')
_CAVERN = ('length', 'width', 'height')
#: How far the outline's length may be from the published circumference.
TOLERANCE = 0.02


def is_stops(record: dict) -> bool:
    return record.get('type') == TYPE


def _outline(geometry: dict, site: dict, radius_m: float) -> tuple[list, float]:
    """The ring's outline as [east, north] metres from the site, and its length."""
    value = (geometry.get('geometry') or {}).get('value') or {}
    points = value.get('coordinates') if value.get('type') == 'LineString' else None
    at = site.get('coordinates') or {}
    if not points or len(points) < 3 or at.get('lat') is None:
        return [], 0.0
    if points[0] == points[-1]:
        points = points[:-1]
    squeeze = math.cos(math.radians(at['lat']))
    flat = [[round(radius_m * math.radians(lon - at['lon']) * squeeze, 1),
             round(radius_m * math.radians(lat - at['lat']), 1)] for lon, lat in points]
    return flat, sum(math.dist(flat[i - 1], flat[i]) for i in range(len(flat)))


def _through_site(points: list) -> tuple[list, float]:
    """Move the whole outline so that it passes through the site, and say how far it moved.

    The detector stands on the beam, but the site's published position and the mapped outline
    differ by tens of metres: more than half the cavern's length. A move changes no length."""
    def nearest(a, b):
        along = (b[0] - a[0], b[1] - a[1])
        t = -(a[0] * along[0] + a[1] * along[1]) / ((along[0] ** 2 + along[1] ** 2) or 1)
        t = min(1.0, max(0.0, t))
        return a[0] + t * along[0], a[1] + t * along[1]

    x, y = min((nearest(points[i - 1], p) for i, p in enumerate(points)), key=lambda q: math.hypot(*q))
    return [[round(p[0] - x, 1), round(p[1] - y, 1)] for p in points], round(math.hypot(x, y), 1)


def read(reader, record: dict, lookup, schema_name: str, radius_m: float) -> dict:
    """Put the findings on `reader`; return the values the bundle needs."""
    out: dict = {}
    if record.get('schema') != schema_name or record.get('slug') != SLUG:
        reader.error('model-type', (), f'a scale_stops file needs `schema` and `slug` "{SLUG}"')
        return out
    found = {}
    for key, prefix in zip(_IDS, _PREFIX):
        ident = record.get(key)
        found[key] = lookup(ident) if isinstance(ident, str) and ident.startswith(prefix) else None
        if found[key] is None:
            reader.error('model-reference', (key,), f'`{key}` must name a record of the Atlas ({prefix}...)')

    def metres(node, tokens):
        value = reader.value(node, tokens, 'length', ('m', 'km'))
        return None if value is None else value * (1000 if node['unit'] == 'km' else 1)

    cavern = record.get('cavern') or {}
    out['cavern'] = {'name': cavern.get('name'), **{k: (metres(cavern.get(k), ('cavern', k)), cavern.get(k))
                                                    for k in _CAVERN}}
    earth = record.get('earth') or {}
    out['earth'] = {'name': earth.get('name'),
                    'mean_radius': (metres(earth.get('mean_radius'), ('earth', 'mean_radius')),
                                    earth.get('mean_radius'))}
    for tokens, name in ((('cavern', 'name'), cavern.get('name')), (('earth', 'name'), earth.get('name'))):
        if not isinstance(name, str) or not name.strip():
            reader.error('model-type', tokens, 'needs a `name`')
    if reader.failed:
        return out
    circumference = (found['accelerator_id'].get('specs') or {}).get('circumference') or {}
    if circumference.get('unit') != 'm' or not circumference.get('value'):
        reader.error('model-reference', ('accelerator_id',), 'the accelerator needs a `circumference` in m')
        return out
    points, length = _outline(found['ring_geometry_id'], found['site_id'], radius_m)
    if not points or abs(length / circumference['value'] - 1) > TOLERANCE:
        reader.error('model-outline', ('ring_geometry_id',), f'the outline is {length:,.0f} m long and the '
                     f'published circumference {circumference["value"]:,} m: they must agree within 2 %')
        return out
    points, shift = _through_site(points)
    out.update(records=found, circumference=circumference, points=points, outline_m=round(length, 1),
               shift_m=shift)
    return out


def build(record: dict, values: dict) -> dict:
    """The page's bundle, from a file `read` found no error in."""
    records = values['records']
    site, ring = records['site_id'], records['ring_geometry_id']

    def fact(pair):
        metres, quantity = pair
        keys = ('display', 'quote', 'locator', 'sources', 'confidence', 'note')
        return {'m': metres, **{k: quantity[k] for k in keys if quantity.get(k)}}

    circumference = values['circumference']
    shape = ring['geometry']
    return {
        'schema': record['schema'], 'slug': SLUG, 'version': '',
        'person': {'m': PERSON_M},
        'detector_slug': record['detector_id'].split(':', 1)[1],
        'cavern': {'name': values['cavern']['name'],
                   **{k: fact(values['cavern'][k]) for k in _CAVERN}},
        'ring': {'name': records['accelerator_id']['name'], 'site': site.get('name'),
                 'circumference': fact((float(circumference['value']), circumference)),
                 'outline': values['points'], 'outline_m': values['outline_m'],
                 'shift_m': values['shift_m'],
                 'outline_sources': shape.get('sources') or [], 'outline_locator': shape.get('locator', '')},
        'earth': {'name': values['earth']['name'], 'mean_radius': fact(values['earth']['mean_radius']),
                  'centre': {'lat': site['coordinates']['lat'], 'lon': site['coordinates']['lon']}},
    }
