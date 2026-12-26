// Storage on the server, in server mode. It has the methods of the browser database (db.ts), so the application state
// works the same on top of either. The data is shared by the organisation; the language of the application stays
// personal and is kept in this browser.
//
// Every record has a version. A change sends the version it was based on, and the server refuses it (409) when
// someone else has changed the record in between; the refusal carries the current record, which the application then
// shows instead.

import { LANGUAGES, type AppData, type Company, type Language, type PriceList, type Settings, type SharedSettings, type Template } from '../domain/types';
import { createBackup } from '../io/backup';
import type { DataStorage } from './db';

/** Header every state-changing request carries; the server refuses writes without it (CSRF protection). */
const CSRF = { 'X-Requested-With': 'price-list-builder' };

/** The personal language of the application in server mode. */
export const LANGUAGE_KEY = 'price-list-builder.language';

export type RecordKind = 'settings' | 'company' | 'templates' | 'priceLists';

/** The id of the single settings and company records on the server. */
const SINGLE = 'default';

/** A request that the server refused or that did not reach it (status 0). */
export class RemoteError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }

  /** Worth trying again later: the server could not be reached or had a temporary problem. */
  get retryable(): boolean {
    return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

/** Someone else changed or deleted the record; `current` is the stored record, or null when it was deleted. */
export class ConflictError extends RemoteError {
  constructor(
    readonly kind: RecordKind,
    readonly id: string,
    readonly current: unknown,
  ) {
    super(409, 'conflict', 'Someone else has changed this');
  }
}

/** What the server returns for GET /api/data: the shared data and the version of every record. */
interface SharedData {
  settings: SharedSettings;
  company: Company;
  templates: Template[];
  priceLists: PriceList[];
  versions: { settings: number; company: number; templates: Record<string, number>; priceLists: Record<string, number> };
}

/** A JSON request to the app's own server. */
export async function api<T>(method: string, path: string, body?: unknown, raw = false): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', ...CSRF };
  let text: string | undefined;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    text = typeof body === 'string' ? body : JSON.stringify(body);
  }
  let res: Response;
  try {
    // keepalive lets a small change finish when the page is being closed.
    res = await fetch(path, { method, headers, body: text, credentials: 'same-origin', cache: 'no-store', keepalive: (text?.length ?? 0) < 60_000 });
  } catch {
    throw new RemoteError(0, 'network', 'The server cannot be reached');
  }
  if (res.status === 204) return undefined as T;
  if (raw && res.ok) return (await res.text()) as T;
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new RemoteError(res.status, typeof data.error === 'string' ? data.error : 'error', typeof data.message === 'string' ? data.message : res.statusText, data);
  return data as T;
}

const shared = ({ language: _personal, ...rest }: Settings): SharedSettings => rest;

/** JSON with the keys of every object sorted, to compare values whatever order their keys were written in. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v,
  );

/** The language the person has chosen in this browser, or null. */
export function savedLanguage(): Language | null {
  try {
    const value = localStorage.getItem(LANGUAGE_KEY);
    return LANGUAGES.includes(value as Language) ? (value as Language) : null;
  } catch {
    return null;
  }
}

/** Saves the person's language in this browser. */
export function saveLanguage(language: Language): void {
  try {
    localStorage.setItem(LANGUAGE_KEY, language);
  } catch {
    // Storage may be unavailable (private browsing); the language then lasts until the page is closed.
  }
}

export class RemoteDatabase implements DataStorage {
  readonly shared = true;
  private versions = new Map<string, number>();
  /** The shared settings as last stored on the server, to tell a change of the personal language from a shared change. */
  private storedSettings = '';
  private language: Language;

  /** `language` is used until the person chooses one in this browser. */
  constructor(language: Language) {
    this.language = savedLanguage() ?? language;
  }

  private apply(data: SharedData): AppData {
    this.versions = new Map<string, number>([
      [`settings:${SINGLE}`, data.versions.settings],
      [`company:${SINGLE}`, data.versions.company],
      ...Object.entries(data.versions.templates).map(([id, v]) => [`templates:${id}`, v] as const),
      ...Object.entries(data.versions.priceLists).map(([id, v]) => [`priceLists:${id}`, v] as const),
    ]);
    this.storedSettings = canonical(data.settings);
    return { settings: { language: this.language, ...data.settings }, company: data.company, templates: data.templates, priceLists: data.priceLists };
  }

  /** The server always has data: it creates the default settings for the first person. */
  async load(): Promise<AppData> {
    return this.apply(await api<SharedData>('GET', '/api/data'));
  }

  private async put(kind: RecordKind, id: string, data: unknown): Promise<void> {
    const key = `${kind}:${id}`;
    try {
      const res = await api<{ version: number }>('PUT', `/api/${kind}/${encodeURIComponent(id)}`, { data, version: this.versions.get(key) ?? 0 });
      this.versions.set(key, res.version);
    } catch (e) {
      if (e instanceof RemoteError && e.status === 409) {
        const current = (e.body.current ?? null) as { data: unknown; version: number } | null;
        if (current) this.versions.set(key, current.version);
        else this.versions.delete(key);
        if (kind === 'settings' && current) this.storedSettings = canonical(current.data);
        throw new ConflictError(kind, id, current?.data ?? null);
      }
      throw e;
    }
  }

  private async remove(kind: RecordKind, id: string): Promise<void> {
    await api('DELETE', `/api/${kind}/${encodeURIComponent(id)}`);
    this.versions.delete(`${kind}:${id}`);
  }

  putList(list: PriceList): Promise<void> {
    return this.put('priceLists', list.id, list);
  }

  deleteList(id: string): Promise<void> {
    return this.remove('priceLists', id);
  }

  putTemplate(template: Template): Promise<void> {
    return this.put('templates', template.id, template);
  }

  deleteTemplate(id: string): Promise<void> {
    return this.remove('templates', id);
  }

  /** The language is kept in this browser; the rest goes to the server only when it has changed. */
  async putSettings(settings: Settings): Promise<void> {
    this.language = settings.language;
    saveLanguage(settings.language);
    const json = canonical(shared(settings));
    if (json === this.storedSettings) return;
    await this.put('settings', SINGLE, shared(settings));
    this.storedSettings = json;
  }

  putCompany(company: Company): Promise<void> {
    return this.put('company', SINGLE, company);
  }

  /** Imports a backup on the server (administrators): it replaces all shared data in one transaction. */
  async replaceAll(data: AppData): Promise<AppData> {
    // The language stays the person's own, whatever the backup file says.
    return this.apply(await api<SharedData>('POST', '/api/backup', JSON.stringify(createBackup(data))));
  }

  /** The backup file of all shared data, as the server makes it. */
  backupText(): Promise<string> {
    return api<string>('GET', '/api/backup', undefined, true);
  }
}
