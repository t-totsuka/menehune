// AuthUsersRoute（design.md「AuthUsersRoute」）を、API のアプリ全体と一時の DB で確かめる。
// Better Auth の窓口の許可の一覧（1.1、3.4、9.4）、会員の窓口が識別子もトークンも返さないこと（2.6）、
// 延長の窓口だけが期限を延ばすこと（3.2、3.6）、ログアウトでその端末のセッションだけが消えること（4.2）
import { fileURLToPath } from 'node:url';
import { createDb, eq, runMigrations, sessions, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { SESSION_COOKIE_NAMES } from '@menehune/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { createLogger } from '../http/logger';
import { TEST_WEB_ORIGIN, testAppDeps, type TestAppOptions } from '../test-support';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const HOUR = 3600;
const EXPIRES_IN = 30 * 24 * HOUR + HOUR;
const ADMIN_SUB = 'google-sub-admin-route-000000000001';

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let app: ReturnType<typeof createApp>;
let disabledApp: ReturnType<typeof createApp>;

const build = (options: TestAppOptions) => createApp(testAppDeps(handle, createLogger(() => {}), options));

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
  app = build({ auth: { testLogin: true }, adminSubs: new Set([ADMIN_SUB]) });
  disabledApp = build({ auth: { testLogin: false } });
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

/** テスト専用のログインでログインし、セッションの Cookie（name=value）を返す */
async function login(subject: string, name?: string): Promise<string> {
  const res = await app.request('/api/auth/test-only/sign-in', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: TEST_WEB_ORIGIN },
    body: JSON.stringify({ subject, name }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAMES[0]}=`));
  expect(cookie).toBeDefined();
  return (cookie ?? '').split(';')[0] ?? '';
}

/** Cookie の値（署名付き）からセッションのトークンを取り出す */
const tokenOf = (cookie: string): string => decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1)).split('.')[0] ?? '';
const findSession = (token: string) => handle.db.query.sessions.findFirst({ where: (s, { eq: equals }) => equals(s.token, token) });
const sessionCookieOf = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAMES[0]}=`));

describe('Better Auth の窓口の許可の一覧 (1.1, 3.4, 9.4)', () => {
  it('answers 404 in the common shape for Better Auth endpoints that are not allowed, even with a session', async () => {
    const cookie = await login('google-sub-allowlist-000000000001');
    const requests: [string, string][] = [
      ['GET', '/api/auth/get-session'],
      ['POST', '/api/auth/update-user'],
      ['POST', '/api/auth/delete-user'],
      ['GET', '/api/auth/list-sessions'],
      ['POST', '/api/auth/revoke-sessions'],
      ['POST', '/api/auth/sign-in/email'],
      ['POST', '/api/auth/sign-up/email'],
      ['GET', '/api/auth/ok'],
    ];
    for (const [method, path] of requests) {
      const res = await app.request(path, {
        method,
        headers: { cookie, origin: TEST_WEB_ORIGIN, 'content-type': 'application/json' },
        ...(method === 'POST' ? { body: JSON.stringify({ name: 'changed' }) } : {}),
      });
      expect({ path, status: res.status }).toEqual({ path, status: 404 });
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({ error: { code: 'not_found', messageKey: 'error.not-found' } });
      expect(text).not.toContain(tokenOf(cookie));
    }
  });

  it('passes sign-in to Better Auth and returns the Google URL (1.1)', async () => {
    const res = await app.request('/api/auth/sign-in/social', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: TEST_WEB_ORIGIN },
      body: JSON.stringify({ provider: 'google', callbackURL: '/login/complete', errorCallbackURL: '/login', disableRedirect: true }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { url: string; redirect: boolean };
    expect(new URL(body.url).origin).toBe('https://accounts.google.com');
    expect(body.redirect).toBe(false);
  });

  it('rejects sign-in, sign-out and test login without an allowed Origin, even without cookies (3.5)', async () => {
    for (const path of ['/api/auth/sign-in/social', '/api/auth/sign-out', '/api/auth/test-only/sign-in']) {
      for (const headers of [{}, { origin: 'https://evil.example' }]) {
        const res = await app.request(path, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body: JSON.stringify({ provider: 'google', subject: 'google-sub-no-origin-000000000001' }),
        });
        expect({ path, status: res.status }).toEqual({ path, status: 403 });
      }
    }
    expect(await handle.db.query.accounts.findFirst({ where: (a, { eq: equals }) => equals(a.accountId, 'google-sub-no-origin-000000000001') })).toBeUndefined();
  });

  it('passes the Google callback to Better Auth (errors go back to the login page)', async () => {
    const res = await app.request('/api/auth/callback/google?code=x', { method: 'GET' });
    expect(res.status).toBe(302);
    const location = new URL(res.headers.get('location') ?? '');
    expect(`${location.origin}${location.pathname}`).toBe(`${TEST_WEB_ORIGIN}/login`);
  });

  it('does not expose the test login when it is disabled', async () => {
    const res = await disabledApp.request('/api/auth/test-only/sign-in', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: TEST_WEB_ORIGIN },
      body: JSON.stringify({ subject: 'google-sub-disabled-000000000001' }),
    });
    expect(res.status).toBe(404);
  });
});

describe('GET /api/me (2.6, 3.6)', () => {
  it('returns member null without a session, with a forged cookie, and with an expired session', async () => {
    const noCookie = await app.request('/api/me');
    expect(noCookie.status).toBe(200);
    expect(await noCookie.json()).toEqual({ member: null });

    const forged = await app.request('/api/me', { headers: { cookie: `${SESSION_COOKIE_NAMES[0]}=forged.forged` } });
    expect(await forged.json()).toEqual({ member: null });

    const cookie = await login('google-sub-expired-000000000001');
    await handle.db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(sessions.token, tokenOf(cookie)));
    expect(await (await app.request('/api/me', { headers: { cookie } })).json()).toEqual({ member: null });
  });

  it('returns the member without the Google sub, ids, email or tokens', async () => {
    const subject = 'google-sub-me-view-000000000001';
    const cookie = await login(subject, 'ほしぞら');
    const res = await app.request('/api/me', { headers: { cookie } });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({
      member: {
        displayName: 'ほしぞら',
        isAdmin: false,
        locale: 'ja',
        settings: { defaultGuestVisible: true, defaultLocationPrecision: 'municipality', replyNotices: true },
      },
    });
    const token = tokenOf(cookie);
    const session = await findSession(token);
    const user = await handle.db.query.users.findFirst({ where: (u, { eq: equals }) => equals(u.id, session?.userId ?? '') });
    for (const secret of [subject, token, cookie, session?.userId ?? '-', user?.email ?? '-']) expect(text).not.toContain(secret);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it('marks a member whose sub is in the admin list as admin (9.2)', async () => {
    const cookie = await login(ADMIN_SUB);
    expect(await (await app.request('/api/me', { headers: { cookie } })).json()).toMatchObject({ member: { isAdmin: true } });
  });
});

describe('GET /api/me/session (3.2, 3.6)', () => {
  it('extends the DB expiry and the cookie Max-Age after updateAge, while GET /api/me does not', async () => {
    const cookie = await login('google-sub-refresh-000000000001');
    const token = tokenOf(cookie);
    // updateAge（1 時間）を過ぎたセッションにする
    const old = new Date(Date.now() + (EXPIRES_IN - 2 * HOUR) * 1000);
    await handle.db.update(sessions).set({ expiresAt: old }).where(eq(sessions.token, token));

    const me = await app.request('/api/me', { headers: { cookie } });
    expect((await me.json()) as unknown).toMatchObject({ member: { displayName: expect.any(String) as unknown } });
    expect(me.headers.getSetCookie()).toEqual([]);
    expect((await findSession(token))?.expiresAt.getTime()).toBe(old.getTime());

    const before = Date.now();
    const res = await app.request('/api/me/session', { headers: { cookie } });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    const refreshed = sessionCookieOf(res);
    expect(refreshed).toContain(`Max-Age=${EXPIRES_IN}`);
    const expiresAt = (await findSession(token))?.expiresAt.getTime() ?? 0;
    expect(expiresAt).toBeGreaterThanOrEqual(before + EXPIRES_IN * 1000 - 1000);

    // 延ばした直後は updateAge の中なので、延ばさず Cookie も付けない
    const again = await app.request('/api/me/session', { headers: { cookie } });
    expect(again.status).toBe(204);
    expect(sessionCookieOf(again)).toBeUndefined();
    expect((await findSession(token))?.expiresAt.getTime()).toBe(expiresAt);
  });

  it('answers 204 without Set-Cookie when there is no live session', async () => {
    const none = await app.request('/api/me/session');
    expect(none.status).toBe(204);
    expect(sessionCookieOf(none)).toBeUndefined();

    const cookie = await login('google-sub-refresh-expired-000000000001');
    await handle.db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(sessions.token, tokenOf(cookie)));
    const expired = await app.request('/api/me/session', { headers: { cookie } });
    expect(expired.status).toBe(204);
    expect(sessionCookieOf(expired)).toBeUndefined();
    expect(await findSession(tokenOf(cookie))).toBeUndefined();
  });
});

describe('POST /api/auth/sign-out (4.2)', () => {
  it('deletes only the session of the device that signs out', async () => {
    const subject = 'google-sub-sign-out-000000000001';
    const first = await login(subject);
    const second = await login(subject);
    expect(tokenOf(first)).not.toBe(tokenOf(second));

    const res = await app.request('/api/auth/sign-out', { method: 'POST', headers: { cookie: first, origin: TEST_WEB_ORIGIN } });
    expect(res.status).toBe(200);
    expect(sessionCookieOf(res)).toMatch(/Max-Age=0/);

    expect(await findSession(tokenOf(first))).toBeUndefined();
    expect(await findSession(tokenOf(second))).toBeDefined();
    expect(await (await app.request('/api/me', { headers: { cookie: first } })).json()).toEqual({ member: null });
    expect(await (await app.request('/api/me', { headers: { cookie: second } })).json()).toMatchObject({ member: { isAdmin: false } });
  });
});
