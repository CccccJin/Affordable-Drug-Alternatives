# Regulatory Substitutability · Data coverage

Generated 2026-12-12 by `python substitutability.py coverage`.

This report counts the underlying records and mappings before a product comparison. The website publishes a narrower selection of groups. A link to an FDA application alone cannot identify a dose, a package or a rule for a specific pair.

## 1. Source inventory

| Source | File | Records | Notes |
|---|---|---:|---|
| FDA Orange Book | `products.txt` | 49,166 | marketed + discontinued drug products |
| FDA Orange Book | `patent.txt` | 22,833 | patent listings for specific products |
| FDA Orange Book | `exclusivity.txt` | 2,480 | exclusivity listings for specific products |
| openFDA NDC Directory | `drug-ndc-0001-of-0001.json` | 138,921 | export 2026-12-11 · links RxCUI to application number |
| FDA Purple Book | `purplebook.csv` | 2,256 | licensed biologics |
| RxNorm | RxNav REST API | on demand | local UMLS `.RRF` release used instead when present |
| WHO ATC | via RxNorm `SAB='ATC'` | on demand | level-5 substance codes |

> **RxNorm caveat.** `RXNCONSO.RRF`/`RXNREL.RRF` sit behind a UMLS/UTS login, so the default backend is the public RxNav REST API, which exposes the same concepts, relationships and ATC codes without an account. Dropping a UMLS release into `subst_data/cache/rxnorm/` switches the module to the offline files automatically — no code change.

## 2. Identifier mapping coverage (RXCUI ↔ Application Number ↔ NDC)

The NDC Directory can connect a concept to an application. This diagram shows one source of candidate products.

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

**3,371 of 16,633 RXCUIs (20.3%)** lack an application link.

The following categories have listings without an application number. A single RxCUI can appear in several categories and may also have a linked listing.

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

A missing application link leaves FDA product identity unverified. Where available, ATC codes provide a separate classification comparison.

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

**2,247 applications (8.2% of all Orange Book applications)** have a marketed prescription product but no RxCUI link in this mapping. No reason for a missing link is inferred.

In the Purple Book, 513 of 865 BLAs (59.3%) link to at least one RXCUI.

## 3. Therapeutic-equivalence (TE) code coverage

For matched prescription products, `A1` requires a shared AB code including any numeric suffix. `A2` covers supported formulation-specific codes. An absent rating can lead to `B2`. See the [FDA Orange Book preface](https://www.fda.gov/drugs/development-approval-process-drugs/orange-book-preface).

Across all **49,166** Orange Book products, **22,138 carry a TE code (45.0%)** and **27,028 do not (55.0%)**.

| Marketing status | Application | Has TE | Missing TE | % missing |
|---|---|---:|---:|---:|
| RX | ANDA | 19,739 | 470 | 2.3% |
| RX | NDA | 2,399 | 2,364 | 49.6% |
| DISCN | ANDA | 0 | 17,425 | 100.0% |
| DISCN | NDA | 0 | 5,980 | 100.0% |
| OTC | ANDA | 0 | 573 | 100.0% |
| OTC | NDA | 0 | 216 | 100.0% |

### 3.1 Prescription products with the same presentation

Count distinct FDA applications for each combination of ingredient, dosage form, route and strength. The grouping removes only the specific Federal Register footnote documented in the FDA preface. Products in a group may lack a shared TE code.

| Metric | Value |
|---|---:|
| Distinct RX presentations | 6,109 |
| Presentations with one application | 2,517 |
| Presentations with multiple applications | 3,592 |
| Products in groups with multiple applications | 22,430 |
| Of these, products missing a TE code | 334 |
| Of these, share with a TE code | 98.5% |

### 3.2 TE code distribution

A product with multiple codes contributes once to each code below. A potential rule still requires a second product and a presentation check.

| All marketing statuses | Count |
|---|---:|
| Distinct products carrying a TE code | 22,138 |
| Individual code assignments | 22,449 |

| Code | Products | Potential rule |
|---|---:|---|
| `AB` | 15,081 | `A1` |
| `AP` | 3,834 | `A2` |
| `AA` | 1,045 | `A2` |
| `AB1` | 730 | `A1` |
| `AT` | 523 | `A2` |
| `AB2` | 436 | `A1` |
| `AB3` | 250 | `A1` |
| `AN` | 132 | `A2` |
| `AB4` | 102 | `A1` |
| `AO` | 74 | `A2` |
| `AP1` | 68 | Not evaluated |
| `BX` | 49 | `B1` |
| `AT1` | 46 | Not evaluated |
| `AP2` | 38 | Not evaluated |
| `AT2` | 21 | Not evaluated |
| `AT3` | 9 | Not evaluated |
| `BP` | 5 | `B1` |
| `AP3` | 2 | Not evaluated |
| `BD` | 2 | `B1` |
| `BC` | 1 | `B1` |
| `BS` | 1 | `B1` |

### 3.3 Numbered AB subgroups

**65** presentations with multiple applications carry more than one numbered AB code. `AB1` and `AB2` alone do not establish a shared subgroup. The comparison uses the intersection of both complete code sets. Disjoint sets of supported codes lead to `B3`.

| Ingredient | Dosage form / route | Strength | Codes present |
|---|---|---|---|
| ALBUTEROL SULFATE | AEROSOL, METERED / INHALATION | `EQ 0.09MG BASE/INH` | `AB1, AB2, AB3` |
| AMPHETAMINE ASPARTATE; AMPHETAMINE SULFATE; DEXTROAMPHETAMINE SACCHARATE; DEXTROAMPHETAMINE SULFATE | CAPSULE, EXTENDED RELEASE / ORAL | `6.25MG;6.25MG;6.25MG;6.25MG` | `AB1, AB2` |
| BUPROPION HYDROCHLORIDE | TABLET, EXTENDED RELEASE / ORAL | `150MG` | `AB1, AB2, AB3` |

## 4. Biologics coverage (Purple Book)

| Licence type | Products | Share | Potential rule |
|---|---:|---:|---|
| `351(a)` reference biologic | 2,005 | 88.9% | reference side of the comparison |
| `351(k) Biosimilar` | 98 | 4.3% | `B4` against its reference |
| `351(k) Interchangeable` | 153 | 6.8% | `A3` against its reference |

251 products name a reference. Each follow-on product is evaluated against its own reference. Comparing two follow-ons of that reference yields `B5`. When specific presentations cannot be verified, `U3` retains the license relationship for review.

## 5. Identifier coverage before product checks

| Application link | Distinct RXCUIs | Share of RxCUIs in the directory |
|---|---:|---:|
| reach an Orange Book product | 10,812 | 65.0% |
| reach a product carrying **any** TE code | 6,307 | 37.9% |
| reach an `AB*`-rated product | 4,570 | 27.5% |
| reach a Purple Book biologic | 2,376 | 14.3% |

These counts measure mappings, before checking the exact product pair. A missing identifier (`U0`), a missing ATC mapping (`U1`) or no FDA or ATC mapping (`U2`) may prevent adjudication. `U3` marks an unverified biologic presentation. `U4` records insufficient product or ingredient identity despite classification information. `U5` requires selection of specific Orange Book products when candidate findings or presentations differ. Each gap is reported separately from an established `D1` or `D2` finding.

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

1. **ATC levels.** The [WHO classification guide](https://www.who.int/tools/atc-ddd-toolkit/atc-classification) describes how products are classified. `C1` requires compatible fifth-level codes, a shared base ingredient and distinct precise ingredients. `C2` marks different ingredients in a shared fourth-level subgroup. A classification alone cannot establish substitution.
2. **NDC join granularity.** Product mapping uses the 9-digit labeler and product code. Acquisition costs require the full 11-digit package code.
3. **Strength parsing.** A matching mass alone may be insufficient. The adjudicator checks the original Orange Book strength, form and route and checks explicit RxNorm fill volumes when provided.
4. **Prescription review.** The project does not assess individual prescriptions or local dispensing requirements. Consult a pharmacist or prescriber.
5. **openFDA `openfda.rxcui` is SPL-derived.** It is a labelling-level annotation, so a listing can name several RXCUIs. Strength is therefore pinned from RxNorm's `SCDC` rather than from the NDC listing wherever RxNorm provides it.
