import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from './viewer';

// getMember と API の呼び出しを差し替えて、ヘッダーの未読の件数の差し込み口を確かめる（10.6、10.7、10.19）
const seam = vi.hoisted(() => ({ member: async (): Promise<unknown> => null }));
vi.mock('./member', () => ({ getMember: () => seam.member() }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ cookie: 'menehune.session_token=token' }) }));

const { getUnreadNoticeCount, NOTICES_TIMEOUT_MS } = await import('./notices');

const VIEWER: Viewer = { kind: 'member', displayName: 'ほくと', isAdmin: false };
const memberWith = (replyNotices: boolean) => ({
  displayName: 'ほくと',
  isAdmin: false,
  locale: 'ja',
  settings: { defaultGuestVisible: true, defaultLocationPrecision: 'municipality', replyNotices },
});

const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ count: 3 }));

beforeEach(() => {
  seam.member = async () => memberWith(true);
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_INTERNAL_URL', 'http://api:8787');
});

afterEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json({ count: 3 }));
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function lastRequest(): Request {
  const [input, init] = fetchMock.mock.lastCall as unknown as [RequestInfo | URL, RequestInit | undefined];
  return new Request(input, init);
}

describe('getUnreadNoticeCount', () => {
  it('未ログインなら、API を呼ばずに null (10.7)', async () => {
    expect(await getUnreadNoticeCount({ kind: 'guest' })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('受け取りの設定がオフなら、API を呼ばずに null (10.7)', async () => {
    seam.member = async () => memberWith(false);
    expect(await getUnreadNoticeCount(VIEWER)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('会員がいなくなっていれば（セッションが終わった）、null', async () => {
    seam.member = async () => null;
    expect(await getUnreadNoticeCount(VIEWER)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('受け取りがオンなら、Cookie を付けて件数の窓口を読み、件数を返す (10.6)', async () => {
    expect(await getUnreadNoticeCount(VIEWER)).toBe(3);
    const req = lastRequest();
    expect(req.url).toBe('http://api:8787/api/me/notices/unread');
    expect(req.method).toBe('GET');
    expect(req.headers.get('cookie')).toBe('menehune.session_token=token');
  });

  it('件数が 0 なら 0 (10.6)', async () => {
    fetchMock.mockImplementation(async () => Response.json({ count: 0 }));
    expect(await getUnreadNoticeCount(VIEWER)).toBe(0);
  });

  it('応答の件数が null（受け取りがオフ）なら null (10.7)', async () => {
    fetchMock.mockImplementation(async () => Response.json({ count: null }));
    expect(await getUnreadNoticeCount(VIEWER)).toBeNull();
  });

  it('呼び出しは 1.5 秒で打ち切る', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    await getUnreadNoticeCount(VIEWER);
    expect(NOTICES_TIMEOUT_MS).toBe(1500);
    expect(timeout).toHaveBeenCalledWith(1500);
    expect(fetchMock.mock.lastCall?.[1]?.signal).toBe(timeout.mock.results[0]?.value);
  });

  it.each([
    ['打ち切り', async () => Promise.reject(new DOMException('timed out', 'TimeoutError'))],
    ['接続の失敗', async () => Promise.reject(new TypeError('fetch failed'))],
    ['エラーの応答', async () => Response.json({ error: { code: 'internal' } }, { status: 500 })],
    ['形の違う応答', async () => Response.json({ count: 'many' })],
  ] as const)('件数を読めなければ（%s）0 にする (10.19)', async (_, impl) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockImplementation(impl);
    expect(await getUnreadNoticeCount(VIEWER)).toBe(0);
    expect(log).toHaveBeenCalled();
  });
});
