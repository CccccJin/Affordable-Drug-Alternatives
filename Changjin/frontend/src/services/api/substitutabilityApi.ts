import { expandPackage, type WirePackage } from './packages.ts';
import { indexKey, matchingNames, nameOrder } from './nameMatches.ts';
import { readSnapshotJson, releaseInfo, type WireRelease } from './release.ts';
import { switchPair } from '../../components/substitutability/groups.ts';
import type {
  EquivalenceGroup,
  PricedMember,
  SubstitutabilityData,
  SubstitutabilityMeta,
} from '../../types/api';

/**
 * Static substitutability + price data, precomputed from the FDA Orange Book
 * and CMS NADAC.
 *
 * The deployed site is static GitHub Pages, so nothing here talks to a
 * backend. It deliberately does not call rxnav.nlm.nih.gov either: that API
 * sends no CORS headers for this use, it is rate-limited, and depending on it
 * at runtime would make the page fail whenever NLM is down. The dependency
 * belongs at build time, and that is where the export puts it.
 */

// --- wire format -----------------------------------------------------------
// Short keys are an payload optimisation and must not leak past this module.
interface WireMember {
  source_strength?: string;
  other_packages?: WirePackage[];
  a: string; t: string; m: string; te: string;
  no?: string; ndc?: string | null; date?: string | null;
  b: 0 | 1; p: number | null; u: string | null;
}
interface WireGroup {
  code?: string; rule?: string;
  i: string; df: string; r: string; s: string;
  n: number; sv: number | null; su: string | null; mem: WireMember[];
}
interface WirePayload {
  meta: WireRelease & {
    orange_book: string; nadac_week: string; openfda_ndc: string;
    generated: string; cost_disclaimer: string; cost_basis: string;
    coverage: {
      packages?: number;
      groups: number;
      with_acquisition_cost_saving: number; members: number;
    };
  };
  groups: WireGroup[];
  name_index: Record<string, number[]>;
}

const expandMember = (m: WireMember): PricedMember => ({
  applicationNumber: m.a,
  productNumber: m.no,
  ndc: m.ndc,
  effectiveDate: m.date,
  otherPackages: m.other_packages?.map(expandPackage),
  tradeName: m.t,
  applicant: m.m,
  teCode: m.te,
  ...(m.source_strength && { sourceStrength: m.source_strength }),
  isBrand: m.b === 1,
  acquisitionCost: m.p,
  pricingUnit: m.u,
});

const expandGroup = (g: WireGroup): EquivalenceGroup => ({
  sharedCode: g.code,
  rule: g.rule,
  ingredient: g.i,
  dosageForm: g.df,
  route: g.r,
  strength: g.s,
  memberCount: g.n,
  savingPercent: g.sv,
  savingPricingUnit: g.su,
  members: g.mem.map(expandMember),
});

const expandMeta = (m: WirePayload['meta']): SubstitutabilityMeta => ({
  ...releaseInfo(m),
  orangeBook: m.orange_book,
  nadacWeek: m.nadac_week,
  openFdaNdc: m.openfda_ndc,
  generated: m.generated,
  costBasis: m.cost_basis,
  coverage: {
    groups: m.coverage.groups,
    withAcquisitionCostSaving: m.coverage.with_acquisition_cost_saving,
    members: m.coverage.members,
    packages: m.coverage.packages,
  },
});

// --- loading ---------------------------------------------------------------
let cache: SubstitutabilityData | null = null;
let inFlight: Promise<SubstitutabilityData> | null = null;

// Vite injects import.meta.env at build time; under Jest it is undefined, so
// fall back to the site root rather than throwing on a property of undefined.
const baseUrl = (): string => import.meta.env?.BASE_URL ?? '/';

const dataUrl = (): string => `${baseUrl()}data/substitutability.json`;

export const loadSubstitutability = async (): Promise<SubstitutabilityData> => {
  if (cache) return cache;
  // Several compound cards can mount at once; share one request between them.
  if (inFlight) return inFlight;

  inFlight = (async () => {
    const response = await fetch(dataUrl(), { cache: 'no-cache' });
    if (!response.ok) {
      throw new Error(`Could not load substitutability data (${response.status})`);
    }
    const wire = await readSnapshotJson<WirePayload>('substitutability.json', response);
    cache = {
      meta: expandMeta(wire.meta),
      groups: wire.groups.map(expandGroup),
      nameIndex: wire.name_index,
    };
    return cache;
  })();

  try {
    return await inFlight;
  } finally {
    inFlight = null;
  }
};

/** Exposed for tests; resets the module-level cache. */
export const __resetSubstitutabilityCache = (): void => {
  cache = null;
  inFlight = null;
};

// Keep all significant decimal digits. Rounding a user's mass to a nearby
// labeled strength would present an unrequested product as an exact match.
const massKey = (mass: string) => {
  const match = /^(\d+(?:\.\d+)?|\.\d+)\s*(MCG|UG|\u039CG|MG|GM|G)$/.exec(mass);
  if (!match) return null;
  // Both micro signs (µ, μ) uppercase to Greek capital mu. FDA also writes GM for gram.
  const shift = ['G', 'GM'].includes(match[2]) ? 3 : match[2] === 'MG' ? 0 : -3;
  const [whole, fraction = ''] = match[1].split('.');
  const digits = (whole + fraction).replace(/^0+/, '');
  if (!digits) return null;
  let end = digits.length;
  while (digits[end - 1] === '0') end--;
  return digits.slice(0, end) + 'e' + (shift - fraction.length + digits.length - end);
};

/** Match whole names first, then an explicit single mass. Never drop an unknown suffix. */
export const lookupGroups = (
  data: SubstitutabilityData,
  prefName: string | null | undefined,
): EquivalenceGroup[] => {
  if (!prefName) return [];
  let name = indexKey(prefName);
  let amount: string | null = null;
  if (!Array.isArray(data.nameIndex[name])) {
    const parts = /^(.+?)\s+([\d.]+\s*[A-Z\u039C]+)$/.exec(name);
    if (!parts) return [];
    name = parts[1];
    amount = massKey(parts[2]);
    if (!amount) return [];
  }
  const indices = data.nameIndex[name];
  if (!Array.isArray(indices)) return [];
  return indices.map(i => data.groups[i]).filter(Boolean)
    .filter(group => amount === null || amount === massKey(
      group.strength.split('**')[0].trim().replace(/^EQ\s+/, '').replace(/\s+BASE$/, ''),
    ))
    .map(group => {
      if (group.savingPercent === null) return group;
      const pair = switchPair(group);
      const specific = name !== indexKey(group.ingredient)
        && group.members.some(m => indexKey(m.tradeName) === name);
      if (!pair || (specific && indexKey(pair.brand.tradeName) !== name)) {
        return { ...group, savingPercent: null, savingPricingUnit: null };
      }
      return group;
    });
};

/** Suggestions for the loaded FDA indexes always require an explicit selection. */
export const suggestNames = (
  data: Pick<SubstitutabilityData, 'nameIndex'>,
  query: string,
  limit = 8,
) => matchingNames(Object.keys(data.nameIndex).sort(nameOrder), query, limit, true);

/**
 * The largest brand-to-generic savings in the export, one per ingredient.
 *
 * Gives the search page something true to show before anyone types. Deduped by
 * ingredient because the same drug appears once per strength -- without that,
 * the list is ten rows of atorvastatin and demonstrates nothing about breadth.
 */
export const topSavings = (
  data: SubstitutabilityData,
  limit = 12,
): EquivalenceGroup[] => {
  const best = new Map<string, EquivalenceGroup>();
  for (const group of data.groups) {
    if (group.savingPercent === null || group.savingPercent <= 0 || !switchPair(group)) continue;
    const seen = best.get(group.ingredient);
    if (!seen || group.savingPercent > seen.savingPercent!) {
      best.set(group.ingredient, group);
    }
  }
  return [...best.values()]
    .sort((a, b) => b.savingPercent! - a.savingPercent!)
    .slice(0, limit);
};
