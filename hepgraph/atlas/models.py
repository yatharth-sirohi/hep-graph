"""Detector layer models (ontology amendment A32): `data/atlas/models/<detector-slug>.json`.

This is the stub the shared modules hook into; it does nothing until the layer format is
implemented.  `validate.py`, `build.py` and `pages.py` call the three functions below and
need no further change.  This module may import `schema` (and `load`), never `validate`,
`build` or `pages`: they import it.

The records are `atlas.models`, keyed by slug.  With no records, every function must
return nothing, so that the build writes no `models/` file at all.
"""
from __future__ import annotations


class ModelError(Exception):
    """A record the resolver cannot turn into a model; `build.py` reports it and fails."""

    def __init__(self, rule: str, pointer: str, message: str):
        super().__init__(f'{rule}: {pointer}: {message}')
        self.rule, self.pointer, self.message = rule, pointer, message


def check(ctx):
    """The validator's findings about `ctx.atlas.models`.

    `ctx` is the validator's context: `ctx.atlas`, `ctx.build_date`, `ctx.source(id)`,
    `ctx.finding(rule, path, tokens, message, level=, entity_id=)` and
    `ctx.provenance(path, tokens, node)`, the rules every sourced value obeys."""
    return ()


def build_bundles(atlas) -> dict[str, dict]:
    """Bundle path (`models/<slug>.json`, `models/index.json`) -> bundle.  Each bundle
    carries `'version': ''`, which the build fills in."""
    return {}


def pages(bundles: dict[str, dict]) -> dict[str, tuple[str, str]]:
    """Page path (`view/model/<slug>`) -> (title, description), from `build_bundles`."""
    return {}
