"""Tests for the Purple Book biologic export.

The three rules that separate a biologic group from an Orange Book one all get a
case: grade rides on the member rather than the group, savings are computed only
within a pricing unit, and a family with no follow-on is not a substitution
opportunity at all.
"""
from __future__ import annotations

import sqlite3
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from subst_data.export_biologics import build_payload  # noqa: E402

SCHEMA = """
CREATE TABLE pb_product (
    bla_no TEXT, product_no TEXT, appl_no TEXT, applicant TEXT,
    proprietary_name TEXT, proper_name TEXT, proper_name_key TEXT,
    license_type TEXT, is_interchangeable INTEGER, is_biosimilar INTEGER,
    strength TEXT, dosage_form TEXT, route TEXT, marketing_status TEXT,
    approval_date TEXT, inter_approval_date TEXT,
    ref_proper_name TEXT, ref_proper_name_key TEXT, ref_proprietary_name TEXT
);
CREATE TABLE ndc_product (ndc9 TEXT, appl_no TEXT, active_ingredients TEXT);
CREATE TABLE ndc_package (ndc11 TEXT PRIMARY KEY, ndc9 TEXT, starts TEXT, ends TEXT);
CREATE TABLE build_stat (section TEXT, metric TEXT, note TEXT);
INSERT INTO build_stat VALUES ('nadac','as_of','2026-10-01');
CREATE TABLE nadac_acquisition_cost (
    ndc9 TEXT, acquisition_cost REAL, pricing_unit TEXT, classification TEXT
);
"""


def product(appl_no, name, license_type, *, inter=0, biosim=0, ref=None,
            proper="ADALIMUMAB", status="Rx"):
    return (
        appl_no[-6:], "001", appl_no, "APPLICANT", name, proper, proper,
        license_type, inter, biosim, "40MG/0.8ML", "INJECTION", "SUBCUTANEOUS",
        status, "2020-01-01", None,
        "ADALIMUMAB" if ref else None, "ADALIMUMAB" if ref else None, ref,
    )


@pytest.fixture
def conn():
    connection = sqlite3.connect(":memory:")
    connection.row_factory = sqlite3.Row
    connection.executescript(SCHEMA)

    connection.executemany(
        "INSERT INTO pb_product VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        [
            product("BLA125057", "Humira", "351(a)"),
            product("BLA761024", "Simlandi", "351(k) Interchangeable",
                    inter=1, ref="Humira"),
            product("BLA761058", "Idacio", "351(k) Biosimilar",
                    biosim=1, ref="Humira"),
            # Priced in ML, so it must not be compared against the EA prices.
            product("BLA761071", "Hyrimoz", "351(k) Interchangeable",
                    inter=1, ref="Humira"),
            # Discontinued: excluded before anything else looks at it.
            product("BLA999999", "Withdrawn", "351(k) Biosimilar",
                    biosim=1, ref="Humira", status="Disc"),
            # An originator with no follow-on: nothing to substitute.
            product("BLA103000", "Solobio", "351(a)", proper="SOLOKINASE"),
        ],
    )
    connection.executemany(
        "INSERT INTO ndc_product VALUES (?,?,?)",
        [("000010001", "BLA125057", "[]"), ("000020001", "BLA761024", "[]"),
         ("000030001", "BLA761058", "[]"), ("000040001", "BLA761071", "[]"),
         ("000050001", "BLA103000", "[]")],
    )
    connection.executemany(
        "INSERT INTO nadac_acquisition_cost VALUES (?,?,?,?)",
        [("000010001", 3366.12, "EA", "B-BIO"),
         ("000020001", 478.65, "EA", "B-BIO"),
         ("000030001", 872.80, "EA", "B-BIO"),
         ("000040001", 1586.73, "ML", "B-BIO"),   # different unit
         ("000050001", 100.00, "EA", "B-BIO")],
    )
    # Every comparable record has a presentation and a matching package.
    connection.executescript("""
        ALTER TABLE pb_product ADD COLUMN presentation TEXT DEFAULT 'Pre-Filled Syringe';
        ALTER TABLE ndc_product ADD COLUMN brand_name TEXT;
        ALTER TABLE ndc_product ADD COLUMN dosage_form TEXT DEFAULT 'INJECTION';
        ALTER TABLE ndc_product ADD COLUMN route TEXT DEFAULT 'SUBCUTANEOUS';
        ALTER TABLE nadac_acquisition_cost ADD COLUMN ndc11 TEXT;
        ALTER TABLE nadac_acquisition_cost ADD COLUMN description TEXT;
        ALTER TABLE nadac_acquisition_cost ADD COLUMN effective_date TEXT DEFAULT '2026-10-01';
        UPDATE ndc_product SET brand_name=(SELECT proprietary_name FROM pb_product
            WHERE pb_product.appl_no = ndc_product.appl_no),
            active_ingredients='[{"name":"ADALIMUMAB","strength":"40 mg/0.8 mL"}]';
        UPDATE nadac_acquisition_cost SET ndc11=ndc9 || '01',
            description=(SELECT brand_name FROM ndc_product np
                         WHERE np.ndc9=nadac_acquisition_cost.ndc9) || ' 40 MG/0.8 ML SYRINGE';
    """)
    connection.execute("INSERT INTO ndc_package SELECT ndc11,ndc9,'2000-01-01','9999-12-31' "
                       "FROM nadac_acquisition_cost")
    yield connection
    connection.close()


def only_group(payload) -> dict:
    groups = [g for g in payload["groups"] if g["i"] == "ADALIMUMAB"]
    assert len(groups) == 1
    return groups[0]


def test_grade_rides_on_the_member_not_the_group(conn):
    """Unlike an AB group, one biologic family holds both A and B members."""
    members = {m["t"]: m for m in only_group(build_payload(conn))["mem"]}

    assert members["Humira"]["g"] == "reference"
    assert members["Simlandi"]["g"] == "A"   # interchangeable, rule A3
    assert members["Idacio"]["g"] == "B"     # biosimilar, rule B4


def test_saving_is_computed_within_a_pricing_unit(conn):
    saving = only_group(build_payload(conn))["sav"]

    # Only the EA prices are comparable; Hyrimoz is priced per ML.
    assert [s["u"] for s in saving] == ["EA"]
    assert saving[0]["from"] == "Humira"
    assert saving[0]["to"] == "Simlandi"
    assert saving[0]["sv"] == 85.8


def test_a_price_in_another_unit_is_not_folded_into_the_comparison(conn):
    group = only_group(build_payload(conn))
    hyrimoz = next(m for m in group["mem"] if m["t"] == "Hyrimoz")

    # It is still listed, with its own unit — just not compared.
    assert hyrimoz["p"] == 1586.73
    assert hyrimoz["u"] == "ML"
    assert all(s["to"] != "Hyrimoz" for s in group["sav"])


def test_the_cheapest_followon_carries_its_own_grade(conn):
    saving = only_group(build_payload(conn))["sav"][0]

    # Simlandi is interchangeable, so this switch is a pharmacy-level one.
    assert saving["g"] == "A"


def test_a_family_with_no_followon_is_not_a_substitution(conn):
    names = {g["i"] for g in build_payload(conn)["groups"]}
    assert "SOLOKINASE" not in names


def test_discontinued_products_are_excluded(conn):
    members = {m["t"] for m in only_group(build_payload(conn))["mem"]}
    assert "Withdrawn" not in members


def test_only_the_named_reference_can_be_in_the_family(conn):
    conn.execute("INSERT INTO pb_product VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,null)",
                 product("BLA222222", "Other", "351(a)"))
    conn.execute("INSERT INTO pb_product VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,null)",
                 product("BLA333333", "Other-k", "351(k) Biosimilar",
                         biosim=1, ref="Other"))
    payload = build_payload(conn)
    names = {g["ref"]: {m["t"] for m in g["mem"]} for g in payload["groups"]}
    assert names == {"Humira": {"Humira", "Simlandi", "Idacio", "Hyrimoz"},
                     "Other": {"Other", "Other-k"}}
    assert len(payload["name_index"]["ADALIMUMAB"]) == 2
    assert len(payload["name_index"]["OTHER-K"]) == 1


def test_each_cost_is_specific_to_the_presentation_and_product(conn):
    conn.execute("UPDATE pb_product SET strength='20MG/0.2ML' WHERE proprietary_name='Humira'")
    family = only_group(build_payload(conn))
    assert family["sav"] == []
    assert next(m for m in family["mem"] if m["t"] == "Humira")["p"] is None
    member = next(m for m in family["mem"] if m["t"] == "Simlandi")
    assert (member["no"], member["ndc"], member["date"]) == ("001", "00002000101", "2026-10-01")


def test_unverified_package_or_device_cannot_support_a_difference(conn):
    conn.execute("UPDATE nadac_acquisition_cost SET description='HUMIRA 40MG/0.8ML PEN' "
                 "WHERE ndc9='000010001'")
    assert only_group(build_payload(conn))["sav"] == []
    conn.execute("UPDATE nadac_acquisition_cost SET description='HUMIRA 40MG/0.8ML SYRINGE' "
                 "WHERE ndc9='000010001'")
    conn.execute("UPDATE ndc_product SET brand_name='Other' WHERE ndc9='000010001'")
    assert only_group(build_payload(conn))["sav"] == []


def test_package_match_cannot_use_a_different_ndc_under_the_same_product(conn):
    conn.execute("DELETE FROM ndc_package WHERE ndc9='000010001'")
    assert only_group(build_payload(conn))["sav"] == []


def test_two_presentations_of_a_single_licence_do_not_trigger_b5(conn):
    conn.execute("DELETE FROM pb_product WHERE proprietary_name NOT IN ('Humira','Simlandi')")
    conn.execute("INSERT INTO pb_product SELECT * FROM pb_product WHERE proprietary_name='Simlandi'")
    conn.execute("UPDATE pb_product SET product_no='002', strength='20MG/0.2ML' WHERE rowid=3")
    group = only_group(build_payload(conn))
    assert len(group["mem"]) == 3
    assert not group["b5"]
    assert sum(m["p"] is not None for m in group["mem"]) == 2


def test_the_index_opens_on_a_brand_name(conn):
    """A patient starts from "Humira", not from "ADALIMUMAB"."""
    payload = build_payload(conn)
    index = payload["name_index"]

    for name in ("HUMIRA", "SIMLANDI", "ADALIMUMAB"):
        assert name in index, f"{name} is not indexed"
        assert payload["groups"][index[name][0]]["i"] == "ADALIMUMAB"


def test_members_are_ordered_reference_first_then_cheapest(conn):
    members = only_group(build_payload(conn))["mem"]

    assert members[0]["t"] == "Humira"
    followon_prices = [m["p"] for m in members[1:] if m["p"] is not None]
    assert followon_prices == sorted(followon_prices)


def test_meta_declares_the_cost_basis_and_the_qualified_coverage_name(conn):
    """Contract step: one name for the count, and it says which money."""
    meta = build_payload(conn)["meta"]
    assert meta["cost_basis"] == "acquisition_cost"
    cov = meta["coverage"]
    assert "with_acquisition_cost_saving" in cov
    assert "with_savings" not in cov

def test_biologic_export_retains_all_verified_packages_of_one_presentation(conn):
    conn.execute("INSERT INTO nadac_acquisition_cost VALUES (?,?,?,?,?,?,?)",
                 ("000020001", 599.12, "EA", "B-BIO", "00002000105",
                  "Simlandi 40 MG/0.8 ML SYRINGE", "2026-09-20"))
    conn.execute("INSERT INTO ndc_package VALUES ('00002000105','000020001','2026-09-01','9999-12-31')")
    payload = build_payload(conn)
    group = only_group(payload)
    follow = next(m for m in group["mem"] if m["t"] == "Simlandi")
    assert follow["other_packages"] == [
        {"ndc": "00002000105", "date": "2026-09-20", "u": "EA", "p": 599.12}
    ]
    assert group["sav"][0]["tn"] == "00002000101"
    assert payload["meta"]["coverage"]["packages"] == 5

@pytest.mark.parametrize("text", [
    "40.00000000000000001 mg/0.8 mL", "40 mg/0.79999999999999999 mL",
    "-40 mg/0.8 mL", "1,040 mg/0.8 mL", "40 mg/0.8 mL + 1 mg",
])
def test_ambiguous_or_nearby_biologic_strengths_do_not_inherit_a_package(conn, text):
    conn.execute("UPDATE ndc_product SET active_ingredients=? WHERE ndc9='000010001'",
                 ('[{"name":"ADALIMUMAB","strength":"' + text + '"}]',))
    family = only_group(build_payload(conn))
    assert next(m for m in family["mem"] if m["t"] == "Humira")["ndc"] is None
    assert family["sav"] == []
