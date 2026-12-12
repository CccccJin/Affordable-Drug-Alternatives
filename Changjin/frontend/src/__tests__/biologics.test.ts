import { jest } from '@jest/globals';
import {
  biologicHighlights,
  loadBiologics,
  lookupBiologics,
  __resetBiologicsCache,
} from '../services/api/biologicsApi';

const member = (
  bla: string, t: string, lt: string, g: 'reference' | 'A' | 'B',
  p: number | null, u: string | null, ref: string | null
) => ({
  no: '001', ndc: bla + '01001', date: '2026-08-26', device: 'Pre-Filled Syringe',
  rule: g === 'A' ? 'A3' : g === 'B' ? 'B4' : '',
  b: bla, a: `BLA${bla}`, t, m: 'APPLICANT', lt, g,
  r: 'SUBCUTANEOUS', df: 'INJECTION', s: '40MG/0.8ML', p, u, ref,
});

const wire = {
  meta: {
    purple_book: 'purplebook.csv',
    generated: '2026-08-31',
    coverage: { families: 2, members: 5, with_acquisition_cost_saving: 1 },
  },
  groups: [
    {
      i: 'ADALIMUMAB', n: 3, ref: 'Humira', b5: true,
      sav: [{ fn: '12505701001', tn: '76102401001', s: '40MG/0.8ML', rule: 'A3', device: 'Pre-Filled Syringe', u: 'EA', from: 'Humira', fp: 3366.12, to: 'Simlandi', tp: 478.65, g: 'A' as const, sv: 85.8 }],
      mem: [
        member('125057', 'Humira', '351(a)', 'reference', 3366.12, 'EA', null),
        member('761024', 'Simlandi', '351(k) Interchangeable', 'A', 478.65, 'EA', 'Humira'),
        member('761058', 'Idacio', '351(k) Biosimilar', 'B', 872.80, 'EA', 'Humira'),
      ],
    },
    {
      i: 'RITUXIMAB', n: 2, ref: 'Rituxan', b5: false, sav: [],
      mem: [
        member('103705', 'Rituxan', '351(a)', 'reference', null, null, null),
        member('761088', 'Ruxience', '351(k) Biosimilar', 'B', null, null, 'Rituxan'),
      ],
    },
  ],
  name_index: {
    ADALIMUMAB: [0], HUMIRA: [0], SIMLANDI: [0], IDACIO: [0],
    RITUXIMAB: [1], RITUXAN: [1], RUXIENCE: [1],
  },
};

beforeEach(() => {
  __resetBiologicsCache();
  global.fetch = jest.fn(() =>
    Promise.resolve({ ok: true, json: () => Promise.resolve(wire) })
  ) as unknown as typeof fetch;
});

describe('loadBiologics', () => {
  it('expands the short wire keys into readable fields', async () => {
    const data = await loadBiologics();
    const simlandi = data.families[0].members[1];

    expect(simlandi.tradeName).toBe('Simlandi');
    expect(simlandi.licenseType).toBe('351(k) Interchangeable');
    expect(simlandi.referenceProduct).toBe('Humira');
    expect(data.meta.coverage.withAcquisitionCostSaving).toBe(1);
  });

  it('downloads once however many callers ask', async () => {
    await Promise.all([loadBiologics(), loadBiologics()]);
    await loadBiologics();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('reports the status code when the file is missing', async () => {
    global.fetch = jest.fn(() =>
      Promise.resolve({ ok: false, status: 404 })
    ) as unknown as typeof fetch;
    await expect(loadBiologics()).rejects.toThrow(/404/);
  });
});

describe('grade within a family', () => {
  it('keeps interchangeable and biosimilar members distinct', async () => {
    const data = await loadBiologics();
    const byName = Object.fromEntries(
      data.families[0].members.map(m => [m.tradeName, m])
    );

    // The whole point of a per-member grade: one family, three statuses.
    expect(byName.Humira.grade).toBe('reference');
    expect(byName.Simlandi.grade).toBe('A');
    expect(byName.Idacio.grade).toBe('B');
  });

  it('records whether the cheapest follow-on is substitutable', async () => {
    const data = await loadBiologics();
    expect(data.families[0].savings[0].grade).toBe('A');
    expect(data.families[0].savings[0]).toMatchObject({
      rule: 'A3', fromAcquisitionCost: 3366.12, toAcquisitionCost: 478.65, pricingUnit: 'EA',
    });
  });
});

describe('lookupBiologics', () => {
  it('matches the named product and exact labelled volume before offering family peers', async () => {
    const source = await loadBiologics();
    const original = source.families[0];
    const family = { ...original, memberCount: 5, members: [
      ...original.members,
      { ...original.members[0], productNumber: '002', strength: '40MG/0.4ML' },
      { ...original.members[2], productNumber: '002', strength: '80MG/0.8ML' },
    ] };
    const data = { ...source, families: [family] };
    for (const query of ['Humira 40mg/.4ml', 'Adalimumab 40 mg / 0.400 mL', 'Humira .04 g/0.4ml']) {
      const result = lookupBiologics(data, query);
      expect(result).toHaveLength(1);
      expect(result[0].members.map(m => m.strength)).toEqual(['40MG/0.4ML']);
      expect(result[0].memberCount).toBe(5);
      expect(result[0].savings).toEqual([]);
    }
    // Another family member has 80MG/0.8ML. It cannot answer a Humira query.
    for (const suffix of ['40 mg', '80 mg/0.8 mL', '100 mg/mL', '40 mg/0.4000000000000001 mL',
      '40 mg/-0.4ml', '40 mg/0 ml', '40 mg/04', '40mg/4ml XR', '40mg/0,4mL']) {
      expect(lookupBiologics(data, 'Humira ' + suffix)).toEqual([]);
    }
    const [covered] = lookupBiologics(data, 'Simlandi 40000 μg / .8 ml');
    expect(covered.members).toHaveLength(3);
    expect(covered.savings).toHaveLength(1);
    expect(lookupBiologics(data, 'Idacio 40 mg/0.8 mL')[0].savings).toHaveLength(0);
    expect(lookupBiologics(data, 'Humira')[0].members).toHaveLength(5);
  });

  it('finds a family by its reference brand', async () => {
    const data = await loadBiologics();
    expect(lookupBiologics(data, 'Humira')[0].molecule).toBe('ADALIMUMAB');
  });

  it('finds the same family by a follow-on brand', async () => {
    const data = await loadBiologics();
    expect(lookupBiologics(data, 'simlandi')[0].molecule).toBe('ADALIMUMAB');
  });

  it('finds it by the molecule', async () => {
    const data = await loadBiologics();
    expect(lookupBiologics(data, 'adalimumab')[0].molecule).toBe('ADALIMUMAB');
  });

  it('returns nothing for a name the Purple Book does not carry', async () => {
    const data = await loadBiologics();
    expect(lookupBiologics(data, 'atorvastatin')).toHaveLength(0);
  });
});

describe('biologicHighlights', () => {
  it('lists only families with a computable switch', async () => {
    const data = await loadBiologics();
    const highlights = biologicHighlights(data);

    expect(highlights).toHaveLength(1);
    expect(highlights[0].molecule).toBe('ADALIMUMAB');
    // Rituximab has members but no NADAC price on either side.
    expect(highlights.map(f => f.molecule)).not.toContain('RITUXIMAB');
  });
});

it('suppresses the relationship and difference if the heading names a different originator', async () => {
  const changed = { ...wire, groups: [{ ...wire.groups[0], ref: 'Other' }] };
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => changed })) as unknown as typeof fetch;
  const data = await loadBiologics();
  expect(data.families[0].members[1].grade).toBe('unverified');
  expect(data.families[0].savings).toHaveLength(0);
  expect(biologicHighlights(data)).toHaveLength(0);
});

it('does not show a different follow-on comparison for an unpriced query', async () => {
  const data = await loadBiologics();
  expect(lookupBiologics(data, 'Idacio')[0].savings).toHaveLength(0);
  expect(lookupBiologics(data, 'Simlandi')[0].savings).toHaveLength(1);
});
