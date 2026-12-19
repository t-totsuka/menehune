// 一時非表示の印を書く入口（design.md「ModerationFlags」）を、一時の DB で確かめる。
// 投稿に印を付けると、ほかの人の一覧と詳細から消え、投稿者には「ほかの人には一時非表示」付きで見え、コメントを受け付けないこと（13.1〜13.3）、
// コメントに印を付けると、本文と書いた人が消えて返信の形が残ること（13.4）、印を外すと、もとの公開範囲どおりに戻ること（13.5）、
// 対象がなければ not-found を返すことを確かめる
import { fileURLToPath } from 'node:url';
import { comments, createDb, eq, posts, runMigrations, users, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Member } from '../auth/members';
import { createLogger } from '../http/logger';
import { moderationFlags } from './moderation-flags';
import { createNoticeStore } from './notice-store';
import { createPostStore, type PostStore } from './post-store';
import type { Viewer } from './visibility';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const NOW = new Date('2026-12-18T12:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const GUEST: Viewer = { kind: 'guest' };

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let store: PostStore;
let serial = 0;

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

function viewerOf(member: Member): Viewer {
  return { kind: 'member', memberId: member.id };
}

/** ストアを通さずに投稿の行を入れる。対象日は投稿ごとに変え、日ごとの一覧をほかのテストと分ける */
async function insertPost(authorId: string, values: Partial<typeof posts.$inferInsert> = {}): Promise<{ id: string; targetDate: string }> {
  serial += 1;
  const targetDate = `2026-11-${String(serial).padStart(2, '0')}`;
  const [row] = await handle.db
    .insert(posts)
    .values({ authorId, targetDate, body: '星がよく見えた', guestVisible: true, createdAt: new Date(NOW.getTime() - DAY_MS), ...values })
    .returning({ id: posts.id });
  if (!row) throw new Error('post not created');
  return { id: row.id, targetDate };
}

async function addComment(member: Member, postId: string, parentId: string | null = null): Promise<string> {
  const result = await store.addComment(member, postId, { body: 'きれいでした', parentId }, NOW);
  if (!result.ok) throw new Error(`comment not created: ${result.error}`);
  return result.value.id;
}

function setPostHidden(postId: string, hidden: boolean) {
  return handle.db.transaction((tx) => moderationFlags.setPostHidden(tx, postId, hidden, NOW));
}

function setCommentHidden(commentId: string, hidden: boolean) {
  return handle.db.transaction((tx) => moderationFlags.setCommentHidden(tx, commentId, hidden, NOW));
}

async function recentIds(viewer: Viewer): Promise<string[]> {
  return (await store.recent(viewer)).map((post) => post.id);
}

async function dayIds(date: string, viewer: Viewer): Promise<string[]> {
  return (await store.byTargetDate(date, 1, viewer)).items.map((post) => post.id);
}

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
  store = createPostStore(handle.db, { notices: createNoticeStore(handle.db), logger: createLogger(() => {}) });
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

describe('setPostHidden', () => {
  it('印を付けると hidden_at が now になり、外すと null になる', async () => {
    const author = await createMember();
    const post = await insertPost(author.id);
    expect(await setPostHidden(post.id, true)).toBe('ok');
    const [hiddenRow] = await handle.db.select({ hiddenAt: posts.hiddenAt }).from(posts).where(eq(posts.id, post.id));
    expect(hiddenRow?.hiddenAt).toEqual(NOW);
    expect(await setPostHidden(post.id, false)).toBe('ok');
    const [shownRow] = await handle.db.select({ hiddenAt: posts.hiddenAt }).from(posts).where(eq(posts.id, post.id));
    expect(shownRow?.hiddenAt).toBeNull();
  });

  it('印を付けると、ほかの人の一覧と詳細から消え、投稿者には「ほかの人には一時非表示」付きで見え、コメントを受け付けない (13.1、13.2、13.3)', async () => {
    const author = await createMember('投稿した人');
    const other = await createMember('ほかの人');
    const post = await insertPost(author.id);
    await addComment(other, post.id);

    expect(await setPostHidden(post.id, true)).toBe('ok');

    // ほかの人と未ログインの人には、一覧に出ず、詳細は状態だけ（13.1）
    for (const viewer of [GUEST, viewerOf(other)]) {
      expect(await recentIds(viewer)).not.toContain(post.id);
      expect(await dayIds(post.targetDate, viewer)).not.toContain(post.id);
      expect(await store.readDetail(post.id, viewer)).toEqual({ status: 'hidden' });
    }

    // 投稿者には、本文とコメントが「ほかの人には一時非表示」付きで見え、コメントはできない（13.2、13.3）
    const detail = await store.readDetail(post.id, viewerOf(author));
    expect(detail).toMatchObject({ status: 'visible', isAuthor: true, hiddenForOthers: true, canComment: false, post: { body: '星がよく見えた' } });
    if (detail?.status !== 'visible') throw new Error('not visible');
    expect(detail.comments).toHaveLength(1);
    expect(await recentIds(viewerOf(author))).toContain(post.id);

    // 新しいコメントは、投稿者からも、ほかの人からも受け付けない（13.3）
    expect(await store.addComment(other, post.id, { body: '見えますか', parentId: null }, NOW)).toEqual({ ok: false, error: 'unavailable' });
    expect(await store.addComment(author, post.id, { body: '見えますか', parentId: null }, NOW)).toEqual({ ok: false, error: 'unavailable' });
  });

  it('印を外すと、もとの公開範囲どおりに戻る (13.5)', async () => {
    const author = await createMember();
    const other = await createMember();
    const membersOnly = await insertPost(author.id, { guestVisible: false });
    const everyone = await insertPost(author.id, { guestVisible: true });

    for (const post of [membersOnly, everyone]) {
      expect(await setPostHidden(post.id, true)).toBe('ok');
      expect(await setPostHidden(post.id, false)).toBe('ok');
    }

    // だれにでも公開の投稿は、未ログインの人にも、ほかの会員にも戻る
    expect(await recentIds(GUEST)).toContain(everyone.id);
    expect(await dayIds(everyone.targetDate, GUEST)).toContain(everyone.id);
    expect(await store.readDetail(everyone.id, GUEST)).toMatchObject({ status: 'visible', hiddenForOthers: false, canComment: false });
    expect(await store.readDetail(everyone.id, viewerOf(other))).toMatchObject({ status: 'visible', hiddenForOthers: false, canComment: true });

    // 会員だけの投稿は、会員だけに戻る
    expect(await recentIds(GUEST)).not.toContain(membersOnly.id);
    expect(await store.readDetail(membersOnly.id, GUEST)).toEqual({ status: 'members-only' });
    expect(await dayIds(membersOnly.targetDate, viewerOf(other))).toContain(membersOnly.id);
    expect(await store.readDetail(membersOnly.id, viewerOf(other))).toMatchObject({ status: 'visible', hiddenForOthers: false, canComment: true });

    // コメントをまた受け付ける
    expect((await store.addComment(other, everyone.id, { body: '戻りました', parentId: null }, NOW)).ok).toBe(true);
  });

  it('削除済みの投稿にも印を付け外しでき、削除の状態は変わらない', async () => {
    const author = await createMember();
    const post = await insertPost(author.id, { deletedAt: NOW, deletionReason: 'author' });
    expect(await setPostHidden(post.id, true)).toBe('ok');
    expect(await store.readDetail(post.id, viewerOf(author))).toEqual({ status: 'deleted' });
    expect(await setPostHidden(post.id, false)).toBe('ok');
    const [row] = await handle.db.select({ deletedAt: posts.deletedAt, hiddenAt: posts.hiddenAt }).from(posts).where(eq(posts.id, post.id));
    expect(row).toEqual({ deletedAt: NOW, hiddenAt: null });
  });

  it('存在しない投稿と、uuid でない id は not-found を返す', async () => {
    expect(await setPostHidden(MISSING_ID, true)).toBe('not-found');
    expect(await setPostHidden('not-a-uuid', true)).toBe('not-found');
    expect(await setPostHidden('', false)).toBe('not-found');
  });

  it('呼ぶ側のトランザクションが戻ると、印も戻る', async () => {
    const author = await createMember();
    const post = await insertPost(author.id);
    await expect(
      handle.db.transaction(async (tx) => {
        await moderationFlags.setPostHidden(tx, post.id, true, NOW);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    const [row] = await handle.db.select({ hiddenAt: posts.hiddenAt }).from(posts).where(eq(posts.id, post.id));
    expect(row?.hiddenAt).toBeNull();
  });
});

describe('setCommentHidden', () => {
  it('印を付けると、本文と書いた人が消えて、返信の形が残る (13.4)', async () => {
    const author = await createMember('投稿した人');
    const writer = await createMember('書いた人');
    const replier = await createMember('返信した人');
    const post = await insertPost(author.id);
    const parentId = await addComment(writer, post.id);
    const replyId = await addComment(replier, post.id, parentId);

    expect(await setCommentHidden(parentId, true)).toBe('ok');
    const [row] = await handle.db.select({ hiddenAt: comments.hiddenAt }).from(comments).where(eq(comments.id, parentId));
    expect(row?.hiddenAt).toEqual(NOW);

    for (const viewer of [GUEST, viewerOf(author), viewerOf(writer)]) {
      const detail = await store.readDetail(post.id, viewer);
      if (detail?.status !== 'visible') throw new Error('not visible');
      expect(detail.comments).toHaveLength(1);
      const [node] = detail.comments;
      // removed の節は本文と書いた人を持たない（toEqual なので、ほかの項目があれば落ちる）
      expect(node).toEqual({
        state: 'removed',
        id: parentId,
        depth: 1,
        replyTo: null,
        children: [expect.objectContaining({ state: 'shown', id: replyId, depth: 2, authorName: '返信した人' })],
      });
      expect(JSON.stringify(node)).not.toContain('書いた人');
    }

    // 一時非表示のコメントには返信できない
    expect(await store.addComment(replier, post.id, { body: '返信', parentId }, NOW)).toEqual({ ok: false, error: 'unavailable' });
  });

  it('返信のない一時非表示のコメントは木に出ない', async () => {
    const author = await createMember();
    const writer = await createMember();
    const post = await insertPost(author.id);
    const commentId = await addComment(writer, post.id);
    expect(await setCommentHidden(commentId, true)).toBe('ok');
    const detail = await store.readDetail(post.id, GUEST);
    if (detail?.status !== 'visible') throw new Error('not visible');
    expect(detail.comments).toEqual([]);
  });

  it('印を外すと、本文と書いた人がもとどおりに見える (13.5)', async () => {
    const author = await createMember();
    const writer = await createMember('もどった人');
    const post = await insertPost(author.id);
    const commentId = await addComment(writer, post.id);
    expect(await setCommentHidden(commentId, true)).toBe('ok');
    expect(await setCommentHidden(commentId, false)).toBe('ok');
    const detail = await store.readDetail(post.id, GUEST);
    if (detail?.status !== 'visible') throw new Error('not visible');
    expect(detail.comments).toEqual([expect.objectContaining({ state: 'shown', id: commentId, authorName: 'もどった人', body: 'きれいでした' })]);
  });

  it('存在しないコメントと、uuid でない id は not-found を返す', async () => {
    expect(await setCommentHidden(MISSING_ID, true)).toBe('not-found');
    expect(await setCommentHidden('not-a-uuid', false)).toBe('not-found');
  });
});
