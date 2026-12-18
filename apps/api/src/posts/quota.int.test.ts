// 会員ごとの作成の回数の制限（design.md「MemberQuota」）を、一時の DB で確かめる。
// 直近 1 時間の行を数えること（11.1、11.2）、上限のときに保存させず待つ秒数を返すこと（11.3）、
// 削除と編集を数えないこと（11.5）、同じ会員の同時の作成で上限を超えないことを確かめる
import { fileURLToPath } from 'node:url';
import { comments, createDb, eq, posts, runMigrations, users, type DbHandle } from '@menehune/db';
import { createTempDatabase } from '@menehune/db/test-support';
import { COMMENTS_PER_HOUR, POSTS_PER_HOUR } from '@menehune/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkQuota, type QuotaKind } from './quota';

const MIGRATIONS = fileURLToPath(new URL('../../../../packages/db/migrations/', import.meta.url));
const NOW = new Date('2026-12-18T12:00:00Z');
const HOUR_MS = 60 * 60 * 1000;

let database: Awaited<ReturnType<typeof createTempDatabase>>;
let handle: DbHandle;
/** コメントを付ける先の投稿（だれのものでもよい） */
let targetPostId: string;

async function createMember(): Promise<string> {
  const [user] = await handle.db
    .insert(users)
    .values({ name: '会員', email: `${crypto.randomUUID()}@member.invalid` })
    .returning({ id: users.id });
  if (!user) throw new Error('user not created');
  return user.id;
}

/** NOW より ms だけ前の時刻 */
function before(ms: number): Date {
  return new Date(NOW.getTime() - ms);
}

async function insertPost(authorId: string, createdAt: Date): Promise<string> {
  const [row] = await handle.db
    .insert(posts)
    .values({ authorId, targetDate: '2026-12-18', body: '本文', guestVisible: true, createdAt })
    .returning({ id: posts.id });
  if (!row) throw new Error('post not created');
  return row.id;
}

async function insertComment(authorId: string, createdAt: Date): Promise<string> {
  const [row] = await handle.db
    .insert(comments)
    .values({ postId: targetPostId, authorId, body: 'コメント', createdAt })
    .returning({ id: comments.id });
  if (!row) throw new Error('comment not created');
  return row.id;
}

function insertRow(kind: QuotaKind, authorId: string, createdAt: Date): Promise<string> {
  return kind === 'post' ? insertPost(authorId, createdAt) : insertComment(authorId, createdAt);
}

function check(memberId: string, kind: QuotaKind, now = NOW) {
  return handle.db.transaction((tx) => checkQuota(tx, memberId, kind, now));
}

beforeAll(async () => {
  database = await createTempDatabase();
  await runMigrations(database.url, MIGRATIONS);
  handle = createDb(database.url);
  targetPostId = await insertPost(await createMember(), before(2 * HOUR_MS));
});

afterAll(async () => {
  await handle.close();
  await database.drop();
});

const CASES: { kind: QuotaKind; limit: number }[] = [
  { kind: 'post', limit: POSTS_PER_HOUR },
  { kind: 'comment', limit: COMMENTS_PER_HOUR },
];

describe('checkQuota', () => {
  it('上限は、投稿 10 件、コメント 60 件', () => {
    expect(POSTS_PER_HOUR).toBe(10);
    expect(COMMENTS_PER_HOUR).toBe(60);
  });

  for (const { kind, limit } of CASES) {
    describe(kind, () => {
      it(`直近 1 時間に ${limit - 1} 件なら、受け付ける`, async () => {
        const memberId = await createMember();
        for (let i = 0; i < limit - 1; i += 1) await insertRow(kind, memberId, before(10 * 60 * 1000 + i * 1000));
        expect(await check(memberId, kind)).toEqual({ ok: true });
      });

      it(`直近 1 時間に ${limit} 件なら、${limit + 1} 件目を拒み、いちばん古い行が窓から出るまでの秒数を返す`, async () => {
        const memberId = await createMember();
        // いちばん古い行は 50 分前。窓から出るまで 10 分
        await insertRow(kind, memberId, before(50 * 60 * 1000));
        for (let i = 1; i < limit; i += 1) await insertRow(kind, memberId, before(i * 1000));
        expect(await check(memberId, kind)).toEqual({ ok: false, retryAfterSeconds: 600 });
      });

      it('待つ秒数は、端数を切り上げる', async () => {
        const memberId = await createMember();
        // いちばん古い行が窓から出るまで 1.5 秒
        await insertRow(kind, memberId, before(HOUR_MS - 1500));
        for (let i = 1; i < limit; i += 1) await insertRow(kind, memberId, before(i * 1000));
        expect(await check(memberId, kind)).toEqual({ ok: false, retryAfterSeconds: 2 });
      });

      it('待つ秒数は、1 以上', async () => {
        const memberId = await createMember();
        // いちばん古い行が窓から出るまで 0.2 秒
        await insertRow(kind, memberId, before(HOUR_MS - 200));
        for (let i = 1; i < limit; i += 1) await insertRow(kind, memberId, before(i * 1000));
        expect(await check(memberId, kind)).toEqual({ ok: false, retryAfterSeconds: 1 });
      });

      it('ちょうど 1 時間前の行は、窓の外として数えない', async () => {
        const memberId = await createMember();
        await insertRow(kind, memberId, before(HOUR_MS));
        for (let i = 1; i < limit; i += 1) await insertRow(kind, memberId, before(i * 1000));
        expect(await check(memberId, kind)).toEqual({ ok: true });
      });

      it('now より後の行は数えない', async () => {
        const memberId = await createMember();
        for (let i = 0; i < limit; i += 1) await insertRow(kind, memberId, new Date(NOW.getTime() + 1000 + i));
        expect(await check(memberId, kind)).toEqual({ ok: true });
      });

      it('削除した行も数え、削除しても上限は戻らない（11.5）', async () => {
        const memberId = await createMember();
        const ids: string[] = [];
        for (let i = 0; i < limit; i += 1) ids.push(await insertRow(kind, memberId, before((i + 1) * 1000)));
        expect((await check(memberId, kind)).ok).toBe(false);
        const table = kind === 'post' ? posts : comments;
        for (const id of ids) {
          await handle.db.update(table).set({ deletedAt: NOW, deletionReason: 'author' }).where(eq(table.id, id));
        }
        expect(await check(memberId, kind)).toEqual({ ok: false, retryAfterSeconds: 3600 - limit });
      });

      it('ほかの会員の行と、もう一方の種類の行は数えない', async () => {
        const memberId = await createMember();
        const otherId = await createMember();
        const otherKind: QuotaKind = kind === 'post' ? 'comment' : 'post';
        for (let i = 0; i < limit; i += 1) {
          await insertRow(kind, otherId, before((i + 1) * 1000));
          await insertRow(otherKind, memberId, before((i + 1) * 1000));
        }
        expect(await check(memberId, kind)).toEqual({ ok: true });
      });
    });
  }

  it('投稿の編集は、作成の回数に数えない（11.5）', async () => {
    const memberId = await createMember();
    const ids: string[] = [];
    for (let i = 0; i < POSTS_PER_HOUR - 1; i += 1) ids.push(await insertPost(memberId, before((i + 1) * 1000)));
    for (const id of ids) await handle.db.update(posts).set({ body: '直した本文', editedAt: NOW }).where(eq(posts.id, id));
    expect(await check(memberId, 'post')).toEqual({ ok: true });
  });

  it('同じ会員の 2 つの同時の作成で、上限を超えない（あとの方はロックを待つ）', async () => {
    const memberId = await createMember();
    for (let i = 0; i < POSTS_PER_HOUR - 1; i += 1) await insertPost(memberId, before((i + 1) * 1000));

    let releaseFirst: () => void = () => {};
    const firstMayInsert = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let firstChecked: () => void = () => {};
    const firstHasLock = new Promise<void>((resolve) => {
      firstChecked = resolve;
    });

    /** 回数を確かめ、受け付けたら投稿を作る。作成の処理（PostStore）と同じ流れ */
    const create = (onChecked?: () => Promise<void>) =>
      handle.db.transaction(async (tx) => {
        const result = await checkQuota(tx, memberId, 'post', NOW);
        if (onChecked) await onChecked();
        if (result.ok) {
          await tx.insert(posts).values({ authorId: memberId, targetDate: '2026-12-18', body: '本文', guestVisible: true, createdAt: before(500) });
        }
        return result;
      });

    const first = create(async () => {
      firstChecked();
      await firstMayInsert;
    });
    await firstHasLock;

    let secondDone = false;
    const second = create().then((result) => {
      secondDone = true;
      return result;
    });
    // 1 つ目がトランザクションを終えるまで、2 つ目は待つ
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(secondDone).toBe(false);

    releaseFirst();
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult).toEqual({ ok: true });
    expect(secondResult).toMatchObject({ ok: false });

    const rows = await handle.db.select({ id: posts.id }).from(posts).where(eq(posts.authorId, memberId));
    expect(rows).toHaveLength(POSTS_PER_HOUR);
  });

  it('ちがう会員の作成は、互いに待たない', async () => {
    const a = await createMember();
    const b = await createMember();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => {};
    const hasLock = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const first = handle.db.transaction(async (tx) => {
      await checkQuota(tx, a, 'post', NOW);
      locked();
      await held;
    });
    await hasLock;
    // a のロックを持ったままでも、b と、a のコメントは確かめられる
    expect(await check(b, 'post')).toEqual({ ok: true });
    expect(await check(a, 'comment')).toEqual({ ok: true });
    release();
    await first;
  });
});
