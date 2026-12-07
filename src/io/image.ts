// Logo validation. Only PNG and JPEG files are accepted; the type is decided from the file's own bytes, never from
// its name or the browser's guess, and the image must decode before it is stored. SVG is refused because it can
// contain scripts and links.

import { PDFDocument } from 'pdf-lib';
import { LIMITS, type Logo, type LogoType } from '../domain/types.ts';

export type ImageError = 'tooLarge' | 'empty' | 'unsupported' | 'dimensions' | 'corrupt';

export class ImageValidationError extends Error {
  readonly code: ImageError;

  constructor(code: ImageError) {
    super(`Invalid image: ${code}`);
    this.code = code;
  }
}

export interface ImageInfo {
  type: LogoType;
  width: number;
  height: number;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function u32(b: Uint8Array, i: number): number {
  return ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
}

function u16(b: Uint8Array, i: number): number {
  return (b[i]! << 8) | b[i + 1]!;
}

/** Reads the type and pixel size from the file header, or returns null for anything but PNG and JPEG. */
export function detectImage(bytes: Uint8Array): ImageInfo | null {
  if (bytes.length >= 24 && PNG_SIGNATURE.every((v, i) => bytes[i] === v)) {
    const chunk = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
    if (chunk !== 'IHDR') return null;
    return { type: 'image/png', width: u32(bytes, 16), height: u32(bytes, 20) };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1]!;
      if (marker === 0xff) {
        i++;
        continue;
      }
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        i += 2;
        continue;
      }
      const length = u16(bytes, i + 2);
      const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isFrame) return { type: 'image/jpeg', height: u16(bytes, i + 5), width: u16(bytes, i + 7) };
      if (marker === 0xda || marker === 0xd9 || length < 2) return null;
      i += 2 + length;
    }
  }
  return null;
}

let crcTable: Uint32Array | undefined;

function crc32(bytes: Uint8Array, start: number, end: number): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = crcTable[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Checks that a file is structurally complete before it is decoded: every PNG chunk fits in the file and has a
 * correct checksum and the file ends with IEND; a JPEG file ends with its end-of-image marker. Decoders can hang on
 * truncated files, so damaged files are refused here.
 */
export function isComplete(bytes: Uint8Array, type: LogoType): boolean {
  if (type === 'image/jpeg') {
    for (let i = bytes.length - 2; i >= Math.max(2, bytes.length - 64); i--) if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) return true;
    return false;
  }
  let i = 8;
  let sawData = false;
  while (i + 12 <= bytes.length) {
    const length = u32(bytes, i);
    const end = i + 12 + length;
    if (length > 0x7fffffff || end > bytes.length) return false;
    const type = String.fromCharCode(bytes[i + 4]!, bytes[i + 5]!, bytes[i + 6]!, bytes[i + 7]!);
    if (crc32(bytes, i + 4, i + 8 + length) !== u32(bytes, i + 8 + length)) return false;
    if (type === 'IDAT') sawData = true;
    if (type === 'IEND') return sawData;
    i = end;
  }
  return false;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64) || base64.length % 4 !== 0) throw new ImageValidationError('corrupt');
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Checks a logo file and returns it ready to store. Throws ImageValidationError. */
export async function validateLogo(bytes: Uint8Array): Promise<Logo> {
  if (bytes.length === 0) throw new ImageValidationError('empty');
  if (bytes.length > LIMITS.logoBytes) throw new ImageValidationError('tooLarge');
  const info = detectImage(bytes);
  if (!info) throw new ImageValidationError('unsupported');
  if (info.width < 1 || info.height < 1 || info.width > LIMITS.logoPixels || info.height > LIMITS.logoPixels) {
    throw new ImageValidationError('dimensions');
  }
  if (!isComplete(bytes, info.type)) throw new ImageValidationError('corrupt');
  // Decoding the image the way the PDF export does proves that it is a usable file.
  try {
    const pdf = await PDFDocument.create();
    const image = info.type === 'image/png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
    if (image.width !== info.width || image.height !== info.height) throw new Error('size mismatch');
  } catch {
    throw new ImageValidationError('corrupt');
  }
  return { type: info.type, data: bytesToBase64(bytes), width: info.width, height: info.height };
}

export function logoDataUrl(logo: Logo): string {
  return `data:${logo.type};base64,${logo.data}`;
}
