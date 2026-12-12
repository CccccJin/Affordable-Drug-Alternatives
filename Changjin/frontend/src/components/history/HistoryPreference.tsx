import { useId } from 'react';
import { Box, Checkbox, FormControlLabel, Typography } from '@mui/material';
import { setRememberSearches, useRememberSearches } from '../../hooks/useSearchHistory';

export function HistoryPreference({ detail = false }: { detail?: boolean }) {
  const { value, temporary } = useRememberSearches();
  const id = useId();
  const note = detail || !value || temporary;
  return (
    <Box>
      <FormControlLabel
        sx={{ mr: 0, color: 'text.secondary' }}
        control={
          <Checkbox
            size="small"
            checked={value}
            onChange={event => setRememberSearches(event.target.checked)}
            slotProps={{ input: { 'aria-describedby': note ? id : undefined } }}
          />
        }
        label={<Typography variant="body2">Remember structure searches</Typography>}
      />
      {note && (
        <Typography variant="caption" color="text.secondary" component="p" id={id}>
          {temporary ? 'This preference applies only in this tab. ' : ''}
          {value
            ? 'The site keeps up to 10 searches in this browser. '
            : 'New searches will stay out of this list. '}
          Your browser may still save results URLs in its own history.
        </Typography>
      )}
    </Box>
  );
}
