// Better Auth を、保存を最小にした構成で作る（design.md「AuthService」「Better Auth の構成」）。
// ほかのファイルは Better Auth を直接読まず、ここが返す AuthService を通す。
// 保存しないもの：Google のメール、画像、トークン、IP、User-Agent（2.1、2.2）。スコープは openid と profile だけ（2.2）
import { randomUUID } from 'node:crypto';
import { accounts, sessions, users, verifications, type Db } from '@menehune/db';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { isAPIError } from 'better-auth/api';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { getCookies } from 'better-auth/cookies';
import { serialize } from 'hono/utils/cookie';
import type { Logger } from '../http/logger';
import { mapGoogleProfile, prepareNewUser } from './profile';
import { testLoginPlugin } from './test-login';

export interface AuthConfig {
  /** 公開の Web の origin（例：https://example.jp）。baseURL は `${webOrigin}/api/auth` */
  webOrigin: string;
  /** Origin の検査で許す origin（webOrigin を含む） */
  trustedOrigins: readonly string[];
  secret: string;
  google: { clientId: string; clientSecret: string };
  /** true のときだけテスト専用のログインのプラグインを登録する */
  testLogin: boolean;
}

export type SessionRead =
  | { kind: 'none' }
  // setCookie は延長したときだけ
  | { kind: 'active'; userId: string; setCookie: readonly string[] };

export interface AuthService {
  /** 許可の一覧の窓口に渡す。Request を受けて Response を返す */
  handle(request: Request): Promise<Response>;
  /** Cookie からセッションを読む。refresh が false なら期限を延ばさない (3.2、3.6) */
  readSession(headers: Headers, options: { refresh: boolean }): Promise<SessionRead>;
  /** セッションの Cookie を消す Set-Cookie（退会のあとに付ける） */
  clearSessionCookie(): string;
  /** テスト専用のログインの窓口が有効か */
  readonly testLoginEnabled: boolean;
}

const HOUR_SECONDS = 60 * 60;
/** 30 日と 1 時間。updateAge の粒度があっても 30 日より前に終わらない (3.2) */
const SESSION_EXPIRES_IN = 30 * 24 * HOUR_SECONDS + HOUR_SECONDS;
/** 期限を延ばす間隔 (3.2) */
const SESSION_UPDATE_AGE = HOUR_SECONDS;
/** Cookie の名前の接頭辞。@menehune/shared の SESSION_COOKIE_NAMES と同じ名前になる */
const COOKIE_PREFIX = 'menehune';

type BetterAuthLogLevel = 'debug' | 'info' | 'warn' | 'error';

/**
 * Better Auth のログの引数を、値を含まない形にする。Error は name と（あれば）DB のエラーのコードだけを残す。
 * エラーの文や付いてくるオブジェクトには、SQL の引数（Google の識別子）、ID トークン、Cookie の値が
 * 入ることがあるので出さない（Monitoring）
 */
function describeLogArgs(args: readonly unknown[]): { errors?: { name: string; code?: string }[] } {
  const errors = args
    .filter((arg): arg is Error => arg instanceof Error)
    .map((error) => {
      const code = (error as { code?: unknown }).code;
      return typeof code === 'string' ? { name: error.name, code } : { name: error.name };
    });
  return errors.length === 0 ? {} : { errors };
}

/** Better Auth のログを既存のロガーに渡す */
function betterAuthLogger(logger: Logger): NonNullable<BetterAuthOptions['logger']> {
  return {
    level: 'warn',
    disableColors: true,
    log: (level: BetterAuthLogLevel, message: unknown, ...args: unknown[]) => {
      const msg = typeof message === 'string' ? message : 'better-auth';
      const fields = { source: 'better-auth', ...describeLogArgs(typeof message === 'string' ? args : [message, ...args]) };
      if (level === 'error') logger.error(msg, fields);
      else if (level === 'warn') logger.warn(msg, fields);
      else logger.info(msg, fields);
    },
  };
}

/** フックの文脈のうち読むもの（要求のない呼び出しでは null） */
type HookContext = { headers?: Headers | undefined; request?: Request | undefined } | null;

/** フックの文脈から、要求のヘッダーを取る */
function headersOf(context: HookContext): Headers | undefined {
  return context?.headers ?? context?.request?.headers;
}

function authOptions(db: Db, config: AuthConfig, logger: Logger) {
  const baseURL = `${config.webOrigin}/api/auth`;
  return {
    appName: 'menehune',
    baseURL,
    secret: config.secret,
    trustedOrigins: [...config.trustedOrigins],
    // 利用者とアカウントの作成を 1 つのトランザクションにする
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { user: users, session: sessions, account: accounts, verification: verifications },
      transaction: true,
    }),
    // 既存の hono-rate-limiter（信頼する転送元の判定つき）に任せる
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    logger: betterAuthLogger(logger),
    // state がないなどの失敗も、Web のログインの画面に戻す (1.7)
    onAPIError: { errorURL: `${config.webOrigin}/login` },
    session: {
      expiresIn: SESSION_EXPIRES_IN,
      updateAge: SESSION_UPDATE_AGE,
      // 退会とログアウトをすぐ効かせるため、Cookie のキャッシュは使わない（既定のまま無効）
    },
    // 2 回目からのログインでトークンを書かない (2.1)
    account: { updateAccountOnSignIn: false },
    socialProviders: {
      google: {
        clientId: config.google.clientId,
        clientSecret: config.google.clientSecret,
        // メールと画像を受け取らない (2.2)
        disableDefaultScope: true,
        scope: ['openid', 'profile'],
        prompt: 'select_account' as const,
        // 2 回目からのログインで表示名を上書きしない (1.4)
        overrideUserInfoOnSignIn: false,
        // メールの必須の検査（email_not_found）を通すための仮の値。Google の画像は undefined で消す
        // （型が null を許さない）。保存する値は user.create.before が決める
        mapProfileToUser: (profile: { sub: string; name?: string }) => ({ ...mapGoogleProfile(profile, randomUUID), image: undefined }),
      },
    },
    user: {
      // 設定の列。Better Auth の窓口からは変えられない (8.2、8.4、8.6、7.1)
      additionalFields: {
        locale: { type: 'string', required: false, input: false },
        defaultGuestVisible: { type: 'boolean', required: false, input: false },
        defaultLocationPrecision: { type: 'string', required: false, input: false },
        replyNotices: { type: 'boolean', required: false, input: false },
      },
    },
    databaseHooks: {
      user: {
        create: {
          // 表示名（6.2）と言語（7.5）を決め、メール、画像、emailVerified を、どの経路から来ても上書きする (2.1、2.2)
          before: async (user: { name: string }, context: HookContext) => ({
            data: prepareNewUser(user, headersOf(context), randomUUID),
          }),
        },
      },
      account: {
        create: {
          // トークン、期限、scope を保存しない (2.1)
          before: async () => ({
            data: {
              accessToken: null,
              refreshToken: null,
              idToken: null,
              accessTokenExpiresAt: null,
              refreshTokenExpiresAt: null,
              scope: null,
            },
          }),
        },
      },
      session: {
        create: {
          // IP と User-Agent を保存しない (2.1)
          before: async () => ({ data: { ipAddress: null, userAgent: null } }),
        },
      },
    },
    // テスト専用のログインは、有効なときだけ登録する（無効なら窓口がなく 404）
    plugins: config.testLogin ? [testLoginPlugin()] : [],
    advanced: {
      // Cookie の名前を固定する（menehune.session_token。https では __Secure- が付く）(3.4)
      cookiePrefix: COOKIE_PREFIX,
      // IP を保存しない (2.1)
      ipAddress: { disableIpTracking: true },
      // Origin の検査を常に行う。Better Auth は NODE_ENV=test のとき既定で検査を止めるので、明示する (3.5)
      disableOriginCheck: false,
      // id は表の既定値 gen_random_uuid() が作る（pg のアダプタでは Better Auth は id を渡さない）
      database: { generateId: 'uuid' as const },
    },
  } satisfies BetterAuthOptions;
}

export function createAuth(db: Db, config: AuthConfig, logger: Logger): AuthService {
  const options = authOptions(db, config, logger);
  const auth = betterAuth(options);
  const sessionCookie = getCookies(options).sessionToken;

  return {
    handle: (request) => auth.handler(request),

    async readSession(headers, { refresh }) {
      let result;
      try {
        result = await auth.api.getSession({ headers, query: { disableRefresh: !refresh }, returnHeaders: true });
      } catch (error) {
        // 延長の直前に別の要求（ログアウト、退会）がセッションを消すと、Better Auth は UNAUTHORIZED を投げる。
        // DB にないセッションなので none にする（3.6）。DB の障害などはそのまま投げる
        if (isAPIError(error) && error.status === 'UNAUTHORIZED') return { kind: 'none' };
        throw error;
      }
      const { headers: responseHeaders, response } = result;
      if (!response) return { kind: 'none' };
      return { kind: 'active', userId: response.user.id, setCookie: responseHeaders.getSetCookie() };
    },

    clearSessionCookie: () =>
      serialize(sessionCookie.name, '', {
        path: sessionCookie.attributes.path ?? '/',
        httpOnly: sessionCookie.attributes.httpOnly ?? true,
        secure: sessionCookie.attributes.secure ?? false,
        sameSite: 'Lax',
        maxAge: 0,
      }),

    testLoginEnabled: config.testLogin,
  };
}
