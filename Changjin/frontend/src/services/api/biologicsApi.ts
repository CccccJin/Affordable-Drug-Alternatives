import { samePresentation, verifiedFollowRule } from './biologicRelationship.ts';
import { expandPackage, type WirePackage } from './packages.ts';
import { indexKey } from './nameMatches.ts';
import { splitStrength, strengthKey } from './strengthQuery.ts';
import { readSnapshotJson, releaseInfo, type WireRelease } from './release.ts';
import type {
  BiologicFamily,
  BiologicMember,
  BiologicSaving,
  BiologicsData,
  BiologicsMeta,
} from '../../types/api';

/**
 * Purple Book biologic families, precomputed by `subst_data/export_biologics.py`.
 *
 * A separate file from substitutability.json rather than a section inside it:
 * the biologics payload is 6 KB gzipped against that file's 166 KB, and the
 * pages that need one rarely need the other. Same loading contract otherwise.
 */

// --- wire format -----------------------------------------------------------
interface WireMember {
  other_packages?: WirePackage[];
  b: string; a: string; t: string; m: string; lt: string;
  g: BiologicMember['grade']; rule: string;
  no?: string; date?: string; ndc?: string; device?: string;
  r: string; df: string; s: string;
  p: number | null; u: string | null; ref: string | null;
}
interface WireSaving {
  u: string; from: string; fp: number; to: string; tp: number;
  g: 'A' | 'B'; sv: number;
  fn: string; tn: string; s: string; device: string; rule: string;
}
interface WireGroup {
  i: string; n: number; ref: string | null; b5: boolean;
  sav: WireSaving[]; mem: WireMember[];
}
interface WirePayload {
  meta: WireRelease & {
    purple_book: string; generated: string;
    cost_basis: string;
    coverage: {
      packages?: number;
      families: number; members: number;
      with_acquisition_cost_saving: number;
    };
  };
  groups: WireGroup[];
  name_index: Record<string, number[]>;
}

const expandMember = (m: WireMember): BiologicMember => ({
  blaNumber: m.b,
  applicationNumber: m.a,
  productNumber: m.no,
  ndc: m.ndc,
  effectiveDate: m.date,
  otherPackages: m.other_packages?.map(expandPackage),
  device: m.device,
  tradeName: m.t,
  applicant: m.m,
  licenseType: m.lt,
  grade: m.g,
  rule: m.rule,
  route: m.r,
  dosageForm: m.df,
  strength: m.s,
  acquisitionCost: m.p,
  pricingUnit: m.u,
  referenceProduct: m.ref,
});

const expandSaving = (s: WireSaving): BiologicSaving => ({
  pricingUnit: s.u,
  fromName: s.from,
  fromNdc: s.fn,
  toNdc: s.tn,
  strength: s.s,
  device: s.device,
  rule: s.rule,
  fromAcquisitionCost: s.fp,
  toName: s.to,
  toAcquisitionCost: s.tp,
  grade: s.g,
  savingPercent: s.sv,
});

const expandFamily = (g: WireGroup): BiologicFamily => {
  const refs = g.mem.filter(m => m.lt === '351(a)');
  const named = g.ref && refs.length && refs.every(m => m.t === g.ref) ? g.ref : null;
  const members = g.mem.map(m => {
    const expanded = expandMember(m);
    if ((named && m.lt === '351(a)' && m.g === 'reference') ||
        (named && m.ref === named && verifiedFollowRule(expanded))) return expanded;
    return { ...expanded, grade: 'unverified' as const, rule: '' };
  });
  const savings = g.sav.filter(s => {
    if (!named || !s.fn || !s.tn || s.from !== named || !(s.fp > s.tp && s.tp > 0)) return false;
    const a = members.find(m => m.ndc === s.fn);
    const b = members.find(m => m.ndc === s.tn);
    return a && b && a.blaNumber !== b.blaNumber && a.grade === 'reference'
      && a.tradeName === s.from && b.tradeName === s.to && b.rule && b.rule === s.rule
      && b.grade === s.g && samePresentation(a, b) && b.strength === s.s
      && b.device === s.device && a.effectiveDate && b.effectiveDate
      && a.pricingUnit === s.u && b.pricingUnit === s.u
      && a.acquisitionCost === s.fp && b.acquisitionCost === s.tp
      && Math.abs((1 - s.tp / s.fp) * 100 - s.sv) <= 0.050001;
  }).map(expandSaving);
  return {
    molecule: g.i, memberCount: members.length, referenceProduct: named,
    followOnsUndetermined: Boolean(named && g.b5), savings, members,
  };
};

const expandMeta = (m: WirePayload['meta']): BiologicsMeta => ({
  ...releaseInfo(m),
  purpleBook: m.purple_book,
  generated: m.generated,
  costBasis: m.cost_basis,
  coverage: {
    families: m.coverage.families,
    members: m.coverage.members,
    packages: m.coverage.packages,
    withAcquisitionCostSaving: m.coverage.with_acquisition_cost_saving,
  },
});

// --- loading ---------------------------------------------------------------
const baseUrl = (): string => import.meta.env?.BASE_URL ?? '/';

let cache: BiologicsData | null = null;
let inFlight: Promise<BiologicsData> | null = null;

export const loadBiologics = async (): Promise<BiologicsData> => {
  if (cache) return cache;
  if (inFlight) return inFlight;

  inFlight = (async () => {
    const response = await fetch(`${baseUrl()}data/biologics.json`, { cache: 'no-cache' });
    if (!response.ok) {
      throw new Error(`Could not load biologics data (${response.status})`);
    }
    const wire = await readSnapshotJson<WirePayload>('biologics.json', response);
    cache = {
      meta: expandMeta(wire.meta),
      families: wire.groups.map(expandFamily),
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
export const __resetBiologicsCache = (): void => {
  cache = null;
  inFlight = null;
};

/**
 * Families reachable from a name.
 *
 * The index carries the molecule ("ADALIMUMAB"), every brand in the family
 * ("Humira", "Simlandi") and the reference product each follow-on names, so a
 * search works from whichever of those the user happens to hold.
 */
export const lookupBiologics = (
  data: BiologicsData,
  name: string | null | undefined
): BiologicFamily[] => {
  if (!name) return [];
  const full = indexKey(name);
  const query = Array.isArray(data.nameIndex[full]) ? null : splitStrength(full);
  const key = query?.name ?? full;
  const indices = data.nameIndex[key];
  if (!Array.isArray(indices)) return [];
  return indices.map(i => data.families[i]).filter(Boolean).flatMap(family => {
    const molecule = key === indexKey(family.molecule);
    const members = query
      ? family.members.filter(m => strengthKey(m.strength ?? '') === query.key)
      : family.members;
    if (query && (!members.length || (!molecule && !members.some(m => indexKey(m.tradeName) === key)))) {
      return [];
    }
    const reference = key === indexKey(family.referenceProduct ?? '');
    const savings = family.savings.filter(s =>
      (molecule || reference || indexKey(s.toName) === key)
      && (!query || strengthKey(s.strength ?? '') === query.key));
    return [{ ...family, members, savings }];
  });
};

/**
 * Families with a computable switch, largest saving first.
 *
 * Only a handful exist — CMS surveys retail acquisition cost and most biologics
 * are clinician-administered — but they carry the largest absolute figures in
 * the dataset, so they are worth showing before anyone searches.
 */
export const biologicHighlights = (data: BiologicsData): BiologicFamily[] =>
  data.families
    .filter(family => family.savings.length > 0)
    .sort((a, b) => b.savings[0].savingPercent - a.savings[0].savingPercent);
