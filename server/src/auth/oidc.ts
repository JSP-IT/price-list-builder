// Single sign-on through an OpenID Connect provider, such as the Keycloak of JSP-IT Business Suite: the authorization
// code flow with PKCE, state and nonce (openid-client), and checking the provider's access tokens for the suite's
// summary endpoint (jose). See the suite's integration contract, version 1.
import { randomBytes } from 'node:crypto';
import * as oidc from 'openid-client';
import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload, type JWTVerifyResult } from 'jose';
import type { OidcConfig } from '../config.ts';
import type { Language } from '../shared.ts';

/** A person as the provider describes them in a verified token. */
export interface Identity {
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string;
  /** The person's roles for this app's client (`resource_access.<client id>.roles`). */
  roles: string[];
}

/** The provider could not be reached (discovery failed); the person should try again later. */
export class OidcUnavailableError extends Error {}

/** A logout token that is not valid; the message tells why and holds nothing of the token's contents. */
export class LogoutTokenError extends Error {}

const LOGOUT_EVENT = 'http://schemas.openid.net/event/backchannel-logout';

/** The provider refused a refresh token (expired, revoked or used already): only signing in again helps. */
export class RefreshRefusedError extends Error {}

/** The access and refresh token of a token response, with the access token's lifetime in seconds if the provider said. */
export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  expiresIn: number | undefined;
}

function tokenSet(tokens: oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers, refreshToken = ''): TokenSet {
  return { accessToken: tokens.access_token, refreshToken: tokens.refresh_token ?? refreshToken, expiresIn: tokens.expiresIn() };
}

/**
 * Maps the token's roles to the app's role: matching is case-insensitive, unknown roles are ignored and the most
 * privileged known role wins. `ranked` lists the app's roles from least to most privileged. Returns null when the
 * person has no role in the app.
 */
export function roleFromToken<R extends string>(roles: readonly string[], ranked: readonly R[]): R | null {
  let best = -1;
  for (const r of roles) best = Math.max(best, ranked.indexOf(r.trim().toLowerCase() as R));
  return best < 0 ? null : ranked[best]!;
}

/** Reads the identity from verified token claims. */
export function identityFromClaims(claims: JWTPayload | oidc.IDToken, clientId: string): Identity {
  const c = claims as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const access = c.resource_access as Record<string, { roles?: unknown }> | undefined;
  const roles = access?.[clientId]?.roles;
  return {
    subject: str(c.sub),
    email: str(c.email).toLowerCase(),
    // Some providers send email_verified as a string.
    emailVerified: c.email_verified === true || c.email_verified === 'true',
    name: str(c.name) || str(c.preferred_username),
    roles: Array.isArray(roles) ? roles.filter((r): r is string => typeof r === 'string') : [],
  };
}

/** Random URL-safe string with 32 bytes of entropy. */
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

/** A sign-in that waits for the provider's callback. */
export interface PendingLogin {
  state: string;
  nonce: string;
  verifier: string;
  next: string;
  /** The language chosen in the suite (`lang` of the sign-in address), or null. */
  lang: Language | null;
  created: number;
}

const PENDING_TTL_MS = 10 * 60_000;
const MAX_PENDING = 10_000;

/** Pending sign-ins, kept in memory for ten minutes. Each state works once. */
export class PendingLogins {
  private readonly items = new Map<string, PendingLogin>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  /** Records a new pending sign-in, or returns null when too many are waiting. */
  begin(next: string, lang: Language | null = null): PendingLogin | null {
    const now = this.now();
    if (this.items.size >= MAX_PENDING) {
      for (const [k, v] of this.items) if (now - v.created > PENDING_TTL_MS) this.items.delete(k);
      if (this.items.size >= MAX_PENDING) return null;
    }
    const item = { state: randomToken(), nonce: randomToken(), verifier: oidc.randomPKCECodeVerifier(), next, lang, created: now };
    this.items.set(item.state, item);
    return item;
  }

  /** Takes the pending sign-in of a state; null when unknown, used or expired. */
  finish(state: string): PendingLogin | null {
    const item = this.items.get(state);
    if (!item) return null;
    this.items.delete(state);
    return this.now() - item.created > PENDING_TTL_MS ? null : item;
  }
}

/** A local path to return to after sign-in: it starts with a single "/"; anything else gives "/". */
export function safeNext(next: unknown): string {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
  if (/[\u0000-\u001F\u007F]/.test(next) || next.length > 2000) return '/';
  return next;
}

const ACCESS_TOKEN_ALGORITHMS = ['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512', 'EdDSA'];

/**
 * Talks to the provider. Discovery happens on first use and is retried until it works, so the app can start before
 * the provider is ready.
 */
export class OidcClient {
  readonly settings: OidcConfig;
  private configuration: Promise<oidc.Configuration> | null = null;
  private jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

  constructor(settings: OidcConfig) {
    this.settings = settings;
  }

  /** The provider's scheme, host and port. */
  get issuerOrigin(): string {
    return new URL(this.settings.issuer).origin;
  }

  private discover(): Promise<oidc.Configuration> {
    if (!this.configuration) {
      const { issuer, clientId, clientSecret } = this.settings;
      // ID token signatures are checked against the provider's key set (jwks_uri). Plain http is allowed only for an
      // http:// issuer, i.e. a test or development set-up.
      const execute = [oidc.enableNonRepudiationChecks];
      if (issuer.startsWith('http://')) execute.push(oidc.allowInsecureRequests);
      this.configuration = oidc.discovery(new URL(issuer), clientId, clientSecret, undefined, { execute, timeout: 10 });
      this.configuration.catch(() => {
        this.configuration = null;
      });
    }
    return this.configuration.catch((err: unknown) => {
      throw new OidcUnavailableError(`OpenID Connect discovery failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  }

  /** The provider's sign-in address for a pending sign-in (authorization code flow with PKCE). */
  async authorizationUrl(pending: PendingLogin): Promise<string> {
    const config = await this.discover();
    return oidc.buildAuthorizationUrl(config, {
      redirect_uri: this.settings.redirectUri,
      scope: 'openid profile email',
      state: pending.state,
      nonce: pending.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(pending.verifier),
      code_challenge_method: 'S256',
      // The provider's own pages in the same language.
      ...(pending.lang ? { ui_locales: pending.lang } : {}),
    }).href;
  }

  /**
   * Finishes sign-in: exchanges the callback's code and returns the identity from the ID token, checked for its
   * signature, issuer, audience, expiry and nonce, the raw ID token for signing out later, and the person's access and
   * refresh token for calls to the suite's dashboard.
   */
  async finish(callbackQuery: string, pending: PendingLogin): Promise<{ identity: Identity; idToken: string; tokens: TokenSet }> {
    const config = await this.discover();
    // The redirect URI sent to the token endpoint comes from this URL, so build it from the public base URL.
    const url = new URL(this.settings.redirectUri);
    url.search = callbackQuery;
    const tokens = await oidc.authorizationCodeGrant(config, url, {
      pkceCodeVerifier: pending.verifier,
      expectedState: pending.state,
      expectedNonce: pending.nonce,
      idTokenExpected: true,
    });
    const claims = tokens.claims();
    if (!claims || !tokens.id_token) throw new Error('No ID token in the token response');
    return { identity: identityFromClaims(claims, this.settings.clientId), idToken: tokens.id_token, tokens: tokenSet(tokens) };
  }

  /**
   * New tokens for a refresh token (grant_type=refresh_token, with the client id and secret). A refresh token the
   * provider refuses gives RefreshRefusedError; an unreachable provider gives OidcUnavailableError or a network error.
   * The refresh token is kept when the provider sends no new one.
   */
  async refresh(refreshToken: string): Promise<{ tokens: TokenSet; idToken: string | undefined }> {
    const config = await this.discover();
    try {
      const tokens = await oidc.refreshTokenGrant(config, refreshToken);
      return { tokens: tokenSet(tokens, refreshToken), idToken: tokens.id_token };
    } catch (err) {
      // invalid_grant and the like; a 5xx is the provider failing, not a refusal.
      if (err instanceof oidc.ResponseBodyError && err.status >= 400 && err.status < 500) throw new RefreshRefusedError(err.error);
      throw err;
    }
  }

  /** Checks a token of the provider: signature, issuer, expiry and that its audience includes this app's client. */
  private async verify(token: string, requiredClaims: string[], maxTokenAge?: string): Promise<JWTVerifyResult> {
    const config = await this.discover();
    const metadata = config.serverMetadata();
    if (!metadata.jwks_uri) throw new OidcUnavailableError('The provider publishes no jwks_uri');
    // Kept, so an unknown key id makes the app fetch the keys again at most every 30 seconds.
    this.jwks ??= createRemoteJWKSet(new URL(metadata.jwks_uri));
    return jwtVerify(token, this.jwks, {
      issuer: metadata.issuer,
      audience: this.settings.clientId,
      algorithms: ACCESS_TOKEN_ALGORITHMS,
      requiredClaims,
      clockTolerance: 30,
      ...(maxTokenAge ? { maxTokenAge } : {}),
    });
  }

  /** Checks a bearer access token and returns the person. */
  async verifyAccessToken(token: string): Promise<Identity> {
    const { payload } = await this.verify(token, ['exp', 'sub']);
    return identityFromClaims(payload, this.settings.clientId);
  }

  /**
   * Checks a logout token (OpenID Connect Back-Channel Logout 1.0) and returns the provider's session it ends, or the
   * person when it names no session. The required event and the refused nonce keep ID and access tokens out. Throws
   * LogoutTokenError when the token is not valid and OidcUnavailableError when the provider's keys cannot be fetched.
   */
  async verifyLogoutToken(token: string): Promise<{ sid: string; subject: string }> {
    let payload: JWTPayload;
    try {
      // The age also refuses a token that is dated in the future.
      ({ payload } = await this.verify(token, ['exp', 'iat'], '1h'));
    } catch (err) {
      if (err instanceof OidcUnavailableError) throw err;
      const { JOSEError, JWKSInvalid, JWKSTimeout } = errors;
      // The plain JOSEError is jose's "the key set did not answer 200"; anything else that is not jose's is the network.
      if (!(err instanceof JOSEError) || err.code === JOSEError.code || err instanceof JWKSTimeout || err instanceof JWKSInvalid) {
        throw new OidcUnavailableError('The keys of the provider cannot be fetched');
      }
      throw new LogoutTokenError(err.message);
    }
    const events = payload.events as Record<string, unknown> | null | undefined;
    const event = typeof events === 'object' ? events?.[LOGOUT_EVENT] : undefined;
    if (typeof event !== 'object' || event === null) throw new LogoutTokenError('not a logout token');
    if ('nonce' in payload) throw new LogoutTokenError('a logout token has no nonce');
    const { sid = '', sub = '' } = payload;
    if (typeof sid !== 'string' || typeof sub !== 'string' || !(sid || sub)) throw new LogoutTokenError('no session or person');
    return { sid, subject: sub };
  }

  /** The provider's sign-out address with the ID token as a hint, or null if the provider has none. */
  async logoutUrl(idToken: string): Promise<string | null> {
    try {
      const config = await this.discover();
      if (!config.serverMetadata().end_session_endpoint) return null;
      return oidc.buildEndSessionUrl(config, {
        id_token_hint: idToken,
        post_logout_redirect_uri: this.settings.postLogoutRedirectUri,
      }).href;
    } catch {
      return null;
    }
  }
}
