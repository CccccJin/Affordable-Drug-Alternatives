"""Inspect pharmacy acquisition costs for a fixed panel of Orange Book queries.

A higher generic amount is a reason to inspect the records. It can be real.
Run with `python price_compare.py sanity`.
"""
from __future__ import annotations

import argparse
import sys
from datetime import date
from pathlib import Path
from statistics import median

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from price_compare import PriceComparator  # noqa: E402
from subst_data import partd  # noqa: E402
from subst_data.nadac import NADAC_DISCLAIMER  # noqa: E402

DEFAULT_OUT = Path(__file__).resolve().parent.parent / "PRICE_SANITY_CHECK.md"

#: (rxcui, brand, expected generic molecule).  Chosen for recognisability and
#: to span the range of outcomes -- not filtered to the flattering cases.
PAIRS = [
    ("617320",  "Lipitor 40 MG",            "atorvastatin"),
    ("213270",  "Viagra 50 MG",             "sildenafil"),
    ("208161",  "Zoloft 50 MG",             "sertraline"),
    ("854878",  "Ambien 5 MG",              "zolpidem"),
    ("105019",  "Lamictal 25 MG",           "lamotrigine"),
    ("404408",  "Lexapro 5 MG",             "escitalopram"),
    ("859426",  "Crestor 5 MG",             "rosuvastatin"),
    ("153046",  "Zyprexa 5 MG",             "olanzapine"),
    ("607026",  "Lyrica 25 MG",             "pregabalin"),
    ("261280",  "Neurontin 600 MG",         "gabapentin"),
    ("153892",  "Singulair 10 MG",          "montelukast"),
    ("404602",  "Abilify 5 MG",             "aripiprazole"),
    ("213169",  "Plavix 75 MG",             "clopidogrel"),
    ("284460",  "Imitrex 100 MG",           "sumatriptan"),
    ("153638",  "Seroquel 25 MG",           "quetiapine"),
    ("979487",  "Cozaar 25 MG",             "losartan"),
    ("904433",  "Fosamax 70 MG",            "alendronate"),
    ("351761",  "Diovan 80 MG",             "valsartan"),
    ("686381",  "Celebrex 50 MG",           "celecoxib"),
    ("966218",  "Synthroid 0.3 MG",         "levothyroxine"),
    # Deliberately included: outcomes that are NOT ~99%, to prove the pipeline
    # is reading real prices rather than emitting a constant.
    ("1091157", "Concerta 18 MG ER",        "methylphenidate ER"),
    ("1100187", "Aricept 23 MG",            "donepezil"),
    ("1297763", "Nexium 5 MG susp.",        "esomeprazole"),
]


class Row:
    def __init__(self, rxcui, brand, molecule, comparison, conn=None):
        self.rxcui, self.brand, self.molecule = rxcui, brand, molecule
        c = comparison
        self.comparison = c
        self.orig = c.originator
        self.gen = c.cheapest_generic
        self.group_size = c.group_size
        self.n_priced = c.n_priced
        # Independent cross-check from Medicare Part D, if it has been loaded.
        self.partd_brand = self.partd_generic = None
        if conn is not None and partd.available(conn):
            self.partd_brand = partd.lookup(conn, brand.split()[0])
            if c.ingredient:
                self.partd_generic = partd.lookup(conn, c.ingredient)

    @property
    def verdict(self) -> str:
        if not self.orig or not self.gen:
            return "NO DATA"
        if self.comparison.savings_pct is None:
            return "REVIEW"
        if self.orig.acquisition_cost < self.gen.acquisition_cost:
            return "FLAG"                      # brand cheaper than its generic
        return "PASS"

    @property
    def detail(self) -> str:
        if self.verdict == "NO DATA":
            if not self.group_size:
                return "no unique marketed product group resolved"
            if not self.orig:
                return "no unambiguous brand package with a verified NADAC amount"
            return "no verified generic quote in the same TE subgroup and pricing unit"
        if self.verdict == "FLAG":
            return "generic acquisition cost is higher. Verify the two package records manually."
        return ""


def run() -> list[Row]:
    pc = PriceComparator()
    return [Row(rxcui, brand, molecule, pc.compare(rxcui), pc.conn)
            for rxcui, brand, molecule in PAIRS]


def macro_section(rows: list[Row]) -> list[str]:
    """Cross-check NADAC against Medicare Part D spending per dosage unit."""
    brands = [r for r in rows if r.orig and r.partd_brand]
    generics = [r for r in rows if r.gen and r.partd_generic]
    if not brands and not generics:
        return []

    out = [
        "## Separate Medicare Part D spending context",
        "",
        "Part D spending per dosage unit is aggregated by name across strengths. "
        "The Part D rows may cover a different period and mix of products. "
        "The ratios cannot validate an individual NDC or predict an out-of-pocket amount.",
        "",
        "| Drug | NADAC $/unit | Part D $/unit | Part D ÷ NADAC |",
        "|---|---:|---:|---:|",
    ]
    for kind, sample in (("brand", brands), ("generic", generics)):
        ratios = []
        for r in sample:
            drug, spending, quote = ((r.brand, r.partd_brand, r.orig) if kind == "brand"
                                     else (r.molecule, r.partd_generic, r.gen))
            ratio = spending / quote.acquisition_cost
            ratios.append(ratio)
            out.append(f"| {drug} ({kind}) | {quote.acquisition_cost:,.4f} | "
                       f"{spending:,.4f} | {ratio:.2f}× |")
        if ratios:
            out.append(f"| **Median ({kind}, n={len(ratios)})** | | | **{median(ratios):.2f}×** |")
    out.append("")
    return out


def render(rows: list[Row]) -> str:
    compared = [r for r in rows if r.verdict in ("PASS", "FLAG")]
    flagged = [r for r in rows if r.verdict == "FLAG"]
    missing = [r for r in rows if r.verdict in ("NO DATA", "REVIEW")]
    out = [
        "# Pharmacy acquisition cost checks for Orange Book products",
        "",
        f"Generated {date.today().isoformat()} by `python price_compare.py sanity`.",
        "",
        f"> {NADAC_DISCLAIMER}",
        "",
        f"**{len(rows)} queries · {len(compared)} comparable pairs · {len(flagged)} flagged "
        f"for review · {len(missing)} without a comparison.**",
        "",
        "For each query the comparison needs an unambiguous brand baseline, matching ingredient, "
        "form, route and strength, a shared FDA TE code, and packages with the same NADAC pricing unit. "
        "A higher generic amount triggers manual review. Direction alone cannot verify a match.",
        "",
        "## Comparable pairs",
        "",
        "Amounts are USD per indicated pricing unit. Change is from the brand to the lowest "
        "verified generic acquisition cost for this query. Each NDC is followed by its effective date.",
        "",
        "| Brand (RxCUI) | Generic | Rule · code | Unit | Brand NADAC | Generic NADAC | Change | "
        "Brand product · NDC | Generic product · NDC |",
        "|---|---|---|---|---:|---:|---|---|---|",
    ]

    def evidence(product):
        return (f"{product.appl_no}/{product.product_no} · "
                f"{product.ndc_examples[0]} ({product.effective_date})")

    for r in compared:
        codes = ", ".join(r.comparison.shared_codes)
        out.append(f"| {r.brand} ({r.rxcui}) | {r.molecule} | {r.comparison.rule_id} · {codes} "
                   f"| {r.orig.pricing_unit} | {r.orig.acquisition_cost:,.5f} "
                   f"| {r.gen.acquisition_cost:,.5f} | {r.comparison.change_label} "
                   f"| {evidence(r.orig)} | {evidence(r.gen)} |")
    out.append("")
    if flagged:
        out += ["## Flagged for manual review", ""]
        out.extend(f"- **{r.brand}** (RxCUI {r.rxcui}) — {r.detail}" for r in flagged)
        out.append("")
    if missing:
        out += [
            "## No comparable pair", "",
            "An unavailable amount can reflect limited mapping or coverage. It does not show "
            "that a product has been withdrawn.", "",
        ]
        out.extend(f"- **{r.brand}** (RxCUI {r.rxcui}) — {r.detail or 'review needed'}" for r in missing)
        out.append("")
    out += macro_section(rows)
    out += [
        "## Manual verification", "",
        "1. Run `python price_compare.py compare <rxcui>` to inspect the candidates and selected records.",
        "2. Check both application and product numbers in "
        "[Orange Book products.txt](https://www.fda.gov/drugs/drug-approvals-and-databases/orange-book-data-files).",
        "3. Look up each NDC, effective date and pricing unit in the same "
        "[CMS NADAC weekly file](https://www.medicaid.gov/medicaid/prescription-drugs/retail-price-survey).",
        "",
        "These figures describe a point in time. They cannot establish course duration, "
        "the suitability of treatment, or how much a patient will pay.",
    ]
    return "\n".join(out) + "\n"


def main(output: str | Path | None = None) -> Path:
    rows = run()
    out = Path(output) if output else DEFAULT_OUT
    out.write_text(render(rows), encoding="utf-8")

    width = max(len(r.brand) for r in rows)
    print(f"{'VERDICT':<9}{'BRAND':<{width + 2}}{'BRAND $':>11}{'GENERIC $':>12}{'CHANGE':>16}")
    print("-" * (9 + width + 2 + 32))
    for r in rows:
        if r.orig and r.gen:
            b, g = f"{r.orig.acquisition_cost:,.4f}", f"{r.gen.acquisition_cost:,.4f}"
            s = r.comparison.change_label
        else:
            b = g = s = "—"
        print(f"{r.verdict:<9}{r.brand:<{width + 2}}{b:>11}{g:>12}{s:>16}")
    n_pass = sum(1 for r in rows if r.verdict == "PASS")
    n_flag = sum(1 for r in rows if r.verdict == "FLAG")
    print("-" * (9 + width + 2 + 32))
    print(f"{n_pass} pass, {n_flag} flagged, "
          f"{sum(1 for r in rows if r.verdict == 'NO DATA')} without data")
    print(f"\n!! {NADAC_DISCLAIMER}")
    print(f"\nWrote {out}")
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("-o", "--output", default=None)
    main(**vars(ap.parse_args()))
