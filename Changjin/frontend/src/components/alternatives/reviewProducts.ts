import { isProductId } from '../substitutability/groups';
import type { Product } from './compareProducts';
import type { NadacPackage } from '../../types/api';
import nadac from '../../data/nadac.json' with { type: 'json' };

export const MAX_ITEMS = 200;
export const MAX_BYTES = 1024 * 1024;
const LEGACY = 'fda-product-review/v1';
const SCHEMA = 'fda-product-review/v2';
const invalidReview = () => new Error('Choose a valid JSON review downloaded from this page.');

export function parseList(text: string) {
  const unique = new Set<string>();
  const duplicates: number[] = [], invalid: number[] = [];
  text.split(/\r\n?|\n/).forEach((line, index) => {
    const id = line.trim().replace(/^"([^"]*)"$/, '$1').toUpperCase();
    if (!id || (index === 0 && id === 'PRODUCT_ID')) return;
    if (!isProductId(id)) invalid.push(index + 1);
    else if (unique.has(id)) duplicates.push(index + 1);
    else unique.add(id);
    if (unique.size > MAX_ITEMS) throw new Error('Review up to 200 distinct product IDs at a time.');
  });
  return { ids: [...unique], duplicates, invalid };
}

export const labels = {
  tradeName: 'Product', applicant: 'Applicant', ingredient: 'Ingredient', strength: 'Strength',
  dosageForm: 'Dosage form', route: 'Route', device: 'Presentation', teCode: 'TE code',
  licenseType: 'License', referenceProduct: 'Named reference', rule: 'License rule against named reference',
  ndc: 'NDC', acquisitionCost: 'Pharmacy acquisition cost (USD)', pricingUnit: 'Pricing unit',
  effectiveDate: 'Effective date',
};

type Field = keyof typeof labels;
type Evidence = Record<Exclude<Field, 'acquisitionCost'>, string | null> & {
  acquisitionCost: number | null;
  otherPackages?: NadacPackage[];
};
const fields = Object.keys(labels) as Field[];
export type Previous = { snapshot: string; products: Map<string, Evidence | null>; legacy: boolean };

const byNdc = (a: NadacPackage, b: NadacPackage) => a.ndc.localeCompare(b.ndc);
const samePackages = (a: NadacPackage[], b: NadacPackage[]) =>
  a.length === b.length && a.every((p, i) => p.ndc === b[i].ndc && p.pricingUnit === b[i].pricingUnit
    && p.acquisitionCost === b[i].acquisitionCost && p.effectiveDate === b[i].effectiveDate);
const validAmount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0;
const validDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

function parsePackage(value: unknown): NadacPackage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidReview();
  const { ndc, acquisitionCost, pricingUnit, effectiveDate } = value as NadacPackage;
  if (typeof ndc !== 'string' || !/^\d{11}$/.test(ndc) || !validAmount(acquisitionCost)
      || !['EA', 'ML', 'GM'].includes(pricingUnit) || !validDate(effectiveDate)) throw invalidReview();
  return { ndc, acquisitionCost, pricingUnit, effectiveDate };
}

function evidence(p: Product): Evidence {
  return {
    tradeName: p.tradeName, applicant: p.applicant, ingredient: p.ingredient,
    strength: ('teCode' in p && p.sourceStrength) || p.strength,
    dosageForm: p.dosageForm, route: p.route,
    device: 'device' in p ? p.device ?? null : null,
    teCode: 'teCode' in p ? p.teCode : null,
    licenseType: 'licenseType' in p ? p.licenseType : null,
    referenceProduct: 'referenceProduct' in p ? p.referenceProduct : null,
    rule: 'rule' in p ? p.rule || null : null,
    ndc: p.ndc ?? null, acquisitionCost: p.acquisitionCost,
    pricingUnit: p.pricingUnit, effectiveDate: p.effectiveDate ?? null,
    otherPackages: [...(p.otherPackages ?? [])].sort(byNdc),
  };
}

// Imported values describe the previous snapshot only. Never merge them into
// the active product index or pass them to comparison or name resolution.
function parseEvidence(value: unknown, legacy: boolean): Evidence | null {
  if (value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw invalidReview();
  const entries = fields.map(field => {
    const v = (value as Record<string, unknown>)[field];
    if (field === 'acquisitionCost') {
      if (v !== null && !validAmount(v)) throw invalidReview();
    } else if (v !== null && (typeof v !== 'string' || v.length > 1000)) throw invalidReview();
    return [field, v];
  });
  const result = Object.fromEntries(entries) as Evidence;
  if (!result.tradeName || !result.ingredient) throw invalidReview();
  if ([result.ndc, result.acquisitionCost, result.pricingUnit, result.effectiveDate].some(v => v !== null)) {
    parsePackage(result);
  }
  if (!legacy) {
    const extras = (value as Record<string, unknown>).otherPackages;
    if (!Array.isArray(extras) || (!result.ndc && extras.length)) throw invalidReview();
    result.otherPackages = extras.map(parsePackage).sort(byNdc);
    const ids = new Set([result.ndc]);
    for (const { ndc } of result.otherPackages) {
      if (ids.has(ndc)) throw invalidReview();
      ids.add(ndc);
    }
  }
  return result;
}

export function readPrevious(text: string): Previous {
  let input;
  try { input = JSON.parse(text); } catch { throw invalidReview(); }
  const legacy = input?.schema === LEGACY;
  if ((!legacy && input?.schema !== SCHEMA) || typeof input.snapshot !== 'string' || !/^[\da-f]{16}$/.test(input.snapshot)
      || !Array.isArray(input.records) || !input.records.length || input.records.length > MAX_ITEMS) {
    throw invalidReview();
  }
  const products = new Map<string, Evidence | null>();
  for (const row of input.records) {
    if (typeof row?.id !== 'string' || !isProductId(row.id) || products.has(row.id)) throw invalidReview();
    products.set(row.id, parseEvidence(row.current, legacy));
  }
  return { snapshot: input.snapshot, products, legacy };
}

export function review(ids: string[], index: Map<string, Product>, snapshot: string, prior?: Previous,
    omitted: Pick<ReturnType<typeof parseList>, 'invalid' | 'duplicates'> = { invalid: [], duplicates: [] }) {
  // Keep downloads small enough to import again, even for files full of invalid rows.
  const excludedCount = omitted.invalid.length + omitted.duplicates.length;
  const limit = 1000;
  const excludedRows = [
    ...omitted.invalid.slice(0, limit).map(line => ({ line, reason: 'Invalid product ID' })),
    ...omitted.duplicates.slice(0, limit).map(line => ({ line, reason: 'Duplicate product ID' })),
  ].sort((a, b) => a.line - b.line).slice(0, limit);
  const records = ids.map(id => {
    const product = index.get(id);
    const current = product ? evidence(product) : null;
    const previous = prior?.products.get(id);
    const changed: (Field | 'otherPackages')[] = previous && current
      ? fields.filter(key => previous[key] !== current[key]) : [];
    if (previous?.otherPackages && current?.otherPackages && !samePackages(previous.otherPackages, current.otherPackages)) {
      changed.push('otherPackages');
    }
    let status = current ? 'Found' : 'Not in current index';
    if (previous !== undefined) {
      if (current && previous) status = changed.length ? 'Changed' : 'Unchanged';
      else if (current) status = 'Added to index';
      else if (previous) status = 'No longer indexed';
      else status = 'Absent in both indexes';
    }
    return { id, status, changed, previous, current };
  });
  return {
    schema: SCHEMA, snapshot, previousSnapshot: prior?.snapshot, previousDefaultOnly: prior?.legacy,
    records, excludedCount, excludedRows,
    scope: 'Index membership only. An absent record does not establish withdrawal. Previous values come from a user-selected file.',
    disclaimer: nadac.disclaimer,
  };
}
