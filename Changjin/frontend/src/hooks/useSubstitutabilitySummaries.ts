import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { loadSubstitutability, lookupGroups } from '../services/api/substitutabilityApi';
import { loadBiologics, lookupBiologics } from '../services/api/biologicsApi';
import type { Compound } from '../types/api';
import { substitutabilityQueryKey } from './useSubstitutability';
import { biologicsQueryKey } from './useAlternatives';

/** A ChEMBL name can point into an FDA index. It cannot identify a product pair. */
export interface SubstitutabilitySummary {
  name: string;
  orange: boolean;
  purple: boolean;
}

export const useSubstitutabilitySummaries = (compounds: Compound[]) => {
  const enabled = compounds.length > 0;
  const { data: orange } = useQuery({
    queryKey: substitutabilityQueryKey, queryFn: loadSubstitutability, staleTime: Infinity, enabled,
  });
  const { data: purple } = useQuery({
    queryKey: biologicsQueryKey, queryFn: loadBiologics, staleTime: Infinity, enabled,
  });
  return useMemo(() => {
    const matches = new Map<string, SubstitutabilitySummary>();
    for (const { pref_name: name, chembl_id: id } of compounds) {
      if (!name) continue;
      const foundOrange = !!orange && lookupGroups(orange, name).length > 0;
      const foundPurple = !!purple && lookupBiologics(purple, name).length > 0;
      if (foundOrange || foundPurple) matches.set(id, { name, orange: foundOrange, purple: foundPurple });
    }
    return matches;
  }, [compounds, orange, purple]);
};
