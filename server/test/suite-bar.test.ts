// The suite bar: this app's server asks the JSP-IT Business Suite dashboard (a fake on a local HTTP server) for the
// person's unread notifications and the administrators' messages with the person's own token, and forwards
// dismissals; the person's tokens are kept sealed in the session and refreshed. No network access.
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { sessionKey } from '../src/auth/sessions.ts';
import { TokenSealer } from '../src/auth/tokens.ts';
import { CSRF_HEADER, CSRF_VALUE } from '../src/http.ts';
import { SUITE_BAR_LIMIT } from '../src/route-limits.ts';
import { BAR_TIMEOUT_MS, parseBar } from '../src/services/suite-bar.ts';
import { as, Client, makeApp, PUBLIC_URL, serverConfig, signIn, SUITE_URL, CLIENT_ID, type TestApp } from './helpers.ts';
import { person, startProvider, type FakeProvider } from './oidc-provider.ts';

interface Received {
  method: string;
  path: string;
  headers: IncomingMessage['headers'];
  body: string;
}
type Answer = { status: number; body?: unknown; raw?: string; delayMs?: number };

interface FakeDashboard {
  url: string;
  received: Received[];
  answers: Map<string, Answer>;
  close(): Promise<void>;
}

async function startDashboard(): Promise<FakeDashboard> {
  const received: Received[] = [];
  const answers = new Map<string, Answer>();
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      const r: Received = { method: req.method ?? '', path: req.url ?? '', headers: req.headers, body };
      received.push(r);
      const answer = answers.get(`${r.method} ${r.path}`) ?? { status: 404, body: { error: 'not_found', message: 'Not found' } };
      const send = () => {
        if (res.destroyed) return;
        if (answer.status === 204) {
          res.writeHead(204);
          res.end();
          return;
        }
        res.writeHead(answer.status, { 'Content-Type': 'application/json' });
        res.end(answer.raw ?? JSON.stringify(answer.body ?? {}));
      };
      if (answer.delayMs) setTimeout(send, answer.delayMs);
      else send();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  // Keep-alive connections would hold close() up.
  server.keepAliveTimeout = 1;
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    received,
    answers,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

const bar = (extra: Record<string, unknown> = {}) => ({
  contract: 1,
  unread: 3,
  unreadText: '3 unread',
  complete: true,
  panelUrl: `${SUITE_URL}/notifications`,
  messages: [{ id: 7, severity: 'warning', text: 'Service break on Saturday from 8 to 10.', link: 'https://status.example.test/', ends: '2026-12-12T08:00:00Z' }],
  ...extra,
});

let provider: FakeProvider;
let dashboard: FakeDashboard;

beforeAll(async () => {
  provider = await startProvider();
  dashboard = await startDashboard();
});
afterAll(async () => {
  await Promise.all([provider.close(), dashboard.close()]);
});
beforeEach(() => {
  Object.assign(provider.tokens, { lifetime: 300, refresh: 'ok', refreshDelayMs: 0, refreshToken: true });
  provider.refreshRequests.length = 0;
});
afterEach(() => {
  dashboard.received.length = 0;
  dashboard.answers.clear();
});

const START = new Date('2026-12-07T09:00:00');

/** An app in server mode whose dashboard (SUITE_INTERNAL_URL) is the fake, or `url`. */
const barApp = (env: Record<string, string> = {}) => makeApp(serverConfig(provider, { SUITE_INTERNAL_URL: dashboard.url, ...env }), new Date(START));

let seq = 0;
/** A signed-in person with their session token and the access token the provider gave them. */
async function signedIn(t: TestApp, role: 'viewer' | 'editor' | 'admin' = 'viewer') {
  const client = await as(t, provider, role, `bar-${++seq}`);
  return { client, accessToken: provider.issued.at(-1)!, sessionToken: client.cookie.slice(client.cookie.indexOf('=') + 1) };
}

const sealed = (t: TestApp) => (t.db.prepare('SELECT suite_tokens FROM sessions').all() as { suite_tokens: string }[]).map((r) => r.suite_tokens);
const sealedOf = (t: TestApp, sessionToken: string) =>
  (t.db.prepare('SELECT suite_tokens FROM sessions WHERE token_hash = ?').get(sessionKey(sessionToken)) as { suite_tokens: string } | undefined)?.suite_tokens;
const barCalls = () => dashboard.received.filter((r) => r.path === '/api/suite-bar');

describe('SUITE_INTERNAL_URL', () => {
  const base = { OIDC_ISSUER: 'https://auth.example.test/realms/suite', OIDC_CLIENT_SECRET: 's', PUBLIC_URL };

  it('falls back to SUITE_URL and is off without SUITE_URL or single sign-on', () => {
    expect(loadConfig({ ...base, SUITE_URL, SUITE_INTERNAL_URL: ' http://portal:8080/ ' }).suiteInternalUrl).toBe('http://portal:8080');
    expect(loadConfig({ ...base, SUITE_URL }).suiteInternalUrl).toBe(SUITE_URL);
    expect(loadConfig({ ...base, SUITE_INTERNAL_URL: 'http://portal:8080' }).suiteInternalUrl).toBeNull();
    expect(loadConfig({ SUITE_URL, SUITE_INTERNAL_URL: 'http://portal:8080' }).suiteInternalUrl).toBeNull();
  });

  it('refuses to start with an address that is not http(s)', () => {
    expect(() => loadConfig({ ...base, SUITE_URL, SUITE_INTERNAL_URL: 'ftp://portal' })).toThrow(/SUITE_INTERNAL_URL must start with https:\/\/ or http:\/\//);
    expect(() => loadConfig({ SUITE_INTERNAL_URL: 'not a url' })).toThrow(/SUITE_INTERNAL_URL must be an absolute/);
    expect(() => loadConfig({ ...base, SUITE_URL, SUITE_INTERNAL_URL: 'http://user:pw@portal' })).toThrow(/SUITE_INTERNAL_URL must not have/);
  });
});

describe('the person’s tokens', () => {
  it('are kept sealed in the server-side session with SUITE_URL, never sent to the browser, and go at sign-out', async () => {
    const t = await barApp();
    const { callback, client } = await signIn(t, provider, person('sub-tokens', 'tokens@example.com', CLIENT_ID, 'viewer'));
    expect(callback.statusCode).toBe(303);
    const [stored] = sealed(t);
    expect(stored).toMatch(/^v1\./);
    expect(stored).not.toContain('access-');
    expect(stored).not.toContain('refresh-');
    const hash = (t.db.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string }).token_hash;
    expect(new TokenSealer('test-secret').open(stored!, hash)).toMatchObject({ accessToken: provider.issued.at(-1), refreshToken: expect.stringMatching(/^refresh-/) });
    // Bound to its session and to the client secret.
    expect(new TokenSealer('test-secret').open(stored!, 'another-session')).toBeNull();
    expect(new TokenSealer('other-secret').open(stored!, hash)).toBeNull();

    dashboard.answers.set('GET /api/suite-bar', { status: 200, body: bar() });
    const answers = [callback, await client.get('/api/auth/status'), await client.get('/api/data'), await client.get('/api/suite-bar')];
    for (const res of answers) expect(`${JSON.stringify(res.headers)}${res.body}`).not.toMatch(/access-\d|refresh-\d/);

    expect((await client.post('/api/auth/logout')).statusCode).toBe(200);
    expect(sealed(t)).toEqual([]);
  });

  it('are not kept without SUITE_URL', async () => {
    const t = await barApp({ SUITE_URL: '', SUITE_INTERNAL_URL: '' });
    await signedIn(t);
    expect(sealed(t)).toEqual(['']);
  });
});

describe('no bar', () => {
  it('without SUITE_URL: 204 and no call', async () => {
    const t = await barApp({ SUITE_URL: '', SUITE_INTERNAL_URL: '' });
    const { client } = await signedIn(t);
    expect((await client.get('/api/auth/status')).json()).toMatchObject({ suiteBar: false, suiteUrl: null });
    const res = await client.get('/api/suite-bar');
    expect(res.statusCode).toBe(204);
    expect(res.headers['cache-control']).toBe('no-store');
    expect((await client.post('/api/suite-bar/messages/7/dismiss')).statusCode).toBe(204);
    expect(dashboard.received).toHaveLength(0);
  });

  it('without single sign-on (local mode): there is no server API at all', async () => {
    const t = await makeApp({ ...loadConfig({ NODE_ENV: 'test', SUITE_URL }), clientDir: null });
    expect((await t.app.inject({ method: 'GET', url: '/api/suite-bar' })).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'GET', url: '/api/config' })).json()).toEqual({ mode: 'local' });
  });

  it('for a session without tokens and for nobody signed in', async () => {
    const t = await barApp();
    const { client } = await signedIn(t);
    expect((await client.get('/api/auth/status')).json()).toMatchObject({ suiteBar: true, suiteUrl: SUITE_URL });
    // A session from before this version has none.
    t.db.prepare("UPDATE sessions SET suite_tokens = ''").run();
    expect((await client.get('/api/suite-bar')).statusCode).toBe(204);
    const anonymous = await t.app.inject({ method: 'GET', url: '/api/suite-bar' });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json()).toMatchObject({ error: 'unauthenticated' });
    expect(dashboard.received).toHaveLength(0);
  });

  it('when the dashboard is down, refuses or answers garbage', async () => {
    const answers: Answer[] = [
      { status: 401, body: { error: 'invalid_token', message: 'x' } },
      { status: 403, body: { error: 'forbidden', message: 'x' } },
      { status: 404, body: { error: 'not_found', message: 'x' } },
      { status: 503, body: { error: 'unavailable', message: 'x' } },
      { status: 200, raw: '<html>not json</html>' },
      { status: 200, body: bar({ contract: 2 }) },
      { status: 200, body: bar({ unread: -1 }) },
      { status: 200, body: bar({ unread: 2.5 }) },
      { status: 200, body: bar({ unread: '3' }) },
      { status: 200, body: [bar()] },
    ];
    for (const answer of answers) {
      const t = await barApp();
      const { client } = await signedIn(t);
      dashboard.answers.set('GET /api/suite-bar', answer);
      const res = await client.get('/api/suite-bar');
      expect(res.statusCode, JSON.stringify(answer)).toBe(204);
      // The session goes on.
      expect((await client.get('/api/data')).statusCode).toBe(200);
    }
    // Not reachable at all.
    const closed = await startDashboard();
    await closed.close();
    const t = await barApp({ SUITE_INTERNAL_URL: closed.url });
    const { client } = await signedIn(t);
    expect((await client.get('/api/suite-bar')).statusCode).toBe(204);
  });

  it('when the dashboard is slow: gives up after 3 seconds', async () => {
    expect(BAR_TIMEOUT_MS).toBe(3000);
    const t = await barApp();
    const { client } = await signedIn(t);
    dashboard.answers.set('GET /api/suite-bar', { status: 200, body: bar(), delayMs: 6000 });
    const started = Date.now();
    const res = await client.get('/api/suite-bar');
    expect(res.statusCode).toBe(204);
    expect(Date.now() - started).toBeGreaterThanOrEqual(2900);
    expect(Date.now() - started).toBeLessThan(5500);
  }, 10_000);
});

describe('the bar', () => {
  it('asks the dashboard with the person’s token and language, and cleans the answer', async () => {
    const t = await barApp();
    const { client, accessToken } = await signedIn(t);
    dashboard.answers.set('GET /api/suite-bar', { status: 200, body: bar() });
    const res = await client.get('/api/suite-bar');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json()).toEqual({
      unread: 3,
      unreadText: '3 unread',
      complete: true,
      panelUrl: `${SUITE_URL}/notifications`,
      messages: [{ id: 7, severity: 'warning', text: 'Service break on Saturday from 8 to 10.', link: 'https://status.example.test/' }],
    });
    expect(res.body).not.toContain(accessToken);
    const call = barCalls()[0]!;
    expect(call.method).toBe('GET');
    expect(call.headers.authorization).toBe(`Bearer ${accessToken}`);
    expect(call.headers['accept-language']).toBe('en');
    expect(call.headers.cookie).toBeUndefined();

    // In Finnish: asked again, in Finnish.
    client.lang = 'fi';
    expect((await client.get('/api/suite-bar')).statusCode).toBe(200);
    expect(barCalls().at(-1)!.headers['accept-language']).toBe('fi');
  });

  it('keeps the answer for a minute per session; a dismissal forgets it', async () => {
    const t = await barApp();
    const { client, accessToken } = await signedIn(t);
    const other = await signedIn(t);
    dashboard.answers.set('GET /api/suite-bar', { status: 200, body: bar() });
    await client.get('/api/suite-bar');
    await client.get('/api/suite-bar');
    expect(barCalls()).toHaveLength(1);
    // Another person's session asks for itself.
    await other.client.get('/api/suite-bar');
    expect(barCalls()).toHaveLength(2);
    expect(barCalls()[1]!.headers.authorization).toBe(`Bearer ${other.accessToken}`);
    t.clock.now = new Date(START.getTime() + 61_000);
    await client.get('/api/suite-bar');
    expect(barCalls()).toHaveLength(3);

    // Dismissing: the CSRF header is needed, like for every change.
    const noCsrf = await t.app.inject({ method: 'POST', url: '/api/suite-bar/messages/7/dismiss', headers: { cookie: client.cookie }, payload: {} });
    expect(noCsrf.statusCode).toBe(403);
    expect(noCsrf.json()).toMatchObject({ error: 'csrf' });
    expect(dashboard.received.filter((r) => r.method === 'POST')).toHaveLength(0);

    dashboard.answers.set('POST /api/suite-bar/messages/7/dismiss', { status: 204 });
    const dismissed = await client.post('/api/suite-bar/messages/7/dismiss');
    expect(dismissed.statusCode).toBe(204);
    expect(dismissed.headers['cache-control']).toBe('no-store');
    const post = dashboard.received.find((r) => r.method === 'POST')!;
    expect(post.path).toBe('/api/suite-bar/messages/7/dismiss');
    expect(post.headers.authorization).toBe(`Bearer ${accessToken}`);
    dashboard.answers.set('GET /api/suite-bar', { status: 200, body: bar({ unread: 2, unreadText: '2 unread', messages: [] }) });
    expect((await client.get('/api/suite-bar')).json()).toMatchObject({ unread: 2, messages: [] });
    expect(barCalls()).toHaveLength(4);
  });

  it('keeps a failed answer for a minute too, so that a busy page does not hammer the dashboard', async () => {
    const t = await barApp();
    const { client } = await signedIn(t);
    dashboard.answers.set('GET /api/suite-bar', { status: 503, body: { error: 'unavailable', message: 'x' } });
    expect((await client.get('/api/suite-bar')).statusCode).toBe(204);
    expect((await client.get('/api/suite-bar')).statusCode).toBe(204);
    expect(barCalls()).toHaveLength(1);
    dashboard.answers.set('GET /api/suite-bar', { status: 200, body: bar() });
    t.clock.now = new Date(START.getTime() + 61_000);
    expect((await client.get('/api/suite-bar')).statusCode).toBe(200);
  });

  it('answers 204 to a dismissal whatever the dashboard does', async () => {
    const t = await barApp();
    const { client } = await signedIn(t);
    dashboard.answers.set('POST /api/suite-bar/messages/8/dismiss', { status: 404, body: { error: 'not_found', message: 'x' } });
    expect((await client.post('/api/suite-bar/messages/8/dismiss')).statusCode).toBe(204);
    expect((await client.post('/api/suite-bar/messages/9/dismiss')).statusCode).toBe(204);
    // An id that is not a positive number is not forwarded.
    for (const id of ['abc', '0', '-1', '1.5', '01']) expect((await client.post(`/api/suite-bar/messages/${id}/dismiss`)).statusCode, id).toBe(204);
    expect(dashboard.received.map((r) => r.path)).toEqual(['/api/suite-bar/messages/8/dismiss', '/api/suite-bar/messages/9/dismiss']);
    const anonymous = await t.app.inject({ method: 'POST', url: '/api/suite-bar/messages/8/dismiss', headers: { [CSRF_HEADER]: CSRF_VALUE }, payload: {} });
    expect(anonymous.statusCode).toBe(401);
  });

  it('refreshes a token that expires within 30 seconds, and shows no bar when the refresh fails', async () => {
    const t = await barApp();
    const { client, accessToken } = await signedIn(t);
    dashboard.answers.set('GET /api/suite-bar', { status: 200, body: bar() });
    // 4 minutes 40 seconds later the token has less than 30 seconds left.
    t.clock.now = new Date(START.getTime() + 280_000);
    expect((await client.get('/api/suite-bar')).statusCode).toBe(200);
    expect(provider.refreshRequests).toHaveLength(1);
    const refresh = provider.refreshRequests[0]!;
    expect(refresh.get('grant_type')).toBe('refresh_token');
    expect(refresh.get('client_id')).toBe(CLIENT_ID);
    expect(refresh.get('client_secret')).toBe('test-secret');
    const fresh = provider.issued.at(-1)!;
    expect(fresh).not.toBe(accessToken);
    expect(barCalls()[0]!.headers.authorization).toBe(`Bearer ${fresh}`);

    // The provider refuses the next refresh: no bar and no sign-in prompt; the tokens are forgotten, the session goes on.
    const second = await signedIn(t);
    t.clock.now = new Date(START.getTime() + 600_000);
    provider.tokens.refresh = 'refuse';
    const res = await second.client.get('/api/suite-bar');
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe('');
    expect(sealedOf(t, second.sessionToken)).toBe('');
    expect((await second.client.get('/api/data')).statusCode).toBe(200);
  });

  it('keeps the tokens when the provider is down, and refreshes them when it is back', async () => {
    const t = await barApp();
    const { client, sessionToken } = await signedIn(t);
    dashboard.answers.set('GET /api/suite-bar', { status: 200, body: bar() });
    t.clock.now = new Date(START.getTime() + 600_000);
    provider.tokens.refresh = 'down';
    expect((await client.get('/api/suite-bar')).statusCode).toBe(204);
    expect(sealedOf(t, sessionToken)).toMatch(/^v1\./);
    provider.tokens.refresh = 'ok';
    // The failed answer is not kept: there was no token to ask with.
    expect((await client.get('/api/suite-bar')).statusCode).toBe(200);
    expect(barCalls()).toHaveLength(1);
  });

  it('refreshes once for parallel requests of one session', async () => {
    const t = await barApp();
    const { client } = await signedIn(t);
    t.clock.now = new Date(START.getTime() + 600_000);
    provider.tokens.refreshDelayMs = 100;
    dashboard.answers.set('GET /api/suite-bar', { status: 200, body: bar() });
    const answers = await Promise.all([1, 2, 3].map(() => client.get('/api/suite-bar')));
    for (const res of answers) expect(res.statusCode).toBe(200);
    expect(provider.refreshRequests).toHaveLength(1);
    expect(barCalls().map((r) => r.headers.authorization)).toEqual([`Bearer ${provider.issued.at(-1)}`]);
  });

  it('limits the rate per client address', async () => {
    const t = await barApp();
    const { client } = await signedIn(t);
    t.db.prepare("UPDATE sessions SET suite_tokens = ''").run();
    const get = () => t.app.inject({ method: 'GET', url: '/api/suite-bar', headers: { cookie: client.cookie }, remoteAddress: '192.0.2.30' });
    for (let i = 0; i < SUITE_BAR_LIMIT.max; i++) expect((await get()).statusCode).toBe(204);
    const limited = await get();
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ error: 'rate_limited' });
    // Another address is not limited.
    expect((await new Client(t.app).get('/api/suite-bar')).statusCode).toBe(401);
  });
});

describe('the language of the suite', () => {
  it('passes on the language of the bar when it is Finnish or English', async () => {
    const t = await barApp();
    const { client } = await signedIn(t);
    dashboard.answers.set('GET /api/suite-bar', { status: 200, body: bar({ language: 'fi' }) });
    expect((await client.get('/api/suite-bar')).json()).toMatchObject({ language: 'fi' });
    // An answer that turns the page to the other language is not kept; one in the page's own language is.
    await client.get('/api/suite-bar');
    expect(barCalls()).toHaveLength(2);
    client.lang = 'fi';
    for (let i = 0; i < 2; i++) await client.get('/api/suite-bar');
    expect(barCalls()).toHaveLength(3);
    for (const language of [undefined, null, 'sv', 'FI', 1, ['fi']]) {
      expect(parseBar(bar({ language }), SUITE_URL, 'en')).not.toHaveProperty('language');
    }
  });

  it('tells the dashboard what the person chose, with their token, and forgets the kept bar', async () => {
    const t = await barApp();
    const { client, accessToken } = await signedIn(t);
    dashboard.answers.set('GET /api/suite-bar', { status: 200, body: bar({ language: 'en' }) });
    dashboard.answers.set('PUT /api/suite-bar/language', { status: 204 });
    await client.get('/api/suite-bar');
    const res = await client.put('/api/suite-bar/language', { language: 'fi' });
    expect(res.statusCode).toBe(204);
    expect(res.headers['cache-control']).toBe('no-store');
    const put = dashboard.received.at(-1)!;
    expect(`${put.method} ${put.path}`).toBe('PUT /api/suite-bar/language');
    expect(put.headers).toMatchObject({ authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' });
    expect(JSON.parse(put.body)).toEqual({ language: 'fi' });
    await client.get('/api/suite-bar');
    expect(barCalls()).toHaveLength(2);
  });

  it('answers 204 when the dashboard fails, and refuses what is not a choice of a signed-in person', async () => {
    const t = await barApp();
    const { client } = await signedIn(t);
    dashboard.answers.set('PUT /api/suite-bar/language', { status: 503, body: { error: 'unavailable' } });
    expect((await client.put('/api/suite-bar/language', { language: 'en' })).statusCode).toBe(204);
    dashboard.received.length = 0;
    expect((await client.put('/api/suite-bar/language', { language: 'sv' })).statusCode).toBe(400);
    const put = (headers: Record<string, string>) => t.app.inject({ method: 'PUT', url: '/api/suite-bar/language', headers, payload: { language: 'fi' } });
    expect((await put({ cookie: client.cookie })).json()).toMatchObject({ error: 'csrf' });
    expect((await put({ [CSRF_HEADER]: CSRF_VALUE })).statusCode).toBe(401);
    expect(dashboard.received).toHaveLength(0);
  });

  it('is told to nobody without SUITE_URL', async () => {
    const t = await barApp({ SUITE_URL: '', SUITE_INTERNAL_URL: '' });
    const { client } = await signedIn(t);
    expect((await client.put('/api/suite-bar/language', { language: 'fi' })).statusCode).toBe(204);
    expect(dashboard.received).toHaveLength(0);
  });
});

describe('checking the dashboard’s answer', () => {
  it('uses panelUrl only under SUITE_URL', () => {
    for (const panelUrl of ['https://evil.example.test/notifications', `${SUITE_URL}.evil.example.test/x`, 'javascript:alert(1)', 42, null]) {
      expect(parseBar(bar({ panelUrl }), SUITE_URL, 'en')!.panelUrl, String(panelUrl)).toBe(`${SUITE_URL}/notifications`);
    }
    expect(parseBar(bar({ panelUrl: `${SUITE_URL}/notifications?app=x` }), SUITE_URL, 'en')!.panelUrl).toBe(`${SUITE_URL}/notifications?app=x`);
  });

  it('drops what is not valid and keeps texts as they are, to be shown escaped', () => {
    const messages = [
      { id: 1, severity: 'danger', text: '<b>Hello</b> & welcome', link: null },
      { id: 0, severity: 'info', text: 'zero id' },
      { id: -2, severity: 'info', text: 'negative id' },
      { id: '3', severity: 'info', text: 'string id' },
      { id: 4, severity: 'info', text: '' },
      { id: 5, severity: 'info', text: 'x'.repeat(501) },
      { id: 6, severity: 'warning', text: 'Bad link', link: 'javascript:alert(1)' },
      { id: 6, severity: 'warning', text: 'Same id again' },
      { id: 7, severity: 'info', text: 'Line\nbreak', link: 'http://status.example.test/' },
      'not an object',
      ...Array.from({ length: 12 }, (_, i) => ({ id: 100 + i, severity: 'info', text: `Message ${i}`, link: null })),
    ];
    const parsed = parseBar(bar({ unread: 150, unreadText: 'x'.repeat(41), complete: 'no', messages }), SUITE_URL, 'fi')!;
    expect(parsed.unread).toBe(150);
    expect(parsed.unreadText).toBe('150 lukematonta');
    expect(parsed.complete).toBe(true);
    expect(parsed.messages).toHaveLength(10);
    expect(parsed.messages.slice(0, 3)).toEqual([
      { id: 1, severity: 'info', text: '<b>Hello</b> & welcome', link: null },
      { id: 6, severity: 'warning', text: 'Bad link', link: null },
      { id: 7, severity: 'info', text: 'Line break', link: 'http://status.example.test/' },
    ]);
    expect(parseBar(bar({ complete: false, messages: 'none' }), SUITE_URL, 'en')).toMatchObject({ complete: false, messages: [] });
    expect(parseBar(bar({ unreadText: undefined, unread: 0 }), SUITE_URL, 'en')!.unreadText).toBe('0 unread');
  });
});
