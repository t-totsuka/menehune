// Environment of the API (design.md "EnvConfig"). Validated once at start-up by server.ts; a
// missing or invalid variable stops the process with its name (1.5).
import { parseEnv, type EnvSource } from '@menehune/shared';
import { z } from 'zod';

export const apiEnvSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  API_PORT: z.coerce.number().int().min(1).max(65535),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export function loadApiEnv(source: EnvSource = process.env): ApiEnv {
  return parseEnv(apiEnvSchema, source, 'api');
}
