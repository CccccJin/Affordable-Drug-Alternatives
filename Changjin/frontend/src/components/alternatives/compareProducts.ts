import type { BiologicFamily, BiologicMember, EquivalenceGroup, PricedMember } from '../../types/api';
import { groupCode, productId, sharedCodes } from '../substitutability/groups';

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

export type Comparison = {
  rule: 'A1' | 'A2' | 'B3' | 'A3' | 'B4' | 'B5' | null;
  reason: string;
  /** Change from the first selected product to the second. Positive means higher. */
  changePercent: number | null;
};

const unknown = (reason: string): Comparison => ({ rule: null, reason, changePercent: null });
const quoted = (m: Product) => m.acquisitionCost !== null && Number.isFinite(m.acquisitionCost)
  && m.acquisitionCost > 0 && !!m.pricingUnit && /^\d{11}$/.test(m.ndc ?? '') && !!m.effectiveDate;

const verifiedFollow = (m: BiologicMember) => !!m.referenceProduct && (
  (m.grade === 'A' && m.rule === 'A3' && m.licenseType === '351(k) Interchangeable')
  || (m.grade === 'B' && m.rule === 'B4' && m.licenseType === '351(k) Biosimilar')
);

export const compareProducts = (a: Product, b: Product): Comparison => {
  if (!a.productNumber || !b.productNumber || !a.applicationNumber || !b.applicationNumber
      || a.applicationNumber === b.applicationNumber || !a.ingredient || a.ingredient !== b.ingredient) {
    return unknown('This comparison requires two distinct applications for the same ingredient.');
  }
  const sameForm = !!a.strength && a.strength === b.strength && !!a.dosageForm
    && a.dosageForm === b.dosageForm && !!a.route && a.route === b.route;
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
      return { rule: 'B3', reason: 'No shared TE code. The two FDA subgroups do not establish equivalence between these products.', changePercent: null };
    }
    return { rule: shared.some(c => c.startsWith('AB')) ? 'A1' : 'A2',
      reason: 'Shared Orange Book TE code ' + shared.join(', ') + '.', changePercent };
  }
  if ('blaNumber' in a && 'blaNumber' in b && a.blaNumber && b.blaNumber && a.blaNumber !== b.blaNumber) {
    if (verifiedFollow(a) && verifiedFollow(b) && a.referenceProduct === b.referenceProduct) {
      return { rule: 'B5', reason: 'Each follow-on was evaluated against ' + a.referenceProduct
        + '. The FDA findings do not establish interchangeability between the two follow-ons.', changePercent: null };
    }
    const [ref, follow] = a.grade === 'reference' ? [a, b] : [b, a];
    if (ref.grade === 'reference' && ref.licenseType === '351(a)' && verifiedFollow(follow)
        && follow.referenceProduct === ref.tradeName) {
      const interchangeable = follow.rule === 'A3';
      return { rule: interchangeable ? 'A3' : 'B4',
        reason: follow.tradeName + (interchangeable ? ' is designated interchangeable with '
          : ' is listed as a biosimilar to ') + ref.tradeName + '. Review the specific presentations.',
        changePercent: ref.device && ref.device === follow.device ? changePercent : null };
    }
  }
  return unknown('These records do not identify a verified reference relationship.');
};
