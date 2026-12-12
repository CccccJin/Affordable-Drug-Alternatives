"""Run the public offline release command against tiny source files, without network access."""
from __future__ import annotations

import json
import os
import sqlite3
import zipfile
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest

import refresh_extracts as release
from subst_data import build_db, structures


@pytest.fixture
def release_dirs(tmp_path, monkeypatch):
    source, cache, data = (tmp_path / folder for folder in ("source", "cache", "data"))
    cache.mkdir()
    data.mkdir()
    for folder in ("orangebook", "purplebook", "openfda", "nadac"):
        (source / folder).mkdir(parents=True)
    monkeypatch.setattr(release, "CACHE", cache)
    monkeypatch.setattr(release, "DATA", data)
    monkeypatch.setattr(build_db, "DB_PATH", cache / "substitutability.sqlite")
    monkeypatch.setattr(structures, "CHEMBL_CSV", tmp_path / "chembl.csv")
    # Keep source dates inside the freshness window in any time zone.
    today = datetime.now(timezone.utc)
    day = min(date.today(), today.date()) - timedelta(days=1)
    survey = day.strftime("%m/%d/%Y")
    products = source / "orangebook/products.txt"
    products.write_text(
        "Ingredient~DF;Route~Trade_Name~Applicant~Strength~Appl_Type~Appl_No~Product_No~TE_Code~"
        "Approval_Date~RLD~RS~Type~Applicant_Full_Name\n"
        "ONE~TABLET;ORAL~FIRST~CO~1MG~N~123456~001~AB~2020~Yes~No~RX~COMPANY\n"
        "ONE~TABLET;ORAL~ONE~LAB~1MG~A~123457~001~AB~2020~No~No~RX~LAB\n"
        "TWO~TABLET;ORAL~TWO~LAB~2MG~N~123458~001~AB~2020~Yes~No~RX~LAB\n")
    with zipfile.ZipFile(source / "orangebook/EOBZIP.zip", "w") as archive:
        archive.writestr(zipfile.ZipInfo("products.txt", day.timetuple()[:6]), products.read_bytes())
    (source / "purplebook/purplebook.csv").write_text(
        f"Purple Book - {day:%B %Y}\n"
        "N/R/U,Applicant,BLA Number,Product Number,Proper Name,Proprietary Name,License Type,"
        "Marketing Status,Ref. Product Proper Name,Ref. Product Proprietary Name\n"
        ",CO,123001,001,SUBSTANCE,REFERENCE,351(a),Rx,,\n"
        ",LAB,123002,001,SUBSTANCE-TEST,FOLLOW,351(k) Biosimilar,Rx,SUBSTANCE,REFERENCE\n")
    (source / "openfda/drug-ndc-0001-of-0001.json").write_text(json.dumps({
        "meta": {"last_updated": day.isoformat()},
        "results": [{"product_ndc": "12345-0001", "application_number": "NDA123456"}],
    }))
    (source / "nadac/nadac_current.csv").write_text(
        "NDC,NADAC Per Unit,Effective Date,As of Date,Pricing Unit\n"
        f"12345000101,4,{survey},{survey},EA\n")
    structures.CHEMBL_CSV.write_text("molecule_synonyms,canonical_smiles\nONE,CCO\nTWO,CCC\n")
    replies = {"version.json": {"version": f"{day:%d-%b-%Y}"},
               "rxclass/class/byId.json?classId=A01AA": {}}
    for n, name in enumerate(("ONE", "TWO"), 1):
        replies[f"rxcui.json?name={name}&search=2"] = {"idGroup": {"rxnormId": [str(n)]}}
        replies[f"rxcui/{n}/allProperties.json?prop=codes"] = {
            "propConceptGroup": {"propConcept": [{"propName": "ATC", "propValue": f"A01AA0{n}"}]}}
    with closing(sqlite3.connect(source / "rxnav_atc.sqlite")) as conn, conn:
        conn.execute("CREATE TABLE http_cache (url TEXT PRIMARY KEY, fetched_at REAL, payload TEXT)")
        conn.executemany("INSERT INTO http_cache VALUES (?,?,?)", [
            ("https://rxnav.nlm.nih.gov/REST/" + key, today.timestamp(), json.dumps(reply))
            for key, reply in replies.items()])
    return source, cache, data


def test_release_keeps_the_annotated_fda_field_bound_to_the_right_product(release_dirs):
    source, cache, data = release_dirs
    products = source / "orangebook/products.txt"
    raw = ("1MG **Federal Register determination that product was not discontinued or "
           "withdrawn for safety or effectiveness reasons**")
    products.write_text(products.read_text().replace("1MG~N~", raw + "~N~"))
    archive_path = source / "orangebook/EOBZIP.zip"
    with zipfile.ZipFile(archive_path) as archive:
        info = archive.getinfo("products.txt")
    with zipfile.ZipFile(archive_path, "w") as archive:
        archive.writestr(info, products.read_bytes())

    release.refresh(source)
    groups = json.loads((data / "substitutability.json").read_bytes())["groups"]
    assert len(groups) == 1 and groups[0]["s"] == "1MG"
    first, second = sorted(groups[0]["mem"], key=lambda m: m["a"], reverse=True)
    assert (first["a"], first["source_strength"]) == ("NDA123456", raw)
    with closing(sqlite3.connect(cache / "substitutability.sqlite")) as db:
        db.row_factory = sqlite3.Row
        assert not release.audit_ob(groups, db)
        first["source_strength"] = "2MG" + raw[3:]
        assert release.audit_ob(groups)
        first.pop("source_strength")
        second["source_strength"] = raw
        assert release.audit_ob(groups, db)


def test_coverage_counts_distinct_products_and_te_codes_against_the_right_denominators(release_dirs, tmp_path):
    from subst_data.coverage import main

    source, cache, _ = release_dirs
    products = source / "orangebook/products.txt"
    note = (" **Federal Register determination that product was not discontinued or "
            "withdrawn for safety or effectiveness reasons**")
    products.write_text(products.read_text().replace("1MG~N~", "1MG" + note + "~N~")
                        .replace("~AB~", "~AB1,AB2~", 1).replace("~AB~", "~AB1~", 1)
                        .replace("~AB~", "~BX~"))
    db = cache / "report.sqlite"
    build_db.Builder(db, source_dir=source).run()
    report = main(tmp_path / "report.md", db).read_text()
    assert "| Products in groups with multiple applications | 2 |" in report
    assert "| Distinct products carrying a TE code | 3 |" in report
    assert "| Individual code assignments | 4 |" in report
    assert "| `BX` | 1 | `B1` |" in report
    assert "`U5`" in report and "`U4`" in report
    assert "grade **" not in report


def test_refresh_restores_the_whole_previous_release_after_a_late_write_failure(release_dirs, monkeypatch):
    source, cache, data = release_dirs
    (cache / "orangebook").mkdir()
    (cache / "orangebook/products.txt").write_bytes(b"previous source")
    (cache / "structures.pkl").write_bytes(b"previous structures")
    with closing(sqlite3.connect(build_db.DB_PATH)) as db, db:
        db.execute("CREATE TABLE part_d (value TEXT)")
        db.execute("INSERT INTO part_d VALUES ('local data')")
    for name in release.EXTRACTS:
        (data / name).write_bytes(b"previous release")

    def published():
        return {path: path.read_bytes() for folder in (cache, data)
                for path in folder.rglob("*") if path.is_file() and not path.name.startswith(".")}

    before = published()
    replace = os.replace

    def disk_error(src, dst, **kwargs):
        if Path(dst) == data / "atc_classes.json":
            raise OSError("no space for final extract")
        return replace(src, dst, **kwargs)

    monkeypatch.setattr(os, "replace", disk_error)
    with pytest.raises(OSError, match="no space"):
        release.refresh(source)
    assert published() == before

def test_refresh_is_replayable_without_overwriting_local_notes_or_part_d(release_dirs):
    source, cache, data = release_dirs
    (cache / "orangebook").mkdir()
    local = cache / "orangebook/notes.txt"
    local.write_bytes(b"keep local")
    (source / "orangebook/notes.txt").write_bytes(b"unrelated to the release")
    with closing(sqlite3.connect(build_db.DB_PATH)) as db, db:
        db.execute("CREATE TABLE part_d (value TEXT)")
        db.execute("INSERT INTO part_d VALUES ('local data')")
    release.refresh(source)
    assert local.read_bytes() == b"keep local"
    with closing(sqlite3.connect(build_db.DB_PATH)) as db:
        assert db.execute("SELECT value FROM part_d").fetchall() == [("local data",)]
    saved = {name: (data / name).read_bytes() for name in release.EXTRACTS}
    assert not any(item["stale"] for item in release.check(data_dir=data))
    release.refresh(cache)
    assert all((data / name).read_bytes() == content for name, content in saved.items())

def test_concurrent_refresh_cannot_take_over_a_release_in_progress(release_dirs, monkeypatch):
    source, cache, data = release_dirs
    replace = os.replace
    attempts = []

    def overlapping_write(src, dst, **kwargs):
        if Path(dst) == data / "substitutability.json" and not attempts:
            attempts.append(True)
            with pytest.raises(RuntimeError, match="refresh already in progress"):
                release.refresh(source)
        return replace(src, dst, **kwargs)

    monkeypatch.setattr(os, "replace", overlapping_write)
    release.refresh(source)
    assert attempts and not any(item["stale"] for item in release.check(data_dir=data))
    # A completed release must relinquish the lock.
    release.refresh(cache)

def test_offline_export_uses_one_utc_day_regardless_of_machine_time_zone(release_dirs, monkeypatch):
    import time

    if not hasattr(time, "tzset"):
        pytest.skip("This system cannot switch time zones for a running process")
    source, _, data = release_dirs
    try:
        with monkeypatch.context() as timezone_env:
            for zone in ("Pacific/Kiritimati", "Pacific/Pago_Pago"):
                timezone_env.setenv("TZ", zone)
                time.tzset()
                start = datetime.now(timezone.utc).date().isoformat()
                release.refresh(source)
                days = {json.loads((data / name).read_bytes())["meta"]["generated"] for name in release.EXTRACTS}
                assert len(days) == 1 and days <= {start, datetime.now(timezone.utc).date().isoformat()}
                assert not any(item["stale"] for item in release.check(data_dir=data))
    finally:
        time.tzset()

@pytest.mark.parametrize("problem", ["missing", "duplicate", "empty", "unknown unit"])
def test_invalid_cms_delivery_cannot_publish_empty_or_mislabeled_acquisition_costs(release_dirs, problem):
    source, cache, data = release_dirs
    survey = source / "nadac/nadac_current.csv"
    content = survey.read_text()
    if problem == "missing":
        content = content.replace("NADAC Per Unit", "Other amount")
    elif problem == "duplicate":
        content = content.replace("Pricing Unit", "Pricing Unit,NADAC Per Unit").replace(",EA\n", ",EA,9\n")
    elif problem == "unknown unit":
        content = content.replace(",EA\n", ",UNKNOWN\n")
    else:
        content = content.splitlines()[0] + "\n"
    survey.write_text(content)
    with pytest.raises(ValueError, match="NADAC"):
        release.refresh(source)
    assert not any(data.iterdir())
    assert not (cache / "substitutability.sqlite").exists()
