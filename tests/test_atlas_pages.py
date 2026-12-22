"""Every page of the Atlas has its own address, title, description and link preview.

The server writes them into the HTML (hepgraph/atlas/pages.py) for whatever reads only that:
a link preview, a search engine. The browser sets the same titles (js/page-title.js).
"""
from __future__ import annotations

from html.parser import HTMLParser
import json
from pathlib import Path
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
      const loader = { getResults: async () => read('results'), getDocuments: async () => read('documents'), getInstitutions: async () => read('institutions') };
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
