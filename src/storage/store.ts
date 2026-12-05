// The application state and its persistence. Changes update the state at once and are written to IndexedDB shortly
// after (typing in a field does not write on every key press). flush() writes everything pending, and runs when the
// page is hidden or closed.

import { BUILT_IN_TEMPLATES, DEFAULT_TEMPLATE_ID, copyPriceList, initialData, isBuiltInTemplateId } from '../domain/defaults';
import { nowIso } from '../domain/ids';
import type { AppData, Company, Language, PriceList, Settings, Template } from '../domain/types';
import { Database } from './db';

export type SaveStatus = 'saved' | 'saving' | 'error';

export interface StoreState {
  data: AppData;
  status: SaveStatus;
}

export class AppStore {
  private state: StoreState;
  private readonly listeners = new Set<() => void>();
  private readonly pending = new Map<string, () => Promise<void>>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly db: Database,
    data: AppData,
    private readonly delay = 300,
  ) {
    this.state = { data, status: 'saved' };
  }

  /** Opens the database and loads the saved data, or starts with defaults in the given language. */
  static async open(language: Language, db?: Database, delay?: number): Promise<AppStore> {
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

  private set(data: AppData, status = this.state.status): void {
    this.state = { data, status };
    for (const l of this.listeners) l();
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

  /** Writes all pending changes. Resolves when they are stored. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    const writes = [...this.pending.values()];
    this.pending.clear();
    this.writing = this.writing
      .then(() => Promise.all(writes.map((w) => w())))
      .then(
        () => {
          if (this.pending.size === 0) this.setStatus('saved');
        },
        () => this.setStatus('error'),
      );
    return this.writing;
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
    try {
      await this.db.replaceAll(data);
    } catch (e) {
      this.setStatus('error');
      throw e;
    }
    this.set(data, 'saved');
  }
}
