"""The title, description and address of every Atlas page, for link previews and search engines.

The Atlas is drawn in the browser, so a crawler (or the program that draws a preview when
somebody pastes a link) sees only what the server put in the HTML.  Three pieces share this
module:

  * `build_pages()` runs in the bundle build and writes `generated/pages.json`: for every
    page the Atlas has, `path -> [title, description]`.
  * `PageIndex` reads that file in the server and says what an address is.
  * `render()`, `sitemap()` and `robots()` turn it into HTML, XML and text.

The browser sets the same titles as the reader moves about (static/atlas/js/page-title.js);
tests/test_atlas_pages.py runs both and compares them.
"""
from __future__ import annotations

from dataclasses import dataclass
import html
import json
from pathlib import Path
import re
import threading
from typing import Any
import urllib.parse
from xml.sax.saxutils import escape as xml_escape

from . import models, plots

SITE_NAME = 'HEP Atlas'
ATLAS_ROOT = '/atlas'
SHARE_IMAGE = '/atlas/share.jpg'
SHARE_IMAGE_ALT = 'The HEP Atlas globe, with particle-physics laboratories and experiments marked on it'

HOME_TITLE = 'HEP Atlas · Explore facilities, experiments and results'
HOME_TEXT = ('An interactive 3D globe of particle- and astro-physics facilities, experiments, '
             'collaborations and results, each fact with its source. Partial coverage of the field, '
             'not a complete registry.')

#: The lists, which are the globe's address with `?m=`.
LIST_PAGES = {
    'results': ('Results', 'What particle-physics experiments found, landmarks first: the Higgs boson, the top '
                           'quark, neutrino oscillations and hundreds more, each with its paper.'),
    'topic': ('Topics', 'Particle physics by question: neutrino oscillations, dark matter, the Higgs boson and '
                        'more, with the experiments that work on each.'),
    'docs': ('Documents', 'Design reports and detector papers of the facilities and experiments in the Atlas.'),
    'tours': ('Guided tours', 'Short, sourced walks through particle physics on a globe: the Higgs hunt, neutrino '
                              'beams through the Earth, dark matter underground and more.'),
}

#: The figures with an address of their own (static/atlas/js/views/registry.js has the titles).
VIEW_PAGES = {
    'view/underground': ('Going underground', 'Underground laboratories by depth: how rock overhead cuts the '
                                              'cosmic-ray muons that would drown a dark matter or neutrino signal.'),
    'view/energy-frontier': ('The energy frontier', 'Collider and accelerator energies against the year each '
                                                    'machine started, from the 1950s to today.'),
    'view/energy-frontier/collision': ('Collision energies', 'Why colliding two beams reaches far higher energies '
                                                             'than hitting a fixed target: work it out with your own beam energy.'),
    'view/results-story': ('Results as a story', 'Landmark results of particle physics on a timeline, one lane for each topic.'),
    'view/limits/wimp-si': ('WIMP exclusion plot', 'How far dark matter searches have ruled out WIMPs: published '
                                                   'limits from LZ, XENONnT and PandaX-4T on one plot.'),
    'view/activities': ('Things to do', 'Short things to try in the Atlas, such as firing a particle into a '
                                          'detector to see which layer stops it.'),
    'view/sees': ('What the detector sees', 'A made-up particle lights the sensors of a real detector: a ring '
                                              'of light in Super-Kamiokande, or strings in IceCube.'),
    'view/sees/super-kamiokande': ('What Super-Kamiokande sees: a ring of light',
                                   'The ring a made-up muon or electron lights on the wall of Super-Kamiokande.'),
    'view/sees/icecube': ('What IceCube sees: strings lighting up',
                          'A made-up muon track or cascade lights the sensors on IceCube\'s strings in time order.'),
    'view/detector-scale': ('Detector line-up', 'Particle detectors drawn side by side at the same scale, next to a person.'),
    'view/discovery/higgs': ('Watch a discovery grow: the Higgs boson',
                             'Made-up events fill a mass histogram until the bump stands out. See why five sigma takes data.'),
    'view/powers': ('Powers of ten', 'Zoom from a person to the CMS detector, its cavern, the LHC ring and the '
                                     'Earth, every size drawn to scale from a source.'),
    'view/design': ('Design a detector', 'Choose a tracker, a magnet coil, calorimeters and muon chambers, order them, '
                                         'and see which particles the detector can name. A rule-of-thumb drawing.'),
}
#: Views whose argument is free (a set of experiments, a researcher): any argument opens
#: them, and none is a page to list in a search engine.
FREE_VIEWS = {
    'compare': ('Compare experiments', 'Two to four experiments side by side: dates, size, energy, place and people, each with its source.'),
    'person': ('Researcher on the Atlas', 'Where the Atlas places one HEP Graph researcher.'),
    'room': ('Two detectors in one room', 'Two particle detectors side by side at the same scale, with a person, a bus and a building.'),
}
RESULTS_STORY, BEAM_SECTION = 'results-story', 'beam-section'
DEFAULT_SHAFT_SITE = 'snolab-underground-lab'  # views/shaft-model.js DEFAULT_SITE
BEAM_TITLE = 'Beam through the Earth'

#: Bundle table -> route type of the records in atlas.json.
ATLAS_TABLES = {
    'facilities': 'facility', 'experiments': 'experiment', 'collaborations': 'collaboration', 'topics': 'topic',
    'sites': 'site', 'detectors': 'detector', 'accelerators': 'accelerator', 'beamlines': 'beamline',
}
#: Records whose title carries the acronym they are known by. (An institution's acronym is
#: seldom known outside its country, and several share one.)
ACRONYM_TYPES = frozenset({'facility', 'experiment', 'collaboration', 'site', 'detector', 'accelerator', 'beamline'})
KIND_NOUNS = {
    'facility': 'facility', 'experiment': 'experiment', 'collaboration': 'collaboration', 'topic': 'physics topic',
    'site': 'site', 'detector': 'detector', 'accelerator': 'accelerator', 'beamline': 'beamline',
    'institution': 'institution', 'result': 'result', 'document': 'document',
}


# --------------------------------------------------------------------- titles

_SYMBOLS = {
    'alpha': 'α', 'beta': 'β', 'gamma': 'γ', 'delta': 'δ', 'epsilon': 'ε', 'varepsilon': 'ε', 'eta': 'η', 'theta': 'θ',
    'kappa': 'κ', 'lambda': 'λ', 'mu': 'μ', 'nu': 'ν', 'xi': 'ξ', 'pi': 'π', 'rho': 'ρ', 'sigma': 'σ', 'tau': 'τ',
    'phi': 'φ', 'chi': 'χ', 'psi': 'ψ', 'omega': 'ω', 'Upsilon': 'Υ', 'Gamma': 'Γ', 'Delta': 'Δ', 'Lambda': 'Λ', 'Xi': 'Ξ',
    'Sigma': 'Σ', 'Phi': 'Φ', 'Psi': 'Ψ', 'Omega': 'Ω', 'ell': 'ℓ', 'infty': '∞', 'circ': '°', 'prime': '′', 'ast': '∗',
    ',': ' ', ';': ' ', ':': ' ', ' ': ' ', '!': '', '%': '%', '&': '&', '_': '_', '#': '#', '$': '$',
}
_SPACED = {
    'pm': '±', 'mp': '∓', 'times': '×', 'cdot': '·', 'to': '→', 'rightarrow': '→', 'le': '≤', 'leq': '≤', 'ge': '≥',
    'geq': '≥', 'sim': '∼', 'approx': '≈', 'simeq': '≃', 'neq': '≠',
}
_ACCENTS = {'bar': '\u0304', 'overline': '\u0304', 'hat': '\u0302', 'tilde': '\u0303', 'vec': '\u20d7'}
_UPRIGHT = frozenset({'mathrm', 'mathit', 'mathbf', 'mathsf', 'mathcal', 'mathbb', 'text', 'textrm', 'textit',
                      'textbf', 'boldsymbol', 'bm', 'rm', 'it', 'bf', 'left', 'right'})
_SUP = dict(zip('0123456789+−-=()ni*′°', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ⁿⁱ*′°'))
_SUB = dict(zip('0123456789+−-=()aeoxhklmnpstijruv', '₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎ₐₑₒₓₕₖₗₘₙₚₛₜᵢⱼᵣᵤᵥ'))
_HAS_TEX = re.compile(r'\$|\\[A-Za-z%&#_{}\\,;:! |]|[\^_]\{')


def plain_name(text: str) -> str:
    """A name with the TeX of an arXiv title made readable: `C$_3$F$_8$` -> `C₃F₈`.

    The same conversion as tex.js's readableText, for the short formulas titles hold."""
    if not _HAS_TEX.search(text or ''):
        return text or ''
    return re.sub(r'\s+', ' ', _tex(text, False)).strip()


def _tex(source: str, in_math: bool) -> str:
    out: list[str] = []
    i = 0

    def argument(at: int) -> tuple[str, int]:
        while source[at:at + 1] == ' ':
            at += 1
        if source[at:at + 1] == '{':
            depth, end = 1, at + 1
            while end < len(source) and depth:
                depth += {'{': 1, '}': -1}.get(source[end], 0)
                end += 1
            return source[at + 1:end - 1], end
        found = re.match(r'\\(?:[A-Za-z]+|.)|.', source[at:], re.S)
        return (found.group(), at + found.end()) if found else ('', at)

    while i < len(source):
        char = source[i]
        if char == '$':
            in_math = not in_math
            i += 1
        elif char == '\\':
            name = re.match(r'[A-Za-z]+|.?', source[i + 1:], re.S).group()
            i += 1 + len(name)
            if name.isalpha():
                while source[i:i + 1] in (' ', '\n') and source[i:i + 1]:
                    i += 1
            if name in _ACCENTS:
                inner, i = argument(i)
                out.append(''.join(c + _ACCENTS[name] for c in _tex(inner, in_math)))
            elif name in _SPACED:
                out.append(f' {_SPACED[name]} ' if in_math else _SPACED[name])
            elif name == 'sqrt':
                inner, i = argument(i)
                text = re.sub(r'[_^]\((\w+)\)', r'\1', _tex(inner, in_math))   # √sNN, as tex.js writes it
                out.append(f'√({text})' if len(text) > 1 and re.search(r'[+\-−\s]', text) else f'√{text}')
            elif name not in _UPRIGHT:
                out.append(_SYMBOLS.get(name, name))
        elif char in '^_':
            inner, i = argument(i + 1)
            text = _tex(inner, True)
            table = _SUP if char == '^' else _SUB
            squeezed = re.sub(r'\s+', '', text)
            out.append(''.join(table[c] for c in squeezed) if all(c in table for c in squeezed) else f'{char}({text})')
        elif char in '{}':
            i += 1
        else:
            out.append({'~': ' '}.get(char) or ({'-': '−', "'": '′'}.get(char, char) if in_math else char))
            i += 1
    return ''.join(out)


def acronym(record: dict) -> str | None:
    """The first alias that is an acronym of the name, for a name that does not already show it."""
    name = record.get('name') or ''
    if len(re.findall(r'[A-Za-zÀ-ž]+', name)) < 3:
        return None
    letters = re.sub(r'[^A-Z0-9]', '', name.upper())
    for alias in record.get('aliases') or []:
        if not re.fullmatch(r'[A-Z][A-Z0-9-]{1,11}', alias) or alias.lower() in name.lower():
            continue
        at = 0
        for char in alias.replace('-', ''):     # every letter of the acronym, in order, in the name
            at = letters.find(char, at) + 1
            if not at:
                break
        else:
            return alias
    return None


def record_title(entity_type: str, record: dict) -> str:
    name = plain_name(record.get('name') or record.get('title') or record.get('id') or '')
    short = acronym(record) if entity_type in ACRONYM_TYPES else None
    return f'{name} ({short})' if short else name


# ---------------------------------------------------------------- the build

def build_pages(atlas_bundle: dict, lazy: dict[str, dict], tours: dict,
                model_bundles: dict[str, dict] | None = None,
                plot_bundles: dict[str, dict] | None = None) -> dict:
    """`pages.json` from the finished bundles: `{"pages": {"experiment/dune": [title, description]}}`.

    `lazy` holds the bundles the browser loads on demand, by route type (`result`,
    `document`, `institution`).  `model_bundles` and `plot_bundles` are what the two
    builders returned (bundle path -> bundle); each module names its own pages."""
    pages: dict[str, list[str]] = {}

    def add(path: str, title: str, text: str) -> None:
        pages[path] = [title, re.sub(r'\s+', ' ', text or '').strip()]

    def add_record(entity_type: str, entity_id: str, record: dict) -> None:
        title = record_title(entity_type, record)
        summary = record.get('summary') or {}
        text = summary.get('plain') if isinstance(summary, dict) else None
        if not text and record.get('question'):      # a topic is its question
            text = record['question']
        add(f'{entity_type}/{entity_id.split(":", 1)[1]}', title,
            text or f'{title}: a {KIND_NOUNS[entity_type]} in the HEP Atlas.')

    for table, entity_type in ATLAS_TABLES.items():
        for entity_id, record in (atlas_bundle.get(table) or {}).items():
            add_record(entity_type, entity_id, record)
    for entity_type, bundle in lazy.items():
        for entity_id, record in bundle.items():
            if entity_id.startswith(f'{entity_type}:'):
                add_record(entity_type, entity_id, record)
    facilities = atlas_bundle.get('facilities') or {}
    for record in (atlas_bundle.get('maps') or {}).values():
        facility = facilities.get(record.get('facility_id'))
        if facility:
            add(f'map/{record["facility_id"].split(":", 1)[1]}', f'Map of {record_title("facility", facility)}',
                (record.get('summary') or {}).get('plain')
                or f'{facility["name"]} drawn to scale: {record.get("feature_count", 0)} mapped buildings, tunnels and detectors.')
    for tour_id, tour in (tours.get('tours') or {}).items():
        add(f'tour/{tour_id.split(":", 1)[1]}', tour['name'], tour.get('summary') or '')
    for path, (title, text) in VIEW_PAGES.items():
        add(path, title, text)
    for beamline_id, record in (atlas_bundle.get('beamlines') or {}).items():
        if record.get('baselines'):
            title = f'{BEAM_TITLE}: {record["name"]}'
            add(f'view/{BEAM_SECTION}/{beamline_id.split(":", 1)[1]}', title,
                f'The path of the {record["name"]} through the Earth, drawn from the surface positions of its two ends.')
    for path, (title, text) in shaft_pages(atlas_bundle.get('sites') or {}).items():
        add(path, title, text)
    for path, (title, text) in ride_pages(atlas_bundle.get('beamlines') or {}).items():
        add(path, title, text)
    for path, (title, text) in {**models.pages(model_bundles or {}),            # A32
                                **plots.pages(plot_bundles or {})}.items():     # A33
        add(path, title, text)
    return {'pages': dict(sorted(pages.items()))}


def ride_pages(beamlines: dict) -> dict[str, tuple[str, str]]:
    """Ride the beam (views/ride.js): the proton's ride and one for each beam with a baseline."""
    out = {'view/ride/lhc': ('Ride the beam: a proton to a collision',
                             'Follow a proton through CERN\u2019s accelerators to a collision in the LHC, stop by stop.')}
    for beamline_id, record in beamlines.items():
        if record.get('baselines'):
            out[f'view/ride/{beamline_id.split(":", 1)[1]}'] = (
                f'Ride the beam: {record["name"]}',
                f'Follow a neutrino of the {record["name"]} through the Earth to its far detector.')
    return out


def shaft_pages(sites: dict) -> dict[str, tuple[str, str]]:
    """The shaft ride's addresses: one for each site with a muon flux and a depth both in
    metres and in m.w.e. (views/shaft-model.js `rideSites`), and `view/shaft` for the default."""
    out = {}
    for site_id, record in sorted(sites.items()):
        if not (record.get('muon_flux') and record.get('depth_mwe') and record.get('depth')):
            continue
        name = re.sub(r'\s*\([^)]*\)| surface campus', '', record['name'])  # the ride goes below WIPP's
        row = (f'Shaft ride: {name}', f'Ride from the surface down to {name}: the rock overhead grows and the '
                                      'cosmic-ray muons through your hand count down.')
        slug = site_id.split(':', 1)[1]
        out[f'view/shaft/{slug}'] = row
        if slug == DEFAULT_SHAFT_SITE:
            out['view/shaft'] = row
    return out


# --------------------------------------------------------------- the server

@dataclass(frozen=True)
class Page:
    title: str
    text: str
    path: str                 # the canonical address, from the site's root
    status: int = 200
    index: bool = True        # whether a search engine should list it

    @property
    def full_title(self) -> str:
        return self.title if SITE_NAME in self.title else f'{self.title} · {SITE_NAME}'


#: The first part of a path that names a page rather than a file.
ROUTE_TYPES = frozenset(KIND_NOUNS) | {'map', 'view', 'tour'}


def route_key(path: str) -> str | None:
    """`experiment/dune` for `/atlas/experiment/dune`; '' for the globe; None for a file."""
    if path in (ATLAS_ROOT, f'{ATLAS_ROOT}/'):
        return ''
    if not path.startswith(f'{ATLAS_ROOT}/'):
        return None
    key = urllib.parse.unquote(path[len(ATLAS_ROOT) + 1:])
    kind, _, slug = key.partition('/')
    if kind not in ROUTE_TYPES or not slug.strip('/') or '..' in key or '\\' in key or any(ord(c) < 32 for c in key):
        return None
    return key.rstrip('/')


class PageIndex:
    """`pages.json`, re-read when the file changes (a rebuild during development)."""

    def __init__(self, path: Path):
        self.path = path
        self._lock = threading.Lock()
        self._stamp: tuple | None = None
        self._pages: dict[str, list[str]] = {}

    def pages(self) -> dict[str, list[str]]:
        try:
            stat = self.path.stat()
            stamp = (stat.st_mtime_ns, stat.st_size)
        except OSError:
            return {}
        with self._lock:
            if stamp != self._stamp:
                self._pages = json.loads(self.path.read_text(encoding='utf-8')).get('pages') or {}
                self._stamp = stamp
            return self._pages

    def find(self, key: str, query: dict[str, str]) -> Page:
        """The page a route key opens. An address the Atlas does not have is a 404 page."""
        if not key:
            listed = LIST_PAGES.get(query.get('m', ''))
            if listed:
                return Page(*listed, path=f'{ATLAS_ROOT}?m={query["m"]}')
            return Page(HOME_TITLE, HOME_TEXT, path=ATLAS_ROOT)
        pages = self.pages()
        kind, _, slug = key.partition('/')
        view, _, argument = slug.partition('/')
        if kind == 'view' and view == 'tour' and argument:      # the same tour by its other address
            key = f'tour/{argument}'
        if kind == 'view' and view in (BEAM_SECTION, 'ride'):   # `lbnf~1`: another row of the same beam
            key = key.split('~', 1)[0]
        if key in pages:
            title, text = pages[key]
            return Page(title, text, path=f'{ATLAS_ROOT}/{urllib.parse.quote(key)}')
        if kind == 'view' and view == RESULTS_STORY and f'topic/{argument}' in pages:
            topic, story = pages[f'topic/{argument}'][0], VIEW_PAGES[f'view/{RESULTS_STORY}']
            return Page(f'{story[0]}: {topic}', f'Landmark results on a timeline: {topic}.',
                        path=f'{ATLAS_ROOT}/{urllib.parse.quote(key)}')
        if kind == 'view' and view in FREE_VIEWS:
            return Page(*FREE_VIEWS[view], path=f'{ATLAS_ROOT}/{urllib.parse.quote(key, safe="/,")}', index=False)
        if not pages:       # no page list in this data build: the browser will still find the record
            return Page(HOME_TITLE, HOME_TEXT, path=ATLAS_ROOT)
        return Page('Page not found', 'The HEP Atlas has no page at this address.', path=ATLAS_ROOT, status=404, index=False)


_HEAD = re.compile(r'<!-- page:head -->.*?<!-- /page:head -->', re.S)
_BODY = '<!-- page:body -->'


def render(shell: str, page: Page, site: str) -> str:
    """The Atlas's index.html with this page's title, description, address and preview in it."""
    title, text = html.escape(page.full_title), html.escape(page.text)
    address, image = html.escape(site + page.path), html.escape(site + SHARE_IMAGE)
    head = [
        f'<title>{title}</title>',
        f'<meta name="description" content="{text}" />',
        f'<link rel="canonical" href="{address}" />' if page.index else '<meta name="robots" content="noindex" />',
        f'<meta property="og:site_name" content="{SITE_NAME}" />',
        '<meta property="og:type" content="website" />',
        f'<meta property="og:title" content="{html.escape(page.title)}" />',
        f'<meta property="og:description" content="{text}" />',
        f'<meta property="og:url" content="{address}" />',
        f'<meta property="og:image" content="{image}" />',
        '<meta property="og:image:width" content="1200" />',
        '<meta property="og:image:height" content="630" />',
        f'<meta property="og:image:alt" content="{html.escape(SHARE_IMAGE_ALT)}" />',
        '<meta name="twitter:card" content="summary_large_image" />',
    ]
    body = (f'<noscript><div class="noscript-page"><h2>{html.escape(page.title)}</h2><p>{text}</p>'
            '<p>The HEP Atlas needs JavaScript to draw its globe, maps and records.</p></div></noscript>')
    shell = _HEAD.sub(lambda _: '\n    '.join(head), shell, count=1)
    return shell.replace(_BODY, body, 1)


def sitemap(index: PageIndex, site: str) -> str:
    paths = ['/', ATLAS_ROOT, f'{ATLAS_ROOT}/about.html', *(f'{ATLAS_ROOT}?m={mode}' for mode in LIST_PAGES),
             *(f'{ATLAS_ROOT}/{urllib.parse.quote(key)}' for key in index.pages())]
    rows = '\n'.join(f'<url><loc>{xml_escape(site + path)}</loc></url>' for path in paths)
    return ('<?xml version="1.0" encoding="UTF-8"?>\n'
            f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{rows}\n</urlset>\n')


def robots(site: str) -> str:
    return f'User-agent: *\nDisallow: /api/\n\nSitemap: {site}/sitemap.xml\n'
