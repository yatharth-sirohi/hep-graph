"""The Brookhaven muon g-2 record carries what a reader of the g-2 plot expects to find."""

from hepgraph.atlas.load import load_atlas


def test_e821_is_a_full_record():
    atlas = load_atlas()
    exp = atlas.entities['experiment']['experiment:e821']
    assert exp['links']['website']['value'].startswith('https://www.bnl.gov/')
    labels = {row['label'] for row in exp['key_specs']}
    assert {'Storage ring diameter', 'Storage ring magnetic field'} <= labels
    detector = atlas.entities['detector']['detector:e821']
    assert detector['specs'] and detector['subsystems']
    documents = [d for d in atlas.entities['document'].values() if 'experiment:e821' in d['owner_ids']]
    assert documents and documents[0]['reference']['arxiv'] == 'hep-ex/0602035'


def test_e821_and_fermilab_give_the_same_ring():
    """Fermilab reuses the Brookhaven ring, so the two records must not disagree on its size."""
    atlas = load_atlas()

    def diameter(experiment_id):
        rows = atlas.entities['experiment'][experiment_id]['key_specs']
        return next(r['quantity']['value'] for r in rows if r['label'] == 'Storage ring diameter')

    assert diameter('experiment:e821') == diameter('experiment:muon-g-2')
