import { useState } from 'react';
import { Box, Typography } from '@mui/material';
import { productId } from '../substitutability/groups';
import { ProductLink } from '../substitutability/ProductLink';
import type { SpreadRow } from './spreadData';

/** Text equivalent of the marks, including every other surveyed package for those products. */
export function SpreadEvidence({ row, snapshot }: { row: SpreadRow; snapshot?: string }) {
  const [expanded, setExpanded] = useState(false);
  if (!snapshot || row.products.some(m => !m.ndc || !m.effectiveDate || !m.productNumber)) return null;
  const count = row.products.reduce((n, m) => n + 1 + (m.otherPackages?.length ?? 0), 0);
  return (
    <Box
      component="details"
      aria-label={`NADAC records for ${row.ingredient} ${row.strength}, ${row.dosageForm}, ${row.route}, ${row.code}`}
      onToggle={event => setExpanded(event.currentTarget.open)}
      sx={{ mt: 1, fontSize: '0.875rem', overflowWrap: 'anywhere' }}
    >
      <Box component="summary" sx={{ width: 'fit-content', cursor: 'pointer', py: 1, fontWeight: 600 }}>
        View {row.n} products and {count} packages
      </Box>
      {expanded && <>
        <Typography variant="body2" color="text.secondary" sx={{ my: 1 }}>
          The plotted package appears first for each product. Dates show when its NADAC took effect.
          Select an NDC to compare that package.
        </Typography>
        <Box component="ol" sx={{ m: 0, p: 0, listStyle: 'none' }}>
          {row.products.map(product => {
            const id = productId(product);
            return (
              <Box component="li" key={id} sx={{ borderTop: 1, borderColor: 'divider', py: 1.25 }}>
                <strong>{product.tradeName}</strong> · {product.applicant}
                <Typography variant="body2" color="text.secondary">
                  {id} · NADAC {product.isBrand ? 'brand' : 'generic'}
                </Typography>
                {[product, ...(product.otherPackages ?? [])].map((quote, index) => (
                  <Box
                    key={quote.ndc}
                    sx={{
                      display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 1.5,
                      py: 0.5, fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    <ProductLink id={id} lookup={{ snapshot, drug: product.tradeName }} ndc={quote.ndc ?? undefined} />
                    <span>${quote.acquisitionCost.toFixed(5)} / {quote.pricingUnit}</span>
                    <span>{quote.effectiveDate}</span>
                    {index === 0 && <strong>Plotted</strong>}
                  </Box>
                ))}
              </Box>
            );
          })}
        </Box>
      </>}
    </Box>
  );
}
