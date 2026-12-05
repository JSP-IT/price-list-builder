// Captures the README screenshots and the sample files from a running copy of the application.
//   npm run build && npx vite preview --port 4173
//   npm install --no-save playwright-core
//   node scripts/screenshots.mjs http://localhost:4173
// Uses the locally installed Microsoft Edge (set BROWSER_CHANNEL=chrome for Google Chrome). Every run starts from an
// empty browser profile and loads the sample price lists through the user interface.
import { chromium } from 'playwright-core';
import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] ?? 'http://localhost:4173';
const shots = fileURLToPath(new URL('../docs/screenshots/', import.meta.url));
const samples = fileURLToPath(new URL('../samples/', import.meta.url));
await mkdir(shots, { recursive: true });
await mkdir(samples, { recursive: true });

const problems = [];
const desktop = { viewport: { width: 1440, height: 1000 } };
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const browsers = {};
const browserFor = async (locale) => (browsers[locale] ??= await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', args: [`--lang=${locale}`] }));

async function session(locale, device = desktop) {
  const context = await (await browserFor(locale)).newContext({ ...device, locale, acceptDownloads: true });
  const page = await context.newPage();
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && problems.push(`[${locale}] console ${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`[${locale}] page error: ${e.message}`));
  page.on('response', (r) => r.status() >= 400 && problems.push(`[${locale}] HTTP ${r.status()} ${r.url()}`));
  await page.goto(base);
  return { context, page };
}

// Notifications would cover the screenshots.
// Styles are set through the DOM, because the Content-Security-Policy refuses inline style sheets.
const hideToasts = (page) => page.evaluate(() => document.querySelectorAll('.toasts').forEach((e) => (e.style.display = 'none')));

/** A document page by itself, as it is in the PDF. */
async function savePage(page, name) {
  await hideToasts(page);
  await page.evaluate(() =>
    document.querySelectorAll('.preview-panel, .preview-head, .editor-bar, .app-header').forEach((e) => {
      e.style.position = 'static';
      e.style.maxHeight = 'none';
    }),
  );
  await page.locator('.preview-page svg').first().screenshot({ path: `${shots}${name}` });
  console.log('saved', name);
}

async function save(page, name, options = {}) {
  await hideToasts(page);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}${name}`, fullPage: options.fullPage ?? false });
  console.log('saved', name);
}

async function loadSamples(page, label) {
  await page.getByRole('button', { name: label }).first().click();
  await page.waitForSelector('.list-card');
  await page.waitForTimeout(500);
}

async function downloadFrom(page, click, target) {
  const [download] = await Promise.all([page.waitForEvent('download'), click()]);
  await copyFile(await download.path(), target);
  console.log('saved', target.replace(/^.*[\\/]/, ''));
}

// English

const en = await session('en-GB');
await en.page.waitForSelector('.empty-state');
await loadSamples(en.page, 'Load sample price lists');
await save(en.page, 'price-lists.png');

await en.page.getByRole('link', { name: /^Cleaning services/ }).click();
await en.page.waitForSelector('.preview-page svg');
await save(en.page, 'editor.png');

await downloadFrom(en.page, () => en.page.getByRole('button', { name: 'Export PDF' }).click(), `${samples}cleaning-services-en.pdf`);
await downloadFrom(en.page, () => en.page.getByRole('button', { name: 'Export CSV' }).click(), `${samples}cleaning-services-en.csv`);
await savePage(en.page, 'pdf-classic.png');

await en.page.goto(`${base}/#/lists`);
await en.page.getByRole('link', { name: /^Cleaning services/ }).click();
await en.page.waitForSelector('.preview-page svg');
await en.page.getByRole('button', { name: 'Import CSV' }).first().click();
const csv = [
  'Category,Name,Unit,Price incl. VAT,VAT',
  'Extras,Carpet cleaning,m²,9.50,25.5',
  'Extras,Ironing,h,48.00,25.5',
  'Extras,,h,45.00,25.5',
  'Extras,Curtain washing,pc,"1,234",25.5',
  'Extras,Window blinds,pc,12.00,24',
].join('\n');
await en.page.setInputFiles('[data-testid=csv-file]', { name: 'extras.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
await en.page.waitForSelector('.csv-result');
await save(en.page, 'csv-import.png');
await en.page.keyboard.press('Escape');

await en.page.goto(`${base}/#/lists`);
await en.page.getByRole('link', { name: /^Property maintenance/ }).click();
await en.page.waitForSelector('.preview-page svg');
await downloadFrom(en.page, () => en.page.getByRole('button', { name: 'Export PDF' }).click(), `${samples}property-maintenance-en.pdf`);
await savePage(en.page, 'pdf-modern.png');

await en.page.goto(`${base}/#/templates/builtin-modern`);
await en.page.waitForSelector('.preview-page svg');
await en.page.getByRole('button', { name: 'Copy and customise' }).click();
await en.page.waitForSelector('input[aria-label="Accent colour (hex)"]:not([disabled])');
await en.page.fill('input[aria-label="Accent colour (hex)"]', '#7c3aed');
await en.page.getByLabel('Striped rows').uncheck();
await en.page.waitForTimeout(600);
await save(en.page, 'templates.png');

await en.page.goto(`${base}/#/company`);
await en.page.waitForSelector('.preview-page svg');
await save(en.page, 'company.png');

await en.page.goto(`${base}/#/settings`);
await en.page.waitForSelector('.vat-table');
await downloadFrom(en.page, () => en.page.getByRole('button', { name: 'Export backup (JSON)' }).click(), `${samples}sample-backup.json`);
await save(en.page, 'settings.png', { fullPage: true });

// Phone

const mobile = await session('en-GB', phone);
await loadSamples(mobile.page, 'Load sample price lists');
await mobile.page.getByRole('link', { name: /^Cleaning services/ }).click();
await mobile.page.waitForSelector('.row-editor');
await mobile.page.evaluate(() => document.querySelector('.categories')?.scrollIntoView());
await mobile.page.evaluate(() => window.scrollBy(0, -150));
await save(mobile.page, 'mobile-editor.png');
await mobile.page.getByRole('tab', { name: 'Preview' }).click();
await mobile.page.waitForSelector('.preview-page svg');
await mobile.page.evaluate(() => window.scrollTo(0, 0));
await save(mobile.page, 'mobile-preview.png');

// Finnish

const fi = await session('fi-FI');
await loadSamples(fi.page, 'Lataa esimerkkihinnastot');
await fi.page.getByRole('link', { name: /^Siivouspalvelut/ }).click();
await fi.page.waitForSelector('.preview-page svg');
await save(fi.page, 'editor-fi.png');
await downloadFrom(fi.page, () => fi.page.getByRole('button', { name: 'Vie PDF' }).click(), `${samples}siivouspalvelut-fi.pdf`);
await downloadFrom(fi.page, () => fi.page.getByRole('button', { name: 'Vie CSV' }).click(), `${samples}siivouspalvelut-fi.csv`);

for (const b of Object.values(browsers)) await b.close();
if (problems.length) {
  console.log('\nProblems:\n' + problems.join('\n'));
  process.exitCode = 1;
}
