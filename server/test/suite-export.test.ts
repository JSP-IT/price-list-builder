// Moving the data to another JSP-IT Business Suite installation: GET /api/suite/export, GET and POST /api/suite/import.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newPriceList } from '../../src/domain/defaults.ts';
import type { Company, PriceList, SharedSettings, Template } from '../../src/domain/types.ts';
import { bytesToBase64 } from '../../src/io/image.ts';
import { loadConfig } from '../src/config.ts';
import type { SharedData } from '../src/services/records.ts';
import { as, CLIENT_ID, makeApp, serverConfig, type TestApp } from './helpers.ts';
import { person, startProvider, type FakeProvider } from './oidc-provider.ts';

let provider: FakeProvider;
beforeAll(async () => {
  provider = await startProvider();
});
afterAll(async () => {
  await provider.close();
});

const NOW = new Date('2026-12-07T11:00:00');
const VERSION = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
const EXPORT_ID = '0f8c2f4e-5a8e-4a7e-9b2a-3d1c5e6f7a8b';
const logoPng = readFileSync(new URL('../../src/assets/sample-logo.png', import.meta.url));

type Ref = string | null;
type Refs = { createdBy: Ref; updatedBy: Ref };
type User = { ref: string; email: string; name: string; active: boolean; prefs: object };
type Doc = {
  contract: number;
  app: string;
  format: string;
  formatVersion: number;
  appVersion: string;
  exportedAt: string;
  users: User[];
  data: {
    format: string;
    version: number;
    settings: SharedSettings & Refs;
    company: Company & Refs;
    templates: (Template & Refs)[];
    priceLists: (PriceList & Refs)[];
  };
  counts: Record<string, number>;
};

const token = (role: string, name = role, email = `${name}@example.com`) => provider.sign(person(`sub-${name}`, email, CLIENT_ID, role));

async function call(t: TestApp, method: 'GET' | 'POST' | 'DELETE', url: string, bearer?: string, body?: unknown) {
  return t.app.inject({
    method,
    url,
    headers: { ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { payload: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
}

async function exportOf(t: TestApp, bearer?: string): Promise<Doc> {
  const res = await call(t, 'GET', '/api/suite/export', bearer ?? (await token('admin')));
  expect(res.statusCode, res.body).toBe(200);
  expect(res.headers['content-type']).toMatch(/^application\/json/);
  expect(res.headers['cache-control']).toBe('no-store');
  return res.json() as Doc;
}

const importBody = (document: unknown, extra: object = {}) => ({ contract: 1, exportId: EXPORT_ID, document, ...extra });

async function importInto(t: TestApp, document: unknown, bearer?: string, extra: object = {}) {
  return call(t, 'POST', '/api/suite/import', bearer ?? (await token('admin')), importBody(document, extra));
}

async function status(t: TestApp) {
  const res = await call(t, 'GET', '/api/suite/import', await token('admin'));
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { contract: number; app: string; empty: boolean; blocking: Record<string, number>; demo: boolean; accepts: unknown; importedFrom: string | null };
}

const rows = (t: TestApp) => t.db.prepare('SELECT kind, id, data, version, demo, demo_original, created_by, updated_by FROM records ORDER BY rowid').all();
const users = (t: TestApp) => t.db.prepare('SELECT id, email, name, role, disabled, demo, oidc_subject FROM users ORDER BY id').all();

const template = (id: string, name: string): Template => ({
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

function list(settings: SharedSettings, name: string, extra: Partial<PriceList> = {}): PriceList {
  const l = newPriceList({ ...settings, language: 'en' }, name, 'en');
  return {
    ...l,
    categories: [
      {
        id: `cat-${name.length}`,
        name: 'Cleaning',
        description: 'Weekly, up to 200 m²',
        rows: [
          { id: 'row-1', name: 'Window', description: '', unit: 'pcs', price: 1250, vatRateId: settings.defaultVatRateId, fromPrice: false },
          { id: 'row-2', name: 'Floor', description: 'Per m²', unit: 'm²', price: 420, vatRateId: settings.vatRates[1]!.id, fromPrice: true },
        ],
      },
    ],
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-02T09:30:00.000Z',
    ...extra,
  };
}

/**
 * An app with every kind of record, made by several people: Maija (admin) sets the VAT rates, the company details with
 * a logo and the default template; Juha (editor) makes templates and price lists and changes one of Maija's. Juha is
 * then deactivated, and Pekka has signed in but made nothing.
 */
async function filled(): Promise<TestApp> {
  const t = await makeApp(serverConfig(provider), NOW);
  const maija = await as(t, provider, 'admin', 'maija');
  const data = (await maija.get('/api/data')).json() as SharedData;
  const ok = async (res: Promise<{ statusCode: number; body: string }>) => {
    const r = await res;
    expect(r.statusCode, r.body).toBe(200);
  };
  const juha = await as(t, provider, 'editor', 'juha');
  await ok(juha.put('/api/templates/house', { data: template('house', 'House style'), version: 0 }));
  const settings: SharedSettings = {
    ...data.settings,
    vatRates: [...data.settings.vatRates, { id: 'special', basisPoints: 1400, label: 'Erikoisverokanta' }],
    defaultCurrency: 'EUR',
    defaultTemplateId: 'house',
  };
  await ok(maija.put('/api/settings/default', { data: settings, version: 1 }));
  const company: Company = {
    name: 'Esimerkki Oy',
    businessId: '1234567-8',
    address: 'Esimerkkikatu 1\n00100 Helsinki',
    phone: '+358 40 123 4567',
    email: 'myynti@example.com',
    website: 'www.example.com',
    logo: { type: 'image/png', data: bytesToBase64(new Uint8Array(logoPng)), width: 360, height: 360 },
  };
  await ok(maija.put('/api/company/default', { data: company, version: 1 }));
  await ok(juha.put('/api/templates/campaign', { data: template('campaign', 'Kampanjat'), version: 0 }));
  const a = list(settings, 'Office cleaning', { id: 'list-a', templateId: 'house' });
  const b = list(settings, 'Ikkunanpesu – kevät', { id: 'list-b', templateId: 'builtin-modern', validFrom: '2027-03-01', validUntil: '2027-05-31', categories: [] });
  const c = list(settings, 'Special', { id: 'list-c', templateId: 'campaign', priceEntry: 'net', priceDisplay: 'both' });
  await ok(maija.put('/api/priceLists/list-a', { data: a, version: 0 }));
  await ok(juha.put('/api/priceLists/list-b', { data: b, version: 0 }));
  await ok(juha.put('/api/priceLists/list-c', { data: c, version: 0 }));
  await ok(juha.put('/api/priceLists/list-a', { data: { ...a, notes: 'Hinnat alv 0 %.', updatedAt: '2026-11-01T10:00:00.000Z' }, version: 1 }));
  await as(t, provider, 'viewer', 'pekka');
  t.db.prepare("UPDATE users SET disabled = 1 WHERE email = 'juha@example.com'").run();
  return t;
}

/** The document with every user ref replaced by the user's email address, and without exportedAt. */
function normalized(doc: Doc) {
  const email = new Map(doc.users.map((u) => [u.ref, u.email]));
  const swap = <T extends Refs>(r: T) => ({ ...r, createdBy: r.createdBy === null ? null : email.get(r.createdBy), updatedBy: r.updatedBy === null ? null : email.get(r.updatedBy) });
  const { exportedAt: _at, users: list, data, ...rest } = doc;
  return {
    ...rest,
    users: list.map(({ ref: _ref, ...u }) => u).sort((a, b) => a.email.localeCompare(b.email)),
    data: { ...data, settings: swap(data.settings), company: swap(data.company), templates: data.templates.map(swap), priceLists: data.priceLists.map(swap) },
  };
}

describe('suite export and import: access', () => {
  it('answers 404 without single sign-on', async () => {
    const plain = await makeApp({ ...loadConfig({ NODE_ENV: 'test' }), clientDir: null });
    for (const [method, url] of [['GET', '/api/suite/export'], ['GET', '/api/suite/import'], ['POST', '/api/suite/import']] as const) {
      expect((await call(plain, method, url, 'x', method === 'POST' ? {} : undefined)).statusCode, `${method} ${url}`).toBe(404);
    }
  });

  it('needs a bearer token of an administrator', async () => {
    const t = await filled();
    for (const [method, url] of [['GET', '/api/suite/export'], ['GET', '/api/suite/import'], ['POST', '/api/suite/import']] as const) {
      const body = method === 'POST' ? importBody({}) : undefined;
      const res = await call(t, method, url, undefined, body);
      expect(res.statusCode, `${method} ${url}`).toBe(401);
      expect(res.headers['www-authenticate']).toBe('Bearer');
      expect((await call(t, method, url, 'not.a.token', body)).statusCode).toBe(401);
      expect((await call(t, method, url, await provider.sign(person('sub-x', 'x@example.com', CLIENT_ID)), body)).statusCode).toBe(403);
      for (const role of ['viewer', 'editor']) {
        const refused = await call(t, method, url, await token(role), body);
        expect(refused.statusCode, `${role} ${method} ${url}`).toBe(403);
        expect(refused.headers['cache-control']).toBe('no-store');
      }
      // The session cookie of an administrator is not enough.
      const admin = await as(t, provider, 'admin', 'maija');
      expect((await admin.request(method, url, body)).statusCode).toBe(401);
    }
  });
});

describe('suite export', () => {
  it('exports all shared data with the users who made it', async () => {
    const t = await filled();
    const doc = await exportOf(t);
    expect(doc).toMatchObject({ contract: 1, app: 'price-list-builder', format: 'price-list-builder-suite-export', formatVersion: 1, appVersion: VERSION });
    expect(doc.exportedAt).toBe(NOW.toISOString());
    const ids = Object.fromEntries((users(t) as { id: number; email: string }[]).map((u) => [u.email, `u${u.id}`]));
    expect(doc.users).toEqual([
      { ref: ids['maija@example.com'], email: 'maija@example.com', name: 'Test sub-maija', active: true, prefs: {} },
      { ref: ids['juha@example.com'], email: 'juha@example.com', name: 'Test sub-juha', active: false, prefs: {} },
      { ref: ids['pekka@example.com'], email: 'pekka@example.com', name: 'Test sub-pekka', active: true, prefs: {} },
      { ref: ids['admin@example.com'], email: 'admin@example.com', name: 'Test sub-admin', active: true, prefs: {} },
    ]);
    const maija = ids['maija@example.com'];
    const juha = ids['juha@example.com'];
    const data = (await (await as(t, provider, 'viewer', 'pekka')).get('/api/data')).json() as SharedData;
    expect(doc.data.format).toBe('price-list-builder-backup');
    expect(doc.data.version).toBe(1);
    // The settings are shared ones: no personal language. Created by nobody (the app), changed by Maija.
    expect(doc.data.settings).toEqual({ ...data.settings, createdBy: null, updatedBy: maija });
    expect(doc.data.settings).not.toHaveProperty('language');
    expect(doc.data.company).toEqual({ ...data.company, createdBy: null, updatedBy: maija });
    expect(doc.data.company.logo).toMatchObject({ type: 'image/png', width: 360, height: 360 });
    expect(doc.data.templates).toEqual(data.templates.map((x) => ({ ...x, createdBy: juha, updatedBy: juha })));
    expect(doc.data.priceLists.map((l) => [l.id, l.createdBy, l.updatedBy])).toEqual([['list-a', maija, juha], ['list-b', juha, juha], ['list-c', juha, juha]]);
    expect(doc.data.priceLists.map(({ createdBy: _c, updatedBy: _u, ...l }) => l)).toEqual(data.priceLists);
    expect(doc.counts).toEqual({ templates: 2, priceLists: 3 });
    // Nothing about sign-in: no subjects, roles or sessions.
    const text = JSON.stringify(doc);
    for (const secret of ['"sub-maija"', 'oidc', 'session', '"role"', '"viewer"', '"editor"', '"admin"']) expect(text).not.toContain(secret);
    // The same data gives the same document.
    t.clock.now = new Date('2026-12-08T10:00:00');
    expect({ ...(await exportOf(t)), exportedAt: doc.exportedAt }).toEqual(doc);
  });

  it('leaves out the demo data, and gives what removing the demo would give', async () => {
    // Default settings and empty company details: the demo fills them in, and the export gives them as they were.
    const t = await makeApp(serverConfig(provider), NOW);
    const maija = await as(t, provider, 'admin', 'maija');
    const data = (await maija.get('/api/data')).json() as SharedData;
    const r1 = await maija.put('/api/templates/own', { data: template('own', 'Own'), version: 0 });
    expect(r1.statusCode, r1.body).toBe(200);
    const r2 = await maija.put('/api/priceLists/list-a', { data: list(data.settings, 'Own list', { id: 'list-a' }), version: 0 });
    expect(r2.statusCode, r2.body).toBe(200);
    const before = await exportOf(t);

    expect((await call(t, 'POST', '/api/suite/demo', await token('admin'))).statusCode).toBe(200);
    expect(t.db.prepare("SELECT COUNT(*) AS n FROM records WHERE demo = 1 AND kind IN ('settings', 'company')").get()).toEqual({ n: 2 });
    expect((t.db.prepare('SELECT COUNT(*) AS n FROM users WHERE demo = 1').get() as { n: number }).n).toBe(3);
    expect(await exportOf(t)).toEqual(before);

    // An own price list that uses a demo template gets the default template, as when the demo is removed.
    const demoTemplate = (t.db.prepare("SELECT id FROM records WHERE kind = 'templates' AND demo = 1 LIMIT 1").get() as { id: string }).id;
    const current = (await maija.get('/api/data')).json() as SharedData;
    expect((await maija.put('/api/priceLists/list-b', { data: list(current.settings, 'Uses a demo template', { id: 'list-b', templateId: demoTemplate }), version: 0 })).statusCode).toBe(200);
    const doc = await exportOf(t);
    expect(doc.data.priceLists.find((l) => l.id === 'list-b')!.templateId).toBe('builtin-classic');
    expect(doc.data.settings).toEqual(before.data.settings);
    expect(doc.data.templates.map((x) => x.id)).toEqual(['own']);
    expect((await call(t, 'DELETE', '/api/suite/demo', await token('admin'))).statusCode).toBe(200);
    const after = await exportOf(t);
    const strip = (d: Doc) => d.data.priceLists.map(({ updatedAt: _u, updatedBy: _b, ...l }) => l);
    expect(strip(after)).toEqual(strip(doc));
    expect({ ...after.data.settings, updatedBy: null }).toEqual({ ...doc.data.settings, updatedBy: null });
    expect({ ...after.data.company, updatedBy: null }).toEqual({ ...doc.data.company, updatedBy: null });
  });
});

describe('suite import', () => {
  it('reports an empty app, and settings or example data do not count', async () => {
    const t = await makeApp(serverConfig(provider), NOW);
    expect(await status(t)).toEqual({
      contract: 1,
      app: 'price-list-builder',
      empty: true,
      blocking: {},
      demo: false,
      accepts: [{ format: 'price-list-builder-suite-export', formatVersions: [1] }],
      importedFrom: null,
    });
    const admin = await as(t, provider, 'admin');
    const data = (await admin.get('/api/data')).json() as SharedData;
    expect((await admin.put('/api/company/default', { data: { ...data.company, name: 'Oma Oy' }, version: 1 })).statusCode).toBe(200);
    expect((await call(t, 'POST', '/api/suite/demo', await token('admin'))).statusCode).toBe(200);
    expect(await status(t)).toMatchObject({ empty: true, blocking: {}, demo: true });

    expect(await status(await filled())).toMatchObject({ empty: false, blocking: { templates: 2, priceLists: 3 }, demo: false });
  });

  it('moves everything to another installation: export, import and export again give the same document', async () => {
    const source = await filled();
    const doc = await exportOf(source);

    const target = await makeApp(serverConfig(provider), NOW);
    // The administrator who runs the import has signed in to the new installation already, with another case.
    const bearer = await token('admin', 'maija', 'Maija@Example.com');
    // Someone else has opened the empty app (default settings), and there is demo data, which fills in the settings.
    const pekka = await as(target, provider, 'editor', 'pekka');
    expect((await pekka.get('/api/data')).statusCode).toBe(200);
    expect((await call(target, 'POST', '/api/suite/demo', bearer)).statusCode).toBe(200);
    const usersBefore = (users(target) as { id: number; demo: number }[]).filter((u) => !u.demo);

    const res = await importInto(target, doc, bearer, { urlRewrites: [{ from: 'https://pricelists.old.example', to: 'https://pricelists.new.example' }] });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    // Maija and Pekka by email; Juha and the source's admin are new.
    expect(res.json()).toEqual({ contract: 1, app: 'price-list-builder', imported: { templates: 2, priceLists: 3 }, users: { matched: 2, created: 2 } });

    // The new users have no sign-in yet and the lowest role; Juha stays deactivated. The demo people are gone.
    const after = users(target) as { id: number; email: string; name: string; role: string; disabled: number; demo: number; oidc_subject: string | null }[];
    expect(after.slice(0, usersBefore.length)).toEqual(usersBefore);
    expect(after.slice(usersBefore.length)).toEqual([
      expect.objectContaining({ email: 'juha@example.com', name: 'Test sub-juha', role: 'viewer', disabled: 1, demo: 0, oidc_subject: null }),
      expect.objectContaining({ email: 'admin@example.com', name: 'Test sub-admin', role: 'viewer', disabled: 0, demo: 0, oidc_subject: null }),
    ]);
    // No demo marks are left, every record has version 1, and the price lists keep their times for the feed.
    const stored = rows(target) as { kind: string; id: string; version: number; demo: number; demo_original: string | null }[];
    expect(stored.map((r) => `${r.kind}:${r.id}`)).toEqual([
      'settings:default',
      'company:default',
      'templates:house',
      'templates:campaign',
      'priceLists:list-a',
      'priceLists:list-b',
      'priceLists:list-c',
    ]);
    expect(stored.every((r) => r.version === 1 && r.demo === 0 && r.demo_original === null)).toBe(true);
    expect(target.db.prepare("SELECT created_at, updated_at FROM records WHERE id = 'list-a'").get()).toEqual({ created_at: '2026-10-01T08:00:00.000Z', updated_at: '2026-11-01T10:00:00.000Z' });

    const again = await exportOf(target, bearer);
    expect(normalized(again)).toEqual(normalized(doc));
    expect(again.data.company.logo).toEqual(doc.data.company.logo);
    expect(await status(target)).toMatchObject({ empty: false, demo: false, importedFrom: EXPORT_ID });

    // The app works as before: the web client reads the data, changes an imported record and adds a new one.
    const web = await as(target, provider, 'editor', 'pekka');
    const data = (await web.get('/api/data')).json() as SharedData;
    expect(data.versions).toEqual({ settings: 1, company: 1, templates: { house: 1, campaign: 1 }, priceLists: { 'list-a': 1, 'list-b': 1, 'list-c': 1 } });
    expect((await web.put('/api/priceLists/list-a', { data: { ...data.priceLists[0]!, name: 'Renamed' }, version: 1 })).json()).toMatchObject({ version: 2 });
    expect((await web.put('/api/priceLists/list-new', { data: list(data.settings, 'New', { id: 'list-new' }), version: 0 })).statusCode).toBe(200);
    // Other apps find the imported rows.
    const catalog = await call(target, 'GET', '/api/suite/catalog?q=window', bearer);
    expect(catalog.statusCode).toBe(200);
    expect((catalog.json() as { items: unknown[] }).items.length).toBeGreaterThan(0);
  });

  it('refuses an app that is not empty, and changes nothing', async () => {
    const doc = await exportOf(await filled());
    const target = await filled();
    const before = rows(target);
    const res = await importInto(target, doc);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'not_empty', blocking: { templates: 2, priceLists: 3 } });
    expect(rows(target)).toEqual(before);
    expect((await status(target)).importedFrom).toBeNull();
  });

  it('refuses an unknown format or a newer version', async () => {
    const doc = await exportOf(await filled());
    const target = await makeApp(serverConfig(provider), NOW);
    for (const bad of [{ ...doc, formatVersion: 2 }, { ...doc, format: 'business-calendar-suite-export' }, { ...doc, data: { ...doc.data, version: 2 } }]) {
      const res = await importInto(target, bad);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'unsupported_format' });
    }
    expect(rows(target)).toEqual([]);
  });

  it('refuses an invalid document and writes nothing', async () => {
    const doc = await exportOf(await filled());
    const target = await makeApp(serverConfig(provider), NOW);
    expect((await call(target, 'POST', '/api/suite/demo', await token('admin'))).statusCode).toBe(200);
    const before = { rows: rows(target), users: users(target) };
    const [a, ...others] = doc.data.priceLists;
    const row = a!.categories[0]!.rows[0]!;
    const withRow = (change: object) => [{ ...a, categories: [{ ...a!.categories[0]!, rows: [{ ...row, ...change }] }] }, ...others];
    const cases: [string, unknown, string][] = [
      ['a broken user ref', { ...doc, data: { ...doc.data, priceLists: [{ ...a, updatedBy: 'u999' }, ...others] } }, 'document.data.priceLists[0].updatedBy'],
      ['a broken settings ref', { ...doc, data: { ...doc.data, settings: { ...doc.data.settings, createdBy: 7 } } }, 'document.data.settings.createdBy'],
      ['a missing VAT rate', { ...doc, data: { ...doc.data, priceLists: withRow({ vatRateId: 'nope' }) } }, 'document.data.priceLists[0].categories[0].rows[0].vatRateId'],
      ['a negative price', { ...doc, data: { ...doc.data, priceLists: withRow({ price: -1 }) } }, 'document.data.priceLists[0].categories[0].rows[0].price'],
      ['a duplicate id', { ...doc, data: { ...doc.data, templates: [...doc.data.templates, doc.data.templates[0]] } }, 'document.data.templates'],
      ['a wrong type', { ...doc, data: { ...doc.data, priceLists: 'none' } }, 'document.data.priceLists'],
      ['a broken logo', { ...doc, data: { ...doc.data, company: { ...doc.data.company, logo: { ...doc.data.company.logo, data: bytesToBase64(new TextEncoder().encode('<svg/>')) } } } }, 'document.data.company.logo'],
      ['no settings', { ...doc, data: { ...doc.data, settings: null } }, 'document.data.settings'],
      ['a built-in template', { ...doc, data: { ...doc.data, templates: [{ ...doc.data.templates[0], id: 'builtin-modern' }] } }, 'document.data.templates'],
      ['a duplicate email', { ...doc, users: [...doc.users, { ...doc.users[0], ref: 'x', email: doc.users[0]!.email.toUpperCase() }] }, 'document.users[4].email'],
      ['a user without email', { ...doc, users: [{ ...doc.users[0], email: 'nobody' }, ...doc.users.slice(1)] }, 'document.users[0].email'],
      ['missing users', { ...doc, users: undefined }, 'document.users'],
      ['missing data', { ...doc, data: null }, 'document.data'],
    ];
    for (const [name, document, detail] of cases) {
      const res = await importInto(target, document);
      expect(res.statusCode, name).toBe(400);
      expect(res.json(), name).toEqual({ error: 'invalid_document', detail });
    }
    const envelope: [string, unknown, string][] = [
      ['no exportId', { contract: 1, document: doc }, 'exportId'],
      ['another contract', importBody(doc, { contract: 2 }), 'contract'],
      ['bad url rewrites', importBody(doc, { urlRewrites: [{ from: 'javascript:x', to: 'https://x' }] }), 'urlRewrites[0].from'],
      ['no document', { contract: 1, exportId: 'x' }, 'document'],
    ];
    for (const [name, body, detail] of envelope) {
      const res = await call(target, 'POST', '/api/suite/import', await token('admin'), body);
      expect(res.statusCode, name).toBe(400);
      expect(res.json(), name).toEqual({ error: 'invalid_document', detail });
    }
    expect((await call(target, 'POST', '/api/suite/import', await token('admin'), '{not json')).statusCode).toBe(400);
    expect({ rows: rows(target), users: users(target) }).toEqual(before);
    expect(await status(target)).toMatchObject({ demo: true, importedFrom: null });
  });

  it('takes a large document', async () => {
    const doc = await exportOf(await filled());
    const [a] = doc.data.priceLists;
    const rowsOf = (i: number) => Array.from({ length: 1000 }, (_, j) => ({ ...a!.categories[0]!.rows[0]!, id: `r${i}-${j}`, description: 'x'.repeat(1000) }));
    const priceLists = Array.from({ length: 25 }, (_, i) => ({ ...a!, id: `big-${i}`, categories: [{ ...a!.categories[0]!, rows: rowsOf(i) }] }));
    const big = { ...doc, data: { ...doc.data, priceLists } };
    expect(JSON.stringify(big).length).toBeGreaterThan(25 * 1024 * 1024);
    const target = await makeApp(serverConfig(provider), NOW);
    const res = await importInto(target, big);
    expect(res.statusCode, res.body.slice(0, 200)).toBe(200);
    expect(res.json().imported.priceLists).toBe(25);
    expect((await exportOf(target)).data.priceLists).toHaveLength(25);
  });
});
