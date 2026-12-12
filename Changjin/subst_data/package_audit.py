"""Check every exported package against the weekly survey and listing window."""
from __future__ import annotations

import math
import re
from datetime import date

from .nadac import BRAND_CLASSES


def _valid(quote, unit):
    ndc, amount = quote.get("ndc"), quote.get("p")
    try:
        effective = date.fromisoformat(quote.get("date"))
    except (TypeError, ValueError):
        return False
    return (effective.isoformat() == quote["date"]
            and isinstance(ndc, str) and re.fullmatch("[0-9]{11}", ndc)
            and unit in {"EA", "ML", "GM"} and unit == quote.get("u")
            and type(amount) in (int, float) and math.isfinite(amount) and amount > 0)


def audit_packages(groups, conn=None, expected_count=None):
    """A package may repeat across subgroups, but its identity and quote cannot change."""
    survey = {}
    if conn is not None:
        survey = {r["ndc11"]: r for r in conn.execute(
            "SELECT n.*,p.appl_no FROM nadac_acquisition_cost n "
            "JOIN ndc_product p ON p.ndc9=n.ndc9 "
            "JOIN ndc_package k ON k.ndc11=n.ndc11 AND k.ndc9=p.ndc9 "
            "JOIN build_stat s ON s.section='nadac' AND s.metric='as_of' "
            "WHERE s.note BETWEEN k.starts AND k.ends AND n.effective_date <= s.note")}
    issues = []
    owners = {}
    for group in groups:
        for member in group["mem"]:
            product = member["a"], member["no"]
            extra = member.get("other_packages", [])
            if member["p"] is None:
                if extra or any(member.get(k) is not None for k in ("ndc", "date", "u")):
                    issues.append(f"{product} package without a surveyed amount")
                continue
            seen = set()
            previous = None
            for quote in [member, *extra]:
                if not _valid(quote, member["u"]):
                    issues.append(f"{product} incomplete or incompatible package evidence")
                    continue
                ndc = quote["ndc"]
                identity = product, quote["p"], quote["u"], quote["date"]
                if ndc in seen or owners.setdefault(ndc, identity) != identity:
                    issues.append(f"{product} duplicate or conflicting NDC {ndc}")
                seen.add(ndc)
                order = quote["p"], ndc
                if previous and order < previous:
                    issues.append(f"{product} packages out of order at {ndc}")
                previous = order
                if conn is None:
                    continue
                row = survey.get(ndc)
                if not row or (row["appl_no"], row["pricing_unit"], row["effective_date"],
                               round(row["acquisition_cost"], 5)) != (
                        member["a"], quote["u"], quote["date"], quote["p"]):
                    issues.append(f"{product} NDC {ndc} conflicts with NADAC or the active directory")
                elif "te" in member and row["classification"] not in (BRAND_CLASSES if member["b"] else ("G",)):
                    issues.append(f"{product} NDC {ndc} conflicts with the NADAC classification")
    if expected_count is not None and len(owners) != expected_count:
        issues.append(f"Reported {expected_count} packages but found {len(owners)}")
    return issues
