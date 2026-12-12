/**
 * Search over the static demo corpus that ships with the GitHub Pages build.
 *
 * Not a mock: structural similarity here is a real Morgan/Tanimoto computation,
 * with the corpus fingerprinted offline by `export_demo_fingerprints.py` and
 * the query fingerprinted in the browser by RDKit's WASM build. Radius and bit
 * count match `chem.py`, so a score shown here is the score the FastAPI
 * `/search` endpoint would return for the same pair.
 *
 * What is still static rather than computed: property values (read from the
 * export, not recalculated) and the post-processing block, which the Python
 * `DrugPostProcessor` produces from data the static build does not carry.
 */
import type {
  SearchRequest,
  NamedSearchRequest,
  SearchResponse,
  ResolveRequest,
  ResolveResponse,
  PropertyCalculationRequest,
  CalculatedProperties,
  Compound,
  PostProcessingResult,
  PropertyFilters,
} from '../../types/api';
import { smilesProblem } from '../search/smiles';
import { filterProblem } from '../search/propertyFilters';
import { readSnapshotJson } from './release.ts';
import { InvalidSmilesError, rdkitService } from '../rdkit/rdkitService';
import {
  loadFingerprintCorpus,
  scoreCorpus,
  type FingerprintCorpus,
} from '../search/fingerprintStore';
import { butinaCluster, similarityMatrix } from '../search/chemicalSpace';

/**
 * Tanimoto floor for a compound to appear in results.
 *
 * The previous value of 0.7 was calibrated against a bigram score that ranged
 * 0.35-0.9 and had nothing to do with chemistry. Against real Morgan/Tanimoto
 * over this 5,000-compound corpus, 0.7 returns 0-3 neighbours -- aspirin gets
 * none at all -- because 0.7 is the conventional cutoff for "highly similar",
 * not for "worth showing". 0.4 returns 6-25, which is a ranked list a user can
 * actually read.
 */
export const DEFAULT_SIMILARITY_THRESHOLD = 0.4;

type StaticCompoundRecord = Omit<Compound, 'similarity'>;

/**
 * Wire format of compounds.json.
 *
 * Short keys, the same trade substitutability.json makes: across ~85,000
 * records the long field names alone would be roughly 10 MB of the payload.
 * They are expanded here, at the parse boundary, so nothing downstream sees
 * them. `select_demo_compounds.py` writes the mapping into metadata.json as
 * `field_names` for anyone reading the file directly.
 */
interface WireCompound {
  id: string; n: string | null; s: string;
}

/**
 * Wire format of descriptors.json.
 *
 * Row-aligned with compounds.json rather than keyed by id: `rows[i]` describes
 * `compounds[i]`. Repeating nine key names across 84,818 records would cost
 * 0.26 MB gzipped to say nothing, and an id per row another 0.9 MB.
 */
interface WireDescriptors {
  fields: string[];
  rows: (number | null)[][];
}

const expandCompound = (c: WireCompound): StaticCompoundRecord => ({
  chembl_id: c.id,
  pref_name: c.n,
  smiles: c.s,
  // Descriptors arrive separately and are merged in by `loadDescriptors`.
  molecular_weight: null,
  logp: null,
  polar_surface_area: null,
  h_bond_donors: null,
  h_bond_acceptors: null,
  rotatable_bonds: null,
  aromatic_rings: null,
  heavy_atoms: null,
  cns_mpo: null,
});

/** Wire key -> the field it becomes on a Compound. */
const DESCRIPTOR_FIELDS: Record<string, keyof StaticCompoundRecord> = {
  mw: 'molecular_weight',
  lp: 'logp',
  psa: 'polar_surface_area',
  hbd: 'h_bond_donors',
  hba: 'h_bond_acceptors',
  rtb: 'rotatable_bonds',
  ar: 'aromatic_rings',
  ha: 'heavy_atoms',
  cns: 'cns_mpo',
};

/**
 * The corpus plus the indices every lookup needs.
 *
 * Built in the single pass that already expands the wire records, because the
 * alternative is scanning all of it per query. At 5,000 compounds a linear scan
 * cost about 7 ms and nobody noticed; at 84,818 it measured 92-115 ms, and
 * `resolveName` ran three of them, so a search for a name the corpus does not
 * hold spent roughly 460 ms normalising strings — more than the 194 ms the
 * actual similarity scan takes.
 *
 * `normalizedNames` exists for the one lookup a Map cannot serve, the substring
 * fallback: the comparison is cheap, it was re-normalising 84,818 strings on
 * every call that made it expensive.
 */
interface CompoundCorpus {
  records: StaticCompoundRecord[];
  byName: Map<string, number | number[]>;
  byId: Map<string, number>;
  bySmiles: Map<string, number>;
  normalizedNames: string[];
}

let compoundsCache: CompoundCorpus | null = null;
let corpusInFlight: Promise<CompoundCorpus> | null = null;
let descriptorsLoaded = false;
let descriptorsInFlight: Promise<void> | null = null;

// Vite injects import.meta.env at build time; under Jest it is undefined, so
// fall back to the site root rather than throwing on a property of undefined.
const baseUrl = (): string => import.meta.env?.BASE_URL ?? '/';

const dataUrl = () => `${baseUrl()}data/compounds.json`;

const normalize = (value: string): string =>
  value.trim().toLowerCase().replace(/\s+/g, ' ');

const normalizeSmiles = (value: string): string =>
  value.trim(); // In SMILES, c is aromatic carbon and C is aliphatic.

export class AmbiguousCompoundName extends Error {
  readonly choices: ResolveResponse[];

  constructor(choices: ResolveResponse[], partial = false) {
    super(partial ? 'Select a matching compound or enter a complete name or ChEMBL ID.'
      : 'Multiple compounds match this name. Select a ChEMBL ID or refine your search.');
    this.choices = choices;
  }
}

type Synonyms = Record<string, string[]>;
let synonymRequest: Promise<Synonyms> | undefined;
declare const __COMPOUNDS_SHA__: string;

const loadSynonyms = async () => {
  if (!synonymRequest) {
    synonymRequest = fetch(baseUrl() + 'data/synonyms.json', { cache: 'no-cache' }).then(async response => {
      if (!response.ok) throw new Error('ChEMBL synonyms are unavailable. Retry or use a ChEMBL ID.');
      const data = await readSnapshotJson<{ aliases: Synonyms; compounds_sha256?: string }>(
        'synonyms.json', response,
      );
      if (!data.aliases || (typeof __COMPOUNDS_SHA__ !== 'undefined' && data.compounds_sha256 !== __COMPOUNDS_SHA__)) {
        throw new Error('Compound names are from a different release. Refresh to retry.');
      }
      return data.aliases;
    }).catch(error => {
      synonymRequest = undefined;
      throw error;
    });
  }
  return synonymRequest;
};

const loadCompounds = async (): Promise<CompoundCorpus> => {
  if (compoundsCache) return compoundsCache;
  if (!corpusInFlight) corpusInFlight = fetchCompounds().finally(() => { corpusInFlight = null; });
  return corpusInFlight;
};

const fetchCompounds = async (): Promise<CompoundCorpus> => {
  const response = await fetch(dataUrl(), { cache: 'no-cache' });
  if (!response.ok) {
    throw new Error(`Could not load static compound data (${response.status})`);
  }

  const wire = await readSnapshotJson<WireCompound[]>('compounds.json', response);
  const records: StaticCompoundRecord[] = new Array(wire.length);
  const byName = new Map<string, number | number[]>();
  const byId = new Map<string, number>();
  const bySmiles = new Map<string, number>();
  const normalizedNames: string[] = new Array(wire.length);

  for (let i = 0; i < wire.length; i += 1) {
    records[i] = expandCompound(wire[i]);

    const name = normalize(wire[i].n || '');
    normalizedNames[i] = name;
    // Most names identify a single row. Keep every colliding row without
    // allocating a separate array for each unique name in the corpus.
    if (name) {
      const old = byName.get(name);
      if (old === undefined) byName.set(name, i);
      else if (typeof old === 'number') byName.set(name, [old, i]);
      else old.push(i);
    }

    const id = normalize(wire[i].id);
    if (!id || byId.has(id)) throw new Error('Missing or duplicate ChEMBL identifier.');
    byId.set(id, i);

    const smiles = normalizeSmiles(wire[i].s);
    if (smiles && !bySmiles.has(smiles)) bySmiles.set(smiles, i);
  }

  compoundsCache = { records, byName, byId, bySmiles, normalizedNames };
  return compoundsCache;
};

/**
 * Merge the RDKit descriptors into the corpus already in memory.
 *
 * They live in their own file because they are 43% of what compounds.json used
 * to weigh — 1.0 MB gzipped of 3.6 — and the search path never reads one. A
 * first search downloads 5.65 MB instead of 7.18 MB, and this arrives later,
 * only for the things that actually need it: the property filters, the
 * Analytics charts and the details dialog.
 *
 * Merging in place rather than returning a second structure means every search
 * after the load carries descriptors without any caller knowing there were two
 * files.
 */
export const loadDescriptors = async (): Promise<void> => {
  if (descriptorsLoaded) return;
  if (descriptorsInFlight) return descriptorsInFlight;

  descriptorsInFlight = (async () => {
    const corpus = await loadCompounds();
    const response = await fetch(`${baseUrl()}data/descriptors.json`, { cache: 'no-cache' });
    if (!response.ok) {
      throw new Error(`Could not load descriptors (${response.status})`);
    }
    const payload = await readSnapshotJson<WireDescriptors>('descriptors.json', response);

    if (payload.rows.length !== corpus.records.length) {
      // Row alignment is the whole contract between the two files. A mismatch
      // would silently describe every compound with another compound's
      // properties, so refuse rather than merge.
      throw new Error(
        `descriptors.json has ${payload.rows.length} rows but compounds.json ` +
          `has ${corpus.records.length} records; regenerate both with ` +
          '`python select_demo_compounds.py`'
      );
    }

    const targets = payload.fields.map(f => DESCRIPTOR_FIELDS[f]);
    for (let i = 0; i < payload.rows.length; i += 1) {
      const row = payload.rows[i];
      const record = corpus.records[i] as unknown as Record<string, unknown>;
      for (let f = 0; f < targets.length; f += 1) {
        const field = targets[f];
        if (field) record[field] = row[f] ?? null;
      }
    }
    descriptorsLoaded = true;
  })();

  try {
    await descriptorsInFlight;
  } finally {
    descriptorsInFlight = null;
  }
};

/** Search results are snapshots; enrich existing results after the deferred load. */
export const withLoadedDescriptors = (compounds: Compound[]): Compound[] => {
  if (!descriptorsLoaded || !compoundsCache) return compounds;
  const { byId, records } = compoundsCache;
  return compounds.map(compound => {
    const row = byId.get(normalize(compound.chembl_id));
    const record = row === undefined ? undefined : records[row];
    if (!record) return compound;
    const enriched = { ...compound };
    for (const key of Object.values(DESCRIPTOR_FIELDS)) {
      Object.assign(enriched, { [key]: record[key] });
    }
    return enriched;
  });
};

/** Whether descriptors are already in memory. */
export const hasDescriptors = (): boolean => descriptorsLoaded;

/** Exposed for tests; resets the module-level corpus, like its siblings. */
export const __resetCompoundsCache = (): void => {
  compoundsCache = null;
  corpusInFlight = null;
  descriptorsLoaded = false;
  descriptorsInFlight = null;
  synonymRequest = undefined;
};

/**
 * Whether any property filter is actually set.
 *
 * A filter compares against a descriptor, and an unloaded descriptor is null,
 * which `filterRejection` treats as "cannot judge, so keep". Searching with
 * filters before the descriptors arrive would therefore return everything and
 * report that nothing was filtered — wrong, and quietly so. The search awaits
 * the descriptors when this is true and skips the wait when it is not.
 */
const hasActiveFilter = (filters?: PropertyFilters): boolean =>
  Boolean(filters) &&
  Object.values(filters as Record<string, unknown>)
    .some(v => v !== undefined && v !== null && v !== '');

/**
 * Resolve a query to a Morgan fingerprint of the corpus's geometry.
 *
 * The corpus already holds a fingerprint for every compound in it, so a query
 * that names one of them needs no RDKit at all — which matters because the WASM
 * build is 2.08 MB over the wire and used to sit on the critical path of every
 * search, including every search by name. Names always resolve into the corpus
 * (`resolveName` searches nothing else), so that entire class of query now
 * returns results without waiting for it.
 *
 * RDKit is still loaded for an off-corpus structure, and still loaded by
 * MoleculeViewer to draw the results — but after they render, not before.
 *
 * What is *not* done is scoring the query text itself: the old bigram fallback
 * made "invalid input" indistinguishable from "weakly similar molecule", and
 * both came back with a plausible-looking number.
 */
const queryFingerprint = async (
  query: string | ResolveResponse,
  fingerprints: FingerprintCorpus,
  compounds: CompoundCorpus,
  structureOnly: boolean,
): Promise<{ fingerprint: Uint8Array; recordId?: string }> => {
  const { radius, nBits, bytesPerRecord } = fingerprints.geometry;
  const at = (row: number) =>
    fingerprints.bits.subarray(row * bytesPerRecord, (row + 1) * bytesPerRecord);
  const byRecord = (resolved: ResolveResponse) => {
    const row = compounds.byId.get(normalize(resolved.chembl_id));
    if (row === undefined) throw new Error('The selected ChEMBL ID is missing from the corpus.');
    return { fingerprint: at(row), recordId: resolved.chembl_id };
  };
  if (typeof query !== 'string') return byRecord(query);
  const row = compounds.bySmiles.get(normalizeSmiles(query));
  if (row !== undefined) return { fingerprint: at(row) };
  // The legacy API also accepts a name in the SMILES field. The explicit
  // structure input on the website never falls back to name matching.
  const name = normalize(query);
  if (!structureOnly && (compounds.byName.has(name) || compounds.byId.has(name))) {
    return byRecord(await StaticSearchApi.resolveName({ name: query }));
  }
  try {
    return { fingerprint: await rdkitService.getMorganFingerprint(query, { radius, nBits }) };
  } catch (error) {
    if (structureOnly || !(error instanceof InvalidSmilesError)) throw error;
    return byRecord(await StaticSearchApi.resolveName({ name: query }));
  }
};

/** Result of one corpus scan, before thresholding. */
interface ScoredCorpus {
  compounds: StaticCompoundRecord[];
  scores: Float64Array;
  recordId?: string;
  corpus: FingerprintCorpus;
}

const loadAlignedCorpus = async () => {
  const [compounds, fingerprints] = await Promise.all([
    loadCompounds(),
    loadFingerprintCorpus(),
  ]);

  if (compounds.records.length !== fingerprints.geometry.records) {
    // Row i of the blob is compound i; a mismatch means the two files were
    // regenerated apart and every score past the divergence is wrong.
    throw new Error(
      `compounds.json has ${compounds.records.length} records but ` +
        `fingerprints.bin has ${fingerprints.geometry.records} — regenerate ` +
        'both with `python export_demo_fingerprints.py`'
    );
  }

  return { compounds, fingerprints };
};

/** Resolve filtered results by stable ID before selecting packed fingerprint rows. */
export const fingerprintsForResults = async (results: Compound[]) => {
  const { compounds, fingerprints } = await loadAlignedCorpus();
  const { bytesPerRecord } = fingerprints.geometry;
  return results.map(({ chembl_id, smiles }) => {
    const row = compounds.byId.get(normalize(chembl_id));
    if (row === undefined || compounds.records[row].smiles !== smiles) {
      throw new Error('The selected structure does not match the fingerprint data. Refresh the page.');
    }
    const start = row * bytesPerRecord;
    return fingerprints.bits.subarray(start, start + bytesPerRecord);
  });
};

const scoreAgainstCorpus = async (query: string | ResolveResponse, structureOnly = false): Promise<ScoredCorpus> => {
  const { compounds, fingerprints } = await loadAlignedCorpus();
  const { fingerprint, recordId } = await queryFingerprint(query, fingerprints, compounds, structureOnly);
  return {
    compounds: compounds.records,
    scores: scoreCorpus(fingerprints, fingerprint),
    recordId,
    corpus: fingerprints,
  };
};


/**
 * Why a property filter excluded a compound, or null when it passed.
 *
 * Returns the reason rather than a boolean so `filtered_out` can say what
 * happened. It used to be hard-coded to an empty array, which meant the results
 * page reported that nothing had been filtered even when the filters had just
 * removed half the hits.
 */
const filterRejection = (
  compound: Compound,
  filters?: PropertyFilters
): string | null => {
  if (!filters) return null;

  const checks: {
    label: string;
    value: number | null | undefined;
    min?: number;
    max?: number;
  }[] = [
    { label: 'molecular weight', value: compound.molecular_weight, min: filters.molWeightMin, max: filters.molWeightMax },
    { label: 'LogP', value: compound.logp, min: filters.logpMin, max: filters.logpMax },
    { label: 'H-bond donors', value: compound.h_bond_donors, min: filters.hbdMin, max: filters.hbdMax },
    { label: 'H-bond acceptors', value: compound.h_bond_acceptors, min: filters.hbaMin, max: filters.hbaMax },
    { label: 'polar surface area', value: compound.polar_surface_area, min: filters.psaMin, max: filters.psaMax },
    { label: 'rotatable bonds', value: compound.rotatable_bonds, min: filters.rtbMin, max: filters.rtbMax },
  ];

  for (const { label, value, min, max } of checks) {
    // A property the export does not carry cannot exclude anything; filtering
    // on absence would silently drop compounds for having no data.
    if (value == null) continue;
    if (min != null && value < min) return `${label} ${value} is below the ${min} minimum`;
    if (max != null && value > max) return `${label} ${value} is above the ${max} maximum`;
  }
  return null;
};

/**
 * Tanimoto floor for two results to share a Butina cluster. Matches
 * `ClusteringVisualization`, so the clusters quoted here and the ones drawn on
 * the Analytics tab are the same clusters.
 */
const POST_PROCESSING_CLUSTER_CUTOFF = 0.6;

/**
 * The post-processing block, computed from the result set.
 *
 * The previous version reported a single cluster containing whichever ten
 * compounds happened to rank highest, tagged with a `similarity_threshold` of
 * 0.7 that no longer matched the search, an always-empty `filtered_out`, and
 * five "recommendations" carrying a fixed sentence. It described the shape of
 * the FastAPI response without computing any of it.
 *
 * Clusters are now real Taylor-Butina over the corpus fingerprints, and a
 * recommendation is a cluster representative — the densest member of each
 * cluster — which is a defensible thing to suggest looking at, because it means
 * "one option per distinct scaffold in these results" rather than "the top of a
 * list you can already see".
 */
const buildPostProcessing = (
  page: { compound: Compound; row: number }[],
  corpus: FingerprintCorpus,
  filteredOut: PostProcessingResult['filtered_out']
): PostProcessingResult => {
  const { bytesPerRecord } = corpus.geometry;
  const fingerprints = page.map(entry =>
    corpus.bits.subarray(entry.row * bytesPerRecord, (entry.row + 1) * bytesPerRecord)
  );

  const n = page.length;
  const similarity = similarityMatrix(fingerprints);
  const assignment = butinaCluster(similarity, n, POST_PROCESSING_CLUSTER_CUTOFF);

  const members = new Map<number, number[]>();
  assignment.forEach((cluster, index) => {
    members.set(cluster, [...(members.get(cluster) ?? []), index]);
  });

  /** The member with the highest total similarity to the rest of its cluster. */
  const representative = (indices: number[]): number =>
    indices.reduce((best, index) => {
      const weight = (i: number) =>
        indices.reduce((sum, j) => sum + similarity[i * n + j], 0);
      return weight(index) > weight(best) ? index : best;
    }, indices[0]);

  const clusters = [...members.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0] - b[0])
    .map(([cluster_id, indices]) => ({
      cluster_id,
      centroid: page[representative(indices)].compound.chembl_id,
      members: indices.map(index => page[index].compound.chembl_id),
      similarity_threshold: POST_PROCESSING_CLUSTER_CUTOFF,
    }));

  return {
    ranked_candidates: page.slice(0, 20).map(entry => ({ ...entry.compound })),
    filtered_out: filteredOut,
    clusters,
    recommendations: clusters.slice(0, 5).map(cluster => ({
      chembl_id: cluster.centroid,
      reason:
        cluster.members.length === 1
          ? 'Only member of its structural cluster — a scaffold nothing else here shares'
          : `Most representative of a ${cluster.members.length}-compound cluster at Tanimoto ≥ ${POST_PROCESSING_CLUSTER_CUTOFF}`,
      score:
        page.find(entry => entry.compound.chembl_id === cluster.centroid)!.compound
          .similarity,
    })),
  };
};

const toProperties = (compound: StaticCompoundRecord): CalculatedProperties => ({
  mw: compound.molecular_weight ?? null,
  logp: compound.logp ?? null,
  hbd: compound.h_bond_donors ?? null,
  hba: compound.h_bond_acceptors ?? null,
  psa: compound.polar_surface_area ?? null,
  rtb: compound.rotatable_bonds ?? null,
  heavy_atoms: compound.heavy_atoms ?? null,
  aromatic_rings: compound.aromatic_rings ?? null,
});

export class StaticSearchApi {
  /**
   * Structural similarity search: real Morgan/Tanimoto over the demo corpus.
   *
   * Every compound is scored, then thresholded. Scoring the whole corpus even
   * when few results survive is what lets an empty result set say how close the
   * nearest miss was, which is the difference between "nothing matched" and
   * "nothing matched, the best was 0.31, try lowering the threshold".
   */
  static async search(request: SearchRequest | NamedSearchRequest): Promise<SearchResponse> {
    const problem = filterProblem(request.filters);
    if (problem) throw new RangeError(problem);
    const threshold = request.threshold ?? DEFAULT_SIMILARITY_THRESHOLD;
    const maxResults = request.max_results ?? 50;
    const text = ('name' in request ? request.name : request.smiles).trim();
    if (!text) throw new RangeError('Enter a SMILES string or compound name.');
    const invalidStructure = 'structureOnly' in request && request.structureOnly && smilesProblem(text);
    if (invalidStructure) throw new RangeError(invalidStructure);
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
      throw new RangeError('The similarity threshold must be between 0 and 1.');
    }
    if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 1000) {
      throw new RangeError('The result limit must be a whole number from 1 to 1,000.');
    }
    if (request.metric !== undefined && request.metric !== 'tanimoto') {
      throw new RangeError('This site supports only Tanimoto similarity.');
    }

    const query = 'name' in request ? await StaticSearchApi.resolveName({ name: text }) : text;
    // A filter compares against a descriptor, and descriptors now arrive in
    // their own file. Without this the filters would see null everywhere,
    // keep every compound, and report that nothing had been filtered.
    if (hasActiveFilter(request.filters)) await loadDescriptors();

    const { compounds, scores, corpus, recordId } = await scoreAgainstCorpus(
      query, 'structureOnly' in request && request.structureOnly
    );

    let bestSimilarity = 0;
    const kept: { compound: Compound; row: number }[] = [];
    const filteredOut: PostProcessingResult['filtered_out'] = [];

    for (let i = 0; i < compounds.length; i += 1) {
      const similarity = scores[i];
      if (similarity > bestSimilarity) {
        bestSimilarity = similarity;
      }
      if (similarity < threshold) continue;

      const compound: Compound = { ...compounds[i], similarity };
      const rejection = filterRejection(compound, request.filters);
      if (rejection) {
        filteredOut.push({
          chembl_id: compound.chembl_id,
          smiles: compound.smiles,
          reason: rejection,
        });
        continue;
      }
      if (recordId === compound.chembl_id) compound.query_match = 'record';
      else if (!recordId && compound.smiles === text) compound.query_match = 'smiles';
      kept.push({ compound, row: i });
    }

    kept.sort(
      (left, right) =>
        right.compound.similarity - left.compound.similarity ||
        Number(Boolean(right.compound.query_match)) - Number(Boolean(left.compound.query_match)) ||
        left.compound.chembl_id.localeCompare(right.compound.chembl_id)
    );
    const page = kept.slice(0, maxResults);
    const results = page.map(entry => entry.compound);

    return {
      count: results.length,
      results,
      best_similarity: bestSimilarity,
      threshold,
      post_processed: request.enable_post_processing
        ? buildPostProcessing(page, corpus, filteredOut)
        : undefined,
    };
  }

  /**
   * ChemBERTa embedding search — not available in the static build.
   *
   * The backend `/search_ai` endpoint is real, but it needs a 315 MB torch
   * model and precomputed embeddings, neither of which ships to GitHub Pages.
   * The previous implementation returned Tanimoto-shaped numbers produced by
   * adding a flat 0.08 to a string-similarity score, which is not an embedding
   * search by any reading. Saying so is the only honest option left.
   */
  static async searchAI(): Promise<SearchResponse> {
    throw new Error(
      'AI (ChemBERTa) search is not available in the static build: it needs the ' +
        'FastAPI backend and precomputed embeddings. Structural similarity search ' +
        'runs fully in the browser.'
    );
  }

  static async resolveName(request: ResolveRequest): Promise<ResolveResponse> {
    const name = normalize(request.name);
    if (!name) throw new Error('Enter a chemical name or ChEMBL ID.');
    const [corpus, aliases] = await Promise.all([
      loadCompounds(), /^chembl\d+$/.test(name) ? Promise.resolve<Synonyms>({}) : loadSynonyms(),
    ]);
    const asChoice = (row: number): ResolveResponse => {
      const m = corpus.records[row];
      return { name: m.pref_name || m.chembl_id, smiles: m.smiles, chembl_id: m.chembl_id };
    };
    const id = corpus.byId.get(name);
    if (id !== undefined) return asChoice(id);
    const ids = Object.hasOwn(aliases, name) ? aliases[name] : [];
    const rows = new Set<number>();
    for (const chembl of ids) {
      const row = corpus.byId.get(normalize(chembl));
      if (row === undefined) throw new Error('A ChEMBL synonym points outside the current corpus.');
      rows.add(row);
    }
    const exact = corpus.byName.get(name);
    if (Array.isArray(exact)) exact.forEach(row => rows.add(row));
    else if (exact !== undefined) rows.add(exact);
    if (rows.size === 1) return asChoice([...rows][0]);
    if (rows.size > 1) throw new AmbiguousCompoundName([...rows].map(asChoice));
    // A fragment is useful for discovery, but never identifies a molecule by itself.
    for (let i = 0; i < corpus.normalizedNames.length && rows.size < 6; i++) {
      if (corpus.normalizedNames[i].includes(name)) rows.add(i);
    }
    if (rows.size) throw new AmbiguousCompoundName([...rows].map(asChoice), rows.size === 1);
    throw new Error(`Could not resolve chemical name from static data: ${request.name}`);
  }

  static async calculateProperties(request: PropertyCalculationRequest): Promise<CalculatedProperties> {
    const corpus = await loadCompounds();
    // Was a linear find over every record; the index answers it outright.
    const row = corpus.bySmiles.get(normalizeSmiles(request.smiles));
    const compound = row === undefined ? undefined : corpus.records[row];

    if (compound) {
      await loadDescriptors();
      return toProperties(compound);
    }

    // Off-corpus structure: compute it rather than extrapolating from the
    // string length, which is what this used to do (mw = 150 + 2 * length).
    const molecule = await rdkitService.getMolecule(request.smiles);
    try {
      const properties = rdkitService.getProperties(molecule);
      return {
        mw: properties.molecularWeight,
        logp: properties.logP,
        hbd: properties.hBondDonors,
        hba: properties.hBondAcceptors,
        psa: properties.polarSurfaceArea,
        rtb: properties.rotatableBonds,
        heavy_atoms: properties.heavyAtoms,
        aromatic_rings: properties.aromaticRingCount,
      };
    } finally {
      molecule.delete();
    }
  }

  static async getFilterableProperties(): Promise<string[]> {

    return [
      'molecular_weight',
      'logp',
      'h_bond_donors',
      'h_bond_acceptors',
      'polar_surface_area',
      'rotatable_bonds',
      'aromatic_rings',
    ];
  }

  static async visualizeMolecule(smiles: string): Promise<string> {

    const molecule = await rdkitService.getMolecule(smiles);
    try {
      return rdkitService.getSVG(molecule, { width: 250, height: 200 });
    } finally {
      molecule.delete();
    }
  }

  static async healthCheck(): Promise<{ status: string }> {

    return {
      status: 'healthy',
    };
  }
}
