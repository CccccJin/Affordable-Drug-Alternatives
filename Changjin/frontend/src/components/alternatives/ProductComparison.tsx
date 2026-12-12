import React from 'react';
import {
  Box,
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Button,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useSearchParams } from 'react-router-dom';
import type {
  BiologicFamily,
  BiologicsData,
  EquivalenceGroup,
  SubstitutabilityData,
} from '../../types/api';
import { downloadFile } from '../../services/export/download';
import nadac from '../../data/nadac.json' with { type: 'json' };
import { namedFirst } from '../../services/api/nameMatches';
import { productId } from '../substitutability/groups';
import {
  compareProducts,
  matchesPresentation,
  products,
  selectPackage,
  type Product,
} from './compareProducts';

interface Props {
  groups: EquivalenceGroup[];
  families: BiologicFamily[];
  orange?: SubstitutabilityData;
  purple?: BiologicsData;
}

const fields: [string, (p: Product) => string | null | undefined, boolean?][] = [
  ['Product', p => p.tradeName],
  ['FDA ID', productId],
  ['Applicant', p => p.applicant],
  ['Ingredient', p => p.ingredient, true],
  ['Strength', p => p.strength, true],
  ['Dosage form', p => p.dosageForm, true],
  ['Route', p => p.route, true],
  ['Presentation', p => ('device' in p ? p.device : null), true],
  ['TE code', p => ('teCode' in p ? p.teCode : null), true],
  ['License', p => ('licenseType' in p ? p.licenseType : null)],
  ['Named reference', p => ('referenceProduct' in p ? p.referenceProduct : null)],
  ['NDC', p => p.ndc],
  ['NADAC (USD)', p => p.acquisitionCost?.toFixed(5)],
  ['Pricing unit', p => p.pricingUnit, true],
  ['Effective date', p => p.effectiveDate],
];

function SourceStrength({ product }: { product: Product }) {
  if (!('teCode' in product) || !product.sourceStrength) return null;
  return (
    <Typography variant="body2" sx={{ mt: 0.5, overflowWrap: 'anywhere' }}>
      <strong>{productId(product)} · Orange Book strength and footnote</strong>
      <br />
      {product.sourceStrength}
    </Typography>
  );
}

const ComparisonTable = ({ a, b }: { a: Product; b: Product }) => (
  <TableContainer>
    <Table
      size="small"
      aria-label="Selected products"
      sx={{
        tableLayout: 'fixed',
        overflowWrap: 'anywhere',
        '& th, & td': { px: { xs: 0.625, sm: 2 }, fontSize: { xs: '0.8125rem', sm: '0.875rem' } },
      }}
    >
      <TableHead>
        <TableRow>
          <TableCell>Field</TableCell>
          <TableCell>First</TableCell>
          <TableCell>Second</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {fields.map(([label, read, compare]) => {
          const left = read(a),
            right = read(b);
          if (
            !left &&
            !right &&
            ['License', 'Presentation', 'Named reference', 'TE code'].includes(label)
          )
            return null;
          const differs = compare && left !== right;
          return (
            <TableRow key={label} sx={differs ? { bgcolor: 'action.hover' } : {}}>
              <TableCell component="th" scope="row">
                {label}
                {differs && ' (differs)'}
              </TableCell>
              <TableCell>{left || '—'}</TableCell>
              <TableCell>{right || '—'}</TableCell>
            </TableRow>
          );
        })}
        {[a, b].map(product =>
          'teCode' in product && product.sourceStrength ? (
            <TableRow key={productId(product)}>
              <TableCell colSpan={3}>
                <SourceStrength product={product} />
              </TableCell>
            </TableRow>
          ) : null
        )}
      </TableBody>
    </Table>
  </TableContainer>
);

const ProductRecord = ({ product }: { product: Product }) => (
  <Box
    component="section"
    aria-label="Selected product record"
    sx={{ borderLeft: 3, borderColor: 'primary.main', pl: 1.5 }}
  >
    <Typography fontWeight={700}>
      {product.tradeName} · {productId(product)}
    </Typography>
    <Typography variant="body2">
      {product.ingredient} · {product.applicant}
    </Typography>
    <Typography variant="body2" sx={{ mt: 0.5 }}>
      {[product.strength, product.dosageForm, product.route, 'device' in product && product.device]
        .filter(Boolean)
        .join(' · ')}
    </Typography>
    <Typography variant="body2">
      {'teCode' in product
        ? 'Orange Book TE code ' + product.teCode
        : [
            product.licenseType,
            product.referenceProduct && 'Named reference ' + product.referenceProduct,
            product.rule && 'License rule ' + product.rule,
          ]
            .filter(Boolean)
            .join(' · ')}
    </Typography>
    <SourceStrength product={product} />
    {product.ndc &&
    product.effectiveDate &&
    product.acquisitionCost != null &&
    product.pricingUnit ? (
      <Typography variant="body2" fontWeight={600} sx={{ mt: 1 }}>
        NDC {product.ndc} · NADAC ${product.acquisitionCost.toFixed(5)} / {product.pricingUnit}
        {' · '}effective {product.effectiveDate}
      </Typography>
    ) : (
      <Typography variant="body2" sx={{ mt: 1 }}>
        NADAC unavailable for this product.
      </Typography>
    )}
  </Box>
);

const option = (p: Product) => (
  <option key={productId(p)} value={productId(p)}>
    {[
      p.tradeName,
      p.strength,
      'teCode' in p ? p.teCode : p.device,
      productId(p),
      p.applicant,
      p.dosageForm,
      p.route,
    ]
      .filter(Boolean)
      .join(' · ')}
  </option>
);

function productOptions(options: Map<string, Product>, query?: string, first?: Product) {
  const candidates = [...options.values()];
  if (!first) return namedFirst(candidates, query).map(option);
  const matches: Product[] = [];
  const other: Product[] = [];
  for (const product of candidates) {
    (matchesPresentation(first, product) ? matches : other).push(product);
  }
  const label =
    'teCode' in first
      ? 'Matching strength, form and route'
      : 'Matching strength, form, route and device';
  return (
    <>
      {!!matches.length && <optgroup label={label}>{matches.map(option)}</optgroup>}
      {!!other.length && (
        <optgroup label="Different or incomplete presentation">{other.map(option)}</optgroup>
      )}
    </>
  );
}

const ProductSelect = ({
  label,
  options,
  first,
  query,
  value,
  onChange,
}: {
  label: string;
  options: Map<string, Product>;
  first?: Product;
  query?: string;
  value: string;
  onChange: (id: string) => void;
}) => (
  <TextField
    select
    fullWidth
    size="small"
    label={label}
    value={value}
    disabled={!options.size}
    helperText={value && [value, options.get(value)?.applicant].filter(Boolean).join(' · ')}
    onChange={event => onChange(event.target.value)}
    slotProps={{
      select: { native: true },
      inputLabel: { shrink: true },
      formHelperText: { sx: { mx: 0.5, lineHeight: 1.4, overflowWrap: 'anywhere' } },
    }}
    sx={{ minWidth: 0, '& select': { textOverflow: 'ellipsis' } }}
  >
    <option value="">Choose a product</option>
    {productOptions(options, query, first)}
  </TextField>
);

interface Selection {
  first: string;
  second?: string;
  firstNdc?: string | null;
  secondNdc?: string | null;
  drug?: string;
}

function PackageSelect({
  label,
  product,
  ndc,
  onChange,
}: {
  label: string;
  product?: Product;
  ndc: string | null;
  onChange: (ndc: string) => void;
}) {
  if (!product?.ndc) return null;
  const quotes = [product, ...(product.otherPackages ?? [])];
  const missing = ndc !== null && !quotes.some(quote => quote.ndc === ndc);
  if (quotes.length === 1 && !missing) return null;
  return (
    <TextField
      select
      fullWidth
      size="small"
      label={label}
      value={missing ? '' : (ndc ?? product.ndc)}
      onChange={event => onChange(event.target.value)}
      slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
      sx={{ minWidth: 0 }}
    >
      {missing && <option value="">Choose a verified package</option>}
      {quotes.map(item => (
        <option key={item.ndc} value={item.ndc ?? ''}>
          {item.ndc} · NADAC ${item.acquisitionCost?.toFixed(5)} / {item.pricingUnit} ·{' '}
          {item.effectiveDate}
        </option>
      ))}
    </TextField>
  );
}

function EvidenceActions({ query, save }: { query: string; save: () => void }) {
  const [state, setState] = React.useState<'idle' | 'copied' | 'manual'>('idle');
  const url = window.location.origin + window.location.pathname + '#/alternatives?' + query;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setState('copied');
    } catch {
      setState('manual');
    }
  };
  return (
    <>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <Button variant="outlined" onClick={save}>
          Download evidence (JSON)
        </Button>
        <Button onClick={copy}>Copy comparison link</Button>
      </Stack>
      {state === 'copied' && <Typography role="status" variant="body2">Link copied</Typography>}
      {state === 'manual' && (
        <>
          <Typography role="status" variant="body2">
            Clipboard unavailable. Copy the comparison link manually.
          </Typography>
          <TextField
            label="Comparison link"
            value={url}
            size="small"
            slotProps={{ input: { readOnly: true } }}
            onFocus={event => event.target.select()}
          />
        </>
      )}
    </>
  );
}

export const ProductComparison = ({ groups, families, orange, purple }: Props) => {
  const [params, setParams] = useSearchParams();
  const snapshot = orange?.meta.snapshot ?? purple?.meta.snapshot;
  const first = params.get('first') ?? '';
  const second = params.get('second') ?? '';
  const outdated = !!(first || second) && params.get('snapshot') !== snapshot;
  const choices = products(groups, families);
  const firstNdc = params.get('firstNdc');
  const secondNdc = params.get('secondNdc');
  const firstProduct = !outdated ? choices.get(first) : undefined;
  const a = selectPackage(firstProduct, firstNdc);
  const others = !a
    ? new Map<string, Product>()
    : 'teCode' in a
      ? products(orange?.groups.filter(g => g.ingredient === a.ingredient) ?? [], [])
      : products(
          [],
          families.filter(f => f.members.some(m => productId(m) === first))
        );
  for (const [id, product] of others) {
    if (product.applicationNumber === a?.applicationNumber) others.delete(id);
  }
  const secondProduct = others.get(second);
  const b = selectPackage(secondProduct, secondNdc);
  const result = a && b && compareProducts(a, b);
  const packageMismatch = (firstProduct && !a) || (secondProduct && !b);
  const change = result?.changePercent;
  const meta = a && 'teCode' in a ? orange?.meta : purple?.meta;
  const ruleMeaning = result?.rule ? (meta?.rules?.[result.rule]?.meaning ?? null) : null;
  const select = (selection: Selection) => {
    const next = new URLSearchParams({ drug: selection.drug ?? params.get('drug') ?? '' });
    if (selection.first && snapshot) {
      next.set('first', selection.first);
      if (selection.firstNdc) next.set('firstNdc', selection.firstNdc);
      if (selection.second) {
        next.set('second', selection.second);
        if (selection.secondNdc) next.set('secondNdc', selection.secondNdc);
      }
      next.set('snapshot', snapshot);
    }
    setParams(next);
  };
  const packages =
    packageMismatch ||
    firstProduct?.otherPackages?.length ||
    secondProduct?.otherPackages?.length ? (
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
        <PackageSelect
          label="First package"
          product={firstProduct}
          ndc={firstNdc}
          onChange={ndc => select({ first, second, firstNdc: ndc, secondNdc })}
        />
        <PackageSelect
          label="Second package"
          product={secondProduct}
          ndc={secondNdc}
          onChange={ndc => select({ first, second, firstNdc, secondNdc: ndc })}
        />
      </Stack>
    ) : null;
  const save = () => {
    if (!result || !a || !b || !meta) return;
    const evidence = {
      snapshot,
      generated: meta.generated,
      sources: meta.sources,
      first: a,
      second: b,
      result,
      ruleMeaning,
      description:
        'changePercent is the percentage change in pharmacy acquisition cost from first to second. Null means no verified comparison.',
      disclaimer: nadac.disclaimer,
      links: {
        fda:
          'teCode' in a
            ? 'https://www.fda.gov/drugs/drug-approvals-and-databases/orange-book-data-files'
            : 'https://purplebooksearch.fda.gov/downloads',
        openFDA: 'https://open.fda.gov/data/ndc/',
        cms: 'https://www.medicaid.gov/medicaid/prescription-drugs/retail-price-survey',
      },
    };
    downloadFile(
      JSON.stringify(evidence, null, 2),
      'evidence-' + snapshot + '.json',
      'application/json'
    );
  };
  if (!snapshot || !choices.size) return null;
  return (
    <Accordion
      disableGutters
      variant="outlined"
      slotProps={{ heading: { component: 'h2' } }}
      defaultExpanded={!!(first || second)}
      sx={{ mb: 3 }}
    >
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Typography fontWeight={600}>Compare two products</Typography>
      </AccordionSummary>
      <AccordionDetails>
        <Stack spacing={2}>
          {!result && (
            <Typography variant="body2" color="text.secondary">
              Select a product from these results, then a different application for the same
              ingredient or biologic family. Each selection updates the URL.
            </Typography>
          )}
          {outdated ? (
            <Alert severity="warning">
              This link refers to a different snapshot. Select products again to review current
              records.
            </Alert>
          ) : packageMismatch ? (
            <Alert severity="warning">
              A package does not belong to the selected product. Choose a verified package or
              reselect the product.
            </Alert>
          ) : (
            ((first && !a) || (second && !b)) && (
              <Alert severity="warning">A selected product was not found in these records.</Alert>
            )
          )}
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
            <ProductSelect
              label="First product"
              options={choices}
              query={params.get('drug') ?? ''}
              value={a ? first : ''}
              onChange={id => select({ first: id })}
            />
            <ProductSelect
              label="Second product"
              options={others}
              first={a}
              value={b ? second : ''}
              onChange={id => select({ first, firstNdc, second: id })}
            />
          </Stack>
          {a && !b && <ProductRecord product={a} />}
          {!result && packages}
          {a && b && result && (
            <>
              <Alert
                severity="info"
                role="status"
                icon={false}
                sx={{ '& .MuiAlert-message': { width: '100%' }, color: 'text.primary' }}
              >
                <strong>
                  {result.rule === 'U3' ? 'U3 · Undetermined' : (result.rule ?? 'Undetermined')}
                </strong>{' '}
                · {result.reason}
                <Typography variant="body2" sx={{ my: 0.5, fontWeight: 600 }}>
                  {change == null
                    ? 'No verified acquisition cost comparison for this pair.'
                    : change === 0
                      ? 'The two surveyed acquisition costs are equal.'
                      : 'The second NADAC is ' +
                        (Math.abs(change) < 0.05 ? '<0.1' : Math.abs(change).toFixed(1)) +
                        '% ' +
                        (change > 0 ? 'higher' : 'lower') +
                        ' than the first per ' +
                        a.pricingUnit +
                        '.'}
                </Typography>
                {ruleMeaning && <Typography variant="body2">{ruleMeaning}</Typography>}
              </Alert>
              <Button
                size="small"
                startIcon={<SwapHorizIcon />}
                sx={{ alignSelf: 'flex-start' }}
                onClick={() =>
                  select({
                    first: second,
                    second: first,
                    firstNdc: secondNdc,
                    secondNdc: firstNdc,
                    drug: choices.has(second) ? undefined : b.tradeName,
                  })
                }
              >
                Swap products
              </Button>
              {packages}
              <ComparisonTable a={a} b={b} />
              <Typography variant="caption" color="text.secondary">
                {'teCode' in a ? (
                  <a
                    href="https://www.fda.gov/drugs/drug-approvals-and-databases/orange-book-data-files"
                    target="_blank"
                    rel="noreferrer"
                  >
                    FDA Orange Book files
                  </a>
                ) : (
                  <a
                    href="https://purplebooksearch.fda.gov/downloads"
                    target="_blank"
                    rel="noreferrer"
                  >
                    FDA Purple Book files
                  </a>
                )}
                {' · '}
                <a href="https://open.fda.gov/data/ndc/" target="_blank" rel="noreferrer">
                  openFDA NDC
                </a>
                {' · '}
                <a
                  href="https://www.medicaid.gov/medicaid/prescription-drugs/retail-price-survey"
                  target="_blank"
                  rel="noreferrer"
                >
                  CMS NADAC
                </a>
              </Typography>
              <EvidenceActions key={params.toString()} query={params.toString()} save={save} />
            </>
          )}
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
};
