import { Alert, Button, Typography } from '@mui/material';
import type { useDescriptors } from '../../hooks/useDescriptors';

type Props = { request: ReturnType<typeof useDescriptors>; sorting?: boolean };

export function DescriptorStatus({ request, sorting }: Props) {
  if (request.ready) return null;
  const note = sorting
    ? ' Weight sorting has not been applied. Results remain in similarity order.'
    : '';
  if (request.error) {
    return (
      <Alert severity="warning" sx={{ my: 1, overflowWrap: 'anywhere' }}>
        Properties unavailable. {request.error}
        {note}
        <Button size="small" onClick={request.retry}>
          Retry properties
        </Button>
      </Alert>
    );
  }
  return (
    <Typography variant="body2" role="status" aria-label="Molecular properties" sx={{ my: 1 }}>
      Loading molecular properties…{note}
    </Typography>
  );
}
