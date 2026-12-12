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


def write_orange_book_archive(source, day):
    with zipfile.ZipFile(source / "orangebook/EOBZIP.zip", "w") as archive:
        for name in ("products.txt", "patent.txt", "exclusivity.txt"):
            info = zipfile.ZipInfo(name, day.timetuple()[:6])
            archive.writestr(info, (source / "orangebook" / name).read_bytes())


def replace_products(source, contents):
    with zipfile.ZipFile(source / "orangebook/EOBZIP.zip") as archive:
        day = date(*archive.getinfo("products.txt").date_time[:3])
    (source / "orangebook/products.txt").write_text(contents)
    write_orange_book_archive(source, day)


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
    (source / "orangebook/patent.txt").write_text(
        "Appl_Type~Appl_No~Product_No~Patent_No~Patent_Expire_Date_Text~Drug_Substance_Flag~"
        "Drug_Product_Flag~Patent_Use_Code~Delist_Flag~Submission_Date\n"
        "N~123456~001~1234567~Aug 24, 2031~~~U-141~~\n")
    (source / "orangebook/exclusivity.txt").write_text(
        "Appl_Type~Appl_No~Product_No~Exclusivity_Code~Exclusivity_Date\n"
        "N~123456~001~RTO~Jul 13, 2030\n")
    write_orange_book_archive(source, day)
    (source / "purplebook/purplebook.csv").write_text(
        f"Purple Book - {day:%B %Y}\n"
        "N/R/U,Applicant,BLA Number,Product Number,Proper Name,Proprietary Name,License Type,"
        "Marketing Status,Ref. Product Proper Name,Ref. Product Proprietary Name,"
        "Strength,Dosage Form,Route of Administration,Product Presentation\n"
        ",CO,123001,001,SUBSTANCE,REFERENCE,351(a),Rx,,,1MG,Injection,IV,Vial\n"
        ",LAB,123002,001,SUBSTANCE-TEST,FOLLOW,351(k) Biosimilar,Rx,SUBSTANCE,REFERENCE,"
        "1MG,Injection,IV,Vial\n")
    (source / "openfda/drug-ndc-0001-of-0001.json").write_text(json.dumps({
        "meta": {"last_updated": day.isoformat(), "results": {"skip": 0, "limit": 1, "total": 1}},
        "results": [{"product_ndc": "12345-0001", "application_number": "NDA123456",
                     "packaging": [], "openfda": {"rxcui": ["123"]}}],
    }))
    (source / "nadac/nadac_current.csv").write_text(
        "NDC,NADAC Per Unit,Effective Date,As of Date,Classification for Rate Setting,Pricing Unit\n"
        f"12345000101,4,{survey},{survey},B,EA\n")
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
    replace_products(source, products.read_text().replace("1MG~N~", raw + "~N~"))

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


def test_conflicting_orange_book_product_cannot_overwrite_another_label(release_dirs):
    source, cache, data = release_dirs
    contents = (source / "orangebook/products.txt").read_text()
    conflicting = contents.splitlines()[1].replace("FIRST", "CONFLICT")
    replace_products(source, contents + conflicting + "\n")

    with pytest.raises(ValueError, match="Orange Book.*NDA123456/001"):
        release.refresh(source)
    assert not any(data.iterdir())
    assert not (cache / "substitutability.sqlite").exists()


@pytest.mark.parametrize("problem", ["duplicate", "missing product number", "short row", "partial changes only"])
def test_purple_book_requires_identifiable_rows_in_the_cumulative_section(release_dirs, problem):
    source, cache, data = release_dirs
    path = source / "purplebook/purplebook.csv"
    contents = path.read_text()
    if problem == "duplicate":
        contents += contents.splitlines()[2].replace("REFERENCE", "CONFLICT") + "\n"
    elif problem == "short row":
        contents += ",OTHER,123003,004,SUBSTANCE\n"
    elif problem == "missing product number":
        contents = contents.replace("123002,001", "123002,")
    else:
        contents = contents.replace("Purple Book -", "Purple Book Monthly Historical Data Changes Report -")
        contents = contents.replace("\n,CO,", "\nN,CO,").replace("\n,LAB,", "\nU,LAB,")
    path.write_text(contents)
    with pytest.raises(ValueError, match="Purple Book"):
        release.refresh(source)
    assert not any(data.iterdir())
    assert not (cache / "substitutability.sqlite").exists()


@pytest.mark.parametrize("label", ["351(k) NOT Interchangeable", "351(k) Biosimilar (interchangeability pending)",
                                   "351(k) Unknown", ""])
def test_unknown_purple_book_licence_cannot_create_an_interchangeability_finding(release_dirs, label):
    source, cache, data = release_dirs
    path = source / "purplebook/purplebook.csv"
    path.write_text(path.read_text().replace("351(k) Biosimilar", label))
    with pytest.raises(ValueError, match="Purple Book.*[Ll]icense"):
        release.refresh(source)
    assert not any(data.iterdir())
    assert not (cache / "substitutability.sqlite").exists()


@pytest.mark.parametrize("problem", ["empty", "partial", "next page", "missing counts",
                                     "missing packages", "broken identifier", "uncounted records"])
def test_full_release_rejects_an_incomplete_openfda_directory(release_dirs, problem):
    source, cache, data = release_dirs
    directory = source / "openfda/drug-ndc-0001-of-0001.json"
    payload = json.loads(directory.read_bytes())
    if problem == "empty":
        payload["results"].clear()
        payload["meta"]["results"].update(limit=0, total=0)
    elif problem == "partial":
        payload["meta"]["results"]["total"] = 2
    elif problem == "next page":
        payload["meta"]["results"]["skip"] = 1
    elif problem == "missing counts":
        del payload["meta"]["results"]
    elif problem == "missing packages":
        del payload["results"][0]["packaging"]
    elif problem == "broken identifier":
        payload["results"][0]["product_ndc"] = "missing"
    else:
        payload["results"].append({"product_ndc": "12345-0002", "packaging": [], "openfda": {}})
    directory.write_text(json.dumps(payload))
    with pytest.raises(ValueError, match="openFDA"):
        release.refresh(source)
    assert not any(data.iterdir())
    assert not (cache / "substitutability.sqlite").exists()


@pytest.mark.parametrize("original,replacement", [
    ("123456", "123x456"), ("123458", "12345"), ("~001~", "~X01~"),
    ("~N~123458~", "~B~123458~"), ("~TWO~LAB~", "~~LAB~"),
    ("TE_Code~Approval_Date", "TE_Code~TE_Code"),
    ("Strength~Appl_Type", "Changed~Appl_Type"),
])
def test_invalid_orange_book_record_cannot_invent_or_drop_an_fda_id(release_dirs, original, replacement):
    source, cache, data = release_dirs
    contents = (source / "orangebook/products.txt").read_text()
    assert original in contents
    replace_products(source, contents.replace(original, replacement, 1))
    with pytest.raises(ValueError, match="Orange Book"):
        release.refresh(source)
    assert not any(data.iterdir())
    assert not (cache / "substitutability.sqlite").exists()


@pytest.mark.parametrize("name", ["patent.txt", "exclusivity.txt"])
@pytest.mark.parametrize("problem", ["stale", "missing"])
def test_release_refuses_mixed_or_incomplete_orange_book_archive(release_dirs, name, problem):
    source, cache, data = release_dirs
    release.refresh(source)
    before = (cache / "substitutability.sqlite").read_bytes()
    old = {file: (data / file).read_bytes() for file in release.EXTRACTS}
    path = source / "orangebook" / name
    if problem == "missing":
        path.unlink()
    else:
        path.write_text(path.read_text().replace("123456", "123458"))
    with pytest.raises(ValueError, match="Orange Book.*" + name):
        release.refresh(source)
    assert (cache / "substitutability.sqlite").read_bytes() == before
    assert {file: (data / file).read_bytes() for file in old} == old


def test_patent_and_exclusivity_evidence_uses_named_fields_when_the_source_reorders_columns(release_dirs):
    source, cache, _ = release_dirs
    for name in ["patent.txt", "exclusivity.txt"]:
        path = source / "orangebook" / name
        lines = [line.split("~") for line in path.read_text().splitlines()]
        for fields in lines:
            fields[3], fields[4] = fields[4], fields[3]
        path.write_text("".join("~".join(row) + "\n" for row in lines))
    replace_products(source, (source / "orangebook/products.txt").read_text())
    release.refresh(source)

    with closing(sqlite3.connect(cache / "substitutability.sqlite")) as db:
        assert db.execute("SELECT appl_no, product_no, patent_no, expire_date FROM ob_patent").fetchall() == [
            ("NDA123456", "001", "1234567", "Aug 24, 2031")]
        assert db.execute("SELECT * FROM ob_exclusivity").fetchall() == [
            ("NDA123456", "001", "RTO", "Jul 13, 2030")]


@pytest.mark.parametrize("bad_ids", ["123", {"123": True}, ["13x2"], [123], [""]])
def test_openfda_rxnorm_edges_require_an_array_of_whole_identifiers(release_dirs, bad_ids):
    source, cache, data = release_dirs
    directory = source / "openfda/drug-ndc-0001-of-0001.json"
    payload = json.loads(directory.read_bytes())
    payload["results"][0]["openfda"]["rxcui"] = bad_ids
    directory.write_text(json.dumps(payload))
    with pytest.raises(ValueError, match="openFDA.*RxCUI"):
        release.refresh(source)
    assert not any(data.iterdir())
    assert not (cache / "substitutability.sqlite").exists()


@pytest.mark.parametrize("column", ["Strength", "Route of Administration", "Product Presentation",
                                    "Ref. Product Proprietary Name", "License Type"])
def test_full_release_requires_the_purple_book_product_fields(release_dirs, column):
    source, cache, data = release_dirs
    path = source / "purplebook/purplebook.csv"
    path.write_text(path.read_text().replace(column, "Changed"))
    with pytest.raises(ValueError, match="Purple Book.*columns"):
        release.refresh(source)
    assert not any(data.iterdir())
    assert not (cache / "substitutability.sqlite").exists()

@pytest.mark.parametrize("problem", ["missing flag", "unknown flag", "shifted row", "bad decimal", "mixed invalid"])
def test_release_rejects_unverifiable_nadac_members_even_if_one_package_is_valid(release_dirs, problem):
    source, cache, data = release_dirs
    survey = source / "nadac/nadac_current.csv"
    header, valid = survey.read_text().splitlines()
    row = valid.replace("12345000101", "12345000102")
    if problem == "missing flag":
        header = header.replace("Classification for Rate Setting", "Unknown field")
    elif problem == "unknown flag":
        row = row.replace(",B,", ",Unknown,")
    elif problem == "shifted row":
        row += ",unexpected"
    elif problem == "bad decimal":
        row = row.replace(",4,", ",4_0,")
    else:
        row = row.replace(",EA", ",UNKNOWN")
    survey.write_text("\n".join([header, valid, row]) + "\n")
    with pytest.raises(ValueError, match="NADAC"):
        release.refresh(source)
    assert not any(data.iterdir())
    assert not (cache / "substitutability.sqlite").exists()
