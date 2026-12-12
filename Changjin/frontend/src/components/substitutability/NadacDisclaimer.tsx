import { Alert } from '@mui/material';
import nadac from '../../data/nadac.json' with { type: 'json' };

import type { ReleaseInfo } from '../../types/api';

/** Full releases are checked against the shared disclosure at build time. */
export const NadacDisclaimer = ({ meta }: { meta?: ReleaseInfo }) => (
  <Alert severity="warning" variant="outlined" sx={{ my: 2 }}>
    {meta?.snapshot && meta.costDisclaimer ? meta.costDisclaimer : nadac.disclaimer}
  </Alert>
);
