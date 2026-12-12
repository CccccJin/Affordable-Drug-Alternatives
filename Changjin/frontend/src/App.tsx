import { Suspense, lazy } from 'react';
import { Provider } from 'react-redux';
import { HashRouter as Router, Routes, Route } from 'react-router-dom';
import { Box, CircularProgress } from '@mui/material';
import { store } from './store/store';
import { QueryProvider } from './services/api/queryClient';
import { MainLayout } from './components/layout/MainLayout';
import { ScrollNarrative } from './components/landing/ScrollNarrative';
import { WhenVisible } from './components/common/WhenVisible';
import { LoadBoundary, SectionUnavailable } from './components/common/LoadBoundary';

const SearchForm = lazy(() =>
  import('./components/search/SearchForm').then(m => ({ default: m.SearchForm })));
const SearchResults = lazy(() =>
  import('./components/results/SearchResults').then(m => ({ default: m.SearchResults })));
const CheaperAlternatives = lazy(() =>
  import('./components/alternatives/CheaperAlternatives').then(m => ({ default: m.CheaperAlternatives })));
const History = lazy(() =>
  import('./components/history/History').then(m => ({ default: m.History })));
const NotFound = lazy(() =>
  import('./components/layout/NotFound').then(m => ({ default: m.NotFound })));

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
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                <Route path="/" element={<>
                  <ScrollNarrative />
                  <WhenVisible minHeight={640} rootMargin="800px">
                    <LoadBoundary fallback={
                      <SectionUnavailable>Structure search could not load. FDA lookup is still available.</SectionUnavailable>
                    }>
                      <Suspense fallback={<RouteFallback />}>
                        <SearchForm embedded />
                      </Suspense>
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
            </Suspense>
          </MainLayout>
        </Router>
      </QueryProvider>
    </Provider>
  );
}

export default App;
