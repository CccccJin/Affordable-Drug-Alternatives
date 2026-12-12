import { queryOptions } from '@tanstack/react-query';
import { DEFAULT_SIMILARITY_THRESHOLD, StaticSearchApi } from '../services/api/staticSearchApi';
import { smilesProblem } from '../services/search/smiles';
import { properties, readFilters } from '../services/search/propertyFilters';
import type { PropertyFilters } from '../types/api';

declare const __CORPUS_VERSION__: string;
const version = typeof __CORPUS_VERSION__ === 'string' ? __CORPUS_VERSION__ : 'test';
type InputType = 'name' | 'smiles';

export { readFilters };

const parameterNames = new Set([
  'query',
  'type',
  'ai',
  ...properties.flatMap(p => [p.minimum, p.maximum]),
]);

export interface StructureSearch {
  query: string;
  searchType: InputType;
  filters: PropertyFilters;
}
type SearchLink =
  | {
      error: string;
      title: string;
      draft?: StructureSearch;
      action?: { label: string; params: URLSearchParams };
    }
  | StructureSearch;

/** An incomplete or ambiguous link must not start a different search. */
export function readSearchLink(params: URLSearchParams): SearchLink {
  const query = params.get('query')?.trim();
  const searchType = params.get('type') ?? 'name';
  const mode = params.get('ai') ?? 'false';
  if (
    !query ||
    ['query', 'type', 'ai'].some(k => params.getAll(k).length > 1) ||
    !['true', 'false'].includes(mode) ||
    (searchType !== 'name' && searchType !== 'smiles') ||
    [...params.keys()].some(k => !parameterNames.has(k))
  ) {
    return {
      title: 'Check the search link',
      error:
        'Enter one compound name, ChEMBL ID or SMILES string. The link has a missing, repeated or unsupported setting.',
    };
  }
  let filters: PropertyFilters;
  try {
    filters = readFilters(params);
  } catch (reason) {
    return {
      title: 'Check the property filters',
      error: reason instanceof Error ? reason.message : 'Invalid property limits.',
      action: {
        label: 'Search without property filters',
        params: searchParamsFor(query, searchType, mode === 'true'),
      },
    };
  }
  const error = searchType === 'smiles' && smilesProblem(query);
  if (error)
    return { error, title: 'Check the SMILES string', draft: { query, searchType, filters } };
  if (mode === 'true') {
    return {
      title: 'ChemBERTa search is not available on this site',
      error:
        'You can run a Morgan fingerprint search in this browser using the same input and filters.',
      action: {
        label: 'Run a structural search',
        params: searchParamsFor(query, searchType, false, filters),
      },
    };
  }
  return { query, searchType, filters };
}

export const searchParamsFor = (
  query: string,
  type: InputType,
  ai: boolean,
  filters: PropertyFilters = {}
) => {
  const params = new URLSearchParams({ query: query.trim(), type, ai: String(ai) });
  for (const [key, value] of Object.entries(filters)) {
    if (Number.isFinite(value)) params.set(key, String(value));
  }
  return params;
};

/** One exact cache identity for the form, history, and deep-linked results. */
export const compoundQuery = (
  query: string,
  type: InputType,
  ai: boolean,
  filters: PropertyFilters = {}
) => {
  const text = query.trim();
  return queryOptions({
    queryKey: ['structure', version, type, text, ai, filters] as const,
    enabled: Boolean(text),
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      if (ai) return StaticSearchApi.searchAI();
      return StaticSearchApi.search({
        ...(type === 'name' ? { name: text } : { smiles: text, structureOnly: true }),
        filters,
        threshold: DEFAULT_SIMILARITY_THRESHOLD,
        max_results: 50,
        enable_post_processing: true,
      });
    },
  });
};
