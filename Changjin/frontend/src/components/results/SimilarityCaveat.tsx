import React from 'react';
import { Link, Typography, Box } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';

/**
 * Structural similarity is not substitutability, and this page is where that
 * gets confused.
 *
 * A result list reading "ASPIRIN 100% · PHENYLASPIRINATE 68% · SALSALATE 61%"
 * invites exactly one reading from a non-specialist: that these are aspirin's
 * alternatives. They are not. The two halves of this project measure different
 * things, and the project's own evaluation set is built on the gap between
 * them — its hardest negatives are pairs at Tanimoto 1.000 that FDA does *not*
 * rate equivalent, because a fingerprint cannot see a salt, a strength or a
 * dosage form:
 *
 *     1.000  HALOPERIDOL          vs  HALOPERIDOL LACTATE
 *     1.000  PROCHLORPERAZINE     vs  PROCHLORPERAZINE MALEATE
 *
 * The substitutability disclaimer lives on /alternatives and inside the
 * compound dialog. Neither is on the path a user takes to reach this list,
 * which is the default landing page for every search.
 */
export const SimilarityCaveat: React.FC = () => (
  <Box role="note" sx={{ borderLeft: 3, borderColor: 'primary.main', pl: 1.5, mb: { xs: 1, sm: 2 } }}>
    <Typography variant="body2"><strong>Structural similarity does not establish substitutability.</strong></Typography>
    <Typography variant="caption" color="text.secondary" display="block">
      Nothing on this page is medical advice.
    </Typography>
    <Box sx={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 1.5 }}>
      <Box component="details">
        <Box component="summary" sx={{ cursor: 'pointer', fontSize: '0.8rem', lineHeight: '26px' }}>Why?</Box>
        <Typography variant="body2">These scores say nothing about whether one drug can be used in place of another. For example, the same active ingredient can be sold in both immediate-release and delayed-release tablets.</Typography>
      </Box>
      <Link component={RouterLink} to="/alternatives" variant="caption" sx={{ lineHeight: '26px' }}>
        Therapeutic equivalence lookup
      </Link>
    </Box>
  </Box>
);
