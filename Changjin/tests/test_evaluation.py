"""Tests for the evaluation set and the stratified metrics.

The evaluation code is the thing that tells us whether the pipeline works, so
its own correctness matters more than usual: a leaky split or an inverted
metric would produce confident, wrong numbers.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from subst_data import evalset as ES  # noqa: E402
from subst_data.structures import base_moiety, norm_name  # noqa: E402

EVALSET = ES.EVALSET_JSON
needs_evalset = pytest.mark.skipif(
    not EVALSET.exists(), reason="run `python evaluate.py build` first")


# ------------------------------------------------------------- name handling
@pytest.mark.parametrize("raw,expected", [
    ("ATORVASTATIN CALCIUM", "ATORVASTATIN"),
    ("METOPROLOL SUCCINATE", "METOPROLOL"),
    ("SERTRALINE HYDROCHLORIDE", "SERTRALINE"),
    ("CLOPIDOGREL BISULFATE", "CLOPIDOGREL"),
    ("ESOMEPRAZOLE MAGNESIUM", "ESOMEPRAZOLE"),
    ("AMOXICILLIN", "AMOXICILLIN"),
    ("LEVOTHYROXINE SODIUM", "LEVOTHYROXINE"),
])
def test_base_moiety_strips_salts(raw, expected):
    assert base_moiety(raw) == expected


@pytest.mark.parametrize("raw", [
    "HALOPERIDOL DECANOATE",       # depot ester, not a counterion
    "TRIAMCINOLONE ACETONIDE",     # ketal, a distinct molecular entity
    "TESTOSTERONE CYPIONATE",
])
def test_base_moiety_keeps_covalent_esters(raw):
    """Stripping these would assert a chemical identity that does not hold."""
    assert base_moiety(raw) == raw


def test_base_moiety_keeps_single_token_names():
    """A salt word that IS the drug must not be stripped to nothing."""
    assert base_moiety("SODIUM") == "SODIUM"
    assert base_moiety("") == ""


def test_norm_name_is_punctuation_insensitive():
    assert norm_name("Amoxicillin/Clavulanate") == norm_name("AMOXICILLIN CLAVULANATE")


# -------------------------------------------------------------------- split
def test_split_is_deterministic():
    for key in ("ATORVASTATIN", "METOPROLOL", "AMOXICILLIN", "ZZZ"):
        assert ES.split_for(key) == ES.split_for(key)


def test_split_assigns_both_sides():
    keys = [f"INGREDIENT{i}" for i in range(400)]
    got = {ES.split_for(k) for k in keys}
    assert got == {"dev", "test"}


def test_split_fraction_is_approximately_honoured():
    keys = [f"INGREDIENT{i}" for i in range(4000)]
    test = sum(1 for k in keys if ES.split_for(k) == "test")
    assert abs(test / len(keys) - ES.TEST_FRACTION) < 0.03


# --------------------------------------------------------------- the dataset
@pytest.fixture(scope="module")
def payload():
    return json.loads(EVALSET.read_text())


@needs_evalset
def test_no_pair_straddles_the_split(payload):
    """The whole point of splitting by moiety: no leakage across dev/test."""
    for p in payload["pairs"]:
        assert p["split"] in ("dev", "test")
        assert ES.split_for(p["ingredient_a"]) == p["split"]
        assert ES.split_for(p["ingredient_b"]) == p["split"]


@needs_evalset
def test_no_ingredient_appears_in_both_splits(payload):
    seen = {}
    for p in payload["pairs"]:
        for key in (p["ingredient_a"], p["ingredient_b"]):
            if key in seen:
                assert seen[key] == p["split"], f"{key} leaked across splits"
            seen[key] = p["split"]


@needs_evalset
def test_positive_count_is_in_the_requested_range(payload):
    pos = [p for p in payload["pairs"] if p["stratum"] == "positive"]
    assert 300 <= len(pos) <= 500


@needs_evalset
def test_labels_match_strata(payload):
    for p in payload["pairs"]:
        assert p["label"] == (1 if p["stratum"] == "positive" else 0)


@needs_evalset
def test_positives_share_an_ingredient_and_negatives_do_not(payload):
    for p in payload["pairs"]:
        if p["stratum"] == "positive":
            assert p["ingredient_a"] == p["ingredient_b"]
        else:
            assert p["ingredient_a"] != p["ingredient_b"], \
                f"{p['stratum']} pair shares an ingredient: {p}"


@needs_evalset
def test_no_pair_compares_a_concept_with_itself(payload):
    for p in payload["pairs"]:
        assert p["rxcui_a"] != p["rxcui_b"]


@needs_evalset
def test_medium_negatives_meet_the_similarity_threshold(payload):
    med = [p for p in payload["pairs"] if p["stratum"] == "medium_negative"]
    assert med, "no medium negatives built"
    for p in med:
        assert p["tanimoto"] is not None
        assert p["tanimoto"] >= ES.TANIMOTO_MEDIUM


@needs_evalset
def test_hard_negatives_share_an_atc4_subgroup(payload):
    hard = [p for p in payload["pairs"] if p["stratum"] == "hard_negative"]
    assert hard
    for p in hard:
        assert p["shared_atc4"]
        assert len(p["shared_atc4"]) == 5      # e.g. C10AA


@needs_evalset
def test_all_four_strata_are_present_in_test(payload):
    strata = {p["stratum"] for p in payload["pairs"] if p["split"] == "test"}
    assert strata == {"positive", "hard_negative", "medium_negative", "easy_negative"}


@needs_evalset
def test_legacy_manifest_has_at_least_one_strength_in_common(payload):
    """The frozen sample checks overlap only. New labels require all components.

    Two bugs lived here. First, falling back to "any RXCUI for this application"
    labelled a 30 MG Prevacid pair with the 15 MG concept. Then the NDC-based
    fix proved insufficient: ``openfda.rxcui`` is an SPL-level annotation, so a
    label covering 15 MG and 30 MG lists both concepts against both NDCs and an
    NDC-derived check passes anyway. RxNorm's own SCDC is the authority, and it
    is what this test uses.
    """
    from subst_data.evalset import Builder
    from subst_data.grade import parse_strength

    b = Builder()
    checked = mismatched = 0
    bad = []
    for p in payload["pairs"][:150]:
        for rxcui, strength in ((p["rxcui_a"], p["strength_a"]),
                                (p["rxcui_b"], p["strength_b"])):
            want = parse_strength(strength)
            got = b._rxnorm_strength(rxcui)
            if not want or got is None:
                continue
            checked += 1
            if not (got & want):
                mismatched += 1
                bad.append((rxcui, strength, sorted(got)))
    assert checked, "no pairs were checkable"
    assert mismatched == 0, f"{mismatched}/{checked} mislabelled, e.g. {bad[:3]}"


@needs_evalset
def test_manifest_hash_matches_the_pairs(payload):
    import hashlib
    blob = json.dumps(payload["pairs"], sort_keys=True).encode()
    assert hashlib.sha256(blob).hexdigest() == payload["meta"]["manifest_sha256"]


# --------------------------------------------------------------- dose forms
@pytest.mark.parametrize("rx,ob,expected", [
    (("Delayed Release Oral Capsule",), "CAPSULE, DELAYED REL PELLETS", True),
    (("Delayed Release Oral Capsule",),
     "TABLET, ORALLY DISINTEGRATING, DELAYED RELEASE", False),
    (("Oral Tablet",), "TABLET", True),
    (("Oral Tablet",), "CAPSULE", False),
    (("Disintegrating Oral Tablet",), "TABLET, ORALLY DISINTEGRATING", True),
    (("Oral Tablet",), "TABLET, ORALLY DISINTEGRATING", False),
    (("24 HR Extended Release Oral Tablet",), "TABLET, EXTENDED RELEASE", True),
    (("Oral Tablet",), "TABLET, EXT REL", False),
    (("Injectable Solution",), "INJECTABLE, LIPOSOMAL", True),
    ((), "TABLET", True),
    (("Oral Tablet",), None, True),
])
def test_dose_form_compatibility(rx, ob, expected):
    """Regression: lansoprazole 30 MG is both a DR capsule and an ODT.

    Both are AB-rated at 30 mg and the NDC-to-application mapping returns both
    for one RXCUI, so without this check the pipeline offered a capsule as an
    equivalent for an orally disintegrating tablet.
    """
    from subst_data.grade import dose_form_compatible
    assert dose_form_compatible(rx, ob) is expected


@needs_evalset
def test_a_grade_groups_are_single_dosage_form():
    """Every member of a grade-A group must share the query's dosage form."""
    from subst_data.grade import Adjudicator
    adj = Adjudicator()
    for rxcui in ("206205", "206206", "617320"):
        side, members = adj.a_grade_group(rxcui)
        if not members:
            continue
        forms = {m["dosage_form"] for m in members}
        strengths = {m["strength_key"] for m in members}
        assert len(forms) == 1, f"{rxcui} mixes dosage forms: {forms}"
        assert len(strengths) == 1, f"{rxcui} mixes strengths: {strengths}"


# ------------------------------------------------------------------ metrics
def test_metrics_arithmetic():
    from evaluate import Metrics
    m = Metrics(tp=90, fp=10, fn=10, tn=90)
    assert m.precision == pytest.approx(0.9)
    assert m.recall == pytest.approx(0.9)
    assert m.f1 == pytest.approx(0.9)


def test_metrics_handle_empty_denominators():
    from evaluate import Metrics
    assert Metrics().precision is None
    assert Metrics().recall is None
    assert Metrics(tp=0, fp=5, fn=5).f1 == 0.0


def test_unresolved_negatives_are_reported_separately_from_true_negatives():
    from types import SimpleNamespace
    from evaluate import Evaluator

    class Judge:
        def judge(self, left, right):
            return SimpleNamespace(grade=right[0], rule_id=right)

    ev = Evaluator.__new__(Evaluator)
    ev.adj = Judge()
    ev.pairs = [dict(stratum=stratum, rxcui_a="1", rxcui_b=rule, note="fixture")
                for stratum, codes in (("positive", ["A1", "U0"]),
                                       ("easy_negative", ["A1", "D1", "U3"]),
                                       ("hard_negative", ["U2"])) for rule in codes]
    result = ev.layer2(progress=False)
    assert result["positives"]["recall"] == 0.5
    easy = result["by_stratum"]["easy_negative"]
    assert (easy["n_negatives"], easy["unresolved"], easy["tn"], easy["fp"]) == (3, 1, 1, 1)
    assert easy["specificity"] == 0.5
    assert result["by_stratum"]["hard_negative"]["specificity"] is None


def test_ab_equivalence_ground_truth_rules():
    from evaluate import is_ab_equivalent

    def row(**kw):
        base = dict(ingredient_key="ATORVASTATIN CALCIUM", dosage_form="TABLET",
                    route="ORAL", strength_key="EQ 40MG BASE", te_code="AB")
        base.update(kw)
        return base

    assert is_ab_equivalent(row(), row())
    assert not is_ab_equivalent(row(), row(strength_key="EQ 10MG BASE"))
    assert not is_ab_equivalent(row(), row(ingredient_key="SIMVASTATIN"))
    assert not is_ab_equivalent(row(), row(dosage_form="CAPSULE"))
    # AB1 and AB2 mark different reference drugs: never equivalent.
    assert not is_ab_equivalent(row(te_code="AB1"), row(te_code="AB2"))
    assert is_ab_equivalent(row(te_code="AB1,AB2"), row(te_code="AB2"))
    # A non-AB rating never yields ground-truth equivalence.
    assert not is_ab_equivalent(row(te_code="BX"), row(te_code="BX"))
    assert not is_ab_equivalent(row(te_code=""), row(te_code=""))
    assert not is_ab_equivalent(row(te_code="AB?"), row(te_code="AB?"))
    assert not is_ab_equivalent(row(strength="5MG;10MG"), row(strength="5MG 10MG"))


@pytest.mark.parametrize("rx,ob,expected", [
    ("Tablet for Oral Suspension", "TABLET, FOR SUSPENSION", True),
    ("Tablet for Oral Suspension", "TABLET", False),
    ("Oral Tablet", "TABLET, FOR SUSPENSION", False),
])
def test_transformation_is_part_of_the_dose_form(rx, ob, expected):
    from subst_data.grade import dose_form_compatible
    assert dose_form_compatible((rx,), ob) is expected


@needs_evalset
@pytest.mark.parametrize("rxcui,form,strength", [
    ("1310147", "TABLET, FOR SUSPENSION", "5MG"),
    ("1790128", "INJECTABLE, LIPOSOMAL", "50MG/25ML (2MG/ML)"),
    ("208437", "TABLET", "500MG"),
    ("724154", "TABLET, DELAYED RELEASE", "500MG"),
])
def test_rxnorm_concept_pins_form_and_stated_fill_volume(rxcui, form, strength):
    from subst_data.grade import Adjudicator
    adj = Adjudicator(offline=True)
    _, rows = adj.a_grade_group(rxcui)
    assert rows
    assert {(r["dosage_form"], r["strength"]) for r in rows} == {(form, strength)}


def test_evaluation_keeps_distinct_products_and_never_substitutes_a_missing_strength():
    from evaluate import Evaluator

    def product(app, no, name, form):
        return dict(appl_no=app, ingredient_key="X", strength="5MG", strength_key="5MG",
                    product_no=no, dosage_form=form, trade_name=name, route="ORAL", te_code="AB")

    a = product("NDA1", "001", "ONE", "TABLET")
    b = product("NDA1", "002", "ONE DR", "TABLET, DELAYED RELEASE")
    c = product("ANDA2", "001", "GENERIC", "TABLET")
    ev = Evaluator.__new__(Evaluator)
    ev.by_appl = {"NDA1": [b, a], "ANDA2": [c]}
    p = dict(stratum="positive", appl_a="NDA1", appl_b="ANDA2", strength_a="5MG",
             strength_b="5MG", ingredient_a="X", ingredient_b="X", note="ONE vs GENERIC")
    ev.pairs = [p, dict(p, strength_a="99MG"), dict(p, product_a="003"),
                dict(p, product_a="001", note="")]
    class Retrieval:
        def tie_group_size(self, key):
            return 3

        def candidates(self, query, k):
            return [(c, 1)]
    ev.retr = Retrieval()
    metrics = ev.layer1()
    assert metrics["queries"] == 2
    assert metrics["recall_any"][10] == 1


@pytest.mark.parametrize("rx,ob,expected", [
    ("10 ML X 20 MG/ML Injection", "EQ 200MG IRON/10ML (EQ 20MG IRON/ML)", True),
    ("10 ML X 20 MG/ML Injection", "EQ 100MG IRON/5ML (EQ 20MG IRON/ML)", False),
    ("10 ML X 20 MG/ML Injection", "100MG/10ML (10MG/ML)", False),
    ("10 ML X 20 MG/ML Injection", "100MG/10ML (20MG/ML)", False),
    ("10 ML X 20 MG/ML Injection", "20MG/ML (100MG/10ML)", False),
    ("10 ML X 20 MG/ML Injection", "20MG/ML (200MG/10ML)", True),
    ("10 ML X 20 MG/ML Injection", "20MG/ML", True),
    ("10 ML X 20 MG/ML Injection", "20MG", False),
    ("10.00000000000000001 ML X 20 MG/ML Injection", "200MG/10ML (20MG/ML)", False),
    ("0 ML X 20 MG/ML Injection", "20MG/ML", False),
])
def test_explicit_fill_and_concentration(rx, ob, expected):
    from subst_data.grade import matches_fill_volume
    assert matches_fill_volume(rx, ob) is expected


def test_new_eval_labels_retain_both_original_strength_fields_after_grouping(tmp_path, monkeypatch):
    import sqlite3
    from contextlib import closing
    from subst_data import build_db, rxnav

    raw = ("10MG **Federal Register determination that product was not discontinued or "
           "withdrawn for safety or effectiveness reasons**")
    db = tmp_path / "products.sqlite"
    backend = rxnav.RxNavREST(tmp_path / "rx.sqlite", offline=True, strict=True)
    monkeypatch.setattr(rxnav, "get_backend", lambda: backend)
    with closing(sqlite3.connect(db)) as conn, conn:
        conn.executescript(build_db.SCHEMA)
        for cui, app, form, strength in (("1", "NDA000001", "N", raw), ("2", "ANDA000002", "A", "10MG")):
            conn.execute("INSERT INTO ob_product (appl_no,product_no,ingredient,ingredient_key,"
                         "strength,dosage_form,route,mkt_type,te_code,trade_name,appl_type) "
                         "VALUES (?,'001','X','X',?,'TABLET','ORAL','RX','AB1',?,?)",
                         (app, strength, "Drug " + cui, form))
            conn.execute("INSERT INTO ndc_product (ndc9,active_ingredients) VALUES (?,?)",
                         (cui, json.dumps([{"strength": "10 mg"}])))
            conn.execute("INSERT INTO map_rxcui_appl VALUES (?, ?, ?, ?, 1, 0)", (cui, cui, app, form))
            for tty, name in (("DF", "Oral Tablet"), ("SCDC", "X 10 MG")):
                backend.cache.put(f"{rxnav.RXNAV_BASE}/rxcui/{cui}/related.json?tty={tty}", {
                    "relatedGroup": {"conceptGroup": [{"tty": tty, "conceptProperties": [{"name": name}]}]}})
    builder = ES.Builder(db)
    with closing(builder.conn), closing(backend.cache.conn):
        positive, = builder.positives()
        assert (positive.strength_a, positive.strength_b) == (raw, "10MG")
        assert (positive.rxcui_a, positive.rxcui_b) == ("1", "2")


def test_new_eval_labels_respect_the_fill_of_each_concept(tmp_path, monkeypatch):
    import sqlite3
    from subst_data import build_db, rxnav

    class Rx:
        def _get(self, path, **params):
            if path.endswith("properties.json"):
                volume = {"1": 10, "2": 25, "3": None}[path.split("/")[1]]
                return {"properties": {"name": f"{volume} ML X 2 MG/ML Injection"}} if volume else {}
            assert params["tty"] == "SCDC"
            return {"relatedGroup": {"conceptGroup": [
                {"tty": "SCDC", "conceptProperties": [{"name": "X 2 MG/ML"}]}]}}

    db = tmp_path / "labels.sqlite"
    with sqlite3.connect(db) as conn:
        conn.executescript(build_db.SCHEMA)
        conn.execute("INSERT INTO ndc_product (ndc9,active_ingredients) VALUES ('1',?)",
                     (json.dumps([{"strength": "2 mg/ml"}]),))
        for cui in ("1", "2", "3"):
            conn.execute("INSERT INTO map_rxcui_appl VALUES (?, '1', 'NDA1', 'N', 1, 0)", (cui,))
    monkeypatch.setattr(rxnav, "get_backend", Rx)
    builder = ES.Builder(db)
    assert builder.rxcuis("NDA1", "20MG/10ML (2MG/ML)") == ["1"]
    assert builder.rxcuis("NDA1", "50MG/25ML (2MG/ML)") == ["2"]


def test_new_eval_labels_match_all_components_even_when_their_order_differs(tmp_path, monkeypatch):
    import sqlite3
    from subst_data import build_db, rxnav

    class Rx:
        def _get(self, path, **params):
            assert params["tty"] == "SCDC"
            labels = {"1": ("Y 100 MG", "X 10 MG"), "2": ("Y 10 MG", "X 100 MG"),
                      "3": ("X 10 MG",), "4": ("X 10 MG", "Y 25 MG")}
            return {"relatedGroup": {"conceptGroup": [
                {"tty": "SCDC", "conceptProperties": [
                    {"name": n} for n in labels[path.split("/")[1]]]}]}}

    db = tmp_path / "labels.sqlite"
    with sqlite3.connect(db) as conn:
        conn.executescript(build_db.SCHEMA)
        conn.execute("INSERT INTO ndc_product (ndc9,active_ingredients) VALUES ('1',?)",
                     (json.dumps([{"strength": "10 mg"}, {"strength": "100 mg"}]),))
        for cui in "1234":
            conn.execute("INSERT INTO map_rxcui_appl VALUES (?, '1', 'NDA1', 'N', 1, 0)", (cui,))
    monkeypatch.setattr(rxnav, "get_backend", Rx)
    builder = ES.Builder(db)
    assert builder.rxcuis("NDA1", "10MG;100MG", ingredient="X; Y") == ["1"]
    assert builder.rxcuis("NDA1", "10MG;100MG", ingredient="Y; X") == ["2"]
    assert builder.rxcuis("NDA1", "10MG;100MG") == []
    assert builder.rxcuis("NDA1", "10MG", ingredient="X") == ["3"]


def test_evaluation_keeps_a_query_conflict_in_the_denominator_but_withholds_the_candidate():
    import sqlite3
    from evaluate import Evaluator

    record = dict(appl_no="NDA111111", product_no="001", ingredient_key="X",
                  dosage_form="SOLUTION", route="ORAL", strength="20MG/10ML", strength_key="20MG/10ML",
                  trade_name="ONE", te_code="AB")

    class Adjudicator:
        conn = sqlite3.connect(":memory:")

        def a_grade_group(self, cui):
            other = dict(record, product_no="002", strength="50MG/25ML", strength_key="50MG/25ML")
            return None, [other, dict(other, appl_no="ANDA222222")]

    ev = Evaluator.__new__(Evaluator)
    ev.adj = Adjudicator()
    ev.by_appl = {"NDA111111": [record]}
    ev.pairs = [dict(stratum="positive", appl_a="NDA111111", product_a="001",
                     ingredient_a="X", strength_a="20MG/10ML", rxcui_a="1")]
    outcome = ev.end_to_end(progress=False)
    assert outcome["queries"] == 1 and outcome["top1_correct"] == 0
    assert outcome["examples"][0]["top1"] is None
    assert outcome["query_conflicts"] == 1 and outcome["no_recommendation"] == 1
    ev.adj.conn.close()


def test_combination_queries_bind_each_amount_to_its_ingredient(tmp_path):
    import sqlite3
    from subst_data import build_db
    from subst_data.grade import Adjudicator, parse_strength
    from subst_data.rxnav import Concept

    class Rx:
        def concept(self, cui):
            fields = {"1": ("X 10 MG", "Y 100 MG"), "2": ("Y 100 MG", "X 25 MG"),
                      "3": ("Y 100 MG", "X 10 MG"), "4": ("Y 10 MG", "X 100 MG"),
                      "5": ("X 10 MG",), "6": ("Y 10 MG", "X 10 MG"),
                      "7": ("X 10.00000000000000001 MG", "Y 100 MG"),
                      "8": ("X 0.0100 G", "Y 100000 MCG")}
            return Concept(cui, tty="SCD", strengths=fields[cui], dose_forms=("Oral Tablet",),
                           ndc9=(cui,), atc=("A01AA01",))

    db = tmp_path / "combo.sqlite"
    with sqlite3.connect(db) as conn:
        conn.executescript(build_db.SCHEMA)
        for cui in "12345678":
            app = "NDA000001" if cui == "1" else "ANDA000002"
            conn.execute("INSERT INTO ndc_product (ndc9,appl_no) VALUES (?,?)", (cui, app))
        for app in ("NDA000001", "ANDA000002"):
            for i, amount in enumerate(("10MG;100MG", "25MG;100MG", "100MG;10MG", "10MG;10MG")):
                conn.execute("INSERT INTO ob_product (appl_no,product_no,ingredient,ingredient_key,"
                             "strength,dosage_form,route,mkt_type,te_code) "
                             "VALUES (?,?,'X; Y','X Y',?,'TABLET','ORAL','RX','AB')", (app, str(i), amount))
    adj = Adjudicator(db, backend=Rx())
    for other in "24567":
        assert adj.judge("1", other).grade != "A"
    assert adj.judge("1", "3").rule_id == "A1"
    assert adj.judge("1", "8").rule_id == "A1"
    assert {m["strength"] for m in adj.a_grade_group("6")[1]} == {"10MG;10MG"}
    assert parse_strength(".5 MG") == parse_strength("0.5 MG") != parse_strength("5 MG")


def test_a_shared_total_or_an_unverified_ndc_strength_cannot_pin_a_concentration(tmp_path):
    import sqlite3
    from subst_data import build_db
    from subst_data.grade import Adjudicator, parse_strength
    from subst_data.rxnav import Concept

    class Rx:
        def concept(self, cui):
            values = {"1": ("X 5 MG/ML",), "2": ("X 5 MG/5 ML",), "3": ("X 1 MG/ML",),
                      "4": ("X 5 MG",), "5": (), "6": ("X 5 MG/0 ML",),
                      "7": ("X 5.00000000000000001 MG/ML",), "8": ("X 5000 MCG/ML",)}
            return Concept(cui, tty="SCD", strengths=values[cui], dose_forms=("Injection",),
                           ndc9=(cui,), atc=("A01AA01",))

    db = tmp_path / "dilutions.sqlite"
    with sqlite3.connect(db) as conn:
        conn.executescript(build_db.SCHEMA)
        for cui in "12345678":
            app = "NDA000001" if cui == "1" else "ANDA000002"
            conn.execute("INSERT INTO ndc_product (ndc9,appl_no,active_ingredients) VALUES (?,?,?)",
                         (cui, app, '[{"name":"X","strength":"5 MG/ML"}]'))
        for app in ("NDA000001", "ANDA000002"):
            for i, amount in enumerate(("5MG/ML", "5MG/5ML (1MG/ML)")):
                conn.execute("INSERT INTO ob_product (appl_no,product_no,ingredient,ingredient_key,"
                             "strength,dosage_form,route,mkt_type,te_code) "
                             "VALUES (?,?,'X','X',?,'INJECTION','INTRAVENOUS','RX','AP')", (app, str(i), amount))
    adj = Adjudicator(db, backend=Rx())
    for other in "234567":
        assert adj.judge("1", other).grade != "A", other
    assert adj.judge("1", "8").grade == "A"
    assert {r["strength"] for r in adj.a_grade_group("1")[1]} == {"5MG/ML"}
    assert {r["strength"] for r in adj.a_grade_group("2")[1]} == {"5MG/5ML (1MG/ML)"}
    assert not adj.a_grade_group("5")[1]
    assert parse_strength("1,000 UNITS") == parse_strength("1000 UNITS")
    assert parse_strength("1,000 MG") != parse_strength("0 MG")


@needs_evalset
@pytest.mark.parametrize("a,b,expected", [
    ("197443", "197444", "10MG;100MG"),
    ("1000000", "1000001", "EQ 5MG BASE;12.5MG;40MG"),
])
def test_real_multistrength_applications_do_not_bridge_combinations(a, b, expected):
    from subst_data.grade import Adjudicator
    adj = Adjudicator(offline=True)
    assert adj.judge(a, b).grade != "A"
    assert {row["strength"] for row in adj.a_grade_group(a)[1]} == {expected}


@pytest.fixture
def unindexed_products(tmp_path, monkeypatch, request):
    """One FDA pair has no chemical fingerprint. A second label lacks a marketed product."""
    import sqlite3
    import evaluate
    from subst_data import build_db, grade, rxnav

    class Rx:
        def concept(self, cui):
            return rxnav.Concept(cui, tty="SCD", strengths=("X 10 MG",),
                                 dose_forms=("Oral Tablet",), ndc9=("2", "3") if cui == "2" else (cui,))

    db = tmp_path / "market.sqlite"
    dose = "10MG"
    if getattr(request, "param", "") == "annotated":
        dose += (" **Federal Register determination that product was not discontinued or "
                 "withdrawn for safety or effectiveness reasons**")
    with sqlite3.connect(db) as conn:
        conn.executescript(build_db.SCHEMA)
        for cui, app, kind in (("1", "NDA000001", "N"), ("2", "ANDA000002", "A")):
            conn.execute("INSERT INTO ndc_product (ndc9,appl_no) VALUES (?,?)", (cui, app))
            conn.execute("INSERT INTO ob_product (appl_no,product_no,ingredient,ingredient_key,"
                         "strength,strength_key,dosage_form,route,mkt_type,te_code,trade_name,appl_type) "
                         "VALUES (?,'001','X','X',?,?,'TABLET','ORAL','RX','AB',?,?)",
                         (app, dose if cui == "1" else "10MG", dose if cui == "1" else "10MG",
                          "Drug " + cui, kind))
        if getattr(request, "param", "") == "conflict":
            conn.execute("INSERT INTO ndc_product (ndc9,appl_no) VALUES ('3','ANDA000003')")
            conn.execute("INSERT INTO ob_product (appl_no,product_no,ingredient,ingredient_key,"
                         "strength,strength_key,dosage_form,route,mkt_type,te_code,trade_name,appl_type) "
                         "VALUES ('ANDA000003','001','X','X','10MG','10MG','TABLET','ORAL','RX','BX','Y','A')")
        if getattr(request, "param", "") == "multiple":
            conn.execute("INSERT INTO ndc_product (ndc9,appl_no) VALUES ('3','ANDA000003')")
            for app, number, dose, code in (("NDA000001", "003", "20MG", "AB"),
                                            ("ANDA000002", "003", "20MG", "AB"),
                                            ("ANDA000003", "001", "10MG", "AB"),
                                            ("ANDA000004", "001", "10MG", "AB2")):
                conn.execute("INSERT INTO ob_product (appl_no,product_no,ingredient,ingredient_key,"
                             "strength,strength_key,dosage_form,route,mkt_type,te_code,trade_name,appl_type) "
                             "VALUES (?,?,'X','X',?,?,'TABLET','ORAL','RX',?,?,?)",
                             (app, number, dose, dose, code, app, "N" if app.startswith("NDA") else "A"))
    pair = dict(split="test", stratum="positive", rxcui_a="1", rxcui_b="2",
                appl_a="NDA000001", appl_b="ANDA000002", product_a="001", product_b="001",
                ingredient_a="X", ingredient_b="X", strength_a=dose, strength_b="10MG",
                note="Drug 1 vs Drug 2")
    labels = tmp_path / "labels.json"
    pairs = [pair, dict(pair, product_a="002")]
    if getattr(request, "param", "") == "multiple":
        pairs.extend([dict(pair, appl_b="ANDA000003"),
                      dict(pair, strength_a="20MG", strength_b="20MG", product_a="003", product_b="003"),
                      dict(pair, appl_b="ANDA000004")])
    if getattr(request, "param", "") == "peer":
        pairs = [dict(pair, rxcui_a="2", rxcui_b="1")]
    if getattr(request, "param", "") == "similar":
        pairs.extend(dict(pair, stratum="medium_negative", ingredient_b="Y", tanimoto=t)
                     for t in (1.0, 0.9999, 0.8))
    import hashlib
    digest = hashlib.sha256(json.dumps(pairs, sort_keys=True).encode()).hexdigest()
    labels.write_text(json.dumps({"pairs": pairs, "meta": {"manifest_sha256": digest}}))
    monkeypatch.setattr(ES, "EVALSET_JSON", labels)
    monkeypatch.setattr(grade, "DB_PATH", db)
    monkeypatch.setattr(rxnav, "get_backend", lambda **_: Rx())
    monkeypatch.setattr(evaluate, "build_structures", lambda: {"fps": {}})
    ev = evaluate.Evaluator()
    try:
        yield ev
    finally:
        ev.adj.conn.close()


@pytest.mark.parametrize("unindexed_products", ["annotated"], indirect=True)
def test_fda_footnote_does_not_disqualify_a_label_with_matching_source_fields(unindexed_products):
    result = unindexed_products.layer2(progress=False)
    assert result["positives"]["product_evidence"]["supported"] == 1
    assert result["_verdicts"]["positive"][0]["label_check"] == "cited_pair"
    assert unindexed_products.end_to_end(progress=False)["top1_correct"] == 1


def test_marketed_product_evaluation_does_not_require_a_retrieval_fingerprint(unindexed_products):
    result = unindexed_products.end_to_end(progress=False)
    assert result["queries"] == result["top1_correct"] == 1
    assert result["unavailable_labels"] == 1
    assert result["examples"][0]["top1_appl"] == "ANDA000002"
    retrieval = unindexed_products.layer1()
    assert retrieval["queries"] == 0
    assert retrieval["unavailable_labels"] == 1
    assert retrieval["missing_fingerprints"] == 1


def test_concept_result_alone_does_not_verify_the_labelled_product_pair(unindexed_products):
    result = unindexed_products.layer2(progress=False)
    # The two labels ask about the same RxCUIs. Only one identifies real products.
    assert result["positives"]["graded_A"] == 2
    audit = result["positives"]["product_evidence"]
    assert audit["supported"] == 1
    assert audit["cited_pair"] == 1
    assert audit["unavailable"] == 1
    checks = result["_verdicts"]["positive"]
    assert [row["label_check"] for row in checks] == ["cited_pair", "unavailable"]
    assert checks[0]["labelled_products"] == ["NDA000001/001", "ANDA000002/001"]
    assert checks[0]["cited_products"] == checks[0]["labelled_products"]
    assert checks[1]["labelled_products"] == ["NDA000001/002", "ANDA000002/001"]


@pytest.mark.parametrize("unindexed_products", ["conflict"], indirect=True)
def test_evaluation_keeps_conflicting_fda_findings_available_for_manual_review(unindexed_products):
    result = unindexed_products.layer2(progress=False)
    assert result["positives"]["product_evidence"]["supported"] == 0
    first = result["_verdicts"]["positive"][0]
    assert first["rule"] == "U5"
    assert first["label_check"] == "other_rule"
    assert first["candidate_rules"] == {"A1": 1, "B1": 1}
    assert {(r["rule"], r["b_appl_no"]) for r in first["product_findings"]} == {
        ("A1", "ANDA000002"), ("B1", "ANDA000003")}


@pytest.mark.parametrize("unindexed_products", ["multiple"], indirect=True)
def test_product_audit_distinguishes_alternate_evidence_from_wrong_dose_or_code(unindexed_products):
    result = unindexed_products.layer2(progress=False)
    assert result["positives"]["graded_A"] == 5
    audit = result["positives"]["product_evidence"]
    assert audit["supported"] == 2
    assert audit["cited_pair"] == 1 and audit["also_supported"] == 1
    assert audit["mapping_conflict"] == audit["no_shared_ab"] == audit["unavailable"] == 1
    checks = result["_verdicts"]["positive"]
    assert checks[3]["label_check"] == "mapping_conflict"
    assert checks[4]["label_check"] == "no_shared_ab"


@pytest.mark.parametrize("unindexed_products", ["peer"], indirect=True)
def test_membership_of_a_peer_cannot_confirm_the_labelled_query_product(unindexed_products):
    # The label reverses the two concept IDs. They share a TE code but the
    # queried concept reaches the generic directly and never the brand.
    result = unindexed_products.end_to_end(progress=False)
    assert result["queries"] == result["query_conflicts"] == 1
    assert result["top1_correct"] == result["ranked_by_acquisition_cost"] == 0
    assert result["examples"][0]["top1"] is None


def _report(ev):
    from subst_data.eval_report import render
    return render({
        "split": "test", "meta": {"split_salt": "fixture", "test_fraction": 0.7, "seed": 7,
                                  "tanimoto_threshold": 0.7, "manifest_sha256": "a" * 64},
        "layer1": ev.layer1(), "layer2": ev.layer2(progress=False),
        "end_to_end": ev.end_to_end(progress=False),
    })


@pytest.mark.parametrize("unindexed_products", ["multiple"], indirect=True)
def test_report_separates_missing_structures_from_label_evidence(unindexed_products):
    report = _report(unindexed_products)
    assert "| Missing retrieval fingerprint | 4 |" in report
    assert "| Unavailable or ambiguous marketed pair | 1 |" in report
    assert "| Both labelled products supported | 2 |" in report
    assert "| RxCUI mapping conflict | 1 |" in report
    assert "| Current records lack a shared AB subgroup | 1 |" in report
    assert "A1" in report
    assert "Every residual" not in report


@pytest.mark.parametrize("unindexed_products", ["conflict"], indirect=True)
def test_report_shows_why_a_concept_pair_requires_specific_product_ids(unindexed_products):
    report = _report(unindexed_products)
    assert "Product selection required (`U5`)" in report
    assert "| `1` / `2` | 2 | `A1` × 1, `B1` × 1 |" in report
    assert "NDA000001/001" in report
    assert "ANDA000002/001" in report
    assert "ANDA000003/001" in report


@pytest.mark.parametrize("unindexed_products", ["similar"], indirect=True)
def test_report_keeps_observed_fingerprint_scores_without_inferring_identity(unindexed_products, tmp_path, monkeypatch):
    # The in-memory run must not consult a replaced or removed label file.
    monkeypatch.setattr(ES, "EVALSET_JSON", tmp_path / "missing.json")
    report = _report(unindexed_products)
    assert "| 1.0000 | 1 |" in report
    assert "| 0.90 to below 1.00 | 1 |" in report
    assert "| 0.80 to below 0.90 | 1 |" in report
    assert "identical moiety" not in report


def test_evaluator_stops_if_labelled_dose_changes_after_the_manifest_is_frozen(unindexed_products, tmp_path):
    from evaluate import Evaluator

    path = tmp_path / "labels.json"
    labels = json.loads(path.read_text())
    labels["pairs"][0]["strength_a"] = "15MG"
    path.write_text(json.dumps(labels))
    with pytest.raises(ValueError, match="manifest"):
        Evaluator()
