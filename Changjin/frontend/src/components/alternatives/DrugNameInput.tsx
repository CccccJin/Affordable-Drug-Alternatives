import { useState } from 'react';
import { Autocomplete, TextField } from '@mui/material';
import { drugSuggestions } from '../../services/api/fdaNames';

interface Props {
  value: string;
  onEdit: (value: string) => void;
  onChoose: (name: string) => void;
  compact?: boolean;
}

export function DrugNameInput({ value, onEdit, onChoose, compact }: Props) {
  const [open, setOpen] = useState(false);
  const options = drugSuggestions(value);
  return (
    <Autocomplete
      freeSolo
      value={null}
      open={open && options.length > 0}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      size="small"
      inputValue={value}
      options={options}
      filterOptions={names => names}
      onInputChange={(_, text, reason) => {
        if (reason === 'input' || reason === 'clear') onEdit(text);
      }}
      onChange={(_, option, reason) => {
        if (reason === 'selectOption' && option && options.includes(option)) onChoose(option);
      }}
      slotProps={{
        listbox: { sx: { maxHeight: 'min(34svh, 288px)', overflowWrap: 'anywhere' } },
        popper: { sx: { minWidth: 'min(250px, 90vw)' } },
      }}
      sx={{ flex: 1, minWidth: 0 }}
      renderInput={params =>
        compact ? (
          <div ref={params.InputProps.ref} onMouseDown={params.InputProps.onMouseDown}>
            <input
              {...params.inputProps}
              aria-label="Drug name and optional strength"
              name="drug"
              placeholder="Drug name"
              spellCheck={false}
              enterKeyHint="search"
            />
          </div>
        ) : (
          <TextField
            {...params}
            label="Brand or generic name, optional strength"
            placeholder="Lipitor 20 mg"
            sx={{ bgcolor: 'background.paper', borderRadius: 1 }}
          />
        )
      }
    />
  );
}
