// 表示の判定（design.md「Visibility」）の SQL の条件を、一時の DB で確かめる。
// 単体テスト（visibility.test.ts）と同じ fixture の行を posts に入れ、閲覧者ごとに、
// 一覧と件数の条件で選ばれる行が、classifyPost で visible になる行と同じになることを確かめる
// （4.1、4.2、4.6、4.7、6.6、13.1、13.5）。080 の削除済みでない投稿の条件（undeletedPostsCondition）も確かめる
import { fileURLToPath } from 'node:url';
import { and, comments, count, createDb, eq, inArray, posts, runMigrations, users, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STATE_CASES, VIEWER_KEYS, VISIBILITY_CASES, type ViewerKey } from './visibility.fixture';
import {
  classifyPost,
  isCommentShown,
  isPostNoticeable,
  noticeablePostsCondition,
  shownCommentsCondition,
  undeletedPostsCondition,
  visiblePostsCondition,
  type Viewer,
} from './visibility';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const AT = new Date('2026-12-01T00:00:00Z');

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
let authorId: string;
let strangerId: string;
/** fixture の名前から、入れた投稿の id */
const idByName = new Map<string, string>();

async function createMember(name: string): Promise<string> {
  const [user] = await handle.db
    .insert(users)
    .values({ name, email: `${crypto.randomUUID()}@member.invalid` })
    .returning();
  if (!user) throw new Error('user not created');
  return user.id;
}

function viewerOf(key: ViewerKey): Viewer {
  if (key === 'guest') return { kind: 'guest' };
  return { kind: 'member', memberId: key === 'author' ? authorId : strangerId };
}

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
  authorId = await createMember('投稿者');
  strangerId = await createMember('ほかの会員');
  for (const c of VISIBILITY_CASES) {
    const [row] = await handle.db
      .insert(posts)
      .values({
        authorId: c.author === 'author' ? authorId : null,
        targetDate: '2026-12-01',
        body: '星がよく見えた',
        guestVisible: c.guestVisible,
        deletedAt: c.deleted ? AT : null,
        deletionReason: c.deleted ? (c.author === null ? 'withdrawal' : 'author') : null,
        hiddenAt: c.hidden ? AT : null,
      })
      .returning({ id: posts.id });
    if (!row) throw new Error('post not created');
    idByName.set(c.name, row.id);
  }
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

describe('visiblePostsCondition', () => {
  for (const key of VIEWER_KEYS) {
    it(`${key} に、classifyPost で visible になる投稿だけを選ぶ`, async () => {
      const ids = [...idByName.values()];
      const selected = await handle.db
        .select({ id: posts.id })
        .from(posts)
        .where(and(inArray(posts.id, ids), visiblePostsCondition(viewerOf(key))));
      const expected = VISIBILITY_CASES.filter((c) => c.expected[key] === 'visible').map((c) => idByName.get(c.name));
      expect(selected.map((r) => r.id).sort()).toEqual([...expected].sort());

      // DB から読んだ行を classifyPost に渡しても、同じ結果になる
      const rows = await handle.db
        .select({ id: posts.id, authorId: posts.authorId, guestVisible: posts.guestVisible, deletedAt: posts.deletedAt, hiddenAt: posts.hiddenAt })
        .from(posts)
        .where(inArray(posts.id, ids));
      const classified = rows.filter((r) => classifyPost(r, viewerOf(key)) === 'visible').map((r) => r.id);
      expect(classified.sort()).toEqual([...expected].sort());
    });
  }

  it('件数の問い合わせにも使える (6.6)', async () => {
    const ids = [...idByName.values()];
    const [result] = await handle.db
      .select({ n: count() })
      .from(posts)
      .where(and(inArray(posts.id, ids), visiblePostsCondition({ kind: 'guest' })));
    expect(result?.n).toBe(VISIBILITY_CASES.filter((c) => c.expected.guest === 'visible').length);
  });

  it('一時非表示の印を外すと、もとの公開範囲のとおりに選ぶ (13.5)', async () => {
    const [row] = await handle.db
      .insert(posts)
      .values({ authorId, targetDate: '2026-12-02', body: '雲が多かった', guestVisible: false, hiddenAt: AT })
      .returning({ id: posts.id });
    if (!row) throw new Error('post not created');
    const pick = async (viewer: Viewer) =>
      (await handle.db.select({ id: posts.id }).from(posts).where(and(eq(posts.id, row.id), visiblePostsCondition(viewer)))).length;

    expect(await pick(viewerOf('stranger'))).toBe(0);
    await handle.db.update(posts).set({ hiddenAt: null }).where(eq(posts.id, row.id));
    expect(await pick(viewerOf('stranger'))).toBe(1);
    expect(await pick(viewerOf('guest'))).toBe(0);
  });
});

describe('shownCommentsCondition と noticeablePostsCondition', () => {
  /** fixture の名前から、入れた行の id */
  const postIds = new Map<string, string>();
  const commentIds = new Map<string, string>();

  beforeAll(async () => {
    for (const c of STATE_CASES) {
      const marks = { deletedAt: c.deleted ? AT : null, deletionReason: c.deleted ? ('author' as const) : null, hiddenAt: c.hidden ? AT : null };
      const [post] = await handle.db
        .insert(posts)
        .values({ authorId, targetDate: '2026-12-03', body: '月が明るい', guestVisible: true, ...marks })
        .returning({ id: posts.id });
      if (!post) throw new Error('post not created');
      postIds.set(c.name, post.id);
    }
    const parent = postIds.get('印なし') ?? '';
    for (const c of STATE_CASES) {
      const [comment] = await handle.db
        .insert(comments)
        .values({ postId: parent, authorId, body: 'コメント', deletedAt: c.deleted ? AT : null, deletionReason: c.deleted ? 'author' : null, hiddenAt: c.hidden ? AT : null })
        .returning({ id: comments.id });
      if (!comment) throw new Error('comment not created');
      commentIds.set(c.name, comment.id);
    }
  });

  it('コメントの条件は、isCommentShown で見せる行だけを選ぶ (8.4, 13.4)', async () => {
    const ids = [...commentIds.values()];
    const selected = await handle.db.select({ id: comments.id }).from(comments).where(and(inArray(comments.id, ids), shownCommentsCondition()));
    const expected = STATE_CASES.filter((c) => c.shown).map((c) => commentIds.get(c.name));
    expect(selected.map((r) => r.id).sort()).toEqual([...expected].sort());

    const rows = await handle.db.select({ id: comments.id, deletedAt: comments.deletedAt, hiddenAt: comments.hiddenAt }).from(comments).where(inArray(comments.id, ids));
    expect(rows.filter((r) => isCommentShown(r)).map((r) => r.id).sort()).toEqual([...expected].sort());
  });

  it('削除済みでない投稿の条件は、削除の日時がない行だけを選ぶ。一時非表示は除かない (080 の 10.3)', async () => {
    const ids = [...postIds.values()];
    const selected = await handle.db.select({ id: posts.id }).from(posts).where(and(inArray(posts.id, ids), undeletedPostsCondition()));
    const expected = STATE_CASES.filter((c) => !c.deleted).map((c) => postIds.get(c.name));
    expect(selected.map((r) => r.id).sort()).toEqual([...expected].sort());
  });

  it('投稿の条件は、isPostNoticeable でお知らせを出す行だけを選ぶ。投稿者本人の一時非表示も除く (10.15)', async () => {
    const ids = [...postIds.values()];
    const selected = await handle.db.select({ id: posts.id }).from(posts).where(and(inArray(posts.id, ids), noticeablePostsCondition()));
    const expected = STATE_CASES.filter((c) => c.shown).map((c) => postIds.get(c.name));
    expect(selected.map((r) => r.id).sort()).toEqual([...expected].sort());

    const rows = await handle.db.select({ id: posts.id, deletedAt: posts.deletedAt, hiddenAt: posts.hiddenAt }).from(posts).where(inArray(posts.id, ids));
    expect(rows.filter((r) => isPostNoticeable(r)).map((r) => r.id).sort()).toEqual([...expected].sort());
  });
});
