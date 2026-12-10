// The API application (design.md "ApiApp"). Routes are added under /api with one chain of
// .route() calls, so that AppType keeps every route's types for the web app's typed client:
//   .route('/health', healthRoute(deps)).route('/{spec}', {spec}Route(deps))
// Add a spec's routes by appending one .route() to the chain below.
import type { DbHandle } from '@menehune/db';
import { Hono } from 'hono';
import { errorHandler, handleNotFound } from './http/errors';
import { requestLogger, type Logger } from './http/logger';
import { healthRoute } from './routes/health';

export interface AppDeps {
  db: DbHandle;
  logger: Logger;
}

export function createApp(deps: AppDeps) {
  const app = new Hono().basePath('/api');
  app.use('*', requestLogger(deps.logger));
  app.onError(errorHandler(deps.logger));
  app.notFound(handleNotFound);
  return app.route('/health', healthRoute(deps));
}

/** The app's type, imported by the web app with `import type` only. */
export type AppType = ReturnType<typeof createApp>;
