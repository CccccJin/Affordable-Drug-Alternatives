import React from 'react';
import { Typography, Box, alpha, Alert, Button } from '@mui/material';
import { PropertyDistributionChart } from './PropertyDistributionChart';
import { ClusteringVisualization } from './ClusteringVisualization';
import { useQuery } from '@tanstack/react-query';
import { useSubstitutabilitySummaries } from '../../hooks/useSubstitutabilitySummaries';
import { substitutabilityQueryKey } from '../../hooks/useSubstitutability';
import { loadBiologics } from '../../services/api/biologicsApi';
import { biologicsQueryKey } from '../../hooks/useAlternatives';
import { loadSubstitutability } from '../../services/api/substitutabilityApi';
import { spreadRowsFor } from './spreadData';
import { useDescriptors } from '../../hooks/useDescriptors';
import { AcquisitionCostSpread } from './AcquisitionCostSpread';
import { withLoadedDescriptors } from '../../services/api/staticSearchApi';
import type { Compound } from '../../types/api';

type Tone = 'primary' | 'success' | 'warning' | 'info';

const SummaryCard: React.FC<{
  tone: Tone;
  value: string | number;
  label: string;
}> = ({ tone, value, label }) => (
  <Box
    sx={{
      p: 2,
      borderRadius: 1,
      textAlign: 'center',
      bgcolor: theme => alpha(theme.palette[tone].main, 0.07),
    }}
  >
    <Typography variant="h4" component="p" color={`${tone}.main`}>
      {value}
    </Typography>
    <Typography variant="body2" color="text.secondary">
      {label}
    </Typography>
  </Box>
);

interface AnalyticsDashboardProps {
  compounds: Compound[];
  className?: string;
}

export const AnalyticsDashboard: React.FC<AnalyticsDashboardProps> = ({
  compounds,
  className,
}) => {
  // Before the early return below: hooks may not be called conditionally.
  const summaries = useSubstitutabilitySummaries(compounds);

  const descriptors = useDescriptors();
  const chartCompounds = React.useMemo(() => descriptors.ready ? withLoadedDescriptors(compounds) : compounds, [compounds, descriptors.ready]);

  const substitutability = useQuery({
    queryKey: substitutabilityQueryKey,
    queryFn: loadSubstitutability,
    staleTime: Infinity,
  });
  const biologics = useQuery({ queryKey: biologicsQueryKey, queryFn: loadBiologics, staleTime: Infinity });
  const substitutabilityData = substitutability.data;
  const spreadRows = React.useMemo(
    () => (substitutabilityData ? spreadRowsFor(substitutabilityData, compounds) : []),
    [substitutabilityData, compounds]
  );

  const entries = Array.from(summaries.values());
  const sources = [
    { name: 'Orange Book', request: substitutability },
    { name: 'Purple Book', request: biologics },
  ];

  if (compounds.length === 0) {
    return (
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          py: 8,
          textAlign: 'center',
        }}
      >
        <Typography variant="h6" color="text.secondary" gutterBottom>
          Analytics Dashboard
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Perform a search to view property distributions and clustering analysis.
        </Typography>
      </Box>
    );
  }

  return (
    <Box className={className}>
      <Typography variant="h5" gutterBottom sx={{ mb: 3 }}>
        Analytics Dashboard
      </Typography>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: '1fr 1fr 1fr 1fr' }, gap: 2 }}>
        <SummaryCard tone="primary" value={compounds.length} label="Total Compounds" />
        <SummaryCard
          tone="info"
          value={compounds.filter(c => c.similarity > 0.8).length}
          label="High Structural Similarity (>0.8)"
        />
        <SummaryCard
          tone="primary"
          value={substitutability.data ? entries.filter(m => m.orange).length : '—'}
          label="Orange Book name matches"
        />
        <SummaryCard
          tone="info"
          value={biologics.data ? entries.filter(m => m.purple).length : '—'}
          label="Purple Book name matches"
        />
      </Box>
      {sources.some(s => s.request.isLoading) && (
        <Typography role="status" variant="body2" sx={{ mt: 2 }}>Loading FDA/CMS evidence…</Typography>
      )}
      {sources.map(({ name, request }) => request.isError && (
        <Alert key={name} severity="warning" sx={{ mt: 2 }}
          action={<Button onClick={() => void request.refetch()}>Retry {name}</Button>}>
          {name} data unavailable. Match count unknown.
        </Alert>
      ))}
      <Typography variant="caption" color="text.secondary" sx={{ mt: 1.5, display: 'block' }}>
        Counts reflect result names found in each US index. Structural similarity is not substitutability.
        Each cost distribution describes a single FDA group independently of your search molecule.
      </Typography>

      <AcquisitionCostSpread
        rows={spreadRows}
        nadacWeek={substitutabilityData?.meta.nadacWeek ?? ''}
      />

      <Typography variant="h6" component="h3" sx={{ mt: 5, mb: 0.5 }}>
        Structural analysis
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2, maxWidth: '68ch' }}>
        Explore similarity, molecular weight and structural clusters.
      </Typography>
      {descriptors.error ? (
        <Typography variant="body2" color="text.secondary">
          Molecular properties could not be loaded: {descriptors.error}
        </Typography>
      ) : !descriptors.ready ? (
        <Typography variant="body2" color="text.secondary">
          Loading molecular properties…
        </Typography>
      ) : (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 3 }}>
          <PropertyDistributionChart compounds={chartCompounds} />
          <ClusteringVisualization compounds={chartCompounds} />
        </Box>
      )}
    </Box>
  );
};
