import { compareProducts, products, type Product } from '../components/alternatives/compareProducts';

const common = {
  ingredient: 'TADALAFIL', strength: '20MG', dosageForm: 'TABLET', route: 'ORAL',
  productNumber: '003', applicant: 'LAB', pricingUnit: 'EA', effectiveDate: '2026-12-01',
};
const left = { ...common, applicationNumber: 'NDA021368', tradeName: 'CIALIS', teCode: 'AB1',
  acquisitionCost: 8, isBrand: true, ndc: '00001000101' };
const right = { ...common, applicationNumber: 'ANDA216932', tradeName: 'ALYQ', teCode: 'AB2',
  productNumber: '001', acquisitionCost: 1, isBrand: false, ndc: '00002000101' };

it('checks the actual pair even if a third product belongs to both TE subgroups', () => {
  const both = { ...right, teCode: 'AB1,AB2' };
  expect(compareProducts(left, both)).toMatchObject({ rule: 'A1', changePercent: -87.5 });
  expect(compareProducts(both, left)).toMatchObject({ rule: 'A1', changePercent: 700 });
  expect(compareProducts(left, right)).toMatchObject({ rule: 'B3', changePercent: null });
  expect(compareProducts(left, { ...both, strength: '10MG' }).rule).toBeNull();
  expect(compareProducts(left, { ...both, teCode: '' }).rule).toBeNull();
  expect(compareProducts(left, left).rule).toBeNull();
});

it('omits groups with an inconsistent rule or an unsupported AA route from the comparison', () => {
  const group = { ...common, sharedCode: 'AB1', rule: 'A1', savingPricingUnit: null, savingPercent: null,
    members: [left, { ...right, teCode: 'AB1' }], memberCount: 2 };
  expect(products([group], []).size).toBe(2);
  expect(products([{ ...group, rule: 'A2' }], []).size).toBe(0);
  expect(products([{ ...group, rule: '' }], []).size).toBe(0);
  expect(products([{ ...group, rule: 'A2', route: 'OTHER', sharedCode: 'AA',
    members: group.members.map(m => ({ ...m, teCode: 'AA' })) }], []).size).toBe(0);
});

it('keeps evidence and omits differences when records, units or package dates are incomplete', () => {
  const a = { ...left, teCode: 'AA' };
  const b = { ...right, teCode: 'AA' };
  for (const missing of [{ ndc: null }, { effectiveDate: null }, { pricingUnit: 'ML' }, { acquisitionCost: null }]) {
    expect(compareProducts(a, { ...b, ...missing })).toMatchObject({ rule: 'A2', changePercent: null });
  }
  expect(compareProducts({ ...a, route: 'OTHER' }, { ...b, route: 'OTHER' }).rule).toBeNull();
  expect(compareProducts(a, { ...b, acquisitionCost: 8 }).changePercent).toBe(0);
});

const ref: Product = { ...common, ingredient: 'TEST', applicationNumber: 'BLA001111',
  blaNumber: '001111', tradeName: 'REFERENCE', licenseType: '351(a)', grade: 'reference',
  device: 'Syringe', referenceProduct: null, rule: '', acquisitionCost: 20, ndc: '00003000101' };
const follow: Product = { ...ref, applicationNumber: 'BLA002222', blaNumber: '002222',
  tradeName: 'FOLLOW', referenceProduct: 'REFERENCE', licenseType: '351(k) Interchangeable',
  grade: 'A', rule: 'A3', acquisitionCost: 10, ndc: '00004000101' };

it('requires the named biologic reference and separates the BLA relationship from cost evidence', () => {
  expect(compareProducts(ref, { ...ref, applicationNumber: 'BLA003333', blaNumber: '003333',
    device: 'Vial', strength: '1MG', acquisitionCost: 2 })).toMatchObject({
    rule: 'B6', changePercent: null,
  });
  expect(compareProducts(ref, follow)).toMatchObject({ rule: 'A3', changePercent: -50 });
  expect(compareProducts(follow, { ...ref, tradeName: 'OTHER' }).rule).toBeNull();
  for (const mismatch of [{ device: 'Pen' }, { device: '' }, { strength: '10MG' },
    { route: '' }, { dosageForm: 'INJECTION' }, { strength: '' }]) {
    expect(compareProducts(follow, { ...ref, ...mismatch })).toMatchObject({
      rule: 'U3', licenseRule: 'A3', changePercent: null,
    });
  }
  const other = { ...follow, applicationNumber: 'BLA003333', blaNumber: '003333', rule: 'B4',
    licenseType: '351(k) Biosimilar', grade: 'B' as const };
  expect(compareProducts(ref, other).rule).toBe('B4');
  expect(compareProducts({ ...ref, strength: '40MG' }, other)).toMatchObject({
    rule: 'U3', licenseRule: 'B4', changePercent: null,
  });
  expect(compareProducts(other, follow)).toMatchObject({ rule: 'B5', changePercent: null });
  expect(compareProducts({ ...follow, productNumber: '005' }, follow).rule).toBeNull();
});
