// 投稿のストア（design.md「PostStore」）の読み取りを、一時の DB で確かめる。
// 詳細（4.1、4.2、4.5、4.8、3.3、3.4、7.10、7.11、13.1、13.2）、新しい投稿と日ごとの一覧（4.6、4.7、6.1〜6.4、3.5）、
// 自分の投稿（9.2、9.3、9.5、9.8、9.9）を確かめる
import { fileURLToPath } from 'node:url';
import { comments, createDb, posts, runMigrations, users, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { LIST_PAGE_SIZE, MAX_COMMENTS_PER_POST, RECENT_POSTS_LIMIT } from '@menehune/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Member } from '../auth/members';
import { createLogger } from '../http/logger';
import { createNoticeStore } from './notice-store';
import { EXCERPT_LENGTH } from './page';
import { createPostStore, type PostStore } from './post-store';
import type { Viewer } from './visibility';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const NOW = new Date('2026-12-18T12:00:00Z');
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const GUEST: Viewer = { kind: 'guest' };

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let store: PostStore;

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

/** ストアを通さずに投稿の行を入れる（作った日時や、削除済みと一時非表示の行を決めるため） */
async function insertPost(authorId: string | null, values: Partial<typeof posts.$inferInsert> = {}): Promise<string> {
  const [row] = await handle.db
    .insert(posts)
    .values({ authorId, targetDate: '2026-12-24', body: '星がよく見えた', guestVisible: true, createdAt: new Date(NOW.getTime() - DAY_MS), ...values })
    .returning({ id: posts.id });
  if (!row) throw new Error('post not created');
  return row.id;
}

const DELETED = { deletedAt: NOW, deletionReason: 'author' as const };

async function insertComment(postId: string, authorId: string | null, values: Partial<typeof comments.$inferInsert> = {}): Promise<string> {
  const [row] = await handle.db
    .insert(comments)
    .values({ postId, authorId, body: 'きれいでした', createdAt: NOW, ...values })
    .returning({ id: comments.id });
  if (!row) throw new Error('comment not created');
  return row.id;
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

describe('readDetail', () => {
  it('だれにでも公開の投稿は、未ログインの人に、投稿とコメントを返し、コメントはできない (4.1)', async () => {
    const author = await createMember('投稿した人');
    const createdAt = new Date('2026-12-17T10:00:00Z');
    const editedAt = new Date('2026-12-17T11:00:00Z');
    const id = await insertPost(author.id, { targetDate: '2026-12-17', body: '月がきれい', createdAt, editedAt });

    const detail = await store.readDetail(id, GUEST);

    expect(detail).toEqual({
      status: 'visible',
      post: {
        id,
        authorName: '投稿した人',
        targetDate: '2026-12-17',
        body: '月がきれい',
        guestVisible: true,
        createdAt: '2026-12-17T10:00:00.000Z',
        editedAt: '2026-12-17T11:00:00.000Z',
      },
      isAuthor: false,
      hiddenForOthers: false,
      comments: [],
      canComment: false,
      commentLimitReached: false,
    });
  });

  it('会員だけに公開の投稿は、未ログインの人に状態だけを返し、会員には投稿を返す (4.2、4.5)', async () => {
    const author = await createMember();
    const other = await createMember('ほかの人');
    const id = await insertPost(author.id, { guestVisible: false, body: '会員だけの話' });

    expect(await store.readDetail(id, GUEST)).toEqual({ status: 'members-only' });
    expect(await store.readDetail(id, viewerOf(other))).toMatchObject({
      status: 'visible',
      post: { id, body: '会員だけの話', guestVisible: false },
      isAuthor: false,
      canComment: true,
    });
    expect(await store.readDetail(id, viewerOf(author))).toMatchObject({ status: 'visible', isAuthor: true, canComment: true });
  });

  it('公開範囲を会員だけに変えると、未ログインの人には状態だけになる (4.7)', async () => {
    const author = await createMember();
    const id = await insertPost(author.id, { targetDate: '2026-12-20' });
    expect(await store.readDetail(id, GUEST)).toMatchObject({ status: 'visible' });

    const updated = await store.update(author, id, { targetDate: '2026-12-20', body: '星がよく見えた', guestVisible: false }, NOW);
    expect(updated.ok).toBe(true);

    expect(await store.readDetail(id, GUEST)).toEqual({ status: 'members-only' });
  });

  it('削除済みの投稿は、投稿者本人を含めて、状態だけを返す (3.3、3.4)', async () => {
    const author = await createMember();
    const id = await insertPost(author.id, DELETED);
    await insertComment(id, author.id);

    for (const viewer of [GUEST, viewerOf(author), viewerOf(await createMember())]) {
      expect(await store.readDetail(id, viewer)).toEqual({ status: 'deleted' });
    }
  });

  it('一時非表示の投稿は、ほかの人には状態だけを返し、投稿者には印とともに投稿を返し、コメントはできない (13.1、13.2、13.3)', async () => {
    const author = await createMember();
    const id = await insertPost(author.id, { hiddenAt: NOW });
    await insertComment(id, author.id, { body: '自分のコメント' });

    expect(await store.readDetail(id, GUEST)).toEqual({ status: 'hidden' });
    expect(await store.readDetail(id, viewerOf(await createMember()))).toEqual({ status: 'hidden' });
    const detail = await store.readDetail(id, viewerOf(author));
    expect(detail).toMatchObject({ status: 'visible', isAuthor: true, hiddenForOthers: true, canComment: false, commentLimitReached: false });
    if (detail?.status !== 'visible') return;
    expect(detail.comments).toHaveLength(1);
  });

  it('存在しない id と uuid でない id は null (4.8)', async () => {
    expect(await store.readDetail(MISSING_ID, GUEST)).toBeNull();
    expect(await store.readDetail('not-a-uuid', GUEST)).toBeNull();
    expect(await store.readDetail('not-a-uuid', viewerOf(await createMember()))).toBeNull();
  });

  it('コメントをすべて、表示名と本人の印の付いた木で返す (7.10)', async () => {
    const author = await createMember('投稿した人');
    const viewer = await createMember('見る人');
    const id = await insertPost(author.id);
    const first = await insertComment(id, viewer.id, { body: '最初', createdAt: new Date(NOW.getTime() - 3 * MINUTE_MS) });
    const removed = await insertComment(id, author.id, { body: '消した', createdAt: new Date(NOW.getTime() - 2 * MINUTE_MS), ...DELETED });
    const reply = await insertComment(id, viewer.id, { parentId: removed, body: '消えたコメントへの返信', createdAt: new Date(NOW.getTime() - MINUTE_MS) });
    // 見せる子孫のない削除済みのコメントは、木に出ない
    await insertComment(id, author.id, { body: '消した 2', ...DELETED });
    // ほかの投稿のコメントは出ない
    await insertComment(await insertPost(author.id), viewer.id);

    const detail = await store.readDetail(id, viewerOf(viewer));

    expect(detail?.status).toBe('visible');
    if (detail?.status !== 'visible') return;
    expect(detail.comments).toEqual([
      {
        state: 'shown',
        id: first,
        depth: 1,
        authorName: '見る人',
        isOwn: true,
        body: '最初',
        createdAt: new Date(NOW.getTime() - 3 * MINUTE_MS).toISOString(),
        replyTo: null,
        children: [],
      },
      {
        state: 'removed',
        id: removed,
        depth: 1,
        replyTo: null,
        children: [
          {
            state: 'shown',
            id: reply,
            depth: 2,
            authorName: '見る人',
            isOwn: true,
            body: '消えたコメントへの返信',
            createdAt: new Date(NOW.getTime() - MINUTE_MS).toISOString(),
            replyTo: { kind: 'removed' },
            children: [],
          },
        ],
      },
    ]);
    // 削除済みの本文は返さない
    expect(JSON.stringify(detail)).not.toContain('消した');
    // 未ログインの人には、本人の印を付けない
    const guestDetail = await store.readDetail(id, GUEST);
    if (guestDetail?.status !== 'visible') throw new Error('not visible');
    expect(guestDetail.comments[0]).toMatchObject({ isOwn: false });
  });

  it('コメントが 500 件に達した投稿は、上限の印を付け、コメントできない。削除済みのコメントも数える (7.11)', async () => {
    const author = await createMember();
    const id = await insertPost(author.id);
    const rows = Array.from({ length: MAX_COMMENTS_PER_POST - 1 }, (_, i) => ({
      postId: id,
      authorId: author.id,
      body: `コメント ${i}`,
      createdAt: new Date(NOW.getTime() + i),
      ...(i % 2 === 1 ? DELETED : {}),
    }));
    await handle.db.insert(comments).values(rows);

    expect(await store.readDetail(id, viewerOf(author))).toMatchObject({ canComment: true, commentLimitReached: false });

    await insertComment(id, author.id, DELETED);
    const detail = await store.readDetail(id, viewerOf(author));
    expect(detail).toMatchObject({ status: 'visible', canComment: false, commentLimitReached: true });
    if (detail?.status !== 'visible') return;
    // 見せるコメントだけが木に出る
    expect(detail.comments).toHaveLength(MAX_COMMENTS_PER_POST / 2);
    // 未ログインの人にも、上限の印は付ける
    expect(await store.readDetail(id, GUEST)).toMatchObject({ canComment: false, commentLimitReached: true });
  });
});

describe('recent', () => {
  it('見られる投稿を、作った日時の新しい順に 10 件まで返す。未ログインには会員だけと一時非表示と削除済みを出さない (6.1、4.6、3.5、13.1)', async () => {
    const author = await createMember('新しい人');
    const base = new Date('2030-01-01T00:00:00Z').getTime();
    const publicIds: string[] = [];
    for (let i = 0; i < RECENT_POSTS_LIMIT + 2; i += 1) {
      publicIds.push(await insertPost(author.id, { createdAt: new Date(base + i * MINUTE_MS), body: `公開 ${i}` }));
    }
    const membersOnly = await insertPost(author.id, { createdAt: new Date(base + 100 * MINUTE_MS), guestVisible: false });
    const hidden = await insertPost(author.id, { createdAt: new Date(base + 101 * MINUTE_MS), hiddenAt: NOW });
    await insertPost(author.id, { createdAt: new Date(base + 102 * MINUTE_MS), ...DELETED });

    const guestList = await store.recent(GUEST);
    expect(guestList.map((p) => p.id)).toEqual(publicIds.slice(-RECENT_POSTS_LIMIT).reverse());
    expect(guestList[0]).toEqual({
      id: publicIds.at(-1),
      authorName: '新しい人',
      targetDate: '2026-12-24',
      excerpt: `公開 ${RECENT_POSTS_LIMIT + 1}`,
      guestVisible: true,
      createdAt: new Date(base + (RECENT_POSTS_LIMIT + 1) * MINUTE_MS).toISOString(),
    });

    // 会員には会員だけに公開の投稿も出す。一時非表示は投稿者にだけ出す
    const memberList = await store.recent(viewerOf(await createMember()));
    expect(memberList.map((p) => p.id).slice(0, 2)).toEqual([membersOnly, publicIds.at(-1)]);
    expect(memberList).toHaveLength(RECENT_POSTS_LIMIT);
    const authorList = await store.recent(viewerOf(author));
    expect(authorList.map((p) => p.id).slice(0, 2)).toEqual([hidden, membersOnly]);
  });

  it('公開範囲を会員だけに変えると、未ログインの一覧から消える (4.7)', async () => {
    const author = await createMember();
    const id = await insertPost(author.id, { createdAt: new Date('2031-01-01T00:00:00Z'), targetDate: '2026-12-20' });
    expect((await store.recent(GUEST)).map((p) => p.id)).toContain(id);

    const updated = await store.update(author, id, { targetDate: '2026-12-20', body: '星がよく見えた', guestVisible: false }, NOW);
    expect(updated.ok).toBe(true);

    expect((await store.recent(GUEST)).map((p) => p.id)).not.toContain(id);
    expect((await store.recent(viewerOf(author))).map((p) => p.id)).toContain(id);
  });
});

describe('byTargetDate', () => {
  it('対象日がその日で見られる投稿を、新しい順に 30 件ごとに返し、総数を見られる投稿だけで数える (6.2、6.3、4.6)', async () => {
    const author = await createMember('日の人');
    const date = '2026-01-05';
    const base = new Date('2026-01-05T00:00:00Z').getTime();
    const publicIds: string[] = [];
    for (let i = 0; i < LIST_PAGE_SIZE + 1; i += 1) {
      publicIds.push(await insertPost(author.id, { targetDate: date, createdAt: new Date(base + i * MINUTE_MS) }));
    }
    const membersOnly = await insertPost(author.id, { targetDate: date, guestVisible: false, createdAt: new Date(base - MINUTE_MS) });
    await insertPost(author.id, { targetDate: date, hiddenAt: NOW });
    await insertPost(author.id, { targetDate: date, ...DELETED });
    // ほかの日の投稿は出ない
    await insertPost(author.id, { targetDate: '2026-01-06' });

    const expected = [...publicIds].reverse();
    const first = await store.byTargetDate(date, 1, GUEST);
    expect(first).toMatchObject({ total: LIST_PAGE_SIZE + 1, page: 1, pageSize: LIST_PAGE_SIZE });
    expect(first.items.map((p) => p.id)).toEqual(expected.slice(0, LIST_PAGE_SIZE));
    const second = await store.byTargetDate(date, 2, GUEST);
    expect(second.items.map((p) => p.id)).toEqual(expected.slice(LIST_PAGE_SIZE));
    expect(second.total).toBe(LIST_PAGE_SIZE + 1);

    // 会員には会員だけに公開の投稿も出し、総数にも数える
    const member = await store.byTargetDate(date, 2, viewerOf(await createMember()));
    expect(member.total).toBe(LIST_PAGE_SIZE + 2);
    expect(member.items.map((p) => p.id)).toEqual([expected[LIST_PAGE_SIZE], membersOnly]);
    // 投稿者には一時非表示の自分の投稿も出す
    expect((await store.byTargetDate(date, 1, viewerOf(author))).total).toBe(LIST_PAGE_SIZE + 3);
  });

  it('範囲を超えたページは、空の一覧と正しい総数を返す', async () => {
    const author = await createMember();
    const date = '2026-02-10';
    await insertPost(author.id, { targetDate: date });
    await insertPost(author.id, { targetDate: date });

    expect(await store.byTargetDate(date, 5, GUEST)).toEqual({ items: [], total: 2, page: 5, pageSize: LIST_PAGE_SIZE });
    expect(await store.byTargetDate('2026-02-11', 1, GUEST)).toEqual({ items: [], total: 0, page: 1, pageSize: LIST_PAGE_SIZE });
  });

  it('作った日時が同じなら、id の大きい順に並べる。今日より前の日も返す (6.4)', async () => {
    const author = await createMember();
    const date = '2025-03-01';
    const createdAt = new Date('2025-03-01T10:00:00Z');
    const ids = [await insertPost(author.id, { targetDate: date, createdAt }), await insertPost(author.id, { targetDate: date, createdAt })];

    const page = await store.byTargetDate(date, 1, GUEST);
    expect(page.items.map((p) => p.id)).toEqual([...ids].sort().reverse());
  });

  it('本文の冒頭は 120 コードポイントで、サロゲートペアを切らない', async () => {
    const author = await createMember();
    const date = '2026-03-03';
    await insertPost(author.id, { targetDate: date, body: '🌙'.repeat(EXCERPT_LENGTH + 5) });

    const [item] = (await store.byTargetDate(date, 1, GUEST)).items;
    expect(item?.excerpt).toBe('🌙'.repeat(EXCERPT_LENGTH));
  });
});

describe('mine', () => {
  it('削除済みと一時非表示を含む本人の投稿を、対象日の新しい順、作った日時の新しい順に、状態とともに返す (9.2、9.5、9.9)', async () => {
    const member = await createMember();
    const other = await createMember('ほかの人');
    await insertPost(other.id, { targetDate: '2027-01-01' });
    const older = await insertPost(member.id, { targetDate: '2026-12-01', createdAt: new Date('2026-12-01T00:00:00Z') });
    const newerSameDay = await insertPost(member.id, { targetDate: '2026-12-01', createdAt: new Date('2026-12-02T00:00:00Z'), guestVisible: false });
    const hidden = await insertPost(member.id, { targetDate: '2026-12-10', hiddenAt: NOW });
    const deleted = await insertPost(member.id, { targetDate: '2026-12-31', ...DELETED });
    // 保持の期間を過ぎて本文が消えた削除済みの投稿
    const purged = await insertPost(member.id, { targetDate: '2026-11-01', body: null, ...DELETED });
    await insertComment(deleted, other.id);

    const page = await store.mine(member, 1);

    expect(page).toMatchObject({ total: 5, page: 1, pageSize: LIST_PAGE_SIZE });
    expect(page.items.map((p) => [p.id, p.status])).toEqual([
      [deleted, 'deleted'],
      [hidden, 'hidden'],
      [newerSameDay, 'members-only'],
      [older, 'public'],
      [purged, 'deleted'],
    ]);
    expect(page.items[0]).toEqual({
      id: deleted,
      targetDate: '2026-12-31',
      excerpt: null,
      guestVisible: true,
      status: 'deleted',
      commentCount: null,
      createdAt: new Date(NOW.getTime() - DAY_MS).toISOString(),
    });
    expect(page.items[3]).toMatchObject({ excerpt: '星がよく見えた', commentCount: 0 });
    expect(page.items[4]).toMatchObject({ excerpt: null, commentCount: null });
  });

  it('コメントの件数は、削除済みと一時非表示を除き、その下の返信を数える (9.8)', async () => {
    const member = await createMember();
    const other = await createMember('ほかの人');
    const id = await insertPost(member.id);
    const removed = await insertComment(id, other.id, DELETED);
    const hiddenComment = await insertComment(id, other.id, { hiddenAt: NOW });
    await insertComment(id, member.id, { parentId: removed });
    await insertComment(id, other.id, { parentId: hiddenComment });
    await insertComment(id, other.id);
    // ほかの投稿のコメントは数えない
    await insertComment(await insertPost(other.id), member.id);

    const [item] = (await store.mine(member, 1)).items;
    expect(item).toMatchObject({ id, commentCount: 3 });
  });

  it('31 件なら 30 件と 1 件のページに分け、範囲を超えたページは空にする (9.3)', async () => {
    const member = await createMember();
    const ids: string[] = [];
    for (let i = 0; i < LIST_PAGE_SIZE + 1; i += 1) {
      const id = await insertPost(member.id, { createdAt: new Date(NOW.getTime() - (i + 1) * MINUTE_MS) });
      ids.push(id);
      await insertComment(id, member.id);
    }

    const first = await store.mine(member, 1);
    expect(first).toMatchObject({ total: LIST_PAGE_SIZE + 1, page: 1, pageSize: LIST_PAGE_SIZE });
    expect(first.items.map((p) => p.id)).toEqual(ids.slice(0, LIST_PAGE_SIZE));
    expect(first.items.every((p) => p.commentCount === 1)).toBe(true);
    const second = await store.mine(member, 2);
    expect(second).toMatchObject({ total: LIST_PAGE_SIZE + 1, page: 2 });
    expect(second.items.map((p) => p.id)).toEqual(ids.slice(LIST_PAGE_SIZE));
    expect(second.items[0]?.commentCount).toBe(1);
    expect(await store.mine(member, 3)).toEqual({ items: [], total: LIST_PAGE_SIZE + 1, page: 3, pageSize: LIST_PAGE_SIZE });
  });

  it('投稿がなければ、空の一覧と総数 0 を返す', async () => {
    expect(await store.mine(await createMember(), 1)).toEqual({ items: [], total: 0, page: 1, pageSize: LIST_PAGE_SIZE });
  });
});
