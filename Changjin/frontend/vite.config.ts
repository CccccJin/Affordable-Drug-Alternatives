import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Serve the pinned npm distribution from this site's own origin.
function rdkitHash(extension: 'js' | 'wasm') {
  const name = 'RDKit_minimal.' + extension
  const shipped = readFileSync(new URL('./public/rdkit/' + name, import.meta.url))
  const installed = readFileSync(new URL('./node_modules/@rdkit/rdkit/dist/' + name, import.meta.url))
  if (!installed.equals(shipped)) throw new Error(name + ' differs from the installed RDKit version.')
  return createHash('sha256').update(shipped)
}

const fileHashes: Record<string, string> = {
  'RDKit_minimal.wasm': rdkitHash('wasm').digest('hex'),
}
const dataBytes = (file: string) => {
  const bytes = readFileSync(new URL('./public/data/' + file, import.meta.url))
  fileHashes[file] = createHash('sha256').update(bytes).digest('hex')
  return bytes
}
const digest = createHash('sha256')
let corpusSize = 0
for (const file of ['compounds.json', 'fingerprints.bin', 'descriptors.json', 'metadata.json', 'synonyms.json']) {
  const bytes = dataBytes(file)
  digest.update(bytes)
  if (file === 'compounds.json') corpusSize = JSON.parse(bytes.toString('utf8')).length
  // Release metadata binds each row-aligned file to the exact ordered input.
  // Checking lengths alone would miss two swapped rows in a partial rebuild.
  if (file === 'metadata.json') {
    const info = JSON.parse(bytes.toString('utf8'))
    for (const [field, target] of [['descriptors', 'descriptors.json'], ['fingerprints', 'fingerprints.bin']]) {
      const member = info[field]
      if (!info.records || info.records !== corpusSize || member?.records !== info.records || member.file !== target ||
          member.compounds_sha256 !== fileHashes['compounds.json'] || member.sha256 !== fileHashes[target]) {
        throw new Error('Regenerate ' + target + ' using the current ordered compounds.json before building.')
      }
    }
  }
  if (file === 'synonyms.json' && JSON.parse(bytes.toString('utf8')).compounds_sha256 !== fileHashes['compounds.json']) {
    throw new Error('Run python select_demo_compounds.py --synonyms-only after changing the compound corpus.')
  }
}

const releases = ['substitutability.json', 'biologics.json', 'atc_classes.json'].map(file =>
  JSON.parse(dataBytes(file).toString('utf8'))
)
const nadac = JSON.parse(readFileSync(new URL('./src/data/nadac.json', import.meta.url), 'utf8'))
const snapshots = releases.map(data => data.meta.snapshot)
const [orange, purple] = releases.slice(0, 2).map(data => Object.keys(data.name_index).sort())
if (!/^[a-f0-9]{16}$/.test(snapshots[0]) || new Set(snapshots).size !== 1 ||
    releases.some(({ meta }) => meta.generated !== releases[0].meta.generated ||
      !/^\d{4}-\d{2}-\d{2}$/.test(meta.generated) || meta.cost_basis !== 'acquisition_cost' ||
      !nadac.disclaimer || meta.cost_disclaimer !== nadac.disclaimer)) {
  throw new Error('Inconsistent FDA/CMS data. Run python refresh_extracts.py in Changjin.')
}

export default defineConfig({
  base: './',
  define: {
    __RDKIT_SCRIPT_INTEGRITY__: JSON.stringify('sha256-' + rdkitHash('js').digest('base64')),
    __COMPOUNDS_SHA__: JSON.stringify(fileHashes['compounds.json']),
    __CORPUS_SIZE__: JSON.stringify(corpusSize),
    __CORPUS_VERSION__: JSON.stringify(digest.digest('hex').slice(0, 16)),
    __DATA_SNAPSHOT__: JSON.stringify(snapshots[0]),
    __FDA_NAMES__: JSON.stringify({ orange, purple }),
    __FILE_HASHES__: JSON.stringify(fileHashes),
  },
  // Keep the shared runtime cacheable across data releases. The WebGL
  // renderer and its math library stay behind the existing lazy import.
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/three/build/three.core.js')) return 'three-core'
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react'
        },
      },
    },
  },
  plugins: [
    react(),
    {
      name: 'retry-page-imports',
      apply: 'build',
      // Keep Vite's normal preload graph intact. Only the retry copy of
      // pageImports uses a fresh URL for the same hashed, local route file.
      renderDynamicImport({ moduleId, targetModuleId }) {
        if (targetModuleId && moduleId.endsWith('/pageImports.ts?retry')) {
          return { left: 'import(', right: " + '?retry=' + Date.now())" }
        }
      },
    },
  ],
})
