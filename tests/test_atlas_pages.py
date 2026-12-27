"""Every page of the Atlas has its own address, title, description and link preview.

The server writes them into the HTML (hepgraph/atlas/pages.py) for whatever reads only that:
a link preview, a search engine. The browser sets the same titles (js/page-title.js).
"""
from __future__ import annotations

from collections import Counter
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
import threading
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET

import pytest

from hepgraph import server as server_module
from hepgraph.atlas import pages

ROOT = Path(__file__).resolve().parent.parent
GENERATED = ROOT / 'static' / 'atlas' / 'generated'
SITE = server_module.SITE_URL


@pytest.fixture(scope='module')
def base():
    httpd = server_module.ThreadingHTTPServer(('127.0.0.1', 0), server_module.Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f'http://127.0.0.1:{httpd.server_address[1]}'
    httpd.shutdown()
    httpd.server_close()


def fetch(url: str, headers: dict | None = None):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers or {})) as response:
            return response.status, dict(response.headers), response.read().decode()
    except urllib.error.HTTPError as error:
        return error.code, dict(error.headers), error.read().decode()


class Head(HTMLParser):
    def __init__(self, text: str):
        super().__init__()
        self.title, self.meta, self.canonical, self._in_title = '', {}, None, False
        self.titles = 0
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'title':
            self._in_title, self.titles = True, self.titles + 1
        elif tag == 'meta' and (attrs.get('name') or attrs.get('property')):
            self.meta[attrs.get('name') or attrs['property']] = attrs.get('content')
        elif tag == 'link' and attrs.get('rel') == 'canonical':
            self.canonical = attrs['href']

    def handle_endtag(self, tag):
        if tag == 'title':
            self._in_title = False

    def handle_data(self, data):
        if self._in_title:
            self.title += data


@pytest.mark.parametrize('path,title', [
    ('/atlas', pages.HOME_TITLE),
    ('/atlas?m=results', 'Results · HEP Atlas'),
    ('/atlas/experiment/dune', 'Deep Underground Neutrino Experiment (DUNE) · HEP Atlas'),
    ('/atlas/map/cern', 'Map of CERN · HEP Atlas'),
    ('/atlas/tour/higgs-hunt', 'The Higgs hunt · HEP Atlas'),
    ('/atlas/view/limits/wimp-si', 'WIMP exclusion plot · HEP Atlas'),
    ('/atlas/view/results-story/higgs-physics', 'Results as a story: Higgs physics · HEP Atlas'),
])
def test_a_page_carries_its_own_title_description_address_and_preview(base, path, title):
    status, headers, text = fetch(base + path)
    head = Head(text)
    assert status == 200 and headers['Content-Type'] == 'text/html; charset=utf-8'
    assert (head.titles, head.title) == (1, title)
    assert len(head.meta['description']) > 30
    assert head.canonical == head.meta['og:url'] == SITE + path
    assert head.meta['og:description'] == head.meta['description']
    assert head.meta['og:title'] in title
    assert head.meta['og:image'] == f'{SITE}/atlas/share.jpg'
    assert 'robots' not in head.meta
    assert f'<h2>{head.meta["og:title"]}</h2>' in text, 'a reader without JavaScript still gets the page in words'


def test_settings_in_the_query_do_not_make_another_page(base):
    _, _, text = fetch(f'{base}/atlas/experiment/dune?y=1995&theme=projector')
    assert Head(text).canonical == f'{SITE}/atlas/experiment/dune'
    _, _, text = fetch(f'{base}/atlas/view/tour/higgs-hunt')
    assert Head(text).canonical == f'{SITE}/atlas/tour/higgs-hunt'


def test_an_address_the_atlas_does_not_have_is_a_404_page_that_still_opens_the_atlas(base):
    status, _, text = fetch(f'{base}/atlas/experiment/no-such-experiment')
    head = Head(text)
    assert status == 404 and head.meta['robots'] == 'noindex' and head.canonical is None
    assert '/atlas/js/app.js' in text


def test_a_free_comparison_and_a_researcher_open_but_are_not_offered_to_search_engines(base):
    for path in ('/atlas/view/compare/dune,juno', '/atlas/view/person/1005149'):
        status, _, text = fetch(base + path)
        assert status == 200 and Head(text).meta['robots'] == 'noindex'


def test_the_address_in_a_page_is_the_site_setting_never_the_host_header(base):
    _, _, text = fetch(f'{base}/atlas/experiment/dune', {'Host': 'evil.example'})
    assert 'evil.example' not in text


def test_nothing_from_the_address_reaches_the_page_unescaped(base):
    _, _, text = fetch(f'{base}/atlas/view/compare/%22%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E')
    assert '<script>alert' not in text


def test_a_page_revalidates_to_304(base):
    _, headers, _ = fetch(f'{base}/atlas/experiment/dune')
    status, _, body = fetch(f'{base}/atlas/experiment/dune', {'If-None-Match': headers['ETag']})
    assert (status, body) == (304, '')


@pytest.mark.parametrize('path', ['/atlas/experiment/', '/atlas/experiment', '/atlas/nonsense/dune',
                                  '/atlas/experiment/..%2f..%2fserver.py', '/atlas/experiment/a%00b'])
def test_what_is_neither_a_page_nor_a_file_is_not_found(base, path):
    assert fetch(base + path)[0] == 404


def test_the_sitemap_lists_every_page_once_and_robots_names_it(base):
    status, headers, text = fetch(f'{base}/sitemap.xml')
    assert status == 200 and headers['Content-Type'].startswith('application/xml')
    urls = [e.text for e in ET.fromstring(text).iter('{http://www.sitemaps.org/schemas/sitemap/0.9}loc')]
    listed = json.loads((GENERATED / 'pages.json').read_text())['pages']
    assert len(urls) == len(set(urls)) == len(listed) + 3 + len(pages.LIST_PAGES)
    assert f'{SITE}/atlas/experiment/dune' in urls and not any('/person/' in u for u in urls)
    assert f'Sitemap: {SITE}/sitemap.xml' in fetch(f'{base}/robots.txt')[2]


def test_the_page_list_has_every_record_with_a_title_and_a_description():
    listed = json.loads((GENERATED / 'pages.json').read_text())['pages']
    for table, kind in pages.ATLAS_TABLES.items():
        for record in json.loads((GENERATED / 'atlas.json').read_text())[table]:
            assert f'{kind}/{record.split(":", 1)[1]}' in listed
    assert [key for key, (title, text) in listed.items() if not title or not text or '$' in title] == []


def test_the_browser_gives_every_page_the_title_the_server_wrote():
    script = """
      import fs from 'node:fs';
      const read = (name) => JSON.parse(fs.readFileSync(`static/atlas/generated/${name}.json`));
      const { pageTitle } = await import('./static/atlas/js/page-title.js');
      const loader = { getResults: async () => read('results'), getDocuments: async () => read('documents'), getInstitutions: async () => read('institutions'), getModelIndex: async () => read('models/index'), getKits: async () => read('models/seminar-kits') };
      const cache = {};
      for (const key of Object.keys(loader)) { const load = loader[key]; loader[key] = () => (cache[key] ||= load()); }
      const atlas = read('atlas'), out = {};
      for (const key of Object.keys(read('pages').pages)) {
        const at = key.indexOf('/');
        out[key] = await pageTitle({ entity: { type: key.slice(0, at), slug: key.slice(at + 1) } }, { atlas, loader });
      }
      for (const mode of ['results', 'topic', 'docs', 'tours']) out[`?m=${mode}`] = await pageTitle({ entity: null, mode }, { atlas, loader });
      out[''] = await pageTitle({ entity: null, mode: null }, { atlas, loader });
      console.log(JSON.stringify(out));
    """
    run = subprocess.run(['node', '--input-type=module', '-e', script], cwd=ROOT, capture_output=True, text=True, check=True)
    browser = json.loads(run.stdout)
    listed = json.loads((GENERATED / 'pages.json').read_text())['pages']
    different = {key: (browser[key], title) for key, (title, _) in listed.items()
                 if not key.startswith('tour/') and browser[key] != f'{title} · HEP Atlas'}
    assert different == {}
    assert all(browser[key] is None for key in listed if key.startswith('tour/')), 'the tour player writes its own, with the step'
    assert browser[''] == pages.HOME_TITLE
    assert {mode: browser[f'?m={mode}'] for mode in pages.LIST_PAGES} == {mode: f'{title} · HEP Atlas' for mode, (title, _) in pages.LIST_PAGES.items()}


# ------------------------------------------------- what a pasted link shows

def built() -> tuple[dict, dict]:
    """pages.json: path -> [title, description], and path -> the preview title where it differs."""
    found = json.loads((GENERATED / 'pages.json').read_text())
    return found['pages'], found['share']


def test_every_page_has_a_preview_title_of_its_own_and_a_description_that_fits():
    listed, share = built()
    kinds = {key.split('/')[0] if not key.startswith('view/') else '/'.join(key.split('/')[:2]) for key in listed}
    assert {'experiment', 'document', 'institution', 'result', 'map', 'tour', 'view/model', 'view/models', 'view/plot',
            'view/fire', 'view/shaft', 'view/ride', 'view/activities', 'view/powers'} <= kinds
    index = pages.PageIndex(GENERATED / 'pages.json')
    found = [index.find(key, {}) for key in listed]
    found += [index.find('', {}), *(index.find('', {'m': mode}) for mode in pages.LIST_PAGES)]
    titles = [page.share_title for page in found]
    assert [t for t in titles if not t or len(t) > pages.TITLE_MAX or t == pages.SITE_NAME] == []
    assert sorted(t for t, n in Counter(titles).items() if n > 1) == []
    assert [(p.path, p.text) for p in found if not p.text or len(p.text) > pages.TEXT_MAX] == []
    assert set(share) <= set(listed)
    free = [index.find(f'view/{name}/x', {}) for name in pages.FREE_VIEWS]
    free += [index.find('view/results-story/neutrino-oscillations', {}), index.find('nothing/here', {})]
    assert [p.path for p in free if len(p.share_title) > pages.TITLE_MAX or not 0 < len(p.text) <= pages.TEXT_MAX] == []


def test_a_short_address_opens_the_page_it_stands_for():
    """`/atlas/view/agree/muon-g-2` is the plot's first panel, not a missing page; the browser's list is the same."""
    text = (ROOT / 'static' / 'atlas' / 'js' / 'state.js').read_text(encoding='utf-8')
    block = text.split('export const SHORT_VIEWS = {', 1)[1].split('};', 1)[0]
    in_browser = {a or b: c for a, b, c in re.findall(r"(?:'([^']+)'|(\w+)): '([^']+)'", block)}
    assert in_browser == pages.SHORT_VIEWS and len(in_browser) == 9
    index = pages.PageIndex(GENERATED / 'pages.json')
    for short, whole in pages.SHORT_VIEWS.items():
        assert index.find(f'view/{short}', {}) == index.find(f'view/{whole}', {}), short
        assert index.find(f'view/{whole}', {}).status == 200, whole


def test_every_view_answers_at_its_bare_address_and_every_activity_at_its_own():
    """No view of registry.js that has a page answers 404 without its optional parts, and every row of
    "Things to do" leads to a page with a heading of its own."""
    index = pages.PageIndex(GENERATED / 'pages.json')
    js = ROOT / 'static' / 'atlas' / 'js' / 'views'
    names = set(re.findall(r"\n  '?([a-z0-9-]+)'?: \{\n    title", (js / 'registry.js').read_text(encoding='utf-8')))
    assert {'agree', 'bend', 'combine', 'z-peak', 'kit', 'sees'} <= names and len(names) > 30
    assert [n for n in sorted(names) if index.find(f'view/{n}', {}).status != 200] == []
    rows = re.findall(r"href: '/atlas/([^']+)'", (js / 'activity-rows.js').read_text(encoding='utf-8'))
    titles = [index.find(key, {}).title for key in rows]
    assert len(rows) == 36 and len(set(rows)) == 36 and len(set(titles)) == 36 and 'Page not found' not in titles


def test_the_preview_of_a_shared_link_uses_the_short_title_and_the_tab_keeps_the_whole_name(base):
    listed, share = built()
    key = next(k for k in share if k.startswith('document/') and len(listed[k][0]) > pages.TITLE_MAX)
    _, _, text = fetch(f'{base}/atlas/{key}')
    head = Head(text)
    assert head.meta['og:title'] == share[key] and share[key].endswith('…')
    assert head.title == f'{listed[key][0]} · HEP Atlas'


def test_every_model_page_says_its_size_and_only_what_can_be_done_there():
    listed, _ = built()
    index = json.loads((GENERATED / 'models' / 'index.json').read_text())['models']
    assert len(index) > 100
    for slug, row in index.items():
        text = listed[f'view/model/{slug}'][1]
        assert row['size_text'].lower() in text.lower(), (slug, text)
        # a filled outline has no inside: its page has neither button
        assert ('walk into it' in text) is not bool(row.get('solid_outline')), (slug, text)
    assert 'cut it open' not in listed['view/model/opal'][1] + listed['view/model/veritas'][1]
    assert 'cut it open and walk into it' in listed['view/model/cms'][1]
    assert listed['view/models'][1].startswith(f'{len(index)} detectors ')


def test_a_model_that_draws_one_part_says_so_in_its_description():
    row = {'size_text': '2.76 m long, 1.62 m across', 'level': 'shell', 'draws': 'part'}
    detector = {'summary': {'plain': 'A detector at SLAC that recorded electron-positron collisions. ' * 4}}
    text = pages.model_text(row, {'layers': [{'name': 'Drift chamber'}]}, detector)
    assert text.startswith('One part only is drawn (Drift chamber): 2.76 m long, 1.62 m across. Turn it')
    assert 'A detector at SLAC' in text and len(text) <= pages.TEXT_MAX
    whole = pages.model_text({**row, 'draws': 'whole'}, {}, None)
    assert whole.startswith('The whole detector’s outline: ') and 'One part' not in whole
    # without `draws`, an outline of one layer names that layer rather than pass for the detector
    bare = {'size_text': '2.76 m long, 1.62 m across', 'level': 'shell'}
    assert pages.model_text(bare, {'layers': [{'name': 'Drift chamber'}]}, None).startswith('Drift chamber: 2.76 m')


def test_a_preview_never_gives_a_detector_two_lengths():
    row = {'size_text': '44 m long, 25 m across', 'level': 'layered'}
    record = {'summary': {'plain': 'A cylinder 46 metres long and 25 metres across. Layers wrap around the point.'}}
    assert pages.model_text(row, {}, record) == '44 m long, 25 m across. Turn it, cut it open and walk into it. Layers wrap around the point.'
    rounded = {'summary': {'plain': 'A tank 39 metres across and 41 metres tall.'}}
    assert pages.model_text({**row, 'size_text': '39.3 m across, 41.4 m tall'}, {}, rounded).endswith('41 metres tall.')


def test_every_shell_that_draws_one_part_says_so():
    listed, _ = built()
    # any shell, were its record to say `part`: the check below is empty until one does
    atlas = json.loads((GENERATED / 'atlas.json').read_text())
    bundles = {f'models/{path.name}': json.loads(path.read_text()) for path in (GENERATED / 'models').glob('*.json')}
    shells = {slug: {**row, 'draws': 'part', 'solid_outline': False} for slug, row in bundles['models/index.json']['models'].items() if row['level'] == 'shell'}
    said = pages.model_texts(atlas, {**bundles, 'models/index.json': {'models': shells}})
    assert len(shells) > 100
    assert [s for s in shells if not said[f'view/model/{s}'].startswith('One part only is drawn')
            or 'walk into it.' not in said[f'view/model/{s}'] or len(said[f'view/model/{s}']) > pages.TEXT_MAX] == []
    index = json.loads((GENERATED / 'models' / 'index.json').read_text())['models']
    parts = [slug for slug, row in index.items() if row.get('draws') == 'part']
    assert [s for s in parts if not listed[f'view/model/{s}'][1].startswith('One part only')] == []


def test_a_plot_page_says_how_many_papers_its_values_come_from():
    listed, _ = built()
    folder = GENERATED / 'plots'
    for row in json.loads((folder / 'index.json').read_text())['plots']:
        plot = json.loads((folder / f'{row["slug"]}.json').read_text())
        papers = set()
        for panel in plot['panels']:
            full = json.loads((GENERATED / panel['bundle']).read_text())['panel'] if 'bundle' in panel else panel
            papers |= {point['id'].split('#')[0] for point in full['points']}
        assert papers and listed[f'view/plot/{row["slug"]}'][1].endswith(
            f' Results from {len(papers)} paper{"" if len(papers) == 1 else "s"}, each cited.')


def test_two_names_that_begin_alike_are_told_apart_by_their_ends():
    alike = {f'document/tdr-{n}': [f'Deep Underground Neutrino Experiment (DUNE), Far Detector Technical Design Report, Volume {n}', 'A report.'] for n in 'AB'}
    assert pages.share_titles(alike) == {f'document/tdr-{n}': f'Deep Underground Neutrino Experiment (DUNE), Far… Volume {n}' for n in 'AB'}
    twins = {'institution/institute-of-physics': ['Institute of Physics', 'A research institute in Warsaw, Poland.'],
             'institution/institute-of-physics-hanoi': ['Institute of Physics', 'A research institute in Hanoi, Vietnam.'],
             'facility/x-site': ['X Site', 'A site.'], 'site/x-site': ['X Site', 'A site.']}
    assert pages.share_titles(twins) == {'institution/institute-of-physics-hanoi': 'Institute of Physics (Hanoi)',
                                         'site/x-site': 'X Site (location)'}


def test_a_plot_panel_is_described_by_what_it_shows():
    listed, share = built()
    title, text = listed['view/plot/proton-decay/invisible']
    assert text.startswith('A neutron in an atomic nucleus') and 'proton' not in text, 'this panel is not about the proton'
    assert share['view/plot/sterile-neutrinos/electron'].startswith('Electron neutrinos disappearing · ')
    assert [key for key, (_, words) in listed.items() if key.startswith('view/plot/') and words.count('cited') > 1] == []


def test_no_description_begins_with_the_wrong_article():
    listed, _ = built()
    assert [key for key, (_, text) in listed.items() if key.startswith('institution/') and re.match(r'A [aeio]', text)] == []
    assert [key for key, (_, text) in listed.items() if re.search(r': a [aeio]\w+ in the HEP Atlas', text)] == []


def test_long_text_is_cut_at_a_sentence_or_a_word():
    first = 'It measures the mass of the W boson in the U.S. Fermilab ring, e.g. With great care, over many years.'
    assert pages.fit_text(f'{first} {"More words follow here. " * 9}', 110) == first
    cut = pages.fit_text('word ' * 60)
    assert cut.endswith('word…') and len(cut) <= pages.TEXT_MAX
    assert pages.fit_title('A' * 30 + ' ' + 'B' * 40 + ', inside and out') == 'A' * 30 + '…, inside and out'


def test_two_detectors_in_one_room_are_named_in_the_preview(base):
    _, _, text = fetch(f'{base}/atlas/view/room/cms,atlas')
    head = Head(text)
    assert head.meta['og:title'] == 'CMS and ATLAS in one room' and head.meta['robots'] == 'noindex'


def test_the_page_file_on_disk_describes_the_globe_as_the_server_does():
    head = Head((ROOT / 'static' / 'atlas' / 'index.html').read_text(encoding='utf-8'))
    assert head.meta['description'] == pages.HOME_TEXT
