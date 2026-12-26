import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings, emptyCompany, newPriceList } from '../src/domain/defaults';
import type { PriceList, SharedSettings } from '../src/domain/types';
import { detectServerMode } from '../src/session';
import { ConflictError, LANGUAGE_KEY, RemoteDatabase, RemoteError } from '../src/storage/remote';
import { AppStore, RETRY_DELAY } from '../src/storage/store';

interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

type Answer = { status?: number; body?: unknown; text?: string } | 'network';

/** Replaces fetch with a function of method and address; records every call. */
function mockFetch(answer: (method: string, url: string, body: unknown) => Answer | undefined) {
  const calls: Call[] = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const raw = init?.body === undefined ? undefined : String(init.body);
    let body: unknown = raw;
    try {
      body = raw === undefined ? undefined : JSON.parse(raw);
    } catch {
      // Not JSON.
    }
    calls.push({ method, url, headers: (init?.headers ?? {}) as Record<string, string>, body });
    const a = answer(method, url, body) ?? { status: 404, body: { error: 'not_found' } };
    if (a === 'network') throw new TypeError('Failed to fetch');
    if (a.text !== undefined) return new Response(a.text, { status: a.status ?? 200, headers: { 'Content-Type': 'text/html' } });
    return new Response(a.status === 204 ? null : JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  });
  return calls;
}

const settings = (): SharedSettings => {
  const { language: _l, ...rest } = defaultSettings('en');
  return rest;
};

function serverData(shared: SharedSettings, lists: PriceList[] = []) {
  return {
    settings: shared,
    company: emptyCompany(),
    templates: [],
    priceLists: lists,
    versions: { settings: 3, company: 1, templates: {}, priceLists: Object.fromEntries(lists.map((l) => [l.id, 2])) },
  };
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('server mode detection', () => {
  it('is local mode on 404, a network error, an HTML page or another answer', async () => {
    mockFetch(() => ({ status: 404 }));
    expect(await detectServerMode()).toBeNull();
    vi.restoreAllMocks();
    mockFetch(() => 'network');
    expect(await detectServerMode()).toBeNull();
    vi.restoreAllMocks();
    mockFetch(() => ({ text: '<!doctype html><div id="root"></div>' }));
    expect(await detectServerMode()).toBeNull();
    vi.restoreAllMocks();
    mockFetch(() => ({ body: { mode: 'local' } }));
    expect(await detectServerMode()).toBeNull();
    vi.restoreAllMocks();
    const calls = mockFetch(() => ({ body: { mode: 'server', providerName: 'Business Suite' } }));
    expect(await detectServerMode()).toEqual({ mode: 'server', providerName: 'Business Suite' });
    expect(calls[0]!.url).toBe('/api/config');
  });

  it('ships its own answer for static hosts, so they answer local mode instead of 404', async () => {
    const file = readFileSync('public/api/config', 'utf8');
    expect(JSON.parse(file)).toEqual({ mode: 'local' });
    mockFetch(() => ({ text: file }));
    expect(await detectServerMode()).toBeNull();
  });
});

describe('the remote database', () => {
  it('loads the shared data with the personal language of this browser', async () => {
    const shared = settings();
    const list = newPriceList({ ...shared, language: 'en' }, 'Shared list', 'en');
    mockFetch((method, url) => (method === 'GET' && url === '/api/data' ? { body: serverData(shared, [list]) } : undefined));
    expect(await new RemoteDatabase('fi').load()).toEqual({ settings: { language: 'fi', ...shared }, company: emptyCompany(), templates: [], priceLists: [list] });
    localStorage.setItem(LANGUAGE_KEY, 'en');
    expect((await new RemoteDatabase('fi').load()).settings.language).toBe('en');
  });

  it('sends the version of each record, with the CSRF header', async () => {
    const shared = settings();
    const list = newPriceList({ ...shared, language: 'en' }, 'Shared list', 'en');
    const fresh = newPriceList({ ...shared, language: 'en' }, 'New list', 'en');
    const calls = mockFetch((method, url) => {
      if (method === 'GET' && url === '/api/data') return { body: serverData(shared, [list]) };
      if (method === 'PUT') return { body: { version: 7 } };
      if (method === 'DELETE') return { status: 204 };
      return undefined;
    });
    const db = new RemoteDatabase('en');
    await db.load();
    await db.putList({ ...list, title: 'Changed' });
    await db.putList({ ...list, title: 'Changed again' });
    await db.putList(fresh);
    await db.deleteList(fresh.id);
    const writes = calls.filter((c) => c.method !== 'GET');
    expect(writes.map((c) => [c.method, c.url, (c.body as { version?: number } | undefined)?.version])).toEqual([
      ['PUT', `/api/priceLists/${list.id}`, 2],
      ['PUT', `/api/priceLists/${list.id}`, 7],
      ['PUT', `/api/priceLists/${fresh.id}`, 0],
      ['DELETE', `/api/priceLists/${fresh.id}`, undefined],
    ]);
    for (const c of writes) expect(c.headers['X-Requested-With']).toBe('price-list-builder');
    expect((writes[0]!.body as { data: PriceList }).data.title).toBe('Changed');
  });

  it('keeps the language in this browser and sends only shared settings that changed', async () => {
    const shared = settings();
    const calls = mockFetch((method, url) => {
      if (method === 'GET' && url === '/api/data') return { body: serverData(shared) };
      if (method === 'PUT') return { body: { version: 4 } };
      return undefined;
    });
    const db = new RemoteDatabase('en');
    const data = await db.load();
    await db.putSettings({ ...data.settings, language: 'fi' });
    expect(calls.filter((c) => c.method === 'PUT')).toEqual([]);
    expect(localStorage.getItem(LANGUAGE_KEY)).toBe('fi');
    // The same settings with their keys in another order are not a change either.
    const { vatRates, ...rest } = data.settings;
    await db.putSettings({ ...rest, vatRates, language: 'fi' });
    expect(calls.filter((c) => c.method === 'PUT')).toEqual([]);
    await db.putSettings({ ...data.settings, language: 'fi', defaultCurrency: 'SEK' });
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.url).toBe('/api/settings/default');
    expect(put.body).toEqual({ data: { ...shared, defaultCurrency: 'SEK' }, version: 3 });
  });

  it('reports someone else’s change as a conflict with the current record', async () => {
    const shared = settings();
    const list = newPriceList({ ...shared, language: 'en' }, 'Shared list', 'en');
    const theirs = { ...list, title: 'Theirs' };
    let puts = 0;
    mockFetch((method, url) => {
      if (method === 'GET' && url === '/api/data') return { body: serverData(shared, [list]) };
      if (method === 'PUT' && puts++ === 0) return { status: 409, body: { error: 'conflict', message: 'x', current: { data: theirs, version: 5 } } };
      if (method === 'PUT') return { body: { version: 6 } };
      return undefined;
    });
    const db = new RemoteDatabase('en');
    await db.load();
    const error = await db.putList({ ...list, title: 'Mine' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ kind: 'priceLists', id: list.id, current: theirs });
    // The next change is based on the current version.
    const calls = mockFetch((method) => (method === 'PUT' ? { body: { version: 6 } } : undefined));
    await db.putList({ ...theirs, title: 'Mine after all' });
    expect((calls[0]!.body as { version: number }).version).toBe(5);
  });

  it('tells which failures are worth trying again', async () => {
    mockFetch(() => 'network');
    const offline = await new RemoteDatabase('en').load().catch((e: unknown) => e);
    expect(offline).toMatchObject({ status: 0, retryable: true });
    for (const [status, retryable] of [[401, false], [403, false], [400, false], [503, true], [500, true]] as const) {
      vi.restoreAllMocks();
      mockFetch(() => ({ status, body: { error: 'x', message: 'y' } }));
      const e = (await new RemoteDatabase('en').load().catch((err: unknown) => err)) as RemoteError;
      expect(e).toBeInstanceOf(RemoteError);
      expect([e.status, e.retryable]).toEqual([status, retryable]);
    }
  });

  it('imports a backup on the server and takes the stored data', async () => {
    const shared = settings();
    const list = newPriceList({ ...shared, language: 'en' }, 'Imported', 'en');
    const calls = mockFetch((method, url) => (method === 'POST' && url === '/api/backup' ? { body: serverData(shared, [list]) } : undefined));
    const stored = await new RemoteDatabase('en').replaceAll({ settings: { ...shared, language: 'fi' }, company: emptyCompany(), templates: [], priceLists: [list] });
    expect(calls[0]!.body).toMatchObject({ format: 'price-list-builder-backup', version: 1, settings: { language: 'fi' }, priceLists: [list] });
    // The person's language is not part of the shared data: it stays.
    expect(stored.settings.language).toBe('en');
    expect(stored.priceLists).toEqual([list]);
  });
});

describe('the application state on the server', () => {
  async function open(answer: (method: string, url: string, body: unknown) => Answer | undefined, lists: PriceList[]) {
    const shared = settings();
    const calls = mockFetch((method, url, body) => (method === 'GET' && url === '/api/data' ? { body: serverData(shared, lists) } : answer(method, url, body)));
    const store = await AppStore.open('en', new RemoteDatabase('en'), 5);
    return { store, calls, shared };
  }

  it('shows the other person’s version after a conflict and drops this browser’s pending change of it', async () => {
    const base = newPriceList({ ...settings(), language: 'en' }, 'Shared', 'en');
    const theirs = { ...base, title: 'Theirs' };
    const { store } = await open((method) => (method === 'PUT' ? { status: 409, body: { error: 'conflict', current: { data: theirs, version: 3 } } } : undefined), [base]);
    expect(store.shared).toBe(true);
    store.updateList(base.id, (l) => ({ ...l, title: 'Mine' }));
    await store.flush();
    expect(store.getState()).toMatchObject({ status: 'saved', problem: null, conflicts: 1 });
    expect(store.data.priceLists[0]!.title).toBe('Theirs');
  });

  it('removes a record that someone else deleted', async () => {
    const base = newPriceList({ ...settings(), language: 'en' }, 'Gone', 'en');
    const { store } = await open((method) => (method === 'PUT' ? { status: 409, body: { error: 'conflict', current: null } } : undefined), [base]);
    store.updateList(base.id, (l) => ({ ...l, title: 'Mine' }));
    await store.flush();
    expect(store.data.priceLists).toEqual([]);
    expect(store.getState().conflicts).toBe(1);
  });

  it('keeps a change that could not be sent and sends it again', async () => {
    vi.useFakeTimers();
    const base = newPriceList({ ...settings(), language: 'en' }, 'List', 'en');
    let online = false;
    const { store, calls } = await open((method) => (method === 'PUT' ? (online ? { body: { version: 3 } } : 'network') : undefined), [base]);
    store.updateList(base.id, (l) => ({ ...l, title: 'Offline change' }));
    await store.flush();
    expect(store.getState()).toMatchObject({ status: 'error', problem: 'failed' });
    expect(store.data.priceLists[0]!.title).toBe('Offline change');
    online = true;
    await vi.advanceTimersByTimeAsync(RETRY_DELAY + 10);
    expect(store.getState()).toMatchObject({ status: 'saved', problem: null });
    const puts = calls.filter((c) => c.method === 'PUT');
    expect(puts).toHaveLength(2);
    expect((puts[1]!.body as { data: PriceList }).data.title).toBe('Offline change');
  });

  it('says so when the session has ended or the role does not allow a change, and keeps the change visible', async () => {
    const base = newPriceList({ ...settings(), language: 'en' }, 'List', 'en');
    let status = 401;
    const { store } = await open((method) => (method === 'PUT' ? { status, body: { error: 'x' } } : undefined), [base]);
    store.updateList(base.id, (l) => ({ ...l, title: 'Unsaved' }));
    await store.flush();
    expect(store.getState()).toMatchObject({ status: 'error', problem: 'session' });
    expect(store.data.priceLists[0]!.title).toBe('Unsaved');
    status = 403;
    store.updateCompany((c) => ({ ...c, name: 'Not mine to change' }));
    await store.flush();
    expect(store.getState()).toMatchObject({ status: 'error', problem: 'forbidden' });
    // Loading the saved version discards what could not be saved.
    await store.reload();
    expect(store.getState()).toMatchObject({ status: 'saved', problem: null });
    expect(store.data.priceLists[0]!.title).toBe(base.title);
    expect(store.data.company.name).toBe('');
  });

  it('loads other people’s changes, but not over an unsaved change', async () => {
    const base = newPriceList({ ...settings(), language: 'en' }, 'List', 'en');
    let lists = [base];
    const shared = settings();
    mockFetch((method, url) => {
      if (method === 'GET' && url === '/api/data') return { body: serverData(shared, lists) };
      if (method === 'PUT') return { status: 503 };
      return undefined;
    });
    const store = await AppStore.open('en', new RemoteDatabase('en'), 5);
    const added = newPriceList({ ...shared, language: 'en' }, 'Added by someone else', 'en');
    lists = [base, added];
    await store.refresh();
    expect(store.data.priceLists.map((l) => l.name)).toEqual(['List', 'Added by someone else']);
    store.updateList(base.id, (l) => ({ ...l, title: 'Unsaved' }));
    lists = [added];
    await store.refresh();
    expect(store.data.priceLists.map((l) => l.title)).toContain('Unsaved');
  });
});
