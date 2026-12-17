// Better Auth の構成（design.md「AuthService」「Better Auth の構成」）を、一時の DB で確かめる。
// Google の認可の URL のスコープとリダイレクト URI（1.2、2.2）、Cookie の名前と属性（3.4）、
// 偽の Cookie と期限切れのセッションが「なし」になること（3.1、4.2）、延長の有無（3.2、3.6）、
// Better Auth のログが値を出さずに既存のロガーへ渡ること（Monitoring）
import { fileURLToPath } from 'node:url';
import { createDb, runMigrations, sessions, users, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { SESSION_COOKIE_NAMES } from '@menehune/shared';
import { serializeSigned } from 'hono/utils/cookie';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createLogger } from '../http/logger';
import { createAuth, type AuthConfig, type AuthService } from './better-auth';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const WEB_ORIGIN = 'http://localhost:3000';
const SECRET = 'test-secret-0123456789abcdefghijklmnopqrstuvwxyz';
const HOUR = 3600;
const EXPIRES_IN = 30 * 24 * HOUR + HOUR;

const config = (overrides: Partial<AuthConfig> = {}): AuthConfig => ({
  webOrigin: WEB_ORIGIN,
  trustedOrigins: [WEB_ORIGIN, 'http://web:3000'],
  secret: SECRET,
  google: { clientId: 'test-client-id.apps.googleusercontent.com', clientSecret: 'test-client-secret' },
  testLogin: false,
  ...overrides,
});

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let auth: AuthService;
const logs: string[] = [];

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
  auth = createAuth(handle.db, config(), createLogger((line) => logs.push(line)));
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

afterEach(() => {
  logs.length = 0;
});

/** Better Auth が作るのと同じ形の会員とセッションを、表に直接入れる */
async function insertSession(expiresAt: Date): Promise<{ userId: string; token: string }> {
  const userId = crypto.randomUUID();
  await handle.db.insert(users).values({ id: userId, name: 'ユーザ', email: `${crypto.randomUUID()}@member.invalid` });
  const token = crypto.randomUUID().replaceAll('-', '');
  await handle.db.insert(sessions).values({ userId, token, expiresAt });
  return { userId, token };
}

/** Better Auth と同じ署名の Cookie（`name=token.signature`）を作り、Cookie のヘッダーにする */
async function cookieHeader(token: string, name: string = SESSION_COOKIE_NAMES[0], secret = SECRET): Promise<Headers> {
  const [pair] = (await serializeSigned(name, token, secret)).split(';');
  return new Headers({ cookie: pair ?? '' });
}

const findSession = (token: string) => handle.db.query.sessions.findFirst({ where: (s, { eq }) => eq(s.token, token) });

describe('Google の認可の URL (1.2, 2.2)', () => {
  it('requests only openid and profile and redirects back to the web origin', async () => {
    const res = await auth.handle(
      new Request(`${WEB_ORIGIN}/api/auth/sign-in/social`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: WEB_ORIGIN },
        body: JSON.stringify({ provider: 'google', callbackURL: '/login/complete', errorCallbackURL: '/login' }),
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { url: string; redirect: boolean };
    const url = new URL(body.url);
    expect(url.origin).toBe('https://accounts.google.com');
    const scopes = (url.searchParams.get('scope') ?? '').split(' ');
    expect(scopes.sort()).toEqual(['openid', 'profile']);
    expect(url.searchParams.get('scope')).not.toContain('email');
    expect(url.searchParams.get('redirect_uri')).toBe(`${WEB_ORIGIN}/api/auth/callback/google`);
    expect(url.searchParams.get('prompt')).toBe('select_account');
    // state は verifications の表に入る（アダプタと uuid の既定値が本物の DB で動く）
    expect(await handle.db.query.verifications.findMany()).not.toHaveLength(0);
  });

  it('rejects a request with cookies from an origin that is not trusted, and an untrusted callback URL (3.5)', async () => {
    const signIn = (origin: string, callbackURL: string) =>
      auth.handle(
        new Request(`${WEB_ORIGIN}/api/auth/sign-in/social`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin, cookie: 'locale=ja' },
          body: JSON.stringify({ provider: 'google', callbackURL }),
        }),
      );
    expect((await signIn('https://evil.example', '/')).status).toBe(403);
    expect((await signIn('http://web:3000', 'https://evil.example/')).status).toBe(403);
    expect((await signIn('http://web:3000', '/')).status).toBe(200);
    // Better Auth のログは既存のロガー（1 行に 1 つの JSON）に渡る
    expect(logs.map((l) => JSON.parse(l) as Record<string, unknown>)).toContainEqual(
      expect.objectContaining({ level: 'error', source: 'better-auth' }),
    );
  });

  it('sends errors such as a missing state back to the web login page (1.7)', async () => {
    const res = await auth.handle(new Request(`${WEB_ORIGIN}/api/auth/callback/google?code=x`, { method: 'GET' }));
    expect(res.status).toBe(302);
    const location = new URL(res.headers.get('location') ?? '');
    expect(`${location.origin}${location.pathname}`).toBe(`${WEB_ORIGIN}/login`);
    expect(location.searchParams.get('error')).toBeTruthy();
  });
});

describe('readSession (3.1, 3.2, 3.6, 4.2)', () => {
  it('returns none without a cookie, with a forged cookie, or with a signed token that is not in the DB', async () => {
    expect(await auth.readSession(new Headers(), { refresh: false })).toEqual({ kind: 'none' });
    const forged = new Headers({ cookie: `${SESSION_COOKIE_NAMES[0]}=forged-token.forged-signature` });
    expect(await auth.readSession(forged, { refresh: true })).toEqual({ kind: 'none' });
    const { token } = await insertSession(new Date(Date.now() + 24 * HOUR * 1000));
    expect(await auth.readSession(await cookieHeader(token, SESSION_COOKIE_NAMES[0], `${SECRET}-other`), { refresh: false })).toEqual({ kind: 'none' });
    expect(await auth.readSession(await cookieHeader('unknown-token'), { refresh: false })).toEqual({ kind: 'none' });
  });

  it('returns none for an expired session and removes it', async () => {
    const { token } = await insertSession(new Date(Date.now() - 1000));
    expect(await auth.readSession(await cookieHeader(token), { refresh: true })).toEqual({ kind: 'none' });
    expect(await findSession(token)).toBeUndefined();
  });

  it('reads a live session without extending it when refresh is false', async () => {
    // updateAge（1 時間）を過ぎたセッション
    const expiresAt = new Date(Date.now() + (EXPIRES_IN - 2 * HOUR) * 1000);
    const { userId, token } = await insertSession(expiresAt);
    expect(await auth.readSession(await cookieHeader(token), { refresh: false })).toEqual({ kind: 'active', userId, setCookie: [] });
    expect((await findSession(token))?.expiresAt.getTime()).toBe(expiresAt.getTime());
  });

  it('extends the session and the cookie together when refresh is true and updateAge has passed', async () => {
    const expiresAt = new Date(Date.now() + (EXPIRES_IN - 2 * HOUR) * 1000);
    const { userId, token } = await insertSession(expiresAt);
    const before = Date.now();
    const read = await auth.readSession(await cookieHeader(token), { refresh: true });
    expect(read).toMatchObject({ kind: 'active', userId });
    const setCookie = read.kind === 'active' ? read.setCookie : [];
    const session = setCookie.find((c) => c.startsWith(`${SESSION_COOKIE_NAMES[0]}=`));
    expect(session).toBeDefined();
    expect(session).toContain(`Max-Age=${EXPIRES_IN}`);
    expect(session).toMatch(/HttpOnly/i);
    expect(session).toMatch(/SameSite=Lax/i);
    const extended = (await findSession(token))?.expiresAt.getTime() ?? 0;
    expect(extended).toBeGreaterThanOrEqual(before + EXPIRES_IN * 1000 - 5000);
  });

  it('does not extend a session within updateAge', async () => {
    const expiresAt = new Date(Date.now() + (EXPIRES_IN - 60) * 1000);
    const { userId, token } = await insertSession(expiresAt);
    expect(await auth.readSession(await cookieHeader(token), { refresh: true })).toEqual({ kind: 'active', userId, setCookie: [] });
    expect((await findSession(token))?.expiresAt.getTime()).toBe(expiresAt.getTime());
  });

  it('never logs the cookie value or the session token', async () => {
    const { token } = await insertSession(new Date(Date.now() - 1000));
    await auth.readSession(await cookieHeader(token), { refresh: true });
    // ログが出る経路（Cookie 付きの、許さない origin の要求）でも、Cookie の値を出さない
    const cookie = (await cookieHeader(token)).get('cookie') ?? '';
    const res = await auth.handle(
      new Request(`${WEB_ORIGIN}/api/auth/sign-in/social`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://evil.example', cookie },
        body: JSON.stringify({ provider: 'google', callbackURL: '/' }),
      }),
    );
    expect(res.status).toBe(403);
    expect(logs).not.toHaveLength(0);
    for (const line of logs) {
      expect(line).not.toContain(token);
      expect(line).not.toContain(cookie);
    }
  });
});

describe('sign-out (4.2)', () => {
  it('ends only the session of this device and expires its cookie', async () => {
    const { userId, token } = await insertSession(new Date(Date.now() + 24 * HOUR * 1000));
    const other = crypto.randomUUID().replaceAll('-', '');
    await handle.db.insert(sessions).values({ userId, token: other, expiresAt: new Date(Date.now() + 24 * HOUR * 1000) });
    const cookie = (await cookieHeader(token)).get('cookie') ?? '';
    const res = await auth.handle(
      new Request(`${WEB_ORIGIN}/api/auth/sign-out`, { method: 'POST', headers: { origin: WEB_ORIGIN, cookie } }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAMES[0]}=;`))).toMatch(/Max-Age=0/);
    expect(await findSession(token)).toBeUndefined();
    expect(await findSession(other)).toBeDefined();
  });
});

describe('clearSessionCookie (4.2)', () => {
  it('expires the session cookie with the same attributes', () => {
    const cookie = auth.clearSessionCookie();
    expect(cookie.startsWith(`${SESSION_COOKIE_NAMES[0]}=;`)).toBe(true);
    expect(cookie).toMatch(/Max-Age=0/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).not.toMatch(/Secure/);
  });

  it('uses the __Secure- name and Secure on an https origin', () => {
    const secure = createAuth(handle.db, config({ webOrigin: 'https://example.jp', trustedOrigins: ['https://example.jp'] }), createLogger(() => {}));
    const cookie = secure.clearSessionCookie();
    expect(cookie.startsWith(`${SESSION_COOKIE_NAMES[1]}=;`)).toBe(true);
    expect(cookie).toMatch(/; Secure/);
  });
});

describe('testLoginEnabled', () => {
  it('follows the config', () => {
    expect(auth.testLoginEnabled).toBe(false);
  });
});
