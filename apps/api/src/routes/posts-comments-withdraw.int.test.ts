// 退会の窓口（DELETE /api/me）が、投稿の退会の手順（postsWithdrawalStep）を通ることを、API のアプリ全体と一時の DB で確かめる。
// testAppDeps は server.ts と同じく、withdrawalSteps に postsWithdrawalStep を入れる（12.1、12.6）。
// 手順の細かい動き（お知らせの扱い、失敗で戻すこと）は posts/withdrawal.int.test.ts が確かめる
import { fileURLToPath } from 'node:url';
import { comments, createDb, eq, posts, runMigrations, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { SESSION_COOKIE_NAMES } from '@menehune/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { createLogger } from '../http/logger';
import { TEST_WEB_ORIGIN, testAppDeps } from '../test-support';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
// JST では 2026-12-18 の 21 時。対象日の範囲は 2026-12-18 から 2027-12-31 まで
const NOW = new Date('2026-12-18T12:00:00Z');

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
  app = createApp({ ...testAppDeps(handle, createLogger(() => {}), { auth: { testLogin: true } }), now: () => NOW });
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

async function login(subject: string): Promise<string> {
  const res = await app.request('/api/auth/test-only/sign-in', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: TEST_WEB_ORIGIN },
    body: JSON.stringify({ subject, name: '星を見る人' }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAMES[0]}=`));
  expect(cookie).toBeDefined();
  return (cookie ?? '').split(';')[0] ?? '';
}

function send(method: string, path: string, cookie: string | undefined, body?: unknown) {
  const headers: Record<string, string> = { 'content-type': 'application/json', origin: TEST_WEB_ORIGIN };
  if (cookie !== undefined) headers.cookie = cookie;
  return app.request(path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

describe('DELETE /api/me と投稿の退会の手順 (12.1, 12.6)', () => {
  it('退会すると、会員の投稿とコメントが理由 withdrawal で削除済みになり、本文は残り、ほかの人には削除済みと見える', async () => {
    const cookie = await login('google-sub-posts-withdraw-00000001');
    const other = await login('google-sub-posts-withdraw-00000002');
    const created = await send('POST', '/api/posts', cookie, { targetDate: '2026-12-24', body: '退会する人の投稿', guestVisible: true });
    expect(created.status).toBe(201);
    const { id: postId } = (await created.json()) as { id: string };
    const commented = await send('POST', `/api/posts/${postId}/comments`, cookie, { body: '退会する人のコメント', parentId: null });
    expect(commented.status).toBe(201);

    expect((await send('DELETE', '/api/me', cookie)).status).toBe(204);

    const [post] = await handle.db.select().from(posts).where(eq(posts.id, postId));
    expect(post).toMatchObject({ deletionReason: 'withdrawal', body: '退会する人の投稿', authorId: null });
    expect(post?.deletedAt).toBeInstanceOf(Date);
    const rows = await handle.db.select().from(comments).where(eq(comments.postId, postId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ deletionReason: 'withdrawal', body: '退会する人のコメント', authorId: null });

    const detail = await send('GET', `/api/posts/${postId}`, other);
    expect(await detail.json()).toMatchObject({ status: 'deleted' });
  });
});
