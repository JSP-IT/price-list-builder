// Local mode is a guarantee: nothing leaves the browser. This goes through the main work on the production build, served
// by a plain static web server, and records every request (integration contract of JSP-IT Business Suite, "Local mode").
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { serveStatic, watchRequests } from './static-site';

let site: Awaited<ReturnType<typeof serveStatic>>;

test.beforeAll(async () => {
  site = await serveStatic(resolve('dist'));
});
test.afterAll(() => site.close());

/** What a file that the person saves from the page contains. */
async function saved(page: Page, save: () => Promise<void>) {
  const downloading = page.waitForEvent('download');
  await save();
  const download = await downloading;
  return { name: download.suggestedFilename(), content: readFileSync(await download.path()) };
}

/** Fails when the page can connect to another origin: its own policy (the meta element) must refuse it. */
async function expectPolicy(page: Page) {
  const violated = await page.evaluate(
    () =>
      new Promise<string>((done) => {
        document.addEventListener('securitypolicyviolation', (e) => done(e.effectiveDirective), { once: true });
        fetch('https://other.example.test/').catch(() => undefined);
      }),
  );
  expect(violated).toBe('connect-src');
}

/** What the page's server saw in the whole test: only files, and the mode check. */
function expectOnlyFiles(requests: string[]) {
  expect(requests).toContain('GET /');
  expect(requests).toContain('GET /api/config');
  expect(requests.filter((r) => !r.startsWith('GET ') || (r.includes('/api/') && r !== 'GET /api/config'))).toEqual([]);
}

test('local mode sends nothing anywhere: samples, prices, CSV, PDF, backups, settings and both languages', async ({ context }) => {
  const forbidden = await watchRequests(context, site.origin);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  const nav = page.getByRole('navigation', { name: 'Main navigation' });

  await page.goto(`${site.origin}/`);
  await page.getByRole('button', { name: 'Load sample price lists' }).click();
  await page.getByRole('link', { name: /^Cleaning services/ }).click();
  const preview = page.getByRole('complementary', { name: 'Preview' });
  await expect(preview.getByText('Regular cleaning', { exact: true })).toBeVisible();

  // Change a price, add a row and import rows from a file.
  await page.getByLabel('Price including VAT').first().fill('62.75');
  await expect(preview.getByText('€62.75')).toBeVisible();
  await page.getByRole('button', { name: 'Import CSV' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Import rows from CSV' });
  await dialog.getByTestId('csv-file').setInputFiles({ name: 'rows.csv', mimeType: 'text/csv', buffer: Buffer.from('Category,Name,Price,VAT\nExtras,Carpet washing,49.90,25.5\n') });
  await dialog.getByRole('button', { name: 'Import 1 rows' }).click();
  await expect(preview.getByText('Carpet washing')).toBeVisible();

  // Files out: PDF, CSV and a backup.
  const pdf = await saved(page, () => page.getByRole('button', { name: 'Export PDF' }).click());
  expect(pdf.name).toMatch(/^cleaning-services-.*\.pdf$/);
  expect(pdf.content.subarray(0, 5).toString()).toBe('%PDF-');
  const csv = await saved(page, () => page.getByRole('button', { name: 'Export CSV' }).click());
  expect(csv.content.toString()).toContain('Carpet washing');
  for (const name of ['Templates', 'Company']) await nav.getByRole('link', { name }).click();
  await nav.getByRole('link', { name: 'Settings' }).click();
  const backup = await saved(page, () => page.getByRole('button', { name: 'Export backup (JSON)' }).click());
  expect(backup.content.toString()).toContain('Carpet washing');

  // A file in, and Finnish.
  await page.getByTestId('backup-file').setInputFiles(resolve('samples', 'sample-backup.json'));
  await page.getByRole('dialog').getByRole('button', { name: 'Replace data' }).click();
  await expect(page.getByText('Backup restored.')).toBeVisible();
  await page.getByLabel('Language').first().selectOption('fi');
  await expect(page.getByRole('heading', { level: 1, name: 'Asetukset' })).toBeVisible();

  // Everything is still there after a reload: it was kept in the browser.
  await expect(page.locator('.save-status')).toHaveText('Tallennettu tälle laitteelle');
  await page.reload();
  await page.getByRole('navigation').getByRole('link', { name: 'Hinnastot' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Cleaning services' })).toHaveCount(1);

  expect(errors).toEqual([]);
  expect(forbidden).toEqual([]);
  expectOnlyFiles(site.requests);
  await expectPolicy(page);
});
