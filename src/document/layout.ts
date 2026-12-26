// Document layout. Turns a price list, its template and the company details into positioned pages of text, lines,
// boxes and the logo. Both the on-screen preview and the PDF export draw this same layout, so the preview shows
// exactly the pages, line breaks and page breaks of the exported PDF.
//
// Coordinates are in PDF points (1/72 inch) from the top-left corner of the page; text y is the baseline.

import { formatMoney, formatVat, pricesOf } from '../domain/money';
import type { Company, FontFamily, PriceList, Template, VatRate } from '../domain/types';
import { textWidth, toPdfText, unsupportedCharacters, type FontStyle } from './fonts';
import { DOCUMENT_LABELS, fill, validityText } from './labels';

export type Align = 'left' | 'right' | 'center';

export type Item =
  | { kind: 'text'; x: number; y: number; text: string; size: number; style: FontStyle; color: string; align: Align }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; color: string }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; width: number; color: string }
  | { kind: 'image'; x: number; y: number; w: number; h: number };

export interface PageLayout {
  width: number;
  height: number;
  items: Item[];
}

export interface DocumentLayout {
  title: string;
  font: FontFamily;
  pages: PageLayout[];
}

export interface DocumentInput {
  list: PriceList;
  template: Template;
  company: Company;
  vatRates: VatRate[];
}

/** The characters of the document that the PDF cannot show, for a warning. */
export function unsupportedInDocument({ list, company }: Pick<DocumentInput, 'list' | 'company'>): string[] {
  const texts = [list.title, list.name, list.intro, list.notes, company.name, company.address, company.phone, company.email, company.website, company.businessId];
  for (const c of list.categories) texts.push(c.name, c.description, ...c.rows.flatMap((r) => [r.name, r.description, r.unit]));
  return unsupportedCharacters(texts.join('\n'));
}

export const PAGE_SIZES = { A4: { width: 595.28, height: 841.89 }, Letter: { width: 612, height: 792 } } as const;
const MARGIN_X = 50;
const MARGIN_TOP = 48;
const FOOTER_HEIGHT = 40;
const MAX_LOGO_WIDTH = 190;

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Mixes color a toward color b by t (0–1). */
export function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const c = (x: number, y: number) => Math.round(x + (y - x) * t).toString(16).padStart(2, '0');
  return `#${c(r1, r2)}${c(g1, g2)}${c(b1, b2)}`;
}

/** Breaks text into lines no wider than width. Words longer than a line are broken between characters. */
export function wrapText(text: string, width: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(/ +/).filter((w) => w !== '');
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let line = '';
    for (let word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate) <= width) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      while (measure(word) > width) {
        let n = word.length - 1;
        while (n > 1 && measure(word.slice(0, n)) > width) n--;
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      line = word;
    }
    lines.push(line);
  }
  return lines;
}

/** Shortens text to fit width, ending with an ellipsis. */
function truncate(text: string, width: number, measure: (s: string) => number): string {
  if (measure(text) <= width) return text;
  let n = text.length;
  while (n > 0 && measure(`${text.slice(0, n)}…`) > width) n--;
  return `${text.slice(0, n).trimEnd()}…`;
}

interface Column {
  key: 'unit' | 'vat' | 'net' | 'gross';
  label: string;
  width: number;
  /** Right edge, or left edge for left-aligned columns. */
  x: number;
  align: Align;
}

interface PreparedRow {
  nameLines: string[];
  descLines: string[];
  cells: { column: Column; text: string }[];
  height: number;
}

export function layoutDocument(input: DocumentInput): DocumentLayout {
  const { list, template, company } = input;
  const labels = DOCUMENT_LABELS[list.language];
  const font = template.font;
  const size = template.pageSize === 'Letter' ? PAGE_SIZES.Letter : PAGE_SIZES.A4;
  const fs = template.fontSize;
  const compact = template.style === 'compact';
  const lineH = fs * (compact ? 1.25 : 1.35);
  const smallFs = fs - 1;
  const smallLineH = smallFs * 1.3;
  const text = template.textColor;
  const accent = template.accentColor;
  const muted = mix(text, '#ffffff', 0.4);
  const rule = mix(text, '#ffffff', 0.82);
  const tint = mix(accent, '#ffffff', 0.9);
  const contentW = size.width - 2 * MARGIN_X;
  const left = MARGIN_X;
  const right = size.width - MARGIN_X;
  const bottom = size.height - FOOTER_HEIGHT - 16;
  const measure = (style: FontStyle, s: number) => (t: string) => textWidth(font, style, t, s);
  const clean = toPdfText;

  const pages: PageLayout[] = [];
  let items: Item[] = [];
  let y = 0;
  const newPage = () => {
    items = [];
    pages.push({ width: size.width, height: size.height, items });
    y = MARGIN_TOP;
  };
  const textItem = (x: number, yy: number, t: string, s: number, style: FontStyle, color: string, align: Align = 'left') =>
    items.push({ kind: 'text', x, y: yy, text: t, size: s, style, color, align });

  /** Places wrapped lines, moving to a new page whenever the next line does not fit. */
  const flow = (lines: string[], s: number, lh: number, style: FontStyle, color: string, onNewPage?: () => void) => {
    for (const line of lines) {
      if (y + lh > bottom) {
        newPage();
        onNewPage?.();
      }
      y += lh;
      if (line) textItem(left, y - (lh - s) / 2 - s * 0.2, line, s, style, color);
    }
  };

  newPage();

  // Header

  const title = clean(list.title || list.name);
  const validity = clean(validityText(list.validFrom, list.validUntil, list.language));
  const companyLines = [
    ...clean(company.address)
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean),
    ...[company.phone, company.email, company.website].map((v) => clean(v.trim())).filter(Boolean),
    company.businessId.trim() ? `${labels.businessId} ${clean(company.businessId.trim())}` : '',
  ].filter(Boolean);
  const companyName = clean(company.name.trim());
  const logo = company.logo && template.logoPosition !== 'none' ? company.logo : null;
  const logoBox = (maxH: number) => {
    if (!logo) return { w: 0, h: 0 };
    const scale = Math.min(maxH / logo.height, MAX_LOGO_WIDTH / logo.width);
    return { w: logo.width * scale, h: logo.height * scale };
  };
  const titleFs = compact ? fs * 1.7 : fs * 2.2;
  const titleLines = wrapText(title, contentW, measure('bold', titleFs));

  if (template.style === 'modern') {
    const box = logoBox(template.logoHeight);
    const pad = 10;
    const logoSpace = logo ? box.w + 2 * pad + 20 : 0;
    const bandTitle = wrapText(title, contentW - logoSpace, measure('bold', titleFs));
    const textH = bandTitle.length * titleFs * 1.2 + (validity ? lineH + 4 : 0);
    const bandH = Math.max(textH, logo ? box.h + 2 * pad : 0) + 56;
    items.push({ kind: 'rect', x: 0, y: 0, w: size.width, h: bandH, color: accent });
    const textLeft = logo && template.logoPosition === 'left' ? left + logoSpace : left;
    let ty = (bandH - textH) / 2;
    for (const line of bandTitle) {
      ty += titleFs * 1.2;
      textItem(textLeft, ty - titleFs * 0.25, line, titleFs, 'bold', '#ffffff');
    }
    if (validity) textItem(textLeft, ty + lineH + 2, validity, fs, 'regular', '#ffffff');
    if (logo) {
      const bx = template.logoPosition === 'left' ? left : right - box.w - 2 * pad;
      const by = (bandH - box.h - 2 * pad) / 2;
      items.push({ kind: 'rect', x: bx, y: by, w: box.w + 2 * pad, h: box.h + 2 * pad, color: '#ffffff' });
      items.push({ kind: 'image', x: bx + pad, y: by + pad, w: box.w, h: box.h });
    }
    y = bandH + 22;
    const contact = [companyName, ...companyLines].filter(Boolean).join('  ·  ');
    if (contact) {
      flow(wrapText(contact, contentW, measure('regular', smallFs)), smallFs, smallLineH, 'regular', muted);
      y += 10;
    }
  } else {
    const box = logoBox(compact ? Math.min(template.logoHeight, 40) : template.logoHeight);
    const companyRight = !logo || template.logoPosition === 'left';
    const blockX = companyRight ? right : left;
    const align: Align = companyRight ? 'right' : 'left';
    let cy = y;
    if (compact) {
      // Company name and contact details on one or two lines next to the logo.
      const textLeft = logo && template.logoPosition === 'left' ? left + box.w + 14 : left;
      const textW = contentW - (logo ? box.w + 14 : 0);
      if (companyName) {
        cy += fs + 2;
        textItem(textLeft, cy, truncate(companyName, textW, measure('bold', fs + 1)), fs + 1, 'bold', text);
      }
      for (const line of wrapText(companyLines.join('  ·  '), textW, measure('regular', smallFs)).slice(0, 3)) {
        cy += smallLineH;
        textItem(textLeft, cy, line, smallFs, 'regular', muted);
      }
      if (logo) items.push({ kind: 'image', x: template.logoPosition === 'left' ? left : right - box.w, y, w: box.w, h: box.h });
    } else {
      const blockW = contentW - (logo ? box.w + 24 : 0);
      if (companyName) {
        cy += fs + 3;
        textItem(blockX, cy, truncate(companyName, blockW, measure('bold', fs + 2)), fs + 2, 'bold', text, align);
        cy += 3;
      }
      for (const line of companyLines) {
        cy += smallLineH;
        textItem(blockX, cy, truncate(line, blockW, measure('regular', smallFs)), smallFs, 'regular', muted, align);
      }
      if (logo) items.push({ kind: 'image', x: template.logoPosition === 'left' ? left : right - box.w, y, w: box.w, h: box.h });
    }
    y = Math.max(cy + 4, y + box.h) + (compact ? 16 : 28);
    for (const line of titleLines) {
      y += titleFs * 1.2;
      textItem(left, y - titleFs * 0.2, line, titleFs, 'bold', accent);
    }
    if (validity) {
      y += lineH + 2;
      textItem(left, y - 2, validity, fs, 'regular', muted);
    }
    y += compact ? 8 : 12;
  }

  if (list.intro.trim()) {
    flow(wrapText(clean(list.intro.trim()), contentW, measure('regular', fs)), fs, lineH, 'regular', text);
    y += compact ? 8 : 12;
  }
  if (template.style !== 'modern') {
    items.push({ kind: 'line', x1: left, y1: y, x2: right, y2: y, width: compact ? 0.8 : 1.5, color: accent });
    y += compact ? 8 : 14;
  }

  // Table

  const rateOf = (id: string) => input.vatRates.find((r) => r.id === id)?.basisPoints ?? 0;
  const priceW = Math.max(70, textWidth(font, 'bold', formatMoney(9_999_999, list.currency, list.language), fs) + 8);
  const columns: Column[] = [];
  let edge = right;
  const addColumn = (key: Column['key'], label: string, width: number) => {
    const labelW = textWidth(font, 'bold', clean(label), smallFs) + 6;
    const w = Math.max(width, labelW);
    columns.unshift({ key, label: clean(label), width: w, x: edge, align: 'right' });
    edge -= w + 12;
  };
  if (list.priceDisplay !== 'net') addColumn('gross', list.priceDisplay === 'both' ? labels.priceGross : labels.price, priceW);
  if (list.priceDisplay !== 'gross') addColumn('net', list.priceDisplay === 'both' ? labels.priceNet : labels.price, priceW);
  if (template.showVatColumn) addColumn('vat', labels.vat, textWidth(font, 'regular', formatVat(2550, list.language), fs) + 4);
  if (template.showUnits) {
    const unitW = Math.max(54, ...list.categories.flatMap((c) => c.rows.map((r) => Math.min(110, textWidth(font, 'regular', clean(r.unit), fs) + 4))));
    columns.unshift({ key: 'unit', label: clean(labels.unit), width: unitW, x: edge - unitW, align: 'left' });
    edge -= unitW + 12;
  }
  const nameW = edge - left;
  const rowPad = compact ? 3 : 5;

  const headerH = smallFs + (compact ? 8 : 10);
  const drawTableHeader = () => {
    if (template.style === 'modern') items.push({ kind: 'rect', x: left, y, w: contentW, h: headerH, color: tint });
    const by = y + headerH / 2 + smallFs * 0.35;
    textItem(left + (template.style === 'modern' ? 6 : 0), by, clean(labels.product), smallFs, 'bold', template.style === 'modern' ? accent : muted);
    for (const c of columns) textItem(c.x - (c.align === 'right' && template.style === 'modern' ? 6 : 0), by, c.label, smallFs, 'bold', template.style === 'modern' ? accent : muted, c.align);
    y += headerH;
    if (template.style !== 'modern') items.push({ kind: 'line', x1: left, y1: y, x2: right, y2: y, width: 0.6, color: rule });
    y += 2;
  };

  const prepare = (row: PriceList['categories'][number]['rows'][number]): PreparedRow => {
    const bp = rateOf(row.vatRateId);
    const prices = pricesOf(row.price, list.priceEntry, bp);
    const money = (cents: number) => clean(`${row.fromPrice ? `${labels.from} ` : ''}${formatMoney(cents, list.currency, list.language)}`);
    const cells = columns.map((column) => ({
      column,
      text:
        column.key === 'unit'
          ? truncate(clean(row.unit), column.width, measure('regular', fs))
          : column.key === 'vat'
            ? clean(formatVat(bp, list.language))
            : money(column.key === 'net' ? prices.net : prices.gross),
    }));
    const nameLines = wrapText(clean(row.name), nameW, measure(compact ? 'regular' : 'bold', fs));
    let descLines = template.showDescriptions && row.description.trim() ? wrapText(clean(row.description.trim()), nameW, measure('regular', smallFs)) : [];
    const maxH = bottom - MARGIN_TOP - headerH - 40;
    const height = () => nameLines.length * lineH + descLines.length * smallLineH + 2 * rowPad;
    if (height() > maxH) {
      // A row never spans pages: an extremely long description is shortened to fit one page.
      const fit = Math.max(0, Math.floor((maxH - nameLines.length * lineH - 2 * rowPad) / smallLineH));
      descLines = descLines.slice(0, fit);
      if (fit > 0) descLines[fit - 1] = truncate(`${descLines[fit - 1]}…`, nameW, measure('regular', smallFs));
    }
    return { nameLines, descLines, cells, height: height() };
  };

  const categoryHeading = (name: string, description: string, continued: boolean) => {
    const headFs = compact ? fs * 1.15 : fs * 1.3;
    const lines = [clean(name) + (continued ? ` (${labels.continued})` : '')].flatMap((l) => wrapText(l, contentW, measure('bold', headFs)));
    const descLines = !continued && description.trim() ? wrapText(clean(description.trim()), contentW, measure('italic', smallFs)) : [];
    return { headFs, lines, descLines, height: (compact ? 8 : 14) + lines.length * headFs * 1.25 + descLines.length * smallLineH + 4 };
  };

  const drawCategory = (heading: ReturnType<typeof categoryHeading>) => {
    y += compact ? 8 : 14;
    for (const line of heading.lines) {
      y += heading.headFs * 1.25;
      textItem(left, y - heading.headFs * 0.25, line, heading.headFs, 'bold', accent);
    }
    for (const line of heading.descLines) {
      y += smallLineH;
      textItem(left, y - 2, line, smallFs, 'italic', muted);
    }
    y += 4;
  };

  let tableStarted = false;
  for (const category of list.categories) {
    const heading = categoryHeading(category.name, category.description, false);
    const rows = category.rows.map(prepare);
    const firstRowH = rows[0]?.height ?? 0;
    if (!tableStarted) {
      if (y + headerH + 2 + heading.height + firstRowH > bottom) newPage();
      drawTableHeader();
      tableStarted = true;
    } else if (y + heading.height + firstRowH > bottom) {
      newPage();
      drawTableHeader();
    }
    drawCategory(heading);
    rows.forEach((row, index) => {
      if (y + row.height > bottom) {
        newPage();
        drawTableHeader();
        drawCategory(categoryHeading(category.name, '', true));
      }
      const top = y;
      if (template.stripedRows && index % 2 === 0) items.push({ kind: 'rect', x: left, y: top, w: contentW, h: row.height, color: tint });
      const inset = template.stripedRows ? 6 : 0;
      let ly = top + rowPad;
      row.nameLines.forEach((line, i) => {
        ly += lineH;
        const baseline = ly - (lineH - fs) / 2 - fs * 0.2;
        textItem(left + inset, baseline, line, fs, compact ? 'regular' : 'bold', text);
        if (i === 0) for (const cell of row.cells) textItem(cell.column.x - (cell.column.align === 'right' ? inset : 0), baseline, cell.text, fs, 'regular', cell.column.key === 'unit' || cell.column.key === 'vat' ? muted : text, cell.column.align);
      });
      for (const line of row.descLines) {
        ly += smallLineH;
        textItem(left + inset, ly - (smallLineH - smallFs) / 2 - smallFs * 0.2, line, smallFs, 'regular', muted);
      }
      y = top + row.height;
      if (!template.stripedRows) items.push({ kind: 'line', x1: left, y1: y, x2: right, y2: y, width: 0.4, color: rule });
    });
  }

  // Closing notes: which VAT the prices include, then the user's own notes.

  const usedRates = [...new Set(list.categories.flatMap((c) => c.rows.map((r) => rateOf(r.vatRateId))))].sort((a, b) => b - a);
  const vatNote =
    usedRates.length === 0 || list.priceDisplay === 'both'
      ? ''
      : fill(list.priceDisplay === 'gross' ? labels.pricesIncludeVat : labels.pricesExcludeVat, {
          rates: usedRates.map((bp) => formatVat(bp, list.language)).join(', '),
        });
  if (vatNote || list.notes.trim()) y += compact ? 12 : 20;
  if (vatNote) flow(wrapText(clean(vatNote), contentW, measure('italic', smallFs)), smallFs, smallLineH, 'italic', muted);
  if (list.notes.trim()) {
    if (vatNote) y += 8;
    flow(wrapText(clean(list.notes.trim()), contentW, measure('regular', smallFs)), smallFs, smallLineH, 'regular', text);
  }

  // Footer on every page, now that the number of pages is known.

  const footFs = Math.max(7, fs - 2);
  const footY = size.height - FOOTER_HEIGHT + footFs;
  const footer = [companyName, company.businessId.trim() ? `${labels.businessId} ${clean(company.businessId.trim())}` : '', clean(company.phone.trim()), clean(company.email.trim()), clean(company.website.trim())]
    .filter(Boolean)
    .join('  ·  ');
  pages.forEach((page, i) => {
    const pageText = template.showPageNumbers ? fill(labels.page, { page: i + 1, pages: pages.length }) : '';
    const pageW = pageText ? textWidth(font, 'regular', pageText, footFs) + 16 : 0;
    page.items.push({ kind: 'line', x1: left, y1: footY - footFs - 6, x2: right, y2: footY - footFs - 6, width: 0.5, color: rule });
    if (footer) page.items.push({ kind: 'text', x: left, y: footY, text: truncate(footer, contentW - pageW, measure('regular', footFs)), size: footFs, style: 'regular', color: muted, align: 'left' });
    if (pageText) page.items.push({ kind: 'text', x: right, y: footY, text: pageText, size: footFs, style: 'regular', color: muted, align: 'right' });
  });

  return { title, font, pages };
}
