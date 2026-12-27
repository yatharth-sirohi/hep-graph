"""Unit checks for "Set the proton-lifetime limit yourself" (static/atlas/js/views/set-limit*.js).

The counting limit is run under Node on the sourced inputs of data/atlas/models/set-limit.json.
What it must give is worked out here, independently:

  * the statistics review's table of limits (n = 0 to 10, no background) and, with background,
    a second solution of P(N <= n | s + b) = 0.1 P(N <= n | b) with exact factorials;
  * every published Super-Kamiokande search, added into one bin, lands within a stated distance
    of the limit its paper prints (3% for 2020, 12% for all);
  * ten times the exposure gains ten without background and about the root of ten with much;
  * every number is quoted, the quote holds it, and the validator refuses one that does not.
"""
from __future__ import annotations

import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")


def _record(folder: str, slug: str) -> dict:
    return json.loads((DATA / folder / f"{slug}.json").read_text(encoding="utf-8"))


FILE = _record("models", "set-limit")
# Protons in a kiloton of water: <Z/A> = 0.55509 mol/g, Avogadro, 1e9 g.
PPK = 0.55509 * 6.02214076e23 * 1e9
#: The published limits, typed here from the abstracts, in years.
PUBLISHED = {
    "sk-1998-e-pi0": 1.6e33, "sk-2009-e-pi0": 8.2e33, "sk-2016-e-pi0": 1.6e34, "sk-2020-e-pi0": 2.4e34,
    "sk-2009-mu-pi0": 6.6e33, "sk-2016-mu-pi0": 7.7e33, "sk-2020-mu-pi0": 1.6e34,
}
BACKGROUND_CASES = [(1, 0.94), (2, 0.87), (0, 0.59), (5, 3.0), (3, 12.0), (40, 25.0), (250, 200.0)]


def _log_cdf(n: int, mu: float) -> float:
    if mu == 0:
        return 0.0
    logs = [k * math.log(mu) - mu - math.lgamma(k + 1) for k in range(n + 1)]
    top = max(logs)
    return top + math.log(math.fsum(math.exp(v - top) for v in logs))


def _limit(n: int, b: float) -> float:
    target = math.log(0.1) + _log_cdf(n, b)
    low, high = 0.0, 4.0
    while _log_cdf(n, high + b) > target:
        low, high = high, high * 2
    for _ in range(80):
        mid = (low + high) / 2
        low, high = (mid, high) if _log_cdf(n, mid + b) > target else (low, mid)
    return (low + high) / 2


def _expected(b: float) -> float:
    weights = [math.exp(n * math.log(b) - b - math.lgamma(n + 1)) for n in range(0, int(b + 12 * math.sqrt(b)) + 12)]
    return sum(w * _limit(n, b) for n, w in enumerate(weights)) / sum(weights)


NODE_SCRIPT = r"""
import fs from 'node:fs';
const dir = process.argv[1];
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const m = await import(`${dir}/views/set-limit-model.js`);
const file = input.file;
const ppk = m.protonsPerKiloton(file.constants);
const published = file.cases.map((row) => ({ id: row.id,
  ...m.published({ ...row, published: { value: input.paper[row.id] } }, ppk) }));
const gain = (rate) => m.expectedLifetime(4507, 37.575, rate, ppk) / m.expectedLifetime(450.7, 37.575, rate, ppk);
console.log(JSON.stringify({
  ppk, published,
  logFactorials: [2, 10, 50, 170].map(m.logFactorial),
  table: file.reference_limits.map((r) => m.signalLimit(r.n, 0)),
  withBackground: input.cases.map(([n, b]) => m.signalLimit(n, b)),
  zeroSeen: [0, 0.59, 7, 400].map((b) => m.signalLimit(0, b)),
  expected: [0.59, 5.9, 101].map((b) => m.expectedSignalLimit(b)),
  gain: [gain(0), gain(1.309), gain(20)],
  typed: m.compute({ exposure: 100, efficiency: 50, rate: 0, observed: 0 }, ppk),
  area: (() => { let sum = 0; for (let i = 0; i < 40000; i += 1) sum += m.posterior((i + 0.5) / 1000, 1, 0.94) / 1000; return sum; })(),
  held: [m.held('exposure', '1e9'), m.held('exposure', 0.2), m.held('efficiency', '37.5'), m.held('observed', 2.6),
    m.held('rate', 'x'), m.held('rate', '999'), m.held('exposure', 1.005 * 10)],
  reasons: [0, 1].map((n) => m.differenceReason(n)),
  words: [m.scientific(2.459e34), m.differenceText(2.459e34, 2.4e34), m.differenceText(1.577, 1.6)],
}));
"""


@pytest.fixture(scope="module")
def out() -> dict:
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run(
        [NODE, "--no-warnings", "--input-type=module", "-e", NODE_SCRIPT, JS.as_uri()],
        input=json.dumps({"file": FILE, "paper": PUBLISHED, "cases": BACKGROUND_CASES}),
        capture_output=True, text=True, timeout=120,
    )
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout)


def test_the_log_factorial_is_exact_to_twelve_digits(out: dict) -> None:
    # One wrong digit in a Lanczos coefficient moved these by about 1e-7.
    assert out["logFactorials"] == pytest.approx([math.lgamma(n + 1) for n in (2, 10, 50, 170)], rel=1e-12)


def test_the_counting_limit_is_the_statistics_reviews(out: dict) -> None:
    # PDG 2026, Table 40.2, 90% mu_up for n = 0..10.
    table = [2.30, 3.89, 5.32, 6.68, 7.99, 9.27, 10.53, 11.77, 12.99, 14.21, 15.41]
    assert [r["value"] for r in FILE["reference_limits"]] == table
    assert out["table"] == pytest.approx(table, abs=0.006)
    assert out["table"][0] == pytest.approx(math.log(10), abs=1e-8)
    for got, (n, b) in zip(out["withBackground"], BACKGROUND_CASES):
        assert got == pytest.approx(_limit(n, b), rel=1e-7), (n, b)
    # Nothing seen: 2.30 whatever the background.
    assert out["zeroSeen"] == pytest.approx([math.log(10)] * 4, abs=1e-8)
    assert out["area"] == pytest.approx(1, abs=1e-3)


def test_each_published_search_is_reproduced(out: dict) -> None:
    assert out["ppk"] == pytest.approx(PPK, rel=1e-12) and PPK == pytest.approx(3.343e32, rel=1e-3)
    got = {row["id"]: row for row in out["published"]}
    assert set(got) == set(PUBLISHED)
    # By hand, 2020, p -> e+ pi0: 450.7 kt yr; (lower + upper) efficiency of each period, weighted.
    exposure = [92.1 + 19.3, 49.1 + 10.3, 31.9 + 6.7, 199.5 + 41.8]
    efficiency = [18.3 + 20.0, 16.6 + 19.4, 18.7 + 20.3, 18.2 + 19.2]
    weighted = sum(a * b for a, b in zip(exposure, efficiency)) / sum(exposure) / 100
    by_hand = sum(exposure) * PPK * weighted / math.log(10)
    assert sum(exposure) == pytest.approx(450.7) and weighted == pytest.approx(0.37575, abs=1e-5)
    assert got["sk-2020-e-pi0"]["lifetime"] == pytest.approx(by_hand, rel=1e-4)
    # 1998: 25.5 kt yr, 44%, nothing seen.
    assert got["sk-1998-e-pi0"]["lifetime"] == pytest.approx(25.5 * PPK * 0.44 / math.log(10), rel=1e-6)
    for key, row in got.items():
        off = row["lifetime"] / PUBLISHED[key] - 1
        print(f"{key}: one bin {row['lifetime']:.3g} yr, paper {PUBLISHED[key]:.2g} yr, {100 * off:+.1f}%")
        assert abs(off) < (0.03 if "2020" in key else 0.12), key


def _by_hand(bins: list[tuple[float, float, int]]) -> float:
    """The 90% limit on the total signal, by summing the flat-prior posterior of separate bins
    (share of the signal, background, events seen)."""
    step = 0.001
    density = [math.prod((s * f + b) ** n * math.exp(-s * f) for f, b, n in bins) for s in (step * (i + 0.5) for i in range(40000))]
    total, running = math.fsum(density), 0.0
    for i, value in enumerate(density):
        running += value
        if running >= 0.9 * total:
            return step * (i + 1)
    raise AssertionError("no limit")


def test_the_page_says_truly_why_the_paper_differs(out: dict) -> None:
    # Nothing seen: dividing the data into bins changes nothing, so the page must not blame it.
    assert _by_hand([(0.45, 0.02, 0), (0.55, 0.57, 0)]) == pytest.approx(math.log(10), abs=0.002)
    # One seen in the cleaner bin: it does.
    assert abs(_by_hand([(0.45, 0.02, 1), (0.55, 0.92, 0)]) - _limit(1, 0.94)) > 0.1
    nothing, some = out["reasons"]
    assert "apart" not in nothing and "uncertainties" in nothing and "apart" in some


def test_ten_times_the_exposure(out: dict) -> None:
    free, sk, noisy = out["gain"]
    assert free == pytest.approx(10, rel=1e-9)
    assert math.sqrt(10) < noisy < 3.8 and noisy < sk < free
    assert out["expected"][:2] == pytest.approx([_expected(0.59), _expected(5.9)], rel=1e-6)
    assert out["expected"][2] == pytest.approx(_expected(101), rel=0.005)  # the bell-curve shortcut
    assert out["typed"]["lifetime"] == pytest.approx(100 * PPK * 0.5 / math.log(10), rel=1e-9)
    assert out["held"] == [None, 1, 37.5, 3, None, 20, 10.05]
    assert out["words"] == ["2.5 × 10³⁴", "2% higher", "1% lower"]


def test_every_number_is_quoted_and_matches_the_atlas() -> None:
    sources = {_record("sources", p.stem)["id"] for p in (DATA / "sources").glob("*.json")}
    nodes = [*FILE["constants"].values(), *FILE["reference_limits"], FILE["unified_zero"]]
    for case in FILE["cases"]:
        nodes += [case["background"], case["observed"]]
        nodes += [f for period in case["periods"] for f in period["exposure"] + period["efficiency"]]
        record = _record("measurements", case["measurement"])
        point = next(p for p in record["points"] if p["key"] == case["channel"])
        assert point["value"] == PUBLISHED[case["id"]], case["id"]
    for node in nodes:
        assert node["as_written"] in node["quote"] and node["locator"] and set(node["sources"]) <= sources, node
    # The totals the papers print are the sums of the parts.
    totals = {1998: 25.5, 2009: 140.9, 2016: 306.3, 2020: 450.7}
    for case in FILE["cases"]:
        assert sum(f["value"] for p in case["periods"] for f in p["exposure"]) == pytest.approx(totals[case["year"]])
    assert FILE["start"] == "sk-2020-e-pi0"


def test_the_validator_asks_for_quotes_that_hold_the_numbers() -> None:
    from hepgraph.atlas import models
    from hepgraph.atlas.load import load_atlas

    measurements = load_atlas(DATA).measurements
    assert not models._limit(FILE, measurements).problems
    broken = json.loads(json.dumps(FILE))
    broken["cases"][0]["periods"][0]["efficiency"][0]["value"] = 54
    broken["cases"][1]["background"].pop("quote")
    broken["cases"][2]["measurement"] = "no-such-measurement"
    rules = [(rule, tokens[:2]) for rule, tokens, *_ in models._limit(broken, measurements).problems]
    assert ("model-quote", ("cases", 0)) in rules and ("model-quote", ("cases", 1)) in rules
    assert ("model-dimension", ("cases", 2)) in rules
    broken["cases"] = []
    assert [rule for rule, *_ in models._limit(broken, measurements).problems] == ["model-type"]


def test_the_page_is_registered_and_built() -> None:
    from hepgraph.atlas.build import build

    built = build(DATA, ROOT / "static" / "atlas" / "generated", check=True).files
    assert json.loads(built["pages.json"])["pages"]["view/set-limit"][0] == "Set the proton-lifetime limit yourself"
    assert "set-limit" not in json.loads(built["models/index.json"])["models"]
    bundle = json.loads(built["models/set-limit.json"])
    assert {c["id"]: c["published"]["value"] for c in bundle["cases"]} == PUBLISHED
    assert all(c["published"]["quote"] and c["published"]["sources"] for c in bundle["cases"])
    rows = (JS / "views" / "activity-rows.js").read_text(encoding="utf-8")
    assert rows.count("href: '/atlas/view/set-limit'") == 1


STATE_SCRIPT = r"""
const at = (path) => { window.location = new URL('http://atlas.test' + path); };
globalThis.window = { location: new URL('http://atlas.test/atlas/view/set-limit?lm1=sk-2016-e-pi0&lm2=900&lm5=x'),
  addEventListener: () => {}, history: { pushState: (s, t, url) => at(url), replaceState: (s, t, url) => at(url) } };
const state = await import(process.argv[1]);
state.init();
const opened = state.get().setLimit;
state.patchQuietly({ setLimit: { case: 'sk-2020-e-pi0', exposure: 4507, efficiency: null, rate: 0.5, observed: 2 } });
const written = window.location.search;
const linked = state.patchFromLink('/atlas/view/set-limit?lm3=40').setLimit;
state.navigate({ entity: { type: 'view', slug: 'design' } });
console.log(JSON.stringify({ opened, written, linked, left: [window.location.search, state.get().setLimit] }));
"""


def test_the_address_keeps_the_inputs() -> None:
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run(
        [NODE, "--no-warnings", "--input-type=module", "-e", STATE_SCRIPT, (JS / "state.js").as_uri()],
        capture_output=True, text=True, timeout=120,
    )
    assert run.returncode == 0, run.stderr
    got = json.loads(run.stdout)
    assert got["opened"] == {"case": "sk-2016-e-pi0", "exposure": "900", "efficiency": None, "rate": None, "observed": None}
    assert got["written"] == "?lm1=sk-2020-e-pi0&lm2=4507&lm4=0.5&lm5=2"
    assert got["linked"]["efficiency"] == "40" and got["linked"]["case"] is None
    assert got["left"] == ["", None]
