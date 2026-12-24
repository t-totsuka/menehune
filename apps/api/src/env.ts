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
const ORIGIN_HINT = 'expected an http(s) origin without path, query or fragment, e.g. "https://example.jp"';
const ORIGIN_LIST_HINT = 'expected comma-separated http(s) origins without path, e.g. "http://web:3000"';

/**
 * http(s) の origin（`scheme://host[:port]`）を正規化して返す。末尾の `/` だけは許して落とす。
 * パス、クエリ、断片、利用者の情報があれば例外にする（例外の文は案内に使わない）
 */
export function parseOrigin(value: string): string {
  const url = new URL(value.trim());
  const valid =
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === '' &&
    url.username === '' &&
    url.password === '' &&
    !/[?#]/.test(value);
  if (!valid) throw new Error('not an origin');
  return url.origin;
}

/** カンマ区切りの一覧。前後の空白を落とし、空の項目を捨てる */
function splitList(value: string): string[] {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
}

/** テスト専用のログインを有効にできる NODE_ENV */
const TEST_LOGIN_NODE_ENVS: ReadonlySet<string> = new Set(['development', 'test']);

/** 天気の提供元。fixed は開発と E2E 用の固定の値（ネットワークに出ない）。本番では使えない */
export const WEATHER_PROVIDERS = ['open-meteo', 'fixed'] as const;
/** Open-Meteo の予報（直近 90 日まで）と、過去の予報の接続先の既定 */
const OPEN_METEO_FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const OPEN_METEO_HISTORY_URL = 'https://historical-forecast-api.open-meteo.com/v1/forecast';

const parseOriginList = (value: string): readonly string[] => [...new Set(splitList(value).map(parseOrigin))];

export const apiEnvSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  API_PORT: z.coerce.number().int().min(1).max(65535),
  /** X-Forwarded-For を信頼する転送元の IP か CIDR（カンマ区切り。web のコンテナのネットワーク）。"none" はどれも信頼しない */
  TRUSTED_PROXIES: parsed(parseTrustedProxies, `expected comma-separated IPs or CIDRs, or "${NO_TRUSTED_PROXIES}"`),
  /** GET と HEAD の上限（"回数/秒"） */
  RATE_LIMIT_READ: parsed(parseRateLimitRule, RATE_LIMIT_HINT),
  /** そのほかのメソッドの上限（"回数/秒"） */
  RATE_LIMIT_WRITE: parsed(parseRateLimitRule, RATE_LIMIT_HINT),
  /** 公開の Web の origin。Better Auth の baseURL（`${WEB_ORIGIN}/api/auth`）と OAuth のリダイレクト URI に使う */
  WEB_ORIGIN: parsed(parseOrigin, ORIGIN_HINT),
  /**
   * Origin の検査で追加で許す origin（カンマ区切り。E2E のブラウザの origin）。検査の結果は
   * WEB_ORIGIN を先頭に含み、重複のない一覧になる（3.5）
   */
  TRUSTED_WEB_ORIGINS: parsed(parseOriginList, ORIGIN_LIST_HINT).default([]),
  /** Cookie の署名などに使う秘密（32 文字以上） */
  BETTER_AUTH_SECRET: z.string().min(32),
  /** Google の OAuth のクライアント */
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  /**
   * 管理者の Google の sub（カンマ区切り。任意）。画面からは変えられず、運用者が .env で決める (9.2, 9.4)
   */
  ADMIN_GOOGLE_SUBS: z
    .string()
    .default('')
    .transform((value): ReadonlySet<string> => new Set(splitList(value))),
  /** テスト専用のログイン（E2E 用）。既定は無効。NODE_ENV が development か test のときだけ有効にできる */
  AUTH_TEST_LOGIN: z.enum(['enabled', 'disabled']).default('disabled'),
  /**
   * 天気の提供元（11.3）。既定は Open-Meteo。fixed（固定の値）は開発と E2E 用で、NODE_ENV が production の
   * ときは選べない
   */
  WEATHER_PROVIDER: z.enum(WEATHER_PROVIDERS).default('open-meteo'),
  /** 天気の予報の接続先（11.3）。有償の契約では customer-api の URL に替える */
  WEATHER_API_URL: z.url({ protocol: /^https?$/ }).default(OPEN_METEO_FORECAST_URL),
  /** 90 日より前の天気の接続先（11.3） */
  WEATHER_HISTORY_API_URL: z.url({ protocol: /^https?$/ }).default(OPEN_METEO_HISTORY_URL),
  /** 天気の提供元の API キー（任意。有償の契約のときだけ。11.3）。ないときは null */
  WEATHER_API_KEY: z
    .string()
    .optional()
    .transform((value) => value ?? null),
  /** 「約 1 km」の公開位置のずらしの鍵（32 文字以上）。替えると、次に保存した投稿の円が動く */
  LOCATION_FUZZ_SECRET: z.string().min(32),
  /**
   * 実行の環境。development と test のほか（未設定も含む）では、テスト専用のログインを有効にできない。
   * production では、固定の値の天気の提供元を選べない
   */
  NODE_ENV: z.string().optional(),
})
  .overwrite((env) => ({
    ...env,
    TRUSTED_WEB_ORIGINS: [...new Set([env.WEB_ORIGIN, ...env.TRUSTED_WEB_ORIGINS])],
  }))
  .superRefine(
    (env, ctx) => {
      // 設定を忘れた本番で開かないよう、許す環境を列挙する（未設定や production では止める）
      if (env.AUTH_TEST_LOGIN === 'enabled' && !TEST_LOGIN_NODE_ENVS.has(env.NODE_ENV ?? '')) {
        ctx.addIssue({
          code: 'custom',
          path: ['AUTH_TEST_LOGIN'],
          message: 'the test-only login can be enabled only when NODE_ENV is development or test',
        });
      }
    },
    // ほかの変数に誤りがあっても、この検査は行う（両方の変数を読めたときだけ）
    { when: ({ issues }) => !issues.some((issue) => issue.path?.[0] === 'AUTH_TEST_LOGIN' || issue.path?.[0] === 'NODE_ENV') },
  )
  .superRefine(
    (env, ctx) => {
      // 本番で固定の値を天気として保存しないよう、production では止める（固定の値は開発と E2E 用）
      if (env.WEATHER_PROVIDER === 'fixed' && env.NODE_ENV === 'production') {
        ctx.addIssue({
          code: 'custom',
          path: ['WEATHER_PROVIDER'],
          message: 'the fixed weather provider cannot be used when NODE_ENV is production',
        });
      }
    },
    { when: ({ issues }) => !issues.some((issue) => issue.path?.[0] === 'WEATHER_PROVIDER' || issue.path?.[0] === 'NODE_ENV') },
  );

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export function loadApiEnv(source: EnvSource = process.env): ApiEnv {
  return parseEnv(apiEnvSchema, source, 'api');
}
