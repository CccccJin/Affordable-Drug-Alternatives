"""Build the site's Orange Book product groups and NADAC acquisition costs.

The static site uses one group per ingredient, form, route, strength and
shared TE code. Product and package identity are checked before any amounts
are compared. The default CLI validates and publishes all three linked files.

    python price_compare.py export
"""
from __future__ import annotations

import json
import re
import sqlite3
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

from .nadac import BRAND_CLASSES, NADAC_DISCLAIMER, package_count, package_fields
from .grade import catalogue_payload, orange_strength, te_subgroups
from .structures import base_moiety

CACHE = Path(__file__).resolve().parent / "cache"
DB_PATH = CACHE / "substitutability.sqlite"
OUT_PATH = (Path(__file__).resolve().parents[1]
            / "frontend" / "public" / "data" / "substitutability.json")


def build_payload(conn) -> dict:
    from .product_costs import product_quotes

    quotes = product_quotes(conn)
    stats = {(r["section"], r["metric"]): r for r in conn.execute("SELECT * FROM build_stat")}

    def note(section, metric):
        row = stats.get((section, metric))
        return row["note"] if row else ""

    # A product with multiple TE codes can appear in more than one subgroup.
    # Never take a transitive closure through a product with two codes.
    by_code = defaultdict(list)
    for row in conn.execute(
        "SELECT * FROM ob_product WHERE mkt_type='RX' AND "
        "(te_code LIKE 'AB%' OR (te_code='AA' AND route='ORAL')) "
        "ORDER BY appl_no, product_no"
    ):
        for code in sorted(te_subgroups(row["te_code"])):
            if not re.fullmatch(r"AB[0-9]*", code) and not (code == "AA" and row["route"] == "ORAL"):
                continue
            key = (row["ingredient"], row["dosage_form"], row["route"], orange_strength(row["strength"]), code)
            if all(key):
                by_code[key].append(row)

    groups = []
    for (ingredient, form, route, strength, code), rows in sorted(by_code.items()):
        if len({r["appl_no"] for r in rows}) < 2:
            continue
        members = []
        for r in rows:
            entries = quotes.get((r["appl_no"], r["product_no"]))
            priced = entries[0] if entries else None
            members.append({
                "a": r["appl_no"], "no": r["product_no"], "t": r["trade_name"], "m": r["applicant"],
                "te": r["te_code"],
                **({"source_strength": r["strength"]} if strength != r["strength"] else {}),
                # Regulatory status is a poor proxy for "is this the brand":
                # LEVO-T holds its own NDA but is priced as a generic, so keying
                # on appl_type would pick it as the Synthroid baseline and
                # report a 0% saving. NADAC publishes its own flag for this.
                "b": 1 if (priced and priced["classification"] in BRAND_CLASSES) else 0,
                **package_fields(entries),
            })
        members.sort(key=lambda m: (m["p"] is None, m["p"] or 0.0))

        # Compare only within a pricing unit. Prefer the unit with the most
        # verified records and carry its name with the summary.
        by_unit: dict[str, list[dict]] = {}
        for member in members:
            if member["p"] is not None and member["u"]:
                by_unit.setdefault(member["u"], []).append(member)

        saving = saving_unit = None
        for unit, priced in sorted(by_unit.items(),
                                   key=lambda kv: (-len(kv[1]), kv[0])):
            # The first generic has the lowest acquisition cost for this unit.
            brands = [m for m in priced if m["b"]]
            generics = [m for m in priced if not m["b"]]
            # Multiple possible brand baselines require an explicit user choice.
            if len(brands) == 1 and generics and brands[0]["p"]:
                baseline = brands[0]["p"]
                saving = round((baseline - generics[0]["p"]) / baseline * 100, 1)
                saving_unit = unit
                break

        groups.append({
            "i": ingredient, "df": form, "r": route,
            "code": code, "rule": "A2" if code == "AA" else "A1",
            "s": strength, "n": len(members), "sv": saving,
            # The pricing unit the saving was computed in. A percentage with no
            # unit behind it cannot be checked.
            "su": saving_unit, "mem": members,
        })

    # Index on the Orange Book ingredient, on the salt-stripped moiety, and on
    # every member's trade name.
    #
    # The trade names are what make the index usable as a front door. A patient
    # or prescriber starts from the brand they were given -- "Lipitor", not
    # "ATORVASTATIN CALCIUM" -- and without them the cheapest-equivalent lookup
    # can only be reached by someone who already knows the generic name, which
    # is the answer they came for.
    name_index: dict[str, list[int]] = {}
    for idx, group in enumerate(groups):
        keys = {group["i"]}
        if ";" not in group["i"]:
            keys.add(base_moiety(group["i"]))
        keys.update(member["t"] for member in group["mem"])
        for key in sorted({" ".join(k.upper().split()) for k in keys if k}):
            name_index.setdefault(key, []).append(idx)

    return {
        "meta": {
            "orange_book": note("orange_book", "products_loaded") or "products.txt",
            "nadac_week": note("nadac", "as_of") or note("nadac", "price_as_of"),
            "openfda_ndc": note("openfda_ndc", "export_date"),
            "generated": datetime.now(timezone.utc).date().isoformat(),
            # A sentence for a reader; `cost_basis` below is the enum for a
            # caller. Neither stands in for the other.
            "cost_disclaimer": NADAC_DISCLAIMER,
            "rules": catalogue_payload(["A1", "A2", "B3"]),
            # What kind of money this payload holds, for a caller rather than a
            # reader. Every figure here is NADAC, so it is one value today; it
            # is stated anyway, because a number whose basis is implied is how
            # an acquisition cost gets read as a copay.
            "cost_basis": "acquisition_cost",
            "coverage": {
                "groups": len(groups),
                "packages": package_count(groups),
                "with_acquisition_cost_saving":
                    sum(1 for g in groups if g["sv"] is not None),
                "members": sum(g["n"] for g in groups),
            },
        },
        "groups": groups,
        "name_index": name_index,
    }


def export(out_path: Path | None = None, db_path: Path | None = None) -> Path:
    out = Path(out_path or OUT_PATH)
    if out.resolve() == OUT_PATH.resolve():
        if db_path:
            raise ValueError("An isolated export needs an explicit output outside public/data.")
        from refresh_extracts import refresh
        refresh(offline=CACHE)
        return OUT_PATH
    conn = sqlite3.connect(f"file:{db_path or DB_PATH}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    payload = build_payload(conn)
    conn.close()

    out.parent.mkdir(parents=True, exist_ok=True)
    # Short keys and no whitespace: together they are about a third of the
    # payload, and the frontend expands them at its parse boundary.
    out.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    return out


def main() -> Path:
    import gzip
    out = export()
    raw = out.stat().st_size
    gz = len(gzip.compress(out.read_bytes(), 6))
    payload = json.loads(out.read_text())
    cov = payload["meta"]["coverage"]
    print(f"Wrote {out}")
    print(f"  groups {cov['groups']:,} · members {cov['members']:,} · "
          f"with comparable acquisition costs {cov['with_acquisition_cost_saving']:,}")
    print(f"  {raw / 1024 / 1024:.2f} MB raw, {gz / 1024:.0f} KB gzipped")
    return out


if __name__ == "__main__":
    main()
