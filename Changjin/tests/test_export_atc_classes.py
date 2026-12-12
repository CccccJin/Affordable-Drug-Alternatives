"""The grade C export, and the things it deliberately does not say.

Every other export in this project rests on an FDA finding a pharmacist may
act on. This one rests on a WHO classification nobody may act on without a
prescriber, and the tests that matter most are the ones pinning what is
*absent*: no saving, no ranking, no pair singled out. Those omissions are the
safety property. A future change that adds a "save 90%" figure here would look
like an improvement and would be a treatment recommendation.
"""
from __future__ import annotations

import pickle
import sqlite3
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from subst_data import export_atc_classes as mod  # noqa: E402


class FakeBackend:
    """Offline stand-in for RxClass."""

    NAMES = {"C10AA": "HMG CoA reductase inhibitors",
             "N06AB": "Selective serotonin reuptake inhibitors"}

    def _get(self, path, **params):
        code = params.get("classId")
        if code not in self.NAMES:
            raise RuntimeError("no such class")
        return {"rxclassMinConceptList":
                {"rxclassMinConcept": [{"className": self.NAMES[code]}]}}


@pytest.fixture
def atc_pkl(tmp_path):
    records = {
        "ATORVASTATIN CALCIUM": {"atc": ["C10AA05"], "atc4": ["C10AA"]},
        "ROSUVASTATIN CALCIUM": {"atc": ["C10AA07"], "atc4": ["C10AA"]},
        "SIMVASTATIN":          {"atc": ["C10AA01"], "atc4": ["C10AA"]},
        "SERTRALINE HYDROCHLORIDE": {"atc": ["N06AB06"], "atc4": ["N06AB"]},
        "FLUOXETINE HYDROCHLORIDE": {"atc": ["N06AB03"], "atc4": ["N06AB"]},
        # A class of one: nothing to relate it to, so it must not be exported.
        "LONELY INGREDIENT":    {"atc": ["Z99ZZ01"], "atc4": ["Z99ZZ"]},
        # No ATC at all.
        "UNCLASSIFIED":         {"atc": [], "atc4": []},
    }
    path = tmp_path / "ingredient_atc.pkl"
    path.write_bytes(pickle.dumps(records))
    return path


@pytest.fixture
def priced_db(tmp_path):
    path = tmp_path / "substitutability.sqlite"
    conn = sqlite3.connect(path)
    from subst_data import build_db, nadac
    conn.executescript(build_db.SCHEMA + nadac.SCHEMA)
    conn.execute("INSERT INTO build_stat VALUES ('nadac','as_of',0,NULL,'2026-10-01')")
    rows = [
        ("ANDA1", "ATORVASTATIN CALCIUM", "N1", 0.03704, "EA"),
        ("ANDA2", "ATORVASTATIN CALCIUM", "N2", 19.11383, "EA"),
        ("ANDA3", "ROSUVASTATIN CALCIUM", "N3", 0.09210, "EA"),
        # A millilitre price for the same ingredient: must not be pooled with EA.
        ("ANDA4", "ROSUVASTATIN CALCIUM", "N4", 880.0, "ML"),
    ]
    for appl, ing, ndc, price, unit in rows:
        form = "TABLET" if unit == "EA" else "SOLUTION"
        strength = "40MG" if unit == "EA" else "40MG/ML"
        conn.execute("INSERT INTO ob_product (appl_no,product_no,trade_name,ingredient,dosage_form,"
                     "route,strength,mkt_type) VALUES (?, '001', ?, ?, ?, 'ORAL', ?, 'RX')",
                     (appl, ing, ing, form, strength))
        conn.execute("INSERT INTO ndc_product (ndc9,appl_no,brand_name,route,dosage_form,"
                     "active_ingredients) VALUES (?, ?, ?, 'ORAL', ?, ?)",
                     (ndc, appl, ing, form, '[{"name":"' + ing + '","strength":"' + strength + '"}]'))
        conn.execute("INSERT INTO ndc_package VALUES (?,?,'2000-01-01','9999-12-31')", (ndc + "01", ndc))
        conn.execute("INSERT INTO nadac_acquisition_cost (ndc9,ndc11,classification,effective_date,"
                     "acquisition_cost,pricing_unit) VALUES (?, ?, 'G', '2026-10-01', ?, ?)",
                     (ndc, ndc + "01", price, unit))
    conn.commit()
    conn.close()
    return path


def build(atc_pkl, priced_db):
    return mod.build(atc_path=atc_pkl, db_path=priced_db, backend=FakeBackend())


class TestWhatIsExported:
    def test_groups_ingredients_by_atc_level_4(self, atc_pkl, priced_db):
        payload = build(atc_pkl, priced_db)
        codes = {g["c"] for g in payload["groups"]}
        assert codes == {"C10AA", "N06AB"}

    def test_drops_a_class_holding_one_ingredient(self, atc_pkl, priced_db):
        payload = build(atc_pkl, priced_db)
        assert "Z99ZZ" not in {g["c"] for g in payload["groups"]}

    def test_names_the_class_so_the_code_is_not_the_label(self, atc_pkl, priced_db):
        payload = build(atc_pkl, priced_db)
        statins = next(g for g in payload["groups"] if g["c"] == "C10AA")
        assert statins["n"] == "HMG CoA reductase inhibitors"

    def test_falls_back_to_the_code_when_the_name_lookup_fails(self, atc_pkl, priced_db):
        class Offline:
            def _get(self, path, **params):
                raise RuntimeError("offline")

        payload = mod.build(atc_path=atc_pkl, db_path=priced_db, backend=Offline())
        assert all(g["n"] == g["c"] for g in payload["groups"])

    def test_finds_a_class_from_any_member(self, atc_pkl, priced_db):
        payload = build(atc_pkl, priced_db)
        index = payload["name_index"]
        assert index["SIMVASTATIN"] == index["ATORVASTATIN CALCIUM"]


class TestPrices:
    def test_survey_counts_keep_additional_packages_distinct_from_products(self, atc_pkl, priced_db):
        with sqlite3.connect(priced_db) as conn:
            conn.execute("INSERT INTO ndc_package VALUES ('N102','N1','2020-01-01','9999-12-31')")
            conn.execute("INSERT INTO nadac_acquisition_cost (ndc9,ndc11,classification,effective_date,"
                         "acquisition_cost,pricing_unit) VALUES ('N1','N102','G','2026-10-01',22,'EA')")
        group = next(g for g in build(atc_pkl, priced_db)["groups"] if g["c"] == "C10AA")
        member = next(m for m in group["mem"] if m["i"] == "ATORVASTATIN CALCIUM")
        assert member["n"] == 3
        assert member["product_count"] == 2
        assert member["hi"] == 22

    def test_reports_a_range_per_ingredient(self, atc_pkl, priced_db):
        payload = build(atc_pkl, priced_db)
        statins = next(g for g in payload["groups"] if g["c"] == "C10AA")
        atorva = next(m for m in statins["mem"] if m["i"] == "ATORVASTATIN CALCIUM")
        assert atorva["lo"] == pytest.approx(0.03704)
        assert atorva["hi"] == pytest.approx(19.11383)
        assert atorva["u"] == "EA" and atorva["n"] == 2

    def test_excludes_unmatched_strengths_from_the_range(self, atc_pkl, priced_db):
        with sqlite3.connect(priced_db) as conn:
            conn.execute("UPDATE ndc_product SET active_ingredients='[]' WHERE ndc9='N2'")
        group = next(g for g in build(atc_pkl, priced_db)["groups"] if g["c"] == "C10AA")
        member = next(m for m in group["mem"] if m["i"] == "ATORVASTATIN CALCIUM")
        assert member["n"] == 1 and member["hi"] == 0.03704

    def test_never_pools_two_pricing_units(self, atc_pkl, priced_db):
        payload = build(atc_pkl, priced_db)
        statins = next(g for g in payload["groups"] if g["c"] == "C10AA")
        rosuva = next(m for m in statins["mem"] if m["i"] == "ROSUVASTATIN CALCIUM")
        # One EA price and one ML price. Whichever unit is chosen, the range
        # must come from that unit alone: a span of 0.09 to 880 would be two
        # incomparable quantities reported as one drug's price range.
        assert rosuva["n"] == 1
        assert rosuva["lo"] == rosuva["hi"]
        expected = {"EA": 0.09210, "ML": 880.0}[rosuva["u"]]
        assert rosuva["lo"] == pytest.approx(expected)

    def test_a_tie_on_count_resolves_to_the_alphabetically_first_unit(
            self, atc_pkl, priced_db):
        """Arbitrary but fixed. `max` on the raw name preferred ML over EA."""
        payload = build(atc_pkl, priced_db)
        statins = next(g for g in payload["groups"] if g["c"] == "C10AA")
        rosuva = next(m for m in statins["mem"] if m["i"] == "ROSUVASTATIN CALCIUM")
        assert rosuva["u"] == "EA"

    def test_an_unpriced_member_carries_no_price_keys(self, atc_pkl, priced_db):
        payload = build(atc_pkl, priced_db)
        statins = next(g for g in payload["groups"] if g["c"] == "C10AA")
        simva = next(m for m in statins["mem"] if m["i"] == "SIMVASTATIN")
        assert "lo" not in simva and "hi" not in simva

    def test_counts_how_many_members_are_priced_at_all(self, atc_pkl, priced_db):
        payload = build(atc_pkl, priced_db)
        statins = next(g for g in payload["groups"] if g["c"] == "C10AA")
        assert statins["np"] == 2 and len(statins["mem"]) == 3


class TestTheOmissionsThatMakeThisSafe:
    """These assert on absence, and the absence is the point."""

    def test_no_saving_is_computed_anywhere(self, atc_pkl, priced_db):
        payload = build(atc_pkl, priced_db)
        import json

        blob = json.dumps(payload)
        for forbidden in ('"sv"', '"saving"', '"savingPercent"', '"pct"'):
            assert forbidden not in blob, (
                f"{forbidden} present: a saving turns a classification into a "
                "switch the reader is invited to make")

    def test_members_stay_in_a_stable_alphabetical_order(self, atc_pkl, priced_db):
        payload = build(atc_pkl, priced_db)
        for group in payload["groups"]:
            names = [m["i"] for m in group["mem"]]
            assert names == sorted(names), (
                "members are ranked; ordering by price would nominate a "
                "preferred alternative"
            )

    def test_the_relation_is_stated_as_a_classification(self, atc_pkl, priced_db):
        """The statement moved from a restated `relation` into rule C2 itself.

        Same two claims, one source: `grade.py` now owns them and every
        surface that explains C2 reads them from there.
        """
        payload = build(atc_pkl, priced_db)
        meaning = payload["meta"]["rules"]["C2"]["meaning"].lower()
        assert "not an fda equivalence finding" in meaning
        assert "may not be substituted" in meaning
        assert "on this basis alone" in meaning
        action = payload["meta"]["rules"]["C2"]["action"].lower()
        assert "prescriber" in action and "only a prescriber" not in action


def test_the_committed_export_matches_what_build_produces():
    """The shipped file must be something this module actually generates."""
    import json

    export = ROOT / "frontend" / "public" / "data" / "atc_classes.json"
    if not export.exists():
        pytest.skip("run `python price_compare.py export-atc`")
    payload = json.loads(export.read_text(encoding="utf-8"))
    assert payload["meta"]["coverage"]["classes"] == len(payload["groups"])
    assert all(len(g["mem"]) >= mod.MIN_MEMBERS for g in payload["groups"])
    # The claim moved out of a restated `relation` string and into rule C2,
    # which `grade.py` owns and the payload now carries.
    assert payload["meta"]["rule"] == "C2"
    assert ("not an FDA equivalence finding"
            in payload["meta"]["rules"]["C2"]["meaning"])


def test_meta_declares_the_cost_basis_and_the_qualified_coverage_name(
        atc_pkl, priced_db):
    """`with_acquisition_cost` counts classes holding a cost, not a saving.

    This module computes no saving, so it keeps a name distinct from the other
    two exports' `with_acquisition_cost_saving`.
    """
    meta = build(atc_pkl, priced_db)["meta"]
    assert meta["cost_basis"] == "acquisition_cost"
    cov = meta["coverage"]
    assert "with_prices" not in cov, "the transitional name is withdrawn"
    assert "with_acquisition_cost_saving" not in cov


def test_meta_names_the_rule_and_ships_its_catalogue_entry(atc_pkl, priced_db):
    """The panel is one rule -- C2 -- and used to restate it in free text.

    `relation` was a second copy of what `grade.py` already says about C2, so
    the two could drift. The payload now names the rule and carries the entry.
    """
    meta = build(atc_pkl, priced_db)["meta"]
    assert meta["rule"] == "C2"
    assert "relation" not in meta, "the restated sentence should be gone"
    entry = meta["rules"]["C2"]
    assert entry["grade"] == "C"
    assert "interchange" in entry["action"].lower()
    assert entry["meaning"]


def test_the_class_rule_does_not_share_its_action_with_c1(atc_pkl, priced_db):
    from subst_data.grade import RULE_CATALOGUE
    entry = build(atc_pkl, priced_db)["meta"]["rules"]["C2"]
    assert entry["action"] != RULE_CATALOGUE["C1"].action

def test_export_does_not_silently_choose_the_first_of_multiple_rxnorm_ids(tmp_path, priced_db):
    from subst_data.ingredient_atc import resolve

    class Lookup(FakeBackend):
        def _get(self, path, **params):
            if path == "rxcui.json":
                names = {"DRUG A": ["1"], "DRUG B": ["2"], "AMBIGUOUS": ["3", "4"]}
                return {"idGroup": {"rxnormId": names[params["name"]]}}
            if path.endswith("/allProperties.json"):
                return {"propConceptGroup": {"propConcept": [
                    {"propName": "ATC", "propValue": "C10AA05"},
                    {"propName": "ATC", "propValue": "N06AB?"}]}}
            return super()._get(path, **params)

    ingredients = {key: {"base": key, "ingredient": key}
                   for key in ("DRUG A", "DRUG B", "AMBIGUOUS")}
    path = tmp_path / "atc.pkl"
    path.write_bytes(pickle.dumps(resolve(ingredients, backend=Lookup())))
    groups = build(path, priced_db)["groups"]
    assert [g["c"] for g in groups] == ["C10AA"]
    assert [m["i"] for m in groups[0]["mem"]] == ["DRUG A", "DRUG B"]
