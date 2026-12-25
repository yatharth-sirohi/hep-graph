"""Unit checks for "Watch a discovery grow" (static/atlas/js/views/discovery*.js), models 5.5 and
BUILD_PLAN correction 13.

The toy is run under Node on the sourced numbers of data/atlas/models/discovery-higgs.json. What
it must give is computed here, independently:

  * the significance against hand-worked Poisson cases and Python's own normal quantile;
  * the same seed gives the same events, "No Higgs" keeps the background events as they were;
  * over 200 seeds the window holds what the paper's table expects, five is rarely passed with the
    paper's amount of data and usually passed with ten times as much, and never without a signal;
  * every input and every reported significance is quoted, and matches the Atlas's own records.
"""
from __future__ import annotations

import json
import math
import shutil
import statistics
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")

NODE_SCRIPT = r"""
import fs from 'node:fs';
const dir = process.argv[1];
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const m = await import(`${dir}/views/discovery-model.js`);
const p = m.parameters(input.facts);
const cases = input.cases.map(([n, b]) => ({ p: m.poissonTail(n, b), z: m.significance(n, b) }));
const same = [m.makeRun(p, 7), m.makeRun(p, 7), m.makeRun(p, 8)];
const off = m.makeRun(p, 7, { higgs: false });
const seeds = [];
for (let seed = 1; seed <= 200; seed += 1) {
  const row = {};
  for (const higgs of [true, false]) {
    const run = m.makeRun(p, seed, { higgs });
    const at = [p.lumi, 60, 100].map((l) => m.snapshot(p, run, l));
    row[higgs ? 'on' : 'off'] = { first: m.firstReaches(p, run), z: at.map((s) => s.z), window: at[0].window, total: at[2].total };
  }
  seeds.push(row);
}
const run = m.makeRun(p, m.DEFAULT_SEED);
console.log(JSON.stringify({
  p, cases, five: m.zFromP(2.866515719e-7), typical: m.typicalLumi(p), seed: m.DEFAULT_SEED,
  same: JSON.stringify(same[0]) === JSON.stringify(same[1]), differs: JSON.stringify(same[0]) !== JSON.stringify(same[2]),
  offIsBackground: JSON.stringify(off) === JSON.stringify(same[0].filter((e) => !e.signal)),
  hasSignal: same[0].some((e) => e.signal), seeds,
  firstDefault: m.firstReaches(p, run), snapshotPaper: m.snapshot(p, run, p.lumi),
  words: [m.zText(4.96), m.zText(5.0), m.seedOf('abc'), m.seedOf('12')],
}));
"""

CASES = [(0, 4.85), (1, 1.0), (3, 1.0), (13, 4.85), (30, 10.0), (95, 45.75), (40, 4.85)]


def _record(folder: str, slug: str) -> dict:
    return json.loads((DATA / folder / f"{slug}.json").read_text(encoding="utf-8"))


FILE = _record("models", "discovery-higgs")


def _tail(n: int, b: float) -> float:
    """P(N >= n) for a Poisson mean b, summed from n up with exact factorials."""
    if n == 0:
        return 1.0
    return math.fsum(math.exp(-b + k * math.log(b) - math.lgamma(k + 1)) for k in range(n, n + 400))


@pytest.fixture(scope="module")
def out() -> dict:
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run(
        [NODE, "--input-type=module", "-e", NODE_SCRIPT, str(JS)],
        input=json.dumps({"facts": FILE["facts"], "cases": CASES}),
        capture_output=True, text=True, check=True, timeout=120,
    )
    return json.loads(run.stdout)


def test_the_inputs_are_the_papers_table(out: dict) -> None:
    p = out["p"]
    assert p["signalInWindow"] == pytest.approx(2.09 + 2.29 + 0.90)
    assert p["backgroundInWindow"] == pytest.approx(1.12 + 0.80 + 0.44 + 0.13 + 1.27 + 1.09)
    assert p["observed"] == 6 + 5 + 2
    assert p["lumi"] == pytest.approx(10.6)
    assert p["window"] == [120, 130]
    assert p["sigma"] == pytest.approx((2.09 * 1.7 + 2.29 * 1.95 + 0.90 * 2.3) / 5.28)
    mass = _record("results", "atlas-higgs-observation-2012")["key_value"]["value"]
    assert p["mass"] == mass == 126.0


def test_significance_against_hand_worked_cases(out: dict) -> None:
    for (n, b), got in zip(CASES, out["cases"]):
        p = _tail(n, b)
        assert got["p"] == pytest.approx(p, rel=1e-9), (n, b)
        z = 0.0 if p >= 0.5 else -statistics.NormalDist().inv_cdf(p)
        assert got["z"] == pytest.approx(z, abs=2e-3), (n, b)
    # b = 1, n = 3: p = 1 - (1 + 1 + 1/2)/e = 0.0803, which is 1.40 standard deviations.
    assert out["cases"][2]["p"] == pytest.approx(1 - 2.5 / math.e)
    assert out["cases"][2]["z"] == pytest.approx(1.40, abs=0.01)
    assert out["cases"][1]["z"] == 0, "1 event where 1 is expected is no excess"
    assert out["five"] == pytest.approx(5.0, abs=1e-4)
    assert out["words"] == ["4.9", "5.0", 1, 12], "4.96 is never written as five"


def test_the_same_seed_gives_the_same_events(out: dict) -> None:
    assert out["same"] and out["differs"] and out["hasSignal"]
    assert out["offIsBackground"], "No Higgs takes away the signal events and nothing else"


def test_over_two_hundred_runs(out: dict) -> None:
    seeds, p = out["seeds"], out["p"]
    on, off = [s["on"] for s in seeds], [s["off"] for s in seeds]
    # What the window holds with the paper's data: the table's signal plus background, on average.
    assert statistics.mean(r["window"] for r in on) == pytest.approx(p["signalInWindow"] + p["backgroundInWindow"], abs=0.6)
    assert statistics.mean(r["window"] for r in off) == pytest.approx(p["backgroundInWindow"], abs=0.5)
    # The background is flat over 100-160 GeV: six windows of it.
    total = statistics.mean(r["total"] for r in off)
    assert total == pytest.approx(6 * p["backgroundInWindow"] * 100 / p["lumi"], rel=0.03)
    with_five = lambda rows, lumi: sum(r["first"] is not None and r["first"] <= lumi for r in rows)
    assert with_five(on, p["lumi"]) <= 4, "with the paper's data five is a rare fluke"
    assert with_five(on, 100) >= 160, "with ten times the data most runs have passed five"
    assert statistics.median(r["z"][0] for r in on) < 3
    assert statistics.median(r["z"][2] for r in on) >= 5
    median_first = statistics.median(r["first"] if r["first"] is not None else 101 for r in on)
    assert 0.8 * out["typical"] < median_first < 1.2 * out["typical"]
    assert 50 < out["typical"] < 70
    # Without a signal: no run ever passes five, and the middle run shows nothing.
    assert with_five(off, 100) == 0
    for i in range(3):
        assert statistics.median(r["z"][i] for r in off) < 0.5


def test_the_default_run_passes_five_only_well_after_the_papers_data(out: dict) -> None:
    assert out["snapshotPaper"]["z"] < 5
    assert out["firstDefault"] is not None
    assert out["firstDefault"] > 3 * out["p"]["lumi"]


def test_every_number_is_quoted_and_cited() -> None:
    sources = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in (DATA / "sources").glob("*.json")}
    cited = {r["id"] for r in sources.values()}
    for key, fact in FILE["facts"].items():
        assert fact["quote"] and fact["locator"] and set(fact["sources"]) <= cited, key
        shown = f"{fact['value']:.2f}" if key.startswith(("signal", "zz", "zjets")) else f"{fact['value']:g}"
        assert shown in fact["quote"] or f"{fact['value']}" in fact["quote"], key
    stages = {s["id"]: s for s in FILE["stages"]}
    for key, row in stages.items():
        assert f"{row['sigma']:g}" in row["quote"] or f"{row['sigma']:.1f}" in row["quote"], key
        if "expected" in row:
            assert f"{row['expected']}" in row.get("expected_quote", "") + row["quote"], key
    assert f"{stages['atlas-all']['global_sigma']}" in stages["atlas-all"]["global_quote"]
    for key, result in (("atlas-all", "atlas-higgs-observation-2012"), ("cms-all", "cms-higgs-boson-observation-2012")):
        record = _record("results", result)
        assert record["significance"]["value"].startswith(f"{stages[key]['sigma']}σ")


def test_the_page_is_registered_and_built() -> None:
    from hepgraph.atlas.build import build

    built = build(DATA, ROOT / "static" / "atlas" / "generated", check=True).files
    pages = json.loads(built["pages.json"])["pages"]
    assert pages["view/discovery/higgs"][0] == "Watch a discovery grow: the Higgs boson"
    assert "discovery-higgs" not in json.loads(built["models/index.json"])["models"]
    bundle = json.loads(built["models/discovery-higgs.json"])
    assert bundle["facts"] == FILE["facts"] and bundle["stages"] == FILE["stages"]
    rows = (JS / "views" / "activity-rows.js").read_text(encoding="utf-8")
    assert rows.count("href: '/atlas/view/discovery/higgs'") == 1


STATE_SCRIPT = r"""
const at = (path) => { window.location = new URL('http://atlas.test' + path); };
const fresh = async (path, n) => {
  globalThis.window = { location: new URL('http://atlas.test' + path), addEventListener: () => {},
    history: { pushState: (s, t, url) => at(url), replaceState: (s, t, url) => at(url) } };
  const state = await import(process.argv[1] + '?' + n);
  state.init();
  return state;
};
const here = await fresh('/atlas/view/discovery/higgs?ds=7&df=40&dh=0', 1);
const opened = { run: here.get().discovery, design: here.get().designView };
here.patchQuietly({ discovery: { seed: 7, lumi: 12.5, higgs: true } });
const written = window.location.search;
// A link inside the app keeps the run, whichever of its keys the link carries.
const linked = ['?df=25', '?dh=0', '?ds=3'].map((q) => here.patchFromLink('/atlas/view/discovery/higgs' + q).discovery);
here.navigate({ entity: { type: 'view', slug: 'design' } });
const left = { search: window.location.search, run: here.get().discovery };
// Opened on the design page, then on to the discovery page: no half-read run comes along.
const there = await fresh('/atlas/view/design?dl=coil.tracker&dp=muon', 2);
const design = { run: there.get().discovery, design: there.get().designView };
there.navigate({ entity: { type: 'view', slug: 'discovery/higgs' } });
const arrived = { search: window.location.search, run: there.get().discovery, design: there.get().designView };
console.log(JSON.stringify({ opened, written, linked, left, design, arrived }));
"""


def test_the_address_keeps_the_run_and_shares_no_key_with_design_a_detector() -> None:
    """`ds`, `df` and `dh` hold the run. "Design a detector" owns `dl`, `dp` and `dg`: each page
    reads its own keys only, so nothing of one page's address is taken for the other's."""
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run(
        [NODE, "--no-warnings", "--input-type=module", "-e", STATE_SCRIPT, (JS / "state.js").as_uri()],
        capture_output=True, text=True, timeout=120,
    )
    assert run.returncode == 0, run.stderr
    got = json.loads(run.stdout)
    assert got["opened"] == {"run": {"seed": 7, "lumi": 40, "higgs": False}, "design": None}
    assert got["written"] == "?ds=7&df=12.5"
    assert got["linked"] == [{"seed": None, "lumi": 25, "higgs": True}, {"seed": None, "lumi": None, "higgs": False},
                             {"seed": 3, "lumi": None, "higgs": True}]
    assert got["left"] == {"search": "", "run": None}
    assert got["design"] == {"run": None, "design": {"layers": "coil.tracker", "particle": "muon", "goal": None}}
    assert got["arrived"] == {"search": "", "run": None, "design": None}


def test_the_validator_asks_for_the_quotes() -> None:
    from hepgraph.atlas import models

    assert not models._discovery(FILE).problems
    broken = json.loads(json.dumps(FILE))
    del broken["facts"]["signal_4e"]["quote"]
    broken["stages"][0]["sigma"] = -1
    rules = [rule for rule, *_ in models._discovery(broken).problems]
    assert "model-quote" in rules and "model-dimension" in rules
    broken["stages"][4]["global_quote"] = "no number here"
    assert "model-quote" in [rule for rule, *_ in models._discovery(broken).problems]
    del broken["facts"]["zz_4e"]
    assert [rule for rule, *_ in models._discovery(broken).problems] == ["model-type"]


def test_a_dash_means_the_paper_prints_no_expected_value() -> None:
    """The page says so under the table: only the two 2011 values are without one in these papers."""
    stages = {s["id"]: s for s in FILE["stages"]}
    assert sorted(k for k, s in stages.items() if "expected" not in s) == ["atlas-2011", "cms-2011"]
    assert stages["atlas-all"]["expected"] == 4.9 and "4.9 σ" in stages["atlas-all"]["expected_quote"]
    page = (JS / "views" / "discovery.js").read_text(encoding="utf-8")
    assert "ATLAS prints 4.9 expected beside 6.0 observed" in page


# ------------------------------------------------------------------ the W and the Z (package DS1)
BOSONS = {key: _record("models", f"discovery-{key}") for key in ("z", "w")}

BOSON_SCRIPT = r"""
import fs from 'node:fs';
const dir = process.argv[1];
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const m = await import(`${dir}/views/discovery-model.js`);
const out = {};
for (const key of ['higgs', 'z', 'w']) {
  const p = m.parameters(input[key], key);
  const rows = { on: [], off: [] };
  for (let seed = 1; seed <= 300; seed += 1) {
    for (const higgs of [true, false]) {
      const run = m.makeRun(p, seed, { higgs });
      const now = m.snapshot(p, run, p.lumi);
      rows[higgs ? 'on' : 'off'].push({ window: now.window, z: now.z, lumi: run.length ? Math.max(...run.map((e) => e.at)) : 0 });
    }
  }
  const need = m.eventsForFive(p.backgroundInWindow);
  out[key] = { p, rows, need, holding: m.lumiHolding(p, need), paper: m.significance(p.observed, p.backgroundInWindow) };
}
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def bosons() -> dict:
    if NODE is None:
        pytest.skip("Node is not installed")
    facts = {"higgs": FILE["facts"], **{key: record["facts"] for key, record in BOSONS.items()}}
    run = subprocess.run([NODE, "--input-type=module", "-e", BOSON_SCRIPT, str(JS)], input=json.dumps(facts),
                         capture_output=True, text=True, check=True, timeout=120)
    return json.loads(run.stdout)


def test_the_w_and_z_toys_hold_the_papers_numbers(bosons: dict) -> None:
    z, w = bosons["z"]["p"], bosons["w"]["p"]
    assert (z["signalInWindow"], z["backgroundInWindow"], z["lumi"], z["mass"], z["sigma"]) == (8, 0.03, 131, 91.9, 2.6)
    assert (w["signalInWindow"], w["backgroundInWindow"], w["lumi"], w["mass"], w["observed"]) == (4, 0.4, 20, 80, 4)
    for key, p in (("z", z), ("w", w)):
        on, off = bosons[key]["rows"]["on"], bosons[key]["rows"]["off"]
        # With the paper's data the window holds, on average, what the paper had and expected.
        assert statistics.mean(r["window"] for r in on) == pytest.approx(p["signalInWindow"] + p["backgroundInWindow"], rel=0.1), key
        assert statistics.mean(r["window"] for r in off) == pytest.approx(p["backgroundInWindow"], abs=0.07), key
        assert sum(r["z"] >= 5 for r in off) == 0, key
    assert max(r["lumi"] for r in bosons["z"]["rows"]["on"]) > 390, "the Z slider goes to 400"
    # The W's electrons: E_T = 40 sin(angle) reaches 25 GeV for |cos| < 0.781, which holds
    # 0.70 of a 1 + cos^2 spread; the smearing moves little across the edge.
    c = math.sqrt(1 - (25 / 40) ** 2)
    assert w["inside"] == pytest.approx((c + c ** 3 / 3) / (4 / 3), abs=0.03)


def test_how_few_events_count_five_sigma(bosons: dict) -> None:
    five = 2.866515719e-7
    for key, want in (("z", 4), ("w", 7), ("higgs", 20)):
        b = bosons[key]["p"]["backgroundInWindow"]
        assert _tail(want, b) <= five < _tail(want - 1, b), key
        assert bosons[key]["need"] == want, key
    # Counting alone: UA2's eight Z events are far past five, its four W events are not.
    assert bosons["z"]["paper"] > 8
    assert bosons["w"]["paper"] == pytest.approx(-statistics.NormalDist().inv_cdf(_tail(4, 0.4)), abs=2e-3)
    assert 3.1 < bosons["w"]["paper"] < 3.2
    assert bosons["z"]["holding"] == pytest.approx(131 * 4 / 8.03)


def test_every_1983_number_is_quoted_and_each_event_listed() -> None:
    sources = {json.loads(p.read_text(encoding="utf-8"))["id"] for p in (DATA / "sources").glob("*.json")}
    for key, record in BOSONS.items():
        for name, fact in record["facts"].items():
            assert fact["quote"] and fact["locator"] and set(fact["sources"]) <= sources, (key, name)
            words = {4: "four", 8: "eight"}.get(fact["value"], "")
            assert f"{fact['value']:g}" in fact["quote"] or (words and words in fact["quote"]), (key, name)
        stages = {s["experiment"]: s for s in record["stages"]}
        assert list(stages) == ["UA1", "UA2"]
        for stage in stages.values():
            assert "sigma" not in stage and len(stage["values"]) == stage["events"]
            assert f"{stage['lumi']}" in stage["lumi_quote"] and set(stage["sources"]) <= sources
    # As printed: UA2's table 2 and UA1's table 3 (Z), UA1's table 3 (W).
    z, w = (dict((s["experiment"], s["values"]) for s in BOSONS[k]["stages"]) for k in ("z", "w"))
    assert z == {"UA1": [91, 97, 98, 95, 95], "UA2": [90.7, 95.2, 89.7, 89.1, 94.0, 89.3, 83.2, 88.3]}
    assert w == {"UA1": [24, 17, 34, 38, 37, 36], "UA2": [27.7, 38.5, 40.3, 30.9]}
    # The mass each paper measured, not the round number of its abstract.
    for key, results in (("z", ("95.2 ± 2.5", "91.9 ± 1.3 ± 1.4")), ("w", ("81 +5 −5", "80 +10 −6"))):
        for stage, printed in zip(BOSONS[key]["stages"], results, strict=True):
            assert printed in stage["result"] and printed in stage["result_quote"], (key, stage["id"])
    # The four W events were found in two parts of UA2, each with its own limit on the background.
    assert "three electron candidates" in BOSONS["w"]["facts"]["background"]["quote"]
    assert BOSONS["w"]["facts"]["background_forward"]["value"] == 0.2
    # What the papers held back about their own events is on the page's record.
    assert "three of these events" in BOSONS["z"]["stages"][1]["caveat_quote"]
    assert "limit our final analysis" in BOSONS["w"]["stages"][0]["caveat_quote"]


def test_the_validator_checks_a_count_report() -> None:
    from hepgraph.atlas import models

    for key, record in BOSONS.items():
        assert not models._discovery(record).problems, key
    def rules(change) -> list[str]:
        broken = json.loads(json.dumps(BOSONS["z"]))
        change(broken)
        return [rule for rule, *_ in models._discovery(broken).problems]
    assert rules(lambda r: r["stages"][0]["values"].pop()) == ["model-dimension"]
    assert rules(lambda r: r["stages"][0].update(events=0)) == ["model-dimension"]
    assert rules(lambda r: r["stages"][1].pop("background_quote")) == ["model-quote"]
    assert rules(lambda r: r["stages"][1].pop("caveat_quote")) == ["model-quote"]
    assert rules(lambda r: r["stages"][1].update(sigma=5.0)) == ["model-type"]
    assert rules(lambda r: r["facts"]["background"].pop("quote")) == ["model-quote"]
    assert rules(lambda r: r["facts"].pop("lumi")) == ["model-type"]
    assert rules(lambda r: r.update(slug="discovery-top")) == ["model-type"]


def test_the_w_and_z_pages_are_registered_built_and_keep_their_run() -> None:
    from hepgraph.atlas.build import build

    built = build(DATA, ROOT / "static" / "atlas" / "generated", check=True).files
    pages = json.loads(built["pages.json"])["pages"]
    index = json.loads(built["models/index.json"])["models"]
    for key, name in (("z", "Z"), ("w", "W")):
        assert pages[f"view/discovery/{key}"][0] == f"Watch a discovery grow: the {name} boson"
        assert f"discovery-{key}" not in index
        assert json.loads(built[f"models/discovery-{key}.json"])["facts"] == BOSONS[key]["facts"]
    if NODE is None:
        pytest.skip("Node is not installed")
    script = r"""
const at = (path) => { window.location = new URL('http://atlas.test' + path); };
globalThis.window = { location: new URL('http://atlas.test/atlas/view/discovery/z?ds=4&df=250'), addEventListener: () => {},
  history: { pushState: (s, t, url) => at(url), replaceState: (s, t, url) => at(url) } };
const state = await import(process.argv[1]);
state.init();
const opened = state.get().discovery;
state.navigate({ entity: { type: 'view', slug: 'discovery/w' } });
console.log(JSON.stringify({ opened, search: window.location.search, run: state.get().discovery }));
"""
    run = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", script, (JS / "state.js").as_uri()],
                         capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr
    # A run of 250 nb^-1 is the Z page's; going on to the W starts that page clean.
    assert json.loads(run.stdout) == {"opened": {"seed": 4, "lumi": 250, "higgs": True}, "search": "", "run": None}
