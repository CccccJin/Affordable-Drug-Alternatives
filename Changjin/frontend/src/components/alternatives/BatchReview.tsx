import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Box, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import type { BiologicsData, NadacPackage, SubstitutabilityData } from '../../types/api';
import { downloadFile } from '../../services/export/download';
import { NadacDisclaimer } from '../substitutability/NadacDisclaimer';
import { products } from './compareProducts';
import { labels, MAX_BYTES, parseList, readPrevious, review, type Previous } from './reviewProducts';

interface Props { orange: SubstitutabilityData; purple: BiologicsData }

type ReviewRow = ReturnType<typeof review>['records'][number];

const amount = (record: ReviewRow['current'] | NadacPackage) =>
  record?.acquisitionCost && record.pricingUnit
    ? '$' + record.acquisitionCost.toFixed(5) + ' per ' + record.pricingUnit : '—';

const rows = (lines: number[]) => lines.slice(0, 12).join(', ') + (lines.length > 12 ? '…' : '');
const example = 'NDA021368/003\nANDA216932/001\nBLA761201/001';

function OtherPackages({ row }: { row: ReviewRow }) {
  const previous = row.previous?.otherPackages;
  const current = row.current?.otherPackages ?? [];
  const changed = row.changed.includes('otherPackages');
  if (!changed && !current.length) return null;
  const list = (label: string, quotes: NadacPackage[]) => quotes.length
    ? quotes.map(q => <Typography variant="body2" key={q.ndc}>
        {label} · NDC {q.ndc} · {amount(q)} · effective {q.effectiveDate}
      </Typography>)
    : <Typography variant="body2">{label} · No additional packages</Typography>;
  return (
    <Box component="details" open={changed} sx={{ mt: 1, fontSize: '0.875rem', '& summary': { cursor: 'pointer' } }}>
      <summary>{changed ? 'Other packages changed' : 'Other packages (' + current.length + ')'}</summary>
      {changed && previous && <Box>{list('Previous', previous)}</Box>}
      <Box>{list('Current', current)}</Box>
    </Box>
  );
}

export const BatchReview = ({ orange, purple }: Props) => {
  const snapshot = orange.meta.snapshot;
  const index = useMemo(() => products(orange.groups, purple.families), [orange, purple]);
  const [text, setText] = useState('');
  const [prior, setPrior] = useState<Previous>();
  const [result, setResult] = useState<ReturnType<typeof review>>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  if (!snapshot || snapshot !== purple.meta.snapshot) {
    return <Alert severity="warning">Both FDA indexes must have the same snapshot. Refresh the page.</Alert>;
  }

  const update = (value: string, previous?: Previous) => {
    setMessage('');
    setResult(undefined);
    setPrior(previous);
    setText(value);
  };
  const load = async (file: File) => {
    setBusy(true);
    update('');
    try {
      if (file.size > MAX_BYTES) throw new Error('Select a file of 1 MB or less.');
      const value = await file.text();
      if (/\.json$/i.test(file.name)) {
        const previous = readPrevious(value);
        update([...previous.products.keys()].join('\n'), previous);
      } else if (/\.(csv|txt)$/i.test(file.name)) update(value);
      else throw new Error('Select a CSV, TXT or previous review JSON file.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Unable to read the file.');
    } finally {
      setBusy(false);
    }
  };
  const run = () => {
    setResult(undefined);
    try {
      const parsed = parseList(text);
      const { ids, invalid, duplicates } = parsed;
      const warnings = [];
      if (!ids.length) warnings.push('Enter at least one valid FDA product ID.');
      if (invalid.length) warnings.push('Invalid rows skipped — ' + rows(invalid));
      if (duplicates.length) warnings.push('Duplicate rows skipped — ' + rows(duplicates));
      setMessage(warnings.join('. '));
      if (ids.length) setResult(review(ids, index, snapshot, prior, parsed));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Check the list and try again.');
    }
  };
  const save = () => {
    const sources = { ...orange.meta.sources, ...purple.meta.sources };
    downloadFile(JSON.stringify({ ...result, generated: orange.meta.generated, sources }), 'review-' + snapshot + '.json', 'application/json');
  };

  return (
    <Stack spacing={2} sx={{ overflowWrap: 'anywhere' }}>
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack spacing={2}>
          <Typography variant="body2">
            Paste up to 200 public IDs, one per line, or load a one-column CSV or TXT file.
            Use a previous review JSON to see changes. Files stay in this tab. Omit all patient information.
          </Typography>
          <TextField multiline minRows={3} maxRows={8} label="FDA product IDs" placeholder={example}
            slotProps={{ htmlInput: { spellCheck: false, maxLength: MAX_BYTES } }} disabled={busy}
            value={text} onChange={event => update(event.target.value, prior)} />
          <Stack direction="row" flexWrap="wrap" gap={1}>
            <Button variant="contained" disabled={busy} onClick={run}>Review IDs</Button>
            <Button variant="outlined" disabled={busy} onClick={() => input.current?.click()}>Load file</Button>
            <input ref={input} hidden type="file" accept=".txt,.csv,.json" onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void load(file);
            }} />
            <Button disabled={busy} onClick={() => update(example)}>Try example</Button>
            <Button disabled={busy} onClick={() => update('')}>Clear</Button>
          </Stack>
          {prior && <Typography variant="body2">
            Comparing with {prior.snapshot}. Previous values come from your file and have not been independently verified.
            {prior.legacy && ' This older file covers the default package only. Other packages cannot be compared.'}
          </Typography>}
          {message && <Alert severity="warning">{message}</Alert>}
        </Stack>
      </Paper>
      {result && <>
        <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} flexWrap="wrap">
          <Typography component="h2" variant="h6" role="status">
            {result.records.filter(r => r.current).length} of {result.records.length} IDs in this snapshot
          </Typography>
          <Button variant="outlined" onClick={save}>Download review</Button>
        </Stack>
        {result.excludedCount > 0 && <Typography variant="body2">
          Excluded {result.excludedCount} rows. The download lists the first {result.excludedRows.length} by line
          number and reason only.
        </Typography>}
        <Typography variant="body2">
          An absent ID may be outside this index. Absence does not establish withdrawal.
          Opening a record adds its public ID to the new tab’s URL. Your list stays here.
        </Typography>
        <NadacDisclaimer meta={orange.meta} />
        {result.records.map(row => (
          <Paper key={row.id} variant="outlined" sx={{ p: 2 }}>
            <Stack direction="row" gap={1} flexWrap="wrap" justifyContent="space-between">
              <Typography fontWeight={600}>{row.id} · {row.current?.tradeName ?? row.previous?.tradeName ?? '—'}</Typography>
              <Typography variant="body2">{row.status}</Typography>
            </Stack>
            {row.current && <Typography variant="body2" color="text.secondary">
              {[row.current.strength, row.current.dosageForm, row.current.route, row.current.device,
                row.current.teCode, row.current.licenseType, row.current.rule && ('License ' + row.current.rule),
                row.current.referenceProduct].filter(Boolean).join(' · ')}
            </Typography>}
            {row.current && <Box sx={{ mt: 1 }}>
              <Typography variant="body2" fontWeight={600}>{labels.acquisitionCost} · default package</Typography>
              {row.previous && row.changed.some(key => ['acquisitionCost', 'ndc', 'pricingUnit', 'effectiveDate'].includes(key))
                && <Typography variant="body2">Previous · {amount(row.previous)}</Typography>}
              <Typography variant="body2">Current · {amount(row.current)}</Typography>
              {row.current.ndc && <Typography variant="body2" color="text.secondary">
                NDC {row.current.ndc} · effective {row.current.effectiveDate}
              </Typography>}
              {row.previous?.pricingUnit && row.current.pricingUnit && row.changed.includes('pricingUnit')
                && <Typography variant="body2" color="text.secondary">
                  Different pricing units. These amounts cannot be compared.
                </Typography>}
              {row.previous?.ndc && row.current.ndc && row.changed.includes('ndc')
                && <Typography variant="body2" color="text.secondary">
                  Different default packages. The amounts describe different NDCs.
                </Typography>}
              <OtherPackages row={row} />
            </Box>}
            {row.changed.filter(key => key !== 'acquisitionCost' && key !== 'otherPackages').map(key => (
              <Box key={key} sx={{ mt: 1 }}>
                <Typography variant="body2" fontWeight={600}>{labels[key]}</Typography>
                <Typography variant="body2">{row.previous?.[key] ?? '—'} → {row.current?.[key] ?? '—'}</Typography>
              </Box>
            ))}
            {row.current && <Button component={Link} size="small" target="_blank" rel="noopener noreferrer"
              to={{ pathname: '/alternatives', search: new URLSearchParams({ drug: row.id, snapshot }).toString() }}
              aria-label={'Open ' + row.id + ' in a new tab'} sx={{ mt: 1 }}>
              Open record in a new tab ↗
            </Button>}
          </Paper>
        ))}
      </>}
    </Stack>
  );
};
