// Read-only checks of the current release using the site's TypeScript lookups.
// Run with Node 25.2.1. No network or database. Use the baseline commit's
// extracts and code to reproduce the historical measurements.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { isProductId, productId, switchPair } from '../../Changjin/frontend/src/components/substitutability/groups.ts'
import { compareProducts, products, selectPackage } from '../../Changjin/frontend/src/components/alternatives/compareProducts.ts'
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

// Read the raw export independently of the TypeScript expansion. Every displayed
// product must be reachable and its selected evidence must contain just one NDC.
const variants = new Map()
const owners = new Map()
for (const [file, index, lookup, coverage] of [
  ['substitutability.json', products(ob.groups, []), name => lookupGroups(ob, name), ob.meta.coverage],
  ['biologics.json', products([], pb.families), name => lookupBiologics(pb, name), pb.meta.coverage],
]) {
  const hits = new Map()
  const count = owners.size
  const annotated = new Set()
  let quoted = 0
  const raw = await json(file)
  assert.equal(coverage.members, raw.groups.reduce((n, g) => n + g.mem.length, 0))
  for (const group of raw.groups) for (const row of group.mem) {
    const id = row.a + '/' + row.no
    assert.ok(isProductId(id) && index.has(id), id)
    if (!hits.has(row.t)) hits.set(row.t, new Set(lookup(row.t).flatMap(g => g.members.map(productId))))
    assert.ok(hits.get(row.t).has(id), id + ' missing from ' + row.t)
    const product = index.get(id)
    if ('te' in row) {
      assert.deepEqual([product.ingredient, product.dosageForm, product.route, product.strength,
        product.teCode, product.tradeName, product.applicant, product.sourceStrength],
        [group.i, group.df, group.r, group.s, row.te, row.t, row.m, row.source_strength])
      if (row.source_strength) {
        assert.equal(row.source_strength, group.s +
          ' **Federal Register determination that product was not discontinued or withdrawn for safety or effectiveness reasons**')
        annotated.add(id)
      }
    }
    const quotes = [row, ...(row.other_packages ?? [])]
    assert.equal(quotes.length, (product.otherPackages?.length ?? 0) + 1)
    const selected = quotes.map(q => {
      const result = selectPackage(product, q.ndc ?? null)
      assert.equal(productId(result), id)
      assert.ok(!('otherPackages' in result))
      assert.deepEqual([result.ndc ?? null, result.acquisitionCost, result.pricingUnit, result.effectiveDate ?? null],
        [q.ndc ?? null, q.p, q.u, q.date ?? null])
      if (q.p !== null) {
        assert.match(q.ndc, /^[0-9]{11}$/)
        assert.ok(q.p >= row.p && row.p > 0 && q.u === row.u && q.date)
        assert.equal(owners.get(q.ndc) ?? id, id)
        owners.set(q.ndc, id)
      }
      return result
    })
    if (variants.has(id)) assert.deepEqual(variants.get(id), selected)
    else if (row.p !== null) quoted++
    variants.set(id, selected)
    assert.equal(selectPackage(product, 'invalid'), undefined)
  }
  assert.equal(owners.size - count, coverage.packages)
  console.log(file, { products: index.size, quoted, packages: coverage.packages, annotated: annotated.size })
}

// Include pairs in separate TE subgroups that a group-only check would miss.
const buckets = new Map()
for (const p of products(ob.groups, []).values()) {
  const key = JSON.stringify([p.ingredient, p.dosageForm, p.route, p.strength])
  if (!buckets.has(key)) buckets.set(key, [])
  buckets.get(key).push(p)
}
const pairs = { A1: 0, A2: 0, B3: 0, A3: 0, B4: 0, B5: 0, B6: 0, U3: 0 }
let combinations = 0, changes = 0
const checkQuotes = (a, b, rule) => {
  const comparison = compareProducts(a, b)
  assert.equal(comparison.rule, rule, [a.applicationNumber, b.applicationNumber].join(' / '))
  assert.ok((a.teCode ? ob : pb).meta.rules[rule].meaning)
  combinations++
  if (['B3', 'B5', 'B6', 'U3'].includes(rule) || !a.acquisitionCost || !b.acquisitionCost
      || !a.pricingUnit || a.pricingUnit !== b.pricingUnit || a.ndc === b.ndc) {
    assert.equal(comparison.changePercent, null)
  } else {
    changes++
    assert.ok(Number.isFinite(comparison.changePercent))
    assert.ok(Math.abs((b.acquisitionCost / a.acquisitionCost - 1) * 100 - comparison.changePercent) < 1e-7)
  }
  return comparison
}
const checkPair = (a, b, rule) => {
  pairs[rule]++
  let first
  for (const left of variants.get(productId(a))) for (const right of variants.get(productId(b))) {
    const result = checkQuotes(left, right, rule)
    first ??= result
    assert.equal(result.licenseRule, first.licenseRule)
  }
  return first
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
console.log('Comparisons across package choices, including unquoted products', { combinations, changes })

const ingredients = new Set(ob.groups.map(g => g.ingredient))
const reachable = new Set([...ingredients].flatMap(n => lookupAtcClasses(atc, n).map(c => c.code)))
const direct = atc.classes.filter(c => lookupAtcClasses(atc, c.code).some(hit => hit.code === c.code))
console.log('ATC', {classes: atc.classes.length, reachableViaOrangeBook: reachable.size, direct: direct.length})
assert.equal(direct.length, atc.classes.length)
for (const group of atc.classes) {
  assert.equal(group.pricedMembers, group.members.filter(m => m.surveyedPackages).length)
  for (const m of group.members) {
    if (m.acquisitionCostLow === null) {
      assert.deepEqual([m.acquisitionCostHigh, m.pricingUnit, m.surveyedProducts, m.surveyedPackages],
        [null, null, 0, 0])
    } else {
      assert.ok(m.surveyedPackages >= m.surveyedProducts && m.surveyedProducts > 0)
      assert.ok(m.pricingUnit && m.acquisitionCostHigh >= m.acquisitionCostLow && m.acquisitionCostLow > 0)
    }
  }
}

const compounds = await json('compounds.json')
const {fingerprints, descriptors, records} = await json('metadata.json')
const bits = await read(fingerprints.file)
const width = fingerprints.bytes_per_record
if (bits.length !== compounds.length * width) throw new Error('Unexpected fingerprint geometry')
assert.equal(records, compounds.length)
assert.equal(fingerprints.records, records)
assert.equal(descriptors.records, records)
const props = await json(descriptors.file)
assert.deepEqual(props.fields, descriptors.fields)
assert.equal(props.rows.length, records)
const byId = new Set()
const names = new Map()
const structures = new Map()
const patterns = new Map()
for (const [i, compound] of compounds.entries()) {
  assert.match(compound.id, /^CHEMBL\d+$/)
  assert.ok(!byId.has(compound.id), compound.id)
  byId.add(compound.id)
  const name = (compound.n || '').trim().toLowerCase().replace(/\s+/g, ' ')
  if (name) names.set(name, (names.get(name) || 0) + 1)
  const pattern = bits.toString('hex', i * width, (i + 1) * width)
  assert.match(pattern, /[1-9a-f]/, compound.id + ' has an empty fingerprint')
  patterns.set(pattern, (patterns.get(pattern) || 0) + 1)
  const previous = structures.get(compound.s)
  if (previous !== undefined) {
    const offset = previous * width
    assert.equal(pattern, bits.toString('hex', offset, offset + width))
    assert.deepEqual(props.rows[i], props.rows[previous])
  }
  structures.set(compound.s, i)
  assert.equal(props.rows[i].length, props.fields.length)
  assert.ok(props.rows[i].every(x => x === null || Number.isFinite(x)), compound.id)
}
const { aliases } = await json('synonyms.json')
for (const [name, ids] of Object.entries(aliases)) {
  assert.ok(name && ids.length > 0 && ids.length === new Set(ids).size, name)
  for (const id of ids) assert.ok(byId.has(id), name + ' references unknown ' + id)
}
const repeated = map => [...map.values()].filter(n => n > 1)
const sharedPatterns = repeated(patterns)
console.log('Structure identity', {
  distinctIds: byId.size,
  duplicatePreferredNames: repeated(names).length,
  distinctSmiles: structures.size,
  distinctFingerprints: patterns.size,
  sharedFingerprints: sharedPatterns.length,
  recordsSharingAFingerprint: sharedPatterns.reduce((a, b) => a + b, 0),
  largestTie: Math.max(1, ...sharedPatterns),
  aliases: Object.keys(aliases).length,
})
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
// A ChEMBL preferred-name link is a navigation affordance, never evidence by itself.
const exactHits = (data, lookup) => {
  let count = 0
  for (const c of compounds) {
    const key = (c.n ?? '').trim().toUpperCase().replace(/\s+/g, ' ')
    const present = Object.hasOwn(data.nameIndex, key)
    assert.equal(lookup(data, c.n).length > 0, present, key)
    if (present) count++
  }
  return count
}
console.log('ChEMBL', {records: compounds.length, foldedKeysWithCollisions: collisions.size,
  differentFingerprint, orangeNameHits: exactHits(ob, lookupGroups),
  purpleNameHits: exactHits(pb, lookupBiologics)})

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

// Use unconverted FDA spellings to check the complete result set for a
// name and strength. Multiple routes or devices must remain selectable.
const needles = new Map()
function recordStrength(source, name, strength, ids) {
  const key = JSON.stringify([source, name, strength])
  if (!needles.has(key)) needles.set(key, new Set())
  for (const id of ids) needles.get(key).add(id)
}
const groupNames = ob.groups.map(() => [])
for (const [name, indices] of Object.entries(ob.nameIndex)) {
  for (const i of indices) groupNames[i].push(name)
}
for (const [i, g] of ob.groups.entries()) {
  const clean = g.strength.replace(/^EQ /, '').replace(' BASE/', '/').replace(/ BASE$/, '')
  if (!/^[\d.]+(?:(?:MG|MCG|GM)\/[\d.]*ML|%)$/.test(clean)) continue
  for (const name of groupNames[i]) {
    recordStrength('orange', name, clean, g.members.map(productId))
  }
}
for (const family of pb.families) {
  for (const strength of new Set(family.members.map(m => m.strength))) {
    if (!/^[\d.]+(?:MG|MCG|GM)(?:\/[\d.]*ML)?$/.test(strength)) continue
    const members = family.members.filter(m => m.strength === strength)
    for (const name of new Set([family.molecule, ...members.map(m => m.tradeName)])) {
      recordStrength('purple', name, strength, members.map(productId))
    }
  }
}
const checkedLookups = { orange: 0, purple: 0 }
for (const [label, expected] of needles) {
  const [source, name, strength] = JSON.parse(label)
  const query = name + ' ' + strength.toLowerCase().replace('/', ' / ')
  const result = source === 'orange' ? lookupGroups(ob, query) : lookupBiologics(pb, query)
  const ids = new Set(result.flatMap(group => group.members.map(productId)))
  assert.deepEqual(ids, expected, query)
  checkedLookups[source]++
}
console.log('Volume or percent (Orange Book) and simple strengths (Purple Book)', checkedLookups)
