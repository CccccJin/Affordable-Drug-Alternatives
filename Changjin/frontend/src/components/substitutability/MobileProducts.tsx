import { useState, type ReactNode } from 'react';
import { Box, Button, Paper, Typography } from '@mui/material';
import type { BiologicMember, PricedMember } from '../../types/api';
import { productId } from './groups';
import { ProductLink, type Lookup } from './ProductLink';
import { formatAmount } from './format';

interface Props {
  lookup?: Lookup;
  label: string;
  members: (PricedMember | BiologicMember)[];
  relationship?: (member: BiologicMember) => ReactNode;
}

const previewSize = 6;

export function MobileProducts({ label, members, relationship, lookup }: Props) {
  const [all, setAll] = useState(false);
  const rows = all ? members : members.slice(0, previewSize);
  return (
    <Paper variant="outlined">
      <Box component="ul" aria-label={label} sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {rows.map(member => (
          <Box
            key={productId(member)}
            component="li"
            sx={{
              p: 2,
              '& + &': { borderTop: 1, borderColor: 'divider' },
              '& .MuiChip-root': { height: 'auto', minHeight: 24, maxWidth: '100%' },
              '& .MuiChip-label': { whiteSpace: 'normal' },
            }}
          >
            <Typography variant="body2" fontWeight={700}>
              {member.tradeName}
              {'isBrand' in member && member.isBrand ? ' · Brand' : ''}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              <ProductLink id={productId(member)} lookup={lookup} /> · {member.applicant}
            </Typography>
            {'teCode' in member ? (
              <Typography variant="body2">TE code {member.teCode}</Typography>
            ) : (
              <Box sx={{ my: 0.5 }}>
                <Typography variant="body2" sx={{ mb: 0.5 }}>
                  {[member.strength, member.dosageForm, member.route, member.device]
                    .filter(Boolean)
                    .join(' · ')}
                </Typography>
                {relationship?.(member)}
              </Box>
            )}
            <Typography
              variant="body2"
              fontWeight={600}
              sx={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {member.acquisitionCost != null && member.pricingUnit
                ? 'NADAC $' + formatAmount(member.acquisitionCost) + ' / ' + member.pricingUnit
                : 'NADAC unavailable'}
            </Typography>
          </Box>
        ))}
      </Box>
      {members.length > previewSize && (
        <Button
          fullWidth
          aria-expanded={all}
          sx={{ borderRadius: 0, borderTop: 1, borderColor: 'divider' }}
          onClick={() => setAll(value => !value)}
        >
          {all ? 'Show fewer products' : 'Show all ' + members.length + ' products'}
        </Button>
      )}
    </Paper>
  );
}
