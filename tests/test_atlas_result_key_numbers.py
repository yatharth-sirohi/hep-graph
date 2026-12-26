"""Result key numbers added from the papers (coverage gap: results that showed no key number).

Each sentence a reader sees under "Key value" may only state figures that its own quoted passage
states, and the number of results with no key number may not grow again.
"""

import json
import re
from pathlib import Path

RESULTS = Path(__file__).resolve().parent.parent / "data" / "atlas" / "results"

FILLED = """
a1-proton-form-factors-high-precision-2010 act-cmb-lensing-first-detection-2011
agasa-spectrum-beyond-gzk-cutoff-1998 amore-ii-lmo-calorimeters-2025 apex-test-run-search-2011
ara-in-ice-askaryan-from-cosmic-rays-2025 argo-ybj-crab-nebula-five-years-2015
atlas-hbb-observation-2018 atlas-tth-observation-2018 baikal-gvd-diffuse-astrophysical-flux-2025
cdex-1-160-evee-2018 cdex-1-limits-light-wimps-2014 cdex-10-exotic-dm-2022
cdex-10-first-results-2018 cdex-1b-annual-modulation-2019 cdms-i-exclusion-limits-2000
cdms-i-exclusion-limits-2002 cdms-ii-shallow-site-low-threshold-2010
ceres-ee-pair-production-pb-au-2005 class-90-ghz-reionization-optical-depth-2025
cms-higgs-to-bb-observation-2018 cms-higgs-to-tau-tau-observation-2018
cms-lhcb-bs-to-mumu-observation-2015 cms-tth-observation-2018 cogent-annual-modulation-2011
cogent-low-mass-excess-2010 cogent-maximum-likelihood-2014 cogent-three-years-modulation-2014
cosine-100-anais-112-combined-2025 cosine-100-annual-modulation-3-years-2022
cosine-100-full-dataset-annual-modulation-2025 cosine-100-wimp-limits-0-7-kev-2025
cosine-100u-crystal-encapsulation-2026 cosine-100u-upgrade-2025
cosinus-deep-underground-prototype-2024 cosinus-remotes-particle-discrimination-2024
cosme-solar-axion-coupling-limit-2000 cygno-first-optical-negative-ion-drift-2026
dasi-first-season-power-spectrum-2001 dm-ice17-first-data-2014
dm-ice17-muon-modulation-phosphorescence-2016 drift-iid-low-threshold-2017
drift-iid-spin-dependent-2010 dune-protodune-sp-performance-2020
eboss-final-cosmological-implications-2020 faser-dark-photon-limit-2023
genius-tf-first-naked-ge-detectors-2003 genius-tf-radon-daughter-background-2004
hades-cc-dielectron-first-measurement-2006 herab-jpsi-production-cross-section-2006
icecube-upgrade-five-strings-deployed-2026 igex-dm-improved-constraints-2001
igex-dm-new-constraints-2000 index-run1-2025 index-run2-2025 kims-csi-limits-2007
kims-csi-solar-axions-2016 magic-grb-190114c-tev-2019 milagro-10tev-excess-2008
mimac-electron-recoil-discrimination-2016 moscab-fast-neutron-detection-2021
na44-particle-production-central-pb-pb-2002 na49-pion-kaon-energy-dependence-pb-pb-2002
na49-pion-kaon-onset-of-deconfinement-2008 na60-jpsi-in-in-suppression-2007
na60-rho-spectral-function-in-in-2006 newsdm-environmental-neutron-gran-sasso-2023
nusex-nucleon-decay-candidate-1983 orpheus-ssg-nuclear-recoil-response-1994
pandax-i-low-mass-full-exposure-2015 pandax-ii-spin-dependent-2016 pico-60-fermionic-absorption-2025
pico-60-photon-mediated-2022 pico-buffer-free-prototype-2019
pierre-auger-observatory-flux-suppression-2008 pluto-upsilon-observation-1978
polarbear-b-mode-power-spectrum-2014 polarbear-lensing-evidence-2013
rosebud-canfranc-2001-report-2001 sabre-south-simulation-background-2023
sabre-south-tdr-executive-summary-2025 simple-phase-ii-first-results-2010 simple-results-2005
solid-jlab-cherenkov-maroc-readout-2026 spt-first-sz-selected-clusters-2008
sptpol-b-mode-lensing-first-detection-2013 taiga-crab-nebula-detection-2023
telescope-array-hotspot-2014 totem-d0-odderon-observation-2020 trex-dm-achievements-2023
trex-dm-argon37-calibration-2025 trex-dm-background-assessment-2018
veritas-crab-pulsar-above-100gev-2011 wa98-direct-photons-central-pb-pb-2000
xenon10-spin-dependent-2008 zeplin-i-first-limits-2005 zeplin-ii-inelastic-dark-matter-2009
zeplin-ii-spin-dependent-2007 zeplin-iii-inelastic-dark-matter-2010 zeplin-iii-spin-dependent-2009
bcdms-proton-structure-functions-1989 cplear-time-reversal-violation-1998
crystal-barrel-scalar-mesons-1997 e791-scalar-resonance-sigma-2000 emc-effect-1983
emc-proton-spin-1988 focus-d0-lifetime-difference-2000 gw170817-high-energy-neutrino-search-2017
gw170817-multi-messenger-observation-2017 kagra-geo-first-joint-observing-run-2022
ligo-gw150914-black-hole-merger-2016 nmc-gottfried-sum-1991 selex-doubly-charmed-baryon-2002
""".split()

# What is left has no single number in the claim or the abstract that was read, or could not be read.
MAX_WITHOUT_KEY_NUMBER = 108


def _record(slug: str) -> dict:
    return json.loads((RESULTS / f"{slug}.json").read_text(encoding="utf-8"))


def _spelled_out(quote: str) -> str:
    """A quote with "0.879(5)(stat.)(4)(syst.)" also spelled out: the uncertainties 0.005 and 0.004."""
    extra = []
    for number, decimals, tail in re.findall(r"(\d+\.(\d+))((?:\((?:\d+|[a-z.]+)\))+)", quote):
        extra += [f"{int(n) / 10 ** len(decimals):.{len(decimals)}f}" for n in re.findall(r"\((\d+)\)", tail)]
    return " ".join([quote, *extra])


def _figures(text: str) -> set[str]:
    """The figures in a sentence, with powers of ten kept whole and unit powers (cm^2) left out."""
    text = re.sub("[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+", lambda m: "^" + m[0].translate(str.maketrans("⁰¹²³⁴⁵⁶⁷⁸⁹⁻", "0123456789-")), text)
    text = text.replace("−", "-")
    text = text.replace("{", "").replace("}", "").replace("$", "")
    text = re.sub(r"(?<=\d)[ ,](?=\d{3}\b)", "", text)
    text = re.sub(r"(?<=cm)\s?\^?-?[23]\b|(?<=m)[23]\b|(?<=GeV)\s?\^?-1\b|(?<=[cm])\^[23]\b|/c\^?2\b|keV-1|kg-1|d-1", "", text)
    text = re.sub(r"(?<![\d.])10\s?\^(-\d+)|(?<=[×·])\s?10-(\d+)", lambda m: f" 10^-{(m[1] or m[2]).lstrip(chr(45))}", text)
    return set(re.findall(r"10\^-?\d+|\d+(?:\.\d+)?", text))


def test_filled_key_numbers_state_only_figures_their_quote_states() -> None:
    bad = {}
    for slug in FILLED:
        text = _record(slug)["key_value_text"]
        assert text["sources"] and text["quote"] and text["locator"], slug
        # arXiv's page turns "kg.days" into a link that copies as "this http URL": not the paper's words.
        assert "this http" not in text["quote"], slug
        extra = _figures(text["value"]) - _figures(_spelled_out(text["quote"]))
        if extra:
            bad[slug] = sorted(extra)
    assert not bad


def test_results_without_a_key_number_do_not_grow() -> None:
    without = [
        path.stem
        for path in RESULTS.glob("*.json")
        if not (lambda r: r.get("key_value") or r.get("key_value_text"))(json.loads(path.read_text(encoding="utf-8")))
    ]
    assert len(without) <= MAX_WITHOUT_KEY_NUMBER, sorted(without)
