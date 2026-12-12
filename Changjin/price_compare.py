#!/usr/bin/env python3
"""Compare pharmacy acquisition costs for specific Orange Book products.

This command uses the same package matches as the static site. A difference
requires a verified brand baseline and a generic in the same TE subgroup and
pricing unit. The acquisition costs reported by CMS do not predict patient
expenses or reimbursement. The signed savings_pct field is retained for API
compatibility. Positive means lower for the generic and negative means higher.

Command line
------------
    python refresh_extracts.py                    # fetch and validate source data
    python price_compare.py compare 617320        # inspect one RxCUI
    python price_compare.py sanity                # review a panel of product pairs
"""
from __future__ import annotations

import argparse
import json
import sys
from dataclasses import dataclass, field, asdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from subst_data.grade import Adjudicator, equivalent_codes, orange_strength  # noqa: E402
from subst_data.product_costs import product_quotes  # noqa: E402
from subst_data.nadac import (  # noqa: E402
    BRAND_CLASSES, NADAC_DISCLAIMER, mg_per_pricing_unit,
)

__all__ = ["compare", "PriceComparator", "PriceComparison", "PricedProduct",
           "NADAC_DISCLAIMER"]

#: A NADAC row older than this is reported but flagged: CMS stops surveying
#: products that leave the market, so an older acquisition cost may no longer apply.
STALE_AFTER_DAYS = 180


@dataclass
class PricedProduct:
    """One Orange Book product in the group, with its NADAC acquisition cost attached."""

    appl_no: str
    product_no: str
    trade_name: str
    applicant: str
    appl_type: str                    # "N" (NDA) or "A" (ANDA)
    te_code: str
    strength: str
    is_originator: bool
    is_rld: bool
    acquisition_cost: float | None = None
    # Constructor fields retained for older clients. New code uses the named accessors below.
    price_min: float | None = None
    price_max: float | None = None
    pricing_unit: str | None = None
    acquisition_cost_per_mg: float | None = None
    mg_per_unit: float | None = None
    nadac_classification: str | None = None
    effective_date: str | None = None
    is_stale: bool = False
    n_ndcs_priced: int = 0
    ndc_examples: list[str] = field(default_factory=list)
    unpriced_reason: str | None = None

    @property
    def min_acquisition_cost(self) -> float | None:
        return self.price_min

    @property
    def max_acquisition_cost(self) -> float | None:
        return self.price_max

    @property
    def priced(self) -> bool:
        return self.acquisition_cost is not None

    @property
    def label(self) -> str:
        return f"{self.trade_name} ({self.applicant}) {self.appl_no}/{self.product_no}"


@dataclass
class PriceComparison:
    rxcui: str
    name: str | None
    ingredient: str | None = None
    dosage_form: str | None = None
    route: str | None = None
    strength: str | None = None
    products: list[PricedProduct] = field(default_factory=list)
    originator: PricedProduct | None = None
    cheapest_generic: PricedProduct | None = None
    savings_per_unit: float | None = None
    savings_pct: float | None = None
    savings_per_mg: float | None = None
    group_size: int = 0
    n_priced: int = 0
    originator_basis: str | None = None
    rule_id: str | None = None
    shared_codes: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    cost_basis: str = "CMS NADAC (pharmacy acquisition cost)"
    disclaimer: str = NADAC_DISCLAIMER

    def to_dict(self) -> dict:
        d = asdict(self)
        for product in [*d["products"], d["originator"], d["cheapest_generic"]]:
            if product:
                product["min_acquisition_cost"] = product["price_min"]
                product["max_acquisition_cost"] = product["price_max"]
        return d

    @property
    def change_label(self) -> str:
        if self.savings_pct is None:
            return "—"
        if self.savings_pct == 0:
            return "unchanged"
        magnitude = abs(self.savings_pct)
        amount = "<0.1" if magnitude < 0.05 else f"{magnitude:.1f}"
        return amount + ("% lower" if self.savings_pct > 0 else "% higher")

    def explain(self) -> str:
        w = 78
        out = [
            "=" * w,
            f"Pharmacy acquisition cost — Orange Book products for RXCUI {self.rxcui}",
            f"  {self.name or '?'}",
        ]
        if self.ingredient:
            out.append(f"  {self.ingredient} · {self.dosage_form};{self.route} · {self.strength}")
        out += [
            "-" * w,
            f"  cost basis  : {self.cost_basis}",
            f"  group       : {self.group_size} products, {self.n_priced} with an acquisition cost",
            "-" * w,
        ]
        if not self.products:
            out.append("  No unambiguous Orange Book product group was found.")
        else:
            out.append(f"  {'#':<3}{'$/unit':>10} {'unit':<5}{'$/mg':>11}  {'cls':<6}{'product'}")
            for i, p in enumerate(self.products, 1):
                if p.priced:
                    per_mg = ("n/a" if p.acquisition_cost_per_mg is None
                              else f"{p.acquisition_cost_per_mg:.5f}")
                    flag = " *stale" if p.is_stale else ""
                    tag = "ORIG" if p.is_originator else p.nadac_classification or ""
                    out.append(f"  {i:<3}{p.acquisition_cost:>10.5f} {p.pricing_unit or '':<5}"
                               f"{per_mg:>11}  {tag:<6}{p.label[:34]}{flag}")
                else:
                    out.append(f"  {i:<3}{'—':>10} {'':<5}{'—':>11}  {'':<6}"
                               f"{p.label[:34]}  ({p.unpriced_reason})")
        if self.originator and self.cheapest_generic and self.savings_pct is not None:
            out += [
                "-" * w,
                f"  {self.rule_id} · shared TE code(s) {', '.join(self.shared_codes)}",
                f"  {self.originator.appl_no}/{self.originator.product_no} · "
                f"NDC {self.originator.ndc_examples[0]} · effective {self.originator.effective_date}",
                f"  {self.cheapest_generic.appl_no}/{self.cheapest_generic.product_no} · "
                f"NDC {self.cheapest_generic.ndc_examples[0]} · effective {self.cheapest_generic.effective_date}",
                f"  originator      : {self.originator.acquisition_cost:.5f} "
                f"per {self.originator.pricing_unit}  — {self.originator.label[:40]}",
                f"  cheapest generic: {self.cheapest_generic.acquisition_cost:.5f} "
                f"per {self.cheapest_generic.pricing_unit}  — {self.cheapest_generic.label[:40]}",
                f"  acquisition cost: {abs(self.savings_per_unit):.5f} per unit "
                f"({self.change_label})",
            ]
        if self.notes:
            out.append("-" * w)
            out += [f"  note: {n}" for n in self.notes]
        out += ["=" * w, "  !! " + NADAC_DISCLAIMER.replace(". ", ".\n     "), "=" * w]
        return "\n".join(out)


class PriceComparator:
    """Compare NADAC acquisition costs within the verified Orange Book group."""

    def __init__(self, adjudicator: Adjudicator | None = None, offline: bool = False):
        self.adj = adjudicator or Adjudicator(offline=offline)
        self.conn = self.adj.conn
        if self.conn.execute(
                "SELECT count(*) FROM sqlite_master WHERE type='table' "
                "AND name IN ('nadac_acquisition_cost', 'ndc_package')"
        ).fetchone()[0] != 2:
            raise RuntimeError("Package or NADAC data missing. Run python refresh_extracts.py first.")

    def compare(self, rxcui: str) -> PriceComparison:
        side, members = self.adj.a_grade_group(rxcui)
        result = PriceComparison(
            rxcui=str(rxcui), name=side.concept.name, group_size=len(members))

        if not side.concept.found:
            result.notes.append(f"RXCUI {rxcui} did not resolve in RxNorm.")
            return result
        if not members:
            result.notes.append(
                "The concept does not resolve to a single marketed formulation with a supported TE code.")
            return result

        first = members[0]
        result.ingredient = first["ingredient"]
        result.dosage_form = first["dosage_form"]
        result.route = first["route"]
        result.strength = orange_strength(first["strength"])

        priced = [self._quote_product(m) for m in members]
        result.n_priced = sum(1 for p in priced if p.priced)

        # Group units before ordering by acquisition cost. Keep missing amounts last.
        priced.sort(key=lambda p: (p.acquisition_cost is None, p.pricing_unit or "",
                                   p.acquisition_cost if p.acquisition_cost is not None else 0.0))
        result.products = priced

        originators = [p for p in priced if p.is_originator and p.priced]
        generics = [p for p in priced if not p.is_originator and p.priced]
        if side.concept.tty in ("SBD", "BPCK"):
            selected = {(m["appl_no"], m["product_no"]) for m in side.ob_rows}
            originators = [p for p in originators if (p.appl_no, p.product_no) in selected]
        if len(originators) == 1:
            result.originator = anchor = originators[0]
            result.originator_basis = "only matching NADAC brand with a verified package"
            generics = [p for p in generics
                        if p.pricing_unit == anchor.pricing_unit
                        and equivalent_codes(p.te_code) & equivalent_codes(anchor.te_code)]
            if generics:
                result.cheapest_generic = generics[0]
        elif len(originators) > 1:
            result.notes.append("Multiple possible brand baselines. Select a specific product.")

        o, g = result.originator, result.cheapest_generic
        if o and g:
            result.shared_codes = sorted(equivalent_codes(o.te_code) & equivalent_codes(g.te_code))
            result.rule_id = "A1" if any(c.startswith("AB") for c in result.shared_codes) else "A2"
            if o.pricing_unit == g.pricing_unit:
                result.savings_per_unit = o.acquisition_cost - g.acquisition_cost
                result.savings_pct = (result.savings_per_unit / o.acquisition_cost * 100
                                      if o.acquisition_cost else None)
            else:
                result.notes.append(
                    f"Originator priced per {o.pricing_unit} but generic per "
                    f"{g.pricing_unit}; per-unit saving not comparable.")
            if o.acquisition_cost_per_mg and g.acquisition_cost_per_mg:
                result.savings_per_mg = o.acquisition_cost_per_mg - g.acquisition_cost_per_mg
        elif not originators:
            result.notes.append(
                "No verified brand acquisition cost for this query. No difference can be calculated.")
        elif not generics:
            result.notes.append("No generic with a verified amount, matching TE code and pricing unit.")

        stale = [p for p in priced if p.is_stale]
        if stale:
            result.notes.append(
                f"{len(stale)} product(s) have a NADAC effective date more than "
                f"{STALE_AFTER_DAYS} days ago.")
        unpriced = result.group_size - result.n_priced
        if unpriced:
            result.notes.append(
                f"{unpriced} of {result.group_size} products lack a verified NADAC acquisition cost.")
        return result

    # -- pricing -----------------------------------------------------------
    def _quote_product(self, row) -> PricedProduct:
        out = PricedProduct(
            appl_no=row["appl_no"], product_no=row["product_no"],
            trade_name=row["trade_name"], applicant=row["applicant"],
            appl_type=row["appl_type"], te_code=row["te_code"] or "",
            strength=row["strength"],
            # Provisional: overwritten once NADAC's own classification is known.
            is_originator=(row["appl_type"] == "N" and row["rld"] == "Yes"),
            is_rld=(row["rld"] == "Yes"))

        matching = product_quotes(self.conn, row["appl_no"]).get(
            (row["appl_no"], row["product_no"]), [])
        if not matching:
            out.unpriced_reason = "no unique NADAC package match for this product and strength"
            return out
        # Use an actual package, keeping its own date, unit and classification.
        quote = matching[0]
        out.acquisition_cost = out.price_min = quote["acquisition_cost"]
        out.price_max = matching[-1]["acquisition_cost"]
        out.n_ndcs_priced = len(matching)
        out.ndc_examples = [r["ndc11"] for r in matching[:3]]
        out.pricing_unit = quote["pricing_unit"]
        out.nadac_classification = quote["classification"]
        out.effective_date = quote["effective_date"]
        out.is_stale = self._is_stale(out.effective_date)
        out.is_originator = out.nadac_classification in BRAND_CLASSES
        ingredient = json.loads(quote["active_ingredients"])[0]
        out.mg_per_unit = mg_per_pricing_unit(ingredient.get("strength"), out.pricing_unit)
        if out.mg_per_unit:
            out.acquisition_cost_per_mg = out.acquisition_cost / out.mg_per_unit
        return out

    @staticmethod
    def _is_stale(effective_date: str | None) -> bool:
        if not effective_date:
            return False
        from datetime import date
        try:
            y, m, d = (int(x) for x in effective_date.split("-"))
        except ValueError:
            return False
        return (date.today() - date(y, m, d)).days > STALE_AFTER_DAYS


_COMPARATOR: PriceComparator | None = None


def compare(rxcui: str, *, comparator: PriceComparator | None = None) -> PriceComparison:
    """Compare verified pharmacy acquisition costs within one pricing unit."""
    global _COMPARATOR
    if comparator is None:
        if _COMPARATOR is None:
            _COMPARATOR = PriceComparator()
        comparator = _COMPARATOR
    return comparator.compare(rxcui)


# --------------------------------------------------------------------------
def _cmd_fetch(args):
    from subst_data import nadac, partd
    nadac.fetch(force=args.force)
    if not args.no_partd:
        partd.fetch(force=args.force)


def _cmd_build(args):
    from subst_data import nadac, partd
    stats = nadac.build()
    if not args.no_partd:
        stats += partd.build()
    for sec, metric, value, denom, note in stats:
        pct = f"  ({value / denom * 100:5.1f}%)" if denom else ""
        val = note if metric in ("price_as_of", "as_of", "spending_year") else f"{int(value):,}"
        print(f"  [{sec}] {metric:<32} {val:>14}{pct}")


#: Worked examples for the ``demo`` subcommand, spanning the range of outcomes.
DEMO_CASES = [
    ("617320", "Lipitor 40 MG vs generic atorvastatin"),
    ("213270", "Viagra 50 MG vs generic sildenafil"),
    ("966218", "Synthroid 0.3 MG"),
    ("1297763", "Nexium 5 MG suspension"),
]


def _cmd_demo(args):
    pc = PriceComparator()
    print(f"{'RXCUI':<10}{'BRAND NADAC $':>15}{'GENERIC NADAC $':>17}  UNIT  RULE    CHANGE           CASE")
    print("-" * 95)
    for rxcui, desc in DEMO_CASES:
        c = pc.compare(rxcui)
        b = f"{c.originator.acquisition_cost:,.5f}" if c.originator else "—"
        g = f"{c.cheapest_generic.acquisition_cost:,.5f}" if c.cheapest_generic else "—"
        unit = c.originator.pricing_unit if c.originator else "—"
        print(f"{rxcui:<10}{b:>15}{g:>17}  {unit:<6}{c.rule_id or '—':<8}{c.change_label:<17}{desc}")
    print("-" * 95)
    print("Inspect a pair with python price_compare.py compare 617320")
    print(f"\n!! {NADAC_DISCLAIMER}")


def _cmd_compare(args):
    c = compare(args.rxcui)
    print(json.dumps(c.to_dict(), indent=2) if args.json else c.explain())


def _cmd_export(args):
    from subst_data.export_frontend import main as export_main
    export_main()


def _cmd_export_biologics(args):
    from subst_data.export_biologics import main as export_main
    export_main()


def _cmd_export_atc(args):
    """Regenerate the linked release including its separate WHO ATC classes."""
    from subst_data import export_atc_classes
    export_atc_classes.main()
    return 0


def _cmd_biologic_sanity(args):
    from subst_data.biologic_sanity import main as sanity_main
    sanity_main(output=args.output)


def _cmd_sanity(args):
    from subst_data.sanity_check import main as sanity_main
    sanity_main(output=args.output)


def main(argv=None):
    p = argparse.ArgumentParser(prog="price_compare",
                                description=__doc__.split("\n")[0])
    sub = p.add_subparsers(dest="command", required=True)

    f = sub.add_parser("fetch", help="download NADAC and Medicare Part D")
    f.add_argument("--force", action="store_true")
    f.add_argument("--no-partd", action="store_true",
                   help="skip the optional Part D macro cross-check source")
    f.set_defaults(func=_cmd_fetch)

    b = sub.add_parser("build", help="load NADAC acquisition costs into the database")
    b.add_argument("--no-partd", action="store_true")
    b.set_defaults(func=_cmd_build)

    d = sub.add_parser("demo", help="compare acquisition costs for four worked examples")
    d.set_defaults(func=_cmd_demo)

    c = sub.add_parser("compare", help="compare acquisition costs in a verified Orange Book group for one RXCUI")
    c.add_argument("rxcui")
    c.add_argument("--json", action="store_true")
    c.set_defaults(func=_cmd_compare)

    x = sub.add_parser("export", help="write the frontend's static JSON export")
    x.set_defaults(func=_cmd_export)

    xb = sub.add_parser("export-biologics",
                        help="write the Purple Book biologic export")
    xb.set_defaults(func=_cmd_export_biologics)

    xa = sub.add_parser("export-atc",
                        help="write the WHO ATC level-4 class export (grade C)")
    xa.set_defaults(func=_cmd_export_atc)

    bs = sub.add_parser("biologic-sanity",
                        help="check biologic relationships and packages against source records")
    bs.add_argument("-o", "--output", default=None, help="output markdown path")
    bs.set_defaults(func=_cmd_biologic_sanity)

    s = sub.add_parser("sanity", help="run the 20-pair brand/generic sanity check")
    s.add_argument("-o", "--output", default=None)
    s.set_defaults(func=_cmd_sanity)

    args = p.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main() or 0)
