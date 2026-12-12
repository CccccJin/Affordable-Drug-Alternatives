// Run after npm run build. Uses an installed Chrome and the production files.
// Set SITE_URL to repeat the same read-only checks against GitHub Pages.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test, before, after, beforeEach, afterEach } from 'node:test';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const dataset = async file => JSON.parse(await readFile(new URL('../public/data/' + file, import.meta.url)));
const { meta, groups } = await dataset('substitutability.json');
const { records } = await dataset('metadata.json');
const snapshot = meta.snapshot;
let server, base, browser, page, errors;
const go = route => page.goto(base + '#' + route, { waitUntil: 'domcontentloaded' });
const body = () => page.locator('body').innerText();
const byRole = (role, name) => page.getByRole(role, { name, exact: typeof name === 'string' });
const visible = pattern => page.getByText(pattern, { exact: typeof pattern === 'string' }).first().waitFor();
const noOverflow = async () => assert.ok(await page.evaluate(() =>
  document.documentElement.scrollWidth <= innerWidth + 1), 'viewport has horizontal overflow');
const download = async name => {
  const response = page.waitForEvent('download');
  await byRole('button', name).click();
  return JSON.parse(await readFile(await (await response).path(), 'utf8'));
};

before(async () => {
  if (process.env.SITE_URL) base = new URL(process.env.SITE_URL).href;
  else {
    server = await preview({
      build: { outDir: process.env.E2E_DIST || 'dist' },
      preview: { host: '127.0.0.1', port: 60403, open: false },
    });
    base = server.resolvedUrls.local[0];
  }
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', headless: true });
});
after(async () => {
  await browser?.close();
  await server?.close();
});
beforeEach(async () => {
  page = await browser.newPage({ viewport: { width: 1350, height: 860 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(process.env.SITE_URL ? 35000 : 10000);
  errors = [];
  page.on('pageerror', err => errors.push(err.message));
});
afterEach(async () => {
  await page.close();
  assert.deepEqual(errors, []);
});

test('search uses one corpus scan, history reuses it, reload and filters have distinct lifetimes', async () => {
  await page.addInitScript(n => {
    // scoreCorpus allocates one double per corpus row. Count full scans only.
    window.scans = 0;
    window.Float64Array = new Proxy(Float64Array, { construct(target, args) {
      if (args[0] === n) window.scans++;
      return Reflect.construct(target, args);
    } });
  }, records);
  const scans = () => page.evaluate(() => window.scans);
  await go('/search');
  await byRole('button', /Skip intro/).click();
  await byRole('textbox', 'Compound name').fill('Aspirin');
  await byRole('button', 'Search compounds').click();
  await visible('CHEMBL25');
  assert.match(await body(), /VAZALORE\s+CHEMBL25\s+100\.0%/);
  assert.equal(await scans(), 1);
  await byRole('button', 'History').click();
  // Lazy navigation may still show the previous result chip after the URL changes.
  await byRole('heading', 'Search history').waitFor();
  await page.getByRole('listitem').getByRole('button', { name: /Aspirin/i }).click();
  await page.waitForURL(/#\/results\?query=Aspirin(?:&|$)/);
  await visible('CHEMBL25');
  assert.equal(await scans(), 1);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await visible('CHEMBL25');
  assert.equal(await scans(), 1);
  await go('/results?query=Aspirin&type=name&molWeightMin=181');
  await page.waitForFunction(() => window.scans === 2);
  await byRole('button', 'View details').first().waitFor();
  assert.doesNotMatch(await body(), /\bCHEMBL25\b/);
});

test('mobile filters, distribution data and keyboard cluster selection work in both themes', async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  await go('/results?query=Aspirin&type=name');
  await visible('CHEMBL25');
  await byRole('textbox', /Filter these results/).fill('no-matching-compound');
  await byRole('button', 'Clear result filter').click();
  await visible('CHEMBL25');
  await noOverflow();
  await byRole('tab', 'Analytics').click();
  await byRole('button', 'Weight').click();
  await page.getByText('View chart data', { exact: true }).click();
  const table = byRole('table', 'Molecular weight (g/mol) distribution data');
  assert.ok(await table.getByRole('row').count() > 1);
  const cluster = byRole('button', /Cluster \d+.*compounds/i).first();
  await cluster.focus();
  await cluster.press('Enter');
  await visible(/Cluster \d+ Details/);
  assert.equal(await cluster.getAttribute('aria-pressed'), 'true');
  await noOverflow();
  const toggle = byRole('button', /Switch to (light|dark) mode/);
  const previous = await toggle.getAttribute('aria-label');
  await toggle.click();
  assert.notEqual(await toggle.getAttribute('aria-label'), previous);
  await cluster.press('Space');
  assert.equal(await cluster.getAttribute('aria-pressed'), 'false');
  await noOverflow();
});

test('SMILES preserve aromaticity and name ambiguity requires a choice', async () => {
  await go('/results?query=c1ccccc1&type=smiles');
  await visible('CHEMBL277500');
  assert.match(await body(), /BENZENE\s+CHEMBL277500\s+100\.0%/);
  await go('/results?query=C1CCCCC1&type=smiles');
  await visible('CHEMBL15980');
  assert.match(await body(), /NSC-406835\s+CHEMBL15980\s+100\.0%/);
  await go('/results?query=Lipitor&type=name');
  await byRole('button', /ATORVASTATIN.*CHEMBL1487/i).click();
  await visible('CHEMBL1487');
  await byRole('link', 'View FDA records for ATORVASTATIN').first().waitFor();
  assert.doesNotMatch(await body(), /A pharmacist can substitute|Saves up to/i);
});

test('specific FDA name and strength still work if Purple Book fails and recovers', async () => {
  let fails = true, requests = 0;
  await page.route('**/data/biologics.json*', route => {
    requests++;
    if (fails) return route.fulfill({ status: 503, body: 'Unavailable' });
    return route.continue();
  });
  await go('/alternatives?drug=Lipitor');
  await visible(/4 equivalence groups for Lipitor/i);
  assert.equal(requests, 1);
  fails = false;
  await byRole('button', 'Retry Purple Book').click();
  await visible(/biologic families ·/);
  assert.equal(requests, 2);
  await byRole('textbox', /Brand or generic/).fill('Lipitor 20 mg');
  await byRole('button', 'Find').click();
  await visible(/1 equivalence group for Lipitor 20 mg/i);
  assert.match(await body(), /NDA020702\/002/);
  assert.doesNotMatch(await body(), /NDA020702\/00[134]/);
  assert.ok((await body()).includes(snapshot));
});

test('a disjoint TE pair is shareable without showing a different product’s percentage', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await go('/alternatives?drug=Cialis%2020%20mg');
  await byRole('button', /Compare two products/).click();
  await page.getByLabel('First product').selectOption('NDA021368/003');
  await page.getByLabel('Second product').selectOption('ANDA216932/001');
  await visible(/No shared TE code/);
  assert.match(await body(), /B3/);
  assert.doesNotMatch(await body(), /\d+(\.\d+)?%/);
  await noOverflow();
  const url = new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
  assert.equal(url.get('snapshot'), snapshot);
  await page.reload({ waitUntil: 'domcontentloaded' });
  const evidence = await download(/Download evidence/);
  assert.equal(evidence.first.teCode, 'AB1');
  assert.equal(evidence.second.teCode, 'AB2');
  assert.equal(evidence.result.rule, 'B3');
  assert.equal(evidence.ruleMeaning, meta.rules.B3.meaning);
  assert.equal(evidence.result.changePercent, null);
  assert.equal(evidence.snapshot, snapshot);
  assert.equal(evidence.sources.nadac.date, meta.nadac_week);
  assert.match(evidence.links.fda, /fda\.gov/);
  assert.match(evidence.disclaimer, /copay/i);
  url.set('snapshot', 'old');
  await go('/alternatives?' + url);
  await visible(/different snapshot/i);
  assert.equal(await byRole('table', 'Selected products').count(), 0);
});

test('same-code package comparison matches independent raw amounts and can be reversed', async () => {
  const group = groups.find(g => g.mem.some(m => m.a === 'NDA020702' && m.no === '002'));
  const brand = group.mem.find(m => m.a === 'NDA020702');
  const generic = group.mem.find(m => !m.b && m.p && m.u === brand.u);
  const url = new URLSearchParams({ drug: 'Lipitor 20 mg', snapshot, first: brand.a + '/' + brand.no,
    second: generic.a + '/' + generic.no });
  await go('/alternatives?' + url);
  const evidence = await download(/Download evidence/);
  assert.equal(evidence.result.rule, 'A1');
  assert.equal(evidence.first.ndc, brand.ndc);
  assert.equal(evidence.second.effectiveDate, generic.date);
  assert.ok(Math.abs(evidence.result.changePercent - (generic.p / brand.p - 1) * 100) < 1e-7);
  await page.getByLabel('First product').selectOption(url.get('second'));
  await page.getByLabel('Second product').selectOption(url.get('first'));
  await visible(/higher than the first/);
});

test('biologic evidence names the reference and does not infer a savings figure', async () => {
  await go('/alternatives?drug=Semglee');
  await visible(/Interchangeable with Lantus/);
  assert.doesNotMatch(await body(), /Basaglar|Toujeo|\d+(\.\d+)?%/i);
  await byRole('button', /Compare two products/).click();
  await page.getByLabel('First product').selectOption('BLA021081/001');
  await page.getByLabel('Second product').selectOption('BLA761201/001');
  const evidence = await download(/Download evidence/);
  assert.equal(evidence.result.rule, 'A3');
  assert.equal(evidence.second.referenceProduct, 'Lantus');
  assert.equal(evidence.result.changePercent, null);
});

test('different presentations keep the license finding separate from the selected pair', async () => {
  await go('/alternatives?drug=Humira');
  await byRole('button', /Compare two products/).click();
  await page.getByLabel('First product').selectOption('BLA125057/001');
  await page.getByLabel('Second product').selectOption('BLA761024/001');
  const evidence = await download(/Download evidence/);
  assert.equal(evidence.first.strength, '40MG/0.8ML');
  assert.equal(evidence.second.strength, '20MG/0.4ML');
  assert.equal(evidence.result.rule, 'U3');
  assert.equal(evidence.result.licenseRule, 'A3');
  assert.equal(evidence.ruleMeaning, (await dataset('biologics.json')).meta.rules.U3.meaning);
  assert.equal(evidence.result.changePercent, null);
  await visible(/U3 · Undetermined/);
  await visible(/presentations differ or are incomplete/i);
  await visible(/No verified acquisition cost comparison/);
});

test('separate originator licenses do not produce a follow-on or amount comparison', async () => {
  const url = new URLSearchParams({ drug: 'Actemra', snapshot, first: 'BLA125276/001', second: 'BLA125472/001' });
  await go('/alternatives?' + url);
  const evidence = await download(/Download evidence/);
  assert.equal(evidence.result.rule, 'B6');
  assert.equal(evidence.result.changePercent, null);
  assert.equal(evidence.ruleMeaning, (await dataset('biologics.json')).meta.rules.B6.meaning);
  await visible(/distinct 351\(a\) licenses/i);
});

test('direct ATC lookup needs neither FDA file and offers no cross-ingredient comparison', async () => {
  const requests = [];
  page.on('request', r => { if (/data\/.*json/.test(r.url())) requests.push(r.url()); });
  await go('/alternatives?view=atc&drug=C10AA');
  await byRole('button', /C10AA.*inhibitors/i).click();
  await visible('ATORVASTATIN CALCIUM');
  assert.doesNotMatch(await body(), /Download evidence|Compare two products|\d+(\.\d+)?%/i);
  assert.ok(!requests.some(url => /substitutability|biologics/.test(url)));
});

test('details have real descriptors, a working export, and favorites persist on this device', async () => {
  await go('/results?query=C1CCCCC1&type=smiles');
  await visible('CHEMBL15980');
  const card = page.locator('.MuiCard-root').filter({ has: page.getByText('CHEMBL15980', { exact: true }) });
  await card.getByRole('button', { name: 'View details' }).click();
  const dialog = page.getByRole('dialog').first();
  await dialog.getByText(/84\.1[6-7] g\/mol/).waitFor();
  assert.doesNotMatch(await dialog.innerText(), /promising candidate|would be displayed|Ring Count|A1 ·/i);
  await dialog.getByRole('button', { name: 'Add to favorites' }).click();
  await dialog.getByRole('button', { name: 'Remove from favorites' }).waitFor();
  await dialog.getByRole('button', { name: 'Export data' }).click();
  await visible('1 compound');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await byRole('button', 'Remove from favorites').first().waitFor();
  await byRole('button', 'History').click();
  await visible('Favorite compounds');
  await page.getByRole('button', { name: 'CHEMBL15980', exact: true }).click();
  await page.waitForURL(/#\/results\?query=CHEMBL15980(?:&|$)/);
  await card.getByRole('button', { name: 'View details' }).waitFor();
});

test('batch review handles only public IDs locally and compares imported snapshots', async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  const remote = [];
  page.on('request', r => {
    if (r.method() !== 'GET' || /NDA021368|BLA761201|private-data/.test(r.url())) remote.push(r.url());
  });
  await go('/alternatives?view=review');
  const input = byRole('textbox', 'FDA product IDs');
  await input.fill('product_id\nNDA021368/003\nBLA761201/001\nNDA999999/999\nprivate-data\nNDA021368/003');
  await byRole('button', 'Review IDs').click();
  await visible(/Invalid rows.*5/);
  await visible(/Duplicate rows.*6/);
  await visible('Not in current index');
  const first = await download('Download review');
  assert.equal(first.snapshot, snapshot);
  assert.equal(first.records.length, 3);
  assert.deepEqual(first.excludedRows, [
    { line: 5, reason: 'Invalid product ID' }, { line: 6, reason: 'Duplicate product ID' },
  ]);
  assert.equal(first.excludedCount, 2);
  assert.equal(first.records[1].current.referenceProduct, 'Lantus');
  assert.ok(!JSON.stringify(first).includes('private-data'));
  assert.ok(!page.url().includes('NDA021368'));
  first.snapshot = '0000000000000000';
  first.records[0].current.teCode = 'AB7';
  first.records[0].current.acquisitionCost = 6.25;
  first.records[0].current.pricingUnit = 'ML';
  first.records[1].current = null;
  await byRole('button', 'Clear').click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'prior.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(first)),
  });
  await visible(/0000000000000000/);
  await byRole('button', 'Review IDs').click();
  await visible('Changed');
  await visible('Added to index');
  await visible(/\$6\.25000 per ML/);
  await visible(/different pricing units/i);
  const second = await download('Download review');
  assert.equal(second.previousSnapshot, first.snapshot);
  assert.deepEqual(second.excludedRows, []);
  assert.equal(second.records[0].previous.teCode, 'AB7');
  assert.equal(second.records[0].current.teCode, 'AB1');
  assert.equal(second.records[2].current, null);
  assert.deepEqual(remote, []);
  await noOverflow();
});

test('all three lookup tabs remain accessible on a narrow viewport', async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  await go('/alternatives?view=review');
  const tabs = byRole('tablist', 'Lookup source');
  await tabs.getByRole('tab', { selected: true }).waitFor();
  assert.equal(await tabs.getByRole('tab').count(), 3);
  assert.ok(await tabs.evaluate(el => el.scrollWidth <= el.clientWidth + 1
    && [...el.querySelectorAll('[role="tab"]')].every(tab => tab.scrollWidth <= tab.clientWidth + 1)));
  await noOverflow();
});

test('mixed app and data snapshots block batch review until a consistent retry', async () => {
  const stale = await dataset('biologics.json');
  stale.meta.snapshot = 'bad-snapshot';
  const route = '**/data/biologics.json*';
  await page.route(route, intercept => intercept.fulfill({ json: stale }));
  await go('/alternatives?view=review');
  await byRole('button', 'Retry Purple Book').waitFor();
  assert.equal(await byRole('button', 'Review IDs').count(), 0);
  assert.match(await body(), /versions differ.*Refresh/i);
  await page.unroute(route);
  await byRole('button', 'Retry Purple Book').click();
  await byRole('button', 'Review IDs').waitFor();
  assert.doesNotMatch(await body(), /versions differ/);
});

test('oral AA eligibility is shown separately and exported as A2', async () => {
  const group = groups.find(g => g.code === 'AA' && g.sv != null && g.mem.some(m => m.t === 'BRIVIACT'));
  const first = group.mem.find(m => m.b);
  const second = group.mem.find(m => !m.b && m.p && m.u === first.u);
  await go('/alternatives?drug=BRIVIACT');
  await visible('A2 · AA');
  await byRole('button', /Compare two products/).click();
  await page.getByLabel('First product').selectOption(first.a + '/' + first.no);
  await page.getByLabel('Second product').selectOption(second.a + '/' + second.no);
  const evidence = await download(/Download evidence/);
  assert.equal(evidence.result.rule, 'A2');
  assert.equal(evidence.first.route, 'ORAL');
  assert.equal(evidence.second.teCode, 'AA');
});
