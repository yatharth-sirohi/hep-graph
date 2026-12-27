"""The vendored three.js (static/atlas/vendor/three/) and the rules for using it."""

import hashlib
import re
from pathlib import Path

ATLAS = Path(__file__).resolve().parents[1] / 'static' / 'atlas'
THREE = ATLAS / 'vendor' / 'three'
README = ATLAS / 'vendor' / 'README.md'
FILES = ('three.module.min.js', 'three.core.min.js', 'OrbitControls.js', 'LICENSE.txt')

# A static import or re-export at the start of a statement, minified or not.
# Dynamic `import(...)` has a parenthesis after the keyword and never matches.
_STATIC_IMPORT = re.compile(
    r'''(?:^|;|\}|\*/)[ \t]*
        (?:
            import\s*(?:(?:(?:[\w$]+\s*,\s*)?(?:\{[^{}]*\}|\*\s*as\s+[\w$]+)|\s[\w$]+)\s*from\s*)?
          | export\s*(?:\{[^{}]*\}|\*(?:\s*as\s+[\w$]+)?)\s*from\s*
        )
        (?P<quote>['"])(?P<spec>[^'"\n]+)(?P=quote)''',
    re.MULTILINE | re.VERBOSE,
)


def static_import_specifiers(source):
    """The specifiers of every static import and `export ... from` in an ES module."""
    return [match['spec'] for match in _STATIC_IMPORT.finditer(source)]


def static_import_graph(entry, atlas_root=ATLAS):
    """Every module reachable from `entry` by static imports, as {module: [imported modules]}.

    Dynamic `import()` is deliberately not followed: it is how code stays off the
    first-load path. `/atlas/...` specifiers resolve under `atlas_root`. A bare
    specifier or a missing file fails, so that nothing is skipped silently.
    """
    atlas_root = Path(atlas_root).resolve()
    graph, todo = {}, [Path(entry).resolve()]
    while todo:
        module = todo.pop()
        if module in graph:
            continue
        graph[module] = []
        for spec in static_import_specifiers(module.read_text(encoding='utf-8')):
            path = spec.split('?')[0].split('#')[0]
            if path.startswith('/atlas/'):
                target = atlas_root / path[len('/atlas/'):]
            else:
                assert path.startswith(('./', '../')), f'{module}: cannot resolve {spec!r}'
                target = module.parent / path
            target = target.resolve()
            assert target.is_file(), f'{module}: {spec!r} is not a file'
            graph[module].append(target)
            todo.append(target)
    return graph


def read(name):
    return (THREE / name).read_text(encoding='utf-8')


def test_the_four_files_exist():
    for name in FILES:
        assert (THREE / name).is_file(), name


def test_revision_is_180():
    # The minified build states the revision once, in the core, as `const t="180"`
    # exported `t as REVISION`; the module imports that binding and exports it again.
    core, module = read('three.core.min.js'), read('three.module.min.js')
    name = re.search(r'[{,]([\w$]+) as REVISION[,}]', core)[1]
    assert re.search(rf'\bconst {re.escape(name)}="180"', core)
    local = re.search(r'[{,]REVISION as ([\w$]+)[,}]', module)[1]
    assert re.search(rf'[{{,]{re.escape(local)} as REVISION[,}}]', module)
    assert set(static_import_specifiers(module)) == {'./three.core.min.js'}


def test_orbit_controls_imports_the_vendored_module():
    source = read('OrbitControls.js')
    assert static_import_specifiers(source) == ['./three.module.min.js']
    code = re.sub(r'/\*.*?\*/', '', source, flags=re.DOTALL)  # its JSDoc example names 'three/addons/'
    assert not re.search(r'''['"]three(?:/[^'"]*)?['"]''', code)


def test_licence_is_mit():
    text = ' '.join(read('LICENSE.txt').split())
    assert text.startswith('The MIT License')
    assert 'three.js authors' in text
    assert 'Permission is hereby granted, free of charge' in text
    assert 'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND' in text


def test_readme_names_the_files_with_their_hashes():
    section = README.read_text(encoding='utf-8').split('\n## three/\n', 1)[1].split('\n## ', 1)[0]
    assert '0.180.0' in section and 'MIT' in section
    for name in FILES:
        row = next(line for line in section.splitlines() if line.startswith(f'| `{name}` |'))
        data = (THREE / name).read_bytes()
        assert f'| {len(data)} |' in row, name
        assert hashlib.sha256(data).hexdigest() in row, name


def test_the_import_walker_follows_static_imports_only(tmp_path):
    (tmp_path / 'sub').mkdir()
    (tmp_path / 'app.js').write_text(
        "// import './commented.js';\n"
        "import a, {\n  b, // it's here\n} from './sub/a.js';\n"
        "import './side.js';\n"
        "const later = () => import('./lazy.js');\n",
        encoding='utf-8')
    (tmp_path / 'sub' / 'a.js').write_text(
        'import*as n from"../min.js";export{x}from"/atlas/re.js";\nexport * from \'./star.js\';\n'
        'class A{}export*as m from"../after-brace.js";\n',
        encoding='utf-8')
    for name in ('side.js', 'min.js', 're.js', 'sub/star.js', 'after-brace.js', 'lazy.js'):
        (tmp_path / name).write_text('export const x = 1;\n', encoding='utf-8')
    reached = {p.relative_to(tmp_path.resolve()).as_posix()
               for p in static_import_graph(tmp_path / 'app.js', tmp_path)}
    assert reached == {'app.js', 'sub/a.js', 'side.js', 'min.js', 're.js', 'sub/star.js',
                       'after-brace.js'}


def test_nothing_on_the_first_load_path_imports_three():
    # Every script the two pages load, not app.js alone: index.html also loads phone.js.
    entries = set()
    for page in ('index.html', 'about.html'):
        sources = re.findall(r'<script\b[^>]*\bsrc="([^"]+)"', (ATLAS / page).read_text(encoding='utf-8'))
        entries.update((ATLAS / src.removeprefix('/atlas/').split('?')[0]).resolve() for src in sources)
    assert {(ATLAS / 'js' / name).resolve() for name in ('app.js', 'phone.js')} <= entries
    graph = {}
    for entry in entries:
        graph.update(static_import_graph(entry))
    assert (ATLAS / 'js' / 'globe.js').resolve() in graph  # the walk did go somewhere
    vendored = THREE.resolve()
    offenders = sorted(str(module.relative_to(ATLAS.resolve())) for module in graph
                       if vendored in module.parents)
    assert offenders == []


def test_nothing_assigns_window_three():
    # globe.gl.min.js reads window.THREE (so the name appears), but nothing may set it.
    assignment = re.compile(
        r'''\b(?:window|globalThis|self)\s*
            (?:\.\s*THREE|\[\s*['"]THREE['"]\s*\])\s*
            (?:\|\||&&|\?\?)?=(?!=)''', re.VERBOSE)
    paths = [p for p in ATLAS.rglob('*') if p.suffix in ('.js', '.mjs', '.html')]
    assert paths
    assert [str(p.relative_to(ATLAS)) for p in paths
            if assignment.search(p.read_text(encoding='utf-8'))] == []
