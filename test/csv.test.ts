import { describe, expect, it } from 'vitest';
import { defaultSettings, newPriceList } from '../src/domain/defaults';
import { pricesOf } from '../src/domain/money';
import { samplePriceLists } from '../src/domain/samples';
import { CsvFormatError, applyImport, detectDelimiter, exportCsv, fileNameFor, importCsv, normalizeHeader, parseCsv, safeCell } from '../src/io/csv';

const settings = defaultSettings('fi');
const rate = (bp: number) => settings.vatRates.find((r) => r.basisPoints === bp)!.id;

describe('CSV parsing', () => {
  it('reads quoted fields with delimiters, quotes and line breaks', () => {
    const records = parseCsv('a,b,c\r\n"x, y","say ""hi""","two\nlines"\n1,2,3', ',');
    expect(records.map((r) => r.fields)).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'say "hi"', 'two\nlines'],
      ['1', '2', '3'],
    ]);
    expect(records.map((r) => r.line)).toEqual([1, 2, 4]);
  });

  it('detects semicolons, commas and tabs from the header line', () => {
    expect(detectDelimiter('Nimi;Hinta;Alv\n"a,b";1,50;24')).toBe(';');
    expect(detectDelimiter('Name,Price\nx,1')).toBe(',');
    expect(detectDelimiter('Name\tPrice\nx\t1')).toBe('\t');
    expect(detectDelimiter('"Name;x",Price')).toBe(',');
  });

  it('ignores a byte order mark', () => {
    expect(parseCsv('﻿Name,Price\nx,1')[0]!.fields[0]).toBe('Name');
  });

  it('refuses an unclosed quotation mark', () => {
    expect(() => parseCsv('Name,Price\n"x,1', ',')).toThrow(CsvFormatError);
  });

  it('normalises headers in both languages', () => {
    expect(normalizeHeader(' Price excl. VAT ')).toBe('price_excl_vat');
    expect(normalizeHeader('Yksikkö')).toBe('yksikko');
    expect(normalizeHeader('ALV %')).toBe('alv');
    expect(normalizeHeader('Hinta (sis. ALV)')).toBe('hinta_sis_alv');
  });
});

describe('CSV import', () => {
  it('imports Finnish files with decimal commas', () => {
    const result = importCsv('Kategoria;Nimi;Kuvaus;Yksikkö;Hinta;Alv;Alkaen\nSiivous;Ylläpitosiivous;Viikoittain;h;52,00;25,5;\nSiivous;Muuttosiivous;;kerta;290;25,5;kyllä', {
      settings,
      priceEntry: 'gross',
    });
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({ line: 2, category: 'Siivous', row: { name: 'Ylläpitosiivous', description: 'Viikoittain', unit: 'h', price: 5200, vatRateId: rate(2550), fromPrice: false } });
    expect(result.rows[1]!.row).toMatchObject({ price: 29000, fromPrice: true });
  });

  it('uses the default VAT rate when the file has no VAT column', () => {
    const result = importCsv('Name,Price\nConsulting,100', { settings, priceEntry: 'net' });
    expect(result.rows[0]!.row.vatRateId).toBe(settings.defaultVatRateId);
  });

  it('converts prices given the other way to the way the list enters them', () => {
    const net = importCsv('Name,Price excl. VAT,VAT\nX,100.00,25.5', { settings, priceEntry: 'gross' });
    expect(net.rows[0]!.row.price).toBe(12550);
    const gross = importCsv('Name,Price incl. VAT,VAT\nX,125.50,25.5', { settings, priceEntry: 'net' });
    expect(gross.rows[0]!.row.price).toBe(10000);
  });

  it('prefers the column that matches the list when both prices are present', () => {
    const result = importCsv('Name,Price excl. VAT,Price incl. VAT,VAT\nX,41.43,52.00,25.5', { settings, priceEntry: 'gross' });
    expect(result.rows[0]!.row.price).toBe(5200);
  });

  it('reports every problem with its line number and skips those rows', () => {
    const csv = ['Name,Price,VAT,Unit', ',10,25.5,h', 'Too precise,1.234,25.5,h', 'Odd VAT,10,abc,h', 'Unknown VAT,10,24,h', 'No price,,25.5,h', `Long unit,10,25.5,${'x'.repeat(31)}`, 'Fine,10,10,h'].join('\n');
    const result = importCsv(csv, { settings, priceEntry: 'gross' });
    expect(result.rows.map((r) => r.row.name)).toEqual(['Fine']);
    expect(result.errors).toEqual([
      { line: 2, code: 'nameMissing' },
      { line: 3, code: 'priceInvalid', value: '1.234' },
      { line: 4, code: 'vatInvalid', value: 'abc' },
      { line: 5, code: 'vatUnknown', value: '24' },
      { line: 6, code: 'priceMissing' },
      { line: 7, code: 'unitTooLong' },
    ]);
  });

  it('refuses files without name or price columns, and empty files', () => {
    expect(() => importCsv('Price\n1', { settings, priceEntry: 'gross' })).toThrow(expect.objectContaining({ code: 'noNameColumn' }));
    expect(() => importCsv('Name\nx', { settings, priceEntry: 'gross' })).toThrow(expect.objectContaining({ code: 'noPriceColumn' }));
    expect(() => importCsv('\n\n', { settings, priceEntry: 'gross' })).toThrow(expect.objectContaining({ code: 'empty' }));
  });

  it('refuses too many rows', () => {
    const csv = 'Name,Price\n' + 'x,1\n'.repeat(5001);
    expect(() => importCsv(csv, { settings, priceEntry: 'gross' })).toThrow(expect.objectContaining({ code: 'tooManyRows' }));
  });

  it('lists unknown columns and keeps formula-like text as plain text', () => {
    const result = importCsv("Name,Price,Colour\n'=SUM(A1),5,red", { settings, priceEntry: 'gross' });
    expect(result.ignored).toEqual(['Colour']);
    expect(result.rows[0]!.row.name).toBe('=SUM(A1)');
  });

  it('adds rows to matching categories or new ones, and can replace all rows', () => {
    const list = { ...newPriceList(settings, 'Test', 'fi'), categories: [{ id: 'c1', name: 'Siivous', description: '', rows: [] }] };
    const { rows } = importCsv('Category,Name,Price\nsiivous,A,1\nIkkunat,B,2\n,C,3', { settings, priceEntry: 'gross' });
    const appended = applyImport(list, rows, 'append', 'Muut')!;
    expect(appended.categories.map((c) => [c.name, c.rows.map((r) => r.name)])).toEqual([
      ['Siivous', ['A']],
      ['Ikkunat', ['B']],
      ['Muut', ['C']],
    ]);
    const replaced = applyImport(appended, rows.slice(1, 2), 'replace', 'Muut')!;
    expect(replaced.categories.map((c) => c.name)).toEqual(['Ikkunat']);
    expect(list.categories[0]!.rows).toEqual([]);
  });
});

describe('CSV export', () => {
  it('writes both prices and re-imports to the same entered prices', () => {
    for (const language of ['fi', 'en'] as const) {
      const [list] = samplePriceLists(settings, 'fi');
      const csv = exportCsv(list!, settings, language);
      expect(csv.startsWith('﻿')).toBe(true);
      const result = importCsv(csv, { settings, priceEntry: list!.priceEntry });
      expect(result.errors).toEqual([]);
      const original = list!.categories.flatMap((c) => c.rows.map((r) => [c.name, r.name, r.description, r.unit, r.price, r.vatRateId, r.fromPrice]));
      expect(result.rows.map(({ category, row: r }) => [category, r.name, r.description, r.unit, r.price, r.vatRateId, r.fromPrice])).toEqual(original);
    }
  });

  it('writes Finnish files with semicolons and decimal commas', () => {
    const [list] = samplePriceLists(settings, 'fi');
    const lines = exportCsv(list!, settings, 'fi').replace('﻿', '').split('\r\n');
    expect(lines[0]).toBe('Kategoria;Nimi;Kuvaus;Yksikkö;Hinta alv 0;Hinta sis. alv;Alv;Alkaen');
    const row = list!.categories[0]!.rows[0]!;
    const prices = pricesOf(row.price, 'gross', 2550);
    expect(lines[1]).toBe(`Kotisiivous;Ylläpitosiivous;Imurointi, pintojen pyyhintä, keittiö ja märkätilat.;h;${(prices.net / 100).toFixed(2).replace('.', ',')};52,00;25,5;`);
  });

  it('protects cells that spreadsheets would run as formulas', () => {
    expect(safeCell('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`);
    expect(safeCell('+1')).toBe("'+1");
    expect(safeCell('-x')).toBe("'-x");
    expect(safeCell('@x')).toBe("'@x");
    expect(safeCell('Plain')).toBe('Plain');
    const list = { ...newPriceList(settings, 'X', 'en'), categories: [{ id: 'c', name: '=cmd', description: '', rows: [{ id: 'r', name: '@SUM(1)', description: '', unit: '', price: 100, vatRateId: rate(2550), fromPrice: false }] }] };
    const csv = exportCsv(list, settings, 'en');
    expect(csv).toContain(`'=cmd,'@SUM(1)`);
    expect(importCsv(csv, { settings, priceEntry: 'gross' }).rows[0]).toMatchObject({ category: '=cmd', row: { name: '@SUM(1)' } });
  });

  it('makes safe file names', () => {
    expect(fileNameFor('Hinnasto 2027 / Ääni & Kuva', 'pdf')).toBe('hinnasto-2027-aani-kuva.pdf');
    expect(fileNameFor('***', 'csv')).toBe('price-list.csv');
  });
});
