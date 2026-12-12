import type { NadacPackage } from '../../types/api';

export interface WirePackage {
  p: number;
  u: string;
  ndc: string;
  date: string;
}

export const expandPackage = (entry: WirePackage): NadacPackage => ({
  ndc: entry.ndc,
  acquisitionCost: entry.p,
  pricingUnit: entry.u,
  effectiveDate: entry.date,
});
