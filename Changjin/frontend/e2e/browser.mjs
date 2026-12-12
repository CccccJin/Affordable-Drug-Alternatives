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
  await go('/');
  await byRole('button', /Skip intro/).click();
  await page.waitForURL(/#\/search$/);
  await byRole('textbox', 'Compound name').fill('Aspirin');
  await byRole('button', 'Search compounds').click();
  await visible('CHEMBL25');
  assert.match(await body(), /VAZALORE\s+CHEMBL25\s+100\.0%/);
  assert.equal(await scans(), 1);
  await byRole('link', 'History').click();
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
  const fdaRequests = [];
  page.on('request', request => {
    if (/\/data\/(substitutability|biologics)\.json/.test(request.url())) fdaRequests.push(request.url());
  });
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
  assert.doesNotMatch(await body(), /A pharmacist can substitute|Saves up to|FDA-rated equivalent|what it saves/i);
  await byRole('button', 'Only names in FDA indexes').click();
  await byRole('button', 'Show all results').waitFor();
  assert.match(await body(), /Name matches do not establish equivalence/i);
  assert.deepEqual(fdaRequests, [], 'matching a name needs no FDA product or cost download');
  await byRole('link', 'View FDA records for ATORVASTATIN').first().click();
  await visible(/equivalence groups? for ATORVASTATIN/i);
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
  await byRole('combobox', /Brand or generic/).fill('Lipitor 20 mg');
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
  await byRole('link', 'History').click();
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

test('a direct structure search starts at the input and skips the interactive introduction', async () => {
  await page.setViewportSize({width: 375, height: 740});
  await go('/search');
  const input = byRole('textbox', 'Compound name');
  await input.waitFor();
  assert.ok((await input.boundingBox()).y < 650, 'search field should be in view on arrival');
  assert.equal(await page.getByRole('navigation', { name: 'Introduction chapters' }).count(), 0);
  assert.equal(await page.getByRole('navigation', { name: 'Main' }).locator('[aria-current=page]').count(), 1);
  assert.match(await page.title(), /compound|structure/i);
  await noOverflow();
});

test('the home page accepts a drug and strength above the fold on a small phone', async () => {
  await page.setViewportSize({width: 320, height: 568});
  await go('/');
  await page.getByRole('main').waitFor();
  const field = page.getByRole('combobox', {name: /drug name/i});
  assert.equal(await field.count(), 1, 'FDA lookup is available without a scroll or a route change');
  const find = byRole('button', 'Find FDA products');
  for (const control of [field, find]) {
    const rect = await control.boundingBox();
    assert.ok(rect && rect.y > 0 && rect.y + rect.height < 568);
    assert.ok(await control.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2));
    }));
  }
  await noOverflow();
  await field.fill('Lipitor 20 mg');
  await field.press('Enter');
  await visible(/1 equivalence group for Lipitor 20 mg/i);
  assert.match(await body(), /NDA020702\/002/);
  await noOverflow();
  assert.equal(await page.evaluate(() => window.scrollY), 0);
});

test('reduced motion keeps the five chapters usable without loading animated graphics or external fonts', async () => {
  const requests = [];
  page.on('request', r => requests.push(r.url()));
  await go('/');
  await page.getByRole('combobox', {name: /drug name/i}).waitFor();
  const chapters = page.getByRole('navigation', { name: 'Introduction chapters' });
  await chapters.getByRole('button').last().click();
  await chapters.locator('button[aria-current=step]:last-child').waitFor();
  assert.equal(await chapters.getByRole('button').last().getAttribute('aria-current'), 'step');
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  assert.ok(!requests.some(url => /capsuleScene|three-core|lenis|fonts\.googleapis|fonts\.gstatic/.test(url)));
  await chapters.getByRole('button').first().click();
  await page.getByRole('combobox', {name: /drug name/i}).waitFor();
  await page.getByRole('link', {name: 'Semglee'}).click();
  await visible(/Interchangeable with Lantus/i);
});

test('chapter controls stay reachable on small screens and the FDA form fits in landscape', async () => {
  await page.setViewportSize({width:390,height:844});
  await go('/');
  const chapters = page.getByRole('navigation', { name: 'Introduction chapters' });
  await chapters.waitFor();
  await chapters.getByRole('button').nth(2).click({timeout:2200});
  await byRole('link', /Explore the aspirin neighborhood/).waitFor();
  await chapters.getByRole('button').first().click();
  await page.setViewportSize({width:780,height:400});
  const field = page.getByRole('combobox', {name:/drug name/i});
  await field.waitFor();
  const box = await field.boundingBox();
  assert.ok(box.y + box.height < 400, 'landscape phone keeps the field visible');
  await noOverflow();
});

test('a theme choice persists on reload and applies to the landing page too', async () => {
  await go('/');
  const hero = page.getByRole('heading', {name: /Compare products/i});
  await hero.waitFor();
  const ink = () => hero.evaluate(el => getComputedStyle(el).color);
  const before = await ink();
  await byRole('button', 'Switch to dark mode').click();
  await byRole('button', 'Switch to light mode').waitFor();
  await page.waitForFunction(value => getComputedStyle(document.querySelector('h1')).color !== value, before);
  const dark = await ink();
  assert.notEqual(dark, before);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await hero.waitFor();
  assert.equal(await ink(), dark);
  await byRole('button', 'Switch to light mode').click();
  await page.waitForFunction(value => getComputedStyle(document.querySelector('h1')).color === value, before);
  assert.equal(await ink(), before);
});

test('a shared comparison shows the rule, its consequence and safety context in the first phone screen', async () => {
  await page.setViewportSize({width: 375, height: 740});
  await go('/alternatives?' + new URLSearchParams({drug:'Cialis 20 mg', first:'NDA021368/003',
    second:'ANDA216932/001', snapshot}));
  const outcome = page.getByText(/No shared TE code/).first();
  await outcome.waitFor();
  for (const element of [outcome, page.getByText(/No verified acquisition cost comparison/).first(),
    page.getByText(/not medical advice/i).first()]) {
    const rect = await element.boundingBox();
    assert.ok(rect && rect.y > 50 && rect.y + rect.height <= 740, 'comparison and caveats are visible on arrival');
  }
  assert.match(await body(), /Orange Book groups/i);
  await page.getByText(/About these records/).first().click();
  assert.match(await body(), /pharmacist or prescriber/i);
  await noOverflow();
});

test('the biologic summary and the examples link to the specific packages behind their numbers', async () => {
  await page.setViewportSize({width:390,height:844});
  await go('/alternatives?drug=Prolia');
  await visible(/lower published pharmacy acquisition cost per ML/i);
  const review = byRole('button', 'Review this pair');
  assert.equal(await review.count(), 1);
  await review.click();
  const evidence = await download(/Download evidence/);
  assert.equal(evidence.first.ndc, '55513071001');
  assert.equal(evidence.second.ndc, '78206019301');
  assert.equal(evidence.result.rule, 'A3');
  await byRole('button', 'Swap products').click();
  await visible(/higher than the first per ML/);
  await page.reload({waitUntil: 'domcontentloaded'});
  const swapped = await download(/Download evidence/);
  assert.equal(swapped.first.ndc, evidence.second.ndc);
  assert.equal(swapped.second.ndc, evidence.first.ndc);
  await go('/alternatives');
  await byRole('button', 'Prolia').first().click();
  await visible(/lower than the first per ML/);
  assert.equal(await page.getByLabel('First product').inputValue(), 'BLA125320/001');
  assert.equal(await page.getByLabel('Second product').inputValue(), 'BLA761444/002');
  await noOverflow();
});

test('FDA name suggestions work with keyboard and pointer without overriding an unrecognized strength', async () => {
  await page.setViewportSize({ width: 375, height: 720 });
  await go('/');
  const form = byRole('search', 'FDA products');
  await form.waitFor();
  const field = form.getByRole('combobox', { name: /drug name/i });
  assert.equal(await field.count(), 1);
  await field.fill('seMg');
  const choice = byRole('option', 'SEMGLEE');
  await choice.waitFor();
  await field.press('Escape');
  assert.equal(await field.inputValue(), 'seMg');
  await field.press('ArrowDown');
  await choice.waitFor();
  // The first arrow reopens the dismissed menu. A second arrow selects the option.
  await field.press('ArrowDown');
  assert.equal(await field.getAttribute('aria-activedescendant'), await choice.getAttribute('id'));
  await field.press('Enter');
  await visible(/biologic family for SEMGLEE/i);
  const lookup = byRole('combobox', /Brand or generic/);
  await lookup.fill('lipit');
  await byRole('option', 'LIPITOR').click();
  await visible(/equivalence groups for LIPITOR/i);
  await lookup.fill('Lipitor 21 mg');
  await lookup.press('Enter');
  await visible(/No match in the loaded indexes/);
  assert.match(await body(), /Lipitor 21 mg/);
  assert.doesNotMatch(await body(), /NDA020702/);
  await noOverflow();
});

test('a changed FDA record with an unchanged snapshot cannot reach the page or the export', async () => {
  const copy = await dataset('substitutability.json');
  const row = copy.groups.flatMap(group => group.mem)
    .find(member => member.a === 'NDA020702' && member.no === '002');
  assert.ok(row?.ndc);
  row.ndc = '00000000000';
  const route = '**/data/substitutability.json*';
  await page.route(route, intercept => intercept.fulfill({ json: copy }));
  await go('/alternatives?drug=Lipitor%2020%20mg');
  await visible(/versions differ|equivalence group for Lipitor/i);
  assert.equal(await byRole('button', 'Retry Orange Book').count(), 1);
  assert.doesNotMatch(await body(), /00000000000|equivalence group for Lipitor/i);
  assert.equal(await byRole('button', /Download evidence/i).count(), 0);
  await page.unroute(route);
  await byRole('button', 'Retry Orange Book').click();
  await visible(/1 equivalence group for Lipitor 20 mg/i);
  assert.doesNotMatch(await body(), /00000000000/);
});

test('a corrupted fingerprint file of the right size is rejected, and the user can retry', async () => {
  const bits = await readFile(new URL('../public/data/fingerprints.bin', import.meta.url));
  bits[bits.length - 1] ^= 1;
  const path = '**/data/fingerprints.bin*';
  await page.route(path, route => route.fulfill({ body: bits, contentType: 'application/octet-stream' }));
  await go('/results?query=Aspirin&type=name');
  await visible(/versions differ|CHEMBL25/);
  assert.match(await body(), /versions differ.*Refresh/i);
  assert.doesNotMatch(await body(), /CHEMBL25|100\.0%/);
  await page.unroute(path);
  await byRole('button', 'Retry search').click();
  await visible('CHEMBL25');
  assert.match(await body(), /VAZALORE\s+CHEMBL25\s+100\.0%/);
});

test('phone FDA records keep the product, presentation and amount together, with every row reachable', async () => {
  await page.setViewportSize({ width: 320, height: 640 });
  await go('/alternatives?drug=Humira');
  await visible(/licensed presentations/i);
  const list = byRole('list', /Purple Book products/i);
  assert.equal(await list.count(), 1);
  const rows = list.getByRole('listitem');
  const family = (await dataset('biologics.json')).groups.find(g => g.mem.some(m => m.t === 'Humira'));
  assert.ok(await rows.count() < family.mem.length);
  const ref = rows.filter({ hasText: 'BLA125057/001' }).first();
  assert.match(await ref.innerText(), /40MG\/0\.8ML/);
  assert.match(await ref.innerText(), /Autoinjector/);
  assert.match(await ref.innerText(), /Reference product/);
  assert.match(await ref.innerText(), /NADAC/);
  await byRole('button', /Show all \d+ products/).click();
  assert.equal(await rows.count(), family.mem.length);
  assert.ok(await rows.evaluateAll(items => items.every(item => item.scrollWidth <= item.clientWidth + 1)));
  await noOverflow();
  await go('/alternatives?drug=Lipitor%2020%20mg');
  const orange = byRole('list', /Orange Book products/i);
  const brand = orange.getByRole('listitem').filter({ hasText: 'NDA020702/002' });
  await brand.waitFor();
  assert.match(await brand.innerText(), /LIPITOR/);
  assert.match(await brand.innerText(), /UPJOHN/);
  assert.match(await brand.innerText(), /TE.*AB/);
  assert.match(await brand.innerText(), /NADAC\s+\$[\d.]+\s*\/\s*EA/);
  await noOverflow();
});

const accessibilityIssues = async () => {
  if (!await page.evaluate(() => Boolean(window.axe))) {
    await page.addScriptTag({ content: await readFile(new URL(import.meta.resolve('axe-core/axe.min.js')), 'utf8') });
  }
  return page.evaluate(async () => {
    await document.fonts.ready;
    const audit = await window.axe.run(document, {
      resultTypes: ['violations'],
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
    });
    return audit.violations.map(issue => [
      issue.id, issue.nodes.length, issue.nodes[0].html.slice(0, 120), issue.nodes[0].failureSummary,
    ]);
  });
};

test('key screens have readable contrast, ordered headings and accessible controls in both themes', async () => {
  const issues = [];
  for (const [route, ready] of [
    ['/', /Compare products\./i],
    ['/alternatives', /Orange Book groups ·/],
    ['/alternatives?drug=Humira', /licensed presentations/i],
    ['/results?query=Aspirin&type=name', 'CHEMBL25'],
    ['/history', /No searches yet/],
  ]) {
    await go(route);
    await visible(ready);
    for (const [width, theme] of [[375, 'light'], [1330, 'dark']]) {
      await page.setViewportSize({ width, height: 810 });
      const switcher = byRole('button', 'Switch to ' + theme + ' mode');
      if (await switcher.count()) await switcher.click();
      await byRole('button', 'Switch to ' + (theme === 'dark' ? 'light' : 'dark') + ' mode').waitFor();
      await page.mouse.move(1, 300);
      await page.keyboard.press('Escape');
      await page.getByRole('heading', { level: 1 }).first().click();
      await page.locator('[role="tooltip"]').waitFor({ state: 'hidden' });
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => Promise.allSettled(document.getAnimations()
        .filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map(animation => animation.finished)));
      for (const issue of await accessibilityIssues()) issues.push([route, theme, ...issue]);
      await noOverflow();
    }
  }
  assert.deepEqual(issues, []);
});

test('public FDA product IDs resolve to the exact presentation before a second product is chosen', async () => {
  await page.setViewportSize({ width: 375, height: 810 });
  await go('/alternatives?drug=nda020702%2F002');
  const record = byRole('region', 'Selected product record');
  await record.waitFor();
  assert.equal(await page.getByLabel('First product').inputValue(), 'NDA020702/002');
  assert.equal(await page.getByLabel('Second product').inputValue(), '');
  assert.match(await record.innerText(), /LIPITOR/);
  assert.match(await record.innerText(), /20MG BASE/);
  assert.match(await record.innerText(), /58151015677/);
  assert.doesNotMatch(await record.innerText(), /NDA020702\/00[134]/i);
  assert.doesNotMatch(await body(), /lower published|higher published/i);
  assert.ok(page.url().includes(snapshot));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await record.waitFor();
  await page.getByLabel('Second product').selectOption('ANDA091226/002');
  const evidence = await download(/Download evidence/);
  assert.equal(evidence.first.productNumber, '002');
  assert.equal(evidence.first.applicationNumber, 'NDA020702');
  await go('/alternatives?drug=BLA761201%2F001');
  await record.waitFor();
  assert.match(await record.innerText(), /Semglee/);
  assert.match(await record.innerText(), /Lantus/);
  assert.match(await record.innerText(), /NADAC unavailable/);
  await noOverflow();
});

test('a complete surveyed NDC opens only its product and an incomplete package number stays unresolved', async () => {
  await go('/alternatives');
  const input = byRole('combobox', /Brand or generic/);
  await input.fill('55513071001');
  await input.press('Enter');
  const selected = byRole('region', 'Selected product record');
  await selected.or(page.getByText(/No match in the loaded indexes/)).first().waitFor();
  assert.equal(await selected.count(), 1);
  assert.match(await selected.innerText(), /BLA125320\/001/);
  assert.match(await selected.innerText(), /55513071001/);
  assert.match(await selected.innerText(), /NADAC \$[\d.]+ \/ ML/);
  assert.equal(await page.getByLabel('Second product').inputValue(), '');
  await go('/alternatives?drug=5551307100');
  await visible(/No match in the loaded indexes/);
  assert.match(await body(), /11-digit/i);
  assert.doesNotMatch(await body(), /BLA125320|Prolia/i);
  await go('/alternatives?drug=58151015677');
  await selected.waitFor();
  assert.match(await selected.innerText(), /NDA020702\/002/);
});

test('freshness warnings identify the source used by the individual results', async () => {
  const purple = (await dataset('biologics.json')).meta.sources.purple_book.date;
  await page.clock.setFixedTime(new Date(Date.parse(meta.generated) + 100 * 86400000));
  const note = byRole('complementary', 'Clinical limitations');
  await go('/alternatives?drug=Humira');
  await visible(/licensed presentations/i);
  assert.ok((await note.innerText()).includes('Purple Book ' + purple.slice(0, 7)));
  await go('/alternatives?drug=Lipitor%2020%20mg');
  await visible(/1 equivalence group for Lipitor/i);
  assert.doesNotMatch(await note.innerText(), /Purple Book/i);
  assert.ok((await note.innerText()).includes('NADAC ' + meta.sources.nadac.date));
  assert.match(await note.innerText(), /acquisition costs may have changed/i);
});

test('a non-default package survives comparison, refresh, reversal and evidence download', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await go('/alternatives?drug=78206015201');
  const selected = byRole('region', 'Selected product record');
  await selected.or(page.getByText(/No match in the loaded indexes/)).first().waitFor();
  assert.equal(await selected.count(), 1);
  assert.match(await selected.innerText(), /NADAC \$3\.97363 \/ EA/);
  assert.equal(await page.getByLabel('First package').inputValue(), '78206015201');
  await page.getByLabel('Second product').selectOption('ANDA090060/001');
  await page.getByLabel('Second package').selectOption('31722052690');
  await page.reload({ waitUntil: 'domcontentloaded' });
  const result = await download(/Download evidence/);
  assert.equal(result.first.ndc, '78206015201');
  assert.equal(result.second.ndc, '31722052690');
  assert.equal(result.first.acquisitionCost, 3.97363);
  assert.ok(Math.abs(result.result.changePercent - (0.04282 / 3.97363 - 1) * 100) < 1e-6);
  assert.ok(!JSON.stringify(result).includes('78206015202'));
  await byRole('button', 'Swap products').click();
  await visible(/higher than the first per EA/);
  const swapped = await download(/Download evidence/);
  assert.equal(swapped.first.ndc, result.second.ndc);
  assert.equal(swapped.second.ndc, result.first.ndc);
  await noOverflow();
  await go('/alternatives?drug=55513071021');
  await selected.waitFor();
  assert.match(await selected.innerText(), /Prolia/);
  assert.equal(await page.getByLabel('First package').inputValue(), '55513071021');
});

test('misspelled FDA names offer manual corrections across both books and preserve the submitted text', async () => {
  await page.setViewportSize({ width: 320, height: 694 });
  await go('/alternatives?drug=Liptor');
  await visible(/No match in the loaded indexes/);
  const field = byRole('combobox', /Brand or generic/);
  assert.equal(await field.inputValue(), 'Liptor');
  assert.doesNotMatch(await body(), /NDA020702/);
  assert.match(await body(), /Check the spelling/);
  await byRole('button', 'LIPITOR').click();
  await visible(/equivalence groups for LIPITOR/i);
  await field.fill('Humria');
  await field.press('Enter');
  await visible(/No match in the loaded indexes/);
  assert.equal(await field.inputValue(), 'Humria');
  await byRole('button', 'HUMIRA').click();
  await visible(/biologic family for HUMIRA/i);
  for (const text of ['Humira 1 mg', 'HUMIR4', 'HUMIR-XR', 'Lipitor 21 mg', 'Liptor 10']) {
    await field.fill(text);
    await field.press('Enter');
    await visible(/No match in the loaded indexes/);
    assert.equal(await byRole('button', /^(LIPITOR|HUMIRA)$/).count(), 0);
  }
  await noOverflow();
});

test('any identified FDA row opens its own product, without silently selecting a partner', async () => {
  for (const [width, query, name, id] of [
    [1250, 'Lipitor 20 mg', 'LIPITOR', 'NDA020702/002'],
    [375, 'Lipitor 20 mg', 'ATORVASTATIN CALCIUM', 'ANDA091226/002'],
    [1250, 'Semglee', 'Semglee', 'BLA761201/001'],
    [375, 'Humira', 'Humira', 'BLA125057/001'],
  ]) {
    await page.setViewportSize({ width, height: 800 });
    await go('/alternatives?drug=' + encodeURIComponent(query));
    await visible(/(equivalence group|biologic family) for /i);
    const rowLink = byRole('link', 'Compare ' + id);
    assert.equal(await rowLink.count(), 1, query + ' ' + id);
    const url = await rowLink.getAttribute('href');
    assert.ok(url.includes(snapshot) && url.includes(encodeURIComponent(id)));
    await rowLink.click();
    await byRole('region', 'Selected product record').waitFor();
    assert.equal(await page.getByLabel('First product').inputValue(), id);
    assert.equal(await page.getByLabel('Second product').inputValue(), '');
    assert.ok((await byRole('region', 'Selected product record').innerText()).includes(name));
    await byRole('button', /Back to all matches/).click();
    assert.equal(await byRole('combobox', /Brand or generic/).inputValue(), query);
    await noOverflow();
  }
});

test('batch review opens only the chosen current record in a separate tab', async () => {
  await go('/alternatives?view=review');
  const input = byRole('textbox', 'FDA product IDs');
  const list = 'NDA021368/003\nBLA761201/001\nNDA999999/999\nprivate-note';
  const outbound = [];
  page.context().on('request', request => {
    if (/NDA021368|BLA761201|NDA999999|private-note/.test(request.url())) outbound.push(request.url());
  });
  await input.fill(list);
  await byRole('button', 'Review IDs').click();
  await visible(/2 of 3 IDs in this snapshot/);
  assert.equal(await byRole('link', /Open .* in a new tab/).count(), 2);
  const action = byRole('link', 'Open BLA761201/001 in a new tab');
  const href = await action.getAttribute('href');
  assert.ok(href.includes(snapshot) && href.includes('BLA761201%2F001'));
  assert.doesNotMatch(href, /NDA021368|NDA999999|private-note/);
  const [next] = await Promise.all([page.waitForEvent('popup'), action.click()]);
  try {
    await next.getByRole('region', { name: 'Selected product record' }).waitFor();
    assert.equal(await next.getByLabel('First product').inputValue(), 'BLA761201/001');
    assert.equal(await next.evaluate(() => window.opener), null);
    assert.doesNotMatch(next.url(), /NDA021368|NDA999999|private-note/);
    assert.equal(await input.inputValue(), list);
    assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('BLA761201')), false);
    assert.deepEqual(outbound, []);
  } finally {
    await next.close();
  }
});

test('a named follow-on is visible before expanding its family and leads the first-product choices', async () => {
  await page.setViewportSize({ width: 360, height: 700 });
  await go('/alternatives?drug=cyltezo');
  await visible(/licensed presentations/i);
  const family = byRole('list', /Purple Book products/i);
  assert.match(await family.getByRole('listitem').first().innerText(), /Cyltezo/);
  await byRole('button', /Compare two products/).click();
  const first = page.getByLabel('First product');
  assert.equal(await first.inputValue(), '');
  assert.match(await first.locator('option').nth(1).innerText(), /Cyltezo/);
  await page.setViewportSize({ width: 1100, height: 700 });
  const row = page.locator('table tbody tr').first();
  assert.match(await row.innerText(), /Cyltezo/);
  await noOverflow();
});

test('second-product choices separate matching presentations and preserve different ones for review', async () => {
  for (const [firstId, match, different] of [
    ['NDA020702/002', 'ANDA091226/002', 'ANDA091226/001'],
    ['BLA125057/001', 'BLA761058/004', 'BLA761058/001'],
  ]) {
    await go('/alternatives?drug=' + encodeURIComponent(firstId));
    await byRole('region', 'Selected product record').waitFor();
    const second = page.getByLabel('Second product');
    assert.equal(await second.inputValue(), '');
    const groups = await second.locator('optgroup').evaluateAll(nodes =>
      nodes.map(g => ({ label: g.label, values: [...g.children].map(o => o.value) })));
    assert.equal(groups.length, 2);
    assert.match(groups[0].label, /^Matching/);
    assert.match(groups[1].label, /different|incomplete/i);
    assert.ok(groups[0].values.includes(match));
    assert.ok(!groups[0].values.includes(different));
    assert.ok(groups[1].values.includes(different));
    await second.selectOption(different);
    await visible(/No verified acquisition cost comparison/);
    assert.match(await body(), /Undetermined/);
    assert.doesNotMatch(await body(), /\d+(\.\d+)?% (lower|higher)/);
    await noOverflow();
  }
});

test('a phone ATC class keeps the ingredient, package range and separate product count together', async () => {
  await page.setViewportSize({ width: 320, height: 650 });
  await go('/alternatives?view=atc&drug=C10AA');
  await byRole('button', /C10AA.*inhibitors/i).click();
  await visible('ATORVASTATIN CALCIUM');
  const list = byRole('list', /Substances in C10AA/);
  assert.equal(await list.count(), 1);
  const current = (await dataset('atc_classes.json')).groups.find(group => group.c === 'C10AA');
  const rows = list.getByRole('listitem');
  assert.equal(await rows.count(), current.mem.length);
  const member = current.mem.find(m => m.i === 'ATORVASTATIN CALCIUM');
  const row = await rows.filter({ hasText: member.i }).innerText();
  assert.ok(member.n > member.product_count);
  assert.ok(row.includes(member.product_count + ' products') && row.includes(member.n + ' packages'));
  assert.ok(row.includes(member.u) && row.includes('$' + member.lo.toFixed(5)));
  const missing = current.mem.find(m => m.lo == null);
  assert.match(await rows.filter({ hasText: missing.i }).innerText(), /NADAC unavailable/);
  assert.match(await body(), /may not substitute based on this class alone/i);
  assert.doesNotMatch(await body(), /Compare two products|\d+(\.\d+)?%/i);
  assert.ok(await rows.evaluateAll(items => items.every(item => item.scrollWidth <= item.clientWidth + 1)));
  await noOverflow();
});
