"""Tests for the NADAC price-comparison layer.

Needs the substitutability database with NADAC loaded:

    python substitutability.py fetch && python substitutability.py build
    python price_compare.py fetch     && python price_compare.py build
"""
from __future__ import annotations

import sqlite3
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from subst_data.grade import DB_PATH  # noqa: E402
from subst_data.nadac import (  # noqa: E402
    BRAND_CLASSES, NADAC_DISCLAIMER, mg_per_pricing_unit,
)


def _has_prices() -> bool:
    if not DB_PATH.exists():
        return False
    conn = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True)
    try:
        return bool(conn.execute(
            "SELECT name FROM sqlite_master "
                "WHERE type='table' AND name='nadac_acquisition_cost'"
        ).fetchone())
    finally:
        conn.close()


needs_prices = pytest.mark.skipif(
    not _has_prices(), reason="run `python price_compare.py fetch && ... build`")


# ------------------------------------------------------------ normalisation
@pytest.mark.parametrize("strength,unit,expected", [
    ("40 mg/1", "EA", 40.0),          # 40 mg per tablet
    ("500 mg/1", "EA", 500.0),
    ("90 ug/1", "EA", 0.09),          # micrograms fold to mg
    ("2 mg/mL", "ML", 2.0),
    ("100 mg/5mL", "ML", 20.0),       # per-5-mL denominator divides out
    ("2 mg/g", "GM", 2.0),
    (".1 g/100g", "GM", 1.0),         # percent-style strength
])
def test_mg_per_pricing_unit(strength, unit, expected):
    assert mg_per_pricing_unit(strength, unit) == pytest.approx(expected)


@pytest.mark.parametrize("strength,unit", [
    ("4.6 mg/24h", "EA"),      # transdermal rate: no mg-per-each meaning
    ("40 mg/1", "ML"),         # per-each strength cannot price a millilitre
    ("2 mg/mL", "GM"),         # volume strength cannot price a gram
    ("", "EA"),
    (None, "EA"),
    ("40 mg/1", ""),
])
def test_mg_per_pricing_unit_refuses_rather_than_guesses(strength, unit):
    """A wrong normalisation is worse than none: these must return None."""
    assert mg_per_pricing_unit(strength, unit) is None


def test_disclaimer_states_acquisition_cost():
    text = NADAC_DISCLAIMER.lower()
    assert "not the patient" in text
    assert "acquire" in text or "acquisition" in text
    assert "copay" in text


def test_demo_labels_the_amount_direction_and_unit(monkeypatch, capsys):
    import price_compare
    from types import SimpleNamespace

    result = price_compare.PriceComparison(
        "1", "BRAND", originator=SimpleNamespace(acquisition_cost=10, pricing_unit="EA"),
        cheapest_generic=SimpleNamespace(acquisition_cost=11, pricing_unit="EA"),
        savings_pct=-10.0, rule_id="A1", shared_codes=["AB1"])
    monkeypatch.setattr(price_compare, "DEMO_CASES", [("1", "BRAND")])
    monkeypatch.setattr(price_compare, "PriceComparator",
                        lambda: SimpleNamespace(compare=lambda cui: result))
    price_compare.main(["demo"])
    text = capsys.readouterr().out
    assert "10.0% higher" in text and "EA" in text and "A1" in text
    assert "SAVING" not in text


# ------------------------------------------------------------- comparisons
@pytest.fixture(scope="module")
def pc():
    from price_compare import PriceComparator
    return PriceComparator()


@needs_prices
def test_products_sorted_cheapest_first(pc):
    c = pc.compare("617320")                       # Lipitor 40 MG
    priced = [p.acquisition_cost for p in c.products if p.priced]
    assert priced == sorted(priced)
    # Unpriced members are retained at the end, never silently dropped.
    assert len(c.products) == c.group_size
    assert all(not p.priced for p in c.products[len(priced):])


@needs_prices
def test_brand_costs_more_than_its_own_generic(pc):
    c = pc.compare("617320")
    assert c.originator and c.cheapest_generic
    assert c.originator.acquisition_cost > c.cheapest_generic.acquisition_cost
    assert c.savings_pct > 90


@needs_prices
def test_savings_arithmetic_is_consistent(pc):
    c = pc.compare("617320")
    expected = c.originator.acquisition_cost - c.cheapest_generic.acquisition_cost
    assert c.savings_per_unit == pytest.approx(expected)
    assert c.savings_pct == pytest.approx(
        expected / c.originator.acquisition_cost * 100)


@needs_prices
def test_per_mg_matches_per_unit_divided_by_strength(pc):
    c = pc.compare("617320")
    for p in c.products:
        if p.acquisition_cost_per_mg is not None:
            assert p.mg_per_unit
            assert p.acquisition_cost_per_mg == pytest.approx(p.acquisition_cost / p.mg_per_unit)


@needs_prices
def test_originator_is_not_an_nda_approved_generic(pc):
    """Regression: LEVO-T holds its own NDA but is priced as a generic.

    Keying `is_originator` on `Appl_Type == 'N'` picked LEVO-T as the Synthroid
    baseline and reported a 0% saving. NADAC's own brand/generic flag must win.
    """
    c = pc.compare("966218")                       # Synthroid 0.3 MG
    assert c.originator is not None
    assert "SYNTHROID" in c.originator.trade_name.upper()
    assert c.originator.nadac_classification in BRAND_CLASSES
    assert c.cheapest_generic.acquisition_cost < c.originator.acquisition_cost
    assert c.savings_pct > 50


@needs_prices
def test_every_comparison_carries_the_acquisition_cost_disclaimer(pc):
    for rxcui in ("617320", "966218", "213270"):
        c = pc.compare(rxcui)
        assert c.disclaimer == NADAC_DISCLAIMER
        assert "NOT the patient" in c.explain()
        assert c.to_dict()["disclaimer"] == NADAC_DISCLAIMER


@needs_prices
def test_group_members_are_all_grade_a_equivalents(pc):
    """Only FDA-rated equivalents may be priced as alternatives."""
    from subst_data.grade import Adjudicator
    adj = Adjudicator()
    c = pc.compare("617320")
    assert c.group_size > 1
    for p in c.products[:5]:
        v = adj.judge("617320", "617320")          # self-consistency guard
        assert v.grade == "A"
        assert p.te_code.startswith(("AB", "AA", "AP", "AT", "AN", "AO")) or not p.te_code


@needs_prices
def test_unknown_rxcui_returns_empty_not_exception(pc):
    c = pc.compare("999999999")
    assert c.group_size == 0
    assert c.products == []
    assert c.notes


@needs_prices
def test_nadac_join_hit_rate_is_reported(pc):
    rows = dict(((s, m), v) for s, m, v in pc.conn.execute(
        "SELECT section, metric, value FROM build_stat WHERE section = 'nadac_join'"))
    total = rows[("nadac_join", "nadac_distinct_ndc9")]
    matched = rows[("nadac_join", "matched_openfda_ndc")]
    assert total > 0
    assert matched / total > 0.80, "NDC join hit rate regressed below 80%"


def test_the_schema_upgrades_a_database_built_before_the_rename(tmp_path):
    """`nadac_price` was renamed; its indexes outlived it.

    SQLite index names are database-global, so a database built before the
    rename still carries `nadac_ndc9` hanging off the old table, and creating
    it again aborts the build. Deleting the database is a workaround, not the
    upgrade path -- `price_compare.py build` writes into whatever
    `substitutability.sqlite` is already there.
    """
    import sqlite3
    from subst_data import nadac

    db = tmp_path / "legacy.sqlite"
    conn = sqlite3.connect(db)
    conn.executescript("""
        CREATE TABLE nadac_price (
            ndc11 TEXT PRIMARY KEY, ndc9 TEXT, description TEXT,
            price_per_unit REAL, pricing_unit TEXT, effective_date TEXT,
            classification TEXT, is_otc TEXT, explanation_code TEXT,
            corresponding_generic_price REAL
        );
        CREATE INDEX nadac_ndc9 ON nadac_price(ndc9);
        CREATE INDEX nadac_class ON nadac_price(classification);
        INSERT INTO nadac_price (ndc11, ndc9, price_per_unit)
        VALUES ('00002322730', '000023227', 1.23);
    """)
    conn.commit()

    conn.executescript(nadac.SCHEMA)

    names = {r[0] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type IN ('table','index')")}
    assert "nadac_acquisition_cost" in names
    assert "nadac_price" not in names, "stale table keeps serving its old prices"
    conn.close()


def test_only_the_latest_cms_snapshot_contributes_costs(tmp_path):
    """An old NDC can disappear, and a later snapshot can correct a prior amount."""
    from subst_data.nadac import load

    source = tmp_path / "survey.csv"
    source.write_text(
        "NDC,NADAC Per Unit,Effective Date,As of Date,Pricing Unit\n"
        "12345000101,4,10/01/2026,11/04/2026,EA\n"
        "12345000101,3,10/01/2026,11/11/2026,EA\n"
        "12345000201,1,11/01/2026,11/04/2026,EA\n"
        "12345000301,nan,11/01/2026,11/11/2026,EA\n"
        "12345000401,2,11/12/2026,11/11/2026,EA\n"
    )
    with sqlite3.connect(":memory:") as conn:
        stats = load(conn, source)
        assert conn.execute("SELECT ndc11, acquisition_cost FROM nadac_acquisition_cost").fetchall() == [
            ("12345000101", 3.0)]
        assert any(metric == "as_of" and note == "2026-11-11"
                   for _, metric, _, _, note in stats)


def test_a_multicode_anchor_does_not_authorise_a_cross_subgroup_difference(tmp_path):
    """The cheapest generic belongs to the other brand's subgroup."""
    from price_compare import PriceComparator
    from subst_data import build_db, nadac
    from subst_data.grade import Adjudicator
    from subst_data.rxnav import Concept

    db = tmp_path / "mixed.sqlite"
    with sqlite3.connect(db) as conn:
        conn.executescript(build_db.SCHEMA + nadac.SCHEMA)
        conn.execute("INSERT INTO build_stat VALUES ('nadac','as_of',0,NULL,'2026-12-09')")
        for i, (trade, code, category, amount) in enumerate([
            ("ANCHOR", "AB1,AB2", "G", None),
            ("BRAND", "AB1,BX", "B", 10),
            ("CHEAP", "AB2,BX", "G", 1),
            ("VALID", "AB1", "G", 11),
        ], 1):
            app = f"NDA{i:06d}"
            ndc = f"{i:09d}"
            conn.execute("INSERT INTO ob_product (appl_no,product_no,trade_name,te_code,"
                         "ingredient_key,ingredient,dosage_form,route,strength_key,strength,"
                         "mkt_type,appl_type,rld,applicant) VALUES (?, '001', ?, ?, 'X', 'X', "
                         "'TABLET','ORAL','40MG','40MG','RX','N','Yes','A')", (app, trade, code))
            conn.execute("INSERT INTO ndc_product (ndc9,product_ndc,appl_no,brand_name,route,"
                         "dosage_form,active_ingredients) VALUES (?,?,?,?, 'ORAL','TABLET', ?)",
                         (ndc, ndc, app, trade, '[{"name":"X","strength":"40 mg/1"}]'))
            conn.execute("INSERT INTO ndc_rxcui VALUES (?,?)", (ndc, str(i)))
            if amount:
                conn.execute("INSERT INTO ndc_package VALUES (?,?,'2000-01-01','9999-12-31')",
                             (ndc + "01", ndc))
                conn.execute("INSERT INTO nadac_acquisition_cost (ndc9,ndc11,classification,"
                             "acquisition_cost,pricing_unit,effective_date) VALUES (?,?,?,?,'EA','2026-12-09')",
                             (ndc, ndc + '01', category, amount))

    class Rx:
        def concept(self, cui):
            return Concept(cui, tty="SBD" if cui == "2" else "SCD", strengths=("40 MG",))

    pc = PriceComparator(Adjudicator(db, backend=Rx()))
    result = pc.compare("1")
    assert result.cheapest_generic.trade_name == "VALID"
    assert result.savings_pct == pytest.approx(-10)
    assert "higher" in result.explain().lower()
    assert "A1" in result.explain() and "AB1" in result.explain()
    assert result.to_dict()["shared_codes"] == ["AB1"]
    assert result.cheapest_generic.min_acquisition_cost == 11
    assert result.to_dict()["cheapest_generic"]["max_acquisition_cost"] == 11
    # Keep the original Python and JSON field names for existing integrations.
    assert result.cheapest_generic.price_min == result.to_dict()["cheapest_generic"]["price_max"] == 11
    assert "00000000401" in result.explain()
    from subst_data.sanity_check import Row, render
    report = render([Row("1", "BRAND", "X", result)])
    assert "10.0% higher" in report and "A1 · AB1" in report
    assert "00000000401" in report
    assert "Saving" not in report and "highest-priced" not in report
    # With no verified amount for the query, evaluation may check the first
    # regulatory candidate but must not claim that costs chose the winner.
    from evaluate import Evaluator
    ev = Evaluator.__new__(Evaluator)
    ev.adj = pc.adj
    _, group = pc.adj.a_grade_group("1")
    ev.by_appl = {m["appl_no"]: [m] for m in group}
    ev.pairs = [dict(stratum="positive", appl_a="NDA000001", product_a="001",
                     ingredient_a="X", strength_a="40MG", rxcui_a="1")]
    outcome = ev.end_to_end(progress=False)
    assert outcome["examples"][0]["top1"] == "BRAND"
    assert outcome["ranked_by_acquisition_cost"] == 0
    assert result.cheapest_generic.ndc_examples == ["00000000401"]
    # A branded query with a missing quote cannot silently adopt a peer's cost.
    with sqlite3.connect(db) as conn:
        conn.execute("UPDATE nadac_acquisition_cost SET classification='B' WHERE ndc9='000000004'")
        conn.execute("DELETE FROM nadac_acquisition_cost WHERE ndc9='000000002'")
    assert pc.compare("2").originator is None

    # The first product's source note belongs to the record, not the group header.
    raw = ("40MG **Federal Register determination that product was not discontinued or "
           "withdrawn for safety or effectiveness reasons**")
    with sqlite3.connect(db) as conn:
        conn.execute("UPDATE ob_product SET strength=? WHERE appl_no='NDA000001'", (raw,))
    annotated = pc.compare("1")
    assert annotated.strength == "40MG"
    assert {p.appl_no: p.strength for p in annotated.products} == {
        "NDA000001": raw, "NDA000002": "40MG", "NDA000003": "40MG", "NDA000004": "40MG"}
    pc.adj.conn.close()


def test_conflicting_same_day_quotes_never_depend_on_csv_order(tmp_path):
    from subst_data.nadac import load

    lines = [
        "12345000101,1,11/04/2026,11/11/2026,EA",
        "12345000101,2,11/04/2026,11/11/2026,EA",
        "12345000101,9,10/28/2026,11/11/2026,EA",
        "12345000202,7,11/04/2026,11/11/2026,ML",
        "12345000202,7,11/04/2026,11/11/2026,ML",
        "12345000303,1,10/28/2026,11/11/2026,EA",
        "12345000303,3,10/28/2026,11/11/2026,ML",
        "12345000303,4,11/04/2026,11/11/2026,EA",
    ]
    for sequence in (lines, reversed(lines)):
        path = tmp_path / "quotes.csv"
        path.write_text("NDC,NADAC Per Unit,Effective Date,As of Date,Pricing Unit\n"
                        + "\n".join(sequence) + "\n")
        with sqlite3.connect(":memory:") as conn:
            stats = load(conn, path)
            assert conn.execute("SELECT ndc11,acquisition_cost FROM nadac_acquisition_cost "
                                "ORDER BY ndc11").fetchall() == [
                ("12345000202", 7.0), ("12345000303", 4.0)]
            assert any(key == "ambiguous_packages" and count == 1 for _, key, count, _, _ in stats)
