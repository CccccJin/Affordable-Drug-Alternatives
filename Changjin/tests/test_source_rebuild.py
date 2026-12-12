"""Exercise the published build commands with tiny independent source files."""
import json
import sqlite3
from pathlib import Path

from subst_data import build_db, nadac


def test_package_identity_excludes_samples_ambiguous_products_and_invalid_dates(tmp_path):
    product = dict(product_ndc="12345-001", application_number="NDA123456",
                   marketing_start_date="20240304", marketing_end_date="20261231",
                   packaging=[dict(package_ndc="12345-001-01", sample=False, marketing_start_date="20250102"),
                              dict(package_ndc="12345-001-02", sample=True),
                              dict(package_ndc="12345-001-03", sample=False, marketing_end_date="bad"),
                              dict(package_ndc="12345-002-04", sample=False)])
    multiple = dict(product, product_ndc="12345-003", openfda={"rxcui": ["17"]},
                    packaging=[dict(package_ndc="12345-003-01", sample=False)])
    records = [product, multiple, dict(multiple, application_number="ANDA234567")]
    builder = build_db.Builder(source_dir=tmp_path)
    builder.ndc_json.parent.mkdir()
    builder.ndc_json.write_text(json.dumps({"results": records}))
    with sqlite3.connect(":memory:") as conn:
        conn.executescript(build_db.SCHEMA)
        builder.load_ndc(conn)
        assert conn.execute("SELECT ndc11,ndc9,starts,ends FROM ndc_package").fetchall() == [
            ("12345000101", "123450001", "2025-01-02", "2026-12-31")]
        assert not conn.execute("SELECT * FROM ndc_rxcui WHERE rxcui='17'").fetchall()


def test_rebuilding_fda_keeps_cms_statistics_and_rechecks_the_join(tmp_path: Path):
    for folder in ["orangebook", "openfda", "purplebook"]:
        (tmp_path / folder).mkdir()
    (tmp_path / "orangebook/products.txt").write_text(
        "Ingredient~DF;Route~Trade_Name~Applicant~Strength~Appl_Type~Appl_No~Product_No~TE_Code~"
        "Approval_Date~RLD~RS~Type~Applicant_Full_Name\n"
        "ONE~TABLET;ORAL~ONE~CO~1MG~N~123456~001~AB~2020~Yes~No~RX~COMPANY\n")
    ndc = tmp_path / "openfda/drug-ndc-0001-of-0001.json"
    ndc.write_text(json.dumps({"results": [{"product_ndc": "12345-0001",
                                           "application_number": "NDA123456"}]}))
    (tmp_path / "purplebook/purplebook.csv").write_text(
        "N/R/U,Applicant,BLA Number,Proprietary Name,Product Presentation,Product Number\n"
        ",CO,761201,Semglee,Autoinjector,002\n")
    survey = tmp_path / "weekly.csv"
    survey.write_text("NDC,NADAC Per Unit,Effective Date,As of Date,Pricing Unit\n"
                      "12345000101,4,10/01/2026,11/04/2026,EA\n")
    db = tmp_path / "data.sqlite"
    build_db.Builder(db, source_dir=tmp_path).run()
    nadac.build(db, survey)
    ndc.write_text('{"results": []}')
    build_db.Builder(db, source_dir=tmp_path).run()
    with sqlite3.connect(db) as conn:
        assert conn.execute("SELECT presentation FROM pb_product").fetchone() == ("Autoinjector",)
        assert conn.execute("SELECT note FROM build_stat WHERE section='nadac' "
                            "AND metric='as_of'").fetchall() == [("2026-11-04",)]
        assert conn.execute("SELECT value FROM build_stat WHERE section='nadac_join' "
                            "AND metric='matched_openfda_ndc'").fetchall() == [(0.0,)]
    from subst_data.coverage import Report
    report = Report(db)
    report.nadac()
    text = "\n".join(report.lines)
    assert "2026-11-04" in text and "11-digit" in text
    assert "0 of 1" in text


def test_release_audit_rejects_old_pairing_even_if_regenerated():
    from refresh_extracts import audit_ob
    a = dict(a="NDA021368", no="003", t="CIALIS", te="AB1", p=8, b=1, u="EA",
             ndc="00001000101", date="2026-12-01")
    b = dict(a="ANDA216932", no="001", t="ALYQ", te="AB2", p=1, b=0, u="EA",
             ndc="00002000101", date="2026-12-01")
    group = dict(i="TADALAFIL", df="TABLET", r="ORAL", s="20MG", rule="A1",
                 code="AB1", mem=[a, b], n=2, sv=87.5, su="EA")
    assert audit_ob([group])
    assert not audit_ob([{**group, "mem": [a, {**b, "te": "AB1,AB2"}]}])
    assert audit_ob([{**group, "mem": [a, {**b, "te": "AB1", "date": None}]}])
    assert audit_ob([{**group, "mem": [a, {**b, "te": "AB1", "u": "ML"}]}])


def test_release_replay_refuses_a_partial_rxnav_cache(tmp_path):
    import pytest
    from subst_data.rxnav import RxNavREST
    from subst_data.export_atc_classes import class_names
    cache = tmp_path / "http.sqlite"
    ask = RxNavREST(cache, offline=True)
    assert ask._get("version.json") == {}
    ask.cache.conn.close()
    release = RxNavREST(cache, offline=True, strict=True)
    with pytest.raises(ValueError, match="missing"):
        release._get("version.json")
    with pytest.raises(ValueError, match="missing"):
        class_names(["C10AA"], backend=release)
    release.cache.conn.close()

def test_release_checks_the_whole_package_set_not_only_the_lowest_amount():
    from refresh_extracts import audit_ob

    brand = dict(a="NDA123456", no="001", t="BRAND", te="AB", p=8, b=1, u="EA",
                 ndc="00001000101", date="2026-12-01")
    generic = dict(a="ANDA123457", no="001", t="OTHER", te="AB", p=1, b=0, u="EA",
                   ndc="00002000101", date="2026-11-25")
    extra = dict(ndc="00001000102", date="2026-12-01", p=9, u="EA")

    def findings(**override):
        member = {**brand, "other_packages": [{**extra, **override}]}
        return audit_ob([dict(i="INGREDIENT", df="TABLET", r="ORAL", s="20MG", rule="A1",
                              code="AB", mem=[member, generic], n=2, sv=87.5, su="EA")])

    assert not findings()
    assert findings(ndc=generic["ndc"])
    assert findings(ndc=brand["ndc"])
    assert findings(ndc="1234")
    assert findings(date="2026-02-31")
    assert findings(p=7)
    assert findings(u="ML")

def test_failed_nadac_rebuild_preserves_the_previous_survey_and_statistics(tmp_path):
    import pytest
    from contextlib import closing

    db = tmp_path / "previous.sqlite"
    with closing(sqlite3.connect(db)) as conn, conn:
        conn.executescript(build_db.SCHEMA + nadac.SCHEMA)
        conn.execute("INSERT INTO nadac_acquisition_cost(ndc11,acquisition_cost) VALUES ('12345000101',9)")
        conn.execute("INSERT INTO build_stat VALUES ('nadac','as_of',0,NULL,'2026-11-04')")
        # Simulate a read-only downstream destination during the final stats write.
        conn.execute("CREATE TRIGGER locked BEFORE INSERT ON build_stat "
                     "BEGIN SELECT RAISE(ABORT, 'statistics not writable'); END")
    survey = tmp_path / "weekly.csv"
    survey.write_text("NDC,NADAC Per Unit,Effective Date,As of Date,Pricing Unit\n"
                      "12345000101,4,10/01/2026,11/11/2026,EA\n")
    with pytest.raises(sqlite3.IntegrityError, match="not writable"):
        nadac.build(db, survey)
    with closing(sqlite3.connect(db)) as conn:
        assert conn.execute("SELECT acquisition_cost FROM nadac_acquisition_cost").fetchall() == [(9.0,)]
        assert conn.execute("SELECT note FROM build_stat WHERE metric='as_of'").fetchall() == [("2026-11-04",)]
