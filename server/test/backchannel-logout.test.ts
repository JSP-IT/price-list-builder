// Signing out of the suite ends the app's sessions too: the provider's signed logout token (OpenID Connect Back-Channel
// Logout, integration contract of JSP-IT Business Suite, "Sign-out from Keycloak").
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { SESSION_COOKIE } from '../src/auth/sessions.ts';
import { CLIENT_ID, makeApp, serverConfig, signIn, type Client, type TestApp } from './helpers.ts';
import { person, startProvider, type Claims, type FakeProvider } from './oidc-provider.ts';

const URL_PATH = '/auth/oidc/backchannel-logout';
const EVENTS = { 'http://schemas.openid.net/event/backchannel-logout': {} };

let provider: FakeProvider;
let t: TestApp;
beforeEach(async () => {
  provider = await startProvider();
  t = await makeApp(serverConfig(provider));
});
afterEach(() => provider.close());

/** A browser signed in from the provider's session `sid`. */
async function browser(name: string, sid?: string): Promise<Client> {
  const { client, callback } = await signIn(t, provider, { ...person(`sub-${name}`, `${name}@example.com`, CLIENT_ID, 'viewer'), ...(sid ? { sid } : {}) });
  expect(callback.statusCode, callback.body).toBe(303);
  return client;
}

const signedIn = async (client: Client) => (await client.get('/api/data')).statusCode === 200;

/** A logout token as Keycloak sends it; undefined leaves a claim out. */
const logoutToken = (claims: Claims) => provider.sign({ aud: CLIENT_ID, jti: 'logout-1', events: EVENTS, ...claims });

const send = (app: TestApp, payload: string, type = 'application/x-www-form-urlencoded') =>
  app.app.inject({ method: 'POST', url: URL_PATH, headers: { 'content-type': type }, payload });
const post = async (token: string) => {
  const res = await send(t, new URLSearchParams({ logout_token: token }).toString());
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.headers['set-cookie']).toBeUndefined();
  return res;
};

describe('signing out at the provider', () => {
  it('ends the sessions of that sid at once, and no others', async () => {
    const [here, sameSession, otherBrowser, somebodyElse] = [await browser('anna', 'sid-1'), await browser('anna', 'sid-1'), await browser('anna', 'sid-2'), await browser('ben', 'sid-3')];
    expect(await signedIn(here)).toBe(true);
    const res = await post(await logoutToken({ sub: 'sub-anna', sid: 'sid-1' }));
    expect([res.statusCode, res.body]).toEqual([200, '']);
    expect(await Promise.all([here, sameSession, otherBrowser, somebodyElse].map(signedIn))).toEqual([false, false, true, true]);
    // The provider's tokens and the ID token went with the sessions.
    expect(t.db.prepare('SELECT sid FROM sessions ORDER BY sid').all()).toEqual([{ sid: 'sid-2' }, { sid: 'sid-3' }]);
    // The page then finds the person signed out, as after an expired session.
    expect((await here.get('/api/auth/status')).json()).toMatchObject({ user: null });
  });

  it('ends all of the person’s sessions with a token that names only the person', async () => {
    const [one, two, somebodyElse] = [await browser('anna', 'sid-1'), await browser('anna'), await browser('ben', 'sid-3')];
    expect((await post(await logoutToken({ sub: 'sub-anna' }))).statusCode).toBe(200);
    expect(await Promise.all([one, two, somebodyElse].map(signedIn))).toEqual([false, false, true]);
  });

  it('answers 200 for a session it does not know, and ends nothing', async () => {
    // A session without a sid is not mistaken for the unknown one.
    const [known, without] = [await browser('anna', 'sid-1'), await browser('ben')];
    for (const claims of [{ sid: 'unknown' }, { sub: 'nobody' }]) expect((await post(await logoutToken(claims))).statusCode).toBe(200);
    expect(await Promise.all([known, without].map(signedIn))).toEqual([true, true]);
  });

  it('refuses tokens that are not valid logout tokens, and ends nothing', async () => {
    const client = await browser('anna', 'sid-1');
    const now = Math.floor(Date.now() / 1000);
    const who = { sub: 'sub-anna', sid: 'sid-1' };
    const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${(await logoutToken(who)).split('.')[1]}.`;
    const idToken = (t.db.prepare('SELECT id_token FROM sessions').get() as { id_token: string }).id_token;
    const refused: Record<string, string> = {
      garbage: 'not.a.token',
      unsigned,
      'wrong signature': await provider.signWithUnknownKey({ aud: CLIENT_ID, events: EVENTS, ...who }),
      'changed contents': (await logoutToken({ sid: 'sid-9' })).replace(/\.[^.]+\./, `.${(await logoutToken(who)).split('.')[1]}.`),
      'wrong issuer': await logoutToken({ ...who, iss: 'https://elsewhere.example.test' }),
      'wrong audience': await logoutToken({ ...who, aud: 'another-app' }),
      expired: await logoutToken({ ...who, iat: now - 900, exp: now - 600 }),
      'no expiry': await logoutToken({ ...who, exp: undefined }),
      'no time': await logoutToken({ ...who, iat: undefined }),
      'from the future': await logoutToken({ ...who, iat: now + 600, exp: now + 900 }),
      'no events': await logoutToken({ ...who, events: undefined }),
      'another event': await logoutToken({ ...who, events: { 'https://example.test/other': {} } }),
      'a nonce': await logoutToken({ ...who, nonce: 'n' }),
      'the session’s own ID token': idToken,
      'an access token': await provider.sign(person('sub-anna', 'anna@example.com', CLIENT_ID, 'viewer')),
      'no session or person': await logoutToken({}),
      'a sid that is not text': await logoutToken({ sub: 'sub-anna', sid: 1 }),
    };
    for (const [name, token] of Object.entries(refused)) {
      const res = await post(token);
      expect([res.statusCode, res.json()], name).toEqual([400, { error: 'invalid_request' }]);
    }
    expect(await signedIn(client)).toBe(true);
  });

  it('refuses a request without a token, of another kind, or too large', async () => {
    const token = await logoutToken({ sid: 'sid-1' });
    for (const [payload, type] of [
      ['', undefined],
      ['other=1', undefined],
      [JSON.stringify({ logout_token: token }), 'application/json'],
      [`logout_token=${token}&more=${'x'.repeat(64 * 1024)}`, undefined],
    ] as const) {
      const res = await send(t, payload, type);
      expect([res.statusCode, res.json(), res.headers['cache-control']], payload.slice(0, 30)).toEqual([400, { error: 'invalid_request' }, 'no-store']);
    }
    // Only this route takes a form.
    const form = await t.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-requested-with': CLIENT_ID }, payload: 'a=1' });
    expect(form.statusCode).toBe(415);
  });

  it('answers 503 when the provider or its keys cannot be reached, and works when they can', async () => {
    const client = await browser('anna', 'sid-1');
    const token = await logoutToken({ sid: 'sid-1' });
    provider.keys.down = true;
    const res = await post(token);
    expect([res.statusCode, res.json()]).toEqual([503, { error: 'unavailable' }]);
    expect(await signedIn(client)).toBe(true);
    provider.keys.down = false;
    expect((await post(token)).statusCode).toBe(200);
    expect(await signedIn(client)).toBe(false);
  });

  it('does not fetch the keys again for every unknown key, nor limit the provider’s sign-outs', async () => {
    const client = await browser('anna', 'sid-1');
    expect((await post(await logoutToken({ sid: 'other' }))).statusCode).toBe(200);
    const before = provider.keys.requests;
    const unknown = await provider.signWithUnknownKey({ aud: CLIENT_ID, events: EVENTS, sid: 'sid-1' });
    for (let i = 0; i < 700; i += 1) expect((await post(unknown)).statusCode).toBe(400);
    expect(provider.keys.requests - before).toBeLessThanOrEqual(1);
    expect((await post(await logoutToken({ sid: 'sid-1' }))).statusCode).toBe(200);
    expect(await signedIn(client)).toBe(false);
  });

  it('finds sessions from before the update by the ID token kept with them', async () => {
    const old = await browser('anna', 'sid-1');
    t.db.prepare("UPDATE sessions SET sid = ''").run();
    // The app starts after the update.
    t = { ...t, app: await buildApp({ config: t.config, db: t.db, now: () => t.clock.now }) };
    expect((await post(await logoutToken({ sid: 'sid-1' }))).statusCode).toBe(200);
    const res = await t.app.inject({ method: 'GET', url: '/api/data', headers: { cookie: old.cookie } });
    expect(old.cookie).toContain(SESSION_COOKIE);
    expect(res.statusCode).toBe(401);
  });

  it('is not there in local mode', async () => {
    const local = await makeApp({ ...loadConfig({ NODE_ENV: 'test' }), clientDir: null });
    const res = await send(local, 'logout_token=x');
    expect([res.statusCode, res.headers['cache-control']]).toEqual([404, 'no-store']);
  });
});
