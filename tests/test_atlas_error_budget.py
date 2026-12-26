"""Checks for "What the plus-or-minus is made of" (views/error-budget*.js, A45).

The page's arithmetic is run under Node on the plot bundles built from the Atlas's own
measurements and data/atlas/models/error-budget.json, and compared with numbers worked
out by hand:

  * parts add in quadrature; only the statistical part falls with more data;
  * the published case (k = 1, s = 1) gives the paper's total back, within its rounding;
  * an asymmetric bar stays asymmetric, and a total is never counted as a part;
  * the table, the picture and the CSV come from the same rows;
  * the data file is validated: a split the record already holds, or one that does not make
    the record's total, is an error.
"""
from __future__ import annotations

import copy
import csv
import io
import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models, pages, plots, validate

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
FILE = json.loads((ROOT / "data" / "atlas" / "models" / "error-budget.json").read_text(encoding="utf-8"))

SCRIPT = r"""
import fs from 'node:fs';
const dir = process.argv[1];
const m = await import(`${dir}/views/error-budget-model.js`);
const { buildCsv } = await import(`${dir}/research/files.js`);
const plot = await import(`${dir}/views/plot-model.js`);
const { data, bundles } = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = { sets: {} };
for (const [slug, set] of Object.entries(data.sets)) {
  const rows = m.buildRows(set, bundles[slug], data);
  const byId = (id) => rows.find((r) => r.id === id);
  const chosen = byId(set.default);
  const cited = m.citable('T', 'v', rows);
  out.sets[slug] = {
    rows: rows.map((r) => ({
      id: r.id, value: r.value, parts: r.parts, total: r.total, totalFrom: r.totalFrom, splitFrom: r.splitFrom,
      text: m.publishedText(r), label: `${r.name} ${r.which}`, short: `${r.short} ${r.which}`, published: m.project(r, 1, 1), four: m.project(r, 4, 1), none: m.project(r, 4, 0),
      cross: m.crossover(r, 1), share: m.canProject(r) ? m.statShare(r.parts) : null,
      larger: m.canProject(r) ? m.larger(r.parts) : null,
    })),
    csv: buildCsv({ preamble: ['x'], header: m.CSV_HEADER, rows: m.csvRows(rows, chosen, 4, 0.5) }),
    bibtex: plot.bibtexText(cited),
    citation: plot.citationText(cited, { link: 'https://example.org', accessed: '2026-12-22' }),
    curve: m.curve(chosen, 1),
  };
}
// A split for a value whose record holds its own parts is not read: nothing is counted twice.
const extra = { ...data, splits: [...data.splits, { point: 'atlas-2023-higgs-mass#mh', parts: [
  { type: 'stat', minus: 9, plus: 9 }, { type: 'syst', minus: 9, plus: 9 }] }] };
out.twice = m.buildRows(data.sets['higgs-mass'], bundles['higgs-mass'], extra).find((r) => r.id === 'atlas-2023-higgs-mass#mh').parts;
out.clamps = [m.clampData(0), m.clampData(1e9), m.clampData(0.001), m.clampSyst(-1), m.clampSyst(9)];
out.words = [m.barText({ minus: 0.5, plus: 0.6 }), m.barText({ minus: 0.11, plus: 0.11 })];
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def atlas():
    return load.load_atlas()


@pytest.fixture(scope="module")
def out(atlas) -> dict:
    if NODE is None:
        pytest.skip("Node is not installed")
    bundles = {slug: [plots.pack(plots._bundle(atlas, one["plot"], atlas.plots[one["plot"]]))] for slug, one in FILE["sets"].items()}
    done = subprocess.run(
        [NODE, "--no-warnings", "--input-type=module", "-e", SCRIPT, JS.as_uri()],
        input=json.dumps({"data": FILE, "bundles": bundles}), capture_output=True, text=True, timeout=120)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def rows(out, slug):
    return {r["id"]: r for r in out["sets"][slug]["rows"]}


def test_the_published_case_gives_the_papers_number_back(out) -> None:
    # ATLAS 2023: 0.09 (stat) and 0.06 (syst); sqrt(0.0081 + 0.0036) = 0.10817, printed 0.11.
    row = rows(out, "higgs-mass")["atlas-2023-higgs-mass#mh"]
    assert row["published"]["total"]["plus"] == pytest.approx(math.sqrt(0.0117), rel=1e-9)
    assert abs(row["published"]["total"]["plus"] - 0.11) < 0.005
    assert row["total"] == {"minus": 0.11, "plus": 0.11} and row["totalFrom"] == "printed"
    assert row["text"] == "125.11 ± 0.09 (stat.) ± 0.06 (syst.) GeV; total ± 0.11"
    # ATLAS 2024 W: 9.8 and 12.5 give the printed 15.9 MeV.
    w = rows(out, "w-mass")["atlas-2024-w-mass#mw"]
    assert w["published"]["total"]["plus"] == pytest.approx(15.9, abs=0.05)
    # Daya Bay 2016: the parts only are printed; the total is added here.
    d = rows(out, "theta13")["daya-bay-2016-mixing#theta13"]
    assert d["totalFrom"] == "quadrature" and d["total"]["plus"] == pytest.approx(math.hypot(0.0027, 0.0019))


def test_only_the_statistical_part_falls_with_more_data(out) -> None:
    row = rows(out, "higgs-mass")["atlas-2023-higgs-mass#mh"]
    assert row["four"]["stat"]["plus"] == pytest.approx(0.045) and row["four"]["syst"]["plus"] == pytest.approx(0.06)
    assert row["four"]["total"]["plus"] == pytest.approx(0.075)
    assert row["none"]["total"]["plus"] == pytest.approx(0.045)
    assert row["cross"]["factor"] == pytest.approx((0.09 / 0.06) ** 2) and row["cross"]["floor"]["plus"] == pytest.approx(0.06)
    assert row["share"] == pytest.approx(0.0081 / 0.0117) and row["larger"] == "stat"
    assert rows(out, "w-mass")["atlas-2024-w-mass#mw"]["larger"] == "rest"
    curve = out["sets"]["higgs-mass"]["curve"]
    assert curve[0]["k"] == pytest.approx(0.1) and curve[-1]["k"] == pytest.approx(100)
    assert all(a["total"] > b["total"] > 0.06 for a, b in zip(curve, curve[1:]))
    # A theory part does not fall either: ATLAS 2017 W, stat 7, syst 11, modelling 14.
    w = rows(out, "w-mass")["atlas-2017-w-mass#mw"]
    assert w["four"]["total"]["plus"] == pytest.approx(math.sqrt(3.5 ** 2 + 11 ** 2 + 14 ** 2))
    # and the systematic slider leaves it alone: 11 goes, 14 stays.
    assert w["none"]["theory"]["plus"] == 14 and w["none"]["total"]["plus"] == pytest.approx(math.hypot(3.5, 14))


def test_an_asymmetric_bar_stays_asymmetric(out) -> None:
    row = rows(out, "higgs-mass")["atlas-2013-higgs-mass#mh-leptons"]
    assert row["splitFrom"] == "budget" and row["totalFrom"] == "quadrature"
    assert row["total"]["plus"] == pytest.approx(math.hypot(0.6, 0.5)) and row["total"]["minus"] == pytest.approx(math.hypot(0.5, 0.3))
    assert row["four"]["total"]["plus"] == pytest.approx(math.hypot(0.3, 0.5))
    assert row["four"]["total"]["minus"] == pytest.approx(math.hypot(0.25, 0.3))
    assert row["cross"]["floor"] == {"minus": pytest.approx(0.3), "plus": pytest.approx(0.5)}
    assert out["words"] == ["+0.6 −0.5", "± 0.11"]
    assert out["clamps"] == [1, 100, 0.1, 0, 1.5]


def test_a_total_is_never_a_part_and_a_missing_split_stays_whole(out) -> None:
    for slug in FILE["sets"]:
        for name in ("label", "short"):         # no two results look the same in the list or the table
            assert len({r[name] for r in out["sets"][slug]["rows"]}) == len(out["sets"][slug]["rows"])
        for row in out["sets"][slug]["rows"]:
            assert "total" not in row["parts"]
            if not row["parts"]:
                assert row["published"] is None
    assert out["twice"]["stat"] == {"minus": 0.09, "plus": 0.09}
    w = rows(out, "w-mass")
    whole = w["lhc-tevatron-2023-w-mass#mw"]
    assert whole["splitFrom"] is None and whole["total"] == {"minus": 11.5, "plus": 11.5} and whole["four"] is None
    # The likelihood fit's total stays the printed 0.24; the parts are the paper's second method.
    both = rows(out, "higgs-mass")["atlas-2018-higgs-mass#mh"]
    assert both["total"] == {"minus": 0.24, "plus": 0.24} and both["published"]["total"]["plus"] == pytest.approx(math.hypot(0.19, 0.13))
    assert w["d0-2012-w-mass#mw"]["parts"]["syst"]["plus"] == 20  # printed in GeV, shown in MeV
    # The words are in one unit: a value the listing prints as 81.8 GeV is not set beside +6000 MeV.
    assert w["ua1-1989-w-mass#mw-mu"]["text"] == "81800 +6000 −5300 (stat.) ± 2600 (syst.) MeV"
    for row in out["sets"]["w-mass"]["rows"]:
        assert float(row["text"].split(" ±")[0].split(" +")[0].replace(" ", "").replace(",", "")) == row["value"], row["text"]
    assert w["ua1-1989-w-mass#mw-e"]["value"] == 82700 and w["ua1-1989-w-mass#mw-e"]["parts"]["syst"]["plus"] == 2700


def test_the_csv_holds_the_inputs_the_outputs_and_every_published_value(out) -> None:
    found = out["sets"]["higgs-mass"]
    table = list(csv.DictReader(io.StringIO("\n".join(
        line for line in found["csv"].lstrip("\ufeff").splitlines() if not line.startswith("#")))))
    assert [r["row"] for r in table[:2]] == ["input", "worked out"]
    assert table[0]["data_factor"] == "4" and table[0]["systematic_factor"] == "0.5"
    assert float(table[1]["total_plus"]) == pytest.approx(math.hypot(0.045, 0.03))
    published = {r["id"]: r for r in table[2:]}
    assert set(published) == set(rows(out, "higgs-mass"))
    for key, row in rows(out, "higgs-mass").items():   # the same split as the picture and the table
        for part in ("stat", "syst"):
            assert (float(published[key][f"{part}_plus"]) if published[key][f"{part}_plus"] else None) == \
                (row["parts"].get(part) or {}).get("plus")
        assert published[key]["quote"] and published[key]["source_ids"] and published[key]["arxiv"]
    cms = published["cms-2020-higgs-mass#mh"]
    assert "0.11 (stat)" in cms["split_quote"] and cms["split_from"] == "budget"
    assert cms["total_from"] == "printed" and cms["total_plus"] == "0.14"
    assert found["bibtex"].count("@") == len({r["id"].split("#")[0] for r in found["rows"]})
    assert "arXiv:2308.04775" in found["citation"]


def test_what_a_paper_says_in_words_is_kept_with_its_quote(out, atlas) -> None:
    found = out["sets"]["theta13"]
    table = {r["id"]: r for r in csv.DictReader(io.StringIO("\n".join(
        line for line in found["csv"].lstrip("\ufeff").splitlines() if not line.startswith("#")))) if r["row"] == "published"}
    for remark in FILE["remarks"]:
        row = table[remark["point"]]
        assert row["said_of_the_total"] == remark["name"] and row["said_of_the_total_quote"] == remark["quote"]
        assert row["stat_plus"] == "" and row["total_from"] == "printed"
    split = copy.deepcopy(FILE)                 # a value with parts needs no remark
    split["remarks"].append({**copy.deepcopy(FILE["remarks"][0]), "point": "cms-2020-higgs-mass#mh"})
    assert any("this one has them" in m for _, m in findings(atlas, split))
    own = copy.deepcopy(FILE)
    own["remarks"].append({**copy.deepcopy(FILE["remarks"][0]), "point": "atlas-2023-higgs-mass#mh"})
    assert any("this one has them" in m for _, m in findings(atlas, own))


def context(atlas):
    return validate._Context(atlas=atlas, build_date="2026-12-22", raw=validate._RawIndex(), selection="2026-12")


def findings(atlas, record):
    return [(rule, message) for rule, _, message, level in models._budget(record, atlas).problems if level == "error"]


def test_the_data_file_is_valid_and_a_broken_one_is_not(atlas) -> None:
    assert not findings(atlas, FILE)
    ctx = context(atlas)
    assert not [f for f in models.check(ctx) if "error-budget" in str(f) and "error" == getattr(f, "level", "")]
    twice = copy.deepcopy(FILE)                 # the record holds its own parts already
    twice["splits"].append({**copy.deepcopy(FILE["splits"][3]), "point": "atlas-2023-higgs-mass#mh"})
    assert any("never counted twice" in m for _, m in findings(atlas, twice))
    wrong = copy.deepcopy(FILE)
    cms = next(s for s in wrong["splits"] if s["point"] == "cms-2020-higgs-mass#mh")
    cms["parts"][0]["plus"] = cms["parts"][0]["minus"] = 0.2       # not in the quote, and not the total
    found = findings(atlas, wrong)
    assert any(rule == "model-quote" for rule, _ in found)
    wrong = copy.deepcopy(FILE)
    cms = next(s for s in wrong["splits"] if s["point"] == "cms-2020-higgs-mass#mh")
    cms["parts"][0].update(plus=0.08, minus=0.08)
    assert any("in quadrature" in m for _, m in findings(atlas, wrong))
    wrong = copy.deepcopy(FILE)
    wrong["named"][0]["point"] = "nobody#mh"
    assert any(rule == "model-reference" for rule, _ in findings(atlas, wrong))
    wrong = copy.deepcopy(FILE)
    del wrong["named"][0]["quote"]
    assert any(rule == "model-quote" for rule, _ in findings(atlas, wrong))
    assert len(FILE["named"]) >= 10


def test_the_page_is_registered_and_built(atlas) -> None:
    files = models.build_bundles(atlas)
    assert files["models/error-budget.json"]["splits"] == FILE["splits"]
    assert "error-budget" not in files["models/index.json"]["models"]
    for slug in FILE["sets"]:
        assert pages.VIEW_PAGES[f"view/error-budget/{slug}"][0].startswith("What the plus-or-minus is made of")
    assert (JS / "views" / "activity-rows.js").read_text(encoding="utf-8").count("href: '/atlas/view/error-budget/higgs-mass'") == 1
