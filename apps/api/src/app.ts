// The API application (design.md "ApiApp"). Routes are added under /api with one chain of
// .route() calls, so that AppType keeps every route's types for the web app's typed client:
//   .route('/health', healthRoute(deps)).route('/{spec}', {spec}Route(deps))
// Add a spec's routes by appending one .route() to the chain below.
// Middleware order: request log -> sender (clientIp) -> rate limits -> routes.
import type { DbHandle } from '@menehune/db';
import { Hono } from 'hono';
import { clientIpMiddleware, type ClientIpEnv, type TrustedProxies } from './http/client-ip';
import { errorHandler, handleNotFound } from './http/errors';
import { requestLogger, type Logger } from './http/logger';
import { rateLimitMiddleware, type RateLimitConfig } from './http/rate-limit';
import { almanacRoute } from './routes/almanac';
import { astronomyEventsRoute } from './routes/astronomy-events';
import { healthRoute } from './routes/health';

export interface AppDeps {
  db: DbHandle;
  logger: Logger;
  rateLimit: RateLimitConfig;
  trustedProxies: TrustedProxies;
}

export type AppEnv = ClientIpEnv;

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>().basePath('/api');
  app.use('*', requestLogger(deps.logger));
  app.use('*', clientIpMiddleware(deps.trustedProxies));
  app.use('*', ...rateLimitMiddleware(deps.rateLimit));
  app.onError(errorHandler(deps.logger));
  app.notFound(handleNotFound);
  return app
    .route('/health', healthRoute(deps))
    .route('/astronomy', astronomyEventsRoute({ logger: deps.logger }))
    .route('/almanac', almanacRoute({ logger: deps.logger }));
}

/** The app's type, imported by the web app with `import type` only. */
export type AppType = ReturnType<typeof createApp>;
