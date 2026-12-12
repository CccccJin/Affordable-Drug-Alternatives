import React, { useState } from 'react';
import {
  LinearProgress,
  Typography,
  Box,
  Alert,
  Pagination,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  TextField,
  InputAdornment,
  Button,
  Card,
  Skeleton,
  useTheme,
  alpha,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import DownloadIcon from '@mui/icons-material/FileDownloadOutlined';
import ScienceIcon from '@mui/icons-material/ScienceOutlined';
import type { SearchResponse, Compound } from '../../types/api';
import { CompoundCard } from './CompoundCard';
import type { SubstitutabilitySummary } from '../../hooks/useSubstitutabilitySummaries';
import { useCorpusProgress } from '../../hooks/useCorpusProgress';
import { ExportDialog } from '../export/ExportDialog';

interface ResultsListProps {
  results: SearchResponse | null;
  isLoading: boolean;
  onViewDetails?: (compound: Compound) => void;
  currentPage?: number;
  onlyIndexed?: boolean;
  summaries?: ReadonlyMap<string, SubstitutabilitySummary>;
  onPageChange?: (page: number) => void;
  onSortChange?: (sortBy: string) => void;
  sortBy?: string;
  sortStatus?: React.ReactNode;
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
}

const PAGE_SIZE = 20;
const RESULTS_GRID_SX = {
  display: 'grid',
  gridTemplateColumns: {
    xs: '1fr',
    sm: 'repeat(2, 1fr)',
    md: 'repeat(3, 1fr)',
  },
  gap: 3,
} as const;

const SkeletonCard: React.FC = () => (
  <Card elevation={0} sx={{ p: 2.5 }}>
    <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 2 }}>
      <Skeleton variant="text" width="55%" height={26} />
      <Skeleton variant="rounded" width={56} height={22} sx={{ borderRadius: 999 }} />
    </Box>
    <Skeleton variant="rounded" height={130} sx={{ mb: 2, borderRadius: 3 }} />
    <Skeleton variant="text" width="90%" />
    <Skeleton variant="text" width="65%" />
  </Card>
);

/** Bytes as MB, because the corpus is measured in megabytes and always will be. */
const formatBytes = (n: number): string => `${(n / 1024 / 1024).toFixed(1)} MB`;

export const ResultsList: React.FC<ResultsListProps> = ({
  results,
  isLoading,
  onViewDetails,
  currentPage = 1,
  onlyIndexed = false,
  summaries,
  onPageChange,
  onSortChange,
  sortBy = 'similarity',
  sortStatus,
  searchQuery = '',
  onSearchQueryChange,
}) => {
  const theme = useTheme();
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  // null means "export everything on screen"; a compound means just that one.
  const [exportSubject, setExportSubject] = useState<Compound | null>(null);
  const visible = results?.results ?? [];
  const corpusProgress = useCorpusProgress();

  const pageCount = Math.ceil(visible.length / PAGE_SIZE);
  const page = Math.min(currentPage, Math.max(1, pageCount));
  const start = (page - 1) * PAGE_SIZE;
  const pageResults = visible.slice(start, start + PAGE_SIZE);
  const grid = React.useRef<HTMLDivElement>(null);
  const paging = React.useRef(false);

  React.useLayoutEffect(() => {
    // Only explicit paging moves the reader. Filtering must keep input focus.
    if (!paging.current) return;
    paging.current = false;
    grid.current?.focus({ preventScroll: true });
    grid.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [page]);

  const handleSearchQueryChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    onSearchQueryChange?.(event.target.value);
  };

  // Loading state — skeleton grid keeps layout stable
  if (isLoading) {
    return (
      <Box aria-busy="true">
        <Typography role="status" variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          {corpusProgress
            ? `Downloading the compound library — ${formatBytes(corpusProgress.loaded)}${
                corpusProgress.total ? ` of ${formatBytes(corpusProgress.total)}` : ''
              }. Other searches in this tab reuse the library.`
            : 'Searching compounds… this may take a few moments.'}
        </Typography>
        {corpusProgress && corpusProgress.total > 0 && (
          <LinearProgress
            aria-label="Compound library download"
            variant="determinate"
            value={Math.min(100, (corpusProgress.loaded / corpusProgress.total) * 100)}
            sx={{ mb: 3, height: 4, borderRadius: 2 }}
          />
        )}
        <Box sx={RESULTS_GRID_SX}>
          {Array.from({ length: 6 }).map((_, index) => (
            <SkeletonCard key={index} />
          ))}
        </Box>
      </Box>
    );
  }

  const excluded = results?.post_processed?.filtered_out.length ?? 0;
  const exclusionSummary =
    excluded === 1
      ? '1 structural match was excluded by the property filters.'
      : excluded + ' structural matches were excluded by the property filters.';

  // No results state
  if (!results || (!searchQuery && !onlyIndexed && results.count === 0)) {
    return (
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          py: 10,
          textAlign: 'center',
        }}
      >
        <Box
          sx={{
            width: 72,
            height: 72,
            borderRadius: '22px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            mb: 3,
            backgroundColor: alpha(theme.palette.primary.main, 0.07),
            color: 'primary.main',
          }}
        >
          <ScienceIcon sx={{ fontSize: 34 }} />
        </Box>
        <Typography variant="h5" component="h2" gutterBottom>
          No compounds found
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 420 }}>
          {excluded > 0 ? (
            (excluded > 1 ? 'All ' : '') + exclusionSummary
          ) : results?.best_similarity != null &&
            results.threshold != null &&
            results.best_similarity < results.threshold ? (
            <>
              Nothing in the demo corpus reaches the {results.threshold.toFixed(2)} Tanimoto
              threshold. The closest is <strong>{results.best_similarity.toFixed(3)}</strong>.
            </>
          ) : (
            'Try another name or relax the property filters.'
          )}
        </Typography>
      </Box>
    );
  }

  return (
    <Box>
      {/* Toolbar */}
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          mb: { xs: 1.5, sm: 3 },
          flexWrap: 'wrap',
          gap: { xs: 1, sm: 2 },
        }}
      >
        <Typography variant="body2" color="text.secondary" sx={{ display: { xs: 'none', sm: 'block' } }}>
          <Box component="strong" sx={{ color: 'text.primary', fontWeight: 700 }}>
            {visible.length}
          </Box>{' '}
          {visible.length === 1 ? 'compound' : 'compounds'} {onlyIndexed ? 'shown' : 'found'}
        </Typography>

        <Box sx={{
          display: { xs: 'grid', sm: 'flex' }, gridTemplateColumns: 'minmax(0, 1fr) auto',
          width: { xs: '100%', sm: 'auto' }, gap: { xs: 1, sm: 1.5 }, alignItems: 'center', flexWrap: 'wrap',
        }}>
          <TextField
            size="small"
            placeholder="Name, ID or SMILES"
            helperText="SMILES are case-sensitive."
            value={searchQuery}
            onChange={handleSearchQueryChange}
            // `inputProps`, not `aria-label` on the TextField: the latter lands
            // on the outer FormControl and never reaches the <input>, so the
            // field still announced as blank. Verified against the rendered DOM.
            inputProps={{
              'aria-label': 'Filter these results by name, ChEMBL id or SMILES',
              spellCheck: false,
              autoCapitalize: 'none',
            }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            }}
            sx={{ minWidth: { xs: 0, sm: 200 }, gridColumn: '1 / -1' }}
          />

          <FormControl size="small" sx={{ minWidth: { xs: 0, sm: 170 } }}>
            <InputLabel id="sort-results">Sort by</InputLabel>
            <Select
              value={sortBy}
              labelId="sort-results"
              label="Sort by"
              sx={{ fontSize: { xs: '0.875rem', sm: '1rem' } }}
              onChange={event => onSortChange?.(event.target.value)}
            >
              <MenuItem value="similarity">Similarity (high to low)</MenuItem>
              <MenuItem value="name">Compound name</MenuItem>
              <MenuItem value="molecular_weight">Molecular weight</MenuItem>
            </Select>
          </FormControl>

          <Button
            variant="outlined"
            disabled={visible.length === 0}
            startIcon={<DownloadIcon />}
            sx={{ minHeight: 40, '& .MuiButton-startIcon': { display: { xs: 'none', sm: 'inherit' } } }}
            onClick={() => {
              setExportSubject(null);
              setExportDialogOpen(true);
            }}
            size="medium"
          >
            Export
          </Button>
        </Box>
      </Box>

      {sortStatus}
      {visible.length === 0 && (
        <Alert
          severity="info"
          role="status"
          action={
            searchQuery ? (
              <Button onClick={() => onSearchQueryChange?.('')}>Clear result filter</Button>
            ) : undefined
          }
        >
          No matches in these results
        </Alert>
      )}

      {/* Results Grid */}
      <Box
        ref={grid}
        role="region"
        aria-label={pageResults.length
          ? 'Compounds ' + (start + 1) + ' to ' + (start + pageResults.length) + ' of ' + visible.length
          : 'Compounds'}
        tabIndex={-1}
        sx={{ ...RESULTS_GRID_SX, scrollMarginTop: '84px' }}
      >
        {pageResults.map((compound, index) => (
          <Box
            key={compound.chembl_id}
            className="anim-fade-up"
            sx={{ animationDelay: `${Math.min(index, 8) * 0.05}s`, display: 'flex' }}
          >
            <CompoundCard
              compound={compound}
              substitutability={summaries?.get(compound.chembl_id)}
              onViewDetails={onViewDetails}
              onExport={subject => {
                setExportSubject(subject);
                setExportDialogOpen(true);
              }}
              showProperties={true}
            />
          </Box>
        ))}
      </Box>

      {/* Pagination */}
      {pageCount > 1 && (
        <Box sx={{ display: 'flex', justifyContent: 'center', mt: 5 }}>
          <Pagination
            count={pageCount}
            page={page}
            onChange={(_, next) => {
              if (next === page || !onPageChange) return;
              paging.current = true;
              onPageChange(next);
            }}
            color="primary"
            size="large"
          />
        </Box>
      )}

      {/* Post-processing Info */}
      {excluded > 0 && (
        <Alert severity="info" sx={{ mt: 4 }}>
          <Typography variant="body2">{exclusionSummary}</Typography>
        </Alert>
      )}

      {/* Export Dialog */}
      <ExportDialog
        compounds={exportSubject ? [exportSubject] : visible}
        open={exportDialogOpen}
        onClose={() => setExportDialogOpen(false)}
      />
    </Box>
  );
};
