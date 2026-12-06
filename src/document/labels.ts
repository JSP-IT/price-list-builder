// Texts printed in the document. They follow the language chosen for the price list, not the language of the
// application, so a Finnish user can make an English price list.

import type { Language } from '../domain/types';

export interface DocumentLabels {
  product: string;
  unit: string;
  price: string;
  priceNet: string;
  priceGross: string;
  vat: string;
  from: string;
  validFrom: string;
  validUntil: string;
  validRange: string;
  page: string;
  pricesIncludeVat: string;
  pricesExcludeVat: string;
  businessId: string;
  continued: string;
  months: string[];
}

export const DOCUMENT_LABELS: Record<Language, DocumentLabels> = {
  fi: {
    product: 'Tuote / palvelu',
    unit: 'Yksikkö',
    price: 'Hinta',
    priceNet: 'Hinta alv 0 %',
    priceGross: 'Hinta sis. alv',
    vat: 'Alv',
    from: 'alk.',
    validFrom: 'Voimassa {from} alkaen',
    validUntil: 'Voimassa {until} asti',
    validRange: 'Voimassa {from}–{until}',
    page: 'Sivu {page}/{pages}',
    pricesIncludeVat: 'Hinnat sisältävät arvonlisäveron ({rates}).',
    pricesExcludeVat: 'Hinnat eivät sisällä arvonlisäveroa. Arvonlisävero ({rates}) lisätään hintoihin.',
    businessId: 'Y-tunnus',
    continued: 'jatkuu',
    months: [],
  },
  en: {
    product: 'Product / service',
    unit: 'Unit',
    price: 'Price',
    priceNet: 'Price excl. VAT',
    priceGross: 'Price incl. VAT',
    vat: 'VAT',
    from: 'from',
    validFrom: 'Valid from {from}',
    validUntil: 'Valid until {until}',
    validRange: 'Valid {from} – {until}',
    page: 'Page {page} of {pages}',
    pricesIncludeVat: 'Prices include VAT ({rates}).',
    pricesExcludeVat: 'Prices exclude VAT. VAT ({rates}) is added to the prices.',
    businessId: 'Business ID',
    continued: 'continued',
    months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  },
};

export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) => (key in values ? String(values[key]) : m));
}

/** "1.3.2027" in Finnish, "1 March 2027" in English. */
export function formatDate(iso: string, language: Language): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return language === 'fi' ? `${d}.${m}.${y}` : `${d} ${DOCUMENT_LABELS.en.months[m - 1]} ${y}`;
}

export function validityText(validFrom: string, validUntil: string, language: Language): string {
  const l = DOCUMENT_LABELS[language];
  const from = validFrom ? formatDate(validFrom, language) : '';
  const until = validUntil ? formatDate(validUntil, language) : '';
  if (from && until) return fill(l.validRange, { from, until });
  if (from) return fill(l.validFrom, { from });
  if (until) return fill(l.validUntil, { until });
  return '';
}
