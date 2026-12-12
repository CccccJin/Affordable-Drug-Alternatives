import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  rdkitService,
  type MoleculeProperties,
  type RDKitSVGOptions,
} from '../services/rdkit/rdkitService';

export type { RDKitSVGOptions };

export interface UseRDKitReturn {
  isLoading: boolean;
  isLoaded: boolean;
  error: string | null;
  loadRDKit: () => Promise<void>;
  getMoleculeSVG: (smiles: string, options?: RDKitSVGOptions) => Promise<string>;
  getMoleculeProperties: (smiles: string) => Promise<MoleculeProperties>;
}

export const useRDKit = (): UseRDKitReturn => {
  // All cards and the detail dialog observe a single request. Retrying one
  // failed drawing wakes every mounted viewer without another corpus scan.
  const request = useQuery({
    queryKey: ['rdkit'],
    queryFn: async () => {
      await rdkitService.loadRDKit();
      return true;
    },
    staleTime: Infinity,
    retry: false,
    retryOnMount: false,
    refetchOnWindowFocus: false,
  });

  const getMoleculeSVG = useCallback(
    async (smiles: string, options?: RDKitSVGOptions): Promise<string> => {
      const molecule = await rdkitService.getMolecule(smiles);
      try {
        return rdkitService.getSVG(molecule, options);
      } finally {
        molecule.delete();
      }
    },
    []
  );

  const getMoleculeProperties = useCallback(async (smiles: string): Promise<MoleculeProperties> => {
    const molecule = await rdkitService.getMolecule(smiles);
    try {
      return rdkitService.getProperties(molecule);
    } finally {
      molecule.delete();
    }
  }, []);

  return {
    isLoading: request.isFetching,
    isLoaded: rdkitService.isLoaded() || request.isSuccess,
    error: request.error?.message ?? null,
    loadRDKit: async () => {
      await request.refetch();
    },
    getMoleculeSVG,
    getMoleculeProperties,
  };
};
