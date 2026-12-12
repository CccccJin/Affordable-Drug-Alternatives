# ChemSearch frontend

[Open ChemSearch](https://cccccjin.github.io/Affordable-Drug-Alternatives/) on GitHub Pages. The React application looks up US drug products and explores ChEMBL structures in the browser. It reads versioned files from the site. It has no hosted search API or model service.

## Find a record

- On the [home page](https://cccccjin.github.io/Affordable-Drug-Alternatives/), enter a brand or generic name. Use the links in the header to go straight to FDA lookup, structures or history. The motion preference applies across views.
- [FDA lookup](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives) also accepts a full application and product ID such as `NDA020702/002` or a surveyed 11-digit NDC such as `78206015201`. A package must resolve to a single product in the two indexes. An absent entry describes our coverage only.
- Try `Lipitor 20 mg`, `Simlandi 40 mg/0.4 mL` or `Adapalene 0.1%`. The search preserves stated volume. A concentration per mL alone does not identify a fill. Simple masses can use mg, g, gm, mcg, ug, µg or μg. For complex or combination strengths, look up the full name and select a presentation. Suggested spellings require an explicit choice.
- Choose two applications. Check each full TE code or biologic reference finding, strength, dosage form, route and device. For a biologic pair, `result.licenseRule` records the named reference finding separately from a product-level `U3`. See [ADR 0003](../../docs/adr/0003-biologic-presentations.md).
- Where multiple surveyed NDCs exist, choose a package for either product. Swapping products also reverses the basis of the comparison. The link retains the selected IDs, package choices and release. A changed release requires a new selection. Download the JSON to keep the underlying evidence.
- Use a class code or ingredient name in [WHO ATC classes](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?view=atc&drug=C10AA). Class membership alone cannot establish substitution. Orange Book groups, Purple Book families and ATC classes have different denominators and overlap.

[CMS NADAC](https://www.medicaid.gov/medicaid/prescription-drugs/retail-price-survey) estimates US pharmacy acquisition costs. It cannot predict patient payments. Ask a pharmacist or prescriber before changing treatment.

## Review a list

[Batch review](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?view=review) accepts up to 200 distinct public FDA product IDs. Paste one per line or load a one-column CSV or TXT with an optional `product_id` header. Files are limited to 1 MB. Keep patient information out of the tool.

A downloaded `fda-product-review/v2` JSON file includes additional surveyed packages. Reopen it to see changes since the previous release. Older v1 files have no second-package history. Previous values come from the imported file. The app never treats them as verified current records. Skipped rows are counted and the first 1,000 receive line numbers and reasons without the original input text.

## Explore structures

[Structure search](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/search) accepts ChEMBL names, synonyms and case-sensitive SMILES. Choose explicitly when a name has multiple matches. Results show up to 50 records, 20 per page. Apply property limits before the search or narrow the returned records by text. Sorting, analytics and list export use the filtered set. An exact structure can share a fingerprint with other records. Similarity has no regulatory meaning.

Analytics shows similarity and molecular weight distributions. Expand **View chart data** for bin counts and percentages. Missing weights are excluded and counted. Chemical space uses Morgan/Tanimoto distances, multidimensional scaling and Butina clustering. Select a point or press Enter on a cluster button to list its members and their similarities to the query. Sorting the list preserves cluster membership. The projection reuses verified fingerprints even when the drawing engine is unavailable.

Each NADAC plot shows one full TE group and one pricing unit on a shared logarithmic scale. A product contributes its lowest verified amount once. Expand a row for all its package amounts, effective dates and product IDs. Select an NDC to open that specific package in FDA lookup. Each group stands on its own, independently of the structure queried.

## Device storage

The site keeps the ten most recent structure searches by default. Turn off **Remember structure searches** to pause new entries. Remove individual entries or clear the list in History. Favorites store ChEMBL IDs separately. These preferences use browser storage when available. Batch lists stay in the current tab. Search terms and selected records appear in the URL and may remain in browser history, copied links and downloaded files.

## Development and validation

From this directory, use Node 20.19+ with npm. The site uses relative assets and hash routes so it works under a GitHub Pages project path. Use localhost or HTTPS for the browser integrity checks.

```sh
npm ci
npm run dev
```

Run these checks before publishing.

```sh
npm run lint
npm run type-check
npm test -- --runInBand
npm run build
npm run test:e2e
```

The browser suite runs against the production files on loopback in an installed Chrome via Playwright Core. Set `CHROME_CHANNEL` to use another installed Chromium channel. The same suite also supports Playwright WebKit and Firefox. Install the matching engines once if needed.

```sh
npx playwright-core install webkit firefox
E2E_ENGINE=webkit npm run test:e2e
E2E_ENGINE=firefox npm run test:e2e
```

To check a matching public release, run the following in the same checkout.

```sh
SITE_URL=https://cccccjin.github.io/Affordable-Drug-Alternatives/ npm run test:e2e
```

The site loads RDKit JavaScript and WebAssembly from its own origin. The build verifies them against the pinned npm package and checks the small CHEMBL25 illustration. After a deliberate chemistry or sample change, run `npm run draw:sample` and inspect the generated SVG. Descriptors and fingerprints are tied to the same ordered corpus. The application validates data file hashes before parsing and caching. The [data release guide](../README.md#regulatory-data-release) covers source rebuilding, dates and cross-file checks.

A push to `main` or manual deployment runs [the Pages workflow](../../.github/workflows/deploy.yml). It gates deployment on Python tests, frontend lint, unit tests, type checks and a production build. Run browser tests separately. See the [release report](../../docs/research/2026-12-12-quality.md) for the measurements and known limits.
