import { Button, Stack } from '@mui/material';
import type { ResolveResponse } from '../../types/api';

export const NameChoices = ({ choices, onPick }: {
  choices: ResolveResponse[]; onPick: (id: string) => void;
}) => (
  <Stack spacing={0.5} sx={{ mt: 1 }} alignItems="flex-start">
    {choices.map(m => (
      <Button key={m.chembl_id} size="small" variant="outlined"
        sx={{ textAlign: 'left', overflowWrap: 'anywhere' }}
        onClick={() => onPick(m.chembl_id)}>
        {m.name} · {m.chembl_id}
      </Button>
    ))}
  </Stack>
);
