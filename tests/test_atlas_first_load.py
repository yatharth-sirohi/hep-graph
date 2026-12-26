"""What the first screen downloads, checked without a browser.

`tests/browser_atlas_first_load.cjs` opens a real cold visit, measures it and holds the
ceiling. These checks are its static half, so that the ordinary Python run already fails
when a start-up module begins to import a view's drawing code, when `index.html` gains a
stylesheet that belongs to a later page, when the search data is asked for at start again,
or when the files the first screen is known to fetch outgrow the ceiling.

The lists (which view modules may start, what must wait, the ceiling) are read from the
browser test, so there is one copy of each.
"""

from __future__ import annotations

import gzip
import hashlib
import re
from pathlib import Path

from test_atlas_vendor_three import static_import_graph, static_import_specifiers

ROOT = Path(__file__).resolve().parents[1]
ATLAS = ROOT / 'static' / 'atlas'
BROWSER_TEST = (ROOT / 'tests' / 'browser_atlas_first_load.cjs').read_text(encoding='utf-8')

# What index.html may link: the sheets the first screen itself is drawn with. A sheet that only
# a view needs (model3d.css, plots.css, ride.css, powers.css, proton.css) is loaded by that view.
FIRST_SCREEN_SHEETS = [
    'atlas.css', 'globe.css', 'views.css', 'tours.css', 'research.css', 'phone.css', 'export.css',
    'calm.css', 'classroom.css',
]
# What a cold first visit fetches besides its page, stylesheets and modules, as the browser
# test measured it: the two faces (of the notation face only the file with the interface's own
# symbols), the globe and its three pictures, and two data bundles.
FONTS = ['vendor/fonts/inter-latin-wght-normal.woff2', 'vendor/fonts/stix-two-math-interface.woff2']
# The range the notation face covered as one file (vendor/README.md says why these blocks).
NOTATION_RANGE = ('U+00B1-00B3, U+00B9, U+00D7, U+00F7, U+0300-03FF, U+2032-2037, U+2057, U+2070-209F, '
                  'U+20D0-20FF, U+2100-215F, U+2190-23FF, U+25A0-25FF')
GLOBE = ['vendor/globe.gl.min.js', 'vendor/earth-dark-4096.webp', 'vendor/countries-borders-110m.json',
         'vendor/land-110m.json']
DOOR = ['door/detector.svg', 'door/beam.svg', 'door/underground.svg', 'door/results.svg']
BUNDLES = ['manifest.json', 'atlas.json']
# The server packs these types when that makes them smaller (hepgraph/server.py `_compressible`).
PACKED = {'.html', '.js', '.css', '.json', '.svg'}


def _constant(name: str) -> str:
    """The source of `const NAME = [ ... ];` in the browser test, without its comment lines."""
    block = re.search(rf'^const {name} = \[(.*?)^\];', BROWSER_TEST, re.DOTALL | re.MULTILINE)[1]
    return '\n'.join(line for line in block.splitlines() if not line.strip().startswith('//'))


VIEW_MODULES = set(re.findall(r'"([\w.-]+\.js)"', _constant('VIEW_MODULES')))
LATER = [re.compile(source, re.IGNORECASE if 'i' in flags else 0)
         for source, flags in re.findall(r'/((?:\\.|[^/\n\\])+)/([a-z]*)', _constant('LATER'))]
CEILING = int(re.search(r'^const CEILING = (\d+);', BROWSER_TEST, re.MULTILINE)[1])


def _scripts() -> list[Path]:
    html = (ATLAS / 'index.html').read_text(encoding='utf-8')
    return [ATLAS / src.removeprefix('/atlas/') for src in re.findall(r'<script\b[^>]*\bsrc="([^"]+)"', html)]


def _start_up_modules() -> set[Path]:
    """Every module a cold visit loads before anything is pressed: the page's scripts and all
    they import statically."""
    modules: set[Path] = set()
    for script in _scripts():
        modules.update(static_import_graph(script))
    return modules


def _sheets() -> list[str]:
    html = (ATLAS / 'index.html').read_text(encoding='utf-8')
    return [href.removeprefix('/atlas/') for href in re.findall(r'<link rel="stylesheet" href="([^"]+)"', html)]


def _served(path: Path) -> int:
    """The body bytes the server sends for a file to a browser that takes gzip."""
    body = path.read_bytes()
    if path.suffix in PACKED and len(body) >= 1024:
        return min(len(body), len(gzip.compress(body, 6)))
    return len(body)


def test_the_lists_were_read_from_the_browser_test() -> None:
    assert {'registry.js', 'host.js', 'plot-rows.js', 'model-rows.js'} <= VIEW_MODULES
    assert len(LATER) >= 12
    assert any(pattern.search('/atlas/vendor/three/three.module.min.js') for pattern in LATER)
    for bundle in ('search.json', 'results.json', 'documents.json', 'provenance.json', 'details.json'):
        assert any(pattern.search(f'/atlas/generated/{bundle}') for pattern in LATER), bundle
    assert any(pattern.search('/atlas/js/fallback.js') for pattern in LATER)
    assert any(pattern.search('/atlas/vendor/fonts/stix-two-math-subset.woff2') for pattern in LATER)
    assert not any(pattern.search('/atlas/vendor/fonts/stix-two-math-interface.woff2') for pattern in LATER)
    assert not any(pattern.search('/atlas/js/views/registry.js') for pattern in LATER)
    assert CEILING == 2213982, 'the ceiling is raised only by the orchestrator\'s decision'


def test_no_start_up_module_imports_code_for_a_later_page() -> None:
    modules = _start_up_modules()
    assert ATLAS / 'js' / 'globe.js' in modules and ATLAS / 'js' / 'phone.js' in modules
    addresses = sorted('/atlas/' + module.relative_to(ATLAS).as_posix() for module in modules)
    views = [address for address in addresses
             if address.startswith('/atlas/js/views/') and address.rsplit('/', 1)[1] not in VIEW_MODULES]
    assert views == [], 'a view module joined the first screen: load it with import() from its view'
    later = [address for address in addresses if any(pattern.search(address) for pattern in LATER)]
    assert later == []


def test_index_html_links_only_the_first_screen_s_stylesheets() -> None:
    sheets = _sheets()
    assert sheets == FIRST_SCREEN_SHEETS
    assert [sheet for sheet in sheets if any(pattern.search('/atlas/' + sheet) for pattern in LATER)] == []
    # Stylesheets cannot import others behind the page's back.
    for sheet in sheets:
        assert '@import' not in (ATLAS / sheet).read_text(encoding='utf-8'), sheet


def test_the_search_data_is_asked_for_by_the_search_box_only() -> None:
    # loader.getSearchEntries() fetches search.json. At start it may be named only inside the
    # `load` that search.js calls on the first focus of the box (the browser test proves the rest).
    callers = {}
    for module in _start_up_modules():
        source = module.read_text(encoding='utf-8')
        if module.name != 'loader.js' and 'getSearchEntries' in source:
            callers[module.name] = source
    assert list(callers) == ['app.js']
    app = callers['app.js']
    assert app.count('getSearchEntries') == 1
    call = re.search(r'search\.init\(\{.*?\n  \}\);', app, re.DOTALL)[0]
    # (The box also asks for its own words and the glossary there; those lines may stand before.)
    assert re.search(r'load: async \(\) => \{.*?const \[rows, results\] = await Promise\.all\('
                     r'\[loader\.getSearchEntries\(\), loader\.getResults\(\)\]\);', call, re.DOTALL)
    search = (ATLAS / 'js' / 'search.js').read_text(encoding='utf-8')
    assert "inputEl.addEventListener('focus', () => { clearTimeout(blurTimer); ensure(); });" in search
    assert static_import_specifiers(search) == ['./tex.js', './searchrank.js']


def test_results_and_documents_are_not_fetched_for_the_globe() -> None:
    # app.js's main() may fetch results.json and documents.json before the first draw only
    # for an address that opens on their list, and results.json for the page without WebGL.
    # Everything else asks when it needs them (the browser test proves each still opens).
    app = (ATLAS / 'js' / 'app.js').read_text(encoding='utf-8')
    main = app[app.index('async function main()'):]
    start = main[:main.index('  async function applyState(')]
    calls = re.findall(r'[^\n]*loader\.get(?:Results|Documents)\b[^\n]*', start)
    assert [line.strip() for line in calls] == [
        "results: opening.mode === 'results' ? await loader.getResults() : null,",
        "documents: opening.mode === 'docs' ? await loader.getDocuments() : null,",
        "[fallback, fallbackResults] = await Promise.all([import('./fallback.js'), loader.getResults()]);",
        'loadResults: loader.getResults,',
        'loadDocuments: loader.getDocuments,',
        'const [rows, results] = await Promise.all([loader.getSearchEntries(), loader.getResults()]);',
    ]
    # The lists draw a note and ask when their data is not there (modes.js).
    modes = (ATLAS / 'js' / 'modes.js').read_text(encoding='utf-8')
    assert 'container.appendChild(data && !ctx[data.key] ? renderWaiting(mode) : MODE_RENDERERS[mode]());' in modes


def _code_points(unicode_range: str) -> set[int]:
    points: set[int] = set()
    for part in unicode_range.split(','):
        first, _, last = part.strip().removeprefix('U+').partition('-')
        points.update(range(int(first, 16), int(last or first, 16) + 1))
    return points


def test_the_interface_s_symbols_have_a_small_file_of_their_own() -> None:
    # One file for the notation face meant that a close button's "×" fetched all of it. The
    # family is declared twice: the symbols the interface draws, and the rest. Together they
    # are the range the one file had, and no character can come from both.
    css = (ATLAS / 'atlas.css').read_text(encoding='utf-8')
    faces = {}
    for block in re.findall(r'@font-face\s*\{(.*?)\}', css, re.DOTALL):
        if "font-family: 'STIX Two Math'" in block:
            file = re.search(r"url\('/atlas/vendor/fonts/([\w.-]+)'\)", block)[1]
            faces[file] = _code_points(re.search(r'unicode-range:\s*([^;]+);', block)[1])
            assert 'font-display: swap' in block
    assert sorted(faces) == ['stix-two-math-interface.woff2', 'stix-two-math-subset.woff2']
    small, large = faces['stix-two-math-interface.woff2'], faces['stix-two-math-subset.woff2']
    assert not small & large
    assert small | large == _code_points(NOTATION_RANGE)
    # What the first screen shows: the Start card's close, the timeline's play and its "more".
    assert {0x00D7, 0x25B6, 0x22EF} <= small
    assert len(small) == 13, 'a symbol was added: cut the file again (vendor/README.md) and count it here'
    # The small file stays small, and the README's row is this file.
    data = (ATLAS / 'vendor' / 'fonts' / 'stix-two-math-interface.woff2').read_bytes()
    assert len(data) < 4096
    readme = (ATLAS / 'vendor' / 'README.md').read_text(encoding='utf-8')
    row = next(line for line in readme.splitlines() if line.startswith('| `stix-two-math-interface.woff2` |'))
    assert f'| {len(data)} | `{hashlib.sha256(data).hexdigest()}` |' in row
    for point in small:
        assert f'U+{point:04X}' in row, f'U+{point:04X}'


def test_the_files_of_the_first_screen_fit_under_the_ceiling() -> None:
    files = [ATLAS / 'index.html']
    files += [ATLAS / sheet for sheet in _sheets()]
    files += sorted(_start_up_modules())
    files += [ATLAS / name for name in FONTS + GLOBE + DOOR]
    files += [ATLAS / 'generated' / name for name in BUNDLES]
    assert len(files) == len(set(files))
    sizes = {path: _served(path) for path in files}
    total = sum(sizes.values())
    largest = ', '.join(f'{path.name} {size}' for path, size in
                        sorted(sizes.items(), key=lambda item: -item[1])[:6])
    assert total <= CEILING, f'{total} bytes in {len(files)} files, over {CEILING}; the largest: {largest}'
    # The page was really counted: the globe and the main bundle alone are most of it.
    assert total > 1_000_000
