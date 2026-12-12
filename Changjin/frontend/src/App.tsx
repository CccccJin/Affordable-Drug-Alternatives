import { Provider } from 'react-redux';
import { HashRouter as Router, Routes, Route } from 'react-router-dom';
import { deferredView } from './components/common/deferredView';
import { store } from './store/store';
import { QueryProvider } from './services/api/queryClient';
import { MainLayout } from './components/layout/MainLayout';
import { ScrollNarrative } from './components/landing/ScrollNarrative';
import { WhenVisible } from './components/common/WhenVisible';
import { LoadBoundary } from './components/common/LoadBoundary';
import { pages } from './pageImports';
import { pages as retry } from './pageImports?retry';

const SearchForm = deferredView(pages.search, retry.search);
const SearchResults = deferredView(pages.results, retry.results);
const CheaperAlternatives = deferredView(pages.alternatives, retry.alternatives);
const History = deferredView(pages.history, retry.history);
const NotFound = deferredView(pages.notFound, retry.notFound);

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
                  <LoadBoundary section={{
                    message: 'Structure search could not load. FDA lookup is still available.',
                    retryLabel: 'Retry structure search',
                  }}>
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
