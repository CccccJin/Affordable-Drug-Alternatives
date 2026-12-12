import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { PropertyFilters } from '../../types/api';
export type { PropertyFilters };

export interface SearchHistory {
  id: string;
  query: string;
  timestamp: number;
  type: 'smiles' | 'name';
  filters?: PropertyFilters;
}

interface SearchState {
  query: string;
  searchType: 'smiles' | 'name';
  filters: PropertyFilters;
  history: SearchHistory[];
}

const loadHistoryFromStorage = (): SearchHistory[] => {
  try {
    const stored = localStorage.getItem('chemical-search-history');
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
};

const saveHistoryToStorage = (history: SearchHistory[]) => {
  try {
    localStorage.setItem('chemical-search-history', JSON.stringify(history));
  } catch {
    // Ignore localStorage errors
  }
};

const initialState: SearchState = {
  query: '',
  searchType: 'name',
  filters: {},
  history: loadHistoryFromStorage(),
};

export const searchSlice = createSlice({
  name: 'search',
  initialState,
  reducers: {
    setQuery: (state, action: PayloadAction<string>) => {
      state.query = action.payload;
    },
    setSearchType: (state, action: PayloadAction<'smiles' | 'name'>) => {
      state.searchType = action.payload;
    },
    setFilters: (state, action: PayloadAction<PropertyFilters>) => {
      state.filters = action.payload;
    },
    addToHistory: (state, action: PayloadAction<Omit<SearchHistory, 'id' | 'timestamp'>>) => {
      const newEntry: SearchHistory = {
        ...action.payload,
        id: Date.now().toString(),
        timestamp: Date.now(),
      };
      state.history.unshift(newEntry);
      // Keep only last 10 searches
      if (state.history.length > 10) {
        state.history = state.history.slice(0, 10);
      }
      // Persist to localStorage
      saveHistoryToStorage(state.history);
    },
    clearHistory: state => {
      state.history = [];
      // Clear from localStorage
      saveHistoryToStorage([]);
    },
  },
});

export const { setQuery, setSearchType, setFilters, addToHistory, clearHistory } =
  searchSlice.actions;
