// Rate limits of the routes that call the JSP-IT Business Suite dashboard for the web client: they may refresh the
// person's token at the single sign-on provider and call the dashboard, so a flood of requests must not tie up the
// server, the provider or the dashboard.
//
// The limits count requests per client address. Behind a reverse proxy that does not forward it, such as the one of
// JSP-IT Business Suite, every person shares one address, so the limits are sized for a whole organisation, not for
// one browser.
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { HttpError } from './http.ts';

const MINUTE = 60_000;

/**
 * The suite bar's routes for the web client. Every open page asks once when it is opened and then every five minutes;
 * the server keeps the dashboard's answer for a minute per session.
 */
export const SUITE_BAR_LIMIT = { max: 600, timeWindow: MINUTE };

/** Registers the rate limiter; only the routes that name a limit in their `config.rateLimit` are limited. */
export async function registerRouteLimits(app: FastifyInstance): Promise<void> {
  await app.register(rateLimit, {
    global: false,
    // Thrown to the error handler, which answers with the API's usual error body; the Retry-After header stays.
    errorResponseBuilder: (_req, context) => new HttpError(429, `Too many requests. Try again in ${context.after}.`, 'rate_limited'),
  });
}
