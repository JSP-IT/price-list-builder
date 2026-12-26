import type { FastifyInstance, InjectOptions } from 'fastify';
import { expect } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { openDatabase, type Db } from '../src/db/database.ts';
import { CSRF_HEADER, CSRF_VALUE } from '../src/http.ts';
import { SESSION_COOKIE } from '../src/auth/sessions.ts';
import { OIDC_COOKIE } from '../src/routes/sso.ts';
import { person, type Claims, type FakeProvider } from './oidc-provider.ts';

export const CLIENT_ID = 'price-list-builder';
export const PUBLIC_URL = 'https://pricelists.example.test';
export const SUITE_URL = 'https://suite.example.test';

export interface TestApp {
  app: FastifyInstance;
  db: Db;
  config: Config;
  clock: { now: Date };
}

/** The settings of server mode against the fake provider. */
export function serverConfig(provider: FakeProvider, extra: Record<string, string> = {}): Config {
  return {
    ...loadConfig({
      NODE_ENV: 'test',
      OIDC_ISSUER: provider.issuer,
      OIDC_CLIENT_SECRET: 'test-secret',
      OIDC_PROVIDER_NAME: 'Business Suite',
      PUBLIC_URL,
      SUITE_URL,
      ...extra,
    }),
    clientDir: null,
    cookieSecure: false,
  };
}

export async function makeApp(config: Config, now = new Date('2026-12-07T09:00:00')): Promise<TestApp> {
  const db = openDatabase(':memory:');
  const clock = { now };
  const app = await buildApp({ config, db: config.oidc ? db : null, now: () => clock.now });
  return { app, db, config, clock };
}

const cookieOf = (setCookie: string | string[] | undefined, name: string) => ([] as string[]).concat(setCookie ?? []).find((c) => c.startsWith(`${name}=`));
export { cookieOf };

/** A tiny HTTP client that keeps the session cookie and sends the CSRF header, like the web client. */
export class Client {
  cookie = '';
  lang = 'en';
  private readonly app: FastifyInstance;

  constructor(app: FastifyInstance) {
    this.app = app;
  }

  async request(method: InjectOptions['method'], url: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
    const headers: Record<string, string> = { [CSRF_HEADER]: CSRF_VALUE, 'accept-language': this.lang, ...extraHeaders };
    if (this.cookie) headers.cookie = this.cookie;
    const payload = body === undefined ? {} : typeof body === 'string' ? { payload: body, headers: { ...headers, 'content-type': 'application/json' } } : { payload: body as object };
    return this.app.inject({ method, url, headers, ...payload });
  }

  get(url: string) {
    return this.request('GET', url);
  }
  post(url: string, body?: unknown) {
    return this.request('POST', url, body ?? {});
  }
  put(url: string, body: unknown) {
    return this.request('PUT', url, body);
  }
  delete(url: string) {
    return this.request('DELETE', url);
  }
}

/** The browser's side of the authorization code flow, with an ID token made from `claims`. */
export async function signIn(t: TestApp, provider: FakeProvider, claims: Claims | ((nonce: string) => Promise<string>), opts: { lang?: string; next?: string; chosen?: string } = {}) {
  const start = await t.app.inject({ method: 'GET', url: `/auth/oidc/login?next=${encodeURIComponent(opts.next ?? '/#/lists/abc')}${opts.chosen === undefined ? '' : `&lang=${opts.chosen}`}` });
  expect(start.statusCode, start.body).toBe(303);
  const auth = new URL(String(start.headers.location));
  const stateCookie = cookieOf(start.headers['set-cookie'], OIDC_COOKIE)!;
  const q = auth.searchParams;
  const idToken = typeof claims === 'function' ? await claims(q.get('nonce')!) : await provider.sign({ ...claims, nonce: q.get('nonce') });
  const code = `code-${Math.random()}`;
  provider.expectCode(code, idToken, q.get('code_challenge')!);
  const callback = await t.app.inject({
    method: 'GET',
    url: `/auth/oidc/callback?code=${code}&state=${encodeURIComponent(q.get('state')!)}`,
    headers: { cookie: stateCookie.split(';')[0]!, ...(opts.lang ? { 'accept-language': opts.lang } : {}) },
  });
  const session = cookieOf(callback.headers['set-cookie'], SESSION_COOKIE);
  const client = new Client(t.app);
  if (session) client.cookie = session.split(';')[0]!;
  return { start, auth, stateCookie, callback, session, client, state: q.get('state')! };
}

/** A signed-in client with a role. */
export async function as(t: TestApp, provider: FakeProvider, role: 'viewer' | 'editor' | 'admin' | 'none', sub: string = role): Promise<Client> {
  const roles = role === 'none' ? [] : [role];
  const { client, callback } = await signIn(t, provider, person(`sub-${sub}`, `${sub}@example.com`, CLIENT_ID, ...roles));
  expect(callback.statusCode, callback.body).toBe(303);
  return client;
}
