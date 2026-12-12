"""Read the local December release and frozen September test labels.

Run from the repository root with python docs/research/replay-regulatory-checks.py.
Requires the original, trusted local caches described in the implementation report.
Print diagnostics only. No downloads, label regeneration or report replacement.
"""
from __future__ import annotations

import csv
import hashlib
import json
import re
import sqlite3
import sys
from collections import Counter, defaultdict
from contextlib import closing
from datetime import datetime
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "Changjin"
sys.path.insert(0, str(ROOT))

from evaluate import Evaluator  # noqa: E402
from subst_data.grade import Adjudicator  # noqa: E402
from subst_data.ndcutil import normalize_appl_no, normalize_ndc11  # noqa: E402
from subst_data.product_costs import product_quotes  # noqa: E402
from subst_data.rxnav import RxNavREST  # noqa: E402

CACHE = ROOT / "subst_data/cache"
DATA = ROOT / "frontend/public/data"
MANIFEST = "d2c89def18eb008d4b658e32cf1f27a4dd37f4c236ee313c9c853e05e6b6bc6d"


def atc_ranges(wanted, survey):
    """Recount by FDA ID and NDC separately. Verify the range in just one unit."""
    data = json.loads((DATA / "atc_classes.json").read_bytes(), parse_float=Decimal)
    if data["meta"]["sources"]["nadac"]["date"].replace("-", "") != survey:
        raise ValueError("ATC uses a different survey")
    by_ingredient = defaultdict(lambda: defaultdict(set))
    with closing(sqlite3.connect(f"file:{CACHE}/substitutability.sqlite?mode=ro", uri=True)) as db:
        db.row_factory = sqlite3.Row
        ingredients = {(r[0], r[1]): r[2] for r in db.execute(
            "SELECT appl_no,product_no,ingredient FROM ob_product")}
        for product, quotes in product_quotes(db).items():
            for q in quotes:
                by_ingredient[ingredients[product]][q["pricing_unit"]].add((
                    q["ndc11"], product, q["effective_date"], Decimal(str(q["acquisition_cost"]))))
    priced = set()
    for group in data["groups"]:
        for member in group["mem"]:
            name = member["i"]
            options = by_ingredient[name]
            if not options:
                if member.keys() != {"i"}:
                    raise ValueError(f"Unexpected ATC evidence for {name}")
                continue
            unit = min(options, key=lambda u: (-len(options[u]), u))
            quotes = options[unit]
            amounts = [q[3] for q in quotes]
            counts = len(quotes), len({q[1] for q in quotes})
            if (member["u"], member["lo"], member["hi"], member["n"], member["product_count"]) != (
                    unit, min(amounts), max(amounts), *counts):
                raise ValueError(f"Incorrect ATC range or count for {name}")
            priced.add(name)
            for ndc, product, effective, amount in quotes:
                identity = (*product, effective, unit, amount)
                if wanted.setdefault(ndc, identity) != identity:
                    raise ValueError(f"Conflicting ATC evidence for {ndc}")
    print("Distinct ingredients with checked ATC ranges", len(priced))


def packages():
    """Check package identity and dates against raw rows, independently of the SQLite join."""
    wanted = {}
    survey = None
    for name in ("substitutability", "biologics"):
        data = json.loads((DATA / f"{name}.json").read_bytes(), parse_float=Decimal)
        date = data["meta"]["sources"]["nadac"]["date"].replace("-", "")
        if survey and survey != date:
            raise ValueError("Mismatched surveys")
        survey = date
        for group in data["groups"]:
            for member in group["mem"]:
                if member["p"] is None:
                    continue
                for quote in [member, *member.get("other_packages", [])]:
                    key = quote["ndc"]
                    identity = member["a"], member["no"], quote["date"], quote["u"], quote["p"]
                    if not key or wanted.setdefault(key, identity) != identity:
                        raise ValueError(f"Missing or shared package number {key}")

    print("Unique packages selectable by FDA ID", len(wanted))
    atc_ranges(wanted, survey)

    def active(item):
        return ((item.get("marketing_start_date") or "00010101") <= survey
                <= (item.get("marketing_end_date") or "99991231"))

    seen = Counter()
    raw = CACHE / "openfda/drug-ndc-0001-of-0001.json"
    for product in json.loads(raw.read_bytes())["results"]:
        for package in product.get("packaging") or []:
            key = normalize_ndc11(package.get("package_ndc"))
            if key not in wanted:
                continue
            if (not active(product) or not active(package) or package.get("sample") is not False
                    or normalize_appl_no(product.get("application_number")) != wanted[key][0]):
                raise ValueError(f"Package evidence differs for {key}")
            seen[key] += 1
    for key in wanted:
        if seen[key] != 1:
            raise ValueError(f"{key} has {seen[key]} directory records")
    # The release builder uses SQLite floats. Check the original survey independently
    # with decimal arithmetic and demand one unambiguous amount for each active package.
    week = datetime.strptime(survey, "%Y%m%d").strftime("%m/%d/%Y")
    amounts = {}
    with (CACHE / "nadac/nadac_current.csv").open(encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            key = row["NDC"].strip()
            if row["As of Date"] != week or key not in wanted:
                continue
            effective = datetime.strptime(row["Effective Date"], "%m/%d/%Y").date().isoformat()
            amount = Decimal(row["NADAC Per Unit"])
            amounts.setdefault(key, set()).add((effective, row["Pricing Unit"], amount))
    for key, identity in wanted.items():
        if amounts.get(key) != {identity[2:]}:
            raise ValueError(f"Survey evidence differs for {key}")
    print("Unique directory and survey packages checked", len(wanted), survey)


def masses(fields):
    """Independent numeric audit for simple legacy combination labels. No salt inference."""
    factors = {"MG": Decimal(1), "GM": Decimal(1000), "MCG": Decimal("0.001")}
    result = []
    for field in fields:
        match = re.search(r"(\d*\.?\d+)\s*(MG|GM|MCG)\b", field, re.I)
        if not match or "/" in field:
            raise ValueError(f"Review complex strength manually: {field}")
        result.append(Decimal(match[1]) * factors[match[2].upper()])
    return sorted(result)


def replay():
    labels = json.loads((CACHE / "evalset.json").read_bytes())
    digest = hashlib.sha256(json.dumps(labels["pairs"], sort_keys=True).encode()).hexdigest()
    if digest != MANIFEST:
        raise ValueError("The evaluation manifest differs from the frozen September test set")
    ev = Evaluator(split="test")
    ev.adj = Adjudicator(backend=RxNavREST(offline=True, strict=True))
    results = ev.layer2(progress=False)
    print("Positive labels", results["positives"])
    for name, record in results["by_stratum"].items():
        print(name, {key: record[key] for key in ("n_negatives", "unresolved", "fp", "tn")})
    counts = Counter()
    positives = (p for p in ev.pairs if p["stratum"] == "positive")
    for p, v in zip(positives, results["_verdicts"]["positive"], strict=True):
        if (v["a"], v["b"]) != (p["rxcui_a"], p["rxcui_b"]):
            raise ValueError("Unexpected verdict order")
        if ";" in p["strength_a"]:
            expected = masses(p["strength_a"].split(";"))
            left, right = [masses(ev.adj.resolve(v[side]).concept.strengths) for side in ("a", "b")]
            reason = ("different pair doses" if left != right else
                      "shared dose differs from label" if left != expected else "same numeric doses")
            counts[(v["rule"], reason)] += 1
        if v["grade"] != "A":
            print(v["rule"], v["a"], v["b"], p["note"], p["strength_a"])
    print("Combination labels", dict(counts))
    result = ev.end_to_end(progress=False)
    print("Retrieval and adjudication", {k: v for k, v in result.items() if not isinstance(v, list)})


if __name__ == "__main__":
    for filename in ("evalset.json", "rxnav_cache.sqlite", "structures.pkl", "substitutability.sqlite",
                     "openfda/drug-ndc-0001-of-0001.json", "nadac/nadac_current.csv"):
        if not (CACHE / filename).is_file():
            sys.exit(f"Missing original local cache: {filename}")
    replay()
    packages()
