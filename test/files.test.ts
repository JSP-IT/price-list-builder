import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultSettings, emptyCompany } from '../src/domain/defaults';
import { samplePriceLists } from '../src/domain/samples';
import type { AppData } from '../src/domain/types';
import { BackupError, createBackup, parseBackup } from '../src/io/backup';
import { importCsv } from '../src/io/csv';
import { ImageValidationError, base64ToBytes, bytesToBase64, detectImage, validateLogo } from '../src/io/image';

const png = new Uint8Array(readFileSync('src/assets/sample-logo.png'));
const jpeg = new Uint8Array(readFileSync('test/fixtures/logo.jpg'));

describe('logo validation', () => {
  it('reads the type and size of PNG and JPEG files', () => {
    expect(detectImage(png)).toEqual({ type: 'image/png', width: 360, height: 360 });
    expect(detectImage(jpeg)).toEqual({ type: 'image/jpeg', width: 120, height: 80 });
  });

  it('accepts PNG and JPEG logos', async () => {
    const logo = await validateLogo(png);
    expect(logo).toMatchObject({ type: 'image/png', width: 360, height: 360 });
    expect(base64ToBytes(logo.data)).toEqual(png);
    expect(await validateLogo(jpeg)).toMatchObject({ type: 'image/jpeg', width: 120, height: 80 });
  });

  const refused = async (bytes: Uint8Array) => {
    try {
      await validateLogo(bytes);
    } catch (e) {
      return (e as ImageValidationError).code;
    }
    return 'accepted';
  };

  it('refuses SVG, HTML and other files whatever their name', async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(await refused(svg)).toBe('unsupported');
    expect(await refused(new TextEncoder().encode('<html><body>hi</body></html>'))).toBe('unsupported');
    expect(await refused(new TextEncoder().encode('GIF89a......'))).toBe('unsupported');
    expect(await refused(new Uint8Array())).toBe('empty');
  });

  it('refuses truncated, oversized and huge images', async () => {
    expect(await refused(png.slice(0, 200))).toBe('corrupt');
    expect(await refused(jpeg.slice(0, jpeg.length - 300))).toBe('corrupt');
    expect(await refused(new Uint8Array(2 * 1024 * 1024 + 1).fill(1))).toBe('tooLarge');
    const giant = png.slice();
    giant.set([0, 0, 0x27, 0x10], 16); // width 10000
    expect(await refused(giant)).toBe('dimensions');
  });

  it('encodes base64 and refuses invalid base64', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255]);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
    expect(() => base64ToBytes('not base64!')).toThrow(ImageValidationError);
  });
});

async function sampleData(): Promise<AppData> {
  const settings = defaultSettings('en');
  return {
    settings,
    company: { ...emptyCompany(), name: 'Company Ltd', logo: await validateLogo(png) },
    templates: [
      {
        id: 'own-template',
        name: 'Own',
        builtIn: false,
        style: 'modern',
        font: 'times',
        fontSize: 11,
        accentColor: '#7c3aed',
        textColor: '#111111',
        pageSize: 'Letter',
        logoPosition: 'right',
        logoHeight: 40,
        showDescriptions: true,
        showUnits: false,
        showVatColumn: true,
        stripedRows: true,
        showPageNumbers: false,
      },
    ],
    priceLists: samplePriceLists(settings, 'en'),
  };
}

describe('JSON backups', () => {
  it('restores exactly what was backed up', async () => {
    const data = await sampleData();
    const text = JSON.stringify(createBackup(data));
    expect(await parseBackup(text)).toEqual(data);
  });

  const errorOf = async (text: string) => {
    try {
      await parseBackup(text);
    } catch (e) {
      return { code: (e as BackupError).code, path: (e as BackupError).path };
    }
    return null;
  };

  it('refuses files that are not backups', async () => {
    expect(await errorOf('not json')).toMatchObject({ code: 'notJson' });
    expect(await errorOf('{"hello":1}')).toMatchObject({ code: 'notBackup' });
    expect(await errorOf('[]')).toMatchObject({ code: 'invalid' });
    const newer = { ...createBackup(await sampleData()), version: 99 };
    expect(await errorOf(JSON.stringify(newer))).toMatchObject({ code: 'newerVersion' });
  });

  it('names the field that is wrong', async () => {
    const backup = createBackup(await sampleData()) as unknown as { priceLists: { categories: { rows: Record<string, unknown>[] }[] }[]; templates: Record<string, unknown>[] };
    backup.priceLists[1]!.categories[0]!.rows[2]!.price = -5;
    expect(await errorOf(JSON.stringify(backup))).toEqual({ code: 'invalid', path: 'priceLists[1].categories[0].rows[2].price' });
    backup.priceLists[1]!.categories[0]!.rows[2]!.price = 1.5;
    expect(await errorOf(JSON.stringify(backup))).toMatchObject({ path: 'priceLists[1].categories[0].rows[2].price' });
    backup.priceLists[1]!.categories[0]!.rows[2]!.price = 100;
    backup.templates[0]!.accentColor = 'red; background: url(x)';
    expect(await errorOf(JSON.stringify(backup))).toEqual({ code: 'invalid', path: 'templates[0].accentColor' });
  });

  it('refuses rows with unknown VAT rates, duplicate ids and damaged logos', async () => {
    const data = await sampleData();
    const unknownRate = structuredClone(data);
    unknownRate.priceLists[0]!.categories[0]!.rows[0]!.vatRateId = 'missing';
    expect(await errorOf(JSON.stringify(createBackup(unknownRate)))).toMatchObject({ path: 'priceLists[0].categories[0].rows[0].vatRateId' });

    const duplicate = structuredClone(data);
    duplicate.priceLists[1]!.id = duplicate.priceLists[0]!.id;
    expect(await errorOf(JSON.stringify(createBackup(duplicate)))).toMatchObject({ path: 'priceLists' });

    const svgLogo = structuredClone(data);
    svgLogo.company.logo = { type: 'image/png', data: btoa('<svg onload="alert(1)"/>'), width: 10, height: 10 };
    expect(await errorOf(JSON.stringify(createBackup(svgLogo)))).toMatchObject({ path: 'company.logo' });
  });

  it('drops unknown fields and built-in templates, and fixes missing template references', async () => {
    const data = await sampleData();
    const backup = createBackup(data) as unknown as Record<string, unknown> & { priceLists: Record<string, unknown>[]; templates: Record<string, unknown>[] };
    backup.extra = '<script>';
    backup.priceLists[0]!.injected = true;
    backup.priceLists[0]!.templateId = 'deleted-template';
    backup.templates.push({ ...backup.templates[0], id: 'builtin-classic' });
    const restored = await parseBackup(JSON.stringify(backup));
    expect(restored).not.toHaveProperty('extra');
    expect(restored.priceLists[0]).not.toHaveProperty('injected');
    expect(restored.priceLists[0]!.templateId).toBe('builtin-classic');
    expect(restored.templates.map((t) => t.id)).toEqual(['own-template']);
  });

  it('refuses over-long text', async () => {
    const data = await sampleData();
    data.priceLists[0]!.categories[0]!.rows[0]!.name = 'x'.repeat(201);
    expect(await errorOf(JSON.stringify(createBackup(data)))).toMatchObject({ path: 'priceLists[0].categories[0].rows[0].name' });
  });
});

describe('sample files in the repository', () => {
  const settings = defaultSettings('fi');
  it.each(['samples/cleaning-services-en.csv', 'samples/siivouspalvelut-fi.csv'])('%s imports without errors', (path) => {
    const result = importCsv(readFileSync(path, 'utf8'), { settings, priceEntry: 'gross' });
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(11);
    expect(result.ignored).toEqual([]);
  });

  it('samples/sample-backup.json restores', async () => {
    const data = await parseBackup(readFileSync('samples/sample-backup.json', 'utf8'));
    expect(data.priceLists).toHaveLength(3);
    expect(data.company.logo?.type).toBe('image/png');
  });

  it('the sample PDFs are PDF files', () => {
    for (const name of ['cleaning-services-en', 'property-maintenance-en', 'siivouspalvelut-fi']) {
      expect(readFileSync(`samples/${name}.pdf`).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    }
  });
});
