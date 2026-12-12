import type { BiologicMember } from '../../types/api';

/** A named reference and a license finding are necessary but do not identify a presentation. */
export const verifiedFollowRule = (m: BiologicMember) => {
  if (!m.referenceProduct || !m.productNumber || !m.blaNumber) return null;
  if (m.rule === 'A3' && m.grade === 'A' && m.licenseType === '351(k) Interchangeable') return m.rule;
  if (m.rule === 'B4' && m.grade === 'B' && m.licenseType === '351(k) Biosimilar') return m.rule;
  return null;
};

export const samePresentation = (a: BiologicMember, b: BiologicMember) =>
  (['strength', 'dosageForm', 'route', 'device'] as const).every(key =>
    !!a[key]?.trim() && a[key] === b[key]);
