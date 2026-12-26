// The suite bar of JSP-IT Business Suite for the web client (server mode with SUITE_URL): the bell's count and the
// administrators' messages. The page asks these routes with the session cookie (and the CSRF header for the
// dismissal, like every other change); this server asks the dashboard with the person's own access token, which never
// reaches the browser. The routes are under /api/ like all of the app's server routes.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser, type AppContext } from '../http.ts';
import { pickLang } from '../auth/messages.ts';
import { SUITE_BAR_LIMIT } from '../route-limits.ts';

/** The id of an administrators' message in the path: a positive whole number. */
const messageParams = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,14}$/)
    .transform(Number),
});

/** The language a person chose with the app's own switch. */
const languageBody = z.object({ language: z.enum(['en', 'fi']) });

export async function registerSuiteBarRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const limited = { config: { rateLimit: SUITE_BAR_LIMIT } };

  /**
   * `{ unread, unreadText, complete, panelUrl, messages, language? }`, or 204 when there is no bar: no SUITE_URL, no access token
   * in the session, or the dashboard refused, did not answer in time or answered something else. 401 without a
   * session, like every other route.
   */
  app.get('/api/suite-bar', limited, async (req, reply) => {
    requireUser(req);
    reply.header('Cache-Control', 'no-store');
    if (!ctx.suiteBar || !req.sessionToken) return reply.status(204).send();
    const bar = await ctx.suiteBar.get(req.sessionToken, pickLang(req.headers['accept-language']), req.log);
    return bar ?? reply.status(204).send();
  });

  /**
   * Dismisses an administrators' message for the person at the dashboard, and so in every app of the suite. Always
   * 204 for a signed-in person: when the dashboard cannot be reached, the banner still goes away on this page.
   */
  app.post('/api/suite-bar/messages/:id/dismiss', limited, async (req, reply) => {
    requireUser(req);
    const params = messageParams.safeParse(req.params);
    if (ctx.suiteBar && req.sessionToken && params.success) {
      await ctx.suiteBar.dismiss(req.sessionToken, params.data.id, pickLang(req.headers['accept-language']), req.log);
    }
    return reply.header('Cache-Control', 'no-store').status(204).send();
  });

  /**
   * The person changed the language with this app's own switch: tells the dashboard, so that every app of the suite
   * follows. Always 204 for a known language: the page has changed already, whatever the dashboard answers.
   */
  app.put('/api/suite-bar/language', limited, async (req, reply) => {
    requireUser(req);
    const { language } = languageBody.parse(req.body);
    if (ctx.suiteBar && req.sessionToken) await ctx.suiteBar.chooseLanguage(req.sessionToken, language, req.log);
    return reply.header('Cache-Control', 'no-store').status(204).send();
  });
}
