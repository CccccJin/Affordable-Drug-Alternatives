import { useQuery } from '@tanstack/react-query';
import { loadAtcClasses, lookupAtcClasses } from '../services/api/atcApi';
import type { AtcClass } from '../types/api';

export const atcQueryKey = ['atc-classes'] as const;

export const useAtcClasses = (ingredients: string[], direct = false) => {
  const query = useQuery({
    queryKey: atcQueryKey, queryFn: loadAtcClasses, staleTime: Infinity, retry: false,
    enabled: direct || ingredients.length > 0,
  });
  const seen = new Map<string, AtcClass>();
  const data = query.data;
  if (data) {
    for (const ingredient of ingredients) {
      for (const item of lookupAtcClasses(data, ingredient)) seen.set(item.code, item);
    }
  }
  return {
    classes: [...seen.values()],
    rule: data?.meta.rule ?? '', rules: data?.meta.rules ?? {},
    meta: data?.meta, error: query.error, loading: query.isLoading, retry: query.refetch,
  };
};
