// Vite also builds these same imports with a fresh URL for deliberate retries.
export const pages = {
  search: () => import('./components/search/SearchForm').then(m => m.SearchForm),
  analytics: () => import('./components/charts/AnalyticsDashboard').then(m => m.AnalyticsDashboard),
  results: () => import('./components/results/SearchResults').then(m => m.SearchResults),
  alternatives: () =>
    import('./components/alternatives/CheaperAlternatives').then(m => m.CheaperAlternatives),
  history: () => import('./components/history/History').then(m => m.History),
  notFound: () => import('./components/layout/NotFound').then(m => m.NotFound),
};
