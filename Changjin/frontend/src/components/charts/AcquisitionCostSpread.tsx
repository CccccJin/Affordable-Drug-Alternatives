import React from 'react';
import { Box, Typography, alpha, useTheme } from '@mui/material';
import type { SubstitutabilityMeta } from '../../types/api';
import { ClinicalDisclaimer } from '../substitutability/ClinicalDisclaimer';
import { productId } from '../substitutability/groups';
import { SpreadEvidence } from './SpreadEvidence';
import type { SpreadRow } from './spreadData';
import { SPARSE_BELOW, formatUnitAmount, stackOffsets } from './spreadData';

/** One symbol per FDA product. Shape encodes the NADAC classification of its plotted package. */
const brandMarker = (mode: 'light' | 'dark') => mode === 'dark' ? '#FF9FB6' : '#A8214B';

const LO = 0.005;
const HI = 5000;
const PAD = 10;
const TICKS = [0.01, 0.1, 1, 10, 100, 1000];

const frac = (v: number): number =>
  (Math.log10(Math.min(Math.max(v, LO), HI)) - Math.log10(LO)) /
  (Math.log10(HI) - Math.log10(LO));
const at = (v: number, w: number): number => PAD + frac(v) * (w - 2 * PAD);

const ratioLabel = (r: number): string =>
  r >= 10 ? `${Math.round(r).toLocaleString('en-US')}×` : `${r.toFixed(1)}×`;

/** Shared axis, drawn once and referenced by every row below it. */
const Axis: React.FC<{ width: number }> = ({ width }) => {
  const theme = useTheme();
  return (
    <svg
      width="100%"
      height={22}
      viewBox={`0 0 ${width} 22`}
      preserveAspectRatio="none"
      role="img"
      aria-label="Logarithmic axis, US dollars per dispensing unit"
      style={{ display: 'block' }}
    >
      {TICKS.map(t => {
        const x = at(t, width);
        return (
          <g key={t}>
            <line x1={x} y1={14} x2={x} y2={21} stroke={theme.palette.divider} />
            <text
              x={Math.min(Math.max(x, 18), width - 24)}
              y={10}
              fontSize={10}
              textAnchor="middle"
              fill={theme.palette.text.secondary}
            >
              {t < 1 ? `$${t}` : `$${t.toLocaleString('en-US')}`}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

const Plot: React.FC<{ row: SpreadRow; width: number; height: number; r: number }> = ({
  row, width, height: minimumHeight, r,
}) => {
  const theme = useTheme();
  const s = r + 1.5;
  const xs = row.acquisitionCosts.map(p => at(p, width));
  const dy = stackOffsets(xs, 2 * s + 1, Infinity);
  const height = Math.max(minimumHeight, 2 * (Math.max(...dy.map(Math.abs)) + s + 2));
  const y = height / 2;
  return (
    <svg
      width="100%"
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={
        `${row.ingredient}, ${row.strength}, ${row.rule} ${row.code}, ${row.n} surveyed products from ` +
        `${formatUnitAmount(row.lowest)} to ${formatUnitAmount(row.highest)} per ${row.unit}` +
        (row.sparse ? `, a small sample` : '')
      }
      style={{ display: 'block' }}
    >
      <line
        x1={at(row.lowest, width)} y1={y} x2={at(row.highest, width)} y2={y}
        stroke={theme.palette.text.primary}
        strokeWidth={1.2}
        strokeOpacity={row.sparse ? 0.8 : 0.28}
        strokeDasharray={row.sparse ? '2 3' : undefined}
      />
      {row.products.map((product, i) => {
        const x = xs[i];
        const cy = y + dy[i];
        const id = productId(product);
        const title = (
          <title>
            {product.tradeName} · {id} · NDC {product.ndc} · ${product.acquisitionCost.toFixed(5)} / {row.unit} · {product.effectiveDate}
          </title>
        );
        return product.isBrand ? (
          <path
            key={id}
            d={`M ${x - s} ${cy} L ${x} ${cy - s} L ${x + s} ${cy} L ${x} ${cy + s} Z`}
            fill={brandMarker(theme.palette.mode)}
          >
            {title}
          </path>
        ) : (
          <circle key={id} cx={x} cy={cy} r={r} fill={theme.palette.text.secondary}>
            {title}
          </circle>
        );
      })}
    </svg>
  );
};

/** Measures its box so the axis and every row share one pixel scale. */
const useWidth = (hasRows: boolean): [React.RefObject<HTMLDivElement | null>, number] => {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = React.useState(0);
  React.useEffect(() => {
    const el = ref.current;
    // The first render can precede the Orange Book response. Attach to the
    // chart when its data arrives and detach when a filter removes every row.
    if (!el || !hasRows || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect.width ?? 0;
      if (w > 0) setWidth(w);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasRows]);
  return [ref, width];
};

export const AcquisitionCostSpread: React.FC<{ rows: SpreadRow[]; meta?: SubstitutabilityMeta }> = ({
  rows, meta,
}) => {
  const theme = useTheme();
  const [ref, width] = useWidth(rows.length > 0);

  if (rows.length === 0) return null;

  const [specimen, ...rest] = rows;
  const sparseCount = rows.filter(row => row.sparse).length;

  return (
    <Box sx={{ mt: 4 }}>
      <Typography variant="h6" component="h3" gutterBottom>
        Pharmacy acquisition costs inside each equivalence group
      </Typography>
      <ClinicalDisclaimer records={[meta]} />
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1, maxWidth: '68ch' }}>
        {meta?.nadacWeek && <>CMS NADAC week of {meta.nadacWeek}. </>}
        Each row shows the lowest verified NADAC per product for one full TE code, strength, form, route and pricing unit. The horizontal scale is logarithmic.
      </Typography>

      <Box sx={{ display: 'flex', columnGap: 2.5, rowGap: 0.5, flexWrap: 'wrap', mb: 1.5, alignItems: 'center' }}>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <svg width="14" height="10" aria-hidden="true">
            <circle cx="5" cy="5" r="3" fill={theme.palette.text.secondary} />
          </svg>
          NADAC generic
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <svg width="14" height="10" aria-hidden="true">
            <path d="M1 5 L6 1 L11 5 L6 9 Z" fill={brandMarker(theme.palette.mode)} />
          </svg>
          NADAC brand
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <svg width="26" height="10" aria-hidden="true">
            <line x1="1" y1="5" x2="25" y2="5" stroke={theme.palette.text.primary}
              strokeWidth="1.2" strokeDasharray="2 3" />
          </svg>
          fewer than {SPARSE_BELOW} surveyed products
        </Typography>
      </Box>

      <Box
        ref={ref}
        sx={{
          p: 2.5, mb: 2, borderRadius: 1,
          bgcolor: theme => alpha(theme.palette.primary.main, 0.05),
        }}
      >
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 2, flexWrap: 'wrap' }}>
          <Typography variant="subtitle1" component="h4" sx={{ fontWeight: 600 }}>
            {specimen.ingredient}
          </Typography>
          <Typography variant="h5" component="p" sx={{ fontWeight: 700, color: 'text.primary' }}>
            {ratioLabel(specimen.ratio)} spread
          </Typography>
        </Box>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
          {specimen.strength}, {specimen.dosageForm.toLowerCase()}, {specimen.route} · {specimen.rule} · {specimen.code} · {specimen.n} products
          surveyed{specimen.sparse ? ', a small sample' : ''}
        </Typography>

        {width > 0 && (
          <>
            <Plot row={specimen} width={width} height={64} r={4} />
            <Axis width={width} />
          </>
        )}

        <Typography variant="body2" sx={{ mt: 1.5, maxWidth: '62ch' }}>
          Plotted NADACs range from <strong>${specimen.lowest.toFixed(5)}</strong> to{' '}
          <strong>${specimen.highest.toFixed(5)}</strong> per {specimen.unit}.
          {specimen.sparse && ` Only ${specimen.n} products have a verified amount in this group.`}
        </Typography>
        <SpreadEvidence key={specimen.key} row={specimen} snapshot={meta?.snapshot} />
      </Box>

      {rest.length > 0 && (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {rest.map(row => (
            <Box
              component="li"
              key={row.key}
              sx={{
                p: 2.5,
                borderBottom: `1px solid ${theme.palette.divider}`,
              }}
            >
              <Box>
                <Typography variant="body2" component="h4" sx={{ fontWeight: 500, lineHeight: 1.25 }}>
                  {row.ingredient.toLowerCase()}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {row.strength} · {row.dosageForm.toLowerCase()} · {row.route} · {row.rule} · {row.code} · per {row.unit} · n={row.n}{row.sparse ? ', sparse' : ''}
                </Typography>
              </Box>
              {width > 0 && (
                <>
                  <Plot row={row} width={width} height={40} r={2.6} />
                  <Axis width={width} />
                </>
              )}
              <Typography
                variant="body2"
                sx={{
                  textAlign: { xs: 'left', sm: 'right' },
                  fontWeight: row.sparse ? 400 : 600,
                  color: row.sparse ? 'text.secondary' : 'text.primary',
                }}
              >
                {ratioLabel(row.ratio)}
              </Typography>
              <SpreadEvidence row={row} snapshot={meta?.snapshot} />
            </Box>
          ))}
        </Box>
      )}

      <Typography variant="caption" color="text.secondary" sx={{ mt: 1.5, display: 'block', maxWidth: '78ch' }}>
        {rows.length} group{rows.length === 1 ? '' : 's'} among these results {rows.length === 1 ? 'has' : 'have'} at least two
        different NADACs in the same pricing unit.
        {sparseCount > 0 && ` Groups with fewer than ${SPARSE_BELOW} products surveyed account for ${sparseCount} of ${rows.length}.`}
      </Typography>
    </Box>
  );
};
