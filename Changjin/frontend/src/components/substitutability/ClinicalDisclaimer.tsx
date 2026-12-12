import { Box, Typography } from '@mui/material';
import nadac from '../../data/nadac.json' with { type: 'json' };
import { dataAge, stalenessWarning } from '../../services/api/dataAge';

import type { ReleaseInfo } from '../../types/api';

type SourceMeta = ReleaseInfo & { generated: string };
const sourceNames: Record<string, string> = {
  orange_book: 'Orange Book',
  purple_book: 'Purple Book',
  nadac: 'CMS NADAC',
  openfda_ndc: 'openFDA NDC',
  rxnav: 'RxNav',
};

function sourceWarning(records: (SourceMeta | undefined)[]) {
  const dates = new Map<string, string>();
  for (const record of records) {
    if (!record) continue;
    if (!record.sources) dates.set('Extract', record.generated);
    for (const [name, source] of Object.entries(record.sources ?? {})) {
      dates.set(name, source.date);
    }
  }
  const flagged = Array.from(dates, ([name, date]) => ({
    label: (sourceNames[name] ?? name) + ' ' + (name === 'purple_book' ? date.slice(0, 7) : date),
    age: dataAge(date),
  }))
    .filter(({ age }) => stalenessWarning(age))
    .sort(
      (a, b) =>
        Number(b.age.freshness === 'very-stale') - Number(a.age.freshness === 'very-stale') ||
        b.age.days - a.age.days
    );
  if (!flagged.length) return null;
  return stalenessWarning(
    flagged[0].age,
    flagged.map(source => source.label)
  );
}

/** Keep the safety message and any source warning before the first amount. */
export function ClinicalDisclaimer({ records }: { records: (SourceMeta | undefined)[] }) {
  const warning = sourceWarning(records);
  return (
    <Box
      component="aside"
      aria-label="Clinical limitations"
      sx={{ mb: 2, borderLeft: '3px solid', borderColor: 'primary.main', px: 1.5 }}
    >
      <Typography component="p" variant="body2" fontWeight={700}>
        Reference information — not medical advice
      </Typography>
      <Typography variant="body2" sx={{ lineHeight: 1.4 }}>
        Do not start, stop, or change a medication based on this page. Ask a licensed pharmacist or
        prescriber.
      </Typography>
      <Typography variant="body2" sx={{ lineHeight: 1.4 }}>
        {nadac.summary}
      </Typography>
      {warning && (
        <Typography
          component="p"
          variant="caption"
          sx={{ mt: 0.5, fontWeight: 700, color: 'warning.dark' }}
        >
          {warning}
        </Typography>
      )}
      <Box component="details">
        <Box
          component="summary"
          sx={{
            py: 0.5,
            width: 'fit-content',
            cursor: 'pointer',
            fontSize: '0.8125rem',
            fontWeight: 600,
          }}
        >
          About these records
        </Box>
        <Typography variant="body2" sx={{ my: 0.5 }}>
          FDA ratings describe products. They cannot account for your diagnosis, other medications,
          allergies or sensitivity to inactive ingredients. Ask a pharmacist or prescriber about
          suitability and local rules.
        </Typography>
        <Typography variant="body2">
          Check the application and product numbers in the FDA Orange Book or Purple Book.
        </Typography>
      </Box>
    </Box>
  );
}
