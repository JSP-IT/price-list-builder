// Captures the README screenshots and the sample files from a running copy of the application.
//   npm run build && npx vite preview --port 4173
//   npm install --no-save playwright-core
//   node scripts/screenshots.mjs http://localhost:4173              English and Finnish sets
//   node scripts/screenshots.mjs http://localhost:4173 --lang fi    one language only (en or fi)
// The English screenshots go to docs/screenshots/ and the Finnish ones, with the Finnish user interface and sample
// data, to docs/screenshots/fi/ with the same file names.
// Uses the locally installed Microsoft Edge (set BROWSER_CHANNEL=chrome for Google Chrome). Every run starts from an
// empty browser profile and loads the sample price lists through the user interface. SCREENSHOT_NOW=2026-12-05T22:18
// starts the browser's clock at that time, to retake a set for the date of the others.
import { chromium } from 'playwright-core';
import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const langFlag = args.indexOf('--lang');
const only = langFlag >= 0 ? args.splice(langFlag, 2)[1] : null;
if (only && only !== 'en' && only !== 'fi') throw new Error('--lang must be "en" or "fi"');
const languages = only ? [only] : ['en', 'fi'];
const base = args[0] ?? 'http://localhost:4173';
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
  if (process.env.SCREENSHOT_NOW) await context.clock.install({ time: new Date(process.env.SCREENSHOT_NOW) });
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

// Texts the script looks for and the data it types in, per language. The Finnish set uses the Finnish sample price
// lists and imports the same rows as the English set, written as a Finnish spreadsheet program saves them.
const TEXT = {
  en: {
    locale: 'en-GB',
    loadSamples: 'Load sample price lists',
    cleaning: /^Cleaning services/,
    maintenance: /^Property maintenance/,
    exportPdf: 'Export PDF',
    exportCsv: 'Export CSV',
    importCsv: 'Import CSV',
    customise: 'Copy and customise',
    accent: 'Accent colour (hex)',
    striped: 'Striped rows',
    backup: 'Export backup (JSON)',
    preview: 'Preview',
    csvName: 'extras.csv',
    csv: [
      'Category,Name,Unit,Price incl. VAT,VAT',
      'Extras,Carpet cleaning,m²,9.50,25.5',
      'Extras,Ironing,h,48.00,25.5',
      'Extras,,h,45.00,25.5',
      'Extras,Curtain washing,pc,"1,234",25.5',
      'Extras,Window blinds,pc,12.00,24',
    ],
  },
  fi: {
    locale: 'fi-FI',
    loadSamples: 'Lataa esimerkkihinnastot',
    cleaning: /^Siivouspalvelut/,
    maintenance: /^Kiinteistöhuolto/,
    exportPdf: 'Vie PDF',
    exportCsv: 'Vie CSV',
    importCsv: 'Tuo CSV',
    customise: 'Kopioi ja muokkaa',
    accent: 'Korostusväri (hex)',
    striped: 'Raidalliset rivit',
    backup: 'Vie varmuuskopio (JSON)',
    preview: 'Esikatselu',
    csvName: 'lisapalvelut.csv',
    csv: [
      'Kategoria;Nimi;Yksikkö;Hinta sis. alv;Alv',
      'Lisäpalvelut;Maton pesu;m²;9,50;25,5',
      'Lisäpalvelut;Silitys;h;48,00;25,5',
      'Lisäpalvelut;;h;45,00;25,5',
      'Lisäpalvelut;Verhojen pesu;kpl;"1,234";25,5',
      'Lisäpalvelut;Sälekaihtimet;kpl;12,00;24',
    ],
  },
};

// The English set goes to docs/screenshots/ and the Finnish set to docs/screenshots/fi/ with the same file names.
// The English set also saves the sample files; the Finnish set saves editor-fi.png and the Finnish sample files.
async function takeSet(lang) {
  const text = TEXT[lang];
  const dir = lang === 'en' ? '' : `${lang}/`;
  await mkdir(`${shots}${dir}`, { recursive: true });
  const { page } = await session(text.locale);
  await page.waitForSelector('.empty-state');
  await loadSamples(page, text.loadSamples);
  await save(page, `${dir}price-lists.png`);

  await page.getByRole('link', { name: text.cleaning }).click();
  await page.waitForSelector('.preview-page svg');
  await save(page, `${dir}editor.png`);
  if (lang === 'fi') await save(page, 'editor-fi.png');

  const cleaningFiles = lang === 'en' ? 'cleaning-services-en' : 'siivouspalvelut-fi';
  await downloadFrom(page, () => page.getByRole('button', { name: text.exportPdf }).click(), `${samples}${cleaningFiles}.pdf`);
  await downloadFrom(page, () => page.getByRole('button', { name: text.exportCsv }).click(), `${samples}${cleaningFiles}.csv`);
  await savePage(page, `${dir}pdf-classic.png`);

  await page.goto(`${base}/#/lists`);
  await page.getByRole('link', { name: text.cleaning }).click();
  await page.waitForSelector('.preview-page svg');
  await page.getByRole('button', { name: text.importCsv }).first().click();
  const csv = text.csv.join('\n');
  await page.setInputFiles('[data-testid=csv-file]', { name: text.csvName, mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.waitForSelector('.csv-result');
  await save(page, `${dir}csv-import.png`);
  await page.keyboard.press('Escape');

  await page.goto(`${base}/#/lists`);
  await page.getByRole('link', { name: text.maintenance }).click();
  await page.waitForSelector('.preview-page svg');
  if (lang === 'en') {
    await downloadFrom(page, () => page.getByRole('button', { name: text.exportPdf }).click(), `${samples}property-maintenance-en.pdf`);
  }
  await savePage(page, `${dir}pdf-modern.png`);

  await page.goto(`${base}/#/templates/builtin-modern`);
  await page.waitForSelector('.preview-page svg');
  await page.getByRole('button', { name: text.customise }).click();
  await page.waitForSelector(`input[aria-label="${text.accent}"]:not([disabled])`);
  await page.fill(`input[aria-label="${text.accent}"]`, '#7c3aed');
  await page.getByLabel(text.striped).uncheck();
  await page.waitForTimeout(600);
  await save(page, `${dir}templates.png`);

  await page.goto(`${base}/#/company`);
  await page.waitForSelector('.preview-page svg');
  await save(page, `${dir}company.png`);

  await page.goto(`${base}/#/settings`);
  await page.waitForSelector('.vat-table');
  if (lang === 'en') {
    await downloadFrom(page, () => page.getByRole('button', { name: text.backup }).click(), `${samples}sample-backup.json`);
  }
  await save(page, `${dir}settings.png`, { fullPage: true });

  // Phone

  const mobile = await session(text.locale, phone);
  await loadSamples(mobile.page, text.loadSamples);
  await mobile.page.getByRole('link', { name: text.cleaning }).click();
  await mobile.page.waitForSelector('.row-editor');
  await mobile.page.evaluate(() => document.querySelector('.categories')?.scrollIntoView());
  await mobile.page.evaluate(() => window.scrollBy(0, -150));
  await save(mobile.page, `${dir}mobile-editor.png`);
  await mobile.page.getByRole('tab', { name: text.preview }).click();
  await mobile.page.waitForSelector('.preview-page svg');
  await mobile.page.evaluate(() => window.scrollTo(0, 0));
  await save(mobile.page, `${dir}mobile-preview.png`);
}

for (const lang of languages) await takeSet(lang);

for (const b of Object.values(browsers)) await b.close();
if (problems.length) {
  console.log('\nProblems:\n' + problems.join('\n'));
  process.exitCode = 1;
}
