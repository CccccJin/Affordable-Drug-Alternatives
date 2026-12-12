import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Skeleton,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { Navigate, useSearchParams } from 'react-router-dom';
import { DrugNameInput } from './DrugNameInput';
import { ComparisonExamples } from './ComparisonExamples';
import { SnapshotMismatch } from '../../services/api/release';
import { useAlternatives } from '../../hooks/useAlternatives';
import { EquivalenceGroupCard } from '../substitutability/EquivalenceGroupCard';
import { groupKey, isProductId } from '../substitutability/groups';
import { products } from './compareProducts';
import { ClinicalDisclaimer } from '../substitutability/ClinicalDisclaimer';
import { NadacDisclaimer } from '../substitutability/NadacDisclaimer';
import { BiologicFamilyCard } from '../substitutability/BiologicFamilyCard';
import { AtcClassPanel } from '../substitutability/AtcClassPanel';
import { useAtcClasses } from '../../hooks/useAtcClasses';
import { BatchReview } from './BatchReview';
import { ProductComparison } from './ProductComparison';
import { SwitchSummary } from './SwitchSummary';
import { serifStack } from '../../styles/theme';

/** Examples cover a strength-specific lookup and biologic product families. */
const EXAMPLES = ['Lipitor 20 mg', 'Semglee', 'Cialis 20 mg', 'Humira'];

function LoadingRecords() {
  return (
    <Box role="status" sx={{ minHeight: '80svh', pt: 1 }}>
      <Typography variant="body2" color="text.secondary">Loading records…</Typography>
      <Stack aria-hidden="true" spacing={1.5} sx={{ mt: 2 }}>
        <Skeleton animation={false} variant="rounded" height={22} width="50%" />
        <Skeleton animation={false} variant="rounded" height={88} />
        <Skeleton animation={false} variant="rounded" height={164} />
      </Stack>
    </Box>
  );
}

const lookupFields = new Set(['view', 'drug', 'first', 'second', 'firstNdc', 'secondNdc', 'snapshot']);

function validLookupLink(params: URLSearchParams) {
  const view = params.get('view') ?? 'fda';
  for (const key of params.keys()) {
    if (!lookupFields.has(key) || params.getAll(key).length !== 1) return false;
    if (view === 'review' && key !== 'view') return false;
    if (view === 'atc' && key !== 'view' && key !== 'drug') return false;
  }
  if (view !== 'fda') return view === 'atc' || view === 'review';
  const drug = params.get('drug')?.trim() ?? '';
  if (params.has('snapshot') && !params.has('first') &&
      !isProductId(drug.toUpperCase()) && !/^\d{11}$/.test(drug)) return false;
  if (params.has('second') && !params.has('first')) return false;
  for (const side of ['first', 'second']) {
    if (params.has(side) && (!drug || !isProductId(params.get(side) ?? ''))) return false;
    const ndc = params.get(side + 'Ndc');
    if (ndc !== null && (!params.has(side) || !/^\d{11}$/.test(ndc))) return false;
  }
  return true;
}

export function CheaperAlternatives() {
  const [params, setParams] = useSearchParams();
  if (validLookupLink(params)) return <Lookup />;
  return (
    <Box>
      <Typography variant="h2" component="h1" gutterBottom>Check the lookup link</Typography>
      <Alert severity="warning">
        The link contains a missing, repeated or unsupported lookup setting.
        Search again to select the products and packages from the current records.
      </Alert>
      <Button variant="contained" sx={{ mt: 2 }} onClick={() => setParams({}, { replace: true })}>
        Start a new FDA lookup
      </Button>
    </Box>
  );
}

const Lookup: React.FC = () => {
  // The query lives in the URL so a result is a link someone can send.
  const [searchParams, setSearchParams] = useSearchParams();
  const batch = searchParams.get('view') === 'review';
  const query = batch ? '' : (searchParams.get('drug') ?? '');
  const [draft, setDraft] = useState(query);

  const direct = searchParams.get('view') === 'atc';
  React.useEffect(() => setDraft(query), [query]);
  const result = useAlternatives(query, !direct);
  const { orange, purple } = result;
  const selecting = !direct && !batch && (searchParams.has('first') || searchParams.has('second'));
  const ingredients = direct
    ? [query]
    : selecting
      ? []
      : [...new Set(result.groups.map(g => g.ingredient))];
  const atc = useAtcClasses(ingredients, direct);
  const ob = !direct ? orange.data?.meta : undefined;
  const pb = !direct ? purple.data?.meta : undefined;
  const metadata = [ob, pb, ...(direct || ingredients.length ? [atc.meta] : [])];
  const pending = direct ? atc.loading : result.status === 'loading';
  const relevant =
    !direct && result.status === 'found'
      ? [
          result.groups.length ? ob : undefined,
          result.biologics.length ? pb : undefined,
          !selecting && atc.classes.length ? atc.meta : undefined,
        ]
      : metadata;
  const issues = [
    {
      name: 'Orange Book',
      failed: !direct && orange.isError,
      error: orange.error,
      retry: orange.refetch,
    },
    {
      name: 'Purple Book',
      failed: !direct && purple.isError,
      error: purple.error,
      retry: purple.refetch,
    },
    {
      name: 'ATC',
      failed: (direct || ingredients.length > 0) && !!atc.error,
      error: atc.error,
      retry: atc.retry,
    },
  ].filter(source => source.failed);
  const classes = (
    <AtcClassPanel classes={atc.classes} queryName={query} rule={atc.rule} rules={atc.rules} />
  );

  const submit = (value: string) => {
    setDraft(value);
    const next = new URLSearchParams(direct ? { view: 'atc' } : {});
    if (value.trim()) next.set('drug', value.trim());
    else next.delete('drug');
    setSearchParams(next);
  };

  const reviewPair = (first: string, second: string, drug = query) => {
    const snapshot = ob?.snapshot ?? pb?.snapshot;
    if (snapshot) setSearchParams({ drug, first, second, snapshot });
  };
  React.useLayoutEffect(() => {
    if (selecting && window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'instant' });
  }, [selecting]);

  const identified = React.useMemo((): Record<string, string> | undefined => {
    const id = query.trim().toUpperCase();
    if (direct || selecting) return undefined;
    if (/^\d{11}$/.test(id)) {
      if (!orange.data || !purple.data || orange.data.meta.snapshot !== purple.data.meta.snapshot)
        return undefined;
      const matches = [...products(orange.data.groups, purple.data.families)].filter(
        ([, m]) => m.ndc === id || m.otherPackages?.some(quote => quote.ndc === id)
      );
      if (matches.length !== 1) return undefined;
      const [[first, product]] = matches;
      return { first, firstNdc: id, drug: product.tradeName };
    }
    if (!isProductId(id)) return undefined;
    const product = id.startsWith('BLA')
      ? products([], purple.data?.families ?? []).get(id)
      : products(orange.data?.groups ?? [], []).get(id);
    if (!product) return undefined;
    return { drug: product.tradeName, first: id };
  }, [query, direct, selecting, orange.data, purple.data]);
  const snapshot = ob?.snapshot ?? pb?.snapshot;
  if (identified && snapshot) {
    return (
      <Navigate
        replace
        to={{
          search: new URLSearchParams({
            ...identified,
            snapshot: searchParams.get('snapshot') ?? snapshot,
          }).toString(),
        }}
      />
    );
  }

  const coverage = (
    <Stack
      component="aside"
      aria-label="Index coverage"
      spacing={0.5}
      sx={{ mt: 3, mb: 2, color: 'text.secondary' }}
    >
      {ob && (
        <Typography variant="body2">
          {ob.coverage.groups.toLocaleString()} Orange Book groups ·{' '}
          {ob.coverage.withAcquisitionCostSaving?.toLocaleString() ?? '—'} with comparable NADAC
          {ob.coverage.packages != null &&
            ' · ' + ob.coverage.packages.toLocaleString() + ' surveyed packages'}
          {ob.sources && ' · FDA file ' + ob.sources.orange_book.date}
        </Typography>
      )}
      {pb && (
        <Typography variant="body2">
          {pb.coverage.families ?? '—'} biologic families ·{' '}
          {pb.coverage.withAcquisitionCostSaving ?? '—'} with comparable NADAC
          {pb.coverage.packages != null &&
            ' · ' + pb.coverage.packages.toLocaleString() + ' surveyed packages'}
          {pb.sources && ' · Purple Book ' + pb.sources.purple_book.date.slice(0, 7)}
        </Typography>
      )}
      {direct && atc.meta && (
        <Typography variant="body2">
          {atc.meta.coverage.classes} ATC classes · {atc.meta.coverage.withAcquisitionCost ?? '—'}{' '}
          with NADAC records
          {atc.meta.sources && ' · RxNav ' + atc.meta.sources.rxnav.date}
        </Typography>
      )}
      {metadata.some(m => m?.snapshot) && (
        <Typography variant="caption">
          CMS NADAC {metadata.find(m => m?.sources)?.sources?.nadac.date} · openFDA NDC{' '}
          {metadata.find(m => m?.sources)?.sources?.openfda_ndc.date} · snapshot{' '}
          {metadata.find(m => m?.snapshot)?.snapshot}
        </Typography>
      )}
      {ob && pb && (
        <Typography variant="caption">
          Groups, families and ATC classes count different memberships and cannot be added together.
        </Typography>
      )}
    </Stack>
  );

  return (
    <Box sx={{ overflowWrap: 'anywhere' }}>
      {selecting && (
        <Button size="small" onClick={() => submit(query)} sx={{ mb: 1 }}>
          ← Back to all matches
        </Button>
      )}
      <Typography variant="h2" component="h1" sx={{ mb: 1.5, fontFamily: serifStack }}>
        {selecting
          ? 'Product comparison'
          : batch
            ? 'Batch product review'
            : direct
              ? 'WHO ATC class lookup'
              : 'FDA product lookup'}
      </Typography>
      {!selecting && (
        <>
          {!query && (
            <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 660, mb: 1 }}>
              {batch
                ? 'Check public product IDs and compare a previous review with the current FDA indexes.'
                : direct
                  ? 'Browse substances by chemical subgroup. Classification alone does not establish equivalence.'
                  : 'Enter a name with optional strength, an FDA product ID (NDA020702/002) or an 11-digit NDC.'}
            </Typography>
          )}
          <Tabs
            value={batch ? 'review' : direct ? 'atc' : 'fda'}
            aria-label="Lookup source"
            variant="fullWidth"
            sx={{
              mb: 2,
              '& .MuiTab-root': {
                minWidth: 0,
                px: { xs: 0.5, sm: 2 },
                fontSize: { xs: '0.75rem', sm: '0.875rem' },
                lineHeight: 1.3,
              },
            }}
            onChange={(_, value) => {
              setDraft('');
              setSearchParams(value === 'fda' ? {} : { view: value });
            }}
          >
            <Tab value="fda" label="FDA products" />
            <Tab value="atc" label="WHO ATC classes" />
            <Tab value="review" label="Batch review" />
          </Tabs>

          {!batch && (
            <Box sx={{ mb: 2 }}>
              <Box
                component="form"
                onSubmit={(event: React.FormEvent) => {
                  event.preventDefault();
                  submit(draft);
                }}
              >
                <Stack direction="row" spacing={1}>
                  {direct ? (
                    <TextField
                      fullWidth
                      size="small"
                      sx={{ minWidth: 0, bgcolor: 'background.paper', borderRadius: 1 }}
                      label="Ingredient or ATC class code"
                      placeholder="C10AA or atorvastatin"
                      value={draft}
                      onChange={event => setDraft(event.target.value)}
                    />
                  ) : (
                    <DrugNameInput value={draft} onEdit={setDraft} onChoose={submit} />
                  )}
                  <Button
                    type="submit"
                    variant="contained"
                    sx={{
                      px: 2,
                      '& .MuiButton-startIcon': { display: { xs: 'none', sm: 'flex' } },
                    }}
                    startIcon={<SearchIcon />}
                  >
                    Find
                  </Button>
                </Stack>
              </Box>

              {/* Outside the form on purpose: a clickable MUI Chip renders a <button>,
            which inside a form defaults to type="submit" and would re-submit the
            stale draft, undoing the value the chip just set. */}
              {!query && (
                <Stack direction="row" sx={{ mt: 1.25, flexWrap: 'wrap', gap: 1 }}>
                  <Typography variant="caption" color="text.secondary" sx={{ alignSelf: 'center' }}>
                    Try:
                  </Typography>
                  {(direct ? ['C10AA', 'N06AB', 'Atorvastatin'] : EXAMPLES).map(name => (
                    <Chip key={name} label={name} size="small" onClick={() => submit(name)} />
                  ))}
                </Stack>
              )}
            </Box>
          )}
        </>
      )}
      <ClinicalDisclaimer records={pending ? [] : relevant} />
      {issues.map(source => (
        <Alert
          key={source.name}
          severity="warning"
          sx={{ mb: 2 }}
          action={
            <Button size="small" onClick={() => void source.retry()}>
              Retry {source.name}
            </Button>
          }
        >
          {source.name} records are unavailable.{' '}
          {source.error instanceof SnapshotMismatch
            ? source.error.message
            : 'Results may be incomplete.'}
        </Alert>
      ))}
      {!pending && !query && coverage}
      {batch && !pending &&
        (orange.data && purple.data ? (
          <BatchReview orange={orange.data} purple={purple.data} />
        ) : (
          <Alert severity="info">
            Batch review requires both FDA indexes to check for missing products.
          </Alert>
        ))}
      {pending && <LoadingRecords />}
      {direct && atc.meta && (
        <>
          {query && !atc.classes.length && (
            <Alert severity="info">No match in the loaded ATC index.</Alert>
          )}
          {classes}
          {atc.classes.length > 0 && <NadacDisclaimer />}
        </>
      )}
      {!direct && !batch && result.status === 'no-match' && (
        <Alert severity="info" variant="outlined">
          <Typography variant="body2" sx={{ mb: 1 }}>
            No match in the loaded indexes for <strong>{result.query}</strong>. This does not
            establish FDA status.{' '}
            {/^[\d-]+$/.test(result.query)
              ? 'Use the complete 11-digit NDC. Both indexes must load. Only a surveyed package linked to one product can be resolved.'
              : 'Check the spelling or try the full name without a strength.'}
          </Typography>
          {result.suggestions.length > 0 && (
            <Stack
              direction="row"
              aria-label="Similar names"
              role="group"
              sx={{ flexWrap: 'wrap', gap: 1 }}
            >
              {result.suggestions.map(name => (
                <Button
                  key={name}
                  variant="outlined"
                  size="small"
                  onClick={() => submit(name)}
                  sx={{ whiteSpace: 'normal', maxWidth: '100%', overflowWrap: 'anywhere' }}
                >
                  {name}
                </Button>
              ))}
            </Stack>
          )}
        </Alert>
      )}

      {!direct && !batch && result.status === 'idle' && (
        <>
          <ComparisonExamples
            groups={result.highlights}
            families={result.biologicHighlights}
            onReview={reviewPair}
          />
          <NadacDisclaimer />
        </>
      )}

      {!direct && !batch && result.status === 'found' && (
        <>
          {!selecting && (
            <Typography variant="h6" component="h2" gutterBottom>
              {[
                result.groups.length > 0 &&
                  `${result.groups.length} equivalence group${result.groups.length === 1 ? '' : 's'}`,
                result.biologics.length > 0 &&
                  `${result.biologics.length} biologic famil${result.biologics.length === 1 ? 'y' : 'ies'}`,
              ]
                .filter(Boolean)
                .join(' and ')}{' '}
              for {result.query}
            </Typography>
          )}
          <ProductComparison
            key={query + (selecting ? '/pair' : '/all')}
            groups={result.groups}
            families={result.biologics}
            orange={orange.data}
            purple={purple.data}
          />
          {!selecting &&
            result.groups.map(group => (
              <Box key={groupKey(group)} sx={{ mb: 4 }}>
                <SwitchSummary group={group} onReview={ob?.snapshot ? reviewPair : undefined} />
                <EquivalenceGroupCard
                  group={group}
                  lookup={{ drug: query, snapshot: ob?.snapshot }}
                />
              </Box>
            ))}

          {!selecting &&
            result.biologics.map(family => (
              <BiologicFamilyCard
                key={family.molecule + family.referenceProduct}
                family={family}
                lookup={{ drug: query, snapshot: pb?.snapshot }}
                onReview={pb?.snapshot ? reviewPair : undefined}
              />
            ))}

          {!selecting && classes}
          <NadacDisclaimer />
        </>
      )}
      {query && !pending && coverage}
    </Box>
  );
};
