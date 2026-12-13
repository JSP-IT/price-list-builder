// The signed-in person's own tokens from the single sign-on provider, kept with their server-side session so that the
// app can call the JSP-IT Business Suite dashboard on their behalf (the suite bar: the bell and the messages).
//
// - The access token, the refresh token and the access token's expiry are stored in the session's row, sealed with
//   AES-256-GCM under a key derived from the client secret, so a copy of the database alone reveals no usable token.
//   The session's hash is bound to the sealed value, so it cannot be moved to another session.
// - They never reach the browser and are never logged. Signing out, the session ending and the person being
//   deactivated delete the row, and the tokens with it.
// - Before a call, an access token that expires within 30 seconds is refreshed at the provider's token endpoint.
//   Refreshes are serialized per session, so parallel calls never use one refresh token twice.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import type { Db } from '../db/database.ts';
import { OidcUnavailableError, RefreshRefusedError, type OidcClient, type TokenSet } from './oidc.ts';
import { sessionKey, sessionSuiteTokens, setSessionSuiteTokens } from './sessions.ts';

export interface ProviderTokens {
  accessToken: string;
  refreshToken: string;
  /** When the access token expires, in milliseconds since the epoch. */
  expiresAt: number;
}

/** An access token that expires within this time is refreshed before it is used. */
export const REFRESH_MARGIN_MS = 30_000;
/** The lifetime assumed when the provider tells none and the token is not a readable JWT. */
const DEFAULT_LIFETIME_S = 60;
const MAX_TOKEN_LENGTH = 16_384;

/** Seals and opens provider tokens with a key derived from the client secret. */
export class TokenSealer {
  private readonly key: Buffer;

  constructor(clientSecret: string) {
    this.key = Buffer.from(hkdfSync('sha256', clientSecret, 'price-list-builder', 'session provider tokens v1', 32));
  }

  seal(tokens: ProviderTokens, bound: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(bound));
    const data = Buffer.concat([cipher.update(JSON.stringify([tokens.accessToken, tokens.refreshToken, tokens.expiresAt]), 'utf8'), cipher.final()]);
    return `v1.${iv.toString('base64url')}.${Buffer.concat([data, cipher.getAuthTag()]).toString('base64url')}`;
  }

  /** The tokens, or null when there are none or they cannot be opened (e.g. after the client secret changed). */
  open(sealed: string, bound: string): ProviderTokens | null {
    const [version, iv, body] = sealed.split('.');
    if (version !== 'v1' || !iv || !body) return null;
    try {
      const raw = Buffer.from(body, 'base64url');
      if (raw.length < 17) return null;
      const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64url'));
      decipher.setAAD(Buffer.from(bound));
      decipher.setAuthTag(raw.subarray(raw.length - 16));
      const text = Buffer.concat([decipher.update(raw.subarray(0, raw.length - 16)), decipher.final()]).toString('utf8');
      const [accessToken, refreshToken, expiresAt] = JSON.parse(text) as unknown[];
      if (typeof accessToken !== 'string' || !accessToken || typeof refreshToken !== 'string' || typeof expiresAt !== 'number') return null;
      return { accessToken, refreshToken, expiresAt };
    } catch {
      return null;
    }
  }
}

/** The expiry of a JWT access token (its `exp`), or null when it is not one. */
function jwtExpiry(token: string): number | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as { exp?: unknown };
    return typeof payload.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

/** Tokens to keep from a token response received at `now`. */
export function toProviderTokens(set: TokenSet, now: number): ProviderTokens | null {
  if (!set.accessToken || set.accessToken.length > MAX_TOKEN_LENGTH || set.refreshToken.length > MAX_TOKEN_LENGTH) return null;
  const lifetime = set.expiresIn !== undefined && Number.isFinite(set.expiresIn) ? set.expiresIn * 1000 : null;
  const expiresAt = lifetime !== null ? now + lifetime : (jwtExpiry(set.accessToken) ?? now + DEFAULT_LIFETIME_S * 1000);
  return { accessToken: set.accessToken, refreshToken: set.refreshToken, expiresAt };
}

export interface TokenLog {
  warn(obj: object, msg: string): void;
  info(obj: object, msg: string): void;
}

/** Keeps, refreshes and hands out the provider tokens of sessions. */
export class SessionTokens {
  private readonly db: Db;
  private readonly oidc: OidcClient;
  private readonly sealer: TokenSealer;
  private readonly now: () => Date;
  /** The work in progress per session (by its hash): each call waits for the one before it. */
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(db: Db, oidc: OidcClient, clientSecret: string, now: () => Date) {
    this.db = db;
    this.oidc = oidc;
    this.sealer = new TokenSealer(clientSecret);
    this.now = now;
  }

  /** Keeps the tokens of a sign-in with the new session. */
  keep(sessionToken: string, set: TokenSet): void {
    const tokens = toProviderTokens(set, this.now().getTime());
    setSessionSuiteTokens(this.db, sessionToken, tokens ? this.sealer.seal(tokens, sessionKey(sessionToken)) : '');
  }

  /** The tokens kept for a session, or null. */
  read(sessionToken: string): ProviderTokens | null {
    const sealed = sessionSuiteTokens(this.db, sessionToken);
    return sealed ? this.sealer.open(sealed, sessionKey(sessionToken)) : null;
  }

  /**
   * A usable access token of the session: the kept one, or a new one from the provider when it expires within 30
   * seconds. Null means there is none to use: no token (a session from before this version), no refresh token, or the
   * refresh failed. Calls for one session run one after another, so only the first of several parallel calls
   * refreshes and the others use its new token.
   */
  accessToken(sessionToken: string, log?: TokenLog): Promise<string | null> {
    const key = sessionKey(sessionToken);
    const run = (this.queues.get(key) ?? Promise.resolve()).then(() => this.current(sessionToken, log));
    const settled = run.catch(() => null);
    this.queues.set(key, settled);
    void settled.then(() => {
      if (this.queues.get(key) === settled) this.queues.delete(key);
    });
    return run;
  }

  private async current(sessionToken: string, log?: TokenLog): Promise<string | null> {
    const tokens = this.read(sessionToken);
    if (!tokens) return null;
    const now = this.now().getTime();
    if (tokens.expiresAt - now > REFRESH_MARGIN_MS) return tokens.accessToken;
    if (!tokens.refreshToken) {
      setSessionSuiteTokens(this.db, sessionToken, '');
      return null;
    }
    try {
      const result = await this.oidc.refresh(tokens.refreshToken);
      const fresh = toProviderTokens(result.tokens, this.now().getTime());
      if (!fresh) throw new RefreshRefusedError('unusable token response');
      // The session may have ended (signed out) while the provider answered: then nothing is stored.
      setSessionSuiteTokens(this.db, sessionToken, this.sealer.seal(fresh, sessionKey(sessionToken)), result.idToken);
      return fresh.accessToken;
    } catch (err) {
      if (err instanceof RefreshRefusedError) {
        // The refresh token is dead (expired, revoked or the provider session ended): forget the tokens.
        log?.info({ reason: err.message }, 'the provider refused to refresh the access token');
        setSessionSuiteTokens(this.db, sessionToken, '');
      } else {
        // The provider did not answer: keep the tokens and try again on the next call.
        log?.warn({ reason: err instanceof OidcUnavailableError ? 'discovery' : err instanceof Error ? err.name : 'error' }, 'could not refresh the access token');
      }
      return null;
    }
  }
}
