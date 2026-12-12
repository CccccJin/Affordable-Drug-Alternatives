import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  Box,
  Typography,
  Button,
  Alert,
  Chip,
  Stack,
  Tabs,
  Tab,
  CircularProgress,
  useTheme,
  alpha,
} from '@mui/material';
import SparkleIcon from '@mui/icons-material/AutoAwesome';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import type { RootState } from '../../store/store';
import { setSelectedCompound } from '../../store/slices/resultsSlice';
import { ResultsList } from './ResultsList';
import { SimilarityCaveat } from './SimilarityCaveat';
import { CompoundDetails } from './CompoundDetails';
/** Behind the Analytics tab, and the rest of this page's recharts weight. */
const AnalyticsDashboard = lazy(() =>
  import('../charts/AnalyticsDashboard').then(m => ({ default: m.AnalyticsDashboard })));
import { useQuery } from '@tanstack/react-query';
import { compoundQuery, readFilters } from '../../hooks/useSearch';
import { withLoadedDescriptors } from '../../services/api/staticSearchApi';
import type { Compound } from '../../types/api';
import { NameChoices } from '../search/NameChoices';
import { AmbiguousCompoundName } from '../../services/api/staticSearchApi';
import { useDescriptors } from '../../hooks/useDescriptors';
import { monoStack } from '../../styles/theme';

export const SearchResults: React.FC = () => {
  const theme = useTheme();
  const [searchParams, setSearchParams] = useSearchParams();
  const dispatch = useDispatch();
  const searchState = useSelector((state: RootState) => state.search);
  const selectedCompound = useSelector(
    (state: RootState) => state.results.selectedCompound
  );

  // Get search parameters from URL or Redux state
  const query = searchParams.get('query') || searchState.query;
  const searchType =
    (searchParams.get('type') as 'smiles' | 'name') || searchState.searchType;
  const useAI = searchParams.get('ai') === 'true';

  const [currentPage, setCurrentPage] = useState(1);
  const [sortBy, setSortBy] = useState('similarity');
  const descriptors = useDescriptors(sortBy === 'molecular_weight');
  const [filterQuery, setFilterQuery] = useState('');
  const [activeTab, setActiveTab] = useState(0);
  const filters = React.useMemo(() => readFilters(searchParams), [searchParams]);
  const { data: results, isLoading, error, refetch } = useQuery(compoundQuery(query, searchType, useAI, filters));

  const handleViewDetails = (compound: Compound) => {
    dispatch(setSelectedCompound(compound));
  };

  const handleCloseDetails = () => {
    dispatch(setSelectedCompound(null));
  };

  const handlePageChange = (page: number) => {
    setCurrentPage(page);

  };

  const handleSortChange = (newSortBy: string) => {
    setSortBy(newSortBy);
    setCurrentPage(1);
  };

  useEffect(() => {
    setCurrentPage(1);
    setFilterQuery('');
    dispatch(setSelectedCompound(null));
  }, [dispatch, searchParams]);

  const visibleResults = React.useMemo(() => {
    if (!results) {
      return null;
    }

    const normalizedFilter = filterQuery.trim().toLowerCase();
    const filtered = normalizedFilter
      ? results.results.filter(
          (compound) =>
            compound.chembl_id.toLowerCase().includes(normalizedFilter) ||
            (compound.pref_name || '').toLowerCase().includes(normalizedFilter) ||
            compound.smiles.toLowerCase().includes(normalizedFilter)
        )
      : results.results;

    const hydrated = descriptors.ready ? withLoadedDescriptors(filtered) : filtered;
    const sorted = [...hydrated].sort((left, right) => {
      if (sortBy === 'name') {
        return (left.pref_name || left.chembl_id).localeCompare(
          right.pref_name || right.chembl_id
        );
      }

      if (sortBy === 'molecular_weight') {
        return (left.molecular_weight ?? Infinity) - (right.molecular_weight ?? Infinity);
      }

      return right.similarity - left.similarity;
    });

    return {
      ...results,
      count: sorted.length,
      results: sorted,
    };
  }, [filterQuery, results, sortBy, descriptors.ready]);

  const activeFilterEntries = Object.entries(filters);

  return (
    <Box>
      <Button component={RouterLink} to="/search" sx={{ mb: 2 }}>← New search</Button>
      {/* Search summary */}
      <Box className="anim-fade-up" sx={{ mb: 4 }}>
        <Typography variant="overline" sx={{ color: 'primary.main', display: 'block', mb: 0.5 }}>
          Results
        </Typography>
        <Typography variant="h2" component="h1" sx={{ mb: 2 }}>
          Similar compounds
        </Typography>

        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
          <Chip
            label={query}
            sx={{
              fontFamily: searchType === 'smiles' ? monoStack : 'inherit',
              fontWeight: 600,
              maxWidth: 420,
              backgroundColor: alpha(theme.palette.primary.main, 0.08),
              color: 'primary.dark',
            }}
          />
          <Chip
            label={searchType === 'smiles' ? 'SMILES' : 'Name'}
            size="small"
            variant="outlined"
          />
          {useAI && (
            <Chip
              icon={<SparkleIcon sx={{ fontSize: 15 }} />}
              label="AI (ChemBERTa) — backend only"
              size="small"
              color="primary"
              variant="outlined"
            />
          )}
          {activeFilterEntries.map(([key, value]) => (
            <Chip
              key={key}
              label={`${key}: ${value}`}
              size="small"
              variant="outlined"
              sx={{ color: 'text.secondary' }}
            />
          ))}
        </Stack>
      </Box>

      <SimilarityCaveat />

      {/* Tabs */}
      <Box
        className="anim-fade-up anim-delay-1"
        sx={{ borderBottom: `1px solid ${theme.palette.divider}`, mb: 4 }}
      >
        <Tabs
          value={activeTab}
          onChange={(_event, newValue) => setActiveTab(newValue)}
          aria-label="Result views"
        >
          <Tab label={`Compounds (${visibleResults?.count || 0})`} />
          <Tab label="Analytics" />
        </Tabs>
      </Box>

      {/* Tab content */}
      <Box className="anim-fade-up anim-delay-2">
        {error instanceof AmbiguousCompoundName ? (
          <Alert severity="info">{error.message}
            <NameChoices choices={error.choices} onPick={id => {
              const next = new URLSearchParams(searchParams);
              next.set('query', id);
              next.set('type', 'name');
              setSearchParams(next);
            }} />
          </Alert>
        ) : error ? (
          <Alert severity="error" action={<Button onClick={() => void refetch()}>Retry search</Button>}>
            <Typography fontWeight={600}>Search failed</Typography>
            {error.message}
          </Alert>
        ) : activeTab === 0 ? (
          <ResultsList
            results={visibleResults}
            isLoading={isLoading}
            onViewDetails={handleViewDetails}
            currentPage={currentPage}
            totalPages={Math.ceil((visibleResults?.count || 0) / 20)}
            onPageChange={handlePageChange}
            onSortChange={handleSortChange}
            sortBy={sortBy}
            searchQuery={filterQuery}
            onSearchQueryChange={value => { setFilterQuery(value); setCurrentPage(1); }}
          />
        ) : (
          <Suspense fallback={<Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}><CircularProgress size={24} /></Box>}>
            {isLoading ? <Box role="status" sx={{ py: 6 }}>Loading search results…</Box> : <AnalyticsDashboard compounds={visibleResults?.results || []} />}
          </Suspense>
        )}
      </Box>

      {/* Compound Details Modal */}
      <CompoundDetails
        compound={selectedCompound}
        open={!!selectedCompound}
        onClose={handleCloseDetails}
      />

      <Box component="details" sx={{ mt: 3, color: 'text.secondary' }}>
        <Box component="summary" sx={{ cursor: 'pointer', py: 1 }}>Search method and coverage</Box>
        <Typography variant="body2">Morgan/Tanimoto (ECFP4, radius 2, 1024 bits) over the named ChEMBL subset. Analytics reflect the current filtered results, up to 50 matches.</Typography>
      </Box>
    </Box>
  );
};
