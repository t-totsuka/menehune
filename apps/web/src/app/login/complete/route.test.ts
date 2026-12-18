import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 受けた要求の Cookie を差し替えて、ログインの完了の移動先と言語の Cookie を確かめる（1.5、5.6、7.4）
const request = vi.hoisted(() => ({ cookies: new Map<string, string>() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (request.cookies.has(name) ? { name, value: request.cookies.get(name) } : undefined) }),
  headers: async () => new Headers(request.cookies.size === 0 ? {} : { cookie: [...request.cookies].map(([k, v]) => `${k}=${v}`).join('; ') }),
}));

const { GET } = await import('./route');

const SESSION_MISSING_PATH = '/login?error=session_missing';

const MEMBER = {
  displayName: 'ほくと',
  isAdmin: false,
  locale: 'en',
  settings: { defaultGuestVisible: true, defaultLocationPrecision: 'municipality', replyNotices: true },
};

const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ member: MEMBER }));

beforeEach(() => {
  request.cookies = new Map([['menehune.session_token', 'token']]);
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_INTERNAL_URL', 'http://api:8787');
});

afterEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json({ member: MEMBER }));
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function complete(next?: string, init?: { headers?: Record<string, string> }): Promise<Response> {
  const url = new URL('http://web:3000/login/complete');
  if (next !== undefined) url.searchParams.set('next', next);
  return GET(new NextRequest(url, init));
}

function localeCookie(res: Response): string | undefined {
  return res.headers.getSetCookie().find((c) => c.startsWith('locale='));
}

describe('GET /login/complete', () => {
  it('会員の言語が en なら locale=en の Cookie を付けて、戻り先へ 303 で移す（1.5、5.6、7.4）', async () => {
    const res = await complete('/settings?tab=1');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/settings?tab=1');
    const cookie = localeCookie(res);
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/^locale=en;/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).toMatch(/Max-Age=31536000/);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).not.toMatch(/HttpOnly/i);
    expect(cookie).not.toMatch(/Secure/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('戻り先に ASCII 以外の文字があっても、エンコードした Location で 303 で移す（5.6）', async () => {
    const res = await complete('/search?q=日本');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/search?q=%E6%97%A5%E6%9C%AC');
  });

  it('HTTPS で届いた要求なら、言語の Cookie に Secure を付ける', async () => {
    const res = await complete('/settings', { headers: { 'x-forwarded-proto': 'https' } });
    expect(localeCookie(res)).toMatch(/Secure/i);
  });

  it.each([
    ['外部の URL', 'https://evil.example/'],
    ['プロトコル相対の URL', '//evil.example/'],
    ['ログインの画面', '/login'],
  ])('戻り先が%sならトップへ移す', async (_label, next) => {
    const res = await complete(next);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/');
    expect(localeCookie(res)).toMatch(/^locale=en;/);
  });

  it('戻り先がなければトップへ移す', async () => {
    const res = await complete();
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/');
  });

  it('会員でなければ（API が会員なしを返す）、ログインの画面に失敗として戻す', async () => {
    fetchMock.mockImplementation(async () => Response.json({ member: null }));
    const res = await complete('/settings');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(SESSION_MISSING_PATH);
    expect(localeCookie(res)).toBeUndefined();
  });

  it('セッションの Cookie がなければ、API を呼ばずにログインの画面に失敗として戻す', async () => {
    request.cookies = new Map();
    const res = await complete('/settings');
    expect(res.headers.get('location')).toBe(SESSION_MISSING_PATH);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('会員の読み取りに失敗したら、言語を合わせずに戻り先へ移す（ログイン自体は済んでいる）', async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 500 }));
    const res = await complete('/settings');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/settings');
    expect(localeCookie(res)).toBeUndefined();
  });

  it('API に届かないときも、言語を合わせずに戻り先へ移す', async () => {
    fetchMock.mockImplementation(async () => {
      throw new TypeError('fetch failed');
    });
    const res = await complete('/my-posts');
    expect(res.headers.get('location')).toBe('/my-posts');
    expect(localeCookie(res)).toBeUndefined();
  });
});
