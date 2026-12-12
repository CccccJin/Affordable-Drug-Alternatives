import { useId, useState } from 'react';
import {
  Box,
  Button,
  Collapse,
  IconButton,
  Paper,
  Slider,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import ClearIcon from '@mui/icons-material/Clear';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import TuneIcon from '@mui/icons-material/TuneOutlined';
import { appliedFilters, properties } from '../../services/search/propertyFilters';
import type { PropertyFilters } from '../../types/api';

interface Props {
  filters: PropertyFilters;
  canSubmit: boolean;
  onFiltersChange: (filters: PropertyFilters) => void;
}

export function AdvancedPropertyFilters({ filters, onFiltersChange, canSubmit }: Props) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const active = appliedFilters(filters);

  function change(key: keyof PropertyFilters, value?: number) {
    const next = { ...filters };
    if (value == null) delete next[key];
    else next[key] = value;
    onFiltersChange(next);
  }

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        flexWrap="wrap"
        gap={1}
      >
        <Typography component="h2" variant="h6">
          <Button
            type="button"
            aria-expanded={expanded}
            aria-controls={id}
            aria-label={expanded ? 'Collapse property filters' : 'Expand property filters'}
            startIcon={<TuneIcon />}
            endIcon={<ExpandMoreIcon sx={{ transform: expanded ? 'rotate(180deg)' : 'none' }} />}
            sx={{ typography: 'inherit', color: 'text.primary', fontWeight: 600 }}
            onClick={() => setExpanded(value => !value)}
          >
            Property filters{active.length ? ' (' + active.length + ')' : ''}
          </Button>
        </Typography>
        {!!active.length && (
          <Button type="button" size="small" onClick={() => onFiltersChange({})}>
            Clear all filters
          </Button>
        )}
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        {expanded
          ? 'Leave either limit blank for an open range. Enter exact values or use the sliders. Compounds with a missing value stay in the results.'
          : active.map(p => p.label).join(' · ') ||
            'Limit results by molecular weight, LogP, hydrogen bonding, surface area or flexibility.'}
      </Typography>
      <Collapse in={expanded} id={id}>
        <Box
          sx={{
            mt: 2,
            display: 'grid',
            gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' },
            gap: 2,
          }}
        >
          {properties.map(({ label, minimum, maximum, unit, slider, whole }) => {
            const [start, end, step] = slider;
            const low = filters[minimum],
              high = filters[maximum];
            const used = low != null || high != null;
            // MUI orders the handles by value. Keep an unbounded end beyond
            // the typed value even when it exceeds the suggested range.
            const min = start < 0 ? Math.min(start, low ?? start, (high ?? end) - step) : start;
            const max = Math.max(end, high ?? end, (low ?? start) + step);
            const reversed = low != null && high != null && low > high;
            const bounds = [minimum, maximum];
            const name = (idx: number) => label + (idx ? ' maximum' : ' minimum');
            return (
              <Box
                key={minimum}
                role="group"
                aria-label={label}
                sx={{
                  p: { xs: 1.5, sm: 2 },
                  borderRadius: '14px',
                  border: 1,
                  borderColor: used ? 'primary.main' : 'divider',
                }}
              >
                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                  minHeight={36}
                >
                  <Typography variant="body2" fontWeight={600}>
                    {label}
                    {unit && ' (' + unit + ')'}
                  </Typography>
                  {used && (
                    <IconButton
                      type="button"
                      size="small"
                      aria-label={'Clear ' + label.toLowerCase()}
                      onClick={() => {
                        const next = { ...filters };
                        delete next[minimum];
                        delete next[maximum];
                        onFiltersChange(next);
                      }}
                    >
                      <ClearIcon fontSize="small" />
                    </IconButton>
                  )}
                </Stack>
                <Box sx={{ px: 1.25, py: 0.75 }}>
                  {!reversed && (
                    <Slider
                      getAriaLabel={name}
                      valueLabelDisplay="auto"
                      min={min}
                      max={max}
                      step={step}
                      value={[low ?? min, high ?? max]}
                      disableSwap
                      getAriaValueText={(value, i) =>
                        filters[bounds[i]] == null
                          ? i
                            ? 'No maximum'
                            : 'No minimum'
                          : [value, unit].filter(Boolean).join(' ')
                      }
                      onChange={(_, values, activeThumb) => {
                        if (Array.isArray(values)) change(bounds[activeThumb], values[activeThumb]);
                      }}
                    />
                  )}
                </Box>
                <Stack direction="row" gap={1.5} sx={{ mt: 1 }}>
                  {bounds.map((key, index) => (
                    <TextField
                      key={key}
                      onInvalid={() => setExpanded(true)}
                      label={index ? 'Max' : 'Min'}
                      fullWidth
                      type="number"
                      value={filters[key] ?? ''}
                      placeholder="Any"
                      size="small"
                      onChange={e =>
                        change(key, e.target.value === '' ? undefined : Number(e.target.value))
                      }
                      slotProps={{
                        inputLabel: { shrink: true },
                        htmlInput: {
                          'aria-label': name(index),
                          min: start < 0 ? undefined : 0,
                          step: whole ? 1 : 'any',
                        },
                      }}
                    />
                  ))}
                </Stack>
              </Box>
            );
          })}
        </Box>
        <Button
          type="submit"
          variant="contained"
          disabled={!canSubmit}
          fullWidth
          sx={{ mt: 2.5, py: 1.25 }}
        >
          Apply filters and search
        </Button>
      </Collapse>
    </Paper>
  );
}
