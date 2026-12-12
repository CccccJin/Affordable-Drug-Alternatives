"""Rebuild, validate and publish one coherent local FDA / CMS / RxNav snapshot.

Run from Changjin with Python 3.11+ and RDKit. A normal run fetches new
sources. --offline reads only a previously downloaded source directory and
recomputes every derived record. Neither mode updates a remote deployment.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import pickle
import re
import shutil
import sqlite3
import tempfile
import zipfile
from contextlib import closing
from datetime import date, datetime, timezone
from pathlib import Path

from check_data_freshness import DATA, EXTRACTS, check, snapshot_id
from subst_data import (biologic_sanity, build_db, export_atc_classes, export_biologics,
                        export_frontend, ingredient_atc, nadac, rxnav, sources, structures)

CACHE = build_db.CACHE
RX_CACHE = "rxnav_atc.sqlite"


def audit_ob(groups, conn=None):
    """Independently check every member and recompute differences from the wire format."""
    issues = []
    if conn is not None:
        rows = {(r["appl_no"], r["product_no"]): r for r in conn.execute(
            "SELECT * FROM ob_product WHERE mkt_type='RX'")}
        packages = {r["ndc11"]: r for r in conn.execute(
            "SELECT n.*,p.appl_no FROM nadac_acquisition_cost n "
            "JOIN ndc_product p ON p.ndc9=n.ndc9 "
            "JOIN ndc_package k ON k.ndc11=n.ndc11 AND k.ndc9=p.ndc9 "
            "WHERE (SELECT note FROM build_stat WHERE section='nadac' AND metric='as_of') "
            "BETWEEN k.starts AND k.ends")}
    for g in groups:
        members, code = g["mem"], g["code"]
        key = f"{g['i']} {g['s']} {code}"
        if (len({m["a"] for m in members}) < 2 or len(members) != g["n"]
                or not re.fullmatch(r"AB\d*|AA", code)
                or g["rule"] != ("A2" if code == "AA" else "A1")
                or (code == "AA" and g["r"] != "ORAL")):
            issues.append(f"{key} invalid subgroup")
        for m in members:
            product = (m["a"], m["no"])
            if not all(product) or code not in [c.strip() for c in m["te"].split(",")]:
                issues.append(f"{key} {product} missing shared TE code")
            if conn is not None:
                r = rows.get(product)
                if not r or (r["ingredient"], r["dosage_form"], r["route"], r["strength"],
                             r["trade_name"], r["te_code"]) != (
                        g["i"], g["df"], g["r"], g["s"], m["t"], m["te"]):
                    issues.append(f"{key} {product} conflicts with FDA")
            if m["p"] is None:
                continue
            if not (m["date"] and m["ndc"] and m["u"] and m["p"] > 0):
                issues.append(f"{key} {product} incomplete cost evidence")
            if conn is not None:
                q = packages.get(m["ndc"])
                if not q or (q["appl_no"], q["pricing_unit"], q["effective_date"],
                             round(q["acquisition_cost"], 5), q["classification"] != "G") != (
                        m["a"], m["u"], m["date"], m["p"], bool(m["b"])):
                    issues.append(f"{key} {product} conflicts with NADAC")
        if g["sv"] is None:
            continue
        priced = [m for m in members if m["p"] is not None and m["u"] == g["su"]]
        brands = [m for m in priced if m["b"]]
        generics = [m for m in priced if not m["b"]]
        if len(brands) != 1 or not generics or not brands[0]["p"]:
            issues.append(f"{key} missing unique baseline or compatible quote")
            continue
        baseline = brands[0]["p"]
        other = min(m["p"] for m in generics)
        if round((baseline - other) / baseline * 100, 1) != g["sv"]:
            issues.append(f"{key} incorrect percentage")
    return issues


def _source(path, version, fetched=None):
    with path.open("rb") as fh:
        digest = hashlib.file_digest(fh, "sha256").hexdigest()
    retrieved = datetime.fromtimestamp(fetched or path.stat().st_mtime, timezone.utc)
    return {"date": version, "retrieved": retrieved.date().isoformat(), "sha256": digest}


def _versions(root, db, atc, backend):
    ob, pb = root / "orangebook", root / "purplebook/purplebook.csv"
    with zipfile.ZipFile(ob / "EOBZIP.zip") as zf:
        if zf.read("products.txt") != (ob / "products.txt").read_bytes():
            raise ValueError("Orange Book archive does not match products.txt")
        ob_date = date(*zf.getinfo("products.txt").date_time[:3])
    with pb.open(encoding="utf-8-sig") as fh:
        month = fh.readline().split(",")[0].split(" - ")[-1].strip()
    # The Purple Book header specifies a month. Use its first day conservatively.
    pb_date = datetime.strptime(month, "%B %Y").date()
    with closing(sqlite3.connect(db)) as conn:
        stats = {(s, m): note for s, m, note in conn.execute(
            "SELECT section,metric,note FROM build_stat")}
    version = backend._get("version.json")["version"]
    rx_date = datetime.strptime(version, "%d-%b-%Y").date()
    oldest = backend.cache.conn.execute("SELECT MIN(fetched_at) FROM http_cache").fetchone()[0]
    return {
        "orange_book": _source(ob / "products.txt", ob_date.isoformat()),
        "purple_book": _source(pb, pb_date.isoformat()),
        "openfda_ndc": _source(root / "openfda" / build_db.NDC_JSON.name,
                               stats["openfda_ndc", "export_date"]),
        "nadac": _source(root / "nadac/nadac_current.csv", stats["nadac", "as_of"]),
        "rxnav": _source(atc, rx_date.isoformat(), oldest),
    }


def _download(root):
    sources.fetch_orange_book(force=True, root=root)
    sources.fetch_openfda_ndc(force=True, root=root)
    if not sources.fetch_purple_book(force=True, root=root):
        raise ValueError("The Purple Book download is missing")
    nadac.fetch(force=True, directory=root / "nadac")


def _prepare(root, stage, offline):
    db = stage / "substitutability.sqlite"
    # Keep the user's optional Part D data. The FDA and NADAC tables are rebuilt.
    if build_db.DB_PATH.exists():
        with closing(sqlite3.connect(f"file:{build_db.DB_PATH}?mode=ro", uri=True)) as old, \
                closing(sqlite3.connect(db)) as new:
            old.backup(new)
    build_db.Builder(db, source_dir=root).run()
    nadac.build(db, root / "nadac/nadac_current.csv")
    struct = structures.build(force=True, db_path=db, out=stage / "structures.pkl")
    inputs = {k: struct["ingredients"][k] for k in sorted(struct["fps"])}
    if offline:
        shutil.copy2(root / RX_CACHE, stage / RX_CACHE)
    backend = rxnav.RxNavREST(stage / RX_CACHE, offline=offline, strict=True)
    try:
        backend._get("version.json")
        atc = stage / "ingredient_atc.pkl"
        records = ingredient_atc.resolve(inputs, backend=backend)
        atc.write_bytes(pickle.dumps(records))
        payload = export_atc_classes.build(atc, db, backend=backend)
        versions = _versions(root, db, atc, backend)
    finally:
        backend.cache.conn.close()

    with closing(sqlite3.connect(db)) as conn:
        conn.row_factory = sqlite3.Row
        orange = export_frontend.build_payload(conn)
        purple = export_biologics.build_payload(conn)
        issues = audit_ob(orange["groups"], conn)
    data = {"substitutability.json": orange, "biologics.json": purple, "atc_classes.json": payload}
    for name, item in data.items():
        if not item["groups"]:
            raise ValueError(f"Empty dataset {name}")
        item["meta"]["sources"] = {k: versions[k] for k in EXTRACTS[name][1]}
    snapshot = snapshot_id(data)
    for name, item in data.items():
        item["meta"]["snapshot"] = snapshot
        (stage / name).write_text(json.dumps(item, separators=(",", ":")), encoding="utf-8")
        print(name, snapshot, item["meta"]["coverage"])

    issues.extend(biologic_sanity.check(stage / "biologics.json", db)["findings"])
    issues.extend(str(row) for row in check(data_dir=stage) if row["stale"])
    if issues:
        raise ValueError(f"{len(issues)} release errors: {issues[:8]}")


def refresh(offline: Path | None = None):
    CACHE.mkdir(exist_ok=True)
    if offline and not (offline / RX_CACHE).is_file():
        raise ValueError("Incomplete source cache. Run python refresh_extracts.py to fetch the full release.")
    with tempfile.TemporaryDirectory(dir=CACHE) as temp:
        stage = Path(temp)
        root = offline or stage
        if not offline:
            _download(root)
        _prepare(root, stage, bool(offline))
        # No working file is replaced before every dataset passes validation.
        for folder in ("orangebook", "purplebook", "openfda", "nadac"):
            if root.resolve() != CACHE.resolve():
                shutil.copytree(root / folder, CACHE / folder, dirs_exist_ok=True)
        for filename in ("substitutability.sqlite", "structures.pkl", "ingredient_atc.pkl", RX_CACHE):
            (stage / filename).replace(CACHE / filename)
        for filename in EXTRACTS:
            (stage / filename).replace(DATA / filename)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", type=Path, nargs="?", const=CACHE,
                        help="replay a downloaded snapshot, retaining upstream dates")
    refresh(parser.parse_args().offline)
