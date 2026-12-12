# Pharmacy acquisition cost checks for Orange Book products

Generated 2026-12-12 by `python price_compare.py sanity`.

> NADAC estimates what pharmacies pay to acquire a drug, based on a CMS invoice survey. It is NOT the patient's out-of-pocket cost, not a copay, not a cash price, and not a reimbursement rate.

**23 queries · 16 comparable pairs · 0 flagged for review · 7 without a comparison.**

For each query the comparison needs an unambiguous brand baseline, matching ingredient, form, route and strength, a shared FDA TE code, and packages with the same NADAC pricing unit. A higher generic amount triggers manual review. Direction alone cannot verify a match.

## Comparable pairs

Amounts are USD per indicated pricing unit. Change is from the brand to the lowest verified generic acquisition cost for this query. Each NDC is followed by its effective date.

| Brand (RxCUI) | Generic | Rule · code | Unit | Brand NADAC | Generic NADAC | Change | Brand product · NDC | Generic product · NDC |
|---|---|---|---|---:|---:|---|---|---|
| Lipitor 40 MG (617320) | atorvastatin | A1 · AB | EA | 19.12280 | 0.03668 | 99.8% lower | NDA020702/003 · 58151015777 (2026-11-18) | ANDA209288/003 · 67877051305 (2026-11-18) |
| Zoloft 50 MG (208161) | sertraline | A1 · AB | EA | 14.90174 | 0.03551 | 99.8% lower | NDA019839/001 · 58151057588 (2026-11-18) | ANDA214790/002 · 31722014605 (2026-11-18) |
| Lamictal 25 MG (105019) | lamotrigine | A1 · AB | EA | 10.28067 | 0.02727 | 99.7% lower | NDA020241/005 · 00173063302 (2026-11-18) | ANDA090607/001 · 62332003731 (2026-11-18) |
| Lexapro 5 MG (404408) | escitalopram | A1 · AB | EA | 14.74325 | 0.04407 | 99.7% lower | NDA021323/001 · 00456200501 (2026-01-02) | ANDA078604/001 · 69097084705 (2026-11-18) |
| Crestor 5 MG (859426) | rosuvastatin | A1 · AB | EA | 8.80488 | 0.02901 | 99.7% lower | NDA021366/002 · 00310756090 (2026-11-18) | ANDA206465/001 · 67877043990 (2026-11-18) |
| Zyprexa 5 MG (153046) | olanzapine | A1 · AB | EA | 16.62300 | 0.08767 | 99.5% lower | NDA020592/002 · 61269063130 (2026-11-18) | ANDA090798/002 · 60505311100 (2026-11-18) |
| Lyrica 25 MG (607026) | pregabalin | A1 · AB | EA | 9.67305 | 0.04563 | 99.5% lower | NDA021446/001 · 58151023677 (2026-11-18) | ANDA203459/001 · 62332011990 (2026-11-18) |
| Singulair 10 MG (153892) | montelukast | A1 · AB | EA | 9.21036 | 0.04307 | 99.5% lower | NDA020829/002 · 78206017201 (2026-11-18) | ANDA205683/001 · 69367028705 (2026-11-18) |
| Abilify 5 MG (404602) | aripiprazole | A1 · AB | EA | 18.69900 | 0.12248 | 99.3% lower | NDA021436/005 · 59148000713 (2026-11-18) | ANDA206174/002 · 27241005203 (2026-11-18) |
| Plavix 75 MG (213169) | clopidogrel | A1 · AB | EA | 8.20854 | 0.04584 | 99.4% lower | NDA020839/001 · 00024117190 (2026-11-18) | ANDA076273/001 · 55111019605 (2026-11-18) |
| Imitrex 100 MG (284460) | sumatriptan | A1 · AB | EA | 72.35800 | 0.42289 | 99.4% lower | NDA020132/001 · 00173073701 (2026-11-18) | ANDA076847/003 · 55111029309 (2026-11-18) |
| Cozaar 25 MG (979487) | losartan | A1 · AB | EA | 3.37322 | 0.02229 | 99.3% lower | NDA020386/001 · 78206012101 (2026-11-18) | ANDA090544/001 · 11788010010 (2026-11-18) |
| Fosamax 70 MG (904433) | alendronate | A1 · AB | EA | 38.63450 | 0.25630 | 99.3% lower | NDA020560/005 · 78206013501 (2026-11-18) | ANDA090124/003 · 16714063301 (2026-11-18) |
| Diovan 80 MG (351761) | valsartan | A1 · AB | EA | 9.33318 | 0.07955 | 99.1% lower | NDA021283/001 · 00078035834 (2026-11-18) | ANDA091367/002 · 62332004571 (2026-11-18) |
| Synthroid 0.3 MG (966218) | levothyroxine | A1 · AB1, AB2 | EA | 1.65596 | 0.11511 | 93.0% lower | NDA021402/011 · 00074714919 (2026-11-18) | ANDA212399/012 · 16729045815 (2026-11-18) |
| Concerta 18 MG ER (1091157) | methylphenidate ER | A1 · AB | EA | 12.32367 | 0.60378 | 95.1% lower | NDA021121/001 · 50458058501 (2026-11-18) | ANDA076772/001 · 62037072501 (2026-11-18) |

## No comparable pair

An unavailable amount can reflect limited mapping or coverage. It does not show that a product has been withdrawn.

- **Viagra 50 MG** (RxCUI 213270) — no unambiguous brand package with a verified NADAC amount
- **Ambien 5 MG** (RxCUI 854878) — no unambiguous brand package with a verified NADAC amount
- **Neurontin 600 MG** (RxCUI 261280) — no unique marketed product group resolved
- **Seroquel 25 MG** (RxCUI 153638) — no unambiguous brand package with a verified NADAC amount
- **Celebrex 50 MG** (RxCUI 686381) — no unambiguous brand package with a verified NADAC amount
- **Aricept 23 MG** (RxCUI 1100187) — no unambiguous brand package with a verified NADAC amount
- **Nexium 5 MG susp.** (RxCUI 1297763) — no unique marketed product group resolved

## Separate Medicare Part D spending context

Part D spending per dosage unit is aggregated by name across strengths. The Part D rows may cover a different period and mix of products. The ratios cannot validate an individual NDC or predict an out-of-pocket amount.

| Drug | NADAC $/unit | Part D $/unit | Part D ÷ NADAC |
|---|---:|---:|---:|
| Lipitor 40 MG (brand) | 19.1228 | 15.7092 | 0.82× |
| Zoloft 50 MG (brand) | 14.9017 | 13.8124 | 0.93× |
| Lamictal 25 MG (brand) | 10.2807 | 11.4257 | 1.11× |
| Lexapro 5 MG (brand) | 14.7432 | 14.0436 | 0.95× |
| Crestor 5 MG (brand) | 8.8049 | 8.7928 | 1.00× |
| Zyprexa 5 MG (brand) | 16.6230 | 29.0272 | 1.75× |
| Lyrica 25 MG (brand) | 9.6730 | 9.6691 | 1.00× |
| Singulair 10 MG (brand) | 9.2104 | 8.3437 | 0.91× |
| Abilify 5 MG (brand) | 18.6990 | 22.5266 | 1.20× |
| Plavix 75 MG (brand) | 8.2085 | 7.8697 | 0.96× |
| Imitrex 100 MG (brand) | 72.3580 | 169.5642 | 2.34× |
| Cozaar 25 MG (brand) | 3.3732 | 4.5280 | 1.34× |
| Fosamax 70 MG (brand) | 38.6345 | 34.2201 | 0.89× |
| Diovan 80 MG (brand) | 9.3332 | 9.7221 | 1.04× |
| Synthroid 0.3 MG (brand) | 1.6560 | 0.9878 | 0.60× |
| Concerta 18 MG ER (brand) | 12.3237 | 13.5338 | 1.10× |
| **Median (brand, n=16)** | | | **1.00×** |
| atorvastatin (generic) | 0.0367 | 0.1463 | 3.99× |
| lamotrigine (generic) | 0.0273 | 0.1711 | 6.27× |
| escitalopram (generic) | 0.0441 | 0.1926 | 4.37× |
| rosuvastatin (generic) | 0.0290 | 0.1877 | 6.47× |
| olanzapine (generic) | 0.0877 | 0.6689 | 7.63× |
| pregabalin (generic) | 0.0456 | 0.3073 | 6.74× |
| montelukast (generic) | 0.0431 | 0.1702 | 3.95× |
| aripiprazole (generic) | 0.1225 | 1.5266 | 12.46× |
| clopidogrel (generic) | 0.0458 | 0.1769 | 3.86× |
| sumatriptan (generic) | 0.4229 | 4.0728 | 9.63× |
| losartan (generic) | 0.0223 | 0.1415 | 6.35× |
| alendronate (generic) | 0.2563 | 0.8522 | 3.32× |
| valsartan (generic) | 0.0795 | 0.3559 | 4.47× |
| levothyroxine (generic) | 0.1151 | 0.3696 | 3.21× |
| **Median (generic, n=14)** | | | **5.37×** |

## Manual verification

1. Run `python price_compare.py compare <rxcui>` to inspect the candidates and selected records.
2. Check both application and product numbers in [Orange Book products.txt](https://www.fda.gov/drugs/drug-approvals-and-databases/orange-book-data-files).
3. Look up each NDC, effective date and pricing unit in the same [CMS NADAC weekly file](https://www.medicaid.gov/medicaid/prescription-drugs/retail-price-survey).

These figures describe a point in time. They cannot establish course duration, the suitability of treatment, or how much a patient will pay.
