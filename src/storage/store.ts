// The application state and its persistence. Changes update the state at once and are written to IndexedDB (or to
// the server in server mode) shortly after (typing in a field does not write on every key press). flush() writes
// everything pending, and runs when the page is hidden or closed.

import { BUILT_IN_TEMPLATES, DEFAULT_TEMPLATE_ID, copyPriceList, initialData, isBuiltInTemplateId } from '../domain/defaults';
import { nowIso } from '../domain/ids';
import type { AppData, Company, Language, PriceList, Settings, SharedSettings, Template } from '../domain/types';
import { Database, type DataStorage } from './db';
import { ConflictError, RemoteError } from './remote';

export type SaveStatus = 'saved' | 'saving' | 'error';

/**
 * Why the last save failed: the storage or the server could not be reached (`failed`, tried again automatically in
 * server mode), the session has ended, the role does not allow the change, or the server refused the data.
 */
export type SaveProblem = 'failed' | 'session' | 'forbidden' | 'invalid';

export interface StoreState {
  data: AppData;
  status: SaveStatus;
  problem: SaveProblem | null;
  /** How many changes were replaced with someone else's newer version (server mode); the interface tells the user. */
  conflicts: number;
}

/** A failed write of server mode is tried again after this many milliseconds, if trying again can help. */
export const RETRY_DELAY = 5000;

function problemOf(error: unknown): SaveProblem {
  if (!(error instanceof RemoteError) || error.retryable) return 'failed';
  if (error.status === 401) return 'session';
  if (error.status === 403) return 'forbidden';
  return 'invalid';
}

const replaceById = <T extends { id: string }>(items: T[], id: string, item: T | null): T[] =>
  item ? (items.some((x) => x.id === id) ? items.map((x) => (x.id === id ? item : x)) : [...items, item]) : items.filter((x) => x.id !== id);

export class AppStore {
  private state: StoreState;
  private readonly listeners = new Set<() => void>();
  private readonly pending = new Map<string, () => Promise<void>>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly db: DataStorage,
    data: AppData,
    private readonly delay = 300,
  ) {
    this.state = { data, status: 'saved', problem: null, conflicts: 0 };
  }

  /** True when other people share the data (server mode). */
  get shared(): boolean {
    return this.db.shared;
  }

  /** The storage, for what only server mode has (such as the server's backup file). */
  get storage(): DataStorage {
    return this.db;
  }

  /** Opens the database and loads the saved data, or starts with defaults in the given language. */
  static async open(language: Language, db?: DataStorage, delay?: number): Promise<AppStore> {
    const database = db ?? (await Database.open());
    const saved = await database.load();
    if (saved) return new AppStore(database, saved, delay);
    const data = initialData(language);
    await database.replaceAll(data);
    return new AppStore(database, data, delay);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): StoreState => this.state;

  get data(): AppData {
    return this.state.data;
  }

  /** Built-in templates first, then the user's own. */
  get templates(): Template[] {
    return [...BUILT_IN_TEMPLATES, ...this.state.data.templates];
  }

  templateFor(id: string): Template {
    return this.templates.find((t) => t.id === id) ?? BUILT_IN_TEMPLATES[0]!;
  }

  private update(change: Partial<StoreState>): void {
    this.state = { ...this.state, ...change };
    for (const l of this.listeners) l();
  }

  private set(data: AppData, status = this.state.status): void {
    this.update(status === 'error' ? { data, status } : { data, status, problem: null });
  }

  private setStatus(status: SaveStatus): void {
    if (status !== this.state.status) this.set(this.state.data, status);
  }

  private schedule(key: string, write: () => Promise<void>): void {
    this.pending.set(key, write);
    this.setStatus('saving');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delay);
  }

  /**
   * Writes all pending changes. Resolves when they are stored, or when writing failed (the status then says so).
   * In server mode, a change that someone else has made meanwhile replaces this one, and a write that failed because
   * the server could not be reached stays pending and is tried again.
   */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    const writes = [...this.pending.entries()];
    this.pending.clear();
    this.writing = this.writing.then(async () => {
      const results = await Promise.allSettled(writes.map(([, write]) => write()));
      let problem: SaveProblem | null = null;
      results.forEach((result, i) => {
        if (result.status === 'fulfilled') return;
        const [key, write] = writes[i]!;
        if (result.reason instanceof ConflictError) {
          // A newer change of the same record would overwrite the other person's change: show theirs instead.
          this.pending.delete(key);
          this.applyConflict(result.reason);
          return;
        }
        problem = problemOf(result.reason);
        if (result.reason instanceof RemoteError && result.reason.retryable && !this.pending.has(key)) this.pending.set(key, write);
      });
      if (problem) {
        this.update({ status: 'error', problem });
        if (this.pending.size > 0) this.timer = setTimeout(() => void this.flush(), RETRY_DELAY);
      } else if (this.pending.size === 0) this.update({ status: 'saved', problem: null });
    });
    return this.writing;
  }

  /** Shows the stored version of a record that someone else has changed or deleted. */
  private applyConflict({ kind, id, current }: ConflictError): void {
    const data = this.data;
    let next = data;
    if (kind === 'priceLists') next = { ...data, priceLists: replaceById(data.priceLists, id, current as PriceList | null) };
    else if (kind === 'templates') next = { ...data, templates: replaceById(data.templates, id, current as Template | null) };
    else if (kind === 'company' && current) next = { ...data, company: current as Company };
    else if (kind === 'settings' && current) next = { ...data, settings: { ...(current as SharedSettings), language: data.settings.language } };
    this.update({ data: next, conflicts: this.state.conflicts + 1 });
  }

  /**
   * Loads other people's changes (server mode). Nothing is replaced while a change of this browser is waiting to be
   * saved or could not be saved.
   */
  async refresh(): Promise<void> {
    if (!this.db.shared) return;
    await this.flush();
    if (this.pending.size > 0 || this.state.status !== 'saved') return;
    let data: AppData | null;
    try {
      data = await this.db.load();
    } catch (e) {
      if (problemOf(e) === 'session') this.update({ status: 'error', problem: 'session' });
      return;
    }
    if (data && this.pending.size === 0 && this.state.status === 'saved') this.set(data);
  }

  /** Discards changes that could not be saved and loads the stored data again. */
  async reload(): Promise<void> {
    clearTimeout(this.timer);
    this.pending.clear();
    await this.writing;
    const data = await this.db.load();
    if (data) this.update({ data, status: 'saved', problem: null });
  }

  // Price lists

  addList(list: PriceList): void {
    this.set({ ...this.data, priceLists: [...this.data.priceLists, list] });
    this.schedule(`list:${list.id}`, () => this.db.putList(list));
  }

  updateList(id: string, change: (list: PriceList) => PriceList): void {
    const current = this.data.priceLists.find((l) => l.id === id);
    if (!current) return;
    const list = { ...change(current), id, updatedAt: nowIso() };
    this.set({ ...this.data, priceLists: this.data.priceLists.map((l) => (l.id === id ? list : l)) });
    this.schedule(`list:${id}`, () => this.db.putList(list));
  }

  duplicateList(id: string, name: string): PriceList | undefined {
    const current = this.data.priceLists.find((l) => l.id === id);
    if (!current) return undefined;
    const copy = copyPriceList(current, name);
    this.addList(copy);
    return copy;
  }

  deleteList(id: string): void {
    this.set({ ...this.data, priceLists: this.data.priceLists.filter((l) => l.id !== id) });
    this.schedule(`list:${id}`, () => this.db.deleteList(id));
  }

  // Templates

  saveTemplate(template: Template): void {
    if (isBuiltInTemplateId(template.id)) return;
    const own = { ...template, builtIn: false };
    const exists = this.data.templates.some((t) => t.id === own.id);
    const templates = exists ? this.data.templates.map((t) => (t.id === own.id ? own : t)) : [...this.data.templates, own];
    this.set({ ...this.data, templates });
    this.schedule(`template:${own.id}`, () => this.db.putTemplate(own));
  }

  /** Deletes a template. Price lists that used it switch to the default template. */
  deleteTemplate(id: string): void {
    if (isBuiltInTemplateId(id)) return;
    const settings = this.data.settings.defaultTemplateId === id ? { ...this.data.settings, defaultTemplateId: DEFAULT_TEMPLATE_ID } : this.data.settings;
    const affected = this.data.priceLists.filter((l) => l.templateId === id).map((l) => ({ ...l, templateId: settings.defaultTemplateId }));
    this.set({
      ...this.data,
      settings,
      templates: this.data.templates.filter((t) => t.id !== id),
      priceLists: this.data.priceLists.map((l) => affected.find((a) => a.id === l.id) ?? l),
    });
    this.schedule(`template:${id}`, () => this.db.deleteTemplate(id));
    this.schedule('settings', () => this.db.putSettings(settings));
    for (const list of affected) this.schedule(`list:${list.id}`, () => this.db.putList(list));
  }

  // Company and settings

  updateCompany(change: (company: Company) => Company): void {
    const company = change(this.data.company);
    this.set({ ...this.data, company });
    this.schedule('company', () => this.db.putCompany(company));
  }

  updateSettings(change: (settings: Settings) => Settings): void {
    const settings = change(this.data.settings);
    this.set({ ...this.data, settings });
    this.schedule('settings', () => this.db.putSettings(settings));
  }

  /** True when a VAT rate is used by a row in any price list. */
  isVatRateUsed(id: string): boolean {
    return this.data.priceLists.some((l) => l.categories.some((c) => c.rows.some((r) => r.vatRateId === id)));
  }

  /** Replaces all data, for example from a backup. Written at once, in one transaction. */
  async replaceAll(data: AppData): Promise<void> {
    await this.flush();
    this.setStatus('saving');
    let stored: AppData | void;
    try {
      stored = await this.db.replaceAll(data);
    } catch (e) {
      this.update({ status: 'error', problem: problemOf(e) });
      throw e;
    }
    // The server checks the data again (for example, unknown templates become the default): show what it stored.
    this.set(stored ?? data, 'saved');
  }
}
