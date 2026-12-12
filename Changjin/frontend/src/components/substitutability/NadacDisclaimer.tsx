import { Alert } from '@mui/material';
import nadac from '../../data/nadac.json' with { type: 'json' };

export const NadacDisclaimer = () => (
  <Alert severity="warning" variant="outlined" sx={{ my: 2 }}>
    {nadac.disclaimer}
  </Alert>
);
