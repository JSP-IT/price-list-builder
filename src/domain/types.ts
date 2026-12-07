// The data model. Everything is stored in the browser (IndexedDB), on the server in server mode, and in JSON backups in
// this shape.

export type Language = 'fi' | 'en';
export const LANGUAGES: readonly Language[] = ['fi', 'en'];

export type CurrencyCode = 'EUR' | 'SEK' | 'NOK' | 'DKK' | 'USD' | 'GBP';
export const CURRENCIES: readonly CurrencyCode[] = ['EUR', 'SEK', 'NOK', 'DKK', 'USD', 'GBP'];

/** Which price the user types in. The other one is calculated from it. */
export type PriceEntry = 'net' | 'gross';
export const PRICE_ENTRIES: readonly PriceEntry[] = ['net', 'gross'];

/** Which prices the document shows: excluding VAT, including VAT, or both side by side. */
export type PriceDisplay = 'net' | 'gross' | 'both';
export const PRICE_DISPLAYS: readonly PriceDisplay[] = ['net', 'gross', 'both'];

export interface VatRate {
  id: string;
  /** The rate in basis points (hundredths of a percent): 25.5 % is 2550. */
  basisPoints: number;
  /** Optional description shown in the settings, for example "General rate". */
  label: string;
}

export interface Row {
  id: string;
  name: string;
  description: string;
  unit: string;
  /** The entered price in minor units (cents), excluding or including VAT according to the list's priceEntry. */
  price: number;
  vatRateId: string;
  /** Shows the price as a starting price ("from 45,00 €"). */
  fromPrice: boolean;
}

export interface Category {
  id: string;
  name: string;
  description: string;
  rows: Row[];
}

export interface PriceList {
  id: string;
  /** The name in the list of price lists. */
  name: string;
  /** The heading of the document. */
  title: string;
  /** An introduction under the heading. */
  intro: string;
  /** Terms and notes at the end of the document. */
  notes: string;
  /** ISO dates (YYYY-MM-DD) or empty. */
  validFrom: string;
  validUntil: string;
  currency: CurrencyCode;
  /** The language of the document, independent of the language of the application. */
  language: Language;
  templateId: string;
  priceEntry: PriceEntry;
  priceDisplay: PriceDisplay;
  categories: Category[];
  createdAt: string;
  updatedAt: string;
}

export type TemplateStyle = 'classic' | 'modern' | 'compact';
export const TEMPLATE_STYLES: readonly TemplateStyle[] = ['classic', 'modern', 'compact'];

export type FontFamily = 'helvetica' | 'times' | 'courier';
export const FONT_FAMILIES: readonly FontFamily[] = ['helvetica', 'times', 'courier'];

export type PageSize = 'A4' | 'Letter';
export const PAGE_SIZES: readonly PageSize[] = ['A4', 'Letter'];

export type LogoPosition = 'left' | 'right' | 'none';
export const LOGO_POSITIONS: readonly LogoPosition[] = ['left', 'right', 'none'];

/** A reusable visual style for price-list documents. */
export interface Template {
  id: string;
  name: string;
  /** Built-in templates cannot be changed or deleted, only copied. */
  builtIn: boolean;
  style: TemplateStyle;
  font: FontFamily;
  /** Base font size in points. */
  fontSize: number;
  /** #rrggbb */
  accentColor: string;
  textColor: string;
  pageSize: PageSize;
  logoPosition: LogoPosition;
  /** Maximum logo height in points. */
  logoHeight: number;
  showDescriptions: boolean;
  showUnits: boolean;
  showVatColumn: boolean;
  stripedRows: boolean;
  showPageNumbers: boolean;
}

export type LogoType = 'image/png' | 'image/jpeg';

export interface Logo {
  type: LogoType;
  /** The image file, base64 encoded. */
  data: string;
  width: number;
  height: number;
}

export interface Company {
  name: string;
  businessId: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  logo: Logo | null;
}

export interface Settings {
  /** The language of the application. */
  language: Language;
  vatRates: VatRate[];
  defaultVatRateId: string;
  defaultCurrency: CurrencyCode;
  defaultTemplateId: string;
}

/** The settings an organisation shares in server mode. The language of the application stays personal. */
export type SharedSettings = Omit<Settings, 'language'>;

/** Everything the application stores, as written to a JSON backup. */
export interface AppData {
  settings: Settings;
  company: Company;
  templates: Template[];
  priceLists: PriceList[];
}

/** Field length limits, enforced in the editor, CSV import and backup import. */
export const LIMITS = {
  name: 200,
  title: 200,
  description: 2000,
  intro: 4000,
  notes: 4000,
  unit: 30,
  companyField: 200,
  address: 500,
  categories: 200,
  rowsPerList: 5000,
  priceLists: 500,
  templates: 100,
  vatRates: 20,
  /** 999 999 999,99 in minor units. */
  maxPrice: 99_999_999_999,
  logoBytes: 2 * 1024 * 1024,
  logoPixels: 5000,
  csvBytes: 2 * 1024 * 1024,
  backupBytes: 50 * 1024 * 1024,
} as const;
