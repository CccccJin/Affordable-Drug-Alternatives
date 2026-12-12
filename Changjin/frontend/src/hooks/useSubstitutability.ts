import { useQuery } from '@tanstack/react-query';
import {
  loadSubstitutability,
  lookupGroups,
} from '../services/api/substitutabilityApi';
import type { Compound, SubstitutabilityResult } from '../types/api';

export const substitutabilityQueryKey = ['substitutability'] as const;

const noCoverageReason = (compound: Compound): string => {
  if (!compound.pref_name) {
    return 'This compound has no preferred name, so it cannot be matched to an FDA drug listing.';
  }
  return (
    `No match in the loaded Orange Book index for ${compound.pref_name}. ` +
    'Try a different spelling or look up a biologic in the Purple Book. ' +
    'An index miss does not establish the FDA status of a product.'
  );
};

export const useSubstitutability = (
  compound: Compound | null,
): SubstitutabilityResult => {
  const { data, isLoading, error } = useQuery({
    queryKey: substitutabilityQueryKey,
    queryFn: loadSubstitutability,
    staleTime: Infinity,
    enabled: Boolean(compound),
  });

  if (!compound) return { status: 'no-coverage', reason: 'No compound selected.' };
  if (isLoading) return { status: 'loading' };
  if (error) {
    return {
      status: 'error',
      message: error instanceof Error ? error.message : 'Unknown error',
    };
  }
  if (!data) return { status: 'loading' };

  const groups = lookupGroups(data, compound.pref_name);
  if (groups.length === 0) {
    return { status: 'no-coverage', reason: noCoverageReason(compound) };
  }
  return { status: 'found', groups, meta: data.meta };
};
