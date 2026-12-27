"""Unit checks for "Today's best, and what comes next" (static/atlas/js/views/frontier*.js), A46.

  * every goal has a quote that prints its value, a year and a confidence level or "not stated";
  * a goal can never be drawn as a data mark, nor counted as today's best;
  * today's best is the extremum of the Atlas's own measurements and limit curves;
  * the page's arithmetic under Node against hand-worked values, the download and the address.
"""
from __future__ import annotations

import copy
import csv
import io
import json
import math
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import frontier, models
from hepgraph.atlas.load import load_atlas

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
FILE = json.loads((DATA / "models" / "frontier.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def atlas():
    return load_atlas(DATA)


@pytest.fixture(scope="module")
def bundle(atlas):
    built = frontier.build(FILE, atlas)
    built["version"] = "test"
    return built


def _goals(data=FILE):
    return [goal for question in data["questions"] for goal in question["goals"]]


def _question(data, qid):
    return next(q for q in data["questions"] if q["id"] == qid)


def _records(folder):
    return [json.loads(p.read_text(encoding="utf-8")) for p in sorted((DATA / folder).glob("*.json"))]


def test_every_goal_has_a_quote_a_year_and_a_confidence_level_or_not_stated(atlas) -> None:
    assert not models._frontier(FILE, atlas).problems
    for goal in _goals():
        assert goal["quote"] and goal["locator"] and goal["sources"], goal["id"]
        assert 1990 <= goal["year"] <= 2026 and goal["assumes"]
        assert goal["level"] in ("not stated", "3σ") or 0 < goal["level"] < 1
        assert goal["on_scale"] or goal["why_off"]
        assert all(atlas.get(s) for s in goal["sources"]), goal["id"]


@pytest.mark.parametrize("field, value, rule", [
    ("quote", "", "model-quote"), ("year", None, "model-dimension"), ("level", None, "model-quote"),
    ("level", 0.95, "model-quote"), ("level", "3σ", "model-quote"), ("level_quote", "at 90% CL", "model-quote"), ("value", 9.9e28, "model-quote"), ("locator", "", "model-quote"),
    ("why_off", "a reason on a goal that is on the scale", "model-type"),
])
def test_the_validator_refuses_a_broken_goal(atlas, field, value, rule) -> None:
    broken = copy.deepcopy(FILE)
    _question(broken, "xe136")["goals"][0][field] = value
    found = [p[0] for p in models._frontier(broken, atlas).problems]
    assert rule in found, (field, found)


def test_a_goal_is_never_a_data_mark() -> None:
    """No plot draws a goal. A measurement record may hold a planned reach only to list it under
    the plot as not drawn, with the reason (the plans on `muon-to-e-gamma`); no limit curve may."""
    stated = {goal["arxiv"] for goal in _goals()}
    planned = set()
    for folder in ("measurements", "limits"):
        for record in _records(folder):
            if (record.get("paper") or {}).get("arxiv") not in stated:
                continue
            assert folder == "measurements", record["slug"]
            for point in record["points"]:
                assert point.get("draw") is False and "planned" in point["why_not"].lower(), record["slug"]
            planned.add(record["slug"])
    drawn = ""
    for path in sorted((ROOT / "static" / "atlas" / "generated" / "plots").glob("*.json")):
        built = json.loads(path.read_text(encoding="utf-8"))
        panels = built.get("panels", []) if isinstance(built.get("panels"), list) else []
        for panel in [*panels, built.get("panel") or {}]:
            drawn += json.dumps({k: v for k, v in panel.items() if k != "not_drawn"})
    assert "mu3e-2020-muon-plan" not in drawn and "comet-2018-muon-plan" not in drawn
    assert '"sindrum-1988' in drawn  # the drawn marks do name their records,
    assert not [slug for slug in planned if slug in drawn]  # and none that a goal comes from


def test_a_goal_is_never_todays_best(atlas, bundle) -> None:
    broken = copy.deepcopy(FILE)
    for question in broken["questions"]:
        for goal in question["goals"]:
            goal["value"] = 1e40 if question["better"] == "higher" else 1e-60
    changed = frontier.build(broken, atlas)
    assert [q["best"] and q["best"]["value"] for q in changed["questions"]] \
        == [q["best"] and q["best"]["value"] for q in bundle["questions"]]


def test_todays_best_is_the_atlas_s_own(atlas, bundle) -> None:
    measurements = _records("measurements")
    for iso in ("xe136", "ge76", "te130", "mo100"):
        limits = [p["value"] for r in measurements if r["plot"] == "double-beta-decay"
                  for p in r["points"] if p["series"] == iso and p["kind"] == "limit"]
        assert _question(bundle, iso)["best"]["value"] == max(limits)
    assert _question(bundle, "xe136")["best"]["value"] == 3.8e26  # KamLAND-Zen, the published case
    # Dark matter: the lowest published curve at the mass, worked out again here.
    for qid, mass in (("dm-40", 40), ("dm-1000", 1000)):
        at = []
        for record in _records("limits"):
            for (x0, y0), (x1, y1) in zip(record.get("points", []), record.get("points", [])[1:]):
                if x0 <= mass <= x1:
                    t = math.log(mass / x0) / math.log(x1 / x0)
                    at.append(10 ** ((1 - t) * math.log10(y0) + t * math.log10(y1)))
                    break
        assert _question(bundle, qid)["best"]["value"] == pytest.approx(min(at), rel=5e-3)
    juno = json.loads((DATA / "measurements" / "juno-2026-mixing.json").read_text(encoding="utf-8"))
    dm21 = next(p for p in juno["points"] if p["panel"] == "dm2-21")
    assert _question(bundle, "osc-dm21")["best"]["value"] == pytest.approx(100 * 0.078 / dm21["value"], rel=5e-3)
    assert _question(bundle, "osc-cp")["best"] is None
    assert _question(bundle, "osc-dm21")["best"]["level"] == "1σ"
    # 76Ge: the three-experiment limit is shown beside the best single experiment, not as it.
    ge = _question(bundle, "ge76")
    assert (ge["best"]["value"], ge["also"]["value"]) == (1.8e26, 1.9e26) and "three experiments" in ge["also"]["why"]


def test_juno_s_goals_are_the_ones_its_table_prints_for_each_parameter() -> None:
    """Its abstract says only "better than 0.5%" for all three; Table 6 gives each."""
    for qid, column, percent in (("osc-dm3x", 0, 0.2), ("osc-dm21", 1, 0.3), ("osc-th12", 2, 0.5)):
        goal = _question(FILE, qid)["goals"][0]
        assert goal["value"] == percent == float(re.findall(r"\(([\d.]+)%\)", goal["quote"])[column])


def test_the_page_is_registered_and_built() -> None:
    from hepgraph.atlas.build import build

    built = build(DATA, ROOT / "static" / "atlas" / "generated", check=True).files
    assert "view/frontier" in json.loads(built["pages.json"])["pages"]
    assert "frontier" not in json.loads(built["models/index.json"])["models"]
    bundle = json.loads(built["models/frontier.json"])
    assert [q["id"] for q in bundle["questions"]] == [q["id"] for q in FILE["questions"]]
    assert (JS / "views" / "activity-rows.js").read_text(encoding="utf-8").count("href: '/atlas/view/frontier'") == 1


NODE_SCRIPT = r"""
import fs from 'node:fs';
const m = await import(`${process.argv[1]}/views/frontier-model.js`);
const data = JSON.parse(fs.readFileSync(0, 'utf8'));
const row = (model) => ({ k: model.k, regime: model.regime, best: model.best?.value ?? null, scaled: model.scaled,
  goals: Object.fromEntries(model.goals.map((g) => [g.id, { factor: g.factor, needed: g.needed, reached: g.reached }])),
  off: model.offScale.map((g) => g.id), words: m.summary(model) });
const xe = m.view(data, {});
const at = (q) => m.scaleOf(m.view(data, { q }));
console.log(JSON.stringify({
  published: row(xe), hundred: row(m.view(data, { q: 'xe136', k: 100, regime: 'bg' })),
  mu: row(m.view(data, { q: 'mu-conv', k: 100 })), osc: row(m.view(data, { q: 'osc-dm21', k: 10, regime: 'free' })),
  scaledWords: m.csvText(data, m.view(data, { q: 'dm-40', k: 10 }), { link: '', accessed: '' }),
  levels: ['mu-e-gamma', 'xe136', 'osc-dm21'].map((q) => m.view(data, { q })).flatMap((v) => [v.best, ...v.goals].map((r) => `${r.id || 'best'}: ${m.levelText(r)}`)),
  cp: row(m.view(data, { q: 'osc-cp', k: 50 })), unknown: m.view(data, { q: 'nothing' }).question.id,
  clamp: [m.clampK(0), m.clampK('abc'), m.clampK(1e9), m.clampK(12.345)],
  better: [at('xe136'), at('mu-conv')].map((s) => s.at(10 ** s.hi) > s.at(10 ** s.lo)),
  text: [m.valueText(xe.question, 1.35e28), m.times(1129), m.times(1.557), m.yearText(xe.goals[0])],
  csv: m.csvText(data, xe, { link: 'http://x/atlas/view/frontier', accessed: '2026-12-25' }),
  cite: m.citationText(data, xe, { link: 'http://x', accessed: '2026-12-25' }), bib: m.bibtexText(data, xe),
}));
"""


@pytest.fixture(scope="module")
def ran(bundle):
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", NODE_SCRIPT, JS.as_uri()],
                         input=json.dumps(bundle), capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout)


def test_the_factors_against_hand_worked_values(ran) -> None:
    published = ran["published"]
    assert (published["k"], published["regime"], published["best"], published["scaled"]) == (1, "free", 3.8e26, 3.8e26)
    nexo = published["goals"]["nexo"]
    assert nexo["factor"] == pytest.approx(135 / 3.8) and nexo["needed"] == pytest.approx(135 / 3.8)  # 35.5
    assert published["goals"]["pandax-iii"]["factor"] == pytest.approx(1 / 3.8)
    assert published["goals"]["xlzd-discovery"] == {"factor": None, "needed": None, "reached": False}
    assert "xlzd-discovery" in published["off"] and "34× to 36×" in published["words"]
    # Square-root rule: 100 times the exposure is 10 times the reach, and nEXO needs 35.5 squared.
    hundred = ran["hundred"]
    assert hundred["scaled"] == pytest.approx(3.8e27)
    assert hundred["goals"]["nexo"]["needed"] == pytest.approx((135 / 3.8) ** 2)
    # Lower is better: 7e-13 / 100 = 7e-15, which is exactly the COMET Phase-I goal and not Mu2e's.
    mu = ran["mu"]
    assert mu["scaled"] == pytest.approx(7e-15) and mu["goals"]["comet-1"]["reached"]
    assert not mu["goals"]["mu2e-run1"]["reached"]
    assert mu["goals"]["mu2e-run1"]["factor"] == pytest.approx(7e-13 / 6.2e-16)
    # A precision is statistics: the square root whatever was asked. 1.06% / 0.3% = 3.53.
    osc = ran["osc"]
    assert osc["regime"] == "bg" and osc["scaled"] == pytest.approx(1.06 / math.sqrt(10))
    assert osc["goals"]["juno"]["factor"] == pytest.approx(1.06 / 0.3)
    assert osc["goals"]["juno"]["needed"] == pytest.approx((1.06 / 0.3) ** 2)
    assert ran["cp"]["best"] is None and sorted(ran["cp"]["off"]) == ["dune", "hyper-k"]
    assert ran["unknown"] == "xe136" and ran["clamp"] == [1, 1, 10000, 12.3]
    assert ran["better"] == [True, False]  # the axis turns round where lower is better
    assert ran["text"][:3] == ["1.35×10²⁸ yr", "1,100×", "1.6×"]
    assert ran["text"][3].endswith("not a measurement")


def test_the_exposure_rule_is_called_illustrative_wherever_it_is_used(ran) -> None:
    assert ran["hundred"]["words"].startswith("Illustrative rule of thumb: ")
    rows = [line for line in ran["scaledWords"].splitlines() if line.startswith(("row,", "computed", "scaling rule"))]
    assert len(rows) == 3 and all("llustrative" in line for line in rows)
    assert "Projected 90% C.L. exclusion" in ran["scaledWords"]  # the words that give PandaX-xT its level


def test_the_level_is_said_as_the_paper_states_it(ran) -> None:
    assert {"best: 90% CL", "meg-ii: 90% CL", "xlzd-discovery: 3σ", "best: 1σ"} <= set(ran["levels"])


def test_the_download_names_every_value_its_source_and_its_words(ran, bundle) -> None:
    text = ran["csv"].lstrip("﻿")
    rows = list(csv.DictReader(io.StringIO("".join(l for l in text.splitlines(True) if not l.startswith("#")))))
    xe = _question(bundle, "xe136")
    kinds = [r["row"] for r in rows]
    assert kinds.count("today’s best (measurement)") == 1 and kinds.count("input") == 3
    assert sum(k.startswith("goal") for k in kinds) == len(xe["goals"])
    assert all("not a measurement" in k for k in kinds if k.startswith("goal"))
    for row in rows:
        if row["row"].startswith(("goal", "today", "scaling")):
            assert row["source ids"] and row["quote"] and row["paper"].startswith("arXiv:"), row["name"]
    nexo = next(r for r in rows if r["name"] == "nEXO")
    assert float(nexo["value"]) == 1.35e28 and nexo["year"] == "2021" and nexo["factor beyond today’s best"] == "35.5"
    assert "arXiv:2106.16243" in ran["cite"]
    assert "2106.16243" in ran["bib"] and "2406.11438" in ran["bib"]


STATE_SCRIPT = r"""
const at = (path) => { window.location = new URL('http://atlas.test' + path); };
globalThis.window = { location: new URL('http://atlas.test/atlas/view/frontier?nx1=mu-conv&nx2=bg&nx3=100'),
  addEventListener: () => {}, history: { pushState: (s, t, url) => at(url), replaceState: (s, t, url) => at(url) } };
const state = await import(process.argv[1]);
state.init();
const opened = state.get().frontier;
state.patchQuietly({ frontier: { q: 'xe136', regime: 'free', k: 1 } });
const written = window.location.search;
const linked = state.patchFromLink('/atlas/view/frontier?nx1=dm-40').frontier;
state.navigate({ entity: { type: 'view', slug: 'design' } });
console.log(JSON.stringify({ opened, written, linked, left: [window.location.search, state.get().frontier] }));
"""


def test_the_address_keeps_the_question_and_the_exposure() -> None:
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", STATE_SCRIPT, (JS / "state.js").as_uri()],
                         capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr
    got = json.loads(run.stdout)
    assert got["opened"] == {"q": "mu-conv", "regime": "bg", "k": 100}
    assert got["written"] == "?nx1=xe136"
    assert got["linked"] == {"q": "dm-40", "regime": "free", "k": 1}
    assert got["left"] == ["", None]


LINKS_SCRIPT = r"""
const m = await import(process.argv[1]);
const panels = ['dm2-21', 'theta12', 'dm2-32', 'theta13', 'theta23'];
const topics = ['neutrinoless-double-beta-decay', 'neutrino-oscillations', 'dark-matter',
  'precision-and-rare-processes', 'lepton-flavor-violation', 'higgs-physics'];
console.log(JSON.stringify([
  m.frontierHref('double-beta-decay', 'main'), m.frontierHref('wimp-si', 'main'),
  ...panels.map((p) => m.frontierHref('neutrino-mixing', p)), m.frontierHref('energy-frontier', 'main'),
  ...topics.map((t) => m.frontierTopicHref(`topic:${t}`)),
]));
"""


def test_plots_and_lanes_link_to_a_question_that_exists() -> None:
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", LINKS_SCRIPT,
                          (JS / "views" / "plot-links.js").as_uri()], capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr
    got = [link and link.split("nx1=")[1] for link in json.loads(run.stdout)]
    assert got == ["xe136", "dm-40", "osc-dm21", "osc-th12", "osc-dm3x", None, None, None,
                   "xe136", "osc-dm21", "dm-40", "mu-conv", "mu-conv", None]
    assert {q for q in got if q} <= {q["id"] for q in FILE["questions"]}
