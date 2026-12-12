/**
 * The summary row, and the class of bug that made half of it invisible.
 *
 * Two defects lived here. Four cards asked for `bgcolor: 'primary.50'` and
 * friends, but this theme's semantic palette entries hold only
 * main/light/dark/contrastText — the shade resolved to `undefined`, so the
 * cards rendered with no background at all and nothing errored. And the fourth
 * card, "Structure Types", displayed the size of a set of at most two strings,
 * so it read 1 or 2 regardless of the results.
 */
import { jest } from '@jest/globals';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'fs';
import { join } from 'path';
import { createAppTheme } from '../styles/theme';
import { __resetSubstitutabilityCache } from '../services/api/substitutabilityApi';
import { __resetBiologicsCache } from '../services/api/biologicsApi';
import type { Compound } from '../types/api';

// The charts pull in recharts and RDKit; neither is what this file is about.
// ESM does not hoist `jest.mock`, so the mocks are registered first and the
// component imported afterwards, with top-level await.
jest.unstable_mockModule('../components/charts/PropertyDistributionChart', () => ({
  PropertyDistributionChart: () => null,
}));
jest.unstable_mockModule('../components/charts/ClusteringVisualization', () => ({
  ClusteringVisualization: () => null,
}));

const { AnalyticsDashboard } = await import('../components/charts/AnalyticsDashboard');

describe('every palette shade the charts ask for must exist', () => {
  /**
   * The general form of the bug: MUI resolves an unknown shade to `undefined`
   * and paints nothing, so a typo in a palette path is invisible until someone
   * looks at the page and wonders why it is plain. `grey` is a full colour
   * object and does carry 50; the semantic entries do not.
   */
  // ESM: no __dirname. Jest runs from rootDir, which is `frontend/`.
  const CHART_DIR = join(process.cwd(), 'src', 'components', 'charts');
  const FILES = ['AnalyticsDashboard.tsx', 'ClusteringVisualization.tsx',
                 'PropertyDistributionChart.tsx'];

  it('resolves', () => {
    const theme = createAppTheme('light');
    const palette = theme.palette as unknown as Record<string, Record<string, unknown>>;
    const broken: string[] = [];

    for (const file of FILES) {
      const source = readFileSync(join(CHART_DIR, file), 'utf8');
      for (const match of source.matchAll(/'([a-z]+)\.([A-Za-z0-9]+)'/g)) {
        const [, group, shade] = match;
        if (!(group in palette)) continue;
        if (palette[group][shade] === undefined) {
          broken.push(`${file}: ${group}.${shade}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });

  it('would have caught the shade that was actually broken', () => {
    const palette = createAppTheme('light').palette as unknown as
      Record<string, Record<string, unknown>>;
    expect(palette.primary['50']).toBeUndefined();
    expect(palette.grey['50']).toBeDefined();
  });
});

// --- the cards -------------------------------------------------------------
const substitutabilityWire = {
  meta: {
    orange_book: 'products.txt', nadac_week: '2026-08-26',
    openfda_ndc: '2026-08-28', generated: '2026-08-29',
    cost_disclaimer: 'NADAC is what pharmacies pay to acquire a drug.',
    coverage: { groups: 1, members: 2 },
  },
  groups: [{
    i: 'ATORVASTATIN CALCIUM', df: 'TABLET', r: 'ORAL', s: 'EQ 40MG BASE',
    n: 2, sv: 99.8,
    mem: [
      { a: 'ANDA090548', t: 'ATORVASTATIN CALCIUM', m: 'APOTEX', te: 'AB', b: 0, p: 0.03704, u: 'EA' },
      { a: 'NDA020702', t: 'LIPITOR', m: 'UPJOHN', te: 'AB', b: 1, p: 19.11383, u: 'EA' },
    ],
  }],
  name_index: { ATORVASTATIN: [0], 'ATORVASTATIN CALCIUM': [0] },
};

const biologicsWire = {
  meta: {
    purple_book: 'purplebook.csv', generated: '2026-08-29',
    coverage: { families: 0, members: 0, with_acquisition_cost_saving: 0 },
  },
  groups: [],
  name_index: {},
};

const compound = (id: string, prefName: string | null, similarity: number): Compound => ({
  chembl_id: id, pref_name: prefName, smiles: 'CC(=O)Oc1ccccc1C(=O)O', similarity,
});

const renderDashboard = (compounds: Compound[]) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AnalyticsDashboard compounds={compounds} />
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  __resetSubstitutabilityCache();
  __resetBiologicsCache();
  global.fetch = jest.fn((url: unknown) =>
    Promise.resolve({
      ok: true,
      json: () => Promise.resolve(
        String(url).includes('biologics') ? biologicsWire : substitutabilityWire),
    }),
  ) as unknown as typeof fetch;
});

describe('AnalyticsDashboard summary cards', () => {
  const COMPOUNDS = [
    compound('CHEMBL1487', 'ATORVASTATIN', 1.0),   // in the Orange Book fixture
    compound('CHEMBL25', 'ASPIRIN', 0.92),         // not in it
    compound('CHEMBL999', 'SOMETHING', 0.31),      // not in it, low similarity
  ];

  it('counts every result', async () => {
    renderDashboard(COMPOUNDS);
    expect(await screen.findByText('Total Compounds')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('counts name matches separately without giving a substitution verdict', async () => {
    renderDashboard(COMPOUNDS);
    const orange = screen.getByText('Orange Book name matches');
    const purple = screen.getByText('Purple Book name matches');
    await waitFor(() => expect(orange.parentElement).toHaveTextContent('1'));
    await waitFor(() => expect(purple.parentElement).toHaveTextContent('0'));
    expect(screen.queryByText(/a pharmacist can substitute|largest saving available/i)).toBeNull();
  });

  it('shows the available count when a single source fails', async () => {
    global.fetch = jest.fn(async (url: unknown) => String(url).includes('biologics')
      ? { ok: false, status: 503 }
      : { ok: true, json: async () => substitutabilityWire }
    ) as unknown as typeof fetch;
    renderDashboard(COMPOUNDS);
    const orange = screen.getByText('Orange Book name matches');
    await waitFor(() => expect(orange.parentElement).toHaveTextContent('1'));
    expect(screen.getByText('Purple Book name matches').parentElement).toHaveTextContent('—');
    expect(await screen.findByRole('button', { name: /retry purple book/i })).toBeInTheDocument();
  });

  it('no longer reports the fabricated "Structure Types" metric', async () => {
    renderDashboard(COMPOUNDS);
    await screen.findByText('Total Compounds');
    expect(screen.queryByText('Structure Types')).not.toBeInTheDocument();
  });

  it('puts source coverage above the structural charts', async () => {
    renderDashboard(COMPOUNDS);
    const cards = await screen.findByText('Total Compounds');
    const structural = await screen.findByText('Structural analysis');
    expect(cards.compareDocumentPosition(structural))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('says the similarity figure is the one not tied to an FDA rating', async () => {
    renderDashboard(COMPOUNDS);
    expect(await screen.findByText(/High Structural Similarity/)).toBeInTheDocument();
    expect(screen.getByText(/Structural similarity is not substitutability/))
      .toBeInTheDocument();
  });
});

it('does not present missing evidence as zero while the FDA request is pending', () => {
  global.fetch = jest.fn(() => new Promise(() => {})) as unknown as typeof fetch;
  renderDashboard([compound('CHEMBL1487', 'ATORVASTATIN', 1)]);
  expect(screen.getByText('Orange Book name matches').parentElement).toHaveTextContent('—');
  expect(screen.getByRole('status', { name: 'FDA and CMS evidence' })).toHaveTextContent('Loading FDA/CMS evidence');
  expect(screen.getByRole('status', { name: 'Molecular properties' })).toHaveTextContent('Loading molecular properties');
});
