"""Official websites: the records carry them with a source, and every panel shows them."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ATLAS = ROOT / 'data' / 'atlas'
PANELS = (ROOT / 'static' / 'atlas' / 'js' / 'panels.js').read_text(encoding='utf-8')

WELL_KNOWN = {
    'experiments': ['nova', 'daya-bay', 'kamland-zen', 'icarus', 'microboone', 'miniboone', 'hawc', 'magic', 'kamiokande'],
    'accelerators': ['fermilab-tevatron', 'fermilab-main-injector', 'bevatron', 'cosmotron', 'j-parc-main-ring', 'psi-hipa'],
}


def test_well_known_records_have_a_sourced_website():
    for kind, slugs in WELL_KNOWN.items():
        for slug in slugs:
            record = json.loads((ATLAS / kind / f'{slug}.json').read_text(encoding='utf-8'))
            site = record['links']['website']
            assert site and site['value'].startswith('http'), slug
            assert site['sources'] and set(site['sources']) <= set(record['sources']), slug
            for source in site['sources']:
                assert (ATLAS / 'sources' / f"{source.removeprefix('src:')}.json").exists(), source


def test_every_panel_that_holds_a_website_shows_it():
    for renderer in ('renderFacility', 'renderExperiment', 'renderCollaboration', 'renderDetector', 'renderAccelerator'):
        start = PANELS.index(f'async function {renderer}(')
        end = re.compile(r'^}', re.M).search(PANELS, start).end()
        assert "sections.add('Official links', officialLinks(" in PANELS[start:end], renderer
