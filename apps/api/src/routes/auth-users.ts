// AuthUsersRoute（design.md「AuthUsersRoute」）：Better Auth の窓口を必要なものだけ通し、会員の窓口を提供する。
// /api/auth の下で通すのは、ログインの開始、Google からの戻り、ログアウト、（有効なときだけ）テスト専用のログインだけ。
// ほかの Better Auth の窓口（/get-session、/update-user、/delete-user、/list-sessions など）は、ここに道がないので
// app.notFound の 404 になる（3.4、9.4）。/get-session の応答はセッションのトークンを含むので、とくに通さない。
// /me* の窓口は会員の ID を入力に持たず、セッションの会員だけを使う（9.7）
import { zValidator } from '@hono/zod-validator';
import { LOCALES, type Locale } from '@menehune/i18n';
import { checkDisplayName, LOCATION_PRECISIONS } from '@menehune/shared';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AuthService } from '../auth/better-auth';
import type { Member, MemberSettings, MemberStore } from '../auth/members';
import { ApiError, validationHook } from '../http/errors';
import { memberMiddleware, requireMember, sameOriginGuard, type MemberEnv } from '../http/member';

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

/** 表示名を検査の前に切る長さ（過大な入力を数えずに拒む。design.md「Data Contracts & Integration」） */
const DISPLAY_NAME_INPUT_LIMIT = 200;

/** PUT /api/me/settings の本文（SettingsBody）。表示名の長さと空白は、ハンドラで checkDisplayName が検査する */
const settingsBodySchema = z.object({
  displayName: z.string(),
  defaultGuestVisible: z.boolean(),
  defaultLocationPrecision: z.enum(LOCATION_PRECISIONS),
  replyNotices: z.boolean(),
});

/** PUT /api/me/locale の本文 */
const localeBodySchema = z.object({ locale: z.enum(LOCALES) });

/** 表示名の誤り：欄の誤り fields.displayName として 400（6.3、6.4） */
const invalidDisplayName = () => new ApiError('bad_request', 'error.validation', { fields: { displayName: 'auth.display-name.invalid' } });

/** requireMember を通った要求の会員。窓口の処理の途中で会員の行が消えたときと同じく、なければ 401 */
const loginRequired = () => new ApiError('unauthorized', 'error.login-required');
function sessionMember(c: Context<MemberEnv>): Member {
  const member = c.var.member;
  if (member === null) throw loginRequired();
  return member;
}

export function authUsersRoute(deps: AuthUsersRouteDeps) {
  const { auth, members } = deps;
  // Better Auth の Origin の検査は Cookie のある要求だけなので、Cookie のない POST もここで拒む（3.5）
  const guard = sameOriginGuard(deps.trustedOrigins);
  const toBetterAuth = (c: Context) => auth.handle(c.req.raw);
  // 会員の変更の窓口：他のサイトからの要求（403。3.5）と未ログイン（401。9.5）を、会員を読む前・入力を見る前に拒む
  const readMember = memberMiddleware({ auth, members });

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
    })
    // 本人の設定をまとめて保存する（6.5、6.8）。表示名は前後の空白を除いて保存し、誤りは欄の誤りの 400（6.3）
    .put('/me/settings', guard, readMember, requireMember, zValidator('json', settingsBodySchema, validationHook), async (c) => {
      const member = sessionMember(c);
      const body = c.req.valid('json');
      const displayName = checkDisplayName(body.displayName.slice(0, DISPLAY_NAME_INPUT_LIMIT));
      if (!displayName.ok) throw invalidDisplayName();
      const saved = await members.saveSettings(member.id, {
        displayName: displayName.value,
        defaultGuestVisible: body.defaultGuestVisible,
        defaultLocationPrecision: body.defaultLocationPrecision,
        replyNotices: body.replyNotices,
      });
      // セッションを読んだあとに退会などで行が消えた
      if (saved === null) throw loginRequired();
      c.header('Cache-Control', 'no-store');
      return c.json({ member: toMeView(saved) }, 200);
    })
    // 言語を会員の設定に保存する（7.1）
    .put('/me/locale', guard, readMember, requireMember, zValidator('json', localeBodySchema, validationHook), async (c) => {
      const member = sessionMember(c);
      if (!(await members.saveLocale(member.id, c.req.valid('json').locale))) throw loginRequired();
      return c.body(null, 204);
    })
    // 退会（10.3、10.6）：会員の行を消し（セッションとアカウントも消える）、この端末のセッションの Cookie を消す。
    // 退会の記録は MemberStore.withdraw が会員の ID だけを付けて出す（design.md「Monitoring」）
    .delete('/me', guard, readMember, requireMember, async (c) => {
      const member = sessionMember(c);
      await members.withdraw(member.id);
      c.header('Set-Cookie', auth.clearSessionCookie());
      return c.body(null, 204);
    });

  // テスト専用のログインは、プラグインを登録したとき（AUTH_TEST_LOGIN=enabled）だけ通す。Web の型には載せない
  if (auth.testLoginEnabled) route.post('/auth/test-only/sign-in', guard, toBetterAuth);

  return route;
}
