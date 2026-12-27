"""Unit checks for "Combine the W mass with shared uncertainties" (views/combine-model.js), A63.

  * data/atlas/models/combine.json: every number stands in its quote, and the validator says so
    when one does not; the bundle is the record;
  * the model, under `node --test` (tests/combine_model.test.mjs): hand-worked numbers, the
    published case, the controls' ends, the download rows.
"""
from __future__ import annotations

import copy
import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import load, models, pages

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
NODE = shutil.which("node")
JS = ROOT / "static" / "atlas" / "js"


@pytest.fixture(scope="module")
def atlas():
    return load.load_atlas(DATA)


def rules(atlas, record):
    return [(p[0], p[1]) for p in models._combine(record, atlas.measurements).problems]


@pytest.mark.skipif(not NODE, reason="node is not installed")
def test_the_model_under_node():
    run = subprocess.run([NODE, "--test", "tests/combine_model.test.mjs"], cwd=ROOT,
                         capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stdout[-4000:] + run.stderr[-2000:]


def test_the_file_is_clean_and_is_its_own_bundle(atlas):
    record = atlas.models["combine"]
    assert rules(atlas, record) == []
    bundle = models.build_bundles(atlas)["models/combine.json"]
    assert bundle == {**record, "version": ""}


@pytest.mark.parametrize("path, change, rule", [
    (("values", "cdf", "CT18", "value"), 80423.0, "model-quote"),
    (("values", "lep", "all", "error"), 23.0, "model-quote"),
    (("values", "atlas", "CT14", "quote"), "", "model-quote"),
    (("pdf_errors", "CT18", "atlas"), 100.0, "model-quote"),
    (("pdf_errors", "CT18", "locator"), "", "model-quote"),
    (("correlations", "CT18", "wplus_lhcb"), -1.4, "model-dimension"),
    (("correlations", "CT18", "read_from"), "text", "model-quote"),
    (("published", 0, "rows", "CT18", "chi2"), 51.0, "model-quote"),
    (("published", 0, "weights", "cdf", "values"), [1.0], "model-quote"),
    (("within_tevatron", "value"), 0.5, "model-dimension"),
    (("experiments", 0, "measurement"), "nothing#mw", "model-type"),
    (("unit",), "GeV", "model-type"),
])
def test_a_broken_file_is_refused(atlas, path, change, rule):
    record = copy.deepcopy(atlas.models["combine"])
    node = record
    for key in path[:-1]:
        node = node[key]
    node[path[-1]] = change
    assert rule in [r for r, _ in rules(atlas, record)]


def test_a_part_may_not_exceed_the_whole(atlas):
    record = copy.deepcopy(atlas.models["combine"])
    record["pdf_errors"]["CT18"].update(atlas=30.0, quote="CT18 14.9 13.4 30.0 12.2")
    assert ("model-dimension", ("pdf_errors", "CT18", "atlas")) in rules(atlas, record)


def test_the_one_chi_square_the_paper_cannot_mean(atlas):
    """LEP shares no error with the others, so adding it can raise chi-square by at most
    (80376 - mean without it)^2 / (33^2 + error^2).  Only ABMP16's printed pair breaks that."""
    published = {c["id"]: c["rows"] for c in atlas.models["combine"]["published"]}
    broken = []
    for pdf_set, without in published["no-lep"].items():
        most = (80376 - without["value"]) ** 2 / (33 ** 2 + without["error"] ** 2)
        if published["all"][pdf_set]["chi2"] - without["chi2"] > most + 1:  # printed to whole units
            broken.append(pdf_set)
    assert broken == ["ABMP16"] and published["all"]["ABMP16"]["note"]


def chance(chi2: float, ndof: int) -> float:
    """The chi-square probability in per cent, for the degrees of freedom the paper has."""
    half = chi2 / 2
    if ndof == 4:
        return 100 * math.exp(-half) * (1 + half)
    tail = math.erfc(math.sqrt(half))
    return 100 * (tail + (2 * math.sqrt(half / math.pi) * math.exp(-half) if ndof == 3 else 0))


def test_printed_probabilities_follow_from_the_printed_chi_squares(atlas):
    """Within the rounding of both, but for two rows, which say so in their note."""
    broken = {}
    for case in atlas.models["combine"]["published"]:
        for pdf_set, row in case["rows"].items():
            printed = row["quote"].split()[-1].rstrip("%")
            half = 0.5 * 10 ** -len(printed.partition(".")[2])
            step = 0.05 if "." in row["quote"].split()[-2] else 0.5
            most, least = (chance(max(0, row["chi2"] + d), len(case["experiments"]) - 1) for d in (-step, step))
            if not least - half <= row["p"] <= most + half:
                broken[case["id"], pdf_set] = row.get("note", "")
    assert set(broken) == {("all", "NNPDF3.1"), ("no-lep", "MMHT2014")}
    assert all("cannot both hold" in note for note in broken.values())


STATE_SCRIPT = r"""
const at = (path) => { window.location = new URL('http://atlas.test' + path); };
globalThis.window = { location: new URL('http://atlas.test/atlas/view/combine/w-mass?cw1=d0,lep&cw2=CT14&cw3=-0.2&cw4=1'),
  addEventListener: () => {}, history: { pushState: (s, t, url) => at(url), replaceState: (s, t, url) => at(url) } };
const state = await import(process.argv[1]);
state.init();
const opened = state.get().combineView;
state.patchQuietly({ combineView: { cw3: '0.3' } });
const written = window.location.search;
const linked = state.patchFromLink('/atlas/view/combine/w-mass?cw2=MSHT20').combineView;
state.navigate({ entity: { type: 'view', slug: 'design' } });
console.log(JSON.stringify({ opened, written, linked, left: [window.location.search, state.get().combineView] }));
"""


def test_the_page_is_registered_and_keeps_its_own_address_keys():
    built = pages.build_pages({}, {}, {})["pages"]
    assert built["view/combine/w-mass"][0] == "Combine the W mass with shared uncertainties"
    rows = (JS / "views" / "activity-rows.js").read_text(encoding="utf-8")
    assert rows.count("href: '/atlas/view/combine/w-mass'") == 1
    if NODE is None:
        pytest.skip("node is not installed")
    run = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", STATE_SCRIPT, (JS / "state.js").as_uri()],
                         capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr
    got = json.loads(run.stdout)
    assert got["opened"] == {"cw1": "d0,lep", "cw2": "CT14", "cw3": "-0.2", "cw4": "1"}
    assert got["written"] == "?cw3=0.3"
    assert got["linked"] == {"cw2": "MSHT20"}
    assert got["left"] == ["", None]
