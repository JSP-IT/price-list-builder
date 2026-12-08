// The organisation's data in server mode: the records of the backup format (shared settings, company details, own
// templates and price lists) as JSON documents with a version each. Every write is validated with the backup
// import's validation, and a write that names an older version than the stored one is refused (409), so that two
// people cannot overwrite each other's changes unnoticed.
import type { Db } from '../db/database.ts';
import { transaction } from '../db/database.ts';
import { HttpError, roleRank } from '../http.ts';
import type { Role, SessionUser } from '../auth/sessions.ts';
import {
  BackupError,
  ID_PATTERN,
  LIMITS,
  createBackup,
  defaultSettings,
  emptyCompany,
  validateCompany,
  validatePriceList,
  validateSharedSettings,
  validateTemplate,
  type AppData,
  type Company,
  type Language,
  type PriceList,
  type SharedSettings,
  type Template,
} from '../shared.ts';

export const KINDS = ['settings', 'company', 'templates', 'priceLists'] as const;
export type Kind = (typeof KINDS)[number];

/** The id of the single settings and company records. */
export const SINGLE_ID = 'default';

/** The role a change of each kind needs: organisation-wide settings and company details are for administrators. */
export const WRITE_ROLE: Record<Kind, Role> = { settings: 'admin', company: 'admin', templates: 'editor', priceLists: 'editor' };

export interface Versions {
  settings: number;
  company: number;
  templates: Record<string, number>;
  priceLists: Record<string, number>;
}

/** Everything the client's database loads, without the personal language, and the version of every record. */
export interface SharedData {
  settings: SharedSettings;
  company: Company;
  templates: Template[];
  priceLists: PriceList[];
  versions: Versions;
}

export interface StoredRecord {
  data: unknown;
  version: number;
}

interface Row {
  kind: Kind;
  id: string;
  data: string;
  version: number;
}

/** A validation error of the shared validation as a 400 answer with the path of the field. */
export function invalid(err: unknown): never {
  if (err instanceof BackupError) {
    const message = err.code === 'tooLarge' ? 'The file is too large' : err.code === 'invalid' ? `Invalid value at ${err.path}` : 'Not a valid backup file';
    throw new HttpError(err.code === 'tooLarge' ? 413 : 400, message, err.code, err.path ? { path: err.path } : {});
  }
  throw err;
}

export class RecordStore {
  private readonly db: Db;
  private readonly now: () => Date;

  constructor(db: Db, now: () => Date) {
    this.db = db;
    this.now = now;
  }

  private row(kind: Kind, id: string): Row | undefined {
    return this.db.prepare('SELECT kind, id, data, version FROM records WHERE kind = ? AND id = ?').get(kind, id) as Row | undefined;
  }

  private rows(kind: Kind): Row[] {
    return this.db.prepare('SELECT kind, id, data, version FROM records WHERE kind = ? ORDER BY rowid').all(kind) as unknown as Row[];
  }

  private count(kind: Kind): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM records WHERE kind = ?').get(kind) as { n: number }).n;
  }

  private insert(kind: Kind, id: string, data: unknown, version: number, userId: number | null, created?: { at: string; by: number | null }): void {
    const ts = this.now().toISOString();
    this.db
      .prepare('INSERT INTO records (kind, id, data, version, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(kind, id, JSON.stringify(data), version, created?.at ?? ts, created?.by ?? userId, ts, userId);
  }

  /**
   * Creates the shared settings and the (empty) company details when they do not exist yet, so that the first person
   * finds a working app. The VAT rate descriptions are in that person's language.
   */
  ensureDefaults(language: Language): void {
    if (this.row('settings', SINGLE_ID) && this.row('company', SINGLE_ID)) return;
    transaction(this.db, () => {
      if (!this.row('settings', SINGLE_ID)) {
        const { language: _personal, ...shared } = defaultSettings(language);
        this.insert('settings', SINGLE_ID, shared, 1, null);
      }
      if (!this.row('company', SINGLE_ID)) this.insert('company', SINGLE_ID, emptyCompany(), 1, null);
    });
  }

  private settings(): SharedSettings {
    const row = this.row('settings', SINGLE_ID);
    if (!row) throw new Error('The shared settings are missing');
    return JSON.parse(row.data) as SharedSettings;
  }

  private templateIds(): string[] {
    return (this.db.prepare("SELECT id FROM records WHERE kind = 'templates'").all() as { id: string }[]).map((r) => r.id);
  }

  /** Everything, as the client loads it. */
  load(language: Language): SharedData {
    this.ensureDefaults(language);
    return transaction(this.db, () => {
      const settings = this.row('settings', SINGLE_ID)!;
      const company = this.row('company', SINGLE_ID)!;
      const templates = this.rows('templates');
      const priceLists = this.rows('priceLists');
      return {
        settings: JSON.parse(settings.data) as SharedSettings,
        company: JSON.parse(company.data) as Company,
        templates: templates.map((r) => JSON.parse(r.data) as Template),
        priceLists: priceLists.map((r) => JSON.parse(r.data) as PriceList),
        versions: {
          settings: settings.version,
          company: company.version,
          templates: Object.fromEntries(templates.map((r) => [r.id, r.version])),
          priceLists: Object.fromEntries(priceLists.map((r) => [r.id, r.version])),
        },
      };
    });
  }

  /** The backup file of all shared data. The language of a backup's settings is the person's own. */
  backup(language: Language) {
    const { versions: _versions, settings, ...rest } = this.load(language);
    const data: AppData = { settings: { language, ...settings }, ...rest };
    return createBackup(data);
  }

  /**
   * Stores a record if `version` is the stored version (0 for a new record). Returns the stored data and its new
   * version. Throws 400 for invalid data, 403 for a role that may not change it and 409 with the current record when
   * someone else has changed or deleted it.
   */
  async put(kind: Kind, id: string, value: unknown, version: number, user: SessionUser, language: Language): Promise<StoredRecord> {
    if (roleRank(user.role) < roleRank(WRITE_ROLE[kind])) throw new HttpError(403, 'You do not have permission to do this', 'forbidden');
    const single = kind === 'settings' || kind === 'company';
    if (single ? id !== SINGLE_ID : !ID_PATTERN.test(id)) throw new HttpError(404, 'Not found', 'not_found');
    this.ensureDefaults(language);
    // The logo is decoded asynchronously; everything else is checked in the same transaction as the write.
    const company = kind === 'company' ? await validateCompany(value).catch(invalid) : null;

    return transaction(this.db, () => {
      let data: SharedSettings | Company | Template | PriceList;
      try {
        if (kind === 'settings') data = validateSharedSettings(value, this.templateIds());
        else if (kind === 'company') data = company!;
        else if (kind === 'templates') data = validateTemplate(value);
        else data = validatePriceList(value, this.settings(), this.templateIds());
      } catch (err) {
        invalid(err);
      }
      if (!single && (data as Template | PriceList).id !== id) throw new HttpError(400, 'The id does not match the address', 'invalid', { path: `${kind}.id` });
      if (kind === 'settings') this.checkVatRatesInUse(data as SharedSettings);

      const current = this.row(kind, id);
      if ((current?.version ?? 0) !== version) {
        throw new HttpError(409, 'Someone else has changed this', 'conflict', {
          current: current ? { data: JSON.parse(current.data), version: current.version } : null,
        });
      }
      if (current) {
        // Settings or company details that the demo data filled in become the organisation's own once someone
        // changes them, so removing the demo data keeps them. Demo price lists and templates stay demo data.
        const keep = single ? ', demo = 0, demo_original = NULL' : '';
        this.db
          .prepare(`UPDATE records SET data = ?, version = version + 1, updated_at = ?, updated_by = ?${keep} WHERE kind = ? AND id = ?`)
          .run(JSON.stringify(data), this.now().toISOString(), user.id, kind, id);
        return { data, version: current.version + 1 };
      }
      const limit = kind === 'templates' ? LIMITS.templates : LIMITS.priceLists;
      if (this.count(kind) >= limit) throw new HttpError(400, `At most ${limit} ${kind} can be stored`, 'limit');
      this.insert(kind, id, data, 1, user.id);
      return { data, version: 1 };
    });
  }

  /** A VAT rate that a price list uses cannot be removed: that would leave the list's rows without a rate. */
  private checkVatRatesInUse(settings: SharedSettings): void {
    const ids = new Set(settings.vatRates.map((v) => v.id));
    for (const row of this.rows('priceLists')) {
      const list = JSON.parse(row.data) as PriceList;
      if (list.categories.some((c) => c.rows.some((r) => !ids.has(r.vatRateId)))) {
        throw new HttpError(400, 'A VAT rate that a price list uses cannot be removed', 'vat_rate_in_use', { path: 'settings.vatRates' });
      }
    }
  }

  /** Deletes an own template or a price list. Deleting the default template changes the settings: administrators only. */
  delete(kind: Kind, id: string, user: SessionUser): void {
    if (kind !== 'templates' && kind !== 'priceLists') throw new HttpError(405, 'This cannot be deleted', 'not_allowed');
    if (roleRank(user.role) < roleRank(WRITE_ROLE[kind])) throw new HttpError(403, 'You do not have permission to do this', 'forbidden');
    transaction(this.db, () => {
      if (kind === 'templates' && user.role !== 'admin' && this.row('settings', SINGLE_ID) && this.settings().defaultTemplateId === id) {
        throw new HttpError(403, 'Only an administrator can delete the default template', 'forbidden');
      }
      this.db.prepare('DELETE FROM records WHERE kind = ? AND id = ?').run(kind, id);
    });
  }

  /**
   * Replaces all shared data with validated backup data, in one transaction. Records that existed before keep their
   * creation time and get a higher version, so that a stale copy in someone's browser cannot overwrite them.
   */
  replaceAll(data: AppData, user: SessionUser): void {
    transaction(this.db, () => {
      const old = new Map(
        (this.db.prepare('SELECT kind, id, version, created_at, created_by FROM records').all() as {
          kind: Kind;
          id: string;
          version: number;
          created_at: string;
          created_by: number | null;
        }[]).map((r) => [`${r.kind}:${r.id}`, r]),
      );
      this.db.prepare('DELETE FROM records').run();
      const put = (kind: Kind, id: string, value: unknown) => {
        const before = old.get(`${kind}:${id}`);
        this.insert(kind, id, value, (before?.version ?? 0) + 1, user.id, before ? { at: before.created_at, by: before.created_by } : undefined);
      };
      const { language: _personal, ...settings } = data.settings;
      put('settings', SINGLE_ID, settings);
      put('company', SINGLE_ID, data.company);
      for (const t of data.templates) put('templates', t.id, t);
      for (const l of data.priceLists) put('priceLists', l.id, l);
    });
  }
}
