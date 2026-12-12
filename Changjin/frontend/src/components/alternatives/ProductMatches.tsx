import { useState, type ComponentProps } from 'react';
import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import type { BiologicFamily, BiologicMember, EquivalenceGroup } from '../../types/api';
import { BiologicFamilyCard } from '../substitutability/BiologicFamilyCard';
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

function biologicPresentations(families: BiologicFamily[]) {
  const result = new Map<string, Set<BiologicMember>>();
  for (const family of families) {
    for (const member of family.members) {
      const label = [
        families.length > 1 && (family.referenceProduct || family.molecule),
        member.strength || 'Strength unspecified',
        member.device || 'Device unspecified',
        member.dosageForm || 'Form unspecified',
        member.route || 'Route unspecified',
      ].filter(Boolean).join(' · ');
      const matching = result.get(label) ?? new Set<BiologicMember>();
      matching.add(member);
      result.set(label, matching);
    }
  }
  return result;
}

function PresentationSelect({ label, all, choices, value, onChange }: {
  label: string;
  all: string;
  choices: Iterable<string>;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <TextField select fullWidth size="small" label={label}
      value={value} onChange={event => onChange(event.target.value)}
      slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
      sx={{ bgcolor: 'background.paper', borderRadius: 1, maxWidth: 620 }}>
      <option value="">{all}</option>
      {[...choices].map(item => <option key={item} value={item}>{item}</option>)}
    </TextField>
  );
}

/** A presentation can appear under multiple TE codes. Preserve each source group. */
export function ProductMatches({ query, onReview, groups, families, ...sources }: Props) {
  const [selection, setSelection] = useState('');
  const [expanded, setExpanded] = useState(false);
  const choices = presentations(groups);
  const matching = choices.get(selection) ?? groups;
  const shown = expanded || selection ? matching : matching.slice(0, PREVIEW);
  const [biologicSelection, setBiologicSelection] = useState('');
  const options = biologicPresentations(families);
  const selected = options.get(biologicSelection);
  // Keep the reference name, original count and family-wide B5 warning.
  // Only an exact match can remain in the evidence, pair and cost displays.
  const matchingFamilies = !selected ? families : families
    .map(family => ({ ...family, members: family.members.filter(member => selected.has(member)) }))
    .filter(family => family.members.length > 0);
  const snapshot = sources.orange?.meta.snapshot;
  const purpleSnapshot = sources.purple?.meta.snapshot;
  return (
    <>
      {groups.length > PREVIEW && (
        <Stack spacing={1} sx={{ mb: 2, mt: 2 }}>
          <PresentationSelect
            label="Strength, form and route"
            all="All strengths and forms"
            choices={choices.keys()}
            value={selection}
            onChange={value => {
              setSelection(value);
              setExpanded(false);
            }}
          />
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
      {options.size > 1 && (
        <Box sx={{ my: 2 }}>
          <PresentationSelect
            label="Biologic presentation"
            all="All presentations"
            choices={options.keys()}
            value={biologicSelection}
            onChange={setBiologicSelection}
          />
        </Box>
      )}
      <ProductComparison groups={matching} families={matchingFamilies} {...sources} />
      {shown.map(group => (
        <Box key={groupKey(group)} sx={{ mb: 4 }}>
          <SwitchSummary group={group} onReview={snapshot ? onReview : undefined} />
          <EquivalenceGroupCard group={group} lookup={{ drug: query, snapshot }} />
        </Box>
      ))}
      {matchingFamilies.map(family => (
        <BiologicFamilyCard
          key={[family.molecule, family.referenceProduct, biologicSelection].join('|')}
          family={family}
          lookup={{ drug: query, snapshot: purpleSnapshot }}
          onReview={purpleSnapshot ? onReview : undefined}
        />
      ))}
    </>
  );
}
