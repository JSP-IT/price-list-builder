// Money and VAT arithmetic on whole minor units (cents). Floating-point numbers are never used for amounts.
//
// Rounding rule: an amount is rounded once, to whole cents, half away from zero (0.5 cent rounds up). The price the
// user did not type is always calculated from the typed price, never from another rounded result, so a price list
// shows the same figures however often it is edited, exported or imported.
//
// All amounts are at most LIMITS.maxPrice (about 1e11 cents) and VAT rates at most 100 %, so every intermediate
// product stays far below Number.MAX_SAFE_INTEGER (about 9e15) and integer arithmetic on numbers is exact.

import { LIMITS, type CurrencyCode, type Language, type PriceEntry } from './types.ts';

const BASIS = 10_000;

/** a / b rounded half away from zero, for integers a and b > 0. */
export function divRound(a: number, b: number): number {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || b <= 0) throw new RangeError('divRound needs safe integers and b > 0');
  const q = Math.floor((2 * Math.abs(a) + b) / (2 * b));
  return a < 0 && q !== 0 ? -q : q;
}

/** The price including VAT for a price excluding VAT. */
export function grossFromNet(netCents: number, basisPoints: number): number {
  return divRound(netCents * (BASIS + basisPoints), BASIS);
}

/** The price excluding VAT for a price including VAT. */
export function netFromGross(grossCents: number, basisPoints: number): number {
  return divRound(grossCents * BASIS, BASIS + basisPoints);
}

export interface Prices {
  net: number;
  gross: number;
  vat: number;
}

/** Both prices for an entered price. */
export function pricesOf(enteredCents: number, entry: PriceEntry, basisPoints: number): Prices {
  const net = entry === 'net' ? enteredCents : netFromGross(enteredCents, basisPoints);
  const gross = entry === 'gross' ? enteredCents : grossFromNet(enteredCents, basisPoints);
  return { net, gross, vat: gross - net };
}

/** Converts an entered price when the list switches between entering prices excluding and including VAT. */
export function convertEntered(enteredCents: number, from: PriceEntry, to: PriceEntry, basisPoints: number): number {
  if (from === to) return enteredCents;
  return to === 'gross' ? grossFromNet(enteredCents, basisPoints) : netFromGross(enteredCents, basisPoints);
}

/**
 * Parses an amount typed by a person or read from CSV: "12", "12,5", "1 234,50", "1234.50", "1,234.50", "€ 12,50".
 * When both "," and "." occur, the last one is the decimal separator. At most two decimals are accepted, so an
 * ambiguous "1,234" is refused instead of being read as 1.234 or 1234. Returns cents, or null when invalid.
 */
export function parseMoney(input: string): number | null {
  let s = input.normalize('NFKC').replace(/[\s\u00a0\u202f\u2009']/g, '').replace(/^(€|\$|£|kr|EUR|SEK|NOK|DKK|USD|GBP)/i, '').replace(/(€|\$|£|kr|EUR|SEK|NOK|DKK|USD|GBP)$/i, '');
  if (s === '') return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    const decimal = lastComma > lastDot ? ',' : '.';
    const group = decimal === ',' ? '.' : ',';
    s = s.split(group).join('');
    if (decimal === ',') s = s.replace(',', '.');
  } else if (lastComma >= 0) {
    s = s.replace(',', '.');
  }
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const whole = m[1]!.replace(/^0+(?=\d)/, '');
  if (whole.length > 12) return null;
  const cents = Number(whole) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents <= LIMITS.maxPrice ? cents : null;
}

/** Parses a VAT percentage ("25,5", "25.5 %", "0") to basis points, or null. At most two decimals, 0–100 %. */
export function parseVatPercent(input: string): number | null {
  const s = input.replace(/[\s\u00a0%]/g, '').replace(',', '.');
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const bp = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return bp <= BASIS ? bp : null;
}

/** "25,5 %" or "25.5%". */
export function formatVat(basisPoints: number, language: Language): string {
  const whole = Math.floor(basisPoints / 100);
  const fraction = basisPoints % 100;
  let text = String(whole);
  if (fraction) text += (language === 'fi' ? ',' : '.') + String(fraction).padStart(2, '0').replace(/0$/, '');
  return language === 'fi' ? `${text}\u00a0%` : `${text}%`;
}

const SYMBOLS: Record<CurrencyCode, string> = { EUR: '€', SEK: 'kr', NOK: 'kr', DKK: 'kr', USD: '$', GBP: '£' };

/** Formats an amount without a currency: "1 234,50" or "1,234.50". Groups use a no-break space in Finnish. */
export function formatAmount(cents: number, language: Language): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const whole = String(Math.floor(abs / 100));
  const fraction = String(abs % 100).padStart(2, '0');
  const group = language === 'fi' ? '\u00a0' : ',';
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return `${negative ? '-' : ''}${grouped}${language === 'fi' ? ',' : '.'}${fraction}`;
}

/** Formats an amount with its currency: "1 234,50 €" in Finnish, "€1,234.50" in English, "kr" after the amount. */
export function formatMoney(cents: number, currency: CurrencyCode, language: Language): string {
  const amount = formatAmount(cents, language);
  const symbol = SYMBOLS[currency];
  if (language === 'fi' || symbol === 'kr') return `${amount}\u00a0${symbol}`;
  return `${symbol}${amount}`;
}

/** The amount as typed in an input field: "1234,50" or "1234.50", no grouping, so it parses back unchanged. */
export function formatMoneyInput(cents: number, language: Language): string {
  return formatAmount(cents, language).replace(language === 'fi' ? /\u00a0/g : /,/g, '');
}

/** A plain amount for CSV files: "1234,50" (Finnish) or "1234.50" (English). */
export function formatCsvAmount(cents: number, language: Language): string {
  return formatMoneyInput(cents, language);
}
