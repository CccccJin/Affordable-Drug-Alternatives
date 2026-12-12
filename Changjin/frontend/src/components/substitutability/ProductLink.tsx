import { Link } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { isProductId } from './groups';

export interface Lookup {
  snapshot?: string;
  drug: string;
}

/** A row always opens as the first product. Its query and release stay in the link. */
export function ProductLink({ id, lookup }: { id: string; lookup?: Lookup }) {
  if (!lookup?.snapshot || !isProductId(id)) return <>{id}</>;
  const search = new URLSearchParams({ drug: lookup.drug, first: id, snapshot: lookup.snapshot });
  return (
    <Link
      component={RouterLink}
      to={{ pathname: '/alternatives', search: search.toString() }}
      aria-label={'Compare ' + id}
      sx={{ display: 'inline-flex', alignItems: 'center', minHeight: 26, fontWeight: 600 }}
    >
      {id}
    </Link>
  );
}
