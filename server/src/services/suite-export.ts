// Moving the organisation's data to another JSP-IT Business Suite installation: the export document of GET
// /api/suite/export and its import with POST /api/suite/import (integration contract version 1).
//
// `data` is the backup format (src/io/backup.ts) without the personal language, and every record carries the users
// who created and last changed it (`createdBy`, `updatedBy`) as refs into `users`. The import validates it with the
// backup import's own parseBackup. Records keep their ids and their order; their versions start again at 1.
import type { Db } from '../db/database.ts';
import { transaction } from '../db/database.ts';
import { APP_ID, APP_VERSION } from '../config.ts';
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  BackupError,
  DEFAULT_TEMPLATE_ID,
  parseBackup,
  type AppData,
  type Company,
  type PriceList,
  type SharedSettings,
  type Template,
} from '../shared.ts';
import { removeDemo } from './demo.ts';
import { SINGLE_ID } from './records.ts';

export const EXPORT_FORMAT = `${APP_ID}-suite-export`;
export const EXPORT_FORMAT_VERSION = 1;

/** A person in the export document. The email address is the identity across installations. */
export interface ExportUser {
  ref: string;
  email: string;
  name: string;
  active: boolean;
  /** Per-person settings: the app keeps none on the server (the language stays in the browser). */
  prefs: Record<string, never>;
}

type Ref = string | null;
type WithRefs<T> = T & { createdBy: Ref; updatedBy: Ref };

export interface ExportData {
  format: typeof BACKUP_FORMAT;
  version: number;
  settings: WithRefs<SharedSettings>;
  company: WithRefs<Company>;
  templates: WithRefs<Template>[];
  priceLists: WithRefs<PriceList>[];
}

/** The number of exported records of the main kinds; the settings and company details are always one each. */
export interface Counts {
  templates: number;
  priceLists: number;
}

export interface ExportDocument {
  contract: 1;
  app: typeof APP_ID;
  format: typeof EXPORT_FORMAT;
  formatVersion: number;
  appVersion: string;
  exportedAt: string;
  users: ExportUser[];
  data: ExportData;
  counts: Counts;
}

interface RecordRow {
  kind: 'settings' | 'company' | 'templates' | 'priceLists';
  id: string;
  data: string;
  demo: number;
  demo_original: string | null;
  created_by: number | null;
  updated_by: number | null;
}

const refOf = (id: number) => `u${id}`;

/**
 * The export document: the organisation's own data as it would be after DELETE /api/suite/demo (removeDemo), without
 * changing anything. Settings and company details that the demo filled in are exported as they were before it;
 * settings and own price lists that use a demo template get the template removing the demo would give them. Demo
 * people are left out. Deterministic apart from exportedAt: the records are in the order they were stored.
 * `ensureDefaults` creates the settings and company details first, as opening the app would.
 */
export function exportDocument(db: Db, now: Date, ensureDefaults: () => void): ExportDocument {
  ensureDefaults();
  return transaction(db, () => {
    const rows = db
      .prepare('SELECT kind, id, data, demo, demo_original, created_by, updated_by FROM records ORDER BY rowid')
      .all() as unknown as RecordRow[];
    const users = db.prepare('SELECT id, email, name, disabled FROM users WHERE demo = 0 ORDER BY id').all() as {
      id: number;
      email: string;
      name: string;
      disabled: number;
    }[];
    const known = new Set(users.map((u) => u.id));
    const refs = (row: RecordRow) => ({
      createdBy: row.created_by !== null && known.has(row.created_by) ? refOf(row.created_by) : null,
      updatedBy: row.updated_by !== null && known.has(row.updated_by) ? refOf(row.updated_by) : null,
    });
    const demoTemplates = new Set(rows.filter((r) => r.kind === 'templates' && r.demo).map((r) => r.id));
    // Settings or company details that the demo filled in: their earlier data. Who changed that last is not kept, so
    // the creator stands for both.
    const single = (kind: 'settings' | 'company') => {
      const row = rows.find((r) => r.kind === kind && r.id === SINGLE_ID)!;
      if (!row.demo) return { row, data: JSON.parse(row.data) as Record<string, unknown> };
      return { row: { ...row, updated_by: row.created_by }, data: JSON.parse(row.demo_original ?? row.data) as Record<string, unknown> };
    };

    const settingsRecord = single('settings');
    const settings = settingsRecord.data as unknown as SharedSettings;
    if (demoTemplates.has(settings.defaultTemplateId)) settings.defaultTemplateId = DEFAULT_TEMPLATE_ID;
    const companyRecord = single('company');
    const own = (kind: 'templates' | 'priceLists') => rows.filter((r) => r.kind === kind && !r.demo);
    const templates = own('templates').map((r) => ({ ...(JSON.parse(r.data) as Template), ...refs(r) }));
    const priceLists = own('priceLists').map((r) => {
      const list = JSON.parse(r.data) as PriceList;
      return { ...list, templateId: demoTemplates.has(list.templateId) ? settings.defaultTemplateId : list.templateId, ...refs(r) };
    });

    return {
      contract: 1,
      app: APP_ID,
      format: EXPORT_FORMAT,
      formatVersion: EXPORT_FORMAT_VERSION,
      appVersion: APP_VERSION,
      exportedAt: now.toISOString(),
      users: users.map((u) => ({ ref: refOf(u.id), email: u.email.toLowerCase(), name: u.name, active: !u.disabled, prefs: {} })),
      data: {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        settings: { ...settings, ...refs(settingsRecord.row) },
        company: { ...(companyRecord.data as unknown as Company), ...refs(companyRecord.row) },
        templates,
        priceLists,
      },
      counts: { templates: templates.length, priceLists: priceLists.length },
    };
  });
}

/**
 * The own records that make the app non-empty, per kind: own templates and price lists. The shared settings and
 * company details do not count (an import replaces them), nor do users or demo data.
 */
export function blockingCounts(db: Db): Partial<Counts> {
  const rows = db
    .prepare("SELECT kind, COUNT(*) AS n FROM records WHERE demo = 0 AND kind IN ('templates', 'priceLists') GROUP BY kind ORDER BY kind")
    .all() as { kind: keyof Counts; n: number }[];
  return Object.fromEntries(rows.filter((r) => r.n > 0).map((r) => [r.kind, r.n]));
}

/** The id of the export imported last, or null. */
export function importedFrom(db: Db): string | null {
  return (db.prepare('SELECT export_id FROM suite_import WHERE id = 1').get() as { export_id: string } | undefined)?.export_id ?? null;
}

/** An import refused: the status and the body of the answer. */
export class ImportError extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;

  constructor(status: number, body: Record<string, unknown>) {
    super(String(body.detail ?? body.error));
    this.status = status;
    this.body = body;
  }
}

const invalid = (detail: string) => new ImportError(400, { error: 'invalid_document', detail });
const unsupported = () => new ImportError(400, { error: 'unsupported_format' });

type RecordRefs = { createdBy: Ref; updatedBy: Ref };

/** A validated import request. */
export interface ImportRequest {
  exportId: string;
  users: Omit<ExportUser, 'prefs'>[];
  data: AppData;
  /** The refs of the users who created and last changed each record: `settings`, `company`, `templates:<id>`, `priceLists:<id>`. */
  refs: Map<string, RecordRefs>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const CONTROL = /[\u0000-\u001f\u007f]/;
const EXPORT_ID = /^[A-Za-z0-9_.:-]{1,100}$/;
const EMAIL = /^[^\s@]+@[^\s@]+$/;

function readUrlRewrites(value: unknown): void {
  if (value === undefined || value === null) return;
  if (!Array.isArray(value) || value.length > 100) throw invalid('urlRewrites');
  value.forEach((r, i) => {
    if (!isObject(r)) throw invalid(`urlRewrites[${i}]`);
    for (const key of ['from', 'to'] as const) {
      const v = r[key];
      if (typeof v !== 'string' || v.length > 2000 || !/^https?:\/\/\S+$/i.test(v)) throw invalid(`urlRewrites[${i}].${key}`);
    }
  });
}

/**
 * Checks an import request completely before anything is written: the envelope, the users, the data with the backup
 * import's validation (parseBackup, logo included), and every user ref. Throws ImportError (400).
 */
export async function readImport(body: unknown): Promise<ImportRequest> {
  if (!isObject(body)) throw invalid('body');
  if (body.contract !== 1) throw invalid('contract');
  if (typeof body.exportId !== 'string' || !EXPORT_ID.test(body.exportId)) throw invalid('exportId');
  // The app stores no addresses of other apps, so there is nothing to rewrite; the list is still checked.
  readUrlRewrites(body.urlRewrites);
  const doc = body.document;
  if (!isObject(doc)) throw invalid('document');
  if (doc.format !== EXPORT_FORMAT) throw unsupported();
  if (typeof doc.formatVersion !== 'number' || !Number.isInteger(doc.formatVersion) || doc.formatVersion < 1) throw invalid('document.formatVersion');
  if (doc.formatVersion > EXPORT_FORMAT_VERSION) throw unsupported();

  if (!Array.isArray(doc.users) || doc.users.length > 100_000) throw invalid('document.users');
  const userRefs = new Set<string>();
  const emails = new Set<string>();
  const users = doc.users.map((u: unknown, i: number) => {
    const at = `document.users[${i}]`;
    if (!isObject(u)) throw invalid(at);
    const { ref, email, name, active, prefs } = u;
    if (typeof ref !== 'string' || ref.length < 1 || ref.length > 100 || userRefs.has(ref)) throw invalid(`${at}.ref`);
    if (typeof email !== 'string' || email.length > 254 || !EMAIL.test(email) || emails.has(email.toLowerCase())) throw invalid(`${at}.email`);
    if (typeof name !== 'string' || name.length > 200 || CONTROL.test(name)) throw invalid(`${at}.name`);
    if (typeof active !== 'boolean') throw invalid(`${at}.active`);
    if (prefs !== undefined && !isObject(prefs)) throw invalid(`${at}.prefs`);
    userRefs.add(ref);
    emails.add(email.toLowerCase());
    return { ref, email: email.toLowerCase(), name: name.trim(), active };
  });

  const data = doc.data;
  if (!isObject(data)) throw invalid('document.data');
  if (data.format !== BACKUP_FORMAT) throw invalid('document.data.format');
  if (typeof data.version !== 'number' || !Number.isInteger(data.version) || data.version < 1) throw invalid('document.data.version');
  if (data.version > BACKUP_VERSION) throw unsupported();
  if (!isObject(data.settings)) throw invalid('document.data.settings');

  // The refs, read where they are before the records are validated.
  const refs = new Map<string, RecordRefs>();
  const readRefs = (record: unknown, path: string): RecordRefs => {
    const read = (key: 'createdBy' | 'updatedBy'): Ref => {
      const v = isObject(record) ? record[key] : undefined;
      if (v === undefined || v === null) return null;
      if (typeof v !== 'string' || !userRefs.has(v)) throw invalid(`${path}.${key}`);
      return v;
    };
    return { createdBy: read('createdBy'), updatedBy: read('updatedBy') };
  };
  refs.set('settings', readRefs(data.settings, 'document.data.settings'));
  refs.set('company', readRefs(data.company, 'document.data.company'));
  for (const kind of ['templates', 'priceLists'] as const) {
    const list = data[kind];
    if (!Array.isArray(list)) continue; // parseBackup names it.
    list.forEach((record, i) => {
      const id = isObject(record) ? record.id : undefined;
      const own = readRefs(record, `document.data.${kind}[${i}]`);
      if (typeof id === 'string') refs.set(`${kind}:${id}`, own);
    });
  }

  // The personal language is not part of the export; parseBackup needs one and it is not stored.
  const backup = { format: BACKUP_FORMAT, version: data.version, settings: { ...data.settings, language: 'en' }, company: data.company, templates: data.templates, priceLists: data.priceLists };
  let parsed: AppData;
  try {
    parsed = await parseBackup(JSON.stringify(backup));
  } catch (err) {
    if (err instanceof BackupError) throw invalid(err.path ? `document.data.${err.path}` : `document.data (${err.code})`);
    throw err;
  }
  // parseBackup leaves out built-in templates; an export never has them.
  if (Array.isArray(data.templates) && parsed.templates.length !== data.templates.length) throw invalid('document.data.templates');
  return { exportId: body.exportId, users, data: parsed, refs };
}

export interface ImportResult {
  contract: 1;
  app: typeof APP_ID;
  imported: Counts;
  users: { matched: number; created: number };
}

/**
 * Imports a validated request in one transaction: refuses an app that is not empty (409), removes the demo data as
 * DELETE /api/suite/demo does, replaces the settings and company details, links or creates the users and stores the
 * records with their own ids. Nothing is sent to anyone.
 */
export function importDocument(db: Db, request: ImportRequest, adminId: number, now: Date): ImportResult {
  const ts = now.toISOString();
  return transaction(db, () => {
    const blocking = blockingCounts(db);
    if (Object.keys(blocking).length) throw new ImportError(409, { error: 'not_empty', blocking });
    removeDemo(db, adminId, now);
    db.prepare('DELETE FROM records').run();

    // People: the local user with the same email address, or a new user without a sign-in, with the lowest role. The
    // provider links them at their first single sign-on and gives them their role then.
    const ids = new Map<string, number>();
    let matched = 0;
    const find = db.prepare('SELECT id FROM users WHERE email = ?');
    const create = db.prepare(
      'INSERT INTO users (oidc_subject, email, name, role, disabled, demo, created_at, updated_at) VALUES (NULL, ?, ?, ?, ?, 0, ?, ?)',
    );
    for (const u of request.users) {
      const local = find.get(u.email) as { id: number } | undefined;
      if (local) matched += 1;
      const id = local ? local.id : Number(create.run(u.email, u.name.slice(0, 120) || u.email, 'viewer', u.active ? 0 : 1, ts, ts).lastInsertRowid);
      ids.set(u.ref, id);
    }
    const userId = (ref: Ref) => (ref === null ? null : ids.get(ref)!);

    const insert = db.prepare(
      'INSERT INTO records (kind, id, data, version, created_at, created_by, updated_at, updated_by, demo, demo_original) VALUES (?, ?, ?, 1, ?, ?, ?, ?, 0, NULL)',
    );
    const put = (kind: string, id: string, value: unknown, key: string, created = ts, updated = ts) => {
      const r = request.refs.get(key) ?? { createdBy: null, updatedBy: null };
      insert.run(kind, id, JSON.stringify(value), created, userId(r.createdBy), updated, userId(r.updatedBy));
    };
    const { language: _personal, ...settings } = request.data.settings;
    put('settings', SINGLE_ID, settings, 'settings');
    put('company', SINGLE_ID, request.data.company, 'company');
    for (const t of request.data.templates) put('templates', t.id, t, `templates:${t.id}`);
    // Price lists know when they were created and changed: the dashboard's feed counts on it.
    for (const l of request.data.priceLists) put('priceLists', l.id, l, `priceLists:${l.id}`, l.createdAt, l.updatedAt);

    db.prepare(
      'INSERT INTO suite_import (id, export_id, imported_at, imported_by) VALUES (1, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET export_id = excluded.export_id, imported_at = excluded.imported_at, imported_by = excluded.imported_by',
    ).run(request.exportId, ts, adminId);

    return {
      contract: 1,
      app: APP_ID,
      imported: { templates: request.data.templates.length, priceLists: request.data.priceLists.length },
      users: { matched, created: request.users.length - matched },
    };
  });
}
