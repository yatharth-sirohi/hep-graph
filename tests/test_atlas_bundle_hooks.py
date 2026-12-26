"""The hooks the layer models (A32) and physics plots (A33) plug into.

`hepgraph/atlas/models.py` and `plots.py` own their rules and bundles; the shared loader,
validator, build and page list only call them. These checks hold that wiring, with the
modules' functions replaced by spies, so they keep their meaning whatever the modules do.
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

from hepgraph.atlas import build, load, models, plots, schema, validate

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "tests" / "fixtures" / "atlas_minimal"
DAY = "2026-12-22"
RECORDS = {"models": "demo-detector", "plots": "demo-plot", "measurements": "demo-2026-mixing"}


def write(root: Path, relative: str, value: object) -> None:
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    load.write_json(path, value)


@pytest.fixture
def data(tmp_path: Path) -> Path:
    """The fixture dataset plus one fake model, plot and measurement file."""
    root = tmp_path / "data"
    shutil.copytree(FIXTURE, root)
    for directory, slug in RECORDS.items():
        write(root, f"{directory}/{slug}.json", {"slug": slug})
    return root


@pytest.fixture
def spies(monkeypatch: pytest.MonkeyPatch) -> dict:
    """Stand-ins for the six functions the shared modules call."""
    calls: dict = {}

    def model_check(ctx):
        calls["models.check"] = sorted(ctx.atlas.models)
        yield ctx.finding("model-spy", "models/demo-detector.json", ("layers", 0), "a model finding")

    def plot_check(ctx):
        calls["plots.check"] = (sorted(ctx.atlas.plots), sorted(ctx.atlas.measurements))
        yield ctx.finding("plot-spy", "plots/demo-plot.json", (), "a plot finding", level="warning")

    def model_bundles(atlas):
        calls["models.build_bundles"] = sorted(atlas.models)
        return {"models/demo-detector.json": {"version": ""}, "models/index.json": {"version": ""}}

    def plot_bundles(ctx, *, drafts=False):
        calls["plots.build_bundles"] = (sorted(ctx.atlas.plots), drafts)
        return {"plots/demo-plot.json": {"version": ""}, "plots/index.json": {"version": ""}}

    def model_pages(bundles):
        calls["models.pages"] = sorted(bundles)
        return {"view/model/demo-detector": ("A model", "Its  description.")}

    def plot_pages(bundles):
        calls["plots.pages"] = sorted(bundles)
        return {"view/plot/demo-plot": ("A plot", "Its description.")}

    for module, name, function in (
            (models, "check", model_check), (models, "build_bundles", model_bundles),
            (models, "pages", model_pages), (plots, "check", plot_check),
            (plots, "build_bundles", plot_bundles), (plots, "pages", plot_pages)):
        monkeypatch.setattr(module, name, function)
    return calls


def test_the_loader_keeps_each_record_by_slug(data):
    atlas = load.load_atlas(data)
    assert not atlas.problems
    for directory, slug in RECORDS.items():
        assert list(getattr(atlas, directory)) == [slug]
    # They are not entities: the counts in manifest.json do not change.
    assert not set(RECORDS) & set(atlas.counts())


@pytest.mark.parametrize("directory", sorted(RECORDS))
def test_a_slug_that_is_not_the_file_name_is_refused(data, directory):
    write(data, f"{directory}/other.json", {"slug": "something-else"})
    atlas = load.load_atlas(data)
    assert [problem.path for problem in atlas.problems] == [f"{directory}/other.json"]


def test_the_validator_runs_both_checks(data, spies):
    findings = {finding.rule: finding for finding in
                validate.validate_atlas(load.load_atlas(data), build_date=DAY)}
    assert spies["models.check"] == ["demo-detector"]
    assert spies["plots.check"] == (["demo-plot"], ["demo-2026-mixing"])
    assert findings["model-spy"].level == "error" and findings["model-spy"].pointer == "/layers/0"
    assert findings["plot-spy"].level == "warning"


def test_the_validator_lends_its_provenance_rules(data, monkeypatch):
    def check(ctx):
        yield from ctx.provenance("models/demo-detector.json", ("envelope",),
                                  {"sources": ["src:nowhere"], "confidence": "derived"})

    monkeypatch.setattr(models, "check", check)
    rules = {(f.rule, f.pointer) for f in validate.validate_atlas(load.load_atlas(data), build_date=DAY)
             if f.path == "models/demo-detector.json"}
    assert rules == {("confidence-note-required", "/envelope/note"),
                     ("dangling-reference", "/envelope/sources/0")}


@pytest.mark.parametrize("sources", ["src:nowhere", {"src:nowhere": 1}, 5])
def test_sources_that_are_not_a_list_cite_nothing(data, monkeypatch, sources):
    def check(ctx):
        yield from ctx.provenance("models/demo-detector.json", ("envelope",), {"sources": sources})

    monkeypatch.setattr(models, "check", check)
    rules = [(f.rule, f.pointer) for f in validate.validate_atlas(load.load_atlas(data), build_date=DAY)
             if f.path == "models/demo-detector.json"]
    assert rules == [("sourced-value-without-sources", "/envelope/sources")]


@pytest.mark.parametrize("directory", sorted(RECORDS))
def test_a_source_cited_only_here_is_not_called_uncited(data, directory):
    source = json.loads(next((data / "sources").glob("*.json")).read_text(encoding="utf-8"))
    source.update(id="src:only-here", url="https://example.org/only-here", reference={})
    write(data, "sources/only-here.json", source)

    def uncited() -> set:
        return {finding.entity_id for finding in
                validate.validate_atlas(load.load_atlas(data), build_date=DAY)
                if finding.rule == "uncited-source"}

    assert "src:only-here" in uncited()
    slug = RECORDS[directory]
    write(data, f"{directory}/{slug}.json", {"slug": slug, "parts": [{"sources": ["src:only-here"]}]})
    assert "src:only-here" not in uncited()


def test_the_build_writes_what_the_modules_return(data, spies, tmp_path):
    result = build.build(data, tmp_path / "out", build_date=DAY)
    assert not result.errors
    assert spies["models.build_bundles"] == ["demo-detector"]
    assert spies["plots.build_bundles"] == (["demo-plot"], False)
    assert spies["models.pages"] == ["models/demo-detector.json", "models/index.json"]
    assert spies["plots.pages"] == ["plots/demo-plot.json", "plots/index.json"]
    for path in (*spies["models.pages"], *spies["plots.pages"]):
        assert path in result.manifest["bundles"]
        assert json.loads((tmp_path / "out" / path).read_text(encoding="utf-8"))["version"] == result.version
    pages = json.loads(result.files["pages.json"])["pages"]
    assert pages["view/model/demo-detector"] == ["A model", "Its description."]
    assert pages["view/plot/demo-plot"] == ["A plot", "Its description."]
    assert build.build(data, tmp_path / "out", build_date=DAY, check=True).ok


@pytest.mark.parametrize("module", [models, plots])
def test_the_data_version_covers_the_new_bundles(data, monkeypatch, tmp_path, module):
    def version(text: str) -> str:
        monkeypatch.setattr(module, "build_bundles",
                            lambda *args, **kwargs: {"new/bundle.json": {"text": text, "version": ""}})
        return build.build(data, tmp_path / text, build_date=DAY).version

    assert version("one") != version("two")


def test_without_records_the_build_writes_neither_directory(tmp_path):
    result = build.build(FIXTURE, tmp_path / "out", build_date=DAY)
    assert not [path for path in result.files if path.startswith(("models/", "plots/"))]


def test_drafts_reach_the_plot_builder_and_are_never_checked(data, spies, tmp_path, capsys):
    arguments = ["--data", str(data), "--out", str(tmp_path / "out"), "--build-date", DAY]
    assert build.main([*arguments, "--with-drafts"]) == 0
    assert spies["plots.build_bundles"] == (["demo-plot"], True)
    spies.clear()
    with pytest.raises(SystemExit) as refused:
        build.main([*arguments, "--with-drafts", "--check"])
    assert refused.value.code == 2
    assert "--with-drafts cannot be used with --check" in capsys.readouterr().err
    with pytest.raises(ValueError):
        build.build(data, tmp_path / "out", build_date=DAY, check=True, with_drafts=True)
    assert not spies


def test_a_model_that_cannot_be_resolved_fails_the_build(data, monkeypatch, tmp_path):
    def broken(atlas):
        raise models.ModelError("model-bound", "/layers/1", "no such face")

    monkeypatch.setattr(models, "build_bundles", broken)
    result = build.build(data, tmp_path / "out", build_date=DAY)
    assert result.errors == ["models: model-bound: /layers/1: no such face"]


@pytest.mark.parametrize("path, limit", [("plots/demo-plot.json", schema.PLOT_BUNDLE_MAX_BYTES),
                                         ("plots/index.json", schema.PLOT_INDEX_MAX_BYTES)])
def test_a_plot_bundle_over_its_size_limit_fails_the_build(data, monkeypatch, tmp_path, path, limit):
    monkeypatch.setattr(models, "build_bundles", lambda atlas: {})  # the fake model has no layers
    monkeypatch.setattr(plots, "build_bundles",
                        lambda ctx, *, drafts=False: {path: {"pad": "x" * limit, "version": ""}})
    result = build.build(data, tmp_path / "out", build_date=DAY)
    assert len(result.errors) == 1 and path in result.errors[0] and str(limit) in result.errors[0]


def test_the_new_spec_keys_are_lengths():
    for key in ("active_length", "active_width", "active_height", "tpc_diameter", "tpc_height",
                "station_spacing"):
        assert schema.SPEC_KEY_DIMENSIONS[key] == ("length",), key


def test_the_ontology_names_every_model_and_plot_term():
    text = (ROOT / "docs" / "HEP_ATLAS_ONTOLOGY.md").read_text(encoding="utf-8")
    amendments = text[text.index("**A32."):text.index("## 0. Ground rules")]
    assert "**A33." in amendments
    for term in (*schema.MODEL_TEMPLATES, *schema.MODEL_ROLES, *schema.MODEL_SHAPES,
                 *schema.PLOT_KINDS_HISTORY, *schema.PLOT_KINDS_PLANE, *schema.PLOT_TABLE_KINDS,
                 *schema.PLOT_CONVERSIONS):
        assert f"`{term}`" in amendments, term
    for keys in schema.MODEL_SHAPES.values():
        for key in keys:
            assert f"`{key}`" in amendments, key


def test_the_vocabulary_holds_what_the_papers_print():
    """The additions of decisions 14 and 15: the models module may not edit the schema."""
    allowed = {key for keys in schema.MODEL_SHAPES.values() for key in keys}
    for key in (*schema.MODEL_COUNT_DIMS, *schema.MODEL_AREA_DIMS, *schema.MODEL_ANGLE_DIMS,
                *schema.MODEL_REFERENCE_DIMS, *schema.MODEL_POSITION_DIMS,
                "half_length", "half_width", "half_height"):
        assert key in allowed, key
    assert "particle_id" in schema.MODEL_ROLES
    assert set(schema.MODEL_SHAPES["surface_units"]) == {"on", "count", "unit_d", "ring_radius"}
    assert schema.MODEL_LENGTH_UNITS["inch"] == 0.0254
    for unit in schema.UNITS["length"]:
        assert schema.MODEL_LENGTH_UNITS[unit] == schema.UNIT_SCALE["length"][unit]
    text = (ROOT / "docs" / "HEP_ATLAS_ONTOLOGY.md").read_text(encoding="utf-8")
    a32 = text[text.index("**A32."):text.index("**A33.")]
    for term in (*schema.MODEL_LENGTH_UNITS, "gap_axis", "face", "hole", "rests_on", "at",
                 "model-layered-thin", *schema.MODEL_SURFACE_FACES):
        assert f"`{term}`" in a32 or f"`{term}:" in a32, term


def test_no_name_is_defined_twice_in_a_module_of_the_atlas():
    """Each tool brought its own checks to models.py. A second `def` of one name silently replaces the first,
    and another tool's file is then read by the wrong rule."""
    import ast
    from collections import Counter
    folder = Path(__file__).resolve().parent.parent / "hepgraph" / "atlas"
    twice = {}
    for path in sorted(folder.glob("*.py")):
        names = Counter()
        for node in ast.parse(path.read_text(encoding="utf-8")).body:
            if isinstance(node, (ast.FunctionDef, ast.ClassDef)):
                names[node.name] += 1
            elif isinstance(node, ast.Assign):
                names.update(t.id for t in node.targets if isinstance(t, ast.Name))
        twice.update({(path.name, name): n for name, n in names.items() if n > 1})
    assert twice == {}
