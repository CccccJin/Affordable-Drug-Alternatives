"""Tests for the committed-extract staleness check.

The check exists because the failure is silent: a price that is quietly two
years old renders exactly like a current one. These pin the two behaviours that
make it useful — it fires on age alone, and it says what to run.
"""
from __future__ import annotations

import json
import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from check_data_freshness import EXTRACTS, STALE_DAYS, check, main, snapshot_id  # noqa: E402


def write_extract(directory: Path, filename: str, generated: str) -> None:
    (directory / filename).write_text(
        json.dumps({"meta": {
            "generated": generated, "snapshot": "one",
            "sources": {name: {"date": generated, "retrieved": generated, "sha256": "a" * 64}
                        for name in EXTRACTS[filename][1]},
        }}), encoding="utf-8"
    )


def build(tmp_path: Path, generated: str = "2027-01-01") -> Path:
    write_extract(tmp_path, "substitutability.json", generated)
    write_extract(tmp_path, "biologics.json", generated)
    write_extract(tmp_path, "atc_classes.json", generated)
    data = {name: json.loads((tmp_path / name).read_text()) for name in EXTRACTS}
    snapshot = snapshot_id(data)
    for name, payload in data.items():
        payload["meta"]["snapshot"] = snapshot
        (tmp_path / name).write_text(json.dumps(payload))
    return tmp_path


def test_a_current_extract_is_not_flagged(tmp_path):
    build(tmp_path, "2027-01-01")
    report = check(today=date(2027, 2, 1), data_dir=tmp_path)

    assert all(not row["stale"] for row in report)
    assert [row["days"] for row in report] == [31, 31, 31]


def test_the_threshold_is_the_boundary(tmp_path):
    build(tmp_path, "2027-01-01")

    generated = date(2027, 1, 1)
    day_before = check(today=generated + timedelta(days=STALE_DAYS - 1),
                       data_dir=tmp_path)
    on_the_day = check(today=generated + timedelta(days=STALE_DAYS),
                       data_dir=tmp_path)

    assert all(not row["stale"] for row in day_before)
    assert all(row["stale"] for row in on_the_day)


def test_a_missing_extract_counts_as_stale(tmp_path):
    """Absent provenance is not evidence of currency."""
    write_extract(tmp_path, "substitutability.json", "2027-01-01")
    report = check(today=date(2027, 1, 2), data_dir=tmp_path)

    biologics = next(r for r in report if r["file"] == "biologics.json")
    assert biologics["stale"] is True
    assert biologics["note"] == "missing"
    assert biologics["generated"] is None


def test_each_extract_carries_the_command_that_rebuilds_it(tmp_path):
    build(tmp_path)
    report = check(today=date(2027, 1, 2), data_dir=tmp_path)
    by_file = {row["file"]: row["rebuild"] for row in report}

    assert set(by_file) == {"substitutability.json", "biologics.json", "atc_classes.json"}
    assert set(by_file.values()) == {"python refresh_extracts.py"}


def test_reexporting_old_sources_or_mixing_snapshots_cannot_pass(tmp_path):
    build(tmp_path)
    path = tmp_path / "atc_classes.json"
    payload = json.loads(path.read_text())
    payload["meta"]["sources"]["rxnav"]["date"] = "2025-06-15"
    path.write_text(json.dumps(payload))
    report = check(today=date(2027, 1, 2), data_dir=tmp_path)
    assert [row["file"] for row in report if row["stale"]] == ["atc_classes.json"]
    build(tmp_path)
    payload = json.loads(path.read_text())
    payload["meta"]["snapshot"] = "different"
    path.write_text(json.dumps(payload))
    assert any(row["stale"] for row in check(today=date(2027, 1, 2), data_dir=tmp_path))


def test_missing_or_malformed_source_dates_are_not_current(tmp_path):
    build(tmp_path)
    (tmp_path / "biologics.json").write_text('{"meta":{"generated":"2027-01-01"}}')
    (tmp_path / "substitutability.json").write_text('{"meta":{"generated":"broken"}}')
    report = check(today=date(2027, 1, 2), data_dir=tmp_path)
    assert [row["file"] for row in report if row["stale"]] == [
        "substitutability.json", "biologics.json"]


def test_the_two_extracts_are_checked_independently(tmp_path):
    write_extract(tmp_path, "substitutability.json", "2027-01-01")
    write_extract(tmp_path, "biologics.json", "2026-01-01")
    report = {r["file"]: r for r in check(today=date(2027, 2, 1), data_dir=tmp_path)}

    assert report["substitutability.json"]["stale"] is False
    assert report["biologics.json"]["stale"] is True


def test_the_committed_extracts_are_currently_fresh():
    """Guards the repository itself, not just the function."""
    report = check()
    stale = [r["label"] for r in report if r["stale"]]

    assert not stale, (
        f"{stale} is past {STALE_DAYS} days — rebuild it, or this is exactly the "
        "silent ageing the check exists to catch"
    )


def test_the_cli_exits_zero_only_when_everything_is_current(capsys):
    assert main([]) == 0
    assert "All extracts are under" in capsys.readouterr().out


def test_changing_a_release_record_or_losing_source_hashes_fails_closed(tmp_path):
    build(tmp_path)
    path = tmp_path / "biologics.json"
    payload = json.loads(path.read_text())
    payload["groups"] = [{"i": "altered after release"}]
    path.write_text(json.dumps(payload))
    assert any(row["stale"] for row in check(today=date(2027, 1, 2), data_dir=tmp_path))
    build(tmp_path)
    payload = json.loads(path.read_text())
    payload["meta"]["sources"]["purple_book"].pop("sha256", None)
    path.write_text(json.dumps(payload))
    assert any(row["stale"] for row in check(today=date(2027, 1, 2), data_dir=tmp_path))

def test_one_snapshot_cannot_claim_two_versions_of_a_shared_source(tmp_path):
    build(tmp_path)
    data = {name: json.loads((tmp_path / name).read_text()) for name in EXTRACTS}
    data["atc_classes.json"]["meta"]["sources"]["nadac"]["sha256"] = "b" * 64
    # Even a newly generated snapshot ID cannot reconcile two different surveys.
    snapshot = snapshot_id(data)
    for name, payload in data.items():
        payload["meta"]["snapshot"] = snapshot
        (tmp_path / name).write_text(json.dumps(payload))
    report = check(today=date(2027, 1, 2), data_dir=tmp_path)
    assert all(item["stale"] and "nadac" in item["note"] for item in report)

def test_identical_records_cannot_hide_a_partial_rebuild_from_another_day(tmp_path):
    build(tmp_path)
    path = tmp_path / "biologics.json"
    payload = json.loads(path.read_bytes())
    payload["meta"]["generated"] = "2027-01-02"
    path.write_text(json.dumps(payload))
    report = check(today=date(2027, 1, 3), data_dir=tmp_path)
    assert all(row["stale"] and "generation dates" in row["note"] for row in report)
