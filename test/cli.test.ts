// @vitest-environment node
// The command-line tool: the same result as the app's own functions, its messages and its exit codes. The browser test
// e2e/cli.spec.ts compares the built tool with the app in a real browser.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { run } from '../cli/run';
import { renderPdf } from '../src/document/pdf';
import { findTemplate } from '../src/domain/defaults';
import type { Language, PriceList } from '../src/domain/types';
import { parseBackup } from '../src/io/backup';
import { applyImport, importCsv } from '../src/io/csv';

const BACKUP = 'samples/sample-backup.json';
const CSV = 'samples/cleaning-services-en.csv';
const CLEANING = 'Cleaning services 2027';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'plb-cli-'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

async function cli(args: string[], language: Language = 'en') {
  let out = '';
  let err = '';
  const code = await run(args, { out: (s) => (out += s), err: (s) => (err += s), version: '1.2.3', language });
  return { code, out, err };
}
const file = (name: string, content: string | Uint8Array) => {
  writeFileSync(join(dir, name), content);
  return join(dir, name);
};
const backupWith = (change: (backup: { settings: Record<string, unknown>; priceLists: PriceList[] }) => void) => {
  const backup = JSON.parse(readFileSync(BACKUP, 'utf8'));
  change(backup);
  return file('backup.json', JSON.stringify(backup));
};
const output = () => join(dir, 'out.pdf');

describe('making the PDF', () => {
  it('gives byte for byte what the app makes from the same backup and CSV file', async () => {
    // The names of fonts and images in a PDF are random, and it holds the time it was made.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-15T08:00:00Z') });
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const data = await parseBackup(readFileSync(BACKUP, 'utf8'));
    const app = async (list: PriceList) => Buffer.from(await renderPdf({ list, template: findTemplate(data.templates, list.templateId), company: data.company, vatRates: data.settings.vatRates }));

    for (const list of data.priceLists) {
      expect(await cli(['--backup', BACKUP, '--list', list.name, '--output', output()])).toMatchObject({ code: 0, err: '' });
      expect(readFileSync(output()).equals(await app(list)), list.name).toBe(true);
    }

    const list = data.priceLists[1]!;
    const { rows } = importCsv(readFileSync(CSV, 'utf8'), { settings: data.settings, priceEntry: list.priceEntry });
    for (const [mode, flags] of [['replace', []], ['append', ['--add-rows']]] as const) {
      expect((await cli(['--backup', BACKUP, '--list', list.id, '--csv', CSV, '--output', output(), ...flags])).code).toBe(0);
      expect(readFileSync(output()).equals(await app(applyImport(list, rows, mode, 'Other')!)), mode).toBe(true);
    }
  });

  it('puts the given days of validity on the document, and leaves the backup and the CSV file as they were', async () => {
    const before = [readFileSync(BACKUP), readFileSync(CSV)];
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-15T08:00:00Z') });
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const data = await parseBackup(readFileSync(BACKUP, 'utf8'));
    const list = { ...data.priceLists[0]!, validFrom: '2027-02-01', validUntil: '' };
    const result = await cli(['--backup', BACKUP, '--list', CLEANING, '--valid-from=2027-02-01', '--valid-until=', '--output', output()]);
    expect(result).toEqual({ code: 0, err: '', out: `${output()}: ${CLEANING}, ${list.categories.flatMap((c) => c.rows).length} rows.\n` });
    const expected = await renderPdf({ list, template: findTemplate(data.templates, list.templateId), company: data.company, vatRates: data.settings.vatRates });
    expect(readFileSync(output()).equals(Buffer.from(expected))).toBe(true);
    expect([readFileSync(BACKUP), readFileSync(CSV)]).toEqual(before);
    expect(readdirSync(dir)).toEqual(['out.pdf']);
  });

  it('needs no choice when the backup has one price list, and reads CSV files saved by older Excel versions', async () => {
    const backup = backupWith((b) => b.priceLists.splice(1));
    const csv = file('hinnat.csv', Buffer.from('Nimi;Hinta;Alv\r\nPesu ja kiillotus, s\u00e4iliö;12,50;25,5\r\n', 'latin1'));
    expect((await cli(['--backup', backup, '--csv', csv, '--output', output()])).code).toBe(0);
    expect((await PDFDocument.load(readFileSync(output()))).getPageCount()).toBe(1);
  });

  it('warns about characters that the PDF cannot show and columns that it does not know', async () => {
    const csv = file('prices.csv', 'Name,Price,Colour\nTea 茶,3.50,green\n');
    const result = await cli(['--backup', BACKUP, '--list', CLEANING, '--csv', csv, '--output', output()]);
    expect(result.code).toBe(0);
    expect(result.err).toContain('Unknown columns are ignored: Colour');
    expect(result.err).toContain('"?" instead: 茶');
  });
});

describe('input that the app refuses', () => {
  it('ends with 1, tells the line of every CSV problem and leaves an earlier PDF as it was', async () => {
    writeFileSync(output(), 'earlier');
    const csv = file('prices.csv', 'Category,Name,Price,VAT\nParts,Battery,49.90,25.5\nParts,,10,25.5\nParts,Cable,1.234,24\n');
    const args = ['--backup', BACKUP, '--list', CLEANING, '--csv', csv, '--output', output()];
    const result = await cli(args);
    expect(result.code).toBe(1);
    expect(result.out).toBe('');
    expect(result.err.split('\n')).toEqual([
      `${csv}: Line 3: the name is missing`,
      `${csv}: Line 4: VAT 24 % is not one of your VAT rates; add it in the settings first`,
      `${csv}: Line 4: “1.234” is not a price (use at most two decimals)`,
      'No PDF was made. Correct the rows, or leave them out with --skip-errors.',
      '',
    ]);
    expect(readFileSync(output(), 'utf8')).toBe('earlier');

    // As in the app after the person has seen the problems: the other rows are imported.
    const skipped = await cli([...args, '--skip-errors']);
    expect(skipped.code).toBe(0);
    expect(skipped.out).toContain('1 rows');
    expect(skipped.err).toContain('Warning: ' + csv + ': Line 3');
  });

  it('ends with 1 for files that are not usable', async () => {
    const refused = async (...args: string[]) => {
      const result = await cli([...args, '--output', output()]);
      expect(result.code, args.join(' ')).toBe(1);
      expect(result.out).toBe('');
      return result.err;
    };
    const one = ['--backup', BACKUP, '--list', CLEANING];
    expect(await refused('--backup', join(dir, 'none.json'))).toContain('none.json: the file cannot be read (ENOENT)');
    expect(await refused('--backup', file('a.json', '{'))).toContain('The file is not a JSON file.');
    expect(await refused('--backup', file('b.json', '{"format":"other"}'))).toContain('not a Price List Builder backup');
    const damaged = backupWith((b) => (b.priceLists[0]!.categories[0]!.rows[0]!.price = -1));
    expect(await refused('--backup', damaged)).toContain('problem at priceLists[0].categories[0].rows[0].price');
    expect(await refused('--backup', backupWith((b) => b.priceLists.splice(0)))).toContain('no price lists');
    expect(await refused('--backup', BACKUP, '--list', 'Other')).toContain(CLEANING);
    const twins = backupWith((b) => b.priceLists.forEach((l) => (l.name = 'Same')));
    expect(await refused('--backup', twins, '--list', 'same')).toContain('Choose one by its id');
    expect(await refused(...one, '--csv', join(dir, 'none.csv'))).toContain('none.csv: the file cannot be read');
    expect(await refused(...one, '--csv', file('c.csv', 'Name\nTea\n'))).toContain('The file has no Price column.');
    expect(await refused(...one, '--csv', file('d.csv', 'Name,Price\n'))).toContain('The file has no rows that can be imported.');
    expect((await cli([...one, '--output', join(dir, 'none', 'x.pdf')])).err).toContain('the file cannot be written (ENOENT)');
    expect(readdirSync(dir).filter((f) => f.endsWith('.pdf') || f.endsWith('.tmp'))).toEqual([]);
  });
});

describe('usage', () => {
  it('ends with 2 for wrong arguments', async () => {
    for (const [args, message] of [
      [[], 'Give the backup file with --backup.'],
      [['--backup'], '--backup needs a value.'],
      [['--backup', '--show-lists'], '--backup needs a value.'],
      [['--backup', BACKUP, '--price', 'x'], 'Unknown option --price.'],
      [['--backup', BACKUP, 'prices.csv'], 'Unexpected argument "prices.csv".'],
      [['--backup', BACKUP, '--add-rows'], '--add-rows needs --csv.'],
      [['--backup', BACKUP, '--valid-from', '1.2.2027'], '--valid-from must be a date'],
      [['--backup', BACKUP, '--lang', 'sv'], '--lang must be fi or en.'],
      [['--backup', BACKUP, '--list', CLEANING, '--output', BACKUP], '--output would overwrite'],
      [['--backup', BACKUP], 'The backup has 3 price lists.'],
    ] as const) {
      const result = await cli([...args]);
      expect(result, args.join(' ')).toMatchObject({ code: 2, out: '' });
      expect(result.err).toContain(message);
    }
  });

  it('shows the help, the version and the price lists of a backup', async () => {
    const help = await cli(['--help']);
    expect(help).toMatchObject({ code: 0, err: '' });
    expect(help.out).toContain('Examples:');
    const helpFi = await cli(['--help', '--lang', 'fi']);
    expect(helpFi.out).toContain('Esimerkkejä:');
    // Both languages explain the same options.
    const options = (text: string) => [...new Set(text.match(/^ {2}--[a-z-]+/gm))];
    expect(options(helpFi.out)).toEqual(options(help.out));
    expect(await cli(['--version'])).toEqual({ code: 0, out: '1.2.3\n', err: '' });
    const lists = await cli(['--backup', BACKUP, '--show-lists']);
    expect(lists.out.split('\n')).toHaveLength(4);
    expect(lists.out).toMatch(new RegExp(`^[0-9a-f-]{36} {2}${CLEANING}$`, 'm'));
  });

  it('speaks the language asked for, else the one of the app in the backup, else the one of the terminal', async () => {
    const finnish = backupWith((b) => (b.settings.language = 'fi'));
    expect((await cli(['--backup', finnish, '--list', 'x'])).err).toContain('ei ole hinnastoa "x"');
    expect((await cli(['--backup', finnish, '--list', 'x', '--lang', 'en'])).err).toContain('has no price list "x"');
    expect((await cli([], 'fi')).err).toBe('Anna varmuuskopiotiedosto valinnalla --backup. Katso --help.\n');
    const csv = file('rows.csv', 'Nimi;Hinta\nPesu;1,234\n');
    expect((await cli(['--backup', finnish, '--list', CLEANING, '--csv', csv])).err).toContain('Rivi 2: ”1,234” ei ole hinta');
  });
});
