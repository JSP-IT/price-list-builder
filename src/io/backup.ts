// JSON backups of all data. Importing validates every field, drops unknown ones and refuses the whole file when
// anything is wrong, so a damaged or hand-edited backup never leaves half-imported data behind.
//
// The same validation checks every write in server mode: the server imports this module (and the domain modules it
// uses), so relative imports here name their .ts files and the code uses only syntax that Node can run directly.

import { isBuiltInTemplateId, DEFAULT_TEMPLATE_ID } from '../domain/defaults.ts';
import { ID_PATTERN } from '../domain/ids.ts';
import {
  CURRENCIES,
  FONT_FAMILIES,
  LANGUAGES,
  LIMITS,
  LOGO_POSITIONS,
  PAGE_SIZES,
  PRICE_DISPLAYS,
  PRICE_ENTRIES,
  TEMPLATE_STYLES,
  type AppData,
  type Category,
  type Company,
  type Logo,
  type PriceList,
  type Row,
  type Settings,
  type SharedSettings,
  type Template,
  type VatRate,
} from '../domain/types.ts';
import { base64ToBytes, validateLogo } from './image.ts';

export const BACKUP_FORMAT = 'price-list-builder-backup';
export const BACKUP_VERSION = 1;

export interface Backup extends AppData {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
}

export function createBackup(data: AppData): Backup {
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), ...data };
}

export function backupFileName(date = new Date()): string {
  return `price-lists-backup-${date.toISOString().slice(0, 10)}.json`;
}

/** A problem in a backup file, with the path of the field, for example "priceLists[2].categories[0].rows[5].price". */
export class BackupError extends Error {
  readonly code: 'notJson' | 'notBackup' | 'newerVersion' | 'tooLarge' | 'invalid';
  readonly path: string;

  constructor(code: BackupError['code'], path = '') {
    super(path ? `${code} at ${path}` : code);
    this.code = code;
    this.path = path;
  }
}

type Obj = Record<string, unknown>;

class Reader {
  private readonly value: Obj;
  readonly path: string;

  constructor(value: Obj, path: string) {
    this.value = value;
    this.path = path;
  }

  static of(value: unknown, path: string): Reader {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new BackupError('invalid', path);
    return new Reader(value as Obj, path);
  }

  private at(key: string): string {
    return this.path ? `${this.path}.${key}` : key;
  }

  raw(key: string): unknown {
    return this.value[key];
  }

  string(key: string, max: number, pattern?: RegExp): string {
    const v = this.value[key];
    if (typeof v !== 'string' || v.length > max || (pattern && !pattern.test(v))) throw new BackupError('invalid', this.at(key));
    return v;
  }

  id(key: string): string {
    return this.string(key, 64, ID_PATTERN);
  }

  date(key: string): string {
    const v = this.string(key, 10);
    if (v !== '' && !isIsoDate(v)) throw new BackupError('invalid', this.at(key));
    return v;
  }

  timestamp(key: string): string {
    const v = this.string(key, 40);
    if (Number.isNaN(Date.parse(v))) throw new BackupError('invalid', this.at(key));
    return v;
  }

  color(key: string): string {
    return this.string(key, 7, /^#[0-9a-fA-F]{6}$/).toLowerCase();
  }

  int(key: string, min: number, max: number): number {
    const v = this.value[key];
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) throw new BackupError('invalid', this.at(key));
    return v;
  }

  bool(key: string): boolean {
    const v = this.value[key];
    if (typeof v !== 'boolean') throw new BackupError('invalid', this.at(key));
    return v;
  }

  oneOf<T extends string>(key: string, values: readonly T[]): T {
    const v = this.value[key];
    if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) throw new BackupError('invalid', this.at(key));
    return v as T;
  }

  array<T>(key: string, max: number, read: (item: unknown, path: string) => T): T[] {
    const v = this.value[key];
    if (!Array.isArray(v) || v.length > max) throw new BackupError('invalid', this.at(key));
    return v.map((item, i) => read(item, `${this.at(key)}[${i}]`));
  }
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function readVatRate(value: unknown, path: string): VatRate {
  const r = Reader.of(value, path);
  return { id: r.id('id'), basisPoints: r.int('basisPoints', 0, 10_000), label: r.string('label', LIMITS.name) };
}

/** The settings that an organisation shares in server mode: everything but the personal language. */
function readSharedSettings(r: Reader): SharedSettings {
  const vatRates = r.array('vatRates', LIMITS.vatRates, readVatRate);
  if (vatRates.length === 0) throw new BackupError('invalid', `${r.path}.vatRates`);
  const settings: SharedSettings = {
    vatRates,
    defaultVatRateId: r.id('defaultVatRateId'),
    defaultCurrency: r.oneOf('defaultCurrency', CURRENCIES),
    defaultTemplateId: r.id('defaultTemplateId'),
  };
  if (!vatRates.some((v) => v.id === settings.defaultVatRateId)) throw new BackupError('invalid', `${r.path}.defaultVatRateId`);
  return settings;
}

function readSettings(value: unknown): Settings {
  const r = Reader.of(value, 'settings');
  const language = r.oneOf('language', LANGUAGES);
  return { language, ...readSharedSettings(r) };
}

function readLogo(value: unknown, path: string): Logo | null {
  if (value === null || value === undefined) return null;
  const r = Reader.of(value, path);
  return {
    type: r.oneOf('type', ['image/png', 'image/jpeg'] as const),
    data: r.string('data', Math.ceil((LIMITS.logoBytes * 4) / 3) + 4),
    width: r.int('width', 1, LIMITS.logoPixels),
    height: r.int('height', 1, LIMITS.logoPixels),
  };
}

function readCompany(value: unknown, path = 'company'): Company {
  const r = Reader.of(value, path);
  return {
    name: r.string('name', LIMITS.companyField),
    businessId: r.string('businessId', LIMITS.companyField),
    address: r.string('address', LIMITS.address),
    phone: r.string('phone', LIMITS.companyField),
    email: r.string('email', LIMITS.companyField),
    website: r.string('website', LIMITS.companyField),
    logo: readLogo(r.raw('logo'), `${path}.logo`),
  };
}

/** Decodes the logo of validated company details; the stored logo is the checked one. */
async function checkLogo(company: Company, path: string): Promise<Company> {
  if (!company.logo) return company;
  try {
    const checked = await validateLogo(base64ToBytes(company.logo.data));
    if (checked.type !== company.logo.type) throw new Error('type');
    return { ...company, logo: checked };
  } catch {
    throw new BackupError('invalid', `${path}.logo`);
  }
}

function readTemplate(value: unknown, path: string): Template {
  const r = Reader.of(value, path);
  return {
    id: r.id('id'),
    name: r.string('name', LIMITS.name),
    builtIn: false,
    style: r.oneOf('style', TEMPLATE_STYLES),
    font: r.oneOf('font', FONT_FAMILIES),
    fontSize: r.int('fontSize', 8, 12),
    accentColor: r.color('accentColor'),
    textColor: r.color('textColor'),
    pageSize: r.oneOf('pageSize', PAGE_SIZES),
    logoPosition: r.oneOf('logoPosition', LOGO_POSITIONS),
    logoHeight: r.int('logoHeight', 24, 96),
    showDescriptions: r.bool('showDescriptions'),
    showUnits: r.bool('showUnits'),
    showVatColumn: r.bool('showVatColumn'),
    stripedRows: r.bool('stripedRows'),
    showPageNumbers: r.bool('showPageNumbers'),
  };
}

function readRow(value: unknown, path: string): Row {
  const r = Reader.of(value, path);
  return {
    id: r.id('id'),
    name: r.string('name', LIMITS.name),
    description: r.string('description', LIMITS.description),
    unit: r.string('unit', LIMITS.unit),
    price: r.int('price', 0, LIMITS.maxPrice),
    vatRateId: r.id('vatRateId'),
    fromPrice: r.bool('fromPrice'),
  };
}

function readCategory(value: unknown, path: string): Category {
  const r = Reader.of(value, path);
  return {
    id: r.id('id'),
    name: r.string('name', LIMITS.name),
    description: r.string('description', LIMITS.description),
    rows: r.array('rows', LIMITS.rowsPerList, readRow),
  };
}

function readPriceList(value: unknown, path: string): PriceList {
  const r = Reader.of(value, path);
  const list: PriceList = {
    id: r.id('id'),
    name: r.string('name', LIMITS.name),
    title: r.string('title', LIMITS.title),
    intro: r.string('intro', LIMITS.intro),
    notes: r.string('notes', LIMITS.notes),
    validFrom: r.date('validFrom'),
    validUntil: r.date('validUntil'),
    currency: r.oneOf('currency', CURRENCIES),
    language: r.oneOf('language', LANGUAGES),
    templateId: r.id('templateId'),
    priceEntry: r.oneOf('priceEntry', PRICE_ENTRIES),
    priceDisplay: r.oneOf('priceDisplay', PRICE_DISPLAYS),
    categories: r.array('categories', LIMITS.categories, readCategory),
    createdAt: r.timestamp('createdAt'),
    updatedAt: r.timestamp('updatedAt'),
  };
  const rows = list.categories.reduce((n, c) => n + c.rows.length, 0);
  if (rows > LIMITS.rowsPerList) throw new BackupError('invalid', `${path}.categories`);
  return list;
}

function unique(ids: string[], path: string): void {
  if (new Set(ids).size !== ids.length) throw new BackupError('invalid', path);
}

/**
 * Checks what a price list refers to: every row's VAT rate must exist (otherwise the list is refused), and a template
 * that does not exist is replaced with the default template.
 */
function checkReferences(list: PriceList, settings: SharedSettings, knownTemplate: (id: string) => boolean, path: string): void {
  if (!knownTemplate(list.templateId)) list.templateId = settings.defaultTemplateId;
  const vatIds = new Set(settings.vatRates.map((v) => v.id));
  list.categories.forEach((c, j) =>
    c.rows.forEach((row, k) => {
      if (!vatIds.has(row.vatRateId)) throw new BackupError('invalid', `${path}.categories[${j}].rows[${k}].vatRateId`);
    }),
  );
}

const templateCheck = (templateIds: Iterable<string>) => {
  const ids = new Set(templateIds);
  return (id: string) => ids.has(id) || isBuiltInTemplateId(id);
};

// Validation of single records, for the writes of server mode. Each checks exactly what the backup import checks for
// the same record and throws BackupError; unknown fields are dropped.

/** The shared settings. A default template that does not exist becomes the built-in default. */
export function validateSharedSettings(value: unknown, templateIds: Iterable<string>, path = 'settings'): SharedSettings {
  const settings = readSharedSettings(Reader.of(value, path));
  unique(settings.vatRates.map((v) => v.id), `${path}.vatRates`);
  if (!templateCheck(templateIds)(settings.defaultTemplateId)) settings.defaultTemplateId = DEFAULT_TEMPLATE_ID;
  return settings;
}

/** Company details, with the logo decoded and checked like an uploaded file. */
export function validateCompany(value: unknown, path = 'company'): Promise<Company> {
  return checkLogo(readCompany(value, path), path);
}

/** An own template. Built-in templates cannot be stored. */
export function validateTemplate(value: unknown, path = 'template'): Template {
  const template = readTemplate(value, path);
  if (isBuiltInTemplateId(template.id)) throw new BackupError('invalid', `${path}.id`);
  return template;
}

/** A price list, checked against the shared settings (VAT rates) and the own templates that exist. */
export function validatePriceList(value: unknown, settings: SharedSettings, templateIds: Iterable<string>, path = 'priceList'): PriceList {
  const list = readPriceList(value, path);
  checkReferences(list, settings, templateCheck(templateIds), path);
  return list;
}

/** Validates the text of a backup file and returns its data. Throws BackupError. */
export async function parseBackup(text: string): Promise<AppData> {
  if (text.length > LIMITS.backupBytes) throw new BackupError('tooLarge');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new BackupError('notJson');
  }
  const root = Reader.of(json, '');
  if (root.raw('format') !== BACKUP_FORMAT) throw new BackupError('notBackup');
  const version = root.raw('version');
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new BackupError('notBackup');
  if (version > BACKUP_VERSION) throw new BackupError('newerVersion');

  const settings = readSettings(root.raw('settings'));
  const company = readCompany(root.raw('company'));
  const templates = root.array('templates', LIMITS.templates, readTemplate).filter((t) => !isBuiltInTemplateId(t.id));
  const priceLists = root.array('priceLists', LIMITS.priceLists, readPriceList);

  unique(settings.vatRates.map((v) => v.id), 'settings.vatRates');
  unique(templates.map((t) => t.id), 'templates');
  unique(priceLists.map((l) => l.id), 'priceLists');

  const knownTemplate = templateCheck(templates.map((t) => t.id));
  if (!knownTemplate(settings.defaultTemplateId)) settings.defaultTemplateId = DEFAULT_TEMPLATE_ID;
  priceLists.forEach((list, i) => checkReferences(list, settings, knownTemplate, `priceLists[${i}]`));

  return { settings, company: await checkLogo(company, 'company'), templates, priceLists };
}
