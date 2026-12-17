// AuthUsersRoute の会員の変更の窓口（design.md「AuthUsersRoute」）を、API のアプリ全体と一時の DB で確かめる。
// 設定の保存（6.3、6.5、6.8）、言語の保存（7.1）、退会（10.3、10.6、10.8）、未ログインと他のサイトからの要求を
// 拒むこと（9.5、3.5）、会員の ID を入力に持たず本人の行だけが変わること（9.7）
import { fileURLToPath } from 'node:url';
import { createDb, runMigrations, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { SESSION_COOKIE_NAMES } from '@menehune/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { createLogger } from '../http/logger';
import { TEST_WEB_ORIGIN, testAppDeps } from '../test-support';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const FOREIGN_ORIGIN = 'https://evil.example';

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
  app = createApp(testAppDeps(handle, createLogger(() => {}), { auth: { testLogin: true } }));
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

const tokenOf = (cookie: string): string => decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1)).split('.')[0] ?? '';
const userIdOf = async (cookie: string): Promise<string> => {
  const token = tokenOf(cookie);
  const session = await handle.db.query.sessions.findFirst({ where: (s, { eq }) => eq(s.token, token) });
  expect(session).toBeDefined();
  return session?.userId ?? '';
};
const findUser = (id: string) => handle.db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, id) });

const SETTINGS = { displayName: '  星見の人  ', defaultGuestVisible: false, defaultLocationPrecision: 'prefecture', replyNotices: false };

function send(method: string, path: string, options: { cookie?: string; origin?: string | null; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.cookie !== undefined) headers.cookie = options.cookie;
  if (options.origin !== null) headers.origin = options.origin ?? TEST_WEB_ORIGIN;
  return app.request(path, { method, headers, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }) });
}

describe('PUT /api/me/settings (6.3, 6.5, 6.8, 9.5, 9.7)', () => {
  it('saves all settings at once with the display name trimmed, and returns the member', async () => {
    const cookie = await login('google-sub-settings-000000000001', 'もとの名前');
    const res = await send('PUT', '/api/me/settings', { cookie, body: SETTINGS });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      member: {
        displayName: '星見の人',
        isAdmin: false,
        locale: 'ja',
        settings: { defaultGuestVisible: false, defaultLocationPrecision: 'prefecture', replyNotices: false },
      },
    });
    const user = await findUser(await userIdOf(cookie));
    expect(user).toMatchObject({ name: '星見の人', defaultGuestVisible: false, defaultLocationPrecision: 'prefecture', replyNotices: false });
    expect(await (await send('GET', '/api/me', { cookie })).json()).toMatchObject({ member: { displayName: '星見の人' } });
  });

  it('accepts a name of exactly 30 code points, counting emoji as one', async () => {
    const cookie = await login('google-sub-settings-30-000000000001');
    const name = `${'あ'.repeat(28)}🌙🌟`;
    const res = await send('PUT', '/api/me/settings', { cookie, body: { ...SETTINGS, displayName: name } });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ member: { displayName: name } });
  });

  it('answers 400 with a display name field error for 31 characters, whitespace only, and oversized input, changing nothing', async () => {
    const cookie = await login('google-sub-settings-invalid-000000000001', 'そのまま');
    const userId = await userIdOf(cookie);
    const before = await findUser(userId);
    for (const displayName of ['a'.repeat(31), '   　 ', 'x'.repeat(5000)]) {
      const res = await send('PUT', '/api/me/settings', { cookie, body: { ...SETTINGS, displayName } });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: 'bad_request', messageKey: 'error.validation', fields: { displayName: 'auth.display-name.invalid' } },
      });
    }
    expect(await findUser(userId)).toEqual(before);
  });

  it('answers 400 for other invalid fields', async () => {
    const cookie = await login('google-sub-settings-shape-000000000001');
    const bodies = [
      { ...SETTINGS, defaultLocationPrecision: 'street' },
      { ...SETTINGS, defaultGuestVisible: 'yes' },
      { displayName: 'なまえ' },
    ];
    for (const body of bodies) {
      const res = await send('PUT', '/api/me/settings', { cookie, body });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: 'bad_request' } });
    }
  });

  it('answers 401 without a session and 403 from another origin or without Origin, changing nothing', async () => {
    const unauthenticated = await send('PUT', '/api/me/settings', { body: SETTINGS });
    expect(unauthenticated.status).toBe(401);
    expect(await unauthenticated.json()).toEqual({ error: { code: 'unauthorized', messageKey: 'error.login-required' } });

    const cookie = await login('google-sub-settings-origin-000000000001', 'かわらない');
    for (const origin of [FOREIGN_ORIGIN, null]) {
      const res = await send('PUT', '/api/me/settings', { cookie, origin, body: SETTINGS });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: { code: 'forbidden', messageKey: 'error.no-permission' } });
    }
    expect(await findUser(await userIdOf(cookie))).toMatchObject({ name: 'かわらない', defaultGuestVisible: true });
  });

  it('changes only the row of the session member, ignoring any id in the body', async () => {
    const mine = await login('google-sub-settings-mine-000000000001', 'わたし');
    const other = await login('google-sub-settings-other-000000000001', 'ほかの人');
    const otherId = await userIdOf(other);
    const otherBefore = await findUser(otherId);

    const res = await send('PUT', '/api/me/settings', { cookie: mine, body: { ...SETTINGS, id: otherId, userId: otherId } });
    expect(res.status).toBe(200);
    expect(await findUser(await userIdOf(mine))).toMatchObject({ name: '星見の人' });
    expect(await findUser(otherId)).toEqual(otherBefore);
  });
});

describe('PUT /api/me/locale (7.1, 9.5, 9.7)', () => {
  it('saves the locale of the session member only and answers 204', async () => {
    const mine = await login('google-sub-locale-mine-000000000001');
    const other = await login('google-sub-locale-other-000000000001');
    const res = await send('PUT', '/api/me/locale', { cookie: mine, body: { locale: 'en' } });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(await findUser(await userIdOf(mine))).toMatchObject({ locale: 'en' });
    expect(await findUser(await userIdOf(other))).toMatchObject({ locale: 'ja' });
    expect(await (await send('GET', '/api/me', { cookie: mine })).json()).toMatchObject({ member: { locale: 'en' } });
  });

  it('answers 400 for an unknown locale, 401 without a session and 403 from another origin', async () => {
    const cookie = await login('google-sub-locale-errors-000000000001');
    const invalid = await send('PUT', '/api/me/locale', { cookie, body: { locale: 'fr' } });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: 'bad_request', fields: { locale: 'error.validation' } } });
    expect((await send('PUT', '/api/me/locale', { body: { locale: 'en' } })).status).toBe(401);
    expect((await send('PUT', '/api/me/locale', { cookie, origin: FOREIGN_ORIGIN, body: { locale: 'en' } })).status).toBe(403);
    expect(await findUser(await userIdOf(cookie))).toMatchObject({ locale: 'ja' });
  });
});

describe('DELETE /api/me (10.3, 10.6, 10.8, 9.5)', () => {
  it('deletes the member, the account and all sessions, and clears the session cookie', async () => {
    const subject = 'google-sub-withdraw-000000000001';
    const first = await login(subject, '退会する人');
    const second = await login(subject);
    const other = await login('google-sub-withdraw-other-000000000001');
    const userId = await userIdOf(first);
    await send('PUT', '/api/me/settings', { cookie: first, body: SETTINGS });

    const res = await send('DELETE', '/api/me', { cookie: first });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    const cleared = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAMES[0]}=`));
    expect(cleared).toMatch(/Max-Age=0/);

    expect(await findUser(userId)).toBeUndefined();
    expect(await handle.db.query.accounts.findFirst({ where: (a, { eq }) => eq(a.accountId, subject) })).toBeUndefined();
    expect(await handle.db.query.sessions.findMany({ where: (s, { eq }) => eq(s.userId, userId) })).toEqual([]);
    expect(await (await send('GET', '/api/me', { cookie: second })).json()).toEqual({ member: null });
    expect(await (await send('GET', '/api/me', { cookie: other })).json()).toMatchObject({ member: { isAdmin: false } });
  });

  it('creates a fresh member with initial values when the same subject logs in after withdrawal', async () => {
    const subject = 'google-sub-withdraw-again-000000000001';
    const before = await login(subject, 'はじめの名前');
    const oldId = await userIdOf(before);
    await send('PUT', '/api/me/settings', { cookie: before, body: SETTINGS });
    await send('PUT', '/api/me/locale', { cookie: before, body: { locale: 'en' } });
    expect((await send('DELETE', '/api/me', { cookie: before })).status).toBe(204);

    const after = await login(subject, 'はじめの名前');
    const newId = await userIdOf(after);
    expect(newId).not.toBe(oldId);
    expect(await (await send('GET', '/api/me', { cookie: after })).json()).toEqual({
      member: {
        displayName: 'はじめの名前',
        isAdmin: false,
        locale: 'ja',
        settings: { defaultGuestVisible: true, defaultLocationPrecision: 'municipality', replyNotices: true },
      },
    });
  });

  it('answers 401 without a session and 403 from another origin, deleting nothing', async () => {
    expect((await send('DELETE', '/api/me')).status).toBe(401);
    const cookie = await login('google-sub-withdraw-origin-000000000001');
    for (const origin of [FOREIGN_ORIGIN, null]) {
      const res = await send('DELETE', '/api/me', { cookie, origin });
      expect(res.status).toBe(403);
      expect(res.headers.getSetCookie()).toEqual([]);
    }
    expect(await findUser(await userIdOf(cookie))).toBeDefined();
  });
});
