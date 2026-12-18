import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 受けた要求の Cookie を差し替えて、API の /api/me の呼び出しを確かめる（2.6、5.1–5.4、5.7）
const request = vi.hoisted(() => ({ cookies: new Map<string, string>() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (request.cookies.has(name) ? { name, value: request.cookies.get(name) } : undefined) }),
  headers: async () => new Headers(request.cookies.size === 0 ? {} : { cookie: [...request.cookies].map(([k, v]) => `${k}=${v}`).join('; ') }),
}));

const { getMember, MEMBER_TIMEOUT_MS } = await import('./member');

const MEMBER = {
  displayName: 'ほくと',
  isAdmin: false,
  locale: 'ja',
  settings: { defaultGuestVisible: true, defaultLocationPrecision: 'municipality', replyNotices: true },
};

const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ member: MEMBER }));

beforeEach(() => {
  request.cookies = new Map();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_INTERNAL_URL', 'http://api:8787');
});

afterEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json({ member: MEMBER }));
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function lastRequest(): Request {
  const [input, init] = fetchMock.mock.lastCall as unknown as [RequestInfo | URL, RequestInit | undefined];
  return new Request(input, init);
}

describe('getMember', () => {
  it('セッションの Cookie がなければ、API を呼ばずに null（未ログインの描画で API を呼ばない）', async () => {
    request.cookies.set('locale', 'en');
    expect(await getMember()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['menehune.session_token', '__Secure-menehune.session_token'])(
    'セッションの Cookie（%s）があれば、Cookie を付けて /api/me を読み、会員を返す',
    async (name) => {
      request.cookies.set(name, 'token');
      expect(await getMember()).toEqual(MEMBER);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const req = lastRequest();
      expect(req.url).toBe('http://api:8787/api/me');
      expect(req.headers.get('cookie')).toBe(`${name}=token`);
    },
  );

  it('API が会員なし（終わった・偽のセッション）を返せば null', async () => {
    request.cookies.set('menehune.session_token', 'stale');
    fetchMock.mockImplementation(async () => Response.json({ member: null }));
    expect(await getMember()).toBeNull();
  });

  it('呼び出しは 2 秒で打ち切る', async () => {
    request.cookies.set('menehune.session_token', 'token');
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    await getMember();
    expect(MEMBER_TIMEOUT_MS).toBe(2000);
    expect(timeout).toHaveBeenCalledWith(2000);
    const init = fetchMock.mock.lastCall?.[1];
    expect(init?.signal).toBe(timeout.mock.results[0]?.value);
  });

  it('API がエラーを返せば例外を投げる（差し込み口が未ログインにする）', async () => {
    request.cookies.set('menehune.session_token', 'token');
    fetchMock.mockImplementation(async () => Response.json({ error: { code: 'internal' } }, { status: 500 }));
    await expect(getMember()).rejects.toThrow(/500/);
  });
});
