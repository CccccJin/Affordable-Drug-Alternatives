import { useMemo } from 'react';
import { nameSources } from '../services/api/fdaNames';
import type { Compound } from '../types/api';

/** A ChEMBL name can point into an FDA index. It cannot identify a product pair. */
export interface SubstitutabilitySummary {
  name: string;
  orange: boolean;
  purple: boolean;
}

export const useSubstitutabilitySummaries = (compounds: Compound[]) =>
  useMemo(() => {
    const matches = new Map<string, SubstitutabilitySummary>();
    for (const { pref_name: name, chembl_id: id } of compounds) {
      if (!name) continue;
      const { orange, purple } = nameSources(name);
      if (orange || purple) matches.set(id, { name, orange, purple });
    }
    return matches;
  }, [compounds]);
