import { readFileSync } from 'node:fs';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_TEMPLATES, defaultSettings, emptyCompany, newCategory, newPriceList, newRow } from '../src/domain/defaults';
import { samplePriceLists, sampleCompany } from '../src/domain/samples';
import type { Company, PriceList, Template } from '../src/domain/types';
import { textWidth, toPdfText, unsupportedCharacters } from '../src/document/fonts';
import { formatDate, validityText } from '../src/document/labels';
import { PAGE_SIZES, layoutDocument, mix, wrapText, type DocumentInput, type Item } from '../src/document/layout';
import { renderPdf } from '../src/document/pdf';
import { validateLogo } from '../src/io/image';

const settings = defaultSettings('fi');
const template = (id: string, values: Partial<Template> = {}): Template => ({ ...BUILT_IN_TEMPLATES.find((t) => t.id === id)!, ...values });
const company: Company = { ...sampleCompany('fi'), logo: null };
const texts = (items: Item[]) => items.filter((i) => i.kind === 'text').map((i) => (i as Extract<Item, { kind: 'text' }>).text);
const allTexts = (input: DocumentInput) => layoutDocument(input).pages.flatMap((p) => texts(p.items));

function bigList(rows: number): PriceList {
  const list = newPriceList(settings, 'Iso hinnasto', 'fi');
  const categories = Array.from({ length: 4 }, (_, c) =>
    newCategory({ name: `Kategoria ${c + 1}`, rows: Array.from({ length: rows / 4 }, (_, r) => newRow(settings, { name: `Tuote ${c + 1}.${r + 1}`, unit: 'kpl', price: 1000 + r })) }),
  );
  return { ...list, categories };
}

describe('text handling', () => {
  it('replaces characters the PDF fonts cannot show', () => {
    expect(toPdfText('Äänekoski – 5 € ‘ok’')).toBe('Äänekoski – 5 € ‘ok’');
    expect(toPdfText('a−b c­d')).toBe('a-b cd');
    expect(toPdfText('Łódź 北京 🙂')).toBe('?ód? ?? ?');
    expect(unsupportedCharacters('Łódź 北京 ok')).toEqual(['Ł', 'ź', '北', '京']);
  });

  it('wraps text at word boundaries and breaks over-long words', () => {
    const measure = (s: string) => s.length;
    expect(wrapText('aaa bbb ccc', 7, measure)).toEqual(['aaa bbb', 'ccc']);
    expect(wrapText('abcdefghij', 4, measure)).toEqual(['abcd', 'efgh', 'ij']);
    expect(wrapText('one\n\ntwo', 10, measure)).toEqual(['one', '', 'two']);
  });

  it('measures with the standard font metrics', () => {
    expect(textWidth('helvetica', 'regular', 'Hinta', 10)).toBeCloseTo(23.34, 2);
    expect(textWidth('courier', 'regular', 'abc', 10)).toBeCloseTo(18, 5);
    expect(textWidth('helvetica', 'bold', 'Hinta', 10)).toBeGreaterThan(textWidth('helvetica', 'regular', 'Hinta', 10));
  });

  it('formats dates and validity in both languages', () => {
    expect(formatDate('2027-03-01', 'fi')).toBe('1.3.2027');
    expect(formatDate('2027-03-01', 'en')).toBe('1 March 2027');
    expect(validityText('2027-01-01', '2027-12-31', 'fi')).toBe('Voimassa 1.1.2027–31.12.2027');
    expect(validityText('', '2027-12-31', 'en')).toBe('Valid until 31 December 2027');
    expect(validityText('', '', 'en')).toBe('');
  });

  it('mixes colours', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mix('#1f4e79', '#ffffff', 0)).toBe('#1f4e79');
  });
});

describe('document layout', () => {
  it('lays out a sample list on one A4 page with prices, units and the VAT note', () => {
    const [list] = samplePriceLists(settings, 'fi');
    const input = { list: list!, template: template('builtin-classic'), company, vatRates: settings.vatRates };
    const layout = layoutDocument(input);
    expect(layout.pages).toHaveLength(1);
    expect(layout.pages[0]).toMatchObject(PAGE_SIZES.A4);
    const all = allTexts(input);
    expect(all).toEqual(expect.arrayContaining(['Kirkas Kiinteistöpalvelut Oy', 'Kotisiivous', 'Ylläpitosiivous', '52,00 €', 'alk. 290,00 €', 'Yksikkö', 'Hinta', 'Sivu 1/1']));
    expect(all).toContain('Hinnat sisältävät arvonlisäveron (25,5 %).');
  });

  it('shows prices excluding and including VAT side by side', () => {
    const list = samplePriceLists(settings, 'fi')[1]!;
    const all = allTexts({ list, template: template('builtin-modern'), company, vatRates: settings.vatRates });
    expect(all).toEqual(expect.arrayContaining(['Hinta alv 0 %', 'Hinta sis. alv', '58,00 €', '72,79 €']));
    expect(all.some((t) => t.startsWith('Hinnat sisältävät') || t.startsWith('Hinnat eivät'))).toBe(false);
  });

  it('keeps every item inside the page margins', () => {
    for (const t of BUILT_IN_TEMPLATES) {
      for (const pageSize of ['A4', 'Letter'] as const) {
        const layout = layoutDocument({ list: bigList(120), template: { ...t, pageSize }, company, vatRates: settings.vatRates });
        for (const page of layout.pages) {
          for (const item of page.items) {
            if (item.kind === 'text') {
              const width = textWidth(t.font, item.style, item.text, item.size);
              const left = item.align === 'right' ? item.x - width : item.x;
              expect(left).toBeGreaterThanOrEqual(49);
              expect(left + width).toBeLessThanOrEqual(page.width - 49);
              expect(item.y).toBeLessThanOrEqual(page.height - 20);
            }
          }
        }
      }
    }
  });

  it('breaks long lists into pages, repeats the table header and numbers the pages', () => {
    const layout = layoutDocument({ list: bigList(200), template: template('builtin-classic'), company, vatRates: settings.vatRates });
    expect(layout.pages.length).toBeGreaterThan(3);
    layout.pages.forEach((page, i) => {
      const t = texts(page.items);
      expect(t).toContain('Tuote / palvelu');
      expect(t).toContain(`Sivu ${i + 1}/${layout.pages.length}`);
    });
    const names = layout.pages.flatMap((p) => texts(p.items)).filter((t) => /^Tuote \d/.test(t));
    expect(names).toHaveLength(200);
    expect(new Set(names).size).toBe(200);
    expect(layout.pages.slice(1).some((p) => texts(p.items).some((t) => t.endsWith('(jatkuu)')))).toBe(true);
  });

  it('never leaves a category heading alone at the bottom of a page', () => {
    const layout = layoutDocument({ list: bigList(200), template: template('builtin-compact'), company, vatRates: settings.vatRates });
    for (const page of layout.pages) {
      const t = texts(page.items);
      const last = t.filter((x) => x.startsWith('Kategoria') || /^Tuote \d/.test(x)).at(-1);
      expect(last?.startsWith('Kategoria')).toBe(false);
    }
  });

  it('fits more rows on a page with the compact template', () => {
    const pages = (id: string) => layoutDocument({ list: bigList(200), template: template(id), company, vatRates: settings.vatRates }).pages.length;
    expect(pages('builtin-compact')).toBeLessThan(pages('builtin-classic'));
  });

  it('follows the template: units, VAT column, descriptions and page numbers', () => {
    const list = samplePriceLists(settings, 'en')[0]!;
    const base = { list, company, vatRates: settings.vatRates };
    const plain = allTexts({ ...base, template: template('builtin-classic', { showUnits: false, showDescriptions: false, showPageNumbers: false, showVatColumn: true }) });
    expect(plain).not.toContain('Unit');
    expect(plain).toContain('VAT');
    expect(plain).toContain('25.5%');
    expect(plain).not.toContain('Vacuuming, dusting, kitchen and bathrooms.');
    expect(plain.some((t) => t.startsWith('Page '))).toBe(false);
  });

  it('places the logo and scales it to the template height', async () => {
    const logo = await validateLogo(new Uint8Array(readFileSync('src/assets/sample-logo.png')));
    const list = samplePriceLists(settings, 'fi')[0]!;
    for (const [position, expectLeft] of [['left', true], ['right', false]] as const) {
      const layout = layoutDocument({ list, template: template('builtin-classic', { logoPosition: position, logoHeight: 60 }), company: { ...company, logo }, vatRates: settings.vatRates });
      const image = layout.pages[0]!.items.find((i) => i.kind === 'image') as Extract<Item, { kind: 'image' }>;
      expect(image.h).toBeCloseTo(60);
      expect(image.w).toBeCloseTo(60);
      expect(image.x < 100).toBe(expectLeft);
    }
    const none = layoutDocument({ list, template: template('builtin-classic', { logoPosition: 'none' }), company: { ...company, logo }, vatRates: settings.vatRates });
    expect(none.pages[0]!.items.some((i) => i.kind === 'image')).toBe(false);
  });

  it('lays out an empty list and an empty company', () => {
    const layout = layoutDocument({ list: newPriceList(settings, 'Tyhjä', 'en'), template: template('builtin-modern'), company: emptyCompany(), vatRates: settings.vatRates });
    expect(layout.pages).toHaveLength(1);
    expect(texts(layout.pages[0]!.items)).toContain('Tyhjä');
  });

  it('shortens a row that would not fit on one page', () => {
    const list = newPriceList(settings, 'Pitkä', 'fi');
    list.categories = [newCategory({ name: 'A', rows: [newRow(settings, { name: 'Pitkä kuvaus', description: 'sana '.repeat(400) }), newRow(settings, { name: 'Seuraava' })] })];
    const layout = layoutDocument({ list, template: template('builtin-classic', { fontSize: 12 }), company, vatRates: settings.vatRates });
    expect(allTexts({ list, template: template('builtin-classic', { fontSize: 12 }), company, vatRates: settings.vatRates })).toContain('Seuraava');
    expect(layout.pages.length).toBeLessThanOrEqual(2);
  });
});

describe('PDF export', () => {
  it('writes a PDF with one page per layout page, the logo and document information', async () => {
    const logo = await validateLogo(new Uint8Array(readFileSync('src/assets/sample-logo.png')));
    const input = { list: bigList(200), template: template('builtin-modern'), company: { ...company, logo }, vatRates: settings.vatRates };
    const bytes = await renderPdf(input, { date: new Date('2027-01-02T03:04:05Z') });
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(pdf.getPageCount()).toBe(layoutDocument(input).pages.length);
    expect(pdf.getTitle()).toBe('Iso hinnasto');
    expect(pdf.getAuthor()).toBe('Kirkas Kiinteistöpalvelut Oy');
    // The app's name in the language of the document.
    expect(pdf.getCreator()).toBe('Hinnastotyökalu');
    expect(pdf.getCreationDate()?.toISOString()).toBe('2027-01-02T03:04:05.000Z');
    const { width, height } = pdf.getPage(0).getSize();
    expect(width).toBeCloseTo(595.28);
    expect(height).toBeCloseTo(841.89);
    expect(new TextDecoder('latin1').decode(bytes)).toContain('/Subtype /Image');
  });

  it('writes US Letter pages, a JPEG logo and every font family', async () => {
    const logo = await validateLogo(new Uint8Array(readFileSync('test/fixtures/logo.jpg')));
    for (const font of ['helvetica', 'times', 'courier'] as const) {
      const bytes = await renderPdf({ list: samplePriceLists(settings, 'en')[0]!, template: template('builtin-classic', { font, pageSize: 'Letter' }), company: { ...company, logo }, vatRates: settings.vatRates });
      const pdf = await PDFDocument.load(bytes);
      expect(pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
      const fonts = pdf.context
        .enumerateIndirectObjects()
        .map(([, o]) => o)
        .filter((o): o is PDFDict => o instanceof PDFDict && o.get(PDFName.of('Type')) === PDFName.of('Font'))
        .map((d) => d.get(PDFName.of('BaseFont'))?.toString());
      expect(fonts).toContain(font === 'helvetica' ? '/Helvetica' : font === 'times' ? '/Times-Roman' : '/Courier');
      expect(new TextDecoder('latin1').decode(bytes)).toContain('/DCTDecode');
    }
  });

  it('exports text the fonts cannot show without failing', async () => {
    const list = newPriceList(settings, 'Unicode 北京 🙂', 'en');
    list.categories = [newCategory({ name: 'Łódź', rows: [newRow(settings, { name: 'Café ✓', price: 100 })] })];
    const bytes = await renderPdf({ list, template: template('builtin-classic'), company, vatRates: settings.vatRates });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});
