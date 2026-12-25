"""Unit checks for "Would a dark-matter detector have seen it" (amendment A56, views/recoils-model.js).

The model is run under Node on the built bundle. What it must give is worked out here,
independently: the velocity integral by summing a Maxwellian numerically, the rate by hand in
other units (GeV and natural units), the zero-count limit from Poisson statistics, and the
published case against LZ's first result (arXiv:2207.03764).
"""
from __future__ import annotations

import copy
import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models, recoil_facts, validate

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")


@pytest.fixture(scope="module")
def atlas():
    return load.load_atlas(ROOT / "data" / "atlas")


@pytest.fixture(scope="module")
def record(atlas):
    return atlas.models[recoil_facts.SLUG]


@pytest.fixture(scope="module")
def bundle(atlas):
    return models.build_bundles(atlas)[recoil_facts.BUNDLE]


def test_the_bundle_holds_the_published_curve_and_no_model_page(atlas, bundle):
    curve = atlas.limits["lz-2022-si-wimp-nucleon"]
    assert bundle["curve"]["points"] == curve["points"]
    assert bundle["curve"]["sources"] == ["src:lz-prl-first-results-2023"]
    files = models.build_bundles(atlas)
    assert recoil_facts.SLUG not in files["models/index.json"]["models"]


def _findings(atlas, change):
    record = copy.deepcopy(atlas.models[recoil_facts.SLUG])
    change(record)
    reader = models._recoils(record, atlas.limits)
    return {rule for rule, *_ in reader.problems}


@pytest.mark.parametrize("change, rule", [
    (lambda r: r["facts"]["halo_v0"].pop("quote"), "model-quote"),
    (lambda r: r["facts"]["halo_v0"].update(unit="m/s"), "model-dimension"),
    (lambda r: r["facts"].pop("helm_skin"), "model-type"),
    (lambda r: r["targets"]["ar"]["atomic_mass"].pop("locator"), "model-quote"),
    (lambda r: r["choices"]["efficiency_plateau"].update(why=""), "model-type"),
    (lambda r: r["method"].pop("quote"), "model-quote"),
    (lambda r: r.update(published_curve="nothing"), "model-reference"),
    (lambda r: r["power_constraint"].pop("quote"), "model-quote"),
    (lambda r: r["power_constraint"].update(to=12), "model-type"),
    (lambda r: r["controls"][2].update(default=331), "model-type"),
])
def test_the_validator_refuses_a_broken_file(atlas, change, rule):
    assert not _findings(atlas, lambda r: None)
    assert rule in _findings(atlas, change)


def test_each_sourced_number_is_in_its_quote(record):
    """The value, as the paper writes it, occurs in the quote (so no number was typed from memory)."""
    nodes = {**record["facts"], **{k: t["atomic_mass"] for k, t in record["targets"].items()}}
    for key, node in nodes.items():
        value = abs(node["value"])
        quote = node["quote"].replace(" ", "").replace(",", "")
        if key in ("lz_min_limit", "lz_median_min_limit", "lz_unconstrained_min_limit", "electron_charge"):
            forms = [f"{value:.10e}".split("e")[0].rstrip("0").rstrip(".")]
        else:
            forms = [f"{value:.12g}", f"{value:.2f}"]
        assert any(form in quote for form in forms), (key, node["value"], node["quote"])
        if node["dimension"] in ("cross_section", "charge"):       # the power of ten as well
            power = math.floor(math.log10(value))
            assert f"×10−{-power}" in quote, (key, node["value"], node["quote"])


def test_validator_has_no_error(atlas):
    findings = [f for f in validate.validate_atlas(atlas, build_date="2026-12-22")
                if "recoils" in str(f) and f.level == "error"]
    assert findings == []


SCRIPT = r"""
import fs from 'node:fs';
const M = await import(`${process.argv[1]}/views/recoils-model.js`);
const data = JSON.parse(fs.readFileSync(0, 'utf8'));
const d = M.defaults(data);
const at = (more) => ({ ...d, ...more });
const curve = (target) => M.limitCurve(data, at({ target }), [6, 8, 20, 36, 100, 1000, 5000, 10000]);
let minimum = [Infinity, 0];
for (let m = 15; m <= 100; m += 0.5) {
  const c = M.countingLimit(data, at({ mass: m }));
  if (c < minimum[0]) minimum = [c, m];
}
console.log(JSON.stringify({
  d, earth: M.earthSpeed(data), summary: M.summary(data, d), minimum: minimum[1],
  eta: [[50, 544], [280, 544], [400, 544], [600, 450], [900, 544]].map(([vmin, vesc]) => ({
    vmin, vesc, value: M.meanInverseSpeed(vmin, M.earthSpeed(data), 238, vesc) })),
  one: { rate: M.rate(data, d, 10), vmin: M.minimumSpeed(data, d, 10), ff: M.formFactor2(data, d, 10), ff0: M.formFactor2(data, d, 1e-9),
    max: M.maximumEnergy(data, d) },
  half: [0.5, 5.5, 20].map((t) => M.efficiency(data, at({ threshold: t }), t)),
  curve: curve('xe'), others: { ar: curve('ar'), ge: curve('ge') },
  published: data.curve.points.map(([mass]) => [mass, M.publishedAt(data, mass)]),
  atLimit: [21, 36, 110, 1008, 10000].map((mass) => [mass, M.expectedEvents(data, at({ mass, sigma: M.publishedAt(data, mass) }))]),
  events: {
    base: M.expectedEvents(data, d), sigma: M.expectedEvents(data, at({ sigma: 1e-43 })),
    small: M.expectedEvents(data, at({ exposure: 1 })), large: M.expectedEvents(data, at({ exposure: 100000 })),
    low: M.expectedEvents(data, at({ threshold: 0.5 })), high: M.expectedEvents(data, at({ threshold: 20 })),
    heavy1: M.expectedEvents(data, at({ mass: 5000 })), heavy2: M.expectedEvents(data, at({ mass: 10000 })),
    slow: M.expectedEvents(data, at({ mass: 8, vesc: 450 })), fast: M.expectedEvents(data, at({ mass: 8, vesc: 650 })),
    ends: [5, 10000].flatMap((mass) => ['xe', 'ar', 'ge'].flatMap((target) => [0.5, 20].map((threshold) =>
      M.expectedEvents(data, at({ mass, target, threshold }))))),
  },
  unseen: (() => {
    const i = at({ mass: 5, threshold: 20, vesc: 450 });
    return [M.summary(data, i), M.limitCurve(data, i, [5])[0], M.expectedEvents(data, i)];
  })(),
  fall: [40, 54, 70].map((e) => M.efficiency(data, d, e)),
  clamped: M.clampInputs(data, { mass: '1', sigma: 'x', target: 'kr', vesc: 9999, threshold: '2' }),
  spectrum: M.spectrum(data, d),
  sides: [1e-48, 1e-46].map((sigma) => M.summary(data, at({ sigma })).excludedByPublished),
  germanium: M.summary(data, at({ target: 'ge' })),
  rows: M.downloadRows(data, at({ target: 'ge' })),
}));
"""


@pytest.fixture(scope="module")
def run(bundle):
    if not NODE:
        pytest.skip("node is not installed")
    done = subprocess.run([NODE, "--input-type=module", "-e", SCRIPT, str(JS)], input=json.dumps(bundle),
                          capture_output=True, text=True, timeout=300)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def _numeric_eta(vmin, vesc, v_earth, v0=238.0, steps=1500):
    """Integral of f(v)/v above vmin, f a Maxwellian cut at vesc in the galaxy, by brute force:
    over the galactic speed u and the angle to the Earth's velocity."""
    du = vesc / steps
    norm = sum(4 * math.pi * u * u * math.exp(-(u / v0) ** 2) * du for u in (du * (i + 0.5) for i in range(steps)))
    total = 0.0
    for i in range(steps):
        u = du * (i + 0.5)
        # lab speed v: v^2 = u^2 + vE^2 - 2 u vE cos; the angle integral of 1/v is done in closed form:
        # integral over cos of 1/v, restricted to v > vmin, = (v_hi - max(v_lo, vmin)) / (u vE)
        lo, hi = max(abs(u - v_earth), vmin), u + v_earth
        if hi > lo:
            total += 2 * math.pi * u * u * math.exp(-(u / v0) ** 2) * (hi - lo) / (u * v_earth) * du
    return total / norm


def test_the_velocity_integral_matches_a_brute_force_sum(run):
    assert run["earth"] == pytest.approx(math.hypot(11.1 + 29.2, 238 + 12.2 - 0.1, 7.3 + 5.9))
    for row in run["eta"]:
        expected = _numeric_eta(row["vmin"], row["vesc"], run["earth"])
        assert row["value"] == pytest.approx(expected, rel=2e-3, abs=1e-9), row
    assert run["eta"][-1]["value"] == 0      # nothing is faster than vesc + vE


def test_the_rate_at_one_energy_worked_by_hand(run):
    """36 GeV on xenon, 10 keV, in GeV: v_min = c sqrt(m_N E / 2 mu^2); R = rho sigma A^2 F^2 eta / (2 m mu_n^2)."""
    c, amu, proton, m, a, e = 299792.458, 0.93149410242, 0.93827208816, 36.0, 131.293, 10e-6
    nucleus = a * amu
    mu = m * nucleus / (m + nucleus)
    mu_n = m * proton / (m + proton)
    vmin = c * math.sqrt(nucleus * e / 2) / mu
    assert run["one"]["vmin"] == pytest.approx(vmin)
    q = math.sqrt(2 * nucleus * e) / 0.1973269804                       # 1/fm
    big_c = 1.23 * a ** (1 / 3) - 0.6
    radius = math.sqrt(big_c ** 2 + 7 / 3 * math.pi ** 2 * 0.52 ** 2 - 5 * 0.9 ** 2)
    x = q * radius
    form = (3 * (math.sin(x) - x * math.cos(x)) / x ** 3) ** 2 * math.exp(-(q * 0.9) ** 2)
    assert run["one"]["ff"] == pytest.approx(form)
    assert run["one"]["ff0"] == pytest.approx(1)
    eta = _numeric_eta(vmin, 544, run["earth"])                          # s/km
    # events per GeV of target mass, per second, per GeV of recoil:
    per = (0.3 / m) * 9.2e-48 * a * a * form * (eta / 1e5) / (2 * mu_n ** 2) * (c * 1e5) ** 2
    gev_per_tonne = 1000 / 1.78266192e-27
    assert run["one"]["rate"] == pytest.approx(per * gev_per_tonne * 86400 * 1e-6, rel=3e-3)
    assert run["one"]["max"] == pytest.approx(2 * mu ** 2 * ((544 + run["earth"]) / c) ** 2 / nucleus * 1e6)


def test_the_published_case_is_lz_first_result(run, record):
    """LZ: 60 days x 5.5 t; 9.2e-48 cm2 at 36 GeV/c2.  The estimate expects a few events (a rough hand
    calculation gives about 1.8), and excludes within a factor 1.5 of LZ by counting zero events."""
    s = run["summary"]
    assert run["d"] == {"mass": 36, "sigma": 9.2e-48, "exposure": 330, "threshold": 5.5, "target": "xe", "vesc": 544}
    assert s["events"] == pytest.approx(1.62, abs=0.1)
    assert s["chanceOfNone"] == pytest.approx(math.exp(-s["events"]))
    assert s["counting"] == pytest.approx(9.2e-48 * math.log(10) / s["events"])
    assert 1.3 < s["scale"]["ratio"] < 1.55
    assert s["scaled"] == pytest.approx(record["facts"]["lz_min_limit"]["value"], rel=0.01)


def test_the_rate_agrees_with_lz_events_at_its_own_limit(run):
    """LZ's Figure S1 draws the limit as a number of WIMP events: about 1.3, 1.6, 3.6, 4.5 and 4.5 at these
    masses (read by eye; no table is printed, so 10% is allowed).  This tests the rate, not the statistics."""
    for (mass, events), read in zip(run["atLimit"], (1.3, 1.6, 3.6, 4.5, 4.5)):
        assert events == pytest.approx(read, rel=0.1), mass


def test_the_scaled_curve_follows_lz_and_has_its_minimum_near_40(run):
    """Within a factor 3 of LZ 2022 from 20 to 1000 GeV/c2 (within 1.25 from 20 to 36).  The factor is
    loose because LZ's statistics differ from a zero count (see the note at the top of the model).  The
    minimum of this counting curve is near 45 GeV/c2 and flat (within 3% from 39 to 55), against LZ's 36
    observed and 43 median expected, so 25 to 50 is asked."""
    rows = {row["mass"]: row for row in run["curve"]}
    published = dict(run["published"])
    scale = run["summary"]["scale"]["factor"]
    for mass, lo, hi in ((20, 0.8, 1.25), (36, 0.99, 1.01), (100, 1 / 3, 1), (1000, 1 / 3, 1)):
        from_curve = published.get(mass)
        if from_curve is None:                      # interpolate in log-log, as the page does
            points = sorted(published.items())
            (m0, s0), (m1, s1) = next(pair for pair in zip(points, points[1:]) if pair[1][0] >= mass)
            from_curve = s0 * (s1 / s0) ** (math.log(mass / m0) / math.log(m1 / m0))
        assert lo <= rows[mass]["counting"] * scale / from_curve <= hi, mass
        assert rows[mass]["scaled"] == pytest.approx(rows[mass]["counting"] * scale)
    assert 25 <= run["minimum"] <= 50


def test_the_scaling_laws_at_the_ends_of_the_controls(run):
    events = run["events"]
    assert events["sigma"] == pytest.approx(events["base"] * 1e-43 / 9.2e-48)
    assert events["small"] == pytest.approx(events["base"] / 330)
    assert events["large"] == pytest.approx(events["base"] * 100000 / 330)
    assert events["low"] > events["base"] > events["high"] > 0
    # a heavy WIMP: half as many of them, the same speeds
    assert events["heavy2"] == pytest.approx(events["heavy1"] / 2, rel=0.02)
    assert events["fast"] > 1.7 * events["slow"]      # a light one lives off the fastest
    assert all(math.isfinite(v) and v >= 0 for v in events["ends"])
    rows = {row["mass"]: row["counting"] for row in run["curve"]}
    assert rows[8] > 10 * rows[36]                  # the steep turn-up at low mass
    assert rows[10000] / rows[5000] == pytest.approx(2, rel=0.02)   # the slow one at high mass
    for target in ("ar", "ge"):
        other = {row["mass"]: row["counting"] for row in run["others"][target]}
        assert other[100] > rows[100]               # per tonne, A^2 makes xenon the best of the three
    assert [round(v, 6) for v in run["half"]] == [0.5, 0.5, 0.5]


def test_the_drawn_spectrum_adds_up_to_the_count(run):
    points = run["spectrum"]
    step = points[1]["energy"] - points[0]["energy"]
    assert sum(p["kept"] for p in points) * step == pytest.approx(run["summary"]["events"], rel=0.01)
    assert points[0]["energy"] < 1 and points[0]["kept"] < 0.01 * points[0]["all"]    # nothing kept near zero
    ten = min(points, key=lambda p: abs(p["energy"] - 10))
    assert ten["all"] == pytest.approx(330 * run["one"]["rate"], rel=0.05)


def test_a_point_is_excluded_above_the_published_curve_only(run):
    assert run["sides"] == [False, True]


def test_a_detector_that_cannot_see_says_so_everywhere(run):
    """5 GeV/c2 on xenon gives at most about 2 keV at 450 km/s: far below a 20 keV threshold."""
    summary, row, events = run["unseen"]
    assert 0 < events < 1e-6
    assert summary["counting"] is None and summary["scaled"] is None
    assert row["counting"] is None and row["scaled"] is None
    assert summary["published"] is None and summary["excludedByPublished"] is None    # LZ starts at 9 GeV/c2


def test_the_efficiency_follows_figure_2_at_the_upper_edge(run):
    """Read by eye from the black curve: about 0.92 at 40 keV, half of the plateau at 54, nothing by 70."""
    assert run["fall"] == pytest.approx([0.9, 0.45, 0], abs=0.02)


def test_lz_and_a_zero_count_part_ways_as_the_note_says(run):
    """At LZ's own limit: fewer than 2.3 events at 36 GeV/c2 (a downward fluctuation), more at high mass
    (background)."""
    at_limit = dict(run["atLimit"])
    assert at_limit[36] < math.log(10) < at_limit[1008]


def test_inputs_are_kept_inside_the_controls(run):
    assert run["clamped"] == {"mass": 5, "sigma": 9.2e-48, "exposure": 330, "threshold": 2,
                              "target": "xe", "vesc": 650}


def test_the_download_has_inputs_outputs_and_every_published_value_with_its_quote(run, record):
    rows = run["rows"]
    kinds = {row["kind"] for row in rows}
    assert kinds == {"input", "output", "spectrum", "limit curve", "published", "method", "our choice"}
    by_kind = lambda kind: [row for row in rows if row["kind"] == kind]
    assert len(by_kind("input")) == 6 and len(by_kind("our choice")) == len(record["choices"])
    names = {row["name"] for row in by_kind("published")}
    assert set(record["facts"]) <= names and "atomic mass of germanium" in names
    assert "LZ 2022 power constraint applied between" in names
    for row in by_kind("published"):
        assert row["source"].startswith("src:") and row["locator"], row
        assert row["quote"] or row["name"].startswith("LZ 2022 90% limit at"), row
    points = [row for row in rows if row["name"].startswith("LZ 2022 90% limit at")]
    assert len(points) == 40
    quoted = [row for row in points if row["quote"]]          # the paper's text prints one of them
    assert [row["name"] for row in quoted] == ["LZ 2022 90% limit at 36 GeV/c²"]
    assert "10^{-48}" in quoted[0]["quote"]
    outputs = [row["value"] for row in by_kind("output")]
    s = run["germanium"]
    assert outputs == [s["events"], s["chanceOfNone"], s["counting"], s["scaled"], s["published"], s["scale"]["ratio"]]
    assert by_kind("method")[0]["quote"] == record["method"]["quote"]


def test_the_power_constraint_is_sourced_and_checked(record):
    held = record["power_constraint"]
    assert (held["from"], held["to"]) == (13, 36)
    assert "between 13 GeV/c2 and 36 GeV/c2" in held["quote"] and held["sources"] and held["locator"]
    page = (ROOT / "static/atlas/js/views/recoils.js").read_text(encoding="utf-8")
    assert "power_constraint.from" in page and "Between 13" not in page


def test_the_page_is_hooked_in():
    """One hook each: the page's title, its row in the list of activities, its address keys."""
    from hepgraph.atlas import pages
    assert "view/recoils" in pages.VIEW_PAGES
    js = ROOT / "static/atlas/js"
    assert "href: '/atlas/view/recoils'" in (js / "views/activity-rows.js").read_text(encoding="utf-8")
    text = (js / "state.js").read_text(encoding="utf-8")
    assert all(f"'wr{n}'" in text for n in range(1, 7))
    assert "recoils: state.recoils" in (js / "views/host.js").read_text(encoding="utf-8")
