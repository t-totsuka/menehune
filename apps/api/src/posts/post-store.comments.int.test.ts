// 投稿のストア（design.md「PostStore」）のコメントの作成と削除を、一時の DB で確かめる。
// 作成の確かめの順（回数 → 投稿の状態 → 返信先 → 件数）、前後の空白を除いた本文と作った日時の保存（7.2、7.3、7.5）、
// 500 件の上限（7.11）、見られない投稿、削除済みの投稿、一時非表示の投稿、削除済みのコメントへのコメントを拒むこと（7.13、13.3）、
// 1 時間に 60 件の回数の制限（11.2、11.3）、お知らせを同じトランザクションで作ること（10.1、10.2）、
// 本人だけのコメントの削除（8.4、8.8）と、削除が回数に数えられないこと（11.5）、
// ログに本文と表示名を出さないこと（design.md「Monitoring」）を確かめる
import { fileURLToPath } from 'node:url';
import { comments, createDb, eq, notices, posts, runMigrations, users, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { COMMENT_BODY_MAX_LENGTH, COMMENTS_PER_HOUR, MAX_COMMENTS_PER_POST } from '@menehune/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Member } from '../auth/members';
import { createLogger } from '../http/logger';
import { createNoticeStore, type NoticeStore } from './notice-store';
import { createPostStore, type PostStore } from './post-store';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const NOW = new Date('2026-12-18T12:00:00Z');
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let noticeStore: NoticeStore;
let store: PostStore;
/** ストアが出したログの行 */
const logLines: string[] = [];

async function createMember(name = '星を見る人'): Promise<Member> {
  const [user] = await handle.db
    .insert(users)
    .values({ name, email: `${crypto.randomUUID()}@member.invalid` })
    .returning({ id: users.id });
  if (!user) throw new Error('user not created');
  return {
    id: user.id,
    displayName: name,
    isAdmin: false,
    locale: 'ja',
    settings: { defaultGuestVisible: true, defaultLocationPrecision: 'exact', replyNotices: true },
  };
}

/** ストアを通さずに投稿の行を入れる（削除済みと一時非表示の行を作るため） */
async function insertPost(authorId: string, values: Partial<typeof posts.$inferInsert> = {}): Promise<string> {
  const [row] = await handle.db
    .insert(posts)
    .values({ authorId, targetDate: '2026-12-24', body: '投稿の本文', guestVisible: true, createdAt: new Date(NOW.getTime() - DAY_MS), ...values })
    .returning({ id: posts.id });
  if (!row) throw new Error('post not created');
  return row.id;
}

/** ストアを通さずにコメントの行を入れる（作った日時は、既定で回数の窓の外） */
async function insertComment(postId: string, authorId: string, values: Partial<typeof comments.$inferInsert> = {}): Promise<string> {
  const [row] = await handle.db
    .insert(comments)
    .values({ postId, authorId, body: 'コメントの本文', createdAt: new Date(NOW.getTime() - DAY_MS), ...values })
    .returning({ id: comments.id });
  if (!row) throw new Error('comment not created');
  return row.id;
}

async function commentsOf(postId: string) {
  return handle.db.select().from(comments).where(eq(comments.postId, postId));
}

async function readComment(id: string) {
  const [row] = await handle.db.select().from(comments).where(eq(comments.id, id));
  if (!row) throw new Error('comment not found');
  return row;
}

async function noticesOfComment(commentId: string) {
  return handle.db.select().from(notices).where(eq(notices.commentId, commentId));
}

async function addedId(member: Member, postId: string, body = 'きれいでした', parentId: string | null = null, now = NOW): Promise<string> {
  const result = await store.addComment(member, postId, { body, parentId }, now);
  if (!result.ok) throw new Error(`not added: ${result.error}`);
  return result.value.id;
}

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
  const logger = createLogger((line) => logLines.push(line));
  noticeStore = createNoticeStore(handle.db);
  store = createPostStore(handle.db, { notices: noticeStore, logger });
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

describe('addComment', () => {
  it('前後の空白を除いた本文、作った日時、その会員を保存する (7.5)', async () => {
    const author = await createMember();
    const member = await createMember();
    const postId = await insertPost(author.id);

    const result = await store.addComment(member, postId, { body: '  \nきれいでした\n  ', parentId: null }, NOW);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const row = await readComment(result.value.id);
    expect(row).toMatchObject({ postId, parentId: null, authorId: member.id, body: 'きれいでした', deletedAt: null });
    expect(row.createdAt.toISOString()).toBe(NOW.toISOString());
  });

  it('自分の投稿と、ほかの会員の投稿の両方にコメントできる (7.2)', async () => {
    const author = await createMember();
    const other = await createMember();
    const postId = await insertPost(author.id);

    await expect(addedId(author, postId)).resolves.toEqual(expect.any(String));
    await expect(addedId(other, postId)).resolves.toEqual(expect.any(String));
  });

  it('会員だけに公開の投稿にも、会員はコメントできる', async () => {
    const author = await createMember();
    const member = await createMember();
    const postId = await insertPost(author.id, { guestVisible: false });

    await expect(addedId(member, postId)).resolves.toEqual(expect.any(String));
  });

  it('同じ投稿のコメントへの返信を、返信先を付けて保存する (7.5)', async () => {
    const author = await createMember();
    const member = await createMember();
    const postId = await insertPost(author.id);
    const parentId = await insertComment(postId, author.id);

    const id = await addedId(member, postId, '返信です', parentId);

    expect(await readComment(id)).toMatchObject({ postId, parentId, authorId: member.id, body: '返信です' });
  });

  it('本文が空か長すぎれば、欄ごとの誤りを返し、保存しない (7.3)', async () => {
    const author = await createMember();
    const postId = await insertPost(author.id);

    expect(await store.addComment(author, postId, { body: ' \n ', parentId: null }, NOW)).toEqual({
      ok: false,
      error: 'invalid',
      fields: { body: 'empty' },
    });
    expect(await store.addComment(author, postId, { body: 'あ'.repeat(COMMENT_BODY_MAX_LENGTH + 1), parentId: null }, NOW)).toEqual({
      ok: false,
      error: 'invalid',
      fields: { body: 'too-long' },
    });
    expect(await commentsOf(postId)).toHaveLength(0);
  });

  it('本文がちょうど 2,000 文字なら保存する (7.3)', async () => {
    const author = await createMember();
    const postId = await insertPost(author.id);

    const id = await addedId(author, postId, 'あ'.repeat(COMMENT_BODY_MAX_LENGTH));

    expect((await readComment(id)).body).toHaveLength(COMMENT_BODY_MAX_LENGTH);
  });

  it('存在しない投稿と、uuid でない id は、見つからない', async () => {
    const member = await createMember();

    expect(await store.addComment(member, MISSING_ID, { body: 'こんばんは', parentId: null }, NOW)).toEqual({ ok: false, error: 'not-found' });
    expect(await store.addComment(member, 'not-a-uuid', { body: 'こんばんは', parentId: null }, NOW)).toEqual({ ok: false, error: 'not-found' });
  });

  it('削除済みの投稿へのコメントを、状態が合わないとして拒み、保存しない (7.13)', async () => {
    const author = await createMember();
    const member = await createMember();
    const postId = await insertPost(author.id, { deletedAt: NOW, deletionReason: 'author' });

    expect(await store.addComment(member, postId, { body: 'こんばんは', parentId: null }, NOW)).toEqual({ ok: false, error: 'unavailable' });
    expect(await store.addComment(author, postId, { body: 'こんばんは', parentId: null }, NOW)).toEqual({ ok: false, error: 'unavailable' });
    expect(await commentsOf(postId)).toHaveLength(0);
  });

  it('一時非表示の投稿へのコメントを、投稿者本人のものも拒み、保存しない (7.13、13.3)', async () => {
    const author = await createMember();
    const member = await createMember();
    const postId = await insertPost(author.id, { hiddenAt: NOW });

    expect(await store.addComment(member, postId, { body: 'こんばんは', parentId: null }, NOW)).toEqual({ ok: false, error: 'unavailable' });
    expect(await store.addComment(author, postId, { body: 'こんばんは', parentId: null }, NOW)).toEqual({ ok: false, error: 'unavailable' });
    expect(await commentsOf(postId)).toHaveLength(0);
  });

  it('返信先が別の投稿のコメントなら、状態が合わないとして拒む (7.5、7.13)', async () => {
    const author = await createMember();
    const postId = await insertPost(author.id);
    const otherPostId = await insertPost(author.id);
    const otherComment = await insertComment(otherPostId, author.id);

    expect(await store.addComment(author, postId, { body: '返信です', parentId: otherComment }, NOW)).toEqual({
      ok: false,
      error: 'unavailable',
    });
    expect(await commentsOf(postId)).toHaveLength(0);
  });

  it('返信先が削除済みか一時非表示のコメントなら、状態が合わないとして拒む (7.13)', async () => {
    const author = await createMember();
    const postId = await insertPost(author.id);
    const deleted = await insertComment(postId, author.id, { deletedAt: NOW, deletionReason: 'author' });
    const hidden = await insertComment(postId, author.id, { hiddenAt: NOW });

    expect(await store.addComment(author, postId, { body: '返信です', parentId: deleted }, NOW)).toEqual({ ok: false, error: 'unavailable' });
    expect(await store.addComment(author, postId, { body: '返信です', parentId: hidden }, NOW)).toEqual({ ok: false, error: 'unavailable' });
    expect(await commentsOf(postId)).toHaveLength(2);
  });

  it('返信先が存在しないか、uuid でなければ、状態が合わないとして拒む', async () => {
    const author = await createMember();
    const postId = await insertPost(author.id);

    expect(await store.addComment(author, postId, { body: '返信です', parentId: MISSING_ID }, NOW)).toEqual({ ok: false, error: 'unavailable' });
    expect(await store.addComment(author, postId, { body: '返信です', parentId: 'not-a-uuid' }, NOW)).toEqual({ ok: false, error: 'unavailable' });
    expect(await commentsOf(postId)).toHaveLength(0);
  });

  it('500 件目は通り、501 件目は上限になる。削除済みのコメントも数える (7.11)', async () => {
    const author = await createMember();
    const member = await createMember();
    const postId = await insertPost(author.id);
    // 498 件はふつうのコメント、1 件は削除済み。どれも回数の窓の外に作る
    await handle.db.insert(comments).values(
      Array.from({ length: MAX_COMMENTS_PER_POST - 2 }, () => ({
        postId,
        authorId: author.id,
        body: 'コメントの本文',
        createdAt: new Date(NOW.getTime() - DAY_MS),
      })),
    );
    await insertComment(postId, author.id, { deletedAt: NOW, deletionReason: 'author' });

    await expect(addedId(member, postId)).resolves.toEqual(expect.any(String));
    expect(await store.addComment(member, postId, { body: 'こんばんは', parentId: null }, NOW)).toEqual({ ok: false, error: 'comment-limit' });
    expect(await commentsOf(postId)).toHaveLength(MAX_COMMENTS_PER_POST);
  });

  it('直近 1 時間の 61 件目のコメントが回数の上限になり、保存しない (11.2、11.3)', async () => {
    const author = await createMember();
    const member = await createMember();
    const postId = await insertPost(author.id);
    // いちばん古いものが 50 分前の 60 件
    for (let i = 0; i < COMMENTS_PER_HOUR; i += 1) {
      await insertComment(postId, member.id, { createdAt: new Date(NOW.getTime() - (50 - i * 0.5) * MINUTE_MS) });
    }

    const result = await store.addComment(member, postId, { body: 'こんばんは', parentId: null }, NOW);

    expect(result).toEqual({ ok: false, error: 'quota', retryAfterSeconds: 10 * 60 });
    expect(await commentsOf(postId)).toHaveLength(COMMENTS_PER_HOUR);
  });

  it('回数を、投稿の状態より先に確かめる (design.md の確かめの順)', async () => {
    const author = await createMember();
    const member = await createMember();
    const openPostId = await insertPost(author.id);
    const hiddenPostId = await insertPost(author.id, { hiddenAt: NOW });
    for (let i = 0; i < COMMENTS_PER_HOUR; i += 1) {
      await insertComment(openPostId, member.id, { createdAt: new Date(NOW.getTime() - 10 * MINUTE_MS) });
    }

    expect(await store.addComment(member, hiddenPostId, { body: 'こんばんは', parentId: null }, NOW)).toMatchObject({ ok: false, error: 'quota' });
  });

  it('作ったコメントで、同じトランザクションでお知らせを作る (10.1、10.2)', async () => {
    const author = await createMember();
    const member = await createMember();
    const postId = await insertPost(author.id);

    const commentId = await addedId(member, postId);
    const replyId = await addedId(author, postId, '返信です', commentId);

    expect(await noticesOfComment(commentId)).toEqual([expect.objectContaining({ recipientId: author.id, kind: 'comment' })]);
    expect(await noticesOfComment(replyId)).toEqual([expect.objectContaining({ recipientId: member.id, kind: 'reply' })]);
  });

  it('お知らせの作成が失敗すれば、コメントも保存しない (design.md「コメントを送る」)', async () => {
    const author = await createMember();
    const member = await createMember();
    const postId = await insertPost(author.id);
    const failing = createPostStore(handle.db, {
      notices: {
        ...noticeStore,
        async createFor() {
          throw new Error('notice failed');
        },
      },
      logger: createLogger(() => undefined),
    });

    await expect(failing.addComment(member, postId, { body: 'こんばんは', parentId: null }, NOW)).rejects.toThrow('notice failed');
    expect(await commentsOf(postId)).toHaveLength(0);
  });
});

describe('removeComment', () => {
  it('自分のコメントに、削除の日時と理由 author を付け、投稿の id を返す (8.4)', async () => {
    const author = await createMember();
    const member = await createMember();
    const postId = await insertPost(author.id);
    const commentId = await addedId(member, postId);

    const result = await store.removeComment(member, commentId, NOW);

    expect(result).toEqual({ ok: true, value: { postId } });
    const row = await readComment(commentId);
    expect(row.deletedAt?.toISOString()).toBe(NOW.toISOString());
    expect(row.deletionReason).toBe('author');
  });

  it('ほかの会員のコメントの削除は権限なしになり、データを変えない (8.8)', async () => {
    const author = await createMember();
    const member = await createMember();
    const postId = await insertPost(author.id);
    const commentId = await addedId(member, postId);

    // 投稿者でも、ほかの会員のコメントは消せない
    expect(await store.removeComment(author, commentId, NOW)).toEqual({ ok: false, error: 'forbidden' });
    expect((await readComment(commentId)).deletedAt).toBeNull();
  });

  it('存在しないコメント、uuid でない id、削除済みのコメントは、見つからない', async () => {
    const author = await createMember();
    const postId = await insertPost(author.id);
    const deletedAt = new Date(NOW.getTime() - DAY_MS);
    const deleted = await insertComment(postId, author.id, { deletedAt, deletionReason: 'author' });

    expect(await store.removeComment(author, MISSING_ID, NOW)).toEqual({ ok: false, error: 'not-found' });
    expect(await store.removeComment(author, 'not-a-uuid', NOW)).toEqual({ ok: false, error: 'not-found' });
    expect(await store.removeComment(author, deleted, NOW)).toEqual({ ok: false, error: 'not-found' });
    // 最初の削除の日時を保つ
    expect((await readComment(deleted)).deletedAt?.toISOString()).toBe(deletedAt.toISOString());
  });

  it('コメントの削除は、作成の回数に数えない (11.5)', async () => {
    const author = await createMember();
    const member = await createMember();
    const postId = await insertPost(author.id);
    const ids: string[] = [];
    for (let i = 0; i < COMMENTS_PER_HOUR - 1; i += 1) {
      ids.push(await insertComment(postId, member.id, { createdAt: new Date(NOW.getTime() - 10 * MINUTE_MS) }));
    }
    for (const id of ids) await store.removeComment(member, id, NOW);

    await expect(addedId(member, postId)).resolves.toEqual(expect.any(String));
  });

  it('コメントを編集する操作を持たない (8.2)', () => {
    expect(Object.keys(store).filter((key) => /comment/i.test(key))).toEqual(['addComment', 'removeComment']);
  });
});

describe('ログ', () => {
  it('コメントの作成と削除の種類と id を出し、本文と表示名は出さない', async () => {
    const author = await createMember('ログに出ない名前');
    const postId = await insertPost(author.id);
    logLines.length = 0;
    const commentId = await addedId(author, postId, 'ログに出ない本文');
    await store.removeComment(author, commentId, NOW);

    const entries = logLines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(entries).toEqual([
      expect.objectContaining({ level: 'info', msg: 'comment created', commentId, postId, memberId: author.id }),
      expect.objectContaining({ level: 'info', msg: 'comment removed', commentId, postId, memberId: author.id }),
    ]);
    expect(logLines.join('')).not.toContain('ログに出ない');
  });
});
