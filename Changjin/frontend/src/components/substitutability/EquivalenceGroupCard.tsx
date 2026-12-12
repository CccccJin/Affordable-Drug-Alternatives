import React from 'react';
import {
  Box,
  Chip,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { MobileProducts } from './MobileProducts';
import type { EquivalenceGroup } from '../../types/api';
import { EvidenceList } from './EvidenceList';
import { formatAmount, monoCell, numberCell } from './format';
import { groupCode, groupLabel, productId, switchPair } from './groups';

export const EquivalenceGroupCard: React.FC<{ group: EquivalenceGroup }> = ({ group }) => {
  const narrow = useMediaQuery('(max-width: 799px)');
  const pair = switchPair(group);
  const code = groupCode(group);

  return (
    <Box sx={{ mb: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mb: 1 }}>
        {code && (
          <Chip label={groupLabel(group)} color="primary" size="small" sx={{ fontWeight: 600 }} />
        )}
        <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>
          {group.ingredient}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {group.dosageForm};{group.route} &middot; {group.strength}
        </Typography>
      </Box>

      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        {code ? (
          <>
            All {group.memberCount} products share the FDA code {code}. Whether substitution is
            appropriate for a patient and permitted by state law is a decision for a pharmacist or
            prescriber.
          </>
        ) : (
          'These records have no verified common equivalence code.'
        )}
      </Typography>

      {narrow ? (
        <MobileProducts
          label={'Orange Book products for ' + group.ingredient + ' ' + group.strength}
          members={[...group.members].sort((a, b) => Number(b.isBrand) - Number(a.isBrand))}
        />
      ) : (
        <TableContainer component={Paper} variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Product</TableCell>
                <TableCell>Applicant</TableCell>
                <TableCell>TE</TableCell>
                <TableCell sx={numberCell}>NADAC $ / unit</TableCell>
                <TableCell>Unit</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {group.members.map(member => (
                <TableRow
                  key={productId(member)}
                  sx={member.isBrand ? { bgcolor: 'action.hover' } : undefined}
                >
                  <TableCell>
                    {/* Own element so the name is addressable independently of the chip. */}
                    <Box component="span">{member.tradeName}</Box>
                    {member.productNumber && (
                      <Typography variant="caption" display="block" color="text.secondary">
                        {productId(member)}
                      </Typography>
                    )}
                    {member.isBrand && (
                      <Chip label="brand" size="small" variant="outlined" sx={{ ml: 1 }} />
                    )}
                  </TableCell>
                  <TableCell>{member.applicant}</TableCell>
                  <TableCell sx={monoCell}>{member.teCode}</TableCell>
                  <TableCell sx={numberCell}>{formatAmount(member.acquisitionCost)}</TableCell>
                  <TableCell>{member.pricingUnit ?? '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {pair && (
        <Typography variant="body2" sx={{ mt: 1.5 }}>
          {group.savingPercent === 0 ? (
            <>The two published NADAC amounts are equal at the displayed precision.</>
          ) : (
            <>
              The published pharmacy acquisition cost for <strong>{pair.generic.tradeName}</strong>{' '}
              is <strong>{Math.abs(group.savingPercent!).toFixed(1)}%</strong>{' '}
              {group.savingPercent! > 0 ? 'lower' : 'higher'} per {pair.brand.pricingUnit} compared
              with <strong>{pair.brand.tradeName}</strong>.
            </>
          )}
        </Typography>
      )}

      {!pair && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
          No verified brand-to-generic acquisition cost difference for this selection.
        </Typography>
      )}
      <EvidenceList group={group} />
    </Box>
  );
};
