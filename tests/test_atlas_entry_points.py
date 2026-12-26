"""Every new page can be reached: the search box's rows for the views, and the links a record's
panel offers into the walk-in pages.  Runs the browser's own modules in Node over a built data tree."""
from __future__ import annotations

import json
from pathlib import Path
import shutil
import subprocess

import pytest

from atlas_records import whole_atlas

from hepgraph.atlas.build import build
from hepgraph.atlas import load

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="Node is not installed")

SCRIPT = """
import { readFileSync } from 'node:fs';
const js = process.argv[1];
const { atlas, search, models } = JSON.parse(readFileSync(0, 'utf8'));
const at = (name) => import(new URL(name, js).href);
const registry = await at('views/registry.js');
const { createMatcher, typeWord } = await at('searchrank.js');
const rows = await at('views/activity-rows.js');
const plots = await at('views/plot-rows.js');
const { entryLinks } = await at('entry-links.js');

const views = registry.viewSearchEntries(atlas);
const match = createMatcher([...search, ...views]);
const first = (query) => match(query, 3).map((hit) => hit.entry.id);
const queries = {};
for (const activity of rows.ACTIVITY_ROWS) {
  for (const words of [activity.title, ...(rows.ACTIVITY_WORDS[activity.slug] || [])]) queries[words.toLowerCase()] = first(words);
}
for (const words of ['biggest detector', 'biggest water tank', 'highest collision energy', 'walk-in detectors', 'things to do', 'physics plots',
  ...Object.values(plots.PLOTS).map((plot) => plot.title)]) queries[words.toLowerCase()] = first(words);

// A row nobody has written a search entry for: the next activity somebody adds.
const added = { slug: 'zz', title: 'Catch a zebra', lead: 'A lead.', href: '/atlas/view/zz' };
const extra = registry.viewSearchEntries(atlas, [...rows.ACTIVITY_ROWS, added]);

const loader = { isBundleListed: async () => true, getModelIndex: async () => models };
const links = async (type, id) => entryLinks(atlas, loader, type, id);
const out = {
  views, queries, added: createMatcher(extra)('catch a zebra', 1).map((hit) => hit.entry.id),
  rows: rows.ACTIVITY_ROWS, plots: plots.PLOTS, links: {},
  kinds: Object.fromEntries([...views, ...extra].map((row) => [row.id, typeWord(row)])),
};
for (const [type, table] of [['detector', atlas.detectors], ['experiment', atlas.experiments],
  ['site', atlas.sites], ['accelerator', atlas.accelerators], ['beamline', atlas.beamlines]]) {
  out.links[type] = {};
  for (const id of Object.keys(table)) out.links[type][id] = await links(type, id);
}
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def built() -> dict:
    result = build(DATA, ROOT / "static" / "atlas" / "generated", check=True)
    return {"atlas.json": whole_atlas(result.files)} | {name: json.loads(result.files[name]) for name in ("search.json", "models/index.json")}


@pytest.fixture(scope="module")
def out(built: dict) -> dict:
    atlas = built["atlas.json"]
    search = [dict(zip(("type", "id", "name", "aliases", "subtitle"), row)) for row in built["search.json"]["entries"]]
    run = subprocess.run(
        [NODE, "--input-type=module", "-e", SCRIPT, JS.as_uri() + "/"],
        input=json.dumps({"atlas": atlas, "search": search, "models": built["models/index.json"]}),
        capture_output=True, text=True, timeout=120,
    )
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout)


def test_each_activity_is_found_by_its_title_and_a_newcomers_words(out):
    ids = {row["slug"]: "view:" + row["href"].removeprefix("/atlas/view/") for row in out["rows"]}
    for row in out["rows"]:
        assert out["queries"][row["title"].lower()][0] == ids[row["slug"]], row["title"]
    for words, slug in [("ride down a mine", "shaft"), ("two detectors", "room"), ("ride a beam", "ride"),
                        ("what stops a muon", "fire"), ("powers of ten", "powers")]:
        assert out["queries"][words][0] == ids[slug], words


def test_a_new_activity_row_gets_a_search_entry_with_no_other_edit(out):
    assert out["added"] == ["view:zz"]


def test_the_search_box_calls_every_activity_an_activity(out):
    """The words after a search row's name came from one branch and the newer activities from
    others: "Powers of ten — Picture" stood beside "Fire a particle — Activity"."""
    for row in out["rows"]:
        assert out["kinds"]["view:" + row["href"].removeprefix("/atlas/view/")] == "Activity", row["title"]
    assert out["kinds"]["view:zz"] == "Activity"  # the next activity, with no other edit
    assert out["kinds"]["view:sees/icecube"] == "Activity"  # another address of the same activity
    assert out["kinds"]["view:detector-scale"] == "Picture" and out["kinds"]["view:energy-frontier"] == "Plot"


def test_the_lists_and_every_plot_are_found_by_name(out):
    q = out["queries"]
    assert q["walk-in detectors"][0] == "view:models"
    assert q["things to do"][0] == "view:activities"
    assert q["physics plots"][0] == "view:plot"
    # What a newcomer types before knowing either page's name.
    assert q["biggest detector"][0] == q["biggest water tank"][0] == "view:detector-scale"
    assert q["highest collision energy"][0] == "view:energy-frontier"
    for plot in out["plots"].values():
        address = plot.get("page") or f"plot/{plot['slug']}"
        assert q[plot["title"].lower()][0] == f"view:{address}", plot["title"]
    ids = [row["id"] for row in out["views"]]
    assert len(ids) == len(set(ids)), "one row for one address"


def test_every_layered_model_is_found_as_inside_and_out(out, built):
    layered = {slug for slug, row in built["models/index.json"]["models"].items() if row["level"] == "layered"}
    found = {row["id"].removeprefix("view:model/") for row in out["views"] if row["id"].startswith("view:model/")}
    assert found == layered and len(layered) == 24
    assert all(row["name"].endswith(", inside and out") for row in out["views"] if row["id"].startswith("view:model/"))


def test_a_detector_and_its_experiments_link_to_its_model(out, built):
    models = built["models/index.json"]["models"]
    detectors = built["atlas.json"]["detectors"]
    # ATLAS and CMS also link to "One second at the LHC", after their model.
    second = ("detector:atlas", "detector:cms")
    for ident, links in out["links"]["detector"].items():
        if ident in second:
            assert (links[-1]["slug"], links[-1]["title"]) == ("one-second", "One second at the LHC"), ident
            links = links[:-1]
        slug = ident.split(":")[1]
        if slug not in models:
            assert links == [], ident
            continue
        words = "Look inside" if models[slug]["level"] == "layered" else "See it in 3D"
        assert [(x["slug"], x["title"]) for x in links] == [(f"model/{slug}", words)], ident
    for ident, links in out["links"]["experiment"].items():
        expected = {f"model/{d.split(':')[1]}" for d, row in detectors.items()
                    if ident in (row.get("experiment_ids") or []) and d.split(":")[1] in models}
        if any(ident in (detectors[d].get("experiment_ids") or []) for d in second):
            expected.add("one-second")
        assert {x["slug"] for x in links} == expected, ident


def test_sites_accelerators_and_beamlines_link_to_their_rides(out):
    records = load.load_atlas(DATA)
    sites = {ident for ident, links in out["links"]["site"].items() if links}
    assert "site:snolab-underground-lab" in sites
    for ident in sites:
        site = records.by_type("site")[ident]
        assert site.get("muon_flux") and site.get("depth_mwe") and (site.get("depth") or site.get("depth_rock")), ident
    # Sanford records its metres only as a depth of rock: its panel offers the ride too
    assert "site:surf-davis-campus-lz" in sites
    ridden = {ident for ident, links in out["links"]["accelerator"].items() if links}
    assert ridden == {f"accelerator:{name}" for name in ("linac4", "psb", "ps", "sps", "lhc")}
    assert [x["slug"] for x in out["links"]["accelerator"]["accelerator:lhc"]] == ["ride/lhc", "one-second"]
    assert [x["slug"] for x in out["links"]["beamline"]["beamline:lbnf"]] == ["ride/lbnf"]
