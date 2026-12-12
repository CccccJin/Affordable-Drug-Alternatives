import { jest } from '@jest/globals';
import {
  loadSubstitutability,
  lookupGroups,
  suggestNames,
  topSavings,
  __resetSubstitutabilityCache,
} from '../services/api/substitutabilityApi';
import { switchPair } from '../components/substitutability/groups';

const member = (
  a: string, t: string, m: string, b: 0 | 1, p: number | null
) => ({ a, t, m, te: 'AB', b, p, u: p === null ? null : 'EA' });

const wire = {
  meta: {
    orange_book: 'products.txt', nadac_week: '2026-08-26',
    openfda_ndc: '2026-08-28', generated: '2026-08-29',
    cost_disclaimer: 'NADAC is what pharmacies pay to acquire a drug.',
    coverage: { groups: 3, members: 7 },
  },
  groups: [
    {
      i: 'ATORVASTATIN CALCIUM', df: 'TABLET', r: 'ORAL', s: 'EQ 40MG BASE',
      n: 3, sv: 99.8,
      mem: [
        member('ANDA090548', 'ATORVASTATIN CALCIUM', 'APOTEX', 0, 0.03704),
        member('ANDA090549', 'ATORVASTATIN CALCIUM', 'MYLAN', 0, 0.05),
        // Two brand-classified rows: the baseline must be the dearer one.
        member('NDA020702', 'LIPITOR', 'UPJOHN', 1, 19.11383),
      ],
    },
    {
      i: 'ATORVASTATIN CALCIUM', df: 'TABLET', r: 'ORAL', s: 'EQ 10MG BASE',
      n: 2, sv: 90.0,
      mem: [
        member('ANDA090550', 'ATORVASTATIN CALCIUM', 'APOTEX', 0, 1.0),
        member('NDA020702', 'LIPITOR', 'UPJOHN', 1, 10.0),
      ],
    },
    {
      i: 'METOPROLOL SUCCINATE', df: 'TABLET, EXTENDED RELEASE', r: 'ORAL', s: '50MG',
      n: 2, sv: null,
      mem: [
        member('ANDA000001', 'METOPROLOL SUCCINATE', 'X', 0, null),
        member('NDA000002', 'TOPROL-XL', 'Y', 1, null),
      ],
    },
  ],
  name_index: {
    'ATORVASTATIN CALCIUM': [0, 1], ATORVASTATIN: [0, 1], LIPITOR: [0, 1],
    'METOPROLOL SUCCINATE': [2], METOPROLOL: [2], 'TOPROL-XL': [2],
  },
};

beforeEach(() => {
  __resetSubstitutabilityCache();
  global.fetch = jest.fn(() =>
    Promise.resolve({ ok: true, json: () => Promise.resolve(wire) })
  ) as unknown as typeof fetch;
});

describe('lookupGroups', () => {
  it('finds a group by brand name — the name a patient actually holds', async () => {
    const data = await loadSubstitutability();
    const groups = lookupGroups(data, 'Lipitor');

    expect(groups).toHaveLength(2);
    expect(groups[0].ingredient).toBe('ATORVASTATIN CALCIUM');
  });

  it('finds the same group by ingredient and by salt-stripped moiety', async () => {
    const data = await loadSubstitutability();

    expect(lookupGroups(data, 'atorvastatin calcium')).toHaveLength(2);
    expect(lookupGroups(data, 'atorvastatin')).toHaveLength(2);
  });

  it('normalises case and internal whitespace', async () => {
    const data = await loadSubstitutability();
    expect(lookupGroups(data, '  atorvastatin   calcium ')).toHaveLength(2);
  });

  it('returns nothing for a name the Orange Book does not carry', async () => {
    const data = await loadSubstitutability();
    expect(lookupGroups(data, 'ibuprofen')).toHaveLength(0);
  });
});

describe('suggestNames', () => {
  it('ranks prefix matches above interior ones', async () => {
    const data = await loadSubstitutability();
    const names = suggestNames(data, 'metoprolol');

    expect(names[0]).toBe('METOPROLOL');
    expect(names).toContain('METOPROLOL SUCCINATE');
  });

  it('matches a partial the user is still typing', async () => {
    const data = await loadSubstitutability();
    expect(suggestNames(data, 'lipi')).toContain('LIPITOR');
  });

  it('offers a one-letter spelling check without silently changing the FDA lookup', async () => {
    const data = await loadSubstitutability();
    for (const typo of ['liptor', 'Lipitorr', 'Lipitro', 'LipiTorX', 'Lipitar']) {
      expect(suggestNames(data, typo)).toContain('LIPITOR');
      expect(lookupGroups(data, typo)).toEqual([]);
    }
    for (const unknown of ['LipitxrX', 'Lipitor 5', 'Lipitor-H', 'Lipitor 1000 mg', 'Lipito3']) {
      expect(suggestNames(data, unknown)).toEqual([]);
    }
  });

  it('stays quiet on a query too short to mean anything', async () => {
    const data = await loadSubstitutability();
    expect(suggestNames(data, 'a')).toEqual([]);
  });
});

describe('topSavings', () => {
  it('reports one row per ingredient, not one per strength', async () => {
    const data = await loadSubstitutability();
    const top = topSavings(data);

    expect(top).toHaveLength(1);
    expect(top[0].ingredient).toBe('ATORVASTATIN CALCIUM');
    // Of the two atorvastatin strengths, the larger saving wins.
    expect(top[0].savingPercent).toBe(99.8);
  });

  it('omits groups with no computable saving', async () => {
    const data = await loadSubstitutability();
    expect(topSavings(data).map(g => g.ingredient)).not.toContain('METOPROLOL SUCCINATE');
  });
});

/**
 * `data/substitutability.json` is an unhashed static asset, so a browser or a
 * CDN can serve the previous deploy's copy alongside this deploy's JS. The
 * contract step withdrew `with_savings`, and no deploy has ever carried both
 * spellings, so that copy has neither -- and a count read straight off it is
 * `undefined`. Calling `.toLocaleString()` on that throws during render and
 * takes the whole results view down, where the old payload used to cost
 * nothing at all.
 */
describe('a payload predating the contract step', () => {
  const legacyWire = {
    meta: {
      orange_book: 'products.txt', nadac_week: '2026-08-26',
      openfda_ndc: '2026-08-28', generated: '2026-08-29',
      price_basis: 'NADAC is what pharmacies pay to acquire a drug.',
      coverage: { groups: 2, with_savings: 1, members: 3 },
    },
    groups: [],
    name_index: {},
  };

  it('parses without inventing a count it was not given', async () => {
    __resetSubstitutabilityCache();
    global.fetch = jest.fn(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve(legacyWire) }),
    ) as unknown as typeof fetch;

    const data = await loadSubstitutability();
    expect(data.meta.coverage.withAcquisitionCostSaving).toBeUndefined();
  });
});

describe('switchPair', () => {
  it('takes the dearest brand as the baseline, not the cheapest', async () => {
    const data = await loadSubstitutability();
    const pair = switchPair(data.groups[0])!;

    expect(pair.brand.tradeName).toBe('LIPITOR');
    expect(pair.brand.acquisitionCost).toBe(19.11383);
  });

  it('takes the cheapest generic', async () => {
    const data = await loadSubstitutability();
    expect(switchPair(data.groups[0])!.generic.acquisitionCost).toBe(0.03704);
  });

  it('returns null when the export computed no saving', async () => {
    const data = await loadSubstitutability();
    expect(switchPair(data.groups[2])).toBeNull();
  });

  /**
   * The export computes a saving inside one pricing unit and names it in
   * `savingPricingUnit`. A pair drawn from any other unit would put a $/ML
   * figure and a $/EA figure beside a percentage derived from neither.
   */
  it('still pairs a single-unit group from a payload with no saving unit', () => {
    // Every priced member shares EA, so there is nothing to disambiguate.
    const m = (t: string, isBrand: boolean, p: number) => ({
      applicationNumber: 'X', tradeName: t, applicant: 'M', teCode: 'AB',
      isBrand, acquisitionCost: p, pricingUnit: 'EA',
    });
    const group = {
      ingredient: 'OLD', dosageForm: 'TABLET', route: 'ORAL', strength: '1MG',
      memberCount: 2, savingPercent: 50, savingPricingUnit: null,
      members: [m('GEN', false, 1), m('BRAND', true, 2)],
    };
    expect(switchPair(group)!.brand.tradeName).toBe('BRAND');
  });

  it('draws both ends of the pair from the unit the saving was computed in', () => {
    const member = (
      tradeName: string, isBrand: boolean, price: number, unit: string,
    ) => ({
      applicationNumber: 'X', tradeName, applicant: 'M', teCode: 'AB',
      isBrand, acquisitionCost: price, pricingUnit: unit,
    });
    const group = {
      ingredient: 'SOMEDRUG', dosageForm: 'SOLUTION', route: 'ORAL',
      strength: '50MG/ML', memberCount: 3, savingPercent: 50, savingPricingUnit: 'EA',
      // Sorted ascending by price, as the export emits them. The dearest
      // brand overall sits in ML, so an unfiltered "last brand" picks it.
      members: [
        member('GENERIC-EA', false, 1.0, 'EA'),
        member('BRAND-EA', true, 2.0, 'EA'),
        member('BRAND-ML', true, 9.0, 'ML'),
      ],
    };

    const pair = switchPair(group)!;
    expect(pair.brand.pricingUnit).toBe('EA');
    expect(pair.generic.pricingUnit).toBe('EA');
    expect(pair.brand.tradeName).toBe('BRAND-EA');
  });
});

describe('specific product lookup', () => {
  it('matches the written percentage without converting to a mass or collapsing dosage forms', async () => {
    const source = await loadSubstitutability();
    const groups = ['0.1%', '0.1%', '0.10MG', '0.1MG/ML', '1%', '0.1%;5%']
      .map((strength, i) => ({ ...source.groups[0], strength, dosageForm: i ? 'GEL' : 'CREAM' }));
    const data = { ...source, groups, nameIndex: { EXAMPLE: groups.map((_, i) => i) } };
    for (const text of ['.1%', '0.100 %', '00.10000%']) {
      expect(lookupGroups(data, 'Example ' + text).map(g => g.dosageForm)).toEqual(['CREAM', 'GEL']);
    }
    expect(lookupGroups(data, 'Example 1%').map(g => g.strength)).toEqual(['1%']);
    for (const text of ['0%', '0,1%', '0.09999999999999999%', '0.1%/ml', '0.1 % cream', '0.1%%']) {
      expect(lookupGroups(data, 'Example ' + text)).toEqual([]);
    }
  });

  it('keeps explicit volumes separate from per-mL concentrations and plain masses', async () => {
    const source = await loadSubstitutability();
    const groups = ['200MG/5ML', '40MG/ML', '40MG/1ML', '40MG', 'EQ 20MG BASE/5ML',
      '40MG/5ML;20MG/5ML', '40MG/5ML (8MG/ML)', '40MG/VIAL', '40MG **other text**']
      .map(strength => ({ ...source.groups[0], strength }));
    const data = { ...source, nameIndex: { EXAMPLE: groups.map((_, i) => i), 'EXAMPLE 40MG': [7] }, groups };
    const results = (query: string) => lookupGroups(data, 'Example ' + query).map(g => g.strength);
    expect(results('0.2g / 05.00 mL')).toEqual(['200MG/5ML']);
    expect(results('40 mg/ML')).toEqual(['40MG/ML']);
    expect(results('40000 mcg / 1ml')).toEqual(['40MG/1ML']);
    expect(results('40 mg')).toEqual(['40MG']);
    expect(results('40MG')).toEqual(['40MG/VIAL']); // The exact registered name wins.
    expect(results('20 MG/5 ML')).toEqual(['EQ 20MG BASE/5ML']);
    for (const suffix of ['20 mg', '80mg/2mL', '40mg//ml', '40mg/5ml', '40 mg / -1 ml', '40mg/1. ml',
      '40mg/0ml', '40mg/1.00000000000000001ml', '200.00000000000001 mg/5 ml', '200mg/5ml/24h']) {
      expect(results(suffix)).toEqual([]);
    }
  });

  it('preserves a leading decimal, microgram symbols and the FDA gram spelling', async () => {
    const source = await loadSubstitutability();
    const data = { ...source, nameIndex: { EXAMPLE: [0, 1, 2] },
      groups: ['0.5MG', '5MG', '1GM'].map(strength => ({ ...source.groups[0], strength })) };
    for (const value of ['.5mg', '500 µg', '500 μg', '500ug', '0.0005 g']) {
      expect(lookupGroups(data, 'example ' + value).map(g => g.strength)).toEqual(['0.5MG']);
    }
    expect(lookupGroups(data, 'example 1 g').map(g => g.strength)).toEqual(['1GM']);
    expect(lookupGroups(data, 'example 1000mg').map(g => g.strength)).toEqual(['1GM']);
    for (const value of ['5..0mg', '0.5mg/ml', '-5mg', '0,5mg', '5mg XR', '0.5mg;5mg']) {
      expect(lookupGroups(data, 'example ' + value)).toEqual([]);
    }
  });

  it('narrows only plain masses and never guesses a strength or release form', async () => {
    const data = await loadSubstitutability();
    expect(lookupGroups(data, ' Lipitor  40 mg ').map(g => g.strength)).toEqual(['EQ 40MG BASE']);
    expect(lookupGroups(data, 'Lipitor 10mg')).toHaveLength(1);
    expect(lookupGroups(data, 'Lipitor 0.01 g')).toHaveLength(1);
    expect(lookupGroups(data, 'Lipitor 040.0000000000000 mg')).toHaveLength(1);
    expect(lookupGroups(data, 'Lipitor 40000.000 μg')).toHaveLength(1);
    expect(lookupGroups(data, 'Lipitor 40.0000000000001 mg')).toHaveLength(0);
    expect(lookupGroups(data, 'Lipitor .039999999999999999999 g')).toHaveLength(0);
    expect(lookupGroups(data, 'Lipitor 40 mcg')).toHaveLength(0);
    expect(lookupGroups(data, 'Lipitor 40 mg/ml')).toHaveLength(0);
    expect(lookupGroups(data, 'Lipitor 40 mg XR')).toHaveLength(0);
    expect(lookupGroups(data, 'Lipitor 30 mg')).toHaveLength(0);
  });

  it('rejects a disjoint TE group and never advertises a negative saving', async () => {
    const data = await loadSubstitutability();
    const group = data.groups[0];
    const mixed = { ...group, members: group.members.map(m => ({
      ...m, teCode: m.isBrand ? 'AB1' : 'AB2',
    })) };
    expect(switchPair(mixed)).toBeNull();
    const higher = { ...group, savingPercent: -22 };
    expect(topSavings({ ...data, groups: [mixed, higher] })).toEqual([]);
  });

  it('preserves unpriced brand evidence without lending it a different baseline', async () => {
    const data = await loadSubstitutability();
    const group = data.groups[0];
    const unpriced = { ...group.members[2], tradeName: 'OTHER', acquisitionCost: null };
    const [hit] = lookupGroups({ ...data, nameIndex: { OTHER: [0] },
      groups: [{ ...group, members: [...group.members, unpriced] }] }, 'OTHER');
    expect(hit.members).toContain(unpriced);
    expect(switchPair(hit)).toBeNull();
  });
});
