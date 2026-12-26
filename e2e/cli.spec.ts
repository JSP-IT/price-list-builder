// The command-line tool makes the same PDF as the app in a real browser, from the same backup and the same CSV file.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { decodePDFRawStream, PDFDocument, PDFRawStream } from 'pdf-lib';
import { serveStatic } from './static-site';

const BACKUP = resolve('samples', 'sample-backup.json');
const CSV = resolve('samples', 'cleaning-services-en.csv');

let site: Awaited<ReturnType<typeof serveStatic>>;
test.beforeAll(async () => {
  site = await serveStatic(resolve('dist'));
});
test.afterAll(() => site.close());

/** Every object of a PDF as text, without what differs from one export to the next: the time and random resource names. */
async function contents(pdf: Uint8Array): Promise<string[]> {
  const document = await PDFDocument.load(pdf, { updateMetadata: false });
  return document.context.enumerateIndirectObjects().map(([ref, object]) => {
    const text = object instanceof PDFRawStream ? `${object.dict} ${Buffer.from(decodePDFRawStream(object).decode()).toString('latin1')}` : String(object);
    return `${ref} ${text}`.replace(/(\/[A-Za-z]+(?:-[A-Za-z]+)*)-\d{6,}/g, '$1').replace(/\/(CreationDate|ModDate) \([^)]*\)/g, '/$1').replace(/\/Length \d+/g, '/Length');
  });
}

async function exported(page: Page): Promise<Uint8Array> {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export PDF' }).click();
  return readFileSync(await (await downloading).path());
}

test('makes the same PDF as the app, from a backup and from new prices in a CSV file', async ({ page }, info) => {
  const tool = (name: string, ...args: string[]) => {
    const file = info.outputPath(name);
    execFileSync(process.execPath, [resolve('cli/dist/price-list-pdf.mjs'), '--backup', BACKUP, '--output', file, ...args]);
    return readFileSync(file);
  };

  await page.goto(`${site.origin}/#/settings`);
  await page.getByTestId('backup-file').setInputFiles(BACKUP);
  await page.getByRole('dialog').getByRole('button', { name: 'Replace data' }).click();
  await expect(page.getByText('Backup restored.')).toBeVisible();

  const lists = (JSON.parse(readFileSync(BACKUP, 'utf8')) as { priceLists: { id: string; name: string }[] }).priceLists;
  expect(lists).toHaveLength(3);
  for (const { id, name } of lists) {
    await page.goto(`${site.origin}/#/lists/${id}`);
    await expect(page.getByLabel('Price list name')).toHaveValue(name);
    expect(await contents(tool(`${id}.pdf`, '--list', id))).toEqual(await contents(await exported(page)));
  }

  // The property maintenance list, priced without VAT, with the rows of another file.
  const { id } = lists[1]!;
  await page.goto(`${site.origin}/#/lists/${id}`);
  await page.getByRole('button', { name: 'Import CSV' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Import rows from CSV' });
  await dialog.getByTestId('csv-file').setInputFiles(CSV);
  await dialog.getByLabel('Replace all existing rows').check();
  await dialog.getByRole('button', { name: /^Import \d+ rows$/ }).click();
  await expect(dialog).toBeHidden();
  const fromApp = await contents(await exported(page));
  expect(await contents(tool('csv.pdf', '--list', id, '--csv', CSV))).toEqual(fromApp);
  expect(await contents(tool('other.pdf', '--list', id))).not.toEqual(fromApp);
});
