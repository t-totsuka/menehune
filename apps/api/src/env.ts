// Environment of the API (design.md "EnvConfig", 11.3). Validated once at start-up by server.ts;
// a missing or invalid variable stops the process with its name (1.5).
import { parseEnv, type EnvSource } from '@menehune/shared';
import { z } from 'zod';
import { parseTrustedProxies } from './http/client-ip';
import { parseRateLimitRule } from './http/rate-limit';

/** A string read by `parse`; a thrown error becomes a validation issue (without the value). */
const parsed = <T>(parse: (value: string) => T) =>
  z.string().transform((value, ctx) => {
    try {
      return parse(value);
    } catch (err) {
      ctx.addIssue({ code: 'custom', message: err instanceof Error ? err.message : String(err) });
      return z.NEVER;
    }
  });

export const apiEnvSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  API_PORT: z.coerce.number().int().min(1).max(65535),
  /** Comma-separated IPs or CIDRs whose X-Forwarded-For is trusted (the web container's network). */
  TRUSTED_PROXIES: parsed(parseTrustedProxies),
  /** "requests/seconds" for GET and HEAD. */
  RATE_LIMIT_READ: parsed(parseRateLimitRule),
  /** "requests/seconds" for every other method. */
  RATE_LIMIT_WRITE: parsed(parseRateLimitRule),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export function loadApiEnv(source: EnvSource = process.env): ApiEnv {
  return parseEnv(apiEnvSchema, source, 'api');
}
