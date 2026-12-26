// PDF export: draws the document layout with pdf-lib, entirely in the browser.

import { PDFDocument, rgb, type PDFFont, type PDFImage } from 'pdf-lib';
import { base64ToBytes } from '../io/image';
import { standardFont, type FontStyle } from './fonts';
import { layoutDocument, type DocumentInput, type DocumentLayout } from './layout';

function color(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

export interface PdfOptions {
  /** Creation date written in the document information; defaults to now. */
  date?: Date;
}

/** Renders a price list as a PDF file. */
export async function renderPdf(input: DocumentInput, options: PdfOptions = {}): Promise<Uint8Array> {
  return renderLayout(layoutDocument(input), input, options);
}

export async function renderLayout(layout: DocumentLayout, input: DocumentInput, options: PdfOptions = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const date = options.date ?? new Date();
  pdf.setTitle(layout.title || 'Price list', { showInWindowTitleBar: true });
  if (input.company.name.trim()) pdf.setAuthor(input.company.name.trim());
  pdf.setLanguage(input.list.language === 'fi' ? 'fi-FI' : 'en-GB');
  // The app's name in the language of the document.
  const creator = input.list.language === 'fi' ? 'Hinnastotyökalu' : 'Price List Builder';
  pdf.setCreator(creator);
  pdf.setProducer(creator);
  pdf.setCreationDate(date);
  pdf.setModificationDate(date);

  const fonts = {} as Record<FontStyle, PDFFont>;
  for (const style of ['regular', 'bold', 'italic'] as const) fonts[style] = await pdf.embedFont(standardFont(layout.font, style));

  let image: PDFImage | undefined;
  const logo = input.company.logo;
  const usesImage = layout.pages.some((p) => p.items.some((i) => i.kind === 'image'));
  if (logo && usesImage) {
    const bytes = base64ToBytes(logo.data);
    image = logo.type === 'image/png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  }

  for (const pageLayout of layout.pages) {
    const page = pdf.addPage([pageLayout.width, pageLayout.height]);
    const h = pageLayout.height;
    for (const item of pageLayout.items) {
      switch (item.kind) {
        case 'rect':
          page.drawRectangle({ x: item.x, y: h - item.y - item.h, width: item.w, height: item.h, color: color(item.color) });
          break;
        case 'line':
          page.drawLine({ start: { x: item.x1, y: h - item.y1 }, end: { x: item.x2, y: h - item.y2 }, thickness: item.width, color: color(item.color) });
          break;
        case 'image':
          if (image) page.drawImage(image, { x: item.x, y: h - item.y - item.h, width: item.w, height: item.h });
          break;
        case 'text': {
          const font = fonts[item.style];
          const width = font.widthOfTextAtSize(item.text, item.size);
          const x = item.align === 'right' ? item.x - width : item.align === 'center' ? item.x - width / 2 : item.x;
          page.drawText(item.text, { x, y: h - item.y, size: item.size, font, color: color(item.color) });
          break;
        }
      }
    }
  }
  return pdf.save();
}
