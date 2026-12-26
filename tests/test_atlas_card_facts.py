"""The key numbers of the record cards (static/atlas/js/card-facts.js), run under Node on the
bundles as built from data/atlas: every record has its three to five facts, every sourced or
dated fact points at a claim that exists, and the counted ones agree with a second count.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from collections import Counter
from pathlib import Path

import pytest

from atlas_records import whole_atlas

from hepgraph.atlas.schema import SPEC_KEY_DIMENSIONS

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
CHECK = ROOT / "tests" / "card_facts_check.mjs"
NODE = shutil.which("node")
TYPES = ("facility", "site", "accelerator", "beamline", "experiment", "detector", "collaboration",
         "institution", "result", "document", "topic", "map")
# Spec keys that reach the schema with the models and plots work (amendment A33).
SIZE_KEYS = ("active_length", "active_width", "active_height", "tpc_diameter", "tpc_height",
             "station_spacing")
OPENS = {"experiments", "results", "detectors", "subsystems", "placements", "accelerators",
         "beamlines", "timeline", "documents", "chain", "institutions", "collaborations",
         "observables", "owners"}


def node(*args: str, stdin: str = "") -> dict:
    if NODE is None:
        pytest.skip("node is not installed")
    run = subprocess.run([NODE, str(CHECK), str(JS), *args], input=stdin,
                         capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout)


@pytest.fixture(scope="module")
def built(tmp_path_factory) -> dict:
    """The bundles the cards read, built from data/atlas into a temporary folder."""
    from hepgraph.atlas.build import build

    files = build(DATA, ROOT / "static" / "atlas" / "generated", check=True).files
    out = tmp_path_factory.mktemp("bundles")
    wanted = ("atlas.json", "details.json", "results.json", "documents.json", "institutions.json", "provenance.json")
    bundles = {}
    for name, content in files.items():
        if name in wanted or name.startswith(("people/", "memberships/")):
            text = content if isinstance(content, str) else content.decode("utf-8")
            (out / name).parent.mkdir(parents=True, exist_ok=True)
            (out / name).write_text(text, encoding="utf-8")
            bundles[name] = json.loads(text)
    bundles["atlas.json"] = whole_atlas(out)
    bundles["dir"] = out
    return bundles


@pytest.fixture(scope="module")
def cards(built) -> dict:
    return node(str(built["dir"]))


def records(bundle: dict) -> dict:
    bundle = bundle.get("institutions", bundle)
    return {key: value for key, value in bundle.items() if isinstance(value, dict) and "id" in value}


@pytest.fixture(scope="module")
def everything(built) -> dict:
    """Every record of the twelve types, by id."""
    atlas = built["atlas.json"]
    out: dict = {}
    for group in ("facilities", "sites", "accelerators", "beamlines", "experiments", "detectors",
                  "collaborations", "topics", "maps"):
        out.update(atlas[group])
    for name in ("results.json", "documents.json", "institutions.json"):
        out.update(records(built[name]))
    return out


def test_every_record_has_three_to_five_facts(built, cards, everything):
    assert sorted(cards["types"]) == sorted(TYPES)
    assert sum(len(rows) for rows in cards["types"].values()) == len(everything)
    wrong = {rid: [f["key"] for f in facts] for rows in cards["types"].values()
             for rid, facts in rows.items() if not 3 <= len(facts) <= 5}
    assert not wrong, list(wrong.items())[:20]


def test_every_fact_is_well_formed(cards):
    for rows in [*cards["types"].values(), cards["people"]]:
        for rid, facts in rows.items():
            keys = [f["key"] for f in facts]
            assert len(set(keys)) == len(keys), (rid, keys)
            for f in facts:
                assert f["kind"] in ("sourced", "date", "count", "derived"), (rid, f)
                assert f["figure"] and f["label"] and len(f["figure"]) <= 48, (rid, f)
                # Never a zero as a filler.
                assert not re.fullmatch(r"[≈]?0(\.0+)?", f["figure"]), (rid, f)
                assert f["kind"] != "derived" or f["detail"], (rid, f)
                assert f.get("opens") is None or (f["kind"] == "count" and f["opens"] in OPENS), (rid, f)
                note = f.get("note") or ""
                assert len(note) <= 40 and note.count("(") == note.count(")"), (rid, f)
                assert not note.startswith(("-", ",", ";")), (rid, f)


def test_every_sourced_or_dated_fact_has_its_claim(built, cards):
    claims = built["provenance.json"]
    claims = claims.get("claims", claims)
    missing = []
    for type_, rows in cards["types"].items():
        for rid, facts in rows.items():
            for f in facts:
                if f["kind"] not in ("sourced", "date"):
                    continue
                if type_ == "document" and f["kind"] == "date":
                    # A document's own date: no claim, so no pointer and no button.
                    assert not f.get("pointer") and f.get("mark") == "on the document", (rid, f)
                    continue
                pointer = f["pointer"]
                mine = claims.get(f.get("of") or rid, {})
                if not any(p == pointer or p.startswith(pointer + "/") for p in mine):
                    missing.append((rid, f["key"], f.get("of"), pointer))
    assert not missing, (len(missing), missing[:20])


def digits(text: str) -> str:
    return re.sub(r"[,\s\u2009\u202f]", "", text)


def test_sourced_figures_are_the_records_own_digits(cards, everything):
    wrong = []
    for rows in cards["types"].values():
        for rid, facts in rows.items():
            for f in facts:
                if f["kind"] not in ("sourced", "date") or not f.get("pointer"):
                    continue
                owner = everything[f.get("of") or rid]
                if f["pointer"] == "/coordinates":
                    # Printed to one decimal place.
                    c = owner["coordinates"]
                    lat, lon = abs(c["lat"]), abs(c["lon"])
                    mine = {"position": (lat, lon), "latitude": (lat,), "longitude": (lon,)}[f["key"]]
                    shown = [float(n) for n in re.findall(r"\d+\.\d", f["figure"])]
                    if len(shown) != len(mine) or any(abs(a - b) > 0.0501 for a, b in zip(shown, mine)):
                        wrong.append((rid, f["key"], f["figure"], mine))
                    continue
                else:
                    value = owner
                    for part in f["pointer"].strip("/").split("/"):
                        # A facility's depth is its primary site's, under the same name.
                        value = value[int(part)] if isinstance(value, list) else value[part]
                    own = json.dumps(value, ensure_ascii=False)
                for number in re.findall(r"\d(?:[\d.,\u2009\u202f]| (?=\d{3}))*", f["figure"]):
                    if digits(number).rstrip(".") not in digits(own):
                        wrong.append((rid, f["key"], f["figure"], own[:120]))
    assert not wrong, (len(wrong), wrong[:20])


TEN = ("facility:cern", "facility:snolab", "topic:dark-matter", "site:cern-point-1-atlas",
       "institution:aalto-university", "document:lz-tdr", "result:atlas-higgs-observation-2012",
       "collaboration:atlas", "experiment:dune", "map:cern")


def test_counts_of_ten_records_match_a_second_count(built, cards):
    atlas = built["atlas.json"]
    results = records(built["results.json"])
    documents = records(built["documents.json"])
    institutions = records(built["institutions.json"])

    def results_where(field: str, ids) -> set:
        return {r["id"] for r in results.values() if set(r.get(field) or []) & set(ids)}

    def family(tid: str) -> set:
        """A topic counts what is filed under its sub-topics too."""
        found = {tid}
        while True:
            more = {t["id"] for t in atlas["topics"].values() if t.get("parent_id") in found} - found
            if not more:
                return found
            found |= more

    def running(experiments) -> int:
        first, last = (2026 - 1950) * 12, (2026 - 1950) * 12 + 11  # any month of 2026
        return sum(any(a <= last and b >= first and s == "active" for a, b, s, _ in e["state_segments"])
                   for e in experiments)

    def expected(rid: str) -> dict:
        kind = rid.split(":")[0]
        if kind == "facility":
            r = atlas["facilities"][rid]
            experiments = [atlas["experiments"][i] for i in r["experiment_ids"]]
            return {"experiments": len(experiments), "running": running(experiments),
                    "results": len(results_where("facility_ids", [rid])),
                    "accelerators": len(r["accelerator_ids"]), "sites": len(r["site_ids"])}
        if kind == "topic":
            experiments = [e for e in atlas["experiments"].values() if family(rid) & set(e["topic_ids"])]
            return {"experiments": len(experiments), "running": running(experiments),
                    "results": len(results_where("topic_ids", family(rid))),
                    "facilities": len({f for e in experiments for f in e["facility_ids"]})}
        if kind == "site":
            here = [d for d in atlas["detectors"].values()
                    if any(p["site_id"] == rid for p in d["placements"])]
            return {"detectors": len(here),
                    "experiments": len({e for d in here for e in d["experiment_ids"]
                                        if isinstance(e, str) and e in atlas["experiments"]}),
                    "drawn": atlas["maps"][atlas["sites"][rid]["map_id"]]["to_scale_count"]
                    if atlas["sites"][rid]["map_id"] else 0}
        if kind == "institution":
            r = institutions[rid]
            experiments = {e for c in r["collaboration_ids"]
                           for e in atlas["collaborations"][c]["experiment_ids"]}
            countries = Counter(i["country"] for i in institutions.values())
            return {"collaborations": len(r["collaboration_ids"]), "experiments": len(experiments),
                    "facilities": len({f for e in experiments
                                       for f in atlas["experiments"][e]["facility_ids"]}),
                    "same-country": countries[r["country"]]}
        if kind == "document":
            owners = documents[rid]["owner_ids"]
            experiments = set()
            for owner in owners:
                if owner in atlas["experiments"]:
                    experiments.add(owner)
                    continue
                for group in ("detectors", "collaborations", "facilities", "accelerators"):
                    for e in (atlas[group].get(owner) or {}).get("experiment_ids", []):
                        experiments.add(e if isinstance(e, str) else e["id"])
            return {"owners": len(owners),
                    "siblings": len({d["id"] for d in documents.values()
                                     if set(d["owner_ids"]) & set(owners) and d["id"] != rid}),
                    "results": len(results_where("experiment_ids", experiments)),
                    "topics": len({t for e in experiments if e in atlas["experiments"]
                                   for t in atlas["experiments"][e]["topic_ids"]})}
        if kind == "result":
            r = results[rid]
            topic = r["topic_ids"][0]
            return {"others": len(results_where("experiment_ids", r["experiment_ids"]) - {rid}),
                    "topic": len(results_where("topic_ids", family(topic))),
                    "experiments": len(r["experiment_ids"])}
        if kind == "collaboration":
            r = atlas["collaborations"][rid]
            return {"results": len(results_where("experiment_ids", r["experiment_ids"])),
                    "experiments": len(r["experiment_ids"])}
        if kind == "experiment":
            r = atlas["experiments"][rid]
            return {"results": len(results_where("experiment_ids", [rid])),
                    "detectors": len(r["detector_ids"]), "topics": len(r["topic_ids"])}
        m = atlas["maps"][rid]
        levels = m.get("levels") or []
        return {"drawn": m["to_scale_count"], "unlocated": m["unlocated_count"], "levels": len(levels),
                "below": sum(1 for level in levels if level.get("depth_m")),
                "sites": len(m.get("site_ids") or [])}

    checked = 0
    for rid in TEN:
        counts = {f["key"]: int(f["figure"].replace(",", ""))
                  for f in cards["types"][rid.split(":")[0]][rid] if f["kind"] == "count"}
        assert counts, rid
        want = expected(rid)
        for key, number in counts.items():
            assert number == want[key], (rid, key, number, want[key])
            checked += 1
    assert checked >= 25


def test_counts_of_active_experiments_follow_the_year(cards):
    then = {f["key"]: f for f in cards["years"]["cern1990"]}
    now = {f["key"]: f for f in cards["types"]["facility"]["facility:cern"]}
    assert then["running"]["label"] == "active in 1990" and now["running"]["label"] == "active in 2026"
    assert then["running"]["figure"] != now["running"]["figure"]


def test_a_position_is_a_key_number_only_where_little_else_is(cards):
    places = ("position", "latitude", "longitude")
    for type_ in ("facility", "site", "institution"):
        for rid, facts in cards["types"][type_].items():
            others = [f for f in facts if f["key"] not in places]
            has = len(facts) - len(others)
            if type_ == "site" and len(others) >= 3:
                assert not has, rid
            elif type_ != "site":
                # It only takes a free place, after everything else.
                assert [f["key"] in places for f in facts] == sorted(f["key"] in places for f in facts), rid
            # Never a latitude without its longitude.
            keys = {f["key"] for f in facts}
            assert ("latitude" in keys) == ("longitude" in keys), rid
    assert any(f["key"] in places for facts in cards["types"]["site"].values() for f in facts)


def test_people_have_counts_and_no_zero(built, cards):
    assert len(cards["people"]) >= 10
    for rid, facts in cards["people"].items():
        keys = [f["key"] for f in facts]
        assert 1 <= len(facts) <= 5 and "collaborations" in keys, (rid, keys)
        assert all(f["figure"] != "0" for f in facts), (rid, facts)
    assert max(len(facts) for facts in cards["people"].values()) >= 3
    # The same people, counted again from the people bundles.
    atlas = built["atlas.json"]
    mine: dict = {}
    for name, bundle in built.items():
        if not name.startswith("people/"):
            continue
        for row in bundle["people"]:
            collaboration = row.get("collaboration_id") or bundle.get("collaboration_id")
            experiments = atlas["collaborations"].get(collaboration, {}).get("experiment_ids", [])
            seen = mine.setdefault(row["id"], {"collaborations": set(), "experiments": set(),
                                               "institutions": set(), "places": set()})
            seen["collaborations"].add(collaboration)
            seen["institutions"].add(row["institution_id"] if "institution_id" in row
                                     else bundle.get("institution_id"))
            seen["experiments"].update(experiments)
            seen["places"].update(s for e in experiments for s in atlas["experiments"][e]["site_ids"])
    assert sorted(mine) == sorted(cards["people"])
    for rid, seen in mine.items():
        want = {key: len(ids - {None}) for key, ids in seen.items() if ids - {None}}
        got = {f["key"]: int(f["figure"]) for f in cards["people"][rid] if f["kind"] == "count"}
        assert got == want, rid


def quantity(display: str, dimension: str = "length", **extra) -> dict:
    return {"display": display, "dimension": dimension, "unit": "m", "value": 1, **extra}


@pytest.mark.parametrize("display,dimension,figure,unit,note", [
    ("46 m", "length", "46", "m", ""),
    ("~8 m", "length", "≈8", "m", ""),
    ("8.02 kg yr", "exposure", "8.02", "kg yr", ""),
    ("0.82 ton x yr", "exposure", "0.82", "ton x yr", ""),
    ("2700 m water equivalent", "depth_mwe", "2700", "m water equivalent", ""),
    ("4700 m.w.e.", "depth_mwe", "4700", "m.w.e.", ""),
    ("1.335e20 POT", "count", "1.335e20", "", ""),
    ("5160 optical modules", "count", "5160", "", ""),
    ("3456 OMs (winter 2023)", "count", "3456", "", "winter 2023"),
    ("10.58 GeV (Υ(4S) resonance)", "energy", "10.58", "GeV", "Υ(4S) resonance"),
    ("1478 m (4850-foot level); sources round this to about 1500 m", "length", "1478", "m", "4850-foot level"),
    ("40 GeV (protons from PETRA); 12 GeV (electrons from PETRA)", "energy", "40", "GeV", "protons from PETRA"),
    ("200 GeV per colliding gold-gold nucleon pair (design/typical top energy)", "energy", "200", "GeV",
     "per colliding gold-gold nucleon pair"),
    ("10~kg", "mass", "10", "kg", ""),
    ("7 TeV per beam (design)", "energy", "7", "TeV", "per beam, design"),
    ("230 detection units (design: two building blocks of 115 each)", "count", "230", "", "design"),
])
def test_figure_keeps_the_units_and_qualifiers(display, dimension, figure, unit, note):
    got = node(stdin=json.dumps([["figureOf", quantity(display, dimension)]]))["results"][0]
    assert (got["figure"], got["unit"], got["note"]) == (figure, unit, note)


def test_a_figure_that_cannot_be_cut_is_whole_or_left_out():
    whole = ["572 ± 6 m", "8 GeV e⁻ × 3.5 GeV e⁺", "470 m and 576 m", "10.7 m to 12.7 m",
             "39.3 m diameter x 41.4 m height", "1,000-fiber spectrograph"]
    long = "126.0 ± 0.4 (stat.) ± 0.4 (sys.) ± 0.3 (lumi.) ± 0.2 (theory) GeV"
    got = node(stdin=json.dumps([["figureOf", quantity(d)] for d in [*whole, long]]))["results"]
    for display, fact in zip(whole, got):
        assert fact["worded"] and fact["figure"] == display, (display, fact)
    assert got[-1] is None


def test_a_count_that_is_a_measured_value_keeps_its_word():
    calls = [["cardFacts", "result", {"id": "result:x", "date": "2024", "significance": "3.9σ (rejection)",
                                      "key_value": quantity(display, "count")}, {"atlas": {
                                          "topics": {}, "experiments": {}}}]
             for display in ("8 events", "3.9σ", "395 ± 106 events")]
    events, sigma, error = node(stdin=json.dumps(calls))["results"]
    assert [(f["figure"], f["unit"], f["label"]) for f in events][0] == ("8", "events", "key value")
    assert [f["key"] for f in sigma] == ["significance", "year"], "the same 3.9σ is not printed twice"
    assert error[0]["figure"] == "395 ± 106 events" and error[0]["label"] == "measured value"


def test_every_size_a_model_needs_can_be_a_fact():
    outer = [*SIZE_KEYS, "cryostat_width", "cryostat_height", "cryostat_length", "cryostat_count",
             "central_detector_diameter", "main_spectrometer_length", "main_spectrometer_diameter"]
    calls = [["cardFacts", "detector", {"id": "detector:x", "specs": {key: quantity("2 m")}},
              {"atlas": {"sites": {}, "experiments": {}}}] for key in outer]
    out = node(stdin=json.dumps(calls))
    for key, facts in zip(outer, out["results"]):
        assert [(f["key"], f["pointer"]) for f in facts] == [(key, f"/specs/{key}")]
        assert "_" not in facts[0]["label"]
    # A key the card looks for is one the schema knows or a detector record uses, so a typo
    # cannot hide a number.
    used = {key for path in (DATA / "detectors").glob("*.json")
            for key in json.loads(path.read_text(encoding="utf-8")).get("specs") or {}}
    assert set(out["keys"]) <= set(SPEC_KEY_DIMENSIONS) | set(SIZE_KEYS) | used


def test_a_card_never_prints_the_same_number_twice(cards):
    for rid in ("facility:juno-jiangmen", "detector:ara", "detector:km3net-arca", "experiment:l3"):
        facts = cards["types"][rid.split(":")[0]][rid]
        numbers = [(f["figure"].lstrip("≈"), f["unit"]) for f in facts if f["kind"] == "sourced"]
        assert len(set(numbers)) == len(numbers), (rid, numbers)


def test_labels_read_as_english(cards):
    labels = {f["label"] for rows in cards["types"].values() for facts in rows.values() for f in facts}
    assert "Atlas institutions in the United States" in labels
    assert not [t for t in labels if re.search(r" in (United |Netherlands|Philippines)", t)]
    # Names keep every capital; a detector not yet built has not "stood" anywhere.
    assert not [t for t in labels if re.match(r"(low Background|nuclear Track|technical Run)|places? it has stood", t)]


def test_an_earlier_laboratory_does_not_date_the_card(built, cards):
    """SNOLAB and SURF carry the laboratory that stood there before them (for the year slider);
    their own cards still say when they themselves began."""
    for facility, year in (("facility:snolab", "2011"), ("facility:surf", "2007")):
        labels = [i.get("label", "") for i in built["atlas.json"]["facilities"][facility]["intervals"]]
        assert any(label.startswith("Predecessor:") for label in labels), facility
        start = [f for f in cards["types"]["facility"][facility] if f["key"] == "start"]
        assert [(f["figure"], f["label"]) for f in start] == [(year, "operating from")], facility


def test_the_year_mit_moved_to_its_campus_is_not_the_year_it_began(cards):
    start = [f for f in cards["types"]["facility"]["facility:mit"] if f["key"] == "start"]
    assert [(f["figure"], f["label"]) for f in start] == [("1916", "on this site from")]


def test_a_shields_size_is_named_as_the_shields_on_the_card(cards):
    """Backlog 1.14: the card printed "300 cm long" for the frame of a shield."""
    for record, labels, word in (("detector:cosine-100", {"long"}, "shield frame"),
                                 ("detector:ardm", {"high"}, "neutron shield"),
                                 ("detector:pandax-i", {"high"}, "passive shield")):
        facts = [f for f in cards["types"]["detector"][record] if f["label"] in ("long", "wide", "high")]
        assert labels <= {f["label"] for f in facts}, (record, facts)
        assert {f["note"] for f in facts} == {word}, (record, facts)


def test_a_hedged_count_is_not_printed_as_exact(cards):
    """Backlog 1.11: "over 5500" read "≈5,500" and "about 1565" read "1,565"."""
    for record, key, figure in (("collaboration:atlas", "members", "over 5,500"),
                                ("collaboration:lhcb", "members", "about 1,565"),
                                ("collaboration:alice", "members", "almost 2,000"),
                                ("collaboration:super-kamiokande", "institutions", "about 60"),
                                ("collaboration:delphi", "members", "about 550"),
                                ("collaboration:next", "institutions", "over 20"),
                                ("collaboration:belle", "institutions", "over 60")):
        facts = {f["key"]: f["figure"] for f in cards["types"]["collaboration"][record]}
        assert facts[key] == figure, (record, facts)


def test_a_gps_height_is_not_called_height_above_sea_level(cards):
    """Backlog 1.12: Super-Kamiokande's 370 m is above the WGS-84 ellipsoid."""
    card = cards["types"]["site"]["site:kamioka-mozumi-mine-super-kamiokande"]
    fact = next(f for f in card if f["figure"] == "370")
    assert fact["label"] == "above the WGS-84 ellipsoid" and not fact["note"], fact
    assert any(f["label"] == "above sea level" for facts in cards["types"]["site"].values() for f in facts)


def test_a_site_with_an_experiment_running_is_not_shut_down(built):
    # SNOLAB holds DEAP-3600, NEWS-G, PICO-40L and SuperCDMS; one paused experiment
    # (SNO+) must not close the laboratory.
    site = built["atlas.json"]["sites"]["site:snolab-underground-lab"]
    december_2026 = (2026 - 1950) * 12 + 11
    statuses = [status for m0, m1, status, _ in site["state_segments"] if m0 <= december_2026 <= m1]
    assert statuses == ["active"], site["state_segments"]
    assert "upgrade" not in {status for m0, m1, status, _ in site["state_segments"] if m0 >= (2014 - 1950) * 12}


def test_a_result_card_says_what_was_measured_and_whose_years_it_counts():
    experiment = {"id": "experiment:cms", "name": "Compact Muon Solenoid", "aliases": ["CMS"],
                  "intervals": [{"status": "active", "start": "2010-03-30"}]}
    call = ["cardFacts", "result", {"id": "result:x", "date": "2012-07-04", "experiment_ids": ["experiment:cms"],
                                    "name": "Observation of a new boson at a mass of 125 GeV",
                                    "key_value": quantity("125.3 ± 0.4 GeV", "energy", unit="GeV")},
            {"atlas": {"topics": {}, "experiments": {"experiment:cms": experiment}}}]
    facts = {f["key"]: f["label"] for f in node(stdin=json.dumps([call]))["results"][0]}
    assert facts["key_value"] == "mass of the new boson"
    assert facts["after"] == "years after CMS began taking data"


# ---- a limit reads as a limit -----------------------------------------------
BOUND_LABELS = {"upper limit", "lower limit", "exclusion limit"}


def test_a_limit_result_never_shows_a_bare_number(cards, everything):
    """Every limit result with a number says which side it bounds, in the figure and in the
    label; a number that is not a limit (a threshold) carries a `label` and is named by it."""
    bare, seen = [], 0
    for rid, record in everything.items():
        if record.get("result_type") != "limit" or not record.get("key_value"):
            continue
        seen += 1
        display = record["key_value"]["display"]
        fact = next((f for f in cards["types"]["result"][rid] if f["key"] == "key_value"), None)
        if record["key_value"].get("label"):
            assert fact["label"] == record["key_value"]["label"], (rid, fact)
            continue
        says = re.search(r"[<>≤≥]|\bexclu|\b(upper|lower) (limit|bound)", display)
        if not says or not fact or fact["label"] not in BOUND_LABELS:  # too long a wording drops off the card
            bare.append((rid, display, fact and fact["label"]))
    assert seen > 60 and not bare, bare


def test_a_limit_shows_the_confidence_level_its_record_states():
    """A level written in the note or the quote of a limit is in the shown figure too. Read from
    the record files: the first-load bundle leaves notes and quotes out."""
    records = [json.loads(path.read_text(encoding="utf-8")) for path in sorted((DATA / "results").glob("*.json"))]
    stated = re.compile(r"\b9\d(\.\d+)?\s*\\?%|\b9\d percent")
    silent = [(record["id"], record["key_value"]["display"]) for record in records
              if record.get("result_type") == "limit" and record.get("key_value")
              and stated.search(f"{record['key_value'].get('note')} {record['key_value'].get('quote')}")
              and not stated.search(record["key_value"]["display"])]
    assert not silent


def test_an_experiments_limit_figure_says_which_side_it_bounds():
    bare = [(path.stem, spec["quantity"]["display"])
            for path in sorted((DATA / "experiments").glob("*.json"))
            for spec in json.loads(path.read_text(encoding="utf-8")).get("key_specs") or []
            if "cross-section limit" in spec.get("label", "") and not re.search(r"[<>≤≥]", spec["quantity"]["display"])]
    assert not bare


@pytest.mark.parametrize("display,label,figure", [
    ("< 0.81 x 10^-39 cm^2 (90% CL, at 5 GeV/c²)", "upper limit", "< 0.81 x 10^-39"),
    ("> 3.0 x 10^23 yr (90% CL)", "lower limit", "> 3.0 x 10^23"),
    ("mν < 0.45 eV (90% CL)", "upper limit", "mν < 0.45 eV (90% CL)"),
    ("top quark excluded below 30.2 GeV/c²", "lower limit", "top quark excluded below 30.2 GeV/c²"),
    ("monopole masses up to 75 GeV/c² excluded", "exclusion limit", "monopole masses up to 75 GeV/c² excluded"),
    ("723.4 ± 45.3", "measured value", "723.4 ± 45.3"),
])
def test_a_result_card_labels_a_bound_by_its_side(display, label, figure):
    call = ["cardFacts", "result", {"id": "result:x", "date": "2024", "key_value": quantity(display, "cross_section", unit="")},
            {"atlas": {"topics": {}, "experiments": {}}}]
    fact = node(stdin=json.dumps([call]))["results"][0][0]
    assert (fact["label"], fact["figure"]) == (label, figure)
