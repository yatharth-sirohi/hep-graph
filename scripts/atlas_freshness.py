#!/usr/bin/env python3
"""What in the Atlas has gone out of date, as of a given day.

    python scripts/atlas_freshness.py [--date YYYY-MM-DD]

Prints a Markdown report and exits 1 when something needs attention:

* every validator error as of that day (a status can stop matching its own timeline
  without anyone touching the record);
* every plan whose date has passed: a `planned` start or end the calendar has overtaken,
  so the record should say what happened, or what the new date is.

It also names, without failing, each physics plot whose newest point is over a year old,
and the running collaborations whose roster is read from a paper over three years old.
`.github/workflows/atlas-data.yml` runs it every morning and keeps one GitHub issue open
with the report. Standard library only.
"""
from __future__ import annotations

import argparse
import datetime as dt
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from hepgraph.atlas import load, schema, validate  # noqa: E402

STALE_PLOT_DAYS = 365


def overdue_plans(atlas: load.Atlas, day: dt.date) -> list[tuple[str, str]]:
    """(entity id, sentence) for each planned date that is over, at its latest reading."""
    rows = []
    for entity_type, entity_id, record in atlas.iter_entities():
        for interval in record.get('intervals') or []:
            for end in ('start', 'end'):
                date = interval.get(end)
                if not isinstance(date, dict) or not date.get('planned'):
                    continue
                parsed = schema.try_parse_date(date)
                if parsed is not None and parsed.hi() < day:
                    what = 'start' if end == 'start' else 'end'
                    label = f' ({interval["label"]})' if interval.get('label') else ''
                    rows.append((entity_id, f'the planned {what} of its `{interval.get("status")}` interval{label} was {date.get("latest") or date["date"]}'))
    return sorted(rows)


def stale_plots(atlas: load.Atlas, day: dt.date) -> list[str]:
    """Plots whose newest measured point is over a year old: the exclusion plot from its limit
    files, and every published plot of measurement files (A33; averages and predictions do not
    count as something new from an experiment)."""
    newest: dict[str, tuple[str, str]] = {}
    for slug, row in atlas.limits.items():
        result = atlas.get(row.get('result_id') or '') or {}
        date = result.get('date') or {}
        date = date.get('value') if isinstance(date, dict) else date
        if date:
            newest[row['plot']] = max(newest.get(row['plot'], ('', '')), (str(date), row['label']))
    for record in atlas.measurements.values():
        plot, date = record.get('plot'), record.get('date')
        if record.get('role') == 'data' and date and (atlas.plots.get(plot) or {}).get('status') == 'published':
            newest[plot] = max(newest.get(plot, ('', '')), (str(date), record.get('label') or ''))
    return [f'`{plot}`: its newest point is {label}, {date}' for plot, (date, label) in sorted(newest.items())
            if (day - schema.try_parse_date(date).hi()).days > STALE_PLOT_DAYS]


def old_rosters(atlas: load.Atlas, day: dt.date) -> list[str]:
    """Collaborations still at work whose newest roster evidence is older than A19 calls current."""
    limit = day.replace(year=day.year - schema.PUBLICATION_CURRENT_MAX_YEARS, day=min(day.day, 28))
    return [collaboration_id.split(':', 1)[1] for collaboration_id, roster in sorted(atlas.memberships.items())
            if (atlas.get(collaboration_id) or {}).get('status') in ('active', 'commissioning', 'construction')
            and roster.get('as_of') and schema.hi(roster['as_of']) < limit]


def report(atlas: load.Atlas, day: dt.date) -> tuple[str, int]:
    errors = validate.errors(validate.validate_atlas(atlas, build_date=day.isoformat()))
    plans, plots, rosters = overdue_plans(atlas, day), stale_plots(atlas, day), old_rosters(atlas, day)
    lines = [f'Checked as of {day.isoformat()}: {len(errors)} validator error(s), {len(plans)} plan(s) whose date has passed.', '']
    if errors:
        lines += ['## Validator errors', '', *[f'- {finding}' for finding in errors], '']
    if plans:
        lines += ['## Plans whose date has passed', '', 'Find out what happened, and record it with its source, or record the new plan.', '',
                  *[f'- `{entity}`: {sentence}' for entity, sentence in plans], '']
    if plots or rosters:
        lines += ['## Worth a look', '']
    if plots:
        lines += ['No point added to these plots for over a year. Is there a newer one?', '', *[f'- {row}' for row in plots], '']
    if rosters:
        lines += [f'{len(rosters)} running collaboration(s) with a roster from a paper over three years old. Is there a newer paper? '
                  '(`python scripts/atlas_import.py openalex DOI`)', '', f'{", ".join(rosters)}', '']
    lines.append('To see this again: `python scripts/atlas_freshness.py`')
    return '\n'.join(lines), len(errors) + len(plans)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--date', default=dt.date.today().isoformat(), help='the day to check as of (default: today)')
    parser.add_argument('--data', type=Path, default=load.DATA_DIR)
    arguments = parser.parse_args(argv)
    text, count = report(load.load_atlas(arguments.data), dt.date.fromisoformat(arguments.date))
    print(text)
    return 1 if count else 0


if __name__ == '__main__':
    raise SystemExit(main())
