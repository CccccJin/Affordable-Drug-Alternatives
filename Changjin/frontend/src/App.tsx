import { useEffect, useState, type ComponentType } from 'react';
import { Provider } from 'react-redux';
import { HashRouter as Router, Routes, Route } from 'react-router-dom';
import { Box, CircularProgress } from '@mui/material';
import { store } from './store/store';
import { QueryProvider } from './services/api/queryClient';
import { MainLayout } from './components/layout/MainLayout';
import { ScrollNarrative } from './components/landing/ScrollNarrative';
import { WhenVisible } from './components/common/WhenVisible';
import { LoadBoundary, SectionUnavailable } from './components/common/LoadBoundary';

// Show a route as soon as its module resolves. A delayed Suspense reveal
// otherwise postpones the page's first data request, even with a warm cache.
function routePage<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let ready: ComponentType<Props> | undefined;
  return function Page(props: Props) {
    const [View, setView] = useState(() => ready);
    const [failure, setFailure] = useState<unknown>();
    useEffect(() => {
      if (View) return;
      let current = true;
      load().then(component => {
        ready = component;
        if (current) setView(() => component);
      }, error => {
        if (current) setFailure(error);
      });
      return () => { current = false; };
    }, [View]);
    if (failure) throw failure;
    return View ? <View {...props} /> : <RouteFallback />;
  };
}

const SearchForm = routePage(() => import('./components/search/SearchForm').then(m => m.SearchForm));
const SearchResults = routePage(() => import('./components/results/SearchResults').then(m => m.SearchResults));
const CheaperAlternatives = routePage(() =>
  import('./components/alternatives/CheaperAlternatives').then(m => m.CheaperAlternatives));
const History = routePage(() => import('./components/history/History').then(m => m.History));
const NotFound = routePage(() => import('./components/layout/NotFound').then(m => m.NotFound));

/** Shown while a route chunk arrives. Sized to hold the fold steady. */
const RouteFallback = () => (
  <Box role="status" aria-label="Loading page" sx={{ display: 'flex', justifyContent: 'center', minHeight: '90svh', py: 12 }}>
    <CircularProgress size={28} aria-label="Loading page" />
  </Box>
);

function App() {
  return (
    <Provider store={store}>
      <QueryProvider>
        <Router>
          <MainLayout>
            <Routes>
              <Route path="/" element={<>
                <ScrollNarrative />
                <WhenVisible minHeight={640} rootMargin="800px">
                  <LoadBoundary fallback={
                    <SectionUnavailable>Structure search could not load. FDA lookup is still available.</SectionUnavailable>
                  }>
                    <SearchForm embedded />
                  </LoadBoundary>
                </WhenVisible>
              </>} />
              <Route path="/search" element={<SearchForm />} />
              <Route path="/results" element={<SearchResults />} />
              <Route path="/alternatives" element={<CheaperAlternatives />} />
              <Route path="/history" element={<History />} />
              {/* /analysis, /settings and /help used to render a "coming
                  soon" placeholder. Nothing linked to them — the only links
                  lived in a Sidebar that was never mounted — so they were
                  three promises the app made to nobody. Removed along with
                  the sidebar; anything still pointing at them now lands here
                  and is told so. */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </MainLayout>
        </Router>
      </QueryProvider>
    </Provider>
  );
}

export default App;
