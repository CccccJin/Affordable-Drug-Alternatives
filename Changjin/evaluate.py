#!/usr/bin/env python3
"""Stratified evaluation of the substitutability pipeline.

Three layers, reported separately, because a single number would hide where the
pipeline actually fails.

``Layer 1 -- retrieval``
    Structure-based candidate generation. Morgan/Tanimoto over active moieties.
    Reports recall@10 / @50 / @100: does a genuine AB-equivalent reach the
    candidate list at all?

``Layer 2 -- adjudication``
    Precision / recall / F1 of the grade-A decision, computed **once per negative
    stratum**. Merging the three strata into one number would let the easy
    negatives mask the hard ones, so it is never done here.

``End-to-end``
    Given an originator, is the top-1 recommendation a genuine AB-equivalent?

**Read the layer-2 numbers correctly.** The adjudicator reads FDA's therapeutic
equivalence codes; it does not predict them. The labels come from those same
codes, so these metrics test the identifier chain -- RXCUI to NDC to application
to TE code -- plus strength matching and ``AB<n>`` subgroup logic. They are a
measure of plumbing correctness, not of classification skill.

The dev/test split is by Orange Book ingredient key and is frozen, with a manifest hash,
before the retrieval index is built. Retrieval configuration is chosen on dev;
every headline number is reported on test.

    python evaluate.py build          # construct + split the evaluation set
    python evaluate.py tune           # choose retrieval config on DEV only
    python evaluate.py run            # evaluate on TEST, write the report
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from subst_data import evalset as ES  # noqa: E402
from subst_data.grade import Adjudicator, equivalent_codes, orange_strength  # noqa: E402
from subst_data.structures import build as build_structures  # noqa: E402

CACHE = Path(__file__).resolve().parent / "subst_data" / "cache"
RESULTS_JSON = CACHE / "eval_results.json"
REPORT_MD = Path(__file__).resolve().parent / "EVALUATION_REPORT.md"

K_VALUES = (10, 50, 100)


# ---------------------------------------------------------------- retrieval
class Retriever:
    """Layer-1 candidate generation by molecular similarity.

    The corpus is every marketed Orange Book product whose active moiety has a
    fingerprint. Scoring is ingredient-level, so all products sharing a moiety
    tie exactly -- which is the honest behaviour of a structure-only retriever
    and the single most important thing these metrics reveal.
    """

    def __init__(self, adjudicator: Adjudicator, seed: int = 7):
        import random
        self.conn = adjudicator.conn
        self.struct = build_structures()
        self.fps = self.struct["fps"]
        self.rng = random.Random(seed)

        # A fingerprint is needed for structural retrieval only. Keep the
        # complete marketed denominator for FDA product and RxCUI checks.
        self.marketed = self.conn.execute(
            "SELECT appl_no, product_no, ingredient_key, ingredient, dosage_form, "
            "route, strength, strength_key, te_code, appl_type, trade_name "
            "FROM ob_product WHERE mkt_type = 'RX'").fetchall()
        self.products = [r for r in self.marketed if r["ingredient_key"] in self.fps]
        self.by_ingredient: dict[str, list] = defaultdict(list)
        for r in self.products:
            self.by_ingredient[r["ingredient_key"]].append(r)
        self.ing_keys = sorted(self.by_ingredient)
        # A stable random jitter per product, used only to break exact ties.
        # It is label-blind: drawn from the product id, never from the label.
        self._jitter = {(r["appl_no"], r["product_no"]): self.rng.random()
                        for r in self.products}

    def similar_ingredients(self, query_key: str) -> list[tuple[str, float]]:
        from rdkit import DataStructs
        if query_key not in self.fps:
            return []
        sims = DataStructs.BulkTanimotoSimilarity(
            self.fps[query_key], [self.fps[k] for k in self.ing_keys])
        return sorted(zip(self.ing_keys, sims), key=lambda t: -t[1])

    def candidates(self, query_row, k: int) -> list:
        """Top-k products by descending Tanimoto, excluding the query product."""
        ranked = self.similar_ingredients(query_row["ingredient_key"])
        out = []
        for ing_key, sim in ranked:
            if sim <= 0:
                break
            bucket = self.by_ingredient[ing_key]
            # Deterministic, label-blind ordering inside an exact-score tie.
            bucket = sorted(bucket, key=lambda r: self._jitter[(r["appl_no"], r["product_no"])])
            for r in bucket:
                if (r["appl_no"] == query_row["appl_no"]
                        and r["product_no"] == query_row["product_no"]):
                    continue
                out.append((r, sim))
                if len(out) >= k:
                    return out
        return out

    def tie_group_size(self, query_key: str) -> int:
        return len(self.by_ingredient.get(query_key, []))


def is_ab_equivalent(a, b) -> bool:
    """Orange Book ground truth: same group, intersecting AB subgroups."""
    if a["ingredient_key"] != b["ingredient_key"]:
        return False
    if a["dosage_form"] != b["dosage_form"] or a["route"] != b["route"]:
        return False
    if "ingredient" in a.keys() or "ingredient" in b.keys():
        if ("ingredient" not in a.keys() or "ingredient" not in b.keys()
                or not a["ingredient"] or a["ingredient"] != b["ingredient"]):
            return False
    if "strength" in a.keys() or "strength" in b.keys():
        if "strength" not in a.keys() or "strength" not in b.keys():
            return False
        dose = orange_strength(a["strength"])
        if not dose or dose != orange_strength(b["strength"]):
            return False
    elif not a["strength_key"] or a["strength_key"] != b["strength_key"]:
        return False
    return bool(equivalent_codes(a["te_code"], ab_only=True)
                & equivalent_codes(b["te_code"], ab_only=True))


# --------------------------------------------------------------- evaluation
@dataclass
class Metrics:
    tp: int = 0
    fp: int = 0
    fn: int = 0
    tn: int = 0

    @property
    def precision(self):
        d = self.tp + self.fp
        return self.tp / d if d else None

    @property
    def recall(self):
        d = self.tp + self.fn
        return self.tp / d if d else None

    @property
    def f1(self):
        p, r = self.precision, self.recall
        return 2 * p * r / (p + r) if p and r else (0.0 if (p is not None and r is not None) else None)

    def as_dict(self):
        return {"tp": self.tp, "fp": self.fp, "fn": self.fn, "tn": self.tn,
                "precision": self.precision, "recall": self.recall, "f1": self.f1}


class Evaluator:
    def __init__(self, split: str = "test"):
        self.payload = ES.build()
        self.adj = Adjudicator()
        self.retr = Retriever(self.adj)
        self.split = split
        self.pairs = [p for p in self.payload["pairs"] if p["split"] == split]
        self.by_appl = {}
        for r in self.retr.marketed:
            self.by_appl.setdefault(r["appl_no"], []).append(r)

    # -- layer 1 -----------------------------------------------------------
    def layer1(self, k_values=K_VALUES) -> dict:
        """recall@k over positive pairs, from the brand side as query."""
        positives = [p for p in self.pairs if p["stratum"] == "positive"]
        hits_any = {k: 0 for k in k_values}
        hits_exact = {k: 0 for k in k_values}
        evaluated = unavailable = missing_fingerprints = 0
        tie_sizes, ranks = [], []
        kmax = max(k_values)

        for p in positives:
            q = self._product(p, "a")
            t = self._product(p, "b")
            if q is None or t is None:
                unavailable += 1
                continue
            size = self.retr.tie_group_size(q["ingredient_key"])
            if not size or not self.retr.tie_group_size(t["ingredient_key"]):
                missing_fingerprints += 1
                continue
            evaluated += 1
            tie_sizes.append(size)
            cands = self.retr.candidates(q, kmax)
            first_any = first_exact = None
            for i, (r, _s) in enumerate(cands, 1):
                if first_any is None and is_ab_equivalent(q, r):
                    first_any = i
                if (first_exact is None and r["appl_no"] == t["appl_no"]
                        and r["product_no"] == t["product_no"]):
                    first_exact = i
            if first_any:
                ranks.append(first_any)
            for k in k_values:
                if first_any and first_any <= k:
                    hits_any[k] += 1
                if first_exact and first_exact <= k:
                    hits_exact[k] += 1

        return {
            "queries": evaluated,
            "unavailable_labels": unavailable,
            "missing_fingerprints": missing_fingerprints,
            "recall_any": {k: hits_any[k] / evaluated if evaluated else None for k in k_values},
            "recall_exact": {k: hits_exact[k] / evaluated if evaluated else None for k in k_values},
            "median_rank_first_equivalent": statistics.median(ranks) if ranks else None,
            "median_products_sharing_moiety": statistics.median(tie_sizes) if tie_sizes else None,
            "max_products_sharing_moiety": max(tie_sizes) if tie_sizes else None,
        }

    def _product(self, pair, side):
        """Pin the labelled product before scoring. Never substitute another strength."""
        rows = [r for r in self.by_appl.get(pair["appl_" + side], [])
                if r["ingredient_key"] == pair["ingredient_" + side]
                and r["strength"] == pair["strength_" + side]]
        number = pair.get("product_" + side)
        if number:
            rows = [r for r in rows if r["product_no"] == number]
        elif len(rows) > 1:
            # Legacy manifests retain the labelled trade names but lack product
            # numbers. One application may include both immediate and delayed release.
            names = pair.get("note", "").split(" vs ", 1)
            if len(names) == 2:
                rows = [r for r in rows if r["trade_name"] == names[0 if side == "a" else 1]]
        return rows[0] if len(rows) == 1 else None

    def _check_label(self, pair, verdict):
        """Keep concept outcomes separate from verification of the labelled FDA products."""
        rows = [self._product(pair, side) if pair.get("appl_" + side) else None for side in "ab"]
        details = getattr(verdict, "details", {})

        def ref(application, number):
            return f"{application}/{number}" if application and number else None

        labelled = [
            ref(pair.get("appl_" + side), pair.get("product_" + side) or (row and row["product_no"]))
            for side, row in zip("ab", rows)
        ]
        cited = [ref(details.get(side + "_appl_no"), details.get(side + "_product_no"))
                 for side in "ab"]
        if any(row is None for row in rows):
            outcome = "unavailable"
        elif labelled[0] == labelled[1] or not is_ab_equivalent(*rows):
            outcome = "no_shared_ab"
        elif verdict.rule_id == "A1" and cited == labelled:
            outcome = "cited_pair"
        else:
            # Generic RxCUIs can reach several different applications. An
            # alternate citation counts only if *both* labelled product IDs are
            # independently reachable for the corresponding concepts.
            def matches(side, expected):
                resolved = self.adj.resolve(pair["rxcui_" + side])
                return any(ref(r["appl_no"], r["product_no"]) == expected for r in resolved.ob_rows)

            if not all(matches(side, expected) for side, expected in zip("ab", labelled)):
                outcome = "mapping_conflict"
            else:
                outcome = "also_supported" if verdict.rule_id == "A1" else "other_rule"
        return {"labelled_products": labelled, "cited_products": cited, "label_check": outcome}

    # -- layer 2 -----------------------------------------------------------
    def layer2(self, progress=True) -> dict:
        """Grade-A precision/recall/F1, computed once per negative stratum."""
        verdicts: dict[str, list] = defaultdict(list)
        total = len(self.pairs)
        for i, p in enumerate(self.pairs, 1):
            if progress and i % 100 == 0:
                print(f"    adjudicated {i}/{total} pairs ...", flush=True)
            v = self.adj.judge(p["rxcui_a"], p["rxcui_b"])
            audit = self._check_label(p, v) if p["stratum"] == "positive" else {}
            if p["stratum"] == "medium_negative" and p.get("tanimoto") is not None:
                audit = {key: p[key] for key in ("tanimoto", "ingredient_a", "ingredient_b")}
            if v.rule_id == "U5":
                audit.update({key: v.details[key] for key in (
                    "candidate_rules", "product_findings", "unmatched_presentations")})
            verdicts[p["stratum"]].append({
                "pair": p, "grade": v.grade, "rule": v.rule_id, "audit": audit})

        pos = verdicts["positive"]
        pos_tp = sum(1 for r in pos if r["grade"] == "A")
        pos_fn = len(pos) - pos_tp
        counts = Counter(r["audit"]["label_check"] for r in pos)
        evidence = dict(counts, supported=counts["cited_pair"] + counts["also_supported"])

        out = {"positives": {"n": len(pos), "graded_A": pos_tp,
                             "missed": pos_fn, "product_evidence": evidence,
                             "recall": pos_tp / len(pos) if pos else None,
                             "grade_breakdown": self._breakdown(pos)},
               "by_stratum": {}}

        for stratum in ("hard_negative", "medium_negative", "easy_negative"):
            negs = verdicts[stratum]
            fp = sum(1 for r in negs if r["grade"] == "A")
            unresolved = sum(r["grade"] == "U" for r in negs)
            assessed = len(negs) - unresolved
            m = Metrics(tp=pos_tp, fp=fp, fn=pos_fn, tn=assessed - fp)
            out["by_stratum"][stratum] = {
                "n_negatives": len(negs),
                "unresolved": unresolved,
                "false_positives": fp,
                "specificity": m.tn / assessed if assessed else None,
                **m.as_dict(),
                "grade_breakdown": self._breakdown(negs),
            }
        out["_verdicts"] = {k: [{"grade": r["grade"], "rule": r["rule"],
                                 "a": r["pair"]["rxcui_a"], "b": r["pair"]["rxcui_b"],
                                 "note": r["pair"]["note"], **r["audit"]}
                                for r in v] for k, v in verdicts.items()}
        return out

    @staticmethod
    def _breakdown(rows):
        c = defaultdict(int)
        for r in rows:
            c[r["grade"]] += 1
        return dict(sorted(c.items()))

    # -- end to end --------------------------------------------------------
    def end_to_end(self, progress=True) -> dict:
        """Run the production path and check the top-1 recommendation.

        The candidate filter is the adjudicator's own ``a_grade_group`` -- the
        same call ``price_compare`` makes -- never the ground-truth function.
        Scoring then compares the returned product against the Orange Book
        independently, so a mapping fault (wrong strength, wrong dosage form,
        wrong equivalence group) shows up as a miss rather than being hidden.

        Use acquisition cost only when the query and candidate both have
        verified packages with a common pricing unit. Otherwise use stable
        FDA IDs so a regulatory test can proceed without inferring a saving.
        """
        try:
            from price_compare import PriceComparator
            pc = PriceComparator(adjudicator=self.adj)
        except RuntimeError:
            pc = None

        positives = [p for p in self.pairs if p["stratum"] == "positive"]
        seen, cases = set(), []
        for p in positives:
            key = (p["appl_a"], p.get("product_a") or p["rxcui_a"], p["ingredient_a"], p["strength_a"])
            if key in seen:
                continue
            seen.add(key)
            cases.append(p)

        correct = no_rec = unavailable = conflicts = ranked_by_cost = 0
        details = []
        for i, p in enumerate(cases, 1):
            if progress and i % 25 == 0:
                print(f"    end-to-end {i}/{len(cases)} ...", flush=True)
            q = self._product(p, "a")
            if q is None:
                unavailable += 1
                continue
            side, members = self.adj.a_grade_group(p["rxcui_a"])
            # A legacy label can combine the RxCUI of one presentation with
            # the FDA product of another. Count the miss without suggesting a
            # candidate for the wrong formulation.
            matched = next((m for m in members if m["appl_no"] == q["appl_no"]
                            and m["product_no"] == q["product_no"]), None)
            # Group expansion adds equivalent peers. Only the direct RxCUI
            # mapping can establish which product the label asked about.
            if members and (matched is None or not any(
                    row["appl_no"] == q["appl_no"] and row["product_no"] == q["product_no"]
                    for row in side.ob_rows)):
                conflicts += 1
                no_rec += 1
                details.append({"query": q["trade_name"], "query_rxcui": p["rxcui_a"],
                                "top1": None, "correct": False,
                                "reason": "labelled product absent from direct query mapping or eligible group"})
                continue
            cands = [m for m in members if m is not matched]
            if not cands:
                no_rec += 1
                details.append({"query": q["trade_name"], "query_rxcui": p["rxcui_a"],
                                "top1": None, "correct": False,
                                "reason": "adjudicator returned no grade-A alternative"})
                continue
            anchor = pc._quote_product(matched) if pc else None
            comparable = []
            if anchor and anchor.priced:
                for item in cands:
                    quote = pc._quote_product(item)
                    if (quote.priced and anchor.pricing_unit == quote.pricing_unit
                            and equivalent_codes(anchor.te_code) & equivalent_codes(quote.te_code)):
                        comparable.append((quote.acquisition_cost, item))
            if comparable:
                ranked_by_cost += 1
                _, top = min(comparable, key=lambda pair: (
                    pair[0], pair[1]["appl_no"], pair[1]["product_no"]))
            else:
                top = min(cands, key=lambda r: (r["appl_no"], r["product_no"]))
            ok = is_ab_equivalent(q, top)
            correct += ok
            details.append({"query": q["trade_name"], "query_rxcui": p["rxcui_a"],
                            "top1": top["trade_name"], "top1_appl": top["appl_no"],
                            "top1_strength": top["strength"], "query_strength": q["strength"],
                            "correct": bool(ok)})
        n = len(details)
        wrong = [d for d in details if not d["correct"] and d.get("top1")]
        return {
            "queries": n,
            "unavailable_labels": unavailable,
            "query_conflicts": conflicts,
            "ranked_by_acquisition_cost": ranked_by_cost,
            "top1_correct": correct,
            "top1_accuracy": correct / n if n else None,
            "no_recommendation": no_rec,
            "examples": details[:12],
            "failures": wrong[:12],
        }


def main(argv=None):
    ap = argparse.ArgumentParser(prog="evaluate", description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build", help="construct and split the evaluation set")
    b.add_argument("--force", action="store_true")
    t = sub.add_parser("tune", help="choose retrieval configuration on DEV only")
    r = sub.add_parser("run", help="evaluate on TEST and write the report")
    r.add_argument("--split", default="test", choices=["test", "dev"])
    args = ap.parse_args(argv)

    if args.cmd == "build":
        p = ES.build(force=args.force)
        print(ES.summarise(p))
        return

    if args.cmd == "tune":
        from subst_data.tune import main as tune_main
        return tune_main()

    ev = Evaluator(split=args.split)
    print(f"Evaluating on the {args.split.upper()} split "
          f"({len(ev.pairs)} pairs)\n")
    print("  layer 1: retrieval ...", flush=True)
    l1 = ev.layer1()
    print("  layer 2: adjudication ...", flush=True)
    l2 = ev.layer2()
    print("  end-to-end ...", flush=True)
    e2e = ev.end_to_end()

    results = {"split": args.split, "meta": ev.payload["meta"],
               "layer1": l1, "layer2": l2, "end_to_end": e2e}
    RESULTS_JSON.write_text(json.dumps(results, indent=1, default=str))
    from subst_data.eval_report import render
    REPORT_MD.write_text(render(results))
    print(f"\nWrote {RESULTS_JSON}\nWrote {REPORT_MD}")


if __name__ == "__main__":
    sys.exit(main() or 0)
