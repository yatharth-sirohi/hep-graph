"""The shell scaffold tool, scripts/atlas_model_new.py, and the shells it started.

A draft must never pass the validator by accident; every size still to find is the literal
text EXAMPLE; a size the detector record holds goes in as `from_spec`; nothing is fetched.
"""
from __future__ import annotations

import copy
import datetime as dt
import importlib.util
import json
import socket
import urllib.request
from pathlib import Path

import pytest

from hepgraph.atlas import load, models, schema, validate

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
DAY = "2026-12-22"
# STAR was the sixth; it is now layered in full (tests/test_atlas_models.py, LAYERED_MODELS).
READY = ("sno", "miniboone", "news-g", "darksphere", "gargamelle")

_spec = importlib.util.spec_from_file_location("atlas_model_new", ROOT / "scripts" / "atlas_model_new.py")
tool = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(tool)


@pytest.fixture(scope="module")
def atlas():
    return load.load_atlas(DATA)


@pytest.fixture(scope="module")
def context(atlas):
    day = dt.date.fromisoformat(DAY)
    return validate._Context(atlas=atlas, build_date=day, raw=validate._read_raw(Path(atlas.root)),
                             selection=DAY[:7])


def errors(atlas, context, record):
    saved = atlas.models
    atlas.models = {record["slug"]: record}
    try:
        return [(f.rule, f.pointer) for f in models.check(context) if f.level == "error"]
    finally:
        atlas.models = saved


def detector(atlas, slug):
    return json.loads((DATA / "detectors" / f"{slug}.json").read_text(encoding="utf-8"))


def test_every_template_has_a_shape_the_format_knows():
    assert set(tool.TEMPLATES) == set(schema.MODEL_TEMPLATES)
    for template, options in tool.TEMPLATES.items():
        for name, choice in options.items():
            assert choice["role"] in schema.MODEL_ROLES, (template, name)
            for item in choice["sizes"]:
                assert item["dim"] in schema.MODEL_SHAPES[choice["shape"]], (template, name, item)
                for key in filter(None, (item["key"] or "").split("|")):
                    # A key the schema does not know could never be written into the record.
                    assert ("count" if item["count"] else "length") in schema.SPEC_KEY_DIMENSIONS[key], key


@pytest.mark.parametrize("template,shape", [(t, s) for t, o in tool.TEMPLATES.items() for s in o])
def test_a_draft_with_nothing_found_says_what_to_find_and_is_refused(atlas, context, template, shape):
    bare = {**detector(atlas, "cms"), "specs": {}}
    record, lines = tool.build("cms", template, bare, shape)
    sizes = tool.TEMPLATES[template][shape]["sizes"]
    dims = record["layers"][0]["dims"]
    assert [dims[s["dim"]]["value"] for s in sizes] == ["EXAMPLE"] * len(sizes)
    text = "\n".join(lines)
    assert f"SIZES TO FIND ({len(sizes)})" in text
    for item in sizes:
        assert f"  {item['dim']}: {item['what']}" in text
    found = errors(atlas, context, record)
    assert "model-example" in {rule for rule, _ in found}
    for item in sizes:  # each size by itself is refused, not only the draft as a whole
        where = f"layers/0/dims/{item['dim']}/value"
        assert any(where in pointer for rule, pointer in found if rule == "model-example"), (where, found)


def test_a_draft_with_every_size_is_still_refused(atlas, context):
    record, lines = tool.build("star", "collider-barrel", detector(atlas, "star"))
    assert record["layers"][0]["dims"] == {"d_out": {"from_spec": "diameter"}, "length": {"from_spec": "length"}}
    assert "No size is missing" in "\n".join(lines)
    assert "model-example" in {rule for rule, _ in errors(atlas, context, record)}
    # ... and nothing but the two sentences left to write stops it.
    half = copy.deepcopy(record)
    half["configuration"]["text"] = "Written."
    assert [rule for rule, _ in errors(atlas, context, half)] == ["model-example"]  # `what` alone
    other = copy.deepcopy(record)
    other["layers"][0]["what"] = "Written."
    assert [rule for rule, _ in errors(atlas, context, other)] == ["model-example"]  # the configuration
    done = copy.deepcopy(half)
    done["layers"][0]["what"] = "Written."
    assert errors(atlas, context, done) == []


@pytest.mark.parametrize("quantity", [
    {"value": 3, "unit": "m", "dimension": "mass"},        # not a length
    {"value": 3, "unit": "furlong", "dimension": "length"},  # cannot be converted
    {"value": "tall", "unit": "m", "dimension": "length"},  # no number
    {"value": 0, "unit": "m", "dimension": "length"},       # cannot be drawn
])
def test_a_spec_that_cannot_be_used_is_not_used(atlas, quantity):
    record = {**detector(atlas, "cms"), "specs": {"tank_diameter": quantity}}
    draft, lines = tool.build("cms", "water-tank", record)
    assert draft["layers"][0]["dims"]["d_in"]["value"] == "EXAMPLE"
    assert "specs.tank_diameter exists but cannot be used" in "\n".join(lines)


def test_the_argon_volume_the_record_knows_is_taken(atlas):
    size = {"value": 5, "unit": "m", "dimension": "length"}
    record = {"specs": {f"active_{k}": size for k in ("width", "height", "length")}}
    draft, _ = tool.build("x", "lar-box", record)
    assert draft["layers"][0]["name"] == "Liquid-argon active volume"
    assert tool.build("x", "lar-box", {"specs": {}})[0]["layers"][0]["name"] == "Cryostat"


def test_an_inner_volume_is_not_sent_to_the_whole_detector_keys():
    """`diameter` and `length` on a record are read as the detector's size, so the tool says so."""
    bare = {"specs": {}}
    record, lines = tool.build("x", "collider-barrel", bare)
    assert "for the whole detector only" in "\n".join(lines)
    assert all("not on the record" in node["note"] for node in record["layers"][0]["dims"].values())
    record, lines = tool.build("x", "xenon-cylinder", bare)  # `tpc_*` name their volume
    assert "whole detector only" not in "\n".join(lines) + json.dumps(record)


def test_the_reading_list_never_offers_a_forbidden_site(capsys):
    assert tool.main(["star", "--template", "collider-barrel"]) == 0
    text = capsys.readouterr().err
    assert "src:heavy-ions-star-detector-overview-inspire" in text  # the record does cite it ...
    assert "inspirehep.net/" not in text                            # ... and the address is not offered


def test_the_command_writes_offline_and_refuses(tmp_path, monkeypatch, capsys):
    def offline(*args, **kwargs):
        raise AssertionError("the scaffold tool must not use the network")

    monkeypatch.setattr(socket.socket, "connect", offline)
    monkeypatch.setattr(urllib.request, "urlopen", offline)
    out = tmp_path / "xenon100.json"
    args = ["xenon100", "--template", "xenon-cylinder", "--out", str(out)]
    before = tool.main(args)
    text = capsys.readouterr().err
    assert before == 0 and "READ FIRST" in text and "arxiv.org/abs/1107.2155" in text
    assert json.loads(out.read_text(encoding="utf-8"))["level"] == "shell"
    assert tool.main(args) == 2 and "--force" in capsys.readouterr().err  # no silent overwrite
    assert tool.main(args + ["--force"]) == 0
    for slug in ("homestake", "muon-g-2"):
        assert tool.main([slug, "--template", "plane-stack"]) == 2
    assert tool.main(["no-such-detector", "--template", "water-tank"]) == 2


@pytest.mark.parametrize("slug", READY)
def test_the_ready_shells_validate_from_sourced_specs(atlas, context, slug):
    record = atlas.models[slug]
    assert errors(atlas, context, record) == []
    specs = atlas.get(f"detector:{slug}")["specs"]
    assert record["level"] == "shell" and len(record["layers"]) == 1
    for node in record["layers"][0]["dims"].values():
        quantity = specs[node["from_spec"]]  # no size is copied into a ready shell
        assert quantity["quote"] and quantity["sources"]
        assert set(quantity["sources"]) <= set(record["configuration"]["sources"])
    bundle = models.resolve(record, atlas.get(f"detector:{slug}"))
    assert bundle["layers"][0]["ghost"] is False


@pytest.mark.parametrize("slug", ("kloe", "xenon100"))
def test_the_two_playbook_trials_validate_and_name_their_volume(atlas, context, slug):
    record = atlas.models[slug]
    assert errors(atlas, context, record) == []
    assert record["level"] == "shell" and record["layers"][0]["name"] != "Whole detector"
    # An inner volume never fills the keys that Compare and the line-up read as the detector's size.
    specs = atlas.get(f"detector:{slug}").get("specs") or {}
    assert not set(specs) & set(tool.OUTER_KEYS)
    assert models.resolve(record, atlas.get(f"detector:{slug}"))["layers"][0]["ghost"] is False
