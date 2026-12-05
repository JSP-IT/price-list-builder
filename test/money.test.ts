import { describe, expect, it } from 'vitest';
import {
  convertEntered,
  divRound,
  formatMoney,
  formatMoneyInput,
  formatVat,
  grossFromNet,
  netFromGross,
  parseMoney,
  parseVatPercent,
  pricesOf,
} from '../src/domain/money';

describe('rounding', () => {
  it('rounds half away from zero', () => {
    expect(divRound(5, 10)).toBe(1);
    expect(divRound(4, 10)).toBe(0);
    expect(divRound(15, 10)).toBe(2);
    expect(divRound(-5, 10)).toBe(-1);
    expect(divRound(-4, 10)).toBe(0);
  });

  it('refuses non-integers', () => {
    expect(() => divRound(1.5, 10)).toThrow(RangeError);
    expect(() => divRound(1, 0)).toThrow(RangeError);
  });
});

describe('VAT', () => {
  it('adds the Finnish general rate of 25.5 % to whole cents', () => {
    expect(grossFromNet(10000, 2550)).toBe(12550);
    // 41.43 * 1.255 = 51.99465 -> 51.99
    expect(grossFromNet(4143, 2550)).toBe(5199);
    // 2 cents * 1.255 = 2.51 cents -> 3; 1 cent * 1.255 = 1.255 cents -> 1
    expect(grossFromNet(2, 2550)).toBe(3);
    expect(grossFromNet(1, 2550)).toBe(1);
  });

  it('removes VAT from a price including VAT', () => {
    expect(netFromGross(5200, 2550)).toBe(4143);
    expect(netFromGross(12550, 2550)).toBe(10000);
    expect(netFromGross(1000, 1350)).toBe(881);
    expect(netFromGross(1000, 0)).toBe(1000);
  });

  it('derives the other price from the entered one, never from a rounded result', () => {
    expect(pricesOf(5200, 'gross', 2550)).toEqual({ net: 4143, gross: 5200, vat: 1057 });
    expect(pricesOf(4143, 'net', 2550)).toEqual({ net: 4143, gross: 5199, vat: 1056 });
  });

  it('changes a price by at most one cent when converting to net and back', () => {
    for (let cents = 0; cents <= 20_000; cents += 7) {
      for (const bp of [2550, 1350, 1000, 0]) {
        const back = convertEntered(convertEntered(cents, 'gross', 'net', bp), 'net', 'gross', bp);
        expect(Math.abs(back - cents)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('handles the largest allowed price exactly', () => {
    expect(grossFromNet(99_999_999_999, 10_000)).toBe(199_999_999_998);
  });
});

describe('parsing amounts', () => {
  it.each([
    ['12', 1200],
    ['12,5', 1250],
    ['12.50', 1250],
    ['1 234,50', 123450],
    ['1 234,50', 123450],
    ['1.234,50', 123450],
    ['1,234.50', 123450],
    ['€ 12,50', 1250],
    ['12,50 €', 1250],
    ['0', 0],
    ['007,10', 710],
  ])('reads %s', (input, cents) => {
    expect(parseMoney(input)).toBe(cents);
  });

  it.each(['', 'abc', '1,234', '12.345', '-5', '1e3', '12,5,0', '9999999999999'])('refuses %s', (input) => {
    expect(parseMoney(input)).toBeNull();
  });

  it('reads VAT percentages', () => {
    expect(parseVatPercent('25,5')).toBe(2550);
    expect(parseVatPercent('25.5 %')).toBe(2550);
    expect(parseVatPercent('0')).toBe(0);
    expect(parseVatPercent('13,50%')).toBe(1350);
    expect(parseVatPercent('101')).toBeNull();
    expect(parseVatPercent('24,555')).toBeNull();
    expect(parseVatPercent('x')).toBeNull();
  });
});

describe('formatting', () => {
  it('formats Finnish and English amounts', () => {
    expect(formatMoney(123450, 'EUR', 'fi')).toBe('1 234,50 €');
    expect(formatMoney(123450, 'EUR', 'en')).toBe('€1,234.50');
    expect(formatMoney(5, 'GBP', 'en')).toBe('£0.05');
    expect(formatMoney(99900, 'SEK', 'en')).toBe('999.00 kr');
    expect(formatMoney(123456789, 'USD', 'fi')).toBe('1 234 567,89 $');
  });

  it('formats input values that parse back unchanged', () => {
    for (const cents of [0, 5, 1250, 123450, 99_999_999_999]) {
      expect(parseMoney(formatMoneyInput(cents, 'fi'))).toBe(cents);
      expect(parseMoney(formatMoneyInput(cents, 'en'))).toBe(cents);
    }
    expect(formatMoneyInput(123450, 'fi')).toBe('1234,50');
    expect(formatMoneyInput(123450, 'en')).toBe('1234.50');
  });

  it('formats VAT rates', () => {
    expect(formatVat(2550, 'fi')).toBe('25,5 %');
    expect(formatVat(2550, 'en')).toBe('25.5%');
    expect(formatVat(1000, 'en')).toBe('10%');
    expect(formatVat(1375, 'fi')).toBe('13,75 %');
  });
});
