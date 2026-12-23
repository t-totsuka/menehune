// 定期的な処理（design.md「MaintenanceJob」）の 1 回の実行（runOnce）を、一時の DB で確かめる。
// 作ってから 90 日を過ぎたお知らせが消え、期限の前のものは残ること（10.14）、
// 削除から 180 日を過ぎた投稿とコメントの本文が null になること（3.7、12.4）、
// 削除済みの投稿の下の、削除済みでないコメントの本文も、制約に違反せずに null になること、
// 2 回目の実行は何も変えないこと（冪等）を確かめる。
// 080 の手順（MaintenanceStep）が本文の消去と同じトランザクションで呼ばれ、件数がログに出ること、
// 手順が投げれば消去もまとめて戻ることも確かめる（080 の 10.2）
import { fileURLToPath } from 'node:url';
import { comments, createDb, eq, notices, posts, runMigrations, users, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { DELETED_CONTENT_RETENTION_DAYS, NOTICE_RETENTION_DAYS } from '@menehune/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Logger } from '../http/logger';
import { startMaintenance, type MaintenanceStep } from './maintenance';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const NOW = new Date('2026-12-18T12:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

/** NOW から days 日と hours 時間だけ前の時刻 */
function ago(days: number, hours = 0): Date {
  return new Date(NOW.getTime() - days * DAY_MS - hours * HOUR_MS);
}

function fakeLogger() {
  return { info: vi.fn<Logger['info']>(), warn: vi.fn<Logger['warn']>(), error: vi.fn<Logger['error']>() } satisfies Logger;
}

async function createUser(): Promise<string> {
  const [user] = await handle.db
    .insert(users)
    .values({ name: '星を見る人', email: `${crypto.randomUUID()}@member.invalid` })
    .returning({ id: users.id });
  if (!user) throw new Error('user not created');
  return user.id;
}

async function insertPost(authorId: string, values: Partial<typeof posts.$inferInsert> = {}): Promise<string> {
  const [row] = await handle.db
    .insert(posts)
    .values({ authorId, targetDate: '2026-06-01', body: '投稿の本文', guestVisible: true, createdAt: ago(400), ...values })
    .returning({ id: posts.id });
  if (!row) throw new Error('post not created');
  return row.id;
}

async function insertComment(postId: string, authorId: string, values: Partial<typeof comments.$inferInsert> = {}): Promise<string> {
  const [row] = await handle.db
    .insert(comments)
    .values({ postId, authorId, body: 'コメントの本文', createdAt: ago(400), ...values })
    .returning({ id: comments.id });
  if (!row) throw new Error('comment not created');
  return row.id;
}

async function insertNotice(recipientId: string, commentId: string, createdAt: Date): Promise<string> {
  const [row] = await handle.db.insert(notices).values({ recipientId, commentId, kind: 'comment', createdAt }).returning({ id: notices.id });
  if (!row) throw new Error('notice not created');
  return row.id;
}

async function postBody(id: string): Promise<string | null> {
  const [row] = await handle.db.select({ body: posts.body }).from(posts).where(eq(posts.id, id));
  if (!row) throw new Error('post not found');
  return row.body;
}

async function commentBody(id: string): Promise<string | null> {
  const [row] = await handle.db.select({ body: comments.body }).from(comments).where(eq(comments.id, id));
  if (!row) throw new Error('comment not found');
  return row.body;
}

async function noticeIds(): Promise<string[]> {
  const rows = await handle.db.select({ id: notices.id }).from(notices);
  return rows.map((row) => row.id).sort();
}

describe('MaintenanceJob の runOnce', () => {
  it('期限を過ぎたものを消し、期限の前のものは残す。2 回目は何も変えない (3.7、10.14、12.4)', async () => {
    const author = await createUser();
    const recipient = await createUser();
    const expired = ago(DELETED_CONTENT_RETENTION_DAYS, 1);
    const recent = ago(DELETED_CONTENT_RETENTION_DAYS - 1);

    // 投稿
    const livePost = await insertPost(author);
    const expiredPost = await insertPost(author, { deletedAt: expired, deletionReason: 'author' });
    const recentPost = await insertPost(author, { deletedAt: recent, deletionReason: 'withdrawal' });
    // 期限を過ぎて削除された投稿の下のコメント：削除済みでないもの、返信、最近削除したもの
    const underExpired = await insertComment(expiredPost, recipient);
    const replyUnderExpired = await insertComment(expiredPost, author, { parentId: underExpired });
    const recentlyDeletedUnderExpired = await insertComment(expiredPost, recipient, { deletedAt: recent, deletionReason: 'author' });
    // 最近削除された投稿の下のコメントは残す
    const underRecent = await insertComment(recentPost, recipient);
    // 削除されていない投稿の下のコメント
    const liveComment = await insertComment(livePost, recipient);
    const expiredComment = await insertComment(livePost, recipient, { deletedAt: expired, deletionReason: 'withdrawal' });
    const recentComment = await insertComment(livePost, recipient, { deletedAt: recent, deletionReason: 'author' });
    // お知らせ：期限を 1 時間過ぎたものは消え、期限の 1 時間前のものは残る
    const expiredNotice = await insertNotice(author, liveComment, ago(NOTICE_RETENTION_DAYS, 1));
    const keptNotice = await insertNotice(author, recentComment, ago(NOTICE_RETENTION_DAYS - 1, 23));
    const newNotice = await insertNotice(recipient, replyUnderExpired, ago(0, 1));

    const logger = fakeLogger();
    const job = startMaintenance(handle.db, logger, { now: () => NOW });
    try {
      await job.runOnce();

      expect(logger.error).not.toHaveBeenCalled();
      expect(logger.info).toHaveBeenCalledWith('maintenance done', { notices: 1, posts: 1, comments: 4 });

      expect(await noticeIds()).toEqual([keptNotice, newNotice].sort());
      expect(await noticeIds()).not.toContain(expiredNotice);

      expect(await postBody(livePost)).toBe('投稿の本文');
      expect(await postBody(expiredPost)).toBeNull();
      expect(await postBody(recentPost)).toBe('投稿の本文');

      // 削除済みの投稿の下のコメントは、コメントが削除済みかどうかによらず null になる
      expect(await commentBody(underExpired)).toBeNull();
      expect(await commentBody(replyUnderExpired)).toBeNull();
      expect(await commentBody(recentlyDeletedUnderExpired)).toBeNull();
      expect(await commentBody(underRecent)).toBe('コメントの本文');
      expect(await commentBody(liveComment)).toBe('コメントの本文');
      expect(await commentBody(expiredComment)).toBeNull();
      expect(await commentBody(recentComment)).toBe('コメントの本文');

      // 削除の状態とつながりは変えない
      const [under] = await handle.db.select().from(comments).where(eq(comments.id, underExpired));
      expect(under).toMatchObject({ deletedAt: null, deletionReason: null, authorId: recipient });
      const [reply] = await handle.db.select().from(comments).where(eq(comments.id, replyUnderExpired));
      expect(reply).toMatchObject({ parentId: underExpired, deletedAt: null });

      // 2 回目は何も変えない
      const postsBefore = await handle.db.select().from(posts);
      const commentsBefore = await handle.db.select().from(comments);
      const noticesBefore = await noticeIds();
      logger.info.mockClear();

      await job.runOnce();

      expect(logger.error).not.toHaveBeenCalled();
      expect(logger.info).toHaveBeenCalledWith('maintenance done', { notices: 0, posts: 0, comments: 0 });
      expect(await handle.db.select().from(posts)).toEqual(postsBefore);
      expect(await handle.db.select().from(comments)).toEqual(commentsBefore);
      expect(await noticeIds()).toEqual(noticesBefore);
    } finally {
      job.stop();
    }
  });

  it('ログに本文を出さない', async () => {
    const author = await createUser();
    const postId = await insertPost(author, { body: 'ログに出してはいけない本文', deletedAt: ago(365), deletionReason: 'author' });
    await insertComment(postId, author, { body: 'ログに出してはいけないコメント' });

    const logger = fakeLogger();
    const job = startMaintenance(handle.db, logger, { now: () => NOW });
    try {
      await job.runOnce();
    } finally {
      job.stop();
    }

    expect(await postBody(postId)).toBeNull();
    const logged = JSON.stringify([logger.info.mock.calls, logger.error.mock.calls]);
    expect(logged).not.toContain('ログに出してはいけない');
  });
});

describe('MaintenanceJob の手順（MaintenanceStep）', () => {
  it('本文の消去と同じトランザクションで、消去の基準と now を渡して呼び、件数を手順の名前でログに出す (080 の 10.2)', async () => {
    const author = await createUser();
    const expiredPost = await insertPost(author, { deletedAt: ago(DELETED_CONTENT_RETENTION_DAYS, 1), deletionReason: 'author' });
    const calls: { tx: unknown; cutoffs: { content: Date }; now: Date; bodySeenInStep: string | null | undefined }[] = [];
    const step: MaintenanceStep = {
      name: 'locations',
      async run(tx, cutoffs, now) {
        // 同じトランザクションなら、まだ確定していない本文の消去が見える
        const [row] = await tx.select({ body: posts.body }).from(posts).where(eq(posts.id, expiredPost));
        calls.push({ tx, cutoffs: { ...cutoffs }, now, bodySeenInStep: row?.body });
        return 7;
      },
    };
    const second: MaintenanceStep = { name: 'weatherCache', run: async () => 2 };

    const logger = fakeLogger();
    const job = startMaintenance(handle.db, logger, { now: () => NOW, steps: [step, second] });
    try {
      await job.runOnce();
    } finally {
      job.stop();
    }

    expect(logger.error).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.tx).not.toBe(handle.db);
    expect(calls[0]?.cutoffs).toEqual({ content: ago(DELETED_CONTENT_RETENTION_DAYS) });
    expect(calls[0]?.now).toEqual(NOW);
    expect(calls[0]?.bodySeenInStep).toBeNull();
    expect(logger.info).toHaveBeenCalledWith('maintenance done', expect.objectContaining({ posts: 1, locations: 7, weatherCache: 2 }));
    expect(await postBody(expiredPost)).toBeNull();
  });

  it('手順が投げれば、本文の消去もまとめて戻し、maintenance failed をログに出す (080 の 10.2)', async () => {
    const author = await createUser();
    const expiredPost = await insertPost(author, { deletedAt: ago(DELETED_CONTENT_RETENTION_DAYS, 1), deletionReason: 'author' });
    const step: MaintenanceStep = {
      name: 'locations',
      run: async () => {
        throw new Error('step failed');
      },
    };

    const logger = fakeLogger();
    const job = startMaintenance(handle.db, logger, { now: () => NOW, steps: [step] });
    try {
      await job.runOnce();
    } finally {
      job.stop();
    }

    expect(logger.error).toHaveBeenCalledWith('maintenance failed', expect.objectContaining({ err: expect.any(Error) }));
    expect(logger.info).not.toHaveBeenCalledWith('maintenance done', expect.anything());
    expect(await postBody(expiredPost)).toBe('投稿の本文');
  });
});
