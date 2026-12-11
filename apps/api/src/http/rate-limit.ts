// Request rate limits per sender (design.md "RateLimiter", 11.1, 11.3, 11.4).
// Two kinds, counted separately: read (GET, HEAD) and write (every other method), each with its
// own "requests/seconds" from the environment. Over the limit: 429, Retry-After and
// ApiErrorBody(rate_limited, error.rate-limited, retryAfterSeconds). /api/health is not counted.
// Counters live in memory (one API instance); several instances need a shared store.
import type { MiddlewareHandler } from 'hono';
import { rateLimiter } from 'hono-rate-limiter';
import type { ClientIpEnv } from './client-ip';
import { ApiError, errorResponse } from './errors';

export interface RateLimitRule {
  limit: number;
  windowSeconds: number;
}

/** A kind added by a later spec goes here (and gets its own middleware below). */
export interface RateLimitConfig {
  read: RateLimitRule;
  write: RateLimitRule;
}

const POSITIVE_INT = /^[1-9]\d*$/;

/** Reads "300/60" (300 requests per 60 seconds). Throws on any other form. */
export function parseRateLimitRule(value: string): RateLimitRule {
  const parts = value.split('/').map((s) => s.trim());
  const [limit = '', seconds = ''] = parts;
  if (parts.length !== 2 || !POSITIVE_INT.test(limit) || !POSITIVE_INT.test(seconds)) {
    throw new Error(`expected "requests/seconds" with positive integers, e.g. "300/60"`);
  }
  return { limit: Number(limit), windowSeconds: Number(seconds) };
}

const EXEMPT_PATHS = new Set(['/api/health']);
const isRead = (method: string): boolean => method === 'GET' || method === 'HEAD';

type RateLimitInfo = { resetTime?: Date | undefined };

function limiter(kind: keyof RateLimitConfig, rule: RateLimitRule): MiddlewareHandler<ClientIpEnv> {
  return rateLimiter<ClientIpEnv>({
    windowMs: rule.windowSeconds * 1000,
    limit: rule.limit,
    standardHeaders: false,
    keyGenerator: (c) => `${kind}:${c.get('clientIp')}`,
    skip: (c) => EXEMPT_PATHS.has(c.req.path) || isRead(c.req.method) !== (kind === 'read'),
    handler: (c) => {
      const info = (c as unknown as { get(key: 'rateLimit'): RateLimitInfo | undefined }).get('rateLimit');
      const reset = info?.resetTime?.getTime();
      const seconds = reset === undefined ? rule.windowSeconds : Math.max(1, Math.ceil((reset - Date.now()) / 1000));
      c.header('Retry-After', String(seconds));
      return errorResponse(c, new ApiError('rate_limited', 'error.rate-limited', { retryAfterSeconds: seconds }));
    },
  }) as MiddlewareHandler<ClientIpEnv>;
}

/** Both limits; needs clientIpMiddleware before it. */
export function rateLimitMiddleware(config: RateLimitConfig): MiddlewareHandler<ClientIpEnv>[] {
  return [limiter('read', config.read), limiter('write', config.write)];
}
