// API の環境変数（design.md の「EnvConfig」、11.3）。起動のときに server.ts が一度だけ検査し、
// ない変数か誤った変数があれば、その名前を出して止まる (1.5)
import { parseEnv, type EnvSource } from '@menehune/shared';
import { z } from 'zod';
import { NO_TRUSTED_PROXIES, parseTrustedProxies } from './http/client-ip';
import { parseRateLimitRule } from './http/rate-limit';

/**
 * `parse` で読む文字列。例外は検査の誤りにし、決まった案内（`hint`）を付ける。例外の文は受け取った
 * 値を含むことがあるので、案内には使わない（値をログに出さない。1.5）
 */
const parsed = <T>(parse: (value: string) => T, hint: string) =>
  z.string().transform((value, ctx) => {
    try {
      return parse(value);
    } catch {
      ctx.addIssue({ code: 'custom', message: hint });
      return z.NEVER;
    }
  });

const RATE_LIMIT_HINT = 'expected "requests/seconds" with positive integers, e.g. "300/60"';

export const apiEnvSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  API_PORT: z.coerce.number().int().min(1).max(65535),
  /** X-Forwarded-For を信頼する転送元の IP か CIDR（カンマ区切り。web のコンテナのネットワーク）。"none" はどれも信頼しない */
  TRUSTED_PROXIES: parsed(parseTrustedProxies, `expected comma-separated IPs or CIDRs, or "${NO_TRUSTED_PROXIES}"`),
  /** GET と HEAD の上限（"回数/秒"） */
  RATE_LIMIT_READ: parsed(parseRateLimitRule, RATE_LIMIT_HINT),
  /** そのほかのメソッドの上限（"回数/秒"） */
  RATE_LIMIT_WRITE: parsed(parseRateLimitRule, RATE_LIMIT_HINT),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export function loadApiEnv(source: EnvSource = process.env): ApiEnv {
  return parseEnv(apiEnvSchema, source, 'api');
}
