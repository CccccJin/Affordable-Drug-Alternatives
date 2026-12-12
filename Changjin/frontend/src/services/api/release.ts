import type { ReleaseInfo } from '../../types/api';

declare const __DATA_SNAPSHOT__: string;
export type WireRelease = Omit<ReleaseInfo, 'costDisclaimer'> & { cost_disclaimer?: string };

declare const __FILE_HASHES__: Record<string, string>;

export class SnapshotMismatch extends Error {
  constructor(
    message = 'The data and app versions differ. Refresh this page to load a consistent snapshot.'
  ) {
    super(message);
  }
}

/** Validate the exact release bytes before parsing a response or putting it in a cache. */
export async function verifyRelease(file: string, bytes: BufferSource): Promise<void> {
  if (typeof __FILE_HASHES__ === 'undefined') return;
  if (!globalThis.crypto?.subtle) {
    throw new SnapshotMismatch(
      'Unable to verify data in this browser. Open this page over HTTPS or localhost.'
    );
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const actual = Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('');
  if (actual !== __FILE_HASHES__[file]) throw new SnapshotMismatch();
}

export async function readSnapshotJson<T>(file: string, response: Response): Promise<T> {
  // The standalone TypeScript verifier reads local files without a Vite manifest.
  if (typeof __FILE_HASHES__ === 'undefined') return response.json();
  const bytes = await response.arrayBuffer();
  await verifyRelease(file, bytes);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

/** The release embedded in the app identifies all three separately cached datasets. */
export const releaseInfo = (wire: WireRelease): ReleaseInfo => {
  if (typeof __DATA_SNAPSHOT__ !== 'undefined' && wire.snapshot !== __DATA_SNAPSHOT__) {
    throw new SnapshotMismatch();
  }
  return {
    snapshot: wire.snapshot,
    sources: wire.sources,
    rules: wire.rules,
    costDisclaimer: wire.cost_disclaimer,
  };
};
