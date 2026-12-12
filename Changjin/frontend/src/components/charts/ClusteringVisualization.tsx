import React, { useEffect, useMemo, useState } from 'react';
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  Card,
  CardContent,
  Typography,
  Box,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Chip,
  Avatar,
  Alert,
  CircularProgress,
  alpha,
  useTheme,
} from '@mui/material';
import type { Compound } from '../../types/api';
import { fingerprintsForResults } from '../../services/api/staticSearchApi';
import { buildChemicalSpace } from '../../services/search/chemicalSpace';

/**
 * Neighbours of the chosen Butina centre meet this cutoff. They may have
 * lower pairwise similarity to one another or to the search query.
 */
const CLUSTER_CUTOFF = 0.6;

const compoundCount = (count: number) => (count === 1 ? '1 compound' : `${count} compounds`);

interface ClusteringVisualizationProps {
  compounds: Compound[];
  className?: string;
}

interface ClusterPoint {
  x: number;
  y: number;
  cluster: number;
  compound: Compound;
}

interface ClusterInfo {
  id: number;
  compounds: Compound[];
  avgSimilarity: number;
  avgMW: number | null;
}

export const ClusteringVisualization: React.FC<ClusteringVisualizationProps> = ({
  compounds,
  className,
}) => {
  const { palette } = useTheme();
  const [selectedCluster, setSelectedCluster] = useState<number | null>(null);
  const [colorScheme, setColorScheme] = useState<'similarity' | 'cluster'>('similarity');

  const [projection, setProjection] = useState<{
    compounds: Compound[];
    space: ReturnType<typeof buildChemicalSpace>;
  } | null>(null);
  const space = projection?.compounds === compounds ? projection.space : null;
  const [spaceError, setSpaceError] = useState<string | null>(null);

  // Analytics can use the same verified fingerprint rows as search even if
  // the separate drawing engine is unavailable.
  useEffect(() => {
    let cancelled = false;
    if (compounds.length === 0) {
      setProjection(null);
      return;
    }

    setProjection(null);
    setSpaceError(null);
    setSelectedCluster(null);
    (async () => {
      try {
        const fingerprints = await fingerprintsForResults(compounds);
        if (cancelled) return;
        setSpaceError(null);
        setProjection({ compounds, space: buildChemicalSpace(fingerprints, CLUSTER_CUTOFF) });
      } catch (error) {
        if (cancelled) return;
        setProjection(null);
        setSpaceError(error instanceof Error ? error.message : 'Could not project these compounds');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [compounds]);

  const clusteringData = useMemo((): { points: ClusterPoint[]; clusters: ClusterInfo[] } => {
    if (!space || space.points.length !== compounds.length) return { points: [], clusters: [] };

    const points: ClusterPoint[] = space.points.map((point, i) => ({
      x: point.x,
      y: point.y,
      cluster: point.cluster,
      compound: compounds[i],
    }));

    const byCluster = new Map<number, Compound[]>();
    for (const point of points) {
      const list = byCluster.get(point.cluster) ?? [];
      list.push(point.compound);
      byCluster.set(point.cluster, list);
    }

    const clusters = [...byCluster.entries()]
      .sort((a, b) => b[1].length - a[1].length || a[0] - b[0])
      .map(([id, members]) => {
        const weights = members
          .map(member => member.molecular_weight)
          .filter((weight): weight is number => typeof weight === 'number');
        return {
          id,
          compounds: members,
          avgSimilarity: members.reduce((sum, m) => sum + m.similarity, 0) / members.length,
          avgMW: weights.length
            ? weights.reduce((sum, weight) => sum + weight, 0) / weights.length
            : null,
        };
      });

    return { points, clusters };
  }, [space, compounds]);

  const selected = clusteringData.clusters.find(cluster => cluster.id === selectedCluster);
  const detailsId = React.useId();

  const getColor = (cluster: number, value?: number) => {
    if (colorScheme === 'similarity' && value !== undefined) {
      // Color by similarity
      const intensity = Math.floor(value * 255);
      return `rgb(${255 - intensity}, 100, ${intensity})`;
    }

    // Color by cluster
    const colors = ['#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7'];
    return colors[cluster % colors.length];
  };

  /**
   * Scatter symbols are drawn here rather than left to recharts, which sizes
   * them from a ZAxis scale and emits `d="M0,0"` — a zero-radius path — when it
   * cannot resolve one. Radius encodes similarity to the query, so the marker
   * carries the same information as the colour without depending on that scale.
   */
  const renderPoint = (props: unknown) => {
    const { cx, cy, payload } = props as {
      cx?: number;
      cy?: number;
      payload?: ClusterPoint;
    };
    if (cx === undefined || cy === undefined || !payload) return <g />;
    return (
      <circle
        cx={cx}
        cy={cy}
        r={4 + payload.compound.similarity * 7}
        fill={getColor(payload.cluster, payload.compound.similarity)}
        fillOpacity={selectedCluster === null || selectedCluster === payload.cluster ? 0.85 : 0.12}
        stroke={palette.text.primary}
        strokeOpacity={selectedCluster === null || selectedCluster === payload.cluster ? 0.9 : 0.12}
        strokeWidth={1}
        style={{ cursor: 'pointer' }}
      />
    );
  };

  const handlePointClick = (data: ClusterPoint) => setSelectedCluster(data.cluster);

  const CustomTooltip = ({
    active,
    payload,
  }: {
    active?: boolean;
    payload?: Array<{ payload: ClusterPoint }>;
  }) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      return (
        <Box
          sx={{
            bgcolor: 'background.paper',
            p: 1.25,
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
            maxWidth: 'min(208px, calc(100vw - 150px))',
            whiteSpace: 'normal',
            overflowWrap: 'anywhere',
          }}
        >
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {data.compound.chembl_id}
          </Typography>
          <Typography variant="body2">Similarity: {data.compound.similarity.toFixed(3)}</Typography>
          <Typography variant="body2">
            {/* The ellipsis used to be unconditional, so a short SMILES was
                shown as though it had been cut off. */}
            SMILES:{' '}
            {data.compound.smiles.length > 30
              ? `${data.compound.smiles.slice(0, 30)}…`
              : data.compound.smiles}
          </Typography>
          <Typography variant="body2">Cluster: {data.cluster}</Typography>
        </Box>
      );
    }
    return null;
  };

  return (
    <Card className={className} variant="outlined" sx={{ minWidth: 0 }}>
      <CardContent>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 2,
            flexWrap: 'wrap',
            mb: 3,
          }}
        >
          <Typography variant="h6" component="h4">
            Chemical space
          </Typography>

          <FormControl size="small" sx={{ minWidth: 150 }}>
            <InputLabel id="cluster-color-label">Color by</InputLabel>
            <Select
              labelId="cluster-color-label"
              value={colorScheme}
              label="Color by"
              onChange={e => setColorScheme(e.target.value as 'similarity' | 'cluster')}
            >
              <MenuItem value="similarity">Similarity</MenuItem>
              <MenuItem value="cluster">Cluster</MenuItem>
            </Select>
          </FormControl>
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1fr' }, gap: 3 }}>
          {/* Scatter Plot */}
          <Box sx={{ minWidth: 0 }}>
            {spaceError && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {spaceError}
              </Alert>
            )}

            {/* Constant height, and the chart mounts only once the projection is
                ready: ResponsiveContainer measures its parent on mount and does
                not reliably re-measure, so mounting it inside a zero-height box
                leaves an empty plot even after the data arrives. */}
            <Box sx={{ height: 400, mb: 2 }}>
              {!space ? (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, height: '100%' }}>
                  {!spaceError && compounds.length > 0 && (
                    <CircularProgress size={18} aria-label="Mapping structures" />
                  )}
                  <Typography variant="body2" color="text.secondary">
                    {spaceError
                      ? 'No projection available.'
                      : compounds.length === 0
                        ? 'No compounds to project.'
                        : `Mapping ${compounds.length} compounds…`}
                  </Typography>
                </Box>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart>
                    <CartesianGrid stroke={palette.divider} />
                    <XAxis
                      stroke={palette.text.secondary}
                      type="number"
                      dataKey="x"
                      name="MDS1"
                      domain={['dataMin - 0.05', 'dataMax + 0.05']}
                      tickFormatter={(v: number) => v.toFixed(2)}
                    />
                    <YAxis
                      stroke={palette.text.secondary}
                      type="number"
                      dataKey="y"
                      name="MDS2"
                      domain={['dataMin - 0.05', 'dataMax + 0.05']}
                      tickFormatter={(v: number) => v.toFixed(2)}
                    />
                    <Tooltip isAnimationActive={false} content={<CustomTooltip />} />
                    <Scatter
                      name="Compounds"
                      data={clusteringData.points}
                      onClick={handlePointClick}
                      isAnimationActive={false}
                      shape={renderPoint}
                    />
                  </ScatterChart>
                </ResponsiveContainer>
              )}
            </Box>

            {colorScheme === 'similarity' && (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                <Typography variant="caption">0</Typography>
                <Box
                  role="img"
                  aria-label="Similarity color scale, 0 to 1"
                  sx={{
                    width: 120,
                    height: 8,
                    borderRadius: 1,
                    background: 'linear-gradient(90deg, rgb(255,100,0), rgb(0,100,255))',
                  }}
                />
                <Typography variant="caption">1 · similarity</Typography>
              </Box>
            )}
            <Typography variant="body2" color="text.secondary">
              Select a point or cluster to see its members below. Colors show{' '}
              {colorScheme === 'similarity' ? 'similarity to the query' : 'cluster assignment'}.
            </Typography>
            {space && (
              <Box component="details" sx={{ mt: 1, color: 'text.secondary' }}>
                <Box component="summary" sx={{ cursor: 'pointer' }}>
                  Projection method
                </Box>
                <Typography variant="caption">
                  MDS of Morgan fingerprint distances (1 − Tanimoto). Distances in 2D are
                  approximate. The projection stress is {space.stress.toFixed(2)}. Each Butina
                  cluster member has Tanimoto similarity ≥ {CLUSTER_CUTOFF} to its center. This
                  threshold does not apply to every pair.
                </Typography>
              </Box>
            )}
          </Box>

          {/* Cluster Information Panel */}
          <Box>
            <Typography variant="subtitle1" component="h5" gutterBottom>
              Cluster Summary
            </Typography>

            {clusteringData.clusters.length > 0 ? (
              <Box sx={{ maxHeight: 400, overflowY: 'auto' }}>
                {clusteringData.clusters.map(cluster => (
                  <Box
                    key={cluster.id}
                    component="button"
                    type="button"
                    aria-pressed={selectedCluster === cluster.id}
                    aria-controls={selectedCluster === cluster.id ? detailsId : undefined}
                    onClick={() =>
                      setSelectedCluster(current => (current === cluster.id ? null : cluster.id))
                    }
                    sx={{
                      p: 2,
                      width: '100%',
                      textAlign: 'left',
                      color: 'text.primary',
                      bgcolor: 'background.paper',
                      font: 'inherit',
                      border: 1,
                      borderColor: selectedCluster === cluster.id ? 'primary.main' : 'divider',
                      borderRadius: 1,
                      mb: 1,
                      cursor: 'pointer',
                      '&:hover': {
                        bgcolor: 'action.hover',
                      },
                    }}
                  >
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                      <Avatar
                        aria-hidden="true"
                        sx={{
                          bgcolor: getColor(cluster.id),
                          color: '#13282F',
                          fontWeight: 700,
                          width: 24,
                          height: 24,
                          fontSize: '0.75rem',
                        }}
                      >
                        {cluster.id}
                      </Avatar>
                      <Box sx={{ flex: 1 }}>
                        <Box
                          sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}
                        >
                          <Typography variant="body2">Cluster {cluster.id}</Typography>
                          <Chip
                            label={compoundCount(cluster.compounds.length)}
                            size="small"
                            variant="outlined"
                          />
                        </Box>
                        <Box>
                          <Typography variant="caption" display="block">
                            Avg Similarity: {cluster.avgSimilarity.toFixed(3)}
                          </Typography>
                          <Typography variant="caption" display="block">
                            Avg MW:{' '}
                            {cluster.avgMW === null ? '—' : `${cluster.avgMW.toFixed(1)} g/mol`}
                          </Typography>
                        </Box>
                      </Box>
                    </Box>
                  </Box>
                ))}
              </Box>
            ) : (
              <Typography variant="body2" color="text.secondary">
                Nothing to cluster yet.
              </Typography>
            )}
          </Box>
        </Box>

        <Box id={detailsId}>
          <Box aria-live="polite" aria-atomic="true">
            {selected && (
              <Typography variant="subtitle1" component="h5" sx={{ mt: 3 }}>
                Cluster {selected.id} Details
              </Typography>
            )}
          </Box>
          {selected && (
            <>
              <Typography variant="body2" color="text.secondary">
                {compoundCount(selected.compounds.length)} · Scores show Tanimoto similarity to your
                query.
              </Typography>
              <Box
                component="ul"
                aria-label={`Members of cluster ${selected.id}`}
                sx={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 16rem), 1fr))',
                  listStyle: 'none',
                  p: 0,
                  gap: 1,
                  mt: 1.5,
                  mb: 0,
                }}
              >
                {selected.compounds.map(compound => (
                  <Box
                    key={compound.chembl_id}
                    component="li"
                    sx={{
                      borderRadius: 1,
                      p: 1.5,
                      bgcolor: 'action.hover',
                      overflowWrap: 'anywhere',
                    }}
                  >
                    <Box
                      sx={{
                        display: 'flex',
                        gap: 1,
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                      }}
                    >
                      <Typography component="span" variant="body2" fontWeight={700}>
                        {compound.chembl_id}
                      </Typography>{' '}
                      <Typography
                        component="span"
                        variant="body2"
                        sx={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {compound.similarity.toFixed(3)}
                      </Typography>
                    </Box>
                    {compound.pref_name && (
                      <Typography variant="body2" color="text.secondary">
                        {compound.pref_name}
                      </Typography>
                    )}
                  </Box>
                ))}
              </Box>
            </>
          )}
        </Box>

        {/* Cluster Statistics */}
        {clusteringData.clusters.length > 0 && (
          <Box
            sx={{
              mt: 3,
              p: 2,
              borderRadius: 1,
              bgcolor: theme => alpha(theme.palette.primary.main, 0.07),
            }}
          >
            <Typography variant="subtitle2" component="h5" gutterBottom>
              Clustering Statistics
            </Typography>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' },
                gap: 2,
              }}
            >
              <Box>
                <Typography variant="body2" color="text.secondary">
                  Total Clusters
                </Typography>
                <Typography variant="h6" component="p">
                  {clusteringData.clusters.length}
                </Typography>
              </Box>
              <Box>
                <Typography variant="body2" color="text.secondary">
                  Largest Cluster
                </Typography>
                <Typography variant="h6" component="p">
                  {compoundCount(clusteringData.clusters[0].compounds.length)}
                </Typography>
              </Box>
              <Box>
                <Typography variant="body2" color="text.secondary">
                  Avg Cluster Size
                </Typography>
                <Typography variant="h6" component="p">
                  {(compounds.length / clusteringData.clusters.length).toFixed(1)} compounds
                </Typography>
              </Box>
            </Box>
          </Box>
        )}
      </CardContent>
    </Card>
  );
};
