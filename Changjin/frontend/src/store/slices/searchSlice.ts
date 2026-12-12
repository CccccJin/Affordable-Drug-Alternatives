import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { PropertyFilters } from '../../types/api';
export type { PropertyFilters };

interface SearchState {
  query: string;
  searchType: 'smiles' | 'name';
  filters: PropertyFilters;
}

const initialState: SearchState = {
  query: '',
  searchType: 'name',
  filters: {},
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
  },
});

export const { setQuery, setSearchType, setFilters } = searchSlice.actions;
