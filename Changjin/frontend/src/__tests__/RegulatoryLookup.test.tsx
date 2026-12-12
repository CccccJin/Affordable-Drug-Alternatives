import { jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { CheaperAlternatives } from '../components/alternatives/CheaperAlternatives';
import { __resetSubstitutabilityCache } from '../services/api/substitutabilityApi';
import { __resetBiologicsCache } from '../services/api/biologicsApi';
import { __resetAtcCache } from '../services/api/atcApi';

const drug = {
  meta: { snapshot: 'fixture123', orange_book: 'products.txt', generated: '2026-12-12',
    rules: { A1: { grade: 'A', meaning: 'Catalogue wording for this release.', action: 'unused' } },
    cost_disclaimer: 'Fixture NADAC disclosure for pharmacy acquisition costs only. Your out-of-pocket cost may differ.',
    nadac_week: '2026-12-09', openfda_ndc: '2026-12-11', cost_basis: 'acquisition_cost',
    coverage: { groups: 1, with_acquisition_cost_saving: 1, members: 2 } },
  groups: [{ i: 'TEST', df: 'TABLET', r: 'ORAL', s: '20MG', n: 2, sv: -22, su: 'EA',
    code: 'AB1', rule: 'A1',
    mem: [
      { a: 'NDA001222', no: '003', t: 'BRAND', m: 'X', te: 'AB1', b: 1, p: 1, u: 'EA',
        ndc: '00001000101', date: '2026-11-22',
        other_packages: [{ ndc: '00001000102', p: 2, u: 'EA', date: '2026-11-20' }] },
      { a: 'ANDA100012', no: '001', t: 'GENERIC', m: 'Y', te: 'AB1', b: 0, p: 1.22, u: 'EA',
        ndc: '00002000101', date: '2026-11-22' },
    ] }],
  name_index: { BRAND: [0], TEST: [0] },
};
const empty = { meta: { generated: '2026-12-12', coverage: { families: 0 } }, groups: [], name_index: {} };

const atcClass = {
  meta: { generated: '2026-12-12', rule: 'C2', coverage: { classes: 1, with_acquisition_cost: 0 } },
  groups: [{ c: 'C10AA', n: 'Example class', np: 0, mem: [{ i: 'TEST' }, { i: 'OTHER' }] }],
  name_index: { TEST: [0] },
};

const show = (path: string, unavailable = '') => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  global.fetch = jest.fn(async (url: unknown) => {
    const href = String(url);
    if (unavailable && href.endsWith(unavailable)) return { ok: false, status: 503 };
    return { ok: true, json: async () => href.endsWith('substitutability.json') ? drug
      : href.endsWith('atc_classes.json') ? atcClass : empty };
  }) as unknown as typeof fetch;
  return render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={[path]}><CheaperAlternatives /></MemoryRouter>
  </QueryClientProvider>);
};

beforeEach(() => {
  __resetSubstitutabilityCache();
  __resetBiologicsCache();
  __resetAtcCache();
});

it('keeps the available source usable when the other source fails', async () => {
  show('/alternatives?drug=brand%2020mg', 'biologics.json');
  expect(await screen.findByText(/1 equivalence group for/i)).toBeInTheDocument();
  const retry = await screen.findByRole('button', { name: /retry purple book/i });
  expect(screen.queryByText(/loading FDA/i)).not.toBeInTheDocument();
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => empty })) as unknown as typeof fetch;
  fireEvent.click(retry);
  expect(await screen.findByText(/0 biologic families/i)).toBeInTheDocument();
});

it('shows the actual direction, full rule, package and source fields', async () => {
  const { container } = show('/alternatives?drug=brand');
  await screen.findByText(/1 equivalence group for/i);
  expect(container.textContent).toMatch(/22\.0%\s*higher/i);
  expect(container.textContent).not.toMatch(/lower published|saves|-22\.0%|Grade A/);
  expect(container.textContent).toContain('A1');
  expect(container.textContent).toContain('NDA001222/003');
  expect(container.textContent).toContain('00001000101');
  expect(container.textContent).toContain('2026-11-22');
});

it('distinguishes a missing index entry from an FDA determination', async () => {
  show('/alternatives?drug=unlisted');
  expect(await screen.findByText(/no match in the loaded/i)).toBeInTheDocument();
  expect(screen.queryByText(/no FDA therapeutic-equivalence group/i)).not.toBeInTheDocument();
});

it('round-trips explicit products, their release and a directional NADAC comparison', async () => {
  show('/alternatives?drug=brand&first=NDA001222%2F003&second=ANDA100012%2F001&snapshot=fixture123');
  expect(await screen.findByRole('table', { name: /selected products/i })).toHaveTextContent('00002000101');
  expect(screen.getByText(/22.0% higher than the first/i)).toBeInTheDocument();
  expect(screen.getByText('Catalogue wording for this release.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /download evidence/i })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('First product'), { target: { value: 'ANDA100012/001' } });
  expect(screen.queryByRole('table', { name: /selected products/i })).toBeNull();
  fireEvent.change(screen.getByLabelText('Second product'), { target: { value: 'NDA001222/003' } });
  expect(await screen.findByText(/18.0% lower than the first/i)).toBeInTheDocument();
});

it('does not silently recalculate an older shared comparison on a new snapshot', async () => {
  show('/alternatives?drug=brand&first=NDA001222%2F003&second=ANDA100012%2F001&snapshot=old');
  expect(await screen.findByText(/different snapshot/i)).toBeInTheDocument();
  expect(screen.queryByRole('table', { name: /selected products/i })).toBeNull();
});

it('places a class reached through the resolved ingredient after the FDA records', async () => {
  show('/alternatives?drug=brand');
  const evidence = await screen.findByText(/Orange Book records/);
  const atc = await screen.findByRole('heading', { name: 'Same drug class' });
  expect(evidence.compareDocumentPosition(atc)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(screen.getAllByText('Example class')).toHaveLength(1);
});

it('loads the independent class tab by code without fetching either FDA index', async () => {
  show('/alternatives?view=atc&drug=C10AA');
  expect(await screen.findByText('Example class')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/equivalence group for/i)).toBeNull();
  expect(screen.queryByText(/% lower/i)).toBeNull();
});

it('does not show drug-class suggestions on the FDA landing page', async () => {
  show('/alternatives');
  await screen.findByText(/1 Orange Book groups/);
  expect(screen.queryByText('Same drug class')).toBeNull();
});

it('opens the exact two products and package evidence behind a summary in one step', async () => {
  show('/alternatives?drug=brand%2020mg');
  await screen.findByText(/1 equivalence group for/i);
  fireEvent.click(screen.getByRole('button', { name: 'Review this pair' }));
  const records = await screen.findByRole('table', { name: 'Selected products' });
  expect(records).toHaveTextContent('00001000101');
  expect(records).toHaveTextContent('00002000101');
  expect(screen.getByLabelText('First product')).toHaveValue('NDA001222/003');
  expect(screen.getByLabelText('Second product')).toHaveValue('ANDA100012/001');
  expect(screen.getByText(/22.0% higher than the first/i)).toBeVisible();
});

it('can swap the selected products and reverses the comparison basis exactly once', async () => {
  show('/alternatives?drug=brand&first=NDA001222%2F003&second=ANDA100012%2F001&snapshot=fixture123');
  await screen.findByText(/22.0% higher than the first/i);
  fireEvent.click(screen.getByRole('button', { name: 'Swap products' }));
  expect(await screen.findByText(/18.0% lower than the first/i)).toBeVisible();
  expect(screen.getByLabelText('First product')).toHaveValue('ANDA100012/001');
  expect(screen.getByLabelText('Second product')).toHaveValue('NDA001222/003');
  expect(screen.queryByText(/higher than the first/i)).not.toBeInTheDocument();
});

it('keeps the selected NDC and its amount when a second product is chosen and the pair is swapped', async () => {
  show('/alternatives?drug=brand&first=NDA001222%2F003&firstNdc=00001000102&snapshot=fixture123');
  const record = await screen.findByRole('region', { name: 'Selected product record' });
  expect(record).toHaveTextContent('00001000102');
  expect(record).toHaveTextContent('$2.00000');
  expect(record).toHaveTextContent('2026-11-20');
  fireEvent.change(screen.getByLabelText('Second product'), { target: { value: 'ANDA100012/001' } });
  expect(await screen.findByText(/39.0% lower than the first/i)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Swap products' }));
  expect(await screen.findByText(/63.9% higher than the first/i)).toBeVisible();
  expect(screen.getByLabelText('Second package')).toHaveValue('00001000102');
  fireEvent.change(screen.getByLabelText('Second package'), { target: { value: '00001000101' } });
  expect(await screen.findByText(/18.0% lower than the first/i)).toBeVisible();
});

it('rejects an NDC belonging to the other product without silently selecting the default NDC', async () => {
  show('/alternatives?drug=brand&first=NDA001222%2F003&firstNdc=00002000101&second=ANDA100012%2F001&snapshot=fixture123');
  expect(await screen.findByText(/package does not belong to the selected product/i)).toBeVisible();
  expect(screen.queryByRole('button', { name: /download evidence/i })).toBeNull();
  expect(screen.queryByRole('table', { name: 'Selected products' })).toBeNull();
  expect(screen.getByLabelText('First package')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('First package'), { target: { value: '00001000102' } });
  expect(await screen.findByText(/39.0% lower than the first/i)).toBeVisible();
});

it('only broadens a known name with an unmatched strength after an explicit request', async () => {
  show('/alternatives?drug=brand%2040mg%2F5mL');
  await screen.findByText(/no match in the loaded indexes/i);
  expect(screen.getByRole('combobox', { name: /brand or generic/i })).toHaveValue('brand 40mg/5mL');
  expect(screen.queryByText(/NDA001222/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /show all indexed strengths for BRAND/i }));
  await screen.findByText(/1 equivalence group for BRAND/i);
  expect(screen.getByRole('combobox', { name: /brand or generic/i })).toHaveValue('BRAND');
  expect(screen.getAllByText(/NDA001222/).length).toBeGreaterThan(0);
});

it('does not drop an unverified name or a malformed strength from the lookup', async () => {
  show('/alternatives?drug=brand%2010mg%2F-5ml');
  await screen.findByText(/no match in the loaded indexes/i);
  expect(screen.queryByRole('button', { name: /show all indexed strengths/i })).toBeNull();
});

it('can recover an old comparison by FDA ID when the original name is no longer indexed', async () => {
  show('/alternatives?drug=retired&first=NDA001222%2F003&firstNdc=00001000102&second=ANDA100012%2F001&snapshot=old');
  await screen.findByText(/no match in the loaded/i);
  expect(screen.getByText(/different snapshot/i)).toBeInTheDocument();
  expect(screen.queryByRole('table', { name: /selected products/i })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /look up NDA001222\/003/i }));
  await screen.findByRole('region', { name: 'Selected product record' });
  expect(screen.getByLabelText('First product')).toHaveValue('NDA001222/003');
  expect(screen.getByLabelText('First package')).toHaveValue('00001000101');
  expect(screen.getByLabelText('Second product')).toHaveValue('');
  expect(screen.queryByText(/different snapshot/i)).toBeNull();
});

it('reports the extract date and actual index counts even for a name with no matches', async () => {
  show('/alternatives?drug=unlisted');
  await screen.findByText(/no match in the loaded/i);
  const coverage = screen.getByRole('complementary', { name: 'Index coverage' });
  expect(coverage).toHaveTextContent('Extract generated ' + drug.meta.generated);
  expect(coverage).toHaveTextContent(drug.meta.coverage.groups + ' Orange Book groups');
  expect(coverage).toHaveTextContent(empty.meta.coverage.families + ' biologic families');
  expect(coverage).toHaveTextContent('cannot be added together');
  expect(coverage).toHaveTextContent(drug.meta.snapshot);
  expect(coverage).not.toHaveTextContent(/CMS NADAC\s*·|openFDA NDC\s*·/);
});

it('shows the loaded release’s acquisition cost disclosure next to its FDA results', async () => {
  show('/alternatives?drug=brand');
  await screen.findByText(/1 equivalence group for/i);
  expect(screen.getByText(drug.meta.cost_disclaimer)).toBeVisible();
});
