# Affordable Drug Alternatives

[Open the website](https://cccccjin.github.io/Affordable-Drug-Alternatives/) · [Use and test the frontend](Changjin/frontend/README.md) · [Rebuild the data](Changjin/README.md#regulatory-data-release)

Start with the record you have.

| Task | Example | What to check |
|---|---|---|
| Look up a name and strength | [Lipitor 20 mg](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?drug=Lipitor%2020%20mg) | Check the full Orange Book code, application and product number. Open a pair to see the evidence. |
| Look up a package | [NDC 78206015201](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?drug=78206015201) | Check the selected package, unit and effective date before comparing. |
| Review a biologic | [Humira 40 mg/0.4 mL](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?drug=Humira%2040%20mg%2F0.4%20mL) | Check the named reference product, strength, route and device. |
| Browse a chemical subgroup | [ATC C10AA](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?view=atc&drug=C10AA) | Class membership alone cannot establish equivalence. |
| Recheck records | [Batch review](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?view=review) | Compare up to 200 public FDA product IDs with an earlier download on your device. Keep patient information out of the tool. |
| Explore ChEMBL | [Structure search](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/search) | Inspect a structure match and its fingerprint similarity. FDA evidence is a separate lookup. |

[CMS NADAC](https://www.medicaid.gov/medicaid/prescription-drugs/retail-price-survey) estimates US pharmacy acquisition costs. Your out-of-pocket cost may differ. The site is for research and source verification. Ask a pharmacist or prescriber before changing treatment.

See the [domain glossary](CONTEXT.md), [release checks and limitations](docs/research/2026-12-12-quality.md), [regression report](docs/research/2026-12-12-regression.md) and [MedGemma 2 assessment](docs/research/medgemma-2.md).

## Archived comparative studies

The original project studies below use historical estimates, different cost definitions and separate clinical assumptions. They are retained for research history. The website does not use them to determine FDA relationships, recommend treatment or calculate patient expenses.

<details>
<summary>🧠 <strong>Treatment-Resistant Depression (TRD):</strong> Esketamine vs. Ketamine</strong></summary>

### Esketamine (Spravato®) vs. Ketamine (IV Infusion)

> **Condition Context:** Treatment-Resistant Depression (TRD) affects patients who have not responded to at least two different antidepressant trials. In the U.S., this represents an estimated **30-40%** of the general MDD population.

#### 💰 Cost Comparison (United States)

| Therapy | Details | Induction Cost (USD) | Estimated Annual Cost (USD)* |
| :--- | :--- | ---: | ---: |
| **Esketamine** | `Spravato®` nasal spray | ~ $4,720 – $7,080 | **~$20,000 – $30,000** |
| **Ketamine** | Racemic, IV Infusion (Cash-pay) | ~ $2,100 – $6,000 | **~$5,600 – $16,000** |

*<small>Note: Annual cost is estimated based on a standard treatment protocol, including an initial induction phase followed by a full year of maintenance sessions (approx. 34 sessions/year for Spravato® and 16 sessions/year for IV Ketamine).</small>*

#### 📊 Epidemiological Data & Visualizations

<p align="center">
  <strong>Annual Cost Comparison: Esketamine vs. IV Ketamine</strong><br>
  <img src="https://github.com/user-attachments/assets/700f5f30-ecaa-4265-910e-afee107310ae" width="600">
</p>
<div align="center">
  <strong>Global Depression Prevalence</strong><br>
  <img width="100%" alt="Global Depression Prevalence Map from OECD" src="https://github.com/user-attachments/assets/67d15ec9-062d-423a-947e-6d6e097c61ca" />
  <br>
  <em><small>Source: <a href="https://www.oecd.org/en/topics/mental-health.html">OECD Mental Health Data</a></small></em>
</div>

</details>

---

<details>
<summary>💪 <strong>Multiple Sclerosis (MS):</strong> Ocrelizumab vs. Rituximab</strong></summary>

### Ocrelizumab (Ocrevus®) vs. Rituximab (Biosimilars)

* **Ocrelizumab Brand:** `Ocrevus®`
* **Rituximab Biosimilar Brands Include:** `Truxima®`, `Ruxience®`, `Riabni™`, `Hanlikang®`, `Delituo®`

> **Condition Context:** Relapsing-Remitting MS (RRMS) is the most common form, accounting for about **85%** of diagnoses in the US. Primary Progressive MS (PPMS) is less common, affecting **10-15%** of patients.

#### 💰 Annual Cost Comparison by Region (All Figures in USD)

| Region / Payer | Ocrelizumab Cost (USD) | Rituximab Biosimilar Cost (USD) | Notes |
| :--- | :--- | :--- | :--- |
| **United States (Medicare)** | `~$69,949` | `~$11,759` | Based on Average Sales Price (ASP).<br>Significant savings with biosimilar. |
| **United States (Medicaid Net)**| `~$47,671` | `~$5,893` | Net price after mandatory rebates.<br>Highest percentage savings. |
| **Sweden** | `~$12,400` | `~$2,400` | Based on estimated national tender prices.<br>Rituximab is the far cheaper off-label option. |
| **United Kingdom** | `~$12,700` | `~$3,500` | Ocrelizumab cost is net price after NHS discount.<br>Rituximab cost is for off-label MS use. |

#### 📊 Epidemiological Data & Visualizations

<p align="center">
  <strong>Annual Cost Comparison: Ocrelizumab vs. Rituximab Biosimilar (US)</strong><br>
  <img width="559" alt="Cost comparison chart for Ocrevus and Rituximab" src="https://github.com/user-attachments/assets/6033094b-b1fd-4975-be2f-9622752ac757" />
</p>

<div align="center">
  <strong>Global Number of People with MS (Prevalence)</strong><br>
  <img width="894" alt="Global MS Prevalence Map from Atlas of MS" src="https://github.com/user-attachments/assets/34194f4b-802e-4cca-9755-39381ca1ed8e" />
  <br>
  <em><small>Source: <a href="https://www.atlasofms.org/map/global/epidemiology">Atlas of MS - Epidemiology</a></small></em>
</div>

</details> 

---

<details>
<summary> 🦠 <strong> COVID-19:</strong> Molnupiravir vs. Fluvoxamine</strong></summary>

### Molnupiravir (Lagevrio®) vs. Fluvoxamine

* **Molnupiravir Brand:** `Lagevrio®`
* **Fluvoxamine Brands:** Primarily available as a generic drug. A common brand name is `Luvox®`.

> **Condition Context:** These oral medications are used for the early treatment of mild-to-moderate COVID-19 in non-hospitalized adults who are at high risk for progression to severe disease. The goal is to prevent hospitalization and death.

#### 💰 Cost per Treatment Course Comparison (All Figures in USD)

| Drug | Region | Estimated Cost per Course (USD) | Notes |
| :--- | :--- | ---: | :--- |
| **Molnupiravir**<br>(Lagevrio®) | **United States** | `~$700` | Based on initial US government procurement price. |
| | **United Kingdom/EU** | `~$300 - $500` | Price reflects national negotiations and procurements. |
| | **LMICs (via MPP)** | `~$20 - $40` | Generic versions available via the Medicines Patent Pool license. |
| **Fluvoxamine**<br>(Generic) | **Global** | `~$10 - $30` | Mature, widely available generic drug.<br>Used off-label for COVID-19. |

#### 📊 Epidemiological Data & Visualizations

<div align="center">
  <strong>Global COVID-19 Epidemiological Trends</strong><br>
  <img width="1284" alt="WHO COVID-19 Dashboard showing global cases" src="https://github.com/user-attachments/assets/518d2254-3c27-49ae-ae71-c53c9c4831c8" />
  <br>
  <em><small>Source: <a href="https://data.who.int/dashboards/covid19/cases?n=c">WHO COVID-19 Dashboard</a></small></em>
</div>

> **Methodological Note:** For acute infectious diseases such as COVID-19, market size assessment is critically dependent on **incidence** (the rate of new cases) over **prevalence**, as incidence directly reflects the flow of new patients requiring therapy. In the current era, official case counts are significant undercounts due to reduced routine testing, making them unreliable for direct analysis. A robust estimation must therefore leverage epidemiological models that integrate more reliable data streams, such as hospitalization rates and wastewater surveillance. Given the inherent uncertainties, the market potential should be presented as a **scenario-based forecast** (e.g., low, medium, high) rather than a single, definitive point estimate.
</details>

---

<details>
<summary>🧬 <strong>Cushing's Disease:</strong> Korlym vs. Mifepristone</strong></summary>

### Korlym (mifepristone) vs. Generic Mifepristone

* **Korlym® Brand:** A specialty, high-cost formulation of `mifepristone`.
* **Generic Mifepristone:** The same active ingredient, widely known for its use in medical abortion (`Mifeprex®` was the original brand), and available as a low-cost generic.

> **Condition Context:** Cushing's disease is a rare endocrine disorder caused by prolonged exposure to high levels of the hormone cortisol. Korlym is specifically approved to control hyperglycemia (high blood sugar) in adult patients with Cushing's who are not candidates for surgery or have failed prior surgery.

#### 💰 Annual Cost Comparison (United States)

| Therapy | Details | Estimated Annual Cost (USD) | Notes |
| :--- | :--- | ---: | :--- |
| **Korlym®** | Specialty brand for Cushing's | **`~$200,000 - $500,000+`** | An ultra-orphan drug with extremely high pricing, dependent on dosing. |
| **Mifepristone** | Generic version | **`~$3,000 - $10,000`** | Cost is for daily, off-label use for Cushing's, calculated from the low price of generic tablets. A stark contrast to the branded version. |

#### 📊 Epidemiological Data & Visualizations

## Market Comparison: Korlym® vs. Generic Mifepristone

| Comparison Metric | Korlym® (for Cushing's Disease) | Generic Mifepristone (Primarily for Medical Abortion) |
| :--- | :---: | :---: |
| **Primary Indication** | To control hyperglycemia in patients with Cushing's syndrome (a rare disease). | Medical termination of early pregnancy. |
| **Patient Population Size** | **Very Small**. A few thousand patients treated annually in the U.S. | **Very Large**. Hundreds of thousands of users annually in the U.S. |
| **Pricing Strategy** | **Ultra-High Price**. Leverages its "Orphan Drug" status for premium pricing. | **Low Price**. Priced competitively as a generic drug. |
| **Market Size Driver** | **Price** | **Volume** |

---

### Chart 1: Estimated Market Size (USD)
*Data Source: [DelveInsight Cushing's Disease Market Report](https://www.delveinsight.com/report-store/cushings-disease-market)*

![Estimated Annual Market Size](https://github.com/user-attachments/assets/b365448c-8507-4518-8c14-a036ac450b6b)
***Caption***: *This chart illustrates the estimated annual cost and market size for Cushing's Disease treatments.*

### Chart 2: Prevalence Comparison
*Data Source: [DelveInsight Cushing's Disease Market Report](https://www.delveinsight.com/report-store/cushings-disease-market)*

![US vs EU Prevalence Comparison](https://github.com/user-attachments/assets/677a5ba6-cb6e-4b4e-b265-f8e3a8a3936c)
***Caption***: *A comparison of diagnosed Cushing's Disease cases in the US vs. the EU4 & UK, broken down by gender (2024 data).*

</details>

---

<details>
<summary>⚕️ <strong>Nephropathic Cystinosis:</strong> Procysbi vs. Cystagon</strong></summary>

### Procysbi (cysteamine) vs. Cystagon (cysteamine)

* **Active Ingredient:** Both drugs are different formulations of `cysteamine bitartrate`.
* **Key Difference:** `Procysbi®` is a delayed-release formulation dosed every 12 hours. `Cystagon®` is an older, immediate-release formulation dosed every 6 hours.

> **Condition Context:** Nephropathic cystinosis is a rare, inherited metabolic disorder where the amino acid cystine accumulates in cells, causing widespread tissue and organ damage, particularly to the kidneys and eyes. Cysteamine therapy helps to deplete these toxic cystine levels.

#### 💰 Annual Cost Comparison (United States)

| Therapy | Details | Estimated Annual Cost (USD) | Notes |
| :--- | :--- | ---: | :--- |
| **Procysbi®** | Delayed-Release (12-hr dosing) | **`~$300,000 - $900,000+`** | Priced at a significant premium for the quality-of-life benefit of not requiring middle-of-the-night dosing. Cost is highly weight-dependent. |
| **Cystagon®** | Immediate-Release (6-hr dosing) | **`~$50,000 - $150,000`** | The older standard of care. While still expensive as an orphan drug, it is far less costly than the newer formulation. |

## 📊 Epidemiological Data & Visualizations

<table align="center" border="0" cellpadding="0" cellspacing="0" style="border: none;">
  <tr>
    <td style="border: none; text-align: center;">
      <img src="https://github.com/user-attachments/assets/99f1b22a-93f2-483a-a9bb-20876b92f2c0" alt="Chart comparing the market size of Tepezza, Krystexxa, and Uplizna in 2023" style="max-width: 80%; height: auto;">
    </td>
  </tr>
</table>

*<small><strong>Source:</strong> According to the <a href="https://investors.amgen.com/static-files/95644920-150e-471b-99ee-4facd7c4e1ac">Amgen 2023 Annual Report</a>, the company completed its acquisition of Horizon Therapeutics, the developer of Procysbi, in October 2023.</small>*
> **Note:** Cystagon's market share is continuously shrinking due to patient conversion to its successor, Procysbi, leaving it to serve a niche population with access challenges and an estimated market size in the tens of millions.


<table align="center" border="0" cellpadding="0" cellspacing="0" style="border: none;">
  <tr>
    <td style="border: none; text-align: center;">
      <img src="https://github.com/user-attachments/assets/17084129-3e75-4572-a099-82c336d36501" alt="Chart comparing the annual incidence of Nephropathic Cystinosis in Europe and the US" style="max-width: 60%; height: auto;">
    </td>
  </tr>
</table>

*Data extracted from: [Orphanet Epidemiology Data](https://sciences.orphadata.com/epidemiology/)*

</details>

---

<details>
<summary>🔬 <strong>MS & Rheumatic Disorders:</strong> H.P. Acthar Gel vs. Corticosteroids</summary>

### H.P. Acthar® Gel (ACTH) vs. Synthetic Corticosteroids

* **H.P. Acthar® Gel:** A purified preparation of `adrenocorticotropic hormone (ACTH)`, a biologic with a controversial pricing history.
* **Corticosteroids:** Generic, synthetic steroid hormones like `prednisone` (oral) or `methylprednisolone` (IV).

> **Condition Context:** Both are used to treat acute exacerbations (flares or relapses) in MS and some rheumatic disorders by powerfully reducing inflammation. Synthetic corticosteroids are the standard first-line therapy. Acthar Gel is typically reserved for patients who cannot tolerate or do not respond to high-dose steroids.

#### 💰 Cost per Treatment Course Comparison (All Figures in USD)

| Therapy | Details | Estimated Cost per Course (USD) | Notes |
| :--- | :--- | ---: | :--- |
| **H.P. Acthar® Gel** | ACTH biologic | **`~$45,000 - $200,000+`** | One of the most expensive drugs in the US by vial cost (~$45k). A full course of treatment is extremely costly. |
| **Corticosteroids** | Generic (e.g., IV Solu-Medrol) | **`~$500 - $2,000`** | Includes the cost of the generic drug and infusion services. Represents the inexpensive standard of care. |

#### 📊 Epidemiological Data & Visualizations

<div align="center">
  <img src="https://github.com/user-attachments/assets/878d1418-4a7e-46a7-be9a-76a93d4212e6" alt="Bar chart comparing the annual market size of H.P. Acthar Gel vs. Synthetic Corticosteroids" width="70%">
  <br>
  <em><small>Source: <a href="https://ir.mallinckrodt.com/node/31401/pdf">Mallinckrodt plc FY 2024 Financial Results</a>. Corticosteroid market is an estimation.</small></em>
</div>

> **Methodological Note:** The estimated annual market size for synthetic corticosteroids in treating MS flares, ranging from $128 million to $510 million, is calculated by multiplying the U.S. RRMS patient population (~850,000) by an average annual relapse rate (~0.3) and a per-treatment course cost of $500-$2,000.

<br>

<div align="center">
  <img src="https://github.com/user-attachments/assets/d46ccc93-e202-483b-90ea-c288ee520346" alt="Grouped bar chart comparing the annual incidence of MS and Rheumatic Disorders in the US vs. Global" width="80%">
</div>

> **Data Sources:**
> * **MS Data:** Based on analysis from [Wallin, M. T., et al. (2019), *Neurology*](https://pubmed.ncbi.nlm.nih.gov/30770430/).
> * **Rheumatic Disorders (RA) Data:** Based on data from the CDC and [Myasoedova, E., et al. (2010), *Arthritis & Rheumatism*](https://pubmed.ncbi.nlm.nih.gov/20191579/).

*<small>Note: The Y-axis uses a logarithmic scale to visualize data spanning multiple orders of magnitude.</small>*

</details>

---

<details>
<summary>🔄 <strong>Urea Cycle Disorders:</strong> Ravicti® vs. ATX-018</summary>

## 🔬 Comparative Analysis: Ravicti® vs. ATX-018 for Urea Cycle Disorders

This document outlines a comparison between **Ravicti® (glycerol phenylbutyrate)**, an established nitrogen-scavenging agent, and **ATX-018**, an investigational mRNA therapeutic for the treatment of **Urea Cycle Disorders (UCDs)**. UCDs are a group of rare genetic diseases that cause life-threateningly high ammonia levels in the blood (hyperammonemia). While Ravicti® helps manage the symptoms by providing an alternative pathway to remove ammonia, ATX-018 is designed to correct the underlying genetic cause.

---

### Mechanism of Action

| Therapy | Type | How It Works |
| :--- | :--- | :--- |
| **Ravicti®** | Nitrogen Scavenger | Provides an alternative metabolic pathway for the body to excrete nitrogen, effectively removing toxic ammonia. It manages symptoms rather than curing the disease. |
| **ATX-018** | mRNA Therapy (Investigational) | Delivers messenger RNA (mRNA) to the patient's liver, enabling the cells to produce the correct, functional enzyme they are genetically missing. Aims to restore normal urea cycle function. |

---

### 💰 Annual Treatment Cost Comparison

The cost landscape for UCD therapies shows a significant price difference between the older generic standard of care and newer, branded options. The cost of a potential gene-based therapy like ATX-018 is expected to be exceptionally high.

| Therapy | Details | Estimated Annual Cost (USD) | Notes |
| :--- | :--- | :--- | :--- |
| **ATX-018** | Investigational mRNA Therapy | **N/A** | In clinical development. As a potential one-time or infrequent gene-based therapy, it is expected to have an extremely high upfront cost if approved. |
| **Ravicti®** | Branded Nitrogen Scavenger | **~$500,000 - $800,000+** | The advanced, branded standard of care. Represents a very high, lifelong medication cost. |
| **Sodium Phenylbutyrate** | Generic Nitrogen Scavenger | **~$100,000 - $250,000** | The older generic standard. Significantly cheaper but associated with a high pill burden and poor palatability. |

---

### 📊 Epidemiology & Market Context

#### Market Size Analysis

The market for UCD treatments is dominated by high-cost therapies, with significant potential for new entrants that can address the underlying cause of the disease.

![UCD Market Size](https://github.com/user-attachments/assets/e851a92f-bf00-48bb-a251-efdea2fd8405)


* **Ravicti® (Current Market):** The global market for Ravicti® was approximately **$600 million** in 2023. This reflects its value as a leading single-product therapy.
* **ATX-018 (Potential Market):** As an investigational drug, its potential market is the entire UCD treatment space, which was estimated at **$1.33 billion** in 2024. This represents the total market new therapies can compete for.

*Sources: [Transparency Market Research](https://www.transparencymarketresearch.com/urea-cycle-disorder-treatment-market.html), [Dataintelo](https://dataintelo.com/report/global-ravicti-market)*

#### Prevalence & Subtypes

Urea Cycle Disorders (UCDs) have an estimated incidence of 1 in 8,500 births. However, this figure is considered an underestimate, as many cases may go undiagnosed [1].

Ornithine Transcarbamylase Deficiency (OTCD) is the most common subtype. A literature review of pregnancies in women with UCDs reported the following distribution of cases [2]:

* **Ornithine Transcarbamylase Deficiency (OTCD):** 59.6%
* **Argininosuccinate Synthetase Deficiency (ASSD):** 25.0%
* **Carbamoyl Phosphate Synthetase I Deficiency (CPSD):** 9.6%
* **Argininosuccinate Lyase Deficiency (ASLD):** 5.8%

---

### References

1.  National Urea Cycle Disorders Foundation. (n.d.). *What is a UCD?* Retrieved from https://nucdf.org/about-ucd/what-is-a-ucd/
2.  Stepien, K. M., Langendonk, J. G., Dao, M., et al. (2024). *The management and clinical outcomes of pregnancies in women with urea cycle disorders: A review of the literature and results of an international survey*. Journal of Inherited Metabolic Disease, 47(6), 1239-1259. https://doi.org/10.1002/jimd.12695

</details>

---

<details>
<summary>🫁 <strong>Non-Small Cell Lung Cancer:</strong> Standard-Dose vs. Low-Dose Pembrolizumab</summary>

## 💊 Pembrolizumab: Standard vs. Low-Dose Regimens

* **Standard-Dose Pembrolizumab:** An `anti-PD-1 monoclonal antibody` administered at the FDA-approved fixed dose, such as **400 mg every 6 weeks**.
* **Low-Dose Pembrolizumab:** An evidence-driven, dose-optimization strategy using a reduced amount of the same `anti-PD-1 monoclonal antibody`, such as **200 mg every 6 weeks**.

> ### 🏥 Clinical Context: Treating Non-Small Cell Lung Cancer (NSCLC)
> Both regimens are for the treatment of `Non-Small Cell Lung Cancer (NSCLC)`, where Pembrolizumab is a foundational immunotherapy. It is a first-line standard of care, particularly for patients whose tumors express the PD-L1 biomarker. The standard dose is the approved, widely adopted regimen. Low-dose strategies are being actively investigated based on clinical data suggesting that PD-1 receptors can be fully saturated at lower concentrations, potentially offering similar efficacy with significant cost reductions and a lower risk of toxicity.

---

### 💰 Annual Cost Comparison by Region (All Figures in USD)

*Comparison based on a standard-dose of `400 mg every 6 weeks` versus a hypothetical low-dose of `200 mg every 6 weeks`.*

| Region | Standard-Dose Cost (USD) | Low-Dose Cost (USD) | Notes |
| :--- | :---: | :---: | :--- |
| **United States** | **`~$191,000 - $205,000`** | **`~$95,500 - $102,500`** | Represents one of the highest global list prices. |
| **Canada** | **`~$112,000`** | **`~$56,000`** | Based on national health system pricing and review. |
| **United Kingdom** | **`~$115,000`** | **`~$57,500`** | Net price after National Health Service (NHS) discounts. |
| **Germany** | **`~$89,000`** | **`~$44,500`** | Price reflects national negotiation outcomes. |
| **Japan** | **`~$44,000`** | **`~$22,000`** | Represents one of the lower prices among developed nations. |

*<small>Note: Costs are estimates based on publicly available list prices and pharmacoeconomic data, not net transaction prices. Actual costs vary by country, payer, and negotiated discounts.</small>*

---
### 📊 Epidemiological Landscape & NSCLC Estimates

#### Global Cancer Incidence
Lung cancer is the leading cancer by incidence globally, highlighting its significant public health burden.**Global Cancer Incidence Ranking: Top 15 Cancers in 2022:**

<img width="4880" alt="Global Cancer Incidence Ranking" src="https://github.com/user-attachments/assets/759440c3-bfaa-47f7-a923-6c59942b11cc" />

<small>Source: [IARC GLOBOCAN 2022](https://gco.iarc.who.int/today/en/dataviz/bars?mode=cancer&key=total&group_populations=1&types=0&sort_by=value1&populations=900&multiple_populations=0&values_position=out&cancers_h=15)</small>

#### Lung Cancer Incidence in Key Countries
The following chart details the absolute numbers of new lung cancer cases in 2022 across selected developed nations.

<img width="4880" alt="Lung Cancer Incidence by Country" src="https://github.com/user-attachments/assets/7f097871-340d-491b-891c-6148ff8e98f9" />

<small>Source: [IARC GLOBOCAN 2022](https://gco.iarc.who.int/today/en/dataviz/bars?mode=cancer&key=total&group_populations=1&types=0&sort_by=value1&populations=900&multiple_populations=0&values_position=out&cancers_h=15)</small>

#### Estimating the Non-Small Cell Lung Cancer (NSCLC) Burden
General lung cancer statistics include both small cell (SCLC) and non-small cell (NSCLC) types. Based on data from the American Cancer Society, **NSCLC accounts for approximately 80% to 87% of all lung cancers cited from** **[American Cancer Society](https://www.cancer.org/cancer/types/lung-cancer/about/key-statistics.html)**. By applying this ratio to the total incidence, we can estimate the number of new NSCLC cases.

**Estimated New NSCLC Cases in 2022**
<table>
  <tr>
    <td><img width="514" alt="NSCLC Case Estimates Table" src="https://github.com/user-attachments/assets/9c79f6c1-ad90-4924-bd04-759d3db7b2fc" /></td>
    <td><img width="539" alt="NSCLC Case Estimates Bar Chart" src="https://github.com/user-attachments/assets/276dc0db-4e73-4cc4-82a4-3881f9954673" /></td>
  </tr>
</table>

*<small><b>Disclaimer:</b> Figures are estimates based on the methodology described. Actual case numbers may vary.</small>*
</details>

---

<details>
<summary>💉 <strong>Paroxysmal Nocturnal Hemoglobinuria:</strong> Ravulizumab IV vs. Subcutaneous</summary>

### Ravulizumab IV vs. Subcutaneous Administration

* **Intravenous (IV) Ravulizumab:** A long-acting `C5 complement inhibitor` administered by a healthcare professional every 8 weeks.
* **Subcutaneous (SC) Ravulizumab:** The same `C5 complement inhibitor` formulated for weekly self-administration at home using an on-body delivery device.

> **Condition Context:** Both formulations are used for the long-term treatment of `Paroxysmal Nocturnal Hemoglobinuria (PNH)` to prevent hemolysis (red blood cell destruction). The standard IV infusion requires patients to visit a clinic every two months. The subcutaneous option offers greater convenience and autonomy by allowing patients to treat themselves at home, which improves patient-friendliness. A study in the [*British Journal of Clinical Pharmacology*](https://doi.org/10.1111/bcp.15602) found that dose reductions of up to 64% are possible while maintaining therapeutic exposure. The study also notes that the subcutaneous administration is non-inferior to the intravenous formulation in efficacy.

#### 💰 Annual Treatment Cost Comparison (All Figures in USD)

| Therapy | Details | Estimated Annual Cost (USD) | Notes |
| :--- | :--- | ---: | :--- |
| **IV Ravulizumab** | `Intravenous Infusion` every 8 weeks | **`~ $500,000+`** | Represents the standard of care. Cost is based on the high list price of the drug and includes administration/infusion service fees. |
| **SC Ravulizumab** | `Subcutaneous Injection` every week | **`~ $500,000+`** | Drug acquisition cost is comparable to the IV version annually. Reduces costs associated with clinic visits and infusion services but adds costs for the delivery device. |

### Key Driver: Product Differentiation
> In a market with multiple competing drugs of similar efficacy, a more convenient method of administration is a core differentiating factor and provides a significant competitive advantage.

### Epidemiological Data: A Look at the U.S.
According to a report by the U.S. Census Bureau, the epidemiological data for PNH in the United States is as follows[1]:

* **Prevalence:** Approximately **12 to 13 cases** per million people.
* **Incidence:** An estimated **5.7 cases** per million person-years.

### 📊 Market Size & Growth
The following data outlines the financial outlook for the global PNH treatment market[1]:

* 💰 **Current Market Value (2023):** `$3.9 Billion`
* 📈 **Projected Market Value (2032):** `$10.1 Billion`
* 🚀 **Compound Annual Growth Rate (CAGR):** `11.2%`
* 🗓️ **Forecast Period:** `2024 – 2032`


*<small><b>[1]:<b> Data cited from the Global Market Insights industry analysis report: [Paroxysmal Nocturnal Hemoglobinuria (PNH) Treatment Market](https://www.gminsights.com/industry-analysis/paroxysmal-nocturnal-hemoglobinuria-treatment-market)


</details>

---

<details>
<summary>🩸 <strong>Blood Cancers:</strong> Standard CAR-T vs. Low-Cost "In-House" CAR-T</summary>

### Standard CAR-T vs. Low-Cost "In-House" CAR-T

* **Standard CAR-T (Kymriah®, Yescarta®):** Patient T-cells are collected, frozen, and shipped to a centralized corporate lab for genetic engineering (`viral vector` based). The process takes several weeks.
* **Low-Cost "In-House" CAR-T:** Patient T-cells are engineered on-site at the hospital's lab (`non-viral vector` or simplified viral methods), often in a "closed system." The process can be completed in a few days.

> **Condition Context:** Both models produce `Chimeric Antigen Receptor (CAR) T-cells` to treat aggressive blood cancers like `Multiple Myeloma`, `Non-Hodgkin's Lymphoma`, and `Acute Lymphoblastic Leukemia`. Standard CAR-T is the established, FDA-approved method but suffers from extremely high costs and long production times. As highlighted in the [*MIT Technology Review*](https://www.technologyreview.com/2024/04/12/1091161/car-t-cancer-therapy-treatment-expense/), the "in-house" or "point-of-care" model aims to solve these issues, making CAR-T therapy faster, radically cheaper, and more accessible to patients.

#### 💰 Cost per Treatment Course Comparison (All Figures in USD)

| Region/Country | Standard CAR-T (Kymriah®, Yescarta®) | Low-Cost "In-House" CAR-T (Estimated) | Key Considerations |
| :--- | :--- | :--- | :--- |
| **USA** | ~ $370,000 - $530,000+ | Significantly lower than commercial prices, but specific data varies by institution. | As the main market for commercial CAR-T, the US has the highest prices, which do not include additional medical costs such as hospitalization and management of side effects. |
| **Europe** | Prices vary by country due to national health insurance negotiations, generally slightly lower than in the US. | Academic centers are actively developing to significantly reduce costs. | The bargaining power of national health systems with pharmaceutical companies is key to price differences. |
| **China** | ~ $150,000 - $180,000 (RMB 1.2 - 1.29 million) | Costs for some clinical trials or local production may be lower. | Several CAR-T products are already on the market domestically, and competition has led to prices lower than in Europe and the US, but they are still considered "sky-high" drugs. |
| **India** | N/A (Commercial products are not yet widely available) | ~ $30,000 - $40,000 | The indigenously developed NexCAR19 shows a very competitive price, aiming to improve accessibility for patients in low and middle-income countries. |

## 📊 Epidemiological Data & Visualizations

This section presents a comparative analysis of the incidence rates for several types of cancer across the globe, focusing on major economies.

---

### Multiple Myeloma

Below are visualizations of the global incidence of Multiple Myeloma. The primary visual is a bar chart comparing rates among major economies, followed by a global heatmap of the Age-Standardized Rate (ASR).

**Comparison of Major Economies (Multiple Myeloma)**
![Bar chart comparing the incidence rates of Multiple Myeloma in major economies](https://github.com/user-attachments/assets/7b45de54-9074-4ce2-8b28-b3264f34a707)

**Global Heatmap (ASR)**
![Global heatmap showing the Age-Standardized Incidence Rate for Multiple Myeloma in 2022](https://github.com/user-attachments/assets/78515b48-ed6f-4282-a7af-a64b77c18cfc)

---

### Non-Hodgkin Lymphoma

This section visualizes the global incidence of Non-Hodgkin Lymphoma, led by a detailed bar chart and supplemented by a world heatmap.

**Comparison of Major Economies (Non-Hodgkin Lymphoma)**
![Bar chart comparing the incidence rates of Non-Hodgkin Lymphoma in major economies](https://github.com/user-attachments/assets/7ee9c3af-3590-4a5b-a31e-afd65389c1c1)

**Global Heatmap (ASR)**
![Global heatmap showing the Age-Standardized Incidence Rate for Non-Hodgkin Lymphoma in 2022](https://github.com/user-attachments/assets/d7e8a1d4-83d2-44d3-9372-b5a764a97ae8)

---

### Leukemia

This section visualizes the global incidence of Leukemia, with the primary focus on the bar chart comparison, followed by the global heatmap.

**Comparison of Major Economies (Leukemia)**
![Bar chart comparing the incidence rates of Leukemia in major economies](https://github.com/user-attachments/assets/6afa6f12-a427-4c19-adc2-cc0376b2d464)

**Global Heatmap (ASR)**
![Global heatmap showing the Age-Standardized Incidence Rate for Leukemia in 2022](https://github.com/user-attachments/assets/259994a6-ce77-4880-8275-f12d94b443bf)

---

**Data Source**

All data and original visualizations are from the **IARC Global Cancer Observatory**. For more details, please visit:
[https://gco.iarc.who.int/today/en/dataviz/maps-heatmap](https://gco.iarc.who.int/today/en/dataviz/maps-heatmap?mode=population&cancers=39)
</details>
