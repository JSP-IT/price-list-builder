// The PDF uses the standard PDF fonts (Helvetica, Times and Courier), which every PDF reader has, so no font files are
// embedded and the documents stay small. These fonts cover the Windows-1252 character set: all Finnish, Swedish and
// other Western European letters, and the euro and pound signs. Other characters are replaced before layout, so
// the preview shows exactly what the PDF will contain.

import { StandardFontEmbedder, StandardFonts } from 'pdf-lib';
import type { FontFamily } from '../domain/types';

export type FontStyle = 'regular' | 'bold' | 'italic';

const NAMES: Record<FontFamily, Record<FontStyle, StandardFonts>> = {
  helvetica: { regular: StandardFonts.Helvetica, bold: StandardFonts.HelveticaBold, italic: StandardFonts.HelveticaOblique },
  times: { regular: StandardFonts.TimesRoman, bold: StandardFonts.TimesRomanBold, italic: StandardFonts.TimesRomanItalic },
  courier: { regular: StandardFonts.Courier, bold: StandardFonts.CourierBold, italic: StandardFonts.CourierOblique },
};

/** CSS font stacks with metric-compatible fonts, for the on-screen preview. */
export const CSS_FONTS: Record<FontFamily, string> = {
  helvetica: 'Helvetica, Arial, "Liberation Sans", "Nimbus Sans", sans-serif',
  times: '"Times New Roman", Times, "Liberation Serif", "Nimbus Roman", serif',
  courier: '"Courier New", Courier, "Liberation Mono", "Nimbus Mono PS", monospace',
};

export function standardFont(family: FontFamily, style: FontStyle): StandardFonts {
  return NAMES[family][style];
}

const embedders = new Map<StandardFonts, StandardFontEmbedder>();

function embedder(name: StandardFonts): StandardFontEmbedder {
  let e = embedders.get(name);
  if (!e) {
    // StandardFonts and the embedder's own font-name enum have the same string values.
    e = StandardFontEmbedder.for(name as unknown as Parameters<typeof StandardFontEmbedder.for>[0]);
    embedders.set(name, e);
  }
  return e;
}

/** The width of text in points. The text must already be cleaned with toPdfText(). */
export function textWidth(family: FontFamily, style: FontStyle, text: string, size: number): number {
  return embedder(standardFont(family, style)).widthOfTextAtSize(text, size);
}

const REPLACEMENTS: Record<string, string> = {
  '\u2212': '-',
  '\u2010': '-',
  '\u2011': '-',
  '\u2012': '-',
  '\u2015': '\u2014',
  '\u2007': ' ',
  '\u2009': ' ',
  '\u200a': ' ',
  '\u202f': '\u00a0',
  '\u2032': "'",
  '\u2033': '"',
  '\u2044': '/',
  '\t': ' ',
};

const REMOVED = /[\u00ad\u200b-\u200d\u2060\ufeff]/g;

/** Text the standard fonts can show: known look-alikes are replaced, other unsupported characters become "?". */
export function toPdfText(text: string): string {
  const encoding = embedder(StandardFonts.Helvetica).encoding;
  let out = '';
  for (const ch of text.normalize('NFC').replace(REMOVED, '')) {
    const replaced = REPLACEMENTS[ch] ?? ch;
    if (replaced === '\n') out += '\n';
    else if (replaced === '\r') continue;
    else out += encoding.canEncodeUnicodeCodePoint(replaced.codePointAt(0)!) ? replaced : '?';
  }
  return out;
}

/** The characters of text that the PDF cannot show, for a warning in the editor. */
export function unsupportedCharacters(text: string): string[] {
  const encoding = embedder(StandardFonts.Helvetica).encoding;
  const found = new Set<string>();
  for (const ch of text.normalize('NFC').replace(REMOVED, '')) {
    if (ch === '\n' || ch === '\r' || REPLACEMENTS[ch]) continue;
    if (!encoding.canEncodeUnicodeCodePoint(ch.codePointAt(0)!)) found.add(ch);
  }
  return [...found];
}
