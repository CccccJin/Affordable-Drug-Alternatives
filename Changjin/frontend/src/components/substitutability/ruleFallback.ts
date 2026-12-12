import type { RuleEntry } from '../../types/api';

/** Keep the warning available if an older catalogue lacks the full C2 entry.
 * A test checks these words against the Python export. */
export const C2_FALLBACK: RuleEntry = {
  grade: 'C',
  action: 'Ask a prescriber to assess any therapeutic interchange and review the dose.',
  meaning:
    'A shared WHO ATC subgroup is not an FDA equivalence finding. ' +
    'Members may differ in potency and dosing and may not be substituted on this basis alone.',
};
