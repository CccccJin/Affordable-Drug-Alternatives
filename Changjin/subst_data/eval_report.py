"""Render the stratified evaluation report."""
from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone


def pct(x):
    return f"{x * 100:.1f}%" if isinstance(x, (int, float)) else "n/a"


def num(x, nd=3):
    return f"{x:.{nd}f}" if isinstance(x, (int, float)) else "n/a"


STRATUM_LABEL = {
    "hard_negative": ("Hard", "same WHO ATC level-4 subgroup, different active ingredient"),
    "medium_negative": ("Medium", "Morgan/Tanimoto >= 0.70, not therapeutically equivalent"),
    "easy_negative": ("Easy", "random pairing"),
}


def _medium_scores(records):
    """Use the values frozen in this run, independent of later cache changes."""
    bands = {"1.0000": 0, "0.90 to below 1.00": 0, "0.80 to below 0.90": 0,
             "0.70 to below 0.80": 0}
    for row in records:
        value = row["tanimoto"]
        if value == 1:
            bands["1.0000"] += 1
        elif 0.9 <= value < 1:
            bands["0.90 to below 1.00"] += 1
        elif 0.8 <= value < 0.9:
            bands["0.80 to below 0.90"] += 1
        elif 0.7 <= value < 0.8:
            bands["0.70 to below 0.80"] += 1
        else:
            raise ValueError("Unexpected medium-tier fingerprint score")
    return bands


def render(res: dict) -> str:
    L, l1, l2, e2e = [], res["layer1"], res["layer2"], res["end_to_end"]
    meta = res["meta"]
    w = L.append

    w("# Regulatory Substitutability evaluation")
    w("")
    source = res.get("command", "python evaluate.py run")
    w(f"Generated {datetime.now(timezone.utc).date().isoformat()} UTC by `{source}` "
      f"on the **{res['split'].upper()}** split.")
    w("")
    w("The labels and the adjudicator both use FDA Orange Book therapeutic equivalence codes. "
      "This replay checks identifiers, dosage forms, strengths and code intersections. "
      "It cannot establish clinical suitability or predict patient payments.")
    w("")
    w("## 1. Evaluation set")
    w("")
    w("The split hashes the Orange Book ingredient key and excludes pairs that cross the split. "
      "Two keys can still share a molecular fingerprint. Results use the frozen pair list.")
    w("")
    w(f"- Test fraction of ingredient keys **{pct(meta['test_fraction'])}**")
    w(f"- Split salt `{meta['split_salt']}` and sampling seed `{meta['seed']}`")
    w(f"- Medium tier threshold **{meta['tanimoto_threshold']}**")
    w(f"- Pair manifest SHA-256 `{meta['manifest_sha256']}`")
    w("")
    att = meta.get("attrition") or {}
    if att:
        w("### Exclusions and sampling during construction")
        w("")
        w("| Cause | Pairs |")
        w("|---|---:|")
        for k, v in att.items():
            w(f"| {k.replace('_', ' ')} | {v:,} |")
        w("")

    # --- layer 1 -----------------------------------------------------------
    w("## 2. Layer 1 — retrieval (recall@k)")
    w("")
    w("The structure index ranks marketed products by Morgan fingerprint similarity. "
      "The query starts from the labelled originator. Retrieval requires a fingerprint "
      "and two identifiable marketed products. The following sections check FDA products "
      "independently of fingerprint availability.")
    w("")
    n_pos = l2["positives"]["n"]
    w("| Scope | Pairs |")
    w("|---|---:|")
    w(f"| Positive labels | {n_pos} |")
    w(f"| Retrieval queries | {l1['queries']} |")
    if "unavailable_labels" in l1:
        w(f"| Unavailable or ambiguous marketed pair | {l1['unavailable_labels']} |")
        w(f"| Missing retrieval fingerprint | {l1['missing_fingerprints']} |")
    else:
        w(f"| Excluded from retrieval | {n_pos - l1['queries']} |")
    w("")
    w("| k | recall@k (any true equivalent) | recall@k (the specific paired product) |")
    w("|---:|---:|---:|")
    # Integer keys become strings across a JSON round-trip; look both up by the
    # same key so the two columns can never silently fall out of step.
    for k in sorted(l1["recall_any"], key=int):
        w(f"| {k} | **{pct(l1['recall_any'][k])}** | {pct(l1['recall_exact'].get(k))} |")
    w("")
    w(f"Median rank of the first AB match among queries with a hit was "
      f"**{l1['median_rank_first_equivalent'] or 'n/a'}**. "
      f"The median number of products with the query ingredient key was "
      f"**{l1['median_products_sharing_moiety'] or 'n/a'}** "
      f"(maximum {l1['max_products_sharing_moiety'] or 'n/a'}).")
    w("")
    w("A shared fingerprint gives products the same retrieval score even when their "
      "strengths and dosage forms differ. The order inside a tie affects exact-product recall.")
    w("")
    w("## 3. Adjudication of RxCUI pairs")
    w("")
    p = l2["positives"]
    w(f"Among **{p['n']}** positive labels, **{p['graded_A']}** returned a positive rule "
      f"for the two concepts (**{pct(p['recall'])}**). {p['missed']} did not.")
    w("")
    checks = l2.get("_verdicts", {})

    def rule_counts(stratum):
        counts = Counter(item["rule"] for item in checks.get(stratum, ()))
        return ", ".join(f"`{key}` {count}" for key, count in sorted(counts.items()))

    if checks.get("positive"):
        w("Positive labels grouped by rule — " + rule_counts("positive"))
        w("")
    audit = p.get("product_evidence")
    if audit is not None:
        w("### Verification of the two labelled FDA products")
        w("")
        w("One RxCUI may reach several applications. A supported label requires a current "
          "shared AB subgroup, a matching presentation, a direct mapping on each side and an "
          "`A1` result. Another pair cited for the same concepts only counts when the labelled "
          "products can also be verified. The first six rows partition all positive labels.")
        w("")
        w("| Evidence | Pairs |")
        w("|---|---:|")
        for key, description in [
            ("cited_pair", "Ruling cites both labelled products"),
            ("also_supported", "Different citation, both labelled products verified separately"),
            ("mapping_conflict", "RxCUI mapping conflict"),
            ("unavailable", "Unavailable or ambiguous marketed pair"),
            ("no_shared_ab", "Current records lack a shared AB subgroup"),
            ("other_rule", "Mapped pair with another rule"),
            ("supported", "Both labelled products supported"),
        ]:
            w(f"| {description} | {audit.get(key, 0)} |")
        w("")
    uncertain = [r for r in checks.get("positive", ()) if r["rule"] == "U5" and "candidate_rules" in r]
    if uncertain:
        w("### Product selection required (`U5`)")
        w("")
        w("Each row counts positive labels for one ordered RxCUI pair. The rule counts are "
          "candidate product pairs for a single lookup. The last column gives one example "
          "per rule and presentation. These examples cannot settle the entire query.")
        w("")
        w("| RxCUIs | Labels | Candidate pairs by rule | Example FDA product IDs |")
        w("|---|---:|---|---|")
        counts = Counter((r["a"], r["b"]) for r in uncertain)
        for (a, b), n in sorted(counts.items()):
            row = next(r for r in uncertain if (r["a"], r["b"]) == (a, b))
            rules = ", ".join(f"`{k}` × {v}" for k, v in sorted(row["candidate_rules"].items()))
            examples = [f"`{e['rule']}` {e['a_appl_no']}/{e['a_product_no']} and "
                        f"{e['b_appl_no']}/{e['b_product_no']}" for e in row["product_findings"]]
            examples.extend("Unpaired " + e["product"] for e in row["unmatched_presentations"])
            w(f"| `{a}` / `{b}` | {n} | {rules} | {'<br>'.join(examples)} |")
        w("")
    w("### Negative labels by difficulty")
    w("")
    w("Precision and recall below describe concept results. Each stratum uses the same positive "
      "set. Unresolved positives count as misses. Unresolved negatives are excluded from "
      "specificity and shown separately.")
    w("")
    w("| Negative stratum | Definition | n | Unresolved | False positives | Specificity | Precision | Recall | F1 |")
    w("|---|---|---:|---:|---:|---:|---:|---:|---:|")
    for key in ("hard_negative", "medium_negative", "easy_negative"):
        s = l2["by_stratum"].get(key)
        if not s:
            continue
        label, desc = STRATUM_LABEL[key]
        unresolved = s["grade_breakdown"].get("U", 0)
        assessed = s["n_negatives"] - unresolved
        specificity = 1 - s["false_positives"] / assessed if assessed else None
        w(f"| **{label}** | {desc} | {s['n_negatives']} | {unresolved} | {s['false_positives']} | "
          f"{pct(specificity)} | {num(s['precision'])} | {num(s['recall'])} | "
          f"{num(s['f1'])} |")
    w("")
    for key in ("hard_negative", "medium_negative", "easy_negative"):
        s = l2["by_stratum"].get(key)
        if not s:
            continue
        label, _ = STRATUM_LABEL[key]
        if checks.get(key):
            w(f"- **{label}** — " + rule_counts(key))
    w("")

    med = checks.get("medium_negative", ())
    if med and all("tanimoto" in row for row in med):
        w("### Structural similarity in the medium tier")
        w("")
        w("The frozen labels record Tanimoto scores to four decimal places. A value of 1.0000 "
          "cannot establish ingredient identity or therapeutic equivalence.")
        w("")
        w("| Recorded Tanimoto score | Pairs |")
        w("|---|---:|")
        for band, n in _medium_scores(med).items():
            w(f"| {band} | {n} |")
        w("")
        for row in sorted(med, key=lambda item: -item["tanimoto"])[:5]:
            w(f"- `{row['tanimoto']:.4f}` {row['ingredient_a']} vs {row['ingredient_b']}")
        w("")

    # --- end to end --------------------------------------------------------
    w("## 4. End-to-end product matching")
    w("")
    w("This check starts with the originator RxCUI and uses the directly mapped FDA "
      "product as the comparison baseline. A conflicting query stays in the denominator and "
      "receives no candidate. When a TE code and pricing unit match, verified pharmacy "
      "acquisition costs determine the order. Otherwise the check uses FDA product IDs. "
      "A correct result must match the ingredient, form, route, strength and AB subgroup.")
    w("")
    w(f"| Metric | Value |")
    w("|---|---:|")
    w(f"| Originators evaluated | {e2e['queries']} |")
    if "unavailable_labels" in e2e:
        w(f"| Unavailable or ambiguous marketed query, excluded | {e2e['unavailable_labels']} |")
    if "ranked_by_acquisition_cost" in e2e:
        w(f"| Ranked by verified acquisition cost | {e2e['ranked_by_acquisition_cost']} |")
    if "query_conflicts" in e2e:
        w(f"| Query conflicts counted as misses | {e2e['query_conflicts']} |")
    w(f"| Top-1 is a true AB-equivalent | {e2e['top1_correct']} |")
    w(f"| **Top-1 accuracy** | **{pct(e2e['top1_accuracy'])}** |")
    w(f"| No candidate returned | {e2e['no_recommendation']} |")
    w("")
    if e2e.get("failures"):
        w("Failures, for inspection:")
        w("")
        w("| Query | Query strength | Top-1 returned | Top-1 strength |")
        w("|---|---|---|---|")
        for f in e2e["failures"]:
            w(f"| {f.get('query')} | {f.get('query_strength', '')} | "
              f"{f.get('top1')} | {f.get('top1_strength', '')} |")
        w("")
    if e2e.get("examples"):
        w("<details><summary>Sample results</summary>")
        w("")
        w("| Query | Top-1 | Correct |")
        w("|---|---|---|")
        for d in e2e["examples"]:
            w(f"| {d.get('query')} | {d.get('top1') or '—'} | "
              f"{'yes' if d.get('correct') else 'no'} |")
        w("")
        w("</details>")
        w("")

    # --- limitations -------------------------------------------------------
    w("## 5. What this evaluation does not establish")
    w("")
    w("1. The source records and labels overlap. Apparent agreement cannot establish "
      "independent predictive accuracy.")
    w("2. Initial sampling required mappable RxCUIs. A frozen label can later point to "
      "another strength or an unavailable product. The product checks above retain these gaps.")
    w("3. Dose form, route, active ingredients, fill volume and TE subgroup all matter. "
      "A missing or ambiguous mapping can leave a relationship undetermined.")
    w("4. The medium tier depends on the fingerprint settings and similarity threshold. "
      "A shared fingerprint cannot establish a regulatory relationship.")
    w("5. The pair manifest identifies the evaluation labels. Source releases can change "
      "even when that manifest stays the same.")
    return "\n".join(L) + "\n"
