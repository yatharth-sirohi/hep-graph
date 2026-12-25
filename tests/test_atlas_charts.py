"""Unit checks for the two Atlas charts, "Going underground" and "The energy frontier"
(static/atlas/js/views/).

Kept to the two things a browser cannot see: the unit conversions (the views copy the
schema's scale, and a copy that drifts would plot a wrong number without any error) and the
ticks of a logarithmic axis. Everything else is checked in tests/browser_atlas.cjs.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas.schema import UNIT_SCALE

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
VIEWS = ROOT / "static" / "atlas" / "js" / "views"
NODE = shutil.which("node")

NODE_SCRIPT = r"""
import fs from 'node:fs';
const dir = process.argv[1];
const atlas = JSON.parse(fs.readFileSync(0, 'utf8'));
const ug = await import(`${dir}/underground-rows.js`);
const fr = await import(`${dir}/frontier-rows.js`);
const chart = await import(`${dir}/chart.js`);
const out = {
  fluxScale: ug.MUON_FLUX_SCALE,
  energyScaleEv: fr.ENERGY_SCALE_EV,
  flux: Object.fromEntries(ug.undergroundRows(atlas).map((r) => [r.id, r.flux])),
  depthOnly: ug.depthOnlyRows(atlas).map((r) => r.id),
  energyGeV: Object.fromEntries(fr.frontierRows(atlas).map((r) => [r.id, r.points.map((p) => [p.year, p.gev, p.kind])])),
  ticks: chart.logTicks(1e-10, 1e-6).major.map((t) => [t.value, t.label]),
  ticksOffDecade: chart.logTicks(3e-10, 5e-7).major.map((t) => t.label),
  minor: chart.logTicks(1e-3, 1e-1).minor.length,
  superscript: chart.superscript(-10),
};
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def result() -> dict:
    """The browser modules run under Node on atlas.json as built from data/atlas (nothing is written)."""
    if NODE is None:
        pytest.skip("node is not installed")
    from hepgraph.atlas.build import build

    built = build(DATA, ROOT / "static" / "atlas" / "generated", check=True)
    atlas = built.files["atlas.json"]
    run = subprocess.run(
        [NODE, "--input-type=module", "-e", NODE_SCRIPT, str(VIEWS)],
        input=atlas if isinstance(atlas, str) else atlas.decode("utf-8"),
        capture_output=True, text=True, check=True, timeout=60,
    )
    return json.loads(run.stdout)


def _sites() -> dict[str, dict]:
    return {rec["id"]: rec for rec in (json.loads(p.read_text(encoding="utf-8")) for p in (DATA / "sites").glob("*.json"))}


def test_the_copied_unit_scales_equal_the_schema(result: dict) -> None:
    """The views copy UNIT_SCALE (they cannot import Python); the copy must not drift."""
    for unit, factor in UNIT_SCALE["muon_flux"].items():
        assert result["fluxScale"][unit] == pytest.approx(factor, rel=1e-12), unit
    assert set(result["fluxScale"]) == set(UNIT_SCALE["muon_flux"])
    assert set(result["energyScaleEv"]) == set(UNIT_SCALE["energy"])
    for unit, factor in UNIT_SCALE["energy"].items():
        assert result["energyScaleEv"][unit] == pytest.approx(factor, rel=1e-12), unit


def test_every_flux_is_converted_to_cm2_per_s_with_the_a27_scale(result: dict) -> None:
    sites = _sites()
    expected = {
        sid: s["muon_flux"]["value"] * UNIT_SCALE["muon_flux"][s["muon_flux"]["unit"]]
        for sid, s in sites.items() if s.get("muon_flux") and s.get("depth_mwe")
    }
    assert sorted(result["flux"]) == sorted(expected) and len(expected) == 15
    for sid, value in expected.items():
        assert result["flux"][sid] == pytest.approx(value, rel=1e-12), sid
    # Three units are in use: LSM's 5.4 per m^2 per day is 6.25e-9 per cm^2 per s, LNGS Hall C's 3.432e-4 per m^2 per s is 3.432e-8.
    assert result["flux"]["site:lsm-frejus"] == pytest.approx(6.25e-9, rel=1e-3)
    assert result["flux"]["site:lngs-hall-c"] == pytest.approx(3.432e-8, rel=1e-9)
    # A site with a depth in m.w.e. and no flux is listed as "depth known, flux not recorded", not plotted.
    assert "site:surf-4850-level-dune-far-detector" in result["depthOnly"]
    assert "site:lngs-hall-c" not in result["depthOnly"]


def test_energies_are_converted_to_gev_one_point_per_era(result: dict) -> None:
    gev = result["energyGeV"]
    # The LHC: one point per run (Run 1 at 7 TeV from 2010 and at 8 TeV in 2012), never its 14 TeV design value at its first year.
    assert gev["accelerator:lhc"] == [[2010, 7000, "era"], [2012, 8000, "era"], [2015, 13000, "era"], [2022, 13600, "era"]]
    # LEP2's energy rose in steps from 1995 to 2000: 209 GeV belongs to 2000, not to 1995 (each run is dated and sourced).
    assert gev["accelerator:lep"] == [
        [1989, 91, "era"], [1995, 136, "era"], [1996, 161.3, "era"], [1996, 172, "era"],
        [1997, 183, "era"], [1998, 189, "era"], [1999, 202, "era"], [2000, 209, "era"],
    ]
    # CEBAF: the 4 GeV design energy (1995), 6 GeV (2000) and the 12 GeV era (from 2016); the 12 GeV headline is dated, not footnoted.
    assert gev["accelerator:cebaf"] == [[1995, 4, "era"], [2000, 6, "era"], [2016, 12, "era"]]
    # HERA: 300 GeV with 820 GeV protons, 318 GeV from 1998; RHIC: Run 1 at 130 GeV (2000), Run 2 at 200 GeV (2001), 500 GeV protons (2021).
    assert gev["accelerator:hera"] == [[1992, 300, "era"], [1998, 318, "era"]]
    assert gev["accelerator:rhic"] == [[2000, 130, "era"], [2001, 200, "era"], [2021, 500, "era"]]
    # A machine whose record dates no energy is one point at its first operation, marked as recorded today.
    assert gev["accelerator:linac2"] == [[1978, pytest.approx(0.05), "today"]]  # 50 MeV in GeV
    # The Tevatron: first collisions at 1.6 TeV (1985), the 1.8 TeV era from November 1986, Run II at 1.96 TeV from March 2001.
    assert gev["accelerator:fermilab-tevatron"] == [[1985, 1600, "era"], [1986, 1800, "era"], [1992, 1800, "era"], [2001, 1960, "era"]]


def test_log_axis_ticks_are_decades_with_superscripts(result: dict) -> None:
    assert result["ticks"] == [
        [1e-10, "10⁻¹⁰"], [1e-9, "10⁻⁹"], [1e-8, "10⁻⁸"], [1e-7, "10⁻⁷"], [1e-6, "10⁻⁶"],
    ]
    assert result["ticksOffDecade"] == ["10⁻⁹", "10⁻⁸", "10⁻⁷"]  # only decades inside the domain
    assert result["minor"] == 8 * 2  # 2..9 times 10^-3 and 10^-2
    assert result["superscript"] == "⁻¹⁰"


def _node(*args: str) -> str:
    if NODE is None:
        pytest.skip("node is not installed")
    return subprocess.run([NODE, "--input-type=module", *args], capture_output=True, text=True, check=True, timeout=60).stdout


def test_new_fields_change_nothing_when_absent() -> None:
    """A spec with only the old fields draws what chart.js drew before arrows, bands, curves and bounds.

    The stored text was made with that earlier chart.js (tests/chart_old_specs.mjs says what is drawn).
    """
    script = (
        f"const chart = await import('{VIEWS}/chart.js');\n"
        f"const {{ drawOldSpecs }} = await import('{ROOT}/tests/chart_old_specs.mjs');\n"
        "process.stdout.write(drawOldSpecs(chart));"
    )
    drawn = _node("-e", script)
    stored = (ROOT / "tests" / "fixtures" / "charts" / "old-specs.txt").read_text(encoding="utf-8")
    assert drawn == stored


@pytest.fixture(scope="module")
def marks() -> dict:
    """What chart.js draws for each new field (tests/chart_new_marks.mjs), on a stub DOM 1000 px wide."""
    if NODE is None:
        pytest.skip("node is not installed")
    run = subprocess.run([NODE, str(ROOT / "tests" / "chart_new_marks.mjs"), str(VIEWS)],
                         capture_output=True, text=True, check=True, timeout=60)
    return json.loads(run.stdout)


PAST = "The bar continues past the edge."


def test_limit_arrows_point_the_right_way_and_replace_the_error_bar(marks: dict) -> None:
    assert marks["arrows"]["up"] == ["M0 0V-22M-4 -17L0 -22L4 -17"]
    assert marks["arrows"]["down"] == ["M0 0V22M-4 17L0 22L4 17"]
    # "up" carries a yErr too and gets no bar for it: the bars are long, both (y, x, inner) and iv.
    assert [kind for kind, _ in marks["bars"]] == ["ch-errbar", "ch-errbar", "ch-errbar ch-errbar-x", "ch-errbar ch-errbar-inner", "ch-errbar"]


def test_a_bar_past_the_axis_ends_in_a_chevron_and_says_so(marks: dict) -> None:
    long_bar = marks["bars"][0][1]
    top = 14  # the plot's top margin
    assert f"V{top}" in long_bar, "clipped at the top of the plot"
    assert long_bar.count("h8") == 1 and "L" in long_bar, "a cap below, an open chevron above"
    assert "Z" not in long_bar
    assert marks["longTip"] == ["long", PAST]
    assert marks["bothTip"] == ["both"]
    # A band past the axis: cut off and marked too.
    assert marks["bands"]["avg"]["gone"] and not marks["bands"]["pred"]["gone"]
    assert float(marks["bands"]["avg"]["area"]["y"]) == top


def test_inner_ticks_x_bar_and_a_bar_with_no_mark(marks: dict) -> None:
    kinds = {kind: d for kind, d in marks["bars"][1:4]}
    assert kinds["ch-errbar ch-errbar-x"].count("v8") == 2 and "H" in kinds["ch-errbar ch-errbar-x"]
    assert kinds["ch-errbar ch-errbar-inner"].count("h8") == 2 and "V" not in kinds["ch-errbar ch-errbar-inner"]
    assert marks["marksOf"]["iv"] == []
    shapes = [marks["marksOf"][name][0] for name in ("tri", "pen", "star")]
    assert len(set(shapes)) == 3 and [s.count("L") for s in shapes] == [2, 4, 9]


def test_bands_are_hatched_unless_they_are_averages(marks: dict) -> None:
    pred, avg = marks["bands"]["pred"], marks["bands"]["avg"]
    assert (pred["hatch"], pred["line"]) == (1, 0)  # no centre line is invented
    assert (avg["hatch"], avg["line"]) == (0, 1)
    assert "is-plain" in avg["area"]["class"] and "is-plain" not in pred["area"]["class"]
    assert float(avg["area"]["x"]) > float(pred["area"]["x"])  # x: [2015, null] starts later and runs to the edge


def test_curves_are_shaded_on_the_excluded_side(marks: dict) -> None:
    fills = marks["fills"]
    assert [len(fills[k]) for k in ("above", "below", "right", "inside", "null")] == [2, 2, 2, 2, 0]  # one a segment
    assert fills["above"][0].count(" 14") == 2 and fills["above"][0].endswith("Z")  # along the top edge
    assert fills["below"][0].count(" 14L") == 0 and fills["below"][0] != fills["above"][0]
    left, right = fills["right"][0].split("L")[-2:]
    assert left.split()[0] == right.split()[0] == str(1000 - 26)  # along the right edge of a wide chart
    assert fills["inside"][0].count("L") == 1
    assert marks["dash"] == "1 2"


def test_bounds_are_a_diamond_or_a_line_with_ticks(marks: dict) -> None:
    assert marks["bounds"]["diamond"] == 1
    flat, tall = marks["bounds"]["flat"], marks["bounds"]["tall"]
    assert "H" in flat and "v-6" in flat and "v6" not in flat  # ticks upward: excluded above
    assert "V" in tall and "h6" in tall and "h-6" not in tall  # ticks to the right
    assert "labels" in marks and "diamond" in marks["labels"]


def test_marks_without_a_link_are_buttons_and_space_opens_them(marks: dict) -> None:
    assert marks["roles"]["pred"] == marks["roles"]["c-above"] == marks["roles"]["flat"] == "button"
    assert marks["roles"]["up"] == "link"  # a point says what it is (point.role)
    assert marks["opened"] == ["up", "up", "star"]  # Space and Enter; with one Tab stop Space opens a link too


def test_one_tab_stop_and_the_arrows_visit_every_mark_once(marks: dict) -> None:
    walk = marks["walk"]
    assert marks["atStart"] == [walk[0]]  # one Tab stop as drawn: the leftmost mark
    assert sorted(walk) == marks["ids"] and len(walk) == len(set(walk)) == 18
    assert marks["home"] == {"id": walk[0], "prevented": True}
    assert marks["end"] == walk[-1] and marks["left"] == walk[-2]
    assert marks["tabbable"] == ["long"]
    # Up and Down go to the nearest mark of the previous or next series (a, b, p, q, c, d in order of appearance).
    assert marks["down"] in {"down", "both", "tri", "pen", "star"}
    assert marks["upAgain"] in {"up", "long", "iv"}
    assert marks["topmost"] == marks["upAgain"]  # nothing above the first series


def test_chosen_faded_and_unlabelled(marks: dict) -> None:
    assert marks["selected"] == [["avg", "true"]]
    assert marks["faded"] == ["pred", "up"]
    assert marks["bareLabels"] == ["Average", "Prediction"]  # bands keep their label
    assert marks["bareStops"] == 18


def test_unnamed_marks_clipped_intervals_and_labels_off_bars(marks: dict) -> None:
    assert marks["names"] == ["Wide, interval", "nameless", "box"]  # never "undefined"
    assert 14 < marks["wideAt"] < 500, "an interval running past the axis is anchored inside the plot"
    # A 13 to 15 px label's baseline is about 4 px under its middle: at that height the bar strikes it through.
    assert abs(marks["fitLabelDrop"]) > 9, "the label does not sit on the horizontal bar"


def test_the_legend_draws_the_new_marks(marks: dict) -> None:
    arrow, hatched, plain, shaded, line = marks["legend"]
    assert any(c.startswith("path.ch-arrow") for c in arrow)
    assert any(c.startswith("path.ch-hatch") for c in hatched) and not any("hatch" in c for c in plain)
    assert any("ch-curve-fill" in c for c in shaded)
    assert line == ["line.ch-track ch-tone-plain~"]


def test_the_views_are_registered_and_loaded_only_when_asked() -> None:
    registry = (VIEWS / "registry.js").read_text(encoding="utf-8")
    assert "load: () => import('./underground.js')" in registry
    assert "load: () => import('./energy-frontier.js')" in registry
    for path in (ROOT / "static/atlas/js").rglob("*.js"):
        text = path.read_text(encoding="utf-8")
        assert not re.search(r"^import .* from '[^']*(chart|underground|energy-frontier)\.js'", text, re.M) or path.parent == VIEWS, path.name


def test_band_names_stand_in_the_order_of_their_values() -> None:
    """The higher band is named above and the lower one below, whichever is listed first; a single-value
    limit is one arrow, not a bracket."""
    script = (
        f"const chart = await import('{VIEWS}/chart.js');\n"
        f"const {{ installDom }} = await import('{ROOT}/tests/chart_dom_stub.mjs');\n"
        "const dom = installDom(); const box = dom.container(1000);\n"
        "const made = chart.createChart(box, { title: 'T', description: 'D', roving: true,\n"
        "  x: { kind: 'linear', domain: [2000, 2020], label: 'x' }, y: { kind: 'linear', domain: [0, 10], label: 'y' },\n"
        "  points: [], bounds: [{ id: 'one', x: 2005, y: 2, excluded: 'above', label: 'one' }],\n"
        "  bands: [{ id: 'low', series: 'p', y: [4.8, 5.4], line: 5.1, label: 'Lower' },\n"
        "          { id: 'high', series: 'p', y: [5.0, 5.8], line: 5.5, label: 'Higher', back: true }] });\n"
        "const y = (id) => Number(made.svg().all((n) => n.attrs['data-for'] === id)[0].attrs.y);\n"
        "const limit = made.svg().byClass('ch-bound-limit')[0].attrs.d;\n"
        "process.stdout.write(JSON.stringify({ low: y('low'), high: y('high'), limit }));"
    )
    drawn = json.loads(_node("-e", script))
    assert drawn["high"] < drawn["low"]
    assert drawn["limit"].startswith("M0 0V-18") and "H" not in drawn["limit"]


def test_a_short_bands_leader_ends_on_the_band_and_no_bar_runs_through_a_name() -> None:
    """A name wider than its band still points at the band, not at the marks beside it; a mark's name is
    never left lying across an error bar."""
    script = (
        f"const chart = await import('{VIEWS}/chart.js');\n"
        f"const {{ installDom }} = await import('{ROOT}/tests/chart_dom_stub.mjs');\n"
        "const dom = installDom(); const box = dom.container(1000);\n"
        "const made = chart.createChart(box, { title: 'T', description: 'D', roving: true, omitCrowdedLabels: true,\n"
        "  x: { kind: 'linear', domain: [2000, 2020], label: 'x' }, y: { kind: 'linear', domain: [0, 10], label: 'y' },\n"
        "  points: [{ id: 'm', x: 2019.4, y: 5.4 }, { id: 'n', x: 2019.4, y: 4.6 }],\n"
        "  bands: [{ id: 'short', series: 'p', x: [2019.6, 2020], y: [4.9, 5.1], line: 5, label: 'A long theory name' }] });\n"
        "const lead = made.svg().byClass('ch-leader').map((n) => +n.attrs.x2);\n"
        "const area = made.svg().byClass('ch-band-area')[0].attrs;\n"
        "const struck = chart.placeLabels([{ id: 'a', x: 100, y: 100, r: 7, w: 70, h: 18 }], { x0: 0, y0: 0, x1: 200, y1: 300 },\n"
        "  { segments: [0, 1, 2].map((i) => ({ x1: 20 + 80 * i, x2: 20 + 80 * i, y1: 0, y2: 300, weight: 30 })), omit: true, clearLeaders: true }).get('a') || null;\n"
        "process.stdout.write(JSON.stringify({ lead, left: +area.x, right: +area.x + +area.width, struck }));"
    )
    drawn = json.loads(_node("-e", script))
    assert drawn["lead"] and all(drawn["left"] <= x <= drawn["right"] for x in drawn["lead"]), drawn
    spot = drawn["struck"]
    assert spot is None or all(not spot["x"] < x < spot["x"] + spot["w"] for x in (20, 100, 180)), drawn


def test_a_name_does_not_stand_just_past_the_end_of_another_results_line() -> None:
    """On the axion plot "ALPS II 2025" stood at the end of a fainter limit's bar and read as its name."""
    script = (
        f"const {{ placeLabels }} = await import('{VIEWS}/chart.js');\n"
        "const put = (flat) => placeLabels([{ id: 'a', x: 200, y: 120, r: 6, w: 80, h: 18 }], { x0: 0, y0: 0, x1: 400, y1: 300 },\n"
        "  { segments: [{ x1: 0, y1: 120, x2: 400, y2: 120 }], flat }).get('a');\n"
        "const line = { id: 'b', x1: 20, x2: 150, y: 101 };\n"
        "process.stdout.write(JSON.stringify([put([]), put([line]), put([{ ...line, id: 'a' }])]));"
    )
    before, after, own = json.loads(_node("-e", script))
    beside = lambda spot: abs(spot["y"] + 9 - 101) < 18 and 0 <= spot["x"] - 150 < 54  # noqa: E731
    assert beside(before) and beside(own), (before, own)
    assert not beside(after), after


def test_in_projector_mode_a_physics_plot_is_drawn_at_size_and_other_charts_are_enlarged() -> None:
    """Two review rounds each made charts readable from the back of a room: the physics plots (one Tab
    stop, `roving`) by a wider page and larger type, every other chart by a narrower layout enlarged.
    A chart gets one of the two, never both."""
    script = (
        f"const chart = await import('{VIEWS}/chart.js');\n"
        f"const {{ installDom }} = await import('{ROOT}/tests/chart_dom_stub.mjs');\n"
        "const dom = installDom();\n"
        "const draw = (theme, roving) => {\n"
        "  document.documentElement = { getAttribute: (name) => (name === 'data-theme' ? theme : null) };\n"
        "  window.innerWidth = 1920; window.innerHeight = 1080;\n"
        "  const made = chart.createChart(dom.container(1700), { title: 'T', description: 'D', roving,\n"
        "    x: { kind: 'linear', domain: [2000, 2020], label: 'x' }, y: { kind: 'linear', domain: [0, 10], label: 'y' },\n"
        "    points: [{ id: 'm', x: 2010, y: 5, label: 'A' }] });\n"
        "  const svg = made.svg();\n"
        "  return { view: Number(svg.attrs.viewBox.split(' ')[2]), width: Number(svg.attrs.width), wide: svg.classList.contains('is-wide') };\n"
        "};\n"
        "process.stdout.write(JSON.stringify({ plot: draw('projector', true), other: draw('projector', false),\n"
        "  plain: draw('standard', false), scale: chart.figureScale() }));"
    )
    drawn = json.loads(_node("-e", script))
    assert drawn["plot"] == {"view": 1700, "width": 1700, "wide": True}, drawn
    assert drawn["other"] == {"view": 1000, "width": 1700, "wide": True}, drawn
    assert drawn["plain"] == {"view": 1700, "width": 1700, "wide": True}, drawn
