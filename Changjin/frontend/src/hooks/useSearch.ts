import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_SIMILARITY_THRESHOLD, StaticSearchApi } from '../services/api/staticSearchApi';
import type { PropertyFilters } from '../types/api';

declare const __CORPUS_VERSION__: string;
const version = typeof __CORPUS_VERSION__ === 'string' ? __CORPUS_VERSION__ : 'test';
type InputType = 'name' | 'smiles';

export const readFilters = (params: URLSearchParams): PropertyFilters => {
  const filters: PropertyFilters = {};
  params.forEach((value, key) => {
    if (/^(molWeight|logp|hbd|hba|psa|rtb)(Min|Max)$/.test(key) &&
        value.trim() && Number.isFinite(Number(value))) {
      filters[key as keyof PropertyFilters] = Number(value);
    }
  });
  return filters;
};

export const searchParamsFor = (
  query: string, type: InputType, ai: boolean, filters: PropertyFilters = {},
) => {
  const params = new URLSearchParams({ query: query.trim(), type, ai: String(ai) });
  for (const [key, value] of Object.entries(filters)) {
    if (Number.isFinite(value)) params.set(key, String(value));
  }
  return params;
};

/** One exact cache identity for the form, history, and deep-linked results. */
export const compoundQuery = (
  query: string, type: InputType, ai: boolean, filters: PropertyFilters = {},
) => {
  const text = query.trim();
  return queryOptions({
    queryKey: ['structure', version, type, text, ai, filters] as const,
    enabled: Boolean(text),
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      if (ai) return StaticSearchApi.searchAI();
      const smiles = type === 'name'
        ? (await StaticSearchApi.resolveName({ name: text })).smiles
        : text;
      return StaticSearchApi.search({
        smiles, structureOnly: true, filters,
        threshold: DEFAULT_SIMILARITY_THRESHOLD,
        max_results: 50,
        enable_post_processing: true,
      });
    },
  });
};

export const useCompoundSearch = () => {
  const client = useQueryClient();
  const search = useMutation({
    mutationFn: (params: URLSearchParams) => client.fetchQuery(compoundQuery(
      params.get('query') ?? '', params.get('type') === 'smiles' ? 'smiles' : 'name',
      params.get('ai') === 'true', readFilters(params),
    )),
  });
  return { run: search.mutateAsync, isLoading: search.isPending };
};
