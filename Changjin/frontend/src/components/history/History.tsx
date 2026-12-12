import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  Chip,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import HistoryIcon from '@mui/icons-material/HistoryOutlined';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/DeleteOutline';
import CloseIcon from '@mui/icons-material/Close';
import CopyIcon from '@mui/icons-material/ContentCopyOutlined';
import { useNavigate } from 'react-router-dom';
import { clearHistory, removeSearch, useSearchHistory } from '../../hooks/useSearchHistory';
import { toggleFavorite, useFavoriteStorage } from '../../hooks/useFavorites';
import { appliedFilters } from '../../services/search/propertyFilters';
import { searchParamsFor } from '../../hooks/useSearch';
import { monoStack } from '../../styles/theme';
import { HistoryPreference } from './HistoryPreference';

const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function History() {
  const navigate = useNavigate();
  const { value: searches, temporary: privateHistory } = useSearchHistory();
  const { value: favorites, temporary: privateFavorites } = useFavoriteStorage();
  const [copyStatus, setCopyStatus] = useState('');

  async function copy(query: string) {
    try {
      await navigator.clipboard.writeText(query);
      setCopyStatus('Query copied.');
    } catch {
      setCopyStatus('Clipboard unavailable. Select the query text to copy it.');
    }
  }

  return (
    <Box sx={{ maxWidth: 880, mx: 'auto' }}>
      <Box className="anim-fade-up" sx={{ mb: 3 }}>
        <Typography variant="overline" color="primary.main">
          Activity
        </Typography>
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          flexWrap="wrap"
          gap={1}
          mb={1}
        >
          <Typography variant="h2" component="h1">
            Search history
          </Typography>
          {searches.length > 0 && (
            <Button
              variant="outlined"
              color="error"
              startIcon={<ClearIcon />}
              onClick={clearHistory}
            >
              Clear history
            </Button>
          )}
        </Stack>
        <HistoryPreference detail />
        {(privateHistory || privateFavorites) && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            Browser storage is unavailable. Changes may last only in this tab. Older saved items may
            remain on this device.
          </Alert>
        )}
      </Box>

      {favorites.length > 0 && (
        <Box component="section" sx={{ mb: 3 }}>
          <Typography variant="h6" component="h2" mb={1}>
            Favorite compounds
          </Typography>
          <Stack direction="row" flexWrap="wrap" gap={1}>
            {favorites.map(id => (
              <Box
                key={id}
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  border: 1,
                  borderColor: 'divider',
                  bgcolor: 'background.paper',
                  borderRadius: '12px',
                  maxWidth: '100%',
                }}
              >
                <Button
                  onClick={() => navigate('/results?' + searchParamsFor(id, 'name', false))}
                  onKeyDown={e => {
                    if (e.key === 'Delete') toggleFavorite(id);
                  }}
                  sx={{ px: 1.5, overflowWrap: 'anywhere', minHeight: 40 }}
                >
                  {id}
                </Button>
                <IconButton
                  aria-label={'Remove ' + id + ' from favorites'}
                  onClick={() => toggleFavorite(id)}
                  sx={{ color: 'text.secondary' }}
                >
                  <CloseIcon fontSize="small" />
                </IconButton>
              </Box>
            ))}
          </Stack>
        </Box>
      )}

      {copyStatus && (
        <Alert onClose={() => setCopyStatus('')} sx={{ mb: 2 }} severity="info">
          {copyStatus}
        </Alert>
      )}
      {searches.length === 0 ? (
        <Card className="anim-fade-up" sx={{ px: 2, py: { xs: 3, sm: 6 }, textAlign: 'center' }}>
          <HistoryIcon sx={{ fontSize: 32, color: 'primary.main', mb: 1 }} />
          <Typography variant="h5" component="h2" gutterBottom>
            No searches yet
          </Typography>
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ maxWidth: 400, mx: 'auto', mb: 2 }}
          >
            Search by compound name, ChEMBL ID or SMILES to explore structural similarity.
          </Typography>
          <Button
            variant="contained"
            startIcon={<SearchIcon />}
            onClick={() => navigate('/search')}
          >
            Start searching
          </Button>
        </Card>
      ) : (
        <>
          <Typography variant="h6" component="h2" mb={1}>
            Recent searches ({searches.length})
          </Typography>
          <Card className="anim-fade-up">
            <List disablePadding aria-label="Recent searches">
              {searches.map((entry, i) => {
                const id = 'search-query-' + i;
                return (
                  <ListItem key={entry.id} disablePadding divider={i < searches.length - 1}>
                    <ListItemButton
                      onClick={() =>
                        navigate(
                          '/results?' +
                            searchParamsFor(entry.query, entry.type, false, entry.filters)
                        )
                      }
                      sx={{ display: 'block', minWidth: 0, py: 2, overflowWrap: 'anywhere' }}
                    >
                      <Stack direction="row" flexWrap="wrap" gap={1} alignItems="center" mb={0.75}>
                        <Chip
                          label={entry.type === 'smiles' ? 'SMILES' : 'Name'}
                          size="small"
                          variant="outlined"
                        />
                        <Typography
                          component="time"
                          variant="caption"
                          color="text.secondary"
                          dateTime={new Date(entry.timestamp).toISOString()}
                        >
                          {timeFormat.format(entry.timestamp)}
                        </Typography>
                      </Stack>
                      <Typography
                        id={id}
                        variant="body2"
                        sx={{
                          fontWeight: 600,
                          fontFamily: entry.type === 'smiles' ? monoStack : 'inherit',
                          userSelect: 'text',
                        }}
                      >
                        {entry.query}
                      </Typography>
                      {appliedFilters(entry.filters ?? {}).map(({ label }) => (
                        <Typography key={label} variant="body2" color="text.secondary">
                          {label}
                        </Typography>
                      ))}
                    </ListItemButton>
                    <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ mr: 1 }}>
                      <Tooltip title="Copy query">
                        <IconButton
                          aria-label={'Copy query ' + (i + 1)}
                          aria-describedby={id}
                          onClick={() => void copy(entry.query)}
                          sx={{ color: 'text.secondary' }}
                        >
                          <CopyIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Remove search">
                        <IconButton
                          aria-label={'Remove search ' + (i + 1)}
                          aria-describedby={id}
                          onClick={() => removeSearch(entry.id)}
                          sx={{ color: 'text.secondary' }}
                        >
                          <ClearIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                  </ListItem>
                );
              })}
            </List>
          </Card>
        </>
      )}
    </Box>
  );
}
