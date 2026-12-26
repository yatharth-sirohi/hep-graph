"""The detectors' sourced sizes reach Compare and the detector line-up (plots 5.3, 5.4).

Run against the committed bundle, with a few records from the research branches
(`tests/fixtures/detector_sizes`) laid over it, stripped as the build strips them.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from atlas_records import whole_atlas

from hepgraph.atlas import schema
from hepgraph.atlas.build import Stripper

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "atlas"
VIEWS = ROOT / "static" / "atlas" / "js" / "views"
GENERATED = ROOT / "static" / "atlas" / "generated"
FIXTURES = Path(__file__).parent / "fixtures" / "detector_sizes"
NODE = shutil.which("node")

pytestmark = pytest.mark.skipif(NODE is None, reason="node is not installed")

FLAGSHIPS = ("atlas", "cms", "alice", "lhcb", "super-kamiokande", "juno", "dune-far-detector-1", "lz",
             "nova-far-detector", "icecube", "katrin", "pierre-auger-observatory",
             "hyper-kamiokande", "xenonnt")
# Strings in ice and an array on the ground have none of the line-up's shapes.
NO_SHAPE = {"icecube", "pierre-auger-observatory"}
MODEL_SPEC_KEYS = {
    "length", "diameter", "width", "height", "solenoid_field", "toroid_field", "magnetic_field",
    "tank_diameter", "tank_height", "inner_detector_diameter", "inner_detector_height", "pmt_count",
    "central_detector_diameter", "cryostat_length", "cryostat_width", "cryostat_height", "active_length",
    "active_width", "active_height", "drift_length", "tpc_diameter", "tpc_height", "module_count",
    "string_count", "string_spacing", "depth_min", "depth_max", "sensor_count", "area", "station_count",
    "station_spacing", "main_spectrometer_length", "main_spectrometer_diameter",
}
# Technical design reports that were on file with an INSPIRE link before this work.
OLD_INSPIRE_DOCUMENTS = {
    f"document:{name}" for name in (
        "cms-ecal-tdr-1997", "atlas-lar-calorimeter-tdr-1996", "cms-phase2-muon-tdr-2017",
        "atlas-inner-detector-tdr-1997", "atlas-technical-proposal-1994", "cms-tracker-tdr-1998",
        "cms-phase2-tracker-tdr-2017", "cms-detector-paper-jinst-2008", "cms-technical-proposal-1994",
        "cms-phase2-mip-timing-detector-tdr-2019", "atlas-tile-calorimeter-tdr-1996",
        "cms-phase2-endcap-calorimeter-tdr-2017", "cms-hcal-tdr-1997", "atlas-itk-strip-tdr-2017")
}

SCRIPT = r"""
import fs from 'node:fs';
const views = process.argv[1];
const { atlas, provenance, sources, slugs } = JSON.parse(fs.readFileSync(0, 'utf8'));
const lineup = await import(`${views}/scale-detectors.js`);
const rows = await import(`${views}/compare-rows.js`);
const built = lineup.buildLineup(atlas);
const experiments = slugs.map((slug) => atlas.experiments[`experiment:${slug}`]);
const model = rows.buildComparison({ atlas, results: new Map(), timelineState: { year: 2026 } }, experiments);
rows.attachSources(model, provenance, sources);
console.log(JSON.stringify({
  drawn: built.drawn.map((e) => ({ id: e.id, shape: e.shape, part: e.part, width: e.width.key, height: e.height.key, w: e.width.metres, h: e.height.metres })),
  skipped: built.skipped,
  size: model.rows.find((row) => row.key === 'size'),
  order: model.rows.map((row) => row.key),
  csv: rows.comparisonCsv(model, { dataVersion: 'x', accessed: '2026-12-22' }),
  urls: model.sourceList.map((s) => s.url),
}));
"""


def _read(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def _bundle(with_fixtures: bool) -> dict:
    atlas = whole_atlas(GENERATED)
    provenance = _read(GENERATED / "provenance.json")
    sources = _read(GENERATED / "sources.json")
    if with_fixtures:
        stripper = Stripper()
        for path in sorted((FIXTURES / "detectors").glob("*.json")):
            record = _read(path)
            atlas["detectors"][record["id"]]["specs"] = stripper.strip(record["specs"], record["id"], "/specs")
        for entity_id, pointers in stripper.provenance.items():
            provenance.setdefault(entity_id, {}).update(pointers)
        for path in (FIXTURES / "sources").glob("*.json"):
            record = _read(path)
            sources[record["id"]] = record
    return {"atlas": atlas, "provenance": provenance, "sources": sources}


def _run(bundle: dict, *slugs: str) -> dict:
    result = subprocess.run(
        [NODE, "--no-warnings", "--input-type=module", "-e", SCRIPT, str(VIEWS)],
        input=json.dumps({**bundle, "slugs": slugs}), capture_output=True, text=True, check=False, timeout=120,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


@pytest.fixture(scope="module")
def real() -> dict:
    return _run(_bundle(False), "cms", "super-kamiokande")


@pytest.fixture(scope="module")
def sized() -> dict:
    return _run(_bundle(True), "xmass", "cosine-100", "chooz", "clas")


def test_compare_shows_detector_size(real: dict) -> None:
    assert real["order"][1:4] == ["size", "mass", "depth"], "what a reader compares first"
    for cell, slug, keys in zip(real["size"]["cells"], ("cms", "super-kamiokande"),
                                (("length", "diameter"), ("tank_diameter", "tank_height"))):
        specs = _read(DATA / "detectors" / f"{slug}.json")["specs"]
        lines = {line["claims"][0]["pointer"]: line for line in cell["lines"]}
        for key in keys:
            line = lines[f"/specs/{key}"]
            assert line["text"].endswith(specs[key]["display"].lstrip("~"))
            assert line["markers"], f"{slug} {key} has no source marker"
            for source_id in specs[key]["sources"]:
                url = _read(DATA / "sources" / f"{source_id.split(':')[1]}.json")["url"]
                size_row = next(row for row in real["csv"].splitlines() if row.startswith("Detector size,"))
                assert url in size_row
        assert not any(key in lines for key in ("/specs/inner_detector_diameter", "/specs/drift_length"))


def test_compare_says_what_a_size_was_measured_on_once_and_in_the_csv(sized: dict) -> None:
    xmass, cosine, chooz, _clas = [cell["lines"] for cell in sized["size"]["cells"]]
    assert [line["text"] for line in xmass] == ["10 m", "10.5 m"]
    assert [line["detail"] for line in xmass] == [None, "Water tank of the outer detector."]
    assert any("skeleton that supports the shield" in (line["detail"] or "") for line in cosine)
    assert all(line["markers"] for line in xmass + cosine + chooz)
    assert "[Water tank of the outer detector.]" in sized["csv"]


def test_lineup_draws_every_detector_with_two_outer_sizes(sized: dict) -> None:
    drawn = {entry["id"].split(":")[1]: entry for entry in sized["drawn"]}
    shape = lambda slug: (drawn[slug]["shape"], drawn[slug]["width"], drawn[slug]["height"])  # noqa: E731
    assert shape("xmass") == ("cylinder-v", "tank_diameter", "tank_height")
    assert shape("cosine-100") == ("box", "length", "height")
    assert shape("chooz-detector") == ("cylinder-v", "central_detector_diameter", "tank_height")
    assert shape("aleph") == ("cylinder-h", "length", "diameter")
    assert (drawn["cosine-100"]["w"], drawn["cosine-100"]["h"]) == (3.0, 2.7)  # centimetres on the record


def test_lineup_takes_the_outer_tank_or_cryostat_over_the_vessel_inside(sized: dict) -> None:
    drawn = {entry["id"].split(":")[1]: entry for entry in sized["drawn"]}
    shape = lambda slug: (drawn[slug]["shape"], drawn[slug]["width"], drawn[slug]["height"])  # noqa: E731
    assert shape("juno") == ("cylinder-v", "tank_diameter", "tank_height")
    assert shape("dune-far-detector-1") == ("box", "length", "height")
    assert shape("kamland") == ("sphere", "central_detector_diameter", "central_detector_diameter")


def test_a_distance_recorded_as_length_is_not_the_size(sized: dict) -> None:
    assert "mainz-neutrino-mass-detector" not in {entry["id"].split(":")[1] for entry in sized["drawn"]}
    csv = _run(_bundle(True), "mainz-neutrino-mass")["csv"]
    row = next(line for line in csv.splitlines() if line.startswith("Detector size,"))
    assert "Diameter: 1 m" in row and "source to detector" not in row


def test_lineup_leaves_out_inner_volumes_and_single_sizes_and_says_why(sized: dict) -> None:
    drawn = {entry["id"] for entry in sized["drawn"]}
    why = {row["id"].split(":")[1]: row["why"] for row in sized["skipped"]}
    assert why["xenon10"] == "inner"  # a time projection chamber is not the detector
    assert why["ardm"] == "one"  # a shield's height alone
    assert why["clas"] == "one"  # 10 m across; its 5 m torus magnet is a part, not its size
    assert not drawn & {row["id"] for row in sized["skipped"]}
    total = len(_read(GENERATED / "atlas.json")["detectors"])
    assert len(drawn) + len(sized["skipped"]) + 1 == total  # IceCube has its own panel


def test_lineup_gained_the_flagships(real: dict) -> None:
    drawn = {entry["id"].split(":")[1] for entry in real["drawn"]}
    assert set(FLAGSHIPS) - NO_SHAPE <= drawn


def _models() -> list[dict]:
    records = [_read(path) for path in sorted((DATA / "models").glob("*.json"))]
    return [r for r in records if r["type"] == "detector_model"]  # not the shaft ride's waypoints


def _walk_sources(value):
    if isinstance(value, dict):
        yield from (s for s in value.get("sources", []) if isinstance(value.get("sources"), list))
        for item in value.values():
            yield from _walk_sources(item)
    elif isinstance(value, list):
        for item in value:
            yield from _walk_sources(item)


def test_model_outer_sizes_are_detector_specs() -> None:
    """A model's envelope takes a size from the detector record, or says what else it is."""
    for model in _models():
        detector = _read(DATA / "detectors" / f"{model['detector_id'].split(':')[1]}.json")
        for name, dim in ((model.get("envelope") or {}).get("dims") or {}).items():
            where = f"{model['slug']} envelope {name}"
            if "from_spec" not in dim:
                assert dim.get("note"), f"{where} is neither a detector spec nor explained"
                continue
            key = dim["from_spec"]
            spec = (detector.get("specs") or {}).get(key)
            assert key in MODEL_SPEC_KEYS and key in schema.SPEC_KEY_DIMENSIONS, where
            assert spec and spec.get("sources") and (spec.get("quote") or spec.get("note")), where


def test_model_papers_are_documents() -> None:
    documents = [_read(path) for path in (DATA / "documents").glob("*.json")]
    for model in _models():
        own = [d for d in documents if model["detector_id"] in d.get("owner_ids", [])]
        for source_id in set(_walk_sources(model)):
            source = _read(DATA / "sources" / f"{source_id.split(':')[1]}.json")
            if source.get("source_type") not in ("detector_paper", "design_report"):
                continue
            ref = {(k, v) for k, v in (source.get("reference") or {}).items() if k in ("doi", "arxiv")}
            assert any(d.get("source_id") == source_id or ref & set((d.get("reference") or {}).items())
                       for d in own), f"{model['slug']}: {source_id} is no document of {model['detector_id']}"


def test_document_links_avoid_inspire() -> None:
    for path in (DATA / "documents").glob("*.json"):
        record = _read(path)
        if record["id"] not in OLD_INSPIRE_DOCUMENTS:
            assert "inspirehep.net" not in (record.get("reference") or {}).get("url", ""), record["id"]


def test_a_shields_size_is_named_as_the_shields_in_the_line_up(real: dict) -> None:
    """Backlog 1.14: COSINE-100 and PandaX-I were drawn as boxes with no word about the shield."""
    parts = {entry["id"]: entry["part"] for entry in real["drawn"]}
    assert parts["detector:cosine-100"] == "shield frame"
    assert parts["detector:pandax-i"] == "passive shield"
    # A bracket that says something else does not become the name of a part.
    assert parts.get("detector:alice") != "height/width"


def test_atlas_length_follows_the_detector_paper_on_the_card_and_in_the_model() -> None:
    """The card said 46 m (web pages) beside a model drawn to the detector paper's 44 m."""
    record = _read(DATA / "detectors" / "atlas.json")
    length = record["specs"]["length"]
    model = _read(DATA / "models" / "atlas.json")
    drawn = model["envelope"]["dims"]["length"]
    assert (length["value"], length["quote"], length["sources"]) == (drawn["value"], drawn["quote"], drawn["sources"])
    assert length["display"] == "44 m" and "44 metres" in record["summary"]["plain"]
    assert "46 m" in length["note"]  # the second published value stays noted


# Models that draw a whole detector or its outer structure with a width or height that stands
# in for the outline (the record's model notes each say it is not the size of the detector), so
# the line-up must not draw it.
STAND_IN_WIDTHS = {"clas12", "compass", "ktev", "na61-shine", "na62", "seaquest"}
SOLIDS = {"box", "tube", "vessel"}


def _outlined() -> dict[str, str]:
    """slug -> `draws`, for every model that outlines a detector or its outer structure as a solid."""
    out = {}
    for path in (DATA / "models").glob("*.json"):
        model = _read(path)
        if model.get("draws") in ("whole", "outer_structure") and {l["shape"] for l in model["layers"]} <= SOLIDS:
            out[path.stem] = model["draws"]
    return out


def test_lineup_draws_every_detector_whose_outline_is_sized(real: dict) -> None:
    drawn = {entry["id"].split(":")[1]: entry for entry in real["drawn"]}
    outlined = _outlined()
    assert len(outlined) > 40
    assert sorted(set(outlined) - set(drawn) - STAND_IN_WIDTHS) == []
    assert not STAND_IN_WIDTHS & set(drawn), "a stand-in width is not the size of the detector"


def test_lineup_says_what_an_outer_structure_size_is_of(real: dict) -> None:
    drawn = {entry["id"].split(":")[1]: entry for entry in real["drawn"]}
    rostered = {"katrin", "lz"}  # their ROSTER rows name the part themselves
    assert [s for s, draws in sorted(_outlined().items())
            if draws == "outer_structure" and s in drawn and s not in rostered and not drawn[s]["part"]] == []
    assert drawn["belle"]["part"] == "barrel iron yoke"
    assert drawn["juno-tao-detector"]["part"] == "central detector"
    assert drawn["cuore"]["shape"] == "cylinder-v"
    for slug in ("bicep3", "darkside-lowmass"):  # round cryostats, recorded by their diameter
        assert (drawn[slug]["shape"], drawn[slug]["width"]) == ("cylinder-v", "cryostat_width")


def test_a_derived_size_says_so_and_matches_the_models_radius() -> None:
    for slug, key, dim, factor in (("sphenix", "diameter", "r_out", 2), ("stcf", "diameter", "r_out", 2),
                                   ("sld", "length", "half_length", 2), ("epic", "diameter", "r_out", 2),
                                   ("double-chooz", "tank_diameter", "r_out", 2), ("ardm", "diameter", "r_out", 2)):
        spec = _read(DATA / "detectors" / f"{slug}.json")["specs"][key]
        source = _read(DATA / "models" / f"{slug}.json")["layers"][0]["dims"][dim]
        assert spec["confidence"] == "derived" and spec["note"].startswith("Derived:"), slug
        assert spec["value"] == pytest.approx(factor * source["value"]) and spec["unit"] == source["unit"], slug


def test_a_mass_named_in_the_plain_sentence_is_a_sourced_mass_of_the_record() -> None:
    """A second figure beside the sourced one (CMS: 14 000 t against 12 500 t) reads as
    two masses for one detector."""
    tonnes = {"t": 1.0, "kt": 1000.0}
    wrong = []
    for path in sorted((Path(__file__).resolve().parent.parent / "data" / "atlas" / "detectors").glob("*.json")):
        record = json.loads(path.read_text(encoding="utf-8"))
        masses = [v["value"] * tonnes[v["unit"]] for k, v in (record.get("specs") or {}).items()
                  if k.endswith("mass") and isinstance(v, dict) and v.get("unit") in tonnes]
        for text in re.findall(r"(\d[\d, .\u00a0\u202f]*)[- ](?:tonne|ton)", record.get("summary", {}).get("plain", "")):
            said = float(re.sub(r"[, \u00a0\u202f]", "", text))
            if masses and not any(abs(said - m) <= 0.02 * m for m in masses):
                wrong.append((path.stem, text, masses))
    assert not wrong
