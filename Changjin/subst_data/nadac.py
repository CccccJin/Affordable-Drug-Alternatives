"""CMS NADAC (National Average Drug Acquisition Cost) loader and unit normaliser.

NADAC is what **pharmacies pay to acquire** a drug -- a survey of invoice costs.
It is *not* what a patient pays at the counter, and it is not a reimbursement
rate. Every figure this module produces carries that caveat; see
:data:`NADAC_DISCLAIMER`.

Two things make a naive price comparison wrong, and both are handled here:

1. **NADAC is a per-unit price** (per tablet, per mL, per gram), and the unit
   differs by product. Comparing "price" across products without fixing the
   unit compares a tablet to a millilitre.
2. **The yearly file is a weekly archive**. Use only rows in its most recent
   survey, including corrections and excluding packages no longer listed.
"""
from __future__ import annotations

import csv
import json
import math
import re
import sqlite3
import urllib.request
from contextlib import closing
from datetime import datetime
from fractions import Fraction
from functools import lru_cache
from pathlib import Path

from .units import MG_PER_UNIT

CACHE = Path(__file__).resolve().parent / "cache"
NADAC_DIR = CACHE / "nadac"
DATASET_INDEX = "https://data.medicaid.gov/api/1/metastore/schemas/dataset/items"

# One copy is shared by the CLI, export metadata and the offline React fallback.
NADAC_DISCLAIMER = json.loads(
    (Path(__file__).resolve().parents[1] / "frontend/src/data/nadac.json").read_text(
        encoding="utf-8"))["disclaimer"]

SCHEMA = """
-- The table was once `nadac_price`. Index names are database-global in
-- SQLite, so its indexes outlive a rename and collide with the ones below;
-- dropping the table takes them with it. Deleting the database is not the
-- upgrade path -- `price_compare.py build` writes into whichever
-- `substitutability.sqlite` is already on disk -- and a table left behind
-- would go on serving its old prices under its old column name.
DROP TABLE IF EXISTS nadac_price;
DROP TABLE IF EXISTS nadac_acquisition_cost;
CREATE TABLE nadac_acquisition_cost (
    ndc11 TEXT PRIMARY KEY,
    ndc9 TEXT,
    description TEXT,
    acquisition_cost REAL,
    pricing_unit TEXT,
    effective_date TEXT,
    classification TEXT,
    is_otc INTEGER,
    explanation_code TEXT,
    corresponding_generic_acquisition_cost REAL
);
CREATE INDEX nadac_ndc9 ON nadac_acquisition_cost(ndc9);
CREATE INDEX nadac_class ON nadac_acquisition_cost(classification);
"""

#: NADAC's brand/generic flag. B = brand, G = generic, B-ANDA = brand marketed
#: under an ANDA, B-BIO = biologic.
BRAND_CLASSES = ("B", "B-ANDA", "B-BIO")

# Alias n is the NADAC record. A product prefix alone cannot verify a pack.
# Use the weekly survey date, not the date an amount was first effective.
PACKAGE_JOIN = """
    JOIN ndc_package pack ON pack.ndc11=n.ndc11 AND pack.ndc9=n.ndc9
    AND (SELECT note FROM build_stat WHERE section='nadac' AND metric='as_of')
        BETWEEN pack.starts AND pack.ends
"""

_STRENGTH_RE = re.compile(
    r"^\s*(?P<amount>\.?\d+(?:\.\d+)?)\s*(?P<unit>[a-zA-Z%]+)\s*"
    r"(?:/\s*(?P<den_amount>\d+(?:\.\d+)?)?\s*(?P<den_unit>[a-zA-Z%]+)?)?\s*$"
)

#: Denominator units that correspond to each NADAC pricing unit.
_DENOM_FOR_PRICING_UNIT = {
    "EA": {"1", "", "EACH"},
    "ML": {"ML", "L"},
    "GM": {"G", "GM", "MG"},
}


def latest_nadac_url() -> str:
    """Resolve the newest weekly NADAC file from the data.medicaid.gov index."""
    req = urllib.request.Request(
        DATASET_INDEX, headers={"User-Agent": "substitutability/1.0 (research)"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        items = json.loads(resp.read().decode("utf-8"))
    best, best_mod = None, ""
    for item in items:
        title = item.get("title", "")
        if not title.startswith("NADAC (National Average Drug Acquisition Cost)"):
            continue
        if item.get("modified", "") <= best_mod:
            continue
        for dist in item.get("distribution") or []:
            url = (dist.get("data") or {}).get("downloadURL") or dist.get("downloadURL")
            if url and url.endswith(".csv"):
                best, best_mod = url, item.get("modified", "")
                break
    if not best:
        raise RuntimeError("no NADAC CSV found in the data.medicaid.gov index")
    return best


def fetch(force: bool = False, directory: Path = NADAC_DIR) -> Path:
    """Download the newest weekly NADAC file."""
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / "nadac_current.csv"
    legacy = directory / "nadac_2026.csv"
    if not force and target.exists():
        print(f"  NADAC: cached ({target.name})")
        return target
    if not force and legacy.exists():
        legacy.rename(target)
        print(f"  NADAC: cached ({target.name})")
        return target
    url = latest_nadac_url()
    print(f"  NADAC: downloading {url.rsplit('/', 1)[-1]} (~90 MB) ...")
    req = urllib.request.Request(
        url, headers={"User-Agent": "substitutability/1.0 (research)"})
    with urllib.request.urlopen(req, timeout=900) as resp, target.open("wb") as fh:
        while chunk := resp.read(1 << 20):
            fh.write(chunk)
    print(f"  NADAC: saved to {target}")
    return target


def mg_per_pricing_unit(strength: str | None, pricing_unit: str) -> float | None:
    """Convert an openFDA strength string into mg of active ingredient per NADAC unit.

    NADAC prices a tablet (``EA``), a millilitre (``ML``) or a gram (``GM``).
    openFDA writes strength as ``amount unit / denominator``:

    >>> mg_per_pricing_unit("40 mg/1", "EA")        # 40 mg per tablet
    40.0
    >>> mg_per_pricing_unit("100 mg/5mL", "ML")     # 20 mg per mL
    20.0
    >>> mg_per_pricing_unit(".1 g/100g", "GM")      # 1 mg per gram
    1.0
    >>> mg_per_pricing_unit("90 ug/1", "EA")        # micrograms fold to mg
    0.09

    Returns ``None`` when the strength cannot be expressed in the priced unit --
    a transdermal patch dosed ``4.6 mg/24h`` has no mg-per-gram meaning. The
    caller must then fall back to the per-unit price rather than invent a value.
    """
    exact = exact_mg_per_unit(strength, pricing_unit)
    if not exact:
        return None
    try:
        return float(exact) or None
    except OverflowError:
        return None


@lru_cache(maxsize=4096)
def exact_mg_per_unit(strength: str | None, pricing_unit: str) -> Fraction | None:
    """Compare decimal strengths exactly before converting amounts for display."""
    if not strength or not pricing_unit:
        return None
    m = _STRENGTH_RE.match(strength.strip())
    if not m:
        return None
    unit = (m.group("unit") or "").upper()
    if unit not in MG_PER_UNIT:
        return None
    try:
        amount_mg = Fraction(m.group("amount")) * MG_PER_UNIT[unit]
        den_amount = Fraction(m.group("den_amount") or 1)
    except ValueError:
        return None

    den_unit = (m.group("den_unit") or "").upper()
    if den_amount <= 0 or amount_mg <= 0:
        return None

    allowed = _DENOM_FOR_PRICING_UNIT.get(pricing_unit.upper())
    if allowed is None:
        return None
    # "40 mg/1" -> denominator unit is empty, meaning "per each".
    key = den_unit or "1"
    if key not in allowed:
        return None

    if pricing_unit.upper() == "GM" and key == "MG":
        den_amount /= 1000              # e.g. "1 mg/100mg" -> per 0.1 g
    elif pricing_unit.upper() == "ML" and key == "L":
        den_amount *= 1000
    return amount_mg / den_amount


def package_fields(quotes) -> dict:
    """Keep the lowest NADAC on the product and preserve every other verified NDC."""
    def record(row):
        return {"p": round(row["acquisition_cost"], 5), "u": row["pricing_unit"],
                "ndc": row["ndc11"], "date": row["effective_date"]}

    if not quotes:
        return {"p": None, "u": None, "ndc": None, "date": None}
    result = record(quotes[0])
    if len(quotes) > 1:
        result["other_packages"] = [record(row) for row in quotes[1:]]
    return result


def package_count(groups) -> int:
    """An Orange Book product may occur in several TE subgroups."""
    return len({quote["ndc"] for group in groups for member in group["mem"]
                for quote in (member, *member.get("other_packages", ())) if quote["ndc"]})


def load(conn: sqlite3.Connection, path: Path | None = None, *, full_release=False) -> list[tuple]:
    """Load each NDC's newest acquisition cost; return build stats."""
    from .ndcutil import normalize_ndc9

    path = path or (NADAC_DIR / "nadac_current.csv")
    latest: dict[str, tuple] = {}
    ambiguous: set[str] = set()
    as_of = None

    @lru_cache(maxsize=2048)
    def parse_date(raw: str) -> datetime:
        return datetime.strptime(raw.strip(), "%m/%d/%Y")

    rows_read = 0
    bad_price = bad_ndc = 0
    with path.open(newline="", encoding="utf-8-sig") as fh:
        reader = csv.DictReader(fh)
        required = {"NDC", "NADAC Per Unit", "Effective Date", "As of Date", "Pricing Unit"}
        if full_release:
            required.add("Classification for Rate Setting")
        columns = reader.fieldnames or []
        missing = required.difference(columns)
        if missing or len(columns) != len(set(columns)):
            raise ValueError(f"Invalid NADAC header: missing {sorted(missing)} or duplicate columns")
        for r in reader:
            rows_read += 1
            try:
                survey = parse_date(r["As of Date"])
            except (ValueError, AttributeError) as exc:
                raise ValueError(f"Invalid NADAC survey date at row {reader.line_num}") from exc
            if as_of is None or survey > as_of:
                latest.clear()
                ambiguous.clear()
                as_of = survey
            if survey < as_of and not full_release:
                continue
            ndc11 = (r.get("NDC") or "").strip()
            if not ndc11.isascii() or not ndc11.isdecimal() or len(ndc11) != 11:
                if full_release:
                    raise ValueError(f"Invalid NADAC package number at row {reader.line_num}")
                bad_ndc += 1
                continue
            unit = (r.get("Pricing Unit") or "").strip().upper()
            label = (r.get("Classification for Rate Setting") or "").strip().upper()
            if full_release and (None in r or None in r.values() or label not in (*BRAND_CLASSES, "G")):
                raise ValueError(f"Invalid NADAC columns or classification at row {reader.line_num}")
            try:
                raw_amount = r["NADAC Per Unit"].strip()
                # float() also accepts underscores and exponents. They are not
                # survey decimals and the export only carries five places.
                if not re.fullmatch(r"[0-9]+(?:\.[0-9]{1,5})?|\.[0-9]{1,5}", raw_amount):
                    raise ValueError("Invalid decimal amount")
                amount = float(raw_amount)
                eff = parse_date(r["Effective Date"])
                if not math.isfinite(amount) or amount <= 0 or unit not in _DENOM_FOR_PRICING_UNIT:
                    raise ValueError("Invalid amount or unit")
            except (ValueError, TypeError, AttributeError) as exc:
                if full_release:
                    raise ValueError(f"Invalid NADAC quote at row {reader.line_num}") from exc
                bad_price += 1
                continue
            if survey < as_of:
                continue
            # A valid scheduled rate may not yet be in force on the survey date.
            if eff > survey:
                bad_price += 1
                continue
            prev = latest.get(ndc11)
            if prev is not None and prev[0] > eff:
                continue
            try:
                gen_price = float(r.get("Corresponding Generic Drug NADAC Per Unit") or "")
            except (TypeError, ValueError):
                gen_price = None
            if gen_price is not None and (not math.isfinite(gen_price) or gen_price <= 0):
                gen_price = None
            entry = (
                eff, ndc11, normalize_ndc9(ndc11), (r.get("NDC Description") or "").strip(),
                amount, unit,
                eff.date().isoformat(),
                label,
                1 if (r.get("OTC") or "").strip().upper() == "Y" else 0,
                (r.get("Explanation Code") or "").strip(), gen_price,
            )
            if prev is not None and prev[0] == eff:
                if prev != entry:
                    ambiguous.add(ndc11)
                continue
            ambiguous.discard(ndc11)
            latest[ndc11] = entry

    # A conflict at the latest effective date cannot be resolved by row order
    # or by falling back to an older amount.
    for ndc11 in ambiguous:
        del latest[ndc11]
    if not latest:
        raise ValueError("No valid NADAC packages in the latest survey")

    # SQLite's executescript commits a pending transaction before running.
    # Begin inside the script so the schema, data and statistics roll back together.
    conn.executescript("BEGIN IMMEDIATE;\n" + SCHEMA)
    conn.executemany(
        "INSERT OR REPLACE INTO nadac_acquisition_cost VALUES (?,?,?,?,?,?,?,?,?,?)",
        [v[1:] for v in latest.values()])

    dates = [v[0] for v in latest.values()]
    stats = [
        ("nadac", "rows_read", float(rows_read), None, path.name),
        ("nadac", "ambiguous_packages", float(len(ambiguous)), float(rows_read),
         "conflicting rows on the latest effective date"),
        ("nadac", "as_of", 0.0, None, as_of.date().isoformat() if as_of else ""),
        ("nadac", "distinct_ndc11", float(len(latest)), float(rows_read),
         "newest effective date kept per NDC"),
        ("nadac", "rows_rejected_bad_ndc", float(bad_ndc), float(rows_read), ""),
        ("nadac", "rows_rejected_bad_price", float(bad_price), float(rows_read), ""),
        ("nadac", "price_as_of", 0.0, None,
         f"{min(dates).date()} to {max(dates).date()}" if dates else "n/a"),
    ]
    for cls, label in (("G", "generic"), ("B", "brand"),
                       ("B-ANDA", "brand under ANDA"), ("B-BIO", "biologic")):
        n = conn.execute("SELECT COUNT(*) FROM nadac_acquisition_cost WHERE classification = ?",
                         (cls,)).fetchone()[0]
        stats.append(("nadac", f"class_{cls}", float(n), float(len(latest)), label))
    return stats


def join_stats(conn: sqlite3.Connection) -> list[tuple]:
    """Measure how much of NADAC the layer-2 NDC mapping actually reaches."""
    out = []
    total = conn.execute("SELECT COUNT(DISTINCT ndc9) FROM nadac_acquisition_cost").fetchone()[0]

    matched = conn.execute(
        "SELECT COUNT(DISTINCT n.ndc9) FROM nadac_acquisition_cost n "
        "JOIN ndc_product p ON p.ndc9 = n.ndc9").fetchone()[0]
    with_rx = conn.execute(
        "SELECT COUNT(DISTINCT n.ndc9) FROM nadac_acquisition_cost n "
        "JOIN ndc_rxcui r ON r.ndc9 = n.ndc9").fetchone()[0]
    with_ob = conn.execute(
        "SELECT COUNT(DISTINCT n.ndc9) FROM nadac_acquisition_cost n "
        "JOIN map_rxcui_appl m ON m.ndc9 = n.ndc9 AND m.in_orange_book = 1").fetchone()[0]

    out += [
        ("nadac_join", "nadac_distinct_ndc9", float(total), None, ""),
        ("nadac_join", "matched_openfda_ndc", float(matched), float(total),
         "NADAC NDC present in the openFDA NDC directory"),
        ("nadac_join", "matched_to_rxcui", float(with_rx), float(total),
         "NADAC NDC that reaches an RXCUI"),
        ("nadac_join", "matched_to_orange_book", float(with_ob), float(total),
         "NADAC NDC that reaches an Orange Book product"),
        ("nadac_join", "unmatched", float(total - matched), float(total),
         "no openFDA listing: delisted packages, or NDCs newer/older than the directory"),
    ]

    # The reverse direction is what actually limits price comparison.
    rx_total = conn.execute(
        "SELECT COUNT(DISTINCT rxcui) FROM map_rxcui_appl WHERE in_orange_book = 1"
    ).fetchone()[0]
    rx_priced = conn.execute(
        "SELECT COUNT(DISTINCT m.rxcui) FROM map_rxcui_appl m "
        "JOIN nadac_acquisition_cost n ON n.ndc9 = m.ndc9 WHERE m.in_orange_book = 1").fetchone()[0]
    out += [
        ("nadac_join", "orange_book_rxcui_total", float(rx_total), None, ""),
        ("nadac_join", "orange_book_rxcui_with_price", float(rx_priced), float(rx_total),
         "RXCUIs reaching the Orange Book that also carry a NADAC price"),
    ]
    return out


def build(db_path: Path | None = None, path: Path | None = None, *, full_release=False) -> list[tuple]:
    """Load NADAC into the existing substitutability database."""
    db_path = db_path or (CACHE / "substitutability.sqlite")
    with closing(sqlite3.connect(str(db_path))) as conn, conn:
        print("  loading NADAC (1M+ rows, ~20s) ...", flush=True)
        stats = load(conn, path, full_release=full_release)
        print("  measuring the NDC join ...", flush=True)
        stats += join_stats(conn)
        conn.execute("DELETE FROM build_stat WHERE section IN ('nadac', 'nadac_join')")
        conn.executemany("INSERT INTO build_stat VALUES (?,?,?,?,?)", stats)
    return stats


if __name__ == "__main__":
    fetch()
    for sec, metric, value, denom, note in build():
        pct = f"  ({value / denom * 100:5.1f}%)" if denom else ""
        val = note if metric == "price_as_of" else f"{int(value):,}"
        print(f"  [{sec}] {metric:<32} {val:>14}{pct}  "
              f"{note if metric != 'price_as_of' else ''}")
