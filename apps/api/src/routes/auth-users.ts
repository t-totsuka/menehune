// AuthUsersRoute（design.md「AuthUsersRoute」）：Better Auth の窓口を必要なものだけ通し、会員の窓口を提供する。
// /api/auth の下で通すのは、ログインの開始、Google からの戻り、ログアウト、（有効なときだけ）テスト専用のログインだけ。
// ほかの Better Auth の窓口（/get-session、/update-user、/delete-user、/list-sessions など）は、ここに道がないので
// app.notFound の 404 になる（3.4、9.4）。/get-session の応答はセッションのトークンを含むので、とくに通さない。
// /me* の窓口は会員の ID を入力に持たず、セッションの会員だけを使う（9.7）
import type { Locale } from '@menehune/i18n';
import { Hono, type Context } from 'hono';
import type { AuthService } from '../auth/better-auth';
import type { Member, MemberSettings, MemberStore } from '../auth/members';
import { memberMiddleware, sameOriginGuard, type MemberEnv } from '../http/member';

export interface AuthUsersRouteDeps {
  auth: AuthService;
  members: MemberStore;
  /** 変更の要求で許す origin（WEB_ORIGIN を含む） */
  trustedOrigins: readonly string[];
}

/** GET /api/me の会員。ID、Google の識別子、メール、トークンを含まない（2.6、3.4） */
export interface MeView {
  displayName: string;
  isAdmin: boolean;
  locale: Locale;
  settings: MemberSettings;
}

export function toMeView(member: Member): MeView {
  return {
    displayName: member.displayName,
    isAdmin: member.isAdmin,
    locale: member.locale,
    settings: {
      defaultGuestVisible: member.settings.defaultGuestVisible,
      defaultLocationPrecision: member.settings.defaultLocationPrecision,
      replyNotices: member.settings.replyNotices,
    },
  };
}

export function authUsersRoute(deps: AuthUsersRouteDeps) {
  const { auth, members } = deps;
  // Better Auth の Origin の検査は Cookie のある要求だけなので、Cookie のない POST もここで拒む（3.5）
  const guard = sameOriginGuard(deps.trustedOrigins);
  const toBetterAuth = (c: Context) => auth.handle(c.req.raw);

  const route = new Hono<MemberEnv>()
    // ログインの開始（1.1）
    .post('/auth/sign-in/social', guard, toBetterAuth)
    // Google からの戻り。Google の画面から移ってくるので Origin は問わない（state の検査が要求の偽造を防ぐ）
    .on(['GET', 'POST'], '/auth/callback/google', toBetterAuth)
    // ログアウト：その端末のセッションの行と Cookie だけを消す（4.2）
    .post('/auth/sign-out', guard, toBetterAuth)
    // 会員を返す。未ログイン、終わった・偽のセッションは会員なし（3.6）。SSR から呼ばれるので期限を延ばさない
    .get('/me', memberMiddleware({ auth, members }), (c) => {
      const member = c.var.member;
      // 会員ごとの応答なので、途中で保存させない
      c.header('Cache-Control', 'no-store');
      return c.json({ member: member === null ? null : toMeView(member) }, 200);
    })
    // ブラウザから呼ぶセッションの延長（3.2）。updateAge を過ぎていれば DB の期限と Cookie の Max-Age を延ばし、
    // そのときだけ Set-Cookie を付ける。セッションがなくても 204（本文は返さない）
    .get('/me/session', async (c) => {
      const session = await auth.readSession(c.req.raw.headers, { refresh: true });
      c.header('Cache-Control', 'no-store');
      if (session.kind === 'active') for (const cookie of session.setCookie) c.header('Set-Cookie', cookie, { append: true });
      return c.body(null, 204);
    });

  // テスト専用のログインは、プラグインを登録したとき（AUTH_TEST_LOGIN=enabled）だけ通す。Web の型には載せない
  if (auth.testLoginEnabled) route.post('/auth/test-only/sign-in', guard, toBetterAuth);

  return route;
}
