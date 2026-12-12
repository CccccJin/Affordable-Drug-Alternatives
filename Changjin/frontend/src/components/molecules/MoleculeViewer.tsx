import React, { useEffect, useState } from 'react';
import { Box, Button, Typography, CircularProgress } from '@mui/material';
import { darken, getContrastRatio, lighten, useTheme } from '@mui/material/styles';
import { useRDKit } from '../../hooks/useRDKit';

export interface MoleculeViewerProps {
  smiles: string;
  width?: number;
  height?: number;
  showProperties?: boolean;
  className?: string;
  /** Compound name, so the drawing can be announced as something. */
  label?: string;
}

import type { MoleculeProperties } from '../../services/rdkit/rdkitService';

// RDKit uses black bonds and fixed atom colors. Preserve its geometry and hue,
// adjusting lightness when the same ink would disappear against this surface.
function readableDrawing(svg: string, background: string, dark: boolean): string {
  const colors = new Map<string, string>();
  // The surrounding role="img" already names the entire drawing.
  return svg
    .replace('<svg', '<svg aria-hidden="true" focusable="false"')
    .replace(/((?:stroke|fill)[:=]['"]?)(#[a-f\d]{6})/gi, (_, prefix, ink) => {
      if (!colors.has(ink)) {
        const tint = dark ? lighten : darken;
        let color = ink;
        for (let step = 1; step <= 10 && getContrastRatio(color, background) < 4.5; step++) {
          color = tint(ink, step / 10);
        }
        colors.set(ink, color);
      }
      return prefix + colors.get(ink);
    });
}

export const MoleculeViewer: React.FC<MoleculeViewerProps> = ({
  smiles,
  width = 250,
  height = 200,
  showProperties = false,
  className,
  label,
}) => {
  /* The drawing is the main content of a result card and, until this, carried
     no accessible name: RDKit emits a tree of unlabelled <path> elements, so a
     screen reader announced nothing at all for it. Naming the wrapper and
     letting the paths inherit presentation is the right shape — the individual
     bonds are not separately meaningful, the molecule is. */
  const structureLabel = label ? `Chemical structure of ${label}` : 'Chemical structure';
  const { isLoading, isLoaded, error, loadRDKit, getMoleculeSVG, getMoleculeProperties } =
    useRDKit();
  const dark = useTheme().palette.mode === 'dark';
  const background = dark ? '#1E2427' : '#FBFBFA';
  const [failed, setFailed] = useState(false);
  const [svgContent, setSvgContent] = useState<string>('');
  const [properties, setProperties] = useState<MoleculeProperties | null>(null);
  const [rendering, setRendering] = useState(false);
  const drawing = React.useMemo(
    () => readableDrawing(svgContent, background, dark),
    [svgContent, background, dark]
  );

  useEffect(() => {
    // Nothing to draw yet: don't leave a spinner hanging on an empty SMILES.
    if (!smiles) {
      setSvgContent('');
      setProperties(null);
      setRendering(false);
      return;
    }
    // Wait until the module is ready; this effect re-runs when isLoaded flips.
    if (!isLoaded) return;

    let cancelled = false;
    setRendering(true);
    setFailed(false);

    const loadMolecule = async () => {
      try {
        const svg = await getMoleculeSVG(smiles, {
          width,
          height,
          bondLength: Math.min(width, height) / 8,
        });
        if (!cancelled) setSvgContent(svg);

        if (showProperties) {
          const moleculeProps = await getMoleculeProperties(smiles);
          if (!cancelled) setProperties(moleculeProps);
        }
      } catch (err) {
        console.error('Error rendering molecule:', err);
        if (!cancelled) {
          setFailed(true);
          setSvgContent('');
          setProperties(null);
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    };

    loadMolecule();

    return () => {
      cancelled = true;
    };
  }, [smiles, isLoaded, width, height, showProperties, getMoleculeSVG, getMoleculeProperties]);

  const frameSx = {
    width,
    maxWidth: '100%',
    height,
    backgroundColor: background,
    // Update the canvas and its SVG inks in the same paint when switching themes.
    transition: 'none',
    display: 'flex',
    flexDirection: 'column' as const,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 2,
  };

  if (error && !isLoaded) {
    return (
      <Box className={className} sx={{ ...frameSx, textAlign: 'center' }}>
        <Typography variant="body2" color="text.primary">
          Structure renderer unavailable
        </Typography>
        <Button size="small" variant="outlined" sx={{ mt: 1 }} onClick={() => void loadRDKit()}>
          Retry drawings
        </Button>
      </Box>
    );
  }

  if (!smiles || failed) {
    return (
      <Box
        className={className}
        sx={frameSx}
        role="img"
        aria-label={label ? 'No structure available for ' + label : 'No structure available'}
      >
        <Typography variant="body2" color="text.secondary">
          Structure unavailable
        </Typography>
      </Box>
    );
  }

  if (isLoading || rendering || !svgContent) {
    return (
      <Box className={className} sx={frameSx}>
        <CircularProgress
          size={28}
          sx={{ mb: 1.5 }}
          aria-label={label ? 'Loading structure of ' + label : 'Loading structure'}
        />
        <Typography variant="caption" color="text.secondary">
          Loading structure…
        </Typography>
      </Box>
    );
  }

  return (
    <Box className={className} sx={{ minWidth: 0, maxWidth: '100%' }}>
      <Box
        sx={{
          ...frameSx,
          mx: 'auto',
          overflow: 'hidden',
          '& svg': {
            maxWidth: '100%',
            maxHeight: '100%',
            width: '100%',
            height: '100%',
          },
        }}
        role="img"
        aria-label={structureLabel}
        dangerouslySetInnerHTML={{ __html: drawing }}
      />

      {showProperties && properties && (
        <Box sx={{ mt: 2 }}>
          <Typography variant="subtitle2" gutterBottom>
            Calculated Properties:
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
            <Typography variant="body2" color="text.secondary">
              Mol. Weight: {properties.molecularWeight?.toFixed(2) ?? 'N/A'} g/mol
            </Typography>
            <Typography variant="body2" color="text.secondary">
              LogP: {properties.logP?.toFixed(2) ?? 'N/A'}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              HBD: {properties.hBondDonors ?? 'N/A'}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              HBA: {properties.hBondAcceptors ?? 'N/A'}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Rotatable Bonds: {properties.rotatableBonds ?? 'N/A'}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Rings: {properties.ringCount ?? 'N/A'}
            </Typography>
          </Box>
        </Box>
      )}
    </Box>
  );
};
