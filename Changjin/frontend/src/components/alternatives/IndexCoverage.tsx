import { Stack, Typography } from '@mui/material';
import type { AtcData, BiologicsMeta, SubstitutabilityMeta } from '../../types/api';

interface Props {
  orange?: SubstitutabilityMeta;
  purple?: BiologicsMeta;
  atc?: AtcData['meta'];
}

/** Source dates and the day the three files were exported answer different questions. */
export function IndexCoverage({ orange: ob, purple: pb, atc }: Props) {
  const release = ob ?? pb ?? atc;
  if (!release) return null;
  const sources = release.sources;
  return (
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
          {ob.sources?.orange_book && ' · FDA file ' + ob.sources.orange_book.date}
        </Typography>
      )}
      {pb && (
        <Typography variant="body2">
          {pb.coverage.families ?? '—'} biologic families ·{' '}
          {pb.coverage.withAcquisitionCostSaving ?? '—'} with comparable NADAC
          {pb.coverage.packages != null &&
            ' · ' + pb.coverage.packages.toLocaleString() + ' surveyed packages'}
          {pb.sources?.purple_book && ' · Purple Book ' + pb.sources.purple_book.date.slice(0, 7)}
        </Typography>
      )}
      {atc && (
        <Typography variant="body2">
          {atc.coverage.classes} ATC classes · {atc.coverage.withAcquisitionCost ?? '—'}{' '}
          with NADAC records
          {atc.sources?.rxnav && ' · RxNav ' + atc.sources.rxnav.date}
        </Typography>
      )}
      <Typography variant="caption">
        {[
          sources?.nadac && 'CMS NADAC ' + sources.nadac.date,
          sources?.openfda_ndc && 'openFDA NDC ' + sources.openfda_ndc.date,
          'Extract generated ' + release.generated,
          release.snapshot && 'snapshot ' + release.snapshot,
        ].filter(Boolean).join(' · ')}
      </Typography>
      {ob && pb && (
        <Typography variant="caption">
          Groups, families and ATC classes count different memberships and cannot be added together.
        </Typography>
      )}
    </Stack>
  );
}
