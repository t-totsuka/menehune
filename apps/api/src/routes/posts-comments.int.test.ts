// PostsCommentsRoute の投稿の窓口（design.md「PostsCommentsRoute」）を、API のアプリ全体と一時の DB で確かめる。
// 新しい投稿、日ごとの一覧、詳細、作成、編集、削除（1.4、1.6〜1.8、2.2、2.3、2.7、3.3、3.8、4.1、4.2、4.5、4.8、6.1〜6.3、11.3）。
// 未ログインと他のサイトからの変更を拒むこと、ストアの結果の HTTP への写し（設計の対応表）を確かめる
import { fileURLToPath } from 'node:url';
import { createDb, eq, posts, runMigrations, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { LIST_PAGE_SIZE, POSTS_PER_HOUR, SESSION_COOKIE_NAMES } from '@menehune/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { createLogger } from '../http/logger';
import { TEST_WEB_ORIGIN, testAppDeps } from '../test-support';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const FOREIGN_ORIGIN = 'https://evil.example';
// JST では 2026-12-18 の 21 時。対象日の範囲は 2026-12-18 から 2027-12-31 まで
const NOW = new Date('2026-12-18T12:00:00Z');
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let app: ReturnType<typeof createApp>;
let subjectSeq = 0;
// 注入する現在時刻。テストごとに NOW に戻す。一覧の並び（作った日時の新しい順）を確かめるときだけ進める
let clock = NOW;
let tick = 0;
/** 時計を、ほかのテストで作った投稿より後の、互いに異なる時刻に進める */
function advanceClock(): void {
  tick += 1;
  clock = new Date(NOW.getTime() + 24 * 60 * 60 * 1000 + tick * 1000);
}

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
  // 現在時刻を注入する（対象日の範囲と回数の上限を、決まった時刻で確かめる）
  app = createApp({ ...testAppDeps(handle, createLogger(() => {}), { auth: { testLogin: true } }), now: () => clock });
});

beforeEach(() => {
  clock = NOW;
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

/** テスト専用のログインで新しい会員としてログインし、セッションの Cookie（name=value）を返す */
async function login(name = '星を見る人'): Promise<string> {
  subjectSeq += 1;
  const res = await app.request('/api/auth/test-only/sign-in', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: TEST_WEB_ORIGIN },
    body: JSON.stringify({ subject: `google-sub-posts-route-${String(subjectSeq).padStart(8, '0')}`, name }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAMES[0]}=`));
  expect(cookie).toBeDefined();
  return (cookie ?? '').split(';')[0] ?? '';
}

function send(method: string, path: string, options: { cookie?: string; origin?: string | null; body?: unknown; rawBody?: string } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.cookie !== undefined) headers.cookie = options.cookie;
  if (options.origin !== null) headers.origin = options.origin ?? TEST_WEB_ORIGIN;
  const body = options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
  return app.request(path, { method, headers, ...(body === undefined ? {} : { body }) });
}

const INPUT = { targetDate: '2026-12-24', body: '  冬の大三角がよく見えた  ', guestVisible: true };

/** 投稿を作り、id を返す */
async function createPost(cookie: string, input: Partial<typeof INPUT> = {}): Promise<string> {
  const res = await send('POST', '/api/posts', { cookie, body: { ...INPUT, ...input } });
  expect(res.status).toBe(201);
  const { id } = (await res.json()) as { id: string };
  return id;
}

const findPost = async (id: string) => (await handle.db.select().from(posts).where(eq(posts.id, id)))[0];

describe('POST /api/posts (1.4, 1.6, 1.7, 1.8, 11.3)', () => {
  it('会員の投稿を、前後の空白を除いた本文で作り、201 と id を返す', async () => {
    const cookie = await login();
    const res = await send('POST', '/api/posts', { cookie, body: INPUT });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    expect(await findPost(id)).toMatchObject({ body: '冬の大三角がよく見えた', targetDate: '2026-12-24', guestVisible: true, createdAt: NOW });
  });

  it('未ログインは 401 で、何も作らない', async () => {
    const res = await send('POST', '/api/posts', { body: INPUT });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: 'unauthorized', messageKey: 'error.login-required' } });
  });

  it('別の origin からと、Origin のない要求は 403', async () => {
    const cookie = await login();
    for (const origin of [FOREIGN_ORIGIN, null]) {
      const res = await send('POST', '/api/posts', { cookie, origin, body: INPUT });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: { code: 'forbidden', messageKey: 'error.no-permission' } });
    }
  });

  it.each([
    ['今日', '2026-12-18'],
    ['翌年の 12 月 31 日', '2027-12-31'],
  ])('対象日が範囲の端（%s）なら作れる', async (_label, targetDate) => {
    const cookie = await login();
    await createPost(cookie, { targetDate });
  });

  it.each([
    ['昨日', '2026-12-17'],
    ['翌々年の 1 月 1 日', '2028-01-01'],
    ['実在しない日', '2027-02-30'],
  ])('範囲の外の対象日（%s）は、欄ごとのキー付きの 400', async (_label, targetDate) => {
    const cookie = await login();
    const res = await send('POST', '/api/posts', { cookie, body: { ...INPUT, targetDate } });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: 'bad_request', messageKey: 'error.validation', fields: { targetDate: 'post.error.target-date' } },
    });
  });

  it('空白だけの本文と長すぎる本文は、本文の欄のキー付きの 400。対象日の誤りも同時に返す', async () => {
    const cookie = await login();
    const empty = await send('POST', '/api/posts', { cookie, body: { ...INPUT, body: ' \n ', targetDate: '2020-01-01' } });
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({
      error: { code: 'bad_request', messageKey: 'error.validation', fields: { targetDate: 'post.error.target-date', body: 'post.error.body-empty' } },
    });
    const long = await send('POST', '/api/posts', { cookie, body: { ...INPUT, body: 'あ'.repeat(10_001) } });
    expect(long.status).toBe(400);
    expect(await long.json()).toEqual({
      error: { code: 'bad_request', messageKey: 'error.validation', fields: { body: 'post.error.body-too-long' } },
    });
  });

  it('生の本文が 20,000 文字を超えたら、数えずに 400 にする。型の違う入力も 400', async () => {
    const cookie = await login();
    const huge = await send('POST', '/api/posts', { cookie, body: { ...INPUT, body: 'a'.repeat(20_001) } });
    expect(huge.status).toBe(400);
    expect(await huge.json()).toMatchObject({ error: { code: 'bad_request', fields: { body: expect.any(String) } } });
    const wrongType = await send('POST', '/api/posts', { cookie, body: { ...INPUT, guestVisible: 'yes' } });
    expect(wrongType.status).toBe(400);
    const broken = await send('POST', '/api/posts', { cookie, rawBody: '{' });
    expect(broken.status).toBe(400);
  });

  it(`1 時間に ${POSTS_PER_HOUR + 1} 件目の作成は、待つ秒数付きの 429（Retry-After も付ける）`, async () => {
    const cookie = await login();
    for (let i = 0; i < POSTS_PER_HOUR; i += 1) await createPost(cookie);
    const res = await send('POST', '/api/posts', { cookie, body: INPUT });
    expect(res.status).toBe(429);
    const body = (await res.json()) as { error: { code: string; messageKey: string; retryAfterSeconds: number } };
    expect(body.error).toMatchObject({ code: 'rate_limited', messageKey: 'post.error.quota' });
    // 最初の投稿は NOW に作ったので、1 時間後まで待つ
    expect(body.error.retryAfterSeconds).toBe(3600);
    expect(res.headers.get('Retry-After')).toBe('3600');
  });
});

describe('PUT /api/posts/:id (2.2, 2.3, 2.7)', () => {
  it('本人の投稿を編集し、200 と id を返す。edited_at が付く', async () => {
    const cookie = await login();
    const id = await createPost(cookie);
    const res = await send('PUT', `/api/posts/${id}`, { cookie, body: { targetDate: '2027-01-01', body: ' 書きなおした ', guestVisible: false } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id });
    expect(await findPost(id)).toMatchObject({ targetDate: '2027-01-01', body: '書きなおした', guestVisible: false, editedAt: NOW });
  });

  it('対象日を範囲の外に変えたら、欄ごとのキー付きの 400', async () => {
    const cookie = await login();
    const id = await createPost(cookie);
    const res = await send('PUT', `/api/posts/${id}`, { cookie, body: { ...INPUT, targetDate: '2026-12-01' } });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'bad_request', fields: { targetDate: 'post.error.target-date' } } });
  });

  it('他人の投稿の編集は 403 で、何も変えない', async () => {
    const id = await createPost(await login());
    const other = await login('ほかの人');
    const res = await send('PUT', `/api/posts/${id}`, { cookie: other, body: { ...INPUT, body: '書きかえ' } });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: { code: 'forbidden', messageKey: 'error.no-permission' } });
    expect(await findPost(id)).toMatchObject({ body: '冬の大三角がよく見えた', editedAt: null });
  });

  it('uuid でない id と存在しない id は 404', async () => {
    const cookie = await login();
    for (const id of ['not-a-uuid', MISSING_ID]) {
      const res = await send('PUT', `/api/posts/${id}`, { cookie, body: INPUT });
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: { code: 'not_found', messageKey: 'error.not-found' } });
    }
  });

  it('未ログインは 401、別の origin からは 403', async () => {
    const cookie = await login();
    const id = await createPost(cookie);
    expect((await send('PUT', `/api/posts/${id}`, { body: INPUT })).status).toBe(401);
    expect((await send('PUT', `/api/posts/${id}`, { cookie, origin: FOREIGN_ORIGIN, body: INPUT })).status).toBe(403);
  });
});

describe('DELETE /api/posts/:id (3.3, 3.8)', () => {
  it('本人の投稿を削除して 204。削除済みは詳細で状態だけを返し、もう一度の削除は 404', async () => {
    const cookie = await login();
    const id = await createPost(cookie);
    const res = await send('DELETE', `/api/posts/${id}`, { cookie });
    expect(res.status).toBe(204);
    expect(await findPost(id)).toMatchObject({ deletionReason: 'author', deletedAt: NOW });
    expect(await (await send('GET', `/api/posts/${id}`, { cookie })).json()).toEqual({ status: 'deleted' });
    expect((await send('DELETE', `/api/posts/${id}`, { cookie })).status).toBe(404);
  });

  it('他人の投稿の削除は 403、uuid でない id は 404、未ログインは 401、別の origin からは 403', async () => {
    const cookie = await login();
    const id = await createPost(cookie);
    const other = await login('ほかの人');
    expect((await send('DELETE', `/api/posts/${id}`, { cookie: other })).status).toBe(403);
    expect((await send('DELETE', '/api/posts/not-a-uuid', { cookie })).status).toBe(404);
    expect((await send('DELETE', `/api/posts/${id}`)).status).toBe(401);
    expect((await send('DELETE', `/api/posts/${id}`, { cookie, origin: FOREIGN_ORIGIN })).status).toBe(403);
    expect(await findPost(id)).toMatchObject({ deletedAt: null });
  });
});

describe('GET /api/posts/:id (4.1, 4.2, 4.5, 4.8)', () => {
  it('ゲストにも公開の投稿は、だれにでも詳細を返す。投稿者には isAuthor が付く', async () => {
    const cookie = await login('書いた人');
    const id = await createPost(cookie);
    const guest = await send('GET', `/api/posts/${id}`);
    expect(guest.status).toBe(200);
    expect(await guest.json()).toMatchObject({
      status: 'visible',
      post: { id, authorName: '書いた人', targetDate: '2026-12-24', body: '冬の大三角がよく見えた', guestVisible: true, editedAt: null },
      isAuthor: false,
      canComment: false,
    });
    expect(await (await send('GET', `/api/posts/${id}`, { cookie })).json()).toMatchObject({ status: 'visible', isAuthor: true, canComment: true });
  });

  it('未ログインへの会員だけの詳細は、状態だけを返す。会員には詳細を返す', async () => {
    const id = await createPost(await login(), { guestVisible: false });
    const guest = await send('GET', `/api/posts/${id}`);
    expect(guest.status).toBe(200);
    expect(await guest.json()).toEqual({ status: 'members-only' });
    const member = await send('GET', `/api/posts/${id}`, { cookie: await login('ほかの人') });
    expect(await member.json()).toMatchObject({ status: 'visible', post: { id, guestVisible: false } });
  });

  it('uuid でない id と存在しない id は 404', async () => {
    for (const id of ['not-a-uuid', MISSING_ID]) {
      const res = await send('GET', `/api/posts/${id}`);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: { code: 'not_found', messageKey: 'error.not-found' } });
    }
  });
});

describe('GET /api/posts/recent と GET /api/posts?date= (4.1, 4.2, 6.1, 6.2, 6.3)', () => {
  it('新しい投稿は、未ログインには会員だけの投稿を含めず、会員には含める', async () => {
    const cookie = await login();
    advanceClock();
    const open = await createPost(cookie, { targetDate: '2027-03-03' });
    advanceClock();
    const closed = await createPost(cookie, { targetDate: '2027-03-03', guestVisible: false });
    const guest = await send('GET', '/api/posts/recent');
    expect(guest.status).toBe(200);
    const guestIds = ((await guest.json()) as { posts: { id: string }[] }).posts.map((p) => p.id);
    expect(guestIds).toContain(open);
    expect(guestIds).not.toContain(closed);
    const memberIds = ((await (await send('GET', '/api/posts/recent', { cookie })).json()) as { posts: { id: string }[] }).posts.map((p) => p.id);
    expect(memberIds).toContain(closed);
  });

  it('日ごとの一覧は、その対象日の見られる投稿を、ページに分けて返す', async () => {
    const cookie = await login();
    advanceClock();
    const open = await createPost(cookie, { targetDate: '2027-04-04' });
    advanceClock();
    const closed = await createPost(cookie, { targetDate: '2027-04-04', guestVisible: false });
    await createPost(cookie, { targetDate: '2027-04-05' });

    const guest = await send('GET', '/api/posts?date=2027-04-04');
    expect(guest.status).toBe(200);
    expect(await guest.json()).toMatchObject({ items: [{ id: open, targetDate: '2027-04-04' }], total: 1, page: 1, pageSize: LIST_PAGE_SIZE });

    const member = (await (await send('GET', '/api/posts?date=2027-04-04&page=1', { cookie })).json()) as { items: { id: string }[]; total: number };
    expect(member.items.map((p) => p.id)).toEqual([closed, open]);
    expect(member.total).toBe(2);

    // 範囲を超えたページは、空の一覧と正しい総数
    expect(await (await send('GET', '/api/posts?date=2027-04-04&page=2', { cookie })).json()).toMatchObject({ items: [], total: 2, page: 2 });
  });

  it('日付がない、実在しない、形が違う日付と、1 未満のページの番号は 400', async () => {
    for (const query of ['', '?date=2027-02-30', '?date=today', '?date=2027-04-04&page=0', '?date=2027-04-04&page=x']) {
      const res = await send('GET', `/api/posts${query}`);
      expect(res.status, query).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: 'bad_request' } });
    }
  });
});
