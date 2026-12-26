"""The pages of published checkpoints, /atlas/view/discovery/{top,oscillation}: their words for the
numbers, their address and their registration. The data files have tests of their own
(test_atlas_discovery_top.py, test_atlas_discovery_oscillation.py)."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
FILES = {key: json.loads((DATA / "models" / f"discovery-{key}.json").read_text(encoding="utf-8"))
         for key in ("top", "oscillation")}


def node(script: str, payload=None):
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run([NODE, "--no-warnings", "--input-type=module", "-e", script, JS.as_uri()],
                         input=json.dumps(payload), capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout)


WORDS = r"""
import fs from 'node:fs';
const m = await import(`${process.argv[1]}/views/discovery-published-model.js`);
const files = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = { steps: [undefined, 0, 3, 99, 'x', 2.5].map((v) => m.stepOf(v, 8)), rows: {}, chance: [0.0026, 1e-6, 2e-6].map(m.chanceText) };
for (const [key, file] of Object.entries(files)) {
  for (const stage of file.stages) {
    out.rows[stage.id] = {
      sigma: m.sigmaText(stage), data: m.dataText(stage), note: m.readerNote(stage.note), assumed: m.assumedMass(stage), quotes: m.quotesOf(stage),
      mass: stage.mass_gev ? m.valueText(stage.mass_gev) : null,
      rate: stage.cross_section_pb ? m.valueText(stage.cross_section_pb) : null,
      measured: (stage.measured ?? []).map(m.valueText), total: stage.mass_gev ? m.totalError(stage.mass_gev) : null,
    };
  }
}
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def words() -> dict:
    return node(WORDS, FILES)


def test_the_checkpoint_of_the_address(words: dict) -> None:
    assert words["steps"] == [1, 1, 3, 8, 1, 1]


def test_each_number_is_worded_as_its_paper_prints_it(words: dict) -> None:
    rows = words["rows"]
    assert rows["cdf-1994"]["mass"] == "174 ± 10 +13 −12"
    assert rows["cdf-1994"]["rate"] == "13.9 +6.1 −4.8"
    assert rows["tevatron-2013-rate"]["rate"] == "7.60 ± 0.41"
    assert rows["kamiokande-ratio"]["measured"] == ["0.60 +0.06 −0.05"]
    assert rows["sk-414d"]["measured"] == ["−0.313 ± 0.055 ± 0.01"]
    assert rows["sno-2001"]["measured"][0] == "1.75 ± 0.07 +0.12 −0.11 ± 0.05"
    assert rows["cdf-1994"]["total"]["plus"] == pytest.approx((10**2 + 13**2) ** 0.5)
    assert words["chance"] == ["0.26%", "1 × 10⁻⁶", "2 × 10⁻⁶"]


def test_a_significance_is_the_papers_and_a_bound_keeps_more_than(words: dict) -> None:
    rows = words["rows"]
    for file in FILES.values():
        for stage in file["stages"]:
            said = rows[stage["id"]]["sigma"]
            if "sigma" not in stage:
                assert said == "none stated", stage["id"]
                continue
            assert said.startswith("more than ") == bool(stage.get("more_than")), stage["id"]
            assert float(said.removeprefix("more than ").removesuffix(" σ")) == stage["sigma"]
    assert rows["sk-535d"]["sigma"] == "more than 6 σ" and rows["d0-1997-mass"]["sigma"] == "none stated"


def test_data_notes_and_quotes(words: dict) -> None:
    rows = words["rows"]
    assert rows["d0-1995"]["data"] == "about 50 pb⁻¹"
    assert rows["tevatron-2013-rate"]["data"] == "up to 8.8 fb⁻¹"
    assert rows["sk-414d"]["data"] == "25.5 kt·yr, 414 days"
    assert rows["sk-414d"]["note"] == "Statistical only."
    assert "written on one line" not in json.dumps([row["note"] for row in rows.values()])
    # Every quoted sentence of a checkpoint reaches "Inputs and method", each with its place.
    for file in FILES.values():
        for stage in file["stages"]:
            quotes = rows[stage["id"]]["quotes"]
            got = {q["quote"] for q in quotes}
            want = {v for k, v in stage.items() if k.endswith("quote")}
            want |= {row["quote"] for row in stage.get("measured", [])}
            assert want <= got and all(q["locator"] for q in quotes), stage["id"]


def test_a_rate_names_the_mass_it_was_worked_out_for(words: dict) -> None:
    assumed = {key: row["assumed"] for key, row in words["rows"].items() if row["assumed"]}
    assert assumed == {"d0-1997-rate": "for a mass of 173.3 GeV", "cdf-2001": "for a mass of 175 GeV",
                       "tevatron-2013-rate": "for a mass of 172.5 GeV"}


def test_the_pages_are_registered_built_and_found() -> None:
    from hepgraph.atlas.build import build

    built = build(DATA, ROOT / "static" / "atlas" / "generated", check=True).files
    pages = json.loads(built["pages.json"])["pages"]
    assert pages["view/discovery/top"][0] == "Watch a discovery grow: the top quark"
    assert pages["view/discovery/oscillation"][0] == "Watch a discovery grow: neutrino oscillation"
    for key, file in FILES.items():
        assert json.loads(built[f"models/discovery-{key}.json"])["stages"] == file["stages"]
    registry = (JS / "views" / "registry.js").read_text(encoding="utf-8")
    assert "id: 'view:discovery/top'" in registry and "id: 'view:discovery/oscillation'" in registry


def test_a_published_page_is_not_stamped_as_made_up() -> None:
    assert node(r"""
const { warningFor } = await import(`${process.argv[1]}/research/kit-warning.js`);
console.log(JSON.stringify(['higgs', 'top', 'oscillation']
  .map((key) => warningFor({ parts: ['view', 'discovery', key], query: '' }) !== '')));
""") == [True, False, False]


def test_the_address_keeps_the_checkpoint() -> None:
    assert node(r"""
const at = (path) => { window.location = new URL('http://atlas.test' + path); };
globalThis.window = { location: new URL('http://atlas.test/atlas/view/discovery/top?dc=3'), addEventListener: () => {},
  history: { pushState: (s, t, url) => at(url), replaceState: (s, t, url) => at(url) } };
const state = await import(`${process.argv[1]}/state.js`);
state.init();
const opened = state.get().discovery;
state.patchQuietly({ discovery: { step: 5 } });
const written = window.location.search;
const linked = state.patchFromLink('/atlas/view/discovery/top?dc=2').discovery;
state.navigate({ entity: { type: 'view', slug: 'discovery/oscillation' } });
console.log(JSON.stringify({ opened, written, linked, search: window.location.search, left: state.get().discovery }));
""") == {"opened": {"step": 3}, "written": "?dc=5", "linked": {"step": 2}, "search": "", "left": None}
