import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useSearchParams } from 'react-router-dom';
import type { BiologicFamily, EquivalenceGroup } from '../../types/api';
import { oldestSource, SnapshotMismatch } from '../../services/api/release';
import { useAlternatives } from '../../hooks/useAlternatives';
import { EquivalenceGroupCard } from '../substitutability/EquivalenceGroupCard';
import { groupKey, groupLabel, switchPair } from '../substitutability/groups';
import { ClinicalDisclaimer } from '../substitutability/ClinicalDisclaimer';
import { NadacDisclaimer } from '../substitutability/NadacDisclaimer';
import { formatAmount, numberCell } from '../substitutability/format';
import { BiologicFamilyCard } from '../substitutability/BiologicFamilyCard';
import { AtcClassPanel } from '../substitutability/AtcClassPanel';
import { useAtcClasses } from '../../hooks/useAtcClasses';
import { BatchReview } from './BatchReview';
import { ProductComparison } from './ProductComparison';
import { SwitchSummary } from './SwitchSummary';
import { serifStack } from '../../styles/theme';

/** Brands with a large, verifiable saving — a starting point that is not empty. */
const EXAMPLES = ['Lipitor 20 mg', 'Semglee', 'Cialis 20 mg', 'Humira'];

const HighlightTable: React.FC<{ groups: EquivalenceGroup[]; onPick: (name: string) => void }> = ({
  groups,
  onPick,
}) => (
  <TableContainer component={Paper} variant="outlined">
    <Table size="small">
      <TableHead>
        <TableRow>
          <TableCell>Brand</TableCell>
          <TableCell>Generic product</TableCell>
          <TableCell sx={numberCell}>Brand NADAC $/unit</TableCell>
          <TableCell sx={numberCell}>Generic NADAC $/unit</TableCell>
          <TableCell sx={numberCell}>NADAC reduction</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {groups.map(group => {
          const pair = switchPair(group);
          if (!pair) return null;
          return (
            <TableRow
              key={groupKey(group)}
              hover
              sx={{ cursor: 'pointer' }}
              onClick={() => onPick(pair.brand.tradeName)}
            >
              <TableCell>
                <Button size="small" onClick={event => { event.stopPropagation(); onPick(pair.brand.tradeName); }}>
                  {pair.brand.tradeName}
                </Button>
                <Typography variant="caption" display="block">{groupLabel(group)} · {group.strength} · per {pair.brand.pricingUnit}</Typography>
              </TableCell>
              <TableCell>{pair.generic.tradeName}</TableCell>
              <TableCell sx={numberCell}>{formatAmount(pair.brand.acquisitionCost)}</TableCell>
              <TableCell sx={numberCell}>{formatAmount(pair.generic.acquisitionCost)}</TableCell>
              <TableCell sx={{ ...numberCell, fontWeight: 700, color: 'success.dark' }}>
                {group.savingPercent!.toFixed(1)}%
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  </TableContainer>
);

const BiologicHighlightTable: React.FC<{
  families: BiologicFamily[];
  onPick: (name: string) => void;
}> = ({ families, onPick }) => (
  <TableContainer component={Paper} variant="outlined">
    <Table size="small">
      <TableHead>
        <TableRow>
          <TableCell>Reference biologic</TableCell>
          <TableCell>Cheapest follow-on</TableCell>
          <TableCell sx={numberCell}>Reference NADAC $/unit</TableCell>
          <TableCell sx={numberCell}>Follow-on NADAC $/unit</TableCell>
          <TableCell sx={numberCell}>NADAC reduction</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {families.map(family => {
          const saving = family.savings[0];
          return (
            <TableRow
              key={family.molecule + family.referenceProduct}
              hover
              sx={{ cursor: 'pointer' }}
              onClick={() => onPick(saving.fromName)}
            >
              <TableCell>
                <Button size="small" onClick={event => { event.stopPropagation(); onPick(saving.fromName); }}>
                  {saving.fromName}
                </Button>
                <Typography variant="caption" display="block">{saving.strength} · per {saving.pricingUnit}</Typography>
              </TableCell>
              <TableCell>
                {saving.toName}{' '}
                <Chip
                  label={saving.rule}
                  size="small"
                  variant="outlined"
                  color={saving.grade === 'A' ? 'success' : 'warning'}
                  sx={{ ml: 0.5 }}
                />
              </TableCell>
              <TableCell sx={numberCell}>{formatAmount(saving.fromAcquisitionCost)}</TableCell>
              <TableCell sx={numberCell}>{formatAmount(saving.toAcquisitionCost)}</TableCell>
              <TableCell sx={{ ...numberCell, fontWeight: 700, color: 'success.dark' }}>
                {saving.savingPercent.toFixed(1)}%
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  </TableContainer>
);

export const CheaperAlternatives: React.FC = () => {
  // The query lives in the URL so a result is a link someone can send.
  const [searchParams, setSearchParams] = useSearchParams();
  const batch = searchParams.get('view') === 'review';
  const query = batch ? '' : searchParams.get('drug') ?? '';
  const [draft, setDraft] = useState(query);

  const direct = searchParams.get('view') === 'atc';
  React.useEffect(() => setDraft(query), [query]);
  const result = useAlternatives(query, !direct);
  const { orange, purple } = result;
  const selecting = !direct && !batch && (searchParams.has('first') || searchParams.has('second'));
  const ingredients = direct ? [query] : selecting ? [] : [...new Set(result.groups.map(g => g.ingredient))];
  const atc = useAtcClasses(ingredients, direct);
  const ob = !direct ? orange.data?.meta : undefined;
  const pb = !direct ? purple.data?.meta : undefined;
  const metadata = [ob, pb, ...(direct || ingredients.length ? [atc.meta] : [])];
  const oldest = metadata.flatMap(m => m ? [oldestSource(m)] : []).sort()[0];
  const issues = [
    { name: 'Orange Book', failed: !direct && orange.isError, error: orange.error, retry: orange.refetch },
    { name: 'Purple Book', failed: !direct && purple.isError, error: purple.error, retry: purple.refetch },
    { name: 'ATC', failed: (direct || ingredients.length > 0) && !!atc.error, error: atc.error, retry: atc.retry },
  ].filter(source => source.failed);
  const classes = <AtcClassPanel classes={atc.classes} queryName={query} rule={atc.rule} rules={atc.rules} />;

  const submit = (value: string) => {
    setDraft(value);
    const next = new URLSearchParams(direct ? { view: 'atc' } : {});
    if (value.trim()) next.set('drug', value.trim());
    else next.delete('drug');
    setSearchParams(next);
  };

  return (
    <Box>
      <Box className="anim-fade-up" sx={{ mb: 4 }}>
        <Typography variant="overline" sx={{ color: 'primary.main', display: 'block', mb: 0.5 }}>
          Substitutability
        </Typography>
        <Typography variant="h2" component="h1" sx={{ mb: 1.5, fontFamily: serifStack }}>
          {batch ? 'Batch product review' : direct ? 'WHO ATC class lookup' : 'Therapeutic equivalence lookup'}
        </Typography>
        <Typography variant="body1" color="text.secondary" sx={{ maxWidth: 660 }}>
          {batch ? 'Check public product IDs and compare a previous review with the current FDA indexes.'
            : direct ? 'Browse substances by chemical subgroup. Classification alone does not establish equivalence.'
            : 'Check FDA product records and compare verified pharmacy acquisition costs.'}
        </Typography>
      </Box>

      <ClinicalDisclaimer generated={oldest} />
      <Tabs value={batch ? 'review' : direct ? 'atc' : 'fda'} aria-label="Lookup source"
        variant="fullWidth" sx={{ mb: 2, '& .MuiTab-root': {
          minWidth: 0, px: { xs: 0.5, sm: 2 }, fontSize: { xs: '0.75rem', sm: '0.875rem' }, lineHeight: 1.3,
        } }}
        onChange={(_, value) => {
          setDraft('');
          setSearchParams(value === 'fda' ? {} : { view: value });
        }}>
        <Tab value="fda" label="FDA products" />
        <Tab value="atc" label="WHO ATC classes" />
        <Tab value="review" label="Batch review" />
      </Tabs>

      {!batch && <Paper variant="outlined" sx={{ p: 2.5, mb: 4 }}>
        <Box
          component="form"
          onSubmit={(event: React.FormEvent) => {
            event.preventDefault();
            submit(draft);
          }}
        >
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField
              fullWidth
              size="small"
              label={direct ? 'Ingredient or ATC class code' : 'Brand or generic name, optional strength'}
              placeholder={direct ? 'C10AA or atorvastatin' : 'Lipitor 20 mg'}
              value={draft}
              onChange={event => setDraft(event.target.value)}
            />
            <Button type="submit" variant="contained" startIcon={<SearchIcon />}>
              Find
            </Button>
          </Stack>
        </Box>

        {/* Outside the form on purpose: a clickable MUI Chip renders a <button>,
            which inside a form defaults to type="submit" and would re-submit the
            stale draft, undoing the value the chip just set. */}
        <Stack direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: 'wrap', gap: 1 }}>
          <Typography variant="caption" color="text.secondary" sx={{ alignSelf: 'center' }}>
            Try:
          </Typography>
          {(direct ? ['C10AA', 'N06AB', 'Atorvastatin'] : EXAMPLES).map(name => (
            <Chip key={name} label={name} size="small" onClick={() => submit(name)} />
          ))}
        </Stack>
      </Paper>}

      {issues.map(source => (
        <Alert key={source.name} severity="warning" sx={{ mb: 2 }}
          action={<Button size="small" onClick={() => void source.retry()}>Retry {source.name}</Button>}>
          {source.name} records are unavailable. {source.error instanceof SnapshotMismatch
            ? source.error.message : 'Results may be incomplete.'}
        </Alert>
      ))}
      <Stack spacing={0.5} sx={{ mb: 2, color: 'text.secondary' }}>
        {ob && <Typography variant="body2">
          {ob.coverage.groups.toLocaleString()} Orange Book groups · {ob.coverage.withAcquisitionCostSaving?.toLocaleString() ?? '—'} with comparable NADAC
          {ob.sources && ' · FDA file ' + ob.sources.orange_book.date}
        </Typography>}
        {pb && <Typography variant="body2">
          {pb.coverage.families ?? '—'} biologic families · {pb.coverage.withAcquisitionCostSaving ?? '—'} with comparable NADAC
          {pb.sources && ' · Purple Book ' + pb.sources.purple_book.date.slice(0, 7)}
        </Typography>}
        {direct && atc.meta && <Typography variant="body2">
          {atc.meta.coverage.classes} ATC classes · {atc.meta.coverage.withAcquisitionCost ?? '—'} with NADAC records
          {atc.meta.sources && ' · RxNav ' + atc.meta.sources.rxnav.date}
        </Typography>}
        {metadata.some(m => m?.snapshot) && <Typography variant="caption">
          CMS NADAC {metadata.find(m => m?.sources)?.sources?.nadac.date} · openFDA NDC{' '}
          {metadata.find(m => m?.sources)?.sources?.openfda_ndc.date} · snapshot {metadata.find(m => m?.snapshot)?.snapshot}
        </Typography>}
        {ob && pb && <Typography variant="caption">
          Groups, families and ATC classes count different memberships and cannot be added together.
        </Typography>}
      </Stack>
      {batch && (orange.data && purple.data
        ? <BatchReview orange={orange.data} purple={purple.data} />
        : <Alert severity="info">Batch review requires both FDA indexes to check for missing products.</Alert>)}
      {((!direct && result.status === 'loading') || (direct && atc.loading)) && (
        <Stack role="status" direction="row" spacing={1} alignItems="center">
          <CircularProgress size={18} /> <Typography>Loading records…</Typography>
        </Stack>
      )}
      {direct && atc.meta && <>
        {query && !atc.classes.length && <Alert severity="info">No match in the loaded ATC index.</Alert>}
        {classes}
        {atc.classes.length > 0 && <NadacDisclaimer />}
      </>}
      {!direct && !batch && result.status === 'no-match' && (
        <Alert severity="info" variant="outlined">
          <Typography variant="body2" sx={{ mb: 1 }}>
            No match in the loaded indexes for <strong>{result.query}</strong>. This does not establish
            FDA status. Try a full name without the strength, or check the spelling.
          </Typography>
          {result.suggestions.length > 0 && (
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
              {result.suggestions.map(name => (
                <Chip key={name} label={name} size="small" onClick={() => submit(name)} />
              ))}
            </Stack>
          )}
        </Alert>
      )}

      {!direct && !batch && result.status === 'idle' && (
        <>
          {result.highlights.length > 0 && <>
            <Typography variant="h6" gutterBottom>Published pharmacy acquisition cost differences</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Each example uses one strength, one shared FDA code and the same pricing unit.
            </Typography>
            <HighlightTable groups={result.highlights} onPick={submit} />
          </>}

          {result.biologicHighlights.length > 0 && (
            <>
              <Typography variant="h6" sx={{ mt: 4 }} gutterBottom>
                Biologics
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                Purple Book follow-ons with published NADAC costs.
              </Typography>
              <BiologicHighlightTable families={result.biologicHighlights} onPick={submit} />
            </>
          )}

          <NadacDisclaimer />
        </>
      )}

      {!direct && !batch && result.status === 'found' && (
        <>
          <Typography variant="h6" gutterBottom>
            {selecting ? 'Product comparison' : [
              result.groups.length > 0 &&
                `${result.groups.length} equivalence group${result.groups.length === 1 ? '' : 's'}`,
              result.biologics.length > 0 &&
                `${result.biologics.length} biologic famil${result.biologics.length === 1 ? 'y' : 'ies'}`,
            ]
              .filter(Boolean)
              .join(' and ')}{' '}
            for {result.query}
          </Typography>

          {selecting && <Button sx={{ mb: 1 }} onClick={() => submit(query)}>Back to all matches</Button>}
          <ProductComparison key={query + (selecting ? '/pair' : '/all')} groups={result.groups} families={result.biologics}
            orange={orange.data} purple={purple.data} />
          {!selecting && result.groups.map(group => (
            <Box key={groupKey(group)} sx={{ mb: 4 }}>
              <SwitchSummary group={group} />
              <EquivalenceGroupCard group={group} />
            </Box>
          ))}

          {!selecting && result.biologics.map(family => (
            <BiologicFamilyCard key={family.molecule + family.referenceProduct} family={family} />
          ))}

          {!selecting && classes}
          <NadacDisclaimer />
        </>
      )}
    </Box>
  );
};
