// Single sign-on and the JSP Business Suite summary and feed endpoints (integration contract version 1).
import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { APP_ID } from '../config.ts';
import type { AppContext } from '../http.ts';
import { cookie, parseCookies, sessionCookie } from '../http.ts';
import { linkIdentity } from '../auth/link.ts';
import { pickLang, SSO_ERROR_CSS, ssoErrorPage, type SsoError } from '../auth/messages.ts';
import { OidcUnavailableError, roleFromToken, safeNext, type Identity } from '../auth/oidc.ts';
import { createSession, ROLES, SESSION_COOKIE } from '../auth/sessions.ts';
import { isTimeZone, localDate, serverTimeZone } from '../services/dates.ts';
import { suiteFeedItems, suiteSummaryItems } from '../services/suite.ts';
import { isIsoDate, type Language } from '../shared.ts';

/**
 * Holds the state of a pending sign-in in the browser. The provider's callback is a cross-site navigation, so this
 * cookie is SameSite=Lax (the session cookie is SameSite=Strict and would not be sent).
 */
export const OIDC_COOKIE = `${SESSION_COOKIE.split('_')[0]}_oidc`;

/** Query of the feed: the day and the IANA time zone that defines it, both optional. */
export const feedQuery = z.object({
  date: z.string().refine((s) => isIsoDate(s) && s >= '2000-01-01' && s <= '2199-12-31', 'Expected a date YYYY-MM-DD').optional(),
  tz: z.string().max(64).refine(isTimeZone, 'Unknown time zone').optional(),
});

function sameString(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function registerSsoRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { config } = ctx;
  const policy = { idleMinutes: config.sessionIdleMinutes, maxHours: config.sessionMaxHours };
  const oidcCookie = (value: string, maxAge: number) => cookie(OIDC_COOKIE, value, config, maxAge, 'Lax', '/auth/oidc');

  const errorPage = (req: FastifyRequest, reply: FastifyReply, status: number, error: SsoError, cookies: string[] = []) => {
    if (cookies.length) reply.header('Set-Cookie', cookies);
    return reply
      .status(status)
      .header('Cache-Control', 'no-store')
      .type('text/html; charset=utf-8')
      .send(ssoErrorPage(error, pickLang(req.headers['accept-language'])));
  };

  app.get('/auth/oidc/error.css', async (_req, reply) => reply.type('text/css; charset=utf-8').send(SSO_ERROR_CSS));

  /** Starts single sign-on: the authorization code flow with PKCE, state and nonce. */
  app.get('/auth/oidc/login', async (req, reply) => {
    const pending = ctx.pendingLogins.begin(safeNext((req.query as { next?: unknown }).next));
    if (!pending) return errorPage(req, reply, 503, 'unavailable');
    let target: string;
    try {
      target = await ctx.oidc.authorizationUrl(pending);
    } catch (err) {
      req.log.warn({ err }, 'single sign-on provider not reachable');
      return errorPage(req, reply, 503, 'unavailable');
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
    if (!pending) return errorPage(req, reply, 400, 'failed', cookies);
    if (params.has('error')) {
      req.log.info({ error: params.get('error') }, 'single sign-on refused by the provider');
      return errorPage(req, reply, 400, 'failed', cookies);
    }
    let result: { identity: Identity; idToken: string };
    try {
      result = await ctx.oidc.finish(query, pending);
    } catch (err) {
      if (err instanceof OidcUnavailableError) return errorPage(req, reply, 503, 'unavailable', cookies);
      req.log.warn({ err }, 'single sign-on failed');
      return errorPage(req, reply, 400, 'failed', cookies);
    }
    const link = linkIdentity(ctx.db, result.identity, roleFromToken(result.identity.roles, ROLES), ctx.now());
    if (!link.ok) {
      req.log.info({ reason: link.reason }, 'single sign-on refused');
      return errorPage(req, reply, 403, link.reason, cookies);
    }
    const token = createSession(ctx.db, link.userId, policy, ctx.now(), result.idToken);
    // The browser sends the SameSite=Strict session cookie from the next same-site request on, which is the web
    // client's first API call after this redirect.
    cookies.push(sessionCookie(token, config, config.sessionMaxHours * 3600));
    return reply.header('Set-Cookie', cookies).header('Cache-Control', 'no-store').redirect(pending.next, 303);
  });

  /**
   * The person behind a JSP Business Suite request, from the provider's bearer access token: linked like at sign-in,
   * with the role from the token. Answers 401, 403 or 503 itself and then returns null.
   */
  const suitePerson = async (req: FastifyRequest, reply: FastifyReply): Promise<{ lang: Language } | null> => {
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
    const link = linkIdentity(ctx.db, identity, roleFromToken(identity.roles, ROLES), ctx.now());
    if (!link.ok) {
      reply.status(403).send({ error: 'forbidden', message: 'No access to this app' });
      return null;
    }
    // Every role may open every price list, so the answers are the same for everyone with access.
    return { lang: pickLang(req.headers['accept-language']) };
  };

  /** Numbers for the JSP Business Suite dashboard, for a bearer access token of the provider. */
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
    return { contract: 1, app: APP_ID, date: day.date, items: suiteFeedItems(ctx.db, person.lang, config.publicUrl ?? '', day, ctx.now()) };
  });
}
