"""Tests for the static frontend export.

`build_payload` reads four tables and encodes four rules that the module
docstring and `FRONTEND_INTEGRATION_PROMPT.md` both state but nothing checked:
strength-matched pricing, NADAC-classified brand detection, the dearest-brand
baseline, and what the name index is keyed on. Each gets a case below, against
a fixture small enough to reason about by hand.
"""
from __future__ import annotations

import json
import sqlite3
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from subst_data.export_frontend import build_payload  # noqa: E402

SCHEMA = """
CREATE TABLE ob_product (
    appl_no TEXT, trade_name TEXT, applicant TEXT, te_code TEXT,
    ingredient_key TEXT, dosage_form TEXT, route TEXT, strength_key TEXT,
    mkt_type TEXT, product_no TEXT DEFAULT '001',
    ingredient TEXT GENERATED ALWAYS AS (ingredient_key),
    strength TEXT GENERATED ALWAYS AS (strength_key)
);
CREATE TABLE ndc_product (ndc9 TEXT, appl_no TEXT, active_ingredients TEXT);
CREATE TABLE ndc_package (ndc11 TEXT PRIMARY KEY, ndc9 TEXT, starts TEXT, ends TEXT);
CREATE TABLE nadac_acquisition_cost (
    ndc9 TEXT, acquisition_cost REAL, pricing_unit TEXT, classification TEXT
);
CREATE TABLE build_stat (section TEXT, metric TEXT, note TEXT);
"""


def ingredients(strength: str) -> str:
    return json.dumps([{"name": "ATORVASTATIN CALCIUM", "strength": strength}])


@pytest.fixture
def conn():
    """Two Lipitor strengths under one NDA, plus a generic at 40 mg only.

    The 10 mg price is far cheaper than the 40 mg one, which is what makes the
    strength-matching rule observable: an application-wide MIN(price) would
    quote 1.00 against the 40 mg group.
    """
    connection = sqlite3.connect(":memory:")
    connection.row_factory = sqlite3.Row
    connection.executescript(SCHEMA)

    connection.executemany(
        "INSERT INTO ob_product VALUES (?,?,?,?,?,?,?,?,?,'001')",
        [
            ("NDA020702", "LIPITOR", "UPJOHN", "AB",
             "ATORVASTATIN CALCIUM", "TABLET", "ORAL", "EQ 40MG BASE", "RX"),
            ("ANDA090548", "ATORVASTATIN CALCIUM", "APOTEX", "AB",
             "ATORVASTATIN CALCIUM", "TABLET", "ORAL", "EQ 40MG BASE", "RX"),
            # Single-member group: excluded by the HAVING COUNT(*) > 1 clause.
            ("NDA111111", "SOLO", "X", "AB",
             "SOLOSTATIN", "TABLET", "ORAL", "5MG", "RX"),
            # Discontinued: excluded by mkt_type = 'RX'.
            ("NDA222222", "OLD", "Y", "AB",
             "ATORVASTATIN CALCIUM", "TABLET", "ORAL", "EQ 40MG BASE", "DISCN"),
        ],
    )
    connection.executemany(
        "INSERT INTO ndc_product VALUES (?,?,?)",
        [
            ("000010001", "NDA020702", ingredients("EQ 40MG BASE")),
            ("000010002", "NDA020702", ingredients("EQ 10MG BASE")),
            ("000020001", "ANDA090548", ingredients("EQ 40MG BASE")),
        ],
    )
    connection.executemany(
        "INSERT INTO nadac_acquisition_cost VALUES (?,?,?,?)",
        [
            ("000010001", 20.00, "EA", "B"),
            ("000010002", 1.00, "EA", "B"),  # the 10 mg trap
            ("000020001", 0.20, "EA", "G"),
        ],
    )
    connection.executemany(
        "INSERT INTO build_stat VALUES (?,?,?)",
        [("nadac", "as_of", "2026-08-26"),
         ("openfda_ndc", "export_date", "2026-08-28")],
    )
    connection.executescript("""
        ALTER TABLE ndc_product ADD COLUMN brand_name TEXT;
        ALTER TABLE ndc_product ADD COLUMN dosage_form TEXT;
        ALTER TABLE ndc_product ADD COLUMN route TEXT;
        ALTER TABLE nadac_acquisition_cost ADD COLUMN ndc11 TEXT;
        ALTER TABLE nadac_acquisition_cost ADD COLUMN effective_date TEXT DEFAULT '2026-08-26';
        UPDATE nadac_acquisition_cost SET ndc11=ndc9 || '01';
        UPDATE ndc_product SET (brand_name,dosage_form,route) =
          (SELECT trade_name,dosage_form,route FROM ob_product WHERE ob_product.appl_no=ndc_product.appl_no);
    """)
    connection.execute("INSERT INTO ndc_package SELECT ndc11,ndc9,'2000-01-01','9999-12-31' "
                       "FROM nadac_acquisition_cost")
    yield connection
    connection.close()


def only_group(payload) -> dict:
    groups = [g for g in payload["groups"] if g["i"] == "ATORVASTATIN CALCIUM"]
    assert len(groups) == 1
    return groups[0]


def test_price_is_matched_to_the_group_strength(conn):
    """An NDA spans every approved strength; the 10 mg price is not the answer."""
    group = only_group(build_payload(conn))
    lipitor = next(m for m in group["mem"] if m["t"] == "LIPITOR")

    assert lipitor["p"] == 20.0, "quoted the 10 mg price against the 40 mg group"


def test_group_preserves_the_full_fda_strength_field_on_annotated_products(conn):
    note = (" **Federal Register determination that product was not discontinued or "
            "withdrawn for safety or effectiveness reasons**")
    conn.execute("UPDATE ob_product SET strength_key=strength_key || ? WHERE appl_no='NDA020702'", (note,))
    group = only_group(build_payload(conn))
    assert group["s"] == "EQ 40MG BASE"
    generic, brand = group["mem"]
    assert "source_strength" not in generic
    assert (brand["a"], brand["source_strength"], brand["p"]) == ("NDA020702", "EQ 40MG BASE" + note, 20)
    conn.execute("UPDATE ob_product SET strength_key='EQ 40MG BASE **check formulation**' "
                 "WHERE appl_no='NDA020702'")
    assert not build_payload(conn)["groups"]


def test_brand_comes_from_the_nadac_classification(conn):
    group = only_group(build_payload(conn))
    by_name = {m["t"]: m for m in group["mem"]}

    assert by_name["LIPITOR"]["b"] == 1
    assert by_name["ATORVASTATIN CALCIUM"]["b"] == 0


def test_saving_uses_the_strength_matched_brand_price(conn):
    group = only_group(build_payload(conn))
    # (20.00 - 0.20) / 20.00 = 99.0%. Off the 10 mg price it would be 80.0%.
    assert group["sv"] == 99.0


def test_members_are_sorted_cheapest_first(conn):
    group = only_group(build_payload(conn))
    prices = [m["p"] for m in group["mem"]]

    assert prices == sorted(prices, key=lambda p: (p is None, p or 0.0))


def test_single_source_and_discontinued_groups_are_excluded(conn):
    payload = build_payload(conn)
    ingredients_seen = {g["i"] for g in payload["groups"]}

    assert "SOLOSTATIN" not in ingredients_seen, "single-member group was kept"
    # The DISCN row must not inflate the surviving group either.
    assert only_group(payload)["n"] == 2


def test_name_index_reaches_a_group_by_brand(conn):
    """The front door: a user starts from the brand, not the ingredient."""
    payload = build_payload(conn)
    index = payload["name_index"]

    assert "LIPITOR" in index, "brand names are not indexed"
    group = payload["groups"][index["LIPITOR"][0]]
    assert group["i"] == "ATORVASTATIN CALCIUM"


def test_name_index_reaches_a_group_by_ingredient_and_by_moiety(conn):
    index = build_payload(conn)["name_index"]

    assert "ATORVASTATIN CALCIUM" in index
    assert "ATORVASTATIN" in index, "salt-stripped moiety is not indexed"


def test_meta_carries_the_cost_disclaimer(conn):
    """NADAC is an acquisition cost; the payload must say so, not the UI alone."""
    meta = build_payload(conn)["meta"]

    assert "not a copay" in meta["cost_disclaimer"]
    assert meta["coverage"]["groups"] == len(build_payload(conn)["groups"])


# --------------------------------------------------------------------------
# Pricing unit
#
# `export_biologics` groups its savings by pricing unit, because $/EA and $/ML
# do not compare -- one implementation of that rule already exists in this repo.
# This branch did not have it, so a group holding both units produced a figure
# subtracting a per-millilitre price from a per-each one.
# --------------------------------------------------------------------------

@pytest.fixture
def mixed_unit_conn():
    """One equivalence group whose brand is priced per ML and generic per EA.

    An oral solution is rated AB and surveyed per millilitre, but NADAC assigns
    the unit per NDC, so one member of a group can carry EA. Both figures are
    correct on their own and their difference is meaningless.
    """
    connection = sqlite3.connect(":memory:")
    connection.row_factory = sqlite3.Row
    connection.executescript(SCHEMA)
    connection.executemany(
        "INSERT INTO ob_product VALUES (?,?,?,?,?,?,?,?,?,'001')",
        [("NDA030001", "BRANDSOL", "MAKER", "AB",
          "SOMEDRUG", "SOLUTION", "ORAL", "50MG/ML", "RX"),
         ("ANDA030002", "SOMEDRUG", "GENCO", "AB",
          "SOMEDRUG", "SOLUTION", "ORAL", "50MG/ML", "RX")],
    )
    ing = json.dumps([{"name": "SOMEDRUG", "strength": "50MG/ML"}])
    connection.executemany(
        "INSERT INTO ndc_product VALUES (?,?,?)",
        [("000030001", "NDA030001", ing), ("000030002", "ANDA030002", ing)],
    )
    connection.executemany(
        "INSERT INTO nadac_acquisition_cost VALUES (?,?,?,?)",
        [("000030001", 90.00, "ML", "B"),
         ("000030002", 3.00, "EA", "G")],
    )
    connection.executemany(
        "INSERT INTO build_stat VALUES (?,?,?)",
        [("nadac", "as_of", "2026-08-26"),
         ("openfda_ndc", "export_date", "2026-08-28")],
    )
    connection.executescript("""
        ALTER TABLE ndc_product ADD COLUMN brand_name TEXT;
        ALTER TABLE ndc_product ADD COLUMN dosage_form TEXT;
        ALTER TABLE ndc_product ADD COLUMN route TEXT;
        ALTER TABLE nadac_acquisition_cost ADD COLUMN ndc11 TEXT;
        ALTER TABLE nadac_acquisition_cost ADD COLUMN effective_date TEXT DEFAULT '2026-08-26';
        UPDATE nadac_acquisition_cost SET ndc11=ndc9 || '01';
        UPDATE ndc_product SET (brand_name,dosage_form,route) =
          (SELECT trade_name,dosage_form,route FROM ob_product WHERE ob_product.appl_no=ndc_product.appl_no);
    """)
    connection.execute("INSERT INTO ndc_package SELECT ndc11,ndc9,'2000-01-01','9999-12-31' "
                       "FROM nadac_acquisition_cost")
    yield connection
    connection.close()


def test_no_saving_is_computed_across_pricing_units(mixed_unit_conn):
    payload = build_payload(mixed_unit_conn)
    group = [g for g in payload["groups"] if g["i"] == "SOMEDRUG"][0]
    assert group["sv"] is None, (
        "subtracted a per-EA price from a per-ML one: "
        f"{[(m['t'], m['p'], m['u']) for m in group['mem']]}")


def test_a_saving_names_the_pricing_unit_it_was_computed_in(conn):
    group = only_group(build_payload(conn))
    assert group["sv"] is not None
    assert group["su"] == "EA"


def test_meta_declares_the_cost_basis_in_a_machine_readable_field(conn):
    meta = build_payload(conn)["meta"]
    assert meta["cost_basis"] == "acquisition_cost"
    # The sentence a reader sees stays beside the enum a caller reads.
    assert "NADAC" in meta["cost_disclaimer"]


def test_coverage_counts_savings_under_one_name_only(conn):
    """Contract step: every caller has moved, so the old spelling goes.

    Two names for one count is a standing invitation to read the wrong one,
    and the one that survives is the one that says which money it counted.
    """
    cov = build_payload(conn)["meta"]["coverage"]
    assert cov["with_acquisition_cost_saving"] == 1
    assert "with_savings" not in cov


def test_a_multicode_product_does_not_connect_disjoint_subgroups(conn):
    conn.execute("UPDATE ob_product SET te_code='AB1' WHERE appl_no='NDA020702'")
    conn.execute("UPDATE ob_product SET te_code='AB2' WHERE appl_no='ANDA090548'")
    # A brand and a generic with no code in common never support a difference.
    assert not build_payload(conn)["groups"]
    conn.execute("INSERT INTO ob_product VALUES "
                 "('ANDA654321','BOTH','CO','AB1,AB2','ATORVASTATIN CALCIUM',"
                 "'TABLET','ORAL','EQ 40MG BASE','RX','001')")
    payload = build_payload(conn)
    assert {g["code"]: {m["a"] for m in g["mem"]} for g in payload["groups"]} == {
        "AB1": {"NDA020702", "ANDA654321"},
        "AB2": {"ANDA090548", "ANDA654321"}}
    assert all(g["sv"] is None for g in payload["groups"])
    assert len(payload["name_index"]["LIPITOR"]) == 1


def test_oral_aa_uses_a2_and_cannot_be_mixed_with_ab(conn):
    conn.execute("UPDATE ob_product SET te_code='AA'")
    group = only_group(build_payload(conn))
    assert (group["code"], group["rule"]) == ("AA", "A2")
    conn.execute("UPDATE ob_product SET te_code='AB' WHERE appl_no='NDA020702'")
    assert not build_payload(conn)["groups"]


def test_amounts_have_a_package_and_a_date_and_require_correct_dose(conn):
    brand = next(m for m in only_group(build_payload(conn))["mem"] if m["b"])
    assert (brand["no"], brand["ndc"], brand["date"]) == ("001", "00001000101", "2026-08-26")
    for bad in ("40 mg/5mL", "40 mg/24h", "40 mg/2", "", "40.00000000000001 mg/1",
                "39.999999999999999999999 mg/1"):
        conn.execute("UPDATE ndc_product SET active_ingredients=? WHERE ndc9='000010001'",
                     (ingredients(bad),))
        assert only_group(build_payload(conn))["sv"] is None, bad
    for exact in ("0.04000 g/1", "40000 mcg/1", "040.000 mg/1"):
        conn.execute("UPDATE ndc_product SET active_ingredients=? WHERE ndc9='000010001'",
                     (ingredients(exact),))
        assert only_group(build_payload(conn))["sv"] == 99.0, exact


@pytest.mark.parametrize("column,value", [
    ("brand_name", "OTHER"), ("route", "TOPICAL"), ("dosage_form", "TABLET, EXTENDED RELEASE"),
    ("active_ingredients", '[{"strength":"40mg/1"},{"strength":"20mg/1"}]'),
    ("active_ingredients", '[{"name":"SIMVASTATIN","strength":"40mg/1"}]'),
    ("active_ingredients", '[{"strength":"40mg/1"}]'),
])
def test_ambiguous_quotes_are_omitted_without_losing_fda_members(conn, column, value):
    conn.execute(f"UPDATE ndc_product SET {column}=? WHERE ndc9='000010001'", (value,))
    group = only_group(build_payload(conn))
    assert group["sv"] is None
    assert len(group["mem"]) == 2
    assert next(m for m in group["mem"] if m["t"] == "LIPITOR")["p"] is None


def test_disclaimer_and_rules_share_the_python_catalogue(conn):
    from subst_data.nadac import NADAC_DISCLAIMER
    from subst_data.grade import catalogue_payload
    meta = build_payload(conn)["meta"]
    assert meta["cost_disclaimer"] == NADAC_DISCLAIMER
    assert meta["rules"] == catalogue_payload(["A1", "A2", "B3"])


@pytest.mark.parametrize("change", ["ndc11='00001000109'", "ends='2026-08-25'", "starts='2026-08-27'"])
def test_exact_package_must_be_listed_for_the_survey_date(conn, change):
    conn.execute(f"UPDATE ndc_package SET {change} WHERE ndc9='000010001'")
    group = only_group(build_payload(conn))
    assert group["sv"] is None
    assert next(m for m in group["mem"] if m["t"] == "LIPITOR")["p"] is None

def test_export_preserves_other_verified_packages_without_counting_products_twice(conn):
    conn.executemany("INSERT INTO nadac_acquisition_cost VALUES (?,?,?,?,?,?)", [
        ("000010001", 23.45, "EA", "B", "00001000102", "2026-08-19"),
        ("000010001", 0.02, "EA", "B", "00001000103", "2026-08-19"),
    ])
    conn.execute("INSERT INTO ndc_package VALUES ('00001000102','000010001','2026-08-01','9999-12-31')")
    payload = build_payload(conn)
    group = only_group(payload)
    brand = next(m for m in group["mem"] if m["t"] == "LIPITOR")
    assert brand["other_packages"] == [
        {"p": 23.45, "u": "EA", "ndc": "00001000102", "date": "2026-08-19"}
    ]
    assert (brand["ndc"], brand["p"], group["sv"], group["n"]) == ("00001000101", 20, 99, 2)
    assert payload["meta"]["coverage"]["packages"] == 3
