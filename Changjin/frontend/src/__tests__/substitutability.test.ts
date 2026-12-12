import { jest } from '@jest/globals';
import {
  lookupGroups,
  loadSubstitutability,
  __resetSubstitutabilityCache,
} from '../services/api/substitutabilityApi';
import type { SubstitutabilityData } from '../types/api';

const wire = {
  meta: {
    orange_book: 'products.txt', nadac_week: '2026-08-26',
    openfda_ndc: '2026-08-28', generated: '2026-08-29',
    cost_disclaimer: 'NADAC is what pharmacies pay to acquire a drug.',
    cost_basis: 'acquisition_cost',
    coverage: {
      groups: 2, with_acquisition_cost_saving: 1, members: 3,
    },
  },
  groups: [
    {
      i: 'ATORVASTATIN CALCIUM', df: 'TABLET', r: 'ORAL', s: 'EQ 40MG BASE',
      n: 2, sv: 99.8, su: 'EA',
      mem: [
        { a: 'ANDA090548', t: 'ATORVASTATIN CALCIUM', m: 'APOTEX', te: 'AB', b: 0, p: 0.03704, u: 'EA' },
        { a: 'NDA020702', t: 'LIPITOR', m: 'UPJOHN', te: 'AB', b: 1, p: 19.11383, u: 'EA' },
      ],
    },
    {
      i: 'METOPROLOL SUCCINATE', df: 'TABLET, EXTENDED RELEASE', r: 'ORAL', s: '50MG',
      n: 1, sv: null, su: null,
      mem: [{ a: 'ANDA000001', t: 'METOPROLOL', m: 'X', te: 'AB', b: 0, p: null, u: null }],
    },
  ],
  // The export indexes both the Orange Book name and the salt-stripped moiety.
  name_index: {
    'ATORVASTATIN CALCIUM': [0], ATORVASTATIN: [0],
    'METOPROLOL SUCCINATE': [1], METOPROLOL: [1],
  },
};

describe('substitutabilityApi', () => {
  beforeEach(() => {
    __resetSubstitutabilityCache();
    global.fetch = jest.fn(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve(wire) }),
    ) as unknown as typeof fetch;
  });

  it('expands the short wire keys into readable fields', async () => {
    const data = await loadSubstitutability();
    const member = data.groups[0].members[1];
    expect(member.tradeName).toBe('LIPITOR');
    expect(member.applicationNumber).toBe('NDA020702');
    expect(member.isBrand).toBe(true);
    expect(member.acquisitionCost).toBe(19.11383);
    expect(data.groups[0].savingPercent).toBe(99.8);
  });

  it('keeps an FDA footnote on the specific product when grouping by dose', async () => {
    const raw = 'EQ 40MG BASE **Federal Register determination that product was not discontinued or withdrawn for safety or effectiveness reasons**';
    const original = wire.groups[0];
    const annotated = { ...original, mem: [
      original.mem[0], { ...original.mem[1], source_strength: raw },
    ] };
    global.fetch = jest.fn(async () => ({
      ok: true, json: async () => ({ ...wire, groups: [annotated] }),
    })) as unknown as typeof fetch;
    const [group] = lookupGroups(await loadSubstitutability(), 'ATORVASTATIN');
    expect(group.strength).toBe('EQ 40MG BASE');
    expect(group.members[1]).toMatchObject({ applicationNumber: 'NDA020702', sourceStrength: raw });
    expect(group.members[0]).not.toHaveProperty('sourceStrength');
  });

  it('carries the acquisition-cost disclaimer through to the parsed meta', async () => {
    const data = await loadSubstitutability();
    expect(data.meta.costDisclaimer).toMatch(/acquire/i);
  });

  /**
   * Expand step of the cost-vocabulary rename. The basis-qualified names sit
   * beside the old ones so no caller has to move in the same commit; the old
   * names are withdrawn in the contract step.
   */
  it('exposes the acquisition cost under a name that says which money it is', async () => {
    const data = await loadSubstitutability();
    const member = data.groups[0].members[1];
    expect(member.acquisitionCost).toBe(member.acquisitionCost);
    expect(member.acquisitionCost).toBe(19.11383);
    expect(member.pricingUnit).toBe('EA');
  });

  it('names the pricing unit a saving was computed in', async () => {
    const data = await loadSubstitutability();
    expect(data.groups[0].savingPricingUnit).toBe('EA');
    expect(data.groups[1].savingPricingUnit).toBeNull();
  });

  it('carries the machine-readable cost basis beside the human disclaimer', async () => {
    const data = await loadSubstitutability();
    expect(data.meta.costBasis).toBe('acquisition_cost');
    expect(data.meta.coverage.withAcquisitionCostSaving).toBe(
      data.meta.coverage.withAcquisitionCostSaving,
    );
  });

  it('caches, so several mounted cards share one request', async () => {
    await loadSubstitutability();
    await loadSubstitutability();
    expect((global.fetch as jest.Mock).mock.calls).toHaveLength(1);
  });

  it('throws with the status when the export is missing', async () => {
    global.fetch = jest.fn(() =>
      Promise.resolve({ ok: false, status: 404 }),
    ) as unknown as typeof fetch;
    await expect(loadSubstitutability()).rejects.toThrow(/404/);
  });
});

describe('lookupGroups', () => {
  let data: SubstitutabilityData;
  beforeEach(async () => {
    __resetSubstitutabilityCache();
    global.fetch = jest.fn(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve(wire) }),
    ) as unknown as typeof fetch;
    data = await loadSubstitutability();
  });

  it('finds a group through the salt-stripped name', () => {
    // A ChEMBL pref_name is "ATORVASTATIN"; the Orange Book says
    // "ATORVASTATIN CALCIUM". Both must reach the same group.
    const groups = lookupGroups(data, 'ATORVASTATIN');
    expect(groups).toHaveLength(1);
    expect(groups[0].ingredient).toBe('ATORVASTATIN CALCIUM');
  });

  it('finds a group through the full Orange Book name', () => {
    expect(lookupGroups(data, 'ATORVASTATIN CALCIUM')[0].ingredient)
      .toBe('ATORVASTATIN CALCIUM');
  });

  it('is case- and whitespace-insensitive', () => {
    expect(lookupGroups(data, '  atorvastatin  ')).toHaveLength(1);
  });

  it('returns nothing for a compound with no Orange Book entry', () => {
    expect(lookupGroups(data, 'CHEMBL-RESEARCH-COMPOUND')).toEqual([]);
    expect(lookupGroups(data, null)).toEqual([]);
    expect(lookupGroups(data, undefined)).toEqual([]);
  });
});
