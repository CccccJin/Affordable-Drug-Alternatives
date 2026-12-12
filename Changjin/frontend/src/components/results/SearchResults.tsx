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
import { Link as RouterLink, useLocation, useSearchParams } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import ClearIcon from '@mui/icons-material/Clear';
import { addToHistory } from '../../hooks/useSearchHistory';
import { setFilters, setQuery, setSearchType } from '../../store/slices/searchSlice';
import { DescriptorStatus } from '../common/DescriptorStatus';
import { LoadBoundary, SectionUnavailable } from '../common/LoadBoundary';
import { ResultsList } from './ResultsList';
import { SimilarityCaveat } from './SimilarityCaveat';
import { CompoundDetails } from './CompoundDetails';
/** Behind the Analytics tab, and the rest of this page's recharts weight. */
const AnalyticsDashboard = lazy(() =>
  import('../charts/AnalyticsDashboard').then(m => ({ default: m.AnalyticsDashboard }))
);
import { useQuery } from '@tanstack/react-query';
import { appliedFilters } from '../../services/search/propertyFilters';
import {
  compoundQuery,
  readSearchLink,
  searchParamsFor,
  type StructureSearch,
} from '../../hooks/useSearch';
import { withLoadedDescriptors } from '../../services/api/staticSearchApi';
import type { Compound } from '../../types/api';
import { NameChoices } from '../search/NameChoices';
import { AmbiguousCompoundName } from '../../services/api/staticSearchApi';
import { useSubstitutabilitySummaries } from '../../hooks/useSubstitutabilitySummaries';
import { useDescriptors } from '../../hooks/useDescriptors';
import { monoStack } from '../../styles/theme';

export const SearchResults: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const dispatch = useDispatch();
  const link = React.useMemo(() => readSearchLink(searchParams), [searchParams]);
  return (
    <Box>
      <Button
        component={RouterLink}
        to="/search"
        sx={{ mb: { xs: 0.25, sm: 2 } }}
        onClick={() => {
          const draft = 'error' in link ? link.draft : link;
          if (!draft) return;
          dispatch(setQuery(draft.query));
          dispatch(setSearchType(draft.searchType));
          dispatch(setFilters(draft.filters));
        }}
      >
        ← New search
      </Button>
      <Typography variant="h2" component="h1" sx={{ mb: { xs: 1, sm: 2 } }}>
        Similar compounds
      </Typography>
      {'error' in link ? (
        <Alert severity="warning">
          <Typography fontWeight={600}>{link.title}</Typography>
          {link.error}
          {link.action && (
            <Box sx={{ mt: 1 }}>
              <Button
                variant="outlined"
                size="small"
                onClick={() => link.action && setSearchParams(link.action.params)}
              >
                {link.action.label}
              </Button>
            </Box>
          )}
        </Alert>
      ) : (
        <ResultViews key={searchParams.toString()} {...link} />
      )}
    </Box>
  );
};

function ResultViews({ query, searchType, filters }: StructureSearch) {
  const theme = useTheme();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const recorded = React.useRef<string | null>(null);
  const [selectedCompound, setSelectedCompound] = useState<Compound | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [sortBy, setSortBy] = useState('similarity');
  const descriptors = useDescriptors(sortBy === 'molecular_weight');
  const [filterQuery, setFilterQuery] = useState('');
  const [onlyIndexed, setOnlyIndexed] = useState(false);
  const [activeTab, setActiveTab] = useState(0);
  const {
    data: results,
    isLoading,
    error,
    refetch,
  } = useQuery(compoundQuery(query, searchType, false, filters));

  // Only a submitted search that the visitor stayed to see enters local history.
  // Consume the submission on success so reload and back never record it twice.
  useEffect(() => {
    if (!results || !location.state?.recordSearch || recorded.current === location.key) return;
    recorded.current = location.key;
    addToHistory({ query, type: searchType, filters });
    setSearchParams(searchParams, { replace: true, state: null, preventScrollReset: true });
  }, [filters, location, query, results, searchParams, searchType, setSearchParams]);

  const handleSortChange = (newSortBy: string) => {
    setSortBy(newSortBy);
    setCurrentPage(1);
  };

  const textResults = React.useMemo(() => {
    if (!results) {
      return null;
    }

    const normalizedFilter = filterQuery.trim().toLowerCase();
    const filtered = normalizedFilter
      ? results.results.filter(
          compound =>
            compound.chembl_id.toLowerCase().includes(normalizedFilter) ||
            (compound.pref_name || '').toLowerCase().includes(normalizedFilter) ||
            compound.smiles.includes(filterQuery.trim())
        )
      : results.results;

    return { ...results, count: filtered.length, results: filtered };
  }, [filterQuery, results]);

  const summaries = useSubstitutabilitySummaries(textResults?.results ?? []);
  // Butina resolves equal neighbour counts using input position. Analytics
  // keeps the original ranking after filtering, independent of the list order.
  const visibleResults = React.useMemo(() => {
    if (!onlyIndexed || !textResults) return textResults;
    const indexed = textResults.results.filter(row => summaries.has(row.chembl_id));
    return { ...textResults, results: indexed, count: indexed.length };
  }, [onlyIndexed, textResults, summaries]);

  const listResults = React.useMemo(() => {
    if (!visibleResults) return null;
    const rows = visibleResults.results;
    const hydrated = descriptors.ready ? withLoadedDescriptors(rows) : rows;
    const sorted = [...hydrated].sort((left, right) => {
      if (sortBy === 'name') {
        return (left.pref_name || left.chembl_id).localeCompare(right.pref_name || right.chembl_id);
      }

      if (sortBy === 'molecular_weight' && descriptors.ready) {
        return (left.molecular_weight ?? Infinity) - (right.molecular_weight ?? Infinity);
      }

      return right.similarity - left.similarity;
    });

    return { ...visibleResults, results: sorted };
  }, [visibleResults, sortBy, descriptors.ready]);

  const activeFilterEntries = appliedFilters(filters);

  return (
    <Box>
      <Box className="anim-fade-up" sx={{ mb: { xs: 1.5, sm: 3 } }}>
        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
          <Chip
            label={query}
            sx={{
              fontFamily: searchType === 'smiles' ? monoStack : 'inherit',
              fontWeight: 600,
              maxWidth: '100%',
              height: 'auto',
              '& .MuiChip-label': { py: 0.75, whiteSpace: 'normal', overflowWrap: 'anywhere' },
              backgroundColor: alpha(theme.palette.primary.main, 0.08),
              color: 'primary.dark',
            }}
          />
          <Chip
            label={searchType === 'smiles' ? 'SMILES' : 'Name'}
            size="small"
            variant="outlined"
          />
          {activeFilterEntries.map(({ label, minimum, maximum }) => (
            <Chip
              component="button"
              key={minimum}
              label={label}
              aria-label={'Remove ' + label}
              icon={<ClearIcon />}
              size="small"
              variant="outlined"
              onClick={() => {
                const next = new URLSearchParams(searchParams);
                next.delete(minimum);
                next.delete(maximum);
                setSearchParams(next);
              }}
              sx={{
                color: 'text.secondary',
                maxWidth: '100%',
                height: 'auto',
                '& .MuiChip-label': { py: 0.5, whiteSpace: 'normal', overflowWrap: 'anywhere' },
              }}
            />
          ))}
          {activeFilterEntries.length > 0 && (
            <Button
              size="small"
              onClick={() => setSearchParams(searchParamsFor(query, searchType, false))}
            >
              Search without property filters
            </Button>
          )}
        </Stack>
      </Box>

      <SimilarityCaveat />
      {results && results.results.filter(row => row.similarity === 1).length > 1 && (
        <Typography color="text.secondary" variant="body2" sx={{ mb: 2 }}>
          A 100% fingerprint match can occur for different structures or ChEMBL records.
        </Typography>
      )}

      {(summaries.size > 0 || onlyIndexed) && (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 1.5,
            px: 2,
            py: 1.5,
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
            mb: 2,
          }}
        >
          <Typography variant="body2" sx={{ flex: '1 1 280px' }}>
            <strong>{summaries.size}</strong> of {textResults?.count} compound names also appear in
            the FDA indexes. Name matches do not establish equivalence. Select two products to check
            their FDA records.
          </Typography>
          <Button
            size="small"
            variant="outlined"
            aria-pressed={onlyIndexed}
            onClick={() => {
              setOnlyIndexed(v => !v);
              setCurrentPage(1);
            }}
          >
            {onlyIndexed ? 'Show all results' : 'Only names in FDA indexes'}
          </Button>
        </Box>
      )}

      {!!results?.count && (
        <Box
          className="anim-fade-up anim-delay-1"
          sx={{ borderBottom: `1px solid ${theme.palette.divider}`, mb: { xs: 1.5, sm: 3 } }}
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
      )}

      {/* Tab content */}
      <Box className="anim-fade-up anim-delay-2">
        {error instanceof AmbiguousCompoundName ? (
          <Alert severity="info">
            {error.message}
            <NameChoices
              choices={error.choices}
              onPick={id => {
                const next = new URLSearchParams(searchParams);
                next.set('query', id);
                next.set('type', 'name');
                setSearchParams(next, { state: location.state });
              }}
            />
          </Alert>
        ) : error ? (
          <Alert
            severity="error"
            action={<Button onClick={() => void refetch()}>Retry search</Button>}
          >
            <Typography fontWeight={600}>Search failed</Typography>
            {error.message}
          </Alert>
        ) : activeTab === 0 ? (
          <ResultsList
            results={listResults}
            isLoading={isLoading}
            onViewDetails={setSelectedCompound}
            currentPage={currentPage}
            onlyIndexed={onlyIndexed}
            summaries={summaries}
            onPageChange={setCurrentPage}
            onSortChange={handleSortChange}
            sortBy={sortBy}
            sortStatus={
              sortBy === 'molecular_weight' && <DescriptorStatus request={descriptors} sorting />
            }
            searchQuery={filterQuery}
            onSearchQueryChange={value => {
              setFilterQuery(value);
              setCurrentPage(1);
            }}
          />
        ) : (
          <Suspense
            fallback={
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
                <CircularProgress size={24} aria-label="Loading analytics" />
              </Box>
            }
          >
            {visibleResults?.count ? (
              <LoadBoundary fallback={
                <SectionUnavailable>
                  Analytics could not load. The Compounds tab still has your filtered results.
                </SectionUnavailable>
              }>
                <AnalyticsDashboard compounds={visibleResults.results} />
              </LoadBoundary>
            ) : (
              <Alert severity="info">
                No matches in these results. Clear a filter to view analytics.
              </Alert>
            )}
          </Suspense>
        )}
      </Box>

      {/* Compound Details Modal */}
      <CompoundDetails
        compound={selectedCompound}
        open={!!selectedCompound}
        onClose={() => setSelectedCompound(null)}
      />

      <Box component="details" sx={{ mt: 3, color: 'text.secondary' }}>
        <Box component="summary" sx={{ cursor: 'pointer', py: 1 }}>
          Search method and coverage
        </Box>
        <Typography variant="body2">
          Morgan/Tanimoto (ECFP4, radius 2, 1024 bits) over the named ChEMBL subset. Analytics
          reflect the current filtered results, up to 50 matches.
        </Typography>
      </Box>
    </Box>
  );
}
