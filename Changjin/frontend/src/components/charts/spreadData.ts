import type {
  Compound,
  EquivalenceGroup,
  SubstitutabilityData,
} from '../../types/api';
import { groupCode, groupKey, ruleForCode } from '../substitutability/groups';
import { lookupGroups } from '../../services/api/substitutabilityApi';

/** One row represents one exact FDA subgroup and one NADAC pricing unit. */
/** Below this many surveyed products, a spread is an anecdote, not a rate. */
export const SPARSE_BELOW = 5;

export interface SpreadRow {
  key: string;
  ingredient: string;
  strength: string;
  dosageForm: string;
  code: string;
  rule: string;
  route: string;
  /** Every surveyed acquisition cost in the chosen unit, ascending. */
  acquisitionCosts: number[];
  /** The dearest brand-classified product, or null if none is surveyed. */
  brandAcquisitionCost: number | null;
  brandName: string | null;
  lowest: number;
  highest: number;
  /** highest / lowest. On a log axis this is also the bar's length. */
  ratio: number;
  unit: string;
  n: number;
  sparse: boolean;
}

/** The pricing unit carrying the most surveyed products in a group. */
const dominantUnit = (group: EquivalenceGroup): string | null => {
  const counts = new Map<string, number>();
  for (const member of group.members) {
    if (member.acquisitionCost == null || !member.pricingUnit) continue;
    counts.set(member.pricingUnit, (counts.get(member.pricingUnit) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [unit, count] of counts) {
    // Ties break on the unit name so the choice is stable between renders.
    if (count > bestCount || (count === bestCount && best !== null && unit < best)) {
      best = unit;
      bestCount = count;
    }
  }
  return best;
};

export const toSpreadRow = (group: EquivalenceGroup): SpreadRow | null => {
  const code = groupCode(group);
  if (!code) return null;
  const unit = dominantUnit(group);
  if (!unit) return null;

  const priced = group.members.filter(
    m => m.acquisitionCost != null && m.acquisitionCost > 0 && m.pricingUnit === unit
  );
  if (priced.length < 2) return null;

  const acquisitionCosts = priced
    .map(m => m.acquisitionCost as number)
    .sort((a, b) => a - b);
  const lowest = acquisitionCosts[0];
  const highest = acquisitionCosts[acquisitionCosts.length - 1];
  if (!(highest > lowest)) return null;

  const brands = priced.filter(m => m.isBrand);
  const dearestBrand = brands.length
    ? brands.reduce((a, b) =>
        (b.acquisitionCost as number) > (a.acquisitionCost as number) ? b : a)
    : null;

  return {
    key: [groupKey(group), code, unit].join('|'),
    route: group.route,
    code,
    rule: group.rule ?? ruleForCode(code),
    ingredient: group.ingredient,
    strength: group.strength,
    dosageForm: group.dosageForm,
    acquisitionCosts,
    brandAcquisitionCost: dearestBrand ? (dearestBrand.acquisitionCost as number) : null,
    brandName: dearestBrand ? dearestBrand.tradeName : null,
    lowest,
    highest,
    ratio: highest / lowest,
    unit,
    n: acquisitionCosts.length,
    sparse: acquisitionCosts.length < SPARSE_BELOW,
  };
};

/**
 * Drawable spreads for the compounds currently on screen, widest first.
 *
 * One compound can reach several groups (one per strength) and several
 * compounds can reach the same group, so rows are de-duplicated on the key
 * before sorting. Without that a search for "atorvastatin" — which returns both
 * the acid and the calcium salt — would draw each shared group twice.
 */
export const spreadRowsFor = (
  data: SubstitutabilityData,
  compounds: Compound[]
): SpreadRow[] => {
  const seen = new Map<string, SpreadRow>();
  for (const compound of compounds) {
    for (const group of lookupGroups(data, compound.pref_name)) {
      const row = toSpreadRow(group);
      if (row && !seen.has(row.key)) seen.set(row.key, row);
    }
  }
  return [...seen.values()].sort((a, b) => b.ratio - a.ratio);
};

/**
 * NADAC text for the plot, at a precision that tracks magnitude.
 *
 * Lives here rather than beside the component because generic acquisition costs run
 * to five decimal places — atorvastatin is surveyed at $0.03704 — and rounding
 * those to two would print $0.04 beside a brand at $19.11, hiding most of the
 * ratio the row exists to show.
 */
export const formatUnitAmount = (v: number): string =>
  v >= 100
    ? `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : v >= 1
      ? `$${v.toFixed(2)}`
      : `$${v.toFixed(5)}`;

/**
 * Vertical offsets so that products sharing an acquisition cost are all visible.
 *
 * Real NADAC data ties hard. Atorvastatin 20 mg has 18 surveyed products and
 * 17 of them sit within a fraction of a cent of each other: plotted straight
 * onto a log axis they land on **two** distinct pixels, and a reader sees two
 * dots where there are eighteen products. The plot would be understating its
 * own evidence.
 *
 * Points are bucketed by pixel column and fanned symmetrically about the
 * centre line, nearest-first. The offsets are a pure function of position, so
 * the same data draws identically on every render — no jitter, nothing random.
 */
export const stackOffsets = (
  xs: number[],
  spacing: number,
  maxOffset: number
): number[] => {
  const buckets = new Map<number, number>();
  return xs.map(x => {
    const bucket = Math.round(x / spacing);
    const seen = buckets.get(bucket) ?? 0;
    buckets.set(bucket, seen + 1);
    // 0, +1, -1, +2, -2, ... in units of `spacing`.
    const rank = Math.ceil(seen / 2) * (seen % 2 === 0 ? 1 : -1);
    const offset = rank * spacing;
    // Past the band, stop growing rather than draw outside the row.
    return Math.max(-maxOffset, Math.min(maxOffset, offset));
  });
};
