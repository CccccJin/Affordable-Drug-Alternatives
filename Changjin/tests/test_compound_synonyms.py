import hashlib
import json

import pytest

from select_demo_compounds import write_synonyms


def test_synonym_index_preserves_collisions_and_ignores_excluded_rows(tmp_path):
    source = tmp_path / "source.csv"
    source.write_text("molecule_chembl_id,canonical_smiles,molecule_synonyms\n"
                      "CHEMBL1,CC,O n e;OTHER;Common;common\n"
                      "CHEMBL2,CCO,Common;ALIAS  TWO\n"
                      "CHEMBL3,N,Excluded\n")
    corpus = tmp_path / "compounds.json"
    corpus.write_text(json.dumps([{"id": "CHEMBL1", "n": "OTHER", "s": "CC"},
                                  {"id": "CHEMBL2", "n": "COMMON", "s": "CCO"}]))
    data = json.loads(write_synonyms(source, tmp_path).read_text())
    assert data["aliases"] == {"o n e": ["CHEMBL1"], "alias two": ["CHEMBL2"],
                               "common": ["CHEMBL1", "CHEMBL2"]}
    assert data["compounds_sha256"] == hashlib.sha256(corpus.read_bytes()).hexdigest()
    source.write_text(source.read_text().replace("CHEMBL1,CC,", "CHEMBL1,CN,"))
    with pytest.raises(ValueError, match="structure"):
        write_synonyms(source, tmp_path)
    assert json.loads((tmp_path / "synonyms.json").read_text()) == data
