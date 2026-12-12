import { Box, Button, Paper, Stack, Typography } from '@mui/material';
import type { BiologicFamily, EquivalenceGroup } from '../../types/api';
import { biologicPair, groupLabel, productId, switchPair } from '../substitutability/groups';
import { formatAmount } from '../substitutability/format';

interface Props {
  groups: EquivalenceGroup[];
  families: BiologicFamily[];
  onReview: (first: string, second: string, name: string) => void;
}

interface Example {
  first: string;
  second: string;
  from: string;
  to: string;
  evidence: string;
  unit: string;
  fromAmount: number;
  toAmount: number;
  reduction: number;
}

function Examples({
  entries,
  onReview,
  title,
}: {
  entries: Example[];
  onReview: Props['onReview'];
  title: string;
}) {
  if (!entries.length) return null;
  return (
    <Box component="section" sx={{ mt: 3 }}>
      <Typography variant="h6" component="h2" gutterBottom>
        {title}
      </Typography>
      <Paper variant="outlined">
        {entries.map(item => (
          <Box
            key={item.first + item.second}
            sx={{
              display: 'grid',
              gap: { xs: 1, md: 2 },
              alignItems: 'center',
              px: 2,
              py: 1.5,
              gridTemplateColumns: { xs: 'minmax(0, 1fr) auto', md: '1fr 1fr minmax(180px, auto)' },
              '& + &': { borderTop: 1, borderColor: 'divider' },
            }}
          >
            <Stack sx={{ alignItems: 'flex-start' }}>
              <Button
                size="small"
                sx={{ mx: -0.5, py: 0, textAlign: 'left', minWidth: 0 }}
                onClick={() => onReview(item.first, item.second, item.from)}
              >
                {item.from}
              </Button>
              <Typography variant="caption" color="text.secondary">
                {item.evidence}
              </Typography>
              <Typography variant="body2">
                NADAC ${formatAmount(item.fromAmount)} / {item.unit}
              </Typography>
            </Stack>
            <Stack sx={{ gridColumn: { xs: 1, md: 2 }, gridRow: { xs: 2, md: 1 } }}>
              <Typography variant="body2" fontWeight={600}>
                {item.to}
              </Typography>
              <Typography variant="body2">
                NADAC ${formatAmount(item.toAmount)} / {item.unit}
              </Typography>
            </Stack>
            <Box
              sx={{
                gridColumn: { xs: 2, md: 3 },
                gridRow: { xs: '1 / span 2', md: 1 },
                textAlign: 'right',
                maxWidth: { xs: 95, md: 200 },
              }}
            >
              <Typography variant="h5" component="strong" color="success.dark" fontWeight={700}>
                {item.reduction.toFixed(1)}%
              </Typography>
              <Typography variant="caption" display="block">
                lower NADAC per {item.unit}
              </Typography>
            </Box>
          </Box>
        ))}
      </Paper>
    </Box>
  );
}

/** Use the same FDA product numbers as the summary, even when a brand spans several strengths. */
export function ComparisonExamples({ groups, families, onReview }: Props) {
  const small = groups.flatMap(group => {
    const pair = switchPair(group);
    if (!pair || !pair.brand.productNumber || !pair.generic.productNumber) return [];
    return [
      {
        first: productId(pair.brand),
        second: productId(pair.generic),
        from: pair.brand.tradeName,
        to: pair.generic.tradeName,
        evidence: groupLabel(group) + ' · ' + group.strength,
        unit: pair.brand.pricingUnit!,
        fromAmount: pair.brand.acquisitionCost!,
        toAmount: pair.generic.acquisitionCost!,
        reduction: group.savingPercent!,
      },
    ];
  });
  const biologics = families.flatMap(family =>
    family.savings.flatMap(saving => {
      const pair = biologicPair(family, saving);
      if (!pair) return [];
      return [
        {
          ...pair,
          from: saving.fromName,
          to: saving.toName,
          evidence: [saving.rule, saving.strength, saving.device].join(' · '),
          unit: saving.pricingUnit,
          fromAmount: saving.fromAcquisitionCost,
          toAmount: saving.toAcquisitionCost,
          reduction: saving.savingPercent,
        },
      ];
    })
  );
  if (!small.length && !biologics.length) return null;
  return (
    <Box>
      <Typography variant="body2" color="text.secondary">
        Select a product name to check the exact FDA pair. NADAC estimates pharmacy acquisition cost
        per unit.
      </Typography>
      <Examples title="Brand and generic examples" entries={small} onReview={onReview} />
      <Examples title="Biologic examples" entries={biologics} onReview={onReview} />
    </Box>
  );
}
