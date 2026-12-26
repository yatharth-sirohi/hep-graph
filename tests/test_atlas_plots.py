"""The physics plots (A33): the rules of hepgraph/atlas/plots.py and the bundles it builds.

The shipped plot and measurement files must validate; each rule is shown to fire on a
broken copy of a real file; each point kind has one valid example; and every authored point
must reach its bundle with its quote and source.
"""
from __future__ import annotations

import copy
import datetime as dt
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

import pytest

from hepgraph.atlas import build, load, plots, schema, validate

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
DAY = dt.date(2026, 12, 22)

DAYA, KAMLAND, PROSPECT = "daya-bay-2016-mixing", "kamland-zen-2024-double-beta", "prospect-2018-sterile"


@pytest.fixture(scope="module")
def atlas():
    loaded = load.load_atlas(DATA)
    assert not loaded.problems
    return loaded


def worked_files(measurements):
    """The three worked files alone, as they were before a later result replaced any of them, so that
    research entered since does not change what a broken copy is told."""
    files = {slug: copy.deepcopy(measurements[slug]) for slug in (DAYA, KAMLAND, PROSPECT)}
    for record in files.values():
        record["superseded_by"] = None
    return files


@pytest.fixture
def records(atlas):
    """Copies of the plots and the worked measurement files to break; the atlas is restored after."""
    kept = atlas.plots, atlas.measurements
    atlas.plots, atlas.measurements = copy.deepcopy(kept[0]), worked_files(kept[1])
    for plot in atlas.plots.values():               # three files cannot fill a published panel
        plot["status"] = "draft"
    yield atlas
    atlas.plots, atlas.measurements = kept


def context(atlas):
    return validate._Context(atlas=atlas, build_date=DAY, raw=validate._RawIndex(), selection="2026-12")


def findings(atlas):
    return list(plots.check(context(atlas)))


def rules(atlas):
    return {finding.rule for finding in findings(atlas)}


def panel(atlas, plot, panel_id):
    return next(p for p in atlas.plots[plot]["panels"] if p["id"] == panel_id)


def point(atlas, slug):
    return atlas.measurements[slug]["points"][0]


def copy_of(atlas, slug, new, **changes):
    record = copy.deepcopy(atlas.measurements[slug])
    record.update(slug=new, **changes)
    atlas.measurements[new] = record
    return record


# ---------------------------------------------------------------------------
# The shipped data
# ---------------------------------------------------------------------------

def test_shipped_plots_validate(atlas):
    assert findings(atlas) == []
    assert sorted(atlas.plots) == sorted([
        "neutrino-mixing", "double-beta-decay", "proton-decay", "axion-coupling", "neutrino-mass",
        "muon-g-2", "higgs-mass", "w-mass", "rare-kaon-decays", "sterile-neutrinos", "wimp-si",
        "neutron-lifetime", "top-mass", "bs-to-mumu", "muon-to-e-gamma",
        "cp-angle-beta",
        "strong-coupling",
        "missing-solar-neutrinos",
        "proton-radius",
        "lepton-universality",
        "weak-mixing-angle",
        "electric-dipole-moment",
        "charm-cp-violation"])
    assert {DAYA, KAMLAND, PROSPECT} <= set(atlas.measurements)


def test_the_headline_and_supersession_rules_in_the_shipped_data(atlas):
    """Items 28, 37, 39, 41 and 44 of the publishing package, on the files they changed."""
    def first(slug):
        return atlas.measurements[slug]["points"][0]

    def later(slug, index=0):
        record = atlas.measurements[slug]
        return plots.successor(record, record["points"][index], atlas.measurements)

    assert [first(s)["value"] for s in ("legend-200-2025-double-beta", "cuore-2017-double-beta",
                                        "cuore-0-2015-double-beta")] == [0.5e26, 1.3e25, 2.7e24]
    assert later("minos-2014-mixing") == "minos-plus-2020-mixing"
    assert later("minos-2016-sterile") == "minos-plus-2017-sterile"
    assert later("cuoricino-2010-double-beta") == later("cuore-0-2015-double-beta") == "cuore-2017-double-beta"
    assert later("e787-2001-kaon") == "e949-2008-kaon"
    assert [later("nemo-3-2005-double-beta", i) for i in (0, 1)] == ["nemo-3-2013-double-beta",
                                                                    "nemo-3-2018-double-beta"]
    assert later("cdf-2000-w-mass") is None and later("d0-2002-w-mass") is None
    for slug in ("karmen-2002-sterile", "nomad-2003-sterile", "opera-2018-sterile"):
        assert [p for p in atlas.measurements[slug]["points"] if p.get("x") == 1 and p["y"] in (0.055, 0.4, 4e-3)]


def test_the_two_most_precise_weak_angles_disagree(atlas):
    """The weak mixing angle plot's lede: the b-quark asymmetry at LEP and SLD's left-right
    asymmetry are the two most precise results of single methods, about three standard
    deviations apart, on either side of the prediction its caption names."""
    rows = [p for r in atlas.measurements.values() if r["plot"] == "weak-mixing-angle"
            and r["role"] == "data" for p in r["points"] if p["series"] != "combination"]
    def size(p):   # the parts a paper prints are added in quadrature
        return sum(u["plus"] ** 2 for u in p["uncertainties"]) ** 0.5

    best = sorted(rows, key=size)[:2]
    low, high = sorted(best, key=lambda p: p["value"])
    assert (low["series"], high["series"], high.get("tag")) == ("sld", "lep", "b quarks")
    errors = [size(p) for p in best]
    assert (high["value"] - low["value"]) / (errors[0] ** 2 + errors[1] ** 2) ** 0.5 > 3
    predicted = atlas.measurements["gfitter-2018-weak-angle"]["points"][0]["value"]
    assert low["value"] < predicted < high["value"]


# The lower end of each target of the specification (plots.md section 3), in drawn points.
# Sterile electron is below its 14: the STEREO, DANSS and other curves exist only as figures
# or on a data site that refuses automated reading, and nothing is read off a picture.
MINIMUM = {
    "neutrino-mixing": {"dm2-32": 14, "theta23": 14, "theta13": 15, "dm2-21": 8, "theta12": 8},
    "double-beta-decay": {"main": 28},
    "proton-decay": {"e-pi0": 15, "nu-kaon": 15, "mu-pi0": 11, "invisible": 9},
    "axion-coupling": {"main": 20},
    "neutrino-mass": {"direct": 32, "cosmology": 26},
    "muon-g-2": {"value": 12, "precision": 12},
    "higgs-mass": {"main": 14},
    "w-mass": {"main": 20, "first": 8},
    "top-mass": {"main": 35, "early": 9},
    "muon-to-e-gamma": {"main": 15, "others": 14},
    "lepton-universality": {"rk": 10, "rkstar": 6},
    "weak-mixing-angle": {"main": 18},
    "rare-kaon-decays": {"charged": 10, "neutral": 13},
    "charm-cp-violation": {"difference": 8, "kk": 11, "pipi": 10},
    "sterile-neutrinos": {"electron": 12, "appearance": 19, "muon": 11},
    "neutron-lifetime": {"main": 18},
    "bs-to-mumu": {"main": 29},
    "cp-angle-beta": {"main": 20, "first": 8},
    "strong-coupling": {"main": 45},
    "missing-solar-neutrinos": {"boron": 24, "counting": 10},
    "proton-radius": {"main": 23},
    "electric-dipole-moment": {"neutron": 7, "electron": 6},
}


def test_the_proton_radius_plot_shows_both_sides_of_the_puzzle(atlas):
    """PL8: the small muonic radius, the larger older ones, and the newer ones that disagree
    with each other are all drawn, each recommended value replaced by the next."""
    rows = {s: r for s, r in atlas.measurements.items() if r["plot"] == "proton-radius"}

    def radii(series, until=9999):
        return [p["value"] for r in rows.values() for p in r["points"]
                if p["series"] == series and int(r["date"][:4]) <= until]

    assert max(radii("muonic")) < 0.843 < 0.87 < min(radii("scattering", until=2011))
    assert min(radii("hydrogen")) < 0.84 and max(radii("hydrogen")) > 0.875    # not all agree
    chain = sorted(s for s in rows if s.startswith("codata-"))
    assert [plots.successor(rows[s], rows[s]["points"][0], atlas.measurements) for s in chain] \
        == chain[1:] + [None]
    assert plots.successor(rows["psi-2010-proton-radius"], rows["psi-2010-proton-radius"]["points"][0],
                           atlas.measurements) == "psi-2013-proton-radius"


def test_the_listed_plots_are_published(atlas):
    for slug, panels in MINIMUM.items():
        plot = atlas.plots[slug]
        assert plot["status"] == "published", slug
        assert [p["id"] for p in plot["panels"]] == list(panels), slug
        for panel_id, least in panels.items():
            drawn = [p for r in atlas.measurements.values() if r["plot"] == slug for p in r["points"]
                     if p["panel"] == panel_id and p.get("draw", True) is not False]
            assert len(drawn) >= least, (slug, panel_id, len(drawn))


def test_the_value_axis_names_its_unit(atlas):
    """A number on an axis without its unit cannot be read."""
    for slug, plot in atlas.plots.items():
        for panel in plot["panels"]:
            if panel["y"]["unit"]:
                assert panel["y"]["label"].endswith(")"), (slug, panel["id"], panel["y"]["label"])


def test_the_electron_muon_ratios_keep_what_was_replaced_and_one_range(atlas):
    """R(K): each LHCb analysis names the next; the isospin partners replace nothing; other ranges are listed."""
    def later(slug):
        record = atlas.measurements[slug]
        return plots.successor(record, record["points"][0], atlas.measurements)

    chain = ["lhcb-2014", "lhcb-2019", "lhcb-2021", "lhcb-2022"]
    names = [f"{step}-lepton-universality" for step in chain]
    assert [later(s) for s in names] == names[1:] + [None]
    assert later("lhcb-2017-lepton-universality") == names[-1]
    assert later("belle-2009-lepton-universality") == "belle-2019-k-universality"
    assert later("lhcb-2021-isospin-universality") is None
    ratios = [(r["slug"], p) for r in atlas.measurements.values() if r["plot"] == "lepton-universality"
              for p in r["points"]]
    assert {p["key"] for _, p in ratios if p.get("draw") is False} == {
        "rk-low", "rkstar-low", "rk-high", "rkstar-all"}     # over all energies theory expects 0.75 for R(K*), not one
    assert all(p["why_not"] for _, p in ratios if p.get("draw") is False)
    assert all(p["definition"] for _, p in ratios)          # each mark says which pair energies it used


def test_the_words_of_a_panel_are_true_of_that_panel(atlas):
    """"Listed below the plot" only where something is, no neutron called a proton, no shape that is not there."""
    for slug in MINIMUM:
        rows = [p for r in atlas.measurements.values() if r["plot"] == slug for p in r["points"]]
        for panel in atlas.plots[slug]["panels"]:
            unseen = [p for p in rows if p["panel"] == panel["id"] and p.get("draw") is False]
            if any("listed below the plot" in line for line in panel["left_out"]):
                assert unseen, (slug, panel["id"])
    invisible = next(p for p in atlas.plots["proton-decay"]["panels"] if p["id"] == "invisible")
    assert "neutron" in invisible["lede"] and "proton" not in invisible["lede"] + invisible["read"]
    muon = next(p for p in atlas.plots["sterile-neutrinos"]["panels"] if p["id"] == "muon")
    assert "diamond" not in muon["read"].lower() and "star" not in muon["read"].lower()


def test_the_worked_files_cover_a_value_a_limit_and_a_curve(atlas):
    assert [point(atlas, slug)["kind"] for slug in (DAYA, KAMLAND, PROSPECT)] == ["value", "limit", "curve"]
    curve = point(atlas, PROSPECT)
    assert curve["table"]["rows"] == len(curve["segments"][0]) == 174
    assert curve["segments"][0][0] == [1.001656, 0.187532]          # [mixing, mass splitting]


# ---------------------------------------------------------------------------
# Every rule fires
# ---------------------------------------------------------------------------

def _too_few(a):
    a.plots["neutrino-mixing"]["status"] = "published"


def _bands(a):
    for number in (1, 2):
        record = copy_of(a, DAYA, f"fit-{number}", role="average", experiment_id=None,
                         experiment_name="A combined fit",
                         paper={"arxiv": f"9999.0000{number}", "title": "A fit"})
        record["points"][0]["series"] = "average"


def _duplicate(a):
    copy_of(a, DAYA, "daya-bay-again", experiment_id=None, experiment_name="Daya Bay again")


def _same_experiment(a):
    copy_of(a, DAYA, "daya-bay-other-paper", paper={"arxiv": "9999.00001", "title": "Another"})


BROKEN = {
    "plot-definition": lambda a: panel(a, "neutrino-mixing", "theta13")["series"][1].update(style=0),
    "plot-topic": lambda a: a.plots["w-mass"]["topics"][0].update(topic_id="topic:no-such"),
    "plot-words": lambda a: panel(a, "w-mass", "main").update(lede="There are 3 numbers."),
    "plot-too-few": _too_few,
    "plot-bands": _bands,
    "measurement-reference": lambda a: a.measurements[DAYA].update(experiment_id="experiment:no-such"),
    "measurement-paper": lambda a: a.measurements[DAYA]["paper"].update(arxiv=None, doi=None),
    "measurement-date": lambda a: a.measurements[DAYA].update(date="2030-01-01"),
    "measurement-kind": lambda a: point(a, DAYA).update(kind="curve"),
    "measurement-number": lambda a: point(a, DAYA)["uncertainties"][0].update(minus=0),
    "measurement-domain": lambda a: panel(a, "neutrino-mixing", "theta13")["y"].update(domain=[0, 0.05]),
    "measurement-unit": lambda a: point(a, DAYA).update(unit="yr"),
    "measurement-quote": lambda a: point(a, DAYA).update(as_written="0.0999", value=0.0999),
    "measurement-written": lambda a: point(a, DAYA).update(value=0.0842),
    "measurement-conversion": lambda a: point(a, DAYA).update(
        conversion={"rule": "scale", "inputs": {"factor": 10}}),
    "measurement-table": lambda a: point(a, PROSPECT)["table"].update(rows=999),
    "measurement-superseded": lambda a: a.measurements[DAYA].update(superseded_by="no-such-file"),
    "measurement-example": lambda a: point(a, DAYA).update(note="EXAMPLE only."),
    "measurement-duplicate": _duplicate,
    "measurement-same-experiment": _same_experiment,
    "measurement-maximal": lambda a: _maximal(a, note="Assumed."),
    "confidence-note-required": lambda a: point(a, DAYA).update(confidence="derived"),
}


@pytest.mark.parametrize("rule", sorted(BROKEN))
def test_every_rule_fires(records, rule):
    BROKEN[rule](records)
    found = findings(records)
    assert {finding.rule for finding in found} == {rule}, [str(f) for f in found]
    level = "warning" if rule == "measurement-same-experiment" else "error"
    assert {finding.level for finding in found} == {level}


def test_every_rule_of_the_module_has_a_case():
    source = (ROOT / "hepgraph" / "atlas" / "plots.py").read_text(encoding="utf-8")
    named = set(re.findall(r"'((?:plot|measurement)-[a-z-]+)'", source))
    assert named == {rule for rule in BROKEN if rule.startswith(("plot-", "measurement-"))}


@pytest.mark.parametrize("break_it, rule", [
    (lambda a: a.measurements[KAMLAND].update(result_id="result:prospect-first-oscillation-search-2018"),
     "measurement-reference"),
    (lambda a: a.measurements[KAMLAND]["paper"].update(arxiv="1111.11111"), "measurement-reference"),
    (lambda a: a.measurements[DAYA].update(experiment_name="Daya Bay"), "measurement-reference"),
    (lambda a: a.measurements[DAYA].update(sources=["src:nowhere"]), "measurement-reference"),
    (lambda a: a.measurements[DAYA].update(plot="wimp-si"), "measurement-reference"),
    (lambda a: point(a, DAYA).update(series="nobody"), "measurement-reference"),
    (lambda a: a.measurements[DAYA].update(experiment_page_ids=["experiment:daya-bay"]), "measurement-reference"),
    (lambda a: a.measurements[DAYA].update(experiment_id=None, experiment_name="Daya Bay halls",
                                           experiment_page_ids=["experiment:no-such"]), "measurement-reference"),
    (lambda a: a.measurements[DAYA].update(experiment_id=None, experiment_name="Daya Bay halls",
                                           experiment_page_ids=[]), "measurement-reference"),
    (lambda a: point(a, DAYA)["uncertainties"][1].update(plus=0.0091), "measurement-written"),
    (lambda a: point(a, KAMLAND).update(value=3.8e25), "measurement-written"),
    (lambda a: point(a, KAMLAND).update(uncertainties=[{"type": "stat"}]), "measurement-kind"),
    (lambda a: point(a, KAMLAND).pop("level"), "measurement-kind"),
    (lambda a: point(a, KAMLAND)["level"].update(value=90), "measurement-number"),
    (lambda a: point(a, PROSPECT).update(allowed=True), "measurement-kind"),
    (lambda a: point(a, PROSPECT)["segments"][0][3].__setitem__(1, -1.0), "measurement-number"),
    (lambda a: point(a, PROSPECT)["table"].update(sha256="abc"), "measurement-table"),
    (lambda a: point(a, PROSPECT).update(thinned=True), "measurement-table"),
    (lambda a: a.measurements[DAYA].pop("date_quote"), "measurement-date"),
])
def test_more_ways_to_break_a_file(records, break_it, rule):
    break_it(records)
    assert rules(records) == {rule}, [str(f) for f in findings(records)]


# ---------------------------------------------------------------------------
# Kinds the three worked files do not have
# ---------------------------------------------------------------------------

def add(atlas, slug, plot, points, **changes):
    record = copy_of(atlas, DAYA, slug, plot=plot, experiment_id=None, experiment_name="A test group",
                     paper={"arxiv": f"test/{slug}", "title": "A test paper"}, **changes)
    record["points"] = [{"key": f"k{index}", "unit": panel(atlas, plot, p["panel"])["y"]["unit"],
                         "locator": "abstract", "confidence": "verified", "verified_at": "2026-12-22", **p}
                        for index, p in enumerate(points)]
    return record


CL = {"value": 0.9, "display": "90% CL", "method": None}


def test_an_interval_a_conversion_and_a_row_not_drawn_are_accepted(records):
    add(records, "test-history", "neutrino-mixing", [
        {"panel": "theta13", "series": "other", "kind": "interval", "lo": 0.03, "hi": 0.28, "level": CL,
         "as_written": ["0.03", "0.28"], "quote": "0.03 < sin^2 < 0.28 at 90% CL"},
        {"panel": "theta12", "series": "sno", "kind": "value", "value": 0.47 / 1.47, "as_written": "0.47",
         "conversion": {"rule": "sin2-from-tan2"}, "confidence": "derived", "note": "The paper gives tan².",
         "uncertainties": [{"type": "total", "minus": 0.47 / 1.47 - 0.42 / 1.42,
                            "plus": 0.52 / 1.52 - 0.47 / 1.47, "as_written": "0.05"}],
         "quote": "tan^2 = 0.47 ± 0.05"},
        {"panel": "dm2-32", "series": "other", "kind": "value", "draw": False, "why_not": "Only a figure.",
         "quote": "the allowed region is shown in the figure"},
    ])
    assert findings(records) == []
    converted = records.measurements["test-history"]["points"][1]
    converted["uncertainties"][0].update(minus=0.05)             # the printed number, not converted
    assert rules(records) == {"measurement-conversion"}
    converted["uncertainties"][0].update(minus=0.47 / 1.47 - 0.42 / 1.42)
    converted["note"] = ""
    assert "measurement-conversion" in rules(records)


def test_the_plane_kinds_are_accepted(records):
    add(records, "test-bounds", "axion-coupling", [
        {"panel": "main", "series": "solar", "kind": "bound", "x": [None, 0.02], "y": 6.6e-11,
         "as_written_x": [None, "0.02"], "as_written_y": "0.66 \\times 10^{-10}", "excluded": "above",
         "level": CL, "quote": "0.66 \\times 10^{-10} GeV^-1 for masses below 0.02 eV"},
    ])
    add(records, "test-line", "axion-coupling", [
        {"panel": "main", "series": "prediction", "kind": "line", "power_law": {"coefficient": 3.9e-10, "exponent": 1},
         "x_range": [1e-6, 1], "quote": "the KSVZ line"},
    ], role="prediction")
    add(records, "test-star", "sterile-neutrinos", [
        {"panel": "electron", "series": "hints", "kind": "best_fit",
         "x": {"value": 0.36, "minus": 0.12, "plus": 0.1, "as_written": "0.36"},
         "y": {"value": 7.3, "as_written": "7.3"}, "quote": "7.3 eV^2 and 0.36 (+0.10, -0.12)"},
    ])
    assert findings(records) == []
    bound = records.measurements["test-bounds"]["points"][0]
    bound["x"] = [None, 0.2]
    assert rules(records) == {"measurement-written"}
    bound["x"] = [None, 0.02]
    star = records.measurements["test-star"]["points"][0]
    star["x"]["minus"] = 0.13
    assert rules(records) == {"measurement-written"}
    star["x"]["minus"] = 0.12
    records.measurements["test-line"]["role"] = "data"
    assert rules(records) == {"measurement-kind"}


# ---------------------------------------------------------------------------
# Numbers, conversions, bars
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("as_written, number", [
    (r"116\,592\,057(25)", 116592057), (r"3.8 \times 10^{26}", 3.8e26), ("11 659 208.0", 11659208.0),
    ("3.8 × 10⁻⁴⁷", 3.8e-47), ("3.8 × 10−47", 3.8e-47), ("10^{-10}", 1e-10), ("2.45", 2.45),
    ("$< 1.1$", 1.1), ("125,35", None), ("80,433", 80433), ("13.8", 13.8),
    ("0.05 - 0.11", None), ("about five", None),
])
def test_digit_check(as_written, number):
    assert plots.parse_number(as_written) == number


@pytest.mark.parametrize("wrong", [
    3.9e26,            # one changed digit
    3.0e26,            # a lost digit
    3.85e26,           # an extra digit
    3.8e25,            # a wrong power of ten
])
def test_digit_check_refuses(records, wrong):
    point(records, KAMLAND)["value"] = wrong
    assert rules(records) == {"measurement-written"}


def test_a_shorter_number_is_not_found_inside_a_longer_one(records):
    # A substring test would accept 3.8 for "13.8".
    changed = point(records, KAMLAND)
    changed.update(value=3.8, as_written="13.8", quote="a half-life above 13.8 yr")
    assert rules(records) == {"measurement-written"}


@pytest.mark.parametrize("slug, changes", [
    (DAYA, {"value": 0.084, "as_written": "0.084"}),        # a lost digit, with `as_written` cut to match
    (DAYA, {"value": 841.0, "as_written": "841"}),          # the tail of a number
    (KAMLAND, {"value": 3.8, "as_written": "3.8"}),         # the power of ten left out
    (KAMLAND, {"value": 1e26, "as_written": "10^{26}"}),    # the coefficient left out
])
def test_as_written_is_a_whole_number_of_the_quote(records, slug, changes):
    point(records, slug).update(changes)
    assert rules(records) == {"measurement-quote"}


@pytest.mark.parametrize("quote, as_written, unit, whole", [
    ("above 13.8 yr", "3.8", "yr", False),
    ("is 116,592 units", "592", "", False),
    ("3.8 × 1026 yr", "3.8", "yr", False),
    ("3.8 × 10⁻⁴⁷ cm²", "3.8 × 10⁻⁴", "cm^2", False),
    ("$(3.8) \\times 10^{26}$", "3.8", "yr", False),
    ("(2.45±0.06)×10−3 eV2", "2.45", "10^-3 eV^2", True),       # the unit holds the power
    ("(2.45±0.06)×10−3 eV2", "0.06", "10^-3 eV^2", True),
    ("3.8 × 10−47 cm2 at 40 GeV", "3.8 × 10−47", "cm^2", True),
    ("below 1.1 eV. Then", "1.1", "eV", True),
    ("13.8 and later 3.8 yr", "3.8", "yr", True),
])
def test_quoted_whole(quote, as_written, unit, whole):
    assert plots.quoted_whole(quote, as_written, unit) is whole


@pytest.mark.parametrize("as_written, both", [
    ("0.0027", (0.0027, 0.0027)), ("^{+0.041}_{-0.017}", (0.017, 0.041)), ("+0.038 -0.030", (0.030, 0.038)),
    ("0.1 0.2", None),
])
def test_uncertainty_as_written(as_written, both):
    assert plots.parse_uncertainty(as_written) == both


def test_a_stacked_pair_of_uncertainties_is_read_by_its_type():
    """`^{+a+b}_{-c-d}` as a paper prints statistical over systematic: first stat, then syst."""
    text = r"^{\,+\,0.46\,+\,0.15}_{\,-\,0.43\,-\,0.11}"
    assert plots.parse_uncertainty(text, kind="stat") == (0.43, 0.46)
    assert plots.parse_uncertainty(text, kind="syst") == (0.11, 0.15)
    assert plots.parse_uncertainty(text) is None and plots.parse_uncertainty(text, kind="total") is None


@pytest.mark.parametrize("text, centre, side", [
    ("(61)", "7.73(61)", 0.61), ("(29)", "2.59(29) × 10−11", 0.29e-11), ("(62)", "116\\,592\\,033(62)", 62),
    ("(61)", "a few", None), ("(61)", None, None),
])
def test_uncertainty_in_brackets_counts_in_the_last_digits(text, centre, side):
    found = plots.parse_uncertainty(text, centre)
    assert found == (None if side is None else pytest.approx((side, side), rel=1e-12))


def test_conversions():
    def convert(rule, value, measurements=None, **inputs):
        return plots.converter({"rule": rule, "inputs": inputs}, measurements)(value)

    assert convert("scale", 80.4335, factor=1000) == pytest.approx(80433.5)
    assert convert("sin2-from-tan2", 0.5) == pytest.approx(1 / 3)
    assert convert("sin2-from-sin2-2theta-low", 0.75) == pytest.approx(0.25)
    assert convert("sin2-from-degrees", 30) == pytest.approx(0.25)
    constant = lambda value, text: {"value": value, "as_written": text, "quote": f"is {text} exactly"}
    assert convert("mass-from-frequency", 1.0, frequency_unit="GHz",
                   h=constant(6.62607015e-34, "6.62607015 × 10⁻³⁴"),
                   e=constant(1.602176634e-19, "1.602176634 × 10⁻¹⁹")) == pytest.approx(4.135667696e-6)
    lines = {"ksvz": {"points": [{"key": "line", "kind": "line",
                                  "power_law": {"coefficient": 4e-10, "exponent": 1}}]}}
    assert convert("ksvz-multiple", 2, lines, line="ksvz#line", mass=1e-5) == pytest.approx(8e-15)
    for bad in ({"rule": "scale", "inputs": {"factor": 1.01}},       # would hide a wrong digit
                {"rule": "mass-from-frequency", "inputs": {"frequency_unit": "GHz"}},
                {"rule": "made-up"}):
        with pytest.raises(plots.ConversionError):
            plots.converter(bad)(1)


def test_a_named_model_is_drawn_on_its_own_line():
    lines = {"qcd": {"points": [{"key": "dfsz", "kind": "line",
                                 "power_law": {"coefficient": 1.5e-10, "exponent": 1}}]}}
    rule = {"rule": "model-line", "inputs": {"line": "qcd#dfsz", "mass": 3e-6}}
    assert plots.converter(rule, lines)(None) == pytest.approx(4.5e-16)


def test_model_line_needs_the_name_and_the_line(records):
    add(records, "test-line", "axion-coupling", [
        {"key": "dfsz", "panel": "main", "series": "prediction", "kind": "line", "x_range": [1e-6, 1],
         "power_law": {"coefficient": 1.5e-10, "exponent": 1}, "quote": "the DFSZ line"},
    ], role="prediction")
    records.measurements["test-line"]["points"][0]["key"] = "dfsz"
    add(records, "test-model", "axion-coupling", [
        {"panel": "main", "series": "haloscope", "kind": "bound", "x": [2e-6, 3e-6], "y": 4.5e-16,
         "as_written_x": ["2", "3"], "as_written_y": "DFSZ", "excluded": "above", "level": CL,
         "conversion": {"x": {"rule": "scale", "inputs": {"factor": 1e-6}},
                        "y": {"rule": "model-line", "inputs": {"line": "test-line#dfsz", "mass": 3e-6}}},
         "confidence": "derived", "note": "On the DFSZ line.", "quote": "DFSZ axions of 2 to 3 are excluded"},
    ])
    assert findings(records) == []
    bound = records.measurements["test-model"]["points"][0]
    bound["y"] = 4.4e-16                                          # off the line
    assert rules(records) == {"measurement-conversion"}
    bound.update(y=4.5e-16, as_written_y="axions")                # not the model the line is for
    assert rules(records) == {"measurement-conversion"}


def test_searches_of_different_masses_do_not_replace_each_other(records):
    def bound(slug, low, high):
        record = add(records, slug, "axion-coupling", [
            {"panel": "main", "series": "haloscope", "kind": "bound", "x": [low, high], "y": 1e-14,
             "as_written_x": [str(low), str(high)], "as_written_y": "1e-14", "excluded": "above",
             "level": CL, "quote": f"1e-14 from {low} to {high}"}])
        record.update(experiment_id="experiment:admx", experiment_name=None)
        return record["points"][0]

    bound("test-first", 2.0, 3.0)
    second = bound("test-second", 2.99, 4.0)                      # a hundredth shared
    assert findings(records) == []
    second.update(x=[2.5, 4.0], as_written_x=["2.5", "4.0"], quote="1e-14 from 2.5 to 4.0")
    assert rules(records) == {"measurement-same-experiment"}


def test_two_limits_at_one_mass_are_the_same_search_only_when_the_masses_meet(records):
    def point(slug, mass):
        record = add(records, slug, "axion-coupling", [
            {"panel": "main", "series": "haloscope", "kind": "bound", "x": mass, "y": 1e-14,
             "as_written_x": str(mass), "as_written_y": "1e-14", "excluded": "above",
             "level": CL, "quote": f"1e-14 at {mass}"}])
        record.update(experiment_id="experiment:admx", experiment_name=None)
        return record["points"][0]

    point("test-first", 2.0)
    second = point("test-second", 3.0)
    assert findings(records) == []
    second.update(x=2.0, as_written_x="2.0", quote="1e-14 at 2.0")
    assert rules(records) == {"measurement-same-experiment"}


def _higgs(records, slug, date, channel=None, **changes):
    point = {"panel": "main", "series": "atlas", "kind": "value", "value": 125.0, "as_written": "125.0",
             "uncertainties": [], "quote": "a mass of 125.0 GeV"}
    if channel:
        point["channel"] = channel
    record = add(records, slug, "higgs-mass", [point])
    record.update(experiment_id="experiment:alice", experiment_name=None, date=date, **changes)  # no real Higgs file
    return record


def test_one_decay_channel_does_not_replace_another(records):
    _higgs(records, "test-combined", "2023-08-09")
    single = _higgs(records, "test-photons", "2023-08-14", channel="diphoton")
    other = _higgs(records, "test-leptons", "2024-09-20", channel="four-lepton")
    assert findings(records) == []
    other["points"][0]["channel"] = "diphoton"                       # two current results of one channel
    assert rules(records) == {"measurement-same-experiment"}
    del other["points"][0]["channel"], single["points"][0]["channel"]  # two current combinations
    assert rules(records) == {"measurement-same-experiment"}


def test_a_channel_result_may_be_replaced_by_an_earlier_combination(records):
    combined = _higgs(records, "test-combined", "2023-08-09")
    single = _higgs(records, "test-photons", "2023-08-14", channel="diphoton", superseded_by="test-combined")
    assert findings(records) == []
    del single["points"][0]["channel"]                               # not a single channel: by date again
    assert rules(records) == {"measurement-superseded"}
    single["points"][0]["channel"] = "diphoton"
    combined["points"][0]["channel"] = "four-lepton"                 # the target is not a combination
    assert rules(records) == {"measurement-superseded"}


def _rows(records, slug, date, series=("atlas",), **changes):
    """A Higgs file of its own experiment (none of the real ones) with one value in each series."""
    record = add(records, slug, "higgs-mass", [
        {"panel": "main", "series": name, "kind": "value", "value": 125.0, "as_written": "125.0",
         "uncertainties": [], "quote": "a mass of 125.0 GeV"} for name in series])
    record.update(experiment_id="experiment:alice", experiment_name=None, date=date, **changes)
    return record


def _replaced(records, slug):
    return [plots.successor(records.measurements[slug], p, records.measurements)
            for p in records.measurements[slug]["points"]]


def test_another_experiment_replaces_a_result_only_where_it_says_it_holds_the_data(records):
    _rows(records, "test-old", "2014-01-01", superseded_by="test-new")
    new = _rows(records, "test-new", "2017-01-01")
    new.update(experiment_id=None, experiment_name="The upgrade")
    assert rules(records) == {"measurement-superseded"}
    new["points"][0].update(includes_data_of=["test-old"], includes_quote="using all data of both",
                            includes_locator="abstract")
    assert findings(records) == [] and _replaced(records, "test-old") == ["test-new"]
    del new["points"][0]["includes_quote"]                        # the paper's words are required
    assert rules(records) == {"measurement-quote", "measurement-superseded"}
    new["points"][0].update(includes_quote="words", includes_data_of=["no-such-file", "test-old"])
    assert rules(records) == {"measurement-superseded"}


def test_a_later_file_replaces_only_the_series_it_reports(records):
    old = _rows(records, "test-old", "2014-01-01", series=("atlas", "cms"), superseded_by="test-mo")
    _rows(records, "test-mo", "2015-01-01", series=("atlas",))
    _rows(records, "test-se", "2018-01-01", series=("cms",))
    assert _replaced(records, "test-old") == ["test-mo", None]     # the cms row is still current
    assert rules(records) == {"measurement-same-experiment"}       # beside the other file's
    old["points"][1]["superseded_by"] = "test-se"                  # a point may name its own successor
    assert _replaced(records, "test-old") == ["test-mo", "test-se"] and findings(records) == []
    old["points"][1]["superseded_by"] = "test-mo"                  # which draws nothing in its series
    assert "measurement-superseded" in rules(records)
    old["points"][1]["superseded_by"] = "test-mo#atlas"            # unless the series is named
    assert _replaced(records, "test-old") == ["test-mo", "test-mo"] and findings(records) == []
    old.update(superseded_by="test-se#atlas")                      # test-se draws nothing under atlas
    assert "measurement-superseded" in rules(records)
    old.update(superseded_by="test-mo")
    old["points"][1]["superseded_by"] = "test-se"
    bundle = plots.unpack(plots.build_bundles(context(records), drafts=True)["plots/higgs-mass.json"])
    drawn = {p["id"]: p["superseded_by"] for p in bundle["panels"][0]["points"] if p["from"] == "test-old"}
    assert drawn == {"test-old#k0": "test-mo", "test-old#k1": "test-se"}


def test_another_run_is_not_replaced_without_the_paper_saying_so(records):
    old = _rows(records, "test-old", "2002-01-01")
    new = _rows(records, "test-new", "2012-01-01")
    old["points"][0]["run"], new["points"][0]["run"] = "Run I", "Run II"
    assert findings(records) == []                                # both current, and no warning
    old["superseded_by"] = "test-new"
    assert rules(records) == {"measurement-superseded"}
    new["points"][0].update(includes_data_of=["test-old"], includes_quote="with the Run I data",
                            includes_locator="abstract")
    assert findings(records) == []


def _maximal(records, **changes):
    point = {"panel": "appearance", "series": "exclusions", "kind": "bound", "x": 1, "y": 0.4,
             "as_written_y": "0.4", "excluded": "above", "level": CL, "maximal_mixing": True,
             "quote": "Δm² < 0.4 eV² for maximal mixing",
             "note": "The paper says maximal mixing, which means sin²2θ = 1.", **changes}
    point["note"] = point["note"].replace("says maximal mixing", 'says "maximal mixing"')
    return add(records, "test-maximal", "sterile-neutrinos", [point])


def test_maximal_mixing_is_sin2_of_one_by_definition(records):
    _maximal(records, note='It says "maximal mixing", which means sin²2θ = 1.')
    found = records.measurements["test-maximal"]["points"][0]
    found["note"] = 'The paper says "maximal mixing", which means sin²2θ = 1.'
    assert findings(records) == []                                # no printed "1" is needed
    for wrong in ({"x": 0.5}, {"quote": "Δm² < 0.4 eV²"}, {"note": "Assumed."}):
        kept = dict(found)
        found.update(wrong)
        assert rules(records) == {"measurement-maximal"}, wrong
        found.clear()
        found.update(kept)
    del found["maximal_mixing"]
    assert findings(records) != []                                # an unprinted 1 is refused


def test_a_paper_not_drawn_may_sit_under_a_series_of_bands(records):
    record = add(records, "test-early", "w-mass", [
        {"panel": "main", "series": "average", "kind": "value", "quote": "a mass of about 80 GeV",
         "draw": False, "why_not": "Too uncertain for the axis."}])
    assert findings(records) == []
    record["points"][0].update(draw=True, value=80.0, as_written="80", uncertainties=[],
                               quote="a mass of 80 GeV")
    assert "measurement-kind" in rules(records)                      # a drawn mark still needs a shape


def test_bars():
    def bar(*parts, **extra):
        rows = [{"type": kind, "minus": minus, "plus": plus} for kind, minus, plus in parts]
        return plots.drawn_bar({"kind": "value", "value": 10, "uncertainties": rows, **extra})

    assert bar(("stat", 3, 3), ("syst", 4, 4), ("total", 1, 2)) == ([9, 12], "total")
    assert bar(("stat", 3, 6), ("syst", 4, 8)) == ([5, 20], "quadrature")       # each side apart
    assert bar() == (None, "none")
    assert plots.drawn_bar({"kind": "interval", "lo": 1, "hi": 4, "value": 2}) == ([1, 4], "interval")
    assert plots.drawn_bar({"kind": "limit", "value": 1}) == (None, "none")


def test_years():
    assert plots.decimal_year("2016-10-16") == 2016.791
    assert plots.decimal_year("2016") == 2016.5
    assert plots.decimal_year("2016-07") == pytest.approx(2016.541)
    assert plots.decimal_year(None) is None


# ---------------------------------------------------------------------------
# Bundles
# ---------------------------------------------------------------------------

@pytest.fixture(scope="module")
def drafts(atlas):
    return plots.build_bundles(context(atlas), drafts=True)


def plot_bundles(bundles):
    """Each plot put together again, with the fields the page fills in: a plot with several panels is written as one file for
    the definition and one for each panel."""
    found = {}
    for path, b in bundles.items():
        if path == "plots/index.json" or "panels" not in b:
            continue
        b = plots.unpack(b)
        panels, papers = [], dict(b["papers"])
        for one in b["panels"]:
            if "bundle" in one:
                part = plots.unpack(bundles[one["bundle"]])
                papers.update(part["papers"])
                one = part["panel"]
            panels.append(one)
        found[path] = {**b, "panels": panels, "papers": papers}
    return found


def test_a_name_without_a_record_leads_to_the_pages_it_names(atlas, drafts):
    """The point keeps its paper's name; the bundle names the pages and the pages name the plot."""
    index = drafts["plots/index.json"]
    paper = next(b for b in plot_bundles(drafts).values() if "e787-1997-kaon" in b["papers"])["papers"]["e787-1997-kaon"]
    assert paper.get("experiment_id") is None and paper["experiment_text"] == "E787"
    assert paper["experiment_pages"] == [{"id": "experiment:e949", "name": atlas.get("experiment:e949")["name"]}]
    # this experiment has no point of its own: only the pages named by the files can list the plot
    assert not any(m.get("experiment_id") == "experiment:cern-muon-g-2" for m in atlas.measurements.values())
    assert any(at.startswith("muon-g-2/") for at in index["experiments"]["experiment:cern-muon-g-2"])


def test_every_page_a_file_points_to_speaks_of_that_name(atlas):
    """A reader who follows the link from a name finds that name on the page. A combination led to
    several pages names its members itself; one page must say every name in `experiment_name`."""
    for slug, record in atlas.measurements.items():
        pages = record.get("experiment_page_ids") or []
        if len(pages) != 1:
            continue
        text = json.dumps(atlas.get(pages[0]), ensure_ascii=False).lower()
        for name in record["experiment_name"].removeprefix("Part of ").split(" and "):
            assert name.lower() in text, (slug, name, pages[0])


def test_only_published_plots_are_built(atlas, drafts):
    def files(slugs):
        found = {"plots/index.json"}
        for slug in slugs:
            panels = atlas.plots[slug]["panels"]
            found.add(f"plots/{slug}.json")
            if len(panels) > 1:
                found |= {f"plots/{slug}--{p['id']}.json" for p in panels}
        return found

    assert set(plots.build_bundles(context(atlas))) == files(
        [slug for slug, p in atlas.plots.items() if p["status"] == "published"])
    assert set(drafts) == files(atlas.plots)


def test_a_plot_with_several_panels_is_one_file_a_panel(atlas, drafts):
    """The definition file carries no point; each panel's file carries that panel's points and
    only their papers, so a page loads only what it draws."""
    main = drafts["plots/neutrino-mixing.json"]
    assert main["papers"] == {}
    assert [p["id"] for p in main["panels"]] == [p["id"] for p in atlas.plots["neutrino-mixing"]["panels"]]
    for row in main["panels"]:
        assert "points" not in row and "not_drawn" not in row and row["lede"]
        part = drafts[row["bundle"]]
        assert row["bundle"] == f"plots/neutrino-mixing--{row['id']}.json"
        one = part["panel"]
        assert one["id"] == row["id"]
        authored = {f"{slug}#{p['key']}": p["panel"] for slug, record in atlas.measurements.items()
                    for p in record["points"] if record["plot"] == "neutrino-mixing"}
        assert {authored[p["id"]] for p in one["points"] + one["not_drawn"]} <= {row["id"]}
        assert row["counts"] == {"points": len(one["points"]), "not_drawn": len(one["not_drawn"])}
        assert set(part["papers"]) == {p["id"].split("#")[0] for p in one["points"] + one["not_drawn"]}
    single = drafts["plots/double-beta-decay.json"]["panels"][0]
    assert single["points"] and "bundle" not in single


def test_every_drawn_point_has_quote_source_and_link(drafts):
    seen = 0
    for bundle in plot_bundles(drafts).values():
        for one in bundle["panels"]:
            for drawn in one["points"]:
                seen += 1
                assert drawn["quote"] and drawn["locator"], drawn["id"]
                sources = {s["id"]: s for s in bundle["papers"][drawn["from"]]["sources"]}
                assert drawn["sources"], drawn["id"]
                for source_id in drawn["sources"]:
                    assert sources[source_id]["url"].startswith("https://"), drawn["id"]
                    assert sources[source_id]["title"], drawn["id"]
    assert seen >= 12                                  # nine WIMP rows and the three worked points


def test_every_measurement_reaches_its_bundle(atlas, drafts):
    reached = [p["id"] for bundle in plot_bundles(drafts).values() for one in bundle["panels"]
               if bundle["plot"] != "wimp-si" for p in one["points"] + one["not_drawn"]]
    authored = [f"{slug}#{p['key']}" for slug, record in atlas.measurements.items() for p in record["points"]]
    assert sorted(reached) == sorted(authored)


def test_a_row_not_drawn_is_listed_apart(records):
    record = records.measurements[DAYA]
    record["points"].append({**record["points"][0], "key": "not", "draw": False, "why_not": "A test."})
    one = plot_bundles(plots.build_bundles(context(records), drafts=True))["plots/neutrino-mixing.json"]
    theta13 = next(p for p in one["panels"] if p["id"] == "theta13")
    assert [p["id"] for p in theta13["points"]] == [f"{DAYA}#theta13"]
    assert [p["id"] for p in theta13["not_drawn"]] == [f"{DAYA}#not"]
    assert theta13["points"][0]["bar_from"] == "quadrature"
    assert theta13["points"][0]["bar"] == pytest.approx([0.0841 - 0.0033015, 0.0841 + 0.0033015], abs=1e-6)


def test_wimp_bundle_equals_the_limits_files(atlas, drafts):
    limits = build.build_limits_bundles(context(atlas))["limits/wimp-si.json"]["curves"]
    bundle = plots.unpack(drafts["plots/wimp-si.json"])
    assert bundle["full_page"] == "limits/wimp-si"
    points = {p["from"]: p for p in bundle["panels"][0]["points"]}
    assert sorted(points) == sorted(row["slug"] for row in limits) and len(points) == 9
    for row in limits:
        drawn = points[row["slug"]]
        assert drawn["series"] == row["experiment_id"].split(":")[1]
        assert drawn["level"]["value"] == row["confidence_level"]["value"]
        if row["type"] == "limit_curve":
            assert drawn["kind"] == "curve" and drawn["excluded"] == "above"
            assert drawn["segments"] == [row["points"]]
            assert drawn["table"]["sha256"] == row["hepdata"]["table_sha256"]
            assert drawn["quote"] == row["units_check"]["quote"]
        else:
            assert drawn["kind"] == "bound"
            assert (drawn["x"], drawn["y"]) == (row["point"]["x"], row["point"]["y"])
            assert (drawn["as_written_x"], drawn["as_written_y"]) == (row["mass_as_written"], row["value_as_written"])
            assert drawn["quote"] == row["quote"] and drawn["sources"] == row["sources"]
        paper = bundle["papers"][row["slug"]]
        assert paper["label"] == row["label"] and paper["paper"] == row["paper"]
        assert drawn["year"] and 2020 < drawn["year"] < 2027


def test_pages_and_index(records):
    for plot in records.plots.values():
        plot["status"] = "published"
    # A second point of the same experiment in one panel: the index still lists the panel once.
    record = records.measurements[DAYA]
    record["points"].append({**record["points"][0], "key": "again"})
    bundles = plots.build_bundles(context(records))
    pages = plots.pages(bundles)
    for slug, plot in records.plots.items():
        assert pages[f"view/plot/{slug}"] == (plot["title"], plot["description"])
        for one in plot["panels"]:
            assert f"view/plot/{slug}/{one['id']}" in pages
    index = bundles["plots/index.json"]
    assert "wimp-si" not in [p["slug"] for p in index["plots"]]          # limits-rows.js links it
    assert index["experiments"]["experiment:daya-bay"].count("neutrino-mixing/theta13") == 1  # listed once
    assert index["experiments"]["experiment:prospect"] == ["sterile-neutrinos/electron"]
    assert index["results"]["result:kamland-zen-800-complete-dataset-2024"] == ["double-beta-decay/main"]
    assert not any("lz" in key for key in index["experiments"])


def test_no_records_no_bundles(records):
    records.plots, records.measurements = {}, {}
    assert plots.build_bundles(context(records), drafts=True) == {}


def test_bundles_are_under_the_size_caps(drafts):
    for path, bundle in drafts.items():
        cap = schema.PLOT_INDEX_MAX_BYTES if path == "plots/index.json" else schema.PLOT_BUNDLE_MAX_BYTES
        assert len(load.dump_json(bundle).encode()) < cap, path


def test_no_forbidden_source(atlas):
    """No plot, layer model, detector size or paper behind a model rests on INSPIRE, Wikipedia
    or a compilation that digitises figures."""
    forbidden = ("inspirehep.net", "wikipedia.org", "cajohare.github.io", "github.com/cajohare")

    def cited(node):
        if isinstance(node, dict):
            for key, value in node.items():
                if key in ("sources", "source_id", "publication_source_id"):
                    for one in value if isinstance(value, list) else [value]:
                        if isinstance(one, str):
                            yield one
                yield from cited(value)
        elif isinstance(node, list):
            for value in node:
                yield from cited(value)

    # Detector sizes: those of the detectors that have a model (older specs cite registry pages).
    records = [*atlas.measurements.values(), *atlas.models.values(),
               *(d.get("specs") or {} for d in atlas.by_type("detector").values()
                 if d["id"].split(":")[1] in atlas.models)]
    source_ids = set(cited(records))
    assert "src:plots-daya-bay-2016" in source_ids
    urls = [(sid, (atlas.get(sid) or {}).get("url") or "") for sid in sorted(source_ids)]
    # The documents of earlier work may link to INSPIRE; the ones made for a model or a plot may not.
    for key, document in atlas.by_type("document").items():
        if set(cited(document)) & source_ids:
            urls.append((key, (document.get("reference") or {}).get("url") or ""))
    urls += [(slug, one["table"]["url"]) for slug, record in atlas.measurements.items()
             for one in record["points"] if one.get("table")]
    bad = [(who, url) for who, url in urls
           if any(word in (urlsplit(url).netloc + urlsplit(url).path).lower() for word in forbidden)]
    assert bad == []


def test_a_doi_with_a_space_is_refused_and_none_is_shipped():
    """Two DOIs in one field make a link that leads nowhere (screen review)."""
    atlas = ROOT / "data" / "atlas"
    for path in [*(atlas / "measurements").glob("*.json"), *(atlas / "sources").glob("plots-*.json")]:
        record = json.loads(path.read_text(encoding="utf-8"))
        doi = (record.get("paper") or record.get("reference") or {}).get("doi")
        assert not doi or " " not in doi.strip(), path.name
    source = (ROOT / "hepgraph" / "atlas" / "validate.py").read_text(encoding="utf-8")
    assert "'source-doi-space'" in source


def test_the_neutron_plot_shows_the_disagreement_its_words_describe(atlas):
    """"The protons point to a longer life" and "the beam that counted electrons sides with the bottles":
    both are read off the shipped points, against the bottles-only average."""
    points = {slug: (record, record["points"][0]) for slug, record in atlas.measurements.items()
              if record["plot"] == "neutron-lifetime"}
    (average,) = [one for record, one in points.values() if record["role"] == "average"]

    def away(point):
        """Distance from the average, in the point's and the average's combined uncertainty."""
        def width(one):
            return sum(u["plus"] ** 2 for u in one["uncertainties"])
        return (point["value"] - average["value"]) / (width(point) + width(average)) ** 0.5

    def current(series):
        return [one for record, one in points.values()
                if one["series"] == series and not record["superseded_by"]]

    protons, electrons = current("beam-protons"), current("beam-electrons")
    assert protons and all(away(one) > 1.9 for one in protons)
    assert electrons and all(abs(away(one)) < 1 for one in electrons)
    for series in ("bottle-walls", "bottle-magnetic"):
        assert all(one["value"] < min(p["value"] for p in protons) for one in current(series)), series


def test_every_unit_a_plot_may_use_has_words_in_the_plot_view():
    model = (ROOT / "static" / "atlas" / "js" / "views" / "plot-model.js").read_text(encoding="utf-8")
    table = model.split("export const UNIT_TEXT = {", 1)[1].split("\n};", 1)[0]
    keys = {quoted or bare for quoted, bare in re.findall(r"^\s*(?:'([^']*)'|(\w+)):", table, re.M)}
    assert keys == set(schema.PLOT_UNITS)


def test_the_top_mass_plot_tells_its_story(atlas):
    """Lower limits, then estimates from other measurements, then the top itself, then precision."""
    rows = [(r, r["points"][0]) for r in atlas.measurements.values() if r["plot"] == "top-mass"]
    limits = sorted((r["date"], p["value"]) for r, p in rows if p["kind"] == "limit")
    assert len(limits) == 4
    # A limit is raised by the next one, except UA2's of mid 1990: it came out after CDF's first.
    rising = [v for d, v in limits if d >= "1990-06"]
    assert rising == sorted(rising)
    measured = min(p["value"] for _, p in rows if p["series"] in ("cdf", "d0") and p["kind"] == "value")
    assert max(v for _, v in limits) < measured
    assert all(p["side"] == "lower" for _, p in rows if p["kind"] == "limit")
    first_seen = min(r["date"] for r, p in rows if p["series"] in ("cdf", "d0") and p["kind"] == "value")
    assert max(d for d, _ in limits) < first_seen < "1996"
    # An estimate is not a measurement: only the fits are in the series `indirect`.
    assert all(("fit to" in r["label"].lower() or "electroweak fit" in r["label"].lower())
               == (p["series"] == "indirect") for r, p in rows)
    average = [p for r, p in rows if r["role"] == "average"]
    assert [p["value"] for p in average] == [172.56]
    # The panel of precise values holds nothing from before the first full results, whose bars
    # would squash every later one.
    assert min(r["date"] for r, p in rows if p["panel"] == "main") >= "1998"
    # The page calls every point with a `channel` "one channel only": an experiment's own
    # combination of its channels must not carry one.
    named = {r["slug"]: p.get("channel") for r, p in rows}
    assert not [s for s, c in named.items() if c and "combin" in c]
    assert named["atlas-2018-top-mass"] is None and named["cms-2015-top-mass"] is None
    assert named["atlas-2025-top-mass"] and named["cms-2022-top-mass"]


def test_the_muon_decay_search_reads_as_the_papers_do(atlas):
    """Limits on a muon turning into an electron: only upper limits at 90% confidence are drawn, the newest
    MEG II limit the tightest of the photon search, planned sensitivities never drawn, and a result shown as
    replaced only where the later paper reuses its data or gives a new limit in its place."""
    files = {slug: r for slug, r in atlas.measurements.items() if r["plot"] == "muon-to-e-gamma"}
    every = [(slug, r, p) for slug, r in files.items() for p in r["points"]]
    points = [(slug, r, p) for slug, r, p in every if p.get("draw") is not False]
    assert all(p["kind"] == "limit" and p["side"] == "upper" and p["level"]["value"] == 0.9 for _, _, p in points)
    values = {(slug, p["key"]): p["value"] for slug, _, p in points}
    main = [p["value"] for _, _, p in points if p["panel"] == "main"]
    assert min(main) == values["meg-ii-2025-muon-egamma", "br"] == 1.5e-13
    # a column in units of 1e-11 or 1e-12, or a power of ten the abstract prints as 10/sup -11/
    assert values["sin-1980-muon-egamma", "br"] == pytest.approx(1e-9)
    assert values["crystal-box-1986-muon-egamma", "br"] == pytest.approx(4.9e-11)
    assert values["sindrum-1988-muon-eee", "three-electrons"] == pytest.approx(1e-12)
    assert values["sindrum-ii-2006-muon-conversion", "gold"] == pytest.approx(7e-13)
    # a plan is listed, never drawn as a result
    plans = [(slug, p) for slug, _, p in every if slug.endswith("-plan")]
    assert len(plans) == 4
    assert all(p.get("draw") is False and p["why_not"].startswith("A planned sensitivity, not a result")
               for _, p in plans)
    # one limit published twice is drawn once, at the year it was first public
    assert not {("crystal-box-1988-muon-egamma", "br"), ("mega-2001-muon-egamma", "br")} & set(values)
    # the remark about the listing's separate columns belongs only to the marks quoted from such a block
    assert all(("listing prints" in p.get("note", "")) == ("AZUELOS\nKINNISON" in p["quote"])
               for _, _, p in points)
    replaced = {(slug, p["series"]) for slug, r, p in points if plots.successor(r, p, atlas.measurements)}
    assert replaced == {("meg-2011-muon-egamma", "meg"), ("meg-2013-muon-egamma", "meg"),
                        ("meg-ii-2023-muon-egamma", "meg-ii"), ("meg-ii-2023-muon-egamma", "combination")}


def test_the_strong_coupling_plot_has_every_method_and_one_world_average(atlas):
    """The plot is read by method: a method that lost its points would leave a legend entry with no mark."""
    series = [s["id"] for s in atlas.plots["strong-coupling"]["panels"][0]["series"]]
    files = [r for r in atlas.measurements.values() if r["plot"] == "strong-coupling"]
    points = [(r, p) for r in files for p in r["points"]]
    for name in series:
        drawn = [p for _, p in points if p["series"] == name]
        assert len(drawn) >= (1 if name == "average" else 3), name
    assert [r["role"] for r, p in points if p["series"] == "average"] == ["average"]
    assert all(0.11 < p["value"] < 0.13 for _, p in points)         # a coupling, not one at another energy


def test_a_written_bundle_holds_all_but_what_the_page_never_reads(atlas, drafts):
    """`unpack` gives back every field of every point and paper, but the empty ones and those
    named as never read; so a field an author adds reaches the page unless it is named there."""
    def kept(row, unread):
        return {k: v for k, v in row.items() if v is not None and k not in unread}

    compared = 0
    for slug, plot in atlas.plots.items():
        for path, whole in plots._files(plots._bundle(atlas, slug, plot)).items():
            back = plots.unpack(drafts[path])
            papers = {name: {**kept(row, plots.UNREAD_PAPER_KEYS),
                             "sources": [kept(s, ("publisher",)) for s in row["sources"]]}
                      for name, row in whole["papers"].items()}
            assert {n: {**p, "sources": [kept(s, ()) for s in p["sources"]]}
                    for n, p in back["papers"].items()} == papers, path
            pairs = [(whole["panel"], back["panel"])] if "panel" in whole else zip(whole["panels"], back["panels"])
            for one, other in pairs:
                for name in ("points", "not_drawn"):
                    unread = plots.UNREAD_POINT_KEYS + (plots.UNREAD_NOT_DRAWN_KEYS if name == "not_drawn" else ())
                    assert len(one.get(name, [])) == len(other.get(name, []))
                    for full, got in zip(one.get(name, []), other.get(name, [])):
                        want = kept(full, unread)
                        if name == "not_drawn":
                            want["bar_from"] = "none"
                        if "level" in want:
                            want["level"] = kept(want["level"], ("method",))
                        if "conversion" in want:
                            want["conversion"] = plots._shown_conversion(want["conversion"])
                        assert got == want, full["id"]
                        compared += 1
    assert compared > 300


def test_a_written_bundle_repeats_nothing_the_page_can_fill_in(records):
    """What follows from the rest of the file is not written; what differs is."""
    record = records.measurements[DAYA]
    first = record["points"][0]
    record["points"] += [{**first, "key": "other", "confidence": "approximate"},
                         {**first, "key": "not", "draw": False, "why_not": "A test.", "note": "n"}]
    built = lambda: plots.build_bundles(context(records), drafts=True)["plots/neutrino-mixing--theta13.json"]  # noqa: E731
    part = built()
    other, plain = part["panel"]["points"]                         # one date: in the order of their ids
    assert not {"from", "key", "unit", "confidence", "sources", "superseded_by", *plots.UNREAD_POINT_KEYS} & set(plain)
    assert other["confidence"] == "approximate"
    assert set(part["panel"]["not_drawn"][0]) == {
        "id", "series", "year", "as_written", "quote", "locator", "draw", "why_not"}
    paper = part["papers"][DAYA]
    assert not {"role", *plots.UNREAD_PAPER_KEYS} & set(paper)
    assert paper["sources"] == ["src:plots-daya-bay-2016"]         # an id alone: the paper itself
    record["points"][1]["sources"] = ["src:prospect-prl-2018-first-search"]     # now the paper has two
    part = built()
    assert [p["sources"] for p in part["panel"]["points"]] == [
        ["src:prospect-prl-2018-first-search"], ["src:plots-daya-bay-2016"]]
    assert part["papers"][DAYA]["sources"][1]["title"] and part["papers"][DAYA]["sources"][1]["url"]
