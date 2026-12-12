import { Link } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { isProductId } from './groups';

export interface Lookup {
  snapshot?: string;
  drug: string;
}

/** A row always opens as the first product. Its query and release stay in the link. */
export function ProductLink({ id, lookup, ndc }: { id: string; lookup?: Lookup; ndc?: string }) {
  const label = ndc ? 'NDC ' + ndc : id;
  if (!lookup?.snapshot || !isProductId(id)) return <>{label}</>;
  const search = new URLSearchParams({ drug: lookup.drug, first: id, snapshot: lookup.snapshot });
  if (ndc) search.set('firstNdc', ndc);
  return (
    <Link
      component={RouterLink}
      to={{ pathname: '/alternatives', search: search.toString() }}
      aria-label={ndc ? 'Compare ' + id + ', ' + label : 'Compare ' + id}
      sx={{ display: 'inline-flex', alignItems: 'center', minHeight: 26, fontWeight: 600 }}
    >
      {label}
    </Link>
  );
}
