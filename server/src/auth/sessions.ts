// Server-side sessions. The browser holds a random token in an HttpOnly cookie; only its SHA-256 hash is stored.
import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '../db/database.ts';

export const SESSION_COOKIE = 'plb_session';

/** The app's roles, from least to most privileged. */
export const ROLES = ['viewer', 'editor', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export interface SessionUser {
  id: number;
  email: string;
  name: string;
  role: Role;
}

export interface SessionPolicy {
  idleMinutes: number;
  maxHours: number;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Creates a session and returns the raw token. The provider's ID token is kept for signing out there. */
export function createSession(db: Db, userId: number, policy: SessionPolicy, now: Date, idToken: string): string {
  const token = randomBytes(32).toString('base64url');
  const created = now.toISOString();
  const expires = new Date(now.getTime() + policy.maxHours * 3_600_000).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, id_token) VALUES (?, ?, ?, ?, ?, ?)').run(
    hashToken(token),
    userId,
    created,
    created,
    expires,
    idToken,
  );
  // Opportunistic cleanup of expired sessions.
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(created);
  return token;
}

/** Resolves a session token to its active user, or null. Refreshes the idle timer. */
export function resolveSession(db: Db, token: string, policy: SessionPolicy, now: Date): SessionUser | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const hash = hashToken(token);
  const row = db
    .prepare(
      `SELECT s.last_seen_at, s.expires_at, u.id, u.email, u.name, u.role, u.disabled
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?`,
    )
    .get(hash) as (SessionUser & { last_seen_at: string; expires_at: string; disabled: number }) | undefined;
  if (!row) return null;
  const idleLimit = new Date(row.last_seen_at).getTime() + policy.idleMinutes * 60_000;
  if (row.disabled || now.toISOString() >= row.expires_at || now.getTime() >= idleLimit) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
    return null;
  }
  // Write at most once a minute to keep reads cheap.
  if (now.getTime() - new Date(row.last_seen_at).getTime() > 60_000) {
    db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(now.toISOString(), hash);
  }
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

/** The provider's ID token of a session, for signing out there. */
export function sessionIdToken(db: Db, token: string): string {
  const row = db.prepare('SELECT id_token FROM sessions WHERE token_hash = ?').get(hashToken(token)) as { id_token: string } | undefined;
  return row?.id_token ?? '';
}

/** Ends a session. The person's provider tokens go with its row. */
export function deleteSession(db: Db, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

/** The SHA-256 hash that stands for a session in the database, e.g. as a key that holds no secret. */
export function sessionKey(token: string): string {
  return hashToken(token);
}

/** The sealed provider tokens of a session (see tokens.ts), or '' when it has none or does not exist. */
export function sessionSuiteTokens(db: Db, token: string): string {
  const row = db.prepare('SELECT suite_tokens FROM sessions WHERE token_hash = ?').get(hashToken(token)) as { suite_tokens: string } | undefined;
  return row?.suite_tokens ?? '';
}

/** Stores a session's sealed provider tokens ('' discards them), and a newer ID token when the provider sent one. */
export function setSessionSuiteTokens(db: Db, token: string, sealed: string, idToken?: string): void {
  if (idToken) db.prepare('UPDATE sessions SET suite_tokens = ?, id_token = ? WHERE token_hash = ?').run(sealed, idToken, hashToken(token));
  else db.prepare('UPDATE sessions SET suite_tokens = ? WHERE token_hash = ?').run(sealed, hashToken(token));
}
