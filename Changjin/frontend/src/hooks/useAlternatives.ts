import { useQuery } from '@tanstack/react-query';
import {
  loadSubstitutability, lookupGroups, suggestNames, topSavings,
} from '../services/api/substitutabilityApi';
import { biologicHighlights, loadBiologics, lookupBiologics } from '../services/api/biologicsApi';
import { substitutabilityQueryKey } from './useSubstitutability';

export const biologicsQueryKey = ['biologics'] as const;

/** Each source independently succeeds, retries, or reports its own failure. */
export const useAlternatives = (query: string, enabled = true) => {
  const orange = useQuery({
    queryKey: substitutabilityQueryKey, queryFn: loadSubstitutability,
    staleTime: Infinity, enabled, retry: false,
  });
  const purple = useQuery({
    queryKey: biologicsQueryKey, queryFn: loadBiologics,
    staleTime: Infinity, enabled, retry: false,
  });
  const text = query.trim();
  const groups = orange.data && text ? lookupGroups(orange.data, text) : [];
  const biologics = purple.data && text ? lookupBiologics(purple.data, text) : [];
  const found = groups.length > 0 || biologics.length > 0;
  const loading = orange.isLoading || purple.isLoading;
  const status = found ? 'found'
    : !orange.data && !purple.data ? (loading ? 'loading' : 'unavailable')
    : !text ? 'idle' : loading ? 'loading' : 'no-match';
  return {
    status, query: text, groups, biologics, orange, purple,
    highlights: orange.data && !text ? topSavings(orange.data) : [],
    biologicHighlights: purple.data && !text ? biologicHighlights(purple.data) : [],
    suggestions: status === 'no-match'
      ? suggestNames({ nameIndex: { ...orange.data?.nameIndex, ...purple.data?.nameIndex } }, text, 6)
      : [],
  };
};
