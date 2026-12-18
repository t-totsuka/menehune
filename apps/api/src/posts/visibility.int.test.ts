// 表示の判定（design.md「Visibility」）の SQL の条件を、一時の DB で確かめる。
// 単体テスト（visibility.test.ts）と同じ fixture の行を posts に入れ、閲覧者ごとに、
// 一覧と件数の条件で選ばれる行が、classifyPost で visible になる行と同じになることを確かめる
// （4.1、4.2、4.6、4.7、6.6、13.1、13.5）
import { fileURLToPath } from 'node:url';
import { and, count, createDb, eq, inArray, posts, runMigrations, users, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { VIEWER_KEYS, VISIBILITY_CASES, type ViewerKey } from './visibility.fixture';
import { classifyPost, visiblePostsCondition, type Viewer } from './visibility';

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
