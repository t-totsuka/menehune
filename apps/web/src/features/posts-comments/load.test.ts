import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// サーバの描画の読み取り：受けた要求の Cookie を API に渡す（getServerApiClient）
const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('next/headers', () => ({ headers: async () => request.headers }));

const { loadDayPosts, loadMyPosts, loadNotices, loadPostDetail, loadRecentPosts } = await import('./load');

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  request.headers = new Headers({ cookie: 'menehune.session_token=abc.def' });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_INTERNAL_URL', 'http://api:8787');
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function lastRequest(): Request {
  const [input, init] = fetchMock.mock.lastCall as unknown as [RequestInfo | URL, RequestInit | undefined];
  return new Request(input, init);
}

const errorBody = (code: string, messageKey: string, extra: Record<string, unknown> = {}) => ({ error: { code, messageKey, ...extra } });
const json = (body: unknown, status: number) => Response.json(body, { status });

const POST_ID = '0193e5a4-0000-7000-8000-000000000001';
const summary = { id: POST_ID, authorName: 'ほし', targetDate: '2026-12-19', excerpt: '星', guestVisible: true, createdAt: '2026-12-19T00:00:00.000Z' };
const detail = {
  status: 'visible',
  post: {
    id: POST_ID,
    authorName: 'ほし',
    targetDate: '2026-12-19',
    body: '星がよく見えた',
    guestVisible: true,
    createdAt: '2026-12-19T00:00:00.000Z',
    editedAt: null,
  },
  isAuthor: false,
  hiddenForOthers: false,
  comments: [],
  canComment: true,
  commentLimitReached: false,
};

describe('loadPostDetail', () => {
  it('受けた要求の Cookie を付けて GET /api/posts/{id} を読み、データにする', async () => {
    fetchMock.mockResolvedValue(json(detail, 200));
    expect(await loadPostDetail(POST_ID)).toEqual({ ok: true, data: detail });
    const req = lastRequest();
    expect(req.url).toBe(`http://api:8787/api/posts/${POST_ID}`);
    expect(req.headers.get('cookie')).toBe('menehune.session_token=abc.def');
  });

  it('会員だけに公開の投稿の状態（未ログイン）は、そのままデータにする (4.5)', async () => {
    fetchMock.mockResolvedValue(json({ status: 'members-only' }, 200));
    expect(await loadPostDetail(POST_ID)).toEqual({ ok: true, data: { status: 'members-only' } });
  });

  it('404 は null（ページは notFound にする）', async () => {
    fetchMock.mockResolvedValue(json(errorBody('not_found', 'error.not-found'), 404));
    expect(await loadPostDetail(POST_ID)).toBeNull();
  });

  it.each([
    ['500', () => json(errorBody('internal', 'error.server'), 500), 'error.server'],
    ['429', () => json(errorBody('rate_limited', 'error.rate-limited', { retryAfterSeconds: 30 }), 429), 'error.rate-limited'],
    ['502（共通の形でない本文）', () => new Response('<html>Bad Gateway</html>', { status: 502 }), 'error.fetch'],
  ])('%s は文言のキー付きの失敗にする', async (_label, response, messageKey) => {
    fetchMock.mockResolvedValue(response());
    expect(await loadPostDetail(POST_ID)).toEqual({ ok: false, messageKey });
  });

  it('通信の失敗は例外にせず、取得の失敗のキーにする', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect(await loadPostDetail(POST_ID)).toEqual({ ok: false, messageKey: 'error.fetch' });
  });
});

const postPage = { items: [summary], total: 1, page: 1, pageSize: 30 };
const myPage = {
  items: [{ id: POST_ID, targetDate: '2026-12-19', excerpt: '星', guestVisible: true, status: 'published', commentCount: 0, createdAt: '2026-12-19T00:00:00.000Z' }],
  total: 1,
  page: 1,
  pageSize: 30,
};
const noticePage = { items: [], total: 0, page: 1, pageSize: 30, unread: 0, receiving: false };

// 一覧の読み取り：[名前, 呼び出し, 窓口の道, 応答, データ, 期待する query, 失敗のキー]
const listLoaders = [
  ['loadRecentPosts', () => loadRecentPosts(), '/api/posts/recent', { posts: [summary] }, [summary], {}, 'post.error.list-fetch'],
  ['loadDayPosts', () => loadDayPosts('2026-12-19'), '/api/posts', postPage, postPage, { date: '2026-12-19' }, 'post.error.list-fetch'],
  ['loadMyPosts', () => loadMyPosts(), '/api/me/posts', myPage, myPage, {}, 'post.error.list-fetch'],
  ['loadNotices', () => loadNotices(), '/api/me/notices', noticePage, noticePage, {}, 'error.notices'],
] as const;

describe.each(listLoaders)('%s', (_name, load, path, body, data, query, failKey) => {
  it('受けた要求の Cookie を付けて 1 ページ目を読み、データにする', async () => {
    fetchMock.mockResolvedValue(json(body, 200));
    expect(await load()).toEqual({ ok: true, data });
    const req = lastRequest();
    const url = new URL(req.url);
    expect(url.origin + url.pathname).toBe(`http://api:8787${path}`);
    expect(Object.fromEntries(url.searchParams)).toEqual(query);
    expect(req.headers.get('cookie')).toBe('menehune.session_token=abc.def');
  });

  it.each([
    ['500', () => json(errorBody('internal', 'error.server'), 500)],
    ['429', () => json(errorBody('rate_limited', 'error.rate-limited', { retryAfterSeconds: 30 }), 429)],
    ['401', () => json(errorBody('unauthorized', 'error.login-required'), 401)],
  ])('%s は、その節の取得の失敗のキーにする (6.9, 9.11, 10.18)', async (_label, response) => {
    fetchMock.mockResolvedValue(response());
    expect(await load()).toEqual({ ok: false, messageKey: failKey });
  });

  it('通信の失敗は例外にせず、その節の取得の失敗のキーにする (6.9, 9.11, 10.18)', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect(await load()).toEqual({ ok: false, messageKey: failKey });
  });
});
