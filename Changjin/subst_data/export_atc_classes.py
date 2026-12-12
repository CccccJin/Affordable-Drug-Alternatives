"""Export WHO ATC level-4 classes to the frontend.

This is the grade C layer, and it is the one place in this project where the
data does **not** support an action. Everything else exported here rests on an
FDA finding: an AB rating means a pharmacist may substitute, an
interchangeability determination means the same for a biologic. A shared ATC
level-4 code means only that WHO files two substances under one chemical
subgroup. Atorvastatin and rosuvastatin are both C10AA; they are different
drugs at different doses, and no pharmacist may swap one for the other.

`grade.py` already says this, and says it exactly once: rule ``C2`` in
``RULE_CATALOGUE`` carries both the relationship and the action. This module
ships that entry in the payload rather than repeating it, so the sentence the
page shows and the sentence the adjudicator applies cannot drift apart. The
export exists to put the relation on the page without letting it read as the
FDA layers above it do.

Three decisions follow from that, and each is a deliberate omission:

1. **No saving is computed.** The obvious move is to price the class and show
   "switch from A to B and save 90%". That sentence is a treatment
   recommendation. Prices appear only as a per-ingredient range, so the reader
   can see the class is expensive without being handed a switch to make.
2. **No pair is ever singled out.** The class is shown whole. Ranking members
   against one another would imply a preferred alternative.
3. **Route is carried by ATC itself.** The first letter is the anatomical
   group, so S01BA (ophthalmic corticosteroids) and H02AB (systemic
   corticosteroids) are already separate classes rather than one pool of
   steroids.

    python price_compare.py export-atc
"""
from __future__ import annotations

import json
import pickle
import sqlite3
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

try:
    from .grade import catalogue_payload
    from .nadac import NADAC_DISCLAIMER
except ImportError:                                   # direct script execution
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from subst_data.grade import catalogue_payload
    from subst_data.nadac import NADAC_DISCLAIMER

CACHE = Path(__file__).resolve().parent / "cache"
ATC_PKL = CACHE / "ingredient_atc.pkl"
DB_PATH = CACHE / "substitutability.sqlite"
OUT = (Path(__file__).resolve().parents[1]
       / "frontend" / "public" / "data" / "atc_classes.json")

#: A class of one is not a class; there is nothing to relate the member to.
MIN_MEMBERS = 2


def class_names(codes, backend=None) -> dict[str, str]:
    """Human-readable name per ATC level-4 code, via RxClass.

    Codes are meaningless to a reader — "C10AA" says nothing, "HMG CoA
    reductase inhibitors" says what the class is. Requests go through the same
    on-disk HTTP cache the rest of the RxNav work uses, so a re-run is free and
    an offline run degrades to codes rather than failing.
    """
    try:
        from . import rxnav
    except ImportError:                               # direct script execution
        from subst_data import rxnav

    backend = backend or rxnav.RxNavREST()
    names: dict[str, str] = {}
    for code in sorted(codes):
        try:
            payload = backend._get("rxclass/class/byId.json", classId=code)
            concepts = ((payload or {})
                        .get("rxclassMinConceptList", {})
                        .get("rxclassMinConcept", []))
            if concepts and concepts[0].get("className"):
                names[code] = concepts[0]["className"]
        except Exception:
            if getattr(backend, "strict", False):
                raise
            # A missing name costs the reader a label, not the relation.
            continue
    return names


def ingredient_acquisition_costs(conn) -> dict[str, dict]:
    """Surveyed price range per Orange Book ingredient, in one pricing unit.

    Same rule the spread plot uses: a price per tablet and a price per
    millilitre are not comparable, so each ingredient reports the unit carrying
    the most surveyed packages. Several packages can identify the same FDA product.
    """
    by_unit = defaultdict(lambda: defaultdict(dict))
    from subst_data.product_costs import product_quotes

    names = {(r["appl_no"], r["product_no"]): r["ingredient"]
             for r in conn.execute("SELECT appl_no, product_no, ingredient FROM ob_product")}
    for key, rows in product_quotes(conn).items():
        for row in rows:
            quotes = by_unit[names[key]][row["pricing_unit"]]
            quotes[row["ndc11"]] = (key, row["acquisition_cost"])

    out: dict[str, dict] = {}
    for ingredient, units in by_unit.items():
        # Most-surveyed unit wins. A tie is broken alphabetically rather than by
        # `max`, which preferred the later name and so picked ML over EA — for
        # an ingredient with one price of each that put a per-millilitre figure
        # in as an oral product's range. The tie-break is arbitrary either way;
        # what matters is that it is fixed and that the two units never pool.
        unit, quotes = min(units.items(), key=lambda kv: (-len(kv[1]), kv[0]))
        prices = [amount for _, amount in quotes.values()]
        out[ingredient] = {
            "lo": round(min(prices), 5),
            "hi": round(max(prices), 5),
            "u": unit,
            "n": len(quotes),  # Historical wire field counts packages.
            "product_count": len({key for key, _ in quotes.values()}),
        }
    return out


def build(atc_path: Path | None = None, db_path: Path | None = None,
          backend=None) -> dict:
    records = pickle.loads(Path(atc_path or ATC_PKL).read_bytes())

    members: dict[str, set[str]] = defaultdict(set)
    for ingredient, record in records.items():
        for code in record.get("atc4") or []:
            members[code].add(ingredient)
    classes = {c: ings for c, ings in members.items() if len(ings) >= MIN_MEMBERS}

    prices: dict[str, dict] = {}
    db = Path(db_path or DB_PATH)
    if db.exists():
        conn = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
        conn.row_factory = sqlite3.Row
        try:
            prices = ingredient_acquisition_costs(conn)
        finally:
            conn.close()

    names = class_names(classes.keys(), backend=backend)

    groups = []
    name_index: dict[str, list[int]] = defaultdict(list)
    for code in sorted(classes):
        ingredients = sorted(classes[code])
        mem = []
        for ingredient in ingredients:
            entry = {"i": ingredient}
            priced = prices.get(ingredient)
            if priced:
                entry.update(priced)
            mem.append(entry)
            name_index[ingredient.upper()].append(len(groups))
        groups.append({
            "c": code,
            "n": names.get(code) or code,
            "mem": mem,
            # How many members CMS prices at all. Printed so a reader can see
            # that a class shown without prices is unsurveyed, not free.
            "np": sum(1 for m in mem if "lo" in m),
        })

    return {
        "meta": {
            "source": "WHO ATC via RxNorm/RxClass",
            "generated": datetime.now(timezone.utc).date().isoformat(),
            # This panel is one rule. Naming it, and carrying its catalogue
            # entry, replaces the sentence this export used to restate -- a
            # second copy of what `grade.py` says about C2, free to drift.
            "cost_disclaimer": NADAC_DISCLAIMER,
            "rule": "C2",
            "rules": catalogue_payload(["C2"]),
            # Every figure behind these counts is NADAC. This module computes
            # no saving, so the count below is "has a surveyed cost at all" --
            # a different measure from the other two exports' "a saving could
            # be computed", which is why it keeps a different name.
            "cost_basis": "acquisition_cost",
            "coverage": {
                # An ATC Class is not an Equivalence Group or a Biologic
                # Family; the three counts may not be added together
                # (`CONTEXT.md`).
                "classes": len(groups),
                "named": sum(1 for g in groups if g["n"] != g["c"]),
                "with_acquisition_cost":
                    sum(1 for g in groups if g["np"] > 0),
            },
        },
        "groups": groups,
        "name_index": {k: sorted(set(v)) for k, v in name_index.items()},
    }


def main(output: Path | None = None) -> Path:
    out = Path(output or OUT)
    if out.resolve() == OUT.resolve():
        from refresh_extracts import refresh
        refresh(offline=CACHE)
        return OUT
    payload = build()
    out.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    cov = payload["meta"]["coverage"]
    print(f"Wrote {out}")
    print(f"  {cov['classes']} ATC level-4 classes, {cov['named']} named, "
          f"{cov['with_acquisition_cost']} with at least one acquisition cost")
    return out


if __name__ == "__main__":
    main()
