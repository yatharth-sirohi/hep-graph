"""Unit checks for "Do these measurements agree?" (static/atlas/js/views/agree*.js), A41.

The combining rules are run under Node on hand-worked numbers, and on the Atlas's own plot
bundles:

  * weighted average, chi-square, p-value, scale factor, its ceiling, the shared error, pulls;
  * what may not be combined: an average or a prediction, a range, a 90% error, a result and the
    one that replaced it or adds its data, a combination and its inputs, two quantities;
  * each published case reproduces its published value;
  * the address, the CSV file, and that the plot's own marks and CSV are left as they were;
  * data/atlas/models/agree.json: every rule and case quoted, every measurement it names drawn.
"""
from __future__ import annotations

import copy
import datetime as dt
import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models, pages, plots, validate

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(not NODE, reason="node is not installed")

SCRIPT = r"""
import fs from 'node:fs';
const dir = process.argv[1];
const { bundles, facts } = JSON.parse(fs.readFileSync(0, 'utf8'));
const A = await import(`${dir}/views/agree-model.js`);
const P = await import(`${dir}/views/plot-model.js`);
const rows = (...list) => list.map(([value, sigma]) => ({ value, sigma }));
const one = A.combine(rows([10, 1], [14, 1]));
const two = A.combine(rows([10, 1], [12, 2]));
const shared = A.combine(rows([10, 1], [14, 1]), { shared: 0.6 });
const ceiling = A.combine(rows([0, 1], [3, 1], [60, 100]));
const hand = {
  one, two, shared, ceiling, calm: A.combine(rows([0, 1], [0.1, 1], [1, 100])),
  unscaled: A.combine(rows([10, 1], [14, 1]), { scale: false }),
  capped: A.combine(rows([10, 1], [14, 2]), { shared: 9 }),
  alone: A.combine(rows([10, 1])), none: A.combine([]),
  pulls: [A.pull({ value: 10, sigma: 1 }, one, true), A.pull({ value: 14, sigma: 1 }, one, true),
    A.pull({ value: 16, sigma: 1 }, one, false), A.pull({ value: 10, sigma: 1 }, A.combine(rows([10, 1])), true)],
  p: [A.chi2Prob(3.841458820694124, 1), A.chi2Prob(2, 2), A.chi2Prob(18.307038053275146, 10), A.chi2Prob(0, 3)],
  verdicts: [A.verdict(two), A.verdict(one), A.verdict(A.combine(rows([10, 1], [12, 1])))],
  uneven: A.measurementOf({ paper: { role: 'data' }, point: { kind: 'value', value: 10, bar: [8, 13] } }),
  no: [['average', { kind: 'value', value: 1, bar: [0, 2] }], ['prediction', { kind: 'value', value: 1, bar: [0, 2] }],
    ['data', { kind: 'interval' }], ['data', { kind: 'value', value: 1 }],
    ['data', { kind: 'value', value: 1, bar: [0, 2], level: { value: 0.9 } }]]
    .map(([role, point]) => A.measurementOf({ paper: { role }, point }).ok),
};
const made = {};
for (const [plot, ids] of Object.entries(A.PANELS)) {
  for (const id of ids) {
    const model = P.buildModel(bundles[plot], id);
    const before = JSON.stringify(model);
    const where = { link: 'https://x/plot', accessed: '2026-12-25' };
    const plotCsv = P.csvText(model, where);
    const rules = { covers: A.coverage(model), contains: facts.contains };
    const by = Object.fromEntries(model.items.map((i) => [i.id, i]));
    const cases = (facts.cases[`${plot}/${id}`] || []).map((c) => {
      const items = c.points.map((x) => by[x]);
      const got = A.combine(items.map(A.measurementOf));
      const ref = by[c.published];
      return { id: c.id, got, clashes: items.filter((i) => A.clash(i, items, rules)).length,
        published: ref.point.value, sigma: (ref.point.bar[1] - ref.point.bar[0]) / 2 };
    });
    const standing = A.standingSet(model, rules);
    const items = standing.map((x) => by[x]);
    const clashes = Object.fromEntries(model.items.map((a) => [a.id,
      model.items.filter((b) => b !== a && A.overlap(a, b, rules)).map((b) => b.id)]));
    const param = A.selectionParam(standing);
    const back = A.selectionFrom(param, model, rules);
    const chosen = items.map((item) => ({ item, ...A.measurementOf(item) }));
    const got = A.combine(chosen);
    chosen.forEach((e, i) => { e.weight = got.weights[i]; e.pull = A.pull(e, got, true); });
    const csv = A.csvText({ model, unit: 'u', result: got, scale: true, chosen, reference: null, rules: facts.rules, ruleSources: {} }, where);
    made[`${plot}/${id}`] = {
      cases, standing, clashes, param, back, csv, n: model.items.length,
      unchanged: before === JSON.stringify(model) && plotCsv === P.csvText(model, where),
      ids: model.items.map((i) => i.id),
    };
  }
}
const w = P.buildModel(bundles['w-mass'], 'main');
const wr = { covers: A.coverage(w), contains: facts.contains };
// The paper's own words that it uses older data, with every "replaced by" taken away.
const dm2 = P.buildModel(bundles['neutrino-mixing'], 'dm2-32');
const says = A.coverage({ items: dm2.items.map((i) => ({ ...i, point: { ...i.point, superseded_by: null } })), notDrawn: [] });
console.log(JSON.stringify({
  hand, made, adds: says('minos-plus-2020-mixing', 'minos-2014-mixing'),
  bad: A.selectionFrom('cdf-2012-w-mass.mw,cdf-2022-w-mass.mw,nonsense', w, wr),
  parsed: [A.parseArg(''), A.parseArg('muon-g-2'), A.parseArg('neutrino-mixing/theta13'), A.sharedFrom('7.5'), A.sharedFrom('-3'), A.sharedFrom('x')],
  relations: [['cdf-2022-w-mass#mw'], ['atlas-2017-w-mass#mw'], ['cdf-2022-w-mass#mw', 'lep-2013-w-mass#mw']].map((ids) =>
    A.relation(w.items.find((i) => i.id === 'lhc-tevatron-2023-w-mass#mw-without-cdf'), w.items.filter((i) => ids.includes(i.id)), wr)),
  roles: ['prediction', 'average'].map((role) => A.relation({ id: 'x#y', paper: { role }, point: {} }, w.items, wr)),
  names: Object.fromEntries(Object.entries(A.PANELS).flatMap(([plot, ids]) => ids.map((id) =>
    [`${plot}/${id}`, A.distinctNames(P.buildModel(bundles[plot], id)).items.filter((i) => A.measurementOf(i).ok).map((i) => i.fullName)]))),
  short: Object.fromEntries(Object.entries(A.PANELS).flatMap(([plot, ids]) => ids.flatMap((id) => {
    const names = A.distinctNames(P.buildModel(bundles[plot], id)).items.filter((i) => A.measurementOf(i).ok).map((i) => i.name);
    return [19, 36].map((most) => [`${plot}/${id} ${most}`, names.map((n) => [n, A.shortName(n, names, most)])]);
  }))),
  combinable: [A.combinable('muon-g-2', 'precision'), A.combinable('w-mass', 'main'), A.combinable('proton-decay', 'e-pi0')],
  panels: A.PANELS,
}));
"""


@pytest.fixture(scope="module")
def atlas():
    return load.load_atlas(DATA)


@pytest.fixture(scope="module")
def made(atlas) -> dict:
    ctx = validate._Context(atlas=atlas, build_date=dt.date(2026, 12, 22), raw=validate._RawIndex(),
                            selection="2026-12")
    built = plots.build_bundles(ctx)
    bundles = {}
    for path, bundle in built.items():
        if "panels" not in bundle:
            continue
        rows, papers = [], dict(bundle.get("papers") or {})
        for row in bundle["panels"]:
            part = built.get(row.get("bundle") or "")
            rows.append(part["panel"] if part else row)
            papers.update((part or {}).get("papers") or {})
        bundles[bundle["plot"]] = {**bundle, "panels": rows, "papers": papers, "version": "test"}
    facts = atlas.models["agree"]
    done = subprocess.run([NODE, "--input-type=module", "-e", SCRIPT, str(JS)], cwd=ROOT,
                          input=json.dumps({"bundles": bundles, "facts": facts}), capture_output=True, text=True, timeout=120)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def test_weighted_average_chi_square_and_scale_factor_by_hand(made):
    h = made["hand"]
    one = h["one"]                       # 10 +- 1 and 14 +- 1
    assert one["mean"] == 12 and one["ndof"] == 1 and one["chi2"] == pytest.approx(8)
    assert one["error"] == pytest.approx(1 / math.sqrt(2))
    assert one["factor"] == pytest.approx(math.sqrt(8)) and one["quoted"] == pytest.approx(2)
    assert one["p"] == pytest.approx(math.erfc(2), rel=1e-9)
    assert h["unscaled"]["quoted"] == pytest.approx(1 / math.sqrt(2))
    two = h["two"]                       # 10 +- 1 and 12 +- 2
    assert two["mean"] == pytest.approx(10.4) and two["error"] == pytest.approx(math.sqrt(0.8))
    assert two["chi2"] == pytest.approx(0.8) and two["factor"] == 1 and two["quoted"] == two["error"]
    assert two["weights"] == pytest.approx([0.8, 0.2])


def test_shared_error_and_ceiling(made):
    h = made["hand"]
    shared = h["shared"]                 # two errors of 1, 0.6 of it common
    assert shared["mean"] == 12 and shared["error"] == pytest.approx(math.sqrt(0.64 / 2 + 0.36))
    assert shared["chi2"] == pytest.approx(8 / 0.64)
    assert h["capped"]["shared"] == pytest.approx(0.99)
    assert h["calm"]["factor"] == 1 and h["calm"]["left"] == 0   # no S worked out, so nothing left out of it
    ceiling = h["ceiling"]               # the +- 100 result takes no part in S
    mean_of_precise = 1.5
    assert ceiling["mean"] == pytest.approx((0 + 3 + 60e-4) / 2.0001)
    assert ceiling["left"] == 1
    assert ceiling["factor"] == pytest.approx(math.sqrt(2 * mean_of_precise ** 2), rel=1e-3)
    assert h["alone"]["p"] is None and h["alone"]["ndof"] == 0 and h["none"] is None


def test_pulls_p_values_words_and_what_is_a_measurement(made):
    h = made["hand"]
    assert h["pulls"][:2] == pytest.approx([-2 / math.sqrt(0.5), 2 / math.sqrt(0.5)])
    assert h["pulls"][2] == pytest.approx(4 / math.sqrt(1.5)) and h["pulls"][3] is None
    assert h["p"] == pytest.approx([0.05, math.exp(-1), 0.05, 1])
    assert h["verdicts"][0].startswith("These results agree")
    assert "tension" in h["verdicts"][1] and h["verdicts"][2].startswith("More scatter")
    assert h["uneven"] == {"ok": True, "value": 10, "sigma": 2.5, "uneven": True}
    assert h["no"] == [False] * 5


def test_the_published_cases_reproduce_their_published_values(made):
    cases = {f"{panel}:{c['id']}": c for panel, row in made["made"].items() for c in row["cases"]}
    assert set(cases) == {"w-mass/main:without-cdf", "w-mass/main:with-cdf", "higgs-mass/main:atlas", "muon-g-2/value:world"}
    for name, case in cases.items():
        assert case["clashes"] == 0, name
    for name in ("w-mass/main:without-cdf", "higgs-mass/main:atlas", "muon-g-2/value:world"):
        case = cases[name]
        assert abs(case["got"]["mean"] - case["published"]) < 0.1 * case["sigma"], name
    w = cases["w-mass/main:without-cdf"]["got"]
    assert w["mean"] == pytest.approx(80369.84, abs=0.05) and w["error"] == pytest.approx(12.33, abs=0.01)
    assert [c.get("scale", True) for c in load.load_atlas(DATA).models["agree"]["cases"]["higgs-mass/main"]] == [False]
    assert cases["higgs-mass/main:atlas"]["got"]["error"] == pytest.approx(0.110, abs=0.001)
    assert cases["muon-g-2/value:world"]["got"]["error"] == pytest.approx(14.4, abs=0.05)
    # With CDF the simple average is not the published one, and the case's words say so.
    with_cdf = cases["w-mass/main:with-cdf"]
    assert with_cdf["got"]["mean"] - with_cdf["published"] > with_cdf["sigma"] and with_cdf["got"]["p"] < 0.01


def test_overlapping_and_superseded_results_cannot_be_combined(made):
    def clash(panel, a, b):
        found = made["made"][panel]["clashes"]
        assert a in found and b in found, (a, b)
        assert (b in found[a]) == (a in found[b]), "one way only"
        return b in found[a]

    w, h, dm = "w-mass/main", "higgs-mass/main", "neutrino-mixing/dm2-32"
    refused = [
        (w, "cdf-2012-w-mass#mw", "cdf-2022-w-mass#mw"),                # replaced
        (w, "atlas-2017-w-mass#mw", "atlas-2024-w-mass#mw"),
        (w, "tevatron-2012-w-mass#mw", "d0-2012-w-mass#mw"),            # a combination and an input
        (w, "lep-2013-w-mass#mw", "aleph-2006-w-mass#mw"),
        (w, "lhc-tevatron-2023-w-mass#mw", "lhcb-2021-w-mass#mw"),      # agree.json's `contains`
        (w, "lhc-tevatron-2023-w-mass#mw-without-cdf", "atlas-2024-w-mass#mw"),
        (w, "d0-1998-w-mass#mw", "d0-1999-w-mass#mw"),                  # same experiment, same run
        (h, "atlas-2023-higgs-mass#mh", "atlas-2023-diphoton-higgs-mass#mh"),
        (h, "atlas-cms-2015-higgs-mass#mh", "atlas-2023-higgs-mass#mh"),
        (h, "cms-2020-higgs-mass#mh", "cms-2024-four-lepton-higgs-mass#mh"),
        (dm, "minos-plus-2020-mixing#dm2", "minos-2014-mixing#dm2"),    # includes_data_of
        (dm, "minos-plus-2020-mixing#dm2", "minos-2011-mixing#dm2"),    # ... and what that replaced
        (dm, "sk-t2k-2024-mixing#dm2-32", "t2k-2025-mixing#dm2"),       # a joint fit and a member
        (dm, "juno-2026-mixing#dm2-32", "nova-2025-mixing#dm2-32"),     # Δm²31 is not Δm²32
        (dm, "reno-2024-mixing#dm2", "nova-2025-mixing#dm2-32"),         # nor is the reactors' Δm²ee
    ]
    for panel, a, b in refused:
        assert clash(panel, a, b), (a, b)
    allowed = [
        (w, "cdf-2000-w-mass#mw", "cdf-2022-w-mass#mw"),                # Run I and Run II
        (w, "lhc-tevatron-2023-w-mass#mw-without-cdf", "cdf-2022-w-mass#mw"),
        (h, "atlas-2022-four-lepton-higgs-mass#mh", "atlas-2023-diphoton-higgs-mass#mh"),  # two channels
        (h, "atlas-2023-higgs-mass#mh", "cms-2020-higgs-mass#mh"),
    ]
    for panel, a, b in allowed:
        assert not clash(panel, a, b), (a, b)
    assert made["bad"] == {"ids": ["cdf-2012-w-mass#mw"], "dropped": 2}


def test_a_paper_that_says_it_adds_older_data_keeps_saying_so_in_the_written_bundle(made):
    """`includes_data_of` alone, without "replaced by", ties two results: the build must not leave it out."""
    assert made["adds"] is True


def test_what_is_compared_with_is_called_independent_only_when_it_is(made):
    # The study without CDF shares nothing with CDF 2022 alone, but holds ATLAS 2017 and LEP.
    assert made["relations"] == ["independent", "shared", "shared"]
    assert made["roles"] == ["independent", "average"]


def test_no_two_results_of_a_panel_have_one_name(made):
    for panel, names in made["names"].items():
        assert len(set(names)) == len(names), (panel, sorted(n for n in names if names.count(n) > 1))
    assert "ATLAS and CMS, Run 1 combination (2015), two photons" in made["names"]["higgs-mass/main"]


def test_a_name_cut_for_the_figure_is_still_the_name_of_one_result(made):
    for key, names in made["short"].items():
        cut = [short for _, short in names]
        whole = {name for name, _ in names}
        assert len(set(cut)) == len(whole), (key, sorted(c for c in cut if cut.count(c) > 1))
        assert max(map(len, cut)) <= int(key.split()[1]), key


def test_every_panel_starts_from_a_set_without_overlap_and_the_address_keeps_it(made):
    assert set(made["made"]) == {f"{p}/{i}" for p, ids in made["panels"].items() for i in ids}
    for panel, row in made["made"].items():
        assert len(row["standing"]) >= 2, panel
        for point in row["standing"]:
            assert not set(row["clashes"][point]) & set(row["standing"]), (panel, point)
        assert row["back"]["dropped"] == 0 and sorted(row["back"]["ids"]) == sorted(row["standing"]), panel
        assert "#" not in row["param"]
    assert made["parsed"] == [{"plot": "w-mass", "panel": "main"}, {"plot": "muon-g-2", "panel": "value"},
                              {"plot": "neutrino-mixing", "panel": "theta13"}, 7.5, 0, 0]
    assert made["combinable"] == [False, True, False]


def test_the_download_and_the_plot_left_as_it_was(made):
    for panel, row in made["made"].items():
        assert row["unchanged"], panel
    row = made["made"]["muon-g-2/value"]
    lines = row["csv"].lstrip("\ufeff").split("\r\n")
    assert "section,name,value,error,unit,weight,pull,source_id,reference,locator,quote,note" in lines
    sections = [line.split(",")[0] for line in lines if line and not line.startswith(("#", "section", '"#'))]
    assert sections.count("input") == 3 and sections.count("output") == 6
    assert sections.count("published value") == 0
    ticked = [line for line in lines if line.startswith('"published value, ticked"')]
    assert len(ticked) == len(row["standing"]) and all("src:" in line and "arXiv:" in line for line in ticked)
    assert sections.count("method") == 7
    # A converted value says how, so that its row can be checked against its quote.
    assert "Converted: t / (1 + t)" in made["made"]["neutrino-mixing/theta12"]["csv"]
    assert any("Simple average made on this page" in line for line in lines)


def test_the_panels_match_the_plots_and_each_has_a_page(made, atlas):
    built = pages.build_pages({}, {}, {})["pages"]
    for plot, ids in made["panels"].items():
        record = atlas.plots[plot]
        assert record["status"] == "published"
        assert set(ids) <= {p["id"] for p in record["panels"]}
    want = {f"view/agree/{plot}" + ("" if panel == "main" else f"/{panel}")
            for plot, ids in made["panels"].items() for panel in ids}
    assert {path for path in built if path.startswith("view/agree/")} == want


def _findings(record, atlas) -> list[str]:
    reader = models._agree(record, atlas.measurements)
    return [message for _rule, _tokens, message, level in reader.problems if level == "error"]


def test_the_data_file_is_quoted_and_names_only_drawn_measurements(atlas):
    record = atlas.models["agree"]
    assert _findings(record, atlas) == []
    for spoil, words in [
        (lambda r: r["rules"][0].pop("quote"), "quote"),
        (lambda r: r["rules"].pop(), "rules"),
        (lambda r: r["cases"]["w-mass/main"][0]["points"].append("nobody-2000#mw"), "nobody-2000#mw"),
        (lambda r: r["cases"]["w-mass/main"][0].pop("locator"), "locator"),
        (lambda r: next(iter(r["contains"].values())).pop("experiments"), "experiments"),
    ]:
        bad = copy.deepcopy(record)
        spoil(bad)
        assert any(words in message for message in _findings(bad, atlas)), words
    assert models.build_bundles(atlas)["models/agree.json"]["rules"] == record["rules"]
