// GET /api/health (design.md "ApiApp", 1.6, 1.7): 200 when the DB answers, otherwise 503 in the
// common shape. Why the DB is unreachable goes to the log only.
import { checkDb, type DbHandle } from '@menehune/db';
import { ERROR_HTTP_STATUS } from '@menehune/shared';
import { Hono } from 'hono';
import { errorBody } from '../http/errors';
import type { Logger } from '../http/logger';

export function healthRoute({ db, logger }: { db: DbHandle; logger: Logger }) {
  return new Hono().get('/', async (c) => {
    const status = await checkDb(db);
    if (status.ok) return c.json({ status: 'ok', db: 'ok' } as const, 200);
    logger.warn('db unreachable', { reason: status.reason });
    return c.json(errorBody('unavailable', 'error.fetch'), ERROR_HTTP_STATUS.unavailable);
  });
}
