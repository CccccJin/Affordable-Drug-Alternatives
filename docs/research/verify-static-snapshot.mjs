// Read-only checks of the current release using the site's TypeScript lookups.
// Run with Node 25.2.1. No network or database. Use the baseline commit's
// extracts and code to reproduce the historical measurements.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { switchPair } from '../../Changjin/frontend/src/components/substitutability/groups.ts'
import { compareProducts, products } from '../../Changjin/frontend/src/components/alternatives/compareProducts.ts'
import { loadSubstitutability, lookupGroups } from '../../Changjin/frontend/src/services/api/substitutabilityApi.ts'
import { loadBiologics, lookupBiologics } from '../../Changjin/frontend/src/services/api/biologicsApi.ts'
import { loadAtcClasses, lookupAtcClasses } from '../../Changjin/frontend/src/services/api/atcApi.ts'

const root = new URL('../../Changjin/frontend/public/data/', import.meta.url)
const read = file => readFile(new URL(file, root))
const json = async file => JSON.parse(await read(file))
const originalFetch = globalThis.fetch
const [ob, pb, atc] = await (async () => {
  try {
    globalThis.fetch = async url => new Response(await read(url.split('/').at(-1)))
    return await Promise.all([loadSubstitutability(), loadBiologics(), loadAtcClasses()])
  } finally {
    globalThis.fetch = originalFetch
  }
})()

const codes = member => member.teCode.split(',').map(s => s.trim()).filter(s => /^(?:AB\d*|AA)$/.test(s))
const shareCode = (a, b) => codes(a).some(c => codes(b).includes(c))
const issues = []
const snapshot = ob.meta.snapshot
assert.ok(snapshot && [pb, atc].every(data => data.meta.snapshot === snapshot))
const canonical = JSON.parse(await readFile(new URL('../../Changjin/frontend/src/data/nadac.json', import.meta.url))).disclaimer
for (const data of [ob, pb, atc]) assert.equal(data.meta.costDisclaimer, canonical)
console.log('Snapshot', snapshot)

let disjointGroups = 0
let summaries = 0
let negative = 0
for (const group of ob.groups) {
  const rows = group.members
  if (rows.some((a, i) => rows.slice(i + 1).some(b => !shareCode(a, b)))) disjointGroups++
  assert.ok(rows.every(m => codes(m).includes(group.sharedCode)))
  assert.equal(group.rule, group.sharedCode === 'AA' ? 'A2' : 'A1')
  if (group.sharedCode === 'AA') assert.equal(group.route, 'ORAL')
  const pair = switchPair(group)
  if (!pair) {
    assert.equal(group.savingPercent, null)
    continue
  }
  assert.equal(pair.brand.pricingUnit, pair.generic.pricingUnit)
  assert.notEqual(pair.brand.ndc, pair.generic.ndc)
  assert.notEqual(pair.brand.applicationNumber, pair.generic.applicationNumber)
  summaries++
  if (group.savingPercent < 0) negative++
  if (!shareCode(pair.brand, pair.generic)) {
    const identify = m => [m.tradeName, m.applicationNumber, m.teCode].join(' · ')
    issues.push([group.strength, identify(pair.brand), identify(pair.generic)])
  }
}
console.log('Orange Book', {groups: ob.groups.length, disjointGroups, summaries,
  disjointSummaries: issues.length, negative})
if (issues.length) console.table(issues)
assert.equal(disjointGroups, 0)
assert.equal(issues.length, 0)
assert.equal(summaries, ob.meta.coverage.withAcquisitionCostSaving)
console.log('Oral AA coverage', {
  groups: ob.groups.filter(g => g.rule === 'A2').length,
  comparable: ob.groups.filter(g => g.rule === 'A2' && switchPair(g)).length,
})

const conflicts = pb.families.map(family => ({
  molecule: family.molecule,
  heading: family.referenceProduct,
  rows: family.members.filter(m => m.referenceProduct &&
    m.referenceProduct !== family.referenceProduct).length,
})).filter(f => f.rows)
console.log('Purple Book reference-name differences for review', {
  families: conflicts.length, rows: conflicts.reduce((n, f) => n + f.rows, 0),
})
if (conflicts.length) console.table(conflicts)
assert.equal(conflicts.length, 0)
console.log('Purple Book', {
  families: pb.families.length,
  withAmounts: pb.families.filter(f => f.savings.length).length,
  pairs: pb.families.reduce((n, f) => n + f.savings.length, 0),
})

// Include pairs in separate TE subgroups that a group-only check would miss.
const buckets = new Map()
for (const p of products(ob.groups, []).values()) {
  const key = JSON.stringify([p.ingredient, p.dosageForm, p.route, p.strength])
  if (!buckets.has(key)) buckets.set(key, [])
  buckets.get(key).push(p)
}
const pairs = { A1: 0, A2: 0, B3: 0, A3: 0, B4: 0, B5: 0, B6: 0, U3: 0 }
const checkPair = (a, b, rule) => {
  const comparison = compareProducts(a, b)
  assert.equal(comparison.rule, rule, [a.applicationNumber, b.applicationNumber].join(' / '))
  assert.ok((a.teCode ? ob : pb).meta.rules[rule].meaning)
  pairs[rule]++
  if (['B3', 'B5', 'B6', 'U3'].includes(rule) || !a.acquisitionCost || !b.acquisitionCost
      || !a.pricingUnit || a.pricingUnit !== b.pricingUnit || a.ndc === b.ndc) {
    assert.equal(comparison.changePercent, null)
  } else {
    assert.ok(Number.isFinite(comparison.changePercent))
    assert.ok(Math.abs((b.acquisitionCost / a.acquisitionCost - 1) * 100 - comparison.changePercent) < 1e-7)
  }
  return comparison
}
for (const rows of buckets.values()) {
  for (const [i, a] of rows.entries()) for (const b of rows.slice(i + 1)) {
    if (a.applicationNumber === b.applicationNumber) continue
    const shared = codes(a).filter(c => codes(b).includes(c))
    checkPair(a, b, shared.some(c => c.startsWith('AB')) ? 'A1' : shared.includes('AA') ? 'A2' : 'B3')
  }
}
for (const f of pb.families) {
  const rows = [...products([], [f]).values()]
  for (const [i, a] of rows.entries()) for (const b of rows.slice(i + 1)) {
    if (a.applicationNumber === b.applicationNumber) continue
    const [ref, follow] = a.licenseType === '351(a)' ? [a, b] : [b, a]
    if (ref.licenseType !== '351(a)') {
      if (a.rule && b.rule && a.referenceProduct === b.referenceProduct) checkPair(a, b, 'B5')
      else assert.equal(compareProducts(a, b).rule, null)
      continue
    }
    if (follow.licenseType === '351(a)') {
      checkPair(a, b, 'B6')
      continue
    }
    assert.ok(follow.rule)
    assert.equal(ref.tradeName, follow.referenceProduct)
    const matches = ['strength', 'dosageForm', 'route', 'device'].every(k => ref[k] && ref[k] === follow[k])
    const licenseRule = follow.licenseType === '351(k) Interchangeable' ? 'A3' : 'B4'
    assert.equal(checkPair(ref, follow, matches ? licenseRule : 'U3').licenseRule, licenseRule)
  }
}
console.log('Distinct application pairs by rule', pairs)

const ingredients = new Set(ob.groups.map(g => g.ingredient))
const reachable = new Set([...ingredients].flatMap(n => lookupAtcClasses(atc, n).map(c => c.code)))
const direct = atc.classes.filter(c => lookupAtcClasses(atc, c.code).some(hit => hit.code === c.code))
console.log('ATC', {classes: atc.classes.length, reachableViaOrangeBook: reachable.size, direct: direct.length})
assert.equal(direct.length, atc.classes.length)

const compounds = await json('compounds.json')
const {fingerprints} = await json('metadata.json')
const bits = await read(fingerprints.file)
const width = fingerprints.bytes_per_record
if (bits.length !== compounds.length * width) throw new Error('Unexpected fingerprint geometry')
const first = new Map()
const collisions = new Set()
let differentFingerprint = 0
for (const [i, compound] of compounds.entries()) {
  // Reproduce fc565db's case folding. This measures that specific algorithm.
  const key = compound.s.trim().toLowerCase().replace(/\s+/g, '')
  if (!first.has(key)) first.set(key, i)
  const j = first.get(key)
  if (compounds[j].s === compound.s) continue
  collisions.add(key)
  const fp = k => bits.subarray(k * width, (k + 1) * width)
  if (!fp(i).equals(fp(j))) differentFingerprint++
}
console.log('ChEMBL', {records: compounds.length, foldedKeysWithCollisions: collisions.size,
  differentFingerprint, orangeNameHits: compounds.filter(c => lookupGroups(ob, c.n).length).length,
  purpleNameHits: compounds.filter(c => lookupBiologics(pb, c.n).length).length})

// Synthetic, positive-only search exercise. A single group can still contain
// many products. These counts measure navigation, never clinical validity.
const mg = g => /^(?:EQ )?(\d+(?:\.\d+)?)MG(?: BASE)?$/.exec(g.strength)?.[1]
const queries = new Set()
for (const g of ob.groups) {
  if (!mg(g)) continue
  for (const m of g.members) {
    if (m.isBrand && m.tradeName) queries.add(m.tradeName + ' ' + mg(g) + ' mg')
  }
}
let exact = 0, one = 0, multiple = 0
for (const q of queries) {
  if (lookupGroups(ob, q).length) exact++
  const [, name, amount] = /^(.+) (\d+(?:\.\d+)?) mg$/.exec(q)
  const found = lookupGroups(ob, name).filter(g =>
    mg(g) === amount && g.members.some(m => m.tradeName === name))
  if (found.length === 1) one++
  if (found.length > 1) multiple++
}
console.log('Synthetic brand + mg', {queries: queries.size, exact, one, multiple})
assert.equal(exact, queries.size)
assert.equal(one + multiple, queries.size)
