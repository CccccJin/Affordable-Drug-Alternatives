import React from 'react';
import {
  Alert,
  Link as MuiLink,
  TextField,
  Button,
  Box,
  Typography,
  Paper,
  Stack,
  useTheme,
  alpha,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import BoltIcon from '@mui/icons-material/BoltOutlined';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, Link as RouterLink } from 'react-router-dom';
import type { RootState } from '../../store/store';
import { setQuery, setSearchType, setFilters } from '../../store/slices/searchSlice';
import { smilesProblem } from '../../services/search/smiles';
import { filterProblem } from '../../services/search/propertyFilters';
import { searchParamsFor } from '../../hooks/useSearch';
import { HistoryPreference } from '../history/HistoryPreference';
import { AdvancedPropertyFilters } from '../filters/AdvancedPropertyFilters';
import { serifStack } from '../../styles/theme';

declare const __CORPUS_SIZE__: number;
const corpusSize = typeof __CORPUS_SIZE__ === 'number' ? __CORPUS_SIZE__.toLocaleString('en-US') : 'the';

export const SearchForm: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const theme = useTheme();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { query, searchType, filters } = useSelector((state: RootState) => state.search);

  const invalidStructure = searchType === 'smiles' ? smilesProblem(query) : null;
  const problem = filterProblem(filters);
  const canSubmit = !!query.trim() && !problem && !invalidStructure;
  const handleSearch = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    navigate('/results?' + searchParamsFor(query, searchType, false, filters), {
      state: { recordSearch: true },
    });
  };

  const segmentSx = (selected: boolean) => ({
    flex: 1,
    borderRadius: '9px',
    px: { xs: 0.4, sm: 2 },
    py: 0.9,
    lineHeight: 1.4,
    minHeight: 42,
    fontSize: '0.85rem',
    fontWeight: 600,
    textTransform: 'none' as const,
    color: selected ? 'text.primary' : 'text.secondary',
    backgroundColor: selected ? 'background.paper' : 'transparent',
    boxShadow: selected ? '0 1px 3px rgba(16,16,24,0.12)' : 'none',
    '&:hover': {
      backgroundColor: selected ? 'background.paper' : alpha(theme.palette.text.primary, 0.04),
    },
  });

  return (
    <Box
      component="section"
      id="search-workspace"
      sx={{
        maxWidth: 980,
        mx: 'auto',
        px: { xs: embedded ? 2 : 0, sm: 3 },
        pt: { xs: embedded ? 4 : 0, sm: 4 },
        pb: 2,
        scrollMarginTop: 84,
      }}
    >
      <Box sx={{ maxWidth: 880, mx: 'auto' }}>
        {/* Hero */}
        <Box
          className="anim-fade-up"
          sx={{ textAlign: 'center', mb: { xs: 2.5, md: 4 }, pt: { xs: 0, md: 1 } }}
        >
          <Box
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 0.75,
              px: 1.75,
              py: 0.6,
              mb: { xs: 1.75, sm: 3 },
              borderRadius: 999,
              border: `1px solid ${theme.palette.divider}`,
              backgroundColor: alpha(theme.palette.background.paper, 0.7),
              backdropFilter: 'blur(8px)',
            }}
          >
            <BoltIcon sx={{ fontSize: 14, color: 'primary.main' }} />
            <Typography variant="caption" sx={{ fontWeight: 600, color: 'text.secondary' }}>
              ChEMBL 35 · RDKit
            </Typography>
          </Box>

          <Typography
            variant="h1"
            component={embedded ? 'h2' : 'h1'}
            sx={{
              mb: { xs: 1.25, sm: 2.5 },
              fontSize: 'clamp(1.92rem, 6.1vw, 3.75rem)',
              textWrap: 'balance',
            }}
          >
            Search{' '}
            <Box
              component="em"
              sx={{
                fontFamily: serifStack,
                fontStyle: 'italic',
                fontWeight: 400,
                color: 'primary.main',
                pr: '0.06em',
              }}
            >
              chemical
            </Box>{' '}
            similarity
          </Typography>

          <Typography
            variant="subtitle1"
            component="p"
            sx={{
              color: 'text.secondary',
              fontWeight: 400,
              maxWidth: 560,
              mx: 'auto',
            }}
          >
            Compare structures across {corpusSize} named
            ChEMBL compounds.
          </Typography>
        </Box>

        {/* Search panel */}
        <Box component="form" onSubmit={handleSearch} aria-label="Compound search">
          <Paper
            className="anim-fade-up anim-delay-1"
            elevation={0}
            sx={{
              p: { xs: 1.75, sm: 4 },
              mb: { xs: 2, sm: 3 },
              borderRadius: '22px',
              border: `1px solid ${theme.palette.divider}`,
              backgroundColor: alpha(theme.palette.background.paper, 0.85),
              backdropFilter: 'blur(12px)',
              boxShadow: '0 1px 2px rgba(16,16,24,0.04), 0 12px 32px rgba(16,16,24,0.07)',
            }}
          >
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={2}
              alignItems={{ xs: 'stretch', sm: 'center' }}
              justifyContent="space-between"
              sx={{ mb: { xs: 2, sm: 2.5 } }}
            >
              {/* Segmented search-type control */}
              <Box
                role="group"
                aria-label="Search by"
                sx={{
                  display: 'flex',
                  p: 0.5,
                  borderRadius: '12px',
                  backgroundColor: alpha(theme.palette.text.primary, 0.05),
                  width: { xs: '100%', sm: 320 },
                }}
              >
                <Button
                  type="button"
                  onClick={() => dispatch(setSearchType('smiles'))}
                  aria-label="SMILES string"
                  aria-pressed={searchType === 'smiles'}
                  sx={segmentSx(searchType === 'smiles')}
                >
                  SMILES
                  <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                    &nbsp;string
                  </Box>
                </Button>
                <Button
                  type="button"
                  onClick={() => dispatch(setSearchType('name'))}
                  aria-label="Compound name"
                  aria-pressed={searchType === 'name'}
                  sx={segmentSx(searchType === 'name')}
                >
                  <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                    Compound&nbsp;
                  </Box>
                  Name
                </Button>
              </Box>
            </Stack>

            <TextField
              fullWidth
              label={searchType === 'smiles' ? 'SMILES string' : 'Compound name'}
              value={query}
              error={!!invalidStructure}
              helperText={invalidStructure || undefined}
              onChange={event => dispatch(setQuery(event.target.value))}
              slotProps={{
                htmlInput: { autoComplete: 'off', spellCheck: false, autoCapitalize: 'none', enterKeyHint: 'search' },
              }}
              placeholder={
                searchType === 'smiles' ? 'e.g. CC(=O)OC1=CC=CC=C1C(=O)O' : 'e.g. Aspirin'
              }
              sx={{
                mb: 0.5,
                '& .MuiOutlinedInput-input': {
                  fontFamily:
                    searchType === 'smiles'
                      ? '"SF Mono", ui-monospace, Menlo, monospace'
                      : 'inherit',
                  fontSize: '1.05rem',
                  py: 1.9,
                },
              }}
            />

            <Box sx={{ mb: 1.25 }}><HistoryPreference /></Box>
            <Button
              variant="contained"
              size="large"
              startIcon={<SearchIcon />}
              type="submit"
              disabled={!canSubmit}
              fullWidth
              sx={{ py: 1.6, fontSize: '1rem', px: 1.5 }}
            >
              Search compounds
            </Button>
            <Button
              component={RouterLink}
              fullWidth
              variant="outlined"
              sx={{ mt: 1.5, py: 1.25 }}
              to={
                searchType === 'name' && query.trim()
                  ? '/alternatives?drug=' + encodeURIComponent(query.trim())
                  : '/alternatives'
              }
            >
              Look up FDA products
            </Button>
          </Paper>

          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mb: 3 }}>
            <Typography variant="body2" sx={{ alignSelf: 'center' }}>
              Try:
            </Typography>
            {['Aspirin', 'Ibuprofen', 'Atorvastatin'].map(name => (
              <Button
                key={name}
                size="small"
                variant="outlined"
                onClick={() => {
                  dispatch(setSearchType('name'));
                  dispatch(setQuery(name));
                }}
              >
                {name}
              </Button>
            ))}
          </Stack>
          {problem && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              {problem}
            </Alert>
          )}
          <Box className="anim-fade-up anim-delay-3">
            <AdvancedPropertyFilters
              filters={filters}
              canSubmit={canSubmit}
              onFiltersChange={next => dispatch(setFilters(next))}
            />
          </Box>
        </Box>
      </Box>

      <Box sx={{ maxWidth: 1040, mx: 'auto', mt: 3 }}>
        <Box component="details" sx={{ color: 'text.secondary', mb: 2 }}>
          <Box component="summary" sx={{ cursor: 'pointer', py: 1 }}>
            How search works
          </Box>
          <Typography variant="body2">
            Morgan/Tanimoto structural similarity runs in your browser on a named ChEMBL subset. Use
            the{' '}
            <MuiLink component={RouterLink} to="/alternatives">
              therapeutic equivalence lookup
            </MuiLink>{' '}
            for FDA records. Structural similarity alone cannot establish equivalence. This is not
            medical advice.
          </Typography>
        </Box>
        <MuiLink
          variant="body2"
          href="https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/main/Changjin/README.md"
          target="_blank"
          rel="noreferrer"
        >
          Project methods and data sources
        </MuiLink>
      </Box>
    </Box>
  );
};
