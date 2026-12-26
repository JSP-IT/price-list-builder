// Single sign-on and the JSP-IT Business Suite endpoints (integration contract version 1): summary, feed, agenda,
// demo data, the catalog of priced rows for the other apps, and the export and import that move the data to another
// installation.
import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { APP_ID } from '../config.ts';
import type { AppContext } from '../http.ts';
import { cookie, parseCookies, sessionCookie } from '../http.ts';
import { linkIdentity } from '../auth/link.ts';
import { pickLang, readLang, SSO_ERROR_CSS, ssoErrorPage, type SsoError } from '../auth/messages.ts';
import { LogoutTokenError, OidcUnavailableError, roleFromToken, safeNext, type Identity } from '../auth/oidc.ts';
import { createSession, endProviderSessions, ROLES, SESSION_COOKIE, type Role } from '../auth/sessions.ts';
import { daysBetween, isTimeZone, localDate, serverTimeZone } from '../services/dates.ts';
import { catalogItems, DEFAULT_LIMIT, ITEM_ID, MAX_IDS, MAX_LIMIT, MAX_QUERY_LENGTH } from '../services/catalog.ts';
import { addDemo, demoStatus, removeDemo, type DemoStatus } from '../services/demo.ts';
import { MAX_AGENDA_DAYS, suiteAgendaItems, suiteFeedItems, suiteSummaryItems } from '../services/suite.ts';
import { LANGUAGE_COOKIE } from './auth.ts';
import { blockingCounts, EXPORT_FORMAT, EXPORT_FORMAT_VERSION, exportDocument, ImportError, importDocument, importedFrom, readImport } from '../services/suite-export.ts';
import { isIsoDate, type Language } from '../shared.ts';

/**
 * Holds the state of a pending sign-in in the browser. The provider's callback is a cross-site navigation, so this
 * cookie is SameSite=Lax (the session cookie is SameSite=Strict and would not be sent).
 */
export const OIDC_COOKIE = `${SESSION_COOKIE.split('_')[0]}_oidc`;

const dateParam = z.string().refine((s) => isIsoDate(s) && s >= '2000-01-01' && s <= '2199-12-31', 'Expected a date YYYY-MM-DD');
const tzParam = z.string().max(64).refine(isTimeZone, 'Unknown time zone');

/** Query of the feed: the day and the IANA time zone that defines it, both optional. */
export const feedQuery = z.object({ date: dateParam.optional(), tz: tzParam.optional() });

/** Query of the agenda: the first and last day (required, at most 92 days) and the IANA time zone (optional). */
export const agendaQuery = z
  .object({ from: dateParam, to: dateParam, tz: tzParam.optional() })
  .refine((q) => q.to >= q.from, { message: 'to must not be before from', path: ['to'] })
  .refine((q) => daysBetween(q.from, q.to) < MAX_AGENDA_DAYS, { message: `At most ${MAX_AGENDA_DAYS} days`, path: ['to'] });

/** Query of the catalog: the search text, the number of items and the ids of the items to look up, all optional. */
export const catalogQuery = z.object({
  q: z.string().max(MAX_QUERY_LENGTH).optional(),
  limit: z
    .string()
    .regex(/^\d{1,3}$/, 'Expected a whole number')
    .transform(Number)
    .refine((n) => n >= 1 && n <= MAX_LIMIT, `Expected 1 to ${MAX_LIMIT}`)
    .optional(),
  ids: z
    .string()
    .max(MAX_IDS * 81)
    .transform((s) => s.split(','))
    .refine((ids) => ids.length <= MAX_IDS, `At most ${MAX_IDS} ids`)
    .refine((ids) => ids.every((id) => ITEM_ID.test(id)), 'Expected item ids separated by commas')
    .optional(),
});

/** Query of adding demo data: the IANA time zone of "today", optional. */
export const demoQuery = z.object({ tz: tzParam.optional() });

/** The largest import request: the export document of a full installation with room to spare. */
export const IMPORT_BODY_LIMIT = 64 * 1024 * 1024;

function sameString(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Signing out of JSP-IT Business Suite, or of any app of it, ends this app's sessions too: the provider (Keycloak) posts
 * a signed logout token here, usually at the app's internal address (OpenID Connect Back-Channel Logout 1.0). The
 * signature is the authorization, so there are no cookies and no CSRF header. No rate limit either: the provider is one
 * address for everyone, and refusing it would leave people signed in.
 */
async function registerBackchannelLogout(app: FastifyInstance, ctx: AppContext): Promise<void> {
  // Only a form of at most 64 KB; everything else is an invalid request.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 64 * 1024 }, (_req, body, done) =>
    done(null, new URLSearchParams(String(body))),
  );
  app.setErrorHandler((err: { statusCode?: number }, req, reply) => {
    const ours = !err.statusCode || err.statusCode >= 500;
    if (ours) req.log.error(err);
    return reply.status(ours ? 500 : 400).send({ error: ours ? 'internal' : 'invalid_request' });
  });

  app.post('/auth/oidc/backchannel-logout', { onRequest: async (_req, reply) => void reply.header('Cache-Control', 'no-store') }, async (req, reply) => {
    const token = req.body instanceof URLSearchParams ? req.body.get('logout_token') : null;
    if (!token) return reply.status(400).send({ error: 'invalid_request' });
    try {
      const ended = endProviderSessions(ctx.db, await ctx.oidc.verifyLogoutToken(token));
      req.log.info({ ended }, 'signed out by the provider');
      return reply.status(200).send();
    } catch (err) {
      if (err instanceof LogoutTokenError) {
        req.log.warn({ reason: err.message }, 'logout token refused');
        return reply.status(400).send({ error: 'invalid_request' });
      }
      if (!(err instanceof OidcUnavailableError)) throw err;
      req.log.warn({ reason: err.message }, 'logout token could not be checked');
      return reply.status(503).send({ error: 'unavailable' });
    }
  });
}

export async function registerSsoRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { config } = ctx;
  const policy = { idleMinutes: config.sessionIdleMinutes, maxHours: config.sessionMaxHours };
  const oidcCookie = (value: string, maxAge: number) => cookie(OIDC_COOKIE, value, config, maxAge, 'Lax', '/auth/oidc');

  const errorPage = (req: FastifyRequest, reply: FastifyReply, status: number, error: SsoError, lang: Language | null, cookies: string[] = []) => {
    if (cookies.length) reply.header('Set-Cookie', cookies);
    return reply
      .status(status)
      .header('Cache-Control', 'no-store')
      .type('text/html; charset=utf-8')
      .send(ssoErrorPage(error, lang ?? pickLang(req.headers['accept-language'])));
  };

  // In a scope of its own: only this route takes a form.
  await app.register(async (scope) => registerBackchannelLogout(scope, ctx));

  app.get('/auth/oidc/error.css', async (_req, reply) => reply.type('text/css; charset=utf-8').send(SSO_ERROR_CSS));

  /**
   * Starts single sign-on: the authorization code flow with PKCE, state and nonce. `next` is the page to return to and
   * `lang` the language chosen in the suite, which the first page is then in.
   */
  app.get('/auth/oidc/login', async (req, reply) => {
    const { next, lang: asked } = req.query as { next?: unknown; lang?: unknown };
    const lang = readLang(asked);
    const pending = ctx.pendingLogins.begin(safeNext(next), lang);
    if (!pending) return errorPage(req, reply, 503, 'unavailable', lang);
    let target: string;
    try {
      target = await ctx.oidc.authorizationUrl(pending);
    } catch (err) {
      req.log.warn({ err }, 'single sign-on provider not reachable');
      return errorPage(req, reply, 503, 'unavailable', lang);
    }
    return reply.header('Set-Cookie', oidcCookie(pending.state, 600)).header('Cache-Control', 'no-store').redirect(target, 303);
  });

  /** Finishes single sign-on and starts a session for the linked user. */
  app.get('/auth/oidc/callback', async (req, reply) => {
    const cookies = [oidcCookie('', 0)];
    const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?') + 1) : '';
    const params = new URLSearchParams(query);
    const state = params.get('state') ?? '';
    const expected = parseCookies(req.headers.cookie)[OIDC_COOKIE] ?? '';
    // The state must be the one this browser started with, and each state works once.
    const pending = state && sameString(state, expected) ? ctx.pendingLogins.finish(state) : null;
    if (!pending) return errorPage(req, reply, 400, 'failed', null, cookies);
    if (params.has('error')) {
      req.log.info({ error: params.get('error') }, 'single sign-on refused by the provider');
      return errorPage(req, reply, 400, 'failed', pending.lang, cookies);
    }
    let result: Awaited<ReturnType<typeof ctx.oidc.finish>>;
    try {
      result = await ctx.oidc.finish(query, pending);
    } catch (err) {
      if (err instanceof OidcUnavailableError) return errorPage(req, reply, 503, 'unavailable', pending.lang, cookies);
      req.log.warn({ err }, 'single sign-on failed');
      return errorPage(req, reply, 400, 'failed', pending.lang, cookies);
    }
    const link = linkIdentity(ctx.db, result.identity, roleFromToken(result.identity.roles, ROLES), ctx.now());
    if (!link.ok) {
      req.log.info({ reason: link.reason }, 'single sign-on refused');
      return errorPage(req, reply, 403, link.reason, pending.lang, cookies);
    }
    const token = createSession(ctx.db, link.userId, policy, ctx.now(), result.idToken);
    // Kept in the session (sealed) for calls to the suite's dashboard (SUITE_URL); never sent to the browser.
    ctx.tokens?.keep(token, result.tokens);
    // The browser sends the SameSite=Strict session cookie from the next same-site request on, which is the web
    // client's first API call after this redirect.
    cookies.push(sessionCookie(token, config, config.sessionMaxHours * 3600));
    // The language is kept in the browser, so the page takes it from its first session answer (GET /api/auth/status).
    if (pending.lang) cookies.push(cookie(LANGUAGE_COOKIE, pending.lang, config, 600, 'Lax'));
    return reply.header('Set-Cookie', cookies).header('Cache-Control', 'no-store').redirect(pending.next, 303);
  });

  /**
   * The person behind a JSP-IT Business Suite request, from the provider's bearer access token: linked like at sign-in,
   * with the role from the token. Answers 401, 403 or 503 itself and then returns null.
   */
  const suitePerson = async (req: FastifyRequest, reply: FastifyReply): Promise<{ lang: Language; userId: number; role: Role } | null> => {
    reply.header('Cache-Control', 'no-store');
    const bearer = /^Bearer +([A-Za-z0-9._~+/-]+=*) *$/i.exec(req.headers.authorization ?? '')?.[1];
    if (!bearer) {
      reply.status(401).header('WWW-Authenticate', 'Bearer').send({ error: 'unauthenticated', message: 'Bearer token required' });
      return null;
    }
    let identity: Identity;
    try {
      identity = await ctx.oidc.verifyAccessToken(bearer);
    } catch (err) {
      if (err instanceof OidcUnavailableError) {
        req.log.warn({ err }, 'single sign-on provider not reachable');
        reply.status(503).send({ error: 'unavailable', message: 'The sign-in service is not reachable' });
        return null;
      }
      reply.status(401).header('WWW-Authenticate', 'Bearer error="invalid_token"').send({ error: 'invalid_token', message: 'Invalid access token' });
      return null;
    }
    const role = roleFromToken(identity.roles, ROLES);
    const link = linkIdentity(ctx.db, identity, role, ctx.now());
    if (!link.ok || !role) {
      reply.status(403).send({ error: 'forbidden', message: 'No access to this app' });
      return null;
    }
    // Every role may open every price list, so the summary, feed and agenda are the same for everyone with access.
    return { lang: pickLang(req.headers['accept-language']), userId: link.userId, role };
  };

  /** Numbers for the JSP-IT Business Suite dashboard, for a bearer access token of the provider. */
  app.get('/api/suite/summary', async (req, reply) => {
    const person = await suitePerson(req, reply);
    if (!person) return reply;
    return { contract: 1, app: APP_ID, items: suiteSummaryItems(ctx.db, person.lang, config.publicUrl ?? '', ctx.now()) };
  });

  /** The day's price-list activity for the dashboard's feed: `?date=YYYY-MM-DD&tz=<IANA zone>`, both optional. */
  app.get('/api/suite/feed', async (req, reply) => {
    const person = await suitePerson(req, reply);
    if (!person) return reply;
    const q = feedQuery.parse(req.query);
    // Without them: today in the app's own time zone.
    const day = { date: q.date ?? localDate(ctx.now()), tz: q.tz ?? serverTimeZone() };
    return { contract: 1, app: APP_ID, date: day.date, items: suiteFeedItems(ctx.db, person.userId, person.lang, config.publicUrl ?? '', day, ctx.now()) };
  });

  /**
   * The dated things of a range of days for the suite's calendars: `?from=YYYY-MM-DD&to=YYYY-MM-DD&tz=<IANA zone>`.
   * The same items as the feed's agenda items; price lists have none, so the list is empty, also with `scope=all`.
   */
  app.get('/api/suite/agenda', async (req, reply) => {
    const person = await suitePerson(req, reply);
    if (!person) return reply;
    const q = agendaQuery.parse(req.query);
    const range = { from: q.from, to: q.to, tz: q.tz ?? serverTimeZone() };
    return { contract: 1, app: APP_ID, from: range.from, to: range.to, items: suiteAgendaItems(ctx.db, person.lang, config.publicUrl ?? '', range) };
  });

  /**
   * The priced rows of the price lists for the other apps of the suite, for example to add a product to a quotation:
   * `?q=<text>&limit=<1-50>`, both optional. `?ids=<id>,<id>` looks up items by id instead, for example to tell a
   * quotation that a price has changed since; the limit is then 50 unless given. Any role; every role sees every price
   * list.
   */
  app.get('/api/suite/catalog', async (req, reply) => {
    const person = await suitePerson(req, reply);
    if (!person) return reply;
    const q = catalogQuery.parse(req.query);
    const ids = q.ids ? new Set(q.ids) : undefined;
    const limit = q.limit ?? (ids ? MAX_LIMIT : DEFAULT_LIMIT);
    return { contract: 1, app: APP_ID, items: catalogItems(ctx.db, person.lang, config.publicUrl ?? '', q.q ?? '', limit, ids) };
  });

  const demoAnswer = (demo: DemoStatus) => ({ contract: 1, app: APP_ID, demo });

  /** Whether the suite's example data is present, for anyone with a role. */
  app.get('/api/suite/demo', async (req, reply) => {
    const person = await suitePerson(req, reply);
    if (!person) return reply;
    return demoAnswer(demoStatus(ctx.db));
  });

  // Adding and removing the example data is for administrators. The suite may send these without a body, or with an
  // empty JSON body; whatever it sends is ignored.
  await app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('*', { parseAs: 'string', bodyLimit: 1024 }, (_req, _body, done) => done(null, undefined));

    const admin = async (req: FastifyRequest, reply: FastifyReply) => {
      const person = await suitePerson(req, reply);
      if (!person) return null;
      if (person.role !== 'admin') {
        reply.status(403).send({ error: 'forbidden', message: 'Only an administrator can add or remove demo data' });
        return null;
      }
      return person;
    };

    /** Adds a fresh set of example data (`?tz=<IANA zone>` for "today"), replacing earlier example data. */
    scope.post('/api/suite/demo', async (req, reply) => {
      const person = await admin(req, reply);
      if (!person) return reply;
      const q = demoQuery.parse(req.query);
      const demo = addDemo(ctx.db, {
        userId: person.userId,
        lang: person.lang,
        tz: q.tz ?? serverTimeZone(),
        now: ctx.now(),
        ensureDefaults: (lang) => ctx.records.ensureDefaults(lang),
      });
      return demoAnswer(demo);
    });

    /** Removes the example data and nothing else. */
    scope.delete('/api/suite/demo', async (req, reply) => {
      const person = await admin(req, reply);
      if (!person) return reply;
      removeDemo(ctx.db, person.userId, ctx.now());
      return demoAnswer(demoStatus(ctx.db));
    });
  });

  // Moving to another JSP-IT Business Suite installation: all own data out, and into an empty app. Administrators
  // only. The person is checked before the (possibly large) body of an import is read.
  const admins = new WeakMap<FastifyRequest, { userId: number; lang: Language }>();
  const adminFirst = async (req: FastifyRequest, reply: FastifyReply) => {
    const person = await suitePerson(req, reply);
    if (!person) return reply;
    if (person.role !== 'admin') {
      reply.status(403).send({ error: 'forbidden', message: 'Only an administrator can export or import the data' });
      return reply;
    }
    admins.set(req, person);
  };

  /** The export document: every own record (no demo data) and every user, as JSON. */
  app.get('/api/suite/export', { onRequest: adminFirst }, async (req) => {
    const { lang } = admins.get(req)!;
    return exportDocument(ctx.db, ctx.now(), () => ctx.records.ensureDefaults(lang));
  });

  /** Whether the app is empty enough for an import, and the export it was imported from last. */
  app.get('/api/suite/import', { onRequest: adminFirst }, async () => {
    const blocking = blockingCounts(ctx.db);
    return {
      contract: 1,
      app: APP_ID,
      empty: Object.keys(blocking).length === 0,
      blocking,
      demo: demoStatus(ctx.db).present,
      accepts: [{ format: EXPORT_FORMAT, formatVersions: [EXPORT_FORMAT_VERSION] }],
      importedFrom: importedFrom(ctx.db),
    };
  });

  /** Imports an export document into an empty app, all or nothing. */
  app.post('/api/suite/import', { onRequest: adminFirst, bodyLimit: IMPORT_BODY_LIMIT }, async (req, reply) => {
    const person = admins.get(req)!;
    try {
      // Refused early when not empty, then everything is checked before anything is written.
      const blocking = blockingCounts(ctx.db);
      if (Object.keys(blocking).length) throw new ImportError(409, { error: 'not_empty', blocking });
      const request = await readImport(req.body);
      return importDocument(ctx.db, request, person.userId, ctx.now());
    } catch (err) {
      if (err instanceof ImportError) return reply.status(err.status).send(err.body);
      throw err;
    }
  });
}
