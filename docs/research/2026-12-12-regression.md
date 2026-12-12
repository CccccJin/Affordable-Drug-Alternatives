# Regulatory Substitutability evaluation

Generated 2026-12-12 UTC by `python docs/research/replay-regulatory-checks.py --report OUTPUT.md` on the **TEST** split.

The labels and the adjudicator both use FDA Orange Book therapeutic equivalence codes. This replay checks identifiers, dosage forms, strengths and code intersections. It cannot establish clinical suitability or predict patient payments.

## 1. Evaluation set

The split hashes the Orange Book ingredient key and excludes pairs that cross the split. Two keys can still share a molecular fingerprint. Results use the frozen pair list.

- Test fraction of ingredient keys **70.0%**
- Split salt `substitutability-eval-v1` and sampling seed `20260829`
- Medium tier threshold **0.7**
- Pair manifest SHA-256 `d2c89def18eb008d4b658e32cf1f27a4dd37f4c236ee313c9c853e05e6b6bc6d`

### Exclusions and sampling during construction

| Cause | Pairs |
|---|---:|
| pairs dropped no strength matched rxcui | 1,152 |
| positive groups dropped no rxcui | 1,436 |
| tanimoto pairs found | 312 |
| cross split pairs dropped | 508 |

## 2. Layer 1 — retrieval (recall@k)

The structure index ranks marketed products by Morgan fingerprint similarity. The query starts from the labelled originator. Retrieval requires a fingerprint and two identifiable marketed products. The following sections check FDA products independently of fingerprint availability.

| Scope | Pairs |
|---|---:|
| Positive labels | 342 |
| Retrieval queries | 291 |
| Unavailable or ambiguous marketed pair | 5 |
| Missing retrieval fingerprint | 46 |

| k | recall@k (any true equivalent) | recall@k (the specific paired product) |
|---:|---:|---:|
| 10 | **82.1%** | 39.9% |
| 50 | **98.3%** | 86.3% |
| 100 | **99.0%** | 96.6% |

Median rank of the first AB match among queries with a hit was **3.0**. The median number of products with the query ingredient key was **36** (maximum 202).

A shared fingerprint gives products the same retrieval score even when their strengths and dosage forms differ. The order inside a tie affects exact-product recall.

## 3. Adjudication of RxCUI pairs

Among **342** positive labels, **302** returned a positive rule for the two concepts (**88.3%**). 40 did not.

Positive labels grouped by rule — `A1` 302, `B7` 9, `U1` 18, `U2` 1, `U5` 12

### Verification of the two labelled FDA products

One RxCUI may reach several applications. A supported label requires a current shared AB subgroup, a matching presentation, a direct mapping on each side and an `A1` result. Another pair cited for the same concepts only counts when the labelled products can also be verified. The first six rows partition all positive labels.

| Evidence | Pairs |
|---|---:|
| Ruling cites both labelled products | 72 |
| Different citation, both labelled products verified separately | 216 |
| RxCUI mapping conflict | 38 |
| Unavailable or ambiguous marketed pair | 5 |
| Current records lack a shared AB subgroup | 0 |
| Mapped pair with another rule | 11 |
| Both labelled products supported | 288 |

### Product selection required (`U5`)

Each row counts positive labels for one ordered RxCUI pair. The rule counts are candidate product pairs for a single lookup. The last column gives one example per rule and presentation. These examples cannot settle the entire query.

| RxCUIs | Labels | Candidate pairs by rule | Example FDA product IDs |
|---|---:|---|---|
| `1091172` / `1091170` | 1 | `A1` × 4, `B2` × 1 | `A1` NDA021121/004 and ANDA076772/002<br>`B2` NDA021121/004 and NDA216117/002 |
| `308977` / `200133` | 1 | `A1` × 2, `B2` × 1 | `A1` NDA020712/001 and ANDA076697/002<br>`B2` NDA020712/001 and NDA021710/002 |
| `404742` / `388311` | 1 | `A1` × 2, `B2` × 1 | `A1` NDA020712/003 and ANDA076697/001<br>`B2` NDA020712/003 and NDA021710/001 |
| `643173` / `643105` | 1 | `A1` × 8, `B2` × 1 | `A1` NDA021986/001 and ANDA211094/001<br>`B2` NDA021986/001 and NDA216099/001 |
| `643175` / `643107` | 1 | `A1` × 8, `B2` × 1 | `A1` NDA021986/002 and ANDA211094/002<br>`B2` NDA021986/002 and NDA216099/002 |
| `724598` / `197444` | 1 | `A1` × 7, `B2` × 1 | `A1` NDA017555/003 and ANDA073589/001<br>`B2` NDA017555/003 and NDA214869/001 |
| `799830` / `799047` | 1 | `A1` × 8, `B2` × 1 | `A1` NDA021986/004 and ANDA211094/005<br>`B2` NDA021986/004 and NDA216099/005 |
| `830847` / `830845` | 1 | `A1` × 8, `B3` × 6 | `A1` NDA020062/002 and ANDA074752/001<br>`B3` NDA020062/002 and ANDA074943/002 |
| `830863` / `830861` | 1 | `A1` × 8, `B3` × 6 | `A1` NDA020062/001 and ANDA074752/002<br>`B3` NDA020062/001 and ANDA074943/003 |
| `854256` / `854255` | 1 | `A1` × 2, `A2` × 5 | `A2` NDA020164/001 and ANDA076684/001<br>`A2` NDA020164/002 and ANDA076684/002<br>`A2` NDA020164/003 and ANDA076684/003<br>`A2` NDA020164/004 and ANDA076684/004<br>`A2` NDA020164/005 and ANDA076684/005<br>`A1` NDA020164/009 and ANDA208600/001 |
| `856462` / `856460` | 1 | `A1` × 4, `B1` × 6 | `A1` NDA018553/003 and ANDA078494/003<br>`B1` NDA018553/003 and NDA021438/002 |
| `856571` / `856569` | 1 | `A1` × 4, `B1` × 6 | `A1` NDA018553/002 and ANDA078494/002<br>`B1` NDA018553/002 and NDA021438/001 |

### Negative labels by difficulty

Precision and recall below describe concept results. Each stratum uses the same positive set. Unresolved positives count as misses. Unresolved negatives are excluded from specificity and shown separately.

| Negative stratum | Definition | n | Unresolved | False positives | Specificity | Precision | Recall | F1 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| **Hard** | same WHO ATC level-4 subgroup, different active ingredient | 230 | 7 | 0 | 100.0% | 1.000 | 0.883 | 0.938 |
| **Medium** | Morgan/Tanimoto >= 0.70, not therapeutically equivalent | 36 | 4 | 0 | 100.0% | 1.000 | 0.883 | 0.938 |
| **Easy** | random pairing | 223 | 94 | 0 | 100.0% | 1.000 | 0.883 | 0.938 |

- **Hard** — `B7` 4, `C2` 219, `U1` 3, `U4` 4
- **Medium** — `B7` 7, `C1` 2, `C2` 16, `D1` 7, `U1` 3, `U4` 1
- **Easy** — `D1` 129, `U1` 64, `U2` 30

### Structural similarity in the medium tier

The frozen labels record Tanimoto scores to four decimal places. A value of 1.0000 cannot establish ingredient identity or therapeutic equivalence.

| Recorded Tanimoto score | Pairs |
|---|---:|
| 1.0000 | 10 |
| 0.90 to below 1.00 | 0 |
| 0.80 to below 0.90 | 11 |
| 0.70 to below 0.80 | 15 |

- `1.0000` HALOPERIDOL vs HALOPERIDOL LACTATE
- `1.0000` PROCHLORPERAZINE vs PROCHLORPERAZINE MALEATE
- `1.0000` PROCHLORPERAZINE EDISYLATE vs PROCHLORPERAZINE MALEATE
- `1.0000` ACALABRUTINIB vs ACALABRUTINIB MALEATE
- `1.0000` LEVOMILNACIPRAN HYDROCHLORIDE vs MILNACIPRAN HYDROCHLORIDE

## 4. End-to-end product matching

This check starts with the originator RxCUI and uses the directly mapped FDA product as the comparison baseline. A conflicting query stays in the denominator and receives no candidate. When a TE code and pricing unit match, verified pharmacy acquisition costs determine the order. Otherwise the check uses FDA product IDs. A correct result must match the ingredient, form, route, strength and AB subgroup.

| Metric | Value |
|---|---:|
| Originators evaluated | 337 |
| Unavailable or ambiguous marketed query, excluded | 5 |
| Ranked by verified acquisition cost | 114 |
| Query conflicts counted as misses | 25 |
| Top-1 is a true AB-equivalent | 306 |
| **Top-1 accuracy** | **90.8%** |
| No candidate returned | 31 |

<details><summary>Sample results</summary>

| Query | Top-1 | Correct |
|---|---|---|
| RELPAX | ELETRIPTAN HYDROBROMIDE | yes |
| BYSTOLIC | NEBIVOLOL HYDROCHLORIDE | yes |
| COREG | CARVEDILOL | yes |
| REGLAN | METOCLOPRAMIDE HYDROCHLORIDE | yes |
| AFINITOR DISPERZ | EVEROLIMUS | yes |
| ARAVA | LEFLUNOMIDE | yes |
| LATUDA | LURASIDONE HYDROCHLORIDE | yes |
| NEURONTIN | GABAPENTIN | yes |
| COREG CR | CARVEDILOL PHOSPHATE | yes |
| CARDIZEM CD | CARTIA XT | yes |
| LEXAPRO | ESCITALOPRAM OXALATE | yes |
| FOSAMAX | ALENDRONATE SODIUM | yes |

</details>

## 5. What this evaluation does not establish

1. The source records and labels overlap. Apparent agreement cannot establish independent predictive accuracy.
2. Initial sampling required mappable RxCUIs. A frozen label can later point to another strength or an unavailable product. The product checks above retain these gaps.
3. Dose form, route, active ingredients, fill volume and TE subgroup all matter. A missing or ambiguous mapping can leave a relationship undetermined.
4. The medium tier depends on the fingerprint settings and similarity threshold. A shared fingerprint cannot establish a regulatory relationship.
5. The pair manifest identifies the evaluation labels. Source releases can change even when that manifest stays the same.
