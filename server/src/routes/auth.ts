// Session status and sign-out of server mode. There is no password sign-in: people come only through single sign-on,
// and the web client goes there by itself (see ssoAuto) unless the person has just signed out or it went there less
// than a minute ago.
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../http.ts';
import { cookie, parseCookies, sessionCookie } from '../http.ts';
import { readLang } from '../auth/messages.ts';
import { deleteSession, SESSION_COOKIE, sessionIdToken } from '../auth/sessions.ts';

const COOKIE_PREFIX = SESSION_COOKIE.split('_')[0];
/** Set when the web client goes to single sign-on by itself. While it lasts, the client waits for a click (loop guard). */
export const SSO_AUTO_COOKIE = `${COOKIE_PREFIX}_sso_auto`;
/** Set at sign-out. The client then says so and does not go to single sign-on by itself. */
export const SIGNED_OUT_COOKIE = `${COOKIE_PREFIX}_signed_out`;
/** Set at a sign-in that named a language: carries it to the page once. */
export const LANGUAGE_COOKIE = `${COOKIE_PREFIX}_lang`;

export async function registerAuthRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { config } = ctx;
  const flag = (name: string, value: string, maxAge: number) => cookie(name, value, config, maxAge, 'Lax');

  app.get('/api/auth/status', async (req, reply) => {
    const cookies = parseCookies(req.headers.cookie);
    const signedOut = !req.user && cookies[SIGNED_OUT_COOKIE] === '1';
    // Go to single sign-on by itself, except right after sign-out, and at most once a minute, so that a browser that
    // does not keep the session cookie cannot loop.
    const ssoAuto = !req.user && !signedOut && !cookies[SSO_AUTO_COOKIE];
    if (ssoAuto) reply.header('Set-Cookie', flag(SSO_AUTO_COOKIE, '1', 60));
    else if (req.user && cookies[SIGNED_OUT_COOKIE]) reply.header('Set-Cookie', flag(SIGNED_OUT_COOKIE, '', 0));
    // The language chosen in the suite, told once: from then on the page keeps it like the person's own choice.
    const language = req.user ? readLang(cookies[LANGUAGE_COOKIE]) : null;
    if (language) reply.header('Set-Cookie', flag(LANGUAGE_COOKIE, '', 0));
    return {
      user: req.user ? { name: req.user.name, email: req.user.email, role: req.user.role } : null,
      ...(language ? { language } : {}),
      sso: { providerName: ctx.oidc.settings.providerName },
      suiteUrl: config.suiteUrl,
      // The suite bar (bell and messages) may be shown: SUITE_URL with single sign-on. The page asks /api/suite-bar.
      suiteBar: ctx.suiteBar !== null,
      ssoAuto,
      signedOut,
    };
  });

  /** Ends the session here and returns the provider's sign-out address, where the client goes next. */
  app.post('/api/auth/logout', async (req, reply) => {
    let idToken = '';
    if (req.sessionToken) {
      idToken = sessionIdToken(ctx.db, req.sessionToken);
      // The person's provider tokens go with the session row, and the suite bar's kept answer with them.
      deleteSession(ctx.db, req.sessionToken);
      ctx.suiteBar?.forget(req.sessionToken);
    }
    // The provider returns to the app's start page, which then shows a notice instead of signing in again.
    reply.header('Set-Cookie', [sessionCookie('', config, 0), flag(SIGNED_OUT_COOKIE, '1', 600)]);
    const logoutUrl = idToken ? await ctx.oidc.logoutUrl(idToken) : null;
    return logoutUrl ? { ok: true, logoutUrl } : { ok: true };
  });
}
