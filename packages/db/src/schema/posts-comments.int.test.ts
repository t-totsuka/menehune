// 投稿、コメント、お知らせの表（design.md「PostsSchema」「Physical Data Model」）。
// 一時の DB に本物の変更を適用し、検査の制約、返信先を同じ投稿のコメントに限る複合の FK、
// お知らせの一意（10.4）、会員の行を消したときの扱い（12.5）を確かめる
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '../client';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
  comments as exportedComments,
  notices as exportedNotices,
  posts as exportedPosts,
} from '../index';
import { runMigrations } from '../migrator';
import { createTempDatabase } from '../test-support';
import { users } from './auth-users';
import { comments, notices, posts } from './posts-comments';

const MIGRATIONS = fileURLToPath(new URL('../../migrations/', import.meta.url));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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

async function insertUser(): Promise<string> {
  const [row] = await handle.db
    .insert(users)
    .values({ name: 'ユーザ', email: `${crypto.randomUUID()}@member.invalid` })
    .returning({ id: users.id });
  return row?.id ?? '';
}

async function insertPost(authorId: string | null, values: Partial<typeof posts.$inferInsert> = {}): Promise<string> {
  const [row] = await handle.db
    .insert(posts)
    .values({ authorId, targetDate: '2026-12-18', body: '本文', guestVisible: true, ...values })
    .returning({ id: posts.id });
  return row?.id ?? '';
}

async function insertComment(postId: string, authorId: string | null, values: Partial<typeof comments.$inferInsert> = {}): Promise<string> {
  const [row] = await handle.db
    .insert(comments)
    .values({ postId, authorId, body: 'コメント', ...values })
    .returning({ id: comments.id });
  return row?.id ?? '';
}

/** 失敗した問い合わせの、PostgreSQL のエラーの原因（Drizzle は cause に包む） */
async function dbError(promise: Promise<unknown>): Promise<{ code?: string; constraint_name?: string }> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).not.toBeNull();
  const cause = (error as { cause?: unknown }).cause ?? error;
  return cause as { code?: string; constraint_name?: string };
}

describe('@menehune/db の書き出し', () => {
  it('表と、設計の Allowed Dependencies の演算子を書き出す', () => {
    expect(exportedPosts).toBe(posts);
    expect(exportedComments).toBe(comments);
    expect(exportedNotices).toBe(notices);
    for (const operator of [sql, desc, asc, or, isNull, isNotNull, gt, gte, lt, inArray, count, and, eq]) {
      expect(typeof operator).toBe('function');
    }
  });
});

describe('posts', () => {
  it('id と作成の日時を DB の既定値で作り、ほかの日時は null で始まる', async () => {
    const authorId = await insertUser();
    const id = await insertPost(authorId);
    expect(id).toMatch(UUID);
    const [row] = await handle.db.select().from(posts).where(eq(posts.id, id));
    expect(row).toMatchObject({ authorId, targetDate: '2026-12-18', body: '本文', guestVisible: true, editedAt: null, deletedAt: null, deletionReason: null, hiddenAt: null });
    expect(row?.createdAt).toBeInstanceOf(Date);
  });

  it('削除済みでない投稿の本文は null にできない', async () => {
    const authorId = await insertUser();
    expect(await dbError(insertPost(authorId, { body: null }))).toMatchObject({ code: '23514', constraint_name: 'posts_body_check' });
    const id = await insertPost(authorId);
    const update = handle.db.update(posts).set({ body: null }).where(eq(posts.id, id));
    expect(await dbError(update)).toMatchObject({ code: '23514', constraint_name: 'posts_body_check' });
  });

  it('削除済みの投稿は本文を null にできる', async () => {
    const id = await insertPost(await insertUser());
    await handle.db.update(posts).set({ deletedAt: new Date(), deletionReason: 'author' }).where(eq(posts.id, id));
    await handle.db.update(posts).set({ body: null }).where(eq(posts.id, id));
    const [row] = await handle.db.select().from(posts).where(eq(posts.id, id));
    expect(row?.body).toBeNull();
  });

  it('削除の日時と理由は、両方あるか両方ないか', async () => {
    const authorId = await insertUser();
    expect(await dbError(insertPost(authorId, { deletedAt: new Date() }))).toMatchObject({ code: '23514', constraint_name: 'posts_deletion_check' });
    expect(await dbError(insertPost(authorId, { deletionReason: 'author' }))).toMatchObject({ code: '23514', constraint_name: 'posts_deletion_check' });
  });

  it('削除の理由は author か withdrawal だけ', async () => {
    const authorId = await insertUser();
    await insertPost(authorId, { deletedAt: new Date(), deletionReason: 'author' });
    await insertPost(authorId, { deletedAt: new Date(), deletionReason: 'withdrawal' });
    const bad = insertPost(authorId, { deletedAt: new Date(), deletionReason: 'admin' as 'author' });
    expect(await dbError(bad)).toMatchObject({ code: '23514', constraint_name: 'posts_deletion_reason_check' });
  });
});

describe('comments', () => {
  it('同じ投稿のコメントへの返信は入る', async () => {
    const authorId = await insertUser();
    const postId = await insertPost(authorId);
    const parentId = await insertComment(postId, authorId);
    const id = await insertComment(postId, authorId, { parentId });
    expect(id).toMatch(UUID);
    const [row] = await handle.db.select().from(comments).where(eq(comments.id, id));
    expect(row).toMatchObject({ postId, parentId, authorId, body: 'コメント', deletedAt: null, deletionReason: null, hiddenAt: null });
    expect(row?.createdAt).toBeInstanceOf(Date);
  });

  it('別の投稿のコメントを返信先にした行は入らない', async () => {
    const authorId = await insertUser();
    const first = await insertPost(authorId);
    const second = await insertPost(authorId);
    const parentId = await insertComment(first, authorId);
    expect(await dbError(insertComment(second, authorId, { parentId }))).toMatchObject({ code: '23503', constraint_name: 'comments_parent_fk' });
  });

  it('削除済みでなくても、本文を null にできる（本文の検査の制約を置かない）', async () => {
    const authorId = await insertUser();
    const postId = await insertPost(authorId);
    const id = await insertComment(postId, authorId);
    await handle.db.update(comments).set({ body: null }).where(eq(comments.id, id));
    const [row] = await handle.db.select().from(comments).where(eq(comments.id, id));
    expect(row?.body).toBeNull();
  });

  it('削除の日時と理由の組と、理由の値を検査する', async () => {
    const authorId = await insertUser();
    const postId = await insertPost(authorId);
    expect(await dbError(insertComment(postId, authorId, { deletedAt: new Date() }))).toMatchObject({ code: '23514', constraint_name: 'comments_deletion_check' });
    expect(await dbError(insertComment(postId, authorId, { deletionReason: 'withdrawal' }))).toMatchObject({ code: '23514', constraint_name: 'comments_deletion_check' });
    const bad = insertComment(postId, authorId, { deletedAt: new Date(), deletionReason: 'admin' as 'author' });
    expect(await dbError(bad)).toMatchObject({ code: '23514', constraint_name: 'comments_deletion_reason_check' });
    await insertComment(postId, authorId, { deletedAt: new Date(), deletionReason: 'withdrawal' });
  });
});

describe('notices', () => {
  it('同じお知らせを 2 つ作れない (10.4)', async () => {
    const recipientId = await insertUser();
    const authorId = await insertUser();
    const postId = await insertPost(recipientId);
    const commentId = await insertComment(postId, authorId);
    const [row] = await handle.db.insert(notices).values({ recipientId, commentId, kind: 'comment' }).returning();
    expect(row?.id).toMatch(UUID);
    expect(row).toMatchObject({ readAt: null });
    expect(row?.createdAt).toBeInstanceOf(Date);
    const again = handle.db.insert(notices).values({ recipientId, commentId, kind: 'reply' });
    expect(await dbError(again)).toMatchObject({ code: '23505', constraint_name: 'notices_recipient_id_comment_id_unique' });
  });

  it('種類は reply か comment だけ', async () => {
    const recipientId = await insertUser();
    const postId = await insertPost(recipientId);
    const commentId = await insertComment(postId, await insertUser());
    const bad = handle.db.insert(notices).values({ recipientId, commentId, kind: 'mention' as 'reply' });
    expect(await dbError(bad)).toMatchObject({ code: '23514', constraint_name: 'notices_kind_check' });
  });
});

describe('会員の行を消す (12.5)', () => {
  it('投稿とコメントの投稿者が null になり、その会員あてのお知らせが消える', async () => {
    const leaving = await insertUser();
    const staying = await insertUser();
    const leavingPost = await insertPost(leaving);
    const stayingPost = await insertPost(staying);
    const leavingComment = await insertComment(stayingPost, leaving);
    const stayingComment = await insertComment(leavingPost, staying);
    await handle.db.insert(notices).values({ recipientId: leaving, commentId: stayingComment, kind: 'comment' });
    await handle.db.insert(notices).values({ recipientId: staying, commentId: leavingComment, kind: 'comment' });

    await handle.db.delete(users).where(eq(users.id, leaving));

    const [post] = await handle.db.select().from(posts).where(eq(posts.id, leavingPost));
    expect(post).toMatchObject({ authorId: null, body: '本文' });
    const [comment] = await handle.db.select().from(comments).where(eq(comments.id, leavingComment));
    expect(comment).toMatchObject({ authorId: null, body: 'コメント' });
    expect(await handle.db.select().from(notices).where(eq(notices.recipientId, leaving))).toHaveLength(0);
    // ほかの会員あてのお知らせと、ほかの会員の行は残る
    expect(await handle.db.select().from(notices).where(eq(notices.recipientId, staying))).toHaveLength(1);
    const [other] = await handle.db.select().from(posts).where(eq(posts.id, stayingPost));
    expect(other?.authorId).toBe(staying);
  });
});

describe('索引', () => {
  it('設計の部分の索引と複合の索引がある', async () => {
    const rows = await handle.db.execute<{ indexname: string; indexdef: string }>(
      sql`select indexname, indexdef from pg_indexes where schemaname = 'public' and tablename in ('posts', 'comments', 'notices')`,
    );
    const defs = Object.fromEntries([...rows].map((r) => [r.indexname, r.indexdef]));
    expect(defs['posts_target_date_created_at_idx']).toMatch(/\(target_date, created_at DESC NULLS LAST\) WHERE \(deleted_at IS NULL\)/);
    expect(defs['posts_created_at_idx']).toMatch(/\(created_at DESC NULLS LAST\) WHERE \(deleted_at IS NULL\)/);
    expect(defs['posts_author_id_target_date_created_at_idx']).toMatch(/\(author_id, target_date DESC NULLS LAST, created_at DESC NULLS LAST\)/);
    expect(defs['posts_author_id_created_at_idx']).toMatch(/\(author_id, created_at\)/);
    expect(defs['comments_post_id_created_at_idx']).toMatch(/\(post_id, created_at\)/);
    expect(defs['comments_author_id_created_at_idx']).toMatch(/\(author_id, created_at\)/);
    expect(defs['comments_post_id_id_unique']).toMatch(/UNIQUE INDEX .*\(post_id, id\)/);
    expect(defs['notices_recipient_id_created_at_idx']).toMatch(/\(recipient_id, created_at DESC NULLS LAST\)/);
    expect(defs['notices_unread_idx']).toMatch(/\(recipient_id\) WHERE \(read_at IS NULL\)/);
  });
});
