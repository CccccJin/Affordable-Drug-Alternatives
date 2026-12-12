import { useState, type ComponentProps } from 'react';
import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import type { EquivalenceGroup } from '../../types/api';
import { EquivalenceGroupCard } from '../substitutability/EquivalenceGroupCard';
import { groupKey } from '../substitutability/groups';
import { ProductComparison } from './ProductComparison';
import { SwitchSummary } from './SwitchSummary';

const PREVIEW = 4;
type Props = ComponentProps<typeof ProductComparison> & {
  query: string;
  onReview: (first: string, second: string) => void;
};

function presentations(groups: EquivalenceGroup[]) {
  const result = new Map<string, EquivalenceGroup[]>();
  const multipleIngredients = new Set(groups.map(g => g.ingredient)).size > 1;
  for (const group of groups) {
    // Keep the complete FDA strength and annotation in every result card.
    // Only the menu omits notes following the strength.
    const label = [multipleIngredients && group.ingredient, group.strength.split('**')[0].trim(),
      group.dosageForm, group.route].filter(Boolean).join(' · ');
    const matching = result.get(label) ?? [];
    matching.push(group);
    result.set(label, matching);
  }
  return result;
}

/** A presentation can appear under multiple TE codes. Preserve each source group. */
export function ProductMatches({ query, onReview, groups, ...sources }: Props) {
  const [selection, setSelection] = useState('');
  const [expanded, setExpanded] = useState(false);
  const choices = presentations(groups);
  const matching = choices.get(selection) ?? groups;
  const shown = expanded || selection ? matching : matching.slice(0, PREVIEW);
  const snapshot = sources.orange?.meta.snapshot;
  return (
    <>
      {groups.length > PREVIEW && (
        <Stack spacing={1} sx={{ mb: 2, mt: 2 }}>
          <TextField select fullWidth size="small" label="Strength, form and route"
            value={selection}
            onChange={event => {
              setSelection(event.target.value);
              setExpanded(false);
            }}
            slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
            sx={{ bgcolor: 'background.paper', borderRadius: 1, maxWidth: 620 }}>
            <option value="">All strengths and forms</option>
            {[...choices.keys()].map(label => <option key={label} value={label}>{label}</option>)}
          </TextField>
          <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
            <Typography variant="body2" role="status">
              Showing {shown.length} of {groups.length} Orange Book groups.
            </Typography>
            {!selection && (
              <Button size="small" onClick={() => setExpanded(value => !value)}>
                {expanded ? 'Show fewer groups' : 'Show all ' + groups.length + ' groups'}
              </Button>
            )}
          </Stack>
        </Stack>
      )}
      <ProductComparison groups={matching} {...sources} />
      {shown.map(group => (
        <Box key={groupKey(group)} sx={{ mb: 4 }}>
          <SwitchSummary group={group} onReview={snapshot ? onReview : undefined} />
          <EquivalenceGroupCard group={group} lookup={{ drug: query, snapshot }} />
        </Box>
      ))}
    </>
  );
}
