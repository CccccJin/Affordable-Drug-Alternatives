// Run after npm run build. Defaults to installed Chrome. Set E2E_ENGINE
// to webkit or firefox to use the corresponding Playwright browser build.
// Set SITE_URL to repeat the same read-only checks against GitHub Pages.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test, before, after, beforeEach, afterEach } from 'node:test';
import { chromium, firefox, webkit } from 'playwright-core';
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
const noOverflow = async () => {
  const overflow = await page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll('header, main, footer')]
      .filter(el => el.scrollWidth > el.clientWidth + 1)
      .map(el => [el.tagName, el.scrollWidth, el.clientWidth]));
  assert.deepEqual(overflow, [], 'a section extends past its visible width');
};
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
  const engine = process.env.E2E_ENGINE || 'chromium';
  if (engine === 'chromium') {
    browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', headless: true });
  } else {
    assert.ok(['webkit', 'firefox'].includes(engine), 'E2E_ENGINE must be chromium, webkit or firefox');
    browser = await ({ webkit, firefox })[engine].launch({ headless: true });
  }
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
  assert.equal(evidence.generated, meta.generated);
  assert.equal(evidence.sources.nadac.date, meta.nadac_week);
  assert.match(evidence.links.fda, /fda\.gov/);
  assert.match(evidence.disclaimer, /copay/i);
  assert.equal(evidence.disclaimer, meta.cost_disclaimer);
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
  assert.equal(first.generated, meta.generated);
  assert.equal(first.disclaimer, meta.cost_disclaimer);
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
  await page.getByText('How search works', { exact: true }).click();
  await visible(/Morgan\/Tanimoto.*not medical advice/i);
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
  await lookup.fill('Lipitor 40.0000000000001 mg');
  await lookup.press('Enter');
  await visible(/No match in the loaded indexes.*Lipitor 40\.0000000000001 mg/is);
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
    await visible(text);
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

test('a pending structure search shows progress and cannot take the visitor away from FDA lookup', async () => {
  let ready, release;
  const started = new Promise(resolve => { ready = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/data/compounds.json*', async route => {
    ready();
    await gate;
    await route.continue();
  });
  await go('/search');
  await byRole('textbox', 'Compound name').fill('Aspirin');
  await byRole('button', 'Search compounds').click();
  try {
    await started;
    assert.match(page.url(), /#\/results\?query=Aspirin/);
    const progress = page.getByRole('status').filter({ hasText: /compound library|searching compounds/i });
    await progress.waitFor();
    await byRole('link', 'FDA lookup').click();
    await byRole('heading', 'FDA product lookup').waitFor();
  } finally {
    release();
  }
  await visible(/Orange Book groups/);
  await page.waitForLoadState('networkidle');
  assert.match(page.url(), /#\/alternatives$/);
  assert.equal(await page.evaluate(() => localStorage.getItem('chemical-search-history')), null);
  await byRole('link', 'Structures').click();
  assert.equal(await byRole('textbox', 'Compound name').inputValue(), 'Aspirin');
  await byRole('button', 'Search compounds').click();
  await visible('CHEMBL25');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await visible('CHEMBL25');
  const history = await page.evaluate(() => JSON.parse(localStorage.getItem('chemical-search-history')));
  assert.deepEqual(history.map(h => h.query), ['Aspirin']);
});

test('filtering the result list preserves SMILES case while matching names and identifiers case insensitively', async () => {
  await go('/results?query=C1CCCCC1&type=smiles');
  await visible('CHEMBL15980');
  const field = byRole('textbox', /Filter these results/);
  await field.fill('chembl15980');
  await visible('CHEMBL15980');
  await field.fill('C1CCCCC1');
  await visible('CHEMBL15980');
  await field.fill('c1ccccc1');
  assert.doesNotMatch(await body(), /\bCHEMBL15980\b/);
  await visible('No matches in these results');
  assert.doesNotMatch(await body(), /Nothing in the demo corpus/);
  await field.fill('nSc-406835');
  await visible('CHEMBL15980');
});

test('property filters keep both slider endpoints and allow exact values and open bounds', async () => {
  await page.setViewportSize({ width: 340, height: 780 });
  await go('/search');
  await byRole('textbox', 'Compound name').fill('Aspirin');
  await byRole('button', 'Expand property filters').click();
  const minimum = byRole('spinbutton', 'Molecular weight minimum');
  const maximum = byRole('spinbutton', 'Molecular weight maximum');
  const low = byRole('slider', 'Molecular weight minimum');
  const high = byRole('slider', 'Molecular weight maximum');
  await minimum.waitFor();
  assert.equal(await minimum.count(), 1);
  assert.equal(await maximum.count(), 1);
  assert.equal(await minimum.inputValue(), '');
  await low.press('ArrowRight');
  assert.equal(await minimum.inputValue(), '10');
  assert.equal(await maximum.inputValue(), '');
  await high.press('ArrowLeft');
  assert.equal(await maximum.inputValue(), '990');
  assert.equal(await minimum.inputValue(), '10');
  await minimum.fill('180.12');
  await maximum.fill('180.20');
  await noOverflow();
  await byRole('button', 'Search compounds').click();
  await visible('CHEMBL25');
  const filters = new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
  assert.equal(filters.get('molWeightMin'), '180.12');
  assert.equal(filters.get('molWeightMax'), '180.2');
  await byRole('link', /New search/).click();
  await byRole('button', 'Expand property filters').click();
  assert.equal(await minimum.inputValue(), '180.12');
  await byRole('button', 'Clear molecular weight').click();
  assert.equal(await minimum.inputValue(), '');
  assert.equal(await maximum.inputValue(), '');
  await noOverflow();
});

test('malformed shared ranges cannot silently change a search or trigger a corpus download', async () => {
  const requests = [];
  page.on('request', req => {
    if (/\/(compounds\.json|fingerprints\.bin|descriptors\.json)/.test(req.url())) requests.push(req.url());
  });
  for (const suffix of ['molWeightMin=200&molWeightMax=100', 'molWeightMax=not-a-number', 'hbdMin=1.5',
    'hbaMax=-1', 'rtbMin=1&rtbMin=2', 'psaMax=', 'logpMax=Infinity']) {
    await go('/results?query=Aspirin&type=name&' + suffix);
    await byRole('heading', /Similar compounds/).waitFor();
    await page.getByText(/Check the property filters|CHEMBL25|No compounds found/).first().waitFor();
    assert.match(await body(), /Check the property filters/);
    assert.doesNotMatch(await body(), /CHEMBL25|Nothing in the demo corpus/);
  }
  assert.deepEqual(requests, []);
  await byRole('button', 'Search without property filters').click();
  await visible('CHEMBL25');
  assert.equal(await page.evaluate(() => localStorage.getItem('chemical-search-history')), null);
  await go('/search');
  await byRole('textbox', 'Compound name').fill('Aspirin');
  await byRole('button', 'Expand property filters').click();
  await byRole('spinbutton', 'Molecular weight minimum').fill('240');
  await byRole('spinbutton', 'Molecular weight maximum').fill('180');
  await visible(/Molecular weight minimum.*maximum/i);
  assert.ok(await byRole('button', 'Search compounds').isDisabled());
  await byRole('button', 'Clear all filters').click();
  assert.ok(await byRole('button', 'Search compounds').isEnabled());
});

test('invalid structure links require an explicit new search and never assume a query or mode', async () => {
  const downloads = [];
  page.on('request', req => {
    if (/\/data\//.test(req.url())) downloads.push(req.url());
  });
  for (const args of ['', 'query=%20%09', 'query=Aspirin&query=Atorvastatin', 'query=Aspirin&type=wrong',
    'query=Aspirin&type=smiles&type=name', 'query=Aspirin&ai=no', 'query=Aspirin&ai=false&ai=true',
    'query=Aspirin&threshold=0.62', 'query=Aspirin&molWeigthMax=30']) {
    await go('/results?' + args);
    await byRole('link', /New search/).waitFor();
    assert.match(await body(), /Check the search link/);
    assert.equal(await page.getByRole('tab').count(), 0);
  }
  await go('/results?query=Aspirin&ai=true&hbdMin=0');
  await visible(/ChemBERTa.*not available/);
  assert.equal(await byRole('button', /Retry search/).count(), 0);
  assert.deepEqual(downloads, []);
  await byRole('button', 'Run a structural search').click();
  await visible('CHEMBL25');
  assert.match(page.url(), /ai=false&hbdMin=0/);
  await go('/results?query=Ibuprofen');
  await visible('CHEMBL521');
});

test('a limit outside the slider preset keeps the correct handle and an open opposite end', async () => {
  await go('/search');
  await byRole('textbox', 'Compound name').fill('Aspirin');
  await byRole('button', 'Expand property filters').click();
  const weight = byRole('spinbutton', 'Molecular weight minimum');
  const logLimit = byRole('spinbutton', 'LogP maximum');
  const low = byRole('slider', 'Molecular weight minimum');
  const high = byRole('slider', 'LogP maximum');
  await weight.fill('1240');
  assert.equal(await low.getAttribute('aria-valuenow'), '1240');
  assert.equal(await byRole('slider', 'Molecular weight maximum').getAttribute('aria-valuetext'), 'No maximum');
  await low.press('ArrowRight');
  assert.equal(await weight.inputValue(), '1250');
  assert.equal(await byRole('spinbutton', 'Molecular weight maximum').inputValue(), '');
  await logLimit.pressSequentially('-11.25');
  assert.equal(await high.getAttribute('aria-valuenow'), '-11.25');
  assert.equal(await byRole('slider', 'LogP minimum').getAttribute('aria-valuetext'), 'No minimum');
  await logLimit.fill('');
  await logLimit.press('-');
  await byRole('button', 'Search compounds').click();
  assert.match(page.url(), /#\/search$/);
  await logLimit.fill('-1.2');
  await logLimit.press('Enter');
  await page.waitForURL(/#\/results.*logpMax=-1.2/);
});

test('a small phone shows the structure action immediately and keeps filters usable with reduced motion', async () => {
  await page.setViewportSize({ width: 320, height: 568 });
  await go('/search');
  const submit = byRole('button', 'Search compounds');
  await submit.waitFor();
  const bounds = await submit.boundingBox();
  assert.ok(bounds.y + bounds.height <= 568, 'the whole submit button is in the first viewport');
  const form = byRole('form', 'Compound search');
  assert.equal(await form.evaluate(node => getComputedStyle(node.querySelector('.anim-fade-up')).animationDelay), '0s');
  await byRole('textbox', 'Compound name').fill('Aspirin');
  await byRole('button', 'Expand property filters').click();
  await byRole('spinbutton', 'Molecular weight minimum').fill('120');
  await byRole('spinbutton', 'Rotatable bonds maximum').fill('10');
  await noOverflow();
  await page.mouse.move(1, 200);
  assert.deepEqual(await accessibilityIssues(), []);
  await byRole('button', /Switch to dark mode/).click();
  await byRole('button', /Switch to light mode/).waitFor();
  await page.mouse.move(1, 200);
  await page.keyboard.press('Escape');
  await page.locator('[role=tooltip]').waitFor({ state: 'hidden' });
  assert.deepEqual(await accessibilityIssues(), []);
  await byRole('button', 'Apply filters and search').click();
  await visible('CHEMBL25');
  await noOverflow();
});

test('FDA name filtering agrees across the result count, analytics, return to the list and exported IDs', async () => {
  await go('/results?query=CHEMBL1487&type=name');
  const cards = page.locator('.MuiCard-root').getByText(/^CHEMBL\d+$/);
  await byRole('button', 'Only names in FDA indexes').click();
  const shown = await cards.allInnerTexts();
  assert.ok(shown.length > 0 && shown.length < 9);
  assert.equal(await byRole('tab', 'Compounds (' + shown.length + ')').count(), 1);
  await byRole('tab', 'Analytics').click();
  await visible('Total Compounds');
  assert.ok((await body()).includes(shown.length + '\n\nTotal Compounds'));
  await byRole('tab', /Compounds/).click();
  assert.equal(await byRole('button', 'Show all results').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await cards.allInnerTexts(), shown);
  await byRole('button', 'Export').first().click();
  await byRole('radio', /JSON/).check();
  const data = await download('Export ' + shown.length + ' compounds');
  assert.equal(data.metadata.totalCompounds, shown.length);
  assert.deepEqual(data.compounds.map(row => row.chembl_id), shown);
  await byRole('textbox', /Filter these results/).fill('CHEMBL1790017');
  await visible(/No matches in these results/);
  await byRole('button', 'Show all results').click();
  await visible('CHEMBL1790017');
  assert.equal(await cards.count(), 1);
});

test('a property exclusion explains the empty result and lets the visitor remove one or all limits', async () => {
  await page.setViewportSize({ width: 320, height: 680 });
  await go('/results?query=Aspirin&type=name&molWeightMax=10&hbdMin=0');
  await visible(/No compounds found|structural matches were excluded/);
  assert.match(await body(), /All \d+ structural matches were excluded by the property filters/);
  assert.doesNotMatch(await body(), /Tanimoto threshold|Nothing in the demo corpus/);
  assert.equal(await byRole('tab', /Analytics/).count(), 0);
  await byRole('button', 'Remove Molecular weight ≤ 10 g/mol').click();
  await visible('CHEMBL25');
  assert.doesNotMatch(page.url(), /molWeightMax/);
  assert.match(page.url(), /hbdMin=0/);
  await noOverflow();
  await page.goBack();
  await visible(/All \d+ structural matches were excluded/);
  await byRole('button', 'Search without property filters').click();
  await visible('CHEMBL25');
  assert.doesNotMatch(page.url(), /molWeightMax|hbdMin/);
  assert.equal(await page.evaluate(() => localStorage.getItem('chemical-search-history')), null);
  await byRole('link', /New search/).click();
  await byRole('textbox', 'Compound name').waitFor();
  assert.equal(await byRole('textbox', 'Compound name').inputValue(), 'Aspirin');
});

test('a compound card loads measured properties on demand, distinguishes a failed file and retries once', async () => {
  let requests = 0;
  await page.route('**/data/descriptors.json', route => ++requests === 1
    ? route.fulfill({ status: 503, body: 'unavailable' }) : route.continue());
  await page.setViewportSize({ width: 340, height: 744 });
  await go('/results?query=Aspirin');
  await visible('CHEMBL25');
  const aspirin = page.locator('.MuiCard-root').filter({ has: page.getByText('CHEMBL25', { exact: true }) });
  assert.equal(requests, 0);
  await aspirin.getByRole('button', { name: 'Properties' }).click();
  await aspirin.getByText(/Properties unavailable|Mol\. weight/).waitFor();
  assert.equal(requests, 1);
  assert.doesNotMatch(await aspirin.innerText(), /N\/A|Not recorded/);
  await aspirin.getByRole('button', { name: /Retry properties/i }).click();
  await aspirin.getByText('180.16 g/mol').waitFor();
  assert.match(await aspirin.innerText(), /1\.31/);
  await aspirin.getByRole('button', { name: 'View details' }).click();
  await page.getByRole('dialog').getByText('180.16 g/mol').waitFor();
  await page.keyboard.press('Escape');
  await byRole('tab', 'Analytics').click();
  await byRole('button', 'Weight').waitFor();
  await byRole('tab', /Compounds/).click();
  await aspirin.getByRole('button', { name: 'Properties' }).click();
  await aspirin.getByText('180.16 g/mol').waitFor();
  assert.equal(requests, 2);
  await noOverflow();
});

test('a failed weight sort says which order is shown and retry reorders the data and export', async () => {
  let requests = 0;
  await page.route('**/data/descriptors.json', route => ++requests === 1
    ? route.fulfill({ status: 503, body: 'unavailable' }) : route.continue());
  await go('/results?query=Aspirin');
  await visible('CHEMBL25');
  const ids = page.locator('.MuiCard-root').getByText(/^CHEMBL\d+$/);
  await byRole('combobox', 'Sort by').click();
  const failed = page.waitForResponse(r => r.url().includes('descriptors.json') && r.status() === 503);
  await byRole('option', 'Molecular weight').click();
  await failed;
  await page.waitForLoadState('networkidle');
  assert.match(await body(), /Weight sorting has not been applied.*similarity order/i);
  assert.equal(await ids.first().innerText(), 'CHEMBL25');
  await byRole('button', 'Retry properties').click();
  await page.waitForFunction(() => document.querySelector('.MuiCard-root')?.innerText.includes('CHEMBL289559'));
  assert.doesNotMatch(await body(), /sorting has not been applied/i);
  const firstPage = await ids.allInnerTexts();
  await byRole('button', 'Export').first().click();
  await byRole('radio', /JSON/).check();
  const data = await download(/Export \d+ compounds/);
  assert.deepEqual(data.compounds.slice(0, 20).map(row => row.chembl_id), firstPage);
  const weights = data.compounds.map(row => row.properties.molecular_weight);
  assert.ok(weights.every(Number.isFinite));
  assert.deepEqual(weights, [...weights].sort((a, b) => a - b));
  assert.equal(requests, 2);
});

test('corrupt or obsolete local records do not break history or change a saved query', async () => {
  const requests = [];
  page.on('request', r => { if (/\/data\//.test(r.url())) requests.push(r.url()); });
  await page.setViewportSize({ width: 320, height: 670 });
  await page.addInitScript(() => {
    const entry = { id: 'ok', type: 'name', query: 'Aspirin', timestamp: Date.now(), filters: { hbdMin: 0, molWeightMax: 185 } };
    localStorage.setItem('chemical-search-history', JSON.stringify([
      null, false, 'old', { ...entry, id: 'invalid', type: 'formula' },
      { ...entry, id: 'bad', query: { bad: 'string' } },
      { ...entry, id: 'bad-filter', filters: { molWeightMin: 12, molWeightMax: 10 } },
      { ...entry, id: 'unknown', filters: { bogus: 'bad' } },
      { ...entry, id: 'wrong', filters: { logpMin: '-3' } },
      { ...entry, id: 'missing', timestamp: null }, entry, entry,
    ]));
    localStorage.setItem('chemical-search-favorites', JSON.stringify(['CHEMBL25', '', 'bad', 'CHEMBL25', null]));
  });
  await go('/history');
  await page.waitForLoadState('networkidle');
  assert.match(await body(), /Search history/);
  const list = page.getByRole('listitem');
  assert.equal(await list.count(), 1);
  assert.match(await list.innerText(), /Molecular weight ≤ 185 g\/mol/);
  assert.match(await list.innerText(), /H-bond donors ≥ 0/);
  assert.equal(await byRole('button', 'CHEMBL25').count(), 1);
  assert.deepEqual(requests, []);
  await noOverflow();
  await list.getByRole('button', { name: /Aspirin/ }).first().click();
  await visible('CHEMBL25');
  const applied = new URLSearchParams(page.url().split('#/results?')[1]);
  assert.equal(applied.get('molWeightMax'), '185');
  assert.equal(applied.get('hbdMin'), '0');
});

test('two tabs reflect new searches and clearing one history cannot resurrect it from another tab', async () => {
  await go('/history');
  await visible(/No searches yet/);
  const popup = page.waitForEvent('popup');
  await page.evaluate(() => window.open('#/search', '_blank'));
  const second = await popup;
  second.setDefaultTimeout(process.env.SITE_URL ? 35000 : 10000);
  try {
    const search = async name => {
      await second.getByRole('textbox', { name: 'Compound name' }).fill(name);
      await second.getByRole('button', { name: 'Search compounds' }).click();
      await second.getByRole('button', { name: 'View details' }).first().waitFor();
    };
    await search('Aspirin');
    await page.waitForFunction(() => localStorage.getItem('chemical-search-history')?.includes('Aspirin'));
    await page.getByRole('listitem').getByText('Aspirin').waitFor();
    await byRole('button', 'Clear history').click();
    await visible(/No searches yet/);
    await second.getByRole('link', { name: /New search/ }).click();
    await search('Ibuprofen');
    await page.getByRole('listitem').getByText(/Ibuprofen/).waitFor();
    assert.doesNotMatch(await body(), /Aspirin/);
    assert.equal(await page.getByRole('listitem').count(), 1);
    const ibuprofen = second.locator('.MuiCard-root').filter({ has: second.getByText('CHEMBL521', { exact: true }) });
    await ibuprofen.getByRole('button', { name: 'Add to favorites' }).click();
    await byRole('button', 'CHEMBL521').waitFor();
    await byRole('button', 'CHEMBL521').press('Delete');
    await second.getByRole('button', { name: 'Remove from favorites' }).waitFor({ state: 'hidden' });
  } finally {
    await second.close();
  }
});

test('disabled browser storage is disclosed and still lets the visitor search, save and clear in this tab', async () => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true, get() { throw new DOMException('Storage disabled', 'SecurityError'); },
    });
  });
  await go('/search');
  await byRole('textbox', 'Compound name').fill('Aspirin');
  await byRole('button', 'Search compounds').click();
  await visible('CHEMBL25');
  await byRole('button', 'Add to favorites').first().click();
  await byRole('link', 'History').click();
  await page.getByRole('listitem').getByText('Aspirin').waitFor();
  assert.match(await body(), /only in this tab/i);
  assert.doesNotMatch(await body(), /Stored on this device|History is saved locally/i);
  await byRole('button', 'Clear history').click();
  await visible(/No searches yet/);
  await byRole('button', 'CHEMBL25').press('Delete');
  assert.doesNotMatch(await body(), /CHEMBL25/);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await visible(/No searches yet/);
  assert.doesNotMatch(await body(), /Aspirin|CHEMBL25/);
});

test('saving structure searches can be paused before submission and resumed without reviving earlier entries', async () => {
  await go('/search');
  const remember = byRole('checkbox', 'Remember structure searches');
  await byRole('textbox', 'Compound name').waitFor();
  assert.equal(await remember.count(), 1);
  assert.ok(await remember.isChecked());
  await remember.uncheck();
  await page.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await remember.isChecked(), false);
  await byRole('textbox', 'Compound name').fill('Aspirin');
  await byRole('button', 'Search compounds').click();
  await visible('CHEMBL25');
  await byRole('link', 'History').click();
  await visible(/No searches yet/);
  assert.equal(await page.evaluate(() => localStorage.getItem('chemical-search-history')), null);
  assert.doesNotMatch(await body(), /Aspirin/);
  await remember.check();
  await byRole('link', 'Structures').click();
  await byRole('textbox', 'Compound name').fill('Ibuprofen');
  await byRole('button', 'Search compounds').click();
  await visible('CHEMBL521');
  await byRole('link', 'History').click();
  await page.getByRole('listitem').getByText('Ibuprofen').waitFor();
  await remember.uncheck();
  await visible('Ibuprofen');
  await byRole('button', 'Clear history').click();
  await visible(/No searches yet/);
  assert.doesNotMatch(await body(), /Aspirin|Ibuprofen/);
});

test('a saved search and a favorite can be removed separately without exposing, copying or rerunning another entry', async () => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', 'yes');
    const rows = Array.from({ length: 11 }, (_, index) => ({
      id: String(index), query: index === 0 ? 'C'.repeat(135) : 'CHEMBL' + index,
      type: index ? 'name' : 'smiles', timestamp: Date.now() - index * 60000,
    }));
    localStorage.setItem('chemical-search-history', JSON.stringify(rows));
    localStorage.setItem('chemical-search-favorites', JSON.stringify(['CHEMBL25', 'CHEMBL521']));
  });
  await go('/history');
  await visible('Favorite compounds');
  const searches = page.getByRole('listitem');
  assert.equal(await searches.count(), 10);
  assert.equal(await byRole('button', 'Remove search 1').count(), 1);
  await noOverflow();
  assert.deepEqual(await accessibilityIssues(), []);
  await byRole('button', 'Remove search 1').press('Enter');
  assert.equal(await searches.count(), 9);
  await byRole('button', 'Remove CHEMBL25 from favorites').press('Space');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await visible('Favorite compounds');
  assert.equal(await searches.count(), 9);
  assert.doesNotMatch(await body(), /C{50}|CHEMBL25|CHEMBL10\b/);
  await byRole('button', 'CHEMBL521').waitFor();
  assert.match(page.url(), /#\/history$/);
  await noOverflow();
});

test('fingerprint ties keep the exact ChEMBL selection first and distinguish a SMILES match from identity', async () => {
  const ids = page.locator('.MuiCard-root').getByText(/^CHEMBL\d+$/);
  await go('/results?query=Ibuprofen&type=name');
  await visible('CHEMBL521');
  assert.equal(await ids.first().innerText(), 'CHEMBL521');
  const cards = page.locator('.MuiCard-root');
  assert.match(await cards.first().innerText(), /Query record/);
  assert.doesNotMatch(await cards.nth(1).innerText(), /Query record/);
  assert.match(await body(), /100%.*fingerprint.*different/i);
  await go('/results?query=CHEMBL521234&type=name');
  await visible('CHEMBL521234');
  assert.equal(await ids.first().innerText(), 'CHEMBL521234');
  assert.equal(await page.getByText('Query record', { exact: true }).count(), 1);
  const duplicate = (await dataset('compounds.json')).find(c => c.id === 'CHEMBL521234');
  await go('/results?type=smiles&query=' + encodeURIComponent(duplicate.s));
  await visible('CHEMBL2368597');
  await visible('Exact SMILES');
  assert.equal(await page.getByText('Exact SMILES', { exact: true }).count(), 2);
  assert.equal(await page.getByText('Query record', { exact: true }).count(), 0);
  await noOverflow();
});

test('a drawing outage keeps search results local and one retry restores every visible structure', async () => {
  const external = [];
  let attempts = 0;
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname.endsWith('RDKit_minimal.js') && ++attempts === 1)
      return route.fulfill({ status: 503, body: 'maintenance' });
    return route.continue();
  });
  await go('/results?query=CHEMBL1487&type=name');
  await visible('CHEMBL1487');
  // The network can become idle during the local fingerprint scan, before
  // any drawing has requested RDKit. Wait for the actual failure state.
  const retry = byRole('button', /Retry drawings/).first();
  await retry.waitFor();
  assert.deepEqual(external, []);
  assert.equal(attempts, 1);
  await retry.click();
  await byRole('img', 'Chemical structure of ATORVASTATIN').first().waitFor();
  await page.waitForFunction(() => document.querySelectorAll('.MuiCard-root [role="img"] svg').length === 9);
  assert.equal(await byRole('button', /Retry drawings/).count(), 0);
  assert.equal(attempts, 2);
  assert.deepEqual(external, []);
});

test('incompatible RDKit files cannot draw or score and can be retried locally without a reload', async () => {
  let scripts = 0, modules = 0;
  await page.route('**/rdkit/RDKit_minimal.js*', async route => {
    if (++scripts !== 1) return route.continue();
    const response = await route.fetch();
    // An older script can still run. It must match the build before it executes.
    await route.fulfill({ response, body: '// different build\n' + await response.text() });
  });
  await page.route('**/rdkit/RDKit_minimal.wasm', route => ++modules === 1
    ? route.fulfill({ status: 200, contentType: 'application/wasm', body: Buffer.alloc(16) })
    : route.continue());
  await go('/results?query=CHEMBL1487&type=name');
  await visible('CHEMBL1487');
  const retry = byRole('button', /Retry drawings/).first();
  await retry.waitFor();
  assert.equal(modules, 0, 'a modified script must never start the WASM module');
  const failure = page.waitForRequest(r => r.url().includes('RDKit_minimal.wasm'));
  await retry.click();
  await failure;
  await retry.waitFor();
  assert.equal(await page.getByRole('img', { name: /Chemical structure/ }).count(), 0);
  await retry.click();
  await byRole('img', 'Chemical structure of ATORVASTATIN').first().waitFor();
  assert.equal(scripts, 2);
  assert.equal(modules, 2);
});

async function contrast(graph, kind = 'molecule') {
  return graph.evaluate((root, kind) => {
    const rgb = color => color.match(/[\d.]+/g)?.map(Number);
    const light = values => values.slice(0, 3).reduce((level, channel, index) => {
      const v = channel / 255;
      return level + [0.2126, 0.7152, 0.0722][index] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    }, 0);
    let a = 0;
    const surface = [0, 0, 0];
    for (let el = root; el && a < 1; el = el.parentElement) {
      const rgba = rgb(getComputedStyle(el).backgroundColor);
      const opacity = (rgba[3] ?? 1) * (1 - a);
      for (let i = 0; i < 3; i++) surface[i] += rgba[i] * opacity;
      a += opacity;
    }
    const bg = light(surface);
    const colors = kind === 'text' ? new Set([getComputedStyle(root).color])
      : kind === 'labels' ? new Set([...root.querySelectorAll('svg text')].map(label => getComputedStyle(label).fill))
      : new Set([...root.querySelectorAll('path')].flatMap(path => {
        const style = getComputedStyle(path);
        return [style.fill, style.stroke].filter(c => c !== 'none');
      }));
    if (colors.size < (kind === 'molecule' ? 3 : 1)) return 0;
    return Math.min(...[...colors].map(c => {
      const fg = light(rgb(c));
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    }));
  }, kind);
}

test('molecular bonds and atom labels remain legible in both themes and fit in a phone dialog', async () => {
  await page.setViewportSize({ width: 320, height: 610 });
  await go('/results?query=CHEMBL1487');
  const picture = byRole('img', 'Chemical structure of ATORVASTATIN').first();
  await picture.waitFor();
  for (const mode of ['dark', 'light']) {
    await byRole('button', 'Switch to ' + mode + ' mode').click();
    assert.ok(await contrast(picture) >= 3, mode + ' card');
    await byRole('button', 'View details').first().click();
    const dialog = page.getByRole('dialog');
    const enlarged = dialog.getByRole('img', { name: /Chemical structure of/ });
    await enlarged.waitFor();
    assert.equal(await dialog.getByRole('img').count(), 1, 'each drawing has just one accessible name');
    assert.ok(await contrast(enlarged) >= 3, mode + ' dialog');
    await dialog.getByRole('table').waitFor();
    assert.ok(await dialog.locator('.MuiDialogContent-root').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert.ok(await enlarged.evaluate(el => el.querySelector('svg').getBoundingClientRect().width <= el.parentElement.clientWidth + 1));
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await noOverflow();
  }
});

test('SDF generation reports one renderer outage and retry writes every selected ChEMBL record', async () => {
  let attempts = 0;
  const path = '**/rdkit/RDKit_minimal.js*';
  await page.route(path, route => {
    attempts++;
    return route.fulfill({ status: 503, body: 'offline' });
  });
  await go('/results?query=CHEMBL1487');
  await byRole('button', /Retry drawings/).first().waitFor();
  const ids = await page.locator('.MuiCard-root').getByText(/^CHEMBL\d+$/).allInnerTexts();
  const before = attempts;
  await byRole('button', 'Export').first().click();
  await byRole('radio', /SDF/).check();
  const save = byRole('button', 'Export ' + ids.length + ' compounds');
  await save.click();
  await page.getByRole('dialog').getByRole('alert').filter({ hasText: /Cannot load RDKit|No structure could/ }).waitFor();
  assert.equal(attempts - before, 1);
  assert.match(await page.getByRole('dialog').innerText(), /Cannot load RDKit/);
  await page.unroute(path);
  const pending = page.waitForEvent('download');
  await save.click();
  const data = await readFile(await (await pending).path(), 'utf8');
  const structures = data.split(/^\$\$\$\$\r?\n/gm).filter(Boolean);
  assert.deepEqual(structures.map(record => record.split('\n')[0]), ids);
  for (const record of structures) {
    assert.match(record, /V[23]000[\s\S]*M  END/);
    assert.match(record, /<Molecular_Weight>\n\d+\.\d+/);
  }
});

test('plain SMILES rejects discarded text before scoring but accepts a valid spelling outside the cache', async () => {
  const downloads = [];
  page.on('request', r => {
    if (/\/(?:data|rdkit)\//.test(r.url())) downloads.push(r.url());
  });
  await go('/results?type=smiles&query=CCO%20unrelated%20text');
  await byRole('heading', 'Similar compounds').waitFor();
  assert.match(await body(), /one plain SMILES string/i);
  assert.deepEqual(downloads, []);
  await byRole('link', /New search/).click();
  await byRole('button', 'SMILES string').click();
  const field = byRole('textbox', 'SMILES string');
  await field.fill('C C C');
  await visible(/one plain SMILES string/i);
  assert.ok(await byRole('button', 'Search compounds').isDisabled());
  await field.fill('  CC(=O)Oc1ccccc1C(O)=O  ');
  await field.press('Enter');
  await visible('CHEMBL25');
  const first = page.locator('.MuiCard-root').first();
  assert.match(await first.innerText(), /VAZALORE\s+CHEMBL25\s+100\.0%/);
  assert.doesNotMatch(await first.innerText(), /Exact SMILES|Query record/);
  assert.equal(downloads.filter(url => url.includes('RDKit_minimal.wasm')).length, 1);
});

test('a slower Orange Book cannot flash unrelated warnings or push the footer out of the first screen', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/data/substitutability.json*', async route => { await gate; await route.continue(); });
  await page.setViewportSize({ width: 1360, height: 842 });
  const firstSource = page.waitForResponse(r => r.url().includes('biologics.json'));
  await go('/alternatives?drug=Lipitor%2020%20mg');
  const about = page.getByText('About these records', { exact: true });
  let before;
  try {
    await (await firstSource).finished();
    await visible(/Loading records/);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    before = (await about.boundingBox()).y;
    assert.ok((await page.locator('footer').boundingBox()).y >= 842, 'reserve the results area during lookup');
    assert.doesNotMatch(await body(), /Purple Book 20\d\d-|No match in the loaded/);
  } finally {
    release();
  }
  await visible(/1 equivalence group for Lipitor 20 mg/i);
  assert.ok(Math.abs((await about.boundingBox()).y - before) < 2);
  await noOverflow();
});

test('ambiguous FDA links never pick an arbitrary product, package, snapshot or lookup mode', async () => {
  const requests = [];
  page.on('request', r => { if (r.url().includes('/data/')) requests.push(r.url()); });
  const pair = new URLSearchParams({ drug: 'Prolia', first: 'BLA125320/001', second: 'BLA761444/002', snapshot });
  const unsafe = [
    pair + '&first=BLA761444%2F002', pair + '&snapshot=other', pair + '&drug=Semglee',
    pair + '&firstNdc=55513071021&firstNdc=55513071001', pair + '&second=',
    pair + '&firstNDC=55513071021', pair + '&view=atc', 'drug=Humira&view=review',
    'view=atc&view=review', 'view=unknown', 'first=BLA125320%2F001&snapshot=' + snapshot,
    'drug=Humira&second=BLA761444%2F002', 'drug=Prolia&firstNdc=55513071021',
    'drug=Prolia&first=BLA125320%2F001&secondNdc=78206019301&snapshot=' + snapshot,
  ];
  for (const args of unsafe) {
    await go('/alternatives?' + args);
    await page.getByRole('main').getByRole('heading', { level: 1 }).waitFor();
    assert.match(await body(), /Check the lookup link/);
    assert.equal(await byRole('button', /Download evidence/).count(), 0);
    assert.doesNotMatch(await body(), /\d+(\.\d+)?%|per (EA|ML|GM)\b/);
    await noOverflow();
  }
  assert.deepEqual(requests, []);
  await byRole('button', 'Start a new FDA lookup').click();
  await byRole('combobox', /Brand or generic/).waitFor();
  assert.equal(await byRole('combobox', /Brand or generic/).inputValue(), '');
  assert.match(page.url(), /#\/alternatives$/);
});

test('batch review shows changes to other packages without implying a change to the default NDC', async () => {
  await page.setViewportSize({ width: 320, height: 660 });
  await go('/alternatives?view=review');
  await byRole('textbox', 'FDA product IDs').fill('NDA020788/001');
  await byRole('button', 'Review IDs').click();
  const exported = await download('Download review');
  assert.equal(exported.schema, 'fda-product-review/v2');
  const quote = exported.records[0].current.otherPackages[0];
  assert.equal(quote.ndc, '78206015201');
  quote.acquisitionCost = 5.25;
  exported.snapshot = '0000000000000000';
  await page.locator('input[type=file]').setInputFiles({
    name: 'prior.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)),
  });
  await visible(/0000000000000000/);
  await byRole('button', 'Review IDs').click();
  await visible('Changed');
  await visible(/NDC 78206015201/);
  await visible(/Previous.*\$5\.25000 per EA/);
  await visible(/Current.*\$3\.97363 per EA/);
  assert.doesNotMatch(await body(), /3\.58941 per EA →/);
  assert.deepEqual((await download('Download review')).records[0].changed, ['otherPackages']);
  await noOverflow();
});

test('a full 200-product review with the most packages can be downloaded, compared and imported again', async () => {
  const ids = [...new Set(groups.flatMap(g => g.mem)
    .sort((a, b) => (b.other_packages?.length ?? 0) - (a.other_packages?.length ?? 0))
    .map(m => m.a + '/' + m.no))].slice(0, 200);
  assert.equal(ids.length, 200);
  await go('/alternatives?view=review');
  await byRole('textbox', 'FDA product IDs').fill(ids.join('\n'));
  await byRole('button', 'Review IDs').click();
  await visible(/200 of 200 IDs/);
  for (let i = 0; i < 2; i++) {
    const exported = await download('Download review');
    assert.deepEqual(exported.records.map(row => row.id), ids);
    const buffer = Buffer.from(JSON.stringify(exported));
    assert.ok(buffer.length <= 1024 * 1024);
    await page.locator('input[type=file]').setInputFiles({
      name: 'compare.json', mimeType: 'application/json', buffer,
    });
    await visible(/Comparing with/);
    await byRole('button', 'Review IDs').click();
    await visible('Unchanged');
    assert.equal(await page.getByText('Unchanged', { exact: true }).count(), 200);
  }
});

test('a missing FDA page script offers a reload at the same link and leaves navigation available', async () => {
  const route = '/alternatives?drug=Lipitor%2020%20mg';
  const unavailable = /\/assets\/CheaperAlternatives-[^/]+\.js(?:\?|$)/;
  await page.route(unavailable, r => r.fulfill({ status: 503, body: 'unavailable' }));
  await go(route);
  await byRole('heading', 'This page could not load').waitFor();
  assert.equal(new URL(page.url()).hash, '#' + route);
  await byRole('link', 'History').click();
  await byRole('heading', 'Search history').waitFor();
  await page.goBack();
  await byRole('heading', 'This page could not load').waitFor();
  await page.unroute(unavailable);
  await byRole('button', 'Reload page').click();
  await visible(/1 equivalence group for Lipitor 20 mg/i);
  assert.equal(new URL(page.url()).hash, '#' + route);
  await noOverflow();
});

test('a missing analytics script leaves the filtered compound list and downloads usable', async () => {
  await page.route(/\/assets\/AnalyticsDashboard-[^/]+\.js(?:\?|$)/,
    r => r.fulfill({ status: 503, body: 'unavailable' }));
  await go('/results?query=Aspirin&type=name');
  await visible('CHEMBL25');
  await byRole('textbox', /Filter these results/).fill('CHEMBL25');
  await byRole('tab', 'Compounds (1)').waitFor();
  await byRole('tab', 'Analytics').click();
  await visible(/Analytics could not load/);
  await byRole('tab', 'Compounds (1)').click();
  await visible('CHEMBL25');
  assert.equal(await byRole('textbox', /Filter these results/).inputValue(), 'CHEMBL25');
  await byRole('button', 'Export').first().click();
  await byRole('radio', /JSON/).check();
  const data = await download('Export 1 compound');
  assert.deepEqual(data.compounds.map(row => row.chembl_id), ['CHEMBL25']);
  await noOverflow();
});

test('a missing embedded structure search does not replace the FDA form on the home page', async () => {
  await page.route(/\/assets\/SearchForm-[^/]+\.js(?:\?|$)/,
    r => r.fulfill({ status: 503, body: 'unavailable' }));
  await go('/');
  await byRole('search', 'FDA products').waitFor();
  await page.locator('footer').scrollIntoViewIfNeeded();
  await visible(/Structure search could not load/);
  const field = byRole('search', 'FDA products').getByRole('combobox');
  await field.fill('Lipitor 20 mg');
  await field.press('Enter');
  await visible(/1 equivalence group for Lipitor 20 mg/i);
});

test('an unavailable sample drawing cannot disable the five introduction chapters', async () => {
  await page.route(/\/assets\/aspirin-[^/]+\.svg(?:\?|$)/,
    r => r.fulfill({ status: 503, body: 'unavailable' }));
  await go('/');
  const chapters = byRole('navigation', 'Introduction chapters');
  await chapters.getByRole('button').nth(1).click();
  await visible('Drawing unavailable');
  await chapters.getByRole('button').first().click();
  await byRole('search', 'FDA products').waitFor();
  await noOverflow();
});

test('if the entry script fails the static document provides a way to reload the exact link', async () => {
  await page.setViewportSize({ width: 320, height: 560 });
  await page.route(/\/assets\/index-[^/]+\.js(?:\?|$)/,
    r => r.fulfill({ status: 503, body: 'unavailable' }), { times: 1 });
  const route = '/alternatives?drug=Semglee';
  await go(route);
  await byRole('heading', 'ChemSearch is taking longer than expected').waitFor();
  await noOverflow();
  await byRole('button', 'Reload page').click();
  await visible(/biologic family for Semglee/i);
  assert.equal(new URL(page.url()).hash, '#' + route);
  assert.equal(await byRole('button', 'Reload page').count(), 0);
});

test('paging through compounds moves focus to the first new results above the fold on a phone', async () => {
  await page.setViewportSize({ width: 360, height: 720 });
  await go('/results?query=Aspirin&type=name');
  await visible('CHEMBL25');
  const next = byRole('button', /Go to next page/i);
  await next.scrollIntoViewIfNeeded();
  await next.focus();
  await page.keyboard.press('Enter');
  const heading = page.getByRole('main').getByRole('heading', { level: 2 }).first();
  await page.getByText('CHEMBL25', { exact: true }).waitFor({ state: 'detached' });
  const position = await heading.boundingBox();
  assert.ok(position.y >= 50 && position.y < 300, 'page 2 should start below the sticky header');
  const region = byRole('region', 'Compounds 21 to 40 of 50');
  assert.ok(await region.evaluate(node => node === document.activeElement));
  await page.keyboard.press('Tab');
  assert.ok(await region.evaluate(node => node.contains(document.activeElement)));
  await byRole('button', /Go to next page/i).click();
  await byRole('region', 'Compounds 41 to 50 of 50').waitFor();
  assert.ok((await heading.boundingBox()).y < 300);
  await noOverflow();
});

test('the first compound and the structural similarity warning both fit on a small phone', async () => {
  await page.setViewportSize({ width: 320, height: 600 });
  await go('/results?query=Aspirin&type=name');
  await visible('CHEMBL25');
  for (const item of [
    page.getByText(/Structural similarity does not establish/i).first(),
    page.getByText(/Nothing on this page is medical advice/i).first(),
    byRole('button', 'Export').first(),
    page.getByText('CHEMBL25', { exact: true }).first(),
  ]) {
    const bounds = await item.boundingBox();
    assert.ok(bounds && bounds.y >= 50 && bounds.y + bounds.height <= 600,
      'expected ' + await item.innerText() + ' on screen, got ' + JSON.stringify(bounds));
  }
  await noOverflow();
  const sort = byRole('combobox', /Sort by/);
  await sort.click();
  await byRole('option', 'Compound name').click();
  await byRole('textbox', /Filter these results/).fill('CHEMBL25');
  await byRole('tab', 'Compounds (1)').waitFor();
  await noOverflow();
});

test('keyboard users can skip the sticky navigation without changing or resubmitting the shared link', async () => {
  const route = '/alternatives?drug=Lipitor%2020%20mg';
  const requests = [];
  page.on('request', r => { if (r.url().endsWith('/substitutability.json')) requests.push(r.url()); });
  await go(route);
  await visible(/1 equivalence group for Lipitor 20 mg/i);
  await page.keyboard.press('Tab');
  const focused = () => page.evaluate(() => document.activeElement.innerText);
  assert.equal(await focused(), 'Skip to content');
  await page.keyboard.press('Enter');
  assert.equal(new URL(page.url()).hash, '#' + route);
  assert.ok(await page.getByRole('main').evaluate(node => document.activeElement === node));
  await page.keyboard.press('Tab');
  assert.equal(await focused(), 'FDA products');
  assert.equal(requests.length, 1);
});

test('a long unrecognized link wraps on a narrow phone without hiding the recovery links', async () => {
  await page.setViewportSize({ width: 320, height: 670 });
  const path = '/lost/' + 'Abc1234'.repeat(25);
  await go(path);
  await visible('#' + path);
  await noOverflow();
  await byRole('link', 'Therapeutic equivalence').click();
  await byRole('tab', 'FDA products').waitFor();
});

test('a many-strength FDA lookup can narrow complete groups without mixing TE codes or product choices', async () => {
  await page.setViewportSize({ width: 375, height: 740 });
  await go('/alternatives?drug=Levothyroxine');
  await visible(/48 equivalence groups for Levothyroxine/);
  const headers = byRole('heading', 'LEVOTHYROXINE SODIUM');
  assert.equal(await headers.count(), 4);
  await visible(/Showing 4 of 48/);
  const narrow = byRole('combobox', 'Strength, form and route');
  assert.equal(await narrow.locator('option').count(), 13);
  await narrow.selectOption({ label: '0.1MG · TABLET · ORAL' });
  const list = await body();
  // A native select's innerText includes every option, even unselected ones.
  // Check the actual group labels, in which the form comes before the strength.
  assert.doesNotMatch(list, /TABLET · ORAL · 0\.025MG/);
  assert.equal(list.match(/TABLET · ORAL · 0\.1MG/g)?.length, 4);
  for (const code of ['AB1', 'AB2', 'AB3', 'AB4']) assert.ok(list.includes('A1 · ' + code));
  const selected = groups.filter(g => g.i === 'LEVOTHYROXINE SODIUM' && /^0\.1MG /.test(g.s));
  const expected = new Set(selected.flatMap(g => g.mem.map(m => m.a + '/' + m.no)));
  await page.getByText('Compare two products', { exact: true }).click();
  const choices = page.getByLabel('First product').locator('option');
  assert.deepEqual(new Set(await choices.evaluateAll(opts => opts.map(o => o.value).filter(Boolean))), expected);
  await narrow.selectOption('');
  await byRole('button', 'Show all 48 groups').click();
  assert.equal(await headers.count(), 48);
  await noOverflow();
  const field = byRole('combobox', /Brand or generic/);
  await field.fill('Lipitor 20 mg');
  await field.press('Enter');
  await visible(/1 equivalence group for Lipitor 20 mg/i);
  assert.equal(await narrow.count(), 0);
});

test('an unfinished edit keeps the earlier FDA or ATC query explicit and can be restored without navigating', async () => {
  for (const [path, current, label, next] of [
    ['/alternatives?drug=Lipitor%2020%20mg', 'Lipitor 20 mg', /Brand or generic/, 'Humira'],
    ['/alternatives?view=atc&drug=C10AA', 'C10AA', /Ingredient or ATC/, 'N06AB'],
  ]) {
    await go(path);
    const field = page.getByLabel(label).first();
    await field.fill(next);
    await field.press('Escape');
    await visible('Results still show ' + current + '.');
    await byRole('button', 'Restore search').click();
    assert.equal(await field.inputValue(), current);
    assert.equal(new URL(page.url()).hash, '#' + path);
    assert.equal(await byRole('button', 'Restore search').count(), 0);
  }
});

test('a Purple Book presentation restricts products, license evidence and comparison to one exact device', async () => {
  await page.setViewportSize({ width: 320, height: 680 });
  await go('/alternatives?drug=Humira');
  await visible(/licensed presentations/i);
  const filter = byRole('combobox', 'Biologic presentation');
  assert.equal(await filter.count(), 1);
  const humira = (await dataset('biologics.json')).groups.find(g => g.ref === 'Humira');
  const expected = humira.mem.filter(m => m.s === '40MG/0.8ML' && m.device === 'Autoinjector'
    && m.df === 'INJECTION' && m.r === 'SUBCUTANEOUS').map(m => m.a + '/' + m.no);
  assert.equal(expected.length, 9);
  await filter.selectOption({ label: '40MG/0.8ML · Autoinjector · INJECTION · SUBCUTANEOUS' });
  await visible('9 of 62 licensed presentations');
  await byRole('button', 'Show all 9 products').click();
  const records = byRole('list', /Purple Book products/);
  const ids = await records.getByRole('link').allTextContents();
  assert.deepEqual(new Set(ids), new Set(expected));
  assert.doesNotMatch(await records.innerText(), /Syringe|Vial/i);
  await visible('B5');
  await byRole('button', /Evidence.*9 Purple Book records/).click();
  await visible(/purplebook\.csv · BLA125057\/001/);
  assert.equal(await page.getByText(/purplebook\.csv · BLA/).count(), 9);
  await page.getByText('Compare two products', { exact: true }).click();
  const options = page.getByLabel('First product').locator('option');
  assert.deepEqual(new Set(await options.evaluateAll(opts => opts.map(o => o.value).filter(Boolean))), new Set(expected));
  await noOverflow();
  await filter.selectOption('');
  await visible('62 licensed presentations');
  assert.equal(await options.count(), 63);
  assert.equal(await records.getByRole('link').count(), 6);
});

test('families of the same molecule name the reference and hide cost pairs from other presentations', async () => {
  await go('/alternatives?drug=Denosumab');
  await visible('2 biologic families for Denosumab');
  const prolia = byRole('heading', 'DENOSUMAB · Prolia');
  const xgeva = byRole('heading', 'DENOSUMAB · Xgeva');
  assert.equal(await prolia.count(), 1);
  assert.equal(await xgeva.count(), 1);
  const button = byRole('button', 'Review this pair');
  assert.equal(await button.count(), 1);
  const filter = byRole('combobox', 'Biologic presentation');
  await filter.selectOption({ label: 'Prolia · 60MG/ML · Single-Dose Vial · INJECTION · SUBCUTANEOUS' });
  await visible('1 of 12 licensed presentations');
  assert.equal(await button.count(), 0);
  assert.equal(await xgeva.count(), 0);
  const row = page.getByRole('table').filter({ hasText: 'Single-Dose Vial' });
  assert.equal(await row.getByRole('row').count(), 2);
  assert.match(await row.innerText(), /Bildyos\s+BLA761444\/001/);
  assert.match(await row.innerText(), /No matching reference presentation/);
  assert.doesNotMatch(await row.innerText(), /Syringe|BLA761444\/002|812\.725|Interchangeable with/);
  await filter.selectOption({ label: 'Prolia · 60MG/ML · Pre-Filled Syringe · INJECTION · SUBCUTANEOUS' });
  await visible('11 of 12 licensed presentations');
  await button.click();
  const compared = byRole('table', 'Selected products');
  await compared.waitFor();
  assert.match(await compared.innerText(), /Prolia\s+Bildyos/);
  assert.doesNotMatch(await compared.innerText(), /Vial|Xgeva/);
});

test('pharmacy acquisition cost and out-of-pocket context are visible before the first amount', async () => {
  await page.setViewportSize({ width: 375, height: 740 });
  for (const [path, loaded] of [
    ['/alternatives?drug=Lipitor%2020%20mg', /1 equivalence group for Lipitor/],
    ['/alternatives?drug=Prolia', /licensed presentations/],
    ['/alternatives?view=atc&drug=C10AA', /WHO ATC records for C10AA/],
    ['/alternatives?' + new URLSearchParams({ drug: 'Prolia', first: 'BLA125320/001',
      second: 'BLA761444/002', snapshot }), 'Swap products'],
  ]) {
    await go(path);
    await visible(loaded);
    if (path.includes('view=atc')) {
      await byRole('button', /C10AA.*inhibitors/i).click();
      await byRole('list', /Substances in C10AA/).waitFor();
    }
    const note = byRole('complementary', 'Clinical limitations');
    const cost = note.getByText(/NADAC.*pharmacy acquisition cost.*out-of-pocket/i);
    assert.equal(await cost.isVisible(), true, path);
    await visible(meta.cost_disclaimer);
    const content = await body();
    const amount = content.search(/\$\s*\d|NADAC \(USD\)/);
    assert.ok(amount > content.indexOf('out-of-pocket') && content.indexOf('out-of-pocket') >= 0, path);
    await noOverflow();
  }
});

test('copied evidence links omit unrelated page parameters and confirmation belongs to that exact pair', async () => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText(value) { window.copiedLink = value; },
    } });
  });
  const query = new URLSearchParams({ drug: 'Prolia', first: 'BLA125320/001', second: 'BLA761444/002',
    firstNdc: '55513071021', snapshot });
  const hash = '#/alternatives?' + query;
  // Attach a landing-page parameter locally, without transmitting it to the server.
  await go('/alternatives?' + query);
  const copy = byRole('button', 'Copy comparison link');
  await copy.waitFor();
  await page.evaluate(() => {
    const link = new URL(location.href);
    link.search = '?unrelated=private-landing-note';
    history.replaceState(history.state, '', link);
  });
  await copy.click();
  await visible('Link copied');
  const link = await page.evaluate(() => window.copiedLink);
  assert.equal(link, base + hash);
  await byRole('button', 'Swap products').click();
  await page.waitForURL(/first=BLA761444/);
  await copy.click();
  await visible('Link copied');
  assert.match(await page.evaluate(() => window.copiedLink), /secondNdc=55513071021/);
  await page.goBack();
  await page.waitForURL(/first=BLA125320/);
  assert.equal(await page.getByText('Link copied', { exact: true }).count(), 0);
  await copy.click();
  assert.equal(await page.evaluate(() => window.copiedLink), link);
});

test('when clipboard access fails a phone can select a clean, complete comparison link', async () => {
  await page.setViewportSize({ width: 320, height: 600 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
  });
  const route = '/alternatives?' + new URLSearchParams({ drug: 'Cialis 20 mg', first: 'NDA021368/003',
    second: 'ANDA216932/001', snapshot });
  await go(route);
  await byRole('button', 'Copy comparison link').click();
  await visible(/Copy the comparison link manually/);
  const manual = byRole('textbox', 'Comparison link');
  assert.equal(await manual.count(), 1);
  assert.equal(await manual.inputValue(), base + '#' + route);
  assert.ok(await manual.evaluate(input => input.readOnly));
  await manual.focus();
  assert.equal(await manual.evaluate(input => input.selectionEnd - input.selectionStart), (await manual.inputValue()).length);
  await noOverflow();
  await byRole('button', 'Swap products').click();
  await page.waitForURL(/first=ANDA216932/);
  await manual.waitFor({ state: 'detached' });
  assert.equal(await page.getByLabel('First product').inputValue(), 'ANDA216932/001');
});

test('the animated introduction keeps every chapter under the header and the controls on short screens', async () => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 900, height: 500 });
  await go('/');
  const steps = byRole('navigation', 'Introduction chapters').getByRole('button');
  await steps.first().waitFor();
  const reachable = control => control.evaluate(button => {
    const r = button.getBoundingClientRect();
    return r.top >= document.querySelector('header').getBoundingClientRect().bottom &&
      r.bottom <= innerHeight + 1 &&
      button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  });
  for (const [width, height, index] of [[900, 500, 1], [640, 360, 2], [320, 480, 3],
    [740, 535, 4], [1024, 550, 0]]) {
    await page.setViewportSize({ width, height });
    const step = steps.nth(index);
    assert.ok(await reachable(step), 'step ' + index + ' at ' + width + '×' + height);
    await step.click();
    await page.waitForFunction(i => document.querySelectorAll('nav[aria-label="Introduction chapters"] button')[i]
      ?.getAttribute('aria-current') === 'step', index);
    const heading = page.getByRole('article').getByRole('heading');
    await heading.waitFor();
    assert.ok(await reachable(heading), 'heading ' + index);
    await noOverflow();
  }
  await byRole('combobox', /Drug name/i).waitFor();
});

test('compact phones and landscape displays keep the last chapter title and both actions between the controls', async () => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 580, height: 320 });
  await go('/');
  const nav = byRole('navigation', 'Introduction chapters');
  await nav.getByRole('button').last().click();
  const action = byRole('button', /Explore Compounds/);
  await action.waitFor();
  for (const [width, height] of [[580,320],[320,390]]) {
    await page.setViewportSize({ width, height });
    await nav.getByRole('button').last().click();
    await action.waitFor();
    await page.getByRole('article').evaluate(el =>
      Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => {}))));
    const { start, end, header, controls, art } = await page.evaluate(() => {
      const bounds = selector => document.querySelector(selector).getBoundingClientRect();
      const copy = bounds('article[aria-hidden=false]');
      return { start: copy.top, end: copy.bottom, header: bounds('header').bottom,
        controls: bounds('nav[aria-label="Introduction chapters"]').top, art: bounds('.pill-word').bottom };
    });
    assert.ok(start >= Math.max(header, art) && end < controls, JSON.stringify({width,height,start,end,header,controls,art}));
    await noOverflow();
  }
});

test('the aspirin example renders a complete drawing without loading the chemistry engine or corpus', async () => {
  const requests = [];
  page.on('request', request => requests.push(new URL(request.url()).pathname));
  await go('/');
  const steps = byRole('navigation', 'Introduction chapters').getByRole('button');
  await steps.nth(1).click();
  const drawing = byRole('img', 'Chemical structure of Aspirin');
  await drawing.waitFor();
  assert.deepEqual(requests.filter(path => /\/rdkit\/|\/data\/(?:compounds|fingerprints|descriptors)/i.test(path)), []);
  assert.ok(await drawing.evaluate(async image => {
    if (!(image instanceof HTMLImageElement)) return false;
    await image.decode();
    return image.naturalWidth === 180 && image.naturalHeight === 95;
  }));
  await byRole('button', 'Switch to dark mode').click();
  await noOverflow();
  await steps.nth(2).click();
  await byRole('link', /Explore the aspirin neighborhood/).click();
  await visible('CHEMBL25');
  assert.ok(requests.some(path => path.endsWith('fingerprints.bin')));
});

test('mobile motion settings keep the open chapter and prevent new animation requests on reload', async () => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const graphics = [];
  page.on('request', request => {
    if (/capsuleScene|three-core/.test(request.url())) graphics.push(request.url());
  });
  await go('/');
  const motion = byRole('button', 'Reduce motion');
  const nav = byRole('navigation', 'Introduction chapters');
  await nav.waitFor();
  assert.equal(await motion.isVisible(), true);
  const step = nav.getByRole('button').nth(2);
  await step.click();
  await byRole('link', /Explore the aspirin neighborhood/).waitFor();
  await motion.click();
  assert.equal(await motion.getAttribute('aria-pressed'), 'true');
  assert.equal(await step.getAttribute('aria-current'), 'step');
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  assert.ok(graphics.length > 0);
  await noOverflow();
  graphics.length = 0;
  await page.reload({ waitUntil: 'load' });
  await motion.waitFor();
  assert.equal(await motion.getAttribute('aria-pressed'), 'true');
  await step.click();
  await byRole('link', /Explore the aspirin neighborhood/).waitFor();
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  assert.deepEqual(graphics, []);
  await motion.click();
  await page.waitForFunction(() => scrollY > innerHeight);
  assert.equal(await motion.getAttribute('aria-pressed'), 'false');
  assert.equal(await step.getAttribute('aria-current'), 'step');
  await noOverflow();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await motion.waitFor({ state: 'hidden' });
  await nav.getByRole('button').first().click();
  await byRole('combobox', /drug name/i).waitFor();
});

test('main links and motion control stay fully in view across phone and tablet breakpoints', async () => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await go('/');
  const motion = byRole('button', 'Reduce motion');
  await motion.waitFor();
  for (const width of [600, 599, 640, 900, 899, 320]) {
    await page.setViewportSize({ width, height: 720 });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const controls = byRole('banner', '').locator('a, button').filter({ visible: true });
    const outside = await controls.evaluateAll(items => items.filter(item => {
      const bounds = item.getBoundingClientRect();
      return bounds.left < 0 || bounds.right > innerWidth || item.scrollWidth > item.clientWidth + 1;
    }).map(item => item.getAttribute('aria-label') ?? item.textContent));
    assert.deepEqual(outside, [], width + 'px');
    await noOverflow();
  }
});

test('a saved motion preference also stops repeating background effects after navigation', async () => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await go('/');
  await byRole('button', 'Reduce motion').click();
  const repeating = () => page.evaluate(() => document.getAnimations().filter(animation =>
    animation.effect?.getTiming().iterations === Infinity && animation.playState === 'running'
  ).length);
  assert.equal(await repeating(), 0);
  await byRole('link', 'Structures').click();
  await byRole('textbox', 'Compound name').waitFor();
  assert.equal(await repeating(), 0);
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), 'auto');
});

test('an FDA footnote remains visible and downloadable without changing the shared strength or TE codes', async () => {
  await page.setViewportSize({ width: 320, height: 680 });
  await go('/alternatives?drug=THYRO-TABS%20100%20mcg');
  await visible(/4 equivalence groups for THYRO-TABS 100 mcg/i);
  const footnote = 'Federal Register determination that product was not discontinued or withdrawn for safety or effectiveness reasons';
  const strength = '0.1MG **See current Annual Edition, 1.8 Description of Special Situations, Levothyroxine Sodium';
  const raw = strength + ' **' + footnote + '**';
  await byRole('button', /Evidence .*Orange Book records/).first().click();
  const firstGroup = page.getByRole('listitem').filter({ hasText: 'products.txt' })
    .filter({ hasText: 'NDA021116/004' }).first();
  await firstGroup.waitFor();
  assert.ok((await firstGroup.innerText()).includes(raw));
  await noOverflow();
  await byRole('button', /Compare two products/).click();
  await page.getByLabel('First product').selectOption('NDA021116/004');
  assert.ok((await byRole('region', 'Selected product record').innerText()).includes(raw));
  await page.getByLabel('Second product').selectOption('ANDA076187/005');
  const table = byRole('table', 'Selected products');
  assert.ok((await table.innerText()).includes(raw));
  assert.doesNotMatch(await table.innerText(), /Strength \(differs\)/);
  await noOverflow();
  const evidence = await download(/Download evidence/);
  assert.equal(evidence.first.strength, strength);
  assert.equal(evidence.first.sourceStrength, raw);
  assert.equal(evidence.first.teCode, 'AB1,AB2,AB3,AB4');
  assert.equal(evidence.second.strength, strength);
  assert.ok(!('sourceStrength' in evidence.second));
  assert.equal(evidence.result.rule, 'A1');
  assert.equal(evidence.result.changePercent, null);
});

test('the batch review preserves the exact annotated field when comparing two releases', async () => {
  await page.setViewportSize({ width: 360, height: 760 });
  await go('/alternatives?view=review');
  await byRole('textbox', 'FDA product IDs').fill('NDA021116/004\nANDA076187/005');
  await byRole('button', 'Review IDs').click();
  const before = await download('Download review');
  const strength = '0.1MG **See current Annual Edition, 1.8 Description of Special Situations, Levothyroxine Sodium';
  assert.equal(before.records[0].current.strength, strength +
    ' **Federal Register determination that product was not discontinued or withdrawn for safety or effectiveness reasons**');
  assert.equal(before.records[1].current.strength, strength);
  before.records[0].current.strength = strength;
  before.snapshot = '0000000000000000';
  await page.locator('input[type=file]').setInputFiles({
    name: 'review.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(before)),
  });
  await visible(/0000000000000000/);
  await byRole('button', 'Review IDs').click();
  await visible('Changed');
  const after = await download('Download review');
  assert.deepEqual(after.records[0].changed, ['strength']);
  assert.equal(after.records[1].status, 'Unchanged');
  await noOverflow();
});

test('labelled liquid strengths keep the requested brand first and the full denominator in the evidence', async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  await go('/');
  const initial = byRole('combobox', 'Drug name and optional strength');
  await initial.fill('Simlandi 40 mg / 0.4 mL');
  await initial.press('Enter');
  await visible(/1 biologic family for Simlandi 40 mg/);
  await visible('15 of 62 licensed presentations');
  const list = byRole('list', /Purple Book products/);
  assert.equal(await list.getByRole('link').first().innerText(), 'BLA761299/001');
  const options = await byRole('combobox', 'Biologic presentation').locator('option').allTextContents();
  assert.equal(options.length, 3);
  assert.ok(options.slice(1).every(label => label.startsWith('40MG/0.4ML')));
  await byRole('button', /Compare two products/).click();
  const first = page.getByLabel('First product');
  assert.equal(await first.locator('option').nth(1).getAttribute('value'), 'BLA761299/001');
  await first.selectOption('BLA761299/001');
  await page.getByLabel('Second product').selectOption('BLA125057/007');
  await page.reload({ waitUntil: 'domcontentloaded' });
  const pair = await download(/Download evidence/);
  assert.equal(pair.first.strength, '40MG/0.4ML');
  assert.equal(pair.second.strength, pair.first.strength);
  assert.equal(pair.first.device, pair.second.device);
  await noOverflow();
  await go('/alternatives?drug=' + encodeURIComponent('Amoxil 0.4 g / 5 mL'));
  await visible(/1 equivalence group for Amoxil/);
  const small = byRole('list', /Orange Book products/);
  assert.equal(await small.getByRole('link').first().innerText(), 'NDA050760/002');
  assert.match(await body(), /ORAL · 400MG\/5ML/);
  await noOverflow();
  const field = byRole('combobox', /Brand or generic/);
  for (const query of ['Amoxil 80 mg/ml', 'Amoxil 200 mg/5 ml', 'Idacio 40mg/0.4ml', 'Simlandi 40mg/0.4000000000000001ml']) {
    await field.fill(query);
    await field.press('Enter');
    await visible(query);
    await visible(/No match in the loaded indexes/);
    assert.equal(await field.inputValue(), query);
    assert.equal(await byRole('button', /Compare two products/).count(), 0);
  }
});

test('an unmatched strength offers an explicit name-only search without rewriting the original link', async () => {
  await page.setViewportSize({ width: 320, height: 660 });
  await go('/alternatives?drug=' + encodeURIComponent('Idacio 40 mg/0.4 mL'));
  await visible(/No match in the loaded indexes/);
  const original = page.url();
  assert.equal(await byRole('list', /Purple Book products/).count(), 0);
  await byRole('button', /Show all indexed strengths for IDACIO/).click();
  await visible(/1 biologic family for IDACIO/);
  assert.equal(await byRole('combobox', /Brand or generic/).inputValue(), 'IDACIO');
  await page.goBack();
  await visible(/No match in the loaded indexes/);
  assert.equal(page.url(), original);
  await noOverflow();
  await go('/alternatives?drug=' + encodeURIComponent('Dextroamphetamine sulfate 9999 mg'));
  await visible(/Show all indexed strengths for DEXTROAMPHETAMINE SULFATE/);
  await noOverflow();
});

test('a percentage remains a percentage across a shareable lookup and retains different dosage forms', async () => {
  await page.setViewportSize({ width: 360, height: 760 });
  await go('/alternatives?drug=' + encodeURIComponent('Adapalene .1%'));
  await visible(/2 equivalence groups for Adapalene \.1%/);
  assert.match(await body(), /CREAM · TOPICAL · 0\.1%/);
  assert.match(await body(), /SOLUTION · TOPICAL · 0\.1%/);
  assert.doesNotMatch(await body(), /0\.3%/);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await visible(/2 equivalence groups for Adapalene \.1%/);
  await noOverflow();
  const field = byRole('combobox', /Brand or generic/);
  await field.fill('Adapalene 0.1 mg');
  await field.press('Enter');
  await visible(/No match in the loaded indexes/);
  assert.equal(await byRole('heading', 'ADAPALENE').count(), 0);
});

test('all NADAC charts render when the Orange Book arrives after Analytics and survive resizing', async () => {
  await page.setViewportSize({ width: 360, height: 740 });
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  await page.route('**/data/substitutability.json', async route => {
    await hold;
    await route.continue();
  });
  try {
    await go('/results?query=Atorvastatin&type=name');
    await byRole('tab', 'Analytics').click();
    await visible(/Loading FDA\/CMS evidence/);
    await visible('Result distribution');
  } finally {
    release();
  }
  await visible(/Pharmacy acquisition costs inside each equivalence group/);
  await page.getByRole('img', { name: /surveyed products from/ }).first().waitFor({ timeout: 4000 });
  const count = Number((await body()).match(/(\d+) groups among these results/)[1]);
  assert.ok(count > 1);
  for (const width of [360, 1330, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const axes = byRole('img', /Logarithmic axis/);
    const plots = byRole('img', /surveyed products from/);
    assert.equal(await plots.count(), count);
    assert.equal(await axes.count(), count);
    const first = await plots.first().boundingBox();
    assert.ok(first.width > 190 && first.width < width);
    await noOverflow();
  }
});

test('analytics has navigable headings, readable charts and valid labels in both themes', async () => {
  await go('/results?query=Atorvastatin&type=name');
  await byRole('tab', 'Analytics').click();
  await visible('Chemical space');
  await byRole('img', /surveyed products from/).first().waitFor();
  const issues = [];
  for (const [width, theme] of [[1280, 'light'], [360, 'dark']]) {
    await page.setViewportSize({ width, height: 850 });
    const themeButton = byRole('button', 'Switch to ' + theme + ' mode');
    if (await themeButton.count()) await themeButton.click();
    await byRole('button', 'Switch to ' + (theme === 'dark' ? 'light' : 'dark') + ' mode').waitFor();
    await page.mouse.move(1, 220);
    await page.keyboard.press('Escape');
    await byRole('heading', 'Analytics Dashboard').click();
    const headline = page.getByText(/^[\d,.]+× spread$/).first();
    const headlineContrast = await contrast(headline, 'text');
    assert.ok(headlineContrast >= 4.5, theme + ' NADAC range ' + headlineContrast);
    const markerContrast = await contrast(byRole('img', /surveyed products from/).first(), 'marker');
    assert.ok(markerContrast >= 3, theme + ' brand marker ' + markerContrast);
    const violations = await accessibilityIssues();
    if (violations.length) issues.push([width, violations]);
    await noOverflow();
  }
  assert.deepEqual(issues, []);
  assert.equal(await page.getByRole('heading', { level: 2, name: 'Analytics Dashboard' }).count(), 1);
  assert.equal(await page.getByRole('heading', { level: 4, name: 'Chemical space' }).count(), 1);
  assert.equal(await page.getByRole('heading', { name: /^\d+ compounds?$/i }).count(), 0);
});

test('Analytics states the NADAC basis and survey week before drawing any amounts', async () => {
  await page.setViewportSize({ width: 320, height: 680 });
  await go('/results?query=Atorvastatin&type=name');
  await byRole('tab', 'Analytics').click();
  await byRole('img', /surveyed products from/).first().waitFor();
  const note = byRole('complementary', 'Clinical limitations');
  assert.equal(await note.getByText(/NADAC.*pharmacy acquisition cost.*out-of-pocket/i).isVisible(), true);
  const content = await body();
  const amount = content.search(/\$\s*\d/);
  for (const context of ['out-of-pocket', meta.nadac_week, 'lowest verified NADAC per product']) {
    const position = content.indexOf(context);
    assert.ok(position >= 0 && position < amount, context);
  }
  await noOverflow();
});

test('every plotted product discloses its NDCs, exact NADAC and date, including ties on a phone', async () => {
  await page.setViewportSize({ width: 320, height: 730 });
  await go('/results?query=Atorvastatin&type=name');
  await byRole('tab', 'Analytics').click();
  await byRole('img', /20MG BASE, A1 AB, .*surveyed products/).waitFor();
  const group = groups.find(g => g.mem.some(m => m.a === 'NDA020702' && m.no === '002'));
  const priced = group.mem.filter(m => m.p).sort((a, b) => a.p - b.p);
  const evidence = byRole('group', /NADAC records for ATORVASTATIN CALCIUM.*20MG BASE.*AB/);
  const all = priced.reduce((count, m) => count + 1 + (m.other_packages?.length ?? 0), 0);
  const toggle = evidence.getByText('View ' + priced.length + ' products and ' + all + ' packages');
  assert.ok(await toggle.isVisible());
  assert.equal(await evidence.getByRole('link').count(), 0);
  await toggle.press('Enter');
  await evidence.getByRole('list').waitFor();
  const items = evidence.getByRole('listitem');
  assert.equal(await items.count(), priced.length);
  assert.equal(await evidence.getByRole('link').count(), all);
  for (const [i, member] of priced.entries()) {
    const item = items.nth(i);
    const id = member.a + '/' + member.no;
    const description = await item.innerText();
    for (const field of [member.t, member.m, id, member.b ? 'NADAC brand' : 'NADAC generic']) {
      assert.ok(description.includes(field), id + ' missing ' + field);
    }
    const entries = await item.getByRole('link').evaluateAll(links => links.map(link => ({
      text: link.parentElement.innerText, href: link.hash, label: link.innerText,
    })));
    const packages = [member, ...(member.other_packages || [])];
    assert.equal(entries.length, packages.length);
    for (const [j, q] of packages.entries()) {
      const { text, href, label } = entries[j];
      assert.ok(text.includes('$' + q.p.toFixed(5) + ' / ' + q.u) && text.includes(q.date), text);
      assert.equal(text.includes('Plotted'), j === 0);
      assert.equal(label, 'NDC ' + q.ndc);
      const params = new URLSearchParams(href.split('?')[1]);
      assert.equal(params.get('first'), id);
      assert.equal(params.get('firstNdc'), q.ndc);
      assert.equal(params.get('snapshot'), snapshot);
    }
  }
  await noOverflow();
  assert.deepEqual(await accessibilityIssues(), []);
  const another = priced.find(m => m.other_packages?.length);
  const alternate = another.other_packages[0];
  await evidence.getByRole('link', { name: new RegExp(alternate.ndc) }).click();
  await byRole('region', 'Selected product record').waitFor();
  assert.equal(await page.getByLabel('First product').inputValue(), another.a + '/' + another.no);
  assert.equal(await page.getByLabel('First package').inputValue(), alternate.ndc);
  await noOverflow();
});

test('NADAC plots have one separate labelled mark per product and identify every brand', async () => {
  await page.setViewportSize({ width: 320, height: 730 });
  for (const drug of ['Atorvastatin', 'Levothyroxine']) {
    await go('/results?query=' + drug + '&type=name');
    await byRole('tab', 'Analytics').click();
    const charts = byRole('img', /surveyed products from/);
    await charts.first().waitFor();
    const plots = await charts.evaluateAll(nodes => nodes.map(svg => {
      const points = [...svg.querySelectorAll('circle,path')];
      const bounds = svg.getBoundingClientRect();
      const boxes = points.map(p => p.getBoundingClientRect());
      return {
        name: svg.getAttribute('aria-label'),
        marks: points.map(p => [p.tagName, p.querySelector('title')?.textContent]),
        separate: boxes.every((b, i) => boxes.slice(0, i).every(other =>
          other.right <= b.left || other.bottom <= b.top || b.right <= other.left || b.bottom <= other.top)),
        inside: boxes.every(b => b.left >= bounds.left && b.top >= bounds.top &&
          b.right <= bounds.right && b.bottom <= bounds.bottom),
      };
    }));
    let multi = false;
    for (const plot of plots) {
      const group = groups.find(g => plot.name.startsWith([g.i, g.s, g.rule + ' ' + g.code].join(', ') + ','));
      assert.ok(group, plot.name);
      const priced = group.mem.filter(m => m.p).sort((a, b) => a.p - b.p);
      assert.equal(plot.marks.length, priced.length, plot.name);
      assert.ok(plot.separate && plot.inside, plot.name);
      if (priced.filter(m => m.b).length > 1) multi = true;
      for (const [i, m] of priced.entries()) {
        const [shape, title] = plot.marks[i];
        assert.equal(shape, m.b ? 'path' : 'circle');
        for (const field of [m.a + '/' + m.no, m.ndc, m.date, '$' + m.p.toFixed(5), m.u]) {
          assert.ok(title?.includes(field), field);
        }
      }
    }
    if (drug === 'Levothyroxine') assert.ok(multi);
    await noOverflow();
    await byRole('link', 'History').click();
    await byRole('heading', 'Search history').waitFor();
  }
});

test('unresolvable old links require a deliberate new FDA lookup for either product', async () => {
  await page.setViewportSize({ width: 320, height: 670 });
  const old = new URLSearchParams({ drug: 'Unlisted Name', snapshot: 'previous',
    first: 'NDA020702/002', second: 'ANDA091226/002', secondNdc: '00378395177' });
  await go('/alternatives?' + old);
  await visible(/No match in the loaded indexes/i);
  assert.match(await body(), /different snapshot/i);
  assert.equal(await byRole('button', /Download evidence/).count(), 0);
  await noOverflow();
  await byRole('button', 'Look up ANDA091226/002').click();
  await byRole('region', 'Selected product record').waitFor();
  assert.equal(await page.getByLabel('First product').inputValue(), old.get('second'));
  assert.equal(await page.getByLabel('Second product').inputValue(), '');
  const current = new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
  assert.equal(current.get('snapshot'), snapshot);
  assert.equal(current.get('firstNdc'), null);
  assert.equal(current.get('second'), null);
  await noOverflow();
  await go('/alternatives?drug=00000000000&snapshot=previous');
  await visible(/No match in the loaded indexes/i);
  assert.match(await body(), /different snapshot/i);
  assert.equal(await byRole('region', 'Selected product record').count(), 0);
});

test('each index distinguishes the extract date from source editions and the snapshot ID', async () => {
  await page.setViewportSize({ width: 320, height: 730 });
  const pb = (await dataset('biologics.json')).meta;
  const atc = (await dataset('atc_classes.json')).meta;
  for (const [url, phrases] of [
    ['/alternatives', [meta.coverage.groups.toLocaleString('en-US') + ' Orange Book groups',
      pb.coverage.families + ' biologic families', 'Purple Book ' + pb.sources.purple_book.date.slice(0, 7)]],
    ['/alternatives?view=review', ['Orange Book groups', 'biologic families']],
    ['/alternatives?view=atc&drug=C10AA', [atc.coverage.classes + ' ATC classes', 'RxNav ' + atc.sources.rxnav.date]],
    ['/alternatives?drug=Lipitor', ['FDA file ' + meta.sources.orange_book.date]],
  ]) {
    await go(url);
    const coverage = byRole('complementary', 'Index coverage');
    await coverage.waitFor();
    const value = await coverage.innerText();
    for (const phrase of [...phrases, 'Extract generated ' + meta.generated, snapshot,
      'CMS NADAC ' + meta.sources.nadac.date, 'openFDA NDC ' + meta.sources.openfda_ndc.date]) {
      assert.ok(value.includes(phrase), url + ' missing ' + phrase);
    }
    await noOverflow();
  }
});

test('both selected FDA IDs and applicants remain readable beside the product controls on phones', async () => {
  await page.setViewportSize({ width: 320, height: 680 });
  const ids = ['NDA020702/002', 'ANDA091226/002'];
  await go('/alternatives?' + new URLSearchParams({ drug: 'Lipitor 20 mg', snapshot,
    first: ids[0], second: ids[1] }));
  await byRole('button', 'Swap products').waitFor();
  for (const order of [ids, [...ids].reverse()]) {
    if (order !== ids) {
      await byRole('button', 'Swap products').click();
      await visible(/higher than the first per EA/);
    }
    for (const [i, label] of ['First product', 'Second product'].entries()) {
      const select = page.getByLabel(label, { exact: true });
      assert.equal(await select.inputValue(), order[i]);
      const member = groups.flatMap(g => g.mem).find(m => m.a + '/' + m.no === order[i]);
      const helper = await select.evaluate(field => {
        const description = document.getElementById(field.getAttribute('aria-describedby'));
        return description && description.getBoundingClientRect().height > 0 &&
          description.scrollWidth <= description.clientWidth + 1 ? description.innerText : '';
      });
      assert.ok(helper.includes(order[i]) && helper.includes(member.m), label + ' ' + helper);
    }
    await noOverflow();
  }
});

test('opening a slow lookup replaces the old page immediately and navigating away cancels the transition', async () => {
  let finish;
  const held = new Promise(resolve => { finish = resolve; });
  const chunk = /\/assets\/CheaperAlternatives-[^/]+\.js(?:\?|$)/;
  await page.route(chunk, async route => {
    await held;
    await route.continue();
  });
  await go('/history');
  await byRole('heading', 'Search history').waitFor();
  const started = page.waitForRequest(chunk);
  const received = page.waitForResponse(chunk);
  try {
    await byRole('link', 'FDA lookup').click();
    await started;
    await byRole('status', 'Loading page').waitFor({ timeout: 2000 });
    assert.equal(await byRole('heading', 'Search history').count(), 0);
    await byRole('link', 'History').click();
    await byRole('heading', 'Search history').waitFor();
  } finally {
    finish();
  }
  await (await received).finished();
  await byRole('heading', 'Search history').waitFor();
  assert.equal(new URL(page.url()).hash, '#/history');
  await byRole('link', 'FDA lookup').click();
  await byRole('heading', 'FDA product lookup').waitFor();
  await noOverflow();
});

test('a cold lookup can show its form and request the indexes without waiting for a timer', async () => {
  // Script and data downloads use the real network. Freeze only the page clock,
  // so the assertion does not depend on machine speed or CDN latency.
  const start = Date.parse(meta.generated + 'T12:00:00Z');
  await page.clock.install({ time: new Date(start) });
  await page.clock.pauseAt(new Date(start + 60000));
  try {
    const responses = Promise.all(['biologics', 'substitutability'].map(name =>
      page.waitForResponse(r => r.url().endsWith('/' + name + '.json'))));
    await go('/alternatives?drug=Lipitor%2020%20mg');
    await byRole('heading', 'FDA product lookup').waitFor({ timeout: process.env.SITE_URL ? 25000 : 2500 });
    assert.ok((await responses).every(response => response.ok()));
  } finally {
    await page.clock.resume();
  }
  await visible(/1 equivalence group for Lipitor 20 mg/i);
  await noOverflow();
});

test('returning after a transient route failure retries the module and preserves the exact pair', async () => {
  const params = new URLSearchParams({ drug: 'Cialis 20 mg', first: 'NDA021368/003',
    second: 'ANDA216932/001', snapshot });
  const url = '/alternatives?' + params;
  let requests = 0;
  await page.route(/\/assets\/CheaperAlternatives-[^/]+\.js(?:\?|$)/, route => {
    if (++requests === 1) return route.fulfill({ status: 503, body: 'unavailable' });
    return route.continue();
  });
  await go(url);
  await byRole('heading', 'This page could not load').waitFor();
  await byRole('link', 'History').click();
  await byRole('heading', 'Search history').waitFor();
  await page.goBack();
  await visible(/No shared TE code/);
  assert.equal(requests, 2);
  assert.equal(new URL(page.url()).hash, '#' + url);
  assert.equal(await page.getByLabel('First product').inputValue(), params.get('first'));
  assert.equal(await page.getByLabel('Second product').inputValue(), params.get('second'));
});

test('distribution tooltips and chart axes stay legible in dark mode and with reduced motion', async () => {
  await page.setViewportSize({ width: 375, height: 810 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await go('/results?query=Aspirin&type=name');
  await byRole('button', 'Switch to light mode').waitFor();
  await byRole('tab', 'Analytics').click();
  await byRole('button', /Cluster \d+.*compounds/).first().waitFor();
  const charts = page.locator('.recharts-wrapper');
  assert.equal(await charts.count(), 2);
  for (const chart of await charts.all()) {
    const ratio = await contrast(chart, 'labels');
    assert.ok(ratio >= 4.5, 'axis or count label contrast ' + ratio);
  }
  for (const button of ['Weight', 'Similarity']) {
    await byRole('button', button).click();
    const plot = byRole('img', /distribution\. Exact counts/);
    await plot.scrollIntoViewIfNeeded();
    const bars = plot.locator('.recharts-bar-rectangle path');
    await bars.first().waitFor();
    const nonempty = await bars.evaluateAll(elements => elements.findIndex(e => e.getBoundingClientRect().height > 5));
    assert.ok(nonempty >= 0);
    await bars.nth(nonempty).hover();
    const tooltip = plot.locator('.recharts-default-tooltip');
    await tooltip.waitFor();
    const lines = await tooltip.locator('p,li').all();
    assert.ok(lines.length >= 2, 'tooltip includes the interval and its count');
    for (const text of lines) {
      const value = await contrast(text, 'text');
      assert.ok(value >= 4.5, 'tooltip text contrast ' + value);
    }
    await noOverflow();
  }
});

test('sorting the same compound list does not change its structural clusters', async () => {
  await go('/results?query=Aspirin&type=name');
  const summaries = async () => {
    await byRole('tab', 'Analytics').click();
    const choices = byRole('button', /Cluster \d+.*compounds?/);
    await choices.first().waitFor();
    return choices.allInnerTexts();
  };
  const original = await summaries();
  assert.ok(original.length > 1);
  for (const sort of ['Molecular weight', 'Compound name']) {
    await byRole('tab', /Compounds \(/).click();
    await byRole('combobox', 'Sort by').click();
    await byRole('option', sort).click();
    await byRole('button', 'View details').first().waitFor();
    assert.notEqual(await page.locator('.MuiCard-root').getByText(/^CHEMBL\d+$/).first().innerText(), 'CHEMBL25');
    assert.deepEqual(await summaries(), original, 'group assignments changed after sorting by ' + sort);
  }
});

test('a name search keeps its structural map when the molecule drawing engine is offline', async () => {
  await page.route('**/rdkit/RDKit_minimal.js*', route =>
    route.fulfill({ status: 503, body: 'unavailable' }));
  await go('/results?query=Aspirin&type=name');
  await visible('CHEMBL25');
  await byRole('tab', 'Analytics').click();
  await page.getByText(/^(?:No projection available\.|Total Clusters)$/).first().waitFor();
  assert.doesNotMatch(await body(), /No projection available/);
  const choices = byRole('button', /Cluster \d+.*compounds?/);
  assert.ok(await choices.count() > 1);
  await byRole('tab', /Compounds \(/).click();
  await byRole('textbox', /Filter these results/).fill('CHEMBL25');
  await byRole('tab', 'Compounds (1)').waitFor();
  await byRole('tab', 'Analytics').click();
  await visible('Total Clusters');
  assert.equal(await choices.count(), 1);
  assert.match(await choices.first().innerText(), /Avg Similarity: 1\.000/);
});

test('a phone can read a complete scatter tooltip and select the indicated cluster', async () => {
  await page.setViewportSize({ width: 320, height: 650 });
  await go('/results?query=Aspirin&type=name');
  await byRole('tab', 'Analytics').click();
  const points = page.locator('.recharts-scatter-symbol circle');
  await points.first().waitFor();
  const chart = page.locator('.recharts-wrapper').filter({ has: page.locator('.recharts-scatter-symbol') });
  const popup = chart.locator('.recharts-tooltip-wrapper');
  for (const index of [0, 8, 27, 49]) {
    const mark = points.nth(index);
    await mark.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await mark.boundingBox();
    await page.mouse.click(x + width / 2, y + height / 2);
    await popup.waitFor();
    const info = await popup.innerText();
    if (!index) assert.match(info, /CHEMBL25\b/);
    const group = info.match(/Cluster: (\d+)/)?.[1];
    assert.ok(group);
    await byRole('heading', 'Cluster ' + group + ' Details').waitFor();
    const tip = await popup.boundingBox();
    const panel = await chart.boundingBox();
    assert.ok(tip.x >= panel.x - 1 && tip.x + tip.width <= panel.x + panel.width + 1,
      'Tooltip extends outside the visible chart by ' + (tip.x + tip.width - panel.x - panel.width) + 'px');
    await noOverflow();
  }
});

test('keyboard cluster details account for every exported compound, including overlapping points', async () => {
  await page.setViewportSize({ width: 320, height: 670 });
  await go('/results?query=Aspirin&type=name');
  await byRole('tab', 'Analytics').click();
  const choices = byRole('button', /Cluster \d+.*compounds?/);
  await choices.first().waitFor();
  const viewed = new Map();
  for (const button of await choices.all()) {
    const [, id, size] = (await button.innerText()).match(/Cluster (\d+)\s+(\d+) compounds?/);
    await button.press('Enter');
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    const members = byRole('list', 'Members of cluster ' + id);
    assert.equal(await members.count(), 1, 'keyboard users can inspect cluster ' + id);
    const rows = await members.getByRole('listitem').allTextContents();
    assert.equal(rows.length, Number(size));
    for (const row of rows) {
      const chembl = row.match(/\bCHEMBL\d+/)?.[0];
      assert.ok(chembl, row);
      assert.equal(viewed.has(chembl), false, 'duplicate ' + chembl);
      viewed.set(chembl, row);
    }
    await noOverflow();
  }
  await choices.last().press('Space');
  assert.equal(await byRole('list', /Members of cluster/).count(), 0);
  await byRole('tab', /Compounds \(/).click();
  await byRole('button', 'Export').first().click();
  await byRole('radio', /JSON/).check();
  const { compounds } = await download(/Export \d+ compounds/);
  assert.equal(viewed.size, compounds.length);
  for (const row of compounds) {
    const summary = viewed.get(row.chembl_id);
    assert.ok(summary, row.chembl_id);
    if (row.pref_name) assert.ok(summary.includes(row.pref_name), summary);
    assert.ok(summary.includes(row.similarity.toFixed(3)), summary);
  }
});

test('cluster numbers remain visible and selected members stay readable in both themes', async () => {
  await page.setViewportSize({ width: 320, height: 710 });
  await go('/results?query=Aspirin&type=name');
  await byRole('tab', 'Analytics').click();
  await byRole('combobox', /Color by/).click();
  await byRole('option', 'Cluster').click();
  const groups = byRole('button', /Cluster \d+.*compounds?/);
  await groups.first().press('Enter');
  await byRole('list', /Members of cluster/).waitFor();
  for (const theme of ['light', 'dark']) {
    const toggle = byRole('button', 'Switch to ' + theme + ' mode');
    if (await toggle.count()) await toggle.click();
    await byRole('button', 'Switch to ' + (theme === 'light' ? 'dark' : 'light') + ' mode').waitFor();
    for (const group of await groups.all()) {
      const number = group.getByText(/^\d+$/);
      const ratio = await contrast(number, 'text');
      assert.ok(ratio >= 4.5, theme + ' cluster number contrast ' + ratio);
    }
    await page.mouse.move(0, 250);
    await page.waitForLoadState('networkidle');
    assert.deepEqual(await accessibilityIssues(), []);
    await noOverflow();
  }
});

test('an open theme hint is accessible inside the header and can be dismissed with Escape', async () => {
  await page.setViewportSize({ width: 375, height: 720 });
  await go('/alternatives?drug=Lipitor%2020%20mg');
  await visible(/1 equivalence group for Lipitor 20 mg/);
  const toggle = byRole('button', /Switch to (light|dark) mode/);
  await toggle.hover();
  const hint = page.getByRole('tooltip');
  await hint.waitFor();
  assert.equal(await hint.innerText(), await toggle.getAttribute('aria-label'));
  assert.equal(await page.getByRole('banner').getByRole('tooltip').count(), 1);
  const bounds = await hint.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 376);
  await page.keyboard.press('Escape');
  await hint.waitFor({ state: 'hidden' });
});

test('the structure form gives its actual corpus size without a data request before submission', async () => {
  const resources = [];
  await page.route('**/data/**', route => {
    resources.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 503, body: 'unavailable' });
  });
  await go('/search');
  await byRole('textbox', 'Compound name').waitFor();
  await page.waitForLoadState('networkidle');
  assert.ok((await body()).includes(records.toLocaleString('en-US') + ' named'));
  assert.deepEqual(resources, []);
});

test('slow structure drawings identify their compounds while the list remains usable', async () => {
  let release;
  const delay = new Promise(resolve => { release = resolve; });
  await page.route('**/rdkit/RDKit_minimal.js*', async route => {
    await delay;
    await route.continue();
  });
  try {
    await go('/results?query=Aspirin&type=name');
    await visible('CHEMBL25');
    const loading = page.getByRole('progressbar');
    await loading.first().waitFor();
    assert.equal(await byRole('progressbar', /Loading structure of VAZALORE/).count(), 1);
    assert.equal(await byRole('progressbar', '').count(), 0);
    await byRole('textbox', /Filter these results/).fill('VAZALORE');
    assert.equal(await loading.count(), 1);
  } finally {
    release();
  }
  await byRole('img', 'Chemical structure of VAZALORE').waitFor();
  assert.equal(await page.getByRole('progressbar').count(), 0);
});

test('reopening Analytics after an outage restores the exact filtered set without reloading', async () => {
  let tries = 0;
  await page.route(/\/assets\/AnalyticsDashboard-[^/]+\.js(?:\?|$)/, route => ++tries === 1
    ? route.fulfill({ status: 503, body: 'unavailable' }) : route.continue());
  await go('/results?query=Aspirin&type=name');
  await byRole('textbox', /Filter these results/).fill('VAZALORE');
  const compounds = byRole('tab', 'Compounds (1)');
  await compounds.waitFor();
  const analytics = byRole('tab', 'Analytics');
  await analytics.click();
  await visible(/Analytics could not load/);
  await compounds.click();
  await visible('CHEMBL25');
  await analytics.click();
  await byRole('heading', 'Analytics Dashboard').or(page.getByText(/Analytics could not load/)).waitFor();
  assert.equal(await byRole('heading', 'Analytics Dashboard').count(), 1);
  assert.equal(tries, 2);
  await byRole('button', /Cluster \d+.*1 compound/).click();
  assert.match(await byRole('list', /Members of cluster/).innerText(), /CHEMBL25\b/);
  await compounds.click();
  assert.equal(await byRole('textbox', /Filter these results/).inputValue(), 'VAZALORE');
});

test('a failed analytics tab can retry in place without losing its search or active filters', async () => {
  let tries = 0;
  await page.route(/\/assets\/AnalyticsDashboard-[^/]+\.js(?:\?|$)/, route => ++tries <= 2
    ? route.fulfill({ status: 503, body: 'unavailable' }) : route.continue());
  await page.setViewportSize({ width: 320, height: 650 });
  await go('/results?query=Aspirin&type=name');
  await byRole('textbox', /Filter these results/).fill('VAZALORE');
  const compounds = byRole('tab', 'Compounds (1)');
  await compounds.waitFor();
  await byRole('tab', 'Analytics').click();
  const again = byRole('button', 'Retry analytics');
  for (const attempt of [1, 2]) {
    await visible(/Analytics could not load/);
    assert.equal(tries, attempt);
    assert.equal(await again.count(), 1);
    await noOverflow();
    await again.click();
  }
  await byRole('heading', 'Analytics Dashboard').waitFor();
  assert.equal(tries, 3);
  assert.equal(await again.count(), 0);
  await compounds.click();
  assert.equal(await byRole('textbox', /Filter these results/).inputValue(), 'VAZALORE');
  assert.equal(new URL(page.url()).hash, '#/results?query=Aspirin&type=name');
});

test('retrying the embedded structure form keeps the unfinished FDA query on the same page', async () => {
  let tries = 0;
  await page.route(/\/assets\/SearchForm-[^/]+\.js(?:\?|$)/, route => ++tries === 1
    ? route.fulfill({ status: 503, body: 'unavailable' }) : route.continue());
  await page.setViewportSize({ width: 375, height: 720 });
  await go('/');
  const field = byRole('search', 'FDA products').getByRole('combobox');
  await field.fill('Lipitor 20 mg');
  await page.locator('footer').scrollIntoViewIfNeeded();
  await visible(/Structure search could not load/);
  const again = byRole('button', 'Retry structure search');
  assert.equal(await again.count(), 1);
  await again.click();
  await byRole('textbox', 'Compound name').waitFor();
  assert.equal(tries, 2);
  assert.equal(await field.inputValue(), 'Lipitor 20 mg');
  await field.press('Enter');
  await visible(/1 equivalence group for Lipitor 20 mg/i);
});
