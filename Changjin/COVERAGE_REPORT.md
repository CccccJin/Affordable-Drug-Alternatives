# Drug Substitutability — Data Coverage Report

Generated 2026-12-12 by `python substitutability.py coverage`.

This report states what the substitutability module can and cannot adjudicate, and why. Percentages that look alarming in isolation are decomposed against the denominator that actually matters.

## 1. Source inventory

| Source | File | Records | Notes |
|---|---|---:|---|
| FDA Orange Book | `products.txt` | 49,166 | marketed + discontinued drug products |
| FDA Orange Book | `patent.txt` | 22,833 | listed patents, used to explain absent generics |
| FDA Orange Book | `exclusivity.txt` | 2,480 | marketing exclusivity periods |
| openFDA NDC Directory | `drug-ndc-0001-of-0001.json` | 138,921 | export 2026-12-11; the RXCUI↔application bridge |
| FDA Purple Book | `purplebook.csv` | 2,256 | licensed biologics |
| RxNorm | RxNav REST API | on demand | local UMLS `.RRF` release used instead when present |
| WHO ATC | via RxNorm `SAB='ATC'` | on demand | level-5 substance codes |

> **RxNorm caveat.** `RXNCONSO.RRF`/`RXNREL.RRF` sit behind a UMLS/UTS login, so the default backend is the public RxNav REST API, which exposes the same concepts, relationships and ATC codes without an account. Dropping a UMLS release into `subst_data/cache/rxnorm/` switches the module to the offline files automatically — no code change.

## 2. Identifier mapping coverage (RXCUI ↔ Application Number ↔ NDC)

The Orange Book carries **no NDC** and openFDA carries **no TE code**, so every verdict has to cross this bridge:

```
RXCUI --(openFDA openfda.rxcui)--> NDC --(application_number)--> ANDA/NDA/BLA
                                                                    |
                                            Orange Book products.txt / Purple Book
```

### 2.1 Where RXCUIs land

| Step | Count | Share | Meaning |
|---|---:|---:|---|
| RXCUIs reachable from openFDA | 16,633 | 100.0% |  |
| …that carry an FDA application number | 13,262 | 79.7% |  |
| …that reach an Orange Book product | 10,812 | 65.0% |  |
| …that reach a Purple Book product | 2,376 | 14.3% |  |
| **mapping failures** (no route to an application) | 3,371 | 20.3% | RXCUI present in openFDA but no route to an FDA application |

**Mapping failure rate: 20.3%** (3,371 of 16,633 RXCUIs).

Those failures are not random — they are product classes that have no FDA application by definition:

| Marketing category of the unmappable NDC | Distinct RXCUIs |
|---|---:|
| OTC MONOGRAPH DRUG | 2,981 |
| UNAPPROVED DRUG OTHER | 560 |
| OTC MONOGRAPH FINAL | 91 |
| OTC MONOGRAPH NOT FINAL | 63 |
| UNAPPROVED DRUG FOR USE IN DRUG SHORTAGE | 32 |
| UNAPPROVED MEDICAL GAS | 16 |
| EMERGENCY USE AUTHORIZATION | 5 |
| ANDA | 2 |

OTC monograph drugs, homeopathic and unapproved listings and bulk ingredients are outside the Orange Book by design, so no therapeutic-equivalence verdict is available for them. What the module answers instead depends on the other source: where WHO has classified the substance it still compares by class, returning **C** when the classes relate and **D** when they do not; where WHO has not, the pair is not adjudicated at all and the verdict is a grade **U** rule naming the missing source.

### 2.2 Where NDC records lose the join

| Failure mode | Count | Share of NDC records |
|---|---:|---:|
| no `application_number` | 74,991 | 54.0% |
| no `openfda.rxcui` | 54,679 | 39.4% |
| `product_ndc` could not be canonicalised | 0 | 0.0% |

Retained **135,452** distinct 9-digit codes. Excluded **1,033** codes with conflicting listings. Multiple listings for one code can contribute different package numbers.

### 2.3 Coverage seen from the Orange Book side

| Orange Book applications | Count | Share |
|---|---:|---:|
| total distinct applications | 27,568 | 100% |
| linked to at least one RXCUI | 11,699 | 42.4% |
| **not** linked to any RXCUI | 15,869 | 57.6% |
| — of which have no marketed (RX) product at all | 13,622 | 85.8% of unlinked |
| — of which do have a marketed product (**genuine gap**) | 2,247 | 14.2% of unlinked |

So the headline 57.6% unlinked is mostly withdrawn products that no longer have an NDC listing. The genuine gap — applications with a marketed product but no RXCUI edge — is **2,247 applications, 8.2% of the Orange Book**.

Purple Book: 513 of 865 BLAs (59.3%) link to at least one RXCUI.

## 3. Therapeutic-equivalence (TE) code coverage

**This is the section the grading depends on.** A grade **A** verdict requires an `AB*` code on both products; without a TE code the best available answer is grade **B**.

Across all **49,166** Orange Book products: **22,138 carry a TE code (45.0%)** and **27,028 do not (55.0%)**.

That raw number overstates the problem. Broken out:

| Marketing status | Application | Has TE | Missing TE | % missing | Expected? |
|---|---|---:|---:|---:|---|
| RX | ANDA | 19,739 | 470 | 2.3% | **No — this is the real gap** |
| RX | NDA | 2,399 | 2,364 | 49.6% | Yes — a single-source brand with no generic gets no TE code |
| DISCN | ANDA | 0 | 17,425 | 100.0% | Yes — FDA does not rate discontinued products |
| DISCN | NDA | 0 | 5,980 | 100.0% | Yes — FDA does not rate discontinued products |
| OTC | ANDA | 0 | 573 | 100.0% | Yes — TE codes apply to prescription products |
| OTC | NDA | 0 | 216 | 100.0% | Yes — TE codes apply to prescription products |

### 3.1 The denominator that matters

A TE code only means anything where more than one applicant markets the same ingredient, dosage form, route and strength. Restricting to those **active multi-source groups**:

| Metric | Value |
|---|---:|
| active (RX) equivalence groups | 6,158 |
| — single-source (no TE code possible) | 2,573 |
| — multi-source (TE code expected) | 3,585 |
| products inside multi-source groups | 22,374 |
| **of those, missing a TE code** | **334** |
| **effective TE coverage** | **98.5%** |

**Headline: 1.5% of products that should carry a TE code are missing one.** The 55.0% figure above is dominated by discontinued and single-source products, for which FDA assigns no rating by design.

### 3.2 TE code distribution

| Code | Products | Grade it drives |
|---|---:|---|
| `AB` | 15,081 | A (rule A1) |
| `AP` | 3,834 | A (rule A2) |
| `AA` | 1,045 | A (rule A2) |
| `AB1` | 730 | A (rule A1) |
| `AT` | 523 | A (rule A2) |
| `AB2` | 436 | A (rule A1) |
| `AB3` | 250 | A (rule A1) |
| `AN` | 132 | A (rule A2) |
| `AB4` | 102 | A (rule A1) |
| `AO` | 74 | A (rule A2) |
| `AP1` | 68 | A (rule A2) |
| `BX` | 49 | B (rule B1) |
| `AT1` | 46 | A (rule A2) |
| `AP2` | 38 | A (rule A2) |

Equivalence-bearing codes: **22,391**; non-equivalence `B*` codes: **58** (0.3% of rated products).

### 3.3 Reference-listed-drug subgroups (the `AB1`/`AB2` trap)

**65** active multi-source groups are split across more than one numbered `AB<n>` subgroup. Within those groups, two `AB`-rated products are **not** interchangeable unless their subgroup codes intersect — `AB1` and `AB2` denote different reference-listed drugs.

Worked examples from the current data:

| Ingredient | Dosage form / route | Strength | Coexisting codes |
|---|---|---|---|
| ALBUTEROL SULFATE | AEROSOL, METERED;INHALATION | EQ 0.09MG BASE/INH | `AB2,AB1,AB3` |
| AMPHETAMINE ASPARTATE; AMPHETAMINE SULFATE;  | CAPSULE, EXTENDED RELEASE;ORAL | 6.25MG;6.25MG;6.25MG;6.25MG | `AB1,AB2` |
| BUPROPION HYDROCHLORIDE | TABLET, EXTENDED RELEASE;ORAL | 150MG | `AB3,AB2,AB1` |

The module compares TE codes by **set intersection**, so these resolve to grade **B** (rule `B3`), not grade A.

## 4. Biologics coverage (Purple Book)

| Licence type | Products | Share | Grade it drives |
|---|---:|---:|---|
| `351(a)` reference biologic | 2,005 | 88.9% | reference side of the comparison |
| `351(k) Biosimilar` | 98 | 4.3% | **B** (rule `B4`) — prescriber required |
| `351(k) Interchangeable` | 153 | 6.8% | **A** (rule `A3`) — pharmacy substitution |

251 products name a reference product, which is what the 351(k) branch matches on. Interchangeability is determined **only against the reference product**: two follow-on biologics of the same reference get grade **B** (rule `B5`) even when each is individually interchangeable.

## 5. End-to-end adjudicability

| Capability | Distinct RXCUIs | Share of mapped |
|---|---:|---:|
| reach an Orange Book product | 10,812 | 65.0% |
| reach a product carrying **any** TE code | 6,307 | 37.9% |
| reach an `AB*`-rated product (grade **A** possible) | 4,570 | 27.5% |
| reach a Purple Book biologic | 2,376 | 14.3% |

An RXCUI outside these sets is not a silent failure. Where ATC relates the substances the module returns grade **C**; where nothing does, it returns a grade **U** rule naming the source that is missing -- `U1` when the FDA listings describe the concept but WHO has not classified it, `U2` when none of these sources describes it at all. Neither is a **D**, which would assert that the pair was checked and found unrelated. The specific reason is recorded in the evidence chain.

## 6. Pharmacy acquisition cost coverage (CMS NADAC)

> NADAC estimates what pharmacies pay to acquire a drug, based on a CMS invoice survey. It is NOT the patient's out-of-pocket cost, not a copay, not a cash price, and not a reimbursement rate.

The annual file contains **1,479,271** rows across weekly surveys. Only the survey dated **2026-12-09** contributes amounts. It contains **30,136** distinct package NDCs after validation.

| Classification | NDCs | Share |
|---|---:|---:|
| `G` — generic | 27,792 | 92.2% |
| `B` — brand | 2,219 | 7.4% |
| `B-ANDA` — brand marketed under an ANDA | 88 | 0.3% |
| `B-BIO` — biologic | 37 | 0.1% |

### 6.1 Join hit rate against the layer-2 NDC mapping

This first table measures 9-digit product-code overlap. An application hit alone cannot establish a TE rating or a comparable amount.

| Join step | NDCs | Hit rate |
|---|---:|---:|
| NADAC NDC found in the openFDA NDC directory | 18,922 | 94.2% |
| …and reaching an RXCUI | 18,364 | 91.4% |
| …and reaching an Orange Book product | 16,912 | 84.2% |
| **no match** in openFDA | 1,172 | 5.8% |

Of 20,094 distinct 9-digit NADAC codes, 94.2% reach the directory.

**26,200 of 30,136** 11-digit package NDCs (86.9%) match a non-sample openFDA package in its listing window on the survey date. The application, active ingredient, brand, dosage form, route, strength and pricing unit still need verification before a product can carry an amount.

Verified acquisition costs cover 7,302 of 24,972 marketed Orange Book RX products. The seven most frequent routes are shown below.

| Route | Marketed products | Verified amount | No verified amount |
|---|---:|---:|---:|
| Oral | 17,272 | 7,236 (41.9%) | 58.1% |
| Injection | 2,968 | 0 (0.0%) | 100.0% |
| Intravenous | 1,517 | 0 (0.0%) | 100.0% |
| Topical | 864 | 0 (0.0%) | 100.0% |
| Ophthalmic | 409 | 0 (0.0%) | 100.0% |
| Subcutaneous | 355 | 12 (3.4%) | 96.6% |
| Transdermal | 271 | 0 (0.0%) | 100.0% |

Gaps include missing surveys, unmatched presentations and ambiguous mappings. Products with multiple active ingredients are excluded from these amounts. A comparison also requires two compatible products with verified amounts.

### 6.2 Unit normalisation

NADAC reports pharmacy acquisition costs per pricing unit. Amounts with different units cannot be subtracted.

| Pricing unit | NDCs | Meaning |
|---|---:|---|
| `EA` | 24,650 | one tablet, capsule, vial or device |
| `ML` | 3,829 | one millilitre of a liquid |
| `GM` | 1,657 | one gram of a cream, gel or ointment |

`price_compare.py` reports per-unit acquisition costs for selected packages. A per-mg figure is omitted when the labelled strength cannot be converted safely.

## 7. Known limitations

1. **ATC level-5 vs level-4.** The brief asked for grade C on *"same ATC level 5, different ingredient"*. A level-5 ATC code names one chemical substance, so two products sharing it differ only as salts, esters or isomers — that case is implemented as rule `C1`. The broader therapeutic-interchange case (atorvastatin vs simvastatin, both `C10AA`) sits one level up and is implemented as rule `C2`. Both are reported separately so neither is conflated with the other.
2. **NDC join granularity.** Product mapping uses the 9-digit labeler and product code. Acquisition costs require the full 11-digit package code.
3. **Strength parsing.** A matching mass alone may be insufficient. The adjudicator checks the original Orange Book strength, form and route and checks explicit RxNorm fill volumes when provided.
4. **State law is out of scope.** Grade A reflects the *federal* determination. Actual pharmacy substitution is governed by state statute, which the module does not model.
5. **openFDA `openfda.rxcui` is SPL-derived.** It is a labelling-level annotation, so a listing can name several RXCUIs. Strength is therefore pinned from RxNorm's `SCDC` rather than from the NDC listing wherever RxNorm provides it.
