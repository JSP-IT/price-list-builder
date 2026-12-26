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
        { id: `list:${created.id}:created`, kind: 'activity', time: '2026-12-07T08:15:00+02:00', allDay: false, title: 'Price list created: Carpet cleaning', detail: 'Created by Test sub-editor', tone: 'neutral', url: url(created), mine: false },
        { id: `list:${another.id}:created`, kind: 'activity', time: '2026-12-07T09:05:00+02:00', allDay: false, title: 'Price list created: Heading only', detail: 'Created by Test sub-editor', tone: 'neutral', url: url(another), mine: false },
        { id: `list:${created.id}:changed`, kind: 'activity', time: '2026-12-07T10:40:00+02:00', allDay: false, title: 'Price list changed: Carpet cleaning', detail: 'Changed by Test sub-admin', tone: 'neutral', url: url(created), mine: false },
        { id: `list:${old.id}:changed`, kind: 'activity', time: '2026-12-07T10:40:00+02:00', allDay: false, title: 'Price list changed: Window cleaning', detail: 'Changed by Test sub-admin', tone: 'neutral', url: url(old), mine: false },
      ].sort((a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id)),
    });

    // Finnish, and the day in another time zone: 08:15 in Helsinki is 01:15 in New York.
    const fi = (await get(t, `/api/suite/feed?date=${TODAY}&tz=America/New_York`, token, 'fi')).json();
    expect(fi.items[0]).toMatchObject({ time: '2026-12-07T01:15:00-05:00', title: 'Hinnasto luotu: Carpet cleaning', detail: 'Loi Test sub-editor' });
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

  it.each(['viewer', 'editor', 'admin'])('tells a %s which changes are their own, by the user and not by the name', async (role) => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T08:00:00`));
    const editor = await as(t, provider, 'editor');
    const admin = await as(t, provider, 'admin');
    const data = (await editor.get('/api/data')).json() as SharedData;
    const own = list(data.settings, 'By the editor');
    await editor.put(`/api/priceLists/${own.id}`, { data: own, version: 0 });
    t.clock.now = new Date(`${TODAY}T09:00:00`);
    await admin.put(`/api/priceLists/${own.id}`, { data: { ...own, title: 'By the admin' }, version: 1 });

    const mine = async (token: string) => {
      const items = (await get(t, `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, token)).json().items as { id: string; mine: boolean }[];
      return Object.fromEntries(items.map((i) => [i.id.split(':').pop(), i.mine]));
    };
    const token = await provider.sign(person(`sub-${role}`, `${role}@example.com`, CLIENT_ID, role));
    expect(await mine(token)).toEqual({ created: role === 'editor', changed: role === 'admin' });
    // Another person with the same name as the editor.
    expect(await mine(await provider.sign({ ...person('sub-other', 'other@example.com', CLIENT_ID, role), name: 'Test sub-editor' }))).toEqual({ created: false, changed: false });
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
    // Nothing is late or due in the numbers either, and the dashboard's scope adds nothing, whatever the role.
    for (const role of ['viewer', 'editor', 'admin']) {
      const own = await provider.sign(person(`sub-${role}`, `${role}@example.com`, CLIENT_ID, role));
      expect((await get(t, '/api/suite/agenda?from=2026-09-14&to=2026-12-14&scope=all', own)).json().items, role).toEqual([]);
      expect((await get(t, '/api/suite/summary', own)).json().items.map((i: { id: string }) => i.id), role).toEqual(['price_lists', 'changed_recently', 'without_rows']);
    }
    // The feed of each day has the same agenda items (none) and only activity besides.
    const feed = (await get(t, `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, token)).json().items as { kind: string }[];
    expect(feed.length).toBeGreaterThan(0);
    expect(feed.filter((i) => i.kind === 'agenda')).toEqual((await get(t, `/api/suite/agenda?from=${TODAY}&to=${TODAY}&tz=Europe/Helsinki`, token)).json().items);
  });
});

describe('suite catalog', () => {
  const ITEM_ID = /^[A-Za-z0-9_.:-]{1,80}$/;
  type Item = { id: string; list: { id: string; name: string }; name: string; description: string; unit: string; price: string; currency: string; vatRate: string | null; vatIncluded: boolean; url: string };
  const items = async (t: TestApp, query: string, token: string, lang?: string) => {
    const res = await get(t, `/api/suite/catalog${query}`, token, lang);
    expect(res.statusCode, res.body).toBe(200);
    return res.json().items as Item[];
  };

  /** Two lists the way the editor makes them: headings (categories) with rows, one net in SEK and one gross in EUR. */
  async function setUp() {
    const t = await makeApp(serverConfig(provider));
    const editor = await as(t, provider, 'editor');
    const data = (await editor.get('/api/data')).json() as SharedData;
    const [general, food, , zero] = data.settings.vatRates.map((v) => v.id) as [string, string, string, string];
    const row = (id: string, name: string, price: number, vatRateId: string, extra: Partial<PriceList['categories'][0]['rows'][0]> = {}) => ({
      id, name, description: '', unit: '', price, vatRateId, fromPrice: false, ...extra,
    });
    const windows: PriceList = {
      ...newPriceList({ ...data.settings, language: 'en' }, 'Window cleaning 2027', 'en'),
      id: 'list-windows',
      currency: 'SEK',
      priceEntry: 'net',
      notes: 'Prices exclude VAT.',
      categories: [
        { id: 'c1', name: 'Homes', description: 'Inside and out', rows: [
          row('row-1', 'Window cleaning, per window', 1250, general, { unit: 'window', description: 'Both sides, frames wiped' }),
          row('row-2', '   ', 999, general),
          row('row-3', 'Balcony glazing', 4500, general, { unit: 'm²', fromPrice: true }),
        ] },
        { id: 'c2', name: 'Heading only', description: '', rows: [] },
        { id: 'c3', name: 'Extras', description: '', rows: [row('row-4', 'Coffee for the crew', 0, food, { unit: 'pot' })] },
      ],
    };
    const cleaning: PriceList = {
      ...newPriceList({ ...data.settings, language: 'en' }, 'cleaning services 2027', 'en'),
      id: 'list-cleaning',
      currency: 'EUR',
      priceEntry: 'gross',
      categories: [{ id: 'c1', name: 'Offices', description: '', rows: [
        row('row-42', 'Office cleaning', 4250, general, { unit: 'h', description: 'Weekly, up to 200 m²' }),
        row('row-43', 'Donation to charity', 1000, zero),
      ] }],
    };
    const empty = { ...newPriceList({ ...data.settings, language: 'en' }, 'Draft', 'en'), id: 'list-draft' };
    for (const l of [windows, cleaning, empty]) expect((await editor.put(`/api/priceLists/${l.id}`, { data: l, version: 0 })).statusCode).toBe(200);
    return t;
  }

  it('checks the bearer token and the role, and answers 404 without single sign-on', () => checkAccess('/api/suite/catalog'));

  it('refuses an invalid limit or a search text over 100 characters', async () => {
    const t = await makeApp(serverConfig(provider));
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    for (const query of ['?limit=0', '?limit=51', '?limit=-1', '?limit=1.5', '?limit=abc', '?limit=', '?limit=1e1', '?limit=5&limit=6', `?q=${'x'.repeat(101)}`, '?q=a&q=b']) {
      const res = await get(t, `/api/suite/catalog${query}`, token);
      expect(res.statusCode, query).toBe(400);
      expect(res.json().error, query).toBe('validation');
      expect(res.headers['cache-control']).toBe('no-store');
    }
    for (const query of ['', '?limit=1', '?limit=50', `?q=${'x'.repeat(100)}`, '?q=&limit=20']) {
      expect(await items(t, query, token), query).toEqual([]);
    }
  });

  it('maps the priced rows of every price list, sorted by list name and row order, for any role', async () => {
    const t = await setUp();
    for (const role of ['viewer', 'editor', 'admin']) {
      const token = await provider.sign(person(`sub-${role}`, `${role}@example.com`, CLIENT_ID, role));
      const res = await get(t, '/api/suite/catalog', token);
      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      const body = res.json();
      expect(Object.keys(body)).toEqual(['contract', 'app', 'items']);
      expect(body.contract).toBe(1);
      expect(body.app).toBe('price-list-builder');
      expect(body.items).toEqual([
        {
          id: 'list-cleaning:row-42',
          list: { id: 'list-cleaning', name: 'cleaning services 2027' },
          name: 'Office cleaning',
          description: 'Weekly, up to 200 m²',
          unit: 'h',
          price: '42.50',
          currency: 'EUR',
          vatRate: '25.5',
          vatIncluded: true,
          url: `${PUBLIC_URL}/#/lists/list-cleaning`,
        },
        {
          id: 'list-cleaning:row-43',
          list: { id: 'list-cleaning', name: 'cleaning services 2027' },
          name: 'Donation to charity',
          description: '',
          unit: '',
          price: '10.00',
          currency: 'EUR',
          vatRate: '0',
          vatIncluded: true,
          url: `${PUBLIC_URL}/#/lists/list-cleaning`,
        },
        // Net prices in SEK; the empty row and the heading without rows are left out, a price of 0 is a price.
        expect.objectContaining({ id: 'list-windows:row-1', name: 'Window cleaning, per window', description: 'Both sides, frames wiped', unit: 'window', price: '12.50', currency: 'SEK', vatRate: '25.5', vatIncluded: false }),
        expect.objectContaining({ id: 'list-windows:row-3', name: 'Balcony glazing', unit: 'm²', price: '45.00', vatIncluded: false }),
        expect.objectContaining({ id: 'list-windows:row-4', name: 'Coffee for the crew', price: '0.00', vatRate: '13.5', url: `${PUBLIC_URL}/#/lists/list-windows` }),
      ]);
      for (const item of body.items as Item[]) {
        expect(item.id).toMatch(ITEM_ID);
        expect(item.price).toMatch(/^\d+\.\d{1,4}$/);
        expect(item.vatRate).toMatch(/^\d+(\.\d+)?$/);
      }
    }
  });

  it('searches names and descriptions without regard to case, and keeps to the limit', async () => {
    const t = await setUp();
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    const ids = async (query: string) => (await items(t, query, token)).map((i) => i.id);
    expect(await ids('?q=CLEANING')).toEqual(['list-cleaning:row-42', 'list-windows:row-1']);
    expect(await ids('?q=frames%20WIPED')).toEqual(['list-windows:row-1']);
    expect(await ids(`?q=${encodeURIComponent('  200 m² ')}`)).toEqual(['list-cleaning:row-42']);
    // The list's name, its headings and notes are not items and are not searched.
    expect(await ids('?q=2027')).toEqual([]);
    expect(await ids('?q=Homes')).toEqual([]);
    expect(await ids('?q=nothing%20like%20this')).toEqual([]);
    expect(await ids('?q=%20%20')).toHaveLength(5);
    expect(await ids('?limit=3')).toEqual(['list-cleaning:row-42', 'list-cleaning:row-43', 'list-windows:row-1']);
    expect(await ids('?q=o&limit=1')).toEqual(['list-cleaning:row-42']);
  });

  it('gives at most 50 items, 20 by default, with ids the contract allows also for long ids', async () => {
    const t = await setUp();
    const editor = await as(t, provider, 'editor');
    const data = (await editor.get('/api/data')).json() as SharedData;
    const long = { ...list(data.settings, 'A'.repeat(10), 0), id: 'L'.repeat(64) };
    long.categories = [{ id: 'cat', name: '', description: '', rows: Array.from({ length: 60 }, (_, i) => ({ id: `${'r'.repeat(60)}${String(i).padStart(4, '0')}`, name: `Item ${i}`, description: '', unit: '', price: i, vatRateId: data.settings.defaultVatRateId, fromPrice: false })) }];
    expect((await editor.put(`/api/priceLists/${long.id}`, { data: long, version: 0 })).statusCode).toBe(200);
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    expect(await items(t, '', token)).toHaveLength(20);
    const all = await items(t, '?limit=50', token);
    expect(all).toHaveLength(50);
    expect(all.map((i) => i.name)).toEqual(Array.from({ length: 50 }, (_, i) => `Item ${i}`));
    expect(all[1]!.price).toBe('0.01');
    for (const i of all) expect(i.id).toMatch(ITEM_ID);
    expect(new Set(all.map((i) => i.id)).size).toBe(50);
    // Stable: the same id every time.
    expect((await items(t, '?limit=50', token)).map((i) => i.id)).toEqual(all.map((i) => i.id));
  });

  it('looks up items by id, with their current prices, and leaves out ids that no longer exist', async () => {
    const t = await setUp();
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    const ids = async (query: string) => (await items(t, query, token)).map((i) => i.id);
    // In the catalog's order, whatever the order asked; unknown and empty rows are simply not there.
    expect(await ids('?ids=list-windows:row-3,list-cleaning:row-42,list-windows:row-2,list-gone:row-1')).toEqual(['list-cleaning:row-42', 'list-windows:row-3']);
    expect(await ids('?ids=list-windows:row-1,list-windows:row-1')).toEqual(['list-windows:row-1']);
    // The search text still applies, and so does a limit given with the ids.
    expect(await ids('?ids=list-cleaning:row-42,list-windows:row-1&q=window')).toEqual(['list-windows:row-1']);
    expect(await ids('?ids=list-cleaning:row-42,list-windows:row-1&limit=1')).toEqual(['list-cleaning:row-42']);

    // The price changes in the editor: the lookup gives the new price.
    const editor = await as(t, provider, 'editor');
    const data = (await editor.get('/api/data')).json() as SharedData;
    const cleaning = data.priceLists.find((l) => l.id === 'list-cleaning')!;
    const row = cleaning.categories[0]!.rows[0]!;
    const changed = { ...cleaning, categories: [{ ...cleaning.categories[0]!, rows: [{ ...row, price: 4500 }, ...cleaning.categories[0]!.rows.slice(1)] }] };
    const version = (t.db.prepare("SELECT version FROM records WHERE kind = 'priceLists' AND id = 'list-cleaning'").get() as { version: number }).version;
    expect((await editor.put('/api/priceLists/list-cleaning', { data: changed, version })).statusCode).toBe(200);
    expect(await items(t, '?ids=list-cleaning:row-42', token)).toEqual([expect.objectContaining({ id: 'list-cleaning:row-42', price: '45.00', vatIncluded: true })]);
  });

  it('looks up at most 50 ids, 50 items by default, and long (hashed) ids too', async () => {
    const t = await setUp();
    const editor = await as(t, provider, 'editor');
    const data = (await editor.get('/api/data')).json() as SharedData;
    const long = { ...list(data.settings, 'Long', 0), id: 'L'.repeat(64) };
    long.categories = [{ id: 'cat', name: '', description: '', rows: Array.from({ length: 60 }, (_, i) => ({ id: `${'r'.repeat(60)}${String(i).padStart(4, '0')}`, name: `Item ${i}`, description: '', unit: '', price: i, vatRateId: data.settings.defaultVatRateId, fromPrice: false })) }];
    expect((await editor.put(`/api/priceLists/${long.id}`, { data: long, version: 0 })).statusCode).toBe(200);
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    const all = await items(t, '?limit=50', token);
    const asked = all.slice(0, 50).map((i) => i.id);
    expect(asked.some((id) => id.startsWith('item-'))).toBe(true);
    expect((await items(t, `?ids=${asked.join(',')}`, token)).map((i) => i.id)).toEqual(asked);
    expect((await items(t, `?ids=${asked.slice(0, 3).join(',')}`, token)).map((i) => i.id)).toEqual(asked.slice(0, 3));
  });

  it('refuses ids that are not item ids, too many ids, and an empty list', async () => {
    const t = await makeApp(serverConfig(provider));
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    const many = Array.from({ length: 51 }, (_, i) => `list:row-${i}`).join(',');
    for (const query of ['?ids=', '?ids=a,,b', '?ids=a%20b', `?ids=${'x'.repeat(81)}`, `?ids=${many}`, '?ids=a&ids=b', '?ids=a/b']) {
      const res = await get(t, `/api/suite/catalog${query}`, token);
      expect(res.statusCode, query).toBe(400);
      expect(res.json().error, query).toBe('validation');
    }
    const fifty = Array.from({ length: 50 }, (_, i) => `list:row-${i}`).join(',');
    for (const query of ['?ids=a', `?ids=${fifty}`, '?ids=list-1:row_2.x']) {
      expect(await items(t, query, token), query).toEqual([]);
    }
  });

  it('includes the example data, and names an unnamed list by its heading or in the asked language', async () => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T11:00:00`));
    const admin = await provider.sign(person('sub-a', 'a@example.com', CLIENT_ID, 'admin'));
    expect((await t.app.inject({ method: 'POST', url: '/api/suite/demo?tz=Europe/Helsinki', headers: { authorization: `Bearer ${admin}`, 'accept-language': 'en' } })).statusCode).toBe(200);
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    const demo = await items(t, '?q=office%20cleaning&limit=50', token);
    expect(demo.length).toBeGreaterThan(0);
    expect(demo.find((i) => i.list.name === 'Office cleaning for businesses')).toMatchObject({ currency: 'EUR', vatIncluded: false, vatRate: '25.5' });
    const names = (await items(t, '?limit=50', token)).map((i) => i.list.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true })));

    const insert = t.db.prepare("INSERT INTO records (kind, id, data, version, created_at, updated_at) VALUES ('priceLists', ?, ?, 1, ?, ?)");
    const editor = await as(t, provider, 'editor');
    const data = (await editor.get('/api/data')).json() as SharedData;
    const at = new Date().toISOString();
    insert.run('titled', JSON.stringify({ ...list(data.settings, ''), id: 'titled', title: 'Heading only' }), at, at);
    insert.run('nameless', JSON.stringify({ ...list(data.settings, ''), id: 'nameless' }), at, at);
    const named = async (lang: string) => (await items(t, '?q=Row%200&limit=50', token, lang)).map((i) => i.list.name);
    expect(await named('en')).toEqual(['(no name)', 'Heading only']);
    expect(await named('fi')).toEqual(['(nimetön)', 'Heading only']);
  });
});
