#!/usr/bin/env python3
"""Report how old the committed FDA/CMS extracts are.

The frontend warns a *reader* that an extract has aged (`services/api/dataAge.ts`).
This is the other half: it tells the *maintainers*, on a schedule, before anyone
visiting the site has to be told.

It deliberately makes no network call. The upstream cadence is already known --
CMS republishes NADAC weekly, FDA revises the Orange Book monthly and the Purple
Book monthly -- so the age of what is committed is a sufficient trigger on its
own. Checking upstream would add a way for this to fail that has nothing to do
with staleness: a rate limit, a moved endpoint or an FDA outage would either
raise a false alarm or, worse, fail quietly and leave the real staleness
unreported.

    python check_data_freshness.py            # human-readable
    python check_data_freshness.py --github   # emit GitHub Actions outputs

Exits 1 when any extract is past the threshold, so CI can branch on it.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import os
import sys
from datetime import date, datetime, timezone
from pathlib import Path

DATA = Path(__file__).resolve().parent / "frontend" / "public" / "data"

#: Thresholds mirror `dataAge.ts`, so the site and the maintainers agree on
#: what counts as stale.
STALE_DAYS = 90

EXTRACTS = {
    "substitutability.json": ("Orange Book", ("orange_book", "openfda_ndc", "nadac")),
    "biologics.json": ("Purple Book", ("purple_book", "openfda_ndc", "nadac")),
    "atc_classes.json": ("ATC", ("rxnav", "orange_book", "openfda_ndc", "nadac")),
}
REBUILD = "python refresh_extracts.py"


def snapshot_id(data: dict) -> str:
    """Bind the release to its provenance, products, lookup indexes and rules."""
    digest = hashlib.sha256()
    for filename in EXTRACTS:
        item = data[filename]
        meta = {k: v for k, v in item["meta"].items() if k not in {"snapshot", "generated"}}
        digest.update(json.dumps({**item, "meta": meta}, sort_keys=True).encode())
    return digest.hexdigest()[:16]


def check(today: date | None = None, data_dir: Path | None = None) -> list[dict]:
    """Fail closed on missing source versions, clock errors and partial releases."""
    today = today or datetime.now(timezone.utc).date()
    report = []
    snapshots, data = set(), {}
    source_versions: dict[str, set[tuple[date, str]]] = {}
    for filename, (label, required) in EXTRACTS.items():
        path = (data_dir or DATA) / filename
        item = {"label": label, "file": filename, "generated": None, "days": None,
                "stale": True, "rebuild": REBUILD, "note": ""}
        report.append(item)
        try:
            data[filename] = json.loads(path.read_text(encoding="utf-8"))
            meta = data[filename]["meta"]
            generated = date.fromisoformat(meta["generated"])
            versions = {k: date.fromisoformat(meta["sources"][k]["date"]) for k in required}
            for k in required:
                source = meta["sources"][k]
                retrieved = date.fromisoformat(source["retrieved"])
                if (not versions[k] <= retrieved <= generated
                        or not re.fullmatch("[a-f0-9]{64}", source["sha256"])):
                    raise ValueError("invalid source provenance")
            if (not meta["snapshot"] or generated > today or max(versions.values()) > generated):
                raise ValueError("invalid date or snapshot")
            snapshots.add(meta["snapshot"])
            for name, version in versions.items():
                source_versions.setdefault(name, set()).add((version, meta["sources"][name]["sha256"]))
            oldest = min(versions, key=versions.get)
            days = (today - versions[oldest]).days
            item.update(generated=generated.isoformat(), days=days, stale=days >= STALE_DAYS,
                        note=f"{oldest} {versions[oldest]}")
        except FileNotFoundError:
            item["note"] = "missing"
        except (ValueError, KeyError, TypeError):
            item["note"] = "invalid or missing source provenance"
    if len(snapshots) > 1:
        for item in report:
            if item["days"] is not None:
                item.update(stale=True, note="mixed snapshots")
    elif not any(r["stale"] for r in report):
        conflicts = {name for name, versions in source_versions.items() if len(versions) > 1}
        if conflicts:
            for item in report:
                if affected := conflicts.intersection(EXTRACTS[item["file"]][1]):
                    item.update(stale=True, note="conflicting source versions: " + ", ".join(sorted(affected)))
        elif len({item["generated"] for item in report}) != 1:
            # Snapshot IDs intentionally survive identical reruns. A release
            # still has to come from one export, including its visible date.
            for item in report:
                item.update(stale=True, note="mixed generation dates")
        elif snapshot_id(data) not in snapshots:
            for item in report:
                item.update(stale=True, note="extract content changed since release")
    return report


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--github", action="store_true",
                        help="write stale=/summary= to $GITHUB_OUTPUT")
    args = parser.parse_args(argv)

    report = check()
    stale = [row for row in report if row["stale"]]

    for row in report:
        mark = "STALE" if row["stale"] else ("review" if row["days"] >= 60 else "ok")
        elapsed = "" if row["days"] is None else f" ({row['days']} days)"
        print(f"{mark:6} {row['label']:15} {row['note']}{elapsed}")

    if not stale:
        if any(row["days"] >= 60 for row in report):
            print("Review sources aged 60 days or more before the next monthly check.")
        print(f"\nAll extracts are under {STALE_DAYS} days old.")
        return 0

    lines = ["Source versions need review before the next release.", ""]
    lines.extend(f"- **{row['label']}** — {row['note']}" for row in stale)
    lines.extend(["", f"From `Changjin/` run `{REBUILD}`, review the audit and commit all three extracts."])
    summary = "\n".join(lines)

    print()
    print(summary)

    if args.github and (out := os.environ.get("GITHUB_OUTPUT")):
        with open(out, "a", encoding="utf-8") as handle:
            handle.write("stale=true\n")
            handle.write("summary<<EOF\n" + summary + "\nEOF\n")
    return 1


if __name__ == "__main__":
    sys.exit(main())
