// Web の環境変数（design.md の「EnvConfig」）。サーバの起動時に instrumentation.ts が 1 度だけ検証し、
// 足りない・不正な変数があれば、その名前を出して止まる (1.5)。next.config.ts の rewrites も読む
import { parseEnv, type EnvSource } from '@menehune/shared';
import { z } from 'zod';

export const webEnvSchema = z.object({
  /** Web のサーバから API への URL（Compose の中では http://api:8787）。末尾の / は取り除く */
  API_INTERNAL_URL: z.url({ protocol: /^https?$/ }).transform((url) => url.replace(/\/+$/, '')),
});

export type WebEnv = z.infer<typeof webEnvSchema>;

export function loadWebEnv(source: EnvSource = process.env): WebEnv {
  return parseEnv(webEnvSchema, source, 'web');
}
