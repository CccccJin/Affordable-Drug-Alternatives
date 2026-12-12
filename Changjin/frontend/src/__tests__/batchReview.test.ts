import { parseList, readPrevious, review, MAX_ITEMS } from '../components/alternatives/reviewProducts';
import type { Product } from '../components/alternatives/compareProducts';

const id = 'NDA021368/003';
const other = 'BLA761201/001';
const oldId = 'ANDA216932/001';
const snapshot = 'aabbccddeeff0011';
const product = {
  ingredient: 'TADALAFIL', strength: '20MG', dosageForm: 'TABLET', route: 'ORAL',
  applicationNumber: 'NDA021368', productNumber: '003', applicant: 'LAB', tradeName: 'CIALIS',
  teCode: 'AB1', isBrand: true, pricingUnit: 'EA', effectiveDate: '2026-12-01',
  acquisitionCost: 8, ndc: '00001000101',
};
const biologic: Product = {
  applicationNumber: 'BLA761201', productNumber: '001', applicant: 'LAB', tradeName: 'FOLLOW',
  ingredient: 'X', strength: '20MG/ML', dosageForm: 'INJECTION', route: 'SUBCUTANEOUS',
  device: 'Syringe', referenceProduct: 'REF', licenseType: '351(k) Biosimilar', blaNumber: '761201',
  grade: 'B', rule: 'B4', pricingUnit: null, acquisitionCost: null,
};

it('accepts a single column of public identifiers and reports omitted rows without echoing them', () => {
  const raw = 'product_id\r\n"nda021368/003"\r\n' + other + '\n' + id + '\nPrivate text\n' + other + ',extra';
  const parsed = parseList(raw);
  expect(parsed).toEqual({ ids: [id, other], duplicates: [4], invalid: [5, 6] });
  expect(JSON.stringify(parsed)).not.toMatch(/Private text|extra/);
  const output = review(parsed.ids, new Map(), snapshot, undefined, parsed);
  expect(output.excludedCount).toBe(3);
  expect(output.excludedRows).toEqual([
    { line: 4, reason: 'Duplicate product ID' },
    { line: 5, reason: 'Invalid product ID' },
    { line: 6, reason: 'Invalid product ID' },
  ]);
  expect(JSON.stringify(output)).not.toMatch(/Private text|extra/);
  const large = parseList(id + '\n' + 'skip\n'.repeat(2000));
  const limited = review(large.ids, new Map(), snapshot, undefined, large);
  expect(limited.excludedCount).toBe(2000);
  expect(limited.excludedRows).toHaveLength(1000);
  expect(() => parseList(Array.from({ length: MAX_ITEMS + 1 }, (_, n) =>
    'NDA' + String(n).padStart(6, '0') + '/001').join('\n'))).toThrow(/200/);
});

it('reports index changes and preserves both sides without inferring withdrawal or a zero amount', () => {
  const previous = review([id, other, oldId], new Map([[id, product],
    [oldId, { ...product, applicationNumber: 'ANDA216932', productNumber: '001' }]]), snapshot);
  const prior = readPrevious(JSON.stringify(previous));
  const current = new Map<string, Product>([[id, { ...product, teCode: 'AB2', acquisitionCost: 4 }],
    [other, biologic]]);
  const result = review([id, other, oldId], current, '1122334455667788', prior);
  expect(result.previousSnapshot).toBe(snapshot);
  expect(result.records[0].changed).toEqual(['teCode', 'acquisitionCost']);
  expect(result.records[0].previous?.acquisitionCost).toBe(8);
  expect(result.records[0].current?.acquisitionCost).toBe(4);
  expect(result.records[1].status).toBe('Added to index');
  expect(result.records[1].current?.acquisitionCost).toBeNull();
  expect(result.records[2].status).toBe('No longer indexed');
  expect(result.records[2].current).toBeNull();
  const next = review([other], current, '1122334455667788', readPrevious(JSON.stringify(result)));
  expect(next.records[0].status).toBe('Unchanged');
  expect(JSON.stringify(next)).not.toContain('CIALIS');
});

it('rejects unrelated JSON and strips unexpected properties before re-export', () => {
  const record = review([id], new Map([[id, product]]), snapshot);
  const encoded = JSON.stringify(record);
  expect(() => readPrevious('{}')).toThrow();
  expect(() => readPrevious(encoded.replace(id, 'some name'))).toThrow();
  expect(() => readPrevious(encoded.replace('"acquisitionCost":8', '"acquisitionCost":"oops"'))).toThrow();
  const clean = readPrevious(encoded.replace('"teCode":', '"note":"spoof","teCode":'));
  expect(JSON.stringify(review([id], new Map(), snapshot, clean))).not.toContain('spoof');
});
