# Chemical Similarity Search

The [published website](https://cccccjin.github.io/Affordable-Drug-Alternatives/) runs in the browser from files in [frontend/](frontend/README.md). Use the Python pipeline below to rebuild its FDA, CMS, RxNav and ChEMBL data. The site does not call the local FastAPI prototype or run model inference.

> **Local API limitation**
>
> The separate [`/search` prototype](main.py) can replace a ChEMBL ID with a preferred name. Its optional post-processing supplies fixed example values for cost, CNS MPO and toxicity, and reuses a fingerprint score for the embedding field. Those values and any derived rankings lack a measured basis. Keep them out of evidence, treatment and cost comparisons. The request's `filters` object is not applied by that route. Use the [website](frontend/README.md) for the verified workflows.

## Regulatory data release

The committed files under `frontend/public/data/` suffice for the website and clean-checkout tests. Refresh the FDA, CMS and RxNav extracts together. A full refresh also needs the original ChEMBL export at `../chembl_export.csv` for the ingredient-to-structure mapping. Use Python 3.11+ with RDKit. Keep the downloaded source files and local databases in the ignored `subst_data/cache/` directory.

```sh
# From Changjin/
python refresh_extracts.py
python check_data_freshness.py
python price_compare.py biologic-sanity
python substitutability.py coverage
python -m pytest tests/ -q
```

The refresh builds a temporary database and audits product IDs, packages, units and source versions before replacing the working files. A concurrent refresh cannot take over the same cache. If a write fails, the publisher restores the previous files. The separate RxNorm adjudicator and ATC release caches serve different queries.

- For an offline replay, run `python refresh_extracts.py --offline` against the cache or pass a source directory after `--offline`. Keep the original file timestamps. Include `orangebook/EOBZIP.zip`, its matching `products.txt`, `patent.txt` and `exclusivity.txt`, the cumulative Purple Book file, the full openFDA NDC directory, the NADAC CSV and `rxnav_atc.sqlite`. A small local database built from only some sources cannot serve as a complete release.
- Review every source at 60 days. The freshness check fails at 90 days. Monthly Purple Book files use the first day of the stated month as a conservative date. A newer export date leaves these ages unchanged. Keep all three regulatory JSON files together. Their snapshot binds the source versions, data, lookup indexes and rule text. Identical reruns can retain an ID across dates, so the check also verifies one generation date.
- The three `price_compare.py export*` commands rebuild the linked release from cache. `python price_compare.py sanity` refreshes a separate panel of named RxCUI checks and may contact RxNav. Preserve evaluation manifests to compare releases.
- With an unchanged structural corpus, `python select_demo_compounds.py --synonyms-only` refreshes aliases. For a new corpus, regenerate compounds, descriptors and aliases with `python select_demo_compounds.py` and then run `python export_demo_fingerprints.py`. Keep the matching metadata with the files and verify the frontend build before deployment.

### Independent verification

Run these checks from the repository root. RDKit 2025.03.5 reproduced all fingerprints and descriptor rows from the committed corpus. The [structural metadata](frontend/public/data/metadata.json) records the file hashes. The regulatory replay requires the trusted local evaluation caches and frozen labels. Passing `--report NEW_FILE.md` creates a new report. An existing report cannot be overwritten by the replay.

```sh
python docs/research/replay-structure-checks.py --source chembl_export.csv
python docs/research/replay-regulatory-checks.py
node docs/research/verify-static-snapshot.mjs
```

The last script uses Node 25.2.1 to import TypeScript directly. It checks the committed files through the browser's lookup and comparison functions. See the [current results](../docs/research/2026-12-12-quality.md), [label-level report](../docs/research/2026-12-12-regression.md), [ingredient and ATC decision](../docs/adr/0004-atc-product-identity.md) and [ambiguous product decision](../docs/adr/0005-orange-book-product-ambiguity.md). A local rebuild leaves the public site unchanged.

## Core Technology Stack

* **Web Framework**: [FastAPI](https://fastapi.tiangolo.com/) - For building high-performance, easy-to-use APIs.
* **Database**: [DuckDB](https://duckdb.org/) - A fast, in-process analytical database, perfect for handling and querying the data in this project.
* **Cheminformatics**: [RDKit](https://www.rdkit.org/) - The industry-standard open-source cheminformatics toolkit for processing molecules, calculating fingerprints, and similarity.
* **Embeddings (optional)**: [Transformers](https://huggingface.co/docs/transformers) + [PyTorch](https://pytorch.org/) using `seyonec/ChemBERTa-zinc-base-v1` to compute learned molecular embeddings. Embeddings are precomputed into DuckDB (`chemberta_embeddings` table) for fast AI search.
* **Data Validation**: [Pydantic](https://docs.pydantic.dev/) - Used to define clear, robust data models and handle data validation and documentation automatically.

## Project Structure

The project's code structure follows the principle of separation of concerns, organizing different functionalities into independent modules.

| File/Directory                 | Description                                                     |
|--------------------------------|-----------------------------------------------------------------|
| `main.py`                       | FastAPI app with all API routes                                 |
| `models.py`                     | Pydantic models (Search/Resolve/Properties/Embed)               |
| `chem.py`                        | RDKit utilities (fingerprints, properties)                       |
| `db.py`                          | DuckDB connection helper (`chembl_35/chembl_35.duckdb`)         |
| `post_processing.py`             | Advanced ranking/filtering/Butina clustering                     |
| `chemberta_service.py`           | ChemBERTa embeddings + AI similarity search (DuckDB-backed)     |
| `preprocess_database.py`         | Compute Morgan fingerprints and fill `fingerprint_bin`           |
| `preprocess_properties.py`       | Compute RDKit descriptors into `rdkit_metrics` + `compound_full` |
| `preprocess_chemberta.py`        | Precompute ChemBERTa embeddings into `chemberta_embeddings`      |
| `preprocess_inn.py`              | Extract INN synonyms to DuckDB `inn_list`                        |
| `database_schema.py`             | Export DB schema to `chembl35_schema_with_desc.xlsx`             |
| `fingerprint_index.py`           | In-memory fingerprint index; the scan `/search` runs against    |
| `verify_fingerprints.py`         | Gate for the hex→binary migration (bit, score and rank identity)|
| `refresh_extracts.py`            | Refresh and validate the three linked static data files         |
| `check_data_freshness.py`        | Ages the FDA/CMS extracts; used by CI                            |
| `select_demo_compounds.py`       | Choose the compounds the static frontend ships                   |
| `export_demo_fingerprints.py`    | Write `fingerprints.bin` for in-browser similarity               |
| `subst_data/`                    | FDA Orange/Purple Book + CMS NADAC ingest, grading and export     |
| `subst_data/export_biologics.py` | Purple Book families → `biologics.json`                          |
| `subst_data/biologic_sanity.py`  | Plumbing check for the biologic layer                            |
| `price_compare.py`               | CLI entry point for the `subst_data` pipeline                    |
| `frontend/`                      | React SPA — the deployed product (see `frontend/README.md`)      |
| `Dockerfile`, `requirements-api.txt` | Container for the API (built and tested; not deployed)       |
| `chembl_35/chembl_35.duckdb`     | DuckDB database file (ChEMBL snapshot with augments) — gitignored|
| `requirements.txt`, `environment.yml` | Python deps (RDKit via Conda env)                           |

## Setup and Run

### Prerequisites
- Python 3.11 (recommended)
- Conda (recommended for RDKit installation)

### Installation

1. Clone the repository and navigate to the project directory:
   ```bash
   cd /path/to/prj.internship_202507/Changjin/
   ```

2. Create and activate environment (recommended):
   ```bash
   conda create -n chem_api_env python=3.11
   conda activate chem_api_env
   ```

   Or use the provided setup script (includes ChemBERTa dependencies):
   ```bash
   bash setup_chemberta_env.sh
   conda activate chemberta_api_env
   ```

### Running the Application

1. Start the FastAPI server:
   ```bash
   export CHEMBL_DUCKDB_PATH=/chembl_35/chembl_35.duckdb          
python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
   ```

2. Access the application:
   - Web Interface: http://127.0.0.1:8000/
   - Interactive API Docs: http://127.0.0.1:8000/docs
   - Alternative API Docs: http://127.0.0.1:8000/redoc

3. Frontend
   ```bash
   cd frontend
   npm run dev
   ```
   
4. Access the frontend at http://localhost:5173



## Database: using and preparing data

Primary database file: `chembl_35/chembl_35.duckdb`.
Key tables/views expected by the app:
- `compound_structures` (must include `canonical_smiles`, and precomputed `fingerprint_bin`; the legacy `fingerprint_hex` is still read if `fingerprint_bin` is absent)
- `molecule_dictionary` (for `chembl_id`)
- `compound_properties` (for MW/logP/HBD/HBA/PSA/RTB, etc.)
- `rdkit_metrics` (optional, created by preprocessing) and view `compound_full`
- `chemberta_embeddings` (optional, for AI search)
- `inn_list` (optional, INN synonyms)

Prepare/augment database with provided scripts (resume-safe):
- Compute Morgan fingerprints (hex) into `compound_structures`:
  ```bash
  python preprocess_database.py
  ```
- Compute RDKit descriptors into `rdkit_metrics` and build view `compound_full`:
  ```bash
  python preprocess_properties.py
  ```
- Precompute ChemBERTa embeddings (into `chemberta_embeddings`):
  ```bash
  python preprocess_chemberta.py
  ```
- Import INN synonyms from ChEMBL SQLite into DuckDB:
  ```bash
  python preprocess_inn.py
  ```
- Export database schema to Excel for reference:
  ```bash
  python database_schema.py
  ```

## API Endpoints

All request/response models are defined in `models.py`. Below are concise specs and examples.

### GET `/`
- Service index: links to `/docs`, `/health` and the deployed frontend. This
  used to serve an `index.html` that no longer exists, and answered 500.

### GET `/health`
- Health check. Returns `{ "status": "ok" }`.

### GET `/properties`
- Returns list of filterable property keys.
- Example response:
  ```json
  ["mw", "logp", "hbd", "hba", "psa", "rtb", "heavy_atoms", "aromatic_rings"]
  ```

### POST `/properties/calculate`
- Calculate properties for a SMILES using RDKit.
- Request (`PropertyCalculationRequest`):
  ```json
  { "smiles": "O=C(C)Oc1ccccc1C(=O)O" }
  ```
- Response (`CalculatedProperties`):
  ```json
  {
    "mw": 180.16,
    "logp": 1.19,
    "hbd": 1,
    "hba": 4,
    "psa": 63.6,
    "rtb": 3,
    "heavy_atoms": 13,
    "aromatic_rings": 1
  }
  ```
- Curl:
  ```bash
  curl -s -X POST http://127.0.0.1:8000/properties/calculate \
    -H 'Content-Type: application/json' \
    -d '{"smiles": "O=C(C)Oc1ccccc1C(=O)O"}'
  ```

### POST `/resolve_name`
- Resolve chemical/trade name to SMILES via ChEMBL webresource client.
- Request (`ResolveRequest`):
  ```json
  { "name": "aspirin" }
  ```
- Response (`ResolveResponse`):
  ```json
  {
    "name": "aspirin",
    "smiles": "CC(=O)OC1=CC=CC=C1C(=O)O",
    "chembl_id": "CHEMBL25"
  }
  ```

### POST `/search` (local prototype)

Use the basic fingerprint search only for development. The preferred-name mapping can overwrite identifiers. The filters and post-processing have the limitations described [above](#chemical-similarity-search). To inspect the basic response without sample post-processing fields, run the following against your local server.

```bash
curl -s -X POST http://127.0.0.1:8000/search \
  -H 'Content-Type: application/json' \
  -d '{"smiles":"CC(=O)Oc1ccccc1C(=O)O","threshold":0.7,"metric":"tanimoto","enable_post_processing":false,"max_results":20}'
```

### POST `/search_ai` (AI Search — ChemBERTa)
- Compute ChemBERTa embedding for input SMILES and cosine similarity vs precomputed embeddings from `chemberta_embeddings`.
- Uses same `SearchRequest` / `SearchResponse` models (only `results` are returned, no post-processing in current implementation).
- Curl:
  ```bash
  curl -s -X POST http://127.0.0.1:8000/search_ai \
    -H 'Content-Type: application/json' \
    -d '{"smiles":"CCO","max_results":10}'
  ```

### GET `/visualize`
- Returns an SVG image for the provided SMILES (`image/svg+xml`).
- Example:
  ```
  http://127.0.0.1:8000/visualize?smiles=CCO
  ```

## Troubleshooting

- **RDKit Installation**
  - Use Conda (`environment.yml`) to install RDKit. Activate the env before running.
- **Torch/Transformers for ChemBERTa**
  - Required for `preprocess_chemberta.py` and `/search_ai`.
- **Database not found / missing columns**
  - Ensure `chembl_35/chembl_35.duckdb` exists and run preprocessing scripts to populate `fingerprint_bin`, `chemberta_embeddings`, etc.
- **ChEMBL client not installed**
  - `/resolve_name` will return 501 if `chembl_webresource_client` is unavailable.

For additional help, please check the project's issue tracker or contact the maintainers.

## License

See `LICENSE`.
