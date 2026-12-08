import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newPriceList } from '../../src/domain/defaults.ts';
import type { PriceList, SharedSettings } from '../../src/domain/types.ts';
import { loadConfig } from '../src/config.ts';
import type { SharedData } from '../src/services/records.ts';
import { as, CLIENT_ID, makeApp, PUBLIC_URL, serverConfig, type TestApp } from './helpers.ts';
import { person, startProvider, type FakeProvider } from './oidc-provider.ts';

let provider: FakeProvider;
beforeAll(async () => {
  provider = await startProvider();
});
afterAll(async () => {
  await provider.close();
});

const TODAY = '2026-12-07';

function list(settings: SharedSettings, name: string, rows = 1): PriceList {
  const l = newPriceList({ ...settings, language: 'en' }, name, 'en');
  const items = Array.from({ length: rows }, (_, i) => ({ id: `row-${i}`, name: `Row ${i}`, description: '', unit: '', price: 100, vatRateId: settings.defaultVatRateId, fromPrice: false }));
  return { ...l, categories: rows ? [{ id: 'cat', name: 'Category', description: '', rows: items }] : [] };
}

const get = (t: TestApp, url: string, token?: string, lang?: string) =>
  t.app.inject({ method: 'GET', url, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(lang ? { 'accept-language': lang } : {}) } });

/** Checks what the summary, the feed and the agenda have in common: tokens, roles and 404 without single sign-on. */
async function checkAccess(path: string) {
  const plain = await makeApp({ ...loadConfig({ NODE_ENV: 'test' }), clientDir: null });
  expect((await get(plain, path, 'x')).statusCode).toBe(404);

  const t = await makeApp(serverConfig(provider));
  const noToken = await get(t, path);
  expect(noToken.statusCode).toBe(401);
  expect(noToken.headers['www-authenticate']).toBe('Bearer');
  expect(noToken.headers['cache-control']).toBe('no-store');
  const claims = person('sub-v', 'v@example.com', CLIENT_ID, 'viewer');
  const now = Math.floor(Date.now() / 1000);
  const invalid: Record<string, string> = {
    garbage: 'not.a.token',
    'unknown key': await provider.signWithUnknownKey(claims),
    'wrong issuer': await provider.sign({ ...claims, iss: 'https://elsewhere.example.test' }),
    'wrong audience': await provider.sign({ ...claims, aud: ['suite-portal', 'business-calendar'] }),
    expired: await provider.sign({ ...claims, exp: now - 600, iat: now - 900 }),
  };
  for (const [name, token] of Object.entries(invalid)) {
    const res = await get(t, path, token);
    expect(res.statusCode, name).toBe(401);
    expect(res.headers['www-authenticate'], name).toMatch(/^Bearer error="invalid_token"/);
  }
  // No role in this app (only in another one), and a deactivated user.
  expect((await get(t, path, await provider.sign(person('sub-x', 'x@example.com', CLIENT_ID)))).statusCode).toBe(403);
  const other = person('sub-y', 'y@example.com', CLIENT_ID);
  other.resource_access = { 'business-calendar': { roles: ['admin'] } };
  expect((await get(t, path, await provider.sign(other))).statusCode).toBe(403);
  const ok = await get(t, path, await provider.sign({ ...claims, aud: ['suite-portal', CLIENT_ID] }));
  expect(ok.statusCode, ok.body).toBe(200);
  expect(ok.headers['cache-control']).toBe('no-store');
  // A new person was created with the role from the token; a deactivated one is refused.
  expect(t.db.prepare("SELECT role FROM users WHERE email = 'v@example.com'").get()).toEqual({ role: 'viewer' });
  t.db.prepare("UPDATE users SET disabled = 1 WHERE email = 'v@example.com'").run();
  expect((await get(t, path, await provider.sign(claims))).statusCode).toBe(403);
}

describe('suite summary', () => {
  it('checks the bearer token and the role, and answers 404 without single sign-on', () => checkAccess('/api/suite/summary'));

  it('counts the price lists, recently changed ones and ones without rows, in both languages', async () => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T09:00:00`));
    const editor = await as(t, provider, 'editor');
    const data = (await editor.get('/api/data')).json() as SharedData;
    for (const [name, rows] of [['Old', 1], ['Recent', 2], ['Empty', 0]] as const) {
      const l = list(data.settings, name, rows);
      expect((await editor.put(`/api/priceLists/${l.id}`, { data: l, version: 0 })).statusCode).toBe(200);
    }
    t.db.prepare("UPDATE records SET updated_at = '2026-10-01T10:00:00.000Z' WHERE kind = 'priceLists' AND data LIKE '%\"name\":\"Old\"%'").run();

    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    const en = (await get(t, '/api/suite/summary', token, 'en-GB,en;q=0.8')).json();
    expect(en).toEqual({
      contract: 1,
      app: 'price-list-builder',
      items: [
        { id: 'price_lists', label: 'Price lists', value: 3, tone: 'neutral', url: `${PUBLIC_URL}/#/` },
        { id: 'changed_recently', label: 'Price lists changed in the last 30 days', value: 2, tone: 'neutral', url: `${PUBLIC_URL}/#/` },
        { id: 'without_rows', label: 'Price lists without rows', value: 1, tone: 'warning', url: `${PUBLIC_URL}/#/` },
      ],
    });
    const fi = (await get(t, '/api/suite/summary', token, 'fi')).json();
    expect(fi.items.map((i: { label: string }) => i.label)).toEqual(['Hinnastot', 'Viimeisen 30 päivän aikana muutetut hinnastot', 'Hinnastot ilman rivejä']);
    for (const item of fi.items) expect(item.id).toMatch(/^[a-z_]+$/);

    // A list without rows is unfinished: the warning goes once it has rows.
    t.db.prepare("DELETE FROM records WHERE kind = 'priceLists' AND data LIKE '%\"name\":\"Empty\"%'").run();
    expect((await get(t, '/api/suite/summary', token)).json().items[2]).toMatchObject({ value: 0, tone: 'neutral' });
  });
});

describe('suite feed', () => {
  it('checks the bearer token and the role, and answers 404 without single sign-on', () => checkAccess('/api/suite/feed'));

  it('refuses an invalid date or time zone', async () => {
    const t = await makeApp(serverConfig(provider));
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    for (const query of ['?date=2026-02-30', '?date=tomorrow', '?date=2026-6-1', '?tz=Mars/Olympus_Mons', '?tz=', '?date=2026-12-07&tz=%2B02:00']) {
      const res = await get(t, `/api/suite/feed${query}`, token);
      expect(res.statusCode, query).toBe(400);
      expect(res.json().error, query).toBe('validation');
    }
    const ok = await get(t, `/api/suite/feed?date=${TODAY}&tz=America/New_York`, token);
    expect(ok.json()).toEqual({ contract: 1, app: 'price-list-builder', date: TODAY, items: [] });
  });

  it('lists the price lists created and changed during the day, up to now, with who did it', async () => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T07:30:00`));
    const editor = await as(t, provider, 'editor');
    const admin = await as(t, provider, 'admin');
    const data = (await editor.get('/api/data')).json() as SharedData;
    const put = (client: typeof editor, l: PriceList, version: number) => client.put(`/api/priceLists/${l.id}`, { data: l, version });

    // Yesterday: created; changed again today by the administrator.
    t.clock.now = new Date('2026-12-06T16:00:00');
    const old = list(data.settings, 'Window cleaning');
    await put(editor, old, 0);
    const untouched = list(data.settings, 'Untouched');
    await put(editor, untouched, 0);
    // Today: created at 08:15 and changed at 10:40; created at 09:05.
    t.clock.now = new Date(`${TODAY}T08:15:00`);
    const created = list(data.settings, 'Carpet cleaning');
    await put(editor, created, 0);
    t.clock.now = new Date(`${TODAY}T09:05:00`);
    const another = { ...list(data.settings, ''), title: 'Heading only' };
    await put(editor, another, 0);
    t.clock.now = new Date(`${TODAY}T10:40:00`);
    await put(admin, { ...created, title: 'New title' }, 1);
    await put(admin, { ...old, title: 'Changed' }, 1);
    // The feed is asked for later the same morning.
    t.clock.now = new Date(`${TODAY}T11:00:00`);

    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    const res = await get(t, `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, token, 'en');
    expect(res.statusCode, res.body).toBe(200);
    const url = (l: PriceList) => `${PUBLIC_URL}/#/lists/${l.id}`;
    expect(res.json()).toEqual({
      contract: 1,
      app: 'price-list-builder',
      date: TODAY,
      items: [
        { id: `list:${created.id}:created`, kind: 'activity', time: '2026-12-07T08:15:00+02:00', allDay: false, title: 'Price list created: Carpet cleaning', detail: 'Created by Test sub-editor', tone: 'neutral', url: url(created) },
        { id: `list:${another.id}:created`, kind: 'activity', time: '2026-12-07T09:05:00+02:00', allDay: false, title: 'Price list created: Heading only', detail: 'Created by Test sub-editor', tone: 'neutral', url: url(another) },
        { id: `list:${created.id}:changed`, kind: 'activity', time: '2026-12-07T10:40:00+02:00', allDay: false, title: 'Price list changed: Carpet cleaning', detail: 'Changed by Test sub-admin', tone: 'neutral', url: url(created) },
        { id: `list:${old.id}:changed`, kind: 'activity', time: '2026-12-07T10:40:00+02:00', allDay: false, title: 'Price list changed: Window cleaning', detail: 'Changed by Test sub-admin', tone: 'neutral', url: url(old) },
      ].sort((a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id)),
    });

    // Finnish, and the day in another time zone: 08:15 in Helsinki is 01:15 in New York.
    const fi = (await get(t, `/api/suite/feed?date=${TODAY}&tz=America/New_York`, token, 'fi')).json();
    expect(fi.items[0]).toMatchObject({ time: '2026-12-07T01:15:00-05:00', title: 'Hinnasto luotu: Carpet cleaning', detail: 'Luoja: Test sub-editor' });
    // Yesterday: the two lists created then; without a date, today in the server's time zone.
    const yesterday = (await get(t, '/api/suite/feed?date=2026-12-06&tz=Europe/Helsinki', token)).json();
    expect(yesterday.items.map((i: { id: string }) => i.id).sort()).toEqual([`list:${old.id}:created`, `list:${untouched.id}:created`].sort());
    expect((await get(t, '/api/suite/feed', token)).json().items).toHaveLength(4);

    // Nothing later than now: at 09:00 only the first creation has happened.
    t.clock.now = new Date(`${TODAY}T09:00:00`);
    expect((await get(t, `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, token)).json().items.map((i: { id: string }) => i.id)).toEqual([`list:${created.id}:created`]);
    // Tomorrow has nothing yet.
    expect((await get(t, '/api/suite/feed?date=2026-12-08&tz=Europe/Helsinki', token)).json().items).toEqual([]);
  });

  it('returns at most 50 items with ids the contract allows', async () => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T09:00:00`));
    const insert = t.db.prepare("INSERT INTO records (kind, id, data, version, created_at, updated_at) VALUES ('priceLists', ?, ?, 1, ?, ?)");
    for (let i = 0; i < 55; i += 1) {
      const at = new Date(`${TODAY}T08:${String(i).padStart(2, '0')}:00`).toISOString();
      insert.run(`List_ID-${i}`, JSON.stringify({ name: 'x'.repeat(200), title: '' }), at, at);
    }
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    const items = (await get(t, `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, token)).json().items as { id: string; title: string; time: string; detail?: string }[];
    expect(items).toHaveLength(50);
    for (const i of items) {
      expect(i.id).toMatch(/^[a-z0-9_.:-]{1,80}$/);
      expect(i.title).toHaveLength(160);
      expect(i.detail).toBeUndefined();
    }
    expect(new Set(items.map((i) => i.id)).size).toBe(50);
    const times = items.map((i) => Date.parse(i.time));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });
});

describe('suite agenda', () => {
  const RANGE = `from=${TODAY}&to=2026-12-31`;

  it('checks the bearer token and the role, and answers 404 without single sign-on', () => checkAccess(`/api/suite/agenda?${RANGE}`));

  it('refuses a missing or invalid range or time zone and ranges over 92 days', async () => {
    const t = await makeApp(serverConfig(provider));
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    const bad = [
      '',
      `?from=${TODAY}`,
      '?to=2026-12-31',
      '?from=2026-02-30&to=2026-03-02',
      '?from=today&to=2026-12-31',
      `?from=${TODAY}&to=2026-12-6`,
      `?from=${TODAY}&to=2026-12-06`,
      '?from=2026-01-01&to=2026-04-03',
      `?${RANGE}&tz=Mars/Olympus_Mons`,
      `?${RANGE}&tz=`,
      `?${RANGE}&tz=%2B02:00`,
    ];
    for (const query of bad) {
      const res = await get(t, `/api/suite/agenda${query}`, token);
      expect(res.statusCode, query).toBe(400);
      expect(res.json().error, query).toBe('validation');
    }
    // 92 days inclusive is the most; one day is the least.
    for (const query of ['?from=2026-01-01&to=2026-04-02', `?from=${TODAY}&to=${TODAY}&tz=America/New_York`]) {
      expect((await get(t, `/api/suite/agenda${query}`, token)).statusCode, query).toBe(200);
    }
  });

  it('is empty, because price lists have no dates, also with demo data, and matches the agenda items of the feed', async () => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T11:00:00`));
    const admin = await provider.sign(person('sub-a', 'a@example.com', CLIENT_ID, 'admin'));
    expect((await t.app.inject({ method: 'POST', url: '/api/suite/demo?tz=Europe/Helsinki', headers: { authorization: `Bearer ${admin}` } })).statusCode).toBe(200);
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    for (const lang of ['en', 'fi']) {
      const res = await get(t, `/api/suite/agenda?from=2026-11-01&to=2027-01-31&tz=Europe/Helsinki`, token, lang);
      expect(res.statusCode, res.body).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.json()).toEqual({ contract: 1, app: 'price-list-builder', from: '2026-11-01', to: '2027-01-31', items: [] });
    }
    // The feed of each day has the same agenda items (none) and only activity besides.
    const feed = (await get(t, `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, token)).json().items as { kind: string }[];
    expect(feed.length).toBeGreaterThan(0);
    expect(feed.filter((i) => i.kind === 'agenda')).toEqual((await get(t, `/api/suite/agenda?from=${TODAY}&to=${TODAY}&tz=Europe/Helsinki`, token)).json().items);
  });
});
