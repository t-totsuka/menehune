import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { MessageKey } from '@menehune/i18n';
import type { MutationResult, PostInput } from './client-api';

// ブラウザから使うので、サーバでしか使えないもの（next/headers）を読み込まないことを確かめるため、読み込まれたら印を付ける
const loaded = vi.hoisted(() => ({ headers: false }));
vi.mock('next/headers', () => {
  loaded.headers = true;
  return { headers: async () => new Headers() };
});

const {
  addComment,
  createPost,
  deleteComment,
  deletePost,
  loadDayPostsPage,
  loadMyPostsPage,
  loadNoticesPage,
  markAllNoticesRead,
  markNoticeRead,
  updatePost,
} = await import('./client-api');

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('location', new URL('http://localhost:3000/posts/new'));
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

function lastRequest(): Request {
  const [input, init] = fetchMock.mock.lastCall as unknown as [RequestInfo | URL, RequestInit | undefined];
  return new Request(input, init);
}

function lastPath(): string {
  const url = new URL(lastRequest().url);
  return url.origin + url.pathname;
}

const errorBody = (code: string, messageKey: string, extra: Record<string, unknown> = {}) => ({ error: { code, messageKey, ...extra } });
const json = (body: unknown, status: number) => Response.json(body, { status });

const POST_ID = '0193e5a4-0000-7000-8000-000000000001';
const COMMENT_ID = '0193e5a4-0000-7000-8000-000000000002';
const NOTICE_ID = '0193e5a4-0000-7000-8000-000000000003';
const input: PostInput = { targetDate: '2026-12-19', body: '星がよく見えた', guestVisible: true };

describe('型', () => {
  it('失敗は、欄ごとのキー（対象日、本文、080 の位置）か、1 つの文言のキーのどちらか', () => {
    type Failure = Exclude<MutationResult<null>, { ok: true }>;
    expectTypeOf<Extract<Failure, { kind: 'fields' }>['fields']>().toEqualTypeOf<Partial<Record<'targetDate' | 'body' | 'location', MessageKey>>>();
    expectTypeOf<Extract<Failure, { kind: 'message' }>['messageKey']>().toEqualTypeOf<MessageKey>();
  });
});

describe('module', () => {
  it('next/headers を読み込まない（Client の部品から使える）', () => {
    expect(loaded.headers).toBe(false);
  });
});

describe('createPost', () => {
  it('同じ origin の POST /api/posts に入力を送り、成功なら作った投稿の id を返す', async () => {
    fetchMock.mockResolvedValue(json({ id: POST_ID }, 201));
    expect(await createPost(input)).toEqual({ ok: true, value: { id: POST_ID } });
    const req = lastRequest();
    expect(req.method).toBe('POST');
    expect(lastPath()).toBe('http://localhost:3000/api/posts');
    expect(await req.json()).toEqual(input);
  });

  it('400 の欄ごとのキーを、フォームの欄（対象日、本文）のキーにする (1.7)', async () => {
    fetchMock.mockResolvedValue(
      json(errorBody('bad_request', 'error.validation', { fields: { targetDate: 'post.error.target-date', body: 'post.error.body-empty' } }), 400),
    );
    expect(await createPost(input)).toEqual({
      ok: false,
      kind: 'fields',
      fields: { targetDate: 'post.error.target-date', body: 'post.error.body-empty' },
    });
  });

  it('400 の本文が長すぎるキーを、本文の欄のキーにする (1.7)', async () => {
    fetchMock.mockResolvedValue(json(errorBody('bad_request', 'error.validation', { fields: { body: 'post.error.body-too-long' } }), 400));
    expect(await createPost(input)).toEqual({ ok: false, kind: 'fields', fields: { body: 'post.error.body-too-long' } });
  });

  it('入力の形の検査（validationHook）の欄の誤りは、その欄の条件のキーにする', async () => {
    fetchMock.mockResolvedValue(
      json(errorBody('bad_request', 'error.validation', { fields: { body: 'error.validation', targetDate: 'error.validation' } }), 400),
    );
    expect(await createPost(input)).toEqual({
      ok: false,
      kind: 'fields',
      fields: { targetDate: 'post.error.target-date', body: 'post.error.body-too-long' },
    });
  });

  it.each(['location.error.far-from-land', 'location.error.out-of-range', 'location.error.precision-invalid'] as const)(
    '400 の fields.location の %s を、位置の欄のキーにする（080 の 1.14、13.3）',
    async (key) => {
      fetchMock.mockResolvedValue(json(errorBody('bad_request', 'error.validation', { fields: { location: key } }), 400));
      expect(await createPost(input)).toEqual({ ok: false, kind: 'fields', fields: { location: key } });
    },
  );

  it('入力の形の検査の fields.location は、範囲の外のキーにする（080）', async () => {
    fetchMock.mockResolvedValue(json(errorBody('bad_request', 'error.validation', { fields: { location: 'error.validation' } }), 400));
    expect(await createPost(input)).toEqual({ ok: false, kind: 'fields', fields: { location: 'location.error.out-of-range' } });
  });

  it('フォームの欄でない誤りだけの 400 は、入力の誤りの文言にする', async () => {
    fetchMock.mockResolvedValue(json(errorBody('bad_request', 'error.validation', { fields: { guestVisible: 'error.validation' } }), 400));
    expect(await createPost(input)).toEqual({ ok: false, kind: 'message', messageKey: 'error.validation' });
  });

  it('429（投稿の回数の上限）は、しばらくしてから試せる旨のキーにする (11.4)', async () => {
    fetchMock.mockResolvedValue(json(errorBody('rate_limited', 'post.error.quota', { retryAfterSeconds: 120 }), 429));
    expect(await createPost(input)).toEqual({ ok: false, kind: 'message', messageKey: 'post.error.quota' });
  });

  it('429（IP ごとの制限）は、時間をおいての文言にする', async () => {
    fetchMock.mockResolvedValue(json(errorBody('rate_limited', 'error.rate-limited', { retryAfterSeconds: 30 }), 429));
    expect(await createPost(input)).toEqual({ ok: false, kind: 'message', messageKey: 'error.rate-limited' });
  });

  it.each([
    ['500', () => json(errorBody('internal', 'error.server'), 500)],
    ['502（共通の形でない本文）', () => new Response('<html>Bad Gateway</html>', { status: 502 })],
  ])('%s は、投稿できなかった旨のキーにする (1.10)', async (_label, response) => {
    fetchMock.mockResolvedValue(response());
    expect(await createPost(input)).toEqual({ ok: false, kind: 'message', messageKey: 'post.error.save-failed' });
  });

  it('通信の失敗は例外にせず、投稿できなかった旨のキーにする (1.10)', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect(await createPost(input)).toEqual({ ok: false, kind: 'message', messageKey: 'post.error.save-failed' });
  });

  it.each([
    [401, errorBody('unauthorized', 'error.login-required'), 'error.login-required'],
    [403, errorBody('forbidden', 'error.no-permission'), 'error.no-permission'],
  ] as const)('%i は応答のキーにする', async (status, body, messageKey) => {
    fetchMock.mockResolvedValue(json(body, status));
    expect(await createPost(input)).toEqual({ ok: false, kind: 'message', messageKey });
  });
});

describe('updatePost', () => {
  it('PUT /api/posts/{id} に入力を送り、成功なら id を返す', async () => {
    fetchMock.mockResolvedValue(json({ id: POST_ID }, 200));
    expect(await updatePost(POST_ID, input)).toEqual({ ok: true, value: { id: POST_ID } });
    const req = lastRequest();
    expect(req.method).toBe('PUT');
    expect(lastPath()).toBe(`http://localhost:3000/api/posts/${POST_ID}`);
    expect(await req.json()).toEqual(input);
  });

  it('400 の欄ごとのキーを、フォームの欄のキーにする', async () => {
    fetchMock.mockResolvedValue(json(errorBody('bad_request', 'error.validation', { fields: { targetDate: 'post.error.target-date' } }), 400));
    expect(await updatePost(POST_ID, input)).toEqual({ ok: false, kind: 'fields', fields: { targetDate: 'post.error.target-date' } });
  });

  it('404 は、見つからない旨のキーにする', async () => {
    fetchMock.mockResolvedValue(json(errorBody('not_found', 'error.not-found'), 404));
    expect(await updatePost(POST_ID, input)).toEqual({ ok: false, kind: 'message', messageKey: 'error.not-found' });
  });

  it('5xx と通信の失敗は、保存できなかった旨のキーにする (2.8)', async () => {
    fetchMock.mockResolvedValueOnce(json(errorBody('internal', 'error.server'), 500));
    expect(await updatePost(POST_ID, input)).toEqual({ ok: false, kind: 'message', messageKey: 'post.error.update-failed' });
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await updatePost(POST_ID, input)).toEqual({ ok: false, kind: 'message', messageKey: 'post.error.update-failed' });
  });
});

describe('deletePost', () => {
  it('DELETE /api/posts/{id} を送り、204 なら成功にする', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    expect(await deletePost(POST_ID)).toEqual({ ok: true, value: null });
    expect(lastRequest().method).toBe('DELETE');
    expect(lastPath()).toBe(`http://localhost:3000/api/posts/${POST_ID}`);
  });

  it('404 は、見つからない旨のキーにする', async () => {
    fetchMock.mockResolvedValue(json(errorBody('not_found', 'error.not-found'), 404));
    expect(await deletePost(POST_ID)).toEqual({ ok: false, kind: 'message', messageKey: 'error.not-found' });
  });

  it('5xx と通信の失敗は、削除できなかった旨のキーにする (3.9)', async () => {
    fetchMock.mockResolvedValueOnce(json(errorBody('internal', 'error.server'), 500));
    expect(await deletePost(POST_ID)).toEqual({ ok: false, kind: 'message', messageKey: 'post.error.delete-failed' });
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await deletePost(POST_ID)).toEqual({ ok: false, kind: 'message', messageKey: 'post.error.delete-failed' });
  });
});

describe('addComment', () => {
  it('POST /api/posts/{id}/comments に本文と返信先を送り、成功ならコメントの id を返す', async () => {
    fetchMock.mockResolvedValue(json({ id: COMMENT_ID }, 201));
    expect(await addComment(POST_ID, 'きれいですね', null)).toEqual({ ok: true, value: { id: COMMENT_ID } });
    const req = lastRequest();
    expect(req.method).toBe('POST');
    expect(lastPath()).toBe(`http://localhost:3000/api/posts/${POST_ID}/comments`);
    expect(await req.json()).toEqual({ body: 'きれいですね', parentId: null });
  });

  it('返信は、返信先のコメントの id を送る', async () => {
    fetchMock.mockResolvedValue(json({ id: COMMENT_ID }, 201));
    await addComment(POST_ID, '返信です', COMMENT_ID);
    expect(await lastRequest().json()).toEqual({ body: '返信です', parentId: COMMENT_ID });
  });

  it('400 の本文のキーを、本文の欄のキーにする (7.4)', async () => {
    fetchMock.mockResolvedValue(json(errorBody('bad_request', 'error.validation', { fields: { body: 'comment.error.body-empty' } }), 400));
    expect(await addComment(POST_ID, ' ', null)).toEqual({ ok: false, kind: 'fields', fields: { body: 'comment.error.body-empty' } });
  });

  it('入力の形の検査の本文の誤りは、コメントの本文が長すぎる旨のキーにする', async () => {
    fetchMock.mockResolvedValue(json(errorBody('bad_request', 'error.validation', { fields: { body: 'error.validation' } }), 400));
    expect(await addComment(POST_ID, 'x', null)).toEqual({ ok: false, kind: 'fields', fields: { body: 'comment.error.body-too-long' } });
  });

  it.each([
    ['comment.error.unavailable'],
    ['comment.error.limit-reached'],
  ] as const)('409（%s）は応答のキーにする', async (messageKey) => {
    fetchMock.mockResolvedValue(json(errorBody('conflict', messageKey), 409));
    expect(await addComment(POST_ID, 'x', null)).toEqual({ ok: false, kind: 'message', messageKey });
  });

  it('429（コメントの回数の上限）は、しばらくしてから試せる旨のキーにする (11.4)', async () => {
    fetchMock.mockResolvedValue(json(errorBody('rate_limited', 'comment.error.quota', { retryAfterSeconds: 60 }), 429));
    expect(await addComment(POST_ID, 'x', null)).toEqual({ ok: false, kind: 'message', messageKey: 'comment.error.quota' });
  });

  it('投稿の回数の上限のキーは、コメントでは使わない（時間をおいての文言にする）', async () => {
    fetchMock.mockResolvedValue(json(errorBody('rate_limited', 'post.error.quota', { retryAfterSeconds: 60 }), 429));
    expect(await addComment(POST_ID, 'x', null)).toEqual({ ok: false, kind: 'message', messageKey: 'error.rate-limited' });
  });

  it('5xx と通信の失敗は、送れなかった旨のキーにする (7.14)', async () => {
    fetchMock.mockResolvedValueOnce(json(errorBody('internal', 'error.server'), 500));
    expect(await addComment(POST_ID, 'x', null)).toEqual({ ok: false, kind: 'message', messageKey: 'comment.error.save-failed' });
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await addComment(POST_ID, 'x', null)).toEqual({ ok: false, kind: 'message', messageKey: 'comment.error.save-failed' });
  });
});

describe('deleteComment', () => {
  it('DELETE /api/comments/{id} を送り、204 なら成功にする', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    expect(await deleteComment(COMMENT_ID)).toEqual({ ok: true, value: null });
    expect(lastRequest().method).toBe('DELETE');
    expect(lastPath()).toBe(`http://localhost:3000/api/comments/${COMMENT_ID}`);
  });

  it('403 と 404 は応答のキーにする', async () => {
    fetchMock.mockResolvedValueOnce(json(errorBody('forbidden', 'error.no-permission'), 403));
    expect(await deleteComment(COMMENT_ID)).toEqual({ ok: false, kind: 'message', messageKey: 'error.no-permission' });
    fetchMock.mockResolvedValueOnce(json(errorBody('not_found', 'error.not-found'), 404));
    expect(await deleteComment(COMMENT_ID)).toEqual({ ok: false, kind: 'message', messageKey: 'error.not-found' });
  });

  it('5xx と通信の失敗は、削除できなかった旨のキーにする', async () => {
    fetchMock.mockResolvedValueOnce(json(errorBody('internal', 'error.server'), 500));
    expect(await deleteComment(COMMENT_ID)).toEqual({ ok: false, kind: 'message', messageKey: 'comment.error.delete-failed' });
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await deleteComment(COMMENT_ID)).toEqual({ ok: false, kind: 'message', messageKey: 'comment.error.delete-failed' });
  });
});

describe('お知らせの既読', () => {
  it('markNoticeRead は POST /api/me/notices/{id}/read を送る (10.10)', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    expect(await markNoticeRead(NOTICE_ID)).toEqual({ ok: true, value: null });
    expect(lastRequest().method).toBe('POST');
    expect(lastPath()).toBe(`http://localhost:3000/api/me/notices/${NOTICE_ID}/read`);
  });

  it('markAllNoticesRead は POST /api/me/notices/read-all を送る (10.12)', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    expect(await markAllNoticesRead()).toEqual({ ok: true, value: null });
    expect(lastRequest().method).toBe('POST');
    expect(lastPath()).toBe('http://localhost:3000/api/me/notices/read-all');
  });

  it('404 は応答のキーにする', async () => {
    fetchMock.mockResolvedValue(json(errorBody('not_found', 'error.not-found'), 404));
    expect(await markNoticeRead(NOTICE_ID)).toEqual({ ok: false, kind: 'message', messageKey: 'error.not-found' });
  });

  it.each([
    ['markNoticeRead', () => markNoticeRead(NOTICE_ID)],
    ['markAllNoticesRead', () => markAllNoticesRead()],
  ])('%s の 5xx と通信の失敗は、既読にできなかった旨のキーにする', async (_name, call) => {
    fetchMock.mockResolvedValueOnce(json(errorBody('internal', 'error.server'), 500));
    expect(await call()).toEqual({ ok: false, kind: 'message', messageKey: 'notice.mark-all-read-failed' });
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await call()).toEqual({ ok: false, kind: 'message', messageKey: 'notice.mark-all-read-failed' });
  });
});

const summary = { id: POST_ID, authorName: 'ほし', targetDate: '2026-12-19', excerpt: '星', guestVisible: true, createdAt: '2026-12-19T00:00:00.000Z' };
const postPage = { items: [summary], total: 31, page: 2, pageSize: 30 };
const myPage = {
  items: [{ id: POST_ID, targetDate: '2026-12-19', excerpt: '星', guestVisible: true, status: 'published', commentCount: 0, createdAt: '2026-12-19T00:00:00.000Z' }],
  total: 31,
  page: 2,
  pageSize: 30,
};
const noticePage = { items: [], total: 31, page: 2, pageSize: 30, unread: 0, receiving: true };

// ページ送り（usePagedList の load）が使う、2 ページ目からの読み取り
const pageLoaders = [
  ['loadDayPostsPage', (page: number) => loadDayPostsPage('2026-12-19', page), '/api/posts', postPage, 'post.error.list-fetch'],
  ['loadMyPostsPage', (page: number) => loadMyPostsPage(page), '/api/me/posts', myPage, 'post.error.list-fetch'],
  ['loadNoticesPage', (page: number) => loadNoticesPage(page), '/api/me/notices', noticePage, 'error.notices'],
] as const;

describe.each(pageLoaders)('%s', (name, load, path, body, failKey) => {
  it('同じ origin の窓口に、ページの番号を付けて読む', async () => {
    fetchMock.mockResolvedValue(json(body, 200));
    expect(await load(2)).toEqual({ ok: true, data: body });
    const url = new URL(lastRequest().url);
    expect(url.origin + url.pathname).toBe(`http://localhost:3000${path}`);
    expect(url.searchParams.get('page')).toBe('2');
    if (name === 'loadDayPostsPage') expect(url.searchParams.get('date')).toBe('2026-12-19');
  });

  it.each([
    ['500', () => json(errorBody('internal', 'error.server'), 500)],
    ['429', () => json(errorBody('rate_limited', 'error.rate-limited', { retryAfterSeconds: 30 }), 429)],
  ])('%s は、一覧を取得できなかった旨のキーにする', async (_label, response) => {
    fetchMock.mockResolvedValue(response());
    expect(await load(2)).toEqual({ ok: false, messageKey: failKey });
  });

  it('通信の失敗は例外にせず、一覧を取得できなかった旨のキーにする', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect(await load(2)).toEqual({ ok: false, messageKey: failKey });
  });
});
