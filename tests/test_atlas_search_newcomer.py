"""What a newcomer types into the search box finds the right page (no browser).

tests/search_newcomer.mjs holds the queries and runs the app's own ranking over the built index and
the views' own search rows, as the browser does. The queries it may still miss are listed here with
the reason; a new miss fails. Skipped when Node is not installed. Nothing is fetched or written.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
NODE = shutil.which("node")

pytestmark = pytest.mark.skipif(NODE is None, reason="node is not installed")

#: Queries known not to reach their page in the first three, and why. No alias is invented to close one.
KNOWN_MISSES = {
    "the God particle": "no record's sources use the nickname",
    "god particle": "no record's sources use the nickname",
    "ghost particle": "only a news headline cited by NOvA says it; the neutrino topic's own sources do not",
    "big bang machine": "no record's sources use the nickname",
    "antineutrinos from reactors": "the words are spread over result titles before the reactor-neutrino topic",
    "Antarctic ice": "the phrase is in quotes and summaries, which the index does not carry",
    "games": "nothing in the Atlas is called a game",
}


@pytest.fixture(scope="module")
def score(tmp_path_factory: pytest.TempPathFactory) -> dict:
    from hepgraph.atlas.build import build

    built = build(ROOT / "data" / "atlas", ROOT / "static" / "atlas" / "generated", check=True)
    folder = tmp_path_factory.mktemp("bundles")
    for name in ("atlas.json", "details.json", "results.json", "search.json", "glossary.json"):
        (folder / name).write_bytes(built.files[name].encode() if isinstance(built.files[name], str) else built.files[name])
    run = subprocess.run([NODE, str(ROOT / "tests" / "search_newcomer.mjs"), str(folder), "--json"],
                         capture_output=True, text=True, check=True, timeout=600)
    return json.loads(run.stdout)


def test_at_least_150_newcomer_queries_are_checked(score: dict) -> None:
    assert score["total"] >= 150


def test_every_query_finds_its_page_in_the_first_three_except_the_known_misses(score: dict) -> None:
    missed = {row["query"]: row["top"] for row in score["failures"]}
    new = {query: top for query, top in missed.items() if query not in KNOWN_MISSES}
    assert not new, f"no longer in the first three: {new}"


def test_most_queries_open_the_right_page_on_enter(score: dict) -> None:
    # Enter opens the first row: 245 of 292. It fell to 238 when new activities took bare words ("neutrino
    # mass", "luminosity") as search words of their own; a ranking change may trade one or two.
    assert score["first"] / score["total"] >= 0.83


# The forgiving rules one by one, on made-up entries, so that a broken rule is named.
RULES_SCRIPT = r"""
const { createMatcher, oneSlip } = await import(`${process.argv[1]}/searchrank.js`);
const entry = (type, id, name, subtitle = '', aliases = []) => ({ type, id, name, aliases, subtitle });
const search = createMatcher([
  entry('experiment', 'ice', 'IceCube'),
  entry('experiment', 'belle', 'Belle II'),
  entry('experiment', 'belle-one', 'Belle'),
  entry('institution', 'italy-name', 'Italy Academy'),
  entry('experiment', 'cms', 'CMS'),
  entry('site', 'pit', 'CMS cavern'),
  entry('facility', 'lab', 'Laboratori Nazionali del Gran Sasso', 'Underground laboratory \u00b7 IT'),
  entry('institution', 'name-only', 'Physics Institute of Italy', 'Institute'),
  entry('accelerator', 'tev', 'Tevatron'),
  entry('accelerator', 'ring', 'Large Accelerator'),
  entry('experiment', 'grapes', 'GRAPES'),
  entry('accelerator', 'lin', 'Next Collider'),
  entry('view', 'plots', 'Mass plot'),
  entry('facility', 'sas', 'Grand Hall'),
  entry('facility', 'indio', 'Indio Mine', 'Laboratory \u00b7 US'),
  entry('institution', 'jad', 'Jaduguda', 'Institute \u00b7 IN'),
  entry('view', 'model', '3D model of the ice cube'),
  entry('experiment', 'g2', 'Muon g-2'),
  entry('detector', 'array', 'IceCube in-ice array', 'Ice cherenkov', ['IceCube']),
  entry('site', 'hall', 'CMS experiment cavern'),
  entry('collaboration', 'one', 'Mark I Collaboration'),
  entry('collaboration', 'two', 'Mark II Collaboration'),
  entry('detector', 'juno', 'JUNO central detector'),
  entry('view', 'juno-model', 'JUNO central detector in 3D'),
  entry('facility', 'uk-lab', 'Boulby', 'Underground laboratory \u00b7 GB'),
  entry('institution', 'ukr', 'Ukrainian Academy'),
  entry('facility', 'cern', 'CERN', 'Accelerator laboratory \u00b7 CH'),
  entry('experiment', 'spread', 'DarkQuest', 'Particle search at an accelerator'),
]);
const top = (q) => search(q, 5).map((r) => r.entry.id);
const queries = ['ice cube', 'belle 2', 'CMS experiment', 'italy', 'tevetron', 'grand sasso', 'particle accelerator', 'graphs', 'gminus2', 'india',
  'uk', 'cerm', 'particle colider', 'Mark I Collaboration', 'JUNO central detector'];
console.log(JSON.stringify({
  top: Object.fromEntries(queries.map((q) => [q, top(q)])),
  slips: [['abc', 'abc'], ['abc', 'abd'], ['abc', 'acb'], ['abc', 'abcd'], ['abc', 'ade'], ['abc', 'abcde']].map(([a, b]) => oneSlip(a, b)),
}));
"""


@pytest.fixture(scope="module")
def rules() -> dict:
    run = subprocess.run([NODE, "--input-type=module", "-e", RULES_SCRIPT, str(ROOT / "static" / "atlas" / "js")],
                         capture_output=True, text=True, check=True, timeout=120)
    return json.loads(run.stdout)


@pytest.mark.parametrize("query, first", [
    ("ice cube", "ice"),  # typed apart
    ("belle 2", "belle"),  # 2 for II
    ("CMS experiment", "cms"),  # the kind of record said last
    ("italy", "lab"),  # a country's name, from the subtitle's code
    ("tevetron", "tev"),  # one slip
    ("grand sasso", "lab"),  # one slip in words that are each real, inside a longer name
    ("particle accelerator", "ring"),  # every accelerator is a particle accelerator
    ("graphs", "plots"),  # graphs are plots, not GRAPES
    ("gminus2", "g2"),  # g-2 read aloud
    ("uk", "uk-lab"),  # a country's everyday name, not the start of another word
    ("cerm", "cern"),  # a four-letter slip, when nothing else matches
    ("particle colider", "lin"),  # a particle collider is a collider
    ("Mark I Collaboration", "one"),  # a full name typed exactly wins over the kind rule
    ("JUNO central detector", "juno"),  # the same, against the 3D view of it
])
def test_each_forgiving_rule(rules: dict, query: str, first: str) -> None:
    assert rules["top"][query][:1] == [first], rules["top"][query]


def test_a_country_name_is_not_corrected_to_another_word(rules: dict) -> None:
    assert rules["top"]["india"] == ["jad"]


def test_one_slip_is_one_letter_or_one_swap(rules: dict) -> None:
    assert rules["slips"] == [True, True, True, True, False, False]


ANSWERS_SCRIPT = r"""
const { load } = await import(`${process.argv[1]}/search_newcomer.mjs`);
const search = await load(process.argv[2]);
const ids = (q) => search(q, 40).map((r) => r.entry.id);
console.log(JSON.stringify({
  partial: Object.fromEntries(['newest experiments', 'LHC', 'detectors in Japan'].map((q) => [q, !!search(q, 5).partial])),
  ice: ids('detectors under the ice'), mine: ids('labs in a mine'), named: ids('how deep is SNOLAB')[0],
  space: ids('in space'), italy: ids('labs in Italy'), y2015: ids('2015').slice(0, 5),
}));
"""


@pytest.fixture(scope="module")
def answers(tmp_path_factory: pytest.TempPathFactory) -> dict:
    from hepgraph.atlas.build import build

    built = build(ROOT / "data" / "atlas", ROOT / "static" / "atlas" / "generated", check=True)
    folder = tmp_path_factory.mktemp("answers")
    for name in ("atlas.json", "details.json", "results.json", "search.json", "glossary.json"):
        (folder / name).write_bytes(built.files[name].encode() if isinstance(built.files[name], str) else built.files[name])
    run = subprocess.run([NODE, "--input-type=module", "-e", ANSWERS_SCRIPT, str(ROOT / "tests"), str(folder)],
                         capture_output=True, text=True, check=True, timeout=300)
    return json.loads(run.stdout)


def test_a_list_of_some_of_the_words_is_marked_as_such(answers: dict) -> None:
    assert answers["partial"] == {"newest experiments": True, "LHC": False, "detectors in Japan": False}


def test_a_partial_list_leads_with_the_record_a_word_names(answers: dict) -> None:
    assert answers["named"] == "facility:snolab"


def test_under_the_ice_and_in_a_mine_leave_out_what_stands_elsewhere(answers: dict) -> None:
    assert "detector:icecube" in answers["ice"]
    # IceTop and the microwave telescopes stand on the ice.
    assert not {"detector:icetop", "detector:spt", "detector:bicep3"} & set(answers["ice"])
    # Only the far detector of ESSnuSB is planned in a mine, not the laboratory in Lund.
    assert "facility:boulby-underground-laboratory" in answers["mine"]
    assert "facility:european-spallation-source" not in answers["mine"]


def test_in_space_lists_what_is_in_orbit_and_nothing_else(answers: dict) -> None:
    orbiting = {json.loads(path.read_text(encoding="utf-8"))["id"] for kind in ("experiments", "detectors")
                for path in (ROOT / "data" / "atlas" / kind).glob("*.json")
                if json.loads(path.read_text(encoding="utf-8")).get("in_orbit")}
    assert len(orbiting) >= 8 and set(answers["space"]) == orbiting


def test_labs_in_a_country_are_that_country_s_facilities(answers: dict) -> None:
    assert {"facility:lngs", "facility:infn-lnf-frascati"} <= set(answers["italy"])
    assert all(i.startswith("facility:") for i in answers["italy"]), answers["italy"]


def test_a_year_lists_its_results_discoveries_first(answers: dict) -> None:
    assert all(i.startswith("result:") and i.endswith("2015") for i in answers["y2015"]), answers["y2015"]
    assert "result:opera-tau-neutrino-appearance-discovery-2015" == answers["y2015"][0]


def test_a_search_for_the_discovery_leads_with_the_two_papers(score: dict) -> None:
    # An activity whose search words held the phrase used to stand above them.
    assert score["discovery"] == ["result:atlas-higgs-observation-2012", "result:cms-higgs-boson-observation-2012"]
