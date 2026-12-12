"""Export licensed Purple Book presentations and their named reference.

A family is keyed by both FDA reference names. Each NADAC package can
contribute to at most one presentation. Missing or ambiguous links still
leave the licensing evidence available.

    python price_compare.py export-biologics
"""
from __future__ import annotations

import json
import re
import sqlite3
from collections import defaultdict

from .grade import biologic_relationship, catalogue_payload, reference_key
from .nadac import NADAC_DISCLAIMER, PACKAGE_JOIN, package_count, package_fields
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

CACHE = Path(__file__).resolve().parent / "cache"
DB_PATH = CACHE / "substitutability.sqlite"
OUT_PATH = (Path(__file__).resolve().parents[1]
            / "frontend" / "public" / "data" / "biologics.json")


_DEVICES = {
    "PRE-FILLED SYRINGE": r"\b(?:SYRINGE|SYR)\b",
    "AUTOINJECTOR": r"\b(?:AUTOINJECTOR|PEN)\b",
    "SINGLE-DOSE VIAL": r"\b(?:VIAL|VL)\b",
    "MULTI-DOSE VIAL": r"\b(?:VIAL|VL)\b",
}
_MASS_VOLUME = re.compile(r"(?<!\S)(\d*\.?\d+)\s*MG\s*/\s*(\d*\.?\d+)?\s*ML(?!\S)", re.I)


def _dose(text, *, description=False):
    """Structured strengths must match in full. Only the CMS description includes other words."""
    text = (text or "").strip()
    matches = list(_MASS_VOLUME.finditer(text))
    if len(matches) != 1 or (not description and matches[0].group() != text):
        return None
    amount, volume = Decimal(matches[0][1]), Decimal(matches[0][2] or 1)
    return (amount, volume) if amount > 0 and volume > 0 else None


def _matches(product, quote) -> bool:
    """Do not infer a strength, device or product from a BLA or unit alone."""
    name = product["proprietary_name"].upper()
    description = (quote["description"] or "").upper()
    device = _DEVICES.get((product["presentation"] or "").upper())
    if (not name or name != (quote["brand_name"] or "").upper()
            or not re.match(re.escape(name) + r"\b", description)
            or not device or not re.search(device, description)
            or not product["route"] or product["route"] != (quote["route"] or "").upper()
            or product["dosage_form"] != (quote["dosage_form"] or "").upper().split(",")[0]
            or quote["pricing_unit"] not in ("ML", "EA")):
        return False
    strength = _dose(product["strength"])
    active = json.loads(quote["active_ingredients"] or "[]")
    return (strength is not None and len(active) == 1
            and (active[0].get("name") or "").upper().strip() in
            {product["proper_name_key"], product["ref_proper_name_key"] or product["proper_name_key"]}
            and strength == _dose(active[0].get("strength")) == _dose(description, description=True))


def _acquisition_costs(conn, products):
    by_application = defaultdict(list)
    for row in products:
        by_application[row["appl_no"]].append(row)
    out = defaultdict(list)
    for quote in conn.execute(
        "SELECT np.appl_no, np.brand_name, np.route, np.dosage_form, np.active_ingredients, "
        "n.ndc11, n.effective_date, n.description, n.acquisition_cost, n.pricing_unit "
        "FROM ndc_product np JOIN nadac_acquisition_cost n ON n.ndc9 = np.ndc9 " + PACKAGE_JOIN +
        "WHERE np.appl_no LIKE 'BLA%' AND n.acquisition_cost > 0 AND n.effective_date IS NOT NULL "
        "ORDER BY n.acquisition_cost, n.ndc11"
    ):
        matches = [p for p in by_application[quote["appl_no"]] if _matches(p, quote)]
        if len(matches) == 1:
            p = matches[0]
            out[(p["appl_no"], p["product_no"])].append(quote)
    return {key: rows for key, rows in out.items() if len({q["pricing_unit"] for q in rows}) == 1}


def _grade_against_reference(row, reference) -> tuple[str, str]:
    """(grade, rule) for this product *against its reference product*.

    Delegates to `grade.biologic_relationship` rather than restating the rules.
    An earlier version restated them and dropped B5, so the export marked eight
    Humira follow-ons "interchangeable" with nothing recording that FDA has made
    no finding between them. The grade is a property of a *pair*; naming the
    other end of the pair is what keeps it from being read as a property of one
    product.
    """
    if row["license_type"] == "351(a)":
        return ("reference", "")
    if reference is None:
        # A follow-on whose reference is not itself marketed. Its own licence
        # still says which it is, but there is no pair to grade.
        return (("A" if row["is_interchangeable"] else "B"), "")
    decision = biologic_relationship(reference, row)
    return decision if decision else ("B", "")


def build_payload(conn) -> dict:
    products = conn.execute(
        "SELECT * FROM pb_product WHERE marketing_status='Rx' "
        "ORDER BY bla_no, product_no"
    ).fetchall()
    quotes = _acquisition_costs(conn, products)

    # A family is a reference product plus everything licensed against it.
    # Multiple originators can share the same proper name.
    families: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for row in products:
        key = reference_key(row)
        if not key:
            continue
        entries = quotes.get((row["appl_no"], row["product_no"]))
        families[key].append({
            "row": row, "b": row["bla_no"], "a": row["appl_no"], "no": row["product_no"],
            "t": row["proprietary_name"], "m": row["applicant"], "lt": row["license_type"],
            "r": row["route"], "df": row["dosage_form"], "s": row["strength"],
            "device": row["presentation"],
            **package_fields(entries),
            "ref": row["ref_proprietary_name"] or None,
        })

    groups = []
    for (key, _), members in sorted(families.items()):
        # A family with no follow-on is just an originator; there is nothing to
        # substitute and nothing to say about it.
        if not any(m["lt"].startswith("351(k)") for m in members):
            continue

        # Grade every member against the reference product, because that is the
        # only pair FDA rules on. `refName` carries the other end of that pair
        # into the payload so the frontend can name it rather than presenting a
        # relationship as if it were an attribute.
        reference = next((m["row"] for m in members if m["lt"] == "351(a)"), None)
        for member in members:
            grade, rule = _grade_against_reference(member["row"], reference)
            member["g"] = grade if rule or grade == "reference" else "unverified"
            member["rule"] = rule
            del member["row"]

        # Show a difference only for two identified, like-for-like presentations.
        comparable = defaultdict(list)
        for member in members:
            if member["p"] and member["u"] and (member["rule"] or member["g"] == "reference"):
                comparable[(member["u"], member["df"], member["r"],
                            member["device"], _dose(member["s"]))].append(member)
        savings = []
        for priced in comparable.values():
            origins = [m for m in priced if m["g"] == "reference"]
            followers = [m for m in priced if m["rule"] in ("A3", "B4")]
            if len(origins) != 1 or not followers:
                continue
            baseline = origins[0]
            cheapest = min(followers, key=lambda m: m["p"])
            if baseline["p"] <= cheapest["p"]:
                continue
            savings.append({
                "u": baseline["u"], "s": baseline["s"], "device": baseline["device"],
                "from": baseline["t"], "fp": baseline["p"], "fn": baseline["ndc"],
                "to": cheapest["t"], "tp": cheapest["p"], "tn": cheapest["ndc"],
                "g": cheapest["g"], "rule": cheapest["rule"],
                "sv": round((baseline["p"] - cheapest["p"]) / baseline["p"] * 100, 1),
            })

        members.sort(key=lambda m: (m["lt"] != "351(a)", m["p"] is None, m["p"] or 0.0))
        followons = [m for m in members if m["lt"].startswith("351(k)")]
        groups.append({
            "i": key,
            "n": len(members),
            # The reference every grade in this family is measured against.
            "ref": reference["proprietary_name"] if reference is not None else None,
            # More than one follow-on means rule B5 applies between them: FDA
            # has made no interchangeability finding, however interchangeable
            # each is with the reference.
            "b5": len({m["b"] for m in followons}) > 1,
            "sav": sorted(savings, key=lambda s: -s["sv"]),
            "mem": members,
        })

    # Index the molecule and every brand in it, the same front door the Orange
    # Book export opens: someone starts from "Humira", not from "ADALIMUMAB".
    name_index: dict[str, list[int]] = {}
    for idx, group in enumerate(groups):
        keys = {group["i"]}
        keys.update(m["t"].upper() for m in group["mem"] if m["t"])
        keys.update(m["ref"].upper() for m in group["mem"] if m["ref"])
        # Sorted: iterating the set directly gave a different key order on
        # every interpreter run, so the committed export changed without its
        # contents changing and no byte comparison against it could hold.
        for key in sorted(keys):
            if key:
                name_index.setdefault(key, []).append(idx)

    return {
        "meta": {
            "purple_book": "purplebook.csv",
            "cost_disclaimer": NADAC_DISCLAIMER,
            "rules": catalogue_payload(["A3", "B4", "B5", "B6", "U3"]),
            "generated": datetime.now(timezone.utc).date().isoformat(),
            # Every figure here is NADAC. Stated for a caller, not a reader.
            "cost_basis": "acquisition_cost",
            "coverage": {
                # A Biologic Family is not an Equivalence Group or an ATC
                # Class; the three counts describe different memberships and
                # may not be added together (`CONTEXT.md`).
                "families": len(groups),
                "packages": package_count(groups),
                "members": sum(g["n"] for g in groups),
                "with_acquisition_cost_saving":
                    sum(1 for g in groups if g["sav"]),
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
    out.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    return out


def main() -> Path:
    import gzip
    out = export()
    payload = json.loads(out.read_text())
    cov = payload["meta"]["coverage"]
    gz = len(gzip.compress(out.read_bytes(), 6))
    print(f"Wrote {out}")
    print(f"  families {cov['families']} · members {cov['members']} · "
          f"with a verified reduction {cov['with_acquisition_cost_saving']}")
    print(f"  {out.stat().st_size / 1024:.0f} KB raw, {gz / 1024:.0f} KB gzipped")
    for group in payload["groups"]:
        for saving in group["sav"]:
            print(f"    {group['i'][:22]:24} {saving['from'][:14]:16} ${saving['fp']:>10.2f}"
                  f" -> {saving['to'][:14]:14} ${saving['tp']:>9.2f}/{saving['u']:2}"
                  f" {saving['sv']:>6.1f}%  grade {saving['g']}")
    return out


if __name__ == "__main__":
    main()
