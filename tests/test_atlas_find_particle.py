"""Unit checks for "Find a particle in real collision data" (views/find-particle*.js).

The model is run under Node on the packed CMS events and the sourced numbers of
data/atlas/models/find-particle.json. What it must give is stated here independently:

  * the invariant mass against hand-worked four-vectors and against the mass column of the
    record's own table, event by event;
  * the packed file has the size, checksum and event count the data file says, and the packer
    refuses a table it cannot reproduce; with the fetched CSV at hand, packing it again gives
    the same bytes, and its size and Adler-32 are the record's;
  * on the record's selection every fitted peak lands within 0.5% of the published mass
    (0.3% for the J/psi), the cuts count what a second implementation counts, and a sample with
    no peak says so;
  * every published number is quoted from its source and printed as the quote prints it;
  * the downloaded CSV holds the inputs, the outputs, every published value with its quote.
"""
from __future__ import annotations

import array
import csv
import gzip
import hashlib
import io
import json
import math
import re
import shutil
import subprocess
import sys
import zlib
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
sys.path.insert(0, str(ROOT / "scripts"))
import atlas_dimuon  # noqa: E402

FILE = json.loads((DATA / "models" / "find-particle.json").read_text(encoding="utf-8"))
EVENTS = FILE["events"]
PACKED = ROOT / "static" / "atlas" / EVENTS["path"]
NAMES = ("omega", "phi", "jpsi", "psi2s", "upsilon1s", "upsilon2s", "upsilon3s", "z")
TO_GEV = {"keV": 1e-6, "MeV": 1e-3, "GeV": 1.0}


def gev(key: str) -> float:
    fact = FILE["facts"][key]
    return fact["value"] * TO_GEV[fact["unit"]]


def columns() -> dict:
    """The packed file read by a second reader, written here."""
    raw = gzip.decompress(PACKED.read_bytes())
    n = EVENTS["count"]
    out = {}
    for c, name in enumerate(("run", "event", "px1", "py1", "pz1", "px2", "py2", "pz2", "m")):
        block = raw[c * 4 * n:(c + 1) * 4 * n]
        whole = bytearray(4 * n)
        for k in range(4):
            whole[k::4] = block[k * n:(k + 1) * n]
        values = array.array("i", bytes(whole))
        out[name] = values if name in ("run", "event") else [v / 10000 for v in values]
    out["flags"] = raw[36 * n:]
    return out


NODE_SCRIPT = r"""
import fs from 'node:fs';
import zlib from 'node:zlib';
const [dir, dataPath, packedPath] = process.argv.slice(1);
const m = await import(`${dir}/views/find-particle-model.js`);
const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const events = m.decode(zlib.gunzipSync(fs.readFileSync(packedPath)), data.events.count);
const derived = m.derive(events, m.inGeV(data.facts.muon_mass));
let worst = 0;
let worstRelative = 0;
for (let i = 0; i < events.count; i += 1) {
  const d = Math.abs(derived.mass[i] - events.recorded[i]);
  worst = Math.max(worst, d);
  worstRelative = Math.max(worstRelative, d / events.recorded[i]);
}
const view = m.normalise({});
const pass = m.passing(derived, view);
const rows = m.peakRows(derived.mass, pass, data.facts);
const cuts = [{ pt: 4 }, { eta: 1.2 }, { global: '1' }, { pt: 25 }].map((c) => {
  const v = m.normalise(c);
  const p = m.passing(derived, v);
  return { passed: m.histogram(derived.mass, p, v).passed, clear: m.peakRows(derived.mass, p, data.facts).filter((r) => r.fit).map((r) => r.id) };
});
const hist = m.histogram(derived.mass, pass, view);
const jpsi = m.normalise({ lo: 2.8, hi: 3.4, bins: 60 });
const jh = m.histogram(derived.mass, pass, jpsi);
const sources = { byId: Object.fromEntries(m.sourceIds(data).map((id) => [id, { publisher: 'P', title: id, url: 'https://x.example/', date: '2025', reference: {} }])) };
const full = { ...data, events, version: 'v1' };
const csv = m.numbersCsv({ view: jpsi, data: full, hist: jh, rows, sources, link: 'L', accessed: 'A' });
const list = m.eventsCsv({ events, derived, pass, view: jpsi, link: 'L', accessed: 'A' });
// A flat sample has no peak; a sample drawn from a known Gaussian is fitted where it is.
const flat = Array.from({ length: 80 }, () => 100);
const made = flat.map((b, i) => Math.round(b + 4000 * (0.6 / 80) * Math.exp(-0.5 * ((2.8 + (i + 0.5) * 0.6 / 80 - 3.1) / 0.03) ** 2) / (0.03 * Math.sqrt(2 * Math.PI))));
const known = m.fitPeaks(made, 2.8, 3.4, [3.097]);
console.log(JSON.stringify({
  worked: [
    m.invariantMass([5, 3, 4, 0], [5, -3, -4, 0]),
    m.invariantMass([5, 3, 4, 0], [5, 3, 4, 0]),
    m.invariantMass(m.fourVector(30, 0, 40, 0), m.fourVector(0, 120, 0, 0)),
    m.invariantMass(m.fourVector(0, 0, 4, 3), m.fourVector(0, 0, -4, 3)),
  ],
  eta: m.pseudorapidity(3, 4, 5 * Math.sinh(1.5)),
  worst, worstRelative, rows: rows.map((r) => ({ id: r.id, fit: r.fit, offset: m.offset(r) })), cuts,
  passed: hist.passed, inside: hist.inside, total: hist.counts.reduce((a, b) => a + b, 0), log: hist.log,
  perGeV: hist.heights.reduce((a, h, i) => a + h * (hist.edges[i + 1] - hist.edges[i]), 0),
  jpsi: { inside: jh.inside, log: jh.log },
  typed: [m.typedEdge(m.normalise({ lo: 2.8, hi: 3.4 }), 'lo', '70'), m.typedEdge(m.normalise({ lo: 70, hi: 110 }), 'hi', '4'),
    m.typedEdge(m.normalise({ lo: 2.8, hi: 3.4 }), 'hi', '3.2')].map((v) => [v.lo, v.hi]),
  normal: [m.normalise({ lo: 'x', hi: 1e9, pt: -3, eta: 9, bins: 3 }), m.normalise({ lo: 5, hi: 4 }), m.windowOf(jpsi)?.id],
  printed: Object.fromEntries(rows.map((r) => [r.id, [m.publishedText(r.published, 'GeV'), m.publishedText(r.width, 'MeV')]])),
  csv, list, bib: m.bibtexText(full, sources), cite: m.citationText(full, sources, { link: 'L', accessed: 'A' }),
  flat: m.fitPeaks(flat, 2.8, 3.4, [3.097]), known: known && known.peaks[0],
}));
"""


@pytest.fixture(scope="module")
def out() -> dict:
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run(
        [NODE, "--input-type=module", "-e", NODE_SCRIPT, str(JS), str(DATA / "models" / "find-particle.json"), str(PACKED)],
        capture_output=True, text=True, timeout=600, check=False)
    assert run.returncode == 0, run.stderr[-3000:]
    return json.loads(run.stdout)


def test_the_invariant_mass_of_worked_four_vectors(out: dict) -> None:
    # back to back: all the energy is mass; parallel massless: none; (30,0,40) with (0,120,0):
    # E = 170, |p|^2 = 30^2+120^2+40^2 = 16900, m = sqrt(28900-16900); two of mass 3, p = +-4.
    assert out["worked"] == pytest.approx([10, 0, math.sqrt(12000), 10], abs=1e-6)
    assert out["eta"] == pytest.approx(1.5)


def test_the_pages_mass_is_the_mass_column_of_the_record(out: dict) -> None:
    assert out["worst"] < 1e-3          # GeV; the table prints momenta and mass to 0.1 MeV
    assert out["worstRelative"] < 1e-3


def test_the_packed_file_is_the_one_described() -> None:
    body = PACKED.read_bytes()
    assert len(body) == EVENTS["bytes"] < 2_200_000
    assert hashlib.sha256(body).hexdigest() == EVENTS["sha256"]
    assert len(gzip.decompress(body)) == 37 * EVENTS["count"]
    assert EVENTS["count"] == 100000
    assert EVENTS["source_checksum"] == FILE["record"]["file"]["quote"] == "adler32:5b87a72a"
    columns_ = columns()
    selection = FILE["selection"]
    assert min(columns_["m"]) > selection["mass_min_gev"] and max(columns_["m"]) < selection["mass_max_gev"]


def test_the_packer_refuses_what_it_cannot_reproduce() -> None:
    head = "Run,Event,type1,E1,px1,py1,pz1,pt1,eta1,phi1,Q1,type2,E2,px2,py2,pz2,pt2,eta2,phi2,Q2,M\n"
    row = "1,2,G,9,1.0001,2,3,4,0,0,-1,T,9,-1,-2,-3,4,0,0,1,8.5\n"
    packed = atlas_dimuon.pack(head + row)
    assert len(packed) == 37 and packed[-1] == 1                       # first muon global, charge -1
    for bad in (row.replace("1.0001", "1.00001"), row.replace(",0,0,1,8.5", ",0,0,-1,8.5")):
        with pytest.raises(ValueError):
            atlas_dimuon.pack(head + bad)


def test_packing_the_fetched_table_again_gives_the_same_file() -> None:
    import atlas_import
    path = atlas_import.fetcher()._paths(EVENTS["url"])[0]
    if not path.is_file():
        pytest.skip("the record's CSV is not in the fetch cache")
    raw = path.read_bytes()
    assert len(raw) == EVENTS["source_size"]
    assert f"adler32:{zlib.adler32(raw):08x}" == EVENTS["source_checksum"]
    assert gzip.decompress(PACKED.read_bytes()) == atlas_dimuon.pack(raw.decode("ascii"))
    rows = list(csv.DictReader(io.StringIO(raw.decode("ascii"))))
    assert len(rows) == EVENTS["count"]


def test_every_peak_stands_within_half_a_per_cent_of_the_published_mass(out: dict) -> None:
    assert [r["id"] for r in out["rows"]] == list(NAMES)
    for row in out["rows"]:
        assert row["fit"], row["id"]
        assert abs(row["fit"]["mass"] / gev(f"mass_{row['id']}") - 1) < (0.003 if row["id"] == "jpsi" else 0.005), row
        assert row["offset"] == pytest.approx(100 * (row["fit"]["mass"] / gev(f"mass_{row['id']}") - 1))
    by = {r["id"]: r["fit"] for r in out["rows"]}
    assert 0.02 < by["jpsi"]["width"] < 0.045        # the detector's blur, far above 93 keV
    assert gev("width_z") < by["z"]["width"] < 2 * gev("width_z")
    assert 4000 < by["jpsi"]["events"] < 8000


def test_cuts_count_what_a_second_implementation_counts(out: dict) -> None:
    c = columns()
    pts = [min(math.hypot(a, b), math.hypot(d, e)) for a, b, d, e in zip(c["px1"], c["py1"], c["px2"], c["py2"])]
    etas = [max(abs(math.asinh(z1 / math.hypot(a, b))), abs(math.asinh(z2 / math.hypot(d, e))))
            for a, b, z1, d, e, z2 in zip(c["px1"], c["py1"], c["pz1"], c["px2"], c["py2"], c["pz2"])]
    expected = [sum(p >= 4 for p in pts), sum(e <= 1.2 for e in etas), sum(f & 3 == 3 for f in c["flags"]),
                sum(p >= 25 for p in pts)]
    assert [cut["passed"] for cut in out["cuts"]] == expected
    assert out["cuts"][3]["clear"] == ["z"]          # hard muons leave only the Z
    assert out["passed"] == out["inside"] == out["total"] == EVENTS["count"]
    assert out["log"] and not out["jpsi"]["log"]
    assert out["perGeV"] == pytest.approx(EVENTS["count"])
    assert out["jpsi"]["inside"] == sum(2.8 <= m < 3.4 for m in c["m"])


def test_the_fit_finds_a_known_peak_and_no_peak_where_there_is_none(out: dict) -> None:
    assert out["flat"] is None
    assert out["known"]["mass"] == pytest.approx(3.1, abs=0.001)
    assert out["known"]["width"] == pytest.approx(0.03, rel=0.05)
    assert out["known"]["events"] == pytest.approx(4000, rel=0.05)


def test_choices_from_an_address_are_held_inside_the_controls(out: dict) -> None:
    first, swapped, window = out["normal"]
    assert first == {"lo": 0.3, "hi": 300, "pt": 0, "eta": 2.4, "bins": 20, "global": False}
    assert (swapped["lo"], swapped["hi"]) == (0.3, 300)
    assert window == "jpsi"


def test_an_edge_typed_past_the_other_one_is_kept(out: dict) -> None:
    assert out["typed"] == [[70, 300], [0.3, 4], [2.8, 3.2]]


def test_every_published_number_is_quoted_from_its_source() -> None:
    nodes = {**FILE["facts"], **{f"record:{k}": v for k, v in FILE["record"].items()}}
    for key, node in nodes.items():
        assert node["locator"] and node["quote"], key
        source = json.loads((DATA / "sources" / f"{node['sources'][0][4:]}.json").read_text(encoding="utf-8"))
        assert source["url"].startswith(("https://pdg.lbl.gov/2025/", "https://opendata.cern.ch/")), key
    for key, fact in FILE["facts"].items():
        printed = [float(n) for n in re.findall(r"[m\u0393] = (\d+(?:\.\d+)?)", fact["quote"])]
        assert printed == [fact["value"]], key
        assert re.search(rf"\b{fact['unit']}\b", fact["quote"]), key
    assert "Creative Commons Zero v1.0 Universal license" in FILE["record"]["licence"]["quote"]
    assert "|eta| < %s" % FILE["selection"]["eta_max"] in FILE["record"]["selection"]["quote"]
    assert "> 0.3 GeV and < 300 GeV" in FILE["record"]["selection"]["quote"]


def test_every_quote_is_in_the_fetched_source() -> None:
    import atlas_import
    for key, node in {**FILE["facts"], **FILE["record"]}.items():
        source = json.loads((DATA / "sources" / f"{node['sources'][0][4:]}.json").read_text(encoding="utf-8"))
        text = atlas_import.fetcher()._paths(source["url"])[2]
        if not text.is_file():
            pytest.skip("the sources are not in the fetch cache")
        assert " ".join(node["quote"].split()) in " ".join(text.read_text(encoding="utf-8").split()), key


def test_published_values_are_shown_with_the_figures_their_source_prints(out: dict) -> None:
    assert out["printed"] == {
        "omega": ["0.78266", "8.68"], "phi": ["1.019460", "4.249"], "jpsi": ["3.096900", "0.0926"],
        "psi2s": ["3.686097", "0.293"], "upsilon1s": ["9.46040", "0.05402"], "upsilon2s": ["10.0234", "0.03198"],
        "upsilon3s": ["10.3551", "0.02032"], "z": ["91.1880", "2495.5"]}


def test_the_downloads_hold_what_is_on_screen(out: dict) -> None:
    lines = [line for line in out["csv"].lstrip("\ufeff").splitlines() if not line.startswith("#")]
    rows = list(csv.DictReader(lines))
    by = {(r["row"], r["name"]): r for r in rows}
    assert by["input", "mass window, low edge"]["value"] == "2.8"
    assert by["output", "events in the file"]["value"] == "100000"
    assert int(by["output", "events in the mass window"]["value"]) == out["jpsi"]["inside"]
    assert sum(int(r["value"]) for r in rows if r["row"] == "bin") == out["jpsi"]["inside"]
    assert len([r for r in rows if r["row"] == "bin"]) == 60
    published = [r for r in rows if r["row"] == "published"]
    assert len(published) == len(FILE["facts"]) + len(FILE["record"])
    assert all(r["quote"] and r["source_id"].startswith("src:") and r["reference"] and r["locator"] for r in published)
    assert float(by["fit", "jpsi: fitted mass (this page's own simple fit)"]["value"]) == pytest.approx(3.093, abs=0.003)
    for row in rows:                                  # no row without a word on where it comes from
        assert row["locator"], row
        if row["row"] in ("output", "fit", "bin"):
            assert row["source_id"] == "src:find-particle-cern-opendata-545" and row["reference"], row
    listed = list(csv.DictReader([l for l in out["list"].lstrip("\ufeff").splitlines() if not l.startswith("#")]))
    assert len(listed) == out["jpsi"]["inside"]
    assert listed[0]["Run"] == "165617" and {listed[0]["Q1"], listed[0]["Q2"]} == {"1", "-1"}
    assert all(abs(float(r["M_record"]) - float(r["M_this_page"])) < 1e-3 for r in listed)
    assert out["bib"].count("@") == 5 and "opendata.cern.ch" not in out["cite"]
    assert out["cite"].count("P. src:find-particle") == 5


def test_the_validator_wants_every_number_and_the_checksum() -> None:
    from hepgraph.atlas import models
    assert not models._find(json.loads(json.dumps(FILE))).problems
    for break_ in (lambda r: r["facts"].pop("mass_z"), lambda r: r["facts"]["mass_z"].pop("quote"),
                   lambda r: r["events"].update(source_checksum="adler32:00000000"),
                   lambda r: r["events"].pop("sha256")):
        record = json.loads(json.dumps(FILE))
        break_(record)
        assert models._find(record).problems
