import type { BiologicFamily, BiologicSaving, EquivalenceGroup, PricedMember } from '../../types/api';

export const isProductId = (id: string) => /^(?:NDA|ANDA|BLA)\d{6}\/\d{3}$/.test(id);

export const productId = (m: Pick<PricedMember, 'applicationNumber' | 'productNumber'>) =>
  [m.applicationNumber, m.productNumber].filter(Boolean).join('/');

export const biologicPair = (family: BiologicFamily, saving: BiologicSaving) => {
  if (!saving.fromNdc || !saving.toNdc || saving.fromNdc === saving.toNdc) return null;
  const left = family.members.filter(m => m.ndc === saving.fromNdc && m.productNumber);
  const right = family.members.filter(m => m.ndc === saving.toNdc && m.productNumber);
  return left.length === 1 && right.length === 1
    ? { first: productId(left[0]), second: productId(right[0]) } : null;
};

const codes = (member: PricedMember) => member.teCode.split(',').map(c => c.trim())
  .filter(c => /^(?:AB\d*|AA)$/.test(c));

/** Even a cached pre-split group must never imply a transitive TE finding. */
export const sharedCodes = (members: PricedMember[]) => {
  if (members.length < 2) return [];
  return codes(members[0]).filter(code => members.every(m => codes(m).includes(code)));
};

export const ruleForCode = (code: string) => code === 'AA' ? 'A2' : 'A1';

export const groupCode = (group: EquivalenceGroup) => {
  const shared = sharedCodes(group.members);
  const code = group.sharedCode ?? shared[0];
  if (!code || !shared.includes(code) || (code === 'AA' && group.route !== 'ORAL')) return undefined;
  // Only the old format omitted both the subgroup and the rule.
  if ((group.sharedCode !== undefined || group.rule !== undefined)
      && group.rule !== ruleForCode(code)) return undefined;
  return code;
};

export const groupLabel = (group: EquivalenceGroup) => {
  const code = groupCode(group);
  return code && (group.rule ?? ruleForCode(code)) + ' · ' + code;
};

export const switchPair = (group: EquivalenceGroup) => {
  if (!Number.isFinite(group.savingPercent) || !groupCode(group)) return null;
  const allPriced = group.members.filter(m => m.acquisitionCost !== null && m.acquisitionCost > 0);
  const units = new Set(allPriced.map(m => m.pricingUnit));
  const unit = group.savingPricingUnit ?? (units.size === 1 ? allPriced[0]?.pricingUnit : null);
  if (!unit) return null;
  const priced = allPriced.filter(m => m.pricingUnit === unit);
  const brands = priced.filter(m => m.isBrand);
  const generic = priced.filter(m => !m.isBrand)
    .sort((a, b) => a.acquisitionCost! - b.acquisitionCost!)[0];
  if (brands.length !== 1 || !generic) return null;
  const brand = brands[0];
  if (group.sharedCode) {
    if ([brand, generic].some(m => !m.productNumber || !m.ndc || !m.effectiveDate)
        || productId(brand) === productId(generic)) return null;
    const delta = (1 - generic.acquisitionCost! / brand.acquisitionCost!) * 100;
    if (Math.abs(delta - group.savingPercent!) > 0.050001) return null;
  }
  return { brand, generic };
};

export const groupKey = (group: EquivalenceGroup): string =>
  [group.ingredient, group.dosageForm, group.route, group.strength, group.sharedCode].join('|');
