// テスト専用のログイン（design.md「TestLoginPlugin」）で、本番と同じ作成とセッションの処理を通し、保存される行を一時の DB で確かめる。
// 初回のログインの会員の行（1.3、2.1、2.2、6.2、7.5、8.2、8.4、8.6）、2 回目のログインで行が増えず表示名が保たれること（1.4）、
// 端末（ログイン）ごとに別のセッションになること（3.3）、ブラウザを閉じても残る Cookie が付くこと（3.1）、無効のときに窓口がないこと
import { fileURLToPath } from 'node:url';
import { createDb, runMigrations, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { SESSION_COOKIE_NAMES } from '@menehune/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogger } from '../http/logger';
import { createAuth, type AuthConfig, type AuthService } from './better-auth';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const WEB_ORIGIN = 'http://localhost:3000';
const SIGN_IN_URL = `${WEB_ORIGIN}/api/auth/test-only/sign-in`;
const HOUR = 3600;
const EXPIRES_IN = 30 * 24 * HOUR + HOUR;

const config = (testLogin: boolean): AuthConfig => ({
  webOrigin: WEB_ORIGIN,
  trustedOrigins: [WEB_ORIGIN, 'http://web:3000'],
  secret: 'test-secret-0123456789abcdefghijklmnopqrstuvwxyz',
  google: { clientId: 'test-client-id.apps.googleusercontent.com', clientSecret: 'test-client-secret' },
  testLogin,
});

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let enabled: AuthService;
let disabled: AuthService;

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
  enabled = createAuth(handle.db, config(true), createLogger(() => {}));
  disabled = createAuth(handle.db, config(false), createLogger(() => {}));
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

/** ブラウザと同じように、Origin、言語の Cookie、User-Agent、転送元の IP を付けて送る */
function signIn(auth: AuthService, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return auth.handle(
    new Request(SIGN_IN_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: WEB_ORIGIN,
        cookie: 'locale=en',
        'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) TestBrowser/1.0',
        'x-forwarded-for': '203.0.113.7',
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
}

/** 応答の Set-Cookie から、セッションの Cookie（name=value）を取り出す */
function sessionCookieOf(res: Response): string {
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAMES[0]}=`));
  expect(cookie).toBeDefined();
  return (cookie ?? '').split(';')[0] ?? '';
}

const accountOf = (subject: string) =>
  handle.db.query.accounts.findMany({ where: (a, { and, eq: equals }) => and(equals(a.providerId, 'google'), equals(a.accountId, subject)) });

describe('テスト専用のログインが有効のとき', () => {
  it('creates the member through the production hooks and stores only the minimum (1.3, 2.1, 2.2, 6.2, 7.5, 8.2, 8.4, 8.6)', async () => {
    const subject = 'google-sub-first-login-000000000001';
    const name = 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめも'; // 35 文字
    const res = await signIn(enabled, { subject, name });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const cookie = sessionCookieOf(res);

    const [account, ...more] = await accountOf(subject);
    expect(more).toHaveLength(0);
    expect(account).toMatchObject({
      accessToken: null,
      refreshToken: null,
      idToken: null,
      accessTokenExpiresAt: null,
      refreshTokenExpiresAt: null,
      scope: null,
    });

    const user = await handle.db.query.users.findFirst({ where: (u, { eq: equals }) => equals(u.id, account?.userId ?? '') });
    expect(user).toMatchObject({
      name: [...name].slice(0, 30).join(''),
      locale: 'en',
      image: null,
      emailVerified: false,
      defaultGuestVisible: true,
      defaultLocationPrecision: 'municipality',
      replyNotices: true,
    });
    // わざと渡した本物らしいメールは捨てられ、識別子を含まない仮のメールになる
    expect(user?.email).toMatch(/^[0-9a-f-]{36}@member\.invalid$/);
    expect(user?.email).not.toContain(subject);

    const userSessions = await handle.db.query.sessions.findMany({ where: (s, { eq: equals }) => equals(s.userId, user?.id ?? '') });
    expect(userSessions).toHaveLength(1);
    expect(userSessions[0]).toMatchObject({ ipAddress: null, userAgent: null });

    // 付いた Cookie でセッションが読める
    expect(await enabled.readSession(new Headers({ cookie }), { refresh: false })).toMatchObject({ kind: 'active', userId: user?.id });
  });

  it('sets a persistent session cookie that survives closing the browser, with HttpOnly and SameSite=Lax (3.1)', async () => {
    const res = await signIn(enabled, { subject: 'google-sub-persistent-cookie-000000000006', name: 'Persistent' });
    expect(res.status).toBe(200);
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAMES[0]}=`));
    expect(cookie).toBeDefined();
    // Max-Age がないとブラウザを閉じたときに消える Cookie になる。期限はセッションと同じ 30 日 + 1 時間
    expect(cookie).toContain(`Max-Age=${EXPIRES_IN}`);
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/;\s*SameSite=Lax/i);
  });

  it('uses the default display name of the locale when the name is missing (6.2, 7.5)', async () => {
    const subject = 'google-sub-no-name-000000000002';
    const res = await signIn(enabled, { subject }, { cookie: 'locale=ja' });
    expect(res.status).toBe(200);
    const [account] = await accountOf(subject);
    const user = await handle.db.query.users.findFirst({ where: (u, { eq: equals }) => equals(u.id, account?.userId ?? '') });
    expect(user).toMatchObject({ name: 'ユーザ', locale: 'ja' });
  });

  it('signs the same member in again without new rows, keeps the edited name, and adds a separate session per login (1.4, 3.3)', async () => {
    const subject = 'google-sub-second-login-000000000003';
    const first = await signIn(enabled, { subject, name: 'First Name' });
    expect(first.status).toBe(200);
    const [account] = await accountOf(subject);
    const userId = account?.userId ?? '';
    // 設定の画面で表示名と言語を変えたのと同じ状態にする
    expect(userId).toMatch(/^[0-9a-f-]{36}$/);
    await handle.db.execute(`update users set name = '編集した名前', locale = 'ja' where id = '${userId}'`);
    const usersBefore = (await handle.db.query.users.findMany()).length;
    const accountsBefore = (await handle.db.query.accounts.findMany()).length;

    const second = await signIn(enabled, { subject, name: 'Changed Google Name' }, { cookie: 'locale=en' });
    expect(second.status).toBe(200);

    expect((await handle.db.query.users.findMany()).length).toBe(usersBefore);
    expect((await handle.db.query.accounts.findMany()).length).toBe(accountsBefore);
    expect(await accountOf(subject)).toHaveLength(1);
    const user = await handle.db.query.users.findFirst({ where: (u, { eq: equals }) => equals(u.id, userId) });
    expect(user).toMatchObject({ name: '編集した名前', locale: 'ja' });

    const userSessions = await handle.db.query.sessions.findMany({ where: (s, { eq: equals }) => equals(s.userId, userId) });
    expect(userSessions).toHaveLength(2);
    expect(new Set(userSessions.map((s) => s.token)).size).toBe(2);
    for (const session of userSessions) expect(session).toMatchObject({ ipAddress: null, userAgent: null });
    expect(sessionCookieOf(first)).not.toBe(sessionCookieOf(second));
  });

  it('rejects a body without a subject (400) and a request with cookies from an untrusted origin (403)', async () => {
    expect((await signIn(enabled, { name: 'No Subject' })).status).toBe(400);
    expect((await signIn(enabled, { subject: '' })).status).toBe(400);
    expect((await signIn(enabled, { subject: 'google-sub-evil-000000000004' }, { origin: 'https://evil.example' })).status).toBe(403);
    expect(await accountOf('google-sub-evil-000000000004')).toHaveLength(0);
  });
});

describe('テスト専用のログインが無効のとき', () => {
  it('has no endpoint (404) and creates nothing', async () => {
    const subject = 'google-sub-disabled-000000000005';
    expect(disabled.testLoginEnabled).toBe(false);
    expect(enabled.testLoginEnabled).toBe(true);
    expect((await signIn(disabled, { subject, name: 'Disabled' })).status).toBe(404);
    expect(await accountOf(subject)).toHaveLength(0);
  });
});
