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


@pytest.mark.parametrize("other_code, other_rule", [("AB2", "B3"), ("BX", "B1"), ("", "B2")])
def test_a_positive_witness_cannot_settle_conflicting_products_for_two_concepts(db, other_code, other_rule):
    class Rx:
        def concept(self, cui):
            return rxnav.Concept(cui, name="X 10 MG Oral Tablet", tty="SCD",
                                 strengths=("X 10 MG",), dose_forms=("Oral Tablet",),
                                 ndc9=("2", "3") if cui == "9" else (cui,))

    with closing(sqlite3.connect(db)) as conn, conn:
        for cui, app, code in (("1", "NDA000001", "AB1"), ("2", "ANDA000002", "AB1"),
                               ("3", "ANDA000003", other_code)):
            conn.execute("INSERT INTO ndc_product (ndc9,appl_no) VALUES (?,?)", (cui, app))
            conn.execute("INSERT INTO ob_product (appl_no,product_no,ingredient,ingredient_key,"
                         "strength,dosage_form,route,df_route,mkt_type,te_code,trade_name) "
                         "VALUES (?,'001','X','X','10MG','TABLET','ORAL','TABLET;ORAL','RX',?,?)",
                         (app, code, "Drug " + cui))

    adj = Adjudicator(db, backend=Rx())
    with closing(adj.conn):
        assert adj.judge("1", "2").rule_id == "A1"
        assert adj.judge("1", "3").rule_id == other_rule
        for pair in (("1", "9"), ("9", "1")):
            verdict = adj.judge(*pair)
            assert (verdict.rule_id, verdict.grade) == ("U5", "U")
            assert verdict.details["candidate_rules"] == {"A1": 1, other_rule: 1}
            assert "a_appl_no" not in verdict.details
            assert "product number" in verdict.action.lower()
            assert {row["rule"] for row in verdict.details["product_findings"]} == {"A1", other_rule}
            explanation = verdict.explain()
            for item in ("A1", other_rule, "NDA000001/001", "ANDA000002/001", "ANDA000003/001"):
                assert item in explanation
        # An acquisition-cost query must not take a union across contradictory anchors.
        assert not adj.a_grade_group("9")[1]
        assert {row["appl_no"] for row in adj.a_grade_group("1")[1]} == {"NDA000001", "ANDA000002"}


def test_a_common_concentration_cannot_identify_a_fill_when_multiple_products_match(db):
    class Rx:
        def concept(self, cui):
            volume = "10 ML " if cui in {"3", "4"} else ""
            return rxnav.Concept(cui, name=volume + "X 2 MG/ML Injection", tty="SCD",
                                 strengths=("X 2 MG/ML",), dose_forms=("Injection",),
                                 ndc9=("1",) if cui in {"1", "3"} else ("2",))

    with closing(sqlite3.connect(db)) as conn, conn:
        for cui, app in (("1", "NDA000001"), ("2", "ANDA000002")):
            conn.execute("INSERT INTO ndc_product (ndc9,appl_no) VALUES (?,?)", (cui, app))
            for i, dose in enumerate(("20MG/10ML (2MG/ML)", "50MG/25ML (2MG/ML)"), 1):
                conn.execute("INSERT INTO ob_product (appl_no,product_no,ingredient,ingredient_key,"
                             "strength,dosage_form,route,df_route,mkt_type,te_code) "
                             "VALUES (?,?,'X','X',?,'INJECTION','IV','INJECTION;IV','RX','AP')",
                             (app, f"{i:03}", dose))

    adj = Adjudicator(db, backend=Rx())
    with closing(adj.conn):
        result = adj.judge("1", "2")
        assert result.rule_id == "U5", result.explain()
        assert result.details["candidate_rules"] == {"A2": 2}
        assert {row["strength"] for row in result.details["product_findings"]} == {
            "20MG/10ML (2MG/ML)", "50MG/25ML (2MG/ML)"}
        assert not adj.a_grade_group("1")[1]
        for pair in (("1", "4"), ("3", "2")):
            partial = adj.judge(*pair)
            assert partial.rule_id == "U5", "one side must not supply the other side's missing fill"
            assert "50MG/25ML (2MG/ML)" in partial.explain()
        assert adj.judge("3", "4").rule_id == "A2"
        assert adj.judge("3", "4").details["strength"] == "20MG/10ML (2MG/ML)"


def test_bx_cites_insufficient_data_and_only_the_listings_for_the_products_compared(db):
    class Rx:
        def concept(self, cui):
            return rxnav.Concept(cui, name="X 10 MG Oral Tablet", tty="SCD",
                                 strengths=("X 10 MG",), dose_forms=("Oral Tablet",), ndc9=(cui,))

    with closing(sqlite3.connect(db)) as conn, conn:
        for cui, code in (("1", "AB"), ("2", "BX")):
            app = "NDA00000" + cui
            conn.execute("INSERT INTO ndc_product (ndc9,appl_no) VALUES (?,?)", (cui, app))
            conn.execute("INSERT INTO ob_product (appl_no,product_no,ingredient,ingredient_key,"
                         "strength,dosage_form,route,df_route,mkt_type,te_code,appl_type) "
                         "VALUES (?,'001','X','X','10MG','TABLET','ORAL','TABLET;ORAL','RX',?,'N')",
                         (app, code))
        for number in ("001", "002"):
            conn.execute("INSERT INTO ob_patent (appl_no,product_no,patent_no,expire_date) "
                         "VALUES ('NDA000001',?,?,'Dec 1, 2021')", (number, "PAT-" + number))
            conn.execute("INSERT INTO ob_exclusivity VALUES ('NDA000001',?,?,'Jan 1, 2020')",
                         (number, "EXC-" + number))
    adj = Adjudicator(db, backend=Rx())
    with closing(adj.conn):
        result = adj.judge("1", "2")
        assert result.rule_id == "B1"
        assert "insufficient" in result.explain().lower()
        records = [e for e in result.evidence if e.file in ("patent.txt", "exclusivity.txt")]
        assert {e.record for e in records} == {"NDA000001/001"}
        assert {e.value.split()[0] for e in records} == {"PAT-001", "EXC-001"}
        assert "may block" not in result.explain()
        assert "may be why" not in result.explain()
        assert "non-equivalence" not in result.label


def test_a_federal_register_footnote_is_still_cited_but_never_changes_the_dose(db):
    note = (" **Federal Register determination that product was not discontinued or "
            "withdrawn for safety or effectiveness reasons**")

    class Rx:
        def concept(self, cui):
            return rxnav.Concept(cui, name="X 10 MG Oral Tablet", tty="SCD",
                                 strengths=("X 10 MG",), dose_forms=("Oral Tablet",), ndc9=(cui,))

    with closing(sqlite3.connect(db)) as conn, conn:
        for cui, strength, status in (
            ("1", "10MG", "RX"), ("2", "10MG" + note, "RX"), ("3", "10MG **check new formula**", "RX"),
            ("4", "20MG" + note, "RX"), ("5", "10MG" + note, "DISCN"),
        ):
            app = "NDA00000" + cui
            conn.execute("INSERT INTO ndc_product (ndc9,appl_no) VALUES (?,?)", (cui, app))
            conn.execute("INSERT INTO ob_product (appl_no,product_no,ingredient,ingredient_key,"
                         "strength,dosage_form,route,df_route,mkt_type,te_code) "
                         "VALUES (?,'001','X','X',?,'TABLET','ORAL','TABLET;ORAL',?,'AB1')",
                         (app, strength, status))

    adj = Adjudicator(db, backend=Rx())
    with closing(adj.conn):
        for a, b in (("1", "2"), ("2", "1")):
            result = adj.judge(a, b)
            assert result.rule_id == "A1", result.explain()
            assert result.details["strength"] == "10MG"
            assert {e.record: e.value for e in result.evidence if e.field == "Strength"} == {
                "NDA000001/001": "10MG", "NDA000002/001": "10MG" + note}
            assert {row["appl_no"] for row in adj.a_grade_group(a)[1]} == {"NDA000001", "NDA000002"}
            for other in ("3", "4", "5"):
                assert adj.judge(a, other).grade != "A"
