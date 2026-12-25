"""The seminar kit (/atlas/view/kit): its ready-made lists, and what goes into the archive.

The ready-made kits in data/atlas/models/seminar-kits.json hold no numbers, only addresses, so the
check is that each address has something behind it. The archive's parts (merged references, captions,
CSV, ZIP) are built by static/atlas/js/views/kit-model.js and research/kit-store.js, run under Node.
The page itself is checked in tests/browser_atlas_kit.cjs.
"""
from __future__ import annotations

import copy
import io
import json
import shutil
import subprocess
import zipfile
from pathlib import Path

import pytest

from hepgraph.atlas import models
from hepgraph.atlas.load import load_atlas

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / 'static' / 'atlas' / 'js'
NODE = shutil.which('node')

SCRIPT = r"""
const dir = process.argv[1];
const model = await import(`${dir}/views/kit-model.js`);
const store = await import(`${dir}/research/kit-store.js`);
const { citationFor } = await import(`${dir}/research/bibtex.js`);
const warning = await import(`${dir}/research/kit-warning.js`);
const gather = await import(`${dir}/research/kit-gather.js`);

const entry = (record) => {
  const made = citationFor(record);
  const from = record.publication;
  return { key: made.key, text: made.text, fields: made.fields, arxiv: from.arxiv, doi: from.doi };
};
const paper = { type: 'result', id: 'result:katrin-2025', title: 'Direct neutrino-mass measurement', date: '2024-06-19',
  date_kind: 'preprint', publication: { arxiv: '2406.13516', doi: '10.1126/science.adq9592' } };
const asPlot = entry({ ...paper, id: 'measurement:katrin-5', publication: { arxiv: '2406.13516v2' } });
const byDoi = entry({ ...paper, id: 'source:science', publication: { doi: '10.1126/SCIENCE.ADQ9592' } });
const asResult = entry(paper);
const other = entry({ ...paper, id: 'result:katrin-2025', publication: { arxiv: '2105.08533' } });
// Item 1 knows the paper by arXiv only, item 2 by DOI only, item 3 by both; item 4 is another
// paper that asks for the same key.
const merged = model.mergeReferences([[asPlot], [byDoi], [asResult], [other]]);

const items = [{
  title: 'Neutrino mass: m_β, "direct"', link: 'https://x.test/atlas/view/plot/neutrino-mass', caption: 'Limits.',
  warning: 'Made-up events: not data.', rows: [{ quantity: 'mass', value: '< 0.45', unit: 'eV', quote: 'a "quoted", line',
    reference: 'arXiv:2406.13516v2', url: 'https://s.test/a' }],
  keys: ['katrin-2025'],
}, { title: 'A table', link: 'https://x.test/atlas/view/compare/a,b', caption: 'Two.', rows: [], keys: [] }];
items[0].captionFull = model.captionText(items[0], items[0].keys);
items[1].captionFull = model.captionText(items[1], items[1].keys);
items[0].pictureFile = 'pictures/01-a.png';
items[1].noPicture = 'a table';

const png = new Uint8Array(70000).map((_, i) => (i * 31) % 251);
const zip = model.makeZip([{ name: 'captions.txt', data: model.captionsFile('My talk ν', items) }, { name: 'pictures/01-a.png', data: png }],
  new Date(2026, 11, 25, 10, 30, 0));

const held = new Map();
globalThis.localStorage = { getItem: (k) => held.get(k) ?? null, setItem: (k, v) => held.set(k, v) };
const added = [store.tray.add('view/plot/w-mass'), store.tray.add('view/plot/w-mass'), store.tray.add('result/a-b')];
for (let n = 0; n < 40; n += 1) store.tray.add(`result/r-${n}`);

process.stdout.write(JSON.stringify({
  merged: { keys: merged.keys, entries: merged.entries.map((e) => [e.key, e.text]) },
  bib: model.bibText(merged.entries),
  captions: model.captionsFile('My talk', items),
  numbers: model.numbersCsv({ title: 'My talk', version: 'v', accessed: '2026-12-25', link: 'l' }, items, merged.entries),
  zip: Buffer.from(zip).toString('base64'),
  crc: model.crc32(new TextEncoder().encode('123456789')),
  address: store.itemFromAddress('/atlas/view/model/cms', '?mc=0&theme=projector&kt1=a&embed=1&y=2026'),
  dated: store.itemFromAddress('/atlas/view/compare/a,b', '?y=2012'),
  globe: store.itemFromAddress('/atlas/', ''),
  record: store.itemFromAddress('/atlas/experiment/dune', '?y=2026'),
  decoded: store.decodeItems('view/plot/w-mass;javascript:alert(1);view/plot/w-mass;../x;result/a;'),
  kinds: ['view/plot/w-mass/first', 'view/compare/a,b', 'view/model/cms', 'view/sees/icecube', 'result/a', 'document/a',
    'experiment/a', 'map/cern', 'globe', 'tour/a?step=2'].map((k) => store.parseItem(k).kind),
  added, held: store.tray.read().items.length, last: store.tray.add('result/one-more'),
  warnings: ['view/sees/icecube', 'view/discovery/higgs', 'view/fire', 'view/design', 'view/powers', 'view/limits/spin-independent?wp=1',
    'view/limits/spin-independent', 'view/plot/w-mass']
    .map((k) => warning.warningFor(store.parseItem(k))),
  sources: model.sourcesFile([{ rows: [{ sources: [{ title: 'One', url: 'https://s.test/1' }, { title: 'Two', url: 'https://s.test/2' }] },
    { sources: [{ title: 'One', url: 'https://s.test/1' }] }] }]),
  words: [{ display: '8 GeV', value: 8 }, { label: 'operation', start: '2010', end: null, status: 'active' },
    { lat: -22.9, lon: -67.7 }, { energy: { display: '400 GeV/c' }, particle: 'proton' }, ['a', 'b'], 0, null].map(gather.shown),
  ids: ['https://arxiv.org/abs/1202.2192', 'https://arxiv.org/pdf/1207.7214v1', 'https://arxiv.org/abs/hep-ex/0101036',
    'https://doi.org/10.1126/science.adq9592', 'https://example.test/abs/1202.2192'].map((url) => gather.idsOfSource({ url })),
}));
"""


@pytest.fixture(scope='module')
def out() -> dict:
    if NODE is None:
        pytest.skip('node is not installed')
    run = subprocess.run([NODE, '--input-type=module', '-e', SCRIPT, JS.as_uri()],
                         capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout)


def test_one_paper_is_listed_once_whatever_it_is_known_by(out: dict) -> None:
    merged = out['merged']
    assert [key for key, _ in merged['entries']] == ['katrin-2025', 'katrin-2025-2']
    assert merged['keys'] == [['katrin-2025'], ['katrin-2025'], ['katrin-2025'], ['katrin-2025-2']]
    first = merged['entries'][0][1]
    assert first.startswith('@misc{katrin-2025,') and '10.1126/science.adq9592' in first and '2406.13516' in first
    assert merged['entries'][1][1].startswith('@misc{katrin-2025-2,')
    assert out['bib'].count('@misc{') == 2 and out['bib'].count('{') == out['bib'].count('}')


def test_captions_carry_the_warning_the_references_and_the_link(out: dict) -> None:
    text = out['captions']
    assert ('Limits. Made-up events: not data. References: [katrin-2025]. '
            'HEP Atlas, https://x.test/atlas/view/plot/neutrino-mass') in text
    assert 'Picture: pictures/01-a.png' in text and 'Picture: none (a table)' in text


def test_the_numbers_have_their_words_and_sources(out: dict) -> None:
    lines = out['numbers'].lstrip('﻿').split('\r\n')
    header = next(i for i, line in enumerate(lines) if line.startswith('item,'))
    assert lines[header + 1] == ('1,"Neutrino mass: m_β, ""direct""",mass,< 0.45,eV,"a ""quoted"", line",,,arXiv:2406.13516v2,katrin-2025,'
                                 'https://s.test/a,https://x.test/atlas/view/plot/neutrino-mass')
    assert lines[header + 2].startswith('2,A table,no numbers: open the link,')


def test_the_archive_opens(out: dict) -> None:
    import base64
    assert out['crc'] == 0xCBF43926  # the CRC-32 check value
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(out['zip']))) as archive:
        assert archive.testzip() is None
        assert archive.namelist() == ['captions.txt', 'pictures/01-a.png']
        assert archive.read('captions.txt').decode('utf-8').startswith('My talk ν')
        assert archive.read('pictures/01-a.png') == bytes((i * 31) % 251 for i in range(70000))


def test_the_tray_and_the_address(out: dict) -> None:
    assert out['address'] == 'view/model/cms?mc=0' and out['globe'] == 'globe'
    assert out['record'] == 'experiment/dune'  # one item, whatever year the bar stood at
    assert out['dated'] == 'view/compare/a,b?y=2012'
    assert out['decoded'] == ['view/plot/w-mass', 'result/a']
    assert out['kinds'] == ['plot', 'compare', 'model', 'page', 'result', 'document', 'record', 'map', 'globe', 'page']
    assert out['added'] == ['added', 'there', 'added'] and out['held'] == 40 and out['last'] == 'full'
    assert [bool(w) for w in out['warnings']] == [True] * 6 + [False] * 2


def test_a_record_reads_in_words_and_names_every_source(out: dict) -> None:
    assert out['words'] == ['8 GeV', 'label: operation; start: 2010; status: active', 'lat: -22.9; lon: -67.7',
                            'energy: 400 GeV/c; particle: proton', 'a, b', '0', '']
    assert out['sources'] == 'One\n  https://s.test/1\nTwo\n  https://s.test/2\n'
    assert out['ids'] == [{'arxiv': '1202.2192'}, {'arxiv': '1207.7214'}, {'arxiv': 'hep-ex/0101036'},
                          {'doi': '10.1126/science.adq9592'}, {}]


@pytest.fixture(scope='module')
def atlas():
    return load_atlas(ROOT / 'data' / 'atlas')


def test_every_ready_made_address_has_something_behind_it(atlas) -> None:
    record = atlas.models['seminar-kits']
    assert len(record['kits']) >= 5
    assert models._kits(atlas, record).problems == []


@pytest.mark.parametrize('address', [
    'view/plot/no-such-plot', 'view/plot/w-mass/no-such-panel', 'view/model/no-such', 'result/no-such',
    'document/no-such', 'view/compare/atlas', 'view/compare/atlas,no-such', 'view/nowhere',
])
def test_the_validator_refuses_a_dead_address(atlas, address: str) -> None:
    record = copy.deepcopy(atlas.models['seminar-kits'])
    record['kits'][0]['items'].append(address)
    assert [p[0] for p in models._kits(atlas, record).problems] == ['model-kit-item']


def test_the_kits_are_built_and_have_pages(atlas) -> None:
    from hepgraph.atlas import pages
    bundles = models.build_bundles(atlas)
    assert 'seminar-kits' not in bundles['models/index.json']['models']
    listed = pages.kit_pages(bundles)
    assert 'view/kit/neutrino-mass' in listed and len(listed) == len(atlas.models['seminar-kits']['kits'])
