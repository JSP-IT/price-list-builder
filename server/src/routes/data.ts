// The organisation's data in server mode. Everyone with a role reads everything; editors change templates and price
// lists; administrators also change the shared settings and company details and import backups.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../http.ts';
import { HttpError, requireRole } from '../http.ts';
import { pickLang } from '../auth/messages.ts';
import { invalid, KINDS } from '../services/records.ts';
import { backupFileName, LIMITS, parseBackup } from '../shared.ts';

const recordParams = z.object({ kind: z.enum(KINDS), id: z.string().max(64) });
const putBody = z.object({ data: z.unknown(), version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) });

/** A change can be as large as a backup: a price list may have 5,000 rows, and the company details hold the logo. */
export const BODY_LIMIT = LIMITS.backupBytes + 1024 * 1024;

export async function registerDataRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { records } = ctx;
  const lang = (header: string | undefined) => pickLang(header);

  app.get('/api/data', async (req) => {
    requireRole(req, 'viewer');
    return records.load(lang(req.headers['accept-language']));
  });

  app.put('/api/:kind/:id', { bodyLimit: BODY_LIMIT }, async (req) => {
    const user = requireRole(req, 'viewer');
    const params = recordParams.safeParse(req.params);
    if (!params.success) throw new HttpError(404, 'Not found', 'not_found');
    const body = putBody.parse(req.body);
    return records.put(params.data.kind, params.data.id, body.data, body.version, user, lang(req.headers['accept-language']));
  });

  app.delete('/api/:kind/:id', async (req, reply) => {
    const user = requireRole(req, 'viewer');
    const params = recordParams.safeParse(req.params);
    if (!params.success) throw new HttpError(404, 'Not found', 'not_found');
    records.delete(params.data.kind, params.data.id, user);
    return reply.status(204).send();
  });

  /** All shared data in the backup format, so that anyone with a role can keep a copy. */
  app.get('/api/backup', async (req, reply) => {
    requireRole(req, 'viewer');
    const backup = records.backup(lang(req.headers['accept-language']));
    return reply
      .header('Content-Disposition', `attachment; filename="${backupFileName(ctx.now())}"`)
      .type('application/json; charset=utf-8')
      .send(JSON.stringify(backup, null, 2));
  });

  // Importing a backup replaces all shared data. The file is checked with the same strict validation and size limit
  // as in the browser, so the body is read as text and given to it unchanged.
  await app.register(async (scope) => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: BODY_LIMIT }, (_req, body, done) => done(null, body));
    scope.post('/api/backup', { bodyLimit: BODY_LIMIT }, async (req) => {
      const user = requireRole(req, 'admin');
      if (typeof req.body !== 'string') throw new HttpError(415, 'Send the backup file as application/json', 'unsupported');
      const data = await parseBackup(req.body).catch(invalid);
      records.replaceAll(data, user);
      return records.load(lang(req.headers['accept-language']));
    });
  });
}
