import type { ReleaseInfo } from '../../types/api';

declare const __DATA_SNAPSHOT__: string;
export type WireRelease = Omit<ReleaseInfo, 'costDisclaimer'> & { cost_disclaimer?: string };

export class SnapshotMismatch extends Error {}

/** The release embedded in the app identifies all three separately cached datasets. */
export const releaseInfo = (wire: WireRelease): ReleaseInfo => {
  if (typeof __DATA_SNAPSHOT__ !== 'undefined' && wire.snapshot !== __DATA_SNAPSHOT__) {
    throw new SnapshotMismatch('The data and app versions differ. Refresh this page to load a consistent snapshot.');
  }
  return {
    snapshot: wire.snapshot,
    sources: wire.sources,
    rules: wire.rules,
    costDisclaimer: wire.cost_disclaimer,
  };
};

export const oldestSource = (meta: ReleaseInfo & { generated: string }): string =>
  [meta.generated, ...Object.values(meta.sources ?? {}).map(s => s.date)].sort()[0];
