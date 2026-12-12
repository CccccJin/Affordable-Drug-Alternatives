import React from 'react';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { productId } from './groups';
import type { EquivalenceGroup } from '../../types/api';

/**
 * The evidence list is the reason these panels exist. Every claim cites the
 * Orange Book record it came from, so a reviewer can open products.txt at that
 * application number and check it by hand. Do not collapse it into a summary.
 */
export const EvidenceList: React.FC<{ group: EquivalenceGroup }> = ({ group }) => (
  <Accordion disableGutters elevation={0} sx={{ bgcolor: 'transparent' }}>
    <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ px: 0 }}>
      <Typography variant="body2" color="text.secondary">
        Evidence — {group.memberCount} Orange Book records
      </Typography>
    </AccordionSummary>
    <AccordionDetails sx={{ px: 0, pt: 0 }}>
      <Box
        component="ul"
        sx={{ m: 0, pl: 2.5, fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12.5 }}
      >
        {group.members.map(member => (
          <Box component="li" key={productId(member)} sx={{ mb: 0.5, overflowWrap: 'anywhere' }}>
            {`products.txt : ${productId(member)} · TE_Code = ${member.teCode}`}
            {member.sourceStrength && ` · Strength = ${member.sourceStrength}`}
            {member.ndc && ` · NDC ${member.ndc} · NADAC effective ${member.effectiveDate}`}
          </Box>
        ))}
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
        <a href="https://www.fda.gov/drugs/drug-approvals-and-databases/orange-book-data-files"
          target="_blank" rel="noreferrer">FDA Orange Book files</a> ·{' '}
        <a href="https://www.medicaid.gov/medicaid/prescription-drugs/retail-price-survey"
          target="_blank" rel="noreferrer">CMS NADAC</a>
      </Typography>
    </AccordionDetails>
  </Accordion>
);
