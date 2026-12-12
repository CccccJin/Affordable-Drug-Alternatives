import { useState } from 'react';
import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { DrugNameInput } from './DrugNameInput';

interface Props {
  query: string;
  atc: boolean;
  onSearch: (value: string) => void;
}

/** Editing a draft must not change or re-render the submitted product list. */
export function LookupForm({ query, atc, onSearch }: Props) {
  const [draft, setDraft] = useState(query);
  return (
    <Box component="form" onSubmit={event => {
      event.preventDefault();
      const value = draft.trim();
      setDraft(value);
      onSearch(value);
    }}>
      <Stack direction="row" spacing={1}>
        {atc ? (
          <TextField
            fullWidth
            size="small"
            sx={{ minWidth: 0, bgcolor: 'background.paper', borderRadius: 1 }}
            label="Ingredient or ATC class code"
            placeholder="C10AA or atorvastatin"
            value={draft}
            onChange={event => setDraft(event.target.value)}
          />
        ) : (
          <DrugNameInput value={draft} onEdit={setDraft} onChoose={onSearch} />
        )}
        <Button
          type="submit"
          variant="contained"
          sx={{ px: 2, '& .MuiButton-startIcon': { display: { xs: 'none', sm: 'flex' } } }}
          startIcon={<SearchIcon />}
        >
          Find
        </Button>
      </Stack>
      {query && draft.trim() !== query && (
        <Stack direction="row" flexWrap="wrap" alignItems="center" columnGap={1} sx={{ mt: 1 }}>
          <Typography role="status" variant="body2">Results still show {query}.</Typography>
          <Button size="small" type="button" onClick={() => setDraft(query)}>Restore search</Button>
        </Stack>
      )}
    </Box>
  );
}
