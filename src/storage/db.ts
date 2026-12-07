// Storage in the browser's IndexedDB. Nothing leaves the device: there is no server, account or external service.
// (In server mode the same methods are implemented by RemoteDatabase in remote.ts.)

import type { AppData, Company, PriceList, Settings, Template } from '../domain/types';

/** Where the application state is kept: the browser's IndexedDB (local mode) or the server (server mode). */
export interface DataStorage {
  /** True when other people share the data (server mode), so the application loads their changes now and then. */
  readonly shared: boolean;
  /** Reads everything, or null when nothing has been saved yet. */
  load(): Promise<AppData | null>;
  putList(list: PriceList): Promise<void>;
  deleteList(id: string): Promise<void>;
  putTemplate(template: Template): Promise<void>;
  deleteTemplate(id: string): Promise<void>;
  putSettings(settings: Settings): Promise<void>;
  putCompany(company: Company): Promise<void>;
  /** Replaces all data at once: either everything is written or nothing changes. Returns the data as stored, if it differs. */
  replaceAll(data: AppData): Promise<AppData | void>;
}

export const DB_NAME = 'price-list-builder';
const DB_VERSION = 1;

const LISTS = 'priceLists';
const TEMPLATES = 'templates';
const META = 'meta';

type Store = typeof LISTS | typeof TEMPLATES | typeof META;

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export class Database implements DataStorage {
  readonly shared = false;

  private constructor(private readonly db: IDBDatabase) {}

  static async open(name = DB_NAME, factory: IDBFactory = indexedDB): Promise<Database> {
    const req = factory.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      // Version 1. Later versions add their changes below, keyed on the old version.
      if (!db.objectStoreNames.contains(LISTS)) db.createObjectStore(LISTS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(TEMPLATES)) db.createObjectStore(TEMPLATES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    const db = await request(req);
    // Another tab upgrading the database closes this connection instead of blocking the upgrade.
    db.onversionchange = () => db.close();
    return new Database(db);
  }

  close(): void {
    this.db.close();
  }

  /** Reads everything, or null when nothing has been saved yet. */
  async load(): Promise<AppData | null> {
    const tx = this.db.transaction([LISTS, TEMPLATES, META], 'readonly');
    const [priceLists, templates, settings, company] = await Promise.all([
      request(tx.objectStore(LISTS).getAll() as IDBRequest<PriceList[]>),
      request(tx.objectStore(TEMPLATES).getAll() as IDBRequest<Template[]>),
      request(tx.objectStore(META).get('settings') as IDBRequest<Settings | undefined>),
      request(tx.objectStore(META).get('company') as IDBRequest<Company | undefined>),
    ]);
    if (!settings || !company) return null;
    return { settings, company, templates, priceLists };
  }

  private async write(stores: Store[], fn: (tx: IDBTransaction) => void): Promise<void> {
    const tx = this.db.transaction(stores, 'readwrite');
    fn(tx);
    await done(tx);
  }

  putList(list: PriceList): Promise<void> {
    return this.write([LISTS], (tx) => tx.objectStore(LISTS).put(list));
  }

  deleteList(id: string): Promise<void> {
    return this.write([LISTS], (tx) => tx.objectStore(LISTS).delete(id));
  }

  putTemplate(template: Template): Promise<void> {
    return this.write([TEMPLATES], (tx) => tx.objectStore(TEMPLATES).put(template));
  }

  deleteTemplate(id: string): Promise<void> {
    return this.write([TEMPLATES], (tx) => tx.objectStore(TEMPLATES).delete(id));
  }

  putSettings(settings: Settings): Promise<void> {
    return this.write([META], (tx) => tx.objectStore(META).put(settings, 'settings'));
  }

  putCompany(company: Company): Promise<void> {
    return this.write([META], (tx) => tx.objectStore(META).put(company, 'company'));
  }

  /** Replaces all data in one transaction: either everything is written or nothing changes. */
  replaceAll(data: AppData): Promise<void> {
    return this.write([LISTS, TEMPLATES, META], (tx) => {
      const lists = tx.objectStore(LISTS);
      const templates = tx.objectStore(TEMPLATES);
      const meta = tx.objectStore(META);
      lists.clear();
      templates.clear();
      meta.clear();
      for (const list of data.priceLists) lists.put(list);
      for (const template of data.templates) templates.put(template);
      meta.put(data.settings, 'settings');
      meta.put(data.company, 'company');
    });
  }
}
