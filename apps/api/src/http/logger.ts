// Structured logs: one JSON object per line on stdout (design.md "Monitoring").
// Fields: level, time, msg, and per entry method, path, status, durationMs, err, ...
// Logs may hold internal details (error text, stack); responses never do (10.4).
import type { MiddlewareHandler } from 'hono';

export type LogFields = Readonly<Record<string, unknown>>;

export interface Logger {
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
}

/** Errors are not enumerable by JSON.stringify; keep their name, message and stack. */
const replacer = (_key: string, value: unknown): unknown =>
  value instanceof Error ? { name: value.name, message: value.message, stack: value.stack, ...(value.cause === undefined ? {} : { cause: value.cause }) } : value;

export function createLogger(write: (line: string) => void = (line) => process.stdout.write(line)): Logger {
  const log = (level: 'info' | 'warn' | 'error') => (msg: string, fields?: LogFields) => {
    write(`${JSON.stringify({ level, time: new Date().toISOString(), msg, ...fields }, replacer)}\n`);
  };
  return { info: log('info'), warn: log('warn'), error: log('error') };
}

/** Logs every request after it is answered (errors included: onError has set the response). */
export function requestLogger(logger: Logger): MiddlewareHandler {
  return async (c, next) => {
    const started = performance.now();
    await next();
    logger.info('request', {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs: Math.round((performance.now() - started) * 10) / 10,
    });
  };
}
