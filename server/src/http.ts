import type { FastifyRequest } from 'fastify';
import type { Config } from './config.ts';
import type { Db } from './db/database.ts';
import type { OidcClient, PendingLogins } from './auth/oidc.ts';
import { ROLES, SESSION_COOKIE, type Role, type SessionUser } from './auth/sessions.ts';
import type { RecordStore } from './services/records.ts';
import type { SessionTokens } from './auth/tokens.ts';
import type { SuiteBar } from './services/suite-bar.ts';

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null;
    sessionToken: string | null;
  }
}

/** What the routes of server mode work with. */
export interface AppContext {
  config: Config;
  db: Db;
  now: () => Date;
  oidc: OidcClient;
  pendingLogins: PendingLogins;
  records: RecordStore;
  /**
   * The person's provider tokens, kept with the session for calls to the suite's dashboard; null without SUITE_URL:
   * then no tokens are kept.
   */
  tokens: SessionTokens | null;
  /** The suite bar (the bell's count and the administrators' messages) from the dashboard; null without SUITE_URL. */
  suiteBar: SuiteBar | null;
}

/** Header every state-changing API request must carry. Browsers cannot send it cross-site without CORS. */
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_VALUE = 'price-list-builder';

export class HttpError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly extra: Record<string, unknown>;

  constructor(statusCode: number, message: string, code = 'error', extra: Record<string, unknown> = {}) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.extra = extra;
  }
}

export function requireUser(req: FastifyRequest): SessionUser {
  if (!req.user) throw new HttpError(401, 'Authentication required', 'unauthenticated');
  return req.user;
}

export const roleRank = (role: Role) => ROLES.indexOf(role);

/** The signed-in user if their role is at least `role`; 401 or 403 otherwise. */
export function requireRole(req: FastifyRequest, role: Role): SessionUser {
  const user = requireUser(req);
  if (roleRank(user.role) < roleRank(role)) throw new HttpError(403, 'You do not have permission to do this', 'forbidden');
  return user;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k && !(k in out)) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

/** A cookie for the whole app: HttpOnly, Path=/, Secure like the app's other cookies. */
export function cookie(name: string, value: string, config: Config, maxAgeSeconds: number, sameSite: 'Strict' | 'Lax', path = '/'): string {
  const attrs = [`${name}=${value}`, `Path=${path}`, 'HttpOnly', `SameSite=${sameSite}`, `Max-Age=${maxAgeSeconds}`];
  if (config.cookieSecure) attrs.push('Secure');
  return attrs.join('; ');
}

export function sessionCookie(token: string, config: Config, maxAgeSeconds: number): string {
  return cookie(SESSION_COOKIE, token, config, maxAgeSeconds, 'Strict');
}
