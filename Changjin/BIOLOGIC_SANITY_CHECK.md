# Biologic Sanity Check — Purple Book

Generated 2026-12-12 by `python price_compare.py biologic-sanity`.

Each BLA and product number is checked against the original FDA licence, named reference, and presentation. Each quoted package must also match NADAC, its unit, effective date, and both sides of the calculation.

> **NADAC estimates what pharmacies pay to acquire a drug, based on a CMS invoice survey. It is NOT the patient's out-of-pocket cost, not a copay, not a cash price, and not a reimbursement rate.**

## Automated checks

- families exported: **22**
- products: **293**
- families with a computable switch: **2**
- disagreements with source records: **0**

No disagreements found in the fields checked.

## Matched presentations

Each rule applies only to the named reference and follow-on.

| Molecule | Reference | NADAC $/unit | Follow-on | NADAC $/unit | Unit | Strength | Device | Reduction | Rule | B5 applies |
|---|---|---:|---|---:|---|---|---|---:|:-:|:-:|
| USTEKINUMAB | Stelara | 29,792.79 | Yesintek | 2,903.40 | ML | 90MG/ML | Pre-Filled Syringe | 90.3% | A3 | yes |
| DENOSUMAB | Prolia | 1,863.33 | Bildyos | 812.73 | ML | 60MG/ML | Pre-Filled Syringe | 56.4% | A3 | yes |

## What 'B5 applies' means

B5 applies to distinct follow-on licences of one reference. FDA has made no interchangeability finding between the follow-ons.

## Limits

This checks source consistency. It does not measure clinical outcomes. NADAC covers a subset of packages. Missing amounts and ambiguous package links are omitted from differences.
