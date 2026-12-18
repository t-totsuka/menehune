// テスト専用のログインの Better Auth のプラグイン（design.md「TestLoginPlugin」）。
// Google に接続せずに、本番と同じ作成（作成の前のフック）とセッションの処理で会員としてログインする（E2E と結合テスト）。
// 登録するのは AUTH_TEST_LOGIN=enabled のときだけ（better-auth.ts）。NODE_ENV が development か test でなければ、有効にすると環境変数の検査で起動しない
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { z } from 'zod';

/** Google のアカウントとして保存する（本番の Google のログインと同じ providerId） */
const GOOGLE_PROVIDER_ID = 'google';

const bodySchema = z.object({
  /** Google の sub の代わり */
  subject: z.string().min(1).max(255),
  /** Google の名前の代わり（6.2 の確認に使う） */
  name: z.string().optional(),
});

/**
 * 作成の前のフックが捨てることを確かめるため、本番の Google から来うる値をわざと入れる（design.md「TestLoginPlugin」）。
 * 保存される値はフック（prepareNewUser と、アカウントのトークンの null）が決める (2.1、2.2)
 */
function realisticGoogleUser(subject: string, name: string | undefined) {
  return {
    name: name ?? '',
    email: `test-login-${subject}@gmail.com`,
    emailVerified: true,
    image: 'https://lh3.googleusercontent.com/a/test-login-picture',
  };
}

function realisticGoogleAccount(subject: string) {
  return {
    providerId: GOOGLE_PROVIDER_ID,
    accountId: subject,
    accessToken: 'test-login-access-token',
    refreshToken: 'test-login-refresh-token',
    idToken: 'test-login-id-token',
    accessTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    scope: 'openid,profile,email',
  };
}

export function testLoginPlugin() {
  return {
    id: 'menehune-test-login',
    endpoints: {
      testOnlySignIn: createAuthEndpoint(
        '/test-only/sign-in',
        { method: 'POST', body: bodySchema },
        async (ctx) => {
          const { subject, name } = ctx.body;
          const { internalAdapter } = ctx.context;
          // 同じアカウントがあればその会員。2 回目からは表示名もトークンも書かない (1.4)
          const owner = await internalAdapter.findAccountOwnerByKey({ providerId: GOOGLE_PROVIDER_ID, accountId: subject });
          if (owner?.kind === 'orphaned') throw new APIError('INTERNAL_SERVER_ERROR', { message: 'Account has no user' });
          const user =
            owner?.kind === 'owned'
              ? owner.user
              : // 本番と同じ作成の処理。user、account の create.before のフックを通る (1.3、2.1、2.2、6.2、7.5)
                (await internalAdapter.createOAuthUser(realisticGoogleUser(subject, name), realisticGoogleAccount(subject))).user;
          // 端末（ログイン）ごとに別のセッション。session の create.before のフックで IP と User-Agent を null にする (2.1、3.3)
          const session = await internalAdapter.createSession(user.id);
          if (!session) throw new APIError('INTERNAL_SERVER_ERROR', { message: 'Failed to create session' });
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ ok: true as const });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
