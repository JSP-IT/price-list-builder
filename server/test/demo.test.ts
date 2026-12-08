import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TEMPLATE_ID, newPriceList } from '../../src/domain/defaults.ts';
import type { PriceList, SharedSettings } from '../../src/domain/types.ts';
import { validatePriceList, validateTemplate } from '../../src/io/backup.ts';
import { loadConfig } from '../src/config.ts';
import type { SharedData } from '../src/services/records.ts';
import { as, CLIENT_ID, makeApp, serverConfig, signIn, type TestApp } from './helpers.ts';
import { person, startProvider, type FakeProvider } from './oidc-provider.ts';

let provider: FakeProvider;
beforeAll(async () => {
  provider = await startProvider();
});
afterAll(async () => {
  await provider.close();
});

const TODAY = '2026-12-07';
const NOW = new Date(`${TODAY}T11:00:00`);
const ADMIN = person('sub-admin', 'admin@example.com', CLIENT_ID, 'admin');

/** A request of the suite: a bearer token, no session cookie and no CSRF header. */
const call = (t: TestApp, method: 'GET' | 'POST' | 'DELETE', url: string, token?: string, lang = 'en') =>
  t.app.inject({ method, url, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'accept-language': lang } });

const count = (t: TestApp, sql: string) => (t.db.prepare(sql).get() as { n: number }).n;

function realList(settings: SharedSettings, name: string): PriceList {
  const l = newPriceList({ ...settings, language: 'en' }, name, 'en');
  return { ...l, categories: [{ id: 'cat', name: 'Cleaning', description: '', rows: [{ id: 'row', name: 'Window', description: '', unit: 'pcs', price: 1250, vatRateId: settings.defaultVatRateId, fromPrice: false }] }] };
}

describe('suite demo data: access', () => {
  it('answers 404 without single sign-on', async () => {
    const plain = await makeApp({ ...loadConfig({ NODE_ENV: 'test' }), clientDir: null });
    for (const method of ['GET', 'POST', 'DELETE'] as const) expect((await call(plain, method, '/api/suite/demo', 'x')).statusCode, method).toBe(404);
  });

  it('needs a valid token, a role to look and the admin role to add or remove', async () => {
    const t = await makeApp(serverConfig(provider), NOW);
    for (const method of ['GET', 'POST', 'DELETE'] as const) {
      const res = await call(t, method, '/api/suite/demo');
      expect(res.statusCode, method).toBe(401);
      expect(res.headers['www-authenticate']).toBe('Bearer');
      expect(res.headers['cache-control']).toBe('no-store');
      expect((await call(t, method, '/api/suite/demo', 'not.a.token')).statusCode, method).toBe(401);
      expect((await call(t, method, '/api/suite/demo', await provider.sign(person('sub-x', 'x@example.com', CLIENT_ID)))).statusCode, method).toBe(403);
    }
    for (const role of ['viewer', 'editor']) {
      const token = await provider.sign(person(`sub-${role}`, `${role}@example.com`, CLIENT_ID, role));
      const look = await call(t, 'GET', '/api/suite/demo', token);
      expect(look.statusCode, role).toBe(200);
      expect(look.json()).toEqual({ contract: 1, app: 'price-list-builder', demo: { present: false, items: 0 } });
      expect((await call(t, 'POST', '/api/suite/demo', token)).statusCode, role).toBe(403);
      expect((await call(t, 'DELETE', '/api/suite/demo', token)).statusCode, role).toBe(403);
    }
    expect(count(t, "SELECT COUNT(*) AS n FROM records WHERE kind = 'priceLists'")).toBe(0);

    // A deactivated administrator is refused.
    const admin = await provider.sign(ADMIN);
    expect((await call(t, 'GET', '/api/suite/demo', admin)).statusCode).toBe(200);
    t.db.prepare("UPDATE users SET disabled = 1 WHERE email = 'admin@example.com'").run();
    expect((await call(t, 'POST', '/api/suite/demo', admin)).statusCode).toBe(403);
  });

  it('refuses an invalid time zone and ignores a body', async () => {
    const t = await makeApp(serverConfig(provider), NOW);
    const admin = await provider.sign(ADMIN);
    for (const tz of ['Mars/Olympus_Mons', '', '%2B02:00']) {
      const res = await call(t, 'POST', `/api/suite/demo?tz=${tz}`, admin);
      expect(res.statusCode, tz).toBe(400);
      expect(res.json().error).toBe('validation');
    }
    expect(count(t, 'SELECT COUNT(*) AS n FROM records WHERE demo = 1')).toBe(0);
    const withBody = await t.app.inject({
      method: 'POST',
      url: '/api/suite/demo',
      headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      payload: '',
    });
    expect(withBody.statusCode, withBody.body).toBe(200);
    const json = await t.app.inject({ method: 'DELETE', url: '/api/suite/demo', headers: { authorization: `Bearer ${admin}` }, payload: { any: 'thing' } });
    expect(json.statusCode, json.body).toBe(200);
  });
});

describe('suite demo data', () => {
  it('adds marked example data that fills the summary and today\'s feed, for the caller too, quickly', async () => {
    const t = await makeApp(serverConfig(provider), NOW);
    const admin = await provider.sign(ADMIN);
    const started = performance.now();
    const res = await call(t, 'POST', '/api/suite/demo?tz=Europe/Helsinki', admin);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    // 13 price lists, 3 templates, 3 example people, and the settings and company details that were still default.
    expect(res.json()).toEqual({ contract: 1, app: 'price-list-builder', demo: { present: true, items: 21 } });
    expect((await call(t, 'GET', '/api/suite/demo', admin)).json().demo).toEqual({ present: true, items: 21 });

    // Every record is marked; the caller is linked like at sign-in and is not demo data.
    expect(t.db.prepare('SELECT kind, COUNT(*) AS n FROM records WHERE demo = 1 GROUP BY kind ORDER BY kind').all()).toEqual([
      { kind: 'company', n: 1 },
      { kind: 'priceLists', n: 13 },
      { kind: 'settings', n: 1 },
      { kind: 'templates', n: 3 },
    ]);
    expect(count(t, 'SELECT COUNT(*) AS n FROM records WHERE demo = 0')).toBe(0);
    const me = t.db.prepare("SELECT id, demo, disabled, oidc_subject FROM users WHERE email = 'admin@example.com'").get() as { id: number; demo: number; disabled: number; oidc_subject: string };
    expect(me).toMatchObject({ demo: 0, disabled: 0, oidc_subject: 'sub-admin' });
    const people = t.db.prepare('SELECT name, email, oidc_subject, disabled FROM users WHERE demo = 1 ORDER BY name').all();
    expect(people).toEqual([
      { name: 'Anna Korhonen', email: 'anna.korhonen@demo.invalid', oidc_subject: null, disabled: 1 },
      { name: 'Juha Nieminen', email: 'juha.nieminen@demo.invalid', oidc_subject: null, disabled: 1 },
      { name: 'Maija Virtanen', email: 'maija.virtanen@demo.invalid', oidc_subject: null, disabled: 1 },
    ]);

    // The data is valid app data, as the web page loads it.
    const editor = await as(t, provider, 'editor');
    const data = (await editor.get('/api/data')).json() as SharedData;
    expect(data.company.name).toBe('Example Ltd');
    expect(data.templates.map((x) => x.name).sort()).toEqual(['Business customers', 'Campaigns', 'Example Ltd – house style']);
    for (const tpl of data.templates) validateTemplate(tpl);
    expect(data.settings.defaultTemplateId).toBe(data.templates.find((x) => x.name === 'Example Ltd – house style')!.id);
    expect(data.priceLists).toHaveLength(13);
    for (const l of data.priceLists) expect(validatePriceList(l, data.settings, data.templates.map((x) => x.id))).toEqual(l);
    expect(data.priceLists.map((l) => l.name)).toEqual(expect.arrayContaining(['Cleaning services 2027', 'Cleaning services 2026', 'Office cleaning for businesses', 'Ventilation duct cleaning (draft)']));
    // Creation and change times: some long ago, some earlier today, none in the future.
    const rows = t.db.prepare("SELECT created_at, updated_at, created_by, updated_by, version FROM records WHERE kind = 'priceLists'").all() as {
      created_at: string;
      updated_at: string;
      created_by: number;
      updated_by: number;
      version: number;
    }[];
    for (const r of rows) {
      expect(r.created_at <= r.updated_at).toBe(true);
      expect(r.updated_at <= NOW.toISOString()).toBe(true);
    }
    expect(rows.filter((r) => r.created_by === me.id).length).toBeGreaterThanOrEqual(3);
    expect(rows.filter((r) => r.updated_by === me.id && r.version > 1).length).toBeGreaterThanOrEqual(3);
    expect(rows.filter((r) => r.updated_at < new Date(NOW.getTime() - 30 * 86_400_000).toISOString()).length).toBeGreaterThan(0);

    // Every summary number is non-zero, and the list without rows is a warning.
    const summary = (await call(t, 'GET', '/api/suite/summary', admin)).json().items as { id: string; value: number; tone: string }[];
    expect(summary.map((i) => [i.id, i.value, i.tone])).toEqual([
      ['price_lists', 13, 'neutral'],
      ['changed_recently', 9, 'neutral'],
      ['without_rows', 1, 'warning'],
    ]);

    // Today's feed: lists created and changed earlier today, by the caller and by example people.
    const feed = (await call(t, 'GET', `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, admin)).json().items as { kind: string; time: string; title: string; detail: string }[];
    expect(feed.map((i) => [i.time, i.title, i.detail])).toEqual([
      ['2026-12-07T07:45:00+02:00', 'Price list created: Spring window cleaning campaign 2027', 'Created by Test sub-admin'],
      ['2026-12-07T08:10:00+02:00', 'Price list changed: Cleaning services 2027', 'Changed by Test sub-admin'],
      ['2026-12-07T09:20:00+02:00', 'Price list changed: Move-out cleaning packages', 'Changed by Maija Virtanen'],
      ['2026-12-07T10:30:00+02:00', 'Price list created: Ventilation duct cleaning (draft)', 'Created by Juha Nieminen'],
    ]);
    expect(feed.every((i) => i.kind === 'activity')).toBe(true);
  });

  it('keeps everything earlier today when the day has only just begun, in the requested time zone', async () => {
    // 09:00 in Helsinki is 02:00 in New York: today's changes there happened between midnight and 02:00.
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T09:00:00`));
    const admin = await provider.sign(ADMIN);
    expect((await call(t, 'POST', '/api/suite/demo?tz=America/New_York', admin)).statusCode).toBe(200);
    const feed = (await call(t, 'GET', `/api/suite/feed?date=${TODAY}&tz=America/New_York`, admin)).json().items as { time: string }[];
    expect(feed).toHaveLength(4);
    for (const i of feed) expect(i.time >= '2026-12-07T00:00:00-05:00' && i.time <= '2026-12-07T02:00:00-05:00').toBe(true);
    expect(count(t, `SELECT COUNT(*) AS n FROM records WHERE updated_at > '${new Date(`${TODAY}T09:00:00`).toISOString()}'`)).toBe(0);
  });

  it('is in Finnish for Accept-Language fi', async () => {
    const t = await makeApp(serverConfig(provider), NOW);
    const admin = await provider.sign(ADMIN);
    expect((await call(t, 'POST', '/api/suite/demo', admin, 'fi')).statusCode).toBe(200);
    const data = (await (await as(t, provider, 'viewer')).get('/api/data')).json() as SharedData;
    expect(data.company.name).toBe('Esimerkki Oy');
    expect(data.settings.vatRates[0]!.label).toBe('Yleinen verokanta');
    expect(data.priceLists.map((l) => l.name)).toEqual(expect.arrayContaining(['Siivouspalvelut 2027', 'Toimistosiivous yrityksille', 'Muuttosiivouspaketit']));
    expect(data.templates.map((x) => x.name)).toContain('Kampanjat');
    const feed = (await call(t, 'GET', `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, admin, 'fi')).json().items as { title: string; detail: string }[];
    expect(feed[0]).toMatchObject({ title: 'Hinnasto luotu: Ikkunanpesukampanja kevät 2027', detail: 'Luoja: Test sub-admin' });
  });

  it('replaces earlier demo data when added again', async () => {
    const t = await makeApp(serverConfig(provider), NOW);
    const admin = await provider.sign(ADMIN);
    await call(t, 'POST', '/api/suite/demo', admin);
    const first = (t.db.prepare('SELECT id FROM records WHERE demo = 1 AND kind = ?').all('priceLists') as { id: string }[]).map((r) => r.id);
    t.clock.now = new Date(`${TODAY}T12:00:00`);
    const again = await call(t, 'POST', '/api/suite/demo', admin, 'fi');
    expect(again.json().demo).toEqual({ present: true, items: 21 });
    expect(count(t, "SELECT COUNT(*) AS n FROM records WHERE kind = 'priceLists'")).toBe(13);
    expect(count(t, "SELECT COUNT(*) AS n FROM records WHERE kind = 'templates'")).toBe(3);
    expect(count(t, 'SELECT COUNT(*) AS n FROM users WHERE demo = 1')).toBe(3);
    const ids = t.db.prepare('SELECT id FROM records WHERE kind = ? AND id IN (SELECT value FROM json_each(?))').all('priceLists', JSON.stringify(first));
    expect(ids).toEqual([]);
    // The settings and company details were filled in by the first set; the second one fills them in again.
    expect(JSON.parse((t.db.prepare("SELECT data FROM records WHERE kind = 'company'").get() as { data: string }).data).name).toBe('Esimerkki Oy');
  });

  it('removes only the demo data, and real data that used it keeps working', async () => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T08:00:00`));
    const editor = await as(t, provider, 'editor');
    const before = (await editor.get('/api/data')).json() as SharedData;
    const own = realList(before.settings, 'Our own list');
    expect((await editor.put(`/api/priceLists/${own.id}`, { data: own, version: 0 })).statusCode).toBe(200);
    const settingsBefore = t.db.prepare("SELECT data FROM records WHERE kind = 'settings'").get() as { data: string };
    const companyBefore = t.db.prepare("SELECT data FROM records WHERE kind = 'company'").get() as { data: string };

    const admin = await provider.sign(ADMIN);
    t.clock.now = NOW;
    await call(t, 'POST', '/api/suite/demo', admin);

    // While the demo data is there, an editor makes a new list (it gets the demo's default template) and changes a
    // demo list (which stays demo data).
    const during = (await editor.get('/api/data')).json() as SharedData;
    const demoTemplate = during.settings.defaultTemplateId;
    expect(during.templates.map((x) => x.id)).toContain(demoTemplate);
    const usesDemo = { ...realList(during.settings, 'Made during the demo'), templateId: demoTemplate };
    expect((await editor.put(`/api/priceLists/${usesDemo.id}`, { data: usesDemo, version: 0 })).statusCode).toBe(200);
    const demoList = during.priceLists.find((l) => l.id !== own.id && l.id !== usesDemo.id)!;
    expect((await editor.put(`/api/priceLists/${demoList.id}`, { data: { ...demoList, title: 'Edited' }, version: during.versions.priceLists[demoList.id] })).statusCode).toBe(200);

    t.clock.now = new Date(`${TODAY}T11:30:00`);
    const removed = await call(t, 'DELETE', '/api/suite/demo', admin);
    expect(removed.statusCode, removed.body).toBe(200);
    expect(removed.json()).toEqual({ contract: 1, app: 'price-list-builder', demo: { present: false, items: 0 } });
    expect(count(t, 'SELECT COUNT(*) AS n FROM records WHERE demo = 1') + count(t, 'SELECT COUNT(*) AS n FROM users WHERE demo = 1')).toBe(0);
    expect(count(t, "SELECT COUNT(*) AS n FROM users WHERE email LIKE '%@demo.invalid'")).toBe(0);
    expect(count(t, "SELECT COUNT(*) AS n FROM records WHERE kind = 'templates'")).toBe(0);

    const after = (await editor.get('/api/data')).json() as SharedData;
    expect(after.priceLists.map((l) => l.name).sort()).toEqual(['Made during the demo', 'Our own list']);
    // The list that used a demo template uses the default template now, like after deleting the template in the app.
    const switched = after.priceLists.find((l) => l.id === usesDemo.id)!;
    expect(switched.templateId).toBe(DEFAULT_TEMPLATE_ID);
    expect(after.versions.priceLists[usesDemo.id]).toBe(2);
    expect(after.priceLists.find((l) => l.id === own.id)).toEqual(own);
    // Settings and company details are as before, with a higher version so that stale copies cannot overwrite them.
    expect(after.settings).toEqual(JSON.parse(settingsBefore.data));
    expect(after.company).toEqual(JSON.parse(companyBefore.data));
    expect(after.versions.settings).toBe(3);
    expect(after.versions.company).toBe(3);
    expect(t.db.prepare("SELECT created_by FROM records WHERE kind = 'priceLists' AND id = ?").get(own.id)).toEqual({
      created_by: (t.db.prepare("SELECT id FROM users WHERE email = 'editor@example.com'").get() as { id: number }).id,
    });

    // The numbers count only the real lists again; a second removal changes nothing.
    const summary = (await call(t, 'GET', '/api/suite/summary', admin)).json().items as { value: number }[];
    expect(summary.map((i) => i.value)).toEqual([2, 2, 0]);
    const again = await call(t, 'DELETE', '/api/suite/demo', admin);
    expect(again.json().demo).toEqual({ present: false, items: 0 });
    expect(((await editor.get('/api/data')).json() as SharedData).versions).toEqual(after.versions);
    // The editor goes on working with the versions the app gave.
    expect((await editor.put(`/api/priceLists/${switched.id}`, { data: { ...switched, title: 'Still works' }, version: 2 })).statusCode).toBe(200);
  });

  it('leaves company details and settings that the organisation has set alone', async () => {
    const t = await makeApp(serverConfig(provider), NOW);
    const boss = await as(t, provider, 'admin');
    const data = (await boss.get('/api/data')).json() as SharedData;
    const company = { ...data.company, name: 'Real Company Ltd' };
    const settings = { ...data.settings, defaultCurrency: 'SEK' as const };
    expect((await boss.put('/api/company/default', { data: company, version: 1 })).statusCode).toBe(200);
    expect((await boss.put('/api/settings/default', { data: settings, version: 1 })).statusCode).toBe(200);

    const admin = await provider.sign(ADMIN);
    expect((await call(t, 'POST', '/api/suite/demo', admin)).json().demo).toEqual({ present: true, items: 19 });
    const during = (await boss.get('/api/data')).json() as SharedData;
    expect(during.company).toEqual(company);
    expect(during.settings).toEqual(settings);
    expect(during.versions).toMatchObject({ company: 2, settings: 2 });
    // The demo lists follow the organisation's settings.
    expect(new Set(during.priceLists.map((l) => l.currency))).toEqual(new Set(['SEK']));

    await call(t, 'DELETE', '/api/suite/demo', admin);
    const after = (await boss.get('/api/data')).json() as SharedData;
    expect(after.company).toEqual(company);
    expect(after.settings).toEqual(settings);
    expect(after.versions).toMatchObject({ company: 2, settings: 2 });
  });

  it('keeps demo-filled company details and settings that someone has changed since', async () => {
    const t = await makeApp(serverConfig(provider), NOW);
    const admin = await provider.sign(ADMIN);
    await call(t, 'POST', '/api/suite/demo', admin);
    const boss = await as(t, provider, 'admin');
    const data = (await boss.get('/api/data')).json() as SharedData;
    const company = { ...data.company, phone: '+358 9 000 0000' };
    expect((await boss.put('/api/company/default', { data: company, version: data.versions.company })).statusCode).toBe(200);
    // The settings still point at a demo template; changing the VAT labels makes them the organisation's own.
    const settings = { ...data.settings, vatRates: data.settings.vatRates.map((r) => ({ ...r, label: `${r.label} (own)` })) };
    expect((await boss.put('/api/settings/default', { data: settings, version: data.versions.settings })).statusCode).toBe(200);
    expect((await call(t, 'GET', '/api/suite/demo', admin)).json().demo).toEqual({ present: true, items: 19 });

    await call(t, 'DELETE', '/api/suite/demo', admin);
    const after = (await boss.get('/api/data')).json() as SharedData;
    expect(after.company).toEqual(company);
    // Its own except the default template, which was demo data and goes back to the built-in default.
    expect(after.settings).toEqual({ ...settings, defaultTemplateId: DEFAULT_TEMPLATE_ID });
  });

  it('never lets anyone sign in as an example person or be linked to one', async () => {
    const t = await makeApp(serverConfig(provider), NOW);
    const admin = await provider.sign(ADMIN);
    await call(t, 'POST', '/api/suite/demo', admin);
    const maija = person('sub-maija', 'maija.virtanen@demo.invalid', CLIENT_ID, 'admin');
    const login = await signIn(t, provider, maija);
    expect(login.callback.statusCode).toBe(403);
    expect(login.session).toBeUndefined();
    expect((await call(t, 'GET', '/api/suite/summary', await provider.sign(maija))).statusCode).toBe(403);
    expect((await call(t, 'GET', '/api/suite/feed', await provider.sign({ ...maija, email: 'MAIJA.VIRTANEN@demo.invalid' }))).statusCode).toBe(403);
    expect(t.db.prepare("SELECT oidc_subject, disabled, demo FROM users WHERE email = 'maija.virtanen@demo.invalid'").get()).toEqual({ oidc_subject: null, disabled: 1, demo: 1 });
    expect(count(t, "SELECT COUNT(*) AS n FROM users WHERE oidc_subject = 'sub-maija'")).toBe(0);
  });
});
