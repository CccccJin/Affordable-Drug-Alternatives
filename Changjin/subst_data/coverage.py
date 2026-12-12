"""Generate the data-coverage report.

Answers the two questions a reviewer asks before trusting a verdict:
how much of the identifier mapping actually lands, and how many products carry
a usable therapeutic-equivalence rating.

    python substitutability.py coverage

Writes ``COVERAGE_REPORT.md`` next to ``substitutability.py``.
"""
from __future__ import annotations

import argparse
import collections
import sqlite3
import sys
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

try:
    from .nadac import NADAC_DISCLAIMER
    from .grade import DB_PATH, equivalent_codes, orange_strength, te_subgroups
except ImportError:
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from subst_data.nadac import NADAC_DISCLAIMER
    from subst_data.grade import DB_PATH, equivalent_codes, orange_strength, te_subgroups

DEFAULT_OUT = Path(__file__).resolve().parent.parent / "COVERAGE_REPORT.md"


def pct(n, d):
    return f"{n / d * 100:.1f}%" if d else "n/a"


class Report:
    def __init__(self, db_path: Path = DB_PATH):
        self.conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
        self.conn.row_factory = sqlite3.Row
        self.lines: list[str] = []
        self.stats = {
            (r["section"], r["metric"]): r
            for r in self.conn.execute("SELECT * FROM build_stat")
        }

    def w(self, text: str = ""):
        self.lines.append(text)

    def stat(self, section, metric, default=0):
        row = self.stats.get((section, metric))
        return int(row["value"]) if row else default

    def note(self, section, metric):
        row = self.stats.get((section, metric))
        return row["note"] if row else ""

    # -- sections ----------------------------------------------------------
    def header(self):
        self.w("# Regulatory Substitutability · Data coverage")
        self.w()
        self.w(f"Generated {datetime.now(timezone.utc).date().isoformat()} by `python substitutability.py coverage`.")
        self.w()
        self.w("This report counts the underlying records and mappings before a product comparison. "
               "The website publishes a narrower selection of groups. A link to an FDA application "
               "alone cannot identify a dose, a package or a rule for a specific pair.")
        self.w()

    def sources(self):
        self.w("## 1. Source inventory")
        self.w()
        self.w("| Source | File | Records | Notes |")
        self.w("|---|---|---:|---|")
        self.w(f"| FDA Orange Book | `products.txt` | {self.stat('orange_book','products_loaded'):,} | "
               "marketed + discontinued drug products |")
        self.w(f"| FDA Orange Book | `patent.txt` | {self.stat('orange_book','ob_patent_rows'):,} | "
               "patent listings for specific products |")
        self.w(f"| FDA Orange Book | `exclusivity.txt` | {self.stat('orange_book','ob_exclusivity_rows'):,} | "
               "exclusivity listings for specific products |")
        self.w(f"| openFDA NDC Directory | `drug-ndc-0001-of-0001.json` | "
               f"{self.stat('openfda_ndc','records_read'):,} | "
               f"export {self.note('openfda_ndc','export_date')} · links RxCUI to application number |")
        self.w(f"| FDA Purple Book | `purplebook.csv` | {self.stat('purple_book','products_loaded'):,} | "
               "licensed biologics |")
        self.w("| RxNorm | RxNav REST API | on demand | "
               "local UMLS `.RRF` release used instead when present |")
        self.w("| WHO ATC | via RxNorm `SAB='ATC'` | on demand | level-5 substance codes |")
        self.w()
        self.w("> **RxNorm caveat.** `RXNCONSO.RRF`/`RXNREL.RRF` sit behind a UMLS/UTS "
               "login, so the default backend is the public RxNav REST API, which "
               "exposes the same concepts, relationships and ATC codes without an "
               "account. Dropping a UMLS release into `subst_data/cache/rxnorm/` "
               "switches the module to the offline files automatically — no code change.")
        self.w()

    def mapping(self):
        self.w("## 2. Identifier mapping coverage (RXCUI ↔ Application Number ↔ NDC)")
        self.w()
        self.w("The NDC Directory can connect a concept to an application. "
               "This diagram shows one source of candidate products.")
        self.w()
        self.w("```")
        self.w("RXCUI --(openFDA openfda.rxcui)--> NDC --(application_number)--> ANDA/NDA/BLA")
        self.w("                                                                    |")
        self.w("                                            Orange Book products.txt / Purple Book")
        self.w("```")
        self.w()
        rx_ndc = self.stat("mapping", "distinct_rxcui_with_ndc")
        self.w("### 2.1 Where RXCUIs land")
        self.w()
        self.w("| Step | Count | Share | Meaning |")
        self.w("|---|---:|---:|---|")
        for metric, label in [
            ("distinct_rxcui_with_ndc", "RXCUIs reachable from openFDA"),
            ("distinct_rxcui_with_application", "…that carry an FDA application number"),
            ("distinct_rxcui_reaching_orange_book", "…that reach an Orange Book product"),
            ("distinct_rxcui_reaching_purple_book", "…that reach a Purple Book product"),
            ("distinct_rxcui_unmappable", "**mapping failures** (no route to an application)"),
        ]:
            v = self.stat("mapping", metric)
            self.w(f"| {label} | {v:,} | {pct(v, rx_ndc)} | {self.note('mapping', metric)} |")
        self.w()
        fail = self.stat("mapping", "distinct_rxcui_unmappable")
        self.w(f"**{fail:,} of {rx_ndc:,} RXCUIs ({pct(fail, rx_ndc)})** lack an application link.")
        self.w()
        cats = self.conn.execute(
            "SELECT marketing_category, COUNT(DISTINCT nr.rxcui) n FROM ndc_product np "
            "JOIN ndc_rxcui nr ON nr.ndc9 = np.ndc9 WHERE np.appl_no IS NULL "
            "GROUP BY marketing_category ORDER BY n DESC LIMIT 8").fetchall()
        if cats:
            self.w("The following categories have listings without an application number. "
                   "A single RxCUI can appear in several categories and may also have a linked listing.")
            self.w()
            self.w("| Marketing category of the unmappable NDC | Distinct RXCUIs |")
            self.w("|---|---:|")
            for r in cats:
                self.w(f"| {r['marketing_category'] or '(none)'} | {r['n']:,} |")
            self.w()
            self.w("A missing application link leaves FDA product identity unverified. "
                   "Where available, ATC codes provide a separate classification comparison.")
            self.w()

        self.w("### 2.2 Where NDC records lose the join")
        self.w()
        read = self.stat("openfda_ndc", "records_read")
        self.w("| Failure mode | Count | Share of NDC records |")
        self.w("|---|---:|---:|")
        for metric, label in [
            ("missing_application_number", "no `application_number`"),
            ("missing_rxcui", "no `openfda.rxcui`"),
            ("unparseable_product_ndc", "`product_ndc` could not be canonicalised"),
        ]:
            v = self.stat("openfda_ndc", metric)
            self.w(f"| {label} | {v:,} | {pct(v, read)} |")
        self.w()
        conflicts = self.stat("openfda_ndc", "conflicting_ndc9")
        retained = self.stat("openfda_ndc", "ndc_normalised")
        self.w(f"Retained **{retained:,}** distinct 9-digit codes. Excluded **{conflicts:,}** "
               "codes with conflicting listings. Multiple listings for one code can contribute "
               "different package numbers.")
        self.w()
        self.w("### 2.3 Coverage seen from the Orange Book side")
        self.w()
        ob_total = self.stat("mapping", "orange_book_applications")
        ob_linked = self.stat("mapping", "orange_book_applications_with_rxcui")
        ob_unlinked = self.stat("mapping", "orange_book_applications_without_rxcui")
        row = self.conn.execute("""
            SELECT COUNT(CASE WHEN n_active > 0 THEN 1 END) AS active,
                   COUNT(CASE WHEN n_active = 0 THEN 1 END) AS inactive FROM (
              SELECT appl_no, SUM(CASE WHEN mkt_type = 'RX' THEN 1 ELSE 0 END) n_active
              FROM ob_product
              WHERE appl_no NOT IN (SELECT appl_no FROM map_rxcui_appl WHERE in_orange_book = 1)
              GROUP BY appl_no)""").fetchone()
        self.w("| Orange Book applications | Count | Share |")
        self.w("|---|---:|---:|")
        self.w(f"| total distinct applications | {ob_total:,} | 100% |")
        self.w(f"| linked to at least one RXCUI | {ob_linked:,} | {pct(ob_linked, ob_total)} |")
        self.w(f"| **not** linked to any RXCUI | {ob_unlinked:,} | {pct(ob_unlinked, ob_total)} |")
        self.w(f"| — of which have no marketed (RX) product at all | {row['inactive']:,} | "
               f"{pct(row['inactive'], ob_unlinked)} of unlinked |")
        self.w(f"| — of which do have a marketed product (**genuine gap**) | {row['active']:,} | "
               f"{pct(row['active'], ob_unlinked)} of unlinked |")
        self.w()
        self.w(f"**{row['active']:,} applications ({pct(row['active'], ob_total)} of all "
               "Orange Book applications)** have a marketed prescription product but no "
               "RxCUI link in this mapping. No reason for a missing link is inferred.")
        self.w()
        pb_total = self.stat("mapping", "purple_book_applications")
        pb_linked = self.stat("mapping", "purple_book_applications_with_rxcui")
        self.w(f"In the Purple Book, {pb_linked:,} of {pb_total:,} BLAs ({pct(pb_linked, pb_total)}) "
               "link to at least one RXCUI.")
        self.w()

    def te_coverage(self):
        self.w("## 3. Therapeutic-equivalence (TE) code coverage")
        self.w()
        self.w("For matched prescription products, `A1` requires a shared AB code including "
               "any numeric suffix. `A2` covers supported formulation-specific codes. "
               "An absent rating can lead to `B2`. See the "
               "[FDA Orange Book preface](https://www.fda.gov/drugs/development-approval-process-drugs/orange-book-preface).")
        self.w()
        rows = self.conn.execute(
            "SELECT mkt_type, appl_type, "
            "SUM(CASE WHEN COALESCE(te_code,'') <> '' THEN 1 ELSE 0 END) AS has_te, "
            "SUM(CASE WHEN COALESCE(te_code,'') = '' THEN 1 ELSE 0 END) AS no_te "
            "FROM ob_product GROUP BY mkt_type, appl_type").fetchall()
        total = sum(r["has_te"] + r["no_te"] for r in rows)
        has = sum(r["has_te"] for r in rows)
        self.w(f"Across all **{total:,}** Orange Book products, **{has:,} carry a TE code "
               f"({pct(has, total)})** and **{total - has:,} do not ({pct(total - has, total)})**.")
        self.w()
        self.w("| Marketing status | Application | Has TE | Missing TE | % missing |")
        self.w("|---|---|---:|---:|---:|")
        order = {"RX": 0, "DISCN": 1, "OTC": 2}
        for r in sorted(rows, key=lambda r: (order.get(r["mkt_type"], 9), r["appl_type"])):
            tot = r["has_te"] + r["no_te"]
            kind = {"N": "NDA", "A": "ANDA"}.get(r["appl_type"], r["appl_type"])
            self.w(f"| {r['mkt_type']} | {kind} | {r['has_te']:,} | {r['no_te']:,} | "
                   f"{pct(r['no_te'], tot)} |")
        self.w()

        # The denominator that matters: active multi-source equivalence groups.
        groups = collections.defaultdict(list)
        for r in self.conn.execute(
                "SELECT appl_no, ingredient, dosage_form, route, strength, "
                "te_code FROM ob_product WHERE mkt_type = 'RX'"):
            groups[(r["ingredient"], r["dosage_form"], r["route"],
                    orange_strength(r["strength"]))].append(r)
        multi = {k: v for k, v in groups.items()
                 if len({r["appl_no"] for r in v}) > 1}
        in_multi = sum(len(v) for v in multi.values())
        miss_multi = sum(1 for v in multi.values() for r in v if not r["te_code"])
        single = len(groups) - len(multi)

        self.w("### 3.1 Prescription products with the same presentation")
        self.w()
        self.w("Count distinct FDA applications for each combination of ingredient, dosage form, "
               "route and strength. The grouping removes only the specific Federal Register "
               "footnote documented in the FDA preface. Products in a group may lack a shared TE code.")
        self.w()
        self.w("| Metric | Value |")
        self.w("|---|---:|")
        self.w(f"| Distinct RX presentations | {len(groups):,} |")
        self.w(f"| Presentations with one application | {single:,} |")
        self.w(f"| Presentations with multiple applications | {len(multi):,} |")
        self.w(f"| Products in groups with multiple applications | {in_multi:,} |")
        self.w(f"| Of these, products missing a TE code | {miss_multi:,} |")
        self.w(f"| Of these, share with a TE code | {pct(in_multi - miss_multi, in_multi)} |")
        self.w()

        self.w("### 3.2 TE code distribution")
        self.w()
        codes = collections.Counter()
        for r in self.conn.execute("SELECT te_code FROM ob_product WHERE te_code <> ''"):
            codes.update(te_subgroups(r["te_code"]))
        self.w("A product with multiple codes contributes once to each code below. "
               "A potential rule still requires a second product and a presentation check.")
        self.w()
        self.w("| All marketing statuses | Count |")
        self.w("|---|---:|")
        self.w(f"| Distinct products carrying a TE code | {has:,} |")
        self.w(f"| Individual code assignments | {sum(codes.values()):,} |")
        self.w()
        self.w("| Code | Products | Potential rule |")
        self.w("|---|---:|---|")
        for code, count in sorted(codes.items(), key=lambda entry: (-entry[1], entry[0])):
            rule = ("`A1`" if equivalent_codes(code, ab_only=True) else "`A2`" if equivalent_codes(code)
                    else "`B1`" if code.startswith("B") else "Not evaluated")
            self.w(f"| `{code}` | {count:,} | {rule} |")
        self.w()

        self.w("### 3.3 Numbered AB subgroups")
        self.w()
        examples = []
        for key, members in sorted(multi.items()):
            numbered = sorted({c for r in members for c in equivalent_codes(r["te_code"], ab_only=True)
                               if c != "AB"})
            if len(numbered) > 1:
                examples.append((*key, numbered))
        self.w(f"**{len(examples):,}** presentations with multiple applications carry more than "
               "one numbered AB code. `AB1` and `AB2` alone do not establish a shared subgroup. "
               "The comparison uses the intersection of both complete code sets. Disjoint sets "
               "of supported codes lead to `B3`.")
        self.w()
        if examples:
            self.w("| Ingredient | Dosage form / route | Strength | Codes present |")
            self.w("|---|---|---|---|")
            for ingredient, form, route, strength, subgroup in examples[:3]:
                self.w(f"| {ingredient} | {form} / {route} | `{strength}` | `{', '.join(subgroup)}` |")
            self.w()

    def biologics(self):
        self.w("## 4. Biologics coverage (Purple Book)")
        self.w()
        total = self.stat("purple_book", "products_loaded")
        bios = self.stat("purple_book", "biosimilar_351k")
        inter = self.stat("purple_book", "interchangeable_351k")
        ref = self.stat("purple_book", "reference_351a")
        self.w("| Licence type | Products | Share | Potential rule |")
        self.w("|---|---:|---:|---|")
        self.w(f"| `351(a)` reference biologic | {ref:,} | {pct(ref, total)} | "
               "reference side of the comparison |")
        self.w(f"| `351(k) Biosimilar` | {bios:,} | {pct(bios, total)} | "
               "`B4` against its reference |")
        self.w(f"| `351(k) Interchangeable` | {inter:,} | {pct(inter, total)} | "
               "`A3` against its reference |")
        self.w()
        linked = self.conn.execute(
            "SELECT COUNT(*) n FROM pb_product WHERE ref_proper_name_key <> ''").fetchone()["n"]
        self.w(f"{linked:,} products name a reference. Each follow-on product is evaluated "
               "against its own reference. Comparing two follow-ons of that reference yields "
               "`B5`. When specific presentations cannot be verified, `U3` retains the "
               "license relationship for review.")
        self.w()

    def adjudicability(self, sample: int = 0):
        self.w("## 5. Identifier coverage before product checks")
        self.w()
        rx_ob = self.stat("mapping", "distinct_rxcui_reaching_orange_book")
        rx_pb = self.stat("mapping", "distinct_rxcui_reaching_purple_book")
        rx_all = self.stat("mapping", "distinct_rxcui_with_ndc")
        gradeable = self.conn.execute("""
            SELECT COUNT(DISTINCT m.rxcui) n FROM map_rxcui_appl m
            JOIN ob_product o ON o.appl_no = m.appl_no
            WHERE m.in_orange_book = 1 AND o.te_code <> ''""").fetchone()["n"]
        ab_capable = self.conn.execute("""
            SELECT COUNT(DISTINCT m.rxcui) n FROM map_rxcui_appl m
            JOIN ob_product o ON o.appl_no = m.appl_no
            WHERE m.in_orange_book = 1 AND o.te_code LIKE 'AB%'""").fetchone()["n"]
        self.w("| Application link | Distinct RXCUIs | Share of RxCUIs in the directory |")
        self.w("|---|---:|---:|")
        self.w(f"| reach an Orange Book product | {rx_ob:,} | {pct(rx_ob, rx_all)} |")
        self.w(f"| reach a product carrying **any** TE code | {gradeable:,} | {pct(gradeable, rx_all)} |")
        self.w(f"| reach an `AB*`-rated product | {ab_capable:,} | "
               f"{pct(ab_capable, rx_all)} |")
        self.w(f"| reach a Purple Book biologic | {rx_pb:,} | {pct(rx_pb, rx_all)} |")
        self.w()
        self.w("These counts measure mappings, before checking the exact product pair. "
               "A missing identifier (`U0`), a missing ATC mapping (`U1`) or no FDA "
               "or ATC mapping (`U2`) may prevent adjudication. `U3` marks an unverified "
               "biologic presentation. `U4` records insufficient product or ingredient "
               "identity despite classification information. `U5` requires selection of specific "
               "Orange Book products when candidate findings or presentations differ. Each gap is reported "
               "separately from an established `D1` or `D2` finding.")
        self.w()

    def nadac(self):
        if not self.conn.execute(
                "SELECT name FROM sqlite_master "
                "WHERE type='table' AND name='nadac_acquisition_cost'"
        ).fetchone():
            return
        self.w("## 6. Pharmacy acquisition cost coverage (CMS NADAC)")
        self.w()
        self.w(f"> {NADAC_DISCLAIMER}")
        self.w()
        read = self.stat("nadac", "rows_read")
        ndc11 = self.stat("nadac", "distinct_ndc11")
        self.w(f"The annual file contains **{read:,}** rows across weekly surveys. Only the survey "
               f"dated **{self.note('nadac', 'as_of')}** contributes amounts. It contains "
               f"**{ndc11:,}** distinct package NDCs after validation.")
        self.w()
        self.w("| Classification | NDCs | Share |")
        self.w("|---|---:|---:|")
        for cls, label in (("G", "generic"), ("B", "brand"),
                           ("B-ANDA", "brand marketed under an ANDA"),
                           ("B-BIO", "biologic")):
            v = self.stat("nadac", f"class_{cls}")
            self.w(f"| `{cls}` — {label} | {v:,} | {pct(v, ndc11)} |")
        self.w()
        self.w("### 6.1 Join hit rate against the layer-2 NDC mapping")
        self.w()
        total = self.stat("nadac_join", "nadac_distinct_ndc9")
        self.w("This first table measures 9-digit product-code overlap. An application hit "
               "alone cannot establish a TE rating or a comparable amount.")
        self.w()
        self.w("| Join step | NDCs | Hit rate |")
        self.w("|---|---:|---:|")
        for metric, label in [
            ("matched_openfda_ndc", "NADAC NDC found in the openFDA NDC directory"),
            ("matched_to_rxcui", "…and reaching an RXCUI"),
            ("matched_to_orange_book", "…and reaching an Orange Book product"),
            ("unmatched", "**no match** in openFDA"),
        ]:
            v = self.stat("nadac_join", metric)
            self.w(f"| {label} | {v:,} | {pct(v, total)} |")
        self.w()
        hit = self.stat("nadac_join", "matched_openfda_ndc")
        self.w(f"Of {total:,} distinct 9-digit NADAC codes, {pct(hit, total)} reach the directory.")
        self.w()
        from subst_data.nadac import PACKAGE_JOIN
        from subst_data.product_costs import product_quotes
        exact = self.conn.execute(
            "SELECT count(*) FROM nadac_acquisition_cost n " + PACKAGE_JOIN
        ).fetchone()[0]
        self.w(f"**{exact:,} of {ndc11:,}** 11-digit package NDCs ({pct(exact, ndc11)}) "
               "match a non-sample openFDA package in its listing window on the survey date. "
               "The application, active ingredient, brand, dosage form, route, strength and "
               "pricing unit still need verification before a product can carry an amount.")
        self.w()
        quotes = product_quotes(self.conn)
        totals, verified = collections.Counter(), collections.Counter()
        for app, no, route in self.conn.execute(
                "SELECT appl_no, product_no, route FROM ob_product WHERE mkt_type='RX'"):
            totals[route] += 1
            verified[route] += int((app, no) in quotes)
        self.w(f"Verified acquisition costs cover {sum(verified.values()):,} of "
               f"{sum(totals.values()):,} marketed Orange Book RX products. "
               "The seven most frequent routes are shown below.")
        self.w()
        self.w("| Route | Marketed products | Verified amount | No verified amount |")
        self.w("|---|---:|---:|---:|")
        for route, count in totals.most_common(7):
            n = verified[route]
            self.w(f"| {route.title()} | {count:,} | {n:,} ({pct(n, count)}) | {pct(count - n, count)} |")
        self.w()
        self.w("Gaps include missing surveys, unmatched presentations and ambiguous mappings. "
               "Products with multiple active ingredients are excluded from these amounts. "
               "A comparison also requires two compatible products with verified amounts.")
        self.w()
        self.w("### 6.2 Unit normalisation")
        self.w()
        self.w("NADAC reports pharmacy acquisition costs per pricing unit. "
               "Amounts with different units cannot be subtracted.")
        self.w()
        rows = self.conn.execute(
            "SELECT pricing_unit, COUNT(*) n FROM nadac_acquisition_cost GROUP BY pricing_unit "
            "ORDER BY n DESC").fetchall()
        self.w("| Pricing unit | NDCs | Meaning |")
        self.w("|---|---:|---|")
        meaning = {"EA": "one tablet, capsule, vial or device",
                   "ML": "one millilitre of a liquid",
                   "GM": "one gram of a cream, gel or ointment"}
        for r in rows:
            self.w(f"| `{r['pricing_unit']}` | {r['n']:,} | "
                   f"{meaning.get(r['pricing_unit'], '')} |")
        self.w()
        self.w("`price_compare.py` reports per-unit acquisition costs for selected packages. "
               "A per-mg figure is omitted when the labelled strength cannot be converted safely.")
        self.w()

    def limitations(self):
        n = 7 if self.conn.execute(
            "SELECT name FROM sqlite_master "
                "WHERE type='table' AND name='nadac_acquisition_cost'"
        ).fetchone() else 6
        self.w(f"## {n}. Known limitations")
        self.w()
        self.w("1. **ATC levels.** The [WHO classification guide](https://www.who.int/tools/atc-ddd-toolkit/atc-classification) "
               "describes how products are classified. `C1` requires compatible fifth-level codes, a shared "
               "base ingredient and distinct precise ingredients. `C2` marks different ingredients in a "
               "shared fourth-level subgroup. A classification alone cannot establish substitution.")
        self.w("2. **NDC join granularity.** Product mapping uses the 9-digit labeler and "
               "product code. Acquisition costs require the full 11-digit package code.")
        self.w("3. **Strength parsing.** A matching mass alone may be insufficient. "
               "The adjudicator checks the original Orange Book strength, form and route "
               "and checks explicit RxNorm fill volumes when provided.")
        self.w("4. **Prescription review.** The project does not assess individual prescriptions "
               "or local dispensing requirements. Consult a pharmacist or prescriber.")
        self.w("5. **openFDA `openfda.rxcui` is SPL-derived.** It is a labelling-level "
               "annotation, so a listing can name several RXCUIs. Strength is therefore "
               "pinned from RxNorm's `SCDC` rather than from the NDC listing wherever "
               "RxNorm provides it.")
        self.w()

    def build(self, sample: int = 0) -> str:
        self.header()
        self.sources()
        self.mapping()
        self.te_coverage()
        self.biologics()
        self.adjudicability(sample)
        self.nadac()
        self.limitations()
        return "\n".join(self.lines).rstrip() + "\n"


def main(output: str | Path | None = None, db_path: Path | None = None) -> Path:
    out = Path(output) if output else DEFAULT_OUT
    report = Report(db_path or DB_PATH)
    with closing(report.conn):
        text = report.build()
    out.write_text(text, encoding="utf-8")
    print(f"Wrote {out}  ({len(text.splitlines())} lines)")
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("-o", "--output", default=None)
    main(**vars(ap.parse_args()))
