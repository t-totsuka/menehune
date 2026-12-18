// お知らせのストア（design.md「NoticeStore」）を、一時の DB で確かめる。
// 受け取る人の決め方（10.1、10.2、10.3）、受け取りがオフの会員に作らないこと（10.5）、重複を作らないこと（10.4）、
// 一覧と未読の件数（10.8）、既読とすべて既読（10.10、10.12）、
// 90 日を過ぎたものと、見せない状態のコメントと投稿のものを除くこと（10.14、10.15）を確かめる
import { fileURLToPath } from 'node:url';
import { comments, createDb, eq, notices, posts, runMigrations, users, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { LIST_PAGE_SIZE, NOTICE_RETENTION_DAYS } from '@menehune/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Member } from '../auth/members';
import { createNoticeStore, type NoticeStore } from './notice-store';
import { EXCERPT_LENGTH, excerpt } from './page';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const NOW = new Date('2026-12-18T12:00:00Z');
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let store: NoticeStore;

async function createMember(name: string, replyNotices = true): Promise<Member> {
  const [user] = await handle.db
    .insert(users)
    .values({ name, email: `${crypto.randomUUID()}@member.invalid`, replyNotices })
    .returning({ id: users.id });
  if (!user) throw new Error('user not created');
  return {
    id: user.id,
    displayName: name,
    isAdmin: false,
    locale: 'ja',
    settings: { defaultGuestVisible: true, defaultLocationPrecision: 'exact', replyNotices },
  };
}

async function insertPost(authorId: string | null, values: Partial<typeof posts.$inferInsert> = {}): Promise<string> {
  const [row] = await handle.db
    .insert(posts)
    .values({ authorId, targetDate: '2026-12-24', body: '星がよく見えた', guestVisible: true, createdAt: new Date(NOW.getTime() - DAY_MS), ...values })
    .returning({ id: posts.id });
  if (!row) throw new Error('post not created');
  return row.id;
}

interface CommentInput {
  postId: string;
  authorId: string;
  parentId?: string | null;
  body?: string;
  createdAt?: Date;
}

async function insertComment(input: CommentInput): Promise<{ id: string; postId: string; parentId: string | null; authorId: string }> {
  const parentId = input.parentId ?? null;
  const [row] = await handle.db
    .insert(comments)
    .values({ postId: input.postId, authorId: input.authorId, parentId, body: input.body ?? 'コメント', createdAt: input.createdAt ?? new Date(NOW.getTime() - MINUTE_MS) })
    .returning({ id: comments.id });
  if (!row) throw new Error('comment not created');
  return { id: row.id, postId: input.postId, parentId, authorId: input.authorId };
}

/** コメントを入れて、同じトランザクションでお知らせを作る（PostStore の addComment と同じ呼び方） */
async function comment(input: CommentInput): Promise<string> {
  const row = await insertComment(input);
  await handle.db.transaction((tx) => store.createFor(tx, row));
  return row.id;
}

async function noticesOf(recipientId: string) {
  return handle.db.select().from(notices).where(eq(notices.recipientId, recipientId));
}

async function noticesOfComment(commentId: string) {
  return handle.db.select().from(notices).where(eq(notices.commentId, commentId));
}

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
  store = createNoticeStore(handle.db);
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

describe('excerpt', () => {
  it('冒頭の 120 コードポイントを返し、短ければそのまま返す', () => {
    expect(EXCERPT_LENGTH).toBe(120);
    expect(excerpt('短い')).toBe('短い');
    expect(excerpt('あ'.repeat(121))).toBe('あ'.repeat(120));
  });

  it('サロゲートペアの文字を途中で切らない', () => {
    const text = '🌕'.repeat(121);
    expect(excerpt(text)).toBe('🌕'.repeat(120));
  });
});

describe('createFor', () => {
  it('返信は、返信先のコメントの筆者に reply で届き、投稿者には届かない (10.1)', async () => {
    const postAuthor = await createMember('投稿者');
    const commenter = await createMember('コメントした人');
    const replier = await createMember('返信した人');
    const postId = await insertPost(postAuthor.id);
    const parentId = await comment({ postId, authorId: commenter.id });
    const replyId = await comment({ postId, authorId: replier.id, parentId });

    const rows = await noticesOfComment(replyId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ recipientId: commenter.id, kind: 'reply', readAt: null });
  });

  it('直接のコメントは、投稿者に comment で届く (10.2)', async () => {
    const postAuthor = await createMember('投稿者');
    const commenter = await createMember('コメントした人');
    const postId = await insertPost(postAuthor.id);
    const commentId = await comment({ postId, authorId: commenter.id });

    const rows = await noticesOfComment(commentId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ recipientId: postAuthor.id, kind: 'comment' });
  });

  it('お知らせの日時は、コメントの日時にする', async () => {
    const postAuthor = await createMember('投稿者');
    const commenter = await createMember('コメントした人');
    const postId = await insertPost(postAuthor.id);
    const createdAt = new Date('2026-12-17T03:04:05.678Z');
    const commentId = await comment({ postId, authorId: commenter.id, createdAt });

    const [row] = await noticesOfComment(commentId);
    expect(row?.createdAt.toISOString()).toBe(createdAt.toISOString());
  });

  it('自分の投稿への自分のコメントと、自分のコメントへの自分の返信には作らない (10.3)', async () => {
    const postAuthor = await createMember('投稿者');
    const postId = await insertPost(postAuthor.id);
    const own = await comment({ postId, authorId: postAuthor.id });
    const ownReply = await comment({ postId, authorId: postAuthor.id, parentId: own });

    expect(await noticesOfComment(own)).toHaveLength(0);
    expect(await noticesOfComment(ownReply)).toHaveLength(0);
    expect(await noticesOf(postAuthor.id)).toHaveLength(0);
  });

  it('他人の投稿で、自分のコメントへ自分が返信しても、だれにも作らない（受け取る人は多くても 1 人）', async () => {
    const postAuthor = await createMember('投稿者');
    const commenter = await createMember('コメントした人');
    const postId = await insertPost(postAuthor.id);
    const first = await comment({ postId, authorId: commenter.id });
    const selfReply = await comment({ postId, authorId: commenter.id, parentId: first });

    expect(await noticesOfComment(selfReply)).toHaveLength(0);
  });

  it('受け取りがオフの会員には作らない (10.5)', async () => {
    const postAuthor = await createMember('投稿者', false);
    const commenter = await createMember('コメントした人', false);
    const replier = await createMember('返信した人');
    const postId = await insertPost(postAuthor.id);
    const direct = await comment({ postId, authorId: commenter.id });
    const reply = await comment({ postId, authorId: replier.id, parentId: direct });

    expect(await noticesOfComment(direct)).toHaveLength(0);
    expect(await noticesOfComment(reply)).toHaveLength(0);
  });

  it('返信先のコメントが削除済みなら作らない (10.1)', async () => {
    const postAuthor = await createMember('投稿者');
    const commenter = await createMember('コメントした人');
    const replier = await createMember('返信した人');
    const postId = await insertPost(postAuthor.id);
    const parent = await insertComment({ postId, authorId: commenter.id });
    await handle.db.update(comments).set({ deletedAt: NOW, deletionReason: 'author' }).where(eq(comments.id, parent.id));
    const reply = await comment({ postId, authorId: replier.id, parentId: parent.id });

    expect(await noticesOfComment(reply)).toHaveLength(0);
  });

  it('受け取る人がいない（退会した投稿者）なら作らない', async () => {
    const commenter = await createMember('コメントした人');
    const postId = await insertPost(null, { deletedAt: NOW, deletionReason: 'withdrawal' });
    const direct = await comment({ postId, authorId: commenter.id });

    expect(await noticesOfComment(direct)).toHaveLength(0);
  });

  it('同じコメントについて 2 回呼んでも、お知らせは 1 つで、投げない (10.4)', async () => {
    const postAuthor = await createMember('投稿者');
    const commenter = await createMember('コメントした人');
    const postId = await insertPost(postAuthor.id);
    const row = await insertComment({ postId, authorId: commenter.id });
    await handle.db.transaction((tx) => store.createFor(tx, row));
    await handle.db.transaction((tx) => store.createFor(tx, row));

    expect(await noticesOfComment(row.id)).toHaveLength(1);
  });

  it('呼んだ側のトランザクションが戻れば、お知らせも残らない', async () => {
    const postAuthor = await createMember('投稿者');
    const commenter = await createMember('コメントした人');
    const postId = await insertPost(postAuthor.id);
    const row = await insertComment({ postId, authorId: commenter.id });
    const failed = handle.db.transaction(async (tx) => {
      await store.createFor(tx, row);
      throw new Error('rollback');
    });
    await expect(failed).rejects.toThrow('rollback');

    expect(await noticesOfComment(row.id)).toHaveLength(0);
  });
});

describe('list と unreadCount', () => {
  it('お知らせの中身を返す (10.8)', async () => {
    const postAuthor = await createMember('投稿者');
    const me = await createMember('わたし');
    const other = await createMember('返信した人');
    const postId = await insertPost(postAuthor.id, { targetDate: '2027-01-03' });
    const myBody = 'あ'.repeat(130);
    const replyBody = '🌕'.repeat(125);
    const mine = await comment({ postId, authorId: me.id, body: myBody, createdAt: new Date(NOW.getTime() - 10 * MINUTE_MS) });
    const replyAt = new Date(NOW.getTime() - 5 * MINUTE_MS);
    const reply = await comment({ postId, authorId: other.id, parentId: mine, body: replyBody, createdAt: replyAt });

    const result = await store.list(me, 1, NOW);
    expect(result).toMatchObject({ total: 1, page: 1, pageSize: LIST_PAGE_SIZE, unread: 1, receiving: true });
    expect(result.items).toEqual([
      {
        id: expect.any(String),
        kind: 'reply',
        read: false,
        createdAt: replyAt.toISOString(),
        actorName: '返信した人',
        myCommentExcerpt: 'あ'.repeat(120),
        commentExcerpt: '🌕'.repeat(120),
        postId,
        commentId: reply,
        postAuthorName: '投稿者',
        postTargetDate: '2027-01-03',
      },
    ]);

    // 投稿者には、直接のコメント（自分のコメント）のお知らせが届く。comment には自分のコメントの冒頭がない
    const forAuthor = await store.list(postAuthor, 1, NOW);
    expect(forAuthor.items).toEqual([
      expect.objectContaining({ kind: 'comment', commentId: mine, actorName: 'わたし', myCommentExcerpt: null, commentExcerpt: 'あ'.repeat(120) }),
    ]);
  });

  it('返信先の自分のコメントがあとで削除されたら、自分のコメントの冒頭は null にする', async () => {
    const postAuthor = await createMember('投稿者');
    const me = await createMember('わたし');
    const other = await createMember('返信した人');
    const postId = await insertPost(postAuthor.id);
    const mine = await comment({ postId, authorId: me.id });
    await comment({ postId, authorId: other.id, parentId: mine });
    await handle.db.update(comments).set({ deletedAt: NOW, deletionReason: 'author' }).where(eq(comments.id, mine));

    const result = await store.list(me, 1, NOW);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.myCommentExcerpt).toBeNull();
  });

  it('返信先の自分のコメントがあとで一時非表示になったら、自分のコメントの冒頭は null にする', async () => {
    const postAuthor = await createMember('投稿者');
    const me = await createMember('わたし');
    const other = await createMember('返信した人');
    const postId = await insertPost(postAuthor.id);
    const mine = await comment({ postId, authorId: me.id });
    await comment({ postId, authorId: other.id, parentId: mine });
    await handle.db.update(comments).set({ hiddenAt: NOW }).where(eq(comments.id, mine));

    const result = await store.list(me, 1, NOW);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.myCommentExcerpt).toBeNull();
  });

  it('新しい順に、30 件ごとに分け、総数を返す。範囲を超えたページは空の一覧 (10.8)', async () => {
    const me = await createMember('わたし');
    const other = await createMember('コメントした人');
    const postId = await insertPost(me.id);
    const ids: string[] = [];
    for (let i = 0; i < LIST_PAGE_SIZE + 1; i += 1) {
      // i が大きいほど新しい
      ids.push(await comment({ postId, authorId: other.id, body: `コメント ${i}`, createdAt: new Date(NOW.getTime() - (100 - i) * MINUTE_MS) }));
    }
    const newestFirst = [...ids].reverse();

    const first = await store.list(me, 1, NOW);
    expect(first).toMatchObject({ total: LIST_PAGE_SIZE + 1, page: 1, pageSize: LIST_PAGE_SIZE, unread: LIST_PAGE_SIZE + 1 });
    expect(first.items.map((n) => n.commentId)).toEqual(newestFirst.slice(0, LIST_PAGE_SIZE));

    const second = await store.list(me, 2, NOW);
    expect(second).toMatchObject({ total: LIST_PAGE_SIZE + 1, page: 2 });
    expect(second.items.map((n) => n.commentId)).toEqual(newestFirst.slice(LIST_PAGE_SIZE));

    const beyond = await store.list(me, 3, NOW);
    expect(beyond).toMatchObject({ items: [], total: LIST_PAGE_SIZE + 1, page: 3 });

    expect(await store.unreadCount(me, NOW)).toBe(LIST_PAGE_SIZE + 1);
  });

  it('同じ日時のお知らせは、id の大きい順に並べる', async () => {
    const me = await createMember('わたし');
    const other = await createMember('コメントした人');
    const postId = await insertPost(me.id);
    const at = new Date(NOW.getTime() - MINUTE_MS);
    await comment({ postId, authorId: other.id, createdAt: at });
    await comment({ postId, authorId: other.id, createdAt: at });
    const rows = await noticesOf(me.id);
    const expected = rows.map((r) => r.id).sort().reverse();

    const result = await store.list(me, 1, NOW);
    expect(result.items.map((n) => n.id)).toEqual(expected);
  });

  it('作ってから 90 日を過ぎたものを、一覧と件数から除く (10.14)', async () => {
    expect(NOTICE_RETENTION_DAYS).toBe(90);
    const me = await createMember('わたし');
    const other = await createMember('コメントした人');
    const postId = await insertPost(me.id, { createdAt: new Date(NOW.getTime() - 200 * DAY_MS) });
    const retention = NOTICE_RETENTION_DAYS * DAY_MS;
    const expired = await comment({ postId, authorId: other.id, createdAt: new Date(NOW.getTime() - retention) });
    const kept = await comment({ postId, authorId: other.id, createdAt: new Date(NOW.getTime() - retention + 1000) });

    const result = await store.list(me, 1, NOW);
    expect(result.items.map((n) => n.commentId)).toEqual([kept]);
    expect(result).toMatchObject({ total: 1, unread: 1 });
    expect(await store.unreadCount(me, NOW)).toBe(1);
    expect(await noticesOfComment(expired)).toHaveLength(1);
  });

  it('コメントが削除済みか一時非表示のもの、投稿が削除済みか一時非表示のものを、一覧と件数から除く (10.15)', async () => {
    const me = await createMember('わたし');
    const other = await createMember('コメントした人');
    const shownPost = await insertPost(me.id);
    const deletedPost = await insertPost(me.id);
    const hiddenPost = await insertPost(me.id);
    const kept = await comment({ postId: shownPost, authorId: other.id });
    const deletedComment = await comment({ postId: shownPost, authorId: other.id });
    const hiddenComment = await comment({ postId: shownPost, authorId: other.id });
    await comment({ postId: deletedPost, authorId: other.id });
    await comment({ postId: hiddenPost, authorId: other.id });
    expect(await store.unreadCount(me, NOW)).toBe(5);

    await handle.db.update(comments).set({ deletedAt: NOW, deletionReason: 'author' }).where(eq(comments.id, deletedComment));
    await handle.db.update(comments).set({ hiddenAt: NOW }).where(eq(comments.id, hiddenComment));
    await handle.db.update(posts).set({ deletedAt: NOW, deletionReason: 'author' }).where(eq(posts.id, deletedPost));
    await handle.db.update(posts).set({ hiddenAt: NOW }).where(eq(posts.id, hiddenPost));

    const result = await store.list(me, 1, NOW);
    expect(result.items.map((n) => n.commentId)).toEqual([kept]);
    expect(result).toMatchObject({ total: 1, unread: 1 });
    expect(await store.unreadCount(me, NOW)).toBe(1);

    // 一時非表示の印が外れたら、また出る
    await handle.db.update(posts).set({ hiddenAt: null }).where(eq(posts.id, hiddenPost));
    expect(await store.unreadCount(me, NOW)).toBe(2);
  });

  it('受け取りがオフなら、未読の件数は null。一覧は、それまでのお知らせを返す (10.7、10.16)', async () => {
    const me = await createMember('わたし');
    const other = await createMember('コメントした人');
    const postId = await insertPost(me.id);
    await comment({ postId, authorId: other.id });
    await handle.db.update(users).set({ replyNotices: false }).where(eq(users.id, me.id));
    const off: Member = { ...me, settings: { ...me.settings, replyNotices: false } };

    expect(await store.unreadCount(off, NOW)).toBeNull();
    const result = await store.list(off, 1, NOW);
    expect(result).toMatchObject({ total: 1, unread: 1, receiving: false });
    expect(result.items).toHaveLength(1);
  });

  it('ほかの会員のお知らせを含めない', async () => {
    const me = await createMember('わたし');
    const someone = await createMember('ほかの会員');
    const other = await createMember('コメントした人');
    await comment({ postId: await insertPost(someone.id), authorId: other.id });

    expect(await store.list(me, 1, NOW)).toMatchObject({ items: [], total: 0, unread: 0, receiving: true });
    expect(await store.unreadCount(me, NOW)).toBe(0);
  });
});

describe('markRead と markAllRead', () => {
  it('本人のお知らせを既読にする (10.10)', async () => {
    const me = await createMember('わたし');
    const other = await createMember('コメントした人');
    const postId = await insertPost(me.id);
    await comment({ postId, authorId: other.id });
    await comment({ postId, authorId: other.id });
    const [target] = (await store.list(me, 1, NOW)).items;
    if (!target) throw new Error('notice not found');

    expect(await store.markRead(me, target.id)).toBe('ok');
    const result = await store.list(me, 1, NOW);
    expect(result.items.find((n) => n.id === target.id)?.read).toBe(true);
    expect(result.unread).toBe(1);
    expect(await store.unreadCount(me, NOW)).toBe(1);

    // 既読のものをもう一度既読にしても ok で、既読の日時は変えない
    const [before] = await handle.db.select().from(notices).where(eq(notices.id, target.id));
    expect(await store.markRead(me, target.id)).toBe('ok');
    const [after] = await handle.db.select().from(notices).where(eq(notices.id, target.id));
    expect(after?.readAt?.toISOString()).toBe(before?.readAt?.toISOString());
  });

  it('ほかの人のお知らせ、存在しない id、uuid でない id は not-found で、何も変えない', async () => {
    const me = await createMember('わたし');
    const someone = await createMember('ほかの会員');
    const other = await createMember('コメントした人');
    await comment({ postId: await insertPost(someone.id), authorId: other.id });
    const [theirs] = await noticesOf(someone.id);
    if (!theirs) throw new Error('notice not found');

    expect(await store.markRead(me, theirs.id)).toBe('not-found');
    expect(await store.markRead(me, crypto.randomUUID())).toBe('not-found');
    expect(await store.markRead(me, 'not-a-uuid')).toBe('not-found');
    const [unchanged] = await noticesOf(someone.id);
    expect(unchanged?.readAt).toBeNull();
  });

  it('すべて既読は、本人のお知らせだけを既読にする (10.12)', async () => {
    const me = await createMember('わたし');
    const someone = await createMember('ほかの会員');
    const other = await createMember('コメントした人');
    const myPost = await insertPost(me.id);
    await comment({ postId: myPost, authorId: other.id });
    await comment({ postId: myPost, authorId: other.id });
    await comment({ postId: await insertPost(someone.id), authorId: other.id });

    await store.markAllRead(me, NOW);
    const result = await store.list(me, 1, NOW);
    expect(result.unread).toBe(0);
    expect(result.items.every((n) => n.read)).toBe(true);
    expect(await store.unreadCount(me, NOW)).toBe(0);
    const mine = await noticesOf(me.id);
    expect(mine.every((r) => r.readAt?.toISOString() === NOW.toISOString())).toBe(true);
    expect(await store.unreadCount(someone, NOW)).toBe(1);
  });
});
