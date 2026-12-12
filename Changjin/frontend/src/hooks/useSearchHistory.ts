import { deviceStore } from './deviceStore';
import { filterProblem, properties } from '../services/search/propertyFilters';
import type { PropertyFilters } from '../types/api';

export interface SearchHistory {
  id: string;
  query: string;
  timestamp: number;
  type: 'smiles' | 'name';
  filters?: PropertyFilters;
}

const validLimits = new Set<string>(properties.flatMap(p => [p.minimum, p.maximum]));

function parseHistory(value: unknown): SearchHistory[] {
  if (!Array.isArray(value)) return [];
  const entries: SearchHistory[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const { id, timestamp, type, query, filters = {} } = item;
    if (typeof id !== 'string' || !id || entries.some(row => row.id === id)) continue;
    if (!Number.isSafeInteger(timestamp) || timestamp < 0 || timestamp > 8.64e15) continue;
    if (type !== 'name' && type !== 'smiles') continue;
    if (typeof query !== 'string' || !query.trim()) continue;
    if (
      !filters ||
      typeof filters !== 'object' ||
      Array.isArray(filters) ||
      Object.keys(filters).some(key => !validLimits.has(key)) ||
      filterProblem(filters)
    )
      continue;
    entries.push({ id, timestamp, type, query, filters });
    if (entries.length === 10) break;
  }
  return entries;
}

const history = deviceStore('chemical-search-history', parseHistory);

const remember = deviceStore('chemical-search-remember', raw => raw !== false);
export const useRememberSearches = remember.useSnapshot;
export const setRememberSearches = (value: boolean) => remember.update(() => value);

export const useSearchHistory = history.useSnapshot;
export const clearHistory = () => history.update(() => []);
export const removeSearch = (id: string) =>
  history.update(rows => rows.filter(row => row.id !== id));

export function addToHistory(search: Omit<SearchHistory, 'id' | 'timestamp'>) {
  if (!remember.read()) return;
  const timestamp = Date.now();
  history.update(rows => {
    let id = String(timestamp);
    while (rows.some(row => row.id === id)) id += '-';
    return [{ ...search, timestamp, id }, ...rows].slice(0, 10);
  });
}
