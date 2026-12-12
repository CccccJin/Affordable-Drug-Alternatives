import React from 'react';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Chip,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
  alpha,
  useMediaQuery,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import type { AtcClass, RuleEntry } from '../../types/api';
import { C2_FALLBACK } from './ruleFallback';

/** Show the classification only after its limits. Retain alphabetical order throughout. */
const money = (v: number): string =>
  v >= 100
    ? `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : v >= 1
      ? `$${v.toFixed(2)}`
      : `$${v.toFixed(5)}`;

type Member = AtcClass['members'][number];

function surveyedRange(m: Member) {
  const { acquisitionCostLow: low, acquisitionCostHigh: high } = m;
  if (low == null || high == null || !m.pricingUnit) return null;
  if (low === high) return money(low);
  if (money(low) === money(high)) return '$' + low.toFixed(5) + ' – $' + high.toFixed(5);
  return money(low) + ' – ' + money(high);
}

function surveyCounts(m: Member) {
  const count = (n: number, label: string) =>
    n.toLocaleString() + ' ' + label + (n === 1 ? '' : 's');
  return (
    [
      m.surveyedProducts ? count(m.surveyedProducts, 'product') : '',
      m.surveyedPackages ? count(m.surveyedPackages, 'package') : '',
    ]
      .filter(Boolean)
      .join(' · ') || '—'
  );
}

function SubstanceList({ group }: { group: AtcClass }) {
  return (
    <Box
      component="ul"
      aria-label={'Substances in ' + group.code}
      sx={{ m: 0, p: 0, listStyle: 'none' }}
    >
      {group.members.map(member => {
        const range = surveyedRange(member);
        return (
          <Box
            component="li"
            key={member.ingredient}
            sx={{ py: 1.5, borderTop: 1, borderColor: 'divider', overflowWrap: 'anywhere' }}
          >
            <Typography variant="body2" fontWeight={600}>
              {member.ingredient}
            </Typography>
            <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
              {range ? 'NADAC ' + range + ' / ' + member.pricingUnit : 'NADAC unavailable'}
            </Typography>
            {range && (
              <Typography variant="caption" color="text.secondary">
                {surveyCounts(member)}
              </Typography>
            )}
          </Box>
        );
      })}
    </Box>
  );
}

export const AtcClassPanel: React.FC<{
  classes: AtcClass[];
  queryName: string;
  /** The rule this panel reports, as the export names it. */
  rule: string;
  /** Catalogue entries from the payload; empty when it explains none. */
  rules: Record<string, RuleEntry>;
}> = ({ classes, queryName, rule, rules }) => {
  const narrow = useMediaQuery('(max-width: 749px)');
  if (classes.length === 0) return null;

  // A cached payload predating the catalogue carries no `rules` at all.
  // Reading through it unguarded threw during render and took the whole
  // results view with it; falling back keeps the disclaimer independent of
  // what a cache happens to hold.
  //
  // The fallback is C2's text, so it may only stand in for C2, and only when
  // the payload's own entry is unusable. Substituting it for some other rule
  // would print that rule's id beside this rule's words -- a mislabel on the
  // one component whose whole job is the prohibition.
  const supplied = rules?.[rule];
  const usable = supplied?.meaning && supplied?.action ? supplied : undefined;
  const entry = usable ?? (rule === 'C2' || !rule ? C2_FALLBACK : undefined);

  return (
    <Box sx={{ mt: 5 }}>
      <Typography variant="h6" component="h2" gutterBottom>
        Same drug class
      </Typography>

      {/* The verdict, before anything else on the panel. */}
      <Alert
        severity="info"
        variant="outlined"
        icon={false}
        sx={{ mb: 2, bgcolor: theme => alpha(theme.palette.text.primary, 0.03) }}
      >
        <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
          A pharmacist may not substitute based on this class alone.
        </Typography>
        <Typography variant="body2">
          WHO ATC records for {queryName}.{entry ? ` ${entry.meaning}` : ''} Cost alone cannot
          establish whether a treatment suits a person.
        </Typography>

        {entry && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            <Box component="span" sx={{ fontFamily: 'monospace', fontWeight: 700, mr: 0.75 }}>
              {rule || 'C2'}
            </Box>
            {entry.action}
          </Typography>
        )}
      </Alert>

      {classes.map(atc => (
        <Accordion
          key={atc.code}
          disableGutters
          elevation={0}
          sx={{
            border: theme => `1px solid ${theme.palette.divider}`,
            borderRadius: 1,
            mb: 1.5,
            '&::before': { display: 'none' },
          }}
        >
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
              <Chip
                label={atc.code}
                size="small"
                variant="outlined"
                sx={{ fontFamily: 'monospace', fontWeight: 600 }}
              />
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {atc.className}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {atc.members.length} substance{atc.members.length === 1 ? '' : 's'},{' '}
                {atc.pricedMembers} with a verified NADAC amount
              </Typography>
            </Box>
          </AccordionSummary>

          <AccordionDetails sx={{ pt: 0 }}>
            {narrow ? (
              <SubstanceList group={atc} />
            ) : (
              <TableContainer>
                <Table size="small" aria-label={'Substances in ' + atc.code}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Substance</TableCell>
                      <TableCell align="right">NADAC $ / unit, surveyed range</TableCell>
                      <TableCell>Unit</TableCell>
                      <TableCell align="right">NADAC coverage</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {atc.members.map(m => (
                      <TableRow key={m.ingredient}>
                        <TableCell>{m.ingredient}</TableCell>
                        <TableCell align="right" sx={{ fontFamily: 'monospace', fontSize: 12.5 }}>
                          {surveyedRange(m) ?? '—'}
                        </TableCell>
                        <TableCell>{m.pricingUnit ?? '—'}</TableCell>
                        <TableCell align="right" sx={{ fontFamily: 'monospace', fontSize: 12.5 }}>
                          {surveyCounts(m)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}

            <Typography variant="caption" color="text.secondary" sx={{ mt: 1.5, display: 'block' }}>
              Ranges cover NADAC packages across all strengths in the most frequently surveyed
              pricing unit for each substance. Substances are listed alphabetically and the order
              carries no recommendation.
            </Typography>
          </AccordionDetails>
        </Accordion>
      ))}
    </Box>
  );
};
