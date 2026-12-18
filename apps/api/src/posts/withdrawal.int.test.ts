// 退会の手順（design.md「postsWithdrawalStep」）を、手順を登録した 060 の退会（MemberStore.withdraw）で、一時の DB で確かめる。
// 投稿とコメントが withdrawal で削除済みになり、投稿者が null になること（12.1）、
// 返信のある退会者のコメントが木で removed の節になること（12.2）、
// 退会者あてのお知らせと、退会者のコメントについてのお知らせが、一覧と件数から消えること（12.3）、
// 同じ Google の識別子でもう一度ログインした会員に、投稿が結び付かないこと（12.5）、
// 失敗する手順を登録すると、会員、投稿、コメントのどれも変わらないこと（12.6）
import { fileURLToPath } from 'node:url';
import { accounts, comments, createDb, eq, notices, posts, runMigrations, users, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAuth, type AuthService } from '../auth/better-auth';
import { createMemberStore, type Member, type MemberStore, type WithdrawalStep } from '../auth/members';
import { createLogger } from '../http/logger';
import { testAuthConfig, TEST_WEB_ORIGIN } from '../test-support';
import { createNoticeStore, type NoticeStore } from './notice-store';
import { createPostStore, type PostStore } from './post-store';
import { postsWithdrawalStep } from './withdrawal';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const NOW = new Date('2026-12-18T12:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let auth: AuthService;
let noticeStore: NoticeStore;
let postStore: PostStore;
let memberStore: MemberStore;
let serial = 0;

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
  const logger = createLogger(() => {});
  auth = createAuth(handle.db, testAuthConfig({ testLogin: true }), logger);
  noticeStore = createNoticeStore(handle.db);
  postStore = createPostStore(handle.db, { notices: noticeStore, logger });
  memberStore = createMemberStore(handle.db, { adminSubs: new Set(), withdrawalSteps: [postsWithdrawalStep], logger });
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

/** テスト専用のログインで、本番と同じ作成の処理を通して会員を作り（またはログインし）、その会員を返す */
async function signIn(subject: string, name: string): Promise<Member> {
  const res = await auth.handle(
    new Request(`${TEST_WEB_ORIGIN}/api/auth/test-only/sign-in`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: TEST_WEB_ORIGIN },
      body: JSON.stringify({ subject, name }),
    }),
  );
  expect(res.status).toBe(200);
  const [account] = await handle.db.select().from(accounts).where(eq(accounts.accountId, subject));
  if (!account) throw new Error('account not created');
  const member = await memberStore.find(account.userId);
  if (!member) throw new Error('member not found');
  return member;
}

async function createMember(name: string): Promise<Member> {
  serial += 1;
  return signIn(`google-sub-withdrawal-${serial}`, name);
}

/** ストアを通さずに投稿の行を入れる */
async function insertPost(authorId: string, values: Partial<typeof posts.$inferInsert> = {}): Promise<string> {
  const [row] = await handle.db
    .insert(posts)
    .values({ authorId, targetDate: '2026-12-24', body: '投稿の本文', guestVisible: true, createdAt: new Date(NOW.getTime() - DAY_MS), ...values })
    .returning({ id: posts.id });
  if (!row) throw new Error('post not created');
  return row.id;
}

/** ストアを通して、お知らせ付きでコメントを作る */
async function addComment(member: Member, postId: string, parentId: string | null = null, body = 'コメントの本文'): Promise<string> {
  const result = await postStore.addComment(member, postId, { body, parentId }, NOW);
  if (!result.ok) throw new Error(`not added: ${result.error}`);
  return result.value.id;
}

async function readPost(id: string) {
  const [row] = await handle.db.select().from(posts).where(eq(posts.id, id));
  if (!row) throw new Error('post not found');
  return row;
}

async function readComment(id: string) {
  const [row] = await handle.db.select().from(comments).where(eq(comments.id, id));
  if (!row) throw new Error('comment not found');
  return row;
}

describe('postsWithdrawalStep', () => {
  it('投稿とコメントが withdrawal で削除済みになり、投稿者が null になる。本文は保存したまま (12.1、12.4 の前提)', async () => {
    const leaver = await createMember('退会する人');
    const other = await createMember('ほかの人');
    const postId = await insertPost(leaver.id, { body: '退会する人の投稿' });
    const hiddenPostId = await insertPost(leaver.id, { hiddenAt: new Date(NOW.getTime() - DAY_MS) });
    const otherPostId = await insertPost(other.id);
    const commentId = await addComment(leaver, otherPostId, null, '退会する人のコメント');

    const before = Date.now();
    await memberStore.withdraw(leaver.id);

    for (const id of [postId, hiddenPostId]) {
      const row = await readPost(id);
      expect(row).toMatchObject({ authorId: null, deletionReason: 'withdrawal' });
      expect(row.deletedAt).not.toBeNull();
      expect(row.deletedAt?.getTime()).toBeGreaterThanOrEqual(before - 60_000);
    }
    expect((await readPost(postId)).body).toBe('退会する人の投稿');
    const comment = await readComment(commentId);
    expect(comment).toMatchObject({ authorId: null, deletionReason: 'withdrawal', body: '退会する人のコメント' });
    expect(comment.deletedAt).not.toBeNull();
    // ほかの人の投稿は変わらない
    expect(await readPost(otherPostId)).toMatchObject({ authorId: other.id, deletedAt: null, deletionReason: null });
    // だれにも見せない（12.1）
    expect(await postStore.readDetail(postId, { kind: 'member', memberId: other.id })).toEqual({ status: 'deleted' });
    expect(await postStore.readDetail(postId, { kind: 'guest' })).toEqual({ status: 'deleted' });
  });

  it('自分で削除済みの投稿とコメントは、削除の日時と理由を変えない', async () => {
    const leaver = await createMember('退会する人');
    const other = await createMember('ほかの人');
    const deletedAt = new Date(NOW.getTime() - 2 * DAY_MS);
    const postId = await insertPost(leaver.id, { deletedAt, deletionReason: 'author' });
    const otherPostId = await insertPost(other.id);
    const [comment] = await handle.db
      .insert(comments)
      .values({ postId: otherPostId, authorId: leaver.id, body: '消したコメント', createdAt: deletedAt, deletedAt, deletionReason: 'author' })
      .returning({ id: comments.id });
    if (!comment) throw new Error('comment not created');

    await memberStore.withdraw(leaver.id);

    expect(await readPost(postId)).toMatchObject({ authorId: null, deletionReason: 'author', deletedAt });
    expect(await readComment(comment.id)).toMatchObject({ authorId: null, deletionReason: 'author', deletedAt });
  });

  it('返信のある退会者のコメントは、木で removed の節になり、返信のつながりが残る。返信のないコメントは木から外れる (12.2)', async () => {
    const leaver = await createMember('退会する人');
    const other = await createMember('ほかの人');
    const postId = await insertPost(other.id);
    const parentId = await addComment(leaver, postId, null, '返信のあるコメント');
    const replyId = await addComment(other, postId, parentId, '返信');
    await addComment(leaver, postId, null, '返信のないコメント');

    await memberStore.withdraw(leaver.id);

    const detail = await postStore.readDetail(postId, { kind: 'member', memberId: other.id });
    expect(detail?.status).toBe('visible');
    if (detail?.status !== 'visible') return;
    expect(detail.comments).toEqual([
      {
        state: 'removed',
        id: parentId,
        depth: 1,
        replyTo: null,
        children: [expect.objectContaining({ state: 'shown', id: replyId, body: '返信', authorName: 'ほかの人', replyTo: { kind: 'removed' } })],
      },
    ]);
    expect(JSON.stringify(detail)).not.toContain('退会する人');
    expect(JSON.stringify(detail)).not.toContain('返信のあるコメント');
  });

  it('退会者あてのお知らせと、退会者のコメントについてのお知らせが、一覧と件数から消える (12.3)', async () => {
    const leaver = await createMember('退会する人');
    const bob = await createMember('ボブ');
    const carol = await createMember('キャロル');
    const leaverPost = await insertPost(leaver.id);
    const bobPost = await insertPost(bob.id);

    // 退会者あて：退会者の投稿へのコメントと、退会者のコメントへの返信
    await addComment(bob, leaverPost);
    const leaverComment = await addComment(leaver, bobPost); // ボブあて（退会者のコメントについて）
    await addComment(bob, bobPost, leaverComment); // 退会者あて
    // 退会者のコメントについて：キャロルのコメントへの退会者の返信
    const carolComment = await addComment(carol, bobPost); // ボブあて（残る）
    const leaverReply = await addComment(leaver, bobPost, carolComment); // キャロルあて

    expect(await noticeStore.unreadCount(leaver, NOW)).toBe(2);
    expect(await noticeStore.unreadCount(carol, NOW)).toBe(1);
    expect(await noticeStore.unreadCount(bob, NOW)).toBe(2);

    await memberStore.withdraw(leaver.id);

    // 退会者あての行は users の CASCADE で消える
    expect(await handle.db.select().from(notices).where(eq(notices.recipientId, leaver.id))).toHaveLength(0);
    // 退会者のコメントについての行は、手順が消す
    expect(await handle.db.select().from(notices).where(eq(notices.commentId, leaverReply))).toHaveLength(0);
    expect(await handle.db.select().from(notices).where(eq(notices.commentId, leaverComment))).toHaveLength(0);

    expect(await noticeStore.unreadCount(carol, NOW)).toBe(0);
    const carolList = await noticeStore.list(carol, 1, NOW);
    expect(carolList.items).toHaveLength(0);
    expect(carolList.unread).toBe(0);
    // ほかの人のコメントについてのお知らせは残る
    const bobList = await noticeStore.list(bob, 1, NOW);
    expect(bobList.items.map((n) => n.commentId)).toEqual([carolComment]);
    expect(await noticeStore.unreadCount(bob, NOW)).toBe(1);
  });

  it('同じ Google の識別子でもう一度ログインした会員に、投稿とコメントが結び付かない (12.5)', async () => {
    const subject = 'google-sub-withdrawal-relogin';
    const leaver = await signIn(subject, '退会する人');
    const other = await createMember('ほかの人');
    const postId = await insertPost(leaver.id);
    const commentId = await addComment(leaver, await insertPost(other.id));

    await memberStore.withdraw(leaver.id);
    const again = await signIn(subject, '戻ってきた人');

    expect(again.id).not.toBe(leaver.id);
    expect((await readPost(postId)).authorId).toBeNull();
    expect((await readComment(commentId)).authorId).toBeNull();
    const mine = await postStore.mine(again, 1);
    expect(mine.items).toHaveLength(0);
    expect(mine.total).toBe(0);
    expect(await postStore.readDetail(postId, { kind: 'member', memberId: again.id })).toEqual({ status: 'deleted' });
  });

  it('失敗する手順を登録すると、会員、投稿、コメント、お知らせのどれも変わらない (12.6)', async () => {
    const leaver = await createMember('退会する人');
    const other = await createMember('ほかの人');
    const postId = await insertPost(leaver.id);
    const otherPostId = await insertPost(other.id);
    const commentId = await addComment(other, otherPostId);
    const leaverReply = await addComment(leaver, otherPostId, commentId);
    const failing: WithdrawalStep = async () => {
      throw new Error('step failed');
    };
    const store = createMemberStore(handle.db, { adminSubs: new Set(), withdrawalSteps: [postsWithdrawalStep, failing], logger: createLogger(() => {}) });

    await expect(store.withdraw(leaver.id)).rejects.toThrow('step failed');

    expect(await handle.db.select().from(users).where(eq(users.id, leaver.id))).toHaveLength(1);
    expect(await readPost(postId)).toMatchObject({ authorId: leaver.id, deletedAt: null, deletionReason: null });
    expect(await readComment(leaverReply)).toMatchObject({ authorId: leaver.id, deletedAt: null, deletionReason: null });
    expect(await handle.db.select().from(notices).where(eq(notices.commentId, leaverReply))).toHaveLength(1);
    expect(await noticeStore.unreadCount(other, NOW)).toBe(1);
  });
});
