import { newId, nowIso } from './ids.ts';
import type { AppData, Category, Company, Language, PriceList, Row, Settings, Template } from './types.ts';

const base: Omit<Template, 'id' | 'name' | 'style' | 'font' | 'accentColor'> = {
  builtIn: true,
  fontSize: 10,
  textColor: '#1f2328',
  pageSize: 'A4',
  logoPosition: 'left',
  logoHeight: 48,
  showDescriptions: true,
  showUnits: true,
  showVatColumn: false,
  stripedRows: false,
  showPageNumbers: true,
};

/** The templates that come with the application. Names are translated in the user interface by id. */
export const BUILT_IN_TEMPLATES: readonly Template[] = [
  { ...base, id: 'builtin-classic', name: 'Classic', style: 'classic', font: 'helvetica', accentColor: '#1f4e79' },
  { ...base, id: 'builtin-modern', name: 'Modern', style: 'modern', font: 'helvetica', accentColor: '#0f766e', logoPosition: 'right', stripedRows: true },
  { ...base, id: 'builtin-elegant', name: 'Elegant', style: 'classic', font: 'times', fontSize: 11, accentColor: '#7a2e3b', logoHeight: 56 },
  { ...base, id: 'builtin-compact', name: 'Compact', style: 'compact', font: 'helvetica', fontSize: 9, accentColor: '#374151', logoHeight: 32, showVatColumn: true, stripedRows: true },
];

export const DEFAULT_TEMPLATE_ID = 'builtin-classic';

export function isBuiltInTemplateId(id: string): boolean {
  return BUILT_IN_TEMPLATES.some((t) => t.id === id);
}

/** The template with an id: an own or a built-in one, else the first built-in template. */
export function findTemplate(own: readonly Template[], id: string): Template {
  return [...BUILT_IN_TEMPLATES, ...own].find((t) => t.id === id) ?? BUILT_IN_TEMPLATES[0]!;
}

/** Finnish VAT rates in force in 2026; they can be changed in the settings. */
export function defaultSettings(language: Language): Settings {
  const labels =
    language === 'fi'
      ? ['Yleinen verokanta', 'Elintarvikkeet ja ravintolat', 'Kirjat, lääkkeet, kuljetus, majoitus', 'Veroton']
      : ['General rate', 'Food and restaurants', 'Books, medicines, transport, accommodation', 'Zero rate'];
  const vatRates = [2550, 1350, 1000, 0].map((basisPoints, i) => ({ id: newId(), basisPoints, label: labels[i]! }));
  return { language, vatRates, defaultVatRateId: vatRates[0]!.id, defaultCurrency: 'EUR', defaultTemplateId: DEFAULT_TEMPLATE_ID };
}

export function emptyCompany(): Company {
  return { name: '', businessId: '', address: '', phone: '', email: '', website: '', logo: null };
}

export function initialData(language: Language): AppData {
  return { settings: defaultSettings(language), company: emptyCompany(), templates: [], priceLists: [] };
}

export function newRow(settings: Settings, values: Partial<Row> = {}): Row {
  return { id: newId(), name: '', description: '', unit: '', price: 0, vatRateId: settings.defaultVatRateId, fromPrice: false, ...values };
}

export function newCategory(values: Partial<Category> = {}): Category {
  return { id: newId(), name: '', description: '', rows: [], ...values };
}

export function newPriceList(settings: Settings, name: string, language: Language): PriceList {
  const now = nowIso();
  return {
    id: newId(),
    name,
    title: name,
    intro: '',
    notes: '',
    validFrom: '',
    validUntil: '',
    currency: settings.defaultCurrency,
    language,
    templateId: settings.defaultTemplateId,
    priceEntry: 'gross',
    priceDisplay: 'gross',
    categories: [],
    createdAt: now,
    updatedAt: now,
  };
}

/** A deep copy with new identifiers, for duplicating a price list. */
export function copyPriceList(list: PriceList, name: string): PriceList {
  const now = nowIso();
  return {
    ...list,
    id: newId(),
    name,
    categories: list.categories.map((c) => ({ ...c, id: newId(), rows: c.rows.map((r) => ({ ...r, id: newId() })) })),
    createdAt: now,
    updatedAt: now,
  };
}

export function rowCount(list: PriceList): number {
  return list.categories.reduce((n, c) => n + c.rows.length, 0);
}
