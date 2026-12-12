export interface SearchRequest {
  smiles: string;
  /** Explicit SMILES input must never fall back to an unrelated name. */
  structureOnly?: boolean;
  threshold?: number;
  metric?: string;
  enable_post_processing?: boolean;
  filters?: PropertyFilters;
  max_results?: number;
}

/** Resolve a name or ChEMBL ID without first interpreting it as SMILES. */
export type NamedSearchRequest = Omit<SearchRequest, 'smiles' | 'structureOnly'> & { name: string };

export interface SearchResponse {
  count: number;
  results: Compound[];
  post_processed?: PostProcessingResult;
  /**
   * Highest Tanimoto seen anywhere in the corpus, including below the
   * threshold. Lets an empty result set report how close the nearest miss was
   * instead of just saying nothing matched. Optional: the FastAPI backend does
   * not compute it, only the static build does.
   */
  best_similarity?: number;
  /** Threshold the results were filtered at, for the same reason. */
  threshold?: number;
}

export interface ResolveRequest {
  name: string;
}

export interface ResolveResponse {
  name: string;
  smiles: string;
  chembl_id: string;
}

export interface PropertyCalculationRequest {
  smiles: string;
}

export interface CalculatedProperties {
  mw: number | null;           // Molecular weight
  logp: number | null;         // LogP (octanol-water partition coefficient)
  hbd: number | null;          // Hydrogen bond donors
  hba: number | null;          // Hydrogen bond acceptors
  psa: number | null;          // Polar surface area
  rtb: number | null;          // Rotatable bonds
  heavy_atoms: number | null;  // Number of heavy atoms
  aromatic_rings: number | null; // Number of aromatic rings
}

export interface Compound {
  chembl_id: string;
  /** How the row relates to the input, independently of its fingerprint score. */
  query_match?: 'record' | 'smiles';
  pref_name?: string | null;
  smiles: string;
  similarity: number;
  molecular_weight?: number | null;
  logp?: number | null;
  polar_surface_area?: number | null;
  h_bond_donors?: number | null;
  h_bond_acceptors?: number | null;
  rotatable_bonds?: number | null;
  aromatic_rings?: number | null;
  heavy_atoms?: number | null;
  cns_mpo?: number | null;
}

export interface PostProcessingResult {
  ranked_candidates: Compound[];
  filtered_out: Array<{
    chembl_id: string;
    smiles: string;
    reason: string;
  }>;
  clusters: Array<{
    cluster_id: number;
    centroid: string;
    members: string[];
    similarity_threshold: number;
  }>;
  recommendations: Array<{
    chembl_id: string;
    reason: string;
    score: number;
  }>;
}

export interface PropertyFilters {
  molWeightMin?: number;
  molWeightMax?: number;
  logpMin?: number;
  logpMax?: number;
  hbdMin?: number;
  hbdMax?: number;
  hbaMin?: number;
  hbaMax?: number;
  psaMin?: number;
  psaMax?: number;
  rtbMin?: number;
  rtbMax?: number;
}

// --- Substitutability (FDA Orange Book + CMS NADAC) -------------------------
// The wire format in public/data/substitutability.json uses short keys because
// they are roughly a third of the payload. They are expanded at the parse
// boundary in substitutabilityApi.ts, so components never see them.

export interface ReleaseInfo {
  snapshot?: string;
  sources?: Record<string, { date: string; retrieved: string; sha256: string }>;
  rules?: Record<string, RuleEntry>;
  costDisclaimer?: string;
}

export interface NadacPackage {
  ndc: string;
  effectiveDate: string;
  acquisitionCost: number;
  pricingUnit: string;
}

export interface ProductEvidence {
  /** Other verified NDCs for this specific application and product number. */
  otherPackages?: NadacPackage[];
  productNumber?: string;
  ndc?: string | null;
  effectiveDate?: string | null;
}

export interface PricedMember extends ProductEvidence {
  /** Original products.txt Strength field when an administrative note follows the dose. */
  sourceStrength?: string;
  applicationNumber: string;   // e.g. "NDA020702"
  tradeName: string;
  applicant: string;
  teCode: string;              // Orange Book therapeutic-equivalence code
  isBrand: boolean;            // from NADAC's own classification, not appl_type
  /**
   * What a pharmacy pays a wholesaler to acquire the drug -- not a copay, a
   * cash price or a reimbursement rate (`CONTEXT.md`). Null when CMS surveys
   * no product.
   */
  acquisitionCost: number | null;
  pricingUnit: string | null;  // "EA" | "ML" | "GM"
}

export interface EquivalenceGroup {
  sharedCode?: string;
  rule?: string;
  ingredient: string;
  dosageForm: string;
  route: string;
  strength: string;
  memberCount: number;
  savingPercent: number | null; // null when no priced brand exists
  /**
   * The pricing unit the saving was computed in. $/EA and $/ML do not compare,
   * so a percentage with no unit behind it cannot be checked.
   */
  savingPricingUnit: string | null;
  members: PricedMember[];
}

export interface SubstitutabilityMeta extends ReleaseInfo {
  orangeBook: string;
  nadacWeek: string;
  openFdaNdc: string;
  generated: string;
  costBasis: string;           // which money this payload holds, for a caller
  coverage: {
    // An Equivalence Group is not a Biologic Family or an ATC Class; these
    // counts describe different memberships and may not be added together.
    groups: number;
    // Optional because a payload predating the contract step counted this
    // under `with_savings` and carries neither name after parsing. The static
    // assets are unhashed, so that payload can arrive beside this code; the
    // type says so, and the compiler makes every reader handle it.
    withAcquisitionCostSaving?: number;
    packages?: number;
    members: number;
  };
}

export interface SubstitutabilityData {
  meta: SubstitutabilityMeta;
  groups: EquivalenceGroup[];
  nameIndex: Record<string, number[]>;
}

export type SubstitutabilityResult =
  | { status: 'loading' }
  | { status: 'found'; groups: EquivalenceGroup[]; meta: SubstitutabilityMeta }
  | { status: 'no-coverage'; reason: string }
  | { status: 'error'; message: string };

// --- Purple Book biologics -------------------------------------------------
// Kept separate from EquivalenceGroup rather than folded into it: a biologic
// family's members do not share one grade, and its prices are only comparable
// within a pricing unit, so the two shapes genuinely differ.

export interface BiologicMember extends ProductEvidence {
  device?: string;
  blaNumber: string;
  applicationNumber: string;
  tradeName: string;
  applicant: string;
  licenseType: string;          // "351(a)" | "351(k) Interchangeable" | "351(k) Biosimilar"
  /**
   * Grade **against the family's reference product**, not a property of this
   * product on its own. `grade.biologic_relationship` decides it; `rule` names
   * the clause (A3 interchangeable, B4 biosimilar).
   */
  grade: 'reference' | 'A' | 'B' | 'unverified';
  rule: string;
  route: string;
  dosageForm: string;
  strength: string;
  /** See `PricedMember.acquisitionCost`. */
  acquisitionCost: number | null;
  pricingUnit: string | null;
  referenceProduct: string | null;
}

export interface BiologicSaving {
  strength?: string;
  device?: string;
  fromNdc?: string;
  toNdc?: string;
  rule?: string;
  pricingUnit: string;
  fromName: string;
  fromAcquisitionCost: number;
  toName: string;
  toAcquisitionCost: number;
  /** Grade of the follow-on being switched to: A substitutable, B not. */
  grade: 'A' | 'B';
  savingPercent: number;
}

export interface BiologicFamily {
  molecule: string;
  memberCount: number;
  /** The product every grade in this family is measured against. */
  referenceProduct: string | null;
  /**
   * True when the family holds more than one 351(k) follow-on, which makes
   * rule B5 apply between them: FDA determines interchangeability only against
   * the reference, never between two follow-ons, however interchangeable each
   * is individually.
   */
  followOnsUndetermined: boolean;
  savings: BiologicSaving[];
  members: BiologicMember[];
}

export interface BiologicsMeta extends ReleaseInfo {
  purpleBook: string;
  generated: string;
  costBasis: string;           // which money this payload holds, for a caller
  coverage: {
    // A Biologic Family is not an Equivalence Group or an ATC Class; these
    // counts may not be added together.
    families: number;
    members: number;
    withAcquisitionCostSaving?: number;
    packages?: number;
  };
}

export interface BiologicsData {
  meta: BiologicsMeta;
  families: BiologicFamily[];
  nameIndex: Record<string, number[]>;
}


// --- WHO ATC level-4 classes (grade C) -------------------------------------
// Deliberately carries no saving and no ranking: see `atcApi.ts`.

export interface AtcMember {
  ingredient: string;
  acquisitionCostLow: number | null;      // null when CMS surveys no product
  acquisitionCostHigh: number | null;
  pricingUnit: string | null;
  surveyedProducts: number;
  surveyedPackages?: number;
}

/**
 * What a rule means, carried in the payload so no surface restates it.
 *
 * `grade.py`'s `RULE_CATALOGUE` is the only place these are written. `label`
 * is deliberately absent: it is composed per verdict and cites the codes that
 * verdict was drawn from, so it is not a property of the rule.
 */
export interface RuleEntry {
  grade: string;
  action: string;
  meaning: string;
}

export interface AtcClass {
  code: string;                 // e.g. "C10AA"
  className: string;            // e.g. "HMG CoA reductase inhibitors"
  pricedMembers: number;
  members: AtcMember[];
}

export interface AtcData {
  meta: ReleaseInfo & {
    source: string;
    generated: string;
    // Optional because a cached payload predates them. The types say so, so
    // the compiler makes the next consumer handle their absence rather than
    // throwing during render on the stale copy `ruleFallback.ts` exists for.
    rule?: string;              // the rule this whole panel reports: C2
    rules?: Record<string, RuleEntry>;
    costBasis: string;
    coverage: {
      // An ATC Class is not an Equivalence Group or a Biologic Family;
      // these counts may not be added together. This export computes no
      // saving, so it counts classes holding a cost at all.
      classes: number;
      named: number;
      withAcquisitionCost?: number;
    };
  };
  classes: AtcClass[];
  nameIndex: Record<string, number[]>;
}
