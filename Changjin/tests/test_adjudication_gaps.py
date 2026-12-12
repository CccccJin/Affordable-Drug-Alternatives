"""Public adjudication with incomplete, ambiguous or conflicting identifiers.

These fixtures use a temporary database and local RxNorm responses. They also
run in CI without a downloaded FDA or UMLS release.
"""

from __future__ import annotations

import sqlite3
import sys
from contextlib import closing
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from subst_data import build_db, rxnav  # noqa: E402
from subst_data.grade import Adjudicator  # noqa: E402


@pytest.fixture
def db(tmp_path):
    path = tmp_path / "products.sqlite"
    with closing(sqlite3.connect(path)) as conn:
        conn.executescript(build_db.SCHEMA)
    return path


def _rxnav_fixture(root, ingredients, codes):
    backend = rxnav.RxNavREST(root / "rxnav.sqlite", offline=True)
    for cui, parts in ingredients.items():
        base = f"{rxnav.RXNAV_BASE}/rxcui/{cui}"
        backend.cache.put(f"{base}/properties.json", {"properties": {"tty": "SCD", "name": cui}})
        backend.cache.put(
            f"{base}/related.json?tty=IN+PIN+MIN+SCD+SBD+SCDC+DF",
            {
                "relatedGroup": {
                    "conceptGroup": [{"tty": "IN", "conceptProperties": [{"rxcui": n} for n in parts]}]
                }
            },
        )
    for cui, code in codes.items():
        backend.cache.put(
            f"{rxnav.RXNAV_BASE}/rxcui/{cui}/allProperties.json?prop=codes",
            {"propConceptGroup": {"propConcept": [{"propName": "ATC", "propValue": code}]}},
        )
    return backend


def _rrf_fixture(root, ingredients, codes):
    names, relations = [], []
    for cui, parts in ingredients.items():
        names.append("|".join([cui, "ENG", *([""] * 9), "RXNORM", "SCD", "", cui, ""]))
        for n in parts:
            names.append("|".join([n, "ENG", *([""] * 9), "RXNORM", "IN", "", n, ""]))
            relations.append(
                "|".join([n, "", "", "", cui, "", "", "has_ingredient", "", "", "RXNORM", ""])
            )
    for cui, code in codes.items():
        names.append("|".join([cui, "ENG", *([""] * 9), "ATC", "IN", code, cui, ""]))
    (root / "RXNCONSO.RRF").write_text("\n".join(names), encoding="utf-8")
    (root / "RXNREL.RRF").write_text("\n".join(relations), encoding="utf-8")
    return rxnav.RxNormRRF(root)


@pytest.mark.parametrize("backend", [_rxnav_fixture, _rrf_fixture])
def test_combination_never_inherits_one_components_atc_code(tmp_path, db, backend):
    rx = backend(
        tmp_path,
        {"10": ["1", "2"], "11": ["1"], "12": ["2", "1"]},
        {"1": "C08CA01", "2": "C03AA03", "12": "C08GA02"},
    )
    adj = Adjudicator(db, backend=rx)
    try:
        for args in [("10", "11"), ("11", "10")]:
            result = adj.judge(*args)
            assert result.rule_id == "U2", result.explain()
            assert "10" in result.label
        # A code attached to the complete combination remains usable.
        assert adj.judge("12", "11").rule_id != "U2"
    finally:
        adj.conn.close()
        if isinstance(rx, rxnav.RxNavREST):
            rx.cache.conn.close()


@pytest.mark.parametrize("other", [("1", "2"), ("2",), ()])
def test_shared_atc_code_cannot_prove_ingredient_identity_or_a_salt_pair(db, other):
    class Rx:
        def concept(self, cui):
            return rxnav.Concept(
                cui, tty="SCD", ingredients=("1",) if cui == "10" else other, atc=("C08CA01",)
            )

    adj = Adjudicator(db, backend=Rx())
    with closing(adj.conn):
        for args in [("10", "11"), ("11", "10")]:
            result = adj.judge(*args)
            assert result.rule_id == "U4", result.explain()
            assert result.grade == "U"
            assert any(e.field == "ATC level 5" and e.value == "C08CA01" for e in result.evidence)
            assert any("ingredient" in e.field.lower() for e in result.evidence)
            assert "conversion" not in result.action.lower()


def test_an_atc_mapping_alone_does_not_establish_a_non_biologic(db):
    class Rx:
        def concept(self, cui):
            return rxnav.Concept(cui, tty="SCD", ndc9=(cui,), ingredients=("1",), atc=("L04AB04",))

    with sqlite3.connect(db) as conn:
        conn.execute("INSERT INTO ndc_product (ndc9,appl_no) VALUES ('10','BLA100001')")
        conn.execute(
            "INSERT INTO pb_product (appl_no,bla_no,product_no,license_type) "
            "VALUES ('BLA100001','100001','001','351(a)')"
        )
    adj = Adjudicator(db, backend=Rx())
    with closing(adj.conn):
        for args in [("10", "11"), ("11", "10")]:
            result = adj.judge(*args)
            assert result.rule_id == "U4", result.explain()
            assert any(e.field == "License Type" for e in result.evidence)
            assert any(e.value == "L04AB04" and e.record == "11" for e in result.evidence)
            assert "11" in " ".join(result.caveats)


@pytest.mark.parametrize("first,second", [("C08CA01", "C08CA02"), ("C08CA01", "C03AA03")])
def test_different_codes_do_not_prove_substances_differ_with_overlapping_ingredients(db, first, second):
    class Rx:
        def concept(self, cui):
            return rxnav.Concept(
                cui,
                tty="SCD",
                ingredients=("1",) if cui == "10" else ("1", "2"),
                atc=(first if cui == "10" else second,),
            )

    adj = Adjudicator(db, backend=Rx())
    with closing(adj.conn):
        for args in [("10", "11"), ("11", "10")]:
            result = adj.judge(*args)
            assert result.rule_id == "U4", result.explain()
            assert {first, second} <= {e.value for e in result.evidence}


@pytest.mark.parametrize("backend", [_rxnav_fixture, _rrf_fixture])
def test_class_evidence_names_the_record_where_the_code_was_found(tmp_path, db, backend):
    rx = backend(tmp_path, {"10": ["1"], "11": ["2"]}, {"1": "C10AA05", "11": "C10AA01"})
    adj = Adjudicator(db, backend=rx)
    try:
        result = adj.judge("10", "11")
        assert result.rule_id == "C2", result.explain()
        citations = {e.value: e.record for e in result.evidence if e.field == "ATC level 5"}
        assert citations == {"C10AA05": "1", "C10AA01": "11"}
        assert not any("C10AA05" in e.value and e.record == "10" for e in result.evidence)
    finally:
        adj.conn.close()
        if isinstance(rx, rxnav.RxNavREST):
            rx.cache.conn.close()


def test_local_rxnorm_catalogue_separates_precise_ingredients_from_base_ingredients(tmp_path, db):
    rx = _rrf_fixture(tmp_path, {"10": ["1"], "11": ["1"]}, {"1": "C07AB02"})
    with rx.conso.open("a", encoding="utf-8") as names, rx.rel.open("a", encoding="utf-8") as rels:
        for code, product in [("2", "10"), ("3", "11")]:
            names.write("\n" + "|".join([code, "ENG", *([""] * 9), "RXNORM", "PIN", "", code, ""]))
            rels.write(
                "\n"
                + "|".join(
                    [code, "", "", "", product, "", "", "has_precise_ingredient", "", "", "RXNORM", ""]
                )
            )
    adj = Adjudicator(db, backend=rx)
    with closing(adj.conn):
        result = adj.judge("10", "11")
        assert result.rule_id == "C1", result.explain()
        assert any("IN=['1'] PIN=['2']" in e.value for e in result.evidence)


@pytest.mark.parametrize("backend", [_rxnav_fixture, _rrf_fixture])
def test_an_atc_subgroup_code_never_masquerades_as_a_substance_code(tmp_path, db, backend):
    rx = backend(
        tmp_path,
        {"10": ["1"], "11": ["2"], "12": ["1"], "13": ["3"]},
        {"1": "C10AA", "2": "C10AA", "3": "bad-data"},
    )
    adj = Adjudicator(db, backend=rx)
    try:
        result = adj.judge("10", "11")
        assert result.rule_id == "C2", result.explain()
        assert not any(e.field == "ATC level 5" for e in result.evidence)
        assert adj.judge("10", "12").rule_id == "U4"
        assert adj.judge("10", "13").rule_id == "U2"
    finally:
        adj.conn.close()
        if isinstance(rx, rxnav.RxNavREST):
            rx.cache.conn.close()
