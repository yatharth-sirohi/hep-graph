"""From a handful of events to a branching ratio (static/atlas/js/views/count-to-rate-model.js
and data/atlas/models/count-to-rate.json), stage 1: the data, the validator's rule and the sums.

The model is run under Node on the sourced file. What it must give is worked out here by other
means (closed forms, direct sums, a brute-force profile) or read from the papers:

  * KOTO: no event is 2.303 signal events, 2.15e-9 against the published 2.2e-9;
  * NA62: one total count against the nine-category fit, value within 5%, errors within 15%;
  * Feldman and Cousins' own tables; the PDG's table of Poisson limits with no background.
"""
from __future__ import annotations

import copy
import json
import math
import shutil
import statistics
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
FILE = json.loads((DATA / "models" / "count-to-rate.json").read_text(encoding="utf-8"))
CASES = {c["id"]: c for c in FILE["cases"]}



def rel(expected, part=1e-6):
    """A relative comparison only: pytest.approx's default absolute 1e-12 would swamp a
    branching ratio of 1e-10."""
    return pytest.approx(expected, rel=part, abs=0)


NODE_SCRIPT = r"""
import fs from 'node:fs';
const m = await import(`${process.argv[1]}/views/count-to-rate-model.js`);
const data = JSON.parse(fs.readFileSync(0, 'utf8'));
const na = m.defaults(data, 'na62');
const koto = m.defaults(data, 'koto');
const exact = { ...na, sigma: 0 };
const cls = [0.68, 0.9, 0.99];
console.log(JSON.stringify({
  na, koto,
  naOut: m.compute(data, na), naExact: m.compute(data, exact), kotoOut: m.compute(data, koto),
  fcTable: data.fc_table.map((t) => m.fcInterval(t.n, t.b, 0, t.cl)),
  noBackground: [0, 1, 2, 3, 4].map((n) => m.classicalInterval(n, 0, 0, 0.9).hi),
  classical31: m.classicalInterval(3, 1, 0, 0.9).hi,
  zeroEvents: cls.map((cl) => [0, 5, 30].map((b) => m.classicalInterval(0, b, 0.5, cl).hi)),
  profile: [m.deviance(20, 5, 7.03, 0.935), m.deviance(2, 0.5, 6, 2), m.deviance(0, 1.5, 3, 1)],
  fcSmooth: [m.fcInterval(3, 1, 0, 0.9), m.fcInterval(3, 1, 0.001, 0.9), m.fcInterval(20, 7.03, 0.45, 0.9), m.fcInterval(20, 7.03, 0.55, 0.9)],
  fcRise: [[0, 0.68, 1], [0, 0.9, 1], [3, 0.9, 0.5], [3, 0.99, 10], [0, 0.6827, 0]].map(([n, cl, sigma]) => {
    let low = Infinity;
    let rise = 0;
    for (let b = 0; b <= 10; b += 0.5) {
      const { hi } = m.fcInterval(n, b, sigma, cl);
      rise = Math.max(rise, hi - low);
      low = Math.min(low, hi);
    }
    return rise;
  }),
  sesEnds: [1e-12, 1e-8].map((ses) => m.compute(data, { ...na, ses })),
  widths: [15, 60].map((n) => m.likelihoodInterval(n, 0, 0, 0.6827)),
  levels: cls.map((cl) => ['classical', 'fc', 'likelihood'].map((k) => m.INTERVALS[k](12, 4, 0, cl))),
  sigmas: [0, 1, 3, 10].map((sigma) => ({ s: m.split({ ...na, sigma }), z: m.significance(20, 7.03, sigma) })),
  ends: [[0, 0, 0], [0, 30, 10], [60, 0, 0], [60, 30, 10]].map(([observed, background, sigma]) =>
    ['classical', 'fc', 'likelihood'].map((method) => m.result(method, { ...na, observed, background, sigma }))),
  address: [
    m.addressOf(data, na), m.addressOf(data, koto),
    m.addressOf(data, { ...koto, observed: 3, background: 1.5, sigma: 0.2, ses: 1e-10, method: 'fc', cl: 0.95 }),
    m.inputsFrom(data, { cr1: 'koto', cr2: '3', cr3: '1.5,0.2', cr4: '1e-10', cr5: 'fc,0.95' }),
    m.inputsFrom(data, { cr2: '999', cr3: '-4,99', cr4: '5', cr5: 'guess,0.2' }),
    m.inputsFrom(data, { cr1: 'nobody', cr2: '', cr3: 'x', cr4: 'y' }),
  ],
  rows: m.downloadRows(data, na),
  curve: m.likelihoodCurve(exact),
  words: ['na62', 'koto'].map((id) => {
    const i = m.defaults(data, id);
    return [m.resultText(m.result(i.method, i), i.ses), m.publishedText(data, id)];
  }),
  warnings: [
    m.warnings(na), m.warnings({ ...na, method: 'fc', observed: 7 }), m.warnings({ ...na, observed: 4 }),
    m.warnings({ ...na, background: 1, sigma: 0.8 }),
  ],
  plot: m.plotRows({ points: [
    { from: 'a', kind: 'value', value: 9.6, unit: '10^-11', series: 'na62', sources: ['src:x'], locator: 'l', quote: 'q' },
    { from: 'b', draw: false, series: 'na62', sources: ['src:y'] },
    { from: 'c', series: 'prediction', sources: ['src:z'] },
  ] }, { a: { label: 'NA62', paper: { arxiv: '2607.16413' } } }),
}));
"""


@pytest.fixture(scope="module")
def out() -> dict:
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run([NODE, "--input-type=module", "-e", NODE_SCRIPT, str(JS)],
                         input=json.dumps(FILE), capture_output=True, text=True, timeout=600)
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout)


def _pois(n: int, mean: float) -> float:
    return math.exp(-mean + (n * math.log(mean) if n else 0) - math.lgamma(n + 1))


def _marginal_tail(n: int, b0: float, sigma: float) -> float:
    """P(N >= n) with the background averaged over a Gaussian cut at zero (midpoint sum)."""
    step = 12 * sigma / 6000
    total = weight = 0.0
    for i in range(6000):
        b = b0 - 6 * sigma + (i + 0.5) * step
        if b <= 0:
            continue
        w = math.exp(-0.5 * ((b - b0) / sigma) ** 2)
        total += w * (1 - math.fsum(_pois(k, b) for k in range(n)))
        weight += w
    return total / weight


def _bisect(f, lo: float, hi: float) -> float:
    for _ in range(200):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if f(mid) else (lo, mid)
    return lo


# -- the published cases ------------------------------------------------------

def test_koto_with_no_event_reproduces_the_published_limit(out):
    koto, limit = out["koto"], out["kotoOut"]["headline"]
    assert (koto["observed"], koto["method"], koto["cl"]) == (0, "classical", 0.9)
    assert limit["kind"] == "limit" and limit["lo"] == 0
    assert limit["hi"] == rel(-math.log(0.1) * 9.33e-10, 1e-4)
    # 2.148e-9 against 2.2e-9: 2.4% low. The paper also folds in the sensitivity's uncertainty:
    # averaging exp(-BR/SES) over its 9% Gaussian gives 2.17e-9, the published value to its precision.
    def none_seen(br):
        g = [(1 + .09 * x / 100, math.exp(-0.5 * (x / 100) ** 2)) for x in range(-500, 501)]
        return sum(w * math.exp(-br / 9.33e-10 * k) for k, w in g) / sum(w for _, w in g)
    assert round(_bisect(lambda br: none_seen(br) > .1, 0, 1e-8) * 1e9, 1) == 2.2
    assert limit["hi"] == rel(CASES["koto"]["published"]["upper"]["value"], 0.03)
    assert out["kotoOut"]["point"] == {"plot": "rare-kaon-decays", "panel": "neutral", "kind": "limit",
                                       "value": rel(limit["hi"]), "lo": None, "hi": None}
    assert koto["sigma"] == pytest.approx((math.hypot(.055, .052) + math.hypot(.055, .067)) / 2)


def test_na62_one_total_count_against_the_papers_fit(out):
    published = CASES["na62"]["published"]
    assert (out["na"]["observed"], out["na"]["background"], out["na"]["method"]) == (20, 7.03, "likelihood")
    assert out["na"]["sigma"] == pytest.approx(0.935)
    for key in ("naOut", "naExact"):
        head = out[key]["headline"]
        assert head["kind"] == "measurement"
        assert head["value"] == rel((20 - 7.03) * 0.839e-11, 1e-9)
        # one total for nine categories: 3% on the value, at most 6% on the errors
        assert head["value"] == rel(published["value"]["value"], 0.05)
        assert head["plus"] == rel(published["plus"]["value"], 0.15)
        assert head["minus"] == rel(published["minus"]["value"], 0.15)
    # exact background: the closed form, 2 (mu - n - n ln(mu/n)) = 1
    q = lambda mu: 2 * (mu - 20 - 20 * math.log(mu / 20))
    up = _bisect(lambda mu: q(mu) < 1.0000, 20, 40)
    low = _bisect(lambda mu: q(mu) > 1.0000, 5, 20)
    head = out["naExact"]["headline"]
    assert head["plus"] == rel((up - 20) * 0.839e-11, 1e-3)
    assert head["minus"] == rel((20 - low) * 0.839e-11, 1e-3)
    point = out["naOut"]["point"]
    assert (point["panel"], point["kind"]) == ("charged", "value")
    assert point["value"] == pytest.approx(10.88, abs=0.01)


def test_na62_significance(out):
    exact = 1 - math.fsum(_pois(k, 7.03) for k in range(20))
    z = statistics.NormalDist().inv_cdf(1 - exact)
    assert out["naOut"]["countingSignificance"]["p"] == pytest.approx(exact, rel=1e-6)
    assert out["naOut"]["countingSignificance"]["z"] == pytest.approx(z, abs=1e-4)
    assert z == pytest.approx(3.91, abs=0.01)
    wide = _marginal_tail(20, 7.03, 0.935)
    assert out["naOut"]["significance"]["p"] == pytest.approx(wide, rel=2e-3)
    # 3.6 against the paper's 3.4 (nine categories, its own test)
    assert out["naOut"]["significance"]["z"] == pytest.approx(3.63, abs=0.01)


# -- the methods against tables and independent sums --------------------------

def test_feldman_cousins_gives_the_tables_of_their_paper(out):
    assert len(FILE["fc_table"]) >= 12
    for entry, ours in zip(FILE["fc_table"], out["fcTable"]):
        # printed to 0.01, built on a grid of 0.005 in s and 0.001 in b
        assert ours["lo"] == pytest.approx(entry["lo"], abs=0.02), entry
        assert ours["hi"] == pytest.approx(entry["hi"], abs=0.02), entry


def test_fc_is_continuous_in_the_background_uncertainty(out):
    zero, tiny, below, above = out["fcSmooth"]
    assert tiny["lo"] == pytest.approx(zero["lo"], abs=0.02)
    assert tiny["hi"] == pytest.approx(zero["hi"], abs=0.02)
    # nothing jumps with a wider uncertainty
    assert above["hi"] == pytest.approx(below["hi"], abs=0.15)


def test_fc_upper_end_never_rises_with_the_background(out):
    # the paper's rule, for a known and for an uncertain background; without the search over b the
    # upper end climbs by up to 0.3 events
    assert max(out["fcRise"]) < 0.08


def test_classical_limit(out):
    # PDG table of one-sided 90% limits with no background
    assert out["noBackground"] == pytest.approx([2.30, 3.89, 5.32, 6.68, 7.99], abs=0.006)
    cdf = lambda mean: math.fsum(_pois(k, mean) for k in range(4))
    assert out["classical31"] == pytest.approx(_bisect(lambda s: cdf(s + 1) / cdf(1) > .1, 0, 30), abs=1e-3)
    # no event: -ln(1 - CL), whatever the background and its uncertainty
    for cl, row in zip((.68, .9, .99), out["zeroEvents"]):
        assert row == pytest.approx([-math.log(1 - cl)] * 3, abs=1e-3)


def test_profile_likelihood_against_a_brute_force_over_the_background(out):
    def lnl(n, s, b0, sigma):
        def at(b):
            return (n * math.log(s + b) if n else 0) - s - b - 0.5 * ((b - b0) / sigma) ** 2
        return max(at(i * 1e-4) for i in range(1, 200000))

    for got, (n, s, b0, sigma) in zip(out["profile"], [(20, 5, 7.03, .935), (2, .5, 6, 2), (0, 1.5, 3, 1)]):
        best = max(0, n - b0)
        assert got == pytest.approx(2 * (lnl(n, best, b0, sigma) - lnl(n, s, b0, sigma)), rel=1e-3)


# -- what changes when a control moves ----------------------------------------

def test_branching_ratio_scales_with_the_sensitivity(out):
    low, high = out["sesEnds"]
    for method in ("classical", "fc", "likelihood"):
        assert high["methods"][method]["hi"] / low["methods"][method]["hi"] == pytest.approx(1e4)
        assert high["methods"][method]["events"] == low["methods"][method]["events"]
    assert low["significance"] == high["significance"]
    assert high["sesPart"] / low["sesPart"] == pytest.approx(1e4)
    assert out["naOut"]["sesPart"] == rel(out["naOut"]["headline"]["value"] * .054 / .839)


def test_counting_width_and_confidence_level(out):
    small, large = out["widths"]
    assert (large["hi"] - large["lo"]) / (small["hi"] - small["lo"]) == pytest.approx(2, rel=0.02)
    for method in range(3):
        ends = [row[method]["hi"] for row in out["levels"]]
        assert ends == sorted(ends) and ends[0] < ends[2]


def test_background_uncertainty_widens_the_error_and_lowers_the_significance(out):
    parts = []
    for row in out["sigmas"]:
        plus = row["s"]["plus"]
        assert plus["total"] ** 2 == rel(plus["counting"] ** 2 + plus["background"] ** 2)
        parts.append(plus["background"])
    assert parts[0] == 0 and parts == sorted(parts) and parts[3] > 3 * parts[1]
    z = [row["z"]["z"] for row in out["sigmas"]]
    assert z == sorted(z, reverse=True) and z[3] < 2


def test_one_event_more_or_fewer_and_the_first_measurement(out):
    near = out["naOut"]["neighbours"]
    assert [n["observed"] for n in near] == [19, 20, 21]
    assert near[0]["value"] < near[1]["value"] < near[2]["value"]
    assert near[2]["value"] - near[1]["value"] == rel(0.839e-11)
    assert [n["observed"] for n in out["kotoOut"]["neighbours"]] == [0, 1]
    q0 = lambda n: 2 * (n * math.log(n / 7.03) - (n - 7.03))
    first = next(n for n in range(8, 61) if q0(n) > 1.0000)
    assert out["naExact"]["firstMeasurement"] == first == 10
    assert out["naOut"]["firstMeasurement"] == 11          # the background's uncertainty costs one event
    assert out["kotoOut"]["firstMeasurement"] is None      # a classical limit stays a limit


def test_the_ends_of_the_controls_stay_physical(out):
    for row in out["ends"]:
        for result in row:
            assert 0 <= result["lo"] <= result["hi"] < float("inf"), result
            assert (result["kind"] == "measurement") == (result["lo"] > 0)
    assert [r["kind"] for r in out["ends"][2]] == ["limit", "measurement", "measurement"]


def test_the_likelihood_curve(out):
    curve = out["curve"]
    assert curve[0]["br"] == 0 and len(curve) == 101
    assert min(p["deviance"] for p in curve) < 0.01
    assert curve[0]["deviance"] == pytest.approx(2 * (20 * math.log(20 / 7.03) - 12.97))


# -- the address and the download ---------------------------------------------

def test_address(out):
    na, koto, changed, back, held, junk = out["address"]
    assert na == {} and koto == {"cr1": "koto"}
    assert changed == {"cr1": "koto", "cr2": "3", "cr3": "1.5,0.2", "cr4": "1e-10", "cr5": "fc,0.95"}
    assert back == {"case": "koto", "observed": 3, "background": 1.5, "sigma": .2, "ses": 1e-10,
                    "method": "fc", "cl": .95}
    assert (held["observed"], held["background"], held["sigma"], held["ses"], held["method"], held["cl"]) \
        == (60, 0, 10, 1e-8, "likelihood", .68)
    assert junk == out["na"]


def test_download_rows(out):
    rows = out["rows"]
    by_kind = lambda kind: [r for r in rows if r["what"] == kind]
    assert [r["name"] for r in by_kind("input")][:3] == ["case", "observed events", "expected background"]
    outputs = {r["name"]: r["value"] for r in by_kind("output")}
    for method in ("Upper limit (CLs, flat prior)", "Feldman and Cousins", "Likelihood"):
        assert f"{method}: upper end" in outputs and f"{method}: lower end" in outputs
    assert len(by_kind("likelihood curve")) == 101
    published = [r for r in rows if r["what"] in ("published input", "published result", "prediction", "method")]
    assert len(by_kind("published input")) == len(CASES["na62"]["facts"])
    for row in published:
        assert row["source"].startswith("src:") and row["paper"] and row["quote"] and row["where"], row
        assert (DATA / "sources" / f'{row["source"][4:]}.json').is_file()


def test_words_for_the_results(out):
    # NA62: 20 - 7.03 = 12.97 events, x 0.839e-11 = 10.9e-11; KOTO: ln 10 x 9.33e-10 = 2.15e-9.
    assert out["words"] == [
        ["(10.9 +4.1 \u22123.6) \u00d7 10\u207b\u00b9\u00b9",
         "(10.6 +4.0 \u22123.4 (stat) \u00b1 0.9 (syst)) \u00d7 10\u207b\u00b9\u00b9"],
        ["< 2.15 \u00d7 10\u207b\u2079", "< 2.2 \u00d7 10\u207b\u2079"],
    ]


def test_warnings_and_plot_rows(out):
    assert out["warnings"] == [[], ["fc-background"], ["likelihood-few"], ["sigma-wide"]]
    assert [(r["value"], r["unit"], r["source"], r["paper"]) for r in out["plot"]] == [
        (9.6, "10^-11 branching ratio", "src:x", "arXiv:2607.16413")]


# -- the validator and the build ----------------------------------------------

@pytest.fixture(scope="module")
def atlas():
    return load.load_atlas(DATA)


def _findings(atlas, record) -> list:
    return [p for p in models._counts(record, atlas).problems if p[3] == "error"]


@pytest.mark.parametrize("break_it", [
    lambda r: r["cases"][0]["facts"]["background"].update(value=7.3),             # not what the quote prints
    lambda r: r["cases"][0]["facts"]["ses"].update(value=8.39e-11),               # not the quote's power of ten
    lambda r: r["cases"][0]["facts"]["observed"].update(quote=""),
    lambda r: r["cases"][0]["published"]["value"].update(value=10.6e-10),         # not the Atlas's point
    lambda r: r["cases"][0]["published"]["plus"].update(value=3.4e-11, as_written="3.4"),
    lambda r: r["cases"][1]["published"]["upper"].update(value=2.2e-10),
    lambda r: r["cases"][0]["predictions"][1]["uncertainty"].update(value=0.42e-12),
    lambda r: r["cases"][0].update(measurement="no-such-record"),
    lambda r: r["cases"][0].update(method="guess"),
    lambda r: r["cases"][0]["facts"].pop("ses"),
    lambda r: r["fc_table"][0].update(hi=1.30),
    lambda r: r["methods"].pop("fc"),
    lambda r: r["papers"].pop("src:ctr-feldman-cousins-1998"),
    lambda r: r["controls"]["observed"].update(max=10),
])
def test_the_validator_refuses_a_broken_file(atlas, break_it):
    record = copy.deepcopy(FILE)
    assert not _findings(atlas, record)
    break_it(record)
    assert _findings(atlas, record)


def test_the_bundle_is_the_file(atlas):
    bundle = models.build_bundles(atlas)["models/count-to-rate.json"]
    assert bundle == {**FILE, "version": ""}
    assert "count-to-rate" not in models.build_bundles(atlas)["models/index.json"]["models"]
