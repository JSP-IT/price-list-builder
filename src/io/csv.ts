// CSV import and export of price-list rows.
//
// Import reads RFC 4180 files with a comma, semicolon or tab as the delimiter (detected from the header line), with
// or without a byte order mark. Columns are found by their header, in English or Finnish, in any order. Every row
// is checked; the file is imported only after the user has seen the result, and rows with errors are skipped.
//
// Export writes UTF-8 with a byte order mark, so spreadsheet programs open Finnish letters correctly: semicolons and
// decimal commas in Finnish, commas and decimal points in English. Cells that a spreadsheet would run as a formula
// get a leading apostrophe.

import { newId } from '../domain/ids';
import { formatCsvAmount, formatVat, convertEntered, parseMoney, parseVatPercent, pricesOf } from '../domain/money';
import { LIMITS, type Category, type Language, type PriceEntry, type PriceList, type Row, type Settings } from '../domain/types';

export type Delimiter = ',' | ';' | '\t';

export class CsvFormatError extends Error {
  constructor(readonly code: 'empty' | 'tooLarge' | 'unclosedQuote' | 'noNameColumn' | 'noPriceColumn' | 'tooManyRows') {
    super(code);
  }
}

/** Detects the delimiter from the first line: the most frequent of ; , and tab outside quotes. */
export function detectDelimiter(text: string): Delimiter {
  const counts: Record<Delimiter, number> = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === '\n' || ch === '\r')) break;
    else if (!quoted && (ch === ',' || ch === ';' || ch === '\t')) counts[ch]++;
  }
  if (counts[';'] >= counts[','] && counts[';'] >= counts['\t'] && counts[';'] > 0) return ';';
  if (counts['\t'] > counts[',']) return '\t';
  return ',';
}

/** Splits CSV text into records of fields. Each record carries the line number where it starts. */
export function parseCsv(text: string, delimiter = detectDelimiter(text.replace(/^\ufeff/, ''))): { line: number; fields: string[] }[] {
  const src = text.replace(/^\ufeff/, '');
  const records: { line: number; fields: string[] }[] = [];
  let fields: string[] = [];
  let field = '';
  let quoted = false;
  let line = 1;
  let recordLine = 1;
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else {
        if (ch === '\n') line++;
        field += ch;
      }
      i++;
      continue;
    }
    if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === delimiter) {
      fields.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      fields.push(field);
      records.push({ line: recordLine, fields });
      fields = [];
      field = '';
      if (ch === '\r' && src[i + 1] === '\n') i++;
      line++;
      recordLine = line;
    } else {
      field += ch;
    }
    i++;
  }
  if (quoted) throw new CsvFormatError('unclosedQuote');
  if (field !== '' || fields.length > 0) {
    fields.push(field);
    records.push({ line: recordLine, fields });
  }
  return records;
}

type Column = 'category' | 'name' | 'description' | 'unit' | 'price' | 'net' | 'gross' | 'vat' | 'from';

const HEADER_ALIASES: Record<string, Column> = {
  category: 'category',
  kategoria: 'category',
  ryhma: 'category',
  name: 'name',
  product: 'name',
  item: 'name',
  nimi: 'name',
  tuote: 'name',
  nimike: 'name',
  description: 'description',
  kuvaus: 'description',
  unit: 'unit',
  yksikko: 'unit',
  price: 'price',
  hinta: 'price',
  price_excl_vat: 'net',
  price_excluding_vat: 'net',
  net_price: 'net',
  hinta_alv_0: 'net',
  hinta_alv0: 'net',
  veroton_hinta: 'net',
  hinta_ilman_alv: 'net',
  price_incl_vat: 'gross',
  price_including_vat: 'gross',
  gross_price: 'gross',
  hinta_sis_alv: 'gross',
  verollinen_hinta: 'gross',
  vat: 'vat',
  vat_rate: 'vat',
  vat_percent: 'vat',
  alv: 'vat',
  alv_prosentti: 'vat',
  alv_kanta: 'vat',
  from_price: 'from',
  from: 'from',
  alkaen: 'from',
  alkaen_hinta: 'from',
};

/** "Price excl. VAT" → "price_excl_vat", "Yksikkö" → "yksikko", "ALV %" → "alv". */
export function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export type RowErrorCode =
  | 'nameMissing'
  | 'nameTooLong'
  | 'descriptionTooLong'
  | 'unitTooLong'
  | 'categoryTooLong'
  | 'priceMissing'
  | 'priceInvalid'
  | 'vatInvalid'
  | 'vatUnknown';

export interface RowError {
  line: number;
  code: RowErrorCode;
  value?: string;
}

export interface ImportedRow {
  line: number;
  category: string;
  row: Row;
}

export interface CsvImport {
  rows: ImportedRow[];
  errors: RowError[];
  /** Columns recognised from the header. */
  columns: Column[];
  /** Header cells that were not recognised and were ignored. */
  ignored: string[];
}

export interface ImportContext {
  settings: Settings;
  /** Prices are stored the way the target list enters them. */
  priceEntry: PriceEntry;
}

const TRUE_VALUES = new Set(['1', 'x', 'yes', 'true', 'kylla', 'k', 'y']);

/** A spreadsheet's formula-safe apostrophe in front of = + - @ is taken off. */
function cell(value: string | undefined): string {
  const v = (value ?? '').trim();
  return /^'[=+\-@]/.test(v) ? v.slice(1) : v;
}

/** Reads price-list rows from CSV text. Throws CsvFormatError when the file as a whole cannot be used. */
export function importCsv(text: string, ctx: ImportContext): CsvImport {
  if (text.length > LIMITS.csvBytes) throw new CsvFormatError('tooLarge');
  const records = parseCsv(text).filter((r) => r.fields.some((f) => f.trim() !== ''));
  if (records.length === 0) throw new CsvFormatError('empty');
  const [header, ...data] = records;
  if (data.length > LIMITS.rowsPerList) throw new CsvFormatError('tooManyRows');

  const index = new Map<Column, number>();
  const ignored: string[] = [];
  header!.fields.forEach((h, i) => {
    const column = HEADER_ALIASES[normalizeHeader(h)];
    if (column && !index.has(column)) index.set(column, i);
    else if (h.trim()) ignored.push(h.trim());
  });
  if (!index.has('name')) throw new CsvFormatError('noNameColumn');
  if (!index.has('price') && !index.has('net') && !index.has('gross')) throw new CsvFormatError('noPriceColumn');

  // The column to read the price from, and whether it holds prices excluding VAT ("net") or including VAT.
  const entry = ctx.priceEntry;
  const priceColumn: { column: Column; basis: PriceEntry } = index.has('price')
    ? { column: 'price', basis: entry }
    : index.has(entry)
      ? { column: entry, basis: entry }
      : { column: entry === 'net' ? 'gross' : 'net', basis: entry === 'net' ? 'gross' : 'net' };

  const rates = ctx.settings.vatRates;
  const defaultRate = rates.find((r) => r.id === ctx.settings.defaultVatRateId) ?? rates[0]!;
  const rows: ImportedRow[] = [];
  const errors: RowError[] = [];
  const get = (fields: string[], column: Column) => (index.has(column) ? cell(fields[index.get(column)!]) : '');

  for (const { line, fields } of data) {
    const rowErrors: RowError[] = [];
    const fail = (code: RowErrorCode, value?: string) => rowErrors.push(value === undefined ? { line, code } : { line, code, value });
    const name = get(fields, 'name');
    const description = get(fields, 'description');
    const unit = get(fields, 'unit');
    const category = get(fields, 'category');
    if (!name) fail('nameMissing');
    if (name.length > LIMITS.name) fail('nameTooLong');
    if (description.length > LIMITS.description) fail('descriptionTooLong');
    if (unit.length > LIMITS.unit) fail('unitTooLong');
    if (category.length > LIMITS.name) fail('categoryTooLong');

    let rate = defaultRate;
    const vatText = get(fields, 'vat');
    if (vatText) {
      const bp = parseVatPercent(vatText);
      const found = bp === null ? undefined : rates.find((r) => r.basisPoints === bp);
      if (bp === null) fail('vatInvalid', vatText);
      else if (!found) fail('vatUnknown', vatText);
      else rate = found;
    }

    const priceText = get(fields, priceColumn.column);
    const cents = priceText ? parseMoney(priceText) : null;
    if (!priceText) fail('priceMissing');
    else if (cents === null) fail('priceInvalid', priceText);

    if (rowErrors.length) {
      errors.push(...rowErrors);
      continue;
    }
    rows.push({
      line,
      category,
      row: {
        id: newId(),
        name,
        description,
        unit,
        price: convertEntered(cents!, priceColumn.basis, entry, rate.basisPoints),
        vatRateId: rate.id,
        fromPrice: TRUE_VALUES.has(normalizeHeader(get(fields, 'from'))),
      },
    });
  }
  return { rows, errors, columns: [...index.keys()], ignored };
}

export type ImportMode = 'append' | 'replace';

/**
 * Adds imported rows to a list. Rows go to the category with the same name (case-insensitive), which is created at
 * the end when missing; rows without a category go to the category named `uncategorized`.
 * Returns null when the result would exceed the limits on categories or rows.
 */
export function applyImport(list: PriceList, imported: ImportedRow[], mode: ImportMode, uncategorized: string): PriceList | null {
  const categories: Category[] = mode === 'replace' ? [] : list.categories.map((c) => ({ ...c, rows: [...c.rows] }));
  const byName = new Map(categories.map((c) => [c.name.trim().toLowerCase(), c]));
  for (const { category, row } of imported) {
    const name = category || uncategorized;
    const key = name.trim().toLowerCase();
    let target = byName.get(key);
    if (!target) {
      target = { id: newId(), name, description: '', rows: [] };
      categories.push(target);
      byName.set(key, target);
    }
    target.rows.push(row);
  }
  if (categories.length > LIMITS.categories) return null;
  if (categories.reduce((n, c) => n + c.rows.length, 0) > LIMITS.rowsPerList) return null;
  return { ...list, categories };
}

/** Prefixes cells that spreadsheet programs would evaluate as formulas. */
export function safeCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function quote(value: string, delimiter: Delimiter): string {
  return /["\r\n]/.test(value) || value.includes(delimiter) ? `"${value.replace(/"/g, '""')}"` : value;
}

const EXPORT_HEADERS: Record<Language, string[]> = {
  en: ['Category', 'Name', 'Description', 'Unit', 'Price excl. VAT', 'Price incl. VAT', 'VAT', 'From price'],
  fi: ['Kategoria', 'Nimi', 'Kuvaus', 'Yksikkö', 'Hinta alv 0', 'Hinta sis. alv', 'Alv', 'Alkaen'],
};

/** All rows of a list as CSV text, ready to save as a .csv file. */
export function exportCsv(list: PriceList, settings: Settings, language: Language): string {
  const delimiter: Delimiter = language === 'fi' ? ';' : ',';
  const lines = [EXPORT_HEADERS[language]];
  for (const category of list.categories) {
    for (const row of category.rows) {
      const bp = settings.vatRates.find((r) => r.id === row.vatRateId)?.basisPoints ?? 0;
      const prices = pricesOf(row.price, list.priceEntry, bp);
      lines.push([
        category.name,
        row.name,
        row.description,
        row.unit,
        formatCsvAmount(prices.net, language),
        formatCsvAmount(prices.gross, language),
        formatVat(bp, language).replace(/[\s\u00a0]*%$/, ''),
        row.fromPrice ? (language === 'fi' ? 'kyllä' : 'yes') : '',
      ]);
    }
  }
  return '\ufeff' + lines.map((fields) => fields.map((f) => quote(safeCell(f), delimiter)).join(delimiter)).join('\r\n') + '\r\n';
}

/** A file name from the list's name: letters, digits and dashes only. */
export function fileNameFor(name: string, extension: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .toLowerCase();
  return `${base || 'price-list'}.${extension}`;
}
