import { Box, Button, Chip, Paper, Typography } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import type { EquivalenceGroup, PricedMember } from '../../types/api';
import { groupLabel, productId, switchPair } from '../substitutability/groups';
import { formatAmount } from '../substitutability/format';

interface Props {
  group: EquivalenceGroup;
  onReview?: (first: string, second: string) => void;
}

function QuotedProduct({ label, member }: { label: string; member: PricedMember }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" fontWeight={600}>
        {label}
      </Typography>
      <Typography variant="subtitle1" component="p" fontWeight={700} lineHeight={1.3}>
        {member.tradeName}
      </Typography>
      <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums', mt: 0.25 }}>
        NADAC ${formatAmount(member.acquisitionCost)} / {member.pricingUnit}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {member.applicant} · {productId(member)}
      </Typography>
    </Box>
  );
}

/** Link the comparison to these precise members, including in groups with ties. */
export function SwitchSummary({ group, onReview }: Props) {
  const pair = switchPair(group);
  if (!pair) return null;
  const percent = group.savingPercent!;
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, md: 2.5 }, mb: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1 }}>
        <Chip size="small" color="primary" label={groupLabel(group)} />
        <Typography variant="body2" fontWeight={600}>
          {group.strength} · {group.dosageForm} · {group.route}
        </Typography>
      </Box>
      <Box
        sx={{
          display: 'grid',
          alignItems: 'center',
          gap: { xs: 1.25, md: 2 },
          gridTemplateColumns: {
            xs: '1fr',
            sm: '1fr auto 1fr',
            md: '1fr auto 1fr minmax(0, 0.8fr)',
          },
        }}
      >
        <QuotedProduct label="Brand" member={pair.brand} />
        <ArrowForwardIcon sx={{ color: 'text.secondary', display: { xs: 'none', sm: 'block' } }} />
        <QuotedProduct label="Lowest verified generic NADAC" member={pair.generic} />
        <Box sx={{ gridColumn: { sm: '1 / -1', md: 'auto' }, textAlign: { md: 'right' } }}>
          <Typography
            component="strong"
            variant="h4"
            sx={{
              fontWeight: 700,
              color: percent > 0 ? 'success.dark' : 'text.primary',
              mr: { xs: 1, md: 0 },
              display: { md: 'block' },
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {Math.abs(percent).toFixed(1)}%
          </Typography>
          <Typography variant="body2" component="span">
            {percent === 0
              ? 'same published acquisition cost'
              : percent > 0
                ? 'lower published acquisition cost'
                : 'higher published acquisition cost'}
          </Typography>
        </Box>
      </Box>
      {onReview && pair.brand.productNumber && pair.generic.productNumber && (
        <Button
          size="small"
          variant="outlined"
          sx={{ mt: 1.5 }}
          endIcon={<ArrowForwardIcon />}
          onClick={() => onReview(productId(pair.brand), productId(pair.generic))}
        >
          Review this pair
        </Button>
      )}
    </Paper>
  );
}
