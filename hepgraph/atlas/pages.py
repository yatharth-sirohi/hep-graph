"""The title, description and address of every Atlas page, for link previews and search engines.

The Atlas is drawn in the browser, so a crawler (or the program that draws a preview when
somebody pastes a link) sees only what the server put in the HTML.  Three pieces share this
module:

  * `build_pages()` runs in the bundle build and writes `generated/pages.json`: for every
    page the Atlas has, `path -> [title, description]`.
  * `PageIndex` reads that file in the server and says what an address is.
  * `render()`, `sitemap()` and `robots()` turn it into HTML, XML and text.

The browser sets the same titles as the reader moves about (static/atlas/js/page-title.js);
tests/test_atlas_pages.py runs both and compares them.
"""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
import html
import json
from pathlib import Path
import re
import threading
from typing import Any
import urllib.parse
from xml.sax.saxutils import escape as xml_escape

from . import models, plots

SITE_NAME = 'HEP Atlas'
ATLAS_ROOT = '/atlas'
SHARE_IMAGE = '/atlas/share.jpg'
SHARE_IMAGE_ALT = 'The HEP Atlas globe, with particle-physics laboratories and experiments marked on it'

HOME_TITLE = 'HEP Atlas · Explore facilities, experiments and results'
HOME_TEXT = ('A 3D globe of particle and astroparticle physics: facilities, experiments and results, '
             'each fact with its source. Partial coverage, not a registry.')

#: What a link preview shows before it cuts: the preview title and the description.
TITLE_MAX, TEXT_MAX = 60, 160

#: The lists, which are the globe's address with `?m=`.
LIST_PAGES = {
    'results': ('Results', 'What particle-physics experiments found, landmarks first: the Higgs boson, the top '
                           'quark, neutrino oscillations and hundreds more, each with its paper.'),
    'topic': ('Topics', 'Particle physics by question: neutrino oscillations, dark matter, the Higgs boson and '
                        'more, with the experiments that work on each.'),
    'docs': ('Documents', 'Design reports and detector papers of the facilities and experiments in the Atlas.'),
    'tours': ('Guided tours', 'Short, sourced walks through particle physics on a globe: the Higgs hunt, neutrino '
                              'beams through the Earth, dark matter underground and more.'),
}

#: The figures with an address of their own (static/atlas/js/views/registry.js has the titles).
VIEW_PAGES = {
    'view/underground': ('Going underground', 'Underground laboratories by depth: how rock overhead cuts the '
                                              'cosmic-ray muons that would drown a dark matter or neutrino signal.'),
    'view/energy-frontier': ('The energy frontier', 'Collider and accelerator energies against the year each '
                                                    'machine started, from the 1950s to today.'),
    'view/energy-frontier/collision': ('Collision energies', 'Why colliding two beams reaches far higher energies '
                                                             'than hitting a fixed target: work it out with your own beam energy.'),
    'view/results-story': ('Results as a story', 'Landmark results of particle physics on a timeline, one lane for each topic.'),
    'view/limits/wimp-si': ('WIMP exclusion plot', 'How far dark matter searches have ruled out WIMPs: published '
                                                   'limits from LZ, XENONnT and PandaX-4T on one plot.'),
    'view/activities': ('Things to do', 'Short things to try in the Atlas, such as firing a particle into a '
                                          'detector to see which layer stops it.'),
    'view/sees': ('What the detector sees', 'A made-up particle lights the sensors of a real detector: a ring '
                                              'of light in Super-Kamiokande, or strings in IceCube.'),
    'view/sees/super-kamiokande': ('What Super-Kamiokande sees: a ring of light',
                                   'The ring a made-up muon or electron lights on the wall of Super-Kamiokande.'),
    'view/sees/icecube': ('What IceCube sees: strings lighting up',
                          'A made-up muon track or cascade lights the sensors on IceCube\'s strings in time order.'),
    'view/sees/lhcb': ('What LHCb sees: layer after layer',
                       'A made-up muon, electron, photon or pion leaves signals in the layers of LHCb.'),
    'view/sees/nova-far-detector': ('What NOvA sees: tracks in crossed cells',
                                    'A made-up muon or electron lights the liquid-scintillator cells of NOvA.'),
    'view/sees/lz': ('What LZ sees: two flashes in liquid xenon',
                     'A made-up hit in LZ gives a prompt flash and a delayed one on its light sensors.'),
    'view/sees/juno': ('What JUNO sees: a glowing sphere',
                       'A made-up antineutrino event lights the sensors around JUNO\'s liquid scintillator.'),
    'view/sees/pierre-auger-observatory': ('What Pierre Auger sees: an air shower',
                                           'A made-up cosmic-ray shower reaches water tanks spread over the plain.'),
    'view/detector-scale': ('Detector line-up', 'Particle detectors drawn side by side at the same scale, next to a person.'),
    'view/discovery/higgs': ('Watch a discovery grow: the Higgs boson',
                             'Made-up events fill a mass histogram until the bump stands out. See why five sigma takes data.'),
    'view/bend': ('Bend a track: how a magnet measures momentum',
                  'Send one particle through the trackers of CMS, ATLAS and ALICE, change its momentum, the field and '
                  'the radius, and see how far its path bows and how well the momentum is measured.'),
    'view/decay-check': ('Can this decay happen? And how far does it fly?',
                         'Pick a particle and its decay products, check charge, baryon number, lepton numbers and '
                         'energy, then see how far it flies at your momentum.'),
    'view/supernova-1987a': ('The 1987 supernova, neutrino by neutrino',
                             'Play back the neutrinos from the 1987 supernova at true speed, then give the neutrino a '
                             'mass and see when each would have left the star.'),
    'view/one-second': ('One second at the LHC', 'Set the LHC’s energy and luminosity and see the collisions, W, Z, top and '
                                                 'Higgs made in one second, and the few events ATLAS and CMS keep.'),
    **{f'view/error-budget/{slug}': (f'What the plus-or-minus is made of: {name}',
                                     f'Split each published uncertainty of the {what} into its statistical and '
                                     'systematic parts, and see what more data would change.')
       for slug, name, what in (('higgs-mass', 'the Higgs mass', 'Higgs boson mass'), ('w-mass', 'the W mass', 'W boson mass'),
                                ('theta13', 'θ₁₃', 'neutrino mixing angle θ₁₃'),
                                ('muon-g-2', 'the muon g−2', 'muon’s magnetic anomaly'))},
    'view/error-budget': ('What the plus-or-minus is made of', 'Split published uncertainties into statistical and '
                          'systematic parts, and see what more data would change.'),
    'view/find-particle': ('Find a particle in real collision data',
                           'Real CMS muon pairs from CERN Open Data: cut them and watch the J/psi, the upsilon and the Z stand out.'),
    'view/set-limit': ('Set the proton-lifetime limit yourself',
                       'Set the exposure, efficiency, background and events seen, and see the 90% limit on proton decay '
                       'beside the published Super-Kamiokande limits.'),
    'view/frontier': ('Today’s best, and what comes next',
                      'For double-beta decay, muon-to-electron conversion, dark matter and neutrino oscillation: the best '
                      'result today, the goals stated for the next experiments and the factor between them.'),
    'view/discovery/z': ('Watch a discovery grow: the Z boson',
                         'The 1983 discovery: a handful of events on almost no background, made-up and as published.'),
    'view/discovery/w': ('Watch a discovery grow: the W boson',
                         'The 1983 discovery: single electrons with missing energy, made-up and as published.'),
    'view/discovery/top': ('Watch a discovery grow: the top quark',
                           'Step through what CDF and D0 published, from first evidence to the mass, with every value sourced.'),
    'view/discovery/oscillation': ('Watch a discovery grow: neutrino oscillation',
                                   'Up-going against down-going neutrinos, then solar and laboratory results, as published.'),
    'view/baseline': ('Why each neutrino experiment sits where it does',
                      'Distance against neutrino energy: change the distance, energy or mass splitting and see where '
                      'reactor and beam experiments stand.'),
    'view/near-far': ('Measure theta-13 with a near and a far detector',
                      'Fit Daya Bay\u2019s 2012 counts for sin\u00b22\u03b8\u2081\u2083, switch the near detectors off, and change '
                      'the days of data and the uncertainties.'),
    'view/z-peak': ('Count the neutrino families from the Z peak',
                    'Change the height of the Z resonance measured at LEP and see the number of light neutrino '
                    'species respond, with the published figures and their sources.'),
    'view/half-life-to-mass': ('From a half-life limit to a neutrino mass',
                               'Turn a half-life limit on neutrinoless double-beta decay into a limit on the '
                               'neutrino mass: choose the isotope, the nuclear matrix element and gA.'),
    'view/muon-wiggle': ('The muon g-2 storage ring: field, momentum, counts',
                         'Change the field, the muon momentum and the number of decays of a muon g-2 ring, and see '
                         'the wiggle, the statistical precision and the electric-field shift respond.'),
    'view/tritium-endpoint': ('Weigh the neutrino at the tritium endpoint',
                              'Change the neutrino mass and see the end of the tritium spectrum answer, then turn a fit '
                              'into the upper limit KATRIN publishes.'),
    'view/double-beta-reach': ('How big and how clean must a double-beta experiment be',
                               'Change the isotope, exposure, background and resolution of a search for neutrinoless '
                               'double-beta decay and see the half-life and neutrino mass it reaches, beside published figures.'),
    'view/recoils': ('Would a dark-matter detector have seen it?',
                     'Set a WIMP mass, cross-section, exposure, threshold and target, see the recoils and the events '
                     'expected, and compare with the limit LZ published.'),
    'view/count-to-rate': ('From a handful of events to a branching ratio',
                           'Set the events seen, the background and the sensitivity of a rare kaon search, and see the limit '
                           'or the branching ratio they give beside the published NA62 and KOTO results.'),
    'view/flavour-reach': ('Three muon searches, one new physics',
                           'Compare the mass scale that muon to electron searches reach: change the kind of new physics '
                           'and how rare a decay each search can see, and see which reaches furthest.'),
    'view/g-2-inputs': ('Muon g−2: choose the theory input',
                        'Choose which hadronic calculation the muon g−2 prediction rests on and watch the difference '
                        'from experiment, and its number of sigma, change.'),
    'view/cp-counts': ('CP violation or mass ordering? T2K and NOvA event counts',
                       'Change the CP phase, the mass ordering and the exposure, and compare the electron-neutrino '
                       'counts T2K and NOvA should see with the counts they published.'),
    'view/sterile-consistency': ('One sterile neutrino, three kinds of experiment',
                                 'Choose the mixings and mass of a sterile neutrino and see which published searches, '
                                 'of electron, appearance and muon neutrinos, rule that point out.'),
    'view/neutron-edm': ('The four knobs of a neutron electric-dipole search',
                         'Change the electric field, the precession time, the neutron count and the fringe visibility, '
                         'and compare the sensitivity with the published neutron electric dipole limits.'),
    'view/time-of-flight': ('Tell a kaon from a pion by timing it',
                            'Time a particle over a few metres and see up to what momentum a pion, a kaon and a '
                            'proton can be told apart, with the figures of ALICE and STAR.'),
    'view/solar-neutrinos-three': ('The missing solar neutrinos, from three reactions',
                                   'Change the flux from the Sun and the share that stays electron type, and test your '
                                   'point against the three reactions the SNO experiment measured in heavy water.'),
    'view/cosmic-ray-count': ('How much ground for the highest-energy cosmic rays?',
                              'Change the area of an air-shower array, the years, the sky it accepts and the energy, and '
                              'see how many cosmic rays it would count, from the Pierre Auger spectrum.'),
    'view/powers': ('Powers of ten', 'Zoom from a person to the CMS detector, its cavern, the LHC ring and the '
                                     'Earth, every size drawn to scale from a source.'),
    **{f'view/agree/{path}': (f'Do these measurements agree? {what}',  # the words of the plot's record, as registry.js
                             f'Tick published {of} and combine them: weighted average, chi-square, p-value '
                             'and scale factor, with every value sourced.')
       for path, what, of in (  # views/agree-model.js PANELS
           ('w-mass', 'The mass of the W boson', 'measurements of the W boson mass'),
           ('w-mass/first', 'The mass of the W boson: First measurements', 'first measurements of the W boson mass'),
           ('higgs-mass', 'The mass of the Higgs boson', 'measurements of the Higgs boson mass'),
           ('muon-g-2/value', 'The muon’s magnetism: The size of the extra magnetism',
            'measurements of the muon anomalous magnetic moment'),
           *((f'neutrino-mixing/{panel}', f'Neutrino mixing over time: {title}', f'values of the neutrino {of}')
             for panel, title, of in (
                 ('dm2-32', 'Mass splitting |Δm²₃₂|', 'mass splitting Δm²₃₂'),
                 ('theta23', 'Mixing angle θ₂₃', 'mixing angle θ₂₃'),
                 ('theta13', 'Mixing angle θ₁₃', 'mixing angle θ₁₃'),
                 ('dm2-21', 'Mass splitting Δm²₂₁', 'mass splitting Δm²₂₁'),
                 ('theta12', 'Mixing angle θ₁₂', 'mixing angle θ₁₂'))))},
    'view/kit': ('Seminar kit', 'Collect plots, detector pictures, comparisons and results for one talk, then download '
                              'the pictures, captions, numbers and BibTeX.'),
    'view/combine/w-mass': ('Combine the W mass with shared uncertainties',  # as registry.js writes it
                            'Put five W boson mass results together with their shared proton-structure errors: '
                            'choose experiments and PDF set, and compare with the published row.'),
    'view/design': ('Design a detector', 'Choose a tracker, a magnet coil, calorimeters and muon chambers, order them, '
                                         'and see which particles the detector can name. A rule-of-thumb drawing.'),
}
#: Views whose argument is free (a set of experiments, a researcher): any argument opens
#: them, and none is a page to list in a search engine.
FREE_VIEWS = {
    'compare': ('Compare experiments', 'Two to four experiments side by side: dates, size, energy, place and people, each with its source.'),
    'person': ('Researcher on the Atlas', 'Where the Atlas places one HEP Graph researcher.'),
    'room': ('Two detectors in one room', 'Two particle detectors side by side at the same scale, with a person, a bus and a building.'),
}
#: Short address of a view that has several pages -> the page it opens (as SHORT_VIEWS in js/state.js).
SHORT_VIEWS = {
    'agree': 'agree/w-mass', 'agree/w-mass/main': 'agree/w-mass', 'agree/higgs-mass/main': 'agree/higgs-mass',
    'agree/muon-g-2': 'agree/muon-g-2/value', 'agree/neutrino-mixing': 'agree/neutrino-mixing/dm2-32',
    'combine': 'combine/w-mass', 'discovery': 'discovery/higgs', 'limits': 'limits/wimp-si', 'ride': 'ride/lhc',
}
RESULTS_STORY, BEAM_SECTION = 'results-story', 'beam-section'
DEFAULT_SHAFT_SITE = 'snolab-underground-lab'  # views/shaft-model.js DEFAULT_SITE
BEAM_TITLE = 'Beam through the Earth'

#: Bundle table -> route type of the records in atlas.json.
ATLAS_TABLES = {
    'facilities': 'facility', 'experiments': 'experiment', 'collaborations': 'collaboration', 'topics': 'topic',
    'sites': 'site', 'detectors': 'detector', 'accelerators': 'accelerator', 'beamlines': 'beamline',
}
#: Records whose title carries the acronym they are known by. (An institution's acronym is
#: seldom known outside its country, and several share one.)
ACRONYM_TYPES = frozenset({'facility', 'experiment', 'collaboration', 'site', 'detector', 'accelerator', 'beamline'})
KIND_NOUNS = {
    'facility': 'facility', 'experiment': 'experiment', 'collaboration': 'collaboration', 'topic': 'physics topic',
    'site': 'site', 'detector': 'detector', 'accelerator': 'accelerator', 'beamline': 'beamline',
    'institution': 'institution', 'result': 'result', 'document': 'document',
}


# --------------------------------------------------------------------- titles

_SYMBOLS = {
    'alpha': 'α', 'beta': 'β', 'gamma': 'γ', 'delta': 'δ', 'epsilon': 'ε', 'varepsilon': 'ε', 'eta': 'η', 'theta': 'θ',
    'kappa': 'κ', 'lambda': 'λ', 'mu': 'μ', 'nu': 'ν', 'xi': 'ξ', 'pi': 'π', 'rho': 'ρ', 'sigma': 'σ', 'tau': 'τ',
    'phi': 'φ', 'chi': 'χ', 'psi': 'ψ', 'omega': 'ω', 'Upsilon': 'Υ', 'Gamma': 'Γ', 'Delta': 'Δ', 'Lambda': 'Λ', 'Xi': 'Ξ',
    'Sigma': 'Σ', 'Phi': 'Φ', 'Psi': 'Ψ', 'Omega': 'Ω', 'ell': 'ℓ', 'infty': '∞', 'circ': '°', 'prime': '′', 'ast': '∗',
    ',': ' ', ';': ' ', ':': ' ', ' ': ' ', '!': '', '%': '%', '&': '&', '_': '_', '#': '#', '$': '$',
}
_SPACED = {
    'pm': '±', 'mp': '∓', 'times': '×', 'cdot': '·', 'to': '→', 'rightarrow': '→', 'le': '≤', 'leq': '≤', 'ge': '≥',
    'geq': '≥', 'sim': '∼', 'approx': '≈', 'simeq': '≃', 'neq': '≠',
}
_ACCENTS = {'bar': '\u0304', 'overline': '\u0304', 'hat': '\u0302', 'tilde': '\u0303', 'vec': '\u20d7'}
_UPRIGHT = frozenset({'mathrm', 'mathit', 'mathbf', 'mathsf', 'mathcal', 'mathbb', 'text', 'textrm', 'textit',
                      'textbf', 'boldsymbol', 'bm', 'rm', 'it', 'bf', 'left', 'right'})
_SUP = dict(zip('0123456789+−-=()ni*′°', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ⁿⁱ*′°'))
_SUB = dict(zip('0123456789+−-=()aeoxhklmnpstijruv', '₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎ₐₑₒₓₕₖₗₘₙₚₛₜᵢⱼᵣᵤᵥ'))
_HAS_TEX = re.compile(r'\$|\\[A-Za-z%&#_{}\\,;:! |]|[\^_]\{')


def plain_name(text: str) -> str:
    """A name with the TeX of an arXiv title made readable: `C$_3$F$_8$` -> `C₃F₈`.

    The same conversion as tex.js's readableText, for the short formulas titles hold."""
    if not _HAS_TEX.search(text or ''):
        return text or ''
    return re.sub(r'\s+', ' ', _tex(text, False)).strip()


def _tex(source: str, in_math: bool) -> str:
    out: list[str] = []
    i = 0

    def argument(at: int) -> tuple[str, int]:
        while source[at:at + 1] == ' ':
            at += 1
        if source[at:at + 1] == '{':
            depth, end = 1, at + 1
            while end < len(source) and depth:
                depth += {'{': 1, '}': -1}.get(source[end], 0)
                end += 1
            return source[at + 1:end - 1], end
        found = re.match(r'\\(?:[A-Za-z]+|.)|.', source[at:], re.S)
        return (found.group(), at + found.end()) if found else ('', at)

    while i < len(source):
        char = source[i]
        if char == '$':
            in_math = not in_math
            i += 1
        elif char == '\\':
            name = re.match(r'[A-Za-z]+|.?', source[i + 1:], re.S).group()
            i += 1 + len(name)
            if name.isalpha():
                while source[i:i + 1] in (' ', '\n') and source[i:i + 1]:
                    i += 1
            if name in _ACCENTS:
                inner, i = argument(i)
                out.append(''.join(c + _ACCENTS[name] for c in _tex(inner, in_math)))
            elif name in _SPACED:
                out.append(f' {_SPACED[name]} ' if in_math else _SPACED[name])
            elif name == 'sqrt':
                inner, i = argument(i)
                text = re.sub(r'[_^]\((\w+)\)', r'\1', _tex(inner, in_math))   # √sNN, as tex.js writes it
                out.append(f'√({text})' if len(text) > 1 and re.search(r'[+\-−\s]', text) else f'√{text}')
            elif name not in _UPRIGHT:
                out.append(_SYMBOLS.get(name, name))
        elif char in '^_':
            inner, i = argument(i + 1)
            text = _tex(inner, True)
            table = _SUP if char == '^' else _SUB
            squeezed = re.sub(r'\s+', '', text)
            out.append(''.join(table[c] for c in squeezed) if all(c in table for c in squeezed) else f'{char}({text})')
        elif char in '{}':
            i += 1
        else:
            out.append({'~': ' '}.get(char) or ({'-': '−', "'": '′'}.get(char, char) if in_math else char))
            i += 1
    return ''.join(out)


def acronym(record: dict) -> str | None:
    """The first alias that is an acronym of the name, for a name that does not already show it."""
    name = record.get('name') or ''
    if len(re.findall(r'[A-Za-zÀ-ž]+', name)) < 3:
        return None
    letters = re.sub(r'[^A-Z0-9]', '', name.upper())
    for alias in record.get('aliases') or []:
        if not re.fullmatch(r'[A-Z][A-Z0-9-]{1,11}', alias) or alias.lower() in name.lower():
            continue
        at = 0
        for char in alias.replace('-', ''):     # every letter of the acronym, in order, in the name
            at = letters.find(char, at) + 1
            if not at:
                break
        else:
            return alias
    return None


def record_title(entity_type: str, record: dict) -> str:
    name = plain_name(record.get('name') or record.get('title') or record.get('id') or '')
    short = acronym(record) if entity_type in ACRONYM_TYPES else None
    return f'{name} ({short})' if short else name


# ----------------------------------------------------------- what a preview holds

# A full stop that does not end a sentence: "e.g.", "U.S.", "St.".
_SENTENCE_END = re.compile(r'(?<![. (][A-Za-z])(?<!\bvs)(?<!\bSt)(?<!\bDr)(?<!\bMt)(?<!\bapprox)[.!?](?= +[A-Z0-9])')


def _cut(text: str, room: int) -> str:
    """At most `room` characters, cut at a word and marked as cut."""
    if len(text) <= room:
        return text
    head = text[:room - 1]
    if text[room - 1] != ' ' and ' ' in head:
        head = head.rsplit(' ', 1)[0]
    head = head.rstrip(' ,;:-–—(')
    if head.count('(') > head.count(')') and head.rindex('(') > len(head) // 2:
        head = head[:head.rindex('(')].rstrip(' ,;:-–—')
    return f'{head}…'


def fit_text(text: str, room: int = TEXT_MAX) -> str:
    """A description that a preview shows whole: whole sentences where they say enough,
    or else the start of the text, cut at a word."""
    text = re.sub(r'\s+', ' ', text or '').strip()
    if len(text) <= room:
        return text
    ends = [m.end() for m in _SENTENCE_END.finditer(text) if m.end() <= room]
    return text[:ends[-1]] if ends and ends[-1] >= room // 2 else _cut(text, room)


MODEL_TAILS = (', inside and out', ', its outline', ', one part of it', ', its main sensitive volume')


def fit_title(title: str, extra: str = '') -> str:
    """A preview title of at most TITLE_MAX characters, ending in `extra`.  A model page
    keeps what follows its name (", inside and out", ", its outline", ...)."."""
    tail = next((t for t in MODEL_TAILS if title.endswith(t)), None)
    if tail:
        title, extra = title[:-len(tail)], tail + extra
    return _cut(title, TITLE_MAX - len(extra)) + extra


#: An institution's description, "A research institute in Kyiv, Ukraine.", names its city.
_PLACE = re.compile(r'An? [a-z ]+ in ([^,.]+)[,.]')

#: Which of two pages with one name keeps it bare (the rest say what they are).
_FIRST_NAMED = ('view', 'tour', 'topic', 'facility', 'experiment')


_CLAUSE = re.compile(r'(?:(?<=[:,]) |(?<= )(?=(?:to|from|with|in|at|of|for) ))')


def _last_words(title: str) -> str | None:
    """The end of a long title, from a comma, a colon or a small word: "Gruppo Collegato di
    Siena", "to 127 ppb". The longest that leaves half of a preview to the title's start,
    or else a third."""
    ends = [title[m.end():] for m in _CLAUSE.finditer(title)]
    return next((end for room in (TITLE_MAX // 2, TITLE_MAX * 2 // 3) for end in ends if len(end) <= room), None)


def _both_ends(title: str) -> str | None:
    """A long title with its middle left out."""
    end = _last_words(title)
    return f'{_cut(title, TITLE_MAX - len(end) - 1)} {end}' if end else None


def share_titles(pages: dict[str, list[str]]) -> dict[str, str]:
    """path -> preview title, for every page whose preview title is not its tab title: a long
    name is cut (in the middle, where two names begin alike), and of pages with one name
    all but one say what tells them apart."""
    taken = {title for title, _ in LIST_PAGES.values()} | {HOME_TITLE}
    out: dict[str, str] = {}
    alike: dict[str, set[str]] = {}
    for title, _ in pages.values():
        alike.setdefault(fit_title(title), set()).add(title)

    def order(path: str) -> tuple:
        kind = path.partition('/')[0]
        rank = _FIRST_NAMED.index(kind) if kind in _FIRST_NAMED else len(_FIRST_NAMED)
        return rank, path.count('/'), path

    for path in sorted(pages, key=order):
        title, kind = pages[path][0], path.partition('/')[0]
        slug = path.rsplit('/', 1)[-1]
        if path == 'view/shaft':     # the same ride as the default laboratory's own address
            title = 'Shaft ride down to an underground laboratory'
        if path.count('/') == 3 and path.startswith('view/plot/') and len(title) > TITLE_MAX:
            whole = pages.get(path.rpartition('/')[0], [''])[0]     # the panel's own name first
            if title.startswith(f'{whole}: '):
                title = f'{title[len(whole) + 2:]} · {whole}'
        noun = 'paper' if kind == 'document' else 'chart' if path.startswith('view/plot/') else KIND_NOUNS.get(kind, 'page')
        if noun == 'site' and 'site' in title.lower():     # "Hanford Site (site)"
            noun = 'location'
        words = [w for w in slug.split('-') if w.lower() not in title.lower()]
        tries = [fit_title(title), fit_title(title, f' ({noun})')]
        if len(alike.get(fit_title(title), ())) > 1 and (ends := _both_ends(title)):
            tries.insert(0, ends)
        place = _PLACE.match(pages[path][1]) if kind == 'institution' else None
        if place:       # two institutes with one name: the city, not the word "institution"
            tries.insert(-1, fit_title(title, f' ({place.group(1)})'))
        if words:
            tries.append(fit_title(title, f' ({" ".join(words[-3:])})'))
        found = next((t for t in tries if t not in taken), None)
        number = 2
        while found is None:
            t = fit_title(title, f' ({noun} {number})')
            found, number = (t if t not in taken else None), number + 1
        taken.add(found)
        if found != pages[path][0]:
            out[path] = found
    return out


# ----------------------------------------------- descriptions built from bundles

_DRAWS = {'whole': 'The whole detector’s outline', 'outer_structure': 'The detector’s outermost structure',
          'main_volume': 'The main sensitive volume', 'part': 'One part only'}
_WALK = 'Turn it, cut it open and walk into it.'


def _what_to_do(row: dict, bundle: dict) -> str:
    """What the page offers (model3d/describe.js canCut and canWalk): a filled outline has
    neither button, and units standing on the ground are not cut."""
    if row.get('solid_outline'):
        return 'Turn it and see what is drawn.'
    kinds = {(layer.get('geom') or {}).get('kind') for layer in bundle.get('layers') or []}
    return 'Turn it and walk into it.' if kinds == {'ground_units'} else _WALK


_STATED = re.compile(r'(\d+(?:\.\d+)?)[ -](?:m|metres?)[ -](long|across|tall|wide)\b')


def _agreeing_words(about: str, size_text: str) -> str:
    """The record's sentences, less any that gives the detector a length more than 4% from
    the drawn one (ATLAS: 46 m on the record, 44 m in its paper): a preview has no room
    to explain the two."""
    drawn = {word: float(value) for value, word in _STATED.findall(size_text)}
    ends = [0, *(m.end() for m in _SENTENCE_END.finditer(about)), len(about)]
    kept = (about[a:b].strip() for a, b in zip(ends, ends[1:]))
    return ' '.join(s for s in kept if s and all(
        abs(float(value) - drawn[word]) <= 0.04 * drawn[word]
        for value, word in _STATED.findall(s) if word in drawn))


def model_text(row: dict, bundle: dict, detector: dict) -> str:
    """A model page: its size, what of the detector is drawn, what you can do, and as much
    of the detector record's own words as there is room for."""
    size = row['size_text'][:1].upper() + row['size_text'][1:]
    draws = row.get('draws') or bundle.get('draws')
    layers = [layer.get('name') for layer in bundle.get('layers') or []]
    only = re.sub(r' \([^()]*\)$', '', layers[0]) if len(layers) == 1 else ''    # it goes in brackets
    if draws == 'part':
        drawn = f'{_DRAWS[draws]} is drawn{f" ({only})" if only else ""}: {row["size_text"]}.'
    elif draws in _DRAWS:
        named = f' ({only})' if draws == 'main_volume' and only else ''
        drawn = f'{_DRAWS[draws]}{named}: {row["size_text"]}.'
    elif row.get('level') == 'shell' and len(layers) == 1:     # an outline: name what is drawn
        drawn = f'{layers[0]}: {row["size_text"]}.'
    else:
        drawn = f'{size}.'
    do = _what_to_do(row, bundle)
    text = f'{drawn} {do}'
    note = row.get('whole_note')
    if note and len(text) + 1 + len(note) <= TEXT_MAX:
        text = f'{drawn} {note} {do}'
    about = ((detector or {}).get('summary') or {}).get('plain')
    about = _agreeing_words(about or '', row['size_text'])
    room = TEXT_MAX - len(text) - 1
    if about and room >= 40:
        text = f'{text} {fit_text(about, room)}'
    return text


def model_texts(atlas_bundle: dict, bundles: dict[str, dict]) -> dict[str, str]:
    index = (bundles.get('models/index.json') or {}).get('models') or {}
    detectors = atlas_bundle.get('detectors') or {}
    out = {f'view/model/{slug}': model_text(row, bundles.get(f'models/{slug}.json') or {},
                                            detectors.get(f'detector:{slug}'))
           for slug, row in index.items()}
    out['view/models'] = (f'{len(index)} detectors to turn around, most of them to cut open and walk through, '
                          'each drawn to scale from a source.')
    return out


def plot_texts(bundles: dict[str, dict]) -> dict[str, str]:
    """A plot page: what the plot shows, and how many papers its drawn values come from.
    A panel with an introduction of its own uses that: the plot's description need not hold
    for it (neutrons, in the plot of the proton's lifetime)."""
    out: dict[str, str] = {}
    for bundle in bundles.values():
        if not isinstance(bundle.get('panels'), list):
            continue
        slug, everywhere = bundle['plot'], set()
        by_panel, own = {}, {}
        ledes = Counter(panel.get('lede') for panel in bundle['panels'])
        for panel in bundle['panels']:
            full = bundles.get(panel.get('bundle') or '', {}).get('panel', panel)
            by_panel[panel.get('id')] = {p['id'].partition('#')[0] for p in full.get('points') or []}
            everywhere |= by_panel[panel.get('id')]
            if len(bundle['panels']) > 1 and panel.get('lede') and ledes[panel['lede']] == 1:
                own[f'view/plot/{slug}/{panel.get("id")}'] = panel['lede']
        for path, found in [(f'view/plot/{slug}', everywhere),
                            *((f'view/plot/{slug}/{key}', papers) for key, papers in by_panel.items())]:
            count = len(found)
            tail = f' Results from {count} paper{"" if count == 1 else "s"}, each cited.' if count else ''
            about = bundle.get('description') or ''
            if tail:        # the tail says it
                about = about.replace(', each one cited.', '.')
            lede = fit_text(own.get(path, ''), TEXT_MAX - len(tail))
            out[path] = (lede if lede and not lede.endswith('…') else fit_text(about, TEXT_MAX - len(tail))) + tail
    return out


# ---------------------------------------------------------------- the build

def build_pages(atlas_bundle: dict, lazy: dict[str, dict], tours: dict,
                model_bundles: dict[str, dict] | None = None,
                plot_bundles: dict[str, dict] | None = None) -> dict:
    """`pages.json` from the finished bundles: `{"pages": {"experiment/dune": [title, description]}}`.

    `lazy` holds the bundles the browser loads on demand, by route type (`result`,
    `document`, `institution`).  `model_bundles` and `plot_bundles` are what the two
    builders returned (bundle path -> bundle); each module names its own pages."""
    pages: dict[str, list[str]] = {}

    def add(path: str, title: str, text: str) -> None:
        pages[path] = [title, fit_text(text) or fit_text(f'{title}, in the HEP Atlas.')]

    def add_record(entity_type: str, entity_id: str, record: dict) -> None:
        title = record_title(entity_type, record)
        summary = record.get('summary') or {}
        text = summary.get('plain') if isinstance(summary, dict) else None
        if not text and record.get('question'):      # a topic is its question
            text = record['question']
        if entity_type == 'institution':        # "A agency in Beijing, China."
            text = re.sub(r'^A (?=[aeio])', 'An ', text or '')
        add(f'{entity_type}/{entity_id.split(":", 1)[1]}', title,
            text or f'{title}: {"an" if entity_type[0] in "aei" else "a"} {KIND_NOUNS[entity_type]} in the HEP Atlas.')

    for table, entity_type in ATLAS_TABLES.items():
        for entity_id, record in (atlas_bundle.get(table) or {}).items():
            add_record(entity_type, entity_id, record)
    for entity_type, bundle in lazy.items():
        for entity_id, record in bundle.items():
            if entity_id.startswith(f'{entity_type}:'):
                add_record(entity_type, entity_id, record)
    facilities = atlas_bundle.get('facilities') or {}
    for record in (atlas_bundle.get('maps') or {}).values():
        facility = facilities.get(record.get('facility_id'))
        if facility:
            add(f'map/{record["facility_id"].split(":", 1)[1]}', f'Map of {record_title("facility", facility)}',
                (record.get('summary') or {}).get('plain')
                or f'{facility["name"]} drawn to scale: {record.get("feature_count", 0)} mapped buildings, tunnels and detectors.')
    for tour_id, tour in (tours.get('tours') or {}).items():
        add(f'tour/{tour_id.split(":", 1)[1]}', tour['name'], tour.get('summary') or '')
    for path, (title, text) in VIEW_PAGES.items():
        add(path, title, text)
    for beamline_id, record in (atlas_bundle.get('beamlines') or {}).items():
        if record.get('baselines'):
            title = f'{BEAM_TITLE}: {record["name"]}'
            add(f'view/{BEAM_SECTION}/{beamline_id.split(":", 1)[1]}', title,
                f'The path of the {record["name"]} through the Earth, drawn from the surface positions of its two ends.')
    for path, (title, text) in shaft_pages(atlas_bundle.get('sites') or {}).items():
        add(path, title, text)
    for path, (title, text) in ride_pages(atlas_bundle.get('beamlines') or {}).items():
        add(path, title, text)
    for path, (title, text) in kit_pages(model_bundles or {}).items():
        add(path, title, text)
    for path, (title, text) in {**models.pages(model_bundles or {}),            # A32
                                **plots.pages(plot_bundles or {})}.items():     # A33
        add(path, title, text)
    for path, text in {**model_texts(atlas_bundle, model_bundles or {}),
                       **plot_texts(plot_bundles or {})}.items():
        if path in pages:
            pages[path][1] = fit_text(text)
    return {'pages': dict(sorted(pages.items())), 'share': dict(sorted(share_titles(pages).items()))}


def kit_pages(bundles: dict) -> dict[str, tuple[str, str]]:
    """One `view/kit/<topic>` for each ready-made seminar kit."""
    kits = (bundles.get('models/seminar-kits.json') or {}).get('kits') or []
    return {f'view/kit/{kit["id"]}': (f'Seminar kit: {kit["title"]}', kit['lede']) for kit in kits}


def ride_pages(beamlines: dict) -> dict[str, tuple[str, str]]:
    """Ride the beam (views/ride.js): the proton's ride and one for each beam with a baseline."""
    out = {'view/ride/lhc': ('Ride the beam: a proton to a collision',
                             'Follow a proton through CERN\u2019s accelerators to a collision in the LHC, stop by stop.')}
    for beamline_id, record in beamlines.items():
        if record.get('baselines'):
            out[f'view/ride/{beamline_id.split(":", 1)[1]}'] = (
                f'Ride the beam: {record["name"]}',
                f'Follow a neutrino of the {record["name"]} through the Earth to its far detector.')
    return out


def shaft_pages(sites: dict) -> dict[str, tuple[str, str]]:
    """The shaft ride's addresses: one for each site with a muon flux and a depth both in
    metres (`depth` or `depth_rock`) and in m.w.e. (views/shaft-model.js `rideSites`), and `view/shaft` for the default."""
    out = {}
    for site_id, record in sorted(sites.items()):
        if not (record.get('muon_flux') and record.get('depth_mwe')
                and (record.get('depth') or record.get('depth_rock'))):
            continue
        name = re.sub(r'\s*\([^)]*\)| surface campus', '', record['name'])  # the ride goes below WIPP's
        text = 'Ride from the surface down to {}: the rock overhead grows and the cosmic-ray muons through your hand count down.'
        short = name if len(text.format(name)) <= TEXT_MAX else name.split(',')[0]
        row = (f'Shaft ride: {name}', text.format(short))
        slug = site_id.split(':', 1)[1]
        out[f'view/shaft/{slug}'] = row
        if slug == DEFAULT_SHAFT_SITE:
            out['view/shaft'] = row
    return out


# --------------------------------------------------------------- the server

@dataclass(frozen=True)
class Page:
    title: str
    text: str
    path: str                 # the canonical address, from the site's root
    status: int = 200
    index: bool = True        # whether a search engine should list it
    share: str = ''           # the preview title, where it is not the page's title

    @property
    def share_title(self) -> str:
        return self.share or fit_title(self.title)

    @property
    def full_title(self) -> str:
        return self.title if SITE_NAME in self.title else f'{self.title} · {SITE_NAME}'


#: The first part of a path that names a page rather than a file.
ROUTE_TYPES = frozenset(KIND_NOUNS) | {'map', 'view', 'tour'}


def route_key(path: str) -> str | None:
    """`experiment/dune` for `/atlas/experiment/dune`; '' for the globe; None for a file."""
    if path in (ATLAS_ROOT, f'{ATLAS_ROOT}/'):
        return ''
    if not path.startswith(f'{ATLAS_ROOT}/'):
        return None
    key = urllib.parse.unquote(path[len(ATLAS_ROOT) + 1:])
    kind, _, slug = key.partition('/')
    if kind not in ROUTE_TYPES or not slug.strip('/') or '..' in key or '\\' in key or any(ord(c) < 32 for c in key):
        return None
    return key.rstrip('/')


def _short_detector(row: list[str] | None) -> str:
    name = re.sub(r' \([A-Z0-9-]+\)$', '', row[0]) if row else ''
    return re.sub(r'( central)?(?<! far)(?<! near) detector$', '', name, flags=re.I)


class PageIndex:
    """`pages.json`, re-read when the file changes (a rebuild during development)."""

    def __init__(self, path: Path):
        self.path = path
        self._lock = threading.Lock()
        self._stamp: tuple | None = None
        self._pages: dict[str, list[str]] = {}
        self._share: dict[str, str] = {}

    def pages(self) -> dict[str, list[str]]:
        try:
            stat = self.path.stat()
            stamp = (stat.st_mtime_ns, stat.st_size)
        except OSError:
            return {}
        with self._lock:
            if stamp != self._stamp:
                found = json.loads(self.path.read_text(encoding='utf-8'))
                self._pages, self._share = found.get('pages') or {}, found.get('share') or {}
                self._stamp = stamp
            return self._pages

    def find(self, key: str, query: dict[str, str]) -> Page:
        """The page a route key opens. An address the Atlas does not have is a 404 page."""
        if not key:
            listed = LIST_PAGES.get(query.get('m', ''))
            if listed:
                return Page(*listed, path=f'{ATLAS_ROOT}?m={query["m"]}')
            return Page(HOME_TITLE, HOME_TEXT, path=ATLAS_ROOT)
        pages = self.pages()
        kind, _, slug = key.partition('/')
        view, _, argument = slug.partition('/')
        if kind == 'view' and slug in SHORT_VIEWS:
            key = f'view/{SHORT_VIEWS[slug]}'
        if kind == 'view' and view == 'tour' and argument:      # the same tour by its other address
            key = f'tour/{argument}'
        if kind == 'view' and view in (BEAM_SECTION, 'ride'):   # `lbnf~1`: another row of the same beam
            key = key.split('~', 1)[0]
        if key in pages:
            title, text = pages[key]
            return Page(title, text, path=f'{ATLAS_ROOT}/{urllib.parse.quote(key)}', share=self._share.get(key, ''))
        if kind == 'view' and view == RESULTS_STORY and f'topic/{argument}' in pages:
            topic, story = pages[f'topic/{argument}'][0], VIEW_PAGES[f'view/{RESULTS_STORY}']
            return Page(f'{story[0]}: {topic}', fit_text(f'Landmark results on a timeline: {topic}.'),
                        path=f'{ATLAS_ROOT}/{urllib.parse.quote(key)}')
        if kind == 'view' and view == 'room':
            names = [_short_detector(pages.get(f'detector/{slug}')) for slug in argument.split(',')]
            if len(names) == 2 and all(names) and names[0] != names[1]:     # as js/views/registry.js says it
                return Page(f'{names[0]} and {names[1]} in one room', FREE_VIEWS['room'][1],
                            path=f'{ATLAS_ROOT}/{urllib.parse.quote(key, safe="/,")}', index=False)
        if kind == 'view' and view in FREE_VIEWS:
            return Page(*FREE_VIEWS[view], path=f'{ATLAS_ROOT}/{urllib.parse.quote(key, safe="/,")}', index=False)
        if not pages:       # no page list in this data build: the browser will still find the record
            return Page(HOME_TITLE, HOME_TEXT, path=ATLAS_ROOT)
        return Page('Page not found', 'The HEP Atlas has no page at this address.', path=ATLAS_ROOT, status=404, index=False)


_HEAD = re.compile(r'<!-- page:head -->.*?<!-- /page:head -->', re.S)
_BODY = '<!-- page:body -->'


def render(shell: str, page: Page, site: str) -> str:
    """The Atlas's index.html with this page's title, description, address and preview in it."""
    title, text = html.escape(page.full_title), html.escape(page.text)
    address, image = html.escape(site + page.path), html.escape(site + SHARE_IMAGE)
    head = [
        f'<title>{title}</title>',
        f'<meta name="description" content="{text}" />',
        f'<link rel="canonical" href="{address}" />' if page.index else '<meta name="robots" content="noindex" />',
        f'<meta property="og:site_name" content="{SITE_NAME}" />',
        '<meta property="og:type" content="website" />',
        f'<meta property="og:title" content="{html.escape(page.share_title)}" />',
        f'<meta property="og:description" content="{text}" />',
        f'<meta property="og:url" content="{address}" />',
        f'<meta property="og:image" content="{image}" />',
        '<meta property="og:image:width" content="1200" />',
        '<meta property="og:image:height" content="630" />',
        f'<meta property="og:image:alt" content="{html.escape(SHARE_IMAGE_ALT)}" />',
        '<meta name="twitter:card" content="summary_large_image" />',
    ]
    body = (f'<noscript><div class="noscript-page"><h2>{html.escape(page.title)}</h2><p>{text}</p>'
            '<p>The HEP Atlas needs JavaScript to draw its globe, maps and records.</p></div></noscript>')
    shell = _HEAD.sub(lambda _: '\n    '.join(head), shell, count=1)
    return shell.replace(_BODY, body, 1)


def sitemap(index: PageIndex, site: str) -> str:
    paths = ['/', ATLAS_ROOT, f'{ATLAS_ROOT}/about.html', *(f'{ATLAS_ROOT}?m={mode}' for mode in LIST_PAGES),
             *(f'{ATLAS_ROOT}/{urllib.parse.quote(key)}' for key in index.pages())]
    rows = '\n'.join(f'<url><loc>{xml_escape(site + path)}</loc></url>' for path in paths)
    return ('<?xml version="1.0" encoding="UTF-8"?>\n'
            f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{rows}\n</urlset>\n')


def robots(site: str) -> str:
    return f'User-agent: *\nDisallow: /api/\n\nSitemap: {site}/sitemap.xml\n'
