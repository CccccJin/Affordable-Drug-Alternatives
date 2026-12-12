"""Sanity check for the Purple Book biologic layer.

The Orange Book path has a stratified evaluation with held-out splits and a
manifest hash. The biologic path had nothing — it shipped figures like Stelara
against Yesintek at 90.4% with no check of any kind, which is a lower standard
than the rest of this project holds itself to.

A full stratified evaluation is not the right answer here and this does not
pretend to be one. Interchangeability is not a hidden concept to be predicted:
FDA states it in the Purple Book, the module reads it, and there is no held-out
label to score against. What *can* go wrong is the plumbing — a follow-on
attached to the wrong reference, a price compared across pricing units, a grade
that disagrees with `grade.py` — and this checks those, printing every figure so
a reader who knows the market can judge plausibility directly.

    python price_compare.py biologic-sanity
"""
from __future__ import annotations

import json
import sqlite3
from datetime import date
from pathlib import Path

from .nadac import NADAC_DISCLAIMER

CACHE = Path(__file__).resolve().parent / "cache"
DB_PATH = CACHE / "substitutability.sqlite"
EXPORT = (Path(__file__).resolve().parents[1]
          / "frontend" / "public" / "data" / "biologics.json")
OUT_PATH = Path(__file__).resolve().parents[1] / "BIOLOGIC_SANITY_CHECK.md"

def check(export_path: Path | None = None, db_path: Path | None = None) -> dict:
    """Compare individual products to FDA fields without calling the adjudicator."""
    payload = json.loads(Path(export_path or EXPORT).read_text(encoding="utf-8"))
    conn = sqlite3.connect(f"file:{db_path or DB_PATH}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    try:
        source = {(r["bla_no"], r["product_no"]): r for r in conn.execute(
            "SELECT * FROM pb_product WHERE marketing_status='Rx'")}
        packages = {r["ndc11"]: r for r in conn.execute(
            "SELECT n.*, p.appl_no FROM nadac_acquisition_cost n "
            "JOIN ndc_product p ON p.ndc9=n.ndc9 "
            "JOIN ndc_package k ON k.ndc11=n.ndc11 AND k.ndc9=p.ndc9 "
            "WHERE p.appl_no LIKE 'BLA%' AND "
            "(SELECT note FROM build_stat WHERE section='nadac' AND metric='as_of') "
            "BETWEEN k.starts AND k.ends")}
    finally:
        conn.close()

    findings, switches = [], []
    for group in payload["groups"]:
        members = group["mem"]
        reference = group["ref"]
        originators = [m for m in members if m["lt"] == "351(a)"]
        if {m["t"] for m in originators} != ({reference} if reference else set()):
            findings.append(f"{group['i']}: reference heading {reference} disagrees with originators")
        for member in members:
            key = (member["b"], member.get("no"))
            row = source.get(key)
            if row is None:
                findings.append(f"{member['t']}: missing FDA product {key} for {reference}")
                continue
            if (row["proprietary_name"], row["license_type"], row["strength"], row["route"],
                row["dosage_form"], row["presentation"]) != (
                    member["t"], member["lt"], member["s"], member["r"], member["df"], member["device"]):
                findings.append(f"{member['t']}: FDA product fields disagree for {key}")
            if row["license_type"] == "351(a)":
                expected = ("reference", "")
                if row["proper_name_key"] != group["i"]:
                    findings.append(f"{member['t']}: originator proper name disagrees")
            else:
                named = row["ref_proprietary_name"]
                if (named != member["ref"] or row["ref_proper_name_key"] != group["i"]
                        or (reference and named.upper() != reference.upper())):
                    findings.append(f"{member['t']}: FDA names {named}, heading is {reference}")
                if not reference:
                    expected = ("unverified", "")
                elif "interchangeable" in row["license_type"].lower():
                    expected = ("A", "A3")
                else:
                    expected = ("B", "B4")
            if (member["g"], member["rule"]) != expected:
                findings.append(f"{member['t']}: expected {expected} for {key}")
            if member["p"] is not None:
                q = packages.get(member.get("ndc"))
                if not q or (q["appl_no"], q["pricing_unit"], round(q["acquisition_cost"], 5),
                             q["effective_date"]) != (member["a"], member["u"], member["p"], member["date"]):
                    findings.append(f"{member['t']}: mismatched NDC or NADAC amount")

        licences = {m["b"] for m in members if m["lt"].startswith("351(k)")}
        if group["b5"] != (len(licences) > 1):
            findings.append(f"{group['i']}: {len(licences)} follow-ons but b5={group['b5']}")
        priced = {m["ndc"]: m for m in members if m.get("ndc")}
        for saving in group["sav"]:
            a, b = priced.get(saving.get("fn")), priced.get(saving.get("tn"))
            if (not a or not b or a["t"] != reference or a["t"] != saving["from"]
                    or b["t"] != saving["to"] or b["rule"] not in {"A3", "B4"}
                    or b["rule"] != saving["rule"] or a["u"] != saving["u"]
                    or any(a[k] != b[k] for k in ("u", "df", "r", "s", "device"))
                    or a["p"] != saving["fp"] or b["p"] != saving["tp"]
                    or a["p"] <= b["p"]
                    or saving["sv"] != round((a["p"] - b["p"]) / a["p"] * 100, 1)):
                findings.append(f"{group['i']}: invalid package comparison {saving['from']} / {saving['to']}")
            switches.append((group["i"], saving, group["b5"]))

    return {"payload": payload, "findings": findings, "switches": switches}


def main(output: Path | None = None) -> Path:
    result = check()
    out = Path(output or OUT_PATH)
    switches = sorted(result["switches"], key=lambda s: -s[1]["sv"])
    findings = result["findings"]
    coverage = result["payload"]["meta"]["coverage"]

    lines = [
        "# Biologic Sanity Check — Purple Book",
        "",
        f"Generated {date.today().isoformat()} by "
        "`python price_compare.py biologic-sanity`.",
        "",
        "Each BLA and product number is checked against the original FDA licence, "
        "named reference, and presentation. Each quoted package must also match "
        "NADAC, its unit, effective date, and both sides of the calculation.",
        "",
        f"> **{NADAC_DISCLAIMER}**",
        "",
        "## Automated checks",
        "",
        f"- families exported: **{coverage['families']}**",
        f"- products: **{coverage['members']}**",
        f"- families with a computable switch: **{coverage['with_acquisition_cost_saving']}**",
        f"- disagreements with source records: **{len(findings)}**",
        "",
    ]
    if findings:
        lines += ["```"] + findings[:40] + ["```", ""]
    else:
        lines += ["No disagreements found in the fields checked.", ""]

    lines += [
        "## Matched presentations", "",
        "Each rule applies only to the named reference and follow-on.",
        "",
        "| Molecule | Reference | NADAC $/unit | Follow-on | NADAC $/unit | Unit | "
        "Strength | Device | Reduction | Rule | B5 applies |",
        "|---|---|---:|---|---:|---|---|---|---:|:-:|:-:|",
    ]
    for molecule, saving, b5 in switches:
        lines.append(
            f"| {molecule} | {saving['from']} | {saving['fp']:,.2f} | "
            f"{saving['to']} | {saving['tp']:,.2f} | {saving['u']} | "
            f"{saving['s']} | {saving['device']} | {saving['sv']:.1f}% | {saving['rule']} | {'yes' if b5 else 'no'} |")

    lines += [
        "",
        "## What 'B5 applies' means",
        "",
        "B5 applies to distinct follow-on licences of one reference. FDA has made "
        "no interchangeability finding between the follow-ons.", "",
        "## Limits", "",
        "This checks source consistency. It does not measure clinical outcomes. "
        "NADAC covers a subset of packages. Missing amounts and ambiguous package "
        "links are omitted from differences.", "",
    ]

    out.write_text("\n".join(lines), encoding="utf-8")
    print(f"Wrote {out}")
    print(f"  {coverage['families']} families · {len(switches)} priced switches · "
          f"{len(findings)} disagreements")
    for molecule, saving, b5 in switches:
        print(f"    {molecule[:20]:22} {saving['from'][:14]:16} {saving['fp']:>10,.2f}"
              f" -> {saving['to'][:14]:14} {saving['tp']:>9,.2f}/{saving['u']:2}"
              f" {saving['sv']:>6.1f}%  {saving['rule']}  B5={'y' if b5 else 'n'}")
    if findings:
        raise ValueError(f"{len(findings)} biologic evidence mismatch(es). See {out}")
    return out


if __name__ == "__main__":
    main()
