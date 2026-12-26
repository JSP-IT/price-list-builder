// Settings from the environment. Without OIDC_ISSUER the app runs in local mode: the server only serves the web
// client, which keeps its data in the browser. With OIDC_ISSUER it runs in server mode: people sign in through single
// sign-on and the data is stored on the server and shared by the organisation.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Config {
  host: string;
  port: number;
  /** The SQLite database of server mode. Not opened in local mode. */
  databasePath: string;
  /** Directory with the built web client, or null to serve the API only. */
  clientDir: string | null;
  /** Mark cookies Secure. Turn on whenever the app is served over HTTPS. */
  cookieSecure: boolean;
  /** Session lifetime without activity, in minutes. */
  sessionIdleMinutes: number;
  /** Maximum session lifetime, in hours. */
  sessionMaxHours: number;
  logLevel: string;
  /** The app's public base URL without a trailing slash, e.g. https://pricelists.example.com. Required with OIDC. */
  publicUrl: string | null;
  /** Single sign-on (OpenID Connect); null when OIDC_ISSUER is not set, which means local mode. */
  oidc: OidcConfig | null;
  /** Address of the JSP-IT Business Suite dashboard, linked from the app; null hides the link. */
  suiteUrl: string | null;
  /**
   * Address of the dashboard for calls from this server (the suite bar: the bell's count of unread notifications and
   * the administrators' messages): SUITE_INTERNAL_URL, else SUITE_URL. Null without SUITE_URL or without single
   * sign-on: there is no bar then.
   */
  suiteInternalUrl: string | null;
  /** ISOLATED_MODE: no outbound connections at all, so local mode only. */
  isolated: boolean;
  /** Names of the settings that isolated mode ignores; the values are never logged. */
  ignoredSettings: string[];
}

export interface OidcConfig {
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** Name on the sign-in button; null gives a generic translated text. */
  providerName: string | null;
  /** publicUrl + /auth/oidc/callback */
  redirectUri: string;
  /** publicUrl + / */
  postLogoutRedirectUri: string;
}

/** The app's id: its repository name. The client id at the provider when OIDC_CLIENT_ID is not set. */
export const APP_ID = 'price-list-builder';
/** The app's name in each language. */
export const APP_NAMES = { en: 'Price List Builder', fi: 'Hinnastotyökalu' } as const;

/**
 * The app's version, from the server's package.json: the nearest one above this module, both when it runs from the
 * sources (server/src) and when compiled (server/dist/server/src).
 */
export const APP_VERSION: string = (() => {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    try {
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: string; version?: string };
      if (pkg.name === `@${APP_ID}/server` && pkg.version) return pkg.version;
    } catch {
      // No package.json here: look one level up.
    }
    dir = dirname(dir);
  }
  return '0.0.0';
})();

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function int(name: string, value: string | undefined, fallback: number, min: number, max: number, errors: string[]): number {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    errors.push(`${name} must be a whole number between ${min} and ${max}`);
    return fallback;
  }
  return n;
}

/** An http(s) URL without a trailing slash, or null when empty. */
function baseUrl(name: string, value: string | undefined, errors: string[]): string | null {
  const v = value?.trim().replace(/\/+$/, '');
  if (!v) return null;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    errors.push(`${name} must be an absolute http:// or https:// URL`);
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') errors.push(`${name} must start with https:// or http://`);
  else if (url.search || url.hash || url.username || url.password) errors.push(`${name} must not have a query, fragment or user name`);
  return v;
}

/** A secret from NAME, or from the file named by NAME_FILE. */
function secret(env: NodeJS.ProcessEnv, name: string, errors: string[]): string {
  const direct = env[name]?.trim();
  if (direct) return direct;
  const file = env[`${name}_FILE`]?.trim();
  if (!file) return '';
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    errors.push(`${name}_FILE: cannot read ${file}`);
    return '';
  }
}

/** Single sign-on settings of the JSP-IT Business Suite integration contract (version 1). */
function loadSso(env: NodeJS.ProcessEnv, errors: string[]): Pick<Config, 'publicUrl' | 'oidc' | 'suiteUrl' | 'suiteInternalUrl'> {
  const publicUrl = baseUrl('PUBLIC_URL', env.PUBLIC_URL, errors);
  const suiteUrl = baseUrl('SUITE_URL', env.SUITE_URL, errors);
  const suiteInternalUrl = baseUrl('SUITE_INTERNAL_URL', env.SUITE_INTERNAL_URL, errors);
  const issuer = baseUrl('OIDC_ISSUER', env.OIDC_ISSUER, errors);
  // Calls to the dashboard use the signed-in person's token: without single sign-on there is none.
  if (!issuer) return { publicUrl, oidc: null, suiteUrl, suiteInternalUrl: null };
  const clientSecret = secret(env, 'OIDC_CLIENT_SECRET', errors);
  if (!publicUrl) errors.push('PUBLIC_URL is required with OIDC_ISSUER: the sign-in redirect address is built from it');
  if (!clientSecret) errors.push('OIDC_CLIENT_SECRET (or OIDC_CLIENT_SECRET_FILE) is required with OIDC_ISSUER');
  return {
    publicUrl,
    suiteUrl,
    suiteInternalUrl: suiteUrl ? (suiteInternalUrl ?? suiteUrl) : null,
    oidc: {
      issuer,
      clientId: env.OIDC_CLIENT_ID?.trim() || APP_ID,
      clientSecret,
      providerName: env.OIDC_PROVIDER_NAME?.trim() || null,
      redirectUri: `${publicUrl ?? ''}/auth/oidc/callback`,
      postLogoutRedirectUri: `${publicUrl ?? ''}/`,
    },
  };
}

/** Settings that need a connection to another system. Local mode never uses them, and isolated mode tells so. */
const OUTBOUND = [
  'OIDC_CLIENT_ID',
  'OIDC_CLIENT_SECRET',
  'OIDC_CLIENT_SECRET_FILE',
  'OIDC_PROVIDER_NAME',
  'SUITE_URL',
  'SUITE_INTERNAL_URL',
] as const;

/**
 * ISOLATED_MODE is `true` or `false` (the default). Anything else stops the start, so that a typing error never leaves
 * an installation connecting out. Server mode signs people in only through the provider, so it cannot be isolated:
 * the start stops instead of quietly serving local mode, which would hide the organisation's shared data.
 */
function isolation(env: NodeJS.ProcessEnv, errors: string[]): Pick<Config, 'isolated' | 'ignoredSettings'> {
  const value = env.ISOLATED_MODE?.trim() ?? '';
  if (!['', 'true', 'false'].includes(value)) errors.push('ISOLATED_MODE must be true or false');
  if (value !== 'true') return { isolated: false, ignoredSettings: [] };
  if (env.OIDC_ISSUER?.trim()) {
    errors.push(
      'ISOLATED_MODE=true does not work with OIDC_ISSUER: server mode needs connections to the single sign-on provider. ' +
        'Remove OIDC_ISSUER to use local mode, which makes no connections and keeps the data in each browser, or remove ISOLATED_MODE',
    );
  }
  return { isolated: true, ignoredSettings: OUTBOUND.filter((name) => env[name]?.trim()) };
}

/** Reads the settings. Throws with every problem listed when they are invalid, so the server refuses to start. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const errors: string[] = [];
  const config: Config = {
    host: env.HOST?.trim() || (production ? '0.0.0.0' : '127.0.0.1'),
    port: int('PORT', env.PORT, 8080, 1, 65535, errors),
    databasePath: resolve(env.DATABASE_PATH?.trim() || `/data/${APP_ID}.db`),
    clientDir: env.CLIENT_DIR === '' ? null : resolve(env.CLIENT_DIR ?? '../dist'),
    cookieSecure: bool(env.COOKIE_SECURE, production),
    sessionIdleMinutes: int('SESSION_IDLE_MINUTES', env.SESSION_IDLE_MINUTES, 480, 5, 60 * 24 * 30, errors),
    sessionMaxHours: int('SESSION_MAX_HOURS', env.SESSION_MAX_HOURS, 24 * 7, 1, 24 * 90, errors),
    logLevel: env.LOG_LEVEL?.trim() || (production ? 'info' : 'debug'),
    ...isolation(env, errors),
    ...loadSso(env, errors),
  };
  if (errors.length) throw new Error(`Invalid configuration: ${errors.join('; ')}`);
  return config;
}
