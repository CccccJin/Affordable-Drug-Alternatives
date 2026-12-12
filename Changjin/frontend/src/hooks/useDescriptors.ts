import { useQuery } from '@tanstack/react-query';
import { hasDescriptors, loadDescriptors } from '../services/api/staticSearchApi';

/**
 * Fetch the separate descriptor file on first use. A closed dialog or collapsed
 * result card must not put this file on the critical path of a name search.
 * All consumers share the same retry, including a weight sort and open cards.
 */
export function useDescriptors(enabled = true) {
  const request = useQuery({
    queryKey: ['descriptors'],
    enabled: enabled && !hasDescriptors(),
    queryFn: async () => {
      await loadDescriptors();
      return true;
    },
    staleTime: Infinity,
    retry: false,
  });
  return {
    ready: hasDescriptors() || request.isSuccess,
    error: request.error?.message,
    retry: () => void request.refetch(),
  };
}
