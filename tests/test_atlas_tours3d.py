"""3D tour steps (models 5.7 part 1): a step may open a walk-in model in a given state,
and the tour "CMS from the inside out" says only what its quotes say."""
from __future__ import annotations

import copy
import datetime
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import tours as T
from hepgraph.atlas.load import DATA_DIR, load_atlas

BUILD_DATE = '2026-12-22'
JS = Path(__file__).resolve().parent.parent / 'static' / 'atlas' / 'js'
NODE = shutil.which('node')
needs_node = pytest.mark.skipif(NODE is None, reason='node is not installed')


def _node(script: str, payload: object = None):
    """Run an ES module script (argv[1] is static/atlas/js) and read the JSON it prints."""
    done = subprocess.run([NODE, '--input-type=module', '-e', script, str(JS)], input=json.dumps(payload),
                          capture_output=True, text=True, timeout=120)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)
SLUG = 'cms-from-the-inside-out'
#: The order a reader is walked in: from the collision point outwards, then the whole.
PARTS = ['pixel-barrel', 'strip-tracker', 'ecal-barrel', 'hcal-barrel', 'solenoid', 'yoke-barrel', None]


@pytest.fixture(scope='module')
def atlas():
    return load_atlas(DATA_DIR)


@pytest.fixture(scope='module')
def tour(atlas):
    return atlas.get(f'tour:{SLUG}')


def _rules(atlas, record):
    return {i.rule for i in T.validate_tour(atlas, record, datetime.date.fromisoformat(BUILD_DATE))}


def test_the_tour_walks_cms_from_the_collision_point_outwards(atlas, tour) -> None:
    views = [step['view'] for step in tour['steps']]
    assert all(view['name'] == 'model' and view['arg'] == 'cms' for view in views)
    assert [view['state'].get('layer') for view in views] == PARTS
    assert views[0]['state']['walk'] == 0, 'the first step stands at the collision point'
    assert views[-1]['state'] == {'cut': False}, 'the last step is the whole detector'
    radius = {layer['id']: layer['dims']['r_in'] for layer in atlas.models['cms']['layers'] if 'r_in' in layer['dims']}
    assert set(PARTS[:4]) <= set(radius)
    assert _rules(atlas, tour) == set()


def test_each_size_in_the_tour_is_one_the_model_quotes(atlas, tour) -> None:
    model = atlas.models['cms']
    quotes = {q['quote'] for layer in model['layers'] for q in layer['dims'].values() if q.get('quote')}
    with_numbers = [c for step in tour['steps'][:-1] for c in step['claims']
                    if T.number_tokens(c['covers'])]
    assert with_numbers, 'the steps state sizes'
    for claim in with_numbers:
        assert claim['quote'] in quotes, claim['covers']


@pytest.mark.parametrize('state, rule', [
    ({'layer': 'no-such-part'}, 'tour-view-state'),
    ({'cut': 'yes'}, 'tour-view-state'),
    ({'walk': 101}, 'tour-view-state'),
    ({'walk': True}, 'tour-view-state'),
    ({'zoom': 2}, 'tour-view-state'),
])
def test_a_wrong_model_state_is_an_error(atlas, tour, state, rule) -> None:
    record = copy.deepcopy(tour)
    record['steps'][1]['view']['state'] = state
    assert rule in _rules(atlas, record)


def test_an_unknown_model_and_a_state_on_another_view_are_errors(atlas, tour) -> None:
    record = copy.deepcopy(tour)
    record['steps'][1]['view'] = {'name': 'model', 'arg': 'no-such-detector'}
    assert 'tour-view-arg' in _rules(atlas, record)
    record['steps'][1]['view'] = {'name': 'underground', 'arg': '', 'state': {}}
    assert 'tour-view' in _rules(atlas, record)


def test_a_model_step_href_uses_the_names_state_js_reads() -> None:
    view = {'name': 'model', 'arg': 'cms', 'state': {'layer': 'solenoid', 'cut': True, 'walk': 35}}
    assert T.step_href({'view': view}) == '?ml=solenoid&mc=1&mi=35#/view/model/cms'
    assert T.step_href({'view': {'name': 'model', 'arg': 'cms', 'state': {'cut': False}}}) == '?mc=0#/view/model/cms'
    assert T.step_href({'view': {'name': 'model', 'arg': 'cms'}}) == '#/view/model/cms'


# ------------------------------------------------------- what runs in the browser, under Node
@needs_node
def test_the_player_reads_each_step_back_as_what_the_model_page_is_asked(tour) -> None:
    hrefs = [{'href': T.step_href(step)} for step in tour['steps']]
    got = _node("""
import fs from 'node:fs';
const { stepTarget } = await import(`${process.argv[1]}/tour-data.js`);
console.log(JSON.stringify(JSON.parse(fs.readFileSync(0, 'utf8')).map(stepTarget)));
""", hrefs)
    for step, target in zip(tour['steps'], got):
        state = step['view']['state']
        assert target['stage'] == 'view' or target['entity']['type'] == 'view'
        assert target['entity']['slug'] == 'model/cms'
        assert target['modelView'] == {'layer': state.get('layer'), 'hidden': [], 'cut': state.get('cut'),
                                       'walk': state.get('walk')}, step['id']


TILT_SCRIPT = r"""
const listeners = new Set();
let timers = [];
globalThis.DeviceOrientationEvent = class {};
globalThis.window = {
  DeviceOrientationEvent: globalThis.DeviceOrientationEvent,
  matchMedia: () => ({ matches: true }),
  setTimeout: (fn) => { timers.push(fn); return timers.length; },
  clearTimeout: () => { timers = []; },
  addEventListener: (type, fn) => listeners.add(fn),
  removeEventListener: (type, fn) => listeners.delete(fn),
};
const { viewDirection, createTilt } = await import(`${process.argv[1]}/views/model-tilt.js`);
const button = () => {
  const b = { hidden: false, attributes: {}, press: null };
  b.setAttribute = (k, v) => { b.attributes[k] = v; };
  b.addEventListener = (type, fn) => { b.press = fn; };
  return b;
};
const send = (alpha, beta, gamma = 0) => [...listeners].forEach((fn) => fn({ alpha, beta, gamma }));
const out = {};
out.upright = viewDirection({ alpha: 0, beta: 90, gamma: 0 });
out.turnedRight = viewDirection({ alpha: 330, beta: 90, gamma: 0 });
out.tipped = viewDirection({ alpha: 0, beta: 102, gamma: 0 });
out.flat = viewDirection({ alpha: 0, beta: 0, gamma: 0 });
out.sideways = viewDirection({ alpha: 90, beta: 0, gamma: -90 }); // held on its side (landscape)

const turns = [];
const one = button();
const tilt = createTilt({ button: one, turn: (by) => turns.push(by) });
out.hiddenOutside = one.hidden;
tilt.sync(true);
out.shownWalking = !one.hidden;
out.listeningBeforePress = listeners.size;
await one.press();
send(190, 90); // heading 170 degrees, facing nearly south
send(160, 90); // heading -160: 30 degrees to the right, not 330 to the left
send(160, 102);
out.turns = turns.slice();
tilt.sync(false);
out.listeningOutside = listeners.size;

let asked = 0;
window.DeviceOrientationEvent.requestPermission = async () => { asked += 1; return 'denied'; };
const two = button();
const refused = createTilt({ button: two, turn: () => {} });
refused.sync(true);
out.askedBeforePress = asked;
await two.press();
out.refused = { asked, hidden: two.hidden, listening: listeners.size };

delete window.DeviceOrientationEvent.requestPermission;
const three = button();
const silent = createTilt({ button: three, turn: () => {} });
silent.sync(true);
await three.press();
timers.forEach((fn) => fn()); // no reading ever came
out.silent = { hidden: three.hidden, listening: listeners.size };
console.log(JSON.stringify(out));
"""


@needs_node
def test_tilt_maps_the_way_the_phone_is_held_to_a_turn_of_the_gaze() -> None:
    got = _node(TILT_SCRIPT)
    near = lambda d: (round(d['heading'], 6), round(d['elevation'], 6))
    assert near(got['upright']) == (0, 0), 'upright, facing north, looks level'
    assert near(got['turnedRight']) == (30, 0), 'alpha falls as the phone turns right'
    assert near(got['tipped']) == (0, 12)
    assert round(got['flat']['elevation'], 6) == -90, 'flat on a table, the back looks down'
    assert near(got['sideways']) == (0, 0), 'the screen turned to landscape looks the same way'
    assert got['hiddenOutside'] and got['shownWalking'] and got['listeningBeforePress'] == 0
    steps = [(round(t['turn'], 6), round(t['tilt'], 6)) for t in got['turns']]
    assert steps == [(30, 0), (0, 12)], 'the first reading is straight ahead; after it, changes only'
    assert got['listeningOutside'] == 0
    assert got['askedBeforePress'] == 0
    assert got['refused'] == {'asked': 1, 'hidden': True, 'listening': 0}
    assert got['silent'] == {'hidden': True, 'listening': 0}


@needs_node
@pytest.mark.parametrize('width, height, tile', [(4000, 2400, 1536), (1800, 1200, 512), (900, 700, 4096),
                                                 (3801, 2311, 1536)])
def test_the_tiles_of_a_large_picture_cover_it_once(width, height, tile) -> None:
    plan = _node("""
const { tilePlan } = await import(`${process.argv[1]}/model3d/tiles.js`);
console.log(JSON.stringify(tilePlan(""" + f'{width}, {height}, {tile}' + """, 64)));
""")
    view = plan['view']
    assert view == {'width': min(tile, width) + 128, 'height': min(tile, height) + 128}
    assert sum(t['width'] * t['height'] for t in plan['tiles']) == width * height
    xs = sorted({(t['x'], t['width']) for t in plan['tiles']})
    ys = sorted({(t['y'], t['height']) for t in plan['tiles']})
    for spans, whole in ((xs, width), (ys, height)):
        assert spans[0][0] == 0 and spans[-1][0] + spans[-1][1] == whole
        assert all(a + w == b for (a, w), (b, _) in zip(spans, spans[1:])), 'no gap, no overlap'
    assert len(plan['tiles']) == len(xs) * len(ys)
    for t in plan['tiles']:
        assert (t['offsetX'], t['offsetY']) == (t['x'] - 64, t['y'] - 64)
        assert t['width'] <= view['width'] - 128 and t['height'] <= view['height'] - 128


# A canvas that draws nothing and remembers where everything went.
POSTER_SCRIPT = r"""
import fs from 'node:fs';
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const sheets = [];
const context = (canvas) => ({
  canvas, font: '10px x', drawn: [], written: [],
  px() { return Number(/(\d+)px/.exec(this.font)[1]); },
  measureText(words) { return { width: words.length * this.px() * 0.55 }; },
  fillText(words, x, y) { this.written.push({ words, x, y, px: this.px(), right: x + this.measureText(words).width }); },
  fillRect() {},
  drawImage(image, ...at) { this.drawn.push(at); },
});
globalThis.window = { location: { hostname: 'atlas.invalid' }, getComputedStyle: () => ({ getPropertyValue: () => '' }) };
globalThis.document = {
  documentElement: {},
  querySelectorAll: () => [],
  createElement: () => {
    const canvas = { width: 0, height: 0 };
    canvas.getContext = () => (canvas.ctx ??= context(canvas));
    sheets.push(canvas);
    return canvas;
  },
};
const { composePoster, LONG_SIDE, SHORT_SIDE } = await import(`${process.argv[1]}/export-poster.js`);
const out = [];
for (const c of input) {
  const made = await composePoster({ kind: 'figure', title: c.title, subtitle: 'What it is', timeline: c.timeless ? null : { label: 'Timeline year', value: '1975' } }, {
    compose: async () => ({
      canvas: { width: c.width, height: c.height },
      notes: ['A note about the figure.', ...(c.notes || []), ...c.sources],
      poster: { size: '21.6 m long', legend: c.legend },
    }),
    citation: 'HEP Atlas, the citation line', address: 'atlas.invalid/view/x', fontFamily: 'x',
  });
  const ctx = made.canvas.ctx;
  out.push({
    long: LONG_SIDE, short: SHORT_SIDE, width: made.canvas.width, height: made.canvas.height,
    picture: made.boxes.picture, written: ctx.written, texts: made.texts,
  });
}
console.log(JSON.stringify(out));
"""


@needs_node
def test_the_poster_sheet_holds_the_picture_and_every_word() -> None:
    legend = [{'colour': '#fff', 'label': f'Role {i}'} for i in range(8)]
    some = [f'Source: Paper number {i}. https://example.org/{"a" * 60}/{i}' for i in range(6)]
    many = [f'Source: Paper number {i}. https://example.org/{"a" * 90}/{i}' for i in range(200)]
    cases = [
        {'title': 'A wide picture', 'width': 3800, 'height': 1900, 'sources': some, 'legend': legend},
        {'title': 'A tall picture', 'width': 1500, 'height': 2600, 'sources': some, 'legend': legend},
        {'title': 'A very long list ' * 8, 'width': 3800, 'height': 2400, 'sources': many, 'legend': legend},
        {'title': 'Many notes', 'width': 3800, 'height': 2400, 'sources': some, 'legend': legend,
         'notes': [f'Note number {i}.' for i in range(30)]},
    ]
    sheets = _node(POSTER_SCRIPT, cases)
    for case, sheet in zip(cases, sheets):
        long, short = sheet['long'], sheet['short']
        assert (long, short) == (4000, 2828), 'the shape of A3'
        tall = case['height'] > case['width']
        assert (sheet['width'], sheet['height']) == ((short, long) if tall else (long, short))
        left, top, width, height = sheet['picture']
        assert width / height == pytest.approx(case['width'] / case['height'], rel=0.01), 'not stretched'
        assert left >= 100 and left + width <= sheet['width'] - 100
        assert top >= 0 and top + height <= sheet['height']
        assert height > 0.3 * sheet['height'] or width > 0.9 * (sheet['width'] - 200), 'the picture is large'
        for word in sheet['written']:
            assert 0 < word['y'] <= sheet['height'] and word['x'] >= 100, word
            assert word['right'] <= sheet['width'] - 100 + 1, word
            inside = left < word['right'] and word['x'] < left + width and top < word['y'] - word['px'] and word['y'] < top + height
            assert not inside, f'words over the picture: {word["words"]}'
        words = ' '.join(sheet['texts'])
        for wanted in (case['title'].split()[0], 'What it is', '21.6 m long', 'Role 7', 'A note about the figure.',
                       'Sources', 'Paper number 0', 'HEP Atlas, the citation line', '1975', 'Timeline year'):
            assert wanted in words, wanted
    assert '…and 18 more, at atlas.invalid/view/x' in ' '.join(sheets[3]['texts']), 'notes left out are counted'
    for sheet in sheets:
        assert sheet['texts'][-1] == 'atlas.invalid/view/x', 'where to open the view'
        year = next(w for w in sheet['written'] if w['words'] == '1975')
        assert all(w['right'] < year['x'] for w in sheet['written'] if w is not year and w['y'] == year['y']), 'beside the title'
    assert 'more, listed at atlas.invalid/view/x' in ' '.join(sheets[2]['texts']), 'a list too long says so'


@needs_node
def test_a_poster_whose_notes_name_no_source_lists_the_links_on_screen() -> None:
    script = r"""
import fs from 'node:fs';
const { posterWords } = await import(`${process.argv[1]}/export-poster.js`);
const cases = JSON.parse(fs.readFileSync(0, 'utf8'));
console.log(JSON.stringify(cases.map((c) => posterWords('figure', c.notes, [], 'atlas.invalid/view/x', c.links))));
"""
    link, own = 'Source: A paper on screen. https://example.org/1', 'Source: A paper in the notes. https://example.org/2'
    linked, noted, neither = _node(script, [
        {'notes': ['A note.'], 'links': [link]},
        {'notes': ['A note.', own], 'links': [link]},
        {'notes': ['A note.'], 'links': []},
    ])
    assert linked == {'about': ['A note.'], 'sources': [link]}
    assert noted == {'about': ['A note.'], 'sources': [own]}
    assert len(neither['sources']) == 1 and 'atlas.invalid/view/x' in neither['sources'][0]


@needs_node
def test_a_view_that_does_not_read_the_year_prints_none() -> None:
    """A big "2026, Timeline year" over CMS "as described in its 2008 detector paper" reads as CMS in 2026."""
    got = _node("""
const { timelineFor } = await import(`${process.argv[1]}/export.js`);
const input = JSON.parse((await import('node:fs')).readFileSync(0, 'utf8'));
console.log(JSON.stringify(input.map((view) => timelineFor({ year: 2026 }, view)?.value ?? null)));
""", ['model/cms', 'room/cms,lz', 'sees/icecube', 'design', 'discovery/higgs', 'beam-section/lbnf', None])
    assert got == [None, None, None, None, None, '2026', '2026']
    [sheet] = _node(POSTER_SCRIPT, [{'title': 'CMS', 'width': 3800, 'height': 1900, 'sources': ['Source: A paper.'],
                                    'legend': [], 'timeless': True}])
    assert 'Timeline year' not in sheet['texts'] and '1975' not in sheet['texts'] and 'CMS' in sheet['texts']
