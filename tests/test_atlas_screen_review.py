"""Words and geometry the screen review found wrong, checked without a browser.

  * a topic's places are all on the free part of the stage, at laptop and phone sizes, and a
    topic too wide for one view still has one of them there;
  * "Completed" matches records that finished before the selected year, counts never add
    places to experiments, and a beam obeys the filters;
  * a parent topic lights its sub-topics' places;
  * search puts a topic whose name starts with the query first, keeps one beam section in the
    first ten, and names a view by what it is;
  * the controls the about page names exist in the Atlas.

The browser modules run under Node (skipped when Node is not installed).
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
STATIC = ROOT / "static" / "atlas"
JS = STATIC / "js"
DATA = ROOT / "data" / "atlas"
NODE = shutil.which("node")

NODE_SCRIPT = r"""
import fs from 'node:fs';
const js = process.argv[1];
const { atlas, search, results } = JSON.parse(fs.readFileSync(0, 'utf8'));
const model = await import(`${js}/model.js`);
const filters = await import(`${js}/filters.js`);
const rank = await import(`${js}/searchrank.js`);
const views = await import(`${js}/views/registry.js`);
const out = {};

// The free stage: the canvas's height and the half sizes a fit may use.
const BOXES = {
  laptop: { height: 777, halfW: 480, halfH: 348 },
  phone: { height: 675, halfW: 140, halfH: 110 },
};
out.topics = [];
for (const id of Object.keys(atlas.topics)) {
  const points = model.markerPoints(atlas, model.topicMarkerIds(atlas, id));
  if (!points.length) continue;
  for (const [size, box] of Object.entries(BOXES)) {
    const view = model.frameFor(points, box);
    const inside = points.filter((p) => model.insideBox({ lat: view.lat, lon: view.lng }, p, view.altitude, box)).length;
    out.topics.push({ id, size, whole: view.whole, inside, of: points.length });
  }
}

const lit = (id) => model.topicMarkerIds(atlas, id).size;
out.parent = [lit('topic:neutrino-physics'), lit('topic:neutrino-oscillations'),
  model.topicFamily(atlas, 'topic:neutrino-physics').has('topic:neutrino-oscillations')];

const now = { year: 2026 };
const index = filters.buildTopicIndex(atlas.topics);
const completed = { ...filters.emptyFilterState(), era: ['completed'] };
const counts = filters.computeOptionCounts(atlas, now);
out.completed = {
  count: counts.era.completed,
  places: Object.values(atlas.facilities).filter((f) => filters.facilityMatches(f, completed, now)).length,
  experiments: Object.values(atlas.experiments).filter((e) => filters.experimentMatches(e, completed, now, index)).length,
  notYet: filters.statusForFilter([[1000, 1100, 'active', 'certain']], now),
  ended: filters.statusForFilter([[0, 10, 'active', 'certain']], now),
  labels: [filters.countLabel('status', undefined), filters.countLabel('region', undefined), filters.countLabel('topic', 1)],
};
const beams = (f) => Object.values(atlas.beamlines).filter((b) => filters.beamlineMatches(b, f, now, atlas, index)).map((b) => b.id);
out.beams = {
  all: beams(filters.emptyFilterState()).length,
  africa: beams({ ...filters.emptyFilterState(), region: ['Africa'] }).length,
  completed: beams(completed),
};

const entries = [...search.entries.map(([type, id, name, aliases, subtitle]) => ({ type, id, name, aliases, subtitle })),
  ...views.viewSearchEntries(atlas)];
const match = rank.createMatcher(entries, rank.buildRelatedTopics(atlas, Object.values(results).filter((r) => r && r.id)));
const first = match('neutrino', 10);
out.search = {
  first: first[0].entry.id,
  beams: first.filter((r) => r.entry.id.startsWith('view:beam-section/')).length,
  asked: match('beam through the earth', 10).filter((r) => r.entry.id.startsWith('view:beam-section/')).length,
  words: [rank.typeWord({ type: 'view', id: 'view:plot/x', name: 'How heavy is a neutrino?' }),
    rank.typeWord({ type: 'detector', id: 'detector:atlas', name: 'ATLAS detector' }),
    rank.typeWord({ type: 'experiment', id: 'experiment:atlas', name: 'ATLAS' })],
};
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def out() -> dict:
    if NODE is None:
        pytest.skip("node is not installed")
    from hepgraph.atlas.build import build

    built = build(DATA, STATIC / "generated", check=True)
    payload = {name: json.loads(built.files[f"{name}.json"]) for name in ("atlas", "search", "results")}
    result = subprocess.run(
        [NODE, "--input-type=module", "-e", NODE_SCRIPT, str(JS)],
        input=json.dumps(payload), capture_output=True, text=True, check=True, timeout=300,
    )
    return json.loads(result.stdout)


def test_every_topic_has_a_lit_place_on_the_free_stage_and_a_whole_view_has_them_all(out: dict) -> None:
    assert len(out["topics"]) > 40
    for row in out["topics"]:
        assert row["inside"] >= 1, row
        if row["whole"]:
            assert row["inside"] == row["of"], row
    dark = [row for row in out["topics"] if row["id"] == "topic:dark-energy"]
    assert dark and all(row["whole"] for row in dark if row["size"] == "laptop"), dark


def test_a_parent_topic_lights_its_sub_topics(out: dict) -> None:
    parent, child, in_family = out["parent"]
    assert in_family and parent >= child > 0


def test_completed_finds_what_finished_before_the_year(out: dict) -> None:
    c = out["completed"]
    assert c["places"] > 0 and c["experiments"] > 200
    assert c["count"] == {"places": c["places"], "experiments": c["experiments"]}
    assert c["notYet"] is None and c["ended"]["status"] == "completed" and c["ended"]["ended"]
    assert c["labels"] == ["0 places, 0 experiments", "0", "1 experiment"]


def test_beams_obey_the_filters(out: dict) -> None:
    b = out["beams"]
    assert b["all"] >= 5 and b["africa"] == 0
    assert "beamline:cngs" in b["completed"] and len(b["completed"]) < b["all"]


def test_search_leads_with_the_topic_and_keeps_one_beam_section(out: dict) -> None:
    s = out["search"]
    assert s["first"] == "topic:neutrino-physics"
    assert s["beams"] <= 1 < s["asked"]
    assert s["words"] == ["Plot", "", "Experiment"]


def test_the_controls_the_about_page_names_exist(out: dict) -> None:
    about = (STATIC / "about.html").read_text(encoding="utf-8")
    names = {re.sub(r"\s+", " ", name).strip() for name in re.findall(r'<em class="ui-name">([^<]+)</em>', about)}
    assert {"Menu", "Projector", "Save image", "Reading level", "Start", "Partial coverage"} <= names
    screen = "".join((STATIC / path).read_text(encoding="utf-8") for path in ("index.html", "js/summary.js"))
    for name in names:
        assert name in screen, f"the about page names a control the Atlas does not have: {name}"
    for gone in ("Views &amp; filters", "Export image", "Start-here card"):
        assert gone not in about
