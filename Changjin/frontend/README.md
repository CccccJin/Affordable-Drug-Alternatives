# ChemSearch frontend

React/TypeScript application for structural similarity search and a separate
FDA therapeutic-equivalence lookup. The static product is deployed to
https://cccccjin.github.io/Affordable-Drug-Alternatives/ using GitHub Pages.

## Development

Use Node 20.19+ (or a supported newer Node release).

```sh
npm ci
npm run dev
```

## User flows

- Search by a ChEMBL name, synonym or case-sensitive SMILES. Ambiguous names
  require a selection. Favorites store only ChEMBL IDs on the current device.
  Structure search proposes candidates and cannot establish an FDA relationship.
- In FDA products, try `Lipitor 20 mg` or `Cialis 20 mg`. Select two application
  and product numbers to see the supporting fields, share a snapshot-specific
  link or download JSON. Old links require re-selection after the data change.
  A plain mass can use mg, g, gm, mcg, ug, µg or μg. For combinations and
  concentrations, search by name and select a specific product.
- For a biologic pair, `result.licenseRule` records the named reference finding.
  A product-level `U3` calls for a check of strength, dosage form, route or device.
  See the [presentation decision](../../docs/adr/0003-biologic-presentations.md).
- WHO ATC classes can be opened by code (for example `C10AA`) or ingredient.
  They have no cross-ingredient ranking or inferred substitution.
- Batch review accepts up to 200 distinct public product IDs, one per line,
  such as `NDA021368/003` or `BLA761201/001`. Paste them or load a single-column
  CSV/TXT file with an optional `product_id` header. Reopen a downloaded review JSON
  to inspect changes. Files are limited to 1 MB. This tab does not upload or
  persist the list. Keep patient data out of the tool. A missing record only
  describes index coverage. The JSON counts skipped rows and includes line
  numbers and reasons for the first 1,000. It omits their original text.
- Results show up to 50 matches, paginated 20 at a time. Text filtering, sorting,
  compound details and CSV/JSON export are available. Empty filters can be cleared.
- Analytics summarize the filtered result set, independently of pagination.
  The distribution selector switches between similarity and molecular weight;
  exact bin counts and percentages are available in the chart data disclosure.
  Empty bins stay visible. Missing molecular weights are excluded and counted.
- Chemical space uses MDS of Morgan/Tanimoto distances and Butina clusters.
  Select a point or a keyboard-accessible cluster button to highlight a cluster;
  selecting the same cluster button again clears the selection.
- NADAC cost plots compare products inside FDA equivalence groups, with the
  same logarithmic scale and pricing units shown on each row. NADAC describes
  pharmacy acquisition costs. Patient payments and reimbursement are outside
  the comparison. The static product has no AI search backend.

## Data

Search runs in the browser using RDKit and the precomputed ECFP4 corpus in
`public/data/compounds.json` and `fingerprints.bin`. Molecular descriptors are
loaded separately from `descriptors.json` when needed. Existing result snapshots
are enriched after that load so charts do not mistake unloaded values for missing
measurements. FDA/CMS loading and failure states are distinct from zero matches.

The app uses hash routes and relative assets to support GitHub Pages project URLs.
The [data release guide](../README.md#regulatory-data-release) covers the Python
build and validation steps. The Vite build checks the name index against the
corpus and embeds the regulatory snapshot ID. A mismatched data source is
rejected without hiding results from the other sources.

## Validation and deployment

```sh
npm test -- --runInBand
npm run lint
npm run type-check
npm run build
npm run test:e2e
```

The last command uses an installed Chrome via Playwright Core and serves the
production build on loopback. Set `CHROME_CHANNEL` for a different installed
Chromium channel. Use `SITE_URL=https://cccccjin.github.io/Affordable-Drug-Alternatives/ npm run test:e2e`
to check the same release after deployment. The browser tests are a separate
check from the GitHub Actions gates and use no patient records.

The repository's `.github/workflows/deploy.yml` runs frontend tests, lint, type
checks, production build and Python pipeline tests before deploying `dist/`.
Deployment is triggered by a push to `main` or a manual workflow run.

When changing charts or interactions, also verify a real name search, Analytics
property switching, cluster selection, empty-filter recovery, and the phone
layout in light and dark mode. Unit tests cannot validate SVG layout.
