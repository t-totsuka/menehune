// Starts the API on Node (`pnpm --filter @menehune/api dev` / Compose `api`).
// The API starts even when the DB is down: /api/health then answers 503 (1.6).
import { serve } from '@hono/node-server';
import { createDb } from '@menehune/db';
import { createApp } from './app';
import { loadApiEnv } from './env';
import { createLogger } from './http/logger';

const env = loadApiEnv();
const logger = createLogger();
const db = createDb(env.DATABASE_URL);
const app = createApp({
  db,
  logger,
  rateLimit: { read: env.RATE_LIMIT_READ, write: env.RATE_LIMIT_WRITE },
  trustedProxies: env.TRUSTED_PROXIES,
});

const server = serve({ fetch: app.fetch, port: env.API_PORT, hostname: '0.0.0.0' }, (info) => {
  logger.info('listening', { port: info.port });
});

const shutdown = (signal: string): void => {
  logger.info('shutting down', { signal });
  server.close(() => {
    void db.close().finally(() => process.exit(0));
  });
};
process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));
