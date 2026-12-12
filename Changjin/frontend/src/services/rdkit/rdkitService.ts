// RDKit Service - loads the RDKit WASM module and renders molecules.
//
// RDKit_minimal.js does NOT expose `window.RDKit` on its own: it defines a
// factory `window.initRDKitModule()` that returns a promise resolving to the
// module. The factory must be called (and awaited) before any molecule can be
// built.
import { smilesProblem } from '../search/smiles';
import { verifyRelease } from '../api/release';

declare const __RDKIT_SCRIPT_INTEGRITY__: string;

declare global {
  interface Window {
    initRDKitModule?: (options: { wasmBinary: Uint8Array }) => Promise<RDKitInstance>;
  }
}

interface RDKitInstance {
  get_mol(smiles: string): RDKitMolecule | null;
  version?: () => string;
}

interface RDKitMolecule {
  is_valid(): boolean;
  get_svg(width: number, height: number): string;
  get_descriptors(): string;
  get_molblock(): string;
  get_morgan_fp_as_uint8array(details: string): Uint8Array;
  normalize_depiction?: (canonicalize?: number, scaleFactor?: number) => number;
  straighten_depiction?: (minimizeRotation?: boolean) => void;
  delete(): void;
}

export interface RDKitSVGOptions {
  width?: number;
  height?: number;
  bondLength?: number;
  atomColor?: string;
  bondColor?: string;
  backgroundColor?: string;
}

export interface MoleculeProperties {
  molecularWeight: number | null;
  logP: number | null;
  hBondDonors: number | null;
  hBondAcceptors: number | null;
  rotatableBonds: number | null;
  ringCount: number | null;
  aromaticRingCount: number | null;
  polarSurfaceArea: number | null;
  heavyAtoms: number | null;
}

/** Raw descriptor payload returned by JSMol.get_descriptors(). */
interface RDKitDescriptors {
  amw?: number;
  exactmw?: number;
  CrippenClogP?: number;
  lipinskiHBD?: number;
  NumHBD?: number;
  lipinskiHBA?: number;
  NumHBA?: number;
  NumRotatableBonds?: number;
  NumRings?: number;
  NumAromaticRings?: number;
  tpsa?: number;
  NumHeavyAtoms?: number;
}

/**
 * The query string is not a structure RDKit can parse.
 *
 * Distinguished from every other failure because it is the one the caller can
 * act on: a user who typed a drug name into the SMILES box can still be served
 * by resolving the name first. A load or timeout failure cannot be recovered
 * that way and must surface.
 */
export class InvalidSmilesError extends Error {
  readonly smiles: string;

  constructor(smiles: string) {
    super(`Not a valid SMILES string: ${smiles}`);
    this.name = 'InvalidSmilesError';
    this.smiles = smiles;
  }
}

// Keep the molecule renderer on the site origin, including during outages.
const scriptUrl = new URL('rdkit/RDKit_minimal.js', document.baseURI);
const wasmUrl = new URL('rdkit/RDKit_minimal.wasm', document.baseURI);
const SCRIPT_TIMEOUT_MS = 20000;
const INIT_TIMEOUT_MS = 45000;

const withTimeout = <T>(promise: Promise<T>, ms: number, message: string): Promise<T> => {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      error => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
};

class RDKitServiceImpl {
  private rdkit: RDKitInstance | null = null;
  private attempts = 0;
  private loadPromise: Promise<RDKitInstance> | null = null;

  isLoaded(): boolean {
    return this.rdkit !== null && typeof this.rdkit.get_mol === 'function';
  }

  async loadRDKit(): Promise<RDKitInstance> {
    if (this.rdkit) return this.rdkit;
    // De-duplicate concurrent callers: every MoleculeViewer on the page asks
    // for RDKit at once, but only one download/init should happen.
    if (this.loadPromise) return this.loadPromise;

    this.attempts += 1;
    this.loadPromise = this.loadLocalModule().catch(error => {
      // Allow a later retry instead of caching the rejection forever.
      this.loadPromise = null;
      throw error;
    });

    return this.loadPromise;
  }

  private async loadLocalModule(): Promise<RDKitInstance> {
    try {
      if (typeof window.initRDKitModule !== 'function') {
        await this.loadScript();
      }
      if (typeof window.initRDKitModule !== 'function') throw new Error('Missing RDKit factory.');
      const response = await fetch(wasmUrl, {
        cache: this.attempts === 1 ? 'no-cache' : 'reload',
        signal: AbortSignal.timeout(INIT_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error('Could not load RDKit WASM.');
      const wasmBinary = new Uint8Array(await response.arrayBuffer());
      // Validate before calling the factory. WebKit otherwise reports a failed
      // fetch integrity check as a page error even when the rejection is caught.
      await verifyRelease('RDKit_minimal.wasm', wasmBinary);
      const instance = await withTimeout(
        window.initRDKitModule({ wasmBinary }),
        INIT_TIMEOUT_MS,
        'RDKit took too long to initialize.'
      );
      if (!instance || typeof instance.get_mol !== 'function')
        throw new Error('Invalid RDKit module.');
      this.rdkit = instance;
      return instance;
    } catch {
      throw new Error('Cannot load RDKit from this site. Check the connection and try again.');
    }
  }

  private loadScript(): Promise<void> {
    const script = document.createElement('script');
    // After a digest mismatch a conditional request can reuse the same
    // invalid cached response on a 304. Give a manual retry a fresh URL.
    const url = new URL(scriptUrl);
    if (this.attempts > 1) url.searchParams.set('retry', String(Date.now()));
    script.src = url.href;
    script.integrity = __RDKIT_SCRIPT_INTEGRITY__;
    script.async = true;
    return withTimeout(
      new Promise<void>((resolve, reject) => {
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('Could not load the RDKit script.'));
        document.head.appendChild(script);
      }),
      SCRIPT_TIMEOUT_MS,
      'The RDKit script timed out.'
    ).finally(() => script.remove());
  }

  async getMolecule(smiles: string): Promise<RDKitMolecule> {
    if (smilesProblem(smiles) || !smiles.trim()) throw new InvalidSmilesError(smiles);
    const rdkit = this.rdkit ?? (await this.loadRDKit());

    const molecule = rdkit.get_mol(smiles.trim());
    if (!molecule) {
      throw new InvalidSmilesError(smiles);
    }
    if (typeof molecule.is_valid === 'function' && !molecule.is_valid()) {
      molecule.delete();
      throw new InvalidSmilesError(smiles);
    }
    return molecule;
  }

  getSVG(molecule: RDKitMolecule, options: RDKitSVGOptions = {}): string {
    const { width = 250, height = 200 } = options;

    // Tidy the 2D depiction so bonds are evenly scaled inside the viewport.
    try {
      molecule.normalize_depiction?.(1);
      molecule.straighten_depiction?.();
    } catch (error) {
      console.warn('Could not normalise depiction, drawing as-is:', error);
    }

    const svg = molecule.get_svg(width, height);
    if (!svg || !svg.includes('<svg')) {
      throw new Error('RDKit returned an empty drawing');
    }

    return (
      svg
        // The XML prolog is invalid inside an HTML document fragment.
        .replace(/<\?xml[^?]*\?>/, '')
        // Drop RDKit's opaque white backdrop so the card background shows
        // through. Neutralise the fill rather than deleting the element, which
        // would orphan its closing tag.
        .replace('fill:#FFFFFF', 'fill:none')
        .trim()
    );
  }

  /**
   * Morgan fingerprint of a SMILES, as packed bits.
   *
   * The corpus side of the search is fingerprinted offline by Python RDKit
   * (`export_demo_fingerprints.py`); this is the query side. Both builds emit
   * the same `BitVectToBinaryText` layout for the same molecule and the same
   * parameters, which is what lets the two halves be compared at all --
   * `tests/test_demo_fingerprints.py` pins that equality against vectors
   * captured from this WASM build.
   *
   * Geometry is passed in rather than hard-coded so it can come from the
   * export's own metadata, and a regenerated corpus cannot silently disagree
   * with the query.
   */
  async getMorganFingerprint(
    smiles: string,
    { radius, nBits }: { radius: number; nBits: number }
  ): Promise<Uint8Array> {
    const molecule = await this.getMolecule(smiles);
    try {
      return molecule.get_morgan_fp_as_uint8array(JSON.stringify({ radius, nBits }));
    } finally {
      // WASM heap allocation: not reclaimed by the JS garbage collector.
      molecule.delete();
    }
  }

  getProperties(molecule: RDKitMolecule): MoleculeProperties {
    const d = JSON.parse(molecule.get_descriptors()) as RDKitDescriptors;
    return {
      molecularWeight: d.amw ?? null,
      logP: d.CrippenClogP ?? null,
      hBondDonors: d.lipinskiHBD ?? d.NumHBD ?? null,
      hBondAcceptors: d.lipinskiHBA ?? d.NumHBA ?? null,
      rotatableBonds: d.NumRotatableBonds ?? null,
      ringCount: d.NumRings ?? null,
      aromaticRingCount: d.NumAromaticRings ?? null,
      polarSurfaceArea: d.tpsa ?? null,
      heavyAtoms: d.NumHeavyAtoms ?? null,
    };
  }

  cleanup(): void {
    this.rdkit = null;
    this.loadPromise = null;
  }
}

export const rdkitService = new RDKitServiceImpl();
