import React from 'react';
import { Link } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import type { SubstitutabilitySummary } from '../../hooks/useSubstitutabilitySummaries';

export const SubstitutabilityBadge: React.FC<{ summary: SubstitutabilitySummary }> = ({ summary }) => (
  <Link
    component={RouterLink}
    to={'/alternatives?drug=' + encodeURIComponent(summary.name)}
    onClick={event => event.stopPropagation()}
    sx={{ display: 'block', mt: 1.5, overflowWrap: 'anywhere' }}
    variant="body2"
  >
    View FDA records for {summary.name}
  </Link>
);
