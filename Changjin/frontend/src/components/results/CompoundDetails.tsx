import { useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Table,
  TableBody,
  TableCell,
  TableRow,
  Typography,
} from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import type { Compound } from '../../types/api';
import { DescriptorStatus } from '../common/DescriptorStatus';
import { useDescriptors } from '../../hooks/useDescriptors';
import { toggleFavorite, useFavorites } from '../../hooks/useFavorites';
import { withLoadedDescriptors } from '../../services/api/staticSearchApi';
import { formatSimilarity } from '../../services/utils/formatting';
import { MoleculeViewer } from '../molecules/MoleculeViewer';
import { ExportDialog } from '../export/ExportDialog';

interface CompoundDetailsProps {
  compound: Compound | null;
  open: boolean;
  onClose: () => void;
}

const fixed = (value?: number | null, unit = '') => (value == null ? '—' : value.toFixed(2) + unit);

export const CompoundDetails = ({ compound, open, onClose }: CompoundDetailsProps) => {
  const descriptors = useDescriptors(open);
  const favorites = useFavorites();
  const [exporting, setExporting] = useState(false);
  if (!compound) return null;

  const [record] = descriptors.ready ? withLoadedDescriptors([compound]) : [compound];
  const favorite = favorites.includes(record.chembl_id);
  const properties = [
    ['Molecular weight', fixed(record.molecular_weight, ' g/mol')],
    ['LogP', fixed(record.logp)],
    ['Polar surface area', fixed(record.polar_surface_area, ' Å²')],
    ['Hydrogen bond donors', record.h_bond_donors],
    ['Hydrogen bond acceptors', record.h_bond_acceptors],
    ['Rotatable bonds', record.rotatable_bonds],
    ['Aromatic rings', record.aromatic_rings],
    ['Heavy atoms', record.heavy_atoms],
  ] as const;
  const close = () => {
    setExporting(false);
    onClose();
  };
  return (
    <>
      <Dialog
        open={open}
        onClose={close}
        maxWidth="md"
        fullWidth
        aria-labelledby="compound-title"
        slotProps={{
          paper: {
            sx: {
              m: { xs: 1.5, sm: 4 },
              width: { xs: 'calc(100% - 24px)', sm: 'calc(100% - 64px)' },
              maxHeight: { xs: 'calc(100dvh - 24px)', sm: 'calc(100dvh - 64px)' },
            },
          },
        }}
      >
        <DialogTitle
          id="compound-title"
          component="div"
          sx={{ p: { xs: 2, sm: 3 }, overflowWrap: 'anywhere' }}
        >
          <Typography variant="h4" component="h2">
            {record.pref_name ?? record.chembl_id}
          </Typography>
          <Typography variant="caption" sx={{ mr: 2 }}>
            {record.chembl_id}
          </Typography>
          <Chip
            size="small"
            label={'Structural similarity ' + formatSimilarity(record.similarity)}
          />
        </DialogTitle>
        <DialogContent
          dividers
          sx={{ p: { xs: 2, sm: 3 }, '& .MuiTableCell-root': { px: 0.75, py: 0.85 } }}
        >
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' },
              gap: 3,
            }}
          >
            <Box sx={{ minWidth: 0 }}>
              <MoleculeViewer
                smiles={record.smiles}
                width={300}
                height={250}
                label={record.pref_name || record.chembl_id}
                showProperties={false}
              />
              <Typography
                variant="body2"
                component="code"
                sx={{ display: 'block', overflowWrap: 'anywhere', mt: 1, fontFamily: 'monospace' }}
              >
                {record.smiles}
              </Typography>
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="h6" component="h3">
                Molecular properties
              </Typography>
              {!descriptors.ready ? (
                <DescriptorStatus request={descriptors} />
              ) : (
                <Table size="small" aria-label="Molecular properties">
                  <TableBody>
                    {properties.map(([name, value]) => (
                      <TableRow key={name}>
                        <TableCell component="th" scope="row">
                          {name}
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          {value ?? '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Box>
          </Box>
          <Typography variant="body2" sx={{ mt: 2 }}>
            These descriptors and the similarity score describe molecular structure. Check
            individual product records separately.
          </Typography>
          {record.pref_name && (
            <Button
              component={RouterLink}
              onClick={close}
              to={'/alternatives?drug=' + encodeURIComponent(record.pref_name)}
            >
              Look up FDA products for {record.pref_name}
            </Button>
          )}
        </DialogContent>
        <DialogActions sx={{ flexWrap: 'wrap', p: 2, gap: 1 }}>
          <Button onClick={close} sx={{ mr: 'auto' }}>
            Close
          </Button>
          <Button
            variant="outlined"
            onClick={() => toggleFavorite(record.chembl_id)}
            aria-pressed={favorite}
          >
            {favorite ? 'Remove from favorites' : 'Add to favorites'}
          </Button>
          <Button variant="contained" onClick={() => setExporting(true)}>
            Export data
          </Button>
        </DialogActions>
      </Dialog>
      {exporting && open && (
        <ExportDialog compounds={[record]} open onClose={() => setExporting(false)} />
      )}
    </>
  );
};
