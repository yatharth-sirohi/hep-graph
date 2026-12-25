"""Unit checks for the decay checker (static/atlas/js/views/decay-check*.js, package DEC).

The model is run under Node on data/atlas/models/decay-check.json. What it must give is worked
out here, independently:

  * more than thirty decays, allowed and forbidden, each breaking exactly the laws listed;
  * the published case (the KLOE short-lived kaon) reproduces the paper's flight length;
  * every two-body momentum the Particle Data Group prints, and every c-tau it prints;
  * every value is quoted, and the quote holds the printed number (the validator checks that too);
  * the download names every published value with its source and quote.
"""
from __future__ import annotations

import copy
import csv
import io
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from hepgraph.atlas import models

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "atlas"
JS = ROOT / "static" / "atlas" / "js"
NODE = shutil.which("node")
FILE = json.loads((DATA / "models" / "decay-check.json").read_text(encoding="utf-8"))

# parent, products, the laws broken (empty: allowed). Antiparticles and neutrinos spelled out.
DECAYS = [
    ("n", "p e- anti-nu-e", ""),
    ("anti-n", "anti-p e+ nu-e", ""),
    ("mu-", "e- anti-nu-e nu-mu", ""),
    ("mu+", "e+ nu-e anti-nu-mu", ""),
    ("pi+", "mu+ nu-mu", ""),
    ("pi-", "mu- anti-nu-mu", ""),
    ("pi+", "e+ nu-e", ""),
    ("pi0", "gamma gamma", ""),
    ("ks", "pi+ pi-", ""),
    ("kl", "pi0 pi0 pi0", ""),
    ("k+", "pi+ pi0", ""),
    ("k+", "mu+ nu-mu", ""),
    ("phi", "k+ k-", ""),
    ("jpsi", "mu+ mu-", ""),
    ("lambda", "p pi-", ""),
    ("sigma-", "n pi-", ""),
    ("omega-", "lambda k-", ""),
    ("tau-", "pi- nu-tau", ""),
    ("tau-", "mu- anti-nu-mu nu-tau", ""),
    ("d0", "k- pi+", ""),
    ("z", "e+ e-", ""),
    ("w-", "e- anti-nu-e", ""),
    ("h", "gamma gamma", ""),
    ("p", "n e+ nu-e", "energy"),                      # a free proton cannot become a neutron
    ("p", "e+ pi0", "baryon le"),
    ("p", "pi+ pi0", "baryon"),
    ("n", "p e-", "le"),
    ("n", "p e- nu-e", "le"),
    ("n", "pi+ pi-", "baryon"),
    ("mu-", "e- gamma", "le lmu"),
    ("mu-", "e- e+ e-", "le lmu"),
    ("tau-", "mu- gamma", "lmu ltau"),
    ("pi+", "mu+ nu-e", "le lmu"),
    ("pi+", "mu- nu-mu", "charge lmu"),
    ("e-", "nu-e gamma", "charge"),
    ("gamma", "e+ e-", "energy"),
    ("pi0", "mu+ mu-", "energy"),
    ("ks", "k+ pi-", "energy"),
    ("h", "z z", "energy"),
    ("lambda", "p k-", "energy"),
    ("p", "p", "energy"),                              # one product is not a decay
    ("p", "p gamma", "energy"),                        # nothing left over for the products to move with
    ("e-", "mu- nu-e anti-nu-mu", "energy"),
]

# c times the mean life as the summary tables print it, in metres (typed from the tables).
CTAU = {
    "mu-": 658.6384, "tau-": 87.03e-6, "pi+": 7.8045, "pi0": 25.3e-9, "k+": 3.711, "ks": 2.6844e-2,
    "kl": 15.34, "d+": 309.8e-6, "d0": 123.01e-6, "b0": 453.1e-6, "n": 2.6332e11, "lambda": 7.845e-2,
    "sigma+": 2.404e-2, "sigma-": 4.434e-2, "xi-": 4.91e-2, "omega-": 2.461e-2,
}

NODE_SCRIPT = r"""
import fs from 'node:fs';
const dir = process.argv[1];
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const m = await import(`${dir}/views/decay-check-model.js`);
const data = { ...input.data, version: 'test' };
const parts = m.particles(data);
const decays = input.decays.map(([parent, products]) => {
  const r = m.check(parts, parent, products.split(' '));
  return { broken: r.broken.join(' '), words: m.verdict(r), notes: r.notes };
});
const listed = data.decays.map((d) => {
  const r = m.check(parts, d.parent, d.daughters);
  const [a, b] = r.daughters;
  return { id: `${d.parent} ${d.daughters.join(' ')}`, allowed: r.allowed, printed: d.momentum.value,
    star: d.daughters.length === 2 ? m.twoBodyMomentum(r.parent.mass, a.mass, b.mass) : null };
});
const searches = data.searches.map((d) => m.check(parts, d.parent, d.daughters).broken);
const ctau = Object.fromEntries(Object.keys(input.ctau).map((id) => [id, m.cTau(parts.get(id), data)]));
const start = m.publishedCase(data);
const way = m.flight(parts.get(start.parent), start.p, data);
const sources = { byId: input.sources };
const now = m.inputs(data, parts, null);
const where = { link: 'http://x/atlas/view/decay-check', accessed: '2026-12-22' };
const conj = [...parts.values()].filter((p) => {
  const c = parts.get(p.conjugate);
  return !(c && c.conjugate === p.id && c.mass === p.mass && c.charge === -p.charge && c.baryon === -p.baryon && c.le === -p.le);
}).map((p) => p.id);
console.log(JSON.stringify({
  decays, listed, searches, ctau, start, way, conj, count: parts.size,
  widths: { z: m.cTau(parts.get('z'), data), jpsi: m.cTau(parts.get('jpsi'), data) },
  stable: ['p', 'e-', 'gamma', 'nu-e'].map((id) => m.flight(parts.get(id), 1, data)),
  rest: m.flight(parts.get('pi+'), 0, data).length, surviving: [m.surviving(3, 3), m.surviving(1, 0), m.surviving(1e9, Infinity)],
  lengths: [m.lengthText(0.005934), m.lengthText(2.6332e11), m.lengthText(2.16e-18), m.lengthText(1)],
  clamp: m.inputs(data, parts, { parent: 'nothing', daughters: ['zz'], p: 1e99, d: 1e-99 }),
  csv: m.csvText(data, parts, now, sources, where), cite: m.citationText(data, parts, now, sources, where),
  bib: m.bibtexText(data, parts, now, sources),
  lines: Object.fromEntries([['h', 'gamma gamma'], ['ks', 'pi+ pi-'], ['mu+', 'e+ nu-e anti-nu-mu'], ['n', 'p e- anti-nu-e']].map(([parent, products]) => [
    parent, m.listedText(m.findListed(data.decays, parts, parent, products.split(' ')), parent)])),
  largest: m.usedValues(data, parts, { parent: 'n', daughters: ['p', 'e-', 'anti-nu-e'] }).map((u) => u.what),
}));
"""


def _sources() -> dict:
    out = {}
    for path in (DATA / "sources").glob("*.json"):
        record = json.loads(path.read_text(encoding="utf-8"))
        out[record["id"]] = record
    return out


SOURCES = _sources()


@pytest.fixture(scope="module")
def out() -> dict:
    if NODE is None:
        pytest.skip("Node is not installed")
    run = subprocess.run(
        [NODE, "--input-type=module", "-e", NODE_SCRIPT, str(JS)],
        input=json.dumps({"data": FILE, "decays": [d[:2] for d in DECAYS], "ctau": CTAU, "sources": SOURCES}),
        capture_output=True, text=True, check=True, timeout=120,
    )
    return json.loads(run.stdout)


def test_each_decay_breaks_exactly_the_laws_listed(out: dict) -> None:
    assert len(DECAYS) >= 30
    wrong = [(d[0], d[1], d[2], got["broken"]) for d, got in zip(DECAYS, out["decays"]) if got["broken"] != d[2]]
    assert not wrong
    by = {(d[0], d[1]): got for d, got in zip(DECAYS, out["decays"])}
    assert by[("p", "n e+ nu-e")]["words"].endswith("forbidden. It breaks energy and momentum conservation.")
    assert by[("p", "e+ pi0")]["words"] == "p \u2192 e\u207a \u03c0\u2070: forbidden. It breaks baryon number and electron lepton number."
    assert by[("n", "p e- anti-nu-e")]["words"].endswith("allowed by the laws checked here.")
    assert any("off-shell" in note for note in by[("h", "z z")]["notes"])
    assert not any("off-shell" in note for note in by[("p", "n e+ nu-e")]["notes"])
    assert any("at least two" in note for note in by[("p", "p")]["notes"])
    # a photon has no rest frame: the page must not speak of it "at rest"
    assert any("no rest frame" in note for note in by[("gamma", "e+ e-")]["notes"])
    assert not any("at rest" in note for note in by[("gamma", "e+ e-")]["notes"])


def test_antiparticles_mirror_their_particles(out: dict) -> None:
    assert out["conj"] == []
    assert out["count"] > 45


def test_the_published_kaon_reproduces_the_papers_flight(out: dict) -> None:
    start, way = out["start"], out["way"]
    assert (start["parent"], start["daughters"], start["p"]) == ("ks", ["pi+", "pi-"], 0.110)
    assert start["d"] == pytest.approx(0.006)
    # by hand: 110 / 497.611 * 299 792 458 m/s * 0.8954e-10 s
    assert way["length"] == pytest.approx(110 / 497.611 * 299792458 * 0.8954e-10, rel=1e-12)
    assert way["length"] == pytest.approx(0.006, rel=0.02)          # "tau_S ~ 0.6 cm"


def test_the_printed_momenta_of_the_listed_decays(out: dict) -> None:
    two = [row for row in out["listed"] if row["star"] is not None]
    assert len(two) >= 15
    assert all(row["allowed"] for row in out["listed"])
    # printed in MeV/c as a whole number, from masses the table may give more precisely
    off = [row for row in two if abs(row["star"] - row["printed"]) > 1]
    assert not off
    assert all(broken for broken in out["searches"])               # what was searched for is forbidden here


def test_the_printed_ctau(out: dict) -> None:
    for particle, printed in CTAU.items():
        assert out["ctau"][particle] == pytest.approx(printed, rel=1.5e-3), particle
    assert out["widths"]["z"] == pytest.approx(197.3269804e-15 / 2495.5)
    assert out["widths"]["jpsi"] == pytest.approx(197.3269804e-15 / 0.0926)


def test_the_listed_line_says_what_the_table_prints(out: dict) -> None:
    lines = out["lines"]
    # H is printed as a plain fraction, not in per cent
    assert "a fraction (2.50 \u00b1 0.20) \u00d7 10\u207b\u00b3 of all decays" in lines["h"] and "%" not in lines["h"]
    assert "(69.20 \u00b1 0.05% of the time)" in lines["ks"] and "206 MeV/c for each product" in lines["ks"]
    # three bodies: the table's p is the largest momentum of any product
    assert "as its charge conjugate" in lines["mu+"] and "at most 53 MeV/c" in lines["mu+"]
    assert "at most 1 MeV/c" in lines["n"]
    assert "published largest momentum of any product (fraction of decays in the quote)" in out["largest"]


def test_the_ends(out: dict) -> None:
    proton, electron, photon, neutrino = out["stable"]
    assert proton["stable"] and electron["stable"] and photon is None and neutrino is None
    assert out["rest"] == 0
    assert out["surviving"][0] == pytest.approx(0.36787944117)
    assert out["surviving"][1:] == [0, 1]
    assert out["lengths"] == ["5.93 mm", "2.63 \u00d7 10\u2078 km", "0.00216 fm", "1 m"]
    assert out["clamp"]["parent"] == "ks" and out["clamp"]["daughters"] == ["pi+", "pi-"]
    assert out["clamp"]["p"] == 10000 and out["clamp"]["d"] == 1e-18


def test_the_download_holds_inputs_outputs_and_sources(out: dict) -> None:
    text = out["csv"].lstrip("\ufeff")
    rows = list(csv.reader(io.StringIO("\n".join(l for l in text.splitlines() if not l.startswith("#")))))
    assert rows[0] == ["kind", "quantity", "value", "unit", "source_id", "reference", "quote", "locator"]
    body = [dict(zip(rows[0], row)) for row in rows[1:]]
    by = {(r["kind"], r["quantity"]): r for r in body}
    assert by[("input", "momentum of the parent")]["value"] == "0.11"
    assert float(by[("output", "mean flight length")]["value"]) == pytest.approx(0.005934, rel=1e-3)
    # everything the page works out is in the file, and so are the detector radii it draws
    assert float(by[("output", "c tau")]["value"]) == pytest.approx(0.0268434, rel=1e-4)
    assert float(by[("output", "beta")]["value"]) == pytest.approx(0.21585, rel=1e-4)
    assert float(by[("output", "gamma")]["value"]) == pytest.approx(1.02414, rel=1e-4)
    assert by[("published", "radius: KLOE drift chamber inner wall")]["value"] == "25"
    published = [r for r in body if r["kind"] == "published"]
    assert len(published) >= 10
    for row in published:
        assert row["source_id"] in SOURCES and row["reference"] and row["quote"] and row["locator"], row
    assert by[("published", "published mean flight (KLOE case)")]["reference"] == "arXiv:1002.2572"
    assert "arXiv:1002.2572" in out["cite"] and "Summary Tables" in out["cite"]
    assert out["bib"].count("@misc{") >= 3 and "eprint = {1002.2572}" in out["bib"]


def test_every_value_is_sourced_and_the_quote_holds_the_printed_number() -> None:
    reader = models._decay(FILE)
    assert reader.problems == []
    assert len(reader.sourced) > 80
    for row in FILE["decays"]:                                     # the momentum is the last column printed
        assert float(row["momentum"]["quote"].split()[-1]) == row["momentum"]["value"], row["parent"]
    higgs = next(p for p in FILE["particles"] if p["id"] == "h")
    assert "assumes equal" in higgs["width"]["quote"]              # not a direct measurement
    for _, node in reader.sourced:
        assert node["quote"].strip() and node["locator"].strip()
        assert all(source in SOURCES for source in node["sources"])


@pytest.mark.parametrize("change", [
    lambda r: r["particles"][1]["mass"].__setitem__("value", 105.7),
    lambda r: r["particles"][1]["mass"].__setitem__("quote", "Mass m = 106 MeV"),
    lambda r: r["particles"][1]["mass"].pop("quote"),
    lambda r: r["decays"][0].__setitem__("daughters", ["pi+", "nobody"]),
    lambda r: r["particles"][1].__setitem__("id", "e-"),
    lambda r: r["published"].pop("flight"),
])
def test_the_validator_rejects_a_broken_file(change) -> None:
    broken = copy.deepcopy(FILE)
    change(broken)
    assert any(level == "error" for *_, level in models._decay(broken).problems)
