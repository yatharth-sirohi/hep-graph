"""Physics plots (ontology amendment A33): `data/atlas/plots/<plot>.json` (the definitions)
and `data/atlas/measurements/<slug>.json` (each paper's points).

This is the stub the shared modules hook into; it does nothing until the plot format is
implemented.  `validate.py`, `build.py` and `pages.py` call the three functions below and
need no further change.  This module may import `schema` (and `load`), never `validate`,
`build` or `pages`: they import it.

The records are `atlas.plots` and `atlas.measurements`, keyed by slug.  With no records,
every function must return nothing, so that the build writes no `plots/` file at all.
"""
from __future__ import annotations


def check(ctx):
    """The validator's findings about `ctx.atlas.plots` and `ctx.atlas.measurements`.

    `ctx` is the validator's context: `ctx.atlas`, `ctx.build_date`, `ctx.source(id)`,
    `ctx.finding(rule, path, tokens, message, level=, entity_id=)` and
    `ctx.provenance(path, tokens, node)`, the rules every sourced value obeys."""
    return ()


def build_bundles(ctx, *, drafts: bool = False) -> dict[str, dict]:
    """Bundle path (`plots/<plot>.json`, `plots/index.json`) -> bundle, from the build's
    context (`ctx.atlas`, `ctx.build_date`).  Each bundle carries `'version': ''`, which
    the build fills in.  Draft plots are written only when `drafts` is true; the build
    holds the size caps (`schema.PLOT_BUNDLE_MAX_BYTES`, `PLOT_INDEX_MAX_BYTES`)."""
    return {}


def pages(bundles: dict[str, dict]) -> dict[str, tuple[str, str]]:
    """Page path (`view/plot/<plot>[/<panel>]`) -> (title, description), from
    `build_bundles`."""
    return {}
