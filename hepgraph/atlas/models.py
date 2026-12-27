"""Detector layer models (ontology amendment A32): `data/atlas/models/<detector-slug>.json`.

One reader turns a record into metres and lists what is wrong with it, so that the
validator and the build cannot disagree: `check(ctx)` reports every finding, and
`resolve(record, detector)` raises on the first error.  The `geom` of each built layer
is the contract in the header of `static/atlas/js/model3d/shapes.js`.

This module may import `schema` (and `load`), never `validate`, `build` or `pages`: they
import it.  With no records every public function returns nothing.
"""
from __future__ import annotations

import json
import math
import re
from typing import Any

from . import plots, frontier, baseline_map, recoil_facts, schema, scale_stops

SCHEMA = 'hep-atlas/0.2'
WAYPOINTS_SLUG = 'shaft-ride'
MODEL_FACES: tuple[str, ...] = ('r0', 'r1', 'x0', 'x1', 'y0', 'y1', 'z0', 'z1')
DRAWING_LABEL = 'label on the drawing'
FIELD_INTEGRAL_DIMENSION, FIELD_INTEGRAL_UNIT = 'field_integral', 'T m'

# model3d/palette.js's words (a test keeps the two equal).
ROLE_LABELS: dict[str, str] = {
    'beam_pipe': 'Beam pipe', 'tracker': 'Tracker', 'particle_id': 'Particle identification',
    'em_calorimeter': 'Electromagnetic calorimeter', 'hadron_calorimeter': 'Hadron calorimeter',
    'magnet': 'Magnet', 'muon_system': 'Muon system', 'target_volume': 'Target volume',
    'photodetectors': 'Light sensors', 'detector_units': 'Detector units', 'veto': 'Veto', 'shielding': 'Shielding',
    'cryostat': 'Cryostat or vessel', 'support': 'Support structure', 'cavern': 'Cavern',
}

# What a model's `draws` is said as (model3d/describe.js has the same; a test compares).
DRAWS_WORDS: dict[str, str] = {
    'whole': "The whole detector's outline", 'outer_structure': "The detector's outermost structure",
    'main_volume': 'The main sensitive volume', 'part': 'One part of the detector',
}
# In a shell of one `support` layer that is the whole outline, the legend says this instead.
OUTLINE_ROLE_WORDS = {'whole': "Whole detector's outline", 'outer_structure': 'Outermost structure'}

# The sentences shown when something is a drawing and not a measurement.
NOTE_WALL = 'The wall is drawn thick enough to see. Its real thickness is not sourced here.'
NOTE_PLANES = 'Drawn as {n} evenly spaced planes; the detector has {count}.'
NOTE_ARRAY = ('The number and spacing are sourced. The exact positions are not: they are drawn as '
              'a regular grid.')
NOTE_GRID = ('The number and spacing are sourced. The exact positions are not: they are drawn as '
             'a regular {grid} grid.')
NOTE_FLOOR = ('Each depth is the sourced depth of the floor less the sourced height above the floor.')
NOTE_LONE = 'Its exact position is not sourced: it is drawn in the middle.'
NOTE_SURFACE = 'The number is sourced. The positions are drawn evenly spread.'
NOTE_ENDS = 'They are drawn split evenly between the two ends.'
NOTE_RING = ('The number and the distance from the axis are sourced. Which way the ring is turned '
             'is a drawing.')
NOTE_SENSORS = 'The sensors are drawn much larger than they are.'
NOTE_UNIT_SPACING = ('The highest sensor is placed at the depth of the lowest less the spacing between '
                     'sensors, once for each step between them.')
NOTE_PARTIAL = '{n:,} are drawn at published places, of the {count:,} said here.'
NOTE_COIL = "The overall size is sourced. The coil's cross-section is a drawing."
NOTE_HOLE = 'The beam hole is not drawn.'
NOTE_SHEET = 'Its depth is not printed; it is drawn as a thin sheet.'
NOTE_OPEN = ('Drawn see-through: the real magnet is an open frame, and the size of its opening is '
             'not printed.')
NOTE_UNIT = 'The size of each one is a drawing.'
NOTE_UNIT_HEIGHT = 'The height of each one is a drawing.'
NOTE_POSITIONS = ('The positions are the published ones, laid flat about the centre of the array '
                  '(an azimuthal equidistant projection): x points east there and z south.')
NOTE_CAPPED = 'Drawn as {n:,} of {count:,} {things}.'

EARTH_RADIUS_M = 6371008.8  # the mean radius the geometry records were placed with

# The drawing choices of shapes.js, repeated here to work out bounds (a test compares).
MAX_PLANES = 400
PLANE_FILL = 0.3
SURFACE_UNIT_M = 0.3
SHEET_M = 0.005  # how thick a `sheet` is drawn: a drawing, never said
GROUND_UNIT_M = 1.0
STRING_UNIT_FILL = 0.04
# The most that is ever made for one layer, however large its count (shapes.js has the same).
MAX_ARRAY = 5000    # strings or stations placed, and published positions written
MAX_UNITS = 30000   # sensors on one layer
MAX_COILS = 64      # toroid coils
COIL_SECTION = 0.08
SEGMENTS = 72

_TOP_KEYS = ('schema', 'type', 'slug', 'detector_id', 'template', 'level', 'configuration', 'frame',
             'envelope', 'layers', 'field', 'muon_loss', 'not_drawn', 'size_note', 'draws')
_REQUIRED = ('schema', 'type', 'slug', 'detector_id', 'template', 'level', 'configuration', 'frame',
             'layers', 'not_drawn')
_LAYER_KEYS = ('id', 'name', 'role', 'what', 'shape', 'dims', 'at', 'repeat', 'material',
               'beyond_envelope', 'ghost_reason', 'rests_on', 'group', 'installed')
# layer field -> the shapes that take it.
_SHAPE_FIELDS = {
    'axis': ('tube', 'disk', 'vessel', 'cone', 'toroid', 'plane_stack'), 'form': ('vessel',),
    'gap_axis': ('dipole',), 'face': ('surface_units',), 'hole': ('box',),
    'sheet': ('box',), 'opening_not_drawn': ('box',),
    'positions_from': ('string_array', 'surface_array'),
    'grid': ('surface_array',), 'unit_word': ('surface_array', 'string_array'),
    'positions_partial': ('string_array', 'surface_array'), 'length_is': ('vessel',),
}
_ROUND_SHAPES = ('tube', 'disk', 'vessel', 'cone', 'toroid')
_NO_MIRROR = ('string_array', 'surface_array', 'surface_units', 'sphere')
_HOSTS = ('tube', 'disk', 'vessel', 'sphere', 'box')
_AXIS = {'x': 0, 'y': 1, 'z': 2}
MONTH_NAMES = ('January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
               'October', 'November', 'December')
# The two coordinates of each axis's cross-section: angles turn from the first to the second.
_CROSS = {'z': (0, 1), 'y': (2, 0), 'x': (1, 2)}
_SHELL_LEVEL, _LAYERED_LEVEL = 'shell', 'layered'

# The server must not list a page the browser cannot show (tests/test_atlas_pages.py):
# set this when the route `view/model/<slug>` is in views/registry.js.
VIEWER_ROUTE_EXISTS = True

_LABELS = {
    'r_in': 'Inner radius', 'd_in': 'Inner diameter', 'r_out': 'Outer radius', 'd_out': 'Outer diameter',
    'thickness': 'Thickness', 'length': 'Length', 'half_length': 'Half-length', 'width': 'Width',
    'half_width': 'Half-width', 'height': 'Height', 'half_height': 'Half-height', 'wall': 'Wall thickness',
    'z_from': 'Starts at', 'z_to': 'Ends at', 'depth': 'Depth along the axis', 'count': 'Number',
    'pitch': 'Spacing between planes', 'gap': 'Gap', 'phi_from': 'From angle', 'phi_to': 'To angle',
    'strings': 'Strings', 'depth_top': 'Top depth', 'depth_bottom': 'Bottom depth', 'spacing': 'Spacing',
    'units_per_string': 'Sensors per string', 'units': 'Number', 'stations': 'Stations',
    'floor_depth': 'Depth of the floor', 'height_first': 'Lowest, above the floor',
    'height_last': 'Highest, above the floor', 'unit_d': 'Size of each',
    'unit_height': 'Height of each', 'area': 'Area covered', 'r_from': 'Radius at the start',
    'r_to': 'Radius at the end', 'unit_spacing': 'Spacing between sensors',
    'ring_radius': 'Distance from the axis',
}


class ModelError(Exception):
    """A record the resolver cannot turn into a model; `build.py` reports it and fails."""

    def __init__(self, rule: str, pointer: str, message: str):
        super().__init__(f'{rule}: {pointer}: {message}')
        self.rule, self.pointer, self.message = rule, pointer, message


def _number(value: Any) -> bool:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    return -1e300 < value < 1e300  # false for nan and inf, and safe for a huge integer


def _text(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ''


def _words(value: Any) -> int:
    return len(_text(value).split())


def _round(value: float) -> float:
    """To a micrometre, in metres; under a centimetre one digit finer, so that half of a thin sensor's
    675 µm does not come back as 676 µm."""
    return round(float(value), 6 if abs(value) >= 0.01 else 7) or 0.0


def _strings(node: Any, tokens: tuple = ()):
    """(tokens, text) for every string in a record, keys included."""
    if isinstance(node, str):
        yield tokens, node
    elif isinstance(node, dict):
        for key, value in node.items():
            yield (*tokens, key), str(key)
            yield from _strings(value, (*tokens, key))
    elif isinstance(node, list):
        for index, value in enumerate(node):
            yield from _strings(value, (*tokens, index))


# ---------------------------------------------------------------------------
# Published positions (`positions_from`)
# ---------------------------------------------------------------------------

def _unit_vector(points: list) -> tuple[float, float, float]:
    """The direction of the mean of [lon, lat] points, in degrees.  Averaged in space, so
    that it is right at a pole and across the antimeridian, where the degrees are not."""
    total = [0.0, 0.0, 0.0]
    for lon, lat, *_ in points:
        lam, phi = math.radians(lon), math.radians(lat)
        for i, value in enumerate((math.cos(phi) * math.cos(lam), math.cos(phi) * math.sin(lam),
                                   math.sin(phi))):
            total[i] += value
    norm = math.hypot(*total)
    return tuple(v / norm for v in total)


def _published(record: Any) -> list[tuple] | None:
    """One direction for each thing a geometry record places: a point, or the middle of
    the corners of a polygon.  None when the record holds nothing of that kind."""
    try:
        value = record['geometry']['value']
        kind, coordinates = value['type'], value['coordinates']
        if kind == 'Point':
            return [_unit_vector([coordinates])]
        if kind == 'MultiPoint':
            return [_unit_vector([point]) for point in coordinates]
        if kind in ('Polygon', 'MultiPolygon'):
            rings = [p[0] for p in ([coordinates] if kind == 'Polygon' else coordinates)]
            # A ring ends where it starts: that corner counts once.
            return [_unit_vector(ring[:-1] if ring[0] == ring[-1] else ring) for ring in rings]
    except (KeyError, TypeError, ValueError, IndexError, ZeroDivisionError):
        return None
    return None


def project(directions: list, centre: tuple) -> list[list[float]]:
    """[x, z] in metres for each direction: an azimuthal equidistant projection about
    `centre`, x to the east there and z to the south."""
    lam, phi = math.atan2(centre[1], centre[0]), math.atan2(centre[2], math.hypot(centre[0], centre[1]))
    east = (-math.sin(lam), math.cos(lam), 0.0)
    north = (-math.sin(phi) * math.cos(lam), -math.sin(phi) * math.sin(lam), math.cos(phi))

    def dot(a, b):
        return sum(p * q for p, q in zip(a, b))

    out = []
    for p in directions:
        e, n = dot(p, east), dot(p, north)
        across = math.hypot(e, n)
        far = EARTH_RADIUS_M * math.atan2(across, dot(p, centre))
        scale = far / across if across else 0.0
        out.append([round(e * scale, 2) or 0.0, round(-n * scale, 2) or 0.0])
    return out


# ---------------------------------------------------------------------------
# Geometry: the same points shapes.js draws, for the bounds
# ---------------------------------------------------------------------------

def _pair(spacing: float) -> list[tuple[float, float]]:
    """Two units, one each side of the middle, along z so that the side view shows both."""
    return [(0.0, -spacing / 2), (0.0, spacing / 2)]


def hex_grid(count: int, spacing: float) -> list[tuple[float, float]]:
    """shapes.js `hexGrid`: nearest the middle first, then by angle from +x towards +z."""
    count = min(count, MAX_ARRAY)
    if count == 2:
        return _pair(spacing)
    reach = math.ceil(math.sqrt(count)) + 2
    points = []
    for i in range(-2 * reach, 2 * reach + 1):
        for j in range(-reach, reach + 1):
            x, z = i + j / 2, j * math.sqrt(3) / 2
            points.append((i * i + i * j + j * j, math.atan2(z, x) % math.tau, x, z))
    points.sort()
    return [(x * spacing, z * spacing) for _, _, x, z in points[:count]]


def square_grid(count: int, spacing: float) -> list[tuple[float, float]]:
    """shapes.js `squareGrid`: in `hex_grid`'s order, on a square lattice."""
    count = min(count, MAX_ARRAY)
    if count == 2:
        return _pair(spacing)
    reach = math.ceil(math.sqrt(count)) + 2
    points = [(i * i + j * j, math.atan2(j, i) % math.tau, i, j)
              for i in range(-reach, reach + 1) for j in range(-reach, reach + 1)]
    points.sort()
    return [(x * spacing, z * spacing) for _, _, x, z in points[:count]]


def _angles(geom: dict) -> list[float]:
    low, high = geom.get('phi_from', 0.0), geom.get('phi_to', 360.0)
    step = 360 / SEGMENTS
    grid = [k * step for k in range(math.floor(low / step), math.ceil(high / step) + 1)]
    return [low, *[a for a in grid if low < a < high], high]


def _box_of(points) -> tuple[list[float], list[float]]:
    columns = list(zip(*points))
    return [min(c) for c in columns], [max(c) for c in columns]


def _round_points(geom: dict, radii_t, axis: str) -> list[list[float]]:
    u, v = _CROSS[axis]
    out = []
    for degrees in _angles(geom):
        a = math.radians(degrees)
        for r, t in radii_t:
            p = [0.0, 0.0, 0.0]
            p[u], p[v], p[_AXIS[axis]] = r * math.cos(a), r * math.sin(a), t
            out.append(p)
    return out


def _own_bounds(geom: dict, host: dict | None) -> tuple[list[float], list[float]]:
    """The bounds of one unmirrored geom before its `at`."""
    kind = geom['kind']
    if kind in ('box', 'dipole'):
        return ([geom['x0'], geom['y0'], geom['z0']], [geom['x1'], geom['y1'], geom['z1']])
    if kind == 'planes':
        low, high = [geom['x0'], geom['y0'], geom['z0']], [geom['x1'], geom['y1'], geom['z1']]
        return low, high
    if kind == 'tube':
        inner = 0.0 if geom.get('closed') else geom['r0']
        return _box_of(_round_points(
            geom, [(r, t) for r in (inner, geom['r1']) for t in (geom['z0'], geom['z1'])], geom['axis']))
    if kind == 'cone':
        wall = geom.get('wall', 0.0)
        profile = []
        for r, t in ((geom['r_from'], geom['z0']), (geom['r_to'], geom['z1'])):
            profile += [(r, t), (max(0.0, r - wall) if wall else 0.0, t)]
        return _box_of(_round_points(geom, profile, geom['axis']))
    if kind == 'sphere':
        bands = max(4, round(SEGMENTS / 4) * 2)
        inner = 0.0 if geom.get('closed') else geom['r0']
        profile = []
        for i in range(bands + 1):
            a = math.pi * i / bands
            ring = 0.0 if i in (0, bands) else math.sin(a)
            profile += [(r * ring, -r * math.cos(a)) for r in (inner, geom['r1'])]
        return _box_of(_round_points(geom, profile, 'y'))
    if kind == 'toroid':
        half = COIL_SECTION * geom['r1']  # half of a section 8 % of the outer diameter
        far = math.sqrt(max(geom['r1'] ** 2 - half ** 2, 0.0))
        points = []
        coils = min(geom['count'], MAX_COILS)
        for k in range(coils):
            phi = (k + 0.5) / coils * math.tau
            c, s = math.cos(phi), math.sin(phi)
            points += [[r * c - t * s, r * s + t * c, z] for r in (geom['r0'], far)
                       for t in (-half, half) for z in (geom['z0'], geom['z1'])]
        return _box_of(points)
    if kind in ('strings', 'ground_units'):
        lattice = square_grid if geom.get('grid') == 'square' else hex_grid
        grid = geom.get('positions') or lattice(geom['count'], geom['spacing'])
        if kind == 'strings':
            pad = geom['unit_d'] / 2 if geom.get('units_per_string') else 0.0
            low, high = geom['y0'], geom['y1']
        else:
            pad = geom['unit_d'] / 2
            low, high = 0.0, geom['unit_height']
        return ([min(p[0] for p in grid) - pad, low, min(p[1] for p in grid) - pad],
                [max(p[0] for p in grid) + pad, high, max(p[1] for p in grid) + pad])
    assert kind == 'surface_units' and host is not None
    low, high = geom_bounds(host)
    if geom['face'] == 'outer':
        d = geom['unit_d']
        low, high = [v - d for v in low], [v + d for v in high]
    return low, high


def geom_bounds(geom: dict, host: dict | None = None) -> tuple[list[float], list[float]]:
    """(min, max) of what shapes.js draws for a geom.  For `surface_units` it is the
    host's box (grown by a unit on the outside), which the units do not leave."""
    low, high = _own_bounds(geom, host)
    at = geom.get('at', [0, 0, 0])
    low = [a + b for a, b in zip(low, at)]
    high = [a + b for a, b in zip(high, at)]
    if geom.get('mirror'):
        i = _AXIS[geom.get('axis', 'z')] if geom['kind'] in ('tube', 'cone', 'toroid') else 2
        low[i], high[i] = min(low[i], -high[i]), max(high[i], -low[i])
    return low, high


# ---------------------------------------------------------------------------
# Reading one record
# ---------------------------------------------------------------------------

class _Reader:
    """Reads a detector model once: `problems` is every finding, `bundle` the built
    model (None when there is an error)."""

    def __init__(self, record: dict, detector: dict | None, slug: str, lookup=None):
        self.record, self.detector, self.slug = record, detector, slug
        self.lookup = lookup or (lambda _: None)                 # entity id -> geometry record
        self.centre: tuple | None = None                         # of all published positions
        self.problems: list[tuple[str, tuple, str, str]] = []  # rule, tokens, message, level
        self.sourced: list[tuple[tuple, dict]] = []             # for the provenance rules
        self.layers: dict[str, dict] = {}                       # id -> built layer
        self.envelope: dict | None = None
        self.unread: set = set()                                # ids with errors of their own
        self.bundle = self._read()

    def error(self, rule: str, tokens: tuple, message: str) -> None:
        self.problems.append((rule, tokens, message, 'error'))

    def warn(self, rule: str, tokens: tuple, message: str) -> None:
        self.problems.append((rule, tokens, message, 'warning'))

    @property
    def failed(self) -> bool:
        return any(level == 'error' for *_, level in self.problems)

    # -- sourced values ----------------------------------------------------

    def cited(self, node: Any, tokens: tuple, *, quote_optional: bool = False) -> bool:
        """A sourced node: a source, a locator, and a quote or the words saying why not."""
        if not isinstance(node, dict):
            self.error('model-dimension', tokens, 'expected a sourced value (an object)')
            return False
        self.sourced.append((tokens, node))
        if quote_optional:
            return True
        ok = True
        if not _text(node.get('locator')):
            self.error('model-quote', tokens, 'needs a `locator` saying where the number is printed')
            ok = False
        if not _text(node.get('quote')) and DRAWING_LABEL not in _text(node.get('note')).lower():
            self.error('model-quote', tokens, 'needs a verbatim `quote`; only a size printed as a label '
                       f'on a drawing has none, with "{DRAWING_LABEL}" in its `note`')
            ok = False
        return ok

    def value(self, node: Any, tokens: tuple, dimension: str, units, *, position: bool = False,
              zero: bool = False) -> float | None:
        """A quantity of `dimension` written out in the record, as printed (not converted)."""
        if not isinstance(node, dict) or 'value' not in node:
            hint = ('; a sourced range is entered as the value drawn, with the range in `note` and `display`'
                    if isinstance(node, dict) and ('min' in node or 'max' in node) else '')
            self.error('model-dimension', tokens, f'expected a quantity with a `value`{hint}')
            return None
        ok = self.cited(node, tokens)
        value = node['value']
        if node.get('dimension') != dimension:
            self.error('model-dimension', tokens, f'`dimension` must be {dimension!r}, not '
                       f'{node.get("dimension")!r}')
            ok = False
        if node.get('unit') not in units:
            self.error('model-dimension', tokens, f'unit {node.get("unit")!r} is not one of '
                       f'{", ".join(repr(u) for u in units)}')
            ok = False
        if not _number(value):
            self.error('model-dimension', tokens, f'value {value!r} is not a finite number')
            ok = False
        elif not position and (value < 0 or (value == 0 and not zero)):
            self.error('model-dimension', tokens, f'a size must be positive, not {value!r}')
            ok = False
        if not _text(node.get('display')):
            self.error('model-dimension', tokens, 'needs `display`, the value as it is to be shown')
            ok = False
        return float(value) if ok else None

    def spec(self, node: dict, tokens: tuple, key: str, dimension: str) -> tuple[float, dict] | None:
        """`{"from_spec": k}`: the value (metres, m^2 or a count) and the detector's quantity."""
        name = node.get('from_spec')
        quantity = ((self.detector or {}).get('specs') or {}).get(name) if isinstance(name, str) else None
        if not isinstance(quantity, dict) or not _number(quantity.get('value')):
            self.error('model-from-spec', tokens, f'the detector record has no spec {name!r} with a value')
            return None
        if quantity.get('dimension') != dimension:
            self.error('model-from-spec', tokens, f'spec {name!r} is a {quantity.get("dimension")}, '
                       f'not a {dimension}')
            return None
        if key.startswith('half_'):
            self.error('model-from-spec', tokens, f'a spec is a full size; it cannot fill {key!r}')
            return None
        if 'diameter' in name and key.startswith('r_'):
            self.error('model-from-spec', tokens, f'spec {name!r} is a diameter; it cannot fill the '
                       f'radius {key!r}')
            return None
        scale = schema.UNIT_SCALE[dimension].get(quantity.get('unit'))
        if scale is None:
            self.error('model-from-spec', tokens, f'spec {name!r} has the unit {quantity.get("unit")!r}, '
                       'which cannot be converted')
            return None
        value = quantity['value'] * scale
        if dimension == 'count':
            if value != int(value) or value <= 0:
                self.error('model-from-spec', tokens, f'spec {name!r} is not a whole number above zero')
                return None
            value = int(value)
            if not self.plausible(value, tokens):
                return None
        elif value <= 0:
            self.error('model-from-spec', tokens, f'spec {name!r} is not a positive size')
            return None
        return value, {**quantity, 'from_spec': name}

    def dim(self, key: str, node: Any, tokens: tuple) -> tuple[float, dict] | None:
        """One dimension that is not a bound: (metres, m^2, degrees or a count; the quantity)."""
        if key in schema.MODEL_COUNT_DIMS:
            dimension = 'count'
        elif key in schema.MODEL_AREA_DIMS:
            dimension = 'area'
        elif key in schema.MODEL_ANGLE_DIMS:
            dimension = 'angle'
        else:
            dimension = 'length'
        if isinstance(node, dict) and 'from_spec' in node:
            if set(node) != {'from_spec'}:
                self.error('model-dimension', tokens, '`from_spec` stands alone: give one form, not two')
                return None
            return self.spec(node, tokens, key, dimension)
        units = {'count': ('',), 'area': schema.UNITS['area'], 'angle': ('deg',),
                 'length': tuple(schema.MODEL_LENGTH_UNITS)}[dimension]
        position = key in schema.MODEL_POSITION_DIMS or key in schema.MODEL_ANGLE_DIMS
        value = self.value(node, tokens, dimension, units, position=position)
        if value is None:
            return None
        if dimension == 'count':
            if value != int(value):
                self.error('model-dimension', tokens, f'a count is a whole number, not {node["value"]!r}')
                return None
            return (int(value), node) if self.plausible(int(value), tokens) else None
        if dimension == 'length':
            value *= schema.MODEL_LENGTH_UNITS[node['unit']]
        elif dimension == 'area':
            value *= schema.UNIT_SCALE['area'][node['unit']]
        return value, node

    def plausible(self, count: int, tokens: tuple) -> bool:
        if count <= schema.MODEL_MAX_COUNT:
            return True
        self.error('model-count', tokens, f'no detector has more than {schema.MODEL_MAX_COUNT:,} of '
                   'one part: check the number')
        return False

    # -- published positions -------------------------------------------------

    def centre_of_positions(self, rows: list) -> None:
        """One centre for the whole model, so that its arrays stay where they are to each
        other: the middle of every published position that any layer names."""
        named = []
        for row in rows:
            ids = row.get('positions_from')
            named += [i for i in ids if isinstance(i, str)] if isinstance(ids, list) else []
        points = [p for i in dict.fromkeys(named) if i.startswith('geometry:')
                  for p in (_published(self.lookup(i)) or [])]
        if points:
            total = [sum(p[k] for p in points) for k in range(3)]
            self.centre = tuple(v / math.hypot(*total) for v in total)

    def positions(self, layer: dict, count: int, tokens: tuple) -> tuple[list, list] | None:
        """([[x, z], ...], facts) from the layer's `positions_from`."""
        ids, where = layer['positions_from'], (*tokens, 'positions_from')
        if not isinstance(ids, list) or not ids or not all(
                isinstance(i, str) and i.startswith('geometry:') for i in ids) or len(set(ids)) != len(ids):
            self.error('model-positions', where, '`positions_from` is a list of different geometry ids')
            return None
        points, groups = [], []
        for ident in ids:
            record = self.lookup(ident)
            found = _published(record)
            if not found:
                self.error('model-positions', where, f'{ident!r} is not a geometry record with points or '
                           'polygons')
                return None
            points += found
            source = record['geometry']
            said = {k: source[k] for k in ('sources', 'locator', 'confidence', 'note') if k in source}
            rest = {k: v for k, v in said.items() if k != 'locator'}
            if groups and groups[-1][1] == rest:  # one table, cut into several records: one fact
                groups[-1][0] += len(found)
                groups[-1][3] = said
            else:
                groups.append([len(found), rest, said, None])
        partial = 'positions_partial' in layer
        if partial and not (_text(layer['positions_partial']) and len(points) < count):
            self.error('model-positions', (*tokens, 'positions_partial'), '`positions_partial` says in words '
                       f'why fewer are placed: the geometry places {len(points):,} of {count:,}')
            return None
        if not partial and len(points) != count:
            self.error('model-positions', where, f'the geometry places {len(points):,} and the layer\'s '
                       f'sourced count is {count:,}: they must agree')
            return None
        if len(points) > MAX_ARRAY:
            self.error('model-positions', where, f'at most {MAX_ARRAY:,} positions are written')
            return None
        facts = []
        for number, _, first, last in groups:
            quantity = {'display': f'{number:,} published position{"" if number == 1 else "s"}', **first}
            if last and last.get('locator') != first.get('locator'):
                quantity['locator'] = f'from {first.get("locator")}; to {last.get("locator")}'
            facts.append(('Positions', quantity))
        return project(points, self.centre), facts

    # -- shapes ------------------------------------------------------------

    def one_of(self, dims: dict, keys: tuple, tokens: tuple, *, required: bool = True) -> str | None:
        given = [k for k in keys if k in dims]
        if len(given) > 1:
            self.error('model-shape', tokens, f'give only one of {", ".join(given)}')
        elif not given and required:
            self.error('model-shape', tokens, f'needs one of {", ".join(keys)}')
        return given[0] if len(given) == 1 else None

    def check_groups(self, shape: str, form: str | None, dims: dict, tokens: tuple, envelope: bool,
                     stack: str = 'z', sheet: bool = False) -> None:
        """Which dimensions a shape must and may have, before any value is read."""
        def need(*keys):
            for key in keys:
                if key not in dims:
                    self.error('model-shape', tokens, f'a {shape} needs `{key}`')

        def along(full: str, *, pair: bool = True):
            """The extent along one axis: the full size, its half, or z_from + z_to/depth."""
            z = full == 'length' and pair
            keys = (full, f'half_{full}', *(('z_to', 'depth') if z else ()))
            chosen = self.one_of(dims, keys, tokens)
            if z and chosen in ('z_to', 'depth') and 'z_from' not in dims:
                self.error('model-shape', tokens, f'`{chosen}` needs `z_from`')
            if (z or full == 'length') and 'z_from' in dims and chosen == f'half_{full}':
                self.error('model-shape', tokens, '`half_length` is symmetric: it cannot take `z_from`')

        if shape == 'sphere' or (shape == 'vessel' and form == 'sphere'):
            extra = [k for k in dims if k not in ('r_in', 'd_in', 'r_out', 'd_out', 'thickness', 'wall',
                                                  'phi_from', 'phi_to')]
            if extra:
                self.error('model-shape', tokens, f'a sphere has no {", ".join(extra)}')
            inner = self.one_of(dims, ('r_in', 'd_in'), tokens, required=False)
            outer = self.one_of(dims, ('r_out', 'd_out'), tokens, required=False)
            if shape == 'sphere':
                if outer is None:
                    need_one = 'r_out or d_out'
                    self.error('model-shape', tokens, f'a sphere needs {need_one}')
                if inner and 'thickness' in dims:
                    self.error('model-shape', tokens, 'give the inner size or `thickness`, not both')
            elif not inner and not outer:
                self.error('model-shape', tokens, 'a vessel needs its inner (or outer) size')
        elif shape in ('tube', 'disk'):
            inner = self.one_of(dims, ('r_in', 'd_in'), tokens, required=False)
            outer = self.one_of(dims, ('r_out', 'd_out', 'thickness'), tokens, required=not envelope)
            if envelope and outer is None:
                need('d_out')
            if outer == 'thickness' and not inner:
                self.error('model-shape', tokens, '`thickness` needs `r_in` or `d_in`')
            along('length')
        elif shape == 'vessel':
            inner = self.one_of(dims, ('r_in', 'd_in'), tokens, required=False)
            outer = self.one_of(dims, ('r_out', 'd_out'), tokens, required=False)
            if not inner and not outer:
                self.error('model-shape', tokens, 'a vessel needs its inner (or outer) size')
            walls = [k for k in ('wall', 'thickness') if k in dims] + ([outer] if inner and outer else [])
            if len(walls) > 1:
                self.error('model-shape', tokens, f'the wall is given twice: {", ".join(walls)}')
            along('length')
        elif shape == 'box':
            along('width')
            along('height')
            if not sheet:
                along('length')
            elif set(dims) & {'length', 'half_length', 'depth', 'z_from', 'z_to'}:
                self.error('model-shape', tokens, 'a `sheet` has no depth: give its width, height and `at`')
            if envelope and 'wall' in dims:
                self.error('model-shape', tokens, 'the envelope is solid')
        elif shape == 'cone':
            need('r_from', 'r_to', 'z_from', 'z_to')
        elif shape == 'toroid':
            need('count', 'd_in', 'd_out')
            self.one_of(dims, ('length', 'half_length'), tokens)
        elif shape == 'dipole':
            need('gap')
            along('width')
            along('height')
            along('length', pair=False)
        elif shape == 'plane_stack':
            need('count')
            for full, axis in (('width', 'x'), ('height', 'y'), ('length', 'z')):
                if axis != stack or 'pitch' not in dims:
                    along(full, pair=False)
                elif full in dims or f'half_{full}' in dims:
                    self.error('model-shape', tokens, f'planes stacked along {stack} take `pitch` or '
                               f'`{full}`, not both')
        elif shape == 'string_array':
            need('strings')  # `spacing` too, for more than one (see `geometry`)
            depths = [k for k in ('depth_top', 'depth_bottom') if k in dims]
            floor = [k for k in ('floor_depth', 'height_first', 'height_last') if k in dims]
            if depths and floor:
                self.error('model-shape', tokens, 'give the depths (`depth_top`, `depth_bottom`) or the floor '
                           '(`floor_depth`, `height_first`, `height_last`), not both')
            elif floor:
                need('floor_depth', 'height_first', 'height_last')
                if 'unit_spacing' in dims:
                    self.error('model-shape', tokens, '`unit_spacing` goes with `depth_bottom`')
            elif 'unit_spacing' in dims:
                need('depth_bottom', 'units_per_string')
                if 'depth_top' in dims:
                    self.error('model-shape', tokens, 'give `depth_top` or `unit_spacing`, not both')
            else:
                need('depth_top', 'depth_bottom')
        elif shape == 'surface_array':
            need('units')
        elif shape == 'surface_units':
            need('on', 'count')

    def z_extent(self, v: dict, full: str = 'length') -> tuple[float, float]:
        """(low, high) along the shape's axis from whichever form was given."""
        start = v.get('z_from')
        if start is not None and 'z_to' in v:
            return start, v['z_to']
        if start is not None:
            return start, start + v.get('depth', v.get(full, 0.0))
        size = v.get(full, 2 * v.get(f'half_{full}', 0.0))
        return -size / 2, size / 2

    def extent(self, v: dict, full: str) -> tuple[float, float]:
        size = v.get(full, 2 * v.get(f'half_{full}', 0.0))
        return -size / 2, size / 2

    def geometry(self, layer: dict, v: dict, tokens: tuple, notes: list[str]) -> dict | None:
        """The geom of shapes.js from a layer's values `v` (metres, degrees, counts)."""
        shape = layer['shape']
        form = layer.get('form')
        axis = layer.get('axis', 'z')

        def radius(side: str) -> float | None:
            if f'r_{side}' in v:
                return v[f'r_{side}']
            return v[f'd_{side}'] / 2 if f'd_{side}' in v else None

        def order(low: float, high: float, what: str) -> bool:
            if low >= high:
                self.error('model-order', tokens, f'{what}: {low:g} m is not less than {high:g} m')
                return False
            return True

        geom: dict[str, Any]
        if shape in ('tube', 'disk', 'vessel', 'sphere'):
            inner, outer = radius('in'), radius('out')
            ball = shape == 'sphere' or form == 'sphere'
            if shape == 'vessel':
                wall = v.get('wall', v.get('thickness'))
                base = inner if inner is not None else outer
                if wall is None and inner is not None and outer is not None:
                    wall = outer - inner
                if wall is None:
                    wall = max(0.01, 0.004 * base)
                    notes.append(NOTE_WALL)
                # Inside sizes keep the wall outside them; an outer size keeps it inside.
                if inner is not None:
                    outer = inner + wall
                else:
                    inner = outer - wall
                if inner <= 0:
                    self.error('model-order', tokens, 'the wall is as thick as the vessel')
                    return None
            else:
                if 'thickness' in v:
                    if ball and outer is not None:
                        inner = outer - v['thickness']
                    elif inner is not None:
                        outer = inner + v['thickness']
                inner = 0.0 if inner is None else inner
            if not order(inner, outer, 'inner and outer radius'):
                return None
            geom = {'kind': 'sphere' if ball else 'tube', 'r0': inner, 'r1': outer}
            if shape == 'vessel':
                geom['closed'] = True
            if not ball:
                low, high = self.z_extent(v)
                if not order(low, high, 'start and end'):
                    return None
                if shape == 'vessel' and 'length_is' in layer:
                    geom['length_is'] = layer['length_is']  # the end walls stay within the length
                elif shape == 'vessel':  # `length` is the inside; the end walls go outward
                    low, high = low - (outer - inner), high + (outer - inner)
                geom.update(axis=axis, z0=low, z1=high)
        elif shape == 'cone':
            if not order(v['z_from'], v['z_to'], 'start and end'):
                return None
            geom = {'kind': 'cone', 'axis': axis, 'r_from': v['r_from'], 'r_to': v['r_to'],
                    'z0': v['z_from'], 'z1': v['z_to']}
            if 'wall' in v:
                geom['wall'] = v['wall']
        elif shape == 'toroid':
            inner, outer = v['d_in'] / 2, v['d_out'] / 2
            low, high = self.extent(v, 'length')
            if not order(inner, outer, 'inner and outer diameter'):
                return None
            geom = {'kind': 'toroid', 'axis': 'z', 'count': v['count'], 'r0': inner, 'r1': outer,
                    'z0': low, 'z1': high}
            notes.append(NOTE_COIL)
            if v['count'] > MAX_COILS:
                notes.append(NOTE_CAPPED.format(n=MAX_COILS, count=v['count'], things='coils'))
        elif shape in ('box', 'dipole', 'plane_stack'):
            (x0, x1), (y0, y1) = self.extent(v, 'width'), self.extent(v, 'height')
            z0, z1 = self.z_extent(v)
            if 'sheet' in layer:
                z0, z1 = -SHEET_M / 2, SHEET_M / 2
            if shape == 'plane_stack':
                stack = layer.get('axis', 'z')
                count = v['count']
                if 'pitch' in v:
                    # The planes' centres are `pitch` apart and the stack ends at the outer faces
                    # of what is drawn: the sourced `thickness`, or the drawn one without it.
                    pitch, thick = v['pitch'], v.get('thickness')
                    if thick is not None and thick > pitch * (1 + 1e-9):
                        self.error('model-order', tokens, 'a plane is thicker than the spacing between planes')
                        return None
                    # From the outer face of the first plane to that of the last: planes that
                    # touch (thickness = pitch) make count x pitch.
                    span = (count - 1) * pitch + (PLANE_FILL * pitch if thick is None else min(thick, pitch))
                    if stack == 'z':
                        z0 = v.get('z_from', -span / 2)
                        z1 = z0 + span
                    elif stack == 'x':
                        x0, x1 = -span / 2, span / 2
                    else:
                        y0, y1 = -span / 2, span / 2
                if count < 2:
                    self.error('model-order', tokens, 'a stack has at least 2 planes; draw one as a box')
                    return None
            if not (order(x0, x1, 'width') and order(y0, y1, 'height') and order(z0, z1, 'length')):
                return None
            geom = {'x0': x0, 'x1': x1, 'y0': y0, 'y1': y1, 'z0': z0, 'z1': z1}
            if shape == 'box':
                geom['kind'] = 'box'
                if 'sheet' in layer:
                    geom['sheet'] = True
                    notes.append(NOTE_SHEET)
                if 'opening_not_drawn' in layer:
                    geom['open'] = True
                    notes.append(NOTE_OPEN)
                if 'wall' in v:
                    geom['wall'] = v['wall']
            elif shape == 'dipole':
                gap_axis = layer.get('gap_axis', 'y')
                across = x1 - x0 if gap_axis == 'x' else y1 - y0
                if not order(v['gap'], across, f'the gap and the size along {gap_axis}'):
                    return None
                geom.update(kind='dipole', gap=v['gap'], gap_axis=gap_axis)
                notes.append(NOTE_COIL)
            else:
                drawn = min(v['count'], MAX_PLANES)
                geom.update(kind='planes', axis=layer.get('axis', 'z'), count=drawn)
                if 'pitch' in v and drawn == v['count']:
                    geom['pitch'] = v['pitch']
                if 'thickness' in v:
                    geom['thickness'] = v['thickness']
                if drawn < v['count']:
                    notes.append(NOTE_PLANES.format(n=drawn, count=v['count']))
        elif shape == 'string_array':
            if 'floor_depth' in v:
                # Heights above the floor, turned into depths: a definition, and the note says so.
                floor, first, last = v['floor_depth'], v['height_first'], v['height_last']
                if not (order(first, last, 'the lowest and highest height above the floor')
                        and order(last, floor, 'the highest height and the depth of the floor')):
                    return None
                top, bottom = floor - last, floor - first
                notes.append(NOTE_FLOOR)
            elif 'unit_spacing' in v:
                each, bottom = v['units_per_string'], v['depth_bottom']
                top = bottom - (each - 1) * v['unit_spacing']
                if not order(0, top, 'the surface and the highest sensor') or not order(top, bottom, 'sensors'):
                    return None
                notes.append(NOTE_UNIT_SPACING)
            else:
                top, bottom = v['depth_top'], v['depth_bottom']
                if not order(top, bottom, 'top and bottom depth'):
                    return None
            if v['strings'] > 1 and 'spacing' not in v:
                self.error('model-shape', tokens, 'more than one string needs `spacing`')
                return None
            spacing = v.get('spacing', 0.0)
            geom = {'kind': 'strings', 'count': v['strings'], 'spacing': spacing,
                    'y0': -bottom, 'y1': -top,
                    'units_per_string': v.get('units_per_string', 0),
                    'unit_d': (spacing or bottom - top) * STRING_UNIT_FILL}
            strings, each = v['strings'], v.get('units_per_string', 0)
            if not self.plausible(strings * each, (*tokens, 'dims', 'units_per_string')):
                return None
            if 'unit_word' in layer:
                geom['unit_word'] = layer['unit_word']
            notes.append(NOTE_POSITIONS if 'positions_from' in layer else NOTE_LONE if strings == 1 else NOTE_ARRAY)
            if each:  # a sourced `unit_d` is shown as a fact; the drawn balls are far larger
                notes.append(NOTE_SENSORS)
            drawn = min(strings, MAX_ARRAY)
            if drawn < strings:
                notes.append(NOTE_CAPPED.format(n=drawn, count=strings, things='strings'))
            if each > MAX_UNITS // drawn:
                notes.append(NOTE_CAPPED.format(n=MAX_UNITS // drawn, count=each,
                                                things='sensors on each string'))
        elif shape == 'surface_array':
            size = v.get('unit_d', GROUND_UNIT_M)
            if v['units'] > 1 and 'spacing' not in v:
                self.error('model-shape', tokens, 'more than one unit needs `spacing`')
                return None
            geom = {'kind': 'ground_units', 'count': v['units'], 'spacing': v.get('spacing', 0.0), 'unit_d': size,
                    'unit_height': v.get('unit_height', size / 3)}
            grid = layer.get('grid')
            if 'positions_from' in layer:
                notes.append(NOTE_POSITIONS)
            else:
                notes.append(NOTE_LONE if v['units'] == 1 else NOTE_GRID.format(grid=grid) if grid else NOTE_ARRAY)
            if grid:
                if 'positions_from' in layer:
                    self.error('model-shape', tokens, 'published positions have their own pattern: no `grid`')
                    return None
                geom['grid'] = grid
            if 'unit_word' in layer:
                geom['unit_word'] = layer['unit_word']
            if 'stations' in v:
                if 'unit_word' not in layer or 'positions_from' not in layer:
                    self.error('model-shape', tokens, '`stations` needs `unit_word` and `positions_from`: '
                               'a grid would not stand the units in their stations')
                    return None
                if v['stations'] > v['units']:
                    self.error('model-order', tokens, 'more stations than units')
                    return None
                geom['stations'] = v['stations']
            if v['units'] > MAX_ARRAY:
                notes.append(NOTE_CAPPED.format(n=MAX_ARRAY, count=v['units'], things='stations'))
            if 'unit_d' not in v:
                notes.append(NOTE_UNIT)
            elif 'unit_height' not in v:
                notes.append(NOTE_UNIT_HEIGHT)
        else:  # surface_units
            geom = {'kind': 'surface_units', 'on': layer['dims']['on'], 'count': v['count'],
                    'unit_d': v.get('unit_d', SURFACE_UNIT_M), 'face': layer.get('face', 'inner')}
            if (geom['face'] == 'top') != ('ring_radius' in v):
                self.error('model-shape', tokens, 'the face "top" and `ring_radius` go together')
                return None
            if geom['face'] == 'top':
                geom['ring_radius'] = v['ring_radius']
                notes.append(NOTE_RING)
            else:
                notes.append(NOTE_SURFACE)
            if geom['face'] == 'ends':
                notes.append(NOTE_ENDS)
            if v['count'] > MAX_UNITS:
                notes.append(NOTE_CAPPED.format(n=MAX_UNITS, count=v['count'], things='of them'))

        if 'phi_from' in v or 'phi_to' in v:
            if 'phi_from' not in v or 'phi_to' not in v:
                self.error('model-shape', tokens, 'a sector needs both `phi_from` and `phi_to`')
                return None
            low, high = v['phi_from'], v['phi_to']
            if not (-360 <= low <= 360 and low < high <= low + 360):
                self.error('model-order', tokens, f'angles {low:g} to {high:g} degrees are not a sector: '
                           'give -360 <= phi_from < phi_to <= phi_from + 360')
                return None
            geom.update(phi_from=low, phi_to=high)
        return geom

    # -- layers ------------------------------------------------------------

    def check_fields(self, layer: dict, tokens: tuple, allowed: tuple) -> bool:
        shape = layer.get('shape')
        if not isinstance(shape, str) or shape not in schema.MODEL_SHAPES:
            self.error('model-shape', (*tokens, 'shape'), f'unknown shape {shape!r}')
            return False
        ok = True
        for key in layer:
            if key in allowed or shape in _SHAPE_FIELDS.get(key, ()):
                continue
            hint = '; `on` and `count` go inside `dims`' if key in ('on', 'count') else ''
            self.error('model-shape', (*tokens, key), f'a {shape} takes no `{key}`{hint}')
            ok = False
        if shape == 'vessel' and layer.get('form') not in ('cylinder', 'sphere'):
            self.error('model-shape', (*tokens, 'form'), 'a vessel needs `form`: "cylinder" or "sphere"')
            return False
        round_axis = shape in ('tube', 'disk', 'cone') or (shape == 'vessel' and layer.get('form') == 'cylinder')
        if round_axis and layer.get('axis') not in schema.MODEL_AXES:
            self.error('model-shape', (*tokens, 'axis'), 'needs `axis`: "z" along the beam, "y" upright, "x" across')
            ok = False
        if 'length_is' in layer and layer.get('form') == 'sphere':
            self.error('model-shape', (*tokens, 'length_is'), 'a sphere has no length')
            ok = False
        if 'positions_partial' in layer and 'positions_from' not in layer:
            self.error('model-positions', (*tokens, 'positions_partial'), 'goes with `positions_from`')
            ok = False
        if shape == 'vessel' and layer.get('form') == 'sphere' and 'axis' in layer:
            self.error('model-shape', (*tokens, 'axis'), 'a sphere takes no `axis`')
            ok = False
        if shape == 'toroid' and layer.get('axis', 'z') != 'z':
            self.error('model-shape', (*tokens, 'axis'), 'a toroid is drawn about `z` only')
            ok = False
        for key, values in (('axis', schema.MODEL_AXES), ('gap_axis', schema.MODEL_GAP_AXES),
                            ('face', schema.MODEL_SURFACE_FACES), ('rests_on', schema.MODEL_RESTS_ON),
                            ('grid', schema.MODEL_GRIDS),
                            ('length_is', schema.MODEL_VESSEL_LENGTHS)):
            if key in layer and layer[key] not in values:
                self.error('model-shape', (*tokens, key), f'`{key}` is one of {", ".join(values)}')
                ok = False
        word = layer.get('unit_word', 'units')
        if not isinstance(word, str) or not schema.MODEL_UNIT_WORD_RE.fullmatch(word):
            self.error('model-shape', (*tokens, 'unit_word'), '`unit_word` names many of them in small letters, '
                       'such as "telescopes" or "optical detectors"')
            ok = False
        for key in ('sheet', 'opening_not_drawn'):
            if key in layer and layer[key] is not True:
                self.error('model-shape', (*tokens, key), f'`{key}` is true or absent')
                ok = False
        if 'group' in layer and not _text(layer['group']):
            self.error('model-shape', (*tokens, 'group'), '`group` is the words of a row, like "14 air coils"')
            ok = False
        if 'repeat' in layer and (layer['repeat'] != {'mirror': True} or shape in _NO_MIRROR
                                  or layer.get('form') == 'sphere'):
            self.error('model-shape', (*tokens, 'repeat'), f'`repeat` is {{"mirror": true}} and not for a {shape}')
            ok = False
        return ok

    def read_layer(self, layer: dict, tokens: tuple, *, envelope: bool = False) -> dict | None:
        """One layer (or the envelope) as built, or None when it cannot be drawn."""
        dims = layer.get('dims')
        allowed = ('shape', 'dims', 'at') if envelope else _LAYER_KEYS
        if not self.check_fields(layer, tokens, allowed):
            return None
        shape = layer['shape']
        if not isinstance(dims, dict):
            self.error('model-shape', (*tokens, 'dims'), '`dims` is an object')
            return None
        unknown = [k for k in dims if k not in schema.MODEL_SHAPES[shape]]
        for key in unknown:
            self.error('model-shape', (*tokens, 'dims', key), f'a {shape} has no dimension `{key}`')
        before = len(self.problems)
        self.check_groups(shape, layer.get('form'), dims, (*tokens, 'dims'), envelope,
                          layer.get('axis', 'z'), sheet='sheet' in layer)
        if 'sheet' in layer and 'z' not in (layer.get('at') or {}):
            self.error('model-shape', (*tokens, 'sheet'), 'a sheet is placed by `at.z`')
        if unknown or len(self.problems) > before:
            return None

        values: dict[str, float] = {}
        quantities: dict[str, dict] = {}
        bounds: dict[str, str] = {}
        ok = True
        for key, node in dims.items():
            where = (*tokens, 'dims', key)
            if key in schema.MODEL_REFERENCE_DIMS:
                if not isinstance(node, str):
                    self.error('model-dimension', where, '`on` is the id of a layer')
                    ok = False
                continue
            if isinstance(node, dict) and 'bound' in node:
                if envelope or set(node) != {'bound'}:
                    self.error('model-dimension', where, 'a bound stands alone, and the envelope takes none')
                    ok = False
                else:
                    bounds[key] = node['bound']
                continue
            read = self.dim(key, node, where)
            if read is None:
                ok = False
            else:
                values[key], quantities[key] = read

        at, at_facts, hole, from_face = [0.0, 0.0, 0.0], [], None, None
        positions = layer.get('at')
        if positions is not None:
            if not isinstance(positions, dict) or not positions or set(positions) - set(_AXIS):
                self.error('model-shape', (*tokens, 'at'), '`at` is an object of quantities by axis, {"z": {...}}')
                return None
            along = layer.get('axis', 'z')
            if along in positions and ('z_from' in dims or 'z_to' in dims):
                self.error('model-shape', (*tokens, 'at', along), '`z_from` already places it along this axis')
                ok = False
            if shape in ('string_array', 'surface_units'):
                self.error('model-shape', (*tokens, 'at'), f'a {shape} takes no `at`')
                ok = False
            for name in sorted(positions):
                if isinstance(positions[name], dict) and 'from_face' in positions[name]:
                    from_face = self.from_face(layer, name, positions[name], (*tokens, 'at', name))
                    if from_face is None:
                        ok = False
                    continue
                number = self.value(positions[name], (*tokens, 'at', name), 'length',
                                    tuple(schema.MODEL_LENGTH_UNITS), position=True)
                if number is None:
                    ok = False
                    continue
                at[_AXIS[name]] = number * schema.MODEL_LENGTH_UNITS[positions[name]['unit']]
                at_facts.append((f'Position along {name}', positions[name]))
        if 'hole' in layer:
            node = layer['hole']
            if not isinstance(node, dict) or set(node) != set(schema.MODEL_HOLE_KEYS):
                self.error('model-shape', (*tokens, 'hole'), '`hole` is {"width": quantity, "height": quantity}')
                return None
            read = [self.dim(k, node[k], (*tokens, 'hole', k)) for k in schema.MODEL_HOLE_KEYS]
            if any(r is None for r in read):
                return None
            hole = read
            if 'wall' in dims:
                self.error('model-shape', (*tokens, 'hole'), 'a box takes a `wall` or a `hole`, not both')
                ok = False
        if not ok:
            return None

        for key, target in bounds.items():
            value = self.bound(layer, key, target, (*tokens, 'dims', key))
            if value is None:
                ok = False
            else:
                values[key] = value
        if not ok:
            return None

        notes: list[str] = []
        geom = self.geometry(layer, values, tokens, notes)
        if geom is None:
            return None
        if shape == 'surface_units' and not self.on_host(geom, tokens):
            return None
        if hole:
            size = [hole[0][0], hole[1][0]]
            if size[0] >= geom['x1'] - geom['x0'] or size[1] >= geom['y1'] - geom['y0']:
                self.error('model-order', (*tokens, 'hole'), 'the hole is as large as the box')
                return None
            geom['hole'] = size
        elif shape == 'box' and 'opening_not_drawn' not in layer and not envelope and self.record.get('template') in (
                'collider-barrel', 'forward-spectrometer'):
            notes.append(NOTE_HOLE)
        geom['at'] = at
        geom['mirror'] = 'repeat' in layer
        position_facts = []
        if 'positions_from' in layer:
            if at[0] or at[2]:
                self.error('model-positions', (*tokens, 'at'), 'published positions are not moved in x or z')
                return None
            read = self.positions(layer, geom['count'], tokens)
            if read is None:
                return None
            geom['positions'], position_facts = read
            if 'positions_partial' in layer:
                notes.append(NOTE_PARTIAL.format(n=len(geom['positions']), count=geom['count']))
                notes.append(layer['positions_partial'])
        host = self.layers[geom['on']]['geom'] if shape == 'surface_units' else None
        if geom['mirror']:
            axial = _AXIS[geom.get('axis', 'z')] if geom['kind'] in ('tube', 'cone', 'toroid') else 2
            low, high = geom_bounds({**geom, 'mirror': False}, host)
            if low[axial] < -1e-9 and high[axial] > 1e-9:
                self.error('model-order', (*tokens, 'repeat'), 'a mirrored part lies on one side of 0; '
                           'this one crosses it and would be drawn over its own image')
                return None
        if from_face:
            face, plus, label = from_face
            geom['at'][1] = face + plus[0] - geom_bounds(geom, host)[0][1]
            at_facts.append((label, plus[1]))
        if layer.get('rests_on') == 'floor':
            if positions and 'y' in positions:
                self.error('model-shape', (*tokens, 'rests_on'), '`rests_on` already places it in y')
                return None
            geom['at'][1] = -geom_bounds(geom, host)[0][1]

        geom = {k: (val if k == 'positions' else [_round(n) for n in val] if isinstance(val, list)
                    else _round(val) if isinstance(val, float) else val) for k, val in geom.items()}
        facts = [(_LABELS[key], quantities[key]) for key in schema.MODEL_SHAPES[shape] if key in quantities]
        if shape == 'plane_stack' and _stacked(quantities.get('count')):
            facts = [('Spacing' if label == _LABELS['pitch'] else label, q) for label, q in facts]
        if hole:
            facts += [('Beam hole width', hole[0][1]), ('Beam hole height', hole[1][1])]
        facts += at_facts + position_facts
        return {'geom': geom, 'ghost': bool(bounds), 'drawn_note': ' '.join(notes) or None,
                'facts': [{'label': label, 'quantity': _fact(q)} for label, q in facts]}

    def bound(self, layer: dict, key: str, target: Any, tokens: tuple) -> float | None:
        """The face `<layer>.<face>` that fills `key`: a radius for r_*, a position for z_*.

        `-z0` and `-z1` name the face of a mirrored neighbour's other copy, at minus
        that position (A37).
        """
        name, _, face = target.partition('.') if isinstance(target, str) else ('', '', '')
        image = face.startswith('-')
        face = face[1:] if image else face
        axis = layer.get('axis', 'z')
        allowed = {'r_in': ('r0', 'r1'), 'r_out': ('r0', 'r1'), 'r_from': ('r0', 'r1'), 'r_to': ('r0', 'r1'),
                   'z_from': (f'{axis}0', f'{axis}1'), 'z_to': (f'{axis}0', f'{axis}1')}.get(key)
        if allowed is None:
            self.error('model-bound', tokens, f'a bound cannot fill `{key}`; only r_in, r_out, r_from, '
                       'r_to, z_from and z_to take one')
            return None
        if face not in allowed or (image and face[0] != 'z'):
            self.error('model-bound', tokens, f'{target!r}: `{key}` takes the face {" or ".join(allowed)}')
            return None
        if name in self.unread:  # its own findings say why; one fault is reported once
            return None
        if name == 'envelope':
            found = self.envelope
        else:
            if name not in [row.get('id') for row in self.record['layers'] if isinstance(row, dict)]:
                self.error('model-bound', tokens, f'{target!r}: there is no layer {name!r}')
                return None
            found = self.layers.get(name)
        if found is None:
            self.error('model-bound', tokens, f'{target!r}: {name!r} is not a solid that can be drawn; a '
                       'bound names a neighbour with sourced sizes, never a ghost')
            return None
        if image and not found['geom'].get('mirror'):
            self.error('model-bound', tokens, f'{target!r}: {name!r} is not mirrored, so it has no `-{face}`')
            return None
        geom = {**found['geom'], 'mirror': False}
        if face[0] == 'r':
            if geom['kind'] not in ('tube', 'sphere', 'toroid'):
                self.error('model-bound', tokens, f'{target!r}: {name!r} has no radius')
                return None
            return geom[face]
        low, high = geom_bounds(geom)
        value = (low if face[1] == '0' else high)[_AXIS[face[0]]]
        return -value if image else value

    def from_face(self, layer: dict, axis: str, node: dict, tokens: tuple) -> tuple | None:
        """`at.y` as {"from_face": "<layer>.y0|y1", "plus": quantity}: this part's lowest point
        stands `plus` above another part's bottom or top (DECISIONS 42).  Of a vessel, the
        faces are its inside floor and ceiling.  -> (face in metres, (metres, quantity), label)."""
        target = node.get('from_face')
        name, _, face = str(target).rpartition('.')
        if axis != 'y' or set(node) != {'from_face', 'plus'} or face not in ('y0', 'y1') or name == layer.get('id'):
            self.error('model-bound', tokens, 'only `at.y` takes {"from_face": "<another layer>.y0" or ".y1", '
                       '"plus": quantity}')
            return None
        plus = self.dim('z_from', node['plus'], (*tokens, 'plus'))  # a position: any sign
        if name in self.unread:
            return None
        found = self.layers.get(name)
        if found is None:
            self.error('model-bound', tokens, f'{target!r}: there is no solid layer {name!r} read before this '
                       'one (never a ghost)')
            return None
        geom = found['geom']
        low, high = geom_bounds({**geom, 'mirror': False})
        value = (low if face == 'y0' else high)[1]
        if geom.get('closed'):  # the floor and the ceiling a vessel holds
            wall = geom['r1'] - geom['r0']
            value += wall if face == 'y0' else -wall
        row = next(r for r in self.record['layers'] if r.get('id') == name)
        words = f'Lowest point above the {"bottom" if face == "y0" else "top"} of the {_mid_sentence(row["name"].split(" (")[0])}'
        return None if plus is None else (value, plus, words)

    def on_host(self, geom: dict, tokens: tuple) -> bool:
        if geom['on'] in self.unread:
            return False
        host = self.layers.get(geom['on'])
        where = (*tokens, 'dims', 'on')
        if host is None or host['shape'] not in _HOSTS:
            self.error('model-bound', where, f'`on` names {geom["on"]!r}, which is not a solid layer (a tube, '
                       'disk, vessel, sphere or box with sourced sizes)')
            return False
        base = host['geom']
        if base['mirror'] or 'phi_from' in base:
            self.error('model-bound', where, 'units cannot sit on a mirrored part or on a sector')
            return False
        if geom['face'] == 'top':
            if base['kind'] != 'tube' or base['axis'] != 'y':
                self.error('model-bound', where, 'the face "top" is the upper end of an upright tube')
                return False
            if geom['ring_radius'] + geom['unit_d'] / 2 > (base['r0'] or base['r1']):
                self.error('model-order', where, 'the ring does not fit inside its host')
                return False
        if base['kind'] == 'sphere' and geom['face'] == 'ends':
            self.error('model-bound', where, 'a sphere has no ends')
            return False
        return True

    # -- the record --------------------------------------------------------

    def _read(self) -> dict | None:
        r = self.record
        for key in _REQUIRED:
            if key not in r:
                self.error('model-type', (key,), f'required field `{key}` is missing')
        for key in r:
            if key not in _TOP_KEYS:
                self.error('model-type', (key,), f'unknown field `{key}`')
        for key, values in (('schema', (SCHEMA,)), ('type', ('detector_model',)),
                            ('template', schema.MODEL_TEMPLATES), ('level', schema.MODEL_LEVELS)):
            if key in r and r[key] not in values:
                self.error('model-type', (key,), f'`{key}` is {r[key]!r}; expected one of {", ".join(values)}')
        if 'draws' in r and r['draws'] not in schema.MODEL_DRAWS:
            self.error('model-type', ('draws',), f'`draws` is {r["draws"]!r}; expected one of '
                       f'{", ".join(schema.MODEL_DRAWS)}')
        for tokens, text in _strings(r):
            if 'EXAMPLE' in text:
                self.error('model-example', tokens, 'the word EXAMPLE marks a placeholder that must be replaced')

        configuration, frame = r.get('configuration'), r.get('frame')
        if not isinstance(configuration, dict) or not _text(configuration.get('text')) \
                or not configuration.get('sources'):
            self.error('model-type', ('configuration',), '`configuration` needs `text` and `sources`')
            configuration = {}
        else:
            self.cited(configuration, ('configuration',), quote_optional=True)
        if not isinstance(frame, dict) or not _text(frame.get('origin')):
            self.error('model-type', ('frame',), '`frame` needs `origin`, which point (0, 0, 0) is')
            frame = {}
        rows, not_drawn = r.get('layers'), r.get('not_drawn')
        if not isinstance(rows, list) or not rows or not all(isinstance(row, dict) for row in rows):
            self.error('model-type', ('layers',), '`layers` is a list of at least one layer')
            return None
        if not isinstance(not_drawn, list) or not all(
                isinstance(n, dict) and set(n) == {'name', 'reason'} and _text(n['name']) and _text(n['reason'])
                for n in not_drawn):
            self.error('model-type', ('not_drawn',), '`not_drawn` is a list of {"name", "reason"}')
            not_drawn = []

        if self.detector is None or r.get('detector_id') != f'detector:{self.slug}':
            self.error('model-detector', ('detector_id',), f'`detector_id` must be "detector:{self.slug}", '
                       'an existing detector record named like this file')
        if r.get('slug') != self.slug:
            self.error('model-detector', ('slug',), f'`slug` must be the file name, {self.slug!r}')

        if isinstance(r.get('envelope'), dict):
            envelope = r['envelope']
            if envelope.get('shape') not in ('tube', 'box', 'sphere'):
                self.error('model-shape', ('envelope', 'shape'), 'the envelope is one solid: tube, box or sphere')
            else:
                self.envelope = self.read_layer(envelope, ('envelope',), envelope=True)
                if self.envelope is None:
                    self.unread.add('envelope')
        elif 'envelope' in r:
            self.error('model-shape', ('envelope',), '`envelope` is an object')

        ids: list[str] = []
        for index, row in enumerate(rows):
            tokens = ('layers', index)
            ident = row.get('id')
            if not isinstance(ident, str) or not schema.SLUG_RE.match(ident) or ident == 'envelope' or ident in ids:
                self.error('model-layer-id', (*tokens, 'id'), f'layer id {ident!r} must be a slug, unique in '
                           'the file and not "envelope"')
            ids.append(ident)
            if row.get('role') not in schema.MODEL_ROLES:
                self.error('model-role', (*tokens, 'role'), f'unknown role {row.get("role")!r}')
            for key in ('name', 'what'):
                if not _text(row.get(key)):
                    self.error('model-type', (*tokens, key), f'a layer needs `{key}`')
            if len(_text(row.get('name'))) > schema.MODEL_NAME_MAX_CHARS:
                self.error('model-words', (*tokens, 'name'), f'a name is at most {schema.MODEL_NAME_MAX_CHARS} characters')
            if _words(row.get('what')) > schema.MODEL_WHAT_MAX_WORDS:
                self.error('model-words', (*tokens, 'what'), f'`what` is at most {schema.MODEL_WHAT_MAX_WORDS} words')
            if _words(row.get('ghost_reason')) > schema.MODEL_GHOST_REASON_MAX_WORDS:
                self.error('model-words', (*tokens, 'ghost_reason'),
                           f'`ghost_reason` is at most {schema.MODEL_GHOST_REASON_MAX_WORDS} words')
            bounded = isinstance(row.get('dims'), dict) and any(
                isinstance(d, dict) and 'bound' in d for d in row['dims'].values())
            if bounded != bool(_text(row.get('ghost_reason'))):
                self.error('model-ghost-reason', (*tokens, 'ghost_reason'),
                           'a layer with a bound says why in `ghost_reason`' if bounded
                           else '`ghost_reason` belongs to a layer with a bound')
            material = row.get('material')
            if material is not None and self.cited(material, (*tokens, 'material')) \
                    and not _text(material.get('value')):
                self.error('model-type', (*tokens, 'material'), '`material` needs a `value` in words')
        if _words(configuration.get('text')) > schema.MODEL_CONFIGURATION_MAX_WORDS:
            self.error('model-words', ('configuration', 'text'),
                       f'at most {schema.MODEL_CONFIGURATION_MAX_WORDS} words')

        # Solids first, then the ghosts that lean on them, then the units on their hosts.
        def rank(item):
            row = item[1]
            dims = row.get('dims') if isinstance(row.get('dims'), dict) else {}
            if row.get('shape') == 'surface_units':
                return 2
            places = row.get('at') if isinstance(row.get('at'), dict) else {}
            return 1 if any(isinstance(d, dict) and ('bound' in d or 'from_face' in d)
                            for d in (*dims.values(), *places.values())) else 0

        self.centre_of_positions(rows)
        built: dict[int, dict] = {}
        for index, row in sorted(enumerate(rows), key=rank):
            out = self.read_layer(row, ('layers', index))
            if out is None:
                if isinstance(row.get('id'), str):
                    self.unread.add(row['id'])
                continue
            out['installed'] = self.installed(row, ('layers', index))
            built[index] = out
            # A ghost is never a neighbour, so it is not offered to bounds or units.
            if not out['ghost'] and isinstance(row.get('id'), str):
                self.layers[row['id']] = {**out, 'shape': row['shape']}

        note = r.get('size_note')
        if note is not None and self.cited(note, ('size_note',)) and not (
                isinstance(note, dict) and _text(note.get('text')) and note.get('sources')):
            self.error('model-type', ('size_note',), '`size_note` needs `text`, `sources`, `quote`, `locator`')

        floor_quantity = None
        if 'floor_y' in frame:
            floor_quantity = self.dim('z_from', frame['floor_y'], ('frame', 'floor_y'))
        fields = self.read_fields(ids)
        muon_loss = self.read_muon_loss()
        layers = [self.built_layer(rows[i], built[i]) for i in sorted(built)]
        if len(built) == len(rows):
            self.cross_rules(rows, layers)
        if self.failed:
            return None
        return self.assemble(layers, frame, floor_quantity, fields, muon_loss, configuration, not_drawn)

    def built_layer(self, row: dict, out: dict) -> dict:
        material = row.get('material')
        return {
            'id': row.get('id'), 'name': row.get('name'), 'role': row.get('role'), 'what': row.get('what'),
            'ghost': out['ghost'], 'ghost_reason': row.get('ghost_reason'), 'drawn_note': out['drawn_note'],
            'beyond_envelope': row.get('beyond_envelope'), 'geom': out['geom'], 'facts': out['facts'],
            'material': _fact(material) if isinstance(material, dict) else None,
            **({'group': row['group']} if 'group' in row else {}),
            **({'installed': out['installed']} if out.get('installed') else {}),
        }

    # -- when a part was put in (amendment A35) -----------------------------

    def when(self, node: Any, tokens: tuple, extra: tuple) -> dict | None:
        """One sourced date: {date, sources, quote, locator, confidence, verified_at}, as built."""
        allowed = ('date', 'display', 'note', 'sources', 'quote', 'locator', 'confidence', 'verified_at', *extra)
        if not isinstance(node, dict):
            self.error('model-installed', tokens, 'a date is an object: date, sources, quote, locator')
            return None
        unknown = sorted(set(node) - set(allowed))
        if unknown:
            self.error('model-installed', tokens, f'unknown field {", ".join(unknown)}')
        ok = self.cited({k: v for k, v in node.items() if k != 'count'}, tokens) and not unknown
        for key in ('sources', 'confidence', 'verified_at', 'quote'):
            if not node.get(key):
                self.error('model-installed', (*tokens, key), f'a date needs `{key}`')
                ok = False
        try:
            parsed = schema.parse_date(node.get('date')) if isinstance(node.get('date'), str) else None
        except schema.DateError as exc:
            self.error('model-installed', (*tokens, 'date'), str(exc))
            return None
        if parsed is None:
            self.error('model-installed', (*tokens, 'date'), '`date` is YYYY, YYYY-MM or YYYY-MM-DD')
            return None
        seen = schema.try_parse_date(node.get('verified_at'))
        if seen and parsed.lo() > seen.hi():
            self.error('model-installed', (*tokens, 'date'), 'the date is after `verified_at`: a part is '
                       'dated when it is in, not when it is planned')
            ok = False
        # A year the quote does not print was read from somewhere else: the note says where.
        if str(parsed.year) not in _text(node.get('quote')) and not _text(node.get('note')):
            self.error('model-installed', (*tokens, 'note'), f'the quote does not print {parsed.year}: '
                       '`note` says where the year comes from')
            ok = False
        if not ok:
            return None
        # The month it counts from: a date known only to the year counts from that year's end.
        month = f'{parsed.year:04d}-{parsed.month or 12:02d}'
        words = _text(node.get('display')) or (
            f'{parsed.day} {MONTH_NAMES[parsed.month - 1]} {parsed.year}' if parsed.day
            else f'{MONTH_NAMES[parsed.month - 1]} {parsed.year}' if parsed.month else str(parsed.year))
        return {'date': parsed.text, 'month': month, 'text': words, 'note': node.get('note') or None,
                'quote': node['quote'], 'locator': node['locator'], 'sources': list(node['sources'])}

    def installed(self, layer: dict, tokens: tuple) -> dict | None:
        """`installed`, and for a group that went in over several seasons its `count` steps."""
        if 'installed' not in layer:
            return None
        node, tokens = layer['installed'], (*tokens, 'installed')
        out = self.when(node, tokens, ('count',))
        count = node.get('count') if isinstance(node, dict) else None
        if out is None or count is None:
            return out
        tokens = (*tokens, 'count')
        total, word, steps = (count.get(k) for k in ('total', 'word', 'steps')) if isinstance(count, dict) else (None,) * 3
        if not (isinstance(total, int) and total > 0 and _text(word) and isinstance(steps, list) and len(steps) > 1
                and set(count) == {'total', 'word', 'steps'}):
            self.error('model-installed', tokens, '`count` is {total, word, steps}, with two steps or more')
            return out
        built = []
        for index, step in enumerate(steps):
            here = (*tokens, 'steps', index)
            row = self.when(step, here, ('count',))
            if row is None:
                return out
            number = step.get('count')
            if not (isinstance(number, int) and 0 < number <= total):
                self.error('model-installed', (*here, 'count'), f'a step counts 1 to {total}')
                return out
            if built and not (number > built[-1]['count'] and row['month'] > built[-1]['month']):
                self.error('model-installed', here, 'steps go up in both date and count')
                return out
            built.append({**row, 'count': number})
        if built[-1]['count'] != total or built[-1]['month'] != out['month']:
            self.error('model-installed', tokens, 'the last step reaches `total` in the month of the part\'s own date')
            return out
        return {**out, 'count': {'total': total, 'word': word, 'steps': built}}

    def read_fields(self, ids: list) -> list[dict]:
        rows = self.record.get('field', [])
        if not isinstance(rows, list):
            self.error('model-field', ('field',), '`field` is a list')
            return []
        out, seen = [], set()
        for index, row in enumerate(rows):
            tokens = ('field', index)
            if not isinstance(row, dict):
                self.error('model-field', tokens, 'a field entry is an object')
                continue
            extra = set(row) - {'id', 'region', 'kind', 'value', 'integral', 'peak'}
            if extra:
                self.error('model-field', tokens, f'unknown field {", ".join(sorted(extra))}')
            if not _text(row.get('id')) or _text(row.get('id')) in seen:
                self.error('model-field', (*tokens, 'id'), 'a field needs its own `id`')
            seen.add(_text(row.get('id')))
            if row.get('region') not in ids:
                self.error('model-field', (*tokens, 'region'), f'`region` {row.get("region")!r} is not a layer id')
            if row.get('kind') not in schema.MODEL_FIELD_KINDS:
                self.error('model-field', (*tokens, 'kind'), f'`kind` is one of {", ".join(schema.MODEL_FIELD_KINDS)}')
            given = [k for k in ('value', 'integral') if k in row]
            if len(given) != 1:
                self.error('model-field', tokens, 'give the field as `value` (tesla) or as `integral` '
                           '(tesla metres), exactly one')
                continue
            key = given[0]
            node = row[key]
            dimension = 'magnetic_field' if key == 'value' else FIELD_INTEGRAL_DIMENSION
            units = schema.UNITS['magnetic_field'] if key == 'value' else (FIELD_INTEGRAL_UNIT,)
            if not isinstance(node, dict) or node.get('dimension') != dimension or node.get('unit') not in units:
                self.error('model-field', (*tokens, key), f'`{key}` is a {dimension} in {", ".join(units)}')
                continue
            if key == 'value' and not isinstance(row.get('peak'), bool):
                self.error('model-field', (*tokens, 'peak'), 'a field in tesla says `peak`: true or false')
            if key == 'integral' and 'peak' in row:
                self.error('model-field', (*tokens, 'peak'), 'a bending power has no `peak`')
            number = self.value(node, (*tokens, key), dimension, units)
            if number is None:
                continue
            if key == 'value':
                number *= schema.UNIT_SCALE['magnetic_field'][node['unit']]
            out.append({'id': row.get('id'), 'region': row.get('region'), 'kind': row.get('kind'),
                        'peak': row.get('peak'), key: _round(number), 'quantity': _fact(node)})
        return out

    def read_muon_loss(self) -> dict | None:
        if 'muon_loss' not in self.record:
            return None
        node = self.record['muon_loss']
        number = self.value(node, ('muon_loss',), 'energy', schema.UNITS['energy'])
        if number is None:
            return None
        scale = schema.UNIT_SCALE['energy']
        return {'gev': _round(number * scale[node['unit']] / scale['GeV']), 'quantity': _fact(node)}

    def cross_rules(self, rows: list, layers: list) -> None:
        # An id or a role of the wrong type already has its finding; it must not stop the others.
        geoms = {str(layer['id']): layer['geom'] for layer in layers}
        if self.envelope:
            low, high = geom_bounds(self.envelope['geom'])
            for index, layer in enumerate(layers):
                if _text(rows[index].get('beyond_envelope')):
                    continue
                a, b = geom_bounds(layer['geom'], geoms.get(layer['geom'].get('on')))
                # A forward spectrometer's published length does not start at the collision point,
                # and the envelope is never drawn: along the beam there is nothing to compare.
                axes = {k: i for k, i in _AXIS.items()
                        if k != 'z' or self.record.get('template') != 'forward-spectrometer'}
                over = [axis for axis, i in axes.items() if max(low[i] - a[i], b[i] - high[i])
                        > 0.02 * (high[i] - low[i]) + 1e-9]
                if over:
                    self.error('model-envelope', ('layers', index), f'reaches more than 2 % past the envelope '
                               f'in {", ".join(over)}; say why in `beyond_envelope`')
        tubes = [(i, layer['geom']) for i, layer in enumerate(layers)
                 if layer['geom']['kind'] == 'tube' and not layer['ghost']]
        for n, (i, a) in enumerate(tubes):
            for j, b in tubes[n + 1:]:
                if _overlaps(a, b):
                    self.warn('model-overlap', ('layers', j), f'overlaps layer {rows[i]["id"]!r}: check which '
                              'sizes are inner and outer, radius and diameter')
        sourced = [layer for layer in layers if not layer['ghost']]
        level = self.record.get('level')
        if level == _LAYERED_LEVEL:
            roles = {str(layer['role']) for layer in sourced}
            if len(sourced) < 2:
                self.error('model-level', ('level',), 'a layered model needs at least two fully sourced layers')
            elif len(sourced) < 4 or len(roles) < 3:
                self.warn('model-layered-thin', ('level',), f'{len(sourced)} fully sourced layers in '
                          f'{len(roles)} roles: the flagship reviewer explains why in the worklog')
        elif level == _SHELL_LEVEL and not sourced:
            self.error('model-level', ('level',), 'a shell needs at least one fully sourced layer')

    def assemble(self, layers, frame, floor_quantity, fields, muon_loss, configuration, not_drawn) -> dict:
        r = self.record
        geoms = {layer['id']: layer['geom'] for layer in layers}
        boxes = [geom_bounds(layer['geom'], geoms.get(layer['geom'].get('on'))) for layer in layers]
        low = [_round(min(b[0][i] for b in boxes)) for i in range(3)]
        high = [_round(max(b[1][i] for b in boxes)) for i in range(3)]
        if floor_quantity:
            floor = floor_quantity[0]
        elif r['template'] in ('string-array', 'surface-array'):
            floor = 0.0
        else:
            floor = min(box[0][1] for layer, box in zip(layers, boxes) if layer['role'] != 'cavern') \
                if any(layer['role'] != 'cavern' for layer in layers) else low[1]
        envelope = None
        size_note = None
        if self.envelope:
            envelope = {'geom': self.envelope['geom'], 'facts': self.envelope['facts']}
            # A number written in the model may differ from the Atlas record: its note says so.
            notes = [_text(f['quantity'].get('note')) for f in self.envelope['facts']
                     if 'from_spec' not in f['quantity']]
            size_note = ' '.join(dict.fromkeys(n for n in notes if n and DRAWING_LABEL not in n.lower())) or None
        said_note = _text(r['size_note'].get('text')) if isinstance(r.get('size_note'), dict) else ''
        size_note = ' '.join(n for n in (size_note, said_note) if n) or None
        bundle = {
            'schema': SCHEMA, 'slug': self.slug, 'detector_id': r['detector_id'],
            'name': self.detector.get('name') or self.slug, 'template': r['template'], 'level': r['level'],
            'configuration': configuration,
            'frame': {'origin': frame['origin'], 'floor_y': _round(floor), 'floor_sourced': bool(floor_quantity)},
            'bounds': {'min': low, 'max': high}, 'envelope': envelope, 'size_note': size_note,
            'layers': layers, 'field': fields, 'muon_loss': muon_loss, 'not_drawn': not_drawn, 'version': '',
        }
        if said_note:
            bundle['whole_note'] = said_note  # also said in the text and the page's description
        if 'draws' in r:
            bundle['draws'] = r['draws']
            if r['level'] == _SHELL_LEVEL and len(layers) == 1 and layers[0]['role'] == 'support' \
                    and r['draws'] in OUTLINE_ROLE_WORDS:
                layers[0]['role_words'] = OUTLINE_ROLE_WORDS[r['draws']]
        if r['level'] == _SHELL_LEVEL and len(layers) == 1 and _solid_outline(r.get('draws'), layers[0]['geom']):
            bundle['solid_outline'] = True
        bundle['size_text'] = (size_text(bundle, (self.detector.get('specs') or {}).get('string_count'))
                               + _beside(bundle))
        bundle['fire'] = fire_eligibility(bundle)
        bundle['text'] = describe(bundle)
        # Last: the sizes said above are worked out from the labels as entered.
        for layer in layers:
            _bare_outer(layer['facts'])
            if layer['geom']['kind'] == 'strings' and 'unit_word' in layer['geom']:
                for fact in layer['facts']:
                    if fact['label'] == _LABELS['units_per_string']:
                        fact['label'] = f'{layer["geom"]["unit_word"].capitalize()} per string'
            if layer['geom'].get('closed') and not _walled(layer):
                for fact in layer['facts']:
                    fact['label'] = _BARE_LABELS.get(fact['label'], fact['label'])
        if envelope:
            _bare_outer(envelope['facts'])
        return bundle


def _beside(bundle: dict) -> str:
    """An array's headline counts its largest layer only: say that a lone unit stands beside it
    (H.E.S.S.: four telescopes on a square and a fifth in the middle)."""
    counts = [layer['geom']['count'] for layer in bundle['layers']
              if layer['geom']['kind'] == 'ground_units']
    lone = counts.count(1)
    if bundle['template'] != 'surface-array' or lone == len(counts) or not lone:
        return ''
    return f', and {"one" if lone == 1 else lone} more'


def _overlaps(a: dict, b: dict) -> bool:
    """Two tubes about one axis whose walls share more than 2 % of the thinner one."""
    if a['axis'] != b['axis'] or any(a['at'][i] != b['at'][i] for i in _CROSS[a['axis']]):
        return False
    k = _AXIS[a['axis']]

    def spans(g):
        low, high = g['z0'] + g['at'][k], g['z1'] + g['at'][k]
        return [(low, high), (-high, -low)] if g['mirror'] else [(low, high)]

    def shared(p, q):
        return min(p[1], q[1]) - max(p[0], q[0]) > 0.02 * min(p[1] - p[0], q[1] - q[0])

    return shared((a['r0'], a['r1']), (b['r0'], b['r1'])) and any(shared(p, q) for p in spans(a) for q in spans(b))


def _fact(quantity: dict) -> dict:
    keys = ('display', 'value', 'unit', 'quote', 'locator', 'sources', 'confidence', 'approx', 'from_spec')
    out = {k: quantity[k] for k in keys if k in quantity}
    if _text(quantity.get('note')):
        out['note'] = quantity['note']
    return out


# ---------------------------------------------------------------------------
# Words
# ---------------------------------------------------------------------------

def _three(value: float) -> str:
    """Three significant figures, with thousands separated and no trailing zeros."""
    if not value:
        return '0'
    rounded = round(value, 2 - math.floor(math.log10(abs(value))))
    text = f'{rounded:,.6f}'.rstrip('0').rstrip('.')
    return text


def _metres(value: float) -> str:
    if abs(value) >= 1000:
        return f'{_three(value / 1000)} km'
    if 0 < abs(value) < 0.01:
        return f'{_three(value * 1000)} mm'
    if 0 < abs(value) < 1:
        return f'{_three(value * 100)} cm'
    return f'{_three(value)} m'


def _extents(geom: dict, host: dict | None = None) -> list[float]:
    low, high = geom_bounds({**geom, 'mirror': False, 'at': [0, 0, 0]}, host)
    return [b - a for a, b in zip(low, high)]


def _measured(layer: dict) -> dict:
    """The geom to say sizes from: a vessel's `length` is its inside, and so is an inner
    size, so that a wall, sourced or only drawn, is never added into a number."""
    g = layer['geom']
    if not g.get('closed'):
        return g
    if 'length_is' in g:  # the length is what was entered: nothing to take off the ends
        inner = any(f['label'].startswith('Inner') for f in layer['facts'])
        return {**g, 'r1': g['r0'], 'r0': 0.0, 'closed': False} if inner else g
    # Only an outer size given, with a sourced wall or none: that outer size is what is said.
    inner = any(f['label'].startswith('Inner') for f in layer['facts'])
    wall = g['r1'] - g['r0']
    bare = {**g, 'r1': g['r0'] if inner else g['r1'], 'r0': 0.0, 'closed': False}
    if g['kind'] == 'tube':
        bare.update(z0=_round(g['z0'] + wall), z1=_round(g['z1'] - wall))
    elif not inner and NOTE_WALL not in (layer.get('drawn_note') or ''):
        return g
    return bare


_LENGTHS = ('length', 'half_length', 'depth', 'z_from', 'z_to')
_INNER = ('r_in', 'd_in')
_OUTER = ('r_out', 'd_out')


def _about(part: dict, *keys: str) -> str:
    """"about " when one of these dimensions of a layer (or the envelope) is approximate."""
    labels = {_LABELS[k] for k in keys}
    given = [f['quantity'] for f in part['facts'] if f['label'] in labels]
    if any(str(q.get('display', '')).startswith('at most ') for q in given):
        return 'at most '  # a published upper limit: its `display` says so
    return 'about ' if any(q.get('approx') for q in given) else ''


def _given(part: dict, *keys: str) -> bool:
    labels = {_LABELS[k] for k in keys}
    return any(f['label'] in labels for f in part['facts'])


def _walled(layer: dict) -> bool:
    """A vessel with a sourced wall: only there is a size called an inside one (DECISIONS 38)."""
    return bool(layer['geom'].get('closed')) and _given(layer, 'wall', 'thickness')


# Without a wall the words and the facts do not say which side of it a size is measured.
_BARE_LABELS = {_LABELS['d_in']: 'Diameter', _LABELS['r_in']: 'Radius'}
# With no inner size beside it, a size entered as `d_out`/`r_out` is just "the diameter": the
# paper need not have said "outer".
_LONE_LABELS = {_LABELS['d_out']: 'Diameter', _LABELS['r_out']: 'Radius'}


def _bare_outer(facts: list) -> None:
    if any(f['label'] in (_LABELS['r_in'], _LABELS['d_in'], _LABELS['thickness']) for f in facts):
        return
    for fact in facts:
        fact['label'] = _LONE_LABELS.get(fact['label'], fact['label'])

# Part names that start with one of these take a small letter in mid-sentence; any other first
# word may be a proper name. The same idea as lowerFirst in model3d/describe.js.
_ORDINARY_FIRST = frozenset(('Acrylic', 'Central', 'Detector', 'Inner', 'Liquid', 'Outer', 'Sensor',
                             'Stainless', 'Steel', 'Tank', 'Target', 'Water'))


def _mid_sentence(name: str) -> str:
    return name[0].lower() + name[1:] if name.split()[0] in _ORDINARY_FIRST else name


def _length_keys(part: dict) -> tuple:
    """The dimensions the extent along a shape's length comes from."""
    if _given(part, 'depth'):
        return ('depth',)
    if _given(part, 'z_to'):
        return ('z_from', 'z_to')
    return ('length', 'half_length')  # a `z_from` beside them only places the part


def _across_keys(part: dict) -> tuple:
    """The dimensions a round part's width comes from."""
    if part.get('geom', {}).get('closed'):  # a vessel is said by its inner size when it has one
        return _INNER if _given(part, *_INNER) else _OUTER
    return (*_OUTER, 'thickness', *(_INNER if _given(part, 'thickness') else ()))


def _axis_keys(part: dict, axis: int) -> tuple:
    """The dimensions that the extent of a part along x, y or z comes from."""
    g = part['geom']
    kind = g['kind']
    if kind in ('box', 'dipole', 'planes'):
        if kind == 'planes' and _AXIS[g['axis']] == axis and _given(part, 'pitch'):
            return ('pitch', 'thickness', 'count')
        return (('width', 'half_width'), ('height', 'half_height'), _length_keys(part))[axis]
    if kind in ('tube', 'cone'):
        if _AXIS[g['axis']] == axis:
            return ('z_from', 'z_to') if kind == 'cone' else _length_keys(part)
        across = ('r_from', 'r_to') if kind == 'cone' else _across_keys(part)
        return (*across, 'phi_from', 'phi_to')
    if kind == 'sphere':
        return (*_across_keys(part), 'phi_from', 'phi_to')
    if kind == 'toroid':
        return _length_keys(part) if axis == 2 else ('d_out',)
    if kind == 'strings':
        return (('depth_top', 'depth_bottom', 'floor_depth', 'height_first', 'height_last', 'unit_spacing')
                if axis == 1
                else () if 'positions' in g else ('spacing', 'strings'))
    if kind == 'ground_units':
        return (('unit_height', 'unit_d') if axis == 1
                else () if 'positions' in g else ('spacing', 'units'))
    return ()


def _solid_size(part: dict) -> str:
    """"21.6 m long, 14.6 m across" for a solid of the model's overall size."""
    geom = part['geom']
    kind = geom['kind']
    if kind == 'sphere':
        return f'{_about(part, *_across_keys(part))}{_metres(2 * geom["r1"])} across'
    if kind == 'tube':
        length = _about(part, *_length_keys(part)) + _metres(geom['z1'] - geom['z0'])
        across = _about(part, *_across_keys(part)) + _metres(2 * geom['r1'])
        if geom['axis'] == 'y':
            return f'{across} across, {length} tall'
        return f'{length} long, {across} across'
    x, y, z = (_about(part, *_axis_keys(part, i)) + _metres(v) for i, v in enumerate(_extents(geom)))
    return f'{z} long, {x} wide, {y} tall'


def _string_depths(layer: dict, g: dict) -> tuple[str, str]:
    """(top, bottom) as said; from a floor, each depth is the floor's less a height."""
    keys = ('depth_top', 'floor_depth', 'height_last')
    if _given(layer, 'unit_spacing'):
        keys = ('depth_bottom', 'unit_spacing')
    top = _about(layer, *keys) + _metres(-g['y1'])
    return top, _about(layer, 'depth_bottom', 'floor_depth', 'height_first') + _metres(-g['y0'])


def _noun(word: str, count: int) -> str:
    """A plural unit word as said of `count`: "1 telescope", "1 battery", "1 box"."""
    if count != 1:
        return word
    if word.endswith('ies'):
        return word[:-3] + 'y'
    return word[:-2] if word.endswith(('xes', 'ches', 'shes', 'sses')) else word[:-1]


def _stations(layer: dict, g: dict) -> str:
    """"162 tanks in 81 stations", "4 telescopes", or "81 stations"."""
    number = f'{_about(layer, "units")}{g["count"]:,} {_noun(g.get("unit_word", "stations"), g["count"])}'
    if 'stations' not in g:
        return number
    return f'{number} in {_about(layer, "stations")}{g["stations"]:,} {_noun("stations", g["stations"])}'


_RANGE_RE = re.compile(r'(about )?[\d.,]+ to [\d.,]+ (mm|cm|m|km)')


def _apart(layer: dict, g: dict) -> str:
    """"125 m apart", or nothing: for one unit, or for named units at their published places
    whose spacing is only an average (their source's own range is said, if it prints one)."""
    if g['count'] == 1:
        return ''
    if 'unit_word' in g and 'positions' in g and 'stations' not in g:
        printed = next((str(f['quantity'].get('display', '')) for f in layer['facts']
                        if f['label'] == _LABELS['spacing']), '')
        if _RANGE_RE.fullmatch(printed):
            return f'{printed} apart'
        if _about(layer, 'spacing'):
            return ''
    return f'{_about(layer, "spacing")}{_metres(g["spacing"])} apart'


def size_text(bundle: dict, total_strings: dict | None = None) -> str:
    """The overall size: the envelope's, or for arrays their sourced numbers, or the parts'.

    A detector's strings may stand in several layers, some of them the same strings twice, so
    they are not added up: the detector record's `string_count` (`total_strings`) is said. Not
    where one layer draws the whole array at its published places: that is the array as the
    model shows it (Baikal-GVD as it stood in 2021, 64 strings of the record's 96)."""
    if bundle.get('envelope'):
        return _solid_size(bundle['envelope'])
    parts = [{**layer, 'geom': _measured(layer)} for layer in bundle['layers']]
    kind = {'string-array': 'strings', 'surface-array': 'ground_units'}.get(bundle['template'])
    arrays = [p for p in parts if p['geom']['kind'] == kind]
    if arrays:
        part = max(arrays, key=lambda p: p['geom']['count'])
        main = part['geom']
        if kind == 'strings':
            top, bottom = _string_depths(part, main)
            number = f'{_about(part, "strings")}{main["count"]:,}'
            total = total_strings or {}
            whole = len(arrays) == 1 and 'positions' in main
            if not whole and _number(total.get('value')) and total['value'] >= main['count']:
                number = f'{"about " if total.get("approx") else ""}{int(total["value"]):,}'
            return f'{number} strings, {top} to {bottom} deep'
        said = [_stations(part, main), _apart(part, main)]
        if main['count'] == 1 and _given(part, 'unit_d'):
            said.append(f'{_about(part, "unit_d")}{_metres(main["unit_d"])} across')
        return ', '.join(filter(None, said))
    if len(parts) == 1 and parts[0]['geom']['kind'] in ('tube', 'sphere'):
        return _solid_size(parts[0])
    by_id = {p['geom'].get('on'): None for p in parts}
    by_id.update({p['id']: p['geom'] for p in parts})
    boxes = [geom_bounds(p['geom'], by_id.get(p['geom'].get('on'))) for p in parts]
    sizes, abouts = [], []
    for i in range(3):
        low, high = min(b[0][i] for b in boxes), max(b[1][i] for b in boxes)
        sizes.append(high - low)
        # "about" when a part that reaches an end of the model is only approximately there.
        ends = [p for p, b in zip(parts, boxes) if b[0][i] - low < 1e-6 or high - b[1][i] < 1e-6]
        approx = any(_about(p, *_axis_keys(p, i)) or any(
            f['label'] == f'Position along {"xyz"[i]}' and f['quantity'].get('approx') for f in p['facts'])
            for p in ends)
        abouts.append('about ' if approx else '')
    x, y, z = sizes
    said = [a + _metres(v) for a, v in zip(abouts, sizes)]
    if max(x, y) < 1.2 * min(x, y):
        return f'{said[2]} long, {said[0 if x >= y else 1]} across'
    return f'{said[2]} long, {said[0]} wide, {said[1]} tall'


def _stacked(count: dict | None) -> str:
    """What a plane stack counts, when its sourced `display` says it is not planes: "28 blocks",
    "2 stations" (ALICE's trigger is 2 stations of two planes each, not 2 planes)."""
    noun = re.fullmatch(r'[\d, ]+([a-z][a-z -]*)', _text((count or {}).get('display')))
    noun = noun[1] if noun else ''
    return noun if noun not in ('planes', 'plane') else ''


def partly_sourced(layer: dict) -> bool:
    """A ghost that still has a sourced size of its own (a width, say)."""
    return any(f['label'] != 'Number' and not f['label'].startswith(('Position', 'Lowest point'))
               for f in layer['facts'])


def _layer_words(layer: dict, geoms: dict, template: str = '') -> str:
    g = layer['geom']
    if g['kind'] == 'ground_units' and g['count'] == 1:
        return f'{_stations(layer, g) if "unit_word" in g else "one"} on the ground'
    g = _measured(layer)
    kind = g['kind']
    part = {**layer, 'geom': g}
    # A mirrored part that starts at the middle is one long part, not a pair.
    twice = ', at both ends' if g['mirror'] and abs(g.get('z0', 1)) > 1e-9 else ''
    # "inside" is said only of an inside size whose wall is sourced (DECISIONS 38).
    walled = _walled(layer)
    inner = walled and _given(layer, *_INNER)
    if kind == 'cone':
        across = _about(layer, 'r_from', 'r_to') + _metres(2 * max(g['r_from'], g['r_to']))
        length = _about(layer, 'z_from', 'z_to') + _metres(g['z1'] - g['z0'])
        return f'{across} across and {length} long{twice}'
    if kind == 'tube':
        sector = ''
        if 'phi_from' in g:
            sector = (f', from {_about(layer, "phi_from")}{_three(g["phi_from"])} to '
                      f'{_about(layer, "phi_to")}{_three(g["phi_to"])} degrees around')
        length = _about(layer, *_length_keys(layer)) + _metres(g['z1'] - g['z0'])
        # A xenon cylinder lying along z has no beam: its wall is told by its width, like any vessel.
        if g['axis'] == 'z' and g['r0'] > 0 and not g.get('closed') and template != 'xenon-cylinder':
            near, far = _metres(g['r0']), _metres(g['r1'])
            near_about, far_about = _about(layer, *_INNER), _about(part, *_across_keys(part))
            reach = (f'{near_about or far_about}{near}' if near == far
                     else f'{near_about}{near} to {far_about}{far}')
            return f'{reach} from the beam line{sector}{twice}'
        across = _about(part, *_across_keys(part)) + _metres(2 * g['r1']) + ' across'
        tall = 'tall' if g['axis'] == 'y' else 'long'
        if walled and 'length_is' in layer['geom']:  # the length entered is not the inside one
            if inner:
                return f'{length} {tall} and {across} inside{sector}{twice}'
        elif walled:  # a vessel's length is otherwise its inside
            tall += ' inside'
            if not inner:  # the length goes first, so that "inside" is not read with the width
                return f'{length} {tall} and {across}{sector}{twice}'
        return f'{across} and {length} {tall}{sector}{twice}'
    if kind == 'sphere':
        across = _about(part, *_across_keys(part)) + _metres(2 * g['r1'])
        return f'a sphere {across} across{" inside" if inner else ""}'
    if kind == 'toroid':
        return (f'{_about(layer, "count")}{g["count"]} coils, {_about(layer, "d_out")}{_metres(2 * g["r1"])} '
                f'across and {_about(layer, *_length_keys(layer))}{_metres(g["z1"] - g["z0"])} long')
    if kind == 'strings':
        top, bottom = _string_depths(layer, g)
        said = (f'{_about(layer, "strings")}{g["count"]:,} {_noun("strings", g["count"])} from {top} to '
                f'{bottom} below the surface')
        each = g['units_per_string']
        if 'unit_word' in g and each:
            said += f', {_about(layer, "units_per_string")}{each:,} {_noun(g["unit_word"], each)} on each'
        return said
    if kind == 'ground_units':
        apart = _apart(layer, g)
        if 'stations' in g:
            return f'{_stations(layer, g)} on the ground, the stations {apart}'
        lattice = f' on a {g["grid"]} grid' if 'grid' in g else ''
        return f'{_stations(layer, g)} on the ground{", " + apart if apart else ""}{lattice}'
    if kind == 'surface_units':
        return f'{_about(layer, "count")}{g["count"]:,} of them on the {_mid_sentence(geoms[g["on"]]["name"])}'
    extents = (g['x1'] - g['x0'], g['y1'] - g['y0'], g['z1'] - g['z0']) if kind == 'planes' else _extents(g)
    x, y, z = (_about(part, *_axis_keys(part, i)) + _metres(v) for i, v in enumerate(extents))
    if g.get('sheet'):
        return f'{x} wide and {y} tall{twice}'  # its depth is a drawing
    size = f'{x} wide, {y} tall and {z} long'
    if kind == 'planes':
        quantity = next((f['quantity'] for f in layer['facts'] if f['label'] == 'Number'), None)
        count = quantity['value'] if quantity else g['count']
        noun = _stacked(quantity) or 'planes'
        placed = ''.join(f', its lowest point {f["quantity"]["display"]}{f["label"][len("Lowest point"):]}'
                         for f in layer['facts'] if f['label'].startswith('Lowest point above'))
        return f'{_about(layer, "count")}{int(count):,} {noun}, {size} in all{twice}{placed}'
    return f'{size}{twice}'


_ORDINALS = {2: 'half', 3: 'one third', 4: 'one quarter', 5: 'one fifth', 6: 'one sixth', 7: 'one seventh',
             8: 'one eighth', 9: 'one ninth', 10: 'one tenth'}


def _lower_first(words: str) -> str:
    return words[:1].lower() + words[1:]


def describe(bundle: dict) -> str:
    """The text description (section 3.8): one sentence a layer, without any 3-D code."""
    layers = bundle['layers']
    geoms = {layer['id']: layer for layer in layers}
    template = bundle['template']
    if template in ('forward-spectrometer', 'long-spectrometer'):
        order = 'Along the beam'
    elif template in ('string-array', 'surface-array', 'plane-stack'):
        order = 'The parts'
    else:
        order = 'From the inside out'
    parts = f'{len(layers)} part{"" if len(layers) == 1 else "s"}'
    sentences = [f'{bundle["name"]} is drawn as {parts}: {bundle["size_text"]}.']
    if 'draws' in bundle:
        sentences.append(f'What is drawn: {_lower_first(DRAWS_WORDS[bundle["draws"]])}.')
    version = (bundle.get('configuration') or {}).get('text')
    if version:
        sentences.append(f'Which version: {version}')
    if bundle.get('whole_note'):
        sentences.append(bundle['whole_note'])
    sentences.append(f'{order}:')
    said_groups = set()
    for layer in layers:
        role = _lower_first(layer.get('role_words') or ROLE_LABELS[layer['role']])
        group = layer.get('group')
        if group:
            if group not in said_groups:
                said_groups.add(group)
                sentences.append(_group_words(group, [m for m in layers if m.get('group') == group], geoms,
                                              bundle['frame']['origin'], template))
            continue
        if layer['ghost'] and partly_sourced(layer):
            sentences.append(f'{layer["name"]} ({role}) is drawn faintly because its size is only partly sourced.')
        elif layer['ghost']:
            sentences.append(f'{layer["name"]} ({role}) is drawn faintly because its size is not sourced.')
        else:
            sentences.append(f'{layer["name"]} ({role}): {_layer_words(layer, geoms, template)}.')
    if template not in ('string-array', 'surface-array'):
        sentences.append(_beside_a_person(bundle))
    return ' '.join(sentences)


# Below each height in metres, where a model that tall comes to on a 1.8 m person.
_UP_TO = ((0.45, 'stands lower than a 1.8 m person\'s knee'),
          (0.65, 'comes up to about a 1.8 m person\'s knee'),
          (0.9, 'comes up to about a 1.8 m person\'s thigh'),
          (1.15, 'comes up to about a 1.8 m person\'s waist'),
          (1.5, 'comes up to about a 1.8 m person\'s chest'),
          (2.1, 'is about as tall as a 1.8 m person'),
          (2.7, 'is a little taller than a 1.8 m person'))


def _beside_a_person(bundle: dict) -> str:
    """How the model compares with a person, or with a hand, true at every size."""
    height = bundle['bounds']['max'][1] - bundle['frame']['floor_y']
    largest = max(high - low for low, high in zip(bundle['bounds']['min'], bundle['bounds']['max']))
    if largest <= 0.1:
        return 'The whole model is small enough to hold in one hand.'
    if largest <= 0.3:
        return 'The whole model is small enough to hold in two hands.'
    for limit, words in _UP_TO:
        if height < limit:
            return f'The whole model {words}.'
    if height < 3.1:  # above that the nearest round share is a half, then a third
        return 'A 1.8 m person would reach about two thirds of the way up.'
    ratio = round(height / 1.8)
    return f'A 1.8 m person would reach about {_ORDINALS.get(ratio, f"1/{ratio:,}")} of the way up.'


def _group_words(group: str, members: list, geoms: dict, origin: str, template: str) -> str:
    """One sentence for parts that are alike and differ only in where they stand along z."""
    first = members[0]
    each = {_layer_words(m, geoms, template) for m in members}
    if len(each) > 1:  # not alike after all: say every one
        return ' '.join(f'{m["name"]}: {_layer_words(m, geoms, template)}.' for m in members)
    places = [m['geom']['at'][2] + (m['geom']['z0'] + m['geom']['z1']) / 2 for m in members]

    origin = origin.split(';')[0].rstrip('.')
    origin = 'the ' + origin[4:] if origin.startswith('The ') else origin

    def side(z):
        return f'{_metres(abs(z))} {"before" if z < 0 else "after"}'

    return (f'{group} ({ROLE_LABELS[first["role"]].lower()}): each {each.pop()}, with their middles from '
            f'{side(min(places))} to {side(max(places))} {origin}, along the beam.')


def fire_eligibility(bundle: dict) -> dict:
    """{ok, reason}: whether "Fire a particle" can use the model (section 4.1); when it can, `kind`
    says how:
    a `barrel` seen along the beam, a `tracking` barrel with no calorimeter (ALICE), or a
    `forward` spectrometer seen from above (LHCb)."""
    def no(reason):
        return {'ok': False, 'reason': reason}

    layered = bundle['level'] == _LAYERED_LEVEL
    if layered and bundle['template'] == 'forward-spectrometer':
        return _forward_eligibility(bundle, no)
    if not layered:
        return no('This works only in a detector modelled layer by layer.')
    if bundle['template'] != 'collider-barrel':
        return no('There is no sourced account here yet of what a fired particle does in it.')
    if not any(f['kind'] == 'solenoid' and f.get('value') and f.get('peak') is False for f in bundle['field']):
        return no('No sourced solenoid field.')
    calorimeters = any(l['role'] in ('em_calorimeter', 'hadron_calorimeter') for l in bundle['layers'])
    roles = (('tracker', 'em_calorimeter', 'hadron_calorimeter', 'muon_system') if calorimeters
             else ('tracker', 'particle_id'))
    for role in roles:
        # The muon chambers may be a ghost in length, as long as both radii are sourced
        # (the particle is followed across them, not along them).
        def sourced(layer):
            radii = [f for f in layer['facts']
                     if 'radius' in f['label'].lower() or 'diameter' in f['label'].lower()
                     or f['label'] == 'Thickness']
            return not layer['ghost'] or (role == 'muon_system' and len(radii) == 2)

        if not any(l['role'] == role and sourced(l) and l['geom']['kind'] == 'tube'
                   and l['geom']['axis'] == 'z'
                   and (l['geom']['z0'] <= 0 <= l['geom']['z1'] or (l['geom']['mirror'] and l['geom']['z0'] == 0))
                   for l in bundle['layers']):
            return no(f'Its model has no full ring around the beam, with sourced sizes, for the {ROLE_LABELS[role].lower()}.')
    if calorimeters and not bundle.get('muon_loss'):
        return no('No sourced energy loss of a muon in the calorimeters.')
    return {'ok': True, 'reason': None, 'kind': 'barrel' if calorimeters else 'tracking'}


def _forward_eligibility(bundle: dict, no) -> dict:
    ids = {l['id'] for l in bundle['layers']}
    if not any(f['kind'] == 'dipole' and f.get('integral') and f.get('region') in ids for f in bundle['field']):
        return no('No sourced bending power of its magnet.')
    for role in ('em_calorimeter', 'hadron_calorimeter', 'muon_system'):
        if not any(l['role'] == role and l['geom']['kind'] == 'box' and not l['ghost'] for l in bundle['layers']):
            return no(f'Its model has no sourced plane for the {ROLE_LABELS[role].lower()}.')
    return {'ok': True, 'reason': None, 'kind': 'forward'}


# ---------------------------------------------------------------------------
# The shaft ride's waypoints
# ---------------------------------------------------------------------------

def _waypoints(record: dict) -> _Reader:
    """The findings about `shaft-ride.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    rows = record.get('points')
    if record.get('schema') != SCHEMA or record.get('slug') != WAYPOINTS_SLUG \
            or not isinstance(rows, list) or not rows or not all(isinstance(p, dict) for p in rows):
        reader.error('model-type', (), 'the waypoint file needs `schema`, `slug` "shaft-ride" and `points`')
        return reader
    for tokens, text in _strings(record):
        if 'EXAMPLE' in text:
            reader.error('model-example', tokens, 'the word EXAMPLE marks a placeholder')
    depth, flux = -math.inf, math.inf
    for index, point in enumerate(rows):
        tokens = ('points', index)
        if not _text(point.get('id')) or not _text(point.get('label')):
            reader.error('model-type', tokens, 'a point needs `id` and `label`')
        d = reader.value(point.get('depth_mwe'), (*tokens, 'depth_mwe'), 'depth_mwe',
                         schema.UNITS['depth_mwe'], zero=True)
        f = reader.value(point.get('flux'), (*tokens, 'flux'), 'muon_flux', schema.UNITS['muon_flux'],
                         position=True)
        if d is None or f is None:
            continue
        f *= schema.UNIT_SCALE['muon_flux'][point['flux']['unit']]
        if d <= depth or f <= 0 or f >= flux:
            reader.error('model-waypoints', tokens, 'points go down: each is deeper than the one before, '
                         'with a smaller, positive flux')
        depth, flux = d, f
    return reader


# ---------------------------------------------------------------------------
# The numbers "Ride the beam" computes with (views/ride.js)
# ---------------------------------------------------------------------------

RIDE_FACTS_SLUG = 'ride-facts'
RIDE_FACTS = {'earth_radius': 'length', 'continental_crust': 'length', 'proton_rest_energy': 'energy'}


def _is_ride_facts(record: dict) -> bool:
    return record.get('type') == 'ride_facts'


def _ride_facts(record: dict) -> _Reader:
    """The findings about `ride-facts.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    facts = record.get('facts')
    if record.get('schema') != SCHEMA or record.get('slug') != RIDE_FACTS_SLUG \
            or not isinstance(facts, dict) or set(facts) != set(RIDE_FACTS):
        reader.error('model-type', (), 'the ride file needs `schema`, `slug` "ride-facts" and `facts` '
                     + ', '.join(RIDE_FACTS))
        return reader
    for key, dimension in RIDE_FACTS.items():
        reader.value(facts[key], ('facts', key), dimension, schema.UNITS[dimension])
    return reader


# ---------------------------------------------------------------------------
# "How big and how clean must a double-beta experiment be" (views/double-beta-reach-model.js):
# constants, isotopes, published experiments as counting inputs, published half-lives (A51)
# ---------------------------------------------------------------------------

REACH_SLUG = 'double-beta-reach'
_EXPOSURE = ('exposure', ('kg yr', 't yr'))
_EFFICIENCY = ('fraction', ('%',))
_ENERGY = ('energy', ('keV',))
_HALF_LIFE = ('half_life', ('yr',))
_INDEX = ('background_index', ('counts/(keV kg yr)', 'counts/(keV t yr)'))
_PURE = ('dimensionless', ('',))
REACH_CONSTANTS = {'avogadro': ('avogadro', ('mol^-1',)), 'electron_mass': ('energy', ('MeV',)), 'g_a': _PURE}
REACH_ISOTOPE = {'molar_mass': ('molar_mass', ('g/mol',)), 'phase_space': ('phase_space', ('10^-15 /yr',)),
                 'nme_low': _PURE, 'nme_high': _PURE}
# What each `form` of case is computed from, besides `periods` and `background`.
REACH_FORMS = {
    'periods': {'exposure': _EXPOSURE},
    'crystal': {'exposure': _EXPOSURE, 'crystal_exposure': _EXPOSURE, 'fwhm': _ENERGY},
    'design': {'exposure': _EXPOSURE, 'fwhm': _ENERGY, 'efficiency': _EFFICIENCY},
    'review': {'isotope_mass': ('amount', ('mol',)), 'sigma': _ENERGY, 'live_time': ('time', ('yr',)),
               'sensitive_exposure': ('sensitive_exposure', ('mol yr/yr',)),
               'sensitive_background': ('sensitive_background', ('events/(mol yr)',))},
}


def _is_reach(record: dict) -> bool:
    return record.get('type') == 'reach_facts'


def _rows(node: Any) -> list[dict]:
    return node if isinstance(node, list) and node and all(isinstance(row, dict) for row in node) else []


def _reach(record: dict, measurements: dict) -> _Reader:
    """The findings about `double-beta-reach.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    constants, isotopes, cases, comparisons = (record.get('constants'), _rows(record.get('isotopes')),
                                               _rows(record.get('cases')), _rows(record.get('comparisons')))
    if record.get('schema') != SCHEMA or record.get('slug') != REACH_SLUG or not isinstance(constants, dict) \
            or set(constants) != set(REACH_CONSTANTS) or not isotopes or not cases or not comparisons \
            or record.get('start') not in [c.get('id') for c in cases]:
        reader.error('model-type', (), 'the reach file needs `schema`, `slug` "double-beta-reach", `constants` '
                     f'{", ".join(REACH_CONSTANTS)}, `isotopes`, `cases`, `comparisons`, and a `start` naming a case')
        return reader
    for tokens, text in _strings(record):
        if 'EXAMPLE' in text:
            reader.error('model-example', tokens, 'the word EXAMPLE marks a placeholder')

    def take(node, tokens, spec, *, zero=False):
        return reader.value(node, tokens, *spec, zero=zero)

    for key, spec in REACH_CONSTANTS.items():
        take(constants[key], ('constants', key), spec)
    for group, key, spec in (('window', 'half_width', ('sigma', ('sigma',))), ('method', 'discovery', ('sigma', ('sigma',))),
                             ('method', 'limit_cl', _EFFICIENCY)):
        take((record.get(group) or {}).get(key), (group, key), spec)
    known = set()
    for n, isotope in enumerate(isotopes):
        known.add(isotope.get('id'))
        if not _text(isotope.get('id')) or not _text(isotope.get('label')):
            reader.error('model-type', ('isotopes', n), 'an isotope needs `id` and `label`')
        got = {key: take(isotope.get(key), ('isotopes', n, key), spec) for key, spec in REACH_ISOTOPE.items()}
        if got['nme_low'] and got['nme_high'] and got['nme_low'] > got['nme_high']:
            reader.error('model-dimension', ('isotopes', n), '`nme_low` is above `nme_high`')

    def measured(node, tokens, value):
        slug = node.get('measurement')
        if slug is not None and slug not in measurements:
            reader.error('model-reference', (*tokens, 'measurement'), f'{slug!r} is not a measurement of the Atlas')
        elif slug is not None and value is not None and value not in [p.get('value') for p in measurements[slug].get('points', [])]:
            reader.error('model-reference', (*tokens, 'value'), f'{value!r} is not the value of measurement {slug!r}')

    for n, case in enumerate(cases):
        tokens = ('cases', n)
        form = case.get('form')
        if not _text(case.get('id')) or not _text(case.get('label')) or not _text(case.get('note')) \
                or case.get('isotope') not in known or form not in REACH_FORMS or case.get('kind') not in ('measured', 'design', 'review'):
            reader.error('model-type', tokens, 'a case needs `id`, `label`, `note`, an `isotope` of this file, a `kind` and a `form`')
            continue
        for key, spec in REACH_FORMS[form].items():
            take(case.get(key), (*tokens, key), spec)
        if form == 'periods':
            for i, row in enumerate(_rows(case.get('periods')) or [{}]):
                for key, spec in (('exposure', _EXPOSURE), ('fwhm', _ENERGY), ('efficiency', _EFFICIENCY)):
                    take(row.get(key), (*tokens, 'periods', i, key), spec)
        if form == 'crystal':
            for i, row in enumerate(_rows(case.get('efficiencies')) or [None]):
                take(row, (*tokens, 'efficiencies', i), _EFFICIENCY)
        if form != 'review':
            background = _rows(case.get('background')) or [{}]
            for i, row in enumerate(background):
                take(row.get('index'), (*tokens, 'background', i, 'index'), _INDEX, zero=True)
                if len(background) > 1:
                    take(row.get('exposure'), (*tokens, 'background', i, 'exposure'), _EXPOSURE)
        if case.get('measurement') is not None:
            measured(case, tokens, None)
        published = _rows(case.get('published'))
        if not published:
            reader.error('model-type', tokens, 'a case needs a `published` half-life to be compared with')
        for i, row in enumerate(published):
            if row.get('criterion') not in ('limit', 'discovery') or row.get('by') not in ('counting', 'fit'):
                reader.error('model-type', (*tokens, 'published', i), '`criterion` is "limit" or "discovery"; `by` is "counting" or "fit"')
            take(row.get('value'), (*tokens, 'published', i, 'value'), _HALF_LIFE)
    for n, row in enumerate(comparisons):
        value = take(row.get('value'), ('comparisons', n, 'value'), _HALF_LIFE)
        if row.get('isotope') not in known:
            reader.error('model-type', ('comparisons', n), '`isotope` must be one of this file\'s')
        measured(row, ('comparisons', n), value)
    return reader


# ---------------------------------------------------------------------------
# Watch a discovery grow (views/discovery.js): the toy's inputs and the reported significances
# ---------------------------------------------------------------------------

DISCOVERY_HIGGS_FACTS = {
    **{f'{name}_{channel}': ('count', ('',)) for name in ('signal', 'zz', 'zjets', 'observed')
       for channel in ('4mu', '2e2mu', '4e')},
    **{f'resolution_{channel}': ('energy', ('GeV',)) for channel in ('4mu', '2e2mu', '2mu2e', '4e')},
    'window_centre': ('energy', ('GeV',)), 'window_half': ('energy', ('GeV',)), 'higgs_mass': ('energy', ('GeV',)),
    'lumi_7tev': ('integrated_luminosity', ('fb^-1',)), 'lumi_8tev': ('integrated_luminosity', ('fb^-1',)),
}
_COUNT, _GEV, _NB = ('count', ('',)), ('energy', ('GeV',)), ('integrated_luminosity', ('nb^-1',))
DISCOVERY_Z_FACTS = {'observed': _COUNT, 'background': _COUNT, 'lumi': _NB, 'peak': _GEV, 'spread': _GEV}
DISCOVERY_W_FACTS = {'signal': _COUNT, 'observed': _COUNT, 'background': _COUNT, 'background_forward': _COUNT,
                     'lumi': _NB, 'peak': _GEV}


def _is_discovery(record: dict) -> bool:
    return record.get('type') == 'discovery_facts'


def _discovery_sigma_stage(reader, stage: dict, n: int, required: bool = True) -> None:
    for key in ('sigma', 'expected'):
        if ((key == 'sigma' and required) or key in stage) and not (_number(stage.get(key)) and stage[key] > 0):
            reader.error('model-dimension', ('stages', n, key), 'a significance is a positive number')
    if 'expected' in stage and not _text(stage.get('expected_quote')) and str(stage['expected']) not in stage['quote']:
        reader.error('model-quote', ('stages', n), 'an `expected` significance needs `expected_quote`')
    if 'global_sigma' in stage:
        if not (_number(stage['global_sigma']) and stage['global_sigma'] > 0):
            reader.error('model-dimension', ('stages', n, 'global_sigma'), 'a significance is a positive number')
        elif f"{stage['global_sigma']:g}" not in _text(stage.get('global_quote')):
            reader.error('model-quote', ('stages', n), 'a `global_sigma` needs a `global_quote` that holds it')


def _discovery_count_stage(reader, stage: dict, n: int) -> None:
    """A report of a handful of events: the count, the data, the background and the result as
    printed, each with its quote, and one measured value for every event."""
    events, values = stage.get('events'), stage.get('values')
    if not (isinstance(events, int) and not isinstance(events, bool) and events > 0) \
            or not (_number(stage.get('lumi')) and stage['lumi'] > 0):
        reader.error('model-dimension', ('stages', n), '`events` and `lumi` are positive numbers')
    elif not (isinstance(values, list) and len(values) == events and all(_number(v) and v > 0 for v in values)):
        reader.error('model-dimension', ('stages', n, 'values'), '`values` holds one positive number for each event')
    if 'sigma' in stage:
        reader.error('model-type', ('stages', n, 'sigma'), 'these papers print no significance')
    for key in ('lumi_quote', 'background', 'background_quote', 'result', 'result_quote',
                'values_label', 'values_quote', 'values_locator'):
        if not _text(stage.get(key)):
            reader.error('model-quote', ('stages', n, key), f'a count report needs `{key}`')
    if 'caveat' in stage and not (_text(stage['caveat']) and _text(stage.get('caveat_quote'))):
        reader.error('model-quote', ('stages', n, 'caveat'), 'a `caveat` needs `caveat_quote`')


# The top quark (discovery-top.json): printed checkpoints, not a toy drawn from one window. A stage
# holds only what its paper prints, so only `lumi` is required of every one.
DISCOVERY_TOP_SLUG = 'discovery-top'
DISCOVERY_TOP_FACTS = {
    **{f'cdf_{name}_{kind}': ('count', ('',)) for name in ('svx', 'slt', 'dilepton') for kind in ('observed', 'background')},
    'd0_observed': ('count', ('',)), 'd0_background': ('count', ('',)), 'top_mass': ('energy', ('GeV',)),
    'cdf_lumi': ('integrated_luminosity', ('pb^-1',)), 'd0_lumi': ('integrated_luminosity', ('pb^-1',)),
}


_COUNT_WORDS = ('zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve')


def _prints(number, text: str) -> bool:
    """Whether `text` prints this whole number: 6.8 is not in "16.8" nor in "6.81"; 8 is in "8.0" and "eight"."""
    whole, _, part = f'{number:.10f}'.rstrip('0').partition('.')
    tail = rf'\.{part}0*' if part else r'(?:\.0+)?'
    if re.search(rf'(?<![\d.]){whole}{tail}(?!\.?\d)', text):
        return True
    return number in range(1, len(_COUNT_WORDS)) and bool(re.search(rf'\b{_COUNT_WORDS[int(number)]}\b', text.lower()))


def _prints_probability(number, text: str) -> bool:
    """A probability as printed: a percentage, or a power of ten ("2 × 10−6")."""
    if any(abs(float(p) / 100 - number) < 1e-9 * number for p in re.findall(r'(\d+(?:\.\d+)?)%', text)):
        return True
    return any(abs(float(f'{a}e-{b}') - number) < 1e-9 * number
               for a, b in re.findall(r'(\d+(?:\.\d+)?) × 10−(\d+)', text))


def _discovery_top_stage(reader, stage: dict, n: int) -> None:
    def bad(rule: str, key: str, message: str) -> None:
        reader.error(rule, ('stages', n, key), message)

    def positive(value) -> bool:
        return _number(value) and value > 0

    def quoted(number, key: str) -> None:
        if not _prints(number, _text(stage.get(key))):
            bad('model-quote', key, f'`{key}` must hold {number:g}')

    if not re.fullmatch(r'\d{4}-\d{2}', _text(stage.get('date'))):
        bad('model-type', 'date', '`date` is a month, YYYY-MM')
    if not positive(stage.get('lumi')) or stage.get('lumi_unit') not in schema.UNITS['integrated_luminosity']:
        bad('model-dimension', 'lumi', 'a checkpoint needs a positive `lumi` and its `lumi_unit`')
    else:
        quoted(stage['lumi'], 'lumi_quote')
        if stage['lumi_unit'].replace('^-', '−') not in _text(stage.get('lumi_quote')):
            bad('model-quote', 'lumi_quote', '`lumi_quote` must hold the unit')
    for key in ('result', 'result_quote'):
        if not _text(stage.get(key)):
            bad('model-quote', key, f'a checkpoint needs `{key}`')
    if 'sigma' in stage:
        if not positive(stage['sigma']):
            bad('model-dimension', 'sigma', 'a significance is a positive number')
        else:
            quoted(stage['sigma'], 'sigma_quote')
    if 'probability' in stage and not (positive(stage['probability']) and stage['probability'] < 1
                                       and _prints_probability(stage['probability'], _text(stage.get('probability_quote')))):
        bad('model-dimension', 'probability', 'a probability is between 0 and 1 and `probability_quote` holds it')
    if 'events' in stage:
        if not positive(stage['events']):
            bad('model-dimension', 'events', '`events` is a positive number')
        else:
            quoted(stage['events'], 'events_quote')
    for row in stage.get('counts') or []:
        if not (positive(row.get('observed')) and positive(row.get('background')) and _text(row.get('label'))):
            bad('model-dimension', 'counts', 'a count has `label`, `observed` and `background`')
        else:
            for key in ('observed', 'background', 'background_error', 'background_plus', 'background_minus'):
                if row.get(key) is not None:
                    quoted(row[key], 'counts_quote')
    for key in ('mass_gev', 'cross_section_pb'):
        if key not in stage:
            continue
        got = stage[key]
        if not (isinstance(got, dict) and all(positive(got.get(k)) for k in ('value', 'plus', 'minus'))):
            bad('model-dimension', key, f'`{key}` needs a positive `value`, `plus` and `minus`')
        elif not all(_prints(got[k], _text(got.get('quote'))) for k in ('value', 'plus', 'minus', 'syst_plus', 'syst_minus') if k in got):
            bad('model-quote', key, f'the `quote` of `{key}` must hold its numbers')


# Neutrino oscillation: the up-going and down-going atmospheric neutrinos Super-Kamiokande counted.
OSCILLATION_SLUG = 'discovery-oscillation'
OSCILLATION_FACTS = {
    **{f'{way}_{kind}{sim}': ('count', ('',)) for way in ('up', 'down') for kind in ('mu', 'e') for sim in ('', '_mc')},
    'asymmetry_mu': ('fraction', ('',)), 'asymmetry_mu_stat': ('fraction', ('',)),
    'exposure': ('exposure', ('kt yr',)), 'livedays': ('time', ('d',)),
    'cos_up_max': ('fraction', ('',)), 'cos_down_min': ('fraction', ('',)),
    'path_down': ('length', ('km',)), 'path_up': ('length', ('km',)),
}
SIGNED_FACTS = ('asymmetry_mu', 'cos_up_max')                      # may be below zero

OSCILLATION_STRANDS = ('atmospheric', 'solar', 'laboratory')
OSCILLATION_UNITS = ('', '10^6 cm^-2 s^-1')


def _prints_as(number: float, text: str) -> bool:
    """Whether `text` prints this number whole: 0.05 as "0.05" or ".05", 5326 as "5,326"; not inside another."""
    whole, _, part = f'{abs(number):.10f}'.rstrip('0').partition('.')
    whole = '0?' if whole == '0' and part else whole
    return bool(re.search(rf'(?<![\d.]){whole}' + (rf'\.{part}0*' if part else r'(?:\.0+)?') + r'(?!\.?\d)',
                          re.sub(r'(?<=\d),(?=\d{3})', '', text)))


def _oscillation_stages(reader: _Reader, stages: list) -> None:
    """The checkpoints of `discovery-oscillation.json`: in time order, each with a `strand`, what it
    `measured` (value and errors as printed) or a `sigma`, and `exposure` or `livedays` where printed."""
    date, exposure = '', 0
    for n, stage in enumerate(stages):
        if not isinstance(stage, dict):
            continue
        def bad(rule: str, key: str, message: str, n: int = n) -> None:
            reader.error(rule, ('stages', n, key), message)
        if not re.fullmatch(r'\d{4}-(0[1-9]|1[0-2])', _text(stage.get('date'))) or stage['date'] < date:
            bad('model-type', 'date', 'checkpoints have a month, YYYY-MM, and are in time order')
        else:
            date = stage['date']
        if stage.get('strand') not in OSCILLATION_STRANDS:
            bad('model-type', 'strand', '`strand` is one of ' + ', '.join(OSCILLATION_STRANDS))
        if 'sigma' not in stage and not stage.get('measured'):
            bad('model-type', 'measured', 'a checkpoint needs `measured` or `sigma`')
        if 'sigma' in stage and _number(stage['sigma']) and not _prints_as(stage['sigma'], _text(stage.get('quote'))):
            bad('model-quote', 'quote', 'the quote must hold the significance')
        for key in ('exposure', 'livedays'):
            got = stage.get(key)
            if key in stage and not (isinstance(got, dict) and _number(got.get('value')) and got['value'] > 0
                                     and (key == 'livedays' or got.get('unit') == 'kt yr') and _text(got.get('locator'))
                                     and _prints_as(got['value'], _text(got.get('quote')))):
                bad('model-quote', key, f'`{key}` is a positive number with a `locator` and a `quote` that holds it (exposure in kt yr)')
            elif key == 'exposure' and key in stage:
                if got['value'] <= exposure:
                    bad('model-type', key, 'the exposure grows from one checkpoint to the next')
                exposure = got['value']
        rows = stage.get('measured', [])
        for row in rows if isinstance(rows, list) else [None]:
            errors = ('plus', 'minus', 'syst_plus', 'syst_minus', 'theory')
            if not (isinstance(row, dict) and _text(row.get('name')) and _text(row.get('label')) and _number(row.get('value'))
                    and row.get('unit') in OSCILLATION_UNITS and {'plus', 'minus'} <= set(row)
                    and all(_number(row[k]) and row[k] > 0 for k in errors if k in row)):
                bad('model-dimension', 'measured', 'a measurement has `name`, `label`, `value`, `unit` and positive errors')
            elif not all(_prints_as(row[k], _text(row.get('quote'))) for k in ('value', *errors) if k in row) \
                    or (row['value'] < 0 and not re.search(r'[−-]\s?\d', _text(row['quote']))):
                bad('model-quote', 'measured', f"the quote of `{row['name']}` must hold its numbers")


def _oscillation_stage(reader, stage: dict, n: int) -> None:
    """One checkpoint on its own; `_oscillation_stages` reads them as a series."""
    _discovery_sigma_stage(reader, stage, n, required=False)
    if 'more_than' in stage and (stage['more_than'] is not True or 'more than' not in _text(stage.get('quote'))):
        reader.error('model-quote', ('stages', n), '`more_than` is true, for a quote that says "more than"')


#: Slug -> (the facts, the check of one stage). The 1983 papers print no significance, so the stages
#: of "discovery-z" and "discovery-w" hold what they do print.
DISCOVERIES = {
    'discovery-higgs': (DISCOVERY_HIGGS_FACTS, _discovery_sigma_stage),
    'discovery-z': (DISCOVERY_Z_FACTS, _discovery_count_stage),
    'discovery-w': (DISCOVERY_W_FACTS, _discovery_count_stage),
    DISCOVERY_TOP_SLUG: (DISCOVERY_TOP_FACTS, _discovery_top_stage),
    OSCILLATION_SLUG: (OSCILLATION_FACTS, _oscillation_stage),
}


def _discovery(record: dict) -> _Reader:
    """The findings about a `discovery_facts` file, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    facts, stages, slug = record.get('facts'), record.get('stages'), record.get('slug')
    needed, check_stage = DISCOVERIES.get(slug, (None, None)) if isinstance(slug, str) else (None, None)
    if record.get('schema') != SCHEMA or needed is None \
            or not isinstance(facts, dict) or set(facts) != set(needed) or not isinstance(stages, list) or not stages:
        reader.error('model-type', (), 'a discovery file needs `schema`, a `slug` of ' + ', '.join(DISCOVERIES)
                     + ', `stages` and `facts`' + (' ' + ', '.join(needed) if needed else ''))
        return reader
    for key, (dimension, units) in needed.items():
        reader.value(facts[key], ('facts', key), dimension, units, position=key in SIGNED_FACTS)
    for n, stage in enumerate(stages):
        if not reader.cited(stage, ('stages', n)):
            continue
        check_stage(reader, stage, n)
        if not all(_text(stage.get(key)) for key in ('id', 'experiment', 'what', 'when')):
            reader.error('model-type', ('stages', n), 'a stage needs `id`, `experiment`, `what` and `when`')
    if slug == OSCILLATION_SLUG:
        _oscillation_stages(reader, stages)
    return reader


# ---------------------------------------------------------------------------
# Bend a track (views/bend.js, A43): three trackers' fields, radii and hit resolutions
# ---------------------------------------------------------------------------

BEND_SLUG = 'bend'
_BEND_FORMULAS = ('curvature', 'sagitta', 'resolution', 'scattering', 'low_momentum')
_BEND_PUBLISHED = {'range': ('low', 'high'), 'value': ('value',), 'design': ('a', 'b')}


def _is_bend(record: dict) -> bool:
    return record.get('type') == 'bend_facts'


def _bend_quantity(reader: _Reader, holder, key, tokens: tuple, dimension: str, units, models: dict) -> None:
    """One sourced value of `bend.json`, in `holder[key]`.  `{"from_model": slug, "field": id}`
    or `{"from_model": slug, "layer": id, "dim": key}` is replaced by the sourced value that
    model's record holds, so that no field or radius is typed twice."""
    node = holder[key]
    if isinstance(node, dict) and 'from_model' in node:
        model = models.get(node['from_model']) or {}
        if 'field' in node:
            found = next((f.get('value') for f in model.get('field') or [] if f.get('id') == node['field']), None)
        else:
            layer = next((x for x in model.get('layers') or [] if x.get('id') == node.get('layer')), {})
            found = (layer.get('dims') or {}).get(node.get('dim'))
        if not (isinstance(found, dict) and 'value' in found):
            reader.error('model-from-spec', tokens, f'the model {node["from_model"]!r} holds no value for {node!r}')
            return
        holder[key] = {**found, 'from_model': node['from_model']}
        if found.get('dimension') != dimension or found.get('unit') not in units:
            reader.error('model-dimension', tokens, f'the model value must be a {dimension} in {", ".join(units)}')
        return
    reader.value(node, tokens, dimension, units)


def _bend(record: dict, models: dict) -> tuple[_Reader, dict]:
    """The findings about `bend.json`, and the file with every model reference filled in."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    formulas, detectors = record.get('formulas'), record.get('detectors')
    if record.get('schema') != SCHEMA or record.get('slug') != BEND_SLUG or not isinstance(formulas, dict) \
            or set(formulas) != set(_BEND_FORMULAS) or not isinstance(detectors, list) or not detectors:
        reader.error('model-type', (), 'the bend file needs `schema`, `slug` "bend", `detectors` and `formulas` '
                     + ', '.join(_BEND_FORMULAS))
        return reader, record
    built = json.loads(json.dumps(record))
    reader.value(built['formulas']['curvature'], ('formulas', 'curvature'), 'count', ('',))
    for key in _BEND_FORMULAS[1:4]:
        reader.cited(built['formulas'][key], ('formulas', key))
    # below this momentum the page says that scattering, which it leaves out, has taken over
    reader.value(built['formulas']['low_momentum'], ('formulas', 'low_momentum'), 'energy', ('GeV',))
    for n, row in enumerate(built.get('reasons') or []):
        reader.cited(row, ('reasons', n))
    for d, det in enumerate(built['detectors']):
        at = ('detectors', d)
        if not all(_text(det.get(k)) for k in ('id', 'name')) or not det.get('groups') or 'field' not in det:
            reader.error('model-type', at, 'a detector needs `id`, `name`, `field` and `groups`')
            continue
        _bend_quantity(reader, det, 'field', (*at, 'field'), 'magnetic_field', ('T',), models)
        for g, group in enumerate(det['groups']):
            here = (*at, 'groups', g)
            places = 'radii' if 'radii' in group else 'span'
            rows = group.get(places) or []
            for i in range(len(rows)):
                _bend_quantity(reader, rows, i, (*here, places, i), 'length', ('mm', 'cm', 'm'), models)
            ramp = group.get('ramp')
            if ramp:
                count = ramp.get('n')
                for key in ('inner', 'outer'):
                    _bend_quantity(reader, ramp, key, (*here, 'ramp', key), 'length', ('mm',), models)
            else:
                runs = group.get('sigma') or []
                count = sum(run.get('n', 0) for run in runs)
                for i, run in enumerate(runs):
                    _bend_quantity(reader, run, 'value', (*here, 'sigma', i), 'length', ('mm',), models)
            said = group.get('count_source')
            if said:
                reader.value(said, (*here, 'count_source'), 'count', ('',))
            if not count or (places == 'radii' and count != len(rows)) or (places == 'span' and len(rows) != 2) \
                    or (said and said.get('value') != count):
                reader.error('model-count', here, 'a group needs as many resolutions as radii, or a span of two '
                                                  'radii, and its count must be the sourced one')
        for i, row in enumerate(det.get('published') or []):
            here = (*at, 'published', i)
            keys = _BEND_PUBLISHED.get(row.get('kind'))
            if keys is None:
                reader.error('model-type', here, 'a published figure is a `range`, a `value` or a `design`')
                continue
            if row['kind'] != 'design':
                _bend_quantity(reader, row, 'momentum', (*here, 'momentum'), 'energy', ('GeV',), models)
                if 'momentum_from' in row:                           # the figure holds from here up to `momentum`
                    _bend_quantity(reader, row, 'momentum_from', (*here, 'momentum_from'), 'energy', ('GeV',), models)
            for key in keys:
                _bend_quantity(reader, row, key, (*here, key), 'fraction', ('%',), models)
    return reader, built


# ---------------------------------------------------------------------------
# The decay checker (views/decay-check.js): particle masses, lifetimes and published decays
# ---------------------------------------------------------------------------

DECAY_SLUG = 'decay-check'
_DECAY_QUANTITIES = {
    'mass': ('mass_energy', ('MeV/c^2', 'GeV/c^2')),
    'lifetime': ('time', ('s',)),
    'width': ('energy', ('keV', 'MeV', 'GeV')),
}


def _is_decay(record: dict) -> bool:
    return record.get('type') == 'decay_facts'


def _decay_printed(reader: _Reader, node: Any, tokens: tuple) -> None:
    """A node with `printed` holds the number as the source prints it: it is in the quote,
    and `value` is that number times 10^`exp10`."""
    if not isinstance(node, dict) or 'printed' not in node:
        return
    printed = _text(node.get('printed'))
    if printed not in _text(node.get('quote')):
        reader.error('model-quote', tokens, f'the quote does not hold the printed number {printed!r}')
    elif float(f'{printed}e{node.get("exp10", 0)}') != node.get('value'):
        reader.error('model-quote', tokens, f'`value` {node.get("value")!r} is not the printed {printed!r}')


def _decay(record: dict) -> _Reader:
    """The findings about `decay-check.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    tables = {'constants': dict, 'families': dict, 'particles': list, 'decays': list, 'searches': list,
              'rules': dict, 'published': dict, 'landmarks': list}
    if record.get('schema') != SCHEMA or record.get('slug') != DECAY_SLUG \
            or not all(isinstance(record.get(k), kind) and record[k] for k, kind in tables.items()) \
            or set(record['constants']) != {'c', 'hbar_c'} or set(record['rules']) != {'charge', 'baryon', 'lepton'}:
        reader.error('model-type', (), 'the decay file needs `schema`, `slug` "decay-check" and '
                     + ', '.join(tables))
        return reader
    reader.value(record['constants']['c'], ('constants', 'c'), 'speed', ('m/s',))
    reader.value(record['constants']['hbar_c'], ('constants', 'hbar_c'), 'hbar_c', ('MeV fm',))
    for key, node in record['families'].items():
        reader.cited(node, ('families', key))
    for key, node in record['rules'].items():
        reader.cited(node, ('rules', key))
    ids: set[str] = set()
    for n, row in enumerate(record['particles']):
        tokens = ('particles', n)
        if not isinstance(row, dict) or not all(_text(row.get(k)) for k in ('id', 'name', 'symbol')) \
                or row.get('family') not in record['families'] \
                or not all(isinstance(row.get(k), int) for k in ('charge', 'baryon', 'le', 'lmu', 'ltau')):
            reader.error('model-type', tokens, 'a particle needs `id`, `name`, `symbol`, a known `family` and '
                         'whole numbers `charge`, `baryon`, `le`, `lmu`, `ltau`')
            continue
        for new in (row['id'], (row.get('anti') or {}).get('id')):
            if new in ids:
                reader.error('model-type', tokens, f'the id {new!r} is used twice')
            elif new:
                ids.add(new)
        if 'lifetime' in row and 'width' in row:
            reader.error('model-type', tokens, 'a particle has a `lifetime` or a `width`, not both')
        for key, (dimension, units) in _DECAY_QUANTITIES.items():
            if key in row:
                reader.value(row[key], (*tokens, key), dimension, units)
                _decay_printed(reader, row[key], (*tokens, key))
    for table, key, dimension, units in (('decays', 'momentum', 'momentum', ('MeV/c',)),
                                         ('searches', 'limit', 'fraction', ('',))):
        for n, row in enumerate(record[table]):
            tokens = (table, n)
            named = [row.get('parent'), *(row.get('daughters') or [None])] if isinstance(row, dict) else [None]
            if not all(name in ids for name in named):
                reader.error('model-type', tokens, 'a decay needs a known `parent` and known `daughters`')
                continue
            reader.value(row.get(key), (*tokens, key), dimension, units)
            _decay_printed(reader, row[key], (*tokens, key))
    published = record['published']
    reader.value(published.get('momentum'), ('published', 'momentum'), 'momentum', ('MeV/c',))
    reader.value(published.get('flight'), ('published', 'flight'), 'length', ('cm',))
    if published.get('parent') not in ids or not all(d in ids for d in published.get('daughters') or [None]):
        reader.error('model-type', ('published',), 'the published case needs known particles')
    for n, row in enumerate(record['landmarks']):
        reader.value(row.get('radius'), ('landmarks', n, 'radius'), 'length', ('cm', 'm'))
    return reader


# ---------------------------------------------------------------------------
# The supernova of 1987 (views/supernova-1987a.js): the events, neutrino by neutrino
# ---------------------------------------------------------------------------

SUPERNOVA_SLUG = 'supernova-1987a'
# fact -> (dimension, units, whether zero or a negative number is allowed)
SUPERNOVA_FACTS = {
    'dt_coefficient': ('time', ('s',), False), 'reference_distance': ('length', ('kpc',), False),
    'neutron_proton': ('energy', ('MeV',), False), 'mass_limit': ('mass_energy', ('eV/c^2',), False),
    'mass_limit_simple': ('mass_energy', ('eV/c^2',), False),
    'katrin_limit': ('mass_energy', ('eV/c^2',), False), 'kamioka_start': ('time', ('s',), False),
    'kamioka_clock': ('time', ('min',), False), 'first_light': ('count', ('',), False),
    'esa_distance': ('length', ('ly',), False), 'source_ra': ('angle', ('deg',), False),
    'source_dec': ('angle', ('deg',), True), 'gmst_start': ('count', ('',), False),
    'gmst_per_day': ('count', ('',), False), 'gmst_per_hour': ('count', ('',), False),
    'earth_radius': ('length', ('km',), False),
}


def _is_supernova(record: dict) -> bool:
    return record.get('type') == 'supernova_burst'


def _supernova(record: dict, lookup) -> _Reader:
    """The findings about `supernova-1987a.json`: every event row must be at its own place in the
    quoted columns of times and energies."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    facts, detectors = record.get('facts'), record.get('detectors')
    if record.get('schema') != SCHEMA or record.get('slug') != SUPERNOVA_SLUG \
            or not isinstance(facts, dict) or set(facts) != set(SUPERNOVA_FACTS) \
            or not isinstance(detectors, list) or not detectors or not all(isinstance(d, dict) for d in detectors):
        reader.error('model-type', (), 'the supernova file needs `schema`, `slug` "supernova-1987a", `detectors` and '
                     '`facts` ' + ', '.join(SUPERNOVA_FACTS))
        return reader
    for key, (dimension, units, signed) in SUPERNOVA_FACTS.items():
        reader.value(facts[key], ('facts', key), dimension, units, position=signed)
    for n, detector in enumerate(detectors):
        tokens = ('detectors', n)
        if not all(_text(detector.get(key)) for key in ('id', 'name', 'short', 'site_id')):
            reader.error('model-type', tokens, 'a detector needs `id`, `name`, `short` and `site_id`')
            continue
        site = lookup(detector['site_id']) if lookup else None
        if not isinstance((site or {}).get('coordinates'), dict):
            reader.error('model-type', (*tokens, 'site_id'), f'no site with coordinates called {detector["site_id"]!r}')
        for key in ('background_note', 'clock_note'):
            if key in detector:
                reader.cited(detector[key], (*tokens, key))
        columns = {}
        for key in ('times', 'energies'):
            node = detector.get(key)
            columns[key] = _text(node.get('quote')).split() if reader.cited(node, (*tokens, key)) else []
        events = detector.get('events')
        if not isinstance(events, list) or not events or len(events) != len(columns['times']) \
                or len(events) != len(columns['energies']):
            reader.error('model-quote', (*tokens, 'events'), 'one event for each entry of the quoted columns')
            continue
        last = -1
        for i, event in enumerate(events):
            where = (*tokens, 'events', i)
            t, e, de = (event.get(k) if isinstance(event, dict) else None for k in ('t_ms', 'e_mev', 'de_mev'))
            if not (_number(t) and _number(e) and _number(de) and e > 0 and de > 0 and t > last
                    and event.get('n') == i + 1 and isinstance(event.get('background'), bool)):
                reader.error('model-dimension', where, 'an event is `n`, rising `t_ms`, `e_mev`, `de_mev`, `background`')
                continue
            last = t
            try:
                quoted_e, quoted_de = (float(x) for x in columns['energies'][i].split('\u00b1'))
                quoted_t = float(columns['times'][i])
            except ValueError:
                reader.error('model-quote', where, 'the quoted column does not read as numbers')
                continue
            if (t, e, de) != (quoted_t, quoted_e, quoted_de):
                reader.error('model-quote', where, f'event {i + 1} is not the quoted column\'s entry')
    return reader


# ---------------------------------------------------------------------------
# One second at the LHC (views/one-second.js, amendment A49): the machine's and the triggers' numbers
# ---------------------------------------------------------------------------

ONE_SECOND_SLUG = 'one-second'
ONE_SECOND_FACTS = {
    'circumference': ('length', ('m',)), 'beam_energy': ('energy', ('TeV',)),
    'speed_of_light': ('speed', ('m/s',)), 'proton_rest_energy': ('energy', ('MeV',)),
    'turns_per_second': ('frequency', ('Hz',)), 'bunches': ('count', ('',)), 'protons_per_bunch': ('count', ('',)),
    'bunch_spacing': ('time', ('ns',)), 'collisions_per_second': ('rate', ('MHz',)), 'pileup': ('count', ('',)),
    'pileup_highest': ('count', ('',)), 'atlas_crossing_rate': ('rate', ('MHz',)), 'atlas_l1': ('rate', ('kHz',)), 'atlas_hlt': ('rate', ('kHz',)),
    'cms_l1': ('rate', ('kHz',)), 'cms_hlt': ('rate', ('kHz',)), 'cms_scouting': ('rate', ('kHz',)),
    # Luminosity and energy: the cross-sections at each energy the page offers, and what turns a
    # one-flavour W or Z cross-section into a total.
    'luminosity_run3': ('luminosity', ('cm^-2 s^-1',)), 'pileup_upper': ('count', ('',)),
    'br_w_lnu': ('fraction', ('%',)), 'br_z_ll': ('fraction', ('%',)),
    'higgs_one_per_second': ('rate', ('Hz',)), 'higgs_run2': ('count', ('',)),
    'run2_luminosity': ('integrated_luminosity', ('fb^-1',)),
    **{f'{kind}_{energy}': ('cross_section', (('mb',) if kind == 'inel' else ('nb', 'pb')))
       for energy in ('7', '8', '13', '13p6') for kind in ('inel', 'w_lnu', 'z_ll', 'top', 'higgs')},
}


def _is_one_second(record: dict) -> bool:
    return record.get('type') == 'one_second_facts'


def _one_second(record: dict) -> _Reader:
    """The findings about `one-second.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    facts = record.get('facts')
    if record.get('schema') != SCHEMA or record.get('slug') != ONE_SECOND_SLUG \
            or not isinstance(facts, dict) or set(facts) != set(ONE_SECOND_FACTS):
        reader.error('model-type', (), 'the one-second file needs `schema`, `slug` "one-second" and `facts` '
                     + ', '.join(ONE_SECOND_FACTS))
        return reader
    for key, (dimension, units) in ONE_SECOND_FACTS.items():
        reader.value(facts[key], ('facts', key), dimension, units)
    return reader


# ---------------------------------------------------------------------------
# What the plus-or-minus is made of (views/error-budget.js, A45)
# ---------------------------------------------------------------------------

BUDGET_SLUG = 'error-budget'
BUDGET_TOLERANCE = 0.05          # of the total: a paper's parts and total are each rounded
BUDGET_GROUPS = ('stat', 'syst', 'external', 'term')      # of one line of a paper's table


def _printed_values(quote: str) -> list[float]:
    """The uncertainties a quote of one line can hold: its last number (a table row ends in the
    uncertainty) and every bracketed one, `718.8(2)` meaning 0.2 and `115.5(9.9)` meaning 9.9."""
    text = _text(quote)
    found = [float(n) for n in re.findall(r'\d+(?:\.\d+)?', text)[-1:]]
    for decimals, inside in re.findall(r'\d(?:\.(\d+))?\((\d+(?:\.\d+)?)\)', text):
        found.append(float(inside) if '.' in inside else float(inside) / 10 ** len(decimals))
    return found


def _says(quote: str, value: float) -> bool:
    return any(math.isclose(value, v, rel_tol=1e-9, abs_tol=1e-12) for v in _printed_values(quote))


def _is_budget(record: dict) -> bool:
    return record.get('type') == 'error_budget'


def _budget(record: dict, atlas) -> _Reader:
    """A45: `error-budget.json`.  It points at measured values of the plots: the sets the page
    offers, the statistical and systematic parts a paper prints for a value whose record holds
    only the total, the largest systematic source a paper names, and what a paper that prints
    no parts says of its total in words."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    sets, splits, named, remarks = (record.get(k) for k in ('sets', 'splits', 'named', 'remarks'))
    if record.get('schema') != SCHEMA or record.get('slug') != BUDGET_SLUG or not isinstance(sets, dict) \
            or not sets or not all(isinstance(rows, list) for rows in (splits, named, remarks)):
        reader.error('model-type', (), 'the error budget file needs `schema`, `slug` "error-budget", `sets`, '
                     '`splits`, `named` and `remarks`')
        return reader
    points = {f'{name}#{p.get("key")}': (row, p) for name, row in atlas.measurements.items()
              for p in row.get('points') or []}

    def measured(at, tokens):
        row, point = points.get(at, (None, None))
        if point is None or point.get('kind') != 'value' or point.get('why_not') or row.get('role') != 'data':
            reader.error('model-reference', tokens, f'{at!r} is not a drawn, measured value of a plot')
            return None, None
        return row, point

    for slug, one in sets.items():
        plot = atlas.plots.get(one.get('plot')) or {}
        panels = {p.get('id') for p in plot.get('panels') or []}
        if not one.get('panels') or set(one['panels']) - panels or not _text(one.get('title')):
            reader.error('model-reference', ('sets', slug), 'a set needs a `title`, a `plot` and its `panels`')
        row, point = measured(one.get('default'), ('sets', slug, 'default'))
        if point is not None and (row.get('plot') != one.get('plot') or point.get('panel') not in one.get('panels', [])):
            reader.error('model-reference', ('sets', slug, 'default'), 'the default is a value of this set')
    seen = set()
    for index, split in enumerate(splits):
        tokens = ('splits', index)
        if not reader.cited(split, tokens):
            continue
        at = split.get('point')
        _, point = measured(at, tokens)
        parts = split.get('parts') or []
        if at in seen or [p.get('type') for p in parts] not in (['stat', 'syst'], ['stat', 'syst', 'other']):
            reader.error('model-type', tokens, 'one split for a value, with a `stat` and a `syst` part '
                         '(and, after them, an `other` one the paper keeps apart)')
            continue
        seen.add(at)
        if point is None:
            continue
        own = {u.get('type'): u for u in point.get('uncertainties') or []}
        if set(own) - {'total'}:
            reader.error('model-budget', tokens, 'the record holds its own parts: a part is never counted twice')
        for n, part in enumerate(parts):
            factor = part.get('factor', split.get('factor', 1))
            printed = part.get('from')                  # several printed numbers, or a long factor
            for side in ('minus', 'plus'):
                value = part.get(side)
                ok = _number(value) and value > 0 and _number(factor) and factor > 0
                if ok and printed is None:
                    ok = plots._in_quote(round(value / factor, 9), split['quote'])
                elif ok:
                    ok = bool(printed) and all(_number(v) and plots._in_quote(v, split['quote']) for v in printed) \
                        and abs(math.hypot(*printed) * factor - value) <= 1e-4 * value
                if not ok:
                    reader.error('model-quote', (*tokens, 'parts', n, side), 'a part is a number of the quote '
                                 '(times `factor`), or the numbers `from` it added in quadrature (times `factor`)')
        if 'total' in own and not reader.failed:
            for side in ('minus', 'plus'):
                whole = math.hypot(*(p[side] for p in parts))
                if abs(whole - own['total'][side]) > BUDGET_TOLERANCE * own['total'][side]:
                    reader.error('model-budget', tokens, f'the parts make {whole:g} in quadrature, the record\u2019s '
                                 f'total is {own["total"][side]:g}')
    for field, rows in (('named', named), ('remarks', remarks)):
        for index, row in enumerate(rows):
            tokens = (field, index)
            if not reader.cited(row, tokens):
                continue
            _, point = measured(row.get('point'), tokens)
            if not _text(row.get('name')):
                reader.error('model-type', tokens, 'needs a `name`: what the quote says, in a few words')
            if field == 'remarks' and point is not None and (row['point'] in seen or any(
                    u.get('type') != 'total' for u in point.get('uncertainties') or [])):
                reader.error('model-budget', tokens, 'a remark is for a value with no parts printed; this one has them')
    _budget_tables(record, atlas, reader, sets)
    return reader


def _budget_tables(record: dict, atlas, reader: _Reader, sets: dict) -> None:
    """A paper's own line-by-line uncertainty table (`budgets`).  Each line's number is the one
    its quoted row prints, and the lines added in quadrature make the printed total."""
    rows = record.get('budgets', [])
    if not isinstance(rows, list):
        reader.error('model-type', ('budgets',), '`budgets` is a list')
        return
    seen = set()
    for index, budget in enumerate(rows):
        tokens = ('budgets', index)
        if not reader.cited(budget, tokens):
            continue
        if budget.get('set') not in sets or budget.get('record') not in atlas.measurements:
            reader.error('model-reference', tokens, 'a budget names its `set` and the measurement `record` of its paper')
        ident = budget.get('id')
        if not _text(ident) or ident in seen or not _text(budget.get('title')) or budget.get('unit') not in ('ppb', '10^-11'):
            reader.error('model-type', tokens, 'a budget needs its own `id`, a `title` and a `unit` (ppb or 10^-11)')
        seen.add(ident)
        point = budget.get('point')
        if point is not None and not any(point == f'{budget.get("record")}#{p.get("key")}'
                                         for p in (atlas.measurements.get(budget.get('record')) or {}).get('points') or []):
            reader.error('model-reference', (*tokens, 'point'), 'the `point` is a value of the budget\u2019s record')
        total, lines = budget.get('total'), budget.get('lines') or []
        if not (_number(total) and total > 0 and _says(budget['quote'], total)):
            reader.error('model-quote', (*tokens, 'total'), 'the total is the number its quote prints')
            continue
        values = []
        for n, line in enumerate(lines):
            at = (*tokens, 'lines', n)
            if not reader.cited(line, at):
                continue
            if not _text(line.get('name')) or line.get('group') not in BUDGET_GROUPS:
                reader.error('model-type', at, f'a line needs a `name` and a `group` of {list(BUDGET_GROUPS)}')
            value = line.get('value')
            if not (_number(value) and value >= 0 and _says(line['quote'], value)):
                reader.error('model-quote', at, 'a line\u2019s value is the uncertainty its quoted row prints')
                continue
            size = line.get('size')
            if size is not None and not (_number(size) and f'{size:.12g}' in line['quote'].replace(' ', '')):
                reader.error('model-quote', (*at, 'size'), 'the size of a term is printed in its quote')
            values.append(value)
        if len(values) == len(lines) and abs(math.hypot(*values) - total) > BUDGET_TOLERANCE * total:
            reader.error('model-budget', tokens, f'the lines make {math.hypot(*values):g} in quadrature, the printed '
                         f'total is {total:g}')


# ---------------------------------------------------------------------------
# Find a particle (views/find-particle.js): published masses and the CERN Open Data events file
# ---------------------------------------------------------------------------

FIND_SLUG = 'find-particle'
FIND_PARTICLES = ('omega', 'phi', 'jpsi', 'psi2s', 'upsilon1s', 'upsilon2s', 'upsilon3s', 'z')
FIND_FACTS = ('muon_mass', *(f'{kind}_{name}' for name in FIND_PARTICLES for kind in ('mass', 'width')))
FIND_RECORD = ('purpose', 'selection', 'licence', 'file')


def _is_find(record: dict) -> bool:
    return record.get('type') == 'dimuon_facts'


def _find(record: dict) -> _Reader:
    """The findings about `find-particle.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    facts, said, events = record.get('facts'), record.get('record'), record.get('events')
    if record.get('schema') != SCHEMA or record.get('slug') != FIND_SLUG or not isinstance(events, dict) \
            or not isinstance(facts, dict) or set(facts) != set(FIND_FACTS) \
            or not isinstance(said, dict) or set(said) != set(FIND_RECORD):
        reader.error('model-type', (), 'the dimuon file needs `schema`, `slug` "find-particle", `events`, `record` '
                     + ', '.join(FIND_RECORD) + ' and `facts` ' + ', '.join(FIND_FACTS))
        return reader
    for key in FIND_FACTS:
        reader.value(facts[key], ('facts', key), 'energy', ('keV', 'MeV', 'GeV'))
    for key in FIND_RECORD:
        reader.cited(said[key], ('record', key))
    checksum = str(events.get('source_checksum'))
    if isinstance(said['file'], dict) and said['file'].get('quote') != checksum:
        reader.error('model-quote', ('events', 'source_checksum'), 'the checksum is not the one the record quotes')
    if not all(isinstance(events.get(key), int) and events[key] > 0 for key in ('count', 'bytes', 'source_size')) \
            or not all(_text(events.get(key)) for key in ('url', 'path', 'sha256', 'source_checksum')):
        reader.error('model-type', ('events',), '`events` needs its url, path, sha256, checksum, sizes and count')
    return reader


# ---------------------------------------------------------------------------
# Set the proton-lifetime limit yourself (A40, views/set-limit.js): the counting inputs of the
# Super-Kamiokande searches and the statistics review's tabulated limits
# ---------------------------------------------------------------------------

LIMIT_SLUG = 'set-limit'
#: `dimension` -> the units it may be written in.
LIMIT_UNITS = {'exposure': ('kt yr',), 'efficiency': ('%',), 'background': ('events',), 'candidates': ('events',),
               'upper_limit': ('events',), 'proton_fraction': ('mol/g',), 'avogadro': ('mol^-1',), 'mass': ('kt',)}
_LIMIT_WORDS = {'no': 0, 'single': 1, 'two': 2}  # how a paper may write a small count


def _is_limit(record: dict) -> bool:
    return record.get('type') == 'limit_facts'


def _written(words: str) -> float | None:
    """The number a paper's words say: `6.022 140 76×1023`, `0.30`, `two`."""
    if words in _LIMIT_WORDS:
        return _LIMIT_WORDS[words]
    plain, _, power = words.replace(' ', '').partition('×10')
    try:
        return float(plain) * 10.0 ** int(power or 0)
    except ValueError:
        return None


def _limit_value(reader: _Reader, node: Any, tokens: tuple, dimension: str) -> None:
    zero = dimension == 'candidates'
    if reader.value(node, tokens, dimension, LIMIT_UNITS[dimension], zero=zero) is None:
        return
    words = _text(node.get('as_written'))
    said = _written(words)
    if not words or words not in _text(node.get('quote')):
        reader.error('model-quote', tokens, 'needs `as_written`, the number as the quote prints it')
    elif said is None or not math.isclose(said, node['value'], rel_tol=1e-9, abs_tol=1e-12):
        reader.error('model-quote', tokens, f'`as_written` {words!r} is not the value {node["value"]!r}')


def _limit_published(measurements: dict, measurement: Any, channel: Any) -> dict | None:
    """The lower limit a measurement record (by slug) publishes for `channel`."""
    record = measurements.get(measurement) if isinstance(measurement, str) else None
    for point in (record or {}).get('points') or []:
        if point.get('key') == channel and point.get('kind') == 'limit' and point.get('side') == 'lower' \
                and point.get('unit') == 'yr':
            return {**{k: point[k] for k in ('value', 'unit', 'quote', 'locator')}, 'sources': record['sources'],
                    'paper': record['paper'], 'date': record['date'], 'date_kind': record['date_kind'],
                    'level': point['level']['value']}
    return None


def _limit(record: dict, measurements: dict) -> _Reader:
    """The findings about `set-limit.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    cases, constants = record.get('cases'), record.get('constants')
    channels = [c.get('id') for c in record.get('channels') or []]
    if record.get('schema') != SCHEMA or record.get('slug') != LIMIT_SLUG or record.get('confidence_level') != 0.9 \
            or not channels or not isinstance(cases, list) or not isinstance(constants, dict) \
            or set(constants) != {'proton_fraction', 'avogadro', 'fiducial_mass'} \
            or record.get('start') not in [c.get('id') for c in cases]:
        reader.error('model-type', (), 'the limit file needs `schema`, `slug` "set-limit", `confidence_level` 0.9, '
                     '`channels`, `cases`, `start` (one of the cases) and the three `constants`')
        return reader
    for key, dimension in (('proton_fraction', 'proton_fraction'), ('avogadro', 'avogadro'), ('fiducial_mass', 'mass')):
        _limit_value(reader, constants[key], ('constants', key), dimension)
    for n, row in enumerate(record.get('reference_limits') or []):
        _limit_value(reader, row, ('reference_limits', n), 'upper_limit')
    _limit_value(reader, record.get('unified_zero'), ('unified_zero',), 'upper_limit')
    for key, node in (record.get('method') or {}).items():
        reader.cited(node, ('method', key))
    for n, case in enumerate(cases):
        tokens = ('cases', n)
        if case.get('channel') not in channels or not all(_text(case.get(k)) for k in ('id', 'label', 'measurement')) \
                or not case.get('periods'):
            reader.error('model-type', tokens, 'a case needs `id`, `label`, `channel`, `measurement` and `periods`')
            continue
        if _limit_published(measurements, case['measurement'], case['channel']) is None:
            reader.error('model-dimension', (*tokens, 'measurement'),
                         f'{case["measurement"]!r} publishes no lower limit in years for {case["channel"]!r}')
        for key, dimension in (('background', 'background'), ('observed', 'candidates')):
            _limit_value(reader, case.get(key), (*tokens, key), dimension)
        for i, period in enumerate(case['periods']):
            for key, dimension in (('exposure', 'exposure'), ('efficiency', 'efficiency')):
                if not period.get(key):
                    reader.error('model-type', (*tokens, 'periods', i), f'a period needs `{key}`')
                for j, node in enumerate(period.get(key) or []):
                    _limit_value(reader, node, (*tokens, 'periods', i, key, j), dimension)
    return reader


def _limit_bundle(record: dict, measurements: dict) -> dict:
    """The record, with each case's published limit copied from its measurement."""
    return {**record, 'version': '', 'cases': [
        {**case, 'published': _limit_published(measurements, case['measurement'], case['channel'])}
        for case in record['cases']]}


# ---------------------------------------------------------------------------
# Do these measurements agree? (views/agree.js, A41): the rules it applies and the
# published combinations it can set up.  The measurements themselves are the plots'.
# ---------------------------------------------------------------------------

AGREE_SLUG = 'agree'
AGREE_RULES = ('average', 'chi2', 'scale', 'ceiling', 'too-large', 'covariance', 'p-value')


def _is_agree(record: dict) -> bool:
    return record.get('type') == 'agree_facts'


def _agree(record: dict, measurements: dict) -> _Reader:
    """The findings about `agree.json`: every rule and every published combination quoted,
    and every measurement it names drawn by some measurement file."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    rules, cases, contains = record.get('rules'), record.get('cases'), record.get('contains')
    if record.get('schema') != SCHEMA or record.get('slug') != AGREE_SLUG or not isinstance(rules, list) \
            or not isinstance(cases, dict) or not isinstance(contains, dict) \
            or [r.get('id') for r in rules if isinstance(r, dict)] != list(AGREE_RULES):
        reader.error('model-type', (), 'the agree file needs `schema`, `slug` "agree", `cases`, `contains` and `rules` '
                     + ', '.join(AGREE_RULES))
        return reader
    known = {f'{slug}#{p.get("key")}' for slug, row in measurements.items() for p in row.get('points') or []}

    def named(ids, tokens):
        for point in ids:
            if point not in known:
                reader.error('model-type', tokens, f'no measurement draws a point `{point}`')

    for n, rule in enumerate(rules):
        reader.cited(rule, ('rules', n))
        if not _text(rule.get('title')) or not _text(rule.get('formula')):
            reader.error('model-type', ('rules', n), 'a rule needs `title` and `formula`')
    for panel, rows in cases.items():
        for n, case in enumerate(rows):
            tokens = ('cases', panel, n)
            reader.cited(case, tokens)
            if not all(_text(case.get(key)) for key in ('id', 'label', 'note', 'published')) \
                    or len(case.get('points') or []) < 2:
                reader.error('model-type', tokens, 'a case needs `id`, `label`, `note`, `published` and two `points`')
                continue
            named([*case['points'], case['published']], tokens)
    for point, row in contains.items():
        reader.cited(row, ('contains', point))
        named([point], ('contains', point))
        if not row.get('experiments'):
            reader.error('model-type', ('contains', point), '`experiments` names what the combination holds')
    return reader


# ---------------------------------------------------------------------------
# "Fire a particle" outside a collider (views/fire-signals.js): what one detector records
# ---------------------------------------------------------------------------

# (energy unit a light yield is printed per, unit of the energies offered)
FIRE_LIGHT_ENERGIES = (('MeV', 'MeV'), ('GeV', 'GeV'), ('GeV', 'TeV'))
FIRE_PICTURES = ('ring', 'sphere', 'drift', 'two-phase', 'planes', 'ice', 'air-shower')
# rule type -> the units its number may be printed in
FIRE_RULES = {'range': ('MeV/cm',), 'light': ('photoelectrons/MeV', 'photons/GeV'), 'threshold': ('MeV/c',),
              'gap': ('cm',), 'drift': ('\u00b5s',), 'shower-size': ('eV',)}
FIRE_DRAWINGS = ('sharp-ring', 'fuzzy-ring', 'two-fuzzy-rings', 'unseen', 'two-flashes', 'flash', 'crossing',
                 'track', 'shower', 'gap-shower', 'two-gap-showers', 's1s2-nuclear', 's1s2-electron',
                 's1s2-neutron', 'ice-track', 'cascade', 'down-track', 'proton-shower', 'iron-shower',
                 'photon-shower', 'neutrino-shower')


def _is_fire_response(record: dict) -> bool:
    return record.get('type') == 'fire_response'


def _fire_response(record: dict, models: dict) -> _Reader:
    """The findings about a `fire-<slug>.json`: every number and claim is sourced, every number's
    printed form is in its quote, and every layer it names is in that detector's model."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []

    def error(tokens, message, rule='model-type'):
        reader.error(rule, tokens, message)

    detector = record.get('detector')
    model = models.get(detector) if isinstance(detector, str) else None
    numbers, particles = record.get('numbers'), record.get('particles')
    energy = record.get('energy')
    if record.get('schema') != SCHEMA or record.get('slug') != f'fire-{detector}' or model is None \
            or record.get('picture') not in FIRE_PICTURES or not _text(record.get('lead')) \
            or not isinstance(numbers, dict) or not isinstance(particles, list) or not particles \
            or not isinstance(record.get('leaves_out'), list) or not record['leaves_out']:
        error((), 'a fire file needs `schema`, `slug` "fire-<detector>", a `detector` with a model, a `picture` of '
              + ', '.join(FIRE_PICTURES) + ', `lead`, `numbers`, `particles` and `leaves_out`')
        return reader
    if not (isinstance(energy, dict) and _text(energy.get('label')) and _text(energy.get('unit'))
            and isinstance(energy.get('values'), list) and energy['values']
            and all(_number(v) and v > 0 for v in energy['values'])
            and energy['values'] == sorted(set(energy['values'])) and energy.get('start') in energy['values']):
        error(('energy',), '`energy` needs `label`, `unit`, rising positive `values` and a `start` among them')
        return reader
    _fire_numbers(reader, numbers, error)
    layers = {row.get('id') for row in model.get('layers', []) if isinstance(row, dict)}
    seen = set()
    for n, particle in enumerate(particles):
        tokens = ('particles', n)
        if not (isinstance(particle, dict) and all(_text(particle.get(k)) for k in ('id', 'name', 'sentence', 'records'))
                and particle.get('drawing') in FIRE_DRAWINGS and isinstance(particle.get('claims'), list)
                and particle['claims'] and isinstance(particle.get('layers'), list) and particle['layers']):
            error(tokens, 'a particle needs `id`, `name`, `sentence`, `records`, a known `drawing`, `layers` and `claims`')
            continue
        if particle['id'] in seen or not re.fullmatch(r'[a-z0-9-]{1,24}', particle['id']):
            error((*tokens, 'id'), 'a particle `id` is a short word, used once')
        seen.add(particle['id'])
        for i, row in enumerate(particle['layers']):
            if not (isinstance(row, dict) and row.get('id') in layers and _text(row.get('does'))):
                error((*tokens, 'layers', i), f'needs a layer `id` of the {detector} model and what it `does`')
        for i, claim in enumerate(particle['claims']):
            if reader.cited(claim, (*tokens, 'claims', i)) and not _text(claim.get('label')):
                error((*tokens, 'claims', i), 'a claim needs a `label`')
        rule = particle.get('rule')
        if rule is None:
            continue
        number = numbers.get(rule.get('number')) if isinstance(rule, dict) else None
        if not isinstance(number, dict) or number.get('unit') not in FIRE_RULES.get(rule.get('type'), ()):
            error((*tokens, 'rule'), 'a `rule` has a `type` of ' + ', '.join(FIRE_RULES)
                  + ' and a `number` of this file printed in a unit that type takes')
        elif rule['type'] == 'light' and (number['unit'].split('/')[1], energy['unit']) not in FIRE_LIGHT_ENERGIES:
            error((*tokens, 'rule'), f"the light yield is per {number['unit'].split('/')[1]}, the energy is in {energy['unit']}")
        elif rule['type'] == 'shower-size':
            power = numbers.get(rule.get('exponent'))
            if not (isinstance(power, dict) and power.get('unit') == 'power') or energy['unit'] != 'EeV':
                error((*tokens, 'rule'), '`shower-size` needs an `exponent` naming a number with unit "power", and energies in EeV')
    return reader


def _fire_numbers(reader: _Reader, numbers: dict, error) -> None:
    """Every number of a fire file is cited, and is the number its quote prints."""
    for key, number in numbers.items():
        tokens = ('numbers', key)
        if not reader.cited(number, tokens):
            continue
        if not (_number(number.get('value')) and number['value'] > 0 and _text(number.get('unit'))
                and _text(number.get('label')) and _text(number.get('display'))):
            error(tokens, 'a number needs a positive `value`, `unit`, `label` and `display`', 'model-dimension')
        printed = number.get('printed')
        if not _text(printed) or printed not in _text(number.get('quote')):
            error(tokens, '`printed` (the number as the source writes it) must be in the `quote`', 'model-quote')
        elif re.sub(r'\D', '', f"{number.get('value'):g}")[:1] not in printed:
            error(tokens, '`value` does not match what is `printed`', 'model-quote')


def _is_fire_filter(record: dict) -> bool:
    return record.get('type') == 'fire_filter'


# KATRIN (views/fire-filter.js): the numbers the rule needs and their units, and its three ends
FIRE_FILTER_NUMBERS = {'energy': 'keV', 'resolution': 'eV', 'source_field': 'T', 'max_field': 'T'}
FIRE_FILTER_OUTCOMES = ('detected', 'turned-back', 'mirrored')


def _fire_filter(record: dict, models: dict) -> _Reader:
    """The findings about KATRIN's `fire-<slug>.json`, the filter a fired electron has to pass."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []

    def error(tokens, message, rule='model-type'):
        reader.error(rule, tokens, message)

    detector = record.get('detector')
    model = models.get(detector) if isinstance(detector, str) else None
    numbers, outcomes = record.get('numbers'), record.get('outcomes')
    if record.get('schema') != SCHEMA or record.get('slug') != f'fire-{detector}' or model is None \
            or not _text(record.get('lead')) or not isinstance(numbers, dict) \
            or set(numbers) != set(FIRE_FILTER_NUMBERS) or not isinstance(outcomes, dict) \
            or set(outcomes) != set(FIRE_FILTER_OUTCOMES) \
            or not isinstance(record.get('leaves_out'), list) or not record['leaves_out']:
        error((), 'a filter file needs `schema`, `slug` "fire-<detector>", a `detector` with a model, `lead`, the '
              f'`numbers` {", ".join(FIRE_FILTER_NUMBERS)}, the `outcomes` {", ".join(FIRE_FILTER_OUTCOMES)} and `leaves_out`')
        return reader
    for key, lowest, below in (('angles', 0, 90), ('surplus', -1000, 1000)):
        row = record.get(key)
        if not (isinstance(row, dict) and _text(row.get('label')) and isinstance(row.get('values'), list)
                and row['values'] and all(_number(v) and lowest <= v < below for v in row['values'])
                and row['values'] == sorted(set(row['values'])) and row.get('start') in row['values']):
            error((key,), f'`{key}` needs a `label`, rising `values` from {lowest} to under {below} and a `start` among them')
    _fire_numbers(reader, numbers, error)
    for key, unit in FIRE_FILTER_NUMBERS.items():
        if not isinstance(numbers[key], dict) or numbers[key].get('unit') != unit:
            error(('numbers', key), f'must be in {unit}', 'model-dimension')
    fields = [(numbers[k] or {}).get('value') for k in ('source_field', 'max_field')]
    if all(_number(v) for v in fields) and not 0 < fields[0] < fields[1]:
        error(('numbers', 'max_field'), 'the largest field must be larger than the source field', 'model-dimension')
    layers = {row.get('id') for row in model.get('layers', []) if isinstance(row, dict)}
    for name, outcome in outcomes.items():
        tokens = ('outcomes', name)
        if not (isinstance(outcome, dict) and _text(outcome.get('sentence')) and isinstance(outcome.get('layers'), list)
                and outcome['layers'] and isinstance(outcome.get('claims'), list) and outcome['claims']):
            error(tokens, 'an outcome needs a `sentence`, `layers` and `claims`')
            continue
        for i, row in enumerate(outcome['layers']):
            if not (isinstance(row, dict) and row.get('id') in layers and _text(row.get('does'))):
                error((*tokens, 'layers', i), f'needs a layer `id` of the {detector} model and what it `does`')
        for i, claim in enumerate(outcome['claims']):
            if reader.cited(claim, (*tokens, 'claims', i)) and not _text(claim.get('label')):
                error((*tokens, 'claims', i), 'a claim needs a `label`')
    return reader


# ---------------------------------------------------------------------------
# A57: measure theta-13 with a near and a far detector (views/near-far-model.js)
# ---------------------------------------------------------------------------

NEAR_FAR_SLUG = 'near-far'
NEAR_FAR_FACTS = {  # name: (dimension, units)
    **{name: ('coefficient', ('',)) for name in ('phase_constant', 'sin2_2th12', 'published_ratio',
                                                 'published_sin2', 'published_significance', 'published_chi2',
                                                 'ibd_cross_section')},
    **{name: ('mass_squared', ('eV^2',)) for name in ('dm2_31', 'dm2_21')},
    **{name: ('mass_energy', ('MeV/c^2',)) for name in ('electron_mass', 'proton_mass', 'neutron_mass')},
    **{name: ('energy', ('MeV',)) for name in ('ibd_offset', 'spectrum_end')},
    **{name: ('fraction', ('%',)) for name in ('reactor_uncorrelated', 'detector_uncorrelated', 'flux_correlated',
                                             'residual_reactor')},
    **{f'baseline_eh{n}': ('length', ('m',)) for n in (1, 2, 3)},
    'published_days': ('time', ('d',)),
}
NEAR_FAR_DETECTORS = [(f'AD{n + 1}', hall) for n, hall in enumerate(('EH1', 'EH1', 'EH2', 'EH3', 'EH3', 'EH3'))]
# rows printed in the paper: name -> (unit, number of values, has uncertainties)
NEAR_FAR_TABLE = {
    'candidates': ('', 6, False), 'prediction': ('', 6, False), 'live_days': ('d', 3, False),
    'efficiency': ('', 6, False), 'accidentals': ('/d', 6, True), 'fast_neutron': ('/d', 6, True),
    'li_he': ('/d', 3, True), 'am_c': ('/d', 1, True), 'alpha_n': ('/d', 6, True), 'ibd_rate': ('/d', 6, True),
}
NEAR_FAR_DISTANCES = ('EH1', 'EH2', 'EH3')  # each to the reactor pairs D1,2, L1,2 and L3,4
NEAR_FAR_ISOTOPES = ('u235', 'u238', 'pu239', 'pu241')
_PRINTED = re.compile(r'(-?\d+(?:\.\d+)?)(?:\((-?\d+)\))?')


def _is_near_far(record: dict) -> bool:
    return record.get('type') == 'near_far_facts'


def _near_far_quoted(quote: str) -> set[float]:
    """Every number a quote prints; `-3.690(-1)` is -0.3690."""
    out = set()
    for number, power in _PRINTED.findall(_text(quote).replace('−', '-')):
        out.add(float(f'{number}e{power}' if power else number))
    return out


def _near_far(record: dict) -> _Reader:
    """The findings about `near-far.json`: every value is in the quote that carries it."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    facts, table = record.get('facts'), record.get('table')
    distances, spectrum = record.get('distances'), record.get('spectrum')
    detectors = record.get('detectors')
    facts_wanted = set(NEAR_FAR_FACTS) | {'fission_fractions'}
    if record.get('schema') != SCHEMA or record.get('slug') != NEAR_FAR_SLUG \
            or not all(isinstance(part, dict) for part in (facts, table, distances, spectrum)) \
            or set(facts) != facts_wanted or set(table) != set(NEAR_FAR_TABLE) \
            or set(distances) != set(NEAR_FAR_DISTANCES) or set(spectrum) != set(NEAR_FAR_ISOTOPES) \
            or not isinstance(detectors, list) \
            or [(d.get('id'), d.get('hall'), d.get('near')) for d in detectors if isinstance(d, dict)] \
            != [(name, hall, hall != 'EH3') for name, hall in NEAR_FAR_DETECTORS]:
        reader.error('model-type', (), 'the near-far file needs `schema`, `slug` "near-far", the six '
                     '`detectors`, `table`, `distances`, `spectrum` and `facts` ' + ', '.join(sorted(facts_wanted)))
        return reader

    def printed(node, tokens, values):
        missing = [v for v in values if not (_number(v) and float(v) in _near_far_quoted(node.get('quote')))]
        if missing:
            reader.error('model-quote', tokens, f'the quote does not print {", ".join(map(repr, missing))}')

    def row(node, tokens, unit, count, errors=False):
        if not reader.cited(node, tokens):
            return
        for key in ('values', 'errors') if errors else ('values',):
            values = node.get(key)
            if not (isinstance(values, list) and len(values) == count
                    and all(_number(v) and v > 0 for v in values)):
                reader.error('model-dimension', (*tokens, key), f'`{key}` must be {count} positive numbers')
            else:
                printed(node, (*tokens, key), values)
        if node.get('unit') != unit:
            reader.error('model-dimension', (*tokens, 'unit'), f'unit must be {unit!r}')

    for name, (dimension, units) in NEAR_FAR_FACTS.items():
        node = facts[name]
        if reader.value(node, ('facts', name), dimension, units) is None:
            continue
        # a mass of 0.00232 is printed as "2.32 × 10−3": compare the digits as written
        digits = f'{node["value"]:.12g}'
        if dimension == 'mass_squared':
            digits = f'{float(f"{node["value"]:e}".split("e")[0]):.12g}'
        elif name in ('electron_mass', 'proton_mass', 'neutron_mass'):
            if f'{node["value"]:.11f}' .rstrip('0') not in re.sub(r'\s|\(\d+\)', '', node['quote']):
                reader.error('model-quote', ('facts', name), f'the quote does not print {node["value"]!r}')
            continue
        printed(node, ('facts', name), [float(digits)] + [node[k] for k in ('stat', 'syst') if k in node])
    row(facts['fission_fractions'], ('facts', 'fission_fractions'), '', len(NEAR_FAR_ISOTOPES))
    for name, (unit, count, errors) in NEAR_FAR_TABLE.items():
        row(table[name], ('table', name), unit, count, errors)
    for hall in NEAR_FAR_DISTANCES:
        row(distances[hall], ('distances', hall), 'm', 3)
    for name in NEAR_FAR_ISOTOPES:
        coefficients = spectrum[name]
        if not (isinstance(coefficients, list) and len(coefficients) == 6):
            reader.error('model-type', ('spectrum', name), 'a spectrum is six coefficients')
            continue
        for n, node in enumerate(coefficients):
            tokens = ('spectrum', name, n)
            if reader.value(node, tokens, 'coefficient', ('',), position=True) is not None:
                printed(node, tokens, [node['value']])
    return reader


# ---------------------------------------------------------------------------
# Count the neutrino families from the Z peak (views/z-peak-model.js), A53
# ---------------------------------------------------------------------------

Z_PEAK_SLUG = 'z-peak'
Z_PEAK_FACTS = {
    'hadron_width': ('energy', ('MeV',)), 'lepton_width': ('energy', ('MeV',)),
    'tau_correction': ('fraction', ('',)), 'inverse_alpha': ('fraction', ('',)),
    'electron_mass': ('mass_energy', ('MeV/c^2',)), 'min_energy_fraction': ('fraction', ('',)),
}
Z_PEAK_CASE = {
    'mass': ('energy', ('GeV',)), 'width': ('energy', ('GeV',)), 'peak': ('cross_section', ('nb',)),
    'ratio': ('fraction', ('',)), 'nu_ratio': ('fraction', ('',)), 'published': ('count', ('',)),
}
Z_PEAK_ORDER = ['mass', 'width', 'peak', 'ratio']   # the rows of a case's correlation matrix


def _is_z_peak(record: dict) -> bool:
    return record.get('type') == 'z_peak_facts'


def _z_peak_quoted(value: float, quote: Any) -> bool:
    """The number (or, for a small fraction, its mantissa `x 10^-3`) is one of the quote's
    numbers, whole: 41.5 does not stand in `41.540`. Digits may be printed in groups of three."""
    printed = {float(''.join(n.split())) for n in
               re.findall(r'\d+\.\d{3}(?: \d{1,3}(?!\d|\.\d))+|\d+(?:\.\d+)?', _text(quote))}
    forms = (value, value * 1000) if abs(value) < 0.01 else (value,)
    return any(round(abs(v), 12) in printed for v in forms)


def _positive_definite(rows: list) -> bool:
    """Cholesky of the symmetric matrix given by its lower triangle."""
    low = [[0.0] * len(rows) for _ in rows]
    for i, row in enumerate(rows):
        for j in range(i + 1):
            rest = row[j] - sum(low[i][k] * low[j][k] for k in range(j))
            if i != j:
                low[i][j] = rest / low[j][j]
            elif rest <= 0:
                return False
            else:
                low[i][i] = math.sqrt(rest)
    return True


def _z_peak(record: dict) -> _Reader:
    """The findings about `z-peak.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    facts, cases, points = record.get('facts'), record.get('cases'), record.get('points')
    formulae, comparisons = record.get('formulae'), record.get('comparisons')
    rows = points.get('rows') if isinstance(points, dict) else None
    if record.get('schema') != SCHEMA or record.get('slug') != Z_PEAK_SLUG \
            or not isinstance(facts, dict) or set(facts) != set(Z_PEAK_FACTS) | {'hbar_c_squared'} \
            or not isinstance(formulae, dict) or set(formulae) != {'count', 'shape', 'radiator'} \
            or not isinstance(comparisons, dict) \
            or not isinstance(cases, list) or not cases or not all(isinstance(c, dict) for c in cases) \
            or record.get('default_case') not in [c.get('id') for c in cases] \
            or not isinstance(rows, list) or not rows or not all(isinstance(p, dict) for p in rows):
        reader.error('model-type', (), 'the Z peak file needs `schema`, `slug` "z-peak", `default_case` naming '
                     'one of `cases`, `formulae`, `comparisons`, `points.rows` and `facts` '
                     + ', '.join([*Z_PEAK_FACTS, 'hbar_c_squared']))
        return reader

    def quantity(node, tokens, dimension, units, *, position=False):
        value = reader.value(node, tokens, dimension, units, position=position)
        if value is None:
            return
        if not _z_peak_quoted(value, node.get('quote')):
            reader.error('model-quote', tokens, f'the quote does not print the value {value!r}')
        if 'error' in node and not (_number(node['error']) and node['error'] > 0 and _z_peak_quoted(node['error'], node.get('quote'))):
            reader.error('model-quote', (*tokens, 'error'), 'an `error` is positive and printed in the quote')

    for key, (dimension, units) in Z_PEAK_FACTS.items():
        quantity(facts[key], ('facts', key), dimension, units, position=key == 'tau_correction')
    hbar = facts['hbar_c_squared']
    if reader.cited(hbar, ('facts', 'hbar_c_squared')) and not (
            hbar.get('unit') == 'GeV^2 mbarn' and _number(hbar.get('value'))
            and _z_peak_quoted(hbar['value'], hbar.get('quote'))):
        reader.error('model-dimension', ('facts', 'hbar_c_squared'), '(hbar c)^2 is in GeV^2 mbarn, as quoted')
    for key, node in formulae.items():
        reader.cited(node, ('formulae', key))
    for key, node in comparisons.items():
        tokens = ('comparisons', key)
        if isinstance(node, dict):
            quantity(node, tokens, str(node.get('dimension')), schema.UNITS.get(node.get('dimension'), ()))
    seen = set()
    for n, case in enumerate(cases):
        tokens = ('cases', n)
        if not _text(case.get('id')) or case['id'] in seen or not _text(case.get('label')):
            reader.error('model-type', tokens, 'a case needs its own `id` and a `label`')
        seen.add(case.get('id'))
        for key, (dimension, units) in Z_PEAK_CASE.items():
            quantity(case.get(key), (*tokens, key), dimension, units)
            if isinstance(case.get(key), dict) and key != 'mass' and 'error' not in case[key]:
                reader.error('model-type', (*tokens, key), 'needs the printed `error`')
        matrix = case.get('correlations')
        if not reader.cited(matrix, (*tokens, 'correlations')):
            continue
        table = matrix.get('rows')
        if matrix.get('order') != Z_PEAK_ORDER or not isinstance(table, list) or len(table) != 4 \
                or not all(isinstance(row, list) and len(row) == i + 1 and all(map(_number, row))
                           and row[-1] == 1 and all(abs(r) < 1 for r in row[:-1])
                           for i, row in enumerate(table)) or not _positive_definite(table):
            reader.error('model-type', (*tokens, 'correlations'), 'the lower triangle of a positive definite '
                         'correlation matrix in the order ' + ', '.join(Z_PEAK_ORDER))
        elif not all(_z_peak_quoted(r, matrix['quote']) for row in table for r in row[:-1]):
            reader.error('model-quote', (*tokens, 'correlations'), 'every correlation is printed in the quote')
    for n, point in enumerate(rows):
        tokens = ('points', 'rows', n)
        if not reader.cited(point, tokens):
            continue
        numbers = [point.get(k) for k in ('energy', 'sigma', 'error')]
        if not all(_number(v) and v > 0 for v in numbers) or not all(_z_peak_quoted(v, point['quote']) for v in numbers):
            reader.error('model-quote', tokens, 'a point needs `energy`, `sigma` and `error`, positive and in its quote')
    return reader


# ---------------------------------------------------------------------------
# From a half-life limit to a neutrino mass (views/half-life-to-mass-model.js)
# ---------------------------------------------------------------------------

HALF_LIFE_SLUG = 'half-life-to-mass'
HALF_LIFE_PHASE_UNIT = '1e-15 yr^-1'
HALF_LIFE_METHODS = ('shell', 'qrpa', 'edf', 'ibm')
_OSCILLATION = {'s12': '', 's13': '', 'dm21': '1e-5 eV^2', 'dm3l': '1e-3 eV^2'}
_COMPARISONS = ('kamland_zen', 'kamland_zen_rows', 'kamland_zen_lightest', 'legend_200_plan', 'gerda',
                'inverted_floor')
_PROBES = ('beta_decay', 'cosmology_planck', 'cosmology_desi')


def _is_half_life(record: dict) -> bool:
    return record.get('type') == 'half_life_facts'


def _copied(reader: _Reader, node: dict, tokens: tuple, measurements: dict) -> None:
    """A number copied from a plot's measurement must still be that measurement's number."""
    record = measurements.get(node.get('measurement')) or {}
    point = next((p for p in record.get('points', ()) if p.get('key') == node.get('key')), None)
    if point is None or any(node.get(k) != point.get(k) for k in ('value', 'unit', 'quote', 'locator')) \
            or node.get('sources') != record.get('sources'):
        reader.error('model-copy', tokens, f'does not match the point {node.get("key")!r} of the measurement '
                     f'{node.get("measurement")!r}')


def _half_life_printed(reader: _Reader, node: dict, tokens: tuple, limits: dict) -> None:
    """A paper's own result: its numbers stand in its quotes, and its half-life is the plotted limit."""
    printed = {float(t) for t in re.findall(r'\d+(?:\.\d+)?', f'{_text(node.get("quote"))} '
                                            f'{_text(node.get("result_quote"))}')}
    numbers = [node[k] for k in ('low', 'high', 'value', 'uncertainty') if k in node]
    numbers += [mass for row in node.get('rows', ()) for mass in row['masses']]
    planned = 'result_quote' in node                 # a sensitivity aimed for: no limit to compare with
    if planned:
        numbers += [node.get('matrix_low'), node.get('matrix_high')]
    if not numbers or any(n not in printed for n in numbers):
        reader.error('model-quote', tokens, 'a number is not printed in the `quote`')
    if 'half_life' in node and not planned and node['half_life'] != limits.get(node.get('isotope')):
        reader.error('model-copy', tokens, f'`half_life` is not the limit of {node.get("isotope")!r}')


def _half_life(record: dict, measurements: dict) -> _Reader:
    """The findings about `half-life-to-mass.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    isotopes, oscillation = record.get('isotopes'), record.get('oscillation')
    comparisons, probes = record.get('comparisons'), record.get('other_probes')
    if record.get('schema') != SCHEMA or record.get('slug') != HALF_LIFE_SLUG \
            or not isinstance(isotopes, list) or not isotopes or not all(isinstance(i, dict) for i in isotopes) \
            or not isinstance(oscillation, dict) or set(oscillation) != {'NO', 'IO'} \
            or not isinstance(comparisons, dict) or set(comparisons) != set(_COMPARISONS) \
            or not isinstance(probes, dict) or set(probes) != set(_PROBES):
        reader.error('model-type', (), 'the half-life file needs `schema`, `slug` "half-life-to-mass", `isotopes`, '
                     '`oscillation` (NO and IO), `comparisons` and `other_probes`')
        return reader
    reader.value(record.get('electron_mass'), ('electron_mass',), 'energy', ('MeV',))

    def number(node, tokens, value, spelled):
        if not (_number(value) and value > 0) or spelled not in _text(node.get('quote')):
            reader.error('model-quote', tokens, f'{value!r} is not a positive number printed in the `quote`')

    gA = record.get('axial_coupling')
    if reader.cited(gA, ('axial_coupling',)):
        number(gA, ('axial_coupling',), gA.get('value'), f'{gA.get("value")}')
    reader.cited(record.get('convention'), ('convention',))
    for n, isotope in enumerate(isotopes):
        tokens = ('isotopes', n)
        nmes, phase = isotope.get('matrix_elements'), isotope.get('phase_space')
        if not _text(isotope.get('id')) or not _text(isotope.get('label')) or not isinstance(nmes, list) or not nmes:
            reader.error('model-type', tokens, 'an isotope needs `id`, `label` and `matrix_elements`')
            continue
        if reader.cited(phase, (*tokens, 'phase_space')):
            if phase.get('unit') != HALF_LIFE_PHASE_UNIT:
                reader.error('model-dimension', (*tokens, 'phase_space'), f'unit must be {HALF_LIFE_PHASE_UNIT!r}')
            number(phase, (*tokens, 'phase_space'), phase.get('value'), f'{phase.get("value"):g}'
                   if _number(phase.get('value')) else '?')
        for m, row in enumerate(nmes):
            at = (*tokens, 'matrix_elements', m)
            if not reader.cited(row, at):
                continue
            values = row.get('values')
            if row.get('method') not in HALF_LIFE_METHODS or not _text(row.get('id')) or not _text(row.get('label')) \
                    or not isinstance(values, list) or not values or not all(_number(v) for v in values):
                reader.error('model-type', at, 'a matrix element needs `id`, `label`, a known `method` and `values`')
                continue
            for v in values:
                number(row, at, v, f'{v:.2f}')
        if 'limit' in isotope:
            at = (*tokens, 'limit')
            if reader.value(isotope['limit'], at, 'time', ('yr',)) is not None:
                _copied(reader, isotope['limit'], at, measurements)
    for ordering, sign in (('NO', 1), ('IO', -1)):
        parts = oscillation[ordering]
        if not isinstance(parts, dict) or set(parts) != set(_OSCILLATION):
            reader.error('model-type', ('oscillation', ordering), 'needs ' + ', '.join(_OSCILLATION))
            continue
        for key, unit in _OSCILLATION.items():
            node, at = parts[key], ('oscillation', ordering, key)
            if not reader.cited(node, at):
                continue
            low, best, high = (node.get(k) for k in ('low', 'value', 'high'))
            if node.get('unit') != unit or not all(_number(v) for v in (low, best, high)) or not low <= best <= high \
                    or (best > 0) != (key != 'dm3l' or sign > 0):
                reader.error('model-dimension', at, f'needs `unit` {unit!r} and `low` <= `value` <= `high`, with '
                             'the sign of the ordering')
            elif not all(f'{abs(v):g}' in _text(node.get('quote')) or f'{abs(v):.3f}' in _text(node.get('quote'))
                         or f'{abs(v):.5f}' in _text(node.get('quote')) for v in (low, best, high)):
                reader.error('model-quote', at, 'the `quote` does not hold the value and its range')
    limits = {i.get('id'): (i.get('limit') or {}).get('value') for i in isotopes}
    for key in _COMPARISONS:
        node, at = comparisons[key], ('comparisons', key)
        if reader.cited(node, at):
            _half_life_printed(reader, node, at, limits)
    for key in _PROBES:
        at = ('other_probes', key)
        if reader.value(probes[key], at, 'energy', ('eV',)) is not None:
            _copied(reader, probes[key], at, measurements)
    return reader


# ---------------------------------------------------------------------------
# The muon g-2 storage ring (views/muon-wiggle-model.js), amendment A54
# ---------------------------------------------------------------------------

WIGGLE_SLUG = 'muon-wiggle'
_T, _N, _F = 'time', 'count', 'fraction'
# key -> (dimension, unit).  A dimension of None is a unit the schema has no dimension for
# (a speed, a momentum): the value is checked here and cited like any other.
_WIGGLE_GROUPS = {
    'facts': {
        'speed_of_light': (None, 'm/s'), 'muon_mass': ('mass_energy', 'MeV/c^2'), 'muon_lifetime': (_T, 's'),
        'anomaly': (_F, ''), 'field_fermilab': ('magnetic_field', 'T'), 'field_e821': ('magnetic_field', 'T'),
        'momentum_magic': (None, 'GeV/c'), 'radius_fermilab': ('length', 'm'), 'cyclotron_fermilab': (_T, 'ns'),
        'lifetime_dilated_fermilab': (_T, 's'), 'frequency_run1': ('frequency', 'kHz'),
        'frequency_e821': ('frequency', 'kHz'), 'asymmetry': (_F, ''),
        'polarisation_fermilab': (_F, ''), 'fit_start': (_T, 's'), 'electric_correction_run1': (_F, ''),
    },
    'jparc': {
        'field': ('magnetic_field', 'T'), 'momentum': (None, 'GeV/c'), 'radius': ('length', 'mm'),
        'lifetime_dilated': (_T, 's'), 'cyclotron': (_T, 'ns'), 'wiggle_period': (_T, 's'),
        'polarisation': (_F, ''), 'asymmetry': (_F, ''), 'positrons': (_N, ''), 'statistical': (_F, ''),
    },
    'design': {'positrons': (_N, ''), 'statistical': (_F, '')},
}
_WIGGLE_SUBSET = {'field_index': (_F, ''), 'positrons': (_N, ''), 'offset': ('length', 'mm'),
                  'width': ('length', 'mm')}


def _wiggle_printed(value: float, quote: str) -> bool:
    """True when a number of `quote` has the value's digits (the power of ten is the unit's)."""
    def digits(x):
        return f'{float(x):.9e}'.split('e')[0]

    joined = re.sub(r'(?<=\d) (?=\d{3}(?!\d))', '', quote)  # 299 792 458
    return any(digits(n) == digits(value) for text in (quote, joined)
               for n in re.findall(r'\d+(?:\.\d+)?', text))


def _is_wiggle(record: dict) -> bool:
    return record.get('type') == 'wiggle_facts'


def _wiggle(record: dict) -> _Reader:
    """The findings about `muon-wiggle.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    subsets, runs = record.get('subsets'), record.get('runs')
    if record.get('schema') != SCHEMA or record.get('slug') != WIGGLE_SLUG \
            or any(not isinstance(record.get(g), dict) or set(record[g]) != set(keys)
                   for g, keys in _WIGGLE_GROUPS.items()) \
            or any(not isinstance(rows, list) or not rows or not all(isinstance(r, dict) for r in rows)
                   for rows in (subsets, runs)):
        reader.error('model-type', (), 'the storage-ring file needs `schema`, `slug` "muon-wiggle", `subsets`, '
                     '`runs` and exactly the keys of `facts`, `jparc` and `design`')
        return reader
    for tokens, text in _strings(record):
        if 'EXAMPLE' in text:
            reader.error('model-example', tokens, 'the word EXAMPLE marks a placeholder')

    def read(node, tokens, dimension, unit):
        if dimension is not None:
            reader.value(node, tokens, dimension, (unit,))
        elif reader.cited(node, tokens) and not (_number(node.get('value')) and node['value'] > 0
                                                 and node.get('unit') == unit and _text(node.get('display'))):
            reader.error('model-dimension', tokens, f'needs a positive `value`, `unit` {unit!r} and `display`')
        if isinstance(node, dict) and _number(node.get('value')) and _text(node.get('quote')) \
                and not _wiggle_printed(node['value'], node['quote']):
            reader.error('model-quote', tokens, f'the quote does not print {node["value"]!r}')

    for group, keys in _WIGGLE_GROUPS.items():
        for key, (dimension, unit) in keys.items():
            read(record[group][key], (group, key), dimension, unit)
    for n, row in enumerate(subsets):
        if not _text(row.get('id')) or not _text(row.get('label')):
            reader.error('model-type', ('subsets', n), 'a subset needs `id` and `label`')
        for key, (dimension, unit) in _WIGGLE_SUBSET.items():
            read(row.get(key), ('subsets', n, key), dimension, unit)
    for n, row in enumerate(runs):
        if not _text(row.get('id')) or not _text(row.get('label')) or not isinstance(row.get('same_method'), bool) \
                or not isinstance(row.get('counts'), list) or not row['counts']:
            reader.error('model-type', ('runs', n), 'a run needs `id`, `label`, `same_method` and `counts`')
            continue
        for i, node in enumerate(row['counts']):
            read(node, ('runs', n, 'counts', i), _N, '')
        for key in ('statistical', 'total'):
            read(row.get(key), ('runs', n, key), _F, '')
    return reader


# ---------------------------------------------------------------------------
# A58: weigh the neutrino at the tritium endpoint (views/tritium-endpoint.js)
# ---------------------------------------------------------------------------

TRITIUM_SLUG = 'tritium-endpoint'
_M2 = ('mass_squared', ('eV^2',))
_EV = ('energy', ('eV',))
_MASS = ('mass_energy', ('eV/c^2',))
_DAYS = ('time', ('d',))
_COUNT = ('count', ('',))
TRITIUM_FACTS = {
    'mass_squared_best': _M2, 'error_up': _M2, 'error_down': _M2, 'stat_error': _M2,
    'syst_error': _M2,
    'limit_lt': _MASS, 'limit_fc': _MASS, 'confidence_level': ('fraction', ('%',)),
    'endpoint': _EV, 'filter_width': _EV, 'analysis_window': _EV,
    'measurement_days': _DAYS, 'total_counts': _COUNT,
    'knm5_days': _DAYS, 'knm5_live_time': ('time', ('h',)), 'knm5_counts': _COUNT,
    'knm5_background': ('rate', ('Hz',)), 'signal_rate_bound': ('rate', ('Hz',)), 'fsd_variance': _M2,
    'lt_example_sigma': _M2, 'lt_example_limit': _MASS, 'lt_example_factor': ('fraction', ('',)),
}


def _is_tritium(record: dict) -> bool:
    return record.get('type') == 'tritium_facts'


def _tritium(record: dict) -> _Reader:
    """The findings about `tritium-endpoint.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    facts, table = record.get('facts'), record.get('fc_table')
    if record.get('schema') != SCHEMA or record.get('slug') != TRITIUM_SLUG \
            or not isinstance(facts, dict) or set(facts) != set(TRITIUM_FACTS) \
            or not isinstance(table, list) or not table or not all(isinstance(r, dict) for r in table):
        reader.error('model-type', (), 'the tritium file needs `schema`, `slug` "tritium-endpoint", `fc_table` '
                     'and `facts` ' + ', '.join(TRITIUM_FACTS))
        return reader
    for key, (dimension, units) in TRITIUM_FACTS.items():
        # only the best-fit mass squared may be negative
        reader.value(facts[key], ('facts', key), dimension, units, position=key == 'mass_squared_best')
    for n, row in enumerate(table):
        if not _number(row.get('x')):
            reader.error('model-type', ('fc_table', n, 'x'), 'a row needs its measured value `x`, in units of sigma')
        reader.value(row.get('upper'), ('fc_table', n, 'upper'), 'fraction', ('',))
    return reader


# ---------------------------------------------------------------------------
# From a handful of events to a branching ratio (views/count-to-rate-model.js)
# ---------------------------------------------------------------------------

COUNTS_SLUG = 'count-to-rate'
COUNTS_METHODS = ('classical', 'fc', 'likelihood')
COUNTS_METHOD_NOTES = (*COUNTS_METHODS, 'profile', 'marginal', 'significance')
COUNTS_FACTS = ('observed', 'background', 'ses', 'ses_uncertainty', 'cl')
COUNTS_CONTROLS = {'observed': 'observed', 'background': 'background', 'ses': 'ses', 'cl': 'cl'}


def _is_counts(record: dict) -> bool:
    return record.get('type') == 'count_facts'


def _counts_printed(node: dict) -> bool:
    """`as_written` is in the quote and is the value, as it stands or times a power of ten that the
    quote prints ("10−11", or a percentage); "no events" is zero."""
    written, value = str(node.get('as_written')), node['value']
    if written not in _text(node.get('quote')):
        return False
    if written == 'no events':
        return value == 0
    try:
        shown = float(written)
    except ValueError:
        return False
    if value == 0 or shown == 0:
        return value == shown
    if shown == 68:                                    # "68% CL" is one standard deviation
        return abs(value - 0.6827) < 1e-4
    powers = [0, *(-int(p) for p in re.findall(r'10\s*\^?\s*\{?\s*[−-]\s*(\d+)', node['quote']))]
    if '%' in node['quote']:
        powers.append(-2)
    return any(math.isclose(value, shown * 10.0 ** power, rel_tol=1e-9) for power in powers)


def _counts(record: dict, atlas) -> _Reader:
    """The findings about `count-to-rate.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    cases, methods, table = record.get('cases'), record.get('methods'), record.get('fc_table')
    controls, papers = record.get('controls'), record.get('papers')
    if record.get('schema') != SCHEMA or record.get('slug') != COUNTS_SLUG or not isinstance(cases, list) \
            or not cases or not isinstance(methods, dict) or set(methods) != set(COUNTS_METHOD_NOTES) \
            or not isinstance(table, list) or not table or not isinstance(papers, dict) \
            or not isinstance(controls, dict) \
            or set(controls) != {*COUNTS_CONTROLS, 'background_sigma'} \
            or not all(isinstance(c, dict) and _number(c.get('min')) and _number(c.get('max'))
                       and c['min'] < c['max'] for c in controls.values()):
        reader.error('model-type', (), 'the counting file needs `schema`, `slug` "count-to-rate", `controls`, '
                     '`cases`, `fc_table`, `papers` and `methods` ' + ', '.join(COUNTS_METHOD_NOTES))
        return reader

    def named(node, tokens) -> None:
        for source in node.get('sources') or []:
            if source not in papers:
                reader.error('model-type', tokens, f'`papers` has no reference for {source!r}')

    def quantity(node, tokens) -> float | None:
        if not reader.cited(node, tokens):
            return None
        named(node, tokens)
        value = node.get('value')
        if not (_number(value) and value >= 0):
            reader.error('model-dimension', tokens, f'value {value!r} is not a number of zero or more')
        elif not (_text(node.get('display')) and isinstance(node.get('unit'), str)):
            reader.error('model-dimension', tokens, 'needs `display` and `unit`')
        elif not _counts_printed(node):
            reader.error('model-quote', tokens, f'the quote does not print {value!r} as '
                         f'{node.get("as_written")!r}')
        else:
            return float(value)
        return None

    def matches(name, tokens, pairs) -> None:
        """The same numbers as the Atlas's own point of the plot, in the branching ratio itself."""
        record_ = atlas.measurements.get(name)
        points = (record_ or {}).get('points') or []
        for point in points:
            if point.get('panel') == pairs['panel']:
                break
        else:
            reader.error('dangling-reference', tokens, f'no measurement {name!r} with a point on '
                         f'the {pairs["panel"]} panel')
            return
        scale = 1e-11 if point.get('unit') == '10^-11' else 1.0
        theirs = {'value': point.get('value')}
        for part in point.get('uncertainties') or []:
            if part.get('type') == 'stat':
                theirs.update(plus=part.get('plus'), minus=part.get('minus'))
            if part.get('type') == 'total':
                theirs['uncertainty'] = part.get('plus') * (scale if point.get('unit') else 1.0) / scale
        for key, ours in pairs['ours'].items():
            want = theirs.get(key)
            if ours is None or want is None or not math.isclose(ours, want * scale, rel_tol=1e-9):
                reader.error('model-dimension', tokens, f'`{key}` {ours!r} is not what {name} holds')

    panels = {}
    for n, case in enumerate(cases):
        at = ('cases', n)
        facts, published = case.get('facts'), case.get('published')
        predictions = case.get('predictions')
        extra = ('background_up', 'background_down') if case.get('id') == 'na62' else \
            ('background_stat', 'background_syst_up', 'background_syst_down')
        if not all(_text(case.get(k)) for k in ('id', 'name', 'short', 'decay', 'panel', 'measurement', 'paper')) \
                or case.get('method') not in COUNTS_METHODS or not isinstance(facts, dict) \
                or set(facts) != {*COUNTS_FACTS, *extra} or not isinstance(published, dict) or not published \
                or not isinstance(predictions, list) or not predictions:
            reader.error('model-type', at, 'a case needs `id`, `name`, `short`, `decay`, `panel`, `measurement`, '
                         '`paper`, a `method`, `published`, `predictions` and `facts` '
                         + ', '.join((*COUNTS_FACTS, *extra)))
            continue
        values = {key: quantity(node, (*at, 'facts', key)) for key, node in facts.items()}
        for key, control in COUNTS_CONTROLS.items():
            value = values.get(key)
            if value is not None and not controls[control]['min'] <= value <= controls[control]['max']:
                reader.error('model-dimension', (*at, 'facts', key), f'{value!r} is outside the control\'s range')
        ours = {key: quantity(node, (*at, 'published', key)) for key, node in published.items()}
        if reader.cited(case.get('how'), (*at, 'how')):
            named(case['how'], (*at, 'how'))
        main = {'value': ours['upper']} if 'upper' in ours else {k: ours.get(k) for k in ('value', 'plus', 'minus')}
        matches(case['measurement'], (*at, 'published'), {'panel': case['panel'], 'ours': main})
        for i, row in enumerate(predictions):
            here = (*at, 'predictions', i)
            pair = {k: quantity(row.get(k), (*here, k)) for k in ('value', 'uncertainty')}
            if row.get('measurement'):
                matches(row['measurement'], here, {'panel': case['panel'], 'ours': pair})
        panels[case['id']] = case['panel']
    for key, node in methods.items():
        if reader.cited(node, ('methods', key)):
            named(node, ('methods', key))
            if not _text(node.get('what')):
                reader.error('model-type', ('methods', key), 'a method needs `what`')
    for n, row in enumerate(table):
        at = ('fc_table', n)
        if reader.cited(row, at):
            named(row, at)
            if not all(_number(row.get(k)) for k in ('cl', 'n', 'b', 'lo', 'hi')) \
                    or row['quote'] != f'{row["lo"]:.2f}, {row["hi"]:.2f}':
                reader.error('model-quote', at, 'a table entry needs `cl`, `n`, `b` and the `lo, hi` of its quote')
    return reader


# ---------------------------------------------------------------------------
# A60: three muon searches, one new physics (views/flavour-reach-model.js)
# ---------------------------------------------------------------------------

FLAVOUR_SLUG = 'flavour-reach'
_FLAVOUR_PURE = ('fraction', ('',))
FLAVOUR_FACTS = {
    'fermi_constant': ('fermi_constant', ('GeV^-2',)), 'alpha': _FLAVOUR_PURE,
    'electron_mass': ('mass_energy', ('MeV/c^2',)), 'muon_mass': ('mass_energy', ('MeV/c^2',)),
    'reduced_planck': ('reduced_planck', ('MeV s',)),
    **dict.fromkeys(('eg_coefficient', 'eee_c24_coefficient', 'eee_c34_coefficient', 'eee_photon_coefficient',
                     'eee_log_offset', 'eee_c7_coefficient', 'eee_c9_coefficient', 'conv_coefficient',
                     'quarks_u_in_proton', 'quarks_d_in_proton'), _FLAVOUR_PURE),
}
FLAVOUR_CHANNELS = ('eg', 'eee', 'conv')
FLAVOUR_KINDS = ('limit90', 'design90', 'ses')
FLAVOUR_STATEMENTS = ('lagrangians', 'scale', 'kappa_not_same', 'subset', 'method1')


def _is_flavour(record: dict) -> bool:
    return record.get('type') == 'flavour_facts'


def _flavour(record: dict) -> _Reader:
    """The findings about `flavour-reach.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    facts, statements = record.get('facts'), record.get('statements')
    lists = {key: record.get(key) for key in ('nuclei', 'limits', 'aims', 'published')}
    if record.get('schema') != SCHEMA or record.get('slug') != FLAVOUR_SLUG \
            or not isinstance(facts, dict) or set(facts) != set(FLAVOUR_FACTS) \
            or not isinstance(statements, dict) or set(statements) != set(FLAVOUR_STATEMENTS) \
            or not all(isinstance(rows, list) and rows and all(isinstance(r, dict) for r in rows)
                       for rows in lists.values()):
        reader.error('model-type', (), 'the flavour file needs `schema`, `slug` "flavour-reach", `nuclei`, `limits`, '
                     '`aims`, `published`, `statements` ' + ', '.join(FLAVOUR_STATEMENTS)
                     + ' and `facts` ' + ', '.join(FLAVOUR_FACTS))
        return reader
    for key, (dimension, units) in FLAVOUR_FACTS.items():
        reader.value(facts[key], ('facts', key), dimension, units)
    for key, node in statements.items():
        reader.cited(node, ('statements', key))
    nuclei = set()
    for n, row in enumerate(lists['nuclei']):
        nuclei.add(row.get('id'))
        if not _text(row.get('id')) or not _text(row.get('name')):
            reader.error('model-type', ('nuclei', n), 'a nucleus needs `id` and `name`')
        for key in ('d', 'vp', 'vn'):
            reader.value(row.get(key), ('nuclei', n, key), *_FLAVOUR_PURE)
        reader.value(row.get('capture'), ('nuclei', n, 'capture'), 'rate', ('MHz',))
    for group in ('limits', 'aims', 'published'):
        for n, row in enumerate(lists[group]):
            tokens = (group, n)
            channel = row.get('channel')
            if not _text(row.get('id')) or channel not in FLAVOUR_CHANNELS:
                reader.error('model-type', tokens, 'a rate needs `id` and a `channel` of '
                             + ', '.join(FLAVOUR_CHANNELS))
            if channel == 'conv' and row.get('nucleus') not in nuclei:
                reader.error('model-type', tokens, 'a conversion rate names one of the `nuclei`')
            if group == 'published':
                if row.get('kappa_end') not in ('small', 'large') \
                        or not (_number(row.get('br')) and 0 < row['br'] < 1):
                    reader.error('model-type', tokens, 'a published case needs `kappa_end` and a rate `br`')
                reader.value(row.get('scale'), (*tokens, 'scale'), 'energy', ('TeV',))
                gap = row.get('unexplained')     # a case the model does not reproduce says so, with both numbers
                if gap is not None and not (isinstance(gap, dict) and _number(gap.get('model_tev'))
                                            and str(gap['model_tev']) in _text(gap.get('text'))):
                    reader.error('model-type', (*tokens, 'unexplained'), 'needs `model_tev` and a `text` that gives it')
                continue
            if row.get('kind') not in FLAVOUR_KINDS or not _text(row.get('experiment')) \
                    or (group == 'limits') != (row.get('kind') == 'limit90'):
                reader.error('model-type', tokens, 'a rate needs `experiment` and a `kind`: `limit90` in `limits`, '
                             '`design90` or `ses` in `aims`')
            br = reader.value(row.get('br'), (*tokens, 'br'), *_FLAVOUR_PURE)
            if br is not None and br >= 1:
                reader.error('model-dimension', (*tokens, 'br'), 'a branching ratio is below one')
    return reader


# ---------------------------------------------------------------------------
# Muon g-2: choose the theory input (views/g-2-inputs-model.js), A55
# ---------------------------------------------------------------------------

G2_SLUG = 'g-2-inputs'
G2_UNITS = {'10^-11': 1, '10^-10': 10}                    # -> units of 10^-11
G2_METHODS = 3                                            # CHKLS, DHMZ, KNTW
G2_EDITION_TERMS = ('qed', 'ew', 'nlo', 'nnlo', 'hlbl', 'total')
G2_STATEMENTS = ('rounding', 'data_sets', 'data_sets_uncertainty', 'data_sets_rest', 'no_data_average',
                 'data_sets_spread', 'correlations', 'wp20_star', 'tau_drawn', 'bmw20_drawn')
_G2_PRINTED = re.compile(r'(−?)(\d+(?: \d{3})*(?:\.\d+)?)')


def _is_g2(record: dict) -> bool:
    return record.get('type') == 'g2_inputs'


def _g2_parse(printed: str) -> tuple[float, float | None]:
    """The value and uncertainty a printed string says: `6931(40)`, `12.4(1)` (0.1),
    `251 ± 59`, `715.1(2.5)(2.3)[3.4]` (the total is in brackets), `4.2`."""
    match = _G2_PRINTED.match(printed)
    if not match:
        return math.nan, None
    digits = match[2].replace(' ', '')
    value = -float(digits) if match[1] else float(digits)
    rest = printed[match.end():]
    for pattern in (r'\[(\d+(?:\.\d+)?)\]', r' ?± ?(\d+(?:\.\d+)?)', r'\((\d+(?:\.\d+)?)\)'):
        found = re.search(pattern, rest)
        if found:
            unc = float(found[1])
            if '.' in digits and '.' not in found[1]:          # digits of the last places
                unc = round(unc * 10 ** -len(digits.split('.')[1]), 9)
            return value, unc
    return value, None


def g2_result(record: dict, choice_id: str, edition_id: str, experiment_id: str) -> dict:
    """The page's arithmetic for the inputs as printed (the same as views/g-2-inputs-model.js
    with nothing typed by hand), in units of 10^-11."""
    terms = record['terms']
    by_id = {name: {row['id']: row for row in record[name]} for name in ('choices', 'editions', 'experiments')}
    of = lambda key: tuple(terms[key][part] * G2_UNITS[terms[key]['unit']] for part in ('value', 'uncertainty'))
    choice, edition = by_id['choices'][choice_id], by_id['editions'][edition_id]
    if 'methods' in choice:
        cells, offset = [of(key) for key in choice['methods']], of(choice['offset'])
        hvp = (sum(c[0] for c in cells) / len(cells) + offset[0],
               math.hypot(sum(c[1] for c in cells) / len(cells), offset[1]))
    else:
        hvp = of(choice['term'])
    parts = [hvp, *(of(edition[key]) for key in ('qed', 'ew', 'nlo', 'nnlo', 'hlbl'))]
    value = math.fsum(v for v, _ in parts)
    uncertainty = math.sqrt(math.fsum(u * u for _, u in parts))
    total = edition['total'] if edition['hvp'] == choice_id else choice.get('totals', {}).get(edition_id)
    if total:                                           # a paper's own set: its total, if smaller
        uncertainty = min(uncertainty, of(total)[1])
    measured = of(by_id['experiments'][experiment_id]['term'])
    difference = measured[0] - value
    both = math.hypot(uncertainty, measured[1])
    return {'theory': value, 'uncertainty': uncertainty, 'difference': difference,
            'difference_uncertainty': both, 'sigma': abs(difference) / both}


def _g2(record: dict) -> _Reader:
    """The findings about `g-2-inputs.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    terms, statements = record.get('terms'), record.get('statements')
    lists = [record.get(k) for k in ('choices', 'editions', 'experiments', 'published')]
    controls, default = record.get('controls'), record.get('default')
    if record.get('schema') != SCHEMA or record.get('slug') != G2_SLUG or not isinstance(terms, dict) \
            or not isinstance(statements, dict) or set(statements) != set(G2_STATEMENTS) \
            or not all(isinstance(rows, list) and rows and all(isinstance(r, dict) and _text(r.get('id')) for r in rows)
                       and len({r['id'] for r in rows}) == len(rows) for rows in lists) \
            or not isinstance(controls, dict) or not isinstance(default, dict):
        reader.error('model-type', (), 'the g-2 file needs `schema`, `slug` "g-2-inputs", `default`, `controls`, '
                     '`terms`, `statements` (' + ', '.join(G2_STATEMENTS) + ') and lists of `choices`, '
                     '`editions`, `experiments` and `published`, each with its own ids')
        return reader
    choices, editions, experiments, published = lists
    for tokens, text in _strings(record):
        if 'EXAMPLE' in text:
            reader.error('model-example', tokens, 'the word EXAMPLE marks a placeholder')
    for key, node in statements.items():
        reader.cited(node, ('statements', key))

    def quantity(node, tokens, *, sigma=False, uncertain=True):
        dimension, units = ('count', ('',)) if sigma else ('anomaly', tuple(G2_UNITS))
        value = reader.value(node, tokens, dimension, units, position=True)
        if value is None:
            return
        printed = _text(node.get('as_printed'))
        if not printed or ' '.join(printed.split()) not in ' '.join(_text(node.get('quote')).split()):
            reader.error('model-quote', tokens, '`as_printed` must stand in the quote')
            return
        said, unc = _g2_parse(printed)
        if said != value:
            reader.error('model-quote', (*tokens, 'value'), f'{printed!r} does not say {value!r}')
        if uncertain and (not _number(node.get('uncertainty')) or node['uncertainty'] <= 0 or unc != node['uncertainty']):
            reader.error('model-quote', (*tokens, 'uncertainty'), f'{printed!r} does not say the uncertainty given')

    for key, node in terms.items():
        quantity(node, ('terms', key))
    for n, row in enumerate(published):
        tokens = ('published', n)
        if 'difference' in row:
            quantity(row['difference'], (*tokens, 'difference'))
        if 'sigma' in row:
            quantity(row['sigma'], (*tokens, 'sigma'), sigma=True, uncertain=False)

    named = lambda *keys: all(key in terms for key in keys)
    for n, row in enumerate(choices):
        methods = row.get('methods')
        if methods is None:
            ok = named(row.get('term'))
        else:
            ok = isinstance(methods, list) and len(methods) == G2_METHODS and named(*methods, row.get('offset'))
        if not ok or not _text(row.get('label')) or row.get('group') not in ('published', 'lattice', 'data-set'):
            reader.error('model-type', ('choices', n), 'a choice needs a `label`, a `group` and a `term` of `terms`, '
                         f'or {G2_METHODS} `methods` and an `offset`')
        elif not isinstance(row.get('totals', {}), dict) or ('totals' in row and 'term' not in row) or not named(*row.get('totals', {}).values()) \
                or not set(row.get('totals', {})) <= {e['id'] for e in editions} \
                or ('drawn' in row and row['drawn'] not in statements):
            reader.error('model-type', ('choices', n), '`totals` names a term for an edition, `drawn` a statement')
        elif methods:                                    # column k of the row is method k
            for k, key in enumerate(methods):
                cells = re.findall(r'\d+\.\d\(\d+\.\d\)', _text(terms[key].get('quote')))
                if len(cells) != G2_METHODS or cells[k] != terms[key].get('as_printed'):
                    reader.error('model-quote', ('terms', key), f'not the value in column {k + 1} of the quoted row')
    ids = {name: [r['id'] for r in rows] for name, rows in
           (('hvp', choices), ('edition', editions), ('experiment', experiments))}
    for n, row in enumerate(editions):
        if not named(*(row.get(key) for key in G2_EDITION_TERMS)) or row.get('hvp') not in ids['hvp']:
            reader.error('model-type', ('editions', n), 'an edition names its `hvp` choice and the terms '
                         + ', '.join(G2_EDITION_TERMS))
    for n, row in enumerate(experiments):
        if not named(row.get('term')) or not _text(row.get('label')):
            reader.error('model-type', ('experiments', n), 'an experiment needs a `label` and a `term` of `terms`')
    for n, row in enumerate(published):
        if 'hvp' in row and row['hvp'] not in ids['hvp']:
            reader.error('model-type', ('published', n), 'names an unknown choice')
    for name, rows in (('default', [default]), ('published', published)):
        for n, row in enumerate(rows):
            if any(row.get(key) not in ids[key] for key in ('edition', 'experiment')) \
                    or (name == 'default' and row.get('hvp') not in ids['hvp']):
                reader.error('model-type', (name, n), 'names an unknown choice, edition or experiment')
    ends = [controls.get(k) for k in ('hvp', 'hvp_uncertainty', 'hlbl', 'hlbl_uncertainty')]
    if not all(isinstance(e, list) and len(e) == 2 and all(map(_number, e)) and e[0] < e[1] for e in ends) \
            or not _number(controls.get('target_sigma')) or controls['target_sigma'] <= 0:
        reader.error('model-type', ('controls',), '`controls` needs the two ends of each control and `target_sigma`')
    if reader.failed:
        return reader

    # The sums: every edition's terms give its printed total, every published comparison comes out.
    of = lambda key, part: terms[key][part] * G2_UNITS[terms[key]['unit']]
    own = [(('editions', n), row, row['hvp'], row['total']) for n, row in enumerate(editions)]
    own += [(('choices', n), next(e for e in editions if e['id'] == edition), row['id'], total)
            for n, row in enumerate(choices) for edition, total in row.get('totals', {}).items()]
    for tokens, row, choice_id, total in own:
        choice = next(c for c in choices if c['id'] == choice_id)
        keys = [choice['term'], *(row[k] for k in ('qed', 'ew', 'nlo', 'nnlo', 'hlbl'))]
        value = math.fsum(of(k, 'value') for k in keys)
        unc = math.sqrt(math.fsum(of(k, 'uncertainty') ** 2 for k in keys))
        if abs(value - of(total, 'value')) > 0.5 + 1e-6 or abs(unc - of(total, 'uncertainty')) > 1:
            reader.error('model-sum', tokens, f'the terms add up to {value:.3f}({unc:.2f}), not the printed total')
    for n, row in enumerate(published):
        hvp = row.get('hvp') or next(e for e in editions if e['id'] == row['edition'])['hvp']
        got = g2_result(record, hvp, row['edition'], row['experiment'])
        d, z = row.get('difference'), row.get('sigma')
        wrong = (d and (abs(got['difference'] - d['value']) > 0.5
                        or abs(got['difference_uncertainty'] - d['uncertainty']) > 0.5)) \
            or (z and abs(got['sigma'] - z['value']) > 0.05)
        if wrong or not (d or z):
            reader.error('model-sum', ('published', n), f'the terms give {got["difference"]:.2f}'
                         f'({got["difference_uncertainty"]:.2f}), {got["sigma"]:.3f} sigma, not what is published')
    return reader


# ---------------------------------------------------------------------------
# CP phase or mass ordering (A61, views/cp-counts-model.js): the numbers of T2K and NOvA
# ---------------------------------------------------------------------------

CP_SLUG = 'cp-counts'
_CP_PHASES = ('m90', '0', 'p90', '180')
_CP_MODES = ('nu', 'antinu')


def _cp_facts() -> dict:
    count = ('count', ('',))
    pot = ('protons_on_target', ('10^20 POT',))
    split = ('mass_squared', ('10^-3 eV^2',))
    number = ('fraction', ('',))
    out = {'fermi_constant': ('fermi_coupling', ('GeV^-2',)), 'hbar_c': ('hbar_c', ('MeV fm',)),
           'atomic_mass_unit': ('mass', ('kg',)), 'rock_z_over_a': ('charge_per_mass', ('mol/g',))}
    for x in ('t2k', 'nova'):
        out.update({f'{x}_baseline': ('length', ('km',)), f'{x}_energy': ('energy', ('GeV',)),
                    f'{x}_density': ('density', ('g/cm^3',)), f'{x}_sin2_theta12': number,
                    f'{x}_dm2_21': ('mass_squared', ('10^-5 eV^2',))})
        for mode in _CP_MODES:
            out[f'{x}_pot_{mode}'] = pot
            out[f'{x}_observed_{mode}'] = count
    out.update({'t2k_sin2_theta23': number, 't2k_sin2_theta13': ('fraction', ('10^-2',)),
                't2k_dm2_32_no': split, 't2k_dm2_31_io_abs': split, 'nova_sin2_theta13': number})
    # The point at which T2K's 2021 table of right-sign and wrong-sign events was computed.
    out.update({'t2k_2021_delta': ('phase', ('rad',)), 't2k_2021_dm2_32': split,
                't2k_2021_dm2_21': ('mass_squared', ('10^-5 eV^2',)),
                **{f't2k_2021_sin2_theta{angle}': number for angle in (12, 13, 23)}})
    for mode in _CP_MODES:
        out[f't2k_pot_2021_{mode}'] = pot
        out[f't2k_systematic_{mode}'] = ('fraction', ('%',))
        for part in ('numu_cc', 'nue_cc', 'nc', 'mu_to_e', 'mubar_to_ebar'):
            out[f't2k_{mode}_{part}'] = count
        for phase in _CP_PHASES:
            out[f't2k_predicted_{mode}_{phase}'] = count
            out[f't2k_predicted_2021_{mode}_{phase}'] = count
        for part in ('signal', 'background', 'wrong_sign', 'predicted'):
            out[f'nova_{part}_{mode}'] = count
    for fit in ('no_uo', 'no_lo', 'io_uo', 'io_lo'):
        out.update({f'nova_{fit}_dm2_32': split, f'nova_{fit}_sin2_theta23': number,
                    f'nova_{fit}_delta_over_pi': number})
    return out


CP_COUNTS_FACTS = _cp_facts()


def _is_cp_counts(record: dict) -> bool:
    return record.get('type') == 'cp_counts_facts'


def _cp_counts(record: dict) -> _Reader:
    """The findings about `cp-counts.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    facts, refs = record.get('facts'), record.get('references')
    if record.get('schema') != SCHEMA or record.get('slug') != CP_SLUG or not isinstance(refs, dict) \
            or not isinstance(facts, dict) or set(facts) != set(CP_COUNTS_FACTS):
        missing = sorted(set(CP_COUNTS_FACTS) ^ set(facts if isinstance(facts, dict) else ()))
        reader.error('model-type', (), 'the event-count file needs `schema`, `slug` "cp-counts", `references` '
                     f'and exactly its `facts`; missing or unknown: {", ".join(missing[:5]) or "none"}')
        return reader
    values = {}
    for key, (dimension, units) in CP_COUNTS_FACTS.items():
        # A mass splitting is negative in the inverted ordering; so may a phase be.
        values[key] = reader.value(facts[key], ('facts', key), dimension, units,
                                   position=dimension in ('mass_squared', 'phase'))
        for source in (facts[key].get('sources') or () if isinstance(facts[key], dict) else ()):
            if not _text(refs.get(source)):
                reader.error('model-type', ('references',), f'`references` needs the paper behind {source}')
    if any(v is None for v in values.values()):
        return reader
    for mode in _CP_MODES:
        # NOvA's Table II prints signal, background and their sum, each to one decimal.
        total = values[f'nova_signal_{mode}'] + values[f'nova_background_{mode}']
        if abs(total - values[f'nova_predicted_{mode}']) > 0.05:
            reader.error('model-dimension', ('facts', f'nova_predicted_{mode}'),
                         'signal and background must add to the best-fit count')
        if values[f'nova_wrong_sign_{mode}'] >= values[f'nova_background_{mode}']:
            reader.error('model-dimension', ('facts', f'nova_wrong_sign_{mode}'),
                         'the wrong-sign events are part of the background')
    return reader


# ---------------------------------------------------------------------------
# One sterile neutrino, three kinds of experiment (views/sterile-consistency-model.js), A62
# ---------------------------------------------------------------------------

STERILE_SLUG = 'sterile-consistency'
STERILE_PLOT = 'sterile-neutrinos'
STERILE_FITS = {'appearance': ('dm2', 'sin22_mue'), 'nue_disappearance': ('dm2', 'ue4'),
                'global': ('dm2', 'ue4', 'um4')}
STERILE_VARIABLES = {'sin2_24': r'θ24', 'um4': r'U.{0,8}4'}   # what the quote must name


def _is_sterile(record: dict) -> bool:
    return record.get('type') == 'sterile_facts'


def _sterile_printed(value: float, quote: Any) -> bool:
    """The number stands in the quote, whole, as `0.559` or as `6.31 × 10−3`."""
    text = _text(quote)
    found = [float(a) * 10.0 ** -int(b) for a, b in re.findall(r'(\d+(?:\.\d+)?)\s*×\s*10\s*[−-](\d+)', text)]
    found += [float(n) for n in re.findall(r'(?<![\d.])\d+(?:\.\d+)?(?![\d]|\.\d)', text)]
    return any(math.isclose(value, n, rel_tol=1e-9) for n in found)


def _sterile(record: dict, atlas) -> _Reader:
    """The findings about `sterile-consistency.json`, in a reader that reads no detector. The
    drawn lines themselves are the sterile plot's measurement records, checked as those."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    formulae, fits = record.get('formulae'), record.get('best_fits')
    tension, rows = record.get('tension'), record.get('pg_rows')
    combined, muon = record.get('combined'), record.get('muon_variables')
    if record.get('schema') != SCHEMA or record.get('slug') != STERILE_SLUG or record.get('plot') != STERILE_PLOT \
            or not isinstance(formulae, dict) or set(formulae) != {'appearance', 'disappearance', 'mixing'} \
            or not isinstance(fits, dict) or set(fits) != set(STERILE_FITS) \
            or not isinstance(tension, dict) or set(tension) != {'p_value', 'sigma'} \
            or not isinstance(rows, list) or not rows or not isinstance(muon, list) or not muon \
            or not isinstance(combined, dict) or not isinstance(combined.get('statements'), list) \
            or not isinstance(combined.get('experiments'), list) or not isinstance(record.get('compare_points'), list):
        reader.error('model-type', (), 'the sterile file needs `schema`, `slug` "sterile-consistency", `plot` '
                     '"sterile-neutrinos", `formulae`, `best_fits`, `tension`, `pg_rows`, `combined`, '
                     '`muon_variables` and `compare_points`')
        return reader

    def quantity(node, tokens, unit):
        if not reader.cited(node, tokens):
            return
        value = node.get('value')
        if not (_number(value) and value > 0) or node.get('unit') != unit or not _text(node.get('display')):
            reader.error('model-dimension', tokens, f'a positive `value` in unit {unit!r} with its `display`')
        elif not _sterile_printed(value, node.get('quote')):
            reader.error('model-quote', tokens, f'the quote does not print the value {value!r}')

    points = {}
    for measurement in atlas.measurements.values():
        if measurement.get('plot') == STERILE_PLOT:
            for point in measurement.get('points') or []:
                points[f'{measurement.get("slug")}#{point.get("key")}'] = point
    for key, node in formulae.items():
        reader.cited(node, ('formulae', key))
    for key, names in STERILE_FITS.items():
        for name in names:
            quantity((fits[key] or {}).get(name), ('best_fits', key, name), 'eV^2' if name == 'dm2' else '')
    for key, node in tension.items():
        quantity(node, ('tension', key), '')
    for n, row in enumerate(rows):
        quantity(row, ('pg_rows', n), '')
    for n, statement in enumerate(combined['statements']):
        quantity(statement, ('combined', 'statements', n), 'eV^2')
        region = points.get((statement or {}).get('region'))
        if not region or not region.get('allowed') or not _text(statement.get('level')):
            reader.error('model-type', ('combined', 'statements', n), 'needs a `level` and a `region` that is '
                         'an allowed region of the sterile plot')
    for n, key in enumerate(record['compare_points']):
        if (points.get(key) or {}).get('kind') != 'best_fit':
            reader.error('model-type', ('compare_points', n), f'{key!r} is not a best fit of the sterile plot')
    listed = set()
    for n, node in enumerate(muon):
        tokens = ('muon_variables', n)
        if not reader.cited(node, tokens):
            continue
        key, variable = node.get('point'), node.get('variable')
        if (points.get(key) or {}).get('panel') != 'muon' or key in listed:
            reader.error('model-type', tokens, f'{key!r} is not a muon point of the sterile plot, listed once')
        listed.add(key)
        if variable not in STERILE_VARIABLES:
            reader.error('model-type', tokens, '`variable` is one of ' + ', '.join(STERILE_VARIABLES))
        elif not re.search(STERILE_VARIABLES[variable], _text(node.get('quote'))):
            reader.error('model-quote', tokens, f'the quote does not name the variable {variable!r}')
    for key, point in sorted(points.items()):
        if point.get('panel') == 'muon' and point.get('draw') is not False and point.get('kind') != 'best_fit' \
                and key not in listed:
            reader.warn('model-type', ('muon_variables',), f'{key} is drawn on the muon panel and its variable '
                        'is not listed: the tool will not judge it')
    return reader


# ---------------------------------------------------------------------------
# The four knobs of a neutron EDM search (A65, views/neutron-edm-model.js)
# ---------------------------------------------------------------------------

NEDM_SLUG = 'neutron-edm'
_EDM = ('edm', ('10^-26 e cm',))
_FIELD = ('electric_field', ('kV/cm',))
_SECONDS = ('time', ('s',))
_NUMBER = ('count', ('',))
_SHARE = ('fraction', ('',))
NEDM_FACTS = {
    'hbar': ('action', ('eV s',)), 'delta_chi2_90': ('number', ('',)),
    **{f'{x}_{name}': kind for x in ('psi', 'n2', 'nedm16') for name, kind in
       (('field', _FIELD), ('time', _SECONDS), ('visibility', _SHARE), ('neutrons', _NUMBER))},
    'psi_cycles': _NUMBER, 'psi_stat': _EDM, 'psi_sys': _EDM, 'psi_limit': _EDM,
    'psi_fit_error_1': _EDM, 'psi_fit_error_2': _EDM,
    'psi_pulse_time': _SECONDS, 'psi_linewidth': ('frequency', ('mHz',)),
    'psi_zero_field_cycles': _NUMBER, 'psi_field_cycles': _NUMBER, 'working_point_loss': ('percent', ('%',)),
    'n2_days': _NUMBER, 'n2_sigma_day': _EDM, 'n2_sigma_final': _EDM, 'n2_sigma_frequency': ('frequency', ('uHz',)),
    'nedm16_sigma_day': _EDM, 'nedm16_sigma_frequency': ('frequency', ('uHz',)),
    'dead_time': _SECONDS, 'storage_tau_fast': _SECONDS, 'storage_tau_slow': _SECONDS,
    'field_tested': _FIELD, 'visibility_initial': _SHARE,
    'ill2006_limit': _EDM, 'ill2015_limit': _EDM,
}


def _is_nedm(record: dict) -> bool:
    return record.get('type') == 'neutron_edm_facts'


def _nedm(record: dict) -> _Reader:
    """The findings about `neutron-edm.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    facts, refs = record.get('facts'), record.get('references')
    if record.get('schema') != SCHEMA or record.get('slug') != NEDM_SLUG or not isinstance(refs, dict) \
            or not isinstance(facts, dict) or set(facts) != set(NEDM_FACTS):
        missing = sorted(set(NEDM_FACTS) ^ set(facts if isinstance(facts, dict) else ()))
        reader.error('model-type', (), 'the neutron EDM file needs `schema`, `slug` "neutron-edm", `references` '
                     f'and exactly its `facts`; missing or unknown: {", ".join(missing[:5]) or "none"}')
        return reader
    v = {}
    for key, (dimension, units) in NEDM_FACTS.items():
        v[key] = reader.value(facts[key], ('facts', key), dimension, units)
        for source in (facts[key].get('sources') or () if isinstance(facts[key], dict) else ()):
            if not _text(refs.get(source)):
                reader.error('model-type', ('references',), f'`references` needs the paper behind {source}')
    if any(value is None for value in v.values()):
        return reader
    for key in ('psi_visibility', 'n2_visibility', 'nedm16_visibility', 'visibility_initial'):
        if v[key] > 1:
            reader.error('model-dimension', ('facts', key), 'a visibility is at most 1')
    # Two numbers the paper prints follow from others it prints.
    limit = math.sqrt(v['delta_chi2_90']) * math.hypot(v['psi_stat'], v['psi_sys'])
    if abs(limit - v['psi_limit']) > 0.05:
        reader.error('model-dimension', ('facts', 'psi_limit'), f'the errors give a 90% limit of {limit:.2f}')
    width = 1000 / (2 * v['psi_time'] + 8 * v['psi_pulse_time'] / math.pi)
    if abs(width - v['psi_linewidth']) > 0.05:
        reader.error('model-dimension', ('facts', 'psi_linewidth'), f'the times give a width of {width:.2f} mHz')
    if v['storage_tau_fast'] >= v['storage_tau_slow']:
        reader.error('model-dimension', ('facts', 'storage_tau_fast'), 'the fast loss time is the shorter one')
    return reader


# ---------------------------------------------------------------------------
# Kaon or pion by timing (A66, views/time-of-flight-model.js): masses, lifetimes, timing layers
# ---------------------------------------------------------------------------

TOF_SLUG = 'time-of-flight'
_TOF_MOMENTUM = ('momentum', ('GeV/c',))
_TOF_PS = ('time', ('ps',))
TOF_FACTS = {
    'speed_of_light': ('speed', ('m/s',)), 'identified_sigma': ('count', ('',)),
    **{f'mass_{x}': ('mass_energy', ('MeV/c^2',)) for x in ('pion', 'kaon', 'proton')},
    'lifetime_pion': ('time', ('s',)), 'lifetime_kaon': ('time', ('s',)),
    'alice_path': ('length', ('m',)), 'alice_field': ('magnetic_field', ('T',)),
    'alice_resolution_run1': _TOF_PS, 'alice_resolution_run2': _TOF_PS,
    **{f'alice_reach_{pair}_{run}': _TOF_MOMENTUM for pair in ('pik', 'kp') for run in ('run1', 'run2')},
    'alice_three_sigma_pt_pik': _TOF_MOMENTUM, 'alice_three_sigma_pt_kp': _TOF_MOMENTUM,
    'alice_curl_pt': _TOF_MOMENTUM,
    'star_path': ('length', ('cm',)), 'star_resolution': _TOF_PS,
    'star_reach_pik': _TOF_MOMENTUM, 'star_reach_kp': _TOF_MOMENTUM,
}


def _is_tof(record: dict) -> bool:
    return record.get('type') == 'time_of_flight_facts'


def _tof(record: dict) -> _Reader:
    """The findings about `time-of-flight.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    facts, refs = record.get('facts'), record.get('references')
    if record.get('schema') != SCHEMA or record.get('slug') != TOF_SLUG or not isinstance(refs, dict) \
            or not isinstance(facts, dict) or set(facts) != set(TOF_FACTS):
        missing = sorted(set(TOF_FACTS) ^ set(facts if isinstance(facts, dict) else ()))
        reader.error('model-type', (), 'the timing file needs `schema`, `slug` "time-of-flight", `references` '
                     f'and exactly its `facts`; missing or unknown: {", ".join(missing[:5]) or "none"}')
        return reader
    values = {}
    for key, (dimension, units) in TOF_FACTS.items():
        values[key] = reader.value(facts[key], ('facts', key), dimension, units)
        for source in (facts[key].get('sources') or () if isinstance(facts[key], dict) else ()):
            if not _text(refs.get(source)):
                reader.error('model-type', ('references',), f'`references` needs the paper behind {source}')
    if any(v is None for v in values.values()):
        return reader
    # The pairs are (lighter, heavier): the model takes the time gap in that order.
    if not values['mass_pion'] < values['mass_kaon'] < values['mass_proton']:
        reader.error('model-dimension', ('facts', 'mass_kaon'), 'the masses go pion < kaon < proton')
    return reader


# ---------------------------------------------------------------------------
# The missing solar neutrinos, from three reactions (views/solar-neutrinos-three-model.js), A67
# ---------------------------------------------------------------------------

SOLAR_SLUG = 'solar-neutrinos-three'
SOLAR_FLUX_UNIT = '10^6 cm^-2 s^-1'
# fact -> (dimension, unit, the two-sided errors it must carry)
SOLAR_FACTS = {
    **{key: ('neutrino_flux', SOLAR_FLUX_UNIT, ('stat', 'syst'))
       for key in ('cc', 'es', 'nc', 'electron_flux', 'total_2011')},
    'other_flux': ('neutrino_flux', SOLAR_FLUX_UNIT, ('error',)),
    'ssm_flux': ('neutrino_flux', SOLAR_FLUX_UNIT, ('error',)),
    'significance': ('significance', '', ()), 'es_ratio': ('ratio', '', ()), 'es_ratio_2011': ('ratio', '', ()),
    'survival_2011': ('ratio', '', ('stat', 'syst')),
}
SOLAR_FORMULAE = ('reactions', 'sensitivity', 'elastic', 'electron_cross_sections', 'correlations')


def _is_solar(record: dict) -> bool:
    return record.get('type') == 'solar_facts'


def _solar(record: dict) -> _Reader:
    """The findings about `solar-neutrinos-three.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    facts, formulae = record.get('facts'), record.get('formulae')
    if record.get('schema') != SCHEMA or record.get('slug') != SOLAR_SLUG or record.get('flux_unit') != SOLAR_FLUX_UNIT \
            or not isinstance(facts, dict) or set(facts) != set(SOLAR_FACTS) \
            or not isinstance(formulae, dict) or set(formulae) != set(SOLAR_FORMULAE):
        reader.error('model-type', (), f'the solar file needs `schema`, `slug` "{SOLAR_SLUG}", `flux_unit` '
                     f'"{SOLAR_FLUX_UNIT}", `formulae` {", ".join(SOLAR_FORMULAE)} and `facts` '
                     + ', '.join(SOLAR_FACTS))
        return reader
    for key, (dimension, unit, errors) in SOLAR_FACTS.items():
        tokens, node = ('facts', key), facts[key]
        if not reader.cited(node, tokens):
            continue
        if node.get('dimension') != dimension or node.get('unit') != unit:
            reader.error('model-dimension', tokens, f'`dimension` must be {dimension!r} and `unit` {unit!r}')
        if not _text(node.get('display')):
            reader.error('model-dimension', tokens, 'needs `display`, the value as it is to be shown')
        numbers = [node.get('value')]
        for field in errors:
            pair = node.get(field)
            if not (isinstance(pair, list) and len(pair) == 2):
                reader.error('model-type', (*tokens, field), f'`{field}` is [upper, lower]')
                continue
            numbers += pair
        if not all(_number(v) and v > 0 for v in numbers):
            reader.error('model-dimension', tokens, 'the value and its errors are positive numbers')
            continue
        # Every number stands in the quote as a whole number of its own (5.0 is not found in 5.05).
        printed = {float(t) for t in re.findall(r'\d+(?:\.\d+)?', _text(node.get('quote')))}
        missing = [v for v in numbers if float(v) not in printed]
        if missing:
            reader.error('model-quote', tokens, f'not printed in the quote: {", ".join(map(str, missing))}')
    for key in SOLAR_FORMULAE:
        reader.cited(formulae[key], ('formulae', key))
    return reader


# ---------------------------------------------------------------------------
# Combine the W mass with shared uncertainties (views/combine-model.js, A63): each
# experiment's value, error and proton-structure error per parton set, the correlations,
# and the combinations the paper prints.  Every number is looked for in its quote.
# ---------------------------------------------------------------------------

COMBINE_SLUG = 'combine'
COMBINE_EXPERIMENTS = ('cdf', 'd0', 'atlas', 'lhcb', 'lep')
COMBINE_CORRELATIONS = ('wplus_wminus', 'wplus_lhcb', 'wplus_tevatron', 'wminus_lhcb', 'wminus_tevatron',
                        'lhcb_tevatron')
COMBINE_RULES = ('covariance', 'scale')


def _is_combine(record: dict) -> bool:
    return record.get('type') == 'combine_facts'


def _combine_printed(number: Any, quote: str) -> bool:
    """Whether `number` (in MeV, percent or bare) stands in `quote` as a whole number; a mass
    or an error may be printed in GeV."""
    if not _number(number):
        return False
    forms = {f'{number:g}', f'{number:.1f}'} | ({f'{number / 1000:.3f}'} if number >= 10 else set())
    return any(re.search(rf'(?<![\d.]){re.escape(form)}(?!\d|\.\d)', quote) for form in forms)


def _combine(record: dict, measurements: dict) -> _Reader:
    """The findings about `combine.json`."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    sets, experiments = record.get('pdf_sets'), record.get('experiments')
    shapes = {'values': dict, 'pdf_errors': dict, 'correlations': dict, 'published': list, 'rules': list}
    if record.get('schema') != SCHEMA or record.get('slug') != COMBINE_SLUG or record.get('unit') != 'MeV' \
            or not isinstance(sets, list) or not sets or record.get('default_set') not in sets \
            or not isinstance(experiments, list) \
            or [e.get('id') for e in experiments if isinstance(e, dict)] != list(COMBINE_EXPERIMENTS) \
            or not all(isinstance(record.get(key), kind) for key, kind in shapes.items()) \
            or [r.get('id') for r in record['rules'] if isinstance(r, dict)] != list(COMBINE_RULES):
        reader.error('model-type', (), 'the combine file needs `schema`, `slug` "combine", `unit` "MeV", `pdf_sets`, '
                     '`default_set`, `experiments` ' + ', '.join(COMBINE_EXPERIMENTS) + ', '
                     + ', '.join(shapes) + ' with the rules ' + ', '.join(COMBINE_RULES))
        return reader

    def numbers(node, tokens, keys, *, positive=()):
        if not reader.cited(node, tokens):
            return
        for key in keys:
            found = node.get(key)
            for n, number in enumerate(found if isinstance(found, list) else [found]):
                if not _combine_printed(number, _text(node.get('quote'))):
                    reader.error('model-quote', (*tokens, key), f'{number!r} is not printed in the quote')
                elif key in positive and not number > 0:
                    reader.error('model-dimension', (*tokens, key), 'an uncertainty is a positive number')

    drawn = {f'{slug}#{p.get("key")}' for slug, row in measurements.items() for p in row.get('points') or []}
    for n, experiment in enumerate(experiments):
        if experiment.get('measurement') not in drawn:
            reader.error('model-type', ('experiments', n), f'no measurement draws a point '
                         f'`{experiment.get("measurement")}`')
        name = experiment['id']
        rows = record['values'].get(name)
        for pdf_set in (['all'] if name == 'lep' else sets):
            node = (rows or {}).get(pdf_set)
            numbers(node, ('values', name, pdf_set), ('value', 'error'), positive=('value', 'error'))
    for pdf_set in sets:
        tokens = ('pdf_errors', pdf_set)
        node = record['pdf_errors'].get(pdf_set)
        numbers(node, tokens, COMBINE_EXPERIMENTS[:-1], positive=COMBINE_EXPERIMENTS[:-1])
        for name in COMBINE_EXPERIMENTS[:-1]:  # a part is no larger than the whole
            whole = (record['values'].get(name) or {}).get(pdf_set)
            part = node.get(name) if isinstance(node, dict) else None
            if _number(part) and isinstance(whole, dict) and _number(whole.get('error')) and part >= whole['error']:
                reader.error('model-dimension', (*tokens, name), 'the proton-structure error is part of the total '
                             'error and must be smaller than it')
        tokens = ('correlations', pdf_set)
        node = record['correlations'].get(pdf_set)
        # The six numbers are printed inside a picture, so the quote is the figure's caption.
        if reader.cited(node, tokens):
            if node.get('read_from') != 'picture':
                reader.error('model-quote', tokens, '`read_from` must say the numbers were read from a "picture"')
            for key in COMBINE_CORRELATIONS:
                if not (_number(node.get(key)) and -1 <= node[key] <= 1):
                    reader.error('model-dimension', (*tokens, key), 'a correlation is a number from -1 to 1')
    for key, value in (('within_tevatron', 1), ('lep_uncorrelated', 0)):
        node = record.get(key)
        if reader.cited(node, (key,)) and node.get('value') != value:
            reader.error('model-dimension', (key, 'value'), f'the model builds this correlation as {value}')
    numbers(record.get('abstract_without_cdf'), ('abstract_without_cdf',), ('p',))
    for n, case in enumerate(record['published']):
        tokens = ('published', n)
        members = case.get('experiments') if isinstance(case, dict) else None
        if not members or not set(members) <= set(COMBINE_EXPERIMENTS) or not all(
                _text(case.get(key)) for key in ('id', 'label', 'table')):
            reader.error('model-type', tokens, 'a published combination needs `id`, `label`, `table` and `experiments`')
            continue
        for pdf_set in sets:
            numbers((case.get('rows') or {}).get(pdf_set), (*tokens, 'rows', pdf_set),
                    ('value', 'error', 'pdf', 'chi2', 'p'), positive=('error',))
        for name in members:
            node = (case.get('weights') or {}).get(name)
            numbers(node, (*tokens, 'weights', name), ('values',))
            if isinstance(node, dict) and len(node.get('values') or []) != len(sets):
                reader.error('model-type', (*tokens, 'weights', name), 'one weight for each parton set')
    for n, rule in enumerate(record['rules']):
        reader.cited(rule, ('rules', n))
        if not _text(rule.get('title')) or not _text(rule.get('formula')):
            reader.error('model-type', ('rules', n), 'a rule needs `title` and `formula`')
    return reader


# ---------------------------------------------------------------------------
# The highest-energy cosmic rays (A64, views/cosmic-ray-count-model.js): spectrum, exposure and arrays
# ---------------------------------------------------------------------------

CR_SLUG = 'cosmic-ray-count'


def _cr_facts() -> dict:
    number = ('number', ('',))
    count = ('count', ('',))
    energy = ('energy', ('eV',))
    area = ('area', ('km^2',))
    angle = ('angle', ('deg',))
    time = ('time', ('yr',))
    percent = ('fraction', ('%',))
    aperture = ('aperture', ('km^2 sr',))
    exposure = ('uhecr_exposure', ('km^2 sr yr',))
    out = {'spectrum_j0': ('flux_normalisation', ('km^-2 sr^-1 yr^-1 eV^-1',)), 'spectrum_width': number,
           'spectrum_reference_energy': energy, 'fit_first_edge': energy, 'bin_width': number,
           'auger_area': area, 'auger_theta_max': angle, 'auger_threshold': energy, 'auger_efficiency': percent,
           'auger_cell_area': area, 'auger_cell_aperture': aperture,
           'auger_exposure': exposure, 'auger_exposure_uncertainty': exposure,
           'auger_intensity_above_5e19': ('integral_intensity', ('km^-2 sr^-1 yr^-1',)),
           'ta_area': area, 'ta_theta_max': angle, 'ta_threshold': energy, 'ta_aperture': aperture,
           'ta_years': time, 'ta_duty': percent, 'tax4_area': area,
           'gcos_area': area, 'gcos_sites': count, 'gcos_threshold': energy,
           'gcos_years': time, 'gcos_auger_years': time,
           'grand10k_area': area, 'grand200k_area': area, 'grand_theta_min': angle, 'grand_theta_max': angle,
           'grand_aperture': aperture, 'grand_exposure_5yr': exposure}
    out.update({f'spectrum_gamma{i}': number for i in (1, 2, 3, 4)})
    out.update({f'spectrum_{e}': energy for e in ('e12', 'e23', 'e34')})
    out.update({k: count for k in ('auger_events', 'auger_events_unfolded', 'auger_events_above_1e19',
                                   'auger_raw_above_5e19', 'auger_unfolded_above_5e19',
                                   'auger_raw_above_1e20', 'auger_unfolded_above_1e20')})
    out.update({k: percent for k in ('correction_lowest', 'correction_highest', 'energy_scale_uncertainty',
                                     'flux_uncertainty_highest')})
    return out


CR_COUNT_FACTS = _cr_facts()


def _is_cr_count(record: dict) -> bool:
    return record.get('type') == 'cosmic_ray_count_facts'


def _cr_count(record: dict, lookup=None) -> _Reader:
    """The findings about `cosmic-ray-count.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    facts, refs, bins = record.get('facts'), record.get('references'), record.get('bins')
    presets, levels = record.get('presets'), (record.get('conventions') or {}).get('sigma_levels')
    if record.get('schema') != SCHEMA or record.get('slug') != CR_SLUG or not isinstance(refs, dict) \
            or not isinstance(bins, list) or not bins or not isinstance(presets, list) or not presets \
            or not levels or not all(_number(z) and z > 0 for z in levels) \
            or not isinstance(facts, dict) or set(facts) != set(CR_COUNT_FACTS):
        missing = sorted(set(CR_COUNT_FACTS) ^ set(facts if isinstance(facts, dict) else ()))
        reader.error('model-type', (), 'the cosmic-ray file needs `schema`, `slug` "cosmic-ray-count", `references`, '
                     '`bins`, `presets`, `conventions.sigma_levels` and exactly its `facts`; missing or unknown: '
                     f'{", ".join(missing[:5]) or "none"}')
        return reader

    def referenced(node):
        for source in (node.get('sources') or () if isinstance(node, dict) else ()):
            if not _text(refs.get(source)):
                reader.error('model-type', ('references',), f'`references` needs the paper behind {source}')

    values = {}
    for key, (dimension, units) in CR_COUNT_FACTS.items():
        values[key] = reader.value(facts[key], ('facts', key), dimension, units)
        referenced(facts[key])
    totals = {'events': 0, 'events_unfolded': 0}
    for n, row in enumerate(bins):
        if not reader.cited(row, ('bins', n)):
            continue
        referenced(row)
        for key in totals:
            v = row.get(key)
            if not (isinstance(v, int) and v >= 0) or str(v) not in _text(row.get('quote')).split():
                reader.error('model-quote', ('bins', n, key), 'a bin\'s count is a whole number printed in its quote')
            else:
                totals[key] += v
    if any(v is None for v in values.values()):
        return reader
    first = math.log10(values['fit_first_edge']) + values['bin_width'] / 2
    for n, row in enumerate(bins):
        centre = row.get('log10_centre') if isinstance(row, dict) else None
        if not _number(centre) or abs(centre - first - n * values['bin_width']) > 1e-6:
            reader.error('model-dimension', ('bins', n, 'log10_centre'), 'the bins run on from the first edge')
    for key, total in (('events', values['auger_events']), ('events_unfolded', values['auger_events_unfolded'])):
        if totals[key] != total:
            reader.error('model-dimension', ('bins',), f'the bins\' `{key}` add to {totals[key]}, not {total:g}')
    if not values['spectrum_e12'] < values['spectrum_e23'] < values['spectrum_e34']:
        reader.error('model-dimension', ('facts', 'spectrum_e23'), 'the three breaks must be in order')
    for n, preset in enumerate(presets):
        keys = [preset.get(k) for k in ('area', 'theta', 'energy')]
        keys += [preset.get('years_from_exposure')] if 'years_from_exposure' in preset else [preset.get('years')]
        keys += [preset['duty']] if 'duty' in preset else []
        if not all(_text(preset.get(k)) for k in ('id', 'name')) or any(k not in facts for k in keys):
            reader.error('model-type', ('presets', n), 'a preset needs `id`, `name` and fact keys for its inputs')
        site = preset.get('site')
        if site is not None and lookup is not None and not (str(site).startswith('site:') and lookup(site)):
            reader.error('model-type', ('presets', n, 'site'), f'no site record {site!r}')
    return reader


# ---------------------------------------------------------------------------
# What validate.py, build.py and pages.py call
# ---------------------------------------------------------------------------

def _is_waypoints(record: dict) -> bool:
    return record.get('type') == 'flux_waypoints'


def _stops(record: dict, lookup) -> tuple[_Reader, dict]:
    """A34: `powers-of-ten.json`, read by scale_stops.py with a reader of no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    return reader, scale_stops.read(reader, record, lookup, SCHEMA, EARTH_RADIUS_M)


def _frontier(record: dict, atlas) -> _Reader:
    """A46: `frontier.json`, read by frontier.py with a reader of no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    frontier.read(reader, record, atlas, SCHEMA)
    return reader


# ---------------------------------------------------------------------------
# The seminar kit's ready-made kits (views/kit.js): lists of addresses, no numbers
# ---------------------------------------------------------------------------

KITS_SLUG = 'seminar-kits'
KIT_ID = re.compile(r'[a-z0-9-]+')


def _is_kits(record: dict) -> bool:
    return record.get('type') == 'seminar_kits'


def _kit_item(atlas, address: str) -> bool:
    """Whether an address a ready-made kit lists has something behind it."""
    parts = str(address).split('/')
    if parts[:2] == ['view', 'plot'] and len(parts) in (3, 4):
        plot = atlas.plots.get(parts[2])
        return plot is not None and (len(parts) == 3 or parts[3] in {p.get('id') for p in plot.get('panels', [])})
    if parts[:2] == ['view', 'model'] and len(parts) == 3:
        return atlas.get(f'detector:{parts[2]}') is not None and parts[2] in atlas.models
    if parts[:2] == ['view', 'compare'] and len(parts) == 3:
        slugs = parts[2].split(',')
        return 2 <= len(set(slugs)) == len(slugs) <= 4 and all(atlas.get(f'experiment:{s}') for s in slugs)
    if parts[0] in ('result', 'document') and len(parts) == 2:
        return atlas.get(f'{parts[0]}:{parts[1]}') is not None
    return False


def _kits(atlas, record: dict) -> _Reader:
    """The findings about `seminar-kits.json`, in a reader that reads no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    kits = record.get('kits')
    if record.get('schema') != SCHEMA or record.get('slug') != KITS_SLUG \
            or not isinstance(kits, list) or not kits or not all(isinstance(k, dict) for k in kits):
        reader.error('model-type', (), 'the kit file needs `schema`, `slug` "seminar-kits" and `kits`')
        return reader
    seen = set()
    for index, kit in enumerate(kits):
        tokens = ('kits', index)
        ident, items = str(kit.get('id') or ''), kit.get('items')
        if not KIT_ID.fullmatch(ident) or ident in seen or not _text(kit.get('title')) or not _text(kit.get('lede')) \
                or not isinstance(items, list) or not items or len(set(map(str, items))) != len(items):
            reader.error('model-type', tokens, 'a kit needs its own `id`, a `title`, a `lede` and distinct `items`')
            continue
        seen.add(ident)
        for n, address in enumerate(items):
            if not _kit_item(atlas, address):
                reader.error('model-kit-item', (*tokens, 'items', n), f'nothing in the Atlas is at "{address}"')
        if not any(str(a).startswith('view/plot/') for a in items):
            reader.error('model-kit-item', tokens, 'a ready-made kit is for a topic that has a plot')
    return reader


def _baselines(record: dict, lookup) -> _Reader:
    """A44: `baseline-map.json`, read by baseline_map.py with a reader of no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    baseline_map.read(reader, record, lookup, SCHEMA, schema.UNITS['length'])
    return reader


def _recoils(record: dict, curves: dict) -> _Reader:
    """A56: `recoils.json`, read by recoil_facts.py with a reader of no detector."""
    reader = _Reader.__new__(_Reader)
    reader.problems, reader.sourced = [], []
    recoil_facts.read(reader, record, curves, SCHEMA)
    return reader


def _read(atlas, slug: str) -> _Reader:
    record = atlas.models[slug]
    if frontier.is_frontier(record):                                 # A46
        return _frontier(record, atlas)
    if _is_kits(record):
        return _kits(atlas, record)
    if baseline_map.is_map(record):                                  # A44
        return _baselines(record, atlas.get)
    if scale_stops.is_stops(record):                                 # A34
        return _stops(record, atlas.get)[0]
    if recoil_facts.is_recoils(record):                              # A56
        return _recoils(record, atlas.limits)
    if _is_waypoints(record):
        return _waypoints(record)
    if _is_ride_facts(record):
        return _ride_facts(record)
    if _is_discovery(record):
        return _discovery(record)
    if _is_bend(record):                                             # A43
        return _bend(record, atlas.models)[0]
    if _is_decay(record):
        return _decay(record)
    if _is_supernova(record):
        return _supernova(record, atlas.get)
    if _is_one_second(record):
        return _one_second(record)
    if _is_budget(record):                                           # A45
        return _budget(record, atlas)
    if _is_find(record):
        return _find(record)
    if _is_limit(record):
        return _limit(record, atlas.measurements)
    if _is_agree(record):
        return _agree(record, atlas.measurements)
    if _is_fire_response(record):
        return _fire_response(record, atlas.models)
    if _is_near_far(record):                                         # A57
        return _near_far(record)
    if _is_z_peak(record):                                           # A53
        return _z_peak(record)
    if _is_half_life(record):
        return _half_life(record, atlas.measurements)
    if _is_wiggle(record):                                           # A54
        return _wiggle(record)
    if _is_tritium(record):                                          # A58
        return _tritium(record)
    if _is_reach(record):                                            # A51
        return _reach(record, atlas.measurements)
    if _is_counts(record):
        return _counts(record, atlas)
    if _is_flavour(record):                                          # A60
        return _flavour(record)
    if _is_g2(record):                                               # A55
        return _g2(record)
    if _is_cp_counts(record):                                        # A61
        return _cp_counts(record)
    if _is_sterile(record):                                          # A62
        return _sterile(record, atlas)
    if _is_nedm(record):                                             # A65
        return _nedm(record)
    if _is_tof(record):                                              # A66
        return _tof(record)
    if _is_solar(record):                                            # A67
        return _solar(record)
    if _is_combine(record):
        return _combine(record, atlas.measurements)
    if _is_cr_count(record):                                         # A64
        return _cr_count(record, atlas.get)
    if _is_fire_filter(record):
        return _fire_filter(record, atlas.models)
    return _Reader(record, atlas.get(f'detector:{slug}'), slug, atlas.get)


def _solid_outline(draws: str | None, geom: dict) -> bool:
    """An outline that is one filled solid: there is no inside to cut open or to walk into."""
    if draws not in ('whole', 'outer_structure'):
        return False
    if geom['kind'] == 'box':
        return not geom.get('wall')
    return geom['kind'] in ('tube', 'sphere') and not geom.get('closed') and not geom.get('r0', 0) > 0


def page_title(name: str, row: dict) -> str:
    """A model page's title (views/model-rows.js pageName; a test compares)."""
    if row.get('solid_outline'):
        return f'{name}, its outline'
    tail = {'part': 'one part of it', 'main_volume': 'its main sensitive volume'}.get(row.get('draws'), 'inside and out')
    return f'{name}, {tail}'


def resolve(record: dict, detector: dict | None, lookup=None) -> dict:
    """The built model, in metres.  `lookup` gives the geometry record of an id, for
    `positions_from`.  Raises `ModelError` on the first error."""
    slug = str(record.get('slug'))
    reader = _Reader(record, detector, slug, lookup)
    for rule, tokens, message, level in reader.problems:
        if level == 'error':
            raise ModelError(rule, f'{slug}#/{"/".join(str(t) for t in tokens)}', message)
    return reader.bundle


def check(ctx):
    """The validator's findings about `ctx.atlas.models`.

    `ctx` is the validator's context: `ctx.atlas`, `ctx.build_date`, `ctx.source(id)`,
    `ctx.finding(rule, path, tokens, message, level=, entity_id=)` and
    `ctx.provenance(path, tokens, node)`, the rules every sourced value obeys."""
    for slug in sorted(ctx.atlas.models):
        path = f'models/{slug}.json'
        reader = _read(ctx.atlas, slug)
        for rule, tokens, message, level in reader.problems:
            yield ctx.finding(rule, path, tokens, message, level=level)
        for tokens, node in reader.sourced:
            yield from ctx.provenance(path, tokens, node)


#: The records that are not detector models and travel to the page as written.
_AS_WRITTEN = (
    _is_waypoints,
    _is_ride_facts,
    _is_discovery,
    _is_decay,
    _is_one_second,
    _is_budget,
    _is_find,
    _is_agree,
    frontier.is_frontier,
    _is_kits,
    _is_fire_response,
    baseline_map.is_map,
    _is_near_far,
    _is_z_peak,
    _is_half_life,
    _is_wiggle,
    _is_tritium,
    _is_reach,
    _is_counts,
    _is_flavour,
    _is_g2,
    _is_cp_counts,
    _is_sterile,
    _is_nedm,
    _is_tof,
    _is_solar,
    _is_combine,
    _is_cr_count,
    _is_fire_filter,
)


def build_bundles(atlas) -> dict[str, dict]:
    """Bundle path (`models/<slug>.json`, `models/index.json`) -> bundle.  Each bundle
    carries `'version': ''`, which the build fills in."""
    files: dict[str, dict] = {}
    index: dict[str, dict] = {}
    for slug in sorted(atlas.models):
        record = atlas.models[slug]
        if any(test(record) for test in _AS_WRITTEN):
            reader = _read(atlas, slug)
            if reader.failed:
                rule, tokens, message, _ = reader.problems[0]
                raise ModelError(rule, f'{slug}#/{"/".join(map(str, tokens))}', message)
            files[f'models/{slug}.json'] = (frontier.build(record, atlas) if frontier.is_frontier(record)     # A46
                                            else {**record, 'version': ''})
            continue
        if _is_bend(record):                                         # A43
            reader, built = _bend(record, atlas.models)
            if reader.failed:
                rule, tokens, message, _ = reader.problems[0]
                raise ModelError(rule, f'{slug}#/{"/".join(map(str, tokens))}', message)
            files[f'models/{slug}.json'] = {**built, 'version': ''}
            continue
        if _is_supernova(record):
            reader = _read(atlas, slug)
            if reader.failed:
                rule, tokens, message, _ = reader.problems[0]
                raise ModelError(rule, f'{slug}#/{"/".join(map(str, tokens))}', message)
            # Each detector's place is its site record's, with that record's sources.
            detectors = []
            for detector in record['detectors']:
                point = atlas.get(detector['site_id'])['coordinates']
                detectors.append({**detector, 'place': {k: point[k] for k in ('lat', 'lon', 'quote', 'locator', 'sources')}})
            files[f'models/{slug}.json'] = {**record, 'detectors': detectors, 'version': ''}
            continue
        if _is_limit(record):                                        # A40
            reader = _read(atlas, slug)
            if reader.failed:
                rule, tokens, message, _ = reader.problems[0]
                raise ModelError(rule, f'{slug}#/{"/".join(map(str, tokens))}', message)
            files[f'models/{slug}.json'] = _limit_bundle(record, atlas.measurements)
            continue
        if recoil_facts.is_recoils(record):                          # A56
            reader = _recoils(record, atlas.limits)
            if reader.failed:
                rule, tokens, message, _ = reader.problems[0]
                raise ModelError(rule, f'{slug}#/{"/".join(map(str, tokens))}', message)
            files[recoil_facts.BUNDLE] = recoil_facts.build(record, atlas.limits)
            continue
        if scale_stops.is_stops(record):                             # A34
            reader, values = _stops(record, atlas.get)
            if reader.failed:
                rule, tokens, message, _ = reader.problems[0]
                raise ModelError(rule, f'{slug}#/{"/".join(map(str, tokens))}', message)
            files[scale_stops.BUNDLE] = scale_stops.build(record, values)
            continue
        built = resolve(record, atlas.get(f'detector:{slug}'), atlas.get)
        files[f'models/{slug}.json'] = built
        index[slug] = {
            'name': built['name'], 'template': built['template'], 'level': built['level'],
            'size_text': built['size_text'], 'bounds': built['bounds'], 'layer_count': len(built['layers']),
            'sourced_count': sum(not layer['ghost'] for layer in built['layers']), 'fire': built['fire'],
            **{k: built[k] for k in ('whole_note', 'draws', 'solid_outline') if k in built},
        }
    # A detector with a fire file is offered too, with the page that file drives.
    for record in atlas.models.values():
        if _is_fire_response(record) or _is_fire_filter(record):
            fire = {'ok': True, 'reason': None, 'kind': 'signals' if _is_fire_response(record) else 'filter'}
            index[record['detector']]['fire'] = fire
            files[f"models/{record['detector']}.json"]['fire'] = fire
    if index:
        files['models/index.json'] = {'schema': SCHEMA, 'version': '', 'models': index}
    return files


GALLERY_TITLE = 'Walk-in detectors'
GALLERY_TEXT = 'Turn a detector around. Most can be cut open and walked through. Every one is drawn to scale.'


def pages(bundles: dict[str, dict]) -> dict[str, tuple[str, str]]:
    """Page path (`view/model/<slug>`) -> (title, description), from `build_bundles`;
    nothing until the viewer's route exists."""
    index = bundles.get('models/index.json') if VIEWER_ROUTE_EXISTS else None
    models = (index or {}).get('models') or {}
    out = {f'view/model/{slug}': (page_title(row['name'], row),
                                  ' '.join(filter(None, [
                                      f'{row["size_text"][:1].upper()}{row["size_text"][1:]}.', row.get('whole_note'),
                                      f'{DRAWS_WORDS[row["draws"]]}.' if 'draws' in row else None,
                                      'Turn it and see what is drawn.' if row.get('solid_outline')
                                      else 'Turn it, cut it open and see what each part does.'])))
           for slug, row in sorted(models.items())}
    if out:
        out['view/models'] = (GALLERY_TITLE, GALLERY_TEXT)
    out.update(_fire_pages(models))
    return out


def _fire_pages(models: dict) -> dict[str, tuple[str, str]]:
    """`view/fire` and one `view/fire/<slug>` for each detector "Fire a particle" can use."""
    text = 'Send an electron, photon, muon, pion, neutron or neutrino into {} and see how far it gets.'
    other = 'Send a particle into {} and see what the detector records.'
    named = lambda name: f'the {name}' if name.endswith(('detector', 'array', 'spectrometer')) else name
    words = {'signals': other, 'filter': 'Fire an electron into {} and see whether it gets through to the detector.'}
    out = {f'view/fire/{slug}': (f'Fire a particle in {named(row["name"])}', words.get(row['fire']['kind'], text).format(named(row['name'])))
           for slug, row in sorted(models.items()) if (row.get('fire') or {}).get('ok')}
    if out:
        out['view/fire'] = ('Fire a particle', other.format('a particle detector'))
    return out
