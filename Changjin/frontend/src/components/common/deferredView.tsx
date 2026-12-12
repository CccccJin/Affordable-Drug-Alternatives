import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { Box, CircularProgress } from '@mui/material';

/** Shown while a route chunk arrives. Sized to hold the fold steady. */
const routeFallback = (
  <Box
    role="status"
    aria-label="Loading page"
    sx={{ display: 'flex', justifyContent: 'center', minHeight: '90svh', py: 12 }}
  >
    <CircularProgress size={28} aria-label="Loading page" />
  </Box>
);

// Show a route as soon as its module resolves. A delayed Suspense reveal
// otherwise postpones the page's first data request, even with a warm cache.
export function deferredView<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
  reload: () => Promise<ComponentType<Props>>,
  fallback: ReactNode = routeFallback
) {
  let ready: ComponentType<Props> | undefined;
  let failed = false;
  return function Page(props: Props) {
    const [View, setView] = useState(() => ready);
    const [failure, setFailure] = useState<unknown>();
    useEffect(() => {
      if (View) return;
      let current = true;
      // WebKit and Firefox can remember rejected imports, even after Back.
      // Retry only on a new visit or an explicit document reload.
      const request = failed
        ? reload()
        : load().catch(error => {
            const [navigation] = performance.getEntriesByType(
              'navigation'
            ) as PerformanceNavigationTiming[];
            if (navigation?.type === 'reload') return reload();
            throw error;
          });
      request.then(
        component => {
          ready = component;
          if (current) setView(() => component);
        },
        error => {
          failed = true;
          if (current) setFailure(error);
        }
      );
      return () => {
        current = false;
      };
    }, [View]);
    if (failure) throw failure;
    return View ? <View {...props} /> : fallback;
  };
}
