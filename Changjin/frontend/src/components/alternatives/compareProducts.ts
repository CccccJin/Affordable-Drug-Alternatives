import type { BiologicFamily, BiologicMember, EquivalenceGroup, PricedMember } from '../../types/api';
import { samePresentation, verifiedFollowRule } from '../../services/api/biologicRelationship.ts';
import { groupCode, productId, ruleForCode, sharedCodes } from '../substitutability/groups.ts';

export type Product = { ingredient: string } & (
  | (PricedMember & Pick<EquivalenceGroup, 'strength' | 'dosageForm' | 'route'>)
  | BiologicMember
);

/** Multiple TE codes can put the same FDA product in more than one subgroup. */
export const products = (groups: EquivalenceGroup[], families: BiologicFamily[]) => {
  const unique = new Map<string, Product>();
  for (const group of groups) {
    if (!groupCode(group)) continue;
    const { ingredient, dosageForm, route, strength } = group;
    for (const m of group.members) {
      if (m.productNumber) unique.set(productId(m), { ...m, ingredient, dosageForm, route, strength });
    }
  }
  for (const f of families) {
    for (const m of f.members) {
      if (m.productNumber) unique.set(productId(m), { ...m, ingredient: f.molecule });
    }
  }
  return unique;
};

/** Keep just the chosen NDC in the exported evidence. Never substitute a missing package. */
export const selectPackage = (product: Product | undefined, ndc: string | null): Product | undefined => {
  if (!product) return undefined;
  const { otherPackages, ...primary } = product;
  if (ndc === null || ndc === primary.ndc) return primary;
  const matching = otherPackages?.filter(entry => entry.ndc === ndc);
  if (matching?.length !== 1) return undefined;
  return { ...primary, ...matching[0] };
};

export type Comparison = {
  rule: 'A1' | 'A2' | 'B3' | 'A3' | 'B4' | 'B5' | 'B6' | 'U3' | null;
  /** Relationship to the named reference, recorded independently of a presentation match. */
  licenseRule?: 'A3' | 'B4';
  reason: string;
  /** Change from the first selected product to the second. Positive means higher. */
  changePercent: number | null;
};

const unknown = (reason: string): Comparison => ({ rule: null, reason, changePercent: null });
const quoted = (m: Product) => m.acquisitionCost !== null && Number.isFinite(m.acquisitionCost)
  && m.acquisitionCost > 0 && !!m.pricingUnit && /^\d{11}$/.test(m.ndc ?? '') && !!m.effectiveDate;

/** Matching presentation fields do not establish a regulatory relationship. */
export const matchesPresentation = (a: Product, b: Product) => {
  if ('blaNumber' in a && 'blaNumber' in b) return samePresentation(a, b);
  return 'teCode' in a && 'teCode' in b && !!a.strength && a.strength === b.strength
    && !!a.dosageForm && a.dosageForm === b.dosageForm && !!a.route && a.route === b.route;
};

export const compareProducts = (a: Product, b: Product): Comparison => {
  if (!a.productNumber || !b.productNumber || !a.applicationNumber || !b.applicationNumber
      || a.applicationNumber === b.applicationNumber || !a.ingredient || a.ingredient !== b.ingredient) {
    return unknown('This comparison requires two distinct applications for the same ingredient.');
  }
  const sameForm = matchesPresentation(a, b);
  const changePercent = sameForm && quoted(a) && quoted(b) && a.ndc !== b.ndc && a.pricingUnit === b.pricingUnit
    ? (b.acquisitionCost! - a.acquisitionCost!) / a.acquisitionCost! * 100 : null;
  if ('teCode' in a && 'teCode' in b) {
    if (!sameForm) return unknown('Strength, dosage form or route differs or is missing.');
    const codes = [a, b].flatMap(m => m.teCode.split(',').map(c => c.trim()));
    if (codes.some(c => !/^AB\d*$/.test(c) && !(c === 'AA' && a.route === 'ORAL'))) {
      return unknown('The full TE codes are missing or outside this comparison’s scope.');
    }
    const shared = sharedCodes([a, b]);
    if (!shared.length) {
      return { rule: 'B3', reason: 'No shared TE code.', changePercent: null };
    }
    return { rule: ruleForCode(shared.find(c => c.startsWith('AB')) ?? shared[0]),
      reason: 'Shared Orange Book TE code ' + shared.join(', ') + '.', changePercent };
  }
  if ('blaNumber' in a && 'blaNumber' in b && a.blaNumber && b.blaNumber && a.blaNumber !== b.blaNumber) {
    if ([a, b].every(m => m.grade === 'reference' && m.licenseType === '351(a)')) {
      return { rule: 'B6', reason: 'Both records have distinct 351(a) licenses for ' + a.ingredient + '.',
        changePercent: null };
    }
    if (verifiedFollowRule(a) && verifiedFollowRule(b) && a.referenceProduct === b.referenceProduct) {
      return { rule: 'B5', reason: 'Each follow-on names ' + a.referenceProduct + ' as its reference product.', changePercent: null };
    }
    const [ref, follow] = a.grade === 'reference' ? [a, b] : [b, a];
    const licenseRule = verifiedFollowRule(follow);
    if (ref.grade === 'reference' && ref.licenseType === '351(a)' && licenseRule
        && follow.referenceProduct === ref.tradeName) {
      if (!sameForm) {
        return { rule: 'U3', licenseRule, changePercent: null,
          reason: licenseRule + ' describes the license relationship to ' + ref.tradeName + ' only.' };
      }
      return { rule: licenseRule, licenseRule,
        reason: follow.tradeName + ' names ' + ref.tradeName + ' as its reference product. '
          + 'The listed strength, dosage form, route and device match.', changePercent };
    }
  }
  return unknown('These records do not identify a verified reference relationship.');
};
