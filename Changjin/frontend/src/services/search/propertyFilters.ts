import type { PropertyFilters } from '../../types/api';

type Limit = keyof PropertyFilters;
interface Property {
  label: string;
  minimum: Limit;
  maximum: Limit;
  unit: string;
  slider: readonly [number, number, number];
  whole?: boolean;
}

/** Slider presets are convenient ranges. A blank input imposes no bound. */
export const properties: readonly Property[] = [
  {
    label: 'Molecular weight',
    minimum: 'molWeightMin',
    maximum: 'molWeightMax',
    unit: 'g/mol',
    slider: [0, 1000, 10],
  },
  { label: 'LogP', minimum: 'logpMin', maximum: 'logpMax', unit: '', slider: [-10, 10, 0.5] },
  {
    label: 'H-bond donors',
    minimum: 'hbdMin',
    maximum: 'hbdMax',
    unit: '',
    slider: [0, 20, 1],
    whole: true,
  },
  {
    label: 'H-bond acceptors',
    minimum: 'hbaMin',
    maximum: 'hbaMax',
    unit: '',
    slider: [0, 50, 1],
    whole: true,
  },
  {
    label: 'Polar surface area',
    minimum: 'psaMin',
    maximum: 'psaMax',
    unit: 'Å²',
    slider: [0, 500, 5],
  },
  {
    label: 'Rotatable bonds',
    minimum: 'rtbMin',
    maximum: 'rtbMax',
    unit: '',
    slider: [0, 50, 1],
    whole: true,
  },
];

export function appliedFilters(filters: PropertyFilters) {
  const labels: { label: string; minimum: Limit; maximum: Limit }[] = [];
  for (const { label, minimum, maximum, unit } of properties) {
    const low = filters[minimum],
      high = filters[maximum];
    if (low == null && high == null) continue;
    const interval = low == null ? '≤ ' + high : high == null ? '≥ ' + low : low + ' to ' + high;
    labels.push({ label: [label, interval, unit].filter(Boolean).join(' '), minimum, maximum });
  }
  return labels;
}

export function filterProblem(filters: PropertyFilters = {}): string | null {
  for (const { label, minimum, maximum, slider, whole } of properties) {
    const low = filters[minimum],
      high = filters[maximum];
    for (const bound of [low, high]) {
      if (bound === undefined) continue;
      if (!Number.isFinite(bound)) return label + ' limits must be numbers.';
      if (slider[0] >= 0 && bound < 0) return label + ' limits cannot be negative.';
      if (whole && !Number.isSafeInteger(bound)) return label + ' limits must be whole numbers.';
    }
    if (low != null && high != null && low > high) {
      return label + ' minimum must be less than or equal to the maximum.';
    }
  }
  return null;
}

export function readFilters(params: URLSearchParams): PropertyFilters {
  const filters: PropertyFilters = {};
  for (const { label, minimum, maximum } of properties) {
    for (const key of [minimum, maximum]) {
      const values = params.getAll(key);
      if (!values.length) continue;
      if (values.length > 1) throw new RangeError(label + ' has a repeated limit.');
      const raw = values[0].trim();
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) {
        throw new RangeError(label + ' has an invalid limit.');
      }
      filters[key] = Number(raw);
    }
  }
  const problem = filterProblem(filters);
  if (problem) throw new RangeError(problem);
  return filters;
}
