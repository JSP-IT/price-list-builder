import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { newPriceList } from '../../src/domain/defaults.ts';
import type { Company, PriceList, SharedSettings, Template } from '../../src/domain/types.ts';
import { createBackup } from '../../src/io/backup.ts';
import { bytesToBase64 } from '../../src/io/image.ts';
import { as, CLIENT_ID, Client, makeApp, serverConfig, signIn, type TestApp } from './helpers.ts';
import { person, startProvider, type FakeProvider } from './oidc-provider.ts';
import { loadConfig } from '../src/config.ts';
import type { SharedData } from '../src/services/records.ts';

let provider: FakeProvider;
beforeAll(async () => {
  provider = await startProvider();
});
afterAll(async () => {
  await provider.close();
});

const logoPng = readFileSync(new URL('../../src/assets/sample-logo.png', import.meta.url));

function list(settings: SharedSettings, name: string, extra: Partial<PriceList> = {}): PriceList {
  const l = newPriceList({ ...settings, language: 'en' }, name, 'en');
  return {
    ...l,
    categories: [{ id: `cat-${name.length}`, name: 'Cleaning', description: '', rows: [{ id: 'row-1', name: 'Window', description: '', unit: 'pcs', price: 1250, vatRateId: settings.defaultVatRateId, fromPrice: false }] }],
    ...extra,
  };
}

const template = (id: string, name = 'Own'): Template => ({
  id,
  name,
  builtIn: false,
  style: 'modern',
  font: 'times',
  fontSize: 11,
  accentColor: '#7c3aed',
  textColor: '#111111',
  pageSize: 'A4',
  logoPosition: 'right',
  logoHeight: 40,
  showDescriptions: true,
  showUnits: true,
  showVatColumn: false,
  stripedRows: true,
  showPageNumbers: true,
});

describe('shared data', () => {
  let t: TestApp;
  let admin: Client;
  let editor: Client;
  let viewer: Client;
  let data: SharedData;

  beforeEach(async () => {
    t = await makeApp(serverConfig(provider));
    admin = await as(t, provider, 'admin');
    editor = await as(t, provider, 'editor');
    viewer = await as(t, provider, 'viewer');
    data = (await viewer.get('/api/data')).json();
  });

  it('starts with default settings and empty company details, shared by everyone', async () => {
    expect(data.settings.vatRates.map((r) => r.basisPoints)).toEqual([2550, 1350, 1000, 0]);
    expect(data.settings).not.toHaveProperty('language');
    expect(data.settings.defaultTemplateId).toBe('builtin-classic');
    expect(data.company).toEqual({ name: '', businessId: '', address: '', phone: '', email: '', website: '', logo: null });
    expect(data).toMatchObject({ templates: [], priceLists: [], versions: { settings: 1, company: 1, templates: {}, priceLists: {} } });
    // Everyone sees the same records, with the same ids.
    expect((await admin.get('/api/data')).json()).toEqual(data);
  });

  it('needs a session and the CSRF header', async () => {
    const anon = new Client(t.app);
    expect((await anon.get('/api/data')).statusCode).toBe(401);
    expect((await anon.get('/api/backup')).statusCode).toBe(401);
    expect((await anon.put('/api/priceLists/x', { data: {}, version: 0 })).statusCode).toBe(401);
    const res = await t.app.inject({ method: 'PUT', url: '/api/priceLists/x', headers: { cookie: editor.cookie }, payload: { data: list(data.settings, 'A'), version: 0 } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('csrf');
    expect((await editor.get('/api/data')).headers['cache-control']).toBe('no-store');
    // A person without a role in the app gets no session at all.
    const { callback } = await signIn(t, provider, person('sub-none', 'none@example.com', CLIENT_ID));
    expect(callback.statusCode).toBe(403);
  });

  it('lets editors change price lists and templates, and only administrators the settings and company details', async () => {
    const a = list(data.settings, 'Window cleaning');
    expect((await viewer.put(`/api/priceLists/${a.id}`, { data: a, version: 0 })).statusCode).toBe(403);
    expect((await viewer.put('/api/templates/own', { data: template('own'), version: 0 })).statusCode).toBe(403);
    const created = await editor.put(`/api/priceLists/${a.id}`, { data: a, version: 0 });
    expect(created.statusCode, created.body).toBe(200);
    expect(created.json()).toEqual({ data: a, version: 1 });
    expect((await editor.put('/api/templates/own', { data: template('own'), version: 0 })).json().version).toBe(1);
    expect((await viewer.delete(`/api/priceLists/${a.id}`)).statusCode).toBe(403);

    const settings = { ...data.settings, defaultCurrency: 'SEK' };
    const company: Company = { ...data.company, name: 'Company Ltd' };
    expect((await editor.put('/api/settings/default', { data: settings, version: 1 })).statusCode).toBe(403);
    expect((await editor.put('/api/company/default', { data: company, version: 1 })).statusCode).toBe(403);
    expect((await admin.put('/api/settings/default', { data: settings, version: 1 })).json()).toEqual({ data: settings, version: 2 });
    expect((await admin.put('/api/company/default', { data: company, version: 1 })).json()).toEqual({ data: company, version: 2 });
    expect((await admin.put('/api/company/other', { data: company, version: 0 })).statusCode).toBe(404);

    const after = (await viewer.get('/api/data')).json() as SharedData;
    expect(after.priceLists).toEqual([a]);
    expect(after.templates).toEqual([template('own')]);
    expect(after.settings.defaultCurrency).toBe('SEK');
    expect(after.company.name).toBe('Company Ltd');
    expect(after.versions).toEqual({ settings: 2, company: 2, templates: { own: 1 }, priceLists: { [a.id]: 1 } });

    expect((await editor.delete(`/api/priceLists/${a.id}`)).statusCode).toBe(204);
    expect((await editor.delete('/api/templates/own')).statusCode).toBe(204);
    expect((await editor.delete('/api/templates/own')).statusCode).toBe(204);
    expect((await admin.delete('/api/settings/default')).statusCode).toBe(405);
    expect(((await viewer.get('/api/data')).json() as SharedData).priceLists).toEqual([]);
  });

  it('validates every write like the backup import: bad data 400, unknown fields dropped', async () => {
    const a = list(data.settings, 'Valid');
    const withExtra = { ...a, secret: 'x', categories: [{ ...a.categories[0]!, extra: 1, rows: [{ ...a.categories[0]!.rows[0]!, script: '<b>' }] }] };
    const stored = await editor.put(`/api/priceLists/${a.id}`, { data: withExtra, version: 0 });
    expect(stored.statusCode).toBe(200);
    expect(stored.json().data).toEqual(a);
    expect(((await viewer.get('/api/data')).json() as SharedData).priceLists[0]).toEqual(a);

    const bad = async (url: string, value: unknown, client = editor) => {
      const res = await client.put(url, { data: value, version: 0 });
      expect(res.statusCode, `${url}: ${res.body}`).toBe(400);
      return res.json() as { error: string; path?: string };
    };
    const b = list(data.settings, 'Bad');
    expect(await bad(`/api/priceLists/${b.id}`, { ...b, name: 'x'.repeat(201) })).toMatchObject({ error: 'invalid', path: 'priceList.name' });
    expect(await bad(`/api/priceLists/${b.id}`, { ...b, currency: 'XYZ' })).toMatchObject({ path: 'priceList.currency' });
    expect(
      await bad(`/api/priceLists/${b.id}`, { ...b, categories: [{ ...b.categories[0]!, rows: [{ ...b.categories[0]!.rows[0]!, price: -1 }] }] }),
    ).toMatchObject({ path: 'priceList.categories[0].rows[0].price' });
    expect(
      await bad(`/api/priceLists/${b.id}`, { ...b, categories: [{ ...b.categories[0]!, rows: [{ ...b.categories[0]!.rows[0]!, vatRateId: 'unknown' }] }] }),
    ).toMatchObject({ path: 'priceList.categories[0].rows[0].vatRateId' });
    expect(await bad('/api/priceLists/other-id', b)).toMatchObject({ path: 'priceLists.id' });
    expect(await bad('/api/templates/builtin-classic', { ...template('builtin-classic') })).toMatchObject({ path: 'template.id' });
    expect(await bad('/api/templates/own', { ...template('own'), accentColor: 'red' })).toMatchObject({ path: 'template.accentColor' });
    expect(await bad('/api/settings/default', { ...data.settings, vatRates: [] }, admin)).toMatchObject({ path: 'settings.vatRates' });
    expect(await bad('/api/company/default', { ...data.company, logo: { type: 'image/png', data: bytesToBase64(new TextEncoder().encode('<svg/>')), width: 1, height: 1 } }, admin)).toMatchObject({
      path: 'company.logo',
    });
    expect((await editor.put(`/api/priceLists/${b.id}`, { data: b, version: -1 })).statusCode).toBe(400);
    expect((await editor.put(`/api/priceLists/${b.id}`, { version: 0 })).statusCode).toBe(400);
    expect((await editor.put('/api/unknown/x', { data: b, version: 0 })).statusCode).toBe(404);
    expect((await editor.put(`/api/priceLists/${'x'.repeat(65)}`, { data: b, version: 0 })).statusCode).toBe(404);

    // A template that does not exist becomes the default template, as in a backup.
    const c = list(data.settings, 'Unknown template', { templateId: 'gone' });
    expect((await editor.put(`/api/priceLists/${c.id}`, { data: c, version: 0 })).json().data.templateId).toBe('builtin-classic');
    // A logo is checked like an uploaded file.
    const logo = { type: 'image/png', data: bytesToBase64(new Uint8Array(logoPng)), width: 360, height: 360 };
    expect((await admin.put('/api/company/default', { data: { ...data.company, logo }, version: 1 })).statusCode).toBe(200);
  });

  it('refuses to remove a VAT rate that a price list uses', async () => {
    const a = list(data.settings, 'Uses the default rate');
    await editor.put(`/api/priceLists/${a.id}`, { data: a, version: 0 });
    const vatRates = data.settings.vatRates.filter((r) => r.id !== data.settings.defaultVatRateId);
    const res = await admin.put('/api/settings/default', { data: { ...data.settings, vatRates, defaultVatRateId: vatRates[0]!.id }, version: 1 });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'vat_rate_in_use', path: 'settings.vatRates' });
  });

  it('refuses a change to an older version with 409 and the current record', async () => {
    const a = list(data.settings, 'Shared');
    await editor.put(`/api/priceLists/${a.id}`, { data: a, version: 0 });
    const mine = { ...a, title: 'Mine' };
    const theirs = { ...a, title: 'Theirs' };
    expect((await admin.put(`/api/priceLists/${a.id}`, { data: theirs, version: 1 })).json().version).toBe(2);
    const conflict = await editor.put(`/api/priceLists/${a.id}`, { data: mine, version: 1 });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toEqual({ error: 'conflict', message: 'Someone else has changed this', current: { data: theirs, version: 2 } });
    // A new record with the id of an existing one, and a change to a record that has been deleted.
    expect((await editor.put(`/api/priceLists/${a.id}`, { data: mine, version: 0 })).statusCode).toBe(409);
    await admin.delete(`/api/priceLists/${a.id}`);
    const gone = await editor.put(`/api/priceLists/${a.id}`, { data: mine, version: 2 });
    expect(gone.statusCode).toBe(409);
    expect(gone.json().current).toBeNull();
    // Settings too.
    expect((await admin.put('/api/settings/default', { data: data.settings, version: 1 })).statusCode).toBe(200);
    expect((await admin.put('/api/settings/default', { data: data.settings, version: 1 })).statusCode).toBe(409);
  });

  it('keeps the default template for administrators to delete', async () => {
    await editor.put('/api/templates/own', { data: template('own'), version: 0 });
    await admin.put('/api/settings/default', { data: { ...data.settings, defaultTemplateId: 'own' }, version: 1 });
    expect((await editor.delete('/api/templates/own')).statusCode).toBe(403);
    expect((await admin.delete('/api/templates/own')).statusCode).toBe(204);
  });

  it('limits the number of price lists', async () => {
    const insert = t.db.prepare("INSERT INTO records (kind, id, data, version, created_at, updated_at) VALUES ('priceLists', ?, '{}', 1, 'x', 'x')");
    for (let i = 0; i < 500; i += 1) insert.run(`l${i}`);
    const a = list(data.settings, 'One too many');
    const res = await editor.put(`/api/priceLists/${a.id}`, { data: a, version: 0 });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('limit');
  });
});

describe('backups', () => {
  let t: TestApp;
  let admin: Client;
  let editor: Client;
  let viewer: Client;

  beforeEach(async () => {
    t = await makeApp(serverConfig(provider));
    admin = await as(t, provider, 'admin');
    editor = await as(t, provider, 'editor');
    viewer = await as(t, provider, 'viewer');
  });

  async function fill(): Promise<SharedData> {
    const data = (await admin.get('/api/data')).json() as SharedData;
    const logo = { type: 'image/png', data: bytesToBase64(new Uint8Array(logoPng)), width: 360, height: 360 };
    await admin.put('/api/company/default', { data: { ...data.company, name: 'Company Ltd', logo }, version: 1 });
    await editor.put('/api/templates/own', { data: template('own'), version: 0 });
    await admin.put('/api/settings/default', { data: { ...data.settings, defaultTemplateId: 'own', defaultCurrency: 'NOK' }, version: 1 });
    for (const name of ['First', 'Second list']) {
      const l = list(data.settings, name, { templateId: 'own' });
      await editor.put(`/api/priceLists/${l.id}`, { data: l, version: 0 });
    }
    return (await admin.get('/api/data')).json() as SharedData;
  }

  it('exports the backup file for every role', async () => {
    const data = await fill();
    const res = await viewer.get('/api/backup');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toBe('attachment; filename="price-lists-backup-2026-12-07.json"');
    const backup = res.json();
    expect(backup).toMatchObject({ format: 'price-list-builder-backup', version: 1, settings: { ...data.settings, language: 'en' }, company: data.company });
    expect(backup.priceLists).toEqual(data.priceLists);
    viewer.lang = 'fi';
    expect((await viewer.get('/api/backup')).json().settings.language).toBe('fi');
  });

  it('round-trips: export, import into an empty database, export again', async () => {
    await fill();
    const exported = (await admin.get('/api/backup')).body;

    const empty = await makeApp(serverConfig(provider));
    const otherAdmin = await as(empty, provider, 'admin');
    const imported = await otherAdmin.post('/api/backup', exported);
    expect(imported.statusCode, imported.body).toBe(200);
    expect(imported.json().versions.priceLists).toEqual(Object.fromEntries(JSON.parse(exported).priceLists.map((l: PriceList) => [l.id, 1])));
    const again = (await otherAdmin.get('/api/backup')).json();
    const { exportedAt: _a, ...first } = JSON.parse(exported);
    const { exportedAt: _b, ...second } = again;
    expect(second).toEqual(first);
  });

  it('lets only administrators import, and replaces everything in one step', async () => {
    const data = await fill();
    const backup = JSON.stringify(createBackup({ settings: { ...data.settings, language: 'fi' }, company: data.company, templates: [], priceLists: [list(data.settings, 'Only')] }));
    expect((await viewer.post('/api/backup', backup)).statusCode).toBe(403);
    expect((await editor.post('/api/backup', backup)).statusCode).toBe(403);
    const res = await admin.post('/api/backup', backup);
    expect(res.statusCode, res.body).toBe(200);
    const after = res.json() as SharedData;
    expect(after.priceLists.map((l) => l.name)).toEqual(['Only']);
    expect(after.templates).toEqual([]);
    // Records that existed before get a higher version, so that stale copies cannot overwrite them.
    expect(after.versions.settings).toBe(data.versions.settings + 1);
    expect(after.settings.defaultTemplateId).toBe('builtin-classic');
    expect(after.settings).not.toHaveProperty('language');
  });

  it('refuses an invalid backup and changes nothing', async () => {
    const data = await fill();
    const backup = JSON.parse((await admin.get('/api/backup')).body);
    backup.priceLists[1].categories[0].rows[0].price = 'free';
    const res = await admin.post('/api/backup', JSON.stringify(backup));
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'invalid', path: 'priceLists[1].categories[0].rows[0].price' });
    expect((await admin.post('/api/backup', '{"format":"something-else"}')).json().error).toBe('notBackup');
    expect((await admin.post('/api/backup', '[not json')).statusCode).toBe(400);
    expect((await admin.get('/api/data')).json()).toEqual(data);
  });
});

describe('the web client and security headers', () => {
  it('serves the built client with the policy of nginx.conf', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plb-client-'));
    try {
      writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
      mkdirSync(join(dir, 'assets'));
      writeFileSync(join(dir, 'assets', 'index-abc123.js'), 'console.log(1)');
      writeFileSync(join(dir, 'sw.js'), 'self.skipWaiting()');
      writeFileSync(join(dir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
      // The build's own answer for static hosts (public/api/config).
      mkdirSync(join(dir, 'api'));
      writeFileSync(join(dir, 'api', 'config'), '{"mode":"local"}\n');
      const nginx = readFileSync(new URL('../../nginx.conf', import.meta.url), 'utf8');
      const nginxPolicy = /add_header Content-Security-Policy "([^"]+)"/.exec(nginx)![1];

      for (const config of [{ ...loadConfig({ NODE_ENV: 'test' }), clientDir: dir }, { ...serverConfig(provider), clientDir: dir }]) {
        const t = await makeApp(config);
        const index = await t.app.inject({ method: 'GET', url: '/' });
        expect(index.statusCode).toBe(200);
        expect(index.body).toContain('<div id="root">');
        expect(index.headers['content-security-policy']).toBe(nginxPolicy);
        expect(index.headers).toMatchObject({
          'x-content-type-options': 'nosniff',
          'x-frame-options': 'DENY',
          'referrer-policy': 'no-referrer',
          'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
          'cross-origin-opener-policy': 'same-origin',
          'cache-control': 'no-cache',
        });
        expect((await t.app.inject({ method: 'GET', url: '/index.html' })).headers['cache-control']).toBe('no-cache');
        // The service worker (offline use): the browser asks for a new version on every visit.
        const worker = await t.app.inject({ method: 'GET', url: '/sw.js' });
        expect(worker.headers).toMatchObject({ 'cache-control': 'no-cache', 'content-security-policy': nginxPolicy });
        expect(worker.headers['content-type']).toMatch(/javascript/);
        const asset = await t.app.inject({ method: 'GET', url: '/assets/index-abc123.js' });
        expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(asset.headers['content-security-policy']).toBe(nginxPolicy);
        expect((await t.app.inject({ method: 'GET', url: '/favicon.svg' })).statusCode).toBe(200);
        // The server answers the mode check itself, not with the build's file for static hosts.
        const mode = (await t.app.inject({ method: 'GET', url: '/api/config' })).json();
        expect(mode.mode).toBe(config.oidc ? 'server' : 'local');
        for (const url of ['/missing', '/lists/abc', '/assets/missing.js']) {
          const missing = await t.app.inject({ method: 'GET', url });
          expect(missing.statusCode, url).toBe(404);
          expect(missing.headers['content-security-policy']).toBe(nginxPolicy);
        }
        await t.app.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
